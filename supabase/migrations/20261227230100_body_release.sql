-- =============================================================================
-- Retrait du corps d'un patient décédé (réponse n°1, décision de Richo du 27/12/2026).
-- La famille règle la facture avant le retrait. Tant qu'il reste une somme due, ou un acte fait mais pas encore
-- facturé, le retrait ne s'enregistre pas, sauf accord du directeur ou du directeur financier (billing.grant_waiver).
-- L'accord n'efface pas la dette. Les soignants voient que c'est bloqué, jamais les montants.
-- =============================================================================
-- La patiente est décédée pendant cette admission : avant la naissance (admission annulée pour ce motif),
-- à la sortie, au bloc, ou admission restée ouverte. À lire avec un dossier « décédé ».
create function app.is_maternal_death_delivery(p_delivery public.deliveries)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(p_delivery.cancel_type = 'MATERNAL_DEATH', false)
    or (p_delivery.status <> 'CANCELLED'
        and (p_delivery.discharged_at is null or coalesce(p_delivery.discharge_destination = 'DECEASED', false)
             or exists (select 1 from public.surgeries s where s.id = p_delivery.surgery_id and s.outcome_destination = 'DECEASED')))
$$;
revoke all on function app.is_maternal_death_delivery(public.deliveries) from public, anon, authenticated, service_role;

-- Décès maternel : la caisse voit avec la direction avant de solliciter la famille, quelle que soit la facture.
create or replace function public.is_maternal_death(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.patients p join public.deliveries d on d.patient_id = p.id
    where p.id = p_patient_id and p.status = 'DECEASED' and p.organization_id = app.current_organization_id()
      and d.facility_id in (select app.current_facility_ids()) and app.has_permission('billing.view', d.facility_id)
      and app.is_maternal_death_delivery(d))
$$;

create table public.body_release_approvals (
  id              uuid          primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  patient_id      uuid          not null,
  reason          varchar(200)  not null,
  -- Ce qui restait dû sur les factures au moment de l'accord.
  amount_due      integer       not null check (amount_due >= 0),
  -- Et ce qui restait à facturer.
  unbilled        text[]        not null default '{}',
  approved_by     uuid          not null references public.profiles (id),
  approved_at     timestamptz   not null default now(),
  withdrawn_by    uuid          references public.profiles (id),
  withdrawn_at    timestamptz,
  withdraw_reason varchar(200),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint body_release_approvals_facility_same_org foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint body_release_approvals_patient_same_org foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint body_release_approvals_withdraw_coherent check (num_nonnulls(withdrawn_by, withdrawn_at, withdraw_reason) in (0, 3))
);
comment on table public.body_release_approvals is 'Accord du directeur ou du directeur financier (billing.grant_waiver) pour le retrait d''un corps malgré une somme due.';
create unique index body_release_approvals_one_open on public.body_release_approvals (patient_id) where withdrawn_at is null;

create table public.body_releases (
  id                uuid          primary key default gen_random_uuid(),
  organization_id   uuid          not null references public.organizations (id),
  facility_id       uuid          not null,
  patient_id        uuid          not null,
  released_at       timestamptz   not null,
  received_by       varchar(150)  not null,
  relationship      varchar(100)  not null,
  identity_document varchar(100)  not null,
  released_by       uuid          not null references public.profiles (id),
  -- Rempli seulement quand il restait une somme due.
  approval_id       uuid          references public.body_release_approvals (id),
  cancelled_by      uuid          references public.profiles (id),
  cancelled_at      timestamptz,
  cancel_reason     varchar(200),
  created_at        timestamptz   not null default now(),
  created_by        uuid          default auth.uid(),
  updated_at        timestamptz   not null default now(),
  updated_by        uuid,
  constraint body_releases_facility_same_org foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint body_releases_patient_same_org foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint body_releases_cancel_coherent check (num_nonnulls(cancelled_by, cancelled_at, cancel_reason) in (0, 3))
);
comment on table public.body_releases is 'Retrait du corps d''un patient décédé : qui l''a reçu, qui l''a remis.';
create unique index body_releases_one_per_patient on public.body_releases (patient_id) where cancelled_at is null;
create index body_releases_approval_idx on public.body_releases (approval_id) where approval_id is not null;

create trigger a_capitalize before insert or update on public.body_releases for each row execute function app.capitalize_columns('received_by');
create trigger set_created_by before insert on public.body_release_approvals for each row execute function app.set_created_by();
create trigger set_created_by before insert on public.body_releases for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.body_release_approvals for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.body_releases for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.body_release_approvals for each row execute function app.audit_row('billing');
create trigger audit after insert or update or delete on public.body_releases for each row execute function app.audit_row('billing');

alter table public.body_release_approvals enable row level security;
alter table public.body_releases enable row level security;
create policy body_release_approvals_select on public.body_release_approvals for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('billing.view', facility_id));
create policy body_releases_select on public.body_releases for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('billing.view', facility_id));
revoke all on public.body_release_approvals, public.body_releases from anon;
revoke insert, update, delete on public.body_release_approvals, public.body_releases from authenticated;
grant select on public.body_release_approvals, public.body_releases to authenticated;

-- Reste dû sur les factures du patient, dans tous les sites : changer de site ne contourne pas le blocage.
create function app.patient_amount_due(p_patient_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(greatest(app.invoice_balance_due(i.id), 0)), 0)::integer
  from public.invoices i where i.patient_id = p_patient_id and i.status = 'ISSUED'
$$;

-- Actes faits et pas encore facturés. Un examen demandé mais jamais commencé n'est pas dû.
create function app.patient_unbilled(p_patient_id uuid)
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
      where d.patient_id = p_patient_id and d.status in ('DELIVERED', 'CLOSED')
        and d.delivery_mode in ('VAGINAL', 'ASSISTED') and d.place_of_birth = 'FACILITY'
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
      then 'examens de radiologie' end
  ], null)
$$;

-- Patient décédé de l'organisation, verrouillé, et droit de la personne dans le site où elle travaille.
create function app.lock_deceased(p_patient_id uuid, p_facility_id uuid, p_permissions text[], p_denied text)
returns public.patients
language plpgsql
set search_path = ''
as $$
declare
  v_patient public.patients;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not exists (select 1 from unnest(p_permissions) x where app.has_permission(x, p_facility_id)) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  select p.* into v_patient from public.patients p
  where p.id = p_patient_id and p.organization_id = app.current_organization_id() for update;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status <> 'DECEASED' then
    raise exception 'Ce patient n''est pas enregistré comme décédé.' using errcode = '22023';
  end if;
  return v_patient;
end;
$$;

-- -----------------------------------------------------------------------------
-- body_release_status : ce que voit chaque personne sur le dossier d'un patient décédé
-- -----------------------------------------------------------------------------
create function public.body_release_status(p_patient_id uuid, p_facility_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_money    boolean;
  v_release  public.body_releases;
  v_approval public.body_release_approvals;
  v_due      integer;
  v_unbilled text[];
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('patient.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir ce dossier.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.status = 'DECEASED'
                 and p.organization_id = app.current_organization_id()) then
    return null;
  end if;
  v_money := app.has_permission('billing.view', p_facility_id);
  select r.* into v_release from public.body_releases r where r.patient_id = p_patient_id and r.cancelled_at is null;
  select a.* into v_approval from public.body_release_approvals a where a.patient_id = p_patient_id and a.withdrawn_at is null;
  v_due := app.patient_amount_due(p_patient_id);
  v_unbilled := app.patient_unbilled(p_patient_id);
  return jsonb_build_object(
    -- Mère décédée en maternité : on voit d'abord avec la direction (réponse n°36).
    'maternal', exists (
      select 1 from public.deliveries d where d.patient_id = p_patient_id and app.is_maternal_death_delivery(d)),
    'to_settle', v_due > 0 or cardinality(v_unbilled) > 0,
    'amount_due', case when v_money then v_due end,
    'other_site', v_money and exists (select 1 from public.invoices i where i.patient_id = p_patient_id and i.status = 'ISSUED'
      and i.facility_id not in (select app.current_facility_ids()) and app.invoice_balance_due(i.id) > 0),
    'unbilled', case when v_money then to_jsonb(v_unbilled) end,
    'approval', case when v_approval.id is not null then jsonb_build_object(
      'approved_at', v_approval.approved_at,
      'approved_by_name', (select pr.display_name from public.profiles pr where pr.id = v_approval.approved_by),
      'reason', case when v_money then v_approval.reason end) end,
    'release', case when v_release.id is not null then jsonb_build_object(
      'released_at', v_release.released_at, 'received_by', v_release.received_by, 'relationship', v_release.relationship,
      'released_by_name', (select pr.display_name from public.profiles pr where pr.id = v_release.released_by)) end);
end;
$$;
comment on function public.body_release_status is 'Retrait du corps : bloqué, autorisé ou fait (patient.view) ; montants, actes et motif réservés à billing.view.';

-- -----------------------------------------------------------------------------
-- Accord de la direction, et retrait de cet accord
-- -----------------------------------------------------------------------------
create function public.approve_body_release(p_patient_id uuid, p_facility_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient public.patients;
  v_reason  text;
  v_due     integer;
  v_unbilled text[];
  v_id      uuid;
begin
  v_patient := app.lock_deceased(p_patient_id, p_facility_id, array['billing.grant_waiver'],
                                 'Seuls le directeur et le directeur financier autorisent le retrait du corps avant le paiement.');
  v_reason := app.require_reason(p_reason);
  if exists (select 1 from public.body_releases r where r.patient_id = p_patient_id and r.cancelled_at is null) then
    raise exception 'Le retrait du corps est déjà enregistré.' using errcode = '22023';
  end if;
  if exists (select 1 from public.body_release_approvals a where a.patient_id = p_patient_id and a.withdrawn_at is null) then
    raise exception 'Le retrait du corps est déjà autorisé.' using errcode = '22023';
  end if;
  v_due := app.patient_amount_due(p_patient_id);
  v_unbilled := app.patient_unbilled(p_patient_id);
  if v_due = 0 and cardinality(v_unbilled) = 0 then
    raise exception 'Tout est réglé : aucun accord n''est nécessaire.' using errcode = '22023';
  end if;
  insert into public.body_release_approvals (organization_id, facility_id, patient_id, reason, amount_due, unbilled, approved_by)
  values (v_patient.organization_id, p_facility_id, p_patient_id, v_reason, v_due, v_unbilled, auth.uid())
  returning id into v_id;
  perform app.emit_event('body_release.approved', 'patient', p_patient_id, p_facility_id, '{}'::jsonb);
  return v_id;
end;
$$;
comment on function public.approve_body_release is 'La direction autorise le retrait du corps malgré une somme due ; la dette reste (billing.grant_waiver).';

create function public.withdraw_body_release_approval(p_patient_id uuid, p_facility_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
begin
  perform app.lock_deceased(p_patient_id, p_facility_id, array['billing.grant_waiver'],
                            'Seuls le directeur et le directeur financier retirent cet accord.');
  v_reason := app.require_reason(p_reason);
  if exists (select 1 from public.body_releases r where r.patient_id = p_patient_id and r.cancelled_at is null) then
    raise exception 'Le retrait du corps est déjà enregistré.' using errcode = '22023';
  end if;
  update public.body_release_approvals set withdrawn_by = auth.uid(), withdrawn_at = now(), withdraw_reason = v_reason
  where patient_id = p_patient_id and withdrawn_at is null;
  if not found then
    raise exception 'Aucun accord à retirer.' using errcode = '22023';
  end if;
  perform app.emit_event('body_release.approval_withdrawn', 'patient', p_patient_id, p_facility_id, '{}'::jsonb);
end;
$$;
comment on function public.withdraw_body_release_approval is 'Retire l''accord de la direction tant que le corps n''est pas parti (billing.grant_waiver).';

-- -----------------------------------------------------------------------------
-- record_body_release : l'accueil, un infirmier ou une sage-femme remet le corps à la famille
-- -----------------------------------------------------------------------------
create function public.record_body_release(p_patient_id uuid, p_facility_id uuid, p_received_by text, p_relationship text,
                                           p_identity_document text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient  public.patients;
  v_name     text := app.optional_text(p_received_by, 150, 'Personne qui reçoit le corps');
  v_relation text := app.optional_text(p_relationship, 100, 'Lien avec le défunt');
  v_document text := app.optional_text(p_identity_document, 100, 'Pièce d''identité');
  v_approval uuid;
  v_id       uuid;
begin
  v_patient := app.lock_deceased(p_patient_id, p_facility_id, array['patient.update', 'hospitalization.manage_beds'],
                                 'Vous n''avez pas le droit d''enregistrer le retrait du corps.');
  if num_nulls(v_name, v_relation, v_document) > 0 then
    raise exception 'Indiquez qui reçoit le corps, son lien avec le défunt et sa pièce d''identité.' using errcode = '22023';
  end if;
  if exists (select 1 from public.body_releases r where r.patient_id = p_patient_id and r.cancelled_at is null) then
    raise exception 'Le retrait du corps est déjà enregistré.' using errcode = '22023';
  end if;
  if app.patient_amount_due(p_patient_id) > 0 or cardinality(app.patient_unbilled(p_patient_id)) > 0 then
    select a.id into v_approval from public.body_release_approvals a where a.patient_id = p_patient_id and a.withdrawn_at is null;
    if v_approval is null then
      raise exception 'La facture n''est pas réglée : la famille passe à la caisse, ou le directeur ou le directeur financier donne son accord.'
        using errcode = '22023';
    end if;
  end if;
  insert into public.body_releases (organization_id, facility_id, patient_id, released_at, received_by, relationship,
                                    identity_document, released_by, approval_id)
  values (v_patient.organization_id, p_facility_id, p_patient_id, now(), v_name, v_relation, v_document, auth.uid(), v_approval)
  returning id into v_id;
  perform app.emit_event('body_release.recorded', 'patient', p_patient_id, p_facility_id, '{}'::jsonb);
  return v_id;
end;
$$;
comment on function public.record_body_release is 'Enregistre le retrait du corps (patient.update ou hospitalization.manage_beds) ; refusé tant qu''il reste à payer, sauf accord de la direction.';

create function public.cancel_body_release(p_patient_id uuid, p_facility_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
begin
  perform app.lock_deceased(p_patient_id, p_facility_id, array['billing.grant_waiver'],
                            'Seuls le directeur et le directeur financier annulent un retrait enregistré par erreur.');
  v_reason := app.require_reason(p_reason);
  update public.body_releases set cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = v_reason
  where patient_id = p_patient_id and cancelled_at is null;
  if not found then
    raise exception 'Aucun retrait enregistré.' using errcode = '22023';
  end if;
  perform app.emit_event('body_release.cancelled', 'patient', p_patient_id, p_facility_id, '{}'::jsonb);
end;
$$;
comment on function public.cancel_body_release is 'Annule un retrait du corps enregistré par erreur (billing.grant_waiver).';

-- Un décès déclaré par erreur ne se corrige pas tant qu'un retrait du corps est enregistré ; l'accord devenu sans objet tombe.
create function app.guard_body_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.body_releases r where r.patient_id = new.id and r.cancelled_at is null) then
    raise exception 'Le retrait du corps est enregistré : le directeur ou le directeur financier l''annule d''abord.' using errcode = '22023';
  end if;
  update public.body_release_approvals
  set withdrawn_by = coalesce(auth.uid(), approved_by), withdrawn_at = now(), withdraw_reason = 'Décès déclaré par erreur'
  where patient_id = new.id and withdrawn_at is null;
  return new;
end;
$$;
create trigger guard_body_release before update of status on public.patients
  for each row when (old.status = 'DECEASED' and new.status <> 'DECEASED') execute function app.guard_body_release();

revoke all on function app.patient_amount_due(uuid), app.patient_unbilled(uuid), app.lock_deceased(uuid, uuid, text[], text),
  app.guard_body_release() from public, anon, authenticated, service_role;
revoke all on function public.body_release_status(uuid, uuid), public.approve_body_release(uuid, uuid, text),
  public.withdraw_body_release_approval(uuid, uuid, text), public.record_body_release(uuid, uuid, text, text, text),
  public.cancel_body_release(uuid, uuid, text) from public, anon;
grant execute on function public.body_release_status(uuid, uuid), public.approve_body_release(uuid, uuid, text),
  public.withdraw_body_release_approval(uuid, uuid, text), public.record_body_release(uuid, uuid, text, text, text),
  public.cancel_body_release(uuid, uuid, text) to authenticated;
