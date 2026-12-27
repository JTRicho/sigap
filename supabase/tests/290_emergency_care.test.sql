-- Urgences : soins faits une fois, ordre oral, produits de la pharmacie, nouvelle consultation, facturation.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(143);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.usr(p_n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p_n)::text)::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p $$;
create function pg_temp.sid(p text) returns uuid language sql security definer as $$ select id from public.service_catalog where code = p $$;
create function pg_temp.mid(p text) returns uuid language sql security definer as $$ select id from public.payment_methods where code = p $$;
create function pg_temp.prod(p text) returns uuid language sql security definer as $$ select id from public.pharmacy_products where code = p $$;
create function pg_temp.v(p text) returns public.emergency_visits language sql security definer as $$
  select v.* from public.emergency_visits v where v.patient_id = pg_temp.pid(p) order by v.visit_number desc limit 1 $$;
create function pg_temp.c(p text) returns public.emergency_cares language sql security definer as $$
  select c.* from public.emergency_cares c where c.label = p order by c.status = 'ENTERED_IN_ERROR', c.created_at desc, c.replaces_id nulls last limit 1 $$;
create function pg_temp.inv(p text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.patient_id = pg_temp.pid(p) order by i.invoice_number desc limit 1 $$;
create function pg_temp.lines(p text) returns text language sql security definer as $$
  select string_agg(c.code || ' x' || it.quantity, ', ' order by it.line_number)
  from public.invoice_items it join public.service_catalog c on c.id = it.service_id where it.invoice_id = (pg_temp.inv(p)).id $$;
create function pg_temp.con(p text) returns public.consultations language sql security definer as $$
  select c.* from public.consultations c where c.encounter_id = (pg_temp.v(p)).encounter_id $$;
create function pg_temp.left_(p uuid) returns bigint language sql security definer as $$ select app.pharmacy_item_remaining(p) $$;
create function pg_temp.come(p text) returns jsonb language sql as $$
  select public.register_emergency_arrival(pg_temp.pid(p), pg_temp.fac(), 'Accident de moto', 'RESCUE',
                                           p_arrived_at => now() - interval '3 hours') $$;
create function pg_temp.start(p text) returns jsonb language sql as $$
  select public.start_emergency_care((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at) $$;
create function pg_temp.sign(p text) returns void language plpgsql as $$
begin
  perform public.save_consultation_draft((pg_temp.con(p)).id, (pg_temp.con(p)).updated_at, 'Accident', 'Examen',
    p_diagnoses => '[{"free_text":"Traumatisme","diagnosis_type":"PRIMARY"}]');
  perform public.sign_consultation((pg_temp.con(p)).id, (pg_temp.con(p)).updated_at);
end $$;
create function pg_temp.decide(p text) returns jsonb language sql as $$
  select public.decide_emergency_outcome((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at, 'HOME', 'Repos') $$;
create function pg_temp.gone(p text) returns jsonb language sql as $$
  select public.confirm_emergency_departure((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at) $$;
create function pg_temp.rx(p text, p_type text, p_label text, p_dose text default null, p_prod text default null,
                           p_dup boolean default false, p_req uuid default null) returns public.emergency_cares language sql as $$
  select public.order_emergency_care((pg_temp.v(p)).id, p_type, p_label, pg_temp.prod(p_prod), p_dose, p_confirm_duplicate => p_dup, p_request_id => p_req) $$;
create function pg_temp.done(p_label text, p_dose text default null, p_src text default null, p_products jsonb default '[]',
                             p_why text default null, p_at timestamptz default null, p_req uuid default null, p_res text default null)
returns public.emergency_cares language sql as $$
  select public.record_emergency_care((pg_temp.c(p_label)).id, 'DONE', p_at, null, p_dose, p_res, p_src, p_products, null, p_why, p_req) $$;
create function pg_temp.err(p_label text) returns public.emergency_cares language sql as $$
  select public.mark_emergency_care_error((pg_temp.c(p_label)).id, (pg_temp.c(p_label)).updated_at, 'Erreur de saisie') $$;
create function pg_temp.oral(p text, p_doc int, p_type text, p_label text, p_dose text default null, p_src text default null,
                             p_req uuid default null, p_at timestamptz default null)
returns public.emergency_cares language sql as $$
  select public.record_verbal_emergency_care((pg_temp.v(p)).id, pg_temp.usr(p_doc), p_type, p_label, null, p_dose, null, p_at, null, p_src, p_request_id => p_req) $$;
create function pg_temp.pay(p text, p_amount int, p_total int default null, p_req uuid default null, p_until timestamptz default null)
returns jsonb language sql as $$
  select public.bill_emergency((pg_temp.v(p)).id, pg_temp.mid('CASH'), p_amount, null, coalesce(p_total, p_amount), p_req, null, p_until) $$;
create function pg_temp.state(p text) returns text language sql as $$
  select (b ->> 'status') || ':' || (b ->> 'unbilled_consultation') || ':' || (b ->> 'unbilled_cares') || ':' || (b ->> 'amount_due')
         || ':' || (b ->> 'mismatched_cares')
  from public.emergency_billing((pg_temp.v(p)).id) b $$;

do $$
declare n text;
begin
  foreach n in array array['ZUN', 'ZDEUX', 'ZTROIS', 'ZQUATRE', 'ZCINQ', 'ZSIX', 'ZSEPT', 'ZALLERGIE'] loop
    insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
    values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), n, 'Test', 'M', '1990-01-01');
  end loop;
end $$;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

set local role authenticated;
select pg_temp.login(2);
select pg_temp.come(x) from unnest(array['ZUN', 'ZDEUX', 'ZTROIS', 'ZCINQ', 'HOUNSOU']) x;

-- Ordre oral avant la prise en charge -----------------------------------------------
select pg_temp.login(5);
select throws_ok($$select pg_temp.rx('ZUN', 'DRESSING', 'Pansement compressif')$$, '22023', 'Prenez d''abord ce patient en charge.', 'prescription après la prise en charge');
select throws_ok($$select pg_temp.oral('ZUN', 5, 'OTHER', 'Oxygène')$$, '22023', null, 'un médecin ne se donne pas d''ordre oral');
select pg_temp.login(3);
select throws_ok($$select pg_temp.oral('ZUN', 5, 'OTHER', 'Oxygène')$$, 'P0002', null, 'l''aide-soignant ne note pas de soin');
select throws_ok($$select * from public.emergency_doctors(pg_temp.fac())$$, '42501', null, 'l''aide-soignant ne lit pas la liste des médecins');
select throws_ok($$select * from public.emergency_unlinked_administrations((select v.visit_id from public.emergency_board(pg_temp.fac()) v limit 1))$$, 'P0002', null, 'ni les produits donnés');
select pg_temp.login(16);
select set_eq($$select user_id from public.emergency_doctors(pg_temp.fac())$$, array[pg_temp.usr(5), pg_temp.usr(13), pg_temp.usr(17)], 'médecins qui prescrivent aux urgences');
select pg_temp.login(16);
select throws_ok($$select pg_temp.oral('ZUN', 4, 'OTHER', 'Oxygène')$$, '22023', 'Choisissez le médecin qui a donné l''ordre.', 'le caissier n''est pas médecin');
select throws_ok($$select pg_temp.oral('ZUN', 5, 'MEDICATION', 'Adrénaline')$$, '22023', 'Indiquez la dose.', 'dose obligatoire');
select throws_ok($$select pg_temp.oral('ZUN', 5, 'MEDICATION', 'Adrénaline', '1 mg')$$, '22023', null, 'provenance obligatoire');
select lives_ok($$select pg_temp.oral('ZUN', 5, 'MEDICATION', 'Adrénaline', '1 mg', 'WARD_STOCK', 'e0000000-0000-4000-8000-000000000001')$$, 'ordre oral noté');
select lives_ok($$select pg_temp.oral('ZUN', 5, 'MEDICATION', 'Adrénaline', '1 mg', 'WARD_STOCK', 'e0000000-0000-4000-8000-000000000001')$$, 'même envoi rejoué');
select throws_ok($$select pg_temp.oral('ZUN', 5, 'MEDICATION', 'Adrénaline', '2 mg', 'WARD_STOCK', 'e0000000-0000-4000-8000-000000000001')$$, '22023', null, 'rejeu avec une autre dose refusé');
select throws_ok($$select pg_temp.oral('ZUN', 5, 'MEDICATION', 'Adrénaline', '1 mg', 'WARD_STOCK')$$, '22023', null, 'deux fois en 15 minutes : à expliquer');
select is((select count(*)::int from public.emergency_cares), 1, 'une seule ligne');
select is((pg_temp.c('Adrénaline')).verbal_status::text, 'PENDING', 'à confirmer');
select throws_ok($$select public.answer_verbal_emergency_care((pg_temp.c('Adrénaline')).id, (pg_temp.c('Adrénaline')).updated_at, true)$$, '42501', null, 'l''infirmier ne confirme pas');
select throws_ok($$select public.cancel_emergency_visit((pg_temp.v('ZUN')).id, (pg_temp.v('ZUN')).updated_at, 'Doublon')$$, '22023', null, 'un soin fait empêche l''annulation');
select pg_temp.login(17);
select throws_ok($$select public.answer_verbal_emergency_care((pg_temp.c('Adrénaline')).id, (pg_temp.c('Adrénaline')).updated_at, true)$$, '42501', null, 'un autre médecin non plus');
select pg_temp.login(5);
select throws_ok($$select public.answer_verbal_emergency_care((pg_temp.c('Adrénaline')).id, now() - interval '1 day', true)$$, '40001', null, 'écran périmé');
select throws_ok($$select public.answer_verbal_emergency_care((pg_temp.c('Adrénaline')).id, (pg_temp.c('Adrénaline')).updated_at, false)$$, '22023', null, 'contester s''explique');
select lives_ok($$select public.answer_verbal_emergency_care((pg_temp.c('Adrénaline')).id, (pg_temp.c('Adrénaline')).updated_at, true)$$, 'le médecin nommé confirme');
select throws_ok($$select public.answer_verbal_emergency_care((pg_temp.c('Adrénaline')).id, (pg_temp.c('Adrénaline')).updated_at, false, 'x')$$, '22023', null, 'une seule réponse');

-- Prescription et réalisation ---------------------------------------------------------
select pg_temp.login(4);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000);
select throws_like($$select public.create_invoice_and_pay(pg_temp.pid('ZDEUX'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CONS-CTL'), 'quantity', 1)), pg_temp.mid('CASH'), null, 3000)$$, '%suivi aux urgences%', 'arrivé directement : pas de consultation ordinaire en attendant');
select pg_temp.login(5);
select lives_ok($$select pg_temp.start('ZUN')$$, 'prise en charge');
select throws_ok($$select pg_temp.rx('ZUN', 'XXX', 'x')$$, '22023', 'Choisissez le type de soin.', 'type connu');
select throws_ok($$select pg_temp.rx('ZUN', 'DRESSING', ' ')$$, '22023', 'Indiquez le soin.', 'libellé obligatoire');
select throws_ok($$select pg_temp.rx('ZUN', 'DRESSING', 'x', null, 'CEFTRI-1G')$$, '22023', null, 'pas de produit pour un pansement');
select lives_ok($$select pg_temp.rx('ZUN', 'MEDICATION', 'Ceftriaxone', '1 g', 'CEFTRI-1G', false, 'e0000000-0000-4000-8000-000000000002')$$, 'antibiotique prescrit');
select lives_ok($$select pg_temp.rx('ZUN', 'MEDICATION', 'Ceftriaxone', '1 g', 'CEFTRI-1G', false, 'e0000000-0000-4000-8000-000000000002')$$, 'même envoi rejoué');
select throws_ok($$select pg_temp.rx('ZUN', 'MEDICATION', 'Ceftriaxone encore', '1 g', 'CEFTRI-1G')$$, '22023', null, 'doublon signalé');
select lives_ok($$select pg_temp.rx('ZUN', 'MEDICATION', 'Ceftriaxone encore', '1 g', 'CEFTRI-1G', true)$$, 'confirmé : prescrit');
select lives_ok($$select public.cancel_emergency_care((pg_temp.c('Ceftriaxone encore')).id, (pg_temp.c('Ceftriaxone encore')).updated_at, 'Inutile')$$, 'prescription annulée');
select pg_temp.rx('ZUN', 'DRESSING', 'Pansement jambe');
select pg_temp.rx('ZUN', 'MONITORING', 'Tension');
select pg_temp.rx('ZUN', 'HYGIENE', 'Toilette');
insert into t select 'P', (public.submit_pharmacy_request(pg_temp.fac(), (select id from public.services where code = 'URG'), 'Antibiotique',
  jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('CEFTRI-1G'), 'quantity', 3)))).id;
select pg_temp.login(15);
select public.review_pharmacy_request((select v from t where k = 'P'), 'APPROVE', (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'P')),
  (select jsonb_agg(jsonb_build_object('item_id', id, 'quantity', 3)) from public.pharmacy_request_items where request_id = (select v from t where k = 'P')));
select public.serve_pharmacy_request((select v from t where k = 'P'),
  (select jsonb_agg(jsonb_build_object('item_id', id, 'quantity', 3)) from public.pharmacy_request_items where request_id = (select v from t where k = 'P')), pg_temp.usr(3));
insert into t select 'C', id from public.pharmacy_request_items where request_id = (select v from t where k = 'P');

select pg_temp.login(16);
select throws_ok($$select pg_temp.rx('ZUN', 'DRESSING', 'x')$$, '42501', 'Seul un médecin prescrit un soin.', 'l''infirmier ne prescrit pas');
select throws_ok($$select pg_temp.done('Ceftriaxone', '2 g', 'WARD_STOCK')$$, '22023', null, 'autre dose : à expliquer');
select throws_ok($$select pg_temp.done('Ceftriaxone', '1 g', 'WARD_STOCK', p_at => now() - interval '4 hours')$$, '22023', null, 'avant l''arrivée refusé');
select throws_ok($$select pg_temp.done('Ceftriaxone', '1 g', 'WARD_STOCK', p_at => now() + interval '1 hour')$$, '22023', null, 'heure future refusée');
select lives_ok($$select pg_temp.done('Ceftriaxone', '1 g', null, jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'C'), 'quantity', 1)),
  p_req => 'e0000000-0000-4000-8000-000000000003')$$, 'antibiotique donné');
select is(pg_temp.left_((select v from t where k = 'C')), 2::bigint, 'produit déduit');
select lives_ok($$select public.record_emergency_care((select id from public.emergency_cares where record_request_id = 'e0000000-0000-4000-8000-000000000003'), 'DONE', null, null, '1 g', null, null,
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'C'), 'quantity', 1)), null, null, 'e0000000-0000-4000-8000-000000000003')$$, 'même envoi rejoué');
select is(pg_temp.left_((select v from t where k = 'C')), 2::bigint, 'sans nouvelle déduction');
select throws_ok($$select pg_temp.done('Ceftriaxone', '1 g', 'WARD_STOCK')$$, '40001', null, 'déjà noté');
select throws_ok($$update public.emergency_cares set note = 'x'$$, '42501', null, 'pas d''écriture directe');
select lives_ok($$select pg_temp.err('Ceftriaxone')$$, 'erreur signalée par l''auteur');
select is(pg_temp.left_((select v from t where k = 'C')), 3::bigint, 'produit rendu');
select is((pg_temp.c('Ceftriaxone')).status::text, 'ORDERED', 'le soin se représente à faire');
-- Déjà noté dans la pharmacie : rattaché sans seconde déduction, et laissé en place si le soin est une erreur.
select public.record_pharmacy_administration((select v from t where k = 'C'), 1, pg_temp.pid('ZUN'));
insert into t select 'A', id from public.pharmacy_administrations where patient_id = pg_temp.pid('ZUN') and status = 'RECORDED';
select is((select count(*)::int from public.emergency_unlinked_administrations((pg_temp.v('ZUN')).id)), 1, 'produit noté seulement dans la pharmacie : montré');
select lives_ok($$select pg_temp.done('Ceftriaxone', '1 g', null, jsonb_build_array(jsonb_build_object('administration_id', (select v from t where k = 'A'))))$$, 'administration rattachée');
select is((select count(*)::int from public.emergency_unlinked_administrations((pg_temp.v('ZUN')).id)), 0, 'rattaché : plus montré');
select is(pg_temp.left_((select v from t where k = 'C')), 2::bigint, 'sans nouvelle déduction');
select throws_ok($$select pg_temp.done('Tension')$$, '22023', 'Indiquez le résultat relevé.', 'résultat obligatoire');
select lives_ok($$select pg_temp.done('Tension', p_res => '12/8')$$, 'tension notée');
select lives_ok($$select pg_temp.done('Pansement jambe')$$, 'pansement fait');
select throws_ok($$select public.record_emergency_care((pg_temp.c('Toilette')).id, 'NOT_DONE')$$, '22023', null, 'non fait : motif obligatoire');
select lives_ok($$select public.record_emergency_care((pg_temp.c('Toilette')).id, 'NOT_DONE', null, 'Patient au scanner')$$, 'non fait');
select pg_temp.login(17);
select throws_ok($$select pg_temp.err('Tension')$$, '42501', null, 'seul l''auteur signale une erreur');
reset role;
select throws_ok($$update public.emergency_cares set dose_given = 'x' where label = 'Tension'$$, '22023', null, 'soin noté figé');
select throws_ok($$delete from public.emergency_cares$$, '22023', null, 'soin jamais effacé');
select throws_ok($$truncate public.invoice_emergency_items$$, '22023', null, 'trace de facturation jamais effacée');
set local role authenticated;

-- Facturation -------------------------------------------------------------------------
select pg_temp.login(16);
select throws_ok($$select * from public.emergencies_to_bill(pg_temp.fac())$$, '42501', null, 'l''infirmier ne facture pas');
select is(pg_temp.state('ZUN'), 'TO_BILL:true:4:0:0', 'consultation et quatre soins à facturer');
select pg_temp.login(4);
select is((select count(*)::int from public.emergency_cares), 0, 'le caissier ne lit pas les soins');
select is((select count(*)::int from public.invoice_emergency_items), 0, 'ni leur trace');
select is((select array_agg(split_part(patient_name, ' ', 1)) from public.emergencies_to_bill(pg_temp.fac())), array['ZUN'], 'un passage à encaisser');
select throws_ok($$select pg_temp.pay('ZDEUX', 7000)$$, '22023', 'Rien à facturer pour ce passage.', 'patient pas encore vu : rien');
select throws_ok($$select pg_temp.pay('ZUN', 10300, 9000)$$, '40001', null, 'total différent refusé');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('ZUN'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('PANS'), 'quantity', 1)), pg_temp.mid('CASH'), null, 2000)$$, '22023', null, 'soin des urgences refusé sur une facture ordinaire');
select lives_ok($$select pg_temp.pay('ZUN', 10300, 10300, 'e0000000-0000-4000-8000-000000000010')$$, 'passage encaissé');
select is(pg_temp.lines('ZUN'), 'CONS-URG x1, SOIN-MED x2, PANS x1, SOIN-SURV x1', 'une ligne par acte');
select is((pg_temp.inv('ZUN')).encounter_id, null::uuid, 'facture liée au passage, pas à la venue');
select lives_ok($$select pg_temp.pay('ZUN', 10300, 10300, 'e0000000-0000-4000-8000-000000000010')$$, 'même envoi rejoué');
select throws_ok($$select pg_temp.pay('ZDEUX', 10300, 10300, 'e0000000-0000-4000-8000-000000000010')$$, '22023', null, 'envoi d''un autre passage refusé');
select throws_ok($$select pg_temp.pay('ZUN', 7000)$$, '22023', 'Rien à facturer pour ce passage.', 'jamais deux fois');
select is(pg_temp.state('ZUN'), 'SETTLED:false:0:0:0', 'réglé');
select lives_ok($$select public.create_invoice_and_pay(pg_temp.pid('ZUN'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('PANS'), 'quantity', 1)), pg_temp.mid('CASH'), null, 2000)$$, 'ensuite, une facture ordinaire passe');
select is((pg_temp.inv('ZUN')).emergency_visit_id, null::uuid, 'sans lien avec le passage');
-- Soin facturé signalé en erreur puis refait : rien de plus à payer.
select pg_temp.login(16);
select (pg_temp.err('Pansement jambe')).care_type;
select is(pg_temp.state('ZUN'), 'SETTLED:false:0:0:1', 'soin facturé à vérifier');
select throws_ok($$select * from public.emergencies_to_check(pg_temp.fac())$$, '42501', null, 'l''infirmier ne voit pas les factures');
select pg_temp.login(4);
select is((select mismatched_cares || ':' || (invoices -> 0 ->> 'error_cares') || ':' || (invoices -> 0 ->> 'session_status') || ':' || (invoices -> 0 ->> 'redo_pending') from public.emergencies_to_check(pg_temp.fac())
           where visit_id = (pg_temp.v('ZUN')).id), '1:1:OPEN:true', 'la caisse voit la facture à vérifier, soin à refaire');
select pg_temp.login(16);
select pg_temp.done('Pansement jambe');
select is(pg_temp.state('ZUN'), 'SETTLED:false:0:0:0', 'refait : compensé');
select pg_temp.login(4);
select is((select count(*)::int from public.emergencies_to_check(pg_temp.fac())), 0, 'plus rien à vérifier');
-- Annulation puis soins notés après l'affichage de la caisse.
select pg_temp.login(9);
select throws_ok($$select public.set_emergency_rate(pg_temp.sid('PANS'))$$, '22023', null, 'prix : un acte de consultation');
select lives_ok($$select public.set_emergency_rate(pg_temp.sid('CONS-URG'))$$, 'prix réglé par le directeur financier');
select lives_ok($$select public.cancel_invoice((select id from public.invoices where emergency_visit_id = (pg_temp.v('ZUN')).id), 'Erreur')$$, 'facture annulée');
select pg_temp.login(4);
select throws_ok($$select public.set_emergency_rate(pg_temp.sid('CONS-URG'))$$, '42501', null, 'le caissier ne règle pas les prix');
select throws_like($$select pg_temp.pay('ZUN', 10300, 10300, 'e0000000-0000-4000-8000-000000000010')$$, '%annulée entre-temps%', 'ancien envoi refusé');
select throws_ok($$select pg_temp.pay('ZUN', 10300, 10300, null, now() - interval '1 day')$$, '22023', 'Rien à facturer pour ce passage.', 'arrêt à l''heure d''affichage');
select lives_ok($$select public.request_emergency_waiver((pg_temp.v('ZUN')).id, 'INDIGENT', 'Famille sans ressources', 10300)$$, 'dispense demandée');
select is(pg_temp.state('ZUN'), 'WAIVER_PENDING:false:0:10300:0', 'dispense en attente');
select pg_temp.login(13);
select is(b ->> 'status' || ':' || coalesce(b ->> 'amount_due', 'cachée'), 'DUE:cachée', 'le médecin-chef voit que c''est à payer, ni la somme ni la dispense') from public.emergency_billing((pg_temp.v('ZUN')).id) b;
select pg_temp.login(5);
select is(b ->> 'status' || ':' || coalesce(b ->> 'amount_due', 'cachée'), 'DUE:cachée', 'un autre médecin non plus') from public.emergency_billing((pg_temp.v('ZUN')).id) b;
select pg_temp.login(4);
select throws_ok($$select public.bill_emergency((pg_temp.v('ZUN')).id, pg_temp.mid('CASH'), 100)$$, '22023', 'Indiquez le total affiché.', 'total obligatoire');

-- Nouvelle consultation, départ sans payer ---------------------------------------------
select pg_temp.login(5);
select throws_ok($$select public.restart_emergency_consultation((pg_temp.v('ZUN')).id, (pg_temp.v('ZUN')).updated_at)$$, '22023', null, 'consultation non signée : à continuer');
select pg_temp.sign('ZUN');
select pg_temp.decide('ZUN');
select throws_ok($$select public.restart_emergency_consultation((pg_temp.v('ZUN')).id, (pg_temp.v('ZUN')).updated_at)$$, '22023', null, 'suite déjà décidée');
select public.revoke_emergency_outcome((pg_temp.v('ZUN')).id, (pg_temp.v('ZUN')).updated_at, 'État aggravé');
insert into t select 'E', (pg_temp.v('ZUN')).encounter_id;
select lives_ok($$select public.restart_emergency_consultation((pg_temp.v('ZUN')).id, (pg_temp.v('ZUN')).updated_at)$$, 'nouvelle consultation');
select is((pg_temp.v('ZUN')).previous_encounter_ids, array[(select v from t where k = 'E')], 'l''ancienne venue est gardée');
select is((pg_temp.con('ZUN')).status::text, 'DRAFT', 'consultation en brouillon');
reset role;
select is((select status::text from public.encounters where id = (select v from t where k = 'E')), 'COMPLETED', 'ancienne venue terminée');
select throws_ok($$update public.encounters set status = 'COMPLETED', closed_at = now() where id = (pg_temp.v('ZUN')).encounter_id$$, '22023', null, 'la nouvelle reste protégée');
set local role authenticated;
select pg_temp.sign('ZUN');
select pg_temp.decide('ZUN');
select lives_ok($$select pg_temp.gone('ZUN')$$, 'le départ n''attend pas le paiement');
select is((select count(*)::int from public.emergency_board(pg_temp.fac()) where last_name = 'ZUN' and status <> 'CLOSED'), 0, 'il a quitté le tableau');
select throws_ok($$select pg_temp.rx('ZUN', 'DRESSING', 'Trop tard')$$, '22023', 'Ce patient a quitté les urgences.', 'plus de prescription');
select pg_temp.login(16);
select throws_ok($$select pg_temp.oral('ZUN', 17, 'OTHER', 'Attelle')$$, '22023', null, 'après le départ : heure obligatoire');
select lives_ok($$select pg_temp.oral('ZUN', 17, 'OTHER', 'Attelle', p_at => now() - interval '10 minutes')$$, 'soin noté après coup');
select pg_temp.login(17);
select lives_ok($$select public.answer_verbal_emergency_care((pg_temp.c('Attelle')).id, (pg_temp.c('Attelle')).updated_at, false, 'Je n''ai rien demandé')$$, 'ordre contesté après le départ');

-- Consultation déjà payée à l'accueil ----------------------------------------------------
select pg_temp.login(2);
select public.open_encounter(pg_temp.pid('ZQUATRE'), pg_temp.fac(), 'Fièvre');
select pg_temp.login(4);
select public.create_invoice_and_pay(pg_temp.pid('ZQUATRE'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CONS-GEN'), 'quantity', 1)), pg_temp.mid('CASH'), null, 5000);
select pg_temp.login(2);
select public.register_emergency_arrival(pg_temp.pid('ZQUATRE'), pg_temp.fac(), 'Malaise', 'WALK_IN');
select pg_temp.login(5);
select pg_temp.start('ZQUATRE');
select is(pg_temp.state('ZQUATRE'), 'NOTHING_DUE:false:0:0:0', 'consultation déjà payée : pas une seconde fois');

-- Assurée, ordre de la liste, acte retiré, gratuit -----------------------------------------
select pg_temp.start(x) from unnest(array['HOUNSOU', 'ZTROIS', 'ZCINQ']) x;
select pg_temp.sign('ZTROIS');
select pg_temp.decide('ZTROIS');
select pg_temp.login(4);
select is((select split_part(patient_name, ' ', 1) from public.emergencies_to_bill(pg_temp.fac()) limit 1), 'ZTROIS', 'la suite décidée passe d''abord');
select is((select lines from (select items -> 0 ->> 'insured_price' as lines from public.emergencies_to_bill(pg_temp.fac()) where patient_name like 'HOUNSOU%') x), '8000', 'prix assuré connu');
select lives_ok($$select public.request_emergency_waiver((pg_temp.v('HOUNSOU')).id, 'EMERGENCY', 'Urgence', 8000)$$, 'facture au tarif assuré');
select cmp_ok((pg_temp.inv('HOUNSOU')).insurer_amount, '>', 0, 'avec la part de l''assureur');
reset role;
select throws_ok($$update public.service_catalog set category = 'NURSING' where code = 'CONS-URG'$$, '22023', null, 'l''acte reste une consultation');
update public.service_catalog set is_active = false where code = 'CONS-URG';
set local role authenticated;
select throws_like($$select pg_temp.pay('ZTROIS', 7000)$$, '%n''est plus proposé%', 'acte retiré : message clair');
reset role;
update public.service_catalog set is_active = true, unit_price = 0 where code = 'CONS-URG';
set local role authenticated;
select is((select count(*)::int from public.emergencies_to_bill(pg_temp.fac()) where patient_name like 'ZTROIS%'), 0, 'gratuit : rien à encaisser');
select pg_temp.login(5);
select pg_temp.gone('ZTROIS');
reset role;
update public.service_catalog set unit_price = 7000 where code = 'CONS-URG';
set local role authenticated;
select is(pg_temp.state('ZTROIS'), 'NOTHING_DUE:false:0:0:0', 'le nouveau prix ne le fait pas revenir');
select pg_temp.login(2);
select throws_ok($$select public.emergency_billing((pg_temp.v('ZUN')).id)$$, 'P0002', null, 'l''accueil ne voit pas le paiement');

-- Même médicament : urgences, pharmacie et service se voient -----------------------------------
select pg_temp.login(2);
select pg_temp.come(x) from unnest(array['ZSIX', 'ZSEPT']) x;
select pg_temp.login(5);
select pg_temp.start(x) from unnest(array['ZSIX', 'ZSEPT']) x;
select pg_temp.rx('ZSIX', 'MEDICATION', 'Morphine', '10 mg');
select pg_temp.login(16);
select throws_like($$select pg_temp.oral('ZSIX', 5, 'MEDICATION', 'Morphine', '10 mg', 'WARD_STOCK')$$, '%déjà prescrit et attend%', 'ordre oral : prescription en attente signalée');
select lives_ok($$select pg_temp.done('Morphine', '10 mg', 'WARD_STOCK', p_at => now() - interval '40 minutes')$$, 'morphine donnée');
select throws_like($$select pg_temp.oral('ZSIX', 5, 'MEDICATION', 'Morphine', '10 mg', 'WARD_STOCK')$$, '%déjà été donné%', '40 minutes après : à expliquer');
select public.record_pharmacy_administration((select v from t where k = 'C'), 1, pg_temp.pid('ZSIX'));
select pg_temp.login(5);
select throws_like($$select pg_temp.rx('ZSIX', 'MEDICATION', 'Ceftriaxone six', '1 g', 'CEFTRI-1G')$$, '%vient d''être donné%', 'dose notée dans la pharmacie vue par le médecin');
select pg_temp.rx('ZSIX', 'MEDICATION', 'Ceftriaxone six', '1 g', 'CEFTRI-1G', true);
select pg_temp.login(16);
select throws_like($$select pg_temp.done('Ceftriaxone six', '1 g', null, jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'C'), 'quantity', 1)))$$, '%déjà été donné%', 'et par l''infirmier');
insert into t select 'A6', id from public.pharmacy_administrations where patient_id = pg_temp.pid('ZSIX') and status = 'RECORDED';
select lives_ok($$select pg_temp.done('Ceftriaxone six', '1 g', null, jsonb_build_array(jsonb_build_object('administration_id', (select v from t where k = 'A6'))))$$, 'rattachée : aucune alerte');
select pg_temp.login(5);
select pg_temp.rx('ZSIX', 'MEDICATION', 'Antibiotique IV', '1 g');
select pg_temp.login(16);
select throws_like($$select pg_temp.done('Antibiotique IV', '1 g', null, jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'C'), 'quantity', 1)))$$, '%produit utilisé a déjà été donné%', 'prescription sans produit : double dose signalée');
select throws_like($$select public.mark_pharmacy_administration_error((select v from t where k = 'A6'), 'x', (select updated_at from public.pharmacy_administrations where id = (select v from t where k = 'A6')))$$, '%soin des urgences%', 'le produit d''un soin fait ne s''annule pas dans la pharmacie');
reset role;
insert into public.admissions (organization_id, facility_id, patient_id, admission_type, service_id, attending_doctor_id, reason, requested_by, status, admitted_at, admitted_by)
select '00000000-0000-4000-8000-000000000001', facility_id, pg_temp.pid('ZSIX'), 'URGENT', id, pg_temp.usr(5), 'x', pg_temp.usr(5), 'ADMITTED', now(), pg_temp.usr(16) from public.services where code = 'HMED';
select is((select count(*)::int from app.drug_given_times((select id from public.admissions where patient_id = pg_temp.pid('ZSIX')), app.care_drug_key(pg_temp.prod('CEFTRI-1G'), null))), 1, 'le service voit la dose des urgences, une seule fois');
set local role authenticated;
select is((select count(*)::int from public.unlinked_administrations((select id from public.admissions where patient_id = pg_temp.pid('ZSIX')))), 0, 'et ne la propose pas au rattachement');
reset role;
select throws_ok($$insert into public.care_performance_products (organization_id, facility_id, care_performance_id, pharmacy_administration_id, was_linked)
  select '00000000-0000-4000-8000-000000000001', pg_temp.fac(), gen_random_uuid(), v, true from t where k = 'A6'$$, '22023', 'Ce produit a déjà été noté pour un soin des urgences ou de la feuille de soins.', 'jamais rattachée des deux côtés');
set local role authenticated;

-- Consultation des urgences et facture ordinaire ---------------------------------------------------
select pg_temp.login(4);
select throws_like($$select public.create_invoice_and_pay(pg_temp.pid('ZSEPT'), pg_temp.fac(), jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('CONS-CTL'), 'quantity', 1)), pg_temp.mid('CASH'), null, 3000)$$, '%suivi aux urgences%', 'une autre consultation ne remplace pas celle des urgences');

-- Nouvelle consultation : constantes et demande d'hospitalisation gardées ---------------------------
select pg_temp.login(16);
select public.record_vital_signs(pg_temp.pid('ZSEPT'), pg_temp.fac(), p_encounter_id => (pg_temp.v('ZSEPT')).encounter_id, p_oxygen_saturation => 75);
select pg_temp.login(5);
select pg_temp.sign('ZSEPT');
select public.restart_emergency_consultation((pg_temp.v('ZSEPT')).id, (pg_temp.v('ZSEPT')).updated_at);
select is((public.suggest_emergency_triage((pg_temp.v('ZSEPT')).id) ->> 'level')::int, 1, 'l''oxygène bas compte toujours');

-- Départ et décès ------------------------------------------------------------------------------------
select pg_temp.rx('ZSEPT', 'DRESSING', 'Pansement sept');
select pg_temp.rx('ZSEPT', 'INFUSION', 'Perfusion sept', '500 ml');
select pg_temp.login(16);
select pg_temp.done('Pansement sept');
select pg_temp.login(5);
select pg_temp.sign('ZSEPT');
select lives_ok($$select public.decide_emergency_outcome((pg_temp.v('ZSEPT')).id, (pg_temp.v('ZSEPT')).updated_at, 'DECEASED', 'Arrêt cardiaque', p_died_at => now() - interval '10 minutes')$$, 'décès');
select throws_like($$select pg_temp.rx('ZSEPT', 'MONITORING', 'Tension sept')$$, '%décédé%', 'plus de soin prescrit');
select lives_ok($$select pg_temp.rx('ZSEPT', 'HYGIENE', 'Toilette sept')$$, 'sauf la toilette');
select throws_ok($$select public.confirm_emergency_departure((pg_temp.v('ZSEPT')).id, (pg_temp.v('ZSEPT')).updated_at, now() - interval '5 minutes')$$, '22023', null, 'départ avant un soin fait refusé');
select pg_temp.login(16);
select lives_ok($$select public.record_emergency_care((select id from public.emergency_cares where label = 'Toilette sept'), 'NOT_DONE', null, 'Famille présente')$$, 'toilette notée non faite');
select pg_temp.login(16);
select throws_ok($$select pg_temp.done('Perfusion sept', '500 ml', 'WARD_STOCK')$$, '22023', null, 'perfusion après l''heure du décès : à expliquer');
select is((public.confirm_emergency_departure((pg_temp.v('ZSEPT')).id, (pg_temp.v('ZSEPT')).updated_at, date_trunc('minute', now())) ->> 'open_cares')::int, 1, 'le départ passe et rappelle les soins non notés');
select pg_temp.login(5);
select lives_ok($$select public.cancel_emergency_care((pg_temp.c('Perfusion sept')).id, (pg_temp.c('Perfusion sept')).updated_at, 'Décès')$$, 'prescription restante annulée');

-- Allergies reprises dans l'hospitalisation -------------------------------------------------------
create function pg_temp.adm(p text) returns public.admissions language sql security definer as $$
  select a.* from public.admissions a where a.id = (pg_temp.v(p)).admission_id $$;
create function pg_temp.allergy(p text, p_text text) returns jsonb language sql as $$
  select public.update_emergency_visit((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at, null, false, p_text) $$;
select pg_temp.come('ZALLERGIE');
select pg_temp.allergy('ZALLERGIE', 'Pénicilline');
select pg_temp.start('ZALLERGIE');
select pg_temp.sign('ZALLERGIE');
select public.decide_emergency_outcome((pg_temp.v('ZALLERGIE')).id, (pg_temp.v('ZALLERGIE')).updated_at, 'HOSPITALIZED',
  p_service_id => (select x.id from public.services x where x.code = 'HMED'), p_attending_doctor_id => pg_temp.usr(5), p_admission_reason => 'Surveillance');
select is((pg_temp.adm('ZALLERGIE')).allergies::text, 'Pénicilline', 'l''allergie des urgences suit dans l''hospitalisation');
select matches((pg_temp.adm('ZALLERGIE')).allergies_history -> 0 ->> 'by', 'repris des urgences', 'avec son origine');
select pg_temp.allergy('ZALLERGIE', 'Pénicilline ; Aspirine');
select is((pg_temp.adm('ZALLERGIE')).allergies::text, 'Pénicilline ; Aspirine', 'une correction aux urgences suit aussi');
select public.set_admission_allergies((pg_temp.adm('ZALLERGIE')).id, (pg_temp.adm('ZALLERGIE')).updated_at, 'Latex');
select pg_temp.allergy('ZALLERGIE', 'Iode');
select is((pg_temp.adm('ZALLERGIE')).allergies::text, 'Aux urgences : Iode ; dans le service : Latex', 'sans effacer ce que le service a noté');
select pg_temp.allergy('ZALLERGIE', 'Aucune connue');
select matches((pg_temp.adm('ZALLERGIE')).allergies::text, 'Iode', '« aucune connue » aux urgences n''efface rien dans le service');

-- Écrans : décès signalé à la caisse, réglages sans écraser un collègue ------------------
select pg_temp.login(1);
select throws_ok($$select public.set_emergency_triage_level(2, 'Orange', 10, null, now() - interval '1 day')$$, '40001', null, 'niveau modifié entre-temps');
select lives_ok($$select public.set_emergency_triage_level(2, 'Orange', 10, null, (select updated_at from public.emergency_triage_levels where level = 2))$$, 'dernière version acceptée');
select throws_ok($$select public.set_emergency_triage_sign((select id from public.emergency_triage_signs order by name limit 1), 'x', 2, 'LOCAL', true, now() - interval '1 day')$$, '40001', null, 'signe modifié entre-temps');
select * from finish();
rollback;
