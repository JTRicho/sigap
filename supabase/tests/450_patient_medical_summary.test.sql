-- Résumé médical du patient : droits, « aucune connue » contre « non renseigné », clôture, reprise dans les séjours.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(47);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.allergy(p_substance text) returns public.patient_allergies language sql security definer as $$
  select a.* from public.patient_allergies a where a.patient_id = pg_temp.pid('DOSSOU') and a.substance = p_substance
  order by a.created_at desc limit 1
$$;
create function pg_temp.summary() returns public.patient_medical_summaries language sql security definer as $$
  select s.* from public.patient_medical_summaries s where s.patient_id = pg_temp.pid('DOSSOU')
$$;
do $$
begin
  execute (select string_agg(format('grant execute on function %s to authenticated', p.oid::regprocedure), ';')
           from pg_proc p where p.pronamespace = pg_my_temp_schema());
end;
$$;

-- Droits par rôle ----------------------------------------------------------------------------
select set_eq(
  $$select r.code::text from public.role_permissions rp join public.roles r on r.id = rp.role_id
    join public.permissions p on p.id = rp.permission_id where p.code = 'patient.edit_medical'$$,
  array['MEDECIN_GENERALISTE', 'CHIRURGIEN', 'ANESTHESISTE', 'URGENTISTE', 'GYNECOLOGUE', 'SAGE_FEMME', 'INFIRMIER'],
  'les médecins, la sage-femme et l''infirmier complètent le résumé médical'
);
select set_eq(
  $$select r.code::text from public.role_permissions rp join public.roles r on r.id = rp.role_id
    join public.permissions p on p.id = rp.permission_id where p.code = 'patient.view_medical'
      and r.code not in ('MEDECIN_GENERALISTE', 'CHIRURGIEN', 'ANESTHESISTE', 'URGENTISTE', 'GYNECOLOGUE', 'SAGE_FEMME', 'INFIRMIER')$$,
  array['PHARMACIEN', 'RADIOLOGUE', 'MANIPULATEUR_RADIO'],
  'la pharmacie et la radiologie lisent le résumé sans le modifier'
);

set local role authenticated;

-- L'accueil ne lit ni n'écrit ----------------------------------------------------------------
select pg_temp.login(2);
select throws_ok($$select public.add_patient_allergy(pg_temp.pid('DOSSOU'), 'Pénicilline', 'MEDICATION')$$, '42501',
                 'Vous n''avez pas le droit de compléter le résumé médical.', 'l''accueil n''écrit pas une allergie');
select throws_ok($$select * from public.patient_medical_mentions(pg_temp.pid('DOSSOU'))$$, '42501',
                 'Vous n''avez pas le droit de lire le résumé médical.', 'l''accueil ne lit pas les allergies écrites ailleurs');

-- Médecin : aucune connue, puis une allergie ---------------------------------------------------
select pg_temp.login(5);
select is((select count(*)::int from public.patient_medical_summaries where patient_id = pg_temp.pid('DOSSOU')), 0, 'au départ : non renseigné');
select lives_ok($$select public.set_patient_none_known(pg_temp.pid('DOSSOU'), 'ALLERGIES', true)$$, 'aucune allergie connue');
select ok((pg_temp.summary()).no_known_allergies_at is not null and (pg_temp.summary()).no_known_allergies_by = auth.uid(), 'dit, daté, signé');
select ok((pg_temp.summary()).no_known_history_at is null, 'les autres rubriques restent non renseignées');
select throws_ok($$select public.add_patient_allergy(pg_temp.pid('DOSSOU'), ' Aucune allergie connue. ', 'OTHER')$$, '22023', null,
                 '« aucune » n''est pas une allergie');
select throws_ok($$select public.add_patient_allergy(pg_temp.pid('DOSSOU'), 'Pénicilline', 'POISON')$$, '22023', 'Choisissez le type d''allergie.', 'type contrôlé');
select throws_ok($$select public.add_patient_allergy(pg_temp.pid('DOSSOU'), 'Pénicilline', 'MEDICATION', p_atc_code => 'J1')$$, '22023',
                 'Ce code ATC n''est pas valable.', 'code ATC contrôlé');
select lives_ok($$select public.add_patient_allergy(pg_temp.pid('DOSSOU'), ' Pénicilline ', 'MEDICATION', 'urticaire', 'SEVERE', 'j01c')$$, 'allergie notée');
select is((pg_temp.allergy('Pénicilline')).atc_code::text, 'J01C', 'classe ATC en majuscules');
select ok((pg_temp.summary()).no_known_allergies_at is null, 'la mention « aucune connue » tombe d''elle-même');
select throws_ok($$select public.add_patient_allergy(pg_temp.pid('DOSSOU'), 'PÉNICILLINE', 'MEDICATION')$$, '22023', 'Cette allergie est déjà notée.', 'pas de doublon');
select throws_ok($$select public.set_patient_none_known(pg_temp.pid('DOSSOU'), 'ALLERGIES', true)$$, '40001', null,
                 'impossible de dire « aucune » avec une allergie active');
select throws_ok($$select public.add_patient_allergy('00000000-0000-4000-8000-00000000dead', 'Iode', 'OTHER')$$, 'P0002', 'Ce patient est introuvable.', 'patient inconnu');

-- Antécédents ----------------------------------------------------------------------------------
select lives_ok($$select public.add_patient_history_item(pg_temp.pid('DOSSOU'), 'MEDICAL',
                    p_diagnosis_id => (select id from public.diagnoses where code = 'I10'), p_onset_year => 2015)$$, 'antécédent codé');
select is((select h.label::text from public.patient_history_items h where h.patient_id = pg_temp.pid('DOSSOU')),
          (select name::text from public.diagnoses where code = 'I10'), 'le libellé du code est recopié');
select throws_ok($$select public.add_patient_history_item(pg_temp.pid('DOSSOU'), 'SURGICAL', 'Appendicectomie', p_onset_year => 2999)$$, '22023', 'Vérifiez l''année.', 'année future refusée');
select throws_ok($$select public.add_patient_history_item(pg_temp.pid('HOUNKPÈ'), 'SURGICAL', 'Appendicectomie', p_onset_year => 1980)$$, '22023',
                 'Cette année est avant la naissance du patient.', 'année avant la naissance refusée');
select lives_ok($$select public.add_patient_history_item(pg_temp.pid('HOUNKPÈ'), 'FAMILY', 'Diabète de la mère', p_onset_year => 1980)$$,
                'un antécédent familial peut précéder la naissance');
select throws_ok($$select public.add_patient_history_item(pg_temp.pid('DOSSOU'), 'MEDICAL')$$, '22023', null, 'antécédent vide refusé');

-- Traitements ----------------------------------------------------------------------------------
select lives_ok($$select public.add_patient_treatment(pg_temp.pid('DOSSOU'), (select id from public.medications where code = 'AMLO-5'), p_posology => '1 le matin')$$, 'traitement du référentiel');
select throws_ok($$select public.add_patient_treatment(pg_temp.pid('DOSSOU'), (select id from public.medications where code = 'AMLO-5'), 'Amlodipine')$$, '22023', null, 'une seule source');
select throws_ok($$select public.add_patient_treatment(pg_temp.pid('DOSSOU'), (select id from public.medications where code = 'AMLO-5'))$$, '22023', null, 'pas de doublon');
select throws_ok($$select public.add_patient_treatment(pg_temp.pid('DOSSOU'), p_free_text => 'Tisane', p_started_on => current_date + 3)$$, '22023',
                 'Le début du traitement ne peut pas être dans le futur.', 'début futur refusé');

-- Clôture --------------------------------------------------------------------------------------
select throws_ok($$select public.close_patient_medical_item('ALLERGY', (pg_temp.allergy('Pénicilline')).id, 'STOPPED', 'x')$$, '22023',
                 'Ce changement n''est pas possible.', 'statut d''une autre rubrique refusé');
select throws_ok($$select public.close_patient_medical_item('ALLERGY', (pg_temp.allergy('Pénicilline')).id, 'INACTIVE', '  ')$$, '22023', 'Écrivez le motif.', 'motif obligatoire');
select lives_ok($$select public.close_patient_medical_item('TREATMENT', (select id from public.patient_treatments where patient_id = pg_temp.pid('DOSSOU')), 'STOPPED', 'effets indésirables')$$, 'traitement arrêté');
select is((select ended_on from public.patient_treatments where patient_id = pg_temp.pid('DOSSOU')), (now() at time zone 'Africa/Porto-Novo')::date, 'date de fin posée');
select throws_ok($$select public.close_patient_medical_item('TREATMENT', (select id from public.patient_treatments where patient_id = pg_temp.pid('DOSSOU')), 'STOPPED', 'encore')$$, '40001', null, 'déjà clos');
select throws_ok($$select public.close_patient_medical_item('ALLERGY', gen_random_uuid(), 'INACTIVE', 'x')$$, 'P0002', null, 'ligne inconnue');

-- Lecture seule pour la pharmacie, rien d'écrit en direct ----------------------------------------
select pg_temp.login(15);
select is((select count(*)::int from public.patient_allergies where patient_id = pg_temp.pid('DOSSOU')), 1, 'le pharmacien voit l''allergie');
select throws_ok($$select public.add_patient_allergy(pg_temp.pid('DOSSOU'), 'Iode', 'OTHER')$$, '42501', null, 'le pharmacien n''écrit pas');
select pg_temp.login(2);
select is((select count(*)::int from public.patient_allergies), 0, 'l''accueil ne voit aucune allergie');
select is((select count(*)::int from public.patient_history_items), 0, 'ni aucun antécédent');

-- Écrit ailleurs : aux urgences, sans toucher au résumé ------------------------------------------
select lives_ok($$select public.register_emergency_arrival(p_patient_id => pg_temp.pid('AGOSSOU'), p_facility_id => '00000000-0000-4000-8000-000000000101',
                    p_arrival_mode => 'WALK_IN', p_reason => 'fièvre', p_allergies => 'Iode')$$, 'l''accueil des urgences note une allergie');
select pg_temp.login(15);
select is((select source || ':' || content || ':' || says_none from public.patient_medical_mentions(pg_temp.pid('AGOSSOU')) where topic = 'ALLERGIES'),
          'EMERGENCY:Iode:false', 'elle est signalée à ceux qui lisent le résumé');
reset role;

-- Verrous --------------------------------------------------------------------------------------
select throws_ok($$delete from public.patient_allergies$$, '22023', null, 'une allergie ne s''efface pas');
select throws_ok($$update public.patient_allergies set substance = 'x'$$, '22023', null, 'une allergie ne se réécrit pas');
select throws_ok($$delete from public.patient_medical_summaries$$, '22023', null, 'une réponse « aucun » ne s''efface pas');
select ok((select count(*) from public.audit_logs where table_name = 'patient_medical_summaries' and record_id = pg_temp.pid('DOSSOU')::text) >= 2,
          'la réponse « aucune connue » puis son retrait restent au journal');
select ok((select bool_and(says) from (select app.says_none(t) as says from unnest(array['Aucune', 'aucune allergie connue', 'Néant.', 'RAS', 'aucun traitement en cours']) t) x), 'réponses « aucun » reconnues');
select ok(not app.says_none('Aucune réaction à l''aspirine'), 'une phrase plus longue n''est pas « aucun »');

-- Journal d'audit --------------------------------------------------------------------------------
select ok((select count(*) from public.audit_logs where table_name = 'patient_allergies') > 0, 'les allergies sont journalisées');
set local role authenticated;
select pg_temp.login(1);
select is((select count(*)::int from public.audit_logs where table_name in ('patient_allergies', 'patient_medical_summaries')), 0,
          'sans patient.view_medical, le journal ne montre pas les allergies');

select * from finish();
rollback;
