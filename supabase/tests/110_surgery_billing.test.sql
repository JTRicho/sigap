-- Bloc opératoire : facturation au forfait (liste à facturer, encaissement, dispense,
-- une seule facture par intervention, annulation par le directeur financier, droits).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(66);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.proc(p_code text) returns uuid language sql security definer as $$
  select id from public.surgical_procedures where code = p_code
$$;
create function pg_temp.room(p_code text) returns uuid language sql security definer as $$
  select id from public.operating_rooms where code = p_code
$$;
create function pg_temp.svc(p_code text) returns uuid language sql security definer as $$
  select id from public.service_catalog where code = p_code
$$;
create function pg_temp.mid(p_code text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p_code
$$;
create function pg_temp.register() returns uuid language sql security definer as $$
  select id from public.cash_registers where code = 'CAISSE-1'
$$;
create function pg_temp.surg(p_last_name text) returns public.surgeries language sql security definer as $$
  select s.* from public.surgeries s join public.patients p on p.id = s.patient_id
  where p.last_name = p_last_name order by s.created_at desc, s.surgery_number desc limit 1
$$;
create function pg_temp.sid(p_last_name text) returns uuid language sql security definer as $$
  select (pg_temp.surg(p_last_name)).id
$$;
-- Facture non annulée de l'intervention (lue sans RLS).
create function pg_temp.inv(p_last_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.surgery_id = pg_temp.sid(p_last_name) and i.status <> 'CANCELLED'
$$;
create function pg_temp.schedule(p_last_name text, p_room text, p_start timestamptz)
returns public.surgeries language sql as $$
  select public.schedule_surgery(pg_temp.sid(p_last_name), (pg_temp.surg(p_last_name)).updated_at, pg_temp.room(p_room),
                                 p_start, 60, '00000000-0000-4000-8000-000000001006',
                                 '00000000-0000-4000-8000-000000001007', '[]'::jsonb)
$$;
create function pg_temp.to_bill() returns text[] language sql as $$
  select coalesce(array_agg(t.surgery_number::text order by t.surgery_number), '{}')
  from public.surgeries_to_bill('00000000-0000-4000-8000-000000000101') t
$$;
create function pg_temp.qid(p_code text) returns uuid language sql security definer as $$
  select id from public.queues where code = p_code and facility_id = '00000000-0000-4000-8000-000000000101'
$$;
create function pg_temp.eid(p_last_name text) returns uuid language sql security definer as $$
  select e.id from public.encounters e join public.patients p on p.id = e.patient_id
  where p.last_name = p_last_name order by e.created_at desc limit 1
$$;
create function pg_temp.tid(p_last_name text) returns uuid language sql security definer as $$
  select t.id from public.queue_tickets t join public.patients p on p.id = t.patient_id
  where p.last_name = p_last_name and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')
$$;
create function pg_temp.catalog_version(p_code text) returns timestamptz language sql security definer as $$
  select updated_at from public.service_catalog where code = p_code
$$;
create function pg_temp.event_encounter(p_type text, p_entity uuid) returns text language sql security definer as $$
  select payload ->> 'encounter_id' from public.domain_events where event_type = p_type and entity_id = p_entity
$$;
grant execute on function pg_temp.event_encounter(text, uuid) to authenticated;
grant execute on function pg_temp.qid(text), pg_temp.eid(text), pg_temp.tid(text), pg_temp.catalog_version(text)
  to authenticated;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.proc(text), pg_temp.room(text),
  pg_temp.svc(text), pg_temp.mid(text), pg_temp.register(), pg_temp.surg(text), pg_temp.sid(text),
  pg_temp.inv(text), pg_temp.schedule(text, text, timestamptz), pg_temp.to_bill() to authenticated;

select ok((select bool_and(is_active) from public.service_catalog where category = 'SURGERY'),
          'les forfaits du bloc sont actifs au catalogue');

set local role authenticated;

-- Préparation : trois demandes, deux programmées, une annulée --------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select public.request_surgery(pg_temp.pid(n), '00000000-0000-4000-8000-000000000101',
                                                pg_temp.proc(c), 'ELECTIVE', 'Indication de test')
                  from (values ('DOSSOU', 'APPEND'), ('HOUNKPÈ', 'HERNIE'), ('AGOSSOU', 'PARAGE'), ('TOSSOU', 'HYDRO')) v (n, c)$$,
                'quatre interventions demandées');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-1', date_trunc('day', now()) + interval '3 days 8 hours'),
                         pg_temp.schedule('HOUNKPÈ', 'BLOC-2', date_trunc('day', now()) + interval '3 days 10 hours'),
                         pg_temp.schedule('TOSSOU', 'BLOC-3', date_trunc('day', now()) + interval '3 days 12 hours')$$,
                'trois interventions programmées');
select lives_ok($$select public.cancel_surgery(pg_temp.sid('TOSSOU'), 'Patient transféré')$$, 'une intervention annulée');

-- Le jour de la facturation, DOSSOU et HOUNKPÈ sont venus à la caisse pour une consultation.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.open_encounter(pg_temp.pid(n), '00000000-0000-4000-8000-000000000101', null, 'NORMAL',
                                               pg_temp.qid('CASHIER'))
                  from unnest(array['DOSSOU', 'HOUNKPÈ']) n$$, 'deux venues envoyées à la caisse');
select pg_temp.login('00000000-0000-4000-8000-000000001006');

-- Droits de lecture ---------------------------------------------------------------
select throws_ok($$select pg_temp.to_bill()$$, '42501', 'Vous n''avez pas le droit de facturer dans cet établissement.',
                 'le chirurgien ne voit pas la liste de la caisse');
select is((public.surgery_billing(pg_temp.sid('DOSSOU')) ->> 'status'), 'NOT_BILLED',
          'le chirurgien voit que le forfait n''est pas facturé');

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.surgery_billing(pg_temp.sid('DOSSOU'))$$, 'P0002', 'Cette intervention est introuvable.',
                 'le caissier ne lit pas le bloc');
select is(pg_temp.to_bill(),
          array[(pg_temp.surg('DOSSOU')).surgery_number::text, (pg_temp.surg('HOUNKPÈ')).surgery_number::text],
          'à facturer : les interventions programmées seulement (ni demandée, ni annulée)');
select is((select t.unit_price from public.surgeries_to_bill('00000000-0000-4000-8000-000000000101') t
           where t.surgery_id = pg_temp.sid('DOSSOU')), 200000, 'le forfait est au prix du catalogue');

-- Encaissement ----------------------------------------------------------------------
select throws_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 200000)$$,
                 '22023', 'Ouvrez d''abord votre session de caisse.', 'pas d''encaissement sans session');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$, 'session ouverte');

select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.svc('CHIR-APPEND'))), pg_temp.mid('CASH'), null, 200000)$$,
  '22023', 'Un forfait du bloc se facture depuis l''intervention (liste « Forfaits du bloc à facturer » de la caisse).',
  'un forfait du bloc ne se facture pas à la main');
select throws_ok($$select public.bill_surgery(pg_temp.sid('AGOSSOU'), pg_temp.mid('CASH'), 50000)$$,
                 '22023', 'Cette intervention n''est pas encore programmée : rien à facturer pour l''instant.',
                 'intervention seulement demandée : rien à facturer');
select throws_ok($$select public.bill_surgery(pg_temp.sid('TOSSOU'), pg_temp.mid('CASH'), 200000)$$,
                 '22023', 'Cette intervention est annulée : rien à facturer.', 'intervention annulée : rien à facturer');
select throws_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 150000)$$,
                 '22023', 'Le montant remis doit couvrir le total (200000 FCFA).', 'montant remis insuffisant');
select throws_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 200000, null, 180000)$$,
                 '40001', 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (200000 FCFA).',
                 'prix changé depuis l''affichage');
select is((select count(*)::int from public.invoices), 0, 'aucune facture laissée par les refus');

select lives_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 250000, null, 200000,
                                             'a0000000-0000-4000-8000-000000000001')$$,
                'le caissier encaisse le forfait');
select is((pg_temp.inv('DOSSOU')).status::text, 'PAID', 'facture du forfait payée');
select is((pg_temp.inv('DOSSOU')).total_amount, 200000, 'montant du forfait');
select is((select description::text from public.invoice_items where invoice_id = (pg_temp.inv('DOSSOU')).id),
          'Forfait appendicectomie', 'une seule ligne : le forfait');
select is((public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 250000, null, 200000,
                               'a0000000-0000-4000-8000-000000000001') ->> 'invoice_id')::uuid,
          (pg_temp.inv('DOSSOU')).id, 'double clic : même facture rendue');
select is((select count(*)::int from public.invoices where surgery_id = pg_temp.sid('DOSSOU')), 1,
          'une seule facture pour l''intervention');
select is((pg_temp.inv('DOSSOU')).encounter_id, null::uuid, 'le forfait n''est rattaché à aucune venue');
select lives_ok($$select public.call_ticket(pg_temp.tid('DOSSOU')), public.start_ticket(pg_temp.tid('DOSSOU'))$$,
                'DOSSOU appelé à la caisse pour sa consultation');
select throws_ok($$select public.complete_ticket(pg_temp.tid('DOSSOU'))$$, '22023',
                 'Ce patient n''a pas encore payé : utilisez « Facturer ».',
                 'le forfait payé ne dispense pas de payer la consultation du jour');
select throws_like($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 200000)$$,
                   'Cette intervention est déjà facturée (%).', 'pas de deuxième facture');
select throws_ok($$select public.bill_surgery(pg_temp.sid('HOUNKPÈ'), pg_temp.mid('CASH'), 200000, null, null,
                                              'a0000000-0000-4000-8000-000000000001')$$,
                 '22023', 'Cette demande a déjà servi pour une autre facture.',
                 'l''identifiant d''une autre facture est refusé');
select is(pg_temp.to_bill(), array[(pg_temp.surg('HOUNKPÈ')).surgery_number::text],
          'l''intervention facturée sort de la liste');
select throws_ok($$update public.invoices set surgery_id = null$$, '42501', null,
                 'personne ne modifie le lien facture-intervention');

-- Dispense ---------------------------------------------------------------------------
select throws_ok($$select public.request_surgery_waiver(pg_temp.sid('HOUNKPÈ'), 'INDIGENT', '  ')$$,
                 '22023', 'Expliquez la situation du patient (500 caractères au plus).', 'explication obligatoire');
select lives_ok($$select public.request_surgery_waiver(pg_temp.sid('HOUNKPÈ'), 'INDIGENT', 'Famille sans ressources', 150000)$$,
                'le caissier demande une dispense pour le forfait');
select is((pg_temp.inv('HOUNKPÈ')).status::text, 'ISSUED', 'forfait facturé, à payer');
select lives_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.svc('CONS-GEN'))), pg_temp.mid('CASH'),
      pg_temp.eid('HOUNKPÈ'), 5000)$$,
  'un forfait à payer ne bloque pas la facture de la consultation du jour');
select is(pg_temp.event_encounter('invoice.waiver_requested', (pg_temp.inv('HOUNKPÈ')).id), null,
          'l''événement du forfait ne cite aucune venue');
select is(pg_temp.to_bill(), '{}'::text[], 'plus rien à facturer');

select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is(public.surgery_billing(pg_temp.sid('DOSSOU')),
          jsonb_build_object('status', 'PAID', 'invoice_number', (pg_temp.inv('DOSSOU')).invoice_number),
          'le chirurgien voit que le forfait est payé');
select is(public.surgery_billing(pg_temp.sid('HOUNKPÈ')) ->> 'status', 'DUE', 'forfait en attente de dispense : à payer');

select pg_temp.login('00000000-0000-4000-8000-000000001013');
select lives_ok($$select public.decide_invoice_waiver(w.id, true, 150000, 'Accordé')
                  from public.invoice_waivers w where w.invoice_id = (pg_temp.inv('HOUNKPÈ')).id$$,
                'le médecin-chef accorde la dispense totale');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is(public.surgery_billing(pg_temp.sid('HOUNKPÈ')) ->> 'status', 'PAID', 'dispense totale : forfait réglé');

-- Annulation par le directeur financier --------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.cancel_invoice((pg_temp.inv('DOSSOU')).id, 'Erreur de patient')$$,
                'le directeur financier annule la facture du forfait');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is(public.surgery_billing(pg_temp.sid('DOSSOU')) ->> 'status', 'NOT_BILLED',
          'facture annulée : forfait de nouveau à facturer');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.to_bill(), array[(pg_temp.surg('DOSSOU')).surgery_number::text],
          'l''intervention revient dans la liste de la caisse');
select throws_like($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 200000, null, null,
                                                'a0000000-0000-4000-8000-000000000001')$$,
                   'La facture % de ce forfait a été annulée entre-temps%',
                   'rejouer la demande d''une facture annulée ne la fait pas passer pour payée');
select lives_ok($$select public.bill_surgery(pg_temp.sid('DOSSOU'), pg_temp.mid('CASH'), 200000)$$,
                'elle se facture à nouveau');
select is((select count(*)::int from public.invoices where surgery_id = pg_temp.sid('DOSSOU')), 2,
          'deux factures : une annulée, une payée');


-- Dispense en attente sur la venue du jour : le forfait se facture quand même ; la venue
-- s'annule malgré un forfait à payer.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.open_encounter(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101', null, 'NORMAL',
                                               pg_temp.qid('CASHIER'))$$, 'venue AGOSSOU');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.request_invoice_waiver(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101',
                    jsonb_build_array(jsonb_build_object('service_id', pg_temp.svc('CONS-GEN'))), 'INDIGENT', 'Sans ressources',
                    pg_temp.eid('AGOSSOU'))$$, 'dispense en attente sur la consultation d''AGOSSOU');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select pg_temp.schedule('AGOSSOU', 'BLOC-5', date_trunc('day', now()) + interval '5 days 8 hours')$$,
                'AGOSSOU programmée');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.request_surgery_waiver(pg_temp.sid('AGOSSOU'), 'INDIGENT', 'Sans ressources')$$,
                'le forfait se facture malgré la dispense en attente sur la venue');
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.cancel_encounter(pg_temp.eid('AGOSSOU'), 'Venue ouverte par erreur')$$,
                'la venue s''annule : le forfait à payer n''y est pas rattaché');

-- Forfait mal rangé au catalogue, forfait désactivé ----------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.save_catalog_item(c.id, c.code, c.name, 'PROCEDURE', c.unit_price, 0, true, c.updated_at)
                  from public.service_catalog c where c.code = 'CHIR-PARAGE'$$,
                'le directeur financier range un forfait dans une autre catégorie');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.svc('CHIR-PARAGE'))), pg_temp.mid('CASH'), null, 40000)$$,
  '22023', 'Un forfait du bloc se facture depuis l''intervention (liste « Forfaits du bloc à facturer » de la caisse).',
  'un forfait relié à une intervention reste interdit à la main, quelle que soit sa catégorie');

select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select public.request_surgery(pg_temp.pid('KPADONOU'), '00000000-0000-4000-8000-000000000101',
                                                pg_temp.proc('CURET'), 'ELECTIVE', 'Indication de test')$$, 'demande KPADONOU');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select pg_temp.schedule('KPADONOU', 'BLOC-4', date_trunc('day', now()) + interval '4 days 8 hours')$$,
                'KPADONOU programmée');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.save_catalog_item(c.id, c.code, c.name, c.category, c.unit_price, 0, false, c.updated_at)
                  from public.service_catalog c where c.code = 'CHIR-CURET'$$, 'forfait du curetage désactivé');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.bill_surgery(pg_temp.sid('KPADONOU'), pg_temp.mid('CASH'), 60000)$$, '22023',
                 'Le forfait de cette intervention n''est plus proposé : prévenez le directeur financier.',
                 'forfait désactivé : message clair');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.save_catalog_item(c.id, c.code, c.name, c.category, c.unit_price, 0, true, c.updated_at)
                  from public.service_catalog c where c.code = 'CHIR-CURET'$$, 'forfait réactivé');

-- Intervention annulée après facturation --------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.request_surgery_waiver(pg_temp.sid('KPADONOU'), 'EMERGENCY', 'Famille absente')$$,
                'dispense demandée pour le forfait de KPADONOU');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select public.cancel_surgery(pg_temp.sid('KPADONOU'), 'Patiente transférée')$$,
                'l''intervention est annulée ensuite');
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select throws_ok($$select public.decide_invoice_waiver(w.id, true, 60000, 'Accordé')
                   from public.invoice_waivers w where w.invoice_id = (pg_temp.inv('KPADONOU')).id$$, '22023',
                 'Cette intervention a été annulée : son forfait ne s''encaisse plus. Le directeur financier annule la facture.',
                 'plus de dispense pour le forfait d''une intervention annulée');
select lives_ok($$select public.decide_invoice_waiver(w.id, false, null, 'Intervention annulée')
                  from public.invoice_waivers w where w.invoice_id = (pg_temp.inv('KPADONOU')).id$$,
                'refuser la dispense reste possible');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.pay_invoice_balance((pg_temp.inv('KPADONOU')).id, pg_temp.mid('CASH'), 60000)$$, '22023',
                 'Cette intervention a été annulée : son forfait ne s''encaisse plus. Le directeur financier annule la facture.',
                 'le forfait d''une intervention annulée ne s''encaisse plus');
select throws_ok($$select public.request_waiver_for_invoice((pg_temp.inv('KPADONOU')).id, 'INDIGENT', 'Sans ressources')$$,
                 '22023',
                 'Cette intervention a été annulée : son forfait ne s''encaisse plus. Le directeur financier annule la facture.',
                 'ni nouvelle demande de dispense');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.cancel_invoice((pg_temp.inv('KPADONOU')).id, 'Intervention annulée')$$,
                'le directeur financier annule la facture du forfait');

select * from finish();
rollback;
