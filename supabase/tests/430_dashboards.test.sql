-- Tableaux de bord (1re tranche) : accès, choix du profil, chiffres de chaque profil, aucun nom, droits des aides.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(66);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.usr(p_n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p_n)::text)::uuid $$;
-- Valeurs d'un compteur ou d'un chiffre : « valeur/alerte » et « valeur/avant/cas ».
create function pg_temp.task(p_key text, p_role text default null) returns text language sql as $$
  select (t ->> 'value') || '/' || (t ->> 'alert') from jsonb_array_elements(public.dashboard(pg_temp.fac(), p_role) -> 'tasks') t where t ->> 'key' = p_key
$$;
create function pg_temp.target(p_key text) returns text language sql as $$
  select t ->> 'target' from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'tasks') t where t ->> 'key' = p_key
$$;
create function pg_temp.fig(p_key text) returns text language sql as $$
  select coalesce(f ->> 'value', '-') || '/' || coalesce(f ->> 'previous', '-') || '/' || coalesce(f ->> 'base', '-')
  from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'figures') f where f ->> 'key' = p_key
$$;
-- Total d'une série du graphique.
create function pg_temp.chart(p_series int default 0) returns numeric language sql as $$
  select sum((p -> 'values' ->> p_series)::numeric) from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'chart' -> 'points') p
$$;
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Accès ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(2);
select throws_ok($$select public.dashboard(null)$$, '42501', null, 'établissement obligatoire');
select throws_ok($$select public.dashboard(gen_random_uuid())$$, '42501', null, 'établissement inconnu refusé');
select throws_ok($$select public.dashboard(pg_temp.fac(), 'CAISSIER')$$, '42501', null, 'l''accueil ne lit pas le tableau du caissier');
select throws_ok($$select public.dashboard(pg_temp.fac(), 'NIMPORTE')$$, '42501', null, 'profil inconnu refusé');
select is(public.dashboard(pg_temp.fac()) ->> 'role', 'AGENT_ACCUEIL', 'le profil de la personne par défaut');
select is(public.dashboard(pg_temp.fac(), 'AGENT_ACCUEIL') ->> 'role', 'AGENT_ACCUEIL', 'ou celui demandé');
-- Tous les profils actuels en ont un : un rôle ajouté plus tard n'en a pas encore.
reset role;
insert into public.roles (code, name) values ('NOUVEAU_ROLE', 'Nouveau rôle');
update public.user_roles set role_id = (select id from public.roles where code = 'NOUVEAU_ROLE') where user_id = pg_temp.usr(9);
set local role authenticated;
select pg_temp.login(9);
select is(public.dashboard(pg_temp.fac()) ->> 'role', null, 'profil sans tableau de bord : rien, sans erreur');
select is(jsonb_array_length(public.dashboard(pg_temp.fac()) -> 'tasks'), 0, 'et aucun compteur');
select throws_ok($$select app.dashboard_caissier(pg_temp.fac())$$, '42501', null, 'une fonction interne ne s''appelle pas');
select throws_ok($$select app.dash_overdue_cares(pg_temp.fac())$$, '42501', null, 'une aide non plus');
reset role;
select is((select count(*)::int from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like 'dash%'
             and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
                  or has_function_privilege('service_role', p.oid, 'execute'))), 0, 'aucune aide ouverte');
select ok(not has_function_privilege('anon', 'public.dashboard(uuid, text)', 'execute'), 'rien sans connexion');

-- Données --------------------------------------------------------------------------
-- Écrites directement (sans déclencheurs) pour choisir les heures ; tout le reste est annulé à la fin.
set local session_replication_role = replica;
create temp table p as select id, row_number() over (order by last_name)::int as n from public.patients limit 5;
create temp table x (k text primary key, id uuid not null default gen_random_uuid());
insert into x (k) select unnest(array['draft', 'verbal', 'adm', 'order', 'session', 'eT', 'i1', 'i2', 'i3']);
grant select on x to authenticated;

-- Venues : 2 aujourd'hui (dont 1 en consultation), 1 il y a 7 jours un peu plus tôt, 1 il y a 7 jours mais plus tard, 1 annulée.
insert into public.encounters (id, organization_id, facility_id, patient_id, encounter_number, arrival_date, daily_number, priority, status, arrived_at, closed_at, cancel_reason)
select v.id, pg_temp.org(), pg_temp.fac(), (select id from p where n = v.pn), 'T-' || v.k, v.at::date, 900 + v.pn, 'NORMAL', v.st, v.at,
       case when v.st <> 'OPEN' then v.at end, case when v.st = 'CANCELLED' then 'Erreur' end
from (values ((select id from x where k = 'eT'), 'a', 1, 'OPEN', now()), (gen_random_uuid(), 'b', 2, 'OPEN', now()),
             (gen_random_uuid(), 'c', 3, 'COMPLETED', now() - interval '7 days 1 second'),
             (gen_random_uuid(), 'd', 4, 'COMPLETED', now() - interval '7 days' + interval '1 second'),
             (gen_random_uuid(), 'e', 5, 'CANCELLED', now())) v (id, k, pn, st, at);
-- Files : aux constantes 2 en attente (dont 1 urgent), 1 appelé après 10 minutes, 1 annulé ; en consultation et à la caisse, 1.
insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority, status, enqueued_at, called_at)
select pg_temp.org(), pg_temp.fac(), gen_random_uuid(), (select id from p where n = v.pn), (select id from public.queues where code = v.q), v.pr, v.st,
       v.at, v.called
from (values (1, 'VITALS', 'URGENT', 'WAITING', now() - interval '25 minutes', null::timestamptz),
             (2, 'VITALS', 'NORMAL', 'WAITING', now() - interval '5 minutes', null),
             (3, 'VITALS', 'NORMAL', 'IN_SERVICE', now() - interval '10 minutes', now()),
             (4, 'VITALS', 'NORMAL', 'CANCELLED', now() - interval '90 minutes', now()),
             (3, 'CONSULTATION', 'NORMAL', 'WAITING', now() - interval '3 minutes', null),
             (4, 'CASHIER', 'URGENT', 'WAITING', now() - interval '3 minutes', null)) v (pn, q, pr, st, at, called);
-- Rendez-vous : aujourd'hui 1 pas venu, 1 annulé ; demain 1 à confirmer, 1 confirmé ; ce mois 1 absent.
insert into public.appointments (organization_id, facility_id, appointment_number, patient_id, practitioner_id, service_id, starts_at, ends_at, reason, status,
                                 confirmed_at, confirmed_by, no_show_at, no_show_by, cancelled_at, cancelled_by, cancel_origin, cancel_reason)
select pg_temp.org(), pg_temp.fac(), 'T-' || v.k, (select id from p where n = 1), pg_temp.usr(5), (select id from public.services where code = 'CONS'),
       v.at, v.at + interval '20 minutes', 'Test', v.st,
       case when v.st = 'CONFIRMED' then now() end, case when v.st = 'CONFIRMED' then pg_temp.usr(2) end,
       case when v.st = 'NO_SHOW' then now() end, case when v.st = 'NO_SHOW' then pg_temp.usr(2) end,
       case when v.st = 'CANCELLED' then now() end, case when v.st = 'CANCELLED' then pg_temp.usr(2) end,
       case when v.st = 'CANCELLED' then 'PATIENT' end, case when v.st = 'CANCELLED' then 'Voyage' end
from (select app.org_day_start(pg_temp.org(), app.org_today(pg_temp.org())) as d0,
             app.org_day_start(pg_temp.org(), app.org_today(pg_temp.org()) + 1) as d1) b
cross join lateral (values ('a', 'SCHEDULED', b.d0), ('b', 'CANCELLED', b.d0), ('c', 'SCHEDULED', b.d1 + interval '9 hours'),
                           ('d', 'CONFIRMED', b.d1 + interval '10 hours'), ('e', 'NO_SHOW', b.d0)) v (k, st, at);
-- Constantes prises par l'aide-soignant : 1 aujourd'hui, 1 annulée ; 1 par quelqu'un d'autre.
insert into public.vital_signs (organization_id, facility_id, patient_id, recorded_by, recorded_at, temperature, status)
select pg_temp.org(), pg_temp.fac(), (select id from p where n = 1), pg_temp.usr(v.u), now(), 37, v.st
from (values (3, 'ACTIVE'), (3, 'ENTERED_IN_ERROR'), (16, 'ACTIVE')) v (u, st);
-- Lits : 1 à nettoyer, 1 réservé (ci-dessous) ; hospitalisation : 1 demande urgente, 1 patient présent du médecin.
update public.beds set status = 'CLEANING' where id = (select id from public.beds order by code limit 1);
insert into public.admissions (id, organization_id, facility_id, patient_id, admission_number, status, admission_type, service_id, attending_doctor_id, reason,
                               requested_by, admitted_at, admitted_by, reserved_bed_id)
select v.id, pg_temp.org(), pg_temp.fac(), (select id from p where n = v.pn), 'T-' || v.pn, v.st, v.ty, (select id from public.services where code = 'HMED'),
       pg_temp.usr(5), 'Test', pg_temp.usr(5), v.at, case when v.at is not null then pg_temp.usr(16) end,
       case when v.at is null then (select id from public.beds order by code offset 1 limit 1) end
from (values (gen_random_uuid(), 1, 'REQUESTED', 'URGENT', null::timestamptz),
             ((select id from x where k = 'adm'), 2, 'ADMITTED', 'SCHEDULED', now() - interval '3 days')) v (id, pn, st, ty, at);
-- Soins toutes les 60 minutes depuis 100 minutes : prévus il y a 100 et 40 minutes. Le 1er est noté non fait puis fait.
insert into public.care_orders (id, organization_id, facility_id, admission_id, care_type, label, schedule_type, interval_minutes, start_at, status, prescribed_by)
select id, pg_temp.org(), pg_temp.fac(), (select id from x where k = 'adm'), 'MONITORING', 'Test', 'INTERVAL', 60, now() - interval '100 minutes', 'ACTIVE', pg_temp.usr(5)
from x where k = 'order';
insert into public.care_performances (organization_id, facility_id, care_order_id, planned_at, outcome, performed_at, performed_by, not_done_reason, status)
select pg_temp.org(), pg_temp.fac(), (select id from x where k = 'order'), v.pl, v.o, v.at, pg_temp.usr(v.u), case when v.o = 'NOT_DONE' then 'Absent' end, 'RECORDED'
from (values (now() - interval '100 minutes', 'NOT_DONE', 16, now()), (now() - interval '100 minutes', 'DONE', 16, now()),
             (now() - interval '3 days', 'NOT_DONE', 16, now())) v (pl, o, u, at);
-- Urgences : 1 à trier inconnu, 1 orange en retard, 1 verte à l'heure, 1 en observation prise en charge après 30 minutes, 1 partie sans soins.
insert into public.emergency_visits (id, organization_id, facility_id, patient_id, encounter_id, visit_number, status, arrival_mode, reason, arrived_at, registered_by,
                                     identity_pending, triage_level, triaged_at, observation_since, care_started_at, care_started_by, outcome, outcome_at, outcome_by, departed_at, departed_by)
select v.id, pg_temp.org(), pg_temp.fac(), (select id from p where n = v.pn), gen_random_uuid(), 'T-' || v.k, v.st, 'WALK_IN', 'Test', v.at, pg_temp.usr(2),
       v.unk, v.lvl, case when v.lvl is not null then v.at end, v.obs, v.care, case when v.care is not null then pg_temp.usr(17) end,
       case when v.st = 'CLOSED' then 'LEFT_WITHOUT_BEING_SEEN' end, case when v.st = 'CLOSED' then now() end, case when v.st = 'CLOSED' then pg_temp.usr(16) end,
       case when v.st = 'CLOSED' then now() end, case when v.st = 'CLOSED' then pg_temp.usr(16) end
from (values (gen_random_uuid(), 1, 'a', 'WAITING', now(), true, null::int, null::timestamptz, null::timestamptz),
             (gen_random_uuid(), 2, 'b', 'WAITING', now() - interval '20 minutes', false, 2, null, null),
             (gen_random_uuid(), 3, 'c', 'WAITING', now() - interval '20 minutes', false, 4, null, null),
             ((select id from x where k = 'verbal'), 4, 'd', 'IN_CARE', now() - interval '30 minutes', false, 1, now(), now()),
             (gen_random_uuid(), 5, 'e', 'CLOSED', now(), false, 5, null, null)) v (id, pn, k, st, at, unk, lvl, obs, care);
insert into public.emergency_cares (organization_id, facility_id, visit_id, care_type, label, status, ordered_by, ordered_at, verbal_status, performed_at, performed_by, recorded_at)
select pg_temp.org(), pg_temp.fac(), (select id from x where k = 'verbal'), 'MONITORING', 'Test', v.st, pg_temp.usr(17), now(), v.verb,
       case when v.st = 'DONE' then now() end, case when v.st = 'DONE' then pg_temp.usr(16) end, case when v.st = 'DONE' then now() end
from (values ('ORDERED', null), ('DONE', 'PENDING')) v (st, verb);
-- Consultations du médecin : 2 signées (aujourd'hui, il y a 7 jours), 2 brouillons dont 1 ancien ; 1 signée par quelqu'un d'autre.
insert into public.consultations (id, organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id, status, signed_at, signed_by, created_at, follow_up_date)
select v.id, pg_temp.org(), pg_temp.fac(), (select id from p where n = v.pn), gen_random_uuid(), 'T-' || v.k, pg_temp.usr(v.u), v.st,
       case when v.st = 'SIGNED' then v.at end, case when v.st = 'SIGNED' then pg_temp.usr(v.u) end, v.at, v.due
from (values (gen_random_uuid(), 1, 'a', 5, 'SIGNED', now(), null::date), (gen_random_uuid(), 2, 'b', 5, 'SIGNED', now() - interval '7 days 1 second', current_date - 3),
             ((select id from x where k = 'draft'), 3, 'c', 5, 'DRAFT', now() - interval '2 days', null), (gen_random_uuid(), 4, 'd', 5, 'DRAFT', now(), null),
             (gen_random_uuid(), 5, 'e', 17, 'SIGNED', now(), null)) v (id, pn, k, u, st, at, due);
insert into public.lab_orders (organization_id, facility_id, patient_id, order_number, prescriber_id, priority, status, completed_at, results_seen_at, results_seen_by)
select pg_temp.org(), pg_temp.fac(), (select id from p where n = 1), 'T-' || v.k, pg_temp.usr(v.u), v.pr, v.st, case when v.st = 'COMPLETED' then now() end,
       case when v.seen then now() end, case when v.seen then pg_temp.usr(v.u) end
from (values ('a', 5, 'URGENT', 'COMPLETED', false), ('b', 5, 'ROUTINE', 'PARTIAL', false), ('c', 5, 'ROUTINE', 'COMPLETED', true),
             ('d', 5, 'ROUTINE', 'REQUESTED', false), ('e', 17, 'ROUTINE', 'COMPLETED', false)) v (k, u, pr, st, seen);
-- Radiologie : 1 compte rendu validé, 1 annulé pour refaire l'examen, 1 examen encore à faire.
insert into public.imaging_orders (id, organization_id, facility_id, patient_id, order_number, prescriber_id, clinical_info, status, completed_at)
select x.id, pg_temp.org(), pg_temp.fac(), (select id from p where n = 1), 'T-' || x.k, pg_temp.usr(5), 'Test',
       case when x.k = 'i1' then 'COMPLETED' else 'IN_PROGRESS' end, case when x.k = 'i1' then now() end
from x where x.k in ('i1', 'i2', 'i3');
insert into public.imaging_order_items (organization_id, facility_id, imaging_order_id, imaging_exam_id, status, performance_id, version)
select pg_temp.org(), pg_temp.fac(), x.id, gen_random_uuid(), case when x.k = 'i1' then 'VALIDATED' else 'PENDING' end,
       case when x.k = 'i1' then gen_random_uuid() end, case when x.k = 'i2' then 2 else 1 end
from x where x.k in ('i1', 'i2', 'i3');
-- Personnel : l'infirmier a un service passé et deux à venir ; l'accueil n'a plus de dossier relié.
update public.employees set profile_id = null where profile_id = pg_temp.usr(2);
delete from public.shifts where employee_id = (select id from public.employees where profile_id = pg_temp.usr(16));
insert into public.shifts (organization_id, facility_id, employee_id, shift_type_id, work_date, starts_at, ends_at)
select pg_temp.org(), pg_temp.fac(), (select id from public.employees where profile_id = pg_temp.usr(16)), gen_random_uuid(), t.at::date, t.at, t.at + interval '8 hours'
from (values (now() - interval '1 day'), (now() + interval '1 day'), (now() + interval '2 days')) t (at);
set local session_replication_role = origin;

-- Accueil --------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(2);
select is(public.dashboard(pg_temp.fac()) -> 'own', 'null'::jsonb, 'pas de dossier du personnel : pas de service ni de congés');
select is(pg_temp.task('appointments_expected'), '1/1', 'accueil : 1 rendez-vous pas arrivé, heure passée');
select is(pg_temp.task('appointments_to_confirm'), '1/0', '1 rendez-vous de demain à confirmer');
select is(pg_temp.task('follow_ups'), '1/1', '1 contrôle à programmer, en retard');
select is(pg_temp.fig('encounters_today'), '2/1/-', '2 venues ; 1 la semaine passée à la même heure ; annulée non comptée');
select is(pg_temp.fig('longest_wait'), '25/-/4', 'attente la plus longue, 4 patients en attente');
select is(pg_temp.fig('no_show_rate'), '100/-/1', '1 absent sur 1 rendez-vous passé (annulé et en attente non comptés)');
select is(pg_temp.chart(), 4::numeric, 'graphique : 4 venues en 14 jours');
select is(jsonb_array_length(public.dashboard(pg_temp.fac()) -> 'chart' -> 'points'), 14, '14 jours, même vides');

-- Aide-soignant --------------------------------------------------------------------
select pg_temp.login(3);
select is(pg_temp.task('vitals_waiting'), '2/1', 'aide-soignant : 2 attendent les constantes, dont 1 urgent');
select is(pg_temp.task('to_admit'), '1/1', '1 patient à installer, urgent');
select is(pg_temp.task('beds_to_clean'), '1/0', '1 lit à nettoyer');
select is(pg_temp.fig('my_vitals_today'), '1/0/-', 'mes constantes seulement, sans les annulées');
select is(pg_temp.fig('vitals_wait'), '10/-/1', 'attente moyenne : 10 minutes, 1 patient ; le passage annulé ne compte pas');
select is(split_part(pg_temp.fig('free_beds'), '/', 1)::int, (select count(*)::int from public.beds) - 2, 'lits libres : ni le lit à nettoyer ni le réservé');
select is(pg_temp.chart(), 2::numeric, 'graphique : 2 arrivées aujourd''hui');

-- Infirmier ------------------------------------------------------------------------
select pg_temp.login(16);
select is(pg_temp.task('triage_waiting'), '1/0', 'infirmier : 1 patient à trier');
select is(pg_temp.task('emergency_cares'), '1/0', '1 soin des urgences à faire');
select is(pg_temp.task('overdue_cares'), '1/1', '1 soin en retard : celui de 100 minutes est fait, celui de 40 minutes non');
select is(pg_temp.target('overdue_cares'), (select id::text from public.services where code = 'HMED'), 'le lien ouvre le service du soin en retard');
select is(pg_temp.task('to_admit'), '1/1', '1 patient à installer');
select is(pg_temp.task('identity_pending'), '1/0', '1 patient inconnu');
select is(pg_temp.fig('inpatients'), '1/-/-', '1 patient hospitalisé');
select is(pg_temp.fig('my_cares_today'), '2/-/-', 'mes soins : 1 hospitalisation, 1 urgences');
select is(pg_temp.fig('not_done_rate'), '50/-/2', '1 non fait sur 2 ; celui refait ensuite ne compte que comme fait');
select is(pg_temp.chart(0), 1::numeric, 'graphique : faits');
select is(pg_temp.chart(1), 1::numeric, 'graphique : non faits');
select is((public.dashboard(pg_temp.fac()) -> 'own' -> 'shift' ->> 'starts_at')::timestamptz, now() + interval '1 day', 'mon prochain service : le plus proche, pas le passé');

-- Caissier -------------------------------------------------------------------------
select pg_temp.login(4);
select is(pg_temp.task('cashier_waiting'), '1/1', 'caissier : 1 patient attend, urgent');
select is((select t -> 'closed' from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'tasks') t where t ->> 'key' = 'to_bill'), 'true'::jsonb, 'caisse à ouvrir avant de facturer');
select is(pg_temp.fig('session_collected'), '-/-/0', 'caisse fermée : pas de montant');
select is(pg_temp.fig('session_expected_cash'), '-/-/-', 'ni d''espèces attendues');
select is(public.dashboard(pg_temp.fac()) -> 'chart' -> 'points', '[]'::jsonb, 'ni de graphique');
reset role;
set local session_replication_role = replica;
insert into public.cash_sessions (id, organization_id, facility_id, cash_register_id, cashier_id, status, opening_float)
select id, pg_temp.org(), pg_temp.fac(), (select id from public.cash_registers limit 1), pg_temp.usr(4), 'OPEN', 1000 from x where k = 'session';
insert into public.payments (organization_id, facility_id, patient_id, cash_session_id, payment_method_id, payment_number, amount, received_by, status, cancelled_at, cancelled_by, cancel_reason)
select pg_temp.org(), pg_temp.fac(), (select id from p where n = 1), (select id from x where k = 'session'), (select id from public.payment_methods where code = v.m),
       'T-' || v.k, v.a, pg_temp.usr(4), v.st, case when v.st = 'CANCELLED' then now() end, case when v.st = 'CANCELLED' then pg_temp.usr(9) end,
       case when v.st = 'CANCELLED' then 'Erreur' end
from (values ('a', 'CASH', 5000, 'COMPLETED'), ('b', 'MTN', 3000, 'COMPLETED'), ('c', 'CASH', 700, 'CANCELLED')) v (k, m, a, st);
insert into public.invoice_waivers (organization_id, facility_id, invoice_id, reason_type, request_comment, requested_by, status)
values (pg_temp.org(), pg_temp.fac(), gen_random_uuid(), 'EMERGENCY', 'Test', pg_temp.usr(4), 'REQUESTED');
set local session_replication_role = origin;
set local role authenticated;
select is(pg_temp.fig('session_collected'), '8000/-/2', 'ma session : 8 000 F en 2 paiements, sans l''annulé');
select is(pg_temp.fig('session_expected_cash'), '6000/-/-', 'tiroir : fond de caisse et espèces, sans le mobile money');
select is(pg_temp.fig('waivers_pending'), '1/-/-', '1 dispense en attente');
select is(public.dashboard(pg_temp.fac()) -> 'chart' -> 'points' -> 0 ->> 'label', 'Espèces', 'graphique par mode, le plus fort d''abord');
select matches(pg_temp.task('to_bill'), '^\d+/0$', 'actes à facturer : nombre lu sans erreur');

-- Médecin généraliste --------------------------------------------------------------
select pg_temp.login(5);
select is(pg_temp.task('consultation_waiting'), '1/0', 'médecin : 1 patient attend');
select is(pg_temp.task('my_appointments'), '1/0', '1 de mes rendez-vous reste à voir');
select is(pg_temp.task('drafts'), '2/1', '2 consultations à signer, dont 1 ancienne');
select is(pg_temp.target('drafts'), (select id::text from x where k = 'draft'), 'le lien ouvre la plus ancienne');
select is(pg_temp.task('lab_results'), '2/1', '2 résultats à lire, dont 1 urgent ; ni les lus, ni ceux d''un confrère');
select is(pg_temp.task('imaging_results'), '2/0', '2 comptes rendus à lire : le validé et l''annulé, pas l''examen à faire');
select is(pg_temp.fig('my_consultations_today'), '1/1/-', 'mes consultations : 1, et 1 la semaine passée');
select is(pg_temp.fig('my_inpatients'), '1/-/-', '1 patient hospitalisé à mon nom');
select is(pg_temp.chart(), 2::numeric, 'graphique : mes 2 consultations');

-- Urgentiste -----------------------------------------------------------------------
select pg_temp.login(17);
select is(pg_temp.task('emergency_waiting'), '3/1', 'urgentiste : 3 attendent, délai dépassé pour 1');
select is(pg_temp.target('verbal_orders'), (select id::text from x where k = 'verbal'), 'le lien ouvre le passage de l''ordre à confirmer');
select is(pg_temp.fig('emergencies_today'), '5/0/-', '5 passages aujourd''hui');
select is(pg_temp.fig('emergency_delay'), '30/-/1', 'délai moyen avant prise en charge');
select is(pg_temp.fig('left_unseen_month'), '1/0/-', '1 parti sans soins');
select is(pg_temp.chart(), 5::numeric, 'graphique : 5 passages, non triés compris');

-- Aucun nom ------------------------------------------------------------------------
reset role;
select is((select count(*)::int from generate_series(2, 17) u, lateral (select pg_temp.login(u), public.dashboard(pg_temp.fac())::text as body offset 0) d
           where exists (select 1 from public.patients x where d.body ilike '%' || x.last_name || '%')), 0, 'aucun nom de patient dans un tableau de bord');

select * from finish();
rollback;
