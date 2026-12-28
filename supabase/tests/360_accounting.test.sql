-- Comptabilité : démarrage, plan comptable, passage automatique des documents, factures des fournisseurs,
-- écritures manuelles et validation, contre-passation, clôture d'un mois, balance, grand livre, lecture, verrous.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

-- La journée de la clinique, quelle que soit l'heure du serveur.
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil · 4 caisse · 9 DF · 11 comptable · 12 directeur · 15 pharmacien
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p_name $$;
create function pg_temp.sup(p_like text) returns uuid language sql security definer as $$ select id from public.pharmacy_suppliers where name like p_like || '%' $$;
create function pg_temp.insurer(p_code text) returns uuid language sql security definer as $$ select id from public.insurers where code = p_code $$;
create function pg_temp.acc(p_number text) returns uuid language sql security definer as $$
  select id from public.accounting_accounts where account_number = p_number and organization_id = pg_temp.org()
$$;
create function pg_temp.staff(p_n int) returns uuid language sql security definer as $$
  select accounting_id from public.employees where profile_id = ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid
$$;
create function pg_temp.items(p_codes text) returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('service_id', s.id)) from public.service_catalog s where s.code = any (string_to_array(p_codes, ','))
$$;
create function pg_temp.mode(p_code text) returns uuid language sql security definer as $$ select id from public.payment_methods where code = p_code $$;
create function pg_temp.inv(p_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.patient_id = pg_temp.pid(p_name) order by i.issued_at desc, i.invoice_number desc limit 1
$$;
create function pg_temp.session() returns public.cash_sessions language sql security definer as $$
  select s.* from public.cash_sessions s order by s.opened_at desc, s.id limit 1
$$;
create function pg_temp.waiver(p_name text) returns uuid language sql security definer as $$
  select w.id from public.invoice_waivers w where w.invoice_id = (pg_temp.inv(p_name)).id
$$;
create function pg_temp.ff(p_ref text) returns public.supplier_invoices language sql security definer as $$
  select i.* from public.supplier_invoices i where i.supplier_reference = p_ref order by i.recorded_at desc limit 1
$$;
-- « 41111 D 1000, 70611 C 1000 » : lignes de l'écriture d'un document, dans l'ordre.
create function pg_temp.entry(p_type text, p_id uuid, p_event text default 'POST') returns text language sql security definer as $$
  select string_agg(a.account_number || case when l.debit <> 0 then ' D ' || l.debit else ' C ' || l.credit end, ', ' order by l.line_number)
  from public.accounting_entries e join public.accounting_entry_lines l on l.accounting_entry_id = e.id join public.accounting_accounts a on a.id = l.account_id
  where e.source_type = p_type and e.source_id = p_id and e.source_event = p_event
$$;
create function pg_temp.manual(p_ref text) returns public.accounting_entries language sql security definer as $$
  select e.* from public.accounting_entries e where e.document_reference = p_ref and e.origin = 'MANUAL' order by (e.status = 'TO_VALIDATE') desc, (e.status = 'POSTED') desc, e.reversal_of_entry_id nulls first limit 1
$$;
create function pg_temp.line(p_account text, p_debit bigint, p_credit bigint, p_aux uuid default null) returns jsonb language sql as $$
  select jsonb_build_object('account_id', pg_temp.acc(p_account), 'debit', p_debit, 'credit', p_credit, 'auxiliary_id', p_aux)
$$;
create function pg_temp.od(p_ref text, p_amount bigint, p_date date default current_date, p_debit text default '6051', p_credit text default '5211', p_key uuid default null)
returns public.accounting_entries language sql as $$
  select public.record_manual_entry(pg_temp.fac(), 'OD', p_date, p_ref, 'Écriture de test', jsonb_build_array(pg_temp.line(p_debit, p_amount, 0), pg_temp.line(p_credit, 0, p_amount)), p_key)
$$;
create function pg_temp.bill(p_ref text, p_price numeric, p_total bigint, p_rate numeric default 0, p_aib bigint default 0, p_date date default current_date,
                             p_deduction bigint default 0)
returns void language plpgsql as $$
begin
  perform pg_temp.login(11);
  perform public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup('Papeterie'), p_ref, p_date,
    jsonb_build_array(jsonb_build_object('description', 'Consommation', 'quantity', 1, 'unit_price', p_price, 'tax_rate', p_rate)), p_total, null, null, 0, p_aib, 'Électricité', p_deduction => p_deduction);
  perform pg_temp.login(9);
  perform public.decide_supplier_invoice((pg_temp.ff(p_ref)).id, 'APPROVED', 'Vu', (pg_temp.ff(p_ref)).updated_at,
    (select issues from public.supplier_invoice_follow_up(array[(pg_temp.ff(p_ref)).id])));
  perform pg_temp.login(11);
end;
$$;
create function pg_temp.reason(p_id uuid) returns text language sql as $$
  select t.reason from public.accounting_to_post(pg_temp.fac()) t where t.source_id = p_id
$$;
create function pg_temp.month(p_back int) returns public.accounting_periods language sql security definer as $$
  select p.* from public.accounting_periods p where p.organization_id = pg_temp.org() and p.start_date = (date_trunc('month', current_date) - make_interval(months => p_back))::date
$$;
create function pg_temp.balance(p_number text) returns bigint language sql as $$
  select b.closing_debit - b.closing_credit from public.trial_balance(date_trunc('month', current_date)::date, current_date) b where b.account_number = p_number
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- La démonstration est déjà démarrée : on repart de rien, il y a deux mois.
delete from public.accounting_entry_template_lines; delete from public.accounting_entry_templates;
delete from public.accounting_periods; delete from public.fiscal_years; delete from public.accounting_settings;
delete from public.accounting_mappings; delete from public.accounting_accounts; delete from public.accounting_journals;

set local role authenticated;

-- ------------------------------------------------------------------ démarrage
select pg_temp.login(11);
select throws_ok($$select public.start_accounting(date_trunc('month', current_date)::date)$$, '42501', null, 'le comptable ne démarre pas la comptabilité');
select throws_ok($$select public.open_fiscal_year()$$, '42501', null, 'ni n''ouvre un exercice');
select throws_ok($$select pg_temp.od('X', 1)$$, '22023', null, 'pas de saisie avant le démarrage');
select is((public.post_pending_entries(pg_temp.fac()) ->> 'posted')::int, 0, 'rien à passer avant le démarrage');
select pg_temp.login(9);
select throws_ok($$select public.start_accounting((current_date + 40))$$, '22023', null, 'pas de démarrage dans le futur');
select throws_ok($$select public.start_accounting((date_trunc('month', current_date) - interval '1 month')::date + 1)$$, '22023', null, 'on démarre un premier du mois');
select lives_ok($$select public.start_accounting((date_trunc('month', current_date) - interval '2 months')::date)$$, 'le directeur financier démarre la comptabilité');
select lives_ok($$select public.start_accounting(date_trunc('month', current_date)::date)$$, 'une date erronée se corrige');
select is((select min(start_date) from public.accounting_periods), date_trunc('month', current_date)::date, 'les mois suivent la nouvelle date');
select public.start_accounting((date_trunc('month', current_date) - interval '2 months')::date);
select is((select bool_and(start_date = make_date(code::int, 1, 1)) from public.fiscal_years), true, 'l''exercice est l''année civile');
select is((select max(end_date) from public.accounting_periods), make_date(extract(year from current_date)::int, 12, 31), 'les mois vont jusqu''à la fin de cette année');
select is((select count(*)::int from public.accounting_periods p where not exists (select 1 from public.accounting_periods q where q.end_date + 1 = p.start_date)), 1, 'les mois se suivent sans trou');
select ok((select count(*) > 100 from public.accounting_accounts), 'le plan comptable est installé');
select is_empty($$select account_number from public.accounting_accounts a where length(account_number) > 2
                  and not exists (select 1 from public.accounting_accounts b where b.account_number <> a.account_number and starts_with(a.account_number, b.account_number))$$,
                'chaque compte prolonge un compte de regroupement');
select is_empty($$select a.account_number from public.accounting_accounts a join public.accounting_accounts b
                  on b.account_number <> a.account_number and starts_with(b.account_number, a.account_number) where a.allows_posting$$,
                'aucun compte de regroupement ne reçoit d''écriture');

-- ------------------------------------------------------------------ caisse
select pg_temp.login(4);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000);
select public.create_invoice_and_pay(pg_temp.pid('AGOSSOU'), pg_temp.fac(), pg_temp.items('CO-GEN,IN-INJ'), pg_temp.mode('CASH'), null, 6000);
select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), pg_temp.fac(), pg_temp.items('CO-GEN,IN-INJ'), pg_temp.mode('MTN'), null, null, 'MTN-1');
select public.request_invoice_waiver(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('CO-GEN'), 'INDIGENT', 'Sans ressources');
select public.request_invoice_waiver(pg_temp.pid('KPADONOU'), pg_temp.fac(), pg_temp.items('CO-GEN'), 'INDIGENT', 'Sans ressources');
select pg_temp.login(12);
select public.decide_invoice_waiver(pg_temp.waiver('DOSSOU'), true, 2000, 'Une partie');
select pg_temp.login(4);
select throws_ok($$select public.accounting_to_post(pg_temp.fac())$$, '42501', null, 'le caissier ne lit pas la comptabilité');
select is_empty($$select 1 from public.accounting_accounts$$, 'ni le plan comptable');
select throws_ok($$select public.post_pending_entries(pg_temp.fac())$$, '42501', null, 'ni ne comptabilise');
select pg_temp.login(11);
select is_empty($$select 1 from public.accounting_to_post(pg_temp.fac())$$, 'session ouverte : rien n''attend');
select pg_temp.login(4);
select public.close_cash_session((pg_temp.session()).id, 15500, 'Il manque 500');
select pg_temp.login(11);
select is_empty($$select 1 from public.accounting_to_post(pg_temp.fac())$$, 'session clôturée mais pas validée : rien n''attend');
select pg_temp.login(9);
select public.validate_cash_session((pg_temp.session()).id, 'Vu');
select throws_ok($$select public.post_pending_entries(pg_temp.fac())$$, '42501', null, 'le directeur financier ne comptabilise pas lui-même');
select pg_temp.login(11);
select results_eq($$select source_type, count(*)::int from public.accounting_to_post(pg_temp.fac()) where reason = 'READY' group by 1 order by 1$$,
  $$values ('INVOICE'::text, 4), ('PAYMENT', 2)$$, 'session validée : factures et paiements sont prêts');
select is(pg_temp.reason((pg_temp.session()).id), 'DECIDE_SHORTAGE', 'le manque attend une décision');
select throws_ok($$select public.decide_cash_shortage((pg_temp.session()).id, true, 'x')$$, '42501', null, 'pas celle du comptable');
select pg_temp.login(9);
select throws_ok($$select public.decide_cash_shortage((pg_temp.session()).id, true, ' ')$$, '22023', null, 'il faut dire pourquoi');
select lives_ok($$select public.decide_cash_shortage((pg_temp.session()).id, false, 'Erreur de rendu')$$, 'à la charge de la clinique');
select is((public.decide_cash_shortage((pg_temp.session()).id, true, 'Faute reconnue')).charged_to_cashier, true, 'la décision change tant que rien n''est écrit');
select pg_temp.login(11);
reset role;
select app.post_all_pending_entries();
select is_empty($$select 1 from public.accounting_entries$$, 'le passage automatique attend le premier passage du comptable');
set local role authenticated;
select is(public.post_pending_entries(pg_temp.fac()), '{"posted": 7, "errors": 0}'::jsonb, 'tout passe');
set constraints all immediate;
set constraints all deferred;
select pg_temp.login(9);
select throws_ok($$select public.start_accounting(date_trunc('month', current_date)::date)$$, '22023', null, 'la date de départ ne change plus après une écriture');
select pg_temp.login(11);
select is(public.post_pending_entries(pg_temp.fac()), '{"posted": 0, "errors": 0}'::jsonb, 'une seule fois');
select is(pg_temp.entry('INVOICE', (pg_temp.inv('AGOSSOU')).id), '41111 D 6000, 70611 C 5000, 70612 C 1000', 'facture : le patient doit, un produit par activité');
select is(pg_temp.entry('INVOICE', (pg_temp.inv('HOUNSOU')).id), '41111 D 1500, 41112 D 6000, 70611 C 6000, 70612 C 1500', 'facture assurée : part du patient et part de l''assureur');
select is(pg_temp.entry('PAYMENT', (select payment_id from public.payment_allocations where invoice_id = (pg_temp.inv('AGOSSOU')).id)), '5711 D 6000, 41111 C 6000', 'espèces : compte de caisse');
select is(pg_temp.entry('PAYMENT', (select payment_id from public.payment_allocations where invoice_id = (pg_temp.inv('HOUNSOU')).id)), '552 D 1500, 41111 C 1500', 'mobile money : son compte');
select is(pg_temp.entry('INVOICE', (pg_temp.inv('DOSSOU')).id), '41111 D 3000, 70611 C 3000', 'dispense : réduction, seul le net est comptabilisé');
select is(pg_temp.entry('WAIVER', pg_temp.waiver('DOSSOU')), null, 'sans écriture à part');
select is(pg_temp.entry('CASH_SESSION', (pg_temp.session()).id), '423 D 500, 5711 C 500', 'manque dû par le caissier');
select results_eq($$select auxiliary_id, balance from public.auxiliary_balance('STAFF', current_date)$$, $$select pg_temp.staff(4), 500::bigint$$, 'suivi à son nom, sur son dossier');
select pg_temp.login(9);
select throws_ok($$select public.decide_cash_shortage((pg_temp.session()).id, false, 'x')$$, '22023', null, 'une fois comptabilisé, il se corrige par écriture');
select pg_temp.login(11);
select results_eq($$select j.code::text, count(*)::int, max(right(e.entry_number, 6)::int) from public.accounting_entries e join public.accounting_journals j on j.id = e.journal_id group by 1 order by 1$$,
  $$values ('CA'::text, 2, 2), ('MM', 1, 1), ('VE', 4, 4)$$, 'numéros sans trou, par journal');
select is(pg_temp.balance('41111'), 8000::bigint, 'les patients doivent 3 000 et 5 000 nets');
select is(pg_temp.balance('5711'), 5500::bigint, 'la caisse contient ce qui a été compté, hors fond');
select results_eq($$select auxiliary_name like 'KPADONOU%', balance from public.auxiliary_balance('PATIENT', current_date) order by 2 desc$$,
  $$values (true, 5000::bigint), (false, 3000::bigint)$$, 'balance par patient, soldes nuls omis');

-- Facture impayée annulée après son passage : écriture inverse.
select pg_temp.login(9);
select public.cancel_invoice((pg_temp.inv('KPADONOU')).id, 'Erreur de patient');
select pg_temp.login(11);
select is((public.post_pending_entries(pg_temp.fac()) ->> 'posted')::int, 1, 'l''annulation passe en comptabilité');
select is(pg_temp.entry('INVOICE', (pg_temp.inv('KPADONOU')).id, 'CANCEL'), '41111 D -5000, 70611 C -5000', 'annulation en négatif');
select ok((select o.reversed_by_entry_id = r.id and r.reversal_of_entry_id = o.id from public.accounting_entries o join public.accounting_entries r on r.source_id = o.source_id and r.source_event = 'CANCEL'
           where o.source_id = (pg_temp.inv('KPADONOU')).id and o.source_event = 'POST'), 'les deux écritures sont reliées');
select is((public.post_pending_entries(pg_temp.fac()) ->> 'posted')::int, 0, 'une annulation ne passe qu''une fois');

-- Dispense accordée après le passage de la facture : réduction à part, répartie selon la part du patient.
-- Décidée une seconde avant l'écriture mais enregistrée après elle (passage simultané) : elle ne se perd pas.
reset role;
insert into public.invoice_waivers (organization_id, facility_id, invoice_id, reason_type, request_comment, requested_by, status, amount, decided_by, decided_at)
values (pg_temp.org(), pg_temp.fac(), (pg_temp.inv('AGOSSOU')).id, 'INDIGENT', 'Essai', '00000000-0000-4000-8000-000000001004', 'GRANTED', 1000,
        '00000000-0000-4000-8000-000000001012', now() - interval '1 second');
select results_eq($$select code, amount from app.waiver_split((pg_temp.inv('AGOSSOU')).id, 1000) where amount <> 0 order by 1$$,
  $$values ('REVENUE_CONSULTATION'::text, 833::bigint), ('REVENUE_NURSING', 167)$$, 'répartie au franc près');
select results_eq($$select code, amount from app.waiver_split((pg_temp.inv('HOUNSOU')).id, 1500) where amount <> 0 order by 1$$,
  $$values ('REVENUE_CONSULTATION'::text, 1200::bigint), ('REVENUE_NURSING', 300)$$, 'jamais plus que la part du patient assuré');
set local role authenticated;
select public.post_pending_entries(pg_temp.fac());
select is(pg_temp.entry('WAIVER', pg_temp.waiver('AGOSSOU')), '70611 D 833, 70612 D 167, 41111 C 1000', 'elle réduit les recettes, pas une charge');
select is((select count(*)::int from public.accounting_entries where source_type = 'WAIVER'), 1, 'celle déjà dans le net ne repasse pas');

-- Un compte manquant n'arrête que son document.
reset role;
update public.accounting_accounts set is_active = false where account_number = '515';
set local role authenticated;
select pg_temp.login(4);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 0);
select public.create_invoice_and_pay(pg_temp.pid('ADJOVI'), pg_temp.fac(), pg_temp.items('IN-INJ'), pg_temp.mode('CARD'), null, null, 'CB-1');
select public.close_cash_session((select id from public.cash_sessions where status = 'OPEN'), 300, 'Trop');
select pg_temp.login(9);
select public.validate_cash_session((select id from public.cash_sessions where status = 'CLOSED'), 'Vu');
select pg_temp.login(11);
select is(public.post_pending_entries(pg_temp.fac()), '{"posted": 2, "errors": 1}'::jsonb, 'les autres documents passent');
select is((select reason || ' ' || (message like 'Le compte 515%')::text from public.accounting_to_post(pg_temp.fac())), 'ERROR true', 'l''échec garde sa raison');
select throws_ok($$select public.set_accounting_mapping('PAYMENT_CARD', pg_temp.acc('6051'))$$, '22023', null, 'un mode de paiement demande un compte de trésorerie');
select throws_ok($$select public.set_accounting_mapping('CARD', null)$$, '22023', null, 'un usage général garde toujours un compte');
select throws_ok($$select public.set_accounting_mapping('N_IMPORTE', pg_temp.acc('5211'))$$, '22023', null, 'usage inconnu');
select lives_ok($$select public.set_accounting_mapping('PAYMENT_CARD', pg_temp.acc('5211'))$$, 'la carte va directement en banque');
select is(public.post_pending_entries(pg_temp.fac()), '{"posted": 1, "errors": 0}'::jsonb, 'le document en échec repart');
select is_empty($$select 1 from public.accounting_to_post(pg_temp.fac())$$, 'plus rien n''attend');
select is(pg_temp.balance('75881'), -300::bigint, 'excédent de caisse : produit');

-- --------------------------------------------------- factures des fournisseurs
select pg_temp.bill('EL-1', 10000, 12100, 18, 300);
select results_eq($$select reason, amount, cost_amount, suggested_account_id is null from public.accounting_to_post(pg_temp.fac())$$,
  $$values ('CHOOSE_ACCOUNT'::text, 12100::bigint, 11800::bigint, true)$$, 'sans commande de santé : le comptable choisit, l''AIB n''est pas une charge');
select is((public.post_pending_entries(pg_temp.fac()) ->> 'posted')::int, 0, 'elle ne passe pas seule');
select throws_ok($$select public.post_supplier_invoice((pg_temp.ff('EL-1')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('6052'), 'amount', 10000)))$$, '22023', null, 'la répartition couvre toute la charge');
select throws_ok($$select public.post_supplier_invoice((pg_temp.ff('EL-1')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('5211'), 'amount', 11800)))$$, '22023', null, 'pas sur un compte de banque');
select throws_ok($$select public.post_supplier_invoice((pg_temp.ff('EL-1')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('605'), 'amount', 11800)))$$, '22023', null, 'ni sur un compte de regroupement');
select lives_ok($$select public.post_supplier_invoice((pg_temp.ff('EL-1')).id, jsonb_build_array(
  jsonb_build_object('account_id', pg_temp.acc('6052'), 'amount', 11000), jsonb_build_object('account_id', pg_temp.acc('628'), 'amount', 800)))$$, 'le comptable répartit la facture');
select is(pg_temp.entry('SUPPLIER_INVOICE', (pg_temp.ff('EL-1')).id), '6052 D 11000, 628 D 800, 4492 D 300, 4011 C 12100', 'charges, AIB et dette au fournisseur');
select throws_ok($$select public.post_supplier_invoice((pg_temp.ff('EL-1')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('6052'), 'amount', 11800)))$$, '22023', null, 'une seule fois');
select throws_ok(format($$select public.post_supplier_invoice((pg_temp.ff('EL-1')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc(%L), 'amount', 11800)))$$, n), '22023', null, 'facture refusée sur le compte ' || n)
from unnest(array['101', '129', '162', '82', '681', '6033', '281']) n;
select throws_ok($$select public.set_accounting_tax_regime('REAL', true)$$, '42501', null, 'le comptable ne choisit pas le régime fiscal');
select pg_temp.login(9);
select throws_ok($$select public.set_accounting_tax_regime('TPS', true)$$, '22023', null, 'pas de TVA récupérée avec la TPS');
select lives_ok($$select public.set_accounting_tax_regime('REAL', true)$$, 'au réel, le directeur financier rend la TVA récupérable');
select pg_temp.login(11);
-- Remise de 11 800 taxes comprises : la TVA baisse avec elle.
select pg_temp.bill('REMISE', 100000, 106200, 18, 0, current_date, 11800);
select public.post_supplier_invoice((pg_temp.ff('REMISE')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('4091'), 'amount', 90000)));
select is(pg_temp.entry('SUPPLIER_INVOICE', (pg_temp.ff('REMISE')).id), '4091 D 90000, 4452 D 16200, 4011 C 106200', 'TVA au prorata ; un acompte va sur 4091 au nom du fournisseur');
select pg_temp.bill('SOLDE', 100000, 11800, 18, 0, current_date, 106200);
select is((select cost_amount from public.accounting_to_post(pg_temp.fac())), 10000::bigint, 'facture de solde : la charge reste positive');
select public.post_supplier_invoice((pg_temp.ff('SOLDE')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('6052'), 'amount', 10000)));
select pg_temp.login(9);
select pg_temp.bill('AIB', 100000, 1000, 18, 1000, current_date, 118000);
select lives_ok($$select public.post_supplier_invoice((pg_temp.ff('AIB')).id, '[]')$$, 'acompte qui couvre tout sauf l''AIB : aucune charge');
select is(pg_temp.entry('SUPPLIER_INVOICE', (pg_temp.ff('AIB')).id), '4492 D 1000, 4011 C 1000', 'seulement l''AIB et la dette');
select pg_temp.bill('TROP', 100000, 500, 18, 1000, current_date, 118500);
select public.post_supplier_invoice((pg_temp.ff('TROP')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('6052'), 'amount', 500)));
select is(pg_temp.entry('SUPPLIER_INVOICE', (pg_temp.ff('TROP')).id), '6052 C 500, 4492 D 1000, 4011 C 500', 'déduction plus forte : en moins des charges');
select pg_temp.login(9);
select public.cancel_supplier_invoice((pg_temp.ff(x)).id, 'Fin de l''essai') from unnest(array['REMISE', 'SOLDE', 'AIB', 'TROP']) x;
select pg_temp.login(11);
select public.post_pending_entries(pg_temp.fac());
select pg_temp.bill('EL-2', 10000, 11800, 18);
select results_eq($$select cost_amount, suggested_account_id from public.accounting_to_post(pg_temp.fac())$$, $$values (10000::bigint, pg_temp.acc('6052'))$$, 'hors TVA, avec le dernier compte de ce fournisseur');
select public.post_supplier_invoice((pg_temp.ff('EL-2')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('6052'), 'amount', 10000)));
select is(pg_temp.entry('SUPPLIER_INVOICE', (pg_temp.ff('EL-2')).id), '6052 D 10000, 4452 D 1800, 4011 C 11800', 'TVA à part');
select pg_temp.login(9);
select public.cancel_supplier_invoice((pg_temp.ff('EL-2')).id, 'Pas pour nous');
select pg_temp.login(11);
select public.post_pending_entries(pg_temp.fac());
select is(pg_temp.entry('SUPPLIER_INVOICE', (pg_temp.ff('EL-2')).id, 'CANCEL'), '6052 D -10000, 4452 D -1800, 4011 C -11800', 'bon à payer retiré : annulation en négatif');
select is(pg_temp.balance('4011'), -12100::bigint, 'on doit la première facture');
select pg_temp.bill('VIEUX', 5000, 5000, 0, 0, (date_trunc('month', current_date) - interval '3 months')::date);
select is(pg_temp.reason((pg_temp.ff('VIEUX')).id), 'CHOOSE_ACCOUNT', 'facture d''avant le départ, acceptée après : le comptable décide');
select public.post_supplier_invoice((pg_temp.ff('VIEUX')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('129'), 'amount', 5000)));
select is((select e.entry_date from public.accounting_entries e where e.source_id = (pg_temp.ff('VIEUX')).id), (pg_temp.month(2)).start_date, 'inscrite au premier jour de la comptabilité');

-- Déjà dans les soldes de départ : elle sort de la liste sans écriture ; annulée ensuite, elle demande de corriger le solde.
select pg_temp.bill('REPRISE', 7000, 7000, 0, 0, (date_trunc('month', current_date) - interval '3 months')::date);
select throws_ok($$select public.settle_opening_document('SUPPLIER_INVOICE', (pg_temp.ff('REPRISE')).id, 'POST', 'x')$$, '42501', null, 'le comptable ne l''écarte pas seul');
select pg_temp.login(9);
select throws_ok($$select public.settle_opening_document('SUPPLIER_INVOICE', (pg_temp.ff('REPRISE')).id, 'POST', ' ')$$, '22023', null, 'il faut dire pourquoi');
select lives_ok($$select public.settle_opening_document('SUPPLIER_INVOICE', (pg_temp.ff('REPRISE')).id, 'POST', 'Dans les soldes de départ')$$, 'facture déjà dans les soldes de départ');
select is_empty($$select 1 from public.accounting_to_post(pg_temp.fac())$$, 'elle n''attend plus');
select lives_ok($$select public.unsettle_opening_document((select id from public.accounting_opening_documents))$$, 'un rattachement par erreur se défait');
select is(pg_temp.reason((pg_temp.ff('REPRISE')).id), 'CHOOSE_ACCOUNT', 'la facture revient dans la liste');
select public.settle_opening_document('SUPPLIER_INVOICE', (pg_temp.ff('REPRISE')).id, 'POST', 'Dans les soldes de départ');
select pg_temp.login(11);
select throws_ok($$select public.unsettle_opening_document((select id from public.accounting_opening_documents))$$, '42501', null, 'pas par le comptable');
select pg_temp.login(9);
select public.cancel_supplier_invoice((pg_temp.ff('REPRISE')).id, 'Erreur');
select is(pg_temp.reason((pg_temp.ff('REPRISE')).id), 'OPENING_BALANCE', 'annulée depuis : le solde de départ est à corriger');
select public.settle_opening_document('SUPPLIER_INVOICE', (pg_temp.ff('REPRISE')).id, 'CANCEL', 'Corrigé par OD');
select throws_ok($$select public.unsettle_opening_document((select id from public.accounting_opening_documents where source_event = 'POST'))$$, '22023', null, 'une facture annulée ne revient pas');
select pg_temp.bill('RECENTE', 7000, 7000);
select pg_temp.login(9);
select throws_ok($$select public.settle_opening_document('SUPPLIER_INVOICE', (pg_temp.ff('RECENTE')).id, 'POST', 'x')$$, '22023', null, 'pas pour une facture d''après le départ');
select pg_temp.login(11);
select public.post_supplier_invoice((pg_temp.ff('RECENTE')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('6052'), 'amount', 7000)));

-- ------------------------------------------------------------ plan comptable
select throws_ok($$select public.save_accounting_account(null, '9999', 'X')$$, '22023', null, 'pas de classe 9');
select throws_ok($$select public.save_accounting_account(null, '7401', 'X')$$, '22023', null, 'un compte prolonge le plan');
select throws_ok($$select public.save_accounting_account(null, '5211', 'X')$$, '23505', null, 'pas de doublon');
select throws_ok($$select public.save_accounting_account(null, '52111', 'X')$$, '22023', null, 'un compte qui reçoit des écritures ne se subdivise pas');
select lives_ok($$select public.save_accounting_account(null, '5212', 'Banque secondaire')$$, 'une deuxième banque');
select throws_ok($$select public.save_accounting_account(pg_temp.acc('5711'), '5711', 'Caisse', true, null, false, (select updated_at from public.accounting_accounts where account_number = '5711'))$$, '22023', null, 'un compte utilisé par les écritures automatiques reste actif');
select throws_ok($$select public.save_accounting_account(pg_temp.acc('5212'), '5212', 'BOA', true, null, true, now() - interval '1 day')$$, '40001', null, 'compte modifié entre-temps');
select throws_ok($$select public.save_accounting_account(pg_temp.acc('6052'), '6052', 'Courant', false, null, true, (select updated_at from public.accounting_accounts where account_number = '6052'))$$, '22023', null, 'un compte déjà écrit reste ouvert aux écritures');
select pg_temp.login(9);
select throws_ok($$select public.save_accounting_account(null, '5213', 'X')$$, '42501', null, 'le directeur financier ne gère pas le plan');

-- ------------------------------------------------------- écritures manuelles
select throws_ok($$select pg_temp.od('R-1', 100)$$, '42501', null, 'le directeur financier ne saisit pas');
select pg_temp.login(11);
select throws_ok($$select public.record_manual_entry(pg_temp.fac(), 'VE', current_date, 'R-1', 'X', jsonb_build_array(pg_temp.line('6051', 5, 0), pg_temp.line('5211', 0, 5)))$$, '22023', null, 'pas de saisie dans les ventes');
select throws_ok($$select public.record_manual_entry(pg_temp.fac(), 'OD', current_date, 'R-1', 'X', jsonb_build_array(pg_temp.line('6051', 5, 0), pg_temp.line('5211', 0, 4)))$$, '22023', null, 'débit = crédit');
select throws_ok($$select public.record_manual_entry(pg_temp.fac(), 'OD', current_date, 'R-1', 'X', jsonb_build_array(pg_temp.line('6051', 5, 5), pg_temp.line('5211', 0, 0)))$$, '22023', null, 'un seul côté par ligne');
select throws_ok($$select pg_temp.od('R-1', 100, current_date + 1)$$, '22023', null, 'pas dans le futur');
select throws_ok($$select pg_temp.od('', 100)$$, '22023', null, 'une pièce est obligatoire');
select throws_ok($$select pg_temp.od('R-1', 100, current_date, '605')$$, '22023', null, 'pas sur un compte de regroupement');
select throws_ok($$select pg_temp.od('R-1', 100, current_date, '4011')$$, '22023', null, 'un compte de tiers nomme le tiers');
select throws_ok($$select public.record_manual_entry(pg_temp.fac(), 'AN', (pg_temp.month(2)).start_date, 'R-1', 'X', jsonb_build_array(pg_temp.line('41112', 5, 0, pg_temp.pid('DOSSOU')), pg_temp.line('121', 0, 5)))$$, '22023', null, 'un patient n''est pas un assureur');
select throws_ok($$select public.record_manual_entry(pg_temp.fac(), 'AN', (pg_temp.month(2)).start_date, 'R-1', 'X', jsonb_build_array(pg_temp.line('5211', 5, 0, pg_temp.pid('DOSSOU')), pg_temp.line('121', 0, 5)))$$, '22023', null, 'pas de tiers sur la banque');
select throws_ok($$select pg_temp.od('R-1', 100, current_date - 731)$$, '22023', null, 'pas une pièce de plus de deux ans');
select throws_ok($$select pg_temp.od('T-1', 100, current_date, '4711')$$, '22023', null, 'un débiteur divers se nomme');
select lives_ok($$select public.save_accounting_third_party(null, 'Bailleur')$$, 'on crée un débiteur ou créditeur');
select throws_ok($$select public.save_accounting_third_party(null, ' bailleur ')$$, '23505', null, 'une seule fois');
select lives_ok($$select public.record_manual_entry(pg_temp.fac(), 'OD', current_date, 'T-1', 'Tiers et plusieurs lignes', jsonb_build_array(
  pg_temp.line('622', 300, 0), pg_temp.line('4711', 200, 0, (select id from public.accounting_third_parties)), pg_temp.line('421', 0, 400, '00000000-0000-4000-8000-000000001004'),
  pg_temp.line('5211', 0, 100)))$$, 'plusieurs débits, plusieurs crédits, chacun son tiers');
select public.cancel_manual_entry((pg_temp.manual('T-1')).id, 'Fin de l''essai');
select lives_ok($$select public.save_accounting_third_party((select id from public.accounting_third_parties), 'Bailleur', false, (select updated_at from public.accounting_third_parties))$$, 'on le désactive');
select throws_ok($$select public.record_manual_entry(pg_temp.fac(), 'OD', current_date, 'T-2', 'X', jsonb_build_array(
  pg_temp.line('4711', 200, 0, (select id from public.accounting_third_parties)), pg_temp.line('5211', 0, 200)))$$, '22023', null, 'un tiers désactivé ne reçoit plus d''écriture');
select throws_ok($$select pg_temp.od('R-0', 100, (pg_temp.month(2)).start_date - 1)$$, '22023', null, 'ni une pièce d''avant le départ');
select throws_ok($$select public.record_manual_entry(pg_temp.fac(), 'AN', current_date, 'S', 'X', jsonb_build_array(pg_temp.line('5211', 5, 0), pg_temp.line('121', 0, 5)))$$, '22023', null, 'les soldes de départ se datent du départ');
select throws_ok($$select public.record_manual_entry(pg_temp.fac(), 'OD', current_date, 'N', 'X', jsonb_build_array(pg_temp.line('6051', -5, 0), pg_temp.line('5211', 0, -5)))$$, '22023', null, 'pas de montant négatif à la saisie');
select lives_ok($$select public.record_manual_entry(pg_temp.fac(), 'AN', (pg_temp.month(2)).start_date, 'SOLDES', 'Soldes de départ', jsonb_build_array(
  pg_temp.line('5211', 1000000, 0), pg_temp.line('41112', 50000, 0, pg_temp.insurer('ASD')), pg_temp.line('121', 0, 1050000)))$$, 'soldes de départ, avec leurs tiers');
select lives_ok($$select pg_temp.od('R-1', 100, current_date, '6051', '5211', '00000000-0000-4000-8000-00000000aaaa')$$, 'écriture saisie');
select is((select (pg_temp.od('R-1', 100, current_date, '6051', '5211', '00000000-0000-4000-8000-00000000aaaa')).id), (pg_temp.manual('R-1')).id, 'le même envoi ne saisit pas deux fois');
select throws_ok($$select pg_temp.od('R-1', 999, current_date, '6051', '5211', '00000000-0000-4000-8000-00000000aaaa')$$, '22023', null, 'ni avec un autre contenu');
select throws_ok($$select pg_temp.od(' r-1 ', 100)$$, '23505', null, 'la même pièce ne se saisit pas deux fois');
select lives_ok($$select pg_temp.od('R-1', 101)$$, 'mais une autre opération de la même pièce passe');
select public.cancel_manual_entry((select e.id from public.accounting_entries e join public.accounting_entry_lines l on l.accounting_entry_id = e.id where l.debit = 101), 'Essai');
select ok((pg_temp.manual('R-1')).entry_number is null, 'pas de numéro avant la validation');
select is(coalesce(pg_temp.balance('6051'), 0), 0::bigint, 'ni d''effet sur la balance');
select throws_ok($$select public.decide_manual_entry((pg_temp.manual('R-1')).id, 'POSTED')$$, '42501', null, 'le comptable ne valide pas');
select pg_temp.login(9);
select throws_ok($$select public.decide_manual_entry((pg_temp.manual('R-1')).id, 'REFUSED')$$, '22023', null, 'un refus s''explique');
select is((public.decide_manual_entry((pg_temp.manual('R-1')).id, 'POSTED')).status, 'POSTED', 'le directeur financier valide');
select ok((pg_temp.manual('R-1')).entry_number like 'OD-%', 'numéro attribué');
select throws_ok($$select public.decide_manual_entry((pg_temp.manual('R-1')).id, 'REFUSED', 'x')$$, '22023', null, 'une seule décision');
select public.decide_manual_entry((pg_temp.manual('SOLDES')).id, 'POSTED');
select pg_temp.login(11);
select pg_temp.od('R-2', 200);
select throws_ok($$select public.cancel_manual_entry((pg_temp.manual('R-2')).id, null)$$, '22023', null, 'un retrait s''explique');
select is((public.cancel_manual_entry((pg_temp.manual('R-2')).id, 'Mauvais montant')).status, 'CANCELLED', 'le comptable retire sa saisie');
select lives_ok($$select pg_temp.od('R-2', 250)$$, 'puis ressaisit la même pièce');
select pg_temp.login(9);
select public.decide_manual_entry((pg_temp.manual('R-2')).id, 'REFUSED', 'Sans justificatif');
select pg_temp.login(11);
select throws_ok($$select public.request_entry_reversal((select id from public.accounting_entries where source_type = 'PAYMENT' limit 1), current_date, 'x')$$, '22023', null, 'une écriture automatique suit son document');
select throws_ok($$select public.request_entry_reversal((pg_temp.manual('R-1')).id, current_date, ' ')$$, '22023', null, 'une contre-passation s''explique');
select lives_ok($$select public.request_entry_reversal((pg_temp.manual('R-1')).id, current_date, 'Compte erroné')$$, 'contre-passation demandée');
select throws_ok($$select public.request_entry_reversal((select id from public.accounting_entries where document_reference = 'R-1' and status = 'POSTED'), current_date, 'Encore')$$, '22023', null, 'une seule à la fois');
select pg_temp.login(9);
select is(pg_temp.balance('6051'), 100::bigint, 'sans effet avant sa validation');
select public.decide_manual_entry((select id from public.accounting_entries where document_reference = 'R-1' and status = 'TO_VALIDATE'), 'POSTED');
select is((select count(*)::int from public.accounting_entries where document_reference = 'R-1' and (reversed_by_entry_id is not null or reversal_of_entry_id is not null)), 2, 'validée, les deux sont reliées');
select is(coalesce(pg_temp.balance('6051'), 0), 0::bigint, 'et s''annulent');
select pg_temp.login(11);
select lives_ok($$select pg_temp.od('R-1', 120, current_date, '6052')$$, 'la pièce contre-passée se ressaisit');
select pg_temp.login(9);
select public.decide_manual_entry((select id from public.accounting_entries where document_reference = 'R-1' and status = 'TO_VALIDATE'), 'POSTED');

-- --------------------------------------------------------- balance, grand livre
select results_eq($$select opening_debit, debit from public.trial_balance((pg_temp.month(2)).start_date, (pg_temp.month(2)).end_date) where account_number = '41112'$$,
  $$values (50000::bigint, 0::bigint)$$, 'les soldes de départ sont une ouverture, pas un mouvement');
select results_eq($$select description, balance from public.general_ledger(pg_temp.acc('41112'), (pg_temp.month(2)).start_date, (pg_temp.month(2)).end_date)$$,
  $$values ('Solde d''ouverture'::text, 50000::bigint)$$, 'au grand livre aussi');
select results_eq($$select debit, credit from public.trial_balance(date_trunc('month', current_date)::date, current_date) where account_number = '6051'$$,
  $$select 0::bigint, 0::bigint where false$$, 'une écriture annulée ne gonfle pas les mouvements');
select results_eq($$select sum(opening_debit - opening_credit)::bigint, sum(debit - credit)::bigint, sum(closing_debit - closing_credit)::bigint
                    from public.trial_balance(date_trunc('month', current_date)::date, current_date)$$, $$values (0::bigint, 0::bigint, 0::bigint)$$, 'la balance est équilibrée');
select is((select balance from public.general_ledger(pg_temp.acc('41111'), date_trunc('month', current_date)::date, current_date) offset (select count(*) - 1 from public.general_ledger(pg_temp.acc('41111'), date_trunc('month', current_date)::date, current_date))),
          pg_temp.balance('41111'), 'le grand livre finit au solde de la balance');
select is((select count(*)::int from public.general_ledger(pg_temp.acc('41111'), date_trunc('month', current_date)::date, current_date, null, pg_temp.pid('AGOSSOU'))), 4, 'grand livre d''un patient : ouverture, facture, règlement, réduction');
select throws_ok($$select * from public.trial_balance(date_trunc('month', current_date)::date, (date_trunc('year', current_date) + interval '1 year')::date)$$, '22023', null, 'une période tient dans un exercice');
select pg_temp.login(12);
select isnt_empty($$select 1 from public.trial_balance(date_trunc('month', current_date)::date, current_date)$$, 'le directeur lit la balance');
select throws_ok($$select pg_temp.od('R-9', 1)$$, '42501', null, 'mais n''écrit pas');
select pg_temp.login(15);
select throws_ok($$select * from public.trial_balance(date_trunc('month', current_date)::date, current_date)$$, '42501', null, 'le pharmacien ne lit pas la balance');
select is_empty($$select 1 from public.accounting_entries$$, 'ni les écritures');
select is_empty($$select 1 from public.accounting_entry_lines$$, 'ni leurs lignes');

-- ------------------------------------------------------------------- clôture
select pg_temp.login(11);
select throws_ok($$select public.close_accounting_period((pg_temp.month(2)).id)$$, '42501', null, 'le comptable ne clôture pas');
select pg_temp.od('M-2', 700, (pg_temp.month(2)).start_date + 3);
select pg_temp.login(9);
select throws_ok($$select public.close_accounting_period((pg_temp.month(0)).id)$$, '22023', null, 'pas le mois en cours');
select throws_ok($$select public.close_accounting_period((pg_temp.month(1)).id)$$, '22023', null, 'dans l''ordre');
select throws_ok($$select public.close_accounting_period((pg_temp.month(2)).id)$$, '22023', null, 'pas avec une écriture à valider');
select public.decide_manual_entry((pg_temp.manual('M-2')).id, 'POSTED');
select is((public.close_accounting_period((pg_temp.month(2)).id)).status, 'CLOSED', 'le mois est clos');
select pg_temp.login(11);
select results_eq($$select e.entry_date, e.document_date from pg_temp.od('M-3', 700, (pg_temp.month(2)).start_date + 3) e$$,
  $$values ((pg_temp.month(1)).start_date, (pg_temp.month(2)).start_date + 3)$$, 'il ne reçoit plus d''écriture : la pièce va au premier jour ouvert, avec sa vraie date');
select public.cancel_manual_entry((pg_temp.manual('M-3')).id, 'Fin de l''essai');
select pg_temp.bill('TARD', 4000, 4000, 0, 0, (pg_temp.month(2)).start_date + 2);
select public.post_supplier_invoice((pg_temp.ff('TARD')).id, jsonb_build_array(jsonb_build_object('account_id', pg_temp.acc('6052'), 'amount', 4000)));
select results_eq($$select entry_date, document_date from public.accounting_entries where source_id = (pg_temp.ff('TARD')).id$$,
  $$values ((pg_temp.month(1)).start_date, (pg_temp.month(2)).start_date + 2)$$, 'un document en retard va au premier jour ouvert, avec sa vraie date');
select pg_temp.bill('TARD-2', 4000, 4000, 0, 0, (pg_temp.month(1)).start_date + 2);
select pg_temp.login(9);
select throws_ok($$select public.close_accounting_period((pg_temp.month(1)).id)$$, '22023', null, 'pas avec un document à comptabiliser');
select throws_ok($$select public.reopen_accounting_period((pg_temp.month(2)).id, null)$$, '22023', null, 'une réouverture s''explique');
select is((public.reopen_accounting_period((pg_temp.month(2)).id, 'Facture oubliée')).status, 'OPEN', 'le dernier mois clos se rouvre');
select throws_ok($$select public.reopen_accounting_period((pg_temp.month(2)).id, 'x')$$, '22023', null, 'un mois ouvert ne se rouvre pas');

-- Établissement suspendu : ses écritures restent à traiter, sans bloquer la clôture.
select pg_temp.login(11);
select pg_temp.od('SUSP', 5);
reset role;
update public.facilities set status = 'SUSPENDED' where id = pg_temp.fac();
set local role authenticated;
select throws_ok($$select public.cancel_manual_entry((pg_temp.manual('SUSP')).id, 'x') from (select pg_temp.login(4)) z$$, 'P0002', null, 'invisible pour le caissier');
select pg_temp.login(9);
select is((public.decide_manual_entry((pg_temp.manual('SUSP')).id, 'REFUSED', 'Site fermé')).status, 'REFUSED', 'décidée par qui a le droit partout');
reset role;
update public.facilities set status = 'ACTIVE' where id = pg_temp.fac();
set local role authenticated;

-- Avant le départ : la facture annulée se corrige pour son net.
reset role;
update public.invoice_waivers set decided_at = (pg_temp.month(2)).start_date - interval '3 days' where id = pg_temp.waiver('DOSSOU');
update public.invoices set invoice_date = (pg_temp.month(2)).start_date - 3 where id = (pg_temp.inv('DOSSOU')).id;
update public.invoices set status = 'CANCELLED', cancelled_at = now(), cancelled_by = '00000000-0000-4000-8000-000000001009', cancel_reason = 'Essai' where id = (pg_temp.inv('DOSSOU')).id;
select is((select amount from app.accounting_sources(pg_temp.org()) where source_id = (pg_temp.inv('DOSSOU')).id and needs_account), 3000::bigint, 'le solde de départ contenait le net');
set local role authenticated;

-- -------------------------------------------------------------------- verrous
select throws_ok($$update public.accounting_entries set description = 'x'$$, '42501', null, 'aucune modification directe');
select throws_ok($$insert into public.accounting_entry_lines (organization_id) values (pg_temp.org())$$, '42501', null, 'ni ajout direct');
reset role;
select throws_ok($$update public.accounting_entries set description = 'x' where status = 'POSTED'$$, '22023', null, 'même en base, une écriture ne change pas');
select throws_ok($$delete from public.accounting_entries$$, '22023', null, 'ni ne s''efface');
select throws_ok($$update public.accounting_accounts set account_number = '5719' where account_number = '5711'$$, '22023', null, 'un compte utilisé garde son numéro');
set constraints all immediate;
select throws_ok($$truncate public.accounting_entries cascade$$, '22023', null, 'ni ne se vide');
select throws_ok($$update public.accounting_entry_lines set debit = debit + 1 where debit > 0$$, '22023', null, 'ni ses lignes');
select throws_ok($$delete from public.accounting_entry_lines$$, '22023', null, 'ses lignes non plus');
select throws_ok($$insert into public.accounting_entries (organization_id, facility_id, journal_id, fiscal_year_id, accounting_period_id, entry_number, entry_date, document_date, document_reference,
                     description, origin, status, recorded_by, decided_by, decided_at, posted_at)
                   select pg_temp.org(), pg_temp.fac(), j.id, p.fiscal_year_id, p.id, 'X-1', p.start_date, p.start_date, 'X', 'X', 'MANUAL', 'POSTED',
                          '00000000-0000-4000-8000-000000001011', '00000000-0000-4000-8000-000000001009', now(), now()
                   from public.accounting_journals j, pg_temp.month(0) p where j.code = 'OD'$$, '23514', null, 'une écriture sans lignes est refusée à la fin de la transaction');
select is_empty($$select accounting_entry_id from public.accounting_entry_lines group by 1 having sum(debit) <> sum(credit) or count(*) < 2$$, 'toutes les écritures sont équilibrées');
select set_config('request.jwt.claims', '', true);
select lives_ok($$select app.post_all_pending_entries()$$, 'le passage automatique fonctionne sans utilisateur');
select is((select count(*)::int from cron.job where jobname = 'accounting-posting'), 1, 'il est programmé');

select * from finish();
rollback;
