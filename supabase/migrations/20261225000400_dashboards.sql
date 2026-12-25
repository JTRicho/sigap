-- =============================================================================
-- Tableaux de bord par profil (1re tranche) : socle, accueil, aide-soignant, infirmier, caissier,
-- médecin généraliste, urgentiste. Lecture seule : aucune table nouvelle, aucun droit nouveau.
--
-- dashboard() vérifie que la personne a bien ce profil (rôle actif) dans l'établissement, puis
-- appelle la fonction interne du profil. Elle ne rend que des nombres : jamais un nom de patient ni
-- un diagnostic. « Mes chiffres » portent sur la personne connectée, les autres sur l'établissement.
--
-- Forme rendue :
--   tasks   : à faire maintenant  [{key, value, alert, target?, levels?, split?, closed?}] alert = combien sont urgents ou en
--             retard ; target = le plus ancien à ouvrir, quand aucune liste ne les montre tous ;
--                                 split = répartition par service ; closed = caisse à ouvrir d'abord
--   figures : chiffres            [{key, value, previous?, base?}] previous = même moment, période d'avant ;
--                                 base = nombre de cas d'une moyenne ou d'un pourcentage
--   chart   : graphique           {key, points: [{label, values}]}
-- Les libellés, les unités et les liens sont dans l'interface (src/modules/dashboard).
-- Une valeur vide (null) veut dire « aucun cas » : l'écran ne montre pas un faux zéro.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Index : chaque poste ouvert relit son tableau toutes les minutes.
-- -----------------------------------------------------------------------------
create index encounters_facility_arrived_idx on public.encounters (facility_id, arrived_at);
create index queue_tickets_facility_called_idx on public.queue_tickets (facility_id, called_at) where called_at is not null;
create index patients_facility_created_idx on public.patients (facility_id, created_at);
create index consultations_doctor_signed_idx on public.consultations (doctor_id, signed_at);
create index consultations_doctor_draft_idx on public.consultations (doctor_id) where status = 'DRAFT';
create index care_performances_facility_performed_idx on public.care_performances (facility_id, performed_at);

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------
create or replace function app.dash_task(p_key text, p_value bigint, p_alert bigint default 0, p_target uuid default null)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('key', p_key, 'value', coalesce(p_value, 0), 'alert', coalesce(p_alert, 0))
         || case when p_target is null then '{}'::jsonb else jsonb_build_object('target', p_target) end
$$;

create or replace function app.dash_figure(p_key text, p_value numeric, p_previous numeric default null, p_base bigint default null)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('key', p_key, 'value', p_value)
         || case when p_previous is null then '{}'::jsonb else jsonb_build_object('previous', p_previous) end
         || case when p_base is null then '{}'::jsonb else jsonb_build_object('base', p_base) end
$$;

-- Bornes des périodes, à l'heure de l'organisation. On compare toujours des durées égales : ce matin
-- avec le même matin de la semaine passée, le 1er au 10 du mois avec le 1er au 10 du mois passé.
create or replace function app.dash_periods(p_organization_id uuid)
returns table (today date, day_start timestamptz, prev_day_start timestamptz, prev_day_end timestamptz,
               month_start timestamptz, prev_month_start timestamptz, prev_month_end timestamptz)
language sql
stable
set search_path = ''
as $$
  with d as (
    select app.org_today(p_organization_id) as t
  ), b as (
    select d.t, app.org_day_start(p_organization_id, d.t) as ds,
           app.org_day_start(p_organization_id, d.t - 7) as pds,
           app.org_day_start(p_organization_id, date_trunc('month', d.t)::date) as ms,
           app.org_day_start(p_organization_id, (date_trunc('month', d.t) - interval '1 month')::date) as pms
    from d
  )
  select b.t, b.ds, b.pds, b.pds + (now() - b.ds), b.ms, b.pms, least(b.pms + (now() - b.ms), b.ms) from b
$$;

-- Patients qui attendent d'être appelés à un poste (dont urgents), et ancienneté du plus ancien, en minutes.
create or replace function app.dash_waiting(p_facility_id uuid, p_serve_permission text default null)
returns table (waiting bigint, urgent bigint, longest_minutes numeric)
language sql
stable
set search_path = ''
as $$
  select count(*), count(*) filter (where t.priority = 'URGENT'),
         floor(extract(epoch from now() - min(t.enqueued_at)) / 60)
  from public.queue_tickets t join public.queues q on q.id = t.queue_id
  where t.facility_id = p_facility_id and t.status = 'WAITING'
    and (p_serve_permission is null or q.serve_permission = p_serve_permission)
$$;

-- Attente moyenne à un poste, de l'arrivée dans la file à l'appel, pour les patients appelés aujourd'hui.
create or replace function app.dash_average_wait(p_facility_id uuid, p_serve_permission text, p_since timestamptz)
returns table (minutes numeric, cases bigint)
language sql
stable
set search_path = ''
as $$
  select round(avg(extract(epoch from t.called_at - t.enqueued_at) / 60)), count(*)
  from public.queue_tickets t join public.queues q on q.id = t.queue_id
  where t.facility_id = p_facility_id and q.serve_permission = p_serve_permission
    and t.called_at >= p_since and t.status <> 'CANCELLED'
$$;

-- Lits prêts à recevoir un patient : même règle que le tableau des lits (bed_board, « AVAILABLE »).
create or replace function app.dash_free_beds(p_facility_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select count(*)
  from public.beds b join public.rooms r on r.id = b.room_id and r.is_active
  where b.facility_id = p_facility_id and b.status = 'AVAILABLE'
    and not exists (select 1 from public.bed_assignments x where x.bed_id = b.id and x.status = 'ACTIVE')
    and not exists (select 1 from public.admissions a where a.reserved_bed_id = b.id)
$$;

-- Demandes d'hospitalisation : patients à installer dans un lit.
create or replace function app.dash_to_admit(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_task('to_admit', count(*), count(*) filter (where a.admission_type = 'URGENT'))
  from public.admissions a where a.facility_id = p_facility_id and a.status = 'REQUESTED'
$$;

-- Résultats validés que le prescripteur n'a pas encore lus : mêmes listes que « résultats à lire ».
create or replace function app.dash_results_to_read(p_facility_id uuid, p_user_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_array(
    (select app.dash_task('lab_results', count(*), count(*) filter (where o.priority = 'URGENT')) from public.lab_orders o
     where o.facility_id = p_facility_id and o.prescriber_id = p_user_id and o.status in ('PARTIAL', 'COMPLETED')
       and o.results_seen_at is null),
    (select app.dash_task('imaging_results', count(*), count(*) filter (where o.priority = 'URGENT')) from public.imaging_orders o
     where o.facility_id = p_facility_id and o.prescriber_id = p_user_id and o.status <> 'CANCELLED' and o.results_seen_at is null
       -- Un compte rendu annulé pour refaire l'examen (version > 1) est aussi à lire.
       and exists (select 1 from public.imaging_order_items i
                   where i.imaging_order_id = o.id and (i.status in ('VALIDATED', 'NOT_DONE') or i.version > 1))))
$$;

-- Consultations commencées par la personne et pas encore signées.
create or replace function app.dash_drafts(p_facility_id uuid, p_user_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_task('drafts', count(*), count(*) filter (where c.created_at < now() - interval '24 hours'),
                       (array_agg(c.id order by c.created_at))[1])
  from public.consultations c where c.facility_id = p_facility_id and c.doctor_id = p_user_id and c.status = 'DRAFT'
$$;

-- Soins d'hospitalisation oubliés : prévus depuis plus de 30 minutes (comme le plan de soins à l'écran) et
-- moins de 24 heures, pas notés, pour un patient présent et vivant.
-- L'écran montre un service à la fois : on donne la répartition, et le service du plus ancien retard.
create or replace function app.dash_overdue_cares(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_task('overdue_cares', sum(x.n)::bigint, sum(x.n)::bigint, (array_agg(x.service_id order by x.oldest))[1])
         || jsonb_build_object('split', coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'value', x.n) order by x.oldest), '[]'::jsonb))
  from (select a.service_id, s.name, count(*) as n, min(t.at) as oldest
        from public.care_orders o
        join public.admissions a on a.id = o.admission_id and a.status in ('ADMITTED', 'DISCHARGE_ORDERED')
        join public.services s on s.id = a.service_id
        join public.patients p on p.id = a.patient_id and p.status <> 'DECEASED'
        cross join lateral app.care_due_times(o, now() - interval '24 hours', now() - interval '30 minutes') t (at)
        where o.facility_id = p_facility_id and o.status = 'ACTIVE'
          and not exists (select 1 from public.care_performances c
                          where c.care_order_id = o.id and c.planned_at = t.at and c.status = 'RECORDED')
        group by 1, 2) x
$$;

-- -----------------------------------------------------------------------------
-- Un tableau de bord par profil
-- -----------------------------------------------------------------------------
create or replace function app.dashboard_agent_accueil(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  w     record;
  v_wait record;
begin
  select * into w from app.dash_periods(v_org);
  select * into v_wait from app.dash_waiting(p_facility_id);
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      (select app.dash_task('appointments_expected', count(*), count(*) filter (where a.starts_at < now()))
       from public.appointments a
       where a.facility_id = p_facility_id and a.starts_at >= w.day_start
         and a.starts_at < app.org_day_start(v_org, w.today + 1)
         and app.appointment_state(a) in ('SCHEDULED', 'CONFIRMED')),
      (select app.dash_task('appointments_to_confirm', count(*))
       from public.appointments a
       where a.facility_id = p_facility_id and a.starts_at >= app.org_day_start(v_org, w.today + 1)
         and a.starts_at < app.org_day_start(v_org, w.today + 2) and a.status = 'SCHEDULED'),
      (select app.dash_task('follow_ups', count(*), count(*) filter (where f.due_date < w.today))
       from public.follow_ups_to_book(p_facility_id) f)),
    'figures', jsonb_build_array(
      (select app.dash_figure('encounters_today', count(*) filter (where e.arrived_at >= w.day_start),
                              count(*) filter (where e.arrived_at < w.prev_day_end))
       from public.encounters e
       where e.facility_id = p_facility_id and e.status <> 'CANCELLED'
         and (e.arrived_at >= w.day_start or (e.arrived_at >= w.prev_day_start and e.arrived_at < w.prev_day_end))),
      (select app.dash_figure('new_patients_today', count(*) filter (where p.created_at >= w.day_start),
                              count(*) filter (where p.created_at < w.prev_day_end))
       from public.patients p
       where p.facility_id = p_facility_id
         and (p.created_at >= w.day_start or (p.created_at >= w.prev_day_start and p.created_at < w.prev_day_end))),
      app.dash_figure('longest_wait', v_wait.longest_minutes, null, v_wait.waiting),
      (select app.dash_figure('no_show_rate', round(100.0 * count(*) filter (where s.state = 'NO_SHOW') / nullif(count(*), 0)),
                              null, count(*))
       from public.appointments a cross join lateral (select app.appointment_state(a) as state) s
       where a.facility_id = p_facility_id and a.starts_at >= w.month_start and a.starts_at < now()
         and s.state in ('NO_SHOW', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED'))),
    'chart', (
      select jsonb_build_object('key', 'encounters_by_day', 'points',
                                jsonb_agg(jsonb_build_object('label', d.day, 'values', jsonb_build_array(coalesce(x.n, 0))) order by d.day))
      from (select w.today - n as day from generate_series(0, 13) n) d
      left join (select app.org_local(v_org, e.arrived_at)::date as day, count(*) as n
                 from public.encounters e
                 where e.facility_id = p_facility_id and e.status <> 'CANCELLED'
                   and e.arrived_at >= app.org_day_start(v_org, w.today - 13)
                 group by 1) x on x.day = d.day));
end;
$$;

create or replace function app.dashboard_aide_soignant(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  w     record;
  v_wait record;
  v_avg record;
begin
  select * into w from app.dash_periods(v_org);
  select * into v_wait from app.dash_waiting(p_facility_id, 'vitals.create');
  select * into v_avg from app.dash_average_wait(p_facility_id, 'vitals.create', w.day_start);
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      app.dash_task('vitals_waiting', v_wait.waiting, v_wait.urgent),
      app.dash_to_admit(p_facility_id),
      (select app.dash_task('beds_to_clean', count(*))
       from public.beds b join public.rooms r on r.id = b.room_id and r.is_active
       where b.facility_id = p_facility_id and b.status = 'CLEANING')),
    'figures', jsonb_build_array(
      (select app.dash_figure('my_vitals_today', count(*) filter (where v.recorded_at >= w.day_start),
                              count(*) filter (where v.recorded_at < w.prev_day_end))
       from public.vital_signs v
       where v.facility_id = p_facility_id and v.recorded_by = auth.uid() and v.status = 'ACTIVE'
         and (v.recorded_at >= w.day_start or (v.recorded_at >= w.prev_day_start and v.recorded_at < w.prev_day_end))),
      app.dash_figure('vitals_wait', v_avg.minutes, null, v_avg.cases),
      app.dash_figure('free_beds', app.dash_free_beds(p_facility_id))),
    'chart', (
      with e as (
        select extract(hour from app.org_local(v_org, x.arrived_at))::int as h, count(*) as n
        from public.encounters x
        where x.facility_id = p_facility_id and x.status <> 'CANCELLED' and x.arrived_at >= w.day_start
        group by 1)
      -- De 7 h à 18 h, élargi s'il y a eu des arrivées plus tôt ou plus tard.
      select jsonb_build_object('key', 'arrivals_by_hour', 'points',
                                jsonb_agg(jsonb_build_object('label', g.h, 'values', jsonb_build_array(coalesce(e.n, 0))) order by g.h))
      from generate_series(least(7, (select min(h) from e)), greatest(18, (select max(h) from e))) g (h)
      left join e on e.h = g.h));
end;
$$;

create or replace function app.dashboard_infirmier(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  w     record;
  v_days jsonb;
  v_done bigint;
  v_not_done bigint;
begin
  select * into w from app.dash_periods(v_org);
  -- Un soin « non fait » puis fait ne compte que comme fait (comme dans le plan de soins).
  select jsonb_agg(jsonb_build_object('label', d.day, 'values', jsonb_build_array(coalesce(x.done, 0), coalesce(x.not_done, 0))) order by d.day),
         coalesce(sum(x.done), 0), coalesce(sum(x.not_done), 0)
    into v_days, v_done, v_not_done
  from (select w.today - n as day from generate_series(0, 6) n) d
  left join (
    select app.org_local(v_org, c.performed_at)::date as day, count(*) filter (where c.outcome = 'DONE') as done,
           count(*) filter (where c.outcome = 'NOT_DONE') as not_done
    from public.care_performances c
    where c.facility_id = p_facility_id and c.status = 'RECORDED' and c.performed_at >= app.org_day_start(v_org, w.today - 6)
      and not (c.outcome = 'NOT_DONE' and exists (
                 select 1 from public.care_performances q
                 where q.care_order_id = c.care_order_id and q.planned_at = c.planned_at and q.status = 'RECORDED' and q.outcome = 'DONE'))
    group by 1) x on x.day = d.day;
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      (select app.dash_task('triage_waiting', count(*)) from public.emergency_visits v
       where v.facility_id = p_facility_id and v.status = 'WAITING' and v.triage_level is null),
      (select app.dash_task('emergency_cares', count(*))
       from public.emergency_cares c join public.emergency_visits v on v.id = c.visit_id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')
       where c.facility_id = p_facility_id and c.status = 'ORDERED'),
      app.dash_overdue_cares(p_facility_id),
      app.dash_to_admit(p_facility_id),
      (select app.dash_task('identity_pending', count(*)) from public.emergency_visits v
       where v.facility_id = p_facility_id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED') and v.identity_pending)),
    'figures', jsonb_build_array(
      (select app.dash_figure('inpatients', count(*)) from public.admissions a
       where a.facility_id = p_facility_id and a.status in ('ADMITTED', 'DISCHARGE_ORDERED')),
      app.dash_figure('free_beds', app.dash_free_beds(p_facility_id)),
      app.dash_figure('my_cares_today',
        (select count(*) from public.care_performances c
         where c.facility_id = p_facility_id and c.performed_by = auth.uid() and c.status = 'RECORDED' and c.outcome = 'DONE'
           and c.performed_at >= w.day_start)
        + (select count(*) from public.emergency_cares c
           where c.facility_id = p_facility_id and c.performed_by = auth.uid() and c.status = 'DONE' and c.performed_at >= w.day_start)),
      app.dash_figure('not_done_rate', round(100.0 * v_not_done / nullif(v_done + v_not_done, 0)), null, v_done + v_not_done)),
    'chart', jsonb_build_object('key', 'cares_by_day', 'points', v_days));
end;
$$;

create or replace function app.dashboard_caissier(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_wait record;
  v_session uuid;
  v_closed jsonb;
begin
  select * into v_wait from app.dash_waiting(p_facility_id, 'payment.create');
  select s.id into v_session from public.cash_sessions s
  where s.facility_id = p_facility_id and s.cashier_id = auth.uid() and s.status = 'OPEN'
  order by s.opened_at desc limit 1;
  -- L'écran « Caisse » ne montre ces listes qu'une fois la caisse ouverte.
  v_closed := jsonb_build_object('closed', v_session is null);
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      app.dash_task('cashier_waiting', v_wait.waiting, v_wait.urgent),
      -- Les listes de l'écran « Caisse » : urgences, laboratoire, radiologie, séjours, bloc, accouchements.
      app.dash_task('to_bill',
        (select count(*) from public.emergencies_to_bill(p_facility_id))
        + (select count(*) from public.lab_orders_to_bill(p_facility_id))
        + (select count(*) from public.imaging_orders_to_bill(p_facility_id))
        + (select count(*) from public.admissions_to_bill(p_facility_id))
        + (select count(*) from public.surgeries_to_bill(p_facility_id))
        + (select count(*) from public.deliveries_to_bill(p_facility_id))) || v_closed,
      app.dash_task('cash_payouts',
        (select count(*) from public.supplier_payments x where x.facility_id = p_facility_id and x.method = 'CASH' and x.status = 'TO_PAY')
        + (select count(*) from public.staff_payments x where x.facility_id = p_facility_id and x.method = 'CASH' and x.status = 'TO_PAY')) || v_closed),
    -- Caisse fermée : montants vides, l'écran dit « caisse fermée ».
    'figures', jsonb_build_array(
      (select app.dash_figure('session_collected', case when v_session is not null then coalesce(sum(p.amount), 0) end, null, count(p.id))
       from public.payments p where p.cash_session_id = v_session and p.status = 'COMPLETED'),
      app.dash_figure('session_expected_cash', case when v_session is not null then app.cash_session_expected_cash(v_session) end),
      (select app.dash_figure('waivers_pending', count(*)) from public.invoice_waivers v
       where v.facility_id = p_facility_id and v.status = 'REQUESTED')),
    'chart', (
      select jsonb_build_object('key', 'session_by_method', 'points',
                                coalesce(jsonb_agg(jsonb_build_object('label', x.name, 'values', jsonb_build_array(x.total))
                                                   order by x.total desc, x.name), '[]'::jsonb))
      from (select m.name, sum(p.amount) as total
            from public.payments p join public.payment_methods m on m.id = p.payment_method_id
            where p.cash_session_id = v_session and p.status = 'COMPLETED'
            group by m.name) x));
end;
$$;

create or replace function app.dashboard_medecin_generaliste(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  w     record;
  v_wait record;
  v_avg record;
begin
  select * into w from app.dash_periods(v_org);
  select * into v_wait from app.dash_waiting(p_facility_id, 'consultation.create');
  select * into v_avg from app.dash_average_wait(p_facility_id, 'consultation.create', w.day_start);
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      app.dash_task('consultation_waiting', v_wait.waiting, v_wait.urgent),
      (select app.dash_task('my_appointments', count(*))
       from public.appointments a
       where a.facility_id = p_facility_id and a.practitioner_id = auth.uid() and a.starts_at >= w.day_start
         and a.starts_at < app.org_day_start(v_org, w.today + 1)
         and app.appointment_state(a) in ('SCHEDULED', 'CONFIRMED', 'ARRIVED')),
      app.dash_drafts(p_facility_id, auth.uid())) || app.dash_results_to_read(p_facility_id, auth.uid()),
    'figures', (
      select jsonb_build_array(
        app.dash_figure('my_consultations_today', count(*) filter (where c.signed_at >= w.day_start),
                        count(*) filter (where c.signed_at >= w.prev_day_start and c.signed_at < w.prev_day_end)),
        app.dash_figure('my_consultations_month', count(*) filter (where c.signed_at >= w.month_start),
                        count(*) filter (where c.signed_at >= w.prev_month_start and c.signed_at < w.prev_month_end)))
      from public.consultations c
      where c.facility_id = p_facility_id and c.doctor_id = auth.uid() and c.status = 'SIGNED'
        and c.signed_at >= least(w.prev_month_start, w.prev_day_start))
      || jsonb_build_array(
        (select app.dash_figure('my_inpatients', count(*)) from public.admissions a
         where a.facility_id = p_facility_id and a.attending_doctor_id = auth.uid() and a.status in ('ADMITTED', 'DISCHARGE_ORDERED')),
        app.dash_figure('consultation_wait', v_avg.minutes, null, v_avg.cases)),
    'chart', (
      select jsonb_build_object('key', 'my_consultations_by_day', 'points',
                                jsonb_agg(jsonb_build_object('label', d.day, 'values', jsonb_build_array(coalesce(x.n, 0))) order by d.day))
      from (select w.today - n as day from generate_series(0, 13) n) d
      left join (select app.org_local(v_org, c.signed_at)::date as day, count(*) as n
                 from public.consultations c
                 where c.facility_id = p_facility_id and c.doctor_id = auth.uid() and c.status = 'SIGNED'
                   and c.signed_at >= app.org_day_start(v_org, w.today - 13)
                 group by 1) x on x.day = d.day));
end;
$$;

create or replace function app.dashboard_urgentiste(p_facility_id uuid)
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
    'tasks', jsonb_build_array(
      -- En retard : délai de sa couleur dépassé, compté depuis l'arrivée (comme le tableau des urgences).
      (select app.dash_task('emergency_waiting', coalesce(sum(x.n), 0)::bigint, coalesce(sum(x.late), 0)::bigint)
              || jsonb_build_object('levels', coalesce(jsonb_agg(jsonb_build_object('level', x.level, 'name', x.name, 'value', x.n)
                                                                 order by x.level nulls first), '[]'::jsonb))
       from (select v.triage_level as level, l.name, count(*) as n,
                    count(*) filter (where v.arrived_at + make_interval(mins => l.max_wait_minutes) < now()) as late
             from public.emergency_visits v
             left join public.emergency_triage_levels l on l.organization_id = v.organization_id and l.level = v.triage_level
             where v.facility_id = p_facility_id and v.status = 'WAITING'
             group by 1, 2) x),
      (select app.dash_task('verbal_orders', count(*), 0, (array_agg(c.visit_id order by c.ordered_at))[1]) from public.emergency_cares c
       where c.facility_id = p_facility_id and c.ordered_by = auth.uid() and c.verbal_status = 'PENDING' and c.status <> 'ENTERED_IN_ERROR'),
      app.dash_drafts(p_facility_id, auth.uid())) || app.dash_results_to_read(p_facility_id, auth.uid()),
    'figures', (
      select jsonb_build_array(
        app.dash_figure('emergencies_today', count(*) filter (where v.arrived_at >= w.day_start),
                        count(*) filter (where v.arrived_at >= w.prev_day_start and v.arrived_at < w.prev_day_end)),
        app.dash_figure('emergency_delay',
                        round(avg(extract(epoch from v.care_started_at - v.arrived_at) / 60) filter (where v.care_started_at >= w.day_start)),
                        null, count(*) filter (where v.care_started_at >= w.day_start)),
        app.dash_figure('observation', count(*) filter (where v.status = 'IN_CARE' and v.observation_since is not null)),
        app.dash_figure('left_unseen_month',
                        count(*) filter (where v.outcome = 'LEFT_WITHOUT_BEING_SEEN' and v.arrived_at >= w.month_start),
                        count(*) filter (where v.outcome = 'LEFT_WITHOUT_BEING_SEEN' and v.arrived_at >= w.prev_month_start
                                           and v.arrived_at < w.prev_month_end)))
      from public.emergency_visits v
      where v.facility_id = p_facility_id and v.status <> 'CANCELLED'
        and (v.arrived_at >= least(w.prev_month_start, w.prev_day_start) or v.status = 'IN_CARE')),
    'chart', (
      -- Les cinq couleurs, même à zéro, puis les patients jamais triés s'il y en a.
      select jsonb_build_object('key', 'emergencies_by_level', 'points',
                                coalesce(jsonb_agg(jsonb_build_object('label', x.name, 'level', x.level, 'values', jsonb_build_array(x.n))
                                                   order by x.level nulls last), '[]'::jsonb))
      from (select l.level, l.name, (select count(*) from public.emergency_visits v
                                     where v.facility_id = p_facility_id and v.status <> 'CANCELLED' and v.triage_level = l.level
                                       and v.arrived_at >= app.org_day_start(v_org, w.today - 6)) as n
            from public.emergency_triage_levels l where l.organization_id = v_org
            union all
            select null, null, count(*) from public.emergency_visits v
            where v.facility_id = p_facility_id and v.status <> 'CANCELLED' and v.triage_level is null
              and v.arrived_at >= app.org_day_start(v_org, w.today - 6)
            having count(*) > 0) x));
end;
$$;

-- -----------------------------------------------------------------------------
-- Ce que voit chaque agent relié à un dossier du personnel : son prochain service, ses congés.
-- -----------------------------------------------------------------------------
create or replace function app.dashboard_own(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'shift', (select jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at)
              from public.shifts s where s.employee_id = e.id and s.status = 'PLANNED' and s.ends_at > now()
              order by s.starts_at limit 1),
    'leave_days', app.leave_balance(e.id, app.org_today(e.organization_id)))
  from public.employees e
  where e.id = app.current_employee_id() and e.facility_id = p_facility_id
    and not app.is_gone(e.departure_date, e.organization_id)
$$;

-- -----------------------------------------------------------------------------
-- Point d'entrée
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
  v_built text[] := array['AGENT_ACCUEIL', 'AIDE_SOIGNANT', 'INFIRMIER', 'CAISSIER', 'MEDECIN_GENERALISTE', 'URGENTISTE'];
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
              else jsonb_build_object('tasks', '[]'::jsonb, 'figures', '[]'::jsonb, 'chart', null) end;
  return v_body || jsonb_build_object('role', v_role, 'roles', v_roles, 'own', app.dashboard_own(p_facility_id), 'computed_at', now());
end;
$$;
comment on function public.dashboard is
  'Tableau de bord du profil demandé, ou du premier profil de la personne : nombres seulement, jamais de nom de patient.';

-- -----------------------------------------------------------------------------
-- Droits : les aides ne s'appellent que depuis dashboard() (propriétaire).
-- -----------------------------------------------------------------------------
revoke all on function
  app.dash_task(text, bigint, bigint, uuid), app.dash_figure(text, numeric, numeric, bigint), app.dash_periods(uuid),
  app.dash_waiting(uuid, text), app.dash_average_wait(uuid, text, timestamptz), app.dash_free_beds(uuid),
  app.dash_to_admit(uuid), app.dash_results_to_read(uuid, uuid), app.dash_drafts(uuid, uuid), app.dash_overdue_cares(uuid),
  app.dashboard_agent_accueil(uuid), app.dashboard_aide_soignant(uuid), app.dashboard_infirmier(uuid),
  app.dashboard_caissier(uuid), app.dashboard_medecin_generaliste(uuid), app.dashboard_urgentiste(uuid),
  app.dashboard_own(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.dashboard(uuid, text) from public, anon, service_role;
grant execute on function public.dashboard(uuid, text) to authenticated;
