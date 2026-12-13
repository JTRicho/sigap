-- Tests de la migration de base (pgTAP). Lancer : npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(4);

select has_schema('app', 'le schéma privé app existe');
select has_function('app', 'set_updated_at', 'la fonction app.set_updated_at existe');
select has_extension('extensions', 'pgcrypto', 'pgcrypto est installée');
select has_extension('extensions', 'citext', 'citext est installée');

select * from finish();
rollback;
