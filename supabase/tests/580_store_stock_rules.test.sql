-- Règles de stock du magasin : seuils par établissement, quatre quantités sans double compte, quantité à commander,
-- lots en quarantaine ou bloqués, suivi des lots, règles par catégorie, alertes, historique, lecture seule.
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


-- Une ligne de l'état du stock, vue par la personne connectée.
create function pg_temp.s(p text) returns json language sql as $$
  select row_to_json(x) from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it(p)
$$;
create function pg_temp.rule(p text) returns timestamptz language sql security definer as $$
  select updated_at from public.store_item_rules where item_id = pg_temp.it(p) and facility_id = pg_temp.fac()
$$;
create function pg_temp.crule(p text) returns timestamptz language sql security definer as $$
  select updated_at from public.store_category_rules where category_id = pg_temp.cat(p) and facility_id = pg_temp.fac()
$$;
create function pg_temp.set_rule(p text, p_critical int, p_safety int, p_minimum int, p_maximum int, p_lead int default null, p_reorder int default null,
                                 p_watched boolean default true, p_reason text default null) returns public.store_item_rules language sql as $$
  select public.save_store_item_rule(pg_temp.fac(), pg_temp.it(p), p_watched, p_critical, p_safety, p_minimum, p_maximum, p_lead, p_reorder, p_reason, pg_temp.rule(p))
$$;
create function pg_temp.receive(p_lines jsonb, p_note text) returns uuid language sql as $$
  select (public.record_store_receipt(pg_temp.fac(), 'DELIVERY', p_lines, pg_temp.sup(), p_note)).id
$$;
create function pg_temp.hold(p_lot text) returns uuid language sql security definer as $$
  select id from public.store_lot_holds where ended_at is null and lot_id in (select id from public.store_lots where batch_number = p_lot)
$$;
create function pg_temp.alert(p text) returns json language sql as $$
  select row_to_json(x) from public.store_alerts(pg_temp.fac()) x where x.alert_key = p
$$;
create function pg_temp.set_alert(p text, p_on boolean, p_delays int[], p_reason text default null) returns void language sql as $$
  select public.save_store_alert(pg_temp.fac(), p, p_on, p_delays, p_reason, (pg_temp.alert(p) ->> 'updated_at')::timestamptz)
$$;
create function pg_temp.task(p text) returns text language sql as $$
  select x ->> 'value' from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'tasks') x where x ->> 'key' = p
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

-- Droits ----------------------------------------------------------------------------------
select is((select array_agg(r.code::text) from public.role_permissions rp join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code = 'store.release_medical'), array['PHARMACIEN'], 'seul le pharmacien remet en stock un lot médical');
select has_column('public'::name, 'store_item_rules'::name, 'critical_level'::name, 'les seuils sont dans les règles');
select hasnt_column('public'::name, 'store_items'::name, 'critical_level'::name, 'et ne sont plus sur la fiche');
select hasnt_column('public'::name, 'store_lots'::name, 'blocked_at'::name, 'ni les blocages sur le lot');

set local role authenticated;
select pg_temp.login('1022');
select public.save_store_item(null, 'Essai compresses', pg_temp.cat('ENT'), 'pièce', p_purchase_unit => 'carton', p_units_per_purchase_unit => 10);
select public.save_store_item(null, 'Essai savon', pg_temp.cat('ENT'), 'pièce');
select public.save_store_item(null, 'Essai jamais reçu', pg_temp.cat('ENT'), 'pièce');

-- Seuils ----------------------------------------------------------------------------------
select throws_ok($$select pg_temp.set_rule('Essai compresses', 20, 10, null, null)$$, '22023', 'Le stock de sécurité ne peut pas être sous le seuil critique.', 'sécurité sous le critique');
select throws_ok($$select pg_temp.set_rule('Essai compresses', 20, 30, 25, null)$$, '22023', null, 'minimum sous la sécurité');
select throws_ok($$select pg_temp.set_rule('Essai compresses', 20, 30, 40, 40)$$, '22023', null, 'maximum au-dessus du minimum');
select throws_ok($$select pg_temp.set_rule('Essai compresses', -1, null, null, null)$$, '22023', null, 'seuil négatif');
select throws_ok($$select pg_temp.set_rule('Essai compresses', 0, null, null, null, 400)$$, '22023', null, 'délai trop long');
select throws_ok($$select pg_temp.set_rule('Essai compresses', 0, null, null, null, 5, 0)$$, '22023', null, 'quantité à commander nulle');
select lives_ok($$select pg_temp.set_rule('Essai compresses', 20, 30, 40, 105, 7)$$, 'règle complète');
select throws_ok($$select public.save_store_item_rule(pg_temp.fac(), pg_temp.it('Essai compresses'), true, 5, null, null, null, null, null)$$, '40001', null, 'règle modifiée entre-temps');
select throws_ok($$select public.save_store_item_rule('00000000-0000-4000-8000-0000000000ff', pg_temp.it('Essai compresses'), true, 5, null, null, null, null, null)$$,
                 '42501', null, 'pas l''établissement d''un autre');
select throws_ok($$select public.save_store_item_rule(pg_temp.fac(), gen_random_uuid(), true, 5, null, null, null, null, null)$$, 'P0002', null, 'article inconnu');

-- Quantités et alertes de niveau ----------------------------------------------------------
select is(pg_temp.s('Essai compresses') ->> 'alerts', '["OUT_OF_STOCK"]', 'jamais reçu mais suivi : rupture');
select is(pg_temp.s('Essai compresses') ->> 'suggested_quantity', '100', 'jusqu''au maximum sans le dépasser, en cartons entiers');
select is(pg_temp.s('Essai savon') ->> 'alerts', '[]', 'ni règle ni stock : rien');
select pg_temp.receive(jsonb_build_array(pg_temp.line('Essai compresses', 60), pg_temp.line('Essai savon', 5)), 'F-580-1');
select is(pg_temp.s('Essai compresses') ->> 'alerts', '[]', '60 : au-dessus de tout');
select is(pg_temp.s('Essai savon') ->> 'alerts', '["NO_LEVEL"]', 'en stock sans niveau d''alerte');
select pg_temp.login('1005');
insert into t select 'D1', pg_temp.ask(jsonb_build_array(pg_temp.line('Essai compresses', 25)));
select pg_temp.login('1022');
select is((select row(x.quantity_physical, x.quantity_usable, x.quantity_reserved, x.quantity_available, x.quantity_expected)::text
           from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai compresses')), '(60,60,25,35,0)', 'réservé : déduit du disponible, pas du physique');
select is(pg_temp.s('Essai compresses') ->> 'alerts', '["MINIMUM"]', '35 : sous le minimum');
select is(pg_temp.s('Essai compresses') ->> 'suggested_quantity', '70', '105 - 35, en cartons');
select pg_temp.login('1005');
insert into t select 'D2', pg_temp.ask(jsonb_build_array(pg_temp.line('Essai compresses', 20)));
select pg_temp.login('1022');
select is(pg_temp.s('Essai compresses') ->> 'alerts', '["CRITICAL"]', '15 : sous le critique, une seule alerte de niveau');
insert into t select 'H1', pg_temp.serve(pg_temp.v('D1'), 'Essai compresses', 25, 5);
select is((select row(x.quantity_physical, x.quantity_reserved, x.quantity_available, x.quantity_issued)::text
           from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai compresses')), '(35,20,15,25)', 'servi : le physique baisse, le disponible ne bouge pas');
select is((select row(n.order_level, n.lead_days, n.quantity_available, n.suggested_quantity)::text from public.store_purchase_needs(pg_temp.fac()) n
           where n.item_id = pg_temp.it('Essai compresses')), '(40,7,15,9)', 'même calcul dans les achats, en cartons');

-- Quantité indicative, sans maximum
select pg_temp.set_rule('Essai compresses', 20, 30, 40, null, null, 45);
select is(pg_temp.s('Essai compresses') ->> 'suggested_quantity', '50', 'quantité indicative, en cartons entiers');
select pg_temp.set_rule('Essai compresses', 20, 30, 40, null);
select is(pg_temp.s('Essai compresses') ->> 'suggested_quantity', '70', 'sinon le double du minimum : 80 - 15');

-- Quantité habituelle avec un maximum, petite quantité, demandes plus grandes que le stock
select pg_temp.set_rule('Essai compresses', 20, 30, 40, 500, null, 40);
select is(pg_temp.s('Essai compresses') ->> 'suggested_quantity', '40', 'la quantité habituelle, pas tout le maximum');
select pg_temp.set_rule('Essai compresses', 20, 30, 40, null, null, 10);
select is(pg_temp.s('Essai compresses') ->> 'suggested_quantity', '30', 'répétée jusqu''à repasser au-dessus du niveau');
select pg_temp.set_rule('Essai compresses', 20, 30, 40, 50, null, 45);
select is(pg_temp.s('Essai compresses') ->> 'suggested_quantity', '30', 'arrondie vers le bas sous le maximum');
select pg_temp.set_rule('Essai compresses', 20, 30, 40, 41);
select is(pg_temp.s('Essai compresses') ->> 'suggested_quantity', '30', 'au-dessus du maximum si le stock restait sinon à racheter');
select pg_temp.set_rule('Essai compresses', 20, 30, 40, 100);
select pg_temp.login('1005');
insert into t select 'D9', pg_temp.ask(jsonb_build_array(pg_temp.line('Essai compresses', 200), pg_temp.line('Essai jamais reçu', 3)));
select pg_temp.login('1022');
select is((select row(x.quantity_reserved, x.quantity_available, x.suggested_quantity)::text from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai compresses')),
          '(35,0,280)', '220 attendus pour 35 en stock : de quoi servir, et revenir au maximum');
select is((select n.suggested_quantity::int from public.store_purchase_needs(pg_temp.fac()) n where n.item_id = pg_temp.it('Essai compresses')), 28, 'même calcul dans les achats');
select is(pg_temp.s('Essai jamais reçu') ->> 'alerts', '["OUT_OF_STOCK"]', 'attendu par un service, jamais reçu, sans niveau : rupture');
select public.end_store_request(pg_temp.v('D9'), 'Essai');

-- Surveillance
select throws_ok($$select pg_temp.set_rule('Essai compresses', 20, 30, 40, null, null, null, false)$$, '22023', 'Indiquez pourquoi cet article n''est plus surveillé.', 'motif demandé');
select lives_ok($$select pg_temp.set_rule('Essai compresses', 20, 30, 40, null, null, null, false, 'Remplacé par un autre modèle')$$, 'surveillance arrêtée');
select is(pg_temp.s('Essai compresses') ->> 'alerts', '[]', 'plus d''alerte de niveau');
select is(pg_temp.s('Essai compresses') ->> 'suggested_quantity', '0', 'ni d''achat proposé');
select is((select count(*)::int from public.store_purchase_needs(pg_temp.fac()) where item_id = pg_temp.it('Essai compresses')), 0, 'dans les achats non plus');
select pg_temp.set_rule('Essai compresses', 20, 30, 40, null);

-- Suivi des lots --------------------------------------------------------------------------
select is(pg_temp.s('Essai savon') ->> 'lot_tracking', 'NONE', 'fourniture : sans lot au départ');
select is(pg_temp.s('PARA-500') ->> 'lot_tracking', 'REQUIRED', 'produit médical : toujours obligatoire');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('Essai savon', 5, jsonb_build_object('batch_number', 'S1', 'expiry_date', pg_temp.d(90)))), 'F-580-2')$$,
                 '22023', null, 'un lot n''est pas attendu');
select lives_ok($$select public.save_store_category_rule(pg_temp.fac(), pg_temp.cat('ENT'), null, 'À l''abri de la lumière', 'OPTIONAL')$$, 'règle de la catégorie');
select is((select row(x.lot_tracking, x.own_lot_tracking, x.storage_instructions)::text from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai savon')),
          '(OPTIONAL,,"À l''abri de la lumière")', 'l''article suit sa catégorie');
select throws_ok($$select public.save_store_category_rule(pg_temp.fac(), pg_temp.cat('ENT'), null, null, null)$$, '40001', null, 'règle de catégorie modifiée entre-temps');
-- Une sous-catégorie qui suivait « obligatoire » : lever l'obligation demande un motif, même à son premier réglage.
select public.save_store_category(null, 'GENERAL', null, 'ESSC', 'Essai mère', null);
select public.save_store_category(null, 'GENERAL', pg_temp.cat('ESSC'), 'ESSF', 'Essai fille', null);
select public.save_store_category_rule(pg_temp.fac(), pg_temp.cat('ESSC'), null, null, 'REQUIRED');
select throws_ok($$select public.save_store_category_rule(pg_temp.fac(), pg_temp.cat('ESSF'), null, null, 'NONE')$$, '22023', null, 'sous-catégorie : motif demandé aussi');
select lives_ok($$select public.save_store_category_rule(pg_temp.fac(), pg_temp.cat('ESSF'), null, 'Au sec', null)$$, 'mais pas pour une simple consigne');
select throws_ok($$select public.save_store_category_rule(pg_temp.fac(), pg_temp.cat('MED'), null, null, 'NONE')$$, '22023', null, 'pas pour une catégorie médicale');
select lives_ok($$select public.set_store_lot_tracking(pg_temp.fac(), pg_temp.it('Essai savon'), 'REQUIRED', null, pg_temp.rule('Essai savon'))$$, 'obligatoire pour cet article');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('Essai savon', 5)), 'F-580-2')$$, '22023', 'Ligne 1 (Essai savon) : numéro de lot obligatoire.', 'lot exigé à l''entrée');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('Essai savon', 5, '{"batch_number": "S1"}')), 'F-580-2')$$, '22023', null, 'un lot a une péremption');
select throws_ok($$select public.set_store_lot_tracking(pg_temp.fac(), pg_temp.it('Essai savon'), 'NONE', null, pg_temp.rule('Essai savon'))$$, '22023', null, 'ne plus exiger demande un motif');
select throws_ok($$select public.set_store_lot_tracking(pg_temp.fac(), pg_temp.it('PARA-500'), 'NONE', 'x', pg_temp.rule('PARA-500'))$$, '22023', null, 'jamais pour un produit médical');
select pg_temp.receive(jsonb_build_array(pg_temp.line('Essai savon', 10, jsonb_build_object('batch_number', 'SAV-1', 'expiry_date', pg_temp.d(20))),
                                         pg_temp.line('Essai savon', 30, jsonb_build_object('batch_number', 'SAV-2', 'expiry_date', pg_temp.d(50)))), 'F-580-2');

-- Quarantaine et blocage ------------------------------------------------------------------
select is((select row(x.next_expiry - current_date, x.expiry_days, x.alerts)::text from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai savon')),
          '(20,30,"{EXPIRING,NO_LEVEL}")', 'palier de péremption le plus court');
select throws_ok($$select public.hold_store_lot(pg_temp.lot('SAV-1'), 'QUARANTINE', ' ')$$, '22023', null, 'motif obligatoire');
select throws_ok($$select public.hold_store_lot(pg_temp.lot('SAV-1'), 'PERDU', 'x')$$, '22023', null, 'quarantaine ou blocage');
select lives_ok($$select public.hold_store_lot(pg_temp.lot('SAV-1'), 'QUARANTINE', 'Emballage ouvert')$$, 'mise en quarantaine');
select is((select row(x.quantity_physical, x.quantity_usable, x.quantity_blocked, x.quantity_available, x.expiry_days)::text
           from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai savon')), '(45,35,10,35,60)', 'compté au physique, pas au disponible');
select ok((pg_temp.s('Essai savon') -> 'alerts')::jsonb ? 'HELD', 'alerte de lot bloqué');
select throws_ok($$select public.hold_store_lot(pg_temp.lot('SAV-1'), 'QUARANTINE', 'encore', pg_temp.hold('SAV-1'))$$, '40001', null, 'déjà en quarantaine');
select throws_ok($$select public.hold_store_lot(pg_temp.lot('SAV-1'), 'BLOCKED', 'encore')$$, '40001', null, 'état à jour exigé');
select pg_temp.receive(jsonb_build_array(pg_temp.line('Essai savon', 7, jsonb_build_object('batch_number', 'SAV-1', 'expiry_date', pg_temp.d(20)))), 'F-580-3');
select is(pg_temp.s('Essai savon') ->> 'quantity_blocked', '17', 'une nouvelle entrée du même lot est retenue aussi');
select lives_ok($$select public.hold_store_lot(pg_temp.lot('SAV-1'), 'BLOCKED', 'Confirmé par le fournisseur', pg_temp.hold('SAV-1'))$$, 'de la quarantaine au blocage');
select is((select string_agg(state, ',' order by quantity) from public.store_lot_states(pg_temp.fac()) where batch_number = 'SAV-1'), 'BLOCKED,BLOCKED', 'les deux entrées');
select throws_ok($$select public.correct_store_lot(pg_temp.lot('SAV-1'), 'SAV-9', pg_temp.d(20), 'x')$$, '22023', null, 'renommer n''échappe pas au blocage');
select throws_ok(format($$select public.cancel_store_receipt(%L, 'Erreur')$$, (select receipt_id from public.store_lots where batch_number = 'SAV-1' and quantity_received = 7)), '22023',
                 'Un lot de cette entrée est en quarantaine ou bloqué : l''entrée ne s''annule qu''après sa remise en stock.', 'annuler et ressaisir non plus');
select pg_temp.receive(jsonb_build_array(pg_temp.line('Essai savon', 1, jsonb_build_object('batch_number', U&'sav-1\00A0\200B', 'expiry_date', pg_temp.d(20)))), 'F-580-3B');
select is(pg_temp.s('Essai savon') ->> 'quantity_blocked', '18', 'ni un espace copié avec le numéro');
select pg_temp.login('1005');
insert into t select 'D3', pg_temp.ask(jsonb_build_array(pg_temp.line('Essai savon', 45)));
select throws_ok($$select public.hold_store_lot(pg_temp.lot('SAV-2'), 'BLOCKED', 'x')$$, '42501', null, 'le médecin ne bloque rien');
select throws_ok($$select * from public.store_lot_states(pg_temp.fac())$$, '42501', null, 'ni ne lit les lots');
select throws_ok($$select * from public.store_alerts(pg_temp.fac())$$, '42501', null, 'ni les alertes');
select is((select count(*)::int from public.store_item_rules), 0, 'ni les règles');
select is((select count(*)::int from public.store_lot_holds), 0, 'ni les blocages');
select pg_temp.login('1022');
select throws_ok($$select pg_temp.serve(pg_temp.v('D3'), 'Essai savon', 36, 5)$$, '22023', null, 'un lot bloqué n''est pas proposé');
insert into t select 'H3', pg_temp.serve(pg_temp.v('D3'), 'Essai savon', 35, 5);
select throws_ok($$select public.release_store_lot(pg_temp.hold('SAV-1'), '')$$, '22023', null, 'remise en stock motivée');
insert into t select 'B1', pg_temp.hold('SAV-1');
select lives_ok($$select public.release_store_lot(pg_temp.v('B1'), 'Contrôlé, conforme')$$, 'le magasinier remet une fourniture en stock');
select throws_ok($$select public.release_store_lot(pg_temp.v('B1'), 'x')$$, '40001', null, 'une seule fois');
select is(pg_temp.s('Essai savon') ->> 'quantity_available', '8', '18 moins les 10 qui restent à servir');
select is((select string_agg(hold_type || ' ' || end_reason, ', ' order by started_at, hold_type desc) from public.store_lot_hold_history(pg_temp.fac(), 'sav-1')),
          'QUARANTINE Passé en blocage, BLOCKED Contrôlé, conforme', 'l''historique garde chaque étape');

-- Lot médical : le magasinier bloque, le pharmacien libère, et ne voit que le médical
select pg_temp.receive(jsonb_build_array(pg_temp.line('PARA-500', 100, jsonb_build_object('batch_number', 'PAR-580', 'expiry_date', pg_temp.d(300)))), 'F-580-4');
select public.hold_store_lot(pg_temp.lot('PAR-580'), 'QUARANTINE', 'Chaîne du froid douteuse');
insert into t select 'B2', pg_temp.hold('PAR-580');
select ok((select can_hold and not can_release from public.store_lot_states(pg_temp.fac()) where batch_number = 'PAR-580'), 'l''écran le sait');
select throws_ok($$select public.release_store_lot(pg_temp.v('B2'), 'x')$$, '42501', 'Un lot médical est remis en stock par le pharmacien.', 'pas le magasinier');
select pg_temp.login('1015');
select is((select count(*)::int from public.store_lot_states(pg_temp.fac()) where kind <> 'MEDICAL'), 0, 'le pharmacien voit les lots médicaux seulement');
select ok((select can_release and not can_hold from public.store_lot_states(pg_temp.fac()) where batch_number = 'PAR-580'), 'et peut les libérer');
select is((select count(*)::int from public.store_lot_hold_history(pg_temp.fac(), 'savon')), 0, 'pas l''historique des fournitures');
select is(pg_temp.task('store_lots_to_release'), '1', 'son tableau de bord le lui rappelle');
select throws_ok($$select public.release_store_lot(pg_temp.v('B1'), 'x')$$, '42501', null, 'pas une fourniture');
select lives_ok($$select public.release_store_lot(pg_temp.v('B2'), 'Relevé de température vérifié')$$, 'remis en stock');
select pg_temp.login('1022');

-- Numéro corrigé à la pharmacie pendant un blocage : l'autre entrée du même lot n'en profite pas
select pg_temp.receive(jsonb_build_array(pg_temp.line('GENTA-80', 100, jsonb_build_object('batch_number', 'GX', 'expiry_date', pg_temp.d(300)))), 'F-580-5');
select pg_temp.login('1015');
insert into t select 'D8', pg_temp.ask(jsonb_build_array(pg_temp.line('GENTA-80', 40)), 'PHARMACY');
select pg_temp.login('1022');
insert into t select 'H8', pg_temp.serve(pg_temp.v('D8'), 'GENTA-80', 40);
select pg_temp.login('1015');
select public.receive_store_transfer(pg_temp.v('H8'), jsonb_build_array(jsonb_build_object('movement_id', pg_temp.mv(pg_temp.v('H8'), 'GX'), 'accepted', 40)));
select pg_temp.login('1022');
select pg_temp.receive(jsonb_build_array(pg_temp.line('GENTA-80', 70, jsonb_build_object('batch_number', 'GX', 'expiry_date', pg_temp.d(300)))), 'F-580-6');
select public.hold_store_lot((select id from public.store_lots where batch_number = 'GX' and quantity_received = 70), 'BLOCKED', 'Doute');
select is(pg_temp.s('GENTA-80') ->> 'quantity_blocked', '130', 'les deux entrées sont bloquées');
select pg_temp.login('1015');
select throws_ok($$select public.correct_pharmacy_batch((select id from public.pharmacy_batches where batch_number = 'GX'), 'GY', pg_temp.d(300), 'Relu',
                     (select updated_at from public.pharmacy_batches where batch_number = 'GX'))$$, '22023',
                 'Le magasin a le lot GX en quarantaine ou bloqué : son numéro ne se corrige qu''après sa remise en stock.', 'numéro figé pendant le blocage');
select public.release_store_lot(pg_temp.hold('GX'), 'Vérifié');
select lives_ok($$select public.correct_pharmacy_batch((select id from public.pharmacy_batches where batch_number = 'GX'), 'GY', pg_temp.d(300), 'Relu',
                     (select updated_at from public.pharmacy_batches where batch_number = 'GX'))$$, 'corrigé ensuite');
select pg_temp.login('1022');
select is((select string_agg(batch_number || ':' || quantity, ',' order by batch_number) from public.store_lot_states(pg_temp.fac()) where batch_number in ('GX', 'GY')), 'GX:70,GY:60', 'le magasin suit');

-- Lot périmé : exclu du disponible sans aucune action
reset role;
select set_config('sigap.store_lot_correction', 'on', true);
update public.store_lots set expiry_date = current_date - 1, correction_reason = 'Essai' where batch_number = 'PAR-580';
select set_config('sigap.store_lot_correction', '', true);
set local role authenticated;
select pg_temp.login('1022');
select is((select row(x.quantity_available, x.quantity_expired, 'EXPIRED' = any (x.alerts))::text from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('PARA-500')),
          '(0,100,t)', 'périmé : jamais disponible');

-- Alertes ---------------------------------------------------------------------------------
select is((select string_agg(alert_key, ',') from public.store_alerts(pg_temp.fac()) where locked), 'OUT_OF_STOCK,EXPIRED,HELD', 'trois alertes ne se désactivent pas');
select is(pg_temp.alert('EXPIRING') ->> 'delays', '[90,60,30]', 'péremption : 90, 60, 30 jours');
select throws_ok($$select pg_temp.set_alert('OUT_OF_STOCK', false, '{}', 'x')$$, '22023', null, 'rupture toujours signalée');
select throws_ok($$select pg_temp.set_alert('MINIMUM', false, '{}')$$, '22023', null, 'désactiver demande un motif');
select throws_ok($$select pg_temp.set_alert('MINIMUM', true, '{5}')$$, '22023', null, 'pas de délai pour un niveau');
select throws_ok($$select pg_temp.set_alert('EXPIRING', true, '{}')$$, '22023', null, 'au moins un délai');
select throws_ok($$select pg_temp.set_alert('EXPIRING', true, '{10,20,30,40}')$$, '22023', null, 'trois au plus');
select throws_ok($$select pg_temp.set_alert('DELIVERY', true, '{91}')$$, '22023', null, 'délai de livraison');
select throws_ok($$select pg_temp.set_alert('AUTRE', true, '{}')$$, '22023', 'Alerte inconnue.', 'alerte connue');
select lives_ok($$select pg_temp.set_alert('EXPIRING', true, '{15,45,15}')$$, 'délais de péremption');
select is(pg_temp.alert('EXPIRING') ->> 'delays', '[45,15]', 'triés, sans doublon');
select is(pg_temp.s('Essai savon') ->> 'expiry_days', '45', 'le palier suit');
select throws_ok($$select public.save_store_alert(pg_temp.fac(), 'EXPIRING', true, '{30}')$$, '40001', null, 'alerte modifiée entre-temps');
select pg_temp.login('1005');
insert into t select 'D4', pg_temp.ask(jsonb_build_array(pg_temp.line('Essai compresses', 5)));
select pg_temp.login('1022');
select is(pg_temp.s('Essai compresses') ->> 'alerts', '["CRITICAL"]', 'critique');
select lives_ok($$select pg_temp.set_alert('CRITICAL', false, '{}', 'Le minimum suffit')$$, 'alerte désactivée');
select is(pg_temp.s('Essai compresses') ->> 'alerts', '["MINIMUM"]', 'la suivante prend le relais');
select is(pg_temp.task('store_at_critical'), null, 'plus au tableau de bord');
select ok(pg_temp.task('store_below_minimum')::int > 0, 'mais le minimum y est');

-- Historique et lecture seule -------------------------------------------------------------
select is((select string_agg(distinct section, ',' order by section) from public.store_settings_history(pg_temp.fac(), p_limit => 200)
           where section in ('RULES', 'CATEGORY_RULES', 'LOTS', 'ALERTS')), 'ALERTS,CATEGORY_RULES,LOTS,RULES', 'les quatre rubriques');
select ok(exists (select 1 from public.store_settings_history(pg_temp.fac(), 'RULES', 'compresses') h where h.reason = 'Remplacé par un autre modèle' and h.author <> 'SIGAP'
                    and h.changes @> '[{"field": "is_watched", "before": true, "after": false}]'), 'auteur, valeurs, motif');
select ok(exists (select 1 from public.store_settings_history(pg_temp.fac(), 'RULES', 'savon') h where jsonb_array_length(h.changes) = 1 and h.changes -> 0 ->> 'field' = 'lot_tracking'),
          'premier réglage : seulement ce qui a changé');
select ok(exists (select 1 from public.store_settings_history(pg_temp.fac(), 'ALERTS') h where h.label = 'EXPIRING'
                    and h.changes @> '[{"field": "delays", "before": [90, 60, 30], "after": [45, 15]}]'), 'la première fois, l''ancienne valeur est celle de départ');
select pg_temp.login('1009');
select lives_ok($$select * from public.store_alerts(pg_temp.fac())$$, 'le directeur financier lit les alertes');
select ok((select count(*) > 0 from public.store_settings_history(pg_temp.fac())), 'et l''historique');
select ok((select count(*) > 0 and not bool_or(can_hold or can_release) from public.store_lot_states(pg_temp.fac())), 'et les lots, sans rien changer');
select throws_ok($$select pg_temp.set_rule('Essai compresses', 1, null, null, null)$$, '42501', null, 'mais ne change pas une règle');
select throws_ok($$select pg_temp.set_alert('MINIMUM', false, '{}', 'x')$$, '42501', null, 'ni une alerte');
select throws_ok($$select public.save_store_category_rule(pg_temp.fac(), pg_temp.cat('ENT'), null, null, null, 'x', pg_temp.crule('ENT'))$$, '42501', null, 'ni une catégorie');
select throws_ok($$select public.set_store_lot_tracking(pg_temp.fac(), pg_temp.it('Essai savon'), 'NONE', 'x', pg_temp.rule('Essai savon'))$$, '42501', null, 'ni le suivi des lots');
select pg_temp.login('1022');
select throws_ok($$update public.store_item_rules set critical_level = 1$$, '42501', null, 'aucune écriture directe : règles');
select throws_ok($$insert into public.store_lot_holds (organization_id) values (null)$$, '42501', null, 'blocages');
select throws_ok($$delete from public.store_alert_settings$$, '42501', null, 'alertes');
reset role;
select throws_ok($$delete from public.store_item_rules$$, '22023', null, 'une règle ne s''efface pas');
select throws_ok($$update public.store_lot_holds set reason = 'x'$$, '22023', null, 'ni ne se réécrit un blocage');

select * from finish();
rollback;
