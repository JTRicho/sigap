-- Bloc opératoire : facturation au forfait (liste à facturer, encaissement, dispense,
-- une seule facture par intervention, annulation par le directeur financier, droits).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(40);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.proc(p_code text) returns uuid language sql security definer as $$
  select id from public.surgical_procedures where code = p_code
$$;
create function pg_temp.room(p_code text) returns uuid language sql security definer as $$
  select id from public.operating_rooms where code = p_code
$$;
create function pg_temp.svc(p_code text) returns uuid language sql security definer as $$
  select id from public.service_catalog where code = p_code
$$;
create function pg_temp.mid(p_code text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p_code
$$;
create function pg_temp.register() returns uuid language sql security definer as $$
  select id from public.cash_registers where code = 'CAISSE-1'
$$;
create function pg_temp.surg(p_last_name text) returns public.surgeries language sql security definer as $$
  select s.* from public.surgeries s join public.patients p on p.id = s.patient_id
  where p.last_name = p_last_name order by s.created_at desc, s.surgery_number desc limit 1
$$;
create function pg_temp.sid(p_last_name text) returns uuid language sql security definer as $$
  select (pg_temp.surg(p_last_name)).id
$$;
-- Facture non annulée de l'intervention (lue sans RLS).
create function pg_temp.inv(p_last_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.surgery_id = pg_temp.sid(p_last_name) and i.status <> 'CANCELLED'
$$;
create function pg_temp.schedule(p_last_name text, p_room text, p_start timestamptz)
returns public.surgeries language sql as $$
  select public.schedule_surgery(pg_temp.sid(p_last_name), (pg_temp.surg(p_last_name)).updated_at, pg_temp.room(p_room),
                                 p_start, 60, '00000000-0000-4000-8000-000000001006',
                                 '00000000-0000-4000-8000-000000001007', '[]'::jsonb)
$$;
create function pg_temp.to_bill() returns text[] language sql as $$
  select coalesce(array_agg(t.surgery_number::text order by t.surgery_number), '{}')
  from public.surgeries_to_bill('00000000-0000-4000-8000-000000000101') t
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.proc(text), pg_temp.room(text),
  pg_temp.svc(text), pg_temp.mid(text), pg_temp.register(), pg_temp.surg(text), pg_temp.sid(text),
  pg_temp.inv(text), pg_temp.schedule(text, text, timestamptz), pg_temp.to_bill() to authenticated;

select ok((select bool_and(is_active) from public.service_catalog where category = 'SURGERY'),
          'les forfaits du bloc sont actifs au catalogue');

set local role authenticated;

-- Préparation : trois demandes, deux programmées, une annulée --------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select public.request_surgery(pg_temp.pid(n), '00000000-0000-4000-8000-000000000101',
                                                pg_temp.proc(c), 'ELECTIVE', 'Indication de test')
                  from (values ('DOSSOU', 'APPEND'), ('HOUNKPÈ', 'HERNIE'), ('AGOSSOU', 'PARAGE'), ('TOSSOU', 'HYDRO')) v (n, c)$$,
                'quatre interventions demandées');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-1', date_trunc('day', now()) + interval '3 days 8 hours'),
                         pg_temp.schedule('HOUNKPÈ', 'BLOC-2', date_trunc('day', now()) + interval '3 days 10 hours'),
                         pg_temp.schedule('TOSSOU', 'BLOC-3', date_trunc('day', now()) + interval '3 days 12 hours')$$,
                'trois interventions programmées');
select lives_ok($$select public.cancel_surgery(pg_temp.sid('TOSSOU'), 'Patient transféré')$$, 'une intervention annulée');

-- Droits de lecture ---------------------------------------------------------------
select throws_ok($$select pg_temp.to_bill()$$, '42501', 'Vous n''avez pas le droit de facturer dans cet établissement.',
                 'le chirurgien ne voit pas la liste de la caisse');
select is((public.surgery_billing(pg_temp.sid('DOSSOU')) ->> 'status'), 'NOT_BILLED',
          'le chirurgien voit que le forfait n''est pas facturé');

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.surgery_billing(pg_temp.sid('DOSSOU'))$$, 'P0002', 'Cette intervention est introuvable.',
                 'le caissier ne lit pas le bloc');
select is(pg_temp.to_bill(),
          array[(pg_temp.surg('DOSSOU')).surgery_number::text, (pg_temp.surg('HOUNKPÈ')).surgery_number::text],
          'à facturer : les interventions programmées seulement (ni demandée, ni annulée)');
select is((select t.unit_price from public.surgeries_to_bill('00000000-0000-4000-8000-000000000101') t
           where t.surgery_id = pg_temp.sid('DOSSOU')), 200000, 'le forfait est au prix du catalogue');

-- Encaissement ----------------------------------------------------------------------
select throws_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 200000)$$,
                 '22023', 'Ouvrez d''abord votre session de caisse.', 'pas d''encaissement sans session');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$, 'session ouverte');

select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.svc('CHIR-APPEND'))), pg_temp.mid('CASH'), null, 200000)$$,
  '22023', 'Un forfait du bloc se facture depuis l''intervention (liste « Forfaits du bloc à facturer » de la caisse).',
  'un forfait du bloc ne se facture pas à la main');
select throws_ok($$select public.bill_surgery(pg_temp.sid('AGOSSOU'), pg_temp.mid('CASH'), 50000)$$,
                 '22023', 'Cette intervention n''est pas encore programmée : rien à facturer pour l''instant.',
                 'intervention seulement demandée : rien à facturer');
select throws_ok($$select public.bill_surgery(pg_temp.sid('TOSSOU'), pg_temp.mid('CASH'), 200000)$$,
                 '22023', 'Cette intervention est annulée : rien à facturer.', 'intervention annulée : rien à facturer');
select throws_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 150000)$$,
                 '22023', 'Le montant remis doit couvrir le total (200000 FCFA).', 'montant remis insuffisant');
select throws_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 200000, null, 180000)$$,
                 '40001', 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (200000 FCFA).',
                 'prix changé depuis l''affichage');
select is((select count(*)::int from public.invoices), 0, 'aucune facture laissée par les refus');

select lives_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 250000, null, 200000,
                                             'a0000000-0000-4000-8000-000000000001')$$,
                'le caissier encaisse le forfait');
select is((pg_temp.inv('DOSSOU')).status::text, 'PAID', 'facture du forfait payée');
select is((pg_temp.inv('DOSSOU')).total_amount, 200000, 'montant du forfait');
select is((select description::text from public.invoice_items where invoice_id = (pg_temp.inv('DOSSOU')).id),
          'Forfait appendicectomie', 'une seule ligne : le forfait');
select is((public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 250000, null, 200000,
                               'a0000000-0000-4000-8000-000000000001') ->> 'invoice_id')::uuid,
          (pg_temp.inv('DOSSOU')).id, 'double clic : même facture rendue');
select is((select count(*)::int from public.invoices where surgery_id = pg_temp.sid('DOSSOU')), 1,
          'une seule facture pour l''intervention');
select throws_like($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 200000)$$,
                   'Cette intervention est déjà facturée (%).', 'pas de deuxième facture');
select throws_ok($$select public.bill_surgery(pg_temp.sid('HOUNKPÈ'), pg_temp.mid('CASH'), 200000, null, null,
                                              'a0000000-0000-4000-8000-000000000001')$$,
                 '22023', 'Cette demande a déjà servi pour une autre facture.',
                 'l''identifiant d''une autre facture est refusé');
select is(pg_temp.to_bill(), array[(pg_temp.surg('HOUNKPÈ')).surgery_number::text],
          'l''intervention facturée sort de la liste');
select throws_ok($$update public.invoices set surgery_id = null$$, '42501', null,
                 'personne ne modifie le lien facture-intervention');

-- Dispense ---------------------------------------------------------------------------
select throws_ok($$select public.request_surgery_waiver(pg_temp.sid('HOUNKPÈ'), 'INDIGENT', '  ')$$,
                 '22023', 'Expliquez la situation du patient (500 caractères au plus).', 'explication obligatoire');
select lives_ok($$select public.request_surgery_waiver(pg_temp.sid('HOUNKPÈ'), 'INDIGENT', 'Famille sans ressources', 150000)$$,
                'le caissier demande une dispense pour le forfait');
select is((pg_temp.inv('HOUNKPÈ')).status::text, 'ISSUED', 'forfait facturé, à payer');
select is(pg_temp.to_bill(), '{}'::text[], 'plus rien à facturer');

select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is(public.surgery_billing(pg_temp.sid('DOSSOU')),
          jsonb_build_object('status', 'PAID', 'invoice_number', (pg_temp.inv('DOSSOU')).invoice_number),
          'le chirurgien voit que le forfait est payé');
select is(public.surgery_billing(pg_temp.sid('HOUNKPÈ')) ->> 'status', 'DUE', 'forfait en attente de dispense : à payer');

select pg_temp.login('00000000-0000-4000-8000-000000001013');
select lives_ok($$select public.decide_invoice_waiver(w.id, true, 150000, 'Accordé')
                  from public.invoice_waivers w where w.invoice_id = (pg_temp.inv('HOUNKPÈ')).id$$,
                'le médecin-chef accorde la dispense totale');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is(public.surgery_billing(pg_temp.sid('HOUNKPÈ')) ->> 'status', 'PAID', 'dispense totale : forfait réglé');

-- Annulation par le directeur financier --------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.cancel_invoice((pg_temp.inv('DOSSOU')).id, 'Erreur de patient')$$,
                'le directeur financier annule la facture du forfait');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is(public.surgery_billing(pg_temp.sid('DOSSOU')) ->> 'status', 'NOT_BILLED',
          'facture annulée : forfait de nouveau à facturer');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.to_bill(), array[(pg_temp.surg('DOSSOU')).surgery_number::text],
          'l''intervention revient dans la liste de la caisse');
select lives_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 200000)$$,
                'elle se facture à nouveau');
select is((select count(*)::int from public.invoices where surgery_id = pg_temp.sid('DOSSOU')), 2,
          'deux factures : une annulée, une payée');

select * from finish();
rollback;
