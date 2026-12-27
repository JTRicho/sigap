-- =============================================================================
-- Assurances, n°55 (décision de Richo du 27/12/2026) : dérogation sur attestation de
-- renouvellement.
--   * Carte expirée (ou sur le point de l'être) : l'accueil note la référence et la date de
--     l'attestation de renouvellement remise par le patient.
--   * Le tarif assuré reste appliqué au plus 30 jours après la fin de la carte, ou jusqu'à
--     la date d'effet de la nouvelle carte si elle est saisie avant.
--   * Tout est tracé (journal) ; le directeur financier (ou qui gère les assurances) voit les
--     dérogations et peut en retirer une : le tarif non assuré s'applique alors aux factures
--     suivantes (les factures déjà émises gardent leurs parts).
-- =============================================================================

create table public.insurance_renewal_attestations (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  patient_insurance_id uuid         not null,
  reference            varchar(50)  not null check (btrim(reference) <> ''),
  attested_on          date         not null,
  grace_until          date         not null,
  status               varchar(20)  not null default 'ACTIVE' check (status in ('ACTIVE', 'WITHDRAWN')),
  withdrawn_at         timestamptz,
  withdrawn_by         uuid         references public.profiles (id),
  withdraw_reason      varchar(200),
  created_at           timestamptz  not null default now(),
  created_by           uuid         default auth.uid(),
  updated_at           timestamptz  not null default now(),
  updated_by           uuid,
  constraint insurance_renewal_attestations_card_same_org
    foreign key (patient_insurance_id, organization_id) references public.patient_insurances (id, organization_id),
  constraint insurance_renewal_attestations_withdraw_coherent
    check ((status = 'WITHDRAWN') = (withdrawn_at is not null)
           and (status <> 'WITHDRAWN' or (withdrawn_by is not null and withdraw_reason is not null)))
);
comment on table public.insurance_renewal_attestations is
  'Dérogation : attestation de renouvellement d''une carte expirée ; tarif assuré maintenu jusqu''à grace_until (fin de carte + 30 jours au plus).';
comment on column public.insurance_renewal_attestations.grace_until is
  'Dernier jour où la carte reste appliquée grâce à l''attestation (fin de validité de la carte + 30 jours).';
-- Une seule attestation par carte, même retirée : un retrait par le directeur financier est définitif.
create unique index insurance_renewal_attestations_one_per_card
  on public.insurance_renewal_attestations (patient_insurance_id);
create index insurance_renewal_attestations_org_idx
  on public.insurance_renewal_attestations (organization_id, status, grace_until);

create trigger set_created_by before insert on public.insurance_renewal_attestations
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.insurance_renewal_attestations
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.insurance_renewal_attestations
  for each row execute function app.audit_row('patient');

alter table public.insurance_renewal_attestations enable row level security;
create policy insurance_renewal_attestations_select on public.insurance_renewal_attestations
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('patient.view')));
revoke all on public.insurance_renewal_attestations from anon;
revoke insert, update, delete, truncate, references, trigger on public.insurance_renewal_attestations from authenticated;
grant select on public.insurance_renewal_attestations to authenticated;

-- Si la fin de validité d'une carte est corrigée, la dérogation suit : 30 jours après la
-- nouvelle fin, jamais plus.
create or replace function app.sync_attestation_grace()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.insurance_renewal_attestations
  set grace_until = new.valid_to + 30
  where patient_insurance_id = new.id and status = 'ACTIVE' and grace_until <> new.valid_to + 30;
  return null;
end;
$$;
revoke all on function app.sync_attestation_grace() from public, anon, authenticated;
create trigger sync_attestation_grace after update of valid_to on public.patient_insurances
  for each row when (old.valid_to is distinct from new.valid_to)
  execute function app.sync_attestation_grace();

-- -----------------------------------------------------------------------------
-- Dernier jour où une carte s'applique : sa fin de validité, prolongée par une attestation
-- de renouvellement en cours.
-- -----------------------------------------------------------------------------
create or replace function app.card_coverage_end(p_insurance_id uuid, p_valid_to date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(p_valid_to, coalesce((select a.grace_until from public.insurance_renewal_attestations a
                                         where a.patient_insurance_id = p_insurance_id and a.status = 'ACTIVE'),
                                        p_valid_to))
$$;

-- Carte applicable à une date : même règle qu'avant, la fin de validité étant prolongée par
-- une attestation en cours (pour la carte active comme pour celle qu'une carte future remplace).
create or replace function app.applicable_patient_insurance(p_patient_id uuid, p_on date)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
  from public.patient_insurances a
  join public.patients p on p.id = a.patient_id and p.insurance_type = 'INSURED'
  cross join lateral (
    select a.id, a.insurer_id, 1 as rank
    where p_on between a.valid_from and app.card_coverage_end(a.id, a.valid_to)
    union all
    select o.id, o.insurer_id, 2 from public.patient_insurances o
    where o.id = a.replaces_id and o.status = 'REPLACED'
      and p_on < a.valid_from and p_on between o.valid_from and app.card_coverage_end(o.id, o.valid_to)
  ) c
  join public.insurers i on i.id = c.insurer_id and i.is_active
  where a.patient_id = p_patient_id and a.status = 'ACTIVE'
  order by c.rank
  limit 1
$$;

-- -----------------------------------------------------------------------------
-- patient_insurance_status : nouvel état RENEWAL_PENDING (carte expirée, tarif assuré
-- maintenu sur attestation ; days_left = jours restants de dérogation) et colonnes de
-- l'attestation. Les autres états ne changent pas.
-- -----------------------------------------------------------------------------
drop function public.patient_insurance_status(uuid);
create function public.patient_insurance_status(p_patient_id uuid)
returns table (
  insurance_type        text,
  state                 text,
  patient_insurance_id  uuid,
  insurer_id            uuid,
  insurer_code          text,
  insurer_name          text,
  card_number           text,
  valid_from            date,
  valid_to              date,
  days_left             integer,
  next_valid_from       date,
  attestation_id        uuid,
  attestation_reference text,
  grace_until           date,
  attestation_withdrawn boolean
)
language sql
stable
set search_path = ''
as $$
  select p.insurance_type::text,
         case
           when p.insurance_type = 'UNINSURED' then 'UNINSURED'
           when a.id is null then 'NO_CARD'
           when not i.is_active then 'INSURER_INACTIVE'
           when t.today < c.valid_from then 'NOT_YET'
           when t.today > c.valid_to and att.grace_until >= t.today then 'RENEWAL_PENDING'
           when t.today > c.valid_to then 'EXPIRED'
           when c.valid_to - t.today <= 15 then 'EXPIRING'
           else 'VALID'
         end,
         c.id, i.id, i.code::text, i.name::text, c.card_number::text, c.valid_from, c.valid_to,
         case when c.id is null then null
              when t.today > c.valid_to and att.grace_until >= t.today then att.grace_until - t.today
              else c.valid_to - t.today end,
         case when c.id is distinct from a.id then a.valid_from end,
         att.id, att.reference::text, att.grace_until,
         exists (select 1 from public.insurance_renewal_attestations w
                 where w.patient_insurance_id = c.id and w.status = 'WITHDRAWN')
  from public.patients p
  cross join lateral (select app.org_today(p.organization_id) as today) t
  left join public.patient_insurances a on a.patient_id = p.id and a.status = 'ACTIVE'
  left join lateral (
    select o.* from public.patient_insurances o
    where o.id = a.replaces_id and o.status = 'REPLACED'
      and t.today < a.valid_from
      and t.today between o.valid_from
                      and greatest(o.valid_to, coalesce((select x.grace_until from public.insurance_renewal_attestations x
                                                          where x.patient_insurance_id = o.id and x.status = 'ACTIVE'),
                                                         o.valid_to))
  ) prev on true
  left join lateral (select coalesce(prev.id, a.id) as id) pick on true
  left join public.patient_insurances c on c.id = pick.id
  left join public.insurers i on i.id = c.insurer_id
  left join public.insurance_renewal_attestations att on att.patient_insurance_id = c.id and att.status = 'ACTIVE'
  where p.id = p_patient_id
$$;
comment on function public.patient_insurance_status is
  'État de l''assurance d''un patient (UNINSURED, NO_CARD, INSURER_INACTIVE, NOT_YET, VALID, EXPIRING ≤ 15 j, RENEWAL_PENDING sur attestation, EXPIRED) pour les bandeaux.';

-- -----------------------------------------------------------------------------
-- record_renewal_attestation : l'accueil note l'attestation de renouvellement de la carte
-- active (patient.update). Carte expirée depuis moins de 30 jours, ou qui expire dans 15
-- jours au plus. Une seule attestation en cours par carte.
-- -----------------------------------------------------------------------------
create or replace function public.record_renewal_attestation(
  p_insurance_id uuid,
  p_reference    text,
  p_attested_on  date
)
returns public.insurance_renewal_attestations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_card    public.patient_insurances;
  v_patient public.patients;
  v_today   date;
  v_row     public.insurance_renewal_attestations;
begin
  -- Même ordre de verrous que la facturation : patient, puis carte.
  select pi.* into v_card from public.patient_insurances pi
  where pi.id = p_insurance_id and pi.organization_id = v_org;
  if found then
    select p.* into v_patient from public.patients p where p.id = v_card.patient_id for update;
    select pi.* into v_card from public.patient_insurances pi where pi.id = p_insurance_id for update;
  end if;
  if v_card.id is null or not app.has_permission('patient.update', v_patient.facility_id) then
    raise exception 'Vous n''avez pas le droit de modifier cette carte.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est décédé.' using errcode = '22023';
  end if;
  if v_card.status <> 'ACTIVE' then
    raise exception 'Une attestation se note sur la carte en cours du patient.' using errcode = '22023';
  end if;
  if not (select i.is_active from public.insurers i where i.id = v_card.insurer_id) then
    raise exception 'L''assureur de cette carte est suspendu : pas de dérogation possible.' using errcode = '22023';
  end if;
  if v_card.valid_to - v_today > 15 then
    raise exception 'Cette carte est encore valable plus de 15 jours : l''attestation n''est pas nécessaire.'
      using errcode = '22023';
  end if;
  if v_today > v_card.valid_to + 30 then
    raise exception 'Cette carte a expiré il y a plus de 30 jours : la dérogation n''est plus possible, saisissez la nouvelle carte.'
      using errcode = '22023';
  end if;
  if app.clean_text(p_reference) is null or length(app.clean_text(p_reference)) > 50 then
    raise exception 'Indiquez la référence de l''attestation (50 caractères au plus).' using errcode = '22023';
  end if;
  if p_attested_on is null or p_attested_on > v_today or p_attested_on < v_card.valid_to - 90 then
    raise exception 'Date de l''attestation invalide (pas dans le futur, ni plus de 90 jours avant la fin de la carte).'
      using errcode = '22023';
  end if;
  if exists (select 1 from public.insurance_renewal_attestations a
             where a.patient_insurance_id = v_card.id and a.status = 'WITHDRAWN') then
    raise exception 'La dérogation de cette carte a été retirée par le directeur financier : saisissez la nouvelle carte.'
      using errcode = '22023';
  end if;
  if exists (select 1 from public.insurance_renewal_attestations a where a.patient_insurance_id = v_card.id) then
    raise exception 'Une attestation est déjà enregistrée pour cette carte.' using errcode = '22023';
  end if;

  insert into public.insurance_renewal_attestations (organization_id, patient_insurance_id, reference, attested_on, grace_until)
  values (v_org, v_card.id, upper(app.clean_text(p_reference)), p_attested_on, v_card.valid_to + 30)
  returning * into v_row;
  perform app.emit_event('patient.insurance_attested', 'patient', v_patient.id, v_patient.facility_id,
                         jsonb_build_object('patient_insurance_id', v_card.id, 'attestation_id', v_row.id));
  return v_row;
exception when unique_violation then
  raise exception 'Une attestation est déjà enregistrée pour cette carte.' using errcode = '22023';
end;
$$;
comment on function public.record_renewal_attestation is
  'Note une attestation de renouvellement (accueil) : tarif assuré maintenu 30 jours au plus après la fin de la carte.';

-- -----------------------------------------------------------------------------
-- withdraw_renewal_attestation : le directeur financier (billing.validate sur l'établissement)
-- ou qui gère les assurances (insurance.manage, toute l'organisation) retire une dérogation.
-- -----------------------------------------------------------------------------
create or replace function public.withdraw_renewal_attestation(p_attestation_id uuid, p_reason text)
returns public.insurance_renewal_attestations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_row     public.insurance_renewal_attestations;
  v_card    public.patient_insurances;
  v_patient public.patients;
begin
  select a.* into v_row from public.insurance_renewal_attestations a
  where a.id = p_attestation_id and a.organization_id = v_org;
  if found then
    select pi.* into v_card from public.patient_insurances pi where pi.id = v_row.patient_insurance_id;
    select p.* into v_patient from public.patients p where p.id = v_card.patient_id for update;
    perform 1 from public.patient_insurances pi where pi.id = v_card.id for update;
    select a.* into v_row from public.insurance_renewal_attestations a where a.id = p_attestation_id for update;
  end if;
  if v_row.id is null
     or not (app.has_org_permission('insurance.manage') or app.has_permission('billing.validate', v_patient.facility_id)) then
    raise exception 'Vous n''avez pas le droit de retirer cette dérogation.' using errcode = '42501';
  end if;
  if v_row.status <> 'ACTIVE' then
    raise exception 'Cette dérogation est déjà retirée.' using errcode = '22023';
  end if;
  if app.clean_text(p_reason) is null or length(app.clean_text(p_reason)) > 200 then
    raise exception 'Indiquez le motif du retrait (200 caractères au plus).' using errcode = '22023';
  end if;
  update public.insurance_renewal_attestations
  set status = 'WITHDRAWN', withdrawn_at = now(), withdrawn_by = auth.uid(), withdraw_reason = app.clean_text(p_reason)
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('patient.insurance_attestation_withdrawn', 'patient', v_patient.id, v_patient.facility_id,
                         jsonb_build_object('patient_insurance_id', v_card.id, 'attestation_id', v_row.id));
  return v_row;
end;
$$;
comment on function public.withdraw_renewal_attestation is
  'Retire une dérogation sur attestation (directeur financier ou gestion des assurances) ; les factures suivantes reviennent au tarif non assuré.';

-- -----------------------------------------------------------------------------
-- renewal_attestations : dérogations en cours (ou toutes, sur 90 jours) pour le directeur
-- financier et ceux qui gèrent les assurances, avec le nombre de factures émises sous dérogation.
-- -----------------------------------------------------------------------------
create or replace function public.renewal_attestations(p_active_only boolean default true)
returns table (
  id               uuid,
  status           text,
  reference        text,
  attested_on      date,
  grace_until      date,
  patient_id       uuid,
  patient_name     text,
  patient_number   text,
  insurer_code     text,
  card_number      text,
  card_valid_to    date,
  recorded_at      timestamptz,
  recorded_by_name text,
  withdrawn_at     timestamptz,
  withdrawn_by_name text,
  withdraw_reason  text,
  invoice_count    integer,
  insurer_amount   bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null
     or not (app.has_org_permission('insurance.manage') or app.has_permission('billing.validate')) then
    raise exception 'Vous n''avez pas accès aux dérogations d''assurance.' using errcode = '42501';
  end if;
  return query
  select a.id, a.status::text, a.reference::text, a.attested_on, a.grace_until,
         p.id, (p.last_name || ' ' || p.first_name)::text, p.patient_number::text,
         i.code::text, pi.card_number::text, pi.valid_to,
         a.created_at, rb.display_name::text, a.withdrawn_at, wb.display_name::text, a.withdraw_reason::text,
         coalesce(inv.n, 0), coalesce(inv.amount, 0)
  from public.insurance_renewal_attestations a
  join public.patient_insurances pi on pi.id = a.patient_insurance_id
  join public.patients p on p.id = pi.patient_id
  join public.insurers i on i.id = pi.insurer_id
  left join public.profiles rb on rb.id = a.created_by
  left join public.profiles wb on wb.id = a.withdrawn_by
  left join lateral (
    select count(*)::integer as n, sum(v.insurer_amount)::bigint as amount
    from public.invoices v
    where v.patient_insurance_id = pi.id and v.status <> 'CANCELLED' and v.invoice_date > pi.valid_to
  ) inv on true
  where a.organization_id = v_org
    and (app.has_org_permission('insurance.manage') or app.has_permission('billing.validate', p.facility_id))
    and (case when p_active_only then a.status = 'ACTIVE' and a.grace_until >= app.org_today(v_org)
                   -- carte encore en cours, ou remplacée par une carte qui n'a pas encore commencé
                   and (pi.status = 'ACTIVE'
                        or (pi.status = 'REPLACED' and exists (
                              select 1 from public.patient_insurances n
                              where n.replaces_id = pi.id and n.status = 'ACTIVE' and n.valid_from > app.org_today(v_org))))
              else a.created_at >= now() - interval '90 days' end)
  order by a.grace_until, a.created_at;
end;
$$;
comment on function public.renewal_attestations is
  'Dérogations sur attestation de renouvellement (en cours, ou des 90 derniers jours) avec les factures émises sous dérogation.';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  app.card_coverage_end(uuid, date),
  public.patient_insurance_status(uuid),
  public.record_renewal_attestation(uuid, text, date),
  public.withdraw_renewal_attestation(uuid, text),
  public.renewal_attestations(boolean)
  from public, anon;
grant execute on function
  public.patient_insurance_status(uuid),
  public.record_renewal_attestation(uuid, text, date),
  public.withdraw_renewal_attestation(uuid, text),
  public.renewal_attestations(boolean)
  to authenticated;
