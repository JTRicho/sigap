-- Facture normalisée e-MECeF (n°4) : réglages, contenu envoyé, réponse, réponse perdue, avoir.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 4 caisse · 5 médecin · 9 DF · 12 directeur
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p_name and first_name not like 'Bébé%' $$;
create function pg_temp.items(p_code text, p_qty int default 1) returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('service_id', s.id, 'quantity', p_qty)) from public.service_catalog s where s.code = p_code
$$;
create function pg_temp.mode(p_code text) returns uuid language sql security definer as $$ select id from public.payment_methods where code = p_code $$;
create function pg_temp.inv(p_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.patient_id = pg_temp.pid(p_name) order by i.issued_at desc, i.invoice_number desc limit 1
$$;
create function pg_temp.nor(p_name text, p_kind text default 'FV') returns public.invoice_normalizations language sql security definer as $$
  select n.* from public.invoice_normalizations n where n.invoice_id = (pg_temp.inv(p_name)).id and n.kind = p_kind order by (n.status <> 'FAILED') desc limit 1
$$;
create function pg_temp.regime(p text) returns void language sql security definer as $$
  insert into public.accounting_settings (organization_id, start_date, tax_regime) values ('00000000-0000-4000-8000-000000000001', '2026-01-01', p)
  on conflict (organization_id) do update set tax_regime = p
$$;
create function pg_temp.age(p_name text) returns void language sql security definer as $$
  update public.invoice_normalizations set requested_at = now() - interval '4 minutes' where invoice_id = (pg_temp.inv(p_name)).id and status = 'PENDING'
$$;
-- Ce que fait la fonction, avec la clé secrète du projet.
create function pg_temp.answer(p_name text, p_status text, p_kind text default 'FV') returns void language sql security definer as $$
  select public.record_normalization_uid((pg_temp.nor(p_name, p_kind)).id, 'uid-1');
  select public.complete_invoice_normalization((pg_temp.nor(p_name, p_kind)).id, p_status, case when p_status = 'NORMALIZED' then
    '{"codeMECeFDGI":"TEST-ABCD-EFGH-IJKL-MNOP-QRST","nim":"XX01000001","counters":"1/1 FV","dateTime":"27/12/2026 10:00:00","qrCode":"F;X"}'::jsonb end, null)
$$;
grant execute on all functions in schema pg_temp to authenticated;
select pg_temp.regime(null);
set local role authenticated;

select pg_temp.login(4);
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000);
select public.create_invoice_and_pay(pg_temp.pid('AGOSSOU'), pg_temp.fac(), pg_temp.items('CONS-GEN', 2), pg_temp.mode('CASH'), null, 10000);
select throws_like($$select public.request_invoice_normalization((pg_temp.inv('AGOSSOU')).id)$$, '%pas encore activée%', 'sans accès : le bouton ne fait rien');
select is(public.invoice_normalization((pg_temp.inv('AGOSSOU')).id) ->> 'enabled', 'false', 'le reçu sait que ce n''est pas activé');
select is((select count(*)::int from public.normalizations_to_do(pg_temp.fac())), 0, 'rien à réclamer');
select throws_ok($$select public.set_fiscal_settings('3201234567890', 'TEST', true)$$, '42501', null, 'le caissier ne règle pas');

select pg_temp.login(9);
select throws_ok($$select public.set_fiscal_settings('123', 'TEST', true)$$, '22023', 'Le numéro IFU a 13 chiffres.', 'IFU contrôlé');
select throws_like($$select public.set_fiscal_settings('3201234567890', 'TEST', true)$$, '%régime fiscal%', 'régime fiscal d''abord');
reset role; select pg_temp.regime('REAL'); set local role authenticated;
select lives_ok($$select public.set_fiscal_settings('320 1234 567890', 'TEST', true)$$, 'le directeur financier active');

select pg_temp.login(4);
select is((select count(*)::int from public.normalizations_to_do(pg_temp.fac())), 1, 'la facture payée attend');
reset role;
savepoint depuis;
update public.invoices set issued_at = now() - interval '40 days' where id = (pg_temp.inv('AGOSSOU')).id;
update public.fiscal_settings set test_since = now() - interval '1 day';
set local role authenticated;
select is((select count(*)::int from public.normalizations_to_do(pg_temp.fac())), 1, 'établie avant l''activation mais réglée après : elle attend aussi');
reset role;
update public.fiscal_settings set test_since = now() + interval '1 day';
set local role authenticated;
select is((select count(*)::int from public.normalizations_to_do(pg_temp.fac())), 0, 'réglée avant l''activation : elle n''est pas réclamée');
reset role;
rollback to depuis;
set local role authenticated;

create temp table sent as select public.request_invoice_normalization((pg_temp.inv('AGOSSOU')).id) as j;
grant select on sent to authenticated;
select is((select j -> 'request' -> 'items' from sent), jsonb_build_array(jsonb_build_object('name', (select x.description from public.invoice_items x where x.invoice_id = (pg_temp.inv('AGOSSOU')).id),
  'price', 5000, 'quantity', 2, 'taxGroup', 'A')), 'prix à l''unité, groupe exonéré');
select is((select j -> 'request' -> 'payment' from sent), '[{"name":"ESPECES","amount":10000}]'::jsonb, 'payé en espèces');
select is((select j -> 'request' ->> 'ifu' from sent), '3201234567890', 'IFU de la clinique');
select ok((select j::text from sent) not ilike '%agossou%', 'le nom de la patiente ne part pas');
select throws_like($$select public.request_invoice_normalization((pg_temp.inv('AGOSSOU')).id)$$, '%en cours d''envoi%', 'pas de double envoi');
select throws_ok($$select public.complete_invoice_normalization((pg_temp.nor('AGOSSOU')).id, 'NORMALIZED', '{}')$$, '42501', null, 'l''écran ne peut pas inventer un code');
select throws_ok($$insert into public.invoice_normalizations (id) values (gen_random_uuid())$$, '42501', null, 'ni écrire dans la table');
reset role; select pg_temp.answer('AGOSSOU', 'NORMALIZED'); set local role authenticated;
select is(public.invoice_normalization((pg_temp.inv('AGOSSOU')).id) -> 'sale' ->> 'dgi_code', 'TEST-ABCD-EFGH-IJKL-MNOP-QRST', 'le code est sur le reçu');
select throws_ok($$select public.request_invoice_normalization((pg_temp.inv('AGOSSOU')).id)$$, '22023', 'Cette facture est déjà normalisée.', 'une seule fois');
select is((select count(*)::int from public.normalizations_to_do(pg_temp.fac())), 0, 'plus rien à faire');

-- Annulée ensuite : un avoir est à faire.
select pg_temp.login(9);
select public.cancel_invoice((pg_temp.inv('AGOSSOU')).id, 'Erreur');
select is((select kind from public.normalizations_to_do(pg_temp.fac())), 'FA', 'avoir à faire');
select is((public.request_invoice_normalization((pg_temp.inv('AGOSSOU')).id) -> 'request') - 'operator' - 'items' - 'client',
  '{"ifu":"3201234567890","type":"FA","payment":[{"name":"ESPECES","amount":10000}],"reference":"TESTABCDEFGHIJKLMNOPQRST"}'::jsonb, 'avoir relié au code d''origine');
reset role; select pg_temp.answer('AGOSSOU', 'NORMALIZED', 'FA'); set local role authenticated;
select is((select count(*)::int from public.normalizations_to_do(pg_temp.fac())), 0, 'avoir fait');

-- Assurée : la part de l'assureur est à crédit.
select pg_temp.login(4);
select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), pg_temp.fac(), pg_temp.items('CONS-GEN'), pg_temp.mode('MTN'), null, null, 'MTN-1');
select ok((select r @> jsonb_build_array(jsonb_build_object('name', 'CREDIT', 'amount', (pg_temp.inv('HOUNSOU')).insurer_amount))
                  and r @> jsonb_build_array(jsonb_build_object('name', 'MOBILEMONEY', 'amount', (pg_temp.inv('HOUNSOU')).patient_amount))
           from (select public.request_invoice_normalization((pg_temp.inv('HOUNSOU')).id) -> 'request' -> 'payment' as r) x), 'assureur à crédit, patient par mobile money');
-- Réponse perdue avant tout identifiant : rien n'a été validé, on renvoie.
select pg_temp.age('HOUNSOU');
select is((select status from public.normalizations_to_do(pg_temp.fac())), 'FAILED', 'sans identifiant : à refaire');
select lives_ok($$select public.request_invoice_normalization((pg_temp.inv('HOUNSOU')).id)$$, 'nouvel envoi');
-- Réponse perdue pendant la validation : le directeur financier vérifie.
reset role; select public.record_normalization_uid((pg_temp.nor('HOUNSOU')).id, 'uid-2'); set local role authenticated;
select pg_temp.age('HOUNSOU');
select throws_like($$select public.request_invoice_normalization((pg_temp.inv('HOUNSOU')).id)$$, '%doit vérifier%', 'pas de renvoi à l''aveugle');
select throws_ok($$select public.resolve_invoice_normalization((pg_temp.nor('HOUNSOU')).id)$$, '42501', null, 'le caissier ne tranche pas');
select pg_temp.login(9);
select throws_like($$select public.resolve_invoice_normalization((pg_temp.nor('HOUNSOU')).id, 'ABC')$$, '%24 lettres%', 'code contrôlé');
select lives_ok($$select public.resolve_invoice_normalization((pg_temp.nor('HOUNSOU')).id, 'abcdefghijklmnopqrstuvwx')$$, 'code retrouvé');
select is((pg_temp.nor('HOUNSOU')).dgi_code::text, 'ABCD-EFGH-IJKL-MNOP-QRST-UVWX', 'mis en forme');
select throws_like($$select public.resolve_invoice_normalization((pg_temp.nor('HOUNSOU')).id)$$, '%pas à vérifier%', 'une seule fois');

-- Dispense partielle, avec une quantité : une réduction sur la ligne, au franc près.
select pg_temp.login(4);
select public.request_invoice_waiver(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('CONS-GEN', 3), 'INDIGENT', 'Sans ressources');
select throws_like($$select public.request_invoice_normalization((pg_temp.inv('DOSSOU')).id)$$, '%pas encore réglée%', 'pas avant le paiement complet');
select pg_temp.login(9);
select public.decide_invoice_waiver((select w.id from public.invoice_waivers w where w.invoice_id = (pg_temp.inv('DOSSOU')).id), true, 1000, 'ok');
select pg_temp.login(4);
select public.pay_invoice_balance((pg_temp.inv('DOSSOU')).id, pg_temp.mode('CASH'), 14000);
select is(public.request_invoice_normalization((pg_temp.inv('DOSSOU')).id) -> 'request' -> 'items' -> 0 #- '{name}',
  '{"price":14000,"quantity":1,"originalPrice":15000,"priceModification":"Réduction accordée","taxGroup":"A"}'::jsonb, 'dispense = réduction');
select is((pg_temp.nor('DOSSOU')).amount, 14000, 'montant attendu');

select pg_temp.login(5);
select throws_ok($$select * from public.normalizations_to_do(pg_temp.fac())$$, '42501', null, 'le médecin ne voit rien');
select is((select count(*)::int from public.invoice_normalizations), 0, 'ni les envois');
select throws_ok($$select public.invoice_normalization((pg_temp.inv('HOUNSOU')).id)$$, 'P0002', null, 'ni l''état d''une facture');

select * from finish();
rollback;
