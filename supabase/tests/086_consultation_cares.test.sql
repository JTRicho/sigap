-- Consultation : histoire de la maladie, constantes corrigées par le médecin, plan de soins et feuille de soins.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(82);

create function pg_temp.login(p_n integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000' || lpad((1000 + p_n)::text, 4, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.tid(p_last_name text) returns uuid language sql security definer as $$
  select t.id from public.queue_tickets t join public.patients p on p.id = t.patient_id
  where p.last_name = p_last_name and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')
$$;
create function pg_temp.cons(p_last_name text) returns public.consultations language sql security definer as $$
  select c.* from public.consultations c join public.patients p on p.id = c.patient_id
  where p.last_name = p_last_name order by c.consultation_number desc limit 1
$$;
create function pg_temp.care(p_label text) returns public.consultation_cares language sql security definer as $$
  select c.* from public.consultation_cares c where c.label = p_label order by c.created_at desc limit 1
$$;
create function pg_temp.sess(p_label text) returns public.consultation_care_sessions language sql security definer as $$
  select s.* from public.consultation_care_sessions s where s.care_id = (pg_temp.care(p_label)).id order by (s.status = 'RECORDED') desc, s.performed_at desc limit 1
$$;
create function pg_temp.arrive(p_last_name text) returns void language plpgsql as $$
begin
  perform pg_temp.login(2);
  perform public.open_encounter(pg_temp.pid(p_last_name), pg_temp.fac(), 'Fièvre', 'URGENT',
                                (select id from public.queues where code = 'CONSULTATION' and facility_id = pg_temp.fac()));
  perform pg_temp.login(5);
  perform public.start_ticket((public.call_ticket(pg_temp.tid(p_last_name))).id);
  perform public.start_consultation(pg_temp.tid(p_last_name));
end;
$$;
create function pg_temp.save(p_last_name text, p_cares jsonb, p_history text default null) returns public.consultations language sql as $$
  select public.save_consultation_draft((pg_temp.cons(p_last_name)).id, (pg_temp.cons(p_last_name)).updated_at, p_reason => 'Fièvre',
    p_diagnoses => '[{"free_text": "Paludisme", "diagnosis_type": "PRIMARY"}]', p_history_of_illness => p_history, p_cares => p_cares)
$$;
create function pg_temp.sign(p_last_name text) returns public.consultations language sql as $$
  select public.sign_consultation((pg_temp.cons(p_last_name)).id, (pg_temp.cons(p_last_name)).updated_at)
$$;
create function pg_temp.done(p_label text, p_dose text default null, p_src text default null, p_why text default null,
                             p_at timestamptz default null, p_products jsonb default '[]', p_req uuid default null)
returns public.consultation_care_sessions language sql as $$
  select public.record_consultation_care((pg_temp.care(p_label)).id, 'DONE', p_at, null, p_dose, null, p_src, p_products, null, p_why, p_req)
$$;
grant execute on all functions in schema pg_temp to authenticated;
create temp table t (k text, v uuid);
grant all on t to authenticated;

set local role authenticated;
select lives_ok($$select pg_temp.arrive('DOSSOU')$$, 'consultation ouverte');

-- Constantes : le médecin complète et corrige
select lives_ok($$select public.record_vital_signs(pg_temp.pid('DOSSOU'), pg_temp.fac(), (pg_temp.cons('DOSSOU')).encounter_id, p_temperature => 39)$$,
                'le médecin saisit les constantes');
select lives_ok($$select public.correct_vital_signs(v.id, v.updated_at, p_temperature => 39.5, p_heart_rate => 100)
                  from public.vital_signs v where v.patient_id = pg_temp.pid('DOSSOU') and v.temperature = 39$$, 'le médecin complète les constantes');
select is((select heart_rate::int from public.vital_signs where patient_id = pg_temp.pid('DOSSOU') and temperature = 39.5), 100, 'pouls ajouté');

-- Contrôles du plan de soins
select throws_ok($$select pg_temp.save('DOSSOU', '{}')$$, '22023', 'Plan de soins invalide.', 'liste attendue');
select throws_ok($$select pg_temp.save('DOSSOU', '[1]')$$, '22023', 'Soin invalide.', 'objet attendu');
select throws_ok($$select pg_temp.save('DOSSOU', '[{"care_type": "MASSAGE", "label": "x", "sessions_planned": 1}]')$$, '22023',
                 'Choisissez le type de soin.', 'type inconnu refusé');
select throws_ok($$select pg_temp.save('DOSSOU', '[{"care_type": "MEDICATION", "label": "Artésunate", "sessions_planned": 1}]')$$, '22023',
                 'Indiquez la dose.', 'dose obligatoire');
select throws_ok($$select pg_temp.save('DOSSOU', '[{"care_type": "DRESSING", "label": "Pansement"}]')$$, '22023',
                 'Nombre de fois : entre 1 et 60.', 'nombre de fois obligatoire');
select throws_ok($$select pg_temp.save('DOSSOU', '[{"care_type": "DRESSING", "label": "Pansement", "sessions_planned": 61}]')$$, '22023',
                 'Nombre de fois : entre 1 et 60.', 'nombre de fois borné');
select throws_ok($$select pg_temp.save('DOSSOU', '[{"care_type": "DRESSING", "label": "Pansement", "sessions_planned": 3}]')$$, '22023',
                 'Choisissez le rythme du soin.', 'rythme obligatoire');
select throws_ok($$select pg_temp.save('DOSSOU', (select jsonb_agg('{"care_type": "OTHER", "label": "x", "sessions_planned": 1}'::jsonb) from generate_series(1, 21)))$$,
                 '22023', 'Vingt soins au plus.', 'vingt soins au plus');

select lives_ok($$select pg_temp.save('DOSSOU', '[
  {"care_type": "MEDICATION", "label": "Artésunate", "dose": "120 mg", "route": "Intraveineuse", "sessions_planned": 3, "interval_hours": 12},
  {"care_type": "DRESSING", "label": "Pansement du genou", "sessions_planned": 2, "interval_hours": 48},
  {"care_type": "OTHER", "label": "Lavage de nez", "instructions": "Sérum physiologique", "sessions_planned": 1, "interval_hours": 24}]',
  ' Fièvre depuis 3 jours ')$$, 'plan de soins enregistré');
select is((pg_temp.cons('DOSSOU')).history_of_illness, 'Fièvre depuis 3 jours', 'histoire de la maladie enregistrée');
select lives_ok($$select public.save_consultation_draft((pg_temp.cons('DOSSOU')).id, (pg_temp.cons('DOSSOU')).updated_at, p_reason => 'Fièvre',
  p_diagnoses => '[{"free_text": "Paludisme", "diagnosis_type": "PRIMARY"}]')$$, 'ancien écran : ni histoire ni soins envoyés');
select is((pg_temp.cons('DOSSOU')).history_of_illness, 'Fièvre depuis 3 jours', 'l''histoire n''est pas effacée');
select throws_ok($$select pg_temp.save('DOSSOU', '[{"care_type": "OTHER", "label": "x", "sessions_planned": 1, "starts_on": "2026-02-31"}]')$$, '22023',
                 'Date de la première séance invalide.', 'date invalide');
select throws_ok($$select pg_temp.save('DOSSOU', jsonb_build_array(jsonb_build_object('care_type', 'OTHER', 'label', 'x', 'sessions_planned', 1, 'starts_on', current_date + 400)))$$,
                 '22023', 'La première séance doit être dans l''année.', 'date trop lointaine');
select is((pg_temp.care('Lavage de nez')).interval_hours, null, 'une seule fois : pas de rythme');
select is((pg_temp.care('Artésunate')).status, 'PLANNED', 'pas encore à faire');
select lives_ok($$select pg_temp.save('DOSSOU', null, 'Fièvre')$$, 'brouillon enregistré sans parler des soins');
select is((select count(*)::int from public.consultation_cares where consultation_id = (pg_temp.cons('DOSSOU')).id), 3, 'le plan de soins n''a pas changé');

-- Avant la signature : rien à faire
select pg_temp.login(16);
select is((select count(*)::int from public.consultation_care_board(pg_temp.fac())), 0, 'feuille de soins vide avant la signature');
select throws_ok($$select pg_temp.done('Lavage de nez')$$, '22023', 'La consultation n''est pas encore signée : ce soin n''est pas à faire.',
                 'pas de soin avant la signature');

select pg_temp.login(5);
select lives_ok($$select pg_temp.sign('DOSSOU')$$, 'consultation signée');
select is((pg_temp.care('Artésunate')).status, 'ACTIVE', 'le soin est à faire');

-- Droits
select pg_temp.login(3);
select throws_ok($$select * from public.consultation_care_board(pg_temp.fac())$$, '42501', null, 'l''aide-soignant ne voit pas la feuille de soins');
select is((select count(*)::int from public.consultation_cares), 0, 'ni les soins');
select throws_ok($$select pg_temp.done('Lavage de nez')$$, 'P0002', null, 'ni ne les note');
select pg_temp.login(5);
select throws_ok($$select pg_temp.done('Lavage de nez')$$, '42501', 'Vous n''avez pas le droit de noter un soin.', 'le médecin prescrit, l''infirmier note');
select pg_temp.login(16);
select throws_ok($$insert into public.consultation_care_sessions (organization_id, facility_id, care_id, outcome, performed_at, performed_by)
                   select organization_id, facility_id, id, 'DONE', now(), auth.uid() from public.consultation_cares limit 1$$, '42501', null,
                 'pas d''écriture directe');
select throws_ok($$select public.stop_consultation_care((pg_temp.care('Lavage de nez')).id, (pg_temp.care('Lavage de nez')).updated_at, 'x')$$,
                 '42501', 'Seul un médecin ou une sage-femme arrête un soin prescrit.', 'l''infirmier n''arrête pas un soin');

-- Feuille de soins
select is((select count(*)::int from public.consultation_care_board(pg_temp.fac())), 3, 'trois soins à faire');
select throws_ok($$select public.record_consultation_care((pg_temp.care('Lavage de nez')).id, 'NOT_DONE')$$, '22023',
                 'Indiquez pourquoi le soin n''est pas fait.', 'motif obligatoire');
select lives_ok($$select public.record_consultation_care((pg_temp.care('Lavage de nez')).id, 'NOT_DONE', null, 'Patient absent')$$, 'non fait');
select is((select last_not_done_reason::text from public.consultation_care_board(pg_temp.fac()) where label = 'Lavage de nez'), 'Patient absent',
          'reste à faire, avec le motif');
select lives_ok($$select pg_temp.done('Lavage de nez')$$, 'fait ensuite');
select is((select count(*)::int from public.consultation_care_board(pg_temp.fac()) where label = 'Lavage de nez'), 0, 'il n''est plus à faire');
select throws_ok($$select pg_temp.done('Lavage de nez')$$, '22023',
                 'Attention : toutes les séances prévues sont déjà faites. Si le soin a bien été fait, expliquez pourquoi et prévenez le médecin.',
                 'séance en trop : à expliquer');

select throws_ok($$select pg_temp.done('Artésunate')$$, '22023', 'Indiquez la dose donnée.', 'dose donnée obligatoire');
select throws_ok($$select pg_temp.done('Artésunate', '120 mg')$$, '22023',
                 'Choisissez le produit remis par la pharmacie, ou indiquez la provenance du médicament.', 'provenance obligatoire');
select throws_ok($$select pg_temp.done('Artésunate', '120 mg', 'PATIENT', null, now() - interval '1 day')$$, '22023',
                 'Heure du soin : après la signature de la consultation.', 'pas avant la signature');
select throws_like($$select pg_temp.done('Artésunate', '60 mg', 'PATIENT')$$, '%n''est pas la dose prescrite%', 'dose différente : à expliquer');
select lives_ok($$select pg_temp.done('Artésunate', '120MG', 'PATIENT', null, null, '[]', 'e0000000-0000-4000-8000-000000000001')$$, 'première séance');
select is((pg_temp.done('Artésunate', '120MG', 'PATIENT', null, null, '[]', 'e0000000-0000-4000-8000-000000000001')).id, (pg_temp.sess('Artésunate')).id,
          'même envoi : pas de doublon');
select throws_like($$select pg_temp.done('Artésunate', '120 mg', 'PATIENT')$$, '%la séance précédente est trop proche%moins d''une heure%',
                   'deuxième dose trop tôt : à expliquer');
select is((select sessions_done from public.consultation_care_board(pg_temp.fac()) where label = 'Artésunate'), 1, 'une séance faite');
select is((select due_at - last_done_at from public.consultation_care_board(pg_temp.fac()) where label = 'Artésunate'), interval '12 hours', 'prochaine dans 12 heures');
-- La dose de la feuille de soins compte aussi pour les urgences et l'hospitalisation.
reset role;
select is((select count(*)::int from app.patient_drug_times(pg_temp.pid('DOSSOU'), pg_temp.fac(), app.care_drug_key(null, 'Artésunate'))), 1,
          'la dose se voit des autres services');
set local role authenticated;

-- Erreur de saisie
select pg_temp.login(8);
select throws_ok($$select public.mark_consultation_care_error((pg_temp.sess('Artésunate')).id, (pg_temp.sess('Artésunate')).updated_at, 'Erreur')$$,
                 '42501', 'Seul l''auteur d''une saisie signale qu''elle est erronée.', 'un autre soignant ne signale pas');
select pg_temp.login(16);
select throws_ok($$select public.mark_consultation_care_error((pg_temp.sess('Artésunate')).id, (pg_temp.sess('Artésunate')).updated_at, ' ')$$,
                 '22023', 'Indiquez pourquoi la saisie est erronée.', 'motif obligatoire');
select lives_ok($$select public.mark_consultation_care_error((pg_temp.sess('Artésunate')).id, (pg_temp.sess('Artésunate')).updated_at, 'Mauvais patient')$$,
                'séance signalée erronée');
select is((select sessions_done from public.consultation_care_board(pg_temp.fac()) where label = 'Artésunate'), 0, 'la séance redevient à faire');

-- Produit de la pharmacie
select pg_temp.login(5);
insert into t select 'P', (public.submit_pharmacy_request(pg_temp.fac(), (select id from public.services where code = 'CONS'), 'Soins',
  (select jsonb_agg(jsonb_build_object('product_id', id, 'quantity', 3)) from public.pharmacy_products where code = 'ARTESUN-INJ'), p_patient_id => pg_temp.pid('DOSSOU'))).id;
select ok((select v from t where k = 'P') is not null, 'demande à la pharmacie');
select pg_temp.login(15);
select lives_ok($$select public.review_pharmacy_request((select v from t where k = 'P'), 'APPROVE', (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'P')),
  (select jsonb_agg(jsonb_build_object('item_id', id, 'quantity', 3)) from public.pharmacy_request_items where request_id = (select v from t where k = 'P')))$$, 'demande acceptée');
select lives_ok($$select public.serve_pharmacy_request((select v from t where k = 'P'),
  (select jsonb_agg(jsonb_build_object('item_id', id, 'quantity', 3)) from public.pharmacy_request_items where request_id = (select v from t where k = 'P')),
  '00000000-0000-4000-8000-000000001016')$$, 'produits remis');
insert into t select 'C', id from public.pharmacy_request_items where request_id = (select v from t where k = 'P');
select pg_temp.login(16);
select throws_like($$select pg_temp.done('Artésunate', '120 mg', null, null, null,
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'C'), 'quantity', 1)))$$,
  '%vérifiez que c''est le bon%', 'produit pas choisi par le médecin : à expliquer');
select lives_ok($$select pg_temp.done('Artésunate', '120 mg', null, 'Vérifié avec le médecin', null,
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'C'), 'quantity', 1)))$$,
  'séance avec un produit de la pharmacie');
select is((pg_temp.sess('Artésunate')).product_source, 'PHARMACY', 'provenance : pharmacie');
select throws_ok($$select public.mark_pharmacy_administration_error(a.id, 'Erreur', a.updated_at) from public.pharmacy_administrations a
                   where a.patient_id = pg_temp.pid('DOSSOU')$$, '22023', null, 'l''erreur se signale depuis la feuille de soins');
select is((select count(*)::int from public.consultation_unlinked_administrations(pg_temp.pid('DOSSOU'), pg_temp.fac())), 0, 'produit déjà rattaché');
select lives_ok($$select public.mark_consultation_care_error((pg_temp.sess('Artésunate')).id, (pg_temp.sess('Artésunate')).updated_at, 'Erreur')$$, 'séance erronée');
select is((select count(*)::int from public.pharmacy_administrations where patient_id = pg_temp.pid('DOSSOU') and status = 'RECORDED'), 0, 'produit rendu');

-- Un médicament utilisé pour un pansement s'explique, et compte dans les doses données
select throws_like($$select pg_temp.done('Pansement du genou', null, null, null, null,
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'C'), 'quantity', 1)))$$,
  '%un médicament qui n''est pas prescrit pour ce soin est utilisé (%', 'médicament sur un pansement : à expliquer');
select lives_ok($$select pg_temp.done('Pansement du genou', null, null, 'Erreur de préparation', null,
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'C'), 'quantity', 1)))$$, 'noté avec une explication');
select throws_like($$select pg_temp.done('Artésunate', '120 mg', 'PATIENT')$$, '%moins d''une heure%', 'la dose donnée avec le pansement compte');
select throws_like($$select public.record_consultation_care((pg_temp.care('Pansement du genou')).id, 'DONE', p_products =>
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'C'), 'quantity', 1)))$$, '%le produit utilisé a déjà été donné%', 'et dans l''autre sens');
select lives_ok($$select public.mark_consultation_care_error((pg_temp.sess('Pansement du genou')).id, (pg_temp.sess('Pansement du genou')).updated_at, 'Motif clinique')$$, 'séance erronée');
select is((select count(*)::int from public.pharmacy_administrations where patient_id = pg_temp.pid('DOSSOU') and error_reason like '%clinique%'), 0,
          'le motif clinique ne sort pas de la feuille de soins');

-- Arrêt par le médecin
select pg_temp.login(5);
select throws_ok($$select public.stop_consultation_care((pg_temp.care('Pansement du genou')).id, (pg_temp.care('Pansement du genou')).updated_at, null)$$,
                 '22023', 'Indiquez pourquoi le soin est arrêté.', 'motif obligatoire');
select lives_ok($$select public.stop_consultation_care((pg_temp.care('Pansement du genou')).id, (pg_temp.care('Pansement du genou')).updated_at, 'Plaie fermée')$$, 'soin arrêté');
select pg_temp.login(16);
select is((select count(*)::int from public.consultation_care_board(pg_temp.fac())), 1, 'il quitte la feuille de soins');
select throws_ok($$select pg_temp.done('Pansement du genou')$$, '22023',
                 'Le médecin a arrêté ce soin. S''il a été fait avant, indiquez l''heure.', 'soin arrêté : heure demandée');

-- Première séance plus tard, et urgences
select pg_temp.login(5);
select lives_ok($$select public.complete_ticket(pg_temp.tid('DOSSOU'))$$, 'passage terminé');
select lives_ok($$select pg_temp.arrive('TOSSOU')$$, 'autre consultation');
select lives_ok($$select pg_temp.save('TOSSOU', jsonb_build_array(jsonb_build_object('care_type', 'OTHER', 'label', 'Retrait des fils', 'sessions_planned', 1,
                                                                                    'starts_on', current_date + 10)))$$, 'soin dans dix jours');
select lives_ok($$select pg_temp.sign('TOSSOU')$$, 'signée');
select pg_temp.login(16);
select ok((select due_at > now() + interval '8 days' from public.consultation_care_board(pg_temp.fac()) where label = 'Retrait des fils'), 'prévu dans dix jours');

select pg_temp.login(17);
select lives_ok($$select public.register_emergency_arrival(pg_temp.pid('ADJOVI'), pg_temp.fac(), 'Chute', 'WALK_IN');
                  select public.start_emergency_care(v.id, v.updated_at) from public.emergency_visits v where v.patient_id = pg_temp.pid('ADJOVI')$$, 'passage aux urgences');
select throws_ok($$select pg_temp.save('ADJOVI', '[{"care_type": "OTHER", "label": "x", "sessions_planned": 1}]')$$, '22023',
                 'Ce patient est aux urgences : prescrivez ses soins dans le dossier des urgences.', 'aux urgences : pas de plan de soins ici');

-- Rien ne s'efface
reset role;
select throws_ok($$delete from public.consultation_care_sessions$$, '22023', null, 'une séance ne s''efface pas');
select throws_ok($$update public.consultation_cares set dose = '1 g' where label = 'Artésunate'$$, '22023', null, 'un soin prescrit ne se modifie pas');

select * from finish();
rollback;
