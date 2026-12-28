-- =============================================================================
-- Orientation du patient selon son type de venue (demande de Richo, 28/12/2026)
--
-- Une seule file « Consultation » servait tous les praticiens, et la caisse proposait toujours la
-- consultation générale. Désormais l'accueil choisit un TYPE DE VENUE (générale, pédiatrique…) :
--   - chaque type est lié à un acte du catalogue (son prix) et aux praticiens qui le reçoivent,
--     par leur rôle ou nommément ;
--   - la caisse propose l'acte de ce type ;
--   - au poste du médecin, « Appeler le suivant » laisse à chacun les patients qui lui conviennent.
--     Une urgence reste à tous ; un type que personne de présent ne reçoit revient à tous ;
--     call_ticket permet toujours d'appeler un patient par son nom.
-- Le motif en quelques mots (encounters.reason) reste : il est recopié dans la consultation.
-- Venue sans type (anciennes venues, urgences) : comme avant, pour tous les praticiens.
--
-- Réorienter (change_visit_type) : si la venue est déjà payée et que le nouveau type coûte plus cher,
-- le patient repasse à la caisse pour le COMPLÉMENT (la différence). S'il coûte moins cher, le
-- directeur financier ordonne le remboursement comme pour toute facture (rien d'automatique).
-- =============================================================================

create table public.visit_types (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid         not null references public.organizations (id),
  name               varchar(100) not null check (btrim(name) <> ''),
  -- Même liste que le type de rendez-vous : à l'arrivée, un rendez-vous donne le type de la venue.
  kind               varchar(20)  not null default 'CONSULTATION'
                       check (kind in ('CONSULTATION', 'FOLLOW_UP', 'ANTENATAL')),
  service_catalog_id uuid         not null,
  display_order      smallint     not null default 100 check (display_order between 1 and 999),
  is_active          boolean      not null default true,
  created_at         timestamptz  not null default now(),
  created_by         uuid         default auth.uid(),
  updated_at         timestamptz  not null default now(),
  updated_by         uuid,
  constraint visit_types_same_org unique (id, organization_id),
  constraint visit_types_service_same_org
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.visit_types is
  'Types de venue proposés à l''accueil (consultation générale, pédiatrique…), liés à un acte du catalogue. Modifiés par save_visit_type.';
create unique index visit_types_name_unique on public.visit_types (organization_id, lower(name));

-- Qui reçoit ce type : un rôle entier, ou une personne.
create table public.visit_type_receivers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  visit_type_id   uuid not null,
  role_id         uuid references public.roles (id),
  practitioner_id uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  constraint visit_type_receivers_one check (num_nonnulls(role_id, practitioner_id) = 1),
  constraint visit_type_receivers_role_unique unique (visit_type_id, role_id),
  constraint visit_type_receivers_person_unique unique (visit_type_id, practitioner_id),
  constraint visit_type_receivers_type_same_org
    foreign key (visit_type_id, organization_id) references public.visit_types (id, organization_id) on delete cascade
);
comment on table public.visit_type_receivers is 'Praticiens qui reçoivent un type de venue : par rôle ou nommément.';

alter table public.encounters
  add column visit_type_id uuid,
  add constraint encounters_visit_type_same_org
    foreign key (visit_type_id, organization_id) references public.visit_types (id, organization_id);
comment on column public.encounters.visit_type_id is
  'Type de venue choisi à l''accueil : donne l''acte à la caisse et les praticiens au poste du médecin. Vide : tous les praticiens.';

-- Réorientations : qui, quand, et l'écart de prix si la venue était déjà payée.
create table public.visit_type_changes (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid        not null references public.organizations (id),
  facility_id        uuid        not null,
  encounter_id       uuid        not null,
  patient_id         uuid        not null,
  from_type_id       uuid        references public.visit_types (id),
  to_type_id         uuid        not null references public.visit_types (id),
  service_catalog_id uuid        not null references public.service_catalog (id),
  price_gap          integer     not null default 0,
  paid_amount        bigint      not null default 0,
  invoice_id         uuid        references public.invoices (id),
  changed_at         timestamptz not null default clock_timestamp(),
  changed_by         uuid        not null references public.profiles (id),
  created_at         timestamptz not null default now(),
  created_by         uuid        default auth.uid(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid,
  constraint visit_type_changes_encounter
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id)
);
comment on table public.visit_type_changes is 'Changements de type d''une venue (« Réorienter »), avec le complément éventuel à encaisser.';
comment on column public.visit_type_changes.price_gap is
  'Prix du nouvel acte moins ce qui était déjà payé (hors taxe) : positif = complément à encaisser, négatif = trop payé, 0 = rien (ou pas encore payé).';
comment on column public.visit_type_changes.paid_amount is
  'Consultations payées au moment du changement : si ce montant change (annulation, nouvelle facture), l''écart ne vaut plus rien.';
create index visit_type_changes_encounter_idx on public.visit_type_changes (encounter_id, changed_at desc);
create index visit_type_changes_due_idx on public.visit_type_changes (facility_id, changed_at) where price_gap <> 0;

create trigger a_capitalize before insert or update on public.visit_types
  for each row execute function app.capitalize_columns('name');
create trigger set_created_by before insert on public.visit_types for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.visit_types for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.visit_types for each row execute function app.audit_row('queue');
create trigger set_created_by before insert on public.visit_type_receivers for each row execute function app.set_created_by();
create trigger audit after insert or update or delete on public.visit_type_receivers for each row execute function app.audit_row('queue');
create trigger set_created_by before insert on public.visit_type_changes for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.visit_type_changes for each row execute function app.set_updated_at();
-- L'écart de prix est une donnée de caisse : journal visible avec billing.view.
create trigger audit after insert or update or delete on public.visit_type_changes for each row execute function app.audit_row('billing');

alter table public.visit_types enable row level security;
alter table public.visit_type_receivers enable row level security;
alter table public.visit_type_changes enable row level security;
create policy visit_types_select on public.visit_types for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy visit_type_receivers_select on public.visit_type_receivers for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy visit_type_changes_select on public.visit_type_changes for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('billing.view', facility_id));
revoke all on public.visit_types, public.visit_type_receivers, public.visit_type_changes from anon, authenticated;
grant select on public.visit_types, public.visit_type_receivers, public.visit_type_changes to authenticated;

-- -----------------------------------------------------------------------------
-- Qui reçoit quoi
-- -----------------------------------------------------------------------------

-- Cette personne reçoit-elle ce type ici ? Type vide : tout praticien.
create function app.receives_visit_type(p_user_id uuid, p_visit_type_id uuid, p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.user_has_permission(p_user_id, 'consultation.create', p_facility_id)
     and (p_visit_type_id is null or exists (
       select 1 from public.visit_type_receivers x
       where x.visit_type_id = p_visit_type_id
         and (x.practitioner_id = p_user_id
              or exists (select 1 from public.user_roles ur
                         join public.roles r on r.id = ur.role_id and r.is_active
                         where ur.user_id = p_user_id and ur.role_id = x.role_id and ur.status = 'ACTIVE'
                           and (ur.facility_id is null or ur.facility_id = p_facility_id)
                           and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now())))))
$$;

-- Disponibilité d'un praticien aujourd'hui : la même règle pour l'accueil et pour l'appel des patients.
create function app.practitioner_day_status(p_practitioner_id uuid, p_facility_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when app.practitioner_is_absent(p_practitioner_id, p_facility_id, now(), now() + interval '1 second') then 'ABSENT'
              -- Horaires réglés, mais plus aucune plage aujourd'hui.
              when exists (select 1 from public.practitioner_agendas g
                           join public.practitioner_hours h on h.agenda_id = g.id
                           where g.practitioner_id = p_practitioner_id and g.facility_id = p_facility_id and g.is_active)
                   and not exists (select 1 from public.practitioner_agendas g
                                   join public.practitioner_hours h on h.agenda_id = g.id
                                   cross join lateral app.org_local(g.organization_id, now()) n
                                   where g.practitioner_id = p_practitioner_id and g.facility_id = p_facility_id and g.is_active
                                     and h.weekday = extract(isodow from n) and h.end_time > n::time)
                then 'NOT_TODAY'
              else 'OPEN' end
$$;

-- Reste-t-il quelqu'un pour ce type aujourd'hui (absences et horaires compris) ?
create function app.visit_type_has_receiver(p_visit_type_id uuid, p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.facilities f
    join public.profiles pr on pr.organization_id = f.organization_id and pr.status = 'ACTIVE'
    where f.id = p_facility_id and app.receives_visit_type(pr.id, p_visit_type_id, p_facility_id)
      and app.practitioner_day_status(pr.id, p_facility_id) = 'OPEN')
$$;

-- Cette venue est-elle pour moi ? Le rendez-vous d'abord : le patient attendu par un praticien lui est laissé.
-- Il ne compte plus si ce praticien est absent ou parti, ou si le patient a été réorienté, après son arrivée,
-- vers un type que ce praticien ne reçoit pas. Sinon le type de venue ; et tout le monde quand personne n'est là.
create function app.visit_is_for_me(p_encounter_id uuid, p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select a.practitioner_id = auth.uid() from public.appointments a
     where a.encounter_id = e.id and a.status = 'ARRIVED'
       and app.is_bookable(a.practitioner_id, a.facility_id)
       and not app.practitioner_is_absent(a.practitioner_id, a.facility_id, now(), now() + interval '1 second')
       and (app.receives_visit_type(a.practitioner_id, e.visit_type_id, a.facility_id)
            or not exists (select 1 from public.visit_type_changes x where x.encounter_id = e.id and x.changed_at > a.arrived_at))
     order by (a.practitioner_id = auth.uid()) desc limit 1),
    e.visit_type_id is null
      or app.receives_visit_type(auth.uid(), e.visit_type_id, p_facility_id)
      or not app.visit_type_has_receiver(e.visit_type_id, p_facility_id))
  from public.encounters e where e.id = p_encounter_id
$$;
revoke all on function app.receives_visit_type(uuid, uuid, uuid), app.practitioner_day_status(uuid, uuid),
  app.visit_type_has_receiver(uuid, uuid), app.visit_is_for_me(uuid, uuid) from public;
-- Lue par queue_board, qui s'exécute avec les droits de l'utilisateur.
grant execute on function app.visit_is_for_me(uuid, uuid) to authenticated, service_role;

-- Type d'une venue ouverte par un rendez-vous : le premier type du même genre que ce praticien reçoit.
create function app.appointment_visit_type(p_appointment public.appointments)
returns uuid
language sql
stable
set search_path = ''
as $$
  select v.id from public.visit_types v
  join public.service_catalog c on c.id = v.service_catalog_id and c.is_active
  where v.organization_id = p_appointment.organization_id and v.is_active and v.kind = p_appointment.appointment_type
    and app.receives_visit_type(p_appointment.practitioner_id, v.id, p_appointment.facility_id)
  order by v.display_order, v.name limit 1
$$;
revoke all on function app.appointment_visit_type(public.appointments) from public;

-- Types proposés à l'accueil, avec les praticiens qui les reçoivent et leur disponibilité.
-- Un type dont l'acte est retiré du catalogue n'est plus proposé.
create function public.visit_types_for_reception(p_facility_id uuid)
returns table (visit_type_id uuid, name text, kind text, receivers jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('queue.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux files d''attente.' using errcode = '42501';
  end if;
  return query
  select v.id, v.name::text, v.kind::text,
         coalesce((
           select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.display_name, 'status',
             app.practitioner_day_status(pr.id, p_facility_id)) order by pr.display_name, pr.id)
           from public.profiles pr
           where pr.organization_id = v_org and pr.status = 'ACTIVE'
             and app.receives_visit_type(pr.id, v.id, p_facility_id)), '[]'::jsonb)
  from public.visit_types v
  join public.service_catalog c on c.id = v.service_catalog_id and c.is_active
  where v.organization_id = v_org and v.is_active
  order by v.display_order, v.name;
end;
$$;
comment on function public.visit_types_for_reception is
  'Types de venue proposés et praticiens qui les reçoivent : OPEN, NOT_TODAY (plus de consultation aujourd''hui) ou ABSENT (queue.view).';

-- -----------------------------------------------------------------------------
-- Réglage (Finances)
-- -----------------------------------------------------------------------------
create function public.visit_type_candidates()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de régler les types de venue.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) order by r.name), '[]'::jsonb)
              from public.roles r
              where r.is_active and exists (select 1 from public.role_permissions rp join public.permissions p on p.id = rp.permission_id
                                            where rp.role_id = r.id and p.code = 'consultation.create')),
    'practitioners', (select coalesce(jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.display_name) order by pr.display_name, pr.id), '[]'::jsonb)
                      from public.profiles pr
                      where pr.organization_id = v_org and pr.status = 'ACTIVE'
                        and exists (select 1 from public.facilities f where f.organization_id = v_org
                                    and app.user_has_permission(pr.id, 'consultation.create', f.id))));
end;
$$;
comment on function public.visit_type_candidates is 'Rôles et personnes qui peuvent recevoir un type de venue (billing.manage_prices).';

create function public.save_visit_type(
  p_id                  uuid,
  p_name                text,
  p_kind                text,
  p_service_catalog_id  uuid,
  p_display_order       integer,
  p_is_active           boolean,
  p_role_ids            uuid[],
  p_practitioner_ids    uuid[],
  p_expected_updated_at timestamptz default null
)
returns public.visit_types
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_name    text := app.optional_text(p_name, 100, 'Libellé');
  v_roles   uuid[] := array(select distinct x from unnest(p_role_ids) x where x is not null);
  v_people  uuid[] := array(select distinct x from unnest(p_practitioner_ids) x where x is not null);
  v_service public.service_catalog;
  v_row     public.visit_types;
begin
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de régler les types de venue.' using errcode = '42501';
  end if;
  if v_name is null then
    raise exception 'Indiquez le libellé du type de venue.' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('CONSULTATION', 'FOLLOW_UP', 'ANTENATAL') then
    raise exception 'Choisissez le genre de venue.' using errcode = '22023';
  end if;
  if p_display_order is null or p_display_order not between 1 and 999 then
    raise exception 'Ordre dans la liste : de 1 à 999.' using errcode = '22023';
  end if;
  select c.* into v_service from public.service_catalog c where c.id = p_service_catalog_id and c.organization_id = v_org;
  if v_service.id is null then
    raise exception 'Choisissez l''acte facturé pour ce type de venue.' using errcode = '22023';
  end if;
  if v_service.category not in ('CONSULTATION', 'MATERNITY')
     or exists (select 1 from public.delivery_forfaits d where d.service_catalog_id = v_service.id) then
    raise exception 'L''acte « % » n''est pas une consultation.', v_service.name using errcode = '22023';
  end if;
  if coalesce(p_is_active, true) and not v_service.is_active then
    raise exception 'L''acte « % » est retiré du catalogue : proposez-le de nouveau, ou choisissez-en un autre.', v_service.name
      using errcode = '22023';
  end if;
  if cardinality(v_roles) + cardinality(v_people) = 0 then
    raise exception 'Choisissez au moins un praticien ou un rôle qui reçoit ces patients.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_roles) x where not exists (
               select 1 from public.roles r join public.role_permissions rp on rp.role_id = r.id
               join public.permissions p on p.id = rp.permission_id
               where r.id = x and r.is_active and p.code = 'consultation.create'))
     or exists (select 1 from unnest(v_people) x where not exists (
               select 1 from public.profiles pr join public.facilities f on f.organization_id = pr.organization_id
               where pr.id = x and pr.organization_id = v_org and app.user_has_permission(pr.id, 'consultation.create', f.id))) then
    raise exception 'Un des praticiens choisis ne fait pas de consultation : rechargez la page.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.visit_types (organization_id, name, kind, service_catalog_id, display_order, is_active)
    values (v_org, v_name, p_kind, v_service.id, p_display_order, coalesce(p_is_active, true))
    returning * into v_row;
  else
    select v.* into v_row from public.visit_types v where v.id = p_id and v.organization_id = v_org for update;
    if not found then
      raise exception 'Ce type de venue est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ce type de venue a été modifié entre-temps. Rechargez-le avant de le modifier.' using errcode = '40001';
    end if;
    update public.visit_types
    set name = v_name, kind = p_kind, service_catalog_id = v_service.id, display_order = p_display_order,
        is_active = coalesce(p_is_active, true)
    where id = p_id returning * into v_row;
  end if;
  delete from public.visit_type_receivers x
  where x.visit_type_id = v_row.id
    and not (coalesce(x.role_id = any (v_roles), false) or coalesce(x.practitioner_id = any (v_people), false));
  insert into public.visit_type_receivers (organization_id, visit_type_id, role_id)
  select v_org, v_row.id, x from unnest(v_roles) x on conflict do nothing;
  insert into public.visit_type_receivers (organization_id, visit_type_id, practitioner_id)
  select v_org, v_row.id, x from unnest(v_people) x on conflict do nothing;
  perform app.emit_event('visit_type.saved', 'visit_type', v_row.id, null, '{}'::jsonb, v_org);
  return v_row;
exception when unique_violation then
  raise exception 'Un type de venue porte déjà ce nom.' using errcode = '22023';
end;
$$;
comment on function public.save_visit_type is
  'Crée ou modifie un type de venue : acte facturé, praticiens (rôles ou personnes), ordre, proposé ou non (billing.manage_prices sur l''organisation).';

-- -----------------------------------------------------------------------------
-- Complément après une réorientation
-- -----------------------------------------------------------------------------

-- Consultations payées pour cette venue (hors taxe).
create function app.paid_consultations(p_encounter_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(it.line_subtotal), 0)::bigint
  from public.invoices i
  join public.invoice_items it on it.invoice_id = i.id
  join public.service_catalog c on c.id = it.service_id
  where i.encounter_id = p_encounter_id and i.status = 'PAID'
    and (c.category = 'CONSULTATION' or exists (select 1 from public.visit_types v where v.service_catalog_id = c.id))
$$;

-- Écart de prix encore vrai pour cette venue : seulement la DERNIÈRE réorientation, et seulement si ce qui était
-- payé alors l'est toujours (facture annulée, remboursée ou refaite : l'écart ne vaut plus rien).
create function app.visit_price_gap(p_encounter_id uuid)
returns public.visit_type_changes
language sql
stable
security definer
set search_path = ''
as $$
  select x.* from (
    select c.* from public.visit_type_changes c
    where c.encounter_id = p_encounter_id order by c.changed_at desc, c.id limit 1) x
  join public.encounters e on e.id = x.encounter_id and e.status <> 'CANCELLED'
  where x.price_gap <> 0
    and app.paid_consultations(x.encounter_id) = x.paid_amount
    and exists (select 1 from public.invoices i where i.encounter_id = x.encounter_id and i.status = 'PAID')
    -- Pris en charge aux urgences depuis : sa consultation est celle des urgences.
    and not exists (select 1 from public.emergency_visits v
                    where v.patient_id = x.patient_id and v.status <> 'CANCELLED'
                      and (v.care_started_at is not null or (v.status = 'WAITING' and not v.resumed_encounter))
                      and x.encounter_id = any (v.previous_encounter_ids || v.encounter_id))
$$;

-- Complément encore à encaisser pour cette venue (au plus un).
create function app.due_visit_complement(p_encounter_id uuid)
returns public.visit_type_changes
language sql
stable
security definer
set search_path = ''
as $$
  select x.* from app.visit_price_gap(p_encounter_id) x
  where x.price_gap > 0
    and not exists (select 1 from public.invoices i where i.id = x.invoice_id and i.status <> 'CANCELLED')
$$;

-- Complément en cours de facturation : posé par les fonctions ci-dessous, le temps de la transaction.
create function app.billing_visit_change_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(current_setting('sigap.billing_visit_change_id', true), '')::uuid
$$;
revoke all on function app.paid_consultations(uuid), app.visit_price_gap(uuid), app.due_visit_complement(uuid),
  app.billing_visit_change_id() from public;

-- -----------------------------------------------------------------------------
-- Fonctions redéfinies (identiques pour le reste)
-- -----------------------------------------------------------------------------

-- price_line : le complément d'une réorientation se facture à la différence de prix.
create or replace function app.price_line(p_insurance_id uuid, p_service_id uuid, p_quantity integer)
returns table (price_type text, unit_price integer, tax_rate numeric, line_total bigint, coverage_rate numeric, insurer_amount bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_insurance_id is null then 'UNINSURED' else 'INSURED' end,
         pr.price, c.tax_rate, t.total, r.rate,
         round(t.total * r.rate / 100)::bigint
  from public.service_catalog c
  cross join lateral (
    -- Complément d'une venue réorientée : seulement la différence.
    select coalesce((select x.price_gap from public.visit_type_changes x
                     where x.id = app.billing_visit_change_id() and x.service_catalog_id = c.id),
                    case when p_insurance_id is null then c.unit_price else c.insured_price end) as price) pr
  -- Calcul en bigint : le plafond de la facture est contrôlé par l'appelant, sans erreur de dépassement.
  cross join lateral (select p_quantity::bigint * pr.price
                             + round(p_quantity::bigint * pr.price * c.tax_rate / 100)::bigint as total) t
  cross join lateral (
    select coalesce((select x.coverage_rate from public.patient_insurance_rates x
                     where x.patient_insurance_id = p_insurance_id and x.category = c.category), 0) as rate
  ) r
  where c.id = p_service_id
$$;

-- price_invoice_item : le reçu dit que c'est un complément.
create or replace function app.price_invoice_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_insurance uuid;
  v_line      record;
begin
  select i.patient_insurance_id into v_insurance from public.invoices i where i.id = new.invoice_id;
  select * into v_line from app.price_line(v_insurance, new.service_id, new.quantity);
  if not found then
    raise exception 'Un acte de la facture est introuvable.' using errcode = '22023';
  end if;
  new.price_type := v_line.price_type;
  new.unit_price := v_line.unit_price;
  new.tax_rate := v_line.tax_rate;
  new.coverage_rate := v_line.coverage_rate;
  new.insurer_amount := v_line.insurer_amount;
  if app.billing_visit_change_id() is not null then
    new.description := left('Complément : ' || new.description, 150);
  end if;
  return new;
end;
$$;

-- patient_unbilled : complément de consultation compté.
create or replace function app.patient_unbilled(p_patient_id uuid)
returns text[]
language sql
stable
set search_path = ''
as $$
  select array_remove(array[
    -- Venue urgente passée devant la caisse, ou facture annulée. Les urgences comptent leur consultation elles-mêmes.
    case when exists (
      select 1 from public.consultations c join public.encounters e on e.id = c.encounter_id
      where c.patient_id = p_patient_id and c.status <> 'ABANDONED'
        and not exists (select 1 from public.emergency_visits v
                        where v.status <> 'CANCELLED' and c.encounter_id = any (v.previous_encounter_ids || v.encounter_id))
        and not exists (select 1 from public.invoices i where i.encounter_id = c.encounter_id and i.status <> 'CANCELLED')
        -- Facturée après coup, sans la venue.
        and not exists (select 1 from public.invoices i
                        join public.invoice_items it on it.invoice_id = i.id
                        join public.service_catalog s on s.id = it.service_id and s.category = 'CONSULTATION'
                        where i.patient_id = p_patient_id and i.encounter_id is null and i.status <> 'CANCELLED' and i.issued_at >= e.arrived_at))
      then 'consultation' end,
    -- Urgence réorientée après paiement : elle voit le médecin avant de payer la différence.
    case when exists (
      select 1 from public.consultations c
      where c.patient_id = p_patient_id and c.status <> 'ABANDONED' and (app.due_visit_complement(c.encounter_id)).id is not null)
      then 'complément de consultation' end,
    case when exists (
      select 1 from public.emergency_visits v
      where v.patient_id = p_patient_id and v.status <> 'CANCELLED'
        and app.stay_lines_payable(app.emergency_lines(v.organization_id, app.emergency_items(v.id)), v.patient_id, app.org_today(v.organization_id)))
      then 'passage aux urgences' end,
    case when exists (
      select 1 from public.admissions a
      where a.patient_id = p_patient_id
        and app.stay_lines_payable(app.stay_lines(a.organization_id, app.stay_items(a.id)), a.patient_id, app.org_today(a.organization_id)))
      then 'hospitalisation' end,
    case when exists (
      select 1 from public.surgeries s
      where s.patient_id = p_patient_id and s.status in ('IN_PROGRESS', 'COMPLETED', 'CLOSED')
        and not exists (select 1 from public.invoices i where i.surgery_id = s.id and i.status <> 'CANCELLED'))
      then 'intervention au bloc' end,
    case when exists (
      select 1 from public.deliveries d
      where d.patient_id = p_patient_id and app.delivery_desk_billable(d)
        and not exists (select 1 from public.invoices i where i.delivery_id = d.id and i.status <> 'CANCELLED'))
      then 'accouchement' end,
    case when exists (
      select 1 from public.lab_orders o
      where o.patient_id = p_patient_id and o.status in ('IN_PROGRESS', 'PARTIAL', 'COMPLETED')
        and exists (select 1 from public.lab_order_items x where x.lab_order_id = o.id and x.status not in ('PENDING', 'NOT_DONE'))
        and not exists (select 1 from public.invoices i where i.lab_order_id = o.id and i.status <> 'CANCELLED'))
      then 'examens de laboratoire' end,
    case when exists (
      select 1 from public.imaging_orders o
      where o.patient_id = p_patient_id and o.status in ('IN_PROGRESS', 'PARTIAL', 'COMPLETED')
        and exists (select 1 from public.imaging_order_items x where x.imaging_order_id = o.id and x.status <> 'NOT_DONE'
                      and (x.status <> 'PENDING' or exists (select 1 from public.imaging_performances f where f.imaging_order_item_id = x.id)))
        and not exists (select 1 from public.invoices i where i.imaging_order_id = o.id and i.status <> 'CANCELLED'))
      then 'examens de radiologie' end,
    -- Seuls les articles remis comptent, comme pour une demande close : ce qui est validé mais jamais remis n'est pas dû.
    case when exists (
      select 1 from public.pharmacy_requests r
      join public.pharmacy_request_items i on i.request_id = r.id
      join public.pharmacy_products p on p.id = i.product_id
      join public.service_catalog c on c.id = p.service_catalog_id
      where r.patient_id = p_patient_id and r.status in ('APPROVED', 'PARTIALLY_SERVED', 'SERVED', 'CLOSED')
        and app.supplies_price_applies(c, r.requested_at)
        and app.care_supplies_to_bill_quantity(i, 'CLOSED') > 0)
      then 'articles de soins' end
  ], null)
$$;

-- complete_ticket : pas de sortie de la caisse sans le complément.
create or replace function public.complete_ticket(p_ticket_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket  public.queue_tickets;
  v_step    smallint;
  v_next    public.queues;
  v_perm    text;
begin
  -- Même ordre de verrouillage que cancel_encounter (venue, puis ticket) : pas d'interblocage.
  perform 1 from public.encounters e
  where e.id = (select t.encounter_id from public.queue_tickets t
                where t.id = p_ticket_id and t.organization_id = app.current_organization_id())
  for update;
  v_ticket := app.lock_ticket_for_service(p_ticket_id);
  if v_ticket.status <> 'IN_SERVICE' then
    raise exception 'Ce patient n''est pas en cours de prise en charge.' using errcode = '22023';
  end if;
  select q.serve_permission into v_perm from public.queues q where q.id = v_ticket.queue_id;
  -- Décision du 13/12/2026 : le patient paie tout à la caisse avant de voir le médecin.
  if v_perm = 'payment.create' then
    -- Verrou partagé : une annulation de facture simultanée attend la fin du passage.
    perform 1 from public.invoices i
    where i.encounter_id = v_ticket.encounter_id and i.status = 'PAID'
    limit 1
    for share;
    if not found then
      raise exception 'Ce patient n''a pas encore payé : utilisez « Facturer ».' using errcode = '22023';
    end if;
    if exists (select 1 from public.invoices i
               where i.encounter_id = v_ticket.encounter_id and i.status = 'ISSUED') then
      raise exception 'Ce patient a encore une facture à payer (dispense en attente ou reste à payer).'
        using errcode = '22023';
    end if;
    if (app.due_visit_complement(v_ticket.encounter_id)).id is not null then
      raise exception 'Ce patient a été réorienté : encaissez d''abord le complément de sa consultation.' using errcode = '22023';
    end if;
  end if;
  -- Au poste du médecin, le passage se termine par la signature de la consultation, ou par
  -- une consultation prénatale (CPN) notée pendant la venue.
  if v_perm = 'consultation.create' then
    if not exists (select 1 from public.consultations c
                   where c.encounter_id = v_ticket.encounter_id and c.status = 'SIGNED')
       and not exists (select 1 from public.antenatal_visits v where v.encounter_id = v_ticket.encounter_id) then
      raise exception 'La consultation n''est pas encore signée : utilisez « Consulter ».' using errcode = '22023';
    end if;
    -- Une CPN ne termine pas le passage par-dessus le brouillon d'un médecin.
    if exists (select 1 from public.consultations c
               where c.encounter_id = v_ticket.encounter_id and c.status = 'DRAFT') then
      raise exception 'Une consultation est en cours de rédaction pour cette venue : signez-la d''abord.'
        using errcode = '22023';
    end if;
  end if;

  update public.queue_tickets
  set status = 'COMPLETED', completed_at = now(), completed_by = auth.uid()
  where id = v_ticket.id
  returning * into v_ticket;

  select q.step_order into v_step from public.queues q where q.id = v_ticket.queue_id;
  select q.* into v_next from public.queues q
  where q.facility_id = v_ticket.facility_id and q.is_active and q.step_order > v_step
  order by q.step_order limit 1;

  if v_next.id is not null then
    insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id,
                                      priority, previous_ticket_id)
    values (v_ticket.organization_id, v_ticket.facility_id, v_ticket.encounter_id, v_ticket.patient_id,
            v_next.id, v_ticket.priority, v_ticket.id);
  else
    update public.encounters set status = 'COMPLETED', closed_at = now()
    where id = v_ticket.encounter_id and status = 'OPEN';
    perform app.emit_event('encounter.completed', 'encounter', v_ticket.encounter_id, v_ticket.facility_id);
  end if;
  return v_ticket;
end;
$$;

-- open_encounter : type de venue choisi à l'accueil.
drop function public.open_encounter(uuid, uuid, text, text, uuid);
create or replace function public.open_encounter(p_patient_id uuid, p_facility_id uuid, p_reason text default null, p_priority text default 'NORMAL', p_first_queue_id uuid default null, p_visit_type_id uuid default null)
returns public.encounters
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_patient   public.patients;
  v_queue     public.queues;
  v_today     date;
  v_daily     integer;
  v_encounter public.encounters;
  v_priority  text := upper(btrim(coalesce(p_priority, 'NORMAL')));
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('queue.manage', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''orienter des patients dans cet établissement.'
      using errcode = '42501';
  end if;
  if v_priority not in ('NORMAL', 'URGENT') then
    raise exception 'Priorité inconnue.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_reason, ''))) > 200 then
    raise exception 'Le motif ne doit pas dépasser 200 caractères.' using errcode = '22023';
  end if;

  if p_visit_type_id is not null and not exists (
       select 1 from public.visit_types v join public.service_catalog c on c.id = v.service_catalog_id and c.is_active
       where v.id = p_visit_type_id and v.organization_id = v_org and v.is_active) then
    raise exception 'Ce type de venue n''est plus proposé : rechargez la page.' using errcode = '22023';
  end if;

  -- Verrou sur le patient : deux clics simultanés ne créent pas deux venues.
  select p.* into v_patient
  from public.patients p
  where p.id = p_patient_id and p.organization_id = v_org
  for update;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.encounters e where e.patient_id = p_patient_id and e.status = 'OPEN') then
    raise exception 'Ce patient a déjà une venue en cours.' using errcode = '22023';
  end if;

  if p_first_queue_id is null then
    select q.* into v_queue from public.queues q
    where q.facility_id = p_facility_id and q.is_active
    order by q.step_order limit 1;
  else
    select q.* into v_queue from public.queues q
    where q.id = p_first_queue_id and q.facility_id = p_facility_id and q.is_active;
  end if;
  if v_queue.id is null then
    raise exception 'Aucune file d''attente active pour cet établissement.' using errcode = '22023';
  end if;
  -- Paiement avant le médecin : seule une urgence peut être envoyée au-delà de la caisse.
  if v_priority <> 'URGENT' and exists (
       select 1 from public.queues q
       where q.facility_id = p_facility_id and q.is_active and q.serve_permission = 'payment.create'
         and q.step_order < v_queue.step_order) then
    raise exception 'Seule une urgence peut être envoyée directement après la caisse.' using errcode = '22023';
  end if;

  -- Numéro du jour : verrou par établissement et par jour, puis le suivant.
  v_today := app.org_today(v_org);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('encounter_daily:' || p_facility_id::text || ':' || v_today::text, 0));
  select coalesce(max(e.daily_number), 0) + 1 into v_daily
  from public.encounters e
  where e.facility_id = p_facility_id and e.arrival_date = v_today;

  insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number, reason, priority, visit_type_id)
  values (v_org, p_facility_id, p_patient_id, v_today, v_daily, app.clean_text(p_reason), v_priority, p_visit_type_id)
  returning * into v_encounter;

  insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority)
  values (v_org, p_facility_id, v_encounter.id, p_patient_id, v_queue.id, v_priority);

  perform app.emit_event('encounter.opened', 'encounter', v_encounter.id, p_facility_id,
                         jsonb_build_object('queue_code', v_queue.code, 'priority', v_priority));
  return v_encounter;
end;
$$;
comment on function public.open_encounter is 'Ouvre une venue (motif, type de venue) et place le patient dans la première file active (ou p_first_queue_id). Permission queue.manage.';

-- check_in_appointment : la venue prend le type du rendez-vous.
create or replace function public.check_in_appointment(p_appointment_id uuid, p_expected_updated_at timestamptz)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_row       public.appointments;
  v_day       date;
  v_seen      public.encounters;
  v_encounter public.encounters;
begin
  if not exists (select 1 from public.appointments a
                 where a.id = p_appointment_id and a.organization_id = v_org
                   and a.facility_id in (select app.current_facility_ids())
                   and app.has_permission('appointment.manage', a.facility_id)
                   and app.has_permission('queue.manage', a.facility_id)) then
    raise exception 'Vous n''avez pas le droit de noter l''arrivée des patients.' using errcode = '42501';
  end if;
  v_row := app.lock_appointment(p_appointment_id, p_expected_updated_at);
  if app.appointment_state(v_row) not in ('SCHEDULED', 'CONFIRMED', 'NO_SHOW') then
    raise exception 'L''arrivée de ce patient est déjà notée, ou le rendez-vous n''est plus valable.' using errcode = '22023';
  end if;
  v_day := app.org_local(v_org, v_row.starts_at)::date;
  -- NO KEY : une consultation ou une facture créée au même moment (clé étrangère) ne bloque pas.
  perform 1 from public.patients p where p.id = v_row.patient_id for no key update;
  -- Venue terminée où ce praticien a vu le patient, sans que le rendez-vous soit pointé. Arrivée
  -- APRÈS la prise du rendez-vous : « revenez cet après-midi » n'est pas le passage du matin.
  select e.* into v_seen from public.encounters e
  where e.patient_id = v_row.patient_id and e.facility_id = v_row.facility_id and e.status = 'COMPLETED'
    and e.arrival_date = v_day and e.arrived_at >= v_row.created_at
    and v_row.practitioner_id in (select app.encounter_seen_by(e.id))
    and not exists (select 1 from public.appointments a where a.encounter_id = e.id)
  order by e.arrived_at desc limit 1;
  -- Un jour passé : seulement pour régulariser une telle venue.
  if v_day > app.org_today(v_org) or (v_day < app.org_today(v_org) and v_seen.id is null) then
    raise exception 'Ce rendez-vous n''est pas prévu aujourd''hui : déplacez-le, ou ouvrez une venue sans rendez-vous.'
      using errcode = '22023';
  end if;
  -- Toute la suite des déplacements : le remplaçant a pu être déplacé à son tour.
  if exists (with recursive chain as (
               select a.id, a.status from public.appointments a where a.rescheduled_from_id = v_row.id
               union all
               select a.id, a.status from public.appointments a join chain c on a.rescheduled_from_id = c.id)
             select 1 from chain c where c.status not in ('CANCELLED', 'RESCHEDULED')) then
    raise exception 'Un nouveau rendez-vous a déjà été donné à la place de celui-ci.' using errcode = '22023';
  end if;

  select e.* into v_encounter from public.encounters e
  where e.patient_id = v_row.patient_id and e.status = 'OPEN' and v_day = app.org_today(v_org) for update;
  if found then
    -- Déjà envoyé en file aujourd'hui (sans passer par le rendez-vous) : on relie sa venue.
    if v_encounter.facility_id <> v_row.facility_id or v_encounter.arrival_date <> app.org_today(v_org)
       or not exists (select 1 from public.queue_tickets t
                      where t.encounter_id = v_encounter.id and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')) then
      raise exception 'Ce patient a déjà une venue en cours (urgences, hospitalisation ou venue d''un autre jour) : terminez-la d''abord.'
        using errcode = '22023';
    end if;
    -- Déjà reçu, ou en train de l'être, pour autre chose : ce passage n'est pas ce rendez-vous.
    if exists (select 1 from public.appointments a where a.encounter_id = v_encounter.id)
       or exists (select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
                  where t.encounter_id = v_encounter.id and q.serve_permission = 'consultation.create'
                    and t.status in ('IN_SERVICE', 'COMPLETED') and t.called_by is distinct from v_row.practitioner_id) then
      raise exception 'Ce patient est déjà en cours de passage pour une autre consultation : notez cette arrivée quand elle sera terminée.'
        using errcode = '22023';
    end if;
  else
    v_encounter := v_seen;
    if v_encounter.id is null then
      -- Libellé neutre : la caisse lit le motif de la venue.
      v_encounter := public.open_encounter(v_row.patient_id, v_row.facility_id, 'Rendez-vous',
                                           p_visit_type_id => app.appointment_visit_type(v_row));
    end if;
  end if;
  update public.appointments
  set status = 'ARRIVED', arrived_at = now(), encounter_id = v_encounter.id, no_show_at = null, no_show_by = null
  where id = v_row.id returning * into v_row;
  perform app.emit_event('appointment.arrived', 'appointment', v_row.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_encounter.id));
  return v_row;
end;
$$;

-- call_next_ticket : au poste du médecin, seulement les types que cette personne reçoit.
create or replace function public.call_next_ticket(p_queue_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_queue  public.queues;
  v_ticket public.queue_tickets;
begin
  select q.* into v_queue from public.queues q
  where q.id = p_queue_id and q.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette file est introuvable.' using errcode = 'P0002';
  end if;
  if v_queue.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('queue.call', v_queue.facility_id)
     or not app.has_permission(v_queue.serve_permission, v_queue.facility_id) then
    raise exception 'Vous ne pouvez pas appeler les patients de cette file.' using errcode = '42501';
  end if;
  perform app.lock_caller(p_queue_id);

  select t.* into v_ticket from public.queue_tickets t
  where t.queue_id = p_queue_id and t.status in ('CALLED', 'IN_SERVICE') and t.called_by = auth.uid()
  order by t.called_at limit 1;
  if found then
    return v_ticket;
  end if;

  -- SKIP LOCKED : deux postes qui appellent en même temps n'obtiennent pas le même patient.
  select t.* into v_ticket from public.queue_tickets t
  where t.queue_id = p_queue_id and t.status = 'WAITING'
    -- Chez le médecin : le patient attendu par un autre praticien lui est laissé (sauf URGENT) ;
    -- call_ticket permet toujours de l'appeler par son nom.
    and (v_queue.serve_permission <> 'consultation.create' or t.priority = 'URGENT'
         or app.visit_is_for_me(t.encounter_id, t.facility_id))
  order by app.ticket_call_rank(t, auth.uid()), coalesce(t.requeued_at, t.enqueued_at), t.enqueued_at
  limit 1
  for update skip locked;
  if not found then
    return null;
  end if;

  update public.queue_tickets
  set status = 'CALLED', called_at = now(), called_by = auth.uid()
  where id = v_ticket.id
  returning * into v_ticket;
  return v_ticket;
end;
$$;
comment on function public.call_next_ticket is
  'Appelle le patient suivant (URGENT d''abord, puis ordre d''arrivée ; un patient remis en attente cède un tour), sauf ceux qui ont rendez-vous avec un autre praticien ou un type de venue qu''il ne reçoit pas.';

-- queue_board : type de venue, et si ce patient convient à la personne connectée.
drop function public.queue_board(uuid);
create or replace function public.queue_board(p_facility_id uuid)
returns table (ticket_id uuid, queue_id uuid, status text, priority text, enqueued_at timestamptz, requeued_at timestamptz, no_show_count smallint, called_at timestamptz, called_by uuid, called_by_name text, started_at timestamptz, encounter_id uuid, encounter_number text, daily_number integer, reason text, arrived_at timestamptz, patient_id uuid, patient_number text, last_name text, first_name text, gender text, birth_date date, birth_date_is_estimated boolean, appointment_at timestamptz, appointment_practitioner_id uuid, appointment_practitioner_name text, visit_type_id uuid, visit_type_name text, for_me boolean)
language sql
stable
set search_path = ''
as $$
  select t.id, t.queue_id, t.status::text, t.priority::text, t.enqueued_at, t.requeued_at, t.no_show_count,
         t.called_at, t.called_by, pr.display_name::text, t.started_at,
         e.id, e.encounter_number::text, e.daily_number, e.reason::text, e.arrived_at,
         p.id, p.patient_number::text, p.last_name::text, p.first_name::text, p.gender::text,
         p.birth_date, p.birth_date_is_estimated,
         ra.starts_at, ra.practitioner_id, ra.practitioner_name,
         e.visit_type_id, vt.name::text, app.visit_is_for_me(e.id, t.facility_id)
  from public.queue_tickets t
  join public.encounters e on e.id = t.encounter_id
  join public.patients p on p.id = t.patient_id
  left join public.profiles pr on pr.id = t.called_by
  left join public.visit_types vt on vt.id = e.visit_type_id
  left join app.encounter_appointments(p_facility_id) ra on ra.encounter_id = e.id
  where t.facility_id = p_facility_id
    and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')
  order by t.queue_id, (t.status = 'WAITING'),
           case when t.status = 'WAITING' then app.ticket_call_rank(t, auth.uid()) else 0 end,
           (t.priority = 'URGENT') desc,
           coalesce(t.requeued_at, t.enqueued_at), t.enqueued_at
$$;
comment on function public.queue_board is
  'Tickets actifs d''un établissement (appelés et en cours d''abord, puis ordre de passage), avec le rendez-vous et le type de venue.';

-- Ce que la caisse doit savoir d'une venue : l'acte de son type, et le complément éventuel.
create function public.visit_billing(p_encounter_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_encounter public.encounters;
  v_due       public.visit_type_changes;
begin
  select e.* into v_encounter from public.encounters e
  where e.id = p_encounter_id and e.organization_id = app.current_organization_id();
  if v_encounter.id is null then
    raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
  end if;
  if v_encounter.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', v_encounter.facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  v_due := app.due_visit_complement(p_encounter_id);
  return (select jsonb_build_object(
            'visit_type_name', v.name,
            'service_id', case when c.is_active then c.id end,
            'complement', case when v_due.id is not null then
              jsonb_build_object('id', v_due.id, 'service_id', v_due.service_catalog_id, 'amount', v_due.price_gap) end)
          from (select 1) one
          left join public.visit_types v on v.id = v_encounter.visit_type_id
          left join public.service_catalog c on c.id = v.service_catalog_id);
end;
$$;
comment on function public.visit_billing is 'Acte du type de venue et complément à encaisser après une réorientation (billing.create).';

create function public.visit_complements_to_bill(p_facility_id uuid)
returns table (encounter_id uuid, encounter_number text, visit_type_name text, amount integer, changed_at timestamptz,
               patient_id uuid, patient_number text, patient_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select e.id, e.encounter_number::text, v.name::text, d.price_gap, d.changed_at,
         pa.id, pa.patient_number::text, pa.last_name || ' ' || pa.first_name
  from (select distinct x.encounter_id from public.visit_type_changes x
        where x.facility_id = p_facility_id and x.price_gap > 0) w
  cross join lateral app.due_visit_complement(w.encounter_id) d
  join public.encounters e on e.id = w.encounter_id
  join public.visit_types v on v.id = d.to_type_id
  join public.patients pa on pa.id = e.patient_id
  where d.id is not null
  order by d.changed_at;
end;
$$;
comment on function public.visit_complements_to_bill is 'Compléments de consultation à encaisser après une réorientation (billing.create).';

-- Trop payés du dernier mois, pour qui peut ordonner un remboursement.
create function public.visit_overpayments(p_facility_id uuid)
returns table (encounter_id uuid, encounter_number text, visit_type_name text, amount integer, changed_at timestamptz,
               patient_id uuid, patient_number text, patient_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.cancel', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir les remboursements.' using errcode = '42501';
  end if;
  return query
  select e.id, e.encounter_number::text, v.name::text, -g.price_gap, g.changed_at,
         pa.id, pa.patient_number::text, pa.last_name || ' ' || pa.first_name
  from (select distinct x.encounter_id from public.visit_type_changes x
        where x.facility_id = p_facility_id and x.price_gap < 0 and x.changed_at > now() - interval '30 days') w
  cross join lateral app.visit_price_gap(w.encounter_id) g
  join public.encounters e on e.id = w.encounter_id
  join public.visit_types v on v.id = g.to_type_id
  join public.patients pa on pa.id = e.patient_id
  where g.price_gap < 0
  order by g.changed_at;
end;
$$;
comment on function public.visit_overpayments is
  'Patients réorientés vers une consultation moins chère après avoir payé, depuis 30 jours (billing.cancel).';

create function public.quote_visit_complement(p_encounter_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due      public.visit_type_changes;
  v_facility uuid;
  v_result   jsonb;
begin
  -- Le droit d'abord : un soignant n'apprend même pas qu'un complément est dû.
  select e.facility_id into v_facility from public.encounters e
  where e.id = p_encounter_id and e.organization_id = app.current_organization_id();
  if v_facility is null or v_facility not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', v_facility) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  v_due := app.due_visit_complement(p_encounter_id);
  if v_due.id is null then
    raise exception 'Il n''y a plus de complément à encaisser pour cette venue.' using errcode = '22023';
  end if;
  perform set_config('sigap.billing_visit_change_id', v_due.id::text, true);
  v_result := public.quote_invoice(v_due.patient_id, v_due.facility_id,
                                   jsonb_build_array(jsonb_build_object('service_id', v_due.service_catalog_id, 'quantity', 1)));
  perform set_config('sigap.billing_visit_change_id', '', true);
  return v_result;
end;
$$;
comment on function public.quote_visit_complement is 'Devis du complément d''une venue réorientée (billing.create).';

-- Verrouille la venue et rend le complément à facturer ; vide si cette demande est déjà enregistrée.
create function app.lock_visit_complement(p_encounter_id uuid, p_request_id uuid)
returns public.visit_type_changes
language plpgsql
set search_path = ''
as $$
declare
  v_encounter public.encounters;
  v_due       public.visit_type_changes;
  v_invoice   public.invoices;
begin
  select e.* into v_encounter from public.encounters e
  where e.id = p_encounter_id and e.organization_id = app.current_organization_id();
  if v_encounter.id is null then
    raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
  end if;
  if v_encounter.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', v_encounter.facility_id)
     or not app.has_permission('payment.create', v_encounter.facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer et d''encaisser dans cet établissement.' using errcode = '42501';
  end if;
  -- Même ordre de verrouillage que create_invoice_and_pay : la session de caisse, puis la venue.
  perform 1 from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = v_encounter.facility_id for update;
  perform 1 from public.encounters e where e.id = p_encounter_id for update;
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_encounter.organization_id and i.request_id = p_request_id;
    if found then
      select x.* into v_due from public.visit_type_changes x where x.invoice_id = v_invoice.id;
      if v_due.id is null or v_due.encounter_id <> p_encounter_id or v_invoice.status = 'CANCELLED' then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      return v_due;
    end if;
  end if;
  v_due := app.due_visit_complement(p_encounter_id);
  if v_due.id is null then
    raise exception 'Il n''y a plus de complément à encaisser pour cette venue.' using errcode = '22023';
  end if;
  return v_due;
end;
$$;
revoke all on function app.lock_visit_complement(uuid, uuid) from public;

create function public.bill_visit_complement(
  p_encounter_id            uuid,
  p_payment_method_id       uuid,
  p_amount_received         integer default null,
  p_reference               text    default null,
  p_complete_ticket_id      uuid    default null,
  p_expected_total          integer default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due    public.visit_type_changes := app.lock_visit_complement(p_encounter_id, p_request_id);
  v_known  boolean := v_due.invoice_id is not null and exists (
             select 1 from public.invoices i where i.id = v_due.invoice_id and i.status <> 'CANCELLED');
  v_result jsonb;
begin
  if not v_known and p_complete_ticket_id is not null and not exists (
       select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
       where t.id = p_complete_ticket_id and t.encounter_id = p_encounter_id and t.status = 'IN_SERVICE'
         and q.serve_permission = 'payment.create') then
    raise exception 'Ce patient n''est plus en cours de prise en charge à la caisse : rappelez-le depuis la file.'
      using errcode = '22023';
  end if;
  perform set_config('sigap.billing_visit_change_id', v_due.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_due.patient_id,
    p_facility_id       => v_due.facility_id,
    p_items             => jsonb_build_array(jsonb_build_object('service_id', v_due.service_catalog_id, 'quantity', 1)),
    p_payment_method_id => p_payment_method_id,
    p_encounter_id      => p_encounter_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_visit_change_id', '', true);
  if not v_known then
    update public.visit_type_changes set invoice_id = (v_result ->> 'invoice_id')::uuid where id = v_due.id;
    if p_complete_ticket_id is not null then
      perform public.complete_ticket(p_complete_ticket_id);
    end if;
  end if;
  return v_result;
end;
$$;
comment on function public.bill_visit_complement is
  'Encaisse la différence de prix d''une venue réorientée après paiement, et termine le passage à la caisse (billing.create, payment.create).';

create function public.request_visit_complement_waiver(
  p_encounter_id            uuid,
  p_reason_type             text,
  p_comment                 text,
  p_expected_total          integer default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due    public.visit_type_changes := app.lock_visit_complement(p_encounter_id, p_request_id);
  v_result jsonb;
begin
  perform set_config('sigap.billing_visit_change_id', v_due.id::text, true);
  v_result := public.request_invoice_waiver(
    p_patient_id     => v_due.patient_id,
    p_facility_id    => v_due.facility_id,
    p_items          => jsonb_build_array(jsonb_build_object('service_id', v_due.service_catalog_id, 'quantity', 1)),
    p_reason_type    => p_reason_type,
    p_comment        => p_comment,
    p_encounter_id   => p_encounter_id,
    p_expected_total => p_expected_total,
    p_request_id     => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_visit_change_id', '', true);
  update public.visit_type_changes set invoice_id = (v_result ->> 'invoice_id')::uuid
  where id = v_due.id and invoice_id is distinct from (v_result ->> 'invoice_id')::uuid;
  return v_result;
end;
$$;
comment on function public.request_visit_complement_waiver is 'Demande de dispense pour le complément d''une venue réorientée.';

-- -----------------------------------------------------------------------------
-- change_visit_type : « Réorienter »
-- -----------------------------------------------------------------------------
create function public.change_visit_type(p_encounter_id uuid, p_visit_type_id uuid, p_current_type_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_encounter public.encounters;
  v_ticket    public.queue_tickets;
  v_perm      text;
  v_type      public.visit_types;
  v_service   public.service_catalog;
  v_name      text;
  v_paid      bigint := 0;
  v_gap       integer := 0;
  v_cashier   public.queues;
  v_sent      boolean := false;
begin
  select e.* into v_encounter from public.encounters e
  where e.id = p_encounter_id and e.organization_id = app.current_organization_id();
  if v_encounter.id is null then
    raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
  end if;
  -- L'accueil, ou le soignant qui voit l'erreur aux constantes ou en consultation. Pas la caisse : elle encaisse l'écart.
  if v_encounter.facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('queue.manage', v_encounter.facility_id)
             or (app.has_permission('queue.call', v_encounter.facility_id)
                 and (app.has_permission('vitals.create', v_encounter.facility_id)
                      or app.has_permission('consultation.create', v_encounter.facility_id)))) then
    raise exception 'Vous n''avez pas le droit de réorienter un patient.' using errcode = '42501';
  end if;
  select e.* into v_encounter from public.encounters e where e.id = p_encounter_id for update;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est terminée ou annulée.' using errcode = '22023';
  end if;
  if v_encounter.visit_type_id is distinct from p_current_type_id then
    raise exception 'Ce patient vient d''être réorienté par quelqu''un d''autre. Rechargez.' using errcode = '40001';
  end if;
  select v.* into v_type from public.visit_types v
  where v.id = p_visit_type_id and v.organization_id = v_encounter.organization_id and v.is_active;
  select c.* into v_service from public.service_catalog c where c.id = v_type.service_catalog_id and c.is_active;
  if v_service.id is null then
    raise exception 'Choisissez un type de venue proposé.' using errcode = '22023';
  end if;
  if v_type.id = v_encounter.visit_type_id then
    raise exception 'Ce patient a déjà ce type de venue.' using errcode = '22023';
  end if;

  select t.* into v_ticket from public.queue_tickets t
  where t.encounter_id = p_encounter_id and t.status in ('WAITING', 'CALLED', 'IN_SERVICE') for update;
  if v_ticket.id is null then
    raise exception 'Ce patient n''est pas dans la file d''attente (urgences ou hospitalisation).' using errcode = '22023';
  end if;
  if exists (select 1 from public.consultations c where c.encounter_id = p_encounter_id and c.status <> 'ABANDONED')
     or exists (select 1 from public.antenatal_visits a where a.encounter_id = p_encounter_id) then
    raise exception 'La consultation de cette venue est commencée : abandonnez-la d''abord, avec retour dans la file.'
      using errcode = '22023';
  end if;
  select q.serve_permission into v_perm from public.queues q where q.id = v_ticket.queue_id;
  if v_perm = 'payment.create' and v_ticket.status = 'IN_SERVICE' then
    raise exception 'Ce patient est en train de payer : réorientez-le après la caisse.' using errcode = '22023';
  end if;
  if v_perm = 'consultation.create' and v_ticket.status <> 'WAITING' and v_ticket.called_by is distinct from auth.uid() then
    select p.display_name into v_name from public.profiles p where p.id = v_ticket.called_by;
    raise exception 'Ce patient est appelé par % : demandez-lui de le réorienter.', coalesce(v_name, 'un praticien')
      using errcode = '22023';
  end if;
  if exists (select 1 from public.invoices i where i.encounter_id = p_encounter_id and i.status = 'ISSUED') then
    raise exception 'Une facture de cette venue attend son règlement ou une dispense : terminez-la d''abord à la caisse.'
      using errcode = '22023';
  end if;

  -- Déjà payée ? Écart entre le nouvel acte et les consultations payées, au tarif du patient aujourd'hui.
  if exists (select 1 from public.invoices i where i.encounter_id = p_encounter_id and i.status = 'PAID') then
    v_paid := app.paid_consultations(p_encounter_id);
    select pl.unit_price - v_paid into v_gap
    from app.price_line(app.applicable_patient_insurance(v_encounter.patient_id, app.org_today(v_encounter.organization_id)),
                        v_service.id, 1) pl;
  end if;

  -- Seule la dernière réorientation compte : un complément pas encore payé est remplacé.
  insert into public.visit_type_changes (organization_id, facility_id, encounter_id, patient_id, from_type_id, to_type_id,
                                         service_catalog_id, price_gap, paid_amount, changed_by)
  values (v_encounter.organization_id, v_encounter.facility_id, p_encounter_id, v_encounter.patient_id,
          v_encounter.visit_type_id, v_type.id, v_service.id, v_gap, v_paid, auth.uid());
  update public.encounters set visit_type_id = v_type.id where id = p_encounter_id;

  if v_perm = 'consultation.create' then
    select q.* into v_cashier from public.queues q
    where q.facility_id = v_encounter.facility_id and q.is_active and q.serve_permission = 'payment.create'
    order by q.step_order limit 1;
    if v_gap > 0 and v_ticket.priority <> 'URGENT' and v_cashier.id is not null then
      -- Le complément se paie avant le médecin, comme la consultation. Une urgence, elle, n'attend pas.
      update public.queue_tickets set status = 'CANCELLED' where id = v_ticket.id;
      insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority, previous_ticket_id)
      values (v_ticket.organization_id, v_ticket.facility_id, p_encounter_id, v_ticket.patient_id, v_cashier.id,
              v_ticket.priority, v_ticket.id);
      v_sent := true;
    elsif v_ticket.status <> 'WAITING' then
      -- Appelé par erreur : il reprend sa place, pour le praticien qui convient.
      update public.queue_tickets
      set status = 'WAITING', called_at = null, called_by = null, started_at = null
      where id = v_ticket.id;
    end if;
  end if;
  -- Les tableaux des autres postes suivent les tickets : on signale le nouveau type tout de suite.
  update public.queue_tickets set updated_at = now()
  where encounter_id = p_encounter_id and status in ('WAITING', 'CALLED', 'IN_SERVICE');

  perform app.emit_event('encounter.reoriented', 'encounter', p_encounter_id, v_encounter.facility_id,
                         jsonb_build_object('visit_type_id', v_type.id));
  -- Aucun montant : les soignants ne voient pas la caisse.
  return jsonb_build_object('visit_type_name', v_type.name, 'sent_to_cashier', v_sent,
                            'price', case when v_gap > 0 then 'TO_PAY' when v_gap < 0 then 'OVERPAID' else 'SAME' end);
end;
$$;
comment on function public.change_visit_type is
  'Réoriente un patient vers un autre type de venue (accueil, ou soignant qui appelle). Déjà payé et plus cher : retour à la caisse pour le complément.';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in
             ('open_encounter', 'queue_board', 'visit_types_for_reception', 'visit_type_candidates', 'save_visit_type',
              'visit_billing', 'visit_complements_to_bill', 'visit_overpayments', 'quote_visit_complement', 'bill_visit_complement',
              'request_visit_complement_waiver', 'change_visit_type') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
