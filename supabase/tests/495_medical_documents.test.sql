-- Certificats et attestations : faits lus dans le dossier, droits, secret médical, annulation, impressions, registre, NPI.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(83);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.usr(p_n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p_n)::text)::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p and first_name = 'Test' $$;
create function pg_temp.v(p text) returns public.emergency_visits language sql security definer as $$
  select v.* from public.emergency_visits v where v.patient_id = pg_temp.pid(p) order by v.visit_number desc limit 1
$$;
create function pg_temp.adm(p text) returns public.admissions language sql security definer as $$
  select a.* from public.admissions a where a.patient_id = pg_temp.pid(p) order by a.admission_number desc limit 1
$$;
create function pg_temp.come(p text) returns jsonb language sql as $$
  select public.register_emergency_arrival(pg_temp.pid(p), pg_temp.fac(), 'Accident de moto', 'RESCUE')
$$;
create function pg_temp.triage(p text, p_level int) returns jsonb language sql as $$
  select public.triage_emergency_patient((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at, p_level)
$$;
create function pg_temp.care(p text) returns jsonb language sql as $$
  select public.start_emergency_care((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at)
$$;
create function pg_temp.con(p text) returns public.consultations language sql security definer as $$
  select c.* from public.consultations c where c.encounter_id = (pg_temp.v(p)).encounter_id
$$;
create function pg_temp.sign(p text) returns void language plpgsql as $$
begin
  perform public.save_consultation_draft((pg_temp.con(p)).id, (pg_temp.con(p)).updated_at, 'Accident', 'Examen',
    p_diagnoses => '[{"free_text":"Traumatisme","diagnosis_type":"PRIMARY"}]');
  perform public.sign_consultation((pg_temp.con(p)).id, (pg_temp.con(p)).updated_at);
end $$;
create function pg_temp.decide(p text, p_outcome text, p_dest text default null, p_died timestamptz default null) returns jsonb
language sql as $$
  select public.decide_emergency_outcome((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at, p_outcome, 'Repos', p_dest, p_died,
    (select id from public.services where code = 'HMED'), pg_temp.usr(5), 'Surveillance')
$$;
create function pg_temp.gone(p text) returns jsonb language sql as $$
  select public.confirm_emergency_departure((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at)
$$;
create function pg_temp.fix_urg(p text, p_reason text default 'Erreur de saisie', p_outcome text default null, p_dest text default null)
returns jsonb language sql as $$
  select public.correct_emergency_death((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at, p_reason, p_outcome, p_dest)
$$;
create function pg_temp.die_urg(p text) returns void language plpgsql as $$
begin
  perform pg_temp.come(p); perform pg_temp.care(p); perform pg_temp.sign(p);
  perform pg_temp.decide(p, 'DECEASED', null, now());
end $$;
create function pg_temp.install(p text, p_bed text) returns void language plpgsql as $$
begin
  perform public.request_admission(pg_temp.pid(p), pg_temp.fac(), (select id from public.services where code = 'HMED'), 'URGENT', 'Paludisme', pg_temp.usr(5));
  perform pg_temp.login(16);
  perform public.admit_patient((pg_temp.adm(p)).id, (pg_temp.adm(p)).updated_at, (select id from public.beds where code = p_bed), now() - interval '1 hour');
  perform pg_temp.login(5);
end $$;
create function pg_temp.die_hosp(p text) returns void language plpgsql as $$
begin
  perform public.order_discharge((pg_temp.adm(p)).id, (pg_temp.adm(p)).updated_at, 'DECEASED', 'Choc', 'Décès', p_died_at => now());
end $$;
create function pg_temp.today() returns date language sql as $$ select app.org_today('00000000-0000-4000-8000-000000000001') $$;
create function pg_temp.doc(p text, p_kind text) returns public.medical_documents language sql security definer as $$
  select d.* from public.medical_documents d where d.patient_id = pg_temp.pid(p) and d.kind = p_kind order by d.document_number desc limit 1
$$;
-- Certificat médical appuyé sur la consultation du médecin.
create function pg_temp.general(p text, p_body text default 'Plaie du genou', p_request uuid default gen_random_uuid(), p_preview boolean default false)
returns public.medical_documents language sql as $$
  select public.issue_medical_document(pg_temp.pid(p), 'GENERAL', p_request, p_preview, p_consultation_id => (pg_temp.con(p)).id, p_body => p_body)
$$;
create function pg_temp.rest(p text, p_from date, p_days int, p_long boolean default false, p_diag text default null, p_asked boolean default false, p_ext uuid default null)
returns public.medical_documents language sql as $$
  select public.issue_medical_document(pg_temp.pid(p), 'REST', gen_random_uuid(), p_consultation_id => (pg_temp.con(p)).id, p_rest_from => p_from,
    p_rest_days => p_days, p_confirm_long => p_long, p_diagnosis => p_diag, p_diagnosis_requested => p_asked, p_extends_id => p_ext)
$$;
create function pg_temp.presence(p text) returns public.medical_documents language sql as $$
  select public.issue_medical_document(pg_temp.pid(p), 'PRESENCE', gen_random_uuid(), p_encounter_id => (pg_temp.v(p)).encounter_id, p_still_present => true)
$$;
create function pg_temp.death(p text, p_at timestamptz, p_obstacle boolean default false) returns public.medical_documents language sql as $$
  select public.issue_medical_document(pg_temp.pid(p), 'DEATH', gen_random_uuid(), p_examined_at => p_at, p_legal_obstacle => p_obstacle)
$$;

do $$
declare n text;
begin
  foreach n in array array['ZSOIN', 'ZLIT', 'ZMORT', 'ZAUTRE'] loop
    insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
    values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), n, 'Test', 'M', '1990-01-01');
  end loop;
  for n in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', n);
  end loop;
end $$;

-- Droits -------------------------------------------------------------------------
select is((select array_agg(r.code::text order by r.code) from public.role_permissions rp join public.roles r on r.id = rp.role_id
           join public.permissions p on p.id = rp.permission_id where p.code = 'document.issue_medical'),
  array['ANESTHESISTE', 'CHIRURGIEN', 'GYNECOLOGUE', 'MEDECIN_GENERALISTE', 'URGENTISTE'], 'seuls les médecins signent un document médical');
select is((select array_agg(r.code::text order by r.code) from public.role_permissions rp join public.roles r on r.id = rp.role_id
           join public.permissions p on p.id = rp.permission_id where p.code = 'document.view'),
  array['ANESTHESISTE', 'CHIRURGIEN', 'GYNECOLOGUE', 'INFIRMIER', 'MEDECIN_CHEF', 'MEDECIN_GENERALISTE', 'SAGE_FEMME', 'URGENTISTE'],
  'le contenu se lit chez les soignants, jamais à la caisse, à l''accueil ni à la direction');

-- Certificat médical ---------------------------------------------------------------
set local role authenticated;
select pg_temp.login(17);
select pg_temp.come('ZSOIN'); select pg_temp.care('ZSOIN');
select is((pg_temp.general('ZSOIN', p_preview => true)).document_number, null, 'l''aperçu ne prend pas de numéro');
select is((select count(*)::int from public.medical_documents), 0, '… et n''enregistre rien');
select lives_ok($$select pg_temp.general('ZSOIN')$$, 'le médecin délivre un certificat pendant sa consultation, avant de la signer');
select matches((pg_temp.doc('ZSOIN', 'GENERAL')).document_number::text, '^DOC-', 'le document a un numéro');
select is((pg_temp.doc('ZSOIN', 'GENERAL')).content -> 'facts' ->> 'examined_on', pg_temp.today()::text, 'la date de l''examen vient du dossier');
select is((pg_temp.doc('ZSOIN', 'GENERAL')).content -> 'signer' ->> 'license', 'DEMO-18', 'le numéro d''inscription à l''ordre vient du dossier du personnel');
select is((pg_temp.doc('ZSOIN', 'GENERAL')).content -> 'signer' ->> 'title', 'Urgentiste', '… et la fonction, de son rôle');
select throws_ok($$select pg_temp.general('ZSOIN', '  ')$$, '22023', 'Écrivez ce que vous avez constaté.', 'un certificat vide est refusé');
select pg_temp.general('ZSOIN', 'Double envoi', '00000000-0000-4000-8000-0000000495a1');
select is((pg_temp.general('ZSOIN', 'Double envoi', '00000000-0000-4000-8000-0000000495a1')).id, (pg_temp.doc('ZSOIN', 'GENERAL')).id, 'un envoi répété rend le même document');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZAUTRE'), 'GENERAL', gen_random_uuid(), p_consultation_id => (pg_temp.con('ZSOIN')).id, p_body => 'x')$$,
  '22023', null, 'la consultation d''un autre patient est refusée');
select pg_temp.login(5);
select throws_ok($$select pg_temp.general('ZSOIN')$$, '22023', 'Un certificat s''appuie sur votre propre consultation de ce patient.', 'un médecin ne certifie pas l''examen d''un confrère');
select is(jsonb_array_length(public.document_sources(pg_temp.pid('ZSOIN')) -> 'consultations'), 0, '… et le formulaire ne le lui propose pas');

-- Repos ----------------------------------------------------------------------------
select pg_temp.login(17);
select throws_ok($$select pg_temp.rest('ZSOIN', pg_temp.today() - 1, 3)$$, '22023', null, 'un repos ne commence pas avant l''examen');
select throws_ok($$select pg_temp.rest('ZSOIN', pg_temp.today(), 0)$$, '22023', null, 'un repos dure au moins un jour');
select throws_ok($$select pg_temp.rest('ZSOIN', pg_temp.today(), 31)$$, '22023', null, 'au-delà de 30 jours, une confirmation est demandée');
select throws_ok($$select pg_temp.rest('ZSOIN', pg_temp.today(), 3, p_diag => 'Entorse')$$, '22023', null, 'pas de diagnostic sans la demande du patient');
select lives_ok($$select pg_temp.rest('ZSOIN', pg_temp.today(), 3)$$, 'repos de 3 jours');
select is((pg_temp.doc('ZSOIN', 'REST')).rest_until, pg_temp.today() + 2, 'le dernier jour est calculé, premier jour compris');
select ok(not (pg_temp.doc('ZSOIN', 'REST')).content -> 'facts' ? 'diagnosis', 'aucun diagnostic sur l''arrêt');
select throws_ok($$select pg_temp.rest('ZSOIN', pg_temp.today() + 3, 3, p_ext => (pg_temp.doc('ZSOIN', 'REST')).id)$$, '22023', null, 'une prolongation demande un nouvel examen');
reset role;
alter table public.medical_documents disable trigger guard_document;
update public.medical_documents set content = jsonb_set(content, '{facts,examined_on}', to_jsonb(pg_temp.today() - 1)) where kind = 'REST';
alter table public.medical_documents enable trigger guard_document;
set local role authenticated;
select throws_ok($$select pg_temp.rest('ZSOIN', pg_temp.today() + 5, 3, p_ext => (pg_temp.doc('ZSOIN', 'REST')).id)$$, '22023', null, 'une prolongation ne laisse pas de trou');
select lives_ok($$select pg_temp.rest('ZSOIN', pg_temp.today() + 3, 31, true, 'Entorse', true, (pg_temp.doc('ZSOIN', 'REST')).id)$$, 'prolongation longue confirmée, diagnostic à la demande du patient');
select is((pg_temp.doc('ZSOIN', 'REST')).content -> 'facts' ->> 'diagnosis', 'Entorse', '… et il s''imprime');

create function pg_temp.first_rest() returns uuid language sql security definer as $$
  select id from public.medical_documents where patient_id = pg_temp.pid('ZSOIN') and kind = 'REST' order by document_number limit 1 $$;
select throws_ok($$select public.cancel_medical_document(pg_temp.first_rest(), 'Erreur')$$, '22023', null, 'un repos prolongé ne s''annule pas sous sa prolongation');
reset role;
select throws_like($$update public.consultations set status = 'ABANDONED', abandoned_at = now(), abandoned_by = pg_temp.usr(17), abandon_reason = 'x'
  where id = (pg_temp.con('ZSOIN')).id$$, 'Le document DOC-%annulez-le d''abord.', 'une consultation citée par un certificat ne s''abandonne pas');
set local role authenticated;

-- Présence, par l'accueil ------------------------------------------------------------
select pg_temp.login(2);
select throws_ok($$select pg_temp.general('ZSOIN')$$, '42501', null, 'l''accueil ne délivre pas de certificat');
select lives_ok($$select pg_temp.presence('ZSOIN')$$, 'l''accueil délivre l''attestation de présence');
select ok(not (pg_temp.doc('ZSOIN', 'PRESENCE')).content -> 'signer' ? 'title', 'la fonction du signataire, qui trahirait le service, ne s''écrit pas');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZSOIN'), 'PRESENCE', gen_random_uuid(), p_encounter_id => (pg_temp.v('ZSOIN')).encounter_id)$$,
  '22023', 'Dites si le patient est encore là.', 'une venue oubliée ouverte ne prouve pas la présence');
select ok((pg_temp.doc('ZSOIN', 'PRESENCE')).content -> 'facts' ->> 'present_at' is not null and (pg_temp.doc('ZSOIN', 'PRESENCE')).content::text not like '%Accident%',
  'patient encore là : l''heure du jour ; ni motif ni service');
select is((select array_agg(distinct kind::text) from public.medical_documents), array['PRESENCE'], 'l''accueil ne lit que les attestations de présence');
select is((select count(*)::int from public.patient_documents(pg_temp.pid('ZSOIN')) where not can_open), 4, '… mais voit le type et la date des autres');
select is(public.document_sources(pg_temp.pid('ZSOIN')) -> 'consultations', 'null'::jsonb, 'le formulaire de l''accueil ne reçoit rien de médical');
select throws_ok($$select public.record_document_print((select id from public.patient_documents(pg_temp.pid('ZSOIN')) where kind = 'REST' limit 1))$$, 'P0002', null, 'l''accueil n''imprime pas un arrêt');
select pg_temp.login(8);
select lives_ok($$select pg_temp.presence('ZSOIN')$$, 'la sage-femme délivre une attestation de présence');
select throws_ok($$select pg_temp.rest('ZSOIN', pg_temp.today(), 3)$$, '42501', null, '… mais pas un arrêt de travail');
select pg_temp.login(4);
select is((select count(*)::int from public.medical_documents), 0, 'la caisse ne lit aucun document');
select throws_ok($$select * from public.patient_documents(pg_temp.pid('ZSOIN'))$$, '42501', null, '… même pas leur liste');

-- Impressions --------------------------------------------------------------------------
select pg_temp.login(17);
select is((public.record_document_print((pg_temp.doc('ZSOIN', 'GENERAL')).id)).kind::text, 'ORIGINAL', 'première impression : l''original');
select is((public.record_document_print((pg_temp.doc('ZSOIN', 'GENERAL')).id)).kind::text, 'DUPLICATE', 'la suivante est un duplicata');
select is((public.record_document_print((pg_temp.doc('ZSOIN', 'GENERAL')).id, true)).kind::text, 'REPRINT', 'le signataire refait une feuille ratée le jour même');
select pg_temp.login(5);
select throws_ok($$select public.record_document_print((pg_temp.doc('ZSOIN', 'GENERAL')).id, true)$$, '42501', null, '… pas un autre');

-- Annuler, remplacer -------------------------------------------------------------------
select throws_ok($$select public.cancel_medical_document((pg_temp.doc('ZSOIN', 'GENERAL')).id, 'Erreur')$$, '42501', null, 'un confrère n''annule pas');
select pg_temp.login(17);
select throws_ok($$select public.cancel_medical_document((pg_temp.doc('ZSOIN', 'GENERAL')).id, ' ')$$, '22023', null, 'le motif est obligatoire');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZSOIN'), 'GENERAL', gen_random_uuid(), p_consultation_id => (pg_temp.con('ZSOIN')).id,
  p_body => 'Corrigé', p_replaces_id => (pg_temp.doc('ZSOIN', 'GENERAL')).id)$$, '22023', 'Indiquez le motif du remplacement.', 'remplacer demande aussi un motif');
create temp table before_replace as select (pg_temp.doc('ZSOIN', 'GENERAL')).id;
select lives_ok($$select public.issue_medical_document(pg_temp.pid('ZSOIN'), 'GENERAL', gen_random_uuid(), p_consultation_id => (pg_temp.con('ZSOIN')).id,
  p_body => 'Corrigé', p_replaces_id => (pg_temp.doc('ZSOIN', 'GENERAL')).id, p_replace_reason => 'Faute')$$, 'le signataire remplace son certificat');
select is((select status::text from public.medical_documents where id = (select id from before_replace)), 'CANCELLED', 'l''ancien est annulé');
select throws_ok($$select public.record_document_print((select id from before_replace))$$, '22023', null, '… et ne s''imprime plus');
select pg_temp.login(13);
select lives_ok($$select public.cancel_medical_document((pg_temp.doc('ZSOIN', 'GENERAL')).id, 'Erreur')$$, 'le médecin-chef annule le document d''un autre');

-- Hospitalisation et soins ---------------------------------------------------------------
select pg_temp.login(5);
select pg_temp.install('ZLIT', (select b.code from public.beds b order by b.code limit 1));
select lives_ok($$select public.issue_medical_document(pg_temp.pid('ZLIT'), 'HOSPITALIZATION', gen_random_uuid(), p_admission_id => (pg_temp.adm('ZLIT')).id)$$, 'attestation d''hospitalisation d''un séjour en cours');
select ok((pg_temp.doc('ZLIT', 'HOSPITALIZATION')).content -> 'facts' -> 'discharged_at' = 'null'::jsonb and (pg_temp.doc('ZLIT', 'HOSPITALIZATION')).content::text not like '%Paludisme%',
  'pas de date de sortie inventée, pas de motif');
select pg_temp.login(17);
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZLIT'), 'GENERAL', gen_random_uuid(), p_admission_id => (pg_temp.adm('ZLIT')).id, p_body => 'x')$$,
  '22023', 'Vous n''avez noté aucune visite pendant ce séjour : notez-la d''abord.', 'pas de certificat sur le séjour d''un confrère sans l''avoir examiné');
select is(public.document_sources(pg_temp.pid('ZLIT')) #>> '{admissions,0,examined_at}', null, '… et le formulaire le sait');
select pg_temp.login(5);
select public.record_inpatient_visit((pg_temp.adm('ZLIT')).id, 'Bon état', p_request_id => gen_random_uuid());
select lives_ok($$select public.issue_medical_document(pg_temp.pid('ZLIT'), 'GENERAL', gen_random_uuid(), p_admission_id => (pg_temp.adm('ZLIT')).id, p_body => 'x')$$,
  'après sa visite, le médecin certifie');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZSOIN'), 'HOSPITALIZATION', gen_random_uuid(), p_admission_id => (pg_temp.adm('ZLIT')).id)$$, '22023', null, 'pas d''attestation sans séjour');
select lives_ok($$select public.issue_medical_document(pg_temp.pid('ZSOIN'), 'CARE', gen_random_uuid(), p_care_from => pg_temp.today() - 7, p_care_to => pg_temp.today())$$, 'attestation de soins');
select is((pg_temp.doc('ZSOIN', 'CARE')).content -> 'facts' -> 'care_days' -> 0 ->> 'label', 'Prise en charge aux urgences', '… avec les jours du dossier');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZAUTRE'), 'CARE', gen_random_uuid(), p_care_from => pg_temp.today() - 7, p_care_to => pg_temp.today())$$, '22023', null, '… refusée sans soin noté');

-- Décès ------------------------------------------------------------------------------------
select pg_temp.login(17);
select throws_ok($$select pg_temp.death('ZSOIN', now())$$, '22023', null, 'pas de certificat de décès pour un patient vivant');
select pg_temp.die_urg('ZMORT');
select throws_ok($$select pg_temp.death('ZMORT', now(), null)$$, '22023', null, 'l''obstacle judiciaire est toujours dit');
select throws_ok($$select pg_temp.death('ZMORT', now() - interval '1 day')$$, '22023', null, 'le constat ne précède pas le décès');
select lives_ok($$select pg_temp.death('ZMORT', now())$$, 'certificat de décès');
select throws_ok($$select pg_temp.death('ZMORT', now())$$, '22023', null, 'un seul certificat de décès par patient');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZMORT'), 'REST', gen_random_uuid(), p_consultation_id => (pg_temp.con('ZMORT')).id, p_rest_from => pg_temp.today(), p_rest_days => 2)$$,
  '22023', null, 'pas de repos pour un patient décédé');
select is((pg_temp.doc('ZMORT', 'DEATH')).content #>> '{facts,before_arrival}', 'false', 'décès dans l''établissement : heure constatée');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZMORT'), 'CARE', gen_random_uuid(), p_care_from => pg_temp.today(), p_care_to => pg_temp.today(),
  p_diagnosis => 'x', p_diagnosis_requested => true)$$, '22023', 'Ce patient est décédé : son diagnostic ne s''écrit pas.', 'le secret continue après la mort');
select pg_temp.fix_urg('ZMORT', p_outcome => 'HOME');
select is((pg_temp.doc('ZMORT', 'DEATH')).status::text, 'CANCELLED', 'décès corrigé : son certificat est annulé tout seul');

select pg_temp.come('ZAUTRE'); select pg_temp.care('ZAUTRE'); select pg_temp.sign('ZAUTRE');
select pg_temp.decide('ZAUTRE', 'DECEASED', null, now() - interval '2 hours');
select pg_temp.death('ZAUTRE', now());
select is((pg_temp.doc('ZAUTRE', 'DEATH')).content #>> '{facts,before_arrival}', 'true', 'patient arrivé déjà décédé : l''heure est rapportée, pas constatée');

-- Registre et journal ------------------------------------------------------------------------
select pg_temp.login(12);
select ok((select count(*) > 0 and bool_and(patient_name is null and not can_open) from public.document_register(pg_temp.today() - 1, pg_temp.today())),
  'le directeur voit le registre sans nom de patient');
select is((select count(*)::int from public.medical_documents), 0, '… et n''ouvre aucun document');
select pg_temp.login(13);
select ok((select bool_and(patient_name is not null) from public.document_register(pg_temp.today() - 1, pg_temp.today())), 'le médecin-chef voit les noms');
select pg_temp.login(5);
select throws_ok($$select * from public.document_register(pg_temp.today(), pg_temp.today())$$, '42501', null, 'un médecin n''ouvre pas le registre');
select pg_temp.login(1);
select is((select count(*)::int from public.audit_logs where module = 'document'), 0, 'l''administrateur ne lit pas le contenu dans le journal');
select pg_temp.login(17);
select throws_ok($$insert into public.medical_document_prints (organization_id) values (null)$$, '42501', null, 'aucune écriture directe');
reset role;
select throws_ok($$update public.medical_documents set content = '{}'$$, '22023', null, 'un document signé ne se modifie pas, même en base');
select throws_ok($$delete from public.medical_document_prints$$, '22023', null, 'la trace d''une impression ne s''efface pas');

-- NPI ------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(2);
select is((public.create_patient(pg_temp.fac(), 'Znpi', 'Un', 'M', '1990-01-01', p_national_id => '12 3456 7890')).national_id::text, '1234567890', 'le NPI se saisit avec des espaces');
create function pg_temp.npi(p_npi text) returns text language sql as $$
  select (public.update_patient(p.id, p.updated_at, p.last_name, p.first_name, p.gender, p.birth_date, p_national_id => p_npi)).national_id
  from public.patients p where p.last_name = 'ZNPI' $$;
select is(pg_temp.npi(null), '1234567890', 'un écran ancien, sans le NPI, ne l''efface pas');
select is(pg_temp.npi(''), null, 'un NPI vidé est effacé');
select pg_temp.npi('1234567890');
select throws_ok($$select public.create_patient(pg_temp.fac(), 'Znpi', 'Deux', 'M', '1990-01-01', p_national_id => '1234567890')$$, '22023', null, 'un NPI ne sert qu''à un dossier');
select throws_ok($$select public.create_patient(pg_temp.fac(), 'Znpi', 'Deux', 'M', '1990-01-01', p_national_id => 'AB12')$$, '22023', null, 'un NPI n''a que des chiffres');

select * from finish();
rollback;
