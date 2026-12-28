-- Trésorerie : paiement des fournisseurs (espèces, chèque, virement), signatures, caisse, règlements des assureurs,
-- mouvements de fonds, passage en comptabilité, annulations, lecture, verrous.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil · 4 caisse · 9 DF · 11 comptable · 12 directeur
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p_name $$;
create function pg_temp.sup(p_like text default 'Papeterie') returns uuid language sql security definer as $$ select id from public.pharmacy_suppliers where name like p_like || '%' $$;
create function pg_temp.insurer(p_code text) returns uuid language sql security definer as $$ select id from public.insurers where code = p_code $$;
create function pg_temp.acc(p_number text) returns uuid language sql security definer as $$ select id from public.accounting_accounts where account_number = p_number $$;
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
create function pg_temp.ff(p_ref text) returns public.supplier_invoices language sql security definer as $$
  select i.* from public.supplier_invoices i where i.supplier_reference = p_ref order by i.recorded_at desc limit 1
$$;
-- Dernier paiement qui porte cette remarque.
create function pg_temp.pf(p_notes text) returns public.supplier_payments language sql security definer as $$
  select p.* from public.supplier_payments p where p.notes = p_notes order by p.payment_number desc limit 1
$$;
create function pg_temp.ra(p_ref text) returns public.insurer_settlements language sql security definer as $$ select r.* from public.insurer_settlements r where r.reference = p_ref $$;
create function pg_temp.vf(p_ref text) returns public.funds_transfers language sql security definer as $$ select t.* from public.funds_transfers t where t.reference = p_ref $$;
create function pg_temp.entry(p_type text, p_id uuid, p_event text default 'POST') returns text language sql security definer as $$
  select left(e.entry_number, 2) || ' : ' || string_agg(a.account_number || case when l.debit <> 0 then ' D ' || l.debit else ' C ' || l.credit end, ', ' order by l.line_number)
  from public.accounting_entries e join public.accounting_entry_lines l on l.accounting_entry_id = e.id join public.accounting_accounts a on a.id = l.account_id
  where e.source_type = p_type and e.source_id = p_id and e.source_event = p_event group by e.entry_number
$$;
create function pg_temp.free(p_ref text, p_amount bigint, p_approved boolean default true, p_supplier text default 'Papeterie') returns void language plpgsql as $$
begin
  perform pg_temp.login(11);
  perform public.record_supplier_invoice(pg_temp.fac(), pg_temp.sup(p_supplier), p_ref, current_date,
    jsonb_build_array(jsonb_build_object('description', 'Consommation', 'quantity', 1, 'unit_price', p_amount)), p_amount, null, current_date + 10, 0, 0, 'Électricité');
  if p_approved then
    perform pg_temp.login(9);
    perform public.decide_supplier_invoice((pg_temp.ff(p_ref)).id, 'APPROVED', 'Vu', (pg_temp.ff(p_ref)).updated_at, (select issues from public.supplier_invoice_follow_up(array[(pg_temp.ff(p_ref)).id])));
    if (pg_temp.ff(p_ref)).status = 'TO_APPROVE' then
      perform pg_temp.login(12);
      perform public.decide_supplier_invoice((pg_temp.ff(p_ref)).id, 'APPROVED', 'Vu', (pg_temp.ff(p_ref)).updated_at, (select issues from public.supplier_invoice_follow_up(array[(pg_temp.ff(p_ref)).id])));
    end if;
  end if;
  perform pg_temp.login(11);
end;
$$;
-- Paiement d'une facture ; p_note le retrouve ensuite.
create function pg_temp.pay(p_note text, p_ref text, p_amount bigint, p_method text default 'TRANSFER', p_key uuid default null, p_account text default null, p_supplier text default 'Papeterie')
returns public.supplier_payments language sql as $$
  select public.record_supplier_payment(pg_temp.fac(), pg_temp.sup(p_supplier), p_method,
    case when p_method <> 'CASH' or p_account is not null then pg_temp.acc(coalesce(p_account, case p_method when 'MOBILE_MONEY' then '552' else '5211' end)) end,
    case when p_method = 'CHEQUE' then 'CHQ-' || p_note end, case when p_method = 'CASH' then 'M. Koffi' end,
    jsonb_build_array(jsonb_build_object('invoice_id', (pg_temp.ff(p_ref)).id, 'amount', p_amount)), p_note, p_key)
$$;
create function pg_temp.line(p_name text, p_amount bigint, p_loss bigint default 0, p_reason text default null) returns jsonb language sql as $$
  select jsonb_build_object('invoice_id', (pg_temp.inv(p_name)).id, 'amount', p_amount, 'loss_amount', p_loss, 'loss_reason', p_reason)
$$;
create function pg_temp.settle(p_ref text, p_amount bigint, p_lines jsonb, p_other bigint default 0, p_other_note text default null, p_insurer text default 'ASD', p_date date default current_date)
returns public.insurer_settlements language sql as $$
  select public.record_insurer_settlement(pg_temp.fac(), pg_temp.insurer(p_insurer), pg_temp.acc('5211'), p_date, p_ref, p_amount, p_lines, p_other, p_other_note)
$$;
create function pg_temp.move(p_ref text, p_from text, p_to text, p_amount bigint, p_fees bigint default 0, p_date date default current_date) returns public.funds_transfers language sql as $$
  select public.record_funds_transfer(pg_temp.fac(), pg_temp.acc(p_from), pg_temp.acc(p_to), p_date, p_amount, p_fees, p_ref)
$$;
create function pg_temp.chk(p_code text) returns text language sql as $$
  select c.items || case when c.is_blocking then ' bloque' else ' avertit' end
  from public.accounting_period_checks((select id from public.accounting_periods where current_date between start_date and end_date)) c where c.code = p_code
$$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

-- ------------------------------------------------------------------ préparer un paiement
select pg_temp.free('ELEC', 60000);
select pg_temp.free('GROS', 600000);
select pg_temp.free('ATTEND', 1000, false);
select pg_temp.free('AUTRE', 70000, true, 'Équipement');
select pg_temp.login(4);
select throws_ok($$select pg_temp.pay('x', 'ELEC', 1000)$$, '42501', null, 'le caissier ne prépare pas de paiement');
select throws_ok($$select public.supplier_invoices_to_pay(pg_temp.fac())$$, '42501', null, 'ni ne lit les factures à payer');
select is_empty($$select 1 from public.supplier_payments$$, 'ni la trésorerie');
select pg_temp.login(9);
select throws_ok($$select pg_temp.pay('x', 'ELEC', 1000)$$, '42501', null, 'le directeur financier signe, il ne prépare pas');
select pg_temp.login(11);
select results_eq($$select supplier_reference, remaining_amount from public.supplier_invoices_to_pay(pg_temp.fac()) order by 1$$,
  $$values ('AUTRE'::text, 70000::bigint), ('ELEC', 60000), ('GROS', 600000)$$, 'seules les factures avec bon à payer se paient');
select throws_ok($$select pg_temp.pay('x', 'ATTEND', 1000)$$, '22023', null, 'pas sans bon à payer');
select throws_ok($$select pg_temp.pay('x', 'AUTRE', 1000)$$, 'P0002', null, 'pas la facture d''un autre fournisseur');
select throws_ok($$select pg_temp.pay('x', 'ELEC', 60001)$$, '22023', null, 'pas plus que la facture');
select throws_ok($$select pg_temp.pay('x', 'ELEC', 0)$$, '22023', null, 'pas zéro');
select throws_ok($$select pg_temp.pay('x', 'ELEC', 1000, 'TROC')$$, '22023', null, 'moyen inconnu');
select throws_ok($$select pg_temp.pay('x', 'ELEC', 1000, 'TRANSFER', null, '5711')$$, '22023', null, 'un virement ne part pas de la caisse');
select throws_ok($$select pg_temp.pay('x', 'ELEC', 1000, 'MOBILE_MONEY', null, '5211')$$, '22023', null, 'ni le mobile money de la banque');
select throws_ok($$select pg_temp.pay('x', 'ELEC', 1000, 'CASH', null, '5711')$$, '22023', null, 'les espèces n''ont pas de compte à choisir');
select throws_ok($$select public.record_supplier_payment(pg_temp.fac(), pg_temp.sup(), 'CHEQUE', pg_temp.acc('5211'), ' ', null, jsonb_build_array(jsonb_build_object('invoice_id', (pg_temp.ff('ELEC')).id, 'amount', 1000)))$$,
  '22023', 'Indiquez le numéro du chèque.', 'un chèque a un numéro');
select throws_ok($$select public.record_supplier_payment(pg_temp.fac(), pg_temp.sup(), 'CASH', null, null, null, jsonb_build_array(jsonb_build_object('invoice_id', (pg_temp.ff('ELEC')).id, 'amount', 1000)))$$,
  '22023', null, 'un bon de caisse nomme celui qui vient');
select throws_ok($$select public.record_supplier_payment(pg_temp.fac(), pg_temp.sup(), 'TRANSFER', pg_temp.acc('5211'), null, null, '[]')$$, '22023', null, 'au moins une facture');
select throws_ok($$select public.record_supplier_payment(pg_temp.fac(), pg_temp.sup(), 'TRANSFER', pg_temp.acc('5211'), null, null, jsonb_build_array(
  jsonb_build_object('invoice_id', (pg_temp.ff('ELEC')).id, 'amount', 1), jsonb_build_object('invoice_id', (pg_temp.ff('ELEC')).id, 'amount', 1)))$$, '22023', null, 'la même facture une seule fois');

-- ------------------------------------------------------------------ banque : signatures
select is((pg_temp.pay('V1', 'ELEC', 20000, 'TRANSFER', '00000000-0000-4000-8000-00000000aaaa')).status, 'TO_SIGN', 'un virement attend sa signature');
select is((pg_temp.pay('V1', 'ELEC', 20000, 'TRANSFER', '00000000-0000-4000-8000-00000000aaaa')).id, (pg_temp.pf('V1')).id, 'un double clic rend le même paiement');
select throws_ok($$select pg_temp.pay('V1', 'ELEC', 21000, 'TRANSFER', '00000000-0000-4000-8000-00000000aaaa')$$, '22023', null, 'mais pas avec un autre contenu');
select ok((pg_temp.pf('V1')).payment_number like 'PF-%', 'il a son numéro');
select throws_ok($$select pg_temp.pay('x', 'ELEC', 40001)$$, '22023', null, 'un paiement en cours réserve son montant');
select throws_ok($$select public.sign_supplier_payment((pg_temp.pf('V1')).id, 'SIGNED')$$, '42501', null, 'le comptable ne signe pas');
select throws_ok($$select public.complete_supplier_payment((pg_temp.pf('V1')).id, current_date, 'VIR-1')$$, '22023', null, 'rien ne part sans signature');
select pg_temp.login(4);
select throws_ok($$select public.sign_supplier_payment((pg_temp.pf('V1')).id, 'SIGNED')$$, 'P0002', null, 'invisible pour le caissier');
select pg_temp.login(9);
select throws_ok($$select public.sign_supplier_payment((pg_temp.pf('V1')).id, 'REFUSED')$$, '22023', null, 'un refus s''explique');
select throws_ok($$select public.sign_supplier_payment((pg_temp.pf('V1')).id, null)$$, '22023', null, 'décision vide');
select throws_ok($$select public.cancel_supplier_invoice((pg_temp.ff('ELEC')).id, 'Essai')$$, '22023', null, 'une facture en cours de paiement ne s''annule pas');
select is((select can_sign from public.list_supplier_payments(pg_temp.fac(), 'TO_SIGN')), true, 'sa signature est attendue');
select is((public.sign_supplier_payment((pg_temp.pf('V1')).id, 'SIGNED')).status, 'TO_PAY', 'sous le seuil, une signature suffit');
select throws_ok($$select public.sign_supplier_payment((pg_temp.pf('V1')).id, 'SIGNED')$$, '22023', null, 'on ne signe pas deux fois');
select throws_ok($$select public.complete_supplier_payment((pg_temp.pf('V1')).id, current_date, 'VIR-1')$$, '42501', null, 'le comptable note le départ, pas le signataire');
select pg_temp.login(11);
select is(pg_temp.chk('PAYMENTS_TO_COMPLETE'), '1 avertit', 'la clôture du mois le rappelle');
select throws_ok($$select public.complete_supplier_payment((pg_temp.pf('V1')).id, current_date + 1, 'VIR-1')$$, '22023', null, 'pas de date future');
select throws_ok($$select public.complete_supplier_payment((pg_temp.pf('V1')).id, (select start_date - 1 from public.accounting_settings), 'VIR-1')$$, '22023', null, 'ni d''avant le départ');
select throws_ok($$select public.complete_supplier_payment((pg_temp.pf('V1')).id, current_date, ' ')$$, '22023', null, 'il faut le numéro');
select throws_like($$select public.complete_supplier_payment((pg_temp.pf('V1')).id, current_date - 1, 'VIR-1')$$, '%il ne peut pas être parti avant%', 'ni d''avant sa signature');
select throws_ok($$select public.complete_supplier_payment((pg_temp.pf('V1')).id, current_date, 'VIR-1', -1)$$, '22023', null, 'ni des frais négatifs');
select is((public.complete_supplier_payment((pg_temp.pf('V1')).id, current_date, 'VIR-1', 200)).status, 'PAID', 'le virement est parti, avec ses frais');
select throws_ok($$select public.cancel_supplier_payment((pg_temp.pf('V1')).id, 'Essai')$$, '42501', null, 'parti, le comptable ne l''annule plus');

-- Une seule signature, celle du directeur, suffit aussi.
select pg_temp.pay('C1', 'ELEC', 10000, 'CHEQUE');
select throws_like($$select public.record_supplier_payment(pg_temp.fac(), pg_temp.sup(), 'CHEQUE', pg_temp.acc('5211'), 'chq - c1', null,
  jsonb_build_array(jsonb_build_object('invoice_id', (pg_temp.ff('ELEC')).id, 'amount', 1000)))$$, '%sert déjà au paiement%', 'un chèque ne sert qu''une fois');
select pg_temp.login(12);
select is((public.sign_supplier_payment((pg_temp.pf('C1')).id, 'SIGNED')).status, 'TO_PAY', 'le directeur peut signer seul');
select is((pg_temp.pf('C1')).finance_by, null, 'sans le directeur financier');
select pg_temp.login(11);
select throws_like($$select public.complete_supplier_payment((pg_temp.pf('C1')).id, current_date, 'CHQ-99')$$, '%Le chèque signé porte le numéro CHQ-C1%', 'c''est le chèque signé qui part');

-- À partir du seuil, les deux ; une grosse facture découpée aussi.
select pg_temp.login(11);
select is((pg_temp.pay('G1', 'GROS', 200000)).direction_required, true, 'une grosse facture payée en partie garde ses deux signatures');
select pg_temp.login(9);
select is((public.sign_supplier_payment((pg_temp.pf('G1')).id, 'SIGNED')).status, 'TO_SIGN', 'une première signature');
select throws_ok($$select public.sign_supplier_payment((pg_temp.pf('G1')).id, 'SIGNED')$$, '42501', null, 'pas les deux par la même personne');
select pg_temp.login(12);
select is((public.sign_supplier_payment((pg_temp.pf('G1')).id, 'SIGNED')).status, 'TO_PAY', 'la seconde le libère');
select pg_temp.login(11);
select is((public.cancel_supplier_payment((pg_temp.pf('G1')).id, 'Autre banque')).status, 'CANCELLED', 'pas encore parti, le comptable l''annule');
select throws_ok($$select public.complete_supplier_payment((pg_temp.pf('G1')).id, current_date, 'X')$$, '22023', null, 'annulé, il ne part plus');
select throws_ok($$select public.cancel_supplier_payment((pg_temp.pf('G1')).id, 'x')$$, '22023', null, 'ni ne s''annule deux fois');
select pg_temp.pay('G2', 'GROS', 600000);
select pg_temp.login(12);
select is((public.sign_supplier_payment((pg_temp.pf('G2')).id, 'REFUSED', 'Trop tôt')).status, 'REFUSED', 'un signataire peut refuser');
select pg_temp.login(11);
select is((select remaining_amount from public.supplier_invoices_to_pay(pg_temp.fac()) where supplier_reference = 'GROS'), 600000::bigint, 'le montant redevient à payer');

-- ------------------------------------------------------------------ espèces
select pg_temp.free('PETIT', 70000);
select throws_like($$select pg_temp.pay('x', 'GROS', 1000, 'CASH')$$, '%même en partie%', 'une facture de 100 000 ou plus ne se paie jamais en espèces, même un peu');
select is((pg_temp.pay('E1', 'ELEC', 30000, 'CASH')).status, 'TO_PAY', 'un bon de caisse va droit au caissier');
select throws_ok($$select pg_temp.pay('x', 'PETIT', 70000, 'CASH')$$, '22023', null, 'ni 100 000 en plusieurs bons le même jour');
select lives_ok($$select pg_temp.pay('E2', 'PETIT', 69999, 'CASH')$$, 'juste en dessous, oui');
select public.cancel_supplier_payment((pg_temp.pf('E2')).id, 'Essai');
select throws_ok($$select public.complete_supplier_payment((pg_temp.pf('E1')).id, current_date, 'X')$$, '22023', null, 'le comptable ne remet pas les espèces');
select throws_ok($$select public.pay_out_cash((pg_temp.pf('E1')).id, 'M. Koffi')$$, '42501', null, 'même en appelant la caisse');
select throws_ok($$select public.cash_payments_to_make(pg_temp.fac())$$, '42501', null, 'la liste est celle du caissier');
select pg_temp.login(4);
select results_eq($$select supplier_name like 'Papeterie%', beneficiary, amount, invoices from public.cash_payments_to_make(pg_temp.fac())$$, $$values (true, 'M. Koffi'::text, 30000::bigint, 'ELEC'::text)$$, 'le caissier voit le bon');
select throws_ok($$select public.pay_out_cash((pg_temp.pf('E1')).id, 'M. Koffi')$$, '22023', null, 'pas sans session ouverte');
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000);
select throws_ok($$select public.pay_out_cash((pg_temp.pf('E1')).id, 'M. Koffi')$$, '22023', null, 'pas plus que le tiroir');
select public.create_invoice_and_pay(pg_temp.pid('AGOSSOU'), pg_temp.fac(), pg_temp.items('CO-GEN,IN-INJ'), pg_temp.mode('CASH'), null, 6000);
select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), pg_temp.fac(), pg_temp.items('CO-GEN,IN-INJ'), pg_temp.mode('MTN'), null, null, 'MTN-1');
select throws_ok($$select public.cancel_supplier_payment((pg_temp.pf('E1')).id, 'x')$$, '42501', null, 'le caissier n''annule pas');
select pg_temp.login(11);
select public.cancel_supplier_payment((pg_temp.pf('E1')).id, 'Tiroir vide');
select pg_temp.pay('E3', 'ELEC', 5000, 'CASH');
select pg_temp.login(4);
select throws_ok($$select public.pay_out_cash((pg_temp.pf('E3')).id, ' ')$$, '22023', null, 'il faut dire qui a reçu');
select throws_ok($$select public.pay_out_cash((pg_temp.pf('V1')).id, 'x')$$, 'P0002', null, 'un virement ne le regarde pas');
select is((public.pay_out_cash((pg_temp.pf('E3')).id, 'Mme Koffi')).status, 'PAID', 'le caissier remet les espèces');
select is((pg_temp.pf('E3')).beneficiary::text, 'Mme Koffi', 'on garde le nom de celle qui a reçu');
select is((public.pay_out_cash((pg_temp.pf('E3')).id, 'x')).beneficiary::text, 'Mme Koffi', 'renvoyé, le bon déjà payé revient tel quel, sans seconde sortie');
select is((select count(*)::int from public.cash_session_payouts((pg_temp.session()).id)), 1, 'la sortie est dans sa session');
select pg_temp.login(2);
select throws_ok($$select public.cash_session_payouts((pg_temp.session()).id)$$, 'P0002', null, 'pas pour l''accueil');
-- Annulé caisse ouverte : l'argent revient ; caisse clôturée : trop tard.
select pg_temp.login(9);
select is((public.cancel_supplier_payment((pg_temp.pf('E3')).id, 'Rendu')).status, 'CANCELLED', 'le directeur financier annule tant que la caisse est ouverte');
select pg_temp.login(11);
select pg_temp.pay('E4', 'ELEC', 5000, 'CASH');
select pg_temp.login(4);
select public.pay_out_cash((pg_temp.pf('E4')).id, 'Mme Koffi');
select is((public.close_cash_session((pg_temp.session()).id, 11000, null)).expected_cash, 11000, 'les espèces attendues baissent de la sortie, pas de celle annulée');
select is((pg_temp.session()).cash_difference, 0, 'aucun écart');
select pg_temp.login(9);
select throws_ok($$select public.cancel_supplier_payment((pg_temp.pf('E4')).id, 'x')$$, '22023', null, 'caisse clôturée : elle ne revient plus');

-- ------------------------------------------------------------------ règlements des assureurs
select pg_temp.login(4);
select throws_ok($$select pg_temp.settle('R0', 1000, jsonb_build_array(pg_temp.line('HOUNSOU', 1000)))$$, '42501', null, 'pas le caissier');
select pg_temp.login(11);
select results_eq($$select insurer_amount, remaining_amount from public.insurer_open_invoices(pg_temp.fac(), pg_temp.insurer('ASD'))$$, $$values (6000::bigint, 6000::bigint)$$, 'l''assureur doit sa part');
select throws_ok($$select pg_temp.settle('R0', 6001, jsonb_build_array(pg_temp.line('HOUNSOU', 6001)))$$, '22023', null, 'pas plus que sa part');
select throws_ok($$select pg_temp.settle('R0', 5000, jsonb_build_array(pg_temp.line('HOUNSOU', 4000)))$$, '22023', null, 'tout ce qui est reçu se répartit');
select throws_ok($$select pg_temp.settle('R0', 4000, jsonb_build_array(pg_temp.line('HOUNSOU', 4000, 1000)))$$, '22023', null, 'un abandon s''explique');
select throws_ok($$select pg_temp.settle('R0', 4000, jsonb_build_array(pg_temp.line('HOUNSOU', 4000)), 0, null, 'GPS')$$, 'P0002', null, 'pas la facture d''un autre assureur');
select throws_ok($$select pg_temp.settle('R0', 500, '[]', 500)$$, '22023', null, 'une somme sans facture s''explique');
select throws_ok($$select pg_temp.settle('R0', 0, '[]')$$, '22023', null, 'un règlement vide');
select throws_ok($$select pg_temp.settle(' ', 1000, jsonb_build_array(pg_temp.line('HOUNSOU', 1000)))$$, '22023', null, 'sans numéro');
select throws_ok($$select pg_temp.settle('R0', 1000, jsonb_build_array(pg_temp.line('HOUNSOU', 1000)), 0, null, 'ASD', current_date + 1)$$, '22023', null, 'dans le futur');
select is((pg_temp.settle('R1', 4500, jsonb_build_array(pg_temp.line('HOUNSOU', 4000, 1000, 'Acte non couvert')), 500, 'Reste de 2025')).status, 'TO_CONFIRM', 'règlement partiel, avec un abandon et une vieille dette');
select throws_like($$select pg_temp.settle(' r1', 1000, jsonb_build_array(pg_temp.line('HOUNSOU', 1000)))$$, '%porte déjà le numéro%', 'le même virement ne se saisit pas deux fois');
select throws_ok($$select pg_temp.settle('R2', 1001, jsonb_build_array(pg_temp.line('HOUNSOU', 1001)))$$, '22023', null, 'ce qui attend est déjà compté');
select is(pg_temp.chk('TREASURY_TO_CONFIRM'), '1 avertit', 'la clôture du mois le rappelle');
select throws_ok($$select public.decide_insurer_settlement((pg_temp.ra('R1')).id, 'CONFIRMED')$$, '42501', null, 'le comptable ne confirme pas');
select pg_temp.login(9);
select throws_ok($$select public.decide_insurer_settlement((pg_temp.ra('R1')).id, 'CANCELLED', 'x')$$, '42501', null, 'le directeur financier refuse, il ne retire pas');
select is((public.decide_insurer_settlement((pg_temp.ra('R1')).id, 'CONFIRMED')).status, 'CONFIRMED', 'le directeur financier confirme');
select throws_ok($$select public.decide_insurer_settlement((pg_temp.ra('R1')).id, 'REFUSED', 'x')$$, '22023', null, 'confirmé, il ne se refuse plus');
select results_eq($$select settled_amount, remaining_amount from public.insurer_receivables() where insurer_code = 'ASD'$$, $$values (5000::bigint, 1000::bigint)$$, 'il reste 1 000 à réclamer');
reset role;
select throws_ok($$update public.invoices set status = 'CANCELLED', cancelled_at = now(), cancelled_by = issued_by, cancel_reason = 'x' where id = (pg_temp.inv('HOUNSOU')).id$$, '22023', null, 'une facture réglée par l''assureur ne s''annule pas');
set local role authenticated;

-- ------------------------------------------------------------------ mouvements de fonds
select throws_ok($$select pg_temp.move('B0', '5711', '5211', 1000)$$, '42501', null, 'le directeur financier ne saisit pas');
select pg_temp.login(11);
select throws_ok($$select pg_temp.move('B0', '5711', '5711', 1000)$$, '22023', null, 'deux comptes différents');
select throws_ok($$select pg_temp.move('B0', '5711', '6051', 1000)$$, '22023', null, 'de trésorerie');
select throws_ok($$select pg_temp.move('B0', '5711', '5211', 1000, 1000)$$, '22023', null, 'frais plus petits que le montant');
select throws_ok($$select pg_temp.move(' ', '5711', '5211', 1000)$$, '22023', null, 'avec un bordereau');
select pg_temp.move('B1', '5711', '5211', 5000);
select throws_like($$select pg_temp.move('b 1', '5711', '5211', 5000)$$, '%porte déjà le numéro%', 'ni le même bordereau');
select pg_temp.move('B2', '552', '5211', 1000, 50);
select pg_temp.move('B3', '5711', '5211', 10);
select is((public.decide_funds_transfer((pg_temp.vf('B3')).id, 'CANCELLED', 'Doublon')).status, 'CANCELLED', 'le comptable retire sa saisie en attente');
select pg_temp.login(9);
select public.decide_funds_transfer((pg_temp.vf('B1')).id, 'CONFIRMED');
select public.decide_funds_transfer((pg_temp.vf('B2')).id, 'CONFIRMED');
select pg_temp.login(11);
select throws_ok($$select public.decide_funds_transfer((pg_temp.vf('B1')).id, 'CANCELLED', 'x')$$, '42501', null, 'confirmé, il faut le directeur financier');

-- ------------------------------------------------------------------ comptabilité
select is_empty($$select 1 from public.accounting_to_post(pg_temp.fac()) where source_id = (pg_temp.pf('E4')).id$$, 'les espèces attendent la validation de la caisse');
select pg_temp.login(9);
select public.validate_cash_session((pg_temp.session()).id, null);
select pg_temp.login(11);
select results_eq($$select source_type, party like 'Papeterie%', reason from public.accounting_to_post(pg_temp.fac()) where source_type = 'SUPPLIER_PAYMENT' order by amount$$,
  $$values ('SUPPLIER_PAYMENT'::text, true, 'READY'::text), ('SUPPLIER_PAYMENT', true, 'READY')$$, 'les deux paiements partis sont prêts');
select is((public.post_pending_entries(pg_temp.fac()) ->> 'errors')::int, 0, 'tout passe');
set constraints all immediate;
set constraints all deferred;
select is(pg_temp.entry('SUPPLIER_PAYMENT', (pg_temp.pf('V1')).id), 'BQ : 4011 D 20000, 631 D 200, 5211 C 20200', 'virement, ses frais en plus');
select is(pg_temp.entry('SUPPLIER_PAYMENT', (pg_temp.pf('E4')).id), 'CA : 4011 D 5000, 5711 C 5000', 'espèces');
select is(pg_temp.entry('SUPPLIER_PAYMENT', (pg_temp.pf('E3')).id), null, 'sortie annulée caisse ouverte : aucune écriture');
select is(pg_temp.entry('INSURER_SETTLEMENT', (pg_temp.ra('R1')).id), 'BQ : 5211 D 4500, 65111 D 1000, 41112 C 5500', 'règlement d''assureur, avec la perte');
select is(pg_temp.entry('FUNDS_TRANSFER', (pg_temp.vf('B1')).id), 'BQ : 5211 D 5000, 5711 C 5000', 'versement à la banque');
select is(pg_temp.entry('FUNDS_TRANSFER', (pg_temp.vf('B2')).id), 'BQ : 5211 D 950, 631 D 50, 552 C 1000', 'mobile money vers la banque, avec ses frais');
select is((public.post_pending_entries(pg_temp.fac()) ->> 'posted')::int, 0, 'une seule fois');
select is((select balance from public.treasury_accounts(pg_temp.fac()) where account_number = '5211'), (-20200 + 4500 + 5000 + 950)::bigint, 'solde de la banque');
select results_eq($$select paid_amount, in_progress_amount from public.supplier_invoice_payments(array[(pg_temp.ff('ELEC')).id])$$, $$values (25000::bigint, 10000::bigint)$$, 'facture payée en partie');
select is((select approved_amount from public.supplier_balances(pg_temp.fac()) where supplier_name like 'Papeterie%'), 705000::numeric, 'reste dû au fournisseur, payé déduit');

select results_eq($$select supplier_reference::text from public.unpaid_supplier_invoices(pg_temp.fac()) order by 1$$, $$values ('AUTRE'::text), ('ELEC'), ('GROS'), ('PETIT')$$, 'les achats listent ce qui reste à payer');
select throws_ok($$select public.unpaid_supplier_invoices(null)$$, '42501', null, 'pour un établissement');

-- Annulations après passage.
select pg_temp.login(9);
select public.cancel_supplier_payment((pg_temp.pf('V1')).id, 'Virement revenu');
select public.decide_insurer_settlement((pg_temp.ra('R1')).id, 'CANCELLED', 'Chèque rejeté');
select public.decide_funds_transfer((pg_temp.vf('B1')).id, 'CANCELLED', 'Erreur');
select pg_temp.login(11);
select is(public.post_pending_entries(pg_temp.fac()), '{"posted": 3, "errors": 0}'::jsonb, 'les annulations passent');
select is(pg_temp.entry('SUPPLIER_PAYMENT', (pg_temp.pf('V1')).id, 'CANCEL'), 'BQ : 4011 D -20000, 631 D -200, 5211 C -20200', 'en négatif');
select is((public.post_pending_entries(pg_temp.fac()) ->> 'posted')::int, 0, 'une seule fois aussi');
select is((select remaining_amount from public.insurer_open_invoices(pg_temp.fac(), pg_temp.insurer('ASD'))), 6000::bigint, 'l''assureur redoit tout');
select is((select remaining_amount from public.supplier_invoices_to_pay(pg_temp.fac()) where supplier_reference = 'ELEC'), 45000::bigint, 'la facture redevient à payer');

-- Frais retenus en route : l'assureur a tout payé, la banque a reçu un peu moins.
select throws_ok($$select public.record_insurer_settlement(pg_temp.fac(), pg_temp.insurer('ASD'), pg_temp.acc('513'), current_date, 'R3', 5900, jsonb_build_array(pg_temp.line('HOUNSOU', 5900)), p_fees => 100)$$,
  '22023', null, 'les frais se répartissent aussi');
select public.record_insurer_settlement(pg_temp.fac(), pg_temp.insurer('ASD'), pg_temp.acc('513'), current_date, 'R3', 5900, jsonb_build_array(pg_temp.line('HOUNSOU', 6000)), p_fees => 100);
select pg_temp.move('REM', '513', '5211', 5900);
select pg_temp.login(9);
select public.decide_insurer_settlement((pg_temp.ra('R3')).id, 'CONFIRMED');
select public.decide_funds_transfer((pg_temp.vf('REM')).id, 'CONFIRMED');
select pg_temp.login(11);
select public.post_pending_entries(pg_temp.fac());
select is(pg_temp.entry('INSURER_SETTLEMENT', (pg_temp.ra('R3')).id), 'BQ : 513 D 5900, 631 D 100, 41112 C 6000', 'ses frais vont en charges, sa dette est soldée');
select is(pg_temp.chk('NEGATIVE_CHEQUES'), null, 'chèques à encaisser : rien d''anormal');
-- Chèque rejeté, sans annuler sa remise en banque : la clôture le voit.
select pg_temp.login(9);
select public.decide_insurer_settlement((pg_temp.ra('R3')).id, 'CANCELLED', 'Chèque rejeté');
select pg_temp.login(11);
select public.post_pending_entries(pg_temp.fac());
select is(pg_temp.chk('NEGATIVE_CHEQUES'), '1 avertit', 'un chèque rejeté dont la remise reste est signalé');

-- Tiroir vidé par un fournisseur : on ne rembourse pas un patient avec de l'argent absent.
select pg_temp.pay('E5', 'PETIT', 6000, 'CASH');
select pg_temp.login(4);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 0);
select public.create_invoice_and_pay(pg_temp.pid('AGOSSOU'), pg_temp.fac(), pg_temp.items('CO-GEN,IN-INJ'), pg_temp.mode('CASH'), null, 6000);
select public.pay_out_cash((pg_temp.pf('E5')).id, 'Mme Koffi');
select pg_temp.login(9);
select throws_like($$select public.cancel_invoice((pg_temp.inv('AGOSSOU')).id, 'Erreur')$$, '%Le tiroir n''a plus assez%', 'pas de remboursement avec un tiroir vide');
select public.cancel_supplier_payment((pg_temp.pf('E5')).id, 'Rendu');
select lives_ok($$select public.cancel_invoice((pg_temp.inv('AGOSSOU')).id, 'Erreur')$$, 'l''argent revenu, le remboursement passe');

-- Compte fermé entre-temps ; une personne qui cumule les rôles.
select pg_temp.login(11);
select pg_temp.move('B9', '552', '5211', 100);
reset role;
update public.accounting_accounts set is_active = false where account_number in ('552', '631');
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001011', r.id, u.facility_id
from public.roles r join public.user_roles u on u.role_id = r.id and u.user_id = '00000000-0000-4000-8000-000000001009' where r.code = 'DIRECTEUR_FINANCIER' limit 1;
set local role authenticated;
select pg_temp.login(9);
select throws_like($$select public.decide_funds_transfer((pg_temp.vf('B9')).id, 'CONFIRMED')$$, '%est désactivé%', 'un compte fermé entre-temps ne passe pas');
select pg_temp.login(11);
select throws_like($$select public.complete_supplier_payment((pg_temp.pf('C1')).id, current_date, 'chq-c1', 10)$$, '%frais bancaires est désactivé%', 'des frais demandent leur compte');
select public.complete_supplier_payment((pg_temp.pf('C1')).id, current_date, 'chq-c1');
select throws_ok($$select public.cancel_supplier_payment((pg_temp.pf('C1')).id, 'x')$$, '42501', 'Celui qui a préparé le paiement ne l''annule pas une fois parti.', 'même avec les deux rôles');
select is((select count(*)::int from public.accounting_entry_templates where name like 'Versement de la caisse%' and is_active), 0, 'les modèles de versement ne font plus double emploi');

-- ------------------------------------------------------------------ lecture et verrous
select pg_temp.login(12);
select is((select count(*)::int from public.list_insurer_settlements(pg_temp.fac())), 2, 'le directeur lit les règlements');
select is((select count(*)::int from public.list_funds_transfers(pg_temp.fac())), 5, 'et les mouvements');
select is((select jsonb_array_length(lines) from public.list_supplier_payments(pg_temp.fac(), null, (pg_temp.pf('V1')).id)), 1, 'un paiement et ses factures');
select pg_temp.login(2);
select is_empty($$select 1 from public.insurer_settlements$$, 'l''accueil ne lit rien');
select throws_ok($$select public.list_supplier_payments(pg_temp.fac())$$, '42501', null, 'ni par les listes');
select throws_ok($$select public.treasury_accounts(pg_temp.fac())$$, '42501', null, 'ni les soldes');
select throws_ok($$update public.supplier_payments set amount = 1$$, '42501', null, 'aucune modification directe');
reset role;
select throws_ok($$update public.supplier_payments set amount = 1 where id = (select id from public.supplier_payments where status = 'PAID' limit 1)$$, '22023', null, 'même en base, le montant ne change pas');
select throws_ok($$delete from public.funds_transfers$$, '22023', null, 'rien ne s''efface');
select throws_ok($$update public.insurer_settlement_lines set amount = 1$$, '22023', null, 'ni ne change une ligne');
select ok(not has_function_privilege('authenticated', 'app.accounting_document_checks(uuid)', 'execute'), 'l''ancien contrôle n''est plus ouvert');

select * from finish();
rollback;
