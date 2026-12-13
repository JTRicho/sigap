-- Garde-fous globaux : valables pour toutes les tables présentes et futures du schéma public.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(5);

select is_empty(
  $$select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity$$,
  'toutes les tables du schéma public ont la RLS activée'
);

select is_empty(
  $$select table_name from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'$$,
  'le visiteur anonyme n''a aucun droit sur les tables'
);

select is_empty(
  $$select table_name || ':' || privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated'
      and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')$$,
  'un utilisateur connecté ne peut ni vider une table ni y poser de trigger'
);

select is_empty(
  $$select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')$$,
  'le visiteur anonyme ne peut appeler aucune fonction du schéma public'
);

create function public.zz_new_function() returns int language sql as 'select 1';
select ok(not has_function_privilege('anon', 'public.zz_new_function()', 'execute'),
          'une nouvelle fonction n''est pas appelable par le visiteur anonyme');

select * from finish();
rollback;
