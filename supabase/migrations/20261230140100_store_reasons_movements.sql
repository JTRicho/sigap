-- =============================================================================
-- Paramètres du magasin, livraison 4 : motifs des mouvements, nouveaux mouvements
--
--   * store_movement_reasons : la liste des motifs, chacun rattaché à un type de mouvement. Le nom du motif est recopié sur
--     le mouvement : le renommer ou le désactiver ne change rien à ce qui est déjà enregistré.
--   * Les livraisons, les remises, les envois à la pharmacie et le rangement prennent leur motif d'eux-mêmes.
--   * Nouveaux mouvements : consommation interne, destruction, retour au fournisseur, autre sortie, retour d'un service.
--   * Un lot bloqué, en quarantaine ou périmé ne sort que perdu, abîmé, périmé, détruit ou rendu au fournisseur.
--   * Régler les motifs : store.manage_settings. Noter un mouvement : store.manage_stock, comme avant.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Types de mouvement
-- -----------------------------------------------------------------------------
-- is_automatic : SIGAP choisit lui-même le motif ; le magasinier peut seulement le renommer.
-- note_required : l'explication est toujours exigée.
create function app.store_reason_types()
returns table (movement_type text, is_automatic boolean, note_required boolean)
language sql
immutable
set search_path = ''
as $$
  values ('DELIVERY', true, false), ('OPENING', true, false), ('RETURN', false, false),
         ('ISSUE_SERVICE', true, false), ('TRANSFER_PHARMACY', true, false), ('INTERNAL_USE', false, true), ('LOSS', false, true), ('DAMAGE', false, true),
         ('EXPIRY', false, false), ('DESTRUCTION', false, true), ('SUPPLIER_RETURN', false, true), ('OTHER_EXIT', false, true),
         ('PUT_AWAY', true, false), ('MOVE', false, false), ('STORE_TRANSFER', false, false),
         ('QUARANTINE', false, true), ('BLOCKED', false, true)
$$;
comment on function app.store_reason_types is 'Types de mouvement qui portent un motif. Les ajustements viendront avec les inventaires.';

-- Sorties que le magasinier note sur un lot, et qu'il peut annuler.
create function app.store_exit_types()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['INTERNAL_USE', 'LOSS', 'DAMAGE', 'EXPIRY', 'DESTRUCTION', 'SUPPLIER_RETURN', 'OTHER_EXIT'] $$;

create table public.store_movement_reasons (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  movement_type   varchar(20)  not null check (movement_type in ('DELIVERY', 'OPENING', 'RETURN', 'ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'INTERNAL_USE', 'LOSS', 'DAMAGE',
                                                                 'EXPIRY', 'DESTRUCTION', 'SUPPLIER_RETURN', 'OTHER_EXIT', 'PUT_AWAY', 'MOVE', 'STORE_TRANSFER',
                                                                 'QUARANTINE', 'BLOCKED')),
  name            varchar(80)  not null check (btrim(name) <> ''),
  description     varchar(300),
  requires_note   boolean      not null default false,
  is_default      boolean      not null default false,
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint store_movement_reasons_same_org unique (id, organization_id),
  constraint store_movement_reasons_default check (is_active or not is_default)
);
comment on table public.store_movement_reasons is
  'Motifs des mouvements du magasin, rattachés à un type. is_default : proposé en premier, et pris quand aucun n''est choisi.';
create unique index store_movement_reasons_name_unique on public.store_movement_reasons (organization_id, movement_type, app.normalize_text(name));
create unique index store_movement_reasons_default_unique on public.store_movement_reasons (organization_id, movement_type) where is_default;

-- -----------------------------------------------------------------------------
-- Mouvements : motif recopié, retours des services
-- -----------------------------------------------------------------------------
alter table public.store_movements
  add column reason_id            uuid,
  add column reason_label         varchar(80),
  add column returned_movement_id uuid references public.store_movements (id),
  add column returned_by          uuid references public.profiles (id),
  add constraint store_movements_reason_same_org foreign key (reason_id, organization_id) references public.store_movement_reasons (id, organization_id),
  add constraint store_movements_reason_label check ((reason_id is null) = (reason_label is null)),
  add constraint store_movements_returned check ((movement_type in ('RETURN', 'RETURN_CANCEL')) = (returned_movement_id is not null)
                                                 and (movement_type = 'RETURN') = (returned_by is not null)),
  add constraint store_movements_two_people check (returned_by <> performed_by),
  drop constraint store_movements_movement_type_check,
  drop constraint store_movements_sign,
  drop constraint store_movements_corrected,
  drop constraint store_movements_reason,
  add constraint store_movements_movement_type_check check (movement_type in
    ('RECEIPT', 'RECEIPT_CANCEL', 'ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'TRANSFER_REFUSED', 'LOSS', 'DAMAGE', 'EXPIRY', 'ISSUE_CANCEL', 'EXIT_CANCEL', 'MOVE_OUT', 'MOVE_IN',
     'INTERNAL_USE', 'DESTRUCTION', 'SUPPLIER_RETURN', 'OTHER_EXIT', 'RETURN', 'RETURN_CANCEL')),
  add constraint store_movements_sign check ((movement_type in ('RECEIPT', 'TRANSFER_REFUSED', 'ISSUE_CANCEL', 'EXIT_CANCEL', 'MOVE_IN', 'RETURN')) = (quantity > 0)),
  add constraint store_movements_corrected check ((movement_type in ('TRANSFER_REFUSED', 'ISSUE_CANCEL', 'EXIT_CANCEL', 'RETURN_CANCEL')) = (corrected_movement_id is not null)),
  -- L'explication : obligatoire ici pour les mouvements sensibles, ailleurs selon le motif.
  add constraint store_movements_reason check (movement_type in ('RECEIPT', 'ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'EXPIRY', 'MOVE_OUT', 'MOVE_IN', 'RETURN')
                                               or btrim(coalesce(reason, '')) <> '');
create index store_movements_returned_idx on public.store_movements (returned_movement_id) where returned_movement_id is not null;
comment on column public.store_movements.reason_label is 'Nom du motif au moment du mouvement. Vide : mouvement d''avant les motifs, annulation, casse ou manque constaté par la pharmacie.';
comment on column public.store_movements.reason is 'Explication écrite par la personne.';
comment on column public.store_movements.returned_movement_id is 'Remise dont l''article revient (RETURN), ou dont le retour est annulé (RETURN_CANCEL).';

alter table public.store_lot_holds
  add column reason_id    uuid,
  add column reason_label varchar(80),
  add constraint store_lot_holds_reason_same_org foreign key (reason_id, organization_id) references public.store_movement_reasons (id, organization_id),
  add constraint store_lot_holds_reason_label check ((reason_id is null) = (reason_label is null));

-- -----------------------------------------------------------------------------
-- Verrous, journal, lecture
-- -----------------------------------------------------------------------------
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
    when 'store_lots' then array['quantity_received', 'quantity_available', 'updated_at', 'updated_by']
      || case when current_setting('sigap.store_lot_correction', true) = 'on' then array['batch_number', 'expiry_date', 'correction_reason'] else array[]::text[] end
    when 'store_requests' then array['status', 'ended_at', 'ended_by', 'end_reason', 'updated_at', 'updated_by']
    -- Un article décrit en toutes lettres se rattache une fois à un article du magasin.
    when 'store_request_items' then array['quantity_served', 'updated_at', 'updated_by']
      || case when to_jsonb(old) ->> 'item_id' is null then array['item_id', 'description', 'unit_label', 'quantity_requested', 'note'] else array[]::text[] end
    when 'store_handovers' then case when to_jsonb(old) ->> 'status' = 'IN_TRANSIT' then array['status', 'received_by', 'received_at', 'cancelled_at', 'cancelled_by', 'cancel_reason']
                                      when to_jsonb(old) ->> 'status' = 'RECEIVED' and to_jsonb(new) ->> 'status' = 'CANCELLED'
                                      then array['status', 'cancelled_at', 'cancelled_by', 'cancel_reason'] end
    when 'store_items' then array['name', 'category_id', 'unit_label', 'purchase_unit', 'units_per_purchase_unit', 'issue_unit', 'consumption_unit',
                                  'notes', 'status', 'status_reason', 'updated_at', 'updated_by']
    when 'store_locations' then array['parent_id', 'level', 'code', 'full_code', 'name', 'description', 'is_active', 'updated_at', 'updated_by']
    when 'store_item_rules' then array['is_watched', 'critical_level', 'safety_level', 'minimum_level', 'maximum_level', 'lead_days', 'reorder_quantity',
                                       'lot_tracking', 'updated_at', 'updated_by']
    when 'store_category_rules' then array['lot_tracking', 'location_id', 'instructions', 'updated_at', 'updated_by']
    when 'store_alert_settings' then array['is_active', 'delays', 'updated_at', 'updated_by']
    -- Une quarantaine ou un blocage se termine une fois ; le suivant est une autre ligne.
    when 'store_lot_holds' then case when to_jsonb(old) ->> 'ended_at' is null then array['ended_at', 'ended_by', 'end_reason'] end
    when 'store_code_rules' then array['prefix', 'digits', 'separator', 'updated_at', 'updated_by']
    when 'store_units' then array['name', 'description', 'is_active', 'updated_at', 'updated_by']
    when 'store_movement_reasons' then array['name', 'description', 'requires_note', 'is_default', 'is_active', 'updated_at', 'updated_by']
    when 'store_categories' then array['parent_id', 'code', 'name', 'description', 'is_active', 'updated_at', 'updated_by']
    -- Une équivalence se ferme une fois ; la nouvelle valeur est une nouvelle ligne.
    when 'store_item_units' then case when to_jsonb(old) ->> 'valid_to' is null then array['valid_to'] end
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
            or exists (select 1 from public.store_request_items i where i.item_id = old.id)
            or app.store_item_on_order(old.id)) then
      raise exception '« % » a déjà des mouvements, des demandes ou une commande en cours : son unité ne change plus. Retirez cet article et créez-en un autre.', old.name
        using errcode = '22023';
    end if;
  elsif tg_table_name = 'store_units' then
    -- Le nom est recopié sur les fiches, les demandes et les commandes : utilisé, il ne change plus de sens.
    if app.normalize_text(new.name) <> app.normalize_text(old.name) and app.store_unit_uses(old.organization_id, old.name) > 0 then
      raise exception 'L''unité « % » est utilisée par des articles : son nom ne change plus. Désactivez-la et créez-en une autre.', old.name using errcode = '22023';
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

create trigger a_capitalize before insert or update on public.store_movement_reasons
  for each row execute function app.capitalize_columns('name');
create trigger set_created_by before insert on public.store_movement_reasons for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.store_movement_reasons for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.store_movement_reasons for each row execute function app.audit_row('store');
create trigger guard_change before update or delete on public.store_movement_reasons for each row execute function app.guard_store();
create trigger guard_truncate before truncate on public.store_movement_reasons for each statement execute function app.guard_store();
alter table public.store_movement_reasons enable row level security;
revoke all on public.store_movement_reasons from anon;
revoke insert, update, delete, truncate, references, trigger on public.store_movement_reasons from authenticated;
grant select on public.store_movement_reasons to authenticated;
create policy store_movement_reasons_select on public.store_movement_reasons for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('store.view')));

-- -----------------------------------------------------------------------------
-- Motifs de départ d'une organisation
-- -----------------------------------------------------------------------------
create function app.create_store_reasons(p_organization_id uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.store_movement_reasons (organization_id, movement_type, name, requires_note, is_default)
  select p_organization_id, t.movement_type, v.name, t.note_required, v.is_default
  from (values ('DELIVERY', 'Livraison fournisseur', true), ('OPENING', 'Stock de départ', true), ('RETURN', 'Retour d''un service', true),
               ('ISSUE_SERVICE', 'Dotation à un service', true), ('TRANSFER_PHARMACY', 'Transfert vers la pharmacie', true), ('INTERNAL_USE', 'Consommation interne', true),
               ('LOSS', 'Perte', true), ('DAMAGE', 'Détérioration', true), ('EXPIRY', 'Péremption', true), ('DESTRUCTION', 'Destruction', true),
               ('SUPPLIER_RETURN', 'Retour au fournisseur', true), ('SUPPLIER_RETURN', 'Rappel de lot', false), ('OTHER_EXIT', 'Autre sortie autorisée', true),
               ('PUT_AWAY', 'Rangement', true), ('MOVE', 'Changement d''emplacement', true), ('MOVE', 'Réaffectation de stock', false),
               ('STORE_TRANSFER', 'Transfert entre magasins', true),
               ('QUARANTINE', 'Contrôle en cours', true), ('BLOCKED', 'Anomalie constatée', true), ('BLOCKED', 'Rappel de lot', false)) as v (movement_type, name, is_default)
  join app.store_reason_types() t on t.movement_type = v.movement_type
$$;
create or replace function app.organization_store_lists()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.create_store_lists(new.id);
  perform app.create_store_reasons(new.id);
  return null;
end;
$$;
select app.create_store_reasons(o.id) from public.organizations o;

-- -----------------------------------------------------------------------------
-- Aides
-- -----------------------------------------------------------------------------
-- Le motif d'un mouvement : celui choisi, vérifié, ou celui proposé en premier.
create function app.store_reason(p_organization_id uuid, p_type text, p_reason_id uuid, p_note text)
returns public.store_movement_reasons
language plpgsql
stable
set search_path = ''
as $$
declare
  v_row public.store_movement_reasons;
begin
  select r.* into v_row from public.store_movement_reasons r
  where r.organization_id = p_organization_id and r.movement_type = p_type
    and case when p_reason_id is null then r.is_default else r.id = p_reason_id end;
  if v_row.id is null then
    raise exception 'Ce motif ne va pas avec ce mouvement. Choisissez-en un autre.' using errcode = '22023';
  end if;
  if not v_row.is_active then
    raise exception 'Le motif « % » est désactivé. Rechargez la page et choisissez-en un autre.', v_row.name using errcode = '40001';
  end if;
  if v_row.requires_note and nullif(btrim(p_note), '') is null then
    raise exception 'Motif « % » : expliquez ce qui s''est passé.', v_row.name using errcode = '22023';
  end if;
  return v_row;
end;
$$;

-- Magasin (premier niveau) où se trouve un emplacement.
create function app.store_root(p_location_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  with recursive up as (
    select l.id, l.parent_id from public.store_locations l where l.id = p_location_id
    union all select l.id, l.parent_id from public.store_locations l join up on l.id = up.parent_id
  )
  select up.id from up where up.parent_id is null
$$;

-- Livraisons, remises, envois : le motif se pose de lui-même. Ce que la pharmacie constate à la réception n'en porte pas :
-- personne ne l'a choisi, et l'explication dit tout.
create function app.set_store_movement_reason()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_why public.store_movement_reasons;
begin
  v_why := app.store_reason(new.organization_id, case new.movement_type
             when 'RECEIPT' then (select r.kind from public.store_lots l join public.store_receipts r on r.id = l.receipt_id where l.id = new.lot_id)
             else new.movement_type end, null, new.reason);
  new.reason_id := v_why.id;
  new.reason_label := v_why.name;
  return new;
end;
$$;
create trigger b_reason before insert on public.store_movements for each row
  when (new.reason_id is null and new.movement_type in ('RECEIPT', 'ISSUE_SERVICE', 'TRANSFER_PHARMACY'))
  execute function app.set_store_movement_reason();

-- Une remise dont une partie est revenue ne s'annule plus en entier : le stock compterait deux fois ce qui est revenu.
create function app.check_store_issue_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Un retour en cours d'enregistrement tient ce verrou : l'attendre, puis compter.
  perform 1 from public.store_lots l where l.id = new.lot_id for update;
  if (select coalesce(sum(m.quantity), 0) from public.store_movements m where m.returned_movement_id = new.corrected_movement_id) > 0 then
    raise exception 'Des articles de cette remise sont déjà revenus au magasin : annulez d''abord leur retour.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_issue_cancel before insert on public.store_movements for each row
  when (new.movement_type = 'ISSUE_CANCEL') execute function app.check_store_issue_cancel();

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
  if new.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'INTERNAL_USE', 'OTHER_EXIT') and not app.store_lot_usable(v_lot) then
    raise exception 'Ce lot est en quarantaine, bloqué, rappelé ou périmé : il ne peut pas sortir pour être utilisé.' using errcode = '22023';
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

-- =============================================================================
-- Régler les motifs
-- =============================================================================
create function app.check_store_reason_right()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or app.current_organization_id() is null or not app.has_permission('store.manage_settings') then
    raise exception 'Vous n''avez pas le droit de régler les motifs du magasin.' using errcode = '42501';
  end if;
  return app.current_organization_id();
end;
$$;

create function public.save_store_reason(p_id uuid, p_movement_type text, p_name text, p_description text default null, p_requires_note boolean default false,
  p_is_default boolean default false, p_expected_updated_at timestamptz default null)
returns public.store_movement_reasons
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.check_store_reason_right();
  v_name text := app.optional_text(p_name, 80, 'Nom du motif');
  v_desc text := app.optional_text(p_description, 300, 'Description');
  v_type record;
  v_row  public.store_movement_reasons;
begin
  if v_name is null then
    raise exception 'Donnez un nom à ce motif.' using errcode = '22023';
  end if;
  -- Un motif à la fois par organisation : deux personnes ne changent pas ensemble celui proposé en premier.
  perform pg_advisory_xact_lock(hashtextextended('store_movement_reasons:' || v_org, 0));
  if p_id is not null then
    select r.* into v_row from public.store_movement_reasons r where r.id = p_id and r.organization_id = v_org for update;
    if v_row.id is null then
      raise exception 'Ce motif est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ce motif a été modifié entre-temps. Rechargez la page.' using errcode = '40001';
    end if;
    if p_movement_type is distinct from v_row.movement_type then
      raise exception 'Un motif garde son type de mouvement : créez-en un autre.' using errcode = '22023';
    end if;
  end if;
  select t.* into v_type from app.store_reason_types() t where t.movement_type = p_movement_type;
  if v_type.movement_type is null then
    raise exception 'Choisissez le type de mouvement.' using errcode = '22023';
  end if;
  if v_type.is_automatic and p_id is null then
    raise exception 'SIGAP pose lui-même le motif de ce mouvement : renommez celui qui existe.' using errcode = '22023';
  end if;
  if v_type.note_required and p_requires_note is not true then
    raise exception 'Une explication est toujours demandée pour ce mouvement.' using errcode = '22023';
  end if;
  if v_type.is_automatic and p_requires_note then
    raise exception 'Personne ne choisit ce motif : aucune explication ne peut être demandée.' using errcode = '22023';
  end if;
  if v_row.is_default and p_is_default is not true then
    raise exception 'Pour qu''il ne soit plus proposé en premier, ouvrez le motif qui doit le remplacer.' using errcode = '22023';
  end if;
  if p_is_default and p_id is not null and not v_row.is_active then
    raise exception 'Un motif désactivé ne peut pas être proposé en premier.' using errcode = '22023';
  end if;
  if p_is_default and not coalesce(v_row.is_default, false) then
    update public.store_movement_reasons set is_default = false where organization_id = v_org and movement_type = p_movement_type and is_default;
  end if;
  if p_id is null then
    insert into public.store_movement_reasons (organization_id, movement_type, name, description, requires_note, is_default)
    values (v_org, p_movement_type, v_name, v_desc, coalesce(p_requires_note, false), coalesce(p_is_default, false)) returning * into v_row;
  else
    update public.store_movement_reasons set name = v_name, description = v_desc, requires_note = coalesce(p_requires_note, false), is_default = coalesce(p_is_default, false)
    where id = p_id returning * into v_row;
  end if;
  return v_row;
exception when unique_violation then
  raise exception 'Un motif de ce type porte déjà ce nom.' using errcode = '23505';
end;
$$;
comment on function public.save_store_reason is 'Crée ou modifie un motif de mouvement (store.manage_settings). Les mouvements déjà enregistrés gardent leur texte.';

create function public.set_store_reason_active(p_id uuid, p_active boolean, p_reason text, p_expected_updated_at timestamptz)
returns public.store_movement_reasons
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_store_reason_right();
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_movement_reasons;
begin
  perform pg_advisory_xact_lock(hashtextextended('store_movement_reasons:' || v_org, 0));
  select r.* into v_row from public.store_movement_reasons r where r.id = p_id and r.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce motif est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at or p_active is null or p_active = v_row.is_active then
    raise exception 'Ce motif a été modifié entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if v_row.is_default then
    raise exception 'Ce motif est proposé en premier : choisissez d''abord celui qui le remplace.' using errcode = '22023';
  end if;
  if not p_active and v_reason is null then
    raise exception 'Indiquez pourquoi ce motif est désactivé.' using errcode = '22023';
  end if;
  perform app.set_audit_reason(v_reason);
  update public.store_movement_reasons set is_active = p_active where id = p_id returning * into v_row;
  perform app.set_audit_reason(null);
  return v_row;
end;
$$;
comment on function public.set_store_reason_active is 'Désactive un motif (il n''est plus proposé), ou le remet en service.';

-- =============================================================================
-- Noter un mouvement
-- =============================================================================
drop function public.record_store_exit(uuid, text, integer, text, date, uuid, uuid);
create or replace function public.record_store_exit(
  p_lot_id uuid, p_movement_type text, p_quantity integer, p_reason text default null, p_occurred_on date default null, p_request_id uuid default null,
  p_location_id uuid default null, p_reason_id uuid default null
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
  v_why    public.store_movement_reasons;
begin
  if p_request_id is not null then
    select m.* into v_row from public.store_movements m where m.organization_id = v_lot.organization_id and m.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.performed_by <> auth.uid() or v_row.lot_id <> p_lot_id or v_row.movement_type <> p_movement_type or -v_row.quantity <> p_quantity
         or (p_location_id is not null and v_row.location_id is distinct from p_location_id)
         or (p_reason_id is not null and v_row.reason_id is distinct from p_reason_id) then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if p_movement_type is null or p_movement_type <> all (app.store_exit_types()) then
    raise exception 'Choisissez ce qui s''est passé.' using errcode = '22023';
  end if;
  if p_movement_type = 'EXPIRY' and (v_lot.expiry_date is null or v_lot.expiry_date >= v_today) then
    raise exception 'Ce lot n''est pas périmé : choisissez un autre motif.' using errcode = '22023';
  end if;
  if p_movement_type in ('INTERNAL_USE', 'OTHER_EXIT') and exists (select 1 from public.store_items i where i.id = v_lot.item_id and i.kind = 'MEDICAL') then
    raise exception 'Un produit médical sort par la pharmacie : servez sa demande.' using errcode = '22023';
  end if;
  v_why := app.store_reason(v_lot.organization_id, p_movement_type, p_reason_id, v_reason);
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
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, reason_id, reason_label, reason, occurred_on, performed_by, request_id)
  values (v_lot.organization_id, v_lot.facility_id, v_lot.id, v_lot.item_id, p_movement_type, -p_quantity, v_lot.unit_cost, v_place,
          v_why.id, v_why.name, v_reason, coalesce(p_occurred_on, v_today), auth.uid(), p_request_id)
  returning * into v_row;
  perform app.emit_event('store.exit_recorded', 'store_lot', v_lot.id, v_lot.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_store_exit is
  'Sort d''un lot ce qui n''est remis à personne : consommation interne, perte, casse, péremption, destruction, retour au fournisseur, autre (store.manage_stock).';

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
  if v_old.movement_type <> all (app.store_exit_types()) then
    raise exception 'Ce mouvement ne s''annule pas ici.' using errcode = '22023';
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

drop function public.move_store_lot(uuid, uuid, uuid, integer, text, uuid);
drop function app.insert_store_move(public.store_lots, uuid, uuid, integer, text, uuid);
create or replace function app.insert_store_move(p_lot public.store_lots, p_from uuid, p_to uuid, p_quantity integer, p_reason text, p_request_id uuid, p_reason_id uuid default null)
returns public.store_movements
language plpgsql
set search_path = ''
as $$
declare
  v_out uuid := gen_random_uuid();
  v_in  uuid := gen_random_uuid();
  v_row public.store_movements;
  -- D'un magasin à un autre du même établissement, c'est un transfert.
  v_why public.store_movement_reasons := app.store_reason(p_lot.organization_id, case when p_from is null then 'PUT_AWAY'
    when app.store_root(p_from) <> app.store_root(p_to) then 'STORE_TRANSFER' else 'MOVE' end, p_reason_id, p_reason);
begin
  insert into public.store_movements (id, organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost,
                                      location_id, moved_from_id, reason_id, reason_label, reason, performed_by, request_id)
  values (v_out, p_lot.organization_id, p_lot.facility_id, p_lot.id, p_lot.item_id, 'MOVE_OUT', -p_quantity, p_lot.unit_cost,
          p_from, null, v_why.id, v_why.name, p_reason, auth.uid(), null),
         (v_in, p_lot.organization_id, p_lot.facility_id, p_lot.id, p_lot.item_id, 'MOVE_IN', p_quantity, p_lot.unit_cost,
          p_to, v_out, v_why.id, v_why.name, p_reason, auth.uid(), p_request_id);
  select m.* into v_row from public.store_movements m where m.id = v_in;
  return v_row;
end;
$$;
create or replace function public.move_store_lot(
  p_lot_id uuid, p_from_location_id uuid, p_to_location_id uuid, p_quantity integer, p_reason text default null, p_request_id uuid default null,
  p_reason_id uuid default null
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
         or v_row.location_id is distinct from p_to_location_id or v_row.quantity <> p_quantity or (p_reason_id is not null and v_row.reason_id is distinct from p_reason_id)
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
  return app.insert_store_move(v_lot, p_from_location_id, p_to_location_id, p_quantity, v_reason, p_request_id, p_reason_id);
end;
$$;
comment on function public.move_store_lot is 'Range un lot, le déplace, ou le transfère dans un autre magasin de l''établissement (store.manage_stock).';

-- Retours des services ----------------------------------------------------------
-- Qui a demandé, et qui a reçu, une remise.
create function app.store_issue_people(p_handover_id uuid)
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select array_remove(array[h.received_by, r.requested_by], null)
  from public.store_handovers h join public.store_requests r on r.id = h.store_request_id where h.id = p_handover_id
$$;

create function public.record_store_return(p_movement_id uuid, p_quantity integer, p_returned_by uuid, p_reason_id uuid default null, p_note text default null,
  p_location_id uuid default null, p_request_id uuid default null)
returns public.store_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := app.optional_text(p_note, 300, 'Explication');
  v_lot  public.store_lots;
  v_old  public.store_movements;
  v_row  public.store_movements;
  v_why  public.store_movement_reasons;
  v_left integer;
  v_people uuid[];
begin
  v_lot := app.lock_store_lot((select m.lot_id from public.store_movements m where m.id = p_movement_id));
  if p_request_id is not null then
    select m.* into v_row from public.store_movements m where m.organization_id = v_lot.organization_id and m.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.performed_by <> auth.uid() or v_row.movement_type <> 'RETURN' or v_row.returned_movement_id <> p_movement_id or v_row.quantity is distinct from p_quantity
         or v_row.returned_by is distinct from p_returned_by or v_row.location_id is distinct from p_location_id
         or (p_reason_id is not null and v_row.reason_id is distinct from p_reason_id) then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  select m.* into v_old from public.store_movements m where m.id = p_movement_id;
  if v_old.movement_type <> 'ISSUE_SERVICE' then
    raise exception 'Seul ce qui a été remis à un service revient ici.' using errcode = '22023';
  end if;
  v_people := app.store_issue_people(v_old.handover_id);
  if auth.uid() = any (v_people) then
    raise exception 'Vous avez demandé ou reçu ces articles : une autre personne note leur retour.' using errcode = '42501';
  end if;
  if v_old.performed_at < now() - interval '1 year' then
    raise exception 'Cette remise a plus d''un an : ses articles ne reviennent plus en stock.' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_movements m where m.corrected_movement_id = p_movement_id) then
    raise exception 'Cette remise a été annulée : tout est déjà revenu en stock.' using errcode = '22023';
  end if;
  v_left := -v_old.quantity - (select coalesce(sum(m.quantity), 0) from public.store_movements m where m.returned_movement_id = p_movement_id);
  if p_quantity is null or p_quantity not between 1 and v_left then
    raise exception 'Quantité rendue : au plus ce que le service a encore reçu de cette remise (%).', v_left using errcode = '22023';
  end if;
  if p_returned_by is null or p_returned_by = auth.uid()
     or not exists (select 1 from public.profiles pr where pr.id = p_returned_by and pr.organization_id = v_lot.organization_id)
     or not app.user_has_permission(p_returned_by, 'store.request', v_lot.facility_id) then
    raise exception 'Indiquez la personne du service qui rapporte les articles.' using errcode = '22023';
  end if;
  if v_note is null and not p_returned_by = any (v_people) then
    raise exception 'Cette personne n''a ni demandé ni reçu ces articles : expliquez pourquoi elle les rapporte.' using errcode = '22023';
  end if;
  v_why := app.store_reason(v_lot.organization_id, 'RETURN', p_reason_id, v_note);
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, returned_movement_id, returned_by,
                                      reason_id, reason_label, reason, occurred_on, performed_by, request_id)
  values (v_lot.organization_id, v_lot.facility_id, v_lot.id, v_lot.item_id, 'RETURN', p_quantity, v_old.unit_cost, app.store_open_location(v_lot.facility_id, p_location_id),
          p_movement_id, p_returned_by, v_why.id, v_why.name, v_note, app.org_today(v_lot.organization_id), auth.uid(), p_request_id)
  returning * into v_row;
  perform app.emit_event('store.return_recorded', 'store_lot', v_lot.id, v_lot.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_store_return is
  'Remet en stock, dans son lot d''origine, ce qu''un service rapporte en bon état, dans la limite de ce qu''il a reçu (store.manage_stock).';

create function public.cancel_store_return(p_movement_id uuid, p_reason text)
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
  v_place  record;
begin
  v_lot := app.lock_store_lot((select m.lot_id from public.store_movements m where m.id = p_movement_id));
  select m.* into v_old from public.store_movements m where m.id = p_movement_id;
  if v_old.movement_type <> 'RETURN' then
    raise exception 'Ce mouvement ne s''annule pas ici.' using errcode = '22023';
  end if;
  if auth.uid() = v_old.returned_by or auth.uid() = any (app.store_issue_people((select m.handover_id from public.store_movements m where m.id = v_old.returned_movement_id))) then
    raise exception 'Vous avez demandé, reçu ou rapporté ces articles : une autre personne annule ce retour.' using errcode = '42501';
  end if;
  if exists (select 1 from public.store_movements m where m.corrected_movement_id = p_movement_id) then
    raise exception 'Ce retour est déjà annulé.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi ce retour est annulé.' using errcode = '22023';
  end if;
  if v_old.performed_at < now() - interval '7 days' then
    raise exception 'Un retour s''annule dans les 7 jours.' using errcode = '22023';
  end if;
  -- Là où ils ont été rangés, sinon là où le lot a été déplacé depuis.
  select p.location_id into v_place from app.store_lot_places p where p.lot_id = v_lot.id and p.quantity >= v_old.quantity
  order by (p.location_id is not distinct from v_old.location_id) desc, p.quantity desc, p.location_id limit 1;
  if not found then
    raise exception 'Il n''y a plus assez de ce lot au même endroit pour annuler ce retour. Regroupez-le d''abord, ou vérifiez ce qui en est ressorti.' using errcode = '22023';
  end if;
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, returned_movement_id, corrected_movement_id, reason, performed_by)
  values (v_lot.organization_id, v_lot.facility_id, v_lot.id, v_lot.item_id, 'RETURN_CANCEL', -v_old.quantity, v_old.unit_cost, v_place.location_id, v_old.returned_movement_id, v_old.id, v_reason, auth.uid())
  returning * into v_row;
  perform app.emit_event('store.return_cancelled', 'store_lot', v_lot.id, v_lot.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_store_return is 'Annule un retour noté par erreur, dans les 7 jours (store.manage_stock).';

create function public.store_returnable(p_facility_id uuid)
returns table (movement_id uuid, request_id uuid, handover_number varchar, handed_at timestamptz, received_by uuid, received_by_name varchar, requested_by uuid, service_id uuid, service_name varchar,
               item_id uuid, item_name varchar, unit_label varchar, batch_number varchar, expiry_date date, lot_state text, quantity integer, quantity_returned integer, location_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.manage_stock', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de gérer le stock du magasin.' using errcode = '42501';
  end if;
  return query
  select m.id, r.id, h.handover_number, h.handed_at, h.received_by, pr.display_name::varchar, r.requested_by, sv.id, sv.name::varchar, i.id, i.name, i.unit_label, l.batch_number, l.expiry_date,
         app.store_lot_state(l), -m.quantity, b.quantity::integer, app.store_home_location(p_facility_id, i)
  from public.store_movements m
  join public.store_handovers h on h.id = m.handover_id and h.status = 'RECEIVED'
  join public.store_requests r on r.id = h.store_request_id
  join public.services sv on sv.id = r.service_id
  join public.store_items i on i.id = m.item_id
  join public.store_lots l on l.id = m.lot_id
  left join public.profiles pr on pr.id = h.received_by
  cross join lateral (select coalesce(sum(x.quantity), 0) as quantity from public.store_movements x where x.returned_movement_id = m.id) b
  where m.facility_id = p_facility_id and m.movement_type = 'ISSUE_SERVICE' and m.performed_at >= now() - interval '1 year' and b.quantity < -m.quantity
  order by h.handed_at desc, i.name, m.id;
end;
$$;
comment on function public.store_returnable is 'Ce que les services ont reçu depuis un an et n''ont pas rendu (store.manage_stock).';

-- =============================================================================
-- Quarantaine, blocage : motif
-- =============================================================================
drop function public.hold_store_lot(uuid, text, text, uuid);
create or replace function public.hold_store_lot(p_lot_id uuid, p_hold_type text, p_reason text, p_current_hold_id uuid default null, p_reason_id uuid default null)
returns public.store_lot_holds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_lot    public.store_lots;
  v_open   public.store_lot_holds;
  v_row    public.store_lot_holds;
  v_why    public.store_movement_reasons;
begin
  select l.* into v_lot from public.store_lots l where l.id = p_lot_id and l.organization_id = app.current_organization_id();
  if v_lot.id is not null then
    perform app.lock_store_stock(v_lot.facility_id, array[v_lot.item_id]);
  end if;
  v_lot := app.lock_store_lot(p_lot_id);
  if p_hold_type is null or p_hold_type not in ('QUARANTINE', 'BLOCKED') then
    raise exception 'Choisissez : quarantaine ou blocage.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi ce lot ne doit plus sortir.' using errcode = '22023';
  end if;
  v_why := app.store_reason(v_lot.organization_id, p_hold_type, p_reason_id, v_reason);
  select h.* into v_open from public.store_lot_holds h where h.id = app.store_lot_hold(v_lot) for update;
  if v_open.id is distinct from p_current_hold_id or v_open.hold_type = p_hold_type then
    raise exception 'L''état de ce lot a changé entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if v_open.id is not null then
    update public.store_lot_holds
       set ended_at = now(), ended_by = auth.uid(), end_reason = case p_hold_type when 'BLOCKED' then 'Passé en blocage' else 'Passé en quarantaine' end
     where id = v_open.id;
  end if;
  insert into public.store_lot_holds (organization_id, facility_id, item_id, lot_id, hold_type, reason_id, reason_label, reason, started_by)
  values (v_lot.organization_id, v_lot.facility_id, v_lot.item_id, v_lot.id, p_hold_type, v_why.id, v_why.name, v_reason, auth.uid())
  returning * into v_row;
  perform app.emit_event('store.lot_held', 'store_lot', v_lot.id, v_lot.facility_id, jsonb_build_object('hold_type', p_hold_type));
  return v_row;
end;
$$;
comment on function public.hold_store_lot is 'Met un lot en quarantaine ou le bloque, avec un motif : il ne sort plus et ne compte plus comme disponible (store.manage_stock).';
drop function public.store_lot_states(uuid);
create or replace function public.store_lot_states(p_facility_id uuid)
returns table (lot_id uuid, item_id uuid, item_name varchar, kind varchar, unit_label varchar, batch_number varchar, expiry_date date, quantity integer,
               state text, places text, received_on date, hold_id uuid, hold_type varchar, hold_label varchar, hold_reason varchar, held_at timestamptz, held_by_name varchar,
               can_hold boolean, can_release boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_all boolean := app.store_lot_reader(p_facility_id);
begin
  return query
  select l.id, i.id, i.name, i.kind, i.unit_label, l.batch_number, l.expiry_date, l.quantity_available, app.store_lot_state(l),
         (select string_agg(coalesce(s.full_code, 'à ranger'), ', ' order by s.full_code) from app.store_lot_places p left join public.store_locations s on s.id = p.location_id
          where p.lot_id = l.id),
         r.received_on, h.id, h.hold_type, h.reason_label, h.reason, h.started_at, pr.display_name::varchar,
         app.has_permission('store.manage_stock', p_facility_id),
         h.id is not null and app.has_permission(case i.kind when 'MEDICAL' then 'store.release_medical' else 'store.manage_stock' end, p_facility_id)
  from public.store_lots l
  join public.store_items i on i.id = l.item_id
  join public.store_receipts r on r.id = l.receipt_id
  left join public.store_lot_holds h on h.id = app.store_lot_hold(l)
  left join public.profiles pr on pr.id = h.started_by
  where l.facility_id = p_facility_id and l.quantity_available > 0 and (v_all or i.kind = 'MEDICAL')
  order by l.expiry_date nulls last, i.name, l.batch_number, r.received_on, l.id;
end;
$$;
comment on function public.store_lot_states is 'Lots en stock avec leur état (store.view), ou seulement les médicaux (store.release_medical).';
drop function public.store_lot_hold_history(uuid, text, integer, integer);
create or replace function public.store_lot_hold_history(p_facility_id uuid, p_search text default null, p_offset integer default 0, p_limit integer default 50)
returns table (id uuid, item_id uuid, item_name varchar, batch_number varchar, hold_type varchar, reason_label varchar, reason varchar, started_at timestamptz, started_by_name varchar,
               ended_at timestamptz, ended_by_name varchar, end_reason varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_all    boolean := app.store_lot_reader(p_facility_id);
  v_search text := app.normalize_text(app.optional_text(p_search, 100, 'Recherche'));
begin
  return query
  select h.id, i.id, i.name, l.batch_number, h.hold_type, h.reason_label, h.reason, h.started_at, a.display_name::varchar, h.ended_at, b.display_name::varchar, h.end_reason
  from public.store_lot_holds h
  join public.store_items i on i.id = h.item_id
  join public.store_lots l on l.id = h.lot_id
  join public.profiles a on a.id = h.started_by
  left join public.profiles b on b.id = h.ended_by
  where h.facility_id = p_facility_id and (v_all or i.kind = 'MEDICAL')
    and (coalesce(v_search, '') = '' or strpos(app.normalize_text(i.name || ' ' || coalesce(l.batch_number, '')), v_search) > 0)
  order by h.started_at desc, h.id
  offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
comment on function public.store_lot_hold_history is 'Quarantaines et blocages passés et en cours, les plus récents d''abord (store.view, ou les médicaux pour store.release_medical).';

-- À l'entrée : un numéro de lot déjà bloqué entre bloqué, et l'écran prévient.
create function public.store_held_batches(p_facility_id uuid)
returns table (item_id uuid, batch_number varchar, hold_type varchar, hold_label varchar, hold_reason varchar, held_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.check_store_view_right(p_facility_id);
  return query
  select distinct on (h.item_id, l.batch_number) h.item_id, l.batch_number, h.hold_type, h.reason_label, h.reason, h.started_at
  from public.store_lot_holds h join public.store_lots l on l.id = h.lot_id
  where h.facility_id = p_facility_id and h.ended_at is null and l.batch_number is not null
  order by h.item_id, l.batch_number, h.started_at;
end;
$$;
comment on function public.store_held_batches is 'Numéros de lot en quarantaine ou bloqués, même s''il n''en reste plus en stock (store.view).';

-- =============================================================================
-- Lire les mouvements
-- =============================================================================
drop function public.store_handover_lines(uuid);
create or replace function public.store_handover_lines(p_handover_id uuid)
returns table (movement_id uuid, item_id uuid, product_id uuid, name varchar, unit_label varchar, batch_number varchar, expiry_date date,
               quantity integer, quantity_refused integer, refusal_reason varchar, usable boolean, location_code varchar, quantity_returned integer)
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
  select m.id, i.id, i.product_id, i.name, i.unit_label, l.batch_number, l.expiry_date, -m.quantity, coalesce(x.quantity, 0), x.reason, app.store_lot_usable(l), s.full_code,
         coalesce((select sum(b.quantity) from public.store_movements b where b.returned_movement_id = m.id), 0)::integer
  from public.store_movements m
  join public.store_items i on i.id = m.item_id
  join public.store_lots l on l.id = m.lot_id
  left join public.store_locations s on s.id = m.location_id
  left join public.store_movements x on x.corrected_movement_id = m.id and x.movement_type = 'TRANSFER_REFUSED'
  where m.handover_id = p_handover_id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY')
  order by i.name, l.expiry_date, s.full_code;
end;
$$;
comment on function public.store_handover_lines is 'Lignes d''une remise ou d''un envoi, avec ce qui a été refusé ou rendu : demandeur, receveur, magasin, pharmacie.';

create function public.store_movement_list(p_facility_id uuid, p_types text[] default null, p_reason_id uuid default null, p_search text default null,
  p_from date default null, p_to date default null, p_offset integer default 0, p_limit integer default 50, p_item_id uuid default null)
returns table (id uuid, performed_at timestamptz, performed_by_name varchar, movement_type varchar, reason_label varchar, reason varchar, quantity integer, value bigint,
               item_id uuid, item_name varchar, unit_label varchar, batch_number varchar, location_code varchar, from_code varchar, service_name varchar, document_number varchar,
               supplier_name varchar, returned_by_name varchar, handover_id uuid, corrected boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org    uuid := app.check_store_view_right(p_facility_id);
  v_search text := app.normalize_text(app.optional_text(p_search, 100, 'Recherche'));
begin
  return query
  select m.id, m.performed_at, p.display_name::varchar, m.movement_type, m.reason_label, m.reason, m.quantity, round(m.quantity * m.unit_cost)::bigint,
         i.id, i.name, i.unit_label, l.batch_number, s.full_code, f.full_code, sv.name::varchar,
         coalesce(h.handover_number, case when m.movement_type in ('RECEIPT', 'RECEIPT_CANCEL', 'SUPPLIER_RETURN') then rc.receipt_number end),
         case when m.movement_type in ('RECEIPT', 'RECEIPT_CANCEL', 'SUPPLIER_RETURN') then sp.name end::varchar,
         b.display_name::varchar, m.handover_id, exists (select 1 from public.store_movements x where x.corrected_movement_id = m.id)
  from public.store_movements m
  join public.store_items i on i.id = m.item_id
  join public.store_lots l on l.id = m.lot_id
  join public.store_receipts rc on rc.id = l.receipt_id
  left join public.pharmacy_suppliers sp on sp.id = rc.supplier_id
  join public.profiles p on p.id = m.performed_by
  left join public.profiles b on b.id = m.returned_by
  left join public.store_locations s on s.id = m.location_id
  -- Un déplacement est écrit en deux mouvements : une seule ligne, avec l'endroit d'où il vient.
  left join public.store_movements o on o.id = m.moved_from_id
  left join public.store_locations f on f.id = o.location_id
  left join public.store_movements g on g.id = m.returned_movement_id
  left join public.store_handovers h on h.id = coalesce(g.handover_id, m.handover_id)
  left join public.store_requests r on r.id = h.store_request_id
  left join public.services sv on sv.id = r.service_id
  where m.organization_id = v_org and m.facility_id = p_facility_id and m.movement_type <> 'MOVE_OUT'
    and (p_types is null or m.movement_type = any (p_types))
    and (p_reason_id is null or m.reason_id = p_reason_id)
    and (p_item_id is null or m.item_id = p_item_id)
    and (coalesce(v_search, '') = '' or strpos(app.normalize_text(concat_ws(' ', i.name, l.batch_number, sv.name, sp.name, h.handover_number, rc.receipt_number)), v_search) > 0)
    -- Heure du Bénin.
    and (p_from is null or m.performed_at >= p_from::timestamp at time zone 'Africa/Porto-Novo')
    and (p_to is null or m.performed_at < (p_to + 1)::timestamp at time zone 'Africa/Porto-Novo')
  order by m.performed_at desc, m.id
  offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
comment on function public.store_movement_list is 'Mouvements du magasin, les plus récents d''abord, par type, motif, période ou recherche (store.view).';

-- Le stock et les tableaux de bord comptent les nouveaux mouvements ----------------
create or replace function public.store_stock(p_facility_id uuid)
returns table (item_id uuid, kind varchar, category_id uuid, category varchar, subcategory varchar, code varchar, name varchar, unit_label varchar,
               purchase_unit varchar, units_per_purchase_unit integer, issue_unit varchar, consumption_unit varchar, units jsonb, status varchar,
               location_code varchar, stock_places text, quantity_to_put_away bigint, home_location_id uuid, storage_instructions varchar,
               is_watched boolean, critical_level integer, safety_level integer, minimum_level integer, maximum_level integer, lead_days integer,
               reorder_quantity integer, own_lot_tracking varchar, lot_tracking text, rule_updated_at timestamptz,
               quantity_physical bigint, quantity_usable bigint, quantity_reserved bigint, quantity_available bigint, quantity_blocked bigint,
               quantity_expired bigint, quantity_awaited bigint, quantity_expected bigint, quantity_in_progress bigint, quantity_issued bigint, next_expiry date, expiry_days integer,
               alerts text[], suggested_quantity bigint, stock_value bigint, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org    uuid := app.check_store_view_right(p_facility_id);
  v_today  date := app.org_today(v_org);
  v_on     text[];
  v_delays integer[];
begin
  select array_agg(a.alert_key) into v_on from app.store_alerts_in_use(p_facility_id, v_org) a where a.is_active;
  select a.delays into v_delays from app.store_alerts_in_use(p_facility_id, v_org) a where a.alert_key = 'EXPIRING';
  return query
  with lots as (
    select l.item_id, l.quantity_available as qty, l.unit_cost, l.expiry_date, app.store_lot_state(l) as state
    from public.store_lots l where l.facility_id = p_facility_id
  ), s as (
    select l.item_id, coalesce(sum(l.qty), 0)::bigint as physical,
           coalesce(sum(l.qty) filter (where l.state = 'USABLE'), 0)::bigint as usable,
           coalesce(sum(l.qty) filter (where l.state in ('QUARANTINE', 'BLOCKED', 'RECALLED')), 0)::bigint as blocked,
           coalesce(sum(l.qty) filter (where l.state = 'EXPIRED'), 0)::bigint as expired,
           min(l.expiry_date) filter (where l.state = 'USABLE' and l.qty > 0) as next_expiry,
           round(coalesce(sum(l.qty * l.unit_cost) filter (where l.state = 'USABLE'), 0))::bigint as value
    from lots l group by l.item_id
  ), places as (
    select l.item_id, string_agg(distinct x.full_code, ', ' order by x.full_code) as codes,
           coalesce(sum(p.quantity) filter (where p.location_id is null), 0)::bigint as to_put_away
    from public.store_lots l join app.store_lot_places p on p.lot_id = l.id
    left join public.store_locations x on x.id = p.location_id
    where l.facility_id = p_facility_id and l.quantity_available > 0 group by l.item_id
  ), issued as (
    -- Sorties des 90 derniers jours, annulations et retours déduits.
    select m.item_id, greatest(-sum(m.quantity), 0)::bigint as qty from public.store_movements m
    where m.facility_id = p_facility_id
      and (m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'ISSUE_CANCEL', 'TRANSFER_REFUSED', 'INTERNAL_USE', 'RETURN', 'RETURN_CANCEL')
           or (m.movement_type = 'EXIT_CANCEL' and exists (select 1 from public.store_movements o where o.id = m.corrected_movement_id and o.movement_type = 'INTERNAL_USE')))
      -- Le retour d'une remise plus ancienne ne diminue pas la consommation récente.
      and (m.returned_movement_id is null or exists (select 1 from public.store_movements o where o.id = m.returned_movement_id and o.performed_at >= now() - interval '90 days'))
      and m.performed_at >= now() - interval '90 days' group by m.item_id
  ), waiting as (
    select ri.item_id, sum(ri.quantity_requested - ri.quantity_served)::bigint as qty
    from public.store_request_items ri join public.store_requests r on r.id = ri.store_request_id
    where r.facility_id = p_facility_id and r.status in ('SUBMITTED', 'PARTIALLY_SERVED') group by ri.item_id
  ), base as (
    select i as item, r as rule, s.item_id is not null as held, coalesce(s.physical, 0) as physical, coalesce(s.usable, 0) as usable, coalesce(s.blocked, 0) as blocked,
           coalesce(s.expired, 0) as expired, s.next_expiry, coalesce(s.value, 0) as value, coalesce(a.qty, 0) as awaited,
           least(coalesce(a.qty, 0), coalesce(s.usable, 0)) as reserved, coalesce(e.on_order, 0) as on_order, coalesce(e.in_progress, 0) as in_progress,
           coalesce(d.qty, 0) as issued, app.store_order_level(r) as level,
           case when 'EXPIRING' = any (v_on) then (select min(x) from unnest(v_delays) x where s.next_expiry <= v_today + x) end as tier
    from public.store_items i
    left join public.store_item_rules r on r.item_id = i.id and r.facility_id = p_facility_id
    left join s on s.item_id = i.id
    left join waiting a on a.item_id = i.id
    left join app.store_expected(p_facility_id) e on e.item_id = i.id
    left join issued d on d.item_id = i.id
    where i.organization_id = v_org and (i.status = 'ACTIVE' or coalesce(s.physical, 0) > 0)
  )
  select (b.item).id, (b.item).kind, (b.item).category_id, coalesce(cr.name, c.name), case when cr.id is not null then c.name end, p.code, (b.item).name,
         (b.item).unit_label, (b.item).purchase_unit, (b.item).units_per_purchase_unit, (b.item).issue_unit, (b.item).consumption_unit, app.store_units_json((b.item).id),
         (b.item).status, h.full_code, w.codes, coalesce(w.to_put_away, 0), app.store_home_location(p_facility_id, b.item), coalesce(k.instructions, kr.instructions),
         coalesce((b.rule).is_watched, true), coalesce((b.rule).critical_level, 0), (b.rule).safety_level, (b.rule).minimum_level, (b.rule).maximum_level,
         (b.rule).lead_days, (b.rule).reorder_quantity, (b.rule).lot_tracking, app.store_lot_tracking(p_facility_id, b.item), (b.rule).updated_at,
         b.physical, b.usable, b.reserved, b.usable - b.reserved, b.blocked, b.expired, b.awaited, b.on_order, b.in_progress, b.issued, b.next_expiry, b.tier,
         array_remove(array[
           -- Une seule alerte de niveau par article : la plus grave parmi celles qui sont activées.
           case when (b.item).status = 'ACTIVE' then
             case when b.usable = 0 and (b.level is not null or b.held or b.awaited > 0) then 'OUT_OF_STOCK'
                  when 'CRITICAL' = any (v_on) and (b.rule).is_watched and (b.rule).critical_level > 0 and b.usable - b.reserved <= (b.rule).critical_level then 'CRITICAL'
                  when 'MINIMUM' = any (v_on) and (b.rule).is_watched and b.usable - b.reserved <= coalesce((b.rule).minimum_level, (b.rule).safety_level) then 'MINIMUM' end end,
           case when b.expired > 0 then 'EXPIRED' end,
           case when b.tier is not null then 'EXPIRING' end,
           case when b.blocked > 0 then 'HELD' end,
           case when 'NO_LEVEL' = any (v_on) and (b.item).status = 'ACTIVE' and b.level is null and coalesce((b.rule).is_watched, true) and b.physical > 0 then 'NO_LEVEL' end], null),
         case when (b.item).status = 'ACTIVE' then app.store_restock(b.rule, b.usable - b.awaited, b.on_order + b.in_progress, (b.item).units_per_purchase_unit) else 0 end
           * (b.item).units_per_purchase_unit,
         b.value, (b.item).updated_at
  from base b
  -- Emplacement principal prévu, et où l'article se trouve vraiment.
  left join lateral (select x.full_code from public.store_item_locations y join public.store_locations x on x.id = y.location_id and x.is_active
                     where y.item_id = (b.item).id and y.facility_id = p_facility_id and y.is_primary) h on true
  left join places w on w.item_id = (b.item).id
  join public.store_categories c on c.id = (b.item).category_id
  left join public.store_categories cr on cr.id = c.parent_id
  left join public.store_category_rules k on k.category_id = c.id and k.facility_id = p_facility_id
  left join public.store_category_rules kr on kr.category_id = cr.id and kr.facility_id = p_facility_id
  left join public.pharmacy_products p on p.id = (b.item).product_id
  order by (b.item).name;
end;
$$;
create or replace function app.dashboard_magasinier(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  w      record;
  v_on   text[];
  v_late integer;
  v_wait integer;
  v_near integer;
begin
  select * into w from app.dash_periods(app.current_organization_id());
  -- Seules les alertes activées paraissent, avec leurs délais.
  select array_agg(a.alert_key) filter (where a.is_active), max(a.delays[1]) filter (where a.alert_key = 'DELIVERY'), max(a.delays[1]) filter (where a.alert_key = 'PURCHASE'),
         -- Le plus court des délais de péremption, s'il y en a plusieurs.
         max(a.delays[cardinality(a.delays)]) filter (where a.alert_key = 'EXPIRING' and cardinality(a.delays) > 1)
    into v_on, v_late, v_wait, v_near
  from app.store_alerts_in_use(p_facility_id, app.current_organization_id()) a;
  return (
    with stock as (select * from public.store_stock(p_facility_id))
    select jsonb_build_object(
      'tasks', jsonb_build_array(
        (select app.dash_task('store_requests_to_serve', count(*), count(*) filter (where r.priority = 'URGENT'))
         from public.store_requests r where r.facility_id = p_facility_id and r.status in ('SUBMITTED', 'PARTIALLY_SERVED')),
        (select app.dash_task('store_deliveries', count(*), count(*) filter (where 'DELIVERY' = any (v_on) and app.store_order_due(o) + v_late < w.today))
         from public.purchase_orders o where o.facility_id = p_facility_id
           and (app.dash_order_open(o) or (o.status = 'CLOSED' and app.purchase_order_correctable(o.id)
                                           and exists (select 1 from public.purchase_order_items i where i.purchase_order_id = o.id
                                                       and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit)))),
        app.dash_task('store_out', count(*) filter (where 'OUT_OF_STOCK' = any (s.alerts)), count(*) filter (where 'OUT_OF_STOCK' = any (s.alerts) and s.suggested_quantity > 0)),
        (select app.dash_task('store_in_transit', count(*)) from public.store_handovers h where h.facility_id = p_facility_id and h.status = 'IN_TRANSIT'),
        app.dash_task('store_expired', count(*) filter (where 'EXPIRED' = any (s.alerts)), count(*) filter (where 'EXPIRED' = any (s.alerts))),
        app.dash_task('store_held', count(*) filter (where 'HELD' = any (s.alerts))))
        || case when 'CRITICAL' = any (v_on) then jsonb_build_array(app.dash_task('store_at_critical', count(*) filter (where 'CRITICAL' = any (s.alerts)))) else '[]'::jsonb end
        || case when 'MINIMUM' = any (v_on) then jsonb_build_array(app.dash_task('store_below_minimum', count(*) filter (where 'MINIMUM' = any (s.alerts)))) else '[]'::jsonb end
        || case when 'EXPIRING' = any (v_on) then jsonb_build_array(app.dash_task('store_expiring', count(*) filter (where 'EXPIRING' = any (s.alerts)),
                                                                                 count(*) filter (where s.expiry_days = v_near))) else '[]'::jsonb end
        || case when 'PURCHASE' = any (v_on) then jsonb_build_array(
             (select app.dash_task('store_purchases_waiting', count(*)) from public.purchase_requests r
              where r.facility_id = p_facility_id and r.requested_by = auth.uid() and r.status in ('TO_PRICE', 'SUBMITTED')
                -- Sans nouvelle depuis : ni prix, ni avis, ni correction.
                and greatest(r.requested_at, r.updated_at, (select max(p.decided_at) from public.purchase_approvals p where p.purchase_request_id = r.id))
                    < now() - make_interval(days => v_wait))) else '[]'::jsonb end
        || case when 'NO_LEVEL' = any (v_on) then jsonb_build_array(app.dash_task('store_without_level', count(*) filter (where 'NO_LEVEL' = any (s.alerts)))) else '[]'::jsonb end,
      'figures', jsonb_build_array(
        app.dash_figure('store_out_of_stock', count(*) filter (where 'OUT_OF_STOCK' = any (s.alerts)), null, count(*) filter (where s.status = 'ACTIVE')),
        app.dash_figure('store_value', coalesce(sum(s.stock_value), 0)),
        (select app.dash_figure('store_loss_month', coalesce(round(-sum(m.quantity * m.unit_cost)), 0))
         from public.store_movements m
         where m.facility_id = p_facility_id and m.movement_type in ('LOSS', 'DAMAGE', 'EXPIRY', 'DESTRUCTION') and m.performed_at >= w.month_start
           and not exists (select 1 from public.store_movements x where x.corrected_movement_id = m.id))),
      'chart', (
        select jsonb_build_object('key', 'store_issues', 'points',
                                  coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'values', jsonb_build_array(x.value)) order by x.value desc, x.label), '[]'::jsonb))
        from (select coalesce(sv.name, 'Pharmacie') as label, round(-sum(m.quantity * m.unit_cost))::bigint as value
              from public.store_movements m
              -- Ce qu'un service rend se déduit de ce qu'il a reçu ce mois.
              left join public.store_movements o on o.id = m.returned_movement_id
              join public.store_handovers h on h.id = coalesce(o.handover_id, m.handover_id)
              join public.store_requests r on r.id = h.store_request_id
              left join public.services sv on sv.id = r.service_id
              where m.facility_id = p_facility_id and m.performed_at >= w.month_start and coalesce(o.performed_at, m.performed_at) >= w.month_start and (m.request_item_id is not null or m.returned_movement_id is not null)
              group by sv.name) x where x.value > 0))
    from stock s);
end;
$$;

-- Historique des réglages ----------------------------------------------------------
create or replace function public.store_settings_history(p_facility_id uuid, p_section text default null, p_search text default null,
  p_from date default null, p_to date default null, p_before_id bigint default null, p_limit integer default 50)
returns TABLE(id bigint, occurred_at timestamptz, author varchar, section text, action varchar, label text, changes jsonb, reason varchar)
language plpgsql
stable SECURITY DEFINER
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- Le pharmacien, qui règle le médical, lit les rubriques des unités et des catégories.
  v_lists  boolean := not app.has_permission('store.view', p_facility_id) and app.has_permission('pharmacy.manage_catalog', p_facility_id)
                      and p_facility_id in (select app.current_facility_ids());
  v_org    uuid := case when v_lists then app.check_store_list_right('MEDICAL') else app.check_store_view_right(p_facility_id) end;
  v_search text := app.normalize_text(app.optional_text(p_search, 100, 'Recherche'));
begin
  if p_section is not null and p_section not in ('LOCATIONS', 'CODE_RULES', 'ITEM_LOCATIONS', 'DESTINATIONS', 'ITEMS', 'UNITS', 'CATEGORIES',
                                                  'RULES', 'CATEGORY_RULES', 'LOTS', 'ALERTS', 'REASONS') then
    raise exception 'Rubrique inconnue.' using errcode = '22023';
  end if;
  if v_lists and p_section not in ('UNITS', 'CATEGORIES') then
    raise exception 'Cette rubrique est réservée au magasin.' using errcode = '42501';
  end if;
  return query
  with raw as (
    -- Une équivalence changée ferme une ligne et en ouvre une autre : l'historique n'en montre qu'une, avec l'ancienne valeur.
    -- Fermée sans être remplacée, elle est retirée.
    select a.id, a.occurred_at, a.table_name, a.record_id, a.user_id, a.reason, a.facility_id,
           case when a.table_name <> 'store_item_units' then a.action when a.action = 'UPDATE' then 'DELETE'
                when a.new_values ->> 'replaces_id' is not null then 'UPDATE' else a.action end as action,
           case when a.table_name <> 'store_item_units' then a.old_values
                when a.action = 'UPDATE' then app.store_unit_text(a.old_values)
                else (select app.store_unit_text(to_jsonb(r)) from public.store_item_units r where r.id = (a.new_values ->> 'replaces_id')::uuid) end as old_values,
           case when a.table_name <> 'store_item_units' then a.new_values
                when a.action = 'INSERT' then app.store_unit_text(a.new_values) end as new_values
    from public.audit_logs a
    where a.organization_id = v_org
      and a.table_name in ('store_locations', 'store_code_rules', 'store_item_locations', 'services', 'store_items', 'store_units', 'store_categories', 'store_item_units',
                           'store_item_rules', 'store_category_rules', 'store_lot_holds', 'store_alert_settings', 'store_movement_reasons')
      -- Les listes de départ et la reprise ne sont pas des réglages.
      and not (a.user_id is null and a.action = 'INSERT' and a.table_name in ('store_units', 'store_categories', 'store_item_units', 'store_item_rules', 'store_lot_holds', 'store_movement_reasons'))
      and not (a.table_name = 'store_item_units' and a.action = 'UPDATE'
               and exists (select 1 from public.store_item_units r where r.replaces_id = a.record_id::uuid))
      and (p_before_id is null or a.id < p_before_id)
      -- Heure du Bénin.
      and (p_from is null or a.occurred_at >= p_from::timestamp at time zone 'Africa/Porto-Novo')
      and (p_to is null or a.occurred_at < (p_to + 1)::timestamp at time zone 'Africa/Porto-Novo')
  ), logs as (
    -- La première fois qu'une règle de code change, l'ancienne valeur est celle de départ.
    select a.id, a.occurred_at, (case when a.table_name in ('store_code_rules', 'store_item_rules', 'store_category_rules', 'store_alert_settings') then 'UPDATE' else a.action end)::varchar as action, a.table_name, a.record_id,
           case when a.table_name = 'store_code_rules' and a.action = 'INSERT'
                then (select to_jsonb(r) from app.store_code_rule(null, (a.new_values ->> 'level')::integer) r)
                when a.table_name = 'store_alert_settings' and a.action = 'INSERT'
                then (select to_jsonb(d) from app.store_alerts_in_use(null, v_org) d where d.alert_key = a.new_values ->> 'alert_key')
                when a.table_name = 'store_item_rules' and a.action = 'INSERT' then '{"is_watched": true, "critical_level": 0}'::jsonb else a.old_values end as old_values,
           a.new_values, a.reason, coalesce(a.new_values, a.old_values) as v,
           coalesce(p.display_name, 'SIGAP') as author,
           case a.table_name when 'store_locations' then 'LOCATIONS' when 'store_code_rules' then 'CODE_RULES'
                             when 'store_item_locations' then 'ITEM_LOCATIONS' when 'services' then 'DESTINATIONS'
                             when 'store_units' then 'UNITS' when 'store_item_units' then 'UNITS' when 'store_categories' then 'CATEGORIES'
                             when 'store_item_rules' then 'RULES' when 'store_category_rules' then 'CATEGORY_RULES' when 'store_lot_holds' then 'LOTS'
                             when 'store_alert_settings' then 'ALERTS' when 'store_movement_reasons' then 'REASONS' else 'ITEMS' end as section
    from raw a left join public.profiles p on p.id = a.user_id
    where a.facility_id = p_facility_id or a.table_name in ('store_items', 'store_units', 'store_categories', 'store_item_units', 'store_movement_reasons')
  ), named as (
    select l.*, case l.section
             when 'LOCATIONS' then (l.v ->> 'full_code') || ' · ' || (l.v ->> 'name')
             when 'CODE_RULES' then l.v ->> 'level'
             when 'ITEM_LOCATIONS' then (select i.name from public.store_items i where i.id = (l.v ->> 'item_id')::uuid) || ' · '
                                        || (select s.full_code from public.store_locations s where s.id = (l.v ->> 'location_id')::uuid)
             when 'UNITS' then coalesce(l.v ->> 'label', l.v ->> 'name')
             when 'RULES' then (select i.name from public.store_items i where i.id = (l.v ->> 'item_id')::uuid)
             when 'CATEGORY_RULES' then (select c.code || ' · ' || c.name from public.store_categories c where c.id = (l.v ->> 'category_id')::uuid)
             when 'LOTS' then (select i.name || coalesce(', lot ' || t.batch_number, '') from public.store_lots t join public.store_items i on i.id = t.item_id
                               where t.id = (l.v ->> 'lot_id')::uuid)
             when 'ALERTS' then l.v ->> 'alert_key'
             when 'CATEGORIES' then (l.v ->> 'code') || ' · ' || (l.v ->> 'name')
             when 'DESTINATIONS' then (l.v ->> 'code') || ' · ' || (l.v ->> 'name')
             else l.v ->> 'name' end as label
    from logs l where (p_section is null or l.section = p_section) and (not v_lists or l.section in ('UNITS', 'CATEGORIES'))
  )
  select n.id, n.occurred_at, n.author, n.section, n.action, n.label,
         (select coalesce(jsonb_agg(jsonb_build_object(
                   'field', f.key,
                   'before', case when f.key = 'manager_id' then (select to_jsonb(p.display_name) from public.profiles p where p.id = (n.old_values ->> f.key)::uuid and p.organization_id = v_org)
                                  when f.key in ('category_id', 'parent_id') then (select to_jsonb(c.name) from public.store_categories c where c.id = (n.old_values ->> f.key)::uuid and c.organization_id = v_org)
                                  when f.key = 'location_id' then (select to_jsonb(s.full_code) from public.store_locations s where s.id = (n.old_values ->> f.key)::uuid)
                                  else n.old_values -> f.key end,
                   'after', case when f.key = 'manager_id' then (select to_jsonb(p.display_name) from public.profiles p where p.id = (n.new_values ->> f.key)::uuid and p.organization_id = v_org)
                                 when f.key in ('category_id', 'parent_id') then (select to_jsonb(c.name) from public.store_categories c where c.id = (n.new_values ->> f.key)::uuid and c.organization_id = v_org)
                                 when f.key = 'location_id' then (select to_jsonb(s.full_code) from public.store_locations s where s.id = (n.new_values ->> f.key)::uuid)
                                 else n.new_values -> f.key end) order by f.rank), '[]'::jsonb)
          from unnest(case n.section
                 when 'LOCATIONS' then array['full_code', 'name', 'description', 'is_active']
                 when 'CODE_RULES' then array['prefix', 'digits', 'separator']
                 when 'ITEM_LOCATIONS' then array['is_primary']
                 when 'DESTINATIONS' then array['code', 'name', 'service_type', 'description', 'manager_id', 'store_destination', 'is_active']
                 when 'UNITS' then array['name', 'equivalence', 'description', 'is_active']
                 when 'CATEGORIES' then array['code', 'name', 'parent_id', 'description', 'is_active']
                 when 'RULES' then array['is_watched', 'critical_level', 'safety_level', 'minimum_level', 'maximum_level', 'lead_days', 'reorder_quantity', 'lot_tracking']
                 when 'CATEGORY_RULES' then array['location_id', 'instructions', 'lot_tracking']
                 when 'LOTS' then array['hold_type', 'reason_label', 'reason', 'end_reason']
                 when 'ALERTS' then array['is_active', 'delays']
                 when 'REASONS' then array['movement_type', 'name', 'description', 'requires_note', 'is_default', 'is_active']
                 else array['name', 'category', 'category_id', 'unit_label', 'purchase_unit', 'units_per_purchase_unit', 'issue_unit', 'consumption_unit', 'critical_level', 'maximum_level',
                            'storage_location', 'notes', 'status', 'status_reason'] end) with ordinality as f (key, rank)
          where coalesce(n.old_values -> f.key, 'null'::jsonb) <> coalesce(n.new_values -> f.key, 'null'::jsonb)),
         n.reason
  from named n
  where (v_search = '' or strpos(app.normalize_text(n.label), v_search) > 0 or strpos(app.normalize_text(n.author), v_search) > 0)
  order by n.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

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
      and p.proname in ('save_store_reason', 'set_store_reason_active', 'record_store_exit', 'move_store_lot', 'record_store_return', 'cancel_store_return', 'store_returnable',
                        'hold_store_lot', 'store_lot_states', 'store_lot_hold_history', 'store_held_batches', 'store_handover_lines', 'store_movement_list')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace
      and p.proname in ('store_reason_types', 'store_exit_types', 'create_store_reasons', 'store_reason', 'store_root', 'store_issue_people', 'set_store_movement_reason', 'check_store_issue_cancel',
                        'check_store_reason_right', 'insert_store_move')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end;
$$;
