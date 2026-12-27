-- Retrait du corps bloqué tant que la facture n'est pas réglée, sauf accord de la direction (n°1).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil · 4 caisse · 5 médecin · 6 chirurgien · 7 anesthésiste · 8 sage-femme · 9 DF · 11 comptable · 12 directeur
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p_name and first_name not like 'Bébé%' $$;
create function pg_temp.items(p_codes text) returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('service_id', s.id)) from public.service_catalog s where s.code = any (string_to_array(p_codes, ','))
$$;
create function pg_temp.mode(p_code text) returns uuid language sql security definer as $$ select id from public.payment_methods where code = p_code $$;
create function pg_temp.inv(p_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.patient_id = pg_temp.pid(p_name) order by i.issued_at desc, i.invoice_number desc limit 1
$$;
create function pg_temp.open(p_float int) returns void language sql as $$
  select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), p_float)
$$;

create function pg_temp.st(p_name text) returns jsonb language sql as $$ select public.body_release_status(pg_temp.pid(p_name), pg_temp.fac()) $$;
create function pg_temp.take(p_name text) returns uuid language sql as $$
  select public.record_body_release(pg_temp.pid(p_name), pg_temp.fac(), 'koffi agossou', 'Frère', 'CIP 1234')
$$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

-- Facture impayée ------------------------------------------------------------
select pg_temp.login(4);
select pg_temp.open(10000);
select public.request_invoice_waiver(p_patient_id => pg_temp.pid('AGOSSOU'), p_facility_id => pg_temp.fac(), p_items => pg_temp.items('CONS-GEN'),
  p_reason_type => 'INDIGENT', p_comment => 'Famille démunie');
select is(pg_temp.st('AGOSSOU'), null, 'patient vivant : rien à afficher');
select pg_temp.login(2);
select throws_ok($$select pg_temp.take('AGOSSOU')$$, '22023', 'Ce patient n''est pas enregistré comme décédé.', 'patient vivant : refusé');
reset role;
update public.patients set status = 'DECEASED' where last_name in ('AGOSSOU', 'HOUNSOU');
set local role authenticated;
select throws_like($$select pg_temp.take('AGOSSOU')$$, 'La facture n''est pas réglée%', 'il reste à payer : bloqué');
select is(pg_temp.st('AGOSSOU') ->> 'to_settle', 'true', 'l''accueil voit que c''est bloqué');
select is(pg_temp.st('AGOSSOU') ->> 'amount_due', null, 'mais pas le montant');
select is(pg_temp.st('AGOSSOU') ->> 'maternal', 'false', 'pas un décès en maternité');
select is(pg_temp.st('AGOSSOU') ->> 'unbilled', null, 'ni les actes');
select is((select count(*)::int from public.body_release_approvals), 0, 'ni la table des accords');
select throws_ok($$select public.approve_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'x')$$, '42501', null, 'l''accueil n''autorise pas');
select pg_temp.login(4);
select is(pg_temp.st('AGOSSOU') ->> 'amount_due', '5000', 'la caisse voit le montant');
select throws_ok($$select public.approve_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'x')$$, '42501', null, 'le caissier n''autorise pas');
select throws_ok($$select pg_temp.take('AGOSSOU')$$, '42501', null, 'et ne remet pas le corps');
select pg_temp.login(5);
select throws_ok($$select public.approve_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'x')$$, '42501', null, 'le médecin non plus');

-- Accord de la direction -----------------------------------------------------
select pg_temp.login(12);
select throws_ok($$select public.approve_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), ' ')$$, '22023', null, 'motif obligatoire');
select throws_ok($$select pg_temp.take('AGOSSOU')$$, '42501', null, 'la direction autorise, elle ne remet pas');
select lives_ok($$select public.approve_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'Famille démunie')$$, 'le directeur autorise');
select throws_ok($$select public.approve_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'Encore')$$, '22023', null, 'un seul accord');
select pg_temp.login(9);
select lives_ok($$select public.withdraw_body_release_approval(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'Erreur')$$, 'le directeur financier retire l''accord');
select pg_temp.login(2);
select throws_like($$select pg_temp.take('AGOSSOU')$$, 'La facture n''est pas réglée%', 'accord retiré : de nouveau bloqué');
select pg_temp.login(9);
select lives_ok($$select public.approve_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'Paiement promis')$$, 'le directeur financier autorise aussi');
select pg_temp.login(2);
select is(pg_temp.st('AGOSSOU') -> 'approval' ->> 'reason', null, 'l''accueil voit l''accord, pas son motif');
select throws_ok($$select public.record_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'Koffi', ' ', 'CIP')$$, '22023', null, 'lien obligatoire');
select lives_ok($$select pg_temp.take('AGOSSOU')$$, 'l''accueil remet le corps');
select throws_ok($$select pg_temp.take('AGOSSOU')$$, '22023', 'Le retrait du corps est déjà enregistré.', 'une seule fois');
select is(pg_temp.st('AGOSSOU') -> 'release' ->> 'received_by', 'Koffi agossou', 'le nom de la personne est gardé');
select pg_temp.login(4);
select is((select approval_id is not null from public.body_releases), true, 'le retrait garde la trace de l''accord');
select is(pg_temp.st('AGOSSOU') ->> 'amount_due', '5000', 'la dette reste');

-- Décès déclaré par erreur ---------------------------------------------------
reset role;
select throws_like($$update public.patients set status = 'ACTIVE' where last_name = 'AGOSSOU'$$, 'Le retrait du corps est enregistré%', 'le retrait s''annule d''abord');
set local role authenticated;
select pg_temp.login(2);
select throws_ok($$select public.cancel_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'Erreur')$$, '42501', null, 'l''accueil n''annule pas');
select pg_temp.login(12);
select lives_ok($$select public.cancel_body_release(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'Mauvais dossier')$$, 'la direction annule');
reset role;
select lives_ok($$update public.patients set status = 'ACTIVE' where last_name = 'AGOSSOU'$$, 'le décès se corrige');
select is((select count(*)::int from public.body_release_approvals where withdrawn_at is null), 0, 'et l''accord tombe');

-- Rien à payer, puis actes pas encore facturés -------------------------------
select is(app.patient_unbilled(pg_temp.pid('HOUNSOU')), '{}'::text[], 'rien à facturer');
set local role authenticated;
select throws_ok($$select public.approve_body_release(pg_temp.pid('HOUNSOU'), pg_temp.fac(), 'x')$$, '22023', 'Tout est réglé : aucun accord n''est nécessaire.', 'accord inutile');
reset role;
savepoint examens;
insert into public.lab_orders (organization_id, facility_id, patient_id, order_number, status, priority, prescriber_id, requested_at)
select organization_id, pg_temp.fac(), id, 'LAB-TEST-1', 'REQUESTED', 'ROUTINE', '00000000-0000-4000-8000-000000001005', now() from public.patients where last_name = 'HOUNSOU';
insert into public.lab_order_items (organization_id, facility_id, lab_order_id, lab_test_id)
select o.organization_id, o.facility_id, o.id, (select t.id from public.lab_tests t where t.organization_id = o.organization_id limit 1) from public.lab_orders o where o.order_number = 'LAB-TEST-1';
select is(app.patient_unbilled(pg_temp.pid('HOUNSOU')), '{}'::text[], 'examen jamais commencé : pas dû');
update public.lab_orders set status = 'IN_PROGRESS' where order_number = 'LAB-TEST-1';
select is(app.patient_unbilled(pg_temp.pid('HOUNSOU')), '{}'::text[], 'toujours pas prélevé : pas dû');
insert into public.lab_samples (organization_id, facility_id, lab_order_id, sample_number, sample_type, collected_at, collected_by)
select o.organization_id, o.facility_id, o.id, 'PRE-TEST-1', 'BLOOD_EDTA', now(), '00000000-0000-4000-8000-000000001005' from public.lab_orders o where o.order_number = 'LAB-TEST-1';
update public.lab_order_items i set status = 'COLLECTED', sample_id = (select s.id from public.lab_samples s where s.sample_number = 'PRE-TEST-1')
where i.lab_order_id = (select o.id from public.lab_orders o where o.order_number = 'LAB-TEST-1');
select is(app.patient_unbilled(pg_temp.pid('HOUNSOU')), array['examens de laboratoire'], 'examen commencé, pas facturé : dû');
set local role authenticated;
select pg_temp.login(2);
select throws_like($$select pg_temp.take('HOUNSOU')$$, 'La facture n''est pas réglée%', 'le retrait est bloqué');
reset role;
rollback to examens;

-- Articles de soins : ce qui est remis est dû, ce qui est seulement validé ne l'est pas.
update public.patients set status = 'ACTIVE' where last_name = 'HOUNSOU';
create function pg_temp.req() returns public.pharmacy_requests language sql security definer as $$
  select * from public.pharmacy_requests where request_id = 'c0000000-0000-4000-8000-000000000490'
$$;
create function pg_temp.line() returns uuid language sql security definer as $$
  select i.id from public.pharmacy_request_items i where i.request_id = (pg_temp.req()).id
$$;
create function pg_temp.prod() returns uuid language sql security definer as $$ select id from public.pharmacy_products where code = 'PARA-500' $$;
create function pg_temp.svc() returns uuid language sql security definer as $$ select id from public.services where code = 'CONS' and facility_id = pg_temp.fac() $$;
grant execute on function pg_temp.req(), pg_temp.line(), pg_temp.prod(), pg_temp.svc() to authenticated;
set local role authenticated;
select pg_temp.login(9);
select public.set_pharmacy_product_price(pg_temp.prod(), 50);
select pg_temp.login(16);
select public.submit_pharmacy_request(pg_temp.fac(), pg_temp.svc(), 'Soins de la plaie',
  jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod(), 'quantity', 10)),
  'URGENT', pg_temp.pid('HOUNSOU'), p_request_id => 'c0000000-0000-4000-8000-000000000490');
select pg_temp.login(15);
select public.review_pharmacy_request((pg_temp.req()).id, 'APPROVE', (pg_temp.req()).updated_at,
  jsonb_build_array(jsonb_build_object('item_id', pg_temp.line(), 'quantity', 10)));
reset role;
select is(app.patient_unbilled(pg_temp.pid('HOUNSOU')), '{}'::text[], 'articles validés, pas remis : pas dus');
set local role authenticated;
select public.serve_pharmacy_request((pg_temp.req()).id,
  jsonb_build_array(jsonb_build_object('item_id', pg_temp.line(), 'quantity', 10)), '00000000-0000-4000-8000-000000001016');
reset role;
update public.patients set status = 'DECEASED' where last_name = 'HOUNSOU';
select is(app.patient_unbilled(pg_temp.pid('HOUNSOU')), array['articles de soins'], 'articles remis, pas facturés : dus');
set local role authenticated;
select pg_temp.login(2);
select throws_like($$select pg_temp.take('HOUNSOU')$$, 'La facture n''est pas réglée%', 'le retrait est bloqué');
select pg_temp.login(4);
select lives_ok($$select public.bill_care_supplies((pg_temp.req()).id, pg_temp.mode('CASH'), 500)$$, 'la caisse encaisse les articles');
select is(pg_temp.st('HOUNSOU') ->> 'to_settle', 'false', 'articles payés : plus rien ne bloque');
reset role;
rollback to examens;

-- Venue urgente : le médecin a consulté avant le passage en caisse.
insert into public.encounters (organization_id, facility_id, patient_id, encounter_number, arrival_date, daily_number, priority)
select organization_id, pg_temp.fac(), id, 'VEN-TEST-1', current_date, 999, 'URGENT' from public.patients where last_name = 'HOUNSOU';
insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id)
select organization_id, facility_id, patient_id, id, 'CONS-TEST-1', '00000000-0000-4000-8000-000000001005' from public.encounters where encounter_number = 'VEN-TEST-1';
select is(app.patient_unbilled(pg_temp.pid('HOUNSOU')), array['consultation'], 'consultation jamais facturée : due');
set local role authenticated;
select pg_temp.login(4);
select lives_ok($$select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), pg_temp.fac(), pg_temp.items('CONS-GEN'), pg_temp.mode('CASH'), null, 5000)$$,
  'la caisse facture un patient décédé');
select is(pg_temp.st('HOUNSOU') ->> 'to_settle', 'false', 'consultation payée : plus rien ne bloque');
reset role;
rollback to examens;
set local role authenticated;
select pg_temp.login(2);
select lives_ok($$select pg_temp.take('HOUNSOU')$$, 'tout est réglé : aucun accord demandé');

-- Mère décédée avant la naissance : voir d'abord avec la direction ----------
select pg_temp.login(8);
select public.admit_for_delivery(pg_temp.pid('ADJOVI'), pg_temp.fac(), (select id from public.delivery_rooms where code = 'SN-3'), p_gravida => 2, p_parity => 1);
select public.cancel_delivery_admission((select id from public.deliveries where patient_id = pg_temp.pid('ADJOVI')), 'MATERNAL_DEATH', 'Arrêt cardiaque');
select is(pg_temp.st('ADJOVI') ->> 'maternal', 'true', 'la sage-femme voit la consigne');
select pg_temp.login(4);
select is(public.is_maternal_death(pg_temp.pid('ADJOVI')), true, 'la caisse aussi');

select * from finish();
rollback;
