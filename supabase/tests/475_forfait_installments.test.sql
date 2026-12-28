-- Forfait en plusieurs fois, avance à l'admission en maternité, remise sur intervention interrompue (n°41 et 22).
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
create function pg_temp.deliv(p_name text) returns public.deliveries language sql security definer as $$
  select d.* from public.deliveries d where d.patient_id = pg_temp.pid(p_name) order by d.created_at desc limit 1
$$;
create function pg_temp.surg(p_name text) returns public.surgeries language sql security definer as $$
  select s.* from public.surgeries s where s.patient_id = pg_temp.pid(p_name) order by s.created_at desc limit 1
$$;
create function pg_temp.pay(p_name text) returns public.payments language sql security definer as $$
  select p.* from public.payments p where p.patient_id = pg_temp.pid(p_name) and p.advance_delivery_id is not null order by p.payment_number desc limit 1
$$;
create function pg_temp.due(p_name text) returns int language sql security definer as $$ select app.invoice_balance_due((pg_temp.inv(p_name)).id) $$;
create function pg_temp.adm(p_name text, p_room text) returns void language sql as $$
  select public.admit_for_delivery(pg_temp.pid(p_name), pg_temp.fac(), (select id from public.delivery_rooms where code = p_room))
$$;
create function pg_temp.born(p_name text, p_mode text) returns void language sql as $$
  select public.record_delivery((pg_temp.deliv(p_name)).id, (pg_temp.deliv(p_name)).updated_at, p_mode,
    jsonb_build_array(jsonb_build_object('born_at', now(), 'sex', 'F', 'outcome', 'LIVE_BIRTH', 'birth_weight_g', 3200, 'apgar_1', 8, 'apgar_5', 10)), 39, p_perineum => 'INTACT')
$$;
create function pg_temp.advance(p_name text, p_amount int, p_paid int) returns void language sql as $$
  select public.take_delivery_advance((pg_temp.deliv(p_name)).id, pg_temp.mode('CASH'), p_amount, p_paid, p_amount)
$$;
create function pg_temp.bill(p_name text, p_total int, p_advance int, p_pay int, p_key uuid default gen_random_uuid()) returns jsonb language sql as $$
  select public.bill_forfait(null, (pg_temp.deliv(p_name)).id, p_total, p_total, p_advance, p_key, pg_temp.mode('CASH'), nullif(p_pay, 0), nullif(p_pay, 0))
$$;
create function pg_temp.k(p_n int) returns uuid language sql as $$ select ('d0000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid $$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

-- Avance à l'admission (voie basse 35 000, assistée 50 000) ------------------------------
select pg_temp.login(8);
select pg_temp.adm('HOUNKPÈ', 'SN-1'); select pg_temp.adm('AGOSSOU', 'SN-2'); select pg_temp.adm('ADJOVI', 'SN-3');
select throws_ok($$select pg_temp.advance('HOUNKPÈ', 10000, 0)$$, '42501', null, 'la sage-femme n''encaisse pas');
select pg_temp.login(4);
select throws_ok($$select pg_temp.advance('HOUNKPÈ', 10000, 0)$$, '22023', 'Ouvrez d''abord votre session de caisse.', 'caisse ouverte obligatoire');
select pg_temp.open(0);
select throws_like($$select pg_temp.advance('HOUNKPÈ', 35001, 0)$$, '%jusqu''à 35000 FCFA%', 'pas plus que le forfait le moins cher');
select throws_ok($$select pg_temp.advance('HOUNKPÈ', 0, 0)$$, '22023', null, 'ni zéro');
select lives_ok($$select pg_temp.advance('HOUNKPÈ', 10000, 0)$$, 'avance de 10 000');
savepoint reprise;
select is((public.take_delivery_advance((pg_temp.deliv('ADJOVI')).id, pg_temp.mode('CASH'), 1000, 0, 1000, null, pg_temp.k(7))).payment_number,
          (public.take_delivery_advance((pg_temp.deliv('ADJOVI')).id, pg_temp.mode('CASH'), 1000, 1000, 1000, null, pg_temp.k(7))).payment_number,
          'réponse perdue puis nouvel essai : le même paiement');
select throws_like($$select public.take_delivery_advance((pg_temp.deliv('ADJOVI')).id, pg_temp.mode('CASH'), 2000, 1000, 2000, null, pg_temp.k(7))$$,
  'Un encaissement de 1 000 FCFA est déjà enregistré%', 'nouvel essai avec un autre montant : à vérifier');
rollback to reprise;
select throws_ok($$select pg_temp.advance('HOUNKPÈ', 10000, 0)$$, '40001', null, 'le même envoi deux fois : une seule avance');
select lives_ok($$select pg_temp.advance('HOUNKPÈ', 5000, 10000)$$, 'seconde avance');
select is((select advance_paid || '/' || advance_limit from public.delivery_advances(pg_temp.fac()) where patient_id = pg_temp.pid('HOUNKPÈ')), '15000/35000', 'la caisse voit l''avance et sa limite');
select is((select count(*)::int from public.delivery_advances(pg_temp.fac())), 3, 'les trois accouchements en cours sont proposés');
select pg_temp.advance('AGOSSOU', 35000, 0);
select pg_temp.advance('ADJOVI', 20000, 0);

-- Facture après la naissance ---------------------------------------------------------------
select pg_temp.login(8);
select pg_temp.born('HOUNKPÈ', 'VAGINAL');
select pg_temp.login(4);
select throws_ok($$select pg_temp.advance('HOUNKPÈ', 1000, 15000)$$, '22023', null, 'après la naissance, on facture');
select throws_ok($$select public.bill_delivery((pg_temp.deliv('HOUNKPÈ')).id, pg_temp.mode('CASH'), 35000)$$, '40001', null, 'encaisser tout le forfait oublierait l''avance');
select throws_ok($$select pg_temp.bill('HOUNKPÈ', 35000, 0, 20000)$$, '40001', null, 'l''avance affichée doit être la bonne');
select throws_ok($$select pg_temp.bill('HOUNKPÈ', 30000, 15000, 5000)$$, '40001', null, 'le prix aussi');
select is(pg_temp.bill('HOUNKPÈ', 35000, 15000, 5000, pg_temp.k(1)) ->> 'balance_due', '15000', 'facture 35 000, avance 15 000, versement 5 000 : reste 15 000');
select is(pg_temp.bill('HOUNKPÈ', 35000, 15000, 5000, pg_temp.k(1)) ->> 'balance_due', '15000', 'double clic : rien de plus');
select is((pg_temp.inv('HOUNKPÈ')).status::text, 'ISSUED', 'pas encore payée');
select is((select balance_due from public.forfaits_to_complete(pg_temp.fac())), 15000, 'dans la liste des forfaits à compléter');
select throws_ok($$select public.pay_invoice_balance((pg_temp.inv('HOUNKPÈ')).id, pg_temp.mode('CASH'), 6000, null, null, 6000)$$, '40001', null, 'versement : le reste affiché est exigé');
select throws_ok($$select public.pay_invoice_balance((pg_temp.inv('HOUNKPÈ')).id, pg_temp.mode('CASH'), 16000, null, null, 16000, 15000)$$, '22023', null, 'pas plus que le reste');
select is(public.pay_invoice_balance((pg_temp.inv('HOUNKPÈ')).id, pg_temp.mode('MTN'), null, 'M-1', null, 6000, 15000) ->> 'balance_due', '9000', 'versement de 6 000 par mobile money');
select throws_ok($$select public.pay_invoice_balance((pg_temp.inv('HOUNKPÈ')).id, pg_temp.mode('CASH'), 6000, null, null, 6000, 15000)$$, '40001', null, 'ancien reste refusé');
select is(public.pay_invoice_balance((pg_temp.inv('HOUNKPÈ')).id, pg_temp.mode('CASH'), 1000, null, null, 1000, 9000, pg_temp.k(8)) ->> 'balance_due', '8000', 'versement avec son identifiant');
select is(public.pay_invoice_balance((pg_temp.inv('HOUNKPÈ')).id, pg_temp.mode('CASH'), 1000, null, null, 1000, 8000, pg_temp.k(8)) ->> 'balance_due', '8000', 'même identifiant, reste relu : pas de second encaissement');
select throws_ok($$select public.pay_invoice_balance((pg_temp.inv('HOUNKPÈ')).id, pg_temp.mode('CASH'), 10000, null, null, null, 9000)$$, '40001', null, 'tout payer : la somme affichée est contrôlée aussi');
select is(public.pay_invoice_balance((pg_temp.inv('HOUNKPÈ')).id, pg_temp.mode('CASH'), 10000, null, null, null, 8000) ->> 'status', 'PAID', 'le solde règle la facture');
select is((select count(*)::int from public.forfaits_to_complete(pg_temp.fac())), 0, 'plus rien à compléter');


-- L'avance en trop est rendue, puis la facture est annulée : l'argent ne sort pas deux fois -----------
reset role;
savepoint surplus;
update public.service_catalog set unit_price = 20000 where id = (select service_catalog_id from public.delivery_forfaits where delivery_mode = 'VAGINAL' and baby_count = 1);
set local role authenticated;
select pg_temp.login(8);
select pg_temp.born('AGOSSOU', 'VAGINAL');
select pg_temp.login(4);
select is(pg_temp.bill('AGOSSOU', 20000, 20000, 0) ->> 'status', 'PAID', 'l''avance de 35 000 couvre le forfait de 20 000');
select pg_temp.login(9);
select is((public.order_advance_refund((pg_temp.pay('AGOSSOU')).id, 'Trop versé')).amount, 15000, 'le surplus est à rendre');
select throws_like($$select public.cancel_invoice((pg_temp.inv('AGOSSOU')).id, 'Erreur')$$, '%déjà été rendue%', 'annuler tout le paiement rendrait le surplus deux fois');
select is((public.order_refund((pg_temp.inv('AGOSSOU')).id, 'Erreur')).amount, 20000, 'le remboursement ne porte que sur la facture, même caisse ouverte');
reset role;
rollback to surplus;
set local role authenticated;

-- Une autre facture ne se paie pas en plusieurs fois
select public.request_invoice_waiver(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('CONS-GEN'), 'INDIGENT', 'Sans ressources');
select public.withdraw_invoice_waiver((select id from public.invoice_waivers where invoice_id = (pg_temp.inv('DOSSOU')).id));
select throws_like($$select public.pay_invoice_balance((pg_temp.inv('DOSSOU')).id, pg_temp.mode('CASH'), 1000, null, null, 1000, 5000)$$, 'Seul un forfait%', 'une consultation se paie en une fois');

-- L'avance couvre une partie, dispense sur le reste ----------------------------------------
select pg_temp.login(8);
select pg_temp.born('AGOSSOU', 'ASSISTED');
select pg_temp.login(4);
select lives_ok($$select public.request_delivery_waiver((pg_temp.deliv('AGOSSOU')).id, 'INDIGENT', 'Famille sans ressources', 50000)$$, 'dispense demandée après une avance');
select is(pg_temp.due('AGOSSOU'), 15000, 'elle ne porte que sur le reste');

-- Départ sans accouchement : l'avance est rendue sur ordre -----------------------------------
select pg_temp.login(9);
select throws_ok($$select public.order_advance_refund((pg_temp.pay('HOUNKPÈ')).id, 'x')$$, '22023', null, 'une avance utilisée ne se rend pas');
select lives_ok($$select public.order_advance_refund((pg_temp.pay('ADJOVI')).id, 'Partie dans une autre clinique')$$, 'avance à rendre');
select throws_ok($$select public.order_advance_refund((pg_temp.pay('ADJOVI')).id, 'Encore')$$, '22023', null, 'une seule fois');
select pg_temp.login(4);
select lives_ok($$select public.pay_refund((pg_temp.ref('ADJOVI')).id, pg_temp.mode('CASH'), 'Le mari')$$, 'le caissier la rend');
select is((select advance_paid from public.delivery_advances(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')), 0, 'plus d''avance');

-- Bloc : forfait en deux fois, puis césarienne avec avance de maternité ------------------------
select pg_temp.advance('ADJOVI', 30000, 0);
select pg_temp.login(8);
select public.request_surgery(pg_temp.pid('ADJOVI'), pg_temp.fac(), (select id from public.surgical_procedures where code = 'CESAR'), 'EMERGENCY', 'Dystocie');
select pg_temp.login(6);
select public.schedule_surgery((pg_temp.surg('ADJOVI')).id, (pg_temp.surg('ADJOVI')).updated_at, (select id from public.operating_rooms where code = 'BLOC-1'), now(), 60,
  '00000000-0000-4000-8000-000000001006', '00000000-0000-4000-8000-000000001007');
select pg_temp.login(4);
select is(public.bill_forfait((pg_temp.surg('ADJOVI')).id, null, 250000, 250000, 30000, pg_temp.k(2), pg_temp.mode('CASH'), 100000, 100000) ->> 'balance_due', '120000',
  'césarienne : l''avance de maternité est déduite');
select throws_like($$select pg_temp.advance('ADJOVI', 1000, 0)$$, '%césarienne est déjà facturé%', 'une avance ne serait plus déduite : refusée');
select is((select count(*)::int from public.delivery_advances(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')), 0, 'elle n''est plus proposée');
reset role;
savepoint annulee;
update public.surgeries set status = 'CANCELLED', cancel_reason = 'Reportée', cancelled_at = now(), cancelled_by = '00000000-0000-4000-8000-000000001006' where id = (pg_temp.surg('ADJOVI')).id;
set local role authenticated;
select throws_like($$select public.pay_invoice_balance((pg_temp.inv('ADJOVI')).id, pg_temp.mode('CASH'), 120000)$$, 'Cette intervention a été annulée%', 'on n''encaisse plus');
select is((select surgery_cancelled from public.forfaits_to_complete(pg_temp.fac()) where patient_id = pg_temp.pid('ADJOVI')), true, 'intervention annulée : la caisse sait qu''il n''y a rien à encaisser');
select pg_temp.login(9);
select is((select t ->> 'value' from jsonb_array_elements(public.dashboard(pg_temp.fac(), 'DIRECTEUR_FINANCIER') -> 'tasks') t where t ->> 'key' = 'refunds_to_order'), '1', 'et le directeur financier la voit à son tableau de bord');
reset role;
rollback to annulee;
set local role authenticated;
select pg_temp.login(4);
select throws_ok($$select public.request_waiver_for_invoice((pg_temp.inv('ADJOVI')).id, 'ABORTED_SURGERY', 'Interrompue')$$, '22023', null, 'motif réservé à une intervention interrompue');
select pg_temp.login(6);
select public.start_surgery((pg_temp.surg('ADJOVI')).id);
select public.abort_surgery((pg_temp.surg('ADJOVI')).id, 'Transfert vers le CNHU', 'TRANSFER');
select pg_temp.login(4);
select is(pg_temp.due('ADJOVI'), 120000, 'intervention interrompue : forfait complet par défaut');
select lives_ok($$select public.request_waiver_for_invoice((pg_temp.inv('ADJOVI')).id, 'ABORTED_SURGERY', 'Interrompue')$$, 'remise demandée pour ce motif');
select pg_temp.login(12);
select lives_ok($$select public.decide_invoice_waiver((select id from public.invoice_waivers where reason_type = 'ABORTED_SURGERY'), true, 120000, 'Accordée')$$, 'le directeur l''accorde');
select is((pg_temp.inv('ADJOVI')).status::text, 'PAID', 'facture réglée');

select * from finish();
rollback;
