-- Encaisser plus tard avec l'accord de la caisse, et plusieurs prestations sur une seule facture (28/12/2026).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil · 3 infirmier · 4 caisse · 5 médecin · 9 DF · 15 pharmacien · 16 infirmier du service · 17 urgentiste · 19 radiologie
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p $$;
create function pg_temp.mode(p text) returns uuid language sql security definer as $$ select id from public.payment_methods where code = p $$;
create function pg_temp.vt(p text) returns uuid language sql security definer as $$ select id from public.visit_types where name = 'Consultation ' || p $$;
create function pg_temp.price(p text) returns int language sql security definer as $$
  select c.unit_price from public.visit_types v join public.service_catalog c on c.id = v.service_catalog_id where v.name = 'Consultation ' || p $$;
create function pg_temp.enc(p text) returns public.encounters language sql security definer as $$
  select e.* from public.encounters e where e.patient_id = pg_temp.pid(p) order by e.arrived_at desc, e.daily_number desc limit 1 $$;
create function pg_temp.tick(p text) returns public.queue_tickets language sql security definer as $$
  select t.* from public.queue_tickets t where t.patient_id = pg_temp.pid(p) and t.status in ('WAITING', 'CALLED', 'IN_SERVICE') $$;
create function pg_temp.at_queue(p text) returns text language sql security definer as $$
  select q.serve_permission::text from public.queues q where q.id = (pg_temp.tick(p)).queue_id $$;
create function pg_temp.inv(p text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.patient_id = pg_temp.pid(p) order by i.invoice_number desc limit 1 $$;
create function pg_temp.lab(p text) returns uuid language sql security definer as $$ select id from public.lab_orders where order_number = p $$;
create function pg_temp.img(p text) returns public.imaging_order_items language sql security definer as $$
  select i.* from public.imaging_order_items i join public.imaging_orders o on o.id = i.imaging_order_id where o.order_number = p $$;
create function pg_temp.src(p_kind text, p_id uuid) returns jsonb language sql as $$ select jsonb_build_object('kind', p_kind, 'id', p_id) $$;
create function pg_temp.pay(p text, p_total int, p_req uuid, variadic p_src jsonb[]) returns jsonb language sql as $$
  select public.bill_together(pg_temp.pid(p), pg_temp.fac(), to_jsonb(p_src), pg_temp.mode('CASH'), p_total, 1000000, null, p_req) $$;
-- Demandes du médecin (écrites directement : la prescription a ses propres essais).
create function pg_temp.add_lab(p text, p_number text, p_encounter uuid) returns int language plpgsql security definer as $$
declare v_id uuid; v_test public.lab_tests; v_price int;
begin
  select t.* into v_test from public.lab_tests t join public.service_catalog c on c.id = t.service_catalog_id
  where t.organization_id = pg_temp.org() and t.sample_type = 'BLOOD_EDTA' order by t.name limit 1;
  insert into public.lab_orders (organization_id, facility_id, patient_id, encounter_id, order_number, prescriber_id)
  values (pg_temp.org(), pg_temp.fac(), pg_temp.pid(p), p_encounter, p_number, '00000000-0000-4000-8000-000000001005') returning id into v_id;
  insert into public.lab_order_items (organization_id, facility_id, lab_order_id, lab_test_id) values (pg_temp.org(), pg_temp.fac(), v_id, v_test.id);
  select unit_price into v_price from public.service_catalog where id = v_test.service_catalog_id;
  return v_price;
end $$;
create function pg_temp.add_img(p text, p_number text, p_encounter uuid) returns int language plpgsql security definer as $$
declare v_id uuid; v_exam public.imaging_exams; v_price int;
begin
  select e.* into v_exam from public.imaging_exams e where e.organization_id = pg_temp.org() and e.code = 'THORAX';
  insert into public.imaging_orders (organization_id, facility_id, patient_id, encounter_id, order_number, prescriber_id, clinical_info)
  values (pg_temp.org(), pg_temp.fac(), pg_temp.pid(p), p_encounter, p_number, '00000000-0000-4000-8000-000000001005', 'Toux') returning id into v_id;
  insert into public.imaging_order_items (organization_id, facility_id, imaging_order_id, imaging_exam_id) values (pg_temp.org(), pg_temp.fac(), v_id, v_exam.id);
  select unit_price into v_price from public.service_catalog where id = v_exam.service_catalog_id;
  return v_price;
end $$;
-- Amène un patient jusqu'au caissier, qui l'a appelé.
create function pg_temp.to_cash(p text, p_type text) returns void language plpgsql as $f$
begin
  perform pg_temp.login(2);
  perform public.open_encounter(pg_temp.pid(p), pg_temp.fac(), 'Toux', p_visit_type_id => pg_temp.vt(p_type));
  perform pg_temp.login(3);
  perform public.call_ticket((pg_temp.tick(p)).id); perform public.start_ticket((pg_temp.tick(p)).id); perform public.complete_ticket((pg_temp.tick(p)).id);
  perform pg_temp.login(4);
  perform public.call_ticket((pg_temp.tick(p)).id); perform public.start_ticket((pg_temp.tick(p)).id);
end $f$;
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
set local role authenticated;

-- Envoyer en consultation, encaisser plus tard ----------------------------------------------
select pg_temp.to_cash('ADJOVI', 'générale');
select throws_ok($$select public.complete_ticket((pg_temp.tick('ADJOVI')).id)$$, '22023', 'Ce patient n''a pas encore payé : utilisez « Facturer ».',
  'sans décision du caissier, on paie toujours avant');
select is((select count(*)::int from public.visits_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')), 0, 'encore à la caisse : pas dans la liste');
select pg_temp.login(2);
select throws_ok($$select public.defer_visit_payment((pg_temp.tick('ADJOVI')).id)$$, '42501', null, 'l''accueil ne décide pas');
select pg_temp.login(5);
select throws_ok($$select public.defer_visit_payment((pg_temp.tick('ADJOVI')).id)$$, '42501', null, 'le médecin non plus');
select pg_temp.login(4);
select lives_ok($$select public.defer_visit_payment((pg_temp.tick('ADJOVI')).id)$$, 'le caissier, sans caisse ouverte, envoie le patient');
select is(pg_temp.at_queue('ADJOVI'), 'consultation.create', 'il attend le médecin');
select throws_ok($$select public.defer_visit_payment((pg_temp.tick('ADJOVI')).id)$$, 'P0002', 'Ce patient n''est pas à la caisse.', 'une seule fois');
select results_eq($$select visit_type_name, unit_price, seen from public.visits_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')$$,
  $$values ('Consultation générale', pg_temp.price('générale'), false)$$, 'sa consultation est à facturer');
select results_eq($$select own, deferred_by_name is not null from public.deferred_payments(pg_temp.fac()) where source_id = (pg_temp.enc('ADJOVI')).id$$,
  $$values (true, true)$$, 'avec le nom de celui qui a donné l''accord');

-- Réorienté sans avoir payé : le nouveau prix, pas de complément
select pg_temp.login(5);
select is((select r ->> 'sent_to_cashier' from public.change_visit_type((pg_temp.enc('ADJOVI')).id, pg_temp.vt('pédiatrique'), (pg_temp.enc('ADJOVI')).visit_type_id) r),
  'false', 'réorienté : il ne repasse pas à la caisse');
select pg_temp.login(4);
select is((select unit_price from public.visits_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')), pg_temp.price('pédiatrique'),
  'la caisse facture le nouveau prix');

-- Examens et articles de cette venue : le service travaille sans attendre la caisse --------------
reset role;
create temp table prices as select pg_temp.add_lab('ADJOVI', 'LAB-495-1', (pg_temp.enc('ADJOVI')).id) as lab,
                                   pg_temp.add_img('ADJOVI', 'IMG-495-1', (pg_temp.enc('ADJOVI')).id) as img;
select pg_temp.add_lab('ADJOVI', 'LAB-495-2', null);
grant select on prices to authenticated;
set local role authenticated;
select pg_temp.login(5);
select is(public.lab_order_billing(pg_temp.lab('LAB-495-1')) ->> 'status', 'DEFERRED', 'le médecin voit « à encaisser plus tard »');
select is(public.imaging_order_billing((pg_temp.img('IMG-495-1')).imaging_order_id) ->> 'status', 'DEFERRED', 'radiologie aussi');
select is(public.lab_order_billing(pg_temp.lab('LAB-495-2')) ->> 'status', 'NOT_BILLED', 'une demande hors de cette venue se paie d''abord');
select pg_temp.login(4);
select results_eq($$select own from public.deferred_payments(pg_temp.fac()) where source_id = pg_temp.lab('LAB-495-1')$$, array[false], 'accord hérité de la venue');
reset role;
select set_config('test.lab_user', (select ur.user_id::text from public.user_roles ur join public.roles r on r.id = ur.role_id
  join public.role_permissions rp on rp.role_id = r.id join public.permissions pm on pm.id = rp.permission_id and pm.code = 'lab.collect' limit 1), true);
create function pg_temp.lab_login() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.lab_user'), 'role', 'authenticated')::text, true) $$;
grant execute on function pg_temp.lab_login() to authenticated;
set local role authenticated;
select pg_temp.lab_login();
select results_eq($$select order_number::text, payment, can_collect from public.lab_worklist(pg_temp.fac()) where order_number like 'LAB-495-%' order by 1$$,
  $$values ('LAB-495-1', 'DEFERRED', true), ('LAB-495-2', 'NOT_BILLED', false)$$, 'la liste du laboratoire le dit');
select lives_ok($$select public.collect_lab_samples(pg_temp.lab('LAB-495-1'), '[{"sample_type":"BLOOD_EDTA"}]')$$, 'prélèvement avant paiement');
select throws_like($$select public.collect_lab_samples(pg_temp.lab('LAB-495-2'), '[{"sample_type":"BLOOD_EDTA"}]')$$, 'Ces examens ne sont pas encore payés%', 'pas l''autre demande');
select pg_temp.login(4);
select throws_ok($$select public.defer_item_payment('XX', pg_temp.lab('LAB-495-2'))$$, '22023', null, 'type inconnu refusé');
select lives_ok($$select public.defer_item_payment('LAB', pg_temp.lab('LAB-495-2'))$$, 'accord pour cette seule demande');
select is(public.defer_item_payment('LAB', pg_temp.lab('LAB-495-2')),
  (select deferral_id from public.deferred_payments(pg_temp.fac()) where source_id = pg_temp.lab('LAB-495-2')), 'redemandé : le même accord');
select lives_ok($$select public.cancel_payment_deferral((select deferral_id from public.deferred_payments(pg_temp.fac()) where source_id = pg_temp.lab('LAB-495-2')))$$, 'accord retiré');
select pg_temp.lab_login();
select throws_like($$select public.collect_lab_samples(pg_temp.lab('LAB-495-2'), '[{"sample_type":"BLOOD_EDTA"}]')$$, 'Ces examens ne sont pas encore payés%', 'il faut de nouveau payer');
select throws_ok($$select public.defer_item_payment('LAB', pg_temp.lab('LAB-495-2'))$$, '42501', null, 'le laboratoire ne se donne pas l''accord');
select pg_temp.login(19);
select lives_ok($$select public.perform_imaging_exam((pg_temp.img('IMG-495-1')).id, (pg_temp.img('IMG-495-1')).updated_at, null, null, 2::smallint, '0,1 mGy', 'NO')$$,
  'radiographie avant paiement');

-- Une seule facture --------------------------------------------------------------------------
select pg_temp.login(4);
select throws_ok($$select pg_temp.pay('ADJOVI', 1, null, pg_temp.src('LAB', pg_temp.lab('LAB-495-1')))$$, '22023', 'Ouvrez d''abord votre session de caisse.', 'caisse fermée');
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000);
select throws_like($$select pg_temp.pay('ADJOVI', 1, null, pg_temp.src('LAB', pg_temp.lab('LAB-495-1')))$$, 'Les prix ont changé%', 'total affiché vérifié');
select throws_ok($$select pg_temp.pay('TOSSOU', 1, null, pg_temp.src('LAB', pg_temp.lab('LAB-495-1')))$$, '22023', 'Une prestation cochée ne correspond pas à ce patient.', 'pas l''examen d''un autre');
select throws_ok($$select pg_temp.pay('ADJOVI', 1, null, pg_temp.src('LAB', pg_temp.lab('LAB-495-1')), pg_temp.src('LAB', pg_temp.lab('LAB-495-1')))$$, '22023', null, 'pas deux fois la même');
select throws_ok($$select pg_temp.pay('ADJOVI', 1, null, pg_temp.src('VISIT', gen_random_uuid()))$$, '22023', 'Une prestation cochée ne correspond pas à ce patient.', 'venue inconnue');
select throws_ok($$select pg_temp.pay('ADJOVI', 1, null, pg_temp.src('SUPPLIES', gen_random_uuid()))$$, '22023', 'Une prestation cochée ne correspond pas à ce patient.', 'articles inconnus');
select throws_ok($$select public.bill_together(pg_temp.pid('ADJOVI'), pg_temp.fac(), '[{"kind":"LAB","id":"x"}]', pg_temp.mode('CASH'), 1)$$, '22023', null, 'identifiant invalide');
select pg_temp.login(2);
select throws_ok($$select pg_temp.pay('ADJOVI', 1, null, pg_temp.src('LAB', pg_temp.lab('LAB-495-1')))$$, '42501', null, 'l''accueil n''encaisse pas');
select pg_temp.login(4);
select lives_ok($$select pg_temp.pay('ADJOVI', (select pg_temp.price('pédiatrique') + 2 * lab + img from prices), 'a0000000-0000-4000-8000-000000000495',
  pg_temp.src('LAB', pg_temp.lab('LAB-495-1')), pg_temp.src('LAB', pg_temp.lab('LAB-495-2')), pg_temp.src('IMAGING', (pg_temp.img('IMG-495-1')).imaging_order_id),
  pg_temp.src('VISIT', (pg_temp.enc('ADJOVI')).id))$$, 'consultation, deux demandes de laboratoire et radio sur une facture');
select is((pg_temp.inv('ADJOVI')).status || ':' || (pg_temp.inv('ADJOVI')).is_grouped, 'PAID:true', 'payée');
select results_eq($$select count(*)::int, max(quantity)::int from public.invoice_items where invoice_id = (pg_temp.inv('ADJOVI')).id$$, $$values (3, 2)$$, 'le même examen : une ligne, quantité 2');
select is(pg_temp.pay('ADJOVI', 1, 'a0000000-0000-4000-8000-000000000495', pg_temp.src('LAB', pg_temp.lab('LAB-495-1'))) ->> 'invoice_id', (pg_temp.inv('ADJOVI')).id::text,
  'double clic : la même facture');
select is((select count(*)::int from public.visits_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI'))
  + (select count(*)::int from public.lab_orders_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI'))
  + (select count(*)::int from public.imaging_orders_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')), 0, 'plus rien à facturer');
select throws_like($$select pg_temp.pay('ADJOVI', 1, null, pg_temp.src('LAB', pg_temp.lab('LAB-495-1')))$$, 'Ces examens sont déjà facturés%', 'pas une 2e fois');
select throws_ok($$select pg_temp.pay('ADJOVI', 1, null, pg_temp.src('VISIT', (pg_temp.enc('ADJOVI')).id))$$, '40001', null, 'ni la consultation');
select throws_ok($$select public.bill_lab_order(pg_temp.lab('LAB-495-2'), pg_temp.mode('CASH'), 100000)$$, '22023', null, 'ni l''examen facturé seul');
select throws_ok($$select public.defer_item_payment('LAB', pg_temp.lab('LAB-495-2'))$$, '22023', 'Cette demande est déjà payée.', 'payé : plus d''accord à donner');
select pg_temp.login(5);
select is(public.lab_order_billing(pg_temp.lab('LAB-495-2')) ->> 'status', 'PAID', 'le service voit que c''est payé');
reset role;
select is(app.paid_consultations((pg_temp.enc('ADJOVI')).id), pg_temp.price('pédiatrique')::bigint, 'consultation payée : son prix seul, pas toute la facture');
set local role authenticated;

-- Réorienté après la facture groupée : seulement la différence
select is((select r ->> 'price' from public.change_visit_type((pg_temp.enc('ADJOVI')).id, pg_temp.vt('gynécologique'), pg_temp.vt('pédiatrique')) r), 'TO_PAY', 'réorienté après paiement');
select pg_temp.login(4);
select is((select amount from public.visit_complements_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')),
  pg_temp.price('gynécologique') - pg_temp.price('pédiatrique'), 'complément calculé sur la consultation');

-- Annulation : tout redevient à facturer
select pg_temp.login(9);
select lives_ok($$select public.cancel_invoice((pg_temp.inv('ADJOVI')).id, 'Erreur de patient')$$, 'le directeur financier annule la facture');
select pg_temp.login(4);
select is((select count(*)::int from public.lab_orders_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')), 2, 'les deux demandes reviennent');
select is((select count(*)::int from public.visits_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')), 1, 'la consultation aussi');
select throws_ok($$select pg_temp.pay('ADJOVI', 1, 'a0000000-0000-4000-8000-000000000495', pg_temp.src('LAB', pg_temp.lab('LAB-495-1')))$$, '22023', null, 'l''ancienne demande ne se rejoue pas');
select lives_ok($$select public.bill_lab_order(pg_temp.lab('LAB-495-2'), pg_temp.mode('CASH'), 100000)$$, 'une prestation se facture encore seule');

-- Séjour, passage par la même facture -----------------------------------------------------------
reset role;
insert into public.admissions (organization_id, facility_id, patient_id, admission_type, service_id, attending_doctor_id, reason, requested_by, status, admitted_at, admitted_by)
select r.organization_id, r.facility_id, pg_temp.pid('TOSSOU'), 'URGENT', r.service_id, '00000000-0000-4000-8000-000000001005', 'x',
       '00000000-0000-4000-8000-000000001005', 'ADMITTED', now() - interval '2 days', '00000000-0000-4000-8000-000000001016'
from public.rooms r where r.facility_id = pg_temp.fac() and exists (select 1 from public.beds b where b.room_id = r.id) order by r.code limit 1;
insert into public.bed_assignments (organization_id, facility_id, admission_id, bed_id, service_id, room_type, start_at, assigned_by)
select a.organization_id, a.facility_id, a.id, b.id, a.service_id, b.room_type, a.admitted_at, a.admitted_by
from public.admissions a cross join lateral (select b.id, r.room_type from public.rooms r join public.beds b on b.room_id = r.id
  where r.service_id = a.service_id order by r.code, b.code limit 1) b where a.patient_id = pg_temp.pid('TOSSOU');
select pg_temp.add_lab('TOSSOU', 'LAB-495-3', null);
create temp table stay as select a.id, (select sum((l.value ->> 'quantity')::int * c.unit_price)::int
    from jsonb_array_elements(app.admission_billing_items(app.stay_lines(a.organization_id, app.stay_items(a.id, null, null)))) l
    join public.service_catalog c on c.id = (l.value ->> 'service_id')::uuid) as total
  from public.admissions a where a.patient_id = pg_temp.pid('TOSSOU');
grant select on stay to authenticated;
set local role authenticated;
select lives_ok($$select pg_temp.pay('TOSSOU', (select total from stay) + (select lab from prices), null,
  pg_temp.src('LAB', pg_temp.lab('LAB-495-3')), pg_temp.src('STAY', (select id from stay)))$$, 'séjour et examens ensemble');
select is((select count(*)::int from public.admissions_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('TOSSOU')), 0, 'nuits facturées une seule fois');
select ok((select count(*) from public.invoice_nights where invoice_id = (pg_temp.inv('TOSSOU')).id) >= 2, 'les nuits sont notées sur la facture');
select throws_ok($$select public.bill_together(pg_temp.pid('TOSSOU'), pg_temp.fac(), jsonb_build_array(pg_temp.src('STAY', gen_random_uuid()), pg_temp.src('STAY', gen_random_uuid())), pg_temp.mode('CASH'), 1)$$,
  '22023', null, 'un seul séjour par facture');

-- Articles de soins, urgences et bloc ----------------------------------------------------------
reset role;
create function pg_temp.req() returns public.pharmacy_requests language sql security definer as $$
  select * from public.pharmacy_requests where request_id = 'c0000000-0000-4000-8000-000000000495' $$;
create function pg_temp.line() returns uuid language sql security definer as $$ select i.id from public.pharmacy_request_items i where i.request_id = (pg_temp.req()).id $$;
create function pg_temp.prod() returns uuid language sql security definer as $$ select id from public.pharmacy_products where code = 'PARA-500' $$;
create function pg_temp.svc() returns uuid language sql security definer as $$ select id from public.services where code = 'CONS' and facility_id = pg_temp.fac() $$;
create function pg_temp.v(p text) returns public.emergency_visits language sql security definer as $$
  select v.* from public.emergency_visits v where v.patient_id = pg_temp.pid(p) order by v.created_at desc limit 1 $$;
grant execute on function pg_temp.req(), pg_temp.line(), pg_temp.prod(), pg_temp.svc(), pg_temp.v(text) to authenticated;
set local role authenticated;
select pg_temp.login(9);
select public.set_pharmacy_product_price(pg_temp.prod(), 50);
select pg_temp.login(16);
select public.submit_pharmacy_request(pg_temp.fac(), pg_temp.svc(), 'Soins de la plaie',
  jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod(), 'quantity', 10)), 'NORMAL', pg_temp.pid('KPADONOU'), p_request_id => 'c0000000-0000-4000-8000-000000000495');
select pg_temp.login(4);
select throws_ok($$select public.defer_item_payment('SUPPLIES', (pg_temp.req()).id)$$, '22023', 'Cette demande n''attend pas de paiement.', 'pas encore validée par le pharmacien');
select pg_temp.login(15);
select public.review_pharmacy_request((pg_temp.req()).id, 'APPROVE', (pg_temp.req()).updated_at,
  jsonb_build_array(jsonb_build_object('item_id', pg_temp.line(), 'quantity', 10)));
select throws_like($$select public.serve_pharmacy_request((pg_temp.req()).id, jsonb_build_array(jsonb_build_object('item_id', pg_temp.line(), 'quantity', 10)), '00000000-0000-4000-8000-000000001016')$$,
  '%Envoyez le patient à la caisse avant la remise%', 'articles : payés avant la remise');
select pg_temp.login(4);
select lives_ok($$select public.defer_item_payment('SUPPLIES', (pg_temp.req()).id)$$, 'accord de la caisse');
select pg_temp.login(15);
select lives_ok($$select public.serve_pharmacy_request((pg_temp.req()).id, jsonb_build_array(jsonb_build_object('item_id', pg_temp.line(), 'quantity', 10)), '00000000-0000-4000-8000-000000001016')$$,
  'le pharmacien les remet');
select pg_temp.login(17);
select public.register_emergency_arrival(pg_temp.pid('KPADONOU'), pg_temp.fac(), 'Accident', 'RESCUE', p_arrived_at => now() - interval '1 hour');
select public.start_emergency_care((pg_temp.v('KPADONOU')).id, (pg_temp.v('KPADONOU')).updated_at);
reset role;
insert into public.surgeries (id, organization_id, facility_id, patient_id, surgery_number, procedure_id, indication, urgency, status, requested_by,
                              operating_room_id, planned_start_at, planned_duration_minutes, surgeon_id, anesthetist_id, scheduled_by, scheduled_at)
select 'd0000000-0000-4000-8000-000000000495', pg_temp.org(), pg_temp.fac(), pg_temp.pid('KPADONOU'), 'BLO-495', p.id, 'Douleur', 'ELECTIVE', 'SCHEDULED',
       '00000000-0000-4000-8000-000000001006', (select r.id from public.operating_rooms r where r.facility_id = pg_temp.fac() limit 1), now() + interval '1 day', 60,
       '00000000-0000-4000-8000-000000001006', '00000000-0000-4000-8000-000000001007', '00000000-0000-4000-8000-000000001006', now()
from public.surgical_procedures p where p.code = 'APPEND' and p.organization_id = pg_temp.org();
create temp table trio as select 500 + (select c.unit_price from public.surgical_procedures p join public.service_catalog c on c.id = p.service_catalog_id
    where p.code = 'APPEND' and p.organization_id = pg_temp.org())
  + (select sum((l.value ->> 'quantity')::int * c.unit_price)::int
     from jsonb_array_elements(app.emergency_billing_items(app.emergency_lines(pg_temp.org(), app.emergency_items((pg_temp.v('KPADONOU')).id)))) l
     join public.service_catalog c on c.id = (l.value ->> 'service_id')::uuid) as total;
grant select on trio to authenticated;
set local role authenticated;
select pg_temp.login(4);
select is((select count(*)::int from public.visits_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('KPADONOU')), 0, 'la venue des urgences se facture avec le passage');
select lives_ok($$select pg_temp.pay('KPADONOU', (select total from trio), null, pg_temp.src('SUPPLIES', (pg_temp.req()).id),
  pg_temp.src('EMERGENCY', (pg_temp.v('KPADONOU')).id), pg_temp.src('SURGERY', 'd0000000-0000-4000-8000-000000000495'))$$, 'articles, urgences et bloc sur une facture');
select is((select count(*)::int from public.care_supplies_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('KPADONOU'))
  + (select count(*)::int from public.emergencies_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('KPADONOU'))
  + (select count(*)::int from public.surgeries_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('KPADONOU')), 0, 'plus rien à facturer');
select throws_ok($$select pg_temp.pay('KPADONOU', 500, null, pg_temp.src('SUPPLIES', (pg_temp.req()).id))$$, '40001', null, 'articles pas facturés deux fois');

-- Assuré : sa part seulement, vérifiée --------------------------------------------------------
reset role;
create temp table insured_price as select pg_temp.add_lab('DOSSOU', 'LAB-495-4', null) as lab;
set local role authenticated;
select is((select (public.quote_invoice(pg_temp.pid('DOSSOU'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', (select (items -> 0 ->> 'service_id') from public.lab_orders_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('DOSSOU'))))) ->> 'total_amount')::int
  = (public.bill_together(pg_temp.pid('DOSSOU'), pg_temp.fac(), jsonb_build_array(pg_temp.src('LAB', pg_temp.lab('LAB-495-4'))), pg_temp.mode('CASH'),
      (public.quote_invoice(pg_temp.pid('DOSSOU'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', (select (items -> 0 ->> 'service_id') from public.lab_orders_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid('DOSSOU'))))) ->> 'total_amount')::int,
      1000000) ->> 'total_amount')::int), true, 'même calcul que le devis pour un assuré');

-- Ni oubliée, ni facturée deux fois -------------------------------------------------------------
reset role;
create function pg_temp.act(p text) returns jsonb language sql security definer as $$
  select jsonb_build_array(jsonb_build_object('service_id', c.id)) from public.service_catalog c
  where c.id = (select v.service_catalog_id from public.visit_types v where v.name = 'Consultation ' || p) $$;
create function pg_temp.care() returns jsonb language sql security definer as $$
  select jsonb_build_array(jsonb_build_object('service_id', c.id)) from public.service_catalog c
  where c.category = 'NURSING' and c.is_active and c.unit_price > 0 order by c.name limit 1 $$;
create function pg_temp.due(p text) returns int language sql as $$
  select count(*)::int from public.visits_to_bill(pg_temp.fac()) where patient_id = pg_temp.pid(p) $$;
create function pg_temp.bill(p text, p_items jsonb, p_encounter uuid) returns jsonb language sql as $$
  select public.create_invoice_and_pay(pg_temp.pid(p), pg_temp.fac(), p_items, pg_temp.mode('CASH'), p_encounter, 1000000) $$;
create function pg_temp.close_visit(p text) returns void language sql security definer as $$
  update public.encounters set status = 'COMPLETED', closed_at = now() where id = (pg_temp.enc(p)).id $$;
grant execute on function pg_temp.act(text), pg_temp.care(), pg_temp.due(text), pg_temp.bill(text, jsonb, uuid), pg_temp.close_visit(text) to authenticated;
set local role authenticated;
select pg_temp.to_cash('HOUNSOU', 'générale');
select public.defer_visit_payment((pg_temp.tick('HOUNSOU')).id);
select lives_ok($$select pg_temp.bill('HOUNSOU', pg_temp.care(), (pg_temp.enc('HOUNSOU')).id)$$, 'un soin facturé pendant la venue');
select is(pg_temp.due('HOUNSOU'), 1, 'la consultation reste à facturer');
select is((select count(*)::int from public.deferred_payments(pg_temp.fac()) where source_id = (pg_temp.enc('HOUNSOU')).id), 1, 'et l''accord reste visible');
select public.cancel_payment_deferral((select deferral_id from public.deferred_payments(pg_temp.fac()) where source_id = (pg_temp.enc('HOUNSOU')).id));
select is(pg_temp.due('HOUNSOU'), 1, 'accord retiré : elle ne disparaît pas de la caisse');
select pg_temp.close_visit('HOUNSOU');
select throws_like($$select pg_temp.bill('HOUNSOU', pg_temp.act('générale'), null)$$, 'Ce patient a déjà une consultation à régler%', 'pas une consultation sans venue à côté');
select lives_ok($$select pg_temp.bill('HOUNSOU', pg_temp.act('générale'), (pg_temp.enc('HOUNSOU')).id)$$, 'facturée seule depuis la liste');
select throws_like($$select pg_temp.bill('HOUNSOU', pg_temp.act('générale'), (pg_temp.enc('HOUNSOU')).id)$$, 'La consultation de cette venue est déjà facturée%', 'pas deux fois');
select is(pg_temp.due('HOUNSOU'), 0, 'plus rien à facturer');
select lives_ok($$select pg_temp.bill('HOUNSOU', pg_temp.act('générale'), null)$$, 'une autre consultation, plus tard, reste possible');

select pg_temp.to_cash('AGOSSOU', 'générale');
select public.defer_visit_payment((pg_temp.tick('AGOSSOU')).id);
select pg_temp.pay('AGOSSOU', pg_temp.price('générale'), null, pg_temp.src('VISIT', (pg_temp.enc('AGOSSOU')).id));
reset role;
select is((select count(*)::int from public.payment_deferrals where encounter_id = (pg_temp.enc('AGOSSOU')).id and cancelled_at is null), 0, 'payé : l''accord s''arrête');
select pg_temp.add_lab('AGOSSOU', 'LAB-495-5', (pg_temp.enc('AGOSSOU')).id);
set local role authenticated;
select pg_temp.login(5);
select is(public.lab_order_billing(pg_temp.lab('LAB-495-5')) ->> 'status', 'NOT_BILLED', 'un examen demandé après le paiement se paie d''abord');
select public.change_visit_type((pg_temp.enc('AGOSSOU')).id, pg_temp.vt('gynécologique'), (pg_temp.enc('AGOSSOU')).visit_type_id);
select pg_temp.login(4);
create temp table main_invoice as select (pg_temp.inv('AGOSSOU')).id;
select lives_ok($$select public.bill_visit_complement((pg_temp.enc('AGOSSOU')).id, pg_temp.mode('CASH'), 1000000)$$, 'complément encaissé');
select pg_temp.login(9);
select throws_like($$select public.cancel_invoice((select id from main_invoice), 'Erreur')$$, 'Un complément de cette consultation est facturé%', 'le complément s''annule d''abord');
select lives_ok($$select public.cancel_invoice((pg_temp.inv('AGOSSOU')).id, 'Erreur')$$, 'complément annulé');
select lives_ok($$select public.cancel_invoice((select id from main_invoice), 'Erreur')$$, 'puis la consultation');
select pg_temp.login(4);
select is(pg_temp.due('AGOSSOU'), 1, 'elle redevient à facturer');

-- Droits ---------------------------------------------------------------------------------------
select pg_temp.login(5);
select is((select count(*)::int from public.payment_deferrals) + (select count(*)::int from public.invoice_sources), 0, 'le médecin ne lit ni les accords ni les factures');
select throws_ok($$select * from public.visits_to_bill(pg_temp.fac())$$, '42501', null, 'ni la liste de la caisse');
select throws_ok($$select * from public.deferred_payments(pg_temp.fac())$$, '42501', null, 'ni les paiements différés');
select throws_ok($$insert into public.payment_deferrals (organization_id, facility_id, patient_id, deferred_by) values (pg_temp.org(), pg_temp.fac(), pg_temp.pid('ADJOVI'), auth.uid())$$,
  '42501', null, 'aucune écriture directe');

select * from finish();
rollback;
