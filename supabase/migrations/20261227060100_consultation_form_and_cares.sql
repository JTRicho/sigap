-- =============================================================================
-- Consultation : anamnèse complète et plan de soins (observations de test du 26/12/2026, B5 et B9).
--   * consultations.history_of_illness : histoire de la maladie, à côté du motif ;
--   * le médecin complète et corrige les constantes (vitals.update) ;
--   * consultation_cares : soins prévus (injections, pansements, lavage de nez…) en une ou plusieurs séances.
--     PLANNED (brouillon) → ACTIVE (à la signature : feuille de soins) → STOPPED (arrêté par un médecin, motif).
--     Un soin est terminé quand toutes ses séances sont faites ;
--   * consultation_care_sessions : chaque séance, faite ou non faite, notée par le soignant ; elle ne s'efface
--     pas, son auteur la signale erronée ;
--   * un médicament remis par la pharmacie est déduit quand il est noté donné, comme aux urgences et en
--     hospitalisation ; ces trois lieux et la pharmacie se voient (dose donnée deux fois).
-- La facturation de ces soins viendra à part : ils se facturent à la caisse avec les actes du catalogue.
-- Ordre des verrous : patient, soin, stock.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('consultation.care', 'consultation', 'care', 'Réaliser les soins prescrits en consultation');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('INFIRMIER',           array['consultation.care']),
  ('SAGE_FEMME',          array['consultation.care', 'vitals.update']),
  ('MEDECIN_GENERALISTE', array['vitals.update']),
  ('URGENTISTE',          array['vitals.update']),
  ('CHIRURGIEN',          array['vitals.update']),
  ('GYNECOLOGUE',         array['consultation.care', 'vitals.update'])
) as v (role_code, codes)
join public.roles r on r.code = v.role_code
cross join lateral unnest(v.codes) as c (code)
join public.permissions p on p.code = c.code
on conflict do nothing;

alter table public.consultations add column history_of_illness varchar(10000);
comment on column public.consultations.history_of_illness is 'Histoire de la maladie (anamnèse), à côté du motif.';

-- Constantes : l'écran nomme aussi la personne qui a corrigé la prise d'un collègue.
alter table public.vital_signs
  add constraint vital_signs_updated_by_fkey foreign key (updated_by) references public.profiles (id);

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.consultation_cares (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid          not null references public.organizations (id),
  facility_id      uuid          not null,
  patient_id       uuid          not null,
  consultation_id  uuid          not null,
  position         smallint      not null,
  care_type        varchar(20)   not null
                     check (care_type in ('MEDICATION', 'INFUSION', 'DRESSING', 'MONITORING', 'HYGIENE', 'OTHER')),
  label            varchar(200)  not null check (btrim(label) <> ''),
  product_id       uuid,
  dose             varchar(100),
  route            varchar(50),
  instructions     varchar(1000),
  sessions_planned smallint      not null default 1 check (sessions_planned between 1 and 60),
  -- Temps entre deux séances ; vide pour un soin fait une fois.
  interval_hours   smallint      check (interval_hours in (6, 8, 12, 24, 48, 72, 168)),
  -- Jour de la première séance ; vide : dès la signature.
  starts_on        date,
  status           varchar(20)   not null default 'PLANNED' check (status in ('PLANNED', 'ACTIVE', 'STOPPED')),
  ordered_by       uuid          not null references public.profiles (id),
  activated_at     timestamptz,
  stopped_at       timestamptz,
  stopped_by       uuid          references public.profiles (id),
  stop_reason      varchar(500),
  created_at       timestamptz   not null default now(),
  created_by       uuid          default auth.uid(),
  updated_at       timestamptz   not null default now(),
  updated_by       uuid,
  constraint consultation_cares_same_scope unique (id, facility_id, organization_id),
  constraint consultation_cares_position_unique unique (consultation_id, position),
  constraint consultation_cares_consultation
    foreign key (consultation_id, facility_id, organization_id, patient_id)
    references public.consultations (id, facility_id, organization_id, patient_id) on delete cascade,
  constraint consultation_cares_product
    foreign key (product_id, organization_id) references public.pharmacy_products (id, organization_id),
  constraint consultation_cares_product_type check (product_id is null or care_type in ('MEDICATION', 'INFUSION')),
  constraint consultation_cares_dose check (care_type not in ('MEDICATION', 'INFUSION') or btrim(coalesce(dose, '')) <> ''),
  constraint consultation_cares_rhythm check ((sessions_planned = 1) = (interval_hours is null)),
  constraint consultation_cares_active check ((status = 'PLANNED') = (activated_at is null)),
  constraint consultation_cares_stopped
    check (num_nonnulls(stopped_at, stopped_by, stop_reason) = case when status = 'STOPPED' then 3 else 0 end)
);
comment on table public.consultation_cares is
  'Soin prévu par le médecin en consultation ; à la signature il part dans la feuille de soins des infirmiers.';
create index consultation_cares_patient_idx on public.consultation_cares (patient_id, activated_at desc);
create index consultation_cares_active_idx on public.consultation_cares (facility_id, activated_at) where status = 'ACTIVE';

create table public.consultation_care_sessions (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid          not null references public.organizations (id),
  facility_id       uuid          not null,
  care_id           uuid          not null,
  outcome           varchar(20)   not null check (outcome in ('DONE', 'NOT_DONE')),
  status            varchar(20)   not null default 'RECORDED' check (status in ('RECORDED', 'ENTERED_IN_ERROR')),
  performed_at      timestamptz   not null,
  performed_by      uuid          not null references public.profiles (id),
  not_done_reason   varchar(500),
  dose_given        varchar(100),
  result            varchar(300),
  product_source    varchar(20)
                      check (product_source in ('PHARMACY', 'WARD_STOCK', 'OPENED_CONTAINER', 'PATIENT', 'OUTSIDE')),
  note              varchar(1000),
  -- Explication d'un écart avec la prescription.
  override_reason   varchar(500),
  error_reason      varchar(500),
  error_at          timestamptz,
  client_request_id uuid,
  request_hash      text,
  created_at        timestamptz   not null default now(),
  created_by        uuid          default auth.uid(),
  updated_at        timestamptz   not null default now(),
  updated_by        uuid,
  constraint consultation_care_sessions_same_scope unique (id, facility_id, organization_id),
  constraint consultation_care_sessions_request_unique unique (organization_id, client_request_id),
  constraint consultation_care_sessions_care
    foreign key (care_id, facility_id, organization_id) references public.consultation_cares (id, facility_id, organization_id),
  constraint consultation_care_sessions_not_done check ((outcome = 'NOT_DONE') = (not_done_reason is not null)),
  constraint consultation_care_sessions_error
    check (num_nonnulls(error_reason, error_at) = case when status = 'ENTERED_IN_ERROR' then 2 else 0 end)
);
comment on table public.consultation_care_sessions is 'Séance d''un soin prescrit en consultation, faite ou non faite ; elle ne s''efface pas.';
create index consultation_care_sessions_care_idx on public.consultation_care_sessions (care_id, performed_at);

create table public.consultation_care_products (
  id                         uuid primary key default gen_random_uuid(),
  organization_id            uuid        not null references public.organizations (id),
  facility_id                uuid        not null,
  session_id                 uuid        not null,
  pharmacy_administration_id uuid        not null references public.pharmacy_administrations (id),
  -- Administration déjà notée dans la pharmacie, seulement rattachée.
  was_linked                 boolean     not null,
  created_at                 timestamptz not null default now(),
  created_by                 uuid        default auth.uid(),
  constraint consultation_care_products_session
    foreign key (session_id, facility_id, organization_id) references public.consultation_care_sessions (id, facility_id, organization_id),
  constraint consultation_care_products_once unique (session_id, pharmacy_administration_id)
);
comment on table public.consultation_care_products is 'Produits de la pharmacie utilisés pour une séance de soin.';
create index consultation_care_products_admin_idx on public.consultation_care_products (pharmacy_administration_id);

-- -----------------------------------------------------------------------------
-- Déclencheurs
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['consultation_cares', 'consultation_care_sessions', 'consultation_care_products'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''consultation'')', t);
    if t <> 'consultation_care_products' then
      execute format('create trigger set_updated_at before update on public.%I
                        for each row execute function app.set_updated_at()', t);
    end if;
  end loop;
end;
$$;

-- Le plan de soins se modifie avec le brouillon ; ensuite, il s'active à la signature ou s'arrête.
create or replace function app.guard_consultation_care()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by'];
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les soins ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_op <> 'UPDATE' or old.status = 'PLANNED' then
    if not exists (select 1 from public.consultations c
                   where c.id = case when tg_op = 'DELETE' then old.consultation_id else new.consultation_id end and c.status = 'DRAFT') then
      raise exception 'Cette consultation n''est plus un brouillon : son plan de soins ne se modifie plus.' using errcode = '22023';
    end if;
    if tg_op = 'INSERT' and new.status <> 'PLANNED' then
      raise exception 'Un soin devient à faire quand la consultation est signée.' using errcode = '22023';
    end if;
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if old.status = 'ACTIVE' and new.status = 'STOPPED' then
    v_free := v_free || array['status', 'stopped_at', 'stopped_by', 'stop_reason'];
  end if;
  if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
    raise exception 'Un soin prescrit ne se modifie pas : arrêtez-le, puis prescrivez-en un autre dans une nouvelle consultation.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_consultation_care() from public;
create trigger guard_care before insert or update or delete on public.consultation_cares
  for each row execute function app.guard_consultation_care();
create trigger guard_truncate before truncate on public.consultation_cares
  for each statement execute function app.guard_consultation_care();

create or replace function app.guard_consultation_session()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by', 'status', 'error_reason', 'error_at'];
begin
  if tg_op <> 'UPDATE' or tg_table_name = 'consultation_care_products' then
    raise exception 'Un soin noté ne s''efface pas et ne se modifie pas : signalez une erreur.' using errcode = '22023';
  end if;
  if old.status <> 'RECORDED' or new.status <> 'ENTERED_IN_ERROR' or (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
    raise exception 'Un soin noté ne se modifie pas : signalez une erreur.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_consultation_session() from public;
create trigger guard_session before update or delete on public.consultation_care_sessions
  for each row execute function app.guard_consultation_session();
create trigger guard_truncate before truncate on public.consultation_care_sessions
  for each statement execute function app.guard_consultation_session();
create trigger guard_product before update or delete on public.consultation_care_products
  for each row execute function app.guard_consultation_session();
create trigger guard_truncate before truncate on public.consultation_care_products
  for each statement execute function app.guard_consultation_session();

-- -----------------------------------------------------------------------------
-- Lecture : comme la consultation. Le brouillon d'un plan de soins se lit aussi (reprise par un confrère).
-- -----------------------------------------------------------------------------
alter table public.consultation_cares enable row level security;
alter table public.consultation_care_sessions enable row level security;
alter table public.consultation_care_products enable row level security;
create policy consultation_cares_select on public.consultation_cares
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('consultation.view', facility_id));
create policy consultation_care_sessions_select on public.consultation_care_sessions
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('consultation.view', facility_id));
create policy consultation_care_products_select on public.consultation_care_products
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('consultation.view', facility_id));
revoke all on public.consultation_cares, public.consultation_care_sessions, public.consultation_care_products from anon;
revoke insert, update, delete, truncate, references, trigger, maintain
  on public.consultation_cares, public.consultation_care_sessions, public.consultation_care_products from authenticated;
grant select on public.consultation_cares, public.consultation_care_sessions, public.consultation_care_products to authenticated;

-- -----------------------------------------------------------------------------
-- Même médicament, même produit : urgences, service, pharmacie et feuille de soins se voient
-- -----------------------------------------------------------------------------

-- Administration de la pharmacie rattachée à une séance de la feuille de soins.
create or replace function app.given_in_consultation(p_administration_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.consultation_care_products l
                 join public.consultation_care_sessions s on s.id = l.session_id and s.status = 'RECORDED'
                 where l.pharmacy_administration_id = p_administration_id)
$$;
revoke all on function app.given_in_consultation(uuid) from public;

-- Redéfinie : aussi vraie pour la feuille de soins. Les appelants cherchent les produits déjà comptés
-- ailleurs que dans le service d'hospitalisation.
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
         or app.given_in_consultation(p_administration_id)
$$;

-- Cette séance est-elle ce médicament ? (produit réellement donné, sinon prescription)
create or replace function app.consultation_session_is_drug(
  p_session public.consultation_care_sessions, p_care public.consultation_cares, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Un médicament utilisé pour un pansement ou un autre soin compte aussi : il a bien été donné.
  select p_session.status = 'RECORDED' and p_session.outcome = 'DONE'
    and case when exists (select 1 from public.consultation_care_products l where l.session_id = p_session.id) then
               exists (select 1 from public.consultation_care_products l
                       join public.pharmacy_administrations pa on pa.id = l.pharmacy_administration_id
                       where l.session_id = p_session.id and app.care_drug_key(pa.product_id, null) = p_key)
               or (p_care.care_type in ('MEDICATION', 'INFUSION') and p_care.product_id is null
                   and app.care_drug_key(null, p_care.label) = p_key)
             else p_care.care_type in ('MEDICATION', 'INFUSION')
                  and app.care_drug_key(p_care.product_id, p_care.label) = p_key end
$$;
revoke all on function app.consultation_session_is_drug(public.consultation_care_sessions, public.consultation_cares, text) from public;

-- Redéfinies : identiques, avec les soins de la feuille de soins en plus.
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
  select s.performed_at from public.consultation_cares c
  join public.consultation_care_sessions s on s.care_id = c.id
  where c.patient_id = p_patient_id and c.facility_id = p_facility_id and app.consultation_session_is_drug(s, c, p_key)
  union all
  select t from public.admissions a cross join lateral app.drug_given_times(a.id, p_key, p_exclude) t
  where a.patient_id = p_patient_id and a.facility_id = p_facility_id
    and a.admitted_at is not null and coalesce(a.discharged_at, now()) > now() - interval '4 days'
  union all
  select pa.administered_at from public.pharmacy_administrations pa
  where pa.patient_id = p_patient_id and pa.facility_id = p_facility_id and pa.status = 'RECORDED' and pa.id <> all (p_exclude)
    and app.care_drug_key(pa.product_id, null) = p_key and not app.given_in_emergency(pa.id)
$$;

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
  union all
  -- Donné pour un soin prescrit en consultation.
  select s.performed_at
  from public.admissions a
  join public.consultation_cares c on c.patient_id = a.patient_id and c.facility_id = a.facility_id
  join public.consultation_care_sessions s on s.care_id = c.id
  where a.id = p_admission_id and s.performed_at >= a.admitted_at - interval '24 hours'
    and s.performed_at <= coalesce(a.discharged_at, 'infinity') and app.consultation_session_is_drug(s, c, p_key)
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
    raise exception 'Ce produit a été donné pour un soin des urgences ou de la feuille de soins : signalez l''erreur depuis ce soin.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function app.check_care_product()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.given_in_emergency(new.pharmacy_administration_id) then
    raise exception 'Ce produit a déjà été noté pour un soin des urgences ou de la feuille de soins.' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- Un produit déjà rattaché à la feuille de soins ne se rattache pas aussi à un soin des urgences.
create or replace function app.check_emergency_care_product()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.given_in_consultation(new.pharmacy_administration_id) then
    raise exception 'Ce produit a déjà été noté dans la feuille de soins.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_emergency_care_product() from public;
create trigger check_product before insert on public.emergency_care_products
  for each row execute function app.check_emergency_care_product();

-- =============================================================================
-- Consultation : brouillon et signature (redéfinis, avec l'histoire de la maladie et le plan de soins)
-- =============================================================================
drop function public.save_consultation_draft(uuid, timestamptz, text, text, text, date, jsonb, jsonb, text);
-- p_cares : [{"care_type", "label", "product_id"?, "dose"?, "route"?, "instructions"?, "sessions_planned", "interval_hours"?, "starts_on"?}]
create or replace function public.save_consultation_draft(
  p_consultation_id          uuid,
  p_expected_updated_at      timestamptz,
  p_reason                   text  default null,
  p_clinical_notes           text  default null,
  p_treatment_plan           text  default null,
  p_follow_up_date           date  default null,
  p_diagnoses                jsonb default '[]'::jsonb,
  p_items                    jsonb default '[]'::jsonb,
  p_prescription_instructions text default null,
  -- Absent : l'histoire enregistrée ne change pas ; texte vide : elle est effacée.
  p_history_of_illness       text  default null,
  -- Absent : le plan de soins enregistré ne change pas.
  p_cares                    jsonb default null
)
returns public.consultations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row          public.consultations;
  v_encounter    public.encounters;
  v_today        date;
  v_diag         jsonb;
  v_item         jsonb;
  v_pos          smallint := 0;
  v_primary      integer := 0;
  v_seen         text[] := array[]::text[];
  v_key          text;
  v_diag_id      uuid;
  v_med_id       uuid;
  v_free         text;
  v_type         text;
  v_prescription public.prescriptions;
  v_instructions text;
  v_care         jsonb;
  v_product_id   uuid;
  v_sessions     integer;
  v_interval     integer;
  v_starts_on    date;
begin
  v_encounter := app.lock_consultation_encounter(p_consultation_id);
  v_row := app.lock_consultation(p_consultation_id, 'consultation.create',
                                 'Vous n''avez pas le droit de rédiger une consultation.');
  if v_row.status <> 'DRAFT' then
    raise exception 'Cette consultation est signée : ajoutez un avenant.' using errcode = '22023';
  end if;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est terminée ou annulée : la consultation ne peut plus être modifiée.'
      using errcode = '22023';
  end if;
  if v_row.doctor_id <> auth.uid() then
    raise exception 'Cette consultation est rédigée par un autre médecin : reprenez-la d''abord.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.'
      using errcode = '40001';
  end if;

  v_today := app.org_today(v_row.organization_id);
  -- Contrôlée seulement si elle change (un vieux brouillon garde sa date déjà passée).
  if p_follow_up_date is not null and p_follow_up_date is distinct from v_row.follow_up_date
     and (p_follow_up_date <= v_today or p_follow_up_date > v_today + 730) then
    raise exception 'La date de contrôle doit être dans les 2 prochaines années.' using errcode = '22023';
  end if;
  v_instructions := app.optional_text(p_prescription_instructions, 1000, 'Consignes de l''ordonnance');

  -- Diagnostics : remplacés en entier.
  if p_diagnoses is null or jsonb_typeof(p_diagnoses) <> 'array' then
    raise exception 'Liste de diagnostics invalide.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_diagnoses) > 10 then
    raise exception 'Dix diagnostics au plus.' using errcode = '22023';
  end if;
  delete from public.consultation_diagnoses where consultation_id = v_row.id;
  for v_diag in select value from jsonb_array_elements(p_diagnoses) loop
    if jsonb_typeof(v_diag) <> 'object' then
      raise exception 'Diagnostic invalide.' using errcode = '22023';
    end if;
    v_pos := v_pos + 1;
    v_diag_id := app.json_uuid(v_diag, 'diagnosis_id', 'Diagnostic');
    v_free := app.json_text(v_diag, 'free_text', 200, 'Diagnostic libre');
    if num_nonnulls(v_diag_id, v_free) <> 1 then
      raise exception 'Chaque diagnostic est soit choisi dans la liste, soit écrit en clair.' using errcode = '22023';
    end if;
    if v_diag_id is not null and not exists (
         select 1 from public.diagnoses d
         where d.id = v_diag_id and d.organization_id = v_row.organization_id and d.is_active) then
      raise exception 'Ce diagnostic n''existe pas dans la liste.' using errcode = '22023';
    end if;
    v_type := coalesce(app.json_text(v_diag, 'diagnosis_type', 20, 'Type de diagnostic'), 'SECONDARY');
    if v_type not in ('PRIMARY', 'SECONDARY') then
      raise exception 'Type de diagnostic invalide.' using errcode = '22023';
    end if;
    if v_type = 'PRIMARY' then
      v_primary := v_primary + 1;
      if v_primary > 1 then
        raise exception 'Un seul diagnostic principal.' using errcode = '22023';
      end if;
    end if;
    v_key := coalesce(v_diag_id::text, lower(v_free));
    if v_key = any (v_seen) then
      raise exception 'Le même diagnostic est saisi deux fois.' using errcode = '22023';
    end if;
    v_seen := v_seen || v_key;
    insert into public.consultation_diagnoses (organization_id, facility_id, consultation_id, diagnosis_id, free_text,
                                               diagnosis_type, position, notes)
    values (v_row.organization_id, v_row.facility_id, v_row.id, v_diag_id, v_free, v_type, v_pos,
            app.json_text(v_diag, 'notes', 500, 'Précision du diagnostic'));
  end loop;

  -- Ordonnance : remplacée en entier ; supprimée si elle n'a plus de ligne.
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Ordonnance invalide.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 20 then
    raise exception 'Vingt médicaments au plus sur une ordonnance.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) = 0 then
    if v_instructions is not null then
      raise exception 'Ajoutez au moins un médicament pour écrire des consignes d''ordonnance.' using errcode = '22023';
    end if;
    delete from public.prescriptions where consultation_id = v_row.id;
  else
    insert into public.prescriptions (organization_id, facility_id, patient_id, consultation_id, prescriber_id,
                                      instructions)
    values (v_row.organization_id, v_row.facility_id, v_row.patient_id, v_row.id, auth.uid(), v_instructions)
    on conflict (consultation_id) do update set instructions = excluded.instructions,
                                                prescriber_id = excluded.prescriber_id
    returning * into v_prescription;
    delete from public.prescription_items where prescription_id = v_prescription.id;
    v_pos := 0;
    for v_item in select value from jsonb_array_elements(p_items) loop
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'Ligne d''ordonnance invalide.' using errcode = '22023';
      end if;
      v_pos := v_pos + 1;
      v_med_id := app.json_uuid(v_item, 'medication_id', 'Médicament');
      v_free := app.json_text(v_item, 'free_text', 200, 'Médicament écrit en clair');
      if num_nonnulls(v_med_id, v_free) <> 1 then
        raise exception 'Chaque ligne d''ordonnance a un médicament, choisi dans la liste ou écrit en clair.'
          using errcode = '22023';
      end if;
      if v_med_id is not null and not exists (
           select 1 from public.medications m
           where m.id = v_med_id and m.organization_id = v_row.organization_id and m.is_active) then
        raise exception 'Ce médicament n''existe pas dans la liste.' using errcode = '22023';
      end if;
      insert into public.prescription_items (organization_id, facility_id, prescription_id, line_number, medication_id,
                                             free_text, dosage, frequency, route, duration, quantity, instructions)
      values (v_row.organization_id, v_row.facility_id, v_prescription.id, v_pos, v_med_id, v_free,
              app.json_text(v_item, 'dosage', 100, 'Dose'),
              app.json_text(v_item, 'frequency', 100, 'Fréquence'),
              app.json_text(v_item, 'route', 50, 'Voie'),
              app.json_text(v_item, 'duration', 50, 'Durée'),
              app.json_text(v_item, 'quantity', 50, 'Quantité'),
              app.json_text(v_item, 'instructions', 200, 'Consigne'));
    end loop;
  end if;

  -- Plan de soins : remplacé en entier.
  if p_cares is not null then
    if jsonb_typeof(p_cares) <> 'array' then
      raise exception 'Plan de soins invalide.' using errcode = '22023';
    end if;
    if jsonb_array_length(p_cares) > 20 then
      raise exception 'Vingt soins au plus.' using errcode = '22023';
    end if;
    if jsonb_array_length(p_cares) > 0 and exists (
         select 1 from public.emergency_visits v
         where v.patient_id = v_row.patient_id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')
           and (v.encounter_id = v_row.encounter_id or v_row.encounter_id = any (v.previous_encounter_ids))) then
      raise exception 'Ce patient est aux urgences : prescrivez ses soins dans le dossier des urgences.' using errcode = '22023';
    end if;
    delete from public.consultation_cares where consultation_id = v_row.id;
    v_pos := 0;
    for v_care in select value from jsonb_array_elements(p_cares) loop
      if jsonb_typeof(v_care) <> 'object' then
        raise exception 'Soin invalide.' using errcode = '22023';
      end if;
      v_pos := v_pos + 1;
      v_product_id := app.json_uuid(v_care, 'product_id', 'Produit');
      if v_product_id is not null and exists (
           select 1 from public.pharmacy_products x
           where x.id = v_product_id and x.organization_id = v_row.organization_id and x.status <> 'ACTIVE') then
        raise exception 'Soin % : la pharmacie ne propose plus ce médicament, choisissez-en un autre.', v_pos using errcode = '22023';
      end if;
      perform app.check_emergency_order(v_row.organization_id, v_care ->> 'care_type', v_care ->> 'label', v_care ->> 'dose', v_product_id);
      if coalesce(v_care ->> 'sessions_planned', '') !~ '^[0-9]{1,3}$'
         or (v_care ->> 'sessions_planned')::integer not between 1 and 60 then
        raise exception 'Nombre de fois : entre 1 et 60.' using errcode = '22023';
      end if;
      v_sessions := (v_care ->> 'sessions_planned')::integer;
      v_interval := null;
      if v_sessions > 1 then
        if coalesce(v_care ->> 'interval_hours', '') not in ('6', '8', '12', '24', '48', '72', '168') then
          raise exception 'Choisissez le rythme du soin.' using errcode = '22023';
        end if;
        v_interval := (v_care ->> 'interval_hours')::integer;
      end if;
      v_starts_on := null;
      if coalesce(v_care ->> 'starts_on', '') <> '' then
        if v_care ->> 'starts_on' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or not pg_input_is_valid(v_care ->> 'starts_on', 'date') then
          raise exception 'Date de la première séance invalide.' using errcode = '22023';
        end if;
        v_starts_on := (v_care ->> 'starts_on')::date;
        if v_starts_on > v_today + 365 then
          raise exception 'La première séance doit être dans l''année.' using errcode = '22023';
        end if;
      end if;
      insert into public.consultation_cares (organization_id, facility_id, patient_id, consultation_id, position, care_type, label,
                                             product_id, dose, route, instructions, sessions_planned, interval_hours, starts_on, ordered_by)
      values (v_row.organization_id, v_row.facility_id, v_row.patient_id, v_row.id, v_pos, v_care ->> 'care_type',
              app.json_text(v_care, 'label', 200, 'Soin'), v_product_id,
              app.json_text(v_care, 'dose', 100, 'Dose'), app.json_text(v_care, 'route', 50, 'Voie'),
              app.json_text(v_care, 'instructions', 1000, 'Consignes'), v_sessions, v_interval, v_starts_on, auth.uid());
    end loop;
  end if;

  update public.consultations
  set reason = app.optional_text(p_reason, 500, 'Motif'),
      history_of_illness = case when p_history_of_illness is null then history_of_illness
                                else app.optional_text(p_history_of_illness, 10000, 'Histoire de la maladie') end,
      clinical_notes = app.optional_text(p_clinical_notes, 10000, 'Observation'),
      treatment_plan = app.optional_text(p_treatment_plan, 4000, 'Conduite à tenir'),
      follow_up_date = p_follow_up_date
  where id = v_row.id
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.save_consultation_draft is
  'Enregistre tout le brouillon (texte, diagnostics, ordonnance, plan de soins) ; auteur seulement ; refus 40001 si modifié entre-temps.';
revoke all on function public.save_consultation_draft(uuid, timestamptz, text, text, text, date, jsonb, jsonb, text, text, jsonb)
  from public, anon;
grant execute on function public.save_consultation_draft(uuid, timestamptz, text, text, text, date, jsonb, jsonb, text, text, jsonb)
  to authenticated;

create or replace function public.sign_consultation(
  p_consultation_id     uuid,
  p_expected_updated_at timestamptz,
  p_complete_ticket_id  uuid default null
)
returns public.consultations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.consultations;
  v_encounter public.encounters;
begin
  -- Venue d'abord (même ordre de verrouillage que complete_ticket), puis la consultation.
  v_encounter := app.lock_consultation_encounter(p_consultation_id);
  v_row := app.lock_consultation(p_consultation_id, 'consultation.sign',
                                 'Vous n''avez pas le droit de signer une consultation.');
  if v_row.status <> 'DRAFT' then
    raise exception 'Cette consultation est déjà signée.' using errcode = '22023';
  end if;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est terminée ou annulée : la consultation ne peut plus être signée.'
      using errcode = '22023';
  end if;
  if v_row.doctor_id <> auth.uid() then
    raise exception 'Seul le médecin qui rédige la consultation peut la signer.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.'
      using errcode = '40001';
  end if;
  if v_row.reason is null then
    raise exception 'Indiquez le motif de la consultation avant de signer.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.consultation_diagnoses d
                 where d.consultation_id = v_row.id and d.diagnosis_type = 'PRIMARY') then
    raise exception 'Indiquez le diagnostic principal avant de signer.' using errcode = '22023';
  end if;
  if p_complete_ticket_id is not null and not exists (
       select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
       where t.id = p_complete_ticket_id and t.encounter_id = v_row.encounter_id
         and q.serve_permission = 'consultation.create') then
    raise exception 'Ce ticket ne correspond pas à cette consultation.' using errcode = '22023';
  end if;

  update public.prescriptions
  set status = 'SIGNED', prescription_date = now(),
      prescription_number = app.next_document_number('PRESCRIPTION', facility_id)
  where consultation_id = v_row.id and status = 'DRAFT';

  -- Le plan de soins part dans la feuille de soins des infirmiers.
  update public.consultation_cares
  set status = 'ACTIVE', activated_at = now(), ordered_by = auth.uid()
  where consultation_id = v_row.id and status = 'PLANNED';

  update public.consultations
  set status = 'SIGNED', signed_at = now(), signed_by = auth.uid()
  where id = v_row.id
  returning * into v_row;

  perform app.emit_event('consultation.signed', 'consultation', v_row.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_row.encounter_id));

  -- Fin du passage au poste (mêmes contrôles que « Terminer » dans la file).
  if p_complete_ticket_id is not null then
    perform public.complete_ticket(p_complete_ticket_id);
  end if;
  return v_row;
end;
$$;

-- =============================================================================
-- Feuille de soins
-- =============================================================================

-- Soin verrouillé pour noter une séance ou l'arrêter (patient d'abord : deux doses ne se croisent pas).
create or replace function app.lock_consultation_care(p_care_id uuid, p_permission text, p_denied text)
returns public.consultation_cares
language plpgsql
set search_path = ''
as $$
declare
  v_row public.consultation_cares;
begin
  select c.* into v_row from public.consultation_cares c
  where c.id = p_care_id and c.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('consultation.view', v_row.facility_id) then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission(p_permission, v_row.facility_id) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  perform 1 from public.patients p where p.id = v_row.patient_id for no key update;
  select c.* into v_row from public.consultation_cares c where c.id = p_care_id for update;
  if not found then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.status = 'PLANNED' then
    raise exception 'La consultation n''est pas encore signée : ce soin n''est pas à faire.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_consultation_care(uuid, text, text) from public;

-- p_products : [{"item_id", "batch_id"?, "quantity"} | {"administration_id"}], comme aux urgences et en hospitalisation.
create or replace function public.record_consultation_care(
  p_care_id uuid, p_outcome text, p_performed_at timestamptz default null, p_not_done_reason text default null,
  p_dose_given text default null, p_result text default null, p_product_source text default null, p_products jsonb default '[]',
  p_note text default null, p_override_reason text default null, p_request_id uuid default null)
returns public.consultation_care_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_care     public.consultation_cares;
  v_row      public.consultation_care_sessions;
  v_hash     text := md5(jsonb_build_array(auth.uid(), p_care_id, p_outcome, p_performed_at, p_not_done_reason, p_dose_given, p_result,
                                           p_product_source, p_products, p_note, p_override_reason)::text);
  v_drug     boolean;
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
  v_key      text;
  v_done     integer;
  v_exact    boolean := false;
  v_same     boolean := false;
  v_product  public.pharmacy_products;
  v_others   text[] := array[]::text[];
begin
  v_care := app.lock_consultation_care(p_care_id, 'consultation.care', 'Vous n''avez pas le droit de noter un soin.');
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('consultation_care:' || p_request_id::text, 0));
    select s.* into v_row from public.consultation_care_sessions s
    where s.organization_id = v_care.organization_id and s.client_request_id = p_request_id;
    if found then
      perform app.check_care_replay(v_row.request_hash, v_hash, v_row.status);
      return v_row;
    end if;
  end if;
  if p_outcome is null or p_outcome not in ('DONE', 'NOT_DONE') then
    raise exception 'Indiquez si le soin est fait ou non fait.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_products) <> 'array' or jsonb_array_length(v_products) > 10 then
    raise exception 'Produits utilisés : 10 au plus.' using errcode = '22023';
  end if;
  select count(*) into v_done from public.consultation_care_sessions s
  where s.care_id = v_care.id and s.status = 'RECORDED' and s.outcome = 'DONE';

  if p_outcome = 'NOT_DONE' then
    if v_care.status <> 'ACTIVE' then
      raise exception 'Le médecin a arrêté ce soin : il n''est plus à faire.' using errcode = '22023';
    end if;
    if v_done >= v_care.sessions_planned then
      raise exception 'Toutes les séances prévues sont déjà faites.' using errcode = '22023';
    end if;
    if app.optional_text(p_not_done_reason, 500, 'Motif') is null then
      raise exception 'Indiquez pourquoi le soin n''est pas fait.' using errcode = '22023';
    end if;
    if jsonb_array_length(v_products) > 0 then
      raise exception 'Un soin non fait n''utilise pas de produit.' using errcode = '22023';
    end if;
    insert into public.consultation_care_sessions (organization_id, facility_id, care_id, outcome, performed_at, performed_by,
                                                   not_done_reason, note, client_request_id, request_hash)
    values (v_care.organization_id, v_care.facility_id, v_care.id, 'NOT_DONE', now(), auth.uid(), btrim(p_not_done_reason),
            app.optional_text(p_note, 1000, 'Remarque'), p_request_id, v_hash)
    returning * into v_row;
    perform app.emit_event('consultation_care.not_performed', 'consultation_care', v_care.id, v_care.facility_id,
                           jsonb_build_object('session_id', v_row.id));
    return v_row;
  end if;

  v_drug := v_care.care_type in ('MEDICATION', 'INFUSION');
  v_key := app.care_drug_key(v_care.product_id, v_care.label);
  -- Administration déjà notée dans la pharmacie : c'est son heure qui compte.
  select coalesce(array_agg(distinct x.id), array[]::uuid[]) into v_linked
  from (select app.json_uuid(l.value, 'administration_id', 'Administration') as id from jsonb_array_elements(v_products) l) x
  where x.id is not null;
  select min(a.administered_at), max(a.administered_at) into v_at, v_last from public.pharmacy_administrations a
  where a.id = any (v_linked) and a.patient_id = v_care.patient_id and a.facility_id = v_care.facility_id;
  if v_last - v_at > interval '30 minutes' then
    raise exception 'Ces administrations sont deux doses différentes : notez-les séparément.' using errcode = '22023';
  end if;
  if v_at is null and p_performed_at is null and v_care.status = 'STOPPED' then
    raise exception 'Le médecin a arrêté ce soin. S''il a été fait avant, indiquez l''heure.' using errcode = '22023';
  end if;
  v_at := app.stay_time(coalesce(v_at, p_performed_at), interval '3 days', 'Heure du soin');
  if date_trunc('minute', v_at) < date_trunc('minute', v_care.activated_at) then
    raise exception 'Heure du soin : après la signature de la consultation.' using errcode = '22023';
  end if;
  if v_drug and v_dose is null then
    raise exception 'Indiquez la dose donnée.' using errcode = '22023';
  end if;
  if v_care.care_type = 'MONITORING' and v_result is null then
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

  -- Un soin réellement fait se note toujours ; chaque écart s'explique.
  if v_care.status = 'STOPPED' then
    v_issues := v_issues || case when v_at > v_care.stopped_at then 'le médecin avait déjà arrêté ce soin'
                                 else 'le médecin a depuis arrêté ce soin' end::text;
  end if;
  if v_care.care_type not in ('HYGIENE', 'OTHER')
     and exists (select 1 from public.patients p where p.id = v_care.patient_id and p.status = 'DECEASED') then
    v_issues := v_issues || 'le patient est enregistré comme décédé'::text;
  end if;
  if v_done >= v_care.sessions_planned then
    v_issues := v_issues || 'toutes les séances prévues sont déjà faites'::text;
  elsif v_care.interval_hours is not null and exists (
       select 1 from public.consultation_care_sessions s
       where s.care_id = v_care.id and s.status = 'RECORDED' and s.outcome = 'DONE'
         and s.performed_at > v_at - make_interval(hours => v_care.interval_hours) / 2
         and s.performed_at < v_at + make_interval(hours => v_care.interval_hours) / 2) then
    v_issues := v_issues || 'la séance précédente est trop proche pour le rythme prescrit'::text;
  end if;
  if v_drug and app.dose_key(v_dose) is distinct from app.dose_key(v_care.dose) then
    v_issues := v_issues || format('la dose donnée (%s) n''est pas la dose prescrite (%s)', v_dose, v_care.dose);
  end if;
  if v_drug and exists (select 1 from app.patient_drug_times(v_care.patient_id, v_care.facility_id, v_key, v_linked) d (at)
                        where d.at > v_at - interval '1 hour' and d.at < v_at + interval '1 hour') then
    v_issues := v_issues || 'ce médicament a déjà été donné moins d''une heure avant ou après'::text;
  end if;
  for v_line in select l.value from jsonb_array_elements(v_products) l
                order by l.value ->> 'administration_id', l.value ->> 'item_id', l.value ->> 'batch_id' loop
    if app.json_uuid(v_line, 'administration_id', 'Administration') is not null then
      select a.* into v_admin from public.pharmacy_administrations a
      where a.id = app.json_uuid(v_line, 'administration_id', 'Administration')
        and a.patient_id = v_care.patient_id and a.facility_id = v_care.facility_id
      for update;
      if not found or v_admin.id = any (v_admins) or v_admin.status <> 'RECORDED'
         or app.given_in_emergency(v_admin.id)
         or exists (select 1 from public.care_performance_products l
                    join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                    where l.pharmacy_administration_id = v_admin.id) then
        raise exception 'Cette administration n''est pas disponible pour ce soin. Rechargez la page.' using errcode = '22023';
      end if;
    else
      if not exists (select 1 from public.pharmacy_request_items i
                     join public.pharmacy_requests r on r.id = i.request_id and r.facility_id = v_care.facility_id
                     where i.id = app.json_uuid(v_line, 'item_id', 'Produit') and i.organization_id = v_care.organization_id) then
        raise exception 'Ce produit n''a pas été remis dans cet établissement.' using errcode = '22023';
      end if;
      if coalesce(v_line ->> 'quantity', '') !~ '^[0-9]{1,6}$' then
        raise exception 'Quantité administrée : au moins 1.' using errcode = '22023';
      end if;
      v_admin := public.record_pharmacy_administration(
        p_request_item_id => app.json_uuid(v_line, 'item_id', 'Produit'), p_quantity => (v_line ->> 'quantity')::integer,
        p_patient_id => v_care.patient_id, p_administered_at => v_at,
        p_batch_id => app.json_uuid(v_line, 'batch_id', 'Lot'));
    end if;
    v_admins := v_admins || v_admin.id;
    v_exact := v_exact or coalesce(v_admin.product_id = v_care.product_id, false);
    v_same := v_same or app.care_drug_key(v_admin.product_id, null) = v_key;
    select x.* into v_product from public.pharmacy_products x where x.id = v_admin.product_id;
    if v_product.category = 'MEDICATION' and v_product.id is distinct from v_care.product_id
       and (not v_drug or app.care_drug_key(v_product.id, null) <> v_key) then
      v_others := v_others || v_product.name::text;
    end if;
  end loop;
  if v_drug and jsonb_array_length(v_products) > 0 and not v_exact then
    v_issues := v_issues || case
      when v_care.product_id is null then 'le médecin n''a pas choisi de produit précis, vérifiez que c''est le bon'
      when v_same then 'le produit est différent du produit prescrit (même principe actif)'
      else 'ce produit n''est pas celui qui est prescrit' end::text;
  end if;
  -- Un médicament en plus de celui prescrit, ou utilisé pour un pansement, s'explique toujours (solvant, anesthésie locale…).
  if cardinality(v_others) > 0 and (not v_drug or v_exact or v_same) then
    v_issues := v_issues || format('un médicament qui n''est pas prescrit pour ce soin est utilisé (%s)', array_to_string(v_others, ', '));
  end if;
  -- Autre produit que celui de la prescription : a-t-il déjà été donné ?
  if exists (
       select 1 from public.pharmacy_administrations pa
       cross join lateral app.patient_drug_times(v_care.patient_id, v_care.facility_id, app.care_drug_key(pa.product_id, null),
                                                 v_linked || v_admins) d (at)
       where pa.id = any (v_admins) and (not v_drug or app.care_drug_key(pa.product_id, null) <> v_key)
         and exists (select 1 from public.pharmacy_products x where x.id = pa.product_id and x.category = 'MEDICATION')
         and d.at > v_at - interval '1 hour' and d.at < v_at + interval '1 hour') then
    v_issues := v_issues || 'le produit utilisé a déjà été donné moins d''une heure avant ou après'::text;
  end if;
  if cardinality(v_issues) > 0 and v_override is null then
    raise exception 'Attention : %. Si le soin a bien été fait, expliquez pourquoi et prévenez le médecin.',
      array_to_string(v_issues, ' ; ') using errcode = '22023', hint = 'OVERRIDE_REASON';
  end if;

  insert into public.consultation_care_sessions (organization_id, facility_id, care_id, outcome, performed_at, performed_by,
                                                 dose_given, result, product_source, note, override_reason, client_request_id, request_hash)
  values (v_care.organization_id, v_care.facility_id, v_care.id, 'DONE', v_at, auth.uid(), v_dose, v_result, v_source,
          app.optional_text(p_note, 1000, 'Remarque'), case when cardinality(v_issues) > 0 then v_override end, p_request_id, v_hash)
  returning * into v_row;
  insert into public.consultation_care_products (organization_id, facility_id, session_id, pharmacy_administration_id, was_linked)
  select v_row.organization_id, v_row.facility_id, v_row.id, x, x = any (v_linked) from unnest(v_admins) x;
  perform app.emit_event('consultation_care.performed', 'consultation_care', v_care.id, v_care.facility_id,
                         jsonb_build_object('session_id', v_row.id));
  return v_row;
end;
$$;
comment on function public.record_consultation_care is
  'Note une séance d''un soin prescrit en consultation, faite ou non faite (consultation.care) ; un écart s''explique (hint OVERRIDE_REASON).';

-- L'auteur signale une séance notée par erreur : elle redevient à faire, les produits déduits sont rendus.
create or replace function public.mark_consultation_care_error(p_session_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns public.consultation_care_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.consultation_care_sessions;
  v_admin  record;
  v_reason text;
begin
  select s.* into v_row from public.consultation_care_sessions s
  where s.id = p_session_id and s.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_consultation_care(v_row.care_id, 'consultation.care', 'Vous n''avez pas le droit de noter un soin.');
  select s.* into v_row from public.consultation_care_sessions s where s.id = p_session_id for update;
  if v_row.performed_by <> auth.uid() then
    raise exception 'Seul l''auteur d''une saisie signale qu''elle est erronée.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce soin a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_row.status <> 'RECORDED' then
    raise exception 'Cette saisie est déjà signalée comme erronée.' using errcode = '22023';
  end if;
  v_reason := app.optional_text(p_reason, 300, 'Motif');
  if v_reason is null then
    raise exception 'Indiquez pourquoi la saisie est erronée.' using errcode = '22023';
  end if;
  update public.consultation_care_sessions set status = 'ENTERED_IN_ERROR', error_reason = v_reason, error_at = now()
  where id = v_row.id
  returning * into v_row;
  for v_admin in
    select a.id, a.updated_at from public.consultation_care_products l
    join public.pharmacy_administrations a on a.id = l.pharmacy_administration_id and a.status = 'RECORDED'
    where l.session_id = v_row.id and not l.was_linked
    order by a.request_item_id, a.id
  loop
    -- Texte neutre : ce motif se lit aussi hors du soin (pharmacie, finances).
    perform public.mark_pharmacy_administration_error(v_admin.id, 'Séance signalée erronée dans la feuille de soins', v_admin.updated_at);
  end loop;
  perform app.emit_event('consultation_care.entered_in_error', 'consultation_care', v_row.care_id, v_row.facility_id,
                         jsonb_build_object('session_id', v_row.id));
  return v_row;
end;
$$;
comment on function public.mark_consultation_care_error is 'L''auteur signale une séance de soin notée par erreur (consultation.care).';

create or replace function public.stop_consultation_care(p_care_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns public.consultation_cares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.consultation_cares;
  v_reason text;
begin
  v_row := app.lock_consultation_care(p_care_id, 'consultation.sign', 'Seul un médecin ou une sage-femme arrête un soin prescrit.');
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce soin a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_row.status <> 'ACTIVE' then
    raise exception 'Ce soin est déjà arrêté.' using errcode = '22023';
  end if;
  if (select count(*) from public.consultation_care_sessions s
      where s.care_id = v_row.id and s.status = 'RECORDED' and s.outcome = 'DONE') >= v_row.sessions_planned then
    raise exception 'Toutes les séances de ce soin sont déjà faites.' using errcode = '22023';
  end if;
  v_reason := app.optional_text(p_reason, 500, 'Motif');
  if v_reason is null then
    raise exception 'Indiquez pourquoi le soin est arrêté.' using errcode = '22023';
  end if;
  update public.consultation_cares
  set status = 'STOPPED', stopped_at = now(), stopped_by = auth.uid(), stop_reason = v_reason
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('consultation_care.stopped', 'consultation_care', v_row.id, v_row.facility_id,
                         '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.stop_consultation_care is 'Un médecin arrête un soin prescrit en consultation, avec un motif (consultation.sign).';

-- Soins qui restent à faire dans l'établissement, les plus anciens d'abord.
create or replace function public.consultation_care_board(p_facility_id uuid)
returns table (care_id uuid, patient_id uuid, patient_number varchar, last_name varchar, first_name varchar, birth_date date,
               gender varchar, consultation_id uuid, doctor_name varchar, care_type varchar, label varchar, product_id uuid,
               dose varchar, route varchar, instructions varchar, sessions_planned smallint, interval_hours smallint,
               activated_at timestamptz, sessions_done integer, last_done_at timestamptz, last_not_done_at timestamptz,
               last_not_done_reason varchar, due_at timestamptz, phone varchar, ward_name varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('consultation.care', p_facility_id) or not app.has_permission('consultation.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès à la feuille de soins de cet établissement.' using errcode = '42501';
  end if;
  return query
  select c.id, p.id, p.patient_number, p.last_name, p.first_name, p.birth_date, p.gender, c.consultation_id, d.display_name,
         c.care_type, c.label, c.product_id, c.dose, c.route, c.instructions, c.sessions_planned, c.interval_hours, c.activated_at,
         s.done, s.last_done, n.performed_at, n.not_done_reason,
         coalesce(s.last_done + make_interval(hours => c.interval_hours),
                  greatest(c.activated_at, c.starts_on::timestamp at time zone coalesce(o.timezone, 'Africa/Porto-Novo'))),
         p.phone, w.name
  from public.consultation_cares c
  join public.patients p on p.id = c.patient_id and p.status <> 'DECEASED'
  join public.profiles d on d.id = c.ordered_by
  join public.organizations o on o.id = c.organization_id
  -- Patient hospitalisé : son plan de soins du service peut contenir le même traitement.
  left join lateral (select sv.name from public.admissions a join public.services sv on sv.id = a.service_id
                     where a.patient_id = c.patient_id and a.facility_id = c.facility_id
                       and a.status in ('ADMITTED', 'DISCHARGE_ORDERED') limit 1) w on true
  cross join lateral (select count(*)::integer as done, max(x.performed_at) as last_done from public.consultation_care_sessions x
                      where x.care_id = c.id and x.status = 'RECORDED' and x.outcome = 'DONE') s
  left join lateral (select x.performed_at, x.not_done_reason from public.consultation_care_sessions x
                     where x.care_id = c.id and x.status = 'RECORDED' and x.outcome = 'NOT_DONE'
                       and x.performed_at > coalesce(s.last_done, '-infinity')
                     order by x.performed_at desc limit 1) n on true
  where c.facility_id = p_facility_id and c.organization_id = app.current_organization_id() and c.status = 'ACTIVE'
    and s.done < c.sessions_planned
  -- Les soins oubliés depuis plus d'un mois passent après : ils ne cachent jamais les nouveaux.
  order by (coalesce(s.last_done, c.activated_at) < now() - interval '30 days'), 23, c.id
  limit 1000;
end;
$$;
comment on function public.consultation_care_board is 'Soins prescrits en consultation qui restent à faire (consultation.care).';

-- Produits donnés ces trois derniers jours et notés seulement dans la pharmacie : à rattacher à la séance.
create or replace function public.consultation_unlinked_administrations(p_patient_id uuid, p_facility_id uuid)
returns table (administration_id uuid, product_id uuid, product_name varchar, batch_number varchar, quantity integer,
               administered_at timestamptz, administered_by_name varchar, note varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('consultation.care', p_facility_id) or not app.has_permission('patient.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès à la feuille de soins de cet établissement.' using errcode = '42501';
  end if;
  return query
  select pa.id, p.id, p.name, b.batch_number, pa.quantity, pa.administered_at, pr.display_name, pa.note
  from public.pharmacy_administrations pa
  join public.pharmacy_products p on p.id = pa.product_id
  join public.pharmacy_batches b on b.id = pa.batch_id
  join public.profiles pr on pr.id = pa.administered_by
  where pa.patient_id = p_patient_id and pa.facility_id = p_facility_id and pa.organization_id = app.current_organization_id()
    and pa.status = 'RECORDED' and pa.administered_at > now() - interval '3 days'
    and not app.given_in_emergency(pa.id)
    and not exists (select 1 from public.care_performance_products l
                    join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                    where l.pharmacy_administration_id = pa.id)
  order by pa.administered_at desc
  limit 200;
end;
$$;
comment on function public.consultation_unlinked_administrations is
  'Produits donnés à un patient et notés seulement dans la pharmacie, à rattacher à la feuille de soins (consultation.care).';

revoke all on function public.record_consultation_care(uuid, text, timestamptz, text, text, text, text, jsonb, text, text, uuid),
  public.mark_consultation_care_error(uuid, timestamptz, text), public.stop_consultation_care(uuid, timestamptz, text),
  public.consultation_care_board(uuid), public.consultation_unlinked_administrations(uuid, uuid)
  from public, anon, service_role;
grant execute on function public.record_consultation_care(uuid, text, timestamptz, text, text, text, text, jsonb, text, text, uuid),
  public.mark_consultation_care_error(uuid, timestamptz, text), public.stop_consultation_care(uuid, timestamptz, text),
  public.consultation_care_board(uuid), public.consultation_unlinked_administrations(uuid, uuid)
  to authenticated;
