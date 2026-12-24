-- Comptabilité, écrans du comptable : règles de saisie, modèles d'écritures, lignes des écritures, recherche d'un tiers,
-- comptes par usage, contrôles avant la clôture d'un mois.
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
create function pg_temp.acc(p_number text) returns uuid language sql security definer as $$ select id from public.accounting_accounts where account_number = p_number $$;
create function pg_temp.od(p_ref text, p_text text, p_debit text default '6051', p_credit text default '5211', p_amount bigint default 1000) returns public.accounting_entries language sql as $$
  select public.record_manual_entry(pg_temp.fac(), 'OD', current_date, p_ref, p_text, jsonb_build_array(
    jsonb_build_object('account_id', pg_temp.acc(p_debit), 'debit', p_amount, 'credit', 0),
    jsonb_build_object('account_id', pg_temp.acc(p_credit), 'debit', 0, 'credit', p_amount)), null)
$$;
create function pg_temp.tpl(p_name text) returns public.accounting_entry_templates language sql security definer as $$ select * from public.accounting_entry_templates where name = p_name $$;
create function pg_temp.lines(p_id uuid) returns text language sql security definer as $$
  select string_agg(a.account_number || ' ' || l.side || coalesce(' ' || l.amount, ''), ', ' order by l.line_number)
  from public.accounting_entry_template_lines l join public.accounting_accounts a on a.id = l.account_id where l.template_id = p_id
$$;
create function pg_temp.l(p_number text, p_side text, p_amount bigint default null) returns jsonb language sql as $$
  select jsonb_build_object('account_id', pg_temp.acc(p_number), 'side', p_side, 'amount', p_amount)
$$;
create function pg_temp.month() returns uuid language sql security definer as $$
  select id from public.accounting_periods where current_date between start_date and end_date
$$;
create function pg_temp.chk(p_code text) returns text language sql as $$
  select items || case when is_blocking then ' bloque' else ' avertit' end from public.accounting_period_checks(pg_temp.month()) where code = p_code
$$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

-- ------------------------------------------------------------------ règles de saisie
select pg_temp.login(9);
select throws_ok($$select public.set_accounting_entry_rules(6, 3, 5)$$, '42501', null, 'le directeur financier ne règle pas la saisie');
select pg_temp.login(11);
select throws_ok($$select public.set_accounting_entry_rules(3, 1, 1)$$, '22023', null, 'longueur de compte trop petite');
select throws_ok($$select public.set_accounting_entry_rules(null, 0, 1)$$, '22023', null, 'longueur de pièce nulle');
select throws_ok($$select public.set_accounting_entry_rules(null, 1, null)$$, '22023', null, 'longueur de libellé absente');
select is((public.set_accounting_entry_rules(6, 4, 8)).account_number_length, 6::smallint, 'le comptable règle la saisie');
select throws_ok($$select public.save_accounting_account(null, '62201', 'Loyer annexe', true, null, true, null)$$, '22023', null, 'un compte trop court est refusé');
select lives_ok($$select public.save_accounting_account(null, '658901', 'Charge de test', true, null, true, null)$$, 'un compte à la bonne longueur est accepté');
select throws_ok($$select pg_temp.od('AB', 'Eau de décembre')$$, '22023', null, 'numéro de pièce trop court');
select throws_ok($$select pg_temp.od('EAU-12', 'Eau')$$, '22023', null, 'libellé trop court');
select lives_ok($$select pg_temp.od('EAU-12', 'Eau de décembre')$$, 'une écriture aux bonnes longueurs est acceptée');
select throws_ok($$update public.accounting_settings set reference_min_length = 1$$, '42501', null, 'pas d''écriture directe');


-- ------------------------------------------------------------------ modèles
select is(pg_temp.lines((pg_temp.tpl('Loyer payé par banque')).id), '622 DEBIT, 5211 CREDIT', 'les modèles de départ sont posés');
select is((select count(*)::int from public.accounting_entry_templates), 18, 'dix-huit modèles de départ');
select pg_temp.login(9);
select throws_ok($$select public.save_accounting_template(null, 'X', 'OD', 'X', jsonb_build_array(pg_temp.l('6051', 'DEBIT'), pg_temp.l('5211', 'CREDIT')))$$, '42501', null, 'le directeur financier ne crée pas de modèle');
select pg_temp.login(4);
select is_empty($$select 1 from public.accounting_entry_templates$$, 'le caissier ne voit pas les modèles');
select is_empty($$select 1 from public.accounting_entry_template_lines$$, 'ni leurs lignes');
select pg_temp.login(11);
select lives_ok($$select public.save_accounting_template(null, 'Internet', 'BQ', 'Internet du mois', jsonb_build_array(pg_temp.l('622', 'DEBIT', 25000), pg_temp.l('5211', 'CREDIT', 25000)))$$, 'le comptable crée un modèle');
select is(pg_temp.lines((pg_temp.tpl('Internet')).id), '622 DEBIT 25000, 5211 CREDIT 25000', 'avec ses montants habituels');
select throws_ok($$select public.save_accounting_template(null, ' INTERNET ', 'BQ', 'X', jsonb_build_array(pg_temp.l('6051', 'DEBIT'), pg_temp.l('5211', 'CREDIT')))$$, '22023', null, 'un nom ne sert qu''une fois');
select throws_ok($$select public.save_accounting_template(null, 'Y', 'VE', 'X', jsonb_build_array(pg_temp.l('6051', 'DEBIT'), pg_temp.l('5211', 'CREDIT')))$$, '22023', null, 'pas de modèle dans le journal des ventes');
select throws_ok($$select public.save_accounting_template(null, 'Y', 'OD', 'X', jsonb_build_array(pg_temp.l('6051', 'DEBIT')))$$, '22023', null, 'au moins deux lignes');
select throws_ok($$select public.save_accounting_template(null, 'Y', 'OD', 'X', jsonb_build_array(pg_temp.l('6051', 'DEBIT'), pg_temp.l('5211', 'DEBIT')))$$, '22023', null, 'un débit et un crédit');
select throws_ok($$select public.save_accounting_template(null, 'Y', 'OD', 'X', jsonb_build_array(pg_temp.l('60', 'DEBIT'), pg_temp.l('5211', 'CREDIT')))$$, '22023', null, 'pas de compte de regroupement');
select throws_ok($$select public.save_accounting_template(null, 'Y', 'OD', 'X', jsonb_build_array(pg_temp.l('6051', 'DEBIT', -5), pg_temp.l('5211', 'CREDIT')))$$, '22023', null, 'pas de montant négatif');
select throws_ok($$select public.save_accounting_template((pg_temp.tpl('Internet')).id, 'Internet', 'BQ', 'X', jsonb_build_array(pg_temp.l('6051', 'DEBIT'), pg_temp.l('5211', 'CREDIT')), true, now() - interval '1 day')$$, '40001', null, 'un modèle changé entre-temps');
select throws_ok($$select public.save_accounting_template(gen_random_uuid(), 'Z', 'BQ', 'X', jsonb_build_array(pg_temp.l('6051', 'DEBIT'), pg_temp.l('5211', 'CREDIT')), true, now())$$, 'P0002', null, 'un modèle inconnu');
select lives_ok($$select public.save_accounting_template((pg_temp.tpl('Internet')).id, 'Internet et téléphone', 'BQ', 'Internet', jsonb_build_array(pg_temp.l('622', 'DEBIT'), pg_temp.l('5211', 'CREDIT')), false, (pg_temp.tpl('Internet')).updated_at)$$, 'un modèle se change et se désactive');
select public.save_accounting_account(a.id, a.account_number, a.account_name, true, null, false, a.updated_at) from public.accounting_accounts a where a.account_number = '6052';
select throws_ok($$select public.save_accounting_template((pg_temp.tpl('Électricité payée par banque')).id, 'Électricité', 'BQ', 'X', jsonb_build_array(pg_temp.l('6052', 'DEBIT'), pg_temp.l('5211', 'CREDIT')), true, (pg_temp.tpl('Électricité payée par banque')).updated_at)$$, '22023', null, 'un modèle proposé n''a que des comptes actifs');
select lives_ok($$select public.save_accounting_template((pg_temp.tpl('Électricité payée par banque')).id, 'Électricité', 'BQ', 'X', jsonb_build_array(pg_temp.l('6052', 'DEBIT'), pg_temp.l('5211', 'CREDIT')), false, (pg_temp.tpl('Électricité payée par banque')).updated_at)$$, 'mais il se désactive avec un compte désactivé');
select is((pg_temp.tpl('Internet et téléphone')).is_active, false, 'il est désactivé');
select is(pg_temp.lines((pg_temp.tpl('Internet et téléphone')).id), '622 DEBIT, 5211 CREDIT', 'ses lignes sont remplacées');

-- ------------------------------------------------------------------ lignes des écritures
select results_eq($$select account_number, debit, credit from public.accounting_entry_details(array(select id from public.accounting_entries where document_reference = 'EAU-12'))$$,
                  $$values ('6051', 1000::bigint, 0::bigint), ('5211', 0::bigint, 1000::bigint)$$, 'les lignes de l''écriture');
select throws_ok($$select public.accounting_entry_details(array(select gen_random_uuid() from generate_series(1, 501)))$$, '22023', null, 'pas plus de 500 écritures');
select pg_temp.login(4);
select is_empty($$select 1 from public.accounting_entry_details(array(select id from public.accounting_entries))$$, 'rien pour le caissier');

-- ------------------------------------------------------------------ tiers et usages
select throws_ok($$select public.search_accounting_parties('SUPPLIER', '')$$, '42501', null, 'le caissier ne cherche pas de tiers');
select throws_ok($$select public.accounting_usages()$$, '42501', null, 'ni ne lit les usages');
select throws_ok($$select public.accounting_period_checks(pg_temp.month())$$, '42501', null, 'ni les contrôles');
select pg_temp.login(11);
select isnt_empty($$select 1 from public.search_accounting_parties('SUPPLIER', 'papet')$$, 'un fournisseur par son nom');
select is_empty($$select 1 from public.search_accounting_parties('SUPPLIER', '%')$$, 'le signe % n''ouvre pas tout');
select is_empty($$select 1 from public.search_accounting_parties('PATIENT', 'AG')$$, 'un patient demande trois lettres');
select isnt_empty($$select 1 from public.search_accounting_parties('PATIENT', 'agoss')$$, 'un patient par son nom');
select isnt_empty($$select 1 from public.search_accounting_parties('PATIENT', 'rachidatou agossôu')$$, 'sans tenir compte de l''ordre ni des accents');
select isnt_empty($$select 1 from public.search_accounting_parties('STAFF', '')$$, 'le personnel');
select throws_ok($$select public.search_accounting_parties('X', '')$$, '22023', null, 'sorte inconnue');
select isnt_empty($$select 1 from public.accounting_usages() where code = 'CASH' and account_id is not null and not is_optional$$, 'l''usage de la caisse a son compte');
select isnt_empty($$select 1 from public.accounting_usages() where code like 'PAYMENT_%' and is_optional$$, 'chaque moyen de paiement peut avoir le sien');
select is_empty($$select 1 from public.accounting_usages() where account_id is null and not is_optional$$, 'aucun usage obligatoire sans compte');

-- ------------------------------------------------------------------ contrôles d'un mois
select is(pg_temp.chk('TO_VALIDATE'), '1 bloque', 'une écriture à valider bloque');
select is(pg_temp.chk('NEGATIVE_CASH'), null, 'une écriture non validée ne compte pas dans la caisse');
select pg_temp.od('CAI-1', 'Sortie sans recette', '6051', '5711', 700);
select pg_temp.login(9);
select public.decide_manual_entry(e.id, 'POSTED', null) from public.accounting_entries e where e.status = 'TO_VALIDATE';
select is(pg_temp.chk('TO_VALIDATE'), null, 'plus rien à valider');
select is(pg_temp.chk('NEGATIVE_CASH'), '1 avertit', 'une caisse créditrice est signalée');
select throws_ok($$select public.accounting_period_checks(gen_random_uuid())$$, 'P0002', null, 'mois inconnu');
select pg_temp.login(4);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 1000);
select pg_temp.login(9);
select is(pg_temp.chk('CASH_SESSIONS'), '1 bloque', 'une session de caisse ouverte bloque');
select pg_temp.login(4);
select public.close_cash_session((select id from public.cash_sessions where status = 'OPEN'), 400, 'Il manque 600');
select pg_temp.login(9);
select public.validate_cash_session((select id from public.cash_sessions where status = 'CLOSED'), 'Vu');
select is(pg_temp.chk('CASH_SESSIONS'), null, 'la session validée ne bloque plus');
select is(pg_temp.chk('TO_POST'), '1 bloque', 'son écart attend une décision');
select is((select party from public.accounting_to_post(pg_temp.fac()) where reason = 'DECIDE_SHORTAGE'),
          (select display_name::text from public.profiles where id = '00000000-0000-4000-8000-000000001004'), 'avec le nom du caissier');

select pg_temp.login(11);
select public.record_supplier_invoice(pg_temp.fac(), (select id from public.pharmacy_suppliers where name like 'Papeterie%'), 'F-365', current_date,
  '[{"description": "Papier", "quantity": 1, "unit_price": 900, "tax_rate": 0}]'::jsonb, 900, p_subject => 'Papier du mois');
select is(pg_temp.chk('SUPPLIER_INVOICES'), '1 avertit', 'une facture sans bon à payer est signalée');
select pg_temp.login(9);
select public.decide_supplier_invoice(i.id, 'APPROVED', 'Vu', i.updated_at, (select issues from public.supplier_invoice_follow_up(array[i.id])))
from public.supplier_invoices i where i.supplier_reference = 'F-365';
select is((select detail from public.accounting_to_post(pg_temp.fac()) where reason = 'CHOOSE_ACCOUNT'), 'Papier du mois', 'ce que paie la facture est dit au comptable');

select pg_temp.login(4);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 1000);
select public.close_cash_session((select id from public.cash_sessions where status = 'OPEN'), 1200, 'Il y a 200 de trop');
select pg_temp.login(9);
select public.validate_cash_session((select id from public.cash_sessions where status = 'CLOSED'), 'Vu');
select is(pg_temp.chk('FIRST_POSTING'), '1 bloque', 'une clôture ne lance pas le premier passage');
select is(pg_temp.chk('READY'), null, 'qui n''est donc pas annoncé comme prêt');
select pg_temp.login(11);
select is((public.post_pending_entries(pg_temp.fac()) ->> 'posted')::int, 1, 'le comptable lance le premier passage');
select pg_temp.login(4);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 1000);
select public.close_cash_session((select id from public.cash_sessions where status = 'OPEN'), 1300, 'Il y a 300 de trop');
select pg_temp.login(9);
select public.validate_cash_session((select id from public.cash_sessions where status = 'CLOSED'), 'Vu');
select is(pg_temp.chk('READY'), '1 avertit', 'un document prêt n''empêche pas la clôture, qui le passe d''abord');
select is(pg_temp.chk('TO_POST'), '2 bloque', 'un compte à choisir et un manque à décider la bloquent');
select is(pg_temp.chk('OPEN_TRANSFERS'), null, 'pas de virement en suspens');
select pg_temp.login(11);
select pg_temp.od('VERS-1', 'Versement à la banque', '585', '5711', 100);
select pg_temp.login(9);
select public.decide_manual_entry(e.id, 'POSTED', null) from public.accounting_entries e where e.status = 'TO_VALIDATE';
select is(pg_temp.chk('OPEN_TRANSFERS'), '1 avertit', 'un versement sans son arrivée en banque est signalé');

select * from finish();
rollback;
