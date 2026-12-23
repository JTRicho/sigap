-- =============================================================================
-- Hospitalisation (2e tranche : les soins) — note de conception du 23/12/2026.
--   * inpatient_visits : visite du médecin (observations, conduite à tenir) ;
--   * care_orders : soin prescrit (une fois, à heures fixes, toutes les N heures, ou si besoin). Une
--     prescription ne se modifie pas : on l'arrête et on en écrit une autre ;
--   * care_performances : ce que l'infirmier a fait, ou non fait avec un motif. « Prescrit » et
--     « réalisé » restent deux choses distinctes ;
--   * nursing_notes : transmissions d'une équipe à l'autre.
-- Le plan de soins (care_plan) calcule les heures prévues à la lecture : elles ne sont pas
-- enregistrées, donc jamais en contradiction avec un arrêt, une sortie ou un décès.
-- Un médicament donné déduit, dans la même opération, le produit remis par la pharmacie
-- (record_pharmacy_administration, inchangée).
-- Rien ne s'efface : une erreur est signalée par son auteur, avec un motif, puis ressaisie.
-- Principe : un soin réellement donné doit toujours pouvoir être noté. Ce qui s'écarte de la
-- prescription (délai trop court, soin arrêté entre-temps, autre produit…) n'est pas refusé, mais
-- exige une explication (override_reason) et reste visible. Les doses se comptent par médicament
-- (même principe actif) sur tout le séjour, pas par prescription.
-- Ordre des verrous : hospitalisation (partagé), prescription, soin, ligne de pharmacie.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('hospitalization.visit',          'hospitalization', 'visit',          'Noter une visite au patient hospitalisé'),
  ('hospitalization.prescribe_care', 'hospitalization', 'prescribe_care', 'Prescrire et arrêter les soins d''un patient hospitalisé'),
  ('hospitalization.care',           'hospitalization', 'care',           'Réaliser les soins prescrits et écrire les transmissions');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('MEDECIN_GENERALISTE', array['hospitalization.visit', 'hospitalization.prescribe_care']),
  ('CHIRURGIEN',          array['hospitalization.visit', 'hospitalization.prescribe_care']),
  ('GYNECOLOGUE',         array['hospitalization.visit', 'hospitalization.prescribe_care']),
  ('ANESTHESISTE',        array['hospitalization.visit', 'hospitalization.prescribe_care']),
  ('INFIRMIER',           array['hospitalization.care']),
  ('SAGE_FEMME',          array['hospitalization.care'])
) as v (role_code, codes)
join public.roles r on r.code = v.role_code
cross join lateral unnest(v.codes) as c (code)
join public.permissions p on p.code = c.code
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
alter table public.admissions
  add column allergies varchar(500) check (btrim(allergies) <> ''),
  add column time_correction_reason varchar(500);
comment on column public.admissions.allergies is
  'Allergies connues, ou « aucune connue » ; vide = pas renseigné. Rappelées dans le plan de soins.';
comment on column public.admissions.time_correction_reason is 'Motif d''une heure d''installation corrigée (correct_admission_time).';

create table public.inpatient_visits (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  admission_id    uuid          not null,
  visited_at      timestamptz   not null,
  doctor_id       uuid          not null references public.profiles (id),
  observations    varchar(5000) not null check (btrim(observations) <> ''),
  -- Conduite à tenir.
  plan            varchar(2000),
  status          varchar(20)   not null default 'RECORDED' check (status in ('RECORDED', 'ENTERED_IN_ERROR')),
  error_reason    varchar(500),
  error_at        timestamptz,
  client_request_id uuid,
  request_hash    text,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint inpatient_visits_request_unique unique (organization_id, client_request_id),
  constraint inpatient_visits_admission
    foreign key (admission_id, facility_id, organization_id) references public.admissions (id, facility_id, organization_id),
  constraint inpatient_visits_error check ((status = 'ENTERED_IN_ERROR') = (num_nonnulls(error_reason, error_at) = 2))
);
comment on table public.inpatient_visits is 'Visite d''un médecin à un patient hospitalisé (hospitalization.visit).';
create index inpatient_visits_admission_idx on public.inpatient_visits (admission_id, visited_at desc);

create table public.care_orders (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid          not null references public.organizations (id),
  facility_id        uuid          not null,
  admission_id       uuid          not null,
  care_type          varchar(20)   not null
                       check (care_type in ('MEDICATION', 'INFUSION', 'DRESSING', 'MONITORING', 'HYGIENE', 'OTHER')),
  label              varchar(200)  not null check (btrim(label) <> ''),
  -- Médicament ou perfusion : produit de la pharmacie (facultatif), dose et voie.
  product_id         uuid,
  dose               varchar(100),
  route              varchar(50),
  instructions       varchar(1000),
  schedule_type      varchar(20)   not null check (schedule_type in ('ONCE', 'DAILY_TIMES', 'INTERVAL', 'AS_NEEDED')),
  -- DAILY_TIMES : heures locales de chaque jour.
  daily_times        time[],
  -- INTERVAL : toutes les N minutes à partir de start_at (de 5 minutes à 7 jours).
  interval_minutes   integer       check (interval_minutes between 5 and 10080),
  -- AS_NEEDED : dans quel cas, délai minimum entre deux prises et maximum en 24 h.
  as_needed_reason   varchar(200),
  min_interval_minutes integer     check (min_interval_minutes between 5 and 2880),
  max_per_24h        smallint      check (max_per_24h between 1 and 24),
  start_at           timestamptz   not null,
  -- Fin prévue (non comprise) ; vide = jusqu'à l'arrêt ou au départ.
  end_at             timestamptz,
  status             varchar(20)   not null default 'ACTIVE' check (status in ('ACTIVE', 'STOPPED', 'ENTERED_IN_ERROR')),
  prescribed_by      uuid          not null references public.profiles (id),
  stopped_at         timestamptz,
  stopped_by         uuid          references public.profiles (id),
  stop_reason        varchar(500),
  client_request_id  uuid,
  request_hash       text,
  created_at         timestamptz   not null default now(),
  created_by         uuid          default auth.uid(),
  updated_at         timestamptz   not null default now(),
  updated_by         uuid,
  constraint care_orders_same_facility unique (id, facility_id, organization_id),
  constraint care_orders_request_unique unique (organization_id, client_request_id),
  constraint care_orders_admission
    foreign key (admission_id, facility_id, organization_id) references public.admissions (id, facility_id, organization_id),
  constraint care_orders_product
    foreign key (product_id, organization_id) references public.pharmacy_products (id, organization_id),
  constraint care_orders_product_type check (product_id is null or care_type in ('MEDICATION', 'INFUSION')),
  constraint care_orders_dose check (care_type not in ('MEDICATION', 'INFUSION') or btrim(coalesce(dose, '')) <> ''),
  constraint care_orders_period check (end_at is null or end_at > start_at),
  constraint care_orders_schedule check (
    (schedule_type = 'DAILY_TIMES') = (coalesce(cardinality(daily_times), 0) > 0)
    and (schedule_type = 'INTERVAL') = (interval_minutes is not null)
    and (schedule_type = 'AS_NEEDED') = (as_needed_reason is not null)
    and (schedule_type = 'AS_NEEDED' or num_nonnulls(min_interval_minutes, max_per_24h) = 0)
    and (schedule_type <> 'ONCE' or end_at is null)),
  constraint care_orders_stop_coherent
    check ((status = 'ACTIVE') = (num_nonnulls(stopped_at, stopped_by, stop_reason) = 0)
           and num_nonnulls(stopped_at, stopped_by, stop_reason) in (0, 3))
);
comment on table public.care_orders is 'Soin prescrit à un patient hospitalisé (hospitalization.prescribe_care) ; ne se modifie pas, s''arrête.';
create index care_orders_admission_idx on public.care_orders (admission_id, start_at);

create table public.care_performances (
  id                         uuid primary key default gen_random_uuid(),
  organization_id            uuid         not null references public.organizations (id),
  facility_id                uuid         not null,
  care_order_id              uuid         not null,
  -- Heure prévue du plan de soins ; vide pour un soin « si besoin ».
  planned_at                 timestamptz,
  outcome                    varchar(10)  not null check (outcome in ('DONE', 'NOT_DONE')),
  performed_at               timestamptz  not null,
  performed_by               uuid         not null references public.profiles (id),
  -- Motif d'un soin non fait.
  not_done_reason            varchar(500),
  -- Dose réellement donnée (médicament, perfusion) ; valeur relevée (surveillance).
  dose_given                 varchar(100),
  result                     varchar(300),
  -- Provenance du produit : pharmacie (déduit), dotation, flacon déjà entamé, patient ou famille, dehors.
  product_source             varchar(20)
                               check (product_source in ('PHARMACY', 'WARD_STOCK', 'OPENED_CONTAINER', 'PATIENT', 'OUTSIDE')),
  note                       varchar(1000),
  -- Explication d'un écart avec la prescription ; seule chose qui lève un contrôle.
  override_reason            varchar(500),
  -- Donné hors prescription : après un arrêt, sur une prescription erronée, autre produit.
  outside_prescription       boolean      not null default false,
  status                     varchar(20)  not null default 'RECORDED' check (status in ('RECORDED', 'ENTERED_IN_ERROR')),
  error_reason               varchar(500),
  error_at                   timestamptz,
  client_request_id          uuid,
  request_hash               text,
  created_at                 timestamptz  not null default now(),
  created_by                 uuid         default auth.uid(),
  updated_at                 timestamptz  not null default now(),
  updated_by                 uuid,
  constraint care_performances_same_facility unique (id, facility_id, organization_id),
  constraint care_performances_order
    foreign key (care_order_id, facility_id, organization_id) references public.care_orders (id, facility_id, organization_id),
  constraint care_performances_request_unique unique (organization_id, client_request_id),
  constraint care_performances_reason check ((outcome = 'NOT_DONE') = (not_done_reason is not null)),
  constraint care_performances_done_only
    check (outcome = 'DONE' or num_nonnulls(dose_given, result, product_source, override_reason) = 0),
  constraint care_performances_outside check (not outside_prescription or override_reason is not null),
  constraint care_performances_error check ((status = 'ENTERED_IN_ERROR') = (num_nonnulls(error_reason, error_at) = 2))
);
comment on table public.care_performances is 'Soin réalisé, ou non réalisé avec un motif, pour une heure prévue (hospitalization.care).';
-- Une heure prévue n'est faite qu'une fois. Un soin « non fait » peut être fait plus tard : les deux
-- lignes restent.
create unique index care_performances_one_per_time on public.care_performances (care_order_id, planned_at, outcome)
  where status = 'RECORDED' and planned_at is not null;
create index care_performances_order_idx on public.care_performances (care_order_id, performed_at);

-- Produits de la pharmacie utilisés par un soin (plusieurs lots ou lignes possibles).
create table public.care_performance_products (
  id                         uuid primary key default gen_random_uuid(),
  organization_id            uuid        not null references public.organizations (id),
  facility_id                uuid        not null,
  care_performance_id        uuid        not null,
  pharmacy_administration_id uuid        not null references public.pharmacy_administrations (id),
  -- Vrai : administration déjà notée dans la pharmacie, seulement rattachée ici.
  was_linked                 boolean     not null default false,
  created_at                 timestamptz not null default now(),
  created_by                 uuid        default auth.uid(),
  constraint care_performance_products_unique unique (care_performance_id, pharmacy_administration_id),
  constraint care_performance_products_performance
    foreign key (care_performance_id, facility_id, organization_id)
    references public.care_performances (id, facility_id, organization_id)
);
comment on table public.care_performance_products is 'Administrations de la pharmacie rattachées à un soin réalisé.';
create index care_performance_products_administration_idx on public.care_performance_products (pharmacy_administration_id);

create table public.nursing_notes (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  admission_id    uuid          not null,
  noted_at        timestamptz   not null,
  author_id       uuid          not null references public.profiles (id),
  -- Sujet (douleur, pansement, alimentation…).
  topic           varchar(100),
  content         varchar(3000) not null check (btrim(content) <> ''),
  -- À signaler à l'équipe suivante.
  is_important    boolean       not null default false,
  status          varchar(20)   not null default 'RECORDED' check (status in ('RECORDED', 'ENTERED_IN_ERROR')),
  error_reason    varchar(500),
  error_at        timestamptz,
  client_request_id uuid,
  request_hash    text,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint nursing_notes_request_unique unique (organization_id, client_request_id),
  constraint nursing_notes_admission
    foreign key (admission_id, facility_id, organization_id) references public.admissions (id, facility_id, organization_id),
  constraint nursing_notes_error check ((status = 'ENTERED_IN_ERROR') = (num_nonnulls(error_reason, error_at) = 2))
);
comment on table public.nursing_notes is 'Transmission infirmière (hospitalization.care).';
create index nursing_notes_admission_idx on public.nursing_notes (admission_id, noted_at desc);

-- -----------------------------------------------------------------------------
-- Déclencheurs : traçabilité et verrous
-- -----------------------------------------------------------------------------

-- Rien ne s'efface ; après l'enregistrement, seuls l'arrêt d'une prescription et le signalement
-- d'une erreur sont possibles, une seule fois.
create or replace function app.guard_hospital_care()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by'];
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Les données de soins ne s''effacent pas.' using errcode = '22023';
  end if;
  if tg_table_name = 'care_orders' then
    if old.status <> 'ENTERED_IN_ERROR' and new.status <> old.status and new.status <> 'ACTIVE' then
      v_free := v_free || array['status', 'stopped_at', 'stopped_by', 'stop_reason'];
    end if;
  elsif tg_table_name = 'care_performance_products' then
    null;
  elsif old.status = 'RECORDED' and new.status = 'ENTERED_IN_ERROR' then
    v_free := v_free || array['status', 'error_reason', 'error_at'];
  end if;
  if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
    raise exception 'Une donnée de soins enregistrée ne se modifie pas : signalez l''erreur, puis ressaisissez.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_hospital_care() from public;

do $$
declare
  t text;
begin
  foreach t in array array['inpatient_visits', 'care_orders', 'care_performances', 'care_performance_products', 'nursing_notes'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    if t <> 'care_performance_products' then
      execute format('create trigger set_updated_at before update on public.%I
                        for each row execute function app.set_updated_at()', t);
    end if;
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''hospitalization'')', t);
    execute format('create trigger guard_care before update or delete on public.%I
                      for each row execute function app.guard_hospital_care()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_hospital_care()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated
                      using (organization_id = (select app.current_organization_id())
                             and app.has_permission(''hospitalization.view_record'', facility_id))', t || '_select', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger, maintain on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end;
$$;

-- Le produit d'un soin se corrige depuis le plan de soins (mark_care_error), sinon le soin resterait
-- « fait » avec une administration annulée.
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
  return new;
end;
$$;
revoke all on function app.check_care_administration() from public;
create trigger check_care before update on public.pharmacy_administrations
  for each row execute function app.check_care_administration();

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Lit une hospitalisation et la garde en l'état (verrou partagé : ni départ, ni annulation pendant
-- l'écriture). p_late : saisie encore possible dans les 24 h après l'enregistrement du départ (la ligne
-- est ensuite figée : updated_at est cette heure).
create or replace function app.care_admission(p_admission_id uuid, p_permission text, p_denied text, p_late boolean)
returns public.admissions
language plpgsql
set search_path = ''
as $$
declare
  v_row public.admissions;
begin
  select a.* into v_row from public.admissions a
  where a.id = p_admission_id and a.organization_id = app.current_organization_id()
  for share;
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view_record', v_row.facility_id) then
    raise exception 'Cette hospitalisation est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission(p_permission, v_row.facility_id) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  if v_row.status in ('ADMITTED', 'DISCHARGE_ORDERED')
     or (p_late and v_row.status = 'DISCHARGED' and v_row.updated_at > now() - interval '24 hours') then
    return v_row;
  end if;
  if v_row.status = 'DISCHARGED' then
    raise exception 'Ce patient est déjà parti.' using errcode = '22023';
  end if;
  raise exception 'Ce patient n''est pas installé dans un lit.' using errcode = '22023';
end;
$$;
revoke all on function app.care_admission(uuid, text, text, boolean) from public;

-- Fin des soins : départ, ou décès signé.
create or replace function app.care_end(p_admission_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select least(a.discharged_at,
               (select d.died_at from public.discharges d where d.admission_id = a.id and d.status = 'SIGNED'))
  from public.admissions a where a.id = p_admission_id
$$;
revoke all on function app.care_end(uuid) from public;

-- Heure d'une saisie : passée, après l'installation, 48 h en arrière au plus (comptées depuis la fin
-- du séjour s'il est terminé).
create or replace function app.care_time(p_admission public.admissions, p_at timestamptz, p_label text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_at is null then
    return now();
  end if;
  if not isfinite(p_at) or p_at > now() + interval '5 minutes' then
    raise exception '% : l''heure ne peut pas être dans le futur.', p_label using errcode = '22023';
  end if;
  if p_at < least(now(), app.care_end(p_admission.id)) - interval '48 hours' then
    raise exception '% : heure trop ancienne.', p_label using errcode = '22023';
  end if;
  if date_trunc('minute', p_at) < date_trunc('minute', p_admission.admitted_at) then
    raise exception '% : l''heure doit être après l''installation du patient.', p_label using errcode = '22023';
  end if;
  return least(p_at, now());
end;
$$;
revoke all on function app.care_time(public.admissions, timestamptz, text) from public;

-- Envoi rejoué (réseau coupé) : même identifiant et mêmes données = même résultat, sinon refus.
create or replace function app.check_care_replay(p_hash text, p_expected text, p_status text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_hash is distinct from p_expected then
    raise exception 'Cette opération a déjà été enregistrée avec d''autres données. Rechargez la page.' using errcode = '22023';
  end if;
  if p_status = 'ENTERED_IN_ERROR' then
    raise exception 'Cette saisie a déjà été enregistrée, puis signalée comme erronée.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.check_care_replay(text, text, text) from public;

-- Ce qui identifie un médicament : principe actif, sinon produit, sinon libellé écrit (un libellé
-- « gentamicine » rejoint ainsi le principe actif du même nom).
create or replace function app.care_drug_key(p_product_id uuid, p_label text)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select lower(btrim(p.inn)) from public.pharmacy_products p
                   where p.id = p_product_id and btrim(p.inn) <> ''),
                  'product:' || p_product_id::text, lower(btrim(p_label)))
$$;
revoke all on function app.care_drug_key(uuid, text) from public;

-- Heures où un médicament a été donné pendant un séjour : soins faits, selon le produit réellement
-- utilisé (à défaut, le médicament prescrit), et administrations notées directement dans la
-- pharmacie, sauf p_exclude (celles qu'une saisie est en train de rattacher).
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
  where a.id = p_admission_id and pa.status = 'RECORDED' and pa.administered_at >= a.admitted_at
    and pa.administered_at <= coalesce(a.discharged_at, 'infinity') and pa.id <> all (p_exclude)
    and app.care_drug_key(pa.product_id, null) = p_key
    and not exists (select 1 from public.care_performance_products l
                    join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                    where l.pharmacy_administration_id = pa.id)
$$;
revoke all on function app.drug_given_times(uuid, text, uuid[]) from public;

-- Heures des soins faits qui comptent pour une prescription : le médicament sur tout le séjour, ou
-- cette prescription seulement pour un autre soin.
create or replace function app.care_done_times(p_order public.care_orders, p_exclude uuid[] default array[]::uuid[])
returns setof timestamptz
language sql
stable
set search_path = ''
as $$
  select t from app.drug_given_times(p_order.admission_id, app.care_drug_key(p_order.product_id, p_order.label), p_exclude) t
  where p_order.care_type in ('MEDICATION', 'INFUSION')
  union all
  select c.performed_at from public.care_performances c
  where p_order.care_type not in ('MEDICATION', 'INFUSION') and c.care_order_id = p_order.id
    and c.status = 'RECORDED' and c.outcome = 'DONE'
$$;
revoke all on function app.care_done_times(public.care_orders, uuid[]) from public;

-- Écart normal entre deux soins d'une prescription planifiée (vide pour un soin unique).
create or replace function app.care_gap(p_order public.care_orders)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case p_order.schedule_type
           when 'INTERVAL' then make_interval(mins => p_order.interval_minutes)
           when 'DAILY_TIMES' then
             (select min(coalesce(g.next_at, g.first_at + interval '24 hours') - g.at)
              from (select h.at::interval as at, lead(h.at::interval) over (order by h.at) as next_at,
                           min(h.at::interval) over () as first_at
                    from unnest(p_order.daily_times) h (at)) g)
         end
$$;
revoke all on function app.care_gap(public.care_orders) from public;

-- Heures prévues d'une prescription entre p_from (compris) et p_to (non compris). p_as_prescribed :
-- sans tenir compte d'un arrêt, d'un départ ou d'un décès (soin fait un peu en avance, juste avant).
create or replace function app.care_due_times(p_order public.care_orders, p_from timestamptz, p_to timestamptz,
                                              p_as_prescribed boolean default false)
returns setof timestamptz
language sql
stable
set search_path = ''
as $$
  with bounds as (
    select greatest(p_from, p_order.start_at) as lo,
           -- least ignore les bornes vides.
           least(p_to, p_order.end_at,
                 case when not p_as_prescribed then least(p_order.stopped_at, app.care_end(p_order.admission_id)) end) as hi,
           (select o.timezone from public.organizations o where o.id = p_order.organization_id) as tz
  )
  select t.at
  from bounds b
  cross join lateral (
    select p_order.start_at as at where p_order.schedule_type = 'ONCE'
    union all
    select p_order.start_at + make_interval(mins => (n * p_order.interval_minutes)::int)
    from generate_series(
           ceil(extract(epoch from b.lo - p_order.start_at) / (p_order.interval_minutes * 60.0))::bigint,
           floor(extract(epoch from b.hi - p_order.start_at) / (p_order.interval_minutes * 60.0))::bigint) n
    where p_order.schedule_type = 'INTERVAL'
    union all
    select (d.day::date + h.at) at time zone b.tz
    from generate_series((b.lo at time zone b.tz)::date::timestamp, (b.hi at time zone b.tz)::date::timestamp,
                         interval '1 day') d (day)
    cross join unnest(p_order.daily_times) h (at)
    where p_order.schedule_type = 'DAILY_TIMES'
  ) t
  where (p_as_prescribed or p_order.status <> 'ENTERED_IN_ERROR') and t.at >= b.lo and t.at < b.hi
$$;
revoke all on function app.care_due_times(public.care_orders, timestamptz, timestamptz, boolean) from public;

-- Une installation ne s'annule plus une fois que des soins sont notés (complète la 1re tranche).
create or replace function app.admission_cancel_blocker(p_admission_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
           when exists (select 1 from public.discharges d where d.admission_id = p_admission_id)
             then 'Un compte rendu de sortie a déjà été signé pour cette hospitalisation.'
           when exists (select 1 from public.admissions a join public.patients p on p.id = a.patient_id
                        where a.id = p_admission_id and p.status = 'DECEASED')
             then 'Ce patient est enregistré comme décédé : le médecin signe la sortie.'
           when exists (select 1 from public.inpatient_visits v
                        where v.admission_id = p_admission_id and v.status = 'RECORDED')
             or exists (select 1 from public.care_orders c
                        where c.admission_id = p_admission_id and c.status <> 'ENTERED_IN_ERROR')
             or exists (select 1 from public.care_performances p join public.care_orders c on c.id = p.care_order_id
                        where c.admission_id = p_admission_id and p.status = 'RECORDED')
             or exists (select 1 from public.nursing_notes n
                        where n.admission_id = p_admission_id and n.status = 'RECORDED')
             then 'Des visites, des soins ou des transmissions sont déjà notés pour ce séjour. S''ils sont faux, leurs auteurs signalent d''abord l''erreur.'
         end
$$;

-- -----------------------------------------------------------------------------
-- Visites du médecin
-- -----------------------------------------------------------------------------
create or replace function public.record_inpatient_visit(p_admission_id uuid, p_observations text, p_plan text default null,
                                                         p_visited_at timestamptz default null,
                                                         p_request_id uuid default null)
returns public.inpatient_visits
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_adm public.admissions;
  v_obs text := app.optional_text(p_observations, 5000, 'Observations');
  v_row public.inpatient_visits;
  v_hash text := md5(jsonb_build_array(auth.uid(), p_admission_id, p_observations, p_plan, p_visited_at)::text);
begin
  v_adm := app.care_admission(p_admission_id, 'hospitalization.visit', 'Seul un médecin note une visite.', true);
  -- Le constat d'un décès est une visite ; après le départ, il n'y en a plus.
  if app.care_end(v_adm.id) is not null and p_visited_at is null then
    raise exception 'Indiquez l''heure de la visite.' using errcode = '22023';
  end if;
  if p_visited_at > v_adm.discharged_at then
    raise exception 'Heure de la visite : le patient était déjà parti.' using errcode = '22023';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('inpatient_visits:' || p_request_id::text, 0));
    select t.* into v_row from public.inpatient_visits t where t.organization_id = v_adm.organization_id and t.client_request_id = p_request_id;
    if found then
      perform app.check_care_replay(v_row.request_hash, v_hash, v_row.status);
      return v_row;
    end if;
  end if;
  if v_obs is null then
    raise exception 'Écrivez vos observations.' using errcode = '22023';
  end if;
  insert into public.inpatient_visits (organization_id, facility_id, admission_id, visited_at, doctor_id, observations, plan,
                                       client_request_id, request_hash)
  values (v_adm.organization_id, v_adm.facility_id, v_adm.id, app.care_time(v_adm, p_visited_at, 'Heure de la visite'),
          auth.uid(), v_obs, app.optional_text(p_plan, 2000, 'Conduite à tenir'), p_request_id, v_hash)
  returning * into v_row;
  perform app.emit_event('admission.visited', 'inpatient_visit', v_row.id, v_row.facility_id,
                         jsonb_build_object('admission_id', v_adm.id));
  return v_row;
end;
$$;
comment on function public.record_inpatient_visit is 'Note une visite du médecin (hospitalization.visit).';

-- -----------------------------------------------------------------------------
-- Transmissions
-- -----------------------------------------------------------------------------
create or replace function public.record_nursing_note(p_admission_id uuid, p_content text, p_topic text default null,
                                                      p_is_important boolean default false, p_noted_at timestamptz default null,
                                                         p_request_id uuid default null)
returns public.nursing_notes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_adm     public.admissions;
  v_content text := app.optional_text(p_content, 3000, 'Transmission');
  v_row     public.nursing_notes;
  v_hash text := md5(jsonb_build_array(auth.uid(), p_admission_id, p_content, p_topic, p_is_important, p_noted_at)::text);
begin
  v_adm := app.care_admission(p_admission_id, 'hospitalization.care',
                              'Vous n''avez pas le droit d''écrire une transmission.', true);
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('nursing_notes:' || p_request_id::text, 0));
    select t.* into v_row from public.nursing_notes t where t.organization_id = v_adm.organization_id and t.client_request_id = p_request_id;
    if found then
      perform app.check_care_replay(v_row.request_hash, v_hash, v_row.status);
      return v_row;
    end if;
  end if;
  if v_content is null then
    raise exception 'Écrivez la transmission.' using errcode = '22023';
  end if;
  insert into public.nursing_notes (organization_id, facility_id, admission_id, noted_at, author_id, topic, content, is_important,
                                    client_request_id, request_hash)
  values (v_adm.organization_id, v_adm.facility_id, v_adm.id, app.care_time(v_adm, p_noted_at, 'Heure de la transmission'),
          auth.uid(), app.optional_text(p_topic, 100, 'Sujet'), v_content, coalesce(p_is_important, false), p_request_id, v_hash)
  returning * into v_row;
  perform app.emit_event('nursing_note.recorded', 'nursing_note', v_row.id, v_row.facility_id,
                         jsonb_build_object('admission_id', v_adm.id));
  return v_row;
end;
$$;
comment on function public.record_nursing_note is 'Écrit une transmission infirmière (hospitalization.care).';

-- -----------------------------------------------------------------------------
-- Prescriptions de soins
-- -----------------------------------------------------------------------------
create or replace function public.prescribe_care(
  p_admission_id       uuid,
  p_care_type          text,
  p_label              text,
  p_schedule_type      text,
  p_start_at           timestamptz default null,
  p_end_at             timestamptz default null,
  p_daily_times        time[]      default null,
  p_interval_minutes   integer     default null,
  p_as_needed_reason   text        default null,
  p_min_interval_minutes integer   default null,
  p_max_per_24h        integer     default null,
  p_product_id         uuid        default null,
  p_dose               text        default null,
  p_route              text        default null,
  p_instructions       text        default null,
  p_request_id         uuid        default null,
  p_confirm_duplicate  boolean     default false
)
returns public.care_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_adm     public.admissions;
  v_label   text := app.optional_text(p_label, 200, 'Soin');
  v_dose    text := app.optional_text(p_dose, 100, 'Dose');
  v_case    text := app.optional_text(p_as_needed_reason, 200, 'Dans quel cas');
  -- À la minute : c'est l'heure que l'écran renvoie pour noter le soin.
  v_start   timestamptz := date_trunc('minute', coalesce(p_start_at, now()));
  v_end     timestamptz := date_trunc('minute', p_end_at);
  v_times   time[];
  v_drug    boolean := coalesce(p_care_type in ('MEDICATION', 'INFUSION'), false);
  v_now     timestamptz;
  v_last    timestamptz;
  v_late    boolean;
  v_dead    boolean;
  v_key     text;
  v_hash    text := md5(jsonb_build_array(auth.uid(), p_admission_id, p_care_type, p_label, p_schedule_type, p_start_at,
                                          p_end_at, p_daily_times, p_interval_minutes, p_as_needed_reason,
                                          p_min_interval_minutes, p_max_per_24h, p_product_id, p_dose, p_route,
                                          p_instructions)::text);
  v_row     public.care_orders;
begin
  v_adm := app.care_admission(p_admission_id, 'hospitalization.prescribe_care', 'Seul un médecin prescrit un soin.', true);
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('care_order:' || p_request_id::text, 0));
    select c.* into v_row from public.care_orders c
    where c.organization_id = v_adm.organization_id and c.client_request_id = p_request_id;
    if found then
      perform app.check_care_replay(v_row.request_hash, v_hash, v_row.status);
      return v_row;
    end if;
  end if;
  -- Patient parti ou décédé : seulement un ordre donné oralement avant, écrit après coup, pour un soin
  -- unique déjà passé.
  select p.status = 'DECEASED' into v_dead from public.patients p where p.id = v_adm.patient_id;
  v_late := v_dead or v_adm.status = 'DISCHARGED';
  if v_late then
    if p_schedule_type is distinct from 'ONCE' or p_start_at is null
       or p_start_at > least(now(), app.care_end(v_adm.id)) then
      raise exception '% : seul un soin unique, déjà donné sur votre ordre oral, peut encore être prescrit, avec son heure.',
        case when v_dead then 'Ce patient est enregistré comme décédé' else 'Ce patient est déjà parti' end
        using errcode = '22023';
    end if;
  end if;
  if p_care_type is null or p_care_type not in ('MEDICATION', 'INFUSION', 'DRESSING', 'MONITORING', 'HYGIENE', 'OTHER') then
    raise exception 'Choisissez le type de soin.' using errcode = '22023';
  end if;
  if v_label is null then
    raise exception 'Indiquez le soin à faire.' using errcode = '22023';
  end if;
  if v_drug and v_dose is null then
    raise exception 'Indiquez la dose.' using errcode = '22023';
  end if;
  if p_product_id is not null then
    if not v_drug then
      raise exception 'Un produit ne se choisit que pour un médicament ou une perfusion.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.pharmacy_products p
                   where p.id = p_product_id and p.organization_id = v_adm.organization_id
                     and p.category = 'MEDICATION' and p.status = 'ACTIVE') then
      raise exception 'Choisissez un médicament actif de la pharmacie.' using errcode = '22023';
    end if;
  end if;

  if v_start < date_trunc('minute', v_adm.admitted_at)
     or v_start < least(now(), app.care_end(v_adm.id)) - interval '48 hours' then
    raise exception 'Début : pas avant l''installation du patient, ni il y a plus de 48 heures.' using errcode = '22023';
  end if;
  if v_start > now() + interval '30 days' then
    raise exception 'Début : 30 jours au plus à l''avance.' using errcode = '22023';
  end if;
  if v_end <= v_start or v_end > v_start + interval '90 days' then
    raise exception 'Fin : après le début, 90 jours au plus.' using errcode = '22023';
  end if;
  case coalesce(p_schedule_type, '')
    when 'ONCE' then
      v_end := null;
    when 'DAILY_TIMES' then
      select array_agg(distinct date_trunc('minute', t)::time order by date_trunc('minute', t)::time) into v_times
      from unnest(p_daily_times) t where t is not null;
      if coalesce(cardinality(v_times), 0) not between 1 and 12 then
        raise exception 'Indiquez de 1 à 12 heures par jour.' using errcode = '22023';
      end if;
    when 'INTERVAL' then
      if p_interval_minutes is null or p_interval_minutes not between 5 and 10080 then
        raise exception 'Indiquez l''intervalle, de 5 minutes à 7 jours.' using errcode = '22023';
      end if;
      if p_interval_minutes < 60 and (v_end is null or v_end > v_start + interval '24 hours') then
        raise exception 'Soin plus d''une fois par heure : indiquez la fin, dans les 24 heures.' using errcode = '22023';
      end if;
    when 'AS_NEEDED' then
      if v_case is null then
        raise exception 'Indiquez dans quel cas faire ce soin.' using errcode = '22023';
      end if;
      if p_min_interval_minutes not between 5 and 2880 or p_max_per_24h not between 1 and 24 then
        raise exception 'Délai minimum de 5 minutes à 48 heures, maximum de 1 à 24 fois en 24 heures.' using errcode = '22023';
      end if;
      if v_drug and p_min_interval_minutes is null then
        raise exception 'Médicament si besoin : indiquez le délai minimum entre deux prises.'
          using errcode = '22023';
      end if;
    else
      raise exception 'Choisissez quand faire le soin.' using errcode = '22023';
  end case;

  -- Même médicament déjà prescrit ou donné récemment (prescription changée, deux médecins) : confirmer.
  if v_drug and not v_late and not coalesce(p_confirm_duplicate, false) then
    -- Les prescriptions du séjour passent l'une après l'autre.
    perform pg_advisory_xact_lock(hashtextextended('care_order_admission:' || v_adm.id::text, 0));
    v_now := clock_timestamp();
    v_key := app.care_drug_key(p_product_id, v_label);
    select max(t) into v_last from app.drug_given_times(v_adm.id, v_key) t where t > v_now - interval '24 hours';
    if v_last is not null or exists (
         select 1 from public.care_orders c
         where c.admission_id = v_adm.id and c.status = 'ACTIVE' and c.care_type in ('MEDICATION', 'INFUSION')
           and app.care_drug_key(c.product_id, c.label) = v_key and coalesce(c.end_at > v_now, true)
           and (c.schedule_type <> 'ONCE' or not exists (
                  select 1 from public.care_performances p where p.care_order_id = c.id and p.status = 'RECORDED'))) then
      raise exception 'Ce médicament est déjà prescrit ou donné pendant ce séjour%. Vérifiez, puis confirmez.',
        coalesce(' (dernière dose le ' || to_char(v_last at time zone (select o.timezone from public.organizations o
                                                                       where o.id = v_adm.organization_id),
                                                  'DD/MM à HH24:MI') || ')', '')
        using errcode = '22023', hint = 'CONFIRM_DUPLICATE';
    end if;
  end if;

  insert into public.care_orders (organization_id, facility_id, admission_id, care_type, label, product_id, dose, route,
                                  instructions, schedule_type, daily_times, interval_minutes, as_needed_reason,
                                  min_interval_minutes, max_per_24h, start_at, end_at, prescribed_by, client_request_id,
                                  request_hash)
  values (v_adm.organization_id, v_adm.facility_id, v_adm.id, p_care_type, v_label, p_product_id, v_dose,
          app.optional_text(p_route, 50, 'Voie'), app.optional_text(p_instructions, 1000, 'Consignes'), p_schedule_type,
          v_times, case when p_schedule_type = 'INTERVAL' then p_interval_minutes end,
          case when p_schedule_type = 'AS_NEEDED' then v_case end,
          case when p_schedule_type = 'AS_NEEDED' then p_min_interval_minutes end,
          case when p_schedule_type = 'AS_NEEDED' then p_max_per_24h end,
          v_start, v_end, auth.uid(), p_request_id, v_hash)
  returning * into v_row;
  if p_schedule_type = 'DAILY_TIMES' and v_end is not null
     and not exists (select 1 from app.care_due_times(v_row, v_start, v_end)) then
    raise exception 'Aucune heure prévue entre le début et la fin.' using errcode = '22023';
  end if;
  perform app.emit_event('care_order.prescribed', 'care_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('admission_id', v_adm.id));
  return v_row;
end;
$$;
comment on function public.prescribe_care is 'Prescrit un soin à un patient hospitalisé (hospitalization.prescribe_care).';

-- stop_care_order : arrête une prescription maintenant ; les heures suivantes disparaissent du plan.
-- p_entered_in_error : prescription écrite par erreur (mauvais patient…), par son auteur, seulement
-- si aucun soin n'a été noté.
create or replace function public.stop_care_order(p_order_id uuid, p_expected_updated_at timestamptz, p_reason text,
                                                  p_entered_in_error boolean default false)
returns public.care_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.care_orders;
  v_reason text;
begin
  select c.* into v_row from public.care_orders c
  where c.id = p_order_id and c.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette prescription est introuvable.' using errcode = 'P0002';
  end if;
  perform app.care_admission(v_row.admission_id, 'hospitalization.prescribe_care', 'Seul un médecin arrête un soin.', true);
  select c.* into v_row from public.care_orders c where c.id = p_order_id for update;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette prescription a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  v_reason := app.hospitalization_reason(p_reason);
  if coalesce(p_entered_in_error, false) then
    if v_row.prescribed_by <> auth.uid() then
      raise exception 'Seul le médecin qui l''a écrite signale une prescription erronée. Vous pouvez l''arrêter.'
        using errcode = '42501';
    end if;
    if v_row.status = 'ENTERED_IN_ERROR' then
      raise exception 'Cette prescription est déjà signalée comme erronée.' using errcode = '22023';
    end if;
    if exists (select 1 from public.care_performances p where p.care_order_id = v_row.id and p.status = 'RECORDED') then
      raise exception 'Des soins ont été notés pour cette prescription : arrêtez-la.' using errcode = '22023';
    end if;
  elsif v_row.status <> 'ACTIVE' then
    raise exception 'Cette prescription est déjà arrêtée.' using errcode = '22023';
  end if;
  update public.care_orders
  set status = case when coalesce(p_entered_in_error, false) then 'ENTERED_IN_ERROR' else 'STOPPED' end,
      stopped_at = now(), stopped_by = auth.uid(), stop_reason = v_reason
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('care_order.stopped', 'care_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('admission_id', v_row.admission_id));
  return v_row;
end;
$$;
comment on function public.stop_care_order is 'Arrête une prescription de soin, ou la signale erronée (hospitalization.prescribe_care).';

-- -----------------------------------------------------------------------------
-- Soins réalisés
-- -----------------------------------------------------------------------------

-- perform_care : l'infirmier note un soin fait ou non fait.
--   * soin planifié : p_planned_at est une heure du plan ; « si besoin » : pas d'heure prévue ;
--   * p_products : produits de la pharmacie, [{"item_id", "quantity", "batch_id"}] à déduire, ou
--     [{"administration_id"}] déjà notés dans la pharmacie, à rattacher sans déduire de nouveau ;
--   * p_override_reason : explication obligatoire dès que le soin s'écarte de la prescription.
create or replace function public.perform_care(
  p_order_id        uuid,
  p_outcome         text,
  p_planned_at      timestamptz default null,
  p_performed_at    timestamptz default null,
  p_not_done_reason text        default null,
  p_dose_given      text        default null,
  p_result          text        default null,
  p_product_source  text        default null,
  p_note            text        default null,
  p_override_reason text        default null,
  p_products        jsonb       default null,
  p_request_id      uuid        default null
)
returns public.care_performances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order    public.care_orders;
  v_adm      public.admissions;
  v_end      timestamptz;
  v_at       timestamptz := now();
  v_done     boolean := coalesce(p_outcome = 'DONE', false);
  v_drug     boolean;
  v_reason   text := app.optional_text(p_not_done_reason, 500, 'Motif');
  v_dose     text := app.optional_text(p_dose_given, 100, 'Dose donnée');
  v_result   text := app.optional_text(p_result, 300, 'Résultat');
  v_note     text := app.optional_text(p_note, 1000, 'Remarque');
  v_override text := app.optional_text(p_override_reason, 500, 'Explication');
  v_source   text := p_product_source;
  v_products jsonb := coalesce(nullif(p_products, 'null'::jsonb), '[]'::jsonb);
  v_gap      interval;
  v_outside  boolean := false;
  -- Écarts avec la prescription, à expliquer.
  v_issues   text[] := array[]::text[];
  -- Autres doses (sans les administrations que cette saisie rattache).
  v_times    timestamptz[];
  v_first    timestamptz;
  v_last     timestamptz;
  v_line     jsonb;
  v_given    public.pharmacy_products;
  v_key      text;
  v_exact    boolean := false;
  v_same     boolean := false;
  v_admin    public.pharmacy_administrations;
  v_admins   uuid[] := array[]::uuid[];
  v_linked   uuid[] := array[]::uuid[];
  v_hash     text := md5(jsonb_build_array(auth.uid(), p_order_id, p_outcome, p_planned_at, p_performed_at,
                                           p_not_done_reason, p_dose_given, p_result, p_product_source, p_note,
                                           p_override_reason, p_products)::text);
  v_row      public.care_performances;
begin
  select c.* into v_order from public.care_orders c
  where c.id = p_order_id and c.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  v_adm := app.care_admission(v_order.admission_id, 'hospitalization.care',
                              'Vous n''avez pas le droit de noter un soin.', true);
  -- Les soins d'un même séjour se notent l'un après l'autre : deux prescriptions du même médicament
  -- ne contournent pas le délai entre deux doses.
  perform pg_advisory_xact_lock(hashtextextended('care_performance_admission:' || v_adm.id::text, 0));
  select c.* into v_order from public.care_orders c where c.id = p_order_id for update;
  if p_request_id is not null then
    select c.* into v_row from public.care_performances c
    where c.organization_id = v_order.organization_id and c.client_request_id = p_request_id;
    if found then
      perform app.check_care_replay(v_row.request_hash, v_hash, v_row.status);
      return v_row;
    end if;
  end if;

  v_drug := v_order.care_type in ('MEDICATION', 'INFUSION');
  v_end := app.care_end(v_adm.id);
  if p_outcome is null or p_outcome not in ('DONE', 'NOT_DONE') then
    raise exception 'Indiquez si le soin est fait ou non fait.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_products) <> 'array' or jsonb_array_length(v_products) > 10 then
    raise exception 'Produits utilisés : 10 au plus.' using errcode = '22023';
  end if;

  -- Heure prévue ---------------------------------------------------------------------------
  if v_order.schedule_type = 'AS_NEEDED' then
    if p_planned_at is not null then
      raise exception 'Un soin « si besoin » n''a pas d''heure prévue.' using errcode = '22023';
    end if;
    if not v_done then
      raise exception 'Un soin « si besoin » ne se note que s''il est fait.' using errcode = '22023';
    end if;
  else
    if p_planned_at is null or not isfinite(p_planned_at) or p_planned_at < v_order.start_at then
      raise exception 'Cette heure n''est pas prévue dans le plan de soins. Rechargez-le.' using errcode = '22023';
    end if;
    if p_planned_at > now() + interval '4 hours' then
      raise exception 'Ce soin est prévu dans plus de 4 heures.' using errcode = '22023';
    end if;
    if not exists (select 1 from app.care_due_times(v_order, p_planned_at, p_planned_at + interval '1 second', v_done) t
                   where t = p_planned_at) then
      raise exception 'Cette heure n''est pas (ou plus) prévue dans le plan de soins. Rechargez-le.' using errcode = '22023';
    end if;
    if exists (select 1 from public.care_performances c
               where c.care_order_id = v_order.id and c.planned_at = p_planned_at and c.status = 'RECORDED'
                 and (c.outcome = 'DONE' or not v_done)) then
      raise exception 'Ce soin a déjà été noté pour cette heure. Rechargez le plan de soins.' using errcode = '40001';
    end if;
  end if;

  if not v_done then
    if v_reason is null then
      raise exception 'Indiquez pourquoi le soin n''est pas fait.' using errcode = '22023';
    end if;
    if jsonb_array_length(v_products) > 0 then
      raise exception 'Un soin non fait n''utilise pas de produit.' using errcode = '22023';
    end if;
    v_dose := null; v_result := null; v_source := null; v_override := null;
  else
    v_reason := null;
    -- Heure réelle ---------------------------------------------------------------------------
    -- Administration déjà notée dans la pharmacie : c'est son heure qui compte.
    select coalesce(array_agg(distinct x.id), array[]::uuid[]) into v_linked
    from (select app.json_uuid(l.value, 'administration_id', 'Administration') as id from jsonb_array_elements(v_products) l) x
    where x.id is not null;
    select min(a.administered_at), max(a.administered_at) into v_first, v_last from public.pharmacy_administrations a
    where a.id = any (v_linked) and a.patient_id = v_adm.patient_id and a.facility_id = v_adm.facility_id;
    if v_last - v_first > interval '30 minutes' then
      raise exception 'Ces administrations sont deux doses différentes : rattachez-les séparément.' using errcode = '22023';
    end if;
    if v_first is null and p_performed_at is null and (v_end is not null or p_planned_at < now() - interval '1 hour') then
      raise exception 'Indiquez l''heure à laquelle le soin a été fait.' using errcode = '22023';
    end if;
    v_at := app.care_time(v_adm, coalesce(v_first, p_performed_at), 'Heure du soin');
    if v_at > v_adm.discharged_at then
      raise exception 'Heure du soin : le patient était déjà parti.' using errcode = '22023';
    end if;
    -- Après un décès : seulement la toilette et les autres soins du corps.
    if v_at > v_end and v_order.care_type not in ('HYGIENE', 'OTHER') then
      raise exception 'Heure du soin : après l''heure du décès.' using errcode = '22023';
    end if;
    if v_end is null and v_order.care_type not in ('HYGIENE', 'OTHER')
       and exists (select 1 from public.patients p where p.id = v_adm.patient_id and p.status = 'DECEASED') then
      v_issues := v_issues || 'le patient est enregistré comme décédé'::text;
    end if;

    -- Dose, valeur, provenance ---------------------------------------------------------------
    if v_drug and v_dose is null then
      raise exception 'Indiquez la dose donnée.' using errcode = '22023';
    end if;
    if v_order.care_type = 'MONITORING' and v_result is null then
      raise exception 'Indiquez le résultat relevé.' using errcode = '22023';
    end if;
    if jsonb_array_length(v_products) > 0 then
      v_source := 'PHARMACY';
    elsif v_source = 'PHARMACY' then
      raise exception 'Choisissez le produit remis par la pharmacie.' using errcode = '22023';
    elsif v_source is not null and v_source not in ('WARD_STOCK', 'OPENED_CONTAINER', 'PATIENT', 'OUTSIDE') then
      raise exception 'Provenance inconnue.' using errcode = '22023';
    elsif v_drug and v_source is null then
      raise exception 'Choisissez le produit remis par la pharmacie, ou indiquez la provenance du médicament.'
        using errcode = '22023';
    end if;

    -- Écarts avec la prescription --------------------------------------------------------------
    if v_order.status = 'ENTERED_IN_ERROR' then
      v_outside := true;
      v_issues := v_issues || 'la prescription a été signalée comme erronée'::text;
    elsif date_trunc('minute', v_at) > v_order.stopped_at then
      v_outside := true;
      v_issues := v_issues || 'le médecin avait arrêté ce soin'::text;
    end if;
    v_gap := app.care_gap(v_order);
    v_times := array(select t from app.care_done_times(v_order, v_linked) t);
    if v_order.schedule_type = 'AS_NEEDED' then
      if date_trunc('minute', v_at) < v_order.start_at or v_at >= v_order.end_at then
        v_outside := true;
        v_issues := v_issues || 'cette heure est en dehors de la période prescrite'::text;
      end if;
      if exists (select 1 from unnest(v_times) t
                 where t > v_at - make_interval(mins => v_order.min_interval_minutes)
                   and t < v_at + make_interval(mins => v_order.min_interval_minutes)) then
        v_issues := v_issues || 'le délai minimum entre deux prises n''est pas respecté'::text;
      end if;
      -- Toute période de 24 heures qui contient cette heure.
      if exists (select 1 from (select v_at as e union all
                                select t from unnest(v_times) t where t > v_at and t < v_at + interval '24 hours') w
                 where (select count(*) from unnest(v_times) t
                        where t > w.e - interval '24 hours' and t <= w.e) >= v_order.max_per_24h) then
        v_issues := v_issues || 'le maximum prescrit en 24 heures est dépassé'::text;
      end if;
    else
      if p_planned_at - v_at > least(interval '4 hours', v_gap / 2)
         or (v_drug and abs(extract(epoch from v_at - p_planned_at)) > 7200) then
        v_issues := v_issues || 'l''heure du soin est loin de l''heure prévue'::text;
      end if;
      if v_drug and exists (select 1 from unnest(v_times) t
                            where t > v_at - coalesce(v_gap / 2, interval '1 hour')
                              and t < v_at + coalesce(v_gap / 2, interval '1 hour')) then
        v_issues := v_issues || 'une dose du même médicament a été donnée peu avant ou peu après'::text;
      end if;
    end if;

    -- Produits de la pharmacie -----------------------------------------------------------------
    v_key := app.care_drug_key(v_order.product_id, v_order.label);
    -- Toujours dans le même ordre : deux saisies simultanées ne se bloquent pas l'une l'autre.
    for v_line in select l.value from jsonb_array_elements(v_products) l
                  order by l.value ->> 'administration_id', l.value ->> 'item_id', l.value ->> 'batch_id' loop
      if app.json_uuid(v_line, 'administration_id', 'Administration') is not null then
        select a.* into v_admin from public.pharmacy_administrations a
        where a.id = app.json_uuid(v_line, 'administration_id', 'Administration')
          and a.patient_id = v_adm.patient_id and a.facility_id = v_adm.facility_id
        for update;
        if not found or v_admin.id = any (v_admins) or v_admin.status <> 'RECORDED' or v_admin.administered_at < v_adm.admitted_at
           or exists (select 1 from public.care_performance_products l
                      join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                      where l.pharmacy_administration_id = v_admin.id) then
          raise exception 'Cette administration n''est pas disponible pour ce soin. Rechargez la page.' using errcode = '22023';
        end if;
      else
        if not exists (select 1 from public.pharmacy_request_items i
                       join public.pharmacy_requests r on r.id = i.request_id and r.facility_id = v_adm.facility_id
                       where i.id = app.json_uuid(v_line, 'item_id', 'Produit') and i.organization_id = v_adm.organization_id) then
          raise exception 'Ce produit n''a pas été remis dans cet établissement.' using errcode = '22023';
        end if;
        if coalesce(v_line ->> 'quantity', '') !~ '^[0-9]{1,6}$' then
          raise exception 'Quantité administrée : au moins 1.' using errcode = '22023';
        end if;
        v_admin := public.record_pharmacy_administration(
          p_request_item_id => app.json_uuid(v_line, 'item_id', 'Produit'), p_quantity => (v_line ->> 'quantity')::integer,
          p_patient_id => v_adm.patient_id, p_administered_at => v_at,
          p_batch_id => app.json_uuid(v_line, 'batch_id', 'Lot'));
      end if;
      v_admins := v_admins || v_admin.id;
      select p.* into v_given from public.pharmacy_products p where p.id = v_admin.product_id;
      v_exact := v_exact or v_given.id = v_order.product_id;
      v_same := v_same or app.care_drug_key(v_given.id, null) = v_key;
    end loop;
    if v_drug and jsonb_array_length(v_products) > 0 and not v_exact then
      if v_order.product_id is null then
        v_issues := v_issues || 'le médecin n''a pas choisi de produit précis, vérifiez que c''est le bon'::text;
      elsif v_same then
        v_issues := v_issues || 'le produit est différent du produit prescrit (même principe actif)'::text;
      else
        v_outside := true;
        v_issues := v_issues || 'ce produit n''est pas celui qui est prescrit'::text;
      end if;
    end if;

    if cardinality(v_issues) > 0 and v_override is null then
      raise exception 'Attention : %. Si le soin a bien été donné, expliquez pourquoi et prévenez le médecin.',
        array_to_string(v_issues, ' ; ') using errcode = '22023', hint = 'OVERRIDE_REASON';
    end if;
  end if;

  insert into public.care_performances (organization_id, facility_id, care_order_id, planned_at, outcome, performed_at,
                                        performed_by, not_done_reason, dose_given, result, product_source, note,
                                        override_reason, outside_prescription, client_request_id, request_hash)
  values (v_order.organization_id, v_order.facility_id, v_order.id, p_planned_at, p_outcome, v_at, auth.uid(), v_reason,
          v_dose, v_result, v_source, v_note, v_override, v_outside, p_request_id, v_hash)
  returning * into v_row;
  insert into public.care_performance_products (organization_id, facility_id, care_performance_id,
                                                pharmacy_administration_id, was_linked)
  select v_row.organization_id, v_row.facility_id, v_row.id, x, x = any (v_linked) from unnest(v_admins) x;
  perform app.emit_event('care.' || case when v_done then 'performed' else 'not_performed' end, 'care_performance',
                         v_row.id, v_row.facility_id, jsonb_build_object('admission_id', v_adm.id));
  return v_row;
end;
$$;
comment on function public.perform_care is
  'Note un soin fait ou non fait (hospitalization.care) ; déduit les produits remis par la pharmacie.';

-- -----------------------------------------------------------------------------
-- Signalement d'une erreur, par l'auteur
-- -----------------------------------------------------------------------------

-- mark_care_error : visite (VISIT), transmission (NOTE) ou soin (PERFORMANCE) saisi par erreur. Pour un
-- soin, les produits déduits redeviennent disponibles au service et l'heure prévue est de nouveau à
-- faire ; une administration seulement rattachée reste notée dans la pharmacie.
create or replace function public.mark_care_error(p_kind text, p_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table    text := case p_kind when 'VISIT' then 'inpatient_visits' when 'NOTE' then 'nursing_notes'
                                 when 'PERFORMANCE' then 'care_performances' end;
  v_author   text := case p_kind when 'VISIT' then 'doctor_id' when 'NOTE' then 'author_id' else 'performed_by' end;
  v_reason   text;
  v_row      jsonb;
  v_facility uuid;
  v_admin    record;
begin
  if v_table is null then
    raise exception 'Type de saisie inconnu.' using errcode = '22023';
  end if;
  execute format('select to_jsonb(t) from public.%I t where t.id = $1 and t.organization_id = app.current_organization_id()
                    for update', v_table) into v_row using p_id;
  v_facility := (v_row ->> 'facility_id')::uuid;
  if v_row is null or v_facility not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view_record', v_facility) then
    raise exception 'Cette saisie est introuvable.' using errcode = 'P0002';
  end if;
  if (v_row ->> v_author)::uuid is distinct from auth.uid() then
    raise exception 'Seul l''auteur d''une saisie signale qu''elle est erronée.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or (v_row ->> 'updated_at')::timestamptz <> p_expected_updated_at then
    raise exception 'Cette saisie a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row ->> 'status' <> 'RECORDED' then
    raise exception 'Cette saisie est déjà signalée comme erronée.' using errcode = '22023';
  end if;
  v_reason := app.hospitalization_reason(p_reason, 300);
  execute format('update public.%I set status = ''ENTERED_IN_ERROR'', error_reason = $2, error_at = now() where id = $1',
                 v_table) using p_id, v_reason;
  if p_kind = 'PERFORMANCE' then
    for v_admin in
      select a.id, a.updated_at from public.care_performance_products l
      join public.pharmacy_administrations a on a.id = l.pharmacy_administration_id and a.status = 'RECORDED'
      where l.care_performance_id = p_id and not l.was_linked
      order by a.request_item_id, a.id
    loop
      perform public.mark_pharmacy_administration_error(v_admin.id, v_reason, v_admin.updated_at);
    end loop;
  end if;
  perform app.emit_event('care.entered_in_error', lower(p_kind), p_id, v_facility, '{}'::jsonb);
end;
$$;
comment on function public.mark_care_error is 'L''auteur signale une visite, une transmission ou un soin saisi par erreur.';

-- -----------------------------------------------------------------------------
-- Compléments du séjour : allergies, heure d'installation, heure de départ
-- -----------------------------------------------------------------------------
create or replace function public.set_admission_allergies(p_admission_id uuid, p_expected_updated_at timestamptz, p_allergies text)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.admissions;
  v_text text := app.optional_text(p_allergies, 500, 'Allergies');
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.care', 'hospitalization.visit'],
                              'Vous n''avez pas le droit de noter les allergies.', p_expected_updated_at);
  if v_text is null then
    raise exception 'Écrivez les allergies, ou « aucune connue ».' using errcode = '22023';
  end if;
  update public.admissions set allergies = v_text where id = v_row.id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_admission_allergies is 'Note les allergies du patient hospitalisé (hospitalization.care ou visit).';

-- Le verrou de la 1re tranche, plus une exception : l'heure de début peut être AVANCÉE
-- (correct_admission_time). Le reste est identique.
create or replace function app.guard_hospitalization()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by'];
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Les données d''hospitalisation ne s''effacent pas.' using errcode = '22023';
  end if;
  if tg_table_name = 'admissions' then
    if old.status in ('DISCHARGED', 'CANCELLED') then
      raise exception 'Cette hospitalisation est terminée ou annulée.' using errcode = '22023';
    end if;
    if new.patient_id <> old.patient_id or new.facility_id <> old.facility_id then
      raise exception 'Une hospitalisation ne change ni de patient ni d''établissement.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'bed_assignments' then
    if old.status = 'ACTIVE' then
      v_free := v_free || array['status', 'end_at', 'cancel_reason'];
    elsif old.status = 'ENDED' and new.status = 'CANCELLED' then
      v_free := v_free || array['status', 'cancel_reason'];
    end if;
    if old.status <> 'CANCELLED' and new.start_at < old.start_at then
      v_free := v_free || array['start_at'];
    end if;
    if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
      raise exception 'Une occupation de lit enregistrée ne se modifie pas.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'discharges' then
    if old.status = 'SIGNED' and new.status = 'REVOKED' then
      v_free := v_free || array['status', 'revoked_at', 'revoked_by', 'revoke_reason'];
    end if;
    if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
      raise exception 'Ce compte rendu de sortie est signé : ajoutez un avenant.' using errcode = '22023';
    end if;
  else
    raise exception 'Un avenant ne se modifie pas.' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- correct_admission_time : le patient était installé plus tôt que l'heure saisie (saisie faite après
-- coup). Seulement plus tôt, dans les 48 h qui suivent la saisie.
create or replace function public.correct_admission_time(p_admission_id uuid, p_expected_updated_at timestamptz,
                                                         p_admitted_at timestamptz, p_reason text)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.admissions;
  v_first  public.bed_assignments;
  v_reason text;
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.manage_beds'],
                              'Vous n''avez pas le droit de corriger une installation.', p_expected_updated_at);
  v_reason := app.hospitalization_reason(p_reason);
  if v_row.status not in ('ADMITTED', 'DISCHARGE_ORDERED') then
    raise exception 'Ce patient n''est pas installé dans un lit.' using errcode = '22023';
  end if;
  select ba.* into v_first from public.bed_assignments ba
  where ba.admission_id = v_row.id and ba.status <> 'CANCELLED' order by ba.start_at limit 1;
  if v_first.created_at < now() - interval '48 hours' then
    raise exception 'L''heure d''installation se corrige dans les 48 heures.' using errcode = '22023';
  end if;
  if p_admitted_at is null or not isfinite(p_admitted_at) or p_admitted_at >= v_row.admitted_at
     or p_admitted_at < v_first.created_at - interval '48 hours' then
    raise exception 'Indiquez une heure plus tôt que l''heure enregistrée, de 48 heures au plus.' using errcode = '22023';
  end if;
  begin
    update public.bed_assignments set start_at = p_admitted_at where id = v_first.id;
  exception when exclusion_violation then
    raise exception 'À cette heure, ce lit était encore occupé par un autre patient. Corrigez l''heure.'
      using errcode = '22023';
  end;
  update public.admissions set admitted_at = p_admitted_at, time_correction_reason = v_reason
  where id = v_row.id returning * into v_row;
  perform app.emit_event('admission.time_corrected', 'admission', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.correct_admission_time is 'Avance l''heure d''installation saisie trop tard (hospitalization.manage_beds).';

-- Un séjour ne commence pas avant la fin du précédent.
create or replace function app.check_previous_stay()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.admitted_at is not null and exists (
       select 1 from public.admissions a
       where a.patient_id = new.patient_id and a.id <> new.id and a.discharged_at > new.admitted_at) then
    raise exception 'À cette heure, ce patient était encore dans son hospitalisation précédente. Corrigez l''heure.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_previous_stay() from public;
create trigger check_previous_stay before update of admitted_at on public.admissions
  for each row execute function app.check_previous_stay();

-- Le départ ne précède pas un soin déjà noté « fait ».
create or replace function app.check_departure_after_care()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'DISCHARGED' and exists (
       select 1 from public.care_performances p join public.care_orders o on o.id = p.care_order_id
       where o.admission_id = new.id and p.status = 'RECORDED' and p.outcome = 'DONE' and p.performed_at > new.discharged_at) then
    raise exception 'Un soin a été fait après cette heure : corrigez l''heure de départ.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_departure_after_care() from public;
create trigger check_departure_after_care before update of status on public.admissions
  for each row execute function app.check_departure_after_care();

-- -----------------------------------------------------------------------------
-- Plan de soins
-- -----------------------------------------------------------------------------

-- care_plan : pour un patient ou tout un service, les heures prévues entre p_from et p_to et ce qui a
-- été noté. En plus :
--   * les soins oubliés des 24 dernières heures, même avant p_from (is_overdue) ;
--   * un soin « si besoin » en cours donne une ligne sans heure prévue, plus une ligne par soin fait ;
--   * is_closed : soin arrêté ou séjour terminé depuis moins de 24 h ; plus à faire, mais un soin
--     donné juste avant peut encore se noter.
-- Les lignes à faire viennent d'abord ; total_count signale une liste coupée (1000 lignes au plus :
-- filtrer alors par service ou par patient).
create or replace function public.care_plan(
  p_facility_id  uuid,
  p_from         timestamptz,
  p_to           timestamptz,
  p_admission_id uuid default null,
  p_service_id   uuid default null
)
returns table (
  admission_id        uuid,
  admission_number    varchar,
  patient_id          uuid,
  patient_last_name   varchar,
  patient_first_name  varchar,
  patient_deceased    boolean,
  allergies           varchar,
  room_code           varchar,
  bed_code            varchar,
  care_order_id       uuid,
  order_status        varchar,
  care_type           varchar,
  label               varchar,
  product_id          uuid,
  product_name        varchar,
  dose                varchar,
  route               varchar,
  instructions        varchar,
  schedule_type       varchar,
  as_needed_reason    varchar,
  min_interval_minutes integer,
  max_per_24h         smallint,
  prescriber_name     varchar,
  planned_at          timestamptz,
  is_overdue          boolean,
  is_closed           boolean,
  performance_id      uuid,
  outcome             varchar,
  performed_at        timestamptz,
  performed_by        uuid,
  performer_name      varchar,
  not_done_reason     varchar,
  dose_given          varchar,
  result              varchar,
  product_source      varchar,
  -- Produits de la pharmacie réellement utilisés : [{"name", "quantity", "batch_number"}].
  given_products      jsonb,
  note                varchar,
  override_reason     varchar,
  outside_prescription boolean,
  -- Soin noté après l'heure du décès (à vérifier).
  is_after_death      boolean,
  -- Soin fait après avoir été noté « non fait » : le premier motif.
  earlier_not_done_reason varchar,
  performance_updated_at timestamptz,
  -- Dernière dose du même médicament pendant le séjour (ou dernier soin de cette prescription).
  last_done_at        timestamptz,
  total_count         bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view_record', p_facility_id)
     or not app.has_permission('patient.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au plan de soins de cet établissement.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to <= p_from
     or p_to > p_from + (case when p_admission_id is null then interval '48 hours' else interval '8 days' end) then
    raise exception 'Période : 48 heures au plus pour un service, 8 jours pour un patient.' using errcode = '22023';
  end if;
  return query
  with orders as (
    select c as o, c.id as order_id, c.admission_id as adm_id,
           -- Fin réelle ; décès déclaré ailleurs et pas encore signé ici : maintenant.
           least(c.stopped_at, app.care_end(c.admission_id), case when pt.status = 'DECEASED' then now() end) as closed_at,
           c.status = 'ENTERED_IN_ERROR' as is_error
    from public.care_orders c
    join public.admissions a on a.id = c.admission_id
    join public.patients pt on pt.id = a.patient_id
    where c.facility_id = p_facility_id and c.organization_id = app.current_organization_id()
      and (p_admission_id is null or c.admission_id = p_admission_id)
      and (p_service_id is null or a.service_id = p_service_id)
      -- Tout un service : seulement les patients encore présents.
      and (p_admission_id is not null or a.status in ('ADMITTED', 'DISCHARGE_ORDERED'))
  ), planned as (
    select x.order_id, t.at as slot_at, (x.is_error or coalesce(t.at >= x.closed_at, false)) as closed
    from orders x
    cross join lateral app.care_due_times(
      x.o, case when p_to > now() then least(p_from, now() - interval '24 hours') else p_from end,
      least(p_to, x.closed_at + interval '4 hours'), true) t (at)
  ), slots as (
    -- Heures prévues pas encore notées.
    select s.order_id, null::uuid as perf_id, s.slot_at, s.closed from planned s
    join orders x on x.order_id = s.order_id
    where not exists (select 1 from public.care_performances p
                      where p.care_order_id = s.order_id and p.planned_at = s.slot_at and p.status = 'RECORDED')
      and (s.slot_at >= p_from or (not s.closed and s.slot_at < now()))
      and (not s.closed or x.closed_at > now() - interval '24 hours')
    union all
    -- Ce qui a été noté (un « non fait » suivi d'un « fait » ne donne qu'une ligne).
    select p.care_order_id, p.id, p.planned_at, false
    from public.care_performances p join orders x on x.order_id = p.care_order_id
    where p.status = 'RECORDED' and coalesce(p.planned_at, p.performed_at) >= p_from
      and coalesce(p.planned_at, p.performed_at) < p_to
      and not (p.outcome = 'NOT_DONE' and exists (
                 select 1 from public.care_performances q
                 where q.care_order_id = p.care_order_id and q.planned_at = p.planned_at and q.status = 'RECORDED'
                   and q.outcome = 'DONE'))
    union all
    -- Soins « si besoin » disponibles.
    select x.order_id, null, null, x.is_error or least(x.closed_at, (x.o).end_at) <= now() is true
    from orders x
    where (x.o).schedule_type = 'AS_NEEDED' and (x.o).start_at < p_to and p_to > now()
      and coalesce(least(x.closed_at, (x.o).end_at) > now() - interval '24 hours', true)
  )
  select a.id, a.admission_number, pt.id, pt.last_name, pt.first_name, pt.status = 'DECEASED', a.allergies, r.code, b.code,
         o.id, o.status, o.care_type, o.label, o.product_id, pp.name, o.dose, o.route, o.instructions, o.schedule_type,
         o.as_needed_reason, o.min_interval_minutes, o.max_per_24h, dr.display_name, s.slot_at,
         coalesce(s.perf_id is null and not s.closed and s.slot_at < now(), false), s.closed,
         d.id, d.outcome, d.performed_at, d.performed_by, nu.display_name, d.not_done_reason, d.dose_given, d.result,
         d.product_source,
         (select jsonb_agg(jsonb_build_object('name', gp.name, 'quantity', pa.quantity, 'batch_number', gb.batch_number)
                           order by gp.name, gb.batch_number)
          from public.care_performance_products l
          join public.pharmacy_administrations pa on pa.id = l.pharmacy_administration_id
          join public.pharmacy_products gp on gp.id = pa.product_id
          join public.pharmacy_batches gb on gb.id = pa.batch_id
          where l.care_performance_id = d.id),
         d.note, d.override_reason, coalesce(d.outside_prescription, false),
         coalesce(d.outcome = 'DONE' and o.care_type not in ('HYGIENE', 'OTHER') and d.performed_at > app.care_end(a.id), false),
         (select q.not_done_reason from public.care_performances q
          where d.outcome = 'DONE' and q.care_order_id = d.care_order_id and q.planned_at = d.planned_at
            and q.status = 'RECORDED' and q.outcome = 'NOT_DONE'),
         d.updated_at,
         (select max(t) from app.care_done_times(x.o) t),
         count(*) over ()
  from slots s
  join orders x on x.order_id = s.order_id
  join public.care_orders o on o.id = s.order_id
  join public.admissions a on a.id = o.admission_id
  join public.patients pt on pt.id = a.patient_id
  join public.profiles dr on dr.id = o.prescribed_by
  left join public.pharmacy_products pp on pp.id = o.product_id
  left join public.care_performances d on d.id = s.perf_id
  left join public.profiles nu on nu.id = d.performed_by
  left join public.bed_assignments ba on ba.admission_id = a.id and ba.status = 'ACTIVE'
  left join public.beds b on b.id = ba.bed_id
  left join public.rooms r on r.id = b.room_id
  order by (s.perf_id is not null), s.closed, coalesce(s.slot_at, d.performed_at) nulls first, r.code, b.code, o.label, o.id
  limit 1000;
end;
$$;
comment on function public.care_plan is 'Plan de soins : heures prévues et soins notés (hospitalization.view_record et patient.view).';

-- unlinked_administrations : produits donnés au patient pendant le séjour, notés dans la pharmacie sans
-- passer par le plan de soins ; à montrer à côté du plan (risque de double dose) et à rattacher.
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
  order by pa.administered_at desc
  limit 1000;
end;
$$;
comment on function public.unlinked_administrations is
  'Produits donnés pendant le séjour sans passer par le plan de soins (hospitalization.view_record et patient.view).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  public.record_inpatient_visit(uuid, text, text, timestamptz, uuid),
  public.record_nursing_note(uuid, text, text, boolean, timestamptz, uuid),
  public.prescribe_care(uuid, text, text, text, timestamptz, timestamptz, time[], integer, text, integer, integer, uuid, text, text, text, uuid, boolean),
  public.stop_care_order(uuid, timestamptz, text, boolean),
  public.perform_care(uuid, text, timestamptz, timestamptz, text, text, text, text, text, text, jsonb, uuid),
  public.mark_care_error(text, uuid, timestamptz, text),
  public.care_plan(uuid, timestamptz, timestamptz, uuid, uuid),
  public.unlinked_administrations(uuid),
  public.set_admission_allergies(uuid, timestamptz, text),
  public.correct_admission_time(uuid, timestamptz, timestamptz, text)
  from public, anon, service_role;
grant execute on function
  public.record_inpatient_visit(uuid, text, text, timestamptz, uuid),
  public.record_nursing_note(uuid, text, text, boolean, timestamptz, uuid),
  public.prescribe_care(uuid, text, text, text, timestamptz, timestamptz, time[], integer, text, integer, integer, uuid, text, text, text, uuid, boolean),
  public.stop_care_order(uuid, timestamptz, text, boolean),
  public.perform_care(uuid, text, timestamptz, timestamptz, text, text, text, text, text, text, jsonb, uuid),
  public.mark_care_error(text, uuid, timestamptz, text),
  public.care_plan(uuid, timestamptz, timestamptz, uuid, uuid),
  public.unlinked_administrations(uuid),
  public.set_admission_allergies(uuid, timestamptz, text),
  public.correct_admission_time(uuid, timestamptz, timestamptz, text)
  to authenticated;
