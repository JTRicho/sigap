-- Venues et files d'attente : circuit accueil → constantes → caisse → consultation, droits.
-- Utilise les comptes et patients de démo du seed.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(76);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.login(text) to authenticated;

-- Consultation minimale signée (motif, diagnostic principal libre), qui termine le passage.
create function pg_temp.consult(p_ticket uuid) returns void language plpgsql as $f$
declare
  c public.consultations;
begin
  c := public.start_consultation(p_ticket);
  c := public.save_consultation_draft(c.id, c.updated_at, 'Motif', null, null, null,
         jsonb_build_array(jsonb_build_object('free_text', 'Bilan', 'diagnosis_type', 'PRIMARY')));
  perform public.sign_consultation(c.id, c.updated_at, p_ticket);
end;
$f$;
grant execute on function pg_temp.consult(uuid) to authenticated;


-- Raccourcis vers les données du seed (lus en tant que postgres, avant le changement de rôle).
create function pg_temp.pid(p_last_name text) returns uuid language sql as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.qid(p_code text) returns uuid language sql as $$
  select id from public.queues where code = p_code and facility_id = '00000000-0000-4000-8000-000000000101'
$$;
grant execute on function pg_temp.pid(text), pg_temp.qid(text) to authenticated;
alter function pg_temp.pid(text) security definer;
alter function pg_temp.qid(text) security definer;

-- Structure ---------------------------------------------------------------------
select has_table('public', 'queues', 'la table queues existe');
select has_table('public', 'encounters', 'la table encounters existe');
select has_table('public', 'queue_tickets', 'la table queue_tickets existe');
select is((select count(*)::int from public.queues where facility_id = '00000000-0000-4000-8000-000000000101'),
          3, 'le seed crée 3 files : constantes, caisse, consultation');
select ok(exists (select 1 from pg_catalog.pg_publication_tables
                  where pubname = 'supabase_realtime' and tablename = 'queue_tickets'),
          'les tickets sont publiés pour le temps réel');

set local role authenticated;

-- Accueil : ouverture d'une venue ----------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok(
  $$select public.open_encounter(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101', 'Fièvre', 'NORMAL',
                                 pg_temp.qid('CONSULTATION'))$$,
  '22023', 'Seule une urgence peut être envoyée directement après la caisse.',
  'une venue normale ne saute pas la caisse'
);
select lives_ok(
  $$select public.open_encounter(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101', 'Fièvre')$$,
  'l''agent d''accueil ouvre une venue'
);
select matches((select encounter_number from public.encounters where patient_id = pg_temp.pid('DOSSOU')),
               '^VIS-[0-9]{4}-[0-9]{6}$', 'la venue reçoit un numéro VIS-AAAA-000001');
select is((select daily_number from public.encounters where patient_id = pg_temp.pid('DOSSOU')),
          1, 'première venue du jour : N° 1');
select is((select q.code::text from public.queue_tickets t join public.queues q on q.id = t.queue_id
           where t.patient_id = pg_temp.pid('DOSSOU') and t.status = 'WAITING'),
          'VITALS', 'le patient attend aux constantes');
select throws_ok(
  $$select public.open_encounter(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101')$$,
  '22023', 'Ce patient a déjà une venue en cours.', 'pas deux venues en cours pour un patient'
);
select throws_ok(
  $$select public.open_encounter(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101', null, 'VITE')$$,
  '22023', 'Priorité inconnue.', 'une priorité inconnue est refusée'
);
select lives_ok(
  $$select public.open_encounter(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101')$$,
  'deuxième venue (normale)'
);
select lives_ok(
  $$select public.open_encounter(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101', 'Malaise', 'URGENT')$$,
  'troisième venue (urgente)'
);
select is((select daily_number from public.encounters where patient_id = pg_temp.pid('AGOSSOU')),
          3, 'les numéros du jour se suivent');
select throws_ok(
  $$select public.call_next_ticket(pg_temp.qid('VITALS'))$$,
  '42501', 'Vous ne pouvez pas appeler les patients de cette file.', 'l''accueil n''appelle pas aux constantes'
);
select throws_ok(
  $$insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number)
    values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
            pg_temp.pid('TOSSOU'), current_date, 99)$$,
  '42501', null, 'aucune écriture directe dans encounters'
);
select throws_ok(
  $$update public.queue_tickets set status = 'COMPLETED'$$,
  '42501', null, 'aucune écriture directe dans queue_tickets'
);

-- Caissier : ne peut pas appeler aux constantes ------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok(
  $$select public.call_next_ticket(pg_temp.qid('VITALS'))$$,
  '42501', 'Vous ne pouvez pas appeler les patients de cette file.', 'le caissier n''appelle pas aux constantes'
);
select is(public.call_next_ticket(pg_temp.qid('CASHIER')), null, 'personne n''attend encore à la caisse');
select throws_ok(
  $$select public.open_encounter(pg_temp.pid('TOSSOU'), '00000000-0000-4000-8000-000000000101')$$,
  '42501', 'Vous n''avez pas le droit d''orienter des patients dans cet établissement.',
  'le caissier n''ouvre pas de venue'
);

-- Aide-soignant : constantes ---------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select is((select patient_id from public.call_next_ticket(pg_temp.qid('VITALS'))), pg_temp.pid('AGOSSOU'),
          'l''urgence est appelée en premier');
select is((select patient_id from public.call_next_ticket(pg_temp.qid('VITALS'))), pg_temp.pid('AGOSSOU'),
          'rappeler « suivant » renvoie le patient déjà appelé (pas de double appel)');
select is((select called_by_name from public.queue_board('00000000-0000-4000-8000-000000000101')
           where patient_id = pg_temp.pid('AGOSSOU')),
          'Koffi Aide-Soignant', 'le tableau indique qui a appelé le patient');
select lives_ok(
  $$select public.start_ticket(t.id), public.complete_ticket(t.id)
    from public.queue_tickets t where t.patient_id = pg_temp.pid('AGOSSOU') and t.status = 'CALLED'$$,
  'constantes de l''urgence terminées'
);
select is((select q.code::text from public.queue_tickets t join public.queues q on q.id = t.queue_id
           where t.patient_id = pg_temp.pid('AGOSSOU') and t.status = 'WAITING'),
          'CASHIER', 'le patient passe automatiquement à la caisse');
select is((select count(*)::int from public.queue_tickets
           where patient_id = pg_temp.pid('AGOSSOU') and previous_ticket_id is not null),
          1, 'le ticket de caisse garde le lien avec le ticket précédent');
select is((select patient_id from public.call_next_ticket(pg_temp.qid('VITALS'))), pg_temp.pid('DOSSOU'),
          'puis le premier arrivé');
select lives_ok(
  $$select public.requeue_ticket((select id from public.queue_tickets
                                  where patient_id = pg_temp.pid('DOSSOU') and status = 'CALLED'))$$,
  'patient absent : remis en attente'
);
select is((select no_show_count::int from public.queue_tickets
           where patient_id = pg_temp.pid('DOSSOU') and status = 'WAITING'),
          1, 'l''absence est comptée');
select is((select coalesce(called_by::text, 'vide') || '|' || coalesce(called_at::text, 'vide') from public.queue_tickets
           where patient_id = pg_temp.pid('DOSSOU') and status = 'WAITING'),
          'vide|vide', 'remis en attente : plus d''appelant ni d''heure d''appel');
select is((select patient_id from public.call_next_ticket(pg_temp.qid('VITALS'))), pg_temp.pid('HOUNKPÈ'),
          'après une absence, le patient passe derrière ceux qui attendaient');
select throws_ok(
  $$select public.call_ticket((select id from public.queue_tickets
                               where patient_id = pg_temp.pid('DOSSOU') and status = 'WAITING'))$$,
  '22023', 'Terminez d''abord le patient que vous avez appelé.', 'un seul patient appelé à la fois par poste'
);
select throws_ok(
  $$select public.complete_ticket((select id from public.queue_tickets
                                   where patient_id = pg_temp.pid('HOUNKPÈ') and status = 'CALLED'))$$,
  '22023', 'Ce patient n''est pas en cours de prise en charge.', 'on ne termine pas un patient seulement appelé'
);
select lives_ok(
  $$select public.requeue_ticket((select id from public.queue_tickets
                                  where patient_id = pg_temp.pid('HOUNKPÈ') and status = 'CALLED'))$$,
  'deuxième absent'
);
select is((select patient_id from public.call_ticket((select id from public.queue_tickets
                                                      where patient_id = pg_temp.pid('DOSSOU') and status = 'WAITING'))),
          pg_temp.pid('DOSSOU'), 'on peut appeler un patient précis');
select lives_ok(
  $$select public.start_ticket((select id from public.queue_tickets
                                where patient_id = pg_temp.pid('DOSSOU') and status = 'CALLED'))$$,
  'patient présent : prise en charge'
);
select lives_ok(
  $$select public.complete_ticket((select id from public.queue_tickets
                                   where patient_id = pg_temp.pid('DOSSOU') and status = 'IN_SERVICE'))$$,
  'constantes terminées'
);

-- Caisse puis médecin --------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((select patient_id from public.call_next_ticket(pg_temp.qid('CASHIER'))), pg_temp.pid('AGOSSOU'),
          'à la caisse aussi, l''urgence passe d''abord');
select throws_ok(
  $$select public.start_ticket(t.id), public.complete_ticket(t.id)
    from public.queue_tickets t where t.status = 'CALLED' and t.queue_id = pg_temp.qid('CASHIER')$$,
  '22023', 'Ce patient n''a pas encore payé : utilisez « Facturer ».', 'on ne quitte pas la caisse sans payer'
);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 0);
-- Le patient n'a pas l'argent sur lui : remis en attente, sans être compté absent.
select lives_ok(
  $$select public.requeue_ticket(st.id)
    from public.queue_tickets t cross join lateral public.start_ticket(t.id) st
    where t.status = 'CALLED' and t.queue_id = pg_temp.qid('CASHIER')$$,
  'un patient en cours à la caisse peut être remis en attente'
);
select is((select status::text || '/' || no_show_count from public.queue_tickets
           where patient_id = pg_temp.pid('AGOSSOU') and queue_id = pg_temp.qid('CASHIER')),
          'WAITING/0', 'remis en attente sans être compté absent');
select is((select patient_id from public.call_next_ticket(pg_temp.qid('CASHIER'))), pg_temp.pid('DOSSOU'),
          'la caisse reçoit le suivant pendant ce temps');
select lives_ok(
  $$select public.requeue_ticket(t.id) from public.queue_tickets t
    where t.status = 'CALLED' and t.queue_id = pg_temp.qid('CASHIER')$$,
  'le suivant est absent'
);
select is((select patient_id from public.call_next_ticket(pg_temp.qid('CASHIER'))), pg_temp.pid('AGOSSOU'),
          'puis l''urgence est rappelée');
select lives_ok(
  $$select public.create_invoice_and_pay(st.patient_id, st.facility_id,
             jsonb_build_array(jsonb_build_object('service_id', (select id from public.service_catalog where code = 'CONS-GEN'))),
             (select id from public.payment_methods where code = 'CASH'), st.encounter_id, 5000, null, st.id)
    from public.queue_tickets t cross join lateral public.start_ticket(t.id) st
    where t.status = 'CALLED' and t.queue_id = pg_temp.qid('CASHIER')$$,
  'la caisse encaisse l''urgence et l''envoie au médecin'
);
select is((select patient_id from public.call_next_ticket(pg_temp.qid('CASHIER'))), pg_temp.pid('DOSSOU'),
          'puis appelle le patient suivant');
-- Payé depuis la fiche (sans ticket), puis « Déjà payé » dans la file.
select lives_ok(
  $$select public.create_invoice_and_pay(st.patient_id, st.facility_id,
             jsonb_build_array(jsonb_build_object('service_id', (select id from public.service_catalog where code = 'CONS-GEN'))),
             (select id from public.payment_methods where code = 'CASH'), null, 5000)
    from public.queue_tickets t cross join lateral public.start_ticket(t.id) st
    where t.status = 'CALLED' and t.queue_id = pg_temp.qid('CASHIER')$$,
  'la caisse encaisse sans terminer le passage'
);
select throws_like(
  $$select public.create_invoice_and_pay(t.patient_id, t.facility_id,
             jsonb_build_array(jsonb_build_object('service_id', (select id from public.service_catalog where code = 'CONS-GEN'))),
             (select id from public.payment_methods where code = 'CASH'), t.encounter_id, 5000, null, t.id)
    from public.queue_tickets t where t.status = 'IN_SERVICE' and t.queue_id = pg_temp.qid('CASHIER')$$,
  'Cette venue est déjà payée (FAC-%', 'pas de seconde facture depuis la file pour une venue payée'
);
select lives_ok(
  $$select public.complete_ticket(t.id)
    from public.queue_tickets t where t.status = 'IN_SERVICE' and t.queue_id = pg_temp.qid('CASHIER')$$,
  'déjà payé : le patient part chez le médecin'
);
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok(
  $$select pg_temp.consult((public.start_ticket(t.id)).id)
    from public.call_next_ticket(pg_temp.qid('CONSULTATION')) t$$,
  'le médecin reçoit l''urgence'
);
select is((select patient_id from public.call_next_ticket(pg_temp.qid('CONSULTATION'))), pg_temp.pid('DOSSOU'),
          'le médecin appelle le patient suivant');
select lives_ok(
  $$select pg_temp.consult((public.start_ticket(t.id)).id)
    from public.queue_tickets t where t.status = 'CALLED' and t.queue_id = pg_temp.qid('CONSULTATION')$$,
  'le médecin termine'
);
select is((select string_agg(status::text, ',') from public.encounters
           where patient_id in (pg_temp.pid('DOSSOU'), pg_temp.pid('AGOSSOU'))),
          'COMPLETED,COMPLETED', 'après la dernière file, la venue est terminée');
select is((select count(*)::int from public.queue_tickets
           where patient_id = pg_temp.pid('DOSSOU') and status <> 'COMPLETED'),
          0, 'plus aucun ticket actif pour ce patient');

-- Annulation par l'accueil --------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok(
  $$select public.cancel_encounter((select id from public.encounters where patient_id = pg_temp.pid('HOUNKPÈ')), ' ')$$,
  '22023', 'Indiquez le motif de l''annulation.', 'le motif d''annulation est obligatoire'
);
select lives_ok(
  $$select public.cancel_encounter((select id from public.encounters where patient_id = pg_temp.pid('HOUNKPÈ')),
                                   'Patient reparti')$$,
  'l''accueil annule une venue'
);
select is((select status::text from public.queue_tickets where patient_id = pg_temp.pid('HOUNKPÈ')),
          'CANCELLED', 'le ticket de la venue annulée est annulé');
select throws_ok(
  $$select public.cancel_encounter((select id from public.encounters where patient_id = pg_temp.pid('DOSSOU')), 'x')$$,
  '22023', 'Cette venue est déjà terminée ou annulée.', 'une venue terminée ne s''annule pas'
);

-- Cas particuliers -------------------------------------------------------------------
-- Une urgence absente reste prioritaire ; annulation d'un patient appelé ;
-- file suivante désactivée : on passe à la suivante.
reset role;
update public.queues set is_active = false where code = 'CASHIER';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok(
  $$select public.open_encounter(pg_temp.pid('KPADONOU'), '00000000-0000-4000-8000-000000000101')$$,
  'nouvelle venue normale'
);
select lives_ok(
  $$select public.open_encounter(pg_temp.pid('TOSSOU'), '00000000-0000-4000-8000-000000000101', null, 'URGENT')$$,
  'nouvelle venue urgente'
);
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select lives_ok(
  $$select public.requeue_ticket(t.id) from public.call_next_ticket(pg_temp.qid('VITALS')) t$$,
  'l''urgence est absente à l''appel'
);
select is((select string_agg(last_name, ',' order by n) from
             (select last_name::text, row_number() over () n from public.queue_board('00000000-0000-4000-8000-000000000101')
              where queue_id = pg_temp.qid('VITALS')) b),
          'KPADONOU,TOSSOU', 'le tableau montre l''ordre d''appel : l''urgence absente cède un tour');
select is((select patient_id from public.call_next_ticket(pg_temp.qid('VITALS'))), pg_temp.pid('KPADONOU'),
          'une urgence absente laisse passer le patient suivant');
select lives_ok(
  $$select public.requeue_ticket(t.id) from public.queue_tickets t
    where t.patient_id = pg_temp.pid('KPADONOU') and t.status = 'CALLED'$$,
  'le suivant est absent aussi'
);
select is((select patient_id from public.call_next_ticket(pg_temp.qid('VITALS'))), pg_temp.pid('TOSSOU'),
          'après un seul patient, l''urgence reprend la tête');
select lives_ok(
  $$select public.start_ticket(t.id), public.complete_ticket(t.id)
    from public.queue_tickets t where t.patient_id = pg_temp.pid('TOSSOU') and t.status = 'CALLED'$$,
  'constantes terminées alors que la caisse est fermée'
);
select is((select q.code::text from public.queue_tickets t join public.queues q on q.id = t.queue_id
           where t.patient_id = pg_temp.pid('TOSSOU') and t.status = 'WAITING'),
          'CONSULTATION', 'une file désactivée est sautée');
select lives_ok(
  $$select public.call_next_ticket(pg_temp.qid('VITALS'))$$, 'le patient normal est appelé'
);
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok(
  $$select public.cancel_encounter((select id from public.encounters
                                    where patient_id = pg_temp.pid('KPADONOU') and status = 'OPEN'), 'Erreur')$$,
  'on peut annuler la venue d''un patient déjà appelé'
);
select is((select status::text from public.queue_tickets where patient_id = pg_temp.pid('KPADONOU')),
          'CANCELLED', 'son ticket appelé est annulé');

-- Lecture et historique ------------------------------------------------------------
select is((select count(*)::int from public.queue_board('00000000-0000-4000-8000-000000000101')),
          1, 'le tableau ne montre que les tickets actifs (l''urgence en consultation)');
select pg_temp.login('00000000-0000-4000-8000-000000001001');
select is((select count(*)::int from public.queue_tickets), 0, 'l''administrateur ne voit pas les files');
select is((select count(*)::int from public.queue_board('00000000-0000-4000-8000-000000000101')), 0,
          'ni le tableau des files');
select is((select count(*)::int from public.audit_logs where module = 'queue'), 0,
          'l''administrateur ne voit pas l''historique des venues');
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select is((select count(*)::int from public.domain_events where event_type like 'encounter.%'), 9,
          'événements : 5 ouvertures, 2 fins, 2 annulations');

select * from finish();
rollback;
