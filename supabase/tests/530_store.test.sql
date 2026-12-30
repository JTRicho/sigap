-- Magasin : droits, articles et seuils, entrées, demandes des services et de la pharmacie, remises,
-- contrôle du pharmacien (accepté, refusé), lots bloqués ou rappelés, pertes, lecture et verrous.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

create function pg_temp.cat(p text) returns uuid language sql security definer as $$
  select id from public.store_categories where code = p and organization_id = '00000000-0000-4000-8000-000000000001'
$$;
create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.uid(p int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p))::uuid $$;
-- Article par le début de son nom, ou par le code du produit de la pharmacie.
create function pg_temp.it(p text) returns uuid language sql security definer as $$
  select i.id from public.store_items i left join public.pharmacy_products p on p.id = i.product_id
  where i.name like $1 || '%' or p.code = $1 order by i.kind limit 1
$$;
create function pg_temp.svc(p text) returns uuid language sql security definer as $$
  select id from public.services where code = p and facility_id = pg_temp.fac()
$$;
create function pg_temp.sup() returns uuid language sql security definer as $$
  select id from public.pharmacy_suppliers where name like 'Grossiste Démo%'
$$;
create function pg_temp.stock(p text) returns bigint language sql security definer as $$
  select coalesce(sum(quantity_available), 0) from public.store_lots where item_id = pg_temp.it(p)
$$;
create function pg_temp.lot(p text) returns uuid language sql security definer as $$
  select id from public.store_lots where batch_number = p order by created_at limit 1
$$;
create function pg_temp.pharma(p text) returns integer language sql security definer as $$
  select quantity_available from public.pharmacy_batches where batch_number = p
$$;
create function pg_temp.ri(p_req uuid, p text) returns uuid language sql security definer as $$
  select id from public.store_request_items where store_request_id = p_req and item_id = pg_temp.it(p)
$$;
create function pg_temp.mv(p_h uuid, p_batch text) returns uuid language sql security definer as $$
  select m.id from public.store_movements m join public.store_lots l on l.id = m.lot_id
  where m.handover_id = p_h and l.batch_number = p_batch and m.movement_type = 'TRANSFER_PHARMACY'
$$;
create function pg_temp.d(p int) returns text language sql stable as $$ select to_char(current_date + p, 'DD/MM/YYYY') $$;
create function pg_temp.line(p text, q int, extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('item_id', pg_temp.it(p), 'quantity', q) || extra
$$;
create function pg_temp.ask(p_lines jsonb, p_dest text default 'SERVICE', p_key uuid default null) returns uuid language sql as $$
  select (public.submit_store_request(pg_temp.fac(), p_dest, 'Besoin du mois', p_lines,
                                      case when p_dest = 'SERVICE' then pg_temp.svc('CONS') end, 'NORMAL', p_key)).id
$$;
create function pg_temp.serve(p_req uuid, p text, q int, p_to int default null, p_key uuid default null) returns uuid language sql as $$
  select (public.serve_store_request(p_req, jsonb_build_array(jsonb_build_object('request_item_id', pg_temp.ri(p_req, p), 'quantity', q)),
                                     pg_temp.uid(p_to), p_key)).id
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
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
create function pg_temp.v(p text) returns uuid language sql as $$ select v from t where k = p $$;
grant execute on function pg_temp.v(text) to authenticated;

-- Droits ----------------------------------------------------------------------------------
select is((select array_agg(p.code::text order by p.code) from public.role_permissions rp join public.roles r on r.id = rp.role_id
           join public.permissions p on p.id = rp.permission_id where r.code = 'MAGASINIER'),
          array['hr.self', 'purchasing.request', 'store.issue', 'store.manage_catalog', 'store.manage_settings', 'store.manage_stock', 'store.receive', 'store.view'], 'droits du magasinier');
select is((select count(*)::int from public.role_permissions rp join public.permissions p on p.id = rp.permission_id where p.code = 'store.request'),
          21, 'tous les profils actifs demandent au magasin, sauf le magasinier');
select is((select count(*)::int from public.store_items where kind = 'MEDICAL'), (select count(*)::int from public.pharmacy_products),
          'chaque produit de la pharmacie est un article du magasin');

set local role authenticated;

-- Articles --------------------------------------------------------------------------------
select pg_temp.login('1022');
select lives_ok($$select public.save_store_item(null, 'gants de ménage', pg_temp.cat('ENT'), 'paire', 10, 50, p_facility_id => pg_temp.fac())$$, 'le magasinier crée une fourniture');
select is((select name::text from public.store_items where id = pg_temp.it('Gants de ménage')), 'Gants de ménage', 'majuscule en tête');
select throws_ok($$select public.save_store_item(null, 'GANTS de ménage', pg_temp.cat('ENT'), 'paire')$$, '23505', 'Un article porte déjà ce nom.', 'nom unique');
select throws_ok($$select public.save_store_item(null, 'x', pg_temp.cat('XXX'), 'paire')$$, '22023', null, 'catégorie connue');
select throws_ok($$select public.save_store_item(null, 'x', pg_temp.cat('AUT'), 'paire', 10, 10)$$, '22023', null, 'maximum au-dessus du seuil');
select throws_ok($$select public.save_store_item(null, 'x', pg_temp.cat('AUT'), 'paire', p_units_per_purchase_unit => 5)$$, '22023', null, 'conditionnement nommé');
select throws_ok($$select public.save_store_item(pg_temp.it('SERING-5'), 'x', pg_temp.cat('AUT'), 'paire')$$, '22023', null, 'un produit médical se modifie à la pharmacie');
select throws_ok($$select public.save_store_item(pg_temp.it('Gants'), 'Gants', pg_temp.cat('ENT'), 'paire', p_expected_updated_at => now() - interval '1 day')$$,
                 '40001', null, 'fiche modifiée entre-temps');
select throws_ok($$select public.save_store_item(pg_temp.it('Papier'), 'Papier A4', pg_temp.cat('BUR'), 'feuille',
                     p_expected_updated_at => (select updated_at from public.store_items where id = pg_temp.it('Papier')))$$,
                 '22023', null, 'l''unité d''un article déjà en stock ne change plus');
select lives_ok($$select public.save_store_item_rule(pg_temp.fac(), pg_temp.it('PARA-500'), true, 1000, null, null, 8000, null, null)$$, 'le seuil d''un produit médical se règle au magasin');
select pg_temp.login('1015');
select throws_ok($$select public.save_store_item(null, 'y', pg_temp.cat('AUT'), 'pièce')$$, '42501', null, 'le pharmacien ne tient pas les fournitures');
reset role;
update public.pharmacy_products set status = 'SUSPENDED', status_reason = 'Essai' where code = 'IBU-400';
select is((select status::text from public.store_items where id = pg_temp.it('IBU-400')), 'SUSPENDED', 'le magasin suit le statut du produit');
set local role authenticated;

-- Seuils ----------------------------------------------------------------------------------
select pg_temp.login('1022');
select ok((select alerts = '{CRITICAL}' from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Toner')), 'toner : seuil critique atteint');
select ok((select alerts = '{OUT_OF_STOCK}' from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Ampoule')), 'ampoules : rupture');
select ok((select alerts = '{}' from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Papier')), 'papier : au-dessus du seuil');
select ok((select alerts = '{}' from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('GENTA-80')),
          'un produit jamais tenu au magasin n''alerte pas');
select pg_temp.login('1005');
select throws_ok($$select * from public.store_stock(pg_temp.fac())$$, '42501', null, 'le médecin ne voit pas le stock du magasin');

-- Entrées ---------------------------------------------------------------------------------
select pg_temp.login('1022');
insert into t select 'R1', (public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(
    pg_temp.line('SERING-5', 600, jsonb_build_object('batch_number', 'mag-a', 'expiry_date', pg_temp.d(400), 'unit_cost', 50)),
    pg_temp.line('SERING-5', 500, jsonb_build_object('batch_number', 'MAG-B', 'expiry_date', pg_temp.d(200), 'unit_cost', 60)),
    jsonb_build_object('item_id', pg_temp.it('Papier'), 'packs', 4, 'pack_cost', 15001)),
  pg_temp.sup(), 'F-100', p_request_id => '00000000-0000-4000-8000-0000000000f1')).id;
select is((select receipt_number from public.store_receipts where id = pg_temp.v('R1')) ~ '^BEM-', true, 'numéro BEM');
select is(pg_temp.stock('SERING-5'), 1100::bigint, 'deux lots reçus');
select is(pg_temp.stock('Papier'), 65::bigint, '4 cartons de 5 ramettes');
select is((select unit_cost from public.store_lots where receipt_id = pg_temp.v('R1') and line_no = 3), 3000.2, 'coût ramené à l''unité');
select is((public.record_store_receipt(pg_temp.fac(), 'DELIVERY', '[]', p_request_id => '00000000-0000-4000-8000-0000000000f1')).id, pg_temp.v('R1'), 'rejeu sans doublon');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(pg_temp.line('Papier', 1)), pg_temp.sup())$$,
                 '22023', null, 'pièce obligatoire');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(pg_temp.line('SERING-5', 1)), pg_temp.sup(), 'F')$$,
                 '22023', 'Ligne 1 (Seringue 5 ml) : numéro de lot obligatoire.', 'lot obligatoire pour un produit médical');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(pg_temp.line('SERING-5', 1,
                     jsonb_build_object('batch_number', 'P', 'expiry_date', pg_temp.d(-1)))), pg_temp.sup(), 'F')$$, '22023', null, 'lot périmé refusé');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(pg_temp.line('SERING-5', 1,
                     jsonb_build_object('batch_number', 'MAG-A', 'expiry_date', pg_temp.d(300)))), pg_temp.sup(), 'F')$$, '22023', null, 'une seule péremption par lot');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(pg_temp.line('SERING-5', 1,
                     jsonb_build_object('batch_number', 'P', 'expiry_date', pg_temp.d(100)))),
                     (select id from public.pharmacy_suppliers where name like 'Centrale%'), 'F')$$, '22023', null, 'fournisseur de santé agréé');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'OPENING', jsonb_build_array(pg_temp.line('SERING-5', 1,
                     jsonb_build_object('batch_number', 'P', 'expiry_date', pg_temp.d(100)))))$$, '22023',
                 'Ligne 1 (Seringue 5 ml) : pour un produit médical, indiquez le fournisseur agréé qui l''a livré.', 'stock de départ médical : fournisseur d''origine');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'OPENING', jsonb_build_array(pg_temp.line('Papier', 1, '{"batch_number":"x"}')))$$,
                 '22023', null, 'pas de lot sur une fourniture');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'OPENING', jsonb_build_array(pg_temp.line('IBU-400', 1)))$$, '22023', null, 'article suspendu');
insert into t select 'R2', (public.record_store_receipt(pg_temp.fac(), 'OPENING', jsonb_build_array(pg_temp.line('Gants', 30)))).id;
select throws_ok($$select public.cancel_store_receipt(pg_temp.v('R2'), ' ')$$, '22023', null, 'motif d''annulation');
select lives_ok($$select public.cancel_store_receipt(pg_temp.v('R2'), 'Saisie en double')$$, 'entrée annulée');
select is(pg_temp.stock('Gants'), 0::bigint, 'le stock repart');
select throws_ok($$select public.cancel_store_receipt(pg_temp.v('R2'), 'x')$$, '22023', 'Cette entrée est déjà annulée.', 'une seule fois');
select pg_temp.login('1020');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'OPENING', jsonb_build_array(pg_temp.line('Papier', 1)))$$, '42501', null, 'l''acheteur ne reçoit pas');

-- Demande d'un service ---------------------------------------------------------------------
select pg_temp.login('1005');
select is((select quantity_available from public.store_availability(pg_temp.fac(), 'SERVICE') where item_id = pg_temp.it('Papier')), 65::bigint, 'disponible vu par le service');
select is((select count(*)::int from public.store_availability(pg_temp.fac(), 'SERVICE') where item_id = pg_temp.it('SERING-5')), 0, 'pas de produit médical pour un service');
select throws_ok($$select pg_temp.ask(jsonb_build_array(pg_temp.line('SERING-5', 1)))$$, '22023',
                 'Ligne 1 (Seringue 5 ml) : un produit médical se demande à la pharmacie, pas au magasin.', 'les produits médicaux passent par la pharmacie');
select throws_ok($$select pg_temp.ask(jsonb_build_array(pg_temp.line('Papier', 1), pg_temp.line('Papier', 2)))$$, '22023', null, 'un article une fois');
select throws_ok($$select pg_temp.ask('[{"quantity": 2}]')$$, '22023', null, 'article choisi ou décrit');
select throws_ok($$select pg_temp.ask(jsonb_build_array(pg_temp.line('Papier', 0)))$$, '22023', null, 'quantité positive');
select throws_ok($$select pg_temp.ask(jsonb_build_array(pg_temp.line('SERING-5', 1)), 'PHARMACY')$$, '42501', null, 'seule la pharmacie fait son réassort');
insert into t select 'D1', pg_temp.ask(jsonb_build_array(pg_temp.line('Papier', 50), '{"description": "horloge murale", "quantity": 1}'::jsonb), p_key => '00000000-0000-4000-8000-0000000000d1');
select is(pg_temp.ask('[]', p_key => '00000000-0000-4000-8000-0000000000d1'), pg_temp.v('D1'), 'rejeu sans doublon');
select is((select array_agg(description::text order by line_no) from public.store_request_items where store_request_id = pg_temp.v('D1')),
          array['Papier A4, ramette de 500 feuilles', 'Horloge murale'], 'article du stock et article décrit');
select throws_ok($$select pg_temp.serve(pg_temp.v('D1'), 'Papier', 1, 16)$$, '42501', null, 'le demandeur ne se sert pas');
select pg_temp.login('1016');
select is((select count(*)::int from public.store_requests), 0, 'l''infirmier ne voit pas la demande du médecin');

select pg_temp.login('1022');
select is((select quantity_awaited from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Papier')), 50::bigint, 'quantité attendue');
select ok((select count(*) > 10 and bool_and(user_id <> pg_temp.uid(22)) from public.store_receivers(pg_temp.fac())), 'personnes qui peuvent recevoir');
select throws_ok($$select pg_temp.serve(pg_temp.v('D1'), 'Papier', 10)$$, '22023', 'Indiquez la personne du service qui reçoit les articles.', 'receveur obligatoire');
select throws_ok($$select pg_temp.serve(pg_temp.v('D1'), 'Papier', 10, 22)$$, '22023', null, 'le magasinier ne reçoit pas lui-même');
select throws_ok($$select pg_temp.serve(pg_temp.v('D1'), 'Papier', 51, 5)$$, '22023', null, 'pas plus que demandé');
insert into t select 'H1', pg_temp.serve(pg_temp.v('D1'), 'Papier', 47, 5, '00000000-0000-4000-8000-0000000000e1');
select is(pg_temp.serve(pg_temp.v('D1'), 'Papier', 47, 5, '00000000-0000-4000-8000-0000000000e1'), pg_temp.v('H1'), 'rejeu de la remise');
select throws_ok($$select pg_temp.serve(pg_temp.v('D1'), 'Papier', 2, 5, '00000000-0000-4000-8000-0000000000e1')$$, '22023', null, 'rejeu avec une autre quantité');
select throws_ok($$select pg_temp.serve(pg_temp.v('D1'), 'Papier', 47, 16, '00000000-0000-4000-8000-0000000000e1')$$, '22023', null, 'rejeu avec une autre personne');
select is(pg_temp.stock('Papier'), 18::bigint, 'le stock baisse une fois');
select is((select array_agg(-m.quantity order by l.created_at, l.id) from public.store_movements m join public.store_lots l on l.id = m.lot_id
           where m.handover_id = pg_temp.v('H1')), array[45, 2], 'le plus ancien lot sort le premier');
select ok((select alerts = '{CRITICAL}' from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Papier')), 'le seuil est atteint après la remise');
select is((select status::text from public.store_requests where id = pg_temp.v('D1')), 'PARTIALLY_SERVED', 'demande servie en partie');
select is((select status::text from public.store_handovers where id = pg_temp.v('H1')), 'RECEIVED', 'remise au service : reçue');
select throws_ok($$select public.cancel_store_receipt(pg_temp.v('R1'), 'x')$$, '22023', null, 'une entrée entamée ne s''annule plus');
select throws_ok($$select public.end_store_request(pg_temp.v('D1'), null)$$, '22023', null, 'motif de clôture');
select is((public.end_store_request(pg_temp.v('D1'), 'Horloge à acheter')).status::text, 'CLOSED', 'reliquat clos');
select throws_ok($$select pg_temp.serve(pg_temp.v('D1'), 'Papier', 1, 5)$$, '22023', 'Cette demande n''est pas à servir.', 'une demande close ne se sert plus');
select pg_temp.login('1005');
select is((select count(*)::int from public.store_handover_lines(pg_temp.v('H1'))), 2, 'le demandeur lit sa remise');
insert into t select 'D2', pg_temp.ask(jsonb_build_array(pg_temp.line('Toner', 1)));
select is((public.end_store_request(pg_temp.v('D2'), 'Plus besoin')).status::text, 'CANCELLED', 'le demandeur retire sa demande');
insert into t select 'D3', pg_temp.ask(jsonb_build_array(pg_temp.line('Toner', 5)));
select pg_temp.login('1022');
select throws_ok($$select pg_temp.serve(pg_temp.v('D3'), 'Toner', 5, 5)$$, '22023', 'Toner noir pour imprimante : il n''en reste que 3 au magasin (unité : pièce).', 'stock insuffisant');
select is((public.end_store_request(pg_temp.v('D3'), 'Rupture')).status::text, 'REFUSED', 'demande non servie');
select pg_temp.login('1016');
select throws_ok($$select public.end_store_request(pg_temp.v('D3'), 'x')$$, '42501', null, 'un tiers ne clôt pas une demande');

-- Réassort de la pharmacie -------------------------------------------------------------------
select pg_temp.login('1015');
select throws_ok($$select pg_temp.ask(jsonb_build_array(pg_temp.line('Papier', 1)), 'PHARMACY')$$, '22023', null, 'pas de fourniture dans un réassort');
insert into t select 'P1', pg_temp.ask(jsonb_build_array(pg_temp.line('SERING-5', 700)), 'PHARMACY');
select pg_temp.login('1022');
select throws_ok($$select pg_temp.serve(pg_temp.v('P1'), 'SERING-5', 700, 15)$$, '22023', null, 'la pharmacie confirme elle-même');
insert into t select 'H2', pg_temp.serve(pg_temp.v('P1'), 'SERING-5', 700);
select is(pg_temp.stock('SERING-5'), 400::bigint, 'sorti du magasin');
select is((select status::text from public.store_handovers where id = pg_temp.v('H2')), 'IN_TRANSIT', 'en route');
select is(pg_temp.pharma('MAG-B'), null, 'pas encore en stock à la pharmacie');
select throws_ok($$select public.receive_store_transfer(pg_temp.v('H2'), '[]')$$, '42501', null, 'le magasinier ne confirme pas à la place de la pharmacie');
select pg_temp.login('1015');
select is((select array_agg(batch_number::text || ' ' || quantity) from public.store_handover_lines(pg_temp.v('H2'))), array['MAG-B 500', 'MAG-A 200'],
          'le lot qui périme le premier part le premier');
select is((select count(*)::int from public.store_lots), 0, 'le pharmacien ne lit pas les coûts du magasin');
select throws_ok($$select public.receive_store_transfer(pg_temp.v('H2'), jsonb_build_array(jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H2'), 'MAG-B'), 'accepted', 500)))$$,
                 '22023', 'Contrôlez chaque ligne de l''envoi avant de confirmer.', 'chaque ligne est contrôlée');
select throws_ok($$select public.receive_store_transfer(pg_temp.v('H2'), jsonb_build_array(
                     jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H2'), 'MAG-B'), 'accepted', 500),
                     jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H2'), 'MAG-B'), 'accepted', 500)))$$, '22023', null, 'une ligne en double ne remplace pas l''autre');
select throws_ok($$select public.receive_store_transfer(pg_temp.v('H2'), jsonb_build_array(
                     jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H2'), 'MAG-B'), 'accepted', 450),
                     jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H2'), 'MAG-A'), 'accepted', 200)))$$, '22023', null, 'motif de refus');
select lives_ok($$select public.receive_store_transfer(pg_temp.v('H2'), jsonb_build_array(
                    jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H2'), 'MAG-B'), 'accepted', 450, 'reason', 'Envoyé en trop', 'outcome', 'RETURNED'),
                    jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H2'), 'MAG-A'), 'accepted', 200, 'quarantine', true)))$$, 'envoi contrôlé');
select is(pg_temp.pharma('MAG-B'), 450, 'l''accepté est en stock à la pharmacie');
select is((select status::text from public.pharmacy_batches where batch_number = 'MAG-A'), 'QUARANTINE', 'quarantaine demandée');
select is((select unit_cost from public.pharmacy_batches where batch_number = 'MAG-B'), 60.0000, 'le coût suit le lot');
select is(pg_temp.stock('SERING-5'), 450::bigint, 'le refusé revient au magasin');
select is((select status::text from public.store_requests where id = pg_temp.v('P1')), 'PARTIALLY_SERVED', 'le refusé reste à servir');
select is((select count(*)::int from public.pharmacy_receipts where store_handover_id = pg_temp.v('H2')), 1, 'une réception REC par fournisseur');
select throws_ok($$select public.cancel_pharmacy_receipt((select id from public.pharmacy_receipts where store_handover_id = pg_temp.v('H2')), 'x')$$,
                 '22023', null, 'une réception du magasin ne s''annule pas');
select throws_ok($$select public.receive_store_transfer(pg_temp.v('H2'), '[]')$$, '22023', 'Cet envoi est déjà reçu.', 'une seule réception');

-- Lots bloqués, rappelés, pertes ---------------------------------------------------------------
select pg_temp.login('1022');
select lives_ok($$select public.hold_store_lot(pg_temp.lot('MAG-B'), 'BLOCKED', 'Cartons mouillés')$$, 'lot bloqué');
select is((select quantity_blocked from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('SERING-5')), 50::bigint, 'quantité bloquée');
insert into t select 'H3', pg_temp.serve(pg_temp.v('P1'), 'SERING-5', 50);
select is((select batch_number::text from public.store_handover_lines(pg_temp.v('H3'))), 'MAG-A', 'un lot bloqué ne sort pas');
reset role;
select set_config('sigap.pharmacy_batch_status', (select id::text from public.pharmacy_batches where batch_number = 'MAG-A'), true);
update public.pharmacy_batches set status = 'RECALLED', status_reason = 'Avis du fabricant' where batch_number = 'MAG-A';
set local role authenticated;
select pg_temp.login('1022');
select is((select quantity_available from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('SERING-5')), 0::bigint, 'un rappel à la pharmacie bloque aussi le magasin');
select pg_temp.login('1015');
select throws_ok($$select public.receive_store_transfer(pg_temp.v('H3'), jsonb_build_array(jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H3'), 'MAG-A'), 'accepted', 50)))$$,
                 '22023', null, 'un lot rappelé en route se refuse');
select lives_ok($$select public.receive_store_transfer(pg_temp.v('H3'), jsonb_build_array(jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H3'), 'MAG-A'), 'accepted', 0, 'reason', 'Lot rappelé', 'outcome', 'RETURNED')))$$,
                'tout refuser reste possible');
select pg_temp.login('1022');
select throws_ok($$select public.record_store_exit(pg_temp.lot('MAG-B'), 'LOSS', 10)$$, '22023', null, 'motif de perte');
select throws_ok($$select public.record_store_exit(pg_temp.lot('MAG-B'), 'EXPIRY', 10)$$, '22023', null, 'lot pas périmé');
select throws_ok($$select public.record_store_exit(pg_temp.lot('MAG-B'), 'DAMAGE', 51, 'x')$$, '22023', null, 'pas plus que le lot');
select lives_ok($$select public.record_store_exit(pg_temp.lot('MAG-B'), 'DAMAGE', 50, 'Cartons mouillés')$$, 'casse d''un lot bloqué');
select pg_temp.login('1015');
select throws_ok($$select public.hold_store_lot(pg_temp.lot('MAG-A'), 'BLOCKED', 'x')$$, '42501', null, 'le pharmacien ne gère pas le stock du magasin');

-- Erreurs rattrapées ---------------------------------------------------------------------------
select pg_temp.login('1005');
insert into t select 'D4', pg_temp.ask(jsonb_build_array(pg_temp.line('Toner', 2), '{"description": "multiprise", "quantity": 3, "unit_label": "boîte", "note": "avec interrupteur"}'::jsonb));
select pg_temp.login('1022');
insert into t select 'H4', pg_temp.serve(pg_temp.v('D4'), 'Toner', 2, 16);
select pg_temp.login('1016');
select is((select count(*)::int from public.store_handovers), 1, 'le receveur désigné voit la remise à son nom');
select is((select sum(quantity)::int from public.store_handover_lines(pg_temp.v('H4'))), 2, 'et ce qu''il aurait reçu');
select throws_ok($$select public.cancel_store_handover(pg_temp.v('H4'), 'x')$$, '42501', null, 'mais ne l''annule pas');
select pg_temp.login('1005');
select throws_ok($$select public.cancel_store_handover(pg_temp.v('H4'), 'x')$$, '42501', null, 'le demandeur non plus');
select pg_temp.login('1022');
select throws_ok($$select public.cancel_store_handover(pg_temp.v('H4'), ' ')$$, '22023', null, 'motif d''annulation d''une remise');
select is((public.cancel_store_handover(pg_temp.v('H4'), 'Mauvaise personne')).status::text, 'CANCELLED', 'remise annulée');
select is(pg_temp.stock('Toner'), 3::bigint, 'tout est revenu dans les lots');
select is((select status::text from public.store_requests where id = pg_temp.v('D4')), 'SUBMITTED', 'la demande est de nouveau à servir');
select throws_ok($$select public.cancel_store_handover(pg_temp.v('H4'), 'x')$$, '22023', 'Cette remise est déjà annulée.', 'une seule annulation');
select throws_ok($$select public.link_store_request_item((select id from public.store_request_items where store_request_id = pg_temp.v('D4') and item_id is null),
                     pg_temp.it('SERING-5'), 3)$$, '22023', null, 'pas un produit médical');
select throws_ok($$select public.link_store_request_item((select id from public.store_request_items where store_request_id = pg_temp.v('D4') and item_id is null),
                     pg_temp.it('Toner'), 3)$$, '22023', null, 'pas un article déjà demandé');
select public.save_store_item(null, 'Multiprise 5 prises', pg_temp.cat('INF'), 'pièce', 2, p_facility_id => pg_temp.fac());
insert into t select 'L4', (public.link_store_request_item((select id from public.store_request_items where store_request_id = pg_temp.v('D4') and item_id is null),
                                                           pg_temp.it('Multiprise'), 6)).id;
select is((select row(description, unit_label, quantity_requested, note)::text from public.store_request_items where id = pg_temp.v('L4')),
          '("Multiprise 5 prises",pièce,6,"Demandé : Multiprise, 3 boîte · avec interrupteur")', 'l''article décrit est rattaché à sa fiche');
select throws_ok($$select public.link_store_request_item(pg_temp.v('L4'), pg_temp.it('Papier'), 1)$$, '40001', null, 'une seule fois');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(pg_temp.line('Multiprise', 6)), pg_temp.sup(), 'f-100')$$,
                 '22023', null, 'la même livraison n''entre pas deux fois');
select public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(pg_temp.line('Multiprise', 6, jsonb_build_object('expiry_date', pg_temp.d(500)))), pg_temp.sup(), 'F-100', 'BL-2');
select is((select next_expiry from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Multiprise')), current_date + 500, 'péremption d''une fourniture');
insert into t select 'H5', pg_temp.serve(pg_temp.v('D4'), 'Multiprise', 6, 5);
select is(pg_temp.stock('Multiprise'), 0::bigint, 'l''article rattaché se remet');
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'OPENING', jsonb_build_array(pg_temp.line('Multiprise', 6)))$$, '22023', null, 'pas de stock de départ après coup');
insert into t select 'X1', (public.record_store_exit((select id from public.store_lots where item_id = pg_temp.it('Toner') and quantity_available > 0 limit 1), 'LOSS', 1, 'Introuvable')).id;
select is(pg_temp.stock('Toner'), 2::bigint, 'perte');
select lives_ok($$select public.cancel_store_exit(pg_temp.v('X1'), 'Retrouvé')$$, 'perte annulée');
select is(pg_temp.stock('Toner'), 3::bigint, 'le stock revient');
select throws_ok($$select public.cancel_store_exit(pg_temp.v('X1'), 'x')$$, '22023', 'Cette sortie est déjà annulée.', 'une seule fois');

-- Stock de départ médical, lot corrigé, bloqué en route, refus abîmé ou manquant
insert into t select 'R5', (public.record_store_receipt(pg_temp.fac(), 'OPENING', jsonb_build_array(
    pg_temp.line('GENTA-80', 100, jsonb_build_object('batch_number', 'GEN-X', 'expiry_date', pg_temp.d(300)))), pg_temp.sup())).id;
select pg_temp.login('1015');
insert into t select 'P2', pg_temp.ask(jsonb_build_array(pg_temp.line('GENTA-80', 60)), 'PHARMACY');
select pg_temp.login('1022');
insert into t select 'H6', pg_temp.serve(pg_temp.v('P2'), 'GENTA-80', 60);
select public.hold_store_lot(pg_temp.lot('GEN-X'), 'BLOCKED', 'Rappel du fabricant');
select pg_temp.login('1015');
select ok((select not usable from public.store_handover_lines(pg_temp.v('H6'))), 'le pharmacien voit le lot bloqué');
select throws_ok($$select public.receive_store_transfer(pg_temp.v('H6'), jsonb_build_array(jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H6'), 'GEN-X'), 'accepted', 60)))$$,
                 '22023', null, 'un lot bloqué en route n''entre pas à la pharmacie');
select pg_temp.login('1022');
select throws_ok($$select public.release_store_lot((select id from public.store_lot_holds where ended_at is null and lot_id = pg_temp.lot('GEN-X')), 'Vérifié')$$,
                 '42501', 'Un lot médical est remis en stock par le pharmacien.', 'le magasinier ne débloque pas un lot médical');
insert into t select 'B1', id from public.store_lot_holds where ended_at is null and lot_id = pg_temp.lot('GEN-X');
select pg_temp.login('1015');
select lives_ok($$select public.release_store_lot(pg_temp.v('B1'), 'Vérifié avec le fabricant')$$, 'le pharmacien le remet en stock');
select pg_temp.login('1022');
select throws_ok($$select public.correct_store_lot(pg_temp.lot('GEN-X'), 'gen-1', pg_temp.d(320), 'x')$$, '22023',
                 'Ce lot est en route vers la pharmacie : annulez l''envoi, ou attendez son contrôle.', 'un lot en route ne change pas');
select is((public.cancel_store_handover(pg_temp.v('H6'), 'Reprise')).status::text, 'CANCELLED', 'un envoi pas encore contrôlé se reprend');
select throws_ok($$select public.correct_store_lot(pg_temp.lot('GEN-X'), 'GEN-X', pg_temp.d(-3), 'x')$$, '22023', null, 'une correction ne périme pas un lot');
select lives_ok($$select public.correct_store_lot(pg_temp.lot('GEN-X'), 'gen-1', pg_temp.d(320), 'Mal recopié')$$, 'lot corrigé');
select is((select expiry_date from public.store_lots where id = pg_temp.lot('GEN-1')), current_date + 320, 'numéro et péremption corrigés');
insert into t select 'H7', pg_temp.serve(pg_temp.v('P2'), 'GENTA-80', 60);
select pg_temp.login('1015');
select throws_ok($$select public.receive_store_transfer(pg_temp.v('H6'), '[]')$$, '22023', 'Le magasin a annulé cet envoi.', 'un envoi annulé ne se reçoit pas');
select throws_ok($$select public.receive_store_transfer(pg_temp.v('H7'), jsonb_build_array(jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H7'), 'GEN-1'), 'accepted', 50, 'reason', 'Compté 50')))$$,
                 '22023', null, 'abîmé, manquant ou rendu');
select lives_ok($$select public.receive_store_transfer(pg_temp.v('H7'), jsonb_build_array(jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H7'), 'GEN-1'), 'accepted', 50, 'reason', 'Compté 50', 'outcome', 'MISSING')))$$,
                'dix manquants à l''arrivée');
select is(pg_temp.stock('GENTA-80'), 40::bigint, 'le manquant ne revient pas en stock');
select is((select (-sum(quantity))::int from public.store_movements where movement_type = 'LOSS' and item_id = pg_temp.it('GENTA-80')), null, 'le pharmacien ne lit pas les mouvements');
select pg_temp.login('1022');
select is((select (-sum(quantity))::int from public.store_movements where movement_type = 'LOSS' and item_id = pg_temp.it('GENTA-80')), 10, 'il est noté en perte');
select throws_ok($$select public.cancel_store_handover(pg_temp.v('H7'), 'x')$$, '22023', null, 'un envoi contrôlé ne s''annule plus');
select throws_ok($$select public.correct_store_lot(pg_temp.lot('GEN-1'), 'GEN-9', pg_temp.d(320), 'x')$$, '22023', null, 'la pharmacie a ce lot : c''est elle qui corrige');
select pg_temp.login('1015');
select lives_ok($$select public.correct_pharmacy_batch((select id from public.pharmacy_batches where batch_number = 'GEN-1'), 'GEN-2', pg_temp.d(330), 'Relu sur la boîte',
                    (select updated_at from public.pharmacy_batches where batch_number = 'GEN-1'))$$, 'correction à la pharmacie');
select pg_temp.login('1022');
select is((select batch_number || ' ' || (expiry_date - current_date) from public.store_lots where id = pg_temp.lot('GEN-2')), 'GEN-2 330', 'le magasin suit');

-- Relecture : le lot de la pharmacie et ceux du magasin ne se mélangent pas
insert into t select 'R6', (public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(
    pg_temp.line('GENTA-80', 20, jsonb_build_object('batch_number', 'GEN-2', 'expiry_date', pg_temp.d(330))),
    pg_temp.line('GENTA-80', 30, jsonb_build_object('batch_number', 'GEN-3', 'expiry_date', pg_temp.d(200)))), pg_temp.sup(), 'F-200')).id;
select pg_temp.login('1015');
select throws_ok($$select public.record_pharmacy_receipt(pg_temp.fac(), pg_temp.sup(), jsonb_build_array(jsonb_build_object('product_id',
                     (select product_id from public.store_items where id = pg_temp.it('GENTA-80')), 'quantity', 5, 'batch_number', 'GEN-8', 'expiry_date', pg_temp.d(400))), 'f-200')$$,
                 '22023', null, 'une livraison entrée au magasin n''entre pas aussi à la pharmacie');
select throws_ok($$select public.correct_pharmacy_batch((select id from public.pharmacy_batches where batch_number = 'GEN-2'), 'GEN-3', pg_temp.d(330), 'x',
                     (select updated_at from public.pharmacy_batches where batch_number = 'GEN-2'))$$, '22023', null, 'pas deux dates pour un même numéro');
select pg_temp.login('1022');
select lives_ok($$select public.correct_store_lot((select id from public.store_lots where receipt_id = pg_temp.v('R6') and batch_number = 'GEN-2'), 'GEN-7', pg_temp.d(500), 'Autre boîte')$$,
                'une entrée mal numérotée se corrige même si la pharmacie a le vrai lot');
select is((select string_agg(batch_number, ',' order by batch_number) from public.store_lots where item_id = pg_temp.it('GENTA-80')), 'GEN-2,GEN-3,GEN-7', 'elle seule change');
select pg_temp.login('1015');
select public.correct_pharmacy_batch((select id from public.pharmacy_batches where batch_number = 'GEN-2'), 'GEN-2', pg_temp.d(340), 'x',
                                     (select updated_at from public.pharmacy_batches where batch_number = 'GEN-2'));
select pg_temp.login('1022');
select is((select string_agg((expiry_date - current_date)::text, ',' order by batch_number) from public.store_lots where item_id = pg_temp.it('GENTA-80')),
          '340,200,500', 'une date corrigée à la pharmacie ne touche que ce numéro');
reset role;
select set_config('sigap.pharmacy_batch_reset', (select id::text from public.pharmacy_batches where batch_number = 'GEN-2'), true);
select set_config('sigap.store_lot_correction', 'on', true);
update public.store_lots set expiry_date = current_date - 2 where batch_number = 'GEN-3';
select set_config('sigap.store_lot_correction', '', true), set_config('sigap.pharmacy_batch_reset', '', true);
set local role authenticated;
select pg_temp.login('1022');
select throws_ok($$select public.correct_store_lot(pg_temp.lot('GEN-3'), 'GEN-3', pg_temp.d(700), 'x')$$, '22023', null, 'un lot périmé ne redevient pas utilisable');

-- Casse constatée par la pharmacie, remise annulée après clôture
select pg_temp.login('1015');
insert into t select 'P3', pg_temp.ask(jsonb_build_array(pg_temp.line('GENTA-80', 20)), 'PHARMACY');
select pg_temp.login('1022');
insert into t select 'H8', pg_temp.serve(pg_temp.v('P3'), 'GENTA-80', 20);
select pg_temp.login('1015');
select public.receive_store_transfer(pg_temp.v('H8'), (select jsonb_agg(jsonb_build_object('movement_id', movement_id, 'accepted', 0, 'reason', 'Flacons cassés', 'outcome', 'DAMAGED'))
                                                       from public.store_handover_lines(pg_temp.v('H8'))));
select pg_temp.login('1022');
select throws_ok($$select public.cancel_store_exit((select id from public.store_movements where movement_type = 'DAMAGE' and handover_id = pg_temp.v('H8') limit 1), 'x')$$,
                 '22023', null, 'le magasin n''annule pas la casse constatée par la pharmacie');
select lives_ok($$select public.cancel_store_exit((select id from public.store_movements where movement_type = 'LOSS' and handover_id = pg_temp.v('H7')), 'Carton retrouvé')$$,
                'un manquant retrouvé revient');
select pg_temp.login('1005');
insert into t select 'D6', pg_temp.ask(jsonb_build_array(pg_temp.line('Toner', 3)));
select pg_temp.login('1022');
insert into t select 'H9', pg_temp.serve(pg_temp.v('D6'), 'Toner', 1, 16, '00000000-0000-4000-8000-00000000d601');
select public.end_store_request(pg_temp.v('D6'), 'Rupture');
select public.cancel_store_handover(pg_temp.v('H9'), 'Pas remis');
select is((select status::text from public.store_requests where id = pg_temp.v('D6')), 'SUBMITTED', 'close par le magasin, la demande redevient à servir');
select throws_ok($$select pg_temp.serve(pg_temp.v('D6'), 'Toner', 1, 16, '00000000-0000-4000-8000-00000000d601')$$, '40001', null, 'une remise annulée ne se rejoue pas');

-- Cumul de rôles : ni annuler ce qu'on a reçu, ni compléter sa propre demande
select pg_temp.login('1005');
insert into t select 'D7', pg_temp.ask(jsonb_build_array(pg_temp.line('Toner', 1), '{"description": "agrafeuse", "quantity": 1, "unit_label": "pièce"}'::jsonb));
select pg_temp.login('1022');
insert into t select 'H10', pg_temp.serve(pg_temp.v('D7'), 'Toner', 1, 16);
reset role;
insert into public.user_roles (user_id, role_id, facility_id)
select pg_temp.uid(x), (select id from public.roles where code = 'MAGASINIER'), pg_temp.fac()
from unnest(array[5, 16]) x;
set local role authenticated;
select pg_temp.login('1016');
select throws_ok($$select public.cancel_store_handover(pg_temp.v('H10'), 'x')$$, '42501', 'Vous avez demandé ou reçu ces articles : une autre personne annule cette remise.', 'celui qui a reçu n''annule pas');
select pg_temp.login('1005');
select throws_ok($$select public.link_store_request_item((select id from public.store_request_items where store_request_id = pg_temp.v('D7') and item_id is null), pg_temp.it('Papier'), 9)$$,
                 '42501', 'Vous ne pouvez pas servir votre propre demande.', 'ni le demandeur ne rattache');
select pg_temp.login('1022');

select is((select count(*)::int from public.store_lot_states(pg_temp.fac()) where item_id = pg_temp.it('SERING-5') and state = 'RECALLED'), 1, 'lot rappelé signalé');
select ok((select count(*) > 0 from public.store_suppliers(pg_temp.fac())), 'fournisseurs vus du magasin');
select is((select count(*)::int from public.pharmacy_suppliers), 0, 'pas leurs coordonnées');

-- Tableaux de bord --------------------------------------------------------------------------
select pg_temp.login('1022');
select is(public.dashboard(pg_temp.fac()) ->> 'role', 'MAGASINIER', 'le magasinier a son tableau de bord');
select is((select (x ->> 'value')::int from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'tasks') x where x ->> 'key' = 'store_at_critical'),
          (select count(*)::int from public.store_stock(pg_temp.fac()) where 'CRITICAL' = any (alerts)), 'articles au seuil critique');
select is(public.dashboard(pg_temp.fac()) #>> '{chart,points,0,label}', 'Consultations', 'sorties par service');

-- Verrous ------------------------------------------------------------------------------------
select throws_ok($$update public.store_lots set quantity_available = 9$$, '42501', null, 'aucune écriture directe');
reset role;
select throws_ok($$update public.store_lots set quantity_available = 9 where batch_number = 'MAG-A'$$, '22023', null, 'le solde est la somme des mouvements');
select throws_ok($$delete from public.store_movements$$, '22023', null, 'un mouvement ne s''efface pas');
select throws_ok($$update public.store_movements set quantity = 1$$, '22023', null, 'un mouvement ne se modifie pas');
select throws_ok($$update public.store_requests set requested_by = pg_temp.uid(1)$$, '22023', null, 'le demandeur ne change pas');
select throws_ok($$update public.store_handovers set handed_by = pg_temp.uid(1)$$, '22023', null, 'une remise ne se modifie pas');
select throws_ok($$truncate public.store_movements$$, '22023', null, 'pas d''effacement en masse');
select is((select count(*)::int from public.store_lots l where l.quantity_available <> (select sum(quantity) from public.store_movements m where m.lot_id = l.id)),
          0, 'tous les soldes tombent juste');

select * from finish();
rollback;
