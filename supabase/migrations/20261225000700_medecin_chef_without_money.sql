-- =============================================================================
-- Médecin-chef sans accès à l'argent (décision de la direction, 25/12/2026)
--   * il peut être un employé : il ne voit ni facture, ni prix à gérer, ni assureur à gérer ;
--   * il ne décide plus des dispenses de paiement : le directeur et le directeur financier restent seuls ;
--   * il est aussi médecin, et deux rôles de médecin ouvrent les factures : pour lui, ils ne les ouvrent plus.
--     Les autres médecins ne changent pas. Un droit reçu d'un autre rôle (directeur, par exemple) reste entier ;
--   * sur un séjour ou un passage aux urgences, il voit si c'est réglé, jamais la somme qui reste due.
-- =============================================================================

delete from public.role_permissions rp
using public.roles r, public.permissions p
where r.id = rp.role_id and p.id = rp.permission_id and r.code = 'MEDECIN_CHEF'
  and p.code in ('billing.view', 'billing.grant_waiver', 'billing.manage_prices', 'insurance.manage');

update public.roles set description = 'Responsabilités du médecin-chef (s''ajoute au rôle de médecin) : suivi de l''activité, sans accès aux montants'
where code = 'MEDECIN_CHEF';

alter table public.role_permissions
  add column withheld_by_role_id uuid references public.roles (id) on delete restrict;
comment on column public.role_permissions.withheld_by_role_id is
  'Ce droit ne compte pas pour une personne qui a aussi ce rôle (factures : un médecin qui est médecin-chef ne les voit pas).';
create index role_permissions_withheld_by_role_id_idx on public.role_permissions (withheld_by_role_id) where withheld_by_role_id is not null;

update public.role_permissions rp set withheld_by_role_id = chef.id
from public.roles r, public.permissions p, public.roles chef
where r.id = rp.role_id and p.id = rp.permission_id and chef.code = 'MEDECIN_CHEF'
  and r.code in ('MEDECIN_GENERALISTE', 'URGENTISTE') and p.code = 'billing.view';

-- -----------------------------------------------------------------------------
-- Les quatre fonctions qui lisent les droits suivent la même règle.
-- -----------------------------------------------------------------------------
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
      and (rp.withheld_by_role_id is null
           or not exists (select 1 from app.current_user_roles() held where held.role_id = rp.withheld_by_role_id))
  )
$$;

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
      and (rp.withheld_by_role_id is null
           or not exists (select 1 from app.current_user_roles() held where held.role_id = rp.withheld_by_role_id))
  )
$$;

create or replace function public.my_permissions(p_facility_id uuid default null)
returns setof text
language sql
stable
set search_path = ''
as $$
  select distinct pm.code::text
  from app.current_user_roles() cur
  join public.role_permissions rp on rp.role_id = cur.role_id
  join public.permissions pm on pm.id = rp.permission_id
  where (p_facility_id is null or cur.facility_id is null or cur.facility_id = p_facility_id)
    and (rp.withheld_by_role_id is null
         or not exists (select 1 from app.current_user_roles() held where held.role_id = rp.withheld_by_role_id))
  order by 1
$$;

create or replace function app.user_has_permission(p_user_id uuid, p_permission text, p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'ACTIVE'
    join public.facilities f on f.id = p_facility_id and f.organization_id = pr.organization_id
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions pm on pm.id = rp.permission_id
    where ur.user_id = p_user_id and pm.code = p_permission and ur.status = 'ACTIVE'
      and (ur.facility_id is null or ur.facility_id = p_facility_id)
      and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now())
      and (rp.withheld_by_role_id is null
           or not exists (select 1 from public.user_roles held
                          join public.roles hr on hr.id = held.role_id and hr.is_active
                          where held.user_id = p_user_id and held.role_id = rp.withheld_by_role_id and held.status = 'ACTIVE'
                            and held.valid_from <= now() and (held.valid_to is null or held.valid_to > now()))))
$$;

-- -----------------------------------------------------------------------------
-- État du paiement d'un séjour ou d'un passage aux urgences : la somme due est cachée au médecin-chef
-- -----------------------------------------------------------------------------
-- null = « il reste quelque chose à payer, la somme n'est pas montrée ». 0 reste 0.
create or replace function app.visible_amount_due(p_amount integer, p_facility_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select case when p_amount > 0 and exists (select 1 from app.current_user_roles() cur where cur.role_code = 'MEDECIN_CHEF')
                   and not app.has_permission('billing.view', p_facility_id) then null
              else p_amount end
$$;
revoke all on function app.visible_amount_due(integer, uuid) from public, anon, authenticated, service_role;

create or replace function public.admission_billing(p_admission_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row      public.admissions;
  v_unbilled integer := 0;
  v_cares    integer := 0;
  v_due      integer;
  v_pending  boolean;
begin
  select a.* into v_row from public.admissions a
  where a.id = p_admission_id and a.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('hospitalization.view_record', v_row.facility_id)
             or app.has_permission('billing.view', v_row.facility_id)) then
    raise exception 'Cette hospitalisation est introuvable.' using errcode = 'P0002';
  end if;
  -- Des nuits ou des soins gratuits ne sont pas à facturer.
  if app.stay_lines_payable(app.stay_lines(v_row.organization_id, app.stay_items(v_row.id)), v_row.patient_id, app.org_today(v_row.organization_id)) then
    select count(*)::int into v_unbilled from app.unbilled_nights(v_row.id);
    select count(*)::int into v_cares from app.unbilled_cares(v_row.id);
  end if;
  select coalesce(sum(app.invoice_balance_due(i.id)), 0)::int,
         coalesce(bool_or(exists (select 1 from public.invoice_waivers w
                                  where w.invoice_id = i.id and w.status = 'REQUESTED')), false)
    into v_due, v_pending
  from public.invoices i where i.admission_id = v_row.id and i.status = 'ISSUED';
  return jsonb_build_object(
    'status', case when v_unbilled + v_cares > 0 then 'TO_BILL' when v_pending then 'WAIVER_PENDING' when v_due > 0 then 'DUE'
                   when exists (select 1 from public.invoices i where i.admission_id = v_row.id and i.status = 'PAID')
                     then 'SETTLED'
                   else 'NOTHING_DUE' end,
    'total_nights', (select count(*) from app.admission_nights(v_row.id)),
    'unbilled_nights', v_unbilled,
    'unbilled_cares', v_cares,
    'amount_due', app.visible_amount_due(v_due, v_row.facility_id),
    'mismatched_nights', app.mismatched_nights(v_row.id),
    'mismatched_cares', app.mismatched_cares(v_row.id));
end;
$$;

create or replace function public.emergency_billing(p_visit_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row     public.emergency_visits;
  v_items   jsonb;
  v_to_bill boolean;
  v_due     integer;
  v_pending boolean;
begin
  select v.* into v_row from public.emergency_visits v where v.id = p_visit_id and v.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('emergency.view_record', v_row.facility_id) or app.has_permission('billing.view', v_row.facility_id)) then
    raise exception 'Ce passage aux urgences est introuvable.' using errcode = 'P0002';
  end if;
  v_items := app.emergency_items(v_row.id);
  v_to_bill := app.stay_lines_payable(app.emergency_lines(v_row.organization_id, v_items), v_row.patient_id, app.org_today(v_row.organization_id));
  select coalesce(sum(app.invoice_balance_due(i.id)), 0)::int,
         coalesce(bool_or(exists (select 1 from public.invoice_waivers w where w.invoice_id = i.id and w.status = 'REQUESTED')), false)
    into v_due, v_pending
  from public.invoices i where i.emergency_visit_id = v_row.id and i.status = 'ISSUED';
  return jsonb_build_object(
    'status', case when v_to_bill then 'TO_BILL' when v_pending then 'WAIVER_PENDING' when v_due > 0 then 'DUE'
                   when exists (select 1 from public.invoices i where i.emergency_visit_id = v_row.id and i.status = 'PAID') then 'SETTLED'
                   else 'NOTHING_DUE' end,
    'unbilled_consultation', v_to_bill and (v_items ->> 'consultation')::boolean,
    'unbilled_cares', case when v_to_bill then (select count(*) from app.unbilled_emergency_cares(v_row.id)) else 0 end,
    'amount_due', app.visible_amount_due(v_due, v_row.facility_id),
    'mismatched_cares', (
      select coalesce(sum(greatest(e.n - (
               select count(*) from public.emergency_cares c
               where c.visit_id = v_row.id and c.status = 'DONE' and c.care_type = e.care_type
                 and not exists (select 1 from public.invoice_emergency_items y where y.emergency_care_id = c.id and not y.released)), 0)), 0)::int
      from (select x.care_type, count(*) as n from public.invoice_emergency_items x
            join public.emergency_cares c on c.id = x.emergency_care_id and c.status = 'ENTERED_IN_ERROR'
            where x.visit_id = v_row.id and not x.released group by x.care_type) e));
end;
$$;

-- -----------------------------------------------------------------------------
-- Journal des événements : ceux des factures et de l'inventaire de la pharmacie portent des sommes
-- (montant d'une dispense, valeur du stock). Ils suivent les droits de la facture et de la pharmacie.
-- -----------------------------------------------------------------------------
create policy domain_events_money on public.domain_events as restrictive for select to authenticated
using (
  (entity_type <> 'invoice' or app.has_scoped_permission('billing.view', facility_id))
  and (entity_type <> 'pharmacy_inventory' or app.has_scoped_permission('pharmacy.view', facility_id))
);
