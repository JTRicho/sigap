-- =============================================================================
-- Urgences (2e tranche : soins et facturation) — note de conception du 23/12/2026.
--   * emergency_cares : un soin fait UNE fois. ORDERED (prescrit) → DONE (fait) / NOT_DONE (non fait, motif) /
--     CANCELLED (prescription annulée) ; DONE ou NOT_DONE → ENTERED_IN_ERROR (signalé par son auteur : la
--     prescription se représente aussitôt) ;
--   * ordre oral : l'infirmier note le soin fait et nomme le médecin, qui confirme ou conteste ensuite ;
--   * un médicament remis par la pharmacie est déduit quand il est noté donné ;
--   * facture : une consultation d'urgence par passage (acte réglé dans emergency_rates) et chaque soin fait, au
--     prix des soins d'hospitalisation (care_rates). Après les soins ; ne bloque jamais le départ ;
--   * une venue dont la consultation est déjà payée (patient venu de la salle d'attente) ne la paie pas deux fois ;
--   * après la signature, le médecin peut ouvrir une nouvelle consultation pendant le même passage.
-- Ordre des verrous : patient, venue, passage, soin, session de caisse.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('emergency.care', 'emergency', 'care', 'Noter un soin aux urgences');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p
where r.code in ('INFIRMIER', 'URGENTISTE', 'MEDECIN_GENERALISTE') and p.code = 'emergency.care'
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.emergency_cares (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid          not null references public.organizations (id),
  facility_id        uuid          not null,
  visit_id           uuid          not null,
  care_type          varchar(20)   not null
                       check (care_type in ('MEDICATION', 'INFUSION', 'DRESSING', 'MONITORING', 'HYGIENE', 'OTHER')),
  label              varchar(200)  not null check (btrim(label) <> ''),
  product_id         uuid,
  dose               varchar(100),
  route              varchar(50),
  instructions       varchar(1000),
  status             varchar(20)   not null default 'ORDERED'
                       check (status in ('ORDERED', 'DONE', 'NOT_DONE', 'CANCELLED', 'ENTERED_IN_ERROR')),
  -- Médecin qui prescrit, ou médecin nommé par l'infirmier pour un ordre oral.
  ordered_by         uuid          not null references public.profiles (id),
  ordered_at         timestamptz   not null default now(),
  verbal_status      varchar(20)   check (verbal_status in ('PENDING', 'CONFIRMED', 'DISPUTED')),
  verbal_answered_at timestamptz,
  verbal_note        varchar(500),
  performed_at       timestamptz,
  performed_by       uuid          references public.profiles (id),
  -- Heure de la saisie : la caisse s'arrête à l'heure de son affichage.
  recorded_at        timestamptz,
  not_done_reason    varchar(500),
  dose_given         varchar(100),
  result             varchar(300),
  product_source     varchar(20)
                       check (product_source in ('PHARMACY', 'WARD_STOCK', 'OPENED_CONTAINER', 'PATIENT', 'OUTSIDE')),
  note               varchar(1000),
  -- Explication d'un écart avec la prescription.
  override_reason    varchar(500),
  closed_reason      varchar(500),
  closed_at          timestamptz,
  -- Soin remis à faire après une saisie signalée en erreur.
  replaces_id        uuid          references public.emergency_cares (id),
  client_request_id  uuid,
  request_hash       text,
  record_request_id  uuid,
  record_hash        text,
  created_at         timestamptz   not null default now(),
  created_by         uuid          default auth.uid(),
  updated_at         timestamptz   not null default now(),
  updated_by         uuid,
  constraint emergency_cares_same_facility unique (id, facility_id, organization_id),
  constraint emergency_cares_request_unique unique (organization_id, client_request_id),
  constraint emergency_cares_record_unique unique (organization_id, record_request_id),
  constraint emergency_cares_visit
    foreign key (visit_id, facility_id, organization_id) references public.emergency_visits (id, facility_id, organization_id),
  constraint emergency_cares_product
    foreign key (product_id, organization_id) references public.pharmacy_products (id, organization_id),
  constraint emergency_cares_product_type check (product_id is null or care_type in ('MEDICATION', 'INFUSION')),
  constraint emergency_cares_dose check (care_type not in ('MEDICATION', 'INFUSION') or btrim(coalesce(dose, '')) <> ''),
  constraint emergency_cares_performed
    check (num_nonnulls(performed_at, performed_by, recorded_at) in (0, 3)
           and (status not in ('DONE', 'NOT_DONE', 'ENTERED_IN_ERROR') or performed_at is not null)
           and (status not in ('ORDERED', 'CANCELLED') or performed_at is null)
           and (status <> 'NOT_DONE' or not_done_reason is not null)),
  constraint emergency_cares_closed
    check ((status in ('CANCELLED', 'ENTERED_IN_ERROR')) = (closed_reason is not null)
           and (closed_reason is null) = (closed_at is null)),
  constraint emergency_cares_verbal
    check ((verbal_status is null or performed_at is not null)
           and (coalesce(verbal_status, 'PENDING') = 'PENDING') = (verbal_answered_at is null)
           and (coalesce(verbal_status, '') <> 'DISPUTED' or verbal_note is not null))
);
comment on table public.emergency_cares is 'Soin prescrit et réalisé une fois aux urgences ; un soin noté ne s''efface pas.';
create index emergency_cares_visit_idx on public.emergency_cares (visit_id, ordered_at);
create index emergency_cares_verbal_idx on public.emergency_cares (ordered_by) where verbal_status = 'PENDING';
create index emergency_cares_done_idx on public.emergency_cares (facility_id, visit_id) where status = 'DONE';

create table public.emergency_care_products (
  id                         uuid primary key default gen_random_uuid(),
  organization_id            uuid        not null references public.organizations (id),
  facility_id                uuid        not null,
  emergency_care_id          uuid        not null,
  pharmacy_administration_id uuid        not null references public.pharmacy_administrations (id),
  -- Administration déjà notée dans la pharmacie, seulement rattachée.
  was_linked                 boolean     not null,
  created_at                 timestamptz not null default now(),
  created_by                 uuid        default auth.uid(),
  constraint emergency_care_products_care
    foreign key (emergency_care_id, facility_id, organization_id) references public.emergency_cares (id, facility_id, organization_id),
  constraint emergency_care_products_once unique (emergency_care_id, pharmacy_administration_id)
);
comment on table public.emergency_care_products is 'Produits de la pharmacie utilisés pour un soin des urgences.';
create index emergency_care_products_admin_idx on public.emergency_care_products (pharmacy_administration_id);

create table public.emergency_rates (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid        not null unique references public.organizations (id),
  service_catalog_id uuid        not null,
  created_at         timestamptz not null default now(),
  created_by         uuid        default auth.uid(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid,
  constraint emergency_rates_service
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.emergency_rates is 'Acte du catalogue facturé pour la consultation d''urgence (une par passage).';

-- Ce que porte chaque facture d'un passage. released : facture annulée, à facturer de nouveau.
create table public.invoice_emergency_items (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid        not null references public.organizations (id),
  facility_id       uuid        not null,
  -- Vide : gratuit, clos au départ sans facture.
  invoice_id        uuid,
  visit_id          uuid        not null,
  -- Vide : la consultation d'urgence.
  emergency_care_id uuid,
  care_type         varchar(20),
  released          boolean     not null default false,
  created_at        timestamptz not null default now(),
  created_by        uuid        default auth.uid(),
  constraint invoice_emergency_items_invoice foreign key (invoice_id, facility_id) references public.invoices (id, facility_id),
  constraint invoice_emergency_items_visit
    foreign key (visit_id, facility_id, organization_id) references public.emergency_visits (id, facility_id, organization_id),
  constraint invoice_emergency_items_care
    foreign key (emergency_care_id, facility_id, organization_id)
    references public.emergency_cares (id, facility_id, organization_id),
  constraint invoice_emergency_items_kind check ((emergency_care_id is null) = (care_type is null))
);
comment on table public.invoice_emergency_items is 'Consultation et soins des urgences portés sur une facture ; jamais deux fois.';
create unique index invoice_emergency_items_visit_once on public.invoice_emergency_items (visit_id)
  where emergency_care_id is null and not released;
create unique index invoice_emergency_items_care_once on public.invoice_emergency_items (emergency_care_id)
  where emergency_care_id is not null and not released;
create index invoice_emergency_items_invoice_idx on public.invoice_emergency_items (invoice_id);
create index invoice_emergency_items_visit_idx on public.invoice_emergency_items (visit_id);

alter table public.emergency_visits add constraint emergency_visits_invoice_link unique (id, facility_id, patient_id);
-- Venues précédentes du même passage (nouvelle consultation ouverte après une signature).
alter table public.emergency_visits add column previous_encounter_ids uuid[] not null default '{}';

alter table public.invoices add column emergency_visit_id uuid;
alter table public.invoices add constraint invoices_emergency_same_facility
  foreign key (emergency_visit_id, facility_id, patient_id) references public.emergency_visits (id, facility_id, patient_id);
alter table public.invoices drop constraint invoices_one_forfait_link;
alter table public.invoices add constraint invoices_one_forfait_link
  check (num_nonnulls(delivery_id, surgery_id, lab_order_id, admission_id, emergency_visit_id) <= 1);
comment on column public.invoices.emergency_visit_id is
  'Passage aux urgences réglé par la facture (rempli seulement par bill_emergency / request_emergency_waiver).';
create index invoices_emergency_idx on public.invoices (emergency_visit_id) where emergency_visit_id is not null;

-- -----------------------------------------------------------------------------
-- Déclencheurs
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['emergency_cares', 'emergency_care_products', 'emergency_rates'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(%L)', t,
                   case when t = 'emergency_rates' then 'admin' else 'emergency' end);
    if t <> 'emergency_care_products' then
      execute format('create trigger set_updated_at before update on public.%I
                        for each row execute function app.set_updated_at()', t);
    end if;
  end loop;
end;
$$;

create or replace function app.guard_emergency_care()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by', 'verbal_status', 'verbal_answered_at', 'verbal_note'];
begin
  if tg_op <> 'UPDATE' or tg_table_name = 'emergency_care_products' then
    raise exception 'Un soin des urgences ne s''efface pas et ne se modifie pas : signalez une erreur.' using errcode = '22023';
  end if;
  if old.status = 'ORDERED' then
    v_free := v_free || array['status', 'performed_at', 'performed_by', 'recorded_at', 'not_done_reason', 'dose_given', 'result',
                              'product_source', 'note', 'override_reason', 'closed_reason', 'closed_at', 'record_request_id',
                              'record_hash'];
  elsif old.status in ('DONE', 'NOT_DONE') and new.status = 'ENTERED_IN_ERROR' then
    v_free := v_free || array['status', 'closed_reason', 'closed_at'];
  end if;
  if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
    raise exception 'Un soin noté ne se modifie pas : signalez une erreur.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_emergency_care() from public;
create trigger guard_care before update or delete on public.emergency_cares
  for each row execute function app.guard_emergency_care();
create trigger guard_truncate before truncate on public.emergency_cares
  for each statement execute function app.guard_emergency_care();
create trigger guard_care before update or delete on public.emergency_care_products
  for each row execute function app.guard_emergency_care();
create trigger guard_truncate before truncate on public.emergency_care_products
  for each statement execute function app.guard_emergency_care();
create trigger guard_items before update or delete on public.invoice_emergency_items
  for each row execute function app.guard_invoice_nights();
create trigger guard_truncate before truncate on public.invoice_emergency_items
  for each statement execute function app.guard_invoice_nights();

-- Facture annulée : la consultation et les soins redeviennent à facturer.
create or replace function app.release_emergency_items()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.invoice_emergency_items set released = true where invoice_id = new.id and not released;
  return null;
end;
$$;
revoke all on function app.release_emergency_items() from public;
create trigger release_emergency after update of status on public.invoices
  for each row when (new.status = 'CANCELLED' and old.status <> 'CANCELLED')
  execute function app.release_emergency_items();

-- Lien facture → passage (même mécanisme que l'hospitalisation ; avant one_open_invoice_per_encounter).
create or replace function app.link_invoice_to_emergency()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.emergency_visit_id := nullif(current_setting('sigap.billing_emergency_id', true), '')::uuid;
  if new.emergency_visit_id is not null then
    if not exists (select 1 from public.emergency_visits v
                   where v.id = new.emergency_visit_id and v.patient_id = new.patient_id and v.facility_id = new.facility_id) then
      raise exception 'Cette facture ne correspond pas au patient des urgences.' using errcode = '22023';
    end if;
    new.encounter_id := null;
  end if;
  return new;
end;
$$;
revoke all on function app.link_invoice_to_emergency() from public;
create trigger link_emergency before insert on public.invoices
  for each row execute function app.link_invoice_to_emergency();

-- Le taux de l'assureur dépend de la catégorie : la consultation d'urgence reste dans « Consultation ».
create or replace function app.check_emergency_service_category()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category <> 'CONSULTATION' and exists (select 1 from public.emergency_rates r where r.service_catalog_id = new.id) then
    raise exception 'Cet acte est le prix de la consultation d''urgence : il reste dans la catégorie « Consultation ».'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_emergency_service_category() from public;
create trigger check_emergency_category before update of category on public.service_catalog
  for each row execute function app.check_emergency_service_category();

-- -----------------------------------------------------------------------------
-- Lecture
-- -----------------------------------------------------------------------------
alter table public.emergency_cares enable row level security;
alter table public.emergency_care_products enable row level security;
alter table public.emergency_rates enable row level security;
alter table public.invoice_emergency_items enable row level security;
create policy emergency_cares_select on public.emergency_cares
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('emergency.view_record', facility_id));
create policy emergency_care_products_select on public.emergency_care_products
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('emergency.view_record', facility_id));
create policy emergency_rates_select on public.emergency_rates
  for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy invoice_emergency_items_select on public.invoice_emergency_items
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('emergency.view_record', facility_id));
revoke all on public.emergency_cares, public.emergency_care_products, public.emergency_rates, public.invoice_emergency_items from anon;
revoke insert, update, delete, truncate, references, trigger, maintain
  on public.emergency_cares, public.emergency_care_products, public.emergency_rates, public.invoice_emergency_items from authenticated;
grant select on public.emergency_cares, public.emergency_care_products, public.emergency_rates, public.invoice_emergency_items
  to authenticated;

-- -----------------------------------------------------------------------------
-- Même médicament, même produit : urgences, pharmacie et service d'hospitalisation se voient
-- -----------------------------------------------------------------------------

-- Administration de la pharmacie rattachée à un soin des urgences fait.
create or replace function app.given_in_emergency(p_administration_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.emergency_care_products l
                 join public.emergency_cares c on c.id = l.emergency_care_id and c.status = 'DONE'
                 where l.pharmacy_administration_id = p_administration_id)
$$;
revoke all on function app.given_in_emergency(uuid) from public;

-- Ce soin fait est-il ce médicament ? (produit réellement donné, sinon prescription)
create or replace function app.emergency_care_is_drug(p_care public.emergency_cares, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_care.status = 'DONE' and p_care.care_type in ('MEDICATION', 'INFUSION')
    and case when exists (select 1 from public.emergency_care_products l where l.emergency_care_id = p_care.id) then
               exists (select 1 from public.emergency_care_products l
                       join public.pharmacy_administrations pa on pa.id = l.pharmacy_administration_id
                       where l.emergency_care_id = p_care.id and app.care_drug_key(pa.product_id, null) = p_key)
               or (p_care.product_id is null and app.care_drug_key(null, p_care.label) = p_key)
             else app.care_drug_key(p_care.product_id, p_care.label) = p_key end
$$;
revoke all on function app.emergency_care_is_drug(public.emergency_cares, text) from public;

-- Toutes les heures où ce patient a reçu ce médicament : urgences, service, ou noté seulement dans la pharmacie.
create or replace function app.patient_drug_times(p_patient_id uuid, p_facility_id uuid, p_key text, p_exclude uuid[] default '{}')
returns setof timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select c.performed_at from public.emergency_visits v
  join public.emergency_cares c on c.visit_id = v.id
  where v.patient_id = p_patient_id and v.facility_id = p_facility_id and app.emergency_care_is_drug(c, p_key)
  union all
  select t from public.admissions a cross join lateral app.drug_given_times(a.id, p_key, p_exclude) t
  where a.patient_id = p_patient_id and a.facility_id = p_facility_id
    and a.admitted_at is not null and coalesce(a.discharged_at, now()) > now() - interval '4 days'
  union all
  select pa.administered_at from public.pharmacy_administrations pa
  where pa.patient_id = p_patient_id and pa.facility_id = p_facility_id and pa.status = 'RECORDED' and pa.id <> all (p_exclude)
    and app.care_drug_key(pa.product_id, null) = p_key and not app.given_in_emergency(pa.id)
$$;
revoke all on function app.patient_drug_times(uuid, uuid, text, uuid[]) from public;

create or replace function app.drug_given_times(p_admission_id uuid, p_key text, p_exclude uuid[] default array[]::uuid[])
returns setof timestamptz
language sql
stable
set search_path = ''
as $$
  select c.performed_at
  from public.care_orders o
  join public.care_performances c on c.care_order_id = o.id and c.status = 'RECORDED' and c.outcome = 'DONE'
  where o.admission_id = p_admission_id and o.care_type in ('MEDICATION', 'INFUSION')
    and case when exists (select 1 from public.care_performance_products l where l.care_performance_id = c.id) then
               exists (select 1 from public.care_performance_products l
                       join public.pharmacy_administrations pa on pa.id = l.pharmacy_administration_id
                       where l.care_performance_id = c.id and app.care_drug_key(pa.product_id, null) = p_key)
               -- Prescription sans produit précis : elle compte aussi sous son propre libellé.
               or (o.product_id is null and app.care_drug_key(null, o.label) = p_key)
             else app.care_drug_key(o.product_id, o.label) = p_key end
  union all
  select pa.administered_at
  from public.admissions a
  join public.pharmacy_administrations pa on pa.patient_id = a.patient_id and pa.facility_id = a.facility_id
  where a.id = p_admission_id and pa.status = 'RECORDED' and pa.administered_at >= a.admitted_at - interval '24 hours'
    and pa.administered_at <= coalesce(a.discharged_at, 'infinity') and pa.id <> all (p_exclude)
    and app.care_drug_key(pa.product_id, null) = p_key
    and not exists (select 1 from public.care_performance_products l
                    join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                    where l.pharmacy_administration_id = pa.id)
    and not app.given_in_emergency(pa.id)
  union all
  -- Donné aux urgences dans les 24 heures avant l'installation.
  select c.performed_at
  from public.admissions a
  join public.emergency_visits v on v.patient_id = a.patient_id and v.facility_id = a.facility_id
  join public.emergency_cares c on c.visit_id = v.id
  where a.id = p_admission_id and c.performed_at >= a.admitted_at - interval '24 hours'
    and c.performed_at <= coalesce(a.discharged_at, 'infinity') and app.emergency_care_is_drug(c, p_key)
$$;

create or replace function app.check_care_administration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'ENTERED_IN_ERROR' and old.status <> 'ENTERED_IN_ERROR'
     and exists (select 1 from public.care_performance_products l
                 join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                 where l.pharmacy_administration_id = new.id) then
    raise exception 'Ce produit a été donné dans le plan de soins : signalez l''erreur depuis ce soin.'
      using errcode = '22023';
  end if;
  if new.status = 'ENTERED_IN_ERROR' and old.status <> 'ENTERED_IN_ERROR' and app.given_in_emergency(new.id) then
    raise exception 'Ce produit a été donné pour un soin des urgences : signalez l''erreur depuis ce soin.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function public.unlinked_administrations(p_admission_id uuid)
returns table (administration_id uuid, product_id uuid, product_name varchar, batch_number varchar, quantity integer,
               administered_at timestamptz, administered_by_name varchar, note varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_adm public.admissions;
begin
  select a.* into v_adm from public.admissions a
  where a.id = p_admission_id and a.organization_id = app.current_organization_id();
  if not found or v_adm.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view_record', v_adm.facility_id)
     or not app.has_permission('patient.view', v_adm.facility_id) then
    raise exception 'Cette hospitalisation est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select pa.id, p.id, p.name, b.batch_number, pa.quantity, pa.administered_at, pr.display_name, pa.note
  from public.pharmacy_administrations pa
  join public.pharmacy_products p on p.id = pa.product_id
  join public.pharmacy_batches b on b.id = pa.batch_id
  join public.profiles pr on pr.id = pa.administered_by
  where pa.patient_id = v_adm.patient_id and pa.facility_id = v_adm.facility_id and pa.status = 'RECORDED'
    and pa.administered_at >= v_adm.admitted_at and (v_adm.discharged_at is null or pa.administered_at <= v_adm.discharged_at)
    and not exists (select 1 from public.care_performance_products l
                    join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                    where l.pharmacy_administration_id = pa.id)
    and not app.given_in_emergency(pa.id)
  order by pa.administered_at desc
  limit 1000;
end;
$$;

-- Un produit déjà rattaché à un soin des urgences ne se rattache pas aussi au plan de soins du service.
create or replace function app.check_care_product()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.given_in_emergency(new.pharmacy_administration_id) then
    raise exception 'Ce produit a déjà été noté pour un soin des urgences.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_care_product() from public;
create trigger check_product before insert on public.care_performance_products
  for each row execute function app.check_care_product();

-- =============================================================================
-- Soins
-- =============================================================================

-- Passage verrouillé pour écrire un soin. p_late : délai accepté après le départ (vide : patient encore présent).
create or replace function app.emergency_care_visit(p_visit_id uuid, p_permission text, p_denied text, p_late interval)
returns public.emergency_visits
language plpgsql
set search_path = ''
as $$
declare
  v_row public.emergency_visits;
begin
  select v.* into v_row from public.emergency_visits v
  where v.id = p_visit_id and v.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('emergency.view_record', v_row.facility_id) then
    raise exception 'Ce passage aux urgences est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission(p_permission, v_row.facility_id) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  perform 1 from public.patients p where p.id = v_row.patient_id for no key update;
  -- Relu après le verrou : une nouvelle consultation a pu changer la venue.
  select v.* into v_row from public.emergency_visits v where v.id = p_visit_id;
  perform 1 from public.encounters e where e.id = v_row.encounter_id for update;
  select v.* into v_row from public.emergency_visits v where v.id = p_visit_id for update;
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette arrivée a été annulée.' using errcode = '22023';
  end if;
  if v_row.status = 'CLOSED' and not coalesce(v_row.departed_at > now() - p_late, false) then
    raise exception 'Ce patient a quitté les urgences.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.emergency_care_visit(uuid, text, text, interval) from public;

-- Contrôles communs d'une prescription et d'un ordre oral.
create or replace function app.check_emergency_order(p_organization_id uuid, p_care_type text, p_label text, p_dose text, p_product_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_care_type is null or p_care_type not in ('MEDICATION', 'INFUSION', 'DRESSING', 'MONITORING', 'HYGIENE', 'OTHER') then
    raise exception 'Choisissez le type de soin.' using errcode = '22023';
  end if;
  if app.optional_text(p_label, 200, 'Soin') is null then
    raise exception 'Indiquez le soin.' using errcode = '22023';
  end if;
  if p_care_type in ('MEDICATION', 'INFUSION') then
    if app.optional_text(p_dose, 100, 'Dose') is null then
      raise exception 'Indiquez la dose.' using errcode = '22023';
    end if;
  elsif p_product_id is not null then
    raise exception 'Un produit ne se choisit que pour un médicament ou une perfusion.' using errcode = '22023';
  end if;
  if p_product_id is not null and not exists (
       select 1 from public.pharmacy_products p
       where p.id = p_product_id and p.organization_id = p_organization_id and p.category = 'MEDICATION' and p.status = 'ACTIVE') then
    raise exception 'Choisissez un médicament actif de la pharmacie.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.check_emergency_order(uuid, text, text, text, uuid) from public;

create or replace function public.order_emergency_care(
  p_visit_id uuid, p_care_type text, p_label text, p_product_id uuid default null, p_dose text default null,
  p_route text default null, p_instructions text default null, p_request_id uuid default null, p_confirm_duplicate boolean default false)
returns public.emergency_cares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit public.emergency_visits;
  v_hash  text := md5(jsonb_build_array(auth.uid(), p_visit_id, p_care_type, p_label, p_product_id, p_dose, p_route, p_instructions)::text);
  v_key   text;
  v_row   public.emergency_cares;
begin
  v_visit := app.emergency_care_visit(p_visit_id, 'emergency.treat', 'Seul un médecin prescrit un soin.', interval '24 hours');
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('emergency_order:' || p_request_id::text, 0));
    select c.* into v_row from public.emergency_cares c
    where c.organization_id = v_visit.organization_id and c.client_request_id = p_request_id;
    if found then
      perform app.check_care_replay(v_row.request_hash, v_hash, v_row.status);
      return v_row;
    end if;
  end if;
  if v_visit.status = 'CLOSED' then
    raise exception 'Ce patient a quitté les urgences.' using errcode = '22023';
  end if;
  if v_visit.status = 'WAITING' then
    raise exception 'Prenez d''abord ce patient en charge.' using errcode = '22023';
  end if;
  perform app.check_emergency_order(v_visit.organization_id, p_care_type, p_label, p_dose, p_product_id);
  if p_care_type not in ('HYGIENE', 'OTHER')
     and exists (select 1 from public.patients p where p.id = v_visit.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est décédé : seuls la toilette et les autres soins du corps se prescrivent.' using errcode = '22023';
  end if;
  -- Même médicament déjà prescrit et pas encore donné, ou donné il y a moins d'une heure.
  v_key := app.care_drug_key(p_product_id, p_label);
  if p_care_type in ('MEDICATION', 'INFUSION') and not coalesce(p_confirm_duplicate, false) and exists (
       select 1 from public.emergency_cares c
       where c.visit_id = v_visit.id and c.care_type in ('MEDICATION', 'INFUSION')
         and app.care_drug_key(c.product_id, c.label) = v_key and c.status = 'ORDERED'
       union all
       select 1 from app.patient_drug_times(v_visit.patient_id, v_visit.facility_id, v_key) d (at) where d.at > now() - interval '1 hour') then
    raise exception 'Ce médicament est déjà prescrit, ou vient d''être donné. Confirmez si c''est voulu.'
      using errcode = '22023', hint = 'CONFIRM_DUPLICATE';
  end if;
  insert into public.emergency_cares (organization_id, facility_id, visit_id, care_type, label, product_id, dose, route,
                                      instructions, ordered_by, client_request_id, request_hash)
  values (v_visit.organization_id, v_visit.facility_id, v_visit.id, p_care_type, btrim(p_label), p_product_id,
          app.optional_text(p_dose, 100, 'Dose'), app.optional_text(p_route, 50, 'Voie'),
          app.optional_text(p_instructions, 1000, 'Consignes'), auth.uid(), p_request_id, v_hash)
  returning * into v_row;
  perform app.emit_event('emergency_care.ordered', 'emergency_care', v_row.id, v_row.facility_id,
                         jsonb_build_object('visit_id', v_visit.id));
  return v_row;
end;
$$;
comment on function public.order_emergency_care is 'Prescrit un soin à faire une fois aux urgences (emergency.treat).';

-- Enregistre qu'un soin est fait : heure, dose, valeur, produits de la pharmacie, écarts expliqués.
create or replace function app.perform_emergency_care(
  p_visit public.emergency_visits, p_care public.emergency_cares, p_performed_at timestamptz, p_dose_given text, p_result text,
  p_product_source text, p_products jsonb, p_note text, p_override_reason text, p_request_id uuid, p_hash text, p_verbal boolean)
returns public.emergency_cares
language plpgsql
set search_path = ''
as $$
declare
  v_row      public.emergency_cares;
  v_drug     boolean := p_care.care_type in ('MEDICATION', 'INFUSION');
  v_dose     text := app.optional_text(p_dose_given, 100, 'Dose donnée');
  v_result   text := app.optional_text(p_result, 300, 'Résultat');
  v_override text := app.optional_text(p_override_reason, 500, 'Explication');
  v_source   text := p_product_source;
  v_products jsonb := coalesce(nullif(p_products, 'null'::jsonb), '[]'::jsonb);
  v_issues   text[] := array[]::text[];
  v_linked   uuid[];
  v_admins   uuid[] := array[]::uuid[];
  v_admin    public.pharmacy_administrations;
  v_line     jsonb;
  v_at       timestamptz;
  v_last     timestamptz;
  v_key      text := app.care_drug_key(p_care.product_id, p_care.label);
  v_exact    boolean := false;
  v_same     boolean := false;
begin
  if jsonb_typeof(v_products) <> 'array' or jsonb_array_length(v_products) > 10 then
    raise exception 'Produits utilisés : 10 au plus.' using errcode = '22023';
  end if;
  -- Administration déjà notée dans la pharmacie : c'est son heure qui compte.
  select coalesce(array_agg(distinct x.id), array[]::uuid[]) into v_linked
  from (select app.json_uuid(l.value, 'administration_id', 'Administration') as id from jsonb_array_elements(v_products) l) x
  where x.id is not null;
  select min(a.administered_at), max(a.administered_at) into v_at, v_last from public.pharmacy_administrations a
  where a.id = any (v_linked) and a.patient_id = p_visit.patient_id and a.facility_id = p_visit.facility_id;
  if v_last - v_at > interval '30 minutes' then
    raise exception 'Ces administrations sont deux doses différentes : notez-les séparément.' using errcode = '22023';
  end if;
  if v_at is null and p_performed_at is null and p_visit.status = 'CLOSED' then
    raise exception 'Indiquez l''heure à laquelle le soin a été fait.' using errcode = '22023';
  end if;
  v_at := app.stay_time(coalesce(v_at, p_performed_at), interval '3 days', 'Heure du soin');
  if date_trunc('minute', v_at) < date_trunc('minute', p_visit.arrived_at) or date_trunc('minute', v_at) > p_visit.departed_at then
    raise exception 'Heure du soin : entre l''arrivée et le départ du patient.' using errcode = '22023';
  end if;
  -- Après l'heure du décès : à expliquer (soin réellement fait pendant la réanimation), sauf les soins du corps.
  if p_care.care_type not in ('HYGIENE', 'OTHER') then
    if v_at > p_visit.died_at then
      v_issues := v_issues || 'cette heure est après l''heure du décès déclarée'::text;
    elsif p_visit.died_at is null
       and exists (select 1 from public.patients p where p.id = p_visit.patient_id and p.status = 'DECEASED') then
      v_issues := v_issues || 'le patient est enregistré comme décédé'::text;
    end if;
  end if;
  if v_drug and v_dose is null then
    raise exception 'Indiquez la dose donnée.' using errcode = '22023';
  end if;
  if p_care.care_type = 'MONITORING' and v_result is null then
    raise exception 'Indiquez le résultat relevé.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_products) > 0 then
    v_source := 'PHARMACY';
  elsif v_source = 'PHARMACY' then
    raise exception 'Choisissez le produit remis par la pharmacie.' using errcode = '22023';
  elsif v_source is not null and v_source not in ('WARD_STOCK', 'OPENED_CONTAINER', 'PATIENT', 'OUTSIDE') then
    raise exception 'Provenance inconnue.' using errcode = '22023';
  elsif v_drug and v_source is null then
    raise exception 'Choisissez le produit remis par la pharmacie, ou indiquez la provenance du médicament.' using errcode = '22023';
  end if;
  if v_drug and app.dose_key(v_dose) is distinct from app.dose_key(p_care.dose) then
    v_issues := v_issues || format('la dose donnée (%s) n''est pas la dose prescrite (%s)', v_dose, p_care.dose);
  end if;
  if v_drug and exists (select 1 from app.patient_drug_times(p_visit.patient_id, p_visit.facility_id, v_key, v_linked) d (at)
                        where d.at > v_at - interval '1 hour' and d.at < v_at + interval '1 hour') then
    v_issues := v_issues || 'ce médicament a déjà été donné moins d''une heure avant ou après'::text;
  end if;
  if v_drug and p_verbal and exists (
       select 1 from public.emergency_cares c
       where c.visit_id = p_visit.id and c.id <> p_care.id and c.status = 'ORDERED' and c.care_type in ('MEDICATION', 'INFUSION')
         and app.care_drug_key(c.product_id, c.label) = v_key) then
    v_issues := v_issues || 'ce médicament est déjà prescrit et attend d''être noté : si c''est la même dose, notez plutôt la prescription'::text;
  end if;
  for v_line in select l.value from jsonb_array_elements(v_products) l
                order by l.value ->> 'administration_id', l.value ->> 'item_id', l.value ->> 'batch_id' loop
    if app.json_uuid(v_line, 'administration_id', 'Administration') is not null then
      select a.* into v_admin from public.pharmacy_administrations a
      where a.id = app.json_uuid(v_line, 'administration_id', 'Administration')
        and a.patient_id = p_visit.patient_id and a.facility_id = p_visit.facility_id
      for update;
      if not found or v_admin.id = any (v_admins) or v_admin.status <> 'RECORDED' or v_admin.administered_at < p_visit.arrived_at
         or exists (select 1 from public.emergency_care_products l
                    join public.emergency_cares c on c.id = l.emergency_care_id and c.status = 'DONE'
                    where l.pharmacy_administration_id = v_admin.id)
         or exists (select 1 from public.care_performance_products l
                    join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                    where l.pharmacy_administration_id = v_admin.id) then
        raise exception 'Cette administration n''est pas disponible pour ce soin. Rechargez la page.' using errcode = '22023';
      end if;
    else
      if not exists (select 1 from public.pharmacy_request_items i
                     join public.pharmacy_requests r on r.id = i.request_id and r.facility_id = p_visit.facility_id
                     where i.id = app.json_uuid(v_line, 'item_id', 'Produit') and i.organization_id = p_visit.organization_id) then
        raise exception 'Ce produit n''a pas été remis dans cet établissement.' using errcode = '22023';
      end if;
      if coalesce(v_line ->> 'quantity', '') !~ '^[0-9]{1,6}$' then
        raise exception 'Quantité administrée : au moins 1.' using errcode = '22023';
      end if;
      v_admin := public.record_pharmacy_administration(
        p_request_item_id => app.json_uuid(v_line, 'item_id', 'Produit'), p_quantity => (v_line ->> 'quantity')::integer,
        p_patient_id => p_visit.patient_id, p_administered_at => v_at,
        p_batch_id => app.json_uuid(v_line, 'batch_id', 'Lot'));
    end if;
    v_admins := v_admins || v_admin.id;
    v_exact := v_exact or v_admin.product_id = p_care.product_id;
    v_same := v_same or app.care_drug_key(v_admin.product_id, null) = v_key;
  end loop;
  if v_drug and jsonb_array_length(v_products) > 0 and not coalesce(v_exact, false) then
    v_issues := v_issues || case
      when p_care.product_id is null then 'le médecin n''a pas choisi de produit précis, vérifiez que c''est le bon'
      when v_same then 'le produit est différent du produit prescrit (même principe actif)'
      else 'ce produit n''est pas celui qui est prescrit' end::text;
  end if;
  -- Autre produit que celui de la prescription : a-t-il déjà été donné ?
  if v_drug and exists (
       select 1 from public.pharmacy_administrations pa
       cross join lateral app.patient_drug_times(p_visit.patient_id, p_visit.facility_id, app.care_drug_key(pa.product_id, null),
                                                 v_linked || v_admins) d (at)
       where pa.id = any (v_admins) and app.care_drug_key(pa.product_id, null) <> v_key
         and d.at > v_at - interval '1 hour' and d.at < v_at + interval '1 hour') then
    v_issues := v_issues || 'le produit utilisé a déjà été donné moins d''une heure avant ou après'::text;
  end if;
  if cardinality(v_issues) > 0 and v_override is null then
    raise exception 'Attention : %. Si le soin a bien été donné, expliquez pourquoi et prévenez le médecin.',
      array_to_string(v_issues, ' ; ') using errcode = '22023', hint = 'OVERRIDE_REASON';
  end if;

  update public.emergency_cares
  set status = 'DONE', performed_at = v_at, performed_by = auth.uid(), recorded_at = now(), dose_given = v_dose, result = v_result,
      product_source = v_source, note = app.optional_text(p_note, 1000, 'Remarque'),
      override_reason = case when cardinality(v_issues) > 0 then v_override end, record_request_id = p_request_id, record_hash = p_hash
  where id = p_care.id
  returning * into v_row;
  insert into public.emergency_care_products (organization_id, facility_id, emergency_care_id, pharmacy_administration_id, was_linked)
  select v_row.organization_id, v_row.facility_id, v_row.id, x, x = any (v_linked) from unnest(v_admins) x;
  perform app.emit_event('emergency_care.performed', 'emergency_care', v_row.id, v_row.facility_id,
                         jsonb_build_object('visit_id', v_row.visit_id));
  return v_row;
end;
$$;
revoke all on function app.perform_emergency_care(public.emergency_visits, public.emergency_cares, timestamptz, text, text, text, jsonb,
                                                  text, text, uuid, text, boolean) from public;

-- p_products : [{"item_id", "batch_id"?, "quantity"} | {"administration_id"}], comme en hospitalisation.
create or replace function public.record_emergency_care(
  p_care_id uuid, p_outcome text, p_performed_at timestamptz default null, p_not_done_reason text default null,
  p_dose_given text default null, p_result text default null, p_product_source text default null, p_products jsonb default '[]',
  p_note text default null, p_override_reason text default null, p_request_id uuid default null)
returns public.emergency_cares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit public.emergency_visits;
  v_row   public.emergency_cares;
  v_hash  text := md5(jsonb_build_array(auth.uid(), p_care_id, p_outcome, p_performed_at, p_not_done_reason, p_dose_given, p_result,
                                        p_product_source, p_products, p_note, p_override_reason)::text);
begin
  select c.* into v_row from public.emergency_cares c
  where c.id = p_care_id and c.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  v_visit := app.emergency_care_visit(v_row.visit_id, 'emergency.care', 'Vous n''avez pas le droit de noter un soin.', interval '24 hours');
  select c.* into v_row from public.emergency_cares c where c.id = p_care_id for update;
  if p_request_id is not null and v_row.record_request_id = p_request_id then
    perform app.check_care_replay(v_row.record_hash, v_hash, v_row.status);
    return v_row;
  end if;
  if v_row.status <> 'ORDERED' then
    raise exception 'Ce soin a déjà été noté, ou sa prescription est annulée. Rechargez la page.' using errcode = '40001';
  end if;
  if p_outcome = 'DONE' then
    return app.perform_emergency_care(v_visit, v_row, p_performed_at, p_dose_given, p_result, p_product_source, p_products, p_note,
                                      p_override_reason, p_request_id, v_hash, false);
  elsif p_outcome is distinct from 'NOT_DONE' then
    raise exception 'Indiquez si le soin est fait ou non fait.' using errcode = '22023';
  end if;
  if app.optional_text(p_not_done_reason, 500, 'Motif') is null then
    raise exception 'Indiquez pourquoi le soin n''est pas fait.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_products) = 'array' and jsonb_array_length(p_products) > 0 then
    raise exception 'Un soin non fait n''utilise pas de produit.' using errcode = '22023';
  end if;
  update public.emergency_cares
  set status = 'NOT_DONE', performed_at = now(), performed_by = auth.uid(), recorded_at = now(), not_done_reason = btrim(p_not_done_reason),
      note = app.optional_text(p_note, 1000, 'Remarque'), record_request_id = p_request_id, record_hash = v_hash
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('emergency_care.not_performed', 'emergency_care', v_row.id, v_row.facility_id,
                         jsonb_build_object('visit_id', v_row.visit_id));
  return v_row;
end;
$$;
comment on function public.record_emergency_care is
  'Note un soin prescrit aux urgences, fait ou non fait (emergency.care) ; un écart s''explique (hint OVERRIDE_REASON).';

-- record_verbal_emergency_care : soin fait sur ordre oral, même avant la prise en charge (urgence vitale).
create or replace function public.record_verbal_emergency_care(
  p_visit_id uuid, p_doctor_id uuid, p_care_type text, p_label text, p_product_id uuid default null, p_dose text default null,
  p_route text default null, p_performed_at timestamptz default null, p_result text default null, p_product_source text default null,
  p_products jsonb default '[]', p_note text default null, p_override_reason text default null, p_request_id uuid default null)
returns public.emergency_cares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit public.emergency_visits;
  v_row   public.emergency_cares;
  v_hash  text := md5(jsonb_build_array(auth.uid(), p_visit_id, p_doctor_id, p_care_type, p_label, p_product_id, p_dose, p_route,
                                        p_performed_at, p_result, p_product_source, p_products, p_note, p_override_reason)::text);
begin
  v_visit := app.emergency_care_visit(p_visit_id, 'emergency.care', 'Vous n''avez pas le droit de noter un soin.', interval '24 hours');
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('emergency_order:' || p_request_id::text, 0));
    select c.* into v_row from public.emergency_cares c
    where c.organization_id = v_visit.organization_id and c.client_request_id = p_request_id;
    if found then
      perform app.check_care_replay(v_row.request_hash, v_hash, v_row.status);
      return v_row;
    end if;
  end if;
  if p_doctor_id is null or not app.user_has_permission(p_doctor_id, 'emergency.treat', v_visit.facility_id) then
    raise exception 'Choisissez le médecin qui a donné l''ordre.' using errcode = '22023';
  end if;
  if p_doctor_id = auth.uid() then
    raise exception 'Vous êtes médecin : prescrivez le soin, puis notez-le.' using errcode = '22023';
  end if;
  perform app.check_emergency_order(v_visit.organization_id, p_care_type, p_label, p_dose, p_product_id);
  insert into public.emergency_cares (organization_id, facility_id, visit_id, care_type, label, product_id, dose, route, ordered_by,
                                      client_request_id, request_hash)
  values (v_visit.organization_id, v_visit.facility_id, v_visit.id, p_care_type, btrim(p_label), p_product_id,
          app.optional_text(p_dose, 100, 'Dose'), app.optional_text(p_route, 50, 'Voie'), p_doctor_id, p_request_id, v_hash)
  returning * into v_row;
  v_row := app.perform_emergency_care(v_visit, v_row, p_performed_at, p_dose, p_result, p_product_source, p_products, p_note,
                                      p_override_reason, null, null, true);
  update public.emergency_cares set verbal_status = 'PENDING' where id = v_row.id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.record_verbal_emergency_care is
  'Note un soin fait sur l''ordre oral d''un médecin nommé (emergency.care) ; le médecin confirme ensuite.';

create or replace function public.answer_verbal_emergency_care(
  p_care_id uuid, p_expected_updated_at timestamptz, p_confirmed boolean, p_note text default null)
returns public.emergency_cares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.emergency_cares;
  v_note text := app.optional_text(p_note, 500, 'Remarque');
begin
  -- Le médecin répond même longtemps après le départ.
  select c.* into v_row from public.emergency_cares c
  where c.id = p_care_id and c.organization_id = app.current_organization_id() for update;
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('emergency.view_record', v_row.facility_id) then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.ordered_by <> auth.uid() then
    raise exception 'Seul le médecin nommé répond à cet ordre oral.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce soin a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_row.verbal_status is distinct from 'PENDING' or v_row.status = 'ENTERED_IN_ERROR' then
    raise exception 'Cet ordre oral n''attend plus de réponse.' using errcode = '22023';
  end if;
  if p_confirmed is null then
    raise exception 'Confirmez l''ordre, ou contestez-le.' using errcode = '22023';
  end if;
  if not p_confirmed and v_note is null then
    raise exception 'Expliquez pourquoi vous contestez cet ordre.' using errcode = '22023';
  end if;
  update public.emergency_cares
  set verbal_status = case when p_confirmed then 'CONFIRMED' else 'DISPUTED' end, verbal_answered_at = now(), verbal_note = v_note
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('emergency_care.verbal_answered', 'emergency_care', v_row.id, v_row.facility_id,
                         jsonb_build_object('visit_id', v_row.visit_id));
  return v_row;
end;
$$;
comment on function public.answer_verbal_emergency_care is 'Le médecin nommé confirme ou conteste un ordre oral.';

create or replace function public.cancel_emergency_care(p_care_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns public.emergency_cares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.emergency_cares;
begin
  select c.* into v_row from public.emergency_cares c where c.id = p_care_id and c.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  perform app.emergency_care_visit(v_row.visit_id, 'emergency.treat', 'Seul un médecin annule une prescription.', interval '100 years');
  select c.* into v_row from public.emergency_cares c where c.id = p_care_id for update;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce soin a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_row.status <> 'ORDERED' then
    raise exception 'Ce soin est déjà noté, ou déjà annulé.' using errcode = '22023';
  end if;
  update public.emergency_cares set status = 'CANCELLED', closed_reason = app.hospitalization_reason(p_reason), closed_at = now()
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('emergency_care.cancelled', 'emergency_care', v_row.id, v_row.facility_id,
                         jsonb_build_object('visit_id', v_row.visit_id));
  return v_row;
end;
$$;
comment on function public.cancel_emergency_care is 'Annule la prescription d''un soin pas encore noté (emergency.treat).';

-- L'auteur signale un soin noté par erreur. Les produits déduits par ce soin sont rendus au stock ; un soin prescrit
-- se représente aussitôt à faire.
create or replace function public.mark_emergency_care_error(p_care_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns public.emergency_cares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.emergency_cares;
  v_visit  public.emergency_visits;
  v_admin  record;
  v_reason text;
begin
  select c.* into v_row from public.emergency_cares c where c.id = p_care_id and c.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('emergency.view_record', v_row.facility_id) then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  select v.* into v_visit from public.emergency_visits v where v.id = v_row.visit_id;
  perform 1 from public.patients p where p.id = v_visit.patient_id for no key update;
  select v.* into v_visit from public.emergency_visits v where v.id = v_row.visit_id for update;
  select c.* into v_row from public.emergency_cares c where c.id = p_care_id for update;
  if v_row.performed_by is distinct from auth.uid() then
    raise exception 'Seul l''auteur d''une saisie signale qu''elle est erronée.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce soin a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_row.status not in ('DONE', 'NOT_DONE') then
    raise exception 'Cette saisie est déjà signalée comme erronée.' using errcode = '22023';
  end if;
  v_reason := app.hospitalization_reason(p_reason, 300);
  update public.emergency_cares set status = 'ENTERED_IN_ERROR', closed_reason = v_reason, closed_at = now()
  where id = v_row.id
  returning * into v_row;
  for v_admin in
    select a.id, a.updated_at from public.emergency_care_products l
    join public.pharmacy_administrations a on a.id = l.pharmacy_administration_id and a.status = 'RECORDED'
    where l.emergency_care_id = v_row.id and not l.was_linked
    order by a.request_item_id, a.id
  loop
    perform public.mark_pharmacy_administration_error(v_admin.id, v_reason, v_admin.updated_at);
  end loop;
  if v_row.verbal_status is null
     and (v_visit.status in ('IN_CARE', 'ORIENTED') or (v_visit.status = 'CLOSED' and v_visit.departed_at > now() - interval '24 hours')) then
    insert into public.emergency_cares (organization_id, facility_id, visit_id, care_type, label, product_id, dose, route,
                                        instructions, ordered_by, ordered_at, replaces_id)
    values (v_row.organization_id, v_row.facility_id, v_row.visit_id, v_row.care_type, v_row.label, v_row.product_id, v_row.dose,
            v_row.route, v_row.instructions, v_row.ordered_by, v_row.ordered_at, v_row.id);
  end if;
  perform app.emit_event('emergency_care.entered_in_error', 'emergency_care', v_row.id, v_row.facility_id,
                         jsonb_build_object('visit_id', v_row.visit_id));
  return v_row;
end;
$$;
comment on function public.mark_emergency_care_error is 'L''auteur signale un soin des urgences noté par erreur.';

-- Une arrivée annulée ne porte ni soin fait, ni facture.
create or replace function app.check_emergency_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(new.previous_encounter_ids) > 0 then
    raise exception 'Une consultation de ce passage est signée : il ne s''annule plus.' using errcode = '22023';
  end if;
  if exists (select 1 from public.emergency_cares c where c.visit_id = new.id and c.status = 'DONE') then
    raise exception 'Des soins ont été notés : ce passage ne s''annule plus, notez le départ du patient.' using errcode = '22023';
  end if;
  if exists (select 1 from public.invoices i where i.emergency_visit_id = new.id and i.status <> 'CANCELLED') then
    raise exception 'Ce passage a déjà une facture : notez plutôt le départ du patient.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_emergency_cancel() from public;
create trigger check_cancel before update of status on public.emergency_visits
  for each row when (new.status = 'CANCELLED' and old.status <> 'CANCELLED')
  execute function app.check_emergency_cancel();

-- =============================================================================
-- Nouvelle consultation pendant le même passage
-- =============================================================================

-- La venue d'un passage en cours ne se termine pas ailleurs (redéfinie : sauf nouvelle consultation).
create or replace function app.guard_emergency_encounter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'OPEN' and new.status <> 'OPEN'
     and current_setting('sigap.emergency_followup', true) is distinct from new.id::text and exists (
       select 1 from public.emergency_visits v
       where v.encounter_id = new.id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')) then
    raise exception 'Ce patient est aux urgences : terminez ou annulez son passage depuis « Urgences ».'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function app.guard_emergency()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by', 'identity_pending'];
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Les données des urgences ne s''effacent pas.' using errcode = '22023';
  end if;
  if tg_table_name = 'emergency_triages' then
    raise exception 'Un tri enregistré ne se modifie pas : faites un nouveau tri.' using errcode = '22023';
  end if;
  if new.patient_id <> old.patient_id or new.facility_id <> old.facility_id
     or (new.encounter_id <> old.encounter_id
         and current_setting('sigap.emergency_followup', true) is distinct from old.encounter_id::text) then
    raise exception 'Un passage aux urgences ne change ni de patient, ni de venue.' using errcode = '22023';
  end if;
  if old.status in ('CLOSED', 'CANCELLED') then
    if old.status = 'CLOSED' and old.outcome = 'HOSPITALIZED' and new.status = 'ORIENTED' then
      v_free := v_free || array['status', 'departed_at', 'departed_by'];
    elsif old.status = 'CLOSED' and old.outcome = 'HOSPITALIZED' and old.care_started_at is null and new.status = 'WAITING' then
      v_free := v_free || array['status', 'departed_at', 'departed_by', 'outcome', 'outcome_at', 'outcome_by', 'admission_id'];
    end if;
    if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
      raise exception 'Ce passage aux urgences est terminé ou annulé.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

-- restart_emergency_consultation : la consultation est signée mais le patient est toujours pris en charge (décision
-- annulée, garde suivante) : une nouvelle s'ouvre, avec sa propre ordonnance. L'ancienne reste dans le dossier.
create or replace function public.restart_emergency_consultation(p_visit_id uuid, p_expected_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.emergency_visits;
  v_old       public.encounters;
  v_new       public.encounters;
  v_day       date;
  v_daily     integer;
  v_consult   uuid;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.treat'], 'Seul un médecin ouvre une consultation.', p_expected_updated_at);
  if v_row.status <> 'IN_CARE' then
    raise exception 'Ce patient n''est pas pris en charge, ou la suite est déjà décidée.' using errcode = '22023';
  end if;
  if not app.has_permission('consultation.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de rédiger une consultation.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.consultations c where c.encounter_id = v_row.encounter_id and c.status = 'SIGNED') then
    raise exception 'La consultation en cours n''est pas signée : continuez-la.' using errcode = '22023';
  end if;
  select e.* into v_old from public.encounters e where e.id = v_row.encounter_id;
  perform set_config('sigap.emergency_followup', v_old.id::text, true);
  update public.encounters set status = 'COMPLETED', closed_at = now() where id = v_old.id;
  v_day := app.org_today(v_row.organization_id);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('encounter_daily:' || v_row.facility_id::text || ':' || v_day::text, 0));
  select coalesce(max(e.daily_number), 0) + 1 into v_daily from public.encounters e
  where e.facility_id = v_row.facility_id and e.arrival_date = v_day;
  insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number, reason, priority, arrived_at)
  values (v_row.organization_id, v_row.facility_id, v_row.patient_id, v_day, v_daily, 'Urgences', 'URGENT', now())
  returning * into v_new;
  update public.emergency_visits
  set encounter_id = v_new.id, previous_encounter_ids = previous_encounter_ids || v_old.id
  where id = v_row.id
  returning * into v_row;
  perform set_config('sigap.emergency_followup', '', true);
  insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, doctor_id, reason)
  values (v_row.organization_id, v_row.facility_id, v_row.patient_id, v_new.id, auth.uid(), v_row.reason)
  returning id into v_consult;
  perform app.emit_event('encounter.completed', 'encounter', v_old.id, v_row.facility_id);
  perform app.emit_event('encounter.opened', 'encounter', v_new.id, v_row.facility_id, jsonb_build_object('priority', 'URGENT'));
  perform app.emit_event('consultation.started', 'consultation', v_consult, v_row.facility_id, jsonb_build_object('encounter_id', v_new.id));
  perform app.emit_event('emergency.updated', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.emergency_visit_result(v_row) || jsonb_build_object('consultation_id', v_consult);
end;
$$;
comment on function public.restart_emergency_consultation is
  'Ouvre une nouvelle consultation pendant le même passage, la précédente étant signée (emergency.treat).';

-- Constantes et demande d'hospitalisation d'une venue précédente du même passage : toujours prises en compte.
create or replace function app.emergency_triage_suggestion(
  p_visit public.emergency_visits, p_sign_ids uuid[], p_consciousness text, p_pain_score integer, p_vitals public.vital_signs)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_vitals public.vital_signs;
  v_days   integer;
  v_pregnant boolean := exists (select 1 from public.pregnancies g where g.patient_id = p_visit.patient_id and g.status = 'ONGOING')
    or exists (select 1 from public.emergency_triage_signs s where s.id = any (p_sign_ids) and s.category = 'PREGNANCY');
begin
  if p_consciousness is not null and p_consciousness not in ('ALERT', 'VOICE', 'PAIN', 'UNRESPONSIVE') then
    raise exception 'État de conscience inconnu.' using errcode = '22023';
  end if;
  if p_pain_score is not null and p_pain_score not between 0 and 10 then
    raise exception 'La douleur se note de 0 à 10.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_sign_ids) x (id)
             where not exists (select 1 from public.emergency_triage_signs s
                               where s.id = x.id and s.organization_id = p_visit.organization_id and s.is_active)) then
    raise exception 'Un signe de gravité n''existe plus. Rechargez la page.' using errcode = '22023';
  end if;
  -- Champ par champ : une température seule n'efface pas l'oxygène bas relevé dix minutes plus tôt.
  with recent as (
    select s.* from public.vital_signs s
    where s.encounter_id = any (p_visit.previous_encounter_ids || p_visit.encounter_id) and s.status = 'ACTIVE' and s.recorded_at > now() - interval '1 hour'
  )
  select coalesce(p_vitals.temperature, (select x.temperature from recent x where x.temperature is not null order by x.recorded_at desc limit 1)),
         coalesce(p_vitals.heart_rate, (select x.heart_rate from recent x where x.heart_rate is not null order by x.recorded_at desc limit 1)),
         coalesce(p_vitals.respiratory_rate, (select x.respiratory_rate from recent x where x.respiratory_rate is not null order by x.recorded_at desc limit 1)),
         coalesce(p_vitals.oxygen_saturation, (select x.oxygen_saturation from recent x where x.oxygen_saturation is not null order by x.recorded_at desc limit 1)),
         coalesce(p_vitals.systolic_bp, (select x.systolic_bp from recent x where x.systolic_bp is not null order by x.recorded_at desc limit 1)),
         coalesce(p_vitals.diastolic_bp, (select x.diastolic_bp from recent x where x.diastolic_bp is not null order by x.recorded_at desc limit 1))
  into v_vitals.temperature, v_vitals.heart_rate, v_vitals.respiratory_rate, v_vitals.oxygen_saturation, v_vitals.systolic_bp,
       v_vitals.diastolic_bp;
  select app.org_today(p_visit.organization_id) - p.birth_date into v_days from public.patients p where p.id = p_visit.patient_id;
  return (select jsonb_build_object('level', min(r.level),
                                    'reasons', coalesce(jsonb_agg(jsonb_build_object('label', r.label, 'level', r.level)
                                                                  order by r.level, r.label), '[]'::jsonb))
          from app.emergency_triage_reasons(p_visit.organization_id, v_days, coalesce(p_sign_ids, '{}'), p_consciousness,
                                            p_pain_score, v_vitals, v_pregnant) r);
end;
$$;

create or replace function public.revoke_emergency_outcome(p_visit_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.emergency_visits;
  v_admission public.admissions;
  v_reason    text;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.treat'], 'Seul un médecin annule sa décision.',
                                    p_expected_updated_at);
  v_reason := app.hospitalization_reason(p_reason);
  if v_row.status <> 'ORIENTED' then
    raise exception 'Aucune décision à annuler : la suite n''est pas décidée, ou le patient est parti.' using errcode = '22023';
  end if;
  if v_row.outcome = 'DECEASED' then
    raise exception 'Un décès déclaré ne s''annule pas ici.' using errcode = '22023';
  end if;
  if v_row.admission_id is not null then
    select a.* into v_admission from public.admissions a where a.id = v_row.admission_id for update;
  end if;
  update public.emergency_visits
  set status = 'IN_CARE', outcome = null, outcome_at = null, outcome_by = null, outcome_notes = null, destination = null,
      admission_id = null, revoke_reason = v_reason
  where id = v_row.id
  returning * into v_row;
  if v_admission.status = 'REQUESTED' and v_admission.encounter_id = any (v_row.previous_encounter_ids || v_row.encounter_id) then
    perform public.cancel_admission(v_admission.id, v_admission.updated_at, v_reason);
  end if;
  perform app.emit_event('emergency.outcome_revoked', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.emergency_visit_result(v_row);
end;
$$;

-- open_cares : soins prescrits pas encore notés ; l'écran le rappelle, le départ n'est jamais bloqué.
create or replace function app.emergency_visit_result(p_visit public.emergency_visits)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', p_visit.id, 'visit_number', p_visit.visit_number, 'status', p_visit.status,
                            'patient_id', p_visit.patient_id, 'encounter_id', p_visit.encounter_id,
                            'admission_id', p_visit.admission_id, 'updated_at', p_visit.updated_at,
                            'open_cares', (select count(*) from public.emergency_cares c
                                           where c.visit_id = p_visit.id and c.status = 'ORDERED'))
$$;

-- L'heure de départ confirmée ne précède pas un soin fait.
create or replace function app.check_emergency_departure()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.emergency_cares c
             where c.visit_id = new.id and c.status = 'DONE' and date_trunc('minute', c.performed_at) > new.departed_at) then
    raise exception 'Un soin a été fait après cette heure : corrigez l''heure de départ.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_emergency_departure() from public;
-- Seulement un départ confirmé à la main : l'installation dans un lit ou au bloc n'est jamais empêchée.
create trigger check_departure before update of status on public.emergency_visits
  for each row when (new.status = 'CLOSED' and old.status = 'ORIENTED' and new.outcome = old.outcome and new.outcome <> 'HOSPITALIZED')
  execute function app.check_emergency_departure();

-- =============================================================================
-- Facturation
-- =============================================================================

-- Soins faits, pas encore facturés. Un soin facturé puis signalé en erreur compte pour le plus ancien soin du même
-- type non facturé (erreur puis ressaisie : rien de plus à payer).
create or replace function app.unbilled_emergency_cares(p_visit_id uuid, p_until timestamptz default null)
returns table (care_id uuid, care_type varchar, performed_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with pending as (
    select c.id, c.care_type, c.performed_at, row_number() over (partition by c.care_type order by c.performed_at, c.id) as rank
    from public.emergency_cares c
    where c.visit_id = p_visit_id and c.status = 'DONE' and (p_until is null or c.recorded_at <= p_until)
      and not exists (select 1 from public.invoice_emergency_items x where x.emergency_care_id = c.id and not x.released)
  )
  select n.id, n.care_type, n.performed_at from pending n
  where n.rank > (select count(*) from public.invoice_emergency_items x
                  join public.emergency_cares c on c.id = x.emergency_care_id and c.status = 'ENTERED_IN_ERROR'
                  where x.visit_id = p_visit_id and not x.released and x.care_type = n.care_type)
$$;
revoke all on function app.unbilled_emergency_cares(uuid, timestamptz) from public;

-- Ce que porterait la prochaine facture : la consultation (médecin vu, pas encore payée) et 100 soins au plus par type.
create or replace function app.emergency_items(p_visit_id uuid, p_until timestamptz default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with cares as materialized (
    select c.care_id, c.care_type, row_number() over (partition by c.care_type order by c.performed_at, c.care_id) as rank
    from app.unbilled_emergency_cares(p_visit_id, p_until) c
  )
  select jsonb_build_object(
    'consultation', exists (
      select 1 from public.emergency_visits v
      where v.id = p_visit_id and v.status <> 'CANCELLED' and v.care_started_at <= coalesce(p_until, 'infinity')
        and not exists (select 1 from public.invoice_emergency_items x
                        where x.visit_id = v.id and x.emergency_care_id is null and not x.released)
        -- Venu de la salle d'attente, consultation déjà facturée à l'accueil.
        and not exists (select 1 from public.invoices i
                        join public.invoice_items it on it.invoice_id = i.id
                        join public.service_catalog s on s.id = it.service_id and s.category = 'CONSULTATION'
                        where i.encounter_id = any (v.previous_encounter_ids || v.encounter_id) and i.status <> 'CANCELLED')),
    'cares', (select coalesce(jsonb_agg(jsonb_build_object('id', c.care_id, 'care_type', c.care_type)), '[]'::jsonb)
              from cares c where c.rank <= 100),
    'remaining', (select count(*) from cares c where c.rank > 100))
$$;
revoke all on function app.emergency_items(uuid, timestamptz) from public;

-- Lignes correspondantes au prix du catalogue ; la caisse voit l'acte, pas le type de soin.
create or replace function app.emergency_lines(p_organization_id uuid, p_items jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when (p_items ->> 'consultation')::boolean then coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', 'CONSULTATION', 'quantity', 1, 'service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
             'insured_price', c.insured_price, 'tax_rate', c.tax_rate, 'service_active', coalesce(c.is_active, false)))
    from (select 1) one
    left join public.emergency_rates r on r.organization_id = p_organization_id
    left join public.service_catalog c on c.id = r.service_catalog_id), '[]'::jsonb) else '[]'::jsonb end
  || app.stay_lines(p_organization_id, jsonb_build_object('nights', '[]'::jsonb, 'cares', p_items -> 'cares'))
$$;
revoke all on function app.emergency_lines(uuid, jsonb) from public;

create or replace function app.emergency_billing_items(p_lines jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_line jsonb;
begin
  if jsonb_array_length(p_lines) = 0 then
    raise exception 'Rien à facturer pour ce passage.' using errcode = '22023';
  end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    if v_line ->> 'service_id' is null then
      raise exception '%', case v_line ->> 'kind'
        when 'CONSULTATION' then 'Aucun prix n''est réglé pour la consultation d''urgence : prévenez le directeur financier.'
        else 'Aucun prix n''est réglé pour un type de soin de ce passage : prévenez le directeur financier.' end using errcode = '22023';
    elsif not (v_line ->> 'service_active')::boolean then
      raise exception 'L''acte « % » n''est plus proposé au catalogue des prix : prévenez le directeur financier.',
        v_line ->> 'name' using errcode = '22023';
    end if;
  end loop;
  return (select jsonb_agg(jsonb_build_object('service_id', l.value ->> 'service_id', 'quantity', (l.value ->> 'quantity')::int)
                           order by l.ordinality)
          from jsonb_array_elements(p_lines) with ordinality l);
end;
$$;
revoke all on function app.emergency_billing_items(jsonb) from public;

create or replace function app.save_invoice_emergency(p_visit public.emergency_visits, p_invoice_id uuid, p_items jsonb)
returns void
language sql
set search_path = ''
as $$
  insert into public.invoice_emergency_items (organization_id, facility_id, invoice_id, visit_id)
  select p_visit.organization_id, p_visit.facility_id, p_invoice_id, p_visit.id where (p_items ->> 'consultation')::boolean;
  insert into public.invoice_emergency_items (organization_id, facility_id, invoice_id, visit_id, emergency_care_id, care_type)
  select p_visit.organization_id, p_visit.facility_id, p_invoice_id, p_visit.id, x.id, x.care_type
  from jsonb_to_recordset(p_items -> 'cares') x (id uuid, care_type text);
$$;
revoke all on function app.save_invoice_emergency(public.emergency_visits, uuid, jsonb) from public;

create or replace function app.check_night_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_admission uuid;
  v_emergency uuid;
  v_night     boolean := exists (select 1 from public.room_night_rates r where r.service_catalog_id = new.service_id);
begin
  select i.admission_id, i.emergency_visit_id into v_admission, v_emergency from public.invoices i where i.id = new.invoice_id;
  -- Facture d'un passage aux urgences : sa consultation et ses soins, rien d'autre.
  if v_emergency is not null then
    if not exists (select 1 from public.care_rates r where r.service_catalog_id = new.service_id)
       and not exists (select 1 from public.emergency_rates r where r.service_catalog_id = new.service_id) then
      raise exception 'La facture d''un passage aux urgences ne contient que la consultation et les soins.' using errcode = '22023';
    end if;
    return new;
  end if;
  -- La venue d'un passage pris en charge, ou arrivé directement aux urgences : sa consultation est celle des urgences.
  if v_admission is null and exists (
       select 1 from public.invoices i
       join public.emergency_visits v on v.patient_id = i.patient_id and v.status <> 'CANCELLED'
         and (v.care_started_at is not null or (v.status = 'WAITING' and not v.resumed_encounter))
         and i.encounter_id = any (v.previous_encounter_ids || v.encounter_id)
       join public.service_catalog c on c.id = new.service_id and c.category = 'CONSULTATION'
       where i.id = new.invoice_id) then
    raise exception 'Ce patient est suivi aux urgences : sa consultation se facture depuis « Urgences à encaisser ».' using errcode = '22023';
  end if;
  if v_admission is null and exists (
       select 1 from public.invoices i
       join public.emergency_visits v on v.patient_id = i.patient_id and v.facility_id = i.facility_id and v.status <> 'CANCELLED'
       cross join lateral jsonb_array_elements(app.emergency_lines(v.organization_id, app.emergency_items(v.id))) l
       where i.id = new.invoice_id and l.value ->> 'service_id' = new.service_id::text) then
    raise exception 'Ce patient a déjà cet acte à payer pour son passage aux urgences : facturez-le depuis « Urgences à encaisser ».'
      using errcode = '22023';
  end if;
  -- Un ancien acte de nuit (remplacé depuis) ne se facture pas non plus à la main.
  if v_admission is null and (v_night or exists (
       select 1 from public.invoice_items it join public.invoices i on i.id = it.invoice_id
       join public.service_catalog c on c.id = it.service_id and c.category = 'HOSPITALIZATION'
       where it.service_id = new.service_id and i.admission_id is not null)) then
    raise exception 'Une nuit d''hospitalisation se facture depuis le séjour (liste « Hospitalisations à encaisser » de la caisse).'
      using errcode = '22023';
  end if;
  if v_admission is null and exists (
       select 1 from public.care_rates r
       join public.care_orders o on o.organization_id = r.organization_id and o.care_type = r.care_type
       join public.admissions a on a.id = o.admission_id
       join public.invoices i on i.id = new.invoice_id and i.patient_id = a.patient_id and i.facility_id = a.facility_id
       where r.service_catalog_id = new.service_id
         and exists (select 1 from app.unbilled_cares(a.id) u where u.care_type = r.care_type)) then
    raise exception 'Ce patient a déjà ce soin à payer pour son hospitalisation : facturez-le depuis « Hospitalisations à encaisser ».'
      using errcode = '22023';
  end if;
  if v_admission is not null and not v_night
     and not exists (select 1 from public.care_rates r where r.service_catalog_id = new.service_id) then
    raise exception 'La facture d''un séjour ne contient que des nuits et des soins.' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- Au départ, si tout ce qui reste est gratuit : clos sans facture (un prix fixé plus tard ne le fait pas revenir).
create or replace function app.close_free_emergency()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_items jsonb := app.emergency_items(new.id);
begin
  if not app.stay_lines_payable(app.emergency_lines(new.organization_id, v_items), new.patient_id, app.org_today(new.organization_id)) then
    perform app.save_invoice_emergency(new, null, v_items);
  end if;
  return null;
end;
$$;
revoke all on function app.close_free_emergency() from public;
create trigger close_free after update of status on public.emergency_visits
  for each row when (new.status = 'CLOSED' and old.status <> 'CLOSED')
  execute function app.close_free_emergency();

-- Passage verrouillé pour le facturer (ordre : patient, venue, passage, session de caisse).
create or replace function app.lock_emergency_for_billing(p_visit_id uuid, p_request_id uuid, p_expected_total integer)
returns public.emergency_visits
language plpgsql
set search_path = ''
as $$
declare
  v_row     public.emergency_visits;
  v_invoice public.invoices;
begin
  select v.* into v_row from public.emergency_visits v where v.id = p_visit_id and v.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer ce passage aux urgences.' using errcode = '42501';
  end if;
  perform 1 from public.patients p where p.id = v_row.patient_id for no key update;
  -- Relu après le verrou : une nouvelle consultation a pu changer la venue.
  select v.* into v_row from public.emergency_visits v where v.id = p_visit_id;
  perform 1 from public.encounters e where e.id = v_row.encounter_id for update;
  select v.* into v_row from public.emergency_visits v where v.id = p_visit_id for update;
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.emergency_visit_id is distinct from p_visit_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % de ce passage a été annulée entre-temps : rouvrez la facturation depuis la caisse.',
          v_invoice.invoice_number using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if p_expected_total is null then
    raise exception 'Indiquez le total affiché.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_emergency_for_billing(uuid, uuid, integer) from public;

-- p_until : heure d'affichage (colonne as_of de emergencies_to_bill) ; un soin noté depuis ne change pas le montant.
create or replace function public.bill_emergency(
  p_visit_id uuid, p_payment_method_id uuid, p_amount_received integer default null, p_reference text default null,
  p_expected_total integer default null, p_request_id uuid default null, p_expected_patient_amount integer default null,
  p_until timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.emergency_visits;
  v_replay boolean;
  v_items  jsonb;
  v_result jsonb;
begin
  v_row := app.lock_emergency_for_billing(p_visit_id, p_request_id, p_expected_total);
  v_replay := exists (select 1 from public.invoices i where i.organization_id = v_row.organization_id and i.request_id = p_request_id);
  if not v_replay then
    v_items := app.emergency_items(v_row.id, p_until);
  end if;
  perform set_config('sigap.billing_emergency_id', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => case when v_replay then '[]'::jsonb else app.emergency_billing_items(app.emergency_lines(v_row.organization_id, v_items)) end,
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_emergency_id', '', true);
  if not v_replay then
    perform app.save_invoice_emergency(v_row, (v_result ->> 'invoice_id')::uuid, v_items);
  end if;
  return v_result || jsonb_build_object('emergency_visit_id', v_row.id);
end;
$$;
comment on function public.bill_emergency is
  'Encaisse la part du patient pour la consultation et les soins des urgences pas encore facturés (billing.create + payment.create).';

create or replace function public.request_emergency_waiver(
  p_visit_id uuid, p_reason_type text, p_comment text, p_expected_total integer default null, p_request_id uuid default null,
  p_expected_patient_amount integer default null, p_until timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.emergency_visits;
  v_replay boolean;
  v_items  jsonb;
  v_result jsonb;
begin
  v_row := app.lock_emergency_for_billing(p_visit_id, p_request_id, p_expected_total);
  v_replay := exists (select 1 from public.invoices i where i.organization_id = v_row.organization_id and i.request_id = p_request_id);
  if not v_replay then
    v_items := app.emergency_items(v_row.id, p_until);
  end if;
  perform set_config('sigap.billing_emergency_id', v_row.id::text, true);
  v_result := public.request_invoice_waiver(
    p_patient_id     => v_row.patient_id,
    p_facility_id    => v_row.facility_id,
    p_items          => case when v_replay then '[]'::jsonb else app.emergency_billing_items(app.emergency_lines(v_row.organization_id, v_items)) end,
    p_reason_type    => p_reason_type,
    p_comment        => p_comment,
    p_expected_total => p_expected_total,
    p_request_id     => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_emergency_id', '', true);
  if not v_replay then
    perform app.save_invoice_emergency(v_row, (v_result ->> 'invoice_id')::uuid, v_items);
  end if;
  return v_result || jsonb_build_object('emergency_visit_id', v_row.id);
end;
$$;
comment on function public.request_emergency_waiver is
  'Facture le passage aux urgences sans encaisser et demande une dispense (billing.create + payment.create).';

-- emergencies_to_bill : passages à encaisser. Suite décidée d'abord (le patient va partir), puis partis
-- depuis moins d'un jour, puis en cours, puis les anciens impayés.
-- Ni motif, ni tri, ni suite.
create or replace function public.emergencies_to_bill(p_facility_id uuid)
returns table (
  visit_id       uuid,
  visit_number   varchar,
  status         varchar,
  arrived_at     timestamptz,
  departed_at    timestamptz,
  patient_id     uuid,
  patient_number varchar,
  patient_name   text,
  items          jsonb,
  remaining      integer,
  as_of          timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return query
  with candidates as materialized (
    select v.id from public.emergency_visits v
    where v.facility_id = p_facility_id and v.status <> 'CANCELLED'
      and ((v.care_started_at is not null
            and not exists (select 1 from public.invoice_emergency_items x
                            where x.visit_id = v.id and x.emergency_care_id is null and not x.released))
           or exists (select 1 from public.emergency_cares c
                      where c.visit_id = v.id and c.status = 'DONE'
                        and not exists (select 1 from public.invoice_emergency_items x where x.emergency_care_id = c.id and not x.released)))
  ), listed as materialized (
    select c.id, app.emergency_items(c.id) as content from candidates c
  ), priced as materialized (
    select l.id, app.emergency_lines(v.organization_id, l.content) as lines, (l.content ->> 'remaining')::int as remaining
    from listed l join public.emergency_visits v on v.id = l.id
  )
  select v.id, v.visit_number, v.status, v.arrived_at, v.departed_at, p.id, p.patient_number,
         (p.last_name || ' ' || p.first_name)::text, l.lines, l.remaining, now()
  from priced l
  join public.emergency_visits v on v.id = l.id
  join public.patients p on p.id = v.patient_id
  where app.stay_lines_payable(l.lines, v.patient_id, app.org_today(v.organization_id))
  order by case when v.status = 'ORIENTED' then 0 when v.departed_at > now() - interval '24 hours' then 1
                when v.status <> 'CLOSED' then 2 else 3 end,
           v.departed_at desc nulls last, v.arrived_at;
end;
$$;
comment on function public.emergencies_to_bill is 'Passages aux urgences à encaisser, départs d''abord (billing.create).';

-- emergency_billing : où en est le paiement d'un passage. mismatched_cares : soins facturés puis signalés en erreur,
-- qu'aucun autre soin du même type ne remplace.
create or replace function public.emergency_billing(p_visit_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row     public.emergency_visits;
  v_items   jsonb;
  v_to_bill boolean;
  v_due     integer;
  v_pending boolean;
begin
  select v.* into v_row from public.emergency_visits v where v.id = p_visit_id and v.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('emergency.view_record', v_row.facility_id) or app.has_permission('billing.view', v_row.facility_id)) then
    raise exception 'Ce passage aux urgences est introuvable.' using errcode = 'P0002';
  end if;
  v_items := app.emergency_items(v_row.id);
  v_to_bill := app.stay_lines_payable(app.emergency_lines(v_row.organization_id, v_items), v_row.patient_id, app.org_today(v_row.organization_id));
  select coalesce(sum(app.invoice_balance_due(i.id)), 0)::int,
         coalesce(bool_or(exists (select 1 from public.invoice_waivers w where w.invoice_id = i.id and w.status = 'REQUESTED')), false)
    into v_due, v_pending
  from public.invoices i where i.emergency_visit_id = v_row.id and i.status = 'ISSUED';
  return jsonb_build_object(
    'status', case when v_to_bill then 'TO_BILL' when v_pending then 'WAIVER_PENDING' when v_due > 0 then 'DUE'
                   when exists (select 1 from public.invoices i where i.emergency_visit_id = v_row.id and i.status = 'PAID') then 'SETTLED'
                   else 'NOTHING_DUE' end,
    'unbilled_consultation', v_to_bill and (v_items ->> 'consultation')::boolean,
    'unbilled_cares', case when v_to_bill then (select count(*) from app.unbilled_emergency_cares(v_row.id)) else 0 end,
    'amount_due', v_due,
    'mismatched_cares', (
      select coalesce(sum(greatest(e.n - (
               select count(*) from public.emergency_cares c
               where c.visit_id = v_row.id and c.status = 'DONE' and c.care_type = e.care_type
                 and not exists (select 1 from public.invoice_emergency_items y where y.emergency_care_id = c.id and not y.released)), 0)), 0)::int
      from (select x.care_type, count(*) as n from public.invoice_emergency_items x
            join public.emergency_cares c on c.id = x.emergency_care_id and c.status = 'ENTERED_IN_ERROR'
            where x.visit_id = v_row.id and not x.released group by x.care_type) e));
end;
$$;
comment on function public.emergency_billing is
  'État du paiement d''un passage (emergency.view_record ou billing.view) ; n''empêche jamais le départ.';

create or replace function public.set_emergency_rate(p_service_catalog_id uuid)
returns public.emergency_rates
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  v_row public.emergency_rates;
begin
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de régler le prix de la consultation d''urgence.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.service_catalog c
                 where c.id = p_service_catalog_id and c.organization_id = v_org and c.is_active and c.category = 'CONSULTATION') then
    raise exception 'Choisissez un acte actif de la catégorie « consultation ».' using errcode = '22023';
  end if;
  insert into public.emergency_rates (organization_id, service_catalog_id) values (v_org, p_service_catalog_id)
  on conflict (organization_id) do update set service_catalog_id = excluded.service_catalog_id
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_emergency_rate is 'Choisit l''acte facturé pour la consultation d''urgence (billing.manage_prices).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
do $$
declare
  f text;
begin
  for f in
    select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'order_emergency_care', 'record_emergency_care', 'record_verbal_emergency_care', 'answer_verbal_emergency_care',
      'cancel_emergency_care', 'mark_emergency_care_error', 'restart_emergency_consultation', 'bill_emergency',
      'request_emergency_waiver', 'emergencies_to_bill', 'emergency_billing', 'set_emergency_rate')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
