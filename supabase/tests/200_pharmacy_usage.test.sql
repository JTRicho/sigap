-- Pharmacie (utilisation au patient et retours) : administration confirmée par un soignant
-- (demande individualisée ou dotation du service), jamais plus que le reste au service, ni avant
-- la remise ni dans le futur ; saisie erronée ; retour contrôlé par le pharmacien (remis en stock
-- dans son lot d'origine ou refusé) ; lecture ; verrous en base.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(64);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user, 'role', 'authenticated')::text,
                    true)
$$;
create function pg_temp.prod(p_code text) returns uuid language sql security definer as $$
  select id from public.pharmacy_products where code = p_code
$$;
create function pg_temp.svc(p_code text) returns uuid language sql security definer as $$
  select id from public.services where code = p_code and facility_id = '00000000-0000-4000-8000-000000000101'
$$;
create function pg_temp.pat(p_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_name
$$;
create function pg_temp.item(p_req uuid, p_code text) returns uuid language sql security definer as $$
  select i.id from public.pharmacy_request_items i where i.request_id = p_req and i.product_id = pg_temp.prod(p_code)
$$;
create function pg_temp.lot(p_lot text) returns uuid language sql security definer as $$
  select id from public.pharmacy_batches where batch_number = p_lot
$$;
create function pg_temp.lot_qty(p_lot text) returns integer language sql security definer as $$
  select quantity_available from public.pharmacy_batches where batch_number = p_lot
$$;
create function pg_temp.line(p_code text, p_qty int) returns jsonb language sql as $$
  select jsonb_build_object('product_id', pg_temp.prod(p_code), 'quantity', p_qty)
$$;
create function pg_temp.left_(p_item uuid) returns bigint language sql security definer as $$
  select app.pharmacy_item_remaining(p_item)
$$;
-- Le pharmacien valide tout et remet tout à l'aide-soignant.
create function pg_temp.approve_serve(p_req uuid) returns void language plpgsql as $$
declare
  v_items jsonb;
begin
  perform pg_temp.login('1015');
  select jsonb_agg(jsonb_build_object('item_id', id, 'quantity', quantity_requested)) into v_items
  from public.pharmacy_request_items where request_id = p_req;
  perform public.review_pharmacy_request(p_req, 'APPROVE',
                                         (select updated_at from public.pharmacy_requests where id = p_req), v_items);
  perform public.serve_pharmacy_request(p_req, v_items, '00000000-0000-4000-8000-000000001003');
end;
$$;
create function pg_temp.adm(p_item uuid, p_qty int, p_patient uuid default null, p_at timestamptz default null)
returns public.pharmacy_administrations language sql as $$
  select public.record_pharmacy_administration(p_item, p_qty, p_patient, p_at)
$$;
create function pg_temp.mv_types(p_return uuid) returns text language sql security definer as $$
  select string_agg(movement_type || ':' || quantity, ',' order by movement_type) from public.pharmacy_stock_movements
  where return_id = p_return
$$;
grant execute on function pg_temp.mv_types(uuid) to authenticated;
create function pg_temp.mv_count(p_item uuid) returns int language sql security definer as $$
  select count(*)::int from public.pharmacy_stock_movements where request_item_id = p_item
$$;
grant execute on function pg_temp.mv_count(uuid) to authenticated;
grant execute on function pg_temp.login(text), pg_temp.prod(text), pg_temp.svc(text), pg_temp.pat(text),
  pg_temp.item(uuid, text), pg_temp.lot(text), pg_temp.lot_qty(text), pg_temp.line(text, int), pg_temp.left_(uuid),
  pg_temp.approve_serve(uuid), pg_temp.adm(uuid, int, uuid, timestamptz)
  to authenticated;

create temp table t (k text primary key, v uuid);
grant all on t to authenticated;

select is((select count(*)::int from public.numbering_sequences where document_type = 'PHARMACY_RETURN'), 1,
          'numéro de retour RET prévu');

set local role authenticated;

-- Préparation : une dotation du service de consultation, et une demande pour TOSSOU.
select pg_temp.login('1005');
insert into t (k, v) select 'G', (public.submit_pharmacy_request('00000000-0000-4000-8000-000000000101',
  pg_temp.svc('CONS'), 'Dotation', jsonb_build_array(pg_temp.line('SERING-5', 50), pg_temp.line('COMP-10', 30)))).id;
insert into t (k, v) select 'P', (public.submit_pharmacy_request('00000000-0000-4000-8000-000000000101',
  pg_temp.svc('CONS'), 'Antibiothérapie', jsonb_build_array(pg_temp.line('CEFTRI-1G', 4)),
  p_patient_id => pg_temp.pat('TOSSOU'))).id;
select lives_ok($$select pg_temp.approve_serve((select v from t where k = 'G'))$$, 'dotation validée et remise');
select lives_ok($$select pg_temp.approve_serve((select v from t where k = 'P'))$$, 'demande du patient validée et remise');

-- Ce qui reste au service -----------------------------------------------------------------
select pg_temp.login('1008');
select is((select remaining from public.pharmacy_patient_items(pg_temp.pat('TOSSOU'), '00000000-0000-4000-8000-000000000101')),
          4::bigint, 'la sage-femme voit les 4 ceftriaxones remises pour la patiente');
select is((select array_agg(product_name::text || ':' || remaining order by product_name)
           from public.pharmacy_service_items(pg_temp.svc('CONS'))),
          array['Compresses stériles 10 x 10:30', 'Seringue 5 ml:50'], 'dotation du service de consultation');
select pg_temp.login('1002');
select throws_ok($$select * from public.pharmacy_service_items(pg_temp.svc('CONS'))$$, '42501', null,
                 'l''accueil ne voit pas la dotation');
select throws_ok($$select * from public.pharmacy_patient_items(pg_temp.pat('TOSSOU'), '00000000-0000-4000-8000-000000000101')$$,
                 '42501', null, 'ni les produits des patients');

-- Administration ----------------------------------------------------------------------------
select throws_ok($$select pg_temp.adm(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 1)$$, '42501', null,
                 'l''accueil n''enregistre pas d''administration');
select pg_temp.login('1008');
select throws_ok($$select pg_temp.adm(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 1, pg_temp.pat('ADJOVI'))$$,
                 '22023', 'Ce produit a été remis pour un autre patient.', 'jamais pour un autre patient');
select throws_ok($$select pg_temp.adm(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 5)$$,
                 '22023', 'Il ne reste que 4 de ce produit au service pour cette demande.', 'jamais plus que le reste');
select throws_ok($$select pg_temp.adm(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 0)$$,
                 '22023', null, 'quantité au moins 1');
select throws_ok($$select pg_temp.adm(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 1, null,
                                       now() + interval '1 hour')$$,
                 '22023', 'L''heure d''administration ne peut pas être dans le futur.', 'pas dans le futur');
select throws_ok($$select pg_temp.adm(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 1, null,
                                       now() - interval '1 day')$$,
                 '22023', 'À l''heure indiquée, la pharmacie n''avait remis que 0 de ce lot encore disponible(s) au service.',
                 'pas avant la remise');
insert into t (k, v) select 'A1', (pg_temp.adm(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 2)).id;
select is((select patient_id from public.pharmacy_administrations where id = (select v from t where k = 'A1')),
          pg_temp.pat('TOSSOU'), 'administration au patient de la demande');
select is((select administered_by from public.pharmacy_administrations where id = (select v from t where k = 'A1')),
          '00000000-0000-4000-8000-000000001008'::uuid, 'confirmée par la sage-femme');
select is(pg_temp.left_(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G')), 2::bigint, 'il en reste 2 au service');
select is(pg_temp.lot_qty('CEF-L1'), 116, 'l''administration ne touche pas le stock (déjà sorti à la remise)');
select is(pg_temp.mv_count(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G')), 1,
          'aucun mouvement de stock de plus');

-- Dotation : le patient est obligatoire et au choix.
select throws_ok($$select pg_temp.adm(pg_temp.item((select v from t where k = 'G'), 'SERING-5'), 1)$$,
                 '22023', 'Indiquez le patient à qui le produit a été administré.', 'dotation : patient obligatoire');
select throws_ok($$select public.record_pharmacy_administration(pg_temp.item((select v from t where k = 'G'), 'SERING-5'),
                     1, pg_temp.pat('ADJOVI'), p_encounter_id => gen_random_uuid())$$,
                 '22023', null, 'venue d''un autre patient refusée');
select pg_temp.login('1014');
select throws_ok($$select pg_temp.adm(pg_temp.item((select v from t where k = 'G'), 'SERING-5'), 1, pg_temp.pat('ADJOVI'))$$,
                 '42501', null, 'la laborantine demande des consommables mais n''enregistre pas d''administration');
select pg_temp.login('1005');
insert into t (k, v) select 'A2', (pg_temp.adm(pg_temp.item((select v from t where k = 'G'), 'SERING-5'), 5,
                                               pg_temp.pat('ADJOVI'))).id;
select is(pg_temp.left_(pg_temp.item((select v from t where k = 'G'), 'SERING-5')), 45::bigint,
          'le médecin utilise 5 seringues de la dotation pour un patient');
select is((select count(*)::int from public.pharmacy_administrations), 2,
          'il voit les administrations (soignant qui voit les patients)');
select is((select batch_id from public.pharmacy_administrations where id = (select v from t where k = 'A2')),
          pg_temp.lot('SER-L1'), 'le lot administré est gardé (rappel)');

-- Rejeu ------------------------------------------------------------------------------------
select pg_temp.login('1008');
insert into t (k, v) select 'A3', (public.record_pharmacy_administration(
  pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 1, p_request_id => '00000000-0000-4000-8000-00000000c001')).id;
select is((public.record_pharmacy_administration(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 1,
           p_request_id => '00000000-0000-4000-8000-00000000c001')).id,
          (select v from t where k = 'A3'), 'rejeu : la même administration, une seule fois');
select is(pg_temp.left_(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G')), 1::bigint, 'il en reste 1');

-- Saisie erronée ---------------------------------------------------------------------------
select pg_temp.login('1005');
select throws_ok(format($$select public.mark_pharmacy_administration_error(%L, 'x', %L)$$, (select v from t where k = 'A3'),
                        (select updated_at from public.pharmacy_administrations where id = (select v from t where k = 'A3'))),
                 '42501', null, 'seul l''auteur déclare sa saisie erronée');
select pg_temp.login('1008');
select throws_ok(format($$select public.mark_pharmacy_administration_error(%L, '', %L)$$, (select v from t where k = 'A3'),
                        (select updated_at from public.pharmacy_administrations where id = (select v from t where k = 'A3'))),
                 '22023', null, 'avec un motif');
select lives_ok(format($$select public.mark_pharmacy_administration_error(%L, 'Dose notée deux fois', %L)$$,
                       (select v from t where k = 'A3'),
                       (select updated_at from public.pharmacy_administrations where id = (select v from t where k = 'A3'))),
                'la sage-femme déclare sa saisie erronée');
select is(pg_temp.left_(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G')), 2::bigint,
          'la quantité redevient disponible au service');
select throws_ok(format($$select public.mark_pharmacy_administration_error(%L, 'x', %L)$$, (select v from t where k = 'A3'),
                        (select updated_at from public.pharmacy_administrations where id = (select v from t where k = 'A3'))),
                 '22023', null, 'une seule fois');

-- Retours ----------------------------------------------------------------------------------
select pg_temp.login('1008');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                     pg_temp.lot('COMP-L1'), 10, '00000000-0000-4000-8000-000000001003', true, true)$$,
                 '42501', null, 'seul le pharmacien enregistre un retour');
select pg_temp.login('1015');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                     pg_temp.lot('COMP-L1'), 10, '00000000-0000-4000-8000-000000001015', true, true)$$,
                 '22023', null, 'le pharmacien ne se rapporte pas les produits à lui-même');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                     pg_temp.lot('COMP-L1'), 10, '00000000-0000-4000-8000-000000001002', true, true)$$,
                 '22023', null, 'l''accueil ne rapporte pas de produits');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                     pg_temp.lot('COMP-L1'), 10, '00000000-0000-4000-8000-000000001003', true)$$,
                 '22023', 'Pour remettre en stock, attestez que les conditions de conservation ont été respectées.',
                 'remise en stock seulement si la conservation est attestée');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                     pg_temp.lot('COMP-L1'), 10, '00000000-0000-4000-8000-000000001003', false)$$,
                 '22023', 'Indiquez pourquoi le retour est refusé.', 'refus avec un motif');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                     pg_temp.lot('GANT-L1'), 10, '00000000-0000-4000-8000-000000001003', true, true)$$,
                 '22023', 'Ce lot n''a pas été remis pour cette demande.', 'seulement dans le lot d''origine');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                     pg_temp.lot('COMP-L1'), 31, '00000000-0000-4000-8000-000000001003', true, true)$$,
                 '22023', null, 'jamais plus que ce qui reste au service');
insert into t (k, v) select 'R1', (public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
  pg_temp.lot('COMP-L1'), 10, '00000000-0000-4000-8000-000000001003', true, true,
  p_request_id => '00000000-0000-4000-8000-00000000d001')).id;
select matches((select return_number from public.pharmacy_returns where id = (select v from t where k = 'R1')), '^RET',
               'numéro de retour RET');
select is(pg_temp.lot_qty('COMP-L1'), 580, 'retour accepté : 600 - 30 + 10 dans le lot d''origine');
select is((select movement_type::text || ':' || quantity from public.pharmacy_stock_movements
           where return_id = (select v from t where k = 'R1')), 'SERVICE_RETURN:10', 'mouvement de retour');
select ok((select m.unit_cost is not distinct from b.unit_cost from public.pharmacy_stock_movements m
           join public.pharmacy_batches b on b.id = m.batch_id where m.return_id = (select v from t where k = 'R1')),
          'le retour reprend le coût de la sortie');
select is(pg_temp.left_(pg_temp.item((select v from t where k = 'G'), 'COMP-10')), 20::bigint, 'il en reste 20 au service');
select is((public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
           pg_temp.lot('COMP-L1'), 10, '00000000-0000-4000-8000-000000001003', true, true,
           p_request_id => '00000000-0000-4000-8000-00000000d001')).id,
          (select v from t where k = 'R1'), 'rejeu du retour : une seule entrée en stock');
select is(pg_temp.lot_qty('COMP-L1'), 580, 'toujours 580 après le rejeu');

-- Refus : la ceftriaxone rapportée hors du froid n'est pas remise en stock.
insert into t (k, v) select 'R2', (public.record_pharmacy_return(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'),
  pg_temp.lot('CEF-L1'), 2, '00000000-0000-4000-8000-000000001008', false, false, 'Flacons ouverts')).id;
select is((select decision from public.pharmacy_returns where id = (select v from t where k = 'R2')), 'REJECTED',
          'retour refusé');
select is(pg_temp.lot_qty('CEF-L1'), 116, 'un retour refusé ne rentre pas en stock utilisable');
select is(pg_temp.mv_types((select v from t where k = 'R2')), 'DAMAGE:-2,SERVICE_RETURN:2',
          'il est tracé : rentré puis sorti en casse, à détruire');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                     pg_temp.lot('COMP-L1'), 10, '00000000-0000-4000-8000-000000001003', false, false, 'x',
                     p_request_id => '00000000-0000-4000-8000-00000000d001')$$,
                 '22023', null, 'rejeu avec une autre décision refusé');
select is(pg_temp.left_(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G')), 0::bigint,
          'et ne reste plus au service');
select pg_temp.login('1008');
select throws_ok($$select pg_temp.adm(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 1)$$,
                 '22023', null, 'plus rien à administrer après le retour');

-- Lot bloqué entre-temps : le retour ne peut pas rentrer en stock.
select pg_temp.login('1015');
select lives_ok($$select public.set_pharmacy_batch_status(pg_temp.lot('SER-L1'), 'QUARANTINE', 'Contrôle qualité',
                    (select updated_at from public.pharmacy_batches where batch_number = 'SER-L1'))$$,
                'le lot de seringues est mis en quarantaine');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'SERING-5'),
                     pg_temp.lot('SER-L1'), 5, '00000000-0000-4000-8000-000000001003', true, true)$$,
                 '22023', null, 'un lot bloqué ne reprend pas de retour en stock');

-- Produit retiré entre-temps : refus obligatoire.
reset role;
update public.pharmacy_products set status = 'WITHDRAWN', status_reason = 'Retrait du marché' where code = 'COMP-10';
set local role authenticated;
select pg_temp.login('1015');
select throws_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                     pg_temp.lot('COMP-L1'), 5, '00000000-0000-4000-8000-000000001003', true, true)$$,
                 '22023', 'Ce produit est suspendu ou retiré : le retour ne rentre pas en stock, refusez-le avec un motif.',
                 'un produit retiré ne rentre pas en stock');

-- Lecture ----------------------------------------------------------------------------------
select pg_temp.login('1002');
select is((select count(*)::int from public.pharmacy_administrations), 0, 'l''accueil ne voit aucune administration');
select is((select count(*)::int from public.pharmacy_returns), 0, 'ni aucun retour');
select pg_temp.login('1005');
select is((select count(*)::int from public.pharmacy_returns), 2, 'le demandeur voit les retours de ses demandes');
select pg_temp.login('1014');
select is((select count(*)::int from public.pharmacy_returns), 0, 'pas ceux des demandes des autres');
select pg_temp.login('1009');
select is((select count(*)::int from public.pharmacy_administrations), 3, 'le directeur financier suit les administrations');

-- Verrous en base ---------------------------------------------------------------------------
reset role;
select throws_ok($$update public.pharmacy_administrations set quantity = 1 where id = (select v from t where k = 'A1')$$,
                 '22023', null, 'une administration ne se modifie pas');
select throws_ok($$delete from public.pharmacy_administrations where id = (select v from t where k = 'A1')$$,
                 '22023', null, 'une administration ne s''efface pas');
select throws_ok($$update public.pharmacy_returns set quantity = 1 where id = (select v from t where k = 'R1')$$,
                 '22023', null, 'un retour ne se modifie pas');
select throws_ok($$insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id,
                     movement_type, quantity, performed_by)
                   select organization_id, facility_id, id, product_id, 'SERVICE_RETURN', 1,
                          '00000000-0000-4000-8000-000000001015'
                   from public.pharmacy_batches where batch_number = 'COMP-L1'$$,
                 '23514', null, 'un retour en stock vient toujours d''un retour enregistré');
set local role authenticated;
select pg_temp.login('1008');
select throws_ok($$insert into public.pharmacy_administrations (organization_id, facility_id, request_item_id, product_id,
                     patient_id, quantity, administered_at, administered_by)
                   values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
                           gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 1, now(),
                           '00000000-0000-4000-8000-000000001008')$$,
                 '42501', null, 'pas d''écriture directe');

select * from finish();
rollback;
