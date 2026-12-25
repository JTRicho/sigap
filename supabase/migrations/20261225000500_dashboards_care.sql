-- =============================================================================
-- Tableaux de bord par profil (2e tranche) : chirurgien, anesthésiste, sage-femme, gynécologue,
-- laborantin, radiologue, manipulateur en imagerie, pharmacien.
-- Mêmes règles et même forme que la 1re tranche (20261225000400_dashboards.sql).
-- =============================================================================

create index surgeries_surgeon_started_idx on public.surgeries (surgeon_id, patient_in_room_at) where patient_in_room_at is not null;
create index surgeries_anesthetist_started_idx on public.surgeries (anesthetist_id, patient_in_room_at) where patient_in_room_at is not null;
create index deliveries_facility_delivered_idx on public.deliveries (facility_id, delivered_at) where delivered_at is not null;
create index antenatal_visits_facility_visited_idx on public.antenatal_visits (facility_id, visited_at);
create index lab_order_items_facility_validated_idx on public.lab_order_items (facility_id, validated_at) where validated_at is not null;
create index lab_samples_facility_collected_idx on public.lab_samples (facility_id, collected_at);
create index imaging_performances_facility_performed_idx on public.imaging_performances (facility_id, performed_at);
create index imaging_reports_facility_validated_idx on public.imaging_reports (facility_id, validated_at) where validated_at is not null;

-- -----------------------------------------------------------------------------
-- Aides partagées
-- -----------------------------------------------------------------------------

-- Une journée de consultation : la file, mes rendez-vous du jour, mes consultations à signer.
create or replace function app.dash_consultation_tasks(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_array(
    (select app.dash_task('consultation_waiting', w.waiting, w.urgent) from app.dash_waiting(p_facility_id, 'consultation.create') w),
    (select app.dash_task('my_appointments', count(*))
     from public.appointments a
     where a.facility_id = p_facility_id and a.practitioner_id = auth.uid()
       and a.starts_at >= app.org_day_start(a.organization_id, app.org_today(a.organization_id))
       and a.starts_at < app.org_day_start(a.organization_id, app.org_today(a.organization_id) + 1)
       and app.appointment_state(a) in ('SCHEDULED', 'CONFIRMED', 'ARRIVED')),
    app.dash_drafts(p_facility_id, auth.uid()))
$$;

-- Pour un profil dont ce n'est pas le travail principal : rendez-vous du jour et consultations à signer, seulement s'il y en a.
create or replace function app.dash_own_consultations(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(t order by ord), '[]'::jsonb)
  from jsonb_array_elements(app.dash_consultation_tasks(p_facility_id)) with ordinality x (t, ord)
  where t ->> 'key' <> 'consultation_waiting' and (t ->> 'value')::int > 0
$$;

-- Femmes en salle de naissance qui n'ont pas encore accouché ; en alerte : grossesse à risque.
create or replace function app.dash_in_labor(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_task('in_labor', count(*), count(*) filter (where g.risk_level = 'HIGH'))
  from public.deliveries d join public.pregnancies g on g.id = d.pregnancy_id
  where d.facility_id = p_facility_id and d.status = 'IN_LABOR'
$$;

-- Césariennes du mois, sur les accouchements faits dans l'établissement (pas ceux à domicile ou en route).
create or replace function app.dash_cesarean_rate(p_facility_id uuid, p_since timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_figure('cesarean_rate', round(100.0 * count(*) filter (where d.delivery_mode = 'CESAREAN') / nullif(count(*), 0)), null, count(*))
  from public.deliveries d
  where d.facility_id = p_facility_id and d.status in ('DELIVERED', 'CLOSED') and d.place_of_birth = 'FACILITY' and d.delivered_at >= p_since
$$;

-- Accouchements par mois, 6 mois : voie basse, avec instruments, césarienne.
create or replace function app.dash_deliveries_chart(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with o as (
    select app.current_organization_id() as org, date_trunc('month', app.org_today(app.current_organization_id()))::date as this_month
  )
  select jsonb_build_object('key', 'deliveries_by_month', 'points',
    jsonb_agg(jsonb_build_object('label', m.month, 'values', jsonb_build_array(coalesce(x.vaginal, 0), coalesce(x.assisted, 0), coalesce(x.cesarean, 0)))
              order by m.month))
  from (select (o.this_month - make_interval(months => n))::date as month from o, generate_series(0, 5) n) m
  left join (select date_trunc('month', app.org_local(o.org, d.delivered_at))::date as month,
                    count(*) filter (where d.delivery_mode = 'VAGINAL') as vaginal,
                    count(*) filter (where d.delivery_mode = 'ASSISTED') as assisted,
                    count(*) filter (where d.delivery_mode = 'CESAREAN') as cesarean
             from o cross join public.deliveries d
             where d.facility_id = p_facility_id and d.status in ('DELIVERED', 'CLOSED') and d.place_of_birth = 'FACILITY'
               and d.delivered_at >= app.org_day_start(o.org, (o.this_month - interval '5 months')::date)
             group by 1) x on x.month = m.month
$$;

-- Examens d'imagerie réalisés par type d'appareil, 30 jours (les examens refaits ne comptent qu'une fois).
create or replace function app.dash_modality_chart(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('key', 'imaging_by_modality', 'points',
    coalesce(jsonb_agg(jsonb_build_object('label', x.modality, 'values', jsonb_build_array(x.n)) order by x.n desc, x.modality), '[]'::jsonb))
  from (select e.modality, count(*) as n
        from public.imaging_performances p
        join public.imaging_order_items i on i.id = p.imaging_order_item_id
        join public.imaging_exams e on e.id = i.imaging_exam_id
        where p.facility_id = p_facility_id and p.status = 'DONE'
          and p.performed_at >= app.org_day_start(p.organization_id, app.org_today(p.organization_id) - 29)
        group by e.modality) x
$$;

-- -----------------------------------------------------------------------------
-- Délais des profils de la 1re tranche : médiane au lieu de la moyenne, qu'un seul cas très long fausse.
-- -----------------------------------------------------------------------------
create or replace function app.dash_average_wait(p_facility_id uuid, p_serve_permission text, p_since timestamptz)
returns table (minutes numeric, cases bigint)
language sql
stable
set search_path = ''
as $$
  select round((percentile_cont(0.5) within group (order by extract(epoch from t.called_at - t.enqueued_at) / 60))::numeric), count(*)
  from public.queue_tickets t join public.queues q on q.id = t.queue_id
  where t.facility_id = p_facility_id and q.serve_permission = p_serve_permission
    and t.called_at >= p_since and t.status <> 'CANCELLED'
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
                        round((percentile_cont(0.5) within group (order by extract(epoch from v.care_started_at - v.arrived_at) / 60)
                               filter (where v.care_started_at >= w.day_start))::numeric),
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
-- Bloc opératoire
-- -----------------------------------------------------------------------------
-- Interventions du jour où je suis chirurgien ou anesthésiste, et celles encore en salle ou jamais commencées des jours
-- d'avant (ces dernières en alerte).
create or replace function app.dash_my_surgeries(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_task('my_surgeries_today', count(*),
                       count(*) filter (where s.status = 'SCHEDULED' and s.planned_start_at < app.org_day_start(s.organization_id, app.org_today(s.organization_id))))
  from public.surgeries s
  where s.facility_id = p_facility_id and auth.uid() in (s.surgeon_id, s.anesthetist_id)
    and (s.status = 'IN_PROGRESS'
         or (s.status = 'SCHEDULED' and s.planned_start_at < app.org_day_start(s.organization_id, app.org_today(s.organization_id) + 1)))
$$;

create or replace function app.dashboard_chirurgien(p_facility_id uuid)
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
      (select app.dash_task('surgeries_to_schedule', count(*), count(*) filter (where s.urgency <> 'ELECTIVE'))
       from public.surgeries s join public.patients p on p.id = s.patient_id and p.status <> 'DECEASED'
       where s.facility_id = p_facility_id and s.status = 'REQUESTED'),
      app.dash_my_surgeries(p_facility_id),
      (select app.dash_task('operative_reports', count(*), count(*) filter (where s.patient_out_room_at < now() - interval '24 hours'),
                            (array_agg(s.id order by s.patient_out_room_at))[1])
       from public.surgeries s
       where s.facility_id = p_facility_id and s.surgeon_id = auth.uid() and s.status = 'COMPLETED'
         and not exists (select 1 from public.operative_reports r where r.surgery_id = s.id and r.status = 'SIGNED')))
      || app.dash_results_to_read(p_facility_id, auth.uid()) || app.dash_own_consultations(p_facility_id),
    'figures', (
      -- Une intervention interrompue avant l'incision n'a pas eu lieu.
      select jsonb_build_array(
        app.dash_figure('my_surgeries_month', count(*) filter (where s.patient_in_room_at >= w.month_start),
                        count(*) filter (where s.patient_in_room_at < w.prev_month_end)),
        app.dash_figure('urgent_surgery_rate',
                        round(100.0 * count(*) filter (where s.patient_in_room_at >= w.month_start and s.urgency <> 'ELECTIVE')
                              / nullif(count(*) filter (where s.patient_in_room_at >= w.month_start), 0)),
                        null, count(*) filter (where s.patient_in_room_at >= w.month_start)),
        -- Sur les interventions programmées ce mois dont l'heure est passée ; une demande jamais programmée ne compte pas.
        (select app.dash_figure('cancelled_surgery_rate', round(100.0 * count(*) filter (where c.status = 'CANCELLED') / nullif(count(*), 0)), null, count(*))
         from public.surgeries c
         where c.facility_id = p_facility_id and c.surgeon_id = auth.uid() and c.planned_start_at >= w.month_start and c.planned_start_at <= now()),
        app.dash_figure('room_duration',
                        round((percentile_cont(0.5) within group (order by extract(epoch from s.patient_out_room_at - s.patient_in_room_at) / 60)
                               filter (where s.patient_in_room_at >= w.month_start))::numeric),
                        null, count(s.patient_out_room_at) filter (where s.patient_in_room_at >= w.month_start)))
      from public.surgeries s
      where s.facility_id = p_facility_id and s.surgeon_id = auth.uid() and s.patient_in_room_at >= w.prev_month_start
        and (s.aborted_reason is null or s.incision_at is not null)),
    'chart', (
      select jsonb_build_object('key', 'my_surgeries_by_week', 'points',
                                jsonb_agg(jsonb_build_object('label', k.week, 'values', jsonb_build_array(coalesce(x.elective, 0), coalesce(x.urgent, 0))) order by k.week))
      from (select date_trunc('week', w.today)::date - 7 * n as week from generate_series(0, 7) n) k
      left join (select date_trunc('week', app.org_local(v_org, s.patient_in_room_at))::date as week,
                        count(*) filter (where s.urgency = 'ELECTIVE') as elective, count(*) filter (where s.urgency <> 'ELECTIVE') as urgent
                 from public.surgeries s
                 where s.facility_id = p_facility_id and s.surgeon_id = auth.uid()
                   and (s.aborted_reason is null or s.incision_at is not null)
                   and s.patient_in_room_at >= app.org_day_start(v_org, date_trunc('week', w.today)::date - 49)
                 group by 1) x on x.week = k.week));
end;
$$;

create or replace function app.dashboard_anesthesiste(p_facility_id uuid)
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
      (select app.dash_task('assessments_to_do', count(*), count(*) filter (where s.urgency <> 'ELECTIVE'),
                            (array_agg(s.id order by array_position(array['EMERGENCY', 'URGENT', 'ELECTIVE'], s.urgency::text), s.planned_start_at nulls last, s.requested_at))[1])
       from public.surgeries s join public.patients p on p.id = s.patient_id and p.status <> 'DECEASED'
       where s.facility_id = p_facility_id and s.status in ('REQUESTED', 'SCHEDULED')
         and not exists (select 1 from public.anesthesia_assessments a where a.surgery_id = s.id)),
      -- Dernier avis « à revoir » ou « inapte » : l'intervention ne pourra pas commencer ; en alerte si elle est prévue d'ici demain.
      (select app.dash_task('not_fit', count(*), count(*) filter (where s.planned_start_at < app.org_day_start(v_org, w.today + 2)),
                            (array_agg(s.id order by s.planned_start_at nulls last, s.requested_at))[1])
       from public.surgeries s join public.patients p on p.id = s.patient_id and p.status <> 'DECEASED'
       cross join lateral (select a.decision from public.anesthesia_assessments a where a.surgery_id = s.id order by a.assessed_at desc limit 1) a
       where s.facility_id = p_facility_id and s.status in ('REQUESTED', 'SCHEDULED') and a.decision <> 'FIT'),
      app.dash_my_surgeries(p_facility_id),
      (select app.dash_task('anesthesia_records', count(*), count(*) filter (where s.patient_out_room_at < now() - interval '24 hours'),
                            (array_agg(s.id order by s.patient_out_room_at))[1])
       from public.surgeries s
       where s.facility_id = p_facility_id and s.anesthetist_id = auth.uid() and s.status = 'COMPLETED'
         and not exists (select 1 from public.anesthesia_records r where r.surgery_id = s.id and r.status = 'SIGNED')))
      || app.dash_results_to_read(p_facility_id, auth.uid()),
    'figures', jsonb_build_array(
      (select app.dash_figure('my_anesthesias_month', count(*) filter (where s.patient_in_room_at >= w.month_start),
                              count(*) filter (where s.patient_in_room_at < w.prev_month_end))
       from public.surgeries s
       where s.facility_id = p_facility_id and s.anesthetist_id = auth.uid() and s.patient_in_room_at >= w.prev_month_start
         and (s.aborted_reason is null or s.anesthesia_start_at is not null)),
      (select app.dash_figure('surgeries_next_week', count(*))
       from public.surgeries s
       where s.facility_id = p_facility_id and s.status = 'SCHEDULED' and s.planned_start_at >= app.org_day_start(v_org, w.today + 1)
         and s.planned_start_at < app.org_day_start(v_org, w.today + 8))),
    'chart', (
      select jsonb_build_object('key', 'surgeries_by_asa', 'points',
                                coalesce(jsonb_agg(jsonb_build_object('label', coalesce(x.asa_class::text, 'NONE'), 'values', jsonb_build_array(x.n)) order by x.asa_class), '[]'::jsonb))
      from (select a.asa_class, count(*) as n
            from public.surgeries s
            left join lateral (select a.asa_class from public.anesthesia_assessments a
                                where a.surgery_id = s.id and a.asa_class is not null order by a.assessed_at desc limit 1) a on true
            where s.facility_id = p_facility_id and s.patient_in_room_at >= app.org_day_start(v_org, (w.today - interval '3 months')::date)
              and (s.aborted_reason is null or s.incision_at is not null)
            group by a.asa_class) x));
end;
$$;

-- -----------------------------------------------------------------------------
-- Maternité
-- -----------------------------------------------------------------------------
create or replace function app.dashboard_sage_femme(p_facility_id uuid)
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
      app.dash_in_labor(p_facility_id),
      -- Date de la dernière visite faite, comme au tableau de la maternité ; une femme déjà en salle n'est plus attendue.
      (select app.dash_task('antenatal_late', count(*), count(*))
       from public.pregnancies g join public.patients p on p.id = g.patient_id and p.status <> 'DECEASED'
       cross join lateral (select v.next_visit_date from public.antenatal_visits v where v.pregnancy_id = g.id order by v.visit_number desc limit 1) v
       where g.facility_id = p_facility_id and g.status = 'ONGOING' and v.next_visit_date < w.today
         and not exists (select 1 from public.deliveries d where d.pregnancy_id = g.id and d.status = 'IN_LABOR')),
      (select app.dash_task('births_expected', count(*), count(*) filter (where g.expected_due_date < w.today))
       from public.pregnancies g join public.patients p on p.id = g.patient_id and p.status <> 'DECEASED'
       where g.facility_id = p_facility_id and g.status = 'ONGOING' and g.expected_due_date <= w.today + 14
         and not exists (select 1 from public.deliveries d where d.pregnancy_id = g.id and d.status = 'IN_LABOR')))
      || app.dash_results_to_read(p_facility_id, auth.uid()) || app.dash_own_consultations(p_facility_id),
    'figures', jsonb_build_array(
      (select app.dash_figure('deliveries_month', count(*) filter (where d.delivered_at >= w.month_start),
                              count(*) filter (where d.delivered_at < w.prev_month_end))
       from public.deliveries d
       where d.facility_id = p_facility_id and d.status in ('DELIVERED', 'CLOSED') and d.place_of_birth = 'FACILITY'
         and d.delivered_at >= w.prev_month_start),
      (select app.dash_figure('live_births_month', count(*))
       from public.newborns n join public.deliveries d on d.id = n.delivery_id
       where d.facility_id = p_facility_id and d.status in ('DELIVERED', 'CLOSED') and d.place_of_birth = 'FACILITY'
         and d.delivered_at >= w.month_start and n.outcome = 'LIVE_BIRTH'),
      (select app.dash_figure('pregnancies_followed', count(*), null, count(*) filter (where g.risk_level = 'HIGH'))
       from public.pregnancies g join public.patients p on p.id = g.patient_id and p.status <> 'DECEASED'
       where g.facility_id = p_facility_id and g.status = 'ONGOING'),
      app.dash_cesarean_rate(p_facility_id, w.month_start)),
    'chart', app.dash_deliveries_chart(p_facility_id));
end;
$$;

create or replace function app.dashboard_gynecologue(p_facility_id uuid)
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
    'tasks', app.dash_consultation_tasks(p_facility_id) || app.dash_in_labor(p_facility_id) || app.dash_results_to_read(p_facility_id, auth.uid()),
    'figures', jsonb_build_array(
      (select app.dash_figure('my_consultations_month', count(*) filter (where c.signed_at >= w.month_start),
                              count(*) filter (where c.signed_at < w.prev_month_end))
       from public.consultations c
       where c.facility_id = p_facility_id and c.doctor_id = auth.uid() and c.status = 'SIGNED' and c.signed_at >= w.prev_month_start),
      (select app.dash_figure('high_risk_pregnancies', count(*) filter (where g.risk_level = 'HIGH'), null, count(*))
       from public.pregnancies g join public.patients p on p.id = g.patient_id and p.status <> 'DECEASED'
       where g.facility_id = p_facility_id and g.status = 'ONGOING'),
      app.dash_cesarean_rate(p_facility_id, w.month_start),
      (select app.dash_figure('antenatal_visits_month', count(*) filter (where v.visited_at >= w.month_start),
                              count(*) filter (where v.visited_at < w.prev_month_end))
       from public.antenatal_visits v where v.facility_id = p_facility_id and v.visited_at >= w.prev_month_start)),
    'chart', app.dash_deliveries_chart(p_facility_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- Laboratoire et radiologie : les demandes sont comptées comme dans les listes de travail.
-- -----------------------------------------------------------------------------
create or replace function app.dashboard_laborantin(p_facility_id uuid)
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
        app.dash_task('lab_to_collect', count(*) filter (where o.pending_count > 0 and o.can_collect),
                      count(*) filter (where o.pending_count > 0 and o.can_collect and o.priority = 'URGENT')),
        app.dash_task('lab_to_enter', count(*) filter (where o.collected_count > 0),
                      count(*) filter (where o.collected_count > 0 and o.priority = 'URGENT')),
        app.dash_task('lab_to_validate', count(*) filter (where o.entered_count > 0),
                      count(*) filter (where o.entered_count > 0 and o.priority = 'URGENT')))
      from public.lab_worklist(p_facility_id) o),
    -- Un résultat corrigé ensuite n'est pas compté : sa date de validation est devenue celle de la correction.
    'figures', jsonb_build_array(
      (select app.dash_figure('lab_validated_today', count(*) filter (where i.validated_at >= w.day_start),
                              count(*) filter (where i.validated_at < w.prev_day_end))
       from public.lab_order_items i
       where i.facility_id = p_facility_id and i.status = 'VALIDATED' and i.version = 1
         and (i.validated_at >= w.day_start or (i.validated_at >= w.prev_day_start and i.validated_at < w.prev_day_end))),
      (select app.dash_figure('lab_delay', round((percentile_cont(0.5) within group (order by extract(epoch from i.validated_at - s.collected_at) / 60))::numeric), null, count(*))
       from public.lab_order_items i join public.lab_samples s on s.id = i.sample_id
       where i.facility_id = p_facility_id and i.status = 'VALIDATED' and i.version = 1
         and i.validated_at >= app.org_day_start(v_org, w.today - 6)),
      (select app.dash_figure('samples_rejected_rate', round(100.0 * count(*) filter (where s.status = 'REJECTED') / nullif(count(*), 0), 1), null, count(*))
       from public.lab_samples s where s.facility_id = p_facility_id and s.collected_at >= w.month_start),
      (select app.dash_figure('lab_critical_today', count(*))
       from public.lab_order_items i
       where i.facility_id = p_facility_id and i.status = 'VALIDATED' and i.validated_at >= w.day_start
         and exists (select 1 from public.lab_results r
                     where r.lab_order_item_id = i.id and r.version = i.version and r.flag in ('CRITICAL_LOW', 'CRITICAL_HIGH')))),
    'chart', (
      select jsonb_build_object('key', 'lab_validated_by_day', 'points',
                                jsonb_agg(jsonb_build_object('label', d.day, 'values', jsonb_build_array(coalesce(x.n, 0))) order by d.day))
      from (select w.today - n as day from generate_series(0, 13) n) d
      left join (select app.org_local(v_org, i.validated_at)::date as day, count(*) as n
                 from public.lab_order_items i
                 where i.facility_id = p_facility_id and i.status = 'VALIDATED' and i.version = 1
                   and i.validated_at >= app.org_day_start(v_org, w.today - 13)
                 group by 1) x on x.day = d.day));
end;
$$;

create or replace function app.dashboard_radiologue(p_facility_id uuid)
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
        app.dash_task('reports_to_write', count(*) filter (where x.performed), count(*) filter (where x.performed and x.priority = 'URGENT')),
        app.dash_task('reports_to_validate', count(*) filter (where x.reported), count(*) filter (where x.reported and x.priority = 'URGENT')))
      from (select o.id, o.priority, bool_or(i.status = 'PERFORMED') as performed, bool_or(i.status = 'REPORTED') as reported
            from public.imaging_order_items i join public.imaging_orders o on o.id = i.imaging_order_id and o.status <> 'CANCELLED'
            where i.facility_id = p_facility_id and i.status in ('PERFORMED', 'REPORTED')
            group by o.id) x),
    'figures', jsonb_build_array(
      -- Une correction n'est pas un compte rendu de plus ; après un examen refait, si.
      (select app.dash_figure('my_reports_month', count(*) filter (where r.validated_at >= w.month_start),
                              count(*) filter (where r.validated_at < w.prev_month_end))
       from public.imaging_reports r
       where r.facility_id = p_facility_id and r.validated_by = auth.uid() and r.validated_at >= w.prev_month_start
         and not exists (select 1 from public.imaging_reports n where n.performance_id = r.performance_id and n.version < r.version)),
      (select app.dash_figure('report_delay', round((percentile_cont(0.5) within group (order by extract(epoch from r.validated_at - p.performed_at) / 60))::numeric), null, count(*))
       from public.imaging_reports r join public.imaging_performances p on p.id = r.performance_id and p.status = 'DONE'
       where r.facility_id = p_facility_id and r.validated_at >= w.month_start
         and not exists (select 1 from public.imaging_reports n where n.performance_id = r.performance_id and n.version < r.version)),
      -- Un résultat grave est une alerte immédiate, pas un total du mois : on suit plutôt ce qui attend depuis longtemps.
      (select app.dash_figure('reports_waiting_long', count(*) filter (where p.performed_at < now() - interval '24 hours'), null, count(*))
       from public.imaging_order_items i
       join public.imaging_orders o on o.id = i.imaging_order_id and o.status <> 'CANCELLED'
       join public.imaging_performances p on p.id = i.performance_id
       where i.facility_id = p_facility_id and i.status in ('PERFORMED', 'REPORTED'))),
    'chart', app.dash_modality_chart(p_facility_id));
end;
$$;

create or replace function app.dashboard_manipulateur_radio(p_facility_id uuid)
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
        app.dash_task('imaging_to_perform', count(*) filter (where o.can_perform), count(*) filter (where o.can_perform and o.priority = 'URGENT')),
        app.dash_task('imaging_today', count(*) filter (where x.pending and x.today),
                      count(*) filter (where x.pending and x.today and o.scheduled_at < now())))
      from public.imaging_worklist(p_facility_id) o
      cross join lateral (select o.items @> '[{"status": "PENDING"}]'::jsonb as pending,
                                 coalesce(o.scheduled_at >= w.day_start and o.scheduled_at < app.org_day_start(v_org, w.today + 1), false) as today) x),
    'figures', (
      select jsonb_build_array(
        app.dash_figure('my_exams_today', count(*) filter (where p.performed_at >= w.day_start),
                        count(*) filter (where p.performed_at >= w.prev_day_start and p.performed_at < w.prev_day_end)),
        app.dash_figure('my_exams_month', count(*) filter (where p.performed_at >= w.month_start),
                        count(*) filter (where p.performed_at >= w.prev_month_start and p.performed_at < w.prev_month_end)))
      from public.imaging_performances p
      where p.facility_id = p_facility_id and p.performed_by = auth.uid() and p.status = 'DONE'
        and p.performed_at >= least(w.prev_month_start, w.prev_day_start))
      || jsonb_build_array(
        (select app.dash_figure('exams_to_redo', count(*))
         from public.imaging_order_items i join public.imaging_orders o on o.id = i.imaging_order_id and o.status <> 'CANCELLED'
         where i.facility_id = p_facility_id and i.status = 'PENDING'
           and exists (select 1 from public.imaging_performances p where p.imaging_order_item_id = i.id and p.status = 'REJECTED')),
        (select app.dash_figure('exams_not_done_rate', round(100.0 * n.missed / nullif(n.missed + d.done, 0)), null, n.missed + d.done)
         from (select count(*) as missed from public.imaging_order_items i
               where i.facility_id = p_facility_id and i.status = 'NOT_DONE' and i.not_done_at >= w.month_start) n,
              (select count(*) as done from public.imaging_performances p
               where p.facility_id = p_facility_id and p.status = 'DONE' and p.performed_at >= w.month_start) d)),
    'chart', app.dash_modality_chart(p_facility_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- Pharmacie : les nombres du tableau de bord du module (pharmacy_dashboard), mois en cours.
-- -----------------------------------------------------------------------------
create or replace function app.dashboard_pharmacien(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  w record;
  d record;
begin
  select * into w from app.dash_periods(app.current_organization_id());
  select * into d from public.pharmacy_dashboard(p_facility_id, date_trunc('month', w.today)::date, w.today);
  return jsonb_build_object(
    'tasks', (
      select jsonb_build_array(
        app.dash_task('requests_to_review', d.submitted_request_count, count(*) filter (where r.status = 'SUBMITTED')),
        app.dash_task('requests_to_serve', d.to_serve_request_count, count(*) filter (where r.status <> 'SUBMITTED')),
        app.dash_task('out_of_stock', d.out_of_stock_count, d.out_of_stock_count),
        app.dash_task('batches_expired', d.expired_batch_count, d.expired_batch_count),
        app.dash_task('batches_expiring', d.expiring_batch_count))
      from public.pharmacy_requests r
      where r.facility_id = p_facility_id and r.priority = 'URGENT' and r.status in ('SUBMITTED', 'APPROVED', 'PARTIALLY_SERVED')),
    'figures', jsonb_build_array(
      app.dash_figure('below_minimum', d.below_minimum_count, null, d.active_product_count),
      app.dash_figure('stock_value', d.stock_value),
      app.dash_figure('stock_loss_month', d.loss_value)),
    'chart', (
      -- Un service qui a plus rendu que reçu n'est pas une sortie.
      select jsonb_build_object('key', 'issues_by_service', 'points',
                                coalesce(jsonb_agg(jsonb_build_object('label', s ->> 'service_name', 'values', jsonb_build_array((s ->> 'value')::bigint))
                                                   order by (s ->> 'value')::bigint desc, s ->> 'service_name'), '[]'::jsonb))
      from jsonb_array_elements(d.service_issues) s where (s ->> 'value')::bigint > 0));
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
                           'LABORANTIN', 'RADIOLOGUE', 'MANIPULATEUR_RADIO', 'PHARMACIEN'];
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
              else jsonb_build_object('tasks', '[]'::jsonb, 'figures', '[]'::jsonb, 'chart', null) end;
  return v_body || jsonb_build_object('role', v_role, 'roles', v_roles, 'own', app.dashboard_own(p_facility_id), 'computed_at', now());
end;
$$;

revoke all on function
  app.dash_consultation_tasks(uuid), app.dash_own_consultations(uuid), app.dash_my_surgeries(uuid), app.dash_in_labor(uuid), app.dash_cesarean_rate(uuid, timestamptz),
  app.dash_deliveries_chart(uuid), app.dash_modality_chart(uuid),
  app.dashboard_chirurgien(uuid), app.dashboard_anesthesiste(uuid), app.dashboard_sage_femme(uuid), app.dashboard_gynecologue(uuid),
  app.dashboard_laborantin(uuid), app.dashboard_radiologue(uuid), app.dashboard_manipulateur_radio(uuid), app.dashboard_pharmacien(uuid)
  from public, anon, authenticated, service_role;
