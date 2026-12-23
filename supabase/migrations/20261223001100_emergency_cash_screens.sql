-- =============================================================================
-- SIGAP — Urgences : factures à vérifier (soin facturé, puis signalé en erreur)
-- =============================================================================

-- Même forme que stays_to_check : session_status dit si l'annulation est encore possible.
-- mismatched_cares ne compte que les soins qu'aucun autre soin du même type ne remplace.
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
  ), checked as materialized (
    select c.id, (public.emergency_billing(c.id) ->> 'mismatched_cares')::integer as cares from candidates c
  )
  select v.id, v.visit_number, p.id, p.patient_number, (p.last_name || ' ' || p.first_name)::text, k.cares,
         (select jsonb_agg(jsonb_build_object('invoice_id', i.id, 'invoice_number', i.invoice_number,
                                              'nights', '[]'::jsonb, 'error_cares', e.cares,
                                              'session_status', coalesce(z.status, 'NONE'), 'session_id', z.id,
                                              'cashier_name', z.cashier_name, 'paid_at', z.paid_at)
                           order by i.invoice_number)
          from public.invoices i
          join lateral (
            select count(*)::int as cares from public.invoice_emergency_items x
            join public.emergency_cares c on c.id = x.emergency_care_id and c.status = 'ENTERED_IN_ERROR'
            where x.invoice_id = i.id and not x.released) e on e.cares > 0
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
