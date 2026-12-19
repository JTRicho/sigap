-- =============================================================================
-- Pharmacie (2e tranche : les demandes des services) — note de conception révisée v2.0, §6 et §7.
-- Un soignant habilité demande des produits à la pharmacie pour son service : demande générale
-- (réapprovisionnement) ou individualisée (un patient, au besoin rattachée à sa venue, à son
-- intervention ou à son accouchement). Le pharmacien l'examine : il la valide en totalité ou en
-- partie, la refuse avec un motif, demande de modifier les quantités ou signale une rupture. Les
-- quantités demandées, autorisées et servies restent distinctes. La sortie physique du stock se
-- fait à la REMISE au service (bon de sortie), lot par lot selon la péremption la plus proche
-- (FEFO), à une personne du service qui reçoit les produits. Le produit remis n'est pas pour
-- autant administré : l'administration au patient viendra dans la tranche suivante.
-- Ce qui est autorisé et pas encore remis est réservé : on ne peut pas autoriser plus que le
-- stock utilisable moins ces réservations.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('pharmacy.request',  'pharmacy', 'request',  'Demander des produits à la pharmacie pour son service ou un patient'),
  ('pharmacy.dispense', 'pharmacy', 'dispense', 'Examiner les demandes des services et remettre les produits');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('PHARMACIEN',          'pharmacy.dispense'),
  -- Les demandes individualisées portent un patient : le pharmacien doit savoir de qui il s'agit.
  ('PHARMACIEN',          'patient.view'),
  ('MEDECIN_GENERALISTE', 'pharmacy.request'),
  ('CHIRURGIEN',          'pharmacy.request'),
  ('ANESTHESISTE',        'pharmacy.request'),
  ('SAGE_FEMME',          'pharmacy.request'),
  ('GYNECOLOGUE',         'pharmacy.request'),
  ('LABORANTIN',          'pharmacy.request'),
  -- Rôles pas encore actifs, prévus par la note (§13) : prêts le jour de leur activation.
  ('INFIRMIER',           'pharmacy.request'),
  ('URGENTISTE',          'pharmacy.request')
) as v (role_code, permission_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.permission_code
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Demandes, lignes, remises
-- -----------------------------------------------------------------------------
create table public.pharmacy_requests (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  request_number  varchar(30)   not null,
  -- Service demandeur (de l'établissement).
  service_id      uuid          not null references public.services (id),
  requested_by    uuid          not null references public.profiles (id),
  requested_at    timestamptz   not null default now(),
  priority        varchar(10)   not null default 'NORMAL' check (priority in ('NORMAL', 'URGENT')),
  reason          varchar(500)  not null check (btrim(reason) <> ''),
  -- Demande individualisée : le patient, et au besoin sa venue, son intervention ou son accouchement.
  patient_id      uuid,
  encounter_id    uuid,
  surgery_id      uuid          references public.surgeries (id),
  delivery_id     uuid          references public.deliveries (id),
  -- SUBMITTED envoyée ; CHANGES_REQUESTED quantités à revoir par le demandeur ; APPROVED validée
  -- (en tout ou partie), rien remis ; PARTIALLY_SERVED remise commencée ; SERVED tout l'autorisé
  -- remis ; REFUSED refusée ; UNAVAILABLE rien d'autorisé faute de stock (rupture) ; CANCELLED
  -- annulée par le demandeur ; CLOSED reliquat abandonné.
  status          varchar(20)   not null default 'SUBMITTED'
                    check (status in ('SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'PARTIALLY_SERVED', 'SERVED',
                                      'REFUSED', 'UNAVAILABLE', 'CANCELLED', 'CLOSED')),
  reviewed_by     uuid          references public.profiles (id),
  reviewed_at     timestamptz,
  review_note     varchar(500),
  closed_by       uuid          references public.profiles (id),
  closed_at       timestamptz,
  close_reason    varchar(300),
  request_id      uuid,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint pharmacy_requests_number_unique unique (organization_id, request_number),
  constraint pharmacy_requests_request_unique unique (organization_id, request_id),
  constraint pharmacy_requests_same_facility unique (id, facility_id),
  constraint pharmacy_requests_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pharmacy_requests_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint pharmacy_requests_encounter
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint pharmacy_requests_context_needs_patient
    check (patient_id is not null or num_nonnulls(encounter_id, surgery_id, delivery_id) = 0),
  constraint pharmacy_requests_one_act check (num_nonnulls(surgery_id, delivery_id) <= 1),
  constraint pharmacy_requests_reviewed
    check (status in ('SUBMITTED', 'CANCELLED') or (reviewed_by is not null and reviewed_at is not null)),
  constraint pharmacy_requests_review_note
    check (status not in ('REFUSED', 'CHANGES_REQUESTED') or btrim(coalesce(review_note, '')) <> ''),
  constraint pharmacy_requests_closed
    check ((status in ('CANCELLED', 'CLOSED')) = (num_nonnulls(closed_by, closed_at, close_reason) = 3))
);
comment on table public.pharmacy_requests is
  'Demande de produits d''un service à la pharmacie (générale ou pour un patient), examinée par le pharmacien.';
create index pharmacy_requests_facility_idx on public.pharmacy_requests (facility_id, status, requested_at desc);
create index pharmacy_requests_patient_idx on public.pharmacy_requests (patient_id);

create table public.pharmacy_request_items (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid         not null references public.organizations (id),
  request_id          uuid         not null references public.pharmacy_requests (id),
  line_no             integer      not null check (line_no between 1 and 50),
  product_id          uuid         not null,
  quantity_requested  integer      not null check (quantity_requested between 1 and 100000),
  -- Fixée par le pharmacien à l'examen (0 = refusé ou en rupture).
  quantity_authorized integer      check (quantity_authorized between 0 and 100000),
  -- Somme des remises (tenue par la remise, contrôlée par le verrou).
  quantity_served     integer      not null default 0 check (quantity_served >= 0),
  -- PENDING à examiner ; APPROVED autorisée en totalité ; PARTIAL en partie ; REFUSED refusée ;
  -- UNAVAILABLE en rupture.
  decision            varchar(20)  not null default 'PENDING'
                        check (decision in ('PENDING', 'APPROVED', 'PARTIAL', 'REFUSED', 'UNAVAILABLE')),
  decision_note       varchar(300),
  note                varchar(300),
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  updated_at          timestamptz  not null default now(),
  updated_by          uuid,
  constraint pharmacy_request_items_line_unique unique (request_id, line_no),
  constraint pharmacy_request_items_product_unique unique (request_id, product_id),
  constraint pharmacy_request_items_id_product unique (id, product_id),
  constraint pharmacy_request_items_product_same_org
    foreign key (product_id, organization_id) references public.pharmacy_products (id, organization_id),
  constraint pharmacy_request_items_authorized
    check ((decision = 'PENDING') = (quantity_authorized is null)
           and (decision <> 'APPROVED' or quantity_authorized = quantity_requested)
           and (decision <> 'PARTIAL' or quantity_authorized between 1 and quantity_requested - 1)
           and (decision not in ('REFUSED', 'UNAVAILABLE') or quantity_authorized = 0)),
  constraint pharmacy_request_items_note
    check (decision not in ('PARTIAL', 'REFUSED', 'UNAVAILABLE') or btrim(coalesce(decision_note, '')) <> ''),
  constraint pharmacy_request_items_served check (quantity_served <= coalesce(quantity_authorized, 0))
);
comment on table public.pharmacy_request_items is
  'Ligne d''une demande à la pharmacie : quantités demandée, autorisée et servie, décision du pharmacien.';
create index pharmacy_request_items_product_idx on public.pharmacy_request_items (product_id);

create table public.pharmacy_handovers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  handover_number varchar(30)  not null,
  request_id      uuid         not null,
  handed_by       uuid         not null references public.profiles (id),
  -- Personne du service qui reçoit les produits (jamais celle qui les remet).
  received_by     uuid         not null references public.profiles (id),
  handed_at       timestamptz  not null default now(),
  client_request_id uuid,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  constraint pharmacy_handovers_number_unique unique (organization_id, handover_number),
  constraint pharmacy_handovers_request_unique unique (organization_id, client_request_id),
  constraint pharmacy_handovers_two_people check (received_by <> handed_by),
  constraint pharmacy_handovers_same_facility unique (id, facility_id),
  constraint pharmacy_handovers_request
    foreign key (request_id, facility_id) references public.pharmacy_requests (id, facility_id),
  constraint pharmacy_handovers_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.pharmacy_handovers is
  'Remise de produits au service demandeur (bon de sortie) ; ses lignes sont les mouvements ISSUE_SERVICE / ISSUE_PATIENT.';
create index pharmacy_handovers_request_idx on public.pharmacy_handovers (request_id);

-- Mouvements : une sortie pour les soins vient d'une remise et d'une ligne de demande.
alter table public.pharmacy_stock_movements
  add column handover_id     uuid,
  add column request_item_id uuid,
  add constraint pharmacy_stock_movements_handover
    foreign key (handover_id, facility_id) references public.pharmacy_handovers (id, facility_id),
  -- Le produit du mouvement est celui de la ligne de demande.
  add constraint pharmacy_stock_movements_request_item
    foreign key (request_item_id, product_id) references public.pharmacy_request_items (id, product_id),
  add constraint pharmacy_stock_movements_issue_link
    check (num_nonnulls(handover_id, request_item_id)
           = case when movement_type in ('ISSUE_SERVICE', 'ISSUE_PATIENT') then 2 else 0 end);
-- Une remise n'est pas une administration : ISSUE_PATIENT = sortie remise au service POUR un
-- patient (demande individualisée) ; la consommation réelle viendra des administrations.
comment on column public.pharmacy_stock_movements.request_item_id is
  'Ligne de demande servie (sorties ISSUE_SERVICE / ISSUE_PATIENT, qui sont des remises au service, pas des administrations).';
create index pharmacy_stock_movements_item_idx on public.pharmacy_stock_movements (request_item_id);

-- -----------------------------------------------------------------------------
-- Déclencheurs : numéros (DMP demande, BSP bon de sortie), created_by, updated_at, audit
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.pharmacy_requests
  for each row execute function app.assign_document_number('PHARMACY_REQUEST', 'request_number');
create trigger assign_number before insert on public.pharmacy_handovers
  for each row execute function app.assign_document_number('PHARMACY_HANDOVER', 'handover_number');

do $$
declare
  t text;
begin
  foreach t in array array['pharmacy_requests', 'pharmacy_request_items'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
  end loop;
  execute 'create trigger set_created_by before insert on public.pharmacy_handovers
             for each row execute function app.set_created_by()';
  foreach t in array array['pharmacy_requests', 'pharmacy_request_items', 'pharmacy_handovers'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''pharmacy'')', t);
  end loop;
end;
$$;

-- Verrou en base : rien ne s'efface (sauf les lignes d'une demande encore à examiner, que le
-- demandeur réécrit) ; une remise ne se modifie pas ; la quantité servie d'une ligne est toujours
-- la somme de ses sorties ; le produit d'une ligne ne change pas. Les autres champs ne changent
-- que par les fonctions ci-dessous (aucune écriture directe n'est accordée).
create or replace function app.guard_pharmacy_requests()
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
  if tg_table_name = 'pharmacy_request_items' and tg_op = 'DELETE' then
    select r.status into v_status from public.pharmacy_requests r where r.id = old.request_id;
    if v_status in ('SUBMITTED', 'CHANGES_REQUESTED') and old.quantity_served = 0
       and current_setting('sigap.pharmacy_request_edit', true) is not distinct from old.request_id::text then
      return old;
    end if;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Une demande à la pharmacie ne s''efface pas : annulez-la.' using errcode = '22023';
  end if;
  if tg_table_name = 'pharmacy_handovers' then
    raise exception 'Une remise enregistrée ne se modifie pas.' using errcode = '22023';
  end if;
  if tg_table_name = 'pharmacy_request_items' then
    if new.request_id <> old.request_id or new.product_id <> old.product_id then
      raise exception 'Le produit d''une ligne de demande ne change pas.' using errcode = '22023';
    end if;
    if new.quantity_served <> old.quantity_served
       and new.quantity_served <> (select coalesce(-sum(m.quantity), 0) from public.pharmacy_stock_movements m
                                   where m.request_item_id = old.id) then
      raise exception 'La quantité servie ne change que par une remise.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.guard_pharmacy_requests() from public;

do $$
declare
  t text;
begin
  foreach t in array array['pharmacy_requests', 'pharmacy_request_items', 'pharmacy_handovers'] loop
    execute format('create trigger guard_delete before delete on public.%I
                      for each row execute function app.guard_pharmacy_requests()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_pharmacy_requests()', t);
  end loop;
  foreach t in array array['pharmacy_request_items', 'pharmacy_handovers'] loop
    execute format('create trigger guard_update before update on public.%I
                      for each row execute function app.guard_pharmacy_requests()', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecture : demandes de l'établissement pour qui demande, examine ou suit le stock ; une demande
-- pour un patient seulement avec patient.view. Écriture par les fonctions.
-- -----------------------------------------------------------------------------
-- Le pharmacien et ceux qui suivent la pharmacie voient les demandes de l'établissement ; un
-- demandeur ne voit que les siennes (une demande pour un patient peut porter un motif sensible).
create or replace function app.can_read_pharmacy_request(p_facility_id uuid, p_patient_id uuid, p_requested_by uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_facility_id in (select app.current_facility_ids())
     and (app.has_permission('pharmacy.dispense', p_facility_id) or app.has_permission('pharmacy.view', p_facility_id)
          or (p_requested_by = auth.uid() and app.has_permission('pharmacy.request', p_facility_id)))
     and (p_patient_id is null or app.has_permission('patient.view', p_facility_id))
$$;
revoke all on function app.can_read_pharmacy_request(uuid, uuid, uuid) from public;
grant execute on function app.can_read_pharmacy_request(uuid, uuid, uuid) to authenticated;

-- Un autre utilisateur a-t-il cette permission dans cet établissement (affectation active) ?
create or replace function app.user_has_permission(p_user_id uuid, p_permission text, p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'ACTIVE'
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions pm on pm.id = rp.permission_id
    where ur.user_id = p_user_id and pm.code = p_permission and ur.status = 'ACTIVE'
      and (ur.facility_id is null or ur.facility_id = p_facility_id)
      and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now()))
$$;
revoke all on function app.user_has_permission(uuid, text, uuid) from public;

alter table public.pharmacy_requests enable row level security;
alter table public.pharmacy_request_items enable row level security;
alter table public.pharmacy_handovers enable row level security;

create policy pharmacy_requests_select on public.pharmacy_requests
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.can_read_pharmacy_request(facility_id, patient_id, requested_by));
create policy pharmacy_request_items_select on public.pharmacy_request_items
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and exists (select 1 from public.pharmacy_requests r where r.id = pharmacy_request_items.request_id));
create policy pharmacy_handovers_select on public.pharmacy_handovers
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and exists (select 1 from public.pharmacy_requests r where r.id = pharmacy_handovers.request_id));

revoke all on public.pharmacy_requests, public.pharmacy_request_items, public.pharmacy_handovers from anon;
revoke insert, update, delete, truncate, references, trigger on public.pharmacy_requests,
  public.pharmacy_request_items, public.pharmacy_handovers from authenticated;
grant select on public.pharmacy_requests, public.pharmacy_request_items, public.pharmacy_handovers to authenticated;

-- Journal d'audit : une demande peut porter un patient et un motif ; il faut aussi patient.view
-- (sinon identique à 20261218000100).
drop policy audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('audit.view', facility_id)
         and (module not in ('patient', 'queue') or (select app.has_permission('patient.view')))
         and (module <> 'vitals' or app.has_scoped_permission('vitals.view', facility_id))
         and (module <> 'billing' or app.has_scoped_permission('billing.view', facility_id))
         and (table_name <> 'payments' or app.has_scoped_permission('payment.view', facility_id))
         and (module <> 'consultation' or app.has_scoped_permission('consultation.view', facility_id))
         and (module <> 'surgery' or app.has_scoped_permission('surgery.view', facility_id))
         and (table_name not in ('anesthesia_assessments', 'anesthesia_records')
              or app.has_scoped_permission('anesthesia.view', facility_id))
         and (module <> 'maternity' or app.has_scoped_permission('maternity.view', facility_id))
         and (module <> 'lab' or app.has_scoped_permission('lab.view', facility_id))
         and (table_name not in ('lab_results', 'lab_result_notes')
              or app.has_scoped_permission('lab.enter_result', facility_id))
         and (module <> 'pharmacy' or app.has_scoped_permission('pharmacy.view', facility_id))
         and (table_name not in ('pharmacy_requests', 'pharmacy_request_items')
              or (select app.has_permission('patient.view'))));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Quantité utilisable d'un produit dans un établissement : lots disponibles, non périmés.
create or replace function app.pharmacy_usable_quantity(p_facility_id uuid, p_product_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(b.quantity_available), 0)::bigint
  from public.pharmacy_batches b
  where b.facility_id = p_facility_id and b.product_id = p_product_id and b.status = 'AVAILABLE'
    and b.expiry_date >= app.org_today(b.organization_id)
$$;
revoke all on function app.pharmacy_usable_quantity(uuid, uuid) from public;

-- Quantité réservée : autorisée et pas encore remise, sur les demandes en cours (hors une demande).
create or replace function app.pharmacy_reserved_quantity(p_facility_id uuid, p_product_id uuid,
                                                          p_except_request uuid default null)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(i.quantity_authorized - i.quantity_served), 0)::bigint
  from public.pharmacy_request_items i
  join public.pharmacy_requests r on r.id = i.request_id
  where r.facility_id = p_facility_id and i.product_id = p_product_id
    and r.status in ('APPROVED', 'PARTIALLY_SERVED') and r.id is distinct from p_except_request
$$;
revoke all on function app.pharmacy_reserved_quantity(uuid, uuid, uuid) from public;

-- Demande verrouillée (FOR UPDATE), après contrôle de l'établissement et de la lecture.
create or replace function app.lock_pharmacy_request(p_id uuid)
returns public.pharmacy_requests
language plpgsql
set search_path = ''
as $$
declare
  v_row public.pharmacy_requests;
begin
  select r.* into v_row from public.pharmacy_requests r
  where r.id = p_id and r.organization_id = app.current_organization_id();
  if not found or auth.uid() is null
     or not app.can_read_pharmacy_request(v_row.facility_id, v_row.patient_id, v_row.requested_by) then
    raise exception 'Cette demande est introuvable.' using errcode = 'P0002';
  end if;
  select r.* into v_row from public.pharmacy_requests r where r.id = p_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_pharmacy_request(uuid) from public;

-- Lignes d'une demande (envoi ou modification) : [{"product_id", "quantity", "note"}].
create or replace function app.write_pharmacy_request_items(p_request public.pharmacy_requests, p_lines jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rec     record;
  v_product public.pharmacy_products;
  v_id      uuid;
  v_qty     bigint;
  v_label   text;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Demande invalide : la liste des produits est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) = 0 then
    raise exception 'Ajoutez au moins un produit à la demande.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 50 then
    raise exception 'Une demande ne peut pas dépasser 50 produits.' using errcode = '22023';
  end if;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    begin
      v_id := (v_rec.line ->> 'product_id')::uuid;
    exception when invalid_text_representation then
      v_id := null;
    end;
    select p.* into v_product from public.pharmacy_products p
    where p.id = v_id and p.organization_id = p_request.organization_id;
    if v_product.id is null then
      raise exception '% : produit introuvable.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', v_rec.n, v_product.name);
    if v_product.status <> 'ACTIVE' then
      raise exception '% : ce produit est %, il ne se demande plus.', v_label,
        case v_product.status when 'SUSPENDED' then 'suspendu' else 'retiré' end using errcode = '22023';
    end if;
    v_qty := app.jsonb_int(v_rec.line -> 'quantity');
    if v_qty is null or v_qty not between 1 and 100000 then
      raise exception '% : quantité demandée entre 1 et 100 000 (unité : %).', v_label, v_product.dispensing_unit
        using errcode = '22023';
    end if;
    if jsonb_typeof(coalesce(v_rec.line -> 'note', 'null'::jsonb)) not in ('null', 'string') then
      raise exception '% : remarque illisible.', v_label using errcode = '22023';
    end if;
    begin
      insert into public.pharmacy_request_items (organization_id, request_id, line_no, product_id, quantity_requested,
                                                 note)
      values (p_request.organization_id, p_request.id, v_rec.n, v_product.id, v_qty,
              app.optional_text(v_rec.line ->> 'note', 300, v_label || ' : remarque'));
    exception when unique_violation then
      raise exception '% : ce produit figure deux fois, regroupez les quantités.', v_label using errcode = '22023';
    end;
    v_product := null;
  end loop;
end;
$$;
revoke all on function app.write_pharmacy_request_items(public.pharmacy_requests, jsonb) from public;

-- =============================================================================
-- Disponibilité pour les demandeurs (sans coûts ni fournisseurs)
-- =============================================================================
create or replace function public.pharmacy_availability(p_facility_id uuid)
returns table (
  product_id            uuid,
  code                  varchar,
  name                  varchar,
  category              varchar,
  inn                   varchar,
  form                  varchar,
  strength              varchar,
  dispensing_unit       varchar,
  requires_prescription boolean,
  quantity_available    bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('pharmacy.request', p_facility_id) or app.has_permission('pharmacy.view', p_facility_id)
             or app.has_permission('pharmacy.dispense', p_facility_id)) then
    raise exception 'Vous n''avez pas accès aux produits de la pharmacie de cet établissement.' using errcode = '42501';
  end if;
  return query
  select p.id, p.code, p.name, p.category, p.inn, p.form, p.strength, p.dispensing_unit, p.requires_prescription,
         greatest(app.pharmacy_usable_quantity(p_facility_id, p.id)
                  - app.pharmacy_reserved_quantity(p_facility_id, p.id), 0)
  from public.pharmacy_products p
  where p.organization_id = app.current_organization_id() and p.status = 'ACTIVE'
  order by p.name, p.code;
end;
$$;
comment on function public.pharmacy_availability is
  'Produits actifs et quantité disponible (utilisable moins réservée), pour qui demande à la pharmacie.';

-- =============================================================================
-- Demande : envoi, modification, annulation
-- =============================================================================

-- submit_pharmacy_request : un soignant demande des produits pour son service, et au besoin pour
-- un patient (avec sa venue, son intervention ou son accouchement).
create or replace function public.submit_pharmacy_request(
  p_facility_id  uuid,
  p_service_id   uuid,
  p_reason       text,
  p_lines        jsonb,
  p_priority     text default 'NORMAL',
  p_patient_id   uuid default null,
  p_encounter_id uuid default null,
  p_surgery_id   uuid default null,
  p_delivery_id  uuid default null,
  p_request_id   uuid default null
)
returns public.pharmacy_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_row    public.pharmacy_requests;
  v_reason text := app.optional_text(p_reason, 500, 'Motif');
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander des produits à la pharmacie de cet établissement.'
      using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_request:' || p_request_id::text, 0));
    select r.* into v_row from public.pharmacy_requests r where r.organization_id = v_org and r.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.requested_by <> auth.uid() then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if not exists (select 1 from public.services s
                 where s.id = p_service_id and s.facility_id = p_facility_id and s.is_active
                   and s.service_type in ('MEDICAL', 'SURGICAL', 'DIAGNOSTIC', 'OTHER')) then
    raise exception 'Choisissez le service demandeur parmi les services de soins de l''établissement.'
      using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la demande.' using errcode = '22023';
  end if;
  if p_priority is null or p_priority not in ('NORMAL', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
  if p_patient_id is null and num_nonnulls(p_encounter_id, p_surgery_id, p_delivery_id) > 0 then
    raise exception 'Une venue, une intervention ou un accouchement se rattache à un patient : indiquez-le.'
      using errcode = '22023';
  end if;
  if p_patient_id is not null then
    if not app.has_permission('patient.view')
       or not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
      raise exception 'Ce patient est introuvable.' using errcode = '22023';
    end if;
  end if;
  if p_encounter_id is not null and not exists (select 1 from public.encounters e
                                                where e.id = p_encounter_id and e.patient_id = p_patient_id
                                                  and e.facility_id = p_facility_id) then
    raise exception 'Cette venue n''est pas celle de ce patient dans cet établissement.' using errcode = '22023';
  end if;
  if p_encounter_id is not null and exists (select 1 from public.encounters e
                                            where e.id = p_encounter_id and e.status = 'CANCELLED') then
    raise exception 'Cette venue a été annulée.' using errcode = '22023';
  end if;
  if p_encounter_id is not null and p_surgery_id is not null
     and exists (select 1 from public.surgeries s
                 where s.id = p_surgery_id and s.encounter_id is distinct from p_encounter_id
                   and s.encounter_id is not null) then
    raise exception 'Cette intervention n''a pas été demandée pendant cette venue.' using errcode = '22023';
  end if;
  if num_nonnulls(p_surgery_id, p_delivery_id) > 1 then
    raise exception 'Rattachez la demande à une intervention OU à un accouchement.' using errcode = '22023';
  end if;
  if p_surgery_id is not null and not exists (select 1 from public.surgeries s
                                              where s.id = p_surgery_id and s.patient_id = p_patient_id
                                                and s.facility_id = p_facility_id
                                                and s.status not in ('CANCELLED', 'CLOSED')) then
    raise exception 'Cette intervention n''est pas en cours pour ce patient dans cet établissement.' using errcode = '22023';
  end if;
  if p_delivery_id is not null and not exists (select 1 from public.deliveries d
                                               where d.id = p_delivery_id and d.patient_id = p_patient_id
                                                 and d.facility_id = p_facility_id
                                                 and d.status not in ('CANCELLED', 'CLOSED')) then
    raise exception 'Cet accouchement n''est pas en cours pour cette patiente dans cet établissement.' using errcode = '22023';
  end if;

  insert into public.pharmacy_requests (organization_id, facility_id, service_id, requested_by, priority, reason,
                                        patient_id, encounter_id, surgery_id, delivery_id, request_id)
  values (v_org, p_facility_id, p_service_id, auth.uid(), p_priority, v_reason, p_patient_id, p_encounter_id,
          p_surgery_id, p_delivery_id, p_request_id)
  returning * into v_row;
  perform app.write_pharmacy_request_items(v_row, p_lines);
  perform app.emit_event('pharmacy.request_submitted', 'pharmacy_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('priority', v_row.priority));
  return v_row;
end;
$$;
comment on function public.submit_pharmacy_request is
  'Envoie une demande de produits à la pharmacie, pour un service ou un patient (pharmacy.request).';

-- update_pharmacy_request : le demandeur revoit sa demande tant qu'elle n'est pas examinée, ou
-- après une demande de modification du pharmacien ; elle repart à l'examen.
create or replace function public.update_pharmacy_request(
  p_id                  uuid,
  p_reason              text,
  p_lines               jsonb,
  p_expected_updated_at timestamptz,
  p_priority            text default null
)
returns public.pharmacy_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.pharmacy_requests;
  v_reason text := app.optional_text(p_reason, 500, 'Motif');
begin
  v_row := app.lock_pharmacy_request(p_id);
  if v_row.requested_by <> auth.uid() or not app.has_permission('pharmacy.request', v_row.facility_id) then
    raise exception 'Seul le demandeur peut modifier sa demande.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status not in ('SUBMITTED', 'CHANGES_REQUESTED') then
    raise exception 'Cette demande a déjà été examinée : elle ne se modifie plus.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la demande.' using errcode = '22023';
  end if;
  if p_priority is not null and p_priority not in ('NORMAL', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
  perform set_config('sigap.pharmacy_request_edit', v_row.id::text, true);
  delete from public.pharmacy_request_items where request_id = v_row.id;
  perform set_config('sigap.pharmacy_request_edit', '', true);
  update public.pharmacy_requests
     set reason = v_reason, priority = coalesce(p_priority, priority), status = 'SUBMITTED',
         reviewed_by = null, reviewed_at = null, review_note = null
   where id = v_row.id
  returning * into v_row;
  perform app.write_pharmacy_request_items(v_row, p_lines);
  perform app.emit_event('pharmacy.request_updated', 'pharmacy_request', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.update_pharmacy_request is
  'Le demandeur revoit sa demande avant examen, ou après une demande de modification (pharmacy.request).';

-- cancel_pharmacy_request : le demandeur annule sa demande tant que rien n'a été remis.
create or replace function public.cancel_pharmacy_request(p_id uuid, p_reason text, p_expected_updated_at timestamptz)
returns public.pharmacy_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.pharmacy_requests;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  v_row := app.lock_pharmacy_request(p_id);
  if v_row.requested_by <> auth.uid() or not app.has_permission('pharmacy.request', v_row.facility_id) then
    raise exception 'Seul le demandeur peut annuler sa demande.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status not in ('SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED') then
    raise exception 'Cette demande ne s''annule plus (%).',
      case v_row.status when 'PARTIALLY_SERVED' then 'remise commencée' when 'SERVED' then 'déjà servie'
                        when 'REFUSED' then 'refusée' when 'UNAVAILABLE' then 'produits en rupture'
                        else 'déjà close' end using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous annulez la demande.' using errcode = '22023';
  end if;
  update public.pharmacy_requests
     set status = 'CANCELLED', closed_by = auth.uid(), closed_at = now(), close_reason = v_reason
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pharmacy.request_cancelled', 'pharmacy_request', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_pharmacy_request is 'Le demandeur annule sa demande tant que rien n''a été remis.';

-- =============================================================================
-- Examen par le pharmacien
-- =============================================================================

-- review_pharmacy_request :
--   * APPROVE : p_items = [{"item_id", "quantity", "decision" (REFUSED ou UNAVAILABLE quand la
--     quantité est 0), "note"}] pour CHAQUE ligne ; la décision d'une ligne se déduit de la
--     quantité (tout = validée, une partie = partielle, motif obligatoire) ; au moins une ligne
--     autorisée ; jamais plus que le disponible (utilisable moins réservé). Si rien n'est
--     autorisé et qu'au moins une ligne est en rupture, la demande est close « en rupture » ;
--   * REFUSE : motif obligatoire, toutes les lignes refusées ;
--   * REQUEST_CHANGES : le demandeur revoit les quantités (motif obligatoire).
create or replace function public.review_pharmacy_request(
  p_id                  uuid,
  p_decision            text,
  p_expected_updated_at timestamptz,
  p_items               jsonb default null,
  p_note                text default null
)
returns public.pharmacy_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.pharmacy_requests;
  v_note     text := app.optional_text(p_note, 500, 'Motif');
  v_item     record;
  v_line     jsonb;
  v_qty      bigint;
  v_decision text;
  v_dnote    text;
  v_free     bigint;
  v_count    integer := 0;
  v_unavail  integer := 0;
begin
  v_row := app.lock_pharmacy_request(p_id);
  if not app.has_permission('pharmacy.dispense', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''examiner les demandes de cet établissement.' using errcode = '42501';
  end if;
  if v_row.requested_by = auth.uid() then
    raise exception 'Vous ne pouvez pas examiner votre propre demande.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status <> 'SUBMITTED' then
    raise exception 'Cette demande n''est pas à examiner.' using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('APPROVE', 'REFUSE', 'REQUEST_CHANGES') then
    raise exception 'Décision : valider, refuser ou demander une modification.' using errcode = '22023';
  end if;

  if p_decision in ('REFUSE', 'REQUEST_CHANGES') then
    if v_note is null then
      raise exception 'Indiquez le motif (il sera transmis au demandeur).' using errcode = '22023';
    end if;
    if p_decision = 'REFUSE' then
      update public.pharmacy_request_items
         set quantity_authorized = 0, decision = 'REFUSED', decision_note = 'Demande refusée (voir le motif).'
       where request_id = v_row.id;
    end if;
    update public.pharmacy_requests
       set status = case p_decision when 'REFUSE' then 'REFUSED' else 'CHANGES_REQUESTED' end,
           reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note
     where id = v_row.id
    returning * into v_row;
    perform app.emit_event(case p_decision when 'REFUSE' then 'pharmacy.request_refused'
                                          else 'pharmacy.request_changes_requested' end,
                           'pharmacy_request', v_row.id, v_row.facility_id, '{}'::jsonb);
    return v_row;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Indiquez la quantité autorisée pour chaque produit.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) l
             where jsonb_typeof(l.value) <> 'object'
                or not exists (select 1 from public.pharmacy_request_items i
                               where i.request_id = v_row.id and i.id::text = l.value ->> 'item_id'))
     or (select count(*) from jsonb_array_elements(p_items))
        <> (select count(distinct l.value ->> 'item_id') from jsonb_array_elements(p_items) l) then
    raise exception 'Décision illisible : une ligne est inconnue ou figure deux fois. Rechargez la demande.'
      using errcode = '22023';
  end if;
  -- Lignes dans un ordre fixe ; produits verrouillés en partage (une suspension attend).
  for v_item in
    select i.*, p.name as product_name, p.dispensing_unit, p.status as product_status
    from public.pharmacy_request_items i
    join public.pharmacy_products p on p.id = i.product_id
    where i.request_id = v_row.id
    order by i.product_id
    for update of i for share of p
  loop
    select l.value into v_line from jsonb_array_elements(p_items) l
    where l.value ->> 'item_id' = v_item.id::text limit 1;
    if v_line is null then
      raise exception 'Ligne % (%) : indiquez la quantité autorisée.', v_item.line_no, v_item.product_name
        using errcode = '22023';
    end if;
    v_qty := app.jsonb_int(v_line -> 'quantity');
    if v_qty is null or v_qty < 0 or v_qty > v_item.quantity_requested then
      raise exception 'Ligne % (%) : quantité autorisée entre 0 et % (la quantité demandée).', v_item.line_no,
        v_item.product_name, v_item.quantity_requested using errcode = '22023';
    end if;
    v_dnote := app.optional_text(v_line ->> 'note', 300, format('Ligne %s : motif', v_item.line_no));
    if v_qty = v_item.quantity_requested then
      v_decision := 'APPROVED';
    elsif v_qty > 0 then
      v_decision := 'PARTIAL';
    else
      v_decision := coalesce(v_line ->> 'decision', 'REFUSED');
      if v_decision not in ('REFUSED', 'UNAVAILABLE') then
        raise exception 'Ligne % (%) : sans quantité, la ligne est refusée ou en rupture.', v_item.line_no,
          v_item.product_name using errcode = '22023';
      end if;
    end if;
    if v_decision <> 'APPROVED' and v_dnote is null then
      raise exception 'Ligne % (%) : indiquez pourquoi vous n''autorisez pas toute la quantité.', v_item.line_no,
        v_item.product_name using errcode = '22023';
    end if;
    if v_qty > 0 then
      if v_item.product_status <> 'ACTIVE' then
        raise exception 'Ligne % (%) : ce produit est suspendu ou retiré.', v_item.line_no, v_item.product_name
          using errcode = '22023';
      end if;
      -- Verrou de l'établissement et du produit : deux examens simultanés ne réservent pas deux
      -- fois le même stock.
      perform pg_advisory_xact_lock(hashtextextended('pharmacy_stock:' || v_row.facility_id::text || ':'
                                                     || v_item.product_id::text, 0));
      v_free := app.pharmacy_usable_quantity(v_row.facility_id, v_item.product_id)
                - app.pharmacy_reserved_quantity(v_row.facility_id, v_item.product_id, v_row.id);
      if v_qty > v_free then
        raise exception 'Ligne % (%) : il n''en reste que % de disponible(s) (unité : %), réservations comprises.',
          v_item.line_no, v_item.product_name, greatest(v_free, 0), v_item.dispensing_unit using errcode = '22023';
      end if;
      v_count := v_count + 1;
    end if;
    update public.pharmacy_request_items
       set quantity_authorized = v_qty, decision = v_decision, decision_note = v_dnote
     where id = v_item.id;
    if v_decision = 'UNAVAILABLE' then
      v_unavail := v_unavail + 1;
    end if;
    v_line := null;
  end loop;
  if v_count = 0 and v_unavail = 0 then
    raise exception 'Aucun produit autorisé : refusez la demande avec un motif.' using errcode = '22023';
  end if;
  update public.pharmacy_requests
     set status = case when v_count = 0 then 'UNAVAILABLE' else 'APPROVED' end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event(case when v_count = 0 then 'pharmacy.request_unavailable' else 'pharmacy.request_approved' end,
                         'pharmacy_request', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.review_pharmacy_request is
  'Le pharmacien valide (en tout ou partie), refuse ou renvoie une demande (pharmacy.dispense).';

-- =============================================================================
-- Remise au service (sortie du stock)
-- =============================================================================

-- serve_pharmacy_request : le pharmacien remet tout ou partie de l'autorisé à une personne du
-- service. p_items = [{"item_id", "quantity"}] ; chaque quantité sort des lots utilisables dans
-- l'ordre de péremption (FEFO). Sortie ISSUE_PATIENT pour une demande individualisée, sinon
-- ISSUE_SERVICE. Un numéro de bon de sortie (BSP) est attribué.
create or replace function public.serve_pharmacy_request(
  p_id          uuid,
  p_items       jsonb,
  p_received_by uuid,
  p_request_id  uuid default null
)
returns public.pharmacy_handovers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.pharmacy_requests;
  v_handover public.pharmacy_handovers;
  v_line     record;
  v_item     record;
  v_batch    record;
  v_qty      bigint;
  v_left     bigint;
  v_take     integer;
  v_seen     uuid[] := array[]::uuid[];
  v_type     text;
begin
  v_row := app.lock_pharmacy_request(p_id);
  if not app.has_permission('pharmacy.dispense', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de remettre des produits dans cet établissement.' using errcode = '42501';
  end if;
  if v_row.requested_by = auth.uid() then
    raise exception 'Vous ne pouvez pas servir votre propre demande.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_handover:' || p_request_id::text, 0));
    select h.* into v_handover from public.pharmacy_handovers h
    where h.organization_id = v_row.organization_id and h.client_request_id = p_request_id;
    if v_handover.id is not null then
      if v_handover.handed_by <> auth.uid() or v_handover.request_id <> v_row.id
         or v_handover.received_by is distinct from p_received_by then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_handover;
    end if;
  end if;
  if v_row.status not in ('APPROVED', 'PARTIALLY_SERVED') then
    raise exception 'Cette demande n''est pas à servir (elle doit être validée, et pas encore entièrement servie).'
      using errcode = '22023';
  end if;
  -- Reçoit : un soignant de l'établissement (qui peut demander à la pharmacie, ou aide-soignant),
  -- jamais quelqu'un de la pharmacie.
  if p_received_by is null or p_received_by = auth.uid()
     or not exists (select 1 from public.profiles pr
                    where pr.id = p_received_by and pr.organization_id = v_row.organization_id and pr.status = 'ACTIVE')
     or not (app.user_has_permission(p_received_by, 'pharmacy.request', v_row.facility_id)
             or exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id and r.is_active
                        where ur.user_id = p_received_by and r.code = 'AIDE_SOIGNANT' and ur.status = 'ACTIVE'
                          and (ur.facility_id is null or ur.facility_id = v_row.facility_id)
                          and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now())))
     or app.user_has_permission(p_received_by, 'pharmacy.dispense', v_row.facility_id) then
    raise exception 'Indiquez le soignant du service qui reçoit les produits (pas quelqu''un de la pharmacie).'
      using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Indiquez au moins un produit remis.' using errcode = '22023';
  end if;

  insert into public.pharmacy_handovers (organization_id, facility_id, request_id, handed_by, received_by,
                                         client_request_id)
  values (v_row.organization_id, v_row.facility_id, v_row.id, auth.uid(), p_received_by, p_request_id)
  returning * into v_handover;
  v_type := case when v_row.patient_id is null then 'ISSUE_SERVICE' else 'ISSUE_PATIENT' end;

  if exists (select 1 from jsonb_array_elements(p_items) l where jsonb_typeof(l.value) <> 'object') then
    raise exception 'Remise illisible.' using errcode = '22023';
  end if;
  -- Lignes dans l'ordre des produits (comme l'examen) : deux remises simultanées ne s'interbloquent pas.
  for v_line in
    select l.value as line, l.n from jsonb_array_elements(p_items) with ordinality as l (value, n)
    left join public.pharmacy_request_items i on i.request_id = v_row.id and i.id::text = l.value ->> 'item_id'
    order by i.product_id nulls first, l.n
  loop
    select i.*, p.name as product_name, p.dispensing_unit into v_item
    from public.pharmacy_request_items i join public.pharmacy_products p on p.id = i.product_id
    where i.request_id = v_row.id and i.id::text = (v_line.line ->> 'item_id')
    for update of i;
    if v_item.id is null then
      raise exception 'Ligne %: produit hors de cette demande.', v_line.n using errcode = '22023';
    end if;
    if v_item.id = any (v_seen) then
      raise exception 'Ligne % (%) : figure deux fois.', v_item.line_no, v_item.product_name using errcode = '22023';
    end if;
    v_seen := v_seen || v_item.id;
    v_qty := app.jsonb_int(v_line.line -> 'quantity');
    if v_qty is null or v_qty < 1 or v_qty > v_item.quantity_authorized - v_item.quantity_served then
      raise exception 'Ligne % (%) : quantité remise entre 1 et % (reste autorisé, unité : %).', v_item.line_no,
        v_item.product_name, v_item.quantity_authorized - v_item.quantity_served, v_item.dispensing_unit
        using errcode = '22023';
    end if;
    -- FEFO : lots disponibles, non périmés, du plus proche de la péremption au plus lointain.
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_stock:' || v_row.facility_id::text || ':'
                                                   || v_item.product_id::text, 0));
    v_left := v_qty;
    for v_batch in
      select b.id, b.quantity_available, b.unit_cost from public.pharmacy_batches b
      where b.facility_id = v_row.facility_id and b.product_id = v_item.product_id and b.status = 'AVAILABLE'
        and b.expiry_date >= app.org_today(v_row.organization_id) and b.quantity_available > 0
      order by b.expiry_date, b.created_at, b.id
      for update
    loop
      exit when v_left = 0;
      v_take := least(v_left, v_batch.quantity_available);
      -- Coût du lot au moment de la sortie (coût réel par service).
      insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                   quantity, unit_cost, performed_by, handover_id, request_item_id)
      values (v_row.organization_id, v_row.facility_id, v_batch.id, v_item.product_id, v_type, -v_take,
              v_batch.unit_cost, auth.uid(), v_handover.id, v_item.id);
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      raise exception 'Ligne % (%) : il n''en reste que % d''utilisable(s) en stock (unité : %).', v_item.line_no,
        v_item.product_name, v_qty - v_left, v_item.dispensing_unit using errcode = '22023';
    end if;
    update public.pharmacy_request_items set quantity_served = quantity_served + v_qty where id = v_item.id;
    v_item := null;
  end loop;

  update public.pharmacy_requests
     set status = case when exists (select 1 from public.pharmacy_request_items i
                                    where i.request_id = v_row.id and i.quantity_served < i.quantity_authorized)
                       then 'PARTIALLY_SERVED' else 'SERVED' end
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pharmacy.request_served', 'pharmacy_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('handover_id', v_handover.id));
  return v_handover;
end;
$$;
comment on function public.serve_pharmacy_request is
  'Remet au service tout ou partie de l''autorisé ; sortie du stock lot par lot selon la péremption (pharmacy.dispense).';

-- close_pharmacy_request : le pharmacien abandonne le reliquat d'une demande validée (rupture
-- prolongée, besoin passé), avec un motif ; la réservation est libérée.
create or replace function public.close_pharmacy_request(p_id uuid, p_reason text)
returns public.pharmacy_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.pharmacy_requests;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  v_row := app.lock_pharmacy_request(p_id);
  if not app.has_permission('pharmacy.dispense', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de clore les demandes de cet établissement.' using errcode = '42501';
  end if;
  if v_row.status not in ('APPROVED', 'PARTIALLY_SERVED') then
    raise exception 'Seule une demande validée et pas entièrement servie se clôt.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi le reste ne sera pas servi.' using errcode = '22023';
  end if;
  update public.pharmacy_requests
     set status = 'CLOSED', closed_by = auth.uid(), closed_at = now(), close_reason = v_reason
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pharmacy.request_closed', 'pharmacy_request', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.close_pharmacy_request is
  'Le pharmacien clôt le reliquat d''une demande validée, avec un motif (pharmacy.dispense).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution (utilisateurs connectés seulement)
-- -----------------------------------------------------------------------------
revoke all on function
  public.pharmacy_availability(uuid),
  public.submit_pharmacy_request(uuid, uuid, text, jsonb, text, uuid, uuid, uuid, uuid, uuid),
  public.update_pharmacy_request(uuid, text, jsonb, timestamptz, text),
  public.cancel_pharmacy_request(uuid, text, timestamptz),
  public.review_pharmacy_request(uuid, text, timestamptz, jsonb, text),
  public.serve_pharmacy_request(uuid, jsonb, uuid, uuid),
  public.close_pharmacy_request(uuid, text)
  from public, anon, service_role;
grant execute on function
  public.pharmacy_availability(uuid),
  public.submit_pharmacy_request(uuid, uuid, text, jsonb, text, uuid, uuid, uuid, uuid, uuid),
  public.update_pharmacy_request(uuid, text, jsonb, timestamptz, text),
  public.cancel_pharmacy_request(uuid, text, timestamptz),
  public.review_pharmacy_request(uuid, text, timestamptz, jsonb, text),
  public.serve_pharmacy_request(uuid, jsonb, uuid, uuid),
  public.close_pharmacy_request(uuid, text)
  to authenticated;
