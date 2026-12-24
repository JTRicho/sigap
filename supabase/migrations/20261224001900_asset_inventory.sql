-- =============================================================================
-- Immobilisations 3/3 : inventaire physique, actions sur plusieurs biens, tableau de l'année.
-- L'inventaire : la liste des biens est figée à l'ouverture, le comptable note ce qu'il a vu (asset.record), une autre
-- personne valide (asset.validate). Les biens vus ailleurs que prévu changent alors de place ; un bien pas retrouvé reste
-- au registre jusqu'à la demande de sa sortie.
-- =============================================================================
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
select s.organization_id, s.facility_id, 'ASSET_INVENTORY', 'IPH'
from public.numbering_sequences s where s.document_type = 'ASSET';

create table public.asset_inventories (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  facility_id      uuid         not null,
  inventory_number varchar(30)  not null,
  count_date       date         not null,
  -- Vide : tout l'établissement.
  service_id       uuid         references public.services (id),
  -- Seulement les biens dont la fiche ne dit pas le service.
  unassigned       boolean      not null default false,
  -- OPEN comptage en cours ; SUBMITTED attend le directeur financier ; CLOSED validé ; CANCELLED abandonné.
  status           varchar(10)  not null default 'OPEN' check (status in ('OPEN', 'SUBMITTED', 'CLOSED', 'CANCELLED')),
  opened_by        uuid         not null references public.profiles (id),
  -- Tous ceux qui ont compté : aucun d'eux ne valide.
  counters         uuid[]       not null,
  submitted_by     uuid         references public.profiles (id),
  submitted_at     timestamptz,
  -- Pourquoi il a été rendu au comptable.
  return_reason    varchar(300),
  decided_by       uuid         references public.profiles (id),
  decided_at       timestamptz,
  cancel_reason    varchar(300),
  created_at       timestamptz  not null default now(),
  created_by       uuid         default auth.uid(),
  updated_at       timestamptz  not null default now(),
  updated_by       uuid,
  constraint asset_inventories_number_unique unique (organization_id, inventory_number),
  constraint asset_inventories_same_facility unique (id, facility_id),
  constraint asset_inventories_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint asset_inventories_scope check (not (unassigned and service_id is not null)),
  constraint asset_inventories_submitted check (num_nonnulls(submitted_by, submitted_at) in (0, 2)
                                                and case status when 'OPEN' then submitted_by is null when 'CANCELLED' then true else submitted_by is not null end),
  constraint asset_inventories_decided check (num_nonnulls(decided_by, decided_at) = case when status in ('CLOSED', 'CANCELLED') then 2 else 0 end),
  constraint asset_inventories_cancelled check ((status = 'CANCELLED') = (cancel_reason is not null)),
  constraint asset_inventories_two_people check (opened_by = any (counters) and (status <> 'CLOSED' or decided_by <> all (counters)))
);
comment on table public.asset_inventories is 'Inventaires physiques des immobilisations : comptés par le comptable, validés par une autre personne.';
-- Un seul comptage à la fois ; un inventaire qui attend sa validation n'empêche pas de compter le service suivant.
create unique index asset_inventories_one_open on public.asset_inventories (facility_id) where status = 'OPEN';
create index asset_inventories_facility_idx on public.asset_inventories (facility_id, count_date desc);
create index asset_inventories_service_idx on public.asset_inventories (service_id);

create table public.asset_inventory_lines (
  id                  uuid         not null default gen_random_uuid() unique,
  inventory_id        uuid         not null,
  asset_id            uuid         not null,
  organization_id     uuid         not null references public.organizations (id),
  facility_id         uuid         not null,
  -- Ce que disait la fiche à l'ouverture, puis au moment où le bien a été compté.
  expected_service_id uuid         references public.services (id),
  expected_location   varchar(150),
  expected_condition  varchar(10)  not null,
  -- Hors de la liste de départ, mais vu pendant le comptage : un bien d'un autre service, par exemple.
  added               boolean      not null default false,
  -- Vide : pas encore compté.
  result              varchar(10)  check (result in ('FOUND', 'MISSING')),
  found_service_id    uuid         references public.services (id),
  found_location      varchar(150),
  found_condition     varchar(10)  check (found_condition in ('WORKING', 'BROKEN', 'REPAIR', 'IDLE')),
  note                varchar(300),
  counted_by          uuid         references public.profiles (id),
  counted_at          timestamptz,
  -- À la validation, la fiche avait changé depuis : l'écart n'y a pas été reporté.
  skipped             boolean      not null default false,
  primary key (inventory_id, asset_id),
  constraint asset_inventory_lines_inventory foreign key (inventory_id, facility_id) references public.asset_inventories (id, facility_id),
  constraint asset_inventory_lines_asset foreign key (asset_id, facility_id) references public.assets (id, facility_id),
  constraint asset_inventory_lines_added check (not added or result is not distinct from 'FOUND'),
  constraint asset_inventory_lines_counted check (num_nonnulls(counted_by, counted_at) = case when result is null then 0 else 2 end),
  constraint asset_inventory_lines_found check ((result is not distinct from 'FOUND') = (found_condition is not null)
                                                and (found_condition is not null or num_nonnulls(found_service_id, found_location) = 0))
);
comment on table public.asset_inventory_lines is 'Un bien à retrouver pendant un inventaire : où il devait être, et ce qui a été vu.';
create index asset_inventory_lines_asset_idx on public.asset_inventory_lines (asset_id);
create index asset_inventory_lines_expected_service_idx on public.asset_inventory_lines (expected_service_id);
create index asset_inventory_lines_found_service_idx on public.asset_inventory_lines (found_service_id);

-- Biens vus sur place qui n'ont pas de fiche.
create table public.asset_inventory_extras (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  inventory_id    uuid         not null,
  description     varchar(200) not null check (btrim(description) <> ''),
  location        varchar(150),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  constraint asset_inventory_extras_inventory foreign key (inventory_id, facility_id) references public.asset_inventories (id, facility_id)
);
comment on table public.asset_inventory_extras is 'Biens trouvés pendant un inventaire et sans fiche au registre.';
create index asset_inventory_extras_inventory_idx on public.asset_inventory_extras (inventory_id);

create trigger assign_number before insert on public.asset_inventories
  for each row execute function app.assign_document_number('ASSET_INVENTORY', 'inventory_number');

-- Un inventaire fini ne bouge plus, et rien n'y change pendant qu'il attend sa validation.
create or replace function app.guard_asset_inventory()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  if tg_op <> 'TRUNCATE' then
    if tg_table_name = 'asset_inventories' then
      v_status := case when tg_op = 'UPDATE' and old.status in ('OPEN', 'SUBMITTED') then 'OPEN' else 'CLOSED' end;
    else
      select i.status into v_status from public.asset_inventories i
      where i.id = (case tg_op when 'INSERT' then to_jsonb(new) else to_jsonb(old) end ->> 'inventory_id')::uuid;
      -- Un bien de la liste de départ n'en sort pas.
      if tg_table_name = 'asset_inventory_lines' and tg_op = 'DELETE' then
        v_status := case when (to_jsonb(old) ->> 'added')::boolean then v_status else 'CLOSED' end;
      -- La validation note seulement les écarts qu'elle ne reporte pas.
      elsif tg_table_name = 'asset_inventory_lines' and tg_op = 'UPDATE' and v_status = 'SUBMITTED' and to_jsonb(new) - 'skipped' = to_jsonb(old) - 'skipped' then
        v_status := 'OPEN';
      end if;
    end if;
    if v_status = 'OPEN' then
      return case tg_op when 'DELETE' then old else new end;
    end if;
  end if;
  raise exception 'Cet inventaire ne se modifie plus.' using errcode = '22023';
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['asset_inventories', 'asset_inventory_lines', 'asset_inventory_extras'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
                      using (organization_id = (select app.current_organization_id()) and app.has_permission(''asset.view'', facility_id))',
                   t || '_select', t);
    execute format('create trigger guard_change before %s on public.%I for each row execute function app.guard_asset_inventory()',
                   case t when 'asset_inventories' then 'update or delete' else 'insert or update or delete' end, t);
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_asset_inventory()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''asset'')', t);
  end loop;
end;
$$;
create trigger set_updated_at before update on public.asset_inventories for each row execute function app.set_updated_at();
create trigger set_created_by before insert on public.asset_inventories for each row execute function app.set_created_by();
create trigger set_created_by before insert on public.asset_inventory_extras for each row execute function app.set_created_by();

-- -----------------------------------------------------------------------------
-- Inventaire
-- -----------------------------------------------------------------------------
create or replace function app.read_asset_inventory(p_id uuid)
returns public.asset_inventories
language plpgsql
stable
set search_path = ''
as $$
declare
  v_row public.asset_inventories;
begin
  select i.* into v_row from public.asset_inventories i where i.id = p_id and i.organization_id = app.current_organization_id();
  if v_row.id is null or auth.uid() is null or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('asset.view', v_row.facility_id) then
    raise exception 'Cet inventaire est introuvable.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

-- Pour noter un comptage : inventaire ouvert, verrouillé ; la personne compte désormais parmi ceux qui ne valident pas.
create or replace function app.lock_asset_count(p_id uuid)
returns public.asset_inventories
language plpgsql
set search_path = ''
as $$
declare
  v_row public.asset_inventories := app.read_asset_inventory(p_id);
begin
  perform app.require_asset_permission(v_row.facility_id, 'asset.record');
  select i.* into v_row from public.asset_inventories i where i.id = p_id for update;
  if v_row.status <> 'OPEN' then
    raise exception 'Le comptage de cet inventaire est terminé.' using errcode = '22023';
  end if;
  if auth.uid() <> all (v_row.counters) then
    update public.asset_inventories set counters = counters || auth.uid() where id = p_id returning * into v_row;
  end if;
  return v_row;
end;
$$;

create or replace function public.start_asset_inventory(p_facility_id uuid, p_count_date date, p_service_id uuid default null, p_unassigned boolean default false)
returns public.asset_inventories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_asset_permission(p_facility_id, 'asset.record');
  v_row public.asset_inventories;
begin
  if p_count_date is null or p_count_date > app.org_today(v_org) or p_count_date < app.org_today(v_org) - 366 then
    raise exception 'La date de l''inventaire est dans les douze derniers mois, au plus tard aujourd''hui.' using errcode = '22023';
  end if;
  if p_service_id is not null and not exists (select 1 from public.services s where s.id = p_service_id and s.facility_id = p_facility_id) then
    raise exception 'Ce service n''est pas dans cet établissement.' using errcode = '22023';
  end if;
  perform app.lock_accounting(v_org);
  if p_service_id is not null and coalesce(p_unassigned, false) then
    raise exception 'Choisissez un service, ou les biens sans service.' using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_inventories i where i.facility_id = p_facility_id and i.status = 'OPEN') then
    raise exception 'Un comptage est déjà en cours : terminez-le ou abandonnez-le d''abord.' using errcode = '22023';
  end if;
  insert into public.asset_inventories (organization_id, facility_id, count_date, service_id, unassigned, opened_by, counters)
  values (v_org, p_facility_id, p_count_date, p_service_id, coalesce(p_unassigned, false), auth.uid(), array[auth.uid()]) returning * into v_row;
  -- Un logiciel (21) ne se compte pas.
  insert into public.asset_inventory_lines (inventory_id, asset_id, organization_id, facility_id, expected_service_id, expected_location, expected_condition)
  select v_row.id, a.id, v_org, p_facility_id, a.service_id, a.location, a.condition
  from public.assets a join public.accounting_accounts n on n.id = a.asset_account_id
  where a.facility_id = p_facility_id and a.status = 'ACTIVE' and a.acquisition_date <= p_count_date and n.account_number !~ '^21'
    and (p_service_id is null or a.service_id = p_service_id) and (not v_row.unassigned or a.service_id is null);
  if not found then
    raise exception 'Aucun bien à compter pour ce choix.' using errcode = '22023';
  end if;
  perform app.emit_event('asset.inventory_started', 'asset_inventory', v_row.id, p_facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.start_asset_inventory is
  'Ouvre un inventaire physique, pour tout l''établissement, un service ou les biens sans service : la liste des biens est figée (asset.record).';

-- Ce qui a été vu ne se reporte pas sur une fiche qui en sait plus : changée depuis le comptage, déplacée après la date de l'inventaire, ou
-- bien recompté dans un autre inventaire.
create or replace function app.asset_count_outdated(p_line public.asset_inventory_lines, p_count_date date, p_asset public.assets)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_asset.status <> 'ACTIVE'
    or ((p_line.found_service_id, p_line.found_location) is distinct from (p_line.expected_service_id, p_line.expected_location)
        and (p_asset.service_id, p_asset.location) is distinct from (p_line.expected_service_id, p_line.expected_location))
    or (p_line.found_condition <> p_line.expected_condition and p_asset.condition <> p_line.expected_condition)
    or exists (select 1 from public.asset_movements m where m.asset_id = p_asset.id and m.moved_on > p_count_date)
    or exists (select 1 from public.asset_inventory_lines l join public.asset_inventories i on i.id = l.inventory_id
               where l.asset_id = p_asset.id and l.inventory_id <> p_line.inventory_id and l.result is not null and i.status <> 'CANCELLED'
                 and (i.count_date, l.counted_at) > (p_count_date, p_line.counted_at))
$$;

-- p_lines = [{asset_id, result, service_id, location, condition, note}] ; result FOUND, MISSING, ou vide pour effacer. Un bien vu sans
-- autre précision est à la place et dans l'état que dit sa fiche ce jour-là. Un bien du registre absent de la liste s'y ajoute quand il est vu : il est peut-être
-- arrivé d'un autre service.
create or replace function public.count_assets(p_inventory_id uuid, p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inventory public.asset_inventories := app.lock_asset_count(p_inventory_id);
  v_rec       record;
  v_line      public.asset_inventory_lines;
  v_asset     public.assets;
  v_place     public.assets;
  v_result    text;
  v_done      integer := 0;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 500 then
    raise exception 'Notez de 1 à 500 biens à la fois.' using errcode = '22023';
  end if;
  for v_rec in select x.value as line from jsonb_array_elements(p_lines) x (value) loop
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception 'Ligne illisible.' using errcode = '22023';
    end if;
    select l.* into v_line from public.asset_inventory_lines l
    where l.inventory_id = p_inventory_id and l.asset_id = app.json_uuid(v_rec.line, 'asset_id', 'Bien');
    v_result := app.json_text(v_rec.line, 'result', 10, 'Résultat');
    if v_result not in ('FOUND', 'MISSING') then
      raise exception 'Résultat inconnu.' using errcode = '22023';
    end if;
    select a.* into v_asset from public.assets a where a.id = app.json_uuid(v_rec.line, 'asset_id', 'Bien') and a.facility_id = v_inventory.facility_id;
    if v_line.asset_id is null then
      if v_asset.id is null or v_result is distinct from 'FOUND' then
        raise exception 'Ce bien n''est pas dans cet inventaire.' using errcode = '22023';
      elsif v_asset.status <> 'ACTIVE' then
        raise exception 'La fiche de ce bien %.', case v_asset.status when 'TO_VALIDATE' then 'attend encore sa validation : il se comptera après'
          when 'REFUSED' then 'a été refusée : corrigez-la d''abord' when 'DISPOSED' then 'dit qu''il est sorti du registre : si vous l''avez sous les yeux, il faut annuler sa sortie'
          else 'a été annulée' end using errcode = '22023';
      elsif v_asset.acquisition_date > v_inventory.count_date then
        raise exception 'Ce bien a été acheté après la date de l''inventaire.' using errcode = '22023';
      elsif exists (select 1 from public.accounting_accounts n where n.id = v_asset.asset_account_id and n.account_number ~ '^21') then
        raise exception 'Un logiciel ne se compte pas.' using errcode = '22023';
      end if;
      insert into public.asset_inventory_lines (inventory_id, asset_id, organization_id, facility_id, expected_service_id, expected_location, expected_condition, added,
                                                result, found_condition, counted_by, counted_at)
      values (p_inventory_id, v_asset.id, v_inventory.organization_id, v_inventory.facility_id, v_asset.service_id, v_asset.location, v_asset.condition, true,
              'FOUND', v_asset.condition, auth.uid(), clock_timestamp());
    elsif v_line.added and v_result is distinct from 'FOUND' then
      delete from public.asset_inventory_lines where id = v_line.id;
      v_done := v_done + 1;
      continue;
    end if;
    v_place := null;
    if v_result = 'FOUND' then
      v_place.facility_id := v_inventory.facility_id;
      -- Dans un autre service, l'ancien emplacement ne vaut plus.
      v_place := app.read_asset_place(v_place, jsonb_build_object('service_id', v_asset.service_id, 'condition', v_asset.condition, 'location',
        case when not v_rec.line ? 'service_id' or app.json_uuid(v_rec.line, 'service_id', 'Service') is not distinct from v_asset.service_id then v_asset.location end) || v_rec.line, '');
    end if;
    update public.asset_inventory_lines l
       set result = v_result, found_service_id = v_place.service_id, found_location = v_place.location, found_condition = v_place.condition,
           expected_service_id = v_asset.service_id, expected_location = v_asset.location, expected_condition = v_asset.condition,
           note = case when v_result is not null then app.json_text(v_rec.line, 'note', 300, 'Remarque') end,
           counted_by = case when v_result is not null then auth.uid() end, counted_at = case when v_result is not null then clock_timestamp() end
     where l.inventory_id = p_inventory_id and l.asset_id = v_asset.id;
    v_done := v_done + 1;
  end loop;
  return v_done;
end;
$$;
comment on function public.count_assets is 'Note les biens vus ou pas trouvés pendant un inventaire ouvert ; un bien vu hors de la liste s''y ajoute (asset.record).';

create or replace function public.add_asset_inventory_extra(p_inventory_id uuid, p_description text, p_location text default null)
returns public.asset_inventory_extras
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inventory public.asset_inventories := app.lock_asset_count(p_inventory_id);
  v_text      text := app.optional_text(p_description, 200, 'Description');
  v_row       public.asset_inventory_extras;
begin
  if v_text is null then
    raise exception 'Décrivez le bien trouvé.' using errcode = '22023';
  end if;
  insert into public.asset_inventory_extras (organization_id, facility_id, inventory_id, description, location)
  values (v_inventory.organization_id, v_inventory.facility_id, p_inventory_id, v_text, app.optional_text(p_location, 150, 'Emplacement')) returning * into v_row;
  return v_row;
end;
$$;
comment on function public.add_asset_inventory_extra is 'Note un bien trouvé pendant l''inventaire et sans fiche (asset.record).';

create or replace function public.remove_asset_inventory_extra(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.lock_asset_count((select x.inventory_id from public.asset_inventory_extras x where x.id = p_id));
  delete from public.asset_inventory_extras where id = p_id;
end;
$$;
comment on function public.remove_asset_inventory_extra is 'Efface un bien sans fiche noté par erreur, tant que le comptage est ouvert (asset.record).';

create or replace function public.submit_asset_inventory(p_id uuid)
returns public.asset_inventories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.asset_inventories := app.lock_asset_count(p_id);
  v_left integer;
begin
  -- Un bien sorti ou annulé depuis l'ouverture n'a plus à être compté.
  select count(*) into v_left from public.asset_inventory_lines l join public.assets a on a.id = l.asset_id
  where l.inventory_id = p_id and l.result is null and a.status = 'ACTIVE';
  if v_left > 0 then
    raise exception 'Il reste % à compter.', case v_left when 1 then 'un bien' else v_left || ' biens' end using errcode = '22023';
  end if;
  update public.asset_inventories set status = 'SUBMITTED', submitted_by = auth.uid(), submitted_at = now(), return_reason = null
  where id = p_id returning * into v_row;
  perform app.emit_event('asset.inventory_submitted', 'asset_inventory', p_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.submit_asset_inventory is 'Fin du comptage : l''inventaire attend le directeur financier (asset.record).';

-- CLOSED valide et déplace les biens vus ailleurs ; OPEN rend au comptage (avec un motif quand c'est le directeur financier) ;
-- CANCELLED abandonne.
create or replace function public.decide_asset_inventory(p_id uuid, p_decision text, p_expected_updated_at timestamptz, p_reason text default null)
returns public.asset_inventories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.asset_inventories := app.read_asset_inventory(p_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_line   public.asset_inventory_lines;
  v_asset  public.assets;
begin
  if p_decision is null or p_decision not in ('CLOSED', 'OPEN', 'CANCELLED') then
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  if p_decision = 'CLOSED' or not app.has_permission('asset.validate', v_row.facility_id) then
    perform app.require_asset_permission(v_row.facility_id, case p_decision when 'CLOSED' then 'asset.validate' else 'asset.record' end);
  end if;
  if p_decision = 'CANCELLED' then
    perform app.require_asset_permission(v_row.facility_id, 'asset.record');
  end if;
  perform app.lock_accounting(v_row.organization_id);
  select i.* into v_row from public.asset_inventories i where i.id = p_id for update;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet inventaire a changé entre-temps. Relisez-le.' using errcode = '40001';
  end if;
  if v_row.status <> 'SUBMITTED' and not (v_row.status = 'OPEN' and p_decision = 'CANCELLED') then
    raise exception 'Cet inventaire n''attend pas de décision.' using errcode = '22023';
  end if;
  if p_decision = 'CLOSED' then
    if auth.uid() = any (v_row.counters) then
      raise exception 'Celui qui a compté ne valide pas l''inventaire.' using errcode = '42501';
    end if;
    -- Une sortie annulée pendant l'attente remet au registre un bien que personne n'a compté.
    if exists (select 1 from public.asset_inventory_lines l join public.assets a on a.id = l.asset_id
               where l.inventory_id = p_id and l.result is null and a.status = 'ACTIVE') then
      raise exception 'Un bien revenu au registre n''est pas compté : rendez l''inventaire au comptage.' using errcode = '22023';
    end if;
    for v_line in
      select l.* from public.asset_inventory_lines l
      where l.inventory_id = p_id and l.result = 'FOUND'
        and (l.found_service_id, l.found_location, l.found_condition) is distinct from (l.expected_service_id, l.expected_location, l.expected_condition)
      order by l.asset_id
    loop
      select a.* into v_asset from public.assets a where a.id = v_line.asset_id for update;
      if app.asset_count_outdated(v_line, v_row.count_date, v_asset) then
        update public.asset_inventory_lines set skipped = true where id = v_line.id;
        continue;
      end if;
      -- Seul ce qui a été vu différent change.
      if (v_line.found_service_id, v_line.found_location) is distinct from (v_line.expected_service_id, v_line.expected_location) then
        v_asset.service_id := v_line.found_service_id;
        v_asset.location := v_line.found_location;
      end if;
      if v_line.found_condition <> v_line.expected_condition then
        v_asset.condition := v_line.found_condition;
      end if;
      update public.assets set service_id = v_asset.service_id, location = v_asset.location, condition = v_asset.condition where id = v_asset.id;
      perform app.insert_asset_movement(v_asset, v_row.count_date, 'Inventaire ' || v_row.inventory_number || coalesce(' : ' || left(v_line.note, 240), ''));
    end loop;
    update public.asset_inventories set status = 'CLOSED', decided_by = auth.uid(), decided_at = now() where id = p_id returning * into v_row;
  elsif p_decision = 'OPEN' then
    if v_reason is null and not app.has_permission('asset.record', v_row.facility_id) then
      raise exception 'Indiquez ce qu''il faut recompter.' using errcode = '22023';
    end if;
    if exists (select 1 from public.asset_inventories i where i.facility_id = v_row.facility_id and i.status = 'OPEN') then
      raise exception 'Un autre comptage est en cours : il doit d''abord se terminer.' using errcode = '22023';
    end if;
    update public.asset_inventories set status = 'OPEN', submitted_by = null, submitted_at = null, return_reason = v_reason where id = p_id returning * into v_row;
  else
    if v_reason is null then
      raise exception 'Indiquez pourquoi vous abandonnez cet inventaire.' using errcode = '22023';
    end if;
    update public.asset_inventories set status = 'CANCELLED', decided_by = auth.uid(), decided_at = now(), cancel_reason = v_reason where id = p_id returning * into v_row;
  end if;
  perform app.emit_event('asset.inventory_decided', 'asset_inventory', p_id, v_row.facility_id, jsonb_build_object('status', p_decision));
  return v_row;
end;
$$;
comment on function public.decide_asset_inventory is
  'Valide un inventaire (CLOSED, asset.validate, jamais celui qui a compté), le rend au comptage (OPEN) ou l''abandonne (CANCELLED, asset.record).';

create or replace function public.list_asset_inventories(p_facility_id uuid)
returns table (inventory_id uuid, inventory_number text, count_date date, service_name text, status text, opened_by_name text, decided_by_name text,
               decided_at timestamptz, total bigint, counted bigint, missing bigint, changed bigint, extras bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_asset_permission(p_facility_id, 'asset.view');
begin
  return query
  select i.id, i.inventory_number::text, i.count_date, case when i.unassigned then 'Biens sans service' else s.name::text end, i.status::text, app.person_name(i.opened_by), app.person_name(i.decided_by), i.decided_at,
         l.total, l.counted, l.missing, l.changed, (select count(*) from public.asset_inventory_extras x where x.inventory_id = i.id)
  from public.asset_inventories i
  left join public.services s on s.id = i.service_id
  cross join lateral (
    select count(*) as total, count(n.result) as counted, count(*) filter (where n.result = 'MISSING') as missing,
           count(*) filter (where n.result = 'FOUND' and (n.found_service_id, n.found_location, n.found_condition)
                                    is distinct from (n.expected_service_id, n.expected_location, n.expected_condition)) as changed
    from public.asset_inventory_lines n where n.inventory_id = i.id) l
  where i.organization_id = v_org and i.facility_id = p_facility_id
  order by i.created_at desc;
end;
$$;
comment on function public.list_asset_inventories is 'Inventaires physiques d''un établissement et leur avancement (asset.view).';

-- En un seul objet : une liste de lignes serait coupée à 1000 par l'API.
create or replace function public.get_asset_inventory(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.asset_inventories := app.read_asset_inventory(p_id);
begin
  -- Valeurs nettes au jour de l'inventaire : le procès-verbal réimprimé plus tard dit la même chose.
  return jsonb_build_object(
    'id', v_row.id, 'inventory_number', v_row.inventory_number, 'count_date', v_row.count_date, 'status', v_row.status, 'updated_at', v_row.updated_at,
    'service_id', v_row.service_id,
    'service_name', case when v_row.unassigned then 'Biens sans service' else (select s.name from public.services s where s.id = v_row.service_id) end,
    'opened_by_name', app.person_name(v_row.opened_by), 'submitted_by_name', app.person_name(v_row.submitted_by), 'submitted_at', v_row.submitted_at,
    'decided_by_name', app.person_name(v_row.decided_by), 'decided_at', v_row.decided_at, 'return_reason', v_row.return_reason,
    'cancel_reason', v_row.cancel_reason, 'has_counted', auth.uid() = any (v_row.counters),
    'counters', (select jsonb_agg(app.person_name(c.id) order by c.n) from unnest(v_row.counters) with ordinality c (id, n)),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'asset_id', a.id, 'asset_number', a.asset_number, 'name', a.name, 'tag', a.tag, 'serial_number', a.serial_number, 'category_name', c.name,
        'asset_status', a.status, 'cost', a.cost, 'net_value', a.cost - app.asset_accumulated(a.id, v_row.count_date),
        'has_disposal', exists (select 1 from public.asset_disposals d where d.asset_id = a.id and d.status in ('TO_VALIDATE', 'CONFIRMED')),
        'expected_service_id', x.service_id, 'expected_service_name', e.name, 'expected_location', x.location, 'expected_condition', x.condition, 'added', l.added,
        'skipped', case when v_row.status = 'CLOSED' then l.skipped when l.result = 'FOUND' then app.asset_count_outdated(l, v_row.count_date, a) else false end,
        'result', l.result, 'found_service_id', l.found_service_id, 'found_service_name', f.name,
        'found_location', l.found_location, 'found_condition', l.found_condition, 'note', l.note, 'counted_by_name', app.person_name(l.counted_by),
        'counted_at', l.counted_at) order by e.name nulls last, x.location nulls last, a.asset_number)
      from public.asset_inventory_lines l
      join public.assets a on a.id = l.asset_id
      join public.asset_categories c on c.id = a.category_id
      -- Pas encore compté : la place que dit sa fiche maintenant.
      cross join lateral (select case when u.live then a.service_id else l.expected_service_id end as service_id, case when u.live then a.location else l.expected_location end as location,
                                 case when u.live then a.condition else l.expected_condition end as condition
                          from (select l.result is null and v_row.status = 'OPEN' as live) u) x
      left join public.services e on e.id = x.service_id
      left join public.services f on f.id = l.found_service_id
      where l.inventory_id = p_id), '[]'::jsonb),
    'extras', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'description', x.description, 'location', x.location) order by x.created_at)
      from public.asset_inventory_extras x where x.inventory_id = p_id), '[]'::jsonb));
end;
$$;
comment on function public.get_asset_inventory is 'Un inventaire physique, ses biens et ce qui a été vu (asset.view).';

-- Dernier comptage validé de chaque bien ; en un seul objet, comme plus haut.
create or replace function public.asset_last_counts(p_facility_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_asset_permission(p_facility_id, 'asset.view');
begin
  return coalesce((
    select jsonb_object_agg(x.asset_id, jsonb_build_object('count_date', x.count_date, 'result', x.result))
    from (select distinct on (l.asset_id) l.asset_id, i.count_date, l.result
          from public.asset_inventory_lines l join public.asset_inventories i on i.id = l.inventory_id
          where i.organization_id = v_org and i.facility_id = p_facility_id and i.status = 'CLOSED' and l.result is not null
          order by l.asset_id, i.count_date desc, l.counted_at desc) x), '{}'::jsonb);
end;
$$;
comment on function public.asset_last_counts is 'Dernier inventaire validé de chaque bien : la date, et s''il a été vu (asset.view).';

-- -----------------------------------------------------------------------------
-- Plusieurs biens à la fois : tout passe, ou rien. Chaque bien repasse par la fonction qui le traite seul, avec ses contrôles.
-- -----------------------------------------------------------------------------
create or replace function public.move_assets(p_assets jsonb, p_changes jsonb, p_moved_on date, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rec   record;
  v_asset public.assets;
  v_new   public.assets;
  v_place jsonb;
  v_done  integer := 0;
begin
  if p_assets is null or jsonb_typeof(p_assets) <> 'array' or jsonb_array_length(p_assets) not between 1 and 200 then
    raise exception 'Choisissez de 1 à 200 biens.' using errcode = '22023';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or not p_changes ?| array['service_id', 'location', 'custodian', 'condition'] then
    raise exception 'Dites ce qui change : service, emplacement, responsable ou état.' using errcode = '22023';
  end if;
  for v_rec in select x.value as line, x.value ->> 'updated_at' as updated_at from jsonb_array_elements(p_assets) x (value) loop
    v_asset := app.read_asset(app.json_uuid(v_rec.line, 'id', 'Bien'));
    if not coalesce(pg_input_is_valid(v_rec.updated_at, 'timestamptz'), false) then
      raise exception '% : la fiche a changé entre-temps. Relisez-la.', v_asset.asset_number using errcode = '40001';
    end if;
    begin
      v_place := jsonb_build_object('service_id', v_asset.service_id, 'location', v_asset.location, 'custodian', v_asset.custodian, 'condition', v_asset.condition) || p_changes;
      v_new := app.read_asset_place(v_asset, v_place, '');
      -- Dans un lot, un bien déjà à sa nouvelle place n'arrête pas les autres.
      continue when jsonb_array_length(p_assets) > 1 and v_asset.updated_at = v_rec.updated_at::timestamptz
        and (v_new.service_id, v_new.location, v_new.custodian, v_new.condition) is not distinct from (v_asset.service_id, v_asset.location, v_asset.custodian, v_asset.condition);
      perform public.move_asset(v_asset.id, v_place, p_moved_on, p_note, v_rec.updated_at::timestamptz);
    exception when sqlstate '22023' or sqlstate '40001' then
      raise exception '% : %', v_asset.asset_number, sqlerrm using errcode = sqlstate;
    end;
    v_done := v_done + 1;
  end loop;
  if v_done = 0 then
    raise exception 'Rien n''a changé : ces biens sont déjà à cette place.' using errcode = '22023';
  end if;
  return v_done;
end;
$$;
comment on function public.move_assets is 'Déplace plusieurs biens : seuls les champs donnés changent (asset.record).';

create or replace function public.request_assets_in_service(p_ids uuid[], p_date date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_asset public.assets;
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 200 then
    raise exception 'Choisissez de 1 à 200 biens.' using errcode = '22023';
  end if;
  foreach v_id in array p_ids loop
    v_asset := app.read_asset(v_id);
    begin
      perform public.request_asset_in_service(v_id, p_date);
    exception when sqlstate '22023' then
      raise exception '% : %', v_asset.asset_number, sqlerrm using errcode = '22023';
    end;
  end loop;
  return cardinality(p_ids);
end;
$$;
comment on function public.request_assets_in_service is 'Demande la mise en service de plusieurs biens le même jour (asset.record).';

create or replace function public.decide_asset_requests(p_plan_ids uuid[], p_disposal_ids uuid[], p_accept boolean, p_reason text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_asset public.assets;
begin
  if p_accept is null then
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_plan_ids), 0) + coalesce(cardinality(p_disposal_ids), 0) not between 1 and 200 then
    raise exception 'Choisissez de 1 à 200 demandes.' using errcode = '22023';
  end if;
  perform app.optional_text(p_reason, 300, 'Motif');
  foreach v_id in array coalesce(p_plan_ids, '{}') loop
    -- Lu avec les droits de la personne : un message ne nomme jamais un bien qu'elle ne voit pas.
    v_asset := app.read_asset((select p.asset_id from public.asset_plans p where p.id = v_id));
    begin
      perform public.decide_asset_plan(v_id, case when p_accept then 'ACTIVE' else 'REFUSED' end, p_reason);
    exception when sqlstate '22023' or sqlstate '42501' then
      raise exception '% : %', v_asset.asset_number, sqlerrm using errcode = sqlstate;
    end;
  end loop;
  foreach v_id in array coalesce(p_disposal_ids, '{}') loop
    -- Lu avec les droits de la personne : un message ne nomme jamais un bien qu'elle ne voit pas.
    v_asset := app.read_asset((select d.asset_id from public.asset_disposals d where d.id = v_id));
    begin
      perform public.decide_asset_disposal(v_id, case when p_accept then 'CONFIRMED' else 'REFUSED' end, p_reason);
    exception when sqlstate '22023' or sqlstate '42501' then
      raise exception '% : %', v_asset.asset_number, sqlerrm using errcode = sqlstate;
    end;
  end loop;
  return coalesce(cardinality(p_plan_ids), 0) + coalesce(cardinality(p_disposal_ids), 0);
end;
$$;
comment on function public.decide_asset_requests is
  'Valide ou refuse plusieurs demandes à la fois : mises en service, révisions et sorties (asset.validate).';

-- Un don dit à qui, comme une vente.
create or replace function app.check_asset_recipient()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.disposal_type = 'DONATION' and new.buyer is null then
    raise exception 'Indiquez à qui le bien est donné.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_recipient before insert on public.asset_disposals for each row execute function app.check_asset_recipient();

-- -----------------------------------------------------------------------------
-- Lectures
-- -----------------------------------------------------------------------------
create or replace function public.asset_disposal_preview(p_id uuid, p_date date)
returns table (cost bigint, accumulated bigint, net_value bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_asset public.assets := app.read_asset(p_id);
begin
  return query select v_asset.cost, x.total, v_asset.cost - x.total from (select coalesce(app.asset_accumulated(p_id, p_date), 0)::bigint as total) x where p_date is not null;
end;
$$;
comment on function public.asset_disposal_preview is 'Ce que vaudrait encore un bien s''il sortait ce jour-là (asset.view).';

-- Ventes de biens pas encore encaissées : solde du compte des créances sur cessions.
create or replace function public.asset_sale_receivable(p_facility_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_asset_permission(p_facility_id, 'asset.view');
begin
  return (select coalesce(sum(l.debit - l.credit), 0)::bigint
          from public.accounting_mappings m
          join public.accounting_entry_lines l on l.account_id = m.account_id
          join public.accounting_entries e on e.id = l.accounting_entry_id
          where m.organization_id = v_org and m.code = 'DISPOSAL_RECEIVABLE' and e.facility_id = p_facility_id and e.status = 'POSTED');
end;
$$;
comment on function public.asset_sale_receivable is 'Reste à encaisser sur les ventes de biens, d''après la comptabilité (asset.view).';

-- Facture annulée dont le bien a encore sa fiche : l'écriture d'achat ne peut pas s'annuler tant que la fiche est là.
create or replace function public.asset_cancelled_purchases(p_facility_id uuid)
returns table (asset_id uuid, asset_number text, asset_name text, asset_status text, document_reference text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_asset_permission(p_facility_id, 'asset.view');
begin
  return query
  select distinct a.id, a.asset_number::text, a.name::text, a.status::text, e.document_reference::text
  from public.supplier_invoices f
  join public.accounting_entries e on e.source_type = 'SUPPLIER_INVOICE' and e.source_id = f.id and e.source_event = 'POST' and e.reversed_by_entry_id is null
  join public.accounting_entry_lines l on l.accounting_entry_id = e.id
  join public.asset_sources s on s.entry_line_id = l.id
  join public.assets a on a.id = s.asset_id
  where f.organization_id = v_org and f.status = 'CANCELLED' and a.facility_id = p_facility_id and a.status in ('TO_VALIDATE', 'ACTIVE', 'DISPOSED')
  order by 2;
end;
$$;
comment on function public.asset_cancelled_purchases is 'Biens dont la facture d''achat a été annulée et dont la fiche reste à annuler (asset.view).';

-- Tableau d'une période, à la date des écritures : il se compare donc au bilan et à la balance.
create or replace function public.asset_period_report(p_facility_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_asset_permission(p_facility_id, 'asset.view');
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Choisissez une période.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'assets', coalesce((
      with sources as (
        -- Les soldes de départ comptent comme « au début ».
        select s.asset_id, case j.code when 'AN' then '-infinity'::date else e.entry_date end as day, s.amount
        from public.asset_sources s
        join public.assets a on a.id = s.asset_id
        join public.accounting_entry_lines l on l.id = s.entry_line_id
        join public.accounting_entries e on e.id = l.accounting_entry_id
        join public.accounting_journals j on j.id = e.journal_id
        where s.facility_id = p_facility_id and a.organization_id = v_org and a.status in ('ACTIVE', 'DISPOSED')
        union all
        -- Fiche annulée : l'achat reste compté jusqu'au jour de l'annulation, sauf la part qu'une autre fiche a reprise. Le tableau d'une année close ne change donc pas.
        select c.asset_id, x.day, x.sign * c.amount
        from (
          select z.asset_id, z.day, z.cancelled_on, greatest(0, least(z.amount, z.free - coalesce(sum(z.amount) over (partition by z.entry_line_id order by z.cancelled_at desc, z.asset_id
                                                                                                                      rows between unbounded preceding and 1 preceding), 0)))::bigint as amount
          from (select s.asset_id, s.entry_line_id, s.amount, a.cancelled_at, app.org_date(v_org, a.cancelled_at) as cancelled_on,
                       case j.code when 'AN' then '-infinity'::date else e.entry_date end as day,
                       l.debit - coalesce((select sum(o.amount) from public.asset_sources o join public.assets b on b.id = o.asset_id
                                           where o.entry_line_id = s.entry_line_id and b.status in ('ACTIVE', 'DISPOSED')), 0) as free
                from public.asset_sources s
                join public.assets a on a.id = s.asset_id
                join public.accounting_entry_lines l on l.id = s.entry_line_id
                join public.accounting_entries e on e.id = l.accounting_entry_id
                join public.accounting_journals j on j.id = e.journal_id
                where s.facility_id = p_facility_id and a.organization_id = v_org and a.status = 'CANCELLED' and a.decided_at is not null) z
        ) c cross join lateral (values (c.day, 1), (c.cancelled_on, -1)) x (day, sign)
        where c.amount > 0
      ), events as (
        select s.asset_id, 'IN' as kind, s.day, s.amount as cost, 0::bigint as accumulated from sources s
        union all
        select a.id, 'IN', (select min(s.day) from sources s where s.asset_id = a.id), 0, a.opening_accumulated
        from public.assets a where a.facility_id = p_facility_id and a.organization_id = v_org and a.status in ('ACTIVE', 'DISPOSED') and a.opening_accumulated > 0
        union all
        select a.id, 'IN', case x.sign when 1 then min(s.day) else max(s.day) end, 0, x.sign * a.opening_accumulated
        from sources s join public.assets a on a.id = s.asset_id cross join (values (1), (-1)) x (sign)
        where a.status = 'CANCELLED' and a.opening_accumulated > 0 group by a.id, x.sign
        union all
        -- Une fiche annulée garde ce qu'elle avait passé, puis sa reprise.
        select l.asset_id, 'IN', e.entry_date, 0, l.amount
        from public.asset_depreciation_lines l
        join public.assets a on a.id = l.asset_id and a.status in ('ACTIVE', 'DISPOSED', 'CANCELLED')
        join public.accounting_entries e on e.source_type = 'DEPRECIATION' and e.source_id = l.depreciation_id and e.source_event = 'POST'
        where l.organization_id = v_org and l.facility_id = p_facility_id
        union all
        -- Une sortie annulée revient, à la date de son annulation.
        select d.asset_id, 'OUT', e.entry_date, x.sign * d.cost, x.sign * d.accumulated
        from public.asset_disposals d
        join public.assets a on a.id = d.asset_id and a.status in ('ACTIVE', 'DISPOSED', 'CANCELLED')
        join public.accounting_entries e on e.source_type = 'ASSET_DISPOSAL' and e.source_id = d.id
        cross join lateral (select case e.source_event when 'POST' then -1 else 1 end as sign) x
        where d.organization_id = v_org and d.facility_id = p_facility_id
      ), totals as (
        select v.asset_id, coalesce(sum(v.cost) filter (where v.day < p_from), 0) as cost_start,
               coalesce(sum(v.cost) filter (where v.day >= p_from and v.kind = 'IN'), 0) as cost_in,
               coalesce(-sum(v.cost) filter (where v.day >= p_from and v.kind = 'OUT'), 0) as cost_out,
               coalesce(sum(v.accumulated) filter (where v.day < p_from), 0) as accumulated_start,
               coalesce(sum(v.accumulated) filter (where v.day >= p_from and v.kind = 'IN'), 0) as accumulated_in,
               coalesce(-sum(v.accumulated) filter (where v.day >= p_from and v.kind = 'OUT'), 0) as accumulated_out
        from events v where v.day <= p_to group by v.asset_id
      )
      select jsonb_agg(jsonb_build_object(
        'asset_id', a.id, 'asset_number', a.asset_number, 'name', a.name || case a.status when 'CANCELLED' then ' (fiche annulée depuis)' else '' end,
        'category_name', c.name, 'account_number', n.account_number,
        'account_name', n.account_name, 'depreciation_account_number', m.account_number, 'acquisition_date', a.acquisition_date,
        'in_service_date', a.in_service_date, 'cost_start', t.cost_start, 'cost_in', t.cost_in, 'cost_out', t.cost_out,
        'accumulated_start', t.accumulated_start, 'accumulated_in', t.accumulated_in, 'accumulated_out', t.accumulated_out)
        order by n.account_number, a.asset_number)
      from totals t
      join public.assets a on a.id = t.asset_id
      join public.asset_categories c on c.id = a.category_id
      join public.accounting_accounts n on n.id = a.asset_account_id
      left join public.accounting_accounts m on m.id = a.depreciation_account_id
      -- Sorti avant la période : plus rien à montrer.
      where num_nonnulls(nullif(t.cost_start, 0), nullif(t.cost_in, 0), nullif(t.cost_out, 0), nullif(t.accumulated_start, 0), nullif(t.accumulated_in, 0),
                         nullif(t.accumulated_out, 0)) > 0), '[]'::jsonb),
    -- Une sortie annulée la même année ne se montre pas ; annulée une année suivante, elle y revient en négatif.
    'disposals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'disposal_id', d.id, 'disposal_number', d.disposal_number, 'asset_id', a.id, 'asset_number', a.asset_number, 'name', a.name,
        'disposal_type', d.disposal_type, 'disposal_date', d.disposal_date, 'cost', x.sign * d.cost, 'accumulated', x.sign * d.accumulated, 'price', x.sign * d.price,
        'is_reversal', x.sign < 0) order by d.disposal_date, d.disposal_number)
      from public.asset_disposals d
      join public.assets a on a.id = d.asset_id
      join public.accounting_entries e on e.source_type = 'ASSET_DISPOSAL' and e.source_id = d.id and e.source_event = 'POST'
      left join public.accounting_entries r on r.source_type = 'ASSET_DISPOSAL' and r.source_id = d.id and r.source_event = 'CANCEL' and r.entry_date <= p_to
      cross join lateral (select case when e.entry_date between p_from and p_to and r.id is null then 1
                                      when e.entry_date < p_from and r.entry_date >= p_from then -1 end as sign) x
      where d.organization_id = v_org and d.facility_id = p_facility_id and x.sign is not null), '[]'::jsonb),
    -- Ce que dit la comptabilité à la fin de la période.
    'ledger', coalesce((
      select jsonb_agg(jsonb_build_object('account_number', z.account_number, 'account_name', z.account_name, 'balance', z.balance) order by z.account_number)
      from (select a.account_number, a.account_name, sum(l.debit - l.credit) as balance
            from public.accounting_accounts a
            join public.accounting_entry_lines l on l.account_id = a.id
            join public.accounting_entries e on e.id = l.accounting_entry_id
            where a.organization_id = v_org and a.account_number ~ '^2([1-4]|8)' and a.account_number !~ '^2[1-4]9' and e.status = 'POSTED'
              and e.facility_id = p_facility_id and e.entry_date <= p_to
            group by a.account_number, a.account_name) z where z.balance <> 0), '[]'::jsonb),
    -- Au bilan, mais hors de ce tableau : en cours, avances, titres et prêts, dépréciations.
    'excluded', coalesce((
      select jsonb_agg(jsonb_build_object('account_number', z.account_number, 'account_name', z.account_name, 'balance', z.balance) order by z.account_number)
      from (select a.account_number, a.account_name, sum(l.debit - l.credit) as balance
            from public.accounting_accounts a
            join public.accounting_entry_lines l on l.account_id = a.id
            join public.accounting_entries e on e.id = l.accounting_entry_id
            where a.organization_id = v_org and a.account_number ~ '^2' and (a.account_number !~ '^2([1-4]|8)' or a.account_number ~ '^2[1-4]9') and e.status = 'POSTED'
              and e.facility_id = p_facility_id and e.entry_date <= p_to
            group by a.account_number, a.account_name) z where z.balance <> 0), '[]'::jsonb));
end;
$$;
comment on function public.asset_period_report is
  'Immobilisations et amortissements d''une période : au début, entrées, sorties, à la fin, par bien ; ventes et pertes ; soldes comptables (asset.view).';

-- -----------------------------------------------------------------------------
-- Comptabilité : inventaire de l'année, et modèle d'écriture pour l'argent d'une vente
-- -----------------------------------------------------------------------------
create or replace function app.asset_inventory_checks(p_org uuid, p_start date, p_end date)
returns table (code text, is_blocking boolean, items bigint, detail text)
language sql
stable
set search_path = ''
as $$
  -- Compté à partir du quatrième mois, et jusqu'à trois mois après la fin : un comptage de février vaut pour l'année d'avant, pas pour les deux.
  select 'ASSET_INVENTORY_MISSING', false, count(*), min(a.asset_number)
  from public.assets a join public.accounting_accounts n on n.id = a.asset_account_id
  where a.organization_id = p_org and a.status = 'ACTIVE' and a.acquisition_date <= p_end and n.account_number !~ '^21'
    and not exists (select 1 from public.asset_inventory_lines l join public.asset_inventories i on i.id = l.inventory_id
                    where l.asset_id = a.id and i.status = 'CLOSED' and l.result is not null
                      and i.count_date between (p_start + interval '3 months')::date and (p_end + interval '3 months')::date)
  having count(*) > 0
  union all
  -- Pas trouvé la dernière fois qu'on l'a cherché, et toujours au registre.
  select 'ASSET_NOT_FOUND', false, count(*), min(a.asset_number)
  from public.assets a
  cross join lateral (select l.result from public.asset_inventory_lines l join public.asset_inventories i on i.id = l.inventory_id
                      where l.asset_id = a.id and i.status = 'CLOSED' and l.result is not null and i.count_date <= (p_end + interval '3 months')::date
                      order by i.count_date desc, l.counted_at desc limit 1) c
  where a.organization_id = p_org and a.status = 'ACTIVE' and a.acquisition_date <= p_end and c.result = 'MISSING'
  having count(*) > 0
$$;

create or replace function public.fiscal_year_checks(p_fiscal_year_id uuid)
returns table (code text, is_blocking boolean, items bigint, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query select * from app.accounting_year_checks(p_fiscal_year_id);
  return query select c.* from public.fiscal_years y cross join lateral app.asset_checks(y.organization_id, y.end_date) c
               where y.id = p_fiscal_year_id and y.status = 'OPEN';
  return query select c.* from public.fiscal_years y cross join lateral app.asset_inventory_checks(y.organization_id, y.start_date, y.end_date) c
               where y.id = p_fiscal_year_id and y.status = 'OPEN';
end;
$$;

create or replace function app.install_asset_template(p_org uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_model record;
  v_id    uuid;
begin
  for v_model in
    select * from (values
      ('Encaissement d''un bien vendu', 'Prix de vente d''un bien reçu en banque', 'BQ', '5211', '485'),
      -- Le tiroir a déjà reçu l'argent : il est passé en excédent de caisse à la clôture de la session.
      ('Bien vendu payé en espèces à la caisse', 'Une fois la caisse validée : l''excédent devient le prix de vente', 'OD', '75881', '485')) x (name, description, journal, debit, credit)
  loop
    v_id := null;
    insert into public.accounting_entry_templates (organization_id, name, journal_id, description)
    select p_org, v_model.name, j.id, v_model.description from public.accounting_journals j
    where j.organization_id = p_org and j.code = v_model.journal
      and (select count(*) from public.accounting_accounts a
           where a.organization_id = p_org and a.account_number in (v_model.debit, v_model.credit) and a.allows_posting and a.is_active) = 2
    on conflict do nothing returning id into v_id;
    insert into public.accounting_entry_template_lines (organization_id, template_id, line_number, account_id, side)
    select p_org, v_id, x.n, a.id, x.side from (values (1, v_model.debit, 'DEBIT'), (2, v_model.credit, 'CREDIT')) x (n, number, side)
    join public.accounting_accounts a on a.organization_id = p_org and a.account_number = x.number
    where v_id is not null;
  end loop;
end;
$$;
create or replace function app.install_asset_template_on_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.install_asset_template(new.organization_id);
  return null;
end;
$$;
create trigger install_zz_asset_template after insert on public.accounting_settings
  for each row execute function app.install_asset_template_on_start();
select app.install_asset_template(s.organization_id) from public.accounting_settings s;

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
             and p.proname in ('check_asset_recipient', 'guard_asset_inventory', 'asset_count_outdated', 'read_asset_inventory', 'lock_asset_count', 'asset_inventory_checks', 'install_asset_template',
                               'install_asset_template_on_start') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('start_asset_inventory', 'count_assets', 'add_asset_inventory_extra', 'remove_asset_inventory_extra', 'submit_asset_inventory',
                               'decide_asset_inventory', 'list_asset_inventories', 'get_asset_inventory', 'asset_last_counts', 'move_assets', 'request_assets_in_service',
                               'decide_asset_requests', 'asset_disposal_preview', 'asset_sale_receivable', 'asset_cancelled_purchases', 'asset_period_report') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
