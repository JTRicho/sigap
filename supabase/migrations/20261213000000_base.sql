-- =============================================================================
-- SIGAP — Migration de base
-- Extensions, schéma privé `app` et fonction commune `set_updated_at`.
-- =============================================================================

-- Extensions (installées dans le schéma `extensions`, convention Supabase).
create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;

-- Schéma privé : fonctions internes et tables techniques.
-- Il n'est pas exposé par l'API (PostgREST n'expose que `public`).
create schema if not exists app;
comment on schema app is 'SIGAP : fonctions et objets internes, non exposés par l''API.';

revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- Droits par défaut plus stricts que ceux de Supabase sur le schéma public :
-- une nouvelle table ou fonction n'est jamais ouverte au visiteur anonyme,
-- et un utilisateur connecté ne peut pas vider une table (TRUNCATE contourne la RLS et l'audit).
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
-- Le droit d'exécution donné à PUBLIC est global : on le retire sans « in schema ».
-- Chaque fonction exposée reçoit ensuite un GRANT explicite.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public
  revoke truncate, trigger, references on tables from authenticated;

-- Met à jour automatiquement updated_at (et updated_by si la table a cette colonne)
-- avant chaque UPDATE, et empêche de modifier created_by.
-- Usage : create trigger set_updated_at before update on <table>
--         for each row execute function app.set_updated_at();
create or replace function app.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  -- created_by ne change jamais après la création.
  if to_jsonb(new) ? 'created_by' then
    new := jsonb_populate_record(new, jsonb_build_object('created_by', to_jsonb(old) ->> 'created_by'));
  end if;
  if to_jsonb(new) ? 'updated_by' then
    -- Sans utilisateur connecté (migration, service), on garde le dernier auteur connu.
    new := jsonb_populate_record(new, jsonb_build_object('updated_by', coalesce(auth.uid()::text, to_jsonb(new) ->> 'updated_by')));
  end if;
  return new;
end;
$$;

comment on function app.set_updated_at() is 'Trigger : renseigne updated_at (et updated_by si présent) à chaque modification.';
