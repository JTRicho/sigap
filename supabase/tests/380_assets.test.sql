-- Immobilisations : inscription depuis l'écriture d'achat, validation, amortissements automatiques, révision, mise en service,
-- déplacements, sorties, annulations, factures dues sur 481, lectures, droits. L'essentiel se passe l'année dernière, pour ne
-- pas dépendre du jour du test.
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

-- ------------------------------------------------------------------ calcul seul
select is(app.day_rank('2025-02-28') - app.day_rank('2025-02-01') + 1, 30, 'février compte 30 jours');
select is(app.day_rank('2025-01-31') - app.day_rank('2025-01-30'), 0, 'le 30 et le 31 comptent pour un');
select is(app.day_rank('2028-02-29') - app.day_rank('2028-02-28'), 2, 'une année bissextile aussi : le 29 est le 30e jour');
select is((select array_agg(app.plan_depreciation(row(null, null, null, null, 1, 'LINEAR', 36, 0, '2025-03-16', 0, 1000, 1080, null, 'ACTIVE', null, null, null, null, now(), null, now(), null)::public.asset_plans, d::date))
           from unnest(array['2025-03-15', '2025-03-31', '2025-12-31', '2027-12-31', '2028-03-14', '2028-03-15', '2040-01-01']) d),
          array[0, 14, 264, 931, 999, 1000, 1000]::bigint[], 'linéaire : au jour près, et jamais plus que la valeur');
select is((select array_agg(app.plan_depreciation(row(null, null, null, null, 1, 'DECLINING', 48, 0, '2025-05-01', 0, 12000000, 1440, null, 'ACTIVE', null, null, null, null, now(), null, now(), null)::public.asset_plans, d::date))
           from unnest(array['2025-04-30', '2025-05-31', '2025-12-31', '2026-12-31', '2027-12-31', '2028-12-31', '2029-04-30']) d),
          array[0, 375000, 3000000, 6375000, 8785714, 11196429, 12000000]::bigint[], 'dégressif : taux × 1,5, puis linéaire sur la fin');
select is(app.plans_accumulated(array[
    row(null, null, null, null, 1, 'LINEAR', 60, 0, '2025-03-01', 0, 6000000, 1800, null, 'ACTIVE', null, null, null, null, now(), null, now(), null)::public.asset_plans,
    row(null, null, null, null, 2, 'LINEAR', 30, 0, '2026-12-01', 2100000, 3900000, 900, null, 'ACTIVE', null, null, null, null, now(), null, now(), null)::public.asset_plans,
    row(null, null, null, null, 3, 'LINEAR', 100, 0, '2026-10-16', 1950000, 4050000, 3000, null, 'ACTIVE', null, null, null, null, now(), null, now(), null)::public.asset_plans],
  0, '2026-12-31'), 2051250::bigint, 'la dernière révision décidée l''emporte, même si elle commence avant la précédente');
select is(app.plan_depreciation(row(null, null, null, null, 1, 'DECLINING', 60, 0, '2025-01-01', 0, 1000000, 1800, null, 'ACTIVE', null, null, null, null, now(), null, now(), null)::public.asset_plans, '2025-12-31'),
          400000::bigint, 'coefficient 2 sur 5 ans');
select is(app.plan_depreciation(row(null, null, null, null, 1, 'DECLINING', 120, 0, '2025-01-01', 0, 1000000, 3600, null, 'ACTIVE', null, null, null, null, now(), null, now(), null)::public.asset_plans, '2025-12-31'),
          250000::bigint, 'coefficient 2,5 sur 10 ans');

-- ------------------------------------------------------------------ installation
delete from public.accounting_entry_template_lines; delete from public.accounting_entry_templates;
delete from public.accounting_periods; delete from public.fiscal_years; delete from public.accounting_settings;
delete from public.accounting_mappings; delete from public.accounting_accounts; delete from public.accounting_journals;
select is((select count(*)::int from public.asset_categories), 0, 'sans plan comptable, pas de familles');
set local role authenticated;
select pg_temp.login(9);
select lives_ok($$select public.start_accounting(pg_temp.d(1, 1))$$, 'départ au 1er janvier de l''année dernière');
select is((select count(*)::int from public.asset_categories), 9, 'neuf familles prêtes');
select results_eq($$select account_number::text, allows_posting from public.accounting_accounts where account_number ~ '^28.' order by 1$$,
  $$values ('281', false), ('2813', true), ('283', false), ('2831', true), ('2834', true), ('284', false), ('2841', true), ('2844', true), ('2845', true)$$, 'un compte d''amortissement par sorte de bien');
select is((select auxiliary_type::text from public.accounting_accounts where account_number = '481'), 'SUPPLIER', '481 suit chaque fournisseur');
select is((select count(*)::int from public.accounting_usages() u where u.code in ('ASSET_SUPPLIERS', 'VAT_ASSETS', 'DEPRECIATION', 'DISPOSAL_VALUE', 'DISPOSAL_PROCEEDS', 'DISPOSAL_RECEIVABLE') and u.account_id is not null), 6, 'les usages ont leur compte');
select is((select is_active from public.accounting_entry_templates where name = 'Amortissement du matériel'), false, 'le modèle manuel d''amortissement est retiré');

-- ------------------------------------------------------------------ inscription
select pg_temp.post('AN', pg_temp.d(1, 1), 'AN-1', '5211 D 60000000; 234 D 10000000; 2834 C 4000000; 103 C 66000000');
select pg_temp.post('BQ', pg_temp.d(3, 10), 'ACH-1', '2411 D 6000000; 5211 C 6000000');
select pg_temp.post('BQ', pg_temp.d(5, 20), 'ACH-2', '245 D 12000000; 5211 C 12000000');
select pg_temp.post('BQ', pg_temp.d(6, 1), 'ACH-3', '22 D 5000000; 2442 D 90000; 5211 C 5090000');
select results_eq($$select document_reference, account_number, is_opening, remaining_amount from public.assets_to_register(pg_temp.fac())$$,
  $$values ('AN-1'::text, '234'::text, true, 10000000::bigint), ('ACH-1', '2411', false, 6000000), ('ACH-2', '245', false, 12000000), ('ACH-3', '22', false, 5000000), ('ACH-3', '2442', false, 90000)$$, 'les achats attendent leur fiche');
select is(pg_temp.chk('ASSETS_TO_REGISTER'), '5 avertit', 'la clôture le rappelle');
select throws_ok($$select public.register_assets(gen_random_uuid(), '[]')$$, 'P0002', null, 'ligne inconnue');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), '[]')$$, '22023', null, 'au moins une fiche');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), '[1]')$$, '22023', null, 'fiche illisible');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one(' ', 'MEDICAL', 100, null)))$$, '22023', 'Donnez un nom à ce bien.', 'un nom');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', null, null)))$$, '22023', null, 'une valeur');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null, '{"cost": "cent"}')))$$, '22023', null, 'une valeur en chiffres');
select throws_like($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'VEHICLE', 100, null)))$$, '%n''est pas celle du compte 2411%', 'la famille suit le compte de l''achat');
select throws_like($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 6000001, null)))$$, '%mais l''écriture n''en porte que%', 'pas plus que l''achat');
select throws_like($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null), pg_temp.one('Y', 'MEDICAL', 100, pg_temp.d(3, 9))))$$, 'Fiche 2 : La mise en service%', 'l''erreur dit quelle fiche ; pas en service avant l''achat');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, current_date + 1)))$$, '22023', null, 'ni demain');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null, '{"in_service_date": "2025-02-30"}')))$$, '22023', null, 'date qui n''existe pas');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null, '{"life_months": 0}')))$$, '22023', null, 'durée nulle');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null, '{"life_months": 24, "method": "DECLINING"}')))$$, '22023', null, 'pas de dégressif sous 3 ans');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null, '{"residual_value": 101}')))$$, '22023', null, 'valeur en fin de vie trop forte');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null, '{"opening_accumulated": 10}')))$$, '22023', null, 'amortissement déjà passé sans date');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null, jsonb_build_object('service_id', gen_random_uuid()))))$$, '22023', null, 'service inconnu');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null, '{"funding": "TROC"}')))$$, '22023', null, 'financement inconnu');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-3', '22'), jsonb_build_array(pg_temp.one('X', 'LAND', 100, null, '{"method": "LINEAR", "life_months": 12}')))$$, '22023', null, 'un terrain ne s''amortit pas');
select is((select count(*)::int from public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(
    pg_temp.one('Échographe', 'MEDICAL', 3600000, pg_temp.d(3, 16), '{"tag": "MED-001", "brand": "Sonda", "location": "Salle 2"}'),
    pg_temp.one('Lits', 'MEDICAL', 2000000, null, '{"tag": "MED-002"}')), '00000000-0000-4000-8000-00000000bbbb')), 2, 'deux fiches d''un même achat');
select is((select count(*)::int from public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(
    pg_temp.one('Échographe', 'MEDICAL', 3600000, pg_temp.d(3, 16), '{"tag": "MED-001", "brand": "Sonda", "location": "Salle 2"}'),
    pg_temp.one('Lits', 'MEDICAL', 2000000, null, '{"tag": "MED-002"}')), '00000000-0000-4000-8000-00000000bbbb')), 2, 'un double clic rend les mêmes');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('Lits', 'MEDICAL', 1, null)), '00000000-0000-4000-8000-00000000bbbb')$$, '22023', null, 'pas avec un autre contenu');
select is((select count(*)::int from public.assets), 2, 'pas de doublon');
select ok((pg_temp.asset('Échographe')).asset_number like 'IMM-%', 'chaque fiche a son numéro');
select is((pg_temp.asset('Échographe')).life_months, 60::smallint, 'durée proposée par la famille');
select is((pg_temp.asset('Échographe')).acquisition_date, pg_temp.d(3, 10), 'date d''achat de la pièce');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-1', '2411'), jsonb_build_array(pg_temp.one('X', 'MEDICAL', 100, null, '{"tag": "med-001"}')))$$, '23505', null, 'un code ne sert qu''une fois');
select is((select remaining_amount from public.assets_to_register(pg_temp.fac()) where document_reference = 'ACH-1'), 400000::bigint, 'le reste de l''achat attend encore');
select lives_ok($$select public.register_assets(pg_temp.line('ACH-2', '245'), jsonb_build_array(pg_temp.one('Ambulance', 'VEHICLE', 12000000, pg_temp.d(5, 20), '{"method": "DECLINING"}')))$$, 'véhicule en dégressif');
select throws_ok($$select public.register_assets(pg_temp.line('AN-1', '234'), jsonb_build_array(pg_temp.one('Rénovation', 'FITTINGS', 10000000, pg_temp.d(1, 1, -4), jsonb_build_object('acquisition_date', pg_temp.d(1, 1, -4), 'opening_accumulated', 4000000, 'opening_date', pg_temp.d(1, 15)))))$$, '22023', null, 'l''amortissement déjà passé s''arrête à une fin de mois');
select throws_ok($$select public.register_assets(pg_temp.line('AN-1', '234'), jsonb_build_array(pg_temp.one('Rénovation', 'FITTINGS', 10000000, pg_temp.d(1, 1, -4), jsonb_build_object('acquisition_date', pg_temp.d(1, 1, -4), 'opening_accumulated', 4000000, 'life_months', 48))))$$, '22023', null, 'durée finie avec un reste à amortir');
select lives_ok($$select public.register_assets(pg_temp.line('AN-1', '234'), jsonb_build_array(pg_temp.one('Rénovation', 'FITTINGS', 10000000, pg_temp.d(1, 1, -4), jsonb_build_object('acquisition_date', pg_temp.d(1, 1, -4), 'opening_accumulated', 4000000))))$$, 'bien repris du départ');
select is((pg_temp.asset('Rénovation')).opening_date, pg_temp.d(12, 31, -1), 'amorti jusqu''à la veille du départ');
select lives_ok($$select public.register_assets(pg_temp.line('ACH-3', '22'), jsonb_build_array(pg_temp.one('Parcelle', 'LAND', 5000000, pg_temp.d(6, 1))))$$, 'terrain');
select is((pg_temp.asset('Parcelle')).method, 'NONE', 'il ne s''amortit pas');
select throws_ok($$select public.ignore_asset_line(gen_random_uuid(), 'x')$$, 'P0002', null, 'ligne inconnue');
select lives_ok($$select public.ignore_asset_line(pg_temp.line('ACH-3', '2442'), 'Déjà reclassé')$$, 'un achat laissé de côté');
select is((select count(*)::int from public.assets_to_register(pg_temp.fac())), 1, 'il quitte la liste');
select is(pg_temp.chk('ASSET_ACCOUNT_GAP'), '1 avertit', 'mais la clôture signale l''écart tant que l''achat n''est pas reclassé');
select is((select ignored_reason from public.assets_to_register(pg_temp.fac(), true) where account_number = '2442'), 'Déjà reclassé', 'mais se retrouve');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-3', '2442'), jsonb_build_array(pg_temp.one('PC', 'COMPUTER', 90000, null)))$$, '22023', null, 'laissé de côté, il ne s''inscrit pas');
select lives_ok($$select public.ignore_asset_line(pg_temp.line('ACH-3', '2442'), null)$$, 'il revient dans la liste');

-- ------------------------------------------------------------------ correction et validation
select throws_ok($$select pg_temp.decide('Échographe')$$, '42501', null, 'le comptable ne valide pas');
select throws_ok($$select public.update_asset((pg_temp.asset('Lits')).id, pg_temp.one('Lits', 'MEDICAL', 2400000, null), now() - interval '1 day')$$, '40001', null, 'fiche relue avant correction');
select throws_ok($$select public.update_asset((pg_temp.asset('Lits')).id, pg_temp.one('Lits', 'MEDICAL', 2400001, null), (pg_temp.asset('Lits')).updated_at)$$, '22023', null, 'corrigée, elle ne dépasse pas l''achat');
select is((public.update_asset((pg_temp.asset('Lits')).id, pg_temp.one('Lits', 'MEDICAL', 2400000, null, '{"location": "Étage 1"}'), (pg_temp.asset('Lits')).updated_at)).cost, 2400000::bigint, 'fiche corrigée');
select is((select count(*)::int from public.asset_movements m where m.asset_id = (pg_temp.asset('Lits')).id), 2, 'son emplacement est dans l''historique');
select results_eq($$select extract(year from start_date)::int - extract(year from current_date)::int, depreciation, booked from public.asset_schedule((pg_temp.asset('Échographe')).id)$$,
  $$values (-1, 570000::bigint, 0::bigint), (0, 720000, 0), (1, 720000, 0), (2, 720000, 0), (3, 720000, 0), (4, 150000, 0)$$, 'le tableau se lit avant la validation');
select is(pg_temp.run(), '0', 'premier passage');
select is((select count(*)::int from public.asset_depreciations), 0, 'rien ne s''amortit avant la validation');
select pg_temp.login(9);
select is(pg_temp.chk('ASSETS_TO_VALIDATE'), '5 avertit', 'la clôture rappelle les fiches à valider');
select throws_ok($$select public.decide_assets('[]', 'ACTIVE')$$, '22023', null, 'au moins une fiche');
select throws_ok($$select pg_temp.decide('Lits', 'PEUT-ETRE')$$, '22023', null, 'décision inconnue');
select throws_ok($$select pg_temp.decide('Lits', 'REFUSED')$$, '22023', null, 'un refus s''explique');
select throws_ok($$select public.decide_assets(jsonb_build_array(jsonb_build_object('id', (pg_temp.asset('Lits')).id, 'updated_at', '2020-01-01')), 'ACTIVE')$$, '40001', null, 'il valide ce qu''il a lu');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-3', '2442'), jsonb_build_array(pg_temp.one('PC', 'COMPUTER', 90000, null)))$$, '42501', null, 'le directeur financier ne remplit pas');
select is(pg_temp.decide('Lits', 'REFUSED', 'Combien de lits ?'), 'REFUSED', 'fiche refusée');
select is((select count(*)::int from (select pg_temp.decide(n) from unnest(array['Échographe', 'Ambulance', 'Rénovation', 'Parcelle']) n) z), 4, 'fiches validées');
select throws_ok($$select pg_temp.decide('Ambulance')$$, '22023', null, 'une seule fois');
select throws_ok($$select public.decide_assets(jsonb_build_array(jsonb_build_object('id', (pg_temp.asset('Lits')).id, 'updated_at', 'zz')), 'ACTIVE')$$, '22023', null, 'refusée, elle attend sa correction');
select pg_temp.login(11);
select is((public.update_asset((pg_temp.asset('Lits')).id, pg_temp.one('Lits', 'MEDICAL', 2400000, null, '{"location": "Étage 1"}'), (pg_temp.asset('Lits')).updated_at)).status, 'TO_VALIDATE', 'corrigée, elle repart');
select is((public.update_asset((pg_temp.asset('Échographe')).id, pg_temp.one('Échographe', 'MEDICAL', 1, null, '{"tag": "MED-001", "serial_number": "SN-9"}'), (pg_temp.asset('Échographe')).updated_at)).cost, 3600000::bigint, 'validée, seule la description change');
select pg_temp.login(9);
select is(pg_temp.decide('Lits'), 'ACTIVE', 'les lits sont validés, pas encore en service');

-- ------------------------------------------------------------------ dotations
select is(pg_temp.run(), '0', 'les amortissements passent');
select is(pg_temp.dep('Échographe', pg_temp.d(3, 1), pg_temp.d(3, 31)), 30000::bigint, 'mars : 15 jours');
select is(pg_temp.dep('Échographe', pg_temp.d(4, 1), pg_temp.d(4, 30)), 60000::bigint, 'avril : un mois');
select is(pg_temp.dep('Échographe', pg_temp.d(1, 1), pg_temp.d(12, 31)), 570000::bigint, 'année : 285 jours');
select is(pg_temp.dep('Ambulance', pg_temp.d(5, 1), pg_temp.d(5, 31)), 375000::bigint, 'dégressif : mai en entier');
select is(pg_temp.dep('Ambulance', pg_temp.d(1, 1), pg_temp.d(12, 31)), 3000000::bigint, 'dégressif : huit mois');
select is(pg_temp.dep('Rénovation', pg_temp.d(1, 1), pg_temp.d(12, 31)), 1000000::bigint, 'bien repris : la suite de son amortissement');
select is(pg_temp.dep('Lits', pg_temp.d(1, 1), current_date), 0::bigint, 'pas en service : rien');
select is(pg_temp.dep('Parcelle', pg_temp.d(1, 1), current_date), 0::bigint, 'terrain : rien');
select is((select pg_temp.entry('DEPRECIATION', id) from public.asset_depreciations where depreciated_to = pg_temp.d(5, 31)), 'OD : 681 D 518334, 2834 C 83334, 2841 C 60000, 2845 C 375000', 'une écriture par mois, un compte par sorte de bien');
select is((select e.entry_date from public.accounting_entries e join public.asset_depreciations d on d.id = e.source_id where d.depreciated_to = pg_temp.d(5, 31)), pg_temp.d(5, 31), 'datée de la fin du mois');
select is(pg_temp.gaps(), 1::bigint, 'le registre suit la comptabilité, sauf l''ordinateur pas inscrit');
select is(pg_temp.run(), '0', 'second passage');
select is(pg_temp.dep('Échographe', pg_temp.d(1, 1), pg_temp.d(12, 31)), 570000::bigint, 'rien en double');
select is((select accumulated from public.list_assets(pg_temp.fac(), null, (pg_temp.asset('Échographe')).id)), pg_temp.dep('Échographe', pg_temp.d(1, 1), current_date), 'le registre montre l''amortissement passé');
select is((select net_value from public.list_assets(pg_temp.fac(), null, (pg_temp.asset('Parcelle')).id)), 5000000::bigint, 'et la valeur nette');
select throws_ok($$select public.request_entry_reversal((select accounting_entry_id from public.accounting_entry_lines where id = pg_temp.line('ACH-1', '2411')), current_date, 'erreur');
  select pg_temp.login(9); select public.decide_manual_entry((select id from public.accounting_entries where status = 'TO_VALIDATE'), 'POSTED')$$, '22023', null, 'un achat qui a sa fiche ne se contre-passe pas');

-- ------------------------------------------------------------------ mise en service, mois clos
select pg_temp.login(9);
select lives_ok($$select public.close_accounting_period(p.id) from (select id from public.accounting_periods where start_date < pg_temp.d(8, 1) order by start_date) p$$, 'janvier à juillet clos');
select pg_temp.login(11);
select throws_ok($$select public.request_asset_in_service((pg_temp.asset('Lits')).id, pg_temp.d(3, 1))$$, '22023', null, 'pas avant l''achat');
select throws_ok($$select public.request_asset_in_service((pg_temp.asset('Échographe')).id, pg_temp.d(7, 1))$$, '22023', null, 'une seule fois');
select is((public.request_asset_in_service((pg_temp.asset('Lits')).id, pg_temp.d(7, 1))).in_service_date, null, 'mise en service demandée');
select throws_ok($$select public.request_asset_in_service((pg_temp.asset('Lits')).id, pg_temp.d(7, 1))$$, '22023', null, 'une demande à la fois');
select throws_ok($$select public.decide_asset_plan((pg_temp.plan('Lits')).id, 'ACTIVE')$$, '42501', null, 'le comptable ne la valide pas');
select pg_temp.login(9);
select is((public.decide_asset_plan((pg_temp.plan('Lits')).id, 'REFUSED', 'Quelle date ?')).status, 'REFUSED', 'refusée');
select pg_temp.login(11);
select public.request_asset_in_service((pg_temp.asset('Lits')).id, pg_temp.d(7, 1));
select pg_temp.login(9);
select is((public.decide_asset_plan((pg_temp.plan('Lits')).id, 'ACTIVE')).duration_days, 1800, 'validée');
select is((pg_temp.asset('Lits')).in_service_date, pg_temp.d(7, 1), 'lits en service le 1er juillet');
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.dep('Lits', pg_temp.d(1, 1), pg_temp.d(7, 31)), 0::bigint, 'juillet est clos');
select is(pg_temp.dep('Lits', pg_temp.d(8, 1), pg_temp.d(8, 31)), 80000::bigint, 'août rattrape juillet');
select is(pg_temp.dep('Lits', pg_temp.d(1, 1), pg_temp.d(12, 31)), 240000::bigint, 'l''année est juste');

-- ------------------------------------------------------------------ déplacements
select throws_ok($$select public.move_asset((pg_temp.asset('Lits')).id, '{"location": "Étage 1"}', current_date, null, (pg_temp.asset('Lits')).updated_at)$$, '22023', null, 'rien n''a changé');
select throws_ok($$select public.move_asset((pg_temp.asset('Lits')).id, '{"location": "Étage 2"}', current_date + 1, null, (pg_temp.asset('Lits')).updated_at)$$, '22023', null, 'pas demain');
select throws_ok($$select public.move_asset((pg_temp.asset('Lits')).id, '{"location": "Étage 2"}', pg_temp.d(1, 1), null, (pg_temp.asset('Lits')).updated_at)$$, '22023', null, 'ni avant le dernier changement');
select throws_ok($$select public.move_asset((pg_temp.asset('Lits')).id, '{"location": "Étage 2"}', current_date, null, now() - interval '1 day')$$, '40001', null, 'fiche relue');
select is((public.move_asset((pg_temp.asset('Lits')).id, '{"location": "Étage 2", "condition": "BROKEN", "custodian": "Major"}', current_date, 'Pied cassé', (pg_temp.asset('Lits')).updated_at)).condition, 'BROKEN', 'déplacé, en panne');
select is((select count(*)::int from public.asset_movements m where m.asset_id = (pg_temp.asset('Lits')).id), 3, 'l''historique garde tout');

-- ------------------------------------------------------------------ révision
select throws_ok($$select public.request_asset_revision((pg_temp.asset('Parcelle')).id, 'LINEAR', 12, 0, 'x')$$, '22023', null, 'un terrain ne se révise pas');
select throws_ok($$select public.request_asset_revision((pg_temp.asset('Échographe')).id, 'LINEAR', 0, 0, 'x')$$, '22023', null, 'durée restante nulle');
select throws_ok($$select public.request_asset_revision((pg_temp.asset('Échographe')).id, 'LINEAR', 12, 3600000, 'x')$$, '22023', null, 'valeur en fin de vie trop forte');
select throws_ok($$select public.request_asset_revision((pg_temp.asset('Échographe')).id, 'LINEAR', 12, 0, ' ')$$, '22023', null, 'une raison');
select is((public.request_asset_revision((pg_temp.asset('Échographe')).id, 'LINEAR', 100, 100000, 'Bon état')).status, 'TO_VALIDATE', 'révision demandée');
select throws_ok($$select public.request_asset_revision((pg_temp.asset('Échographe')).id, 'LINEAR', 12, 0, 'x')$$, '22023', null, 'une à la fois');
select throws_ok($$select public.request_asset_disposal((pg_temp.asset('Échographe')).id, 'SCRAP', current_date, 'x')$$, '22023', null, 'pas de sortie pendant une révision');
select throws_ok($$select public.decide_asset_plan((pg_temp.plan('Échographe')).id, 'ACTIVE')$$, '42501', null, 'le comptable ne la valide pas');
select is((public.decide_asset_plan((pg_temp.plan('Échographe')).id, 'CANCELLED', 'Trop tôt')).status, 'CANCELLED', 'il peut la retirer');
select public.request_asset_revision((pg_temp.asset('Échographe')).id, 'LINEAR', 100, 100000, 'Bon état');
select pg_temp.login(9);
select is((select has_pending_plan from public.list_assets(pg_temp.fac(), null, (pg_temp.asset('Échographe')).id)), true, 'le registre la montre');
select is((public.decide_asset_plan((pg_temp.plan('Échographe')).id, 'ACTIVE')).from_date, date_trunc('month', current_date)::date, 'elle vaut à partir de ce mois');
select is((pg_temp.plan('Échographe')).depreciable_amount, 3600000 - 100000 - (select accumulated from public.list_assets(pg_temp.fac(), null, (pg_temp.asset('Échographe')).id)), 'le reste à amortir, moins la valeur en fin de vie');
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.dep('Échographe', pg_temp.d(1, 1), pg_temp.d(12, 31)), 570000::bigint, 'le passé ne bouge pas');
select is((select closing_net from public.asset_schedule((pg_temp.asset('Échographe')).id) order by start_date desc limit 1), 100000::bigint, 'le tableau finit à la valeur en fin de vie');
select is((select sum(depreciation)::bigint from public.asset_schedule((pg_temp.asset('Échographe')).id, extract(year from current_date)::int - 1)), 570000::bigint, 'mois par mois aussi');

-- ------------------------------------------------------------------ sortie
select pg_temp.login(11);
select throws_ok($$select public.request_asset_disposal((pg_temp.asset('Ambulance')).id, 'TROC', current_date, 'x')$$, '22023', null, 'sortie inconnue');
select throws_ok($$select public.request_asset_disposal((pg_temp.asset('Ambulance')).id, 'SALE', pg_temp.d(9, 15), 'x')$$, '22023', null, 'une vente a un prix');
select throws_ok($$select public.request_asset_disposal((pg_temp.asset('Ambulance')).id, 'SALE', pg_temp.d(9, 15), 'x', 100)$$, '22023', null, 'et un acheteur');
select throws_ok($$select public.request_asset_disposal((pg_temp.asset('Ambulance')).id, 'SCRAP', pg_temp.d(9, 15), 'x', 100)$$, '22023', null, 'un rebut n''a pas de prix');
select throws_ok($$select public.request_asset_disposal((pg_temp.asset('Ambulance')).id, 'SCRAP', current_date + 1, 'x')$$, '22023', null, 'pas demain');
select throws_ok($$select public.request_asset_disposal((pg_temp.asset('Ambulance')).id, 'SCRAP', pg_temp.d(5, 19), 'x')$$, '22023', null, 'ni avant sa mise en service');
select ok((public.request_asset_disposal((pg_temp.asset('Ambulance')).id, 'SALE', pg_temp.d(9, 15), 'Trop chère', 10000000, 'M. Koffi')).disposal_number like 'SIM-%', 'vente demandée');
select throws_ok($$select public.request_asset_disposal((pg_temp.asset('Ambulance')).id, 'SCRAP', current_date, 'x')$$, '22023', null, 'une à la fois');
select is(pg_temp.chk('ASSET_CHANGES_TO_VALIDATE'), '1 avertit', 'la clôture la rappelle');
select throws_ok($$select public.decide_asset_disposal((pg_temp.disposal('Ambulance')).id, 'CONFIRMED')$$, '42501', null, 'le comptable ne la valide pas');
select pg_temp.login(9);
select throws_ok($$select public.cancel_asset((pg_temp.asset('Ambulance')).id, 'x')$$, '22023', null, 'la fiche attend la décision sur sa sortie');
select is((public.decide_asset_disposal((pg_temp.disposal('Ambulance')).id, 'CONFIRMED')).accumulated, 1687500::bigint, 'vendue : amortie de mai au 15 septembre');
select is((pg_temp.asset('Ambulance')).status, 'DISPOSED', 'elle quitte le registre');
select is(pg_temp.run(), '0', 'la sortie passe');
select is(pg_temp.dep('Ambulance', pg_temp.d(1, 1), current_date), 1687500::bigint, 'ce qui était amorti en trop est repris');
select is(pg_temp.entry('ASSET_DISPOSAL', (pg_temp.disposal('Ambulance')).id), 'OD : 2845 D 1687500, 81 D 10312500, 245 C 12000000, 485 D 10000000, 82 C 10000000', 'sortie à la valeur nette, prix à part');
select is(pg_temp.bal('245') + pg_temp.bal('2845'), 0::bigint, 'ses comptes sont à zéro');
select is((select closing_net from public.asset_schedule((pg_temp.asset('Ambulance')).id) order by start_date desc limit 1), 10312500::bigint, 'le tableau s''arrête à la sortie');
select is(pg_temp.gaps(), 1::bigint, 'registre et comptabilité d''accord');
select pg_temp.login(11);
select throws_ok($$select public.decide_asset_disposal((pg_temp.disposal('Ambulance')).id, 'CANCELLED', 'x')$$, '42501', null, 'validée, le comptable ne l''annule plus');
select pg_temp.login(9);
select throws_ok($$select public.decide_asset_disposal((pg_temp.disposal('Ambulance')).id, 'CANCELLED')$$, '22023', null, 'une annulation s''explique');
select is((public.decide_asset_disposal((pg_temp.disposal('Ambulance')).id, 'CANCELLED', 'Vente rompue')).status, 'CANCELLED', 'vente annulée');
select is((pg_temp.asset('Ambulance')).status, 'ACTIVE', 'elle revient');
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.entry('ASSET_DISPOSAL', (pg_temp.disposal('Ambulance')).id, 'CANCEL') is not null, true, 'la sortie est annulée en comptabilité');
select is((select accumulated from public.list_assets(pg_temp.fac(), null, (pg_temp.asset('Ambulance')).id)),
          (select sum(s.depreciation)::bigint from generate_series(-1, 0) y cross join lateral public.asset_schedule((pg_temp.asset('Ambulance')).id, extract(year from current_date)::int + y) s
           where s.end_date < date_trunc('month', current_date)), 'les mois manqués sont rattrapés');
select is(pg_temp.gaps(), 1::bigint, 'toujours d''accord');
select pg_temp.login(11);
select public.request_asset_disposal((pg_temp.asset('Parcelle')).id, 'DONATION', current_date, 'Don à la mairie', 0, 'Mairie');
select pg_temp.login(9);
select is((public.decide_asset_disposal((pg_temp.disposal('Parcelle')).id, 'REFUSED', 'Non')).status, 'REFUSED', 'sortie refusée');
select is((pg_temp.asset('Parcelle')).status, 'ACTIVE', 'le bien reste');

-- ------------------------------------------------------------------ parties et annulation d'une fiche
select pg_temp.login(11);
select lives_ok($$select public.ignore_asset_line(pg_temp.line('ACH-3', '2442'), null)$$, 'sans effet s''il n''est pas de côté');
select public.register_assets(pg_temp.line('ACH-3', '2442'), jsonb_build_array(pg_temp.one('Ordinateur', 'COMPUTER', 60000, pg_temp.d(6, 1))));
select public.register_assets(pg_temp.line('ACH-3', '2442'), jsonb_build_array(pg_temp.one('Écran', 'COMPUTER', 30000, pg_temp.d(6, 1), jsonb_build_object('parent_asset_id', (pg_temp.asset('Ordinateur')).id))));
select throws_ok($$select public.cancel_asset((pg_temp.asset('Ordinateur')).id, 'x')$$, '22023', null, 'ses parties d''abord');
select is((public.cancel_asset((pg_temp.asset('Écran')).id, 'Compté deux fois')).status, 'CANCELLED', 'avant la validation, le comptable retire');
select pg_temp.login(9);
select pg_temp.decide('Ordinateur');
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.dep('Ordinateur', pg_temp.d(8, 1), pg_temp.d(8, 31)), 5000::bigint, 'amorti, juin et juillet rattrapés');
select throws_ok($$select public.cancel_asset((pg_temp.asset('Ordinateur')).id, 'x')$$, '42501', null, 'validée, le comptable n''annule plus');
select pg_temp.login(9);
select throws_ok($$select public.cancel_asset((pg_temp.asset('Ordinateur')).id, ' ')$$, '22023', null, 'avec un motif');
select is((public.cancel_asset((pg_temp.asset('Ordinateur')).id, 'Mauvais compte')).status, 'CANCELLED', 'le directeur financier annule');
select is(pg_temp.dep('Ordinateur', pg_temp.d(1, 1), current_date), 0::bigint, 'tout son amortissement est repris');
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.bal('2844'), 0::bigint, 'le compte revient à zéro');
select is((select remaining_amount from public.assets_to_register(pg_temp.fac())), 90000::bigint, 'l''achat attend de nouveau sa fiche');

-- ------------------------------------------------------------------ facture d'équipement : 481 et 4451
select public.set_accounting_tax_regime('REAL', true) from (select pg_temp.login(9)) z;
select pg_temp.bill('EQ-1', 1000000, 200000);
select lives_ok($$select public.post_supplier_invoice((pg_temp.ff('EQ-1')).id, jsonb_build_array(
  jsonb_build_object('account_id', pg_temp.acc('2411'), 'amount', 1000000), jsonb_build_object('account_id', pg_temp.acc('6052'), 'amount', 200000)))$$, 'facture mixte');
select is(pg_temp.entry('SUPPLIER_INVOICE', (pg_temp.ff('EQ-1')).id), 'AC : 2411 D 1000000, 6052 D 200000, 4451 D 180000, 4452 D 36000, 481 C 1180000, 4011 C 236000', 'l''équipement est dû sur 481, sa TVA en 4451');
select is((select supplier_name is not null and jsonb_array_length(items) = 2 from public.assets_to_register(pg_temp.fac()) where document_reference = (pg_temp.ff('EQ-1')).invoice_number), true, 'l''achat à inscrire montre la facture');
select lives_ok($$select public.register_assets(pg_temp.line((pg_temp.ff('EQ-1')).invoice_number, '2411'), jsonb_build_array(pg_temp.one('Autoclave', 'MEDICAL', 1000000, current_date)))$$, 'fiche depuis la facture');
select is((pg_temp.asset('Autoclave')).supplier_id, pg_temp.sup(), 'son fournisseur vient de la facture');
select pg_temp.pay('P1', 'EQ-1', 500000);
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.entry('SUPPLIER_PAYMENT', (pg_temp.pf('P1')).id), 'BQ : 481 D 416667, 4011 D 83333, 5211 C 500000', 'un acompte solde les deux comptes en proportion');
select pg_temp.pay('P2', 'EQ-1', 416000);
select is(pg_temp.run(), '0', 'passage');
select pg_temp.login(9);
select lives_ok($$select public.cancel_supplier_payment((pg_temp.pf('P1')).id, 'Virement revenu')$$, 'un paiement revient');
select is(pg_temp.run(), '0', 'passage');
select pg_temp.pay('P3', 'EQ-1', 1000000);
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.bal('481'), 0::bigint, 'soldée, 481 est à zéro au franc près');
select is(pg_temp.bal('4011'), 0::bigint, 'et 4011 aussi');
-- Payée avant d'être comptabilisée : tout reste sur le compte ordinaire.
select pg_temp.bill('EQ-2', 100000, 0);
select pg_temp.pay('P4', 'EQ-2', 118000);
select is(pg_temp.run(), '0', 'le paiement passe d''abord');
select public.post_supplier_invoice((pg_temp.ff('EQ-2')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('2411'), 'amount', 100000)));
select is(pg_temp.bal('481') + pg_temp.bal('4011'), 0::bigint, 'elle se solde quand même');
-- Sans compte 481 : le compte ordinaire.
select pg_temp.login(11);
select lives_ok($$select public.set_accounting_mapping('ASSET_SUPPLIERS', null)$$, 'usage facultatif');
select pg_temp.bill('EQ-3', 100000, 0);
select public.post_supplier_invoice((pg_temp.ff('EQ-3')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('2411'), 'amount', 100000)));
select is(pg_temp.entry('SUPPLIER_INVOICE', (pg_temp.ff('EQ-3')).id), 'AC : 2411 D 100000, 4451 D 18000, 4011 C 118000', 'dette sur le compte ordinaire');

-- ------------------------------------------------------------------ annuler et réinscrire, sortir : chaque mois garde son vrai montant
select pg_temp.post('BQ', pg_temp.d(9, 1), 'SCAN-1', '2411 D 5000000; 5211 C 5000000');
select pg_temp.post('BQ', pg_temp.d(9, 10), 'SCAN-2', '2411 D 1000000; 5211 C 1000000');
select pg_temp.post('BQ', pg_temp.d(9, 10), 'SCAN-3', '2442 D 1000000; 5211 C 1000000');
create function pg_temp.scan(p_name text, p_cost bigint, p_months int, p_others jsonb) returns void language plpgsql as $$
begin
  perform pg_temp.login(11);
  perform public.register_assets(pg_temp.line('SCAN-1', '2411'), jsonb_build_array(pg_temp.one(p_name, 'MEDICAL', p_cost, pg_temp.d(10, 1), jsonb_build_object('life_months', p_months, 'other_sources', p_others))));
end;
$$;
create function pg_temp.src(p_ref text, p_amount bigint, p_account text default '2411') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('entry_line_id', pg_temp.line(p_ref, p_account), 'amount', p_amount))
$$;
select throws_ok($$select pg_temp.scan('Scanner', 6000000, 60, pg_temp.src('SCAN-3', 1000000, '2442'))$$, '22023', null, 'un autre achat est sur le même compte');
select throws_ok($$select pg_temp.scan('Scanner', 6000000, 60, pg_temp.src('SCAN-2', 1000000) || pg_temp.src('SCAN-2', 1000000))$$, '22023', null, 'cité une fois');
select throws_ok($$select pg_temp.scan('Scanner', 6000000, 60, pg_temp.src('SCAN-2', 1000001))$$, '22023', null, 'pas plus que son montant');
select throws_ok($$select pg_temp.scan('Scanner', 6000000, 60, pg_temp.src('SCAN-1', 1))$$, '22023', null, 'pas la ligne principale');
select throws_ok($$select pg_temp.scan('Scanner', 1000000, 60, pg_temp.src('SCAN-2', 1000000))$$, '22023', null, 'la valeur comprend tout');
select throws_ok($$select pg_temp.scan('Scanner', 6000000, 60, '3')$$, '22023', null, 'liste illisible');
select lives_ok($$select pg_temp.scan('Scanner', 6000000, 60, pg_temp.src('SCAN-2', 1000000))$$, 'un appareil et son transport : une seule fiche');
select public.update_asset((pg_temp.asset('Scanner')).id, pg_temp.one('Scanner', 'MEDICAL', 6000000, pg_temp.d(10, 1), '{"notes": "Vu"}'), (pg_temp.asset('Scanner')).updated_at);
select is((select count(*)::int from public.asset_sources s where s.asset_id = (pg_temp.asset('Scanner')).id), 2, 'corrigée sans en parler, elle garde ses deux achats');
select is((select count(*)::int from public.assets_to_register(pg_temp.fac()) where document_reference in ('SCAN-1', 'SCAN-2')), 0, 'les deux achats sont inscrits');
select pg_temp.login(9);
select pg_temp.decide('Scanner');
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.dep('Scanner', pg_temp.d(1, 1), pg_temp.d(12, 31)), 300000::bigint, 'trois mois sur 60');
select pg_temp.login(11);
select throws_ok($$select public.request_entry_reversal(e.id, current_date, 'x'), pg_temp.login(9) from public.accounting_entries e where e.document_reference = 'SCAN-2';
  select public.decide_manual_entry((select id from public.accounting_entries where status = 'TO_VALIDATE'), 'POSTED')$$, '22023', null, 'le transport non plus ne se contre-passe pas');
create function pg_temp.y681(p_years int) returns bigint language sql security definer as $$
  select coalesce(sum(l.debit - l.credit), 0)::bigint from public.accounting_entry_lines l join public.accounting_entries e on e.id = l.accounting_entry_id
  where l.account_id = pg_temp.acc('681') and e.entry_date between pg_temp.d(1, 1, p_years) and pg_temp.d(12, 31, p_years)
$$;
create temp table before_681 as select pg_temp.y681(0) - 300000 as last_year, pg_temp.y681(1) - pg_temp.dep('Scanner', pg_temp.d(1, 1, 1), current_date) as this_year;
select pg_temp.login(9);
select public.cancel_asset((pg_temp.asset('Scanner')).id, 'Durée fausse');
select is((select b.cancelled_by is not null and b.decided_by is not null from pg_temp.asset('Scanner') b), true, 'qui a validé, qui a annulé');
select pg_temp.scan('Scanner', 6000000, 120, pg_temp.src('SCAN-2', 1000000));
select pg_temp.login(9);
select pg_temp.decide('Scanner');
select is(pg_temp.run(), '0', 'annulée puis réinscrite');
select is(pg_temp.y681(0) - (select last_year from before_681), 150000::bigint, 'l''année dernière ne porte que la bonne durée');
select is(pg_temp.y681(1) - (select this_year from before_681), pg_temp.dep('Scanner', pg_temp.d(1, 1, 1), current_date), 'cette année aussi');
select pg_temp.login(11);
select public.request_asset_disposal((pg_temp.asset('Scanner')).id, 'LOSS', pg_temp.d(11, 15), 'Volé');
select throws_ok($$select public.update_asset((pg_temp.asset('Scanner')).id, '{"name": "Vieille chaise"}', (pg_temp.asset('Scanner')).updated_at)$$, '22023', null, 'la fiche ne change pas pendant la décision');
select pg_temp.login(9);
select is((public.decide_asset_disposal((pg_temp.disposal('Scanner')).id, 'CONFIRMED')).accumulated, 75000::bigint, 'sortie datée de l''année dernière');
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.y681(0) - (select last_year from before_681), 75000::bigint, 'amorti jusqu''au jour de la sortie');
select is(pg_temp.y681(1), (select this_year from before_681), 'et rien cette année');
select pg_temp.login(9);
select public.decide_asset_disposal((pg_temp.disposal('Scanner')).id, 'CANCELLED', 'Retrouvé');
select is(pg_temp.run(), '0', 'passage');
select is(pg_temp.y681(0) - (select last_year from before_681), 150000::bigint, 'retrouvé : chaque année reprend son montant');
select is((select x.entry_date = p.entry_date from public.accounting_entries p join public.accounting_entries x on x.id = p.reversed_by_entry_id
           where p.source_id = (pg_temp.disposal('Scanner')).id and p.source_event = 'POST'), true, 'la fausse perte s''efface dans son année');
select is((select booked from public.asset_schedule((pg_temp.asset('Scanner')).id, extract(year from current_date)::int - 1) where start_date = pg_temp.d(12, 1)), 50000::bigint, 'chaque mois aussi');
select pg_temp.login(11);
select throws_like($$select public.save_accounting_account(a.id, a.account_number, a.account_name, a.allows_posting, a.auxiliary_type, false, a.updated_at)
                     from public.accounting_accounts a where a.account_number = '2841'$$, '%registre des immobilisations%', 'un compte d''amortissement utilisé ne se désactive pas');
select ok(exists (select 1 from public.fiscal_year_checks((select id from public.fiscal_years where start_date = pg_temp.d(1, 1))) c where c.code = 'ASSETS_TO_REGISTER'), 'la clôture de l''année rappelle les achats à inscrire');

-- ------------------------------------------------------------------ familles
select throws_ok($$select public.save_asset_category(null, 'NEUF', 'Neuf', pg_temp.acc('5211'), null, 'NONE', null)$$, '22023', null, 'un compte d''immobilisation');
select throws_ok($$select public.save_asset_category(null, 'NEUF', 'Neuf', pg_temp.acc('2411'), pg_temp.acc('284'), 'LINEAR', 12)$$, '22023', null, 'pas un compte de regroupement');
select throws_ok($$select public.save_asset_category(null, 'NEUF', 'Neuf', pg_temp.acc('2411'), pg_temp.acc('2841'), 'DECLINING', 24)$$, '22023', null, 'dégressif trop court');
select throws_ok($$select public.save_asset_category(null, 'MEDICAL', 'Neuf', pg_temp.acc('2411'), pg_temp.acc('2841'), 'LINEAR', 84)$$, '23505', null, 'code déjà pris');
select is((public.save_asset_category(null, 'imagerie', 'Imagerie', pg_temp.acc('2411'), pg_temp.acc('2841'), 'LINEAR', 84)).code, 'IMAGERIE', 'nouvelle famille');
select throws_ok($$select public.save_asset_category(pg_temp.cat('IMAGERIE'), 'IMAGERIE', 'Imagerie', pg_temp.acc('2411'), pg_temp.acc('2841'), 'LINEAR', 96)$$, '40001', null, 'relue avant de changer');
select is((public.save_asset_category(pg_temp.cat('IMAGERIE'), 'IMAGERIE', 'Imagerie', pg_temp.acc('2411'), pg_temp.acc('2841'), 'LINEAR', 96, true, (select updated_at from public.asset_categories where code = 'IMAGERIE'))).default_life_months, 96::smallint, 'durée changée');

-- ------------------------------------------------------------------ droits
select pg_temp.login(12);
select ok((select count(*) from public.list_assets(pg_temp.fac())) > 0, 'le directeur lit le registre');
select throws_ok($$select public.cancel_asset((pg_temp.asset('Lits')).id, 'x')$$, '42501', null, 'mais n''y change rien');
select throws_ok($$select public.save_asset_category(null, 'X', 'X', pg_temp.acc('22'), null, 'NONE', null)$$, '42501', null, 'ni aux familles');
select pg_temp.login(4);
select throws_ok($$select public.list_assets(pg_temp.fac())$$, '42501', null, 'le caissier ne lit pas le registre');
select throws_ok($$select public.assets_to_register(pg_temp.fac())$$, '42501', null, 'ni les achats');
select throws_ok($$select public.asset_account_check(pg_temp.fac())$$, '42501', null, 'ni les écarts');
select throws_ok($$select public.asset_schedule((pg_temp.asset('Lits')).id)$$, 'P0002', null, 'une fiche lui est introuvable');
select throws_ok($$select public.cancel_asset((pg_temp.asset('Lits')).id, 'x')$$, 'P0002', null, 'pour agir aussi');
select throws_ok($$select public.decide_asset_disposal((pg_temp.disposal('Parcelle')).id, 'CONFIRMED')$$, 'P0002', null, 'et ses sorties');
select throws_ok($$select public.register_assets(pg_temp.line('ACH-3', '2442'), '[{}]')$$, 'P0002', null, 'et les lignes d''achat');
select is_empty($$select 1 from public.assets union all select 1 from public.asset_categories union all select 1 from public.asset_plans union all select 1 from public.asset_movements
  union all select 1 from public.asset_depreciations union all select 1 from public.asset_depreciation_lines union all select 1 from public.asset_disposals union all select 1 from public.asset_ignored_lines$$, 'aucune table ne lui est lisible');
select is_empty($$select 1 from public.audit_logs where module = 'asset'$$, 'ni le journal');
select pg_temp.login(9);
select throws_ok($$select 1 from public.supplier_invoice_asset_dues$$, '42501', null, 'table interne');
select throws_ok($$update public.assets set cost = 1$$, '42501', null, 'aucune écriture directe');
select throws_ok($$insert into public.asset_movements (organization_id, facility_id, asset_id, moved_on, condition) select organization_id, facility_id, id, current_date, 'IDLE' from public.assets$$, '42501', null, 'ni dans l''historique');
reset role;
insert into public.user_roles select (jsonb_populate_record(ur, jsonb_build_object('id', gen_random_uuid(), 'role_id', (select id from public.roles where code = 'COMPTABLE')))).*
from public.user_roles ur where ur.user_id = '00000000-0000-4000-8000-000000001009' limit 1;
set local role authenticated;
select pg_temp.login(9);
select public.register_assets(pg_temp.line('SCAN-3', '2442'), jsonb_build_array(pg_temp.one('Serveur', 'COMPUTER', 1000000, pg_temp.d(10, 1))));
select pg_temp.login(11);
select public.update_asset((pg_temp.asset('Serveur')).id, pg_temp.one('Serveur', 'COMPUTER', 1000000, pg_temp.d(10, 1), '{"notes": "vu"}'), (pg_temp.asset('Serveur')).updated_at);
select pg_temp.login(9);
select throws_ok($$select pg_temp.decide('Serveur')$$, '42501', null, 'qui a rempli ne valide pas, même après la correction d''un collègue');
reset role;
select throws_ok($$update public.assets set cost = cost + 1 where status = 'ACTIVE'$$, '22023', null, 'une fiche validée garde sa valeur');
select throws_ok($$delete from public.assets$$, '22023', null, 'une fiche ne s''efface pas');
select throws_ok($$delete from public.asset_sources$$, '22023', null, 'ni ses achats');
select throws_ok($$update public.asset_depreciation_lines set amount = 1$$, '22023', null, 'une dotation ne change pas');
select throws_ok($$update public.asset_plans set life_months = 1 where status = 'ACTIVE'$$, '22023', null, 'un plan en vigueur non plus');
select ok((select count(*) from public.audit_logs where module = 'asset') > 0, 'tout est tracé');
select is((select count(*)::int from public.accounting_posting_errors), 0, 'aucune erreur de passage');

select * from finish();
rollback;
