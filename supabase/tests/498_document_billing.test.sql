-- Documents médicaux : prix au catalogue, ligne à la caisse, duplicata, correction, annulation.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

-- 2 accueil · 4 caisse · 5 médecin · 9 directeur financier
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p and first_name = 'Test' $$;
create function pg_temp.today() returns date language sql as $$ select app.org_today(pg_temp.org()) $$;
create function pg_temp.svc(p text) returns public.service_catalog language sql security definer as $$
  select c.* from public.service_catalog c where c.organization_id = pg_temp.org() and c.code = p $$;
create function pg_temp.set_price(p text, p_price int, p_active boolean default true) returns void language sql security definer as $$
  update public.service_catalog set unit_price = p_price, insured_price = p_price, price_to_set = false, is_active = p_active
  where organization_id = pg_temp.org() and code = p $$;
create function pg_temp.con(p text) returns public.consultations language sql security definer as $$
  select c.* from public.consultations c where c.patient_id = pg_temp.pid(p) order by c.consultation_date desc limit 1 $$;
create function pg_temp.doc(p text) returns public.medical_documents language sql security definer as $$
  select d.* from public.medical_documents d where d.patient_id = pg_temp.pid(p) order by d.document_number desc limit 1 $$;
create function pg_temp.chg(p text) returns public.document_charges language sql security definer as $$
  select c.* from public.document_charges c where c.document_id = (pg_temp.doc(p)).id and c.print_id is null $$;
create function pg_temp.dup(p text) returns public.document_charges language sql security definer as $$
  select c.* from public.document_charges c where c.document_id = (pg_temp.doc(p)).id and c.print_id is not null order by c.cancelled_at nulls first limit 1 $$;
create function pg_temp.dups(p text) returns int language sql security definer as $$
  select count(*)::int from public.document_charges c where c.document_id = (pg_temp.doc(p)).id and c.print_id is not null and c.cancelled_at is null $$;
create function pg_temp.inv(p text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.patient_id = pg_temp.pid(p) order by i.invoice_number desc limit 1 $$;
create function pg_temp.release(p text) returns void language sql security definer as $$
  update public.invoices set status = 'CANCELLED', cancelled_at = now(), cancelled_by = '00000000-0000-4000-8000-000000001009', cancel_reason = 'Essai'
  where id = (pg_temp.inv(p)).id $$;
create function pg_temp.cash() returns uuid language sql security definer as $$ select id from public.payment_methods where code = 'CASH' $$;
create function pg_temp.give(p text, p_kind text, p_details jsonb default null, p_body text default null, p_replaces uuid default null, p_rest_days int default null)
returns public.medical_documents language sql as $$
  select public.issue_medical_document(pg_temp.pid(p), p_kind, gen_random_uuid(), p_consultation_id => (pg_temp.con(p)).id, p_details => p_details, p_body => p_body,
    p_rest_from => case when p_rest_days is not null then pg_temp.today() end, p_rest_days => p_rest_days,
    p_replaces_id => p_replaces, p_replace_reason => case when p_replaces is not null then 'Erreur de saisie' end) $$;
create function pg_temp.fit(p text, p_purpose text, p_replaces uuid default null) returns public.medical_documents language sql as $$
  select pg_temp.give(p, 'FITNESS', jsonb_build_object('purpose', p_purpose, 'activity', 'Football', 'conclusion', 'FIT'), null, p_replaces) $$;
create function pg_temp.todo(p text) returns text[] language sql as $$
  select array_agg(t.service_name || case when t.is_duplicate then ' (duplicata)' else '' end order by t.is_duplicate, t.service_name)
  from public.documents_to_bill(pg_temp.fac()) t where t.patient_id = pg_temp.pid(p) $$;
create function pg_temp.pay(p_charge uuid, p_total int, p_req uuid default gen_random_uuid()) returns jsonb language sql as $$
  select public.bill_document(p_charge, pg_temp.cash(), 100000, null, p_total, p_req) $$;

do $$
declare
  n text;
  v_enc uuid;
  v_n int := 0;
begin
  foreach n in array array['ZGEN', 'ZREPOS', 'ZVIEUX', 'ZAPTE', 'ZGROUPE', 'ZASSURE', 'ZVENUE'] loop
    v_n := v_n + 1;
    insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
    values (pg_temp.org(), pg_temp.fac(), n, 'Test', 'M', '1995-01-01');
    -- Faits du dossier posés directement : les parcours eux-mêmes sont testés ailleurs.
    set local session_replication_role = replica;
    insert into public.encounters (organization_id, facility_id, patient_id, encounter_number, daily_number, arrived_at, arrival_date)
    values (pg_temp.org(), pg_temp.fac(), pg_temp.pid(n), 'T-' || n, 9000 + v_n, now() - interval '1 hour', pg_temp.today()) returning id into v_enc;
    insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id, consultation_date,
                                      reason, clinical_notes, status, signed_at, signed_by)
    values (pg_temp.org(), pg_temp.fac(), pg_temp.pid(n), v_enc, 'T-' || n, '00000000-0000-4000-8000-000000001005',
            now() - case when n = 'ZVIEUX' then interval '5 days' else interval '1 minute' end, 'Douleur', 'Examen normal', 'SIGNED', now(), '00000000-0000-4000-8000-000000001005');
    set local session_replication_role = origin;
  end loop;
  for n in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', n);
  end loop;
end $$;

-- Catalogue ------------------------------------------------------------------------
select is((select count(*)::int from public.document_services where organization_id = pg_temp.org()), 16, 'chaque type de document a son acte');
select results_eq($$select c.code::text from public.service_catalog c where c.organization_id = pg_temp.org() and c.family_code in ('18-01', '18-06')
                      and not c.price_to_set and c.unit_price = 0 order by 1$$,
                  $$values ('AT-HOS'), ('AT-PRE'), ('AT-SOI'), ('CE-ACC'), ('CE-DEC'), ('CE-GRO')$$, 'gratuits d''office : attestations, décès, grossesse, accouchement');
select is((pg_temp.svc('CE-MED')).price_to_set, true, 'le certificat général attend son prix');
insert into public.organizations (id, code, name) values ('49800000-0000-4000-8000-000000000001', 'N-498', 'Nouvelle clinique');
select app.load_default_catalog('49800000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.document_services where organization_id = '49800000-0000-4000-8000-000000000001'), 16, 'une nouvelle clinique aussi');

-- Sans prix : gratuit --------------------------------------------------------------
set local role authenticated;
select pg_temp.login(5);
select pg_temp.give('ZGEN', 'GENERAL', p_body => 'Bon état général');
select is((pg_temp.chg('ZGEN')).id, null, 'prix à fixer : rien à facturer');
select public.cancel_medical_document((pg_temp.doc('ZGEN')).id, 'Erreur');

reset role;
select pg_temp.set_price('CE-MED', 3000), pg_temp.set_price('CE-REP', 2000), pg_temp.set_price('CE-SPO', 4000), pg_temp.set_price('CE-PRO', 6000), pg_temp.set_price('DC-DUP', 500);
set local role authenticated;

-- Certificat payant ------------------------------------------------------------------
select pg_temp.login(5);
select pg_temp.give('ZGEN', 'GENERAL', p_body => 'Bon état général');
select is((pg_temp.chg('ZGEN')).service_id, (pg_temp.svc('CE-MED')).id, 'un certificat payant crée sa ligne, sans attendre le paiement');
select is(public.document_billing((pg_temp.doc('ZGEN')).id) #>> '{charges,0,status}', 'NOT_BILLED', 'le médecin voit qu''il reste à payer');
select ok(public.document_billing((pg_temp.doc('ZGEN')).id)::text !~ '3000', '… sans le montant');
select is((select count(*)::int from public.document_charges), 0, 'le médecin ne lit pas les lignes de la caisse');
select throws_ok($$select public.documents_to_bill(pg_temp.fac())$$, '42501', null, 'ni la liste à facturer');
select throws_ok($$select pg_temp.pay((pg_temp.chg('ZGEN')).id, 3000)$$, '42501', null, 'et n''encaisse pas');

select pg_temp.login(4);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000);
select is(pg_temp.todo('ZGEN'), array['Certificat médical général'], 'la caisse voit l''acte');
select is((select count(*)::int from public.medical_documents), 0, 'la caisse ne lit pas les documents');
select throws_ok($$select public.document_billing((pg_temp.doc('ZGEN')).id)$$, 'P0002', null, 'ni leur suivi');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('ZGEN'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', (pg_temp.svc('CE-MED')).id)), pg_temp.cash(), null, 5000)$$,
  '22023', 'Un certificat ou une attestation se facture depuis le document délivré (liste « À facturer, par patient » de la caisse).', 'pas ajouté à la main');
select throws_ok($$select pg_temp.pay((pg_temp.chg('ZGEN')).id, 2999)$$, '40001', null, 'le total affiché doit être le bon');
select is(pg_temp.pay((pg_temp.chg('ZGEN')).id, 3000, '49800000-0000-4000-8000-00000000000a') ->> 'status', 'PAID', 'encaissé seul');
select is(pg_temp.pay((pg_temp.chg('ZGEN')).id, 3000, '49800000-0000-4000-8000-00000000000a') ->> 'invoice_id', (pg_temp.inv('ZGEN')).id::text, 'un double clic rend la même facture');
select throws_ok($$select pg_temp.pay((pg_temp.chg('ZGEN')).id, 3000)$$, '22023', 'Ce document est déjà facturé (' || (pg_temp.inv('ZGEN')).invoice_number || ').', 'pas deux fois');
select is((pg_temp.inv('ZGEN')).encounter_id, null, 'la facture ne se rattache pas à une venue');
select is(pg_temp.todo('ZGEN'), null, 'plus rien à facturer');

-- Duplicata --------------------------------------------------------------------------
select pg_temp.login(5);
select is(public.document_billing((pg_temp.doc('ZGEN')).id) #>> '{charges,0,status}', 'PAID', 'le médecin voit que c''est payé');
select public.record_document_print((pg_temp.doc('ZGEN')).id);
select public.record_document_print((pg_temp.doc('ZGEN')).id, true);
select is(pg_temp.dups('ZGEN'), 0, 'original et feuille ratée : gratuits');
select is(public.document_billing((pg_temp.doc('ZGEN')).id) -> 'duplicate_charged', 'true'::jsonb, 'l''écran prévient : le duplicata sera facturé');
select public.record_document_print((pg_temp.doc('ZGEN')).id);
select is(pg_temp.dups('ZGEN'), 1, 'un duplicata crée sa ligne');
select pg_temp.login(6);
select throws_ok($$select public.withdraw_duplicate_charge((pg_temp.dup('ZGEN')).id)$$, '42501', null, 'un autre médecin ne le retire pas');
select pg_temp.login(4);
select throws_ok($$select public.withdraw_duplicate_charge((pg_temp.dup('ZGEN')).id)$$, 'P0002', null, 'la caisse non plus');
select pg_temp.login(5);
select throws_ok($$select public.withdraw_duplicate_charge((pg_temp.chg('ZGEN')).id)$$, 'P0002', null, 'ni la ligne du document lui-même');
select lives_ok($$select public.withdraw_duplicate_charge((pg_temp.dup('ZGEN')).id)$$, 'lancé par erreur : qui l''a imprimé le retire');
select is(pg_temp.dups('ZGEN'), 0, 'plus rien à payer pour ce duplicata');
select public.record_document_print((pg_temp.doc('ZGEN')).id);
select is(public.document_billing((pg_temp.doc('ZGEN')).id) -> 'duplicate_charged', 'false'::jsonb, 'un seul facturé par jour');
select public.record_document_print((pg_temp.doc('ZGEN')).id);
select is(pg_temp.dups('ZGEN'), 1, 'la deuxième feuille du jour ne coûte rien');

-- Correction après paiement --------------------------------------------------------------
select pg_temp.give('ZGEN', 'GENERAL', p_body => 'Bon état général, sans fièvre', p_replaces => (pg_temp.doc('ZGEN')).id);
select is((pg_temp.chg('ZGEN')).cancelled_at, null, 'le document corrigé reprend la ligne payée');
select is(public.document_billing((pg_temp.doc('ZGEN')).id) #>> '{charges,0,status}', 'PAID', '… et reste payé');
select pg_temp.login(4);
select is(pg_temp.todo('ZGEN'), null, 'rien de nouveau à payer, ni l''ancien duplicata');
-- Facture annulée par la direction : de nouveau à facturer.
select pg_temp.release('ZGEN');
select is(pg_temp.todo('ZGEN'), array['Certificat médical général'], 'facture annulée : de nouveau à facturer');

-- Dispense, puis document annulé ---------------------------------------------------------
select is((public.request_document_waiver((pg_temp.chg('ZGEN')).id, 'INDIGENT', 'Patient sans revenu', 3000, gen_random_uuid())) ? 'invoice_id', true, 'dispense demandée');
select pg_temp.login(5);
select is(public.document_billing((pg_temp.doc('ZGEN')).id) #>> '{charges,0,status}', 'DUE', 'le médecin ne lit pas la demande de dispense');
select public.cancel_medical_document((pg_temp.doc('ZGEN')).id, 'Mauvais patient');
select isnt((pg_temp.chg('ZGEN')).cancelled_at, null, 'document annulé : ligne annulée');
select pg_temp.login(4);
select throws_ok($$select pg_temp.pay((pg_temp.chg('ZGEN')).id, 3000)$$, '22023', 'Ce document a été annulé : rien à facturer.', 'il ne se facture plus');
reset role;
select throws_ok($$update public.invoice_waivers set status = 'GRANTED' where invoice_id = (pg_temp.inv('ZGEN')).id$$, '22023',
  'Le document de cette facture a été annulé : elle ne s''encaisse plus. Le directeur financier l''annule.', 'ni dispense accordée ensuite');
set local role authenticated;

-- Repos -----------------------------------------------------------------------------------
select pg_temp.login(5);
select pg_temp.give('ZREPOS', 'REST', p_rest_days => 3);
select is((pg_temp.chg('ZREPOS')).id, null, 'repos prescrit pendant la consultation : gratuit');
select public.record_document_print((pg_temp.doc('ZREPOS')).id), public.record_document_print((pg_temp.doc('ZREPOS')).id);
select is(pg_temp.dups('ZREPOS'), 0, 'son duplicata aussi');
select pg_temp.give('ZVIEUX', 'REST', p_rest_days => 3);
select is((pg_temp.chg('ZVIEUX')).service_id, (pg_temp.svc('CE-REP')).id, 'repos demandé après coup : payant');

-- Aptitude --------------------------------------------------------------------------------
select pg_temp.fit('ZAPTE', 'SPORT');
select is((pg_temp.chg('ZAPTE')).service_id, (pg_temp.svc('CE-SPO')).id, 'aptitude sportive');
select pg_temp.fit('ZAPTE', 'WORK', (pg_temp.doc('ZAPTE')).id);
select is((pg_temp.chg('ZAPTE')).service_id, (pg_temp.svc('CE-PRO')).id, 'corrigée en professionnelle avant paiement : son prix suit');
select pg_temp.login(4);
select is(pg_temp.todo('ZAPTE'), array['Certificat d''aptitude professionnelle'], 'une seule ligne après correction');
reset role;
select pg_temp.set_price('CE-PRO', 0);
set local role authenticated;
select pg_temp.login(5);
select pg_temp.fit('ZAPTE', 'SPORT', (pg_temp.doc('ZAPTE')).id);
select is((pg_temp.chg('ZAPTE')).service_id, (pg_temp.svc('CE-SPO')).id, 'corrigée en sportive : payante');
select pg_temp.fit('ZAPTE', 'WORK', (pg_temp.doc('ZAPTE')).id);
select isnt((pg_temp.chg('ZAPTE')).cancelled_at, null, 'corrigée en professionnelle, gratuite : plus rien à payer');
select pg_temp.fit('ZAPTE', 'WORK', (pg_temp.doc('ZAPTE')).id);
select isnt((pg_temp.chg('ZAPTE')).cancelled_at, null, 'corrigée encore, même type : l''ancien prix ne revient pas');
-- Payée comme sportive, corrigée en professionnelle, puis facture annulée.
select pg_temp.fit('ZAPTE', 'SPORT', (pg_temp.doc('ZAPTE')).id);
select pg_temp.login(4);
select pg_temp.pay((pg_temp.chg('ZAPTE')).id, 4000);
reset role;
select pg_temp.set_price('CE-PRO', 6000);
set local role authenticated;
select pg_temp.login(5);
select pg_temp.fit('ZAPTE', 'WORK', (pg_temp.doc('ZAPTE')).id);
select is(public.document_billing((pg_temp.doc('ZAPTE')).id) #>> '{charges,0,status}', 'PAID', 'correction après paiement : rien de plus');
select pg_temp.release('ZAPTE');
select pg_temp.login(4);
select is(pg_temp.todo('ZAPTE'), array['Certificat d''aptitude professionnelle'], 'facture annulée : l''acte est celui du document d''aujourd''hui');

-- Attestation gratuite, et son duplicata -------------------------------------------------
select pg_temp.login(2);
select public.issue_medical_document(pg_temp.pid('ZAPTE'), 'PRESENCE', gen_random_uuid(), p_encounter_id => (pg_temp.con('ZAPTE')).encounter_id, p_still_present => true);
select public.record_document_print((pg_temp.doc('ZAPTE')).id), public.record_document_print((pg_temp.doc('ZAPTE')).id);
select is((pg_temp.chg('ZAPTE')).id, null, 'attestation de présence gratuite');
select is(pg_temp.dups('ZAPTE'), 0, 'duplicata d''un document gratuit : gratuit');

-- Plusieurs prestations sur une facture ----------------------------------------------------
select pg_temp.login(5);
select pg_temp.give('ZGROUPE', 'GENERAL', p_body => 'Bon état général');
select public.record_document_print((pg_temp.doc('ZGROUPE')).id), public.record_document_print((pg_temp.doc('ZGROUPE')).id);
select pg_temp.login(4);
select is(pg_temp.todo('ZGROUPE'), array['Certificat médical général', 'Duplicata de document médical (duplicata)'], 'certificat et duplicata à facturer');
select throws_ok($$select public.bill_together(pg_temp.pid('ZAPTE'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('kind', 'DOCUMENT', 'id', (pg_temp.chg('ZGROUPE')).id)), pg_temp.cash(), 3000, 5000)$$,
  '22023', 'Une prestation cochée ne correspond pas à ce patient.', 'pas le document d''un autre');
select is((public.bill_together(pg_temp.pid('ZGROUPE'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('kind', 'DOCUMENT', 'id', (pg_temp.chg('ZGROUPE')).id),
  jsonb_build_object('kind', 'DOCUMENT', 'id', (pg_temp.dup('ZGROUPE')).id)), pg_temp.cash(), 3500, 5000)) ->> 'total_amount', '3500', 'une seule facture pour les deux');
select is(pg_temp.todo('ZGROUPE'), null, 'plus rien à facturer');
select is((select count(*)::int from public.invoice_sources where invoice_id = (pg_temp.inv('ZGROUPE')).id and document_charge_id is not null), 2, 'la facture dit ce qu''elle couvre');

-- Payé puis annulé : le directeur financier le voit -------------------------------------------
select pg_temp.login(5);
select public.cancel_medical_document((pg_temp.doc('ZGROUPE')).id, 'Mauvais patient');
select pg_temp.login(9);
select results_eq($$select document_number, is_grouped, paid from public.refunds_to_order(pg_temp.fac())$$,
  $$select 'DOC-' || extract(year from pg_temp.today()) || '-' || lpad((right((pg_temp.doc('ZGROUPE')).document_number, 6)), 6, '0'), true, 3500$$, 'à faire rembourser');
select pg_temp.login(4);
select throws_ok($$select * from public.refunds_to_order(pg_temp.fac())$$, '42501', null, 'pas par le caissier');

-- Réquisition ---------------------------------------------------------------------------
reset role;
select pg_temp.set_price('CE-CON', 7000);
set local role authenticated;
select pg_temp.login(5);
select pg_temp.give('ZVENUE', 'INJURY', '{"declared": "Coup reçu", "requisition": "Commissariat, PV 12"}', 'Hématome de la joue');
select is((pg_temp.chg('ZVENUE')).id, null, 'sur réquisition : rien n''est réclamé à la victime');

-- Acte désactivé ------------------------------------------------------------------------
select pg_temp.give('ZASSURE', 'GENERAL', p_body => 'Bon état général');
select pg_temp.login(4);
select is(pg_temp.todo('ZASSURE'), array['Certificat médical général'], 'à facturer tant que l''acte est proposé');
reset role;
select pg_temp.set_price('CE-MED', 3000, false);
set local role authenticated;
select pg_temp.login(5);
select pg_temp.give('ZASSURE', 'GENERAL', p_body => 'Bon état général');
select is((pg_temp.chg('ZASSURE')).id, null, 'acte désactivé : gratuit');
select pg_temp.login(4);
select is(pg_temp.todo('ZASSURE'), null, 'et la ligne d''avant disparaît de la caisse');
reset role;
select pg_temp.set_price('CE-MED', 3000);

-- Venue faite pour le certificat : payé avec la venue ----------------------------------------
do $$
declare v_type uuid;
begin
  insert into public.visit_types (organization_id, name, service_catalog_id) values (pg_temp.org(), 'Certificat médical', (pg_temp.svc('CE-MED')).id) returning id into v_type;
  set local session_replication_role = replica;
  update public.encounters set visit_type_id = v_type where id = (pg_temp.con('ZVENUE')).encounter_id;
  set local session_replication_role = origin;
end $$;
set local role authenticated;
select pg_temp.login(5);
select pg_temp.give('ZVENUE', 'GENERAL', p_body => 'Bon état général');
select is((pg_temp.chg('ZVENUE')).id, null, 'venu pour ce certificat : sa venue porte déjà le prix');
select pg_temp.login(4);
select lives_ok($$select public.create_invoice_and_pay(pg_temp.pid('ZVENUE'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', (pg_temp.svc('CE-MED')).id)), pg_temp.cash(), (pg_temp.con('ZVENUE')).encounter_id, 5000)$$,
  'l''acte se facture alors avec la venue');

select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('ZGEN'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', (pg_temp.svc('CE-MED')).id)), pg_temp.cash(), null, 5000)$$,
  '22023', null, 'mais jamais à la main pour une venue d''un autre type');
select is(public.dashboard(pg_temp.fac()) is not null, true, 'le tableau de bord du caissier se calcule');
select * from finish();
rollback;
