-- Abandon d'une consultation : motif, suite de la venue, verrou, urgences, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(47);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.qid(p_code text) returns uuid language sql security definer as $$
  select id from public.queues where code = p_code and facility_id = '00000000-0000-4000-8000-000000000101'
$$;
create function pg_temp.tid(p_last_name text) returns uuid language sql security definer as $$
  select t.id from public.queue_tickets t join public.patients p on p.id = t.patient_id
  where p.last_name = p_last_name and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')
$$;
-- La consultation la plus récente du patient (l'abandonnée passe après le brouillon qui la suit).
create function pg_temp.cons(p_last_name text) returns public.consultations language sql security definer as $$
  select c.* from public.consultations c join public.patients p on p.id = c.patient_id
  where p.last_name = p_last_name order by (c.status = 'ABANDONED'), c.consultation_number desc limit 1
$$;
create function pg_temp.enc(p_last_name text) returns public.encounters language sql security definer as $$
  select e.* from public.encounters e join public.patients p on p.id = e.patient_id
  where p.last_name = p_last_name order by e.encounter_number desc limit 1
$$;
create function pg_temp.visit(p_last_name text) returns public.emergency_visits language sql security definer as $$
  select v.* from public.emergency_visits v join public.patients p on p.id = v.patient_id
  where p.last_name = p_last_name order by v.visit_number desc limit 1
$$;
-- L'accueil envoie une urgence au médecin, qui la prend en charge et ouvre la consultation.
create function pg_temp.arrive(p_last_name text) returns void language plpgsql as $$
begin
  perform pg_temp.login('00000000-0000-4000-8000-000000001002');
  perform public.open_encounter(pg_temp.pid(p_last_name), '00000000-0000-4000-8000-000000000101', 'Fièvre', 'URGENT',
                                pg_temp.qid('CONSULTATION'));
  perform pg_temp.login('00000000-0000-4000-8000-000000001005');
  perform public.start_ticket((public.call_ticket(pg_temp.tid(p_last_name))).id);
  perform public.start_consultation(pg_temp.tid(p_last_name));
end;
$$;
create function pg_temp.abandon(p_last_name text, p_reason text default 'Patient parti', p_next text default 'END')
returns public.consultations language sql as $$
  select public.abandon_consultation((pg_temp.cons(p_last_name)).id, (pg_temp.cons(p_last_name)).updated_at, p_reason, p_next)
$$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select lives_ok($$select pg_temp.arrive('DOSSOU')$$, 'consultation de DOSSOU ouverte');
select lives_ok($$select public.save_consultation_draft((pg_temp.cons('DOSSOU')).id, (pg_temp.cons('DOSSOU')).updated_at,
                    'Fièvre', 'T 39 °C', null, null, '[{"free_text": "Paludisme", "diagnosis_type": "PRIMARY"}]',
                    '[{"free_text": "Paracétamol"}]')$$, 'brouillon rempli');

-- Contrôles
select throws_ok($$select pg_temp.abandon('DOSSOU', '  ')$$, '22023', 'Indiquez le motif de l''abandon.', 'motif obligatoire');
select throws_ok($$select pg_temp.abandon('DOSSOU', repeat('x', 501))$$, '22023',
                 'Motif de l''abandon : 500 caractères au plus.', 'motif trop long refusé');
select throws_ok($$select pg_temp.abandon('DOSSOU', 'Parti', 'AUTRE')$$, '22023', 'Indiquez ce que devient le patient.',
                 'suite inconnue refusée');
select throws_ok($$select public.abandon_consultation((pg_temp.cons('DOSSOU')).id, now() - interval '1 day', 'Parti', 'END')$$, '40001',
                 'Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.',
                 'modification concurrente refusée');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select pg_temp.abandon('DOSSOU')$$, '42501',
                 'Cette consultation est rédigée par un autre médecin : reprenez-la d''abord.', 'un confrère n''abandonne pas à la place');
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select throws_ok($$select pg_temp.abandon('DOSSOU')$$, '42501',
                 'Vous n''avez pas le droit d''abandonner une consultation.', 'l''aide-soignant n''abandonne pas');

-- Le patient revient dans la file : la venue continue, une nouvelle consultation s'ouvre.
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select pg_temp.abandon('DOSSOU', ' Patient agité, vu plus tard ', 'REQUEUE')$$, 'abandon, retour dans la file');
select is(array[(pg_temp.cons('DOSSOU')).status::text, (pg_temp.cons('DOSSOU')).abandon_reason::text,
                (pg_temp.cons('DOSSOU')).abandoned_by::text],
          array['ABANDONED', 'Patient agité, vu plus tard', '00000000-0000-4000-8000-000000001005'], 'statut, motif et auteur gardés');
select is((pg_temp.enc('DOSSOU')).status::text, 'OPEN', 'la venue continue');
select is((select array[t.status::text, t.no_show_count::text] from public.queue_tickets t where t.id = pg_temp.tid('DOSSOU')),
          array['WAITING', '0'], 'le patient attend de nouveau, sans être compté absent');
select throws_ok($$select pg_temp.abandon('DOSSOU')$$, '22023', 'Cette consultation a été abandonnée : elle ne se modifie plus.', 'pas de double abandon');
select throws_ok($$select public.save_consultation_draft((pg_temp.cons('DOSSOU')).id, (pg_temp.cons('DOSSOU')).updated_at, 'x')$$,
                 '22023', 'Cette consultation a été abandonnée : elle ne se modifie plus.', 'une consultation abandonnée ne se modifie plus');
select throws_ok($$select public.sign_consultation((pg_temp.cons('DOSSOU')).id, (pg_temp.cons('DOSSOU')).updated_at)$$,
                 '22023', 'Cette consultation a été abandonnée : elle ne se modifie plus.', 'elle ne se signe plus');
select throws_ok($$select public.add_consultation_addendum((pg_temp.cons('DOSSOU')).id, 'x')$$,
                 '22023', 'Cette consultation a été abandonnée : elle ne se modifie plus.', 'elle ne reçoit pas d''avenant');

-- Verrou en base
reset role;
select throws_ok($$update public.consultations set abandon_reason = 'x' where id = (pg_temp.cons('DOSSOU')).id$$, '22023',
                 'Cette consultation a été abandonnée : elle ne se modifie plus.', 'verrouillée en base');
select throws_ok($$delete from public.consultation_diagnoses where consultation_id = (pg_temp.cons('DOSSOU')).id$$, '22023',
                 'Cette consultation a été abandonnée : elle ne se modifie plus.', 'diagnostics verrouillés');
select throws_ok($$update public.prescription_items set dosage = 'x' where prescription_id =
                     (select id from public.prescriptions where consultation_id = (pg_temp.cons('DOSSOU')).id)$$, '22023',
                 'Cette consultation a été abandonnée : elle ne se modifie plus.', 'lignes d''ordonnance verrouillées');
select throws_ok($$update public.prescriptions set instructions = 'x' where consultation_id = (pg_temp.cons('DOSSOU')).id$$, '22023',
                 'Cette consultation a été abandonnée : elle ne se modifie plus.', 'ordonnance verrouillée');
select is((select payload ? 'reason' or payload ? 'abandon_reason' from public.domain_events where event_type = 'consultation.abandoned'),
          false, 'le motif (texte libre) n''est pas dans l''événement');
set local role authenticated;

select lives_ok($$select public.start_ticket((public.call_ticket(pg_temp.tid('DOSSOU'))).id)$$, 'patient rappelé');
select throws_ok($$select public.complete_ticket(pg_temp.tid('DOSSOU'))$$, '22023',
                 'La consultation n''est pas encore signée : utilisez « Consulter ».', 'un abandon ne termine pas le passage');
select lives_ok($$select public.start_consultation(pg_temp.tid('DOSSOU'))$$, 'nouvelle consultation ouverte');
select is((pg_temp.cons('DOSSOU')).status::text, 'DRAFT', 'c''est un nouveau brouillon');
select is((select count(*)::int from public.consultations where encounter_id = (pg_temp.enc('DOSSOU')).id), 2,
          'la consultation abandonnée reste dans le dossier');

-- Malaise : le patient passe aux urgences avec un brouillon et une consultation abandonnée sur la même venue.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.register_emergency_arrival(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                           'Malaise', 'WALK_IN')$$, 'arrivée aux urgences');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select pg_temp.abandon('DOSSOU')$$, '22023',
                 'Ce patient est aux urgences : signez la consultation, puis décidez la suite depuis son dossier des urgences.',
                 'pas d''abandon aux urgences');
select is((select count(*)::int from public.emergency_board('00000000-0000-4000-8000-000000000101')
           where patient_id = pg_temp.pid('DOSSOU')), 1, 'une seule ligne au tableau des urgences');
select is((public.start_emergency_care((pg_temp.visit('DOSSOU')).id, (pg_temp.visit('DOSSOU')).updated_at) ->> 'consultation_id')::uuid,
          (pg_temp.cons('DOSSOU')).id, 'les urgences continuent le brouillon, pas la consultation abandonnée');

-- Le patient part : la venue se termine.
select lives_ok($$select pg_temp.arrive('ADJOVI')$$, 'consultation d''ADJOVI ouverte');
select lives_ok($$select pg_temp.abandon('ADJOVI')$$, 'abandon, venue terminée');
select is(array[(pg_temp.enc('ADJOVI')).status::text, (pg_temp.cons('ADJOVI')).status::text], array['COMPLETED', 'ABANDONED'],
          'venue terminée, consultation abandonnée');
select is((select t.status::text from public.queue_tickets t where t.encounter_id = (pg_temp.enc('ADJOVI')).id), 'COMPLETED',
          'le passage au poste est terminé');

-- Brouillon oublié d'une venue déjà annulée : il s'abandonne, la venue ne bouge pas.
select lives_ok($$select pg_temp.arrive('TOSSOU')$$, 'consultation de TOSSOU ouverte');
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.cancel_encounter((pg_temp.enc('TOSSOU')).id, 'Parti')$$, 'venue annulée par l''accueil');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select pg_temp.abandon('TOSSOU', 'Parti avant l''examen', 'REQUEUE')$$, '22023',
                 'Cette venue est déjà terminée ou annulée : pour être revu, le patient repasse par l''accueil.',
                 'pas de faux retour dans la file');
select lives_ok($$select pg_temp.abandon('TOSSOU', 'Parti avant l''examen')$$, 'brouillon oublié abandonné');
select is(array[(pg_temp.enc('TOSSOU')).status::text, (pg_temp.cons('TOSSOU')).status::text], array['CANCELLED', 'ABANDONED'],
          'la venue reste annulée');

-- Remis en attente, puis appelé par un confrère : seul le brouillon est abandonné.
select lives_ok($$select pg_temp.arrive('TOSSOU')$$, 'TOSSOU revient');
select public.requeue_ticket(pg_temp.tid('TOSSOU'));
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select public.start_ticket((public.call_ticket(pg_temp.tid('TOSSOU'))).id);
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select pg_temp.abandon('TOSSOU', 'Vu par un confrère')$$, 'brouillon abandonné');
select is((select array[t.status::text, t.called_by::text, (pg_temp.enc('TOSSOU')).status::text]
           from public.queue_tickets t where t.id = pg_temp.tid('TOSSOU')),
          array['IN_SERVICE', '00000000-0000-4000-8000-000000001006', 'OPEN'], 'le passage chez le confrère continue');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select public.start_consultation(pg_temp.tid('TOSSOU'))$$, 'le confrère ouvre sa consultation');
reset role;
select throws_ok($$select public.request_lab_order(p_patient_id => c.patient_id, p_facility_id => c.facility_id,
                     p_test_ids => array(select id from public.lab_tests where is_active limit 1), p_consultation_id => c.id)
                   from public.consultations c where c.status = 'ABANDONED' and c.patient_id = pg_temp.pid('TOSSOU') limit 1$$, '22023',
                 'Cette consultation a été abandonnée : demandez les examens depuis le dossier du patient.',
                 'pas d''examens pour une consultation abandonnée');
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001005');

-- Une consultation signée ne s'abandonne pas.
select lives_ok($$select pg_temp.arrive('ADJOVI')$$, 'ADJOVI revient');
select lives_ok($$select public.sign_consultation(s.id, s.updated_at) from public.save_consultation_draft(
                    (pg_temp.cons('ADJOVI')).id, (pg_temp.cons('ADJOVI')).updated_at, 'Toux', null, null, null,
                    '[{"free_text": "Rhume", "diagnosis_type": "PRIMARY"}]') s$$, 'signée');
select throws_ok($$select pg_temp.abandon('ADJOVI')$$, '22023',
                 'Cette consultation est signée : elle ne s''abandonne plus, ajoutez un avenant.', 'signée : pas d''abandon');

select * from finish();
rollback;
