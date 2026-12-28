-- Dispense de paiement : demande du caissier, décision d'un responsable (totale, partielle,
-- refus), retrait, encaissement du reste, annulation de facture, droits et lecture.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(102);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.qid(p_code text) returns uuid language sql security definer as $$
  select id from public.queues where code = p_code and facility_id = '00000000-0000-4000-8000-000000000101'
$$;
create function pg_temp.eid(p_last_name text) returns uuid language sql security definer as $$
  select e.id from public.encounters e join public.patients p on p.id = e.patient_id
  where p.last_name = p_last_name order by e.created_at desc limit 1
$$;
create function pg_temp.tid(p_last_name text) returns uuid language sql security definer as $$
  select t.id from public.queue_tickets t join public.patients p on p.id = t.patient_id
  where p.last_name = p_last_name and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')
$$;
create function pg_temp.sid(p_code text) returns uuid language sql security definer as $$
  select id from public.service_catalog where code = p_code
$$;
create function pg_temp.mid(p_code text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p_code
$$;
create function pg_temp.register() returns uuid language sql security definer as $$
  select id from public.cash_registers where code = 'CAISSE-1'
$$;
create function pg_temp.invoice(p_last_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i join public.patients p on p.id = i.patient_id
  where p.last_name = p_last_name order by i.status = 'CANCELLED', i.issued_at desc limit 1
$$;
create function pg_temp.waiver(p_last_name text) returns public.invoice_waivers language sql security definer as $$
  select w.* from public.invoice_waivers w
  join public.invoices i on i.id = w.invoice_id join public.patients p on p.id = i.patient_id
  where p.last_name = p_last_name order by w.status = 'REQUESTED' desc, i.status = 'CANCELLED', w.requested_at desc limit 1
$$;
create function pg_temp.balance(p_last_name text) returns public.invoice_balances language sql security definer as $$
  select b.* from public.invoice_balances b where b.invoice_id = (pg_temp.invoice(p_last_name)).id
$$;
create function pg_temp.request(p_last_name text, p_reason text default 'INDIGENT') returns jsonb language sql as $$
  select public.request_invoice_waiver(pg_temp.pid(p_last_name), '00000000-0000-4000-8000-000000000101',
           jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), p_reason,
           'Patient sans ressources, famille absente', pg_temp.eid(p_last_name))
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.qid(text), pg_temp.eid(text),
  pg_temp.tid(text), pg_temp.sid(text), pg_temp.mid(text), pg_temp.register(), pg_temp.invoice(text),
  pg_temp.waiver(text), pg_temp.balance(text), pg_temp.request(text, text) to authenticated;

-- Référentiel ---------------------------------------------------------------------
select is(
  (select array_agg(r.code::text order by r.code) from public.role_permissions rp
   join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
   where p.code = 'billing.grant_waiver'),
  array['DIRECTEUR', 'DIRECTEUR_FINANCIER'],
  'la dispense est accordée par le directeur et le directeur financier seulement'
);
select is(
  (select array_agg(r.code::text order by r.code) from public.role_permissions rp
   join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
   where p.code = 'billing.view' and rp.withheld_by_role_id is null),
  array['AUDITEUR', 'CAISSIER', 'COMPTABLE', 'DIRECTEUR', 'DIRECTEUR_FINANCIER'],
  'aucun rôle de soignant n''ouvre les factures à un médecin-chef'
);
select ok(
  not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
              join public.permissions p on p.id = rp.permission_id
              where p.code = 'billing.grant_waiver' and r.code = 'CAISSIER'),
  'le caissier n''accorde jamais de dispense'
);
select is(
  (select array_agg(r.code::text order by r.code) from public.user_roles ur join public.roles r on r.id = ur.role_id
   where ur.user_id = '00000000-0000-4000-8000-000000001013'),
  array['MEDECIN_CHEF', 'MEDECIN_GENERALISTE'],
  'le médecin-chef de démonstration garde son rôle de médecin'
);

set local role authenticated;

-- Circuit : cinq patients envoyés à la caisse -------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok(
  $$select public.open_encounter(pg_temp.pid(n), '00000000-0000-4000-8000-000000000101', null, 'NORMAL',
                                 pg_temp.qid('CASHIER'))
    from unnest(array['DOSSOU', 'AGOSSOU', 'KPADONOU', 'HOUNKPÈ', 'TOSSOU']) n$$,
  'cinq venues envoyées à la caisse'
);

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select pg_temp.request('DOSSOU')$$,
                 '22023', 'Ouvrez d''abord votre session de caisse.', 'pas de demande sans session ouverte');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$, 'session ouverte avec 10 000 FCFA');
select lives_ok($$select public.call_ticket(pg_temp.tid('DOSSOU')), public.start_ticket(pg_temp.tid('DOSSOU'))$$,
                'DOSSOU appelé à la caisse');

-- Demande -------------------------------------------------------------------------
select throws_ok(
  $$select public.request_invoice_waiver(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), 'AMI', 'x', pg_temp.eid('DOSSOU'))$$,
  '22023', 'Choisissez le motif de la dispense (urgence ou patient sans ressources).', 'motif inconnu refusé'
);
select throws_ok(
  $$select public.request_invoice_waiver(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), 'EMERGENCY', '   ', pg_temp.eid('DOSSOU'))$$,
  '22023', 'Expliquez la situation du patient (500 caractères au plus).', 'explication obligatoire'
);
select throws_ok(
  $$select public.request_invoice_waiver(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), 'EMERGENCY', 'Accident',
      pg_temp.eid('DOSSOU'), 4000)$$,
  '40001', 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (5000 FCFA).', 'total affiché périmé : 40001'
);
select is(
  (public.request_invoice_waiver(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
     jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), 'EMERGENCY',
     '  Accident de la route,  sans papiers ', pg_temp.eid('DOSSOU'), 5000,
     'aaaaaaaa-0000-4000-8000-000000000001') ->> 'total_amount')::int,
  5000, 'demande enregistrée : facture de 5 000 FCFA'
);
select is(
  public.request_invoice_waiver(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
    jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), 'EMERGENCY',
    'Accident', pg_temp.eid('DOSSOU'), 5000, 'aaaaaaaa-0000-4000-8000-000000000001') ->> 'waiver_id',
  (pg_temp.waiver('DOSSOU')).id::text, 'double clic : même demande, rien de plus'
);
select is((select count(*)::int from public.invoice_waivers), 1, 'une seule demande enregistrée');
select is((pg_temp.waiver('DOSSOU')).status::text, 'REQUESTED', 'la demande est en attente');
select is((pg_temp.waiver('DOSSOU')).request_comment::text, 'Accident de la route,  sans papiers',
          'l''explication est enregistrée sans les espaces autour');
select is((pg_temp.invoice('DOSSOU')).status::text, 'ISSUED', 'la facture reste à payer');
select is((pg_temp.balance('DOSSOU')).balance_due, 5000, 'reste à payer : 5 000 FCFA');
select is((select count(*)::int from public.payments), 0, 'aucun encaissement');
select throws_ok($$select pg_temp.request('DOSSOU')$$, '22023', null,
                 'une seule demande en attente par venue');
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('CASH'),
      pg_temp.eid('DOSSOU'), 5000)$$,
  '22023', null, 'pas de deuxième facture sur une venue qui a une facture à payer'
);
select throws_ok(
  $$select public.pay_invoice_balance((pg_temp.invoice('DOSSOU')).id, pg_temp.mid('CASH'), 5000)$$,
  '22023', 'Une demande de dispense est en attente : attendez la décision ou retirez la demande.',
  'pas d''encaissement pendant une demande en attente'
);
select throws_ok($$select public.complete_ticket(pg_temp.tid('DOSSOU'))$$,
                 '22023', 'Ce patient n''a pas encore payé : utilisez « Facturer ».',
                 'le passage à la caisse ne se termine pas avant la décision');
select throws_ok($$select public.decide_invoice_waiver((pg_temp.waiver('DOSSOU')).id, true, 5000, 'ok')$$,
                 '42501', 'Vous n''avez pas le droit d''accorder une dispense.', 'le caissier ne décide pas');

-- Lecture ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select is((select count(*)::int from public.invoice_waivers), 0, 'l''aide-soignant ne voit pas les dispenses');
select pg_temp.login('00000000-0000-4000-8000-000000001007');
select is((select count(*)::int from public.invoice_waivers), 0, 'l''anesthésiste ne voit pas les dispenses');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select count(*)::int from public.invoice_waivers), 0, 'le médecin ne voit pas les dispenses');
select throws_ok($$select public.decide_invoice_waiver((pg_temp.waiver('DOSSOU')).id, true, 5000, 'ok')$$,
                 '42501', 'Vous n''avez pas le droit d''accorder une dispense.', 'un médecin ne décide pas');
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select is((select count(*)::int from public.invoice_waivers), 0, 'le médecin-chef ne voit pas les dispenses');
select is((select count(*)::int from public.invoices), 0, 'ni les factures, même par son rôle de médecin');
select is((select count(*)::int from public.invoice_items), 0, 'ni leurs lignes');
select is((select count(*)::int from public.invoice_balances), 0, 'ni les restes à payer');
select is((select array_agg(p order by p) from public.my_permissions('00000000-0000-4000-8000-000000000101') p where p ~ '^(billing|payment|cash|insurance|treasury|accounting)\.'),
          array['billing.toggle_services'], 'aucun droit sur l''argent, sauf désactiver une prestation');
select ok('consultation.sign' in (select public.my_permissions('00000000-0000-4000-8000-000000000101')), 'il garde ses droits de médecin');
select throws_ok($$select public.decide_invoice_waiver((pg_temp.waiver('DOSSOU')).id, true, 5000, 'ok')$$,
                 '42501', 'Vous n''avez pas le droit d''accorder une dispense.', 'il ne décide plus des dispenses');
-- Le rôle d'urgentiste ne rouvre pas les factures ; un rôle de directeur, si.
reset role;
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001013', r.id, '00000000-0000-4000-8000-000000000101' from public.roles r where r.code = 'URGENTISTE';
set local role authenticated;
select is((select count(*)::int from public.invoices), 0, 'médecin-chef et urgentiste : toujours aucune facture');
reset role;
select ok(not app.user_has_permission('00000000-0000-4000-8000-000000001013', 'billing.view', '00000000-0000-4000-8000-000000000101')
          and not app.user_has_permission('00000000-0000-4000-8000-000000001005', 'billing.view', '00000000-0000-4000-8000-000000000101'),
          'même réponse quand on lit les droits d''une autre personne ; aucun médecin ne garde les factures');
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001013', r.id, '00000000-0000-4000-8000-000000000101' from public.roles r where r.code = 'DIRECTEUR';
set local role authenticated;
select is((select count(*)::int from public.invoices), 1, 'un directeur qui est aussi médecin-chef garde ses accès de directeur');
reset role;
delete from public.user_roles ur using public.roles r
where r.id = ur.role_id and ur.user_id = '00000000-0000-4000-8000-000000001013' and r.code in ('URGENTISTE', 'DIRECTEUR');
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select is((select count(*)::int from public.invoice_waivers where status = 'REQUESTED'), 1,
          'le directeur voit la demande en attente');
select is((select count(*)::int from public.invoices), 1, 'le directeur voit la facture concernée');

-- Décision : dispense totale (directeur) ------------------------------------------
select throws_ok($$select public.decide_invoice_waiver((pg_temp.waiver('DOSSOU')).id, true, 5000, '  ')$$,
                 '22023', 'Indiquez le motif de votre décision (200 caractères au plus).', 'motif de décision obligatoire');
select throws_ok($$select public.decide_invoice_waiver((pg_temp.waiver('DOSSOU')).id, true, 5001, 'Urgence vitale')$$,
                 '22023', 'Le montant dispensé doit être compris entre 1 et 5000 FCFA (reste à payer).',
                 'pas plus que le reste à payer');
select throws_ok($$select public.decide_invoice_waiver((pg_temp.waiver('DOSSOU')).id, true, 0, 'Urgence vitale')$$,
                 '22023', 'Le montant dispensé doit être compris entre 1 et 5000 FCFA (reste à payer).',
                 'un montant nul est refusé');
select throws_ok($$select public.decide_invoice_waiver((pg_temp.waiver('DOSSOU')).id, false, 100, 'Non')$$,
                 '22023', 'Un refus ne porte pas de montant.', 'un refus ne porte pas de montant');
select is((public.decide_invoice_waiver((pg_temp.waiver('DOSSOU')).id, true, 5000, 'Urgence vitale')).status::text,
          'GRANTED', 'dispense totale accordée par le directeur');
select is((select (payload ->> 'amount')::int from public.domain_events where event_type = 'invoice.waiver_granted'), 5000,
          'le directeur lit l''événement de la dispense');
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select is((select count(*)::int from public.domain_events where entity_type = 'invoice'), 0,
          'le médecin-chef ne lit aucun événement de facture');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select throws_ok($$select public.decide_invoice_waiver((pg_temp.waiver('DOSSOU')).id, false, null, 'Non')$$,
                 '22023', 'Cette demande a déjà été traitée ou retirée.', 'une demande ne se décide qu''une fois');

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((pg_temp.invoice('DOSSOU')).status::text, 'PAID', 'dispense totale : la facture est réglée');
select is(
  (select row(b.amount_paid, b.amount_waived, b.balance_due)::text from public.invoice_balances b
   where b.invoice_id = (pg_temp.invoice('DOSSOU')).id),
  '(0,5000,0)', 'payé 0, dispensé 5 000, reste 0'
);
-- Une deuxième facture à payer sur la même venue bloque le passage jusqu'à son règlement.
select throws_like($$select pg_temp.request('DOSSOU')$$, 'La consultation de cette venue est déjà facturée%', 'pas deux fois la même consultation');
select lives_ok($$select public.request_invoice_waiver(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
  (select jsonb_build_array(jsonb_build_object('service_id', c.id)) from public.service_catalog c where c.category = 'NURSING' and c.is_active and c.unit_price > 0 order by c.code limit 1),
  'INDIGENT', 'Patient sans ressources, famille absente', pg_temp.eid('DOSSOU'))$$, 'un autre acte sur une venue déjà réglée');
select throws_ok($$select public.complete_ticket(pg_temp.tid('DOSSOU'))$$,
                 '22023', 'Ce patient a encore une facture à payer (dispense en attente ou reste à payer).',
                 'une facture encore à payer bloque le passage');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok(
  $$select public.cancel_invoice((select i.id from public.invoices i where i.patient_id = pg_temp.pid('DOSSOU')
                                  and i.status = 'ISSUED'), 'Acte pas fait')$$,
  'le directeur financier annule cette facture');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.complete_ticket(pg_temp.tid('DOSSOU'))$$,
                'le patient dispensé passe en consultation');
select is((select count(*)::int from public.domain_events where event_type = 'invoice.paid'
           and entity_id = (pg_temp.invoice('DOSSOU')).id), 1, 'événement « facture réglée » émis');

-- Dispense partielle (directeur financier), puis encaissement du reste ------------
select lives_ok($$select public.call_ticket(pg_temp.tid('AGOSSOU')), public.start_ticket(pg_temp.tid('AGOSSOU')),
                         pg_temp.request('AGOSSOU')$$, 'demande pour AGOSSOU');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select is((public.decide_invoice_waiver((pg_temp.waiver('AGOSSOU')).id, true, 3000, 'Prise en charge partielle')).amount,
          3000, 'dispense partielle de 3 000 FCFA par le directeur financier');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((pg_temp.invoice('AGOSSOU')).status::text, 'ISSUED', 'dispense partielle : la facture reste à payer');
select is((pg_temp.balance('AGOSSOU')).balance_due, 2000, 'reste à payer : 2 000 FCFA');
select throws_ok(
  $$select public.pay_invoice_balance((pg_temp.invoice('AGOSSOU')).id, pg_temp.mid('CASH'), 1500)$$,
  '22023', 'Le montant remis doit couvrir la somme encaissée (2000 FCFA).', 'espèces insuffisantes refusées'
);
select throws_ok(
  $$select public.pay_invoice_balance((pg_temp.invoice('AGOSSOU')).id, pg_temp.mid('CASH'), 2000, null,
                                      pg_temp.tid('KPADONOU'))$$,
  '22023', 'Ce ticket ne correspond pas à cette facture.', 'un ticket étranger est refusé'
);
select is(
  (public.pay_invoice_balance((pg_temp.invoice('AGOSSOU')).id, pg_temp.mid('CASH'), 5000, null,
                              pg_temp.tid('AGOSSOU')) ->> 'change_given')::int,
  3000, 'reste encaissé : 2 000 FCFA, monnaie rendue 3 000 FCFA'
);
select is(
  (select row(b.status, b.amount_paid, b.amount_waived, b.balance_due)::text from public.invoice_balances b
   where b.invoice_id = (pg_temp.invoice('AGOSSOU')).id),
  '(PAID,2000,3000,0)', 'payé 2 000, dispensé 3 000, facture réglée'
);
select is((select status::text from public.queue_tickets where id = (select previous_ticket_id from public.queue_tickets
           where id = pg_temp.tid('AGOSSOU'))), 'COMPLETED', 'le passage à la caisse est terminé');
select throws_ok(
  $$select public.pay_invoice_balance((pg_temp.invoice('AGOSSOU')).id, pg_temp.mid('CASH'), 5000)$$,
  '22023', 'Cette facture n''est plus à payer.', 'une facture réglée ne se paie pas deux fois'
);

-- Refus (directeur de la clinique), puis paiement complet par mobile money ---------
select lives_ok($$select public.call_ticket(pg_temp.tid('KPADONOU')), public.start_ticket(pg_temp.tid('KPADONOU')),
                         pg_temp.request('KPADONOU', 'EMERGENCY')$$, 'demande pour KPADONOU');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select is((public.decide_invoice_waiver((pg_temp.waiver('KPADONOU')).id, false, null, 'La famille peut payer')).status::text,
          'REFUSED', 'dispense refusée par la directrice');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((pg_temp.balance('KPADONOU')).balance_due, 5000, 'refus : tout reste à payer');
-- Nouvelle demande sur la même facture (la famille ne peut finalement pas tout payer).
select is((public.request_waiver_for_invoice((pg_temp.invoice('KPADONOU')).id, 'INDIGENT', 'Famille sans revenus')).status::text,
          'REQUESTED', 'nouvelle demande sur la facture existante');
select throws_ok($$select public.request_waiver_for_invoice((pg_temp.invoice('KPADONOU')).id, 'INDIGENT', 'Encore')$$,
                 '22023', 'Une demande de dispense est déjà en attente pour cette facture.',
                 'pas deux demandes en attente sur une facture');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select lives_ok($$select public.decide_invoice_waiver((pg_temp.waiver('KPADONOU')).id, true, 2000, 'Aide partielle')$$,
                'dispense partielle de 2 000 FCFA');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(
  (public.pay_invoice_balance((pg_temp.invoice('KPADONOU')).id, pg_temp.mid('MTN'), null, 'W-REF-1',
                              pg_temp.tid('KPADONOU')) ->> 'amount')::int,
  3000, 'reste de 3 000 FCFA payé par MTN Mobile Money, passage terminé'
);
select is((pg_temp.invoice('KPADONOU')).status::text, 'PAID', 'facture réglée');

-- Annulation de la facture par le DF : la demande est annulée avec elle -----------
select lives_ok($$select public.call_ticket(pg_temp.tid('HOUNKPÈ')), public.start_ticket(pg_temp.tid('HOUNKPÈ')),
                         pg_temp.request('HOUNKPÈ')$$, 'demande pour HOUNKPÈ');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.cancel_invoice((pg_temp.invoice('HOUNKPÈ')).id, 'Erreur d''acte')$$,
                'le directeur financier annule la facture');
select is((pg_temp.waiver('HOUNKPÈ')).status::text, 'CANCELLED', 'la demande de dispense est annulée avec la facture');

-- Nouvelle demande, refus de décider sa propre demande, puis retrait ----------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select pg_temp.request('HOUNKPÈ', 'EMERGENCY')$$, 'nouvelle demande après l''annulation');
reset role;
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001004', r.id, '00000000-0000-4000-8000-000000000101'
from public.roles r where r.code = 'DIRECTEUR';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.decide_invoice_waiver((pg_temp.waiver('HOUNKPÈ')).id, true, 5000, 'ok')$$,
                 '42501', 'Vous ne pouvez pas décider d''une dispense que vous avez demandée.',
                 'même avec le rôle de responsable, on ne décide pas sa propre demande');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select throws_ok($$select public.withdraw_invoice_waiver((pg_temp.waiver('HOUNKPÈ')).id)$$,
                 '42501', 'Vous n''avez pas le droit de retirer cette demande.', 'le directeur ne retire pas une demande');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((public.withdraw_invoice_waiver((pg_temp.waiver('HOUNKPÈ')).id)).status::text, 'CANCELLED',
          'le caissier retire la demande (le patient préfère payer)');
select throws_ok($$select public.withdraw_invoice_waiver((pg_temp.waiver('HOUNKPÈ')).id)$$,
                 '22023', 'Cette demande a déjà été traitée ou retirée.', 'une demande ne se retire qu''une fois');
select lives_ok(
  $$select public.pay_invoice_balance((pg_temp.invoice('HOUNKPÈ')).id, pg_temp.mid('CASH'), 5000, null,
                                      pg_temp.tid('HOUNKPÈ'))$$,
  'HOUNKPÈ paie en espèces après le retrait'
);

-- Venue annulée pendant la demande : la dispense ne s'accorde plus ------------------
select lives_ok($$select public.call_ticket(pg_temp.tid('TOSSOU')), public.start_ticket(pg_temp.tid('TOSSOU')),
                         pg_temp.request('TOSSOU')$$, 'demande pour TOSSOU');
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.cancel_encounter(pg_temp.eid('TOSSOU'), 'Patient reparti')$$,
                'la venue de TOSSOU est annulée');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select throws_ok(
  $$select public.decide_invoice_waiver((pg_temp.waiver('TOSSOU')).id, true, 5000, 'ok')$$,
  '22023', 'La venue de ce patient a été annulée : refusez la dispense ; la facture sera annulée par le directeur financier.',
  'pas de dispense sur une venue annulée'
);
select lives_ok($$select public.decide_invoice_waiver((pg_temp.waiver('TOSSOU')).id, false, null, 'Venue annulée')$$,
                'le refus reste possible');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok(
  $$select public.pay_invoice_balance((pg_temp.invoice('TOSSOU')).id, pg_temp.mid('CASH'), 5000)$$,
  '22023', 'La venue de ce patient a été annulée : faites annuler la facture par le directeur financier.',
  'pas d''encaissement sur une venue annulée'
);
select throws_ok(
  $$select public.request_waiver_for_invoice((pg_temp.invoice('TOSSOU')).id, 'INDIGENT', 'x')$$,
  '22023', 'La venue de ce patient a été annulée : faites annuler la facture par le directeur financier.',
  'pas de nouvelle demande sur une venue annulée'
);

-- Annulation de factures déjà dispensées (directeur financier) -----------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.cancel_invoice((pg_temp.invoice('DOSSOU')).id, 'Erreur de patient')$$,
                'une facture entièrement dispensée s''annule');
select lives_ok($$select public.cancel_invoice((pg_temp.invoice('AGOSSOU')).id, 'Erreur d''acte')$$,
                'une facture dispensée en partie et payée s''annule');
select is(
  (select row(w.status, w.amount)::text from public.invoice_waivers w
   where w.invoice_id = (select i.id from public.invoices i where i.patient_id = pg_temp.pid('AGOSSOU'))),
  '(CANCELLED,3000)', 'la dispense est annulée, son montant gardé pour l''historique'
);
select is((select status::text from public.payments where patient_id = pg_temp.pid('AGOSSOU')), 'CANCELLED',
          'le paiement du reste est annulé (à rembourser)');

-- Caisse : une dispense n'est pas de l'argent ---------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(
  (public.close_cash_session((select id from public.cash_sessions where status = 'OPEN'), 15000)).expected_cash,
  15000, 'espèces attendues : fond 10 000 + 5 000 (HOUNKPÈ), sans les dispenses ni le paiement annulé'
);

-- Rapport mensuel des dispenses -----------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok($$select public.waiver_report('00000000-0000-4000-8000-000000000101')$$, '42501', null, 'l''accueil ne lit pas le rapport');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.waiver_report('00000000-0000-4000-8000-000000000101')$$, '42501', null, 'le médecin non plus');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
create temp table rep as select public.waiver_report('00000000-0000-4000-8000-000000000101') as r;
select is((select row((r ->> 'granted_count')::int, (r ->> 'granted_amount')::int, (r ->> 'refused_count')::int, (r ->> 'cancelled_count')::int)::text from rep),
          (select row(count(*) filter (where status = 'GRANTED')::int, coalesce(sum(amount) filter (where status = 'GRANTED'), 0)::int,
                      count(*) filter (where status = 'REFUSED')::int, count(*) filter (where status = 'CANCELLED' and amount is not null)::int)::text
           from public.invoice_waivers where decided_at is not null), 'totaux du mois : accordées, refusées, annulées ensuite');
select ok((select (r ->> 'granted_count')::int > 0 and jsonb_array_length(r -> 'lines') = (r ->> 'granted_count')::int from rep), 'une ligne par dispense accordée');
select is((select sum((d ->> 'amount')::int)::int from rep, jsonb_array_elements(r -> 'by_decider') d), (select (r ->> 'granted_amount')::int from rep), 'le total par responsable tombe juste');
select is((select r ->> 'granted_count' from (select public.waiver_report('00000000-0000-4000-8000-000000000101', date '2020-01-15') as r) x), '0', 'un autre mois : rien');

-- Écriture directe interdite ---------------------------------------------------------
select throws_ok($$update public.invoice_waivers set amount = 1$$, '42501', null,
                 'personne ne modifie une dispense en direct');
select throws_ok(
  $$insert into public.invoice_waivers (organization_id, facility_id, invoice_id, reason_type, request_comment, requested_by)
    values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
            (pg_temp.invoice('DOSSOU')).id, 'INDIGENT', 'x', auth.uid())$$,
  '42501', null, 'personne n''écrit une dispense en direct'
);

select * from finish();
rollback;
