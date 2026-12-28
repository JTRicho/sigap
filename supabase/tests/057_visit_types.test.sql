-- Types de venue : liste de l'accueil, orientation vers le praticien qui convient, réorientation et complément.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.uid(p_n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p $$;
create function pg_temp.qid(p text) returns uuid language sql security definer as $$
  select id from public.queues where code = p and facility_id = '00000000-0000-4000-8000-000000000101' $$;
create function pg_temp.vt(p text) returns uuid language sql security definer as $$ select id from public.visit_types where name = 'Consultation ' || p $$;
create function pg_temp.sid(p text) returns uuid language sql security definer as $$ select id from public.service_catalog where code = p $$;
create function pg_temp.cash() returns uuid language sql security definer as $$ select id from public.payment_methods where code = 'CASH' $$;
create function pg_temp.enc(p text) returns public.encounters language sql security definer as $$
  select e.* from public.encounters e where e.patient_id = pg_temp.pid(p) order by e.arrived_at desc, e.daily_number desc limit 1 $$;
create function pg_temp.tick(p text) returns public.queue_tickets language sql security definer as $$
  select t.* from public.queue_tickets t where t.patient_id = pg_temp.pid(p) and t.status in ('WAITING', 'CALLED', 'IN_SERVICE') $$;
create function pg_temp.at_queue(p text) returns text language sql security definer as $$
  select q.code::text from public.queues q where q.id = (pg_temp.tick(p)).queue_id $$;
-- Amène un patient jusqu'à la file du médecin : constantes sautées, acte de son type payé.
create function pg_temp.to_doctor(p text, p_code text) returns void language plpgsql as $f$
declare
  v_ticket uuid := (pg_temp.tick(p)).id;
begin
  perform pg_temp.login(3);
  perform public.call_ticket(v_ticket); perform public.start_ticket(v_ticket); perform public.complete_ticket(v_ticket);
  perform pg_temp.login(4);
  v_ticket := (pg_temp.tick(p)).id;
  perform public.call_ticket(v_ticket); perform public.start_ticket(v_ticket);
  perform public.create_invoice_and_pay(pg_temp.pid(p), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid(p_code))),
                                        pg_temp.cash(), (pg_temp.enc(p)).id, 50000, null, v_ticket);
end;
$f$;
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Le test ne dépend pas de l'heure : aucun horaire réglé (praticiens réputés présents).
update public.practitioner_agendas set is_active = false;

set local role authenticated;

-- Liste de l'accueil ---------------------------------------------------------------
select pg_temp.login(2);
select results_eq($$select name from public.visit_types_for_reception(pg_temp.fac())$$,
  array['Consultation générale', 'Consultation pédiatrique', 'Consultation gynécologique', 'Consultation prénatale',
        'Consultation de chirurgie', 'Consultation de contrôle'], 'l''accueil voit les types proposés, dans l''ordre');
select is((select jsonb_array_length(receivers) from public.visit_types_for_reception(pg_temp.fac()) where name = 'Consultation gynécologique'),
          1, 'avec les praticiens qui les reçoivent');
reset role;
insert into public.practitioner_absences (organization_id, facility_id, practitioner_id, starts_at, ends_at, reason)
values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.uid(6), now() - interval '1 hour', now() + interval '1 hour', 'Congrès');
set local role authenticated;
select is((select receivers -> 0 ->> 'status' from public.visit_types_for_reception(pg_temp.fac()) where name = 'Consultation de chirurgie'),
          'ABSENT', 'un praticien absent est signalé avant la caisse');
select pg_temp.login(1);
select throws_ok($$select * from public.visit_types_for_reception(pg_temp.fac())$$, '42501', null, 'sans accès aux files : refus');

-- Ouverture ------------------------------------------------------------------------
select pg_temp.login(2);
select throws_ok($$select public.open_encounter(pg_temp.pid('DOSSOU'), pg_temp.fac(), 'Fièvre', p_visit_type_id => gen_random_uuid())$$,
  '22023', 'Ce type de venue n''est plus proposé : rechargez la page.', 'un type inconnu est refusé');
select lives_ok($$select public.open_encounter(pg_temp.pid('AGOSSOU'), pg_temp.fac(), 'Douleurs', p_visit_type_id => pg_temp.vt('gynécologique'))$$,
  'venue gynécologique ouverte');
select is((pg_temp.enc('AGOSSOU')).reason::text, 'Douleurs', 'le motif écrit reste');
select lives_ok($$select public.open_encounter(pg_temp.pid('DOSSOU'), pg_temp.fac(), 'Fièvre', p_visit_type_id => pg_temp.vt('générale'))$$,
  'venue générale ouverte');
select lives_ok($$select public.open_encounter(pg_temp.pid('KPADONOU'), pg_temp.fac(), 'Hernie', p_visit_type_id => pg_temp.vt('de chirurgie'))$$,
  'venue de chirurgie ouverte');
select lives_ok($$select public.open_encounter(pg_temp.pid('TOSSOU'), pg_temp.fac())$$, 'une venue sans type reste possible');

-- Caisse : acte du type --------------------------------------------------------------
select pg_temp.login(4);
select lives_ok($$select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 0)$$, 'session ouverte');
select is((public.visit_billing((pg_temp.enc('AGOSSOU')).id) ->> 'service_id')::uuid, pg_temp.sid('CONS-GYN'), 'la caisse reçoit l''acte du type');
select is(public.visit_billing((pg_temp.enc('TOSSOU')).id) ->> 'service_id', null, 'sans type : pas d''acte imposé');
select pg_temp.login(5);
select throws_ok($$select public.visit_billing((pg_temp.enc('AGOSSOU')).id)$$, '42501', null, 'un médecin ne lit pas la caisse');

-- File du médecin --------------------------------------------------------------------
select pg_temp.to_doctor('AGOSSOU', 'CONS-GYN');
select pg_temp.to_doctor('DOSSOU', 'CONS-GEN');
select pg_temp.login(5);
select is((select array_agg(for_me order by last_name) from public.queue_board(pg_temp.fac()) where last_name in ('AGOSSOU', 'DOSSOU')),
          array[false, true], 'le tableau dit au généraliste qui est pour lui');
select is((select visit_type_name from public.queue_board(pg_temp.fac()) where last_name = 'AGOSSOU'), 'Consultation gynécologique', 'et le type de venue');
select is((public.call_next_ticket(pg_temp.qid('CONSULTATION'))).patient_id, pg_temp.pid('DOSSOU'),
          'le généraliste reçoit son patient, pas la patiente du gynécologue arrivée avant');
select lives_ok($$select public.requeue_ticket((pg_temp.tick('DOSSOU')).id)$$, 'patient absent');
select is((public.call_next_ticket(pg_temp.qid('CONSULTATION'))).patient_id, pg_temp.pid('DOSSOU'),
          'seul patient pour lui : le même revient');
select lives_ok($$select public.requeue_ticket((pg_temp.tick('DOSSOU')).id)$$, 'remis en attente');
select lives_ok($$select public.call_ticket((pg_temp.tick('AGOSSOU')).id)$$, 'un médecin libre peut appeler par son nom un patient d''un autre type');
select lives_ok($$select public.requeue_ticket((pg_temp.tick('AGOSSOU')).id)$$, 'puis le remettre');
select pg_temp.login(10);
select is((public.call_next_ticket(pg_temp.qid('CONSULTATION'))).patient_id, pg_temp.pid('AGOSSOU'), 'le gynécologue reçoit sa patiente');
select lives_ok($$select public.requeue_ticket((pg_temp.tick('AGOSSOU')).id)$$, 'remise en attente');

-- Personne de présent pour ce type : le patient revient à tous
select pg_temp.to_doctor('KPADONOU', 'CONS-CHIR');
select pg_temp.login(8);
select is((public.call_next_ticket(pg_temp.qid('CONSULTATION'))).patient_id, pg_temp.pid('KPADONOU'),
          'chirurgien absent : le patient n''est pas bloqué');
select lives_ok($$select public.requeue_ticket((pg_temp.tick('KPADONOU')).id)$$, 'remis en attente');
reset role;
update public.practitioner_absences set status = 'CANCELLED' where reason = 'Congrès';
-- Pas d'absence notée, mais aucune consultation aujourd'hui dans ses horaires : même règle qu'à l'accueil.
update public.practitioner_agendas set is_active = true where practitioner_id = pg_temp.uid(6);
delete from public.practitioner_hours h using public.practitioner_agendas g where g.id = h.agenda_id and g.practitioner_id = pg_temp.uid(6);
insert into public.practitioner_agendas (organization_id, facility_id, practitioner_id, service_id, slot_minutes)
select '00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.uid(6), s.id, 30 from public.services s
where s.facility_id = pg_temp.fac() and not exists (select 1 from public.practitioner_agendas g where g.practitioner_id = pg_temp.uid(6)) limit 1;
insert into public.practitioner_hours (organization_id, facility_id, agenda_id, weekday, start_time, end_time)
select g.organization_id, g.facility_id, g.id, extract(isodow from app.org_local(g.organization_id, now()) + interval '2 days'), '08:00', '12:00'
from public.practitioner_agendas g where g.practitioner_id = pg_temp.uid(6);
set local role authenticated;
select is((select receivers -> 0 ->> 'status' from public.visit_types_for_reception(pg_temp.fac()) where name = 'Consultation de chirurgie'),
          'NOT_TODAY', 'pas de consultation aujourd''hui : signalé');
select is((public.call_next_ticket(pg_temp.qid('CONSULTATION'))).patient_id, pg_temp.pid('KPADONOU'), 'et un autre médecin le reçoit');
select lives_ok($$select public.requeue_ticket((pg_temp.tick('KPADONOU')).id)$$, 'remis en attente');
reset role;
update public.practitioner_agendas set is_active = false where practitioner_id = pg_temp.uid(6);
set local role authenticated;
select is((public.call_next_ticket(pg_temp.qid('CONSULTATION'))).id, null, 'chirurgien revenu : plus rien pour la sage-femme');

-- Réorienter : droits et garde-fous ---------------------------------------------------
select pg_temp.login(4);
select throws_ok($$select public.change_visit_type((pg_temp.enc('DOSSOU')).id, pg_temp.vt('pédiatrique'), pg_temp.vt('générale'))$$, '42501',
  null, 'la caisse ne réoriente pas');
select pg_temp.login(2);
select throws_ok($$select public.change_visit_type((pg_temp.enc('DOSSOU')).id, pg_temp.vt('pédiatrique'), null)$$, '40001', null,
  'réorienté entre-temps : refus');
select throws_ok($$select public.change_visit_type((pg_temp.enc('DOSSOU')).id, pg_temp.vt('générale'), pg_temp.vt('générale'))$$, '22023', null,
  'même type : refus');
select is(public.change_visit_type((pg_temp.enc('TOSSOU')).id, pg_temp.vt('de contrôle'), null) ->> 'price', 'SAME',
  'avant la caisse : rien à payer de plus');
select is(pg_temp.at_queue('TOSSOU'), 'VITALS', 'et le patient garde sa place');

-- Réorienter après paiement, plus cher --------------------------------------------------
select pg_temp.login(5);
select lives_ok($$select public.call_ticket((pg_temp.tick('DOSSOU')).id)$$, 'le généraliste appelle');
select pg_temp.login(2);
select throws_ok($$select public.change_visit_type((pg_temp.enc('DOSSOU')).id, pg_temp.vt('de chirurgie'), pg_temp.vt('générale'))$$, '22023',
  'Ce patient est appelé par Dr Mensah Généraliste : demandez-lui de le réorienter.', 'pas dans le dos du médecin qui l''a appelé');
select pg_temp.login(5);
select is(public.change_visit_type((pg_temp.enc('DOSSOU')).id, pg_temp.vt('de chirurgie'), pg_temp.vt('générale')),
  '{"price": "TO_PAY", "sent_to_cashier": true, "visit_type_name": "Consultation de chirurgie"}'::jsonb,
  'le médecin réoriente : retour à la caisse, sans montant');
select is(pg_temp.at_queue('DOSSOU'), 'CASHIER', 'le patient est à la caisse');
select is((select count(*)::int from public.visit_type_changes), 0, 'le médecin ne lit pas l''écart de prix');
select pg_temp.login(4);
select is((public.visit_billing((pg_temp.enc('DOSSOU')).id) #>> '{complement,amount}')::int, 5000, 'complément : 10 000 − 5 000');
select is((select amount from public.visit_complements_to_bill(pg_temp.fac())), 5000, 'il figure dans les compléments à encaisser');
select is((public.quote_visit_complement((pg_temp.enc('DOSSOU')).id) ->> 'patient_amount')::int, 5000, 'le devis est la différence');
select is((public.quote_invoice(pg_temp.pid('DOSSOU'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CONS-CHIR')))) ->> 'patient_amount')::int,
          10000, 'l''acte garde son prix entier ailleurs');
select lives_ok($$select public.call_ticket((pg_temp.tick('DOSSOU')).id)$$, 'appelé à la caisse');
select lives_ok($$select public.start_ticket((pg_temp.tick('DOSSOU')).id)$$, 'présent');
select throws_ok($$select public.complete_ticket((pg_temp.tick('DOSSOU')).id)$$, '22023',
  'Ce patient a été réorienté : encaissez d''abord le complément de sa consultation.', 'pas de sortie sans le complément');
select pg_temp.login(2);
select throws_ok($$select public.change_visit_type((pg_temp.enc('DOSSOU')).id, pg_temp.vt('générale'), pg_temp.vt('de chirurgie'))$$, '22023',
  'Ce patient est en train de payer : réorientez-le après la caisse.', 'pas pendant le paiement');
select pg_temp.login(4);
select throws_ok($$select public.bill_visit_complement((pg_temp.enc('DOSSOU')).id, pg_temp.cash(), 5000, null, (pg_temp.tick('DOSSOU')).id, 9999)$$, '40001',
  null, 'un total dépassé est refusé');
select lives_ok($$select public.bill_visit_complement((pg_temp.enc('DOSSOU')).id, pg_temp.cash(), 5000, null, (pg_temp.tick('DOSSOU')).id, 5000,
  '40000000-0000-4000-8000-000000000001')$$, 'complément encaissé');
select lives_ok($$select public.bill_visit_complement((pg_temp.enc('DOSSOU')).id, pg_temp.cash(), 5000, null, null, 5000,
  '40000000-0000-4000-8000-000000000001')$$, 'double clic : même facture');
select is((select array_agg(i.total_amount order by i.issued_at, i.invoice_number) from public.invoices i where i.encounter_id = (pg_temp.enc('DOSSOU')).id),
          array[5000, 5000], 'deux factures, 10 000 en tout');
select is((select x.description::text from public.invoice_items x join public.invoices i on i.id = x.invoice_id
           where i.request_id = '40000000-0000-4000-8000-000000000001'), 'Complément : Consultation de chirurgie', 'le reçu dit que c''est un complément');
select is(pg_temp.at_queue('DOSSOU'), 'CONSULTATION', 'le patient retourne chez le médecin');
select is((select count(*)::int from public.visit_complements_to_bill(pg_temp.fac())), 0, 'plus rien à encaisser');
select throws_ok($$select public.bill_visit_complement((pg_temp.enc('DOSSOU')).id, pg_temp.cash(), 5000)$$, '22023',
  'Il n''y a plus de complément à encaisser pour cette venue.', 'jamais deux fois');

-- Moins cher
select pg_temp.login(2);
select is(public.change_visit_type((pg_temp.enc('DOSSOU')).id, pg_temp.vt('générale'), pg_temp.vt('de chirurgie')) ->> 'price', 'OVERPAID',
  'moins cher : trop payé signalé');
select is(pg_temp.at_queue('DOSSOU'), 'CONSULTATION', 'le patient garde sa place chez le médecin');
-- Complément non payé puis nouveau changement : seul le dernier compte
select is(public.change_visit_type((pg_temp.enc('KPADONOU')).id, pg_temp.vt('générale'), pg_temp.vt('de chirurgie')) ->> 'price', 'OVERPAID', 'chirurgie vers générale');
select is(public.change_visit_type((pg_temp.enc('KPADONOU')).id, pg_temp.vt('de chirurgie'), pg_temp.vt('générale')) ->> 'price', 'SAME', 'retour : déjà payé en entier');

-- Dispense du complément
select pg_temp.login(2);
select lives_ok($$select public.open_encounter(pg_temp.pid('HOUNKPÈ'), pg_temp.fac(), 'Toux', p_visit_type_id => pg_temp.vt('de contrôle'))$$, 'venue de contrôle');
select pg_temp.to_doctor('HOUNKPÈ', 'CONS-CTL');
select pg_temp.login(2);
select is(public.change_visit_type((pg_temp.enc('HOUNKPÈ')).id, pg_temp.vt('pédiatrique'), pg_temp.vt('de contrôle')) ->> 'price', 'TO_PAY', 'contrôle vers pédiatrique');
select is(public.change_visit_type((pg_temp.enc('HOUNKPÈ')).id, pg_temp.vt('générale'), pg_temp.vt('pédiatrique')) ->> 'price', 'TO_PAY', 'puis générale, avant d''avoir payé');
select pg_temp.login(4);
select is((select array_agg(amount) from public.visit_complements_to_bill(pg_temp.fac())), array[2000], 'un seul complément : 5 000 − 3 000');
select lives_ok($$select public.request_visit_complement_waiver((pg_temp.enc('HOUNKPÈ')).id, 'INDIGENT', 'Sans ressources', 2000)$$, 'dispense demandée');
select is((select count(*)::int from public.visit_complements_to_bill(pg_temp.fac())), 0, 'le complément est facturé, en attente');
select pg_temp.login(2);
select throws_ok($$select public.change_visit_type((pg_temp.enc('HOUNKPÈ')).id, pg_temp.vt('de contrôle'), pg_temp.vt('générale'))$$, '22023', null,
  'pas de réorientation pendant une facture à payer');

-- Consultation commencée
select pg_temp.login(5);
select lives_ok($$select public.call_ticket((pg_temp.tick('DOSSOU')).id)$$, 'appelé');
select lives_ok($$select public.start_ticket((pg_temp.tick('DOSSOU')).id)$$, 'présent');
select lives_ok($$select public.start_consultation((pg_temp.tick('DOSSOU')).id)$$, 'consultation ouverte');
select throws_ok($$select public.change_visit_type((pg_temp.enc('DOSSOU')).id, pg_temp.vt('pédiatrique'), pg_temp.vt('générale'))$$, '22023',
  'La consultation de cette venue est commencée : abandonnez-la d''abord, avec retour dans la file.', 'consultation commencée : refus');

-- Urgence : pour tous, et jamais renvoyée à la caisse
select pg_temp.login(2);
select lives_ok($$select public.open_encounter(pg_temp.pid('ADJOVI'), pg_temp.fac(), 'Malaise', 'URGENT', pg_temp.qid('CONSULTATION'), pg_temp.vt('générale'))$$, 'urgence');
select pg_temp.login(8);
select is((public.call_next_ticket(pg_temp.qid('CONSULTATION'))).patient_id, pg_temp.pid('ADJOVI'), 'une urgence est pour tout praticien');

-- Réglage --------------------------------------------------------------------------
select throws_ok($$select public.save_visit_type(null, 'X', 'CONSULTATION', pg_temp.sid('CONS-GEN'), 1, true, null, array[pg_temp.uid(5)])$$, '42501', null, 'réservé aux finances');
select pg_temp.login(9);
select ok(jsonb_array_length(public.visit_type_candidates() -> 'practitioners') >= 5, 'les finances voient les praticiens');
select throws_ok($$select public.save_visit_type(null, 'Dentaire', 'CONSULTATION', pg_temp.sid('PANS'), 70, true, null, array[pg_temp.uid(5)])$$, '22023', null, 'un pansement n''est pas une consultation');
select throws_ok($$select public.save_visit_type(null, 'Dentaire', 'CONSULTATION', pg_temp.sid('CONS-GEN'), 70, true, null, null)$$, '22023', null, 'il faut quelqu''un pour recevoir');
select throws_ok($$select public.save_visit_type(null, 'Dentaire', 'CONSULTATION', pg_temp.sid('CONS-GEN'), 70, true, null, array[pg_temp.uid(4)])$$, '22023', null, 'pas un caissier');
select throws_ok($$select public.save_visit_type(null, 'consultation Générale', 'CONSULTATION', pg_temp.sid('CONS-GEN'), 70, true, null, array[pg_temp.uid(5)])$$, '22023', 'Un type de venue porte déjà ce nom.', 'nom unique');
select lives_ok($$select public.save_visit_type(null, 'dentaire', 'CONSULTATION', pg_temp.sid('CONS-GEN'), 70, true, null, array[pg_temp.uid(5)])$$, 'type ajouté, reçu par une personne');
select is((select count(*)::int from public.visit_types where name = 'Dentaire'), 1, 'avec sa majuscule');
select throws_ok($$select public.save_visit_type(pg_temp.vt('générale'), 'Consultation générale', 'CONSULTATION', pg_temp.sid('CONS-GEN'), 10, false, null, array[pg_temp.uid(5)], now() - interval '1 day')$$, '40001', null, 'modifié entre-temps : refus');
select lives_ok($$select public.save_visit_type(v.id, v.name, v.kind, v.service_catalog_id, 30, true, null, array[pg_temp.uid(5)], v.updated_at) from public.visit_types v where v.id = pg_temp.vt('gynécologique')$$, 'praticiens remplacés');
select results_eq($$select practitioner_id from public.visit_type_receivers where visit_type_id = pg_temp.vt('gynécologique')$$, array[pg_temp.uid(5)], 'le rôle est retiré, la personne ajoutée');
select lives_ok($$select public.save_catalog_item(c.id, c.code, c.name, c.category, c.unit_price, c.tax_rate, false, c.updated_at, c.insured_price) from public.service_catalog c where c.code = 'CONS-PED'$$, 'prestation désactivée au catalogue');
select pg_temp.login(2);
select is((select count(*)::int from public.visit_types_for_reception(pg_temp.fac()) where name = 'Consultation pédiatrique'), 0, 'elle n''est plus proposée à l''accueil');

-- Rendez-vous : la venue prend le type du praticien ------------------------------------
reset role;
insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), 'ESSAIRDV', 'Ina', 'F', '1995-01-01');
insert into public.appointments (organization_id, facility_id, patient_id, practitioner_id, service_id, appointment_type, starts_at, ends_at, reason)
select '00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.pid('ESSAIRDV'), pg_temp.uid(8), s.id, 'ANTENATAL',
       d.day, d.day + interval '30 minutes', 'Suivi'
from public.services s, lateral (select (app.org_today('00000000-0000-4000-8000-000000000001')::timestamp at time zone 'Africa/Porto-Novo') as day) d
where s.code = 'MATER' and s.facility_id = pg_temp.fac();
set local role authenticated;
select lives_ok($$select public.check_in_appointment(a.id, a.updated_at) from public.appointments a where a.patient_id = pg_temp.pid('ESSAIRDV')$$, 'arrivée notée');
select is((pg_temp.enc('ESSAIRDV')).visit_type_id, pg_temp.vt('prénatale'), 'rendez-vous prénatal : consultation prénatale');

-- Venue ouverte d'abord avec un autre type, puis rendez-vous pointé : le rendez-vous l'emporte.
reset role;
insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), 'ESSAIRDVB', 'Léa', 'F', '1995-01-01');
insert into public.appointments (organization_id, facility_id, patient_id, practitioner_id, service_id, appointment_type, starts_at, ends_at, reason)
select '00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.pid('ESSAIRDVB'), pg_temp.uid(10), s.id, 'CONSULTATION',
       d.day, d.day + interval '30 minutes', 'Suivi'
from public.services s, lateral (select (app.org_today('00000000-0000-4000-8000-000000000001')::timestamp at time zone 'Africa/Porto-Novo') as day) d
where s.code = 'MATER' and s.facility_id = pg_temp.fac();
set local role authenticated;
select lives_ok($$select public.open_encounter(pg_temp.pid('ESSAIRDVB'), pg_temp.fac(), null, p_visit_type_id => pg_temp.vt('générale'))$$, 'venue générale');
select lives_ok($$select public.check_in_appointment(a.id, a.updated_at) from public.appointments a where a.patient_id = pg_temp.pid('ESSAIRDVB')$$, 'rendez-vous relié');
select pg_temp.login(10);
select ok(app.visit_is_for_me((pg_temp.enc('ESSAIRDVB')).id, pg_temp.fac()), 'la patiente reste pour le gynécologue attendu');
select pg_temp.login(5);
select ok(not app.visit_is_for_me((pg_temp.enc('ESSAIRDVB')).id, pg_temp.fac()), 'pas pour le généraliste');
select pg_temp.login(2);
select lives_ok($$select public.change_visit_type((pg_temp.enc('ESSAIRDVB')).id, pg_temp.vt('gynécologique'), pg_temp.vt('générale'))$$, 'réorientée après son arrivée');
select pg_temp.login(5);
select ok(app.visit_is_for_me((pg_temp.enc('ESSAIRDVB')).id, pg_temp.fac()), 'le rendez-vous ne la retient plus');

-- Factures annulées après une réorientation -----------------------------------------------
-- Écart calculé, puis la première facture est annulée et refaite au nouveau prix : plus de complément.
select pg_temp.login(2);
reset role;
insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), 'ESSAIANNUL', 'Paul', 'M', '1990-01-01');
set local role authenticated;
select lives_ok($$select public.open_encounter(pg_temp.pid('ESSAIANNUL'), pg_temp.fac(), null, p_visit_type_id => pg_temp.vt('générale'))$$, 'venue générale');
select pg_temp.to_doctor('ESSAIANNUL', 'CONS-GEN');
select pg_temp.login(2);
select is(public.change_visit_type((pg_temp.enc('ESSAIANNUL')).id, pg_temp.vt('de chirurgie'), pg_temp.vt('générale')) ->> 'price', 'TO_PAY', 'complément dû');
select pg_temp.login(4);
select throws_ok($$select * from public.visit_overpayments(pg_temp.fac())$$, '42501', null, 'la caisse ne lit pas les trop payés');
select pg_temp.login(9);
select lives_ok($$select public.cancel_invoice((select i.id from public.invoices i where i.encounter_id = (pg_temp.enc('ESSAIANNUL')).id), 'Erreur')$$, 'facture annulée');
select pg_temp.login(4);
select lives_ok($$select public.call_ticket((pg_temp.tick('ESSAIANNUL')).id)$$, 'appelé à la caisse');
select lives_ok($$select public.start_ticket((pg_temp.tick('ESSAIANNUL')).id)$$, 'présent');
select lives_ok($$select public.create_invoice_and_pay(pg_temp.pid('ESSAIANNUL'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CONS-CHIR'))),
  pg_temp.cash(), (pg_temp.enc('ESSAIANNUL')).id, 10000, null, (pg_temp.tick('ESSAIANNUL')).id)$$, 'refacturé au prix entier, sans faux complément');
select is(pg_temp.at_queue('ESSAIANNUL'), 'CONSULTATION', 'et le patient passe');

-- Complément payé, retour au premier type, complément annulé : rien n'est redemandé.
select pg_temp.login(2);
reset role;
insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), 'ESSAIRETOUR', 'Jean', 'M', '1990-01-01');
set local role authenticated;
select lives_ok($$select public.open_encounter(pg_temp.pid('ESSAIRETOUR'), pg_temp.fac(), null, p_visit_type_id => pg_temp.vt('générale'))$$, 'venue générale');
select pg_temp.to_doctor('ESSAIRETOUR', 'CONS-GEN');
select pg_temp.login(2);
select is(public.change_visit_type((pg_temp.enc('ESSAIRETOUR')).id, pg_temp.vt('de chirurgie'), pg_temp.vt('générale')) ->> 'price', 'TO_PAY', 'complément dû');
select pg_temp.login(4);
select lives_ok($$select public.bill_visit_complement((pg_temp.enc('ESSAIRETOUR')).id, pg_temp.cash(), 5000, p_request_id => '40000000-0000-4000-8000-000000000002')$$, 'complément payé depuis la liste');
select pg_temp.login(2);
select is(public.change_visit_type((pg_temp.enc('ESSAIRETOUR')).id, pg_temp.vt('générale'), pg_temp.vt('de chirurgie')) ->> 'price', 'OVERPAID', 'retour : trop payé');
select pg_temp.login(9);
select is((select amount from public.visit_overpayments(pg_temp.fac()) where patient_name like 'ESSAIRETOUR%'), 5000, 'le directeur financier le voit');
select lives_ok($$select public.cancel_invoice((select i.id from public.invoices i where i.request_id = '40000000-0000-4000-8000-000000000002'), 'Trop payé')$$, 'complément annulé');
select is((select count(*)::int from public.visit_overpayments(pg_temp.fac()) where patient_name like 'ESSAIRETOUR%'), 0, 'il disparaît de la liste');
select pg_temp.login(4);
select is((select count(*)::int from public.visit_complements_to_bill(pg_temp.fac()) where patient_name like 'ESSAIRETOUR%'), 0, 'et rien n''est redemandé');
select pg_temp.login(5);
select throws_ok($$select public.quote_visit_complement((pg_temp.enc('ESSAIRETOUR')).id)$$, '42501', null, 'un médecin n''apprend pas qu''un complément est dû');

-- Accès direct ---------------------------------------------------------------------
select throws_ok($$insert into public.visit_types (organization_id, name, service_catalog_id) values ('00000000-0000-4000-8000-000000000001', 'X', pg_temp.sid('CONS-GEN'))$$,
  '42501', null, 'pas d''écriture directe');

select * from finish();
rollback;
