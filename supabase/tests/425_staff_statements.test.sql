-- Ressources humaines : états de la CNSS et des impôts, factures des prestataires, paies réglées avant la comptabilité.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 4 caisse · 9 DF · 11 comptable · 12 directrice · 18 radiologue, prestataire · 20 acheteur · 21 RH
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.emp(p_last text) returns uuid language sql security definer as $$ select e.id from public.employees e where e.last_name = p_last $$;
create function pg_temp.m() returns date language sql as $$ select date_trunc('month', current_date)::date $$;
create function pg_temp.pm() returns date language sql as $$ select (date_trunc('month', current_date) - interval '1 month')::date $$;
create function pg_temp.slip(p_last text) returns public.payslips language sql security definer as $$ select s.* from public.payslips s where s.employee_id = pg_temp.emp(p_last) order by s.month desc limit 1 $$;
create function pg_temp.run() returns public.payroll_runs language sql security definer as $$ select r.* from public.payroll_runs r where r.status <> 'CANCELLED' order by r.month desc limit 1 $$;
create function pg_temp.work(p_last text, p_day date, p_hours int) returns void language sql security definer as $$
  insert into public.attendances (organization_id, facility_id, employee_id, clocked_in_at, clocked_out_at)
  select organization_id, facility_id, id, (p_day + time '20:00') at time zone 'Africa/Porto-Novo', (p_day + time '20:00') at time zone 'Africa/Porto-Novo' + make_interval(hours => p_hours) from public.employees where last_name = p_last
$$;
create function pg_temp.sums() returns bigint[] language sql security definer as $$
  select array[sum(net), sum((data ->> 'cnss')::bigint + (data ->> 'cnss_employer')::bigint + (data ->> 'cnss_family')::bigint + (data ->> 'cnss_accident')::bigint),
               sum((data ->> 'tax')::bigint + (data ->> 'tv_fee')::bigint + (data ->> 'vps')::bigint)]::bigint[] from public.payslips where run_id = (pg_temp.run()).id
$$;
create function pg_temp.bill(p_ref text, p_sessions int, p_total bigint, p_same boolean default null, p_key uuid default null, p_aib bigint default 0) returns uuid language sql as $$
  select public.record_provider_invoice(pg_temp.emp('Zinsou'), pg_temp.pm(), p_sessions, p_ref, current_date, current_date + 10, p_total, p_aib, p_same, p_key)
$$;
create function pg_temp.ff(p_ref text) returns public.supplier_invoices language sql security definer as $$ select i.* from public.supplier_invoices i where i.supplier_reference = p_ref $$;
create function pg_temp.issues(p_ref text) returns text[] language sql security definer as $$ select array(select i ->> 'code' from jsonb_array_elements(app.supplier_invoice_issues(pg_temp.ff(p_ref))) with ordinality k (i, n) order by n) $$;
create function pg_temp.decide(p_ref text, p_reason text default null) returns text language sql as $$
  select (public.decide_supplier_invoice((pg_temp.ff(p_ref)).id, 'APPROVED', p_reason, (pg_temp.ff(p_ref)).updated_at, (select issues from public.supplier_invoice_follow_up(array[(pg_temp.ff(p_ref)).id])))).status::text
$$;
create function pg_temp.state(p_from date, p_to date) returns jsonb language sql as $$ select public.payroll_statement(pg_temp.fac(), p_from, p_to) $$;
create function pg_temp.total(p_state jsonb, p_keys text[]) returns bigint language sql as $$ select sum((r ->> k)::bigint)::bigint from jsonb_array_elements(p_state -> 'rows') r, unnest(p_keys) k $$;
grant execute on all functions in schema pg_temp to authenticated;

alter table public.shifts disable trigger guard_delete;
delete from public.shifts;
alter table public.employment_contracts disable trigger user;
alter table public.contract_terms disable trigger user;
update public.employees set hire_date = '2015-01-01';
update public.employment_contracts set start_date = '2015-01-01';
update public.contract_terms set effective_date = '2015-01-01';
update public.payroll_rates set cnss_accident = 1;

-- Vacations pointées ------------------------------------------------------------------
select pg_temp.work('Zinsou', pg_temp.pm() + 1, 5);
select pg_temp.work('Zinsou', pg_temp.pm() + 8, 5);
-- La garde du dernier soir finit le mois suivant : elle compte au jour de l'arrivée.
select pg_temp.work('Zinsou', pg_temp.m() - 1, 8);
insert into public.attendances (organization_id, facility_id, employee_id, clocked_in_at) select organization_id, facility_id, id, (pg_temp.pm() + time '08:00') at time zone 'Africa/Porto-Novo' from public.employees where last_name = 'Zinsou';
set local role authenticated;
select pg_temp.login(11);
select is((select array[sessions, amount, unfinished]::bigint[] from public.provider_months(pg_temp.fac()) where month = pg_temp.pm()), array[3, 120000, 1]::bigint[], 'trois vacations, une arrivée sans départ');
select is((select count(*)::int from public.provider_months(pg_temp.fac()) where sessions = 0), 2, 'sans pointage, les derniers mois du contrat restent proposés');
select is((select jsonb_array_length(public.provider_session_list(pg_temp.emp('Zinsou'), pg_temp.pm()) -> 'sessions')), 3, 'le relevé donne chaque venue');
select throws_ok($$select public.provider_session_list(pg_temp.emp('Zinsou'), pg_temp.pm() + 1)$$, '22023', null, 'un mois entier');
select pg_temp.login(4);
select throws_ok($$select * from public.provider_months(pg_temp.fac())$$, '42501', null, 'le caissier ne lit pas les vacations');
select throws_ok($$select public.provider_session_list(pg_temp.emp('Zinsou'), pg_temp.pm())$$, '42501', null, 'ni le relevé');
select throws_ok($$select pg_temp.bill('H-1', 3, 120000)$$, '42501', null, 'ni ne saisit de facture');
select throws_ok($$select public.provider_session_list(gen_random_uuid(), pg_temp.pm())$$, '42501', null, 'dossier inconnu');
-- Tarif changé au mois suivant : chaque venue au tarif de son jour.
reset role;
savepoint raise;
insert into public.contract_terms (organization_id, facility_id, contract_id, term_number, effective_date, base_salary, reason, status)
select organization_id, facility_id, id, 2, pg_temp.m(), 50000, 'nouveau tarif', 'ACTIVE' from public.employment_contracts where employee_id = pg_temp.emp('Zinsou');
select pg_temp.work('Zinsou', pg_temp.m(), 5);
select is((select array_agg(amount order by amount) from (select (app.month_sessions(pg_temp.emp('Zinsou'), x)).amount from unnest(array[pg_temp.pm(), pg_temp.m()]) x) y), array[50000, 120000]::bigint[], 'le nouveau tarif dès son jour');
rollback to raise;

-- Factures ----------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(21);
select throws_ok($$select pg_temp.bill('H-1', 3, 120000)$$, '42501', null, 'les RH ne saisissent pas de facture');
select pg_temp.login(11);
select throws_ok($$select public.record_provider_invoice(pg_temp.emp('Tossou'), pg_temp.pm(), 1, 'H-1', current_date, current_date, 1000)$$, '22023', null, 'un salarié ne facture pas');
select throws_ok($$select public.record_provider_invoice(pg_temp.emp('Zinsou'), (pg_temp.m() + interval '1 month')::date, 1, 'H-1', current_date, current_date, 1000)$$, '22023', null, 'pas un mois à venir');
select throws_ok($$select public.record_provider_invoice(pg_temp.emp('Zinsou'), pg_temp.pm(), 1, 'H-1', pg_temp.pm() - 1, current_date, 1000)$$, '22023', null, 'pas datée avant les vacations');
select throws_ok($$select public.record_provider_invoice(pg_temp.emp('Zinsou'), pg_temp.pm(), 1, 'H-1', current_date, null, 1000)$$, '22023', null, 'à payer avant quand ?');
select throws_ok($$select pg_temp.bill('H-1', 0, 1000)$$, '22023', null, 'au moins une vacation');
select throws_ok($$select pg_temp.bill('H-1', 1, 0)$$, '22023', null, 'un montant');
select throws_ok($$select pg_temp.bill('H-1', 1, 1000, null, null, 1000)$$, '22023', null, 'l''AIB n''est pas toute la facture');
reset role;
savepoint homonym;
insert into public.pharmacy_suppliers (organization_id, name, supplier_type, status, approved_by, approved_at, supplies_health_products)
select organization_id, upper(last_name || ' ' || first_name), 'OTHER', 'APPROVED', '00000000-0000-4000-8000-000000001020', now(), false from public.employees where last_name = 'Zinsou';
set local role authenticated;
select is((select same_name from public.provider_months(pg_temp.fac()) limit 1), true, 'un fournisseur du même nom se signale');
select throws_ok($$select pg_temp.bill('H-1', 3, 120000)$$, '22023', null, 'même personne ou non ?');
select throws_like($$select public.record_supplier_invoice(pg_temp.fac(), (select id from public.pharmacy_suppliers where upper(name) like 'ZINSOU%'), 'A-1', current_date, '[{"description":"Vacations","quantity":9,"unit_price":40000}]', 360000, p_due_date => current_date, p_subject => 'x')$$,
  '%prestataire du personnel%', 'son nom alerte aussi avant sa première facture');
savepoint same;
select lives_ok($$select pg_temp.bill('H-1', 3, 120000, true)$$, 'la même');
select is((select count(*)::int from public.pharmacy_suppliers where upper(name) like 'ZINSOU%'), 1, 'sa fiche sert');
rollback to same;
select lives_ok($$select pg_temp.bill('H-1', 3, 120000, false)$$, 'une autre');
select ok((pg_temp.ff('H-1')).supplier_name like '%(%)', 'le matricule les distingue');
reset role;
rollback to homonym;
set local role authenticated;

select lives_ok($$select pg_temp.bill('H-1', 3, 120000, null, '00000000-0000-4000-9000-000000000001')$$, 'facture saisie');
select is(pg_temp.bill('H-1', 3, 120000, null, '00000000-0000-4000-9000-000000000001'), (pg_temp.ff('H-1')).id, 'envoyée deux fois : une seule');
select throws_ok($$select pg_temp.bill('H-1', 3, 120000)$$, '23505', null, 'le même numéro ne se saisit pas deux fois');
select is(pg_temp.issues('H-1'), array[]::text[], 'conforme aux pointages : aucun écart');
select is((select invoices -> 0 ->> 'status' from public.provider_months(pg_temp.fac()) where month = pg_temp.pm()), 'TO_APPROVE', 'elle se suit sur le mois');
select lives_ok($$select pg_temp.bill('H-2', 1, 50000)$$, 'une autre facture du même mois');
select is(pg_temp.issues('H-2'), array['SESSIONS', 'SESSION_AMOUNT'], 'quatre vacations facturées pour trois pointées, la dernière plus chère');
select is(pg_temp.issues('H-1'), array[]::text[], 'la première reste sans écart');
select lives_ok($$select pg_temp.bill('H-3', 7, 100001, null, null, 3001)$$, 'prix qui ne tombe pas juste, avec AIB');
select is((select array[subtotal, aib_amount, rounding, total_amount]::bigint[] from public.supplier_invoices where supplier_reference = 'H-3'), array[97000, 3001, 0, 100001]::bigint[], 'l''AIB reste à part');
select lives_ok($$select public.cancel_supplier_invoice((pg_temp.ff('H-3')).id, 'essai')$$, 'annulée');
select is((select jsonb_array_length(invoices) from public.provider_months(pg_temp.fac()) where month = pg_temp.pm()), 2, 'elle quitte le mois');
-- La saisie ordinaire ne contourne pas les pointages.
select throws_ok($$select public.record_supplier_invoice(pg_temp.fac(), (pg_temp.ff('H-1')).supplier_id, 'A-1', current_date, '[{"description":"Vacations","quantity":9,"unit_price":40000}]', 360000, p_due_date => current_date, p_subject => 'x')$$,
  '22023', null, 'un prestataire ne se saisit pas dans les achats');
savepoint fix;
select pg_temp.login(9);
select public.decide_supplier_invoice((pg_temp.ff('H-2')).id, 'REFUSED', 'trop cher', (pg_temp.ff('H-2')).updated_at, (select issues from public.supplier_invoice_follow_up(array[(pg_temp.ff('H-2')).id])));
select pg_temp.login(11);
select lives_ok($$select public.record_provider_invoice(pg_temp.emp('Zinsou'), pg_temp.pm(), 1, 'H-2B', current_date, current_date, 45000, p_replaces_id => (pg_temp.ff('H-2')).id)$$, 'la refusée se corrige ici');
select is((select replaced from public.supplier_invoice_follow_up(array[(pg_temp.ff('H-2')).id])), true, 'le lien est gardé');
select is(pg_temp.issues('H-2B'), array['SESSIONS', 'SESSION_AMOUNT'], 'et les contrôles aussi');
select throws_ok($$select public.record_provider_invoice(pg_temp.emp('Zinsou'), pg_temp.pm(), 1, 'H-2C', current_date, current_date, 45000, p_replaces_id => gen_random_uuid())$$, '22023', null, 'pas la facture d''un autre');
rollback to fix;
savepoint dear;
select public.cancel_supplier_invoice((pg_temp.ff('H-1')).id, 'x'), public.cancel_supplier_invoice((pg_temp.ff('H-2')).id, 'x');
select pg_temp.bill('H-4', 2, 100000);
select is(pg_temp.issues('H-4'), array['SESSION_AMOUNT'], 'deux vacations au-dessus du tarif');
select public.cancel_supplier_invoice((pg_temp.ff('H-4')).id, 'x');
select pg_temp.bill('H-5', 2, 83000, null, null, 3000);
select is(pg_temp.issues('H-5'), array[]::text[], 'l''AIB n''est pas un dépassement');
select public.cancel_supplier_invoice((pg_temp.ff('H-5')).id, 'x');
select pg_temp.bill('H-6', 4, 900000);
select is(pg_temp.issues('H-6'), array['SESSIONS', 'SESSION_AMOUNT'], 'trop de vacations et trop cher : les deux se lisent');
select public.cancel_supplier_invoice((pg_temp.ff('H-6')).id, 'x');
select pg_temp.bill('H-7', 2, 80000);
select public.record_provider_invoice(pg_temp.emp('Zinsou'), pg_temp.m(), 2, 'H-8', current_date, current_date, 80000);
select is(pg_temp.issues('H-8'), array['SESSIONS'], 'le même montant pour un autre mois n''est pas un doublon ; rien de pointé se voit');
select public.cancel_supplier_invoice((pg_temp.ff('H-8')).id, 'x');
select pg_temp.login(9);
select public.decide_supplier_invoice((pg_temp.ff('H-7')).id, 'REFUSED', 'papier illisible', (pg_temp.ff('H-7')).updated_at, (select issues from public.supplier_invoice_follow_up(array[(pg_temp.ff('H-7')).id])));
select pg_temp.login(11);
select public.record_provider_invoice(pg_temp.emp('Zinsou'), pg_temp.m(), 2, 'H-8B', current_date, current_date, 80000);
select is(pg_temp.issues('H-8B'), array['SESSIONS'], 'le refus d''un mois ne vise pas l''autre');
select pg_temp.bill('H-7B', 2, 80000);
select pg_temp.bill('H-10', 2, 80000);
select ok('DUPLICATE' = any (pg_temp.issues('H-10')), 'pour le même mois, si');
rollback to dear;
set local role authenticated;

-- Personne ne décide seul pour soi
select pg_temp.login(9);
select throws_ok($$select public.decide_supplier_invoice((pg_temp.ff('H-2')).id, 'APPROVED', null, (pg_temp.ff('H-2')).updated_at, (select issues from public.supplier_invoice_follow_up(array[(pg_temp.ff('H-2')).id])))$$, '22023', null, 'un écart s''explique');
reset role;
savepoint own;
alter table public.employees disable trigger user;
update public.employees set profile_id = null where profile_id = '00000000-0000-4000-8000-000000001009';
update public.employees set profile_id = '00000000-0000-4000-8000-000000001009' where last_name = 'Zinsou';
set local role authenticated;
select is((select missing from public.supplier_invoice_follow_up(array[(pg_temp.ff('H-1')).id])), array['FINANCE', 'DIRECTION'], 'le directeur financier est le prestataire : il faut aussi la direction');
select is(pg_temp.decide('H-1'), 'TO_APPROVE', 'son accord ne suffit pas');
select pg_temp.login(12);
select is(pg_temp.decide('H-1'), 'APPROVED', 'avec la directrice, si');
reset role;
rollback to own;
alter table public.employees disable trigger user;
update public.employees set profile_id = null where profile_id = '00000000-0000-4000-8000-000000001009';
set local role authenticated;
select pg_temp.login(9);
select throws_ok($$select pg_temp.decide('H-1')$$, '42501', null, 'un compte sans dossier ne décide pas de la facture d''un prestataire');
reset role;
update public.employees set profile_id = null where last_name = 'Zinsou';
update public.employees set profile_id = null where profile_id = '00000000-0000-4000-8000-000000001011';
update public.employees set profile_id = '00000000-0000-4000-8000-000000001011' where last_name = 'Zinsou';
set local role authenticated;
select pg_temp.login(11);
select throws_ok($$select pg_temp.bill('H-9', 1, 1000)$$, '42501', null, 'ni le comptable ne saisit la sienne');
reset role;
rollback to own;
set local role authenticated;
select is(pg_temp.decide('H-1'), 'APPROVED', 'bon à payer');
select pg_temp.login(11);
select public.record_supplier_payment(pg_temp.fac(), (pg_temp.ff('H-1')).supplier_id, 'TRANSFER', (select id from public.accounting_accounts where account_number = '5211'), null, null,
  jsonb_build_array(jsonb_build_object('invoice_id', (pg_temp.ff('H-1')).id, 'amount', 120000)));
reset role;
savepoint pay;
alter table public.employees disable trigger user;
update public.employees set profile_id = null where profile_id = '00000000-0000-4000-8000-000000001012';
update public.employees set profile_id = '00000000-0000-4000-8000-000000001012' where last_name = 'Zinsou';
set local role authenticated;
select pg_temp.login(12);
select throws_ok($$select public.sign_supplier_payment(id, 'SIGNED') from public.supplier_payments$$, '42501', null, 'la directrice ne signe pas seule son paiement');
select pg_temp.login(9);
select lives_ok($$select public.sign_supplier_payment(id, 'SIGNED') from public.supplier_payments$$, 'l''autre signataire, si');
reset role;
rollback to pay;
set local role authenticated;
select pg_temp.login(20);
select pg_temp.login(11);
select public.record_provider_invoice(pg_temp.emp('Zinsou'), pg_temp.m(), 1, 'H-11', current_date, current_date, 40000);
select pg_temp.login(9);
select is(pg_temp.decide('H-11', 'pointage oublié'), 'APPROVED', 'petite facture');
select pg_temp.login(11);
select public.record_supplier_payment(pg_temp.fac(), (pg_temp.ff('H-11')).supplier_id, 'CASH', null, null, 'Zinsou Aurélie',
  jsonb_build_array(jsonb_build_object('invoice_id', (pg_temp.ff('H-11')).id, 'amount', 40000)));
reset role;
alter table public.employees disable trigger user;
savepoint cash;
update public.employees set profile_id = null where profile_id = '00000000-0000-4000-8000-000000001004';
update public.employees set profile_id = '00000000-0000-4000-8000-000000001004' where last_name = 'Zinsou';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000001004","role":"authenticated"}', true);
select throws_like($$update public.supplier_payments set status = 'PAID', paid_on = current_date, paid_at = now(), paid_by = auth.uid() where method = 'CASH'$$, '%pour vous%', 'le caissier ne se remet pas son argent');
rollback to cash;
alter table public.employees enable trigger user;
set local role authenticated;
select pg_temp.login(20);
select is((select count(*)::int from public.provider_invoices), 0, 'l''acheteur ne lit pas les vacations facturées');
select throws_ok($$delete from public.provider_invoices$$, '42501', null, 'aucune écriture directe');

-- États --------------------------------------------------------------------------------
select pg_temp.login(21);
select public.open_payroll(pg_temp.fac(), pg_temp.m());
select pg_temp.login(11);
select is(jsonb_array_length(pg_temp.state(pg_temp.m(), pg_temp.m()) -> 'rows'), 0, 'une paie en préparation n''y est pas');
select is(pg_temp.state(pg_temp.m(), pg_temp.m()) #>> '{months,0,is_validated}', 'false', 'et le mois est signalé');
select pg_temp.login(21);
do $$
declare v_out jsonb;
begin
  v_out := public.submit_payroll((pg_temp.run()).id, (pg_temp.run()).calculated_at);
  if v_out ->> 'result' = 'TO_CONFIRM' then v_out := public.submit_payroll((pg_temp.run()).id, (v_out ->> 'calculated_at')::timestamptz); end if;
  if v_out ->> 'result' <> 'SENT' then raise exception 'pas envoyée : %', v_out; end if;
end $$;
select pg_temp.login(9);
select public.decide_payroll((pg_temp.run()).id, 'VALIDATE', null, (pg_temp.sums())[1], (pg_temp.run()).submitted_at);
select pg_temp.login(11);
select is(pg_temp.total(pg_temp.state(pg_temp.m(), pg_temp.m()), array['cnss', 'cnss_employer', 'cnss_family', 'cnss_accident']), (pg_temp.sums())[2], 'l''état CNSS fait la somme à payer');
select is(pg_temp.total(pg_temp.state(pg_temp.m(), pg_temp.m()), array['tax', 'tv_fee', 'vps']), (pg_temp.sums())[3], 'l''état des impôts aussi');
select is((select amount from public.staff_to_pay(pg_temp.fac()) where kind = 'CNSS'), (pg_temp.sums())[2], 'comme dans les paiements');
select is(jsonb_array_length(pg_temp.state((pg_temp.m() - interval '11 months')::date, pg_temp.m()) -> 'months'), 12, 'une année');
select ok(not (pg_temp.state(pg_temp.m(), pg_temp.m()) -> 'rows' -> 0) ?| array['net', 'deductions'], 'ni le net ni les retenues n''y sont');
select throws_ok($$select pg_temp.state((pg_temp.m() - interval '12 months')::date, pg_temp.m())$$, '22023', null, 'pas treize mois');
select throws_ok($$select pg_temp.state(pg_temp.m(), pg_temp.pm())$$, '22023', null, 'dans l''ordre');
select throws_ok($$select pg_temp.state(null, pg_temp.pm())$$, '22023', null, 'deux mois');
select throws_ok($$select public.set_employer_number('CNSS', ' ')$$, '22023', null, 'numéro vide');
select throws_ok($$select public.set_employer_number('X', '1')$$, '22023', null, 'quel numéro ?');
select lives_ok($$select public.set_employer_number('TAX', '3201900000000')$$, 'numéro IFU de la clinique');
select lives_ok($$select public.set_employer_number('CNSS', 'EMP-1')$$, 'numéro d''employeur');
select lives_ok($$select public.set_employer_number('CNSS', 'EMP-2')$$, 'corrigé');
select is(pg_temp.state(pg_temp.m(), pg_temp.m()) #>> '{employer,cnss_number}', 'EMP-2', 'il est en tête de l''état');
select is(pg_temp.state(pg_temp.m(), pg_temp.m()) #>> '{employer,tax_id}', '3201900000000', 'le numéro IFU aussi');
select pg_temp.login(12);
select throws_ok($$select public.set_employer_number('CNSS', 'EMP-3')$$, '42501', null, 'pas la directrice');
select pg_temp.login(4);
select throws_ok($$select pg_temp.state(pg_temp.m(), pg_temp.m())$$, '42501', null, 'le caissier ne lit pas les états');
select is((select count(*)::int from public.payroll_employer), 0, 'ni le numéro');

-- Payé avant la comptabilité ----------------------------------------------------------
select pg_temp.login(9);
select throws_ok($$select public.settle_staff_dues(pg_temp.fac(), 'CNSS', array[(pg_temp.run()).id], current_date, 'virement')$$, '22023', null, 'la comptabilité tournait déjà : le paiement se prépare');
reset role;
alter table public.accounting_settings disable trigger user;
update public.accounting_settings set start_date = current_date + 1;
alter table public.accounting_settings enable trigger user;
set local role authenticated;
select pg_temp.login(11);
select throws_ok($$select public.settle_staff_dues(pg_temp.fac(), 'CNSS', array[(pg_temp.run()).id], current_date, 'virement')$$, '42501', null, 'pas le comptable');
select pg_temp.login(9);
select throws_ok($$select public.settle_staff_dues(pg_temp.fac(), 'CNSS', array[(pg_temp.run()).id], current_date, ' ')$$, '22023', null, 'comment ?');
select throws_ok($$select public.settle_staff_dues(pg_temp.fac(), 'CNSS', array[(pg_temp.run()).id], pg_temp.m() - 1, 'virement')$$, '22023', null, 'pas avant le mois payé');
select throws_ok($$select public.settle_staff_dues(pg_temp.fac(), 'ADVANCE', array[gen_random_uuid()], current_date, 'virement')$$, '22023', null, 'pas une avance');
select throws_ok($$select public.settle_staff_dues(pg_temp.fac(), 'SALARY', array[(pg_temp.run()).id], current_date, 'virement')$$, '40001', null, 'une paie n''est pas un bulletin');
select lives_ok($$select public.settle_staff_dues(pg_temp.fac(), 'CNSS', array[(pg_temp.run()).id], current_date, 'virement du 5')$$, 'CNSS déjà payée');
reset role;
select throws_ok($$update public.accounting_settings set start_date = current_date - 5$$, '22023', null, 'le départ ne recule pas derrière une paie notée payée');
set local role authenticated;
select throws_ok($$select public.settle_staff_dues(pg_temp.fac(), 'CNSS', array[(pg_temp.run()).id], current_date, 'encore')$$, '40001', null, 'une seule fois');
select lives_ok($$select public.settle_staff_dues(pg_temp.fac(), 'SALARY', array[(pg_temp.slip('Tossou')).id, (pg_temp.slip('Caisse')).id], current_date, 'espèces')$$, 'deux salaires');
select is((select count(*)::int from public.staff_to_pay(pg_temp.fac()) where kind = 'CNSS' or target_id = (pg_temp.slip('Tossou')).id), 0, 'plus rien à payer');
select is((select count(*)::int from public.staff_to_pay(pg_temp.fac()) where kind = 'TAX'), 1, 'les impôts restent dus');
select is((select array[amount::text, reason] from public.list_settled_staff_dues(pg_temp.fac()) where kind = 'CNSS'), array[(pg_temp.sums())[2]::text, 'virement du 5'], 'la liste le dit');
select pg_temp.login(11);
select throws_ok($$select public.record_staff_payment(pg_temp.fac(), 'CNSS', array[(pg_temp.run()).id], 'TRANSFER', (select id from public.accounting_accounts where account_number = '5211'), null)$$, '40001', null, 'elle ne se paie plus');
select throws_ok($$select public.unsettle_staff_due(id) from public.list_settled_staff_dues(pg_temp.fac())$$, '42501', null, 'seul le directeur financier revient en arrière');
select pg_temp.login(9);
select lives_ok($$select public.unsettle_staff_due(id) from public.list_settled_staff_dues(pg_temp.fac()) where kind = 'CNSS'$$, 'remise à payer');
select is((select count(*)::int from public.staff_to_pay(pg_temp.fac()) where kind = 'CNSS'), 1, 'de nouveau due');
select throws_ok($$select public.unsettle_staff_due(gen_random_uuid())$$, '42501', null, 'ligne inconnue');

select * from finish();
rollback;
