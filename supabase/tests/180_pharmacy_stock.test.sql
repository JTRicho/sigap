-- Pharmacie (stock) : rôle et droits, catégorie PHARMACY, produits, réceptions (nouveau lot,
-- lot complété, rejeu), sorties pour perte, casse ou péremption, état du stock et alertes,
-- lecture par établissement, verrous en base (solde tenu par les mouvements, rien ne s'efface).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(76);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.prod(p_code text) returns public.pharmacy_products language sql security definer as $$
  select * from public.pharmacy_products where code = p_code
$$;
create function pg_temp.batch(p_code text, p_lot text) returns public.pharmacy_batches language sql security definer as $$
  select b.* from public.pharmacy_batches b join public.pharmacy_products p on p.id = b.product_id
  where p.code = p_code and b.batch_number = p_lot
$$;
create function pg_temp.svc(p_code text) returns uuid language sql security definer as $$
  select id from public.service_catalog where code = p_code
$$;
create function pg_temp.line(p_code text, p_lot text, p_expiry date, p_qty int, p_cost int default null)
returns jsonb language sql as $$
  select jsonb_build_object('product_id', (pg_temp.prod(p_code)).id, 'batch_number', p_lot,
                            'expiry_date', p_expiry, 'quantity', p_qty, 'unit_cost', p_cost)
$$;
create function pg_temp.stock(p_code text) returns record language sql as $$
  select (s.quantity_available, s.quantity_expired, s.below_minimum, s.expiring_soon)
  from public.pharmacy_stock('00000000-0000-4000-8000-000000000101') s where s.code = p_code
$$;
create function pg_temp.avail(p_code text) returns bigint language sql as $$
  select s.quantity_available from public.pharmacy_stock('00000000-0000-4000-8000-000000000101') s where s.code = p_code
$$;
create function pg_temp.ev_count(p_type text) returns int language sql security definer as $$
  select count(*)::int from public.domain_events where event_type = p_type
$$;
grant execute on function pg_temp.login(text), pg_temp.prod(text), pg_temp.batch(text, text), pg_temp.svc(text),
  pg_temp.line(text, text, date, int, int), pg_temp.stock(text), pg_temp.avail(text), pg_temp.ev_count(text)
  to authenticated;

-- Rôle, droits, catégorie ------------------------------------------------------------
select ok((select is_active from public.roles where code = 'PHARMACIEN'), 'le rôle pharmacien est actif');
select is((select array_agg(p.code::text order by p.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where r.code = 'PHARMACIEN'),
          array['patient.view', 'pharmacy.dispense', 'pharmacy.manage_catalog', 'pharmacy.manage_stock', 'pharmacy.view'],
          'droits du pharmacien');
select ok('PHARMACY' = any (app.service_categories()), 'catégorie PHARMACY dans le catalogue des prix');
select is((select count(*)::int from public.patient_insurance_rates where category = 'PHARMACY'), 1,
          'une carte de démonstration a un taux pour la pharmacie');
select is((select count(*)::int from public.pharmacy_products), 20, '20 produits de démonstration');
select is((select count(*)::int from public.pharmacy_products p join public.service_catalog c on c.id = p.service_catalog_id
           where c.category = 'PHARMACY'), 19, '19 produits vendables, tous dans la catégorie Pharmacie');
select ok((pg_temp.prod('ALCOOL-1L')).service_catalog_id is null, 'l''alcool est à usage interne (pas de prix de vente)');

-- Préparation : un acte d'une autre catégorie, un acte pharmacie libre.
insert into public.service_catalog (organization_id, code, name, category, unit_price) values
  ('00000000-0000-4000-8000-000000000001', 'PH-TEST', 'Produit test', 'PHARMACY', 500),
  ('00000000-0000-4000-8000-000000000001', 'PH-TEST2', 'Produit test 2', 'PHARMACY', 700);

set local role authenticated;

-- État du stock et alertes -------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select is(pg_temp.stock('PARA-500')::text, '(3400,0,f,t)', 'paracétamol : 3400 utilisables, un lot périme bientôt');
select is(pg_temp.stock('GENTA-80')::text, '(200,20,f,f)', 'gentamicine : 200 utilisables et 20 périmées à sortir');
select is(pg_temp.stock('SRO')::text, '(60,0,t,f)', 'SRO sous le stock minimum');
select is(pg_temp.stock('METOC-10')::text, '(0,0,t,f)', 'métoclopramide jamais reçu : en alerte');
select is((select unit_price from public.pharmacy_stock('00000000-0000-4000-8000-000000000101') where code = 'PARA-500'),
          25, 'le prix de vente vient du catalogue');

-- Lecture selon les droits
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select * from public.pharmacy_stock('00000000-0000-4000-8000-000000000101')$$,
                 '42501', 'Vous n''avez pas accès au stock de la pharmacie de cet établissement.',
                 'le caissier ne voit pas le stock');
select is((select count(*)::int from public.pharmacy_batches), 0, 'le caissier ne lit aucun lot');
select is((select count(*)::int from public.pharmacy_stock_movements), 0, 'ni aucun mouvement');
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select is((select count(*)::int from public.pharmacy_products), 20, 'l''accueil lit la liste des produits');
select is((select count(*)::int from public.pharmacy_receipts), 0, 'mais pas les réceptions');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select count(*)::int from public.pharmacy_batches), 21, 'le médecin voit les lots');
select is(pg_temp.avail('AMOX-500'), 1500::bigint, 'et le stock disponible');

-- Produits ------------------------------------------------------------------------------
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'MEDICATION', 'comprimé')$$,
                 '42501', 'Vous n''avez pas le droit de gérer les produits de la pharmacie.',
                 'le médecin ne gère pas les produits');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select public.save_pharmacy_product(null, 'test 1', 'Produit', 'MEDICATION', 'comprimé')$$,
                 '22023', 'Code : lettres majuscules, chiffres, tiret (30 caractères au plus).', 'code invalide');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'MEDICATION', '  ')$$,
                 '22023', 'Unité de délivrance : obligatoire (comprimé, ampoule, flacon…), 30 caractères au plus.',
                 'unité obligatoire');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'MEDICATION', 'comprimé', null, null,
                                                        null, null, false, 100, 50)$$,
                 '22023', 'Stock maximum : au moins égal au stock minimum (1 000 000 au plus).', 'maximum sous le minimum');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'CONSUMABLE', 'pièce', null, null,
                                                        (select id from public.medications where code = 'PARA-500'))$$,
                 '22023', 'Seul un médicament se relie au référentiel des médicaments.', 'consommable sans médicament');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'MEDICATION', 'comprimé', null, null,
                                                        null, pg_temp.svc('CONS-GEN'))$$,
                 '22023', 'Reliez le produit à un acte de la catégorie « Pharmacie » du catalogue des prix.',
                 'le prix vient d''un acte Pharmacie');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'MEDICATION', 'comprimé', null, null,
                                                        null, pg_temp.svc('PH-PARA-500'))$$,
                 '23505', 'Ce code de produit ou cet acte du catalogue est déjà utilisé.', 'un acte, un produit');
select lives_ok($$select public.save_pharmacy_product(null, 'test-1', ' Bande de crêpe ', 'CONSUMABLE', 'rouleau', null,
                                                       null, null, pg_temp.svc('PH-TEST'), false, 10, 100)$$,
                'le pharmacien crée un produit');
select is((select row(code, name)::text from public.pharmacy_products where code = 'TEST-1'),
          '(TEST-1,"Bande de crêpe")', 'code en majuscules, désignation nettoyée');
select throws_ok($$select public.save_pharmacy_product((pg_temp.prod('TEST-1')).id, 'TEST-1', 'Bande', 'CONSUMABLE',
                                                        'rouleau', null, null, null, pg_temp.svc('PH-TEST'), false, 10,
                                                        100, true, '2000-01-01')$$,
                 '40001', 'Ce produit a été modifié entre-temps. Rechargez-le.', 'version périmée');
select throws_ok($$select public.save_pharmacy_product((pg_temp.prod('TEST-1')).id, 'TEST-1', 'Bande', 'CONSUMABLE',
                                                        'rouleau', null, null, null, pg_temp.svc('PH-TEST2'), false, 10,
                                                        100, true, (pg_temp.prod('TEST-1')).updated_at)$$,
                 '42501', 'Seule la direction financière peut changer l''acte (le prix de vente) relié à un produit.',
                 'le pharmacien ne change pas le prix d''un produit vendu');
select lives_ok($$select public.save_pharmacy_product((pg_temp.prod('ALCOOL-1L')).id, 'ALCOOL-1L', 'Alcool à 70° 1 litre',
                                                       'CONSUMABLE', 'flacon', null, null, null, pg_temp.svc('PH-TEST2'),
                                                       false, 10, 100, true, (pg_temp.prod('ALCOOL-1L')).updated_at)$$,
                'un produit interne peut devenir vendable');
select throws_ok($$select public.save_pharmacy_product((pg_temp.prod('PARA-500')).id, 'PARA-500', 'Paracétamol 500 mg',
                                                        'MEDICATION', 'boîte', 'comprimé', '500 mg',
                                                        (pg_temp.prod('PARA-500')).medication_id,
                                                        pg_temp.svc('PH-PARA-500'), false, 500, 5000, true,
                                                        (pg_temp.prod('PARA-500')).updated_at)$$,
                 '22023', 'Ce produit a déjà été reçu en « comprimé » : son unité ne change plus (créez un autre produit).',
                 'l''unité ne change plus après une réception');
select throws_ok($$select public.save_pharmacy_product((pg_temp.prod('SRO')).id, 'SRO', 'Sels de réhydratation orale',
                                                        'MEDICATION', 'sachet', 'sachet', null,
                                                        (pg_temp.prod('SRO')).medication_id, pg_temp.svc('PH-SRO'), false,
                                                        100, 1000, false, (pg_temp.prod('SRO')).updated_at)$$,
                 '22023', 'Il reste 60 sachet en stock : sortez-les avant de désactiver le produit.',
                 'pas de désactivation avec du stock');

-- Réceptions ----------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', 'Grossiste',
                     jsonb_build_array(pg_temp.line('SRO', 'X1', current_date + 100, 10)))$$,
                 '42501', 'Vous n''avez pas le droit d''enregistrer une réception dans cet établissement.',
                 'le médecin n''enregistre pas de réception');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', ' ',
                     jsonb_build_array(pg_temp.line('SRO', 'X1', current_date + 100, 10)))$$,
                 '22023', 'Fournisseur : obligatoire, 150 caractères au plus.', 'fournisseur obligatoire');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', 'Grossiste', '[]')$$,
                 '22023', 'Ajoutez au moins un produit reçu.', 'au moins une ligne');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', 'Grossiste',
                     jsonb_build_array(pg_temp.line('SRO', 'X1', current_date + 100, 10)), current_date + 1)$$,
                 '22023', 'Date de réception : aujourd''hui ou dans les 90 derniers jours.', 'pas de réception future');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', 'Grossiste',
                     jsonb_build_array(pg_temp.line('SRO', 'X1', current_date, 10)))$$,
                 '22023', 'Le lot X1 de « Sels de réhydratation orale » est périmé : il n''entre pas en stock.',
                 'un lot périmé n''entre pas');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', 'Grossiste',
                     jsonb_build_array(pg_temp.line('SRO', 'X1', current_date + 100, 0)))$$,
                 '22023', 'Quantité reçue invalide pour « Sels de réhydratation orale » (1 à 1 000 000 sachet).',
                 'quantité au moins 1');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', 'Grossiste',
                     jsonb_build_array(pg_temp.line('SRO', 'x1', current_date + 100, 10),
                                       pg_temp.line('SRO', 'X1 ', current_date + 100, 5)))$$,
                 '22023', 'Le lot X1 de « Sels de réhydratation orale » figure deux fois : regroupez les quantités.',
                 'un lot une seule fois par réception');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', 'Grossiste',
                     jsonb_build_array(pg_temp.line('PARA-500', 'PA2601', current_date + 100, 10)))$$,
                 '22023', format('Le lot PA2601 de « Paracétamol 500 mg » est déjà en stock avec la péremption du %s : vérifiez la date.',
                                 to_char(current_date + 540, 'DD/MM/YYYY')),
                 'un lot connu garde sa péremption');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', 'Grossiste',
                     '[{"product_id": "pas-un-uuid", "batch_number": "A", "expiry_date": "2030-01-01", "quantity": 1}]')$$,
                 '22023', 'Une ligne de la réception est invalide.', 'ligne illisible');
select is((select count(*)::int from public.pharmacy_receipts), 1, 'aucune réception refusée n''a laissé de trace');

select lives_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', ' Grossiste Démo ',
                    jsonb_build_array(pg_temp.line('SRO', 'sr2701', current_date + 600, 200, 90),
                                      pg_temp.line('PARA-500', 'PA2601', current_date + 540, 100, 12)),
                    current_date, 'BL-77', null, 'a0000000-0000-4000-8000-000000000001')$$,
                'le pharmacien enregistre une livraison');
select is(pg_temp.stock('SRO')::text, '(260,0,f,f)', 'le SRO repasse au-dessus du minimum');
select is(pg_temp.avail('PARA-500'), 3500::bigint, 'le lot connu est complété');
select is((pg_temp.batch('PARA-500', 'PA2601')).unit_cost, 12, 'le coût d''achat du lot est mis à jour');
select is((pg_temp.batch('SRO', 'SR2701')).quantity_available, 200, 'nouveau lot (numéro en majuscules)');
select matches((select receipt_number::text from public.pharmacy_receipts where delivery_note_number = 'BL-77'),
               '^REC', 'numéro de réception REC');
select is((select supplier_name::text from public.pharmacy_receipts where delivery_note_number = 'BL-77'),
          'Grossiste Démo', 'fournisseur nettoyé');
select lives_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101', 'Grossiste Démo',
                    jsonb_build_array(pg_temp.line('SRO', 'SR2701', current_date + 600, 200, 90)),
                    current_date, 'BL-77', null, 'a0000000-0000-4000-8000-000000000001')$$,
                'même demande renvoyée (double clic)');
select is(pg_temp.avail('SRO'), 260::bigint, 'rien de plus en stock');
select is(pg_temp.ev_count('pharmacy.receipt_recorded'), 1, 'un événement de réception');

-- Sorties ---------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GE2512')).id, 'EXPIRY')$$,
                 '42501', 'Vous n''avez pas le droit de sortir du stock dans cet établissement.',
                 'le médecin ne sort pas de stock');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GE2512')).id, 'EXPIRY')$$,
                 'P0002', 'Ce lot est introuvable.', 'sans accès à la pharmacie, le lot n''existe pas');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GE2607')).id, 'EXPIRY')$$,
                 '22023', format('Ce lot n''est pas encore périmé (péremption le %s) : choisissez perte ou casse.',
                                 to_char(current_date + 380, 'DD/MM/YYYY')),
                 'péremption seulement pour un lot périmé');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GE2607')).id, 'LOSS', 2)$$,
                 '22023', 'Indiquez le motif de la sortie.', 'motif obligatoire pour une perte');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GE2607')).id, 'DAMAGE', 201,
                                                             'Carton tombé')$$,
                 '22023', 'Il ne reste que 200 unité(s) dans ce lot.', 'pas plus que le disponible');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GE2607')).id, 'RECEIPT', 2,
                                                             'x')$$,
                 '22023', 'Type de sortie : perte, casse ou péremption.', 'type de sortie limité');
select lives_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GE2512')).id, 'EXPIRY')$$,
                'le lot périmé sort entièrement');
select lives_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GE2607')).id, 'DAMAGE', 3,
                                                            'Ampoules cassées')$$,
                'trois ampoules cassées');
select is(pg_temp.stock('GENTA-80')::text, '(197,0,f,f)', 'gentamicine : plus de stock périmé, 197 utilisables');
select is((select array_agg(row(movement_type, quantity, reason)::text order by quantity)
           from public.pharmacy_stock_movements where batch_id in ((pg_temp.batch('GENTA-80', 'GE2512')).id,
                                                                   (pg_temp.batch('GENTA-80', 'GE2607')).id)
             and movement_type <> 'RECEIPT'),
          array['(EXPIRY,-20,"Lot périmé")', '(DAMAGE,-3,"Ampoules cassées")'], 'mouvements de sortie enregistrés');

-- La caisse ne facture pas un produit à la main
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000)$$,
                'session de caisse ouverte');
select throws_ok($$select public.create_invoice_and_pay(
                     (select id from public.patients where last_name = 'HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                     jsonb_build_array(jsonb_build_object('service_id', pg_temp.svc('PH-PARA-500'), 'quantity', 10)),
                     (select id from public.payment_methods where code = 'CASH'), null, 1000)$$,
                 '22023', 'Un produit de la pharmacie se facture depuis sa délivrance par la pharmacie, pas à la main.',
                 'un produit ne se facture pas à la main à la caisse');
select pg_temp.login('00000000-0000-4000-8000-000000001015');

-- Écriture directe interdite aux utilisateurs
select throws_ok($$insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id,
                     movement_type, quantity, performed_by)
                   select organization_id, facility_id, id, product_id, 'RETURN', 10, auth.uid()
                   from public.pharmacy_batches limit 1$$,
                 '42501', null, 'pas d''écriture directe dans les mouvements');
select throws_ok($$update public.pharmacy_products set minimum_stock = 0$$, '42501', null,
                 'pas de modification directe des produits');

-- Verrous en base (même pour un accès technique) --------------------------------------------
reset role;
select throws_ok($$update public.pharmacy_batches set quantity_available = 9999
                   where id = (pg_temp.batch('SRO', 'SR2701')).id$$,
                 '22023', 'La quantité d''un lot ne change que par un mouvement de stock.',
                 'le solde d''un lot ne se modifie pas à la main');
select throws_ok($$update public.pharmacy_batches set expiry_date = expiry_date + 1
                   where id = (pg_temp.batch('SRO', 'SR2701')).id$$,
                 '22023', 'Le produit, le numéro et la péremption d''un lot ne changent pas.', 'péremption figée');
select throws_ok($$insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number,
                     expiry_date, quantity_available)
                   values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
                           (pg_temp.prod('SRO')).id, 'NEUF', current_date + 10, 5)$$,
                 '22023', 'Un lot entre en stock par une réception.', 'un lot naît vide');
select throws_ok($$update public.pharmacy_stock_movements set quantity = -1 where movement_type = 'DAMAGE'$$,
                 '22023', 'Un mouvement de stock ne se modifie pas : corrigez-le par un autre mouvement.',
                 'un mouvement ne se modifie pas');
select throws_ok($$delete from public.pharmacy_products where code = 'TEST-1'$$,
                 '22023', 'Les données de la pharmacie ne s''effacent pas (désactivez le produit ou faites un mouvement).',
                 'un produit ne s''efface pas');
select throws_ok($$truncate public.pharmacy_stock_movements cascade$$,
                 '22023', 'Les données de la pharmacie ne s''effacent pas en masse.', 'pas d''effacement en masse');
select throws_ok($$update public.service_catalog set category = 'OTHER' where code = 'PH-PARA-500'$$,
                 '22023', 'Cet acte est le prix d''un produit de la pharmacie : il reste dans la catégorie « Pharmacie ».',
                 'l''acte d''un produit reste dans la catégorie Pharmacie');
select is((select sum(m.quantity)::int from public.pharmacy_stock_movements m
           where m.batch_id = (pg_temp.batch('PARA-500', 'PA2601')).id),
          (pg_temp.batch('PARA-500', 'PA2601')).quantity_available, 'le solde du lot égale la somme de ses mouvements');
select ok((select count(*) from public.audit_logs where module = 'pharmacy') > 0, 'la pharmacie est tracée dans l''audit');

select * from finish();
rollback;
