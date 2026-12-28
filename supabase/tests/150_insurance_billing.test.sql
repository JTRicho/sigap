-- Assurances à la caisse : devis, tarif assuré ou non assuré, parts patient / assureur figées
-- sur chaque ligne, encaissement de la seule part patient, prise en charge à 100 %, dispense
-- sur la part patient, carte facturée verrouillée, bon de prise en charge, montants dus par assureur.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(53);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.sid(p_code text) returns uuid language sql security definer as $$
  select id from public.service_catalog where code = p_code
$$;
create function pg_temp.mid(p_code text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p_code
$$;
create function pg_temp.ins(p_code text) returns uuid language sql security definer as $$
  select id from public.insurers where code = p_code
$$;
create function pg_temp.register() returns uuid language sql security definer as $$
  select id from public.cash_registers where code = 'CAISSE-1'
$$;
create function pg_temp.card(p_last_name text) returns public.patient_insurances language sql security definer as $$
  select * from public.patient_insurances where patient_id = pg_temp.pid(p_last_name) and status = 'ACTIVE'
$$;
-- Dernière facture du patient (lue sans RLS).
create function pg_temp.inv(p_last_name text) returns public.invoices language sql security definer as $$
  select * from public.invoices where patient_id = pg_temp.pid(p_last_name) order by created_at desc, invoice_number desc limit 1
$$;
create function pg_temp.items(p_code text) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('service_id', pg_temp.sid(c), 'quantity', 1))
  from unnest(string_to_array(p_code, ',')) c
$$;
create function pg_temp.lines(p_invoice_id uuid) returns text language sql security definer as $$
  select string_agg(format('%s:%s:%s:%s:%s/%s', c.code, it.price_type, it.unit_price, it.coverage_rate::integer,
                           it.insurer_amount, it.patient_amount), ' ' order by it.line_number)
  from public.invoice_items it join public.service_catalog c on c.id = it.service_id
  where it.invoice_id = p_invoice_id
$$;
create function pg_temp.balance(p_invoice_id uuid) returns integer language sql security definer as $$
  select app.invoice_balance_due(p_invoice_id)
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.sid(text), pg_temp.mid(text),
  pg_temp.ins(text), pg_temp.register(), pg_temp.card(text), pg_temp.inv(text), pg_temp.items(text),
  pg_temp.lines(uuid), pg_temp.balance(uuid) to authenticated;

set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001004');  -- caissier
select lives_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$, 'session de caisse ouverte');

-- Devis ---------------------------------------------------------------------------
select is((public.quote_invoice(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                pg_temp.items('CO-GEN,IN-INJ')) -> 'insurance' ->> 'card_number'),
          'ASD-000123', 'devis : la carte valide est appliquée');
select is((select array[(q ->> 'total_amount')::integer, (q ->> 'insurer_amount')::integer, (q ->> 'patient_amount')::integer]
           from public.quote_invoice(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                     pg_temp.items('CO-GEN,IN-INJ')) q),
          array[7500, 6000, 1500], 'devis assuré : 6 000 + 1 500 au tarif assuré, 80 % pour l''assureur');
select is((select array[(q -> 'insurance') is null or jsonb_typeof(q -> 'insurance') = 'null',
                        (q ->> 'total_amount')::integer = 6000, (q ->> 'patient_amount')::integer = 6000]
           from public.quote_invoice(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                     pg_temp.items('CO-GEN,IN-INJ')) q),
          array[true, true, true], 'devis avec carte expirée : tarif non assuré, tout pour le patient');
select throws_ok($$select public.quote_invoice(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                               '[{"service_id": "x"}]')$$, '22023', null, 'ligne de devis invalide');
select pg_temp.login('00000000-0000-4000-8000-000000001005');  -- médecin
select throws_ok($$select public.quote_invoice(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                               pg_temp.items('CO-GEN'))$$, '42501', null,
                 'le devis est réservé à qui facture');

-- Encaissement d'un patient assuré ---------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                                        pg_temp.items('CO-GEN,IN-INJ'), pg_temp.mid('CASH'),
                                                        p_amount_received => 2000, p_expected_total => 6000)$$,
                 '40001', null, 'total attendu au tarif non assuré : refusé (prix changés)');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                                        pg_temp.items('CO-GEN,IN-INJ'), pg_temp.mid('CASH'),
                                                        p_amount_received => 1000, p_expected_total => 7500)$$,
                 '22023', 'Le montant remis doit couvrir la part du patient (1500 FCFA).',
                 'les espèces remises doivent couvrir la part du patient');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                                        pg_temp.items('CO-GEN,IN-INJ'), pg_temp.mid('MTN'),
                                                        p_reference => 'MTN-1', p_expected_total => 7500,
                                                        p_expected_patient_amount => 7500)$$,
                 '40001', 'La part du patient a changé depuis l''affichage (carte ou taux modifiés) : vérifiez la nouvelle part (1500 FCFA).',
                 'même total mais part patient différente de celle affichée : refusé');
create temporary table r1 on commit drop as
select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                     pg_temp.items('CO-GEN,IN-INJ'), pg_temp.mid('CASH'),
                                     p_amount_received => 2000, p_expected_total => 7500,
                                     p_expected_patient_amount => 1500) as r;
select is((select array[(r ->> 'total_amount')::integer, (r ->> 'insurer_amount')::integer,
                        (r ->> 'patient_amount')::integer, (r ->> 'change_given')::integer] from r1),
          array[7500, 6000, 1500, 500], 'encaissé : 1 500 pour le patient, monnaie 500');
select is((select r ->> 'insurer_code' from r1), 'ASD', 'le résultat nomme l''assureur');
select is((pg_temp.inv('HOUNSOU')).status::text, 'PAID', 'facture réglée par le patient');
select is((pg_temp.inv('HOUNSOU')).patient_insurance_id, (pg_temp.card('HOUNSOU')).id, 'la carte est figée sur la facture');
select is((pg_temp.inv('HOUNSOU')).insurer_id, pg_temp.ins('ASD'), 'et l''assureur');
select is(pg_temp.lines((pg_temp.inv('HOUNSOU')).id), 'CO-GEN:INSURED:6000:80:4800/1200 IN-INJ:INSURED:1500:80:1200/300',
          'chaque ligne : tarif assuré, taux, part assureur, part patient');
select is((select sum(p.amount)::integer from public.payments p where p.patient_id = pg_temp.pid('HOUNSOU')), 1500,
          'le paiement porte sur la part patient seulement');
select is(pg_temp.balance((pg_temp.inv('HOUNSOU')).id), 0, 'reste à payer nul');
select is((select array[b.insurer_amount, b.patient_amount, b.balance_due] from public.invoice_balances b
           where b.invoice_id = (pg_temp.inv('HOUNSOU')).id), array[6000, 1500, 0], 'vue des soldes : parts et reste');

-- Patient non assuré (carte expirée) : rien ne change.
select lives_ok($$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                       pg_temp.items('CO-GEN'), pg_temp.mid('CASH'),
                                                       p_amount_received => 5000, p_expected_total => 5000)$$,
                'patient à la carte expirée : tarif non assuré');
select is(array[(pg_temp.inv('DOSSOU')).insurer_amount, (pg_temp.inv('DOSSOU')).patient_amount], array[0, 5000],
          'aucune part assureur');
select is((pg_temp.inv('DOSSOU')).patient_insurance_id, null, 'aucune carte sur la facture');
select is(pg_temp.lines((pg_temp.inv('DOSSOU')).id), 'CO-GEN:UNINSURED:5000:0:0/5000', 'ligne au tarif non assuré');

-- Prise en charge à 100 % : réglée sans encaissement, pas de dispense possible.
select pg_temp.login('00000000-0000-4000-8000-000000001002');  -- accueil
select lives_ok($$select public.add_patient_insurance(pg_temp.pid('KPADONOU'), pg_temp.ins('GPS'), 'GPS-100',
                                                      current_date, current_date + 100,
                                                      p_rates => '{"CONSULTATION": 100}', p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                'carte à 100 % pour les consultations');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.request_invoice_waiver(pg_temp.pid('KPADONOU'), '00000000-0000-4000-8000-000000000101',
                                                        pg_temp.items('CO-GEN'), 'INDIGENT', 'test')$$,
                 '22023', 'La part du patient est nulle (prise en charge à 100 %) : aucune dispense à demander.',
                 'pas de dispense quand la part patient est nulle');
create temporary table r2 on commit drop as
select public.create_invoice_and_pay(pg_temp.pid('KPADONOU'), '00000000-0000-4000-8000-000000000101',
                                     pg_temp.items('CO-GEN'), pg_temp.mid('MTN'), p_expected_total => 6000,
                                     p_expected_patient_amount => 0) as r;
select is((select r ->> 'payment_id' from r2), null, 'aucun paiement enregistré (mode MTN choisi sans référence : sans objet)');
select is((pg_temp.inv('KPADONOU')).status::text, 'PAID', 'facture réglée (part patient nulle)');
select is(array[(pg_temp.inv('KPADONOU')).insurer_amount, (pg_temp.inv('KPADONOU')).patient_amount], array[6000, 0],
          'tout pour l''assureur');

-- Dispense sur la part patient.
select throws_ok($$select public.request_invoice_waiver(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                                        pg_temp.items('IN-INJ'), 'INDIGENT', 'Sans ressources',
                                                        p_expected_total => 1500, p_expected_patient_amount => 1500)$$,
                 '40001', null, 'dispense : part patient affichée différente, refusée');
select lives_ok($$select public.request_invoice_waiver(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                                       pg_temp.items('IN-INJ'), 'INDIGENT', 'Sans ressources',
                                                       p_expected_total => 1500, p_expected_patient_amount => 300)$$,
                'dispense demandée pour une patiente assurée');
select is(pg_temp.balance((pg_temp.inv('HOUNSOU')).id), 300, 'reste à payer = part patient (300)');
select pg_temp.login('00000000-0000-4000-8000-000000001009');  -- directeur financier
select throws_ok($$select public.decide_invoice_waiver((select w.id from public.invoice_waivers w
                                                         where w.invoice_id = (pg_temp.inv('HOUNSOU')).id), true, 1500, 'ok')$$,
                 '22023', null, 'on ne dispense pas plus que la part patient');
select lives_ok($$select public.decide_invoice_waiver((select w.id from public.invoice_waivers w
                                                        where w.invoice_id = (pg_temp.inv('HOUNSOU')).id), true, 300, 'ok')$$,
                'dispense de la part patient accordée');
select is((pg_temp.inv('HOUNSOU')).status::text, 'PAID', 'facture réglée par la dispense');
select is((pg_temp.inv('HOUNSOU')).insurer_amount, 1200, 'la part assureur reste due');

-- Carte facturée : ni correction ni annulation, le remplacement reste possible.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok($$select public.update_patient_insurance((pg_temp.card('HOUNSOU')).id, (pg_temp.card('HOUNSOU')).updated_at,
                                                          'ASD-999', current_date - 10, current_date + 100, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Cette carte figure déjà sur une facture : saisissez une nouvelle carte au lieu de la corriger.',
                 'une carte facturée ne se corrige plus');
select throws_ok($$select public.update_patient_insurance((pg_temp.card('HOUNSOU')).id, (pg_temp.card('HOUNSOU')).updated_at,
                                                          (pg_temp.card('HOUNSOU')).card_number, (pg_temp.card('HOUNSOU')).valid_from,
                                                          (pg_temp.card('HOUNSOU')).valid_to, p_rates => '{"CONSULTATION": 100}', p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', null, 'ni ses taux');
select throws_ok($$select public.cancel_patient_insurance((pg_temp.card('HOUNSOU')).id, (pg_temp.card('HOUNSOU')).updated_at,
                                                          'Erreur')$$,
                 '22023', 'Cette carte figure déjà sur une facture : elle ne s''annule plus (saisissez une nouvelle carte).',
                 'ni ne s''annule');
select lives_ok($$select public.add_patient_insurance(pg_temp.pid('HOUNSOU'), pg_temp.ins('ASD'), 'ASD-000124',
                                                      current_date, current_date + 365,
                                                      p_replaces_id => (pg_temp.card('HOUNSOU')).id, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                'mais elle se remplace par une nouvelle carte');

-- Bon de prise en charge.
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select lives_ok($$select public.set_invoice_prior_authorization((pg_temp.inv('KPADONOU')).id, ' bpc-2026-01 ')$$,
                'n° de bon de prise en charge noté');
select is((pg_temp.inv('KPADONOU')).prior_authorization_number::text, 'BPC-2026-01', 'en majuscules, sans espaces autour');
select throws_ok($$select public.set_invoice_prior_authorization((pg_temp.inv('DOSSOU')).id, 'X')$$, '22023',
                 'Cette facture n''est pas prise en charge par une assurance.', 'seulement sur une facture assurée');
select throws_ok($$select public.set_invoice_prior_authorization((pg_temp.inv('KPADONOU')).id, 'BPC-2026-02')$$, '42501',
                 'Le n° de bon de prise en charge est déjà noté : seul le directeur financier peut le corriger.',
                 'une fois noté, le caissier ne le change plus');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.set_invoice_prior_authorization((pg_temp.inv('KPADONOU')).id, 'BPC-2026-02')$$,
                'le directeur financier le corrige');
select pg_temp.login('00000000-0000-4000-8000-000000001004');

-- Montants dus par assureur.
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select is((select array_agg(format('%s:%s:%s', r.insurer_code, r.invoice_count, r.insurer_amount) order by r.insurer_code)
           from public.insurer_receivables() r),
          array['ASD:2:7200', 'GPS:1:6000'], 'montants dus : ASD 6 000 + 1 200, GPS 6 000');
select pg_temp.login('00000000-0000-4000-8000-000000001011');  -- comptable
select is((select count(*)::integer from public.insurer_receivables()), 2, 'le comptable les voit aussi');
select pg_temp.login('00000000-0000-4000-8000-000000001004');  -- caissier
select throws_ok($$select * from public.insurer_receivables()$$, '42501', null, 'pas le caissier');
select pg_temp.login('00000000-0000-4000-8000-000000001002');  -- accueil
select throws_ok($$select * from public.insurer_receivables()$$, '42501', null, 'ni l''accueil');

-- Carte valable jusqu'à aujourd'hui inclus : tarif assuré.
select lives_ok($$select public.add_patient_insurance(pg_temp.pid('AGOSSOU'), pg_temp.ins('ASD'), 'ASD-LASTDAY',
                                                      current_date - 30, current_date, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                'carte qui expire ce soir');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((public.quote_invoice(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101',
                                pg_temp.items('CO-GEN')) ->> 'patient_amount')::integer, 1200,
          'le dernier jour de validité, la carte s''applique');

-- Plafond calculé sur le tarif réellement appliqué (assuré), sans erreur de dépassement.
reset role;
update public.service_catalog set insured_price = 60000000 where code = 'IN-INJ';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.quote_invoice(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                               ('[{"service_id": "' || pg_temp.sid('IN-INJ') || '", "quantity": 100}]')::jsonb)$$,
                 '22023', 'Montant trop élevé pour une facture (100 000 000 FCFA au plus).', 'devis : plafond au tarif assuré');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                                        ('[{"service_id": "' || pg_temp.sid('IN-INJ') || '", "quantity": 2}]')::jsonb,
                                                        pg_temp.mid('CASH'), p_amount_received => 100000000)$$,
                 '22023', 'Montant trop élevé pour une facture (100 000 000 FCFA au plus).', 'facture : plafond au tarif assuré');

-- Lignes et carte figées, même pour le propriétaire de la base.
reset role;
select throws_ok($$update public.invoice_items set unit_price = 1 where invoice_id = (pg_temp.inv('DOSSOU')).id$$,
                 '22023', 'Une ligne de facture ne se modifie pas.', 'une ligne facturée ne se réécrit pas');
select throws_ok($$update public.invoices set patient_insurance_id = null, insurer_id = null
                   where id = (pg_temp.inv('KPADONOU')).id$$,
                 '22023', 'La carte d''assurance d''une facture ne se change pas.', 'la carte d''une facture ne change pas');

select * from finish();
rollback;
