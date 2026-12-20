-- Pharmacie (états et tableau de bord) : droit pharmacy.reports, contrôle de la période, état du
-- stock ouvert aux états, lots (périmés, proches, bloqués), journal des mouvements (filtres,
-- limite), sorties par service (retours déduits), consommations par patient (patient.view exigé)
-- et par acte, ajustements d'inventaire, tableau de bord, droits d'exécution.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(54);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user, 'role', 'authenticated')::text,
                    true)
$$;
create function pg_temp.prod(p_code text) returns uuid language sql security definer as $$
  select id from public.pharmacy_products where code = p_code
$$;
create function pg_temp.svc(p_code text) returns uuid language sql security definer as $$
  select id from public.services where code = p_code and facility_id = '00000000-0000-4000-8000-000000000101'
$$;
create function pg_temp.pat(p_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_name
$$;
create function pg_temp.item(p_req uuid, p_code text) returns uuid language sql security definer as $$
  select i.id from public.pharmacy_request_items i where i.request_id = p_req and i.product_id = pg_temp.prod(p_code)
$$;
create function pg_temp.lot(p_lot text) returns uuid language sql security definer as $$
  select id from public.pharmacy_batches where batch_number = p_lot
$$;
create function pg_temp.line(p_code text, p_qty int) returns jsonb language sql as $$
  select jsonb_build_object('product_id', pg_temp.prod(p_code), 'quantity', p_qty)
$$;
create function pg_temp.approve_serve(p_req uuid) returns void language plpgsql as $$
declare
  v_items jsonb;
begin
  perform pg_temp.login('1015');
  select jsonb_agg(jsonb_build_object('item_id', id, 'quantity', quantity_requested)) into v_items
  from public.pharmacy_request_items where request_id = p_req;
  perform public.review_pharmacy_request(p_req, 'APPROVE',
                                         (select updated_at from public.pharmacy_requests where id = p_req), v_items);
  perform public.serve_pharmacy_request(p_req, v_items, '00000000-0000-4000-8000-000000001003');
end;
$$;
create function pg_temp.inv_ts(p_inv uuid) returns timestamptz language sql security definer as $$
  select updated_at from public.pharmacy_inventories where id = p_inv
$$;
create function pg_temp.inv_line(p_inv uuid) returns uuid language sql security definer as $$
  select id from public.pharmacy_inventory_lines where inventory_id = p_inv
$$;
create function pg_temp.today() returns date language sql as $$
  select app.org_today('00000000-0000-4000-8000-000000000001')
$$;
grant execute on function pg_temp.login(text), pg_temp.prod(text), pg_temp.svc(text), pg_temp.pat(text),
  pg_temp.item(uuid, text), pg_temp.lot(text), pg_temp.line(text, int), pg_temp.approve_serve(uuid),
  pg_temp.inv_ts(uuid), pg_temp.inv_line(uuid), pg_temp.today() to authenticated;

create temp table t (k text primary key, v uuid);
grant all on t to authenticated;

-- Droit --------------------------------------------------------------------------------------
select is((select array_agg(r.code::text order by r.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code = 'pharmacy.reports'),
          array['AUDITEUR', 'COMPTABLE', 'DIRECTEUR', 'DIRECTEUR_FINANCIER', 'PHARMACIEN'],
          'états : direction, finances, comptabilité, pharmacien (et auditeur, rôle inactif)');
select is((select array_agg(r.code::text) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code = 'pharmacy.patient_reports'),
          array['PHARMACIEN'], 'consommations nominatives : le pharmacien seul');

-- Un rôle de test qui n'a que pharmacy.reports (sans accès aux dossiers patients).
insert into public.roles (code, name, description, is_active)
values ('TEST_ETATS', 'Test états', 'Test', true);
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p where r.code = 'TEST_ETATS' and p.code = 'pharmacy.reports';
insert into auth.users (id, aud, role, email) values
  ('00000000-0000-4000-8000-000000009201', 'authenticated', 'authenticated', 'etats@test.example');
insert into public.profiles (id, organization_id, default_facility_id, username, display_name)
values ('00000000-0000-4000-8000-000000009201', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000101', 'etats', 'Lecteur des états');
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000009201', id, '00000000-0000-4000-8000-000000000101'
from public.roles where code = 'TEST_ETATS';
-- Un second établissement de la même organisation, où le pharmacien n'est pas affecté.
insert into public.facilities (id, organization_id, code, name)
values ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001', 'CSL-PNO', 'Annexe test');

set local role authenticated;

-- Préparation : une dotation remise au service de consultation, une demande pour TOSSOU,
-- une administration, un retour, une perte, une demande en attente.
select pg_temp.login('1005');
insert into t (k, v) select 'G', (public.submit_pharmacy_request('00000000-0000-4000-8000-000000000101',
  pg_temp.svc('CONS'), 'Dotation', jsonb_build_array(pg_temp.line('SERING-5', 50), pg_temp.line('COMP-10', 30)))).id;
insert into t (k, v) select 'P', (public.submit_pharmacy_request('00000000-0000-4000-8000-000000000101',
  pg_temp.svc('CONS'), 'Antibiothérapie', jsonb_build_array(pg_temp.line('CEFTRI-1G', 4)),
  p_patient_id => pg_temp.pat('TOSSOU'))).id;
select lives_ok($$select pg_temp.approve_serve((select v from t where k = 'G'))$$, 'dotation validée et remise');
select lives_ok($$select pg_temp.approve_serve((select v from t where k = 'P'))$$, 'demande du patient validée et remise');
select pg_temp.login('1005');
select lives_ok($$select public.record_pharmacy_administration(pg_temp.item((select v from t where k = 'P'), 'CEFTRI-1G'), 2)$$,
                'le médecin administre 2 ceftriaxones');
select public.submit_pharmacy_request('00000000-0000-4000-8000-000000000101', pg_temp.svc('CONS'), 'En attente',
                                      jsonb_build_array(pg_temp.line('GANTS-EX', 10)));
select pg_temp.login('1015');
select lives_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                    pg_temp.lot('COMP-L1'), 10, '00000000-0000-4000-8000-000000001003', true, true)$$,
                'retour de 10 compresses accepté');
select lives_ok($$select public.record_pharmacy_return(pg_temp.item((select v from t where k = 'G'), 'COMP-10'),
                    pg_temp.lot('COMP-L1'), 5, '00000000-0000-4000-8000-000000001003', false, false,
                    'Emballage ouvert, patient isolé')$$,
                'retour de 5 compresses refusé (détruites)');
select lives_ok($$select public.record_pharmacy_stock_exit(pg_temp.lot('GANT-L1'), 'LOSS', 5, 'Boîte tombée dans l''eau')$$,
                'perte de 5 gants');

-- Accès et période ---------------------------------------------------------------------------
select pg_temp.login('1005');
select throws_ok($$select * from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())$$,
                 '42501', null, 'le médecin n''a pas les états');
select pg_temp.login('1002');
select throws_ok($$select * from public.pharmacy_movement_report('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())$$,
                 '42501', null, 'l''accueil non plus');
select pg_temp.login('1009');
select throws_ok($$select * from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today() - 1)$$,
                 '22023', 'La date de début est après la date de fin.', 'période à l''envers refusée');
select throws_ok($$select * from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today() - 366, pg_temp.today())$$,
                 '22023', 'La période ne peut pas dépasser un an.', 'un an au plus');
select throws_ok($$select * from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', null, pg_temp.today())$$,
                 '22023', null, 'période obligatoire');
select throws_ok($$select * from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000999', pg_temp.today(), pg_temp.today())$$,
                 '42501', null, 'établissement inconnu refusé');
select pg_temp.login('1015');
select throws_ok($$select * from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000102', pg_temp.today(), pg_temp.today())$$,
                 '42501', null, 'pas d''états d''un établissement où l''on n''est pas affecté');
select pg_temp.login('9201');
select ok((select count(*) from public.pharmacy_stock('00000000-0000-4000-8000-000000000101')) > 0,
          'l''état du stock s''ouvre au seul droit des états');

-- Lots ---------------------------------------------------------------------------------------
select is((select array_agg(batch_number::text) from public.pharmacy_batch_report('00000000-0000-4000-8000-000000000101', 'EXPIRED')),
          array['GENTA-L1'], 'lots périmés encore en stock');
select is((select array_agg(batch_number::text) from public.pharmacy_batch_report('00000000-0000-4000-8000-000000000101', 'expiring')),
          array['PARA-L2'], 'lots utilisables proches de la péremption (délai paramétré)');
select is((select array_agg(batch_number || ':' || status) from public.pharmacy_batch_report('00000000-0000-4000-8000-000000000101', 'BLOCKED')),
          array['CEF-L2:QUARANTINE'], 'lots bloqués');
select is((select stock_value from public.pharmacy_batch_report('00000000-0000-4000-8000-000000000101') where batch_number = 'GANT-L1'),
          (1995 * 50)::bigint, 'valeur du lot au coût d''acquisition');
select throws_ok($$select * from public.pharmacy_batch_report('00000000-0000-4000-8000-000000000101', 'X')$$, '22023', null,
                 'filtre inconnu refusé');

-- Journal des mouvements ---------------------------------------------------------------------
select is((select array_agg(product_name || ':' || quantity || ':' || movement_value || ':' || performed_by_name)
           from public.pharmacy_movement_report('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today(),
                                                array['LOSS', 'EXPIRY', 'RECALL'])),
          (select array[p.name || ':-5:-250:' || pr.display_name] from public.pharmacy_products p, public.profiles pr
           where p.code = 'GANTS-EX' and pr.id = '00000000-0000-4000-8000-000000001015'),
          'pertes et casses : produit, quantité, valeur, auteur')
  -- (le filtre n'a gardé que la perte : la destruction du retour refusé est un DAMAGE du jour)
  ;
select is((select string_agg(service_name || ':' || (return_number like 'RET%'), ',') from public.pharmacy_movement_report(
             '00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today(), array['SERVICE_RETURN'])),
          'Consultations:true,Consultations:true', 'un retour porte son service et son numéro');
select is((select reason from public.pharmacy_movement_report('00000000-0000-4000-8000-000000000101', pg_temp.today(),
             pg_temp.today(), array['DAMAGE'])), null,
          'motif d''un mouvement lié aux soins masqué sans droit aux données nominatives');
select is((select count(*)::int from public.pharmacy_movement_report('00000000-0000-4000-8000-000000000101',
             pg_temp.today(), pg_temp.today(), p_user_id => '00000000-0000-4000-8000-000000001005')),
          0, 'historique par utilisateur : le médecin n''a fait aucun mouvement');
select is((select count(*)::int || ':' || max(total_count) from public.pharmacy_movement_report(
             '00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today(), p_limit => 2)),
          '2:7', 'liste limitée, avec le nombre total de lignes');
select is((select count(*)::int from public.pharmacy_movement_report('00000000-0000-4000-8000-000000000101',
             pg_temp.today() - 30, pg_temp.today(), array['RECEIPT'])),
          24, 'état des réceptions sur la période');
select throws_ok($$select * from public.pharmacy_movement_report('00000000-0000-4000-8000-000000000101', pg_temp.today(),
                     pg_temp.today(), array['VENTE'])$$, '22023', 'Type de mouvement inconnu.', 'type inconnu refusé');

-- Sorties par service --------------------------------------------------------------------------
select is((select array_agg(product_name || ':' || quantity_issued || '/' || quantity_returned || '/' || quantity_net || '/' || net_value
                            order by product_name)
           from public.pharmacy_service_issue_report('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          (select array_agg(x order by x) from unnest(array[
             (select name from public.pharmacy_products where code = 'CEFTRI-1G') || ':4/0/4/2800',
             (select name from public.pharmacy_products where code = 'COMP-10') || ':30/15/15/1200',
             (select name from public.pharmacy_products where code = 'SERING-5') || ':50/0/50/2000']) x),
          'sorties par service et produit, retours déduits');

-- Consommations par patient et par acte ------------------------------------------------------------
select throws_ok($$select * from public.pharmacy_patient_consumption_report('00000000-0000-4000-8000-000000000101',
                     pg_temp.today(), pg_temp.today())$$, '42501', null,
                 'sans droit aux données nominatives, pas de consommations par patient');
select pg_temp.login('1009');
select throws_ok($$select * from public.pharmacy_patient_consumption_report('00000000-0000-4000-8000-000000000101',
                     pg_temp.today(), pg_temp.today())$$, '42501', null,
                 'le directeur financier non plus, même avec l''accès aux dossiers');
select pg_temp.login('9201');
select ok((select count(*) from public.pharmacy_act_consumption_report('00000000-0000-4000-8000-000000000101',
             pg_temp.today(), pg_temp.today())) = 1, 'mais les consommations par acte (anonymes) s''ouvrent');
select pg_temp.login('1015');
select matches((select reason::text from public.pharmacy_movement_report('00000000-0000-4000-8000-000000000101', pg_temp.today(),
             pg_temp.today(), array['DAMAGE'])), 'Emballage ouvert, patient isolé$',
          'le pharmacien voit le motif');
select is((select patient_name || ':' || quantity || ':' || consumption_value || ':' || act_kind || ':' || service_name
           from public.pharmacy_patient_consumption_report('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          'TOSSOU Gildas:2:1400:NONE:Consultations', 'consommation du patient : quantité administrée, valeur, acte, service');
select is((select count(*)::int from public.pharmacy_patient_consumption_report('00000000-0000-4000-8000-000000000101',
             pg_temp.today(), pg_temp.today(), pg_temp.pat('AGOSSOU'))),
          0, 'filtre par patient');
select is((select act_kind || ':' || quantity || ':' || consumption_value || ':' || act_count
           from public.pharmacy_act_consumption_report('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          'NONE:2:1400:0', 'consommation hors acte (sans acte rattaché)');

-- Ajustements d'inventaire -----------------------------------------------------------------------
insert into t (k, v) select 'I', (public.start_pharmacy_inventory('00000000-0000-4000-8000-000000000101',
  array[pg_temp.prod('SRO')])).id;
select lives_ok(format($$select public.record_pharmacy_inventory_counts(%L, jsonb_build_array(jsonb_build_object(
                         'line_id', pg_temp.inv_line(%L), 'quantity', 58, 'reason', 'Sachets percés', 'category', 'BREAKAGE')))$$,
                       (select v from t where k = 'I'), (select v from t where k = 'I')),
                'le pharmacien compte 58 sachets de SRO au lieu de 60');
select lives_ok(format($$select public.submit_pharmacy_inventory(%L, pg_temp.inv_ts(%L))$$,
                       (select v from t where k = 'I'), (select v from t where k = 'I')), 'inventaire soumis');
select is((select count(*)::int from public.pharmacy_inventory_report('00000000-0000-4000-8000-000000000101',
             pg_temp.today(), pg_temp.today())), 0, 'un inventaire non validé n''apparaît pas');
select pg_temp.login('1009');
select lives_ok(format($$select public.review_pharmacy_inventory(%L, 'APPROVE', pg_temp.inv_ts(%L))$$,
                       (select v from t where k = 'I'), (select v from t where k = 'I')), 'le directeur financier valide');
select is((select theoretical_quantity || '/' || counted_quantity || '/' || difference || '/' || difference_value || '/'
                  || variance_category || '/' || reason || '/' || counted_by_name || '/' || approved_by_name
           from public.pharmacy_inventory_report('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          (select '60/58/-2/-200/BREAKAGE/Sachets percés/' || a.display_name || '/' || b.display_name
           from public.profiles a, public.profiles b
           where a.id = '00000000-0000-4000-8000-000000001015' and b.id = '00000000-0000-4000-8000-000000001009'),
          'ajustement : théorique, compté, écart, valeur, motif, qui a compté et qui a validé');
select is((select count(*)::int from public.pharmacy_inventory_report('00000000-0000-4000-8000-000000000101',
             pg_temp.today(), pg_temp.today(), true)), 1, 'filtre « écarts seulement »');

-- Tableau de bord --------------------------------------------------------------------------------
select is((select stock_value from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          (select sum(stock_value)::bigint from public.pharmacy_stock('00000000-0000-4000-8000-000000000101')),
          'valeur du stock = celle de l''état du stock');
select is((select expiring_batch_count || '/' || expired_batch_count || '/' || blocked_batch_count || '/' || expired_value
           from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          '1/1/1/3000', 'lots proches de la péremption, périmés (et leur valeur), bloqués');
select is((select submitted_request_count || '/' || to_serve_request_count || '/' || open_inventory_count
           from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          '1/0/0', 'demandes à valider, à servir, inventaires en cours');
select is((select loss_value || '/' || adjustment_value || '/' || receipt_value
           from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          '650/-200/0', 'pertes, ajustements et réceptions de la période');
select is((select service_issues from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          jsonb_build_array(jsonb_build_object('service_id', pg_temp.svc('CONS'), 'service_name', 'Consultations',
                                               'quantity', 69, 'value', 6000)),
          'consommation par service');
select is((select out_of_stock_count || '/' || below_minimum_count
           from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          (select count(*) filter (where out_of_stock) || '/' || count(*) filter (where below_minimum)
           from public.pharmacy_stock('00000000-0000-4000-8000-000000000101')),
          'ruptures et produits sous le minimum : mêmes comptes que l''état du stock');
select is((select blocked_value || '/' || uncosted_batch_count
           from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101', pg_temp.today(), pg_temp.today())),
          '35000/0', 'valeur bloquée (quarantaine) et lots sans coût');
select is((select receipt_value from public.pharmacy_dashboard('00000000-0000-4000-8000-000000000101',
             pg_temp.today() - 30, pg_temp.today())),
          (select sum(movement_value)::bigint from public.pharmacy_movement_report('00000000-0000-4000-8000-000000000101',
             pg_temp.today() - 30, pg_temp.today(), array['RECEIPT'])),
          'réceptions de la période = total du journal');

-- Réceptions ---------------------------------------------------------------------------------------
select is((select batch_count || '/' || cancelled || '/' || invoice_number || '/' || lines_without_cost
           from public.pharmacy_receipt_report('00000000-0000-4000-8000-000000000101', pg_temp.today() - 30, pg_temp.today())),
          '24/false/FAC-DEMO-0001/0', 'état des réceptions : une ligne par réception, justificatif, lots');
select is((select count(*)::int from public.pharmacy_receipt_report('00000000-0000-4000-8000-000000000101',
             pg_temp.today() - 29, pg_temp.today())), 0, 'la période porte sur la date de réception');

-- Droits d'exécution ---------------------------------------------------------------------------------
reset role;
select ok(not has_function_privilege('anon', 'public.pharmacy_dashboard(uuid, date, date)', 'execute')
          and not has_function_privilege('anon', 'public.pharmacy_patient_consumption_report(uuid, date, date, uuid, integer)', 'execute')
          and not has_function_privilege('service_role', 'public.pharmacy_movement_report(uuid, date, date, text[], uuid, uuid, integer)', 'execute'),
          'ni anonyme ni clé de service');
select ok(not has_function_privilege('authenticated', 'app.check_pharmacy_report(uuid, date, date)', 'execute')
          and not has_function_privilege('authenticated', 'app.pharmacy_movement_cost(text, numeric, uuid, uuid, numeric)', 'execute'),
          'les aides internes ne s''appellent pas directement');

select * from finish();
rollback;
