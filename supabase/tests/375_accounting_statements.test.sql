-- Comptabilité, états et clôture : bilan, compte de résultat, ancienneté des soldes, livre-journal, arrêt d'un trimestre,
-- clôture de l'année. Tout se passe l'année dernière, pour ne pas dépendre du jour du test.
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
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
-- Jour de l'année dernière (p_years = 0) ou de celle-ci (1).
create function pg_temp.d(p_month int, p_day int, p_years int default 0) returns date language sql as $$
  select make_date(extract(year from current_date)::int - 1 + p_years, p_month, p_day)
$$;
create function pg_temp.acc(p_number text) returns uuid language sql security definer as $$
  select id from public.accounting_accounts where account_number = p_number and organization_id = pg_temp.org()
$$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p_name $$;
create function pg_temp.other() returns uuid language sql security definer as $$ select id from public.patients where last_name <> 'DOSSOU' order by last_name limit 1 $$;
create function pg_temp.sup(p_like text) returns uuid language sql security definer as $$ select id from public.pharmacy_suppliers where name like p_like || '%' $$;
create function pg_temp.year(p_years int default 0) returns public.fiscal_years language sql security definer as $$
  select y.* from public.fiscal_years y where y.organization_id = pg_temp.org() and y.start_date = pg_temp.d(1, 1, p_years)
$$;
create function pg_temp.month(p_month int, p_years int default 0) returns public.accounting_periods language sql security definer as $$
  select p.* from public.accounting_periods p where p.organization_id = pg_temp.org() and p.start_date = pg_temp.d(p_month, 1, p_years)
$$;
-- « 6051 D 1000; 5211 C 1000 », avec le tiers facultatif après le montant ; saisie par le comptable, validée par le DF.
create function pg_temp.post(p_journal text, p_date date, p_ref text, p_lines text, p_aux uuid default null) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  perform pg_temp.login(11);
  select e.id into v_id from public.record_manual_entry(pg_temp.fac(), p_journal, p_date, p_ref, 'Écriture de test',
    (select jsonb_agg(jsonb_build_object('account_id', pg_temp.acc(x[1]), 'auxiliary_id', case when x[1] ~ '^4[01]' then p_aux end,
                                         'debit', case x[2] when 'D' then x[3]::bigint else 0 end, 'credit', case x[2] when 'C' then x[3]::bigint else 0 end))
     from (select string_to_array(btrim(s), ' ') as x from unnest(string_to_array(p_lines, ';')) s) z), null) e;
  perform pg_temp.login(9);
  perform public.decide_manual_entry(v_id, 'POSTED');
  return v_id;
end;
$$;
create function pg_temp.sheet(p_code text, p_date date) returns text language sql as $$
  select b.gross || '/' || b.reduction || '/' || b.net || '/' || coalesce(b.previous_net::text, '-') from public.balance_sheet(p_date) b where b.code = p_code
$$;
create function pg_temp.income(p_code text, p_from date, p_to date) returns text language sql as $$
  select i.amount || '/' || coalesce(i.previous_amount::text, '-') from public.income_statement(p_from, p_to) i where i.code = p_code
$$;
create function pg_temp.balanced(p_date date) returns boolean language sql as $$
  select count(distinct b.net) = 1 and count(distinct b.previous_net) <= 1 from public.balance_sheet(p_date) b where b.code in ('BZ', 'DZ')
$$;
grant execute on all functions in schema pg_temp to authenticated;

delete from public.accounting_entry_template_lines; delete from public.accounting_entry_templates;
delete from public.accounting_periods; delete from public.fiscal_years; delete from public.accounting_settings;
delete from public.accounting_mappings; delete from public.accounting_accounts; delete from public.accounting_journals;

-- ------------------------------------------------------------------ postes : tout compte a le sien
select is_empty($$select n from generate_series(10, 89) n where not exists (select 1 from app.statement_line_of(n::text))$$, 'chaque compte de deux chiffres va dans un poste');
select is_empty($$
  select x.code from generate_series(10, 9999) n cross join lateral app.statement_line_of(n::text) s cross join lateral (values (s.debit_code), (s.credit_code)) x (code)
  where n::text ~ '^[1-8]' and not exists (select 1 from app.statement_lines() l where l.code = x.code and l.parts is null)
$$, 'chaque poste cité existe');
select is_empty($$
  select n from generate_series(10, 9999) n cross join lateral app.statement_line_of(n::text) s join app.statement_lines() l on l.code in (s.debit_code, s.credit_code)
  where n::text ~ '^[1-8]' and (n::text ~ '^[678]') <> (l.statement = 'INCOME')
$$, 'un compte de charge ou de produit va au compte de résultat, les autres au bilan');
select is_empty($$
  select l.code from app.statement_lines() l where l.parts is null
    and not exists (select 1 from app.statement_lines() t where t.statement = l.statement and t.code in ('BZ', 'DZ', 'XI') and l.code = any (t.parts))
$$, 'chaque poste entre dans le total général');

set local role authenticated;
select pg_temp.login(9);
select lives_ok($$select public.start_accounting(pg_temp.d(1, 1))$$, 'départ au 1er janvier de l''année dernière');
select is((select count(*)::int from public.accounting_entry_templates), 17, 'dix-sept modèles, dont la répartition du résultat');

-- ------------------------------------------------------------------ écritures de l'année
select pg_temp.post('AN', pg_temp.d(1, 1), 'AN-1', '5211 D 1000000; 2411 D 600000; 2841 C 100000; 4011 C 200000; 103 C 1300000', pg_temp.sup('Papeterie'));
select pg_temp.post('BQ', pg_temp.d(2, 10), 'PIECE-1', '41111 D 300000; 70611 C 300000', pg_temp.pid('DOSSOU'));
select pg_temp.post('BQ', pg_temp.d(3, 5), 'PIECE-2', '5711 D 100000; 41111 C 100000', pg_temp.pid('DOSSOU'));
select pg_temp.post('BQ', pg_temp.d(6, 20), 'PIECE-3', '41111 D 50000; 70616 C 50000', pg_temp.pid('DOSSOU'));
select pg_temp.post('BQ', pg_temp.d(7, 1), 'PIECE-4', '5711 D 30000; 41111 C 30000', pg_temp.other());
select pg_temp.post('BQ', pg_temp.d(9, 1), 'PIECE-5', '661 D 80000; 60411 D 20000; 5211 C 100000');
select pg_temp.post('OD', pg_temp.d(12, 31), 'PIECE-6', '681 D 60000; 2841 C 60000');

-- ------------------------------------------------------------------ compte de résultat
select is(pg_temp.income('XB', pg_temp.d(1, 1), pg_temp.d(12, 31)), '350000/-', 'chiffre d''affaires ; pas d''année précédente');
select is(pg_temp.income('RE', pg_temp.d(1, 1), pg_temp.d(12, 31)), '-20000/-', 'une charge compte en négatif');
select is(pg_temp.income('XC', pg_temp.d(1, 1), pg_temp.d(12, 31)), '330000/-', 'valeur ajoutée');
select is(pg_temp.income('XD', pg_temp.d(1, 1), pg_temp.d(12, 31)), '250000/-', 'excédent brut d''exploitation');
select is(pg_temp.income('XI', pg_temp.d(1, 1), pg_temp.d(12, 31)), '190000/-', 'résultat net');
select is(pg_temp.income('XI', pg_temp.d(2, 1), pg_temp.d(2, 28)), '300000/-', 'compte de résultat d''un mois');
select throws_ok($$select * from public.income_statement(pg_temp.d(6, 1), pg_temp.d(6, 1, 1))$$, '22023', null, 'une période tient dans un exercice');

-- ------------------------------------------------------------------ bilan
select is(pg_temp.sheet('AM', pg_temp.d(12, 31)), '600000/160000/440000/500000', 'matériel : brut, amortissements, net, et le net de départ');
select is(pg_temp.sheet('BI', pg_temp.d(12, 31)), '250000/0/250000/0', 'patients débiteurs à l''actif');
select is(pg_temp.sheet('DI', pg_temp.d(12, 31)), '30000/0/30000/0', 'patient créditeur au passif, sans compensation');
select is(pg_temp.sheet('BS', pg_temp.d(12, 31)), '1030000/0/1030000/1000000', 'banque et caisse');
select is(pg_temp.sheet('DJ', pg_temp.d(12, 31)), '200000/0/200000/200000', 'fournisseurs');
select is(pg_temp.sheet('CJ', pg_temp.d(12, 31)), '190000/0/190000/0', 'le résultat de l''année est au passif');
select is(pg_temp.sheet('BZ', pg_temp.d(12, 31)), '1880000/160000/1720000/1500000', 'total de l''actif');
select ok(pg_temp.balanced(pg_temp.d(12, 31)), 'actif = passif, cette année et la précédente');
select ok(pg_temp.balanced(pg_temp.d(2, 15)), 'actif = passif en cours d''année');
select ok(pg_temp.balanced(pg_temp.d(1, 10, 1)), 'actif = passif avant la clôture de l''année passée');
select is(pg_temp.sheet('PRIOR', pg_temp.d(1, 10, 1)), '190000/0/190000/0', 'le résultat pas encore clos se lit à part l''année suivante');
select throws_ok($$select * from public.balance_sheet(pg_temp.d(12, 31, -1))$$, '22023', null, 'pas de bilan avant le départ');
select throws_ok($$select * from public.balance_sheet(null)$$, '22023', null, 'ni sans date');

-- ------------------------------------------------------------------ ancienneté
select results_eq($$select balance, up_to_30, up_to_60, up_to_90, over_90, oldest_date from public.auxiliary_aging('PATIENT', pg_temp.d(6, 30)) where auxiliary_id = pg_temp.pid('DOSSOU')$$,
  $$values (250000::bigint, 50000::bigint, 0::bigint, 0::bigint, 200000::bigint, pg_temp.d(2, 10))$$, 'le règlement solde la pièce la plus ancienne');
select results_eq($$select balance, over_90 from public.auxiliary_aging('SUPPLIER', pg_temp.d(12, 31))$$, $$values (-200000::bigint, -200000::bigint)$$, 'une dette est négative');
select results_eq($$select sum(balance)::bigint, sum(up_to_30 + up_to_60 + up_to_90 + over_90)::bigint from public.auxiliary_aging('PATIENT', pg_temp.d(12, 31))$$,
  $$select sum(balance)::bigint, sum(balance)::bigint from public.auxiliary_balance('PATIENT', pg_temp.d(12, 31))$$, 'l''ancienneté tombe sur les soldes des tiers');
select is((select bool_and(a.from_opening) from public.auxiliary_aging('SUPPLIER', pg_temp.d(12, 31)) a), true, 'un solde de départ se signale');
select is((select bool_or(a.from_opening) from public.auxiliary_aging('PATIENT', pg_temp.d(12, 31)) a), false, 'une pièce de l''année, non');
select throws_ok($$select * from public.auxiliary_aging('PATIENT', pg_temp.d(12, 31, -1))$$, '22023', null, 'pas d''ancienneté avant le départ');
select throws_ok($$select * from public.auxiliary_aging('X', current_date)$$, '22023', null, 'sorte de tiers inconnue');

-- Une pièce annulée disparaît : l'autre garde son âge.
select pg_temp.post('BQ', pg_temp.d(10, 1), 'PIECE-7', '41111 D 40000; 70611 C 40000', pg_temp.pid('DOSSOU'));
select pg_temp.login(11);
select lives_ok($$select public.request_entry_reversal((select id from public.accounting_entries where document_reference = 'PIECE-7'), pg_temp.d(10, 5), 'saisie en double')$$, 'annulation demandée');
select pg_temp.login(9);
select lives_ok($$select public.decide_manual_entry((select id from public.accounting_entries where document_reference = 'PIECE-7' and reversal_of_entry_id is not null), 'POSTED')$$, 'annulation validée');
select is((select a.oldest_date from public.auxiliary_aging('PATIENT', pg_temp.d(10, 10)) a where a.auxiliary_id = pg_temp.pid('DOSSOU')), pg_temp.d(2, 10), 'une pièce annulée ne rajeunit pas la dette');
select is((select a.up_to_30 from public.auxiliary_aging('PATIENT', pg_temp.d(10, 3)) a where a.auxiliary_id = pg_temp.pid('DOSSOU')), 40000::bigint, 'avant l''annulation, elle compte');

-- ------------------------------------------------------------------ livre-journal
select is((select count(*)::int from public.journal_lines(pg_temp.d(1, 1), pg_temp.d(1, 31))), 5, 'lignes de janvier, soldes de départ compris');
select is((select count(*)::int from public.journal_lines(pg_temp.d(1, 1), pg_temp.d(12, 31), p_offset => 5, p_limit => 3)), 3, 'par pages');
select is_empty($$select 1 from (select l.entry_date, lag(l.entry_date) over () as before from public.journal_lines(pg_temp.d(1, 1), pg_temp.d(12, 31)) l) x where x.before > x.entry_date$$, 'dans l''ordre des dates');
select ok((select bool_and(l.posted_at is not null) from public.journal_lines(pg_temp.d(1, 1), pg_temp.d(12, 31)) l), 'avec la date de validation');
select is((select count(*)::int from public.journal_lines(pg_temp.d(1, 1), pg_temp.d(12, 31), (select id from public.accounting_journals where code = 'AN'))), 5, 'un seul journal');
select results_eq($$select journal_code, entries, debit, credit from public.journal_totals(pg_temp.d(1, 1), pg_temp.d(3, 31)) order by month$$,
  $$values ('AN', 1::bigint, 1600000::bigint, 1600000::bigint), ('BQ', 1, 300000, 300000), ('BQ', 1, 100000, 100000)$$, 'totaux des journaux, mois par mois');

-- ------------------------------------------------------------------ droits
select pg_temp.login(4);
select throws_ok($$select * from public.balance_sheet(pg_temp.d(12, 31))$$, '42501', null, 'le caissier ne lit pas le bilan');
select throws_ok($$select * from public.income_statement(pg_temp.d(1, 1), pg_temp.d(12, 31))$$, '42501', null, 'ni le compte de résultat');
select throws_ok($$select * from public.auxiliary_aging('PATIENT', current_date)$$, '42501', null, 'ni l''ancienneté');
select throws_ok($$select * from public.journal_lines(pg_temp.d(1, 1), pg_temp.d(12, 31))$$, '42501', null, 'ni le livre-journal');
select throws_ok($$select * from public.journal_totals(pg_temp.d(1, 1), pg_temp.d(12, 31))$$, '42501', null, 'ni les totaux');
select throws_ok($$select * from public.fiscal_year_checks((pg_temp.year()).id)$$, '42501', null, 'ni les contrôles de fin d''année');
select pg_temp.login(12);
select lives_ok($$select * from public.balance_sheet(pg_temp.d(12, 31))$$, 'le directeur lit le bilan');
select throws_ok($$select public.lock_accounting_quarter((pg_temp.year()).id, 1)$$, '42501', null, 'mais n''arrête pas un trimestre');
select pg_temp.login(11);
select throws_ok($$select public.close_fiscal_year((pg_temp.year()).id, 190000)$$, '42501', null, 'le comptable ne clôture pas l''année');

-- ------------------------------------------------------------------ trimestre
select pg_temp.login(9);
select throws_ok($$select public.lock_accounting_quarter((pg_temp.year()).id, 1)$$, '22023', null, 'un trimestre s''arrête quand ses mois sont clos');
select throws_ok($$select public.lock_accounting_quarter((pg_temp.year()).id, 5)$$, 'P0002', null, 'trimestre inconnu');
select lives_ok($$select public.close_accounting_period((pg_temp.month(m)).id) from generate_series(1, 3) m$$, 'premier trimestre clos');
select lives_ok($$select public.reopen_accounting_period((pg_temp.month(3)).id, 'facture oubliée')$$, 'un mois clos se rouvre');
select lives_ok($$select public.close_accounting_period((pg_temp.month(3)).id)$$, 'puis se referme');
select lives_ok($$select public.reopen_accounting_period((pg_temp.month(3)).id, 'encore une')$$, 'et se rouvre encore');
select lives_ok($$select public.close_accounting_period((pg_temp.month(3)).id)$$, 'et se referme');
select results_eq($$select reason::text from public.accounting_period_reopenings where closed_at is not null and closed_by is not null order by id is null, reason$$,
  $$values ('encore une'), ('facture oubliée')$$, 'toutes les réouvertures restent notées');
select throws_ok($$select public.lock_accounting_quarter((pg_temp.year()).id, 4)$$, '22023', null, 'le 4e trimestre s''arrête avec l''année');
select throws_ok($$select public.lock_accounting_quarter((pg_temp.year(1)).id, 1)$$, '22023', null, 'l''année suivante attend la clôture de celle-ci');
select is(public.lock_accounting_quarter((pg_temp.year()).id, 1), 3, 'premier trimestre arrêté définitivement');
select throws_ok($$select public.reopen_accounting_period((pg_temp.month(3)).id, 'trop tard')$$, '22023', null, 'il ne se rouvre plus');
select throws_ok($$select public.lock_accounting_quarter((pg_temp.year()).id, 1)$$, '22023', null, 'ni ne s''arrête deux fois');

-- ------------------------------------------------------------------ année
select results_eq($$select code, is_blocking, items from public.fiscal_year_checks((pg_temp.year()).id)$$,
  $$values ('MONTHS_OPEN', true, 9::bigint), ('NO_STOCK_CHANGE', false, 1), ('NO_INCOME_TAX', false, 1), ('ASSETS_TO_REGISTER', false, 1)$$, 'ce qui bloque et ce qui mérite un regard');
select throws_ok($$select public.close_fiscal_year((pg_temp.year()).id, 190000)$$, '22023', null, 'l''année attend ses douze mois');
select throws_ok($$select public.close_fiscal_year((pg_temp.year(1)).id, 0)$$, '22023', null, 'et l''année précédente');
select lives_ok($$select public.close_accounting_period((pg_temp.month(m)).id) from generate_series(4, 12) m$$, 'tous les mois clos');
select pg_temp.post('OD', pg_temp.d(12, 20), 'TARDIVE', '6051 D 500; 5211 C 500');
select is((select c.items || ' ' || c.detail from public.fiscal_year_checks((pg_temp.year()).id) c where c.code = 'LATE_DOCUMENTS'), '1 TARDIVE', 'une pièce arrivée trop tard se signale avant la clôture');
select pg_temp.login(11);
select lives_ok($$select public.request_entry_reversal((select id from public.accounting_entries where document_reference = 'TARDIVE'), pg_temp.d(1, 1, 1), 'à ressaisir en décembre')$$, 'annulation demandée');
select pg_temp.login(9);
select lives_ok($$select public.decide_manual_entry((select id from public.accounting_entries where document_reference = 'TARDIVE' and reversal_of_entry_id is not null), 'POSTED')$$, 'et validée');
select is_empty($$select 1 from public.fiscal_year_checks((pg_temp.year()).id) c where c.code = 'LATE_DOCUMENTS'$$, 'une pièce tardive annulée ne se signale plus');
select throws_ok($$select public.close_fiscal_year((pg_temp.year()).id, 1)$$, '40001', null, 'un autre résultat que celui affiché est refusé');
select throws_ok($$select public.close_fiscal_year((pg_temp.year()).id, null)$$, '40001', null, 'ou aucun');
-- Un compte désactivé après usage se solde quand même.
select pg_temp.login(11);
select public.set_accounting_mapping('DEPRECIATION', pg_temp.acc('661'));
select lives_ok($$select public.save_accounting_account(a.id, a.account_number, a.account_name, a.allows_posting, a.auxiliary_type, false, a.updated_at)
                  from public.accounting_accounts a where a.account_number = '681'$$, 'compte désactivé');
select pg_temp.login(9);
select is((public.close_fiscal_year((pg_temp.year()).id, 190000)).status, 'CLOSED', 'année close');
select throws_ok($$select public.close_fiscal_year((pg_temp.year()).id, 190000)$$, '22023', null, 'une seule fois');
select throws_ok($$select public.reopen_accounting_period((pg_temp.month(12)).id, 'trop tard')$$, '22023', null, 'ses mois ne se rouvrent plus');
select is((select count(*)::int from public.accounting_periods p where p.fiscal_year_id = (pg_temp.year()).id and p.locked_at is null), 0, 'ils sont tous arrêtés');
select results_eq($$select amount from public.fiscal_year_results$$, $$values (190000::bigint)$$, 'résultat de l''établissement');
select is((select string_agg(l.account_number || case when l.debit > 0 then ' D ' || l.debit else ' C ' || l.credit end, ', ' order by l.line_number)
           from public.journal_lines(pg_temp.d(12, 31), pg_temp.d(12, 31)) l where l.is_closing),
  '60411 C 20000, 661 C 80000, 681 C 60000, 70611 D 300000, 70616 D 50000, 131 C 190000', 'écriture de clôture : charges et produits soldés par le résultat');
select is(pg_temp.income('XI', pg_temp.d(1, 1), pg_temp.d(12, 31)), '190000/-', 'le compte de résultat de l''année close se lit toujours');
select is(pg_temp.sheet('CJ', pg_temp.d(12, 31)), '190000/0/190000/0', 'son bilan aussi');
select ok(pg_temp.balanced(pg_temp.d(12, 31)), 'et il reste équilibré');
select is((select b.closing_credit from public.trial_balance(pg_temp.d(1, 1), pg_temp.d(12, 31)) b where b.account_number = '70611'), 300000::bigint, 'la balance se lit avant la clôture');
select is((select l.balance from public.general_ledger(pg_temp.acc('70611'), pg_temp.d(1, 1), pg_temp.d(12, 31)) l offset 3 limit 1), -300000::bigint, 'le grand livre aussi');

-- ------------------------------------------------------------------ année suivante
select is_empty($$select 1 from public.trial_balance(pg_temp.d(1, 1, 1), pg_temp.d(1, 1, 1)) b where b.account_id is null or b.account_number ~ '^[678]' and b.account_number <> '6051'$$, 'charges et produits repartent de zéro');
select is((select b.opening_credit from public.trial_balance(pg_temp.d(1, 1, 1), pg_temp.d(1, 1, 1)) b where b.account_number = '131'), 190000::bigint, 'le bénéfice ouvre l''année au compte 131');
select is(pg_temp.sheet('PRIOR', pg_temp.d(1, 1, 1)), '190000/0/190000/0', 'au bilan, il attend sa répartition');
select is(pg_temp.sheet('CJ', pg_temp.d(1, 1, 1)), '0/0/0/190000', 'à côté du résultat de l''année précédente');
select ok(pg_temp.balanced(pg_temp.d(1, 1, 1)), 'actif = passif après la clôture');
select is(pg_temp.income('XI', pg_temp.d(1, 1, 1), pg_temp.d(12, 31, 1)), '0/190000', 'le compte de résultat rappelle l''année précédente');
select pg_temp.post('OD', pg_temp.d(1, 1, 1), 'AG-1', '131 D 190000; 11 C 190000');
select is(pg_temp.sheet('PRIOR', pg_temp.d(1, 1, 1)), '0/0/0/0', 'une fois réparti, il n''attend plus');
select is(pg_temp.sheet('CG', pg_temp.d(1, 1, 1)), '190000/0/190000/0', 'il est en réserves');
select is((select e.reversal_of_entry_id is null and e.origin = 'AUTO' from public.accounting_entries e where e.source_type = 'YEAR_RESULT'), true, 'une seule écriture de clôture');
select pg_temp.login(11);
select throws_ok($$select public.request_entry_reversal((select id from public.accounting_entries where source_type = 'YEAR_RESULT'), current_date, 'essai')$$, '22023', null, 'elle ne se contre-passe pas');

reset role;
select throws_ok($$update public.fiscal_years set status = 'OPEN', closed_at = null, closed_by = null where status = 'CLOSED'$$, '22023', null, 'un exercice clos ne se rouvre pas, même en base');
select throws_ok($$update public.accounting_periods set locked_at = null, locked_by = null where locked_at is not null$$, '22023', null, 'ni un mois arrêté');

select is((select payload from public.domain_events where event_type = 'fiscal_year.closed'), '{}'::jsonb, 'l''événement de clôture ne porte pas le résultat');
select throws_ok($$delete from public.accounting_periods where locked_at is not null$$, '22023', null, 'un mois arrêté ne s''efface pas');

-- ------------------------------------------------------------------ départ en cours d'année
set constraints all immediate;
set constraints all deferred;
set local session_replication_role = replica;
truncate public.accounting_entry_lines, public.accounting_entries, public.accounting_journal_counters, public.fiscal_year_results, public.accounting_period_reopenings,
  public.accounting_periods, public.fiscal_years, public.accounting_netted_waivers cascade;
delete from public.accounting_settings;
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.login(9);
select lives_ok($$select public.start_accounting(pg_temp.d(7, 1))$$, 'départ au 1er juillet');
select pg_temp.post('AN', pg_temp.d(7, 1), 'AN-7', '5211 D 1000; 661 D 400; 70611 C 800; 103 C 600');
select pg_temp.post('BQ', pg_temp.d(7, 10), 'VENTE-7', '5211 D 100; 70611 C 100');
select is(pg_temp.income('XI', pg_temp.d(7, 1), pg_temp.d(7, 31)), '100/-', 'juillet ne compte que son activité');
select is(pg_temp.income('XI', pg_temp.d(1, 1), pg_temp.d(12, 31)), '500/-', 'l''année compte aussi ce qui précède le départ');
select is(pg_temp.income('XI', pg_temp.d(7, 1, 1), pg_temp.d(7, 31, 1)), '0/100', 'comme un an plus tard');
select ok(pg_temp.balanced(pg_temp.d(7, 31)), 'actif = passif');
select is(pg_temp.sheet('BZ', pg_temp.d(12, 31)), '1100/0/1100/-', 'sans bilan de l''année précédente');

select lives_ok($$select public.close_accounting_period((pg_temp.month(m)).id) from generate_series(7, 12) m$$, 'six mois clos');
select is((public.close_fiscal_year((pg_temp.year()).id, 500)).status, 'CLOSED', 'l''année du départ se clôt avec le résultat de toute l''année');
select ok(pg_temp.balanced(pg_temp.d(1, 1, 1)), 'et le bilan suivant est équilibré');

select * from finish();
rollback;
