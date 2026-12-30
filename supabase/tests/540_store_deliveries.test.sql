-- Commande signée par le directeur financier, puis livrée au magasin : signature, séparation des tâches,
-- entrée en stock au prix de la commande, matériel, refus, corrections, pharmacie, factures, tableaux de bord.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

-- 2 accueil · 9 DF · 11 comptable · 12 directeur · 15 pharmacien · 16 infirmier · 20 acheteur · 22 magasinier
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.uid(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.sup(p_like text) returns uuid language sql security definer as $$
  select id from public.pharmacy_suppliers where name like p_like || '%'
$$;
create function pg_temp.prod(p_code text) returns uuid language sql security definer as $$
  select id from public.pharmacy_products where code = p_code
$$;
-- Lignes lues sans RLS, par la raison de la demande.
create function pg_temp.da(p_reason text) returns public.purchase_requests language sql security definer as $$
  select r.* from public.purchase_requests r where r.reason = p_reason
$$;
create function pg_temp.dai(p_reason text, p_n int default 1) returns uuid language sql security definer as $$
  select i.id from public.purchase_request_items i join public.purchase_requests r on r.id = i.purchase_request_id
  where r.reason = p_reason and i.line_number = p_n
$$;
create function pg_temp.bc(p_notes text) returns public.purchase_orders language sql security definer as $$
  select o.* from public.purchase_orders o where o.notes = p_notes
$$;
create function pg_temp.bci(p_notes text, p_n int default 1) returns uuid language sql security definer as $$
  select i.id from public.purchase_order_items i join public.purchase_orders o on o.id = i.purchase_order_id
  where o.notes = p_notes and i.line_number = p_n
$$;
-- Prix saisis par la responsable des achats, le même pour chaque ligne ; rend la main à p_n.
create function pg_temp.price(p_n int, p_reason text, p_price int) returns text language plpgsql as $$
declare v_status text;
begin
  perform pg_temp.login(20);
  v_status := (public.price_purchase_request((pg_temp.da(p_reason)).id,
    (select jsonb_agg(jsonb_build_object('item_id', i.id, 'estimated_unit_price', p_price)) from public.purchase_request_items i
     where i.purchase_request_id = (pg_temp.da(p_reason)).id), (pg_temp.da(p_reason)).updated_at)).status;
  perform pg_temp.login(p_n);
  return v_status;
end;
$$;
create function pg_temp.ask(p_n int, p_reason text, p_qty int, p_price int) returns void language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  perform public.submit_purchase_request(pg_temp.fac(), 'GENERAL', p_reason,
    jsonb_build_array(jsonb_build_object('description', 'Article ' || p_reason, 'quantity', p_qty)));
  perform pg_temp.price(p_n, p_reason, p_price);
end;
$$;
-- Avis de la version lue : 9 directeur financier, 13 médecin-chef (20 : acheteur, dans les essais de cumul).
create function pg_temp.advise(p_n int, p_reason text, p_opinion text default 'FAVORABLE', p_why text default 'Avis du test')
returns text language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  perform public.advise_purchase_request((pg_temp.da(p_reason)).id, p_opinion, p_why,
    case when (pg_temp.da(p_reason)).medical then (pg_temp.da(p_reason)).content_round else (pg_temp.da(p_reason)).round end);
  return (pg_temp.da(p_reason)).status;
end;
$$;
create function pg_temp.decide(p_n int, p_reason text, p_decision text default 'APPROVED', p_why text default null)
returns text language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  return (public.decide_purchase_request((pg_temp.da(p_reason)).id, p_decision, p_why, (pg_temp.da(p_reason)).updated_at)).status;
end;
$$;
-- Avis favorable puis accord du directeur.
create function pg_temp.pass(p_reason text) returns text language plpgsql as $$
begin
  perform pg_temp.advise(case when (pg_temp.da(p_reason)).medical then 13 else 9 end, p_reason);
  return pg_temp.decide(12, p_reason);
end;
$$;
-- Signature du directeur financier ; rend la main à qui l'avait.
create function pg_temp.sign(p_notes text, p_n int default 9, p_decision text default 'SIGNED', p_why text default null)
returns text language plpgsql as $$
declare v_me text := current_setting('request.jwt.claims', true); v_status text;
begin
  perform pg_temp.login(p_n);
  v_status := (public.sign_purchase_order((pg_temp.bc(p_notes)).id, p_decision, p_why, (pg_temp.bc(p_notes)).updated_at)).status;
  perform set_config('request.jwt.claims', v_me, true);
  return v_status;
end;
$$;
-- Commande, signée si elle tient dans le montant approuvé.
create function pg_temp.buy(p_reason text, p_notes text, p_qty int, p_price int, p_sup text default 'Papeterie',
                            p_why text default null, p_rate numeric default 0, p_total bigint default null)
returns text language plpgsql as $$
declare v_status text;
begin
  v_status := (public.create_purchase_order((pg_temp.da(p_reason)).id, pg_temp.sup(p_sup),
    jsonb_build_array(jsonb_build_object('request_item_id', pg_temp.dai(p_reason), 'quantity', p_qty, 'unit_price', p_price,
                                         'tax_rate', p_rate)),
    coalesce(p_total, p_qty::bigint * p_price + round(p_qty::numeric * p_price * p_rate / 100)::bigint), null, p_why, p_notes)).status;
  return case when v_status = 'TO_SIGN' then pg_temp.sign(p_notes) else v_status end;
end;
$$;
create function pg_temp.get(p_notes text, p_qty int, p_rejected int default 0, p_why text default null, p_n int default 22)
returns public.purchase_receipts language plpgsql as $$
declare v_me text := current_setting('request.jwt.claims', true); v_id uuid; v_row public.purchase_receipts;
begin
  -- Le magasinier note la livraison ; rend la main à qui l'avait.
  perform pg_temp.login(p_n);
  select x.receipt_id into v_id from public.receive_store_order((pg_temp.bc(p_notes)).id,
    jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci(p_notes), 'packs', p_qty,
                                         'quantity_rejected', p_rejected, 'reject_reason', p_why))) x;
  select r.* into v_row from public.purchase_receipts r where r.id = v_id;
  perform set_config('request.jwt.claims', v_me, true);
  return v_row;
end;
$$;
create function pg_temp.store(p_notes text, p_packs int, p_key uuid default null, p_line int default 1)
returns uuid language sql as $$
  select store_receipt_id from public.receive_store_order((pg_temp.bc(p_notes)).id,
    jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci(p_notes, p_line), 'batch_number', p_notes || p_line,
      'expiry_date', (current_date + 700)::text, 'packs', p_packs)), 'FA-1', p_notes || p_packs, null, null, p_key)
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


create function pg_temp.item(p_name text) returns uuid language sql security definer as $$ select id from public.store_items where name = p_name $$;
create function pg_temp.stock(p_name text) returns bigint language sql security definer as $$
  select coalesce(sum(quantity_available), 0) from public.store_lots where item_id = pg_temp.item(p_name)
$$;
create function pg_temp.task(p_key text) returns text language sql as $$
  select (x ->> 'value') || '/' || (x ->> 'alert') from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'tasks') x where x ->> 'key' = p_key
$$;
-- Livraison : lignes telles qu'envoyées par l'écran.
create function pg_temp.recv(p_notes text, p_lines jsonb, p_key uuid default null, p_invoice text default null, p_note text default 'BL-1')
returns record language sql as $$
  select r from public.receive_store_order((pg_temp.bc(p_notes)).id,
    (select jsonb_agg((x.v - 'n') || jsonb_build_object('order_item_id', pg_temp.bci(p_notes, (x.v ->> 'n')::int)) order by x.o)
     from jsonb_array_elements(p_lines) with ordinality x (v, o)), p_invoice, p_note, null, 'Remarque', p_key) r
$$;
create function pg_temp.left_units(p_notes text) returns text language sql security definer as $$
  select string_agg((i.quantity::bigint * i.units_per_unit - app.purchase_item_received(i.id))::text, ',' order by i.line_number)
  from public.purchase_order_items i where i.purchase_order_id = (pg_temp.bc(p_notes)).id
$$;
grant execute on all functions in schema pg_temp to authenticated;
insert into public.store_items (organization_id, kind, category_id, name, unit_label, purchase_unit, units_per_purchase_unit)
select f.organization_id, 'GENERAL', c.id, 'Papier essai', 'ramette', 'carton', 5
from public.facilities f join public.store_categories c on c.organization_id = f.organization_id and c.code = 'BUR' where f.id = pg_temp.fac();
insert into public.store_item_rules (organization_id, facility_id, item_id, critical_level)
select organization_id, pg_temp.fac(), id, 10 from public.store_items where name = 'Papier essai';

-- Droits ----------------------------------------------------------------------------------
select is((select array_agg(r.code::text) from role_permissions rp join roles r on r.id = rp.role_id join permissions p on p.id = rp.permission_id
           where p.code = 'purchasing.sign_order'), array['DIRECTEUR_FINANCIER'], 'le directeur financier signe');
set local role authenticated;

-- Une commande du magasin : du papier tenu en stock, un tableau qui ne l'est pas ---------------------------------
select pg_temp.login(22);
select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Bureau', jsonb_build_array(
  jsonb_build_object('store_item_id', pg_temp.item('Papier essai'), 'quantity', 4), jsonb_build_object('description', 'Tableau blanc', 'quantity', 2)));
select pg_temp.price(22, 'Bureau', 10000);
select pg_temp.pass('Bureau');
select pg_temp.login(20);
select is((create_purchase_order((pg_temp.da('Bureau')).id, pg_temp.sup('Papeterie'), jsonb_build_array(
  jsonb_build_object('request_item_id', pg_temp.dai('Bureau', 1), 'quantity', 4, 'unit_price', 10000, 'tax_rate', 18),
  jsonb_build_object('request_item_id', pg_temp.dai('Bureau', 2), 'quantity', 2, 'unit_price', 5000)), 57200, null, null, 'BUR')).status::text,
  'TO_SIGN', 'commande préparée : à signer');
select ok((select issued_at is null and signed_by is null from purchase_orders where notes = 'BUR'), 'pas encore partie');
select is((select units_per_unit || '/' || (store_item_id = pg_temp.item('Papier essai')) from purchase_order_items where id = pg_temp.bci('BUR')), '5/true', 'le papier se compte en ramettes');
select is((select store_item_id from purchase_order_items where id = pg_temp.bci('BUR', 2)), null, 'le tableau n''est pas tenu au magasin');
select is(pg_temp.task('orders_waiting'), '1/0', 'l''acheteur voit qu''elle attend');
select throws_ok($$select pg_temp.sign('BUR', 20)$$, '42501', null, 'l''acheteur ne signe pas');
select throws_ok($$select pg_temp.sign('BUR', 12)$$, '42501', null, 'le directeur non plus');
select throws_ok($$select close_purchase_request((pg_temp.da('Bureau')).id, 'x')$$, '22023', null, 'demande pas close : une commande attend la signature');
select pg_temp.login(22);
select throws_like($$select pg_temp.recv('BUR', '[{"n":1,"packs":1}]')$$, '%à signer%', 'pas de livraison avant la signature');
select is((select count(*)::int from store_deliveries(pg_temp.fac())), 0, 'ni de livraison attendue');
select pg_temp.login(9);
select ok((select can_sign and not can_decide from purchase_order_follow_up(array[(pg_temp.bc('BUR')).id])), 'le directeur financier peut signer');
select matches((select x ->> 'split' from jsonb_array_elements(dashboard(pg_temp.fac()) -> 'tasks') x where x ->> 'key' = 'purchases_to_decide'), 'SIGNATURES', 'son tableau de bord le dit');
select throws_ok($$select sign_purchase_order((pg_temp.bc('BUR')).id, 'SIGNED', null, now() - interval '1 hour')$$, '40001', null, 'il signe la version lue');
select throws_ok($$select sign_purchase_order((pg_temp.bc('BUR')).id, 'OUI', null, (pg_temp.bc('BUR')).updated_at)$$, '22023', null, 'décision connue');
select throws_ok($$select pg_temp.sign('BUR', 9, 'REFUSED')$$, '22023', null, 'refuser demande un motif');
select is(pg_temp.sign('BUR'), 'ISSUED', 'signée : elle part chez le fournisseur');
select ok((select signed_by = pg_temp.uid(9) and signed_at is not null and issued_at = signed_at from purchase_orders where notes = 'BUR'), 'qui et quand');
select throws_ok($$select pg_temp.sign('BUR')$$, '22023', null, 'une seule fois');
select is((select capacity || ' ' || decision || ' ' || amount::int from purchase_approvals where purchase_order_id = (pg_temp.bc('BUR')).id), 'FINANCE APPROVED 57200', 'la signature est au dossier');

-- Livraison au magasin ------------------------------------------------------------------------
select pg_temp.login(2);
select is((select count(*)::int from purchase_deliveries(pg_temp.fac())), 0, 'l''accueil ne suit que ses demandes');
select throws_ok($$select * from store_deliveries(pg_temp.fac())$$, '42501', null, 'ni ne lit les livraisons du magasin');
select throws_ok($$select pg_temp.recv('BUR', '[{"n":2,"packs":1}]')$$, 'P0002', null, 'ni n''enregistre une livraison au magasin');
select pg_temp.login(20);
select throws_ok($$select pg_temp.recv('BUR', '[{"n":1,"packs":1}]')$$, '42501', null, 'l''acheteur ne reçoit pas');
select pg_temp.login(22);
select is(pg_temp.task('store_deliveries'), '1/0', 'livraison attendue au tableau de bord du magasin');
select is((select string_agg(description || ' ' || quantity_ordered || ' ' || units_left || ' ' || coalesce(stock_unit, '-') || ' ' || can_receive, ', ' order by line_number)
           from store_deliveries(pg_temp.fac())), 'Papier essai 4 20 ramette true, Tableau blanc 2 2 - true', 'le magasin attend les deux');
select is((select quantity_expected from store_stock(pg_temp.fac()) where name = 'Papier essai'), 20::bigint, 'en attente de réception, sans être disponible');
select save_store_item_rule(pg_temp.fac(), pg_temp.item('Papier essai'), true, 10, null, null, null, 6, null, null, (select updated_at from store_item_rules where item_id = pg_temp.item('Papier essai')));
select is((select string_agg(distinct coalesce((due_on - order_date)::text, '-') || ' ' || is_late, ',') from store_deliveries(pg_temp.fac()) where expected_on is null), '6 false', 'livraison prévue d''après le délai de l''article');
select throws_like($$select record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(jsonb_build_object('item_id', pg_temp.item('Papier essai'), 'quantity', 5)),
  pg_temp.sup('Papeterie'), 'F-1')$$, '%attend cet article%', 'un article commandé ne se reçoit pas à part');
select throws_ok($$select pg_temp.recv('BUR', '[]')$$, '22023', null, 'rien de livré');
select throws_ok($$select pg_temp.recv('BUR', '[{"n":3,"packs":1}]')$$, '22023', null, 'article absent du bon');
select throws_ok($$select pg_temp.recv('BUR', '[{"n":1,"packs":0}]')$$, '22023', null, 'quantité vide');
select throws_ok($$select pg_temp.recv('BUR', '[{"n":1,"packs":1,"quantity":5}]')$$, '22023', null, 'une seule façon de compter');
select throws_ok($$select pg_temp.recv('BUR', '[{"n":1,"packs":1,"quantity_rejected":1}]')$$, '22023', null, 'refus sans motif');
select throws_like($$select pg_temp.recv('BUR', '[{"n":1,"packs":1,"quantity_rejected":400,"reject_reason":"x"}]')$$, '%vérifiez le nombre%', 'plus de refus que de cartons commandés');
select throws_ok($$select pg_temp.recv('BUR', '[{"n":2,"packs":1},{"n":2,"packs":1}]')$$, '22023', null, 'matériel deux fois');
select throws_ok($$select pg_temp.recv('BUR', '[{"n":2,"packs":3}]')$$, '22023', null, 'plus de matériel que commandé');
select throws_like($$select pg_temp.recv('BUR', '[{"n":1,"packs":5}]')$$, '%25 unités reçues en tout pour 20 commandées%', 'plus de papier que commandé');
select throws_ok($$select pg_temp.recv('BUR', '[{"n":1,"packs":1}]', null, null, null)$$, '22023', null, 'facture ou bon de livraison obligatoire');
select ok((select v.store_receipt_number like 'BEM%' and v.receipt_number like 'BR%' from pg_temp.recv('BUR',
  '[{"n":1,"packs":2,"quantity_rejected":1,"reject_reason":"Mouillé"},{"n":2,"packs":2}]', '00000000-0000-4000-8000-00000000c001', 'F-BUR')
  as v (store_receipt_id uuid, store_receipt_number varchar, receipt_id uuid, receipt_number varchar)), 'une livraison, deux bons : entrée en stock et matériel');
select is(pg_temp.stock('Papier essai'), 10::bigint, '2 cartons = 10 ramettes en stock');
select is((select unit_cost from store_lots where item_id = pg_temp.item('Papier essai')), 2360::numeric, 'au prix de la commande, taxes comprises');
select is(pg_temp.left_units('BUR'), '10,0', 'reste deux cartons, le refusé compris');
select is((select string_agg(quantity_received || '/' || quantity_rejected, ',' order by quantity_received) from purchase_receipt_items), '0/1,2/0', 'le refus est noté');
select lives_ok($$select pg_temp.recv('BUR', '[{"n":1,"packs":2}]', '00000000-0000-4000-8000-00000000c001')$$, 'double envoi : sans effet');
select is(pg_temp.stock('Papier essai'), 10::bigint, 'le stock n''a pas bougé');
select throws_like($$select pg_temp.recv('BUR', '[{"n":1,"packs":2}]', null, 'F-BUR')$$, '%déjà enregistrée%', 'la même pièce deux fois');
select lives_ok($$select pg_temp.recv('BUR', '[{"n":1,"quantity":7}]', null, null, 'BL-2')$$, 'un carton entamé se compte en ramettes');
select is((select units_left from store_deliveries(pg_temp.fac()) where line_number = 1), 3::bigint, 'reste 3 ramettes');

-- Annulations et corrections -------------------------------------------------------------------
select lives_ok($$select cancel_store_receipt((select id from store_receipts where delivery_note_number = 'BL-2'), 'Erreur')$$, 'entrée annulée');
select is(pg_temp.left_units('BUR'), '10,0', 'la commande attend de nouveau');
select pg_temp.login(20);
select is((end_purchase_order((pg_temp.bc('BUR')).id, 'Rupture')).status::text, 'CLOSED', 'soldée');
select pg_temp.login(22);
select throws_like($$select pg_temp.recv('BUR', '[{"n":1,"packs":1}]', null, null, 'BL-3')$$, '%rouvrir%', 'soldée : pas de livraison');
select lives_ok($$select cancel_store_receipt((select id from store_receipts where invoice_number = 'F-BUR'), 'Mauvaise quantité')$$, 'entrée annulée après le solde');
select ok((select bool_and(cancelled_at is not null) from purchase_receipts where purchase_order_id = (pg_temp.bc('BUR')).id), 'ses refus et son matériel aussi');
select is(pg_temp.task('store_deliveries'), '1/0', 'le tableau de bord la compte à ressaisir');
select ok((select correctable from purchase_order_follow_up(array[(pg_temp.bc('BUR')).id])), 'à ressaisir');
select is((select count(*)::int from purchase_open_orders(pg_temp.fac())), 1, 'elle revient dans les commandes en cours');
select lives_ok($$select pg_temp.recv('BUR', '[{"n":1,"packs":1},{"n":2,"packs":2}]', null, 'F-BUR')$$, 'bonne quantité saisie');
select lives_ok($$select record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(jsonb_build_object('item_id', pg_temp.item('Papier essai'), 'quantity', 5)),
  pg_temp.sup('Papeterie'), 'F-OFFERT')$$, 'plus rien d''attendu : une entrée à part est possible');

-- Produits de santé : plusieurs lots, refus regroupés -----------------------------------------------
select submit_purchase_request(pg_temp.fac(), 'HEALTH', 'Médicaments', jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('IBU-400'), 'quantity', 10)));
select pg_temp.price(22, 'Médicaments', 2500);
select pg_temp.pass('Médicaments');
select pg_temp.login(20);
select is(pg_temp.buy('Médicaments', 'MED', 10, 2500, 'Grossiste'), 'ISSUED', 'commande de médicaments signée');
select pg_temp.login(22);
select ok((select health from store_deliveries(pg_temp.fac()) where order_id = (pg_temp.bc('MED')).id), 'le magasin l''attend');
select throws_like($$select pg_temp.recv('MED', '[{"n":1,"packs":1}]')$$, 'Ligne 1%numéro de lot obligatoire%', 'lot obligatoire');
select throws_ok($$select pg_temp.recv('MED', jsonb_build_array(jsonb_build_object('n', 1, 'packs', 1, 'batch_number', 'V', 'expiry_date', (current_date - 1)::text)))$$, '22023', null, 'périmé : refusé');
select lives_ok($$select pg_temp.recv('MED', jsonb_build_array(
  jsonb_build_object('n', 1, 'packs', 3, 'batch_number', 'LA', 'expiry_date', (current_date + 500)::text, 'quantity_rejected', 1, 'reject_reason', 'Écrasée'),
  jsonb_build_object('n', 1, 'quantity', 50, 'batch_number', 'LB', 'expiry_date', (current_date + 600)::text, 'quantity_rejected', 2, 'reject_reason', 'Périmées')), null, 'F-MED')$$, 'deux lots');
select is((select quantity_rejected || ' ' || reject_reason from purchase_receipt_items i join purchase_receipts r on r.id = i.purchase_receipt_id where r.purchase_order_id = (pg_temp.bc('MED')).id),
          '3 Écrasée ; Périmées', 'refus regroupés');
select is(pg_temp.left_units('MED'), '650', '350 reçus sur 1 000');
select is((select count(*)::int from pharmacy_receipts), 0, 'rien n''entre directement à la pharmacie');

-- Tout refusé : aucune entrée en stock, la facture reste lisible.
select ok((select v.store_receipt_id is null and v.receipt_id is not null from pg_temp.recv('MED', '[{"n":1,"quantity_rejected":2,"reject_reason":"Emballage ouvert"}]',
  '00000000-0000-4000-8000-00000000c002', 'F-REFUS') as v (store_receipt_id uuid, store_receipt_number varchar, receipt_id uuid, receipt_number varchar)), 'tout refusé : noté sans entrée');
select is((select notes::text from purchase_receipts where notes like 'Facture%'), 'Facture F-REFUS ; Remarque', 'avec le numéro de la facture');
select lives_ok($$select pg_temp.recv('MED', '[]', '00000000-0000-4000-8000-00000000c002')$$, 'double envoi reconnu aussi');
-- Deux commandes sur le même bon de livraison.
select submit_purchase_request(pg_temp.fac(), 'HEALTH', 'Médicaments 2', jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('OMEP-20'), 'quantity', 2)));
select pg_temp.price(22, 'Médicaments 2', 2500);
select pg_temp.pass('Médicaments 2');
select pg_temp.login(20);
select pg_temp.buy('Médicaments 2', 'MED2', 2, 2500, 'Grossiste');
select pg_temp.login(22);
select lives_ok($$select pg_temp.recv('MED2', jsonb_build_array(jsonb_build_object('n', 1, 'packs', 2, 'batch_number', 'LO', 'expiry_date', (current_date + 500)::text)), null, 'F-MED')$$,
  'un même bon peut couvrir deux commandes');

-- Séparation des tâches ------------------------------------------------------------------------
reset role;
insert into user_roles (user_id, role_id, facility_id) select pg_temp.uid(20), id, pg_temp.fac() from roles where code = 'MAGASINIER';
insert into role_permissions (role_id, permission_id) select r.id, p.id from roles r, permissions p where r.code = 'DIRECTEUR' and p.code = 'purchasing.sign_order';
set local role authenticated;
select pg_temp.login(20);
select throws_like($$select pg_temp.recv('MED', '[{"n":1,"packs":1,"batch_number":"X","expiry_date":"12/2028"}]', null, 'F-X')$$, 'Celui qui a préparé la commande%', 'acheteur et magasinier : il ne reçoit pas sa commande');
select throws_like($$select cancel_store_receipt((select id from store_receipts where invoice_number = 'F-MED' and purchase_order_id = (pg_temp.bc('MED')).id), 'x')$$, 'Celui qui a préparé la commande%', 'ni n''annule sa réception');
select ok((select not bool_or(can_receive) from store_deliveries(pg_temp.fac())), 'l''écran ne le lui propose pas');
select pg_temp.ask(16, 'Dépasse', 1, 10000);
select pg_temp.pass('Dépasse');
select pg_temp.login(20);
select pg_temp.buy('Dépasse', 'DEP', 1, 50000);
select pg_temp.login(12);
select is((decide_purchase_order((pg_temp.bc('DEP')).id, 'APPROVED', null, (pg_temp.bc('DEP')).updated_at)).status::text, 'TO_SIGN', 'dépassement accepté');
select ok((select not can_sign from purchase_order_follow_up(array[(pg_temp.bc('DEP')).id])), 'qui accepte le dépassement ne signe pas');
select throws_like($$select pg_temp.sign('DEP', 12)$$, 'Vous avez accepté ce dépassement%', 'la base le refuse aussi');
select is(pg_temp.sign('DEP', 9, 'REFUSED', 'Budget épuisé'), 'REFUSED', 'le directeur financier peut refuser de signer');
select ok((select ended_by = pg_temp.uid(9) and end_reason = 'Budget épuisé' and issued_at is null from purchase_orders where notes = 'DEP'), 'motif gardé');
select pg_temp.login(20);
select is((select quantity_left from purchase_request_progress((pg_temp.da('Dépasse')).id)), 1::bigint, 'l''article reste à commander');

-- Matériel d'un service : il arrive aussi au magasin ------------------------------------------------
select pg_temp.ask(16, 'Lampe', 1, 10000);
select pg_temp.pass('Lampe');
select pg_temp.login(20);
select pg_temp.buy('Lampe', 'LAM', 1, 10000);
select pg_temp.login(16);
select throws_ok($$select pg_temp.get('LAM', 1, p_n => 16)$$, '42501', null, 'le demandeur ne note pas la livraison');
select lives_ok($$select pg_temp.get('LAM', 1)$$, 'le magasinier la note');

-- Pharmacie : elle demande au magasin ----------------------------------------------------------------
select pg_temp.login(15);
create temp table besoin as select * from pharmacy_store_needs(pg_temp.fac()) limit 1;
select ok((select suggested_quantity > 0 from besoin), 'quantité proposée');
select submit_store_request(pg_temp.fac(), 'PHARMACY', 'Réassort', (select jsonb_build_array(jsonb_build_object('item_id', item_id, 'quantity', suggested_quantity)) from besoin));
select is((select n.quantity_awaited || '/' || n.suggested_quantity from pharmacy_store_needs(pg_temp.fac()) n join besoin b using (item_id)), (select suggested_quantity || '/0' from besoin), 'déjà demandé : plus rien à proposer');

-- Facture sans commande : l'entrée au magasin qui porte son numéro est signalée ----------------------------
select pg_temp.login(11);
create temp table f as select * from record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), 'F-BUR', current_date,
  '[{"description":"Papier","quantity":1,"unit_price":11800}]', 11800, null, null, 0, 0, 'Papier');
select matches((select pharmacy_receipt from supplier_invoice_follow_up(array[(select id from f)])), '^BEM.*commande BC', 'livraison retrouvée avec sa commande');

-- Relecture : signature, dépassement et double entrée -----------------------------------------------------
create function pg_temp.order_paper(p_reason text, p_notes text, p_qty int, p_price int, p_ordered int) returns text language plpgsql as $$
begin
  perform pg_temp.login(22);
  perform submit_purchase_request(pg_temp.fac(), 'GENERAL', p_reason, jsonb_build_array(jsonb_build_object('store_item_id', pg_temp.item('Papier essai'), 'quantity', p_qty)));
  perform pg_temp.price(22, p_reason, p_price);
  perform pg_temp.pass(p_reason);
  perform pg_temp.login(20);
  return (create_purchase_order((pg_temp.da(p_reason)).id, pg_temp.sup('Papeterie'),
    jsonb_build_array(jsonb_build_object('request_item_id', pg_temp.dai(p_reason), 'quantity', p_ordered, 'unit_price', p_price)), p_ordered * p_price, null, null, p_notes)).status;
end;
$$;
grant execute on function pg_temp.order_paper(text, text, int, int, int) to authenticated;
select is(pg_temp.order_paper('Papier 2', 'P2', 4, 10000, 2), 'TO_SIGN', 'commande à signer');
select pg_temp.login(11);
select throws_like($$select record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), 'F-TOT', current_date,
  jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci('P2'), 'description', 'Papier', 'quantity', 2, 'unit_price', 10000)), 20000, (pg_temp.bc('P2')).id)$$,
  '%attend la signature%', 'une commande pas signée ne se facture pas');
select pg_temp.login(22);
select throws_like($$select record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(jsonb_build_object('item_id', pg_temp.item('Papier essai'), 'quantity', 5)),
  pg_temp.sup('Papeterie'), 'F-TOT')$$, '%pas encore signée%', 'ni n''entre au magasin par une autre voie');
select pg_temp.sign('P2');
select lives_ok($$select pg_temp.recv('P2', '[{"n":1,"packs":1}]', null, 'F-P2')$$, 'livrée en partie');
select pg_temp.login(20);
select is((end_purchase_order((pg_temp.bc('P2')).id, 'Rupture')).status::text, 'CLOSED', 'soldée');
select is((create_purchase_order((pg_temp.da('Papier 2')).id, pg_temp.sup('Papeterie'),
  jsonb_build_array(jsonb_build_object('request_item_id', pg_temp.dai('Papier 2'), 'quantity', 2, 'unit_price', 15000)), 30000, null, null, 'P2B')).status::text, 'TO_SIGN', 'le reste, plus cher, tient encore');
select throws_like($$select reopen_purchase_order((pg_temp.bc('P2')).id, 'Reste livré')$$, '%montant validé serait dépassé%', 'une commande à signer compte dans le montant engagé');

-- La pharmacie, sans donner le numéro de la commande.
select pg_temp.login(15);
select throws_like($$select record_pharmacy_receipt(pg_temp.fac(), pg_temp.sup('Grossiste'), jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('IBU-400'),
  'batch_number', 'PH1', 'expiry_date', (current_date + 500)::text, 'quantity', 100)), 'F-PH')$$, '%se reçoit au magasin%', 'un produit commandé n''entre pas par la pharmacie');

-- Celui qui a indiqué les prix ne reçoit pas.
reset role;
set local session_replication_role = replica;
update purchase_requests set pricers = pricers || pg_temp.uid(22) where reason = 'Papier 2';
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.sign('P2B');
select pg_temp.login(22);
select throws_ok($$select pg_temp.recv('P2B', '[{"n":1,"packs":1}]', null, 'F-P2B')$$, '42501', null, 'qui a indiqué les prix ne reçoit pas');
select ok((select not can_receive from store_deliveries(pg_temp.fac()) where order_id = (pg_temp.bc('P2B')).id), 'l''écran le sait');

-- Conditionnement changé, fournisseur et article suspendus depuis la commande.
select pg_temp.order_paper('Papier 3', 'P3', 4, 10000, 2);
select pg_temp.sign('P3');
reset role;
update store_items set units_per_purchase_unit = 10 where name = 'Papier essai';
set local role authenticated;
select pg_temp.login(20);
select throws_like($$select create_purchase_order((pg_temp.da('Papier 3')).id, pg_temp.sup('Papeterie'),
  jsonb_build_array(jsonb_build_object('request_item_id', pg_temp.dai('Papier 3'), 'quantity', 1, 'unit_price', 10000)), 10000)$$, '%conditionnement%changé%', 'carton différent : à redemander');
select pg_temp.login(22);
select ok((select packaging_changed from store_deliveries(pg_temp.fac()) where order_id = (pg_temp.bc('P3')).id), 'le magasin est prévenu');
select throws_like($$select pg_temp.recv('P3', '[{"n":1,"packs":2}]', null, 'F-P3')$$, '%Comptez ce qui arrive en unités%', 'les cartons ne se comptent plus');
reset role;
update pharmacy_suppliers set status = 'SUSPENDED', status_reason = 'Essai' where id = pg_temp.sup('Papeterie');
update store_items set status = 'SUSPENDED', status_reason = 'Essai' where name = 'Papier essai';
set local role authenticated;
select lives_ok($$select pg_temp.recv('P3', '[{"n":1,"quantity":10}]', null, 'F-P3')$$, 'une fourniture commandée se reçoit même après une suspension');

-- Verrous ------------------------------------------------------------------------------------------
reset role;
select throws_ok($$update purchase_order_items set store_item_id = null$$, '22023', null, 'ligne de commande figée');
select throws_ok($$update store_receipts set purchase_order_id = null where purchase_order_id is not null$$, '22023', null, 'lien avec la commande figé');
select ok(not has_function_privilege('anon', 'public.sign_purchase_order(uuid,text,text,timestamptz)', 'execute')
          and not has_function_privilege('anon', 'public.receive_store_order(uuid,jsonb,text,text,date,text,uuid)', 'execute')
          and not has_function_privilege('anon', 'public.store_deliveries(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'app.insert_store_receipt(uuid,text,jsonb,uuid,text,text,date,text,uuid,uuid)', 'execute'), 'droits d''exécution');

select * from finish();
rollback;
