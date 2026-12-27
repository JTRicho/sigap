-- Assurances, réponses de Richo (27/12) : part assureur arrondie au franc le plus proche,
-- police et souscripteur obligatoires, reprise des taux d'une police déjà connue.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(19);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.ins(p_code text) returns uuid language sql security definer as $$
  select id from public.insurers where code = p_code
$$;
create function pg_temp.items(p_code text) returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('service_id', (select id from public.service_catalog where code = c), 'quantity', 1))
  from unnest(string_to_array(p_code, ',')) c
$$;
create function pg_temp.lines(p_invoice_id uuid) returns text language sql security definer as $$
  select string_agg(format('%s:%s/%s', c.code, it.insurer_amount, it.patient_amount), ' ' order by it.line_number)
  from public.invoice_items it join public.service_catalog c on c.id = it.service_id
  where it.invoice_id = p_invoice_id
$$;
create function pg_temp.card_rates(p_last_name text) returns text language sql security definer as $$
  select jsonb_object_agg(r.category, r.coverage_rate)::text
  from public.patient_insurance_rates r join public.patient_insurances pi on pi.id = r.patient_insurance_id
  where pi.patient_id = pg_temp.pid(p_last_name) and pi.status = 'ACTIVE' and r.coverage_rate > 0
$$;
create function pg_temp.last_invoice(p_last_name text) returns uuid language sql security definer as $$
  select id from public.invoices where patient_id = pg_temp.pid(p_last_name) order by created_at desc limit 1
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.ins(text), pg_temp.items(text),
  pg_temp.lines(uuid) to authenticated;
grant execute on function pg_temp.last_invoice(text), pg_temp.card_rates(text) to authenticated;

set local role authenticated;

-- n°54 : police et souscripteur obligatoires ------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001002');  -- accueil
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('KPADONOU'), pg_temp.ins('ASD'), 'ASD-900',
                                                       current_date, current_date + 300,
                                                       p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Indiquez le numéro de police (50 caractères au plus).', 'carte sans n° de police refusée');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('KPADONOU'), pg_temp.ins('ASD'), 'ASD-900',
                                                       current_date, current_date + 300, '  ', 'Employeur (fictif)')$$,
                 '22023', 'Indiquez le numéro de police (50 caractères au plus).', 'n° de police fait d''espaces refusé');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('KPADONOU'), pg_temp.ins('ASD'), 'ASD-900',
                                                       current_date, current_date + 300, 'POL-9')$$,
                 '22023', 'Indiquez l''entité souscriptrice (150 caractères au plus).', 'carte sans souscripteur refusée');

-- n°53 : taux d'une police déjà connue ------------------------------------------------
select is((select array[patient_count::text, rates::text, subscriber_name]
           from public.policy_rates(pg_temp.ins('ASD'), ' pol 2026/0042 ')),
          array['1', pg_temp.card_rates('HOUNSOU'),
                'Société Béninoise de Démo (fictif)'],
          'police retrouvée malgré les espaces, la casse et la ponctuation');
select ok((select (rates ->> 'CONSULTATION')::numeric > 0 from public.policy_rates(pg_temp.ins('ASD'), 'POL-2026-0042')),
          'les taux de la carte de cette police sont rendus');
select is((select count(*)::integer from public.policy_rates(pg_temp.ins('MSL'), 'POL-2026-0042')), 0,
          'même n° de police chez un autre assureur : rien');
select is((select count(*)::integer from public.policy_rates(pg_temp.ins('ASD'), 'INCONNUE')), 0,
          'police inconnue : rien');
select is((select count(*)::integer from public.policy_rates(pg_temp.ins('ASD'), '  ')), 0,
          'police vide : rien');

select lives_ok($$select public.add_patient_insurance(pg_temp.pid('KPADONOU'), pg_temp.ins('ASD'), 'ASD-900',
                                                      current_date, current_date + 300, 'POL-2026-0042',
                                                      'Société Béninoise de Démo (fictif)',
                                                      p_rates => '{"CONSULTATION": 12.5}')$$,
                'carte complète acceptée');
select is((select patient_count from public.policy_rates(pg_temp.ins('ASD'), 'POL-2026-0042')), 2,
          'la police couvre maintenant deux patients');
select is((select rates from public.policy_rates(pg_temp.ins('ASD'), 'POL-2026-0042')), '{"CONSULTATION": 12.5}'::jsonb,
          'les taux proposés sont ceux de la carte la plus récente');

select lives_ok($$select public.cancel_patient_insurance((select id from public.patient_insurances
                                                          where patient_id = pg_temp.pid('KPADONOU') and status = 'ACTIVE'),
                                                         (select updated_at from public.patient_insurances
                                                          where patient_id = pg_temp.pid('KPADONOU') and status = 'ACTIVE'),
                                                         'Erreur de saisie')$$, 'carte annulée');
select is((select array[patient_count::text, rates::text] from public.policy_rates(pg_temp.ins('ASD'), 'POL-2026-0042')),
          array['1', pg_temp.card_rates('HOUNSOU')], 'une carte annulée ne compte plus pour la police');
select lives_ok($$select public.add_patient_insurance(pg_temp.pid('KPADONOU'), pg_temp.ins('ASD'), 'ASD-901',
                                                      current_date, current_date + 300, 'POL-2026-0042',
                                                      'Société Béninoise de Démo (fictif)',
                                                      p_rates => '{"CONSULTATION": 12.5}')$$,
                'carte ressaisie');

select pg_temp.login('00000000-0000-4000-8000-000000001004');  -- caissier
select throws_ok($$select * from public.policy_rates(pg_temp.ins('ASD'), 'POL-2026-0042')$$,
                 '42501', null, 'le caissier ne consulte pas les polices');

-- n°42 / n°62 : arrondi au franc le plus proche, ligne par ligne ----------------------
-- CONS-GEN 6 000 F × 12,5 % = 750 F ; CONS-CTL 3 500 F × 12,5 % = 437,5 F → 438 F (avant : 437 F).
select is((select array[(q ->> 'total_amount')::integer, (q ->> 'insurer_amount')::integer, (q ->> 'patient_amount')::integer]
           from (select public.quote_invoice(pg_temp.pid('KPADONOU'), '00000000-0000-4000-8000-000000000101',
                                             pg_temp.items('CONS-GEN,CONS-CTL'))::jsonb as q) x),
          array[9500, 1188, 8312], 'devis : 437,5 F arrondi à 438 F pour l''assureur');
select lives_ok($$select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000)$$,
                'session de caisse ouverte');
select lives_ok($$select public.create_invoice_and_pay(pg_temp.pid('KPADONOU'), '00000000-0000-4000-8000-000000000101',
                                                       pg_temp.items('CONS-GEN,CONS-CTL'),
                                                       (select id from public.payment_methods where code = 'CASH'),
                                                       p_amount_received => 10000, p_expected_total => 9500,
                                                       p_expected_patient_amount => 8312)$$,
                'facture encaissée pour la part patient arrondie');
select is(pg_temp.lines(pg_temp.last_invoice('KPADONOU')), 'CONS-GEN:750/5250 CONS-CTL:438/3062',
          'parts figées ligne par ligne, au franc le plus proche');

select * from finish();
rollback;
