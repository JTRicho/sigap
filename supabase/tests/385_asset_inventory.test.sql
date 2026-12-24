-- Immobilisations 3/3 : inventaire physique, actions sur plusieurs biens, tableau d'une période, créances de cession, factures annulées,
-- rappels de clôture, droits. L'essentiel se passe l'année dernière, pour ne pas dépendre du jour du test.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 4 caisse · 9 DF · 11 comptable · 12 directeur
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
-- Jour de l'année dernière (p_years = 0) ou d'une autre.
create function pg_temp.d(p_month int, p_day int, p_years int default 0) returns date language sql as $$
  select make_date(extract(year from current_date)::int - 1 + p_years, p_month, p_day)
$$;
create function pg_temp.acc(p_number text) returns uuid language sql security definer as $$ select id from public.accounting_accounts where account_number = p_number $$;
create function pg_temp.cat(p_code text) returns uuid language sql security definer as $$ select id from public.asset_categories where code = p_code $$;
create function pg_temp.sup() returns uuid language sql security definer as $$ select id from public.pharmacy_suppliers where name like 'Papeterie%' $$;
create function pg_temp.asset(p_name text) returns public.assets language sql security definer as $$ select a.* from public.assets a where a.name = p_name order by a.asset_number desc limit 1 $$;
create function pg_temp.disposal(p_name text) returns public.asset_disposals language sql security definer as $$
  select d.* from public.asset_disposals d where d.asset_id = (pg_temp.asset(p_name)).id order by d.disposal_number desc limit 1
$$;
create function pg_temp.plan(p_name text) returns public.asset_plans language sql security definer as $$
  select p.* from public.asset_plans p where p.asset_id = (pg_temp.asset(p_name)).id order by p.plan_number desc limit 1
$$;
create function pg_temp.post(p_journal text, p_date date, p_ref text, p_lines text) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  perform pg_temp.login(11);
  select e.id into v_id from public.record_manual_entry(pg_temp.fac(), p_journal, p_date, p_ref, 'Écriture de test',
    (select jsonb_agg(jsonb_build_object('account_id', pg_temp.acc(x[1]), 'debit', case x[2] when 'D' then x[3]::bigint else 0 end,
                                         'credit', case x[2] when 'C' then x[3]::bigint else 0 end))
     from (select string_to_array(btrim(s), ' ') as x from unnest(string_to_array(p_lines, ';')) s) z), null) e;
  perform pg_temp.login(9);
  perform public.decide_manual_entry(v_id, 'POSTED');
  perform pg_temp.login(11);
  return v_id;
end;
$$;
-- Ligne d'achat d'une pièce sur un compte.
create function pg_temp.line(p_ref text, p_account text) returns uuid language sql security definer as $$
  select l.id from public.accounting_entries e join public.accounting_entry_lines l on l.accounting_entry_id = e.id
  where e.document_reference = p_ref and l.account_id = pg_temp.acc(p_account) and l.debit > 0
$$;
create function pg_temp.one(p_name text, p_cat text, p_cost bigint, p_service date, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('name', p_name, 'category_id', pg_temp.cat(p_cat), 'cost', p_cost, 'in_service_date', p_service) || p_more
$$;
create function pg_temp.decide(p_name text, p_decision text default 'ACTIVE', p_reason text default null) returns text language sql as $$
  select status from public.decide_assets(jsonb_build_array(jsonb_build_object('id', (pg_temp.asset(p_name)).id, 'updated_at', (pg_temp.asset(p_name)).updated_at)), p_decision, p_reason)
$$;
create function pg_temp.run() returns text language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.login(11);
  v := public.post_pending_entries(pg_temp.fac());
  return v ->> 'errors';
end;
$$;
-- Amorti par SIGAP entre deux jours.
create function pg_temp.dep(p_name text, p_from date, p_to date) returns bigint language sql security definer as $$
  select coalesce(sum(l.amount), 0)::bigint from public.asset_depreciation_lines l join public.asset_depreciations d on d.id = l.depreciation_id
  where l.asset_id = (pg_temp.asset(p_name)).id and d.depreciated_to between p_from and p_to
$$;
create function pg_temp.entry(p_type text, p_id uuid, p_event text default 'POST') returns text language sql security definer as $$
  select left(e.entry_number, 2) || ' : ' || string_agg(a.account_number || case when l.debit <> 0 then ' D ' || l.debit else ' C ' || l.credit end, ', ' order by l.line_number)
  from public.accounting_entries e join public.accounting_entry_lines l on l.accounting_entry_id = e.id join public.accounting_accounts a on a.id = l.account_id
  where e.source_type = p_type and e.source_id = p_id and e.source_event = p_event group by e.entry_number
$$;
create function pg_temp.bal(p_number text) returns bigint language sql security definer as $$
  select coalesce(sum(l.debit - l.credit), 0)::bigint from public.accounting_entry_lines l join public.accounting_entries e on e.id = l.accounting_entry_id
  where l.account_id = pg_temp.acc(p_number) and e.status = 'POSTED'
$$;
create function pg_temp.gaps() returns bigint language sql as $$ select count(*) from public.asset_account_check(pg_temp.fac()) c where c.difference <> 0 $$;
create function pg_temp.chk(p_code text) returns text language sql as $$
  select c.items || case when c.is_blocking then ' bloque' else ' avertit' end
  from public.accounting_period_checks((select id from public.accounting_periods where pg_temp.d(12, 31) between start_date and end_date)) c where c.code = p_code
$$;
create function pg_temp.ff(p_ref text) returns public.supplier_invoices language sql security definer as $$
  select i.* from public.supplier_invoices i where i.supplier_reference = p_ref order by i.recorded_at desc limit 1
$$;
create function pg_temp.pf(p_notes text) returns public.supplier_payments language sql security definer as $$
  select p.* from public.supplier_payments p where p.notes = p_notes order by p.payment_number desc limit 1
$$;
-- Facture avec bon à payer, datée d'aujourd'hui : une ligne par « désignation montant », TVA 18 %.
create function pg_temp.bill(p_ref text, p_a bigint, p_b bigint) returns void language plpgsql as $$
begin
  perform pg_temp.login(11);
  perform public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup(), p_ref, current_date, (
      select jsonb_agg(jsonb_build_object('description', x.name, 'quantity', 1, 'unit_price', x.price, 'tax_rate', 18))
      from (values ('Autoclave', p_a), ('Consommables', p_b)) x (name, price) where x.price > 0), round((p_a + p_b) * 1.18)::bigint, null, current_date + 10, 0, 0, 'Équipement');
  for i in 1..2 loop
    if (pg_temp.ff(p_ref)).status = 'TO_APPROVE' then
      perform pg_temp.login(case i when 1 then 9 else 12 end);
      perform public.decide_supplier_invoice((pg_temp.ff(p_ref)).id, 'APPROVED', 'Vu', (pg_temp.ff(p_ref)).updated_at, (select issues from public.supplier_invoice_follow_up(array[(pg_temp.ff(p_ref)).id])));
    end if;
  end loop;
  perform pg_temp.login(11);
end;
$$;
create function pg_temp.pay(p_note text, p_ref text, p_amount bigint) returns void language plpgsql as $$
begin
  perform pg_temp.login(11);
  perform public.record_supplier_payment(pg_temp.fac(), pg_temp.sup(), 'TRANSFER', pg_temp.acc('5211'), null, null,
    jsonb_build_array(jsonb_build_object('invoice_id', (pg_temp.ff(p_ref)).id, 'amount', p_amount)), p_note, null);
  for i in 1..2 loop
    if (pg_temp.pf(p_note)).status = 'TO_SIGN' then
      perform pg_temp.login(case i when 1 then 9 else 12 end);
      perform public.sign_supplier_payment((pg_temp.pf(p_note)).id, 'SIGNED');
    end if;
  end loop;
  perform pg_temp.login(11);
  perform public.complete_supplier_payment((pg_temp.pf(p_note)).id, current_date, 'VIR-' || p_note);
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;
create function pg_temp.ids(p_names text[]) returns uuid[] language sql as $$ select array_agg((pg_temp.asset(n)).id order by o) from unnest(p_names) with ordinality x (n, o) $$;
create function pg_temp.vers(p_names text[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('id', (pg_temp.asset(n)).id, 'updated_at', (pg_temp.asset(n)).updated_at) order by o) from unnest(p_names) with ordinality x (n, o)
$$;
create function pg_temp.inv() returns public.asset_inventories language sql security definer as $$ select i.* from public.asset_inventories i order by i.inventory_number desc limit 1 $$;
create function pg_temp.seen(p_name text, p_result text, p_more jsonb default '{}') returns int language sql as $$
  select public.count_assets((pg_temp.inv()).id, jsonb_build_array(jsonb_build_object('asset_id', (pg_temp.asset(p_name)).id, 'result', p_result) || p_more))
$$;
create function pg_temp.svc(p_code text) returns uuid language sql security definer as $$ select id from public.services where code = p_code and facility_id = pg_temp.fac() $$;
create function pg_temp.decide_inv(p_decision text, p_reason text default null) returns text language sql as $$
  select status from public.decide_asset_inventory((pg_temp.inv()).id, p_decision, (pg_temp.inv()).updated_at, p_reason)
$$;
-- Colonnes du tableau pour un bien, ou pour tous.
create function pg_temp.rep(p_from date, p_to date, p_name text default null) returns bigint[] language sql as $$
  select array[sum((x ->> 'cost_start')::bigint), sum((x ->> 'cost_in')::bigint), sum((x ->> 'cost_out')::bigint),
               sum((x ->> 'accumulated_start')::bigint), sum((x ->> 'accumulated_in')::bigint), sum((x ->> 'accumulated_out')::bigint)]::bigint[]
  from jsonb_array_elements(public.asset_period_report(pg_temp.fac(), p_from, p_to) -> 'assets') x where p_name is null or x ->> 'name' = p_name
$$;
create function pg_temp.ychk(p_code text) returns text language sql as $$
  select c.items || case when c.is_blocking then ' bloque' else ' avertit' end || ' ' || c.detail
  from public.fiscal_year_checks((select id from public.fiscal_years where start_date = pg_temp.d(1, 1))) c where c.code = p_code
$$;
create function pg_temp.checks(p_from date, p_to date) returns text language sql security definer as $$
  select string_agg(c.code || ' ' || c.items, ', ' order by c.code) from app.asset_inventory_checks((select organization_id from public.facilities where id = pg_temp.fac()), p_from, p_to) c
$$;
grant execute on all functions in schema pg_temp to authenticated;

delete from public.accounting_entry_template_lines; delete from public.accounting_entry_templates;
delete from public.accounting_periods; delete from public.fiscal_years; delete from public.accounting_settings;
delete from public.accounting_mappings; delete from public.accounting_accounts; delete from public.accounting_journals;
set local role authenticated;
select pg_temp.login(9);
select public.start_accounting(pg_temp.d(1, 1));
select is((select string_agg(a.account_number || ' ' || l.side, ', ' order by l.line_number) from public.accounting_entry_templates t join public.accounting_entry_template_lines l on l.template_id = t.id
           join public.accounting_accounts a on a.id = l.account_id where t.name = 'Encaissement d''un bien vendu'), '5211 DEBIT, 485 CREDIT', 'un modèle pour l''argent d''une vente');
select pg_temp.post('AN', pg_temp.d(1, 1), 'AN-1', '5211 D 60000000; 234 D 10000000; 2834 C 4000000; 103 C 66000000');
select pg_temp.post('BQ', pg_temp.d(3, 10), 'ACH-1', '2411 D 6000000; 213 D 600000; 5211 C 6600000');
select pg_temp.post('BQ', pg_temp.d(5, 20), 'ACH-2', '245 D 12000000; 5211 C 12000000');
select public.register_assets(pg_temp.line('AN-1', '234'), jsonb_build_array(pg_temp.one('Rénovation', 'FITTINGS', 10000000, pg_temp.d(1, 1, -4), jsonb_build_object('acquisition_date', pg_temp.d(1, 1, -4), 'opening_accumulated', 4000000))));
select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(
  pg_temp.one('Échographe', 'MEDICAL', 3600000, pg_temp.d(3, 16), jsonb_build_object('location', 'Salle 2', 'custodian', 'Mme Ahouansou', 'service_id', pg_temp.svc('CONS'))),
  pg_temp.one('Lit A', 'MEDICAL', 1200000, null, '{"location": "Étage 1"}'), pg_temp.one('Lit B', 'MEDICAL', 1200000, null, '{"location": "Étage 1"}')));
select public.register_assets(pg_temp.line('ACH-1', '213'), jsonb_build_array(pg_temp.one('Logiciel', 'SOFTWARE', 600000, pg_temp.d(4, 1))));
select public.register_assets(pg_temp.line('ACH-2', '245'), jsonb_build_array(pg_temp.one('Ambulance', 'VEHICLE', 12000000, pg_temp.d(5, 20))));
select pg_temp.login(9);
select is((select count(*)::int from (select pg_temp.decide(n) from unnest(array['Rénovation', 'Échographe', 'Lit A', 'Lit B', 'Logiciel', 'Ambulance']) n) z), 6, 'six biens au registre');

-- ------------------------------------------------------------------ plusieurs biens à la fois
select throws_ok($$select public.move_assets(pg_temp.vers(array['Lit A']), '{"location": "Étage 2"}', current_date)$$, '42501', null, 'le directeur financier ne déplace pas');
select pg_temp.login(11);
select throws_ok($$select public.move_assets('[]', '{"location": "Étage 2"}', current_date)$$, '22023', null, 'au moins un bien');
select throws_ok($$select public.move_assets(pg_temp.vers(array['Lit A']), '{}', current_date)$$, '22023', null, 'au moins un changement');
select throws_ok($$select public.move_assets(jsonb_build_array(jsonb_build_object('id', (pg_temp.asset('Lit A')).id, 'updated_at', '2020-01-01')), '{"location": "x"}', current_date)$$, '40001', null, 'fiche relue avant');
select throws_ok($$select public.move_assets(jsonb_build_array(jsonb_build_object('id', (pg_temp.asset('Lit A')).id)), '{"location": "x"}', current_date)$$, '40001', null, 'version exigée');
select throws_like($$select public.move_assets(pg_temp.vers(array['Lit A', 'Lit B']), '{"location": "Étage 2"}', current_date + 1)$$, 'IMM-%', 'l''erreur dit quel bien');
select is(public.move_assets(pg_temp.vers(array['Lit A', 'Lit B']), jsonb_build_object('service_id', pg_temp.svc('MATER')), current_date, 'Réorganisation'), 2, 'deux lits déplacés');
select is((select count(*)::int from public.assets a where a.name like 'Lit _' and a.service_id = pg_temp.svc('MATER') and a.location = 'Étage 1'), 2, 'le reste ne change pas');
select is((select custodian from public.assets where name = 'Échographe'), 'Mme Ahouansou', 'ni les autres biens');
select throws_ok($$select public.request_assets_in_service('{}', current_date)$$, '22023', null, 'au moins un bien à mettre en service');
select throws_like($$select public.request_assets_in_service(pg_temp.ids(array['Lit A', 'Ambulance']), current_date)$$, 'IMM-%', 'un bien déjà en service bloque tout');
select is((select count(*)::int from public.asset_plans where status = 'TO_VALIDATE'), 0, 'et rien n''est demandé');
select throws_ok($$select public.move_assets(pg_temp.vers(array['Lit A', 'Lit B']), '{"location": "Étage 1"}', current_date)$$, '22023', null, 'rien ne change : refusé');
select public.move_assets(pg_temp.vers(array['Lit B']), '{"location": "Étage 4"}', current_date);
select is(public.move_assets(pg_temp.vers(array['Lit A', 'Lit B']), '{"location": "Étage 1"}', current_date), 1, 'un bien déjà en place n''arrête pas les autres');
select is(public.request_assets_in_service(pg_temp.ids(array['Lit A', 'Lit B']), pg_temp.d(7, 1)), 2, 'deux mises en service demandées');
select throws_ok($$select public.decide_asset_requests(array[(pg_temp.plan('Lit A')).id], null, true)$$, '42501', null, 'le comptable ne les valide pas');
select pg_temp.login(9);
select throws_ok($$select public.decide_asset_requests(null, null, true)$$, '22023', null, 'au moins une demande');
select throws_ok($$select public.decide_asset_requests(array[(pg_temp.plan('Lit A')).id], null, null)$$, '22023', null, 'une décision');
select throws_ok($$select public.decide_asset_requests(array[(pg_temp.plan('Lit A')).id, (pg_temp.plan('Lit B')).id], null, false)$$, '22023', null, 'un refus s''explique');
select is(public.decide_asset_requests(array[(pg_temp.plan('Lit A')).id, (pg_temp.plan('Lit B')).id], null, true), 2, 'validées ensemble');
select is((pg_temp.asset('Lit B')).in_service_date, pg_temp.d(7, 1), 'le lit est en service');
select pg_temp.run();

-- ------------------------------------------------------------------ inventaire
select pg_temp.login(9);
select is(pg_temp.ychk('ASSET_INVENTORY_MISSING'), '5 avertit ' || (pg_temp.asset('Rénovation')).asset_number, 'la clôture de l''année rappelle l''inventaire, sans le logiciel');
select throws_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date)$$, '42501', null, 'le directeur financier ne compte pas');
select pg_temp.login(4);
select throws_ok($$select public.list_asset_inventories(pg_temp.fac())$$, '42501', null, 'le caissier ne lit pas les inventaires');
select pg_temp.login(11);
select throws_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date + 1)$$, '22023', null, 'pas demain');
select throws_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date - 400)$$, '22023', null, 'ni il y a trop longtemps');
select throws_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date, gen_random_uuid())$$, '22023', null, 'service inconnu');
select throws_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date, pg_temp.svc('BLOC'))$$, '22023', null, 'aucun bien dans ce service');
select ok((public.start_asset_inventory(pg_temp.fac(), current_date, pg_temp.svc('MATER'))).inventory_number like 'IPH-%', 'inventaire d''un service');
select is(jsonb_array_length(public.get_asset_inventory((pg_temp.inv()).id) -> 'lines'), 2, 'ses deux lits');
select throws_ok($$select pg_temp.decide_inv('CANCELLED')$$, '22023', null, 'un abandon s''explique');
select is(pg_temp.decide_inv('CANCELLED', 'Tout compter plutôt'), 'CANCELLED', 'inventaire abandonné');
select lives_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date)$$, 'inventaire général');
select throws_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date)$$, '22023', null, 'un seul à la fois');
select is(jsonb_array_length(public.get_asset_inventory((pg_temp.inv()).id) -> 'lines'), 5, 'cinq biens : le logiciel ne se compte pas');
select throws_ok($$select pg_temp.seen('Logiciel', 'FOUND')$$, '22023', null, 'hors de la liste');
select throws_ok($$select pg_temp.seen('Lit A', 'PEUT-ETRE')$$, '22023', null, 'résultat inconnu');
select throws_ok($$select public.count_assets((pg_temp.inv()).id, '[]')$$, '22023', null, 'au moins un bien');
select throws_ok($$select public.count_assets((pg_temp.inv()).id, '[1]')$$, '22023', null, 'ligne illisible');
select throws_ok($$select pg_temp.seen('Lit A', 'FOUND', jsonb_build_object('service_id', gen_random_uuid()))$$, '22023', null, 'vu dans un service inconnu');
select is(public.count_assets((pg_temp.inv()).id, (select jsonb_agg(jsonb_build_object('asset_id', x, 'result', 'FOUND')) from unnest(pg_temp.ids(array['Rénovation', 'Ambulance', 'Lit A'])) x)), 3, 'trois biens vus à leur place');
select results_eq($$select found_service_id, found_location::text, found_condition::text from public.asset_inventory_lines where inventory_id = (pg_temp.inv()).id and asset_id = (pg_temp.asset('Lit A')).id$$,
  $$select pg_temp.svc('MATER'), 'Étage 1'::text, 'WORKING'::text$$, 'vu sans précision : à sa place');
select throws_like($$select public.submit_asset_inventory((pg_temp.inv()).id)$$, '%2 biens à compter%', 'tout doit être compté');
select pg_temp.seen('Échographe', 'FOUND', '{"location": "Salle 5", "condition": "BROKEN", "note": "écran noir"}');
select pg_temp.seen('Lit A', null);
select is((select result from public.asset_inventory_lines where inventory_id = (pg_temp.inv()).id and asset_id = (pg_temp.asset('Lit A')).id), null, 'un comptage s''efface');
select pg_temp.seen('Lit A', 'FOUND', '{"location": "Étage 3"}');
select pg_temp.seen('Lit B', 'MISSING', '{"note": "personne ne l''a vu"}');
select throws_ok($$select public.add_asset_inventory_extra((pg_temp.inv()).id, ' ')$$, '22023', null, 'un bien sans fiche se décrit');
select is((public.add_asset_inventory_extra((pg_temp.inv()).id, 'Réfrigérateur blanc', 'Couloir')).location::text, 'Couloir', 'bien trouvé sans fiche');
select public.add_asset_inventory_extra((pg_temp.inv()).id, 'Erreur');
select lives_ok($$select public.remove_asset_inventory_extra((select id from public.asset_inventory_extras where description = 'Erreur'))$$, 'effacé');
select throws_ok($$select public.remove_asset_inventory_extra(gen_random_uuid())$$, 'P0002', null, 'bien sans fiche inconnu');
select throws_ok($$select pg_temp.decide_inv('CLOSED')$$, '42501', null, 'le comptable ne valide pas');
select is((public.submit_asset_inventory((pg_temp.inv()).id)).status, 'SUBMITTED', 'comptage terminé');
select throws_ok($$select pg_temp.seen('Lit B', 'FOUND')$$, '22023', null, 'terminé, il ne change plus');
select results_eq($$select total, counted, missing, changed, extras from public.list_asset_inventories(pg_temp.fac()) where status = 'SUBMITTED'$$, $$values (5::bigint, 5::bigint, 1::bigint, 2::bigint, 1::bigint)$$, 'son résumé');
select is(pg_temp.decide_inv('OPEN'), 'OPEN', 'le comptable reprend le comptage');
select public.submit_asset_inventory((pg_temp.inv()).id);
-- Déplacé après le comptage : la fiche garde ce déplacement.
select public.move_assets(pg_temp.vers(array['Lit A']), '{"location": "Réserve"}', current_date);
select pg_temp.login(9);
select throws_ok($$select pg_temp.decide_inv('OPEN')$$, '22023', null, 'le directeur financier explique ce qu''il renvoie');
select throws_ok($$select pg_temp.decide_inv('CANCELLED', 'x')$$, '42501', null, 'il ne l''abandonne pas');
select is(pg_temp.decide_inv('OPEN', 'Cherchez le lit B'), 'OPEN', 'rendu au comptage');
select is(public.get_asset_inventory((pg_temp.inv()).id) ->> 'return_reason', 'Cherchez le lit B', 'le motif se lit');
select throws_ok($$select pg_temp.decide_inv('CLOSED')$$, '22023', null, 'pas de validation pendant le comptage');
select pg_temp.login(11);
select public.submit_asset_inventory((pg_temp.inv()).id);
select pg_temp.login(9);
select throws_ok($$select public.decide_asset_inventory((pg_temp.inv()).id, 'CLOSED', now() - interval '1 day')$$, '40001', null, 'il valide ce qu''il a lu');
select is(pg_temp.decide_inv('CLOSED'), 'CLOSED', 'inventaire validé');
select results_eq($$select location::text, condition::text, custodian::text from public.assets where name = 'Échographe'$$, $$values ('Salle 5'::text, 'BROKEN'::text, 'Mme Ahouansou'::text)$$, 'la fiche suit ce qui a été vu');
select is((select m.note::text from public.asset_movements m where m.asset_id = (pg_temp.asset('Échographe')).id order by m.created_at desc limit 1), 'Inventaire ' || (pg_temp.inv()).inventory_number || ' : écran noir', 'son historique dit pourquoi');
select is((pg_temp.asset('Lit A')).location::text, 'Réserve', 'un déplacement plus récent l''emporte');
select is((pg_temp.asset('Lit B')).status, 'ACTIVE', 'pas trouvé : il reste au registre jusqu''à sa sortie');
select is((pg_temp.asset('Rénovation')).location, null, 'rien ne change pour un bien à sa place');
select throws_ok($$select pg_temp.decide_inv('OPEN', 'x')$$, '22023', null, 'validé, il ne se rouvre pas');
select is((select count(*)::int from public.asset_inventories), 2, 'deux inventaires gardés');

select is((public.asset_last_counts(pg_temp.fac()) -> (pg_temp.asset('Lit B')).id::text) ->> 'result', 'MISSING', 'dernier comptage : pas trouvé');
select is(pg_temp.checks((current_date - interval '3 months')::date, current_date), 'ASSET_NOT_FOUND 1', 'compté pour l''année ; le bien pas trouvé se rappelle');
select is(pg_temp.checks((current_date - interval '1 month')::date, (current_date + interval '11 months')::date), 'ASSET_INVENTORY_MISSING 5, ASSET_NOT_FOUND 1', 'un comptage de début d''année ne vaut pas aussi pour elle');

-- Service par service : le lit B, cherché en maternité, se trouve en consultation ; le comptage suivant n'attend pas le directeur financier.
select pg_temp.login(11);
select public.start_asset_inventory(pg_temp.fac(), current_date, pg_temp.svc('MATER'));
select pg_temp.seen('Lit A', 'FOUND'); select pg_temp.seen('Lit B', 'MISSING');
select public.submit_asset_inventory((pg_temp.inv()).id);
select lives_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date, pg_temp.svc('CONS'))$$, 'un autre service se compte pendant l''attente');
select throws_ok($$select public.decide_asset_inventory(i.id, 'OPEN', i.updated_at) from public.asset_inventories i where i.status = 'SUBMITTED'$$, '22023', null, 'mais un seul comptage à la fois');
select throws_ok($$select pg_temp.seen('Lit B', 'MISSING')$$, '22023', null, 'hors de la liste, seul un bien vu s''ajoute');
select pg_temp.seen('Lit B', 'FOUND', jsonb_build_object('service_id', pg_temp.svc('CONS'), 'location', 'Box 1'));
select is((select count(*)::int from public.asset_inventory_lines where inventory_id = (pg_temp.inv()).id and added), 1, 'le lit s''ajoute à la liste');
select pg_temp.seen('Lit B', null);
select is((select count(*)::int from public.asset_inventory_lines where inventory_id = (pg_temp.inv()).id and added), 0, 'noté par erreur, il en repart');
select pg_temp.seen('Lit B', 'FOUND', jsonb_build_object('service_id', pg_temp.svc('CONS'), 'location', 'Box 1'));
-- L'échographe change de salle pendant le comptage, puis son état seul est noté.
select public.move_assets(pg_temp.vers(array['Échographe']), '{"location": "Salle 7"}', current_date);
select pg_temp.seen('Échographe', 'FOUND', '{"condition": "REPAIR"}');
select public.submit_asset_inventory((pg_temp.inv()).id);
select pg_temp.login(9);
select is(pg_temp.decide_inv('CLOSED'), 'CLOSED', 'consultation validée');
select results_eq($$select service_id, location::text from public.assets where name = 'Lit B'$$, $$select pg_temp.svc('CONS'), 'Box 1'::text$$, 'le lit suit');
select results_eq($$select location::text, condition::text from public.assets where name = 'Échographe'$$, $$values ('Salle 7'::text, 'REPAIR'::text)$$, 'seul ce qui a été vu différent change');
select is((select count(*)::int from public.decide_asset_inventory((select id from public.asset_inventories where status = 'SUBMITTED'), 'CLOSED', (select updated_at from public.asset_inventories where status = 'SUBMITTED'))), 1, 'maternité validée ensuite');
select is((public.asset_last_counts(pg_temp.fac()) -> (pg_temp.asset('Lit B')).id::text) ->> 'result', 'FOUND', 'le lit retrouvé n''est plus à chercher');
select is((public.get_asset_inventory((pg_temp.inv()).id) -> 'lines' -> 0 ->> 'net_value')::bigint, (select net_value from public.asset_disposal_preview((public.get_asset_inventory((pg_temp.inv()).id) -> 'lines' -> 0 ->> 'asset_id')::uuid, current_date)), 'valeur nette au jour de l''inventaire');
select pg_temp.login(11);
select throws_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date, pg_temp.svc('CONS'), true)$$, '22023', null, 'un service, ou aucun');
select public.start_asset_inventory(pg_temp.fac(), current_date, null, true);
select is(jsonb_array_length(public.get_asset_inventory((pg_temp.inv()).id) -> 'lines'), 2, 'biens sans service');
select pg_temp.decide_inv('CANCELLED', 'Essai');
-- Deux inventaires en attente, le plus ancien validé d'abord : ce qui a été vu en dernier l'emporte.
create function pg_temp.close(p_n int) returns text language sql as $$
  select status from public.decide_asset_inventory((select id from public.asset_inventories order by inventory_number desc offset p_n limit 1), 'CLOSED',
                                                   (select updated_at from public.asset_inventories order by inventory_number desc offset p_n limit 1))
$$;
select public.start_asset_inventory(pg_temp.fac(), current_date - 10, pg_temp.svc('MATER'));
select pg_temp.seen('Lit A', 'FOUND', '{"location": "Vieille salle"}');
select public.submit_asset_inventory((pg_temp.inv()).id);
select public.start_asset_inventory(pg_temp.fac(), current_date, pg_temp.svc('MATER'));
select pg_temp.seen('Lit A', 'FOUND', '{"location": "Salle neuve"}');
select public.submit_asset_inventory((pg_temp.inv()).id);
select is((public.get_asset_inventory((select id from public.asset_inventories order by inventory_number desc offset 1 limit 1)) -> 'lines' -> 0 ->> 'skipped')::boolean, true, 'le valideur voit l''écart qui ne sera pas reporté');
select pg_temp.login(9);
select is(pg_temp.close(1), 'CLOSED', 'l''ancien d''abord');
select isnt((pg_temp.asset('Lit A')).location::text, 'Vieille salle', 'une vieille observation n''écrase rien');
select is(pg_temp.close(0), 'CLOSED', 'puis le récent');
select is((pg_temp.asset('Lit A')).location::text, 'Salle neuve', 'la dernière observation l''emporte');
select is((select count(*)::int from public.asset_inventory_lines where skipped), 2, 'les écarts pas reportés sont notés');
select pg_temp.login(11);
-- Un bien qui a changé de service pendant le comptage, puis vu à son ancienne place.
select public.start_asset_inventory(pg_temp.fac(), current_date, pg_temp.svc('MATER'));
select public.move_assets(pg_temp.vers(array['Lit A']), jsonb_build_object('service_id', pg_temp.svc('CONS'), 'location', 'Box 9'), current_date);
select is(public.get_asset_inventory((pg_temp.inv()).id) -> 'lines' -> 0 ->> 'expected_location', 'Box 9', 'pas encore compté : la liste suit la fiche');
select pg_temp.seen('Lit A', 'FOUND', jsonb_build_object('service_id', pg_temp.svc('MATER')));
select public.submit_asset_inventory((pg_temp.inv()).id);
select pg_temp.login(9);
select is(pg_temp.close(0), 'CLOSED', 'validé');
select results_eq($$select service_id, location::text from public.assets where name = 'Lit A'$$, $$select pg_temp.svc('MATER'), null::text$$, 'service et emplacement vont ensemble');
select pg_temp.login(11);
-- Une sortie annulée pendant l'attente : le bien revenu doit être compté.
select public.request_asset_disposal((pg_temp.asset('Lit B')).id, 'SCRAP', current_date, 'Cassé');
select throws_ok($$select public.request_asset_disposal((pg_temp.asset('Lit A')).id, 'DONATION', current_date, 'Don')$$, '22023', null, 'un don dit à qui');
select public.start_asset_inventory(pg_temp.fac(), current_date, pg_temp.svc('CONS'));
select pg_temp.seen('Échographe', 'FOUND');
select pg_temp.login(9);
select public.decide_asset_disposal((pg_temp.disposal('Lit B')).id, 'CONFIRMED');
select pg_temp.login(11);
select public.submit_asset_inventory((pg_temp.inv()).id);
select pg_temp.login(9);
select public.decide_asset_disposal((pg_temp.disposal('Lit B')).id, 'CANCELLED', 'Réparable');
select throws_ok($$select pg_temp.decide_inv('CLOSED')$$, '22023', null, 'pas de validation avec un bien jamais compté');
select pg_temp.login(11);
select pg_temp.decide_inv('CANCELLED', 'Essai');
select pg_temp.login(9);

-- ------------------------------------------------------------------ sorties, et tableau de l'année
select results_eq($$select cost, accumulated, net_value from public.asset_disposal_preview((pg_temp.asset('Ambulance')).id, pg_temp.d(9, 19))$$, $$values (12000000::bigint, 1000000::bigint, 11000000::bigint)$$, 'ce qu''il en reste ce jour-là');
select is_empty($$select 1 from public.asset_disposal_preview((pg_temp.asset('Ambulance')).id, null)$$, 'sans date, rien');
select pg_temp.login(11);
select public.request_asset_disposal((pg_temp.asset('Ambulance')).id, 'SALE', pg_temp.d(9, 19), 'Remplacée', 11500000, 'M. Koffi');
select public.request_asset_disposal((pg_temp.asset('Lit B')).id, 'LOSS', current_date, 'Pas trouvé à l''inventaire');
select pg_temp.login(9);
select throws_ok($$select public.decide_asset_requests(null, array[(pg_temp.disposal('Ambulance')).id, gen_random_uuid()], true)$$, 'P0002', null, 'une demande inconnue bloque tout');
select is(public.decide_asset_requests(null, array[(pg_temp.disposal('Ambulance')).id, (pg_temp.disposal('Lit B')).id], true), 2, 'deux sorties validées ensemble');
select is(pg_temp.run(), '0', 'les sorties passent');
select is(public.asset_sale_receivable(pg_temp.fac()), 11500000::bigint, 'le prix reste à encaisser');
select pg_temp.post('BQ', pg_temp.d(10, 5), 'ENC-1', '5211 D 11000000; 485 C 11000000');
select is(public.asset_sale_receivable(pg_temp.fac()), 500000::bigint, 'puis le reste');
select is(pg_temp.rep(pg_temp.d(1, 1), pg_temp.d(12, 31), 'Ambulance'), array[0, 12000000, 12000000, 0, 1000000, 1000000]::bigint[], 'ambulance : entrée et sortie dans l''année');
select is(pg_temp.rep(pg_temp.d(1, 1), pg_temp.d(12, 31), 'Rénovation'), array[10000000, 0, 0, 4000000, 1000000, 0]::bigint[], 'bien repris : au début de l''année');
select is(pg_temp.rep(pg_temp.d(1, 1), pg_temp.d(12, 31), 'Échographe'), array[0, 3600000, 0, 0, 570000, 0]::bigint[], 'acheté dans l''année');
select is((pg_temp.rep(pg_temp.d(1, 1, 1), pg_temp.d(12, 31, 1), 'Échographe'))[1:4], array[3600000, 0, 0, 570000]::bigint[], 'l''année suivante part de la fin de celle-ci');
select is(pg_temp.rep(pg_temp.d(1, 1, 1), pg_temp.d(12, 31, 1), 'Ambulance'), array[null, null, null, null, null, null]::bigint[], 'un bien sorti avant n''y est plus');
select results_eq($$select x ->> 'name', (x ->> 'price')::bigint - (x ->> 'cost')::bigint + (x ->> 'accumulated')::bigint from jsonb_array_elements(public.asset_period_report(pg_temp.fac(), pg_temp.d(1, 1), pg_temp.d(12, 31)) -> 'disposals') x$$,
  $$values ('Ambulance', 500000::bigint)$$, 'le gain de la vente');
-- Au total, le tableau dit la même chose que la comptabilité.
select is((select r [1] + r [2] - r [3] from pg_temp.rep(pg_temp.d(1, 1), pg_temp.d(12, 31)) r),
          (select sum((x ->> 'balance')::bigint)::bigint from jsonb_array_elements(public.asset_period_report(pg_temp.fac(), pg_temp.d(1, 1), pg_temp.d(12, 31)) -> 'ledger') x where x ->> 'account_number' !~ '^28'), 'valeurs d''achat : égal aux comptes 21 à 24');
select is((select -(r [4] + r [5] - r [6]) from pg_temp.rep(pg_temp.d(1, 1), pg_temp.d(12, 31)) r),
          (select sum((x ->> 'balance')::bigint)::bigint from jsonb_array_elements(public.asset_period_report(pg_temp.fac(), pg_temp.d(1, 1), pg_temp.d(12, 31)) -> 'ledger') x where x ->> 'account_number' ~ '^28'), 'amortissements : égal aux comptes 28');
select throws_ok($$select public.asset_period_report(pg_temp.fac(), current_date, current_date - 1)$$, '22023', null, 'une période dans l''ordre');
select pg_temp.login(9);
select public.decide_asset_disposal((pg_temp.disposal('Ambulance')).id, 'CANCELLED', 'Vente rompue');
select pg_temp.run();
select is((select r [1] + r [2] - r [3] from pg_temp.rep(pg_temp.d(1, 1), current_date, 'Ambulance') r), 12000000::bigint, 'vente annulée : le bien revient dans le tableau');

select is((select sum((x ->> 'price')::bigint)::bigint from jsonb_array_elements(public.asset_period_report(pg_temp.fac(), pg_temp.d(1, 1, 1), pg_temp.d(12, 31, 1)) -> 'disposals') x where x ->> 'name' = 'Ambulance' and (x ->> 'is_reversal')::boolean),
  (select case when e.entry_date > pg_temp.d(12, 31) then -11500000 end::bigint from public.accounting_entries e where e.source_type = 'ASSET_DISPOSAL' and e.source_id = (pg_temp.disposal('Ambulance')).id and e.source_event = 'CANCEL'), 'annulée une année plus tard, la vente y revient en négatif');

-- Vente annulée, puis fiche annulée : le tableau de l'année passée reste celui de la comptabilité, avant comme après une nouvelle fiche.
create function pg_temp.agree(p_from date, p_to date) returns boolean language sql as $$
  select coalesce(sum((g ->> 'balance')::bigint) filter (where g ->> 'account_number' !~ '^28'), 0) = max(r.r [1] + r.r [2] - r.r [3])
     and coalesce(sum((g ->> 'balance')::bigint) filter (where g ->> 'account_number' ~ '^28'), 0) = -max(r.r [4] + r.r [5] - r.r [6])
  from pg_temp.rep(p_from, p_to) r (r), jsonb_array_elements(public.asset_period_report(pg_temp.fac(), p_from, p_to) -> 'ledger') g
$$;
select ok(pg_temp.agree(pg_temp.d(1, 1), pg_temp.d(12, 31)), 'année passée : tableau et comptabilité d''accord');
select pg_temp.login(9);
select public.cancel_asset((pg_temp.asset('Ambulance')).id, 'Mauvais compte');
select pg_temp.run();
select ok(pg_temp.agree(pg_temp.d(1, 1), pg_temp.d(12, 31)), 'encore d''accord, la fiche annulée');
select is((pg_temp.rep(pg_temp.d(1, 1, 1), pg_temp.d(12, 31, 1), 'Ambulance (fiche annulée depuis)'))[1:3], array[12000000, -12000000, 0]::bigint[], 'l''année de l''annulation la retire');
select pg_temp.login(11);
select public.register_assets(pg_temp.line('ACH-2', '245'), jsonb_build_array(pg_temp.one('Ambulance', 'VEHICLE', 12000000, pg_temp.d(5, 20))));
select pg_temp.login(9);
select pg_temp.decide('Ambulance');
select pg_temp.run();
select ok(pg_temp.agree(pg_temp.d(1, 1), pg_temp.d(12, 31)), 'et une fois l''achat inscrit à nouveau, sans double compte');
select pg_temp.login(9);

-- ------------------------------------------------------------------ facture annulée
select pg_temp.bill('EQ-1', 2000000, 0);
select public.post_supplier_invoice((pg_temp.ff('EQ-1')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('2411'), 'amount', 2360000)));
select public.register_assets(pg_temp.line((pg_temp.ff('EQ-1')).invoice_number, '2411'), jsonb_build_array(pg_temp.one('Autoclave', 'MEDICAL', 2360000, null)));
select is_empty($$select 1 from public.asset_cancelled_purchases(pg_temp.fac())$$, 'aucune facture annulée');
select pg_temp.login(9);
select public.cancel_supplier_invoice((pg_temp.ff('EQ-1')).id, 'Facture en double');
select results_eq($$select asset_name, asset_status from public.asset_cancelled_purchases(pg_temp.fac())$$, $$values ('Autoclave'::text, 'TO_VALIDATE'::text)$$, 'facture annulée : sa fiche reste à annuler');
select isnt(pg_temp.run(), '0', 'd''ici là, son annulation ne passe pas en comptabilité');
select pg_temp.login(11);
select public.cancel_asset((pg_temp.asset('Autoclave')).id, 'Facture annulée');
select pg_temp.run();
select is_empty($$select 1 from public.asset_cancelled_purchases(pg_temp.fac())$$, 'fiche annulée : plus de rappel');

-- ------------------------------------------------------------------ droits
select pg_temp.login(4);
select throws_ok($$select public.decide_asset_requests(null, array[(pg_temp.disposal('Ambulance')).id], false, repeat('x', 301))$$, '22023', 'Motif : 300 caractères au plus.', 'un message ne nomme pas un bien à qui ne le voit pas');
select throws_ok($$select public.decide_asset_requests(null, array[(pg_temp.disposal('Ambulance')).id], true)$$, 'P0002', null, 'ni ne décide');
select throws_ok($$select public.asset_last_counts(pg_temp.fac())$$, '42501', null, 'ni ne lit les derniers comptages');
select throws_ok($$select public.start_asset_inventory(pg_temp.fac(), current_date)$$, '42501', null, 'le caissier n''ouvre pas d''inventaire');
select throws_ok($$select public.get_asset_inventory((pg_temp.inv()).id)$$, 'P0002', null, 'ni ne le lit');
select throws_ok($$select pg_temp.seen('Lit A', 'FOUND')$$, 'P0002', null, 'ni n''y compte');
select throws_ok($$select public.submit_asset_inventory((pg_temp.inv()).id)$$, 'P0002', null, 'ni ne le termine');
select throws_ok($$select pg_temp.decide_inv('CLOSED')$$, 'P0002', null, 'ni ne le valide');
select throws_ok($$select public.add_asset_inventory_extra((pg_temp.inv()).id, 'x')$$, 'P0002', null, 'ni n''y ajoute');
select throws_ok($$select public.move_assets(pg_temp.vers(array['Lit A']), '{"location": "x"}', current_date)$$, 'P0002', null, 'ni ne déplace');
select throws_ok($$select public.request_assets_in_service(pg_temp.ids(array['Lit A']), current_date)$$, 'P0002', null, 'ni ne met en service');
select throws_ok($$select public.asset_period_report(pg_temp.fac(), current_date, current_date)$$, '42501', null, 'ni ne lit le tableau');
select throws_ok($$select public.asset_sale_receivable(pg_temp.fac())$$, '42501', null, 'ni les créances');
select throws_ok($$select public.asset_cancelled_purchases(pg_temp.fac())$$, '42501', null, 'ni les factures annulées');
select throws_ok($$select public.asset_disposal_preview((pg_temp.asset('Lit A')).id, current_date)$$, 'P0002', null, 'ni la valeur d''un bien');
select is_empty($$select 1 from public.asset_inventories union all select 1 from public.asset_inventory_lines union all select 1 from public.asset_inventory_extras$$, 'aucune table ne lui est lisible');
select pg_temp.login(12);
select is((select count(*)::int from public.asset_inventories), 9, 'le directeur les lit');
select throws_ok($$select pg_temp.decide_inv('OPEN', 'x')$$, '42501', null, 'mais ne décide pas');
select throws_ok($$update public.asset_inventory_lines set result = 'FOUND'$$, '42501', null, 'aucune écriture directe');
reset role;
select throws_ok($$update public.asset_inventory_lines set note = 'x'$$, '22023', null, 'un inventaire fini ne change plus');
select throws_ok($$delete from public.asset_inventory_extras$$, '22023', null, 'ni ses biens sans fiche');
select throws_ok($$delete from public.asset_inventories$$, '22023', null, 'il ne s''efface pas');
select throws_ok($$update public.asset_inventories set count_date = current_date$$, '22023', null, 'ni ne se modifie');
select is((select count(*)::int from public.accounting_posting_errors), 0, 'aucune erreur de passage');

-- Qui compte ne valide pas, même avec les deux rôles.
insert into public.user_roles select (jsonb_populate_record(ur, jsonb_build_object('id', gen_random_uuid(), 'role_id', (select id from public.roles where code = 'COMPTABLE')))).*
from public.user_roles ur where ur.user_id = '00000000-0000-4000-8000-000000001009' limit 1;
set local role authenticated;
select pg_temp.login(11);
select public.start_asset_inventory(pg_temp.fac(), current_date, pg_temp.svc('CONS'));
select pg_temp.login(9);
select pg_temp.seen('Échographe', 'FOUND');
select pg_temp.login(11);
select public.submit_asset_inventory((pg_temp.inv()).id);
select pg_temp.login(9);
select throws_ok($$select pg_temp.decide_inv('CLOSED')$$, '42501', null, 'qui a compté un bien ne valide pas l''inventaire');

select * from finish();
rollback;
