-- =============================================================================
-- Urgences (1re tranche : le parcours) — note de conception du 23/12/2026.
--   * emergency_visits (numéro URG) : un passage aux urgences, rattaché à une venue SANS ticket de file :
--       WAITING (arrivé, trié ou non) → IN_CARE (pris en charge, consultation ouverte) → ORIENTED (suite
--       décidée par le médecin) → CLOSED (parti) ; CANCELLED (arrivée enregistrée par erreur) ;
--   * emergency_triages : chaque tri est une ligne ; un nouveau tri ne remplace pas l'ancien ;
--   * emergency_triage_levels : nom et délai maximal des cinq niveaux, modifiables ;
--   * emergency_triage_signs : signes de gravité, chacun relié à un niveau, modifiables.
-- Tri (décision de Richo du 23/12/2026) : échelle de Manchester adaptée aux réalités africaines. Les cinq
-- niveaux, leurs couleurs et leurs délais sont ceux de Manchester ; les signes viennent en plus de l'échelle
-- sud-africaine (SATS) et de l'outil intégré OMS / CICR / MSF (paludisme grave, morsure de serpent,
-- déshydratation, drépanocytose…). Les organigrammes officiels de Manchester ne sont pas recopiés.
-- Le dossier médical du passage EST la consultation de la venue (consultations, inchangée) : diagnostics,
-- ordonnance, signature, examens de laboratoire.
-- Règles :
--   * le paiement ne bloque rien ;
--   * le logiciel propose un niveau d'après les signes cochés, la conscience, la douleur et les constantes ;
--     le soignant décide, et explique un niveau moins grave que celui proposé ;
--   * une urgence vitale peut être prise en charge avant le tri ;
--   * un patient à hospitaliser reste aux urgences jusqu'à son installation dans un lit, qui clôt son
--     passage ; si la demande est annulée, il revient « pris en charge ».
-- Choix provisoires (registre) : voir la note de conception, questions A à F.
-- Écriture uniquement par les fonctions ci-dessous. Ordre des verrous : patient, venue, passage,
-- consultation, hospitalisation. Les événements ne portent que des identifiants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits et rôle URGENTISTE
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('emergency.view',        'emergency', 'view',        'Voir le tableau des urgences'),
  ('emergency.view_record', 'emergency', 'view_record', 'Lire le dossier des urgences (tri, suite décidée)'),
  ('emergency.register',    'emergency', 'register',    'Enregistrer une arrivée aux urgences'),
  ('emergency.triage',      'emergency', 'triage',      'Trier un patient des urgences et suivre son passage'),
  ('emergency.treat',       'emergency', 'treat',       'Prendre en charge un patient des urgences et décider la suite');

update public.roles set is_active = true,
  description = 'Médecin des urgences : tri, prise en charge, orientation'
where code = 'URGENTISTE';

-- L'urgentiste a les droits du médecin généraliste, plus la création de dossiers patients (arrivées de nuit).
insert into public.role_permissions (role_id, permission_id)
select u.id, rp.permission_id
from public.roles u
join public.roles g on g.code = 'MEDECIN_GENERALISTE'
join public.role_permissions rp on rp.role_id = g.id
where u.code = 'URGENTISTE'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('AGENT_ACCUEIL',       array['emergency.view', 'emergency.register']),
  ('AIDE_SOIGNANT',       array['emergency.view']),
  ('INFIRMIER',           array['emergency.view', 'emergency.view_record', 'emergency.register', 'emergency.triage',
                                'patient.create']),
  ('URGENTISTE',          array['emergency.view', 'emergency.view_record', 'emergency.register', 'emergency.triage',
                                'emergency.treat', 'patient.create']),
  ('MEDECIN_GENERALISTE', array['emergency.view', 'emergency.view_record', 'emergency.register', 'emergency.triage',
                                'emergency.treat']),
  ('CHIRURGIEN',          array['emergency.view', 'emergency.view_record']),
  ('ANESTHESISTE',        array['emergency.view', 'emergency.view_record']),
  ('GYNECOLOGUE',         array['emergency.view', 'emergency.view_record']),
  ('SAGE_FEMME',          array['emergency.view', 'emergency.view_record'])
) as v (role_code, codes)
join public.roles r on r.code = v.role_code
cross join lateral unnest(v.codes) as c (code)
join public.permissions p on p.code = c.code
on conflict do nothing;

comment on table public.roles is 'Référentiel des rôles (20 rôles, 17 actifs).';

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.emergency_triage_levels (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  level            smallint     not null check (level between 1 and 5),
  name             varchar(50)  not null check (btrim(name) <> ''),
  -- Délai maximal avant le médecin, compté depuis l'arrivée ; 0 = immédiat.
  max_wait_minutes integer      not null check (max_wait_minutes between 0 and 1440),
  description      varchar(300),
  created_at       timestamptz  not null default now(),
  created_by       uuid         default auth.uid(),
  updated_at       timestamptz  not null default now(),
  updated_by       uuid,
  constraint emergency_triage_levels_unique unique (organization_id, level)
);
comment on table public.emergency_triage_levels is 'Niveaux de tri des urgences : 1 le plus grave, 5 le moins grave ; nom et délai modifiables.';

create table public.emergency_triage_signs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  name            varchar(150) not null check (btrim(name) <> ''),
  level           smallint     not null check (level between 1 and 5),
  category        varchar(20)  not null
                    check (category in ('VITAL', 'MEDICAL', 'TRAUMA', 'CHILD', 'PREGNANCY', 'LOCAL')),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint emergency_triage_signs_name_unique unique (organization_id, name)
);
comment on table public.emergency_triage_signs is
  'Signes de gravité du tri (Manchester adapté) : chacun donne au moins un niveau. À valider par le médecin-chef.';
comment on column public.emergency_triage_signs.category is
  'Groupe à l''écran : VITAL, MEDICAL, TRAUMA, CHILD (enfant), PREGNANCY (grossesse), LOCAL (fréquent en Afrique).';

create table public.emergency_visits (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid         not null references public.organizations (id),
  facility_id        uuid         not null,
  patient_id         uuid         not null,
  encounter_id       uuid         not null,
  visit_number       varchar(30)  not null,
  status             varchar(20)  not null default 'WAITING'
                       check (status in ('WAITING', 'IN_CARE', 'ORIENTED', 'CLOSED', 'CANCELLED')),
  arrival_mode       varchar(20)  not null
                       check (arrival_mode in ('WALK_IN', 'AMBULANCE', 'RESCUE', 'POLICE', 'REFERRED', 'OTHER')),
  -- Accompagnant ou établissement qui adresse le patient, avec un téléphone si possible.
  accompanied_by     varchar(200),
  reason             varchar(200) not null check (btrim(reason) <> ''),
  arrived_at         timestamptz  not null,
  registered_by      uuid         not null references public.profiles (id),
  -- Dossier provisoire (patient inconnu) : vrai jusqu'à la correction du nom sur la fiche patient.
  identity_pending   boolean      not null default false,
  allergies          varchar(500) check (btrim(allergies) <> ''),
  -- Dernier tri.
  triage_level       smallint     check (triage_level between 1 and 5),
  triaged_at         timestamptz,
  -- Place occupée (Box 2, salle de déchocage…), en texte libre.
  location           varchar(50)  check (btrim(location) <> ''),
  observation_since  timestamptz,
  care_started_at    timestamptz,
  care_started_by    uuid         references public.profiles (id),
  outcome            varchar(30)
                       check (outcome in ('HOME', 'HOSPITALIZED', 'SURGERY', 'MATERNITY', 'TRANSFERRED', 'AGAINST_ADVICE',
                                          'ABSCONDED', 'DECEASED', 'LEFT_WITHOUT_BEING_SEEN', 'REDIRECTED')),
  -- Établissement d'accueil, en cas de transfert.
  destination        varchar(200),
  died_at            timestamptz,
  -- Consignes de sortie, ou remarque de qui note un départ sans soins.
  outcome_notes      varchar(2000),
  outcome_at         timestamptz,
  outcome_by         uuid         references public.profiles (id),
  admission_id       uuid,
  -- Motif de la dernière décision annulée.
  revoke_reason      varchar(500),
  departed_at        timestamptz,
  departed_by        uuid         references public.profiles (id),
  cancelled_at       timestamptz,
  cancelled_by       uuid         references public.profiles (id),
  cancel_reason      varchar(500),
  -- Venue ordinaire reprise à l'arrivée : ce qu'il faut remettre si l'arrivée était une erreur.
  resumed_encounter  boolean      not null default false,
  previous_priority  varchar(10),
  withdrawn_ticket_id uuid        references public.queue_tickets (id),
  client_request_id  uuid,
  created_at         timestamptz  not null default now(),
  created_by         uuid         default auth.uid(),
  updated_at         timestamptz  not null default now(),
  updated_by         uuid,
  constraint emergency_visits_number_unique unique (organization_id, visit_number),
  constraint emergency_visits_request_unique unique (organization_id, client_request_id),
  constraint emergency_visits_same_facility unique (id, facility_id, organization_id),
  constraint emergency_visits_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint emergency_visits_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint emergency_visits_encounter
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint emergency_visits_admission
    foreign key (admission_id, facility_id, organization_id) references public.admissions (id, facility_id, organization_id),
  constraint emergency_visits_triage_coherent check ((triage_level is null) = (triaged_at is null)),
  constraint emergency_visits_care_coherent
    check ((care_started_at is null) = (care_started_by is null)
           and (status not in ('IN_CARE', 'ORIENTED') or care_started_at is not null)
           and (status not in ('WAITING', 'CANCELLED') or care_started_at is null)),
  constraint emergency_visits_outcome_coherent
    check ((status in ('ORIENTED', 'CLOSED')) = (outcome is not null)
           and num_nonnulls(outcome, outcome_at, outcome_by) in (0, 3)
           and (outcome <> 'TRANSFERRED' or btrim(coalesce(destination, '')) <> '')
           and (coalesce(outcome, '') = 'DECEASED') = (died_at is not null)
           and (admission_id is null or outcome = 'HOSPITALIZED')
           and (outcome <> 'HOSPITALIZED' or admission_id is not null)
           -- Sans médecin des urgences : départ, réorientation, ou patient déjà pris en charge par un autre service.
           and case when care_started_at is null
                    then outcome in ('LEFT_WITHOUT_BEING_SEEN', 'REDIRECTED', 'HOSPITALIZED', 'SURGERY', 'MATERNITY')
                    else outcome not in ('LEFT_WITHOUT_BEING_SEEN', 'REDIRECTED') end),
  constraint emergency_visits_departure_coherent
    check ((status = 'CLOSED') = (departed_at is not null) and (departed_at is null) = (departed_by is null)
           and (departed_at is null or departed_at >= arrived_at)),
  constraint emergency_visits_cancel_coherent
    check ((status = 'CANCELLED') = (num_nonnulls(cancelled_at, cancelled_by, cancel_reason) = 3))
);
comment on table public.emergency_visits is 'Passage aux urgences (numéro URG), rattaché à une venue sans ticket de file.';
comment on column public.emergency_visits.status is
  'WAITING (attend) → IN_CARE (pris en charge) → ORIENTED (suite décidée) → CLOSED (parti) ; CANCELLED.';
create unique index emergency_visits_one_current on public.emergency_visits (patient_id)
  where status in ('WAITING', 'IN_CARE', 'ORIENTED');
create index emergency_visits_facility_status_idx on public.emergency_visits (facility_id, status, arrived_at);
create index emergency_visits_patient_idx on public.emergency_visits (patient_id, arrived_at desc);
create index emergency_visits_encounter_idx on public.emergency_visits (encounter_id);
create index emergency_visits_admission_idx on public.emergency_visits (admission_id) where admission_id is not null;

create table public.emergency_triages (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  visit_id        uuid          not null,
  level           smallint      not null check (level between 1 and 5),
  triaged_at      timestamptz   not null default now(),
  triaged_by      uuid          not null references public.profiles (id),
  -- Conscience (échelle AVPU) et douleur (0 à 10).
  consciousness   varchar(20)   check (consciousness in ('ALERT', 'VOICE', 'PAIN', 'UNRESPONSIVE')),
  pain_score      smallint      check (pain_score between 0 and 10),
  notes           varchar(1000),
  vital_signs_id  uuid          references public.vital_signs (id),
  -- Signes cochés, niveau proposé et raisons, tels qu'ils étaient ce jour-là.
  sign_ids        uuid[]        not null default '{}',
  suggested_level smallint      check (suggested_level between 1 and 5),
  suggestion      jsonb         not null default '[]' check (jsonb_typeof(suggestion) = 'array'),
  override_reason varchar(500)  check (btrim(override_reason) <> ''),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  -- Un niveau moins grave que celui proposé s'explique.
  constraint emergency_triages_override check (suggested_level is null or level <= suggested_level or override_reason is not null),
  constraint emergency_triages_visit
    foreign key (visit_id, facility_id, organization_id) references public.emergency_visits (id, facility_id, organization_id)
);
comment on table public.emergency_triages is 'Tri d''un patient des urgences ; un nouveau tri ajoute une ligne, rien ne se modifie.';
create index emergency_triages_visit_idx on public.emergency_triages (visit_id, triaged_at desc);

-- -----------------------------------------------------------------------------
-- Déclencheurs : numéro, traçabilité, verrous
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.emergency_visits
  for each row execute function app.assign_document_number('EMERGENCY', 'visit_number');

do $$
declare
  t text;
begin
  foreach t in array array['emergency_triage_levels', 'emergency_triage_signs', 'emergency_visits', 'emergency_triages'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    if t <> 'emergency_triages' then
      execute format('create trigger set_updated_at before update on public.%I
                        for each row execute function app.set_updated_at()', t);
    end if;
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(%L)',
                   t, case when t in ('emergency_triage_levels', 'emergency_triage_signs') then 'admin' else 'emergency' end);
  end loop;
end;
$$;

-- Rien ne s'efface ; un tri ne change pas ; un passage terminé ou annulé est figé, sauf l'identité complétée
-- plus tard et la réouverture quand l'installation dans un lit est annulée.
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
  if new.patient_id <> old.patient_id or new.facility_id <> old.facility_id or new.encounter_id <> old.encounter_id then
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
revoke all on function app.guard_emergency() from public;
do $$
declare
  t text;
begin
  foreach t in array array['emergency_visits', 'emergency_triages'] loop
    execute format('create trigger guard_emergency before update or delete on public.%I
                      for each row execute function app.guard_emergency()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_emergency()', t);
  end loop;
end;
$$;

-- La venue d'un passage en cours se termine ou s'annule depuis les urgences, pas depuis l'accueil.
create or replace function app.guard_emergency_encounter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'OPEN' and new.status <> 'OPEN' and exists (
       select 1 from public.emergency_visits v
       where v.encounter_id = new.id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')) then
    raise exception 'Ce patient est aux urgences : terminez ou annulez son passage depuis « Urgences ».'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_emergency_encounter() from public;
create trigger guard_emergency before update of status on public.encounters
  for each row execute function app.guard_emergency_encounter();

-- Malaise en pleine consultation : le brouillon attend le médecin des urgences, qui le continue. Signé entre-temps
-- par le premier médecin, il ne laisserait plus rien écrire aux urgences.
create or replace function app.guard_emergency_consultation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.emergency_visits v where v.encounter_id = new.encounter_id and v.status = 'WAITING') then
    raise exception 'Ce patient est passé aux urgences : le médecin des urgences continue cette consultation.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_emergency_consultation() from public;
create trigger guard_emergency before update of status on public.consultations
  for each row when (old.status = 'DRAFT' and new.status = 'SIGNED')
  execute function app.guard_emergency_consultation();

-- Un patient aux urgences n'est dans aucune file d'attente.
create or replace function app.guard_emergency_ticket()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.emergency_visits v
             where v.encounter_id = new.encounter_id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')) then
    raise exception 'Ce patient est aux urgences.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_emergency_ticket() from public;
create trigger guard_emergency before insert on public.queue_tickets
  for each row execute function app.guard_emergency_ticket();

-- Le nom d'un patient inconnu est corrigé sur sa fiche : son dossier n'est plus provisoire.
create or replace function app.complete_emergency_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.emergency_visits set identity_pending = false
  where patient_id = new.id and identity_pending;
  return null;
end;
$$;
revoke all on function app.complete_emergency_identity() from public;
create trigger complete_emergency_identity after update of last_name on public.patients
  for each row when (new.last_name is distinct from old.last_name)
  execute function app.complete_emergency_identity();

-- Suite d'une demande d'hospitalisation partie des urgences (patient déjà verrouillé par l'appelant) :
--   * installé dans un lit → passage et venue terminés ;
--   * demande annulée → le patient revient « pris en charge » ;
--   * installation annulée → le passage se rouvre, sauf si le patient a une autre venue en cours.
create or replace function app.follow_emergency_admission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit public.emergency_visits;
begin
  select v.* into v_visit from public.emergency_visits v
  where v.admission_id = new.id and v.status in ('ORIENTED', 'CLOSED')
  order by v.arrived_at desc limit 1;
  if not found then
    return null;
  end if;
  perform 1 from public.encounters e where e.id = v_visit.encounter_id for update;
  if v_visit.status = 'ORIENTED' and new.status = 'ADMITTED' then
    update public.emergency_visits
    set status = 'CLOSED', departed_at = greatest(new.admitted_at, arrived_at), departed_by = new.admitted_by
    where id = v_visit.id;
    update public.encounters set status = 'COMPLETED', closed_at = now() where id = v_visit.encounter_id and status = 'OPEN';
    perform app.emit_event('emergency.closed', 'emergency_visit', v_visit.id, v_visit.facility_id, '{}'::jsonb);
    perform app.emit_event('encounter.completed', 'encounter', v_visit.encounter_id, v_visit.facility_id);
  elsif v_visit.status = 'ORIENTED' and new.status = 'CANCELLED' then
    update public.emergency_visits
    set status = 'IN_CARE', outcome = null, outcome_at = null, outcome_by = null, outcome_notes = null, admission_id = null,
        revoke_reason = left('Demande d''hospitalisation annulée : ' || new.cancel_reason, 500)
    where id = v_visit.id;
    perform app.emit_event('emergency.outcome_revoked', 'emergency_visit', v_visit.id, v_visit.facility_id, '{}'::jsonb);
  elsif v_visit.status = 'CLOSED' and old.status = 'ADMITTED' and new.status = 'REQUESTED'
        and not exists (select 1 from public.encounters e where e.patient_id = new.patient_id and e.status = 'OPEN')
        and not exists (select 1 from public.emergency_visits v
                        where v.patient_id = new.patient_id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')) then
    if v_visit.care_started_at is null then
      -- Installé sans avoir vu le médecin des urgences : il attend de nouveau.
      update public.emergency_visits
      set status = 'WAITING', departed_at = null, departed_by = null, outcome = null, outcome_at = null, outcome_by = null,
          admission_id = null
      where id = v_visit.id;
    else
      update public.emergency_visits set status = 'ORIENTED', departed_at = null, departed_by = null where id = v_visit.id;
    end if;
    update public.encounters set status = 'OPEN', closed_at = null where id = v_visit.encounter_id;
    perform app.emit_event('emergency.reopened', 'emergency_visit', v_visit.id, v_visit.facility_id, '{}'::jsonb);
  end if;
  return null;
end;
$$;
revoke all on function app.follow_emergency_admission() from public;
create trigger follow_emergency after update of status on public.admissions
  for each row when (new.status is distinct from old.status)
  execute function app.follow_emergency_admission();

-- -----------------------------------------------------------------------------
-- Lecture
-- -----------------------------------------------------------------------------
alter table public.emergency_triage_levels enable row level security;
alter table public.emergency_triage_signs enable row level security;
alter table public.emergency_visits enable row level security;
alter table public.emergency_triages enable row level security;
create policy emergency_triage_levels_select on public.emergency_triage_levels
  for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy emergency_triage_signs_select on public.emergency_triage_signs
  for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy emergency_visits_select on public.emergency_visits
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('emergency.view_record', facility_id));
create policy emergency_triages_select on public.emergency_triages
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('emergency.view_record', facility_id));
revoke all on public.emergency_triage_levels, public.emergency_triage_signs, public.emergency_visits, public.emergency_triages from anon;
revoke insert, update, delete, truncate, references, trigger, maintain
  on public.emergency_triage_levels, public.emergency_triage_signs, public.emergency_visits, public.emergency_triages from authenticated;
grant select on public.emergency_triage_levels, public.emergency_triage_signs, public.emergency_visits, public.emergency_triages to authenticated;

-- Journal d'audit (sinon identique à 20261223000100).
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
              or (select app.has_permission('patient.view')))
         and (module <> 'hospitalization' or app.has_scoped_permission('hospitalization.view_record', facility_id))
         and (module <> 'emergency' or app.has_scoped_permission('emergency.view_record', facility_id)));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Passage verrouillé (patient, venue, passage), après contrôle de l'établissement et d'une des permissions
-- demandées. Sans accès aux urgences : même réponse que pour un passage inexistant.
create or replace function app.lock_emergency_visit(p_visit_id uuid, p_permissions text[], p_denied text,
                                                    p_expected_updated_at timestamptz)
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
     or not app.has_permission('emergency.view', v_row.facility_id) then
    raise exception 'Ce passage aux urgences est introuvable.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from unnest(p_permissions) c (code) where app.has_permission(c.code, v_row.facility_id)) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  perform 1 from public.patients p where p.id = v_row.patient_id for no key update;
  perform 1 from public.encounters e where e.id = v_row.encounter_id for update;
  select v.* into v_row from public.emergency_visits v where v.id = p_visit_id for update;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce passage a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_emergency_visit(uuid, text[], text, timestamptz) from public;

-- Arrivée : contrôles, venue (nouvelle, ou celle en cours, retirée de la file d'attente) et passage.
-- Patient déjà verrouillé par l'appelant.
create or replace function app.open_emergency_visit(
  p_patient public.patients, p_facility_id uuid, p_reason text, p_arrival_mode text, p_arrived_at timestamptz,
  p_accompanied_by text, p_allergies text, p_identity_pending boolean, p_request_id uuid)
returns public.emergency_visits
language plpgsql
set search_path = ''
as $$
declare
  v_reason    text := app.optional_text(p_reason, 200, 'Motif');
  v_at        timestamptz := app.stay_time(p_arrived_at, interval '12 hours', 'Heure d''arrivée');
  v_encounter public.encounters;
  v_day       date;
  v_daily     integer;
  v_resumed   boolean := false;
  v_ticket_id uuid;
  v_priority  text;
  v_row       public.emergency_visits;
begin
  if v_reason is null then
    raise exception 'Indiquez le motif de l''arrivée.' using errcode = '22023';
  end if;
  if p_arrival_mode is null
     or p_arrival_mode not in ('WALK_IN', 'AMBULANCE', 'RESCUE', 'POLICE', 'REFERRED', 'OTHER') then
    raise exception 'Indiquez comment le patient est arrivé.' using errcode = '22023';
  end if;
  if p_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.emergency_visits v
             where v.patient_id = p_patient.id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')) then
    raise exception 'Ce patient est déjà aux urgences.' using errcode = '22023';
  end if;
  if exists (select 1 from public.admissions a
             where a.patient_id = p_patient.id and a.facility_id = p_facility_id and a.status = 'ADMITTED') then
    raise exception 'Ce patient est hospitalisé : prévenez le service où il se trouve.' using errcode = '22023';
  end if;
  if exists (select 1 from public.admissions a
             where a.patient_id = p_patient.id and a.facility_id = p_facility_id and a.status = 'DISCHARGE_ORDERED') then
    raise exception 'La sortie d''hospitalisation de ce patient est décidée mais son départ n''est pas confirmé : confirmez-le d''abord dans « Hospitalisation ».'
      using errcode = '22023';
  end if;
  -- Bloc ou salle de naissance : un dossier d'hier jamais terminé, ou d'un autre établissement, n'empêche pas
  -- d'enregistrer une urgence.
  if exists (select 1 from public.surgeries s
             where s.patient_id = p_patient.id and s.facility_id = p_facility_id and s.status = 'IN_PROGRESS'
               and s.patient_in_room_at > now() - interval '24 hours')
     or exists (select 1 from public.deliveries d
                where d.patient_id = p_patient.id and d.facility_id = p_facility_id and d.status = 'IN_LABOR'
                  and d.admitted_at > now() - interval '24 hours') then
    raise exception 'Ce patient est au bloc opératoire ou en salle de naissance : prévenez ce service.' using errcode = '22023';
  end if;

  select e.* into v_encounter from public.encounters e
  where e.patient_id = p_patient.id and e.status = 'OPEN'
  for update;
  -- Patient de la salle d'attente, ou en pleine consultation, dont l'état s'aggrave : même venue, il quitte sa
  -- file. Une venue ancienne, d'un autre établissement ou dont l'acte médical est fini n'empêche jamais une
  -- arrivée : elle se termine, et une nouvelle commence. Un brouillon de consultation est toujours repris.
  if found then
    v_resumed := v_encounter.facility_id = p_facility_id
      and (exists (select 1 from public.consultations c where c.encounter_id = v_encounter.id and c.status = 'DRAFT')
           or (v_encounter.arrived_at > now() - interval '24 hours'
               and not exists (select 1 from public.consultations c where c.encounter_id = v_encounter.id)
               and not exists (select 1 from public.antenatal_visits a where a.encounter_id = v_encounter.id)));
    update public.queue_tickets set status = 'CANCELLED'
    where encounter_id = v_encounter.id and status in ('WAITING', 'CALLED', 'IN_SERVICE')
    returning id into v_ticket_id;
    if v_resumed then
      v_priority := v_encounter.priority;
      update public.encounters set priority = 'URGENT' where id = v_encounter.id;
      v_at := greatest(v_at, v_encounter.arrived_at);
    else
      update public.encounters set status = 'COMPLETED', closed_at = now() where id = v_encounter.id;
      perform app.emit_event('encounter.completed', 'encounter', v_encounter.id, v_encounter.facility_id);
      v_ticket_id := null;
    end if;
  end if;
  if not v_resumed then
    -- Numéro du jour : même verrou que open_encounter.
    v_day := app.org_today(p_patient.organization_id);
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('encounter_daily:' || p_facility_id::text || ':' || v_day::text, 0));
    select coalesce(max(e.daily_number), 0) + 1 into v_daily from public.encounters e
    where e.facility_id = p_facility_id and e.arrival_date = v_day;
    insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number, reason, priority,
                                   arrived_at)
    values (p_patient.organization_id, p_facility_id, p_patient.id, v_day, v_daily,
            -- Le motif réel reste sur le passage : la venue se lit aussi à l'accueil et à la caisse.
            'Urgences', 'URGENT', v_at)
    returning * into v_encounter;
    perform app.emit_event('encounter.opened', 'encounter', v_encounter.id, p_facility_id,
                           jsonb_build_object('priority', 'URGENT'));
  end if;

  insert into public.emergency_visits (organization_id, facility_id, patient_id, encounter_id, arrival_mode, accompanied_by,
                                       reason, arrived_at, registered_by, identity_pending, allergies, resumed_encounter,
                                       previous_priority, withdrawn_ticket_id, client_request_id)
  values (p_patient.organization_id, p_facility_id, p_patient.id, v_encounter.id, p_arrival_mode,
          app.optional_text(p_accompanied_by, 200, 'Accompagnant'), v_reason, v_at, auth.uid(), p_identity_pending,
          app.optional_text(p_allergies, 500, 'Allergies'), v_resumed, v_priority, v_ticket_id, p_request_id)
  returning * into v_row;
  perform app.emit_event('emergency.arrived', 'emergency_visit', v_row.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_encounter.id));
  return v_row;
end;
$$;
revoke all on function app.open_emergency_visit(public.patients, uuid, text, text, timestamptz, text, text, boolean, uuid)
  from public;

-- Ce que l'écran reçoit après un geste : l'accueil, qui enregistre et annule, ne lit pas le dossier.
create or replace function app.emergency_visit_result(p_visit public.emergency_visits)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('id', p_visit.id, 'visit_number', p_visit.visit_number, 'status', p_visit.status,
                            'patient_id', p_visit.patient_id, 'encounter_id', p_visit.encounter_id,
                            'admission_id', p_visit.admission_id, 'updated_at', p_visit.updated_at)
$$;
revoke all on function app.emergency_visit_result(public.emergency_visits) from public;

-- Droit d'enregistrer une arrivée, et rejeu du même envoi (double clic, réseau coupé).
create or replace function app.check_emergency_arrival(p_facility_id uuid, p_patient_id uuid, p_request_id uuid)
returns public.emergency_visits
language plpgsql
set search_path = ''
as $$
declare
  v_row public.emergency_visits;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('emergency.register', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une arrivée aux urgences.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('emergency_arrival:' || p_request_id::text, 0));
    select v.* into v_row from public.emergency_visits v
    where v.organization_id = app.current_organization_id() and v.client_request_id = p_request_id;
    if found and (v_row.registered_by <> auth.uid() or v_row.facility_id <> p_facility_id
                  or (p_patient_id is not null and v_row.patient_id <> p_patient_id)) then
      raise exception 'Cette arrivée a déjà été enregistrée avec d''autres données. Rechargez la page.' using errcode = '22023';
    end if;
  end if;
  return v_row;
end;
$$;
revoke all on function app.check_emergency_arrival(uuid, uuid, uuid) from public;

-- =============================================================================
-- Parcours
-- =============================================================================

create or replace function public.register_emergency_arrival(
  p_patient_id     uuid,
  p_facility_id    uuid,
  p_reason         text,
  p_arrival_mode   text,
  p_arrived_at     timestamptz default null,
  p_accompanied_by text        default null,
  p_allergies      text        default null,
  p_request_id     uuid        default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient public.patients;
  v_row     public.emergency_visits;
begin
  v_row := app.check_emergency_arrival(p_facility_id, p_patient_id, p_request_id);
  if v_row.id is null then
    select p.* into v_patient from public.patients p
    where p.id = p_patient_id and p.organization_id = app.current_organization_id()
    for no key update;
    if not found then
      raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
    end if;
    v_row := app.open_emergency_visit(v_patient, p_facility_id, p_reason, p_arrival_mode, p_arrived_at, p_accompanied_by,
                                      p_allergies, false, p_request_id);
  end if;
  return app.emergency_visit_result(v_row);
end;
$$;
comment on function public.register_emergency_arrival is
  'Enregistre l''arrivée d''un patient aux urgences (emergency.register) ; reprend sa venue en cours s''il était en salle d''attente.';

-- register_unknown_emergency : patient inconnu ou inconscient ; dossier provisoire « INCONNU », à
-- compléter sur la fiche patient (update_patient).
create or replace function public.register_unknown_emergency(
  p_facility_id    uuid,
  p_gender         text,
  p_estimated_age  integer,
  p_reason         text,
  p_arrival_mode   text,
  p_arrived_at     timestamptz default null,
  p_accompanied_by text        default null,
  p_request_id     uuid        default null,
  -- Avant 2 ans, l'âge se donne en mois : les repères d'un nourrisson en dépendent.
  p_estimated_age_months integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_patient public.patients;
  v_row     public.emergency_visits;
begin
  v_row := app.check_emergency_arrival(p_facility_id, null, p_request_id);
  if v_row.id is null then
    if p_gender is null or p_gender not in ('M', 'F', 'U') then
      raise exception 'Indiquez le sexe du patient, ou « indéterminé ».' using errcode = '22023';
    end if;
    if p_estimated_age is null or p_estimated_age not between 0 and 120 then
      raise exception 'Indiquez un âge estimé (0 à 120 ans).' using errcode = '22023';
    end if;
    if p_estimated_age < 2 and (p_estimated_age_months is null or p_estimated_age_months not between 0 and 23) then
      raise exception 'Avant 2 ans, indiquez l''âge estimé en mois (0 à 23).' using errcode = '22023';
    end if;
    insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date,
                                 birth_date_is_estimated)
    values (v_org, p_facility_id, 'INCONNU',
            'Urgences ' || to_char(now() at time zone (select o.timezone from public.organizations o where o.id = v_org),
                                   'DD-MM HH24"h"MI'),
            p_gender, (app.org_today(v_org) - case when p_estimated_age < 2 then make_interval(months => p_estimated_age_months)
                                                 else make_interval(years => p_estimated_age) end)::date, true)
    returning * into v_patient;
    perform app.emit_event('patient.registered', 'patient', v_patient.id, p_facility_id);
    v_row := app.open_emergency_visit(v_patient, p_facility_id, p_reason, p_arrival_mode, p_arrived_at, p_accompanied_by,
                                      null, true, p_request_id);
  end if;
  return app.emergency_visit_result(v_row);
end;
$$;
comment on function public.register_unknown_emergency is
  'Enregistre un patient inconnu ou inconscient avec un dossier provisoire (emergency.register).';

-- identify_emergency_patient : la nuit, l'infirmier ou le médecin complète lui-même un dossier provisoire.
create or replace function public.identify_emergency_patient(
  p_visit_id uuid, p_expected_updated_at timestamptz, p_last_name text, p_first_name text, p_gender text, p_birth_date date,
  p_birth_date_is_estimated boolean default false, p_phone text default null, p_contact_name text default null,
  p_contact_relationship text default null, p_contact_phone text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.emergency_visits;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.triage', 'emergency.treat'],
                                    'Vous n''avez pas le droit de compléter ce dossier.', p_expected_updated_at);
  if not v_row.identity_pending then
    raise exception 'Ce dossier n''est pas provisoire : il se corrige sur la fiche du patient.' using errcode = '22023';
  end if;
  perform app.validate_patient_fields(p_last_name, p_first_name, p_gender, p_birth_date, p_phone, null, null, null, null, null,
                                      null, null, p_contact_name, p_contact_relationship, p_contact_phone);
  if upper(btrim(p_last_name)) = 'INCONNU' then
    raise exception 'Indiquez le vrai nom du patient.' using errcode = '22023';
  end if;
  update public.patients
  set last_name = upper(btrim(p_last_name)), first_name = initcap(btrim(p_first_name)), gender = p_gender,
      birth_date = p_birth_date, birth_date_is_estimated = coalesce(p_birth_date_is_estimated, false),
      phone = coalesce(app.clean_text(p_phone), phone)
  where id = v_row.patient_id;
  if app.clean_text(p_contact_name) is not null then
    update public.patient_contacts
    set name = btrim(p_contact_name), relationship = app.clean_text(p_contact_relationship), phone = app.clean_text(p_contact_phone)
    where patient_id = v_row.patient_id and is_primary and status = 'ACTIVE';
    if not found then
      insert into public.patient_contacts (organization_id, patient_id, name, relationship, phone, is_primary)
      values (v_row.organization_id, v_row.patient_id, btrim(p_contact_name), app.clean_text(p_contact_relationship),
              app.clean_text(p_contact_phone), true);
    end if;
  end if;
  perform app.emit_event('patient.updated', 'patient', v_row.patient_id, v_row.facility_id);
  -- identity_pending vient d'être levé par le déclencheur de la fiche patient.
  select v.* into v_row from public.emergency_visits v where v.id = v_row.id;
  return app.emergency_visit_result(v_row);
end;
$$;
comment on function public.identify_emergency_patient is
  'Complète l''identité d''un patient inconnu pendant son passage (emergency.triage ou emergency.treat).';

-- Lignes d'une proposition de tri : une par signe, avec le niveau qu'elle donne. Seuils des constantes : outil
-- intégré OMS / CICR / MSF (« constantes à haut risque »), par âge ; tension : adulte seulement. Les paliers
-- « effondré », « trois constantes » et « tension très élevée » sont des choix provisoires, à valider.
create or replace function app.emergency_triage_reasons(
  p_organization_id uuid, p_age_days integer, p_sign_ids uuid[], p_consciousness text, p_pain_score integer, p_vitals public.vital_signs,
  p_pregnant boolean)
returns table (label text, level integer)
language sql
stable
set search_path = ''
as $$
  with t as (
    select coalesce(p_age_days, 10000) as days,
           case when p_age_days < 365 then 0 when p_age_days < 1826 then 1 when p_age_days < 4383 then 2 else 3 end as band
  ),
  v as (
    select v.* from t cross join lateral (values
      ('Ne réagit à rien',                               1, false, p_consciousness = 'UNRESPONSIVE'),
      ('Réagit seulement à la douleur',                  1, false, p_consciousness = 'PAIN'),
      ('Réagit seulement à la voix',                     2, false, p_consciousness = 'VOICE'),
      ('Douleur sévère (8 à 10)',                        2, false, p_pain_score >= 8),
      ('Douleur modérée (4 à 7)',                        3, false, p_pain_score between 4 and 7),
      ('Douleur légère (1 à 3)',                         4, false, p_pain_score between 1 and 3),
      ('Nourrisson de moins de 2 mois avec température anormale', 1, false,
         t.days < 61 and (p_vitals.temperature < 36 or p_vitals.temperature >= 38)),
      ('Nourrisson de moins de 2 mois',                  2, false, t.days < 61),
      ('Oxygène effondré (moins de 80 %)',               1, false, p_vitals.oxygen_saturation < 80),
      ('Pouls effondré (moins de 40)',                   1, false, t.band = 3 and p_vitals.heart_rate < 40),
      ('Respiration effondrée (moins de 8)',             1, false, p_vitals.respiratory_rate < 8),
      ('Tension effondrée (moins de 70)',                1, false, t.band = 3 and p_vitals.systolic_bp < 70),
      ('Température trop basse ou très élevée',          2, true, p_vitals.temperature < 36 or p_vitals.temperature > 39),
      ('Oxygène trop bas (moins de 92 %)',               2, true, p_vitals.oxygen_saturation < 92),
      ('Pouls trop lent ou trop rapide pour l''âge',     2, true,
         p_vitals.heart_rate < (array[90, 80, 70, 60])[t.band + 1] or p_vitals.heart_rate > (array[180, 160, 140, 130])[t.band + 1]),
      ('Respiration trop lente ou trop rapide pour l''âge', 2, true,
         p_vitals.respiratory_rate < (array[25, 20, 10, 10])[t.band + 1] or p_vitals.respiratory_rate > (array[50, 40, 30, 30])[t.band + 1]),
      ('Tension basse (moins de 90)',                    2, true, t.band = 3 and p_vitals.systolic_bp < 90),
      ('Tension très élevée pendant la grossesse',       2, false,
         p_pregnant and (p_vitals.systolic_bp >= 160 or p_vitals.diastolic_bp >= 110)),
      ('Tension très élevée',                            3, false,
         not p_pregnant and t.band = 3 and (p_vitals.systolic_bp >= 180 or p_vitals.diastolic_bp >= 120))
    ) as v (label, level, is_risk, applies)
    where v.applies
  )
  select s.name::text, s.level::integer from public.emergency_triage_signs s
  where s.organization_id = p_organization_id and s.id = any (p_sign_ids)
  union all
  select v.label, v.level from v
  union all
  select 'Au moins trois constantes anormales', 1 where (select count(*) from v where v.is_risk) >= 3
$$;
revoke all on function app.emergency_triage_reasons(uuid, integer, uuid[], text, integer, public.vital_signs, boolean) from public;

-- Constantes envoyées par l'écran, encore en texte. NULL sans constantes.
create or replace function app.emergency_vitals(p_vitals jsonb)
returns public.vital_signs
language plpgsql
immutable
set search_path = ''
as $$
declare
  v public.vital_signs;
begin
  if p_vitals is null or jsonb_typeof(p_vitals) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_vitals) <> 'object' then
    raise exception 'Constantes invalides.' using errcode = '22023';
  end if;
  v.temperature := (p_vitals ->> 'temperature')::numeric;
  v.heart_rate := (p_vitals ->> 'heart_rate')::smallint;
  v.respiratory_rate := (p_vitals ->> 'respiratory_rate')::smallint;
  v.systolic_bp := (p_vitals ->> 'systolic_bp')::smallint;
  v.diastolic_bp := (p_vitals ->> 'diastolic_bp')::smallint;
  v.oxygen_saturation := (p_vitals ->> 'oxygen_saturation')::smallint;
  v.weight := (p_vitals ->> 'weight')::numeric;
  v.height := (p_vitals ->> 'height')::numeric;
  return v;
exception when invalid_text_representation or numeric_value_out_of_range then
  raise exception 'Une constante est invalide.' using errcode = '22023';
end;
$$;
revoke all on function app.emergency_vitals(jsonb) from public;

-- Proposition de tri d'un passage : {"level": n ou null, "reasons": [{"label", "level"}]}. Une constante
-- absente de la saisie est reprise si elle date de moins d'une heure pendant cette venue.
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
    where s.encounter_id = p_visit.encounter_id and s.status = 'ACTIVE' and s.recorded_at > now() - interval '1 hour'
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
revoke all on function app.emergency_triage_suggestion(public.emergency_visits, uuid[], text, integer, public.vital_signs) from public;

-- suggest_emergency_triage : ce que l'écran affiche pendant la saisie, avant d'enregistrer.
create or replace function public.suggest_emergency_triage(
  p_visit_id uuid, p_sign_ids uuid[] default '{}', p_consciousness text default null, p_pain_score integer default null,
  p_vitals jsonb default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.emergency_visits;
begin
  select v.* into v_row from public.emergency_visits v
  where v.id = p_visit_id and v.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('emergency.triage', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de trier les patients des urgences.' using errcode = '42501';
  end if;
  return app.emergency_triage_suggestion(v_row, p_sign_ids, p_consciousness, p_pain_score, app.emergency_vitals(p_vitals));
end;
$$;
comment on function public.suggest_emergency_triage is
  'Niveau de tri proposé et ses raisons, sans rien enregistrer (emergency.triage).';

-- triage_emergency_patient : niveau de gravité, avec les constantes prises dans le même geste.
-- p_vitals : mêmes champs que record_vital_signs, sans le préfixe p_ ; vide = pas de constantes.
-- Possible aussi après la prise en charge : urgence vitale triée après coup, patient qui s'aggrave
-- (même en attendant son lit).
create or replace function public.triage_emergency_patient(
  p_visit_id            uuid,
  p_expected_updated_at timestamptz,
  p_level               integer,
  p_consciousness       text  default null,
  p_pain_score          integer default null,
  p_notes               text  default null,
  p_allergies           text  default null,
  p_location            text  default null,
  p_vitals              jsonb default null,
  p_sign_ids            uuid[] default '{}',
  p_override_reason     text  default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.emergency_visits;
  v_typed     public.vital_signs := app.emergency_vitals(p_vitals);
  v_vitals    public.vital_signs;
  v_suggested jsonb;
  v_override  text := app.optional_text(p_override_reason, 500, 'Explication');
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.triage'],
                                    'Vous n''avez pas le droit de trier les patients des urgences.', p_expected_updated_at);
  if v_row.status not in ('WAITING', 'IN_CARE', 'ORIENTED') or v_row.outcome is not distinct from 'DECEASED' then
    raise exception 'Ce passage est terminé ou annulé.' using errcode = '22023';
  end if;
  if p_level is null or p_level not between 1 and 5 then
    raise exception 'Choisissez un niveau de tri, de 1 à 5.' using errcode = '22023';
  end if;
  v_suggested := app.emergency_triage_suggestion(v_row, p_sign_ids, p_consciousness, p_pain_score, v_typed);
  if p_level > (v_suggested ->> 'level')::integer and v_override is null then
    raise exception 'Le niveau proposé est plus grave (niveau %) : %. Expliquez pourquoi vous choisissez un niveau moins grave.',
      v_suggested ->> 'level',
      (select string_agg(x.value ->> 'label', ' ; ') from jsonb_array_elements(v_suggested -> 'reasons') x
       where x.value ->> 'level' = v_suggested ->> 'level')
      using errcode = '22023', hint = 'OVERRIDE_REASON';
  end if;
  if p_level <= coalesce((v_suggested ->> 'level')::integer, 5) then
    v_override := null;
  end if;
  if num_nonnulls(v_typed.temperature, v_typed.heart_rate, v_typed.respiratory_rate, v_typed.systolic_bp, v_typed.diastolic_bp,
                  v_typed.oxygen_saturation, v_typed.weight, v_typed.height) > 0 then
    v_vitals := public.record_vital_signs(
      p_patient_id        => v_row.patient_id,
      p_facility_id       => v_row.facility_id,
      p_encounter_id      => v_row.encounter_id,
      p_temperature       => v_typed.temperature,
      p_heart_rate        => v_typed.heart_rate::integer,
      p_respiratory_rate  => v_typed.respiratory_rate::integer,
      p_systolic_bp       => v_typed.systolic_bp::integer,
      p_diastolic_bp      => v_typed.diastolic_bp::integer,
      p_oxygen_saturation => v_typed.oxygen_saturation::integer,
      p_weight            => v_typed.weight,
      p_height            => v_typed.height);
  end if;
  insert into public.emergency_triages (organization_id, facility_id, visit_id, level, triaged_by, consciousness, pain_score,
                                        notes, vital_signs_id, sign_ids, suggested_level, suggestion, override_reason)
  values (v_row.organization_id, v_row.facility_id, v_row.id, p_level, auth.uid(), p_consciousness, p_pain_score,
          app.optional_text(p_notes, 1000, 'Remarques'), v_vitals.id, coalesce(p_sign_ids, '{}'),
          (v_suggested ->> 'level')::smallint, v_suggested -> 'reasons', v_override);
  update public.emergency_visits
  set triage_level = p_level, triaged_at = now(),
      allergies = coalesce(app.optional_text(p_allergies, 500, 'Allergies'), allergies),
      location = coalesce(app.optional_text(p_location, 50, 'Emplacement'), location)
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('emergency.triaged', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.emergency_visit_result(v_row);
end;
$$;
comment on function public.triage_emergency_patient is
  'Trie un patient, avec ses signes et ses constantes (emergency.triage) ; un nouveau tri s''ajoute aux précédents. Un niveau moins grave que celui proposé s''explique (hint OVERRIDE_REASON).';

-- start_emergency_care : le médecin prend le patient en charge ; ouvre la consultation de la venue.
-- Possible avant le tri (urgence vitale).
create or replace function public.start_emergency_care(p_visit_id uuid, p_expected_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row          public.emergency_visits;
  v_consultation public.consultations;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.treat'],
                                    'Seul un médecin prend un patient en charge.', p_expected_updated_at);
  if v_row.status <> 'WAITING' then
    raise exception 'Ce patient est déjà pris en charge, ou son passage est terminé.' using errcode = '22023';
  end if;
  if not app.has_permission('consultation.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de rédiger une consultation.' using errcode = '42501';
  end if;
  -- Malaise en pleine consultation : son brouillon continue ici, au nom du médecin des urgences.
  select c.* into v_consultation from public.consultations c where c.encounter_id = v_row.encounter_id for update;
  if not found then
    insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, doctor_id, reason)
    values (v_row.organization_id, v_row.facility_id, v_row.patient_id, v_row.encounter_id, auth.uid(), v_row.reason)
    returning * into v_consultation;
  elsif v_consultation.status = 'DRAFT' and v_consultation.doctor_id <> auth.uid() then
    perform app.emit_event('consultation.taken_over', 'consultation', v_consultation.id, v_row.facility_id,
                           jsonb_build_object('previous_doctor_id', v_consultation.doctor_id));
    update public.consultations set doctor_id = auth.uid(), takeover_reason = 'Patient passé aux urgences'
    where id = v_consultation.id;
    update public.prescriptions set prescriber_id = auth.uid() where consultation_id = v_consultation.id;
  end if;
  update public.emergency_visits set status = 'IN_CARE', care_started_at = now(), care_started_by = auth.uid()
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('consultation.started', 'consultation', v_consultation.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_row.encounter_id));
  perform app.emit_event('emergency.care_started', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.emergency_visit_result(v_row) || jsonb_build_object('consultation_id', v_consultation.id);
end;
$$;
comment on function public.start_emergency_care is
  'Prend en charge un patient des urgences et ouvre sa consultation (emergency.treat), même avant le tri.';

-- update_emergency_visit : emplacement, observation, allergies (l'écran envoie toujours les trois).
create or replace function public.update_emergency_visit(
  p_visit_id uuid, p_expected_updated_at timestamptz, p_location text, p_in_observation boolean, p_allergies text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.emergency_visits;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.triage', 'emergency.treat'],
                                    'Vous n''avez pas le droit de modifier ce passage.', p_expected_updated_at);
  if v_row.status not in ('WAITING', 'IN_CARE', 'ORIENTED') then
    raise exception 'Ce passage aux urgences est terminé ou annulé.' using errcode = '22023';
  end if;
  if coalesce(p_in_observation, false) and v_row.status = 'WAITING' then
    raise exception 'L''observation commence après la prise en charge par le médecin.' using errcode = '22023';
  end if;
  update public.emergency_visits
  set location = app.optional_text(p_location, 50, 'Emplacement'),
      observation_since = case when coalesce(p_in_observation, false) then coalesce(observation_since, now()) end,
      allergies = app.optional_text(p_allergies, 500, 'Allergies')
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('emergency.updated', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.emergency_visit_result(v_row);
end;
$$;
comment on function public.update_emergency_visit is
  'Met à jour l''emplacement, l''observation et les allergies (emergency.triage ou emergency.treat).';

-- decide_emergency_outcome : le médecin décide la suite, consultation signée. Hospitalisation : la demande
-- part dans le même geste (ou celle déjà faite est reprise).
create or replace function public.decide_emergency_outcome(
  p_visit_id             uuid,
  p_expected_updated_at  timestamptz,
  p_outcome              text,
  p_notes                text        default null,
  p_destination          text        default null,
  p_died_at              timestamptz default null,
  p_service_id           uuid        default null,
  p_attending_doctor_id  uuid        default null,
  p_admission_reason     text        default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row         public.emergency_visits;
  v_patient     public.patients;
  v_admission   public.admissions;
  v_destination text := app.optional_text(p_destination, 200, 'Établissement d''accueil');
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.treat'], 'Seul un médecin décide la suite.',
                                    p_expected_updated_at);
  if v_row.status <> 'IN_CARE' then
    raise exception 'Ce patient n''est pas pris en charge, ou la suite est déjà décidée.' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('HOME', 'HOSPITALIZED', 'SURGERY', 'MATERNITY', 'TRANSFERRED', 'AGAINST_ADVICE',
                                            'ABSCONDED', 'DECEASED') then
    raise exception 'Choisissez la suite du passage.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.consultations c where c.encounter_id = v_row.encounter_id and c.status = 'SIGNED') then
    raise exception 'Signez d''abord la consultation des urgences.' using errcode = '22023';
  end if;
  select p.* into v_patient from public.patients p where p.id = v_row.patient_id;
  if v_patient.status = 'DECEASED' and p_outcome <> 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé : choisissez « décès ».' using errcode = '22023';
  end if;
  if p_outcome = 'TRANSFERRED' and v_destination is null then
    raise exception 'Indiquez l''établissement d''accueil.' using errcode = '22023';
  end if;
  if p_outcome = 'SURGERY' and not exists (
       select 1 from public.surgeries s where s.patient_id = v_row.patient_id and s.facility_id = v_row.facility_id
         and (s.status in ('REQUESTED', 'SCHEDULED', 'IN_PROGRESS')
              or (s.status <> 'CANCELLED' and s.patient_in_room_at > v_row.arrived_at - interval '1 hour'))) then
    raise exception 'Demandez d''abord l''intervention au bloc opératoire.' using errcode = '22023';
  end if;
  if p_outcome = 'MATERNITY' and v_patient.gender = 'M' then
    raise exception 'Ce patient est enregistré comme un homme.' using errcode = '22023';
  end if;
  if p_outcome = 'DECEASED' then
    if p_died_at is null then
      raise exception 'Indiquez la date et l''heure du décès.' using errcode = '22023';
    end if;
    -- Un patient peut arriver déjà décédé.
    if not isfinite(p_died_at) or p_died_at > now() + interval '5 minutes' or p_died_at < v_row.arrived_at - interval '7 days' then
      raise exception 'L''heure du décès ne peut être ni dans le futur, ni plus de 7 jours avant l''arrivée.'
        using errcode = '22023';
    end if;
    perform app.check_not_in_theatre(v_row.patient_id);
  elsif p_died_at is not null then
    raise exception 'L''heure du décès ne se remplit que pour un décès.' using errcode = '22023';
  end if;

  if p_outcome = 'HOSPITALIZED' then
    select a.* into v_admission from public.admissions a
    where a.patient_id = v_row.patient_id and a.status in ('REQUESTED', 'ADMITTED', 'DISCHARGE_ORDERED');
    if not found then
      v_admission := public.request_admission(
        p_patient_id => v_row.patient_id, p_facility_id => v_row.facility_id, p_service_id => p_service_id,
        p_admission_type => 'URGENT', p_reason => p_admission_reason, p_attending_doctor_id => p_attending_doctor_id,
        p_encounter_id => v_row.encounter_id);
    elsif v_admission.facility_id <> v_row.facility_id then
      raise exception 'Ce patient a une hospitalisation en cours dans un autre établissement.' using errcode = '22023';
    end if;
  end if;

  update public.emergency_visits
  set status = 'ORIENTED', outcome = p_outcome, outcome_at = now(), outcome_by = auth.uid(),
      outcome_notes = app.optional_text(p_notes, 2000, 'Consignes'),
      destination = case when p_outcome = 'TRANSFERRED' then v_destination end,
      died_at = case when p_outcome = 'DECEASED' then least(p_died_at, now()) end,
      admission_id = v_admission.id, observation_since = null
  where id = v_row.id
  returning * into v_row;

  if p_outcome = 'DECEASED' then
    update public.patients set status = 'DECEASED' where id = v_row.patient_id and status <> 'DECEASED';
    update public.pregnancies
    set status = 'ENDED', end_type = 'MATERNAL_DEATH', end_reason = 'Décès aux urgences.', ended_at = now(), ended_by = auth.uid()
    where patient_id = v_row.patient_id and status = 'ONGOING';
  end if;
  perform app.emit_event('emergency.oriented', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);

  -- Déjà installé dans un lit (demande faite avant la fin du passage) : plus rien à attendre.
  if v_admission.status in ('ADMITTED', 'DISCHARGE_ORDERED') then
    v_row := app.close_emergency_visit(v_row, now());
  end if;
  return app.emergency_visit_result(v_row);
end;
$$;
comment on function public.decide_emergency_outcome is
  'Décide la suite d''un passage aux urgences, consultation signée (emergency.treat) ; un décès met à jour le dossier du patient.';

-- Termine le passage et sa venue.
create or replace function app.close_emergency_visit(p_visit public.emergency_visits, p_at timestamptz)
returns public.emergency_visits
language plpgsql
set search_path = ''
as $$
declare
  v_row public.emergency_visits;
begin
  update public.emergency_visits
  set status = 'CLOSED', departed_at = greatest(p_at, arrived_at), departed_by = auth.uid(), observation_since = null
  where id = p_visit.id
  returning * into v_row;
  update public.encounters set status = 'COMPLETED', closed_at = now() where id = v_row.encounter_id and status = 'OPEN';
  perform app.emit_event('emergency.closed', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  perform app.emit_event('encounter.completed', 'encounter', v_row.encounter_id, v_row.facility_id);
  return v_row;
end;
$$;
revoke all on function app.close_emergency_visit(public.emergency_visits, timestamptz) from public;

-- revoke_emergency_outcome : la décision est annulée avant le départ. Jamais un décès. La demande
-- d'hospitalisation partie des urgences est annulée avec elle.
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
  if v_admission.status = 'REQUESTED' and v_admission.encounter_id = v_row.encounter_id then
    perform public.cancel_admission(v_admission.id, v_admission.updated_at, v_reason);
  end if;
  perform app.emit_event('emergency.outcome_revoked', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.emergency_visit_result(v_row);
end;
$$;
comment on function public.revoke_emergency_outcome is
  'Annule la suite décidée, avant le départ (emergency.treat) ; jamais un décès.';

-- confirm_emergency_departure : le patient a quitté les urgences.
create or replace function public.confirm_emergency_departure(p_visit_id uuid, p_expected_updated_at timestamptz,
                                                              p_departed_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.emergency_visits;
  v_at  timestamptz;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.triage', 'emergency.treat'],
                                    'Vous n''avez pas le droit de confirmer un départ.', p_expected_updated_at);
  if v_row.status <> 'ORIENTED' then
    raise exception 'Le médecin doit d''abord décider la suite.' using errcode = '22023';
  end if;
  if v_row.outcome = 'HOSPITALIZED' then
    raise exception 'Ce patient attend un lit : son passage se termine quand il y est installé.' using errcode = '22023';
  end if;
  if v_row.outcome <> 'DECEASED' and exists (select 1 from public.patients p where p.id = v_row.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est décédé depuis la décision : le médecin l''annule et déclare le décès.' using errcode = '22023';
  end if;
  v_at := app.stay_time(p_departed_at, interval '2 days', 'Heure de départ');
  if date_trunc('minute', v_at) < date_trunc('minute', v_row.care_started_at) then
    raise exception 'Le départ ne peut pas précéder la prise en charge.' using errcode = '22023';
  end if;
  return app.emergency_visit_result(app.close_emergency_visit(v_row, v_at));
end;
$$;
comment on function public.confirm_emergency_departure is
  'Confirme le départ des urgences (emergency.triage ou emergency.treat) et termine la venue ; jamais bloqué par un impayé.';

-- Service qui a déjà pris en charge un patient encore « en attente » aux urgences : lit, bloc ou maternité.
create or replace function app.emergency_takeover(p_visit public.emergency_visits, out outcome text, out admission_id uuid)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_since timestamptz := p_visit.arrived_at - interval '1 hour';
begin
  -- Prise en charge commencée depuis l'arrivée, même déjà terminée quand quelqu'un met le tableau à jour.
  select 'HOSPITALIZED', a.id into outcome, admission_id from public.admissions a
  where a.patient_id = p_visit.patient_id and a.facility_id = p_visit.facility_id
    and (a.status = 'ADMITTED' or (a.status in ('DISCHARGE_ORDERED', 'DISCHARGED') and a.admitted_at > v_since))
  order by a.admitted_at desc limit 1;
  if found then
    return;
  end if;
  if exists (select 1 from public.surgeries s
             where s.patient_id = p_visit.patient_id and s.facility_id = p_visit.facility_id
               and s.status <> 'CANCELLED' and s.patient_in_room_at > v_since) then
    outcome := 'SURGERY';
  elsif exists (select 1 from public.deliveries d
                where d.patient_id = p_visit.patient_id and d.facility_id = p_visit.facility_id
                  and d.status <> 'CANCELLED' and d.admitted_at > v_since) then
    outcome := 'MATERNITY';
  end if;
end;
$$;
revoke all on function app.emergency_takeover(public.emergency_visits) from public;

-- hand_over_emergency_visit : femme en travail partie droit en maternité, patient monté dans un lit ou au bloc
-- sans attendre le médecin des urgences. La suite se déduit de sa prise en charge là-bas.
create or replace function public.hand_over_emergency_visit(p_visit_id uuid, p_expected_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.emergency_visits;
  v_over record;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.triage', 'emergency.treat'],
                                    'Vous n''avez pas le droit de terminer ce passage.', p_expected_updated_at);
  if v_row.status <> 'WAITING' then
    raise exception 'Ce patient est déjà pris en charge : c''est au médecin de décider la suite.' using errcode = '22023';
  end if;
  select * into v_over from app.emergency_takeover(v_row);
  if v_over.outcome is null then
    raise exception 'Aucun autre service n''a encore pris ce patient en charge (lit, bloc ou maternité).' using errcode = '22023';
  end if;
  update public.emergency_visits
  set status = 'CLOSED', outcome = v_over.outcome, admission_id = v_over.admission_id, outcome_at = now(), outcome_by = auth.uid(),
      departed_at = now(), departed_by = auth.uid()
  where id = v_row.id
  returning * into v_row;
  return app.emergency_visit_result(app.close_emergency_visit(v_row, v_row.departed_at));
end;
$$;
comment on function public.hand_over_emergency_visit is
  'Termine le passage d''un patient qu''un autre service a déjà pris en charge (emergency.triage ou emergency.treat).';

-- close_unseen_emergency : le patient est parti avant de voir un médecin.
create or replace function public.close_unseen_emergency(p_visit_id uuid, p_expected_updated_at timestamptz, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.emergency_visits;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.triage', 'emergency.treat'],
                                    'Vous n''avez pas le droit de noter ce départ.', p_expected_updated_at);
  if v_row.status <> 'WAITING' then
    raise exception 'Ce patient a déjà vu un médecin : c''est au médecin de décider la suite.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patients p where p.id = v_row.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est enregistré comme décédé : un médecin le prend en charge et déclare le décès.' using errcode = '22023';
  end if;
  if (app.emergency_takeover(v_row)).outcome is not null then
    raise exception 'Ce patient est déjà pris en charge dans un lit, au bloc ou en maternité : terminez son passage avec « Pris en charge ailleurs ».'
      using errcode = '22023';
  end if;
  update public.emergency_visits
  set status = 'CLOSED', outcome = 'LEFT_WITHOUT_BEING_SEEN', outcome_at = now(), outcome_by = auth.uid(),
      outcome_notes = app.optional_text(p_notes, 2000, 'Remarque'), departed_at = now(), departed_by = auth.uid()
  where id = v_row.id
  returning * into v_row;
  return app.emergency_visit_result(app.close_emergency_visit(v_row, v_row.departed_at));
end;
$$;
comment on function public.close_unseen_emergency is
  'Note le départ d''un patient qui n''a pas vu de médecin (emergency.triage ou emergency.treat).';

-- redirect_emergency_visit : cas non urgent, après le tri, renvoyé vers la consultation ordinaire. La venue
-- continue dans la file d'attente, sans priorité ; constantes déjà prises : poste suivant.
create or replace function public.redirect_emergency_visit(p_visit_id uuid, p_expected_updated_at timestamptz, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.emergency_visits;
  v_queue public.queues;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.triage', 'emergency.treat'],
                                    'Vous n''avez pas le droit de réorienter ce patient.', p_expected_updated_at);
  if v_row.status <> 'WAITING' then
    raise exception 'Ce patient est déjà pris en charge : c''est au médecin de décider la suite.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patients p where p.id = v_row.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est enregistré comme décédé : un médecin le prend en charge et déclare le décès.' using errcode = '22023';
  end if;
  if (app.emergency_takeover(v_row)).outcome is not null then
    raise exception 'Ce patient est déjà pris en charge dans un lit, au bloc ou en maternité : terminez son passage avec « Pris en charge ailleurs ».'
      using errcode = '22023';
  end if;
  if v_row.triage_level is null then
    raise exception 'Triez d''abord ce patient.' using errcode = '22023';
  end if;
  if v_row.triage_level < 4 then
    raise exception 'Seul un patient trié au niveau 4 ou 5 peut être renvoyé vers la consultation ordinaire.' using errcode = '22023';
  end if;
  select q.* into v_queue from public.queues q
  where q.facility_id = v_row.facility_id and q.is_active
    and (q.serve_permission <> 'vitals.create' or not exists (
           select 1 from public.vital_signs s where s.encounter_id = v_row.encounter_id and s.status = 'ACTIVE'))
  order by q.step_order limit 1;
  if v_queue.id is null then
    raise exception 'Aucune file d''attente active pour cet établissement.' using errcode = '22023';
  end if;
  update public.emergency_visits
  set status = 'CLOSED', outcome = 'REDIRECTED', outcome_at = now(), outcome_by = auth.uid(),
      outcome_notes = app.optional_text(p_notes, 2000, 'Remarque'), departed_at = now(), departed_by = auth.uid()
  where id = v_row.id
  returning * into v_row;
  update public.encounters set priority = 'NORMAL' where id = v_row.encounter_id;
  insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority)
  values (v_row.organization_id, v_row.facility_id, v_row.encounter_id, v_row.patient_id, v_queue.id, 'NORMAL');
  perform app.emit_event('emergency.redirected', 'emergency_visit', v_row.id, v_row.facility_id,
                         jsonb_build_object('queue_code', v_queue.code));
  return app.emergency_visit_result(v_row) || jsonb_build_object('queue_name', v_queue.name);
end;
$$;
comment on function public.redirect_emergency_visit is
  'Renvoie un cas non urgent (niveau 4 ou 5) dans la file de consultation ordinaire (emergency.triage ou emergency.treat).';

-- cancel_emergency_visit : arrivée enregistrée par erreur.
create or replace function public.cancel_emergency_visit(p_visit_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.emergency_visits;
  v_reason text;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.register', 'emergency.triage'],
                                    'Vous n''avez pas le droit d''annuler une arrivée.', p_expected_updated_at);
  v_reason := app.hospitalization_reason(p_reason, 200);
  if v_row.status <> 'WAITING' then
    raise exception 'Ce patient est déjà pris en charge, ou son passage est terminé.' using errcode = '22023';
  end if;
  -- Un patient trié disparaîtrait du tableau : c'est à un soignant de l'annuler.
  if (v_row.triage_level is not null or exists (
        select 1 from public.vital_signs s where s.encounter_id = v_row.encounter_id and s.status = 'ACTIVE'
          and s.recorded_at >= v_row.created_at))
     and not app.has_permission('emergency.triage', v_row.facility_id) then
    raise exception 'Ce patient a déjà été examiné : demandez à l''infirmier d''annuler son arrivée.' using errcode = '42501';
  end if;
  if not v_row.resumed_encounter
     and exists (select 1 from public.invoices i where i.encounter_id = v_row.encounter_id and i.status <> 'CANCELLED') then
    raise exception 'Cette venue a déjà une facture : notez plutôt le départ du patient.' using errcode = '22023';
  end if;
  update public.emergency_visits
  set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = v_row.id
  returning * into v_row;
  if v_row.resumed_encounter then
    -- Le patient attendait déjà en consultation : il retrouve sa place dans sa file.
    update public.encounters set priority = coalesce(v_row.previous_priority, 'NORMAL') where id = v_row.encounter_id;
    insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority, enqueued_at,
                                      requeued_at, no_show_count, previous_ticket_id)
    select t.organization_id, t.facility_id, t.encounter_id, t.patient_id, t.queue_id, t.priority, t.enqueued_at, t.requeued_at,
           t.no_show_count, t.previous_ticket_id
    from public.queue_tickets t where t.id = v_row.withdrawn_ticket_id;
  else
    update public.encounters
    set status = 'CANCELLED', closed_at = now(), cancel_reason = 'Arrivée aux urgences enregistrée par erreur'
    where id = v_row.encounter_id;
    perform app.emit_event('encounter.cancelled', 'encounter', v_row.encounter_id, v_row.facility_id);
  end if;
  perform app.emit_event('emergency.cancelled', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.emergency_visit_result(v_row);
end;
$$;
comment on function public.cancel_emergency_visit is
  'Annule une arrivée enregistrée par erreur, avant la prise en charge (emergency.register ou emergency.triage).';

-- =============================================================================
-- Lecture et réglages
-- =============================================================================

-- emergency_board : patients présents aux urgences. Sans tri d'abord, puis du plus grave au moins grave ;
-- ensuite les patients pris en charge, puis ceux qui attendent leur départ. Le dossier (suite décidée,
-- allergies) reste vide pour qui n'a pas emergency.view_record.
create or replace function public.emergency_board(p_facility_id uuid)
returns table (
  visit_id                uuid,
  visit_number            varchar,
  status                  varchar,
  updated_at              timestamptz,
  encounter_id            uuid,
  daily_number            integer,
  patient_id              uuid,
  patient_number          varchar,
  last_name               varchar,
  first_name              varchar,
  middle_name             varchar,
  gender                  varchar,
  birth_date              date,
  birth_date_is_estimated boolean,
  identity_pending        boolean,
  reason                  varchar,
  arrival_mode            varchar,
  arrived_at              timestamptz,
  triage_level            smallint,
  triage_name             varchar,
  triaged_at              timestamptz,
  -- Heure limite pour voir le médecin ; vide sans tri ou sans délai réglé.
  see_before              timestamptz,
  location                varchar,
  observation_since       timestamptz,
  care_started_at         timestamptz,
  doctor_name             varchar,
  allergies               varchar,
  outcome                 varchar,
  reserved_bed            varchar
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_record boolean;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('emergency.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir les urgences.' using errcode = '42501';
  end if;
  v_record := app.has_permission('emergency.view_record', p_facility_id);
  return query
  select v.id, v.visit_number, v.status, v.updated_at, v.encounter_id, e.daily_number, p.id, p.patient_number,
         p.last_name, p.first_name, p.middle_name, p.gender::varchar, p.birth_date, p.birth_date_is_estimated,
         v.identity_pending, v.reason, v.arrival_mode, v.arrived_at, v.triage_level, l.name, v.triaged_at,
         v.arrived_at + make_interval(mins => l.max_wait_minutes), v.location, v.observation_since, v.care_started_at,
         d.display_name::varchar,
         case when v_record then v.allergies end, case when v_record then v.outcome end, case when v_record then b.code end
  from public.emergency_visits v
  join public.encounters e on e.id = v.encounter_id
  join public.patients p on p.id = v.patient_id
  left join public.emergency_triage_levels l on l.organization_id = v.organization_id and l.level = v.triage_level
  left join public.consultations c on c.encounter_id = v.encounter_id
  left join public.profiles d on d.id = c.doctor_id
  left join public.admissions a on a.id = v.admission_id
  left join public.beds b on b.id = a.reserved_bed_id
  where v.facility_id = p_facility_id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')
  order by case v.status when 'WAITING' then 0 when 'IN_CARE' then 1 else 2 end,
           v.triage_level nulls first, v.arrived_at, v.visit_number;
end;
$$;
comment on function public.emergency_board is 'Patients présents aux urgences, dans l''ordre de passage (emergency.view).';

create or replace function public.set_emergency_triage_level(
  p_level integer, p_name text, p_max_wait_minutes integer, p_description text default null)
returns public.emergency_triage_levels
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := app.optional_text(p_name, 50, 'Nom');
  v_row  public.emergency_triage_levels;
begin
  -- Réglage commun à tous les établissements.
  if app.current_organization_id() is null or not app.has_scoped_permission('admin.manage_settings', null) then
    raise exception 'Vous n''avez pas le droit de régler les niveaux de tri.' using errcode = '42501';
  end if;
  if p_level is null or p_level not between 1 and 5 then
    raise exception 'Niveau de tri : de 1 à 5.' using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'Indiquez le nom du niveau.' using errcode = '22023';
  end if;
  if p_max_wait_minutes is null or p_max_wait_minutes not between 0 and 1440 then
    raise exception 'Délai maximal : de 0 à 1440 minutes.' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('emergency_levels:' || app.current_organization_id()::text, 0));
  -- Un niveau plus grave n'attend jamais plus longtemps qu'un niveau moins grave.
  if exists (select 1 from public.emergency_triage_levels l
             where l.organization_id = app.current_organization_id()
               and ((l.level < p_level and l.max_wait_minutes > p_max_wait_minutes)
                    or (l.level > p_level and l.max_wait_minutes < p_max_wait_minutes))) then
    raise exception 'Un niveau plus grave ne peut pas attendre plus longtemps qu''un niveau moins grave.' using errcode = '22023';
  end if;
  insert into public.emergency_triage_levels (organization_id, level, name, max_wait_minutes, description)
  values (app.current_organization_id(), p_level, v_name, p_max_wait_minutes, app.optional_text(p_description, 300, 'Description'))
  on conflict (organization_id, level) do update
    set name = excluded.name, max_wait_minutes = excluded.max_wait_minutes, description = excluded.description
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_emergency_triage_level is 'Règle le nom et le délai d''un niveau de tri (admin.manage_settings).';

-- set_emergency_triage_sign : ajoute (p_id vide) ou modifie un signe de gravité ; il se désactive, jamais effacé.
create or replace function public.set_emergency_triage_sign(
  p_id uuid, p_name text, p_level integer, p_category text, p_is_active boolean default true)
returns public.emergency_triage_signs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := app.optional_text(p_name, 150, 'Signe');
  v_row  public.emergency_triage_signs;
begin
  if app.current_organization_id() is null or not app.has_scoped_permission('admin.manage_settings', null) then
    raise exception 'Vous n''avez pas le droit de régler les signes de gravité.' using errcode = '42501';
  end if;
  if v_name is null then
    raise exception 'Décrivez le signe de gravité.' using errcode = '22023';
  end if;
  if p_level is null or p_level not between 1 and 5 then
    raise exception 'Niveau de tri : de 1 à 5.' using errcode = '22023';
  end if;
  if p_category is null or p_category not in ('VITAL', 'MEDICAL', 'TRAUMA', 'CHILD', 'PREGNANCY', 'LOCAL') then
    raise exception 'Choisissez le groupe de ce signe.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.emergency_triage_signs (organization_id, name, level, category, is_active)
    values (app.current_organization_id(), v_name, p_level, p_category, coalesce(p_is_active, true))
    returning * into v_row;
  else
    update public.emergency_triage_signs
    set name = v_name, level = p_level, category = p_category, is_active = coalesce(p_is_active, true)
    where id = p_id and organization_id = app.current_organization_id()
    returning * into v_row;
    if not found then
      raise exception 'Ce signe est introuvable.' using errcode = 'P0002';
    end if;
  end if;
  return v_row;
exception when unique_violation then
  raise exception 'Ce signe existe déjà.' using errcode = '22023';
end;
$$;
comment on function public.set_emergency_triage_sign is 'Ajoute ou modifie un signe de gravité du tri (admin.manage_settings).';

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
      'register_emergency_arrival', 'register_unknown_emergency', 'triage_emergency_patient', 'start_emergency_care',
      'update_emergency_visit', 'decide_emergency_outcome', 'revoke_emergency_outcome', 'confirm_emergency_departure',
      'close_unseen_emergency', 'redirect_emergency_visit', 'cancel_emergency_visit', 'emergency_board',
      'set_emergency_triage_level', 'set_emergency_triage_sign', 'suggest_emergency_triage', 'identify_emergency_patient',
      'hand_over_emergency_visit')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
