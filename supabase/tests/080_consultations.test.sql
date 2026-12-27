-- Consultation : brouillon, diagnostics, ordonnance, signature, avenant, reprise, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(88);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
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
create function pg_temp.cons(p_last_name text) returns public.consultations language sql security definer as $$
  select c.* from public.consultations c join public.patients p on p.id = c.patient_id where p.last_name = p_last_name
$$;
create function pg_temp.diag(p_code text) returns uuid language sql security definer as $$
  select id from public.diagnoses where code = p_code
$$;
create function pg_temp.med(p_code text) returns uuid language sql security definer as $$
  select id from public.medications where code = p_code
$$;
-- Brouillon type : motif, B54 principal, une ligne d'ordonnance.
create function pg_temp.save(p_last_name text, p_diagnoses jsonb, p_items jsonb default '[]',
                             p_follow_up date default null) returns public.consultations language sql as $$
  select public.save_consultation_draft((pg_temp.cons(p_last_name)).id, (pg_temp.cons(p_last_name)).updated_at,
                                        'Fièvre depuis 3 jours', 'T 39 °C, pas de raideur de nuque',
                                        'Traitement antipaludique', p_follow_up, p_diagnoses, p_items, 'À jeun')
$$;
-- Tout ticket (même terminé) d'un patient.
create function pg_temp.any_tid(p_last_name text) returns uuid language sql security definer as $$
  select t.id from public.queue_tickets t join public.patients p on p.id = t.patient_id
  where p.last_name = p_last_name order by t.created_at desc limit 1
$$;
grant execute on function pg_temp.any_tid(text) to authenticated;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.qid(text), pg_temp.tid(text),
  pg_temp.cons(text), pg_temp.diag(text), pg_temp.med(text), pg_temp.save(text, jsonb, jsonb, date) to authenticated;

select has_table('public', 'consultations', 'la table consultations existe');
select ok((select count(*) from public.diagnoses) >= 40, 'au moins 40 diagnostics CIM-10 de démonstration');
select ok((select count(*) from public.medications) >= 40, 'au moins 40 médicaments de démonstration');

set local role authenticated;

-- Urgence envoyée directement au médecin ; le médecin l'appelle et la prend en charge.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.open_encounter(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                               'Fièvre', 'URGENT', pg_temp.qid('CONSULTATION'))$$,
                'urgence envoyée en consultation');
select throws_ok($$select public.start_consultation(pg_temp.tid('DOSSOU'))$$, '42501',
                 'Vous ne pouvez pas servir les patients de cette file.', 'l''accueil ne consulte pas');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.start_consultation(pg_temp.tid('DOSSOU'))$$, '22023',
                 'Indiquez d''abord que le patient est présent.', 'il faut d''abord prendre le patient en charge');
select lives_ok($$select public.start_ticket(t.id) from public.call_next_ticket(pg_temp.qid('CONSULTATION')) t$$,
                'patient pris en charge par le médecin');
select throws_ok($$select public.complete_ticket(pg_temp.tid('DOSSOU'))$$, '22023',
                 'La consultation n''est pas encore signée : utilisez « Consulter ».',
                 '« Terminer » est refusé tant que la consultation n''est pas signée');

-- Brouillon
select lives_ok($$select public.start_consultation(pg_temp.tid('DOSSOU'))$$, 'brouillon ouvert');
select is(array[(pg_temp.cons('DOSSOU')).status::text, (pg_temp.cons('DOSSOU')).reason::text,
                (pg_temp.cons('DOSSOU')).doctor_id::text],
          array['DRAFT', 'Fièvre', '00000000-0000-4000-8000-000000001005'],
          'brouillon du médecin, motif repris de la venue');
select ok((pg_temp.cons('DOSSOU')).consultation_number like 'CON-2026-%', 'numéro CON attribué');
select is((select id from public.start_consultation(pg_temp.tid('DOSSOU'))), (pg_temp.cons('DOSSOU')).id,
          'rouvrir rend le même brouillon');

-- Contrôles de saisie
select throws_ok($$select public.save_consultation_draft((pg_temp.cons('DOSSOU')).id, now() - interval '1 day')$$,
                 '40001', 'Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.',
                 'modification concurrente refusée');
select throws_ok($$select pg_temp.save('DOSSOU', jsonb_build_array(
                     jsonb_build_object('diagnosis_id', pg_temp.diag('B54'), 'diagnosis_type', 'PRIMARY'),
                     jsonb_build_object('diagnosis_id', pg_temp.diag('R51'), 'diagnosis_type', 'PRIMARY')))$$,
                 '22023', 'Un seul diagnostic principal.', 'un seul diagnostic principal');
select throws_ok($$select pg_temp.save('DOSSOU', jsonb_build_array(
                     jsonb_build_object('diagnosis_id', pg_temp.diag('B54'), 'free_text', 'Palu')))$$,
                 '22023', 'Chaque diagnostic est soit choisi dans la liste, soit écrit en clair.',
                 'code OU texte libre, pas les deux');
select throws_ok($$select pg_temp.save('DOSSOU', jsonb_build_array(
                     jsonb_build_object('diagnosis_id', gen_random_uuid())))$$,
                 '22023', 'Ce diagnostic n''existe pas dans la liste.', 'diagnostic inconnu refusé');
select throws_ok($$select pg_temp.save('DOSSOU', jsonb_build_array(
                     jsonb_build_object('diagnosis_id', pg_temp.diag('B54')),
                     jsonb_build_object('diagnosis_id', pg_temp.diag('B54'))))$$,
                 '22023', 'Le même diagnostic est saisi deux fois.', 'doublon refusé');
select throws_ok($$select pg_temp.save('DOSSOU', '[]', jsonb_build_array(jsonb_build_object('dosage', '1 cp')))$$,
                 '22023', 'Chaque ligne d''ordonnance a un médicament, choisi dans la liste ou écrit en clair.',
                 'ligne d''ordonnance sans médicament refusée');
select throws_ok($$select pg_temp.save('DOSSOU', '[]', '[]', current_date - 1)$$,
                 '22023', 'La date de contrôle doit être dans les 2 prochaines années.', 'date de contrôle passée refusée');

-- Saisie complète (diagnostic secondaire seulement, pour tester la signature)
select lives_ok($$select pg_temp.save('DOSSOU', jsonb_build_array(
                    jsonb_build_object('free_text', 'Suspicion de typhoïde', 'diagnosis_type', 'SECONDARY')),
                  jsonb_build_array(
                    jsonb_build_object('medication_id', pg_temp.med('ACT-AL'), 'dosage', '4 comprimés',
                                       'frequency', '2 fois par jour', 'duration', '3 jours', 'quantity', '1 boîte'),
                    jsonb_build_object('free_text', 'Sirop maison', 'dosage', '1 cuillère')),
                  current_date + 7)$$, 'brouillon enregistré');
select is((select count(*)::int from public.prescription_items), 2, 'ordonnance de 2 lignes');
select is(array[(select status::text from public.prescriptions), coalesce((select prescription_number from public.prescriptions), '-')],
          array['DRAFT', '-'], 'ordonnance en brouillon, sans numéro');
select throws_ok($$select public.sign_consultation((pg_temp.cons('DOSSOU')).id, (pg_temp.cons('DOSSOU')).updated_at)$$,
                 '22023', 'Indiquez le diagnostic principal avant de signer.', 'diagnostic principal obligatoire');
select lives_ok($$select pg_temp.save('DOSSOU', jsonb_build_array(
                    jsonb_build_object('diagnosis_id', pg_temp.diag('B54'), 'diagnosis_type', 'PRIMARY'),
                    jsonb_build_object('free_text', 'Suspicion de typhoïde')),
                  jsonb_build_array(jsonb_build_object('medication_id', pg_temp.med('ACT-AL'), 'dosage', '4 comprimés')))$$,
                'brouillon complété (remplace tout)');
select is((select count(*)::int from public.consultation_diagnoses), 2, 'diagnostics remplacés, pas ajoutés');
select is((select count(*)::int from public.prescription_items), 1, 'lignes d''ordonnance remplacées');

-- Droits : un autre médecin, l'anesthésiste (lecture seule), l'aide-soignant, le caissier
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select public.start_consultation(pg_temp.tid('DOSSOU'))$$, '22023',
                 'Cette consultation est en cours de rédaction par Dr Mensah Généraliste. Reprenez-la si ce médecin est absent.',
                 'un confrère voit qui rédige');
select throws_ok($$select pg_temp.save('DOSSOU', '[]')$$, '42501',
                 'Cette consultation est rédigée par un autre médecin : reprenez-la d''abord.',
                 'un confrère ne modifie pas le brouillon');
select pg_temp.login('00000000-0000-4000-8000-000000001007');
select is((select count(*)::int from public.consultations), 1, 'l''anesthésiste lit les consultations');
select throws_ok($$select pg_temp.save('DOSSOU', '[]')$$, '42501',
                 'Vous n''avez pas le droit de rédiger une consultation.', 'l''anesthésiste ne rédige pas');
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select is((select count(*)::int from public.consultations) + (select count(*)::int from public.prescriptions)
          + (select count(*)::int from public.consultation_diagnoses), 0,
          'l''aide-soignant ne voit pas le contenu clinique');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((select count(*)::int from public.consultations), 0, 'le caissier ne voit pas les consultations');

-- Signature
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select public.sign_consultation((pg_temp.cons('DOSSOU')).id, (pg_temp.cons('DOSSOU')).updated_at,
                                                  pg_temp.tid('DOSSOU'))$$, 'consultation signée et passage terminé');
select is(array[(pg_temp.cons('DOSSOU')).status::text, (pg_temp.cons('DOSSOU')).signed_by::text],
          array['SIGNED', '00000000-0000-4000-8000-000000001005'], 'signée par le médecin');
select ok((select prescription_number from public.prescriptions) like 'ORD-2026-%', 'ordonnance numérotée ORD');
select is((select e.status::text from public.encounters e where e.id = (pg_temp.cons('DOSSOU')).encounter_id),
          'COMPLETED', 'la venue est terminée');
select throws_ok($$select pg_temp.save('DOSSOU', '[]')$$, '22023',
                 'Cette consultation est signée : ajoutez un avenant.', 'plus de modification après signature');
select throws_ok($$select public.sign_consultation((pg_temp.cons('DOSSOU')).id, (pg_temp.cons('DOSSOU')).updated_at)$$,
                 '22023', 'Cette consultation est déjà signée.', 'pas de double signature');

-- Avenant
select throws_ok($$select public.add_consultation_addendum((pg_temp.cons('DOSSOU')).id, '   ')$$, '22023',
                 'Écrivez l''avenant (4 000 caractères au plus).', 'avenant vide refusé');
select lives_ok($$select public.add_consultation_addendum((pg_temp.cons('DOSSOU')).id,
                                                          'Goutte épaisse positive, traitement confirmé.')$$,
                'avenant ajouté');
select pg_temp.login('00000000-0000-4000-8000-000000001007');
select throws_ok($$select public.add_consultation_addendum((pg_temp.cons('DOSSOU')).id, 'x')$$, '42501',
                 'Vous n''avez pas le droit d''ajouter un avenant.', 'l''anesthésiste n''ajoute pas d''avenant');
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select throws_ok($$select public.add_consultation_addendum((pg_temp.cons('DOSSOU')).id, 'x')$$, '42501',
                 'Vous n''avez pas le droit d''ajouter un avenant.', 'l''aide-soignant n''ajoute pas d''avenant');

-- Verrou en base : même le propriétaire des tables ne modifie plus une consultation signée.
reset role;
select throws_ok($$update public.consultations set clinical_notes = 'x' where id = (pg_temp.cons('DOSSOU')).id$$,
                 '22023', 'Cette consultation est signée : ajoutez un avenant.', 'consultation signée verrouillée en base');
select throws_ok($$delete from public.consultation_diagnoses where consultation_id = (pg_temp.cons('DOSSOU')).id$$,
                 '22023', 'Cette consultation est signée : ajoutez un avenant.', 'diagnostics signés verrouillés en base');
select throws_ok($$update public.prescription_items set dosage = 'x'$$,
                 '22023', 'Cette consultation est signée : ajoutez un avenant.', 'ordonnance signée verrouillée en base');
select throws_ok($$delete from public.consultation_addenda$$,
                 '22023', 'Cette consultation est signée : ajoutez un avenant.', 'avenant jamais effacé');
set local role authenticated;

-- Reprise du brouillon d'un confrère absent
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.open_encounter(pg_temp.pid('ADJOVI'), '00000000-0000-4000-8000-000000000101',
                                               'Toux', 'URGENT', pg_temp.qid('CONSULTATION'))$$,
                'deuxième urgence');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select public.start_consultation(t.id)
                  from public.start_ticket((select id from public.call_next_ticket(pg_temp.qid('CONSULTATION')))) t$$,
                'brouillon du médecin');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select public.take_over_consultation((pg_temp.cons('ADJOVI')).id, '')$$, '22023',
                 'Indiquez pourquoi vous reprenez cette consultation (200 caractères au plus).', 'motif de reprise obligatoire');
select lives_ok($$select public.take_over_consultation((pg_temp.cons('ADJOVI')).id, 'Dr Mensah appelé au bloc')$$,
                'le chirurgien reprend le brouillon');
select is((pg_temp.cons('ADJOVI')).doctor_id::text, '00000000-0000-4000-8000-000000001006', 'il en devient l''auteur');
select is((pg_temp.cons('ADJOVI')).takeover_reason::text, 'Dr Mensah appelé au bloc', 'motif gardé dans la consultation');
reset role;
select is((select payload ? 'reason' from public.domain_events where event_type = 'consultation.taken_over'), false,
          'le motif (texte libre) n''est pas dans l''événement');
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.sign_consultation((pg_temp.cons('ADJOVI')).id, (pg_temp.cons('ADJOVI')).updated_at)$$,
                 '42501', 'Seul le médecin qui rédige la consultation peut la signer.',
                 'l''ancien auteur ne signe plus');

-- Contrôles du brouillon (chirurgien, auteur du brouillon d'ADJOVI)
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select public.save_consultation_draft((pg_temp.cons('ADJOVI')).id, (pg_temp.cons('ADJOVI')).updated_at,
                     null, null, null, null, '{}'::jsonb)$$,
                 '22023', 'Liste de diagnostics invalide.', 'liste de diagnostics qui n''est pas une liste refusée');
select throws_ok($$select pg_temp.save('ADJOVI', '[{"free_text": 42}]')$$,
                 '22023', 'Diagnostic libre : texte attendu.', 'diagnostic libre numérique refusé');
select throws_ok($$select pg_temp.save('ADJOVI', '[{"diagnosis_id": 42}]')$$,
                 '22023', 'Diagnostic invalide.', 'identifiant de diagnostic numérique refusé');
select throws_ok($$select pg_temp.save('ADJOVI', '[{"free_text": "Toux"}]', '[{"medication_id": {"a": 1}}]')$$,
                 '22023', 'Médicament invalide.', 'identifiant de médicament non textuel refusé');
select throws_ok($$select pg_temp.save('ADJOVI', '[{"free_text": "Toux"}]', '[{"free_text": "Sirop", "dosage": 5}]')$$,
                 '22023', 'Dose : texte attendu.', 'dose numérique refusée');
select throws_ok($$select pg_temp.save('ADJOVI', jsonb_build_array(
                     jsonb_build_object('diagnosis_id', pg_temp.diag('R51'), 'diagnosis_type', 'PRIMARY')))$$,
                 '22023', 'Ajoutez au moins un médicament pour écrire des consignes d''ordonnance.',
                 'consignes sans médicament refusées (plus d''effacement silencieux)');
select lives_ok($$select pg_temp.save('ADJOVI', '[{"free_text": "Toux", "diagnosis_type": "PRIMARY"}]',
                                      '[{"free_text": "Sirop"}]')$$, 'brouillon avec ordonnance');
select lives_ok($$select public.save_consultation_draft((pg_temp.cons('ADJOVI')).id, (pg_temp.cons('ADJOVI')).updated_at,
                    null, null, null, null, '[{"free_text": "Toux", "diagnosis_type": "PRIMARY"}]', '[]')$$,
                'brouillon sans motif et sans médicament');
select is((select count(*)::int from public.prescriptions where consultation_id = (pg_temp.cons('ADJOVI')).id), 0,
          'liste vide : l''ordonnance du brouillon est supprimée');
select throws_ok($$select public.sign_consultation((pg_temp.cons('ADJOVI')).id, (pg_temp.cons('ADJOVI')).updated_at)$$,
                 '22023', 'Indiquez le motif de la consultation avant de signer.', 'motif obligatoire pour signer');
select lives_ok($$select pg_temp.save('ADJOVI', '[{"free_text": "Toux", "diagnosis_type": "PRIMARY"}]',
                                      '[{"free_text": "Sirop"}]')$$, 'motif ajouté');
select throws_ok($$select public.sign_consultation((pg_temp.cons('ADJOVI')).id, (pg_temp.cons('ADJOVI')).updated_at,
                                                   pg_temp.any_tid('DOSSOU'))$$,
                 '22023', 'Ce ticket ne correspond pas à cette consultation.', 'ticket d''une autre venue refusé');
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select throws_ok($$select public.sign_consultation((pg_temp.cons('ADJOVI')).id, now())$$, '42501',
                 'Vous n''avez pas le droit de signer une consultation.', 'l''aide-soignant ne signe pas');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select pg_temp.save('ADJOVI', '[]')$$, '42501',
                 'Vous n''avez pas le droit de rédiger une consultation.', 'le caissier ne rédige pas');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select public.sign_consultation((pg_temp.cons('ADJOVI')).id, (pg_temp.cons('ADJOVI')).updated_at)$$,
                'signée sans terminer le passage');

-- Annulation de la venue : refusée après signature ; un brouillon devient intouchable.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok($$select public.cancel_encounter((pg_temp.cons('ADJOVI')).encounter_id, 'Erreur')$$, '22023',
                 'Le médecin a déjà signé la consultation de cette venue : elle ne peut plus être annulée.',
                 'venue avec consultation signée non annulable');
select lives_ok($$select public.open_encounter(pg_temp.pid('TOSSOU'), '00000000-0000-4000-8000-000000000101',
                                               'Céphalées', 'URGENT', pg_temp.qid('CONSULTATION'))$$, 'troisième urgence');
select pg_temp.login('00000000-0000-4000-8000-000000001010');
select lives_ok($$select public.start_ticket(t.id) from public.call_ticket(pg_temp.tid('TOSSOU')) t$$,
                'TOSSOU pris en charge par le gynécologue');
reset role;
update public.patients set status = 'DECEASED' where last_name = 'TOSSOU';
set local role authenticated;
select throws_ok($$select public.start_consultation(pg_temp.tid('TOSSOU'))$$, '22023',
                 'Ce patient est enregistré comme décédé.', 'pas de nouvelle consultation pour un patient décédé');
reset role;
update public.patients set status = 'ACTIVE' where last_name = 'TOSSOU';
set local role authenticated;
select lives_ok($$select public.start_consultation(pg_temp.tid('TOSSOU'))$$, 'brouillon de TOSSOU');
reset role;
update public.patients set status = 'DECEASED' where last_name = 'TOSSOU';
set local role authenticated;
select is((select id from public.start_consultation(pg_temp.tid('TOSSOU'))), (pg_temp.cons('TOSSOU')).id,
          'décès pendant la venue : le médecin rouvre quand même son brouillon');
reset role;
update public.patients set status = 'ACTIVE' where last_name = 'TOSSOU';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.cancel_encounter((pg_temp.cons('TOSSOU')).encounter_id, 'Patient reparti')$$,
                'venue avec brouillon annulée');
select pg_temp.login('00000000-0000-4000-8000-000000001010');
select throws_ok($$select pg_temp.save('TOSSOU', '[{"free_text": "Migraine", "diagnosis_type": "PRIMARY"}]')$$, '22023',
                 'Cette venue est terminée ou annulée : la consultation ne peut plus être modifiée.',
                 'brouillon d''une venue annulée non modifiable');
select throws_ok($$select public.sign_consultation((pg_temp.cons('TOSSOU')).id, (pg_temp.cons('TOSSOU')).updated_at)$$,
                 '22023', 'Cette venue est terminée ou annulée : la consultation ne peut plus être signée.',
                 'brouillon d''une venue annulée non signable');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select public.take_over_consultation((pg_temp.cons('TOSSOU')).id, 'Absent')$$, '22023',
                 'Cette venue est terminée ou annulée : la consultation ne peut plus être modifiée.',
                 'pas de reprise du brouillon d''une venue annulée');
reset role;
select throws_ok($$insert into public.prescriptions (organization_id, facility_id, patient_id, consultation_id, prescriber_id)
                   select organization_id, facility_id, patient_id, id, doctor_id from public.consultations
                   where id = (pg_temp.cons('ADJOVI')).id$$,
                 '22023', 'Cette consultation est signée : ajoutez un avenant.',
                 'pas de nouvelle ordonnance sur une consultation signée (en base)');
select throws_ok($$truncate public.consultation_addenda$$, '22023',
                 'Les consultations ne s''effacent pas en masse.', 'pas d''effacement en masse');
set local role authenticated;

-- Journal d'audit : contenu clinique réservé à consultation.view
select pg_temp.login('00000000-0000-4000-8000-000000001001');
select is((select count(*)::int from public.audit_logs where module = 'consultation'), 0,
          'l''administrateur ne lit pas l''audit des consultations');

-- Journal des consultations : qui, quoi, quand, pour l'administrateur ; rien de médical.
-- (une seule transaction ici : on étale les heures pour distinguer les gestes)
reset role;
update public.audit_logs set occurred_at = now() - make_interval(secs => ((select max(id) from public.audit_logs) - id) * 0.001)
where module = 'consultation';
set local role authenticated;
select set_eq($$select distinct action from public.consultation_journal('00000000-0000-4000-8000-000000000101', current_date - 1, current_date + 1)
                where action in ('STARTED', 'DRAFT_SAVED', 'SIGNED', 'ADDENDUM_ADDED')$$,
              array['STARTED', 'DRAFT_SAVED', 'SIGNED', 'ADDENDUM_ADDED'], 'le journal nomme chaque geste');
select is((select count(*)::int from public.consultation_journal('00000000-0000-4000-8000-000000000101', current_date - 1, current_date + 1,
                                                                 (pg_temp.cons('ADJOVI')).consultation_number) where action = 'SIGNED'),
          1, 'recherche par numéro de consultation');
select ok((select bool_and(user_name is not null and patient_number is not null)
           from public.consultation_journal('00000000-0000-4000-8000-000000000101', current_date - 1, current_date + 1)),
          'chaque ligne nomme l''agent et le dossier');
select is((select count(*)::int from public.consultation_journal('00000000-0000-4000-8000-000000000101', current_date - 1, current_date + 1, null,
                                                                 now() - interval '1 day')), 0, 'la suite du journal part de l''heure donnée');
select throws_ok($$select * from public.consultation_journal('00000000-0000-4000-8000-000000000101', current_date, current_date - 1)$$,
                 '22023', 'Choisissez une période d''un an au plus.', 'période contrôlée');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select * from public.consultation_journal('00000000-0000-4000-8000-000000000101', current_date, current_date)$$,
                 '42501', 'Vous n''avez pas le droit de lire le journal des actions.', 'un médecin ne lit pas le journal');

select * from finish();
rollback;
