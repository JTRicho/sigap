-- Hospitalisation : demande, réservation, installation, changement de lit, sortie, décès, lits,
-- chambres, verrous, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(134);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.svc(p_code text) returns uuid language sql security definer as $$
  select id from public.services where code = p_code
$$;
create function pg_temp.bed(p_code text) returns public.beds language sql security definer as $$
  select * from public.beds where code = p_code
$$;
create function pg_temp.adm(p_last_name text) returns public.admissions language sql security definer as $$
  select a.* from public.admissions a where a.patient_id = pg_temp.pid(p_last_name)
  order by a.admission_number desc limit 1
$$;
create function pg_temp.dis(p_last_name text) returns public.discharges language sql security definer as $$
  select d.* from public.discharges d where d.admission_id = (pg_temp.adm(p_last_name)).id
  order by d.status desc limit 1
$$;
-- Demande courante : médecin 5 responsable.
create function pg_temp.ask(p_last_name text, p_service text default 'HMED', p_doctor int default 5) returns public.admissions
language sql as $$
  select public.request_admission(pg_temp.pid(p_last_name), pg_temp.fac(), pg_temp.svc(p_service), 'URGENT',
                                  'Paludisme grave', ('00000000-0000-4000-8000-00000000' || (1000 + p_doctor)::text)::uuid)
$$;
create function pg_temp.admit(p_last_name text, p_bed text, p_at timestamptz default null) returns jsonb
language sql as $$
  select public.admit_patient((pg_temp.adm(p_last_name)).id, (pg_temp.adm(p_last_name)).updated_at,
                              (pg_temp.bed(p_bed)).id, p_at)
$$;
create function pg_temp.move(p_last_name text, p_bed text, p_at timestamptz default null, p_reason text default 'Isolement')
returns public.admissions language sql as $$
  select public.transfer_patient((pg_temp.adm(p_last_name)).id, (pg_temp.adm(p_last_name)).updated_at,
                                 (pg_temp.bed(p_bed)).id, p_reason, p_at)
$$;
create function pg_temp.leave(p_last_name text, p_type text default 'HOME', p_dest text default null,
                              p_died timestamptz default null) returns public.discharges language sql as $$
  select public.order_discharge((pg_temp.adm(p_last_name)).id, (pg_temp.adm(p_last_name)).updated_at, p_type,
                                'Paludisme grave guéri', 'Évolution favorable sous artésunate.', 'Contrôle à J7', p_dest, p_died)
$$;
create function pg_temp.gone(p_last_name text, p_at timestamptz default null) returns public.admissions language sql as $$
  select public.confirm_departure((pg_temp.adm(p_last_name)).id, (pg_temp.adm(p_last_name)).updated_at, p_at)
$$;
create function pg_temp.bedst(p_bed text, p_status text, p_reason text default null) returns public.beds language sql as $$
  select public.set_bed_status((pg_temp.bed(p_bed)).id, (pg_temp.bed(p_bed)).updated_at, p_status, p_reason)
$$;

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Données de démonstration et rôles
-- ---------------------------------------------------------------------------
select is((select count(*)::int from public.rooms), 7, '7 chambres de démonstration');
select is((select count(*)::int from public.beds where status = 'AVAILABLE'), 17, '17 lits disponibles');
select is(
  (select array_agg(p.code::text order by p.code) from public.role_permissions rp
   join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
   where r.code = 'INFIRMIER'),
  array['consultation.care', 'consultation.view', 'document.issue_presence', 'document.view', 'emergency.care', 'emergency.register', 'emergency.triage', 'emergency.view', 'emergency.view_record',
        'hospitalization.admit', 'hospitalization.care', 'hospitalization.clean_beds', 'hospitalization.manage_beds', 'hospitalization.view',
        'hospitalization.view_record', 'hr.self', 'patient.create', 'patient.edit_medical', 'patient.view', 'patient.view_medical', 'pharmacy.administer', 'pharmacy.request', 'purchasing.request', 'queue.call',
        'queue.view', 'store.request', 'vitals.create', 'vitals.update', 'vitals.view'],
  'droits de l''infirmier');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Demande
-- ---------------------------------------------------------------------------
select pg_temp.login(16);
select throws_ok($$select pg_temp.ask('HOUNKPÈ')$$, '42501', 'Vous n''avez pas le droit de demander une hospitalisation.',
                 'l''infirmier ne demande pas une hospitalisation');
select pg_temp.login(5);
select throws_ok($$select pg_temp.ask('HOUNKPÈ', 'CAISSE')$$, '22023', 'Choisissez un service qui a des chambres.',
                 'un service sans chambre est refusé');
select throws_ok($$select pg_temp.ask('HOUNKPÈ', 'HMED', 16)$$, '22023', 'Choisissez le médecin responsable.',
                 'le responsable est un médecin');
select throws_ok($$select public.request_admission(pg_temp.pid('HOUNKPÈ'), pg_temp.fac(), pg_temp.svc('HMED'), 'URGENT', '  ',
                   '00000000-0000-4000-8000-000000001005')$$, '22023', 'Indiquez le motif de l''hospitalisation.', 'motif obligatoire');
select throws_ok($$select public.request_admission(pg_temp.pid('HOUNKPÈ'), pg_temp.fac(), pg_temp.svc('HMED'), 'AUTRE', 'x',
                   '00000000-0000-4000-8000-000000001005')$$, '22023', null, 'type inconnu refusé');
select throws_ok($$select public.request_admission(pg_temp.pid('HOUNKPÈ'), pg_temp.fac(), pg_temp.svc('HMED'), 'URGENT', 'x',
                   '00000000-0000-4000-8000-000000001005', current_date - 5)$$, '22023', null, 'date prévue passée refusée');
select throws_ok($$select public.request_admission(pg_temp.pid('HOUNKPÈ'), pg_temp.fac(), pg_temp.svc('HMED'), 'URGENT', 'x',
                   '00000000-0000-4000-8000-000000001005', null, null, gen_random_uuid())$$, '22023',
                 'Cette venue ne correspond pas à ce patient.', 'venue d''un autre patient refusée');
select throws_ok($$select public.request_admission(gen_random_uuid(), pg_temp.fac(), pg_temp.svc('HMED'), 'URGENT', 'x',
                   '00000000-0000-4000-8000-000000001005')$$, 'P0002', 'Ce patient est introuvable.', 'patient inconnu');
select lives_ok($$select pg_temp.ask('HOUNKPÈ')$$, 'le médecin demande une hospitalisation');
select is((pg_temp.adm('HOUNKPÈ')).status::text, 'REQUESTED', 'demande en attente');
select matches((pg_temp.adm('HOUNKPÈ')).admission_number::text, '^HOS-\d{4}-\d{6}$', 'numéro HOS');
select throws_ok($$select pg_temp.ask('HOUNKPÈ')$$, '22023', 'Ce patient a déjà une hospitalisation en cours ou demandée.',
                 'une seule hospitalisation en cours par patient');
select pg_temp.login(8);
select lives_ok($$select pg_temp.ask('AGOSSOU', 'MATER', 10)$$, 'la sage-femme demande, le gynécologue est responsable');

-- Mise à jour
select pg_temp.login(5);
select lives_ok($$select public.update_admission((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at,
                  pg_temp.svc('HMED'), 'URGENT', 'Paludisme grave, anémie', '00000000-0000-4000-8000-000000001005',
                  current_date + 3, 'Groupe O+')$$, 'le médecin complète la demande');
select is((pg_temp.adm('HOUNKPÈ')).reason::text, 'Paludisme grave, anémie', 'motif mis à jour');
select throws_ok($$select public.update_admission((pg_temp.adm('HOUNKPÈ')).id, now() - interval '1 hour',
                  pg_temp.svc('HMED'), 'URGENT', 'x', '00000000-0000-4000-8000-000000001005', null, null)$$, '40001', null,
                 'dossier modifié entre-temps');

-- ---------------------------------------------------------------------------
-- Réservation
-- ---------------------------------------------------------------------------
select pg_temp.login(16);
select lives_ok($$select public.reserve_bed((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at,
                  (pg_temp.bed('MED-1-A')).id)$$, 'l''infirmier réserve un lit');
select is((select occupancy from public.bed_board(pg_temp.fac()) where bed_code = 'MED-1-A'), 'RESERVED', 'lit réservé au tableau');
select throws_ok($$select public.reserve_bed((pg_temp.adm('AGOSSOU')).id, (pg_temp.adm('AGOSSOU')).updated_at,
                  (pg_temp.bed('MED-1-A')).id)$$, '22023', 'Ce lit est réservé pour un autre patient.', 'pas deux réservations');
select throws_ok($$select pg_temp.admit('AGOSSOU', 'MED-1-A')$$, '22023', 'Ce lit est réservé pour un autre patient.',
                 'un lit réservé n''est pas pris par un autre');
select throws_ok($$select pg_temp.bedst('MED-1-A', 'MAINTENANCE', 'Roue cassée')$$, '22023',
                 'Ce lit est réservé : libérez d''abord la réservation.', 'pas de maintenance sur un lit réservé');
select pg_temp.login(3);
select throws_ok($$select public.reserve_bed((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at, null)$$,
                 '42501', 'Vous n''avez pas le droit de réserver un lit.', 'l''aide-soignant ne réserve pas');

-- ---------------------------------------------------------------------------
-- Installation
-- ---------------------------------------------------------------------------
select is((select reserved_bed_code || '/' || patient_last_name from public.admissions_waiting(pg_temp.fac()) where reserved_bed_id is not null),
          'MED-1-A/HOUNKPÈ', 'l''aide-soignant voit les demandes en attente');
select is((select count(*)::int from public.admissions), 0, 'mais pas les dossiers (motif)');
select pg_temp.login(5);
select throws_ok($$select pg_temp.admit('HOUNKPÈ', 'MED-1-A')$$, '42501', 'Vous n''avez pas le droit d''installer un patient.',
                 'le médecin n''installe pas');
select throws_ok($$select public.reserve_bed((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at, null)$$, '42501', null,
                 'et ne gère pas les lits');
select pg_temp.login(4);
select throws_ok($$select * from public.admissions_waiting(pg_temp.fac())$$, '42501', null, 'le caissier ne voit pas les demandes');
select pg_temp.login(16);
select throws_ok($$select pg_temp.admit('HOUNKPÈ', 'MED-1-A', now() + interval '1 hour')$$, '22023', null, 'pas dans le futur');
select throws_ok($$select pg_temp.admit('HOUNKPÈ', 'MED-1-A', now() - interval '3 days')$$, '22023', null, 'pas trop ancien');
select lives_ok($$select pg_temp.admit('HOUNKPÈ', 'MED-1-A', now() - interval '10 hours')$$, 'l''infirmier installe le patient');
select is((pg_temp.adm('HOUNKPÈ')).status::text, 'ADMITTED', 'patient hospitalisé');
select ok((pg_temp.adm('HOUNKPÈ')).reserved_bed_id is null, 'la réservation devient une occupation');
select is((select occupancy || '/' || patient_last_name from public.bed_board(pg_temp.fac()) where bed_code = 'MED-1-A'),
          'OCCUPIED/HOUNKPÈ', 'occupant au tableau');
select throws_ok($$select pg_temp.admit('HOUNKPÈ', 'MED-1-B')$$, '22023',
                 'Ce patient est déjà installé, ou la demande est annulée.', 'pas deux installations');
select throws_ok($$select pg_temp.admit('AGOSSOU', 'MED-1-A')$$, '22023', 'Ce lit est occupé.', 'lit occupé refusé');
select throws_ok($$select pg_temp.bedst('MED-1-A', 'AVAILABLE')$$, '22023', 'Ce lit est occupé.', 'état d''un lit occupé figé');
select throws_ok($$select public.reserve_bed((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at,
                  (pg_temp.bed('MED-1-B')).id)$$, '22023', null, 'pas de réservation après l''installation');
select pg_temp.login(5);
select throws_ok($$select public.update_admission((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at,
                  pg_temp.svc('HCHIR'), 'URGENT', 'x', '00000000-0000-4000-8000-000000001005', null, null)$$, '22023',
                 'Pour changer de service, changez le patient de lit.', 'service lié au lit une fois installé');

-- ---------------------------------------------------------------------------
-- Changement de lit
-- ---------------------------------------------------------------------------
select pg_temp.login(16);
select throws_ok($$select pg_temp.move('HOUNKPÈ', 'CHIR-2-A', null, ' ')$$, '22023', 'Indiquez le motif.', 'motif obligatoire');
select throws_ok($$select pg_temp.move('HOUNKPÈ', 'MED-1-A')$$, '22023', 'Le patient est déjà dans ce lit.', 'même lit refusé');
select throws_ok($$select pg_temp.move('AGOSSOU', 'MED-3-A')$$, '22023', 'Ce patient n''est pas installé dans un lit.',
                 'pas de changement avant l''installation');
select throws_ok($$select pg_temp.move('HOUNKPÈ', 'CHIR-2-A', now() - interval '12 hours')$$, '22023',
                 'L''heure doit être après l''installation dans le lit actuel.', 'heure après l''installation');
select lives_ok($$select pg_temp.move('HOUNKPÈ', 'CHIR-2-A', now() - interval '6 hours')$$, 'changement de lit');
select is((pg_temp.adm('HOUNKPÈ')).service_id, pg_temp.svc('HCHIR'), 'le service suit la chambre');
select is((pg_temp.bed('MED-1-A')).status::text, 'CLEANING', 'l''ancien lit part au nettoyage');
select is((select array_agg(status || ':' || room_type order by start_at) from public.bed_assignments
           where admission_id = (pg_temp.adm('HOUNKPÈ')).id), array['ENDED:WARD', 'ACTIVE:PRIVATE'], 'historique des lits');
select throws_ok($$select pg_temp.admit('AGOSSOU', 'MED-1-A')$$, '22023', 'Ce lit n''est pas encore nettoyé.', 'lit à nettoyer refusé');

-- Remise en service par l'aide-soignant
select pg_temp.login(3);
select throws_ok($$select pg_temp.bedst('MED-1-B', 'MAINTENANCE', 'x')$$, '42501',
                 'Vous pouvez seulement remettre en service un lit nettoyé.', 'l''aide-soignant ne met pas en maintenance');
select throws_ok($$select public.set_bed_status((pg_temp.bed('MED-1-A')).id, now() - interval '1 hour', 'AVAILABLE')$$, '40001',
                 null, 'lit modifié entre-temps');
select lives_ok($$select pg_temp.bedst('MED-1-A', 'AVAILABLE')$$, 'l''aide-soignant remet le lit en service');

-- Un lit ne reçoit pas deux patients au même moment, même en antidatant.
select pg_temp.login(16);
select throws_ok($$select pg_temp.admit('AGOSSOU', 'MED-1-A', now() - interval '8 hours')$$, '22023',
                 'À cette heure, ce lit était encore occupé par un autre patient. Corrigez l''heure.', 'chevauchement refusé');
select pg_temp.login(3);
select ok(not (pg_temp.admit('AGOSSOU', 'MED-1-A', now() - interval '5 hours') ? 'reason'),
          'l''aide-soignant installe la patiente, sans recevoir le motif');
select pg_temp.login(16);

-- Maintenance
select throws_ok($$select pg_temp.bedst('MED-3-A', 'MAINTENANCE')$$, '22023', 'Indiquez le motif.', 'motif de maintenance');
select lives_ok($$select pg_temp.bedst('MED-3-A', 'MAINTENANCE', 'Roue cassée')$$, 'lit en maintenance');
select throws_ok($$select pg_temp.move('AGOSSOU', 'MED-3-A')$$, '22023', 'Ce lit est hors service.', 'lit hors service refusé');

-- ---------------------------------------------------------------------------
-- Annulation
-- ---------------------------------------------------------------------------
select throws_ok($$select public.cancel_admission((pg_temp.adm('AGOSSOU')).id, (pg_temp.adm('AGOSSOU')).updated_at, 'x')$$,
                 '22023', null, 'une patiente installée ne s''annule pas comme une demande');
select lives_ok($$select public.undo_admission((pg_temp.adm('AGOSSOU')).id, (pg_temp.adm('AGOSSOU')).updated_at,
                  'Erreur de patiente')$$, 'l''infirmier annule une installation par erreur');
select is((pg_temp.adm('AGOSSOU')).status::text, 'REQUESTED', 'la demande redevient en attente');
select is((select array_agg(status::text) from public.bed_assignments where admission_id = (pg_temp.adm('AGOSSOU')).id),
          array['CANCELLED'], 'l''occupation est annulée');
select is((pg_temp.bed('MED-1-A')).status::text, 'CLEANING', 'le lit repasse par le nettoyage');
select lives_ok($$select pg_temp.admit('AGOSSOU', 'MED-1-B', now() - interval '30 hours')$$, 'réinstallée, heure antidatée');
select lives_ok($$select public.undo_admission((pg_temp.adm('AGOSSOU')).id, (pg_temp.adm('AGOSSOU')).updated_at, 'Heure')$$,
                'le délai de 24 h part de la saisie, pas de l''heure saisie');
select pg_temp.login(8);
select throws_ok($$select public.cancel_admission((pg_temp.adm('AGOSSOU')).id, (pg_temp.adm('AGOSSOU')).updated_at, '')$$,
                 '22023', 'Indiquez le motif.', 'motif d''annulation');
select lives_ok($$select public.cancel_admission((pg_temp.adm('AGOSSOU')).id, (pg_temp.adm('AGOSSOU')).updated_at,
                  'Patiente rentrée')$$, 'demande annulée');

-- ---------------------------------------------------------------------------
-- Sortie
-- ---------------------------------------------------------------------------
select pg_temp.login(16);
select throws_ok($$select pg_temp.leave('HOUNKPÈ')$$, '42501', 'Seul un médecin décide la sortie.', 'pas l''infirmier');
select throws_ok($$select pg_temp.gone('HOUNKPÈ')$$, '22023', 'Un médecin doit d''abord décider la sortie.', 'pas de départ sans décision');
select pg_temp.login(5);
select throws_ok($$select pg_temp.leave('HOUNKPÈ', 'TRANSFERRED')$$, '22023', 'Indiquez l''établissement d''accueil.', 'transfert : où ?');
select throws_ok($$select pg_temp.leave('HOUNKPÈ', 'HOME', null, now())$$, '22023', null, 'heure de décès seulement pour un décès');
select throws_ok($$select public.order_discharge((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at, 'HOME', 'x', ' ')$$,
                 '22023', 'Rédigez le compte rendu de sortie.', 'compte rendu obligatoire');
select lives_ok($$select pg_temp.leave('HOUNKPÈ')$$, 'le médecin décide la sortie');
select is((pg_temp.adm('HOUNKPÈ')).status::text, 'DISCHARGE_ORDERED', 'sortie décidée');
select is((select occupancy from public.bed_board(pg_temp.fac()) where bed_code = 'CHIR-2-A'), 'OCCUPIED', 'le lit reste occupé jusqu''au départ');
select throws_ok($$select pg_temp.leave('HOUNKPÈ')$$, '22023', null, 'pas deux décisions');
select lives_ok($$select public.revoke_discharge((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at, 'Fièvre')$$,
                'sortie annulée avant le départ');
select is((pg_temp.adm('HOUNKPÈ')).status::text, 'ADMITTED', 'de nouveau hospitalisé');
select pg_temp.login(16);
select throws_ok($$select public.undo_admission((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at, 'x')$$,
                 '22023', 'Un compte rendu de sortie a déjà été signé pour cette hospitalisation.', 'plus d''annulation après un compte rendu');
select pg_temp.login(5);
select lives_ok($$select pg_temp.leave('HOUNKPÈ', 'TRANSFERRED', 'CNHU de Cotonou')$$, 'nouvelle décision : transfert');
select is((select count(*)::int from public.discharges where admission_id = (pg_temp.adm('HOUNKPÈ')).id), 2, 'les deux comptes rendus sont gardés');
select pg_temp.login(16);
select throws_ok($$select pg_temp.gone('HOUNKPÈ', now() - interval '7 hours')$$, '22023', null, 'départ après l''entrée dans le lit');
select lives_ok($$select pg_temp.gone('HOUNKPÈ', now() - interval '1 hour')$$, 'l''infirmier confirme le départ');
select is((pg_temp.adm('HOUNKPÈ')).status::text, 'DISCHARGED', 'hospitalisation terminée');
select is((pg_temp.bed('CHIR-2-A')).status::text, 'CLEANING', 'lit libéré, à nettoyer');
select throws_ok($$select public.add_discharge_addendum((select id from public.discharges
                    where admission_id = (pg_temp.adm('HOUNKPÈ')).id and status = 'SIGNED'), 'x')$$, '42501', null, 'avenant : médecin');
select pg_temp.login(5);
select lives_ok($$select public.add_discharge_addendum((select id from public.discharges
                    where admission_id = (pg_temp.adm('HOUNKPÈ')).id and status = 'SIGNED'), 'Résultat reçu')$$, 'avenant après le départ');
select lives_ok(format($$select public.add_discharge_addendum(%L, 'Culture négative', 'aaaaaaaa-0000-4000-8000-000000000001')$$,
                       (select id from public.discharges where admission_id = (pg_temp.adm('HOUNKPÈ')).id and status = 'SIGNED')), 'avenant envoyé');
select lives_ok(format($$select public.add_discharge_addendum(%L, 'Culture négative', 'aaaaaaaa-0000-4000-8000-000000000001')$$,
                       (select id from public.discharges where admission_id = (pg_temp.adm('HOUNKPÈ')).id and status = 'SIGNED')), 'même envoi répété accepté');
select is((select count(*)::int from public.discharge_addenda where content = 'Culture négative'), 1, 'sans doublon');
select throws_ok($$select public.add_discharge_addendum((select id from public.discharges
                    where admission_id = (pg_temp.adm('HOUNKPÈ')).id and status = 'REVOKED'), 'x')$$, '22023', null,
                 'pas d''avenant sur une décision annulée');
select throws_ok($$select public.revoke_discharge((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at, 'x')$$, '22023',
                 null, 'plus d''annulation après le départ');

-- ---------------------------------------------------------------------------
-- Décès
-- ---------------------------------------------------------------------------
select lives_ok($$select pg_temp.ask('TOSSOU')$$, 'demande pour un autre patient');
select pg_temp.login(8);
select lives_ok($$select pg_temp.admit('TOSSOU', 'MED-2-A', now() - interval '5 hours')$$, 'la sage-femme peut installer');
select pg_temp.login(5);
select throws_ok($$select pg_temp.leave('TOSSOU', 'DECEASED')$$, '22023', 'Indiquez la date et l''heure du décès.', 'heure du décès');
select throws_ok($$select pg_temp.leave('TOSSOU', 'DECEASED', null, now() - interval '6 hours')$$, '22023', null, 'décès après l''installation');
select lives_ok($$select pg_temp.leave('TOSSOU', 'DECEASED', null, now() - interval '1 hour')$$, 'le médecin déclare le décès');
select is((select status::text from public.patients where id = pg_temp.pid('TOSSOU')), 'DECEASED', 'dossier du patient décédé');
select throws_ok($$select public.revoke_discharge((pg_temp.adm('TOSSOU')).id, (pg_temp.adm('TOSSOU')).updated_at, 'x')$$, '22023',
                 'Un décès déclaré ne s''annule pas ici.', 'un décès ne s''annule pas');
select pg_temp.login(16);
select throws_ok($$select pg_temp.gone('TOSSOU', now() - interval '2 hours')$$, '22023',
                 'Le départ ne peut pas précéder l''heure du décès.', 'départ après le décès');
select lives_ok($$select pg_temp.gone('TOSSOU')$$, 'départ confirmé');
select pg_temp.login(5);
select throws_ok($$select pg_temp.ask('TOSSOU')$$, '22023', 'Ce patient est enregistré comme décédé.', 'pas de demande pour un décédé');

-- Décès déclaré ailleurs (bloc, maternité) après une sortie « vivant », et grossesse en cours.
select lives_ok($$select pg_temp.ask('ADJOVI')$$, 'demande');
select pg_temp.login(3);
select lives_ok($$select pg_temp.admit('ADJOVI', 'MED-2-B', now() - interval '5 hours')$$, 'installation');
select pg_temp.login(5);
select lives_ok($$select pg_temp.leave('ADJOVI')$$, 'sortie à domicile décidée');
reset role;
insert into public.pregnancies (organization_id, facility_id, patient_id, lmp_date, expected_due_date, gravida, parity,
                                referent_id, registered_by)
values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.pid('ADJOVI'), current_date - 100, current_date + 180, 1, 0,
        '00000000-0000-4000-8000-000000001008', '00000000-0000-4000-8000-000000001008');
update public.patients set status = 'DECEASED' where id = pg_temp.pid('ADJOVI');
set local role authenticated;
select pg_temp.login(16);
select throws_ok($$select pg_temp.gone('ADJOVI')$$, '22023', null, 'pas de départ « vivant » pour un patient décédé');
select pg_temp.login(5);
select lives_ok($$select public.revoke_discharge((pg_temp.adm('ADJOVI')).id, (pg_temp.adm('ADJOVI')).updated_at, 'Décès')$$,
                'le médecin annule la sortie à domicile');
select pg_temp.login(16);
select throws_ok($$select public.undo_admission((pg_temp.adm('ADJOVI')).id, (pg_temp.adm('ADJOVI')).updated_at, 'x')$$, '22023',
                 null, 'pas d''annulation de l''installation d''un patient décédé');
select ok((select patient_deceased from public.bed_board(pg_temp.fac()) where bed_code = 'MED-2-B'), 'décès signalé au tableau');
select pg_temp.login(5);
select throws_ok($$select pg_temp.leave('ADJOVI')$$, '22023', 'Ce patient est enregistré comme décédé : choisissez « décès ».',
                 'sortie « vivant » refusée');
select lives_ok($$select pg_temp.leave('ADJOVI', 'DECEASED', null, now() - interval '1 hour')$$, 'sortie par décès signée');
select is((select end_type::text from public.pregnancies where patient_id = pg_temp.pid('ADJOVI')), 'MATERNAL_DEATH',
          'la grossesse en cours est close avec le décès');

-- ---------------------------------------------------------------------------
-- Chambres et lits (administrateur)
-- ---------------------------------------------------------------------------
select throws_ok($$select public.save_room(null, pg_temp.fac(), pg_temp.svc('HMED'), 'MED-9', 'x', 'WARD', null, true)$$, '42501',
                 null, 'le médecin ne crée pas de chambre');
select pg_temp.login(1);
select lives_ok($$select public.save_room(null, pg_temp.fac(), pg_temp.svc('HMED'), 'med-9', 'Isolement', 'PRIVATE', null, true)$$,
                'l''administrateur crée une chambre');
select throws_ok($$select public.save_room(null, pg_temp.fac(), pg_temp.svc('HMED'), 'MED-9', 'x', 'WARD', null, true)$$, '22023',
                 'Ce code de chambre existe déjà.', 'code unique');
select lives_ok($$select public.save_bed(null, (select id from public.rooms where code = 'MED-9'), 'med-9-a', 'STANDARD')$$, 'ajoute un lit');
select is_empty($$select 1 from public.admissions$$, 'l''administrateur ne voit pas les hospitalisations');
select throws_ok($$select * from public.bed_board(pg_temp.fac())$$, '42501', null, 'ni le tableau des patients');

select pg_temp.login(5);
select lives_ok($$select pg_temp.ask('DOSSOU')$$, 'demande pour la nouvelle chambre');
select pg_temp.login(16);
select lives_ok($$select pg_temp.admit('DOSSOU', 'MED-9-A', now() - interval '2 hours')$$, 'installé dans la nouvelle chambre');
select is((select patient_birth_estimated::text || '/' || coalesce(patient_middle_name, '-') from public.bed_board(pg_temp.fac())
           where bed_code = 'MED-9-A'), 'true/-', 'âge estimé signalé au tableau');
select pg_temp.login(1);
select throws_ok($$select public.save_room(r.id, r.facility_id, r.service_id, r.code, r.name, 'VIP', r.floor, true, r.updated_at)
                   from public.rooms r where r.code = 'MED-9'$$, '22023', null, 'catégorie figée tant qu''un lit est occupé');

-- ---------------------------------------------------------------------------
-- Lecture et verrous
-- ---------------------------------------------------------------------------
select pg_temp.login(16);
select lives_ok($$select pg_temp.move('DOSSOU', 'CHIR-1-D')$$, 'mis par erreur en chirurgie');
select is((pg_temp.adm('DOSSOU')).service_id, pg_temp.svc('HCHIR'), 'le service suit la chambre');
select lives_ok($$select public.undo_admission((pg_temp.adm('DOSSOU')).id, (pg_temp.adm('DOSSOU')).updated_at, 'Erreur')$$,
                'installation annulée');
select is((select service_id::text || '/' || patient_birth_estimated::text from public.admissions_waiting(pg_temp.fac())
           where patient_last_name = 'DOSSOU'), pg_temp.svc('HMED')::text || '/true',
          'la demande retrouve le service demandé par le médecin');
select lives_ok($$select pg_temp.admit('DOSSOU', 'MED-1-D')$$, 'réinstallé');
select pg_temp.login(3);
select is_empty($$select 1 from public.discharges$$, 'l''aide-soignant ne lit pas les comptes rendus de sortie');
select is_empty($$select 1 from public.admissions$$, 'ni le motif d''hospitalisation');
select isnt_empty($$select 1 from public.bed_board(pg_temp.fac()) where patient_last_name = 'DOSSOU'$$, 'mais voit le tableau des lits');
select pg_temp.login(4);
select is_empty($$select 1 from public.admissions$$, 'le caissier ne lit pas les hospitalisations');
reset role;
select throws_ok($$delete from public.admissions$$, '22023', null, 'rien ne s''efface');
select throws_ok($$update public.discharges set summary = 'x' where status = 'SIGNED'$$, '22023', null, 'compte rendu signé figé');
select throws_ok($$update public.admissions set reason = 'x' where status = 'DISCHARGED'$$, '22023', null, 'hospitalisation terminée figée');

select * from finish();
rollback;
