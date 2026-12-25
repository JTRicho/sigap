-- Ressources humaines : avances, retenue par la paie, paiements du personnel, caisse, écritures, secret des salaires.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil · 4 caisse · 9 DF · 11 comptable · 12 directrice · 21 RH
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.emp(p_last text) returns uuid language sql security definer as $$ select e.id from public.employees e where e.last_name = p_last $$;
create function pg_temp.last(p_n int) returns text language sql security definer as $$ select e.last_name::text from public.employees e where e.profile_id = ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid $$;
create function pg_temp.acc(p_number text) returns uuid language sql security definer as $$ select id from public.accounting_accounts where account_number = p_number $$;
create function pg_temp.m() returns date language sql as $$ select date_trunc('month', current_date)::date $$;
create function pg_temp.adv(p_last text) returns public.salary_advances language sql security definer as $$ select a.* from public.salary_advances a where a.employee_id = pg_temp.emp(p_last) order by a.created_at desc, a.status desc limit 1 $$;
create function pg_temp.pp(p_note text) returns public.staff_payments language sql security definer as $$ select p.* from public.staff_payments p where p.notes = p_note $$;
create function pg_temp.slip(p_last text) returns public.payslips language sql security definer as $$ select s.* from public.payslips s where s.employee_id = pg_temp.emp(p_last) order by s.month desc limit 1 $$;
create function pg_temp.run() returns public.payroll_runs language sql security definer as $$ select r.* from public.payroll_runs r where r.status <> 'CANCELLED' order by r.month desc limit 1 $$;
create function pg_temp.ask(p_last text, p_amount bigint, p_months int default 1) returns uuid language sql as $$ select public.request_salary_advance(pg_temp.emp(p_last), p_amount, p_months) $$;
create function pg_temp.pay(p_note text, p_kind text, p_targets uuid[], p_method text default 'TRANSFER', p_key uuid default null) returns uuid language sql as $$
  select public.record_staff_payment(pg_temp.fac(), p_kind, p_targets, p_method, case p_method when 'CASH' then null when 'MOBILE_MONEY' then pg_temp.acc('552') else pg_temp.acc('5211') end,
                                     case when p_method = 'CHEQUE' then 'CHQ-' || p_note end, p_note, p_key)
$$;
create function pg_temp.sums() returns bigint[] language sql security definer as $$
  select array[sum(net), sum((data ->> 'cnss')::bigint + (data ->> 'cnss_employer')::bigint + (data ->> 'cnss_family')::bigint + (data ->> 'cnss_accident')::bigint),
               sum((data ->> 'tax')::bigint + (data ->> 'tv_fee')::bigint + (data ->> 'vps')::bigint)]::bigint[] from public.payslips where run_id = (pg_temp.run()).id
$$;
-- Soldes (débit - crédit) des écritures d'un document, par compte.
create function pg_temp.entry(p_type text, p_id uuid, p_event text default 'POST') returns jsonb language sql security definer as $$
  select jsonb_object_agg(x.n, x.b) from (select a.account_number as n, sum(l.debit - l.credit) as b from public.accounting_entries e join public.accounting_entry_lines l on l.accounting_entry_id = e.id
    join public.accounting_accounts a on a.id = l.account_id where e.source_type = p_type and e.source_id = p_id and e.source_event = p_event group by 1) x
$$;
create function pg_temp.balance(p_number text) returns bigint language sql security definer as $$
  select coalesce(sum(l.debit - l.credit), 0)::bigint from public.accounting_entry_lines l where l.account_id = pg_temp.acc(p_number)
$$;
create function pg_temp.validate() returns void language plpgsql as $$
declare v_id uuid := (pg_temp.run()).id; v_at timestamptz := (pg_temp.run()).calculated_at; v_out jsonb;
begin
  perform pg_temp.login(21);
  v_out := public.submit_payroll(v_id, v_at);
  if v_out ->> 'result' = 'TO_CONFIRM' then v_out := public.submit_payroll(v_id, (v_out ->> 'calculated_at')::timestamptz); end if;
  if v_out ->> 'result' <> 'SENT' then raise exception 'pas envoyée : %', v_out; end if;
end $$;
create function pg_temp.accept() returns void language sql as $$ select public.decide_payroll((pg_temp.run()).id, 'VALIDATE', null, (pg_temp.sums())[1], (pg_temp.run()).submitted_at) $$;
grant execute on all functions in schema pg_temp to authenticated;

alter table public.shifts disable trigger guard_delete;
delete from public.shifts;
alter table public.employment_contracts disable trigger user;
alter table public.contract_terms disable trigger user;
update public.employees set hire_date = '2015-01-01';
update public.employment_contracts set start_date = '2015-01-01';
update public.contract_terms set effective_date = '2015-01-01';
update public.contract_terms set base_salary = 300000 where contract_id in (select id from public.employment_contracts where employee_id in (pg_temp.emp('Caisse'), pg_temp.emp('Tossou')));
update public.payroll_rates set cnss_accident = 1;

select is((select array[(select a.auxiliary_type from public.accounting_accounts a where a.account_number = '422'), (select a.auxiliary_type from public.accounting_accounts a where a.account_number = '421')]),
          array[null, 'STAFF']::varchar[], '422 en un montant, 421 par agent');
select is((select count(*)::int from public.accounting_entry_templates where is_active and name like '%alaire%'), 0, 'les modèles de salaire ne servent plus');

-- Demander ------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(4);
select is((select array[base_salary, allowed, available] from public.salary_advance_room(pg_temp.emp('Caisse'))), array[300000, 150000, 150000]::bigint[], 'la moitié du salaire de base au départ');
select throws_ok($$select pg_temp.ask('Caisse', 150001)$$, '22023', null, 'au-delà de la limite');
select throws_ok($$select pg_temp.ask('Caisse', 1000, 4)$$, '22023', null, 'trop de paies');
select throws_ok($$select pg_temp.ask('Caisse', 0)$$, '22023', null, 'pas de montant nul');
select throws_ok($$select pg_temp.ask('Tossou', 1000)$$, '42501', null, 'jamais pour un collègue');
select throws_ok($$select public.salary_advance_room(pg_temp.emp('Tossou'))$$, 'P0002', null, 'ni lire sa limite');
select lives_ok($$select pg_temp.ask('Caisse', 100000, 2)$$, 'demande acceptée');
select throws_ok($$select pg_temp.ask('Caisse', 50001)$$, '22023', null, 'les demandes en cours comptent');
select throws_ok($$select public.decide_salary_advance((pg_temp.adv('Caisse')).id, 'APPROVED')$$, '42501', null, 'un caissier n''accorde rien');
select pg_temp.login(2);
select is((select count(*)::int from public.salary_advances), 0, 'personne ne lit les avances des autres');
select throws_ok($$select public.decide_salary_advance((pg_temp.adv('Caisse')).id, 'APPROVED')$$, 'P0002', null, 'ni ne les trouve');
select throws_ok($$select * from public.list_salary_advances(pg_temp.fac())$$, '42501', null, 'ni leur liste');
select pg_temp.login(21);
select lives_ok($$select public.request_salary_advance(pg_temp.emp('Tossou'), 60000, 1, 'Raison privée')$$, 'les RH saisissent pour un agent sans compte');
select throws_ok($$select pg_temp.ask('Zinsou', 1000)$$, '22023', null, 'un prestataire n''a pas de salaire');
select throws_ok($$select public.set_salary_advance_rules(100, 3)$$, '42501', null, 'les RH ne règlent pas la limite');

-- Accorder ------------------------------------------------------------------------
select pg_temp.login(9);
select pg_temp.ask((select last_name from public.employees where profile_id = auth.uid()), 40000);
create temporary table own on commit drop as select a.id from public.salary_advances a where a.requested_by = '00000000-0000-4000-8000-000000001009';
grant select on own to authenticated;
select throws_ok($$select public.decide_salary_advance((select id from own), 'APPROVED')$$, '42501', null, 'le directeur financier ne s''accorde rien');
select is((select can_decide from public.list_salary_advances(pg_temp.fac()) where id = (select id from own)), false, 'et l''écran ne le propose pas');
select throws_ok($$select public.decide_salary_advance((pg_temp.adv('Caisse')).id, 'REFUSED')$$, '22023', null, 'un refus demande un motif');
select lives_ok($$select public.decide_salary_advance((pg_temp.adv('Caisse')).id, 'APPROVED')$$, 'accordée');
select throws_ok($$select public.decide_salary_advance((pg_temp.adv('Caisse')).id, 'REFUSED', 'x')$$, '40001', null, 'une seule fois');
select lives_ok($$select public.set_salary_advance_rules(10, 3)$$, 'limite baissée');
select throws_ok($$select public.decide_salary_advance((pg_temp.adv('Tossou')).id, 'APPROVED')$$, '22023', null, 'la limite du jour compte à l''accord');
select lives_ok($$select public.set_salary_advance_rules(50, 3)$$, 'limite remise');
select lives_ok($$select public.decide_salary_advance((pg_temp.adv('Tossou')).id, 'APPROVED')$$, 'accordée aussi');
select pg_temp.login(12);
select lives_ok($$select public.decide_salary_advance((select id from own), 'APPROVED')$$, 'la directrice accorde celle du directeur financier');

-- Payer les avances -------------------------------------------------------------------
select pg_temp.login(11);
select is((select count(*)::int from public.salary_advances), 0, 'le comptable ne lit pas les motifs dans la table');
select is((select count(reason)::int from public.list_salary_advances(pg_temp.fac())), 0, 'ni dans la liste');
select pg_temp.login(9);
select ok((select count(reason)::int from public.list_salary_advances(pg_temp.fac())) > 0, 'la direction, si');
-- Départ noté après l'accord : l'avance ne se prépare, ne se signe ni ne se remet plus.
reset role;
savepoint gone;
alter table public.employees disable trigger user;
update public.employees set departure_date = current_date, departure_reason = 'RESIGNATION' where id = pg_temp.emp('Tossou');
set local role authenticated;
select pg_temp.login(11);
select is((select is_stopped from public.staff_to_pay(pg_temp.fac()) where target_id = (pg_temp.adv('Tossou')).id), true, 'départ : signalé au comptable');
select throws_ok($$select pg_temp.pay('X', 'ADVANCE', array[(pg_temp.adv('Tossou')).id], 'CASH')$$, '22023', null, 'départ : avance plus payable');
reset role;
rollback to gone;
set local role authenticated;
select pg_temp.login(21);
select throws_ok($$select pg_temp.pay('X', 'ADVANCE', array[(pg_temp.adv('Caisse')).id])$$, '42501', null, 'les RH ne paient pas');
select pg_temp.login(4);
select throws_ok($$select * from public.staff_to_pay(pg_temp.fac())$$, '42501', null, 'un caissier ne lit pas ce qui est dû');
select pg_temp.login(11);
select is((select count(*)::int from public.staff_to_pay(pg_temp.fac())), 3, 'trois avances à payer');
select throws_ok($$select pg_temp.pay('X', 'ADVANCE', array[(pg_temp.adv('Caisse')).id], 'CASH')$$, '22023', null, '100 000 ne se paie pas en espèces');
select throws_ok($$select pg_temp.pay('X', 'SALARY', array[(pg_temp.adv('Caisse')).id])$$, '40001', null, 'une avance n''est pas un salaire');
select lives_ok($$select pg_temp.pay('A1', 'ADVANCE', array[(pg_temp.adv('Caisse')).id], 'CHEQUE', '00000000-0000-4000-9000-000000000001')$$, 'chèque préparé');
select is(pg_temp.pay('A1', 'ADVANCE', array[(pg_temp.adv('Caisse')).id], 'CHEQUE', '00000000-0000-4000-9000-000000000001'), (pg_temp.pp('A1')).id, 'envoyé deux fois : un seul paiement');
select throws_ok($$select pg_temp.pay('X', 'ADVANCE', array[(pg_temp.adv('Caisse')).id])$$, '40001', null, 'jamais payée deux fois');
select throws_ok($$select public.sign_staff_payment((pg_temp.pp('A1')).id, 'SIGNED')$$, '42501', null, 'qui prépare ne signe pas');
select throws_ok($$select public.complete_staff_payment((pg_temp.pp('A1')).id, current_date, 'CHQ-A1')$$, '40001', null, 'pas avant la signature');
select lives_ok($$select pg_temp.pay('A2', 'ADVANCE', array[(select id from own)])$$, 'avance du directeur financier');
select pg_temp.login(4);
select throws_ok($$select public.cancel_salary_advance((pg_temp.adv('Caisse')).id)$$, '22023', null, 'un chèque est préparé : trop tard pour renoncer');
select pg_temp.login(9);
select throws_ok($$select public.sign_staff_payment((pg_temp.pp('A2')).id, 'SIGNED')$$, '42501', null, 'il ne signe pas seul un paiement pour lui');
select lives_ok($$select public.sign_staff_payment((pg_temp.pp('A1')).id, 'SIGNED')$$, 'il signe celui du caissier');
select pg_temp.login(12);
select lives_ok($$select public.sign_staff_payment((pg_temp.pp('A2')).id, 'REFUSED', 'Pas ce mois-ci')$$, 'la directrice refuse l''autre');
select pg_temp.login(11);
select ok(exists (select 1 from public.staff_to_pay(pg_temp.fac()) where target_id = (select id from own)), 'refusé : de nouveau à payer');
select throws_ok($$select public.complete_staff_payment((pg_temp.pp('A1')).id, current_date, 'CHQ-9')$$, '22023', null, 'un autre chèque que celui signé');
select throws_ok($$select public.complete_staff_payment((pg_temp.pp('A1')).id, current_date + 1, 'CHQ-A1')$$, '22023', null, 'pas demain');
select lives_ok($$select public.complete_staff_payment((pg_temp.pp('A1')).id, current_date, 'chq-a1', 500)$$, 'chèque remis');

-- Avance en espèces
select lives_ok($$select pg_temp.pay('A3', 'ADVANCE', array[(pg_temp.adv('Tossou')).id], 'CASH')$$, 'bon de caisse');
select pg_temp.login(4);
select throws_ok($$select public.pay_out_staff_cash((pg_temp.pp('A3')).id, 'Tossou')$$, '22023', null, 'sans caisse ouverte, rien ne sort');
select is((select count(*)::int from public.cash_payments_to_make(pg_temp.fac())), 0, 'ni ne se voit');
select public.open_cash_session((select id from public.cash_registers limit 1), 50000);
select throws_ok($$select public.pay_out_staff_cash((pg_temp.pp('A3')).id, 'Tossou')$$, '22023', null, 'le tiroir n''a pas assez');
reset role;
alter table public.cash_sessions disable trigger user;
update public.cash_sessions set opening_float = 200000;
alter table public.cash_sessions enable trigger user;
set local role authenticated;
select is((select array[kind, amount::text] from public.cash_payments_to_make(pg_temp.fac())), array['STAFF', '60000'], 'le caissier voit le bon');
select throws_ok($$select public.pay_out_staff_cash((pg_temp.pp('A3')).id, ' ')$$, '22023', null, 'qui reçoit ?');
select lives_ok($$select public.pay_out_staff_cash((pg_temp.pp('A3')).id, 'Tossou')$$, 'remis');
select lives_ok($$select public.pay_out_staff_cash((pg_temp.pp('A3')).id, 'Tossou')$$, 'renvoyé après une coupure : sans effet');
reset role;
select is(app.cash_session_expected_cash((select id from public.cash_sessions where status = 'OPEN')), 140000, 'l''argent est sorti du tiroir une seule fois');
set local role authenticated;
select pg_temp.login(9);
select ok((select supplier_name from public.cash_session_payouts((pg_temp.pp('A3')).cash_session_id)) like 'Tossou%', 'qui lit les salaires voit le nom');
select pg_temp.login(1);
select is((select supplier_name || beneficiary from public.cash_session_payouts((pg_temp.pp('A3')).cash_session_id)), 'Un agent', 'l''administrateur, non');

-- La paie retient ------------------------------------------------------------------------
select pg_temp.login(21);
select lives_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m())$$, 'paie du mois');
reset role;
create temporary table base on commit drop as select c.employee_id, (c.data ->> 'net')::bigint as net from app.compute_payroll_base(pg_temp.run()) c;
grant select on base to authenticated;
set local role authenticated;
select is((pg_temp.slip('Caisse')).net, (select net - 50000 from base where employee_id = pg_temp.emp('Caisse')), 'la moitié de l''avance, sur deux paies');
select is((pg_temp.slip('Caisse')).data -> 'advances' -> 0 ->> 'amount', '50000', 'gardée sur le bulletin');
select is((pg_temp.slip('Tossou')).net, (select net - 60000 from base where employee_id = pg_temp.emp('Tossou')), 'toute l''avance de l''autre');

-- Départ : tout ce qui reste, sans descendre sous zéro
reset role;
savepoint leaving;
alter table public.employees disable trigger user;
update public.employees set departure_date = pg_temp.m() + 26, departure_reason = 'RESIGNATION' where id = pg_temp.emp('Caisse');
select is((select (c.data ->> 'advance_total')::int from app.compute_payroll(pg_temp.run(), pg_temp.emp('Caisse')) c), 100000, 'dernière paie : tout est repris');
update public.contract_terms set base_salary = 60000 where contract_id in (select id from public.employment_contracts where employee_id = pg_temp.emp('Caisse'));
select is((select array[(c.data ->> 'net')::int, ((select i ->> 'detail' from jsonb_array_elements(c.issues) i where i ->> 'code' = 'ADVANCE_LEFT')::int + (c.data ->> 'advance_total')::int)]
           from app.compute_payroll(pg_temp.run(), pg_temp.emp('Caisse')) c), array[0, 100000], 'salaire trop petit : net zéro, et le manque est signalé');
rollback to leaving;
-- Contrat qui finit sans départ noté : le reste de l'avance est signalé.
update public.employment_contracts set contract_type = 'FIXED_TERM', end_date = pg_temp.m() + 27 where employee_id = pg_temp.emp('Caisse');
select is((select i ->> 'detail' from app.compute_payroll(pg_temp.run(), pg_temp.emp('Caisse')) c, jsonb_array_elements(c.issues) i where i ->> 'code' = 'ADVANCE_ENDING'), '50000', 'contrat qui finit : le reste est signalé');
rollback to leaving;
set local role authenticated;

select pg_temp.validate();
-- Une avance payée après l'envoi attend la paie suivante.
select pg_temp.login(11);
select pg_temp.pay('A4', 'ADVANCE', array[(select id from own)]);
select pg_temp.login(12);
select public.sign_staff_payment((pg_temp.pp('A4')).id, 'SIGNED');
select pg_temp.login(11);
select public.complete_staff_payment((pg_temp.pp('A4')).id, current_date, 'VIR-A4');
select pg_temp.login(9);
select lives_ok($$select pg_temp.accept()$$, 'validée, sans cette avance');
reset role;
savepoint bounced;
set local role authenticated;
select lives_ok($$select public.cancel_staff_payment((pg_temp.pp('A1')).id, 'Chèque rejeté')$$, 'chèque rejeté après une première retenue');
select throws_ok($$select public.cancel_salary_advance((pg_temp.adv('Caisse')).id)$$, '22023', null, 'l''avance ne s''annule pas : elle se paie de nouveau');
select pg_temp.login(11);
select is((select amount from public.staff_to_pay(pg_temp.fac()) where target_id = (pg_temp.adv('Caisse')).id), 100000::bigint, 'elle est de nouveau à payer');
reset role;
rollback to bounced;
-- Départ noté : rien à réclamer tant que la dernière paie n'est pas validée.
savepoint claim;
alter table public.employees disable trigger user;
update public.employees set departure_date = (pg_temp.m() + interval '1 month')::date + 3, departure_reason = 'RESIGNATION' where id = pg_temp.emp('Caisse');
select pg_temp.login(9);
select is((select is_stopped from public.list_salary_advances(pg_temp.fac()) where employee_id = pg_temp.emp('Caisse')), false, 'la dernière paie retiendra le reste');
update public.employees set departure_date = current_date where id = pg_temp.emp('Caisse');
select is((select is_stopped from public.list_salary_advances(pg_temp.fac()) where employee_id = pg_temp.emp('Caisse')), true, 'dernière paie passée : à réclamer');
rollback to claim;
select is((select repaid from app.advance_balances(pg_temp.emp('Caisse'))), 50000::bigint, 'moitié remboursée');

-- Payer la paie --------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(11);
select is((select count(*)::int from public.payslips), (select count(*)::int from public.payslips where employee_id = (select id from public.employees where profile_id = auth.uid())), 'le comptable ne lit pas les bulletins des autres');
select is((select array[sum(amount) filter (where kind = 'SALARY'), sum(amount) filter (where kind = 'CNSS'), sum(amount) filter (where kind = 'TAX')]::bigint[] from public.staff_to_pay(pg_temp.fac())), pg_temp.sums(), 'mais le net de chacun, la CNSS et les impôts à payer');
select throws_ok($$select pg_temp.pay('X', 'SALARY', array(select target_id from public.staff_to_pay(pg_temp.fac()) where kind = 'SALARY'), 'CHEQUE')$$, '22023', null, 'un chèque paie une personne');
select throws_ok($$select pg_temp.pay('X', 'CNSS', array[(pg_temp.run()).id], 'CASH')$$, '22023', null, 'pas la CNSS en espèces');
select throws_ok($$select pg_temp.pay('X', 'TAX', array[(pg_temp.run()).id], 'MOBILE_MONEY')$$, '22023', null, 'ni les impôts par mobile money');
-- Sous le seuil, un paiement groupé qui paie aussi un signataire demande quand même les deux signatures.
reset role;
savepoint low;
alter table public.payslips disable trigger user;
update public.payslips set data = data || '{"net": 1000}' where validated_at is not null;
set local role authenticated;
select pg_temp.pay('G1', 'SALARY', array[(pg_temp.slip('Tossou')).id, (pg_temp.slip(pg_temp.last(9))).id]);
select is((pg_temp.pp('G1')).direction_required, true, 'un signataire dans le groupe : deux signatures');
reset role;
rollback to low;
set local role authenticated;
select lives_ok($$select pg_temp.pay('S1', 'SALARY', array(select target_id from public.staff_to_pay(pg_temp.fac()) where kind = 'SALARY'))$$, 'un virement pour tous');
select lives_ok($$select pg_temp.pay('C1', 'CNSS', array[(pg_temp.run()).id])$$, 'CNSS');
select lives_ok($$select pg_temp.pay('T1', 'TAX', array[(pg_temp.run()).id])$$, 'impôts');
select is((select count(*)::int from public.staff_to_pay(pg_temp.fac())), 0, 'plus rien à préparer');
select is((pg_temp.pp('S1')).direction_required, true, 'gros montant : deux signatures');
select pg_temp.login(9);
select is((select count(*)::int from public.list_staff_payments(pg_temp.fac()) where can_sign), 3, 'trois paiements à signer');
select public.sign_staff_payment((pg_temp.pp(n)).id, 'SIGNED') from unnest(array['S1', 'C1', 'T1']) n;
select is((pg_temp.pp('S1')).status, 'TO_SIGN', 'il manque la direction');
select pg_temp.login(12);
select public.sign_staff_payment(p.id, 'SIGNED') from public.list_staff_payments(pg_temp.fac()) p where p.can_sign;
select pg_temp.login(11);
select public.complete_staff_payment((pg_temp.pp(n)).id, current_date, 'VIR-' || n) from unnest(array['S1', 'C1', 'T1']) n;
select is((pg_temp.pp('S1')).status, 'PAID', 'salaires payés');

-- Écritures ----------------------------------------------------------------------------------
select lives_ok($$select public.post_pending_entries(pg_temp.fac())$$, 'passage en comptabilité');
reset role;
select is((select string_agg(message, ' ') from public.accounting_posting_errors where source_type in ('PAYROLL', 'STAFF_PAYMENT')), null, 'aucune erreur');
select is(pg_temp.entry('STAFF_PAYMENT', (pg_temp.pp('A1')).id), '{"421": 100000, "631": 500, "5211": -100500}'::jsonb, 'avance : 421 et frais');
select is(pg_temp.entry('STAFF_PAYMENT', (pg_temp.pp('A3')).id), null, 'espèces : après la validation de la caisse');
select is((pg_temp.entry('PAYROLL', (pg_temp.run()).id) ->> '661')::bigint, (select sum(gross)::bigint from public.payslips), 'charge : le brut');
select is((pg_temp.entry('PAYROLL', (pg_temp.run()).id) ->> '422')::bigint, -(pg_temp.sums())[1], 'dû : le net');
select is(pg_temp.balance('422'), 0::bigint, 'plus rien de dû aux agents');
select is(array[pg_temp.balance('4311'), pg_temp.balance('4312'), pg_temp.balance('4313'), pg_temp.balance('4472'), pg_temp.balance('442')], array[0, 0, 0, 0, 0]::bigint[], 'ni à la CNSS et à l''État');
select is((select count(*)::int from public.accounting_entry_lines l where l.account_id = pg_temp.acc('422') and l.auxiliary_id is not null), 0, 'aucun nom sur les salaires');
select is((select sum(l.debit - l.credit)::bigint from public.accounting_entry_lines l where l.account_id = pg_temp.acc('421') and l.auxiliary_id = (select accounting_id from public.employees where id = pg_temp.emp('Caisse'))), 50000::bigint, 'reste à retenir au caissier');

-- Le secret ---------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(11);
select ok(exists (select 1 from public.search_accounting_parties('STAFF', 'toss')), 'un agent sans compte est un tiers');
select is((select count(*)::int from public.search_accounting_parties('STAFF', 'caisse')), 1, 'une personne, un seul tiers');
select pg_temp.login(9);
reset role;
delete from public.role_permissions where permission_id in (select id from public.permissions where code in ('hr.pay_salaries')) and role_id = (select id from public.roles where code = 'COMPTABLE');
set local role authenticated;
select pg_temp.login(11);
select is((select count(*)::int from public.search_accounting_parties('STAFF', 'toss')), 0, 'sans le droit de payer les salaires, pas de recherche par nom');
select ok((select name from public.search_accounting_parties('STAFF', 'mat') limit 1) like 'MAT%', 'seulement le matricule');
select is((select count(*)::int from public.staff_payments) + (select count(*)::int from public.staff_payment_lines) + (select count(*)::int from public.salary_advances), 0, 'ni les paiements ni les avances');

-- Le nom ne se retrouve pas en croisant l'annuaire
select pg_temp.login(9);
select is((select count(*)::int from public.accounting_entry_lines l join public.staff_directory(pg_temp.fac()) d on d.employee_id = l.auxiliary_id), 0, 'le tiers n''est pas l''identifiant de l''annuaire');

-- L'argent d'une seule personne revient --------------------------------------------------------
create function pg_temp.line(p_note text, p_last text) returns uuid language sql security definer as $$
  select l.id from public.staff_payment_lines l where l.staff_payment_id = (pg_temp.pp(p_note)).id and l.employee_id = pg_temp.emp(p_last)
$$;
grant execute on function pg_temp.line(text, text) to authenticated;
reset role;
savepoint returned;
set local role authenticated;
select throws_ok($$select public.return_staff_payment_line(pg_temp.line('S1', 'Tossou'), current_date - 1, 'x')$$, '22023', null, 'pas avant le paiement');
select throws_ok($$select public.return_staff_payment_line(pg_temp.line('S1', 'Tossou'), current_date, ' ')$$, '22023', null, 'motif obligatoire');
select throws_ok($$select public.return_staff_payment_line(pg_temp.line('S1', pg_temp.last(9)), current_date, 'x')$$, '42501', null, 'jamais pour soi');
select throws_ok($$select public.return_staff_payment_line(pg_temp.line('A1', 'Caisse'), current_date, 'x')$$, '22023', null, 'une seule ligne : on annule');
select is((select count(*)::int from public.list_staff_payments(pg_temp.fac()) p, jsonb_array_elements(p.lines) l where p.notes = 'S1' and (l ->> 'can_return')::boolean), (select count(*)::int - 1 from public.staff_payment_lines where staff_payment_id = (pg_temp.pp('S1')).id), 'proposé pour tous sauf soi');
select lives_ok($$select public.return_staff_payment_line(pg_temp.line('S1', 'Tossou'), current_date, 'Compte fermé')$$, 'virement revenu pour une personne');
select throws_ok($$select public.return_staff_payment_line(pg_temp.line('S1', 'Tossou'), current_date, 'x')$$, '40001', null, 'une seule fois');
select throws_ok($$select public.cancel_staff_payment((pg_temp.pp('S1')).id, 'x')$$, '22023', null, 'le reste ne s''annule plus en bloc');
select is((select array[count(*), sum(amount)]::bigint[] from public.staff_to_pay(pg_temp.fac()) where kind = 'SALARY'), array[1, (pg_temp.slip('Tossou')).net], 'seul son salaire redevient à payer');
reset role;
insert into public.role_permissions (role_id, permission_id) select r.id, p.id from public.roles r, public.permissions p where r.code = 'COMPTABLE' and p.code = 'hr.pay_salaries';
set local role authenticated;
select pg_temp.login(11);
select public.post_pending_entries(pg_temp.fac());
select throws_ok($$select public.return_staff_payment_line(pg_temp.line('S1', 'Caisse'), current_date, 'x')$$, '42501', null, 'le comptable qui a préparé ne note pas le retour');
reset role;
select is(pg_temp.balance('422'), -(pg_temp.slip('Tossou')).net, 'et la dette envers cette personne revient');
rollback to returned;
set local role authenticated;

-- Le directeur financier n'efface pas sa propre avance, déjà payée
select pg_temp.login(9);
select throws_ok($$select public.cancel_staff_payment((pg_temp.pp('A4')).id, 'Virement rejeté')$$, '42501', null, 'payé soi-même : une autre personne annule');
select is((select can_cancel from public.list_staff_payments(pg_temp.fac()) where notes = 'A4'), false, 'et l''écran ne le propose pas');
select pg_temp.login(12);
select lives_ok($$select public.cancel_staff_payment((pg_temp.pp('A4')).id, 'Virement rejeté')$$, 'la directrice, si');

-- Annuler ------------------------------------------------------------------------------------
select pg_temp.login(9);
select lives_ok($$select public.cancel_staff_payment((pg_temp.pp('S1')).id, 'Virement rejeté')$$, 'virement revenu');
reset role;
select is((select count(*)::int from app.staff_dues(pg_temp.fac()) where kind = 'SALARY'), (select count(*)::int from public.payslips where net > 0), 'les salaires sont de nouveau à payer');
insert into public.role_permissions (role_id, permission_id) select r.id, p.id from public.roles r, public.permissions p where r.code = 'COMPTABLE' and p.code = 'hr.pay_salaries';
set local role authenticated;
select pg_temp.login(11);
select public.post_pending_entries(pg_temp.fac());
reset role;
select is(pg_temp.balance('422'), -(pg_temp.sums())[1], 'et la dette revient en comptabilité');
select throws_ok($$delete from public.staff_payments$$, '22023', null, 'rien ne s''efface');
select throws_ok($$update public.staff_payment_lines set amount = 1$$, '22023', null, 'ni ne se modifie');

select * from finish();
rollback;
