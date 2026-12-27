-- Relecture d'une consultation par l'IA : activation, droits, contenu sans identité, réponse, avis du médecin.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(49);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad(p_n::text, 5, '0'), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid() returns uuid language sql security definer as $$ select id from public.patients where last_name = 'DOSSOU' $$;
create function pg_temp.cons() returns public.consultations language sql security definer as $$
  select c.* from public.consultations c where c.patient_id = pg_temp.pid() order by c.created_at desc limit 1
$$;
create function pg_temp.review() returns public.consultation_reviews language sql security definer as $$
  select r.* from public.consultation_reviews r where r.consultation_id = (pg_temp.cons()).id order by r.requested_at desc, r.status = 'PENDING' desc limit 1
$$;
create function pg_temp.remark(p_position int) returns uuid language sql security definer as $$
  select k.id from public.consultation_review_remarks k where k.review_id = (pg_temp.review()).id and k.position = p_position
$$;
create function pg_temp.ask() returns jsonb language sql as $$
  select public.request_consultation_review((pg_temp.cons()).id, (pg_temp.cons()).updated_at)
$$;
create temp table asked (body jsonb);
grant all on asked to authenticated;
do $$
begin
  execute (select string_agg(format('grant execute on function %s to authenticated, service_role', p.oid::regprocedure), ';')
           from pg_proc p where p.pronamespace = pg_my_temp_schema());
end;
$$;

-- Une consultation en cours : amoxicilline malgré une allergie à la pénicilline.
set local role authenticated;
select pg_temp.login(1002);
select public.open_encounter(pg_temp.pid(), '00000000-0000-4000-8000-000000000101', 'Toux', 'URGENT',
                             (select id from public.queues where code = 'CONSULTATION' and facility_id = '00000000-0000-4000-8000-000000000101'));
select pg_temp.login(1005);
select public.start_ticket((public.call_ticket((select t.id from public.queue_tickets t where t.patient_id = pg_temp.pid() and t.status = 'WAITING'))).id);
select public.start_consultation((select t.id from public.queue_tickets t where t.patient_id = pg_temp.pid() and t.status = 'IN_SERVICE'));
select public.add_patient_allergy(pg_temp.pid(), 'Pénicilline', 'MEDICATION', 'Urticaire', 'SEVERE');
select public.save_consultation_draft((pg_temp.cons()).id, (pg_temp.cons()).updated_at, 'Toux', 'Fièvre depuis 3 jours', null, null,
  '[{"free_text": "Bronchite", "diagnosis_type": "PRIMARY"}]',
  jsonb_build_array(jsonb_build_object('medication_id', (select id from public.medications where code = 'AMOX-500'), 'dosage', '1 gélule')),
  p_history_of_illness => 'Début brutal après un voyage', p_cares => '[{"care_type": "INFUSION", "label": "Sérum salé", "dose": "500 ml", "sessions_planned": 2, "interval_hours": 12}]');

-- Deux relevés incomplets, et une radio corrigée, demandée pendant la même venue hors de cette consultation.
select public.record_vital_signs(pg_temp.pid(), '00000000-0000-4000-8000-000000000101', (pg_temp.cons()).encounter_id,
                                 p_temperature => 39.2, p_systolic_bp => 120, p_diastolic_bp => 80);
select public.record_vital_signs(pg_temp.pid(), '00000000-0000-4000-8000-000000000101', (pg_temp.cons()).encounter_id, p_temperature => 38.1);
reset role;
set local session_replication_role = replica;
update public.vital_signs set recorded_at = now() - interval '2 hours' where patient_id = pg_temp.pid() and systolic_bp is not null;
insert into public.patient_medical_summaries (patient_id, organization_id, no_known_history_at, no_known_history_by)
select patient_id, organization_id, now(), doctor_id from pg_temp.cons();
insert into public.imaging_orders (id, organization_id, facility_id, patient_id, order_number, encounter_id, prescriber_id, clinical_info, status, completed_at)
select '00000000-0000-4000-8000-0000000460a1', organization_id, facility_id, patient_id, 'IMG-460', encounter_id, doctor_id, 'Toux', 'COMPLETED', now() from pg_temp.cons();
insert into public.imaging_order_items (id, organization_id, facility_id, imaging_order_id, imaging_exam_id, performance_id, status, version)
select '00000000-0000-4000-8000-0000000460b1', c.organization_id, c.facility_id, '00000000-0000-4000-8000-0000000460a1',
       (select id from public.imaging_exams limit 1), gen_random_uuid(), 'VALIDATED', 2 from pg_temp.cons() c;
insert into public.imaging_reports (organization_id, facility_id, imaging_order_item_id, performance_id, version, findings, conclusion,
                                    is_critical, critical_notice, correction_reason, written_by, validated_at, validated_by)
select c.organization_id, c.facility_id, '00000000-0000-4000-8000-0000000460b1', gen_random_uuid(), v, 'Image', 'Conclusion ' || v,
       true, 'Appel', case when v > 1 then 'Erreur' end, c.doctor_id, now(), c.doctor_id from pg_temp.cons() c, generate_series(1, 2) v;
-- Consultation reprise aux urgences : le pouls a été pris pendant le passage d'avant.
insert into public.vital_signs (organization_id, facility_id, patient_id, encounter_id, heart_rate, recorded_at, recorded_by)
select organization_id, facility_id, patient_id, '00000000-0000-4000-8000-0000000460c1', 96, now() - interval '1 hour', doctor_id from pg_temp.cons();
insert into public.emergency_visits (organization_id, facility_id, patient_id, encounter_id, visit_number, status, arrival_mode, reason,
                                     accompanied_by, registered_by, arrived_at, care_started_at, care_started_by, previous_encounter_ids)
select organization_id, facility_id, patient_id, encounter_id, 'URG-460', 'IN_CARE', 'WALK_IN', 'Toux', 'Sa mère Afi', doctor_id, now(), now(), doctor_id,
       array['00000000-0000-4000-8000-0000000460c1'::uuid] from pg_temp.cons();
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.login(1005);

-- Éteinte par défaut, et le navigateur ne l'allume pas.
select throws_ok('select pg_temp.ask()', '22023', 'La relecture par l''IA n''est pas activée dans cet établissement.', 'éteinte par défaut');
select throws_ok($$insert into public.ai_settings (organization_id, facility_id, consultation_review_enabled)
                   select organization_id, id, true from public.facilities limit 1$$, '42501', null, 'le navigateur ne règle rien');
reset role;
insert into public.ai_settings (organization_id, facility_id, consultation_review_enabled)
select organization_id, id, true from public.facilities where id = '00000000-0000-4000-8000-000000000101';
set local role authenticated;
select is((select consultation_review_enabled from public.ai_settings), true, 'l''écran sait que la relecture est allumée');

-- Droits.
select pg_temp.login(1002);
select throws_ok('select pg_temp.ask()', '42501', 'Vous n''avez pas le droit de faire relire une consultation.', 'l''accueil ne fait pas relire');
select pg_temp.login(1006);
select throws_ok('select pg_temp.ask()', '42501', 'Seul le médecin qui rédige la consultation peut la faire relire.', 'un confrère non plus');
select pg_temp.login(1005);
select throws_ok($$select public.request_consultation_review((pg_temp.cons()).id, now() - interval '1 day')$$, '40001', null, 'version périmée refusée');
select throws_ok('select public.request_consultation_review(gen_random_uuid(), now())', 'P0002', null, 'consultation inconnue');

-- Contenu.
select lives_ok('insert into asked select pg_temp.ask()', 'le médecin fait relire son brouillon');
select is((select body -> 'content' #>> '{consultation,reason}' from asked), 'Toux', 'le motif est transmis');
select is((select body -> 'content' #>> '{consultation,prescription,0,dosage}' from asked), '1 gélule', 'l''ordonnance est transmise');
select is((select body -> 'content' #>> '{allergies,items,0,substance}' from asked), 'Pénicilline', 'les allergies sont transmises');
select is((select body #>> '{content,consultation,history_of_illness}' from asked), 'Début brutal après un voyage', 'l''histoire de la maladie est transmise');
select is((select body #> '{content,consultation,cares}' from asked),
          '[{"care_type": "INFUSION", "label": "Sérum salé", "dose": "500 ml", "route": null, "instructions": null,
             "sessions_planned": 2, "interval_hours": 12, "starts_in_days": null}]'::jsonb, 'les soins prescrits sont transmis');
select is((select body #>> '{content,history,state}' from asked), 'NONE_KNOWN', '« aucun antécédent » est dit');
select is((select body #>> '{content,long_term_treatments,state}' from asked), 'NOT_RECORDED', 'des traitements non renseignés ne sont pas « aucun »');
select is((select body #>> '{content,pregnancy,state}' from asked), 'NOT_RECORDED', 'aucune grossesse notée');
select is((select string_agg(v ->> 'measure' || ' ' || (v ->> 'reading') || ' ' || (v ->> 'hours_ago'), ', ' order by v ->> 'measure')
           from asked, jsonb_array_elements(body #> '{content,vital_signs,items}') v),
          'blood_pressure 120/80 2, heart_rate 96 1, temperature_celsius 38.1 0', 'dernière valeur de chaque constante, avec son ancienneté');
select is((select jsonb_array_length(body #> '{content,imaging_exams,items}') from asked), 1, 'une radio, une ligne');
select is((select body #>> '{content,imaging_exams,items,0,conclusion}' from asked), 'Conclusion 2', 'conclusion du dernier compte rendu validé');
select is((select body #>> '{content,imaging_exams,items,0,critical}' from asked), 'true', 'résultat critique signalé');
select is((select body -> 'content' #> '{consultation,diagnoses,0,free_text}' from asked), '"Bronchite"'::jsonb, 'le diagnostic en clair est transmis');
select ok((select (body -> 'content' #>> '{patient,age_years}')::int between 0 and 130 from asked), 'l''âge est transmis');
select ok(not exists (select 1 from asked, public.patients p
                      where p.id = pg_temp.pid()
                        and (body ->> 'content' ilike '%' || p.last_name || '%' or body ->> 'content' ilike '%' || p.first_name || '%'
                             or body ->> 'content' like '%' || p.patient_number || '%' or body ->> 'content' like '%' || p.birth_date || '%'
                             or body ->> 'content' like '%' || p.id || '%')),
          'ni nom, ni numéro de dossier, ni date de naissance, ni identifiant');
select ok((select body #> '{identifiers,names}' ? 'DOSSOU' from asked), 'le nom est rendu à part, pour le masquer dans les textes');
select is((select body #>> '{identifiers,companions,0}' from asked), 'Sa mère Afi', 'l''accompagnant aussi est rendu à part');
select throws_ok('select pg_temp.ask()', '22023', 'Une relecture est déjà en cours. Attendez sa réponse.', 'une seule relecture à la fois');

-- Réponse : réservée au serveur.
select throws_ok($$select public.complete_consultation_review((pg_temp.review()).id, 'x')$$, '42501', null, 'le navigateur n''écrit pas de remarque');
set local role service_role;
select lives_ok($$select public.complete_consultation_review((pg_temp.review()).id, 'modele', '[
  {"kind": "INCONSISTENCY", "section": "PRESCRIPTION", "message": "Amoxicilline malgré une allergie.", "explanation": "Allergie notée."},
  {"kind": "OMISSION", "section": "PRESCRIPTION", "message": "Durée absente.", "explanation": "Ligne 1."}]')$$, 'le serveur range les remarques');
select throws_ok($$select public.complete_consultation_review((pg_temp.review()).id, 'modele')$$, 'P0002', null, 'une seule réponse par demande');
set local role authenticated;
select is((select count(*)::int from public.consultation_review_remarks), 2, 'le médecin lit ses deux remarques');
select is((select prescription_id is not null from public.prescription_items limit 1), true, 'l''ordonnance est toujours là');
select is((pg_temp.cons()).updated_at, (pg_temp.review()).consultation_updated_at, 'la consultation n''a pas été modifiée');

-- Le journal d'audit garde les remarques sans les montrer.
reset role;
create function pg_temp.audited() returns bigint language sql security definer as $$
  select count(*) from public.audit_logs where table_name in ('consultation_reviews', 'consultation_review_remarks')
$$;
grant execute on function pg_temp.audited() to authenticated;
insert into public.role_permissions (role_id, permission_id)
select ur.role_id, p.id from public.user_roles ur, public.permissions p
where ur.user_id = '00000000-0000-4000-8000-000000001005' and p.code = 'audit.view' on conflict do nothing;
set local role authenticated;
select pg_temp.login(1005);
select cmp_ok(pg_temp.audited(), '>', 0::bigint, 'le journal garde les remarques');
select cmp_ok((select count(*) from public.audit_logs), '>', 0::bigint, 'ce compte lit le journal');
select is((select count(*)::int from public.audit_logs where table_name in ('consultation_reviews', 'consultation_review_remarks')), 0,
          'mais pas le texte des remarques');

-- Avis du médecin.
select is((public.decide_review_remark(pg_temp.remark(1), 'ACCEPTED')).decision::text, 'ACCEPTED', 'retenue');
select is((public.decide_review_remark(pg_temp.remark(1), 'DISMISSED')).decision::text, 'DISMISSED', 'le médecin peut changer d''avis');
select throws_ok($$select public.decide_review_remark(pg_temp.remark(1), 'PEUT-ETRE')$$, '22023', 'Retenez ou écartez la remarque.', 'deux réponses possibles');
select throws_ok($$update public.consultation_review_remarks set message = 'x'$$, '42501', null, 'une remarque ne se réécrit pas');
select pg_temp.login(1006);
select is((select count(*)::int from public.consultation_review_remarks), 0, 'un confrère ne lit pas les remarques');
select throws_ok($$select public.decide_review_remark(pg_temp.remark(2), 'ACCEPTED')$$, 'P0002', null, 'ni ne répond à la place du médecin');
select pg_temp.login(1005);

-- Demande restée sans réponse, limite de dix, signature sans avoir répondu.
select pg_temp.ask();
reset role;
update public.consultation_reviews set requested_at = now() - interval '5 minutes' where status = 'PENDING';
set local role authenticated;
select lives_ok('select pg_temp.ask()', 'une demande perdue ne bloque pas la suivante');
reset role;
update public.consultation_reviews set status = 'FAILED', completed_at = now(), problem = 'x' where status = 'PENDING';
insert into public.consultation_reviews (organization_id, facility_id, consultation_id, requested_by, consultation_updated_at, status, completed_at, problem)
select organization_id, facility_id, id, doctor_id, updated_at, 'FAILED', now(), 'x' from pg_temp.cons(), generate_series(1, 7);
set local role authenticated;
select is((select count(*)::int from public.consultation_reviews where status = 'FAILED'), 9, 'neuf échecs');
select lives_ok('select pg_temp.ask()', 'les échecs ne comptent pas dans les dix relectures');
reset role;
update public.consultation_reviews set status = 'FAILED', completed_at = now(), problem = 'x' where status = 'PENDING';
set local role authenticated;
select throws_ok('select pg_temp.ask()', '22023', null, 'dix échecs en une heure : il faut attendre');
reset role;
update public.consultation_reviews set requested_at = now() - interval '2 hours' where status = 'FAILED';
insert into public.consultation_reviews (organization_id, facility_id, consultation_id, requested_by, consultation_updated_at, status, completed_at)
select organization_id, facility_id, id, doctor_id, updated_at, 'DONE', now() from pg_temp.cons(), generate_series(1, 9);
set local role authenticated;
select throws_ok('select pg_temp.ask()', '22023', 'Cette consultation a déjà été relue 10 fois.', 'dix relectures au plus');
-- Amoxicilline malgré l'allergie à la pénicilline : le contrôle de l'ordonnance demande une raison écrite.
select lives_ok($$select public.sign_consultation((pg_temp.cons()).id, (pg_temp.cons()).updated_at, null, 'Allergie écartée',
                  public.check_prescription((pg_temp.cons()).id, (select jsonb_agg(jsonb_build_object('medication_id', i.medication_id, 'dosage', i.dosage))
                                                                       from public.prescription_items i)) ->> 'fingerprint')$$, 'signer reste possible sans répondre à tout');
select throws_ok('select pg_temp.ask()', '22023', 'Seule une consultation en cours de rédaction peut être relue.', 'signée : plus de relecture');
reset role;
select throws_ok($$select public.decide_review_remark(k.id, 'ACCEPTED') from public.consultation_review_remarks k where position = 2$$,
                 '22023', 'Cette consultation n''est plus en cours de rédaction.', 'signée : les avis sont figés');

select * from finish();
rollback;
