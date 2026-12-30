-- Pharmacie à usage intérieur (stock) : rôle et droits, aucune vente (pas de prix ni de catégorie
-- au catalogue), paramètres, pharmacien responsable, fournisseurs agréés, produits (catégorie,
-- statut), réceptions justifiées (nouveau lot, lot complété, quarantaine, rejeu), annulation,
-- correction et blocage des lots, sorties pour perte, casse, péremption ou rappel, état du stock
-- et alertes, lecture par établissement, verrous en base (soldes tenus par les mouvements, rien
-- ne s'efface).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(206);

create function pg_temp.today() returns date language sql as $$
  select app.org_today('00000000-0000-4000-8000-000000000001')
$$;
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
create function pg_temp.sup(p_name text) returns public.pharmacy_suppliers language sql security definer as $$
  select * from public.pharmacy_suppliers where name = p_name
$$;
create function pg_temp.resp() returns public.pharmacy_responsibles language sql security definer as $$
  select * from public.pharmacy_responsibles
  where facility_id = '00000000-0000-4000-8000-000000000101' order by starts_on desc, created_at desc limit 1
$$;
create function pg_temp.line(p_code text, p_lot text, p_expiry date, p_qty int, p_cost int default null)
returns jsonb language sql as $$
  select jsonb_build_object('product_id', (pg_temp.prod(p_code)).id, 'batch_number', p_lot,
                            'expiry_date', p_expiry, 'quantity', p_qty, 'unit_cost', p_cost)
$$;
-- Réception au site de Cotonou, chez le grossiste agréé, justifiée par une facture.
create function pg_temp.receive(p_lines jsonb, p_invoice text default 'FAC-T', p_request uuid default null,
                                p_supplier text default 'Grossiste Démo (fictif)')
returns public.pharmacy_receipts language sql as $$
  select public.record_pharmacy_receipt(p_facility_id => '00000000-0000-4000-8000-000000000101',
                                        p_supplier_id => (pg_temp.sup(p_supplier)).id, p_lines => p_lines,
                                        p_invoice_number => p_invoice, p_request_id => p_request)
$$;
create function pg_temp.stock(p_code text) returns record language sql as $$
  select (s.quantity_available, s.quantity_blocked, s.quantity_expired, s.below_minimum, s.expiring_soon)
  from public.pharmacy_stock('00000000-0000-4000-8000-000000000101') s where s.code = p_code
$$;
create function pg_temp.avail(p_code text) returns bigint language sql as $$
  select s.quantity_available from public.pharmacy_stock('00000000-0000-4000-8000-000000000101') s where s.code = p_code
$$;
create function pg_temp.ev_count(p_type text) returns int language sql security definer as $$
  select count(*)::int from public.domain_events where event_type = p_type
$$;
grant execute on function pg_temp.today(), pg_temp.login(text), pg_temp.prod(text), pg_temp.batch(text, text), pg_temp.sup(text),
  pg_temp.resp(), pg_temp.line(text, text, date, int, int), pg_temp.receive(jsonb, text, uuid, text),
  pg_temp.stock(text), pg_temp.avail(text), pg_temp.ev_count(text)
  to authenticated;

-- Rôle, droits, aucune vente -----------------------------------------------------------
select ok((select is_active from public.roles where code = 'PHARMACIEN'), 'le rôle pharmacien est actif');
select is((select array_agg(p.code::text order by p.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where r.code = 'PHARMACIEN'),
          array['hr.self', 'patient.view', 'patient.view_medical', 'pharmacy.dispense', 'pharmacy.inventory', 'pharmacy.manage_catalog',
                'pharmacy.manage_stock', 'pharmacy.patient_reports', 'pharmacy.receive', 'pharmacy.reports', 'pharmacy.view', 'purchasing.request', 'store.release_medical', 'store.request'],
          'droits du pharmacien (rien sur la caisse ; patient.view pour les demandes individualisées)');
select ok(not ('PHARMACY' = any (app.service_categories())), 'pas de catégorie Pharmacie au catalogue des prix');
select has_column('public', 'pharmacy_products', 'service_catalog_id', 'un produit peut avoir un prix au patient, fixé par les Finances (registre n°102)');
select is((select count(*)::int from public.pharmacy_products), 22, '22 produits de démonstration');
select is((select array_agg(distinct category::text order by category::text) from public.pharmacy_products),
          array['CONSUMABLE', 'MEDICAL_DEVICE', 'MEDICATION', 'REAGENT'], 'plusieurs catégories de produits');
select is((select count(*)::int from public.pharmacy_responsibles where ends_on is null), 1,
          'un pharmacien responsable désigné');

-- Un second site, avec son propre pharmacien.
insert into public.facilities (id, organization_id, code, name, facility_type)
values ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001', 'CSL-PN', 'Site test Porto-Novo',
        'CLINIC');
insert into auth.users (id, aud, role, email) values
  ('00000000-0000-4000-8000-000000009001', 'authenticated', 'authenticated', 'ph2@test.example');
insert into public.profiles (id, organization_id, default_facility_id, username, display_name)
values ('00000000-0000-4000-8000-000000009001', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000102', 'ph2', 'Pharmacien site 2');
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000009001', id, '00000000-0000-4000-8000-000000000102'
from public.roles where code = 'PHARMACIEN';

set local role authenticated;

-- État du stock et alertes -------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select is(pg_temp.stock('PARA-500')::text, '(3400,0,0,f,t)', 'paracétamol : 3400 utilisables, un lot périme bientôt');
select is(pg_temp.stock('GENTA-80')::text, '(200,0,20,f,f)', 'gentamicine : 200 utilisables et 20 périmées à sortir');
select is(pg_temp.stock('SRO')::text, '(60,0,0,t,f)', 'SRO sous le stock minimum');
select is(pg_temp.stock('CEFTRI-1G')::text, '(120,50,0,f,f)', 'ceftriaxone : 50 en quarantaine, hors stock utilisable');
select is((select row(out_of_stock, below_minimum, has_quarantine)::text
           from public.pharmacy_stock('00000000-0000-4000-8000-000000000101') where code = 'METOC-10'),
          '(t,t,f)', 'métoclopramide jamais reçu : rupture');
select ok((select has_quarantine from public.pharmacy_stock('00000000-0000-4000-8000-000000000101')
           where code = 'CEFTRI-1G'), 'alerte quarantaine');
select is((select stock_value from public.pharmacy_stock('00000000-0000-4000-8000-000000000101') where code = 'SRO'),
          6000::bigint, 'valeur du stock au coût d''acquisition');

-- Paramètre : délai d'alerte de péremption
select lives_ok($$select public.set_pharmacy_settings(30)$$, 'le pharmacien règle l''alerte à 30 jours');
select is(pg_temp.stock('PARA-500')::text, '(3400,0,0,f,f)', 'le lot à 45 jours n''est plus signalé');
select throws_ok($$select public.set_pharmacy_settings(0)$$, '22023',
                 'Délai d''alerte de péremption : entre 1 et 730 jours.', 'délai borné');
select lives_ok($$select public.set_pharmacy_settings(90)$$, 'retour à 90 jours');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.set_pharmacy_settings(60)$$, '42501',
                 'Vous n''avez pas le droit de gérer le référentiel de la pharmacie.', 'le médecin ne règle rien');

-- Lecture selon les droits
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select * from public.pharmacy_stock('00000000-0000-4000-8000-000000000101')$$,
                 '42501', 'Vous n''avez pas accès au stock de la pharmacie de cet établissement.',
                 'le caissier ne voit pas le stock');
select is((select count(*)::int from public.pharmacy_batches), 0, 'le caissier ne lit aucun lot');
select is((select count(*)::int from public.pharmacy_stock_movements), 0, 'ni aucun mouvement');
select is((select count(*)::int from public.pharmacy_suppliers), 0, 'ni les fournisseurs');
select is((select count(*)::int from public.pharmacy_responsibles), 0, 'ni le pharmacien responsable');
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select is((select count(*)::int from public.pharmacy_products), 22, 'l''accueil lit la liste des produits');
select is((select count(*)::int from public.pharmacy_receipts), 0, 'mais pas les réceptions');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select count(*)::int from public.pharmacy_batches), 0,
          'le médecin ne voit ni les lots, ni les coûts (la disponibilité viendra avec les demandes)');
select is((select count(*)::int from public.pharmacy_suppliers), 0, 'ni les fournisseurs');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select is((select count(*)::int from public.pharmacy_batches), 24, 'le directeur financier voit les lots');
select is(pg_temp.avail('AMOX-500'), 1500::bigint, 'et le stock disponible');
select is((select count(*)::int from public.pharmacy_responsibles), 1, 'et le pharmacien responsable');

-- Pharmacien responsable -----------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select public.designate_pharmacy_responsible('00000000-0000-4000-8000-000000000101',
                     '00000000-0000-4000-8000-000000001015', pg_temp.today(), 'ONPB-2')$$,
                 '42501', 'Vous n''avez pas le droit de désigner le pharmacien responsable de cet établissement.',
                 'le pharmacien ne se désigne pas lui-même');
select pg_temp.login('00000000-0000-4000-8000-000000001001');
select throws_ok($$select public.designate_pharmacy_responsible('00000000-0000-4000-8000-000000000101',
                     '00000000-0000-4000-8000-000000001001', pg_temp.today(), 'ONPB-2')$$,
                 '42501', 'Vous ne pouvez pas vous désigner vous-même.', 'personne ne se désigne soi-même');
select throws_ok($$select public.designate_pharmacy_responsible('00000000-0000-4000-8000-000000000101',
                     '00000000-0000-4000-8000-000000001005', pg_temp.today(), 'ONPB-2')$$,
                 '22023', 'Cette personne n''a pas de compte actif de pharmacien dans cet établissement.',
                 'un médecin n''est pas désigné pharmacien responsable');
select throws_ok($$select public.designate_pharmacy_responsible('00000000-0000-4000-8000-000000000101',
                     '00000000-0000-4000-8000-000000009001', pg_temp.today(), 'ONPB-2')$$,
                 '22023', 'Cette personne n''a pas de compte actif de pharmacien dans cet établissement.',
                 'ni le pharmacien d''un autre site');
select throws_ok($$select public.designate_pharmacy_responsible('00000000-0000-4000-8000-000000000101',
                     '00000000-0000-4000-8000-000000001015', pg_temp.today(), '  ')$$,
                 '22023', 'Indiquez le numéro d''inscription à l''Ordre des pharmaciens (ou le justificatif d''habilitation).',
                 'numéro d''inscription obligatoire');
select throws_ok($$select public.designate_pharmacy_responsible('00000000-0000-4000-8000-000000000101',
                     '00000000-0000-4000-8000-000000001015', pg_temp.today() - 20, 'ONPB-2')$$,
                 '22023', format('La désignation en cours commence le %s : la nouvelle doit commencer après.',
                                 to_char(pg_temp.today() - 20, 'DD/MM/YYYY')),
                 'pas deux désignations le même jour');
select lives_ok($$select public.designate_pharmacy_responsible('00000000-0000-4000-8000-000000000101',
                    '00000000-0000-4000-8000-000000001015', pg_temp.today(), 'ONPB-0002', 'Pharmacien')$$,
                'l''administrateur désigne le pharmacien responsable à partir d''aujourd''hui');
select is((select array_agg(row(license_number, ends_on = pg_temp.today() - 1)::text order by starts_on)
           from public.pharmacy_responsibles),
          array['("ONPB-DEMO-0001 (fictif)",t)', '(ONPB-0002,)'],
          'la désignation précédente se termine la veille');
select throws_ok($$select public.end_pharmacy_responsibility((pg_temp.resp()).id, pg_temp.today(), '')$$,
                 '22023', 'Indiquez le motif de la fin de responsabilité.', 'motif de fin obligatoire');
select lives_ok($$select public.end_pharmacy_responsibility((pg_temp.resp()).id, pg_temp.today(), 'Départ')$$,
                'fin de responsabilité');
select throws_ok($$select public.end_pharmacy_responsibility((pg_temp.resp()).id, pg_temp.today(), 'Départ')$$,
                 '22023', 'Cette désignation est déjà close.', 'une seule fin');
select throws_ok($$select public.designate_pharmacy_responsible('00000000-0000-4000-8000-000000000101',
                    '00000000-0000-4000-8000-000000001015', pg_temp.today(), 'ONPB-0003')$$,
                 '22023', 'Une désignation précédente couvre déjà cette date.', 'pas de chevauchement');
select lives_ok($$select public.designate_pharmacy_responsible('00000000-0000-4000-8000-000000000101',
                    '00000000-0000-4000-8000-000000001015', pg_temp.today() + 1, 'ONPB-0003')$$,
                'nouvelle désignation à partir de demain');
select is(pg_temp.ev_count('pharmacy.responsible_designated'), 2, 'désignations tracées par un événement');

-- Fournisseurs ----------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select throws_ok($$select public.save_pharmacy_supplier(null, 'Fournisseur Test', 'WHOLESALER', 'PENDING')$$,
                 '42501', 'Vous n''avez pas le droit de gérer le référentiel de la pharmacie.',
                 'le directeur financier ne gère pas les fournisseurs');
select is((select count(*)::int from public.pharmacy_suppliers where supplies_health_products), 2, 'mais il les voit');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select public.save_pharmacy_supplier(null, 'Fournisseur Test', 'WHOLESALER', 'APPROVED', 'AGR-1',
                                                         pg_temp.today() + 10)$$,
                 '22023', 'Le pharmacien enregistre le fournisseur « à agréer » : le médecin-chef l''agrée, puis le directeur confirme.',
                 'le pharmacien n''agrée pas');
select throws_ok($$select public.save_pharmacy_supplier(null, 'Fournisseur Test', 'WHOLESALER', 'TO_CONFIRM', 'AGR-1',
                                                         pg_temp.today() + 10)$$,
                 '22023', 'Le pharmacien enregistre le fournisseur « à agréer » : le médecin-chef l''agrée, puis le directeur confirme.',
                 'ni ne donne le premier accord');
select throws_ok($$select public.save_pharmacy_supplier(null, 'Fournisseur Test', 'WHOLESALER', 'VALIDE')$$,
                 '22023', 'Statut : à agréer ou suspendu.', 'statut connu');
select throws_ok($$select public.save_pharmacy_supplier(null, 'Fournisseur Test', 'WHOLESALER', 'SUSPENDED')$$,
                 '22023', 'Indiquez pourquoi ce fournisseur est suspendu.', 'suspension motivée');
select throws_ok($$select public.save_pharmacy_supplier(null, 'Fournisseur Test', 'GROSSISTE', 'PENDING')$$,
                 '22023', 'Catégorie : grossiste-répartiteur, fabricant, centrale d''achat ou autre.', 'catégorie connue');
select throws_ok($$select public.save_pharmacy_supplier(null, 'Fournisseur Test', 'WHOLESALER', 'PENDING',
                                                         p_email => 'pas un courriel')$$,
                 '22023', 'Courriel invalide.', 'courriel vérifié');
select lives_ok($$select public.save_pharmacy_supplier(null, ' Fournisseur Test ', 'WHOLESALER', 'PENDING',
                                                        p_tax_id => '3201900000000', p_contact_name => 'M. Test')$$,
                'le pharmacien crée un fournisseur en attente de justificatif');
select throws_ok($$select public.save_pharmacy_supplier(null, 'FOURNISSEUR TEST', 'OTHER', 'PENDING')$$,
                 '23505', 'Un fournisseur porte déjà ce nom.', 'pas deux fournisseurs du même nom');
select throws_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Fournisseur Test')).id, 'Fournisseur Test',
                                                         'WHOLESALER', 'APPROVED', 'AGR-1', pg_temp.today() + 10,
                                                         p_expected_updated_at => '2000-01-01')$$,
                 '40001', 'Ce fournisseur a été modifié entre-temps. Rechargez-le.', 'version périmée');

-- Produits ------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'MEDICATION', 'comprimé')$$,
                 '42501', 'Vous n''avez pas le droit de gérer le référentiel de la pharmacie.',
                 'le médecin ne gère pas les produits');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select public.save_pharmacy_product(null, 'test 1', 'Produit', 'MEDICATION', 'comprimé')$$,
                 '22023', 'Code : commence par une lettre ; lettres majuscules, chiffres, tiret ou tiret bas (30 caractères au plus).', 'code invalide');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'VACCIN', 'dose')$$,
                 '22023', 'Catégorie : médicament, dispositif médical, consommable médical, réactif, produit de laboratoire ou autre.',
                 'catégorie connue');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'MEDICATION', '  ')$$,
                 '22023', 'Unité de délivrance : obligatoire (comprimé, ampoule, flacon…), 30 caractères au plus.',
                 'unité obligatoire');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'MEDICATION', 'comprimé',
                                                        p_minimum_stock => 100, p_maximum_stock => 50)$$,
                 '22023', 'Stock maximum : au moins égal au stock minimum (1 000 000 au plus).', 'maximum sous le minimum');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'CONSUMABLE', 'pièce',
                     p_medication_id => (select id from public.medications where code = 'PARA-500'))$$,
                 '22023', 'Seul un médicament se relie au référentiel des médicaments.', 'consommable sans médicament');
select throws_ok($$select public.save_pharmacy_product(null, 'TEST-1', 'Produit', 'CONSUMABLE', 'pièce',
                                                        p_status => 'SUSPENDED')$$,
                 '22023', 'Indiquez pourquoi ce produit est suspendu ou retiré.', 'suspension motivée');
select lives_ok($$select public.save_pharmacy_product(null, 'test-1', ' Bande de crêpe ', 'MEDICAL_DEVICE', 'rouleau',
                                                       p_brand_name => 'Crêpe Démo',
                                                       p_storage_conditions => 'Au sec', p_minimum_stock => 10,
                                                       p_maximum_stock => 100)$$,
                'le pharmacien crée un produit');
select is((select row(code, name, category, brand_name, status)::text from public.pharmacy_products where code = 'TEST-1'),
          '(TEST-1,"Bande de crêpe",MEDICAL_DEVICE,"Crêpe Démo",ACTIVE)', 'code en majuscules, désignation nettoyée');
select throws_ok($$select public.save_pharmacy_product((pg_temp.prod('TEST-1')).id, 'TEST-1', 'Bande', 'MEDICAL_DEVICE',
                                                        'rouleau', p_expected_updated_at => '2000-01-01')$$,
                 '40001', 'Ce produit a été modifié entre-temps. Rechargez-le.', 'version périmée');
select throws_ok($$select public.save_pharmacy_product((pg_temp.prod('PARA-500')).id, 'PARA-500', 'Paracétamol 500 mg',
                                                        'MEDICATION', 'boîte', 'comprimé', '500 mg', 'paracétamol',
                                                        p_medication_id => (pg_temp.prod('PARA-500')).medication_id,
                                                        p_minimum_stock => 500, p_maximum_stock => 5000,
                                                        p_expected_updated_at => (pg_temp.prod('PARA-500')).updated_at)$$,
                 '22023', 'Ce produit a déjà du stock : sa catégorie, sa forme, son dosage, son unité (comprimé) et son médicament ne changent plus (créez un autre produit).',
                 'l''unité ne change plus après une réception');
select throws_ok($$select public.save_pharmacy_product((pg_temp.prod('PARA-500')).id, 'PARA-500', 'Paracétamol 500 mg',
                                                        'MEDICATION', 'comprimé', 'comprimé', '1 g', 'paracétamol',
                                                        p_medication_id => (pg_temp.prod('PARA-500')).medication_id,
                                                        p_expected_updated_at => (pg_temp.prod('PARA-500')).updated_at)$$,
                 '22023', 'Ce produit a déjà du stock : sa catégorie, sa forme, son dosage, son unité (comprimé) et son médicament ne changent plus (créez un autre produit).',
                 'le dosage d''un produit en stock ne change plus');
select lives_ok($$select public.save_pharmacy_product((pg_temp.prod('METOC-10')).id, 'METOC-10', 'Métoclopramide 10 mg',
                                                       'MEDICATION', 'comprimé', 'comprimé orodispersible', '10 mg',
                                                       'métoclopramide',
                                                       p_medication_id => (pg_temp.prod('METOC-10')).medication_id,
                                                       p_minimum_stock => 100, p_maximum_stock => 1000,
                                                       p_expected_updated_at => (pg_temp.prod('METOC-10')).updated_at)$$,
                'un produit jamais reçu se corrige librement');
select lives_ok($$select public.save_pharmacy_product(null, 'AMLO-5', 'Amlodipine 5 mg', 'MEDICATION', 'comprimé',
                                                       'comprimé', '5 mg', 'amlodipine',
                                                       p_medication_id => (select id from public.medications where code = 'AMLO-5'))$$,
                'produit relié au référentiel des médicaments');
select ok((pg_temp.prod('AMLO-5')).requires_prescription, 'il reprend « ordonnance obligatoire » du référentiel');
select throws_ok($$select public.save_pharmacy_product(null, 'BOITE', 'Produit', 'CONSUMABLE', 'pièce',
                                                        p_units_per_purchase_unit => 10)$$,
                 '22023', 'Précisez le conditionnement d''achat (boîte, carton…).', 'conditionnement nommé');
select lives_ok($$select public.save_pharmacy_product((pg_temp.prod('SRO')).id, 'SRO', 'Sels de réhydratation orale',
                                                       'MEDICATION', 'sachet', 'sachet', null,
                                                       'sels de réhydratation orale',
                                                       p_medication_id => (pg_temp.prod('SRO')).medication_id,
                                                       p_minimum_stock => 100, p_maximum_stock => 1000,
                                                       p_status => 'SUSPENDED', p_status_reason => 'Alerte qualité',
                                                       p_expected_updated_at => (pg_temp.prod('SRO')).updated_at)$$,
                'un produit en stock peut être suspendu');
select is((select row(status, quantity_available, out_of_stock, below_minimum)::text
           from public.pharmacy_stock('00000000-0000-4000-8000-000000000101') where code = 'SRO'),
          '(SUSPENDED,60,f,f)', 'son stock reste visible, sans alerte de rupture');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : ce produit est suspendu, il ne se reçoit plus.',
                 'un produit suspendu ne se reçoit pas');
select lives_ok($$select public.save_pharmacy_product((pg_temp.prod('SRO')).id, 'SRO', 'Sels de réhydratation orale',
                                                       'MEDICATION', 'sachet', 'sachet', null,
                                                       'sels de réhydratation orale',
                                                       p_medication_id => (pg_temp.prod('SRO')).medication_id,
                                                       p_minimum_stock => 100, p_maximum_stock => 1000,
                                                       p_status_reason => 'ignoré',
                                                       p_expected_updated_at => (pg_temp.prod('SRO')).updated_at)$$,
                'le produit est réactivé');
select is((pg_temp.prod('SRO')).status_reason, null, 'un produit actif n''a pas de motif de suspension');

-- Réceptions ----------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)))$$,
                 '42501', 'Vous n''avez pas le droit d''enregistrer une réception dans cet établissement.',
                 'le médecin n''enregistre pas de réception');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)), 'F',
                                          null, 'Centrale Démo (fictive)')$$,
                 '22023', 'Le fournisseur Centrale Démo (fictive) n''est pas agréé (à agréer par le médecin-chef) : la pharmacie ne peut pas recevoir sa livraison.',
                 'un fournisseur non agréé ne livre pas');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101',
                     (pg_temp.sup('Grossiste Démo (fictif)')).id,
                     jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)))$$,
                 '22023', 'Indiquez la pièce qui justifie la réception : numéro de facture ou de bon de livraison.',
                 'une réception est justifiée par une pièce');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101',
                     gen_random_uuid(), jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)), 'F')$$,
                 '22023', 'Choisissez le fournisseur dans la liste des fournisseurs.', 'fournisseur du référentiel');
select throws_ok($$select pg_temp.receive('[]')$$, '22023', 'Ajoutez au moins un produit reçu.', 'au moins une ligne');
select throws_ok($$select public.record_pharmacy_receipt('00000000-0000-4000-8000-000000000101',
                     (pg_temp.sup('Grossiste Démo (fictif)')).id,
                     jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)), 'F',
                     p_received_on => pg_temp.today() + 1)$$,
                 '22023', 'Date de réception : aujourd''hui ou dans les 90 derniers jours.', 'pas de réception future');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() - 1, 10)))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : le lot X1 est périmé, il n''entre pas en stock.',
                 'un lot périmé n''entre pas');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 0)))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : la quantité reçue doit être un nombre entier de 1 à 1 000 000 (unité : sachet).',
                 'quantité au moins 1');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'x1', pg_temp.today() + 100, 10),
                                                            pg_temp.line('SRO', 'X1 ', pg_temp.today() + 100, 5)))$$,
                 '22023', 'Ligne 2 (Sels de réhydratation orale) : le lot X1 figure deux fois, regroupez les quantités.',
                 'un lot une seule fois par réception');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('PARA-500', 'PARA-L1', pg_temp.today() + 100, 10)))$$,
                 '22023', format('Ligne 1 (Paracétamol 500 mg) : le lot PARA-L1 est déjà en stock avec la péremption du %s. Vérifiez la date ; si la première saisie était fausse, corrigez le lot.',
                                 to_char(pg_temp.today() + 540, 'DD/MM/YYYY')),
                 'un lot connu garde sa péremption');
select throws_ok($$select pg_temp.receive('[{"product_id": "pas-un-uuid", "batch_number": "A", "expiry_date": "2030-01-01", "quantity": 1}]')$$,
                 '22023', 'Ligne 1 : produit introuvable.', 'ligne illisible');
select throws_ok($$select pg_temp.receive('{"product_id": "x"}')$$,
                 '22023', 'Réception invalide : la liste des produits reçus est illisible.', 'liste illisible');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10) || '{"packs": 1}'))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : indiquez la quantité reçue, soit en unités (sachet), soit en conditionnements (non précisé).',
                 'quantité ou conditionnements, pas les deux');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', null, 10) || '{"expiry_date": "2029/03"}'))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : date de péremption obligatoire, au format 31/03/2028 ou 03/2028.',
                 'péremption illisible');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)
                                                            || jsonb_build_object('manufactured_on', pg_temp.today() + 1)))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : la date de fabrication doit précéder la réception et la péremption.',
                 'fabrication avant la réception');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)
                                                            || '{"manufactured_on": "hier"}'))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : date de fabrication illisible (format 15/03/2026 ou 03/2026).',
                 'fabrication illisible');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)
                                                            || '{"quarantine": "oui"}'))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : « quarantaine » vaut oui ou non.', 'quarantaine oui ou non');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10) || '{"quantity": 2.5}'))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : la quantité reçue doit être un nombre entier de 1 à 1 000 000 (unité : sachet).',
                 'quantité entière');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10) || '{"batch_number": {"a": 1}}'))$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : numéro de lot obligatoire (50 caractères au plus).',
                 'numéro de lot en texte');
select is(app.parse_expiry_date('03/2028'), '2028-03-31'::date, 'péremption au mois : dernier jour du mois (03/2028)');
select is(app.parse_expiry_date('2028-02'), '2028-02-29'::date, 'péremption au mois : dernier jour du mois (2028-02)');
select is(app.parse_manufacturing_date('03/2026'), '2026-03-01'::date, 'fabrication au mois : premier jour du mois');
select is(app.parse_expiry_date('05/03/2027'), '2027-03-05'::date, 'JJ/MM/AAAA lu à la française');
select is(app.parse_expiry_date('31/02/2027'), null::date, 'date impossible refusée');
select is((select count(*)::int from public.pharmacy_receipts), 1, 'aucune réception refusée n''a laissé de trace');

select lives_ok($$select public.record_pharmacy_receipt(
                    p_facility_id => '00000000-0000-4000-8000-000000000101',
                    p_supplier_id => (pg_temp.sup('Grossiste Démo (fictif)')).id,
                    p_lines => jsonb_build_array(
                      pg_temp.line('SRO', 'sr2701', pg_temp.today() + 600, 200, 90)
                        || jsonb_build_object('manufactured_on', to_char(pg_temp.today() - 200, 'MM/YYYY')),
                      pg_temp.line('PARA-500', 'PARA-L1', pg_temp.today() + 540, 100, 12)
                        || jsonb_build_object('manufactured_on', to_char(pg_temp.today() - 100, 'DD/MM/YYYY'))),
                    p_delivery_note_number => 'BL-77', p_order_reference => 'BC-12',
                    p_request_id => 'a0000000-0000-4000-8000-000000000001')$$,
                'le pharmacien enregistre une livraison justifiée par un bon de livraison');
select is(pg_temp.stock('SRO')::text, '(260,0,0,f,f)', 'le SRO repasse au-dessus du minimum');
select is(pg_temp.avail('PARA-500'), 3500::bigint, 'le lot connu est complété');
select is(row((pg_temp.batch('PARA-500', 'PARA-L1')).unit_cost, (pg_temp.batch('PARA-500', 'PARA-L1')).quantity_received,
              (pg_temp.batch('PARA-500', 'PARA-L1')).manufactured_on)::text,
          row(12.0000, 3100, pg_temp.today() - 100)::text, 'coût mis à jour, quantité reçue cumulée, fabrication complétée');
select is(row(b.quantity_available, b.manufactured_on, b.supplier_id = (pg_temp.sup('Grossiste Démo (fictif)')).id,
              b.receipt_id = r.id, b.status)::text,
          row(200, date_trunc('month', pg_temp.today() - 200)::date, true, true, 'AVAILABLE')::text,
          'nouveau lot : numéro en majuscules, fabrication au mois, fournisseur et réception d''origine')
from pg_temp.batch('SRO', 'SR2701') b, public.pharmacy_receipts r where r.delivery_note_number = 'BL-77';
select is((select row(left(receipt_number, 3), invoice_number, order_reference)::text from public.pharmacy_receipts
           where delivery_note_number = 'BL-77'), '(REC,,BC-12)', 'numéro de réception REC et pièces');
select lives_ok($$select public.record_pharmacy_receipt(
                    p_facility_id => '00000000-0000-4000-8000-000000000101',
                    p_supplier_id => (pg_temp.sup('Grossiste Démo (fictif)')).id,
                    p_lines => jsonb_build_array(pg_temp.line('SRO', 'SR2701', pg_temp.today() + 600, 200, 90)),
                    p_delivery_note_number => 'BL-77', p_request_id => 'a0000000-0000-4000-8000-000000000001')$$,
                'même demande renvoyée (double clic)');
select is(pg_temp.avail('SRO'), 260::bigint, 'rien de plus en stock');
select is(pg_temp.ev_count('pharmacy.receipt_recorded'), 1, 'un événement de réception');

select lives_ok($$select pg_temp.receive(jsonb_build_array(
                    jsonb_build_object('product_id', (pg_temp.prod('AMOX-500')).id, 'batch_number', 'AMX-9',
                                       'expiry_date', to_char(pg_temp.today() + 400, 'MM/YYYY'),
                                       'packs', 3, 'pack_cost', 2500),
                    pg_temp.line('IBU-400', 'IBU-J', pg_temp.today(), 5),
                    pg_temp.line('OMEP-20', 'OMEP-Q', pg_temp.today() + 300, 100) || '{"quarantine": true}',
                    pg_temp.line('CEFTRI-1G', 'CEF-L2', pg_temp.today() + 700, 10) || '{"quarantine": false}'))$$,
                'réception en boîtes, lot utilisable jusqu''à ce soir, lot mis en quarantaine');
select is(row((pg_temp.batch('AMOX-500', 'AMX-9')).quantity_available, (pg_temp.batch('AMOX-500', 'AMX-9')).unit_cost,
              (pg_temp.batch('AMOX-500', 'AMX-9')).expiry_date)::text,
          row(300, 25.0000, (date_trunc('month', pg_temp.today() + 400) + interval '1 month' - interval '1 day')::date)::text,
          '3 boîtes de 100 = 300 gélules à 25 FCFA, péremption au dernier jour du mois');
select is(pg_temp.stock('IBU-400')::text, '(1005,0,0,f,t)', 'un lot qui périme aujourd''hui est encore utilisable');
select is(pg_temp.stock('OMEP-20')::text, '(800,100,0,f,f)', 'le lot en quarantaine n''est pas utilisable');
select is(row((pg_temp.batch('OMEP-20', 'OMEP-Q')).status, (pg_temp.batch('OMEP-20', 'OMEP-Q')).status_reason)::text,
          '(QUARANTINE,"Contrôle à réception")', 'quarantaine motivée');
select is(pg_temp.stock('CEFTRI-1G')::text, '(120,60,0,f,f)', 'un lot en quarantaine complété y reste');
select is((select right(receipt_number, 6)::int from public.pharmacy_receipts where invoice_number = 'FAC-T')
          - (select right(receipt_number, 6)::int from public.pharmacy_receipts where delivery_note_number = 'BL-77'),
          1, 'le double clic n''a pas consommé de numéro REC');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('IBU-400', 'IBU-L1', null, 10)
                     || jsonb_build_object('expiry_date', (pg_temp.batch('IBU-400', 'IBU-L1')).expiry_date, 'quarantine', true)),
                     'FAC-Q')$$,
                 '22023', 'Ligne 1 (Ibuprofène 400 mg) : le lot IBU-L1 est déjà en stock et utilisable ; pour le contrôler, mettez tout le lot en quarantaine avant de recevoir la suite.',
                 'pas de quarantaine ignorée sur un lot déjà disponible');

-- Fournisseur dont l'habilitation a expiré
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select lives_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Test')).id, 'AGR-1', pg_temp.today() + 10,
                                                          (pg_temp.sup('Fournisseur Test')).updated_at)$$,
                'le médecin-chef agrée le fournisseur une fois son justificatif reçu');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select lives_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Test')).id, true, null,
                                                         (pg_temp.sup('Fournisseur Test')).updated_at)$$,
                'la directrice confirme');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select lives_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('FER-FOL', 'FER-T', pg_temp.today() + 300, 50)),
                                         'FT-1', null, 'Fournisseur Test')$$,
                'il livre');
reset role;
update public.pharmacy_suppliers set authorization_expires_on = pg_temp.today() - 1 where name = 'Fournisseur Test';
set local role authenticated;
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('FER-FOL', 'FER-T2', pg_temp.today() + 300, 50)),
                                          'FT-2', null, 'Fournisseur Test')$$,
                 '22023', format('L''agrément du fournisseur Fournisseur Test a expiré le %s : le médecin-chef doit le renouveler, puis le directeur le confirmer.',
                                 to_char(pg_temp.today() - 1, 'DD/MM/YYYY')),
                 'habilitation expirée : livraison refusée');

-- Annulation d'une réception mal saisie, correction d'un lot ---------------------------
select lives_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('CEFTRI-1G', 'CEF-ERR', pg_temp.today() + 300, 500),
                                                           pg_temp.line('METOC-10', 'MET-1', pg_temp.today() + 300, 100)),
                                         'FAC-ERR')$$,
                'réception avec une erreur de quantité');
select throws_ok($$select public.cancel_pharmacy_receipt((select id from public.pharmacy_receipts where invoice_number = 'FAC-ERR'), ' ')$$,
                 '22023', 'Indiquez pourquoi vous annulez cette réception.', 'motif d''annulation obligatoire');
select lives_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('METOC-10', 'MET-1')).id, 'DAMAGE', 1, 'Tombé')$$,
                'un comprimé du lot MET-1 sort');
select throws_ok($$select public.cancel_pharmacy_receipt((select id from public.pharmacy_receipts where invoice_number = 'FAC-ERR'), 'Erreur')$$,
                 '22023', 'Le lot MET-1 a bougé depuis cette réception (il en reste 99 sur 100 reçus, unité : comprimé) : la réception ne s''annule plus ; corrigez par une sortie ou à l''inventaire.',
                 'une réception dont un lot a servi ne s''annule plus');
select lives_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('CEFTRI-1G', 'CEF-ERR2', pg_temp.today() + 300, 500)),
                                         'FAC-ERR2')$$,
                'autre réception erronée');
select lives_ok($$select public.cancel_pharmacy_receipt((select id from public.pharmacy_receipts where invoice_number = 'FAC-ERR2'),
                                                        '500 au lieu de 50')$$,
                'la réception est annulée');
select is(pg_temp.avail('CEFTRI-1G'), 620::bigint, 'le stock revient à 120 + 500 (première réception erronée encore là)');
select is(row((pg_temp.batch('CEFTRI-1G', 'CEF-ERR2')).quantity_received,
              (select row(m.movement_type, m.quantity, m.reason)::text from public.pharmacy_stock_movements m
               where m.batch_id = (pg_temp.batch('CEFTRI-1G', 'CEF-ERR2')).id and m.movement_type = 'RECEIPT_CANCEL'))::text,
          row(0, '(RECEIPT_CANCEL,-500,"500 au lieu de 50")')::text, 'contre-mouvement tracé, plus rien de reçu');
select throws_ok($$select public.cancel_pharmacy_receipt((select id from public.pharmacy_receipts where invoice_number = 'FAC-ERR2'), 'x')$$,
                 '22023', 'Cette réception est déjà annulée.', 'une seule annulation');
select lives_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('OMEP-20', 'Z1', pg_temp.today() + 300, 10)), 'FAC-Z1')$$,
                'première livraison du lot Z1');
select lives_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('OMEP-20', 'Z1', pg_temp.today() + 300, 5)), 'FAC-Z2')$$,
                'deuxième livraison du même lot');
select throws_ok($$select public.cancel_pharmacy_receipt((select id from public.pharmacy_receipts where invoice_number = 'FAC-Z1'), 'Erreur')$$,
                 '22023', 'Le lot Z1 a bougé depuis cette réception (il en reste 15 sur 10 reçus, unité : gélule) : la réception ne s''annule plus ; corrigez par une sortie ou à l''inventaire.',
                 'une réception suivie d''une autre dans le même lot ne s''annule plus');
select lives_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('OMEP-20', 'Z9', pg_temp.today() + 300, 10)
                                                           || '{"quarantine": true}'), 'FAC-Z9')$$,
                'livraison avec une péremption fausse');
select lives_ok($$select public.cancel_pharmacy_receipt((select id from public.pharmacy_receipts where invoice_number = 'FAC-Z9'), 'Péremption fausse')$$,
                'elle est annulée');
select lives_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('OMEP-20', 'Z9', pg_temp.today() + 200, 10)), 'FAC-Z9B')$$,
                'la bonne livraison se saisit avec la bonne péremption');
select is(row(b.expiry_date = pg_temp.today() + 200, b.status, b.receipt_id = r.id, b.quantity_received)::text,
          '(t,AVAILABLE,t,10)', 'le lot vidé repart de la nouvelle réception')
from pg_temp.batch('OMEP-20', 'Z9') b, public.pharmacy_receipts r where r.invoice_number = 'FAC-Z9B';
select lives_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('ARTESUN-INJ', 'ASU-L1', null, 10) ||
                                      jsonb_build_object('expiry_date', (pg_temp.batch('ARTESUN-INJ', 'ASU-L1')).expiry_date,
                                                         'unit_cost', 9000, 'packs', null, 'pack_cost', null,
                                                         'manufactured_on', null, 'quarantine', null)),
                                         'FAC-COUT')$$,
                'clés vides acceptées ; coût d''achat mal saisi (9000 au lieu de 900)');
select lives_ok($$select public.cancel_pharmacy_receipt((select id from public.pharmacy_receipts where invoice_number = 'FAC-COUT'),
                                                        'Coût faux')$$,
                'réception au mauvais coût annulée');
select is((pg_temp.batch('ARTESUN-INJ', 'ASU-L1')).unit_cost, 900::numeric, 'le coût d''achat revient à celui de la réception valable');
select throws_ok($$select public.correct_pharmacy_batch((pg_temp.batch('CEFTRI-1G', 'CEF-ERR')).id, 'CEF-OK', '06/2028',
                                                        'Erreur de saisie', '2000-01-01')$$,
                 '40001', 'Ce lot a été modifié entre-temps. Rechargez-le.', 'correction sur une version périmée');
select throws_ok($$select public.correct_pharmacy_batch((pg_temp.batch('CEFTRI-1G', 'CEF-ERR')).id, 'CEF-ERR2', '06/2028',
                                                        'Erreur', (pg_temp.batch('CEFTRI-1G', 'CEF-ERR')).updated_at)$$,
                 '22023', 'Le lot CEF-ERR2 existe déjà pour ce produit.', 'pas deux lots du même numéro');
select throws_ok($$select public.correct_pharmacy_batch((pg_temp.batch('CEFTRI-1G', 'CEF-ERR')).id, 'CEF-OK', '06/2028',
                                                        '', (pg_temp.batch('CEFTRI-1G', 'CEF-ERR')).updated_at)$$,
                 '22023', 'Indiquez le motif de la correction.', 'motif de correction obligatoire');
select throws_ok($$select public.correct_pharmacy_batch((pg_temp.batch('CEFTRI-1G', 'CEF-ERR')).id, 'CEF-OK', '06/2028',
                                                        'x', (pg_temp.batch('CEFTRI-1G', 'CEF-ERR')).updated_at, '07/2028')$$,
                 '22023', 'La date de fabrication doit précéder la réception du lot et sa péremption.',
                 'fabrication avant péremption');
select throws_ok($$select public.correct_pharmacy_batch((pg_temp.batch('GENTA-80', 'GENTA-L1')).id, 'GENTA-L1',
                     to_char(pg_temp.today() + 300, 'DD/MM/YYYY'), 'x', (pg_temp.batch('GENTA-80', 'GENTA-L1')).updated_at)$$,
                 '22023', 'Le lot GENTA-L1 est périmé : sa péremption ne se corrige plus (sortez-le par « péremption »).',
                 'un lot périmé ne revit pas par correction');
select throws_ok($$select public.correct_pharmacy_batch((pg_temp.batch('IBU-400', 'IBU-L1')).id, 'IBU-L1',
                     to_char(pg_temp.today() - 1, 'DD/MM/YYYY'), 'x', (pg_temp.batch('IBU-400', 'IBU-L1')).updated_at)$$,
                 '22023', 'Une correction ne rend pas un lot périmé : mettez-le en quarantaine ou sortez-le par perte ou casse, avec un motif.',
                 'un lot valable ne devient pas périmé par correction');
select lives_ok($$select public.correct_pharmacy_batch((pg_temp.batch('PARA-500', 'PARA-L1')).id, 'PARA-L1',
                    to_char(pg_temp.today() + 541, 'DD/MM/YYYY'), 'Jour mal lu', (pg_temp.batch('PARA-500', 'PARA-L1')).updated_at)$$,
                'correction de la seule péremption');
select is((pg_temp.batch('PARA-500', 'PARA-L1')).manufactured_on, pg_temp.today() - 100,
          'la date de fabrication non transmise est conservée');
select lives_ok($$select public.correct_pharmacy_batch((pg_temp.batch('CEFTRI-1G', 'CEF-ERR')).id, 'cef-ok', '06/2028',
                                                       'Numéro mal recopié', (pg_temp.batch('CEFTRI-1G', 'CEF-ERR')).updated_at,
                                                       '2025-01')$$,
                'le lot est corrigé');
select is(row((pg_temp.batch('CEFTRI-1G', 'CEF-OK')).expiry_date, (pg_temp.batch('CEFTRI-1G', 'CEF-OK')).manufactured_on,
              (pg_temp.batch('CEFTRI-1G', 'CEF-OK')).quantity_available,
              (pg_temp.batch('CEFTRI-1G', 'CEF-OK')).correction_reason)::text,
          '(2028-06-30,2025-01-01,500,"Numéro mal recopié")', 'numéro et dates corrigés, quantité inchangée');

-- Blocage des lots -----------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select throws_ok($$select public.set_pharmacy_batch_status((pg_temp.batch('SRO', 'SRO-L1')).id, 'RECALLED', 'Rappel',
                                                           (pg_temp.batch('SRO', 'SRO-L1')).updated_at)$$,
                 '42501', 'Vous n''avez pas le droit de bloquer un lot dans cet établissement.',
                 'le directeur financier ne bloque pas un lot');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select public.set_pharmacy_batch_status((pg_temp.batch('SRO', 'SRO-L1')).id, 'RECALLED', ' ',
                                                           (pg_temp.batch('SRO', 'SRO-L1')).updated_at)$$,
                 '22023', 'Indiquez le motif (constat, contrôle, avis de rappel…).', 'motif obligatoire');
select throws_ok($$select public.set_pharmacy_batch_status((pg_temp.batch('SRO', 'SRO-L1')).id, 'AVAILABLE', 'x',
                                                           (pg_temp.batch('SRO', 'SRO-L1')).updated_at)$$,
                 '22023', 'Le lot SRO-L1 a déjà ce statut.', 'statut inchangé refusé');
select lives_ok($$select public.set_pharmacy_batch_status((pg_temp.batch('CEFTRI-1G', 'CEF-L2')).id, 'AVAILABLE',
                                                          'Contrôle conforme', (pg_temp.batch('CEFTRI-1G', 'CEF-L2')).updated_at)$$,
                'la quarantaine est levée après contrôle');
select is(pg_temp.stock('CEFTRI-1G')::text, '(680,0,0,f,f)', 'le lot rejoint le stock utilisable');
select lives_ok($$select public.set_pharmacy_batch_status((pg_temp.batch('SRO', 'SRO-L1')).id, 'RECALLED',
                                                          'Avis de rappel du fabricant', (pg_temp.batch('SRO', 'SRO-L1')).updated_at)$$,
                'un lot est rappelé');
select is((select row(quantity_available, quantity_blocked, has_recalled)::text
           from public.pharmacy_stock('00000000-0000-4000-8000-000000000101') where code = 'SRO'),
          '(200,60,t)', 'le lot rappelé est bloqué et signalé');
select throws_ok($$select public.set_pharmacy_batch_status((pg_temp.batch('SRO', 'SRO-L1')).id, 'AVAILABLE', 'Erreur',
                                                           (pg_temp.batch('SRO', 'SRO-L1')).updated_at)$$,
                 '22023', 'Le lot SRO-L1 est rappelé, il ne revient pas en stock : sortez son reste par « rappel ou retrait ».',
                 'un lot rappelé ne revient pas');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'SRO-L1', pg_temp.today() + 700, 5)), 'FAC-R')$$,
                 '22023', 'Ligne 1 (Sels de réhydratation orale) : le lot SRO-L1 est rappelé, il ne se reçoit plus.',
                 'un lot rappelé ne se reçoit plus');
select is(pg_temp.ev_count('pharmacy.batch_status_changed'), 2, 'changements de statut tracés');

-- Sorties ---------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L1')).id, 'EXPIRY')$$,
                 '42501', 'Vous n''avez pas le droit de sortir du stock dans cet établissement.',
                 'le directeur financier ne sort pas de stock');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L1')).id, 'EXPIRY')$$,
                 'P0002', 'Ce lot est introuvable.', 'sans accès à la pharmacie, le lot n''existe pas');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L2')).id, 'EXPIRY')$$,
                 '22023', format('Ce lot n''est pas encore périmé (utilisable jusqu''au %s) : choisissez perte ou casse.',
                                 to_char(pg_temp.today() + 380, 'DD/MM/YYYY')),
                 'péremption seulement pour un lot périmé');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L2')).id, 'RECALL')$$,
                 '22023', 'Une sortie pour rappel concerne un lot marqué « rappelé » ou un produit retiré : bloquez d''abord le lot.',
                 'rappel seulement pour un lot rappelé');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L2')).id, 'LOSS', 2)$$,
                 '22023', 'Indiquez le motif de la sortie (nature de l''incident).', 'motif obligatoire pour une perte');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L2')).id, 'LOSS', 2, 'x',
                                                             pg_temp.today() + 1)$$,
                 '22023', 'Date du constat : aujourd''hui ou dans les 90 derniers jours.', 'constat pas dans le futur');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L2')).id, 'DAMAGE', 201,
                                                             'Carton tombé')$$,
                 '22023', 'Il ne reste que 200 dans le lot GENTA-L2 (unité : ampoule).', 'pas plus que le disponible');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L2')).id, 'ISSUE_SERVICE', 2,
                                                             'x')$$,
                 '22023', 'Type de sortie : perte, casse, péremption ou rappel.', 'type de sortie limité');
select lives_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L1')).id, 'EXPIRY')$$,
                'le lot périmé sort entièrement');
select lives_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L2')).id, 'DAMAGE', 3,
                                                            'Ampoules cassées', pg_temp.today() - 2, 'PV-2026-01',
                                                            'b0000000-0000-4000-8000-000000000001')$$,
                'trois ampoules cassées, constatées avant-hier, avec procès-verbal');
select lives_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L2')).id, 'DAMAGE', 3,
                                                            'Ampoules cassées', pg_temp.today() - 2, 'PV-2026-01',
                                                            'b0000000-0000-4000-8000-000000000001')$$,
                'même sortie renvoyée (double clic)');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L2')).id, 'DAMAGE', 4,
                                                             'Ampoules cassées', pg_temp.today() - 2, 'PV-2026-01',
                                                             'b0000000-0000-4000-8000-000000000001')$$,
                 '22023', 'Cette opération a déjà été enregistrée avec d''autres données.',
                 'même identifiant avec une autre quantité refusé');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('GENTA-80', 'GENTA-L1')).id, 'EXPIRY')$$,
                 '22023', 'Le lot GENTA-L1 est déjà vide.', 'lot déjà vide');
select is(pg_temp.stock('GENTA-80')::text, '(197,0,0,f,f)', 'gentamicine : plus de stock périmé, 197 utilisables');
select is((select array_agg(row(movement_type, quantity, reason, occurred_on = pg_temp.today() - 2, document_reference)::text
                            order by quantity)
           from public.pharmacy_stock_movements where batch_id in ((pg_temp.batch('GENTA-80', 'GENTA-L1')).id,
                                                                   (pg_temp.batch('GENTA-80', 'GENTA-L2')).id)
             and movement_type <> 'RECEIPT'),
          array['(EXPIRY,-20,"Lot périmé",f,)', '(DAMAGE,-3,"Ampoules cassées",t,PV-2026-01)'],
          'sorties enregistrées avec la date du constat et le justificatif');
select lives_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('SRO', 'SRO-L1')).id, 'RECALL',
                                                            p_reason => 'Rappel du fabricant', p_document_reference => 'AVIS-123')$$,
                'le reste du lot rappelé sort');
select is((pg_temp.batch('SRO', 'SRO-L1')).quantity_available, 0, 'tout le lot rappelé est sorti');
select lives_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('OMEP-20', 'OMEP-Q')).id, 'DAMAGE', 10,
                                                            'Boîtes écrasées à la livraison')$$,
                'une casse se constate aussi sur un lot en quarantaine');

-- Second site : le pharmacien de Porto-Novo ne voit ni ne touche le stock de Cotonou
select pg_temp.login('00000000-0000-4000-8000-000000009001');
select throws_ok($$select * from public.pharmacy_stock('00000000-0000-4000-8000-000000000101')$$,
                 '42501', 'Vous n''avez pas accès au stock de la pharmacie de cet établissement.',
                 'pas d''accès au stock d''un autre site');
select is((select count(*)::int from public.pharmacy_batches), 0, 'aucun lot d''un autre site');
select is((select count(*)::int from public.pharmacy_responsibles), 0, 'ni son pharmacien responsable');
select throws_ok($$select public.record_pharmacy_stock_exit((pg_temp.batch('SRO', 'SR2701')).id, 'LOSS', 1, 'x')$$,
                 'P0002', 'Ce lot est introuvable.', 'un lot d''un autre site n''existe pas pour lui');
select throws_ok($$select pg_temp.receive(jsonb_build_array(pg_temp.line('SRO', 'X1', pg_temp.today() + 100, 10)))$$,
                 '42501', 'Vous n''avez pas le droit d''enregistrer une réception dans cet établissement.',
                 'pas de réception pour un autre site');
select pg_temp.login('00000000-0000-4000-8000-000000001015');

-- Écriture directe interdite aux utilisateurs
select throws_ok($$insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id,
                     movement_type, quantity, performed_by)
                   select organization_id, facility_id, id, product_id, 'SERVICE_RETURN', 10, auth.uid()
                   from public.pharmacy_batches limit 1$$,
                 '42501', null, 'pas d''écriture directe dans les mouvements');
select throws_ok($$update public.pharmacy_products set minimum_stock = 0$$, '42501', null,
                 'pas de modification directe des produits');
select throws_ok($$update public.pharmacy_suppliers set status = 'APPROVED'$$, '42501', null,
                 'pas d''agrément direct d''un fournisseur');

-- Verrous en base (même pour un accès technique) --------------------------------------------
reset role;
select throws_ok($$update public.pharmacy_batches set quantity_available = 9999
                   where id = (pg_temp.batch('SRO', 'SR2701')).id$$,
                 '22023', 'La quantité d''un lot ne change que par un mouvement de stock.',
                 'le solde d''un lot ne se modifie pas à la main');
select throws_ok($$update public.pharmacy_batches set quantity_received = 1
                   where id = (pg_temp.batch('SRO', 'SR2701')).id$$,
                 '22023', 'La quantité d''un lot ne change que par un mouvement de stock.',
                 'ni la quantité reçue');
select throws_ok($$update public.pharmacy_batches set expiry_date = expiry_date + 1
                   where id = (pg_temp.batch('SRO', 'SR2701')).id$$,
                 '22023', 'Le numéro et les dates d''un lot se corrigent par « Corriger le lot », avec un motif.',
                 'péremption figée hors correction');
select throws_ok($$update public.pharmacy_batches set status = 'AVAILABLE', status_reason = null
                   where id = (pg_temp.batch('SRO', 'SRO-L1')).id$$,
                 '22023', 'Le statut d''un lot change par « Bloquer / débloquer le lot », avec un motif.',
                 'statut figé hors procédure');
select throws_ok($$update public.pharmacy_batches set supplier_id = (pg_temp.sup('Fournisseur Test')).id
                   where id = (pg_temp.batch('SRO', 'SR2701')).id$$,
                 '22023', 'Le produit, la réception et le fournisseur d''origine d''un lot ne changent pas.',
                 'fournisseur d''origine figé');
select throws_ok($$insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number,
                     expiry_date, receipt_id, supplier_id, quantity_available)
                   select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
                          (pg_temp.prod('SRO')).id, 'NEUF', pg_temp.today() + 10, r.id, r.supplier_id, 5
                   from public.pharmacy_receipts r where r.invoice_number = 'FAC-T'$$,
                 '22023', 'Un lot n''entre en stock que par une réception.', 'un lot naît vide');
select throws_ok($$insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number,
                     expiry_date, receipt_id, supplier_id, status, status_reason)
                   select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
                          (pg_temp.prod('SRO')).id, 'NEUF', pg_temp.today() + 10, r.id, r.supplier_id, 'RECALLED', 'x'
                   from public.pharmacy_receipts r where r.invoice_number = 'FAC-T'$$,
                 '22023', 'Un nouveau lot est disponible ou en quarantaine.', 'un lot ne naît pas rappelé');
select throws_ok($$update public.pharmacy_batches set unit_cost = 1 where id = (pg_temp.batch('SRO', 'SR2701')).id$$,
                 '22023', 'Le coût d''achat d''un lot vient de ses réceptions.', 'coût d''achat figé');
select throws_ok($$insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id,
                     movement_type, quantity, performed_by)
                   select organization_id, facility_id, id, product_id, 'ISSUE_SERVICE', -1,
                          '00000000-0000-4000-8000-000000001015'
                   from public.pharmacy_batches where id = (pg_temp.batch('OMEP-20', 'OMEP-Q')).id$$,
                 '23514', null,
                 'une sortie pour les soins vient toujours d''une remise (le lot bloqué est testé en 190)');
select throws_ok($$update public.pharmacy_receipts set invoice_number = 'Autre'$$,
                 '22023', 'Une réception enregistrée ne se modifie pas : annulez-la puis saisissez-la de nouveau.',
                 'une réception ne se modifie pas');
select throws_ok($$update public.pharmacy_responsibles set license_number = 'X'$$,
                 '22023', 'Une désignation de pharmacien responsable ne se modifie pas : clôturez-la et désignez de nouveau.',
                 'une désignation ne se modifie pas');
select throws_ok($$update public.pharmacy_stock_movements set quantity = -1 where movement_type = 'DAMAGE'$$,
                 '22023', 'Un mouvement de stock ne se modifie pas : corrigez-le par une opération inverse.',
                 'un mouvement ne se modifie pas');
select throws_ok($$delete from public.pharmacy_products where code = 'TEST-1'$$,
                 '22023', 'Les données de la pharmacie ne s''effacent pas (suspendez ou retirez, ou faites un mouvement).',
                 'un produit ne s''efface pas');
select throws_ok($$delete from public.pharmacy_suppliers where name = 'Fournisseur Test'$$,
                 '22023', 'Les données de la pharmacie ne s''effacent pas (suspendez ou retirez, ou faites un mouvement).',
                 'un fournisseur ne s''efface pas');
select throws_ok($$truncate public.pharmacy_stock_movements cascade$$,
                 '22023', 'Les données de la pharmacie ne s''effacent pas en masse.', 'pas d''effacement en masse');
insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type, quantity,
                                             reason, performed_by)
select b.organization_id, b.facility_id, b.id, b.product_id, 'LOSS', -1, 'Essai', '00000000-0000-4000-8000-000000001015'
from public.pharmacy_batches b cross join generate_series(1, 2)
where b.id = (pg_temp.batch('PARA-500', 'PARA-L1')).id;
select is((pg_temp.batch('PARA-500', 'PARA-L1')).quantity_available, 3098,
          'deux mouvements du même lot dans une seule instruction : solde juste');
select is((select sum(m.quantity)::int from public.pharmacy_stock_movements m
           where m.batch_id = (pg_temp.batch('PARA-500', 'PARA-L1')).id),
          (pg_temp.batch('PARA-500', 'PARA-L1')).quantity_available, 'le solde du lot égale la somme de ses mouvements');
select ok((select count(*) from public.audit_logs where module = 'pharmacy') > 0, 'la pharmacie est tracée dans l''audit');

select * from finish();
rollback;
