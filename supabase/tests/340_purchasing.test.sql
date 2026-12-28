-- Achats : droits, fournisseurs, demandes, avis et accord du directeur, devis, commandes (dépassement),
-- réceptions générales et de la pharmacie, séparation des tâches, verrous, lecture.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(323);

-- 22 magasinier · 2 accueil · 4 caissier · 5 médecin · 9 DF · 11 comptable · 12 directeur · 15 pharmacien · 16 infirmier · 20 acheteur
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

-- ---------------------------------------------------------------- droits
select is((select array_agg(p.code::text order by p.code) from role_permissions rp join roles r on r.id = rp.role_id
           join permissions p on p.id = rp.permission_id where r.code = 'ACHETEUR'),
          array['hr.self', 'purchasing.manage_suppliers', 'purchasing.order', 'purchasing.view', 'store.request', 'store.view'], 'droits du responsable des achats');
select is((select array_agg(r.code::text order by r.code) from role_permissions rp join roles r on r.id = rp.role_id
           join permissions p on p.id = rp.permission_id where p.code = 'purchasing.approve'),
          array['DIRECTEUR_FINANCIER'], 'validation finances : directeur financier');
select is((select array_agg(r.code::text order by r.code) from role_permissions rp join roles r on r.id = rp.role_id
           join permissions p on p.id = rp.permission_id where p.code = 'purchasing.approve_high'),
          array['DIRECTEUR'], 'validation direction : directeur');
select ok(not exists (select 1 from role_permissions rp join roles r on r.id = rp.role_id
           join permissions p on p.id = rp.permission_id where p.module = 'purchasing' and r.code in ('CAISSIER', 'AIDE_SOIGNANT')),
          'caissier et aide-soignant n''ont aucun droit d''achat');

set local role authenticated;

-- ---------------------------------------------------------------- paramètres
select pg_temp.login(20);
select throws_ok($$select set_purchasing_settings(1, 1, 1)$$, '42501', null, 'l''acheteur ne règle pas les seuils');
select pg_temp.login(9);
select throws_ok($$select set_purchasing_settings(500000, 10, 3)$$, '42501', null, 'ni le DF, que le seuil encadre');
select pg_temp.login(12);
select throws_ok($$select set_purchasing_settings(500000, 101, 3)$$, '22023', null, 'tolérance limitée à 100 %');
select throws_ok($$select set_purchasing_settings(500000, 10, 0)$$, '22023', null, 'au moins un devis');
select is((set_purchasing_settings(400000, 5, 2)).quotes_required, 2, 'le directeur règle les achats');
select is((set_purchasing_settings(500000, 10, 3)).high_value_threshold, 500000::numeric, 'et les modifie');
select is((select count(*)::int from purchasing_settings), 1, 'une seule ligne de réglages');

-- ---------------------------------------------------------------- fournisseurs
select pg_temp.login(5);
select throws_ok($$select save_general_supplier(null, 'X', 'OTHER')$$, '42501', null, 'un médecin ne crée pas de fournisseur');
select is((select count(*)::int from pharmacy_suppliers), 0, 'et ne les lit pas');
select pg_temp.login(20);
select is((select count(*)::int from pharmacy_suppliers), 4, 'l''acheteur lit tous les fournisseurs');
select throws_ok($$select save_general_supplier(null, ' ', 'OTHER')$$, '22023', null, 'nom obligatoire');
select throws_ok($$select save_general_supplier(null, 'X', 'OTHER', true)$$, '22023', null, 'suspension : motif obligatoire');
select throws_ok($$select save_general_supplier(null, 'X', 'OTHER', p_email => 'non')$$, '22023', null, 'courriel contrôlé');
select throws_ok($$select save_general_supplier(null, 'X', 'OTHER', p_payment_days => 400)$$, '22023', null, 'délai de paiement contrôlé');
select ok((select status = 'APPROVED' and approved_by = pg_temp.uid(20) and not supplies_health_products and payment_days = 15
           from save_general_supplier(null, 'Garage Essai', 'OTHER', p_payment_days => 15)), 'fournisseur général créé, utilisable');
select throws_ok($$select save_general_supplier(null, 'Garage Essai', 'OTHER')$$, '23505', null, 'pas deux fois le même nom');
select throws_ok($$select save_general_supplier(pg_temp.sup('Garage'), 'Garage', 'OTHER', p_expected_updated_at => now() - interval '1 day')$$,
                 '40001', null, 'fiche modifiée entre-temps');
select throws_ok($$select save_general_supplier(pg_temp.sup('Grossiste'), 'G', 'OTHER')$$, '42501', null,
                 'la fiche d''un fournisseur de la pharmacie reste au pharmacien');
select is((save_general_supplier(pg_temp.sup('Garage'), 'Garage Essai', 'OTHER', true, 'Litige',
           p_expected_updated_at => (select updated_at from pharmacy_suppliers where name = 'Garage Essai'))).status::text,
          'SUSPENDED', 'suspension par les achats');
select is((set_supplier_payment_days(pg_temp.sup('Grossiste'), 60, (select updated_at from pharmacy_suppliers where name like 'Grossiste%'))).payment_days,
          60, 'délai de paiement d''un fournisseur de la pharmacie noté par les achats');
select throws_ok($$select add_health_supplier(pg_temp.sup('Papeterie'))$$, '42501', null, 'l''acheteur n''ajoute pas un fournisseur de santé');
select pg_temp.login(15);
select throws_ok($$select add_health_supplier(pg_temp.sup('Garage'))$$, '22023', null, 'fournisseur suspendu par les achats');
select throws_ok(format($$select record_pharmacy_receipt(%L, %L, jsonb_build_array(jsonb_build_object('product_id', %L::uuid,
  'batch_number', 'Z', 'expiry_date', (current_date + 400)::text, 'quantity', 1, 'unit_cost', 10)), 'F1')$$,
  pg_temp.fac(), pg_temp.sup('Papeterie'), pg_temp.prod('OMEP-20')), '22023', null, 'la pharmacie ne reçoit pas d''un fournisseur général');
select ok((select supplies_health_products and status = 'PENDING' and approved_by is null
           from add_health_supplier(pg_temp.sup('Équipement'))), 'le pharmacien prend un fournisseur, à agréer');

-- ---------------------------------------------------------------- demandes
select pg_temp.login(4);
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '[]')$$, '42501', null, 'le caissier ne demande pas d''achat');
select pg_temp.login(16);
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'HEALTH', 'Non', '[]')$$, '42501', null,
                 'produits de santé : le pharmacien seulement');
select throws_ok($$select submit_purchase_request(gen_random_uuid(), 'GENERAL', 'Non', '[]')$$, '42501', null, 'autre établissement refusé');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', '  ', '[]')$$, '22023', null, 'raison obligatoire');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '[]')$$, '22023', null, 'au moins un article');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '{}')$$, '22023', null, 'liste illisible');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '[1]')$$, '22023', null, 'ligne illisible');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '[{"description":"A","quantity":1,"estimated_unit_price":5}]')$$, '22023',
                 'Ligne 1 : le prix n''est pas saisi par le demandeur, c''est le responsable des achats qui l''indique.', 'le demandeur ne donne pas de prix');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '[{"description":"A","quantity":1.5}]')$$, '22023', null, 'quantité entière');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '[{"quantity":1}]')$$, '22023', null, 'désignation obligatoire');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '[{"description":"A","quantity":1}]', p_needed_by => current_date - 2)$$,
                 '22023', null, 'date souhaitée passée');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '[{"description":"A","quantity":1}]', p_service_id => gen_random_uuid())$$,
                 '22023', null, 'service inconnu');
select throws_ok(format($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Non', '[{"description":"A","product_id":"%s","quantity":1}]')$$, pg_temp.prod('OMEP-20')),
                 '22023', null, 'pas de médicament dans un achat général');
select ok((select request_number like 'DA%' and status = 'TO_PRICE' and estimated_total = 0 and requested_by = pg_temp.uid(16)
           from submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Fournitures',
             '[{"description":"Ramettes","unit_label":"carton","quantity":2},{"description":"Stylos","quantity":60}]',
             p_submission_id => '00000000-0000-4000-8000-00000000aaaa')), 'demande enregistrée sans prix, à chiffrer');
select is((submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Fournitures', '[]', p_submission_id => '00000000-0000-4000-8000-00000000aaaa')).id,
          (pg_temp.da('Fournitures')).id, 'double envoi : même demande');
select pg_temp.login(2);
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'F', '[]', p_submission_id => '00000000-0000-4000-8000-00000000aaaa')$$,
                 '22023', null, 'clé d''envoi d''un autre refusée');
select is((select count(*)::int from purchase_requests), 0, 'on ne voit pas la demande d''un autre');
select throws_ok($$select cancel_purchase_request((pg_temp.da('Fournitures')).id, 'x')$$, 'P0002', null, 'ni ne la retire');
select pg_temp.login(16);
select is((select count(*)::int from purchase_request_items), 2, 'le demandeur voit ses lignes');
select is((update_purchase_request((pg_temp.da('Fournitures')).id, 'Fournitures', '[{"description":"Ramettes","unit_label":"carton","quantity":10}]',
           null, null, 'URGENT', (pg_temp.da('Fournitures')).updated_at)).round, 2, 'modification : nouvelle version');
select is(pg_temp.price(16, 'Fournitures', 10000), 'SUBMITTED', 'chiffrée par les achats : à valider');
select is((pg_temp.da('Fournitures')).estimated_total, 100000::numeric, 'total calculé');
select throws_ok($$select update_purchase_request((pg_temp.da('Fournitures')).id, 'F', '[]', null, null, 'NORMAL', now() - interval '1 day')$$,
                 '40001', null, 'demande modifiée entre-temps');

-- ---------------------------------------------------------------- validation
select throws_ok($$select pg_temp.decide(16, 'Fournitures')$$, '42501', null, 'le demandeur ne valide pas');
select throws_ok($$select pg_temp.decide(20, 'Fournitures')$$, '42501', null, 'l''acheteur ne valide pas');
select throws_ok($$select pg_temp.decide(9, 'Fournitures')$$, '42501', null, 'le directeur financier donne un avis, il n''approuve pas');
select throws_ok($$select pg_temp.decide(12, 'Fournitures', 'REFUSED')$$, '22023', null, 'refus : motif obligatoire');
select throws_ok($$select pg_temp.decide(12, 'Fournitures', 'PEUT-ETRE')$$, '22023', null, 'décision inconnue');
select throws_ok($$select pg_temp.decide(12, 'Fournitures')$$, '22023', 'L''avis du directeur financier n''est pas encore donné.', 'pas d''accord avant l''avis');
select throws_ok($$select pg_temp.advise(9, 'Fournitures', 'REFUSED')$$, '22023', null, 'un avis ne refuse pas');
select throws_ok($$select pg_temp.advise(9, 'Fournitures', 'FAVORABLE', ' ')$$, '22023', null, 'un avis est motivé');
select throws_ok($$select pg_temp.advise(12, 'Fournitures')$$, '42501', null, 'le directeur ne donne pas l''avis du directeur financier');
select is(pg_temp.advise(9, 'Fournitures', 'CHANGES_REQUESTED', 'Trop de cartons'), 'CHANGES_REQUESTED', 'renvoi au demandeur');
select throws_ok($$select pg_temp.advise(9, 'Fournitures')$$, '22023', null, 'renvoyée : pas d''avis à donner');
select pg_temp.login(16);
select is((update_purchase_request((pg_temp.da('Fournitures')).id, 'Fournitures', '[{"description":"Ramettes","unit_label":"carton","quantity":10}]',
           null, null, 'NORMAL', (pg_temp.da('Fournitures')).updated_at)).status::text, 'TO_PRICE', 'soumise de nouveau : à chiffrer de nouveau');
select pg_temp.price(16, 'Fournitures', 10000);
select is(pg_temp.advise(9, 'Fournitures'), 'SUBMITTED', 'avis favorable : transmise au directeur');
select throws_ok($$select pg_temp.advise(9, 'Fournitures')$$, '22023', null, 'un seul avis');
select is(pg_temp.decide(12, 'Fournitures'), 'APPROVED', 'le directeur approuve, même une petite demande');
select pg_temp.login(16);
select throws_ok($$select update_purchase_request((pg_temp.da('Fournitures')).id, 'F', '[]', null, null, 'NORMAL', (pg_temp.da('Fournitures')).updated_at)$$,
                 '22023', null, 'validée : figée');
select is((select count(*)::int from purchase_approvals), 3, 'le demandeur lit l''avis et les décisions');

select pg_temp.ask(5, 'Climatiseur', 2, 250000);
select is(pg_temp.advise(9, 'Climatiseur', 'UNFAVORABLE', 'Trop cher'), 'SUBMITTED', 'avis défavorable : transmise quand même');
select throws_ok($$select pg_temp.decide(12, 'Climatiseur')$$, '22023', 'L''avis est défavorable : écrivez pourquoi vous approuvez quand même.', 'contre l''avis : motif obligatoire');
select is(pg_temp.decide(12, 'Climatiseur', 'APPROVED', 'La salle dépasse 35 degrés'), 'APPROVED', 'le directeur passe outre, avec son motif');
select pg_temp.ask(5, 'Version', 2, 250000);
select is(pg_temp.advise(9, 'Version'), 'SUBMITTED', 'avis donné');
select pg_temp.login(5);
select lives_ok($$select update_purchase_request((pg_temp.da('Version')).id, 'Version', '[{"description":"A","quantity":3}]',
           null, null, 'NORMAL', (pg_temp.da('Version')).updated_at)$$, 'modifiée entre l''avis et l''accord');
select pg_temp.price(5, 'Version', 250000);
select throws_ok($$select pg_temp.decide(12, 'Version')$$, '22023', null, 'l''avis donné sur l''ancienne version ne compte plus');
select is(pg_temp.pass('Version'), 'APPROVED', 'les deux sur la nouvelle');
select pg_temp.ask(12, 'Directeur petit', 1, 50000);
select throws_ok($$select pg_temp.decide(12, 'Directeur petit')$$, '22023', null, 'le directeur n''approuve pas la sienne sans avis');
select is(pg_temp.pass('Directeur petit'), 'APPROVED', 'demande du directeur : avis favorable, puis il accepte le montant');
select pg_temp.ask(12, 'Directeur grand', 1, 900000);
select throws_ok($$select pg_temp.decide(12, 'Directeur grand', 'REFUSED', 'x')$$, '42501', null, 'il ne refuse pas la sienne : il la retire');
select is(pg_temp.advise(9, 'Directeur grand', 'UNFAVORABLE', 'Trop cher'), 'SUBMITTED', 'avis défavorable sur sa demande');
select throws_ok($$select pg_temp.decide(12, 'Directeur grand', 'APPROVED', 'J''y tiens')$$, '42501', 'L''avis sur votre propre demande est défavorable : modifiez-la ou retirez-la.', 'il ne passe pas outre pour lui-même');
select pg_temp.ask(16, 'Petit directeur', 1, 1000);
select is(pg_temp.pass('Petit directeur'), 'APPROVED', 'avis puis accord');
select pg_temp.ask(16, 'Refus', 1, 1000);
select is(pg_temp.decide(12, 'Refus', 'REFUSED', 'Inutile'), 'REFUSED', 'le directeur refuse sans attendre l''avis');
select pg_temp.login(16);
select throws_ok($$select cancel_purchase_request((pg_temp.da('Refus')).id, 'x')$$, '22023', null, 'refusée : terminée');
select throws_ok($$select cancel_purchase_request((pg_temp.da('Petit directeur')).id, ' ')$$, '22023', null, 'retrait : motif');
select is((cancel_purchase_request((pg_temp.da('Petit directeur')).id, 'Trouvé ailleurs')).status::text, 'CANCELLED', 'retrait avant commande');

-- ---------------------------------------------------------------- chiffrage par les achats
select pg_temp.login(16);
select lives_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Chiffrage', '[{"description":"Lit","quantity":2},{"description":"Potence","quantity":4,"estimated_unit_price":null}]')$$,
                'deux articles sans prix');
create function pg_temp.prices(p_reason text, p_a text, p_b text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('item_id', pg_temp.dai(p_reason, 1), 'estimated_unit_price', p_a::jsonb),
                           jsonb_build_object('item_id', pg_temp.dai(p_reason, 2), 'estimated_unit_price', p_b::jsonb))
$$;
create function pg_temp.set_prices(p_prices jsonb, p_at timestamptz default (pg_temp.da('Chiffrage')).updated_at) returns public.purchase_requests
language sql as $$ select public.price_purchase_request((pg_temp.da('Chiffrage')).id, p_prices, p_at) $$;
select throws_ok($$select pg_temp.set_prices(pg_temp.prices('Chiffrage', '1000', '500'))$$, '42501', null, 'le demandeur ne chiffre pas');
select throws_ok($$select return_purchase_request((pg_temp.da('Chiffrage')).id, 'x', (pg_temp.da('Chiffrage')).updated_at)$$, '42501', null, 'ni ne renvoie');
select throws_ok($$select pg_temp.advise(9, 'Chiffrage')$$, '22023', null, 'pas d''avis du directeur financier avant les prix');
select pg_temp.login(9);
select throws_ok($$select pg_temp.set_prices(pg_temp.prices('Chiffrage', '1000', '500'))$$, '42501', null, 'le directeur financier ne chiffre pas');
select pg_temp.login(4);
select throws_ok($$select pg_temp.set_prices('[]')$$, 'P0002', null, 'le caissier ne voit pas la demande');
select pg_temp.login(20);
select throws_ok($$select pg_temp.set_prices(null)$$, '22023', null, 'liste illisible');
select throws_ok($$select pg_temp.set_prices(jsonb_build_array(pg_temp.prices('Chiffrage', '1000', '500') -> 0))$$, '22023', null, 'un prix par article');
select throws_ok($$select pg_temp.set_prices(jsonb_build_array(pg_temp.prices('Chiffrage', '1000', '500') -> 0, pg_temp.prices('Chiffrage', '1000', '500') -> 0))$$,
                 '22023', null, 'le même article deux fois');
select throws_ok($$select pg_temp.set_prices('[1, 2]')$$, '22023', null, 'entrées illisibles');
select throws_ok($$select pg_temp.set_prices(pg_temp.prices('Chiffrage', '1000', '0'))$$, '22023', null, 'prix nul refusé');
select throws_ok($$select pg_temp.set_prices(pg_temp.prices('Chiffrage', '1000', '10.5'))$$, '22023', null, 'francs entiers');
select throws_ok($$select pg_temp.set_prices(pg_temp.prices('Chiffrage', '1000', '500'), now() - interval '1 day')$$, '40001', null, 'demande modifiée entre-temps');
select lives_ok($$select record_purchase_quote((pg_temp.da('Chiffrage')).id, pg_temp.sup('Papeterie'), 4000)$$, 'un devis aide à chiffrer');
select ok((select status = 'SUBMITTED' and estimated_total = 4000 and round = 1 and priced_by = pg_temp.uid(20) and priced_at is not null
           from pg_temp.set_prices(pg_temp.prices('Chiffrage', '1000', '500'))), 'chiffrée, à valider');
select throws_ok($$select return_purchase_request((pg_temp.da('Chiffrage')).id, 'x', (pg_temp.da('Chiffrage')).updated_at)$$, '22023', null, 'chiffrée : plus de renvoi par les achats');
select ok((select estimated_total = 1002000 and round = 2 from pg_temp.set_prices(pg_temp.prices('Chiffrage', '500000', '500'))), 'prix corrigé : nouvelle version');
select throws_ok($$select pg_temp.set_prices(pg_temp.prices('Chiffrage', '500000', '500'))$$, '22023', 'Aucun prix n''a changé.', 'mêmes prix : refusé');
select is(pg_temp.advise(9, 'Chiffrage'), 'SUBMITTED', 'avis donné');
select pg_temp.login(20);
select ok((select round = 3 from pg_temp.set_prices(pg_temp.prices('Chiffrage', '450000', '500'))), 'prix corrigé après l''avis');
select throws_ok($$select pg_temp.decide(12, 'Chiffrage')$$, '22023', null, 'l''avis sur l''ancien montant ne compte plus');
select is(pg_temp.pass('Chiffrage'), 'APPROVED', 'les deux sur le nouveau');
select pg_temp.login(20);
select throws_ok($$select pg_temp.set_prices(pg_temp.prices('Chiffrage', '1', '1'))$$, '22023', null, 'validée : les prix ne changent plus');

-- Renvoi par les achats
select pg_temp.login(16);
select lives_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Floue', '[{"description":"Machin","quantity":1}]')$$, 'demande peu claire');
select pg_temp.login(20);
select throws_ok($$select return_purchase_request((pg_temp.da('Floue')).id, ' ', (pg_temp.da('Floue')).updated_at)$$, '22023', null, 'renvoi : motif obligatoire');
select throws_ok($$select return_purchase_request((pg_temp.da('Floue')).id, 'x', now() - interval '1 day')$$, '40001', null, 'renvoi d''une version ancienne');
select is((return_purchase_request((pg_temp.da('Floue')).id, 'Quel modèle ?', (pg_temp.da('Floue')).updated_at)).status::text, 'CHANGES_REQUESTED', 'renvoyée au demandeur');
select throws_ok($$select pg_temp.price(20, 'Floue', 5)$$, '22023', null, 'renvoyée : plus à chiffrer');
select pg_temp.login(16);
select is((select capacity || ' ' || reason from purchase_approvals where purchase_request_id = (pg_temp.da('Floue')).id), 'PURCHASING Quel modèle ?', 'le demandeur lit le motif');
select ok((select status = 'TO_PRICE' and round = 2 from update_purchase_request((pg_temp.da('Floue')).id, 'Floue', '[{"description":"Tensiomètre","quantity":1}]',
           null, null, 'NORMAL', (pg_temp.da('Floue')).updated_at)), 'précisée : à chiffrer');
select is((cancel_purchase_request((pg_temp.da('Floue')).id, 'Trouvé')).status::text, 'CANCELLED', 'retrait avant les prix');

select pg_temp.login(16);
select lives_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Inutile', '[{"description":"Fontaine","quantity":1}]')$$, 'demande inutile');
select is(pg_temp.decide(12, 'Inutile', 'REFUSED', 'Pas maintenant'), 'REFUSED', 'refusée avant même les prix');

-- Qui chiffre ne valide pas, qui demande ne chiffre pas, même en cumulant les droits
select pg_temp.ask(16, 'Cumul', 1, 1000);
reset role;
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where (r.code = 'ACHETEUR' and p.code in ('purchasing.approve', 'purchasing.request')) on conflict do nothing;
set local role authenticated;
select throws_ok($$select pg_temp.advise(20, 'Cumul')$$, '42501', 'La personne qui a indiqué les prix ne donne pas d''avis sur la demande.', 'qui a chiffré ne donne pas l''avis');
-- Dépassement commandé par un autre acheteur : l'auteur des prix ne l'accepte pas non plus.
select pg_temp.ask(16, 'Dépassement', 1, 1000);
select is(pg_temp.pass('Dépassement'), 'APPROVED', 'petite demande validée');
reset role;
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p where r.code = 'COMPTABLE' and p.code = 'purchasing.order' on conflict do nothing;
set local role authenticated;
-- Un autre acheteur qui corrige ensuite un prix ne rend pas ce droit au premier.
select pg_temp.login(11);
select is((price_purchase_request((pg_temp.da('Cumul')).id, jsonb_build_array(jsonb_build_object('item_id', pg_temp.dai('Cumul'), 'estimated_unit_price', 1001)),
           (pg_temp.da('Cumul')).updated_at)).status::text, 'SUBMITTED', 'prix corrigé par un autre acheteur');
select throws_ok($$select pg_temp.advise(20, 'Cumul')$$, '42501', 'La personne qui a indiqué les prix ne donne pas d''avis sur la demande.', 'le premier auteur des prix toujours pas');
select pg_temp.login(11);
select is(pg_temp.buy('Dépassement', 'DEP', 1, 400000, p_why => 'x'), 'TO_APPROVE', 'dépassement à valider');
reset role;
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p where r.code = 'ACHETEUR' and p.code in ('purchasing.approve_high', 'purchasing.sign_order');
set local role authenticated;
select pg_temp.login(20);
select is((select can_decide from purchase_order_follow_up(array[(pg_temp.bc('DEP')).id])), false, 'l''écran ne le lui propose pas');
select throws_ok($$select decide_purchase_order((pg_temp.bc('DEP')).id, 'APPROVED', null, (pg_temp.bc('DEP')).updated_at)$$, '42501',
                 'La personne qui a indiqué les prix ne valide pas la commande.', 'et la base le refuse');
select throws_ok($$select pg_temp.sign('DEP', 20)$$, '42501', 'La personne qui a préparé la commande ou indiqué les prix ne la signe pas.', 'ni ne la signe');
reset role;
delete from public.role_permissions rp using public.roles r, public.permissions p
where rp.role_id = r.id and rp.permission_id = p.id and r.code = 'COMPTABLE' and p.code = 'purchasing.order';
set local role authenticated;
select pg_temp.login(20);
select lives_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Soi-même', '[{"description":"A","quantity":1}]')$$, 'l''acheteur demande aussi');
select throws_ok($$select pg_temp.price(20, 'Soi-même', 5)$$, '42501', 'Personne n''indique les prix de sa propre demande.', 'mais ne chiffre pas la sienne');
select throws_ok($$select return_purchase_request((pg_temp.da('Soi-même')).id, 'x', (pg_temp.da('Soi-même')).updated_at)$$, '42501', null, 'ni ne se la renvoie');
reset role;
delete from public.role_permissions rp using public.roles r, public.permissions p
where rp.role_id = r.id and rp.permission_id = p.id and r.code = 'ACHETEUR' and p.code in ('purchasing.approve', 'purchasing.request', 'purchasing.approve_high', 'purchasing.sign_order');
-- Verrous de la base, même pour le propriétaire
select throws_ok($$update public.purchase_request_items set estimated_unit_price = 1 where id = pg_temp.dai('Chiffrage')$$, '22023', null, 'prix d''une demande validée figé');
select throws_ok($$update public.purchase_request_items set quantity = 9 where id = pg_temp.dai('Soi-même')$$, '22023', null, 'la quantité ne se modifie pas en place');
select throws_ok($$update public.purchase_requests set priced_by = pg_temp.uid(20), priced_at = now() where id = (pg_temp.da('Soi-même')).id$$, '23514', null, 'à chiffrer : pas encore d''auteur des prix');
set local role authenticated;

-- ---------------------------------------------------------------- devis et commandes
select pg_temp.login(16);
select throws_ok($$select record_purchase_quote((pg_temp.da('Fournitures')).id, pg_temp.sup('Papeterie'), 1000)$$, '42501', null, 'le demandeur ne note pas de devis');
select throws_ok($$select pg_temp.buy('Fournitures', 'non', 1, 1000)$$, '42501', null, 'ni ne commande');
select pg_temp.login(20);
select pg_temp.ask(16, 'Attente', 1, 1000);
select pg_temp.login(20);
select throws_ok($$select pg_temp.buy('Attente', 'non', 1, 1000)$$, '22023', null, 'pas de commande sans validation');
select lives_ok($$select record_purchase_quote((pg_temp.da('Attente')).id, pg_temp.sup('Papeterie'), 1000)$$, 'mais les devis aident à valider');
select pg_temp.login(16);
select lives_ok($$select update_purchase_request((pg_temp.da('Attente')).id, 'Attente', '[{"description":"B","quantity":1}]', null, null, 'NORMAL', (pg_temp.da('Attente')).updated_at)$$, 'demande modifiée');
select pg_temp.login(20);
select is((select status::text from purchase_quotes where purchase_request_id = (pg_temp.da('Attente')).id), 'WITHDRAWN', 'le devis de l''ancien contenu tombe');
select pg_temp.price(20, 'Attente', 1000);
select throws_ok($$select pg_temp.buy('Fournitures', 'non', 1, 1000, 'Garage')$$, '22023', null, 'fournisseur suspendu');
select throws_ok($$select pg_temp.buy('Fournitures', 'non', 11, 1000)$$, '22023', null, 'pas plus que demandé');
select throws_ok($$select pg_temp.buy('Fournitures', 'non', 1, 1000, p_total => 999)$$, '40001', null, 'total vu à l''écran différent');
select throws_ok($$select pg_temp.buy('Fournitures', 'non', 1, 1000, p_rate => 101)$$, '22023', null, 'taxe limitée à 100 %');
select throws_ok($$select create_purchase_order((pg_temp.da('Fournitures')).id, pg_temp.sup('Papeterie'),
  jsonb_build_array(jsonb_build_object('request_item_id', pg_temp.dai('Climatiseur'), 'quantity', 1, 'unit_price', 1)), 1)$$, '22023', null, 'article d''une autre demande');
select is(pg_temp.buy('Fournitures', 'BC1', 6, 9000, p_rate => 18), 'ISSUED', 'commande dans le montant validé');
select ok((select order_number like 'BC%' and subtotal = 54000 and tax_amount = 9720 and total_amount = 63720 and payment_days = 30
           and requested_by = pg_temp.uid(16) from purchase_orders where notes = 'BC1'), 'montants et délai de paiement copiés');
select throws_ok($$select pg_temp.buy('Fournitures', 'non', 5, 1000)$$, '22023', null, 'le reste seulement');
select is((select quantity_left from purchase_request_progress((pg_temp.da('Fournitures')).id)), 4::bigint, 'avancement de la demande');
select is(pg_temp.buy('Fournitures', 'BC2', 4, 11570), 'ISSUED', 'jusqu''à 110 % du montant validé (110 000)');
select is((end_purchase_order((pg_temp.bc('BC2')).id, 'Erreur')).status::text, 'CANCELLED', 'annulation : rien reçu');
select is(pg_temp.buy('Fournitures', 'BC3', 4, 11571), 'TO_APPROVE', 'au-delà de 110 % : à revalider');
select is((pg_temp.bc('BC3')).approval_amount, 110004::numeric, 'montant à revalider : toutes les commandes');
select throws_ok($$select decide_purchase_order((pg_temp.bc('BC3')).id, 'APPROVED', null, (pg_temp.bc('BC3')).updated_at)$$, '42501', null, 'pas par l''acheteur');
select throws_ok($$select close_purchase_request((pg_temp.da('Fournitures')).id, 'x')$$, '22023', null, 'clôture impossible : commande à valider');
select pg_temp.login(16);
select throws_ok($$select pg_temp.get('BC3', 1)$$, '22023', null, 'pas de réception avant validation');
select pg_temp.login(9);
select throws_ok($$select decide_purchase_order((pg_temp.bc('BC3')).id, 'APPROVED', null, (pg_temp.bc('BC3')).updated_at)$$, '42501', null, 'le DF n''accepte pas un dépassement');
select throws_like($$select pg_temp.sign('BC3')$$, '%le directeur l''accepte d''abord%', 'ni ne la signe avant le directeur');
select pg_temp.login(12);
select is((decide_purchase_order((pg_temp.bc('BC3')).id, 'APPROVED', null, (pg_temp.bc('BC3')).updated_at)).status::text, 'TO_SIGN', 'puis le directeur, quel que soit le montant');
select is(pg_temp.sign('BC3'), 'ISSUED', 'puis le DF signe');

-- À partir du seuil : trois devis ou une raison.
select pg_temp.login(20);
select throws_ok($$select pg_temp.buy('Climatiseur', 'non', 1, 200000)$$, '22023', null, 'devis exigés sur le total de la demande, même en découpant');
select is((record_purchase_quote((pg_temp.da('Climatiseur')).id, pg_temp.sup('Papeterie'), 480000)).supplier_name::text, 'Papeterie Démo (fictive)', 'devis noté');
select lives_ok($$select record_purchase_quote((pg_temp.da('Climatiseur')).id, pg_temp.sup('Papeterie'), 470000)$$, 'nouveau devis du même fournisseur');
select is((select status::text from purchase_quotes where total_amount = 480000), 'REPLACED', 'l''ancien est remplacé et reste au dossier');
select throws_ok($$select record_purchase_quote((pg_temp.da('Climatiseur')).id, pg_temp.sup('Grossiste'), 1, current_date + 3)$$, '22023', null, 'devis daté du futur');
select lives_ok($$select record_purchase_quote((pg_temp.da('Climatiseur')).id, pg_temp.sup('Grossiste'), 460000)$$, 'deuxième devis');
select lives_ok($$select record_purchase_quote((pg_temp.da('Climatiseur')).id, pg_temp.sup('Centrale'), 450000)$$, 'troisième devis');
select throws_ok($$select pg_temp.buy('Climatiseur', 'non', 2, 240000)$$, '22023', null, 'pas le moins cher : raison exigée');
select is((withdraw_purchase_quote((select id from purchase_quotes where total_amount = 450000), 'Périmé')).status::text, 'WITHDRAWN', 'devis retiré');
select is(pg_temp.buy('Climatiseur', 'CLIM', 2, 240000, p_why => 'Pose comprise'), 'ISSUED', 'avec une raison écrite');
select isnt((pg_temp.bc('CLIM')).quote_id, null, 'commande reliée au devis');
select throws_ok($$select withdraw_purchase_quote((select id from purchase_quotes where total_amount = 460000), 'x')$$, '22023', null, 'devis au dossier après commande');
select pg_temp.login(5);
select is((select count(*)::int from purchase_quotes), 0, 'le demandeur ne lit pas les devis');
select is((select count(*)::int from purchase_orders), 1, 'mais suit sa commande');
select throws_ok($$select cancel_purchase_request((pg_temp.da('Climatiseur')).id, 'x')$$, '22023', null, 'déjà commandée : plus de retrait');

-- Un valideur qui a aussi le droit de commander ne commande pas ce qu'il a validé.
reset role;
insert into user_roles (user_id, role_id)
select pg_temp.uid(9), id from roles where code = 'ACHETEUR';
set local role authenticated;
select pg_temp.login(9);
select throws_ok($$select pg_temp.buy('Directeur petit', 'non', 1, 50000)$$, '42501', null, 'validée par lui : il ne la commande pas');
reset role;
delete from user_roles where user_id = pg_temp.uid(9) and role_id = (select id from roles where code = 'ACHETEUR');
set local role authenticated;

-- Dépassement au-dessus du seuil : les deux ; refus.
select pg_temp.login(20);
select is(pg_temp.buy('Version', 'GROS', 3, 300000, p_why => 'Seul fournisseur'), 'TO_APPROVE', 'dépassement au-dessus du seuil');
select pg_temp.login(9);
select throws_ok($$select decide_purchase_order((pg_temp.bc('GROS')).id, 'APPROVED', null, (pg_temp.bc('GROS')).updated_at)$$, '42501', null, 'le DF n''accepte pas un dépassement');
select pg_temp.login(12);
select throws_ok($$select decide_purchase_order((pg_temp.bc('GROS')).id, 'REFUSED', null, (pg_temp.bc('GROS')).updated_at)$$, '22023', null, 'refus : motif');
select is((decide_purchase_order((pg_temp.bc('GROS')).id, 'REFUSED', 'Trop cher', (pg_temp.bc('GROS')).updated_at)).status::text, 'REFUSED', 'refus du directeur');
select pg_temp.login(20);
select is((select quantity_left from purchase_request_progress((pg_temp.da('Version')).id)), 3::bigint, 'commande refusée : tout reste à commander');

-- ---------------------------------------------------------------- réceptions générales
select throws_ok($$select pg_temp.get('BC1', 1, p_n => 20)$$, '42501', null, 'celui qui commande ne reçoit pas');
select pg_temp.login(5);
select throws_ok($$select pg_temp.get('BC1', 1, p_n => 5)$$, 'P0002', null, 'ni un tiers');
select throws_ok($$select pg_temp.get('BC1', 1, p_n => 2)$$, 'P0002', null, 'ni l''accueil');
select throws_ok($$select pg_temp.get('BC1', 1, p_n => 16)$$, '42501', null, 'ni le demandeur : tout arrive au magasin');
select pg_temp.login(2);
select is((select count(*)::int from purchase_orders), 0, 'l''accueil ne lit pas les commandes et leurs prix');
select pg_temp.login(22);
select ok((select can_receive and quantity_left = 6 from purchase_deliveries(pg_temp.fac()) where order_id = (pg_temp.bc('BC1')).id), 'le magasinier voit les livraisons attendues');
select throws_ok($$select pg_temp.get('BC1', 7)$$, '22023', null, 'pas plus que commandé');
select throws_ok($$select pg_temp.get('BC1', 0)$$, '22023', null, 'quantité vide');
select throws_ok($$select pg_temp.get('BC1', 1, 1)$$, '22023', null, 'refus d''articles : motif');
select ok((pg_temp.get('BC1', 2, 1, 'Cassé')).receipt_number like 'BR%', 'réception partielle par le magasinier');
select is((select quantity_left from purchase_deliveries(pg_temp.fac()) where order_id = (pg_temp.bc('BC1')).id), 4::bigint, 'le refusé reste à livrer');
select is((select count(*)::int from purchase_receipt_items), 1, 'il relit sa réception');
select throws_ok($$select receive_store_order((pg_temp.bc('BC1')).id, '[]', null, null, current_date - 5)$$, '22023', null, 'date avant la commande');
select pg_temp.login(16);
select lives_ok($$select pg_temp.get('BC1', 4)$$, 'le reste arrive');
select is((select units_left from purchase_order_progress((pg_temp.bc('BC1')).id)), 0::bigint, 'tout est reçu');
select is((select count(*)::int from purchase_deliveries(pg_temp.fac()) where order_id = (pg_temp.bc('BC1')).id), 0, 'plus rien d''attendu');
select pg_temp.login(20);
select throws_ok($$select end_purchase_order((pg_temp.bc('BC1')).id, 'x')$$, '22023', null, 'tout reçu : rien à solder');
select throws_ok($$select cancel_purchase_receipt((select id from purchase_receipts order by receipt_number desc limit 1), 'x')$$, '42501', null, 'l''acheteur n''annule pas une réception');
select pg_temp.login(16);
select throws_ok($$select cancel_purchase_receipt((select id from purchase_receipts order by receipt_number desc limit 1), 'x')$$, '42501', null, 'le demandeur non plus');
select pg_temp.login(22);
select ok((cancel_purchase_receipt((select id from purchase_receipts order by receipt_number desc limit 1), 'Erreur de saisie')).cancelled_at is not null, 'réception annulée');
select throws_ok($$select cancel_purchase_receipt((select id from purchase_receipts where cancelled_at is not null), 'x')$$, '22023', null, 'une seule fois');
select pg_temp.login(16);
select is((select units_received from purchase_order_progress((pg_temp.bc('BC1')).id)), 2::bigint, 'la réception annulée ne compte plus');
select pg_temp.login(20);
select is((end_purchase_order((pg_temp.bc('BC1')).id, 'Rupture')).status::text, 'CLOSED', 'reçue en partie : soldée');
select is((select quantity_left from purchase_request_progress((pg_temp.da('Fournitures')).id)), 4::bigint, 'le reste redevient à commander');
select pg_temp.login(2);
select pg_temp.login(20);
select is((close_purchase_request((pg_temp.da('Fournitures')).id, 'Assez')).status::text, 'CLOSED', 'demande close par les achats');
select throws_ok($$select pg_temp.buy('Fournitures', 'non', 1, 1000)$$, '22023', null, 'close : plus de commande');
select pg_temp.login(16);
select lives_ok($$select pg_temp.get('BC3', 4)$$, 'mais ses commandes en cours se reçoivent encore');

-- ---------------------------------------------------------------- produits de santé
select pg_temp.login(5);
select throws_ok($$select * from pharmacy_store_needs(pg_temp.fac())$$, '42501', null, 'besoins : la pharmacie seulement');
select pg_temp.login(15);
create temp table need as select * from pharmacy_store_needs(pg_temp.fac());
select ok((select count(*) > 0 and bool_and(quantity_available < minimum_stock) from need), 'produits sous le minimum');
select throws_ok(format($$select submit_purchase_request(pg_temp.fac(), 'HEALTH', 'x', '[{"product_id":"%s","quantity":1}]')$$, pg_temp.prod('IBU-400')),
                 '42501', null, 'la pharmacie ne fait plus acheter : elle demande au magasin');
select pg_temp.login(22);
select throws_ok(format($$select submit_purchase_request(pg_temp.fac(), 'HEALTH', 'x', '[{"product_id":"%1$s","quantity":1},{"product_id":"%1$s","quantity":1}]')$$, pg_temp.prod('IBU-400')),
                 '22023', null, 'même produit deux fois');
select ok((select status = 'TO_PRICE' and medical and estimated_total = 0 from submit_purchase_request(pg_temp.fac(), 'HEALTH', 'Réassort', jsonb_build_array(
  jsonb_build_object('product_id', pg_temp.prod('IBU-400'), 'quantity', 10),
  jsonb_build_object('product_id', pg_temp.prod('OMEP-20'), 'quantity', 100)))), 'demande de réassort');
select is((select units_per_unit from purchase_request_items where id = pg_temp.dai('Réassort')), 100, 'en boîtes de 100');
select is(pg_temp.price(22, 'Réassort', 2500), 'SUBMITTED', 'prix indiqués par les achats, comme pour les autres achats');
select is(pg_temp.pass('Réassort'), 'APPROVED', 'réassort validé');
select pg_temp.login(20);
select throws_ok($$select pg_temp.buy('Réassort', 'non', 10, 2400, 'Papeterie')$$, '22023', null, 'fournisseur non agréé');
select throws_ok($$select pg_temp.buy('Réassort', 'non', 10, 2400, 'Centrale')$$, '22023', null, 'fournisseur en attente d''agrément');
select is(pg_temp.buy('Réassort', 'MED', 10, 2400, 'Grossiste'), 'ISSUED', 'commande au fournisseur agréé');
select throws_ok($$select pg_temp.store('MED', 1)$$, '42501', null, 'l''acheteur ne reçoit pas au magasin');
select pg_temp.login(15);
select ok((select count(*) = 1 from purchase_orders where notes = 'MED'), 'la pharmacie suit la commande');
select throws_ok($$select pg_temp.store('MED', 1)$$, '42501', null, 'mais ne la reçoit plus');
select pg_temp.login(22);
select throws_ok($$select pg_temp.get('MED', 1)$$, '22023', null, 'produits de santé : pas de simple bon BR');
select throws_ok($$select pg_temp.store('MED', 1, null, 2)$$, '22023', null, 'produit absent de la commande');
select throws_ok($$select pg_temp.store('MED', 11)$$, '22023', null, 'plus que commandé');
create temp table rec as select pg_temp.store('MED', 4, '00000000-0000-4000-8000-00000000bbbb') as id;
select ok((select purchase_order_id = (pg_temp.bc('MED')).id and supplier_id = pg_temp.sup('Grossiste') from store_receipts where id = (select id from rec)), 'entrée au magasin reliée à la commande');
select is(pg_temp.store('MED', 4, '00000000-0000-4000-8000-00000000bbbb'), (select id from rec), 'double envoi : même entrée');
select is((select quantity_available from store_lots where receipt_id = (select id from rec)), 400, '4 boîtes = 400 en stock');
select is((select unit_cost from store_lots where receipt_id = (select id from rec)), 24::numeric, 'coût repris de la commande');
select is((select units_left from purchase_order_progress((pg_temp.bc('MED')).id)), 600::bigint, 'reste 600');
select lives_ok($$select cancel_store_receipt((select id from rec), 'Erreur')$$, 'annulation par le magasin');
select is((select units_left from purchase_order_progress((pg_temp.bc('MED')).id)), 1000::bigint, 'la commande attend de nouveau tout');
select pg_temp.login(20);
select is((end_purchase_order((pg_temp.bc('MED')).id, 'Rupture')).status::text, 'CANCELLED', 'rien reçu : annulée');

-- ---------------------------------------------------------------- corrections des relectures
-- Une commande découpée n'échappe pas aux devis.
select pg_temp.ask(16, 'Juste dessous', 2, 249000);
select is(pg_temp.pass('Juste dessous'), 'APPROVED', 'validée');
select pg_temp.login(20);
select is(pg_temp.buy('Juste dessous', 'JD1', 1, 260000), 'ISSUED', 'première moitié');
select throws_ok($$select pg_temp.buy('Juste dessous', 'non', 1, 260000)$$, '22023', null, 'cumul au-dessus du seuil : devis ou raison');
select is(pg_temp.buy('Juste dessous', 'JD2', 1, 260000, p_why => 'Urgence'), 'ISSUED', 'dans la tolérance du montant approuvé par le directeur');
-- Seuil relevé pendant la validation : la demande garde le sien.
select pg_temp.ask(16, 'Seuil figé', 1, 600000);
select is(pg_temp.advise(9, 'Seuil figé'), 'SUBMITTED', 'avis donné');
select pg_temp.login(12);
select lives_ok($$select set_purchasing_settings(1000000, 10, 3)$$, 'seuil relevé');
select is((pg_temp.da('Seuil figé')).approval_threshold, 500000::numeric, 'la demande garde le seuil de sa soumission');
select is(pg_temp.decide(12, 'Seuil figé'), 'APPROVED', 'le directeur peut toujours décider');
select lives_ok($$select set_purchasing_settings(500000, 10, 3)$$, 'seuil remis');
-- Dépassement accepté puis annulé : il ne sert pas à une autre commande.
select pg_temp.ask(16, 'Reprise', 2, 50000);
select is(pg_temp.pass('Reprise'), 'APPROVED', 'validée');
select pg_temp.login(20);
select is(pg_temp.buy('Reprise', 'RP1', 2, 200000), 'TO_APPROVE', 'dépassement');
select pg_temp.login(9);
select throws_ok($$select decide_purchase_order((pg_temp.bc('RP1')).id, 'APPROVED', null, (pg_temp.bc('RP1')).updated_at)$$, '42501', null, 'le DF n''accepte pas un dépassement');
select pg_temp.login(12);
select is((decide_purchase_order((pg_temp.bc('RP1')).id, 'APPROVED', null, (pg_temp.bc('RP1')).updated_at)).status::text, 'TO_SIGN', 'accepté');
select is(pg_temp.sign('RP1'), 'ISSUED', 'puis le DF signe');
select pg_temp.login(20);
select is((end_purchase_order((pg_temp.bc('RP1')).id, 'Autre fournisseur')).status::text, 'CANCELLED', 'annulée');
select is(pg_temp.buy('Reprise', 'RP2', 1, 400000), 'TO_APPROVE', 'une nouvelle commande est revalidée');
select is((end_purchase_order((pg_temp.bc('RP2')).id, 'x')).status::text, 'CANCELLED', 'annulée aussi');
-- Un dépassement refusé ne revient pas par une commande sœur acceptée.
select is(pg_temp.buy('Reprise', 'SA', 1, 300000), 'TO_APPROVE', 'grosse commande');
select is(pg_temp.buy('Reprise', 'SB', 1, 10000), 'TO_APPROVE', 'petite commande sœur');
select pg_temp.login(9);
select throws_ok($$select decide_purchase_order((pg_temp.bc('SB')).id, 'APPROVED', null, (pg_temp.bc('SB')).updated_at)$$, '42501', null, 'le DF n''accepte pas un dépassement');
select pg_temp.login(12);
select is((decide_purchase_order((pg_temp.bc('SB')).id, 'APPROVED', null, (pg_temp.bc('SB')).updated_at)).status::text, 'TO_SIGN', 'la petite est acceptée');
select is(pg_temp.sign('SB'), 'ISSUED', 'puis le DF signe');
select is((decide_purchase_order((pg_temp.bc('SA')).id, 'REFUSED', 'Trop cher', (pg_temp.bc('SA')).updated_at)).status::text, 'REFUSED', 'la grosse refusée');
select pg_temp.login(20);
select is(pg_temp.buy('Reprise', 'SC', 1, 300000), 'TO_APPROVE', 'repassée : à revalider');
select ok((end_purchase_order((pg_temp.bc('SB')).id, 'x')).status = 'CANCELLED' and (end_purchase_order((pg_temp.bc('SC')).id, 'x')).status = 'CANCELLED', 'annulées');
-- Frais de livraison, à part, comptés dans le total.
select ok((select status = 'TO_SIGN' and delivery_fee = 5000 and total_amount = 45000 from create_purchase_order((pg_temp.da('Reprise')).id, pg_temp.sup('Papeterie'),
  jsonb_build_array(jsonb_build_object('request_item_id', pg_temp.dai('Reprise'), 'quantity', 1, 'unit_price', 40000)), 45000, null, null, 'RP3', null, 5000)), 'frais de livraison');
-- Le directeur demandeur : son accord ne vaut pas pour un dépassement.
select is(pg_temp.buy('Directeur petit', 'DP', 1, 700000, p_why => 'Seul modèle'), 'TO_APPROVE', 'dépassement d''une demande du directeur');
select pg_temp.login(9);
select throws_ok($$select decide_purchase_order((pg_temp.bc('DP')).id, 'APPROVED', null, (pg_temp.bc('DP')).updated_at)$$, '42501', null, 'le DF n''accepte pas un dépassement');
select pg_temp.login(12);
select is((decide_purchase_order((pg_temp.bc('DP')).id, 'APPROVED', null, (pg_temp.bc('DP')).updated_at)).status::text, 'TO_SIGN', 'le directeur confirme');
select is(pg_temp.sign('DP'), 'ISSUED', 'puis le DF signe');
-- Devis périmé, absent, dépassé.
select pg_temp.ask(16, 'Devis', 2, 10000);
select is(pg_temp.pass('Devis'), 'APPROVED', 'validée');
select pg_temp.login(20);
select lives_ok($$select record_purchase_quote((pg_temp.da('Devis')).id, pg_temp.sup('Grossiste'), 5000, current_date - 60, null, current_date - 30)$$, 'devis périmé noté');
select lives_ok($$select record_purchase_quote((pg_temp.da('Devis')).id, pg_temp.sup('Papeterie'), 15000)$$, 'devis valable');
select throws_like($$select pg_temp.buy('Devis', 'non', 1, 4000, 'Grossiste')$$, 'Aucun devis valable%', 'un devis périmé ne compte pas');
select throws_like($$select pg_temp.buy('Devis', 'non', 2, 8000)$$, '%dépasse son devis (16 000 FCFA au lieu de 15 000)%', 'plus cher que son propre devis');
select is(pg_temp.buy('Devis', 'DV', 2, 7500), 'ISSUED', 'au prix du devis');
-- Commande soldée trop tôt : rouverte, sauf si le reste est recommandé.
select pg_temp.login(16);
select lives_ok($$select pg_temp.get('DV', 1)$$, 'une sur deux reçue');
select pg_temp.login(20);
select throws_ok($$select reopen_purchase_order((pg_temp.bc('DV')).id, 'x')$$, '22023', null, 'pas soldée : rien à rouvrir');
select is((end_purchase_order((pg_temp.bc('DV')).id, 'Rupture')).status::text, 'CLOSED', 'soldée');
select throws_ok($$select reopen_purchase_order((pg_temp.bc('DV')).id, ' ')$$, '22023', null, 'motif de réouverture');
select ok((select status = 'ISSUED' and ended_at is null and reopen_reason = 'Livré enfin' from reopen_purchase_order((pg_temp.bc('DV')).id, 'Livré enfin')), 'rouverte');
select is((end_purchase_order((pg_temp.bc('DV')).id, 'Rupture')).status::text, 'CLOSED', 'soldée de nouveau');
select is(pg_temp.buy('Devis', 'DV2', 1, 7500), 'ISSUED', 'reste recommandé au prix du devis, sans raison à donner');
select throws_ok($$select record_purchase_quote((pg_temp.da('Devis')).id, pg_temp.sup('Papeterie'), 15000, current_date - 90)$$, '22023', null, 'un vieux devis ne remplace pas le récent');
select throws_like($$select record_purchase_quote((pg_temp.da('Devis')).id, pg_temp.sup('Papeterie'), 20000)$$, '%plus cher%', 'hausse de prix : à expliquer');
-- Réception fausse d'une commande soldée, reste déjà recommandé : corrigée sans réouverture.
select pg_temp.login(16);
select throws_ok($$select pg_temp.get('DV', 1)$$, '22023', null, 'soldée : pas de livraison en plus');
select pg_temp.login(22);
select lives_ok($$select cancel_purchase_receipt((select id from purchase_receipts where purchase_order_id = (pg_temp.bc('DV')).id), 'Mauvais jour')$$, 'réception annulée après solde');
select throws_like($$select pg_temp.get('DV', 2)$$, '%recommandé ailleurs%', 'pas plus que la demande');
select is((select count(*)::int from purchase_deliveries(pg_temp.fac()) where order_id = (pg_temp.bc('DV')).id), 1, 'la commande à corriger reste dans les livraisons');
select lives_ok($$select pg_temp.get('DV', 1)$$, 'bonne quantité saisie');
select throws_like($$select pg_temp.get('DV', 1)$$, '%rouvrir%', 'une seule correction par réception annulée');
select pg_temp.login(20);
select throws_ok($$select reopen_purchase_order((pg_temp.bc('DV')).id, 'x')$$, '22023', null, 'recommandé ailleurs : pas de réouverture');
select pg_temp.login(16);
select throws_ok($$select reopen_purchase_order((pg_temp.bc('DV')).id, 'x')$$, '42501', null, 'par les achats seulement');
-- Auteur absent.
select is(pg_temp.advise(9, 'Attente', 'CHANGES_REQUESTED', 'Précisez'), 'CHANGES_REQUESTED', 'renvoyée');
select throws_ok($$select pg_temp.decide(12, 'Attente')$$, '22023', null, 'elle ne s''approuve pas en l''état');
select is(pg_temp.decide(12, 'Attente', 'REFUSED', 'Sans réponse'), 'REFUSED', 'mais se refuse');
reset role;
insert into user_roles (user_id, role_id, facility_id) select pg_temp.uid(17), id, pg_temp.fac() from roles where code = 'MAGASINIER';
set local role authenticated;
select pg_temp.login(22);
select lives_ok(format($$select submit_purchase_request(pg_temp.fac(), 'HEALTH', 'Relais', '[{"product_id":"%s","quantity":3}]')$$, pg_temp.prod('IBU-400')), 'demande du magasinier');
select pg_temp.login(17);
select is((update_purchase_request((pg_temp.da('Relais')).id, 'Relais', jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('IBU-400'), 'quantity', 4)),
  null, null, 'NORMAL', (pg_temp.da('Relais')).updated_at)).requested_by, pg_temp.uid(17), 'un autre magasinier la reprend à son nom');
-- Commande en cours, réception, solde, conditionnement.
select pg_temp.price(17, 'Relais', 2500);
select is(pg_temp.pass('Relais'), 'APPROVED', 'validée');
select pg_temp.login(20);
select is(pg_temp.buy('Relais', 'REL', 4, 2500, 'Grossiste'), 'ISSUED', 'commandée');
select pg_temp.login(15);
select throws_like(format($$select record_pharmacy_receipt(pg_temp.fac(), pg_temp.sup('Grossiste'), jsonb_build_array(jsonb_build_object('product_id', %L::uuid,
  'batch_number', 'Z', 'expiry_date', (current_date + 400)::text, 'quantity', 1, 'unit_cost', 10)), 'F1', null, %L)$$, pg_temp.prod('IBU-400'), (pg_temp.bc('REL')).order_number),
  '%se reçoit au magasin%', 'livraison d''une commande en cours : pas à la pharmacie');
select pg_temp.login(22);
create temp table rel as select pg_temp.store('REL', 1) as id;
select pg_temp.login(20);
select is((end_purchase_order((pg_temp.bc('REL')).id, 'Rupture')).status::text, 'CLOSED', 'soldée');
select pg_temp.login(22);
select throws_like($$select pg_temp.store('REL', 1)$$, '%rouvrir%', 'soldée : message clair');
select pg_temp.login(15);
select throws_like(format($$select record_pharmacy_receipt(pg_temp.fac(), pg_temp.sup('Grossiste'), jsonb_build_array(jsonb_build_object('product_id', %L::uuid,
  'batch_number', 'Z', 'expiry_date', (current_date + 400)::text, 'quantity', 1, 'unit_cost', 10)), 'F1', null, %L)$$, pg_temp.prod('IBU-400'), (pg_temp.bc('REL')).order_number),
  '%n''indiquez pas ce numéro%', 'soldée : la sortie est indiquée');
select pg_temp.login(20);
select is((reopen_purchase_order((pg_temp.bc('REL')).id, 'Lot à corriger')).status::text, 'ISSUED', 'rouverte, sans nouvelle signature');
reset role;
update pharmacy_products set units_per_purchase_unit = 30 where code = 'IBU-400';
set local role authenticated;
select pg_temp.login(22);
select lives_ok($$select cancel_store_receipt((select id from rel), 'Lot faux')$$, 'réception annulée');
select throws_like($$select pg_temp.store('REL', 1)$$, '%en unités%', 'conditionnement changé depuis : on ne compte plus en boîtes');
select lives_ok($$select * from receive_store_order((pg_temp.bc('REL')).id, jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci('REL'),
  'batch_number', 'REL2', 'expiry_date', (current_date + 700)::text, 'quantity', 100)), 'FA-1', 'REL2')$$, 'mais en unités');
select pg_temp.login(20);
select is((end_purchase_order((pg_temp.bc('REL')).id, 'Rupture')).status::text, 'CLOSED', 'soldée');
select throws_like($$select pg_temp.buy('Relais', 'non', 1, 2500, 'Grossiste')$$, '%conditionnement%', 'conditionnement changé : à redemander');
-- Le pharmacien ne lève pas une suspension des achats.
select pg_temp.login(15);
select throws_ok($$select save_pharmacy_supplier(pg_temp.sup('Garage'), 'Garage Essai', 'OTHER', 'PENDING', p_expected_updated_at => now())$$, '42501', null, 'fiche tenue par les achats');
select throws_like($$select save_pharmacy_supplier(null, 'garage essai', 'OTHER', 'PENDING')$$, '%autres achats%', 'nom déjà pris côté achats : message clair');
select lives_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'Enorme', '[{"description":"x","quantity":1000000}]')$$, 'grande quantité');
select throws_like($$select pg_temp.price(16, 'Enorme', 1000000000)$$, 'Le total estimé%trop grand%', 'total démesuré refusé');

-- ---------------------------------------------------------------- lecture, audit, verrous
select pg_temp.login(11);
select ok((select count(*) > 5 from purchase_requests), 'le comptable lit les demandes');
select throws_ok($$select pg_temp.decide(11, 'Attente')$$, '42501', null, 'mais ne valide pas');
select pg_temp.login(4);
select is((select count(*)::int from purchase_requests) + (select count(*)::int from purchase_orders) + (select count(*)::int from purchase_approvals), 0, 'le caissier ne lit rien');
select throws_ok($$select * from purchase_deliveries(pg_temp.fac())$$, '42501', null, 'ni les livraisons');
select throws_ok($$select * from purchase_order_progress((pg_temp.bc('BC1')).id)$$, 'P0002', null, 'ni l''avancement');
select pg_temp.login(1);
select is((select count(*)::int from audit_logs where module = 'purchasing'), 0, 'journal des achats caché à l''administrateur sans purchasing.view');
select throws_ok($$update purchase_requests set reason = 'x'$$, '42501', null, 'pas d''écriture directe');
reset role;
select ok((select count(*) > 20 and bool_and(organization_id is not null) from audit_logs where module = 'purchasing'), 'les écritures sont tracées, lignes comprises');
select ok(exists (select 1 from audit_logs where table_name = 'purchase_request_items' and action = 'DELETE' and facility_id is not null), 'même les lignes remplacées');
select throws_ok($$delete from purchase_orders$$, '22023', null, 'rien ne s''efface');
select throws_ok($$update purchase_order_items set unit_price = 1$$, '22023', null, 'ligne de commande figée');
select throws_ok($$update purchase_orders set total_amount = 1, subtotal = 1, tax_amount = 0 where notes = 'BC3'$$, '22023', null, 'commande figée');
select throws_ok($$update purchase_approvals set decision = 'APPROVED'$$, '22023', null, 'validation figée');
select throws_ok($$update purchase_requests set estimated_total = 1 where reason = 'Climatiseur'$$, '22023', null, 'demande validée figée');
select throws_ok($$delete from purchase_request_items where purchase_request_id = (pg_temp.da('Climatiseur')).id$$, '22023', null, 'ses lignes aussi');
select throws_ok($$update purchase_receipts set notes = 'x'$$, '22023', null, 'réception figée');
select throws_ok($$truncate purchase_receipt_items$$, '22023', null, 'pas d''effacement en masse');
select ok(not exists (select 1 from domain_events where event_type like 'purchasing.%'
                      and payload::text ~ '(Fournitures|Papeterie|Trop)'), 'événements sans texte libre');

select * from finish();
rollback;
