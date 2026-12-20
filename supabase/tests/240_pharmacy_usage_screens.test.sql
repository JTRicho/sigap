-- Pharmacie : lectures des écrans d'administration (pharmacy_item_batches,
-- pharmacy_patient_administrations) : lots restant au service, administrations du dossier,
-- droits ; l'aide du receveur suit la règle existante.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user, 'role', 'authenticated')::text,
                    true)
$$;
grant execute on function pg_temp.login(text) to authenticated;
create temp table t (k text primary key, v uuid, ts timestamptz);
grant all on t to authenticated;
insert into t (k, v) select 'PAT', id from public.patients order by created_at limit 1;

set local role authenticated;

-- Une demande pour le patient, validée puis remise à l'aide-soignant ---------------------------
select pg_temp.login('1005');
insert into t (k, v, ts)
select 'R', (r).id, (r).updated_at from (select public.submit_pharmacy_request(
  p_facility_id => '00000000-0000-4000-8000-000000000101',
  p_service_id => (select id from public.services where code = 'CONS' and facility_id = '00000000-0000-4000-8000-000000000101'),
  p_reason => 'Antalgie', p_patient_id => (select v from t where k = 'PAT'),
  p_lines => jsonb_build_array(jsonb_build_object('product_id', (select id from public.pharmacy_products where code = 'PARA-500'),
                                                  'quantity', 10))) as r) x;
insert into t (k, v) select 'I', id from public.pharmacy_request_items where request_id = (select v from t where k = 'R');
select pg_temp.login('1015');
select public.review_pharmacy_request((select v from t where k = 'R'), 'APPROVE', (select ts from t where k = 'R'),
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'I'), 'quantity', 10)));
select public.serve_pharmacy_request((select v from t where k = 'R'),
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'I'), 'quantity', 10)),
  '00000000-0000-4000-8000-000000001003');

-- Lots restant au service ----------------------------------------------------------------------
select pg_temp.login('1006');
select is((select sum(remaining)::int from public.pharmacy_item_batches((select v from t where k = 'I'))), 10,
  'un autre soignant voit les 10 comprimés remis, par lot');
select ok((select bool_and(batch_number is not null and expiry_date is not null)
           from public.pharmacy_item_batches((select v from t where k = 'I'))), 'numéro et péremption du lot');
select pg_temp.login('1004');
select throws_ok(format('select * from public.pharmacy_item_batches(%L)', (select v from t where k = 'I')), '42501',
  null, 'la caisse ne lit pas les lots');
select pg_temp.login('1014');
select throws_ok(format('select * from public.pharmacy_item_batches(%L)', (select v from t where k = 'I')), '42501',
  null, 'le laboratoire (sans droit d’administrer) ne lit pas les lots d’une demande pour un patient');
select pg_temp.login('1005');
select throws_ok($$select * from public.pharmacy_item_batches('00000000-0000-4000-8000-0000000009ff')$$, '42501',
  null, 'ligne inconnue refusée');

-- Administration puis lecture du dossier ------------------------------------------------------
select public.record_pharmacy_administration((select v from t where k = 'I'), 4, p_note => 'Douleur');
select is((select sum(remaining)::int from public.pharmacy_item_batches((select v from t where k = 'I'))), 6,
  'le reste au service baisse après l’administration');
create temp table a as select * from public.pharmacy_patient_administrations((select v from t where k = 'PAT'),
                                                                             '00000000-0000-4000-8000-000000000101');
select is((select count(*)::int from a), 1, 'l’administration apparaît au dossier');
select is((select product_name || ' · ' || quantity || ' · ' || administered_by_name || ' · ' || status from a),
  'Paracétamol 500 mg · 4 · Dr Mensah Généraliste · RECORDED', 'produit, quantité, auteur et état');
select ok((select batch_number is not null and note = 'Douleur' from a), 'lot et remarque');
select pg_temp.login('1015');
select is((select count(*)::int from public.pharmacy_patient_administrations((select v from t where k = 'PAT'),
                                                                             '00000000-0000-4000-8000-000000000101')), 1,
  'le pharmacien la voit aussi');
select pg_temp.login('1004');
select throws_ok(format('select * from public.pharmacy_patient_administrations(%L, %L)', (select v from t where k = 'PAT'),
  '00000000-0000-4000-8000-000000000101'), '42501', null, 'la caisse ne lit pas les administrations');
select pg_temp.login('1005');
select throws_ok(format('select * from public.pharmacy_patient_administrations(%L, null)', (select v from t where k = 'PAT')),
  '42501', null, 'établissement obligatoire');

-- Demande générale : le laboratoire (demande sans administrer) ne lit pas les lots ---------------
select pg_temp.login('1014');
insert into t (k, v, ts)
select 'G', (r).id, (r).updated_at from (select public.submit_pharmacy_request(
  p_facility_id => '00000000-0000-4000-8000-000000000101',
  p_service_id => (select id from public.services where code = 'CONS' and facility_id = '00000000-0000-4000-8000-000000000101'),
  p_reason => 'Réassort',
  p_lines => jsonb_build_array(jsonb_build_object('product_id', (select id from public.pharmacy_products where code = 'PARA-500'),
                                                  'quantity', 5))) as r) x;
insert into t (k, v) select 'GI', id from public.pharmacy_request_items where request_id = (select v from t where k = 'G');
select pg_temp.login('1015');
select public.review_pharmacy_request((select v from t where k = 'G'), 'APPROVE', (select ts from t where k = 'G'),
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'GI'), 'quantity', 5)));
select public.serve_pharmacy_request((select v from t where k = 'G'),
  jsonb_build_array(jsonb_build_object('item_id', (select v from t where k = 'GI'), 'quantity', 5)),
  '00000000-0000-4000-8000-000000001014');
select pg_temp.login('1014');
select throws_ok(format('select * from public.pharmacy_item_batches(%L)', (select v from t where k = 'GI')), '42501',
  null, 'demande générale : qui peut seulement demander ne voit pas les lots');
select pg_temp.login('1006');
select is((select sum(remaining)::int from public.pharmacy_item_batches((select v from t where k = 'GI'))), 5,
  'demande générale : un soignant qui administre voit les lots de la dotation');

-- Règle du receveur unique, droits --------------------------------------------------------------
reset role;
select ok(app.pharmacy_can_receive('00000000-0000-4000-8000-000000001003', '00000000-0000-4000-8000-000000000101',
                                   '00000000-0000-4000-8000-000000000001')
          and not app.pharmacy_can_receive('00000000-0000-4000-8000-000000001015', '00000000-0000-4000-8000-000000000101',
                                           '00000000-0000-4000-8000-000000000001'),
  'l’aide du receveur suit la règle des soignants (aide-soignant oui, pharmacien non)');
select ok(not app.pharmacy_can_receive(null, '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001')
          and not app.pharmacy_can_receive('00000000-0000-4000-8000-000000001004', '00000000-0000-4000-8000-000000000101',
                                           '00000000-0000-4000-8000-000000000001'),
  'ni personne, ni la caisse');
select ok(not has_function_privilege('anon', 'public.pharmacy_item_batches(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.pharmacy_patient_administrations(uuid, uuid)', 'execute'),
  'fermées aux anonymes');

select * from finish();
rollback;
