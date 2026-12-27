-- Dossier du patient : soins prescrits en consultation dans la chronologie et dans l'export.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(20);

set local session_replication_role = replica;
create function pg_temp.u(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid
$$;
create function pg_temp.id(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-9000-' || lpad(p_n::text, 12, '0'))::uuid
$$;
do $$
declare
  v_org uuid; v_fac uuid; v_patient uuid; v_product uuid; v_day timestamptz := date_trunc('day', now()) - interval '3 days' + interval '8 hours';
begin
  select p.organization_id, p.id into v_org, v_patient from public.patients p where p.last_name = 'ADJOVI';
  select f.id into v_fac from public.facilities f where f.organization_id = v_org order by f.created_at limit 1;
  select p.id into v_product from public.pharmacy_products p where p.code = 'CEFTRI-1G' and p.organization_id = v_org;

  insert into public.consultations (id, organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id, consultation_date, reason, history_of_illness, status, signed_at, signed_by)
  values (pg_temp.id(1), v_org, v_fac, v_patient, pg_temp.id(900), 'CS-TEST-1', pg_temp.u(5), v_day, 'Fièvre', 'Début brutal', 'SIGNED', v_day, pg_temp.u(5)),
         (pg_temp.id(2), v_org, v_fac, v_patient, pg_temp.id(901), 'CS-TEST-2', pg_temp.u(5), v_day, 'Toux', null, 'DRAFT', null, null);
  insert into public.consultation_cares (id, organization_id, facility_id, patient_id, consultation_id, position, care_type, label, dose, sessions_planned, interval_hours, status, ordered_by, activated_at)
  values (pg_temp.id(10), v_org, v_fac, v_patient, pg_temp.id(1), 1, 'MEDICATION', 'Ceftriaxone', '1 g', 4, 12, 'ACTIVE', pg_temp.u(5), v_day),
         (pg_temp.id(11), v_org, v_fac, v_patient, pg_temp.id(1), 2, 'DRESSING', 'Pansement', null, 1, null, 'ACTIVE', pg_temp.u(5), v_day),
         (pg_temp.id(12), v_org, v_fac, v_patient, pg_temp.id(2), 1, 'DRESSING', 'Soin du brouillon', null, 1, null, 'PLANNED', pg_temp.u(5), null);
  insert into public.consultation_care_sessions (id, organization_id, facility_id, care_id, outcome, status, performed_at, performed_by, not_done_reason, override_reason, error_reason, error_at)
  values (pg_temp.id(20), v_org, v_fac, pg_temp.id(10), 'DONE', 'RECORDED', v_day + interval '1 hour', pg_temp.u(16), null, 'Dose avancée', null, null),
         (pg_temp.id(21), v_org, v_fac, pg_temp.id(10), 'NOT_DONE', 'RECORDED', v_day + interval '10 hours', pg_temp.u(16), 'Absente', null, null, null),
         (pg_temp.id(22), v_org, v_fac, pg_temp.id(10), 'DONE', 'RECORDED', v_day + interval '1 day', pg_temp.u(16), null, null, null, null),
         (pg_temp.id(23), v_org, v_fac, pg_temp.id(11), 'DONE', 'ENTERED_IN_ERROR', v_day + interval '2 hours', pg_temp.u(16), null, null, 'Autre patiente', now());
  -- 50 : donné pendant une séance ; 51 : rattaché à une séance signalée erronée ; 52 et 53 : pareil, au séjour et aux urgences.
  insert into public.pharmacy_administrations (id, organization_id, facility_id, request_item_id, product_id, batch_id, patient_id, quantity, administered_at, administered_by)
  select pg_temp.id(n), v_org, v_fac, pg_temp.id(903), v_product, pg_temp.id(904), v_patient, 1, v_day + interval '1 hour', pg_temp.u(16) from generate_series(50, 53) n;
  insert into public.consultation_care_products (organization_id, facility_id, session_id, pharmacy_administration_id, was_linked)
  values (v_org, v_fac, pg_temp.id(20), pg_temp.id(50), true), (v_org, v_fac, pg_temp.id(23), pg_temp.id(51), true);
  -- 54 : médicament utilisé pour un pansement.
  insert into public.pharmacy_administrations (id, organization_id, facility_id, request_item_id, product_id, batch_id, patient_id, quantity, administered_at, administered_by)
  values (pg_temp.id(54), v_org, v_fac, pg_temp.id(903), v_product, pg_temp.id(904), v_patient, 1, v_day + interval '2 days', pg_temp.u(16));
  insert into public.consultation_care_sessions (id, organization_id, facility_id, care_id, outcome, performed_at, performed_by)
  values (pg_temp.id(24), v_org, v_fac, pg_temp.id(11), 'DONE', v_day + interval '2 days', pg_temp.u(16));
  insert into public.consultation_care_products (organization_id, facility_id, session_id, pharmacy_administration_id, was_linked)
  values (v_org, v_fac, pg_temp.id(24), pg_temp.id(54), false);
  update public.consultation_cares set product_id = v_product where id = pg_temp.id(10);
  insert into public.care_orders (id, organization_id, facility_id, admission_id, care_type, label, schedule_type, interval_minutes, start_at, prescribed_by, status)
  values (pg_temp.id(60), v_org, v_fac, pg_temp.id(905), 'OTHER', 'Soin', 'INTERVAL', 720, v_day, pg_temp.u(5), 'ACTIVE');
  insert into public.care_performances (id, organization_id, facility_id, care_order_id, outcome, performed_at, performed_by, status, error_reason, error_at)
  values (pg_temp.id(61), v_org, v_fac, pg_temp.id(60), 'DONE', v_day, pg_temp.u(16), 'ENTERED_IN_ERROR', 'Erreur', now());
  insert into public.care_performance_products (organization_id, facility_id, care_performance_id, pharmacy_administration_id)
  values (v_org, v_fac, pg_temp.id(61), pg_temp.id(52));
  insert into public.emergency_cares (id, organization_id, facility_id, visit_id, care_type, label, status, ordered_by, performed_at, performed_by, recorded_at, closed_reason, closed_at)
  values (pg_temp.id(62), v_org, v_fac, pg_temp.id(906), 'OTHER', 'Soin', 'ENTERED_IN_ERROR', pg_temp.u(17), v_day, pg_temp.u(16), v_day, 'Erreur', now());
  insert into public.emergency_care_products (organization_id, facility_id, emergency_care_id, pharmacy_administration_id, was_linked)
  values (v_org, v_fac, pg_temp.id(62), pg_temp.id(53), true);
end;
$$;
set local session_replication_role = origin;

create function pg_temp.pid() returns uuid language sql stable security definer as $$
  select id from public.patients where last_name = 'ADJOVI'
$$;
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.cares() returns table (status text, ref_id uuid, items jsonb) language sql as $$
  select t.status, t.ref_id, t.details -> 'items' from public.patient_timeline(pg_temp.pid(), array['CARE']) t order by t.occurred_at
$$;
create function pg_temp.given() returns uuid[] language sql as $$
  select array_agg(t.ref_id order by t.ref_id) from public.patient_timeline(pg_temp.pid(), array['MEDICATION']) t
$$;
do $$
begin
  execute (select string_agg(format('grant execute on function %s to authenticated', p.oid::regprocedure), ';')
           from pg_proc p where p.pronamespace = pg_my_temp_schema());
end;
$$;

set local role authenticated;
-- L'infirmier : lit la consultation, le séjour et les produits
select pg_temp.login(16);
select is((select count(*)::int from pg_temp.cares()), 3, 'une ligne par jour de soins, sans la séance signalée erronée');
select is((select array_agg(distinct c.status || c.ref_id) from pg_temp.cares() c), array['CONSULTATION' || pg_temp.id(1)], 'la ligne ouvre la consultation');
select ok((select items -> 0 @> '{"label": "Ceftriaxone", "dose": "1 g", "done": 1, "not_done": 1}' from pg_temp.cares() limit 1), 'séances faites et non faites');
select is((select items #>> '{0,remarks,0,note}' from pg_temp.cares() limit 1), 'écart expliqué : Dose avancée', 'l''écart est dit');
select is((select items #>> '{0,remarks,1,not_done_reason}' from pg_temp.cares() limit 1), 'Absente', 'la raison d''un soin non fait est dite');
select ok((select count(*) = 1 from pg_temp.cares() c where c.items::text like '%"products": "%' and c.items #>> '{0,label}' = 'Pansement'),
          'le produit d''un pansement est nommé ; celui de la prescription n''est pas répété');
select ok(not pg_temp.id(54) = any (pg_temp.given()), 'et n''est pas compté deux fois');
select ok(not pg_temp.id(50) = any (pg_temp.given()), 'un produit donné pendant une séance n''est pas montré deux fois');
select ok(pg_temp.id(51) = any (pg_temp.given()), 'produit rattaché à une séance erronée : toujours montré');
select ok(pg_temp.id(52) = any (pg_temp.given()), 'pareil pour un soin du séjour');
select ok(pg_temp.id(53) = any (pg_temp.given()), 'pareil pour un soin des urgences');

-- Le pharmacien ne lit pas les consultations : pas de soins, mais tous les produits
select pg_temp.login(15);
select is((select count(*)::int from pg_temp.cares()), 0, 'sans droit sur les consultations, pas de séances');
select ok(pg_temp.id(50) = any (pg_temp.given()), 'le pharmacien voit le produit donné');

-- L'export du médecin
select pg_temp.login(5);
create temp table export on commit drop as select public.patient_export_data(pg_temp.pid()) as d;
create temp table c on commit drop as select x as j from export, jsonb_array_elements(d -> 'consultations') x;
select is((select count(*)::int from c), 1, 'le brouillon et son plan de soins ne sortent pas');
select is((select j ->> 'history' from c), 'Début brutal', 'l''histoire de la maladie part avec la consultation');
select is((select jsonb_agg(k ->> 'label' order by k ->> 'label') from c, jsonb_array_elements(j -> 'cares') k), '["Ceftriaxone", "Pansement"]'::jsonb, 'les soins prescrits partent');
select is((select (j #>> '{cares,0,done}')::int from c), 2, 'séances faites');
select ok((select (j #>> '{cares,0,last_done_at}')::timestamptz is not null from c), 'date de la dernière séance faite');
select is((select (j #>> '{cares,1,done}')::int from c), 1, 'une séance signalée erronée ne compte pas');
reset role;
select ok(not has_function_privilege('anon', 'public.patient_timeline(uuid, text[], integer, timestamptz)', 'execute')
          and not has_function_privilege('anon', 'public.patient_export_data(uuid)', 'execute'), 'droits d''exécution inchangés');

select * from finish();
rollback;
