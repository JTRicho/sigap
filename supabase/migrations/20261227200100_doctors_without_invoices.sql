-- =============================================================================
-- Médecins sans factures ni dispenses, rapport mensuel des dispenses (réponses de la direction, 27/12/2026)
--   * n°6 : un médecin ne voit ni les factures, ni les dispenses. Il voit seulement si c'est réglé ou non
--     (un examen, un séjour), sans montant et sans savoir qu'une dispense existe ;
--   * le directeur, le directeur financier, le comptable et le caissier gardent leurs accès ;
--   * n°7 : rapport des dispenses d'un mois, et leur total sur les tableaux de bord du directeur et du directeur financier.
-- =============================================================================

delete from public.role_permissions rp
using public.roles r, public.permissions p
where r.id = rp.role_id and p.id = rp.permission_id and p.code = 'billing.view'
  and r.code in ('MEDECIN_GENERALISTE', 'URGENTISTE');

-- -----------------------------------------------------------------------------
-- État du paiement montré à un médecin
-- -----------------------------------------------------------------------------
-- Un médecin qui reçoit les factures d'un autre rôle (directeur, par exemple) garde tout.
create or replace function app.hides_money(p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from app.current_user_roles() cur
                 where cur.role_code in ('MEDECIN_GENERALISTE', 'URGENTISTE', 'CHIRURGIEN', 'ANESTHESISTE', 'GYNECOLOGUE',
                                         'RADIOLOGUE', 'MEDECIN_CHEF')
                   and (cur.facility_id is null or cur.facility_id = p_facility_id))
     and not app.has_permission('billing.view', p_facility_id)
$$;

-- null = « il reste quelque chose à payer, la somme n'est pas montrée ». 0 reste 0.
create or replace function app.visible_amount_due(p_amount integer, p_facility_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select case when p_amount > 0 and app.hides_money(p_facility_id) then null else p_amount end
$$;

-- Une dispense se lit « réglé » ou « à payer ».
create or replace function app.visible_payment_status(p_status text, p_facility_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_status in ('WAIVED', 'WAIVER_PENDING') and app.hides_money(p_facility_id)
              then case p_status when 'WAIVED' then 'PAID' else 'DUE' end
              else p_status end
$$;
revoke all on function app.hides_money(uuid), app.visible_payment_status(text, uuid) from public, anon, authenticated, service_role;

-- Les lectures de l'état du paiement (redéfinies, sinon identiques).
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
    'status', case when v_unbilled + v_cares > 0 then 'TO_BILL' when v_pending and not app.hides_money(v_row.facility_id) then 'WAIVER_PENDING' when v_due > 0 then 'DUE'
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
    'status', case when v_to_bill then 'TO_BILL' when v_pending and not app.hides_money(v_row.facility_id) then 'WAIVER_PENDING' when v_due > 0 then 'DUE'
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

create or replace function public.delivery_billing(p_delivery_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row     public.deliveries;
  v_invoice public.invoices;
  v_waived  integer;
  v_pending boolean;
begin
  select d.* into v_row from public.deliveries d
  where d.id = p_delivery_id and d.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.view', v_row.facility_id) then
    raise exception 'Cet accouchement est introuvable.' using errcode = 'P0002';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.delivery_id = p_delivery_id and i.status <> 'CANCELLED';
  if found then
    select coalesce(sum(w.amount) filter (where w.status = 'GRANTED'), 0)::int,
           bool_or(w.status = 'REQUESTED')
      into v_waived, v_pending
    from public.invoice_waivers w where w.invoice_id = v_invoice.id;
    return jsonb_build_object(
      'status', app.visible_payment_status(case when v_invoice.status = 'PAID' and v_waived > 0 then 'WAIVED'
                     when v_invoice.status = 'PAID' then 'PAID'
                     when coalesce(v_pending, false) then 'WAIVER_PENDING'
                     else 'DUE' end, v_row.facility_id),
      'invoice_number', case when not app.hides_money(v_row.facility_id) then v_invoice.invoice_number end,
      'waived_in_full', not app.hides_money(v_row.facility_id) and v_waived > 0 and v_waived >= v_invoice.patient_amount);
  end if;
  if v_row.status not in ('DELIVERED', 'CLOSED') or v_row.delivery_mode = 'CESAREAN'
     or v_row.place_of_birth <> 'FACILITY' then
    return jsonb_build_object('status', 'NOT_BILLABLE', 'invoice_number', null);
  end if;
  return jsonb_build_object('status', 'NOT_BILLED', 'invoice_number', null);
end;
$$;

create or replace function public.lab_order_billing(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row     public.lab_orders;
  v_invoice public.invoices;
  v_waived  integer;
  v_pending boolean;
begin
  select o.* into v_row from public.lab_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('lab.view', v_row.facility_id) then
    raise exception 'Cette demande d''examens est introuvable.' using errcode = 'P0002';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.lab_order_id = p_order_id and i.status <> 'CANCELLED';
  if not found then
    return jsonb_build_object('status', 'NOT_BILLED', 'invoice_number', null);
  end if;
  select coalesce(sum(w.amount) filter (where w.status = 'GRANTED'), 0)::int, bool_or(w.status = 'REQUESTED')
    into v_waived, v_pending
  from public.invoice_waivers w where w.invoice_id = v_invoice.id;
  return jsonb_build_object(
    'status', app.visible_payment_status(case when v_invoice.status = 'PAID' and v_waived > 0 then 'WAIVED'
                   when v_invoice.status = 'PAID' then 'PAID'
                   when coalesce(v_pending, false) then 'WAIVER_PENDING'
                   else 'DUE' end, v_row.facility_id),
    'invoice_number', case when not app.hides_money(v_row.facility_id) then v_invoice.invoice_number end,
    'waived_in_full', not app.hides_money(v_row.facility_id) and v_waived > 0 and v_waived >= v_invoice.patient_amount);
end;
$$;

create or replace function public.imaging_order_billing(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.imaging_orders;
begin
  select o.* into v_row from public.imaging_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('imaging.view', v_row.facility_id) then
    raise exception 'Cette demande d''imagerie est introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'status', app.visible_payment_status(app.imaging_payment(p_order_id), v_row.facility_id),
    'invoice_number', (select i.invoice_number from public.invoices i
                       where i.imaging_order_id = p_order_id and i.status <> 'CANCELLED' and not app.hides_money(v_row.facility_id)));
end;
$$;

create or replace function public.surgery_billing(p_surgery_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row     public.surgeries;
  v_invoice public.invoices;
begin
  select s.* into v_row from public.surgeries s
  where s.id = p_surgery_id and s.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('surgery.view', v_row.facility_id) then
    raise exception 'Cette intervention est introuvable.' using errcode = 'P0002';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.surgery_id = p_surgery_id and i.status <> 'CANCELLED';
  if not found then
    return jsonb_build_object('status', 'NOT_BILLED', 'invoice_number', null);
  end if;
  return jsonb_build_object(
    'status', case when v_invoice.status = 'PAID' then 'PAID' else 'DUE' end,
    'invoice_number', case when not app.hides_money(v_row.facility_id) then v_invoice.invoice_number end);
end;
$$;

create or replace function public.lab_worklist(p_facility_id uuid, p_since date default null)
returns table (
  lab_order_id    uuid,
  order_number    varchar,
  priority        varchar,
  status          varchar,
  requested_at    timestamptz,
  completed_at    timestamptz,
  patient_id      uuid,
  patient_number  varchar,
  patient_name    text,
  patient_gender  varchar,
  patient_birth_date date,
  prescriber_name text,
  payment         text,
  can_collect     boolean,
  pending_count   integer,
  collected_count integer,
  entered_count   integer,
  validated_count integer,
  not_done_count  integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since date;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('lab.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au laboratoire de cet établissement.' using errcode = '42501';
  end if;
  v_since := coalesce(p_since, app.org_today(app.current_organization_id()));
  return query
  with pay as (
    select o.id,
           (select case when i.status = 'PAID' and exists (select 1 from public.invoice_waivers w
                                                          where w.invoice_id = i.id and w.status = 'GRANTED') then 'WAIVED'
                        when i.status = 'PAID' then 'PAID'
                        when exists (select 1 from public.invoice_waivers w
                                     where w.invoice_id = i.id and w.status = 'REQUESTED') then 'WAIVER_PENDING'
                        else 'DUE' end
            from public.invoices i where i.lab_order_id = o.id and i.status <> 'CANCELLED') as payment
    from public.lab_orders o
    where o.facility_id = p_facility_id
      and (o.status in ('REQUESTED', 'IN_PROGRESS', 'PARTIAL')
           or (o.status = 'COMPLETED' and app.org_date(o.organization_id, o.completed_at) >= v_since))
  )
  select o.id, o.order_number, o.priority, o.status, o.requested_at, o.completed_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, pa.gender, pa.birth_date,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         app.visible_payment_status(coalesce(pay.payment, 'NOT_BILLED'), p_facility_id),
         o.status <> 'COMPLETED' and (o.priority = 'URGENT' or coalesce(pay.payment in ('PAID', 'WAIVED'), false)),
         (count(*) filter (where i.status = 'PENDING'))::int,
         (count(*) filter (where i.status = 'COLLECTED'))::int,
         (count(*) filter (where i.status = 'ENTERED'))::int,
         (count(*) filter (where i.status = 'VALIDATED'))::int,
         (count(*) filter (where i.status = 'NOT_DONE'))::int
  from pay
  join public.lab_orders o on o.id = pay.id
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  join public.lab_order_items i on i.lab_order_id = o.id
  group by o.id, pa.id, pr.id, pay.payment
  order by o.priority = 'URGENT' desc, o.requested_at, o.order_number;
end;
$$;

create or replace function public.imaging_worklist(p_facility_id uuid, p_since date default null)
returns table (
  imaging_order_id   uuid,
  order_number       varchar,
  priority           varchar,
  status             varchar,
  requested_at       timestamptz,
  scheduled_at       timestamptz,
  completed_at       timestamptz,
  patient_id         uuid,
  patient_number     varchar,
  patient_name       text,
  patient_gender     varchar,
  patient_birth_date date,
  prescriber_name    text,
  payment            text,
  can_perform        boolean,
  items              jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since date := coalesce(p_since, app.org_today(app.current_organization_id()));
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('imaging.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès à la radiologie de cet établissement.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.priority, o.status, o.requested_at, o.scheduled_at, o.completed_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, pa.gender::varchar, pa.birth_date,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         app.visible_payment_status(pay.payment, p_facility_id),
         exists (select 1 from public.imaging_order_items i where i.imaging_order_id = o.id and i.status = 'PENDING')
           and (o.priority = 'URGENT' or pay.payment in ('PAID', 'WAIVED')),
         (select jsonb_agg(jsonb_build_object('id', i.id, 'name', e.name, 'modality', e.modality, 'side', i.side,
                                              'status', i.status) order by e.display_order, e.name)
          from public.imaging_order_items i join public.imaging_exams e on e.id = i.imaging_exam_id
          where i.imaging_order_id = o.id)
  from public.imaging_orders o
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  cross join lateral (select app.imaging_payment(o.id) as payment) pay
  where o.facility_id = p_facility_id
    and (o.status in ('REQUESTED', 'IN_PROGRESS', 'PARTIAL')
         or (o.status = 'COMPLETED' and app.org_date(o.organization_id, o.completed_at) >= v_since))
  order by o.priority = 'URGENT' desc, coalesce(o.scheduled_at, o.requested_at), o.order_number;
end;
$$;

-- -----------------------------------------------------------------------------
-- Rapport mensuel des dispenses accordées (billing.grant_waiver)
-- -----------------------------------------------------------------------------
-- Le mois est celui de la décision. Une dispense dont la facture a été annulée depuis ne compte plus : elle est dite à part.
create or replace function public.waiver_report(p_facility_id uuid, p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_first date := date_trunc('month', coalesce(p_month, app.org_today(v_org)))::date;
  v_from  timestamptz := app.org_day_start(v_org, v_first);
  v_to    timestamptz := app.org_day_start(v_org, (v_first + interval '1 month')::date);
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.grant_waiver', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire le rapport des dispenses.' using errcode = '42501';
  end if;
  return (
    with decided as (
      select w.*, i.invoice_number, i.patient_amount, i.patient_id
      from public.invoice_waivers w join public.invoices i on i.id = w.invoice_id
      where w.facility_id = p_facility_id and w.organization_id = v_org and w.decided_at >= v_from and w.decided_at < v_to
    ), granted as (
      select * from decided where status = 'GRANTED'
    )
    select jsonb_build_object(
      'month', v_first,
      'granted_count', (select count(*) from granted),
      'granted_amount', (select coalesce(sum(g.amount), 0) from granted g),
      'refused_count', (select count(*) from decided d where d.status = 'REFUSED'),
      'cancelled_count', (select count(*) from decided d where d.status = 'CANCELLED' and d.amount is not null),
      'cancelled_amount', (select coalesce(sum(d.amount), 0) from decided d where d.status = 'CANCELLED'),
      'previous_amount', (select coalesce(sum(w.amount), 0) from public.invoice_waivers w
                          where w.facility_id = p_facility_id and w.organization_id = v_org and w.status = 'GRANTED'
                            and w.decided_at >= app.org_day_start(v_org, (v_first - interval '1 month')::date) and w.decided_at < v_from),
      'by_reason', (select coalesce(jsonb_agg(jsonb_build_object('reason_type', x.reason_type, 'count', x.n, 'amount', x.total) order by x.total desc, x.reason_type), '[]'::jsonb)
                    from (select g.reason_type, count(*) as n, sum(g.amount) as total from granted g group by 1) x),
      'by_decider', (select coalesce(jsonb_agg(jsonb_build_object('name', app.person_name(x.decided_by), 'count', x.n, 'amount', x.total) order by x.total desc, x.decided_by), '[]'::jsonb)
                     from (select g.decided_by, count(*) as n, sum(g.amount) as total from granted g group by 1) x),
      'lines', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', g.id, 'decided_at', g.decided_at, 'invoice_number', g.invoice_number,
                  'patient_name', p.last_name || ' ' || p.first_name, 'patient_number', p.patient_number,
                  'reason_type', g.reason_type, 'patient_amount', g.patient_amount, 'amount', g.amount,
                  'requested_by_name', app.person_name(g.requested_by), 'decided_by_name', app.person_name(g.decided_by),
                  'decision_note', g.decision_note) order by g.decided_at, g.id), '[]'::jsonb)
                from granted g join public.patients p on p.id = g.patient_id)));
end;
$$;
comment on function public.waiver_report is 'Dispenses accordées pendant un mois : totaux, par motif, par responsable, et le détail (billing.grant_waiver).';
revoke all on function public.waiver_report(uuid, date) from public, anon;
grant execute on function public.waiver_report(uuid, date) to authenticated;

-- -----------------------------------------------------------------------------
-- Tableaux de bord du directeur et du directeur financier : total dispensé ce mois
-- -----------------------------------------------------------------------------
create or replace function app.dash_waivers_month(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_figure('waived_amount_month', coalesce(sum(v.amount) filter (where v.decided_at >= w.month_start), 0),
                         coalesce(sum(v.amount) filter (where v.decided_at < w.prev_month_end), 0),
                         count(v.id) filter (where v.decided_at >= w.month_start))
  from app.dash_periods(app.current_organization_id()) w
  left join public.invoice_waivers v on v.facility_id = p_facility_id and v.status = 'GRANTED' and v.decided_at >= w.prev_month_start
$$;
revoke all on function app.dash_waivers_month(uuid) from public, anon, authenticated, service_role;

create or replace function app.dashboard_directeur(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  w       record;
  v_first date;
begin
  select * into w from app.dash_periods(v_org);
  v_first := (date_trunc('month', w.today) - interval '11 months')::date;
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      app.dash_purchases_to_decide(p_facility_id), app.dash_payments_to_sign(p_facility_id),
      app.dash_waivers_to_decide(p_facility_id), app.dash_staff_to_decide(p_facility_id)),
    'figures', jsonb_build_array(
      (select app.dash_figure('billed_month', coalesce(sum(i.total_amount) filter (where i.issued_at >= w.month_start), 0),
                              coalesce(sum(i.total_amount) filter (where i.issued_at < w.prev_month_end), 0))
       from public.invoices i
       where i.facility_id = p_facility_id and i.status <> 'CANCELLED' and i.invoice_date >= (date_trunc('month', w.today) - interval '1 month')::date),
      app.dash_collected_month(p_facility_id),
      app.dash_waivers_month(p_facility_id),
      (select app.dash_figure('encounters_month', count(*) filter (where e.arrived_at >= w.month_start), count(*) filter (where e.arrived_at < w.prev_month_end))
       from public.encounters e
       where e.facility_id = p_facility_id and e.status <> 'CANCELLED' and e.arrived_at >= w.prev_month_start),
      app.dash_bed_occupancy(p_facility_id)) || app.dash_treasury(p_facility_id),
    'chart', (
      select jsonb_build_object('key', 'billed_collected_by_month', 'points',
                                jsonb_agg(jsonb_build_object('label', m.month, 'values', jsonb_build_array(coalesce(b.billed, 0), coalesce(c.collected, 0))) order by m.month))
      from (select (v_first + make_interval(months => n))::date as month from generate_series(0, 11) n) m
      left join (select date_trunc('month', i.invoice_date)::date as month, sum(i.total_amount) as billed
                 from public.invoices i where i.facility_id = p_facility_id and i.status <> 'CANCELLED' and i.invoice_date >= v_first group by 1) b on b.month = m.month
      left join (select date_trunc('month', d.day)::date as month, sum(d.patients + d.insurers) as collected
                 from app.dash_collected(p_facility_id, v_first) d group by 1) c on c.month = m.month));
end;
$$;

create or replace function app.dashboard_directeur_financier(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  w record;
begin
  select * into w from app.dash_periods(app.current_organization_id());
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      (select app.dash_task('sessions_to_validate', count(*), count(*) filter (where s.cash_difference <> 0)) from public.cash_sessions s
       where s.facility_id = p_facility_id and s.status = 'CLOSED' and s.cashier_id <> auth.uid() and s.closed_by is distinct from auth.uid()),
      app.dash_parts('entries_to_decide', jsonb_build_array(
        (select app.dash_task('ENTRIES', count(*)) from public.accounting_entries e
         where e.facility_id = p_facility_id and e.status = 'TO_VALIDATE' and e.recorded_by is distinct from auth.uid()),
        (select app.dash_task('SETTLEMENTS', count(*)) from public.insurer_settlements s
         where s.facility_id = p_facility_id and s.status = 'TO_CONFIRM' and s.recorded_by <> auth.uid()),
        (select app.dash_task('TRANSFERS', count(*)) from public.funds_transfers t
         where t.facility_id = p_facility_id and t.status = 'TO_CONFIRM' and t.recorded_by <> auth.uid()))),
      app.dash_purchases_to_decide(p_facility_id), app.dash_payments_to_sign(p_facility_id),
      app.dash_staff_to_decide(p_facility_id), app.dash_waivers_to_decide(p_facility_id),
      -- Définie avec les remboursements et les avances (migrations suivantes).
      app.dash_refunds_to_order(p_facility_id)),
    'figures', jsonb_build_array(
      app.dash_collected_month(p_facility_id),
      app.dash_waivers_month(p_facility_id),
      (select app.dash_figure('patients_due', coalesce(sum(b.balance_due), 0), null, count(*))
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
       where i.facility_id = p_facility_id and i.status = 'ISSUED' and b.balance_due > 0),
      app.dash_insurers_due(p_facility_id),
      (select app.dash_figure('suppliers_due', coalesce(sum(b.approved_amount), 0), null, sum(b.overdue_amount)::bigint) from public.supplier_balances(p_facility_id) b))
      || (select jsonb_build_array(
            -- Manquants et excédents ne se compensent pas.
            app.dash_figure('cash_shortage_month', coalesce(-sum(s.cash_difference) filter (where s.cash_difference < 0), 0), null, count(*) filter (where s.cash_difference < 0)),
            app.dash_figure('cash_surplus_month', coalesce(sum(s.cash_difference) filter (where s.cash_difference > 0), 0), null, count(*) filter (where s.cash_difference > 0)))
          from public.cash_sessions s where s.facility_id = p_facility_id and s.closed_at >= w.month_start),
    'chart', (
      select jsonb_build_object('key', 'collected_by_day', 'points',
                                jsonb_agg(jsonb_build_object('label', d.day, 'values', jsonb_build_array(coalesce(c.patients, 0), coalesce(c.insurers, 0))) order by d.day))
      from (select w.today - n as day from generate_series(0, 29) n) d
      left join app.dash_collected(p_facility_id, w.today - 29) c on c.day = d.day));
end;
$$;
