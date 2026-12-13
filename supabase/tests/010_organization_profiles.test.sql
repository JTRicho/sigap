-- Organisation, établissements, profils : structure et règles d'accès (RLS).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

-- Structure ------------------------------------------------------------------
select has_table('public', t, format('la table %s existe', t))
from unnest(array['organizations', 'facilities', 'departments', 'services', 'profiles']) as t;

select ok(
  (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname in ('organizations', 'facilities', 'departments', 'services', 'profiles')),
  'la RLS est activée sur les 5 tables'
);

-- Jeu d'essai : deux organisations, un utilisateur dans chacune -------------
insert into public.organizations (id, code, name) values
  ('10000000-0000-4000-8000-000000000001', 'ORG-A', 'Organisation A'),
  ('10000000-0000-4000-8000-000000000002', 'ORG-B', 'Organisation B');
insert into public.facilities (id, organization_id, code, name) values
  ('10000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000001', 'A1', 'Site A1'),
  ('10000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000002', 'B1', 'Site B1');
insert into public.departments (id, facility_id, code, name) values
  ('10000000-0000-4000-8000-000000000111', '10000000-0000-4000-8000-000000000011', 'D', 'Dépt A'),
  ('10000000-0000-4000-8000-000000000211', '10000000-0000-4000-8000-000000000021', 'D', 'Dépt B');
insert into auth.users (id, email) values
  ('10000000-0000-4000-8000-0000000000a1', 'a@test.local'),
  ('10000000-0000-4000-8000-0000000000b1', 'b@test.local');
insert into public.profiles (id, organization_id, username, display_name) values
  ('10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-000000000001', 'user_a', 'Utilisateur A'),
  ('10000000-0000-4000-8000-0000000000b1', '10000000-0000-4000-8000-000000000002', 'user_b', 'Utilisateur B');

-- Contrainte : département et service dans le même établissement
select throws_ok(
  $$insert into public.services (facility_id, department_id, code, name, service_type)
    values ('10000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000211', 'X', 'X', 'MEDICAL')$$,
  '23514', null, 'un service ne peut pas pointer vers le département d''un autre établissement'
);

-- Utilisateur A connecté -------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);

select results_eq('select code::text from public.organizations', array['ORG-A'], 'A ne voit que son organisation');
select results_eq('select code::text from public.facilities', array['A1'], 'A ne voit que les établissements de son organisation');
select results_eq('select name::text from public.departments', array['Dépt A'], 'A ne voit que les départements de son organisation');
select results_eq('select username::text from public.profiles', array['user_a'], 'A ne voit pas les profils de l''autre organisation');

select throws_ok(
  $$insert into public.facilities (organization_id, code, name) values ('10000000-0000-4000-8000-000000000001', 'A2', 'Site A2')$$,
  '42501', null, 'A ne peut pas créer d''établissement (pas encore de permission)'
);
select is_empty(
  $$update public.organizations set name = 'Piratée' where code = 'ORG-B' returning id$$,
  'A ne peut pas modifier une autre organisation'
);

-- Profil suspendu : plus aucun accès ------------------------------------------
reset role;
update public.profiles set status = 'SUSPENDED' where username = 'user_a';
set local role authenticated;
select is_empty('select id from public.facilities', 'un profil suspendu ne voit plus rien');

-- Visiteur anonyme ------------------------------------------------------------
reset role;
set local role anon;
select throws_ok('select id from public.organizations', '42501', null, 'un visiteur anonyme n''a pas accès aux organisations');

-- Contrôles d'intégrité ---------------------------------------------------------
reset role;
select throws_ok($$update public.organizations set timezone = 'Europe/Atlantis' where code = 'ORG-A'$$,
                 '23514', null, 'un fuseau horaire inconnu est refusé');
select throws_ok($$update public.profiles set default_facility_id = '10000000-0000-4000-8000-000000000021' where username = 'user_a'$$,
                 '23503', null, 'l''établissement par défaut doit appartenir à l''organisation du profil');

update public.profiles set status = 'ACTIVE' where username = 'user_a';
update public.organizations set status = 'SUSPENDED' where code = 'ORG-A';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select is_empty('select id from public.facilities', 'une organisation suspendue ne donne plus accès à rien');
reset role;
update public.organizations set status = 'ACTIVE' where code = 'ORG-A';

-- created_by ne peut pas être falsifié par un utilisateur connecté
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
insert into public.departments (facility_id, code, name, created_by)
values ('10000000-0000-4000-8000-000000000021', 'Z', 'Dépt Z', '10000000-0000-4000-8000-0000000000a1');
select is((select created_by from public.departments where code = 'Z'), '10000000-0000-4000-8000-0000000000b1'::uuid,
          'created_by reçoit toujours l''utilisateur connecté');
update public.departments set created_by = '10000000-0000-4000-8000-0000000000a1' where code = 'Z';
select is((select created_by from public.departments where code = 'Z'), '10000000-0000-4000-8000-0000000000b1'::uuid,
          'created_by ne peut pas être modifié après coup');

-- updated_at / updated_by -----------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
update public.organizations set name = 'Organisation B bis', updated_at = '2000-01-01' where code = 'ORG-B';
select ok((select updated_at > '2000-01-01' from public.organizations where code = 'ORG-B'), 'updated_at est renseigné automatiquement');
select is((select updated_by from public.organizations where code = 'ORG-B'),
          '10000000-0000-4000-8000-0000000000b1'::uuid, 'updated_by reçoit l''utilisateur connecté');

select * from finish();
rollback;
