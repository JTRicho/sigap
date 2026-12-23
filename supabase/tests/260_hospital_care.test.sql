-- Soins en hospitalisation : visites, prescriptions, plan de soins, soins faits ou non faits,
-- produits de la pharmacie, transmissions, erreurs, arrêt, départ, décès, droits, verrous.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(98);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p $$;
create function pg_temp.svc(p text) returns uuid language sql security definer as $$
  select id from public.services where code = p and facility_id = '00000000-0000-4000-8000-000000000101' $$;
create function pg_temp.prod(p text) returns uuid language sql security definer as $$
  select id from public.pharmacy_products where code = p $$;
create function pg_temp.adm(p text) returns public.admissions language sql security definer as $$
  select a.* from public.admissions a where a.patient_id = pg_temp.pid(p) order by a.admission_number desc limit 1 $$;
create function pg_temp.ord(p text) returns public.care_orders language sql security definer as $$
  select c.* from public.care_orders c where c.label = p order by c.created_at desc limit 1 $$;
create function pg_temp.perf(p text) returns public.care_performances language sql security definer as $$
  select c.* from public.care_performances c where c.care_order_id = (pg_temp.ord(p)).id
  order by c.status desc, c.performed_at desc limit 1 $$;
create function pg_temp.item(p_req uuid, p text) returns uuid language sql security definer as $$
  select i.id from public.pharmacy_request_items i where i.request_id = p_req and i.product_id = pg_temp.prod(p) $$;
create function pg_temp.left_(p uuid) returns bigint language sql security definer as $$
  select app.pharmacy_item_remaining(p) $$;
create function pg_temp.due(p text, p_from timestamptz, p_to timestamptz) returns int language sql security definer as $$
  select count(*)::int from app.care_due_times(pg_temp.ord(p), p_from, p_to) $$;
-- Début commun : il y a 6 heures, à la minute.
create function pg_temp.t0() returns timestamptz language sql as $$ select date_trunc('minute', now()) - interval '6 hours' $$;
create function pg_temp.install(p text, p_bed text) returns void language plpgsql as $$
begin
  perform pg_temp.login(5);
  perform public.request_admission(pg_temp.pid(p), pg_temp.fac(), pg_temp.svc('HMED'), 'URGENT', 'Paludisme grave',
                                   '00000000-0000-4000-8000-000000001005');
  perform public.admit_patient((pg_temp.adm(p)).id, (pg_temp.adm(p)).updated_at,
                               (select b.id from public.beds b where b.code = p_bed), pg_temp.t0() - interval '1 hour');
end $$;
create function pg_temp.freebed(p_n int) returns text language sql security definer as $$
  select b.code::text from public.beds b join public.rooms r on r.id = b.room_id join public.services s on s.id = r.service_id
  where s.code = 'HMED' and b.status = 'AVAILABLE' order by b.code offset p_n - 1 limit 1 $$;
create function pg_temp.approve_serve(p_req uuid) returns void language plpgsql as $$
declare v_items jsonb;
begin
  perform pg_temp.login(15);
  select jsonb_agg(jsonb_build_object('item_id', id, 'quantity', quantity_requested)) into v_items
  from public.pharmacy_request_items where request_id = p_req;
  perform public.review_pharmacy_request(p_req, 'APPROVE', (select updated_at from public.pharmacy_requests where id = p_req), v_items);
  perform public.serve_pharmacy_request(p_req, v_items, '00000000-0000-4000-8000-000000001003');
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
create temp table beds_used (n int primary key, code text);
insert into beds_used values (1, pg_temp.freebed(1)), (2, pg_temp.freebed(2));
grant select on beds_used to authenticated;

set local role authenticated;
select pg_temp.install('HOUNKPÈ', (select code from beds_used where n = 1));
select pg_temp.install('TOSSOU', (select code from beds_used where n = 2));
select is((pg_temp.adm('HOUNKPÈ')).status::text, 'ADMITTED', 'patient installé');

-- ---------------------------------------------------------------------------
-- Visites et transmissions
-- ---------------------------------------------------------------------------
select pg_temp.login(16);
select throws_ok($$select public.record_inpatient_visit((pg_temp.adm('HOUNKPÈ')).id, 'x')$$, '42501', 'Seul un médecin note une visite.',
                 'l''infirmier ne note pas de visite');
select pg_temp.login(5);
select throws_ok($$select public.record_inpatient_visit((pg_temp.adm('HOUNKPÈ')).id, '  ')$$, '22023', 'Écrivez vos observations.', 'visite vide refusée');
select throws_ok($$select public.record_inpatient_visit((pg_temp.adm('HOUNKPÈ')).id, 'x', null, now() - interval '20 hours')$$, '22023', null,
                 'visite avant l''installation refusée');
select throws_ok($$select public.record_inpatient_visit((pg_temp.adm('HOUNKPÈ')).id, 'x', null, now() + interval '1 hour')$$, '22023', null,
                 'visite future refusée');
select lives_ok($$select public.record_inpatient_visit((pg_temp.adm('HOUNKPÈ')).id, 'Fièvre en baisse', 'Poursuivre')$$, 'le médecin note sa visite');
select lives_ok($$select public.record_inpatient_visit((pg_temp.adm('HOUNKPÈ')).id, 'Erreur de patient')$$, 'seconde visite');
select throws_ok($$select public.record_inpatient_visit(gen_random_uuid(), 'x')$$, 'P0002', null, 'hospitalisation inconnue');
select throws_ok($$select public.record_nursing_note((pg_temp.adm('HOUNKPÈ')).id, 'x')$$, '42501', null, 'le médecin n''écrit pas de transmission');
select pg_temp.login(16);
select lives_ok($$select public.record_nursing_note((pg_temp.adm('HOUNKPÈ')).id, 'A bien mangé', 'Alimentation', true)$$, 'transmission de l''infirmier');
select throws_ok($$select public.record_nursing_note((pg_temp.adm('HOUNKPÈ')).id, '')$$, '22023', 'Écrivez la transmission.', 'transmission vide refusée');
select pg_temp.login(3);
select throws_ok($$select public.record_nursing_note((pg_temp.adm('HOUNKPÈ')).id, 'x')$$, 'P0002', null, 'l''aide-soignant n''écrit pas de transmission');
select is((select count(*)::int from public.nursing_notes) + (select count(*)::int from public.inpatient_visits), 0,
          'l''aide-soignant ne lit ni visites ni transmissions');

-- Erreurs signalées par l'auteur
select pg_temp.login(10);
select throws_ok($$select public.mark_care_error('VISIT', (select id from public.inpatient_visits where observations = 'Erreur de patient'),
                   (select updated_at from public.inpatient_visits where observations = 'Erreur de patient'), 'x')$$, '42501', null,
                 'seul l''auteur signale une erreur');
select pg_temp.login(5);
select throws_ok($$select public.mark_care_error('VISIT', (select id from public.inpatient_visits where observations = 'Erreur de patient'),
                   now() - interval '1 day', 'x')$$, '40001', null, 'visite modifiée entre-temps');
select throws_ok($$select public.mark_care_error('VISIT', (select id from public.inpatient_visits where observations = 'Erreur de patient'),
                   (select updated_at from public.inpatient_visits where observations = 'Erreur de patient'), ' ')$$, '22023', 'Indiquez le motif.', 'motif obligatoire');
select lives_ok($$select public.mark_care_error('VISIT', (select id from public.inpatient_visits where observations = 'Erreur de patient'),
                   (select updated_at from public.inpatient_visits where observations = 'Erreur de patient'), 'Mauvais patient')$$, 'visite signalée erronée');
select throws_ok($$select public.mark_care_error('VISIT', (select id from public.inpatient_visits where observations = 'Erreur de patient'),
                   (select updated_at from public.inpatient_visits where observations = 'Erreur de patient'), 'x')$$, '22023', null, 'une seule fois');
select throws_ok($$select public.mark_care_error('AUTRE', gen_random_uuid(), now(), 'x')$$, '22023', null, 'type inconnu');
select throws_ok($$select public.undo_admission((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at, 'x')$$, '22023', null,
                 'installation non annulable quand des soins sont notés');

-- ---------------------------------------------------------------------------
-- Prescriptions
-- ---------------------------------------------------------------------------
create function pg_temp.rx(p_type text, p_label text, p_sched text, p_dose text default null, p_product text default null,
                           p_times time[] default null, p_hours int default null, p_case text default null,
                           p_min int default null, p_max int default null, p_start timestamptz default null,
                           p_end timestamptz default null, p_req uuid default null, p_patient text default 'HOUNKPÈ')
returns public.care_orders language sql as $$
  select public.prescribe_care((pg_temp.adm(p_patient)).id, p_type, p_label, p_sched, p_start, p_end, p_times, p_hours, p_case,
                               p_min, p_max, case when p_product is not null then pg_temp.prod(p_product) end, p_dose, null, null, p_req)
$$;
select pg_temp.login(16);
select throws_ok($$select pg_temp.rx('DRESSING', 'Pansement', 'ONCE')$$, '42501', 'Seul un médecin prescrit un soin.', 'l''infirmier ne prescrit pas');
select pg_temp.login(8);
select throws_ok($$select pg_temp.rx('DRESSING', 'Pansement', 'ONCE')$$, '42501', null, 'la sage-femme non plus');
select pg_temp.login(5);
select throws_ok($$select pg_temp.rx('AUTRE', 'x', 'ONCE')$$, '22023', 'Choisissez le type de soin.', 'type inconnu');
select throws_ok($$select pg_temp.rx('DRESSING', ' ', 'ONCE')$$, '22023', 'Indiquez le soin à faire.', 'libellé obligatoire');
select throws_ok($$select pg_temp.rx('MEDICATION', 'x', 'ONCE')$$, '22023', 'Indiquez la dose.', 'dose obligatoire pour un médicament');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'ONCE', null, 'CEFTRI-1G')$$, '22023', null, 'pas de médicament pour un pansement');
select throws_ok($$select pg_temp.rx('MEDICATION', 'x', 'ONCE', '1', 'SERING-5')$$, '22023', null, 'une seringue n''est pas un médicament');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'PARFOIS')$$, '22023', 'Choisissez quand faire le soin.', 'rythme inconnu');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'DAILY_TIMES', p_times => array[]::time[])$$, '22023', null, 'heures obligatoires');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'INTERVAL')$$, '22023', null, 'intervalle obligatoire');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'INTERVAL', p_hours => 0)$$, '22023', null, 'intervalle nul refusé');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'AS_NEEDED')$$, '22023', 'Indiquez dans quel cas faire ce soin.', 'si besoin : cas obligatoire');
select throws_ok($$select pg_temp.rx('MEDICATION', 'x', 'AS_NEEDED', '1 g', p_case => 'Douleur')$$, '22023', null, 'médicament si besoin : limite obligatoire');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'ONCE', p_start => now() - interval '20 hours')$$, '22023', null, 'début avant l''installation refusé');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'INTERVAL', p_hours => 6, p_end => now() - interval '1 hour')$$, '22023', null, 'fin avant le début refusée');

select lives_ok($$select pg_temp.rx('MONITORING', 'Glycémie', 'INTERVAL', p_hours => 4, p_start => pg_temp.t0())$$, 'surveillance toutes les 4 h');
select is(pg_temp.due('Glycémie', pg_temp.t0(), pg_temp.t0() + interval '24 hours'), 6, '6 heures prévues en 24 h');
select is(pg_temp.due('Glycémie', pg_temp.t0() + interval '1 hour', pg_temp.t0() + interval '5 hours'), 1, 'une seule entre deux bornes');
select is(pg_temp.due('Glycémie', pg_temp.t0() - interval '1 day', pg_temp.t0()), 0, 'rien avant le début');
select lives_ok($$select pg_temp.rx('DRESSING', 'Pansement jour', 'DAILY_TIMES', p_times => array['20:00', '08:00', '08:00']::time[])$$, 'pansement à 8 h et 20 h');
select is((pg_temp.ord('Pansement jour')).daily_times, array['08:00', '20:00']::time[], 'heures triées, sans doublon');
select is(pg_temp.due('Pansement jour', date_trunc('day', now()) + interval '2 days', date_trunc('day', now()) + interval '4 days'), 4, 'deux fois par jour');
reset role;
select is((select array_agg(to_char(x at time zone 'Africa/Porto-Novo', 'HH24:MI') order by x)
           from app.care_due_times(pg_temp.ord('Pansement jour'), date_trunc('day', now()) + interval '2 days',
                                   date_trunc('day', now()) + interval '3 days') x), array['08:00', '20:00'], 'à l''heure du Bénin');
set local role authenticated;
select lives_ok($$select pg_temp.rx('MEDICATION', 'Ceftriaxone', 'INTERVAL', '1 g', 'CEFTRI-1G', p_hours => 3, p_start => pg_temp.t0())$$, 'antibiotique prescrit');
select lives_ok($$select pg_temp.rx('MEDICATION', 'Paracétamol si douleur', 'AS_NEEDED', '1 g', p_case => 'Douleur', p_min => 6, p_max => 1, p_start => pg_temp.t0())$$, 'antalgique si besoin');
select lives_ok($$select pg_temp.rx('HYGIENE', 'Toilette', 'ONCE', p_req => '00000000-0000-4000-8000-00000000aaaa')$$, 'soin unique');
select lives_ok($$select pg_temp.rx('HYGIENE', 'Toilette', 'ONCE', p_req => '00000000-0000-4000-8000-00000000aaaa')$$, 'même envoi rejoué');
select is((select count(*)::int from public.care_orders where label = 'Toilette'), 1, 'pas de doublon');

-- ---------------------------------------------------------------------------
-- Soins faits et non faits
-- ---------------------------------------------------------------------------
create function pg_temp.done(p text, p_planned timestamptz default null, p_at timestamptz default null, p_note text default null,
                             p_item uuid default null, p_qty int default null, p_req uuid default null)
returns public.care_performances language sql as $$
  select public.perform_care((pg_temp.ord(p)).id, 'DONE', p_planned, p_at, null, p_note, p_item, p_qty, null, p_req)
$$;
select throws_ok($$select pg_temp.done('Glycémie', pg_temp.t0())$$, '42501', null, 'le médecin ne note pas les soins');
select pg_temp.login(16);
select lives_ok($$select pg_temp.done('Glycémie', pg_temp.t0(), pg_temp.t0() + interval '10 minutes', '1,1 g/L')$$, 'premier soin fait');
select throws_ok($$select pg_temp.done('Glycémie', pg_temp.t0())$$, '40001', null, 'jamais deux fois la même heure');
select throws_ok($$select pg_temp.done('Glycémie', pg_temp.t0() + interval '1 hour')$$, '22023', null, 'heure non prévue refusée');
select throws_ok($$select pg_temp.done('Glycémie')$$, '22023', null, 'heure prévue obligatoire');
select throws_ok($$select pg_temp.done('Glycémie', pg_temp.t0() + interval '12 hours')$$, '22023', 'Ce soin est prévu dans plus de 4 heures.', 'trop en avance');
select throws_ok($$select public.perform_care((pg_temp.ord('Glycémie')).id, 'NOT_DONE', pg_temp.t0() + interval '4 hours')$$, '22023',
                 'Indiquez pourquoi le soin n''est pas fait.', 'motif obligatoire si non fait');
select lives_ok($$select public.perform_care((pg_temp.ord('Glycémie')).id, 'NOT_DONE', pg_temp.t0() + interval '4 hours', null, 'Patient à la radio')$$, 'soin non fait');

-- Si besoin
select throws_ok($$select pg_temp.done('Paracétamol si douleur', null, pg_temp.t0() + interval '1 hour')$$, '22023', null, 'provenance du médicament obligatoire');
select lives_ok($$select pg_temp.done('Paracétamol si douleur', null, pg_temp.t0() + interval '1 hour', 'Apporté par la famille')$$, 'donné, avec sa provenance');
select throws_ok($$select pg_temp.done('Paracétamol si douleur', null, pg_temp.t0() + interval '3 hours')$$, '22023',
                 'Le délai minimum entre deux prises n''est pas respecté. Prévenez le médecin et expliquez dans la remarque.', 'délai non respecté signalé');
select throws_ok($$select public.perform_care((pg_temp.ord('Paracétamol si douleur')).id, 'NOT_DONE', null, null, 'x')$$, '22023', null, 'si besoin : pas de « non fait »');
select throws_ok($$select pg_temp.done('Paracétamol si douleur', pg_temp.t0(), null, 'x')$$, '22023', null, 'si besoin : pas d''heure prévue');

-- ---------------------------------------------------------------------------
-- Produit de la pharmacie
-- ---------------------------------------------------------------------------
select pg_temp.login(5);
insert into t select 'P', (public.submit_pharmacy_request(pg_temp.fac(), pg_temp.svc('HMED'), 'Antibiothérapie',
  jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('CEFTRI-1G'), 'quantity', 4),
                    jsonb_build_object('product_id', pg_temp.prod('GENTA-80'), 'quantity', 2)),
  p_patient_id => pg_temp.pid('HOUNKPÈ'))).id;
select pg_temp.approve_serve((select v from t where k = 'P'));
insert into t select 'C', pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G');
insert into t select 'G', pg_temp.item((select v from t where k = 'P'), 'GENTA-80');
select pg_temp.login(16);
select throws_ok($$select pg_temp.done('Ceftriaxone', pg_temp.t0() + interval '6 hours', null, 'x', (select v from t where k = 'G'), 1)$$,
                 '22023', 'Ce produit n''est pas celui qui est prescrit.', 'mauvais produit refusé');
select throws_ok($$select pg_temp.done('Ceftriaxone', pg_temp.t0() + interval '6 hours', null, null, (select v from t where k = 'C'), 9)$$,
                 '22023', null, 'pas plus que le reste au service');
select lives_ok($$select pg_temp.done('Ceftriaxone', pg_temp.t0() + interval '6 hours', null, null, (select v from t where k = 'C'), 1, '00000000-0000-4000-8000-00000000bbbb')$$, 'antibiotique donné');
select lives_ok($$select pg_temp.done('Ceftriaxone', pg_temp.t0() + interval '6 hours', null, null, (select v from t where k = 'C'), 1, '00000000-0000-4000-8000-00000000bbbb')$$, 'même envoi rejoué');
select is(pg_temp.left_((select v from t where k = 'C')), 3::bigint, 'produit déduit une seule fois');
select throws_ok($$select public.mark_pharmacy_administration_error((pg_temp.perf('Ceftriaxone')).pharmacy_administration_id,
                   'x', (select updated_at from public.pharmacy_administrations where id = (pg_temp.perf('Ceftriaxone')).pharmacy_administration_id))$$,
                 '22023', null, 'l''erreur se signale depuis le soin');
select lives_ok($$select public.mark_care_error('PERFORMANCE', (pg_temp.perf('Ceftriaxone')).id, (pg_temp.perf('Ceftriaxone')).updated_at, 'Pas donné')$$, 'soin signalé erroné');
select is(pg_temp.left_((select v from t where k = 'C')), 4::bigint, 'le produit revient au service');
select lives_ok($$select pg_temp.done('Ceftriaxone', pg_temp.t0() + interval '6 hours', null, null, (select v from t where k = 'C'), 1)$$, 'l''heure est de nouveau à faire');

-- ---------------------------------------------------------------------------
-- Plan de soins
-- ---------------------------------------------------------------------------
create function pg_temp.plan_(p_label text, p_admission uuid default null) returns text language sql as $$
  select string_agg(coalesce(outcome, case when planned_at is null then 'si besoin' else 'à faire' end), ','
                    order by coalesce(planned_at, performed_at) nulls last)
  from public.care_plan(pg_temp.fac(), pg_temp.t0(), pg_temp.t0() + interval '12 hours', p_admission) where label = p_label
$$;
select is(pg_temp.plan_('Glycémie'), 'DONE,NOT_DONE,à faire', 'plan : fait, non fait, à faire');
select is(pg_temp.plan_('Paracétamol si douleur'), 'DONE,si besoin', 'plan : si besoin');
select is(pg_temp.plan_('Ceftriaxone', (pg_temp.adm('HOUNKPÈ')).id), 'à faire,à faire,DONE,à faire', 'plan d''un patient ; l''erreur ne compte pas');
select is(pg_temp.plan_('Glycémie', (pg_temp.adm('TOSSOU')).id), null, 'rien chez l''autre patient');
select throws_ok($$select * from public.care_plan(pg_temp.fac(), now(), now() + interval '3 days')$$, '22023', null, 'période limitée');
select pg_temp.login(3);
select throws_ok($$select * from public.care_plan(pg_temp.fac(), now(), now() + interval '1 day')$$, '42501', null, 'plan fermé à l''aide-soignant');

-- ---------------------------------------------------------------------------
-- Arrêt, départ, décès
-- ---------------------------------------------------------------------------
select pg_temp.login(16);
select throws_ok($$select public.stop_care_order((pg_temp.ord('Glycémie')).id, (pg_temp.ord('Glycémie')).updated_at, 'x')$$, '42501', null, 'l''infirmier n''arrête pas un soin');
select pg_temp.login(5);
select throws_ok($$select public.stop_care_order((pg_temp.ord('Glycémie')).id, (pg_temp.ord('Glycémie')).updated_at, 'x', true)$$, '22023', null, 'prescription déjà suivie de soins : arrêt seulement');
select lives_ok($$select public.stop_care_order((pg_temp.ord('Glycémie')).id, (pg_temp.ord('Glycémie')).updated_at, 'Glycémies normales')$$, 'surveillance arrêtée');
select is(pg_temp.plan_('Glycémie'), 'DONE,NOT_DONE', 'plus rien à faire, le passé reste');
select lives_ok($$select public.stop_care_order((pg_temp.ord('Toilette')).id, (pg_temp.ord('Toilette')).updated_at, 'Mauvais patient', true)$$, 'prescription erronée');
-- Soin fait un peu en avance, puis arrêté avant l'heure prévue : il se note encore.
select lives_ok($$select pg_temp.rx('DRESSING', 'Pansement avancé', 'ONCE', p_start => now() + interval '1 hour')$$, 'pansement prévu dans une heure');
select public.stop_care_order((pg_temp.ord('Pansement avancé')).id, (pg_temp.ord('Pansement avancé')).updated_at, 'Plus utile');
select pg_temp.login(16);
select lives_ok($$select pg_temp.done('Pansement avancé', (pg_temp.ord('Pansement avancé')).start_at, now() - interval '5 minutes')$$, 'fait avant l''arrêt : noté');
select throws_ok($$select public.perform_care((pg_temp.ord('Glycémie')).id, 'NOT_DONE', pg_temp.t0() + interval '8 hours', null, 'x')$$, '22023', null, 'arrêté : plus rien à noter « non fait »');
select pg_temp.login(5);
select is(pg_temp.plan_('Toilette'), null, 'elle disparaît du plan');
select lives_ok($$select public.order_discharge((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at, 'HOME', 'Guéri', 'Évolution favorable')$$, 'sortie décidée');
select lives_ok($$select public.confirm_departure((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at)$$, 'départ');
select is(pg_temp.due('Ceftriaxone', now() + interval '1 minute', now() + interval '1 day'), 0, 'plus de soin après le départ');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'ONCE')$$, '22023', 'Ce patient est déjà parti.', 'plus de prescription après le départ');
select pg_temp.login(16);
select lives_ok($$select public.record_nursing_note((pg_temp.adm('HOUNKPÈ')).id, 'Parti avec sa famille')$$, 'transmission tardive possible');

select pg_temp.login(5);
select lives_ok($$select pg_temp.rx('MONITORING', 'Tension', 'INTERVAL', p_hours => 1, p_start => pg_temp.t0(), p_patient => 'TOSSOU')$$, 'surveillance de TOSSOU');
select public.order_discharge((pg_temp.adm('TOSSOU')).id, (pg_temp.adm('TOSSOU')).updated_at, 'DECEASED', 'Choc', 'Décès', p_died_at => pg_temp.t0() + interval '90 minutes');
select is(pg_temp.due('Tension', pg_temp.t0(), now()), 2, 'plus de soin prévu après l''heure du décès');
select throws_ok($$select pg_temp.rx('DRESSING', 'x', 'ONCE', p_patient => 'TOSSOU')$$, '22023', 'Ce patient est enregistré comme décédé.', 'pas de prescription après un décès');
select pg_temp.login(16);
select throws_ok($$select pg_temp.done('Tension', pg_temp.t0() + interval '1 hour', now())$$, '22023', null, 'pas de soin fait après le décès');

-- ---------------------------------------------------------------------------
-- Verrous en base
-- ---------------------------------------------------------------------------
select throws_ok($$insert into public.nursing_notes (organization_id) values (null)$$, '42501', null, 'pas d''écriture directe');
reset role;
select throws_ok($$delete from public.care_performances$$, '22023', 'Les données de soins ne s''effacent pas.', 'rien ne s''efface');
select throws_ok($$update public.care_orders set dose = '2 g'$$, '22023', null, 'une prescription ne se modifie pas');
select throws_ok($$update public.inpatient_visits set observations = 'x' where status = 'RECORDED'$$, '22023', null, 'une visite non plus');

select * from finish();
rollback;
