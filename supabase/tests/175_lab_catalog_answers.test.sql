-- Laboratoire : tubes citrate 1:4 et 1:9, méthode, interprétation, valeur par défaut, historique
-- du catalogue et nombre de demandes en cours (réponses du 27/12, n°72, 86, 87).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(19);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.test(p_code text) returns public.lab_tests language sql security definer as $$
  select * from public.lab_tests where code = p_code
$$;
create function pg_temp.par(p_test text, p_code text) returns public.lab_test_parameters language sql security definer as $$
  select pa.* from public.lab_test_parameters pa join public.lab_tests t on t.id = pa.lab_test_id
  where t.code = p_test and pa.code = p_code
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
grant execute on function pg_temp.login(text), pg_temp.test(text), pg_temp.par(text, text), pg_temp.pid(text) to authenticated;

set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001014');

-- n°72 ----------------------------------------------------------------------------------
select is((pg_temp.test('VS')).sample_type::text, 'BLOOD_CITRATE_ESR', 'VS : tube citrate 1:4');
select is((pg_temp.test('TP')).sample_type::text, 'BLOOD_CITRATE_COAG', 'TP : tube citrate 1:9');
select throws_ok($$select public.save_lab_test(t.id, t.service_catalog_id, t.code, t.name, t.section, 'BLOOD_CITRATE',
                     t.turnaround_minutes, t.display_order, true, t.updated_at) from pg_temp.test('VS') t$$,
                 '22023', null, 'l''ancien type « citrate » unique n''existe plus');

-- n°86 : méthode et interprétation --------------------------------------------------------
select lives_ok($$select public.save_lab_test(t.id, t.service_catalog_id, t.code, t.name, t.section, t.sample_type,
                     t.turnaround_minutes, t.display_order, true, t.updated_at, '  Westergren  ', 'Normale < 20 mm.')
                  from pg_temp.test('VS') t$$, 'méthode et commentaire enregistrés');
select is((pg_temp.test('VS')).method::text, 'Westergren', 'méthode sans espaces autour');
select is((pg_temp.test('VS')).interpretation::text, 'Normale < 20 mm.', 'commentaire d''interprétation');
select throws_ok($$select public.save_lab_test(t.id, t.service_catalog_id, t.code, t.name, t.section, t.sample_type,
                     t.turnaround_minutes, t.display_order, true, t.updated_at, repeat('x', 101)) from pg_temp.test('VS') t$$,
                 '22023', 'Méthode ou automate : 100 caractères au plus.', 'méthode trop longue');

-- n°86 : valeur par défaut d'une liste ------------------------------------------------------
select throws_ok($$select public.save_lab_parameter(p.id, p.lab_test_id, p.code, p.name, p.result_type, null, 0, p.choices,
                     p.normal_choices, true, p.display_order, true, p.updated_at, 'Peut-être') from pg_temp.par('TDR', 'RES') p$$,
                 '22023', 'La valeur proposée par défaut doit faire partie des choix.', 'défaut hors de la liste refusé');
select lives_ok($$select public.save_lab_parameter(p.id, p.lab_test_id, p.code, p.name, p.result_type, null, 0, p.choices,
                     p.normal_choices, true, p.display_order, true, p.updated_at, 'Négatif') from pg_temp.par('TDR', 'RES') p$$,
                'défaut pris dans la liste');
select is((pg_temp.par('TDR', 'RES')).default_choice::text, 'Négatif', 'défaut enregistré');
select lives_ok($$select public.save_lab_parameter(p.id, p.lab_test_id, p.code, p.name, p.result_type, p.unit, p.decimals, null,
                     null, true, p.display_order, true, p.updated_at, 'Négatif') from pg_temp.par('GLY', 'GLY') p$$,
                'un nombre ignore la valeur par défaut');
select is((pg_temp.par('GLY', 'GLY')).default_choice, null, 'pas de défaut pour un nombre');
select is((pg_temp.par('BU', 'PROT')).default_choice::text, 'Négatif', 'démo : bandelette « Négatif » d''avance');

-- n°87 : demandes en cours ---------------------------------------------------------------
select is(public.lab_test_open_orders((pg_temp.test('TP')).id), 0, 'aucune demande en cours');
select public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
         array[(pg_temp.test('TP')).id], 'Dr Agbo');
select is(public.lab_test_open_orders((pg_temp.test('TP')).id), 1, 'une demande en cours avec le TP');

-- n°86 : historique -------------------------------------------------------------------------
select public.set_lab_reference_ranges(p.id, '[{"age_min_days": 0, "low": 70, "high": 100}]', p.updated_at)
from pg_temp.par('TP', 'TP') p;
select ok(exists (select 1 from public.lab_catalog_history((pg_temp.test('VS')).id)
                  where table_name = 'lab_tests' and action = 'UPDATE' and 'method' = any (changed_fields)),
          'historique : modification de la méthode');
select ok(exists (select 1 from public.lab_catalog_history((pg_temp.test('TP')).id)
                  where table_name = 'lab_reference_ranges' and action = 'REPLACE' and parameter_name = 'Taux de prothrombine'
                    and jsonb_array_length(new_values) = 1),
          'historique : valeurs de référence remplacées d''un bloc, avec la nouvelle grille');

select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select * from public.lab_catalog_history((pg_temp.test('VS')).id)$$, '42501', null,
                 'le médecin ne lit pas l''historique du catalogue');
select throws_ok($$select public.lab_test_open_orders((pg_temp.test('VS')).id)$$, '42501', null,
                 'ni le nombre de demandes');

select * from finish();
rollback;
