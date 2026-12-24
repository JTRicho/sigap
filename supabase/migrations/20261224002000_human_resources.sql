-- =============================================================================
-- Ressources humaines (1re tranche) : postes, dossiers du personnel, contrats et avenants, diplômes, annuaire, alertes.
-- Note de conception : « SIGAP — Note de conception des ressources humaines ».
--   * Un agent existe sans compte SIGAP ; le compte se relie au dossier, et un compte n'a qu'un dossier.
--   * L'annuaire (nom, poste, service, téléphone du travail) est ouvert à tout le personnel ; l'identité et les salaires, non.
--   * Le salaire vit dans les conditions d'un contrat (contract_terms) : une augmentation ajoute une ligne, rien ne s'écrase.
--   * Les RH proposent un contrat ou un changement de salaire ; le directeur ou le directeur financier l'accepte,
--     jamais pour lui-même ni pour ce qu'il a saisi.
--   * « Parti » se déduit de la date de départ : un départ s'annonce à l'avance sans rien à déclencher le jour venu.
-- Toute écriture passe par les fonctions de ce fichier.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('hr.self',        'hr', 'self',        'Voir l''annuaire du personnel et son propre dossier'),
  ('hr.view',        'hr', 'view',        'Lire les dossiers du personnel (identité, coordonnées, diplômes)'),
  ('hr.view_salary', 'hr', 'view_salary', 'Lire les contrats et les salaires'),
  ('hr.manage',      'hr', 'manage',      'Tenir les dossiers du personnel, proposer les contrats et les salaires'),
  ('hr.validate',    'hr', 'validate',    'Accepter ou refuser un contrat ou un changement de salaire');

update public.roles set is_active = true, description = 'Gestion du personnel : dossiers, contrats, congés, préparation de la paie' where code = 'RH';

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('RH',                  array['hr.view', 'hr.view_salary', 'hr.manage']),
  ('DIRECTEUR',           array['hr.view', 'hr.view_salary', 'hr.validate']),
  ('DIRECTEUR_FINANCIER', array['hr.view_salary', 'hr.validate'])
) as v (role_code, perms)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = any (v.perms);
-- Tous les rôles : chacun est un membre du personnel.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.code = 'hr.self';

insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
select s.organization_id, s.facility_id, v.document_type, v.prefix
from public.numbering_sequences s
cross join (values ('EMPLOYEE', 'MAT'), ('EMPLOYMENT_CONTRACT', 'CTR')) as v (document_type, prefix)
where s.document_type = 'SUPPLIER_INVOICE';

create extension if not exists btree_gist with schema extensions;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.positions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  name             varchar(100) not null check (btrim(name) <> ''),
  -- Convention collective : agent d'exécution, agent de maîtrise, cadre (durées d'essai et de préavis).
  category         varchar(12)  not null check (category in ('WORKER', 'SUPERVISOR', 'EXECUTIVE')),
  -- Métier réglementé : une inscription à l'ordre est attendue au dossier.
  requires_license boolean      not null default false,
  is_active        boolean      not null default true,
  created_at       timestamptz  not null default now(),
  created_by       uuid         default auth.uid(),
  updated_at       timestamptz  not null default now(),
  updated_by       uuid,
  constraint positions_same_org unique (id, organization_id)
);
comment on table public.positions is 'Postes de l''organisation (infirmier, gardien, comptable…).';
create unique index positions_name_unique on public.positions (organization_id, (lower(name)));

create table public.allowance_types (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  name            varchar(100) not null check (btrim(name) <> ''),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint allowance_types_same_org unique (id, organization_id)
);
comment on table public.allowance_types is 'Primes et indemnités fixes qu''un contrat peut prévoir (logement, transport…).';
create unique index allowance_types_name_unique on public.allowance_types (organization_id, (lower(name)));

create table public.employees (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid         not null references public.organizations (id),
  facility_id       uuid         not null,
  employee_number   varchar(30)  not null,
  -- Salarié (bulletin de paie) ou prestataire (facture en fin de mois) : les RH choisissent à la création.
  pay_profile       varchar(10)  not null default 'EMPLOYEE' check (pay_profile in ('EMPLOYEE', 'PROVIDER')),
  last_name         varchar(100) not null check (btrim(last_name) <> ''),
  first_name        varchar(100) not null check (btrim(first_name) <> ''),
  sex               varchar(1)   not null check (sex in ('M', 'F')),
  birth_date        date         not null,
  birth_place       varchar(100),
  nationality       varchar(60),
  marital_status    varchar(10)  check (marital_status in ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED')),
  dependent_children smallint    not null default 0 check (dependent_children between 0 and 30),
  -- Annuaire : visible de tout le personnel.
  work_phone        varchar(30),
  work_email        varchar(150),
  personal_phone    varchar(30),
  personal_email    varchar(150),
  address           varchar(300),
  national_id       varchar(40),
  cnss_number       varchar(40),
  tax_id            varchar(40),
  emergency_contact_name     varchar(150),
  emergency_contact_phone    varchar(30),
  emergency_contact_relation varchar(60),
  position_id       uuid         not null,
  service_id        uuid         references public.services (id),
  -- Responsable direct : il tiendra le planning et donnera le premier accord sur les congés.
  manager_id        uuid,
  profile_id        uuid         unique references public.profiles (id),
  -- Date dont part l'ancienneté.
  hire_date         date         not null,
  departure_date    date,
  departure_reason  varchar(20)  check (departure_reason in ('RESIGNATION', 'DISMISSAL', 'END_OF_CONTRACT', 'RETIREMENT', 'MUTUAL', 'DEATH', 'NO_SHOW', 'OTHER')),
  submission_id     uuid,
  created_at        timestamptz  not null default now(),
  created_by        uuid         default auth.uid(),
  updated_at        timestamptz  not null default now(),
  updated_by        uuid,
  constraint employees_number_unique unique (organization_id, employee_number),
  constraint employees_submission_unique unique (organization_id, submission_id),
  constraint employees_same_facility unique (id, facility_id),
  constraint employees_same_org unique (id, organization_id),
  constraint employees_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint employees_position foreign key (position_id, organization_id) references public.positions (id, organization_id),
  constraint employees_manager foreign key (manager_id, organization_id) references public.employees (id, organization_id),
  constraint employees_not_own_manager check (manager_id <> id),
  constraint employees_age check (birth_date < hire_date),
  constraint employees_departure check (num_nonnulls(departure_date, departure_reason) in (0, 2) and departure_date >= hire_date)
);
comment on table public.employees is 'Dossiers du personnel, avec ou sans compte SIGAP.';
create index employees_facility_idx on public.employees (facility_id, last_name);
create index employees_position_idx on public.employees (position_id);
create index employees_service_idx on public.employees (service_id);
create index employees_manager_idx on public.employees (manager_id);

create table public.employee_history (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  employee_id     uuid         not null,
  event           varchar(20)  not null check (event in ('HIRED', 'HIRE_DATE', 'ASSIGNMENT', 'DEPARTURE', 'DEPARTURE_CANCELLED', 'RETURN',
                                                         'ACCOUNT_LINKED', 'ACCOUNT_UNLINKED')),
  event_date      date         not null,
  position_id     uuid         references public.positions (id),
  service_id      uuid         references public.services (id),
  manager_id      uuid         references public.employees (id),
  -- Compte relié ou détaché : celui qui a eu ce dossier ne décide jamais de ses contrats.
  profile_id      uuid         references public.profiles (id),
  note            varchar(300),
  created_at      timestamptz  not null default clock_timestamp(),
  created_by      uuid         default auth.uid(),
  constraint employee_history_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint employee_history_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint employee_history_account check ((event like 'ACCOUNT%') = (profile_id is not null))
);
comment on table public.employee_history is 'Vie d''un dossier : embauche, changements de poste, de service ou de responsable, départ, retour.';
create index employee_history_employee_idx on public.employee_history (employee_id, created_at desc);
create index employee_history_facility_idx on public.employee_history (facility_id);
create index employee_history_position_idx on public.employee_history (position_id);
create index employee_history_service_idx on public.employee_history (service_id);
create index employee_history_manager_idx on public.employee_history (manager_id);

create table public.employment_contracts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  employee_id     uuid         not null,
  contract_number varchar(30)  not null,
  -- CDI, CDD, stage, vacations (payé à la vacation).
  contract_type   varchar(12)  not null check (contract_type in ('PERMANENT', 'FIXED_TERM', 'INTERNSHIP', 'SESSIONAL')),
  -- Profil de l'agent au moment du contrat : la paie s'y fie, même si le profil change ensuite.
  pay_profile     varchar(10)  not null default 'EMPLOYEE' check (pay_profile in ('EMPLOYEE', 'PROVIDER')),
  start_date      date         not null,
  -- Fin prévue ; ended_on : fin réelle, si elle vient plus tôt.
  end_date        date,
  trial_end_date  date,
  ended_on        date,
  end_reason      varchar(300),
  -- État d'avant le départ de l'agent : annuler le départ le remet.
  before_departure jsonb,
  -- Contrat qui l'a remplacé : annuler celui-là rouvre celui-ci.
  replaced_by     uuid         references public.employment_contracts (id),
  status          varchar(12)  not null default 'TO_VALIDATE' check (status in ('TO_VALIDATE', 'ACTIVE', 'REFUSED', 'ENDED', 'CANCELLED')),
  submission_id   uuid,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint employment_contracts_number_unique unique (organization_id, contract_number),
  constraint employment_contracts_submission_unique unique (organization_id, submission_id),
  constraint employment_contracts_same_facility unique (id, facility_id),
  constraint employment_contracts_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint employment_contracts_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint employment_contracts_dates check (end_date >= start_date and trial_end_date >= start_date and (end_date is null or trial_end_date <= end_date)
                                               and ended_on >= start_date),
  constraint employment_contracts_end check (case contract_type when 'PERMANENT' then end_date is null when 'SESSIONAL' then true else end_date is not null end),
  constraint employment_contracts_provider check (pay_profile = 'EMPLOYEE' or contract_type = 'SESSIONAL'),
  constraint employment_contracts_ended check ((status = 'ENDED') = (ended_on is not null)),
  -- Un agent n'a qu'un contrat à la fois.
  constraint employment_contracts_no_overlap exclude using gist
    (employee_id with =, daterange(start_date, least(ended_on, end_date), '[]') with &&) where (status in ('ACTIVE', 'ENDED'))
);
comment on table public.employment_contracts is 'Contrats de travail ; le salaire est dans contract_terms.';
create index employment_contracts_employee_idx on public.employment_contracts (employee_id, start_date desc);
create index employment_contracts_replaced_idx on public.employment_contracts (replaced_by);
create index employment_contracts_facility_idx on public.employment_contracts (facility_id, status);

create table public.contract_terms (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  contract_id     uuid         not null,
  term_number     smallint     not null check (term_number > 0),
  -- Première ligne : le début du contrat ; les suivantes : le premier jour d'un mois, pour ne jamais couper une paie.
  effective_date  date         not null,
  -- Par mois pour un contrat ordinaire, par vacation pour un vacataire.
  base_salary     bigint       not null check (base_salary between 0 and 100000000),
  weekly_hours    numeric(4,1) check (weekly_hours > 0 and weekly_hours <= 60),
  reason          varchar(300),
  status          varchar(12)  not null default 'TO_VALIDATE' check (status in ('TO_VALIDATE', 'ACTIVE', 'REFUSED', 'CANCELLED')),
  recorded_by     uuid         references public.profiles (id),
  decided_by      uuid         references public.profiles (id),
  decided_at      timestamptz,
  decision_note   varchar(300),
  -- Accepté par erreur, puis annulé.
  cancelled_by    uuid         references public.profiles (id),
  cancelled_at    timestamptz,
  cancel_reason   varchar(300),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint contract_terms_number_unique unique (contract_id, term_number),
  constraint contract_terms_same_facility unique (id, facility_id),
  constraint contract_terms_contract foreign key (contract_id, facility_id) references public.employment_contracts (id, facility_id),
  constraint contract_terms_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint contract_terms_change check (term_number = 1 or (reason is not null and extract(day from effective_date) = 1)),
  constraint contract_terms_decided check (num_nonnulls(decided_by, decided_at) in (0, 2) and (status <> 'TO_VALIDATE' or decided_by is null)),
  constraint contract_terms_cancelled check (num_nonnulls(cancelled_by, cancelled_at, cancel_reason) in (0, 3) and (cancelled_by is null or status = 'CANCELLED')),
  constraint contract_terms_refused check (status <> 'REFUSED' or decision_note is not null),
  constraint contract_terms_two_people check (decided_by <> recorded_by or status = 'CANCELLED')
);
comment on table public.contract_terms is 'Conditions d''un contrat dans le temps : salaire, heures, primes fixes. Une augmentation ajoute une ligne.';
create unique index contract_terms_one_pending on public.contract_terms (contract_id) where status = 'TO_VALIDATE';
create unique index contract_terms_one_per_date on public.contract_terms (contract_id, effective_date) where status = 'ACTIVE';
create index contract_terms_facility_idx on public.contract_terms (facility_id, status);

create table public.contract_allowances (
  term_id           uuid   not null,
  allowance_type_id uuid   not null,
  organization_id   uuid   not null references public.organizations (id),
  facility_id       uuid   not null,
  amount            bigint not null check (amount between 1 and 100000000),
  primary key (term_id, allowance_type_id),
  constraint contract_allowances_term foreign key (term_id, facility_id) references public.contract_terms (id, facility_id),
  constraint contract_allowances_type foreign key (allowance_type_id, organization_id) references public.allowance_types (id, organization_id),
  constraint contract_allowances_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.contract_allowances is 'Primes fixes de chaque mois prévues par les conditions d''un contrat.';
create index contract_allowances_type_idx on public.contract_allowances (allowance_type_id);
create index contract_allowances_facility_idx on public.contract_allowances (facility_id);

create table public.employee_qualifications (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  employee_id     uuid         not null,
  -- Diplôme, inscription à l'ordre professionnel, certificat (gestes d'urgence, radioprotection…).
  kind            varchar(12)  not null check (kind in ('DIPLOMA', 'LICENSE', 'CERTIFICATE')),
  title           varchar(150) not null check (btrim(title) <> ''),
  reference       varchar(60),
  issuer          varchar(150),
  issued_on       date,
  expires_on      date,
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint employee_qualifications_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint employee_qualifications_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint employee_qualifications_dates check (expires_on >= issued_on)
);
comment on table public.employee_qualifications is 'Diplômes, inscriptions à l''ordre et certificats d''un agent.';
create index employee_qualifications_employee_idx on public.employee_qualifications (employee_id);
create index employee_qualifications_facility_idx on public.employee_qualifications (facility_id);

create trigger assign_number before insert on public.employees
  for each row execute function app.assign_document_number('EMPLOYEE', 'employee_number');
create trigger assign_number before insert on public.employment_contracts
  for each row execute function app.assign_document_number('EMPLOYMENT_CONTRACT', 'contract_number');

-- -----------------------------------------------------------------------------
-- Garde-fous
-- -----------------------------------------------------------------------------
create or replace function app.guard_hr_record()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old  jsonb;
  v_new  jsonb;
  v_free text[];
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Un dossier du personnel ne s''efface pas.' using errcode = '22023';
  end if;
  v_old := to_jsonb(old);
  v_new := to_jsonb(new);
  if tg_table_name in ('employee_history', 'contract_allowances') then
    raise exception 'L''historique du personnel ne se modifie pas.' using errcode = '22023';
  end if;
  -- Contrat et conditions : seule la décision, puis la fin, s'ajoutent.
  v_free := case tg_table_name
    when 'employment_contracts' then array['status', 'ended_on', 'end_reason', 'before_departure', 'replaced_by', 'updated_at', 'updated_by']
    else array['status', 'decided_by', 'decided_at', 'decision_note', 'cancelled_by', 'cancelled_at', 'cancel_reason', 'updated_at', 'updated_by'] end;
  if (v_old - v_free) <> (v_new - v_free)
     -- Un contrat annulé par un départ reste réparable tant que ce départ peut s'annuler.
     or (v_old ->> 'status' in ('REFUSED', 'CANCELLED') and v_old ->> 'before_departure' is null) then
    raise exception 'Un contrat enregistré ne se modifie pas : proposez un changement ou un nouveau contrat.' using errcode = '22023';
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['positions', 'allowance_types', 'employees', 'employee_history', 'employment_contracts', 'contract_terms', 'contract_allowances',
                           'employee_qualifications'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    if t <> 'contract_allowances' then
      execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
    end if;
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''hr'')', t);
  end loop;
  foreach t in array array['positions', 'allowance_types', 'employees', 'employment_contracts', 'contract_terms', 'employee_qualifications'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
  end loop;
  foreach t in array array['employee_history', 'employment_contracts', 'contract_terms', 'contract_allowances'] loop
    execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_hr_record()', t);
  end loop;
  foreach t in array array['employees', 'employee_qualifications'] loop
    execute format('create trigger guard_delete before delete on public.%I for each row execute function app.guard_hr_record()', t);
  end loop;
  foreach t in array array['employees', 'employee_history', 'employment_contracts', 'contract_terms', 'contract_allowances', 'employee_qualifications'] loop
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_hr_record()', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecture : le dossier de la personne connectée, ou les droits RH
-- -----------------------------------------------------------------------------
create or replace function app.current_employee_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.employees e where e.profile_id = auth.uid() and e.organization_id = app.current_organization_id()
$$;
comment on function app.current_employee_id() is 'Dossier du personnel relié au compte connecté, ou NULL.';
revoke all on function app.current_employee_id() from public;
grant execute on function app.current_employee_id() to authenticated, service_role;

create policy positions_select on public.positions for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy allowance_types_select on public.allowance_types for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy employees_select on public.employees for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (id = (select app.current_employee_id()) or app.has_permission('hr.view', facility_id)));
create policy employee_history_select on public.employee_history for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('hr.view', facility_id));
create policy employee_qualifications_select on public.employee_qualifications for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (employee_id = (select app.current_employee_id()) or app.has_permission('hr.view', facility_id)));
-- L'agent lit ses contrats acceptés, pas une proposition en discussion.
create policy employment_contracts_select on public.employment_contracts for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and ((employee_id = (select app.current_employee_id()) and status in ('ACTIVE', 'ENDED')) or app.has_permission('hr.view_salary', facility_id)));
create policy contract_terms_select on public.contract_terms for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('hr.view_salary', facility_id)
              or (status = 'ACTIVE' and exists (select 1 from public.employment_contracts c
                                                where c.id = contract_id and c.employee_id = (select app.current_employee_id())))));
create policy contract_allowances_select on public.contract_allowances for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('hr.view_salary', facility_id) or exists (select 1 from public.contract_terms t where t.id = term_id)));
-- Le journal contient les salaires : il demande les deux droits.
create policy audit_logs_hr on public.audit_logs
  as restrictive for select to authenticated
  using (module <> 'hr' or (app.has_scoped_permission('hr.view', facility_id) and app.has_scoped_permission('hr.view_salary', facility_id)));

-- Les événements disent qui part ou qui a une proposition : pas pour tout le personnel.
create policy domain_events_hr on public.domain_events
  as restrictive for select to authenticated
  using (entity_type not in ('employee', 'employment_contract') or app.has_scoped_permission('hr.view', facility_id) or app.has_scoped_permission('hr.view_salary', facility_id));

-- -----------------------------------------------------------------------------
-- Outils internes
-- -----------------------------------------------------------------------------
-- SMIG mensuel pour 40 heures par semaine (52 000 FCFA depuis le 1er janvier 2023).
create or replace function app.minimum_wage()
returns bigint language sql immutable set search_path = '' as $$ select 52000::bigint $$;

create or replace function app.require_hr(p_facility_id uuid, p_permission text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission(p_permission, p_facility_id) then
    raise exception 'Vous n''avez pas ce droit sur le personnel de cet établissement.' using errcode = '42501';
  end if;
  return app.current_organization_id();
end;
$$;

-- Les listes communes (postes, primes) demandent le droit sur toute l'organisation.
create or replace function app.require_org_hr()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or app.current_organization_id() is null or not app.has_org_permission('hr.manage') then
    raise exception 'Seules les ressources humaines de toute l''organisation règlent ces listes.' using errcode = '42501';
  end if;
  return app.current_organization_id();
end;
$$;

create or replace function app.lock_employee(p_id uuid, p_permission text)
returns public.employees
language plpgsql
set search_path = ''
as $$
declare
  v_row public.employees;
begin
  select e.* into v_row from public.employees e
  where e.id = p_id and e.organization_id = app.current_organization_id() and e.facility_id in (select app.current_facility_ids());
  if v_row.id is null then
    raise exception 'Ce dossier est introuvable.' using errcode = 'P0002';
  end if;
  perform app.require_hr(v_row.facility_id, p_permission);
  select e.* into v_row from public.employees e where e.id = p_id for update;
  return v_row;
end;
$$;

-- Un seul changement d'effectif à la fois : pas de doublon, pas de boucle entre responsables. Se prend avant de verrouiller un dossier.
create or replace function app.lock_staff()
returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('employee:' || coalesce(app.current_organization_id()::text, ''), 0))
$$;

-- Le dossier est, ou a été, celui de la personne connectée : détacher un compte ne rend pas le droit de décider.
create or replace function app.is_own_record(p_employee_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.employees e where e.id = p_employee_id and e.profile_id = auth.uid())
      or exists (select 1 from public.employee_history h where h.employee_id = p_employee_id and h.profile_id = auth.uid())
$$;

-- Accepter un contrat ou l'annuler : jamais le sien. Sans dossier relié, SIGAP ne peut pas le vérifier.
create or replace function app.check_not_own_contract(p_employee_id uuid)
returns void language plpgsql stable set search_path = '' as $$
begin
  if app.current_employee_id() is null then
    raise exception 'Votre compte n''est relié à aucun dossier du personnel : demandez-le d''abord aux ressources humaines.' using errcode = '42501';
  end if;
  if app.is_own_record(p_employee_id) then
    raise exception 'Personne ne décide de son propre contrat.' using errcode = '42501';
  end if;
end;
$$;

create or replace function app.check_not_changed(p_current timestamptz, p_expected timestamptz)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_expected is null or p_current is distinct from p_expected then
    raise exception 'Un collègue vient de modifier ces informations. Rechargez la page, puis recommencez.' using errcode = '40001';
  end if;
end;
$$;

create or replace function app.is_gone(p_departure date, p_org uuid)
returns boolean language sql stable set search_path = '' as $$ select coalesce(p_departure < app.org_today(p_org), false) $$;

-- Conditions du contrat qui s'appliquent un jour donné ; aucune ligne s'il n'y a pas de contrat ce jour-là.
create or replace function app.contract_term_at(p_employee_id uuid, p_date date)
returns public.contract_terms
language sql
stable
set search_path = ''
as $$
  select t.* from public.employment_contracts c join public.contract_terms t on t.contract_id = c.id and t.status = 'ACTIVE' and t.effective_date <= p_date
  where c.employee_id = p_employee_id and c.status in ('ACTIVE', 'ENDED') and p_date >= c.start_date
    and p_date <= coalesce(least(c.ended_on, c.end_date), 'infinity'::date)
  order by t.effective_date desc limit 1
$$;

-- Identité et coordonnées, lues dans la saisie.
create or replace function app.read_employee_identity(p_row public.employees, p_values jsonb)
returns public.employees
language plpgsql
stable
set search_path = ''
as $$
declare
  v_today date := app.org_today(p_row.organization_id);
begin
  if jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'Dossier illisible.' using errcode = '22023';
  end if;
  p_row.pay_profile := app.json_text(p_values, 'pay_profile', 10, 'Profil');
  p_row.last_name := app.json_text(p_values, 'last_name', 100, 'Nom');
  p_row.first_name := app.json_text(p_values, 'first_name', 100, 'Prénom');
  p_row.sex := app.json_text(p_values, 'sex', 1, 'Sexe');
  p_row.birth_date := app.json_day(p_values, 'birth_date', 'Date de naissance');
  p_row.birth_place := app.json_text(p_values, 'birth_place', 100, 'Lieu de naissance');
  p_row.nationality := app.json_text(p_values, 'nationality', 60, 'Nationalité');
  p_row.marital_status := app.json_text(p_values, 'marital_status', 10, 'Situation de famille');
  p_row.dependent_children := coalesce(app.json_amount(p_values, 'dependent_children', 'Enfants à charge'), 0);
  p_row.work_phone := app.json_text(p_values, 'work_phone', 30, 'Téléphone du travail');
  p_row.work_email := app.json_text(p_values, 'work_email', 150, 'E-mail du travail');
  p_row.personal_phone := app.json_text(p_values, 'personal_phone', 30, 'Téléphone personnel');
  p_row.personal_email := app.json_text(p_values, 'personal_email', 150, 'E-mail personnel');
  p_row.address := app.json_text(p_values, 'address', 300, 'Adresse');
  p_row.national_id := app.json_text(p_values, 'national_id', 40, 'Numéro personnel d''identification');
  p_row.cnss_number := app.json_text(p_values, 'cnss_number', 40, 'Numéro CNSS');
  p_row.tax_id := app.json_text(p_values, 'tax_id', 40, 'Numéro IFU');
  p_row.emergency_contact_name := app.json_text(p_values, 'emergency_contact_name', 150, 'Personne à prévenir');
  p_row.emergency_contact_phone := app.json_text(p_values, 'emergency_contact_phone', 30, 'Téléphone de la personne à prévenir');
  p_row.emergency_contact_relation := app.json_text(p_values, 'emergency_contact_relation', 60, 'Lien avec la personne à prévenir');
  if p_row.last_name is null or p_row.first_name is null then
    raise exception 'Le nom et le prénom sont obligatoires.' using errcode = '22023';
  end if;
  if p_row.pay_profile is null or p_row.pay_profile not in ('EMPLOYEE', 'PROVIDER') then
    raise exception 'Indiquez le profil : salarié ou prestataire.' using errcode = '22023';
  end if;
  if p_row.sex is null or p_row.sex not in ('M', 'F') then
    raise exception 'Indiquez le sexe.' using errcode = '22023';
  end if;
  if p_row.marital_status not in ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED') then
    raise exception 'Situation de famille inconnue.' using errcode = '22023';
  end if;
  if p_row.dependent_children > 30 then
    raise exception 'Nombre d''enfants à charge : 30 au plus.' using errcode = '22023';
  end if;
  if p_row.birth_date is null or p_row.birth_date > (v_today - interval '14 years')::date or p_row.birth_date < (v_today - interval '100 years')::date then
    raise exception 'Vérifiez la date de naissance : un agent a au moins 14 ans.' using errcode = '22023';
  end if;
  return p_row;
end;
$$;

-- Poste, service, responsable : mêmes contrôles à l'embauche et à chaque changement.
create or replace function app.read_employee_assignment(p_row public.employees, p_values jsonb)
returns public.employees
language plpgsql
stable
set search_path = ''
as $$
declare
  v_position uuid := app.json_uuid(p_values, 'position_id', 'Poste');
  v_service  uuid := app.json_uuid(p_values, 'service_id', 'Service');
  v_manager  uuid := app.json_uuid(p_values, 'manager_id', 'Responsable');
begin
  if v_position is null or not exists (select 1 from public.positions p where p.id = v_position and p.organization_id = p_row.organization_id
                                       and (p.is_active or p.id = p_row.position_id)) then
    raise exception 'Choisissez un poste dans la liste.' using errcode = '22023';
  end if;
  if v_service is not null and not exists (select 1 from public.services s where s.id = v_service and s.facility_id = p_row.facility_id
                                           and (s.is_active or s.id = p_row.service_id)) then
    raise exception 'Ce service n''est pas dans cet établissement.' using errcode = '22023';
  end if;
  if v_manager is not null then
    if not exists (select 1 from public.employees m where m.id = v_manager and m.organization_id = p_row.organization_id
                   and m.facility_id in (select app.current_facility_ids())
                   and (not app.is_gone(m.departure_date, m.organization_id) or m.id = p_row.manager_id)) then
      raise exception 'Ce responsable n''est pas dans le personnel.' using errcode = '22023';
    end if;
    -- Remonter la chaîne : un responsable ne peut pas dépendre de la personne qu'il dirige.
    if p_row.id is not null and exists (
      with recursive chain as (
        select m.id, m.manager_id from public.employees m where m.id = v_manager
        union
        select m.id, m.manager_id from public.employees m join chain c on m.id = c.manager_id
      ) select 1 from chain c where c.id = p_row.id) then
      raise exception 'Ce responsable dépend déjà de cette personne.' using errcode = '22023';
    end if;
  end if;
  p_row.position_id := v_position;
  p_row.service_id := v_service;
  p_row.manager_id := v_manager;
  return p_row;
end;
$$;

create or replace function app.insert_employee_history(p_row public.employees, p_event text, p_date date, p_note text)
returns void
language sql
set search_path = ''
as $$
  insert into public.employee_history (organization_id, facility_id, employee_id, event, event_date, position_id, service_id, manager_id, note)
  values (p_row.organization_id, p_row.facility_id, p_row.id, p_event, p_date, p_row.position_id, p_row.service_id, p_row.manager_id, p_note)
$$;

-- Salaire, heures et primes fixes d'une proposition.
create or replace function app.insert_contract_term(p_contract public.employment_contracts, p_number int, p_date date, p_values jsonb, p_reason text)
returns public.contract_terms
language plpgsql
set search_path = ''
as $$
declare
  v_row        public.contract_terms;
  v_salary     bigint := app.json_amount(p_values, 'base_salary', 'Salaire');
  v_hours_text text := p_values ->> 'weekly_hours';
  v_hours      numeric;
  v_allowances jsonb := coalesce(nullif(p_values -> 'allowances', 'null'::jsonb), '[]'::jsonb);
begin
  if v_salary is null or v_salary > 100000000 or (v_salary = 0 and p_contract.contract_type <> 'INTERNSHIP') then
    raise exception 'Indiquez le salaire en francs CFA (100 000 000 au plus).' using errcode = '22023';
  end if;
  if p_contract.contract_type <> 'SESSIONAL' then
    if v_hours_text is null or v_hours_text !~ '^[0-9]{1,2}(\.[0-9])?$' or v_hours_text::numeric not between 1 and 60 then
      raise exception 'Heures par semaine : entre 1 et 60.' using errcode = '22023';
    end if;
    v_hours := v_hours_text::numeric;
  end if;
  if jsonb_typeof(v_allowances) <> 'array' or jsonb_array_length(v_allowances) > 20 then
    raise exception 'Liste de primes illisible.' using errcode = '22023';
  end if;
  if p_contract.contract_type = 'SESSIONAL' and jsonb_array_length(v_allowances) > 0 then
    raise exception 'Un vacataire est payé à la vacation : il n''a pas de prime fixe.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_allowances) a where jsonb_typeof(a) <> 'object' or coalesce(app.jsonb_int(a -> 'amount'), 0) not between 1 and 100000000
             or app.json_uuid(a, 'allowance_type_id', 'Prime') is null) then
    raise exception 'Chaque prime a un nom et un montant.' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct a ->> 'allowance_type_id') from jsonb_array_elements(v_allowances) a) then
    raise exception 'La même prime est notée deux fois.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_allowances) a left join public.allowance_types y
               on y.id = (a ->> 'allowance_type_id')::uuid and y.organization_id = p_contract.organization_id
             where y.id is null) then
    raise exception 'Une prime n''est pas dans la liste.' using errcode = '22023';
  end if;
  insert into public.contract_terms (organization_id, facility_id, contract_id, term_number, effective_date, base_salary, weekly_hours, reason, recorded_by)
  values (p_contract.organization_id, p_contract.facility_id, p_contract.id, p_number, p_date, v_salary, v_hours, p_reason, auth.uid())
  returning * into v_row;
  insert into public.contract_allowances (term_id, allowance_type_id, organization_id, facility_id, amount)
  select v_row.id, (a ->> 'allowance_type_id')::uuid, v_row.organization_id, v_row.facility_id, app.jsonb_int(a -> 'amount')
  from jsonb_array_elements(v_allowances) a;
  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- Listes : postes et primes
-- -----------------------------------------------------------------------------
create or replace function public.save_position(
  p_id uuid, p_name text, p_category text, p_requires_license boolean, p_is_active boolean default true, p_expected_updated_at timestamptz default null)
returns public.positions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_org_hr();
  v_name text := app.optional_text(p_name, 100, 'Nom du poste');
  v_row  public.positions;
begin
  if v_name is null then
    raise exception 'Donnez un nom au poste.' using errcode = '22023';
  end if;
  if p_category is null or p_category not in ('WORKER', 'SUPERVISOR', 'EXECUTIVE') then
    raise exception 'Choisissez la catégorie du poste.' using errcode = '22023';
  end if;
  if exists (select 1 from public.positions p where p.organization_id = v_org and lower(p.name) = lower(v_name) and p.id is distinct from p_id) then
    raise exception 'Le poste « % » existe déjà.', v_name using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.positions (organization_id, name, category, requires_license, is_active)
    values (v_org, v_name, p_category, coalesce(p_requires_license, false), coalesce(p_is_active, true)) returning * into v_row;
    return v_row;
  end if;
  select p.* into v_row from public.positions p where p.id = p_id and p.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce poste est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  update public.positions set name = v_name, category = p_category, requires_license = coalesce(p_requires_license, false), is_active = coalesce(p_is_active, true)
  where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.save_position is 'Ajoute ou modifie un poste (hr.manage, toute l''organisation).';

create or replace function public.save_allowance_type(p_id uuid, p_name text, p_is_active boolean default true, p_expected_updated_at timestamptz default null)
returns public.allowance_types
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_org_hr();
  v_name text := app.optional_text(p_name, 100, 'Nom de la prime');
  v_row  public.allowance_types;
begin
  if v_name is null then
    raise exception 'Donnez un nom à la prime.' using errcode = '22023';
  end if;
  if exists (select 1 from public.allowance_types a where a.organization_id = v_org and lower(a.name) = lower(v_name) and a.id is distinct from p_id) then
    raise exception 'La prime « % » existe déjà.', v_name using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.allowance_types (organization_id, name, is_active) values (v_org, v_name, coalesce(p_is_active, true)) returning * into v_row;
    return v_row;
  end if;
  select a.* into v_row from public.allowance_types a where a.id = p_id and a.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cette prime est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  update public.allowance_types set name = v_name, is_active = coalesce(p_is_active, true) where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.save_allowance_type is 'Ajoute ou modifie une prime fixe (hr.manage, toute l''organisation).';

-- -----------------------------------------------------------------------------
-- Dossiers
-- -----------------------------------------------------------------------------
create or replace function public.register_employee(p_facility_id uuid, p_values jsonb, p_submission_id uuid, p_confirm_duplicate boolean default false)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.require_hr(p_facility_id, 'hr.manage');
  v_today date := app.org_today(v_org);
  v_row   public.employees;
  v_other text;
begin
  if p_submission_id is null then
    raise exception 'Envoi illisible : rechargez la page.' using errcode = '22023';
  end if;
  perform app.lock_staff();
  select e.* into v_row from public.employees e where e.organization_id = v_org and e.submission_id = p_submission_id;
  if v_row.id is not null then
    return v_row;
  end if;
  v_row.organization_id := v_org;
  v_row.facility_id := p_facility_id;
  v_row := app.read_employee_identity(v_row, p_values);
  v_row := app.read_employee_assignment(v_row, p_values);
  v_row.hire_date := app.json_day(p_values, 'hire_date', 'Date d''embauche');
  if v_row.hire_date is null or v_row.hire_date > v_today + 90 or v_row.hire_date < (v_row.birth_date + interval '14 years')::date then
    raise exception 'Vérifiez la date d''embauche (au plus tard dans 90 jours).' using errcode = '22023';
  end if;
  select case when e.facility_id in (select app.current_facility_ids()) then e.employee_number else 'autre établissement' end into v_other from public.employees e
  where e.organization_id = v_org and e.birth_date = v_row.birth_date and lower(e.last_name) = lower(v_row.last_name) and lower(e.first_name) = lower(v_row.first_name) limit 1;
  if v_other is not null and not coalesce(p_confirm_duplicate, false) then
    raise exception 'Cette personne a déjà un dossier (%). S''il s''agit d''un retour, rouvrez ce dossier.', v_other using errcode = '22023', hint = 'CONFIRM_DUPLICATE';
  end if;
  insert into public.employees (organization_id, facility_id, employee_number, pay_profile, last_name, first_name, sex, birth_date, birth_place, nationality, marital_status,
    dependent_children, work_phone, work_email, personal_phone, personal_email, address, national_id, cnss_number, tax_id, emergency_contact_name,
    emergency_contact_phone, emergency_contact_relation, position_id, service_id, manager_id, hire_date, submission_id)
  values (v_org, p_facility_id, null, v_row.pay_profile, v_row.last_name, v_row.first_name, v_row.sex, v_row.birth_date, v_row.birth_place, v_row.nationality, v_row.marital_status,
    v_row.dependent_children, v_row.work_phone, v_row.work_email, v_row.personal_phone, v_row.personal_email, v_row.address, v_row.national_id, v_row.cnss_number,
    v_row.tax_id, v_row.emergency_contact_name, v_row.emergency_contact_phone, v_row.emergency_contact_relation, v_row.position_id, v_row.service_id,
    v_row.manager_id, v_row.hire_date, p_submission_id)
  returning * into v_row;
  perform app.insert_employee_history(v_row, 'HIRED', v_row.hire_date, null);
  perform app.emit_event('employee.registered', 'employee', v_row.id, p_facility_id, '{}'::jsonb, v_org);
  return v_row;
end;
$$;
comment on function public.register_employee is 'Ouvre le dossier d''un agent (hr.manage). Même nom, prénom et naissance : refusé avec l''indice CONFIRM_DUPLICATE, sauf confirmation.';

create or replace function public.update_employee(p_id uuid, p_values jsonb, p_expected_updated_at timestamptz)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.employees := app.lock_employee(p_id, 'hr.manage');
  v_profile text := v_row.pay_profile;
begin
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  v_row := app.read_employee_identity(v_row, p_values);
  -- Un contrat rouvert en annulant le départ garde son profil : il compte aussi.
  if v_row.pay_profile <> v_profile and exists (
    select 1 from public.employment_contracts c where c.employee_id = p_id
    and (c.status = 'TO_VALIDATE' or c.before_departure is not null
         or (c.status in ('ACTIVE', 'ENDED') and coalesce(least(c.ended_on, c.end_date), 'infinity'::date) >= app.org_today(c.organization_id)))) then
    if v_row.departure_date is not null then
      raise exception 'Le départ de cette personne est noté : son profil se change après son retour, avant le nouveau contrat. Si ce départ est une erreur, annulez-le.' using errcode = '22023';
    end if;
    raise exception 'Le profil ne change pas tant qu''un contrat est proposé ou en cours. En cas d''erreur, faites d''abord retirer ou annuler ce contrat ; sinon, notez le départ, puis le retour.' using errcode = '22023';
  end if;
  if v_row.birth_date > (v_row.hire_date - interval '14 years')::date then
    raise exception 'La date de naissance ne va pas avec la date d''embauche.' using errcode = '22023';
  end if;
  update public.employees set pay_profile = v_row.pay_profile, last_name = v_row.last_name, first_name = v_row.first_name, sex = v_row.sex, birth_date = v_row.birth_date,
    birth_place = v_row.birth_place, nationality = v_row.nationality, marital_status = v_row.marital_status, dependent_children = v_row.dependent_children,
    work_phone = v_row.work_phone, work_email = v_row.work_email, personal_phone = v_row.personal_phone, personal_email = v_row.personal_email,
    address = v_row.address, national_id = v_row.national_id, cnss_number = v_row.cnss_number, tax_id = v_row.tax_id,
    emergency_contact_name = v_row.emergency_contact_name, emergency_contact_phone = v_row.emergency_contact_phone,
    emergency_contact_relation = v_row.emergency_contact_relation
  where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.update_employee is 'Corrige l''identité et les coordonnées d''un agent (hr.manage) ; 40001 si la fiche a changé entre-temps.';

create or replace function public.correct_hire_date(p_id uuid, p_date date, p_reason text, p_expected_updated_at timestamptz)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.employees := app.lock_employee(p_id, 'hr.manage');
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_first  date;
  v_left   date;
begin
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  if v_reason is null then
    raise exception 'Indiquez pourquoi la date change.' using errcode = '22023';
  end if;
  if p_date is null or p_date = v_row.hire_date or p_date > app.org_today(v_row.organization_id) + 90 or p_date < (v_row.birth_date + interval '14 years')::date
     or p_date > v_row.departure_date then
    raise exception 'Vérifiez la date d''embauche.' using errcode = '22023';
  end if;
  select min(c.start_date) into v_first from public.employment_contracts c
  where c.employee_id = p_id and c.status in ('TO_VALIDATE', 'ACTIVE', 'ENDED') and c.start_date >= v_row.hire_date;
  if p_date > v_first then
    raise exception 'Un contrat commence déjà le % : l''embauche ne peut pas venir après.', to_char(v_first, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  -- Après un retour, la date reste après le départ précédent.
  select h.event_date into v_left from public.employee_history h
  where h.employee_id = p_id and h.event = 'DEPARTURE'
    and h.created_at < (select max(x.created_at) from public.employee_history x where x.employee_id = p_id and x.event = 'RETURN')
  order by h.created_at desc limit 1;
  if p_date <= v_left then
    raise exception 'Cette personne était partie le % : son retour vient après.', to_char(v_left, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  update public.employees set hire_date = p_date where id = p_id returning * into v_row;
  perform app.insert_employee_history(v_row, 'HIRE_DATE', p_date, v_reason);
  return v_row;
end;
$$;
comment on function public.correct_hire_date is 'Corrige une date d''embauche ou de retour mal saisie : l''ancienneté en dépend (hr.manage).';

create or replace function public.change_employee_assignment(p_id uuid, p_values jsonb, p_date date, p_note text, p_expected_updated_at timestamptz)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.employees;
  v_old  public.employees;
  v_note text := app.optional_text(p_note, 300, 'Remarque');
begin
  perform app.lock_staff();
  v_row := app.lock_employee(p_id, 'hr.manage');
  v_old := v_row;
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  if app.is_gone(v_row.departure_date, v_row.organization_id) then
    raise exception 'Cette personne est partie : son affectation ne change plus.' using errcode = '22023';
  end if;
  if p_date is null or p_date > app.org_today(v_row.organization_id)
     or p_date < least(app.org_today(v_row.organization_id), greatest(v_row.hire_date,
          (select max(h.event_date) from public.employee_history h where h.employee_id = p_id and h.event = 'ASSIGNMENT'))) then
    raise exception 'La date du changement va du dernier changement noté jusqu''à aujourd''hui.' using errcode = '22023';
  end if;
  v_row := app.read_employee_assignment(v_row, p_values);
  if (v_row.position_id, v_row.service_id, v_row.manager_id) is not distinct from (v_old.position_id, v_old.service_id, v_old.manager_id) then
    raise exception 'Rien n''a changé.' using errcode = '22023';
  end if;
  update public.employees set position_id = v_row.position_id, service_id = v_row.service_id, manager_id = v_row.manager_id where id = p_id returning * into v_row;
  perform app.insert_employee_history(v_row, 'ASSIGNMENT', greatest(p_date, v_row.hire_date), v_note);
  return v_row;
end;
$$;
comment on function public.change_employee_assignment is 'Change le poste, le service ou le responsable d''un agent, avec une date (hr.manage).';

create or replace function public.link_employee_account(p_id uuid, p_profile_id uuid)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.employees := app.lock_employee(p_id, 'hr.manage');
  v_other text;
begin
  if p_profile_id is not distinct from v_row.profile_id then
    return v_row;
  end if;
  if p_profile_id is not null then
    if v_row.profile_id is not null then
      raise exception 'Détachez d''abord le compte actuel.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.profiles p where p.id = p_profile_id and p.organization_id = v_row.organization_id) then
      raise exception 'Ce compte est introuvable.' using errcode = 'P0002';
    end if;
    select case when e.facility_id in (select app.current_facility_ids()) then e.employee_number else 'd''un autre établissement' end into v_other
    from public.employees e where e.profile_id = p_profile_id and e.id <> p_id;
    if v_other is not null then
      raise exception 'Ce compte est déjà relié au dossier %.', v_other using errcode = '22023';
    end if;
  end if;
  insert into public.employee_history (organization_id, facility_id, employee_id, event, event_date, profile_id)
  values (v_row.organization_id, v_row.facility_id, p_id, case when p_profile_id is null then 'ACCOUNT_UNLINKED' else 'ACCOUNT_LINKED' end,
          app.org_today(v_row.organization_id), coalesce(p_profile_id, v_row.profile_id));
  update public.employees set profile_id = p_profile_id where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.link_employee_account is 'Relie un compte SIGAP au dossier d''un agent, ou le détache (hr.manage).';

create or replace function public.save_employee_qualification(p_employee_id uuid, p_id uuid, p_values jsonb, p_expected_updated_at timestamptz default null)
returns public.employee_qualifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees := app.lock_employee(p_employee_id, 'hr.manage');
  v_row      public.employee_qualifications;
begin
  if p_id is not null then
    select q.* into v_row from public.employee_qualifications q where q.id = p_id and q.employee_id = p_employee_id for update;
    if v_row.id is null then
      raise exception 'Ce diplôme est introuvable.' using errcode = 'P0002';
    end if;
    perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  end if;
  v_row.kind := app.json_text(p_values, 'kind', 12, 'Nature');
  v_row.title := app.json_text(p_values, 'title', 150, 'Intitulé');
  v_row.reference := app.json_text(p_values, 'reference', 60, 'Numéro');
  v_row.issuer := app.json_text(p_values, 'issuer', 150, 'Délivré par');
  v_row.issued_on := app.json_day(p_values, 'issued_on', 'Date d''obtention');
  v_row.expires_on := app.json_day(p_values, 'expires_on', 'Fin de validité');
  v_row.is_active := coalesce(p_values -> 'is_active', 'true'::jsonb) <> 'false'::jsonb;
  if v_row.kind is null or v_row.kind not in ('DIPLOMA', 'LICENSE', 'CERTIFICATE') or v_row.title is null then
    raise exception 'Indiquez la nature et l''intitulé.' using errcode = '22023';
  end if;
  if v_row.issued_on > app.org_today(v_employee.organization_id) or v_row.issued_on < v_employee.birth_date or v_row.expires_on < v_row.issued_on then
    raise exception 'Vérifiez les dates.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.employee_qualifications (organization_id, facility_id, employee_id, kind, title, reference, issuer, issued_on, expires_on)
    values (v_employee.organization_id, v_employee.facility_id, p_employee_id, v_row.kind, v_row.title, v_row.reference, v_row.issuer, v_row.issued_on, v_row.expires_on)
    returning * into v_row;
  else
    update public.employee_qualifications set kind = v_row.kind, title = v_row.title, reference = v_row.reference, issuer = v_row.issuer,
      issued_on = v_row.issued_on, expires_on = v_row.expires_on, is_active = v_row.is_active
    where id = p_id returning * into v_row;
  end if;
  return v_row;
end;
$$;
comment on function public.save_employee_qualification is 'Ajoute, corrige ou retire un diplôme, une inscription à l''ordre ou un certificat (hr.manage).';

-- -----------------------------------------------------------------------------
-- Contrats
-- -----------------------------------------------------------------------------
create or replace function public.propose_contract(p_employee_id uuid, p_values jsonb, p_submission_id uuid)
returns public.employment_contracts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees := app.lock_employee(p_employee_id, 'hr.manage');
  v_today    date := app.org_today(v_employee.organization_id);
  v_row      public.employment_contracts;
  v_type     text := app.json_text(p_values, 'contract_type', 12, 'Type de contrat');
  v_start    date := app.json_day(p_values, 'start_date', 'Début du contrat');
  v_end      date := app.json_day(p_values, 'end_date', 'Fin du contrat');
  v_trial    date := app.json_day(p_values, 'trial_end_date', 'Fin de l''essai');
begin
  if p_submission_id is null then
    raise exception 'Envoi illisible : rechargez la page.' using errcode = '22023';
  end if;
  select c.* into v_row from public.employment_contracts c where c.organization_id = v_employee.organization_id and c.submission_id = p_submission_id;
  if v_row.id is not null then
    if v_row.employee_id <> p_employee_id then
      raise exception 'Envoi illisible : rechargez la page.' using errcode = '22023';
    end if;
    return v_row;
  end if;
  if v_employee.departure_date is not null then
    raise exception 'Le départ de cette personne est noté : annulez-le, ou rouvrez le dossier, avant un nouveau contrat.' using errcode = '22023';
  end if;
  if exists (select 1 from public.employment_contracts c join public.contract_terms t on t.contract_id = c.id
             where c.employee_id = p_employee_id and t.status = 'TO_VALIDATE') then
    raise exception 'Une proposition attend déjà une réponse pour cette personne.' using errcode = '22023';
  end if;
  if v_type is null or v_type not in ('PERMANENT', 'FIXED_TERM', 'INTERNSHIP', 'SESSIONAL') then
    raise exception 'Choisissez le type de contrat.' using errcode = '22023';
  end if;
  if v_employee.pay_profile = 'PROVIDER' and v_type <> 'SESSIONAL' then
    raise exception 'Un prestataire est payé sur facture : seul un contrat de vacations lui convient.' using errcode = '22023';
  end if;
  if v_start is null or v_start < v_employee.hire_date or v_start > v_today + 90 then
    raise exception 'Le contrat commence entre la date d''embauche (%) et dans 90 jours au plus.', to_char(v_employee.hire_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if v_type = 'PERMANENT' and v_end is not null then
    raise exception 'Un CDI n''a pas de date de fin.' using errcode = '22023';
  end if;
  if v_type in ('FIXED_TERM', 'INTERNSHIP') and v_end is null then
    raise exception 'Indiquez la date de fin.' using errcode = '22023';
  end if;
  if v_end < v_start then
    raise exception 'La fin du contrat vient avant son début.' using errcode = '22023';
  end if;
  if v_type = 'FIXED_TERM' and v_end >= (v_start + interval '2 years')::date then
    raise exception 'Un CDD dure deux ans au plus ; il se renouvelle par un nouveau contrat.' using errcode = '22023';
  end if;
  if v_trial < v_start or v_trial > coalesce(v_end, 'infinity'::date) or v_trial > (v_start + interval '6 months')::date then
    raise exception 'La période d''essai finit pendant le contrat, six mois au plus après son début.' using errcode = '22023';
  end if;
  if exists (select 1 from public.employment_contracts c where c.employee_id = p_employee_id and c.status in ('ACTIVE', 'ENDED') and c.start_date >= v_start)
     or exists (select 1 from public.employment_contracts c where c.employee_id = p_employee_id and c.status = 'ENDED' and c.ended_on >= v_start) then
    raise exception 'Un autre contrat couvre déjà cette période.' using errcode = '22023';
  end if;
  insert into public.employment_contracts (organization_id, facility_id, employee_id, contract_number, contract_type, pay_profile, start_date, end_date, trial_end_date, submission_id)
  values (v_employee.organization_id, v_employee.facility_id, p_employee_id, null, v_type, v_employee.pay_profile, v_start, v_end, v_trial, p_submission_id)
  returning * into v_row;
  perform app.insert_contract_term(v_row, 1, v_start, p_values, null);
  perform app.emit_event('contract.proposed', 'employment_contract', v_row.id, v_row.facility_id, '{}'::jsonb, v_row.organization_id);
  return v_row;
end;
$$;
comment on function public.propose_contract is 'Propose un contrat (hr.manage) : il ne compte qu''une fois accepté. Un nouveau contrat accepté ferme le précédent la veille.';

create or replace function public.propose_contract_change(p_contract_id uuid, p_values jsonb, p_effective_date date, p_reason text)
returns public.contract_terms
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contract public.employment_contracts;
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_row      public.contract_terms;
  v_last     date;
  v_id       uuid;
begin
  select c.employee_id into v_id from public.employment_contracts c where c.id = p_contract_id and c.organization_id = app.current_organization_id();
  if v_id is null then
    raise exception 'Ce contrat est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_employee(v_id, 'hr.manage');
  select c.* into v_contract from public.employment_contracts c where c.id = p_contract_id for update;
  if v_contract.status <> 'ACTIVE' then
    raise exception 'Ce contrat n''est pas en cours.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif du changement.' using errcode = '22023';
  end if;
  if exists (select 1 from public.employment_contracts c join public.contract_terms t on t.contract_id = c.id where c.employee_id = v_id and t.status = 'TO_VALIDATE') then
    raise exception 'Une proposition attend déjà une réponse pour cette personne.' using errcode = '22023';
  end if;
  select max(t.effective_date) into v_last from public.contract_terms t where t.contract_id = p_contract_id and t.status = 'ACTIVE';
  if p_effective_date is null or extract(day from p_effective_date) <> 1 or p_effective_date <= v_last or p_effective_date > v_contract.end_date
     or p_effective_date > (app.org_today(v_contract.organization_id) + interval '1 year')::date then
    raise exception 'Le changement prend effet le premier jour d''un mois, après le %.', to_char(v_last, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  v_row := app.insert_contract_term(v_contract, (select max(t.term_number) + 1 from public.contract_terms t where t.contract_id = p_contract_id),
                                    p_effective_date, p_values, v_reason);
  perform app.emit_event('contract.change_proposed', 'employment_contract', p_contract_id, v_contract.facility_id, '{}'::jsonb, v_contract.organization_id);
  return v_row;
end;
$$;
comment on function public.propose_contract_change is 'Propose un nouveau salaire, d''autres heures ou d''autres primes à partir du premier jour d''un mois (hr.manage).';

create or replace function public.decide_contract_term(p_term_id uuid, p_decision text, p_reason text default null)
returns public.contract_terms
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.contract_terms;
  v_contract public.employment_contracts;
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_id       uuid;
begin
  if p_decision is null or p_decision not in ('ACTIVE', 'REFUSED') then
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  select c.employee_id into v_id from public.contract_terms t join public.employment_contracts c on c.id = t.contract_id
  where t.id = p_term_id and t.organization_id = app.current_organization_id();
  if v_id is null then
    raise exception 'Cette proposition est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_employee(v_id, 'hr.validate');
  select t.* into v_row from public.contract_terms t where t.id = p_term_id for update;
  select c.* into v_contract from public.employment_contracts c where c.id = v_row.contract_id for update;
  if v_row.status <> 'TO_VALIDATE' then
    raise exception 'Cette proposition a déjà sa réponse.' using errcode = '22023';
  end if;
  if v_row.recorded_by = auth.uid() then
    raise exception 'Celui qui a fait la proposition ne l''accepte pas.' using errcode = '42501';
  end if;
  perform app.check_not_own_contract(v_id);
  if p_decision = 'REFUSED' and v_reason is null then
    raise exception 'Indiquez le motif du refus.' using errcode = '22023';
  end if;
  update public.contract_terms set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = v_reason where id = p_term_id returning * into v_row;
  if v_row.term_number = 1 then
    if p_decision = 'ACTIVE' then
      -- Le contrat précédent s'arrête la veille ; s'il était déjà arrivé à son terme, il s'arrête à son terme.
      update public.employment_contracts c set status = 'ENDED', ended_on = least(c.end_date, v_contract.start_date - 1),
        end_reason = 'Remplacé par le contrat ' || v_contract.contract_number, replaced_by = v_contract.id
      where c.employee_id = v_id and c.status = 'ACTIVE';
    end if;
    update public.employment_contracts set status = p_decision where id = v_contract.id;
  end if;
  perform app.emit_event(case p_decision when 'ACTIVE' then 'contract.accepted' else 'contract.refused' end, 'employment_contract', v_contract.id,
                         v_contract.facility_id, jsonb_build_object('term_number', v_row.term_number), v_contract.organization_id);
  return v_row;
end;
$$;
comment on function public.decide_contract_term is
  'Accepte ou refuse un contrat ou un changement de salaire (hr.validate), jamais le sien ni sa propre proposition.';

create or replace function public.cancel_contract_term(p_term_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.contract_terms;
  v_contract public.employment_contracts;
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_id       uuid;
begin
  select c.employee_id into v_id from public.contract_terms t join public.employment_contracts c on c.id = t.contract_id
  where t.id = p_term_id and t.organization_id = app.current_organization_id();
  if v_id is null then
    raise exception 'Ce contrat est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_employee(v_id, 'hr.validate');
  perform app.check_not_own_contract(v_id);
  select t.* into v_row from public.contract_terms t where t.id = p_term_id for update;
  select c.* into v_contract from public.employment_contracts c where c.id = v_row.contract_id for update;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous annulez.' using errcode = '22023';
  end if;
  if v_row.status <> 'ACTIVE' or v_contract.status <> 'ACTIVE'
     or exists (select 1 from public.contract_terms t where t.contract_id = v_contract.id and t.status = 'ACTIVE' and t.effective_date > v_row.effective_date) then
    raise exception 'Seul le dernier salaire accepté d''un contrat en cours s''annule.' using errcode = '22023';
  end if;
  if exists (select 1 from public.contract_terms t join public.employment_contracts c on c.id = t.contract_id where c.employee_id = v_id and t.status = 'TO_VALIDATE') then
    raise exception 'Une proposition attend une réponse pour cette personne : répondez-y d''abord.' using errcode = '22023';
  end if;
  update public.contract_terms set status = 'CANCELLED', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = v_reason where id = p_term_id;
  if v_row.term_number = 1 then
    update public.employment_contracts set status = 'CANCELLED' where id = v_contract.id;
    -- Le contrat qu'il remplaçait reprend.
    update public.employment_contracts set status = 'ACTIVE', ended_on = null, end_reason = null, replaced_by = null where replaced_by = v_contract.id;
    -- Le profil avait pu changer après la fin du contrat annulé : il suit le contrat qui reprend.
    update public.employees e set pay_profile = c.pay_profile from public.employment_contracts c
    where e.id = v_id and c.employee_id = v_id and c.status = 'ACTIVE' and c.pay_profile <> e.pay_profile
      and coalesce(c.end_date, 'infinity'::date) >= app.org_today(c.organization_id);
  end if;
  perform app.emit_event('contract.cancelled', 'employment_contract', v_contract.id, v_contract.facility_id, jsonb_build_object('term_number', v_row.term_number),
                         v_contract.organization_id);
end;
$$;
comment on function public.cancel_contract_term is 'Annule un contrat ou un salaire accepté par erreur (hr.validate), jamais le sien ; le contrat remplacé reprend.';

create or replace function public.withdraw_contract_term(p_term_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.contract_terms;
  v_id  uuid;
begin
  select c.employee_id into v_id from public.contract_terms t join public.employment_contracts c on c.id = t.contract_id
  where t.id = p_term_id and t.organization_id = app.current_organization_id();
  if v_id is null then
    raise exception 'Cette proposition est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_employee(v_id, 'hr.manage');
  update public.contract_terms set status = 'CANCELLED' where id = p_term_id and status = 'TO_VALIDATE' returning * into v_row;
  if v_row.id is null then
    raise exception 'Cette proposition a déjà sa réponse.' using errcode = '22023';
  end if;
  if v_row.term_number = 1 then
    update public.employment_contracts set status = 'CANCELLED' where id = v_row.contract_id;
  end if;
end;
$$;
comment on function public.withdraw_contract_term is 'Retire une proposition qui attend encore sa réponse (hr.manage).';

-- -----------------------------------------------------------------------------
-- Départ et retour
-- -----------------------------------------------------------------------------
create or replace function public.record_departure(p_id uuid, p_date date, p_reason text, p_note text, p_expected_updated_at timestamptz)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.employees := app.lock_employee(p_id, 'hr.manage');
  v_note text := app.optional_text(p_note, 300, 'Remarque');
begin
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  if v_row.departure_date is not null then
    raise exception 'Le départ de cette personne est déjà noté.' using errcode = '22023';
  end if;
  if p_reason is null or p_reason not in ('RESIGNATION', 'DISMISSAL', 'END_OF_CONTRACT', 'RETIREMENT', 'MUTUAL', 'DEATH', 'NO_SHOW', 'OTHER') then
    raise exception 'Choisissez la raison du départ.' using errcode = '22023';
  end if;
  if p_date is null or p_date < v_row.hire_date or p_date > app.org_today(v_row.organization_id) + 180 then
    raise exception 'Le départ se note entre l''embauche et dans six mois au plus.' using errcode = '22023';
  end if;
  if p_reason = 'NO_SHOW' and (p_date <> v_row.hire_date or p_date < app.org_today(v_row.organization_id) - 60) then
    raise exception '« Jamais venu(e) » se note à la date d''embauche, dans les 60 jours qui la suivent.' using errcode = '22023';
  end if;
  -- Une proposition sans réponse n'a plus d'objet.
  update public.contract_terms t set status = 'CANCELLED'
  from public.employment_contracts c where c.id = t.contract_id and c.employee_id = p_id and t.status = 'TO_VALIDATE';
  update public.employment_contracts c set status = 'CANCELLED' where c.employee_id = p_id and c.status = 'TO_VALIDATE';
  -- Contrats qui n'auront pas commencé : annulés ; celui de ce jour-là : arrêté. Leur état d'avant est gardé.
  update public.employment_contracts c set status = 'CANCELLED', ended_on = null,
    before_departure = jsonb_build_object('status', c.status, 'ended_on', c.ended_on, 'end_reason', c.end_reason)
  where c.employee_id = p_id and c.status in ('ACTIVE', 'ENDED') and (c.start_date > p_date or (p_reason = 'NO_SHOW' and c.start_date = p_date));
  update public.employment_contracts c set status = 'ENDED', ended_on = least(c.end_date, p_date), end_reason = 'Départ de l''agent',
    before_departure = jsonb_build_object('status', c.status, 'ended_on', c.ended_on, 'end_reason', c.end_reason)
  where c.employee_id = p_id and (c.status = 'ACTIVE' or (c.status = 'ENDED' and c.ended_on > p_date));
  update public.employees set departure_date = p_date, departure_reason = p_reason where id = p_id returning * into v_row;
  perform app.insert_employee_history(v_row, 'DEPARTURE', p_date, v_note);
  perform app.emit_event('employee.departed', 'employee', p_id, v_row.facility_id, '{}'::jsonb, v_row.organization_id);
  return v_row;
end;
$$;
comment on function public.record_departure is 'Note le départ d''un agent, passé ou à venir, et ferme son contrat (hr.manage).';

create or replace function public.cancel_departure(p_id uuid, p_reason text)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.employees := app.lock_employee(p_id, 'hr.manage');
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_date   date := v_row.departure_date;
begin
  if v_date is null then
    raise exception 'Aucun départ n''est noté.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi le départ est annulé.' using errcode = '22023';
  end if;
  update public.employment_contracts c set status = c.before_departure ->> 'status', ended_on = (c.before_departure ->> 'ended_on')::date,
    end_reason = c.before_departure ->> 'end_reason', before_departure = null
  where c.employee_id = p_id and c.before_departure is not null;
  update public.employees set departure_date = null, departure_reason = null where id = p_id returning * into v_row;
  perform app.insert_employee_history(v_row, 'DEPARTURE_CANCELLED', v_date, v_reason);
  return v_row;
end;
$$;
comment on function public.cancel_departure is 'Annule un départ noté par erreur et rouvre le contrat qu''il avait fermé (hr.manage).';

create or replace function public.rehire_employee(p_id uuid, p_values jsonb, p_date date)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.employees;
begin
  perform app.lock_staff();
  v_row := app.lock_employee(p_id, 'hr.manage');
  if not app.is_gone(v_row.departure_date, v_row.organization_id) then
    raise exception 'Cette personne fait encore partie du personnel : pour qu''elle reste, annulez son départ.' using errcode = '22023';
  end if;
  if p_date is null or p_date <= v_row.departure_date or p_date > app.org_today(v_row.organization_id) then
    raise exception 'Le retour vient après le départ (%), et se note au plus tôt le jour même.', to_char(v_row.departure_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  v_row := app.read_employee_assignment(v_row, p_values);
  -- L'ancien contrat reste fermé : un départ annulé plus tard ne doit pas le rouvrir.
  update public.employment_contracts c set before_departure = null where c.employee_id = p_id and c.before_departure is not null;
  update public.employees set hire_date = p_date, departure_date = null, departure_reason = null, position_id = v_row.position_id,
    service_id = v_row.service_id, manager_id = v_row.manager_id
  where id = p_id returning * into v_row;
  perform app.insert_employee_history(v_row, 'RETURN', p_date, null);
  return v_row;
end;
$$;
comment on function public.rehire_employee is 'Rouvre le dossier d''un ancien agent : son ancienneté repart de la date de retour (hr.manage). Il lui faut un nouveau contrat.';

-- -----------------------------------------------------------------------------
-- Lectures
-- -----------------------------------------------------------------------------
create or replace function public.staff_directory(p_facility_id uuid)
returns table (employee_id uuid, last_name text, first_name text, position_name text, service_name text, work_phone text, work_email text, manager_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  return query
  select e.id, e.last_name::text, e.first_name::text, p.name::text, s.name::text, e.work_phone::text, e.work_email::text,
         case when m.id is not null then m.first_name || ' ' || m.last_name end
  from public.employees e join public.positions p on p.id = e.position_id left join public.services s on s.id = e.service_id
  left join public.employees m on m.id = e.manager_id and not app.is_gone(m.departure_date, m.organization_id)
  where e.facility_id = p_facility_id and e.hire_date <= app.org_today(e.organization_id) and not app.is_gone(e.departure_date, e.organization_id)
  order by e.last_name, e.first_name;
end;
$$;
comment on function public.staff_directory is 'Annuaire : nom, poste, service, téléphone et e-mail du travail des agents présents (hr.self). Rien de personnel.';

create or replace function public.list_employees(p_facility_id uuid, p_employee_id uuid default null)
returns table (
  employee_id uuid, employee_number text, pay_profile text, last_name text, first_name text, position_name text, category text, service_name text, manager_name text,
  has_account boolean, hire_date date, departure_date date, is_gone boolean, contract_id uuid, contract_type text, contract_end_date date, base_salary bigint,
  has_pending_term boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today  date;
  v_salary boolean;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('hr.view', p_facility_id) or app.has_permission('hr.view_salary', p_facility_id)) then
    raise exception 'Vous n''avez pas le droit de lire les dossiers du personnel.' using errcode = '42501';
  end if;
  v_today := app.org_today(app.current_organization_id());
  v_salary := app.has_permission('hr.view_salary', p_facility_id);
  return query
  select e.id, e.employee_number::text, e.pay_profile::text, e.last_name::text, e.first_name::text, p.name::text, p.category::text, s.name::text,
         case when m.id is not null then m.first_name || ' ' || m.last_name end,
         e.profile_id is not null, e.hire_date, e.departure_date, app.is_gone(e.departure_date, e.organization_id),
         c.id, c.contract_type::text, c.end_date, case when v_salary then t.base_salary end,
         v_salary and exists (select 1 from public.employment_contracts x join public.contract_terms y on y.contract_id = x.id
                              where x.employee_id = e.id and y.status = 'TO_VALIDATE')
  from public.employees e join public.positions p on p.id = e.position_id left join public.services s on s.id = e.service_id
  left join public.employees m on m.id = e.manager_id
  left join lateral (select x.* from app.contract_term_at(e.id, v_today) x where x.id is not null) t on true
  left join public.employment_contracts c on c.id = t.contract_id
  where e.facility_id = p_facility_id and (p_employee_id is null or e.id = p_employee_id)
  order by e.last_name, e.first_name;
end;
$$;
comment on function public.list_employees is 'Personnel d''un établissement, présent ou parti, avec le contrat du jour ; le salaire seulement avec hr.view_salary.';

create or replace function public.contract_proposals(p_facility_id uuid)
returns table (
  term_id uuid, contract_id uuid, contract_number text, employee_id uuid, employee_number text, employee_name text, position_name text, contract_type text, pay_profile text,
  start_date date, end_date date, trial_end_date date, term_number smallint, effective_date date, base_salary bigint, weekly_hours numeric, allowances jsonb,
  reason text, previous_type text, previous_salary bigint, previous_allowances bigint, recorded_by uuid, recorded_by_name text, recorded_at timestamptz, is_mine boolean, below_minimum boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_hr(p_facility_id, 'hr.view_salary');
  return query
  select t.id, c.id, c.contract_number::text, e.id, e.employee_number::text, e.first_name || ' ' || e.last_name, p.name::text, c.contract_type::text, c.pay_profile::text,
         c.start_date, c.end_date, c.trial_end_date, t.term_number, t.effective_date, t.base_salary, t.weekly_hours,
         (select coalesce(jsonb_agg(jsonb_build_object('name', y.name, 'amount', a.amount) order by y.name), '[]'::jsonb)
          from public.contract_allowances a join public.allowance_types y on y.id = a.allowance_type_id where a.term_id = t.id),
         t.reason::text, k.contract_type::text, o.base_salary, (select sum(a.amount)::bigint from public.contract_allowances a where a.term_id = o.id),
         t.recorded_by, r.display_name::text, t.created_at, app.is_own_record(e.id),
         c.contract_type in ('PERMANENT', 'FIXED_TERM') and t.base_salary < round(app.minimum_wage() * least(t.weekly_hours, 40) / 40)
  from public.contract_terms t join public.employment_contracts c on c.id = t.contract_id join public.employees e on e.id = c.employee_id
  join public.positions p on p.id = e.position_id left join public.profiles r on r.id = t.recorded_by
  -- Ce que la personne touche juste avant ; rien pour une première embauche.
  left join lateral (select x.* from app.contract_term_at(e.id, t.effective_date - 1) x where x.id is not null) o on true
  left join public.employment_contracts k on k.id = o.contract_id
  where t.facility_id = p_facility_id and t.status = 'TO_VALIDATE'
  order by t.created_at;
end;
$$;
comment on function public.contract_proposals is 'Contrats et changements de salaire qui attendent une réponse, avec le salaire d''avant (hr.view_salary).';

create or replace function public.hr_alerts(p_facility_id uuid)
returns table (code text, employee_id uuid, employee_number text, employee_name text, due_date date, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today  date;
  v_salary boolean;
begin
  perform app.require_hr(p_facility_id, 'hr.view');
  v_salary := app.has_permission('hr.view_salary', p_facility_id);
  v_today := app.org_today(app.current_organization_id());
  return query
  with staff as (
    select e.*, app.is_gone(e.departure_date, e.organization_id) as gone from public.employees e where e.facility_id = p_facility_id
  ), present as (
    select s.*, (app.contract_term_at(s.id, v_today)).id as term_id from staff s where not s.gone and s.hire_date <= v_today
  ), found as (
    -- Un contrat à terme dont la suite est déjà acceptée n'est plus une alerte.
    select case when c.end_date < v_today then 'CONTRACT_EXPIRED' else 'CONTRACT_ENDING' end as code, s.id, c.end_date as due, c.contract_number::text as detail
    from staff s join public.employment_contracts c on c.employee_id = s.id and c.status = 'ACTIVE'
    where not s.gone and c.end_date <= v_today + 60
    union all
    select 'TRIAL_ENDING', s.id, c.trial_end_date, c.contract_number::text
    from staff s join public.employment_contracts c on c.employee_id = s.id and c.status = 'ACTIVE'
    where not s.gone and s.departure_date is null and c.trial_end_date between v_today and v_today + 15
    union all
    select case when exists (select 1 from public.employment_contracts c where c.employee_id = p.id and c.status = 'TO_VALIDATE') then 'CONTRACT_PENDING' else 'NO_CONTRACT' end,
           p.id, null::date, null::text
    from present p
    -- Déjà signalé comme contrat fini, ou contrat accepté qui commence bientôt.
    where p.term_id is null and not exists (select 1 from public.employment_contracts c where c.employee_id = p.id and c.status = 'ACTIVE'
                                                                                           and (c.end_date < v_today or c.start_date between v_today + 1 and v_today + 15))
      and p.departure_date is null
    union all
    -- Refus récent, sans nouvelle proposition depuis.
    select 'PROPOSAL_REFUSED', s.id, null, x.decision_note::text
    from staff s cross join lateral (select t.status, t.decision_note, t.decided_at from public.employment_contracts c join public.contract_terms t on t.contract_id = c.id
                                     where c.employee_id = s.id order by t.created_at desc, t.term_number desc limit 1) x
    where v_salary and s.departure_date is null and x.status = 'REFUSED' and x.decided_at > now() - interval '30 days'
    union all
    select case when q.expires_on < v_today then 'QUALIFICATION_EXPIRED' else 'QUALIFICATION_ENDING' end, p.id, q.expires_on, q.title::text
    from present p join public.employee_qualifications q on q.employee_id = p.id and q.is_active and q.expires_on <= v_today + 60
    union all
    select 'LICENSE_MISSING', p.id, null, x.name::text from present p join public.positions x on x.id = p.position_id and x.requires_license
    where not exists (select 1 from public.employee_qualifications q where q.employee_id = p.id and q.is_active and q.kind = 'LICENSE')
    union all
    select 'CNSS_MISSING', p.id, null, null from present p join public.contract_terms t on t.id = p.term_id join public.employment_contracts c on c.id = t.contract_id
    where p.cnss_number is null and c.contract_type <> 'INTERNSHIP' and c.pay_profile = 'EMPLOYEE'
    union all
    -- Un prestataire présente des factures.
    select 'TAX_ID_MISSING', p.id, null, null from present p where p.tax_id is null and p.pay_profile = 'PROVIDER'
    union all
    select 'BELOW_MINIMUM_WAGE', p.id, null, null from present p join public.contract_terms t on t.id = p.term_id join public.employment_contracts c on c.id = t.contract_id
    where v_salary and c.contract_type in ('PERMANENT', 'FIXED_TERM') and t.base_salary < round(app.minimum_wage() * least(t.weekly_hours, 40) / 40)
    union all
    select 'MANAGER_LEFT', p.id, m.departure_date, m.first_name || ' ' || m.last_name
    from present p join public.employees m on m.id = p.manager_id where app.is_gone(m.departure_date, m.organization_id)
    union all
    -- Un compte ouvert après le départ garde l'accès aux dossiers des patients.
    select 'ACCOUNT_OPEN', s.id, s.departure_date, pr.username::text
    from staff s join public.profiles pr on pr.id = s.profile_id and pr.status = 'ACTIVE' where s.gone
  )
  select f.code, s.id, s.employee_number::text, s.first_name || ' ' || s.last_name, f.due, f.detail
  from found f join staff s on s.id = f.id
  order by f.due nulls last, s.last_name, s.first_name, f.code;
end;
$$;
comment on function public.hr_alerts is 'Ce qui demande une action des RH : contrats et diplômes qui finissent, dossiers incomplets, comptes encore ouverts après un départ (hr.view).';

create or replace function public.linkable_accounts(p_facility_id uuid)
returns table (profile_id uuid, display_name text, username text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_hr(p_facility_id, 'hr.manage');
  return query
  select p.id, p.display_name::text, p.username::text from public.profiles p
  where p.organization_id = app.current_organization_id() and p.status = 'ACTIVE' and not exists (select 1 from public.employees e where e.profile_id = p.id)
    and exists (select 1 from public.user_roles u where u.user_id = p.id and u.status = 'ACTIVE' and (u.facility_id is null or u.facility_id = p_facility_id))
  order by p.display_name;
end;
$$;
comment on function public.linkable_accounts is 'Comptes SIGAP qui ne sont reliés à aucun dossier (hr.manage).';

-- -----------------------------------------------------------------------------
-- Listes de départ
-- -----------------------------------------------------------------------------
create or replace function app.install_hr(p_org uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.positions (organization_id, name, category, requires_license)
  select p_org, v.name, v.category, v.license
  from (values
    ('Médecin généraliste', 'EXECUTIVE', true), ('Médecin spécialiste', 'EXECUTIVE', true), ('Chirurgien', 'EXECUTIVE', true), ('Anesthésiste', 'EXECUTIVE', true),
    ('Pharmacien', 'EXECUTIVE', true), ('Sage-femme', 'SUPERVISOR', true), ('Infirmier', 'SUPERVISOR', false), ('Aide-soignant', 'WORKER', false),
    ('Technicien de laboratoire', 'SUPERVISOR', false), ('Manipulateur en radiologie', 'SUPERVISOR', false), ('Agent d''accueil', 'WORKER', false),
    ('Caissier', 'WORKER', false), ('Comptable', 'SUPERVISOR', false), ('Acheteur', 'SUPERVISOR', false), ('Responsable des ressources humaines', 'EXECUTIVE', false),
    ('Directeur financier', 'EXECUTIVE', false), ('Directeur', 'EXECUTIVE', false), ('Informaticien', 'SUPERVISOR', false),
    ('Agent d''entretien', 'WORKER', false), ('Gardien', 'WORKER', false), ('Chauffeur', 'WORKER', false)
  ) as v (name, category, license)
  on conflict do nothing;
  insert into public.allowance_types (organization_id, name)
  select p_org, v.name from (values ('Logement'), ('Transport'), ('Responsabilité'), ('Risque'), ('Panier')) as v (name)
  on conflict do nothing;
$$;
select app.install_hr(o.id) from public.organizations o;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
      and p.proname in ('guard_hr_record', 'minimum_wage', 'require_hr', 'require_org_hr', 'lock_employee', 'lock_staff', 'is_own_record', 'check_not_own_contract', 'check_not_changed', 'is_gone', 'contract_term_at',
                        'read_employee_identity', 'read_employee_assignment', 'insert_employee_history', 'insert_contract_term', 'install_hr')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('save_position', 'save_allowance_type', 'register_employee', 'update_employee', 'change_employee_assignment', 'correct_hire_date',
                        'link_employee_account', 'cancel_contract_term',
                        'save_employee_qualification', 'propose_contract', 'propose_contract_change', 'decide_contract_term', 'withdraw_contract_term',
                        'record_departure', 'cancel_departure', 'rehire_employee', 'staff_directory', 'list_employees', 'contract_proposals', 'hr_alerts',
                        'linkable_accounts')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
