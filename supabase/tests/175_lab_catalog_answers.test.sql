-- Laboratoire : tubes citrate 1:4 et 1:9, méthode, interprétation, valeur par défaut, historique
-- du catalogue et nombre de demandes en cours (réponses du 27/12, n°72, 86, 87).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(23);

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
                     p.normal_choices, true, p.display_order, true, p.updated_at, 'Peut-être') from pg_temp.par('BU', 'GLU') p$$,
                 '22023', 'La valeur proposée par défaut doit faire partie des choix.', 'défaut hors de la liste refusé');
select throws_ok($$select public.save_lab_parameter(p.id, p.lab_test_id, p.code, p.name, p.result_type, null, 0, p.choices,
                     p.normal_choices, true, p.display_order, true, p.updated_at, 'Négatif') from pg_temp.par('TDR', 'RES') p$$,
                 '22023', 'Une valeur proposée d''avance n''est permise que pour les examens d''urines (bandelette) : jamais pour un dépistage (paludisme, VIH, groupe sanguin…).',
                 'jamais de valeur d''avance sur un dépistage (TDR paludisme)');
select lives_ok($$select public.save_lab_parameter(p.id, p.lab_test_id, p.code, p.name, p.result_type, null, 0, p.choices,
                     p.normal_choices, true, p.display_order, true, p.updated_at, 'Traces') from pg_temp.par('BU', 'GLU') p$$,
                'défaut pris dans la liste, examen d''urines');
select is((pg_temp.par('BU', 'GLU')).default_choice::text, 'Traces', 'défaut enregistré');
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

-- Méthode figée à la validation ------------------------------------------------------------
create function pg_temp.vs_item() returns public.lab_order_items language sql security definer as $$
  select i.* from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id where t.code = 'VS'
  order by i.created_at desc limit 1
$$;
grant execute on function pg_temp.vs_item() to authenticated;
select o.id as vs_order from public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
         array[(pg_temp.test('VS')).id], 'Dr Agbo', null, null, 'URGENT') o \gset
select public.collect_lab_samples(:'vs_order', '[{"sample_type": "BLOOD_CITRATE_ESR"}]');
select public.enter_lab_results(i.id, jsonb_build_array(jsonb_build_object('parameter_id', (pg_temp.par('VS', 'VS1')).id, 'value', '12')),
         null, i.updated_at) from pg_temp.vs_item() i;
select public.validate_lab_results(i.id, i.updated_at) from pg_temp.vs_item() i;
select is((pg_temp.vs_item()).method::text, 'Westergren', 'méthode figée sur l''examen validé');
select public.save_lab_test(t.id, t.service_catalog_id, t.code, t.name, t.section, t.sample_type,
         t.turnaround_minutes, t.display_order, true, t.updated_at, 'Automate VS', null) from pg_temp.test('VS') t;
select is((pg_temp.vs_item()).method::text, 'Westergren', 'changer le catalogue ne change pas un résultat rendu');
select is((pg_temp.vs_item()).interpretation::text, 'Normale < 20 mm.', 'interprétation figée aussi');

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
