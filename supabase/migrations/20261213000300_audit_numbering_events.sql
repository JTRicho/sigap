-- =============================================================================
-- SIGAP — Journal d'audit, numérotation des documents, événements métier
-- Source : dictionnaire v1.1 §18 (audit_logs), §90 et §90.1 (numbering_sequences),
-- décision du 13/12/2026 : table d'événements simple dès le départ.
-- =============================================================================

-- =============================================================================
-- 1. Journal d'audit
-- =============================================================================
-- organization_id et facility_id sont de simples uuid, sans clé étrangère :
-- un journal en ajout seul ne doit pas empêcher la vie des tables qu'il décrit.
create table public.audit_logs (
  id              bigint generated always as identity primary key,
  occurred_at     timestamptz not null default now(),
  user_id         uuid,
  organization_id uuid,
  facility_id     uuid,
  action          varchar(50)  not null,      -- INSERT, UPDATE, DELETE, ou action métier (CONSULTATION_SIGNED…)
  module          varchar(50),
  table_name      varchar(100),
  record_id       text,
  old_values      jsonb,
  new_values      jsonb,
  changed_fields  text[],
  ip_address      text,                       -- indicatif : transmis par le client, non garanti
  user_agent      text
);
comment on table public.audit_logs is 'Journal d''audit, en ajout seul (dictionnaire v1.1 §18).';
comment on column public.audit_logs.ip_address is 'Adresse IP indicative (en-têtes HTTP), ne constitue pas une preuve.';
create index audit_logs_org_time_idx on public.audit_logs (organization_id, occurred_at desc);
create index audit_logs_record_idx on public.audit_logs (table_name, record_id);
create index audit_logs_user_idx on public.audit_logs (user_id, occurred_at desc);

-- En-tête HTTP transmis par PostgREST, ou NULL. Ne lève jamais d'erreur :
-- un contexte malformé ne doit pas bloquer une écriture métier.
create or replace function app.request_header(p_name text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_headers jsonb;
begin
  v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  if jsonb_typeof(v_headers) = 'object' then
    return v_headers ->> p_name;
  end if;
  return null;
exception when others then
  return null;
end;
$$;

-- Écrit une ligne d'audit. Réservé au trigger générique et aux RPC métier
-- (SECURITY DEFINER) : un utilisateur ne peut pas l'appeler directement.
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
          coalesce(app.request_header('x-real-ip'),
                   trim(split_part(app.request_header('x-forwarded-for'), ',', 1))),
          app.request_header('user-agent'));
end;
$$;

-- Lit un uuid dans une ligne jsonb sans jamais lever d'erreur.
create or replace function app.jsonb_uuid(p_row jsonb, p_key text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return (p_row ->> p_key)::uuid;
exception when others then
  return null;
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
  v_facility uuid := app.jsonb_uuid(v_row, 'facility_id');
  v_org uuid;
begin
  -- Une mise à jour sans changement réel n'est pas journalisée.
  if tg_op = 'UPDATE' and (v_old - 'updated_at' - 'updated_by') = (v_new - 'updated_at' - 'updated_by') then
    return null;
  end if;

  v_org := coalesce(
    case when tg_table_name = 'organizations' then app.jsonb_uuid(v_row, 'id') end,
    app.jsonb_uuid(v_row, 'organization_id'),
    (select f.organization_id from public.facilities f where f.id = v_facility),
    (select p.organization_id from public.profiles p where p.id = app.jsonb_uuid(v_row, 'user_id'))
  );

  perform app.write_audit(tg_op, coalesce(tg_argv[0], 'core'), tg_table_name, v_row ->> 'id',
                          v_old, v_new, v_org, v_facility);
  return null;
end;
$$;

-- Ni write_audit ni audit_row ne sont appelables par un utilisateur :
-- le trigger s'exécute avec les droits de son propriétaire.
revoke all on function app.write_audit(text, text, text, text, jsonb, jsonb, uuid, uuid), app.audit_row()
  from public, authenticated;
revoke all on function app.request_header(text), app.jsonb_uuid(jsonb, text) from public;
grant execute on function app.request_header(text), app.jsonb_uuid(jsonb, text) to authenticated, service_role;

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

-- Lecture : audit.view, à la bonne portée (organisation entière pour les lignes
-- sans établissement, sinon l'établissement concerné).
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('audit.view', facility_id));

-- Ajout seul : personne n'écrit, ne modifie ni ne supprime via l'API.
revoke all on public.audit_logs from anon;
revoke insert, update, delete, truncate on public.audit_logs from authenticated;

-- =============================================================================
-- 2. Numérotation des documents (§90 et §90.1)
-- Séquence par organisation (facility_id vide, ex. numéro patient unique dans
-- l'organisation) ou par établissement (ex. factures). Si un établissement a sa
-- propre séquence pour un type de document, c'est toujours elle qui sert.
-- =============================================================================
create table public.numbering_sequences (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid,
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
  updated_by      uuid,
  -- L'établissement appartient à l'organisation de la séquence.
  constraint numbering_sequences_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  -- Une remise à zéro annuelle sans l'année dans le numéro créerait des doublons.
  constraint numbering_sequences_yearly_needs_year
    check (include_year or reset_frequency = 'NEVER')
);
comment on table public.numbering_sequences is 'Séquences de numérotation des documents (dictionnaire v1.1 §90).';
create unique index numbering_sequences_unique
  on public.numbering_sequences (organization_id, coalesce(facility_id, '00000000-0000-0000-0000-000000000000'::uuid), document_type);

create trigger set_created_by before insert on public.numbering_sequences
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.numbering_sequences
  for each row execute function app.set_updated_at();
-- On n'audite pas l'avancée du compteur (une ligne par document serait du bruit),
-- seulement les changements de paramétrage.
create trigger audit after insert or delete on public.numbering_sequences
  for each row execute function app.audit_row('admin');
create trigger audit_settings after update on public.numbering_sequences
  for each row
  when ((to_jsonb(old) - array['current_number', 'current_year', 'updated_at', 'updated_by'])
        is distinct from (to_jsonb(new) - array['current_number', 'current_year', 'updated_at', 'updated_by']))
  execute function app.audit_row('admin');

-- Donne le numéro suivant, sans doublon même en cas d'accès simultanés
-- (verrou de ligne FOR UPDATE jusqu'à la fin de la transaction).
-- Format : PREFIXE-AAAA-000001, ou PREFIXE-000001 si include_year = false.
-- p_facility_id vide : document rattaché à l'organisation seule (p_organization_id requis).
create or replace function app.next_document_number(
  p_document_type   text,
  p_facility_id     uuid,
  p_organization_id uuid default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seq    public.numbering_sequences%rowtype;
  v_org    uuid;
  v_tz     text;
  v_year   smallint;
  v_number text;
begin
  if p_facility_id is not null then
    select f.organization_id into v_org from public.facilities f where f.id = p_facility_id;
    if v_org is null then
      raise exception 'Établissement inconnu : %', p_facility_id using errcode = '23503';
    end if;
  else
    v_org := p_organization_id;
    if v_org is null then
      raise exception 'Établissement ou organisation requis pour numéroter un document %', p_document_type
        using errcode = '22004';
    end if;
  end if;

  -- Un utilisateur connecté ne numérote que pour son organisation et ses établissements.
  if auth.uid() is not null and (
       v_org is distinct from app.current_organization_id()
       or (p_facility_id is not null and p_facility_id not in (select app.current_facility_ids()))
     ) then
    raise exception 'Numérotation non autorisée pour cet établissement' using errcode = '42501';
  end if;

  select o.timezone into v_tz from public.organizations o where o.id = v_org;

  -- Séquence propre à l'établissement si elle existe (même inactive), sinon celle de l'organisation.
  select * into v_seq
  from public.numbering_sequences s
  where s.organization_id = v_org
    and s.document_type = p_document_type
    and (s.facility_id = p_facility_id or s.facility_id is null)
  order by s.facility_id nulls last
  limit 1
  for update;

  if not found then
    raise exception 'Aucune séquence de numérotation pour % (établissement %)', p_document_type, p_facility_id
      using errcode = 'P0002';
  end if;
  if v_seq.status <> 'ACTIVE' then
    raise exception 'La séquence de numérotation % (%) est inactive', p_document_type, v_seq.prefix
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

  -- lpad tronque un texte trop long : on ne complète que si nécessaire.
  v_number := v_seq.current_number::text;
  if length(v_number) < v_seq.padding_length then
    v_number := lpad(v_number, v_seq.padding_length, '0');
  end if;

  return v_seq.prefix
         || case when v_seq.include_year then '-' || v_year::text else '' end
         || '-' || v_number;
end;
$$;

-- Trigger générique BEFORE INSERT : remplit la colonne de numéro si elle est vide.
-- Arguments : type de document, nom de la colonne.
-- La table doit avoir facility_id ou organization_id.
-- Usage : create trigger assign_number before insert on public.patients
--         for each row execute function app.assign_document_number('PATIENT', 'patient_number');
create or replace function app.assign_document_number()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row    jsonb := to_jsonb(new);
  v_column text := tg_argv[1];
begin
  if tg_nargs < 2 or not (v_row ? v_column) then
    raise exception 'assign_document_number : colonne « % » absente de la table %', v_column, tg_table_name
      using errcode = '42703';
  end if;

  if v_row ->> v_column is null then
    new := jsonb_populate_record(new, jsonb_build_object(
      v_column, app.next_document_number(tg_argv[0], app.jsonb_uuid(v_row, 'facility_id'),
                                         app.jsonb_uuid(v_row, 'organization_id'))));
  end if;
  return new;
end;
$$;

revoke all on function app.next_document_number(text, uuid, uuid), app.assign_document_number() from public;
grant execute on function app.next_document_number(text, uuid, uuid), app.assign_document_number() to authenticated, service_role;

alter table public.numbering_sequences enable row level security;

create policy numbering_sequences_select on public.numbering_sequences
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('admin.manage_settings', facility_id));
create policy numbering_sequences_insert on public.numbering_sequences
  for insert to authenticated
  with check (organization_id = (select app.current_organization_id())
              and app.has_scoped_permission('admin.manage_settings', facility_id));
create policy numbering_sequences_update on public.numbering_sequences
  for update to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('admin.manage_settings', facility_id))
  with check (organization_id = (select app.current_organization_id())
              and app.has_scoped_permission('admin.manage_settings', facility_id));

revoke all on public.numbering_sequences from anon;
revoke delete on public.numbering_sequences from authenticated;
-- Le compteur n'avance que par app.next_document_number : via l'API, on ne modifie
-- que le paramétrage (une remise à zéro manuelle créerait des numéros en double).
revoke update on public.numbering_sequences from authenticated;
grant update (prefix, include_year, padding_length, reset_frequency, status)
  on public.numbering_sequences to authenticated;

-- =============================================================================
-- 3. Événements métier (table simple ; l'outbox viendra plus tard)
-- Écrits uniquement par les RPC métier via app.emit_event.
-- Règle : le payload ne contient ni données cliniques ni données nominatives,
-- seulement des identifiants et des statuts (il est lu largement, pour le temps réel).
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
comment on table public.domain_events is 'Événements métier (ex. invoice.validated), en ajout seul. Payload sans données cliniques ni nominatives.';
create index domain_events_org_time_idx on public.domain_events (organization_id, occurred_at desc);
create index domain_events_entity_idx on public.domain_events (entity_type, entity_id);
create index domain_events_type_idx on public.domain_events (event_type, occurred_at desc);

-- p_facility_id vide : événement d'organisation (p_organization_id requis).
create or replace function app.emit_event(
  p_event_type      text,
  p_entity_type     text,
  p_entity_id       uuid,
  p_facility_id     uuid,
  p_payload         jsonb default '{}'::jsonb,
  p_organization_id uuid default null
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
  if p_facility_id is not null then
    select f.organization_id into v_org from public.facilities f where f.id = p_facility_id;
    if v_org is null then
      raise exception 'Établissement inconnu : %', p_facility_id using errcode = '23503';
    end if;
  else
    v_org := p_organization_id;
    if v_org is null then
      raise exception 'Établissement ou organisation requis pour l''événement %', p_event_type using errcode = '22004';
    end if;
  end if;

  if auth.uid() is not null and (
       v_org is distinct from app.current_organization_id()
       or (p_facility_id is not null and p_facility_id not in (select app.current_facility_ids()))
     ) then
    raise exception 'Événement non autorisé pour cet établissement' using errcode = '42501';
  end if;

  insert into public.domain_events (organization_id, facility_id, event_type, entity_type, entity_id, actor_id, payload)
  values (v_org, p_facility_id, p_event_type, p_entity_type, p_entity_id, auth.uid(), coalesce(p_payload, '{}'::jsonb))
  returning id into v_id;

  return v_id;
end;
$$;

-- Réservée aux RPC métier (SECURITY DEFINER) : pas appelable directement par un utilisateur.
revoke all on function app.emit_event(text, text, uuid, uuid, jsonb, uuid) from public, authenticated;

alter table public.domain_events enable row level security;

-- Lecture : établissements accessibles à l'utilisateur. Les règles fines par type
-- d'événement viendront avec les modules (files d'attente en temps réel, etc.).
create policy domain_events_select on public.domain_events
  for select to authenticated
  using (facility_id in (select app.current_facility_ids())
         or (facility_id is null and organization_id = (select app.current_organization_id())
             and (select app.has_org_permission('audit.view'))));

revoke all on public.domain_events from anon;
revoke insert, update, delete, truncate on public.domain_events from authenticated;
