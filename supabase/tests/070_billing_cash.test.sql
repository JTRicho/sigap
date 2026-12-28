-- Caisse : session, facturation et encaissement dans le circuit, annulation, clôture, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(91);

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
  where p.last_name = p_last_name and e.status = 'OPEN'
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
create function pg_temp.session() returns uuid language sql security definer as $$
  select id from public.cash_sessions order by status = 'OPEN' desc, status = 'CLOSED' desc limit 1
$$;
create function pg_temp.invoice(p_last_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i join public.patients p on p.id = i.patient_id
  where p.last_name = p_last_name order by i.issued_at desc limit 1
$$;
create function pg_temp.payment(p_last_name text) returns public.payments language sql security definer as $$
  select y.* from public.payments y join public.patients p on p.id = y.patient_id
  where p.last_name = p_last_name order by y.paid_at desc limit 1
$$;
create function pg_temp.session_row() returns public.cash_sessions language sql security definer as $$
  select * from public.cash_sessions order by status = 'OPEN' desc, status = 'CLOSED' desc limit 1
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.qid(text), pg_temp.eid(text),
  pg_temp.tid(text), pg_temp.sid(text), pg_temp.mid(text), pg_temp.register(), pg_temp.session(),
  pg_temp.invoice(text), pg_temp.payment(text), pg_temp.session_row() to authenticated;

-- Consultation minimale signée (motif, diagnostic principal libre), qui termine le passage.
create function pg_temp.consult(p_ticket uuid) returns void language plpgsql as $f$
declare
  c public.consultations;
begin
  c := public.start_consultation(p_ticket);
  c := public.save_consultation_draft(c.id, c.updated_at, 'Motif', null, null, null,
         jsonb_build_array(jsonb_build_object('free_text', 'Bilan', 'diagnosis_type', 'PRIMARY')));
  perform public.sign_consultation(c.id, c.updated_at, p_ticket);
end;
$f$;
grant execute on function pg_temp.consult(uuid) to authenticated;


select is(
  (select count(*)::int from pg_tables where schemaname = 'public'
     and tablename in ('payment_methods', 'service_catalog', 'cash_registers', 'cash_sessions', 'invoices',
                       'invoice_items', 'payments', 'payment_allocations')),
  8, 'les 8 tables de la caisse existent'
);
select ok(exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                  join public.permissions p on p.id = rp.permission_id
                  where r.code = 'DIRECTEUR_FINANCIER' and p.code = 'billing.manage_prices'),
          'le directeur financier gère le catalogue des prix');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Circuit : accueil → constantes → caisse
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select is((select count(*)::int from public.service_catalog where is_active and category not in ('SURGERY', 'HOSPITALIZATION') and code !~ '^(SI|PE)-' and not price_to_set
             and id not in (select service_catalog_id from public.delivery_forfaits)
             and id not in (select service_catalog_id from public.lab_tests)
             and id not in (select service_catalog_id from public.imaging_exams)
             and id not in (select service_catalog_id from public.document_services)), 9, 'l''accueil voit le catalogue');
select lives_ok($$select public.open_encounter(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101')$$,
                'venue ouverte pour DOSSOU');
-- Urgence envoyée directement en consultation : elle paiera après.
select lives_ok($$select public.open_encounter(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                    'Douleur thoracique', 'URGENT', pg_temp.qid('CONSULTATION'))$$,
                'urgence envoyée directement en consultation');
select throws_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$,
                 '42501', 'Vous n''avez pas le droit d''ouvrir une session de caisse.',
                 'l''accueil n''ouvre pas de session de caisse');

-- Le directeur financier prépare deux actes : un très cher, un retiré du catalogue.
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.save_catalog_item(null, 'chir-lourde', 'Chirurgie lourde', 'SURGERY', 60000000)$$,
                'acte ajouté au catalogue (code mis en majuscules)');
select lives_ok($$select public.save_catalog_item(null, 'OLD', 'Ancien acte', 'OTHER', 1000, 0, false)$$,
                'acte désactivé ajouté');

select pg_temp.login('00000000-0000-4000-8000-000000001003');
select lives_ok(
  $$select public.start_ticket(t.id) from public.call_next_ticket(pg_temp.qid('VITALS')) t$$, 'appelé aux constantes');
select lives_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      pg_temp.eid('DOSSOU'), p_weight => 70, p_complete_ticket_id => pg_temp.tid('DOSSOU'))$$,
  'constantes saisies : le patient part à la caisse');
select is((select count(*)::int from public.invoices), 0, 'l''aide-soignant ne voit pas les factures');

-- Caissier
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok(
  $$select public.start_ticket(t.id) from public.call_next_ticket(pg_temp.qid('CASHIER')) t$$, 'appelé à la caisse');
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('CASH'),
      pg_temp.eid('DOSSOU'), 5000)$$,
  '22023', 'Ouvrez d''abord votre session de caisse.', 'pas d''encaissement sans session ouverte'
);
select throws_ok($$select public.open_cash_session(pg_temp.register(), -1)$$,
                 '22023', 'Fond de caisse invalide (0 à 100 000 000 FCFA).', 'fond de caisse négatif refusé');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$, 'session ouverte avec 10 000 FCFA');
select throws_ok($$select public.open_cash_session(pg_temp.register(), 0)$$,
                 '22023', 'Vous avez déjà une session de caisse ouverte. Clôturez-la d''abord.',
                 'une seule session ouverte par caissier');

-- Contrôles de saisie
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      '[]'::jsonb, pg_temp.mid('CASH'), pg_temp.eid('DOSSOU'), 5000)$$,
  '22023', 'Ajoutez au moins un acte à la facture.', 'facture vide refusée'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('IN-INJ')),
                        jsonb_build_object('service_id', pg_temp.sid('IN-INJ'))),
      pg_temp.mid('CASH'), pg_temp.eid('DOSSOU'), 5000)$$,
  '22023', 'L''acte « Injection » est en double : modifiez plutôt la quantité.', 'acte en double refusé'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', 'pas-un-uuid')), pg_temp.mid('CASH'), null, 5000)$$,
  '22023', 'Une ligne de la facture est invalide.', 'ligne illisible refusée'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('IN-INJ'), 'quantity', 0)),
      pg_temp.mid('CASH'), null, 5000)$$,
  '22023', 'Quantité invalide pour « Injection » (1 à 100).', 'quantité nulle refusée'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('MTN'),
      pg_temp.eid('DOSSOU'))$$,
  '22023', 'Saisissez la référence de la transaction (MTN Mobile Money).', 'référence mobile money obligatoire'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('MTN'),
      pg_temp.eid('DOSSOU'), 5000, 'REF1')$$,
  '22023', 'Le montant remis ne se saisit que pour les espèces.', 'montant remis réservé aux espèces'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('CASH'),
      pg_temp.eid('DOSSOU'), 4000)$$,
  '22023', 'Le montant remis doit couvrir le total (5000 FCFA).', 'espèces insuffisantes refusées'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('CASH'),
      pg_temp.eid('DOSSOU'), 5000, null, pg_temp.qid('VITALS'))$$,
  '22023', 'Ce ticket ne correspond pas à cette venue.', 'un ticket étranger est refusé'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('OLD'))), pg_temp.mid('CASH'), null, 5000)$$,
  '22023', 'L''acte « Ancien acte » n''est plus proposé : retirez-le de la facture.', 'acte désactivé refusé'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('IN-INJ'), 'quantity', null)),
      pg_temp.mid('CASH'), null, 5000)$$,
  '22023', 'Quantité invalide pour « Injection » (1 à 100).', 'quantité vide refusée'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CHIR-LOURDE'), 'quantity', 2)),
      pg_temp.mid('MTN'), null, null, 'X1')$$,
  '22023', 'Montant trop élevé pour une facture (100 000 000 FCFA au plus).', 'montant trop élevé refusé proprement'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('CASH'),
      pg_temp.eid('DOSSOU'), 5000, null, null, 4500)$$,
  '40001', 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (5000 FCFA).',
  'total affiché différent : refus'
);
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('CASH'),
      pg_temp.eid('DOSSOU'), 5000, null, pg_temp.tid('HOUNKPÈ'))$$,
  '22023', 'Ce ticket ne correspond pas à cette venue.', 'le ticket d''un autre patient est refusé'
);
select is((select count(*)::int from public.invoices), 0, 'aucune facture laissée par les refus');

-- Encaissement réussi : consultation 5 000 + 2 injections 2 000 = 7 000 ; remis 10 000.
select is(
  (select r ->> 'change_given' from public.create_invoice_and_pay(
     pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
     jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN')),
                       jsonb_build_object('service_id', pg_temp.sid('IN-INJ'), 'quantity', 2)),
     pg_temp.mid('CASH'), pg_temp.eid('DOSSOU'), 10000, null, pg_temp.tid('DOSSOU')) r),
  '3000', 'facture encaissée : 3 000 FCFA de monnaie à rendre'
);
select matches((pg_temp.invoice('DOSSOU')).invoice_number, '^FAC-[0-9]{4}-000001$', 'numéro de facture FAC');
select matches((pg_temp.payment('DOSSOU')).payment_number, '^PAY-[0-9]{4}-000001$', 'numéro de paiement PAY');
select is((pg_temp.invoice('DOSSOU')).status, 'PAID', 'la facture est soldée');
select is((pg_temp.invoice('DOSSOU')).total_amount, 7000, 'total de 7 000 FCFA');
select is((select balance_due from public.invoice_balances where invoice_id = (pg_temp.invoice('DOSSOU')).id), 0,
          'reste à payer nul');
select is((select array_agg(description || ':' || quantity || 'x' || unit_price || '=' || line_total order by line_number)
           from public.invoice_items),
          array['Consultation générale:1x5000=5000', 'Injection:2x1000=2000'], 'lignes au prix du catalogue');
select is((select q.code from public.queue_tickets t join public.queues q on q.id = t.queue_id
           where t.id = pg_temp.tid('DOSSOU')), 'CONSULTATION', 'le patient part en consultation');

-- Deuxième patient, hors circuit : espèces (sera annulé) ; troisième : mobile money.
select lives_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('TOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-CTL'))), pg_temp.mid('CASH'), null, 3000)$$,
  'facture sans venue, payée en espèces'
);
select lives_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-PNT'))), pg_temp.mid('MOOV'), null, null,
      '  MOOV-778899  ')$$,
  'facture payée par Moov Money'
);
select is((pg_temp.payment('AGOSSOU')).reference, 'MOOV-778899', 'référence enregistrée sans espaces');
select throws_like(
  $$select public.create_invoice_and_pay(pg_temp.pid('KPADONOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('IN-INJ'))), pg_temp.mid('MOOV'), null, null,
      'moov-778899')$$,
  'Cette référence a déjà été utilisée (PAY-%', 'une référence mobile money ne sert qu''une fois'
);

-- L'urgence paie : sa venue en cours est rattachée d'office ; un double envoi ne facture qu'une fois.
select lives_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('MTN'), null, null,
      'MTN-1', null, 5000, '11111111-1111-4111-8111-111111111111')$$,
  'urgence facturée sans préciser la venue'
);
select is(
  (select r ->> 'invoice_number' from public.create_invoice_and_pay(pg_temp.pid('HOUNKPÈ'),
     '00000000-0000-4000-8000-000000000101',
     jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CO-GEN'))), pg_temp.mid('MTN'), null, null,
     'MTN-1', null, 5000, '11111111-1111-4111-8111-111111111111') r),
  (pg_temp.invoice('HOUNKPÈ')).invoice_number::text, 'la même demande renvoyée rend la même facture'
);
select is((select count(*)::int from public.invoices where patient_id = pg_temp.pid('HOUNKPÈ')), 1,
          'une seule facture malgré le double envoi');
select is((pg_temp.invoice('HOUNKPÈ')).encounter_id, pg_temp.eid('HOUNKPÈ'), 'facture rattachée à la venue en cours');

select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok($$select public.cancel_encounter(pg_temp.eid('HOUNKPÈ'), 'Patient reparti')$$,
                 '22023', 'Cette venue a été payée : faites d''abord annuler la facture par le directeur financier.',
                 'une venue payée ne s''annule pas en silence');
select pg_temp.login('00000000-0000-4000-8000-000000001004');

-- Le caissier n'annule pas et ne touche pas aux prix ; aucune écriture directe.
select throws_ok($$select public.cancel_invoice((pg_temp.invoice('TOSSOU')).id, 'erreur')$$,
                 '42501', 'Vous n''avez pas le droit d''annuler une facture.', 'le caissier n''annule pas');
select throws_ok($$select public.save_catalog_item(null, 'ECHO', 'Échographie', 'IMAGING', 15000)$$,
                 '42501', 'Vous n''avez pas le droit de modifier le catalogue des prix.',
                 'le caissier ne modifie pas les prix');
select throws_ok($$update public.invoices set total_amount = 1$$, '42501', null, 'pas de modification directe d''une facture');
select throws_ok($$delete from public.payments$$, '42501', null, 'pas de suppression directe d''un paiement');

-- Le médecin ne voit ni les factures, ni les paiements, ni les sessions.
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select count(*)::int from public.invoices), 0, 'le médecin ne voit pas les factures');
select is((select count(*)::int from public.invoice_balances), 0, 'ni les restes à payer');
-- Le médecin termine la consultation de l'urgence : la venue est close.
select lives_ok(
  $$select public.call_ticket(pg_temp.tid('HOUNKPÈ')), public.start_ticket(pg_temp.tid('HOUNKPÈ')),
           pg_temp.consult(pg_temp.tid('HOUNKPÈ'))$$, 'consultation de l''urgence terminée');

-- Un acte ajouté après la consultation se facture encore sur la venue terminée.
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('PA-SIM'))), pg_temp.mid('CASH'),
      (pg_temp.invoice('HOUNKPÈ')).encounter_id, 2000)$$,
  'acte facturé sur une venue terminée'
);
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select count(*)::int from public.payments) + (select count(*)::int from public.cash_sessions), 0,
          'le médecin ne voit ni les paiements ni les sessions de caisse');

-- ---------------------------------------------------------------------------
-- Directeur financier : prix, annulation
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select is((select count(*)::int from public.cash_sessions), 1, 'le directeur financier voit la session du caissier');
select lives_ok(
  $$select public.save_catalog_item(c.id, c.code, c.name, c.category, 6000, 0, true, c.updated_at)
    from public.service_catalog c where c.code = 'CO-GEN'$$,
  'le directeur financier change le prix de la consultation');
select is((select unit_price from public.invoice_items where line_number = 1
           and invoice_id = (pg_temp.invoice('DOSSOU')).id), 5000, 'la facture déjà émise garde l''ancien prix');
select throws_ok(
  $$select public.save_catalog_item(pg_temp.sid('CO-GEN'), 'CO-GEN', 'Consultation générale', 'CONSULTATION',
      7000, 0, true, '2000-01-01'::timestamptz)$$,
  '40001', 'Cet acte a été modifié entre-temps. Rechargez-le avant de le modifier.', 'modification concurrente refusée'
);
select throws_ok($$select public.save_catalog_item(null, 'in-inj', 'Autre injection', 'NURSING', 500)$$,
                 '22023', 'Le code IN-INJ est déjà utilisé.', 'code d''acte unique');
select throws_ok($$select public.cancel_invoice((pg_temp.invoice('TOSSOU')).id, '   ')$$,
                 '22023', 'Indiquez le motif de l''annulation.', 'motif d''annulation obligatoire');
select lives_ok($$select public.cancel_invoice((pg_temp.invoice('TOSSOU')).id, 'Patient facturé par erreur')$$,
                'facture annulée par le directeur financier');
select is((pg_temp.payment('TOSSOU')).status, 'CANCELLED', 'son paiement est annulé aussi');
select is((select balance_due from public.invoice_balances where invoice_id = (pg_temp.invoice('TOSSOU')).id), 3000,
          'le paiement annulé ne compte plus');
select throws_ok($$select public.cancel_invoice((pg_temp.invoice('TOSSOU')).id, 'encore')$$,
                 '22023', 'Cette facture est déjà annulée.', 'pas de double annulation');
select throws_ok($$select public.validate_cash_session(pg_temp.session())$$,
                 '22023', 'Seule une session clôturée et pas encore validée peut être validée.',
                 'une session ouverte ne se valide pas');

-- ---------------------------------------------------------------------------
-- Clôture : attendu = 10 000 de fond + 7 000 + 2 000 en espèces (3 000 annulés, mobile money exclu).
-- ---------------------------------------------------------------------------
select throws_ok($$select public.close_cash_session(pg_temp.session(), 16500)$$,
                 '42501', 'Vous ne pouvez clôturer que votre propre session de caisse.',
                 'seul le caissier clôture sa session');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.close_cash_session(pg_temp.session(), 18500, 'Manque 500')$$, 'session clôturée');
select is(array[(pg_temp.session_row()).expected_cash, (pg_temp.session_row()).cash_difference],
          array[19000, -500], 'espèces attendues 19 000, écart −500');
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('ADJOVI'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('PA-SIM'))), pg_temp.mid('CASH'), null, 2000)$$,
  '22023', 'Ouvrez d''abord votre session de caisse.', 'plus d''encaissement après la clôture'
);
select throws_ok($$select public.validate_cash_session(pg_temp.session(), 'ok')$$,
                 '42501', 'Vous n''avez pas le droit de valider une clôture de caisse.',
                 'le caissier ne valide pas sa clôture');

select pg_temp.login('00000000-0000-4000-8000-000000001009');
select throws_ok($$select public.cancel_invoice((pg_temp.invoice('DOSSOU')).id, 'erreur')$$,
                 '22023', 'La caisse de ce paiement est clôturée : ordonnez plutôt son remboursement, un caissier dont la caisse est ouverte rendra l''argent.',
                 'pas d''annulation simple après la clôture : un remboursement s''ordonne');
select throws_ok($$select public.validate_cash_session(pg_temp.session())$$,
                 '22023', 'Il y a un écart de caisse : indiquez un commentaire.', 'commentaire obligatoire si écart');
select lives_ok($$select public.validate_cash_session(pg_temp.session(), 'Écart expliqué par le caissier')$$,
                'clôture validée');
select is((pg_temp.session_row()).status, 'VALIDATED', 'la session est validée');

-- Caissier absent : le comptable clôture sa session, avec un motif ; le directeur financier valide.
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 5000)$$, 'nouvelle session ouverte');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select throws_ok($$select public.force_close_cash_session(pg_temp.session(), 5000, 'Caissier malade')$$,
                 '42501', 'Vous n''avez pas le droit de clôturer la session d''un caissier.',
                 'le directeur financier ne clôture pas une caisse lui-même');
select pg_temp.login('00000000-0000-4000-8000-000000001011');
select is((select count(*)::int from public.cash_sessions where status = 'OPEN'), 1,
          'le comptable voit la session ouverte du caissier');
select ok((select count(*) from public.payments p join public.patients pa on pa.id = p.patient_id) > 0,
          'le comptable lit les encaissements et les noms des patients (écran de la session)');
select throws_ok($$select public.force_close_cash_session(pg_temp.session(), 5000, '')$$,
                 '22023', 'Indiquez le motif de la clôture.', 'motif obligatoire pour clôturer à la place du caissier');
select lives_ok($$select public.force_close_cash_session(pg_temp.session(), 5000, 'Caissier malade')$$,
                'session du caissier absent clôturée par le comptable');
select is(array[(pg_temp.session_row()).status::text, (pg_temp.session_row()).closed_by::text],
          array['CLOSED', '00000000-0000-4000-8000-000000001011'], 'clôture faite et signée par le comptable');
select throws_ok($$select public.validate_cash_session(pg_temp.session(), 'ok')$$,
                 '42501', 'Vous n''avez pas le droit de valider une clôture de caisse.',
                 'le comptable ne valide pas');
select throws_ok($$select public.cancel_invoice((pg_temp.invoice('DOSSOU')).id, 'erreur')$$,
                 '42501', 'Vous n''avez pas le droit d''annuler une facture.', 'le comptable n''annule pas');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.validate_cash_session(pg_temp.session(), 'Clôture du comptable vérifiée')$$,
                'le directeur financier valide la clôture faite par le comptable');
-- Cumul des rôles comptable + directeur financier : celui qui valide ne clôture toujours pas.
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 0)$$, 'encore une session ouverte');
reset role;
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001011', id, null from public.roles where code = 'DIRECTEUR_FINANCIER';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001011');
select throws_ok($$select public.force_close_cash_session(pg_temp.session(), 0, 'Caissier malade')$$,
                 '42501', 'Le directeur financier ne clôture pas une caisse lui-même : demandez au comptable.',
                 'cumul comptable + directeur financier : pas de clôture');
-- Patient payé (session déjà clôturée) reparti avant le médecin : la venue s'annule, la facture reste.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.cancel_encounter(pg_temp.eid('DOSSOU'), 'Patient reparti')$$,
                'venue payée annulable une fois la caisse clôturée');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select is((pg_temp.invoice('DOSSOU')).status::text, 'PAID', 'la facture reste payée (remboursement à traiter à part)');

-- L'administrateur (audit.view sans billing.view) ne lit pas l'audit de la caisse.
select pg_temp.login('00000000-0000-4000-8000-000000001001');
select is((select count(*)::int from public.audit_logs where module = 'billing'), 0,
          'l''audit de la caisse est réservé à ceux qui voient la facturation');

select * from finish();
rollback;
