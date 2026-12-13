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

-- Met à jour automatiquement updated_at (et updated_by si la table a cette colonne)
-- avant chaque UPDATE.
-- Usage : create trigger set_updated_at before update on <table>
--         for each row execute function app.set_updated_at();
create or replace function app.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if to_jsonb(new) ? 'updated_by' then
    new := jsonb_populate_record(new, jsonb_build_object('updated_by', auth.uid()));
  end if;
  return new;
end;
$$;

comment on function app.set_updated_at() is 'Trigger : renseigne updated_at (et updated_by si présent) à chaque modification.';
