-- Remboursement ordonné par le directeur financier, exécuté par un caissier à session ouverte (n°2 et 23).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil · 4 caisse · 5 médecin · 6 chirurgien · 7 anesthésiste · 8 sage-femme · 9 DF · 11 comptable · 12 directeur
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p_name and first_name not like 'Bébé%' $$;
create function pg_temp.items(p_codes text) returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('service_id', s.id)) from public.service_catalog s where s.code = any (string_to_array(p_codes, ','))
$$;
create function pg_temp.mode(p_code text) returns uuid language sql security definer as $$ select id from public.payment_methods where code = p_code $$;
create function pg_temp.inv(p_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.patient_id = pg_temp.pid(p_name) order by i.issued_at desc, i.invoice_number desc limit 1
$$;
create function pg_temp.session() returns public.cash_sessions language sql security definer as $$
  select s.* from public.cash_sessions s order by (s.status = 'OPEN') desc, s.created_at desc limit 1
$$;
create function pg_temp.ref(p_name text) returns public.refunds language sql security definer as $$
  select r.* from public.refunds r where r.patient_id = pg_temp.pid(p_name) order by r.refund_number desc limit 1
$$;
create function pg_temp.open(p_float int) returns void language sql as $$
  select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), p_float)
$$;
create function pg_temp.entry(p_type text, p_id uuid, p_event text default 'POST') returns text language sql security definer as $$
  select string_agg(left(a.account_number, 2) || case when l.debit <> 0 then ' D ' || l.debit else ' C ' || l.credit end, ', ' order by l.line_number)
  from public.accounting_entries e join public.accounting_entry_lines l on l.accounting_entry_id = e.id join public.accounting_accounts a on a.id = l.account_id
  where e.source_type = p_type and e.source_id = p_id and e.source_event = p_event
$$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

select pg_temp.login(4);
select pg_temp.open(10000);
select public.create_invoice_and_pay(pg_temp.pid('AGOSSOU'), pg_temp.fac(), pg_temp.items('CONS-GEN'), pg_temp.mode('CASH'), null, 5000);
select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), pg_temp.fac(), pg_temp.items('CONS-GEN'), pg_temp.mode('MTN'), null, null, 'MTN-1');
select pg_temp.login(9);
select throws_ok($$select public.order_refund((pg_temp.inv('AGOSSOU')).id, 'Erreur')$$, '22023',
  'La caisse de ce paiement est encore ouverte : annulez simplement la facture.', 'caisse encore ouverte : annulation simple');
select pg_temp.login(4);
select public.close_cash_session((pg_temp.session()).id, 15000);
create temp table first_session as select (pg_temp.session()).id;
grant select on first_session to authenticated;
select throws_ok($$select public.order_refund((pg_temp.inv('AGOSSOU')).id, 'Erreur')$$, '42501', null, 'le caissier n''ordonne pas');
select pg_temp.login(12);
select throws_ok($$select public.order_refund((pg_temp.inv('AGOSSOU')).id, 'Erreur')$$, '42501', null, 'le directeur non plus : c''est le directeur financier');
select pg_temp.login(9);
select throws_ok($$select public.order_refund((pg_temp.inv('AGOSSOU')).id, ' ')$$, '22023', null, 'motif obligatoire');
select throws_ok($$select public.cancel_invoice((pg_temp.inv('AGOSSOU')).id, 'Erreur')$$, '22023', null, 'pas d''annulation simple une fois la caisse clôturée');
select lives_ok($$select public.order_refund((pg_temp.inv('AGOSSOU')).id, 'Acte jamais réalisé')$$, 'le directeur financier ordonne');
select is((pg_temp.ref('AGOSSOU')).amount, 5000, 'tout ce que la patiente a payé');
select ok((pg_temp.ref('AGOSSOU')).refund_number like 'RMB-%', 'l''ordre porte un numéro');
select is((pg_temp.inv('AGOSSOU')).status::text, 'PAID', 'la facture reste payée tant que l''argent n''est pas rendu');
select throws_ok($$select public.order_refund((pg_temp.inv('AGOSSOU')).id, 'Encore')$$, '22023', null, 'un seul ordre par facture');
select throws_ok($$select public.pay_refund((pg_temp.ref('AGOSSOU')).id, pg_temp.mode('CASH'), 'Agossou')$$, '42501', null, 'le directeur financier ne sort pas l''argent');

select pg_temp.login(5);
select is((select count(*)::int from public.refunds), 0, 'le médecin ne voit pas les remboursements');
select throws_ok($$select * from public.list_refunds(pg_temp.fac())$$, '42501', null, 'ni leur liste');

select pg_temp.login(4);
select throws_ok($$select public.pay_refund((pg_temp.ref('AGOSSOU')).id, pg_temp.mode('CASH'), 'Agossou')$$, '22023', 'Ouvrez d''abord votre session de caisse.', 'il faut une caisse ouverte');
select pg_temp.open(3000);
select is((select t ->> 'value' from jsonb_array_elements(public.dashboard(pg_temp.fac()) -> 'tasks') t where t ->> 'key' = 'refunds_to_pay'), '1', 'le caissier le voit à son tableau de bord');
select throws_like($$select public.pay_refund((pg_temp.ref('AGOSSOU')).id, pg_temp.mode('CASH'), 'Agossou')$$, '%pas assez d''espèces%', 'le tiroir doit suffire');
select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('CONS-GEN'), pg_temp.mode('CASH'), null, 5000);
select throws_ok($$select public.pay_refund((pg_temp.ref('AGOSSOU')).id, pg_temp.mode('CASH'), ' ')$$, '22023', null, 'qui reçoit : obligatoire');
select throws_ok($$select public.pay_refund((pg_temp.ref('AGOSSOU')).id, pg_temp.mode('MTN'), 'Agossou')$$, '22023', null, 'mobile money : référence obligatoire');
select lives_ok($$select public.pay_refund((pg_temp.ref('AGOSSOU')).id, pg_temp.mode('CASH'), 'Agossou elle-même')$$, 'le caissier rend l''argent');
select throws_like($$select public.pay_refund((pg_temp.ref('AGOSSOU')).id, pg_temp.mode('CASH'), 'Agossou elle-même')$$, '%deuxième fois%', 'jamais deux fois');
select is((pg_temp.inv('AGOSSOU')).status::text || ':' || (pg_temp.inv('AGOSSOU')).cancel_reason, 'CANCELLED:Acte jamais réalisé', 'la facture est annulée');
select is((select balance_due from public.invoice_balances where invoice_id = (pg_temp.inv('AGOSSOU')).id), 5000, 'plus aucun paiement ne la couvre');
select is((select kind || ' ' || amount from public.cash_session_payouts((pg_temp.session()).id)), 'REFUND 5000', 'la sortie figure dans la session du caissier');
select is((select method_type || ':' || method_name from public.cash_session_payouts((pg_temp.session()).id)), 'CASH:Espèces', 'avec son mode');
select pg_temp.login(1);
select is((select count(*)::int from public.cash_session_payouts((pg_temp.session()).id)), 0, 'l''administrateur ne lit ni le patient ni le motif');
select is((select count(*)::int from public.domain_events where entity_type = 'refund'), 0, 'ni les événements de remboursement');
select pg_temp.login(9);
select is((select count(*)::int from public.cash_session_payouts((pg_temp.session()).id)), 1, 'le directeur financier, si');
select ok((select count(*) from public.domain_events where entity_type = 'refund') > 0, 'et les événements');
select pg_temp.login(4);
select is((public.close_cash_session((pg_temp.session()).id, 3000)).expected_cash, 3000, 'espèces attendues : 3 000 + 5 000 - 5 000');
select is((select expected_cash from public.cash_sessions where id = (select id from first_session)), 15000, 'la session clôturée ne change pas');
select is((select status::text from public.payments where patient_id = pg_temp.pid('AGOSSOU')), 'COMPLETED', 'ni son encaissement');

-- Retrait d'un ordre
select pg_temp.login(9);
select public.order_refund((pg_temp.inv('HOUNSOU')).id, 'Doublon');
select throws_ok($$select public.cancel_refund((pg_temp.ref('AGOSSOU')).id, 'x')$$, '22023', 'L''argent a déjà été rendu.', 'un remboursement fait ne se retire pas');
select lives_ok($$select public.cancel_refund((pg_temp.ref('HOUNSOU')).id, 'Ce n''était pas un doublon')$$, 'un ordre en attente se retire');
select is((pg_temp.inv('HOUNSOU')).status::text, 'PAID', 'la facture reste payée');
select lives_ok($$select public.order_refund((pg_temp.inv('HOUNSOU')).id, 'Finalement si')$$, 'et l''ordre peut être redonné');

-- Tableaux de bord : encaissé net du remboursement (5 000 + 5 000 + 5 000 - 5 000)
select is((select f ->> 'value' from jsonb_array_elements(public.dashboard(pg_temp.fac(), 'DIRECTEUR_FINANCIER') -> 'figures') f where f ->> 'key' = 'collected_month'), '6200', 'encaissé du mois, remboursement déduit (HOUNSOU, assurée, paie 1 200)');

-- Comptabilité
select public.validate_cash_session(s.id, 'Vu') from public.cash_sessions s where s.status = 'CLOSED';
select pg_temp.login(11);
select public.post_pending_entries(pg_temp.fac());
select matches(pg_temp.entry('REFUND', (pg_temp.ref('AGOSSOU')).id), '^41 D 5000, 57 C 5000$', 'patients au débit, caisse au crédit');
select is(pg_temp.entry('INVOICE', (pg_temp.inv('AGOSSOU')).id), null, 'une facture annulée avant son passage ne se comptabilise pas');
select is((select sum(l.debit - l.credit)::int from public.accounting_entry_lines l where l.auxiliary_id = pg_temp.pid('AGOSSOU')), 0, 'le compte de la patiente est soldé');

select * from finish();
rollback;
