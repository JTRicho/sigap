-- =============================================================================
-- SIGAP — Journal d'audit, numérotation des documents, événements métier
-- Source : dictionnaire v1.1 §18 (audit_logs), §90 et §90.1 (numbering_sequences),
-- décision du 13/12/2026 : table d'événements simple dès le départ.
-- =============================================================================

-- =============================================================================
-- 1. Journal d'audit
-- =============================================================================
create table public.audit_logs (
  id              bigint generated always as identity primary key,
  occurred_at     timestamptz not null default now(),
  user_id         uuid,
  organization_id uuid references public.organizations (id),
  facility_id     uuid references public.facilities (id),
  action          varchar(50)  not null,      -- INSERT, UPDATE, DELETE, ou action métier (CONSULTATION_SIGNED…)
  module          varchar(50),
  table_name      varchar(100),
  record_id       text,
  old_values      jsonb,
  new_values      jsonb,
  changed_fields  text[],
  ip_address      text,
  user_agent      text
);
comment on table public.audit_logs is 'Journal d''audit, en ajout seul (dictionnaire v1.1 §18).';
create index audit_logs_org_time_idx on public.audit_logs (organization_id, occurred_at desc);
create index audit_logs_record_idx on public.audit_logs (table_name, record_id);
create index audit_logs_user_idx on public.audit_logs (user_id, occurred_at desc);

-- Contexte HTTP transmis par PostgREST (adresse IP, navigateur), s'il existe.
create or replace function app.request_header(p_name text)
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(current_setting('request.headers', true), '')::jsonb ->> p_name
$$;

-- Écrit une ligne d'audit. Utilisé par le trigger générique et par les RPC métier.
create or replace function app.write_audit(
  p_action          text,
  p_module          text,
  p_table_name      text,
  p_record_id       text,
  p_old             jsonb default null,
  p_new             jsonb default null,
  p_organization_id uuid default null,
  p_facility_id     uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed text[];
begin
  if p_old is not null and p_new is not null then
    select array_agg(n.key order by n.key) into v_changed
    from jsonb_each(p_new) n
    where n.value is distinct from p_old -> n.key
      and n.key not in ('updated_at', 'updated_by');
  end if;

  insert into public.audit_logs (user_id, organization_id, facility_id, action, module, table_name,
                                 record_id, old_values, new_values, changed_fields, ip_address, user_agent)
  values (auth.uid(), p_organization_id, p_facility_id, p_action, p_module, p_table_name, p_record_id,
          p_old, p_new, v_changed,
          split_part(coalesce(app.request_header('x-forwarded-for'), app.request_header('x-real-ip')), ',', 1),
          app.request_header('user-agent'));
end;
$$;

-- Trigger générique : à poser sur chaque table à auditer.
-- Argument optionnel : le module (sinon 'core').
-- Usage : create trigger audit after insert or update or delete on <table>
--         for each row execute function app.audit_row('billing');
create or replace function app.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_facility uuid := (v_row ->> 'facility_id')::uuid;
  v_org uuid;
begin
  -- Une mise à jour sans changement réel n'est pas journalisée.
  if tg_op = 'UPDATE' and (v_old - 'updated_at' - 'updated_by') = (v_new - 'updated_at' - 'updated_by') then
    return null;
  end if;

  v_org := case
    when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
    when v_row ? 'organization_id' then (v_row ->> 'organization_id')::uuid
    when v_facility is not null then (select f.organization_id from public.facilities f where f.id = v_facility)
    when v_row ? 'user_id' then (select p.organization_id from public.profiles p where p.id = (v_row ->> 'user_id')::uuid)
  end;

  perform app.write_audit(tg_op, coalesce(tg_argv[0], 'core'), tg_table_name, v_row ->> 'id',
                          v_old, v_new, v_org, v_facility);
  return null;
end;
$$;

revoke all on function app.write_audit(text, text, text, text, jsonb, jsonb, uuid, uuid), app.audit_row(),
                       app.request_header(text) from public;
grant execute on function app.write_audit(text, text, text, text, jsonb, jsonb, uuid, uuid), app.audit_row(),
                          app.request_header(text) to authenticated, service_role;

-- Tables déjà créées à auditer (dont les changements de droits, obligatoires).
create trigger audit after insert or update or delete on public.organizations
  for each row execute function app.audit_row('admin');
create trigger audit after insert or update or delete on public.facilities
  for each row execute function app.audit_row('admin');
create trigger audit after insert or update or delete on public.departments
  for each row execute function app.audit_row('admin');
create trigger audit after insert or update or delete on public.services
  for each row execute function app.audit_row('admin');
create trigger audit after insert or update or delete on public.profiles
  for each row execute function app.audit_row('admin');
create trigger audit after insert or update or delete on public.user_roles
  for each row execute function app.audit_row('admin');

alter table public.audit_logs enable row level security;

create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('audit.view')));

-- Ajout seul : personne n'écrit, ne modifie ni ne supprime via l'API.
revoke all on public.audit_logs from anon;
revoke insert, update, delete, truncate on public.audit_logs from authenticated;

-- =============================================================================
-- 2. Numérotation des documents (§90 et §90.1)
-- Séquence par organisation (facility_id vide, ex. numéro patient unique dans
-- l'organisation) ou par établissement (ex. factures). La séquence d'établissement
-- est prioritaire sur celle de l'organisation.
-- =============================================================================
create table public.numbering_sequences (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        references public.facilities (id),
  document_type   varchar(50) not null check (document_type ~ '^[A-Z][A-Z_]*$'),
  prefix          varchar(20) not null,
  include_year    boolean     not null default true,
  padding_length  smallint    not null default 6 check (padding_length between 1 and 12),
  reset_frequency varchar(20) not null default 'YEARLY' check (reset_frequency in ('NEVER', 'YEARLY')),
  current_year    smallint,
  current_number  bigint      not null default 0 check (current_number >= 0),
  status          varchar(30) not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid
);
comment on table public.numbering_sequences is 'Séquences de numérotation des documents (dictionnaire v1.1 §90).';
create unique index numbering_sequences_unique
  on public.numbering_sequences (organization_id, coalesce(facility_id, '00000000-0000-0000-0000-000000000000'::uuid), document_type);

create trigger set_updated_at before update on public.numbering_sequences
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.numbering_sequences
  for each row execute function app.audit_row('admin');

-- Donne le numéro suivant, sans doublon même en cas d'accès simultanés
-- (verrou de ligne FOR UPDATE jusqu'à la fin de la transaction).
-- Format : PREFIXE-AAAA-000001, ou PREFIXE-000001 si include_year = false.
create or replace function app.next_document_number(p_document_type text, p_facility_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seq  public.numbering_sequences%rowtype;
  v_org  uuid;
  v_tz   text;
  v_year smallint;
begin
  select f.organization_id, o.timezone into v_org, v_tz
  from public.facilities f join public.organizations o on o.id = f.organization_id
  where f.id = p_facility_id;

  if v_org is null then
    raise exception 'Établissement inconnu : %', p_facility_id using errcode = '23503';
  end if;

  select * into v_seq
  from public.numbering_sequences s
  where s.organization_id = v_org
    and s.document_type = p_document_type
    and s.status = 'ACTIVE'
    and (s.facility_id = p_facility_id or s.facility_id is null)
  order by s.facility_id nulls last
  limit 1
  for update;

  if not found then
    raise exception 'Aucune séquence de numérotation active pour % (établissement %)', p_document_type, p_facility_id
      using errcode = 'P0002';
  end if;

  v_year := extract(year from now() at time zone v_tz)::smallint;

  if v_seq.reset_frequency = 'YEARLY' and v_seq.current_year is distinct from v_year then
    v_seq.current_number := 0;
  end if;
  v_seq.current_number := v_seq.current_number + 1;

  update public.numbering_sequences
     set current_number = v_seq.current_number,
         current_year = v_year
   where id = v_seq.id;

  return v_seq.prefix
         || case when v_seq.include_year then '-' || v_year::text else '' end
         || '-' || lpad(v_seq.current_number::text, v_seq.padding_length, '0');
end;
$$;

-- Trigger générique BEFORE INSERT : remplit la colonne de numéro si elle est vide.
-- Arguments : type de document, nom de la colonne.
-- Usage : create trigger assign_number before insert on public.patients
--         for each row execute function app.assign_document_number('PATIENT', 'patient_number');
create or replace function app.assign_document_number()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_column text := tg_argv[1];
begin
  if to_jsonb(new) ->> v_column is null then
    new := jsonb_populate_record(new, jsonb_build_object(
      v_column, app.next_document_number(tg_argv[0], (to_jsonb(new) ->> 'facility_id')::uuid)));
  end if;
  return new;
end;
$$;

revoke all on function app.next_document_number(text, uuid), app.assign_document_number() from public;
grant execute on function app.next_document_number(text, uuid), app.assign_document_number() to authenticated, service_role;

alter table public.numbering_sequences enable row level security;

create policy numbering_sequences_select on public.numbering_sequences
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('admin.manage_settings')));
create policy numbering_sequences_insert on public.numbering_sequences
  for insert to authenticated
  with check (organization_id = (select app.current_organization_id())
              and (select app.has_permission('admin.manage_settings')));
create policy numbering_sequences_update on public.numbering_sequences
  for update to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('admin.manage_settings')))
  with check (organization_id = (select app.current_organization_id()));

revoke all on public.numbering_sequences from anon;
revoke delete on public.numbering_sequences from authenticated;

-- =============================================================================
-- 3. Événements métier (table simple ; l'outbox viendra plus tard)
-- Écrits par les RPC métier via app.emit_event, jamais directement.
-- =============================================================================
create table public.domain_events (
  id              bigint generated always as identity primary key,
  occurred_at     timestamptz not null default now(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        references public.facilities (id),
  event_type      varchar(100) not null check (event_type ~ '^[a-z][a-z_]*\.[a-z][a-z_]*$'),
  entity_type     varchar(50)  not null,
  entity_id       uuid,
  actor_id        uuid,
  payload         jsonb        not null default '{}'::jsonb
);
comment on table public.domain_events is 'Événements métier (ex. invoice.validated), en ajout seul.';
create index domain_events_org_time_idx on public.domain_events (organization_id, occurred_at desc);
create index domain_events_entity_idx on public.domain_events (entity_type, entity_id);
create index domain_events_type_idx on public.domain_events (event_type, occurred_at desc);

create or replace function app.emit_event(
  p_event_type  text,
  p_entity_type text,
  p_entity_id   uuid,
  p_facility_id uuid,
  p_payload     jsonb default '{}'::jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id  bigint;
begin
  select f.organization_id into v_org from public.facilities f where f.id = p_facility_id;
  if v_org is null then
    raise exception 'Établissement inconnu : %', p_facility_id using errcode = '23503';
  end if;

  insert into public.domain_events (organization_id, facility_id, event_type, entity_type, entity_id, actor_id, payload)
  values (v_org, p_facility_id, p_event_type, p_entity_type, p_entity_id, auth.uid(), coalesce(p_payload, '{}'::jsonb))
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function app.emit_event(text, text, uuid, uuid, jsonb) from public;
grant execute on function app.emit_event(text, text, uuid, uuid, jsonb) to authenticated, service_role;

alter table public.domain_events enable row level security;

-- Lecture : établissements accessibles à l'utilisateur. Les règles fines par type
-- d'événement viendront avec les modules (files d'attente en temps réel, etc.).
create policy domain_events_select on public.domain_events
  for select to authenticated
  using (facility_id in (select app.current_facility_ids())
         or (facility_id is null and organization_id = (select app.current_organization_id())
             and (select app.has_permission('audit.view'))));

revoke all on public.domain_events from anon;
revoke insert, update, delete, truncate on public.domain_events from authenticated;
