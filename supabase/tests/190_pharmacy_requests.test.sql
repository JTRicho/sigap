-- Pharmacie (demandes des services) : droits, envoi d'une demande générale ou individualisée,
-- disponibilité (utilisable moins réservé), modification et annulation par le demandeur, examen
-- par le pharmacien (validation totale ou partielle, refus, demande de modification, rupture,
-- jamais sa propre demande ni plus que le disponible), remise au service (FEFO, lots bloqués ou
-- périmés écartés, sortie ISSUE_SERVICE / ISSUE_PATIENT, bon de sortie, deux personnes, rejeu),
-- clôture du reliquat, lecture et verrous en base.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(102);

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
create function pg_temp.req(p_number text) returns public.pharmacy_requests language sql security definer as $$
  select * from public.pharmacy_requests where request_number = p_number
$$;
create function pg_temp.item(p_req uuid, p_code text) returns public.pharmacy_request_items language sql
security definer as $$
  select i.* from public.pharmacy_request_items i where i.request_id = p_req and i.product_id = pg_temp.prod(p_code)
$$;
create function pg_temp.avail(p_code text) returns bigint language sql as $$
  select a.quantity_available from public.pharmacy_availability('00000000-0000-4000-8000-000000000101') a
  where a.code = p_code
$$;
create function pg_temp.lot(p_lot text) returns integer language sql security definer as $$
  select quantity_available from public.pharmacy_batches where batch_number = p_lot
$$;
create function pg_temp.line(p_code text, p_qty int) returns jsonb language sql as $$
  select jsonb_build_object('product_id', pg_temp.prod(p_code), 'quantity', p_qty)
$$;
-- Demande générale du service de consultation par le médecin.
create function pg_temp.submit(p_lines jsonb, p_patient uuid default null, p_request uuid default null,
                               p_service text default 'CONS')
returns public.pharmacy_requests language sql as $$
  select public.submit_pharmacy_request(p_facility_id => '00000000-0000-4000-8000-000000000101',
                                        p_service_id => pg_temp.svc(p_service), p_reason => 'Réassort de la semaine',
                                        p_lines => p_lines, p_patient_id => p_patient, p_request_id => p_request)
$$;
create function pg_temp.ev_count(p_type text) returns int language sql security definer as $$
  select count(*)::int from public.domain_events where event_type = p_type
$$;
grant execute on function pg_temp.login(text), pg_temp.prod(text), pg_temp.svc(text), pg_temp.req(text),
  pg_temp.item(uuid, text), pg_temp.avail(text), pg_temp.lot(text), pg_temp.line(text, int),
  pg_temp.submit(jsonb, uuid, uuid, text), pg_temp.ev_count(text)
  to authenticated;

create temp table t (k text primary key, v uuid, ts timestamptz);
grant all on t to authenticated;

-- Droits ---------------------------------------------------------------------------------
select is((select array_agg(r.code::text order by r.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code = 'pharmacy.request'),
          array['ANESTHESISTE', 'CHIRURGIEN', 'GYNECOLOGUE', 'INFIRMIER', 'LABORANTIN', 'MANIPULATEUR_RADIO', 'MEDECIN_CHEF',
                'MEDECIN_GENERALISTE', 'RADIOLOGUE', 'SAGE_FEMME', 'URGENTISTE'],
          'les soignants, le laboratoire et la radiologie demandent à la pharmacie');
select is((select array_agg(r.code::text order by r.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code = 'pharmacy.dispense'),
          array['PHARMACIEN'], 'seul le pharmacien examine et remet');
select is((select count(*)::int from public.numbering_sequences
           where document_type in ('PHARMACY_REQUEST', 'PHARMACY_HANDOVER')), 2, 'numéros DMP et BSP prévus');

set local role authenticated;

-- Disponibilité ---------------------------------------------------------------------------
select pg_temp.login('1005');
select is(pg_temp.avail('PARA-500'), 3400::bigint, 'le médecin voit 3400 paracétamols disponibles');
select is(pg_temp.avail('GENTA-80'), 200::bigint, 'le lot périmé ne compte pas');
select is(pg_temp.avail('CEFTRI-1G'), 120::bigint, 'le lot en quarantaine ne compte pas');
select hasnt_column('public', 'pharmacy_requests', 'unit_cost', 'pas de coût sur une demande');
select is((select count(*)::int from public.pharmacy_availability('00000000-0000-4000-8000-000000000101')), 22,
          'tous les produits actifs sont proposés');
select pg_temp.login('1002');
select throws_ok($$select * from public.pharmacy_availability('00000000-0000-4000-8000-000000000101')$$, '42501', null,
                 'l''accueil ne consulte pas la pharmacie');
select throws_ok($$select pg_temp.submit(jsonb_build_array(pg_temp.line('PARA-500', 10)))$$, '42501', null,
                 'l''accueil ne demande pas à la pharmacie');
select pg_temp.login('1003');
select throws_ok($$select pg_temp.submit(jsonb_build_array(pg_temp.line('PARA-500', 10)))$$, '42501', null,
                 'l''aide-soignant ne demande pas (pour l''instant)');

-- Envoi -----------------------------------------------------------------------------------
select pg_temp.login('1005');
select throws_ok($$select pg_temp.submit('[]'::jsonb)$$, '22023', 'Ajoutez au moins un produit à la demande.',
                 'au moins un produit');
select throws_ok($$select pg_temp.submit(jsonb_build_array(pg_temp.line('PARA-500', 10)), p_service => 'CAISSE')$$,
                 '22023', null, 'le service demandeur est un service de soins');
select throws_ok($$select pg_temp.submit(jsonb_build_array(pg_temp.line('PARA-500', 10), pg_temp.line('PARA-500', 5)))$$,
                 '22023', null, 'un produit une seule fois');
select throws_ok($$select pg_temp.submit(jsonb_build_array(pg_temp.line('PARA-500', 0)))$$, '22023', null,
                 'quantité au moins 1');
select throws_ok($$select pg_temp.submit(jsonb_build_array(jsonb_build_object('product_id', 'x', 'quantity', 1)))$$,
                 '22023', 'Ligne 1 : produit introuvable.', 'produit inconnu');
select throws_ok($$select public.submit_pharmacy_request('00000000-0000-4000-8000-000000000101', pg_temp.svc('CONS'),
                     '  ', jsonb_build_array(pg_temp.line('PARA-500', 1)))$$,
                 '22023', 'Indiquez le motif de la demande.', 'motif obligatoire');
select throws_ok($$select public.submit_pharmacy_request('00000000-0000-4000-8000-000000000101', pg_temp.svc('CONS'),
                     'x', jsonb_build_array(pg_temp.line('PARA-500', 1)),
                     p_encounter_id => gen_random_uuid())$$,
                 '22023', null, 'une venue sans patient est refusée');
select throws_ok($$select public.submit_pharmacy_request('00000000-0000-4000-8000-000000000101', pg_temp.svc('CONS'),
                     'x', jsonb_build_array(pg_temp.line('PARA-500', 1)),
                     p_patient_id => (select id from public.patients where last_name = 'TOSSOU'),
                     p_encounter_id => gen_random_uuid())$$,
                 '22023', 'Cette venue n''est pas celle de ce patient dans cet établissement.', 'venue d''un autre patient');
select throws_ok($$select public.submit_pharmacy_request('00000000-0000-4000-8000-000000000101', pg_temp.svc('CONS'),
                     'x', jsonb_build_array(pg_temp.line('PARA-500', 1)), p_patient_id => gen_random_uuid())$$,
                 '22023', 'Ce patient est introuvable.', 'patient inconnu');
select throws_ok($$select public.submit_pharmacy_request('00000000-0000-4000-8000-000000000102', pg_temp.svc('CONS'),
                     'x', jsonb_build_array(pg_temp.line('PARA-500', 1)))$$,
                 '42501', null, 'pas pour un autre établissement');

-- Demande A : générale, paracétamol 500 + gentamicine 50 + SRO 10.
insert into t (k, v) select 'A', (pg_temp.submit(jsonb_build_array(pg_temp.line('PARA-500', 500),
                                                                   pg_temp.line('GENTA-80', 50),
                                                                   pg_temp.line('SRO', 10)),
                                                 p_request => '00000000-0000-4000-8000-00000000a001')).id;
select is((select status from public.pharmacy_requests where id = (select v from t where k = 'A')), 'SUBMITTED',
          'demande envoyée');
select matches((select request_number from public.pharmacy_requests where id = (select v from t where k = 'A')),
               '^DMP', 'numéro de demande DMP');
select is((select count(*)::int from public.pharmacy_request_items where request_id = (select v from t where k = 'A')),
          3, 'trois lignes');
select is((pg_temp.submit(jsonb_build_array(pg_temp.line('PARA-500', 1)),
                          p_request => '00000000-0000-4000-8000-00000000a001')).id,
          (select v from t where k = 'A'), 'rejeu : la même demande, sans doublon');
select is(pg_temp.ev_count('pharmacy.request_submitted'), 1, 'événement demande envoyée');
select is(pg_temp.avail('PARA-500'), 3400::bigint, 'une demande non examinée ne réserve rien');

-- Demande B : pour un patient (TOSSOU), par la sage-femme.
select pg_temp.login('1008');
insert into t (k, v) select 'B', (public.submit_pharmacy_request(
  '00000000-0000-4000-8000-000000000101', pg_temp.svc('MATER'), 'Perfusion pour la patiente',
  jsonb_build_array(pg_temp.line('RL-500', 4), pg_temp.line('PERF-SET', 2)), 'URGENT',
  (select id from public.patients where last_name = 'TOSSOU'))).id;
select is((select priority from public.pharmacy_requests where id = (select v from t where k = 'B')), 'URGENT',
          'demande urgente pour un patient');

-- Modification par le demandeur -------------------------------------------------------------
select throws_ok(format($$select public.update_pharmacy_request(%L, 'x', jsonb_build_array(pg_temp.line('SRO', 1)),
                          now())$$, (select v from t where k = 'A')),
                 'P0002', 'Cette demande est introuvable.', 'un autre demandeur ne voit ni ne modifie la demande');
select pg_temp.login('1005');
select throws_ok(format($$select public.update_pharmacy_request(%L, 'x', jsonb_build_array(pg_temp.line('SRO', 1)),
                          now() - interval '1 day')$$, (select v from t where k = 'A')),
                 '40001', null, 'modification sur une version périmée');
select lives_ok(format($$select public.update_pharmacy_request(%L, 'Réassort de la semaine',
                         jsonb_build_array(pg_temp.line('PARA-500', 500), pg_temp.line('GENTA-80', 50),
                                           pg_temp.line('SRO', 10), pg_temp.line('GANTS-EX', 100)),
                         %L)$$, (select v from t where k = 'A'),
                       (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'A'))),
                'le demandeur ajoute un produit avant l''examen');
select is((select count(*)::int from public.pharmacy_request_items where request_id = (select v from t where k = 'A')),
          4, 'quatre lignes après modification');

-- Examen ---------------------------------------------------------------------------------
select throws_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', now())$$, (select v from t where k = 'A')),
                 '42501', null, 'le médecin n''examine pas');
select pg_temp.login('1015');
select is((select count(*)::int from public.pharmacy_requests), 2, 'le pharmacien voit les deux demandes');
select is((select count(*)::int from public.pharmacy_request_items), 6, 'et leurs lignes');
select throws_ok(format($$select public.review_pharmacy_request(%L, 'REFUSE', %L)$$, (select v from t where k = 'A'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'A'))),
                 '22023', 'Indiquez le motif (il sera transmis au demandeur).', 'refus sans motif');
select throws_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, '[]')$$, (select v from t where k = 'A'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'A'))),
                 '22023', null, 'chaque ligne doit être décidée');
-- Gentamicine : 50 demandées, 200 utilisables ; on en autorise 300 : refusé (plus que demandé).
select throws_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'PARA-500')).id, 'quantity', 500),
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GENTA-80')).id, 'quantity', 40),
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'SRO')).id, 'quantity', 10),
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GANTS-EX')).id, 'quantity', 0)))$$,
                        (select v from t where k = 'A'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'A')),
                        (select v from t where k = 'A'), (select v from t where k = 'A'), (select v from t where k = 'A'),
                        (select v from t where k = 'A')),
                 '22023', null, 'une partie ou un refus de ligne exige un motif');
select throws_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'PARA-500')).id, 'quantity', 600),
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GENTA-80')).id, 'quantity', 50),
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'SRO')).id, 'quantity', 10),
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GANTS-EX')).id, 'quantity', 100)))$$,
                        (select v from t where k = 'A'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'A')),
                        (select v from t where k = 'A'), (select v from t where k = 'A'), (select v from t where k = 'A'),
                        (select v from t where k = 'A')),
                 '22023', null, 'jamais plus que la quantité demandée');
select lives_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'PARA-500')).id, 'quantity', 500),
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GENTA-80')).id, 'quantity', 40,
                                        'note', 'Stock limité'),
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'SRO')).id, 'quantity', 0,
                                        'decision', 'UNAVAILABLE', 'note', 'Rupture chez le grossiste'),
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GANTS-EX')).id, 'quantity', 0,
                                        'note', 'Déjà dotés ce mois')), 'Validée en partie')$$,
                        (select v from t where k = 'A'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'A')),
                        (select v from t where k = 'A'), (select v from t where k = 'A'), (select v from t where k = 'A'),
                        (select v from t where k = 'A')),
                'le pharmacien valide en partie');
select is((select array_agg(decision::text || ':' || quantity_authorized order by line_no)
           from public.pharmacy_request_items where request_id = (select v from t where k = 'A')),
          array['APPROVED:500', 'PARTIAL:40', 'UNAVAILABLE:0', 'REFUSED:0'],
          'demandé, autorisé et décision par ligne');
select is((select status from public.pharmacy_requests where id = (select v from t where k = 'A')), 'APPROVED',
          'demande validée');
select is((select reviewed_by from public.pharmacy_requests where id = (select v from t where k = 'A')),
          '00000000-0000-4000-8000-000000001015'::uuid, 'examinée par le pharmacien');
select is(pg_temp.avail('PARA-500'), 2900::bigint, 'l''autorisé est réservé (3400 - 500)');
select is(pg_temp.avail('GENTA-80'), 160::bigint, 'gentamicine : 200 - 40 réservées');

-- Demande B : réservations comprises, on ne peut pas autoriser plus que le libre.
select pg_temp.login('1008');
insert into t (k, v) select 'C', (public.submit_pharmacy_request(
  '00000000-0000-4000-8000-000000000101', pg_temp.svc('MATER'), 'Antibiotique',
  jsonb_build_array(pg_temp.line('GENTA-80', 180)))).id;
select pg_temp.login('1015');
select throws_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GENTA-80')).id, 'quantity', 180)))$$,
                        (select v from t where k = 'C'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'C')),
                        (select v from t where k = 'C')),
                 '22023', 'Ligne 1 (Gentamicine 80 mg injectable) : il n''en reste que 160 de disponible(s) (unité : ampoule), réservations comprises.',
                 'pas plus que le disponible, réservations comprises');
select lives_ok(format($$select public.review_pharmacy_request(%L, 'REQUEST_CHANGES', %L, p_note => 'Il en reste 160 : revoyez la quantité')$$,
                       (select v from t where k = 'C'),
                       (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'C'))),
                'le pharmacien demande une modification');
select is((select status from public.pharmacy_requests where id = (select v from t where k = 'C')), 'CHANGES_REQUESTED',
          'demande à revoir');
select pg_temp.login('1008');
select lives_ok(format($$select public.update_pharmacy_request(%L, 'Antibiotique', jsonb_build_array(pg_temp.line('GENTA-80', 100)), %L)$$,
                       (select v from t where k = 'C'),
                       (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'C'))),
                'la sage-femme revoit la quantité');
select is((select status from public.pharmacy_requests where id = (select v from t where k = 'C')), 'SUBMITTED',
          'la demande repart à l''examen');
select lives_ok(format($$select public.cancel_pharmacy_request(%L, 'Patiente transférée', %L)$$, (select v from t where k = 'C'),
                       (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'C'))),
                'la demandeuse annule sa demande');
select throws_ok(format($$select public.cancel_pharmacy_request(%L, 'x', %L)$$, (select v from t where k = 'C'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'C'))),
                 '22023', null, 'une demande annulée ne s''annule pas deux fois');

-- Refus de la demande B.
select pg_temp.login('1015');
select lives_ok(format($$select public.review_pharmacy_request(%L, 'REFUSE', %L, p_note => 'Produits déjà au service')$$,
                       (select v from t where k = 'B'),
                       (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'B'))),
                'le pharmacien refuse avec un motif');
select is((select array_agg(decision::text order by line_no) from public.pharmacy_request_items
           where request_id = (select v from t where k = 'B')), array['REFUSED', 'REFUSED'], 'toutes les lignes refusées');
select throws_ok(format($$select public.serve_pharmacy_request(%L, '[]', '00000000-0000-4000-8000-000000001008')$$,
                        (select v from t where k = 'B')),
                 '22023', null, 'une demande refusée ne se sert pas');

-- Le pharmacien n'examine pas sa propre demande (s'il demandait aussi).
select pg_temp.login('1014');
insert into t (k, v) select 'D', (public.submit_pharmacy_request(
  '00000000-0000-4000-8000-000000000101', pg_temp.svc('CONS'), 'Gants du laboratoire',
  jsonb_build_array(pg_temp.line('GANTS-EX', 200)))).id;
select pg_temp.login('1001');
select throws_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', now())$$, (select v from t where k = 'D')),
                 'P0002', null, 'l''administrateur ne voit même pas la demande');

select pg_temp.login('1015');
select throws_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GANTS-EX')).id, 'quantity', 1),
                     jsonb_build_object('item_id', gen_random_uuid(), 'quantity', 1)))$$,
                        (select v from t where k = 'D'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'D')),
                        (select v from t where k = 'D')),
                 '22023', null, 'une ligne inconnue dans la décision est refusée');
select throws_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GANTS-EX')).id, 'quantity', -1, 'note', 'x')))$$,
                        (select v from t where k = 'D'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'D')),
                        (select v from t where k = 'D')),
                 '22023', null, 'quantité autorisée négative refusée');
select lives_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'GANTS-EX')).id, 'quantity', 0,
                                        'decision', 'UNAVAILABLE', 'note', 'Rupture')))$$,
                        (select v from t where k = 'D'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'D')),
                        (select v from t where k = 'D')),
                'tout en rupture : la demande n''est pas refusée');
select is((select status from public.pharmacy_requests where id = (select v from t where k = 'D')), 'UNAVAILABLE',
          'demande close « en rupture », distincte d''un refus');

-- Remise ----------------------------------------------------------------------------------
select pg_temp.login('1015');
select throws_ok(format($$select public.serve_pharmacy_request(%L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'PARA-500')).id, 'quantity', 10)),
                     '00000000-0000-4000-8000-000000001015')$$, (select v from t where k = 'A'), (select v from t where k = 'A')),
                 '22023', 'Indiquez le soignant du service qui reçoit les produits (pas quelqu''un de la pharmacie).',
                 'le pharmacien ne se remet pas les produits à lui-même');
select throws_ok(format($$select public.serve_pharmacy_request(%L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'PARA-500')).id, 'quantity', 501)),
                     '00000000-0000-4000-8000-000000001003')$$, (select v from t where k = 'A'), (select v from t where k = 'A')),
                 '22023', null, 'jamais plus que le reste autorisé');
select throws_ok(format($$select public.serve_pharmacy_request(%L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'SRO')).id, 'quantity', 1)),
                     '00000000-0000-4000-8000-000000001003')$$, (select v from t where k = 'A'), (select v from t where k = 'A')),
                 '22023', null, 'une ligne en rupture ne se sert pas');
select throws_ok(format($$select public.serve_pharmacy_request(%L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'PARA-500')).id, 'quantity', 10)),
                     '00000000-0000-4000-8000-000000001002')$$, (select v from t where k = 'A'), (select v from t where k = 'A')),
                 '22023', null, 'l''accueil ne reçoit pas les produits d''un service');
-- Paracétamol : 450 remis (FEFO : 400 du lot qui périme en premier, 50 du suivant) ;
-- gentamicine : 40 (le lot périmé est écarté).
insert into t (k, v) select 'H1', (public.serve_pharmacy_request((select v from t where k = 'A'), jsonb_build_array(
    jsonb_build_object('item_id', (pg_temp.item((select v from t where k = 'A'), 'PARA-500')).id, 'quantity', 450),
    jsonb_build_object('item_id', (pg_temp.item((select v from t where k = 'A'), 'GENTA-80')).id, 'quantity', 40)),
  '00000000-0000-4000-8000-000000001003', '00000000-0000-4000-8000-00000000b001')).id;
select matches((select handover_number from public.pharmacy_handovers where id = (select v from t where k = 'H1')),
               '^BSP', 'bon de sortie BSP');
select is(pg_temp.lot('PARA-L2'), 0, 'FEFO : le lot qui périme en premier est vidé');
select is(pg_temp.lot('PARA-L1'), 2950, 'FEFO : le reste vient du lot suivant');
select is(pg_temp.lot('GENTA-L1'), 20, 'le lot périmé ne sort pas pour les soins');
select is(pg_temp.lot('GENTA-L2'), 160, 'la gentamicine sort du lot valide');
select is((select array_agg(distinct movement_type::text) from public.pharmacy_stock_movements
           where handover_id = (select v from t where k = 'H1')), array['ISSUE_SERVICE'],
          'demande générale : sortie vers le service');
select is((select count(*)::int from public.pharmacy_stock_movements where handover_id = (select v from t where k = 'H1')),
          3, 'un mouvement par lot');
select is((select count(*)::int from public.pharmacy_stock_movements m join public.pharmacy_batches b on b.id = m.batch_id
           where m.handover_id = (select v from t where k = 'H1') and m.unit_cost is not distinct from b.unit_cost), 3,
          'le coût du lot est gardé sur chaque sortie');
select is((select status from public.pharmacy_requests where id = (select v from t where k = 'A')), 'PARTIALLY_SERVED',
          'remise partielle');
select is((select array_agg(quantity_requested || '/' || quantity_authorized || '/' || quantity_served order by line_no)
           from public.pharmacy_request_items where request_id = (select v from t where k = 'A')),
          array['500/500/450', '50/40/40', '10/0/0', '100/0/0'], 'demandé / autorisé / servi');
select is(pg_temp.avail('PARA-500'), 2900::bigint, 'reste réservé : 50 paracétamols');
select is((public.serve_pharmacy_request((select v from t where k = 'A'), '[]', '00000000-0000-4000-8000-000000001003',
                                         '00000000-0000-4000-8000-00000000b001')).id,
          (select v from t where k = 'H1'), 'rejeu de la remise : rien ne sort deux fois');
select is(pg_temp.lot('PARA-L1'), 2950, 'toujours 2950 après le rejeu');
select throws_ok(format($$select public.cancel_pharmacy_request(%L, 'x', %L)$$, (select v from t where k = 'A'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'A'))),
                 '42501', null, 'le pharmacien n''annule pas la demande d''un autre');
select pg_temp.login('1005');
select throws_ok(format($$select public.cancel_pharmacy_request(%L, 'x', %L)$$, (select v from t where k = 'A'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'A'))),
                 '22023', null, 'une remise commencée ne s''annule plus');

-- Clôture du reliquat.
select pg_temp.login('1015');
select throws_ok(format($$select public.close_pharmacy_request(%L, '')$$, (select v from t where k = 'A')),
                 '22023', null, 'clôture avec un motif');
select lives_ok(format($$select public.close_pharmacy_request(%L, 'Le service n''en a plus besoin')$$,
                       (select v from t where k = 'A')), 'le pharmacien clôt le reliquat');
select is(pg_temp.avail('PARA-500'), 2950::bigint, 'la réservation est libérée');
select is(pg_temp.ev_count('pharmacy.request_closed'), 1, 'événement demande close');

-- Demande individualisée servie en totalité : sortie au nom du patient.
select pg_temp.login('1006');
insert into t (k, v) select 'E', (public.submit_pharmacy_request(
  '00000000-0000-4000-8000-000000000101', pg_temp.svc('BLOC'), 'Pansement post-opératoire',
  jsonb_build_array(pg_temp.line('COMP-10', 20)), p_patient_id => (select id from public.patients where last_name = 'ADJOVI'))).id;
select pg_temp.login('1015');
select lives_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'COMP-10')).id, 'quantity', 20)))$$,
                        (select v from t where k = 'E'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'E')),
                        (select v from t where k = 'E')),
                'validation totale');
insert into t (k, v) select 'H2', (public.serve_pharmacy_request((select v from t where k = 'E'), jsonb_build_array(
    jsonb_build_object('item_id', (pg_temp.item((select v from t where k = 'E'), 'COMP-10')).id, 'quantity', 20)),
  '00000000-0000-4000-8000-000000001006')).id;
select is((select array_agg(distinct movement_type::text) from public.pharmacy_stock_movements
           where handover_id = (select v from t where k = 'H2')), array['ISSUE_PATIENT'],
          'demande pour un patient : sortie au nom du patient');
select is((select status from public.pharmacy_requests where id = (select v from t where k = 'E')), 'SERVED',
          'tout l''autorisé est remis');
select throws_ok(format($$select public.close_pharmacy_request(%L, 'x')$$, (select v from t where k = 'E')),
                 '22023', null, 'une demande servie ne se clôt pas');

-- Lot bloqué après la validation : la remise s'arrête (pas d'autre lot).
select pg_temp.login('1005');
insert into t (k, v) select 'F', (pg_temp.submit(jsonb_build_array(pg_temp.line('OCYTO-5', 10)))).id;
select pg_temp.login('1015');
select lives_ok(format($$select public.review_pharmacy_request(%L, 'APPROVE', %L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'OCYTO-5')).id, 'quantity', 10)))$$,
                        (select v from t where k = 'F'),
                        (select updated_at from public.pharmacy_requests where id = (select v from t where k = 'F')),
                        (select v from t where k = 'F')),
                'ocytocine validée');
select lives_ok($$select public.set_pharmacy_batch_status(
                    (select id from public.pharmacy_batches where batch_number = 'OCY-L1'), 'QUARANTINE',
                    'Chaîne du froid rompue', (select updated_at from public.pharmacy_batches where batch_number = 'OCY-L1'))$$,
                'le lot d''ocytocine est mis en quarantaine');
select throws_ok(format($$select public.serve_pharmacy_request(%L, jsonb_build_array(
                     jsonb_build_object('item_id', (pg_temp.item(%L, 'OCYTO-5')).id, 'quantity', 10)),
                     '00000000-0000-4000-8000-000000001005')$$, (select v from t where k = 'F'), (select v from t where k = 'F')),
                 '22023', 'Ligne 1 (Oxytocine 5 UI injectable) : il n''en reste que 0 d''utilisable(s) en stock (unité : ampoule).',
                 'un lot en quarantaine ne sort pas');
select is((select count(*)::int from public.pharmacy_handovers where request_id = (select v from t where k = 'F')), 0,
          'aucune remise enregistrée');

-- Lecture ---------------------------------------------------------------------------------
select pg_temp.login('1002');
select is((select count(*)::int from public.pharmacy_requests), 0, 'l''accueil ne voit aucune demande');
select pg_temp.login('1009');
select ok((select count(*)::int from public.pharmacy_requests) >= 5, 'le directeur financier suit les demandes');
select pg_temp.login('1005');
select is((select count(*)::int from public.pharmacy_handovers), 1, 'le médecin voit la remise de sa demande');
select is((select count(*)::int from public.pharmacy_requests), 2, 'le médecin ne voit que ses demandes');
select pg_temp.login('1014');
select is((select count(*)::int from public.pharmacy_requests), 1,
          'la laborantine ne voit pas les demandes des autres (patients, motifs)');

-- Verrous en base -------------------------------------------------------------------------
reset role;
select throws_ok($$delete from public.pharmacy_requests where id = (select v from t where k = 'A')$$, '22023', null,
                 'une demande ne s''efface pas');
select throws_ok($$delete from public.pharmacy_request_items where request_id = (select v from t where k = 'A')$$,
                 '22023', null, 'une ligne examinée ne s''efface pas');
select throws_ok($$update public.pharmacy_handovers set received_by = handed_by where id = (select v from t where k = 'H1')$$,
                 '22023', null, 'une remise ne se modifie pas');
select throws_ok($$update public.pharmacy_request_items set quantity_served = 0
                   where id = (pg_temp.item((select v from t where k = 'A'), 'PARA-500')).id$$,
                 '22023', 'La quantité servie ne change que par une remise.', 'servi tenu par les remises');
select throws_ok($$update public.pharmacy_request_items set product_id = pg_temp.prod('SRO')
                   where id = (pg_temp.item((select v from t where k = 'E'), 'COMP-10')).id$$,
                 '22023', null, 'le produit d''une ligne ne change pas');
set local role authenticated;
select pg_temp.login('1015');
select throws_ok($$insert into public.pharmacy_requests (organization_id, facility_id, request_number, service_id,
                     requested_by, reason) values ('00000000-0000-4000-8000-000000000001',
                     '00000000-0000-4000-8000-000000000101', 'X', pg_temp.svc('CONS'),
                     '00000000-0000-4000-8000-000000001015', 'x')$$,
                 '42501', null, 'pas d''écriture directe');

select * from finish();
rollback;
