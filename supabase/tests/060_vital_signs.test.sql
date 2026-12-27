-- Constantes : saisie dans le circuit, contrôles, correction, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(33);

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
create function pg_temp.eid(p_last_name text) returns uuid language sql security definer as $$
  select e.id from public.encounters e join public.patients p on p.id = e.patient_id
  where p.last_name = p_last_name and e.status = 'OPEN'
$$;
create function pg_temp.tid(p_last_name text) returns uuid language sql security definer as $$
  select t.id from public.queue_tickets t join public.patients p on p.id = t.patient_id
  where p.last_name = p_last_name and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.qid(text), pg_temp.eid(text),
  pg_temp.tid(text) to authenticated;

select has_table('public', 'vital_signs', 'la table vital_signs existe');

set local role authenticated;

-- Venue ouverte par l'accueil, patient appelé et pris en charge aux constantes.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.open_encounter(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101')$$,
                'venue ouverte');
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101', p_weight => 70)$$,
  '42501', 'Vous n''avez pas le droit de saisir des constantes dans cet établissement.',
  'l''accueil ne saisit pas de constantes'
);
select is((select count(*)::int from public.vital_signs), 0, 'l''accueil ne voit pas les constantes');

select pg_temp.login('00000000-0000-4000-8000-000000001003');
select lives_ok($$select public.start_ticket(t.id) from public.call_next_ticket(pg_temp.qid('VITALS')) t$$,
                'patient pris en charge aux constantes');

-- Contrôles
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101', pg_temp.eid('DOSSOU'))$$,
  '22023', 'Saisissez au moins une mesure.', 'au moins une mesure'
);
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101', p_temperature => 52)$$,
  '22023', 'Température invalide (30 à 45 °C).', 'température impossible refusée'
);
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101', p_systolic_bp => 120)$$,
  '22023', 'Saisissez les deux chiffres de la tension.', 'tension incomplète refusée'
);
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                     p_systolic_bp => 80, p_diastolic_bp => 120)$$,
  '22023', 'La minima doit être inférieure à la maxima.', 'minima supérieure à la maxima refusée'
);
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                     p_oxygen_saturation => 120)$$,
  '22023', 'Saturation invalide (50 à 100 %).', 'saturation impossible refusée'
);
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                     pg_temp.eid('DOSSOU'), p_weight => 60)$$,
  '22023', 'Cette venue ne correspond pas à ce patient.', 'la venue doit être celle du patient'
);
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                     pg_temp.eid('DOSSOU'), p_weight => 60, p_complete_ticket_id => gen_random_uuid())$$,
  '22023', 'Ce ticket ne correspond pas à cette venue.', 'le ticket doit être celui de la venue'
);
select throws_ok(
  $$insert into public.vital_signs (organization_id, facility_id, patient_id, recorded_by, weight)
    values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
            pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000001003', 70)$$,
  '42501', null, 'aucune écriture directe'
);

-- Saisie + fin du passage en une seule opération
select lives_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      pg_temp.eid('DOSSOU'), p_temperature => 38.4, p_heart_rate => 96, p_systolic_bp => 135, p_diastolic_bp => 85,
      p_oxygen_saturation => 97, p_weight => 72.5, p_height => 175, p_notes => 'Fièvre depuis 3 jours',
      p_complete_ticket_id => pg_temp.tid('DOSSOU'))$$,
  'l''aide-soignant enregistre les constantes et termine le passage'
);
select is((select bmi from public.vital_signs where patient_id = pg_temp.pid('DOSSOU')), 23.7::numeric,
          'l''IMC est calculé (72,5 kg, 175 cm)');
select is((select recorded_by::text from public.vital_signs where patient_id = pg_temp.pid('DOSSOU')),
          '00000000-0000-4000-8000-000000001003', 'l''auteur de la saisie est enregistré');
select is((select q.code::text from public.queue_tickets t join public.queues q on q.id = t.queue_id
           where t.patient_id = pg_temp.pid('DOSSOU') and t.status = 'WAITING'),
          'CASHIER', 'le patient est passé à la caisse');
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      pg_temp.eid('DOSSOU'), p_weight => 72, p_complete_ticket_id => (
        select id from public.queue_tickets where patient_id = pg_temp.pid('DOSSOU') and status = 'COMPLETED'))$$,
  '22023', 'Ce patient n''est pas en cours de prise en charge.',
  'un ticket déjà terminé ne peut pas être terminé à nouveau (et rien n''est enregistré)'
);
select is((select count(*)::int from public.vital_signs), 1, 'la saisie refusée n''a rien laissé');

-- Correction
select throws_ok(
  $$select public.correct_vital_signs(v.id, v.updated_at - interval '1 second', p_weight => 73)
    from public.vital_signs v where v.patient_id = pg_temp.pid('DOSSOU')$$,
  '40001', 'Cette saisie a été modifiée entre-temps. Rechargez-la avant de la corriger.',
  'une saisie modifiée entre-temps n''est pas écrasée'
);
select lives_ok(
  $$select public.correct_vital_signs(v.id, v.updated_at, p_temperature => 38.4, p_heart_rate => 96,
      p_systolic_bp => 135, p_diastolic_bp => 85, p_oxygen_saturation => 97, p_weight => 73.5, p_height => 175)
    from public.vital_signs v where v.patient_id = pg_temp.pid('DOSSOU')$$,
  'l''aide-soignant corrige le poids'
);
select is((select weight from public.vital_signs where patient_id = pg_temp.pid('DOSSOU')), 73.5::numeric,
          'le poids corrigé est enregistré');
select is((select notes from public.vital_signs where patient_id = pg_temp.pid('DOSSOU')), null,
          'la correction remplace toute la saisie (remarque vidée)');
select lives_ok(
  $$select public.correct_vital_signs(v.id, v.updated_at, p_entered_in_error => true)
    from public.vital_signs v where v.patient_id = pg_temp.pid('DOSSOU')$$,
  'une saisie faite sur le mauvais patient est annulée'
);
select throws_ok(
  $$select public.correct_vital_signs(v.id, v.updated_at, p_weight => 70)
    from public.vital_signs v where v.patient_id = pg_temp.pid('DOSSOU')$$,
  '22023', 'Cette saisie a déjà été annulée.', 'une saisie annulée ne se corrige plus'
);

-- Venue terminée ou annulée, ticket d'un autre poste
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      pg_temp.eid('DOSSOU'), p_weight => 72, p_complete_ticket_id => pg_temp.tid('DOSSOU'))$$,
  '22023', 'Ce ticket ne correspond pas à cette venue.', 'on ne termine pas ici le ticket d''un autre poste (caisse)'
);
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.cancel_encounter(pg_temp.eid('DOSSOU'), 'Reparti')$$, 'venue annulée');
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select throws_ok(
  $$select public.record_vital_signs(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      (select id from public.encounters where patient_id = pg_temp.pid('DOSSOU')), p_weight => 72)$$,
  '22023', 'Cette venue est terminée ou annulée.', 'pas de saisie sur une venue annulée'
);

-- Saisie hors circuit par le médecin ; lecture par rôle
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok(
  $$select public.record_vital_signs(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                     p_systolic_bp => 150, p_diastolic_bp => 95)$$,
  'le médecin saisit une tension hors circuit'
);
select is((select count(*)::int from public.vital_signs), 2, 'le médecin voit les constantes');
select pg_temp.login('00000000-0000-4000-8000-000000001007');
select throws_ok(
  $$select public.correct_vital_signs(v.id, v.updated_at, p_weight => 70)
    from public.vital_signs v where v.patient_id = pg_temp.pid('HOUNKPÈ')$$,
  '42501', 'Vous n''avez pas le droit de corriger des constantes.', 'l''anesthésiste ne corrige pas (pas vitals.update)'
);
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((select count(*)::int from public.vital_signs), 0, 'le caissier ne voit pas les constantes');
select pg_temp.login('00000000-0000-4000-8000-000000001001');
select is((select count(*)::int from public.audit_logs where module = 'vitals'), 0,
          'l''administrateur ne voit pas l''historique des constantes');

select * from finish();
rollback;
