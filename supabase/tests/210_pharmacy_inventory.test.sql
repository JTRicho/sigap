-- Pharmacie (inventaire) : droits, ouverture (tout le magasin ou produits choisis, un seul en
-- cours), comptage lot par lot avec quantité théorique relevée au comptage, écarts justifiés et
-- valorisés, soumission, validation indépendante (jamais par qui a ouvert, soumis ou compté),
-- renvoi au recomptage, ajustements passés en stock, abandon, lecture, verrous en base.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(60);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user, 'role', 'authenticated')::text,
                    true)
$$;
create function pg_temp.prod(p_code text) returns uuid language sql security definer as $$
  select id from public.pharmacy_products where code = p_code
$$;
create function pg_temp.lot_qty(p_lot text) returns integer language sql security definer as $$
  select quantity_available from public.pharmacy_batches where batch_number = p_lot
$$;
create function pg_temp.line(p_inv uuid, p_lot text) returns uuid language sql security definer as $$
  select l.id from public.pharmacy_inventory_lines l join public.pharmacy_batches b on b.id = l.batch_id
  where l.inventory_id = p_inv and b.batch_number = p_lot
$$;
create function pg_temp.inv_ts(p_inv uuid) returns timestamptz language sql security definer as $$
  select updated_at from public.pharmacy_inventories where id = p_inv
$$;
create function pg_temp.c(p_inv uuid, p_lot text, p_qty int, p_reason text default null, p_cat text default null)
returns jsonb language sql as $$
  select jsonb_build_object('line_id', pg_temp.line(p_inv, p_lot), 'quantity', p_qty, 'reason', p_reason,
                            'category', case when p_reason is null then null else coalesce(p_cat, 'LOSS') end)
$$;
grant execute on function pg_temp.login(text), pg_temp.prod(text), pg_temp.lot_qty(text), pg_temp.line(uuid, text),
  pg_temp.inv_ts(uuid), pg_temp.c(uuid, text, int, text, text) to authenticated;

create temp table t (k text primary key, v uuid);
grant all on t to authenticated;

-- Droits ---------------------------------------------------------------------------------
select is((select array_agg(r.code::text || ':' || p.code order by p.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code in ('pharmacy.inventory', 'pharmacy.inventory_approve')),
          array['PHARMACIEN:pharmacy.inventory', 'DIRECTEUR_FINANCIER:pharmacy.inventory_approve'],
          'le pharmacien compte, le directeur financier valide');
select is((select count(*)::int from public.numbering_sequences where document_type = 'PHARMACY_INVENTORY'), 1,
          'numéro d''inventaire INV prévu');

-- Un utilisateur à double casquette (pharmacien et directeur financier) : jamais juge et partie.
insert into auth.users (id, aud, role, email) values
  ('00000000-0000-4000-8000-000000009101', 'authenticated', 'authenticated', 'double@test.example');
insert into public.profiles (id, organization_id, default_facility_id, username, display_name)
values ('00000000-0000-4000-8000-000000009101', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000101', 'double', 'Double casquette');
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000009101', id, '00000000-0000-4000-8000-000000000101'
from public.roles where code in ('PHARMACIEN', 'DIRECTEUR_FINANCIER');

set local role authenticated;

-- Ouverture ---------------------------------------------------------------------------------
select pg_temp.login('1005');
select throws_ok($$select public.start_pharmacy_inventory('00000000-0000-4000-8000-000000000101')$$, '42501', null,
                 'le médecin ne fait pas l''inventaire');
select pg_temp.login('1009');
select throws_ok($$select public.start_pharmacy_inventory('00000000-0000-4000-8000-000000000101')$$, '42501', null,
                 'le directeur financier ne compte pas');
select pg_temp.login('1015');
select throws_ok($$select public.start_pharmacy_inventory('00000000-0000-4000-8000-000000000101',
                     p_counted_on => app.org_today('00000000-0000-4000-8000-000000000001') + 1)$$,
                 '22023', null, 'pas d''inventaire daté dans le futur');
insert into t (k, v) select 'I', (public.start_pharmacy_inventory('00000000-0000-4000-8000-000000000101',
  array[pg_temp.prod('PARA-500'), pg_temp.prod('GENTA-80')], p_request_id => '00000000-0000-4000-8000-00000000e001')).id;
select is((select scope || ':' || status from public.pharmacy_inventories where id = (select v from t where k = 'I')),
          'PARTIAL:OPEN', 'inventaire partiel ouvert');
select matches((select inventory_number from public.pharmacy_inventories where id = (select v from t where k = 'I')),
               '^INV', 'numéro INV');
select is((select count(*)::int from public.pharmacy_inventory_lines where inventory_id = (select v from t where k = 'I')),
          4, 'une ligne par lot en stock, lot périmé compris');
select is((public.start_pharmacy_inventory('00000000-0000-4000-8000-000000000101',
           array[pg_temp.prod('PARA-500')], p_request_id => '00000000-0000-4000-8000-00000000e001')).id,
          (select v from t where k = 'I'), 'rejeu : le même inventaire');
select throws_ok($$select public.start_pharmacy_inventory('00000000-0000-4000-8000-000000000101')$$, '22023',
                 'Un inventaire est déjà en cours dans cet établissement : terminez-le ou abandonnez-le.',
                 'un seul inventaire en cours');
select throws_ok(format($$select public.add_pharmacy_inventory_batch(%L,
                          (select id from public.pharmacy_batches where batch_number = 'PARA-L1'))$$,
                        (select v from t where k = 'I')),
                 '22023', 'Ce lot figure déjà dans l''inventaire.', 'un lot une seule fois');
select lives_ok(format($$select public.add_pharmacy_inventory_batch(%L,
                         (select id from public.pharmacy_batches where batch_number = 'SRO-L1'))$$,
                       (select v from t where k = 'I')),
                'un lot trouvé hors des produits choisis s''ajoute');

-- Comptage -----------------------------------------------------------------------------------
select throws_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(
                          pg_temp.c(%L, 'PARA-L1', 2990)))$$, (select v from t where k = 'I'), (select v from t where k = 'I')),
                 '22023', null, 'un écart exige un motif');
select lives_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(
                         pg_temp.c(%L, 'PARA-L2', 400), pg_temp.c(%L, 'PARA-L1', 2990, 'Plaquettes abîmées non déclarées'),
                         pg_temp.c(%L, 'GENTA-L1', 20), pg_temp.c(%L, 'GENTA-L2', 205, 'Carton oublié à la réception')))$$,
                       (select v from t where k = 'I'), (select v from t where k = 'I'), (select v from t where k = 'I'),
                       (select v from t where k = 'I'), (select v from t where k = 'I')),
                'le pharmacien compte quatre lots');
select is((select variance_category from public.pharmacy_inventory_lines
           where id = pg_temp.line((select v from t where k = 'I'), 'PARA-L1')), 'LOSS', 'nature de l''écart gardée');
select throws_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(
                          jsonb_build_object('line_id', pg_temp.line(%L, 'SRO-L1'), 'quantity', 60,
                                             'counted_at', now() + interval '1 hour')))$$,
                        (select v from t where k = 'I'), (select v from t where k = 'I')),
                 '22023', null, 'heure de comptage jamais dans le futur');
select throws_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(
                          jsonb_build_object('line_id', pg_temp.line(%L, 'SRO-L1'), 'quantity', 50, 'reason', 'x')))$$,
                        (select v from t where k = 'I'), (select v from t where k = 'I')),
                 '22023', null, 'un écart exige aussi sa nature');
select is((select array_agg(b.batch_number || ':' || l.theoretical_quantity || '/' || l.counted_quantity || '/' || l.difference
                            order by b.batch_number)
           from public.pharmacy_inventory_lines l join public.pharmacy_batches b on b.id = l.batch_id
           where l.inventory_id = (select v from t where k = 'I') and l.counted_quantity is not null),
          array['GENTA-L1:20/20/0', 'GENTA-L2:200/205/5', 'PARA-L1:3000/2990/-10', 'PARA-L2:400/400/0'],
          'théorique / physique / écart');
select is((select l.difference_value = -10 * b.unit_cost from public.pharmacy_inventory_lines l
           join public.pharmacy_batches b on b.id = l.batch_id
           where l.id = pg_temp.line((select v from t where k = 'I'), 'PARA-L1')), true, 'écart valorisé au coût du lot');
select throws_ok(format($$select public.submit_pharmacy_inventory(%L, %L)$$, (select v from t where k = 'I'),
                        pg_temp.inv_ts((select v from t where k = 'I'))),
                 '22023', 'Il reste 1 lot(s) à compter.', 'tout doit être compté avant de soumettre');
select lives_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(pg_temp.c(%L, 'SRO-L1', 60)))$$,
                       (select v from t where k = 'I'), (select v from t where k = 'I')),
                'dernier lot compté');
select lives_ok(format($$select public.submit_pharmacy_inventory(%L, %L)$$, (select v from t where k = 'I'),
                       pg_temp.inv_ts((select v from t where k = 'I'))),
                'inventaire soumis');
select throws_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(pg_temp.c(%L, 'SRO-L1', 59, 'x')))$$,
                        (select v from t where k = 'I'), (select v from t where k = 'I')),
                 '22023', null, 'plus de comptage une fois soumis');
select throws_ok(format($$select public.review_pharmacy_inventory(%L, 'APPROVE', %L)$$, (select v from t where k = 'I'),
                        pg_temp.inv_ts((select v from t where k = 'I'))),
                 '42501', null, 'le pharmacien ne valide pas son inventaire');
select is(pg_temp.lot_qty('PARA-L1'), 3000, 'rien n''est passé en stock avant validation');

-- Validation indépendante --------------------------------------------------------------------
select pg_temp.login('1009');
select throws_ok(format($$select public.review_pharmacy_inventory(%L, 'RETURN', %L)$$, (select v from t where k = 'I'),
                        pg_temp.inv_ts((select v from t where k = 'I'))),
                 '22023', null, 'renvoi avec un motif');
select lives_ok(format($$select public.review_pharmacy_inventory(%L, 'RETURN', %L, 'Recompter la gentamicine')$$,
                       (select v from t where k = 'I'), pg_temp.inv_ts((select v from t where k = 'I'))),
                'le directeur financier renvoie au recomptage');
select is((select status || ':' || return_note from public.pharmacy_inventories where id = (select v from t where k = 'I')),
          'OPEN:Recompter la gentamicine', 'inventaire rouvert, motif gardé');
select pg_temp.login('1015');
select lives_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(
                         pg_temp.c(%L, 'GENTA-L2', 204, 'Carton oublié à la réception')))$$,
                       (select v from t where k = 'I'), (select v from t where k = 'I')),
                'recomptage');
select lives_ok(format($$select public.submit_pharmacy_inventory(%L, %L)$$, (select v from t where k = 'I'),
                       pg_temp.inv_ts((select v from t where k = 'I'))),
                'soumis de nouveau');
select pg_temp.login('1009');
select lives_ok(format($$select public.review_pharmacy_inventory(%L, 'APPROVE', %L, 'Conforme')$$,
                       (select v from t where k = 'I'), pg_temp.inv_ts((select v from t where k = 'I'))),
                'le directeur financier valide');
select is(pg_temp.lot_qty('PARA-L1'), 2990, 'écart négatif passé en stock');
select is(pg_temp.lot_qty('GENTA-L2'), 204, 'écart positif passé en stock');
select is(pg_temp.lot_qty('PARA-L2'), 400, 'sans écart, rien ne bouge');
select is((select count(*)::int from public.pharmacy_stock_movements m
           join public.pharmacy_inventory_lines l on l.id = m.inventory_line_id
           where l.inventory_id = (select v from t where k = 'I') and m.movement_type = 'ADJUSTMENT'
             and m.document_reference = (select inventory_number from public.pharmacy_inventories
                                         where id = (select v from t where k = 'I'))), 2,
          'deux ajustements, au numéro de l''inventaire');
select is((select status || ':' || (approved_by = '00000000-0000-4000-8000-000000001009') from public.pharmacy_inventories
           where id = (select v from t where k = 'I')), 'APPROVED:true', 'validé par le directeur financier');
select pg_temp.login('1015');
select throws_ok(format($$select public.cancel_pharmacy_inventory(%L, 'x', %L)$$, (select v from t where k = 'I'),
                        pg_temp.inv_ts((select v from t where k = 'I'))),
                 '22023', null, 'un inventaire validé ne s''abandonne pas');

-- Double casquette : ouvre et compte, ne valide pas.
select pg_temp.login('9101');
insert into t (k, v) select 'J', (public.start_pharmacy_inventory('00000000-0000-4000-8000-000000000101',
  array[pg_temp.prod('SRO')])).id;
select lives_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(pg_temp.c(%L, 'SRO-L1', 58, 'Sachets percés')))$$,
                       (select v from t where k = 'J'), (select v from t where k = 'J')),
                'il compte');
select lives_ok(format($$select public.submit_pharmacy_inventory(%L, %L)$$, (select v from t where k = 'J'),
                       pg_temp.inv_ts((select v from t where k = 'J'))),
                'il soumet');
select throws_ok(format($$select public.review_pharmacy_inventory(%L, 'APPROVE', %L)$$, (select v from t where k = 'J'),
                        pg_temp.inv_ts((select v from t where k = 'J'))),
                 '42501', 'Vous avez participé à cet inventaire : la validation revient à une autre personne.',
                 'jamais juge et partie');
select pg_temp.login('1015');
select throws_ok(format($$select public.cancel_pharmacy_inventory(%L, 'x', %L)$$, (select v from t where k = 'J'),
                        pg_temp.inv_ts((select v from t where k = 'J'))),
                 '22023', null, 'un inventaire soumis ne s''abandonne pas (il attend le valideur)');
select pg_temp.login('1009');
select lives_ok(format($$select public.review_pharmacy_inventory(%L, 'RETURN', %L, 'À refaire')$$,
                       (select v from t where k = 'J'), pg_temp.inv_ts((select v from t where k = 'J'))),
                'le valideur le renvoie au comptage');
select pg_temp.login('1015');
select throws_ok(format($$select public.cancel_pharmacy_inventory(%L, '', %L)$$, (select v from t where k = 'J'),
                        pg_temp.inv_ts((select v from t where k = 'J'))),
                 '22023', null, 'abandon avec un motif');
select lives_ok(format($$select public.cancel_pharmacy_inventory(%L, 'Recomptage complet prévu', %L)$$,
                       (select v from t where k = 'J'), pg_temp.inv_ts((select v from t where k = 'J'))),
                'le pharmacien abandonne l''inventaire');
select is(pg_temp.lot_qty('SRO-L1'), 60, 'un inventaire abandonné ne touche pas le stock');

-- Un recomptage n'efface pas le premier compteur : il reste exclu de la validation.
insert into t (k, v) select 'K', (public.start_pharmacy_inventory('00000000-0000-4000-8000-000000000101',
  array[pg_temp.prod('SRO')])).id;
select pg_temp.login('9101');
select lives_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(pg_temp.c(%L, 'SRO-L1', 50, 'Manquant')))$$,
                       (select v from t where k = 'K'), (select v from t where k = 'K')),
                'la double casquette compte');
select pg_temp.login('1015');
select lives_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(pg_temp.c(%L, 'SRO-L1', 50, 'Manquant')))$$,
                       (select v from t where k = 'K'), (select v from t where k = 'K')),
                'le pharmacien recompte');
reset role;
select throws_ok($$insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id,
                     movement_type, quantity, reason, performed_by)
                   select organization_id, facility_id, id, product_id, 'LOSS', -10, 'Manquant',
                          '00000000-0000-4000-8000-000000001015'
                   from public.pharmacy_batches where batch_number = 'SRO-L1'$$,
                 '22023', 'Ce lot est en cours d''inventaire : constatez l''écart dans l''inventaire (validation indépendante).',
                 'pas de perte passée à côté de l''inventaire en cours');
set local role authenticated;
select pg_temp.login('1015');
select lives_ok(format($$select public.submit_pharmacy_inventory(%L, %L)$$, (select v from t where k = 'K'),
                       pg_temp.inv_ts((select v from t where k = 'K'))),
                'le pharmacien soumet');
select pg_temp.login('9101');
select throws_ok(format($$select public.review_pharmacy_inventory(%L, 'APPROVE', %L)$$, (select v from t where k = 'K'),
                        pg_temp.inv_ts((select v from t where k = 'K'))),
                 '42501', null, 'qui a compté à un tour précédent ne valide pas');
select pg_temp.login('1009');
select lives_ok(format($$select public.review_pharmacy_inventory(%L, 'APPROVE', %L)$$, (select v from t where k = 'K'),
                       pg_temp.inv_ts((select v from t where k = 'K'))),
                'le directeur financier valide');
select is(pg_temp.lot_qty('SRO-L1'), 50, 'manquant de 10 passé en stock');

-- Lecture ------------------------------------------------------------------------------------
select pg_temp.login('1002');
select is((select count(*)::int from public.pharmacy_inventories), 0, 'l''accueil ne voit pas les inventaires');
select pg_temp.login('1005');
select is((select count(*)::int from public.pharmacy_inventory_lines), 0, 'le médecin non plus');
select pg_temp.login('1011');
select is((select count(*)::int from public.pharmacy_inventories), 3, 'le comptable suit les inventaires');

-- Verrous en base ----------------------------------------------------------------------------
reset role;
select throws_ok($$delete from public.pharmacy_inventories where id = (select v from t where k = 'I')$$, '22023', null,
                 'un inventaire ne s''efface pas');
select throws_ok($$update public.pharmacy_inventory_lines set counted_quantity = 1
                   where id = pg_temp.line((select v from t where k = 'I'), 'PARA-L1')$$,
                 '22023', null, 'un comptage validé ne se modifie pas');
select throws_ok($$update public.pharmacy_inventories set note = 'x' where id = (select v from t where k = 'I')$$,
                 '22023', null, 'un inventaire validé ne se modifie pas');
select throws_ok($$insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id,
                     movement_type, quantity, reason, performed_by)
                   select organization_id, facility_id, id, product_id, 'ADJUSTMENT', 5, 'x',
                          '00000000-0000-4000-8000-000000001015'
                   from public.pharmacy_batches where batch_number = 'SRO-L1'$$,
                 '22023', 'Un ajustement de stock ne vient que de la validation d''un inventaire.',
                 'un ajustement vient toujours d''un inventaire validé');
set local role authenticated;
select pg_temp.login('1015');
select throws_ok($$insert into public.pharmacy_inventories (organization_id, facility_id, inventory_number, scope,
                     counted_on, started_by) values ('00000000-0000-4000-8000-000000000001',
                     '00000000-0000-4000-8000-000000000101', 'X', 'FULL', current_date,
                     '00000000-0000-4000-8000-000000001015')$$,
                 '42501', null, 'pas d''écriture directe');

select * from finish();
rollback;
