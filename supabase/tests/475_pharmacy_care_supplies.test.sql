-- Registre n°102 : l'infirmier demande à la pharmacie les articles d'un soin du plan de soins.
-- La demande est rattachée au soin et au patient ; le soin doit être en cours, du même patient et
-- du même établissement ; seul un soignant qui fait ou prescrit les soins peut la rattacher.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

set local session_replication_role = replica;
do $$
declare
  v_org uuid; v_fac uuid := '00000000-0000-4000-8000-000000000101'; v_patient uuid; v_other uuid;
begin
  select p.organization_id, p.id into v_org, v_patient from public.patients p where p.last_name = 'ADJOVI';
  select p.id into v_other from public.patients p where p.organization_id = v_org and p.id <> v_patient order by p.created_at limit 1;
  insert into public.consultations (id, organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id,
                                    consultation_date, reason, status, signed_at, signed_by)
  values ('00000000-0000-4000-9000-000000000001', v_org, v_fac, v_patient, '00000000-0000-4000-9000-000000000900', 'CS-T475',
          '00000000-0000-4000-8000-000000001005', now(), 'Plaie', 'SIGNED', now(), '00000000-0000-4000-8000-000000001005');
  insert into public.consultation_cares (id, organization_id, facility_id, patient_id, consultation_id, position, care_type, label,
                                         sessions_planned, status, ordered_by, activated_at, stopped_at, stopped_by, stop_reason)
  values ('00000000-0000-4000-9000-000000000010', v_org, v_fac, v_patient, '00000000-0000-4000-9000-000000000001', 1, 'DRESSING',
          'Pansement de la jambe', 1, 'ACTIVE', '00000000-0000-4000-8000-000000001005', now(), null, null, null),
         ('00000000-0000-4000-9000-000000000011', v_org, v_fac, v_patient, '00000000-0000-4000-9000-000000000001', 2, 'DRESSING',
          'Soin arrêté', 1, 'STOPPED', '00000000-0000-4000-8000-000000001005', now(), now(), '00000000-0000-4000-8000-000000001005', 'Guéri');
  perform set_config('t475.other', v_other::text, true);
end;
$$;
set local session_replication_role = origin;

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid() returns uuid language sql stable security definer as $$
  select id from public.patients where last_name = 'ADJOVI'
$$;
create function pg_temp.line(p_code text, p_qty int) returns jsonb language sql security definer as $$
  select jsonb_build_array(jsonb_build_object('product_id', (select id from public.pharmacy_products where code = p_code), 'quantity', p_qty))
$$;
create function pg_temp.send(p_care text, p_patient uuid default null, p_request uuid default null,
                             p_surgery uuid default null)
returns public.pharmacy_requests language sql as $$
  select public.submit_pharmacy_request(
    p_facility_id => '00000000-0000-4000-8000-000000000101',
    p_service_id => (select id from public.services where code = 'CONS' and facility_id = '00000000-0000-4000-8000-000000000101'),
    p_reason => 'Articles pour le soin : pansement', p_lines => pg_temp.line('AMOX-500', 2),
    p_patient_id => coalesce(p_patient, pg_temp.pid()), p_surgery_id => p_surgery, p_request_id => p_request,
    p_care_id => ('00000000-0000-4000-9000-0000000000' || p_care)::uuid)
$$;
create function pg_temp.ev() returns int language sql security definer as $$
  select count(*)::int from public.domain_events where event_type = 'pharmacy.request_submitted' and payload ->> 'care_id' is not null
$$;
do $$
begin
  execute (select string_agg(format('grant execute on function %s to authenticated', p.oid::regprocedure), ';')
           from pg_proc p where p.pronamespace = pg_my_temp_schema());
end;
$$;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;

select has_column('public', 'pharmacy_requests', 'care_id', 'une demande peut être rattachée à un soin');
select ok(not has_function_privilege('anon', 'public.submit_pharmacy_request(uuid, uuid, text, jsonb, text, uuid, uuid, uuid, uuid, uuid, uuid)', 'execute'),
          'pas d''accès anonyme');
select ok(not exists (select 1 from pg_proc where proname = 'submit_pharmacy_request' and pronargs = 10),
          'l''ancienne signature a disparu');

set local role authenticated;

-- L'infirmier demande les articles du soin.
select pg_temp.login('1016');
insert into t select 'r1', (pg_temp.send('10', p_request => '00000000-0000-4000-9000-000000000100')).id;
select is((select care_id from public.pharmacy_requests where id = (select v from t where k = 'r1')),
          '00000000-0000-4000-9000-000000000010'::uuid, 'la demande est rattachée au soin');
select is((select patient_id from public.pharmacy_requests where id = (select v from t where k = 'r1')),
          pg_temp.pid(), 'et au patient du soin');
select is((select count(*)::int from public.pharmacy_request_items where request_id = (select v from t where k = 'r1')), 1,
          'avec ses articles');
select is(pg_temp.ev(), 1, 'événement avec le soin');
select is((pg_temp.send('10', p_request => '00000000-0000-4000-9000-000000000100')).id, (select v from t where k = 'r1'),
          'un renvoi de la même demande ne la double pas');
select throws_ok($$ select pg_temp.send('11', p_request => '00000000-0000-4000-9000-000000000100') $$, '22023',
                 'Cette demande a déjà été enregistrée pour un autre soin.', 'un renvoi ne change pas de soin');

-- Refus.
select throws_ok($$ select pg_temp.send('11') $$, '22023',
                 'Ce soin n''est plus en cours : il a été arrêté ou n''est pas encore prescrit.', 'soin arrêté refusé');
select throws_ok($$ select pg_temp.send('10', p_patient => current_setting('t475.other')::uuid) $$, '22023',
                 'Ce soin est introuvable pour ce patient dans cet établissement.', 'soin d''un autre patient refusé');
select throws_ok($$ select pg_temp.send('99') $$, '22023',
                 'Ce soin est introuvable pour ce patient dans cet établissement.', 'soin inconnu refusé');
select throws_ok($$ select pg_temp.send('10', p_surgery => '00000000-0000-4000-9000-000000000999') $$, '22023',
                 'Les articles d''un soin se demandent pour le patient de ce soin, sans intervention ni accouchement.',
                 'pas de soin avec une intervention');
select pg_temp.login('1014');
select throws_ok($$ select pg_temp.send('10') $$, '42501', null, 'le laboratoire ne rattache pas une demande à un soin');

-- En base : le soin ne change pas.
reset role;
select throws_ok($$ update public.pharmacy_requests set care_id = '00000000-0000-4000-9000-000000000011'
                    where id = (select v from t where k = 'r1') $$, '22023',
                 'Le soin d''une demande à la pharmacie ne change pas.', 'le soin d''une demande est figé');
select throws_ok($$ insert into public.pharmacy_requests (organization_id, facility_id, request_number, service_id, requested_by, reason, care_id)
                    select organization_id, facility_id, 'DMP-T475', service_id, requested_by, 'x', care_id
                    from public.pharmacy_requests where id = (select v from t where k = 'r1') $$, '23514', null,
                 'un soin exige un patient');

select * from finish();
rollback;
