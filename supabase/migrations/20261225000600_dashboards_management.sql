-- =============================================================================
-- Tableaux de bord par profil (3e tranche) : directeur, médecin-chef, directeur financier, comptable, achats,
-- ressources humaines, administrateur système, auditeur (prêt, son rôle n'est pas encore actif).
-- Même forme et mêmes règles que les deux premières tranches (20261225000400_dashboards.sql).
--
-- Argent : facturé, encaissé et soldes sont trois choses différentes, jamais additionnées. Les soldes de trésorerie sont
-- ceux de la comptabilité (écritures validées), pas ceux du relevé de la banque.
-- Le médecin-chef ne reçoit aucun montant : décision de la direction, il peut être un employé.
-- L'administrateur ne reçoit aucun chiffre médical ni financier.
-- Un compteur compte ce que la personne peut décider elle-même, avec les règles de la fonction qui enregistre la décision.
-- =============================================================================

create index payments_facility_paid_idx on public.payments (facility_id, paid_at);
create index invoices_facility_unpaid_idx on public.invoices (facility_id) where status = 'ISSUED';
create index invoices_facility_insurer_idx on public.invoices (facility_id) where insurer_amount > 0;
create index invoices_facility_cancelled_idx on public.invoices (facility_id, cancelled_at) where cancelled_at is not null;
create index invoice_waivers_facility_granted_idx on public.invoice_waivers (facility_id, decided_at) where status = 'GRANTED';
create index cash_sessions_facility_closed_idx on public.cash_sessions (facility_id, closed_at) where closed_at is not null;
create index admissions_facility_admitted_idx on public.admissions (facility_id, admitted_at) where admitted_at is not null;
create index admissions_facility_discharged_idx on public.admissions (facility_id, discharged_at) where discharged_at is not null;
create index consultations_facility_signed_idx on public.consultations (facility_id, signed_at) where signed_at is not null;
create index consultations_facility_draft_idx on public.consultations (facility_id, created_at) where status = 'DRAFT';
create index surgeries_facility_started_idx on public.surgeries (facility_id, patient_in_room_at) where patient_in_room_at is not null;

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------
-- Un compteur fait de plusieurs listes : la répartition par code, et la première liste à ouvrir. Les noms et les liens
-- des codes sont dans l'interface.
create or replace function app.dash_parts(p_key text, p_parts jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select app.dash_task(p_key, sum((x.part ->> 'value')::bigint)::bigint, sum((x.part ->> 'alert')::bigint)::bigint)
         || jsonb_build_object('split', coalesce(jsonb_agg(jsonb_build_object('name', x.part ->> 'key', 'value', (x.part ->> 'value')::bigint) order by x.n)
                                                 filter (where (x.part ->> 'value')::bigint > 0), '[]'::jsonb))
         || jsonb_strip_nulls(jsonb_build_object('target', (array_agg(x.part ->> 'key' order by x.n) filter (where (x.part ->> 'value')::bigint > 0))[1]))
  from jsonb_array_elements(p_parts) with ordinality x (part, n)
$$;

-- Achats que la personne peut valider : demandes, commandes qui dépassent, factures. Mêmes règles que « À valider par moi ».
create or replace function app.dash_purchases_to_decide(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_parts('purchases_to_decide', jsonb_build_array(
    (select app.dash_task('REQUESTS', count(*), count(*) filter (where r.priority = 'URGENT'))
     from public.purchase_requests r
     cross join lateral (select app.purchase_missing_capacities(r, null, r.round, r.estimated_total) as missing) m
     where r.facility_id = p_facility_id and r.status = 'SUBMITTED' and auth.uid() <> r.requested_by and auth.uid() is distinct from r.created_by
       and not exists (select 1 from public.purchase_approvals a
                       where a.purchase_request_id = r.id and a.purchase_order_id is null and a.round = r.round
                         and a.decision = 'APPROVED' and a.decided_by = auth.uid())
       and (('FINANCE' = any (m.missing) and app.has_permission('purchasing.approve', p_facility_id))
            or ('DIRECTION' = any (m.missing) and app.has_permission('purchasing.approve_high', p_facility_id)))),
    (select app.dash_task('ORDERS', count(*))
     from public.purchase_order_follow_up((select coalesce(array_agg(o.id), '{}') from (
       select z.id from public.purchase_orders z where z.facility_id = p_facility_id and z.status = 'TO_APPROVE' order by z.ordered_at limit 500) o)) f
     where f.can_decide),
    (select app.dash_task('INVOICES', count(*)) from public.supplier_invoices i
     where i.facility_id = p_facility_id and i.status = 'TO_APPROVE' and app.supplier_invoice_capacity(i) is not null)))
$$;

create or replace function app.dash_payments_to_sign(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_parts('payments_to_sign', jsonb_build_array(
    (select app.dash_task('SUPPLIERS', count(*)) from public.supplier_payments p
     where p.facility_id = p_facility_id and p.status = 'TO_SIGN' and app.supplier_payment_capacity(p) is not null),
    (select app.dash_task('STAFF', count(*)) from public.staff_payments p
     where p.facility_id = p_facility_id and p.status = 'TO_SIGN' and app.staff_payment_capacity(p) is not null)))
$$;

-- Dispenses à décider : jamais celles que la personne a demandées ou facturées elle-même.
create or replace function app.dash_waivers_to_decide(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_task('waivers_to_decide', count(*), count(*) filter (where v.requested_at < now() - interval '24 hours'))
  from public.invoice_waivers v join public.invoices i on i.id = v.invoice_id
  where v.facility_id = p_facility_id and v.status = 'REQUESTED' and v.requested_by <> auth.uid() and i.issued_by <> auth.uid()
$$;

-- Congés auxquels la personne peut répondre : liste « À répondre ».
create or replace function app.dash_leaves_to_answer(p_facility_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select count(*) from public.leave_requests r join public.employees e on e.id = r.employee_id
  where r.facility_id = p_facility_id and r.status in ('REQUESTED', 'MANAGER_OK') and not app.is_own_record(e.id)
    and (app.can_decide_leave(e) or (r.status = 'REQUESTED' and app.is_manager_of(e.id)))
$$;

-- Dossiers du personnel à valider. Personne ne décide de son propre contrat, de son avance ou de la paie qu'il a préparée.
create or replace function app.dash_staff_to_decide(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_parts('staff_to_decide', jsonb_build_array(
    (select app.dash_task('CONTRACTS', count(*)) from public.contract_terms t join public.employment_contracts c on c.id = t.contract_id
     where t.facility_id = p_facility_id and t.status = 'TO_VALIDATE' and t.recorded_by is distinct from auth.uid()
       and app.current_employee_id() is not null and not app.is_own_record(c.employee_id)),
    (select app.dash_task('PAYROLL', count(*)) from public.payroll_runs r
     where r.facility_id = p_facility_id and r.status = 'SUBMITTED' and app.has_permission('hr.validate_payroll', p_facility_id)
       and app.current_employee_id() is not null and not app.prepared_payroll(r.prepared_by)),
    (select app.dash_task('ADVANCES', count(*)) from public.salary_advances a
     where a.facility_id = p_facility_id and a.status = 'REQUESTED' and app.current_employee_id() is not null
       and a.requested_by <> auth.uid() and not app.is_own_record(a.employee_id)),
    app.dash_task('LEAVES', app.dash_leaves_to_answer(p_facility_id))))
$$;

-- Lits occupés en ce moment, sur les lits ouverts : ni en maintenance ni hors service, sauf si un patient y est.
create or replace function app.dash_bed_occupancy(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_figure('bed_occupancy', round(100.0 * count(*) filter (where b.taken) / nullif(count(*), 0)), null, count(*))
  from (select x.status, exists (select 1 from public.bed_assignments a where a.bed_id = x.id and a.status = 'ACTIVE') as taken
        from public.beds x join public.rooms r on r.id = x.room_id and r.is_active
        where x.facility_id = p_facility_id) b
  where b.taken or b.status in ('AVAILABLE', 'CLEANING')
$$;

-- Argent reçu par jour : des patients (paiements non annulés) et des assureurs (règlements confirmés, au jour de réception).
create or replace function app.dash_collected(p_facility_id uuid, p_from date)
returns table (day date, patients bigint, insurers bigint)
language sql
stable
set search_path = ''
as $$
  select x.day, sum(x.patients)::bigint, sum(x.insurers)::bigint
  from (select app.org_local(p.organization_id, p.paid_at)::date as day, p.amount as patients, 0 as insurers
        from public.payments p
        where p.facility_id = p_facility_id and p.status = 'COMPLETED' and p.paid_at >= app.org_day_start(app.current_organization_id(), p_from)
        union all
        select s.received_on, 0, s.amount from public.insurer_settlements s
        where s.facility_id = p_facility_id and s.status = 'CONFIRMED' and s.received_on >= p_from) x
  group by x.day
$$;

-- Encaissé ce mois, comparé au mois passé à la même date et à la même heure (les règlements d'assureurs n'ont qu'une date).
create or replace function app.dash_collected_month(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_figure('collected_month', coalesce(p.now, 0) + coalesce(s.now, 0), coalesce(p.before, 0) + coalesce(s.before, 0))
  from app.dash_periods(app.current_organization_id()) w
  cross join lateral (
    select sum(x.amount) filter (where x.paid_at >= w.month_start) as now, sum(x.amount) filter (where x.paid_at < w.prev_month_end) as before
    from public.payments x where x.facility_id = p_facility_id and x.status = 'COMPLETED' and x.paid_at >= w.prev_month_start) p
  cross join lateral (
    select sum(x.amount) filter (where x.received_on >= d.month_day) as now, sum(x.amount) filter (where x.received_on <= d.prev_end and x.received_on < d.month_day) as before
    from (select date_trunc('month', w.today)::date as month_day, app.org_local(app.current_organization_id(), w.prev_month_end)::date as prev_end) d
    join public.insurer_settlements x on x.facility_id = p_facility_id and x.status = 'CONFIRMED' and x.received_on >= (d.month_day - interval '1 month')::date) s
$$;

-- Reste dû par les assureurs : leur part des factures non annulées, moins les règlements confirmés.
create or replace function app.dash_insurers_due(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_figure('insurers_due', coalesce(sum(x.due), 0), null, count(*))
  from (select i.insurer_amount - coalesce(l.settled, 0) as due
        from public.invoices i
        left join (select y.invoice_id, sum(y.amount + y.loss_amount) as settled
                   from public.insurer_settlement_lines y join public.insurer_settlements s on s.id = y.insurer_settlement_id and s.status = 'CONFIRMED'
                   where s.facility_id = p_facility_id group by y.invoice_id) l on l.invoice_id = i.id
        where i.facility_id = p_facility_id and i.status <> 'CANCELLED' and i.insurer_amount > 0) x
  where x.due > 0
$$;

-- Soldes comptables, banque et caisse séparées, avec le nombre de documents qui n'y sont pas encore (la liste « À comptabiliser », sans sa limite).
-- Vides tant qu'aucune écriture n'est validée : un zéro ferait croire que l'argent manque.
create or replace function app.dash_treasury(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_missing bigint;
begin
  if not exists (select 1 from public.accounting_entries e where e.facility_id = p_facility_id and e.status = 'POSTED') then
    return jsonb_build_array(app.dash_figure('treasury_bank', null), app.dash_figure('treasury_cash', null));
  end if;
  select count(*) into v_missing from app.accounting_sources(app.current_organization_id()) s where s.facility_id = p_facility_id;
  return (select jsonb_build_array(app.dash_figure('treasury_bank', coalesce(sum(t.balance) filter (where t.account_number not like '57%'), 0), null, v_missing),
                                   app.dash_figure('treasury_cash', coalesce(sum(t.balance) filter (where t.account_number like '57%'), 0), null, v_missing))
          from public.treasury_accounts(p_facility_id) t);
end;
$$;

-- -----------------------------------------------------------------------------
-- Direction
-- -----------------------------------------------------------------------------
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

-- Médecin-chef : des totaux d'activité, sans nom de patient ni de médecin, et sans aucun montant.
create or replace function app.dashboard_medecin_chef(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  w      record;
  v_from timestamptz;
begin
  select * into w from app.dash_periods(v_org);
  v_from := app.org_day_start(v_org, w.today - 29);
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      app.dash_waivers_to_decide(p_facility_id),
      -- Même point de départ que pour chaque médecin : début de la consultation, sortie de salle, examen réalisé.
      app.dash_parts('unsigned_reports', jsonb_build_array(
        (select app.dash_task('CONSULTATIONS', count(*)) from public.consultations c
         where c.facility_id = p_facility_id and c.status = 'DRAFT' and c.created_at < now() - interval '24 hours'),
        (select app.dash_task('OPERATIVE', count(*)) from public.surgeries s
         where s.facility_id = p_facility_id and s.status = 'COMPLETED' and s.patient_out_room_at < now() - interval '24 hours'
           and not exists (select 1 from public.operative_reports r where r.surgery_id = s.id and r.status = 'SIGNED')),
        (select app.dash_task('ANESTHESIA', count(*)) from public.surgeries s
         where s.facility_id = p_facility_id and s.status = 'COMPLETED' and s.patient_out_room_at < now() - interval '24 hours'
           and not exists (select 1 from public.anesthesia_records r where r.surgery_id = s.id and r.status = 'SIGNED')),
        (select app.dash_task('IMAGING', count(*))
         from public.imaging_order_items i
         join public.imaging_orders o on o.id = i.imaging_order_id and o.status <> 'CANCELLED'
         join public.imaging_performances p on p.id = i.performance_id
         where i.facility_id = p_facility_id and i.status in ('PERFORMED', 'REPORTED') and p.performed_at < now() - interval '24 hours')))),
    'figures', jsonb_build_array(
      (select app.dash_figure('consultations_month', count(*) filter (where c.signed_at >= w.month_start), count(*) filter (where c.signed_at < w.prev_month_end))
       from public.consultations c where c.facility_id = p_facility_id and c.signed_at >= w.prev_month_start),
      app.dash_bed_occupancy(p_facility_id),
      (select app.dash_figure('stay_length', round((avg(extract(epoch from a.discharged_at - a.admitted_at)) / 86400)::numeric, 1), null, count(*))
       from public.admissions a where a.facility_id = p_facility_id and a.status = 'DISCHARGED' and a.discharged_at >= w.month_start),
      -- Décès constatés dans la clinique : séjour, urgences, bloc, maternité. Un patient compte une seule fois ; un mort-né n'en est pas un.
      (select app.dash_figure('deaths_month', count(distinct x.patient_id))
       from (select a.patient_id from public.discharges d join public.admissions a on a.id = d.admission_id
             where d.facility_id = p_facility_id and d.status = 'SIGNED' and d.died_at >= w.month_start
             union all
             select v.patient_id from public.emergency_visits v where v.facility_id = p_facility_id and v.died_at >= w.month_start and v.outcome = 'DECEASED'
             union all
             select s.patient_id from public.surgeries s
             where s.facility_id = p_facility_id and s.outcome_destination = 'DECEASED' and s.patient_out_room_at >= w.month_start
             union all
             select d.patient_id from public.deliveries d
             where d.facility_id = p_facility_id and ((d.discharge_destination = 'DECEASED' and d.discharged_at >= w.month_start)
                                                      or (d.cancel_type = 'MATERNAL_DEATH' and d.cancelled_at >= w.month_start))
             union all
             select coalesce(n.patient_id, n.id) from public.newborns n
             where n.facility_id = p_facility_id and n.discharge_outcome = 'DECEASED' and n.discharge_at >= w.month_start) x)),
    -- Une ligne par activité : des consultations et des séjours ne s'additionnent pas.
    'chart', (
      select jsonb_build_object('key', 'activity_by_kind', 'points',
                                jsonb_agg(jsonb_build_object('label', x.label, 'values', jsonb_build_array(x.n)) order by x.rank, x.n desc, x.label) filter (where x.n > 0 or x.rank < 5))
      from (select 1 as rank, 'CONSULTATIONS' as label, count(*) as n from public.consultations c where c.facility_id = p_facility_id and c.signed_at >= v_from
            union all
            select 2, 'EMERGENCIES', count(*) from public.emergency_visits v where v.facility_id = p_facility_id and v.status <> 'CANCELLED' and v.arrived_at >= v_from
            union all
            select 3, 'SURGERIES', count(*) from public.surgeries s
            where s.facility_id = p_facility_id and s.patient_in_room_at >= v_from and (s.aborted_reason is null or s.incision_at is not null)
            union all
            select 4, 'DELIVERIES', count(*) from public.deliveries d where d.facility_id = p_facility_id and d.delivered_at >= v_from
              and d.status in ('DELIVERED', 'CLOSED') and d.place_of_birth = 'FACILITY'
            union all
            select 5, s.name, count(*) from public.admissions a join public.services s on s.id = a.service_id
            where a.facility_id = p_facility_id and a.admitted_at >= v_from and a.status <> 'CANCELLED' group by s.id, s.name) x));
end;
$$;

-- -----------------------------------------------------------------------------
-- Finances et comptabilité
-- -----------------------------------------------------------------------------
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
      app.dash_staff_to_decide(p_facility_id), app.dash_waivers_to_decide(p_facility_id)),
    'figures', jsonb_build_array(
      app.dash_collected_month(p_facility_id),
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

create or replace function app.dashboard_comptable(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  w       record;
  v_dues  jsonb;
  v_late  numeric;
  v_count bigint;
begin
  select * into w from app.dash_periods(app.current_organization_id());
  -- Factures avec bon à payer, par retard ; « NOT_DUE » : échéance pas encore passée.
  with dues as (
    select w.today - i.due_date as late, i.total_amount - x.paid as due
    from public.supplier_invoices i cross join lateral app.supplier_invoice_paid(i.id) x
    where i.facility_id = p_facility_id and i.status = 'APPROVED' and i.total_amount > x.paid
  )
  select (select case when exists (select 1 from dues) then jsonb_agg(jsonb_build_object('label', b.code, 'values', jsonb_build_array(
                   coalesce((select sum(d.due) from dues d where d.late between b.low and b.high), 0))) order by b.low) else '[]'::jsonb end
          from (values ('NOT_DUE', -100000, 0), ('UP_TO_30', 1, 30), ('UP_TO_60', 31, 60), ('OVER_60', 61, 100000)) b (code, low, high)),
         coalesce(sum(d.due) filter (where d.late > 0), 0), count(*) filter (where d.late > 0)
    into v_dues, v_late, v_count
  from dues d;
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      -- La liste s'arrête à 500 lignes, les plus pressantes d'abord ; le total, non.
      app.dash_task('documents_to_post', (select count(*) from app.accounting_sources(app.current_organization_id()) s where s.facility_id = p_facility_id),
                    (select count(*) from public.accounting_to_post(p_facility_id) d where d.reason <> 'READY')),
      (select app.dash_task('entries_refused', count(*)) from public.accounting_entries e
       where e.facility_id = p_facility_id and e.status = 'REFUSED' and e.decided_at > now() - interval '30 days'),
      (select app.dash_task('invoices_to_pay', count(*), count(*) filter (where i.due_date < w.today)) from public.supplier_invoices_to_pay(p_facility_id) i),
      -- Les espèces partent à la caisse.
      app.dash_parts('payments_to_complete', jsonb_build_array(
        (select app.dash_task('SUPPLIERS', count(*)) from public.supplier_payments p where p.facility_id = p_facility_id and p.status = 'TO_PAY' and p.method <> 'CASH'),
        (select app.dash_task('STAFF', count(*)) from public.staff_payments p where p.facility_id = p_facility_id and p.status = 'TO_PAY' and p.method <> 'CASH'))),
      (select app.dash_task('sessions_left_open', count(*), count(*)) from public.cash_sessions s
       where s.facility_id = p_facility_id and s.status = 'OPEN' and s.opened_at < now() - interval '24 hours')),
    'figures', jsonb_build_array(
      app.dash_figure('suppliers_overdue', v_late, null, v_count),
      app.dash_insurers_due(p_facility_id)) || app.dash_treasury(p_facility_id) || jsonb_build_array(
      (select app.dash_figure('months_to_close', count(*)) from public.accounting_periods p
       where p.organization_id = app.current_organization_id() and p.status = 'OPEN' and p.end_date < w.today)),
    'chart', jsonb_build_object('key', 'suppliers_due_by_age', 'points', v_dues));
end;
$$;

-- -----------------------------------------------------------------------------
-- Achats
-- -----------------------------------------------------------------------------
-- Commande passée et pas entièrement livrée : même règle que la liste « En cours », sans sa limite de 200.
create or replace function app.dash_order_open(p_order public.purchase_orders)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_order.status = 'ISSUED' and exists (
    select 1 from public.purchase_order_items i
    where i.purchase_order_id = p_order.id and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit)
$$;

create or replace function app.dashboard_acheteur(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  w       record;
  v_since date;
begin
  select * into w from app.dash_periods(v_org);
  v_since := (date_trunc('month', w.today) - interval '2 months')::date;
  return jsonb_build_object(
    'tasks', (
      with open_orders as (
        select o.expected_on from public.purchase_orders o where o.facility_id = p_facility_id and app.dash_order_open(o)
      )
      select jsonb_build_array(
        (select app.dash_task('requests_to_order', count(*), count(*) filter (where r.priority = 'URGENT')) from public.purchase_requests r
         where r.facility_id = p_facility_id and r.status = 'APPROVED'
           and exists (select 1 from public.purchase_request_items i where i.purchase_request_id = r.id and i.quantity > app.purchase_item_ordered(i.id))),
        (select app.dash_task('orders_late', count(*), count(*)) from open_orders o where o.expected_on < w.today),
        (select app.dash_task('orders_waiting', count(*)) from public.purchase_orders o where o.facility_id = p_facility_id and o.status = 'TO_APPROVE'))),
    'figures', jsonb_build_array(
      (select app.dash_figure('ordered_month', coalesce(sum(o.total_amount) filter (where o.issued_at >= w.month_start), 0),
                              coalesce(sum(o.total_amount) filter (where o.issued_at < w.prev_month_end), 0))
       from public.purchase_orders o
       where o.facility_id = p_facility_id and o.status in ('ISSUED', 'CLOSED') and o.issued_at >= w.prev_month_start),
      (select app.dash_figure('orders_open', count(*), null, sum(o.total_amount)::bigint)
       from public.purchase_orders o where o.facility_id = p_facility_id and app.dash_order_open(o)))
      || (select jsonb_build_array(
            app.dash_figure('delivery_delay', round((percentile_cont(0.5) within group (order by d.received_on - d.ordered_on))::numeric), null, count(*)),
            app.dash_figure('on_time_rate', round(100.0 * count(*) filter (where d.received_on <= d.expected_on) / nullif(count(d.expected_on), 0)), null, count(d.expected_on)))
          -- Commandes livrées en entier, à la date de la dernière livraison, sur les 90 derniers jours.
          from (select o.expected_on, app.org_local(v_org, o.issued_at)::date as ordered_on, l.received_on
                from public.purchase_orders o
                cross join lateral (
                  select max(r.received_on) as received_on
                  from (select p.received_on from public.purchase_receipts p where p.purchase_order_id = o.id and p.cancelled_at is null
                        union all
                        select r.received_on from public.purchase_order_pharmacy_receipts k
                        join public.pharmacy_receipts r on r.id = k.pharmacy_receipt_id and r.cancelled_at is null
                        where k.purchase_order_id = o.id) r) l
                where o.facility_id = p_facility_id and o.status in ('ISSUED', 'CLOSED') and o.issued_at > now() - interval '2 years'
                  and l.received_on > w.today - 90
                  and not exists (select 1 from public.purchase_order_items i
                                  where i.purchase_order_id = o.id and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit)) d),
    'chart', (
      -- Les huit premiers fournisseurs ; les suivants ensemble, à la fin.
      select jsonb_build_object('key', 'ordered_by_supplier', 'points',
                                coalesce(jsonb_agg(jsonb_build_object('label', y.label, 'values', jsonb_build_array(y.total)) order by y.rank), '[]'::jsonb))
      from (select case when x.rank <= 8 then x.name else 'OTHERS' end as label, least(x.rank, 9) as rank, sum(x.total) as total
            from (select max(o.supplier_name) as name, sum(o.total_amount) as total, row_number() over (order by sum(o.total_amount) desc, max(o.supplier_name)) as rank
                  from public.purchase_orders o
                  where o.facility_id = p_facility_id and o.status in ('ISSUED', 'CLOSED') and o.issued_at >= app.org_day_start(v_org, v_since)
                  group by o.supplier_id) x
            group by 1, 2) y));
end;
$$;

-- -----------------------------------------------------------------------------
-- Ressources humaines
-- -----------------------------------------------------------------------------
create or replace function app.dashboard_rh(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  w        record;
  v_monday date;
  v_before date;
  v_staff  bigint;
begin
  select * into w from app.dash_periods(app.current_organization_id());
  v_monday := date_trunc('week', w.today)::date;
  v_before := (w.today - interval '1 month')::date;
  select count(*) into v_staff from public.employees e
  where e.facility_id = p_facility_id and e.hire_date <= w.today and (e.departure_date is null or e.departure_date >= w.today);
  return jsonb_build_object(
    'tasks', (
      select jsonb_build_array(
        app.dash_task('leaves_to_answer', app.dash_leaves_to_answer(p_facility_id)),
        app.dash_task('contracts_ending', count(*) filter (where a.code in ('CONTRACT_ENDING', 'CONTRACT_EXPIRED')), count(*) filter (where a.code = 'CONTRACT_EXPIRED')),
        app.dash_task('trials_ending', count(*) filter (where a.code = 'TRIAL_ENDING')),
        app.dash_task('qualifications_ending', count(*) filter (where a.code in ('QUALIFICATION_ENDING', 'QUALIFICATION_EXPIRED')),
                      count(*) filter (where a.code = 'QUALIFICATION_EXPIRED')),
        app.dash_task('licenses_missing', count(*) filter (where a.code = 'LICENSE_MISSING'), count(*) filter (where a.code = 'LICENSE_MISSING')),
        app.dash_task('contracts_missing', count(*) filter (where a.code = 'NO_CONTRACT'), count(*) filter (where a.code = 'NO_CONTRACT')))
      from public.hr_alerts(p_facility_id) a)
      || jsonb_build_array(
        -- Semaine passée comprise : un oubli du dimanche reste visible le lundi. Sans personnel, la fonction refuse de répondre.
        (select app.dash_task('clockings_missing', count(*))
         from (select 1 where exists (select 1 from public.employees e where e.facility_id = p_facility_id)) x
         cross join lateral public.team_attendance(p_facility_id, v_monday - 7, v_monday + 6) t
         where t.state in ('MISSING', 'FORGOTTEN', 'OVERDUE')),
        (select app.dash_task('overtime_to_decide', count(*)) from public.team_overtime(p_facility_id, v_monday - 7) o
         where o.can_decide and o.state in ('TO_DECIDE', 'CHANGED'))),
    'figures', jsonb_build_array(
      app.dash_figure('headcount', v_staff,
        (select count(*) from public.employees e
         where e.facility_id = p_facility_id and e.hire_date <= v_before and (e.departure_date is null or e.departure_date >= v_before))),
      -- Le nombre seulement : jamais le motif.
      (select app.dash_figure('absent_today', count(distinct r.employee_id), null, v_staff) from public.leave_requests r join public.employees e on e.id = r.employee_id
       where r.facility_id = p_facility_id and r.status = 'APPROVED' and w.today between r.start_date and r.end_date
         and (e.departure_date is null or e.departure_date >= w.today)),
      (select app.dash_figure('overtime_month', round(coalesce(sum(o.minutes_12 + o.minutes_35 + o.minutes_50_day + o.minutes_50_night + o.minutes_100), 0) / 60.0, 1), null,
                              count(distinct o.employee_id))
       -- Comme la paie : une semaine appartient au mois où elle finit.
       from public.overtime_weeks o
       where o.facility_id = p_facility_id and o.status = 'APPROVED' and date_trunc('month', o.week_start + 6) = date_trunc('month', w.today)
         and o.week_start >= date_trunc('month', w.today)::date - 6),
      (select app.dash_figure('payslips_to_fix', case when count(distinct r.id) > 0 then count(p.id) filter (where p.issues @> '[{"blocking": true}]') end, null, count(p.id))
       from public.payroll_runs r left join public.payslips p on p.run_id = r.id
       where r.facility_id = p_facility_id and r.status in ('DRAFT', 'SUBMITTED'))),
    'chart', (
      select jsonb_build_object('key', 'staff_by_service', 'points',
                                coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'values', jsonb_build_array(x.n)) order by x.n desc, x.label), '[]'::jsonb))
      from (select coalesce(s.name, 'NONE') as label, count(*) as n
            from public.employees e left join public.services s on s.id = e.service_id
            where e.facility_id = p_facility_id and e.hire_date <= w.today and (e.departure_date is null or e.departure_date >= w.today)
            group by s.id, s.name) x));
end;
$$;

-- -----------------------------------------------------------------------------
-- Administrateur système : les comptes de toute l'organisation, et rien d'autre. Jamais le contenu d'une action.
-- -----------------------------------------------------------------------------
create or replace function app.dashboard_admin_systeme(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  w     record;
begin
  select * into w from app.dash_periods(v_org);
  return jsonb_build_object(
    'tasks', (
      select jsonb_build_array(
        app.dash_task('accounts_without_role', count(*) filter (where not x.has_role)),
        app.dash_task('accounts_after_departure', count(*) filter (where x.is_gone), count(*) filter (where x.is_gone)),
        app.dash_task('accounts_never_used', count(*) filter (where u.last_sign_in_at is null),
                      count(*) filter (where u.last_sign_in_at is null and p.created_at < now() - interval '30 days')))
      from public.profiles p left join auth.users u on u.id = p.id
      cross join lateral (
        select exists (select 1 from public.user_roles r join public.roles k on k.id = r.role_id and k.is_active
                       where r.user_id = p.id and r.status = 'ACTIVE' and r.valid_from <= now() and (r.valid_to is null or r.valid_to > now())) as has_role,
               exists (select 1 from public.employees e where e.profile_id = p.id and app.is_gone(e.departure_date, e.organization_id)) as is_gone) x
      where p.organization_id = v_org and p.status = 'ACTIVE')
      || jsonb_build_array(
        (select app.dash_task('reminders_down', count(*), count(*)) from public.reminder_settings s
         where s.facility_id = p_facility_id and s.is_enabled and not app.reminders_work(p_facility_id))),
    'figures', (
      select jsonb_build_array(
        app.dash_figure('active_accounts', count(*)),
        -- Une connexion gardée ouverte se renouvelle toute seule : elle compte aussi.
        app.dash_figure('connected_today', count(*) filter (where u.last_sign_in_at >= w.day_start or exists (
          select 1 from auth.sessions s where s.user_id = p.id and s.updated_at >= w.day_start))))
      from public.profiles p left join auth.users u on u.id = p.id
      where p.organization_id = v_org and p.status = 'ACTIVE')
      || jsonb_build_array(
        (select app.dash_figure('actions_today', count(*) filter (where l.occurred_at >= w.day_start), count(*) filter (where l.occurred_at < w.prev_day_end))
         from public.audit_logs l
         where l.organization_id = v_org and (l.occurred_at >= w.day_start or (l.occurred_at >= w.prev_day_start and l.occurred_at < w.prev_day_end))),
        (select app.dash_figure('rights_changes_month', count(*)) from public.audit_logs l
         where l.organization_id = v_org and l.table_name = 'user_roles' and l.occurred_at >= w.month_start)),
    'chart', (
      select jsonb_build_object('key', 'actions_by_day', 'points',
                                jsonb_agg(jsonb_build_object('label', d.day, 'values', jsonb_build_array(coalesce(x.n, 0))) order by d.day))
      from (select w.today - n as day from generate_series(0, 13) n) d
      left join (select app.org_local(v_org, l.occurred_at)::date as day, count(*) as n
                 from public.audit_logs l
                 where l.organization_id = v_org and l.occurred_at >= app.org_day_start(v_org, w.today - 13)
                 group by 1) x on x.day = d.day));
end;
$$;

-- -----------------------------------------------------------------------------
-- Auditeur : lecture seule, aucune file de travail. Une exception comptée ici n'est pas une fraude.
-- -----------------------------------------------------------------------------
create or replace function app.dashboard_auditeur(p_facility_id uuid)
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
  v_first := (date_trunc('month', w.today) - interval '5 months')::date;
  return jsonb_build_object(
    'tasks', '[]'::jsonb,
    'figures', jsonb_build_array(
      (select app.dash_figure('invoices_cancelled_month', count(*), null, sum(i.total_amount)::bigint) from public.invoices i
       where i.facility_id = p_facility_id and i.cancelled_at >= w.month_start),
      (select app.dash_figure('waivers_granted_month', count(*), null, sum(v.amount)::bigint) from public.invoice_waivers v
       where v.facility_id = p_facility_id and v.status = 'GRANTED' and v.decided_at >= w.month_start),
      (select app.dash_figure('sessions_closed_by_other', count(*) filter (where s.closed_by is distinct from s.cashier_id), null, count(*)) from public.cash_sessions s
       where s.facility_id = p_facility_id and s.closed_at >= w.month_start),
      (select app.dash_figure('months_reopened', count(*)) from public.accounting_period_reopenings r
       where r.organization_id = v_org and r.reopened_at >= w.month_start)),
    'chart', (
      select jsonb_build_object('key', 'exceptions_by_month', 'points',
                                jsonb_agg(jsonb_build_object('label', m.month, 'values', jsonb_build_array(coalesce(c.n, 0), coalesce(g.n, 0))) order by m.month))
      from (select (v_first + make_interval(months => n))::date as month from generate_series(0, 5) n) m
      left join (select date_trunc('month', app.org_local(v_org, i.cancelled_at))::date as month, count(*) as n
                 from public.invoices i where i.facility_id = p_facility_id and i.cancelled_at >= app.org_day_start(v_org, v_first) group by 1) c on c.month = m.month
      left join (select date_trunc('month', app.org_local(v_org, v.decided_at))::date as month, count(*) as n
                 from public.invoice_waivers v
                 where v.facility_id = p_facility_id and v.status = 'GRANTED' and v.decided_at >= app.org_day_start(v_org, v_first) group by 1) g on g.month = m.month));
end;
$$;

-- -----------------------------------------------------------------------------
-- Point d'entrée : les nouveaux profils
-- -----------------------------------------------------------------------------
create or replace function public.dashboard(p_facility_id uuid, p_role text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Profils qui ont un tableau de bord, dans l'ordre des onglets.
  v_built text[] := array['AGENT_ACCUEIL', 'AIDE_SOIGNANT', 'INFIRMIER', 'CAISSIER', 'MEDECIN_GENERALISTE', 'URGENTISTE',
                           'CHIRURGIEN', 'ANESTHESISTE', 'SAGE_FEMME', 'GYNECOLOGUE',
                           'LABORANTIN', 'RADIOLOGUE', 'MANIPULATEUR_RADIO', 'PHARMACIEN',
                           'DIRECTEUR', 'MEDECIN_CHEF', 'DIRECTEUR_FINANCIER', 'COMPTABLE', 'ACHETEUR', 'RH', 'ADMIN_SYSTEME', 'AUDITEUR'];
  v_roles jsonb;
  v_role  text;
  v_body  jsonb;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) then
    raise exception 'Vous n''avez pas accès au tableau de bord de cet établissement.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name) order by x.rank), '[]'::jsonb), min(x.code) filter (where x.first)
    into v_roles, v_role
  from (select r.code, r.name, array_position(v_built, r.code::text) as rank,
               row_number() over (order by array_position(v_built, r.code::text)) = 1 as first
        from public.roles r
        where r.code = any (v_built)
          and exists (select 1 from app.current_user_roles() c
                      where c.role_id = r.id and (c.facility_id is null or c.facility_id = p_facility_id))) x;
  if p_role is not null then
    if not v_roles @> jsonb_build_array(jsonb_build_object('code', p_role)) then
      raise exception 'Vous n''avez pas ce profil dans cet établissement.' using errcode = '42501';
    end if;
    v_role := p_role;
  end if;
  v_body := case v_role
              when 'AGENT_ACCUEIL'       then app.dashboard_agent_accueil(p_facility_id)
              when 'AIDE_SOIGNANT'       then app.dashboard_aide_soignant(p_facility_id)
              when 'INFIRMIER'           then app.dashboard_infirmier(p_facility_id)
              when 'CAISSIER'            then app.dashboard_caissier(p_facility_id)
              when 'MEDECIN_GENERALISTE' then app.dashboard_medecin_generaliste(p_facility_id)
              when 'URGENTISTE'          then app.dashboard_urgentiste(p_facility_id)
              when 'CHIRURGIEN'          then app.dashboard_chirurgien(p_facility_id)
              when 'ANESTHESISTE'        then app.dashboard_anesthesiste(p_facility_id)
              when 'SAGE_FEMME'          then app.dashboard_sage_femme(p_facility_id)
              when 'GYNECOLOGUE'         then app.dashboard_gynecologue(p_facility_id)
              when 'LABORANTIN'          then app.dashboard_laborantin(p_facility_id)
              when 'RADIOLOGUE'          then app.dashboard_radiologue(p_facility_id)
              when 'MANIPULATEUR_RADIO'  then app.dashboard_manipulateur_radio(p_facility_id)
              when 'PHARMACIEN'          then app.dashboard_pharmacien(p_facility_id)
              when 'DIRECTEUR'           then app.dashboard_directeur(p_facility_id)
              when 'MEDECIN_CHEF'        then app.dashboard_medecin_chef(p_facility_id)
              when 'DIRECTEUR_FINANCIER' then app.dashboard_directeur_financier(p_facility_id)
              when 'COMPTABLE'           then app.dashboard_comptable(p_facility_id)
              when 'ACHETEUR'            then app.dashboard_acheteur(p_facility_id)
              when 'RH'                  then app.dashboard_rh(p_facility_id)
              when 'ADMIN_SYSTEME'       then app.dashboard_admin_systeme(p_facility_id)
              when 'AUDITEUR'            then app.dashboard_auditeur(p_facility_id)
              else jsonb_build_object('tasks', '[]'::jsonb, 'figures', '[]'::jsonb, 'chart', null) end;
  return v_body || jsonb_build_object('role', v_role, 'roles', v_roles, 'own', app.dashboard_own(p_facility_id), 'computed_at', now());
end;
$$;

revoke all on function
  app.dash_parts(text, jsonb), app.dash_purchases_to_decide(uuid), app.dash_payments_to_sign(uuid), app.dash_waivers_to_decide(uuid),
  app.dash_leaves_to_answer(uuid), app.dash_staff_to_decide(uuid), app.dash_bed_occupancy(uuid), app.dash_collected(uuid, date),
  app.dash_collected_month(uuid), app.dash_insurers_due(uuid), app.dash_treasury(uuid), app.dash_order_open(public.purchase_orders),
  app.dashboard_directeur(uuid), app.dashboard_medecin_chef(uuid), app.dashboard_directeur_financier(uuid), app.dashboard_comptable(uuid),
  app.dashboard_acheteur(uuid), app.dashboard_rh(uuid), app.dashboard_admin_systeme(uuid), app.dashboard_auditeur(uuid)
  from public, anon, authenticated, service_role;
