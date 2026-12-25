-- Tableaux de bord (2e tranche) : bloc, maternité, laboratoire, radiologie, pharmacie.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(68);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.usr(p_n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p_n)::text)::uuid $$;
create function pg_temp.role() returns text language sql as $$ select public.dashboard(pg_temp.fac()) ->> 'role' $$;
create function pg_temp.task(p_key text) returns text language sql as $$
  select (t ->> 'value') || '/' || (t ->> 'alert') from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'tasks') t where t ->> 'key' = p_key
$$;
create function pg_temp.target(p_key text) returns text language sql as $$
  select t ->> 'target' from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'tasks') t where t ->> 'key' = p_key
$$;
create function pg_temp.fig(p_key text) returns text language sql as $$
  select coalesce(f ->> 'value', '-') || '/' || coalesce(f ->> 'previous', '-') || '/' || coalesce(f ->> 'base', '-')
  from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'figures') f where f ->> 'key' = p_key
$$;
-- Graphique : « libellé=valeurs », sans les points à zéro.
create function pg_temp.chart() returns text language sql as $$
  select string_agg((p ->> 'label') || '=' || (p ->> 'values'), ' ' order by ord)
  from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'chart' -> 'points') with ordinality x (p, ord)
  where p -> 'values' not in ('[0]'::jsonb, '[0, 0, 0]'::jsonb)
$$;
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select is((select count(*)::int from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like 'dash%'
             and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
                  or has_function_privilege('service_role', p.oid, 'execute'))), 0, 'aucune fonction interne ouverte');

-- Données : écrites directement (sans déclencheurs) pour choisir les heures --------------------------------
set local session_replication_role = replica;
-- « Ce mois » = maintenant ; « le mois passé, avant la même date » = son premier instant.
create temp table t as
  select w.*, app.org_today(pg_temp.org()) as day, w.prev_month_start as last_month, w.month_start - interval '1 second' as end_last_month,
         app.org_local(pg_temp.org(), w.prev_month_start)::date as last_month_day, app.org_local(pg_temp.org(), w.month_start)::date as month_day,
         w.prev_month_start >= app.org_day_start(pg_temp.org(), date_trunc('week', w.today)::date - 49) as last_month_in_chart
  from app.dash_periods(pg_temp.org()) w;
create temp table x (k text primary key, id uuid not null default gen_random_uuid());
insert into x (k) select unnest(array['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 'g1', 'g2', 'g3', 'g4', 'g5', 'd1', 'd2', 'd3', 'd4', 'd5', 'l1', 'l2', 'l3', 'l4',
                                      'i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7', 'i8', 'q1', 'q3', 'q4', 'q5', 'q6', 'q7']);
grant select on t, x to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from x where k = p $$;
create temp table pa as select id from public.patients order by last_name limit 1;

-- Bloc. s1 demande urgente ; s2, s3 programmées (moi aujourd'hui ; confrère dans 3 jours) ; s4 sortie il y a 2 jours, compte rendu en brouillon ;
-- s5 sortie il y a 1 h, tout signé ; s6 close le mois passé ; s7 annulée ; s8 close par un confrère ; s9 programmée dans 10 jours ;
-- s10 interrompue avant l'incision ; s11 programmée hier, jamais commencée.
insert into public.surgeries (id, organization_id, facility_id, patient_id, surgery_number, procedure_id, indication, urgency, status, requested_by, operating_room_id,
                              planned_start_at, planned_duration_minutes, surgeon_id, anesthetist_id, scheduled_by, scheduled_at, patient_in_room_at, closure_at, incision_at,
                              patient_out_room_at, aborted_reason, outcome_destination, closed_at, cancel_reason, cancelled_at, cancelled_by)
select pg_temp.id(v.k), pg_temp.org(), pg_temp.fac(), pa.id, 'T-' || v.k, gen_random_uuid(), 'Test', v.urg, v.st, pg_temp.usr(6), gen_random_uuid(),
       v.plan, 60, pg_temp.usr(v.srg), pg_temp.usr(7), pg_temp.usr(6), now(), v.a, case when v.k <> 's10' then v.b end, case when v.k <> 's10' then v.a end, v.b, case when v.k = 's10' then 'Test' end,
       case when v.b is not null then 'WARD' end,
       case when v.st = 'CLOSED' then v.b end, case when v.st = 'CANCELLED' then 'Test' end, case when v.st = 'CANCELLED' then now() end,
       case when v.st = 'CANCELLED' then pg_temp.usr(6) end
from pa, t cross join lateral (values
  ('s1', 'URGENT', 'REQUESTED', 6, null::timestamptz, null::timestamptz, null::timestamptz),
  ('s2', 'ELECTIVE', 'SCHEDULED', 6, t.day_start, null, null),
  ('s3', 'ELECTIVE', 'SCHEDULED', 9, now() + interval '3 days', null, null),
  ('s4', 'EMERGENCY', 'COMPLETED', 6, now(), now() - interval '2 days 30 minutes', now() - interval '2 days'),
  ('s5', 'ELECTIVE', 'COMPLETED', 6, now(), now() - interval '2 hours', now() - interval '30 minutes'),
  ('s6', 'ELECTIVE', 'CLOSED', 6, t.last_month, t.last_month, t.last_month + interval '1 hour'),
  ('s7', 'ELECTIVE', 'CANCELLED', 6, now(), null, null),
  ('s8', 'ELECTIVE', 'CLOSED', 9, now(), now() - interval '1 hour', now()),
  ('s9', 'ELECTIVE', 'SCHEDULED', 9, now() + interval '10 days', null, null),
  ('s10', 'ELECTIVE', 'CLOSED', 6, now(), now() - interval '10 minutes', now()),
  ('s11', 'ELECTIVE', 'SCHEDULED', 6, t.day_start - interval '1 hour', null, null)) v (k, urg, st, srg, plan, a, b);
insert into public.operative_reports (organization_id, facility_id, surgery_id, surgeon_id, procedure_performed, technique, status, signed_at, signed_by)
select pg_temp.org(), pg_temp.fac(), pg_temp.id(v.k), pg_temp.usr(6), 'x', 'x', v.st, case when v.st = 'SIGNED' then now() end, case when v.st = 'SIGNED' then pg_temp.usr(6) end
from (values ('s4', 'DRAFT'), ('s5', 'SIGNED')) v (k, st);
insert into public.anesthesia_records (organization_id, facility_id, surgery_id, anesthetist_id, status, signed_at, signed_by)
select pg_temp.org(), pg_temp.fac(), pg_temp.id('s5'), pg_temp.usr(7), 'SIGNED', now(), pg_temp.usr(7);
-- Avis : s2 inapte puis apte, s3 à revoir, s11 inapte, s4 et s5 classes 3 et 1, s10 classe 4.
insert into public.anesthesia_assessments (organization_id, facility_id, surgery_id, anesthetist_id, assessed_at, asa_class, fasting_confirmed, decision, decision_notes)
select pg_temp.org(), pg_temp.fac(), pg_temp.id(v.k), pg_temp.usr(7), v.at, v.asa, true, v.d, 'x'
from (values ('s2', now() - interval '2 days', 2, 'UNFIT'), ('s2', now(), 2, 'FIT'), ('s3', now(), 2, 'DEFERRED'),
             ('s11', now(), 2, 'UNFIT'), ('s10', now(), 4, 'FIT'), ('s4', now() - interval '3 days', 3, 'FIT'), ('s5', now() - interval '3 days', 1, 'FIT')) v (k, at, asa, d);

insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id, status)
select pg_temp.org(), pg_temp.fac(), pa.id, gen_random_uuid(), 'T-1', pg_temp.usr(6), 'DRAFT' from pa;

-- Maternité. g1 en travail, à risque (visite dépassée non comptée) ; g2 visite dépassée puis nouvelle date à venir, terme dans 5 jours ;
-- g3 visite dépassée, terme dépassé ; g4 terminée ;
-- g5 comme g3, patiente décédée.
update public.patients set status = 'DECEASED' where id = (select id from public.patients order by last_name offset 4 limit 1);
insert into public.pregnancies (id, organization_id, facility_id, patient_id, pregnancy_number, expected_due_date, risk_level, status, referent_id, registered_by)
select pg_temp.id(v.k), pg_temp.org(), pg_temp.fac(), (select id from public.patients order by last_name offset substr(v.k, 2)::int - 1 limit 1), 'T-' || v.k, t.day + v.due, v.risk, v.st, pg_temp.usr(8), pg_temp.usr(8)
from t, (values ('g1', 0, 'HIGH', 'ONGOING'), ('g2', 5, 'LOW', 'ONGOING'), ('g3', -1, 'HIGH', 'ONGOING'), ('g4', -1, 'LOW', 'DELIVERED'), ('g5', -1, 'LOW', 'ONGOING')) v (k, due, risk, st);
insert into public.antenatal_visits (organization_id, facility_id, pregnancy_id, patient_id, visit_number, visited_at, next_visit_date, author_id)
select pg_temp.org(), pg_temp.fac(), pg_temp.id(v.k), gen_random_uuid(), v.n, v.at, t.day + v.nxt, pg_temp.usr(8)
from t cross join lateral (values ('g1', 1, t.last_month, -2), ('g2', 1, t.last_month, -9), ('g2', 2, now(), 7), ('g3', 1, now(), -3), ('g5', 1, t.last_month, -3)) v (k, n, at, nxt);
insert into public.deliveries (id, organization_id, facility_id, pregnancy_id, patient_id, delivery_number, status, admitted_at, admitted_by, delivered_at, place_of_birth,
                               gestational_age_weeks, delivery_mode, surgery_id, delivered_by, recorded_at, discharged_at, discharge_destination, discharged_by)
select pg_temp.id(v.k), pg_temp.org(), pg_temp.fac(), case when v.k = 'd1' then pg_temp.id('g1') else gen_random_uuid() end, gen_random_uuid(), 'T-' || v.k, v.st,
       coalesce(v.at, now()), pg_temp.usr(8), v.at, v.place, case when v.at is not null then 39 end, v.mode, case when v.mode = 'CESAREAN' then gen_random_uuid() end,
       case when v.at is not null then pg_temp.usr(8) end, v.at, case when v.st = 'CLOSED' then v.at end, case when v.st = 'CLOSED' then 'HOME' end,
       case when v.st = 'CLOSED' then pg_temp.usr(8) end
from t cross join lateral (values ('d1', 'IN_LABOR', null::timestamptz, null, null), ('d2', 'DELIVERED', now(), 'FACILITY', 'VAGINAL'),
                                  ('d3', 'CLOSED', now(), 'FACILITY', 'CESAREAN'), ('d4', 'DELIVERED', now(), 'HOME', 'VAGINAL'),
                                  ('d5', 'CLOSED', t.last_month, 'FACILITY', 'ASSISTED')) v (k, st, at, place, mode);
insert into public.newborns (organization_id, facility_id, delivery_id, patient_id, birth_order, born_at, sex, outcome, stillbirth_type)
select pg_temp.org(), pg_temp.fac(), pg_temp.id(v.k), case when v.o = 'LIVE_BIRTH' then gen_random_uuid() end, v.n, now(), 'F', v.o, case when v.o <> 'LIVE_BIRTH' then 'FRESH' end
from (values ('d2', 1, 'LIVE_BIRTH'), ('d2', 2, 'LIVE_BIRTH'), ('d3', 1, 'STILLBIRTH'), ('d4', 1, 'LIVE_BIRTH')) v (k, n, o);

-- Laboratoire. l1 urgente à prélever ; l2 pas payée, pas urgente ; l3 à saisir et à valider ; l4 validée (3 examens : corrigé, critique, normal).
insert into public.lab_orders (id, organization_id, facility_id, patient_id, order_number, prescriber_id, priority, status, completed_at)
select pg_temp.id(v.k), pg_temp.org(), pg_temp.fac(), pa.id, 'T-' || v.k, pg_temp.usr(v.u), v.pr, v.st, case when v.st = 'COMPLETED' then now() end
from pa, (values ('l1', 5, 'URGENT', 'REQUESTED'), ('l2', 5, 'ROUTINE', 'REQUESTED'), ('l3', 5, 'ROUTINE', 'IN_PROGRESS'), ('l4', 6, 'ROUTINE', 'COMPLETED')) v (k, u, pr, st);
insert into public.lab_samples (id, organization_id, facility_id, lab_order_id, sample_number, sample_type, collected_at, collected_by, status, rejected_at, rejected_by, reject_reason)
select v.id, pg_temp.org(), pg_temp.fac(), pg_temp.id('l4'), 'T-' || v.n, 'URINE', now() - interval '45 minutes', pg_temp.usr(14), v.st, v.rej,
       case when v.rej is not null then pg_temp.usr(14) end, case when v.rej is not null then 'Test' end
from t cross join lateral (values (pg_temp.id('d1'), 1, 'COLLECTED', null::timestamptz), (gen_random_uuid(), 2, 'REJECTED', now()), (gen_random_uuid(), 3, 'REJECTED', t.last_month),
                                  (gen_random_uuid(), 4, 'REJECTED', t.end_last_month)) v (id, n, st, rej);
insert into public.lab_order_items (id, organization_id, facility_id, lab_order_id, lab_test_id, status, sample_id, version, entered_at, entered_by, validated_at, validated_by, correction_reason)
select coalesce(v.id, gen_random_uuid()), pg_temp.org(), pg_temp.fac(), pg_temp.id(v.k), gen_random_uuid(), v.st, case when v.st <> 'PENDING' then pg_temp.id('d1') end, v.ver,
       case when v.st in ('ENTERED', 'VALIDATED') then now() end, case when v.st in ('ENTERED', 'VALIDATED') then pg_temp.usr(14) end, v.val,
       case when v.val is not null then pg_temp.usr(14) end, case when v.ver > 1 then 'Test' end
from (values (null::uuid, 'l1', 'PENDING', 1, null::timestamptz), (null, 'l2', 'PENDING', 1, null), (null, 'l3', 'COLLECTED', 1, null), (null, 'l3', 'ENTERED', 1, null),
             (pg_temp.id('i1'), 'l4', 'VALIDATED', 2, now()), (pg_temp.id('i2'), 'l4', 'VALIDATED', 1, now()), (null, 'l4', 'VALIDATED', 1, now() - interval '7 days 1 second')) v (id, k, st, ver, val);
-- Critique en première version, normal après correction : ne compte plus. L'autre est critique.
insert into public.lab_results (organization_id, facility_id, lab_order_item_id, parameter_id, version, value_numeric, flag, entered_by)
select pg_temp.org(), pg_temp.fac(), pg_temp.id(v.k), gen_random_uuid(), v.ver, 1, v.f, pg_temp.usr(14)
from (values ('i1', 1, 'CRITICAL_HIGH'), ('i1', 2, 'NORMAL'), ('i2', 1, 'CRITICAL_LOW')) v (k, ver, f);

-- Radiologie : une demande par examen. i1 urgente à réaliser, à refaire ; i2 pas payée, rendez-vous passé aujourd'hui ; i3 urgente, compte rendu à écrire ;
-- i4 brouillon ; i5 validée, puis corrigée ; i6 non réalisée ; i7 demande annulée ;
-- i8 examen refait après un premier compte rendu validé. Le compte rendu grave de i1 est annulé (examen à refaire).
insert into public.imaging_orders (id, organization_id, facility_id, patient_id, order_number, prescriber_id, clinical_info, priority, status, scheduled_at, completed_at,
                                   cancelled_at, cancelled_by, cancel_reason)
select pg_temp.id(v.k), pg_temp.org(), pg_temp.fac(), pa.id, 'T-' || v.k, pg_temp.usr(5), 'Test', v.pr, v.st, v.at, case when v.st = 'COMPLETED' then now() end,
       case when v.st = 'CANCELLED' then now() end, case when v.st = 'CANCELLED' then pg_temp.usr(5) end, case when v.st = 'CANCELLED' then 'Test' end
from pa, t cross join lateral (values ('i1', 'URGENT', 'REQUESTED', null::timestamptz), ('i2', 'ROUTINE', 'REQUESTED', t.day_start), ('i3', 'URGENT', 'IN_PROGRESS', null),
                                      ('i4', 'ROUTINE', 'IN_PROGRESS', null), ('i5', 'ROUTINE', 'COMPLETED', null), ('i6', 'ROUTINE', 'COMPLETED', null),
                                      ('i7', 'URGENT', 'CANCELLED', null), ('i8', 'ROUTINE', 'COMPLETED', null)) v (k, pr, st, at);
insert into public.imaging_order_items (id, organization_id, facility_id, imaging_order_id, imaging_exam_id, status, performance_id, version, not_done_reason, not_done_at, not_done_by)
select pg_temp.id(v.k), pg_temp.org(), pg_temp.fac(), pg_temp.id(v.k), (select id from public.imaging_exams where modality = v.m order by code limit 1), v.st,
       case when v.st in ('PERFORMED', 'REPORTED', 'VALIDATED') then pg_temp.id(v.perf) end, v.ver, case when v.st = 'NOT_DONE' then 'Test' end,
       case when v.st = 'NOT_DONE' then now() end, case when v.st = 'NOT_DONE' then pg_temp.usr(19) end
from (values ('i1', 'XRAY', 'PENDING', null, 1), ('i2', 'XRAY', 'PENDING', null, 1), ('i3', 'XRAY', 'PERFORMED', 'q3', 1), ('i4', 'XRAY', 'REPORTED', 'q4', 1),
             ('i5', 'ULTRASOUND', 'VALIDATED', 'q5', 2), ('i6', 'XRAY', 'NOT_DONE', null, 1), ('i7', 'XRAY', 'PENDING', null, 1), ('i8', 'CT', 'VALIDATED', 'q7', 2)) v (k, m, st, perf, ver);
insert into public.imaging_performances (id, organization_id, facility_id, imaging_order_item_id, performed_at, performed_by, status, rejected_at, rejected_by, reject_reason)
select pg_temp.id(v.k), pg_temp.org(), pg_temp.fac(), pg_temp.id(v.i), v.at, pg_temp.usr(v.u), v.st, case when v.st = 'REJECTED' then now() end,
       case when v.st = 'REJECTED' then pg_temp.usr(18) end, case when v.st = 'REJECTED' then 'Test' end
from (values ('q1', 'i1', 19, 'REJECTED', now()), ('q3', 'i3', 19, 'DONE', now()), ('q4', 'i4', 19, 'DONE', now() - interval '7 days 1 second'),
             ('q5', 'i5', 18, 'DONE', now() - interval '20 minutes'), ('q6', 'i8', 18, 'REJECTED', now() - interval '5 hours'),
             ('q7', 'i8', 18, 'DONE', now() - interval '20 minutes')) v (k, i, u, st, at);
insert into public.imaging_reports (organization_id, facility_id, imaging_order_item_id, performance_id, version, findings, conclusion, is_critical, critical_notice,
                                    correction_reason, written_by, validated_at, validated_by)
select pg_temp.org(), pg_temp.fac(), pg_temp.id(v.i), pg_temp.id(v.q), v.ver, 'x', 'x', v.crit, case when v.crit then 'Appelé' end, case when v.ver > 1 then 'Test' end,
       pg_temp.usr(18), v.val, case when v.val is not null then pg_temp.usr(18) end
from (values ('i4', 'q4', 1, false, null::timestamptz), ('i5', 'q5', 1, false, now()), ('i5', 'q5', 2, true, now()), ('i1', 'q1', 1, true, now()),
             ('i8', 'q6', 1, false, now()), ('i8', 'q7', 2, false, now())) v (i, q, ver, crit, val);

-- Pharmacie : 2 demandes à examiner dont 1 urgente, 1 à remettre, 1 servie.
insert into public.pharmacy_requests (organization_id, facility_id, request_number, service_id, requested_by, reason, priority, status, reviewed_by, reviewed_at)
select pg_temp.org(), pg_temp.fac(), 'T-' || v.n, (select id from public.services where code = 'HMED'), pg_temp.usr(16), 'Test', v.pr, v.st,
       case when v.st <> 'SUBMITTED' then pg_temp.usr(15) end, case when v.st <> 'SUBMITTED' then now() end
from (values (1, 'URGENT', 'SUBMITTED'), (2, 'NORMAL', 'SUBMITTED'), (3, 'NORMAL', 'APPROVED'), (4, 'URGENT', 'SERVED')) v (n, pr, st);
set local session_replication_role = origin;

set local role authenticated;
-- Chirurgien -----------------------------------------------------------------------
select pg_temp.login(6);
select is(pg_temp.role(), 'CHIRURGIEN', 'profil chirurgien');
select is(pg_temp.task('surgeries_to_schedule'), '1/1', '1 demande à programmer, urgente');
select is(pg_temp.task('my_surgeries_today'), '2/1', 'mes interventions : 1 aujourd''hui et 1 d''hier jamais commencée, sans celles des confrères');
select is(pg_temp.task('drafts'), '1/0', '1 consultation à signer');
select is(pg_temp.task('my_appointments'), null, 'aucun rendez-vous : pas de carte');
select is(pg_temp.task('operative_reports'), '1/1', '1 compte rendu à signer, depuis plus de 24 h ; le signé ne compte pas');
select is(pg_temp.target('operative_reports'), (select id::text from x where k = 's4'), 'le lien ouvre cette intervention');
select is(pg_temp.task('lab_results'), '1/0', '1 résultat à lire');
select matches(pg_temp.fig('cancelled_surgery_rate'), '^(100|50|33|25|20|17)/-/[1-6]$', '1 annulée, sur mes interventions programmées du mois');
select ok(pg_temp.fig('my_surgeries_month') in ('2/1/-', '1/1/-', '1/2/-', '0/3/-'), 'mes interventions du mois, comparées au mois passé');
select matches(pg_temp.fig('room_duration'), '^(60|90|30|-)/-/[012]$', 'durée médiane en salle');
select is((select (sum((p -> 'values' ->> 0)::int) * 10 + sum((p -> 'values' ->> 1)::int))::int from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'chart' -> 'points') p),
          (select (1 + last_month_in_chart::int) * 10 + 1 from t),
          'graphique : mes interventions des 8 semaines, programmées puis urgentes, sans l''annulée ni celle du confrère');
select is(jsonb_array_length(public.dashboard(pg_temp.fac()) -> 'chart' -> 'points'), 8, '8 semaines');

-- Anesthésiste ---------------------------------------------------------------------
select pg_temp.login(7);
select is(pg_temp.role(), 'ANESTHESISTE', 'profil anesthésiste');
select is(pg_temp.task('assessments_to_do'), '2/1', '2 consultations d''anesthésie à faire, dont 1 urgente');
select is(pg_temp.target('assessments_to_do'), (select id::text from x where k = 's1'), 'le lien ouvre l''urgente, même sans date');
select is(pg_temp.task('my_surgeries_today'), '2/1', 'aujourd''hui, hier jamais commencée');
select is(pg_temp.task('lab_results'), '0/0', 'ses résultats à lire');
select is(pg_temp.task('anesthesia_records'), '1/1', '1 feuille à signer');
select is(pg_temp.target('anesthesia_records'), (select id::text from x where k = 's4'), 'le lien ouvre cette intervention');
select is(pg_temp.task('not_fit'), '2/1', '2 patients à revoir ou inaptes, dont 1 prévu d''ici demain ; inapte puis apte ne compte plus');
select is(pg_temp.target('not_fit'), (select id::text from x where k = 's11'), 'le lien ouvre le plus proche');
select is(pg_temp.fig('surgeries_next_week'), '1/-/-', '1 intervention dans les 7 jours');
select is(pg_temp.chart(), '1=[1] 3=[1] NONE=[2]', 'graphique par classe ASA ; sans classe à part ; l''interrompue ne compte pas');

-- Sage-femme -----------------------------------------------------------------------
select pg_temp.login(8);
select is(pg_temp.role(), 'SAGE_FEMME', 'profil sage-femme');
select is(pg_temp.task('in_labor'), '1/1', '1 femme en travail, à risque');
select is(pg_temp.task('antenatal_late'), '1/1', '1 visite en retard : la dernière date compte, pas la femme en salle');
select is(pg_temp.task('births_expected'), '2/1', '2 accouchements prévus, 1 terme dépassé');
select is(pg_temp.fig('deliveries_month'), '2/1/-', '2 accouchements ici, 1 le mois passé ; à domicile non compté');
select is(pg_temp.fig('live_births_month'), '2/-/-', '2 naissances vivantes (jumeaux) ; mort-né non compté');
select is(pg_temp.fig('pregnancies_followed'), '3/-/2', '3 grossesses suivies, 2 à risque');
select is(pg_temp.fig('cesarean_rate'), '50/-/2', '1 césarienne sur 2');
select is(pg_temp.chart(), (select last_month_day || '=[0, 1, 0] ' || month_day || '=[1, 0, 1]' from t), 'graphique par mode et par mois');

-- Gynécologue ----------------------------------------------------------------------
select pg_temp.login(10);
select is(pg_temp.role(), 'GYNECOLOGUE', 'profil gynécologue');
select is(pg_temp.task('in_labor'), '1/1', '1 femme en travail');
select is(pg_temp.task('drafts'), '0/0', 'aucune consultation à signer');
select is(pg_temp.task('consultation_waiting'), '0/0', 'personne n''attend');
select is(pg_temp.fig('high_risk_pregnancies'), '2/-/3', '2 grossesses à risque sur 3');
select is(pg_temp.fig('antenatal_visits_month'), '2/3/-', '2 visites ce mois, 3 le mois passé');
select is(pg_temp.fig('cesarean_rate'), '50/-/2', 'mêmes césariennes');

-- Laborantin -----------------------------------------------------------------------
select pg_temp.login(14);
select is(pg_temp.role(), 'LABORANTIN', 'profil laborantin');
select is(pg_temp.task('lab_to_collect'), '1/1', '1 demande à prélever, urgente ; la non payée attend');
select is(pg_temp.task('lab_to_enter'), '1/0', '1 demande à saisir');
select is(pg_temp.task('lab_to_validate'), '1/0', '1 demande à valider');
select is(pg_temp.fig('lab_validated_today'), '1/1/-', '1 examen validé (le corrigé ne compte pas), 1 la semaine passée');
select is(pg_temp.fig('lab_delay'), '45/-/1', 'délai médian, sans l''examen corrigé');
select matches(pg_temp.fig('samples_rejected_rate'), '^(75|100)\.0/-/[34]$', 'part de prélèvements refusés');
select is(pg_temp.fig('lab_critical_today'), '1/-/-', '1 résultat critique ; corrigé en normal, il ne compte plus');

-- Radiologue -----------------------------------------------------------------------
select pg_temp.login(18);
select is(pg_temp.role(), 'RADIOLOGUE', 'profil radiologue');
select is(pg_temp.task('reports_to_write'), '1/1', '1 compte rendu à écrire, urgent');
select is(pg_temp.task('reports_to_validate'), '1/0', '1 brouillon à valider');
select is(pg_temp.fig('my_reports_month'), '4/0/-', '4 comptes rendus : la correction ne compte pas, celui de l''examen refait oui');
select is(pg_temp.fig('report_delay'), '20/-/2', 'délai entre examen et compte rendu, sans les examens refaits');
select is(pg_temp.fig('reports_waiting_long'), '1/-/2', '1 compte rendu attend depuis plus de 24 h, sur 2');
select is(pg_temp.chart(), 'XRAY=[2] CT=[1] ULTRASOUND=[1]', 'graphique par appareil, sans les examens refusés');

-- Manipulateur ---------------------------------------------------------------------
select pg_temp.login(19);
select is(pg_temp.role(), 'MANIPULATEUR_RADIO', 'profil manipulateur');
select is(pg_temp.task('imaging_to_perform'), '1/1', '1 demande à réaliser, urgente ; la non payée attend');
select is(pg_temp.task('imaging_today'), '1/1', '1 rendez-vous aujourd''hui, heure passée');
select is(pg_temp.fig('my_exams_today'), '1/1/-', 'mes examens : 1, et 1 la semaine passée ; le refusé ne compte pas');
select is(pg_temp.fig('exams_to_redo'), '1/-/-', '1 examen à refaire');
select matches(pg_temp.fig('exams_not_done_rate'), '^(25|20)/-/[45]$', '1 examen non fait, sur ceux du mois');

-- Pharmacien -----------------------------------------------------------------------
select pg_temp.login(15);
select is(pg_temp.role(), 'PHARMACIEN', 'profil pharmacien');
select is(pg_temp.task('requests_to_review'), '2/1', '2 demandes à examiner, dont 1 urgente');
select is(pg_temp.task('requests_to_serve'), '1/0', '1 demande à remettre');
select is(pg_temp.task('out_of_stock'), (select d.out_of_stock_count || '/' || d.out_of_stock_count from public.pharmacy_dashboard(pg_temp.fac(), current_date, current_date) d),
          'mêmes ruptures que le tableau de la pharmacie');
select is(pg_temp.fig('stock_value'),
          (select d.stock_value || '/-/-' from public.pharmacy_dashboard(pg_temp.fac(), date_trunc('month', current_date)::date, current_date) d), 'même valeur que le tableau de la pharmacie');

-- Aucun nom ------------------------------------------------------------------------
reset role;
select is((select count(*)::int from generate_series(2, 21) u, lateral (select pg_temp.login(u), public.dashboard(pg_temp.fac())::text as body offset 0) d
           where exists (select 1 from public.patients p where d.body ilike '%' || p.last_name || '%')), 0, 'aucun nom de patient dans un tableau de bord');

select * from finish();
rollback;
