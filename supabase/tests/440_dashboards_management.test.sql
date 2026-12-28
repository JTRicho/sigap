-- Tableaux de bord (3e tranche) : direction, médecin-chef, finances, comptabilité, achats, personnel, administrateur, auditeur.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(88);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.usr(p_n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p_n)::text)::uuid $$;
-- Profil demandé : celui du compte, sauf si login() en nomme un.
create function pg_temp.board() returns jsonb language sql as $$
  select public.dashboard(pg_temp.fac(), nullif(current_setting('test.role', true), ''))
$$;
create function pg_temp.role() returns text language sql as $$ select pg_temp.board() ->> 'role' $$;
create function pg_temp.task(p_key text) returns text language sql as $$
  select (t ->> 'value') || '/' || (t ->> 'alert') from jsonb_array_elements(pg_temp.board() -> 'tasks') t where t ->> 'key' = p_key
$$;
-- Les nombres sont comparés sans leurs décimales nulles.
-- Répartition : « REQUESTS=1 ORDERS=2 → REQUESTS ».
create function pg_temp.parts(p_key text) returns text language sql as $$
  select (select string_agg((s ->> 'name') || '=' || (s ->> 'value'), ' ' order by n) from jsonb_array_elements(t -> 'split') with ordinality x (s, n)) || ' → ' || (t ->> 'target')
  from jsonb_array_elements(pg_temp.board() -> 'tasks') t where t ->> 'key' = p_key
$$;
create function pg_temp.fig(p_key text) returns text language sql as $$
  select regexp_replace(coalesce(f ->> 'value', '-') || '/' || coalesce(f ->> 'previous', '-') || '/' || coalesce(f ->> 'base', '-'), '\.0+(?=\D|$)', '', 'g')
  from jsonb_array_elements(pg_temp.board() -> 'figures') f where f ->> 'key' = p_key
$$;
-- Graphique : « libellé=valeurs », sans les points à zéro.
create function pg_temp.chart() returns text language sql as $$
  select regexp_replace(string_agg((p ->> 'label') || '=' || (p ->> 'values'), ' ' order by ord), '\.0+(?=\D|$)', '', 'g')
  from jsonb_array_elements(pg_temp.board() -> 'chart' -> 'points') with ordinality x (p, ord)
  where p -> 'values' not in ('[0]'::jsonb, '[0, 0]'::jsonb)
$$;
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select is((select count(*)::int from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like 'dash%'
             and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
                  or has_function_privilege('service_role', p.oid, 'execute'))), 0, 'aucune fonction interne ouverte');

-- Données : écrites directement (sans déclencheurs) pour choisir les dates --------------------------------
-- put() remplit seule les colonnes obligatoires sans importance pour le test.
create function pg_temp.put(p_table text, p_row jsonb) returns uuid language plpgsql as $$
declare
  v_row  jsonb;
  v_cols text;
  v_id   uuid;
begin
  select jsonb_object_agg(c.column_name, case when c.column_name = 'organization_id' then to_jsonb(pg_temp.org())
                                              when c.column_name = 'facility_id' then to_jsonb(pg_temp.fac())
                                              when c.data_type = 'uuid' then to_jsonb(gen_random_uuid())
                                              when c.data_type like 'timestamp%' or c.data_type = 'date' then to_jsonb(now())
                                              when c.data_type like 'character%' or c.data_type = 'text' then to_jsonb('T' || substr(md5(random()::text), 1, 12))
                                              when c.data_type = 'jsonb' then '{}'::jsonb when c.data_type = 'boolean' then 'false'::jsonb
                                              when c.data_type = 'ARRAY' then '[]'::jsonb else '0'::jsonb end)
    into v_row
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = p_table and c.is_nullable = 'NO' and c.column_default is null and c.is_generated = 'NEVER';
  v_row := v_row || p_row;
  select string_agg(quote_ident(k), ', ') into v_cols from jsonb_object_keys(v_row) k;
  execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning id', p_table, v_cols, v_cols, p_table) into v_id using v_row;
  return v_id;
end;
$$;
set local session_replication_role = replica;
create temp table t as
  select w.*, w.month_start - interval '1 second' as end_last_month, app.org_local(pg_temp.org(), w.prev_month_start)::date as last_month_day,
         date_trunc('month', w.today)::date as month_day, date_trunc('week', w.today)::date as monday,
         app.org_day_start(pg_temp.org(), w.today - 29) as chart_start
  from app.dash_periods(pg_temp.org()) w;
create temp table k (code text primary key, id uuid);
grant select on t, k to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from k where code = p $$;
create function pg_temp.emp(p_n int) returns uuid language sql as $$ select id from public.employees where profile_id = pg_temp.usr(p_n) $$;
-- Le jeu de démonstration ne doit pas compter.
delete from public.shifts;
delete from public.audit_logs;
update public.profiles set created_at = now();
update auth.users set last_sign_in_at = now();
delete from auth.sessions;

-- Factures et argent. f1 payée 10 000 ; f2 20 000 dont 15 000 à un assureur qui en a réglé 5 000 : le patient doit 5 000, dont 1 000 dispensés ;
-- f3 du mois passé, 7 000, payée ; f4 annulée ce mois.
insert into k select 'f1', pg_temp.put('invoices', jsonb_build_object('invoice_date', today, 'issued_at', now(), 'subtotal', 10000, 'total_amount', 10000, 'status', 'PAID', 'issued_by', pg_temp.usr(4))) from t;
insert into k select 'f2', pg_temp.put('invoices', jsonb_build_object('invoice_date', today, 'issued_at', now(), 'subtotal', 20000, 'total_amount', 20000, 'status', 'ISSUED', 'issued_by', pg_temp.usr(4),
                                                                      'patient_insurance_id', gen_random_uuid(), 'insurer_id', gen_random_uuid(), 'insurer_amount', 15000)) from t;
insert into k select 'f3', pg_temp.put('invoices', jsonb_build_object('invoice_date', last_month_day, 'issued_at', prev_month_start, 'subtotal', 7000, 'total_amount', 7000, 'status', 'PAID')) from t;
insert into k select 'f4', pg_temp.put('invoices', jsonb_build_object('invoice_date', today, 'issued_at', now(), 'subtotal', 3000, 'total_amount', 3000, 'status', 'CANCELLED',
                                                                      'cancelled_at', now(), 'cancelled_by', pg_temp.usr(9), 'cancel_reason', 'Test')) from t;
select pg_temp.put('payments', jsonb_build_object('amount', v.amount, 'paid_at', v.at, 'status', v.st, 'cancelled_at', case when v.st = 'CANCELLED' then now() end,
                                                  'cancelled_by', case when v.st = 'CANCELLED' then pg_temp.usr(9) end, 'cancel_reason', case when v.st = 'CANCELLED' then 'Test' end))
from t cross join lateral (values (10000, now(), 'COMPLETED'), (7000, t.prev_month_start, 'COMPLETED'), (900, now(), 'CANCELLED')) v (amount, at, st);
insert into k select 'r1', pg_temp.put('insurer_settlements', jsonb_build_object('amount', 5000, 'fees', 0, 'other_amount', 0, 'received_on', today, 'status', 'CONFIRMED', 'recorded_by', pg_temp.usr(11),
                                                                                 'confirmed_by', pg_temp.usr(9), 'confirmed_at', now())) from t;
select pg_temp.put('insurer_settlement_lines', jsonb_build_object('insurer_settlement_id', pg_temp.id('r1'), 'invoice_id', pg_temp.id('f2'), 'amount', 5000, 'loss_amount', 0));
-- Règlement saisi, pas encore confirmé : ni encaissé, ni déduit ; à valider par le directeur financier.
insert into k select 'r2', pg_temp.put('insurer_settlements', jsonb_build_object('amount', 2000, 'fees', 0, 'other_amount', 0, 'received_on', today, 'status', 'TO_CONFIRM', 'recorded_by', pg_temp.usr(11))) from t;
select pg_temp.put('insurer_settlement_lines', jsonb_build_object('insurer_settlement_id', pg_temp.id('r2'), 'invoice_id', pg_temp.id('f2'), 'amount', 2000, 'loss_amount', 0));
-- Mouvements de fonds : un du comptable, un du directeur financier lui-même.
select pg_temp.put('funds_transfers', jsonb_build_object('amount', 100, 'fees', 0, 'operation_date', today, 'recorded_by', pg_temp.usr(n))) from t, (values (11), (9)) v (n);
-- Dispenses : une accordée, une à décider demandée par le caissier depuis deux jours, une demandée par le directeur lui-même.
select pg_temp.put('invoice_waivers', jsonb_build_object('invoice_id', pg_temp.id('f2'), 'reason_type', 'INDIGENT', 'status', 'GRANTED', 'amount', 1000, 'requested_by', pg_temp.usr(4), 'decided_by', pg_temp.usr(12), 'decided_at', now()));
select pg_temp.put('invoice_waivers', jsonb_build_object('invoice_id', pg_temp.id('f2'), 'reason_type', 'INDIGENT', 'status', 'REQUESTED', 'requested_by', pg_temp.usr(4), 'requested_at', now() - interval '2 days'));
select pg_temp.put('invoice_waivers', jsonb_build_object('invoice_id', pg_temp.id('f1'), 'reason_type', 'EMERGENCY', 'status', 'REQUESTED', 'requested_by', pg_temp.usr(12), 'requested_at', now()));
-- Caisses : clôturée avec 500 de manquant ; clôturée d'office avec 200 d'excédent ; clôturée par le directeur financier lui-même ; ouverte depuis hier ; ouverte à l'instant.
select pg_temp.put('cash_sessions', jsonb_strip_nulls(jsonb_build_object('cashier_id', pg_temp.usr(case when v.age = interval '1 hour' then 2 else 4 end), 'status', v.st, 'opened_at', now() - v.age, 'opening_float', 0, 'closed_at', v.closed, 'closed_by', pg_temp.usr(v.by),
                                                                         'expected_cash', case when v.closed is not null then 10000 end, 'counted_cash', 10000 + v.diff)))
from t cross join lateral (values ('CLOSED', interval '2 days', now(), 4, -500), ('CLOSED', interval '2 days', now(), 11, 200), ('CLOSED', interval '2 days', now(), 9, 0),
                                  ('CLOSED', interval '40 days', t.end_last_month, 4, -9000), ('OPEN', interval '30 hours', null, null, null), ('OPEN', interval '1 hour', null, null, null)) v (st, age, closed, by, diff);

-- Écritures : à valider (une saisie par le comptable, une par le directeur financier), refusée hier, refusée il y a deux mois.
select pg_temp.put('accounting_entries', jsonb_build_object('origin', 'MANUAL', 'status', v.st, 'recorded_by', pg_temp.usr(v.by), 'entry_date', current_date, 'decided_by', case when v.at is not null then pg_temp.usr(9) end,
                                                            'decided_at', v.at, 'decision_note', case when v.at is not null then 'Test' end))
from (values ('TO_VALIDATE', 11, null::timestamptz), ('TO_VALIDATE', 9, null), ('REFUSED', 11, now() - interval '1 day'), ('REFUSED', 11, now() - interval '60 days')) v (st, by, at);
select pg_temp.put('accounting_period_reopenings', jsonb_build_object('reopened_at', now()));

-- Achats. d1 demande sous le seuil ; d2 demande urgente du directeur, au-dessus du seuil ; d3 validée, rien de commandé ; d4 validée, tout commandé ; d5 à chiffrer.
insert into k select v.code, pg_temp.put('purchase_requests', jsonb_build_object('kind', 'GENERAL', 'priority', v.prio, 'status', v.st, 'round', 1, 'approval_threshold', 100000, 'estimated_total', v.total,
                                                                                 'requested_by', pg_temp.usr(v.by), 'created_by', pg_temp.usr(v.by), 'requested_at', now(), 'approved_at', case when v.st = 'APPROVED' then now() end))
from (values ('d1', 'NORMAL', 'SUBMITTED', 5000, 5), ('d2', 'URGENT', 'SUBMITTED', 900000, 12), ('d3', 'URGENT', 'APPROVED', 5000, 5), ('d4', 'NORMAL', 'APPROVED', 5000, 5), ('d5', 'URGENT', 'TO_PRICE', 0, 5)) v (code, prio, st, total, by);
insert into k select v.code, pg_temp.put('purchase_request_items', jsonb_build_object('purchase_request_id', pg_temp.id(v.req), 'line_number', 1, 'units_per_unit', 1, 'quantity', 10, 'estimated_unit_price', 500))
from (values ('l3', 'd3'), ('l4', 'd4')) v (code, req);
-- Commandes : c1 livrée en 4 jours, à temps ; c2 livrée en 6 jours, en retard ; c3 en retard, à moitié livrée ; c4 prévue demain ; c5 attend un accord ; c6 du mois passé, hors délai.
insert into k select v.code, pg_temp.put('purchase_orders', jsonb_strip_nulls(jsonb_build_object('kind', 'GENERAL', 'purchase_request_id', pg_temp.id(v.req), 'requested_by', pg_temp.usr(5), 'ordered_by', pg_temp.usr(20), 'supplier_id', md5(v.sup)::uuid, 'supplier_name', v.sup,
                                                                                 'order_date', v.at::date, 'ordered_at', v.at, 'issued_at', case when v.st not in ('TO_APPROVE', 'TO_SIGN') then v.at end, 'expected_on', v.due, 'subtotal', v.total, 'total_amount', v.total, 'tax_amount', 0, 'delivery_fee', 0,
                                                                                 'approval_amount', v.total, 'status', v.st, 'ended_at', case when v.st = 'CLOSED' then now() end, 'ended_by', case when v.st = 'CLOSED' then pg_temp.usr(20) end, 'end_reason', case when v.st = 'CLOSED' then 'Livrée' end)))
from t cross join lateral (values
  ('c1', 'd4', 'Alpha', now() - interval '5 days', t.today - 1, 1000, 'CLOSED'), ('c2', 'd1', 'Alpha', now() - interval '7 days', t.today - 3, 2000, 'ISSUED'),
  ('c3', 'd1', 'Beta', now() - interval '4 days', t.today - 1, 4000, 'ISSUED'), ('c4', 'd1', 'Beta', now(), t.today + 1, 8000, 'ISSUED'),
  ('c5', 'd1', 'Beta', now(), t.today + 5, 16000, 'TO_APPROVE'), ('c7', 'd1', 'Beta', now(), t.today + 5, 50, 'TO_SIGN'), ('c6', 'd1', 'Gamma', now() - interval '200 days', null, 32000, 'CLOSED')) v (code, req, sup, at, due, total, st);
insert into k select 'i' || v.code, pg_temp.put('purchase_order_items', jsonb_build_object('purchase_order_id', pg_temp.id(v.code), 'purchase_request_id', gen_random_uuid(),
                                                'purchase_request_item_id', case when v.code = 'c1' then pg_temp.id('l4') else gen_random_uuid() end, 'line_number', 1, 'units_per_unit', 1, 'quantity', 10, 'unit_price', 100, 'tax_rate', 0))
from (values ('c1'), ('c2'), ('c3'), ('c4'), ('c5')) v (code);
insert into k select 'b' || v.code, pg_temp.put('purchase_receipts', jsonb_build_object('purchase_order_id', pg_temp.id(v.code), 'received_on', t.today - 1)) from t, (values ('c1'), ('c2'), ('c3')) v (code);
select pg_temp.put('purchase_receipt_items', jsonb_build_object('purchase_receipt_id', pg_temp.id('b' || v.code), 'purchase_order_id', pg_temp.id(v.code), 'purchase_order_item_id', pg_temp.id('i' || v.code),
                                                                'quantity_received', v.n, 'quantity_rejected', 0)) from (values ('c1', 10), ('c2', 10), ('c3', 5)) v (code, n);
-- Factures des fournisseurs : une à valider ; bon à payer : pas échue, 10 jours, 45 jours (dont 300 payés), 100 jours (paiement en cours).
insert into k select v.code, pg_temp.put('supplier_invoices', jsonb_strip_nulls(jsonb_build_object('supplier_name', 'Alpha', 'subject', 'Test', 'supplier_id', (select id from public.pharmacy_suppliers limit 1), 'invoice_date', t.today - 120, 'due_date', t.today - v.late, 'subtotal', v.total, 'tax_amount', 0, 'delivery_fee', 0, 'aib_amount', 0,
                                                 'deduction', 0, 'rounding', 0, 'total_amount', v.total, 'approval_threshold', 100000, 'recorded_by', pg_temp.usr(11), 'status', v.st, 'finance_by', case when v.st = 'APPROVED' then pg_temp.usr(9) end,
                                                 'finance_at', case when v.st = 'APPROVED' then now() end, 'approved_at', case when v.st = 'APPROVED' then now() end)))
from t, (values ('s0', -5, 700, 'TO_APPROVE'), ('s1', 0, 1000, 'APPROVED'), ('s2', 10, 2000, 'APPROVED'), ('s3', 45, 4000, 'APPROVED'), ('s4', 100, 8000, 'APPROVED')) v (code, late, total, st);
-- Paiements : p1 payé 300 ; p2 à signer 8 000 ; p3 à signer, préparé par le directeur ; p4 signé, à faire partir ; p5 en espèces : pour la caisse.
insert into k select v.code, pg_temp.put('supplier_payments', jsonb_strip_nulls(jsonb_build_object('method', v.method, 'treasury_account_id', case when v.method <> 'CASH' then gen_random_uuid() end, 'amount', v.amount, 'status', v.st, 'recorded_by', pg_temp.usr(v.by),
                                                 'finance_by', case when v.st in ('TO_PAY', 'PAID') and v.method <> 'CASH' then pg_temp.usr(9) end, 'finance_at', case when v.st in ('TO_PAY', 'PAID') and v.method <> 'CASH' then now() end,
                                                 'paid_on', case when v.st = 'PAID' then t.today end, 'paid_at', case when v.st = 'PAID' then now() end, 'paid_by', case when v.st = 'PAID' then pg_temp.usr(11) end)))
from t, (values ('p1', 'TRANSFER', 300, 'PAID', 11), ('p2', 'CHEQUE', 8000, 'TO_SIGN', 11), ('p3', 'CHEQUE', 500, 'TO_SIGN', 12), ('p4', 'TRANSFER', 600, 'TO_PAY', 11), ('p5', 'CASH', 700, 'TO_PAY', 11)) v (code, method, amount, st, by);
select pg_temp.put('supplier_payment_lines', jsonb_build_object('supplier_payment_id', pg_temp.id(v.p), 'supplier_invoice_id', pg_temp.id(v.s), 'amount', v.amount)) from (values ('p1', 's3', 300), ('p2', 's4', 8000)) v (p, s, amount);
select pg_temp.put('staff_payments', jsonb_strip_nulls(jsonb_build_object('kind', 'CNSS', 'method', 'TRANSFER', 'treasury_account_id', gen_random_uuid(), 'amount', 100, 'status', v.st, 'recorded_by', pg_temp.usr(11),
                                                                          'finance_by', case when v.st = 'TO_PAY' then pg_temp.usr(9) end, 'finance_at', case when v.st = 'TO_PAY' then now() end)))
from (values ('TO_SIGN'), ('TO_PAY'), ('TO_PAY')) v (st);

delete from public.contract_terms;
delete from public.employment_contracts;
-- Personnel. Contrat proposé par la RH pour l'accueil, et pour le directeur lui-même ; avance ; congés ; paie envoyée par la RH.
insert into k select v.code, pg_temp.put('employment_contracts', jsonb_strip_nulls(jsonb_build_object('employee_id', pg_temp.emp(v.who), 'contract_type', 'FIXED_TERM', 'pay_profile', 'EMPLOYEE', 'start_date', t.today - 400, 'end_date', t.today + v.fin,
                                                                                                      'trial_end_date', t.today + v.trial, 'status', v.st)))
from t, (values ('k1', 2, 90, null::int, 'TO_VALIDATE'), ('k2', 12, 90, null, 'TO_VALIDATE'), ('k3', 3, 30, null, 'ACTIVE'), ('k4', 4, -2, null, 'ACTIVE'), ('k5', 5, 300, 10, 'ACTIVE')) v (code, who, fin, trial, st);
delete from public.employee_qualifications;
select pg_temp.put('contract_terms', jsonb_build_object('contract_id', pg_temp.id(v.k), 'term_number', 1, 'base_salary', 1, 'status', 'TO_VALIDATE', 'recorded_by', pg_temp.usr(21))) from (values ('k1'), ('k2')) v (k);
select pg_temp.put('employee_qualifications', jsonb_build_object('employee_id', pg_temp.emp(5), 'kind', 'LICENSE', 'title', 'Ordre', 'expires_on', t.today + d, 'is_active', true)) from t, (values (-1), (30), (200)) v (d);
select pg_temp.put('salary_advances', jsonb_build_object('employee_id', pg_temp.emp(v.who), 'amount', 1000, 'months', 1, 'status', 'REQUESTED', 'requested_by', pg_temp.usr(v.who))) from (values (3), (9)) v (who);
-- Congés : l'accueil et le directeur demandent ; la RH demande pour elle-même ; la sage-femme est absente aujourd'hui.
select pg_temp.put('leave_requests', jsonb_build_object('employee_id', pg_temp.emp(v.who), 'start_date', t.today + v.d, 'end_date', t.today + v.d + 1, 'status', v.st, 'decided_by', case when v.st = 'APPROVED' then pg_temp.usr(21) end,
                                                        'decided_at', case when v.st = 'APPROVED' then now() end))
from t, (values (2, 20, 'REQUESTED'), (12, 20, 'REQUESTED'), (21, 20, 'REQUESTED'), (8, -1, 'APPROVED'), (3, -30, 'APPROVED')) v (who, d, st);
insert into k select 'paie', pg_temp.put('payroll_runs', jsonb_build_object('month', last_month_day, 'status', 'SUBMITTED', 'prepared_by', jsonb_build_array(pg_temp.usr(21)), 'submitted_by', pg_temp.usr(21), 'submitted_at', now())) from t;
select pg_temp.put('payslips', jsonb_build_object('run_id', pg_temp.id('paie'), 'employee_id', pg_temp.emp(v.who), 'month', last_month_day, 'data', '{"gross": 1, "net": 1, "employer_total": 1}'::jsonb, 'issues', v.issues))
from t, (values (2, '[]'::jsonb), (3, '[{"code": "X", "blocking": true}]'::jsonb), (4, '[{"code": "Y", "blocking": false}]'::jsonb)) v (who, issues);
select pg_temp.put('overtime_weeks', jsonb_build_object('employee_id', pg_temp.emp(v.who), 'week_start', date_trunc('week', t.month_day)::date, 'worked_minutes', 2700, 'minutes_12', v.n, 'minutes_35', 30, 'minutes_50_day', 0, 'minutes_50_night', 0,
                                                        'minutes_100', 0, 'status', v.st, 'decision_note', 'Test')) from t, (values (2, 60, 'APPROVED'), (3, 600, 'REFUSED')) v (who, n, st);
-- Service d'hier matin, sans pointage : oublié si hier est dans la semaine en cours.
select pg_temp.put('shifts', jsonb_build_object('employee_id', pg_temp.emp(3), 'shift_type_id', (select id from public.shift_types limit 1), 'work_date', t.monday, 'starts_at', t.monday - interval '1 hour', 'ends_at', t.monday - interval '30 minutes', 'break_minutes', 0, 'status', 'PLANNED')) from t;

-- Séjours : a1 en cours (lit occupé) ; a2 sorti après 4 jours ; a3 décédé après 2 jours ; a4 sorti le mois passé.
insert into k select v.code, pg_temp.put('admissions', jsonb_strip_nulls(jsonb_build_object('patient_id', gen_random_uuid(), 'admission_type', 'SCHEDULED', 'service_id', (select id from public.services where code = 'HMED'), 'status', v.st, 'requested_at', v.fin, 'admitted_at', v.fin - v.stay,
                                                 'admitted_by', pg_temp.usr(16), 'discharged_at', case when v.st = 'DISCHARGED' then v.fin end, 'discharged_by', case when v.st = 'DISCHARGED' then pg_temp.usr(16) end)))
from t cross join lateral (values ('a1', 'ADMITTED', now(), interval '1 day'), ('a2', 'DISCHARGED', now(), interval '4 days'), ('a3', 'DISCHARGED', now(), interval '2 days'), ('a4', 'DISCHARGED', t.end_last_month, interval '30 days')) v (code, st, fin, stay);
select pg_temp.put('bed_assignments', jsonb_build_object('admission_id', pg_temp.id('a1'), 'bed_id', (select b.id from public.beds b where b.status = 'AVAILABLE' order by b.code limit 1), 'room_type', 'WARD', 'start_at', now(), 'status', 'ACTIVE'));
update public.beds set status = 'MAINTENANCE', status_reason = 'Test' where id = (select b.id from public.beds b where b.status = 'AVAILABLE' order by b.code desc limit 1);
select pg_temp.put('discharges', jsonb_build_object('admission_id', pg_temp.id('a3'), 'discharge_type', 'DECEASED', 'died_at', now(), 'status', 'SIGNED'));
-- Le même patient constaté aussi au bloc, avant : un seul décès. Un second aux urgences.
insert into k select v.code, pg_temp.put('surgeries', jsonb_build_object('patient_id', case when v.code = 'o1' then (select patient_id from public.admissions where id = pg_temp.id('a3')) else gen_random_uuid() end, 'urgency', 'ELECTIVE', 'status', 'COMPLETED',
                                                 'operating_room_id', gen_random_uuid(), 'planned_start_at', v.at, 'planned_duration_minutes', 60, 'surgeon_id', pg_temp.usr(6), 'anesthetist_id', pg_temp.usr(7), 'scheduled_by', pg_temp.usr(6), 'scheduled_at', v.at,
                                                 'patient_in_room_at', v.at - interval '1 hour', 'incision_at', v.at - interval '50 minutes', 'closure_at', v.at - interval '10 minutes', 'patient_out_room_at', v.at, 'outcome_destination', v.dest))
from t cross join lateral (values ('o1', now(), 'DECEASED'), ('o2', now() - interval '2 days', 'WARD')) v (code, at, dest);
-- Naissances : une à la clinique, une à domicile qui ne compte pas.
select pg_temp.put('deliveries', jsonb_build_object('status', 'DELIVERED', 'delivered_at', now(), 'place_of_birth', p, 'gestational_age_weeks', 39, 'delivery_mode', 'VAGINAL', 'delivered_by', pg_temp.usr(8), 'recorded_at', now())) from (values ('FACILITY'), ('HOME')) v (p);
select pg_temp.put('operative_reports', jsonb_build_object('surgery_id', pg_temp.id('o2'), 'procedure_performed', 'Test', 'technique', 'Test', 'status', 'SIGNED', 'signed_at', now(), 'signed_by', pg_temp.usr(6)));
select pg_temp.put('emergency_visits', jsonb_build_object('status', 'CLOSED', 'arrival_mode', 'WALK_IN', 'reason', 'Test', 'arrived_at', now(), 'care_started_at', now(), 'care_started_by', pg_temp.usr(17), 'outcome', 'DECEASED', 'outcome_at', now(), 'outcome_by', pg_temp.usr(17), 'died_at', now(), 'departed_at', now(), 'departed_by', pg_temp.usr(17)));
select pg_temp.put('consultations', jsonb_strip_nulls(jsonb_build_object('status', v.st, 'created_at', v.at, 'signed_at', case when v.st = 'SIGNED' then v.at end, 'signed_by', case when v.st = 'SIGNED' then pg_temp.usr(5) end)))
from t cross join lateral (values ('SIGNED', now()), ('SIGNED', t.prev_month_start), ('DRAFT', now() - interval '2 days'), ('DRAFT', now())) v (st, at);
select pg_temp.put('encounters', jsonb_build_object('patient_id', gen_random_uuid(), 'arrival_date', t.today, 'daily_number', 900 + v.n, 'arrived_at', v.at, 'status', 'COMPLETED', 'closed_at', v.at)) from t cross join lateral (values (1, now()), (2, now()), (3, t.prev_month_start)) v (n, at);

-- Comptes : radiologue sans profil ; manipulateur parti ; laborantin jamais connecté, compte vieux de 40 jours ; aide-soignant connecté hier, session renouvelée ce jour.
update public.user_roles set status = 'REVOKED' where user_id = pg_temp.usr(18);
update public.employees set departure_date = (select today - 1 from t), departure_reason = 'RESIGNATION' where profile_id = pg_temp.usr(19);
update auth.users set last_sign_in_at = null where id = pg_temp.usr(14);
update public.profiles set created_at = now() - interval '40 days' where id = pg_temp.usr(14);
update auth.users set last_sign_in_at = now() - interval '3 days' where id in (pg_temp.usr(3), pg_temp.usr(15));
insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), pg_temp.usr(3), now() - interval '3 days', now());
insert into public.audit_logs (occurred_at, organization_id, facility_id, action, table_name)
select v.at, pg_temp.org(), pg_temp.fac(), 'INSERT', v.tab from t cross join lateral (values (now(), 'patients'), (now(), 'user_roles'), (t.prev_day_start, 'patients'), (t.day_start - interval '40 days', 'user_roles')) v (at, tab);
set local session_replication_role = origin;
analyze public.invoices;
set local role authenticated;

-- Directeur -----------------------------------------------------------------------------------------------
select pg_temp.login(12);
select is(pg_temp.role(), 'DIRECTEUR', 'le directeur a son tableau de bord');
select is(pg_temp.parts('purchases_to_decide'), 'ORDERS=1 → ORDERS', 'achats : aucune demande avant l''avis, ni la facture qui n''attend que les finances');
select is(pg_temp.parts('payments_to_sign'), 'SUPPLIERS=1 STAFF=1 → SUPPLIERS', 'paiements à signer : pas celui qu''il a préparé');
select is(pg_temp.task('waivers_to_decide'), '1/1', 'dispenses : pas celle qu''il a demandée ; en alerte après un jour');
select is(pg_temp.parts('staff_to_decide'), 'CONTRACTS=1 ADVANCES=2 LEAVES=2 → CONTRACTS', 'personnel : ni son contrat, ni son congé, ni la paie');
select is(pg_temp.fig('billed_month'), '30000/7000/-', 'facturé : hors annulée, comparé au mois passé');
select is(pg_temp.fig('collected_month'), '15000/7000/-', 'encaissé : patients et assureurs confirmés, sans le paiement annulé');
select is(pg_temp.fig('waived_amount_month'), '1000/0/1', 'dispensé ce mois : montant, mois passé, nombre');
select is(pg_temp.fig('encounters_month'), '2/1/-', 'venues du mois');
select is(pg_temp.fig('bed_occupancy'), (select round(100.0 / (count(*) - 1)) || '/-/' || count(*) - 1 from public.beds), 'occupation : un lit pris, sans celui en maintenance');
select is(pg_temp.fig('treasury_bank'), '-/-/-', 'aucune écriture validée : pas de zéro trompeur');
select is(pg_temp.fig('treasury_cash'), '-/-/-', 'pour les caisses non plus');
select is(pg_temp.chart(), (select last_month_day || '=[7000, 7000] ' || month_day || '=[30000, 15000]' from t), 'facturé et encaissé par mois, en deux séries');

-- Médecin-chef : jamais d'argent ---------------------------------------------------------------------------
select pg_temp.login(13);
select is(pg_temp.role(), 'MEDECIN_GENERALISTE', 'le médecin-chef consulte aussi : son tableau de médecin vient d''abord');
set local test.role = 'MEDECIN_CHEF';
select is(pg_temp.role(), 'MEDECIN_CHEF', 'le médecin-chef a son tableau de bord');
select is((select string_agg(f ->> 'key', ' ') from jsonb_array_elements(pg_temp.board() -> 'figures') f), 'consultations_month bed_occupancy stay_length deaths_month', 'aucun chiffre d''argent');
select throws_ok($$ select public.dashboard(pg_temp.fac(), 'DIRECTEUR_FINANCIER') $$, '42501', null, 'il ne peut pas demander le tableau des finances');
select is(pg_temp.task('waivers_to_decide'), null, 'aucune dispense à décider : ce n''est plus son rôle');
select is(pg_temp.parts('unsigned_reports'), 'CONSULTATIONS=1 ANESTHESIA=1 → CONSULTATIONS', 'comptes rendus de plus de 24 h, tous médecins');
select is(pg_temp.fig('consultations_month'), '1/1/-', 'consultations signées du mois');
select is(pg_temp.fig('stay_length'), '3/-/2', 'séjours terminés ce mois : 4 et 2 jours');
select is(pg_temp.fig('deaths_month'), '2/-/-', 'un patient décédé compte une seule fois');
select is(pg_temp.chart(), (select 'CONSULTATIONS=[' || case when prev_month_start >= chart_start then 2 else 1 end || '] EMERGENCIES=[1] SURGERIES=[2] DELIVERIES=[1] Hospitalisation médecine=[3]' from t),
          'activité : une ligne par service, rien d''additionné');

-- Directeur financier ---------------------------------------------------------------------------------------
reset test.role;
select pg_temp.login(9);
select is(pg_temp.role(), 'DIRECTEUR_FINANCIER', 'le directeur financier a son tableau de bord');
select is(pg_temp.task('sessions_to_validate'), '3/3', 'caisses à valider : pas celle qu''il a clôturée ; trois ont un écart');
select is(pg_temp.parts('entries_to_decide'), 'ENTRIES=1 SETTLEMENTS=1 TRANSFERS=1 → ENTRIES', 'écriture, règlement et mouvement saisis par un autre');
select is(pg_temp.parts('purchases_to_decide'), 'REQUESTS=2 SIGNATURES=1 INVOICES=1 → REQUESTS', 'achats : deux avis à donner, une commande à signer, une facture');
select is(pg_temp.task('purchases_to_decide'), '4/1', 'dont une demande urgente');
select is(pg_temp.parts('payments_to_sign'), 'SUPPLIERS=2 STAFF=1 → SUPPLIERS', 'paiements à signer');
select is(pg_temp.parts('staff_to_decide'), 'CONTRACTS=2 PAYROLL=1 ADVANCES=1 → CONTRACTS', 'personnel : la paie envoyée, pas sa propre avance');
select is(pg_temp.fig('patients_due'), '4000/-/1', 'reste à payer par les patients : part du patient moins la dispense');
select is(pg_temp.fig('insurers_due'), '10000/-/1', 'dû par les assureurs : le règlement pas confirmé ne compte pas');
select is(pg_temp.fig('suppliers_due'), '14700/-/13700', 'dû aux fournisseurs, dont échu');
select is(pg_temp.fig('cash_shortage_month'), '500/-/1', 'manquants du mois');
select is(pg_temp.fig('cash_surplus_month'), '200/-/1', 'excédents du mois, à part');
select matches(pg_temp.chart(), (select today || '=\[10000, 5000\]$' from t), 'encaissements par jour : patients et assureurs');

-- Comptable -------------------------------------------------------------------------------------------------
select pg_temp.login(11);
select is(pg_temp.role(), 'COMPTABLE', 'le comptable a son tableau de bord');
select is(split_part(pg_temp.task('documents_to_post'), '/', 1), (select count(*)::text from public.accounting_to_post(pg_temp.fac())), 'documents à comptabiliser : la liste de l''écran');
select is(pg_temp.task('entries_refused'), '1/0', 'écritures refusées depuis 30 jours');
select is(pg_temp.task('invoices_to_pay'), '3/2', 'factures à payer : pas celle dont le paiement est en cours');
select is(pg_temp.parts('payments_to_complete'), 'SUPPLIERS=1 STAFF=2 → SUPPLIERS', 'paiements signés, sans les espèces');
select is(pg_temp.task('sessions_left_open'), '1/1', 'caisse ouverte depuis plus d''un jour');
select is(pg_temp.fig('suppliers_overdue'), '13700/-/3', 'factures en retard');
select is(pg_temp.fig('insurers_due'), '10000/-/1', 'dû par les assureurs');
select is(pg_temp.fig('months_to_close'), (select count(*) || '/-/-' from public.accounting_periods p, t where p.status = 'OPEN' and p.end_date < t.today), 'mois terminés à clore');
select is(pg_temp.chart(), 'NOT_DUE=[1000] UP_TO_30=[2000] UP_TO_60=[3700] OVER_60=[8000]', 'dû par échéance');

-- Achats ----------------------------------------------------------------------------------------------------
select pg_temp.login(20);
select is(pg_temp.role(), 'ACHETEUR', 'la responsable des achats a son tableau de bord');
select is(pg_temp.task('requests_to_price'), '1/1', 'demande urgente à chiffrer');
select is(pg_temp.task('requests_to_order'), '1/1', 'demande validée pas encore commandée');
select is(pg_temp.task('orders_late'), '1/1', 'commande en retard : pas celle entièrement livrée');
select is(pg_temp.task('orders_waiting'), '2/0', 'commandes qui attendent un accord ou la signature');
select is(pg_temp.fig('orders_open'), '2/-/12000', 'commandes en cours et leur montant');
select is(pg_temp.fig('delivery_delay'), '5/-/2', 'délai médian : 4 et 6 jours');
select is(pg_temp.fig('on_time_rate'), '50/-/2', 'une livraison sur deux à temps');
select is((select sum((p -> 'values' ->> 0)::numeric)::int::text from jsonb_array_elements(pg_temp.board() -> 'chart' -> 'points') p), '15000', 'commandé sur trois mois : ni l''ancienne, ni celle sans accord');
select matches(pg_temp.chart(), '^Beta=\[12000\] Alpha=', 'le fournisseur le plus important d''abord');

-- Ressources humaines -----------------------------------------------------------------------------------------
select pg_temp.login(21);
select is(pg_temp.role(), 'RH', 'les ressources humaines ont leur tableau de bord');
select is(pg_temp.task('leaves_to_answer'), '2/0', 'congés : pas le sien');
select is(pg_temp.task('contracts_ending'), '2/1', 'contrats sous 60 jours, dont un dépassé');
select is(pg_temp.task('trials_ending'), '1/0', 'période d''essai');
select is(pg_temp.task('qualifications_ending'), '2/1', 'agréments, dont un dépassé');
select is(pg_temp.task('licenses_missing'), (select count(*) || '/' || count(*) from public.hr_alerts(pg_temp.fac()) where code = 'LICENSE_MISSING'), 'soignants sans inscription à l''ordre');
select is(pg_temp.task('contracts_missing'), (select count(*) || '/' || count(*) from public.hr_alerts(pg_temp.fac()) where code = 'NO_CONTRACT'), 'personnes sans contrat accepté');
select is(pg_temp.task('clockings_missing'), '1/0', 'services sans pointage complet');
select is(pg_temp.fig('headcount'), (select count(*) || '/' || count(*) + 1 || '/-' from public.employees where departure_date is null), 'effectif : sans la personne partie, qui comptait le mois passé');
select is(pg_temp.fig('absent_today'), (select '1/-/' || count(*) from public.employees where departure_date is null), 'absents du jour, sans motif');
select is(pg_temp.fig('overtime_month'), '1.5/-/1', 'heures supplémentaires acceptées : la semaine compte dans le mois où elle finit');
select is(pg_temp.fig('payslips_to_fix'), '1/-/3', 'bulletins qui bloquent');

-- Administrateur ----------------------------------------------------------------------------------------------
select pg_temp.login(1);
select is(pg_temp.role(), 'ADMIN_SYSTEME', 'l''administrateur a son tableau de bord');
select is(pg_temp.task('accounts_without_role'), '1/0', 'compte sans profil');
select is(pg_temp.task('accounts_after_departure'), '1/1', 'compte ouvert après un départ');
select is(pg_temp.task('accounts_never_used'), '1/1', 'compte jamais utilisé');
select is(pg_temp.task('reminders_down'), '0/0', 'rappels pas activés : pas de panne');
select is(pg_temp.fig('connected_today'), (select count(*) - 2 || '/-/-' from public.profiles where status = 'ACTIVE'), 'connectés : une session renouvelée compte');
select is(pg_temp.fig('actions_today'), '2/1/-', 'actions du jour');
select is(pg_temp.fig('rights_changes_month'), '1/-/-', 'changements de profils');

-- Compte de la directrice sans dossier du personnel : elle ne peut rien décider sur le personnel. Une écriture validée : les soldes s'affichent.
reset role;
set local session_replication_role = replica;
update public.employees set profile_id = null where profile_id = pg_temp.usr(12);
insert into k select 'e1', pg_temp.put('accounting_entries', jsonb_build_object('origin', 'MANUAL', 'status', 'POSTED', 'recorded_by', pg_temp.usr(11), 'entry_date', current_date, 'entry_number', 'T-1', 'posted_at', now(), 'decided_by', pg_temp.usr(9), 'decided_at', now()));
select pg_temp.put('accounting_entry_lines', jsonb_build_object('accounting_entry_id', pg_temp.id('e1'), 'line_number', n, 'account_id', (select a.id from public.accounting_accounts a where a.account_number like num || '%' and a.allows_posting and a.is_active order by a.account_number limit 1), 'debit', 700 * n, 'credit', 0))
from (values (1, '521'), (2, '571')) v (n, num);
set local session_replication_role = origin;
create temp table docs as select count(*) as n from app.accounting_sources(pg_temp.org()) s where s.facility_id = pg_temp.fac();
grant select on docs to authenticated;
set local role authenticated;
select pg_temp.login(12);
select is(coalesce(pg_temp.parts('staff_to_decide'), '-'), '-', 'compte sans dossier : aucun contrat, aucune avance à décider');
select is(pg_temp.fig('treasury_bank'), (select '700/-/' || n from docs), 'solde des banques, et les documents qui n''y sont pas encore');
select is(pg_temp.fig('treasury_cash'), (select '1400/-/' || n from docs), 'solde des caisses, séparé');

-- Auditeur : prêt, mais son rôle n'est pas actif ----------------------------------------------------------------
reset role;
insert into public.user_roles (user_id, role_id, facility_id, status) select pg_temp.usr(18), r.id, pg_temp.fac(), 'ACTIVE' from public.roles r where r.code = 'AUDITEUR';
set local role authenticated;
select pg_temp.login(18);
select throws_ok($$ select public.dashboard(pg_temp.fac(), 'AUDITEUR') $$, '42501', null, 'rôle pas actif : aucun tableau de bord');
reset role;
update public.roles set is_active = true where code = 'AUDITEUR';
set local role authenticated;
select is(pg_temp.role(), 'AUDITEUR', 'une fois activé, l''auditeur a le sien');
select is(pg_temp.board() -> 'tasks', '[]'::jsonb, 'aucune file de travail');
select is(pg_temp.fig('invoices_cancelled_month'), '1/-/3000', 'factures annulées et leur montant');
select is(pg_temp.fig('waivers_granted_month'), '1/-/1000', 'dispenses accordées et leur montant');
select is(pg_temp.fig('sessions_closed_by_other'), '2/-/3', 'caisses clôturées par un tiers');
select is(pg_temp.fig('months_reopened'), '1/-/-', 'mois rouverts');
select is(pg_temp.chart(), (select month_day || '=[1, 1]' from t), 'annulations et dispenses par mois');

select * from finish();
rollback;
