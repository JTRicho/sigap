-- =============================================================================
-- SIGAP — Rôles, permissions, affectations et fonctions de contrôle d'accès
-- Source : dictionnaire v1.1 §14 à §17 ; architecture de sécurité (étape 13) ;
-- décisions du 13/12/2026 : 18 rôles, permissions au format module.action.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- roles : référentiel (is_active plutôt que status, cf. glossaire)
-- -----------------------------------------------------------------------------
create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  code        varchar(50)  not null unique check (code ~ '^[A-Z][A-Z_]*$'),
  name        varchar(150) not null,
  description text,
  is_active   boolean      not null default true,
  created_at  timestamptz  not null default now(),
  updated_at  timestamptz  not null default now()
);
comment on table public.roles is 'Référentiel des rôles (18 rôles, 9 actifs au MVP).';

-- -----------------------------------------------------------------------------
-- permissions : code module.action
-- -----------------------------------------------------------------------------
create table public.permissions (
  id          uuid primary key default gen_random_uuid(),
  code        varchar(100) not null unique,
  module      varchar(50)  not null,
  action      varchar(50)  not null,
  description text         not null,
  created_at  timestamptz  not null default now(),
  constraint permissions_code_format check (code ~ '^[a-z][a-z_]*\.[a-z][a-z_]*$'),
  constraint permissions_code_matches check (code = module || '.' || action)
);
comment on table public.permissions is 'Référentiel des permissions, au format module.action.';

-- -----------------------------------------------------------------------------
-- role_permissions
-- -----------------------------------------------------------------------------
create table public.role_permissions (
  role_id       uuid not null references public.roles (id) on delete cascade,
  permission_id uuid not null references public.permissions (id) on delete cascade,
  primary key (role_id, permission_id)
);
create index role_permissions_permission_id_idx on public.role_permissions (permission_id);

-- -----------------------------------------------------------------------------
-- user_roles : affectation d'un rôle à un profil, éventuellement limitée
-- à un établissement et/ou un service, et dans le temps.
-- facility_id NULL = tous les établissements de l'organisation.
-- -----------------------------------------------------------------------------
create table public.user_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid        not null references public.profiles (id),
  role_id     uuid        not null references public.roles (id),
  facility_id uuid        references public.facilities (id),
  service_id  uuid        references public.services (id),
  valid_from  timestamptz not null default now(),
  valid_to    timestamptz,
  status      varchar(30) not null default 'ACTIVE' check (status in ('ACTIVE', 'REVOKED')),
  created_at  timestamptz not null default now(),
  created_by  uuid        default auth.uid(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid,
  constraint user_roles_validity check (valid_to is null or valid_to > valid_from),
  constraint user_roles_service_needs_facility check (service_id is null or facility_id is not null)
);
comment on table public.user_roles is 'Affectation des rôles aux profils (par établissement/service, avec période de validité).';
create index user_roles_user_id_idx on public.user_roles (user_id);
create index user_roles_role_id_idx on public.user_roles (role_id);
create unique index user_roles_unique_active
  on public.user_roles (user_id, role_id, coalesce(facility_id, '00000000-0000-0000-0000-000000000000'::uuid),
                        coalesce(service_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'ACTIVE';

create trigger set_updated_at before update on public.roles
  for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.user_roles
  for each row execute function app.set_updated_at();
create trigger set_created_by before insert on public.user_roles
  for each row execute function app.set_created_by();

-- Cohérence : l'établissement et le service appartiennent à l'organisation du profil.
create or replace function app.check_user_role_scope()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from public.profiles where id = new.user_id;

  if new.facility_id is not null and not exists (
    select 1 from public.facilities f where f.id = new.facility_id and f.organization_id = v_org
  ) then
    raise exception 'L''établissement % n''appartient pas à l''organisation de l''utilisateur', new.facility_id
      using errcode = '23514';
  end if;

  if new.service_id is not null and not exists (
    select 1 from public.services s where s.id = new.service_id and s.facility_id = new.facility_id
  ) then
    raise exception 'Le service % n''appartient pas à l''établissement %', new.service_id, new.facility_id
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger check_scope
  before insert or update of user_id, facility_id, service_id on public.user_roles
  for each row execute function app.check_user_role_scope();

-- -----------------------------------------------------------------------------
-- Fonctions de contrôle d'accès (utilisées par les politiques RLS et les RPC).
-- SECURITY DEFINER : elles lisent les tables de sécurité sans repasser par la RLS.
-- -----------------------------------------------------------------------------

-- Affectations valides de l'utilisateur connecté (profil actif, rôle actif, période en cours).
create or replace function app.current_user_roles()
returns table (role_id uuid, role_code varchar, facility_id uuid, service_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.code, ur.facility_id, ur.service_id
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id and r.is_active
  join public.profiles p on p.id = ur.user_id and p.status = 'ACTIVE'
  join public.organizations o on o.id = p.organization_id and o.status = 'ACTIVE'
  left join public.facilities f on f.id = ur.facility_id
  where ur.user_id = auth.uid()
    and (ur.facility_id is null or f.status = 'ACTIVE')
    and ur.status = 'ACTIVE'
    and ur.valid_from <= now()
    and (ur.valid_to is null or ur.valid_to > now())
$$;

-- L'utilisateur a-t-il la permission ? Si p_facility_id est donné, l'affectation
-- doit couvrir cet établissement (affectation sur cet établissement ou sur toute l'organisation).
create or replace function app.has_permission(p_permission text, p_facility_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from app.current_user_roles() cur
    join public.role_permissions rp on rp.role_id = cur.role_id
    join public.permissions pm on pm.id = rp.permission_id
    where pm.code = p_permission
      and (p_facility_id is null or cur.facility_id is null or cur.facility_id = p_facility_id)
  )
$$;

-- Permission donnée par une affectation sur TOUTE l'organisation (facility_id vide).
-- À utiliser pour les actions qui touchent l'organisation entière.
create or replace function app.has_org_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from app.current_user_roles() cur
    join public.role_permissions rp on rp.role_id = cur.role_id
    join public.permissions pm on pm.id = rp.permission_id
    where pm.code = p_permission
      and cur.facility_id is null
  )
$$;

-- Permission « à la bonne portée » : sur toute l'organisation si p_facility_id est vide,
-- sinon sur cet établissement.
create or replace function app.has_scoped_permission(p_permission text, p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_facility_id is null then app.has_org_permission(p_permission)
              else app.has_permission(p_permission, p_facility_id) end
$$;

create or replace function app.has_role(p_role_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from app.current_user_roles() where role_code = p_role_code)
$$;

-- Établissements accessibles à l'utilisateur connecté.
create or replace function app.current_facility_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select f.id
  from public.facilities f
  where f.organization_id = app.current_organization_id()
    and f.status = 'ACTIVE'
    and exists (
      select 1 from app.current_user_roles() cur
      where cur.facility_id is null or cur.facility_id = f.id
    )
$$;

revoke all on function app.current_user_roles(), app.has_permission(text, uuid), app.has_org_permission(text),
                       app.has_scoped_permission(text, uuid), app.has_role(text), app.current_facility_ids() from public;
grant execute on function app.current_user_roles(), app.has_permission(text, uuid), app.has_org_permission(text),
                          app.has_scoped_permission(text, uuid), app.has_role(text),
                          app.current_facility_ids() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- RPC pour l'interface : permissions de l'utilisateur connecté (menu, boutons).
-- Ce n'est pas un contrôle de sécurité : la vraie barrière reste la RLS.
-- -----------------------------------------------------------------------------
create or replace function public.my_permissions(p_facility_id uuid default null)
returns setof text
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct pm.code::text
  from app.current_user_roles() cur
  join public.role_permissions rp on rp.role_id = cur.role_id
  join public.permissions pm on pm.id = rp.permission_id
  where p_facility_id is null or cur.facility_id is null or cur.facility_id = p_facility_id
  order by 1
$$;
comment on function public.my_permissions(uuid) is 'Codes des permissions de l''utilisateur connecté (pour adapter l''interface).';
revoke all on function public.my_permissions(uuid) from public, anon;
grant execute on function public.my_permissions(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS des tables de sécurité
-- -----------------------------------------------------------------------------
alter table public.roles            enable row level security;
alter table public.permissions      enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_roles       enable row level security;

-- Référentiels lisibles par tout utilisateur connecté ; modifiables seulement par migration.
create policy roles_select on public.roles
  for select to authenticated using (true);
create policy permissions_select on public.permissions
  for select to authenticated using (true);
create policy role_permissions_select on public.role_permissions
  for select to authenticated using (true);

-- Affectations : chacun voit les siennes ; l'administrateur voit et gère celles de son organisation.
create policy user_roles_select on public.user_roles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      app.has_scoped_permission('admin.manage_users', facility_id)
      and exists (select 1 from public.profiles p
                  where p.id = user_roles.user_id
                    and p.organization_id = (select app.current_organization_id()))
    )
  );

-- Règles d'attribution :
-- 1. on n'attribue un rôle qu'à un utilisateur de sa propre organisation ;
-- 2. jamais à soi-même (séparation des tâches : un administrateur ne se donne pas un rôle médical) ;
-- 3. avec la bonne portée : une affectation sur toute l'organisation exige d'être administrateur
--    de toute l'organisation ; une affectation sur un établissement exige de l'être sur cet établissement.
create policy user_roles_insert on public.user_roles
  for insert to authenticated
  with check (
    user_id <> (select auth.uid())
    and app.has_scoped_permission('admin.manage_users', facility_id)
    and exists (select 1 from public.profiles p
                where p.id = user_roles.user_id
                  and p.organization_id = (select app.current_organization_id()))
  );

create policy user_roles_update on public.user_roles
  for update to authenticated
  using (
    user_id <> (select auth.uid())
    and app.has_scoped_permission('admin.manage_users', facility_id)
    and exists (select 1 from public.profiles p
                where p.id = user_roles.user_id
                  and p.organization_id = (select app.current_organization_id()))
  )
  with check (
    user_id <> (select auth.uid())
    and app.has_scoped_permission('admin.manage_users', facility_id)
    and exists (select 1 from public.profiles p
                where p.id = user_roles.user_id
                  and p.organization_id = (select app.current_organization_id()))
  );

-- Pas de suppression : on révoque (status = 'REVOKED') ou on clôt (valid_to).
revoke delete on public.user_roles from authenticated;
revoke all on public.roles, public.permissions, public.role_permissions, public.user_roles from anon;
revoke insert, update, delete on public.roles, public.permissions, public.role_permissions from authenticated;

-- -----------------------------------------------------------------------------
-- Droits d'écriture sur les tables d'organisation (créées à la migration précédente)
-- -----------------------------------------------------------------------------
create policy organizations_update_admin on public.organizations
  for update to authenticated
  using (id = (select app.current_organization_id()) and (select app.has_org_permission('admin.manage_settings')))
  with check (id = (select app.current_organization_id()));

create policy facilities_insert_admin on public.facilities
  for insert to authenticated
  with check (organization_id = (select app.current_organization_id())
              and (select app.has_org_permission('admin.manage_settings')));
create policy facilities_update_admin on public.facilities
  for update to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('admin.manage_settings', facilities.id)))
  with check (organization_id = (select app.current_organization_id()));

create policy departments_write_admin on public.departments
  for all to authenticated
  using ((select app.has_permission('admin.manage_settings', departments.facility_id))
         and departments.facility_id in (select app.current_facility_ids()))
  with check ((select app.has_permission('admin.manage_settings', departments.facility_id))
              and departments.facility_id in (select app.current_facility_ids()));

create policy services_write_admin on public.services
  for all to authenticated
  using ((select app.has_permission('admin.manage_settings', services.facility_id))
         and services.facility_id in (select app.current_facility_ids()))
  with check ((select app.has_permission('admin.manage_settings', services.facility_id))
              and services.facility_id in (select app.current_facility_ids()));

-- Un administrateur (de toute l'organisation) gère les profils, sauf le sien.
create policy profiles_update_admin on public.profiles
  for update to authenticated
  using (organization_id = (select app.current_organization_id())
         and id <> (select auth.uid())
         and (select app.has_org_permission('admin.manage_users')))
  with check (organization_id = (select app.current_organization_id()));

-- Les créations de profils passent par une RPC d'administration (à venir, avec Auth Admin).
-- Les suppressions sont interdites : on désactive.
revoke delete on public.organizations, public.facilities, public.departments,
                 public.services, public.profiles from authenticated;

-- =============================================================================
-- Données de référence : 18 rôles, permissions du MVP, matrice rôle → permissions
-- =============================================================================
insert into public.roles (code, name, description, is_active) values
  ('ADMIN_SYSTEME',       'Administrateur système', 'Paramétrage, comptes et droits', true),
  ('AGENT_ACCUEIL',       'Agent d''accueil',       'Enregistrement des patients, rendez-vous, orientation', true),
  ('AIDE_SOIGNANT',       'Aide-soignant',          'Prise des constantes, appel des patients', true),
  ('CAISSIER',            'Caissier',               'Facturation simple et encaissement', true),
  ('MEDECIN_GENERALISTE', 'Médecin généraliste',    'Consultations', true),
  ('CHIRURGIEN',          'Chirurgien',             'Consultations, programmation et réalisation des interventions', true),
  ('ANESTHESISTE',        'Anesthésiste',           'Consultation pré-anesthésique, anesthésie au bloc', true),
  ('SAGE_FEMME',          'Sage-femme',             'Suivi de grossesse, accouchement, nouveau-né', true),
  ('DIRECTEUR',           'Directeur',              'Pilotage, lecture des tableaux de bord', false),
  ('URGENTISTE',          'Urgentiste',             'Urgences', false),
  ('INFIRMIER',           'Infirmier',              'Soins infirmiers', false),
  ('LABORANTIN',          'Laborantin',             'Laboratoire', false),
  ('RADIOLOGUE',          'Radiologue',             'Imagerie', false),
  ('PHARMACIEN',          'Pharmacien',             'Pharmacie et dispensation', false),
  ('COMPTABLE',           'Comptable',              'Comptabilité', false),
  ('DIRECTEUR_FINANCIER', 'Directeur financier',    'Contrôle de la caisse : validation des factures et des clôtures, annulations', true),
  ('RH',                  'Ressources humaines',    'Gestion du personnel', false),
  ('AUDITEUR',            'Auditeur (lecture seule)', 'Lecture seule et journaux d''audit', false);

insert into public.permissions (code, module, action, description) values
  ('admin.manage_settings',      'admin',        'manage_settings',      'Paramétrer l''organisation, les établissements et les services'),
  ('admin.manage_users',         'admin',        'manage_users',         'Gérer les comptes et leurs rôles'),
  ('audit.view',                 'audit',        'view',                 'Consulter le journal d''audit'),
  ('patient.view',               'patient',      'view',                 'Consulter l''identité des patients'),
  ('patient.create',             'patient',      'create',               'Enregistrer un patient'),
  ('patient.update',             'patient',      'update',               'Modifier l''identité d''un patient'),
  ('appointment.view',           'appointment',  'view',                 'Consulter les rendez-vous'),
  ('appointment.manage',         'appointment',  'manage',               'Créer, déplacer ou annuler un rendez-vous'),
  ('queue.view',                 'queue',        'view',                 'Voir les files d''attente'),
  ('queue.call',                 'queue',        'call',                 'Appeler le patient suivant'),
  ('queue.manage',               'queue',        'manage',               'Orienter un patient, créer un ticket'),
  ('vitals.view',                'vitals',       'view',                 'Consulter les constantes'),
  ('vitals.create',              'vitals',       'create',               'Saisir les constantes'),
  ('vitals.update',              'vitals',       'update',               'Corriger une saisie de constantes'),
  ('consultation.view',          'consultation', 'view',                 'Consulter les consultations'),
  ('consultation.create',        'consultation', 'create',               'Ouvrir et rédiger une consultation'),
  ('consultation.sign',          'consultation', 'sign',                 'Signer une consultation'),
  ('billing.view',               'billing',      'view',                 'Consulter les factures'),
  ('billing.create',             'billing',      'create',               'Créer une facture'),
  ('billing.validate',           'billing',      'validate',             'Valider une facture'),
  ('billing.cancel',             'billing',      'cancel',               'Annuler une facture'),
  ('payment.view',               'payment',      'view',                 'Consulter les paiements'),
  ('payment.create',             'payment',      'create',               'Encaisser un paiement'),
  ('payment.cancel',             'payment',      'cancel',               'Annuler un paiement'),
  ('cash.open_session',          'cash',         'open_session',         'Ouvrir une session de caisse'),
  ('cash.close_session',         'cash',         'close_session',        'Clôturer une session de caisse (déclarer le montant compté)'),
  ('cash.validate_session',      'cash',         'validate_session',     'Contrôler et valider la clôture d''une session de caisse'),
  ('surgery.view',               'surgery',      'view',                 'Consulter les interventions'),
  ('surgery.request',            'surgery',      'request',              'Demander une intervention (dont césarienne)'),
  ('surgery.schedule',           'surgery',      'schedule',             'Programmer une intervention'),
  ('surgery.perform',            'surgery',      'perform',              'Renseigner le déroulé d''une intervention'),
  ('surgery.sign',               'surgery',      'sign',                 'Signer le compte rendu opératoire'),
  ('anesthesia.view',            'anesthesia',   'view',                 'Consulter la consultation pré-anesthésique et la feuille d''anesthésie'),
  ('anesthesia.assess',          'anesthesia',   'assess',               'Réaliser la consultation pré-anesthésique'),
  ('anesthesia.record',          'anesthesia',   'record',               'Tenir la feuille d''anesthésie'),
  ('maternity.view',             'maternity',    'view',                 'Consulter les dossiers de maternité'),
  ('maternity.follow_pregnancy', 'maternity',    'follow_pregnancy',     'Suivre une grossesse (CPN)'),
  ('maternity.record_delivery',  'maternity',    'record_delivery',      'Enregistrer un accouchement et le nouveau-né'),
  ('report.view',                'report',       'view',                 'Consulter les tableaux de bord');

-- Matrice rôle → permissions (MVP : 9 rôles actifs). Les rôles inactifs n'ont encore aucune permission,
-- sauf DIRECTEUR et AUDITEUR (lecture), prêts à être activés.
-- Choix de conception : le passage d'une file à la suivante, la création de la venue
-- et celle du dossier du nouveau-né sont faits par les fonctions serveur (RPC) du geste
-- concerné (constantes saisies, paiement encaissé, ticket créé, accouchement enregistré),
-- sans permission séparée.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('ADMIN_SYSTEME',       array['admin.manage_settings', 'admin.manage_users', 'audit.view', 'report.view']),
  ('AGENT_ACCUEIL',       array['patient.view', 'patient.create', 'patient.update',
                                'appointment.view', 'appointment.manage', 'queue.view', 'queue.manage']),
  ('AIDE_SOIGNANT',       array['patient.view', 'queue.view', 'queue.call', 'vitals.view', 'vitals.create',
                                'vitals.update']),
  ('CAISSIER',            array['patient.view', 'queue.view', 'queue.call', 'billing.view', 'billing.create',
                                'payment.view', 'payment.create', 'cash.open_session', 'cash.close_session']),
  -- Séparation des tâches (décision du 13/12/2026) : le contrôle de la caisse est distinct du caissier.
  ('DIRECTEUR_FINANCIER', array['patient.view', 'billing.view', 'billing.validate', 'billing.cancel',
                                'payment.view', 'payment.cancel', 'cash.validate_session', 'report.view']),
  ('MEDECIN_GENERALISTE', array['patient.view', 'appointment.view', 'queue.view', 'queue.call', 'vitals.view',
                                'vitals.create', 'consultation.view', 'consultation.create', 'consultation.sign',
                                'billing.view', 'surgery.view', 'surgery.request', 'maternity.view']),
  ('CHIRURGIEN',          array['patient.view', 'appointment.view', 'queue.view', 'queue.call', 'vitals.view',
                                'vitals.create', 'consultation.view', 'consultation.create', 'consultation.sign',
                                'surgery.view', 'surgery.request', 'surgery.schedule', 'surgery.perform',
                                'surgery.sign', 'anesthesia.view', 'maternity.view']),
  ('ANESTHESISTE',        array['patient.view', 'appointment.view', 'queue.view', 'queue.call', 'vitals.view',
                                'vitals.create', 'consultation.view', 'surgery.view', 'surgery.perform',
                                'anesthesia.view', 'anesthesia.assess', 'anesthesia.record', 'maternity.view']),
  ('SAGE_FEMME',          array['patient.view', 'appointment.view', 'queue.view', 'queue.call', 'vitals.view',
                                'vitals.create', 'consultation.view', 'consultation.create', 'consultation.sign',
                                'maternity.view', 'maternity.follow_pregnancy', 'maternity.record_delivery',
                                'surgery.view', 'surgery.request']),
  ('DIRECTEUR',           array['report.view', 'patient.view', 'billing.view', 'payment.view']),
  ('AUDITEUR',            array['audit.view', 'report.view', 'patient.view', 'billing.view', 'payment.view'])
) as m(role_code, perms)
join public.roles r on r.code = m.role_code
cross join lateral unnest(m.perms) as perm(code)
join public.permissions p on p.code = perm.code;
