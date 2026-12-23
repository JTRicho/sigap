-- =============================================================================
-- SIGAP — Urgences : écrans de la caisse et des réglages du tri
-- =============================================================================

-- Le soin de ce type est-il gratuit sur cette facture ? Dans le doute (acte changé depuis) : non.
create or replace function app.invoiced_care_is_free(p_invoice_id uuid, p_care_type varchar)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select bool_and(it.unit_price = 0) from public.invoice_items it
                   join public.invoices i on i.id = it.invoice_id
                   join public.care_rates r on r.organization_id = i.organization_id and r.care_type = p_care_type and r.service_catalog_id = it.service_id
                   where it.invoice_id = p_invoice_id), false);
$$;
revoke all on function app.invoiced_care_is_free(uuid, varchar) from public, anon, authenticated, service_role;

-- emergencies_to_check : soins facturés, puis signalés en erreur. Même forme que stays_to_check : session_status dit si l'annulation est encore possible.
-- mismatched_cares ne compte que les soins qu'aucun autre soin du même type ne remplace. redo_pending : le soin est à refaire,
-- la facture sera peut-être juste dans un moment. Un soin gratuit ne fait rien vérifier.
create or replace function public.emergencies_to_check(p_facility_id uuid)
returns table (
  visit_id         uuid,
  visit_number     varchar,
  patient_id       uuid,
  patient_number   varchar,
  patient_name     text,
  mismatched_cares integer,
  invoices         jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir les factures de cet établissement.' using errcode = '42501';
  end if;
  return query
  with candidates as materialized (
    select distinct x.visit_id as id from public.invoice_emergency_items x
    join public.emergency_cares c on c.id = x.emergency_care_id and c.status = 'ENTERED_IN_ERROR'
    where x.facility_id = p_facility_id and x.invoice_id is not null and not x.released
      and not app.invoiced_care_is_free(x.invoice_id, x.care_type)
  ), checked as materialized (
    select c.id, (public.emergency_billing(c.id) ->> 'mismatched_cares')::integer as cares from candidates c
  )
  select v.id, v.visit_number, p.id, p.patient_number, (p.last_name || ' ' || p.first_name)::text, k.cares,
         (select jsonb_agg(jsonb_build_object('invoice_id', i.id, 'invoice_number', i.invoice_number,
                                              'nights', '[]'::jsonb, 'error_cares', e.cares, 'redo_pending', e.redo,
                                              'session_status', coalesce(z.status, 'NONE'), 'session_id', z.id,
                                              'cashier_name', z.cashier_name, 'paid_at', z.paid_at)
                           order by i.invoice_number)
          from public.invoices i
          join lateral (
            select count(*)::int as cares,
                   coalesce(bool_or(exists (select 1 from public.emergency_cares n where n.replaces_id = c.id and n.status = 'ORDERED')), false)
                     and v.departed_at is null as redo
            from public.invoice_emergency_items x
            join public.emergency_cares c on c.id = x.emergency_care_id and c.status = 'ENTERED_IN_ERROR'
            where x.invoice_id = i.id and not x.released and not app.invoiced_care_is_free(i.id, x.care_type)) e on e.cares > 0
          -- Une session clôturée suffit à empêcher l'annulation : elle passe en premier.
          left join lateral (
            select s.id, case when s.status = 'OPEN' then 'OPEN' else 'CLOSED' end as status, pr.display_name as cashier_name, pay.paid_at
            from public.payment_allocations al
            join public.payments pay on pay.id = al.payment_id and pay.status = 'COMPLETED'
            join public.cash_sessions s on s.id = pay.cash_session_id
            left join public.profiles pr on pr.id = s.cashier_id
            where al.invoice_id = i.id
            order by (s.status <> 'OPEN') desc, pay.paid_at desc limit 1) z on true
          where i.emergency_visit_id = v.id and i.status <> 'CANCELLED')
  from checked k
  join public.emergency_visits v on v.id = k.id
  join public.patients p on p.id = v.patient_id
  where k.cares > 0 and (v.departed_at is null or v.departed_at > now() - interval '1 year')
  order by v.arrived_at desc;
end;
$$;
comment on function public.emergencies_to_check is 'Passages aux urgences dont un soin facturé a été signalé en erreur (billing.view).';
revoke all on function public.emergencies_to_check(uuid) from public, anon, service_role;
grant execute on function public.emergencies_to_check(uuid) to authenticated;

-- emergencies_to_bill : deceased avertit la caisse avant de solliciter la famille ; aucune autre suite ne lui est montrée.
drop function public.emergencies_to_bill(uuid);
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
  as_of          timestamptz,
  deceased       boolean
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
         (p.last_name || ' ' || p.first_name)::text, l.lines, l.remaining, now(),
         coalesce(p.status = 'DECEASED' or v.outcome = 'DECEASED', false)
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
revoke all on function public.emergencies_to_bill(uuid) from public, anon;
grant execute on function public.emergencies_to_bill(uuid) to authenticated, service_role;

-- Réglages du tri : p_expected_updated_at refuse d'écraser le changement d'un collègue (40001).
drop function public.set_emergency_triage_level(integer, text, integer, text);
create or replace function public.set_emergency_triage_level(
  p_level integer, p_name text, p_max_wait_minutes integer, p_description text default null,
  p_expected_updated_at timestamptz default null)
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
  if p_expected_updated_at is not null and exists (
    select 1 from public.emergency_triage_levels where organization_id = app.current_organization_id() and level = p_level and updated_at <> p_expected_updated_at) then
    raise exception 'Ce niveau a été modifié entre-temps.' using errcode = '40001';
  end if;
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
revoke all on function public.set_emergency_triage_level(integer, text, integer, text, timestamptz) from public, anon;
grant execute on function public.set_emergency_triage_level(integer, text, integer, text, timestamptz) to authenticated, service_role;

drop function public.set_emergency_triage_sign(uuid, text, integer, text, boolean);
create or replace function public.set_emergency_triage_sign(
  p_id uuid, p_name text, p_level integer, p_category text, p_is_active boolean default true,
  p_expected_updated_at timestamptz default null)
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
    perform 1 from public.emergency_triage_signs where id = p_id and organization_id = app.current_organization_id() for update;
    if p_expected_updated_at is not null and exists (
      select 1 from public.emergency_triage_signs where id = p_id and organization_id = app.current_organization_id() and updated_at <> p_expected_updated_at) then
      raise exception 'Ce signe a été modifié entre-temps.' using errcode = '40001';
    end if;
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
revoke all on function public.set_emergency_triage_sign(uuid, text, integer, text, boolean, timestamptz) from public, anon;
grant execute on function public.set_emergency_triage_sign(uuid, text, integer, text, boolean, timestamptz) to authenticated, service_role;
