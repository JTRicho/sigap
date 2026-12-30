-- Paramètres du magasin : emplacements et codes, rangement des lots, destinations, historique.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.uid(p int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p))::uuid $$;
create function pg_temp.it(p text) returns uuid language sql security definer as $$
  select i.id from public.store_items i left join public.pharmacy_products p on p.id = i.product_id
  where i.name like $1 || '%' or p.code = $1 order by i.kind limit 1
$$;
create function pg_temp.loc(p text) returns uuid language sql security definer as $$
  select id from public.store_locations where full_code = p and facility_id = pg_temp.fac()
$$;
create function pg_temp.lot(p text) returns uuid language sql security definer as $$
  select id from public.store_lots where item_id = pg_temp.it(p) and quantity_available > 0 order by created_at, line_no limit 1
$$;
-- « CODE:quantité » de chaque endroit d'un lot ; « ? » = à ranger.
create function pg_temp.places(p_lot uuid) returns text language sql security definer as $$
  select string_agg(coalesce(l.full_code, '?') || ':' || p.quantity, ' ' order by l.full_code nulls last)
  from app.store_lot_places p left join public.store_locations l on l.id = p.location_id where p.lot_id = p_lot
$$;
create function pg_temp.at(p text) returns timestamptz language sql security definer as $$
  select updated_at from public.store_locations where full_code = p
$$;
create function pg_temp.svc(p text) returns public.services language sql security definer as $$
  select s from public.services s where code = p and facility_id = pg_temp.fac()
$$;
create function pg_temp.add(p_parent text, p_level int, p_code text, p_name text) returns text language sql as $$
  select (public.save_store_location(pg_temp.fac(), null, pg_temp.loc(p_parent), p_level, p_code, p_name)).full_code::text
$$;
create function pg_temp.ask(p text, q int, p_dest text default 'SERVICE') returns uuid language sql as $$
  select (public.submit_store_request(pg_temp.fac(), p_dest, 'Besoin', jsonb_build_array(jsonb_build_object('item_id', pg_temp.it(p), 'quantity', q)),
                                      case when p_dest = 'SERVICE' then (pg_temp.svc('CONS')).id end)).id
$$;
create function pg_temp.serve(p_req uuid, q int, p_to int) returns uuid language sql as $$
  select (public.serve_store_request(p_req, (select jsonb_agg(jsonb_build_object('request_item_id', i.id, 'quantity', q))
                                             from public.store_request_items i where i.store_request_id = p_req), pg_temp.uid(p_to))).id
$$;
create function pg_temp.sup(p text) returns uuid language sql security definer as $$
  select id from public.pharmacy_suppliers where name like p || '%' limit 1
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

set local role authenticated;

-- Droits ----------------------------------------------------------------------------------
select pg_temp.login('1015');
select throws_ok($$select pg_temp.add('MAG01', 2, 'X', 'x')$$, '42501', null, 'le pharmacien ne crée pas d''emplacement');
select throws_ok($$select * from public.store_settings_history(pg_temp.fac(), 'LOCATIONS')$$, '42501', null, 'ni ne lit leur historique');
select is((select count(*)::int from public.store_locations), 0, 'ni ne voit les emplacements');
select pg_temp.login('1012');
select throws_ok($$select public.save_store_code_rules(pg_temp.fac(), '[]', 'x')$$, '42501', null, 'le directeur financier ne règle pas les codes');
select throws_ok($$insert into public.store_locations (facility_id) values (pg_temp.fac())$$, '42501', null, 'aucune écriture directe');

-- Emplacements et codes -------------------------------------------------------------------
select pg_temp.login('1022');
select throws_ok($$select pg_temp.add('MAG01', 2, 'X', 'x') from public.facilities where false
                   union all select (public.save_store_location('00000000-0000-4000-8000-000000000999', null, null, 1, null, 'x')).full_code$$,
                 '42501', null, 'un autre établissement est refusé');
select is(public.next_store_location_code(pg_temp.fac(), pg_temp.loc('MAG01-ZFOU'), 3), 'R004', 'le code suivant est proposé');
select is(pg_temp.add('MAG01-ZFOU', 3, null, 'archives'), 'MAG01-ZFOU-R004', 'code vide : celui de la règle');
select is((select name::text from public.store_locations where id = pg_temp.loc('MAG01-ZFOU-R004')), 'Archives', 'majuscule en tête');
select is(pg_temp.add('MAG01-ZFOU-R004', 5, ' c 9', 'Bac bleu'), 'MAG01-ZFOU-R004-C9', 'code choisi, un niveau peut être sauté');
select is(pg_temp.add('MAG01-ZFOU-R004', 5, '', 'Bac vert'), 'MAG01-ZFOU-R004-C10', 'la numérotation suit le plus grand numéro');
select throws_ok($$select pg_temp.add('MAG01-ZFOU', 3, 'r004', 'x')$$, '23505', 'Le code MAG01-ZFOU-R004 est déjà celui de « Archives ».', 'doublon refusé');
select throws_ok($$select pg_temp.add('MAG01-ZFOU-R004', 2, null, 'x')$$, '22023', null, 'une zone n''est pas dans un rayonnage');
select throws_ok($$select pg_temp.add('MAG01-ZFOU-R004', 3, null, 'x')$$, '22023', null, 'ni un rayonnage dans un rayonnage');
select throws_ok($$select pg_temp.add('MAG01', 1, null, 'x')$$, '22023', null, 'un magasin est au sommet');
select throws_ok($$select public.save_store_location(pg_temp.fac(), null, null, 3, null, 'x')$$, '22023', null, 'un rayonnage est dans un magasin');
select throws_ok($$select pg_temp.add('MAG01', 2, 'Z-1', 'x')$$, '22023', null, 'pas de tiret dans un code');
select throws_ok($$select pg_temp.add('MAG01', 2, null, '  ')$$, '22023', null, 'désignation obligatoire');

select throws_ok($$select public.save_store_code_rules(pg_temp.fac(), '[{"level":3,"prefix":"RAY","digits":2,"separator":"/"}]', null)$$, '22023', null, 'motif obligatoire');
select throws_ok($$select public.save_store_code_rules(pg_temp.fac(), '[{"level":3,"prefix":"R1","digits":2}]', 'x')$$, '22023', null, 'préfixe en lettres');
select throws_ok($$select public.save_store_code_rules(pg_temp.fac(), '[{"level":3,"prefix":"R","digits":9}]', 'x')$$, '22023', null, 'nombre de chiffres borné');
select lives_ok($$select public.save_store_code_rules(pg_temp.fac(), '[{"level":3,"prefix":"ray","digits":2,"separator":"/"},{"level":4,"prefix":"E","digits":2,"separator":"-"}]', 'Nouvelle codification')$$,
                'règle changée');
select is((select prefix || digits || separator from public.store_code_rules_in_use(pg_temp.fac()) where level = 3), 'RAY2/', 'règle en vigueur');
select is((select count(*)::int from public.store_code_rules), 1, 'une règle inchangée ne s''écrit pas');
select is(pg_temp.add('MAG01-ZFOU', 3, null, 'Nouveau rayon'), 'MAG01-ZFOU/RAY01', 'elle vaut pour les prochains');
select ok(pg_temp.loc('MAG01-ZFOU-R004') is not null, 'un code déjà donné ne change pas');

select is((public.save_store_location(pg_temp.fac(), pg_temp.loc('MAG01-ZFOU/RAY01'), null, null, 'RAY09', 'Rayon neuf', null, pg_temp.at('MAG01-ZFOU/RAY01'))).full_code::text,
          'MAG01-ZFOU/RAY09', 'un code jamais utilisé se corrige');
select throws_ok($$select public.save_store_location(pg_temp.fac(), pg_temp.loc('MAG01-ZFOU-R004'), null, null, 'R9', 'x', null, pg_temp.at('MAG01-ZFOU-R004'))$$,
                 '22023', null, 'pas celui d''un emplacement qui en contient d''autres');
select throws_ok($$select public.save_store_location(pg_temp.fac(), pg_temp.loc('MAG01-ZFOU-R002'), null, null, 'R9', 'x', null, pg_temp.at('MAG01-ZFOU-R002'))$$,
                 '22023', null, 'ni celui où du stock est passé');
select throws_ok($$select public.save_store_location(pg_temp.fac(), pg_temp.loc('MAG01-ZFOU-R002'), null, null, null, 'x', null, now() - interval '1 day')$$,
                 '40001', null, 'modifié entre-temps');

select throws_ok($$select public.set_store_location_active(pg_temp.loc('MAG01-ZFOU-R002'), false, 'x', pg_temp.at('MAG01-ZFOU-R002'))$$,
                 '22023', 'MAG01-ZFOU-R002 contient encore du stock : déplacez-le d''abord.', 'on ne ferme pas un emplacement plein');
select throws_ok($$select public.set_store_location_active(pg_temp.loc('MAG01-ZFOU-R004'), false, 'x', pg_temp.at('MAG01-ZFOU-R004'))$$,
                 '22023', null, 'ni celui qui en contient d''actifs');
select throws_ok($$select public.set_store_location_active(pg_temp.loc('MAG01-ZFOU-R004-C9'), false, ' ', pg_temp.at('MAG01-ZFOU-R004-C9'))$$, '22023', null, 'motif obligatoire');
select lives_ok($$select public.set_store_location_active(pg_temp.loc('MAG01-ZFOU-R004-C9'), false, 'Bac cassé', pg_temp.at('MAG01-ZFOU-R004-C9'));
                  select public.set_store_location_active(pg_temp.loc('MAG01-ZFOU-R004-C10'), false, 'Bac cassé', pg_temp.at('MAG01-ZFOU-R004-C10'));
                  select public.set_store_location_active(pg_temp.loc('MAG01-ZFOU-R004'), false, 'Rayon démonté', pg_temp.at('MAG01-ZFOU-R004'))$$, 'désactivation');
select throws_ok($$select public.set_store_location_active(pg_temp.loc('MAG01-ZFOU-R004-C9'), true, null, pg_temp.at('MAG01-ZFOU-R004-C9'))$$,
                 '22023', null, 'le parent d''abord');
select throws_ok($$select pg_temp.add('MAG01-ZFOU-R004', 5, null, 'x')$$, '22023', null, 'rien de neuf dans un emplacement désactivé');

-- Rangement -------------------------------------------------------------------------------
select is(pg_temp.places(pg_temp.lot('Papier')), 'MAG01-ZFOU-R001-E01:45', 'papier rangé');
select is(pg_temp.places(pg_temp.lot('Drap')), '?:64', 'draps à ranger');
select is((select location_code || ' ' || quantity_to_put_away from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Drap')), 'MAG01-ZFOU-R003 64',
          'le stock montre où ranger');
select throws_ok($$select public.move_store_lot(pg_temp.lot('Papier'), null, pg_temp.loc('MAG01-ZFOU-R002'), 5)$$, '22023', null, 'on ne prend pas où il n''y a rien');
select throws_ok($$select public.move_store_lot(pg_temp.lot('Papier'), pg_temp.loc('MAG01-ZFOU-R001-E01'), pg_temp.loc('MAG01-ZFOU-R002'), 46)$$, '22023', null, 'ni plus que ce qu''il y a');
select throws_ok($$select public.move_store_lot(pg_temp.lot('Papier'), pg_temp.loc('MAG01-ZFOU-R001-E01'), pg_temp.loc('MAG01-ZFOU-R004'), 5)$$, '22023', null, 'ni vers un emplacement désactivé');
select throws_ok($$select public.move_store_lot(pg_temp.lot('Papier'), pg_temp.loc('MAG01-ZFOU-R001-E01'), null, 5)$$, '22023', null, 'destination obligatoire');
insert into t select 'M1', (public.move_store_lot(pg_temp.lot('Papier'), pg_temp.loc('MAG01-ZFOU-R001-E01'), pg_temp.loc('MAG01-ZFOU-R002'), 15, null, '00000000-0000-4000-8000-0000000000e1')).id;
select is(pg_temp.places(pg_temp.lot('Papier')), 'MAG01-ZFOU-R001-E01:30 MAG01-ZFOU-R002:15', 'lot sur deux emplacements');
select is((select quantity_available || '/' || quantity_received from public.store_lots where id = pg_temp.lot('Papier')), '45/45', 'le total du lot ne change pas');
select is((public.move_store_lot(pg_temp.lot('Papier'), pg_temp.loc('MAG01-ZFOU-R001-E01'), pg_temp.loc('MAG01-ZFOU-R002'), 15, null, '00000000-0000-4000-8000-0000000000e1')).id,
          pg_temp.v('M1'), 'rejeu sans doublon');
select is((select stock_places from public.store_stock(pg_temp.fac()) where item_id = pg_temp.it('Papier')), 'MAG01-ZFOU-R001-E01, MAG01-ZFOU-R002', 'les deux sont montrés');
select is((select item_count::int from public.store_location_counts(pg_temp.fac()) where location_id is null), 1, 'un article à ranger');
select is((select count(*)::int from public.store_location_contents(pg_temp.fac(), pg_temp.loc('MAG01-ZFOU-R001'))), 4, 'contenu, étagères comprises');
select is((select item_name::text from public.store_location_contents(pg_temp.fac(), null)), 'Drap de lit une place', 'contenu à ranger');

select throws_ok($$select public.save_store_item_locations(pg_temp.fac(), pg_temp.it('Papier'), array[pg_temp.loc('MAG01'), pg_temp.loc('MAG01')])$$, '22023', null, 'emplacements différents');
select throws_ok($$select public.save_store_item_locations(pg_temp.fac(), pg_temp.it('Papier'), array[pg_temp.loc('MAG01-ZFOU-R004')])$$, '22023', null, 'emplacement désactivé refusé');
select lives_ok($$select public.save_store_item_locations(pg_temp.fac(), pg_temp.it('Papier'), array[pg_temp.loc('MAG01-ZFOU-R002'), pg_temp.loc('MAG01-ZFOU-R001-E01')])$$, 'principal changé');
select is((select string_agg(l.full_code || case when x.is_primary then '*' else '' end, ' ' order by l.full_code) from public.store_item_locations x
           join public.store_locations l on l.id = x.location_id where x.item_id = pg_temp.it('Papier')), 'MAG01-ZFOU-R001-E01 MAG01-ZFOU-R002*', 'un seul principal');

-- Remise : l'emplacement principal d'abord.
select pg_temp.login('1005');
insert into t select 'Q1', pg_temp.ask('Papier', 20);
select pg_temp.login('1022');
insert into t select 'H1', pg_temp.serve(pg_temp.v('Q1'), 20, 5);
select is(pg_temp.places(pg_temp.lot('Papier')), 'MAG01-ZFOU-R001-E01:25', 'la remise vide d''abord l''emplacement principal');
select is((select string_agg(location_code || ':' || quantity, ' ' order by location_code) from public.store_handover_lines(pg_temp.v('H1'))),
          'MAG01-ZFOU-R001-E01:5 MAG01-ZFOU-R002:15', 'le bon dit où prendre');
select lives_ok($$select public.set_store_location_active(pg_temp.loc('MAG01-ZFOU/RAY09'), false, 'x', pg_temp.at('MAG01-ZFOU/RAY09'))$$, 'emplacement vide désactivé');
select lives_ok($$select public.cancel_store_handover(pg_temp.v('H1'), 'Erreur')$$, 'remise annulée');
select is(pg_temp.places(pg_temp.lot('Papier')), 'MAG01-ZFOU-R001-E01:30 MAG01-ZFOU-R002:15', 'chaque part revient à sa place');

-- Sortie d'un lot réparti.
select throws_ok($$select public.record_store_exit(pg_temp.lot('Papier'), 'LOSS', 1, 'x')$$, '22023', null, 'deux endroits : dire lequel');
insert into t select 'X1', (public.record_store_exit(pg_temp.lot('Papier'), 'DAMAGE', 15, 'Mouillé', p_location_id => pg_temp.loc('MAG01-ZFOU-R002'))).id;
select is(pg_temp.places(pg_temp.lot('Papier')), 'MAG01-ZFOU-R001-E01:30', 'sorti du bon endroit');
select lives_ok($$select public.save_store_item_locations(pg_temp.fac(), pg_temp.it('Papier'), array[pg_temp.loc('MAG01-ZFOU-R001-E01')])$$, 'emplacement prévu retiré');
reset role;
update public.store_locations set is_active = false where full_code = 'MAG01-ZFOU-R002';
set local role authenticated;
select lives_ok($$select public.cancel_store_exit(pg_temp.v('X1'), 'Erreur')$$, 'casse annulée');
select is(pg_temp.places(pg_temp.lot('Papier')), 'MAG01-ZFOU-R001-E01:30 ?:15', 'endroit désactivé entre-temps : à ranger');
select is(public.put_away_store_stock(pg_temp.fac()), 2, 'tout ranger : papier et draps');
select is(pg_temp.places(pg_temp.lot('Papier')) || ' ' || pg_temp.places(pg_temp.lot('Drap')), 'MAG01-ZFOU-R001-E01:45 MAG01-ZFOU-R003:64', 'chacun à son emplacement principal');
select is(public.put_away_store_stock(pg_temp.fac()), 0, 'plus rien à ranger');

-- Entrée rangée, puis annulée après un déplacement.
select throws_ok($$select public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(jsonb_build_object('item_id', pg_temp.it('Toner'), 'quantity', 5,
                     'location_id', pg_temp.loc('MAG01-ZFOU-R004'))), pg_temp.sup('Centrale'), 'F-1')$$, '22023', null, 'entrée : emplacement actif');
insert into t select 'R1', (public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(jsonb_build_object('item_id', pg_temp.it('Ampoule'), 'quantity', 10,
                     'location_id', pg_temp.loc('MAG01-ZFOU-R003'))), pg_temp.sup('Centrale'), 'F-2')).id;
select is(pg_temp.places(pg_temp.lot('Ampoule')), 'MAG01-ZFOU-R003:10', 'entrée rangée');
select lives_ok($$select public.move_store_lot(pg_temp.lot('Ampoule'), pg_temp.loc('MAG01-ZFOU-R003'), pg_temp.loc('MAG01-ZFOU-R001'), 4)$$, 'déplacé en partie');
insert into t select 'LA', pg_temp.lot('Ampoule');
select lives_ok($$select public.cancel_store_receipt(pg_temp.v('R1'), 'Erreur')$$, 'un déplacement n''empêche pas d''annuler l''entrée');
select is(pg_temp.places(pg_temp.v('LA')), null, 'plus rien nulle part');

-- Envoi à la pharmacie, refusé en partie.
insert into t select 'R2', (public.record_store_receipt(pg_temp.fac(), 'DELIVERY', jsonb_build_array(jsonb_build_object('item_id', pg_temp.it('PERF-SET'), 'quantity', 50,
    'batch_number', 'PLACE-1', 'expiry_date', to_char(current_date + 400, 'DD/MM/YYYY'), 'location_id', pg_temp.loc('MAG01-ZMED-R001'))),
  pg_temp.sup('Grossiste Démo'), 'F-3')).id;
select pg_temp.login('1015');
insert into t select 'Q2', pg_temp.ask('PERF-SET', 30, 'PHARMACY');
select pg_temp.login('1022');
insert into t select 'H2', (public.serve_store_request(pg_temp.v('Q2'), (select jsonb_agg(jsonb_build_object('request_item_id', i.id, 'quantity', 30))
                                                                        from public.store_request_items i where i.store_request_id = pg_temp.v('Q2')))).id;
select pg_temp.login('1015');
select lives_ok($$select public.receive_store_transfer(pg_temp.v('H2'), (select jsonb_agg(jsonb_build_object('movement_id', movement_id, 'accepted', 20, 'outcome', 'DAMAGED', 'reason', 'Cassé'))
                                                                        from public.store_handover_lines(pg_temp.v('H2'))))$$, 'la pharmacie refuse 10 unités abîmées');
select is(pg_temp.places((select id from public.store_lots where batch_number = 'PLACE-1')), null, 'le pharmacien ne lit pas les lots du magasin');
reset role;
select is(pg_temp.places((select id from public.store_lots where batch_number = 'PLACE-1')), 'MAG01-ZMED-R001:20', 'abîmé : rien ne revient au rayon');

-- Verrous en base.
select throws_ok($$delete from public.store_locations$$, '22023', null, 'un emplacement ne s''efface pas');
select throws_ok($$update public.store_locations set level = 6 where full_code = 'MAG01-ZMED-R001'$$, '22023', null, 'son niveau ne change pas');
select throws_ok($$insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, location_id, performed_by)
                   select organization_id, facility_id, id, item_id, 'MOVE_OUT', -1, pg_temp.loc('MAG01-ZFOU-R001-E01'), pg_temp.uid(22) from public.store_lots where id = pg_temp.lot('Papier')$$,
                 '22023', null, 'pas de moitié de déplacement');
select is((select count(*)::int from public.store_lots l where l.quantity_available <> coalesce((select sum(p.quantity) from app.store_lot_places p where p.lot_id = l.id), 0)), 0,
          'chaque lot est la somme de ses emplacements');
set local role authenticated;

-- Destinations ----------------------------------------------------------------------------
select pg_temp.login('1022');
select is((select code || ' ' || name || ' ' || store_managed from public.save_store_destination(pg_temp.fac(), null, null, 'service informatique', 'LOGISTICS', null, pg_temp.uid(8))),
          'DEST01 Service informatique true', 'destination créée, code proposé');
select throws_ok($$select public.save_store_destination(pg_temp.fac(), null, 'INFO', 'Service Informatique', 'LOGISTICS')$$, '23505', 'Une destination porte déjà ce nom.', 'nom unique');
select throws_ok($$select public.save_store_destination(pg_temp.fac(), null, 'caisse', 'Autre', 'LOGISTICS')$$, '23505', 'Une destination porte déjà ce code.', 'code unique');
select throws_ok($$select public.save_store_destination(pg_temp.fac(), null, 'PED', 'Pédiatrie', 'MEDICAL')$$, '42501', null, 'pas un service de soins');
select throws_ok($$select public.save_store_destination(pg_temp.fac(), (pg_temp.svc('ACC')).id, 'ACC', 'x', 'ADMINISTRATIVE', p_expected_updated_at => (pg_temp.svc('ACC')).updated_at)$$,
                 '42501', null, 'ni un service tenu par l''administrateur');
select throws_ok($$select public.set_store_destination_active((pg_temp.svc('CONS')).id, false, 'x', (pg_temp.svc('CONS')).updated_at)$$, '42501', null, 'ni ne ferme un service de soins');
select throws_ok($$select public.save_store_destination(pg_temp.fac(), (pg_temp.svc('DEST01')).id, 'DEST01', 'Informatique', 'MEDICAL', p_expected_updated_at => (pg_temp.svc('DEST01')).updated_at)$$,
                 '42501', null, 'sa destination ne devient pas un service de soins');
select throws_ok($$select public.set_store_destination_active((pg_temp.svc('DEST01')).id, false, null, (pg_temp.svc('DEST01')).updated_at)$$, '22023', null, 'motif obligatoire');
select lives_ok($$select public.set_store_destination_active((pg_temp.svc('DEST01')).id, false, 'Service fermé', (pg_temp.svc('DEST01')).updated_at)$$, 'destination fermée');
select pg_temp.login('1005');
select throws_ok($$select public.submit_store_request(pg_temp.fac(), 'SERVICE', 'x', jsonb_build_array(jsonb_build_object('item_id', pg_temp.it('Papier'), 'quantity', 1)), (pg_temp.svc('DEST01')).id)$$,
                 '22023', null, 'une destination fermée ne demande plus');
select throws_ok($$select public.save_store_destination(pg_temp.fac(), null, null, 'x', 'OTHER')$$, '42501', null, 'le médecin ne règle rien');
select pg_temp.login('1001');
select lives_ok($$select public.save_store_destination(pg_temp.fac(), null, 'PED', 'Pédiatrie', 'MEDICAL')$$, 'l''administrateur crée un service de soins');
select ok(not (pg_temp.svc('PED')).store_managed, 'et le tient');

-- Historique ------------------------------------------------------------------------------
select pg_temp.login('1022');
select is((select author || ' | ' || action || ' | ' || label || ' | ' || reason || ' | ' || changes::text from public.store_settings_history(pg_temp.fac(), 'LOCATIONS', 'R004') limit 1),
          (select display_name from public.profiles where id = pg_temp.uid(22)) || ' | UPDATE | MAG01-ZFOU-R004 · Archives | Rayon démonté | [{"after": false, "field": "is_active", "before": true}]',
          'qui, quoi, avant, après et pourquoi');
select is((select changes -> 0 ->> 'after' from public.store_settings_history(pg_temp.fac(), 'CODE_RULES')), 'RAY', 'règle de codes');
select is((select changes -> 0 ->> 'before' from public.store_settings_history(pg_temp.fac(), 'CODE_RULES')), 'R', 'avec la valeur d''avant, même la première fois');
select is((select c.value ->> 'after' from public.store_settings_history(pg_temp.fac(), 'DESTINATIONS', 'informatique') h cross join jsonb_array_elements(h.changes) c
           where h.action = 'INSERT' and c.value ->> 'field' = 'manager_id'), (select display_name::text from public.profiles where id = pg_temp.uid(8)), 'responsable en clair');
select ok((select bool_and(reason is null) from public.store_settings_history(pg_temp.fac(), 'DESTINATIONS', 'Pédiatrie')), 'un motif ne déborde pas sur l''opération suivante');
select ok((select count(*) = 2 from public.store_settings_history(pg_temp.fac(), p_limit => 2)), 'par pages');
select is((select count(*)::int from public.store_settings_history(pg_temp.fac(), p_to => current_date - 2)), 0, 'filtre de dates');

-- Corriger le type et la place d'un emplacement qui n'a pas servi.
select pg_temp.login('1022'); set local role authenticated;
select is(pg_temp.add('MAG01', 3, 'RX1', 'Étagère mal classée'), 'MAG01/RX1', 'rangée au mauvais niveau');
select is((public.save_store_location(pg_temp.fac(), pg_temp.loc('MAG01/RX1'), pg_temp.loc('MAG01-ZMED'), 4, 'EX1', 'Étagère', null, pg_temp.at('MAG01/RX1'))).full_code::text,
          'MAG01-ZMED-EX1', 'le type et la place se corrigent');
select is((public.save_store_location(pg_temp.fac(), pg_temp.loc('MAG01-ZMED-EX1'), pg_temp.loc('MAG01'), 2, 'EX1', 'Zone', null, pg_temp.at('MAG01-ZMED-EX1'))).full_code::text ~ '^MAG01-Z[0-9]+$',
          true, 'même code gardé : SIGAP donne celui du nouveau type');
select throws_ok($$select public.save_store_location(pg_temp.fac(), pg_temp.loc('MAG01-ZFOU'), pg_temp.loc('MAG01'), 3, null, 'x', null, pg_temp.at('MAG01-ZFOU'))$$,
                 '22023', null, 'pas un emplacement qui en contient');
select throws_ok($$select pg_temp.add('MAG01', 2, 'ZMED', 'x')$$, '23505', 'Le code MAG01-ZMED est déjà celui de « Réserve médicale ».', 'le doublon est nommé');
select throws_ok($$select public.save_store_destination(pg_temp.fac(), null, null, 'Autre service', 'OTHER')$$, '42501', null, 'un type que la pharmacie sert comme un soin revient à l''administrateur');
select ok(exists (select 1 from public.store_settings_history(pg_temp.fac(), p_search => 'etagere')), 'la recherche ignore les accents');
reset role; select pg_temp.login('1001'); set local role authenticated;
select is((public.save_store_destination(pg_temp.fac(), null, 'ARCHI', 'Archives', 'ADMINISTRATIVE')).store_managed, false, 'ce que l''administrateur crée reste à lui');
reset role;

select * from finish();
rollback;
