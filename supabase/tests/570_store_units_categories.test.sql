-- Paramètres du magasin : unités et conditionnements, équivalences par article, catégories.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.org() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.uid(p int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p))::uuid $$;
create function pg_temp.item(p text) returns public.store_items language sql security definer as $$
  select i from public.store_items i left join public.pharmacy_products p on p.id = i.product_id
  where i.name like $1 || '%' or p.code = $1 order by i.kind limit 1
$$;
create function pg_temp.it(p text) returns uuid language sql as $$ select (pg_temp.item(p)).id $$;
create function pg_temp.cat(p text) returns public.store_categories language sql security definer as $$
  select c from public.store_categories c where code = p and organization_id = pg_temp.org()
$$;
create function pg_temp.unit(p text) returns public.store_units language sql security definer as $$
  select u from public.store_units u where name = p and organization_id = pg_temp.org()
$$;
create function pg_temp.sup() returns uuid language sql security definer as $$
  select id from public.pharmacy_suppliers where name like 'Papeterie%' and organization_id = pg_temp.org() order by name limit 1
$$;
create function pg_temp.svc(p text) returns uuid language sql security definer as $$
  select id from public.services where code = p and facility_id = pg_temp.fac()
$$;
-- Équivalences en cours : « carton:1000 boîte:100 ».
create function pg_temp.eq(p text) returns text language sql security definer as $$
  select string_agg(unit_label || ':' || case when smaller then '/' else '' end || units, ' ' order by smaller, units desc)
  from public.store_item_units where item_id = pg_temp.it(p) and valid_to is null
$$;
create function pg_temp.set_units(p text, p_eq jsonb, p_reason text default null, p_buy text default null, p_issue text default null, p_use text default null, p_unit text default null)
returns jsonb language sql as $$
  select public.save_store_item_units(pg_temp.it(p), coalesce(p_unit, (pg_temp.item(p)).unit_label), p_buy, p_issue, p_use, p_eq, p_reason, (pg_temp.item(p)).updated_at)
$$;
create function pg_temp.set_product(p_code text, p_pack text, p_units int, p_why text default null) returns void language sql as $$
  select public.save_pharmacy_product(p.id, p.code, p.name, p.category, p.dispensing_unit, p.form, p.strength, p.inn, p.brand_name, p.medication_id, p.requires_prescription,
    p.storage_conditions, p_pack, p_units, p.minimum_stock, p.maximum_stock, p.status, p.status_reason, p.updated_at, p.national_product_id, p_why)
  from public.pharmacy_products p where p.code = p_code
$$;
create function pg_temp.enter(p_doc text, p_line jsonb) returns uuid language sql as $$
  select (public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(p_line), pg_temp.sup(), p_doc)).id
$$;
create function pg_temp.lot(p uuid) returns public.store_lots language sql security definer as $$ select l from public.store_lots l where receipt_id = p $$;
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

-- Reprise et listes de départ ----------------------------------------------------------------
select is((select count(*)::int from public.store_items where category_id is null), 0, 'chaque article a sa catégorie');
select is((pg_temp.item('Papier')).category_id, (pg_temp.cat('BUR')).id, 'le papier est en fournitures de bureau');
select is((pg_temp.item('PARA-500')).category_id, (pg_temp.cat('MED')).id, 'le paracétamol est en médicaments');
select is(pg_temp.eq('Papier'), 'carton:5', 'l''emballage d''achat est une équivalence');
select ok((pg_temp.unit('boîte de 100')).id is not null, 'les conditionnements du pharmacien sont dans la liste');
insert into public.organizations (id, code, name) values ('00000000-0000-4000-8000-0000000000f1', 'ESSAI2', 'Autre clinique');
select is((select count(*)::int from public.store_categories where organization_id = '00000000-0000-4000-8000-0000000000f1'), 12, 'une nouvelle organisation a ses catégories');
select ok((select count(*) from public.store_units where organization_id = '00000000-0000-4000-8000-0000000000f1') >= 15, 'et ses unités');

set local role authenticated;

-- Lecture et droits ----------------------------------------------------------------------------
select pg_temp.login('1002');
select is((select count(*)::int from public.store_units) + (select count(*)::int from public.store_categories) + (select count(*)::int from public.store_item_units), 0,
          'l''accueil ne lit pas les réglages');
select throws_ok($$select public.store_item_sheet(pg_temp.it('Papier'))$$, '42501', null, 'ni les unités d''un article');
select throws_ok($$select public.save_store_unit(null, 'fût')$$, '42501', null, 'ni ne crée d''unité');
select throws_ok($$insert into public.store_units (organization_id, name) values (pg_temp.org(), 'fût')$$, '42501', null, 'ni par écriture directe');
select pg_temp.login('1022');
select is((select count(*)::int from public.store_units where organization_id <> pg_temp.org()), 0, 'jamais ceux d''une autre organisation');
select throws_ok($$update public.store_item_units set units = 7$$, '42501', null, 'le magasinier non plus n''écrit pas directement');
select throws_ok($$update public.store_items set issue_unit = 'boîte'$$, '42501', null, 'ni sur la fiche');

-- Unités -------------------------------------------------------------------------------------
select lives_ok($$select public.save_store_unit(null, 'fût', 'Grand récipient')$$, 'le magasinier ajoute une unité');
select throws_ok($$select public.save_store_unit(null, 'Boite')$$, '23505', 'Une unité porte déjà ce nom.', 'le même nom, sans accent, est refusé');
select throws_ok($$select public.save_store_unit(null, '  ')$$, '22023', null, 'nom obligatoire');
select lives_ok($$select public.save_store_unit((pg_temp.unit('fût')).id, 'tonneau', null, (pg_temp.unit('fût')).updated_at)$$, 'une unité pas utilisée change de nom');
select throws_ok($$select public.save_store_unit((pg_temp.unit('ramette')).id, 'rame', null, (pg_temp.unit('ramette')).updated_at)$$, '22023', null, 'une unité utilisée garde son nom');
select lives_ok($$select public.save_store_unit((pg_temp.unit('ramette')).id, 'ramette', '500 feuilles', (pg_temp.unit('ramette')).updated_at)$$, 'mais sa description change');
select throws_ok($$select public.save_store_unit((pg_temp.unit('tonneau')).id, 'x', null, now() - interval '1 day')$$, '40001', null, 'modifiée entre-temps');
select throws_ok($$select public.set_store_unit_active((pg_temp.unit('tonneau')).id, false, ' ', (pg_temp.unit('tonneau')).updated_at)$$, '22023', null, 'désactiver se justifie');
select lives_ok($$select public.set_store_unit_active((pg_temp.unit('tonneau')).id, false, 'jamais utilisé', (pg_temp.unit('tonneau')).updated_at)$$, 'désactivation');
select throws_ok($$delete from public.store_units where name = 'tonneau'$$, '42501', null, 'rien ne s''efface');

-- Équivalences d'une fourniture ------------------------------------------------------------------
select lives_ok($$select public.save_store_item(null, 'gants jetables', (pg_temp.cat('ENT')).id, 'pièce', 500, 5000, 'carton', 1000, p_facility_id => pg_temp.fac())$$, 'nouvelle fourniture achetée en cartons');
select is(pg_temp.eq('Gants jetables'), 'carton:1000', 'son carton est une équivalence');
select throws_ok($$select public.save_store_item(null, 'z1', (pg_temp.cat('ENT')).id, 'baril')$$, '22023', null, 'unité hors de la liste refusée');
select throws_ok($$select public.save_store_item(null, 'z2', (pg_temp.cat('ENT')).id, 'tonneau')$$, '22023', null, 'unité désactivée refusée');
select throws_ok($$select public.save_store_item(null, 'z3', (pg_temp.cat('MED')).id, 'pièce')$$, '22023', null, 'une fourniture n''est pas un médicament');
select throws_ok($$select public.save_store_item(null, 'z4', (pg_temp.cat('ENT')).id, 'pièce', p_purchase_unit => 'Pièce', p_units_per_purchase_unit => 5)$$, '22023', null, 'emballage différent de l''unité');

-- Entrée faite avant tout changement : 2 cartons de 1000.
insert into t values ('R1', pg_temp.enter('F-U1', jsonb_build_object('item_id', pg_temp.it('Gants jetables'), 'packs', 2, 'units_per_unit', 1000, 'pack_cost', 20000)));
select is((select row((l).quantity_available, (l).counted_unit, (l).counted_factor, (l).unit_cost)::text from (select pg_temp.lot(pg_temp.v('R1')) as l) x), '(2000,carton,1000,20.0000)', '2 cartons = 2000 gants');

select throws_ok($$select public.save_store_item((pg_temp.item('Gants jetables')).id, 'Gants jetables', (pg_temp.cat('ENT')).id, 'pièce', null, null, 'carton', 500, p_expected_updated_at => (pg_temp.item('Gants jetables')).updated_at)$$,
                 '22023', null, 'la fiche ne change pas le contenu du carton');
select lives_ok($$select public.save_store_item((pg_temp.item('Gants jetables')).id, 'Gants jetables', (pg_temp.cat('AUT')).id, 'pièce', null, null, 'carton', 1000, p_expected_updated_at => (pg_temp.item('Gants jetables')).updated_at)$$,
                'le reste de la fiche, si');
select throws_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"carton","units":1000}]', null, 'carton', 'boîte')$$, '22023', null, 'une unité choisie a sa valeur');
select lives_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"carton","units":1000},{"unit":"Boite","units":100}]', null, 'carton', 'boite')$$, 'ajouter la boîte de 100 ne se justifie pas');
select is(pg_temp.eq('Gants jetables'), 'carton:1000 boîte:100', 'deux équivalences, au nom de la liste');
select is((pg_temp.item('Gants jetables')).issue_unit::text, 'boîte', 'distribuée en boîtes');
select throws_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"carton","units":500},{"unit":"boîte","units":100}]', null, 'carton', 'boîte')$$, '22023',
                 'Indiquez pourquoi cette équivalence change.', 'changer se justifie');
select throws_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"boîte","units":100},{"unit":"Boîte","units":50}]', 'x')$$, '22023', null, 'pas deux fois la même');
select throws_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"pièce","units":100}]', 'x')$$, '22023', null, 'pas l''unité de stock');
select throws_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"boîte","units":0}]', 'x')$$, '22023', null, 'contenu positif');
select throws_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"boîte","units":2.5}]', 'x')$$, '22023', null, 'contenu entier');
select throws_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"boîte","units":100,"smaller":true}]', 'x', p_issue => 'boîte')$$, '22023', null, 'on ne distribue pas dans plus petit que l''unité de stock');
select throws_ok($$select public.save_store_item_units(pg_temp.it('Gants jetables'), 'pièce', null, null, null, '[]', 'x', now() - interval '1 day')$$, '40001', null, 'article modifié entre-temps');
select throws_ok($$select pg_temp.set_units('Gants jetables', '[]', 'x', p_unit => 'paire')$$, '22023', null, 'l''unité de stock ne change plus : il y a du stock');

select lives_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"carton","units":500},{"unit":"boîte","units":100}]', 'le fournisseur a changé ses cartons', 'carton', 'boîte')$$, 'le carton passe à 500');
select is((pg_temp.item('Gants jetables')).units_per_purchase_unit, 500, 'les achats suivent');
select is((select row((l).quantity_available, (l).quantity_received, (l).counted_factor)::text from (select pg_temp.lot(pg_temp.v('R1')) as l) x), '(2000,2000,1000)', 'l''entrée déjà faite ne change pas');
select is((select sum(quantity)::int from public.store_movements where item_id = pg_temp.it('Gants jetables')), 2000, 'ni ses mouvements');
select is((select row(units, valid_to is not null)::text from public.store_item_units
           where id = (select replaces_id from public.store_item_units where item_id = pg_temp.it('Gants jetables') and unit_label = 'carton' and valid_to is null)),
          '(1000,t)', 'l''ancienne valeur est gardée, fermée');
select is(jsonb_array_length(public.store_item_sheet(pg_temp.it('Gants jetables')) -> 'past'), 1, 'et se lit sur la page de l''article');
select throws_ok($$select pg_temp.enter('F-U2', jsonb_build_object('item_id', pg_temp.it('Gants jetables'), 'packs', 1, 'units_per_unit', 1000))$$, '22023', null,
                 'un écran resté sur l''ancien carton n''enregistre rien');
insert into t values ('R2', pg_temp.enter('F-U3', jsonb_build_object('item_id', pg_temp.it('Gants jetables'), 'quantity', 3, 'unit', 'boîte', 'units_per_unit', 100, 'pack_cost', 5000)));
select is((select row((l).quantity_available, (l).counted_unit, (l).unit_cost)::text from (select pg_temp.lot(pg_temp.v('R2')) as l) x), '(300,boîte,50.0000)', 'entrée comptée en boîtes, au coût de la boîte');
select throws_ok($$select pg_temp.enter('F-U4', jsonb_build_object('item_id', pg_temp.it('Gants jetables'), 'quantity', 3, 'unit', 'palette'))$$, '22023', null, 'unité inconnue de l''article');
insert into t values ('R3', pg_temp.enter('F-U5', jsonb_build_object('item_id', pg_temp.it('Gants jetables'), 'quantity', 40)));
select is((select row((l).quantity_available, (l).counted_unit)::text from (select pg_temp.lot(pg_temp.v('R3')) as l) x), '(40,)', 'entrée à la pièce, comme avant');
select is((select row(category, subcategory, issue_unit, jsonb_array_length(units))::text from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Gants jetables')),
          '("Autres fournitures",,boîte,2)', 'l''état du stock porte la catégorie et les unités');

-- Consommation : 1 bidon = 5 litres.
select lives_ok($$select pg_temp.set_units('Savon', '[{"unit":"carton","units":4},{"unit":"litre","units":5,"smaller":true}]', null, 'carton', null, 'litre')$$, 'une unité plus petite que l''unité de stock');
select is(pg_temp.eq('Savon'), 'carton:4 litre:/5', '1 bidon = 5 litres');
select throws_ok($$select pg_temp.enter('F-U6', jsonb_build_object('item_id', pg_temp.it('Savon'), 'quantity', 3, 'unit', 'litre'))$$, '22023', null, 'on ne reçoit pas des litres dans un stock de bidons');

-- Demande et remise ------------------------------------------------------------------------------
select pg_temp.login('1005');
select is((select row(issue_unit, units_per_issue_unit)::text from public.store_availability(pg_temp.fac(), 'SERVICE') where item_id = pg_temp.it('Gants jetables')), '(boîte,100)',
          'le demandeur voit l''unité de distribution');
insert into t select 'D1', (public.submit_store_request(pg_temp.fac(), 'SERVICE', 'Besoin', jsonb_build_array(
  jsonb_build_object('item_id', pg_temp.it('Gants jetables'), 'quantity', 2, 'unit', 'boîte', 'units_per_unit', 100)), pg_temp.svc('CONS'))).id;
select is((select row(quantity_requested, unit_label, asked_unit, asked_factor)::text from public.store_request_items where store_request_id = pg_temp.v('D1')), '(200,pièce,boîte,100)', '2 boîtes demandées = 200');
select throws_ok($$select public.submit_store_request(pg_temp.fac(), 'SERVICE', 'Besoin', jsonb_build_array(
  jsonb_build_object('item_id', pg_temp.it('Gants jetables'), 'quantity', 2, 'unit', 'boîte', 'units_per_unit', 50)), pg_temp.svc('CONS'))$$, '22023', null, 'contenu périmé à l''écran');
select throws_ok($$select public.submit_store_request(pg_temp.fac(), 'SERVICE', 'Besoin', jsonb_build_array(
  jsonb_build_object('item_id', pg_temp.it('Gants jetables'), 'quantity', 2000, 'unit', 'boîte')), pg_temp.svc('CONS'))$$, '22023', null, 'au plus 100 000 unités');
select pg_temp.login('1022');
select lives_ok($$select pg_temp.set_units('Gants jetables', '[{"unit":"carton","units":500},{"unit":"boîte","units":50}]', 'boîtes de 50', 'carton', 'boîte')$$, 'la boîte passe à 50');
select is((select row(quantity_requested, asked_factor)::text from public.store_request_items where store_request_id = pg_temp.v('D1')), '(200,100)', 'la demande déjà faite garde 200');

-- Produit médical : au pharmacien ------------------------------------------------------------------
select throws_ok($$select pg_temp.set_units('PARA-500', '[]', 'x')$$, '42501', null, 'le magasinier ne règle pas un produit médical');
select throws_ok($$select public.set_store_item_category(pg_temp.it('PARA-500'), (pg_temp.cat('MED')).id, (pg_temp.item('PARA-500')).updated_at)$$, '42501', null, 'ni son classement');
select pg_temp.login('1015');
select throws_ok($$select pg_temp.set_units('Gants jetables', '[]', 'x')$$, '42501', null, 'le pharmacien ne règle pas une fourniture');
select is(public.store_item_sheet(p_product_id => (pg_temp.item('PARA-500')).product_id) ->> 'can_edit', 'true', 'il ouvre les unités de son produit');
select throws_ok($$select pg_temp.set_units('PARA-500', '[{"unit":"boîte de 1000","units":500}]', 'x', 'boîte de 1000')$$, '22023', null, 'le conditionnement d''achat se règle sur la fiche du produit');
select lives_ok($$select pg_temp.set_units('PARA-500', format('[{"unit":"%s","units":%s},{"unit":"sachet","units":10}]', (pg_temp.item('PARA-500')).purchase_unit, (pg_temp.item('PARA-500')).units_per_purchase_unit)::jsonb,
                    null, (pg_temp.item('PARA-500')).purchase_unit, 'sachet')$$, 'il ajoute la plaquette et la distribue');
select lives_ok($$select public.save_store_category(null, 'MEDICAL', (pg_temp.cat('MED')).id, null, 'antalgiques')$$, 'il crée une sous-catégorie');
select is((select row(code, name)::text from public.store_categories where name = 'Antalgiques'), '(MED-01,Antalgiques)', 'code proposé, majuscule en tête');
select lives_ok($$select public.set_store_item_category(pg_temp.it('PARA-500'), (pg_temp.cat('MED-01')).id, (pg_temp.item('PARA-500')).updated_at)$$, 'il y classe le produit');
select lives_ok($$select public.save_store_category(null, 'MEDICAL', (pg_temp.cat('DIS')).id, null, 'pansements')$$, 'autre sous-catégorie');
select throws_ok($$select public.set_store_item_category(pg_temp.it('PARA-500'), (pg_temp.cat('DIS-01')).id, (pg_temp.item('PARA-500')).updated_at)$$, '22023', null, 'un médicament n''est pas un dispositif');
select throws_ok($$select public.save_store_category(null, 'MEDICAL', null, 'X', 'Homéopathie')$$, '22023', null, 'les catégories médicales sont fixes');
select throws_ok($$select public.save_store_category((pg_temp.cat('MED')).id, 'MEDICAL', null, 'MED', 'Remèdes', null, (pg_temp.cat('MED')).updated_at)$$, '22023', null, 'elles ne se renomment pas');
select throws_ok($$select public.set_store_category_active((pg_temp.cat('MED')).id, false, 'x', (pg_temp.cat('MED')).updated_at)$$, '22023', null, 'ni ne se désactivent');
select throws_ok($$select public.save_store_category(null, 'GENERAL', null, null, 'Jardin')$$, '42501', null, 'le pharmacien ne touche pas aux fournitures');
reset role;
-- La fiche du produit change : le magasin suit, le reste ne bouge pas.
update public.pharmacy_products set purchase_unit = 'boîte de 500', units_per_purchase_unit = 500 where code = 'PARA-500';
select is(pg_temp.eq('PARA-500'), 'boîte de 500:500 sachet:10', 'nouveau conditionnement, la plaquette reste');
select ok((pg_temp.unit('boîte de 500')).id is not null, 'ajouté à la liste');
update public.pharmacy_products set name = name || ' bis' where code = 'PARA-500';
select is((pg_temp.item('PARA-500')).category_id, (pg_temp.cat('MED-01')).id, 'la sous-catégorie reste');
update public.pharmacy_products set category = 'CONSUMABLE', medication_id = null where code = 'PARA-500';
select is((pg_temp.item('PARA-500')).category_id, (pg_temp.cat('CONS')).id, 'sauf si le produit change de catégorie');
set local role authenticated;

-- Catégories des fournitures -------------------------------------------------------------------------
select pg_temp.login('1022');
select throws_ok($$select public.save_store_category(null, 'MEDICAL', (pg_temp.cat('MED')).id, null, 'x')$$, '42501', null, 'le magasinier ne touche pas au médical');
select lives_ok($$select public.save_store_category(null, 'GENERAL', null, null, 'matériel de jardin')$$, 'nouvelle catégorie');
select ok((pg_temp.cat('MATE')).id is not null, 'code tiré du nom');
select lives_ok($$select public.save_store_category(null, 'GENERAL', (pg_temp.cat('MATE')).id, 'ARROS', 'Arrosage')$$, 'sous-catégorie');
select throws_ok($$select public.save_store_category(null, 'GENERAL', (pg_temp.cat('ARROS')).id, null, 'Tuyaux')$$, '22023', null, 'deux niveaux seulement');
select throws_ok($$select public.save_store_category(null, 'GENERAL', null, 'BUR', 'Autre bureau')$$, '23505', 'Une catégorie porte déjà le code BUR.', 'code unique');
select throws_ok($$select public.save_store_category(null, 'GENERAL', null, null, 'LINGE')$$, '23505', 'Une catégorie porte déjà ce nom à cet endroit.', 'nom unique au même endroit');
select throws_ok($$select public.save_store_category(null, 'GENERAL', null, 'é!', 'Vélos')$$, '22023', null, 'code lisible');
select throws_ok($$select public.save_store_category((pg_temp.cat('ARROS')).id, 'GENERAL', null, 'ARROS', 'Arrosage', null, (pg_temp.cat('ARROS')).updated_at)$$, '22023', null, 'une sous-catégorie le reste');
select lives_ok($$select public.save_store_category((pg_temp.cat('ARROS')).id, 'GENERAL', (pg_temp.cat('ENT')).id, 'ARROS', 'Arrosage', null, (pg_temp.cat('ARROS')).updated_at)$$, 'elle change de catégorie');
select throws_ok($$select public.set_store_category_active((pg_temp.cat('ENT')).id, false, 'x', (pg_temp.cat('ENT')).updated_at)$$, '22023', null, 'pas avec des sous-catégories actives');
select throws_ok($$select public.set_store_category_active((pg_temp.cat('ARROS')).id, false, null, (pg_temp.cat('ARROS')).updated_at)$$, '22023', null, 'désactiver se justifie');
select lives_ok($$select public.save_store_item((pg_temp.item('Gants jetables')).id, 'Gants jetables', (pg_temp.cat('ARROS')).id, 'pièce', null, null, 'carton', 500, p_expected_updated_at => (pg_temp.item('Gants jetables')).updated_at)$$, 'article classé');
select is((select row(category, subcategory)::text from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Gants jetables')), '("Produits d''entretien et d''hygiène",Arrosage)', 'catégorie et sous-catégorie');
select lives_ok($$select public.set_store_category_active((pg_temp.cat('ARROS')).id, false, 'plus de jardin', (pg_temp.cat('ARROS')).updated_at)$$, 'désactivation');
select lives_ok($$select public.save_store_item((pg_temp.item('Gants jetables')).id, 'Gants jetables', (pg_temp.cat('ARROS')).id, 'pièce', null, null, 'carton', 500, p_expected_updated_at => (pg_temp.item('Gants jetables')).updated_at)$$, 'l''article y reste');
select throws_ok($$select public.save_store_item(null, 'Tuyau', (pg_temp.cat('ARROS')).id, 'pièce')$$, '22023', null, 'mais aucun nouveau n''y entre');

-- Changer d'unité de stock tant que rien n'est compté dedans.
select lives_ok($$select public.save_store_item(null, 'Encre', (pg_temp.cat('INF')).id, 'flacon', 0, null, 'carton', 12)$$, 'article neuf');
select lives_ok($$select pg_temp.set_units('Encre', '[{"unit":"carton","units":24}]', 'erreur de départ', 'carton', p_unit => 'pièce')$$, 'son unité de stock se corrige');
select is((select string_agg(stock_unit || units, ',') from public.store_item_units where item_id = pg_temp.it('Encre') and valid_to is null), 'pièce24', 'les équivalences partent de la nouvelle unité');
select lives_ok($$select pg_temp.set_units('Encre', '[{"unit":"carton","units":24},{"unit":"boîte","units":6},{"unit":"gramme","units":9,"smaller":true}]', null, 'carton', 'boîte', 'gramme')$$, 'distribué par boîte, consommé au gramme');
select lives_ok($$select pg_temp.set_units('Encre', '[{"unit":"carton","units":24},{"unit":"boîte","units":6},{"unit":"gramme","units":9,"smaller":true}]', 'encore', 'carton', 'boîte', 'gramme', 'flacon')$$, 'l''unité de stock change encore');
select is((select row(issue_unit, consumption_unit)::text from pg_temp.item('Encre')), '(boîte,gramme)', 'les unités gardées à l''écran restent');
insert into t select 'DA', (public.submit_purchase_request(pg_temp.fac(), 'GENERAL', 'encre', jsonb_build_array(jsonb_build_object('store_item_id', pg_temp.it('Encre'), 'quantity', 5)))).id;
select is(public.store_item_sheet(pg_temp.it('Encre')) ->> 'unit_locked', 'true', 'une demande d''achat en cours verrouille l''unité');
select throws_ok($$select pg_temp.set_units('Encre', '[{"unit":"carton","units":12}]', 'x', 'carton', p_unit => 'pièce')$$, '22023', null, 'elle ne change plus');
-- Noms et unités désactivées.
select is((public.save_store_unit(null, 'Bobine')).name::text, 'bobine', 'majuscule retirée');
select is((public.save_store_unit(null, 'UI')).name::text, 'UI', 'un sigle reste');
select lives_ok($$select public.set_store_unit_active((pg_temp.unit('bobine')).id, false, 'inutile', (pg_temp.unit('bobine')).updated_at)$$, 'désactivée');
reset role;
-- Fiches d'avant : le conditionnement d'achat porte le nom de l'unité.
update public.pharmacy_products set purchase_unit = 'gélule', units_per_purchase_unit = 10 where code = 'OMEP-20';
insert into public.store_items (organization_id, kind, category_id, name, unit_label, purchase_unit, units_per_purchase_unit)
values (pg_temp.org(), 'GENERAL', (pg_temp.cat('BUR')).id, 'Vieille fiche', 'pièce', 'pièce', 1);
select is((app.store_counted(pg_temp.item('OMEP-20'), '{"unit":"gélule","units_per_unit":10}', 'L')).factor, 10, 'le contenu distingue les deux');
select is((app.store_counted(pg_temp.item('OMEP-20'), '{"unit":"gélule"}', 'L')).factor, 1, 'sans contenu : l''unité');
set local role authenticated;
select lives_ok($$select public.save_store_item(pg_temp.it('Vieille fiche'), 'Vieille fiche', (pg_temp.cat('BUR')).id, 'pièce', null, null, 'pièce', 1, p_expected_updated_at => (pg_temp.item('Vieille fiche')).updated_at)$$, 'une fiche d''avant se modifie encore');

-- Fiche du produit, à la pharmacie --------------------------------------------------------------------
select pg_temp.login('1015');
select lives_ok($$select pg_temp.set_product('GENTA-80', 'boîte', 10)$$, 'premier conditionnement : pas de motif');
select throws_ok($$select pg_temp.set_product('GENTA-80', 'boîte', 50)$$, '22023', 'Le conditionnement d''achat change : indiquez pourquoi.', 'son contenu change : motif');
select throws_ok($$select pg_temp.set_product('GENTA-80', 'ampoule', 50, 'x')$$, '22023', null, 'pas le nom de l''unité');
select throws_ok($$select pg_temp.set_product('GENTA-80', 'bobine', 50, 'x')$$, '22023', null, 'ni une unité désactivée');
select lives_ok($$select pg_temp.set_units('GENTA-80', '[{"unit":"boîte","units":10},{"unit":"millilitre","units":2,"smaller":true}]', null, 'boîte', null, 'millilitre')$$, 'consommé au millilitre');
select lives_ok($$select pg_temp.set_product('GENTA-80', 'boîte', 50, 'nouveau fournisseur')$$, 'changé avec son motif');
select ok(exists (select 1 from public.store_settings_history(pg_temp.fac(), 'UNITS', 'Gentamicine') where reason = 'nouveau fournisseur'), 'le pharmacien lit l''historique de ses unités, avec le motif');
select is((select count(*)::int from public.store_settings_history(pg_temp.fac()) where section not in ('UNITS', 'CATEGORIES')), 0, 'pas les autres rubriques');
select throws_ok($$select * from public.store_settings_history(pg_temp.fac(), 'LOCATIONS')$$, '42501', null, 'même demandées par leur nom');
select lives_ok($$select pg_temp.set_product('GENTA-80', 'millilitre', 20, 'essai')$$, 'l''unité de consommation devient un conditionnement');
select is((pg_temp.item('GENTA-80')).consumption_unit, null, 'elle ne sert plus à consommer');
select pg_temp.login('1005');
select throws_ok($$select pg_temp.set_units('Encre', '[]', 'x')$$, '42501', null, 'l''accueil ne règle rien');
select throws_ok($$select * from public.store_settings_history(pg_temp.fac(), 'UNITS')$$, '42501', null, 'ni ne lit l''historique');
select pg_temp.login('1022');

-- Historique --------------------------------------------------------------------------------------
select is((select row(action, changes -> 0 ->> 'before', changes -> 0 ->> 'after', reason)::text from public.store_settings_history(pg_temp.fac(), 'UNITS', 'Gants jetables')
           where changes::text like '%1 carton = 1000%' and action = 'UPDATE'),
          '(UPDATE,"1 carton = 1000 pièce","1 carton = 500 pièce","le fournisseur a changé ses cartons")', 'une équivalence changée : avant, après, pourquoi');
select is((select count(*)::int from public.store_settings_history(pg_temp.fac(), 'UNITS', 'Gants jetables')), 4, 'une ligne par changement, sans les fermetures');
select is((select count(*)::int from public.store_settings_history(pg_temp.fac(), 'UNITS') where author = 'SIGAP' and action = 'INSERT'), 0, 'les listes de départ n''y figurent pas');
select ok(exists (select 1 from public.store_settings_history(pg_temp.fac(), 'UNITS', 'tonneau') where reason = 'jamais utilisé'), 'la désactivation d''une unité y est');
select is((select changes -> 0 ->> 'after' from public.store_settings_history(pg_temp.fac(), 'CATEGORIES', 'ARROS') where action = 'UPDATE' and changes::text like '%parent_id%'),
          'Produits d''entretien et d''hygiène', 'le déplacement d''une catégorie se lit en clair');
select ok(exists (select 1 from public.store_settings_history(pg_temp.fac(), 'ITEMS', 'Gants jetables') where changes::text like '%"Arrosage"%'), 'le classement d''un article aussi');

-- Verrous, même sans RLS ------------------------------------------------------------------------------
reset role;
select throws_ok($$delete from public.store_item_units$$, '22023', null, 'une équivalence ne s''efface pas');
select throws_ok($$update public.store_item_units set units = 3 where valid_to is null$$, '22023', null, 'ni ne se réécrit');
select throws_ok($$update public.store_item_units set valid_to = null where valid_to is not null$$, '22023', null, 'ni ne se rouvre');
select throws_ok($$update public.store_categories set kind = 'MEDICAL' where code = 'BUR'$$, '22023', null, 'une catégorie reste du même côté');
select throws_ok($$truncate public.store_categories cascade$$, '22023', null, 'ni ne s''efface en masse');
select ok(not has_function_privilege('anon', 'public.save_store_unit(uuid, text, text, timestamptz)', 'execute'), 'rien pour un visiteur');

select * from finish();
rollback;
