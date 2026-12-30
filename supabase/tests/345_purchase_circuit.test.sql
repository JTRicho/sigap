-- Achats : circuit d'une demande. Avis du médecin-chef ou du directeur financier, accord du directeur,
-- demandes du magasinier, ce que chacun peut faire, lectures sans montants, seuils critiques.
-- 2 accueil · 9 DF · 12 directeur · 13 médecin-chef · 15 pharmacien · 16 infirmier · 20 acheteur · 22 magasinier
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(75);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.uid(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
-- Lignes lues sans RLS, par la raison de la demande.
create function pg_temp.da(p_reason text) returns public.purchase_requests language sql security definer as $$
  select r.* from public.purchase_requests r where r.reason = p_reason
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
-- Demande médicale hors pharmacie (matériel de soins), prix compris.
create function pg_temp.ask_medical(p_n int, p_reason text) returns void language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  perform public.submit_purchase_request(pg_temp.fac(), 'GENERAL', p_reason, '[{"description":"Tensiomètre","quantity":2}]', p_medical => true);
end;
$$;
create function pg_temp.act(p_n int, p_reason text) returns text language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  return (select array_to_string(m.missing, ',') || '|' || coalesce(m.action, '-') from public.purchase_missing_approvals(array[(pg_temp.da(p_reason)).id]) m);
end;
$$;
create function pg_temp.item(p_name text) returns uuid language sql security definer as $$
  select id from public.store_items where name = p_name
$$;
create function pg_temp.prod(p_code text) returns uuid language sql security definer as $$
  select id from public.pharmacy_products where code = p_code
$$;
create function pg_temp.sup(p_like text) returns uuid language sql security definer as $$
  select id from public.pharmacy_suppliers where name like p_like || '%'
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

-- Articles du magasin pour l'essai : l'un au seuil, l'autre au-dessus.
insert into public.store_items (organization_id, kind, category_id, name, unit_label, purchase_unit, units_per_purchase_unit)
select f.organization_id, 'GENERAL', c.id, v.name, 'ramette', 'carton', 5
from public.facilities f join public.store_categories c on c.organization_id = f.organization_id and c.code = 'BUR',
     (values ('Papier essai'), ('Stylos essai')) v (name) where f.id = pg_temp.fac();
insert into public.store_item_rules (organization_id, facility_id, item_id, critical_level, maximum_level)
select i.organization_id, pg_temp.fac(), i.id, case when i.product_id is null then 10 else 100 end, case when i.product_id is null then 40 else 1000 end
from public.store_items i where i.name = 'Papier essai' or i.product_id = pg_temp.prod('IBU-400')
on conflict (facility_id, item_id) do update set critical_level = excluded.critical_level, maximum_level = excluded.maximum_level;

set local role authenticated;

-- ---------------------------------------------------------------- achat non médical
select pg_temp.ask(2, 'petite', 1, 100000);
select is(pg_temp.act(2, 'petite'), 'FINANCE,DIRECTION|-', 'petit montant : avis du directeur financier, puis directeur ; le demandeur suit');
select is(pg_temp.act(9, 'petite'), 'FINANCE,DIRECTION|ADVISE', 'le directeur financier donne l''avis');
select is(pg_temp.act(12, 'petite'), 'FINANCE,DIRECTION|REFUSE', 'le directeur attend l''avis, mais peut déjà refuser');
select is(pg_temp.act(20, 'petite'), 'FINANCE,DIRECTION|-', 'l''acheteur ne se prononce pas');
select throws_ok($$select pg_temp.advise(13, 'petite')$$, 'P0002', null, 'le médecin-chef ne voit pas un achat non médical');
select is(pg_temp.advise(9, 'petite'), 'SUBMITTED', 'avis favorable');
select is(pg_temp.act(12, 'petite'), 'DIRECTION|DECIDE', 'au directeur');
select is(pg_temp.act(9, 'petite'), 'DIRECTION|-', 'le directeur financier a fini');
select is(pg_temp.decide(12, 'petite'), 'APPROVED', 'approuvée');
select is(pg_temp.act(12, 'petite'), '|-', 'plus rien à faire');

-- Le directeur financier demande : pas d'avis sur soi-même, le directeur décide seul.
reset role;
insert into public.role_permissions (role_id, permission_id) select r.id, p.id from public.roles r, public.permissions p
where r.code = 'DIRECTEUR_FINANCIER' and p.code = 'purchasing.request';
set local role authenticated;
select pg_temp.ask(9, 'du DF', 1, 100000);
select is(pg_temp.act(12, 'du DF'), 'DIRECTION|DECIDE', 'demande du directeur financier : droit au directeur');
select is(pg_temp.act(9, 'du DF'), 'DIRECTION|-', 'il ne se prononce pas sur la sienne');
select throws_ok($$select pg_temp.advise(9, 'du DF')$$, '42501', null, 'la base dit pareil');

-- ---------------------------------------------------------------- achat médical
select pg_temp.ask_medical(16, 'tension');
select ok((select medical and content_round = 1 from purchase_requests where reason = 'tension'), 'matériel de soins : achat médical');
select throws_ok($$select pg_temp.advise(9, 'tension')$$, '42501', 'L''avis attendu est celui du médecin-chef.', 'pas par le directeur financier');
select pg_temp.login(13);
select is((select count(*)::int from purchase_requests where reason = 'tension'), 0, 'le médecin-chef ne lit pas la demande et ses montants');
create temp table avis as select * from purchase_medical_advice(pg_temp.fac());
select is((select reason || ' ' || can_advise || ' ' || (items -> 0 ->> 'description') || ' ' || (items -> 0 ->> 'quantity') from avis where reason = 'tension'),
          'tension true Tensiomètre 2', 'mais l''étudie, avant même les prix');
select ok((select not (items::text ~ 'price|cost|amount|total') from avis where reason = 'tension'), 'sans aucun montant');
select throws_ok($$select advise_purchase_request((pg_temp.da('tension')).id, 'FAVORABLE', 'Utile', 9)$$, '40001', null, 'une autre version que celle lue');
select is(pg_temp.advise(13, 'tension'), 'TO_PRICE', 'avis donné, les prix restent à indiquer');
select throws_ok($$select pg_temp.advise(13, 'tension')$$, '22023', null, 'un seul avis');
select is((select count(*)::int from purchase_medical_advice(pg_temp.fac()) where reason = 'tension'), 0, 'plus à étudier');
select is((select opinion || ' ' || opinion_reason from purchase_medical_advice(pg_temp.fac(), false) where reason = 'tension'), 'APPROVED Avis du test', 'mais dans ses avis donnés');
select is((select amount::int from (select a.amount from purchase_approvals a) x limit 1), null, 'il ne lit pas la table des accords');
select is(pg_temp.act(12, 'tension'), 'DIRECTION|REFUSE', 'le directeur attend les prix');
select is(pg_temp.price(16, 'tension', 30000), 'SUBMITTED', 'prix indiqués');
select is(pg_temp.act(12, 'tension'), 'DIRECTION|DECIDE', 'l''avis donné avant les prix compte');
select is(pg_temp.price(16, 'tension', 35000), 'SUBMITTED', 'prix corrigés');
select is(pg_temp.act(12, 'tension'), 'DIRECTION|DECIDE', 'l''avis médical ne dépend pas des prix');
select pg_temp.login(16);
select update_purchase_request((pg_temp.da('tension')).id, 'tension', '[{"description":"Tensiomètre","quantity":9}]', null, null, 'NORMAL', (pg_temp.da('tension')).updated_at);
select ok((pg_temp.da('tension')).medical, 'nature inchangée quand elle n''est pas redite');
select pg_temp.price(16, 'tension', 35000);
select is(pg_temp.act(12, 'tension'), 'MEDICAL,DIRECTION|REFUSE', 'contenu modifié : nouvel avis');
select is(pg_temp.advise(13, 'tension', 'UNFAVORABLE', 'Deux suffisent'), 'SUBMITTED', 'avis défavorable, transmis');
select is(pg_temp.decide(12, 'tension', 'CHANGES_REQUESTED', 'Deux suffisent'), 'CHANGES_REQUESTED', 'le directeur renvoie');
-- La nature peut changer : l'avis change de personne.
select pg_temp.login(16);
select is((update_purchase_request((pg_temp.da('tension')).id, 'tension', '[{"description":"Balance","quantity":1}]', null, null, 'NORMAL', (pg_temp.da('tension')).updated_at, false)).medical,
          false, 'devient non médicale');
select is(pg_temp.act(12, 'tension'), 'FINANCE,DIRECTION|REFUSE', 'avis du directeur financier');
select pg_temp.ask_medical(13, 'du médecin-chef');
select is(pg_temp.act(12, 'du médecin-chef'), 'DIRECTION|REFUSE', 'demande du médecin-chef : pas d''avis sur soi-même');
select pg_temp.login(13);
select is((select count(*)::int from purchase_medical_advice(pg_temp.fac()) where reason = 'du médecin-chef'), 0, 'pas dans sa liste');
select pg_temp.login(9);
select throws_ok($$select * from purchase_medical_advice(pg_temp.fac())$$, '42501', null, 'liste réservée au médecin-chef');

-- ---------------------------------------------------------------- magasinier
select pg_temp.login(22);
select is((select suggested_quantity || ' ' || unit_label || ' ' || quantity_available || ' ' || quantity_expected from store_purchase_needs(pg_temp.fac()) where name = 'Papier essai'),
          '8 carton 0 0', 'au seuil : jusqu''au maximum, en cartons');
select is((select count(*)::int from store_purchase_needs(pg_temp.fac()) where name = 'Stylos essai'), 0, 'article non surveillé : rien');
select ok((select kind = 'MEDICAL' and product_id is not null and units_per_unit = 100 from store_purchase_needs(pg_temp.fac()) where product_id = pg_temp.prod('IBU-400')), 'produits médicaux aussi');
select lives_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'papier', jsonb_build_array(
  jsonb_build_object('store_item_id', pg_temp.item('Papier essai'), 'quantity', 3), jsonb_build_object('description', 'Tableau blanc', 'quantity', 1)))$$,
  'article au seuil, et article non stocké demandé par un service');
select is((select description || ' ' || unit_label || ' ' || units_per_unit from purchase_request_items where store_item_id = pg_temp.item('Papier essai')), 'Papier essai carton 5', 'nom, unité et conditionnement de la fiche');
select is((select quantity_expected || ' ' || suggested_quantity from store_purchase_needs(pg_temp.fac()) where name = 'Papier essai'), '15 0', 'déjà demandé, et de quoi repasser au-dessus du seuil : rien de plus');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'x', jsonb_build_array(
  jsonb_build_object('store_item_id', pg_temp.item('Papier essai'), 'quantity', 3), jsonb_build_object('store_item_id', pg_temp.item('Papier essai'), 'quantity', 1)))$$, '22023', null, 'même article deux fois');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'x', jsonb_build_array(
  jsonb_build_object('store_item_id', pg_temp.item('Papier essai'), 'quantity', 3)), p_medical => true)$$, '22023', null, 'une fourniture n''est pas un achat médical');
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'x', jsonb_build_array(
  jsonb_build_object('store_item_id', (select item_id from store_purchase_needs(pg_temp.fac()) where kind = 'MEDICAL' limit 1), 'quantity', 3)))$$, '22023', null, 'les deux catégories ne se mélangent pas');
select ok((select medical and status = 'TO_PRICE' from submit_purchase_request(pg_temp.fac(), 'HEALTH', 'médicaments',
  jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('IBU-400'), 'quantity', 2)))), 'produits médicaux : achat médical');
select is((select s.product_id from purchase_request_items i join store_items s on s.id = i.store_item_id where i.purchase_request_id = (pg_temp.da('médicaments')).id), pg_temp.prod('IBU-400'), 'reliés à l''article du magasin');
select is((select quantity_expected::int from store_purchase_needs(pg_temp.fac()) where product_id = pg_temp.prod('IBU-400')), 200, 'comptés en unités de stock');
select throws_ok(format($$select submit_purchase_request(pg_temp.fac(), 'HEALTH', 'x', '[{"product_id":"%s","quantity":1,"estimated_unit_price":5}]')$$, pg_temp.prod('IBU-400')), '22023', null, 'pas de prix donné par le demandeur');
select throws_ok($$select pg_temp.advise(22, 'papier')$$, '42501', null, 'le magasinier ne donne pas l''avis');
select pg_temp.login(13);
select ok((select (items -> 0 ->> 'store_available') is not null and (items -> 0 ->> 'pharmacy_available') is not null and (items -> 0 ->> 'order_level')::int = 100
           from purchase_medical_advice(pg_temp.fac()) where reason = 'médicaments'), 'le médecin-chef lit les stocks et le seuil');
select is(pg_temp.act(9, 'papier'), 'FINANCE,DIRECTION|-', 'le directeur financier attend les prix');
select pg_temp.login(16);
select throws_ok($$select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'x', jsonb_build_array(jsonb_build_object('store_item_id', pg_temp.item('Papier essai'), 'quantity', 3)))$$, '42501', null, 'un service passe par le magasin');
select throws_ok(format($$select submit_purchase_request(pg_temp.fac(), 'HEALTH', 'x', '[{"product_id":"%s","quantity":1}]')$$, pg_temp.prod('IBU-400')), '42501', null, 'et ne demande pas de médicaments aux achats');
select throws_ok($$select * from store_purchase_needs(pg_temp.fac())$$, '42501', null, 'ni ne lit les seuils');

-- Dernier prix payé.
select is(pg_temp.price(22, 'papier', 12000), 'SUBMITTED', 'prix du papier');
select is(pg_temp.pass('papier'), 'APPROVED', 'approuvé');
select pg_temp.login(20);
select create_purchase_order((pg_temp.da('papier')).id, pg_temp.sup('Papeterie'), jsonb_build_array(jsonb_build_object(
  'request_item_id', (select id from purchase_request_items where store_item_id = pg_temp.item('Papier essai')), 'quantity', 3, 'unit_price', 10000, 'tax_rate', 18)), 35400);
select pg_temp.login(9);
select sign_purchase_order(o.id, 'SIGNED', null, o.updated_at) from purchase_orders o where o.purchase_request_id = (pg_temp.da('papier')).id;
select pg_temp.login(22);
select submit_purchase_request(pg_temp.fac(), 'GENERAL', 'papier 2', jsonb_build_array(jsonb_build_object('store_item_id', pg_temp.item('Papier essai'), 'quantity', 1)));
select is((select quantity_expected::int from store_purchase_needs(pg_temp.fac()) where name = 'Papier essai'), 20, 'commandé et demandé : comptés une fois');
select throws_ok($$select * from purchase_last_prices((pg_temp.da('papier 2')).id)$$, 'P0002', null, 'derniers prix : les achats seulement');
select pg_temp.login(20);
select is((select unit_price::int from purchase_last_prices((pg_temp.da('papier 2')).id)), 11800, 'dernier prix payé, taxes comprises');

-- ---------------------------------------------------------------- lectures
select pg_temp.login(9);
select is((select count(*)::int from purchase_missing_approvals(array[(pg_temp.da('petite')).id, (pg_temp.da('papier')).id])), 2, 'plusieurs demandes à la fois');
select is((select count(*)::int from purchase_missing_approvals(array[]::uuid[])), 0, 'aucune demande : rien');
select is((select count(*)::int from purchase_missing_approvals(null)), 0, 'liste absente : rien');
select is(pg_temp.act(2, 'papier'), null, 'pas la demande d''un autre');
select throws_ok($$select * from purchase_missing_approvals(array(select gen_random_uuid() from generate_series(1, 501)))$$,
                 '22023', null, 'lecture limitée');
reset role;
select is((select count(*)::int from unnest(array['advise_purchase_request(uuid,text,text,integer)', 'purchase_missing_approvals(uuid[])', 'purchase_medical_advice(uuid,boolean,date)',
  'store_purchase_needs(uuid)', 'purchase_last_prices(uuid)', 'submit_purchase_request(uuid,text,text,jsonb,uuid,date,text,uuid,boolean)',
  'update_purchase_request(uuid,text,jsonb,uuid,date,text,timestamptz,boolean)']) f where has_function_privilege('anon', 'public.' || f, 'execute')), 0, 'rien pour un visiteur non connecté');
select throws_ok($$update public.purchase_requests set medical = false where reason = 'médicaments'$$, '23514', null, 'des produits de santé sont toujours médicaux');
select ok(not exists (select 1 from domain_events where event_type = 'purchasing.request_advised' and payload::text ~ '(suffisent|test)'), 'événements sans texte libre');

-- ---------------------------------------------------------------- cumuls de profils
insert into public.role_permissions (role_id, permission_id) select r.id, p.id from public.roles r, public.permissions p
where (r.code, p.code) in (('DIRECTEUR', 'purchasing.approve'), ('ACHETEUR', 'purchasing.advise_medical')) on conflict do nothing;
set local role authenticated;
select pg_temp.ask(12, 'du directeur', 1, 1000);
select is(pg_temp.act(9, 'du directeur'), 'FINANCE,DIRECTION|ADVISE', 'directeur qui a aussi les finances : un autre donne l''avis sur sa demande');
select pg_temp.advise(9, 'du directeur');
select is(pg_temp.act(12, 'du directeur'), 'DIRECTION|DECIDE', 'puis il peut l''approuver');
select pg_temp.ask_medical(16, 'cumul');
select pg_temp.advise(20, 'cumul');
select throws_ok($$select pg_temp.price(16, 'cumul', 100)$$, '42501', 'La personne qui a donné l''avis n''indique pas les prix.', 'avis puis prix : jamais la même personne');
select pg_temp.decide(12, 'du DF');
select pg_temp.login(20);
select is((select status from create_purchase_order((pg_temp.da('du DF')).id, pg_temp.sup('Papeterie'), jsonb_build_array(jsonb_build_object(
  'request_item_id', (select i.id from purchase_request_items i where i.purchase_request_id = (pg_temp.da('du DF')).id), 'quantity', 1, 'unit_price', 200000, 'tax_rate', 0)), 200000)),
  'TO_APPROVE', 'commande qui dépasse, sur une demande du directeur financier');
select pg_temp.login(12);
select is((select f.missing::text from purchase_orders o, purchase_order_follow_up(array[o.id]) f where o.purchase_request_id = (pg_temp.da('du DF')).id),
          '{DIRECTION}', 'le directeur accepte le dépassement');

select * from finish();
rollback;
