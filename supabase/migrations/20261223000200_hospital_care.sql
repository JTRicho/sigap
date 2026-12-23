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
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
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
  -- INTERVAL : toutes les N heures à partir de start_at.
  interval_hours     smallint      check (interval_hours between 1 and 168),
  -- AS_NEEDED : dans quel cas, délai minimum entre deux prises et maximum en 24 h.
  as_needed_reason   varchar(200),
  min_interval_hours smallint      check (min_interval_hours between 1 and 48),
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
    and (schedule_type = 'INTERVAL') = (interval_hours is not null)
    and (schedule_type = 'AS_NEEDED') = (as_needed_reason is not null)
    and (schedule_type = 'AS_NEEDED' or num_nonnulls(min_interval_hours, max_per_24h) = 0)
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
  note                       varchar(1000),
  -- Produit de la pharmacie déduit dans la même opération.
  pharmacy_administration_id uuid         references public.pharmacy_administrations (id),
  status                     varchar(20)  not null default 'RECORDED' check (status in ('RECORDED', 'ENTERED_IN_ERROR')),
  error_reason               varchar(500),
  error_at                   timestamptz,
  client_request_id          uuid,
  created_at                 timestamptz  not null default now(),
  created_by                 uuid         default auth.uid(),
  updated_at                 timestamptz  not null default now(),
  updated_by                 uuid,
  constraint care_performances_order
    foreign key (care_order_id, facility_id, organization_id) references public.care_orders (id, facility_id, organization_id),
  constraint care_performances_request_unique unique (organization_id, client_request_id),
  constraint care_performances_reason check ((outcome = 'NOT_DONE') = (not_done_reason is not null)),
  constraint care_performances_product check (pharmacy_administration_id is null or outcome = 'DONE'),
  constraint care_performances_error check ((status = 'ENTERED_IN_ERROR') = (num_nonnulls(error_reason, error_at) = 2))
);
comment on table public.care_performances is 'Soin réalisé, ou non réalisé avec un motif, pour une heure prévue (hospitalization.care).';
-- Une heure prévue n'est notée qu'une fois (jamais deux fois la même dose).
create unique index care_performances_one_per_time on public.care_performances (care_order_id, planned_at)
  where status = 'RECORDED' and planned_at is not null;
create unique index care_performances_administration on public.care_performances (pharmacy_administration_id)
  where pharmacy_administration_id is not null;
create index care_performances_order_idx on public.care_performances (care_order_id, performed_at);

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
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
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
  foreach t in array array['inpatient_visits', 'care_orders', 'care_performances', 'nursing_notes'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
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
     and exists (select 1 from public.care_performances c
                 where c.pharmacy_administration_id = new.id and c.status = 'RECORDED') then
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

-- Heure d'un geste : passée, pendant le séjour, avant un décès.
create or replace function app.care_time(p_admission public.admissions, p_at timestamptz, p_label text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_end timestamptz := app.care_end(p_admission.id);
  v_at  timestamptz := app.stay_time(coalesce(p_at, least(now(), v_end)), interval '48 hours', p_label);
begin
  if date_trunc('minute', v_at) < date_trunc('minute', p_admission.admitted_at) then
    raise exception '% : l''heure doit être après l''installation du patient.', p_label using errcode = '22023';
  end if;
  if v_at > v_end then
    raise exception '% : l''heure doit être avant le départ ou le décès du patient.', p_label using errcode = '22023';
  end if;
  return v_at;
end;
$$;
revoke all on function app.care_time(public.admissions, timestamptz, text) from public;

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
    select p_order.start_at + make_interval(hours => (n * p_order.interval_hours)::int)
    from generate_series(
           ceil(extract(epoch from b.lo - p_order.start_at) / (p_order.interval_hours * 3600.0))::bigint,
           floor(extract(epoch from b.hi - p_order.start_at) / (p_order.interval_hours * 3600.0))::bigint) n
    where p_order.schedule_type = 'INTERVAL'
    union all
    select (d.day::date + h.at) at time zone b.tz
    from generate_series((b.lo at time zone b.tz)::date::timestamp, (b.hi at time zone b.tz)::date::timestamp,
                         interval '1 day') d (day)
    cross join unnest(p_order.daily_times) h (at)
    where p_order.schedule_type = 'DAILY_TIMES'
  ) t
  where p_order.status <> 'ENTERED_IN_ERROR' and t.at >= b.lo and t.at < b.hi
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
             or exists (select 1 from public.nursing_notes n
                        where n.admission_id = p_admission_id and n.status = 'RECORDED')
             then 'Des visites, des soins ou des transmissions sont déjà notés pour ce séjour. S''ils sont faux, leurs auteurs signalent d''abord l''erreur.'
         end
$$;

-- -----------------------------------------------------------------------------
-- Visites du médecin
-- -----------------------------------------------------------------------------
create or replace function public.record_inpatient_visit(p_admission_id uuid, p_observations text, p_plan text default null,
                                                         p_visited_at timestamptz default null)
returns public.inpatient_visits
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_adm public.admissions;
  v_obs text := app.optional_text(p_observations, 5000, 'Observations');
  v_row public.inpatient_visits;
begin
  v_adm := app.care_admission(p_admission_id, 'hospitalization.visit', 'Seul un médecin note une visite.', true);
  if v_obs is null then
    raise exception 'Écrivez vos observations.' using errcode = '22023';
  end if;
  insert into public.inpatient_visits (organization_id, facility_id, admission_id, visited_at, doctor_id, observations, plan)
  values (v_adm.organization_id, v_adm.facility_id, v_adm.id, app.care_time(v_adm, p_visited_at, 'Heure de la visite'),
          auth.uid(), v_obs, app.optional_text(p_plan, 2000, 'Conduite à tenir'))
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
                                                      p_is_important boolean default false, p_noted_at timestamptz default null)
returns public.nursing_notes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_adm     public.admissions;
  v_content text := app.optional_text(p_content, 3000, 'Transmission');
  v_row     public.nursing_notes;
begin
  v_adm := app.care_admission(p_admission_id, 'hospitalization.care',
                              'Vous n''avez pas le droit d''écrire une transmission.', true);
  if v_content is null then
    raise exception 'Écrivez la transmission.' using errcode = '22023';
  end if;
  insert into public.nursing_notes (organization_id, facility_id, admission_id, noted_at, author_id, topic, content, is_important)
  values (v_adm.organization_id, v_adm.facility_id, v_adm.id, app.care_time(v_adm, p_noted_at, 'Heure de la transmission'),
          auth.uid(), app.optional_text(p_topic, 100, 'Sujet'), v_content, coalesce(p_is_important, false))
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
  p_interval_hours     integer     default null,
  p_as_needed_reason   text        default null,
  p_min_interval_hours integer     default null,
  p_max_per_24h        integer     default null,
  p_product_id         uuid        default null,
  p_dose               text        default null,
  p_route              text        default null,
  p_instructions       text        default null,
  p_request_id         uuid        default null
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
  v_row     public.care_orders;
begin
  v_adm := app.care_admission(p_admission_id, 'hospitalization.prescribe_care', 'Seul un médecin prescrit un soin.', false);
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('care_order:' || p_request_id::text, 0));
    select c.* into v_row from public.care_orders c
    where c.organization_id = v_adm.organization_id and c.client_request_id = p_request_id;
    if found then
      if v_row.prescribed_by <> auth.uid() or v_row.admission_id <> v_adm.id or v_row.label is distinct from v_label
         or v_row.care_type is distinct from p_care_type or v_row.dose is distinct from v_dose
         or v_row.product_id is distinct from p_product_id or v_row.schedule_type is distinct from p_schedule_type then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if exists (select 1 from public.patients p where p.id = v_adm.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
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

  if v_start < date_trunc('minute', v_adm.admitted_at) or v_start < now() - interval '24 hours' then
    raise exception 'Début : pas avant l''installation du patient, ni il y a plus de 24 heures.' using errcode = '22023';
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
      if p_interval_hours is null or p_interval_hours not between 1 and 168 then
        raise exception 'Indiquez l''intervalle, de 1 à 168 heures.' using errcode = '22023';
      end if;
    when 'AS_NEEDED' then
      if v_case is null then
        raise exception 'Indiquez dans quel cas faire ce soin.' using errcode = '22023';
      end if;
      if p_min_interval_hours not between 1 and 48 or p_max_per_24h not between 1 and 24 then
        raise exception 'Délai minimum de 1 à 48 heures, maximum de 1 à 24 fois en 24 heures.' using errcode = '22023';
      end if;
      if v_drug and p_min_interval_hours is null and p_max_per_24h is null then
        raise exception 'Médicament si besoin : indiquez le délai minimum entre deux prises ou le maximum en 24 heures.'
          using errcode = '22023';
      end if;
    else
      raise exception 'Choisissez quand faire le soin.' using errcode = '22023';
  end case;

  insert into public.care_orders (organization_id, facility_id, admission_id, care_type, label, product_id, dose, route,
                                  instructions, schedule_type, daily_times, interval_hours, as_needed_reason,
                                  min_interval_hours, max_per_24h, start_at, end_at, prescribed_by, client_request_id)
  values (v_adm.organization_id, v_adm.facility_id, v_adm.id, p_care_type, v_label, p_product_id, v_dose,
          app.optional_text(p_route, 50, 'Voie'), app.optional_text(p_instructions, 1000, 'Consignes'), p_schedule_type,
          v_times, case when p_schedule_type = 'INTERVAL' then p_interval_hours end,
          case when p_schedule_type = 'AS_NEEDED' then v_case end,
          case when p_schedule_type = 'AS_NEEDED' then p_min_interval_hours end,
          case when p_schedule_type = 'AS_NEEDED' then p_max_per_24h end,
          v_start, v_end, auth.uid(), p_request_id)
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

-- perform_care : l'infirmier note un soin fait ou non fait. Soin planifié : p_planned_at est une heure
-- du plan. Soin « si besoin » : pas d'heure prévue ; au-delà du délai ou du maximum prescrit, une
-- remarque est obligatoire (un soin réellement donné doit toujours pouvoir être noté).
-- p_request_item_id : produit remis par la pharmacie, déduit dans la même opération.
create or replace function public.perform_care(
  p_order_id        uuid,
  p_outcome         text,
  p_planned_at      timestamptz default null,
  p_performed_at    timestamptz default null,
  p_not_done_reason text        default null,
  p_note            text        default null,
  p_request_item_id uuid        default null,
  p_quantity        integer     default null,
  p_batch_id        uuid        default null,
  p_request_id      uuid        default null
)
returns public.care_performances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order   public.care_orders;
  v_adm     public.admissions;
  v_at      timestamptz;
  v_note    text := app.optional_text(p_note, 1000, 'Remarque');
  v_reason  text := app.optional_text(p_not_done_reason, 500, 'Motif');
  v_done    boolean := coalesce(p_outcome = 'DONE', false);
  v_product public.pharmacy_products;
  v_given   public.pharmacy_products;
  v_admin   public.pharmacy_administrations;
  v_row     public.care_performances;
begin
  select c.* into v_order from public.care_orders c
  where c.id = p_order_id and c.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  v_adm := app.care_admission(v_order.admission_id, 'hospitalization.care',
                              'Vous n''avez pas le droit de noter un soin.', true);
  -- Deux saisies simultanées du même soin passent l'une après l'autre.
  select c.* into v_order from public.care_orders c where c.id = p_order_id for update;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('care_performance:' || p_request_id::text, 0));
    select c.* into v_row from public.care_performances c
    where c.organization_id = v_order.organization_id and c.client_request_id = p_request_id;
    if found then
      if v_row.performed_by <> auth.uid() or v_row.care_order_id <> v_order.id or v_row.outcome is distinct from p_outcome
         or v_row.planned_at is distinct from p_planned_at
         or (v_row.pharmacy_administration_id is null) <> (p_request_item_id is null) then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  if p_outcome is null or p_outcome not in ('DONE', 'NOT_DONE') then
    raise exception 'Indiquez si le soin est fait ou non fait.' using errcode = '22023';
  end if;
  if v_order.status = 'ENTERED_IN_ERROR' then
    raise exception 'Cette prescription a été signalée comme erronée.' using errcode = '22023';
  end if;
  if not v_done and v_reason is null then
    raise exception 'Indiquez pourquoi le soin n''est pas fait.' using errcode = '22023';
  end if;
  v_at := app.care_time(v_adm, p_performed_at, 'Heure du soin');
  if v_done and date_trunc('minute', v_at) > v_order.stopped_at then
    raise exception 'Ce soin a été arrêté par le médecin avant cette heure.' using errcode = '22023';
  end if;

  if v_order.schedule_type = 'AS_NEEDED' then
    if p_planned_at is not null then
      raise exception 'Un soin « si besoin » n''a pas d''heure prévue.' using errcode = '22023';
    end if;
    if not v_done then
      raise exception 'Un soin « si besoin » ne se note que s''il est fait.' using errcode = '22023';
    end if;
    if date_trunc('minute', v_at) < v_order.start_at or v_at >= v_order.end_at then
      raise exception 'Cette heure est en dehors de la période prescrite.' using errcode = '22023';
    end if;
    if v_note is null and exists (
         select 1 from public.care_performances c
         where c.care_order_id = v_order.id and c.status = 'RECORDED'
           and c.performed_at > v_at - make_interval(hours => v_order.min_interval_hours)
           and c.performed_at < v_at + make_interval(hours => v_order.min_interval_hours)) then
      raise exception 'Le délai minimum entre deux prises n''est pas respecté. Prévenez le médecin et expliquez dans la remarque.'
        using errcode = '22023';
    end if;
    if v_note is null and (select count(*) from public.care_performances c
                           where c.care_order_id = v_order.id and c.status = 'RECORDED'
                             and c.performed_at > v_at - interval '24 hours' and c.performed_at <= v_at)
                          >= v_order.max_per_24h then
      raise exception 'Le maximum prescrit en 24 heures est atteint. Prévenez le médecin et expliquez dans la remarque.'
        using errcode = '22023';
    end if;
  else
    if p_planned_at is null or not exists (
         select 1 from app.care_due_times(v_order, p_planned_at, p_planned_at + interval '1 second', v_done) t
         where t = p_planned_at) then
      raise exception 'Cette heure n''est pas (ou plus) prévue dans le plan de soins. Rechargez-le.' using errcode = '22023';
    end if;
    if p_planned_at > now() + interval '4 hours' then
      raise exception 'Ce soin est prévu dans plus de 4 heures.' using errcode = '22023';
    end if;
    if exists (select 1 from public.care_performances c
               where c.care_order_id = v_order.id and c.planned_at = p_planned_at and c.status = 'RECORDED') then
      raise exception 'Ce soin a déjà été noté pour cette heure. Rechargez le plan de soins.' using errcode = '40001';
    end if;
  end if;

  if p_request_item_id is not null then
    if not v_done then
      raise exception 'Un soin non fait n''utilise pas de produit.' using errcode = '22023';
    end if;
    select p.* into v_given from public.pharmacy_request_items i
    join public.pharmacy_requests r on r.id = i.request_id and r.facility_id = v_adm.facility_id
    join public.pharmacy_products p on p.id = i.product_id
    where i.id = p_request_item_id and i.organization_id = v_adm.organization_id;
    if not found then
      raise exception 'Ce produit n''a pas été remis dans cet établissement.' using errcode = '22023';
    end if;
    -- Autre produit que le prescrit : même principe actif seulement, et expliqué.
    if v_order.product_id is not null and v_order.product_id <> v_given.id then
      select p.* into v_product from public.pharmacy_products p where p.id = v_order.product_id;
      if v_product.inn is null or v_given.inn is null or lower(btrim(v_product.inn)) <> lower(btrim(v_given.inn)) then
        raise exception 'Ce produit n''est pas celui qui est prescrit.' using errcode = '22023';
      end if;
      if v_note is null then
        raise exception 'Produit différent du produit prescrit (même principe actif) : expliquez dans la remarque.'
          using errcode = '22023';
      end if;
    end if;
    v_admin := public.record_pharmacy_administration(
      p_request_item_id => p_request_item_id, p_quantity => p_quantity, p_patient_id => v_adm.patient_id,
      p_administered_at => v_at, p_batch_id => p_batch_id, p_request_id => p_request_id);
  elsif v_done and v_order.care_type in ('MEDICATION', 'INFUSION') and v_note is null then
    raise exception 'Choisissez le produit remis par la pharmacie, ou indiquez sa provenance dans la remarque.'
      using errcode = '22023';
  end if;

  insert into public.care_performances (organization_id, facility_id, care_order_id, planned_at, outcome, performed_at,
                                        performed_by, not_done_reason, note, pharmacy_administration_id, client_request_id)
  values (v_order.organization_id, v_order.facility_id, v_order.id, p_planned_at, p_outcome, v_at, auth.uid(),
          case when not v_done then v_reason end, v_note, v_admin.id, p_request_id)
  returning * into v_row;
  perform app.emit_event('care.' || case when v_done then 'performed' else 'not_performed' end, 'care_performance',
                         v_row.id, v_row.facility_id, jsonb_build_object('admission_id', v_adm.id));
  return v_row;
end;
$$;
comment on function public.perform_care is
  'Note un soin fait ou non fait (hospitalization.care) ; déduit le produit remis par la pharmacie.';

-- -----------------------------------------------------------------------------
-- Signalement d'une erreur, par l'auteur
-- -----------------------------------------------------------------------------

-- mark_care_error : visite (VISIT), transmission (NOTE) ou soin (PERFORMANCE) saisi par erreur. Pour un
-- soin, le produit déduit redevient disponible au service et l'heure prévue est de nouveau à faire.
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
  v_admin    public.pharmacy_administrations;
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
  if p_kind = 'PERFORMANCE' and v_row ->> 'pharmacy_administration_id' is not null then
    select a.* into v_admin from public.pharmacy_administrations a
    where a.id = (v_row ->> 'pharmacy_administration_id')::uuid;
    perform public.mark_pharmacy_administration_error(v_admin.id, v_reason, v_admin.updated_at);
  end if;
  perform app.emit_event('care.entered_in_error', lower(p_kind), p_id, v_facility, '{}'::jsonb);
end;
$$;
comment on function public.mark_care_error is 'L''auteur signale une visite, une transmission ou un soin saisi par erreur.';

-- -----------------------------------------------------------------------------
-- Plan de soins
-- -----------------------------------------------------------------------------

-- care_plan : pour un patient ou tout un service, les heures prévues entre p_from et p_to et ce qui a
-- été noté. Un soin « si besoin » en cours donne une ligne sans heure prévue, plus une ligne par
-- soin fait. total_count permet à l'écran de signaler une liste coupée (1000 lignes au plus).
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
  min_interval_hours  smallint,
  max_per_24h         smallint,
  prescriber_name     varchar,
  planned_at          timestamptz,
  performance_id      uuid,
  outcome             varchar,
  performed_at        timestamptz,
  performed_by        uuid,
  performer_name      varchar,
  not_done_reason     varchar,
  note                varchar,
  performance_updated_at timestamptz,
  -- Dernier soin fait de cette prescription.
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
  if p_from is null or p_to is null or p_to <= p_from
     or p_to > p_from + (case when p_admission_id is null then interval '48 hours' else interval '8 days' end) then
    raise exception 'Période : 48 heures au plus pour un service, 8 jours pour un patient.' using errcode = '22023';
  end if;
  return query
  with orders as (
    select c.* from public.care_orders c
    join public.admissions a on a.id = c.admission_id
    where c.facility_id = p_facility_id and c.organization_id = app.current_organization_id()
      and c.status <> 'ENTERED_IN_ERROR'
      and (p_admission_id is null or c.admission_id = p_admission_id)
      and (p_service_id is null or a.service_id = p_service_id)
      -- Tout un service : seulement les patients encore présents.
      and (p_admission_id is not null or a.status in ('ADMITTED', 'DISCHARGE_ORDERED'))
  ), done as (
    select p.* from public.care_performances p join orders o on o.id = p.care_order_id
    where p.status = 'RECORDED' and coalesce(p.planned_at, p.performed_at) >= p_from
      and coalesce(p.planned_at, p.performed_at) < p_to
  ), slots as (
    select o.id as order_id, d.id as perf_id, coalesce(d.planned_at, t.at) as at
    from orders o
    cross join lateral app.care_due_times(o::public.care_orders, p_from, p_to) t (at)
    left join done d on d.care_order_id = o.id and d.planned_at = t.at
    union
    -- Soins notés dont l'heure n'est plus au plan (arrêt depuis), et soins « si besoin » faits.
    select d.care_order_id, d.id, d.planned_at from done d
    union
    select o.id, null, null from orders o
    where o.schedule_type = 'AS_NEEDED' and o.status = 'ACTIVE' and o.start_at < p_to
      and (o.end_at is null or o.end_at > greatest(p_from, now())) and app.care_end(o.admission_id) is null
  )
  select a.id, a.admission_number, pt.id, pt.last_name, pt.first_name, pt.status = 'DECEASED', r.code, b.code,
         o.id, o.status, o.care_type, o.label, o.product_id, pp.name, o.dose, o.route, o.instructions, o.schedule_type,
         o.as_needed_reason, o.min_interval_hours, o.max_per_24h, dr.display_name, s.at,
         d.id, d.outcome, d.performed_at, d.performed_by, nu.display_name, d.not_done_reason, d.note, d.updated_at,
         (select max(l.performed_at) from public.care_performances l
          where l.care_order_id = o.id and l.status = 'RECORDED' and l.outcome = 'DONE'),
         count(*) over ()
  from slots s
  join orders o on o.id = s.order_id
  join public.admissions a on a.id = o.admission_id
  join public.patients pt on pt.id = a.patient_id
  join public.profiles dr on dr.id = o.prescribed_by
  left join public.pharmacy_products pp on pp.id = o.product_id
  left join public.care_performances d on d.id = s.perf_id
  left join public.profiles nu on nu.id = d.performed_by
  left join public.bed_assignments ba on ba.admission_id = a.id and ba.status = 'ACTIVE'
  left join public.beds b on b.id = ba.bed_id
  left join public.rooms r on r.id = b.room_id
  order by coalesce(s.at, d.performed_at) nulls last, r.code, b.code, o.label, o.id
  limit 1000;
end;
$$;
comment on function public.care_plan is 'Plan de soins : heures prévues et soins notés (hospitalization.view_record et patient.view).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  public.record_inpatient_visit(uuid, text, text, timestamptz),
  public.record_nursing_note(uuid, text, text, boolean, timestamptz),
  public.prescribe_care(uuid, text, text, text, timestamptz, timestamptz, time[], integer, text, integer, integer, uuid, text, text, text, uuid),
  public.stop_care_order(uuid, timestamptz, text, boolean),
  public.perform_care(uuid, text, timestamptz, timestamptz, text, text, uuid, integer, uuid, uuid),
  public.mark_care_error(text, uuid, timestamptz, text),
  public.care_plan(uuid, timestamptz, timestamptz, uuid, uuid)
  from public, anon, service_role;
grant execute on function
  public.record_inpatient_visit(uuid, text, text, timestamptz),
  public.record_nursing_note(uuid, text, text, boolean, timestamptz),
  public.prescribe_care(uuid, text, text, text, timestamptz, timestamptz, time[], integer, text, integer, integer, uuid, text, text, text, uuid),
  public.stop_care_order(uuid, timestamptz, text, boolean),
  public.perform_care(uuid, text, timestamptz, timestamptz, text, text, uuid, integer, uuid, uuid),
  public.mark_care_error(text, uuid, timestamptz, text),
  public.care_plan(uuid, timestamptz, timestamptz, uuid, uuid)
  to authenticated;
