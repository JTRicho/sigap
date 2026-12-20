-- =============================================================================
-- Pharmacie (3e tranche : utilisation au patient et retours) — note de conception révisée v2.0, §7.
-- La remise au service (tranche 2) n'est pas une administration : le soignant confirme ici, dans
-- le dossier du patient, ce qui a réellement été administré ou utilisé, rattaché au besoin à la
-- venue, à l'intervention ou à l'accouchement. Ce qui n'a pas servi revient à la pharmacie : le
-- pharmacien contrôle le retour ; s'il est réutilisable (conservation respectée, lot disponible et
-- non périmé), il rentre dans son lot d'origine (mouvement SERVICE_RETURN) ; sinon il est refusé
-- et mis à part pour destruction, sans retour en stock.
-- Par ligne de demande servie : reste au service = servi − administré − retourné, jamais négatif.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droit : confirmer une administration (soignants qui soignent les patients ; pas le
-- laboratoire, qui demande des consommables mais n'administre pas).
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('pharmacy.administer', 'pharmacy', 'administer',
   'Confirmer dans le dossier du patient l''administration ou l''utilisation d''un produit remis');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values ('MEDECIN_GENERALISTE'), ('CHIRURGIEN'), ('ANESTHESISTE'), ('SAGE_FEMME'), ('GYNECOLOGUE'),
             ('INFIRMIER'), ('URGENTISTE')) as v (role_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = 'pharmacy.administer'
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Administrations au patient
-- -----------------------------------------------------------------------------
create table public.pharmacy_administrations (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid          not null references public.organizations (id),
  facility_id       uuid          not null,
  request_item_id   uuid          not null,
  product_id        uuid          not null,
  -- Lot administré (l'un des lots remis pour cette ligne) : traçabilité en cas de rappel.
  batch_id          uuid          not null,
  patient_id        uuid          not null,
  encounter_id      uuid,
  surgery_id        uuid          references public.surgeries (id),
  delivery_id       uuid          references public.deliveries (id),
  quantity          integer       not null check (quantity between 1 and 100000),
  administered_at   timestamptz   not null,
  -- Professionnel qui confirme l'administration ou l'utilisation (celui qui l'enregistre).
  administered_by   uuid          not null references public.profiles (id),
  note              varchar(300),
  -- RECORDED enregistrée ; ENTERED_IN_ERROR saisie erronée (motif), ne compte plus.
  status            varchar(20)   not null default 'RECORDED' check (status in ('RECORDED', 'ENTERED_IN_ERROR')),
  error_reason      varchar(300),
  error_by          uuid          references public.profiles (id),
  error_at          timestamptz,
  client_request_id uuid,
  created_at        timestamptz   not null default now(),
  created_by        uuid          default auth.uid(),
  updated_at        timestamptz   not null default now(),
  updated_by        uuid,
  constraint pharmacy_administrations_request_unique unique (organization_id, client_request_id),
  constraint pharmacy_administrations_item
    foreign key (request_item_id, product_id) references public.pharmacy_request_items (id, product_id),
  constraint pharmacy_administrations_batch
    foreign key (batch_id, facility_id, product_id) references public.pharmacy_batches (id, facility_id, product_id),
  constraint pharmacy_administrations_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pharmacy_administrations_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint pharmacy_administrations_encounter
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint pharmacy_administrations_one_act check (num_nonnulls(surgery_id, delivery_id) <= 1),
  constraint pharmacy_administrations_error
    check ((status = 'ENTERED_IN_ERROR') = (num_nonnulls(error_reason, error_by, error_at) = 3))
);
comment on table public.pharmacy_administrations is
  'Administration ou utilisation réelle, pour un patient, d''un produit remis par la pharmacie (distincte de la remise).';
create index pharmacy_administrations_patient_idx on public.pharmacy_administrations (patient_id, administered_at desc);
create index pharmacy_administrations_item_idx on public.pharmacy_administrations (request_item_id);

-- -----------------------------------------------------------------------------
-- Retours à la pharmacie
-- -----------------------------------------------------------------------------
create table public.pharmacy_returns (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid          not null references public.organizations (id),
  facility_id       uuid          not null,
  return_number     varchar(30)   not null,
  request_item_id   uuid          not null,
  product_id        uuid          not null,
  -- Lot d'origine (l'un des lots remis pour cette ligne).
  batch_id          uuid          not null,
  quantity          integer       not null check (quantity between 1 and 100000),
  -- Personne du service qui rapporte les produits, et pharmacien qui les contrôle.
  returned_by       uuid          not null references public.profiles (id),
  received_by       uuid          not null references public.profiles (id),
  returned_at       timestamptz   not null default now(),
  -- ACCEPTED rentré en stock ; REJECTED non réutilisable : rentré puis sorti aussitôt en
  -- « casse ou détérioration » (DAMAGE), mis à part pour destruction.
  decision          varchar(20)   not null check (decision in ('ACCEPTED', 'REJECTED')),
  -- Le pharmacien atteste que les conditions de conservation ont été respectées.
  storage_confirmed boolean       not null default false,
  reason            varchar(300),
  client_request_id uuid,
  created_at        timestamptz   not null default now(),
  created_by        uuid          default auth.uid(),
  constraint pharmacy_returns_number_unique unique (organization_id, return_number),
  constraint pharmacy_returns_request_unique unique (organization_id, client_request_id),
  constraint pharmacy_returns_same_facility unique (id, facility_id),
  constraint pharmacy_returns_two_people check (returned_by <> received_by),
  constraint pharmacy_returns_item
    foreign key (request_item_id, product_id) references public.pharmacy_request_items (id, product_id),
  constraint pharmacy_returns_batch
    foreign key (batch_id, facility_id, product_id) references public.pharmacy_batches (id, facility_id, product_id),
  constraint pharmacy_returns_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pharmacy_returns_decision
    check (case decision when 'ACCEPTED' then storage_confirmed else btrim(coalesce(reason, '')) <> '' end)
);
comment on table public.pharmacy_returns is
  'Retour à la pharmacie de produits remis et non utilisés ; rentré en stock (ACCEPTED) ou refusé et sorti en casse (REJECTED).';
create index pharmacy_returns_item_idx on public.pharmacy_returns (request_item_id);

-- Un retour = un mouvement SERVICE_RETURN ; refusé, il est suivi d'une sortie DAMAGE du même
-- retour (le produit revenu à la pharmacie reste tracé jusqu'à sa sortie pour destruction).
alter table public.pharmacy_stock_movements
  add column return_id uuid,
  add constraint pharmacy_stock_movements_return
    foreign key (return_id, facility_id) references public.pharmacy_returns (id, facility_id),
  add constraint pharmacy_stock_movements_return_link
    check ((movement_type <> 'SERVICE_RETURN' or return_id is not null)
           and (return_id is null or movement_type in ('SERVICE_RETURN', 'DAMAGE')));

-- -----------------------------------------------------------------------------
-- Déclencheurs : numéro RET, created_by, updated_at, audit, verrous
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.pharmacy_returns
  for each row execute function app.assign_document_number('PHARMACY_RETURN', 'return_number');
create trigger set_created_by before insert on public.pharmacy_administrations
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.pharmacy_administrations
  for each row execute function app.set_updated_at();
create trigger set_created_by before insert on public.pharmacy_returns
  for each row execute function app.set_created_by();
create trigger audit after insert or update or delete on public.pharmacy_administrations
  for each row execute function app.audit_row('pharmacy');
create trigger audit after insert or update or delete on public.pharmacy_returns
  for each row execute function app.audit_row('pharmacy');

-- Rien ne s'efface ; un retour ne se modifie pas ; une administration ne change que pour être
-- déclarée erronée (une seule fois, rien d'autre ne bouge).
create or replace function app.guard_pharmacy_usage()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données de la pharmacie ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Une administration ou un retour ne s''efface pas.' using errcode = '22023';
  end if;
  if tg_table_name = 'pharmacy_returns' then
    raise exception 'Un retour enregistré ne se modifie pas.' using errcode = '22023';
  end if;
  if old.status <> 'RECORDED' or new.status <> 'ENTERED_IN_ERROR'
     or (to_jsonb(new) - array['status', 'error_reason', 'error_by', 'error_at', 'updated_at', 'updated_by'])
        <> (to_jsonb(old) - array['status', 'error_reason', 'error_by', 'error_at', 'updated_at', 'updated_by']) then
    raise exception 'Une administration ne se modifie pas : déclarez-la erronée et saisissez-la de nouveau.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_pharmacy_usage() from public;

create trigger guard_delete before delete on public.pharmacy_administrations
  for each row execute function app.guard_pharmacy_usage();
create trigger guard_truncate before truncate on public.pharmacy_administrations
  for each statement execute function app.guard_pharmacy_usage();
create trigger guard_update before update on public.pharmacy_administrations
  for each row execute function app.guard_pharmacy_usage();
create trigger guard_delete before delete on public.pharmacy_returns
  for each row execute function app.guard_pharmacy_usage();
create trigger guard_truncate before truncate on public.pharmacy_returns
  for each statement execute function app.guard_pharmacy_usage();
create trigger guard_update before update on public.pharmacy_returns
  for each row execute function app.guard_pharmacy_usage();

-- -----------------------------------------------------------------------------
-- Lecture
-- -----------------------------------------------------------------------------
alter table public.pharmacy_administrations enable row level security;
alter table public.pharmacy_returns enable row level security;

-- Administrations : dossier du patient, pour les soignants et la pharmacie qui voient les patients.
create policy pharmacy_administrations_select on public.pharmacy_administrations
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and facility_id in (select app.current_facility_ids())
         and (select app.has_permission('patient.view', facility_id))
         and ((select app.has_permission('pharmacy.administer', facility_id))
              or (select app.has_permission('pharmacy.dispense', facility_id))
              or (select app.has_permission('pharmacy.view', facility_id))));
-- Retours : la pharmacie, et le demandeur pour ses demandes (même règle que la ligne de demande).
create policy pharmacy_returns_select on public.pharmacy_returns
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and facility_id in (select app.current_facility_ids())
         and exists (select 1 from public.pharmacy_request_items i where i.id = pharmacy_returns.request_item_id));

revoke all on public.pharmacy_administrations, public.pharmacy_returns from anon;
revoke insert, update, delete, truncate, references, trigger, maintain on public.pharmacy_administrations,
  public.pharmacy_returns from authenticated;
grant select on public.pharmacy_administrations, public.pharmacy_returns to authenticated;

-- Journal d'audit : les administrations portent un patient → il faut aussi patient.view
-- (sinon identique à 20261218000200).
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
         and (table_name not in ('pharmacy_requests', 'pharmacy_request_items', 'pharmacy_administrations')
              or (select app.has_permission('patient.view'))));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Ce qui reste au service pour une ligne : servi − administré (non erroné) − retourné.
create or replace function app.pharmacy_item_remaining(p_item_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select i.quantity_served
         - coalesce((select sum(a.quantity) from public.pharmacy_administrations a
                     where a.request_item_id = i.id and a.status = 'RECORDED'), 0)
         - coalesce((select sum(r.quantity) from public.pharmacy_returns r where r.request_item_id = i.id), 0)
  from public.pharmacy_request_items i
  where i.id = p_item_id
$$;
revoke all on function app.pharmacy_item_remaining(uuid) from public;

-- Même chose pour un lot d'une ligne ; p_until = ne compter que les remises faites jusque-là.
create or replace function app.pharmacy_item_batch_remaining(p_item_id uuid, p_batch_id uuid,
                                                             p_until timestamptz default null)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce((select -sum(m.quantity) from public.pharmacy_stock_movements m
                   join public.pharmacy_handovers h on h.id = m.handover_id
                   where m.request_item_id = p_item_id and m.batch_id = p_batch_id
                     and (p_until is null or h.handed_at <= p_until)), 0)
         - coalesce((select sum(a.quantity) from public.pharmacy_administrations a
                     where a.request_item_id = p_item_id and a.batch_id = p_batch_id and a.status = 'RECORDED'), 0)
         - coalesce((select sum(r.quantity) from public.pharmacy_returns r
                     where r.request_item_id = p_item_id and r.batch_id = p_batch_id), 0)
$$;
revoke all on function app.pharmacy_item_batch_remaining(uuid, uuid, timestamptz) from public;

-- Soignant de l'établissement qui peut recevoir ou rapporter des produits : peut demander à la
-- pharmacie, ou aide-soignant ; jamais quelqu'un de la pharmacie (même règle qu'à la remise).
create or replace function app.is_pharmacy_care_staff(p_user_id uuid, p_organization_id uuid, p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.profiles pr
                 where pr.id = p_user_id and pr.organization_id = p_organization_id and pr.status = 'ACTIVE')
     and (app.user_has_permission(p_user_id, 'pharmacy.request', p_facility_id)
          or exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id and r.is_active
                     where ur.user_id = p_user_id and r.code = 'AIDE_SOIGNANT' and ur.status = 'ACTIVE'
                       and (ur.facility_id is null or ur.facility_id = p_facility_id)
                       and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now())))
     and not app.user_has_permission(p_user_id, 'pharmacy.dispense', p_facility_id)
$$;
revoke all on function app.is_pharmacy_care_staff(uuid, uuid, uuid) from public;

-- =============================================================================
-- Lecture pour les écrans des soignants
-- =============================================================================

-- Produits remis pour ce patient (demandes individualisées) et pas encore administrés ni rapportés.
create or replace function public.pharmacy_patient_items(p_patient_id uuid, p_facility_id uuid)
returns table (
  request_item_id uuid,
  request_number  varchar,
  service_id      uuid,
  product_id      uuid,
  product_name    varchar,
  dispensing_unit varchar,
  quantity_served integer,
  remaining       bigint,
  encounter_id    uuid,
  surgery_id      uuid,
  delivery_id     uuid,
  last_handed_at  timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('patient.view', p_facility_id)
     or not (app.has_permission('pharmacy.administer', p_facility_id) or app.has_permission('pharmacy.dispense', p_facility_id)) then
    raise exception 'Vous n''avez pas accès aux produits remis pour les patients de cet établissement.'
      using errcode = '42501';
  end if;
  return query
  select i.id, r.request_number, r.service_id, p.id, p.name, p.dispensing_unit, i.quantity_served,
         app.pharmacy_item_remaining(i.id), r.encounter_id, r.surgery_id, r.delivery_id,
         (select max(h.handed_at) from public.pharmacy_handovers h
          join public.pharmacy_stock_movements m on m.handover_id = h.id
          where m.request_item_id = i.id)
  from public.pharmacy_request_items i
  join public.pharmacy_requests r on r.id = i.request_id
  join public.pharmacy_products p on p.id = i.product_id
  where r.patient_id = p_patient_id and r.facility_id = p_facility_id
    and r.organization_id = app.current_organization_id() and i.quantity_served > 0
    and app.pharmacy_item_remaining(i.id) > 0
  order by r.requested_at desc, i.line_no;
end;
$$;
comment on function public.pharmacy_patient_items is
  'Produits remis par la pharmacie pour ce patient, restant à administrer ou à rapporter.';

-- Produits remis à un service (demandes générales) et pas encore utilisés ni rapportés : la
-- dotation du service, sans patient ni motif.
create or replace function public.pharmacy_service_items(p_service_id uuid)
returns table (
  request_item_id uuid,
  request_number  varchar,
  product_id      uuid,
  product_name    varchar,
  dispensing_unit varchar,
  quantity_served integer,
  remaining       bigint,
  last_handed_at  timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_facility uuid;
begin
  select s.facility_id into v_facility from public.services s
  join public.facilities f on f.id = s.facility_id
  where s.id = p_service_id and f.organization_id = app.current_organization_id();
  if v_facility is null or v_facility not in (select app.current_facility_ids())
     or not (app.has_permission('pharmacy.administer', v_facility) or app.has_permission('pharmacy.request', v_facility)
             or app.has_permission('pharmacy.dispense', v_facility)) then
    raise exception 'Vous n''avez pas accès aux produits de ce service.' using errcode = '42501';
  end if;
  return query
  select i.id, r.request_number, p.id, p.name, p.dispensing_unit, i.quantity_served,
         app.pharmacy_item_remaining(i.id),
         (select max(h.handed_at) from public.pharmacy_handovers h
          join public.pharmacy_stock_movements m on m.handover_id = h.id
          where m.request_item_id = i.id)
  from public.pharmacy_request_items i
  join public.pharmacy_requests r on r.id = i.request_id
  join public.pharmacy_products p on p.id = i.product_id
  where r.service_id = p_service_id and r.patient_id is null and i.quantity_served > 0
    and app.pharmacy_item_remaining(i.id) > 0
  order by p.name, r.requested_at;
end;
$$;
comment on function public.pharmacy_service_items is
  'Dotation d''un service : produits remis (demandes générales) restant à utiliser ou à rapporter.';

-- =============================================================================
-- Administration au patient
-- =============================================================================

-- record_pharmacy_administration : un soignant confirme qu'il a administré ou utilisé, pour un
-- patient, une quantité d'un produit remis (ligne de demande servie). Demande individualisée :
-- le patient est celui de la demande, et le contexte (venue, intervention, accouchement) celui
-- de la demande sauf s'il est précisé. Demande générale (dotation du service) : patient et
-- contexte au choix.
create or replace function public.record_pharmacy_administration(
  p_request_item_id uuid,
  p_quantity        integer,
  p_patient_id      uuid default null,
  p_administered_at timestamptz default null,
  p_note            text default null,
  p_encounter_id    uuid default null,
  p_surgery_id      uuid default null,
  p_delivery_id     uuid default null,
  p_request_id      uuid default null,
  p_batch_id        uuid default null
)
returns public.pharmacy_administrations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_item    public.pharmacy_request_items;
  v_req     public.pharmacy_requests;
  v_row     public.pharmacy_administrations;
  v_patient uuid;
  v_enc     uuid := p_encounter_id;
  v_surg    uuid := p_surgery_id;
  v_deliv   uuid := p_delivery_id;
  v_at      timestamptz := coalesce(p_administered_at, now());
  v_batch   uuid := p_batch_id;
  v_lots    uuid[];
  v_left    bigint;
  v_note    text := app.optional_text(p_note, 300, 'Remarque');
begin
  select i.* into v_item from public.pharmacy_request_items i
  where i.id = p_request_item_id and i.organization_id = v_org;
  select r.* into v_req from public.pharmacy_requests r where r.id = v_item.request_id;
  if v_org is null or auth.uid() is null or v_item.id is null
     or v_req.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.administer', v_req.facility_id)
     or not app.has_permission('patient.view', v_req.facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une administration pour ce produit.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_administration:' || p_request_id::text, 0));
    select a.* into v_row from public.pharmacy_administrations a
    where a.organization_id = v_org and a.client_request_id = p_request_id;
    if v_row.id is not null then
      if v_row.administered_by <> auth.uid() or v_row.request_item_id <> v_item.id
         or v_row.quantity is distinct from p_quantity
         or (p_patient_id is not null and v_row.patient_id <> p_patient_id)
         or (p_batch_id is not null and v_row.batch_id <> p_batch_id) then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  -- Verrou de la ligne : deux saisies simultanées ne consomment pas deux fois le même reste.
  select i.* into v_item from public.pharmacy_request_items i where i.id = v_item.id for update;

  if v_req.patient_id is not null then
    if p_patient_id is not null and p_patient_id <> v_req.patient_id then
      raise exception 'Ce produit a été remis pour un autre patient.' using errcode = '22023';
    end if;
    v_patient := v_req.patient_id;
    -- Contexte de la demande, champ par champ, sauf ce qui est précisé.
    v_enc := coalesce(p_encounter_id, v_req.encounter_id);
    if num_nonnulls(p_surgery_id, p_delivery_id) = 0 then
      v_surg := v_req.surgery_id;
      v_deliv := v_req.delivery_id;
    end if;
  else
    if p_patient_id is null then
      raise exception 'Indiquez le patient à qui le produit a été administré.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
      raise exception 'Ce patient est introuvable.' using errcode = '22023';
    end if;
    v_patient := p_patient_id;
  end if;
  if v_enc is not null and not exists (select 1 from public.encounters e
                                       where e.id = v_enc and e.patient_id = v_patient
                                         and e.facility_id = v_req.facility_id and e.status <> 'CANCELLED') then
    raise exception 'Cette venue n''est pas celle de ce patient dans cet établissement.' using errcode = '22023';
  end if;
  if num_nonnulls(v_surg, v_deliv) > 1 then
    raise exception 'Rattachez l''administration à une intervention OU à un accouchement.' using errcode = '22023';
  end if;
  if v_surg is not null and not exists (select 1 from public.surgeries s
                                        where s.id = v_surg and s.patient_id = v_patient
                                          and s.facility_id = v_req.facility_id and s.status <> 'CANCELLED') then
    raise exception 'Cette intervention n''est pas celle de ce patient dans cet établissement.' using errcode = '22023';
  end if;
  if v_deliv is not null and not exists (select 1 from public.deliveries d
                                         where d.id = v_deliv and d.patient_id = v_patient
                                           and d.facility_id = v_req.facility_id and d.status <> 'CANCELLED') then
    raise exception 'Cet accouchement n''est pas celui de cette patiente dans cet établissement.' using errcode = '22023';
  end if;

  if p_quantity is null or p_quantity < 1 then
    raise exception 'Quantité administrée : au moins 1.' using errcode = '22023';
  end if;
  v_left := app.pharmacy_item_remaining(v_item.id);
  if p_quantity > v_left then
    raise exception 'Il ne reste que % de ce produit au service pour cette demande.', greatest(v_left, 0)
      using errcode = '22023';
  end if;
  if v_at > now() + interval '5 minutes' then
    raise exception 'L''heure d''administration ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  -- Lot : celui indiqué, sinon le seul lot remis pour cette ligne qui en contient encore.
  select array_agg(distinct m.batch_id) into v_lots from public.pharmacy_stock_movements m
  where m.request_item_id = v_item.id and app.pharmacy_item_batch_remaining(v_item.id, m.batch_id) > 0;
  if v_batch is null then
    if coalesce(array_length(v_lots, 1), 0) > 1 then
      raise exception 'Ce produit a été remis en plusieurs lots : indiquez le lot administré.' using errcode = '22023';
    end if;
    v_batch := v_lots[1];
  elsif not (v_batch = any (coalesce(v_lots, array[]::uuid[]))) then
    raise exception 'Ce lot n''a pas été remis pour cette demande, ou il n''en reste plus au service.'
      using errcode = '22023';
  end if;
  -- Ce qui avait été remis de ce lot à l'heure indiquée doit couvrir la quantité.
  v_left := app.pharmacy_item_batch_remaining(v_item.id, v_batch, v_at);
  if p_quantity > v_left then
    raise exception 'À l''heure indiquée, la pharmacie n''avait remis que % de ce lot encore disponible(s) au service.',
      greatest(v_left, 0) using errcode = '22023';
  end if;

  insert into public.pharmacy_administrations (organization_id, facility_id, request_item_id, product_id, batch_id,
                                               patient_id, encounter_id, surgery_id, delivery_id, quantity,
                                               administered_at, administered_by, note, client_request_id)
  values (v_org, v_req.facility_id, v_item.id, v_item.product_id, v_batch, v_patient, v_enc, v_surg, v_deliv,
          p_quantity, v_at, auth.uid(), v_note, p_request_id)
  returning * into v_row;
  perform app.emit_event('pharmacy.administration_recorded', 'pharmacy_administration', v_row.id, v_row.facility_id,
                         '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_pharmacy_administration is
  'Le soignant confirme l''administration ou l''utilisation d''un produit remis, pour un patient (pharmacy.administer).';

-- mark_pharmacy_administration_error : l'auteur déclare sa saisie erronée, avec un motif ; la
-- quantité redevient disponible au service.
create or replace function public.mark_pharmacy_administration_error(p_id uuid, p_reason text,
                                                                     p_expected_updated_at timestamptz)
returns public.pharmacy_administrations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.pharmacy_administrations;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select a.* into v_row from public.pharmacy_administrations a
  where a.id = p_id and a.organization_id = app.current_organization_id()
    and a.facility_id in (select app.current_facility_ids())
  for update;
  if v_row.id is null or not app.has_permission('patient.view', v_row.facility_id) then
    raise exception 'Cette administration est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.administered_by <> auth.uid() or not app.has_permission('pharmacy.administer', v_row.facility_id) then
    raise exception 'Seul le soignant qui l''a saisie peut déclarer une administration erronée.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette administration a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status <> 'RECORDED' then
    raise exception 'Cette administration est déjà déclarée erronée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi la saisie est erronée.' using errcode = '22023';
  end if;
  update public.pharmacy_administrations
     set status = 'ENTERED_IN_ERROR', error_reason = v_reason, error_by = auth.uid(), error_at = now()
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pharmacy.administration_entered_in_error', 'pharmacy_administration', v_row.id,
                         v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.mark_pharmacy_administration_error is
  'L''auteur déclare une administration erronée (motif) ; elle ne compte plus.';

-- =============================================================================
-- Retour à la pharmacie
-- =============================================================================

-- record_pharmacy_return : le pharmacien enregistre le retour de produits non utilisés, rapportés
-- par un soignant du service. p_batch_id = lot d'origine (l'un de ceux remis pour cette ligne).
-- Accepté (conservation attestée, lot disponible et non périmé) : le produit rentre dans son lot.
-- Refusé (motif) : il est mis à part pour destruction, sans retour en stock.
create or replace function public.record_pharmacy_return(
  p_request_item_id   uuid,
  p_batch_id          uuid,
  p_quantity          integer,
  p_returned_by       uuid,
  p_accept            boolean,
  p_storage_confirmed boolean default false,
  p_reason            text default null,
  p_request_id        uuid default null
)
returns public.pharmacy_returns
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_item   public.pharmacy_request_items;
  v_req    public.pharmacy_requests;
  v_batch  public.pharmacy_batches;
  v_row    public.pharmacy_returns;
  v_issued bigint;
  v_left   bigint;
  v_cost   numeric;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select i.* into v_item from public.pharmacy_request_items i
  where i.id = p_request_item_id and i.organization_id = v_org;
  select r.* into v_req from public.pharmacy_requests r where r.id = v_item.request_id;
  if v_org is null or auth.uid() is null or v_item.id is null
     or v_req.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.dispense', v_req.facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer un retour à la pharmacie de cet établissement.'
      using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_return:' || p_request_id::text, 0));
    select r.* into v_row from public.pharmacy_returns r where r.organization_id = v_org and r.client_request_id = p_request_id;
    if v_row.id is not null then
      if v_row.received_by <> auth.uid() or v_row.request_item_id <> v_item.id
         or v_row.batch_id is distinct from p_batch_id or v_row.quantity is distinct from p_quantity
         or v_row.returned_by is distinct from p_returned_by
         or v_row.decision is distinct from (case when p_accept then 'ACCEPTED' else 'REJECTED' end) then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if p_returned_by is null or p_returned_by = auth.uid()
     or not app.is_pharmacy_care_staff(p_returned_by, v_org, v_req.facility_id) then
    raise exception 'Indiquez le soignant du service qui rapporte les produits (pas quelqu''un de la pharmacie).'
      using errcode = '22023';
  end if;
  if p_accept is null then
    raise exception 'Indiquez si le retour est accepté en stock ou refusé.' using errcode = '22023';
  end if;
  if p_accept and not coalesce(p_storage_confirmed, false) then
    raise exception 'Pour remettre en stock, attestez que les conditions de conservation ont été respectées.'
      using errcode = '22023';
  end if;
  if not p_accept and v_reason is null then
    raise exception 'Indiquez pourquoi le retour est refusé.' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Quantité rapportée : au moins 1.' using errcode = '22023';
  end if;

  -- Verrous : la ligne (reste au service), puis le lot (dans cet ordre, comme la remise).
  select i.* into v_item from public.pharmacy_request_items i where i.id = v_item.id for update;
  perform pg_advisory_xact_lock(hashtextextended('pharmacy_stock:' || v_req.facility_id::text || ':'
                                                 || v_item.product_id::text, 0));
  select b.* into v_batch from public.pharmacy_batches b
  where b.id = p_batch_id and b.product_id = v_item.product_id and b.facility_id = v_req.facility_id
  for update;
  select coalesce(-sum(m.quantity), 0), max(m.unit_cost) into v_issued, v_cost
  from public.pharmacy_stock_movements m
  where m.request_item_id = v_item.id and m.batch_id = p_batch_id;
  if v_batch.id is null or v_issued = 0 then
    raise exception 'Ce lot n''a pas été remis pour cette demande.' using errcode = '22023';
  end if;
  v_left := app.pharmacy_item_batch_remaining(v_item.id, p_batch_id);
  if p_quantity > v_left then
    raise exception 'On ne peut rapporter que % de ce lot (remis, moins administré et déjà rapporté).',
      greatest(v_left, 0) using errcode = '22023';
  end if;
  if p_accept and (v_batch.status <> 'AVAILABLE' or v_batch.expiry_date < app.org_today(v_org)) then
    raise exception 'Le lot % est bloqué ou périmé : le retour ne rentre pas en stock, refusez-le avec un motif.',
      v_batch.batch_number using errcode = '22023';
  end if;
  if p_accept and exists (select 1 from public.pharmacy_products p where p.id = v_item.product_id and p.status <> 'ACTIVE') then
    raise exception 'Ce produit est suspendu ou retiré : le retour ne rentre pas en stock, refusez-le avec un motif.'
      using errcode = '22023';
  end if;

  insert into public.pharmacy_returns (organization_id, facility_id, request_item_id, product_id, batch_id, quantity,
                                       returned_by, received_by, decision, storage_confirmed, reason, client_request_id)
  values (v_org, v_req.facility_id, v_item.id, v_item.product_id, v_batch.id, p_quantity, p_returned_by, auth.uid(),
          case when p_accept then 'ACCEPTED' else 'REJECTED' end, coalesce(p_storage_confirmed, false), v_reason,
          p_request_id)
  returning * into v_row;
  insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                               quantity, unit_cost, reason, performed_by, return_id)
  values (v_org, v_req.facility_id, v_batch.id, v_item.product_id, 'SERVICE_RETURN', p_quantity, v_cost,
          coalesce(v_reason, 'Retour du service ' || v_row.return_number), auth.uid(), v_row.id);
  if not p_accept then
    -- Refusé : sorti aussitôt en casse ou détérioration, à détruire (perte tracée, coût compris).
    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                 quantity, unit_cost, reason, occurred_on, performed_by, return_id)
    values (v_org, v_req.facility_id, v_batch.id, v_item.product_id, 'DAMAGE', -p_quantity, v_cost,
            'Retour refusé ' || v_row.return_number || ' : ' || v_reason, app.org_today(v_org), auth.uid(), v_row.id);
  end if;
  perform app.emit_event('pharmacy.return_recorded', 'pharmacy_return', v_row.id, v_row.facility_id,
                         jsonb_build_object('decision', v_row.decision));
  return v_row;
end;
$$;
comment on function public.record_pharmacy_return is
  'Le pharmacien enregistre le retour de produits non utilisés : remis en stock dans leur lot ou refusé (pharmacy.dispense).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution (utilisateurs connectés seulement)
-- -----------------------------------------------------------------------------
revoke all on function
  public.pharmacy_patient_items(uuid, uuid),
  public.pharmacy_service_items(uuid),
  public.record_pharmacy_administration(uuid, integer, uuid, timestamptz, text, uuid, uuid, uuid, uuid, uuid),
  public.mark_pharmacy_administration_error(uuid, text, timestamptz),
  public.record_pharmacy_return(uuid, uuid, integer, uuid, boolean, boolean, text, uuid)
  from public, anon, service_role;
grant execute on function
  public.pharmacy_patient_items(uuid, uuid),
  public.pharmacy_service_items(uuid),
  public.record_pharmacy_administration(uuid, integer, uuid, timestamptz, text, uuid, uuid, uuid, uuid, uuid),
  public.mark_pharmacy_administration_error(uuid, text, timestamptz),
  public.record_pharmacy_return(uuid, uuid, integer, uuid, boolean, boolean, text, uuid)
  to authenticated;
