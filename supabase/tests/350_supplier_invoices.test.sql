-- Factures des fournisseurs : saisie, doublons, écarts avec la commande et les réceptions, bon à payer, seuil de
-- la direction, annulation, sommes dues, lecture, verrous.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(121);

-- 2 accueil · 9 DF · 11 comptable · 12 directeur · 15 pharmacien · 16 infirmier · 20 acheteur
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.sup(p_like text) returns uuid language sql security definer as $$
  select id from public.pharmacy_suppliers where name like p_like || '%'
$$;
create function pg_temp.bc(p_notes text) returns public.purchase_orders language sql security definer as $$
  select o.* from public.purchase_orders o where o.notes = p_notes
$$;
create function pg_temp.bci(p_notes text, p_n int default 1) returns uuid language sql security definer as $$
  select i.id from public.purchase_order_items i join public.purchase_orders o on o.id = i.purchase_order_id
  where o.notes = p_notes and i.line_number = p_n
$$;
-- La dernière facture de ce numéro, lue sans RLS.
create function pg_temp.ff(p_ref text) returns public.supplier_invoices language sql security definer as $$
  select i.* from public.supplier_invoices i where i.supplier_reference = p_ref order by i.recorded_at desc limit 1
$$;
-- Demande de l'accueil, validée, commandée (prix HT, TVA 18 %) puis livrée.
create function pg_temp.buy(p_notes text, p_qty int, p_price int, p_received int, p_fee int default 0) returns void language plpgsql as $$
declare v_req public.purchase_requests; v_total bigint := p_qty::bigint * p_price + round(p_qty::numeric * p_price * 0.18)::bigint + p_fee;
begin
  perform pg_temp.login(2);
  v_req := public.submit_purchase_request(pg_temp.fac(), 'GENERAL', p_notes, jsonb_build_array(jsonb_build_object(
    'description', 'Article ' || p_notes, 'unit_label', 'pièce', 'quantity', p_qty)));
  perform pg_temp.login(20);
  v_req := public.price_purchase_request(v_req.id, (select jsonb_agg(jsonb_build_object('item_id', i.id, 'estimated_unit_price', ceil(v_total::numeric / p_qty)))
    from public.purchase_request_items i where i.purchase_request_id = v_req.id), v_req.updated_at);
  perform pg_temp.login(9);
  perform public.advise_purchase_request(v_req.id, 'FAVORABLE', 'Utile', v_req.round);
  perform pg_temp.login(12);
  perform public.decide_purchase_request(v_req.id, 'APPROVED', null, (select r.updated_at from public.purchase_requests r where r.id = v_req.id));
  perform pg_temp.login(20);
  perform public.create_purchase_order(v_req.id, pg_temp.sup('Papeterie'), jsonb_build_array(jsonb_build_object(
    'request_item_id', (select id from public.purchase_request_items where purchase_request_id = v_req.id), 'quantity', p_qty, 'unit_price', p_price, 'tax_rate', 18)),
    v_total, null, 'Choix du test', p_notes, null, p_fee);
  perform pg_temp.login(9);
  perform public.sign_purchase_order((pg_temp.bc(p_notes)).id, 'SIGNED', null, (pg_temp.bc(p_notes)).updated_at);
  perform pg_temp.login(20);
  if p_received > 0 then
    perform pg_temp.login(22);
    perform public.receive_store_order((pg_temp.bc(p_notes)).id, jsonb_build_array(jsonb_build_object(
      'order_item_id', pg_temp.bci(p_notes), 'packs', p_received)));
  end if;
end;
$$;
-- Facture d'une commande, une ligne ; p_extra s'ajoute au total imprimé.
create function pg_temp.bill(p_notes text, p_ref text, p_qty int, p_price int, p_fee int default 0, p_aib int default 0, p_extra int default 0,
                             p_key uuid default null) returns public.supplier_invoices language sql as $$
  select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), p_ref, current_date,
    jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci(p_notes), 'quantity', p_qty, 'unit_price', p_price, 'tax_rate', 18)),
    p_qty::bigint * p_price + round(p_qty::numeric * p_price * 0.18)::bigint + p_fee + p_aib + p_extra,
    (pg_temp.bc(p_notes)).id, null, p_fee, p_aib, null, null, p_key)
$$;
-- Facture libre d'Équipement Démo, qui n'a pas de commande ; p_order : rattachée à une commande de la papeterie.
create function pg_temp.any(p_ref text, p_price numeric, p_total bigint, p_qty int default 1, p_rate numeric default 0, p_aib bigint default 0,
                            p_deduction bigint default 0, p_ttc boolean default false, p_replaces uuid default null, p_order uuid default null)
returns public.supplier_invoices language sql as $$
  select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup(case when p_order is null then 'Équipement' else 'Papeterie' end), p_ref, current_date,
    jsonb_build_array(jsonb_build_object('description', 'Travaux', 'quantity', p_qty, 'unit_price', p_price, 'tax_rate', p_rate)), p_total, p_order,
    current_date + 10, 0, p_aib, 'Travaux', null, null, p_deduction, p_ttc, p_replaces)
$$;
-- Facture sans commande, une ligne sans TVA.
create function pg_temp.free(p_ref text, p_amount bigint, p_date date default current_date, p_subject text default 'Électricité')
returns public.supplier_invoices language sql as $$
  select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), p_ref, p_date,
    jsonb_build_array(jsonb_build_object('description', 'Consommation', 'quantity', 1, 'unit_price', p_amount)), p_amount, null, null, 0, 0, p_subject)
$$;
create function pg_temp.issues(p_ref text) returns jsonb language sql security definer as $$
  select app.supplier_invoice_issues(pg_temp.ff(p_ref))
$$;
create function pg_temp.decide(p_n int, p_ref text, p_decision text default 'APPROVED', p_why text default null) returns text language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  return (public.decide_supplier_invoice((pg_temp.ff(p_ref)).id, p_decision, p_why, (pg_temp.ff(p_ref)).updated_at, pg_temp.issues(p_ref))).status;
end;
$$;
create function pg_temp.codes(p_ref text) returns text language sql as $$
  select coalesce(string_agg(x ->> 'code', ',' order by n), '') from public.supplier_invoice_follow_up(array[(pg_temp.ff(p_ref)).id]) f,
    jsonb_array_elements(f.issues) with ordinality as e (x, n)
$$;
create function pg_temp.missing(p_ref text) returns text language sql as $$
  select array_to_string(f.missing, ',') from public.supplier_invoice_follow_up(array[(pg_temp.ff(p_ref)).id]) f
$$;

grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;
select pg_temp.buy('A', 10, 1000, 6, 500);
select pg_temp.buy('B', 10, 1000, 10);
select pg_temp.buy('C', 10, 1000, 0);
select pg_temp.buy('G', 10, 100000, 10);

-- ------------------------------------------------------------ droits de saisie
select pg_temp.login(20);
select throws_ok($$select pg_temp.bill('A', 'F-1', 6, 1000)$$, '42501', null, 'le responsable des achats ne saisit pas de facture');
select pg_temp.login(9);
select throws_ok($$select pg_temp.bill('A', 'F-1', 6, 1000)$$, '42501', null, 'le directeur financier ne saisit pas de facture');
select pg_temp.login(2);
select throws_ok($$select pg_temp.free('F-1', 1000)$$, '42501', null, 'l''accueil ne saisit pas de facture');

-- ------------------------------------------------- à facturer, préremplissage
select pg_temp.login(11);
select results_eq($$select order_number, amount_to_invoice from public.purchase_orders_to_invoice(pg_temp.fac()) where delivered order by 1$$,
  $$select (pg_temp.bc(n)).order_number::text, a::numeric from (values ('A', 7080), ('B', 11800), ('G', 1180000)) v (n, a) order by 1$$,
  'les commandes livrées sans facture sont listées, au prorata du reçu ; pas celle qui n''est pas livrée');
select results_eq($$select quantity_received, quantity_invoiced from public.purchase_order_invoicing((pg_temp.bc('A')).id)$$,
  $$values (6.00::numeric, 0::bigint)$$, 'reçu et facturé, article par article');

-- ------------------------------------------------------------ saisie conforme
select lives_ok($$select pg_temp.bill('A', 'F-001', 6, 1000, 500, 60, 3, '00000000-0000-4000-8000-00000000f001')$$,
  'le comptable saisit une facture conforme, avec AIB et arrondi');
select is((pg_temp.ff('F-001')).invoice_number::text, 'FF-' || extract(year from current_date) || '-000001', 'numéro FF');
select results_eq($$select i.subtotal, i.tax_amount, i.delivery_fee, i.aib_amount, i.rounding, i.total_amount, i.due_date from public.supplier_invoices i$$,
  $$values (6000::numeric, 1080::numeric, 500::numeric, 60::numeric, 3::numeric, 7643::numeric, current_date + 30)$$,
  'montants recopiés, échéance selon le délai convenu');
select is((select description || '/' || unit_label from public.supplier_invoice_items), 'Article A/pièce', 'l''article vient de la commande');
select is(pg_temp.codes('F-001'), '', 'aucun écart');
select is(pg_temp.missing('F-001'), 'FINANCE', 'le directeur financier suffit');
select is((pg_temp.bill('A', 'F-001', 6, 1000, 500, 60, 3, '00000000-0000-4000-8000-00000000f001')).id, (pg_temp.ff('F-001')).id,
  'le même envoi répété rend la même facture');
select throws_ok($$select pg_temp.bill('A', 'F-002', 5, 1000, 0, 0, 0, '00000000-0000-4000-8000-00000000f001')$$, '22023', null,
  'le même envoi ne sert pas pour une autre facture');
select is_empty($$select 1 from public.purchase_orders_to_invoice(pg_temp.fac()) where delivered and order_id = (pg_temp.bc('A')).id$$,
  'la part reçue de la commande A est facturée');

-- ------------------------------------------------------------------- refus de saisie
select throws_ok($$select pg_temp.bill('A', 'f 001', 1, 1000)$$, '23505', null, 'la même facture, écrite autrement, ne se saisit pas deux fois');
select lives_ok($$select pg_temp.free('f-001', 900, (date_trunc('year', current_date) - interval '40 days')::date, 'Facture de l''an dernier')$$,
  'le même numéro une autre année est une autre facture');
select throws_ok($$select pg_temp.bill('A', 'F-003', 1, 1000, 0, 0, 11)$$, '22023', null, 'le total imprimé doit suivre les lignes, à 10 FCFA près');
select throws_ok($$select pg_temp.free('F-003', 900, current_date + 1)$$, '22023', null, 'pas de facture datée de demain');
select throws_ok($$select pg_temp.free('F-003', 900, current_date, ' ')$$, '22023', null, 'sans commande, l''objet est obligatoire');
select throws_ok($$select pg_temp.free(' - ', 900)$$, '22023', null, 'le numéro de la facture est obligatoire');
select throws_ok($$select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Équipement'), 'F-9', current_date,
  jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci('A'), 'quantity', 1, 'unit_price', 1000)), 1000, (pg_temp.bc('A')).id)$$,
  '22023', null, 'le fournisseur est celui de la commande');
select throws_ok($$select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), 'F-9', current_date,
  jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci('B'), 'quantity', 1, 'unit_price', 1000)), 1000, (pg_temp.bc('A')).id)$$,
  '22023', null, 'un article d''une autre commande est refusé');
select throws_ok($$select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), 'F-9', current_date,
  jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci('A'), 'quantity', 1, 'unit_price', 1000),
                    jsonb_build_object('order_item_id', pg_temp.bci('A'), 'quantity', 1, 'unit_price', 1000)), 2000, (pg_temp.bc('A')).id)$$,
  '22023', null, 'un article ne figure pas deux fois');
select throws_ok($$select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), 'F-9', current_date, '[]', 1000, null, null, 0, 0, 'x')$$,
  '22023', null, 'une facture a au moins une ligne');
select throws_ok($$select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), 'F-9', current_date,
  '[{"description":"x","quantity":1,"unit_price":1000}]', 1000, null, current_date - 1, 0, 0, 'x')$$,
  '22023', null, 'la date limite ne précède pas la facture');
select pg_temp.login(20);
select public.end_purchase_order((pg_temp.bc('C')).id, 'Rupture');
select pg_temp.login(11);
select throws_ok($$select pg_temp.bill('C', 'F-9', 1, 1000)$$, '22023', null, 'une commande annulée ne se facture pas');

-- -------------------------------------------------------------------- écarts
select pg_temp.bill('A', 'F-010', 5, 1200, 400);
select is(pg_temp.codes('F-010'), 'OVER_ORDERED,OVER_RECEIVED,PRICE,DELIVERY_FEE,OVER_TOTAL', 'écarts cumulés avec la facture précédente');
select results_eq($$select (x ->> 'expected')::numeric, (x ->> 'actual')::numeric from public.supplier_invoice_follow_up(array[(pg_temp.ff('F-010')).id]) f,
  jsonb_array_elements(f.issues) x$$,
  $$values (10::numeric, 11::numeric), (6.00, 11), (1180, 1416), (500, 900), (12300, 15063)$$, 'attendu et facturé, chiffrés');
select is(pg_temp.codes('F-001'), '', 'la première facture reste sans écart');
select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), 'F-011', current_date,
  '[{"description":"Agrafes","quantity":1,"unit_price":7643}]', 7643, (pg_temp.bc('B')).id);
select is(pg_temp.codes('F-011'), 'NOT_ORDERED,DUPLICATE', 'article absent du bon, et même montant que F-001');
select throws_ok($$select pg_temp.decide(9, 'F-010')$$, '22023', null, 'un écart oblige à écrire pourquoi');

-- ------------------------------------------------------------------ bon à payer
select throws_ok($$select pg_temp.decide(11, 'F-001')$$, '42501', null, 'le comptable ne donne pas le bon à payer');
select throws_ok($$select pg_temp.decide(20, 'F-001')$$, '42501', null, 'ni le responsable des achats');
select throws_ok($$select pg_temp.decide(12, 'F-001')$$, '42501', null, 'l''accord du directeur n''est pas attendu ici');
select pg_temp.login(9);
select ok((select can_decide from public.supplier_invoice_follow_up(array[(pg_temp.ff('F-001')).id])), 'le directeur financier peut décider');
select throws_ok($$select public.decide_supplier_invoice((pg_temp.ff('F-001')).id, 'APPROVED', null, now() - interval '1 hour')$$, '40001', null,
  'on décide sur la version lue');
select throws_ok($$select pg_temp.decide(9, 'F-001', 'PEUT-ETRE')$$, '22023', null, 'décision inconnue');
select is(pg_temp.decide(9, 'F-001'), 'APPROVED', 'bon à payer donné');
select throws_ok($$select pg_temp.decide(9, 'F-001')$$, '22023', null, 'on ne décide pas deux fois');
select is(pg_temp.decide(9, 'F-010', 'APPROVED', 'Hausse acceptée par téléphone'), 'APPROVED', 'avec une raison, un écart se paie');
select is((select jsonb_array_length(decision_issues) from public.supplier_invoices where supplier_reference = 'F-010'), 5, 'les écarts connus sont gardés');
select throws_ok($$select pg_temp.decide(9, 'F-011', 'REFUSED')$$, '22023', null, 'un refus porte un motif');
select is(pg_temp.decide(9, 'F-011', 'REFUSED', 'Jamais commandé'), 'REFUSED', 'facture refusée');
select is(pg_temp.codes('F-011'), '', 'une facture refusée n''a plus d''écart à traiter');

-- ---------------------------------------------------------- accord de la direction
select pg_temp.login(11);
select pg_temp.free('L-1', 499999, current_date, 'Loyer');
select pg_temp.free('L-2', 500000, current_date, 'Loyer');
select is(pg_temp.missing('L-1'), 'FINANCE', 'sans commande, sous le seuil : le directeur financier');
select is(pg_temp.missing('L-2'), 'FINANCE,DIRECTION', 'sans commande, à partir du seuil : le directeur aussi');
select is(pg_temp.decide(12, 'L-2', 'APPROVED', 'Loyer, sans rapport avec les commandes'), 'TO_APPROVE', 'le directeur peut s''engager le premier');
select is(pg_temp.decide(9, 'L-2', 'APPROVED', 'Loyer'), 'APPROVED', 'puis le directeur financier');
select pg_temp.login(11);
select pg_temp.bill('G', 'G-1', 10, 100000);
select is(pg_temp.missing('G-1'), 'FINANCE', 'conforme à une commande déjà validée par les deux : le directeur financier suffit');
select is(pg_temp.decide(9, 'G-1'), 'APPROVED', 'bon à payer');
select pg_temp.login(11);
select pg_temp.bill('G', 'G-2', 2, 100000);
select is(pg_temp.missing('G-2'), 'FINANCE,DIRECTION', 'au-delà de la commande et du seuil : les deux');
select is(pg_temp.decide(9, 'G-2', 'APPROVED', 'Livraison en plus'), 'TO_APPROVE', 'un seul accord ne suffit pas');
select throws_ok($$select pg_temp.decide(9, 'G-2', 'APPROVED', 'Encore')$$, '42501', null, 'la même personne ne s''engage pas deux fois');
select is(pg_temp.decide(12, 'G-2', 'REFUSED', 'Rien de plus n''a été livré'), 'REFUSED', 'le directeur peut refuser');
select pg_temp.login(11);
select is((pg_temp.bill('G', 'G-2', 2, 100000)).status::text, 'TO_APPROVE', 'une facture refusée peut être saisie de nouveau');

-- ---------------------------------------------------------------- annulation
select throws_ok($$select public.cancel_supplier_invoice((pg_temp.ff('F-001')).id, 'Erreur')$$, '42501', null,
  'après le bon à payer, le comptable n''annule plus');
select throws_ok($$select public.cancel_supplier_invoice((pg_temp.ff('G-2')).id, ' ')$$, '22023', null, 'une annulation porte un motif');
select is((public.cancel_supplier_invoice((pg_temp.ff('G-2')).id, 'Mal saisie')).status::text, 'CANCELLED', 'le comptable annule tant qu''elle attend');
select throws_ok($$select public.cancel_supplier_invoice((pg_temp.ff('G-2')).id, 'Encore')$$, '22023', null, 'une seule fois');
select pg_temp.login(9);
select throws_ok($$select public.cancel_supplier_invoice((pg_temp.ff('L-1')).id, 'Non')$$, '42501', null, 'le directeur financier refuse, il n''annule pas une saisie');
select is((public.cancel_supplier_invoice((pg_temp.ff('F-010')).id, 'Le fournisseur la refait')).status::text, 'CANCELLED', 'il revient sur son bon à payer');

-- ---------------------------------------------------------------- sommes dues
select results_eq($$select approved_count, approved_amount, overdue_amount, next_due_date, waiting_count, waiting_amount
  from public.supplier_balances(pg_temp.fac())$$,
  $$values (3::bigint, 7643::numeric + 500000 + 1180000, 0::numeric, current_date + 30, 2::bigint, 900::numeric + 499999)$$,
  'à payer, en retard et à valider, par fournisseur');
select is(pg_temp.decide(9, 'f-001'), 'APPROVED', 'la facture de l''an dernier reçoit son bon à payer');
select ok((select overdue_amount = 900 from public.supplier_balances(pg_temp.fac())), 'échéance passée : en retard');

-- --------------------------------------------------- facture notée à la pharmacie
select pg_temp.login(15);
select lives_ok($$select public.record_pharmacy_receipt(pg_temp.fac(), (select id from public.pharmacy_suppliers where supplies_health_products and status = 'APPROVED' limit 1),
  jsonb_build_array(jsonb_build_object('product_id', (select id from public.pharmacy_products where status = 'ACTIVE' order by code limit 1), 'batch_number', 'FF1',
    'expiry_date', (current_date + 700)::text, 'quantity', 5)), 'PH/77')$$, 'réception sans commande à la pharmacie');
select pg_temp.login(11);
select public.record_supplier_invoice(pg_temp.fac(), (select id from public.pharmacy_suppliers where supplies_health_products and status = 'APPROVED' limit 1),
  'ph-77', current_date, '[{"description":"Médicaments","quantity":1,"unit_price":5000}]', 5000, null, current_date + 30, 0, 0, 'Médicaments urgents');
select ok((select pharmacy_receipt like 'REC-%' from public.supplier_invoice_follow_up(array[(pg_temp.ff('ph-77')).id])),
  'la réception de la pharmacie qui porte ce numéro est retrouvée');

-- ------------------------------------- remise, prix taxes comprises, AIB
select pg_temp.login(11);
select lives_ok($$select pg_temp.any('E-1', 100000, 95000, p_deduction => 5000)$$, 'une remise en bas de facture se déduit');
select lives_ok($$select pg_temp.any('E-2', 1000, 100000, 100, 18, p_ttc => true)$$, 'des prix taxes comprises se recopient tels quels');
select results_eq($$select subtotal, tax_amount, rounding from public.supplier_invoices where supplier_reference = 'E-2'$$,
  $$values (84746::numeric, 15254::numeric, 0::numeric)$$, 'la TVA en est extraite');
select is((select line_subtotal + line_tax from public.supplier_invoice_items where supplier_invoice_id = (pg_temp.ff('E-2')).id), 100000::numeric, 'comme sur la ligne');
select lives_ok($$select pg_temp.any('E-3', 847.46, 200000, 200, 18)$$, 'un prix hors taxes a deux décimales au plus');
select throws_ok($$select pg_temp.any('E-4', 847.461, 100000, 100, 18)$$, '22023', null, 'pas trois');
select throws_ok($$select pg_temp.any('E-4', 1000, 0, p_deduction => 1000)$$, '22023', null, 'la somme déduite laisse quelque chose à payer');
select pg_temp.any('E-5', 1, 900000001, p_aib => 900000000);
select is(pg_temp.codes('E-5'), 'AIB', 'un AIB de plus de 5 % est un écart');
select is(pg_temp.missing('E-5'), 'FINANCE,DIRECTION', 'et ne fait pas échapper au seuil');
select throws_ok($$select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Équipement'), 'E-6', current_date,
  '[{"description":"x","quantity":1,"unit_price":1000}]', 1000, null, null, 0, 0, 'x')$$, '22023', null, 'sans délai convenu, la date limite s''écrit');

-- --------------------------- découpage, doublon, refus déjà donné, correction
select pg_temp.any('S-1', 300000, 300000);
select is(pg_temp.codes('S-1'), 'SPLIT', 'avec les factures voisines du même fournisseur, le seuil est atteint');
select is(pg_temp.missing('S-1'), 'FINANCE', 'le directeur financier l''explique');
select pg_temp.any('S-2', 299995, 299995);
select matches(pg_temp.codes('S-2'), 'DUPLICATE', 'même montant à 10 FCFA près : doublon possible');
select is(pg_temp.decide(9, 'S-1', 'REFUSED', 'Pas de travaux constatés'), 'REFUSED', 'refus');
select pg_temp.login(11);
select pg_temp.any('S-1', 300000, 300000);
select matches(pg_temp.codes('S-1'), 'ALREADY_REFUSED', 'ressaisie telle quelle : le refus est rappelé');
select public.cancel_supplier_invoice((pg_temp.ff('S-1')).id, 'x');
select throws_ok($$select pg_temp.any('S-3', 1, 1, p_replaces => (pg_temp.ff('S-2')).id)$$, '22023', null, 'on ne corrige qu''une facture close');
select pg_temp.any('S-1', 300000, 300000, p_replaces => (select id from public.supplier_invoices where supplier_reference = 'S-1' and status = 'REFUSED'));
select unalike(pg_temp.codes('S-1'), '%ALREADY%', 'une correction annoncée ne se répète pas en écart');
select ok((select replaces like '%Pas de travaux constatés' from public.supplier_invoice_follow_up(array[(pg_temp.ff('S-1')).id])), 'elle rappelle le motif du refus');
select ok((select replaced from public.supplier_invoice_follow_up(array(select id from public.supplier_invoices where supplier_reference = 'S-1' and status = 'REFUSED'))),
  'la facture refusée est notée comme corrigée');

-- ------------------- commande annulée, hors commande, commande oubliée, accord figé
select pg_temp.buy('H', 10, 100000, 0);
select pg_temp.buy('J', 10, 100000, 10);
select pg_temp.login(11);
select pg_temp.free('H-0', 1000, current_date, 'Acompte');
select matches(pg_temp.codes('H-0'), 'ORDER_OPEN', 'sans commande alors qu''il y en a une : c''est dit');
select ok((select detail like '%' || (pg_temp.bc('H')).order_number || '%' from public.supplier_invoice_follow_up(array[(pg_temp.ff('H-0')).id]) f,
  jsonb_to_recordset(f.issues) x (code text, detail text) where code = 'ORDER_OPEN'), 'avec son numéro');
select ok((select not delivered from public.purchase_orders_to_invoice(pg_temp.fac()) where order_id = (pg_temp.bc('H')).id), 'pas encore livrée');
select pg_temp.any('H-1', 600000, 600000, p_order => (pg_temp.bc('H')).id);
select is(pg_temp.missing('H-1'), 'FINANCE,DIRECTION', 'hors commande au-delà du seuil : la direction aussi');
select pg_temp.bill('H', 'H-2', 10, 100000);
select pg_temp.login(20);
select public.end_purchase_order((pg_temp.bc('H')).id, 'Rupture');
select matches(pg_temp.codes('H-2'), '^ORDER_CANCELLED', 'commande annulée après la facture : un écart');
select is(pg_temp.missing('H-2'), 'FINANCE,DIRECTION', 'et l''accord de la direction');
select pg_temp.login(11);
select pg_temp.bill('J', 'J-1', 10, 100000);
select pg_temp.bill('J', 'J-2', 2, 100000);
select throws_ok($$select pg_temp.login(9), public.decide_supplier_invoice((pg_temp.ff('J-2')).id, 'APPROVED', 'x', (pg_temp.ff('J-2')).updated_at, '[]')$$,
  '40001', null, 'on décide sur les écarts lus');
select is(pg_temp.decide(9, 'J-2', 'APPROVED', 'Livraison en plus'), 'TO_APPROVE', 'la direction est attendue');
select pg_temp.login(11);
select public.cancel_supplier_invoice((pg_temp.ff('J-1')).id, 'Mal saisie');
select is(pg_temp.missing('J-2'), 'DIRECTION', 'elle le reste quand l''autre facture disparaît');
select is(pg_temp.decide(12, 'J-2', 'APPROVED', 'Vu'), 'APPROVED', 'et la facture aboutit');
select pg_temp.login(11);
select throws_like($$select pg_temp.bill('J', 'J-2', 1, 100000)$$, '%déjà enregistrée (FF-%', 'le doublon refusé est nommé');

-- ------------------------------------------- acompte, livraisons égales, bon retiré
select pg_temp.buy('K', 10, 10000, 10);
select pg_temp.buy('M', 10, 10000, 10);
select pg_temp.login(11);
select pg_temp.any('K-1', 30000, 30000, p_order => (pg_temp.bc('K')).id);
select pg_temp.bill('K', 'K-2', 10, 10000);
select is(pg_temp.codes('K-2'), 'OVER_TOTAL', 'un acompte oublié dans la facture finale se voit');
select public.cancel_supplier_invoice((pg_temp.ff('K-2')).id, 'Acompte oublié');
select lives_ok($$select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), 'K-3', current_date,
  jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci('K'), 'quantity', 10, 'unit_price', 10000, 'tax_rate', 18)), 88000,
  (pg_temp.bc('K')).id, null, 0, 0, null, null, null, 30000)$$, 'la facture finale déduit l''acompte');
select is(pg_temp.codes('K-3'), '', 'et n''a plus d''écart');
select pg_temp.bill('M', 'M-1', 5, 10000);
select pg_temp.bill('M', 'M-2', 5, 10000);
select is(pg_temp.codes('M-2'), '', 'deux livraisons égales ne sont pas un doublon');
select throws_ok($$select pg_temp.login(9), public.decide_supplier_invoice((pg_temp.ff('K-1')).id, 'APPROVED', 'x', (pg_temp.ff('K-1')).updated_at)$$,
  '40001', null, 'décider sans avoir lu les écarts est refusé');
select pg_temp.decide(9, 'M-1');
select public.cancel_supplier_invoice((pg_temp.ff('M-1')).id, 'Erreur');
select pg_temp.login(11);
select public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), 'M-1', current_date,
  jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci('M'), 'quantity', 5, 'unit_price', 10000, 'tax_rate', 18)), 59000,
  (pg_temp.bc('M')).id, null, 0, 0, null, null, null, 0, false, (pg_temp.ff('M-1')).id);
select is(pg_temp.codes('M-1'), 'ALREADY_APPROVED', 'un bon à payer retiré se rappelle, même corrigé');
select pg_temp.any('N-1', 800000, 400000, p_deduction => 400000);
select is(pg_temp.missing('N-1'), 'FINANCE,DIRECTION', 'le seuil porte sur le montant avant déduction');

-- -------------------------------------------------------------- lecture, verrous
select pg_temp.login(20);
select isnt_empty($$select 1 from public.supplier_invoices$$, 'le responsable des achats lit les factures');
select ok(not (select can_decide from public.supplier_invoice_follow_up(array[(pg_temp.ff('L-1')).id])), 'sans pouvoir décider');
select pg_temp.login(2);
select is_empty($$select 1 from public.supplier_invoices$$, 'l''accueil ne lit pas les factures');
select is_empty($$select 1 from public.supplier_invoice_items$$, 'ni leurs lignes');
select is_empty($$select 1 from public.supplier_invoice_follow_up(array[(pg_temp.ff('L-1')).id])$$, 'ni leur suivi');
select throws_ok($$select public.supplier_balances(pg_temp.fac())$$, '42501', null, 'ni les sommes dues');
select throws_ok($$select public.purchase_orders_to_invoice(pg_temp.fac())$$, '42501', null, 'ni les montants à facturer');
select throws_ok($$select public.purchase_order_invoicing((pg_temp.bc('A')).id)$$, 'P0002', null, 'ni les quantités facturées');
select throws_ok($$select public.cancel_supplier_invoice((pg_temp.ff('L-1')).id, 'x')$$, 'P0002', null, 'une facture illisible est introuvable');
select throws_ok($$insert into public.supplier_invoices (id) values (gen_random_uuid())$$, '42501', null, 'aucune écriture directe');
reset role;
select throws_ok($$update public.supplier_invoices set total_amount = 1, subtotal = 1 where supplier_reference = 'L-1'$$, '22023', null, 'une facture ne se modifie pas');
select throws_ok($$update public.supplier_invoices set supplier_reference = 'L-9' where supplier_reference = 'L-1'$$, '22023', null, 'pas même son numéro');
select throws_ok($$update public.supplier_invoices set status = 'TO_APPROVE', approved_at = null where supplier_reference = 'G-1'$$, '22023', null,
  'un bon à payer ne se retire que par une annulation');
select throws_ok($$delete from public.supplier_invoices$$, '22023', null, 'rien ne s''efface');
select throws_ok($$update public.supplier_invoice_items set quantity = 2$$, '22023', null, 'une ligne ne se modifie pas');
select throws_ok($$truncate public.supplier_invoice_items$$, '22023', null, 'ni en masse');
select ok(not has_function_privilege('service_role', 'public.decide_supplier_invoice(uuid, text, text, timestamptz, jsonb)', 'execute'),
  'chaque geste est signé par une personne');
select is((select count(*)::int from public.audit_logs where module = 'purchasing' and table_name = 'supplier_invoices' and action = 'INSERT'),
  (select count(*)::int from public.supplier_invoices), 'chaque facture laisse sa trace dans le journal');

select * from finish();
rollback;
