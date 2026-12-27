-- Domaine Patient : création, modification, recherche, doublons, droits.
-- Utilise les comptes de démo du seed (accueil, caisse, aide-soignant, admin).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(45);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.login(text) to authenticated;

-- Structure ---------------------------------------------------------------------
select has_table('public', 'patients', 'la table patients existe');
select has_table('public', 'patient_contacts', 'la table patient_contacts existe');
select col_is_unique('public', 'patients', array['organization_id', 'patient_number'],
                     'le numéro patient est unique dans l''organisation');

-- Les patients de démo du seed sont retirés pour ce test (tout est annulé à la fin).
delete from public.patient_contacts;
delete from public.patient_insurance_rates;
delete from public.patient_insurances;
-- Le résumé médical ne s'efface pas : son verrou est levé pour ce nettoyage seulement.
set local session_replication_role = replica;
delete from public.patient_allergies;
delete from public.patient_history_items;
delete from public.patient_treatments;
delete from public.patient_medical_summaries;
set local session_replication_role = origin;
delete from public.patients;

set local role authenticated;

-- Accueil : création ---------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok(
  $$select public.create_patient(
      p_facility_id => '00000000-0000-4000-8000-000000000101', p_last_name => '  hounkpè ',
      p_first_name => 'aïcha', p_gender => 'F', p_birth_date => '1990-04-12',
      p_phone => '+229 97 00 11 22', p_contact_name => 'Koffi Hounkpè', p_contact_relationship => 'Époux',
      p_contact_phone => '+229 96 00 00 01')$$,
  'l''agent d''accueil enregistre un patient'
);
select matches(
  (select patient_number from public.patients where phone = '+229 97 00 11 22'),
  '^PAT-[0-9]{4}-[0-9]{6}$', 'le numéro patient est attribué automatiquement (PAT-AAAA-000001)'
);
select is(
  (select last_name || '|' || first_name from public.patients where phone = '+229 97 00 11 22'),
  'HOUNKPÈ|Aïcha', 'le nom est en majuscules et le prénom avec une majuscule initiale'
);
select is(
  (select count(*)::int from public.patient_contacts c join public.patients p on p.id = c.patient_id
   where p.phone = '+229 97 00 11 22' and c.is_primary),
  1, 'la personne à prévenir est enregistrée comme contact principal'
);
select is(
  (select created_by::text from public.patients where phone = '+229 97 00 11 22'),
  '00000000-0000-4000-8000-000000001002', 'l''auteur de la création est enregistré'
);

-- Validation
select throws_ok(
  $$select public.create_patient('00000000-0000-4000-8000-000000000101', 'X', 'Y', 'F', current_date + 2)$$,
  '22023', 'La date de naissance ne peut pas être dans le futur.', 'une date de naissance future est refusée'
);
select throws_ok(
  $$select public.create_patient('00000000-0000-4000-8000-000000000101', '  ', 'Y', 'F', '2000-01-01')$$,
  '22023', 'Le nom et le prénom sont obligatoires.', 'un nom vide est refusé'
);
select throws_ok(
  $$select public.create_patient('00000000-0000-4000-8000-000000000101', 'X', 'Y', 'Z', '2000-01-01')$$,
  '22023', null, 'un sexe inconnu est refusé'
);
select throws_ok(
  $$select public.create_patient('00000000-0000-4000-8000-000000000101', 'X', 'Y', 'M', '2000-01-01',
                                 p_phone => 'abc')$$,
  '22023', 'Le numéro de téléphone n''est pas valide (8 à 15 chiffres).', 'un téléphone invalide est refusé'
);

-- Écriture directe interdite
select throws_ok(
  $$insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
    values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'X', 'Y', 'M', '2000-01-01')$$,
  '42501', null, 'on ne peut pas créer un patient sans passer par create_patient'
);
select throws_ok(
  $$update public.patients set last_name = 'PIRATE'$$,
  '42501', null, 'on ne peut pas modifier un patient sans passer par update_patient'
);

-- Recherche et doublons
select lives_ok(
  $$select public.create_patient('00000000-0000-4000-8000-000000000101', 'Dossou', 'Jean-Marc', 'M', '1985-01-01',
                                 p_birth_date_is_estimated => true)$$,
  'un patient à date de naissance estimée peut être enregistré'
);
select is(
  (select array_agg(last_name order by last_name) from public.search_patients('hounkpe aicha')),
  array['HOUNKPÈ']::varchar[], 'la recherche ignore les accents et la casse, mot par mot'
);
select is(
  (select count(*)::int from public.search_patients('97 00 11')), 1, 'on retrouve un patient par son téléphone'
);
select is(
  (select count(*)::int from public.search_patients('a')), 0, 'une recherche d''un seul caractère ne renvoie rien'
);
select is(
  (select last_name from public.find_patient_duplicates('Hounkpe', 'Aicha', '1990-06-01')),
  'HOUNKPÈ', 'un nom très proche avec une date de naissance proche est signalé comme doublon possible'
);
select is(
  (select last_name from public.find_patient_duplicates('Autre', 'Nom', null, '22997001122')),
  'HOUNKPÈ', 'le même téléphone est signalé comme doublon possible'
);

-- Modification par l'accueil
select lives_ok(
  $$select public.update_patient(
      (select id from public.patients where last_name = 'DOSSOU'),
      (select updated_at from public.patients where last_name = 'DOSSOU'),
      'Dossou', 'Jean-Marc', 'M', '1985-03-15',
      p_occupation => 'Enseignant', p_contact_name => 'Rose Dossou')$$,
  'l''agent d''accueil modifie une fiche'
);
select is(
  (select occupation || '|' || birth_date_is_estimated::text from public.patients where last_name = 'DOSSOU'),
  'Enseignant|false', 'la modification remplace les informations de la fiche'
);
select is(
  (select name from public.patient_contacts c join public.patients p on p.id = c.patient_id
   where p.last_name = 'DOSSOU' and c.is_primary),
  'Rose Dossou', 'une personne à prévenir est ajoutée lors de la modification'
);
select throws_ok(
  $$select public.update_patient((select id from public.patients where last_name = 'DOSSOU'),
                                 '2000-01-01 00:00:00+00', 'Dossou', 'Jean-Marc', 'M', '1985-03-15')$$,
  '40001', null, 'une fiche modifiée entre-temps par quelqu''un d''autre n''est pas écrasée'
);
select lives_ok(
  $$select public.update_patient((select id from public.patients where last_name = 'DOSSOU'),
                                 (select updated_at from public.patients where last_name = 'DOSSOU'),
                                 'Dossou', 'Jean-Marc', 'M', '1985-03-15', p_occupation => 'Enseignant')$$,
  'on peut retirer la personne à prévenir'
);
select is(
  (select count(*)::int from public.patient_contacts c join public.patients p on p.id = c.patient_id
   where p.last_name = 'DOSSOU' and c.status = 'ACTIVE'),
  0, 'sans nom de contact, le contact principal est désactivé'
);
select throws_ok(
  $$select public.create_patient('00000000-0000-4000-8000-000000000101', 'X', 'Y', 'M', '2000-01-01',
                                 p_blood_group => 'Z+')$$,
  '22023', 'Groupe sanguin inconnu.', 'un groupe sanguin inconnu est refusé avec un message en français'
);
select throws_ok(
  $$select public.create_patient('00000000-0000-4000-8000-000000000101', 'X', 'Y', 'M', '2000-01-01',
                                 p_contact_phone => '+229 01 90 00 00 00')$$,
  '22023', 'Indiquez le nom de la personne à prévenir.', 'un contact sans nom est refusé'
);
select is(
  (select count(*)::int from public.search_patients('97001122')), 1,
  'on retrouve un patient en tapant son téléphone sans espaces'
);
select is(
  (select last_name from public.find_patient_duplicates('Autre', 'Nom', null, '01 97 00 11 22')),
  'HOUNKPÈ', 'un même téléphone avec ou sans indicatif est reconnu comme doublon'
);
select is(
  (select count(*)::int from public.search_patients('100%_')), 0,
  'les caractères spéciaux de la recherche ne sont pas interprétés'
);

-- Caissier : lecture seule
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((select count(*)::int from public.patients), 2, 'le caissier voit les patients');
select throws_ok(
  $$select public.create_patient('00000000-0000-4000-8000-000000000101', 'X', 'Y', 'M', '2000-01-01')$$,
  '42501', null, 'le caissier ne peut pas enregistrer de patient'
);

-- Aide-soignant : pas de modification
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select throws_ok(
  $$select public.update_patient((select id from public.patients where last_name = 'DOSSOU'),
                                 (select updated_at from public.patients where last_name = 'DOSSOU'),
                                 'Dossou', 'X', 'M', '1985-03-15')$$,
  '42501', null, 'l''aide-soignant ne peut pas modifier une fiche'
);

-- Administrateur : pas d'accès aux patients
select pg_temp.login('00000000-0000-4000-8000-000000001001');
select is((select count(*)::int from public.patients), 0, 'l''administrateur ne voit pas les patients');
select is((select count(*)::int from public.search_patients('dossou')), 0, '… ni par la recherche');
select is((select count(*)::int from public.patient_contacts), 0, '… ni leurs personnes à prévenir');
select is((select count(*)::int from public.audit_logs where module = 'patient'), 0,
          '… ni leurs données dans le journal d''audit');
select throws_ok($$select app.next_document_number('PATIENT', null, '00000000-0000-4000-8000-000000000001')$$,
                 '42501', null, 'personne ne peut consommer un numéro patient en dehors d''une création');

reset role;

-- Traçabilité
select ok(
  (select count(*) from public.audit_logs where table_name = 'patients' and module = 'patient') >= 3,
  'les créations et modifications de patients sont journalisées'
);
select is(
  (select array_agg(distinct payload::text) from public.domain_events where entity_type = 'patient'),
  array['{}'], 'les événements patient ne contiennent aucune donnée nominative'
);

-- Majuscules : noms de personnes, titres et libellés
reset role;
select is((select array_agg(app.capitalize_person(x) order by n)
           from unnest(array['n''dri', 'd’almeida', 'jean-paul', 'kossi de souza', 'KONÉ']) with ordinality as t (x, n)),
          array['N''Dri', 'D’Almeida', 'Jean-Paul', 'Kossi de Souza', 'KONÉ'], 'majuscule à chaque mot, aussi après l''apostrophe');
select is((select array_agg(app.capitalize_first(x) order by n)
           from unnest(array['élévation', 'anti-HBs', 'pH', 'hCG', '5-HT']) with ordinality as t (x, n)),
          array['Élévation', 'Anti-HBs', 'pH', 'hCG', '5-HT'], 'première lettre en majuscule, sigles intacts');
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.create_patient(p_facility_id => '00000000-0000-4000-8000-000000000101', p_last_name => 'n''guessan',
                    p_first_name => 'n''dri marie-ange', p_gender => 'F', p_birth_date => '1990-01-01', p_occupation => 'couturière',
                    p_contact_name => 'koffi d''almeida', p_contact_relationship => 'frère')$$, 'patiente au nom à apostrophe');
select is((select p.last_name || '|' || p.first_name || '|' || p.occupation || '|' || c.name || '|' || c.relationship
           from public.patients p join public.patient_contacts c on c.patient_id = p.id where p.last_name = 'N''GUESSAN'),
          'N''GUESSAN|N''Dri Marie-Ange|Couturière|Koffi D''Almeida|Frère', 'nom, profession et personne à prévenir en majuscules');

select * from finish();
rollback;
