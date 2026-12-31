-- Motifs des mouvements du magasin et nouveaux mouvements : réglage, libellé recopié, justification, consommation interne,
-- destruction, retour au fournisseur, transfert entre magasins, retours des services, journal, droits.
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
create function pg_temp.why(p_type text, p_name text) returns uuid language sql security definer as $$
  select id from public.store_movement_reasons where movement_type = p_type and name = p_name and organization_id = '00000000-0000-4000-8000-000000000001'
$$;
create function pg_temp.at(p uuid) returns timestamptz language sql security definer as $$ select updated_at from public.store_movement_reasons where id = p $$;
create function pg_temp.receive(p_lines jsonb, p_note text) returns uuid language sql as $$
  select (public.record_store_receipt(pg_temp.fac(), 'DELIVERY', p_lines, pg_temp.sup(), p_note)).id
$$;
create function pg_temp.last(p_type text) returns json language sql security definer as $$
  select row_to_json(m) from public.store_movements m where movement_type = p_type order by ctid desc limit 1
$$;
create function pg_temp.lid(p_type text) returns uuid language sql as $$ select (pg_temp.last(p_type) ->> 'id')::uuid $$;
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

-- Motifs de départ --------------------------------------------------------------------------
select is((select count(*)::int from public.store_movement_reasons where organization_id = '00000000-0000-4000-8000-000000000001'), 20, 'motifs de départ');
select is((select count(*)::int from app.store_reason_types() t where not exists
            (select 1 from public.store_movement_reasons r where r.movement_type = t.movement_type and r.is_default)), 0, 'un motif proposé par type');
select is((select count(*)::int from public.store_movement_reasons r join app.store_reason_types() t using (movement_type) where t.note_required and not r.requires_note), 0,
          'mouvements sensibles : explication exigée');

-- Droits --------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('1002');
select throws_ok($$select public.save_store_reason(null, 'LOSS', 'Vol', null, true)$$, '42501', null, 'l''accueil ne règle pas les motifs');
select is((select count(*)::int from public.store_movement_reasons), 0, 'ni ne les voit');
select throws_ok($$select public.store_movement_list(pg_temp.fac())$$, '42501', null, 'ni le journal');
select throws_ok($$select public.store_held_batches(pg_temp.fac())$$, '42501', null, 'ni les lots bloqués');
select throws_ok($$select public.store_returnable(pg_temp.fac())$$, '42501', null, 'ni les retours possibles');
select pg_temp.login('1022');
select throws_ok($$insert into public.store_movement_reasons (organization_id, movement_type, name) values ('00000000-0000-4000-8000-000000000001', 'LOSS', 'x')$$, '42501', null, 'rien ne s''écrit sans passer par les règles');
select throws_ok($$select app.create_store_reasons('00000000-0000-4000-8000-000000000001')$$, '42501', null, 'fonction interne fermée');

-- Régler ---------------------------------------------------------------------------------------
select throws_ok($$select public.save_store_reason(null, 'LOSS', ' ', null, true)$$, '22023', 'Donnez un nom à ce motif.', 'nom obligatoire');
select throws_ok($$select public.save_store_reason(null, 'LOSS', 'Vol')$$, '22023', 'Une explication est toujours demandée pour ce mouvement.', 'perte : explication verrouillée');
select throws_ok($$select public.save_store_reason(null, 'DELIVERY', 'Don')$$, '22023', null, 'pas d''autre motif automatique');
select throws_ok($$select public.save_store_reason(null, 'CORRECTION', 'Écart')$$, '22023', 'Choisissez le type de mouvement.', 'type inconnu');
select throws_ok($$select public.save_store_reason(null, 'LOSS', 'pérte', null, true)$$, '23505', 'Un motif de ce type porte déjà ce nom.', 'doublon, accents et majuscules compris');
select is((public.save_store_reason(null, 'LOSS', 'vol', 'Disparu du magasin', true)).name::text, 'Vol', 'motif ajouté');
select throws_ok($$select public.save_store_reason(pg_temp.why('LOSS', 'Vol'), 'DAMAGE', 'Vol', null, true, false, pg_temp.at(pg_temp.why('LOSS', 'Vol')))$$, '22023', null, 'le type ne change pas');
select throws_ok($$select public.save_store_reason(pg_temp.why('LOSS', 'Vol'), 'LOSS', 'Vol', null, true, false, now() - interval '1 day')$$, '40001', null, 'modifié entre-temps');
select lives_ok($$select public.save_store_reason(pg_temp.why('LOSS', 'Vol'), 'LOSS', 'Vol', null, true, true, pg_temp.at(pg_temp.why('LOSS', 'Vol')))$$, 'proposé en premier');
select is((select array_agg(name::text) from public.store_movement_reasons where movement_type = 'LOSS' and is_default), array['Vol'], 'il remplace l''ancien');
select throws_ok($$select public.set_store_reason_active(pg_temp.why('LOSS', 'Vol'), false, 'x', pg_temp.at(pg_temp.why('LOSS', 'Vol')))$$, '22023', null, 'celui proposé en premier reste actif');
select throws_ok($$select public.save_store_reason(pg_temp.why('LOSS', 'Vol'), 'LOSS', 'Vol', null, true, false, pg_temp.at(pg_temp.why('LOSS', 'Vol')))$$, '22023', null, 'il en faut toujours un');
select throws_ok($$select public.set_store_reason_active(pg_temp.why('LOSS', 'Perte'), false, ' ', pg_temp.at(pg_temp.why('LOSS', 'Perte')))$$, '22023', 'Indiquez pourquoi ce motif est désactivé.', 'désactiver demande une raison');
select is((public.set_store_reason_active(pg_temp.why('LOSS', 'Perte'), false, 'Trop vague', pg_temp.at(pg_temp.why('LOSS', 'Perte')))).is_active, false, 'désactivé');
select throws_ok($$select public.save_store_reason(pg_temp.why('LOSS', 'Perte'), 'LOSS', 'Perte', null, true, true, pg_temp.at(pg_temp.why('LOSS', 'Perte')))$$, '22023', null, 'désactivé : jamais proposé en premier');
select is((select count(*)::int from public.store_settings_history(pg_temp.fac(), 'REASONS')), 4, 'historique : ajout, deux changements de premier, désactivation (sans les motifs de départ)');
select ok(exists (select 1 from public.store_settings_history(pg_temp.fac(), 'REASONS') h where row_to_json(h)::text like '%Trop vague%'), 'avec la raison');

-- Sorties d'un lot -----------------------------------------------------------------------------
select public.save_store_category_rule(pg_temp.fac(), pg_temp.cat('ENT'), null, null, 'OPTIONAL');
select public.save_store_item(null, 'Essai gants', pg_temp.cat('ENT'), 'pièce');
select pg_temp.receive(jsonb_build_array(pg_temp.line('Essai gants', 100, jsonb_build_object('batch_number', 'G1', 'expiry_date', pg_temp.d(400), 'unit_cost', 50))), 'MOTIF-1');
select is(pg_temp.last('RECEIPT') ->> 'reason_label', 'Livraison fournisseur', 'une livraison porte son motif');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'LOSS', 1)$$, '22023', 'Motif « Vol » : expliquez ce qui s''est passé.', 'perte sans explication');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'LOSS', 1, 'x', p_reason_id => pg_temp.why('LOSS', 'Perte'))$$, '40001', null, 'motif désactivé');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'LOSS', 1, 'x', p_reason_id => pg_temp.why('DAMAGE', 'Détérioration'))$$, '22023', null, 'motif d''un autre type');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'ISSUE_SERVICE', 1, 'x')$$, '22023', 'Choisissez ce qui s''est passé.', 'une remise ne se note pas ici');
select lives_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'LOSS', 2, 'Carton ouvert')$$, 'perte notée');
select is(pg_temp.last('LOSS') ->> 'reason_label', 'Vol', 'avec le motif proposé en premier');
select public.save_store_reason(pg_temp.why('LOSS', 'Vol'), 'LOSS', 'Vol constaté', null, true, true, pg_temp.at(pg_temp.why('LOSS', 'Vol')));
select is(pg_temp.last('LOSS') ->> 'reason_label', 'Vol', 'renommer ne change pas l''ancien mouvement');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'INTERNAL_USE', 5)$$, '22023', null, 'consommation interne : pour qui, pour quoi');
select lives_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'INTERNAL_USE', 5, 'Nettoyage du magasin')$$, 'consommation interne');
select is((select x.quantity_issued::int from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai gants')), 5, 'comptée dans la consommation');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'EXPIRY', 1)$$, '22023', null, 'lot pas périmé');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'OTHER_EXIT', 1)$$, '22023', null, 'autre sortie sans explication');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'DESTRUCTION', 1000, 'x')$$, '22023', null, 'plus que le stock');
select lives_ok($$select public.cancel_store_exit(pg_temp.lid('INTERNAL_USE'), 'Erreur')$$, 'une consommation interne s''annule');
select is((select x.quantity_issued::int from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai gants')), 0, 'et ne compte plus');
select pg_temp.receive(jsonb_build_array(pg_temp.line('SERING-5', 10, jsonb_build_object('batch_number', 'S1', 'expiry_date', pg_temp.d(400)))), 'MOTIF-MED');
select throws_ok($$select public.record_store_exit(pg_temp.lot('S1'), 'INTERNAL_USE', 1)$$, '22023', 'Un produit médical sort par la pharmacie : servez sa demande.', 'le médical sort par la pharmacie');
select throws_ok($$select public.record_store_exit(pg_temp.lot('S1'), 'OTHER_EXIT', 1, 'x')$$, '22023', null, 'même autrement');

-- Lot bloqué -----------------------------------------------------------------------------------
select throws_ok($$select public.hold_store_lot(pg_temp.lot('G1'), 'BLOCKED', 'x', p_reason_id => pg_temp.why('QUARANTINE', 'Contrôle en cours'))$$, '22023', null, 'motif d''un autre type');
select is((public.hold_store_lot(pg_temp.lot('G1'), 'BLOCKED', 'Courrier du fabricant', p_reason_id => pg_temp.why('BLOCKED', 'Rappel de lot'))).reason_label::text, 'Rappel de lot', 'bloqué, motif recopié');
select is((select hold_label::text from public.store_lot_states(pg_temp.fac()) where lot_id = pg_temp.lot('G1')), 'Rappel de lot', 'motif visible sur le lot');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'INTERNAL_USE', 1, 'x')$$, '22023', 'Ce lot est en quarantaine, bloqué, rappelé ou périmé : il ne peut pas sortir pour être utilisé.', 'un lot bloqué ne se consomme pas');
select throws_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'OTHER_EXIT', 1, 'x')$$, '22023', null, 'ni ne sort autrement');
select lives_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'SUPPLIER_RETURN', 3, 'Rappel', p_reason_id => pg_temp.why('SUPPLIER_RETURN', 'Rappel de lot'))$$, 'rendu au fournisseur');
select lives_ok($$select public.record_store_exit(pg_temp.lot('G1'), 'DESTRUCTION', 95, 'PV 12')$$, 'détruit');
select is(pg_temp.stock('Essai gants')::int, 0, 'plus rien');
select is((select batch_number::text from public.store_held_batches(pg_temp.fac()) where item_id = pg_temp.it('Essai gants')), 'G1', 'le numéro bloqué reste connu à l''entrée');

-- Déplacements ---------------------------------------------------------------------------------
select pg_temp.receive(jsonb_build_array(pg_temp.line('Essai gants', 40, jsonb_build_object('batch_number', 'G2', 'expiry_date', pg_temp.d(400), 'unit_cost', 50))), 'MOTIF-2');
reset role;
create temp table loc as
select (select l.id from public.store_locations l where l.facility_id = pg_temp.fac() and l.parent_id is not null and l.is_active
          and not exists (select 1 from public.store_locations c where c.parent_id = l.id) order by l.full_code limit 1) as a,
       (select l.id from public.store_locations l where l.facility_id = pg_temp.fac() and l.parent_id is not null and l.is_active
          and not exists (select 1 from public.store_locations c where c.parent_id = l.id) order by l.full_code offset 1 limit 1) as b, null::uuid as c;
insert into public.store_locations (id, organization_id, facility_id, level, code, full_code, name)
select '00000000-0000-4000-8000-0000000ff001', organization_id, facility_id, level, 'ZZ9', 'ZZ9', 'Annexe' from public.store_locations where facility_id = pg_temp.fac() and parent_id is null limit 1;
update loc set c = '00000000-0000-4000-8000-0000000ff001';
grant select on loc to authenticated;
set local role authenticated;
select pg_temp.login('1022');
select public.move_store_lot(pg_temp.lot('G2'), (select location_id from public.store_movements where lot_id = pg_temp.lot('G2')), a, 40) from loc
where a is distinct from (select location_id from public.store_movements where lot_id = pg_temp.lot('G2'));
select is(pg_temp.last('MOVE_IN') ->> 'reason_label', 'Rangement', 'ranger porte son motif');
select throws_ok($$select public.move_store_lot(pg_temp.lot('G2'), a, b, 5, null, null, pg_temp.why('STORE_TRANSFER', 'Transfert entre magasins')) from loc$$, '22023', null, 'même magasin : pas un transfert');
select lives_ok($$select public.move_store_lot(pg_temp.lot('G2'), a, b, 5, null, null, pg_temp.why('MOVE', 'Réaffectation de stock')) from loc$$, 'réaffectation');
select is(pg_temp.last('MOVE_OUT') ->> 'reason_label', 'Réaffectation de stock', 'motif des deux côtés');
select lives_ok($$select public.move_store_lot(pg_temp.lot('G2'), a, c, 5) from loc$$, 'vers un autre magasin');
select is(pg_temp.last('MOVE_IN') ->> 'reason_label', 'Transfert entre magasins', 'reconnu tout seul');

-- Retour d'un service --------------------------------------------------------------------------
select pg_temp.login('1003');
insert into t values ('R1', pg_temp.ask(jsonb_build_array(pg_temp.line('Essai gants', 20))));
select pg_temp.login('1022');
insert into t values ('H1', pg_temp.serve(pg_temp.v('R1'), 'Essai gants', 20, 3));
select is(pg_temp.last('ISSUE_SERVICE') ->> 'reason_label', 'Dotation à un service', 'une remise porte son motif');
create temp table iss as select pg_temp.lid('ISSUE_SERVICE') as id;
select is((select sum(quantity - quantity_returned)::int from public.store_returnable(pg_temp.fac()) where item_id = pg_temp.it('Essai gants')), 20, 'tout peut revenir');
select throws_ok($$select public.record_store_return(id, 21, pg_temp.uid(3)) from iss$$, '22023', null, 'pas plus que remis');
select throws_ok($$select public.record_store_return(id, 0, pg_temp.uid(3)) from iss$$, '22023', null, 'pas zéro');
select throws_ok($$select public.record_store_return(id, 1, null) from iss$$, '22023', 'Indiquez la personne du service qui rapporte les articles.', 'rapporté par quelqu''un');
select throws_ok($$select public.record_store_return(id, 1, pg_temp.uid(22)) from iss$$, '22023', null, 'pas par soi-même');
select throws_ok($$select public.record_store_return(pg_temp.lid('RECEIPT'), 1, pg_temp.uid(3))$$, '22023', null, 'seulement une remise à un service');
select throws_ok($$select public.record_store_return(id, 1, pg_temp.uid(6)) from iss$$, '22023', null, 'rapporté par un collègue : il faut dire pourquoi');
select lives_ok($$select public.record_store_return(id, 8, pg_temp.uid(3), p_request_id => '00000000-0000-4000-8000-0000000fffff') from iss$$, 'retour de 8, à ranger');
select lives_ok($$select public.record_store_return(id, 8, pg_temp.uid(3), p_request_id => '00000000-0000-4000-8000-0000000fffff') from iss$$, 'double clic : une seule fois');
select throws_ok($$select public.record_store_return(id, 9, pg_temp.uid(3), p_request_id => '00000000-0000-4000-8000-0000000fffff') from iss$$, '22023', null, 'même clé, autre quantité');
select is(pg_temp.stock('Essai gants')::int, 28, 'revenu en stock');
select is((select quantity_returned from public.store_handover_lines(pg_temp.v('H1')) limit 1), 8, 'visible sur la remise');
select is((select x.quantity_issued::int from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai gants')), 12, 'déduit de la consommation');
select throws_ok($$select public.record_store_return(id, 13, pg_temp.uid(3)) from iss$$, '22023', null, 'reste 12');
reset role;
select is((select quantity_returned from (select coalesce(sum(quantity), 0)::int quantity_returned from public.store_movements where returned_movement_id = (select id from iss)) x), 8, 'un seul retour');
set local role authenticated;
select pg_temp.login('1003');
select throws_ok($$select public.record_store_return(id, 1, pg_temp.uid(3)) from iss$$, '42501', null, 'le service ne le note pas lui-même');
select throws_ok($$select public.cancel_store_return(pg_temp.lid('RETURN'), 'x')$$, '42501', null, 'ni ne l''annule');
select pg_temp.login('1001');
select throws_ok($$select public.cancel_store_handover(pg_temp.v('H1'), 'x')$$, '22023', 'Des articles de cette remise sont déjà revenus au magasin : annulez d''abord leur retour.', 'remise en partie rendue')
  where app.has_permission('store.manage_stock');
select pg_temp.login('1022');
select throws_ok($$select public.cancel_store_handover(pg_temp.v('H1'), 'x')$$, '22023', 'Des articles de cette remise sont déjà revenus au magasin : annulez d''abord leur retour.', 'remise en partie rendue');
select throws_ok($$select public.cancel_store_return(pg_temp.lid('RETURN'), ' ')$$, '22023', null, 'annuler demande un motif');
select lives_ok($$select public.move_store_lot(pg_temp.lot('G2'), null, a, 8) from loc$$, 'rangé depuis');
select lives_ok($$select public.cancel_store_return(pg_temp.lid('RETURN'), 'Erreur')$$, 'retour annulé, là où le lot a été rangé');
select throws_ok($$select public.cancel_store_return(pg_temp.lid('RETURN'), 'x')$$, '22023', 'Ce retour est déjà annulé.', 'une seule fois');
select is(pg_temp.stock('Essai gants')::int, 20, 'ressorti');
select lives_ok($$select public.cancel_store_handover(pg_temp.v('H1'), 'Erreur')$$, 'la remise peut alors s''annuler');
select throws_ok($$select public.record_store_return(id, 1, pg_temp.uid(3)) from iss$$, '22023', null, 'remise annulée : rien à rendre');

-- Seuls les retours de remises récentes diminuent la consommation ; qui a reçu ne note pas son propre retour.
insert into t values ('R2', null) on conflict do nothing;
select pg_temp.login('1003');
update t set v = pg_temp.ask(jsonb_build_array(pg_temp.line('Essai gants', 10))) where k = 'R2';
select pg_temp.login('1022');
insert into t values ('H2', pg_temp.serve(pg_temp.v('R2'), 'Essai gants', 10, 3));
reset role;
create temp table iss2 as select pg_temp.lid('ISSUE_SERVICE') as id;
grant select on iss2 to authenticated;
insert into public.user_roles (user_id, role_id, facility_id) select pg_temp.uid(3), r.role_id, r.facility_id from public.user_roles r where r.user_id = pg_temp.uid(22);
set local role authenticated;
select pg_temp.login('1003');
select throws_ok($$select public.record_store_return(id, 1, pg_temp.uid(6), null, 'x') from iss2$$, '42501', null, 'celui qui a reçu ne note pas le retour');
select pg_temp.login('1022');
select lives_ok($$select public.record_store_return(id, 2, pg_temp.uid(3)) from iss2$$, 'un autre le note');
select pg_temp.login('1003');
select throws_ok($$select public.cancel_store_return(pg_temp.lid('RETURN'), 'x')$$, '42501', null, 'ni n''annule le retour');
select pg_temp.login('1022');
select public.record_store_exit((select l.lot_id from public.store_lot_states(pg_temp.fac()) l where l.item_id = pg_temp.it('Essai gants')), 'INTERNAL_USE', 5, 'Ménage', p_location_id => (select c from loc));
select is((select x.quantity_issued::int from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai gants')), 13, 'déduit d''une remise récente');
reset role;
alter table public.store_movements disable trigger user;
update public.store_movements set performed_at = now() - interval '120 days' where id = (select id from iss2);
select is((select x.qty from (select x.quantity_issued::int as qty from public.store_stock(pg_temp.fac()) x where x.item_id = pg_temp.it('Essai gants')) x), 5, 'le retour d''une vieille remise ne diminue rien');
update public.store_movements set performed_at = now() - interval '400 days' where id = (select id from iss2);
alter table public.store_movements enable trigger user;
set local role authenticated;
select pg_temp.login('1022');
select throws_ok($$select public.record_store_return(id, 1, pg_temp.uid(3)) from iss2$$, '22023', null, 'remise de plus d''un an');

-- Journal --------------------------------------------------------------------------------------
select is((select count(*)::int from public.store_movement_list(pg_temp.fac(), array['LOSS'], null, 'essai gants')), 1, 'par type et recherche');
select is((select count(*)::int from public.store_movement_list(pg_temp.fac(), null, pg_temp.why('MOVE', 'Réaffectation de stock'))), 1, 'par motif, un déplacement sur une ligne');
select is((select count(*)::int from public.store_movement_list(pg_temp.fac(), null, null, 'essai gants', (app.org_today('00000000-0000-4000-8000-000000000001') + 1)::date) ), 0, 'par période')
  where has_function_privilege('app.org_today(uuid)', 'execute');
select is((select count(*)::int from public.store_movement_list(pg_temp.fac(), p_limit => 3)), 3, 'par pages');
select is((select count(distinct item_id)::int from public.store_movement_list(pg_temp.fac(), p_item_id => pg_temp.it('Essai gants'))), 1, 'par article');
select ok((select bool_and(supplier_name is not null and document_number like 'BEM%') from public.store_movement_list(pg_temp.fac(), array['SUPPLIER_RETURN'])), 'un retour au fournisseur dit lequel, et l''entrée d''origine');
select is((select returned_by_name is not null and service_name is not null from public.store_movement_list(pg_temp.fac(), array['RETURN'], p_limit => 1)), true, 'un retour dit qui et quel service');
select ok((select bool_or(corrected) from public.store_movement_list(pg_temp.fac(), array['RETURN'])), 'et qu''il est annulé');

reset role;
select throws_ok($$delete from public.store_movement_reasons where name = 'Rappel de lot'$$, null, null, 'un motif ne s''efface pas');
select throws_ok($$update public.store_movements set reason_label = 'x' where movement_type = 'LOSS'$$, null, null, 'un mouvement ne se réécrit pas');
insert into public.organizations (id, code, name) values ('00000000-0000-4000-8000-0000000fff01', 'AUTRE', 'Autre');
select is((select count(*)::int from public.store_movement_reasons where organization_id = '00000000-0000-4000-8000-0000000fff01'), 20, 'une nouvelle organisation a ses motifs');

select * from finish();
rollback;
