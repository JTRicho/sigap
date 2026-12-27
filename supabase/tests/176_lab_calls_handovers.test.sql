-- Laboratoire : valeurs impossibles refusées, appel pour une valeur critique, remise du compte
-- rendu (décisions de Richo du 27/12, n°67/78, 68/80, 95).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(28);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.tid(p_code text) returns uuid language sql security definer as $$
  select id from public.lab_tests where code = p_code
$$;
create function pg_temp.par(p_test text, p_code text) returns public.lab_test_parameters language sql security definer as $$
  select pa.* from public.lab_test_parameters pa join public.lab_tests t on t.id = pa.lab_test_id
  where t.code = p_test and pa.code = p_code
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.item(p_order uuid, p_test text) returns public.lab_order_items language sql security definer as $$
  select i.* from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
  where i.lab_order_id = p_order and t.code = p_test
$$;
create function pg_temp.calls(p_item uuid) returns int language sql security definer as $$
  select count(*)::int from public.lab_critical_calls where lab_order_item_id = p_item
$$;
create function pg_temp.handovers(p_order uuid) returns setof public.lab_report_handovers language sql security definer as $$
  select * from public.lab_report_handovers where lab_order_id = p_order order by handed_at
$$;
grant execute on function pg_temp.login(text), pg_temp.tid(text), pg_temp.par(text, text), pg_temp.pid(text),
  pg_temp.item(uuid, text), pg_temp.calls(uuid), pg_temp.handovers(uuid) to authenticated;

set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001014');

select o.id as ord from public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
         array[pg_temp.tid('GLY'), pg_temp.tid('VS')], 'Dr Agbo', null, '97 00 00 00', 'URGENT') o \gset
select public.collect_lab_samples(:'ord', '[{"sample_type": "BLOOD_FLUORIDE"}, {"sample_type": "BLOOD_CITRATE_ESR"}]');

-- n°67/78 : valeurs impossibles ------------------------------------------------------------
select is((pg_temp.par('GLY', 'GLY')).plausible_max, 20.0000, 'démo : glycémie impossible au-delà de 20 g/L');
select throws_ok(format($$select public.enter_lab_results(%L, jsonb_build_array(jsonb_build_object('parameter_id', %L, 'value', '95')),
                     null, %L)$$, (pg_temp.item(:'ord', 'GLY')).id, (pg_temp.par('GLY', 'GLY')).id, (pg_temp.item(:'ord', 'GLY')).updated_at),
                 '22023', '« Glycémie » : 95 g/L est impossible (attendu entre 0 et 20 g/L). Vérifiez la saisie : virgule, unité, patient.',
                 'Glycémie à 95 g/L refusée (faute de frappe)');
select lives_ok(format($$select public.enter_lab_results(%L, jsonb_build_array(jsonb_build_object('parameter_id', %L, 'value', '0,3')),
                     null, %L)$$, (pg_temp.item(:'ord', 'GLY')).id, (pg_temp.par('GLY', 'GLY')).id, (pg_temp.item(:'ord', 'GLY')).updated_at),
                'glycémie très basse mais possible : acceptée (simple signalement)');
select throws_ok($$select public.save_lab_parameter(p.id, p.lab_test_id, p.code, p.name, p.result_type, p.unit, p.decimals, null, null,
                     true, p.display_order, true, p.updated_at, null, 10, 5) from pg_temp.par('GLY', 'GLY') p$$,
                 '22023', 'Valeurs impossibles : la borne basse doit être plus petite que la borne haute.', 'bornes incohérentes refusées');

-- n°68/80 : appel pour une valeur critique ---------------------------------------------------
select throws_ok(format($$select public.record_lab_critical_call(%L, 'Dr Agbo', 'PHONE')$$, (pg_temp.item(:'ord', 'VS')).id),
                 '22023', 'Cet examen n''a pas de valeur critique.', 'pas d''appel sans valeur critique');
select is((select r.flag::text from public.lab_results r where r.lab_order_item_id = (pg_temp.item(:'ord', 'GLY')).id),
          'CRITICAL_LOW', 'glycémie 0,3 g/L : critique basse');
select throws_ok(format($$select public.record_lab_critical_call(%L, '  ', 'PHONE')$$, (pg_temp.item(:'ord', 'GLY')).id),
                 '22023', 'Indiquez la personne prévenue.', 'personne prévenue obligatoire');
select throws_ok(format($$select public.record_lab_critical_call(%L, 'Dr Agbo', 'SMS')$$, (pg_temp.item(:'ord', 'GLY')).id),
                 '22023', 'Indiquez comment la personne a été prévenue.', 'moyen inconnu refusé');
select throws_ok(format($$select public.record_lab_critical_call(%L, 'Dr Agbo', 'PHONE', now() + interval '1 hour')$$, (pg_temp.item(:'ord', 'GLY')).id),
                 '22023', 'L''heure de l''appel ne peut pas être dans le futur.', 'pas d''appel dans le futur');
select lives_ok(format($$select public.record_lab_critical_call(%L, 'Dr Agbo', 'PHONE', null, null, 'NO_ANSWER', true)$$, (pg_temp.item(:'ord', 'GLY')).id),
                'tentative sans réponse notée');
select ok((select not read_back from public.lab_critical_calls where outcome = 'NO_ANSWER'), 'pas de relecture sans réponse');
select lives_ok(format($$select public.record_lab_critical_call(%L, ' Dr Agbo ', 'PHONE', null, 'Rappelle le patient', 'REACHED', true)$$, (pg_temp.item(:'ord', 'GLY')).id),
                'appel noté');
select is(pg_temp.calls((pg_temp.item(:'ord', 'GLY')).id), 2, 'deux appels enregistrés');
select is((select critical_values -> 0 ->> 'value' from public.lab_critical_calls where outcome = 'REACHED'), '0.3',
          'la valeur transmise est gardée');
select is((select contacted_name::text from public.lab_critical_calls where outcome = 'REACHED'),
          'Dr Agbo', 'nom sans espaces, lisible avec lab.view');
select ok((select called_by = '00000000-0000-4000-8000-000000001014' and version = 1 and read_back from public.lab_critical_calls
           where outcome = 'REACHED'), 'auteur, version et relecture tracés');
select throws_ok($$update public.lab_critical_calls set contacted_name = 'X'$$, '42501', null, 'personne ne modifie une trace');

-- n°95 : remise du compte rendu ----------------------------------------------------------------
select throws_ok(format($$select public.record_lab_report_handover(%L, 'PATIENT', null, true)$$, :'ord'),
                 '22023', 'Aucun résultat validé à remettre.', 'rien à remettre avant validation');
select public.validate_lab_results(i.id, i.updated_at) from pg_temp.item(:'ord', 'GLY') i;
select throws_ok(format($$select public.record_lab_report_handover(%L, 'COMPANION', ' ', true)$$, :'ord'),
                 '22023', 'Indiquez le nom de l''accompagnant.', 'accompagnant nommé');
select throws_ok(format($$select public.record_lab_report_handover(%L, 'PATIENT', null, false)$$, :'ord'),
                 '22023', 'Pièce non vérifiée : expliquez pourquoi dans la remarque.', 'pièce non vérifiée expliquée');
select lives_ok(format($$select public.record_lab_report_handover(%L, 'COMPANION', 'Mme Dossou (épouse)', true, 'CNI 123456')$$, :'ord'),
                'remise à un accompagnant');
select is((select recipient_name::text || ' / ' || id_document from pg_temp.handovers(:'ord')), 'Mme Dossou (épouse) / CNI 123456',
          'accompagnant et pièce tracés');
select is((select jsonb_array_length(items) from pg_temp.handovers(:'ord')), 1, 'seuls les examens validés sont remis');
select ok((select handed_by = '00000000-0000-4000-8000-000000001014' from pg_temp.handovers(:'ord')), 'remis par le laborantin');

select throws_ok(format($$select public.correct_lab_results(%L, jsonb_build_array(jsonb_build_object('parameter_id', %L, 'value', '95')),
                     null, 'Erreur de saisie', %L)$$, (pg_temp.item(:'ord', 'GLY')).id, (pg_temp.par('GLY', 'GLY')).id,
                     (pg_temp.item(:'ord', 'GLY')).updated_at),
                 '22023', null, 'une correction ne passe pas une valeur impossible non plus');

select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok(format($$select public.record_lab_critical_call(%L, 'Dr Agbo', 'PHONE')$$, (pg_temp.item(:'ord', 'GLY')).id),
                 '42501', 'Seul le laboratoire note l''appel pour une valeur critique.', 'le médecin ne note pas l''appel');
select throws_ok(format($$select public.record_lab_report_handover(%L, 'PATIENT', null, true)$$, :'ord'),
                 '42501', 'Seul le laboratoire remet le compte rendu.', 'le médecin ne trace pas de remise');
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select is_empty($$select 1 from public.lab_critical_calls union all select 1 from public.lab_report_handovers$$,
                'l''accueil ne lit pas ces traces');

select * from finish();
rollback;
