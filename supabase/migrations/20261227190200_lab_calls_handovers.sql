-- =============================================================================
-- Laboratoire : traces demandées par Richo le 27/12.
--  n°68/80 : appel au prescripteur pour une valeur critique (qui a prévenu qui, quand, comment).
--  n°95    : remise du compte rendu (quand, par qui, à qui : patient ou accompagnant, pièce vérifiée).
-- =============================================================================

create table public.lab_critical_calls (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid          not null references public.organizations (id),
  facility_id       uuid          not null,
  lab_order_item_id uuid          not null,
  -- Version des résultats concernée (une correction appelle un nouvel appel).
  version           smallint      not null,
  called_at         timestamptz   not null,
  called_by         uuid          not null references public.profiles (id),
  contacted_name    varchar(150)  not null check (btrim(contacted_name) <> ''),
  contact_method    varchar(10)   not null check (contact_method in ('PHONE', 'IN_PERSON', 'OTHER')),
  -- REACHED : la personne a reçu la valeur ; NO_ANSWER : tentative sans réponse (à refaire).
  outcome           varchar(10)   not null check (outcome in ('REACHED', 'NO_ANSWER')),
  -- La personne a répété la valeur (relecture) ; toujours faux pour une tentative sans réponse.
  read_back         boolean       not null,
  -- Valeurs critiques transmises : [{"parameter_id", "name", "value", "unit"}] au moment de l'appel.
  critical_values   jsonb         not null,
  note              varchar(300),
  created_at        timestamptz   not null default now(),
  created_by        uuid          default auth.uid(),
  constraint lab_critical_calls_item
    foreign key (lab_order_item_id, facility_id, organization_id)
    references public.lab_order_items (id, facility_id, organization_id)
);
comment on table public.lab_critical_calls is 'Appels au prescripteur (ou au patient) pour une valeur critique.';
create index lab_critical_calls_item_idx on public.lab_critical_calls (lab_order_item_id, version);

create table public.lab_report_handovers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  lab_order_id    uuid          not null,
  handed_at       timestamptz   not null default now(),
  handed_by       uuid          not null references public.profiles (id),
  recipient_kind  varchar(10)   not null check (recipient_kind in ('PATIENT', 'COMPANION')),
  recipient_name  varchar(150)  check (btrim(recipient_name) <> ''),
  id_checked      boolean       not null,
  id_document     varchar(80)   check (btrim(id_document) <> ''),
  note            varchar(300)  check (btrim(note) <> ''),
  -- Examens remis : [{"id", "version"}] des examens validés à ce moment.
  items           jsonb         not null,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  constraint lab_report_handovers_order
    foreign key (lab_order_id, facility_id, organization_id)
    references public.lab_orders (id, facility_id, organization_id),
  constraint lab_report_handovers_companion_named check (recipient_kind = 'PATIENT' or recipient_name is not null),
  constraint lab_report_handovers_unchecked_explained check (id_checked or note is not null)
);
comment on table public.lab_report_handovers is 'Remises du compte rendu d''examens (surtout ordonnances extérieures).';
create index lab_report_handovers_order_idx on public.lab_report_handovers (lab_order_id);

-- Une trace ne se modifie ni ne s'efface.
create or replace function app.guard_lab_trace()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Une trace du laboratoire ne se modifie pas et ne s''efface pas.' using errcode = '22023';
end;
$$;
revoke all on function app.guard_lab_trace() from public;

do $$
declare
  t text;
begin
  foreach t in array array['lab_critical_calls', 'lab_report_handovers'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''lab'')', t);
    execute format('create trigger guard_lab before update or delete on public.%I
                      for each row execute function app.guard_lab_trace()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_lab_trace()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end;
$$;

create policy lab_critical_calls_select on public.lab_critical_calls
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('lab.view', facility_id));
create policy lab_report_handovers_select on public.lab_report_handovers
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('lab.view', facility_id));

-- -----------------------------------------------------------------------------
-- record_lab_critical_call : le laborantin note l'appel pour une valeur critique de la version
-- en cours (saisie ou validée). Heure vide = maintenant ; jamais dans le futur ni avant la saisie.
-- -----------------------------------------------------------------------------
create or replace function public.record_lab_critical_call(
  p_item_id        uuid,
  p_contacted_name text,
  p_contact_method text,
  p_called_at      timestamptz default null,
  p_note           text default null,
  p_outcome        text default 'REACHED',
  p_read_back      boolean default false
)
returns public.lab_critical_calls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.lab_order_items;
  v_row  public.lab_critical_calls;
  v_name text := app.optional_text(p_contacted_name, 150, 'Personne prévenue');
  v_note text := app.optional_text(p_note, 300, 'Remarque');
  v_at   timestamptz := coalesce(p_called_at, now());
  v_vals jsonb;
  v_from timestamptz;
begin
  select i.* into v_item from public.lab_order_items i
  where i.id = p_item_id and i.organization_id = app.current_organization_id()
    and app.has_permission('lab.view', i.facility_id)
  for update;
  if not found then
    raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('lab.enter_result', v_item.facility_id) then
    raise exception 'Seul le laboratoire note l''appel pour une valeur critique.' using errcode = '42501';
  end if;
  select jsonb_agg(jsonb_build_object('parameter_id', r.parameter_id, 'name', pa.name,
                                      'value', coalesce(trim_scale(r.value_numeric)::text, r.value_text), 'unit', r.unit)
                   order by pa.display_order, pa.name)
    into v_vals
  from public.lab_results r join public.lab_test_parameters pa on pa.id = r.parameter_id
  where r.lab_order_item_id = v_item.id and r.version = v_item.version and r.flag in ('CRITICAL_LOW', 'CRITICAL_HIGH');
  if v_item.status not in ('ENTERED', 'VALIDATED') or v_vals is null then
    raise exception 'Cet examen n''a pas de valeur critique.' using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'Indiquez la personne prévenue.' using errcode = '22023';
  end if;
  if p_contact_method is null or p_contact_method not in ('PHONE', 'IN_PERSON', 'OTHER') then
    raise exception 'Indiquez comment la personne a été prévenue.' using errcode = '22023';
  end if;
  if v_at > now() + interval '2 minutes' then
    raise exception 'L''heure de l''appel ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('REACHED', 'NO_ANSWER') then
    raise exception 'Indiquez si la personne a été jointe.' using errcode = '22023';
  end if;
  -- Le laboratoire appelle souvent dès que l'automate rend la valeur, avant de la saisir.
  select coalesce(s.collected_at, v_item.created_at) into v_from
  from (select 1) x left join public.lab_samples s on s.id = v_item.sample_id;
  if v_at < v_from - interval '2 minutes' then
    raise exception 'L''heure de l''appel est avant le prélèvement.' using errcode = '22023';
  end if;
  insert into public.lab_critical_calls (organization_id, facility_id, lab_order_item_id, version, called_at, called_by,
                                         contacted_name, contact_method, outcome, read_back, critical_values, note)
  values (v_item.organization_id, v_item.facility_id, v_item.id, v_item.version, v_at, auth.uid(), v_name,
          p_contact_method, p_outcome, p_outcome = 'REACHED' and coalesce(p_read_back, false), v_vals, v_note)
  returning * into v_row;
  perform app.emit_event('lab.critical_called', 'lab_order_item', v_item.id, v_item.facility_id,
                         jsonb_build_object('order_id', v_item.lab_order_id, 'version', v_item.version));
  return v_row;
end;
$$;
comment on function public.record_lab_critical_call is
  'Note l''appel au prescripteur pour une valeur critique (lab.enter_result).';
revoke all on function public.record_lab_critical_call(uuid, text, text, timestamptz, text, text, boolean) from public, anon;
grant execute on function public.record_lab_critical_call(uuid, text, text, timestamptz, text, text, boolean) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- record_lab_report_handover : remise du compte rendu (au moins un examen validé). Un
-- accompagnant est nommé ; une pièce non vérifiée est expliquée.
-- -----------------------------------------------------------------------------
create or replace function public.record_lab_report_handover(
  p_order_id       uuid,
  p_recipient_kind text,
  p_recipient_name text,
  p_id_checked     boolean,
  p_id_document    text default null,
  p_note           text default null
)
returns public.lab_report_handovers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.lab_orders;
  v_row   public.lab_report_handovers;
  v_name  text := app.optional_text(p_recipient_name, 150, 'Nom de la personne');
  v_doc   text := app.optional_text(p_id_document, 80, 'Pièce d''identité');
  v_note  text := app.optional_text(p_note, 300, 'Remarque');
  v_items jsonb;
begin
  select o.* into v_order from public.lab_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id()
    and app.has_permission('lab.view', o.facility_id)
  for share;
  if not found then
    raise exception 'Cette demande est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('lab.collect', v_order.facility_id) then
    raise exception 'Seul le laboratoire remet le compte rendu.' using errcode = '42501';
  end if;
  if v_order.status = 'CANCELLED' then
    raise exception 'Cette demande est annulée.' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('id', i.id, 'version', i.version) order by i.id) into v_items
  from public.lab_order_items i where i.lab_order_id = v_order.id and i.status = 'VALIDATED';
  if v_items is null then
    raise exception 'Aucun résultat validé à remettre.' using errcode = '22023';
  end if;
  if p_recipient_kind is null or p_recipient_kind not in ('PATIENT', 'COMPANION') then
    raise exception 'Indiquez à qui le compte rendu est remis.' using errcode = '22023';
  end if;
  if p_recipient_kind = 'COMPANION' and v_name is null then
    raise exception 'Indiquez le nom de l''accompagnant.' using errcode = '22023';
  end if;
  if p_id_checked is null then
    raise exception 'Indiquez si la pièce d''identité a été vérifiée.' using errcode = '22023';
  end if;
  if not p_id_checked and v_note is null then
    raise exception 'Pièce non vérifiée : expliquez pourquoi dans la remarque.' using errcode = '22023';
  end if;
  insert into public.lab_report_handovers (organization_id, facility_id, lab_order_id, handed_by, recipient_kind,
                                           recipient_name, id_checked, id_document, note, items)
  values (v_order.organization_id, v_order.facility_id, v_order.id, auth.uid(), p_recipient_kind,
          case when p_recipient_kind = 'COMPANION' then v_name end, p_id_checked,
          case when p_id_checked then v_doc end, v_note, v_items)
  returning * into v_row;
  perform app.emit_event('lab.report_handed_over', 'lab_order', v_order.id, v_order.facility_id,
                         jsonb_build_object('handover_id', v_row.id));
  return v_row;
end;
$$;
comment on function public.record_lab_report_handover is 'Trace la remise du compte rendu d''examens (lab.collect).';
revoke all on function public.record_lab_report_handover(uuid, text, text, boolean, text, text) from public, anon;
grant execute on function public.record_lab_report_handover(uuid, text, text, boolean, text, text) to authenticated, service_role;

-- Majuscule en tête des noms saisis (règle du registre n°10).
create trigger a_capitalize before insert on public.lab_critical_calls
  for each row execute function app.capitalize_columns('contacted_name');
create trigger a_capitalize before insert on public.lab_report_handovers
  for each row execute function app.capitalize_columns('recipient_name');
