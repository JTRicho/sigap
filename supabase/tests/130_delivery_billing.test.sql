-- Maternité : facturation du forfait d'accouchement (liste à facturer, encaissement, dispense,
-- une seule facture par accouchement, césarienne et naissance hors établissement exclues,
-- annulation par le directeur financier, droits) ; liste du personnel par permission.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(66);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name and first_name not like 'Bébé%'
$$;
create function pg_temp.room(p_code text) returns uuid language sql security definer as $$
  select id from public.delivery_rooms where code = p_code
$$;
create function pg_temp.deliv(p_last_name text) returns public.deliveries language sql security definer as $$
  select d.* from public.deliveries d where d.patient_id = pg_temp.pid(p_last_name)
  order by d.created_at desc, d.delivery_number desc limit 1
$$;
create function pg_temp.did(p_last_name text) returns uuid language sql security definer as $$
  select (pg_temp.deliv(p_last_name)).id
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
-- Facture non annulée de l'accouchement (lue sans RLS).
create function pg_temp.inv(p_last_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.delivery_id = pg_temp.did(p_last_name) and i.status <> 'CANCELLED'
$$;
create function pg_temp.to_bill() returns text[] language sql as $$
  select coalesce(array_agg(t.delivery_number::text order by t.delivery_number), '{}')
  from public.deliveries_to_bill('00000000-0000-4000-8000-000000000101') t
$$;
create function pg_temp.live(p_born_at timestamptz default now()) returns jsonb language sql as $$
  select jsonb_build_object('born_at', p_born_at, 'sex', 'F', 'outcome', 'LIVE_BIRTH', 'birth_weight_g', 3200,
                            'apgar_1', 8, 'apgar_5', 10)
$$;
create function pg_temp.qid(p_code text) returns uuid language sql security definer as $$
  select id from public.queues where code = p_code and facility_id = '00000000-0000-4000-8000-000000000101'
$$;
create function pg_temp.event_encounter(p_type text, p_entity uuid) returns text language sql security definer as $$
  select payload ->> 'encounter_id' from public.domain_events where event_type = p_type and entity_id = p_entity
$$;
create function pg_temp.cesar() returns public.surgeries language sql security definer as $$
  select s.* from public.surgeries s where s.patient_id = pg_temp.pid('ZINSOU') order by s.created_at desc limit 1
$$;
create function pg_temp.staff(p_permission text default null) returns text[] language sql as $$
  select array_agg(s.user_id::text order by s.user_id)
  from public.maternity_staff('00000000-0000-4000-8000-000000000101',
                              coalesce(p_permission, 'maternity.follow_pregnancy')) s
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.room(text), pg_temp.deliv(text),
  pg_temp.did(text), pg_temp.svc(text), pg_temp.mid(text), pg_temp.register(), pg_temp.inv(text), pg_temp.to_bill(),
  pg_temp.live(timestamptz), pg_temp.qid(text), pg_temp.event_encounter(text, uuid), pg_temp.cesar(),
  pg_temp.staff(text) to authenticated;

select is((select array_agg(f.delivery_mode || f.baby_count || '=' || c.code order by f.delivery_mode, f.baby_count)::text[]
           from public.delivery_forfaits f join public.service_catalog c on c.id = f.service_catalog_id),
          array['ASSISTED1=ACC-VBA', 'ASSISTED2=ACC-VBA-2', 'ASSISTED3=ACC-VBA-3', 'CESAREAN2=ACC-CES-2', 'CESAREAN3=ACC-CES-3',
                'VAGINAL1=ACC-VB', 'VAGINAL2=ACC-VB-2', 'VAGINAL3=ACC-VB-3'],
          'un prix par mode et nombre d''enfants ; césarienne : complément à partir de 2 enfants');

insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ZINSOU', 'Mariam', 'F',
        '1995-03-03');

set local role authenticated;

-- Préparation : quatre admissions --------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                   pg_temp.room('SN-1')),
                         public.admit_for_delivery(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                   pg_temp.room('SN-2')),
                         public.admit_for_delivery(pg_temp.pid('ADJOVI'), '00000000-0000-4000-8000-000000000101',
                                                   pg_temp.room('SN-3'), now() - interval '1 hour'),
                         public.admit_for_delivery(pg_temp.pid('ZINSOU'), '00000000-0000-4000-8000-000000000101',
                                                   pg_temp.room('SN-4'))$$,
                'quatre patientes admises en salle de naissance');

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.to_bill(), '{}'::text[], 'rien à facturer tant qu''aucune naissance n''est enregistrée');
select throws_ok($$select public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 35000)$$, '22023',
                 'La naissance n''est pas encore enregistrée : rien à facturer pour l''instant.',
                 'patiente en travail : rien à facturer');

-- Naissances : voie basse, voie basse assistée, à domicile, césarienne
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.record_delivery(pg_temp.did('HOUNKPÈ'), (pg_temp.deliv('HOUNKPÈ')).updated_at, 'VAGINAL',
                                                jsonb_build_array(pg_temp.live()), 39, p_perineum => 'INTACT')$$,
                'HOUNKPÈ : voie basse');
select lives_ok($$select public.record_delivery(pg_temp.did('AGOSSOU'), (pg_temp.deliv('AGOSSOU')).updated_at, 'ASSISTED',
                                                jsonb_build_array(pg_temp.live()), 40, p_perineum => 'EPISIOTOMY')$$,
                'AGOSSOU : voie basse assistée');
select lives_ok($$select public.record_delivery(pg_temp.did('ADJOVI'), (pg_temp.deliv('ADJOVI')).updated_at, 'VAGINAL',
                                                jsonb_build_array(pg_temp.live(now() - interval '2 hours')), 39, 'HOME',
                                                p_perineum => 'INTACT')$$,
                'ADJOVI : née à domicile avant l''admission');
select lives_ok($$select public.request_surgery(pg_temp.pid('ZINSOU'), '00000000-0000-4000-8000-000000000101',
                    (select id from public.surgical_procedures where code = 'CESAR'), 'EMERGENCY', 'Dystocie')$$,
                'ZINSOU : césarienne demandée');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select public.schedule_surgery((pg_temp.cesar()).id, (pg_temp.cesar()).updated_at,
                    (select id from public.operating_rooms where code = 'BLOC-1'), now(), 60,
                    '00000000-0000-4000-8000-000000001006', '00000000-0000-4000-8000-000000001007'),
                         public.start_surgery((pg_temp.cesar()).id)$$, 'césarienne programmée et commencée');
select pg_temp.login('00000000-0000-4000-8000-000000001010');
select lives_ok($$select public.record_delivery(pg_temp.did('ZINSOU'), (pg_temp.deliv('ZINSOU')).updated_at, 'CESAREAN',
                                                jsonb_build_array(pg_temp.live()), 39, 'FACILITY', (pg_temp.cesar()).id)$$,
                'ZINSOU : naissance par césarienne');

-- Droits de lecture ---------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select throws_ok($$select pg_temp.to_bill()$$, '42501', 'Vous n''avez pas le droit de facturer dans cet établissement.',
                 'la sage-femme ne voit pas la liste de la caisse');
select is(public.delivery_billing(pg_temp.did('HOUNKPÈ')) ->> 'status', 'NOT_BILLED',
          'la sage-femme voit que le forfait n''est pas facturé');
select is(public.delivery_billing(pg_temp.did('ADJOVI')) ->> 'status', 'NOT_BILLABLE',
          'naissance à domicile : pas de forfait');
select is(public.delivery_billing(pg_temp.did('ZINSOU')) ->> 'status', 'NOT_BILLABLE',
          'césarienne : pas de forfait d''accouchement (forfait du bloc)');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is(public.delivery_billing(pg_temp.did('AGOSSOU')) ->> 'status', 'NOT_BILLED', 'le médecin le voit aussi');

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.delivery_billing(pg_temp.did('HOUNKPÈ'))$$, 'P0002', 'Cet accouchement est introuvable.',
                 'le caissier ne lit pas la maternité');
select is(pg_temp.to_bill(),
          array[(pg_temp.deliv('HOUNKPÈ')).delivery_number::text, (pg_temp.deliv('AGOSSOU')).delivery_number::text],
          'à facturer : les voies basses nées ici (ni domicile, ni césarienne)');
select is((select array_agg(t.unit_price order by t.delivery_number)
           from public.deliveries_to_bill('00000000-0000-4000-8000-000000000101') t), array[35000, 50000],
          'chaque forfait au prix du catalogue selon le mode');

-- Encaissement ----------------------------------------------------------------------
select throws_ok($$select public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 35000)$$,
                 '22023', 'Ouvrez d''abord votre session de caisse.', 'pas d''encaissement sans session');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$, 'session ouverte');
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.svc('ACC-VB'))), pg_temp.mid('CASH'), null, 35000)$$,
  '22023', 'Un forfait d''accouchement se facture depuis l''accouchement (liste « Forfaits d''accouchement à facturer » de la caisse).',
  'un forfait d''accouchement ne se facture pas à la main');
select throws_ok($$select public.bill_delivery(pg_temp.did('ADJOVI'), pg_temp.mid('CASH'), 35000)$$, '22023',
                 'L''enfant n''est pas né dans l''établissement : pas de forfait d''accouchement.',
                 'naissance à domicile : refus');
select throws_ok($$select public.bill_delivery(pg_temp.did('ZINSOU'), pg_temp.mid('CASH'), 35000)$$, '22023',
                 'Une césarienne se facture par le forfait du bloc opératoire.', 'césarienne : refus');
select throws_ok($$select public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 30000)$$,
                 '22023', 'Le montant remis doit couvrir le total (35000 FCFA).', 'montant remis insuffisant');
select throws_ok($$select public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 35000, null, 30000)$$,
                 '40001', 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (35000 FCFA).',
                 'prix changé depuis l''affichage');
select is((select count(*)::int from public.invoices), 0, 'aucune facture laissée par les refus');

-- HOUNKPÈ a aussi une venue ouverte à la caisse : le forfait ne s'y rattache pas.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.open_encounter(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101', null,
                                               'NORMAL', pg_temp.qid('CASHIER'))$$, 'venue HOUNKPÈ envoyée à la caisse');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 40000, null, 35000,
                                              'b0000000-0000-4000-8000-000000000001')$$,
                'le caissier encaisse le forfait');
select is((pg_temp.inv('HOUNKPÈ')).status::text, 'PAID', 'facture du forfait payée');
select is((pg_temp.inv('HOUNKPÈ')).total_amount, 35000, 'montant du forfait');
select is((select description::text from public.invoice_items where invoice_id = (pg_temp.inv('HOUNKPÈ')).id),
          'Forfait accouchement voie basse, 1 enfant', 'une seule ligne : le forfait');
select is((pg_temp.inv('HOUNKPÈ')).encounter_id, null::uuid, 'le forfait n''est rattaché à aucune venue');
select is((pg_temp.inv('HOUNKPÈ')).surgery_id, null::uuid, 'ni à une intervention');
select is((public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 40000, null, 35000,
                                'b0000000-0000-4000-8000-000000000001') ->> 'invoice_id')::uuid,
          (pg_temp.inv('HOUNKPÈ')).id, 'double clic : même facture rendue');
select throws_like($$select public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 35000)$$,
                   'Cet accouchement est déjà facturé (%).', 'pas de deuxième facture');
select throws_ok($$select public.bill_delivery(pg_temp.did('AGOSSOU'), pg_temp.mid('CASH'), 50000, null, null,
                                               'b0000000-0000-4000-8000-000000000001')$$,
                 '22023', 'Cette demande a déjà servi pour une autre facture.',
                 'l''identifiant d''une autre facture est refusé');
select is(pg_temp.to_bill(), array[(pg_temp.deliv('AGOSSOU')).delivery_number::text],
          'l''accouchement facturé sort de la liste');
select throws_ok($$update public.invoices set delivery_id = null$$, '42501', null,
                 'personne ne modifie le lien facture-accouchement');

-- Dispense ---------------------------------------------------------------------------
select lives_ok($$select public.request_delivery_waiver(pg_temp.did('AGOSSOU'), 'INDIGENT', 'Famille sans ressources', 50000)$$,
                'le caissier demande une dispense pour le forfait');
select is((pg_temp.inv('AGOSSOU')).status::text, 'ISSUED', 'forfait facturé, à payer');
select is(pg_temp.event_encounter('invoice.waiver_requested', (pg_temp.inv('AGOSSOU')).id), null,
          'l''événement du forfait ne cite aucune venue');
select is(pg_temp.to_bill(), '{}'::text[], 'plus rien à facturer');

select pg_temp.login('00000000-0000-4000-8000-000000001008');
select is(public.delivery_billing(pg_temp.did('HOUNKPÈ')),
          jsonb_build_object('status', 'PAID', 'invoice_number', (pg_temp.inv('HOUNKPÈ')).invoice_number,
                             'waived_in_full', false),
          'la sage-femme voit que le forfait est payé');
select is(public.delivery_billing(pg_temp.did('AGOSSOU')) ->> 'status', 'WAIVER_PENDING',
          'la sage-femme voit qu''une dispense attend la décision');

select pg_temp.login('00000000-0000-4000-8000-000000001012');
select lives_ok($$select public.decide_invoice_waiver(w.id, true, 50000, 'Accordé')
                  from public.invoice_waivers w where w.invoice_id = (pg_temp.inv('AGOSSOU')).id$$,
                'le directeur accorde la dispense totale');
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select is(public.delivery_billing(pg_temp.did('AGOSSOU')) - 'invoice_number',
          jsonb_build_object('status', 'WAIVED', 'waived_in_full', true),
          'dispense totale : « dispensé », pas « payé »');

-- Annulation par le directeur financier, forfait désactivé ---------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.cancel_invoice((pg_temp.inv('HOUNKPÈ')).id, 'Erreur de patiente')$$,
                'le directeur financier annule la facture du forfait');
select lives_ok($$select public.save_catalog_item(c.id, c.code, c.name, c.category, c.unit_price, 0, false, c.updated_at)
                  from public.service_catalog c where c.code = 'ACC-VB'$$, 'forfait voie basse désactivé');
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select is(public.delivery_billing(pg_temp.did('HOUNKPÈ')) ->> 'status', 'NOT_BILLED',
          'facture annulée : forfait de nouveau à facturer');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.to_bill(), array[(pg_temp.deliv('HOUNKPÈ')).delivery_number::text],
          'l''accouchement revient dans la liste de la caisse');
select throws_like($$select public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 35000, null, null,
                                                 'b0000000-0000-4000-8000-000000000001')$$,
                   'La facture % de ce forfait a été annulée entre-temps%',
                   'rejouer la demande d''une facture annulée ne la fait pas passer pour payée');
select throws_ok($$select public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 35000)$$, '22023',
                 'Le forfait de cet accouchement n''est plus proposé : prévenez le directeur financier.',
                 'forfait désactivé : message clair');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.save_catalog_item(c.id, c.code, c.name, 'PROCEDURE', c.unit_price, 0, true, c.updated_at)
                  from public.service_catalog c where c.code = 'ACC-VB'$$,
                'forfait réactivé (et rangé dans une autre catégorie)');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', pg_temp.svc('ACC-VB'))), pg_temp.mid('CASH'), null, 35000)$$,
  '22023', 'Un forfait d''accouchement se facture depuis l''accouchement (liste « Forfaits d''accouchement à facturer » de la caisse).',
  'toujours interdit à la main, quelle que soit sa catégorie');
select lives_ok($$select public.bill_delivery(pg_temp.did('HOUNKPÈ'), pg_temp.mid('CASH'), 35000)$$,
                'il se facture à nouveau');
select is((select count(*)::int from public.invoices where delivery_id = pg_temp.did('HOUNKPÈ')), 2,
          'deux factures : une annulée, une payée');

-- Catalogue : un forfait d'accouchement ne devient pas un forfait du bloc --------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select throws_ok($$select public.save_catalog_item(c.id, c.code, c.name, 'SURGERY', c.unit_price, 0, true, c.updated_at)
                   from public.service_catalog c where c.code = 'ACC-VBA'$$, '22023',
                 'Ce forfait d''accouchement ne peut pas être rangé dans le bloc opératoire.',
                 'un forfait d''accouchement ne passe pas dans la catégorie du bloc');
reset role;
select throws_ok($$update public.delivery_forfaits set service_catalog_id = (select id from public.service_catalog where code = 'CHIR-CESAR')
                   where delivery_mode = 'VAGINAL'$$, '22023', 'Un forfait du bloc ne peut pas servir de forfait d''accouchement.',
                 'un forfait du bloc ne sert pas de forfait d''accouchement');
set local role authenticated;

-- Sortie sans paiement : en tête de la liste de la caisse ----------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.cancel_invoice((pg_temp.inv('AGOSSOU')).id, 'Dispense accordée par erreur')$$,
                'facture dispensée annulée : AGOSSOU redevient à facturer');
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.discharge_delivery(pg_temp.did('ADJOVI'), (pg_temp.deliv('ADJOVI')).updated_at, 'HOME',
                    jsonb_build_array(jsonb_build_object('newborn_id', n.id, 'outcome', 'WITH_MOTHER')))
                  from public.newborns n where n.delivery_id = pg_temp.did('ADJOVI')$$, 'ADJOVI sortie (pas de forfait)');
select lives_ok($$select public.discharge_delivery(pg_temp.did('AGOSSOU'), (pg_temp.deliv('AGOSSOU')).updated_at, 'HOME',
                    jsonb_build_array(jsonb_build_object('newborn_id', n.id, 'outcome', 'WITH_MOTHER')))
                  from public.newborns n where n.delivery_id = pg_temp.did('AGOSSOU')$$, 'AGOSSOU sortie sans avoir payé');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select ok((select t.discharged_at is not null and t.discharge_destination = 'HOME'
           from public.deliveries_to_bill('00000000-0000-4000-8000-000000000101') t
           where t.delivery_id = pg_temp.did('AGOSSOU')), 'la caisse voit qu''elle est sortie');

-- Personnel de la maternité, selon la permission --------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select is(pg_temp.staff(), array['00000000-0000-4000-8000-000000001008', '00000000-0000-4000-8000-000000001010'],
          'référents possibles : sage-femme et gynécologue');
select is(pg_temp.staff('maternity.record_delivery'),
          array['00000000-0000-4000-8000-000000001008', '00000000-0000-4000-8000-000000001010'],
          'accoucheurs possibles : ceux qui ont le droit d''enregistrer une naissance');
select throws_ok($$select pg_temp.staff('billing.create')$$, '22023', 'Liste demandée inconnue.',
                 'pas de liste pour une autre permission');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select pg_temp.staff()$$, '42501', 'Vous n''avez pas accès à la maternité de cet établissement.',
                 'le caissier ne lit pas le personnel de la maternité');

select * from finish();
rollback;
