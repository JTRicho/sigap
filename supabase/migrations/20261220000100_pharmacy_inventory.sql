-- =============================================================================
-- Pharmacie (4e tranche : inventaire) — note de conception révisée v2.0, §11.
-- Le pharmacien ouvre un inventaire (tout le magasin ou des produits choisis), compte lot par
-- lot et justifie chaque écart. La quantité théorique est relevée au moment du comptage (les
-- soins continuent pendant l'inventaire). Une fois l'inventaire soumis, une personne
-- indépendante (le directeur financier) le valide — les ajustements sont alors passés en stock
-- (mouvements ADJUSTMENT) — ou le renvoie pour recomptage. Ni celui qui a ouvert l'inventaire ni
-- celui qui a compté ne peut le valider.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('pharmacy.inventory',         'pharmacy', 'inventory',         'Réaliser les inventaires de la pharmacie (comptage, écarts justifiés)'),
  ('pharmacy.inventory_approve', 'pharmacy', 'inventory_approve', 'Valider les ajustements d''inventaire de la pharmacie (contrôle indépendant)');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('PHARMACIEN',          'pharmacy.inventory'),
  ('DIRECTEUR_FINANCIER', 'pharmacy.inventory_approve')
) as v (role_code, permission_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.permission_code
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Inventaires et lignes de comptage
-- -----------------------------------------------------------------------------
create table public.pharmacy_inventories (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid          not null references public.organizations (id),
  facility_id      uuid          not null,
  inventory_number varchar(30)   not null,
  -- FULL tout le magasin ; PARTIAL produits choisis.
  scope            varchar(10)   not null check (scope in ('FULL', 'PARTIAL')),
  counted_on       date          not null,
  note             varchar(500),
  -- OPEN comptage en cours ; SUBMITTED soumis à validation ; APPROVED validé, ajustements passés ;
  -- CANCELLED abandonné.
  status           varchar(20)   not null default 'OPEN'
                     check (status in ('OPEN', 'SUBMITTED', 'APPROVED', 'CANCELLED')),
  started_by       uuid          not null references public.profiles (id),
  started_at       timestamptz   not null default now(),
  submitted_by     uuid          references public.profiles (id),
  submitted_at     timestamptz,
  -- Dernier renvoi pour recomptage (motif du valideur).
  returned_by      uuid          references public.profiles (id),
  returned_at      timestamptz,
  return_note      varchar(500),
  approved_by      uuid          references public.profiles (id),
  approved_at      timestamptz,
  approval_note    varchar(500),
  cancelled_by     uuid          references public.profiles (id),
  cancelled_at     timestamptz,
  cancel_reason    varchar(300),
  request_id       uuid,
  created_at       timestamptz   not null default now(),
  created_by       uuid          default auth.uid(),
  updated_at       timestamptz   not null default now(),
  updated_by       uuid,
  constraint pharmacy_inventories_number_unique unique (organization_id, inventory_number),
  constraint pharmacy_inventories_request_unique unique (organization_id, request_id),
  constraint pharmacy_inventories_same_facility unique (id, facility_id),
  constraint pharmacy_inventories_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pharmacy_inventories_submitted
    check (status not in ('SUBMITTED', 'APPROVED') or (submitted_by is not null and submitted_at is not null)),
  constraint pharmacy_inventories_approved
    check ((status = 'APPROVED') = (approved_by is not null and approved_at is not null)),
  constraint pharmacy_inventories_independent
    check (approved_by is null or approved_by not in (started_by, submitted_by)),
  constraint pharmacy_inventories_cancelled
    check ((status = 'CANCELLED') = (num_nonnulls(cancelled_by, cancelled_at, cancel_reason) = 3))
);
comment on table public.pharmacy_inventories is
  'Inventaire de la pharmacie d''un établissement : comptage par le pharmacien, validation indépendante des écarts.';
-- Un seul inventaire en cours par établissement.
create unique index pharmacy_inventories_one_active on public.pharmacy_inventories (facility_id)
  where status in ('OPEN', 'SUBMITTED');

create table public.pharmacy_inventory_lines (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid          not null references public.organizations (id),
  facility_id          uuid          not null,
  inventory_id         uuid          not null,
  batch_id             uuid          not null,
  product_id           uuid          not null,
  -- Relevés au moment du comptage : quantité théorique (solde du lot) et coût unitaire du lot.
  theoretical_quantity integer,
  counted_quantity     integer       check (counted_quantity between 0 and 1000000),
  unit_cost            numeric(14,4),
  difference           integer       generated always as (counted_quantity - theoretical_quantity) stored,
  difference_value     numeric(18,4) generated always as ((counted_quantity - theoretical_quantity) * unit_cost) stored,
  reason               varchar(300),
  counted_by           uuid          references public.profiles (id),
  counted_at           timestamptz,
  created_at           timestamptz   not null default now(),
  created_by           uuid          default auth.uid(),
  updated_at           timestamptz   not null default now(),
  updated_by           uuid,
  constraint pharmacy_inventory_lines_batch_unique unique (inventory_id, batch_id),
  constraint pharmacy_inventory_lines_inventory
    foreign key (inventory_id, facility_id) references public.pharmacy_inventories (id, facility_id),
  constraint pharmacy_inventory_lines_batch
    foreign key (batch_id, facility_id, product_id) references public.pharmacy_batches (id, facility_id, product_id),
  constraint pharmacy_inventory_lines_counted
    check ((counted_quantity is null) = (theoretical_quantity is null)
           and (counted_quantity is null) = (counted_by is null)
           and (counted_quantity is null) = (counted_at is null)),
  -- Écart = motif obligatoire.
  constraint pharmacy_inventory_lines_reason
    check (counted_quantity is null or counted_quantity = theoretical_quantity or btrim(coalesce(reason, '')) <> '')
);
comment on table public.pharmacy_inventory_lines is
  'Comptage d''un lot lors d''un inventaire : quantité théorique, quantité physique, écart, valeur, motif.';
create index pharmacy_inventory_lines_batch_idx on public.pharmacy_inventory_lines (batch_id);

-- Un ajustement d'inventaire vient toujours d'un inventaire validé.
alter table public.pharmacy_stock_movements
  add column inventory_line_id uuid references public.pharmacy_inventory_lines (id),
  add constraint pharmacy_stock_movements_inventory_link
    check ((movement_type = 'ADJUSTMENT') = (inventory_line_id is not null));

-- -----------------------------------------------------------------------------
-- Déclencheurs : numéro INV, created_by, updated_at, audit, verrous
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.pharmacy_inventories
  for each row execute function app.assign_document_number('PHARMACY_INVENTORY', 'inventory_number');

do $$
declare
  t text;
begin
  foreach t in array array['pharmacy_inventories', 'pharmacy_inventory_lines'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''pharmacy'')', t);
  end loop;
end;
$$;

-- Rien ne s'efface ; un inventaire validé ou abandonné ne bouge plus ; une ligne ne change que
-- pendant le comptage (son lot jamais).
create or replace function app.guard_pharmacy_inventory()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données de la pharmacie ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Un inventaire ne s''efface pas : abandonnez-le.' using errcode = '22023';
  end if;
  if tg_table_name = 'pharmacy_inventories' then
    if old.status in ('APPROVED', 'CANCELLED') then
      raise exception 'Un inventaire validé ou abandonné ne se modifie plus.' using errcode = '22023';
    end if;
    if new.facility_id <> old.facility_id or new.scope <> old.scope or new.started_by <> old.started_by
       or new.inventory_number <> old.inventory_number then
      raise exception 'L''établissement, la portée et l''auteur d''un inventaire ne changent pas.' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.batch_id <> old.batch_id or new.inventory_id <> old.inventory_id or new.product_id <> old.product_id then
    raise exception 'Le lot d''une ligne d''inventaire ne change pas.' using errcode = '22023';
  end if;
  select i.status into v_status from public.pharmacy_inventories i where i.id = old.inventory_id;
  if v_status <> 'OPEN' then
    raise exception 'Le comptage ne se modifie que pendant l''inventaire.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_pharmacy_inventory() from public;

do $$
declare
  t text;
begin
  foreach t in array array['pharmacy_inventories', 'pharmacy_inventory_lines'] loop
    execute format('create trigger guard_delete before delete on public.%I
                      for each row execute function app.guard_pharmacy_inventory()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_pharmacy_inventory()', t);
    execute format('create trigger guard_update before update on public.%I
                      for each row execute function app.guard_pharmacy_inventory()', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecture : la pharmacie et ceux qui la suivent ou valident ses inventaires.
-- -----------------------------------------------------------------------------
create or replace function app.can_read_pharmacy_inventory(p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_facility_id in (select app.current_facility_ids())
     and (app.has_permission('pharmacy.inventory', p_facility_id)
          or app.has_permission('pharmacy.inventory_approve', p_facility_id)
          or app.has_permission('pharmacy.view', p_facility_id))
$$;
revoke all on function app.can_read_pharmacy_inventory(uuid) from public;
grant execute on function app.can_read_pharmacy_inventory(uuid) to authenticated;

alter table public.pharmacy_inventories enable row level security;
alter table public.pharmacy_inventory_lines enable row level security;
create policy pharmacy_inventories_select on public.pharmacy_inventories
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.can_read_pharmacy_inventory(facility_id));
create policy pharmacy_inventory_lines_select on public.pharmacy_inventory_lines
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.can_read_pharmacy_inventory(facility_id));

revoke all on public.pharmacy_inventories, public.pharmacy_inventory_lines from anon;
revoke insert, update, delete, truncate, references, trigger, maintain on public.pharmacy_inventories,
  public.pharmacy_inventory_lines from authenticated;
grant select on public.pharmacy_inventories, public.pharmacy_inventory_lines to authenticated;

-- -----------------------------------------------------------------------------
-- Aide : inventaire verrouillé, après contrôle de l'établissement et de la lecture.
-- -----------------------------------------------------------------------------
create or replace function app.lock_pharmacy_inventory(p_id uuid)
returns public.pharmacy_inventories
language plpgsql
set search_path = ''
as $$
declare
  v_row public.pharmacy_inventories;
begin
  select i.* into v_row from public.pharmacy_inventories i
  where i.id = p_id and i.organization_id = app.current_organization_id();
  if not found or auth.uid() is null or not app.can_read_pharmacy_inventory(v_row.facility_id) then
    raise exception 'Cet inventaire est introuvable.' using errcode = 'P0002';
  end if;
  select i.* into v_row from public.pharmacy_inventories i where i.id = p_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_pharmacy_inventory(uuid) from public;

-- =============================================================================
-- Ouverture, ajout d'un lot, comptage
-- =============================================================================

-- start_pharmacy_inventory : le pharmacien ouvre l'inventaire de tout le magasin (p_product_ids
-- vide) ou de produits choisis. Une ligne par lot ayant du stock (bloqué ou périmé compris).
create or replace function public.start_pharmacy_inventory(
  p_facility_id uuid,
  p_product_ids uuid[] default null,
  p_counted_on  date default null,
  p_note        text default null,
  p_request_id  uuid default null
)
returns public.pharmacy_inventories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_row  public.pharmacy_inventories;
  v_on   date := coalesce(p_counted_on, app.org_today(app.current_organization_id()));
  v_note text := app.optional_text(p_note, 500, 'Remarque');
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.inventory', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de faire l''inventaire de la pharmacie de cet établissement.'
      using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pharmacy_inventory:' || p_facility_id::text, 0));
  if p_request_id is not null then
    select i.* into v_row from public.pharmacy_inventories i where i.organization_id = v_org and i.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.started_by <> auth.uid() or v_row.facility_id <> p_facility_id then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if exists (select 1 from public.pharmacy_inventories i
             where i.facility_id = p_facility_id and i.status in ('OPEN', 'SUBMITTED')) then
    raise exception 'Un inventaire est déjà en cours dans cet établissement : terminez-le ou abandonnez-le.'
      using errcode = '22023';
  end if;
  if v_on > app.org_today(v_org) or v_on < app.org_today(v_org) - 7 then
    raise exception 'Date d''inventaire : aujourd''hui ou dans les 7 derniers jours.' using errcode = '22023';
  end if;
  if p_product_ids is not null and cardinality(p_product_ids) > 0
     and exists (select 1 from unnest(p_product_ids) x (id)
                 where not exists (select 1 from public.pharmacy_products p where p.id = x.id and p.organization_id = v_org)) then
    raise exception 'Un des produits choisis est introuvable.' using errcode = '22023';
  end if;

  insert into public.pharmacy_inventories (organization_id, facility_id, scope, counted_on, note, started_by, request_id)
  values (v_org, p_facility_id,
          case when p_product_ids is null or cardinality(p_product_ids) = 0 then 'FULL' else 'PARTIAL' end,
          v_on, v_note, auth.uid(), p_request_id)
  returning * into v_row;
  insert into public.pharmacy_inventory_lines (organization_id, facility_id, inventory_id, batch_id, product_id)
  select v_org, p_facility_id, v_row.id, b.id, b.product_id
  from public.pharmacy_batches b
  where b.facility_id = p_facility_id and b.quantity_available > 0
    and (v_row.scope = 'FULL' or b.product_id = any (p_product_ids));
  if not found then
    raise exception 'Aucun lot en stock à compter pour cet inventaire.' using errcode = '22023';
  end if;
  perform app.emit_event('pharmacy.inventory_started', 'pharmacy_inventory', v_row.id, v_row.facility_id,
                         jsonb_build_object('scope', v_row.scope));
  return v_row;
end;
$$;
comment on function public.start_pharmacy_inventory is
  'Ouvre l''inventaire de la pharmacie (tout le magasin ou produits choisis), une ligne par lot en stock (pharmacy.inventory).';

-- add_pharmacy_inventory_batch : un lot du système trouvé sur les étagères alors qu'il est noté
-- vide (ou hors des produits choisis) s'ajoute au comptage.
create or replace function public.add_pharmacy_inventory_batch(p_id uuid, p_batch_id uuid)
returns public.pharmacy_inventory_lines
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.pharmacy_inventories;
  v_line  public.pharmacy_inventory_lines;
  v_batch public.pharmacy_batches;
begin
  v_row := app.lock_pharmacy_inventory(p_id);
  if not app.has_permission('pharmacy.inventory', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de compter pour cet inventaire.' using errcode = '42501';
  end if;
  if v_row.status <> 'OPEN' then
    raise exception 'Cet inventaire n''est plus en comptage.' using errcode = '22023';
  end if;
  select b.* into v_batch from public.pharmacy_batches b where b.id = p_batch_id and b.facility_id = v_row.facility_id;
  if v_batch.id is null then
    raise exception 'Ce lot est introuvable dans cet établissement. Un lot inconnu entre en stock par une réception.'
      using errcode = '22023';
  end if;
  insert into public.pharmacy_inventory_lines (organization_id, facility_id, inventory_id, batch_id, product_id)
  values (v_row.organization_id, v_row.facility_id, v_row.id, v_batch.id, v_batch.product_id)
  on conflict (inventory_id, batch_id) do nothing
  returning * into v_line;
  if v_line.id is null then
    raise exception 'Ce lot figure déjà dans l''inventaire.' using errcode = '22023';
  end if;
  return v_line;
end;
$$;
comment on function public.add_pharmacy_inventory_batch is 'Ajoute au comptage un lot connu qui n''y figurait pas.';

-- record_pharmacy_inventory_counts : p_counts = [{"line_id", "quantity", "reason"}]. La quantité
-- théorique et le coût sont relevés à cet instant ; un écart exige un motif. Un nouveau comptage
-- d'une ligne remplace le précédent (l'audit garde l'historique).
create or replace function public.record_pharmacy_inventory_counts(p_id uuid, p_counts jsonb)
returns public.pharmacy_inventories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.pharmacy_inventories;
  v_rec   record;
  v_line  record;
  v_qty   bigint;
  v_why   text;
begin
  v_row := app.lock_pharmacy_inventory(p_id);
  if not app.has_permission('pharmacy.inventory', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de compter pour cet inventaire.' using errcode = '42501';
  end if;
  if v_row.status <> 'OPEN' then
    raise exception 'Cet inventaire n''est plus en comptage.' using errcode = '22023';
  end if;
  if p_counts is null or jsonb_typeof(p_counts) <> 'array' or jsonb_array_length(p_counts) = 0 then
    raise exception 'Indiquez au moins un comptage.' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(p_counts))
     <> (select count(distinct l.value ->> 'line_id') from jsonb_array_elements(p_counts) l) then
    raise exception 'Une ligne figure deux fois dans le comptage.' using errcode = '22023';
  end if;
  for v_rec in
    select c.value as c, c.n from jsonb_array_elements(p_counts) with ordinality as c (value, n)
    order by c.value ->> 'line_id'
  loop
    if jsonb_typeof(v_rec.c) <> 'object' then
      raise exception 'Comptage % illisible.', v_rec.n using errcode = '22023';
    end if;
    select l.id, b.batch_number, b.quantity_available, b.unit_cost, p.name, p.dispensing_unit into v_line
    from public.pharmacy_inventory_lines l
    join public.pharmacy_batches b on b.id = l.batch_id
    join public.pharmacy_products p on p.id = l.product_id
    where l.inventory_id = v_row.id and l.id::text = (v_rec.c ->> 'line_id')
    for update of l, b;
    if v_line.id is null then
      raise exception 'Comptage % : ligne hors de cet inventaire.', v_rec.n using errcode = '22023';
    end if;
    v_qty := app.jsonb_int(v_rec.c -> 'quantity');
    if v_qty is null or v_qty not between 0 and 1000000 then
      raise exception '% lot % : quantité comptée entre 0 et 1 000 000 (unité : %).', v_line.name, v_line.batch_number,
        v_line.dispensing_unit using errcode = '22023';
    end if;
    v_why := app.optional_text(v_rec.c ->> 'reason', 300, format('%s lot %s : motif', v_line.name, v_line.batch_number));
    if v_qty <> v_line.quantity_available and v_why is null then
      raise exception '% lot % : % compté(s) pour % attendu(s) ; indiquez le motif de l''écart.', v_line.name,
        v_line.batch_number, v_qty, v_line.quantity_available using errcode = '22023';
    end if;
    update public.pharmacy_inventory_lines
       set theoretical_quantity = v_line.quantity_available, counted_quantity = v_qty, unit_cost = v_line.unit_cost,
           reason = v_why, counted_by = auth.uid(), counted_at = now()
     where id = v_line.id;
    v_line := null;
  end loop;
  update public.pharmacy_inventories set updated_at = now() where id = v_row.id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.record_pharmacy_inventory_counts is
  'Enregistre le comptage de lots ; quantité théorique relevée au même instant, motif obligatoire si écart (pharmacy.inventory).';

-- =============================================================================
-- Soumission, validation indépendante, abandon
-- =============================================================================
create or replace function public.submit_pharmacy_inventory(p_id uuid, p_expected_updated_at timestamptz)
returns public.pharmacy_inventories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.pharmacy_inventories;
  v_left integer;
begin
  v_row := app.lock_pharmacy_inventory(p_id);
  if not app.has_permission('pharmacy.inventory', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de soumettre cet inventaire.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet inventaire a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_row.status <> 'OPEN' then
    raise exception 'Cet inventaire n''est plus en comptage.' using errcode = '22023';
  end if;
  select count(*) into v_left from public.pharmacy_inventory_lines l
  where l.inventory_id = v_row.id and l.counted_quantity is null;
  if v_left > 0 then
    raise exception 'Il reste % lot(s) à compter.', v_left using errcode = '22023';
  end if;
  update public.pharmacy_inventories
     set status = 'SUBMITTED', submitted_by = auth.uid(), submitted_at = now()
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pharmacy.inventory_submitted', 'pharmacy_inventory', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.submit_pharmacy_inventory is
  'Le pharmacien soumet l''inventaire compté à la validation indépendante.';

-- review_pharmacy_inventory : APPROVE passe un ajustement par ligne en écart (mouvement
-- ADJUSTMENT, motif de la ligne, numéro d'inventaire) ; RETURN renvoie au comptage avec un
-- motif. Jamais par qui a ouvert, soumis ou compté l'inventaire.
create or replace function public.review_pharmacy_inventory(
  p_id                  uuid,
  p_decision            text,
  p_expected_updated_at timestamptz,
  p_note                text default null
)
returns public.pharmacy_inventories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.pharmacy_inventories;
  v_note text := app.optional_text(p_note, 500, 'Motif');
  v_line record;
begin
  v_row := app.lock_pharmacy_inventory(p_id);
  if not app.has_permission('pharmacy.inventory_approve', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de valider les inventaires de cet établissement.' using errcode = '42501';
  end if;
  if auth.uid() in (v_row.started_by, v_row.submitted_by)
     or exists (select 1 from public.pharmacy_inventory_lines l where l.inventory_id = v_row.id and l.counted_by = auth.uid()) then
    raise exception 'Vous avez participé à cet inventaire : la validation revient à une autre personne.'
      using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet inventaire a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_row.status <> 'SUBMITTED' then
    raise exception 'Cet inventaire n''est pas soumis à validation.' using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('APPROVE', 'RETURN') then
    raise exception 'Décision : valider ou renvoyer au comptage.' using errcode = '22023';
  end if;

  if p_decision = 'RETURN' then
    if v_note is null then
      raise exception 'Indiquez pourquoi l''inventaire est renvoyé au comptage.' using errcode = '22023';
    end if;
    update public.pharmacy_inventories
       set status = 'OPEN', returned_by = auth.uid(), returned_at = now(), return_note = v_note,
           submitted_by = null, submitted_at = null
     where id = v_row.id
    returning * into v_row;
    perform app.emit_event('pharmacy.inventory_returned', 'pharmacy_inventory', v_row.id, v_row.facility_id, '{}'::jsonb);
    return v_row;
  end if;

  -- Lots dans un ordre fixe, verrou par produit comme les remises et retours.
  for v_line in
    select l.id, l.batch_id, l.product_id, l.difference, l.unit_cost, l.reason, b.batch_number, b.quantity_available,
           p.name, p.dispensing_unit
    from public.pharmacy_inventory_lines l
    join public.pharmacy_batches b on b.id = l.batch_id
    join public.pharmacy_products p on p.id = l.product_id
    where l.inventory_id = v_row.id and l.difference <> 0
    order by l.product_id, l.batch_id
  loop
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_stock:' || v_row.facility_id::text || ':'
                                                   || v_line.product_id::text, 0));
    perform 1 from public.pharmacy_batches b where b.id = v_line.batch_id for update;
    if v_line.difference < 0 and (select b.quantity_available from public.pharmacy_batches b where b.id = v_line.batch_id)
                                 + v_line.difference < 0 then
      raise exception '% lot % : le stock a baissé depuis le comptage, l''écart de % ne peut plus être passé. Renvoyez au recomptage.',
        v_line.name, v_line.batch_number, v_line.difference using errcode = '22023';
    end if;
    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                 quantity, unit_cost, reason, occurred_on, document_reference,
                                                 performed_by, inventory_line_id)
    values (v_row.organization_id, v_row.facility_id, v_line.batch_id, v_line.product_id, 'ADJUSTMENT',
            v_line.difference, v_line.unit_cost, v_line.reason, v_row.counted_on, v_row.inventory_number, auth.uid(),
            v_line.id);
  end loop;
  update public.pharmacy_inventories
     set status = 'APPROVED', approved_by = auth.uid(), approved_at = now(), approval_note = v_note
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pharmacy.inventory_approved', 'pharmacy_inventory', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.review_pharmacy_inventory is
  'Validation indépendante d''un inventaire : ajustements passés en stock, ou renvoi au comptage (pharmacy.inventory_approve).';

create or replace function public.cancel_pharmacy_inventory(p_id uuid, p_reason text, p_expected_updated_at timestamptz)
returns public.pharmacy_inventories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.pharmacy_inventories;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  v_row := app.lock_pharmacy_inventory(p_id);
  if not app.has_permission('pharmacy.inventory', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''abandonner cet inventaire.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet inventaire a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_row.status not in ('OPEN', 'SUBMITTED') then
    raise exception 'Cet inventaire est déjà terminé.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi l''inventaire est abandonné.' using errcode = '22023';
  end if;
  update public.pharmacy_inventories
     set status = 'CANCELLED', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = v_reason
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pharmacy.inventory_cancelled', 'pharmacy_inventory', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_pharmacy_inventory is 'Le pharmacien abandonne un inventaire non validé, avec un motif.';

-- -----------------------------------------------------------------------------
-- Droits d'exécution (utilisateurs connectés seulement)
-- -----------------------------------------------------------------------------
revoke all on function
  public.start_pharmacy_inventory(uuid, uuid[], date, text, uuid),
  public.add_pharmacy_inventory_batch(uuid, uuid),
  public.record_pharmacy_inventory_counts(uuid, jsonb),
  public.submit_pharmacy_inventory(uuid, timestamptz),
  public.review_pharmacy_inventory(uuid, text, timestamptz, text),
  public.cancel_pharmacy_inventory(uuid, text, timestamptz)
  from public, anon, service_role;
grant execute on function
  public.start_pharmacy_inventory(uuid, uuid[], date, text, uuid),
  public.add_pharmacy_inventory_batch(uuid, uuid),
  public.record_pharmacy_inventory_counts(uuid, jsonb),
  public.submit_pharmacy_inventory(uuid, timestamptz),
  public.review_pharmacy_inventory(uuid, text, timestamptz, text),
  public.cancel_pharmacy_inventory(uuid, text, timestamptz)
  to authenticated;
