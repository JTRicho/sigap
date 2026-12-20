-- Pharmacie : liste des personnes qui peuvent recevoir une remise (pharmacy_receivers) : réservée
-- au pharmacien, soignants et aide-soignant, jamais la pharmacie ni l'appelant ; chaque personne
-- listée est acceptée par la remise ; droits d'exécution.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(15);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user, 'role', 'authenticated')::text,
                    true)
$$;
grant execute on function pg_temp.login(text) to authenticated;

set local role authenticated;

-- Réservée au pharmacien -----------------------------------------------------------------------
select pg_temp.login('1005');
select throws_ok($$select * from public.pharmacy_receivers('00000000-0000-4000-8000-000000000101')$$, '42501',
  null, 'le médecin ne lit pas la liste');
select pg_temp.login('1009');
select throws_ok($$select * from public.pharmacy_receivers('00000000-0000-4000-8000-000000000101')$$, '42501',
  null, 'le directeur financier ne lit pas la liste');
select pg_temp.login('1015');
select throws_ok($$select * from public.pharmacy_receivers(null)$$, '42501', null, 'établissement obligatoire');
select throws_ok($$select * from public.pharmacy_receivers('00000000-0000-4000-8000-0000000009ff')$$, '42501',
  null, 'établissement inconnu refusé');

-- Contenu ---------------------------------------------------------------------------------------
create temp table r as select * from public.pharmacy_receivers('00000000-0000-4000-8000-000000000101');
select ok(exists (select 1 from r where user_id = '00000000-0000-4000-8000-000000001005'), 'le médecin est listé');
select ok(exists (select 1 from r where user_id = '00000000-0000-4000-8000-000000001003'), 'l’aide-soignant est listé');
select ok(exists (select 1 from r where user_id = '00000000-0000-4000-8000-000000001014'), 'le laborantin est listé');
select ok(exists (select 1 from r where user_id = '00000000-0000-4000-8000-000000001008'), 'la sage-femme est listée');
select ok(not exists (select 1 from r where user_id = '00000000-0000-4000-8000-000000001015'), 'pas le pharmacien lui-même');
select ok(not exists (select 1 from r where user_id in ('00000000-0000-4000-8000-000000001004',
                                                         '00000000-0000-4000-8000-000000001002',
                                                         '00000000-0000-4000-8000-000000001009')),
  'ni la caisse, ni l’accueil, ni les finances');
select is((select roles from r where user_id = '00000000-0000-4000-8000-000000001003'), 'Aide-soignant',
  'les rôles aident à reconnaître la personne');

-- Même règle que la remise ----------------------------------------------------------------------
reset role;
select is((select count(*)::int from r
           where not app.pharmacy_can_receive(user_id, '00000000-0000-4000-8000-000000000101',
                                              '00000000-0000-4000-8000-000000000001')), 0,
  'chaque personne listée passe la règle de la remise');

-- La remise accepte la personne listée et refuse les autres -----------------------------------
set local role authenticated;
select pg_temp.login('1005');
create temp table q as
select public.submit_pharmacy_request(
  p_facility_id => '00000000-0000-4000-8000-000000000101',
  p_service_id => (select id from public.services where code = 'CONS' and facility_id = '00000000-0000-4000-8000-000000000101'),
  p_reason => 'Réassort', p_lines => jsonb_build_array(jsonb_build_object(
    'product_id', (select id from public.pharmacy_products where code = 'PARA-500'), 'quantity', 4))) as r;
select pg_temp.login('1015');
select public.review_pharmacy_request((select (r).id from q), 'APPROVE', (select (r).updated_at from q),
  (select jsonb_agg(jsonb_build_object('item_id', i.id, 'quantity', 4)) from public.pharmacy_request_items i
   where i.request_id = (select (r).id from q)));
select throws_ok(format($$select public.serve_pharmacy_request(%L, %L, '00000000-0000-4000-8000-000000001004')$$,
  (select (r).id from q), (select jsonb_agg(jsonb_build_object('item_id', i.id, 'quantity', 2))
                            from public.pharmacy_request_items i where i.request_id = (select (r).id from q))),
  '22023', null, 'la remise refuse la caisse (absente de la liste)');
select lives_ok(format($$select public.serve_pharmacy_request(%L, %L, '00000000-0000-4000-8000-000000001003')$$,
  (select (r).id from q), (select jsonb_agg(jsonb_build_object('item_id', i.id, 'quantity', 2))
                            from public.pharmacy_request_items i where i.request_id = (select (r).id from q))),
  'la remise accepte l’aide-soignant listé');
reset role;

-- Droits d'exécution ----------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.pharmacy_receivers(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'app.pharmacy_can_receive(uuid, uuid, uuid)', 'execute'),
  'fermée aux anonymes ; aide interne fermée aux utilisateurs');

select * from finish();
rollback;
