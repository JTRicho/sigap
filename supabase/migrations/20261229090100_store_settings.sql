-- =============================================================================
-- SIGAP - Paramètres du magasin, livraison 1 (demande de Richo du 29/12/2026)
-- Le magasinier organise son magasin : emplacements codés, rangement de chaque lot, destinations,
-- et l'historique de ces réglages.
--   * Un emplacement (store_locations) est un magasin, une zone, un rayonnage, une étagère, un casier ou
--     une place précise. Son code complet assemble ceux de ses parents (MAG01-Z01-R001-E02). Un niveau
--     peut être sauté. Un emplacement se désactive, il ne s'efface pas.
--   * Un article a des emplacements prévus, dont un principal. Ce qui est vraiment rangé à chaque
--     endroit est la somme des mouvements du lot à cet endroit : rien n'est compté deux fois. Un mouvement
--     sans emplacement est du stock « à ranger » (tout ce qui est entré avant cette migration).
--   * Ranger ou déplacer un lot = deux mouvements liés, une sortie et une entrée de même quantité :
--     le total du lot ne change jamais.
--   * Les destinations sont les services de l'établissement (aucune deuxième liste). Le magasinier crée
--     et tient celles qui ne soignent pas ; l'administrateur garde les autres. La pharmacie reste à part.
-- Les unités, catégories, règles de lots, motifs, alertes et inventaires viennent dans les livraisons suivantes.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('store.manage_settings', 'store', 'manage_settings', 'Régler le magasin : emplacements, codes, destinations');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p
where r.code = 'MAGASINIER' and p.code = 'store.manage_settings';

-- -----------------------------------------------------------------------------
-- Justification d'un réglage, gardée dans le journal d'audit
-- -----------------------------------------------------------------------------
alter table public.audit_logs add column reason varchar(300);
comment on column public.audit_logs.reason is 'Justification donnée par la personne, quand l''opération en demande une.';

create or replace function app.set_audit_reason(p_reason text)
returns void
language sql
set search_path = ''
as $$ select set_config('sigap.audit_reason', coalesce(p_reason, ''), true) $$;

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
                                 record_id, old_values, new_values, changed_fields, ip_address, user_agent, reason)
  values (auth.uid(), p_organization_id, p_facility_id, p_action, p_module, p_table_name, p_record_id,
          p_old, p_new, v_changed,
          coalesce(app.request_header('x-real-ip'),
                   trim(split_part(app.request_header('x-forwarded-for'), ',', 1))),
          app.request_header('user-agent'), nullif(current_setting('sigap.audit_reason', true), ''));
end;
$$;

create index audit_logs_store_settings_idx on public.audit_logs (organization_id, occurred_at desc)
  where table_name in ('store_locations', 'store_code_rules', 'store_item_locations', 'services', 'store_items');

-- -----------------------------------------------------------------------------
-- Emplacements
-- -----------------------------------------------------------------------------
create table public.store_locations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  parent_id       uuid,
  -- 1 magasin ; 2 zone ; 3 rayonnage ; 4 étagère ; 5 casier ou bac ; 6 emplacement précis.
  level           integer      not null check (level between 1 and 6),
  code            varchar(12)  not null check (code ~ '^[A-Z0-9]+$'),
  -- Codes des parents et le sien, assemblés à la création : c'est lui qui est imprimé sur l'étiquette.
  full_code       varchar(100) not null,
  name            varchar(150) not null check (btrim(name) <> ''),
  description     varchar(300),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint store_locations_same_facility unique (id, facility_id),
  constraint store_locations_code_unique unique (facility_id, full_code),
  constraint store_locations_root check ((level = 1) = (parent_id is null)),
  constraint store_locations_parent foreign key (parent_id, facility_id) references public.store_locations (id, facility_id),
  constraint store_locations_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.store_locations is 'Emplacements du magasin, en arbre : magasin, zone, rayonnage, étagère, casier, emplacement.';
create index store_locations_parent_idx on public.store_locations (parent_id);

create table public.store_code_rules (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        not null,
  level           integer     not null check (level between 1 and 6),
  prefix          varchar(6)  not null check (prefix ~ '^[A-Z]+$'),
  digits          integer     not null check (digits between 1 and 6),
  -- Ce qui sépare ce code de celui du parent ; vide : collé.
  separator       varchar(1)  not null default '-' check (separator in ('', '-', '.', '/', '_')),
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  constraint store_code_rules_unique unique (facility_id, level),
  constraint store_code_rules_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.store_code_rules is 'Comment SIGAP propose le code d''un nouvel emplacement, par niveau. Sans ligne : la règle de départ. Un code déjà donné ne change pas.';

create table public.store_item_locations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        not null,
  item_id         uuid        not null,
  location_id     uuid        not null,
  is_primary      boolean     not null default false,
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  constraint store_item_locations_unique unique (item_id, location_id),
  constraint store_item_locations_item foreign key (item_id, organization_id) references public.store_items (id, organization_id),
  constraint store_item_locations_location foreign key (location_id, facility_id) references public.store_locations (id, facility_id),
  constraint store_item_locations_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.store_item_locations is 'Emplacements prévus d''un article dans un établissement ; le principal est proposé à chaque entrée.';
create unique index store_item_locations_primary on public.store_item_locations (facility_id, item_id) where is_primary;
create index store_item_locations_location_idx on public.store_item_locations (location_id);

create trigger a_capitalize before insert or update on public.store_locations
  for each row execute function app.capitalize_columns('name');

-- -----------------------------------------------------------------------------
-- Mouvements : à quel endroit
-- -----------------------------------------------------------------------------
alter table public.store_movements
  add column location_id uuid,
  -- L'entrée d'un déplacement désigne sa sortie.
  add column moved_from_id uuid unique references public.store_movements (id),
  add constraint store_movements_location foreign key (location_id, facility_id) references public.store_locations (id, facility_id),
  drop constraint store_movements_movement_type_check,
  drop constraint store_movements_sign,
  drop constraint store_movements_reason,
  -- MOVE_OUT et MOVE_IN : rangement ou déplacement dans le magasin.
  add constraint store_movements_movement_type_check
    check (movement_type in ('RECEIPT', 'RECEIPT_CANCEL', 'ISSUE_SERVICE', 'TRANSFER_PHARMACY',
                             'TRANSFER_REFUSED', 'LOSS', 'DAMAGE', 'EXPIRY', 'ISSUE_CANCEL', 'EXIT_CANCEL', 'MOVE_OUT', 'MOVE_IN')),
  add constraint store_movements_sign
    check ((movement_type in ('RECEIPT', 'TRANSFER_REFUSED', 'ISSUE_CANCEL', 'EXIT_CANCEL', 'MOVE_IN')) = (quantity > 0)),
  add constraint store_movements_reason
    check (movement_type in ('RECEIPT', 'ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'EXPIRY', 'MOVE_OUT', 'MOVE_IN') or btrim(coalesce(reason, '')) <> ''),
  add constraint store_movements_move
    check ((movement_type = 'MOVE_IN') = (moved_from_id is not null) and (movement_type <> 'MOVE_IN' or location_id is not null));
comment on column public.store_movements.location_id is 'Emplacement où l''article entre ou d''où il sort ; vide : pas encore rangé.';
create index store_movements_location_idx on public.store_movements (location_id) where location_id is not null;

-- Où est chaque lot : la somme de ses mouvements à chaque endroit.
create view app.store_lot_places as
  select m.lot_id, m.location_id, sum(m.quantity)::integer as quantity
  from public.store_movements m group by m.lot_id, m.location_id having sum(m.quantity) > 0;
revoke all on app.store_lot_places from public, anon, authenticated, service_role;

create or replace function app.apply_store_movement()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_lot      public.store_lots;
  v_total    bigint;
  v_received bigint;
begin
  select l.* into v_lot from public.store_lots l where l.id = new.lot_id for update;
  select coalesce(sum(m.quantity), 0),
         coalesce(sum(m.quantity) filter (where m.movement_type in ('RECEIPT', 'RECEIPT_CANCEL')), 0)
    into v_total, v_received
  from public.store_movements m where m.lot_id = new.lot_id;
  if new.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY') and not app.store_lot_usable(v_lot) then
    raise exception 'Ce lot est bloqué, rappelé ou périmé : il ne sort pas du magasin.' using errcode = '22023';
  end if;
  if v_total < 0 then
    raise exception 'Stock insuffisant : il ne reste que % dans ce lot.', v_lot.quantity_available using errcode = '22023';
  end if;
  if new.quantity < 0 and (select sum(m.quantity) from public.store_movements m
                           where m.lot_id = new.lot_id and m.location_id is not distinct from new.location_id) < 0 then
    raise exception 'Stock insuffisant à cet emplacement pour ce lot.' using errcode = '22023';
  end if;
  -- Une instruction écrit les deux moitiés d'un déplacement : ici, elles sont déjà toutes les deux là.
  if new.movement_type in ('MOVE_OUT', 'MOVE_IN') and exists (
       select 1 from public.store_movements o left join public.store_movements i on i.moved_from_id = o.id
       where o.id = coalesce(new.moved_from_id, new.id)
         and (o.movement_type, i.lot_id, i.quantity) is distinct from ('MOVE_OUT', o.lot_id, -o.quantity)) then
    raise exception 'Un déplacement sort et entre la même quantité du même lot.' using errcode = '22023';
  end if;
  update public.store_lots set quantity_available = v_total, quantity_received = v_received where id = new.lot_id;
  return null;
end;
$$;

create or replace function app.guard_store()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[];
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Les données du magasin ne s''effacent pas (retirez l''article, ou faites l''opération inverse).' using errcode = '22023';
  end if;
  v_free := case tg_table_name
    when 'store_receipts' then case when to_jsonb(old) ->> 'cancelled_at' is null then array['cancelled_at', 'cancelled_by', 'cancel_reason'] end
    when 'store_lots' then array['quantity_received', 'quantity_available', 'blocked_at', 'blocked_by', 'block_reason', 'updated_at', 'updated_by']
      || case when current_setting('sigap.store_lot_correction', true) = 'on' then array['batch_number', 'expiry_date', 'correction_reason'] else array[]::text[] end
    when 'store_requests' then array['status', 'ended_at', 'ended_by', 'end_reason', 'updated_at', 'updated_by']
    -- Un article décrit en toutes lettres se rattache une fois à un article du magasin.
    when 'store_request_items' then array['quantity_served', 'updated_at', 'updated_by']
      || case when to_jsonb(old) ->> 'item_id' is null then array['item_id', 'description', 'unit_label', 'quantity_requested', 'note'] else array[]::text[] end
    when 'store_handovers' then case when to_jsonb(old) ->> 'status' = 'IN_TRANSIT' then array['status', 'received_by', 'received_at', 'cancelled_at', 'cancelled_by', 'cancel_reason']
                                      when to_jsonb(old) ->> 'status' = 'RECEIVED' and to_jsonb(new) ->> 'status' = 'CANCELLED'
                                      then array['status', 'cancelled_at', 'cancelled_by', 'cancel_reason'] end
    when 'store_items' then array['name', 'category', 'unit_label', 'purchase_unit', 'units_per_purchase_unit', 'critical_level', 'maximum_level',
                                  'notes', 'status', 'status_reason', 'updated_at', 'updated_by']
    when 'store_locations' then array['parent_id', 'level', 'code', 'full_code', 'name', 'description', 'is_active', 'updated_at', 'updated_by']
    when 'store_code_rules' then array['prefix', 'digits', 'separator', 'updated_at', 'updated_by']
  end;
  if (to_jsonb(new) - coalesce(v_free, array[]::text[])) <> (to_jsonb(old) - coalesce(v_free, array[]::text[])) then
    raise exception 'Cette donnée du magasin ne se modifie pas : faites l''opération inverse.' using errcode = '22023';
  end if;
  if tg_table_name = 'store_lots' then
    if (new.quantity_available, new.quantity_received) is distinct from (old.quantity_available, old.quantity_received)
       and (new.quantity_available, new.quantity_received)
           <> (select coalesce(sum(m.quantity), 0)::integer,
                                    coalesce(sum(m.quantity) filter (where m.movement_type in ('RECEIPT', 'RECEIPT_CANCEL')), 0)::integer
                             from public.store_movements m where m.lot_id = old.id) then
      raise exception 'La quantité d''un lot ne change que par un mouvement de stock.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'store_request_items' then
    if new.quantity_served <> old.quantity_served
       and new.quantity_served <> (select coalesce(-sum(m.quantity), 0) from public.store_movements m where m.request_item_id = old.id) then
      raise exception 'La quantité servie ne change que par une remise.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'store_items' then
    -- Une fiche déjà utilisée garde son unité : le stock et les demandes sont comptés dedans.
    if new.unit_label <> old.unit_label
       and (exists (select 1 from public.store_lots l where l.item_id = old.id)
            or exists (select 1 from public.store_request_items i where i.item_id = old.id)) then
      raise exception '« % » a déjà des mouvements ou des demandes au magasin : son unité ne change plus. Retirez cet article et créez-en un autre.', old.name
        using errcode = '22023';
    end if;
  elsif tg_table_name = 'store_locations' then
    if (new.parent_id, new.level, new.code) is distinct from (old.parent_id, old.level, old.code)
       and (exists (select 1 from public.store_locations l where l.parent_id = old.id)
            or exists (select 1 from public.store_movements m where m.location_id = old.id)) then
      raise exception 'L''emplacement % a déjà servi : son code, son type et sa place ne changent plus.', old.full_code using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['store_locations', 'store_code_rules', 'store_item_locations'] loop
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''store'')', t);
    -- Un emplacement prévu se retire : seul le journal garde sa trace.
    if t <> 'store_item_locations' then
      execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_store()', t);
      execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
    end if;
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_store()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
                      using (organization_id = (select app.current_organization_id()) and app.has_permission(''store.view'', facility_id))', t || '_select', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Destinations : les services de l'établissement
-- -----------------------------------------------------------------------------
alter table public.services
  add column manager_id uuid references public.profiles (id),
  add column store_destination boolean not null default true,
  add column store_managed boolean not null default false;
comment on column public.services.manager_id is 'Responsable du service, facultatif.';
comment on column public.services.store_destination is 'Le service peut demander au magasin.';
-- Le responsable est quelqu'un de l'établissement, même quand l'administrateur écrit directement dans la table.
create or replace function app.check_service_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p join public.facilities f on f.organization_id = p.organization_id
                 where p.id = new.manager_id and f.id = new.facility_id) then
    raise exception 'Choisissez le responsable dans la liste.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_manager before insert or update of manager_id on public.services
  for each row when (new.manager_id is not null) execute function app.check_service_manager();
comment on column public.services.store_managed is 'Destination qui ne soigne pas, créée par le magasinier : le magasinier la tient. Les autres services sont tenus par l''administrateur.';

-- =============================================================================
-- Outils internes
-- =============================================================================
create or replace function app.check_store_settings_right(p_facility_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('store.manage_settings', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de régler le magasin de cet établissement.' using errcode = '42501';
  end if;
  return app.current_organization_id();
end;
$$;

-- Emplacement où l'on range : actif, du même établissement. Verrouillé, il ne se désactive pas pendant l'opération.
create or replace function app.store_open_location(p_facility_id uuid, p_location_id uuid, p_label text default null)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_row public.store_locations;
begin
  if p_location_id is null then
    return null;
  end if;
  select l.* into v_row from public.store_locations l where l.id = p_location_id and l.facility_id = p_facility_id for share;
  if v_row.id is null then
    raise exception '%cet emplacement est introuvable.', coalesce(p_label || ' : ', '') using errcode = '22023';
  end if;
  if not v_row.is_active then
    raise exception '%l''emplacement % est désactivé. Choisissez-en un autre.', coalesce(p_label || ' : ', ''), v_row.full_code using errcode = '22023';
  end if;
  return v_row.id;
end;
$$;

-- Ce qui revient au magasin retourne d'où il était sorti ; si l'endroit a été désactivé depuis, il est à ranger.
create or replace function app.store_return_location(p_location_id uuid)
returns uuid
language sql
set search_path = ''
as $$ select l.id from public.store_locations l where l.id = p_location_id and l.is_active for share $$;

-- Règle de code d'un niveau : celle de l'établissement, sinon celle de départ.
create or replace function app.store_code_rule(p_facility_id uuid, p_level integer)
returns table (prefix varchar, digits integer, separator varchar)
language sql
stable
set search_path = ''
as $$
  select coalesce(r.prefix, d.prefix), coalesce(r.digits, d.digits), coalesce(r.separator, '-')
  from (values (1, 'MAG'::varchar, 2), (2, 'Z', 2), (3, 'R', 3), (4, 'E', 2), (5, 'C', 2), (6, 'P', 2)) as d (level, prefix, digits)
  left join public.store_code_rules r on r.facility_id = p_facility_id and r.level = d.level
  where d.level = p_level
$$;

create or replace function app.store_full_code(p_facility_id uuid, p_parent_id uuid, p_level integer, p_code text)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select p.full_code || (select r.separator from app.store_code_rule(p_facility_id, p_level) r)
                   from public.store_locations p where p.id = p_parent_id), '') || p_code
$$;

-- Le numéro qui suit le plus grand déjà donné au même endroit, dans la règle du niveau.
create or replace function app.next_store_code(p_facility_id uuid, p_parent_id uuid, p_level integer)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_rule record;
  v_n    integer;
  v_code text;
begin
  select * into v_rule from app.store_code_rule(p_facility_id, p_level);
  select coalesce(max(substring(l.code from length(v_rule.prefix) + 1)::integer), 0) + 1 into v_n
  from public.store_locations l
  where l.facility_id = p_facility_id and l.parent_id is not distinct from p_parent_id and l.level = p_level
    and l.code ~ ('^' || v_rule.prefix || '[0-9]{1,6}$');
  loop
    v_code := v_rule.prefix || lpad(v_n::text, greatest(v_rule.digits, length(v_n::text)), '0');
    exit when not exists (select 1 from public.store_locations l
                          where l.facility_id = p_facility_id and l.full_code = app.store_full_code(p_facility_id, p_parent_id, p_level, v_code));
    v_n := v_n + 1;
  end loop;
  return v_code;
end;
$$;

-- =============================================================================
-- Emplacements : création, désactivation, règles de codes
-- =============================================================================
create or replace function public.next_store_location_code(p_facility_id uuid, p_parent_id uuid, p_level integer)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.check_store_settings_right(p_facility_id);
  if p_level is null or p_level not between 1 and 6
     or (p_parent_id is not null and not exists (select 1 from public.store_locations l where l.id = p_parent_id and l.facility_id = p_facility_id)) then
    raise exception 'Choisissez le niveau et l''emplacement qui le contient.' using errcode = '22023';
  end if;
  return app.next_store_code(p_facility_id, p_parent_id, p_level);
end;
$$;
comment on function public.next_store_location_code is 'Code que SIGAP propose pour un nouvel emplacement (store.manage_settings).';

-- save_store_location : p_code vide = le prochain code de la règle. Le niveau, le parent et le code ne changent plus dès
-- que l'emplacement contient d'autres emplacements ou a servi (étiquettes, historique). p_level vide en modification :
-- le niveau et le parent restent.
create or replace function public.save_store_location(
  p_facility_id         uuid,
  p_id                  uuid,
  p_parent_id           uuid,
  p_level               integer,
  p_code                text,
  p_name                text,
  p_description         text default null,
  p_expected_updated_at timestamptz default null
)
returns public.store_locations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_store_settings_right(p_facility_id);
  v_code   text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  v_name   text := app.optional_text(p_name, 150, 'Désignation');
  v_desc   text := app.optional_text(p_description, 300, 'Description');
  v_parent public.store_locations;
  v_row    public.store_locations;
  v_other  public.store_locations;
  v_full   text;
  v_moved  boolean;
begin
  if v_name is null then
    raise exception 'Donnez une désignation à cet emplacement.' using errcode = '22023';
  end if;
  if v_code <> '' and v_code !~ '^[A-Z0-9]{1,12}$' then
    raise exception 'Code : de 1 à 12 lettres sans accent ou chiffres, sans tiret ni espace.' using errcode = '22023';
  end if;
  -- Un seul à la fois : deux créations simultanées ne reçoivent pas le même numéro.
  perform pg_advisory_xact_lock(hashtextextended('store_locations:' || p_facility_id::text, 0));

  if p_id is not null then
    select l.* into v_row from public.store_locations l where l.id = p_id and l.facility_id = p_facility_id for update;
    if v_row.id is null then
      raise exception 'Cet emplacement est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Cet emplacement a été modifié entre-temps. Rechargez la page.' using errcode = '40001';
    end if;
  end if;
  v_moved := p_id is not null and p_level is not null
             and (p_level, p_parent_id) is distinct from (v_row.level::integer, v_row.parent_id);

  if p_id is null or v_moved then
    if p_level is null or p_level not between 1 and 6 then
      raise exception 'Choisissez le niveau : magasin, zone, rayonnage, étagère, casier ou emplacement.' using errcode = '22023';
    end if;
    if (p_level = 1) <> (p_parent_id is null) then
      raise exception 'Un magasin est au sommet ; tout autre emplacement se trouve dans un magasin.' using errcode = '22023';
    end if;
    if p_parent_id is not null then
      select l.* into v_parent from public.store_locations l
      where l.id = app.store_open_location(p_facility_id, p_parent_id, 'Emplacement parent');
      if v_parent.level >= p_level then
        raise exception 'Cet élément ne peut pas se trouver dans %.', v_parent.full_code using errcode = '22023';
      end if;
    end if;
  end if;

  if p_id is null then
    if v_code = '' then
      v_code := app.next_store_code(p_facility_id, p_parent_id, p_level);
    end if;
    v_full := app.store_full_code(p_facility_id, p_parent_id, p_level, v_code);
    insert into public.store_locations (organization_id, facility_id, parent_id, level, code, full_code, name, description)
    values (v_org, p_facility_id, p_parent_id, p_level, v_code, v_full, v_name, v_desc)
    returning * into v_row;
    return v_row;
  end if;

  if v_moved or (v_code <> '' and v_code <> v_row.code) then
    if exists (select 1 from public.store_locations l where l.parent_id = p_id)
       or exists (select 1 from public.store_movements m where m.location_id = p_id) then
      raise exception 'L''emplacement % a déjà servi : son code, son type et sa place ne changent plus. Désactivez cet emplacement et créez-en un autre.', v_row.full_code using errcode = '22023';
    end if;
    if v_moved then
      -- Un autre type ou une autre place : un nouveau code, sauf si on l'écrit.
      if v_code = '' or v_code = v_row.code then
        v_code := app.next_store_code(p_facility_id, p_parent_id, p_level);
      end if;
      v_row.full_code := app.store_full_code(p_facility_id, p_parent_id, p_level, v_code);
      v_row.level := p_level;
      v_row.parent_id := p_parent_id;
    else
      -- Le séparateur d'origine est gardé, même si la règle a changé depuis.
      v_row.full_code := left(v_row.full_code, length(v_row.full_code) - length(v_row.code)) || v_code;
    end if;
    v_row.code := v_code;
  end if;
  v_full := v_row.full_code;
  update public.store_locations set code = v_row.code, full_code = v_row.full_code, level = v_row.level, parent_id = v_row.parent_id,
         name = v_name, description = v_desc
  where id = p_id returning * into v_row;
  return v_row;
exception when unique_violation then
  select l.* into v_other from public.store_locations l where l.facility_id = p_facility_id and l.full_code = v_full;
  if v_other.id is null then
    raise exception 'Un emplacement porte déjà ce code.' using errcode = '23505';
  end if;
  raise exception 'Le code % est déjà celui de « % »%', v_full, v_other.name,
    case when v_other.is_active then '.' else ', désactivé. Vous pouvez le remettre en service.' end using errcode = '23505';
end;
$$;
comment on function public.save_store_location is 'Crée ou modifie un emplacement du magasin (store.manage_settings).';

create or replace function public.set_store_location_active(p_id uuid, p_active boolean, p_reason text, p_expected_updated_at timestamptz)
returns public.store_locations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_locations;
begin
  select l.* into v_row from public.store_locations l where l.id = p_id and l.organization_id = app.current_organization_id();
  if v_row.id is null then
    raise exception 'Cet emplacement est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_store_settings_right(v_row.facility_id);
  perform pg_advisory_xact_lock(hashtextextended('store_locations:' || v_row.facility_id::text, 0));
  select l.* into v_row from public.store_locations l where l.id = p_id for update;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet emplacement a été modifié entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if p_active is null or p_active = v_row.is_active then
    raise exception 'Cet emplacement a déjà cet état. Rechargez la page.' using errcode = '40001';
  end if;
  if p_active then
    perform app.store_open_location(v_row.facility_id, v_row.parent_id, 'Emplacement parent');
  else
    if v_reason is null then
      raise exception 'Indiquez pourquoi cet emplacement est désactivé.' using errcode = '22023';
    end if;
    if exists (select 1 from public.store_locations l where l.parent_id = p_id and l.is_active) then
      raise exception '% contient encore des emplacements actifs : désactivez-les d''abord.', v_row.full_code using errcode = '22023';
    end if;
    if exists (select 1 from app.store_lot_places p where p.location_id = p_id) then
      raise exception '% contient encore du stock : déplacez-le d''abord.', v_row.full_code using errcode = '22023';
    end if;
  end if;
  perform app.set_audit_reason(v_reason);
  update public.store_locations set is_active = p_active where id = p_id returning * into v_row;
  perform app.set_audit_reason(null);
  return v_row;
end;
$$;
comment on function public.set_store_location_active is 'Désactive un emplacement vide, ou le remet en service (store.manage_settings).';

-- Règles de codes en vigueur, celles de départ comprises.
create or replace function public.store_code_rules_in_use(p_facility_id uuid)
returns table (level integer, prefix varchar, digits integer, separator varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au magasin de cet établissement.' using errcode = '42501';
  end if;
  return query select g.n, r.prefix, r.digits, r.separator
  from generate_series(1, 6) as g (n) cross join lateral app.store_code_rule(p_facility_id, g.n) r order by g.n;
end;
$$;
comment on function public.store_code_rules_in_use is 'Règles de codes des emplacements, par niveau (store.view).';

-- p_rules = [{"level", "prefix", "digits", "separator"}]. Ne vaut que pour les prochains emplacements.
create or replace function public.save_store_code_rules(p_facility_id uuid, p_rules jsonb, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_store_settings_right(p_facility_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_rec    record;
  v_level  bigint;
  v_digits bigint;
  v_prefix text;
  v_sep    text;
begin
  if p_rules is null or jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) not between 1 and 6
     or exists (select 1 from jsonb_array_elements(p_rules) e where jsonb_typeof(e.value) <> 'object') then
    raise exception 'Règles de codes illisibles.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi les règles de codes changent.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('store_locations:' || p_facility_id::text, 0));
  perform app.set_audit_reason(v_reason);
  for v_rec in select e.value as rule from jsonb_array_elements(p_rules) e loop
    v_level := app.jsonb_int(v_rec.rule -> 'level');
    v_digits := app.jsonb_int(v_rec.rule -> 'digits');
    v_prefix := upper(btrim(coalesce(v_rec.rule ->> 'prefix', '')));
    v_sep := coalesce(v_rec.rule ->> 'separator', '');
    if v_level is null or v_level not between 1 and 6 then
      raise exception 'Règles de codes illisibles.' using errcode = '22023';
    end if;
    if v_prefix !~ '^[A-Z]{1,6}$' then
      raise exception 'Préfixe : de 1 à 6 lettres sans accent.' using errcode = '22023';
    end if;
    if v_digits is null or v_digits not between 1 and 6 then
      raise exception 'Nombre de chiffres : entre 1 et 6.' using errcode = '22023';
    end if;
    if v_sep not in ('', '-', '.', '/', '_') then
      raise exception 'Séparateur : tiret, point, barre, soulignement ou aucun.' using errcode = '22023';
    end if;
    continue when exists (select 1 from app.store_code_rule(p_facility_id, v_level::integer) r where (r.prefix, r.digits, r.separator) = (v_prefix, v_digits, v_sep));
    insert into public.store_code_rules (organization_id, facility_id, level, prefix, digits, separator)
    values (v_org, p_facility_id, v_level, v_prefix, v_digits, v_sep)
    on conflict (facility_id, level) do update set prefix = excluded.prefix, digits = excluded.digits, separator = excluded.separator;
  end loop;
  perform app.set_audit_reason(null);
end;
$$;
comment on function public.save_store_code_rules is 'Règle les codes proposés pour les prochains emplacements (store.manage_settings).';

-- =============================================================================
-- Rangement
-- =============================================================================
-- Emplacements prévus d'un article : le premier de la liste est le principal.
create or replace function public.save_store_item_locations(p_facility_id uuid, p_item_id uuid, p_location_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.check_store_catalog_right();
  v_ids uuid[] := coalesce(p_location_ids, array[]::uuid[]);
  v_id  uuid;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.manage_catalog', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de modifier les articles du magasin.' using errcode = '42501';
  end if;
  perform 1 from public.store_items i where i.id = p_item_id and i.organization_id = v_org for update;
  if not found then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  if cardinality(v_ids) > 10 or array_position(v_ids, null) is not null or (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
    raise exception 'Choisissez au plus 10 emplacements différents.' using errcode = '22023';
  end if;
  foreach v_id in array v_ids loop
    perform app.store_open_location(p_facility_id, v_id);
  end loop;
  delete from public.store_item_locations x where x.facility_id = p_facility_id and x.item_id = p_item_id and not x.location_id = any (v_ids);
  update public.store_item_locations x set is_primary = false
  where x.facility_id = p_facility_id and x.item_id = p_item_id and x.is_primary and x.location_id <> v_ids[1];
  insert into public.store_item_locations (organization_id, facility_id, item_id, location_id, is_primary)
  select v_org, p_facility_id, p_item_id, u.id, u.n = 1 from unnest(v_ids) with ordinality as u (id, n)
  on conflict (item_id, location_id) do nothing;
  update public.store_item_locations x set is_primary = true
  where x.facility_id = p_facility_id and x.item_id = p_item_id and x.location_id = v_ids[1] and not x.is_primary;
end;
$$;
comment on function public.save_store_item_locations is 'Emplacements prévus d''un article, le principal en premier (store.manage_catalog).';

-- Deux mouvements dans la même instruction : le total du lot ne bouge pas, même un instant.
create or replace function app.insert_store_move(p_lot public.store_lots, p_from uuid, p_to uuid, p_quantity integer, p_reason text, p_request_id uuid)
returns public.store_movements
language plpgsql
set search_path = ''
as $$
declare
  v_out uuid := gen_random_uuid();
  v_in  uuid := gen_random_uuid();
  v_row public.store_movements;
begin
  insert into public.store_movements (id, organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost,
                                      location_id, moved_from_id, reason, performed_by, request_id)
  values (v_out, p_lot.organization_id, p_lot.facility_id, p_lot.id, p_lot.item_id, 'MOVE_OUT', -p_quantity, p_lot.unit_cost,
          p_from, null, p_reason, auth.uid(), null),
         (v_in, p_lot.organization_id, p_lot.facility_id, p_lot.id, p_lot.item_id, 'MOVE_IN', p_quantity, p_lot.unit_cost,
          p_to, v_out, p_reason, auth.uid(), p_request_id);
  select m.* into v_row from public.store_movements m where m.id = v_in;
  return v_row;
end;
$$;

create or replace function public.move_store_lot(
  p_lot_id uuid, p_from_location_id uuid, p_to_location_id uuid, p_quantity integer, p_reason text default null, p_request_id uuid default null
)
returns public.store_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lot    public.store_lots := app.lock_store_lot(p_lot_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_here   integer;
  v_row    public.store_movements;
begin
  if p_request_id is not null then
    select m.* into v_row from public.store_movements m where m.organization_id = v_lot.organization_id and m.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.performed_by <> auth.uid() or v_row.lot_id <> p_lot_id or v_row.movement_type <> 'MOVE_IN'
         or v_row.location_id is distinct from p_to_location_id or v_row.quantity <> p_quantity
         or p_from_location_id is distinct from (select o.location_id from public.store_movements o where o.id = v_row.moved_from_id) then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if p_to_location_id is null then
    raise exception 'Choisissez où ranger ce lot.' using errcode = '22023';
  end if;
  if p_to_location_id = p_from_location_id then
    raise exception 'Ce lot est déjà à cet emplacement.' using errcode = '22023';
  end if;
  perform app.store_open_location(v_lot.facility_id, p_to_location_id);
  select p.quantity into v_here from app.store_lot_places p where p.lot_id = p_lot_id and p.location_id is not distinct from p_from_location_id;
  if p_quantity is null or p_quantity not between 1 and coalesce(v_here, 0) then
    raise exception 'Quantité à déplacer : entre 1 et ce qui se trouve à cet emplacement (%).', coalesce(v_here, 0) using errcode = '22023';
  end if;
  return app.insert_store_move(v_lot, p_from_location_id, p_to_location_id, p_quantity, v_reason, p_request_id);
end;
$$;
comment on function public.move_store_lot is
  'Range un lot, ou le déplace d''un emplacement à un autre ; son total ne change pas (store.manage_stock).';

-- Tout ce qui n'est pas encore rangé va à l'emplacement principal de son article. Renvoie le nombre de lots rangés.
create or replace function public.put_away_store_stock(p_facility_id uuid, p_item_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lot   public.store_lots;
  v_rec   record;
  v_qty   integer;
  v_count integer := 0;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.manage_stock', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de gérer le stock du magasin.' using errcode = '42501';
  end if;
  -- Mêmes verrous, dans le même ordre, qu'une remise en cours.
  perform app.lock_store_stock(p_facility_id, (select array_agg(distinct l.item_id) from public.store_lots l
    where l.facility_id = p_facility_id and l.quantity_available > 0 and (p_item_ids is null or l.item_id = any (p_item_ids))));
  for v_rec in
    select l.id, x.location_id from public.store_lots l
    join public.store_item_locations x on x.facility_id = l.facility_id and x.item_id = l.item_id and x.is_primary
    join public.store_locations p on p.id = x.location_id and p.is_active
    where l.facility_id = p_facility_id and l.quantity_available > 0 and (p_item_ids is null or l.item_id = any (p_item_ids))
      and exists (select 1 from app.store_lot_places u where u.lot_id = l.id and u.location_id is null)
    order by l.item_id, l.id
  loop
    select l.* into v_lot from public.store_lots l where l.id = v_rec.id for update;
    select u.quantity into v_qty from app.store_lot_places u where u.lot_id = v_rec.id and u.location_id is null;
    continue when v_qty is null;
    perform app.insert_store_move(v_lot, null, app.store_open_location(p_facility_id, v_rec.location_id), v_qty, null, null);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
comment on function public.put_away_store_stock is 'Range à l''emplacement principal tout ce qui ne l''est pas encore (store.manage_stock).';

-- Où se trouve chaque lot, dans l'ordre où il sortira : péremption, ancienneté, puis emplacement principal d'abord.
create or replace function public.store_item_places(p_facility_id uuid, p_item_ids uuid[])
returns table (item_id uuid, lot_id uuid, batch_number varchar, expiry_date date, usable boolean,
               location_id uuid, location_code varchar, location_name varchar, quantity integer, rank bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au magasin de cet établissement.' using errcode = '42501';
  end if;
  return query
  select l.item_id, l.id, l.batch_number, l.expiry_date, app.store_lot_usable(l), p.location_id, s.full_code, s.name, p.quantity,
         row_number() over (order by l.item_id, l.expiry_date nulls last, r.received_on, l.created_at, l.id, x.is_primary desc nulls last, s.full_code nulls last)
  from public.store_lots l
  join public.store_receipts r on r.id = l.receipt_id
  join app.store_lot_places p on p.lot_id = l.id
  left join public.store_locations s on s.id = p.location_id
  left join public.store_item_locations x on x.item_id = l.item_id and x.location_id = p.location_id
  where l.facility_id = p_facility_id and l.item_id = any (p_item_ids) and l.quantity_available > 0
  order by 10;
end;
$$;
comment on function public.store_item_places is 'Lots de quelques articles et leur emplacement, dans l''ordre de sortie (store.view).';

-- Contenu d'un emplacement, avec ce qu'il contient en dessous ; p_location_id vide = ce qui n'est pas rangé.
create or replace function public.store_location_contents(p_facility_id uuid, p_location_id uuid)
returns table (location_id uuid, location_code varchar, item_id uuid, item_name varchar, unit_label varchar, lot_id uuid, batch_number varchar,
               expiry_date date, usable boolean, quantity integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au magasin de cet établissement.' using errcode = '42501';
  end if;
  return query
  with recursive tree as (
    select s.id from public.store_locations s where s.id = p_location_id and s.facility_id = p_facility_id
    union all
    select s.id from public.store_locations s join tree t on s.parent_id = t.id
  )
  select p.location_id, s.full_code, i.id, i.name, i.unit_label, l.id, l.batch_number, l.expiry_date, app.store_lot_usable(l), p.quantity
  from public.store_lots l
  join app.store_lot_places p on p.lot_id = l.id
  join public.store_items i on i.id = l.item_id
  left join public.store_locations s on s.id = p.location_id
  where l.facility_id = p_facility_id and l.quantity_available > 0
    and case when p_location_id is null then p.location_id is null else p.location_id in (select t.id from tree t) end
  order by s.full_code, i.name, l.expiry_date nulls last, l.created_at;
end;
$$;
comment on function public.store_location_contents is 'Lots rangés à un emplacement et en dessous, ou pas encore rangés (store.view).';

-- Nombre d'articles à chaque emplacement ; location_id vide = à ranger.
create or replace function public.store_location_counts(p_facility_id uuid)
returns table (location_id uuid, item_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au magasin de cet établissement.' using errcode = '42501';
  end if;
  return query
  select p.location_id, count(distinct l.item_id)
  from public.store_lots l join app.store_lot_places p on p.lot_id = l.id
  where l.facility_id = p_facility_id and l.quantity_available > 0 group by p.location_id;
end;
$$;
comment on function public.store_location_counts is 'Nombre d''articles rangés à chaque emplacement (store.view).';

-- =============================================================================
-- Destinations
-- =============================================================================
-- Le magasinier : seulement les destinations qui ne soignent pas et qu'il tient. L'administrateur : toutes.
create or replace function app.check_store_destination_right(p_facility_id uuid, p_service_type text, p_managed boolean)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('store.manage_settings', p_facility_id) or app.has_permission('admin.manage_settings', p_facility_id)) then
    raise exception 'Vous n''avez pas le droit de régler les destinations de cet établissement.' using errcode = '42501';
  end if;
  if not app.has_permission('admin.manage_settings', p_facility_id)
     and (not p_managed or p_service_type not in ('ADMINISTRATIVE', 'LOGISTICS', 'FINANCIAL')) then
    raise exception 'Ce service est tenu par l''administrateur : demandez-lui ce changement.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.save_store_destination(
  p_facility_id         uuid,
  p_id                  uuid,
  p_code                text,
  p_name                text,
  p_service_type        text,
  p_description         text default null,
  p_manager_id          uuid default null,
  p_expected_updated_at timestamptz default null
)
returns public.services
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(app.optional_text(p_code, 30, 'Code'));
  v_name text := app.optional_text(p_name, 200, 'Désignation');
  v_desc text := app.optional_text(p_description, 300, 'Description');
  v_row  public.services;
begin
  if p_service_type is null or p_service_type not in ('MEDICAL', 'SURGICAL', 'DIAGNOSTIC', 'ADMINISTRATIVE', 'LOGISTICS', 'FINANCIAL', 'OTHER') then
    raise exception 'Choisissez le type de la destination.' using errcode = '22023';
  end if;
  perform app.check_store_destination_right(p_facility_id, p_service_type, true);
  if v_name is null then
    raise exception 'Donnez une désignation à cette destination.' using errcode = '22023';
  end if;
  if v_code is not null and v_code !~ '^[A-Z0-9][A-Z0-9_-]*$' then
    raise exception 'Code : lettres sans accent, chiffres et tirets seulement.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('store_destinations:' || p_facility_id::text, 0));
  if p_id is not null then
    select s.* into v_row from public.services s where s.id = p_id and s.facility_id = p_facility_id for update;
    if v_row.id is null then
      raise exception 'Cette destination est introuvable.' using errcode = 'P0002';
    end if;
    perform app.check_store_destination_right(p_facility_id, v_row.service_type, v_row.store_managed);
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Cette destination a été modifiée entre-temps. Rechargez la page.' using errcode = '40001';
    end if;
  end if;
  if p_manager_id is not null and p_manager_id is distinct from v_row.manager_id
     and not exists (select 1 from public.profiles p where p.id = p_manager_id and p.organization_id = app.current_organization_id() and p.status = 'ACTIVE') then
    raise exception 'Choisissez le responsable dans la liste.' using errcode = '22023';
  end if;
  if exists (select 1 from public.services s where s.facility_id = p_facility_id and s.id is distinct from p_id and lower(btrim(s.name)) = lower(v_name) and s.is_active) then
    raise exception 'Une destination porte déjà ce nom.' using errcode = '23505';
  end if;
  if exists (select 1 from public.services s where s.facility_id = p_facility_id and s.id is distinct from p_id and not s.is_active
                                                and (lower(btrim(s.name)) = lower(v_name) or s.code = v_code)) then
    raise exception 'Une destination avec ce nom ou ce code a été fermée par l''administrateur. Demandez-lui de la rouvrir, ou choisissez-en un autre.' using errcode = '23505';
  end if;
  if p_id is null then
    if v_code is null then
      select 'DEST' || case when n < 10 then '0' else '' end || n into v_code from (
        select coalesce(max(substring(s.code from 5)::integer), 0) + 1 as n
        from public.services s where s.facility_id = p_facility_id and s.code ~ '^DEST[0-9]{1,6}$') x;
    end if;
    insert into public.services (facility_id, code, name, service_type, description, manager_id, store_managed)
    values (p_facility_id, v_code, v_name, p_service_type, v_desc, p_manager_id, not app.has_permission('admin.manage_settings', p_facility_id))
    returning * into v_row;
  else
    update public.services
       set code = coalesce(v_code, code), name = v_name, service_type = p_service_type, description = v_desc, manager_id = p_manager_id,
           store_managed = store_managed and p_service_type in ('ADMINISTRATIVE', 'LOGISTICS', 'FINANCIAL')
     where id = p_id returning * into v_row;
  end if;
  return v_row;
exception when unique_violation then
  raise exception '%', case when sqlerrm like 'Une destination%' then sqlerrm else 'Une destination porte déjà ce code.' end using errcode = '23505';
end;
$$;
comment on function public.save_store_destination is
  'Crée ou modifie une destination : le magasinier celles qui ne soignent pas (store.manage_settings), l''administrateur toutes (admin.manage_settings).';

create or replace function public.set_store_destination_active(p_id uuid, p_active boolean, p_reason text, p_expected_updated_at timestamptz)
returns public.services
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.services;
begin
  select s.* into v_row from public.services s where s.id = p_id and s.facility_id in (select app.current_facility_ids()) for update;
  if v_row.id is null then
    raise exception 'Cette destination est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_store_destination_right(v_row.facility_id, v_row.service_type, v_row.store_managed);
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at or p_active is null or p_active = v_row.store_destination then
    raise exception 'Cette destination a été modifiée entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if not p_active and v_reason is null then
    raise exception 'Indiquez pourquoi cette destination est désactivée.' using errcode = '22023';
  end if;
  perform app.set_audit_reason(v_reason);
  update public.services set store_destination = p_active where id = p_id returning * into v_row;
  perform app.set_audit_reason(null);
  return v_row;
end;
$$;
comment on function public.set_store_destination_active is
  'Ouvre ou ferme une destination aux demandes ; les demandes déjà faites restent (store.manage_settings ou admin.manage_settings).';

create or replace function public.submit_store_request(
  p_facility_id uuid,
  p_destination text,
  p_reason      text,
  p_lines       jsonb,
  p_service_id  uuid default null,
  p_priority    text default 'NORMAL',
  p_request_id  uuid default null
)
returns public.store_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_reason text := app.optional_text(p_reason, 500, 'Motif de la demande');
  v_row    public.store_requests;
  v_rec    record;
  v_label  text;
  v_item   public.store_items;
  v_id     uuid;
  v_desc   text;
  v_unit   text;
  v_qty    bigint;
begin
  if p_destination is null or p_destination not in ('SERVICE', 'PHARMACY') then
    raise exception 'La demande est pour un service ou pour la pharmacie.' using errcode = '22023';
  end if;
  if v_org is null or auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission(case p_destination when 'PHARMACY' then 'pharmacy.manage_stock' else 'store.request' end, p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander au magasin de cet établissement.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('store_request:' || p_request_id::text, 0));
    select r.* into v_row from public.store_requests r where r.organization_id = v_org and r.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.requested_by <> auth.uid() or v_row.facility_id <> p_facility_id then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if p_destination = 'SERVICE' and not exists (select 1 from public.services s where s.id = p_service_id and s.facility_id = p_facility_id
                                               and s.is_active and s.store_destination) then
    raise exception 'Choisissez le service qui demande.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la demande.' using errcode = '22023';
  end if;
  if p_priority is null or p_priority not in ('NORMAL', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'Une demande contient de 1 à 50 articles.' using errcode = '22023';
  end if;
  insert into public.store_requests (organization_id, facility_id, destination, service_id, requested_by, priority, reason, request_id)
  values (v_org, p_facility_id, p_destination, case when p_destination = 'SERVICE' then p_service_id end, auth.uid(), p_priority, v_reason, p_request_id)
  returning * into v_row;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    v_item := null;
    v_id := app.json_uuid(v_rec.line, 'item_id', v_label || ' : article');
    if v_id is not null then
      select i.* into v_item from public.store_items i where i.id = v_id and i.organization_id = v_org for share;
      if v_item.id is null or v_item.status <> 'ACTIVE' then
        raise exception '% : choisissez un article du magasin.', v_label using errcode = '22023';
      end if;
      if (v_item.kind = 'MEDICAL') <> (p_destination = 'PHARMACY') then
        raise exception '% : %', format('Ligne %s (%s)', v_rec.n, v_item.name),
          case when v_item.kind = 'MEDICAL' then 'un produit médical se demande à la pharmacie, pas au magasin.'
               else 'la pharmacie se réapprovisionne en produits médicaux ; demandez les fournitures pour votre service.' end
          using errcode = '22023';
      end if;
      if exists (select 1 from public.store_request_items x where x.store_request_id = v_row.id and x.item_id = v_id) then
        raise exception 'Ligne % (%) : cet article figure deux fois.', v_rec.n, v_item.name using errcode = '22023';
      end if;
      v_desc := v_item.name;
      v_unit := v_item.unit_label;
    else
      if p_destination = 'PHARMACY' then
        raise exception '% : choisissez un produit de la pharmacie.', v_label using errcode = '22023';
      end if;
      v_desc := app.json_text(v_rec.line, 'description', 200, v_label || ' : article');
      v_unit := coalesce(app.json_text(v_rec.line, 'unit_label', 30, v_label || ' : unité'), 'pièce');
      if v_desc is null then
        raise exception '% : choisissez un article, ou décrivez celui qui n''est pas dans la liste.', v_label using errcode = '22023';
      end if;
    end if;
    v_qty := app.jsonb_int(v_rec.line -> 'quantity');
    if v_qty is null or v_qty not between 1 and 100000 then
      raise exception 'Ligne % (%) : la quantité est un nombre entier de 1 à 100 000.', v_rec.n, v_desc using errcode = '22023';
    end if;
    insert into public.store_request_items (organization_id, store_request_id, line_no, item_id, description, unit_label, quantity_requested, note)
    values (v_org, v_row.id, v_rec.n, v_item.id, v_desc, v_unit, v_qty, app.json_text(v_rec.line, 'note', 300, v_label || ' : précision'));
  end loop;
  perform app.emit_event('store.request_submitted', 'store_request', v_row.id, v_row.facility_id, jsonb_build_object('destination', p_destination));
  return v_row;
end;
$$;
comment on function public.submit_store_request is
  'Demande des fournitures pour un service (store.request) ou un réassort de la pharmacie (pharmacy.manage_stock) ; un article non stocké se décrit en toutes lettres.';

-- =============================================================================
-- Historique des réglages
-- =============================================================================
-- Une ligne par changement, avec les seuls champs utiles, en clair (responsable, emplacement).
create or replace function public.store_settings_history(
  p_facility_id uuid,
  p_section     text default null,
  p_search      text default null,
  p_from        date default null,
  p_to          date default null,
  p_before_id   bigint default null,
  p_limit       integer default 50
)
returns table (id bigint, occurred_at timestamptz, author varchar, section text, action varchar, label text, changes jsonb, reason varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org    uuid := app.check_store_settings_right(p_facility_id);
  v_search text := app.normalize_text(app.optional_text(p_search, 100, 'Recherche'));
begin
  if p_section is not null and p_section not in ('LOCATIONS', 'CODE_RULES', 'ITEM_LOCATIONS', 'DESTINATIONS', 'ITEMS') then
    raise exception 'Rubrique inconnue.' using errcode = '22023';
  end if;
  return query
  with logs as (
    -- La première fois qu'une règle de code change, l'ancienne valeur est celle de départ.
    select a.id, a.occurred_at, (case when a.table_name = 'store_code_rules' then 'UPDATE' else a.action end)::varchar as action, a.table_name, a.record_id,
           case when a.table_name = 'store_code_rules' and a.action = 'INSERT'
                then (select to_jsonb(r) from app.store_code_rule(null, (a.new_values ->> 'level')::integer) r) else a.old_values end as old_values,
           a.new_values, a.reason, coalesce(a.new_values, a.old_values) as v,
           coalesce(p.display_name, 'SIGAP') as author,
           case a.table_name when 'store_locations' then 'LOCATIONS' when 'store_code_rules' then 'CODE_RULES'
                             when 'store_item_locations' then 'ITEM_LOCATIONS' when 'services' then 'DESTINATIONS' else 'ITEMS' end as section
    from public.audit_logs a left join public.profiles p on p.id = a.user_id
    where a.organization_id = v_org
      and a.table_name in ('store_locations', 'store_code_rules', 'store_item_locations', 'services', 'store_items')
      and (a.facility_id = p_facility_id or a.table_name = 'store_items')
      and (p_before_id is null or a.id < p_before_id)
      -- Heure du Bénin.
      and (p_from is null or a.occurred_at >= p_from::timestamp at time zone 'Africa/Porto-Novo')
      and (p_to is null or a.occurred_at < (p_to + 1)::timestamp at time zone 'Africa/Porto-Novo')
  ), named as (
    select l.*, case l.section
             when 'LOCATIONS' then (l.v ->> 'full_code') || ' · ' || (l.v ->> 'name')
             when 'CODE_RULES' then l.v ->> 'level'
             when 'ITEM_LOCATIONS' then (select i.name from public.store_items i where i.id = (l.v ->> 'item_id')::uuid) || ' · '
                                        || (select s.full_code from public.store_locations s where s.id = (l.v ->> 'location_id')::uuid)
             when 'DESTINATIONS' then (l.v ->> 'code') || ' · ' || (l.v ->> 'name')
             else l.v ->> 'name' end as label
    from logs l where p_section is null or l.section = p_section
  )
  select n.id, n.occurred_at, n.author, n.section, n.action, n.label,
         (select coalesce(jsonb_agg(jsonb_build_object(
                   'field', f.key,
                   'before', case when f.key = 'manager_id' then (select to_jsonb(p.display_name) from public.profiles p where p.id = (n.old_values ->> f.key)::uuid and p.organization_id = v_org)
                                  else n.old_values -> f.key end,
                   'after', case when f.key = 'manager_id' then (select to_jsonb(p.display_name) from public.profiles p where p.id = (n.new_values ->> f.key)::uuid and p.organization_id = v_org)
                                 else n.new_values -> f.key end) order by f.rank), '[]'::jsonb)
          from unnest(case n.section
                 when 'LOCATIONS' then array['full_code', 'name', 'description', 'is_active']
                 when 'CODE_RULES' then array['prefix', 'digits', 'separator']
                 when 'ITEM_LOCATIONS' then array['is_primary']
                 when 'DESTINATIONS' then array['code', 'name', 'service_type', 'description', 'manager_id', 'store_destination', 'is_active']
                 else array['name', 'category', 'unit_label', 'purchase_unit', 'units_per_purchase_unit', 'critical_level', 'maximum_level',
                            'storage_location', 'notes', 'status', 'status_reason'] end) with ordinality as f (key, rank)
          where coalesce(n.old_values -> f.key, 'null'::jsonb) <> coalesce(n.new_values -> f.key, 'null'::jsonb)),
         n.reason
  from named n
  where (v_search = '' or strpos(app.normalize_text(n.label), v_search) > 0 or strpos(app.normalize_text(n.author), v_search) > 0)
  order by n.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
comment on function public.store_settings_history is
  'Réglages du magasin : qui, quand, quoi, avant, après et pourquoi (store.manage_settings).';


-- -----------------------------------------------------------------------------
-- Reprise : un magasin par établissement ; les textes « Emplacement » deviennent de vrais emplacements
-- -----------------------------------------------------------------------------
insert into public.store_locations (organization_id, facility_id, level, code, full_code, name)
select f.organization_id, f.id, 1, 'MAG01', 'MAG01', 'Magasin principal' from public.facilities f;

-- « Réserve… », « Zone… », « Salle… », « Local… » sont des zones, « Étagère… » des étagères, « Casier… » et « Bac… » des casiers ;
-- le reste, des rayonnages.
with places as (
  select f.id as facility_id, f.organization_id, min(btrim(i.storage_location)) as name,
         case when min(btrim(i.storage_location)) ~* '^(r[ée]serve|zone|salle|local)' then 2
              when min(btrim(i.storage_location)) ~* '^[ée]tag[èe]re' then 4
              when min(btrim(i.storage_location)) ~* '^(casier|bac)' then 5 else 3 end as level
  from public.store_items i join public.facilities f on f.organization_id = i.organization_id
  where btrim(coalesce(i.storage_location, '')) <> ''
  group by f.id, f.organization_id, lower(btrim(i.storage_location))
), coded as (
  select p.*, (array['Z', 'R', 'E', 'C'])[p.level - 1] || lpad((row_number() over w)::text, greatest(case p.level when 3 then 3 else 2 end, length((row_number() over w)::text)), '0') as code
  from places p window w as (partition by p.facility_id, p.level order by lower(p.name))
)
insert into public.store_locations (organization_id, facility_id, parent_id, level, code, full_code, name)
select c.organization_id, c.facility_id, m.id, c.level, c.code, 'MAG01-' || c.code, c.name
from coded c join public.store_locations m on m.facility_id = c.facility_id and m.level = 1;

insert into public.store_item_locations (organization_id, facility_id, item_id, location_id, is_primary)
select l.organization_id, l.facility_id, i.id, l.id, true
from public.store_items i join public.store_locations l
  on l.organization_id = i.organization_id and l.level > 1 and lower(l.name) = lower(btrim(i.storage_location));

drop function public.save_store_item(uuid, text, text, text, integer, integer, text, integer, text, text, text, text, timestamptz);
drop function public.set_store_item_levels(uuid, integer, integer, text, timestamptz);
alter table public.store_items drop column storage_location;

create or replace function public.save_store_item(
  p_id                      uuid,
  p_name                    text,
  p_category                text,
  p_unit_label              text,
  p_critical_level          integer default 0,
  p_maximum_level           integer default null,
  p_purchase_unit           text default null,
  p_units_per_purchase_unit integer default 1,
  p_notes                   text default null,
  p_status                  text default 'ACTIVE',
  p_status_reason           text default null,
  p_expected_updated_at     timestamptz default null
)
returns public.store_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_store_catalog_right();
  v_name   text := app.optional_text(p_name, 150, 'Nom de l''article');
  v_unit   text := app.optional_text(p_unit_label, 30, 'Unité');
  v_pack   text := app.optional_text(p_purchase_unit, 30, 'Conditionnement d''achat');
  v_reason text := app.optional_text(p_status_reason, 300, 'Motif');
  v_row    public.store_items;
begin
  if v_name is null or v_unit is null then
    raise exception 'Indiquez le nom de l''article et son unité (pièce, ramette, flacon…).' using errcode = '22023';
  end if;
  if p_category is null or p_category not in ('CLEANING', 'OFFICE', 'IT', 'LINEN', 'MAINTENANCE', 'OTHER') then
    raise exception 'Choisissez la catégorie de l''article.' using errcode = '22023';
  end if;
  perform app.check_store_levels(p_critical_level, p_maximum_level);
  if p_units_per_purchase_unit is null or p_units_per_purchase_unit not between 1 and 100000 then
    raise exception 'Nombre d''unités par conditionnement : entre 1 et 100 000.' using errcode = '22023';
  end if;
  if v_pack is null and p_units_per_purchase_unit <> 1 then
    raise exception 'Nommez le conditionnement d''achat (carton, boîte…).' using errcode = '22023';
  end if;
  if p_status is null or p_status not in ('ACTIVE', 'WITHDRAWN') then
    raise exception 'Statut : actif ou retiré.' using errcode = '22023';
  end if;
  if p_status = 'WITHDRAWN' and v_reason is null then
    raise exception 'Indiquez pourquoi cet article est retiré.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.store_items (organization_id, kind, category, name, unit_label, purchase_unit, units_per_purchase_unit,
                                    critical_level, maximum_level, notes, status, status_reason)
    values (v_org, 'GENERAL', p_category, v_name, v_unit, v_pack, p_units_per_purchase_unit, p_critical_level, p_maximum_level,
            app.optional_text(p_notes, 300, 'Remarques'),
            p_status, case when p_status <> 'ACTIVE' then v_reason end)
    returning * into v_row;
    return v_row;
  end if;
  select i.* into v_row from public.store_items i where i.id = p_id and i.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.kind <> 'GENERAL' then
    raise exception 'La fiche d''un produit médical est tenue par le pharmacien ; au magasin, seuls son seuil et son emplacement se règlent.'
      using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet article a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  update public.store_items
     set name = v_name, category = p_category, unit_label = v_unit, purchase_unit = v_pack,
         units_per_purchase_unit = p_units_per_purchase_unit, critical_level = p_critical_level, maximum_level = p_maximum_level,
         notes = app.optional_text(p_notes, 300, 'Remarques'), status = p_status,
         status_reason = case when p_status <> 'ACTIVE' then v_reason end
   where id = p_id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Un article porte déjà ce nom.' using errcode = '23505';
end;
$$;
comment on function public.save_store_item is 'Crée ou modifie la fiche d''une fourniture du magasin (store.manage_catalog).';

create or replace function public.set_store_item_levels(
  p_id uuid, p_critical_level integer, p_maximum_level integer, p_expected_updated_at timestamptz
)
returns public.store_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.check_store_catalog_right();
  v_row public.store_items;
begin
  perform app.check_store_levels(p_critical_level, p_maximum_level);
  select i.* into v_row from public.store_items i where i.id = p_id and i.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet article a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  update public.store_items
     set critical_level = p_critical_level, maximum_level = p_maximum_level
   where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_store_item_levels is 'Règle le seuil critique et le stock maximum d''un article, médical ou non (store.manage_catalog).';

-- =============================================================================
-- Les opérations du magasin tiennent compte de l'endroit
-- =============================================================================
create or replace function app.insert_store_receipt(
  p_facility_id          uuid,
  p_kind                 text,
  p_lines                jsonb,
  p_supplier_id          uuid,
  p_invoice_number       text,
  p_delivery_note_number text,
  p_received_on          date,
  p_notes                text,
  p_request_id           uuid,
  p_purchase_order_id    uuid
)
returns public.store_receipts
language plpgsql
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_today   date;
  v_on      date;
  v_row     public.store_receipts;
  v_rec     record;
  v_line    jsonb;
  v_label   text;
  v_item    public.store_items;
  v_lot     uuid;
  v_place   uuid;
  v_batch   text;
  v_expiry  date;
  v_qty     bigint;
  v_cost    numeric;
  v_medical boolean := false;
  v_twin    text;
  v_order   record;
  v_invoice text := app.optional_text(p_invoice_number, 50, 'Numéro de facture');
  v_note    text := app.optional_text(p_delivery_note_number, 50, 'Numéro du bon de livraison');
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.receive', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une entrée au magasin.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('store_receipt:' || p_request_id::text, 0));
    select r.* into v_row from public.store_receipts r where r.organization_id = v_org and r.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.received_by <> auth.uid() or v_row.facility_id <> p_facility_id
         or v_row.purchase_order_id is distinct from p_purchase_order_id then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  v_today := app.org_today(v_org);
  v_on := coalesce(p_received_on, v_today);
  if v_on > v_today or v_on < v_today - 90 then
    raise exception 'Date d''entrée : aujourd''hui ou dans les 90 derniers jours.' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('DELIVERY', 'OPENING') then
    raise exception 'Entrée : livraison d''un fournisseur ou stock de départ.' using errcode = '22023';
  end if;
  if p_kind = 'DELIVERY' and v_invoice is null and v_note is null then
    raise exception 'Indiquez la pièce qui justifie la livraison : numéro de facture ou de bon de livraison.' using errcode = '22023';
  end if;
  if p_kind = 'OPENING' and num_nonnulls(v_invoice, v_note) > 0 then
    raise exception 'Le stock de départ n''a ni facture ni bon de livraison.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Entrée invalide : la liste des articles est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Une entrée contient de 1 à 100 articles.' using errcode = '22023';
  end if;
  -- Ce qui a été commandé se reçoit même si le fournisseur ou la fourniture a été suspendu depuis (pas un produit médical).
  if p_purchase_order_id is null and (p_kind = 'DELIVERY' or p_supplier_id is not null) then
    perform app.check_purchase_supplier(v_org, p_supplier_id, 'GENERAL');
  end if;
  -- La même livraison n'entre pas deux fois, au magasin ou à la pharmacie.
  if v_invoice is not null or v_note is not null then
    perform pg_advisory_xact_lock(hashtextextended('store_delivery:' || p_supplier_id::text, 0));
    select x.receipt_number into v_twin from (
      select r.receipt_number from public.store_receipts r
      where r.facility_id = p_facility_id and r.supplier_id = p_supplier_id and r.cancelled_at is null
        and (lower(r.invoice_number), lower(r.delivery_note_number)) is not distinct from (lower(v_invoice), lower(v_note))
        -- Un même bon de livraison peut couvrir deux commandes.
        and (p_purchase_order_id is null or r.purchase_order_id is null or r.purchase_order_id = p_purchase_order_id)
      union all
      select r.receipt_number from public.pharmacy_receipts r
      where r.facility_id = p_facility_id and r.supplier_id = p_supplier_id and r.cancelled_at is null
        and (lower(r.invoice_number), lower(r.delivery_note_number)) is not distinct from (lower(v_invoice), lower(v_note))) x limit 1;
    if v_twin is not null then
      raise exception 'Cette livraison est déjà enregistrée (%). Si c''en est une autre, indiquez aussi son numéro de bon de livraison ; pour des unités gratuites, ajoutez « gratuit » à ce numéro.', v_twin
        using errcode = '22023';
    end if;
  end if;

  insert into public.store_receipts (organization_id, facility_id, kind, supplier_id, invoice_number, delivery_note_number,
                                     received_on, notes, received_by, request_id, purchase_order_id)
  values (v_org, p_facility_id, p_kind, p_supplier_id, v_invoice, v_note, v_on, app.optional_text(p_notes, 500, 'Remarques'),
          auth.uid(), p_request_id, p_purchase_order_id)
  returning * into v_row;

  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_line := v_rec.line;
    v_label := format('Ligne %s', coalesce(v_line ->> 'line', v_rec.n::text));
    if jsonb_typeof(v_line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    select i.* into v_item from public.store_items i
    where i.id = app.json_uuid(v_line, 'item_id', v_label || ' : article') and i.organization_id = v_org for share;
    if v_item.id is null then
      raise exception '% : choisissez un article du magasin.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', coalesce(v_line ->> 'line', v_rec.n::text), v_item.name);
    if v_item.status <> 'ACTIVE' and (p_purchase_order_id is null or v_item.kind = 'MEDICAL') then
      raise exception '% : cet article est suspendu ou retiré, il ne se reçoit plus.', v_label using errcode = '22023';
    end if;
    if v_item.kind = 'MEDICAL' and not v_medical then
      if p_supplier_id is null then
        raise exception '% : pour un produit médical, indiquez le fournisseur agréé qui l''a livré.', v_label using errcode = '22023';
      end if;
      perform app.check_purchase_supplier(v_org, p_supplier_id, 'HEALTH');
      v_medical := true;
    end if;

    -- Le stock de départ se note avant tout le reste ; ensuite, il cacherait un manquant.
    if p_kind = 'OPENING' and exists (
         select 1 from public.store_movements m join public.store_lots l on l.id = m.lot_id join public.store_receipts r on r.id = l.receipt_id
         where m.facility_id = p_facility_id and m.item_id = v_item.id and r.cancelled_at is null and (r.kind = 'DELIVERY' or m.movement_type not in ('RECEIPT', 'MOVE_OUT', 'MOVE_IN'))) then
      raise exception '% : cet article a déjà des livraisons ou des sorties, son stock de départ ne se note plus.', v_label using errcode = '22023';
    end if;

    -- Un article commandé se reçoit sur sa commande, sinon elle resterait à livrer.
    if p_kind = 'DELIVERY' and p_purchase_order_id is null then
      select o.order_number, o.status into v_order
      from public.purchase_orders o join public.purchase_order_items oi on oi.purchase_order_id = o.id
      where o.facility_id = p_facility_id and o.supplier_id = p_supplier_id and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED') and oi.store_item_id = v_item.id
        and app.purchase_item_received(oi.id) < oi.quantity::bigint * oi.units_per_unit
      order by o.ordered_at limit 1;
      if v_order.status = 'ISSUED' then
        raise exception '% : la commande % de ce fournisseur attend cet article. Notez la livraison depuis cette commande.', v_label, v_order.order_number
          using errcode = '22023';
      elsif v_order.status is not null then
        raise exception '% : la commande % de ce fournisseur comprend cet article et n''est pas encore signée. Prévenez le directeur financier : la livraison se note une fois le bon signé.',
          v_label, v_order.order_number using errcode = '22023';
      end if;
    end if;

    v_batch := upper(app.clean_text(app.json_text(v_line, 'batch_number', 50, v_label || ' : numéro de lot')));
    if v_item.kind = 'MEDICAL' and v_batch is null then
      raise exception '% : numéro de lot obligatoire.', v_label using errcode = '22023';
    end if;
    v_expiry := app.parse_expiry_date(v_line ->> 'expiry_date');
    if v_expiry is null and (v_item.kind = 'MEDICAL' or btrim(coalesce(v_line ->> 'expiry_date', '')) <> '') then
      raise exception '% : date de péremption%, au format 31/03/2028 ou 03/2028.', v_label,
        case when v_item.kind = 'MEDICAL' then ' obligatoire' else ' illisible' end using errcode = '22023';
    end if;
    if v_expiry < v_today then
      raise exception '% : cet article est périmé, il n''entre pas en stock.', v_label using errcode = '22023';
    end if;
    if v_expiry > v_today + 3653 then
      raise exception '% : date de péremption invraisemblable (plus de 10 ans).', v_label using errcode = '22023';
    end if;
    if v_item.kind = 'MEDICAL' then
      if exists (select 1 from public.pharmacy_batches b
                 where b.organization_id = v_org and b.product_id = v_item.product_id and b.batch_number = v_batch and b.status = 'RECALLED') then
        raise exception '% : le lot % est rappelé, il ne se reçoit plus.', v_label, v_batch using errcode = '22023';
      end if;
      -- Un même numéro de lot a une seule péremption, au magasin comme à la pharmacie.
      if app.store_other_expiry(p_facility_id, v_item.id, v_batch, v_expiry, array[]::uuid[]) is not null
         or exists (select 1 from public.pharmacy_batches b where b.facility_id = p_facility_id and b.product_id = v_item.product_id
                      and b.batch_number = v_batch and b.quantity_received > 0 and b.expiry_date <> v_expiry) then
        raise exception '% : le lot % est déjà connu avec une autre date de péremption. Vérifiez la boîte, puis corrigez la date ici ou sur la fiche de l''article.', v_label, v_batch
          using errcode = '22023';
      end if;
    elsif v_batch is not null then
      raise exception '% : une fourniture n''a pas de numéro de lot.', v_label using errcode = '22023';
    end if;

    if (coalesce(v_line -> 'quantity', 'null'::jsonb) <> 'null'::jsonb) = (coalesce(v_line -> 'packs', 'null'::jsonb) <> 'null'::jsonb) then
      raise exception '% : indiquez la quantité, en unités (%) ou en conditionnements.', v_label, v_item.unit_label using errcode = '22023';
    end if;
    v_qty := coalesce(app.jsonb_int(v_line -> 'quantity'), app.jsonb_int(v_line -> 'packs') * v_item.units_per_purchase_unit);
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité est un nombre entier de 1 à 1 000 000 (unité : %).', v_label, v_item.unit_label using errcode = '22023';
    end if;
    -- Sans emplacement, l'article est « à ranger ».
    v_place := app.store_open_location(p_facility_id, app.json_uuid(v_line, 'location_id', v_label || ' : emplacement'), v_label);
    v_cost := null;
    if p_purchase_order_id is not null then
      -- Prix de la commande, taxes comprises.
      select round((oi.line_subtotal + oi.line_tax) / (oi.quantity::numeric * oi.units_per_unit), 4) into v_cost
      from public.purchase_order_items oi where oi.purchase_order_id = p_purchase_order_id and oi.store_item_id = v_item.id;
    end if;
    if coalesce(v_line -> 'pack_cost', 'null'::jsonb) <> 'null'::jsonb and coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb then
      raise exception '% : indiquez le coût par unité ou par conditionnement, pas les deux.', v_label using errcode = '22023';
    elsif coalesce(v_line -> 'pack_cost', v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb
          or coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb then
      v_cost := coalesce(round(app.jsonb_int(v_line -> 'pack_cost')::numeric / v_item.units_per_purchase_unit, 4),
                         app.jsonb_int(v_line -> 'unit_cost'));
      if v_cost is null or v_cost not between 0 and 100000000 then
        raise exception '% : coût d''achat invalide (nombre entier de FCFA).', v_label using errcode = '22023';
      end if;
    end if;

    insert into public.store_lots (organization_id, facility_id, receipt_id, line_no, item_id, batch_number, expiry_date, unit_cost)
    values (v_org, p_facility_id, v_row.id, v_rec.n, v_item.id, v_batch, v_expiry, v_cost) returning id into v_lot;
    insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, occurred_on, performed_by)
    values (v_org, p_facility_id, v_lot, v_item.id, 'RECEIPT', v_qty, v_cost, v_place, v_on, auth.uid());
  end loop;
  perform app.emit_event('store.receipt_recorded', 'store_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;

create or replace function public.cancel_store_receipt(p_id uuid, p_reason text)
returns public.store_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_receipts;
  v_order  public.purchase_orders;
begin
  select r.* into v_row from public.store_receipts r where r.id = p_id and r.organization_id = app.current_organization_id();
  if v_row.purchase_order_id is not null then
    -- Dans le même ordre que la réception : la demande, la commande, puis l'entrée.
    select o.* into v_order from public.purchase_orders o where o.id = v_row.purchase_order_id;
    perform 1 from public.purchase_requests q where q.id = v_order.purchase_request_id for update;
    perform 1 from public.purchase_orders o where o.id = v_order.id for update;
  end if;
  select r.* into v_row from public.store_receipts r where r.id = p_id and r.organization_id = app.current_organization_id() for update;
  if v_row.id is null then
    raise exception 'Cette entrée est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.receive', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une entrée au magasin.' using errcode = '42501';
  end if;
  if v_order.id is not null and not app.may_receive_order(v_order) then
    raise exception 'Celui qui a préparé la commande ou indiqué les prix n''annule pas la réception.' using errcode = '42501';
  end if;
  if v_row.cancelled_at is not null then
    raise exception 'Cette entrée est déjà annulée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi cette entrée est annulée.' using errcode = '22023';
  end if;
  if v_row.created_at < now() - interval '7 days' then
    raise exception 'Une entrée s''annule dans les 7 jours.' using errcode = '22023';
  end if;
  perform app.lock_store_stock(v_row.facility_id, array(select l.item_id from public.store_lots l where l.receipt_id = p_id));
  perform 1 from public.store_lots l where l.receipt_id = p_id order by l.id for update;
  if exists (select 1 from public.store_lots l where l.receipt_id = p_id and l.quantity_available <> l.quantity_received) then
    raise exception 'Des articles de cette entrée sont déjà sortis : elle ne s''annule plus.' using errcode = '22023';
  end if;
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, reason, performed_by)
  select l.organization_id, l.facility_id, l.id, l.item_id, 'RECEIPT_CANCEL', -p.quantity, l.unit_cost, p.location_id, v_reason, auth.uid()
  from public.store_lots l join app.store_lot_places p on p.lot_id = l.id where l.receipt_id = p_id;
  update public.store_receipts set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = p_id returning * into v_row;
  -- Une livraison, deux bons : les refus et le matériel notés dans le même envoi s'annulent avec elle.
  update public.purchase_receipts r set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where r.purchase_order_id = v_row.purchase_order_id and r.submission_id = v_row.request_id and r.cancelled_at is null;
  perform app.emit_event('store.receipt_cancelled', 'store_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;

create or replace function public.receive_store_order(
  p_order_id             uuid,
  p_lines                jsonb,
  p_invoice_number       text default null,
  p_delivery_note_number text default null,
  p_received_on          date default null,
  p_notes                text default null,
  p_submission_id        uuid default null
)
returns table (store_receipt_id uuid, store_receipt_number varchar, receipt_id uuid, receipt_number varchar)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_order    public.purchase_orders := app.lock_purchase_order(p_order_id);
  v_on       date := coalesce(p_received_on, app.org_today(v_order.organization_id));
  v_stock    public.store_receipts;
  v_other    public.purchase_receipts;
  v_rec      record;
  v_label    text;
  v_item     public.purchase_order_items;
  v_packs    bigint;
  v_units    bigint;
  v_rejected bigint;
  v_reason   text;
  v_in       jsonb := '[]'::jsonb;
  v_out      jsonb := '{}'::jsonb;
  v_old      jsonb;
begin
  if not app.has_permission('store.receive', v_order.facility_id) then
    raise exception 'Vous n''avez pas le droit de recevoir une livraison au magasin.' using errcode = '42501';
  end if;
  if p_submission_id is not null then
    -- La commande est verrouillée : deux envois simultanés se suivent.
    select r.* into v_stock from public.store_receipts r where r.organization_id = v_order.organization_id and r.request_id = p_submission_id;
    select r.* into v_other from public.purchase_receipts r where r.organization_id = v_order.organization_id and r.submission_id = p_submission_id;
    if v_stock.id is not null or v_other.id is not null then
      if coalesce(v_stock.received_by, v_other.received_by) <> auth.uid()
         or coalesce(v_stock.purchase_order_id, v_other.purchase_order_id) is distinct from p_order_id then
        raise exception 'Cette opération a déjà été enregistrée pour une autre livraison.' using errcode = '22023';
      end if;
      return query select v_stock.id, v_stock.receipt_number, v_other.id, v_other.receipt_number;
      return;
    end if;
  end if;
  perform app.check_purchase_reception(v_order, v_on);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Réception invalide : la liste des articles est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Indiquez de 1 à 100 articles livrés.' using errcode = '22023';
  end if;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    select i.* into v_item from public.purchase_order_items i
    where i.id = app.json_uuid(v_rec.line, 'order_item_id', v_label || ' : article') and i.purchase_order_id = p_order_id;
    if v_item.id is null then
      raise exception '% : cet article n''est pas dans la commande.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', v_rec.n, v_item.description);
    -- Reçu : en unités d'achat (packs), ou en unités de stock pour une boîte entamée (quantity).
    if coalesce(v_rec.line -> 'packs', 'null'::jsonb) <> 'null'::jsonb and coalesce(v_rec.line -> 'quantity', 'null'::jsonb) <> 'null'::jsonb then
      raise exception '% : indiquez la quantité en unités ou en conditionnements, pas les deux.', v_label using errcode = '22023';
    end if;
    v_packs := case when coalesce(v_rec.line -> 'packs', 'null'::jsonb) = 'null'::jsonb then 0 else app.jsonb_int(v_rec.line -> 'packs') end;
    v_units := case when coalesce(v_rec.line -> 'quantity', 'null'::jsonb) = 'null'::jsonb then v_packs * v_item.units_per_unit
                    else app.jsonb_int(v_rec.line -> 'quantity') end;
    v_rejected := case when coalesce(v_rec.line -> 'quantity_rejected', 'null'::jsonb) = 'null'::jsonb then 0
                       else app.jsonb_int(v_rec.line -> 'quantity_rejected') end;
    if v_packs > 0 and v_item.store_item_id is not null
       and not exists (select 1 from public.store_items s where s.id = v_item.store_item_id and s.units_per_purchase_unit = v_item.units_per_unit) then
      raise exception '% : le conditionnement a changé depuis la commande. Comptez ce qui arrive en unités.', v_label using errcode = '22023';
    end if;
    if v_units is null or v_rejected is null or v_packs > 1000000 or v_units > 1000000 or v_rejected > 1000000 or v_units + v_rejected = 0 then
      raise exception '% : indiquez la quantité reçue ou refusée, en nombres entiers.', v_label using errcode = '22023';
    end if;
    v_reason := app.json_text(v_rec.line, 'reject_reason', 300, v_label || ' : motif du refus');
    if v_rejected > 0 and v_reason is null then
      raise exception '% : indiquez pourquoi des articles sont refusés.', v_label using errcode = '22023';
    end if;
    if v_item.store_item_id is null and v_units % v_item.units_per_unit <> 0 then
      raise exception '% : comptez en unités de la commande (%).', v_label, v_item.unit_label using errcode = '22023';
    end if;
    if v_item.store_item_id is not null and v_units > 0 then
      v_in := v_in || jsonb_build_object('line', v_rec.n, 'item_id', v_item.store_item_id, 'batch_number', v_rec.line -> 'batch_number',
                                         'expiry_date', v_rec.line -> 'expiry_date', 'location_id', v_rec.line -> 'location_id', 'quantity', v_units);
    end if;
    -- Un article en plusieurs lots : ses refus se regroupent.
    if v_item.store_item_id is null or v_rejected > 0 then
      v_old := v_out -> v_item.id::text;
      if v_old is not null and v_item.store_item_id is null then
        raise exception '% : cet article figure deux fois.', v_label using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(v_item.id::text, jsonb_build_object(
        'order_item_id', v_item.id, 'quantity_received', case when v_item.store_item_id is null then v_units / v_item.units_per_unit else 0 end,
        'quantity_rejected', v_rejected + coalesce((v_old ->> 'quantity_rejected')::bigint, 0),
        'reject_reason', left(concat_ws(' ; ', v_old ->> 'reject_reason', v_reason), 300)));
    end if;
  end loop;
  if jsonb_array_length(v_in) > 0 then
    v_stock := app.insert_store_receipt(v_order.facility_id, 'DELIVERY', v_in, v_order.supplier_id, p_invoice_number, p_delivery_note_number,
                                        v_on, p_notes, p_submission_id, p_order_id);
  end if;
  if v_out <> '{}'::jsonb then
    v_other := app.insert_purchase_receipt(
      v_order, (select jsonb_agg(x.value order by i.line_number) from jsonb_each(v_out) x join public.purchase_order_items i on i.id = x.key::uuid),
      v_on, p_delivery_note_number,
      -- Le numéro de facture n'a pas sa place ici : il reste lisible dans les remarques.
      left(concat_ws(' ; ', case when v_stock.id is null then 'Facture ' || app.optional_text(p_invoice_number, 50, 'Numéro de facture') end,
                     app.optional_text(p_notes, 500, 'Remarques')), 500),
      p_submission_id);
  end if;
  select i.description, i.quantity::bigint * i.units_per_unit as ordered, app.purchase_item_received(i.id) as received into v_rec
  from public.purchase_order_items i
  where i.purchase_order_id = p_order_id and app.purchase_item_received(i.id) > i.quantity::bigint * i.units_per_unit
  order by i.line_number limit 1;
  if found then
    raise exception '% : % unités reçues en tout pour % commandées. Une fois la commande entièrement reçue, notez à part ce qui est livré en plus (unités gratuites), ou rendez-le.',
      v_rec.description, v_rec.received, v_rec.ordered using errcode = '22023';
  end if;
  perform app.check_corrected_reception(v_order);
  perform app.emit_event('purchasing.order_received', 'purchase_order', p_order_id, v_order.facility_id, '{}'::jsonb);
  return query select v_stock.id, v_stock.receipt_number, v_other.id, v_other.receipt_number;
end;
$$;
comment on function public.receive_store_order is
  'Livraison d''une commande au magasin : les articles tenus en stock y entrent (lot et péremption pour les produits médicaux), le reste est noté.';

create or replace function public.serve_store_request(p_id uuid, p_items jsonb, p_received_by uuid default null, p_request_id uuid default null)
returns public.store_handovers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.store_requests := app.lock_store_request(p_id);
  v_handover public.store_handovers;
  v_pharmacy boolean := v_row.destination = 'PHARMACY';
  v_line     record;
  v_item     public.store_request_items;
  v_lot      record;
  v_place    record;
  v_qty      bigint;
  v_left     bigint;
  v_take     integer;
  v_seen     uuid[] := array[]::uuid[];
begin
  if not app.has_permission('store.issue', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de remettre des articles dans cet établissement.' using errcode = '42501';
  end if;
  if v_row.requested_by = auth.uid() then
    raise exception 'Vous ne pouvez pas servir votre propre demande.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('store_handover:' || p_request_id::text, 0));
    select h.* into v_handover from public.store_handovers h
    where h.organization_id = v_row.organization_id and h.client_request_id = p_request_id;
    if v_handover.id is not null then
      if v_handover.handed_by <> auth.uid() or v_handover.store_request_id <> p_id
         or (not v_pharmacy and v_handover.received_by is distinct from p_received_by)
         or (select jsonb_object_agg(x.id, x.quantity) from (select m.request_item_id as id, -sum(m.quantity) as quantity from public.store_movements m
               where m.handover_id = v_handover.id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY') group by m.request_item_id) x)
            is distinct from (select jsonb_object_agg(coalesce(l.value ->> 'request_item_id', ''), l.value -> 'quantity')
                              from jsonb_array_elements(case jsonb_typeof(p_items) when 'array' then p_items end) l) then
        raise exception 'Cette remise est déjà enregistrée, avec d''autres quantités ou une autre personne. Rechargez la page.' using errcode = '22023';
      end if;
      if v_handover.status = 'CANCELLED' then
        raise exception 'Cette remise a été annulée. Rechargez la page.' using errcode = '40001';
      end if;
      return v_handover;
    end if;
  end if;
  if v_row.status not in ('SUBMITTED', 'PARTIALLY_SERVED') then
    raise exception 'Cette demande n''est pas à servir.' using errcode = '22023';
  end if;
  if not v_pharmacy and (p_received_by is null or p_received_by = auth.uid()
                         or not exists (select 1 from public.profiles pr where pr.id = p_received_by and pr.organization_id = v_row.organization_id)
                         or not app.user_has_permission(p_received_by, 'store.request', v_row.facility_id)) then
    raise exception 'Indiquez la personne du service qui reçoit les articles.' using errcode = '22023';
  end if;
  if v_pharmacy and p_received_by is not null then
    raise exception 'La pharmacie confirme elle-même la réception après contrôle.' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0
     or exists (select 1 from jsonb_array_elements(p_items) l where jsonb_typeof(l.value) <> 'object') then
    raise exception 'Indiquez au moins un article remis.' using errcode = '22023';
  end if;
  insert into public.store_handovers (organization_id, facility_id, store_request_id, handed_by, status, received_by, received_at, client_request_id)
  values (v_row.organization_id, v_row.facility_id, p_id, auth.uid(), case when v_pharmacy then 'IN_TRANSIT' else 'RECEIVED' end,
          p_received_by, case when not v_pharmacy then now() end, p_request_id)
  returning * into v_handover;
  -- Dans l'ordre des articles : deux remises simultanées ne se bloquent pas l'une l'autre.
  for v_line in
    select l.value as line, i.id from jsonb_array_elements(p_items) l
    left join public.store_request_items i on i.store_request_id = p_id and i.id::text = l.value ->> 'request_item_id'
    order by i.item_id nulls first
  loop
    select i.* into v_item from public.store_request_items i where i.id = v_line.id for update;
    if v_item.id is null or v_item.item_id is null then
      raise exception 'Un article remis ne vient pas de cette demande, ou n''est pas tenu en stock.' using errcode = '22023';
    end if;
    if v_item.id = any (v_seen) then
      raise exception '% : cet article figure deux fois.', v_item.description using errcode = '22023';
    end if;
    v_seen := v_seen || v_item.id;
    v_qty := app.jsonb_int(v_line.line -> 'quantity');
    if v_qty is null or v_qty < 1 or v_qty > v_item.quantity_requested - v_item.quantity_served then
      raise exception '% : quantité remise entre 1 et % (unité : %).', v_item.description,
        v_item.quantity_requested - v_item.quantity_served, v_item.unit_label using errcode = '22023';
    end if;
    if exists (select 1 from public.store_items i where i.id = v_item.item_id and i.status <> 'ACTIVE') then
      raise exception '% : cet article est suspendu ou retiré, il ne sort plus du magasin.', v_item.description using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('store_stock:' || v_row.facility_id::text || ':' || v_item.item_id::text, 0));
    v_left := v_qty;
    for v_lot in
      select l.id, l.quantity_available, l.unit_cost from public.store_lots l join public.store_receipts r on r.id = l.receipt_id
      where l.facility_id = v_row.facility_id and l.item_id = v_item.item_id and l.quantity_available > 0 and app.store_lot_usable(l)
      order by l.expiry_date nulls last, r.received_on, l.created_at, l.id
      for update of l
    loop
      exit when v_left = 0;
      -- Dans le lot : l'emplacement principal d'abord, ce qui n'est pas rangé en dernier (même ordre que store_item_places).
      for v_place in
        select p.location_id, p.quantity from app.store_lot_places p
        left join public.store_locations s on s.id = p.location_id
        left join public.store_item_locations x on x.item_id = v_item.item_id and x.location_id = p.location_id
        where p.lot_id = v_lot.id order by x.is_primary desc nulls last, s.full_code nulls last
      loop
        exit when v_left = 0;
        v_take := least(v_left, v_place.quantity);
        insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost,
                                            location_id, handover_id, request_item_id, performed_by)
        values (v_row.organization_id, v_row.facility_id, v_lot.id, v_item.item_id,
                case when v_pharmacy then 'TRANSFER_PHARMACY' else 'ISSUE_SERVICE' end, -v_take, v_lot.unit_cost,
                v_place.location_id, v_handover.id, v_item.id, auth.uid());
        v_left := v_left - v_take;
      end loop;
    end loop;
    if v_left > 0 then
      raise exception '% : il n''en reste que % au magasin (unité : %).', v_item.description, v_qty - v_left, v_item.unit_label
        using errcode = '22023';
    end if;
    update public.store_request_items set quantity_served = quantity_served + v_qty where id = v_item.id;
  end loop;
  perform app.refresh_store_request(p_id);
  perform app.emit_event('store.request_served', 'store_request', p_id, v_row.facility_id, jsonb_build_object('handover_id', v_handover.id));
  return v_handover;
end;
$$;
comment on function public.serve_store_request is
  'Remet au service, ou envoie à la pharmacie, tout ou partie d''une demande ; le lot qui périme le premier sort le premier (store.issue).';

drop function public.store_handover_lines(uuid);
create or replace function public.store_handover_lines(p_handover_id uuid)
returns table (movement_id uuid, item_id uuid, product_id uuid, name varchar, unit_label varchar, batch_number varchar, expiry_date date,
               quantity integer, quantity_refused integer, refusal_reason varchar, usable boolean, location_code varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.store_handovers h join public.store_requests r on r.id = h.store_request_id
                 where h.id = p_handover_id and h.organization_id = app.current_organization_id()
                   and h.facility_id in (select app.current_facility_ids())
                   and (auth.uid() in (r.requested_by, h.received_by) or app.has_permission('store.view', h.facility_id)
                        or (r.destination = 'PHARMACY' and app.has_permission('pharmacy.view', h.facility_id)))) then
    raise exception 'Cette remise est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select m.id, i.id, i.product_id, i.name, i.unit_label, l.batch_number, l.expiry_date, -m.quantity, coalesce(x.quantity, 0), x.reason, app.store_lot_usable(l), s.full_code
  from public.store_movements m
  join public.store_items i on i.id = m.item_id
  join public.store_lots l on l.id = m.lot_id
  left join public.store_locations s on s.id = m.location_id
  left join public.store_movements x on x.corrected_movement_id = m.id and x.movement_type = 'TRANSFER_REFUSED'
  where m.handover_id = p_handover_id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY')
  order by i.name, l.expiry_date, s.full_code;
end;
$$;
comment on function public.store_handover_lines is 'Lots remis par le magasin, sans les coûts, avec ce que la pharmacie a refusé.';

create or replace function public.receive_store_transfer(p_handover_id uuid, p_lines jsonb)
returns public.store_handovers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row        public.store_handovers;
  v_request    uuid;
  v_rec        record;
  v_label      text;
  v_accepted   bigint;
  v_reason     text;
  v_quarantine boolean;
  v_outcome    text;
  v_place      uuid;
  v_lot        public.store_lots;
  v_receipt    uuid;
  v_batch      public.pharmacy_batches;
begin
  select h.store_request_id into v_request from public.store_handovers h where h.id = p_handover_id;
  perform app.lock_store_request(v_request);
  select h.* into v_row from public.store_handovers h where h.id = p_handover_id for update;
  if not app.has_permission('pharmacy.receive', v_row.facility_id) then
    raise exception 'Seule la pharmacie contrôle et reçoit cet envoi.' using errcode = '42501';
  end if;
  if v_row.status <> 'IN_TRANSIT' then
    raise exception '%', case v_row.status when 'CANCELLED' then 'Le magasin a annulé cet envoi.' else 'Cet envoi est déjà reçu.' end using errcode = '22023';
  end if;
  if v_row.handed_by = auth.uid() then
    raise exception 'La personne qui a préparé l''envoi ne le reçoit pas.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_lines) l where jsonb_typeof(l.value) <> 'object')
     or (select count(*) from jsonb_array_elements(p_lines)) <> (select count(*) from public.store_movements m
                                                                where m.handover_id = p_handover_id and m.movement_type = 'TRANSFER_PHARMACY') then
    raise exception 'Contrôlez chaque ligne de l''envoi avant de confirmer.' using errcode = '22023';
  end if;
  perform app.lock_store_stock(v_row.facility_id, array(select m.item_id from public.store_movements m where m.handover_id = p_handover_id));
  -- Un même lot venu de deux entrées a deux lignes, mais un seul état à la pharmacie.
  if exists (
       select 1 from jsonb_array_elements(p_lines) e
       join public.store_movements m on m.id::text = e.value ->> 'movement_id' and m.handover_id = p_handover_id
       join public.store_lots l on l.id = m.lot_id
       where app.jsonb_int(e.value -> 'accepted') > 0
       group by l.item_id, l.batch_number having count(distinct coalesce(e.value ->> 'quarantine', 'false')) > 1) then
    raise exception 'Le même lot figure sur deux lignes : mettez les deux en quarantaine, ou aucune.' using errcode = '22023';
  end if;
  for v_rec in
    select m.*, l.batch_number, l.expiry_date, l.unit_cost as lot_cost, i.name, i.product_id, i.status as item_status, r.supplier_id, x.line
    from public.store_movements m
    join public.store_lots l on l.id = m.lot_id
    join public.store_items i on i.id = m.item_id
    join public.store_receipts r on r.id = l.receipt_id
    left join lateral (select e.value as line from jsonb_array_elements(p_lines) e where e.value ->> 'movement_id' = m.id::text limit 1) x on true
    where m.handover_id = p_handover_id and m.movement_type = 'TRANSFER_PHARMACY'
    order by i.product_id, l.batch_number, m.id
  loop
    v_label := format('%s, lot %s', v_rec.name, v_rec.batch_number);
    if v_rec.line is null then
      raise exception '% : contrôlez cette ligne avant de confirmer.', v_label using errcode = '22023';
    end if;
    v_accepted := app.jsonb_int(v_rec.line -> 'accepted');
    if v_accepted is null or v_accepted not between 0 and -v_rec.quantity then
      raise exception '% : la quantité acceptée va de 0 à %.', v_label, -v_rec.quantity using errcode = '22023';
    end if;
    v_reason := app.json_text(v_rec.line, 'reason', 300, v_label || ' : motif');
    if coalesce(v_rec.line -> 'quarantine', 'null'::jsonb) not in ('null'::jsonb, 'true'::jsonb, 'false'::jsonb) then
      raise exception '% : « quarantaine » vaut oui ou non.', v_label using errcode = '22023';
    end if;
    v_quarantine := coalesce((v_rec.line ->> 'quarantine')::boolean, false);
    if v_accepted < -v_rec.quantity then
      if v_reason is null then
        raise exception '% : indiquez pourquoi une partie est refusée.', v_label using errcode = '22023';
      end if;
      v_outcome := v_rec.line ->> 'outcome';
      if v_outcome is null or v_outcome not in ('RETURNED', 'DAMAGED', 'MISSING') then
        raise exception '% : dites si le reste est rendu en bon état, abîmé, ou manquant à l''arrivée.', v_label using errcode = '22023';
      end if;
      v_place := app.store_return_location(v_rec.location_id);
      insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id,
                                          handover_id, request_item_id, corrected_movement_id, reason, performed_by)
      values (v_rec.organization_id, v_rec.facility_id, v_rec.lot_id, v_rec.item_id, 'TRANSFER_REFUSED', -v_rec.quantity - v_accepted,
              v_rec.unit_cost, v_place, p_handover_id, v_rec.request_item_id, v_rec.id, v_reason, auth.uid());
      if v_outcome <> 'RETURNED' then
        insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, handover_id, reason, occurred_on, performed_by)
        values (v_rec.organization_id, v_rec.facility_id, v_rec.lot_id, v_rec.item_id, case v_outcome when 'DAMAGED' then 'DAMAGE' else 'LOSS' end,
                v_rec.quantity + v_accepted, v_rec.unit_cost, v_place, p_handover_id,
                left(format('%s par la pharmacie (%s) : %s', case v_outcome when 'DAMAGED' then 'Refusé' else 'Pas reçu' end, v_row.handover_number, v_reason), 300),
                app.org_today(v_rec.organization_id), auth.uid());
      end if;
      update public.store_request_items set quantity_served = quantity_served - (-v_rec.quantity - v_accepted)::integer where id = v_rec.request_item_id;
    end if;
    continue when v_accepted = 0;

    if v_rec.item_status <> 'ACTIVE' then
      raise exception '% : ce produit est suspendu ou retiré. Refusez cette ligne.', v_label using errcode = '22023';
    end if;
    if v_rec.expiry_date < app.org_today(v_rec.organization_id) then
      raise exception '% : ce lot est périmé. Refusez cette ligne.', v_label using errcode = '22023';
    end if;
    -- Bloqué au magasin, ou rappelé, pendant le trajet.
    select l.* into v_lot from public.store_lots l where l.id = v_rec.lot_id for update;
    if not app.store_lot_usable(v_lot) then
      raise exception '% : ce lot vient d''être bloqué ou rappelé. Refusez cette ligne.', v_label using errcode = '22023';
    end if;
    select r.id into v_receipt from public.pharmacy_receipts r where r.store_handover_id = p_handover_id and r.supplier_id = v_rec.supplier_id;
    if v_receipt is null then
      insert into public.pharmacy_receipts (organization_id, facility_id, supplier_id, delivery_note_number, received_on, notes, received_by, store_handover_id)
      values (v_rec.organization_id, v_rec.facility_id, v_rec.supplier_id, v_row.handover_number, app.org_today(v_rec.organization_id),
              'Reçu du magasin de la clinique', auth.uid(), p_handover_id)
      returning id into v_receipt;
    end if;
    v_batch := null;
    insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number, expiry_date, receipt_id, supplier_id,
                                         status, status_reason, status_changed_at, status_changed_by)
    values (v_rec.organization_id, v_rec.facility_id, v_rec.product_id, v_rec.batch_number, v_rec.expiry_date, v_receipt, v_rec.supplier_id,
            case when v_quarantine then 'QUARANTINE' else 'AVAILABLE' end, case when v_quarantine then 'Contrôle à réception' end,
            case when v_quarantine then now() end, case when v_quarantine then auth.uid() end)
    on conflict (facility_id, product_id, batch_number) do nothing
    returning * into v_batch;
    if v_batch.id is null then
      select b.* into v_batch from public.pharmacy_batches b
      where b.facility_id = v_rec.facility_id and b.product_id = v_rec.product_id and b.batch_number = v_rec.batch_number for update;
      -- Lot vidé par l'annulation de sa réception : il repart de celle-ci.
      if v_batch.quantity_received = 0 and v_batch.quantity_available = 0 then
        perform set_config('sigap.pharmacy_batch_reset', v_batch.id::text, true);
        update public.pharmacy_batches
           set expiry_date = v_rec.expiry_date, manufactured_on = null, receipt_id = v_receipt, supplier_id = v_rec.supplier_id,
               unit_cost = null, correction_reason = null, status = case when v_quarantine then 'QUARANTINE' else 'AVAILABLE' end,
               status_reason = case when v_quarantine then 'Contrôle à réception' end,
               status_changed_at = case when v_quarantine then now() end, status_changed_by = case when v_quarantine then auth.uid() end
         where id = v_batch.id returning * into v_batch;
        perform set_config('sigap.pharmacy_batch_reset', '', true);
      end if;
      if v_batch.expiry_date <> v_rec.expiry_date then
        raise exception '% : la pharmacie connaît ce lot avec la péremption du %. Vérifiez la boîte, puis corrigez le lot ou refusez la ligne.',
          v_label, to_char(v_batch.expiry_date, 'DD/MM/YYYY') using errcode = '22023';
      end if;
      if v_batch.status in ('RECALLED', 'DAMAGED') then
        raise exception '% : ce lot est rappelé ou détérioré à la pharmacie. Refusez cette ligne.', v_label using errcode = '22023';
      end if;
      if v_quarantine and v_batch.status <> 'QUARANTINE' then
        raise exception '% : ce lot est déjà en stock et utilisable ; mettez d''abord tout le lot en quarantaine.', v_label using errcode = '22023';
      end if;
    end if;
    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type, quantity, unit_cost, receipt_id, performed_by)
    values (v_rec.organization_id, v_rec.facility_id, v_batch.id, v_rec.product_id, 'RECEIPT', v_accepted, v_rec.lot_cost, v_receipt, auth.uid());
  end loop;
  update public.store_handovers set status = 'RECEIVED', received_by = auth.uid(), received_at = now()
  where id = p_handover_id returning * into v_row;
  perform app.refresh_store_request(v_request);
  perform app.emit_event('store.transfer_received', 'store_handover', p_handover_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.receive_store_transfer is
  'Le pharmacien contrôle un envoi du magasin : l''accepté entre en stock à la pharmacie, le refusé revient au magasin (pharmacy.receive).';

create or replace function public.cancel_store_handover(p_handover_id uuid, p_reason text)
returns public.store_handovers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason  text := app.optional_text(p_reason, 300, 'Motif');
  v_request uuid;
  v_row     public.store_handovers;
begin
  select h.store_request_id into v_request from public.store_handovers h where h.id = p_handover_id;
  perform app.lock_store_request(v_request);
  select h.* into v_row from public.store_handovers h where h.id = p_handover_id for update;
  if not app.has_permission('store.issue', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une remise du magasin.' using errcode = '42501';
  end if;
  if auth.uid() = v_row.received_by or exists (select 1 from public.store_requests r where r.id = v_request and r.requested_by = auth.uid()) then
    raise exception 'Vous avez demandé ou reçu ces articles : une autre personne annule cette remise.' using errcode = '42501';
  end if;
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette remise est déjà annulée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi cette remise est annulée.' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_requests r where r.id = v_request and r.destination = 'PHARMACY') and v_row.status = 'RECEIVED' then
    raise exception 'La pharmacie a déjà contrôlé cet envoi : il ne s''annule plus.' using errcode = '22023';
  end if;
  if v_row.handed_at < now() - interval '7 days' then
    raise exception 'Une remise s''annule dans les 7 jours.' using errcode = '22023';
  end if;
  perform app.lock_store_stock(v_row.facility_id, array(select m.item_id from public.store_movements m where m.handover_id = p_handover_id));
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id,
                                      handover_id, request_item_id, corrected_movement_id, reason, performed_by)
  select m.organization_id, m.facility_id, m.lot_id, m.item_id, 'ISSUE_CANCEL', -m.quantity, m.unit_cost, app.store_return_location(m.location_id), m.handover_id, m.request_item_id, m.id, v_reason, auth.uid()
  from public.store_movements m where m.handover_id = p_handover_id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY') order by m.lot_id;
  update public.store_request_items i set quantity_served = i.quantity_served - x.quantity
  from (select m.request_item_id, -sum(m.quantity)::integer as quantity from public.store_movements m
        where m.handover_id = p_handover_id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY') group by m.request_item_id) x
  where i.id = x.request_item_id;
  update public.store_handovers set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = p_handover_id returning * into v_row;
  -- Le magasin avait clos le reste : la demande redevient à servir. Close par le demandeur, elle le reste.
  update public.store_requests set status = 'SUBMITTED', ended_at = null, ended_by = null, end_reason = null
  where id = v_request and status = 'CLOSED' and ended_by in (v_row.handed_by, auth.uid());
  perform app.refresh_store_request(v_request);
  perform app.emit_event('store.handover_cancelled', 'store_handover', p_handover_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_store_handover is
  'Annule une remise mal notée (7 jours), ou un envoi que la pharmacie n''a pas encore contrôlé : tout revient dans les lots (store.issue).';

drop function public.record_store_exit(uuid, text, integer, text, date, uuid);
create or replace function public.record_store_exit(
  p_lot_id uuid, p_movement_type text, p_quantity integer, p_reason text default null, p_occurred_on date default null, p_request_id uuid default null,
  p_location_id uuid default null
)
returns public.store_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lot    public.store_lots := app.lock_store_lot(p_lot_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_today  date := app.org_today(v_lot.organization_id);
  v_row    public.store_movements;
  v_place  uuid := p_location_id;
  v_here   integer;
begin
  if p_request_id is not null then
    select m.* into v_row from public.store_movements m where m.organization_id = v_lot.organization_id and m.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.performed_by <> auth.uid() or v_row.lot_id <> p_lot_id or v_row.movement_type <> p_movement_type or -v_row.quantity <> p_quantity
         or (p_location_id is not null and v_row.location_id is distinct from p_location_id) then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if p_movement_type is null or p_movement_type not in ('LOSS', 'DAMAGE', 'EXPIRY') then
    raise exception 'Type de sortie : perte, casse ou péremption.' using errcode = '22023';
  end if;
  if p_movement_type = 'EXPIRY' and (v_lot.expiry_date is null or v_lot.expiry_date >= v_today) then
    raise exception 'Ce lot n''est pas périmé : choisissez perte ou casse.' using errcode = '22023';
  end if;
  if p_movement_type <> 'EXPIRY' and v_reason is null then
    raise exception 'Indiquez ce qui s''est passé.' using errcode = '22023';
  end if;
  if p_occurred_on is not null and (p_occurred_on > v_today or p_occurred_on < v_today - 90) then
    raise exception 'Date du constat : aujourd''hui ou dans les 90 derniers jours.' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity not between 1 and v_lot.quantity_available then
    raise exception 'Quantité à sortir : entre 1 et ce qui reste dans le lot (%).', v_lot.quantity_available using errcode = '22023';
  end if;
  -- Sans précision : le seul endroit où se trouve le lot, sinon ce qui n'est pas rangé.
  if v_place is null and (select count(*) from app.store_lot_places p where p.lot_id = p_lot_id) = 1 then
    select p.location_id into v_place from app.store_lot_places p where p.lot_id = p_lot_id;
  end if;
  select p.quantity into v_here from app.store_lot_places p where p.lot_id = p_lot_id and p.location_id is not distinct from v_place;
  if p_quantity > coalesce(v_here, 0) then
    raise exception 'Ce lot est rangé à plusieurs endroits : choisissez celui d''où sort l''article (il y en a % à l''endroit choisi).', coalesce(v_here, 0)
      using errcode = '22023';
  end if;
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, reason, occurred_on, performed_by, request_id)
  values (v_lot.organization_id, v_lot.facility_id, v_lot.id, v_lot.item_id, p_movement_type, -p_quantity, v_lot.unit_cost, v_place,
          coalesce(v_reason, 'Lot périmé'), coalesce(p_occurred_on, v_today), auth.uid(), p_request_id)
  returning * into v_row;
  perform app.emit_event('store.exit_recorded', 'store_lot', v_lot.id, v_lot.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_store_exit is 'Sort du magasin une quantité perdue, cassée ou périmée (store.manage_stock).';

create or replace function public.cancel_store_exit(p_movement_id uuid, p_reason text)
returns public.store_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_lot    public.store_lots;
  v_old    public.store_movements;
  v_row    public.store_movements;
begin
  v_lot := app.lock_store_lot((select m.lot_id from public.store_movements m where m.id = p_movement_id));
  select m.* into v_old from public.store_movements m where m.id = p_movement_id;
  if v_old.movement_type not in ('LOSS', 'DAMAGE', 'EXPIRY') then
    raise exception 'Seule une perte, une casse ou une péremption s''annule ici.' using errcode = '22023';
  end if;
  if v_old.movement_type = 'DAMAGE' and v_old.handover_id is not null then
    raise exception 'La pharmacie a constaté cette casse à la réception : le magasin ne l''annule pas.' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_movements m where m.corrected_movement_id = p_movement_id) then
    raise exception 'Cette sortie est déjà annulée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi cette sortie est annulée.' using errcode = '22023';
  end if;
  if v_old.performed_at < now() - interval '7 days' then
    raise exception 'Une sortie s''annule dans les 7 jours.' using errcode = '22023';
  end if;
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, corrected_movement_id, reason, performed_by)
  values (v_lot.organization_id, v_lot.facility_id, v_lot.id, v_lot.item_id, 'EXIT_CANCEL', -v_old.quantity, v_old.unit_cost, app.store_return_location(v_old.location_id), v_old.id, v_reason, auth.uid())
  returning * into v_row;
  perform app.emit_event('store.exit_cancelled', 'store_lot', v_lot.id, v_lot.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_store_exit is 'Annule, dans les 7 jours, une perte, une casse ou une péremption notée par erreur (store.manage_stock).';

drop function public.store_stock(uuid);
create or replace function public.store_stock(p_facility_id uuid)
returns table (
  item_id uuid, kind varchar, category varchar, code varchar, name varchar, unit_label varchar, purchase_unit varchar, units_per_purchase_unit integer,
  status varchar, location_code varchar, stock_places text, quantity_to_put_away bigint, critical_level integer, maximum_level integer,
  quantity_available bigint, quantity_blocked bigint, quantity_expired bigint, quantity_awaited bigint, next_expiry date,
  at_critical boolean, out_of_stock boolean, expiring_soon boolean, stock_value bigint, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_today date;
  v_alert integer;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au stock du magasin de cet établissement.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  v_alert := app.pharmacy_expiry_alert_days(v_org);
  return query
  with lots as (
    select l.item_id, l.quantity_available as qty, l.unit_cost, l.expiry_date, app.store_lot_usable(l) as usable,
           coalesce(l.expiry_date < v_today, false) as expired
    from public.store_lots l where l.facility_id = p_facility_id
  ), s as (
    select l.item_id, coalesce(sum(l.qty) filter (where l.usable), 0)::bigint as usable,
           coalesce(sum(l.qty) filter (where not l.usable and not l.expired), 0)::bigint as blocked,
           coalesce(sum(l.qty) filter (where l.expired), 0)::bigint as expired,
           min(l.expiry_date) filter (where l.usable and l.qty > 0) as next_expiry,
           round(coalesce(sum(l.qty * l.unit_cost) filter (where l.usable), 0))::bigint as value
    from lots l group by l.item_id
  ), places as (
    select l.item_id, string_agg(distinct x.full_code, ', ' order by x.full_code) as codes,
           coalesce(sum(p.quantity) filter (where p.location_id is null), 0)::bigint as to_put_away
    from public.store_lots l join app.store_lot_places p on p.lot_id = l.id
    left join public.store_locations x on x.id = p.location_id
    where l.facility_id = p_facility_id and l.quantity_available > 0 group by l.item_id
  )
  select i.id, i.kind, coalesce(i.category, p.category), p.code, i.name, i.unit_label, i.purchase_unit, i.units_per_purchase_unit,
         i.status, h.full_code, w.codes, coalesce(w.to_put_away, 0), i.critical_level, i.maximum_level,
         coalesce(s.usable, 0), coalesce(s.blocked, 0), coalesce(s.expired, 0), app.store_awaited(p_facility_id, i.id), s.next_expiry,
         i.status = 'ACTIVE' and i.critical_level > 0 and coalesce(s.usable, 0) <= i.critical_level,
         -- Rupture : un article surveillé ou déjà tenu au magasin, pas un produit que seule la pharmacie connaît.
         i.status = 'ACTIVE' and coalesce(s.usable, 0) = 0 and (i.critical_level > 0 or s.item_id is not null),
         coalesce(s.next_expiry <= v_today + v_alert, false), coalesce(s.value, 0), i.updated_at
  from public.store_items i
  -- Emplacement principal prévu, et où l'article se trouve vraiment.
  left join lateral (select x.full_code from public.store_item_locations y join public.store_locations x on x.id = y.location_id and x.is_active
                     where y.item_id = i.id and y.facility_id = p_facility_id and y.is_primary) h on true
  left join places w on w.item_id = i.id
  left join public.pharmacy_products p on p.id = i.product_id
  left join s on s.item_id = i.id
  where i.organization_id = v_org and (i.status = 'ACTIVE' or coalesce(s.usable + s.blocked + s.expired, 0) > 0)
  order by i.name;
end;
$$;
comment on function public.store_stock is 'État du stock du magasin, un article par ligne : utilisable, bloqué, périmé, attendu, seuil critique atteint (store.view).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('next_store_location_code', 'save_store_location', 'set_store_location_active', 'store_code_rules_in_use', 'save_store_code_rules',
                        'save_store_item_locations', 'move_store_lot', 'put_away_store_stock', 'store_item_places', 'store_location_contents',
                        'store_location_counts', 'save_store_destination', 'set_store_destination_active', 'store_settings_history',
                        'save_store_item', 'set_store_item_levels', 'store_handover_lines', 'record_store_exit', 'store_stock')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace
      and p.proname in ('set_audit_reason', 'check_store_settings_right', 'store_open_location', 'store_return_location', 'store_code_rule', 'store_full_code',
                        'next_store_code', 'insert_store_move', 'check_store_destination_right')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end;
$$;
