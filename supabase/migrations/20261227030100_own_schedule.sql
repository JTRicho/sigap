-- Observation A1 : dans « Mon dossier », chacun lit son propre planning, pas celui de ses collègues.
-- Un responsable garde celui de son équipe ; les RH et la direction (hr.view), celui de tous.

create or replace function public.schedule(p_facility_id uuid, p_from date, p_to date)
returns table (employee_id uuid, employee_name text, position_name text, service_id uuid, service_name text, can_plan boolean, is_self boolean, shifts jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_manage boolean;
  v_view   boolean;
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 41 then
    raise exception 'Période illisible : six semaines au plus.' using errcode = '22023';
  end if;
  v_manage := app.has_permission('hr.manage', p_facility_id);
  v_view := v_manage or app.has_permission('hr.view', p_facility_id);
  return query
  select e.id, e.last_name || ' ' || e.first_name, p.name::text, e.service_id, s.name::text,
         v_manage or app.is_manager_of(e.id) or (e.profile_id = auth.uid() and exists (select 1 from public.employees t where t.manager_id = e.id)),
         coalesce(e.profile_id = auth.uid(), false),
         (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'date', x.work_date, 'code', y.code, 'name', y.name, 'starts_at', x.starts_at, 'ends_at', x.ends_at,
                                                       'minutes', (extract(epoch from x.ends_at - x.starts_at) / 60)::int - x.break_minutes) order by x.starts_at), '[]'::jsonb)
          from public.shifts x join public.shift_types y on y.id = x.shift_type_id
          where x.employee_id = e.id and x.status = 'PLANNED' and x.work_date between p_from and p_to)
  from public.employees e join public.positions p on p.id = e.position_id left join public.services s on s.id = e.service_id
  where e.facility_id = p_facility_id and e.hire_date <= p_to and coalesce(e.departure_date, 'infinity'::date) >= p_from
    and (v_view or e.profile_id = auth.uid() or app.is_manager_of(e.id))
  order by s.name nulls last, e.last_name, e.first_name;
end;
$$;
comment on function public.schedule is 'Planning : le sien, celui de l''équipe que l''on dirige, ou de tout l''établissement avec hr.view. Rien sur les pointages.';

create or replace function public.absences(p_facility_id uuid, p_from date, p_to date)
returns table (employee_id uuid, start_date date, end_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_view boolean;
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 41 then
    raise exception 'Période illisible : six semaines au plus.' using errcode = '22023';
  end if;
  v_view := app.has_permission('hr.view', p_facility_id) or app.has_permission('hr.manage', p_facility_id);
  -- Bornées à la période demandée, comme le planning qu'elles accompagnent.
  return query select r.employee_id, greatest(r.start_date, p_from), least(r.end_date, p_to) from public.leave_requests r
  where r.facility_id = p_facility_id and r.status = 'APPROVED' and r.start_date <= p_to and r.end_date >= p_from
    and (v_view or r.employee_id = app.current_employee_id() or app.is_manager_of(r.employee_id));
end;
$$;
comment on function public.absences is 'Absences acceptées, pour les personnes dont on lit le planning : jamais la raison.';
