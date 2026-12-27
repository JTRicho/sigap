-- Assurances, n°55 : dérogation sur attestation de renouvellement (accueil, 30 jours au plus
-- après la fin de la carte, retrait par le directeur financier).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(32);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.card(p_last_name text) returns public.patient_insurances language sql security definer as $$
  select * from public.patient_insurances where patient_id = pg_temp.pid(p_last_name) and status = 'ACTIVE'
$$;
create function pg_temp.att() returns uuid language sql security definer as $$
  select id from public.insurance_renewal_attestations
  where patient_insurance_id = (pg_temp.card('HOUNSOU')).id order by created_at desc limit 1
$$;
create function pg_temp.items(p_code text) returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('service_id', (select id from public.service_catalog where code = c), 'quantity', 1))
  from unnest(string_to_array(p_code, ',')) c
$$;
create function pg_temp.quote_card(p_last_name text) returns text language sql as $$
  select public.quote_invoice(pg_temp.pid(p_last_name), '00000000-0000-4000-8000-000000000101',
                              pg_temp.items('CONS-GEN')) -> 'insurance' ->> 'card_number'
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.card(text), pg_temp.att(),
  pg_temp.items(text), pg_temp.quote_card(text) to authenticated;

update public.patient_insurances set valid_to = current_date - 31
where patient_id = (select id from public.patients where last_name = 'HOUNSOU') and status = 'ACTIVE';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok($$select public.record_renewal_attestation((pg_temp.card('HOUNSOU')).id, 'ATT-79', current_date)$$,
                 '22023', 'Cette carte a expiré il y a plus de 30 jours : la dérogation n''est plus possible, saisissez la nouvelle carte.',
                 'plus de 30 jours après la fin : refusé');
reset role;
update public.patient_insurances set valid_to = current_date + 20
where patient_id = (select id from public.patients where last_name = 'HOUNSOU') and status = 'ACTIVE';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok($$select public.record_renewal_attestation((pg_temp.card('HOUNSOU')).id, 'ATT-79', current_date)$$,
                 '22023', 'Cette carte est encore valable plus de 15 jours : l''attestation n''est pas nécessaire.',
                 'carte encore valable longtemps : inutile');
reset role;
-- La carte de HOUNSOU a pris fin il y a 3 jours.
update public.patient_insurances set valid_to = current_date - 3
where patient_id = (select id from public.patients where last_name = 'HOUNSOU') and status = 'ACTIVE';

set local role authenticated;

-- Avant : carte expirée, tarif non assuré.
select pg_temp.login('00000000-0000-4000-8000-000000001004');  -- caissier
select is(pg_temp.quote_card('HOUNSOU'), null, 'carte expirée : devis au tarif non assuré');
select throws_ok($$select public.record_renewal_attestation((pg_temp.card('HOUNSOU')).id, 'ATT-1', current_date)$$,
                 '42501', null, 'le caissier ne note pas d''attestation');

select pg_temp.login('00000000-0000-4000-8000-000000001002');  -- accueil
select is((select state from public.patient_insurance_status(pg_temp.pid('HOUNSOU'))), 'EXPIRED', 'état : expirée');
select throws_ok($$select public.record_renewal_attestation((pg_temp.card('HOUNSOU')).id, '  ', current_date)$$,
                 '22023', 'Indiquez la référence de l''attestation (50 caractères au plus).', 'référence obligatoire');
select throws_ok($$select public.record_renewal_attestation((pg_temp.card('HOUNSOU')).id, 'ATT-1', current_date + 1)$$,
                 '22023', null, 'attestation datée du futur refusée');
select lives_ok($$select public.record_renewal_attestation((pg_temp.card('HOUNSOU')).id, ' att-77 ', current_date - 5)$$,
                'l''accueil note l''attestation');
select is((select array[state, days_left::text, attestation_reference, grace_until::text]
           from public.patient_insurance_status(pg_temp.pid('HOUNSOU'))),
          array['RENEWAL_PENDING', '27', 'ATT-77', (current_date + 27)::text],
          'état : dérogation en cours, 27 jours restants (30 jours après la fin de la carte)');
select throws_ok($$select public.record_renewal_attestation((pg_temp.card('HOUNSOU')).id, 'ATT-78', current_date)$$,
                 '22023', 'Une attestation est déjà enregistrée pour cette carte.', 'une seule attestation en cours');
select throws_ok($$select public.withdraw_renewal_attestation(pg_temp.att(), 'Erreur')$$,
                 '42501', null, 'l''accueil ne retire pas la dérogation');
select throws_ok($$select * from public.renewal_attestations()$$, '42501', null, 'l''accueil ne voit pas la liste');

-- À la caisse : tarif assuré pendant la dérogation.
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.quote_card('HOUNSOU'), 'ASD-000123', 'devis : la carte s''applique grâce à l''attestation');
select lives_ok($$select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000)$$,
                'session ouverte');
select lives_ok($$select public.create_invoice_and_pay(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                                       pg_temp.items('CONS-GEN'),
                                                       (select id from public.payment_methods where code = 'CASH'),
                                                       p_amount_received => 5000, p_expected_total => 6000)$$,
                'facture encaissée sous dérogation');

-- Directeur financier : liste et retrait.
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select is((select array[reference, invoice_count::text, insurer_amount::text, recorded_by_name is not null::text]
           from public.renewal_attestations()),
          array['ATT-77', '1', '4800', 'true'], 'le DF voit la dérogation et la facture émise sous dérogation');
select throws_ok($$select public.withdraw_renewal_attestation(pg_temp.att(), ' ')$$,
                 '22023', 'Indiquez le motif du retrait (200 caractères au plus).', 'motif obligatoire');
select lives_ok($$select public.withdraw_renewal_attestation(pg_temp.att(), 'Attestation douteuse')$$, 'le DF retire la dérogation');
select is((select count(*)::integer from public.renewal_attestations()), 0, 'plus de dérogation en cours');
select is((select status from public.renewal_attestations(false)), 'WITHDRAWN', 'mais elle reste dans l''historique');
select throws_ok($$select public.withdraw_renewal_attestation(pg_temp.att(), 'Encore')$$,
                 '22023', 'Cette dérogation est déjà retirée.', 'déjà retirée');

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.quote_card('HOUNSOU'), null, 'après le retrait : tarif non assuré');
select is((select status from public.invoices where patient_id = pg_temp.pid('HOUNSOU') order by created_at desc limit 1),
          'PAID', 'la facture déjà émise ne change pas');

-- Le retrait est définitif pour cette carte : l'accueil ne peut pas en noter une autre.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok($$select public.record_renewal_attestation((pg_temp.card('HOUNSOU')).id, 'ATT-81', current_date)$$,
                 '22023', 'La dérogation de cette carte a été retirée par le directeur financier : saisissez la nouvelle carte.',
                 'pas de nouvelle attestation après un retrait');
select is((select attestation_withdrawn from public.patient_insurance_status(pg_temp.pid('HOUNSOU'))), true,
          'l''état signale la dérogation retirée');

-- Nouvelle carte saisie, qui commence dans 5 jours : l'ancienne reste appliquée grâce à l'attestation.
reset role;
update public.patient_insurances set valid_to = current_date - 2
where patient_id = pg_temp.pid('DOSSOU') and status = 'ACTIVE';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.record_renewal_attestation((pg_temp.card('DOSSOU')).id, 'ATT-90', current_date)$$,
                'attestation sur une autre carte');
select lives_ok($$select public.add_patient_insurance(pg_temp.pid('DOSSOU'), (select id from public.insurers where code = 'MSL'),
                                                      'MSL-999000', current_date + 5, current_date + 370, 'POL-ENS-0007',
                                                      'Amicale des enseignants (fictif)',
                                                      p_replaces_id => (pg_temp.card('DOSSOU')).id)$$,
                'nouvelle carte saisie, en vigueur dans 5 jours');
select is((select array[state, card_number, next_valid_from::text] from public.patient_insurance_status(pg_temp.pid('DOSSOU'))),
          array['RENEWAL_PENDING', 'MSL-778899', (current_date + 5)::text],
          'l''ancienne carte reste appliquée jusqu''à la nouvelle, sur attestation');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.quote_card('DOSSOU'), 'MSL-778899', 'devis : ancienne carte appliquée');
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select is((select count(*)::integer from public.renewal_attestations() where patient_id = pg_temp.pid('DOSSOU')), 1,
          'toujours listée tant que la nouvelle carte n''a pas commencé');

-- Fin de validité corrigée : la dérogation suit (30 jours après la nouvelle fin, jamais plus).
reset role;
update public.patient_insurances set valid_to = current_date - 10
where patient_id = pg_temp.pid('DOSSOU') and card_number = 'MSL-778899';
select is((select grace_until from public.insurance_renewal_attestations where reference = 'ATT-90'), current_date + 20,
          'dérogation recalée sur la nouvelle fin de carte');
-- La nouvelle carte commence : la dérogation sort de la liste des dérogations en cours.
update public.patient_insurances set valid_from = current_date
where patient_id = pg_temp.pid('DOSSOU') and card_number = 'MSL-999000';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select is((select count(*)::integer from public.renewal_attestations() where patient_id = pg_temp.pid('DOSSOU')), 0,
          'nouvelle carte en vigueur : plus listée');

select * from finish();
rollback;
