-- Laboratoire : patient venu seulement pour des examens, avec l'ordonnance d'un médecin extérieur.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.tid(p_code text) returns uuid language sql security definer as $$
  select id from public.lab_tests where code = p_code
$$;
create function pg_temp.items(p_order uuid) returns int language sql security definer as $$
  select count(*)::int from public.lab_order_items where lab_order_id = p_order
$$;
create function pg_temp.ext() returns public.lab_orders language sql security definer as $$
  select * from public.lab_orders where external_prescriber is not null order by order_number desc limit 1
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.tid(text), pg_temp.ext(), pg_temp.items(uuid) to authenticated;

set local role authenticated;

-- Droits --------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                     array[pg_temp.tid('GE')], 'Dr Extérieur')$$, '42501', null,
                 'le médecin de la clinique ne saisit pas d''ordonnance extérieure');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                     array[pg_temp.tid('GE')], 'Dr Extérieur')$$, '42501', null, 'la caisse non plus');

-- Saisie par l'accueil ---------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok($$select public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                     array[pg_temp.tid('GE')], '  ')$$, '22023', 'Indiquez le nom du médecin qui a rédigé l''ordonnance.',
                 'nom du prescripteur obligatoire');
select throws_ok($$select public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                     '{}', 'Dr Extérieur')$$, '22023', 'Choisissez au moins un examen.', 'au moins un examen');
select lives_ok($$select public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                     array[pg_temp.tid('GE'), pg_temp.tid('GLY')], ' Dr Agbo ', 'Cabinet Les Palmiers', '97 00 00 00', 'ROUTINE',
                     'Bilan de contrôle', 'a0000000-0000-4000-8000-0000000000e1')$$, 'l''accueil enregistre l''ordonnance');
select is((pg_temp.ext()).external_prescriber::text, 'Dr Agbo', 'nom du prescripteur extérieur, espaces retirés');
select is((pg_temp.ext()).external_origin::text, 'Cabinet Les Palmiers', 'établissement d''origine');
select ok((pg_temp.ext()).prescriber_id is null and (pg_temp.ext()).encounter_id is null,
          'aucun prescripteur de la clinique, aucune venue');
select ok((pg_temp.ext()).created_by = '00000000-0000-4000-8000-000000001002', 'saisie tracée au nom de l''accueil');
select is(pg_temp.items((pg_temp.ext()).id), 2, 'deux examens');
select is((pg_temp.ext()).external_contact::text, '97 00 00 00', 'téléphone du prescripteur extérieur');
select throws_ok($$select public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                     array[pg_temp.tid('CRP')], 'Dr Agbo', null, null, 'URGENT')$$, '42501',
                 'Seul le laboratoire marque une ordonnance extérieure « urgente ».', 'l''accueil ne marque pas « urgente »');
select is((select (public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                     array[pg_temp.tid('GE'), pg_temp.tid('GLY')], 'Dr Agbo', null, null, 'ROUTINE', null,
                     'a0000000-0000-4000-8000-0000000000e1')).id), (pg_temp.ext()).id, 'double clic : même demande');
select is_empty($$select 1 from public.lab_orders$$, 'l''accueil ne lit pas les demandes ni les résultats');
select is((select count(*)::int from public.lab_pending_tests(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                              array[pg_temp.tid('GE'), pg_temp.tid('CRP')])),
          1, 'parmi les examens cochés, l''accueil voit seulement ceux déjà demandés');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select * from public.lab_pending_tests(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101', '{}')$$,
                 '42501', null, 'la caisse ne les voit pas');
select pg_temp.login('00000000-0000-4000-8000-000000001002');

-- Caisse -------------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((select b.prescriber_name from public.lab_orders_to_bill('00000000-0000-4000-8000-000000000101') b
           where b.lab_order_id = (pg_temp.ext()).id), 'Dr Agbo (extérieur)', 'à encaisser, prescripteur extérieur affiché');

-- Laboratoire --------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001014');
select is((select w.prescriber_name from public.lab_worklist('00000000-0000-4000-8000-000000000101') w
           where w.lab_order_id = (pg_temp.ext()).id), 'Dr Agbo (extérieur)', 'dans la liste de travail du laboratoire');
select ok((select not w.can_collect from public.lab_worklist('00000000-0000-4000-8000-000000000101') w
           where w.lab_order_id = (pg_temp.ext()).id), 'non payée : pas encore de prélèvement');
select lives_ok($$select public.request_external_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                     array[pg_temp.tid('CRP')], 'Dr Houénou', null, null, 'URGENT')$$, 'le laborantin peut la saisir, et la marquer urgente');
select is((select w.can_collect from public.lab_worklist('00000000-0000-4000-8000-000000000101') w
           where w.lab_order_id = (pg_temp.ext()).id), true, 'urgente : prélevable avant paiement');

-- « Vu » réservé aux prescripteurs de la clinique -------------------------------------------
reset role;
update public.lab_orders set status = 'PARTIAL' where id = (pg_temp.ext()).id;
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.mark_lab_results_seen((pg_temp.ext()).id, '[]')$$, '22023',
                 'Demande d''un prescripteur extérieur : les résultats sont remis au patient.',
                 'pas de « vu » sur une ordonnance extérieure');
select throws_ok($$select public.request_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                     array[pg_temp.tid('GE')], p_request_id => 'a0000000-0000-4000-8000-0000000000e1')$$, '22023',
                 'Cette demande a déjà servi pour d''autres examens.', 'un médecin ne récupère pas une ordonnance extérieure');

-- Base : cohérence ---------------------------------------------------------------------------
reset role;
select throws_ok($$update public.lab_orders set prescriber_id = '00000000-0000-4000-8000-000000001005'
                   where id = (pg_temp.ext()).id$$, '23514', null, 'jamais deux prescripteurs');
select throws_ok($$update public.lab_orders set external_prescriber = null where id = (pg_temp.ext()).id$$, '23514', null,
                 'toujours un prescripteur');

select * from finish();
rollback;
