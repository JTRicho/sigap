-- Ordonnance : contre-indications (allergies, grossesse, âge, maladies, associations), raison exigée à la signature.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(81);

create function pg_temp.login(p_n integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000' || lpad((1000 + p_n)::text, 4, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.cons(p_last_name text) returns public.consultations language sql security definer as $$
  select c.* from public.consultations c join public.patients p on p.id = c.patient_id
  where p.last_name = p_last_name order by c.consultation_number desc limit 1
$$;
create function pg_temp.arrive(p_last_name text) returns void language plpgsql security definer as $$
declare
  v_ticket uuid;
begin
  perform pg_temp.login(2);
  perform public.open_encounter(pg_temp.pid(p_last_name), pg_temp.fac(), 'Fièvre', 'URGENT',
                                (select id from public.queues where code = 'CONSULTATION' and facility_id = pg_temp.fac()));
  select t.id into v_ticket from public.queue_tickets t where t.patient_id = pg_temp.pid(p_last_name) and t.status = 'WAITING';
  perform pg_temp.login(5);
  perform public.start_ticket((public.call_ticket(v_ticket)).id);
  perform public.start_consultation(v_ticket);
end;
$$;
-- « AMOX-500 » : code du référentiel ; « =Ketoprofène » : écrit en clair ; « AMOX-500:10 jours » : avec la durée.
create function pg_temp.items(p_drugs text[]) returns jsonb language sql security definer as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'free_text', case when d like '=%' then substr(split_part(d, ':', 1), 2) end,
           'medication_id', (select m.id from public.medications m where m.code = split_part(d, ':', 1)),
           'duration', nullif(split_part(d, ':', 2), ''))) order by n), '[]')
  from unnest(p_drugs) with ordinality as x (d, n)
$$;
create function pg_temp.diags(p_codes text[]) returns jsonb language sql security definer as $$
  select coalesce(jsonb_agg(case when c like '=%' then jsonb_build_object('free_text', substr(c, 2))
                                 else jsonb_build_object('diagnosis_id', (select g.id from public.diagnoses g where g.code = c)) end), '[]')
  from unnest(p_codes) c
$$;
create function pg_temp.chk(p_last_name text, p_drugs text[], p_diags text[] default '{}', p_cares jsonb default '[]')
returns jsonb language sql as $$
  select public.check_prescription((pg_temp.cons(p_last_name)).id, pg_temp.items(p_drugs), p_cares, pg_temp.diags(p_diags))
$$;
-- « 1 INTERACTION STRONG » : ligne, type, niveau.
create function pg_temp.al(p_last_name text, p_drugs text[], p_diags text[] default '{}', p_cares jsonb default '[]')
returns text language sql as $$
  select coalesce(string_agg(distinct concat_ws(' ', case when a ->> 'kind' = 'CARE' then 'soin' end, a ->> 'index', a ->> 'type', a ->> 'severity'), ', '), '')
  from jsonb_array_elements(pg_temp.chk(p_last_name, p_drugs, p_diags, p_cares) -> 'alerts') a
$$;
create function pg_temp.save(p_last_name text, p_drugs text[], p_cares jsonb default '[]') returns public.consultations language sql as $$
  select public.save_consultation_draft((pg_temp.cons(p_last_name)).id, (pg_temp.cons(p_last_name)).updated_at, p_reason => 'Fièvre',
    p_diagnoses => '[{"free_text": "Paludisme", "diagnosis_type": "PRIMARY"}]', p_items => pg_temp.items(p_drugs), p_cares => p_cares)
$$;
create function pg_temp.sign(p_last_name text, p_reason text default null, p_fingerprint text default null)
returns public.consultations language sql as $$
  select public.sign_consultation((pg_temp.cons(p_last_name)).id, (pg_temp.cons(p_last_name)).updated_at, null, p_reason, p_fingerprint)
$$;
create function pg_temp.hint(p_sql text) returns text language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  return 'aucune erreur';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return v_hint;
end;
$$;
create function pg_temp.rules(p_last_name text, p_drugs text[], p_diags text[] default '{}', p_cares jsonb default '[]') returns text language sql as $$
  select coalesce(string_agg(distinct a ->> 'message', E'\n'), '') from jsonb_array_elements(pg_temp.chk(p_last_name, p_drugs, p_diags, p_cares) -> 'alerts') a
$$;
create function pg_temp.finish(p_last_name text) returns void language sql as $$
  select public.complete_ticket(t.id) from public.queue_tickets t where t.patient_id = pg_temp.pid(p_last_name) and t.status = 'IN_SERVICE'
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Les règles elles-mêmes
select is((select count(*)::integer from public.medication_safety_rules r, unnest(r.atc_a || coalesce(r.atc_b, '{}')) x
           where x !~ '^[A-Z]([0-9]{2}([A-Z]([A-Z]([0-9]{2})?)?)?)?$'), 0, 'tous les codes ATC des règles sont bien formés');
select is((select count(*)::integer from public.medication_safety_rules r, unnest(r.icd) x where x !~ '^[A-Z][0-9]{2}(\.[0-9])?$'), 0,
          'tous les codes CIM-10 des règles sont bien formés');
select is((select count(*)::integer from public.medication_safety_rules r, unnest(r.terms) x where x <> ltrim(app.words(x)) and x <> btrim(app.words(x))), 0,
          'les mots des règles sont en minuscules, sans accents');
select is((select count(*)::integer from public.medication_known_names k where ' ' || k.term || ' ' <> app.words(k.term) or k.atc_code !~ '^[A-Z][0-9]{2}[A-Z]{2}[0-9]{2}$'), 0,
          'les noms connus sont comparables');
select is(app.duration_days('3 mois'), 90, 'durée : mois');
select is(app.duration_days('10 Jours'), 10, 'durée : jours');
select is(app.duration_days('2 semaines'), 14, 'durée : semaines');
select is(app.duration_days('à vie'), 730, 'durée : à vie');
select is(app.duration_days('2 années'), 730, 'durée : années');
select is(app.duration_days(null), 30, 'durée inconnue : 30 jours');

select is((select count(*)::integer from public.roles r
           where exists (select 1 from public.role_permissions x join public.permissions p on p.id = x.permission_id where x.role_id = r.id and p.code = 'consultation.create')
             and (select count(*) from public.role_permissions x join public.permissions p on p.id = x.permission_id
                  where x.role_id = r.id and p.code in ('patient.view_medical', 'maternity.view', 'consultation.view')) < 3), 0,
          'qui rédige une consultation lit déjà les allergies, les traitements et la grossesse que les alertes citent');

set local role authenticated;
select pg_temp.arrive('DOSSOU');

-- Sans rien au dossier
select is(pg_temp.al('DOSSOU', '{PARA-500}'), '', 'paracétamol seul : aucune alerte');
select is(pg_temp.al('DOSSOU', '{}'), '', 'ordonnance vide : aucune alerte');
select is(pg_temp.al('DOSSOU', '{"=Tisane du marché"}'), '1 UNKNOWN UNKNOWN', 'médicament inconnu : dit non vérifié');

-- Associations
select is(pg_temp.al('DOSSOU', '{IBU-400,WARF-5}'), '2 INTERACTION STRONG', 'AINS et antivitamine K : alerte sur la seconde ligne');
select is(pg_temp.al('DOSSOU', '{WARF-5,=Kétoprofène 100}'), '2 INTERACTION STRONG', 'écrit en clair : reconnu');
select is(pg_temp.al('DOSSOU', '{IBU-400,=Aspirine 500 mg}'), '2 INTERACTION STRONG', 'aspirine en clair avec un AINS');
select is(pg_temp.al('DOSSOU', '{ENALA-5,SPIRO-25}'), '2 INTERACTION CAUTION', 'précaution seulement');
select is(pg_temp.al('DOSSOU', '{PARA-500,"=Doliprane 1000"}'), '2 DUPLICATE CAUTION', 'même principe actif sous un nom de marque');
select is(pg_temp.al('DOSSOU', '{PARA-500,PARA-SIR}'), '2 DUPLICATE CAUTION', 'même principe actif deux fois');
select is(pg_temp.al('DOSSOU', '{NACL-500,RL-500}'), '', 'deux solutés : pas de doublon');
select is(pg_temp.al('DOSSOU', '{DHA-PQP,QUIN-300}'), '2 INTERACTION STRONG', 'deux médicaments qui allongent le QT, dont la pipéraquine');
select is(pg_temp.al('DOSSOU', '{IBU-400}', '{}', '[{"care_type": "MEDICATION", "label": "Warfarine", "dose": "5 mg"}]'),
          'soin 1 INTERACTION STRONG', 'le plan de soins est comparé à l''ordonnance');
select is(pg_temp.al('DOSSOU', '{}', '{}', '[{"care_type": "DRESSING", "label": "Pansement"}]'), '', 'un pansement n''est pas un médicament');

-- Diagnostics du jour
select is(pg_temp.al('DOSSOU', '{PROPRA-40}', '{J45.9}'), '1 CONDITION STRONG', 'bêtabloquant et asthme posé aujourd''hui');
select is(pg_temp.al('DOSSOU', '{IBU-400}', '{"=Suspicion de dengue"}'), '1 CONDITION STRONG', 'diagnostic écrit en clair');
select is(pg_temp.al('DOSSOU', '{HCTZ-25}', '{D57.3}'), '', 'le trait drépanocytaire n''est pas la drépanocytose');

select is(pg_temp.al('DOSSOU', '{PROPRA-40}', '{"=Pas d''asthme"}'), '', 'une maladie niée ne compte pas');
select is(pg_temp.al('DOSSOU', '{"=Warfarine et ibuprofène"}'), '1 INTERACTION STRONG', 'deux médicaments écrits sur une même ligne');
select is(pg_temp.al('DOSSOU', '{INSUL-R,INSUL-NPH}'), '', 'deux insulines : habituel');
select is(pg_temp.al('DOSSOU', '{CAPTO-25,ENALA-5}'), '2 INTERACTION CAUTION', 'deux médicaments de la même classe');
select is(pg_temp.al('DOSSOU', '{IBU-400,ENALA-5,HCTZ-25}'), '2 INTERACTION CAUTION, 3 INTERACTION CAUTION', 'une seule alerte par ligne et par règle');
select is(pg_temp.al('DOSSOU', '{LOPER-2}', '{A03.9}'), '1 CONDITION STRONG', 'lopéramide et dysenterie');
select is(pg_temp.al('DOSSOU', '{METF-500}', '{N18.9}'), '1 CONDITION CAUTION', 'metformine et maladie des reins sans précision');
select is(pg_temp.al('DOSSOU', '{}', '{Z34.9}', '[{"care_type": "OTHER", "label": "Injection doxycycline 100"}]'), 'soin 1 PREGNANCY STRONG',
          'un médicament écrit dans un autre type de soin est contrôlé');
select ok(position('trop de médicaments' in pg_temp.rules('DOSSOU', '{"=ibuprofene warfarine digoxine morphine tramadol quinine diazepam"}')) > 0,
          'trop de médicaments sur une ligne : dit');

-- Dossier : allergies, antécédents, traitements
select lives_ok($$select public.add_patient_allergy(pg_temp.pid('DOSSOU'), 'Pénicilline', 'MEDICATION')$$, 'allergie notée');
select is(pg_temp.al('DOSSOU', '{AMOX-500}'), '1 ALLERGY STRONG', 'pénicilline écrite en clair : toute la famille');
select is(pg_temp.al('DOSSOU', '{CEFIX-200}'), '1 ALLERGY CAUTION', 'céphalosporine : réaction croisée');
select is(pg_temp.al('DOSSOU', '{AZITH-500}'), '', 'macrolide : permis');
select lives_ok($$select public.add_patient_allergy(pg_temp.pid('DOSSOU'), 'Fluconazole', 'MEDICATION', p_atc_code => 'J02AC01')$$, 'allergie avec code');
select is(pg_temp.al('DOSSOU', '{FLUCO-150}'), '1 ALLERGY STRONG', 'allergie à la substance même');
select lives_ok($$select public.add_patient_history_item(pg_temp.pid('DOSSOU'), 'MEDICAL', 'Ulcère gastrique ancien')$$, 'antécédent noté');
select is(pg_temp.al('DOSSOU', '{DICLO-50}'), '1 CONDITION STRONG', 'antécédent d''ulcère et AINS');
select lives_ok($$select public.add_patient_history_item(pg_temp.pid('DOSSOU'), 'MEDICAL', 'Dengue en 2012')$$, 'maladie ancienne notée');
select ok(position('Dengue' in pg_temp.rules('DOSSOU', '{IBU-400}')) = 0, 'une dengue de 2012 ne compte plus');
select lives_ok($$select public.add_patient_history_item(pg_temp.pid('DOSSOU'), 'FAMILY', 'Père épileptique')$$, 'antécédent familial noté');
select is(pg_temp.al('DOSSOU', '{TRAM-50}'), '', 'un antécédent familial n''est pas une maladie du patient');
select lives_ok($$select public.add_patient_treatment(pg_temp.pid('DOSSOU'), p_free_text => 'Warfarine 5 mg')$$, 'traitement noté');
select is(pg_temp.al('DOSSOU', '{COTRI-960}'), '1 INTERACTION STRONG', 'association avec un traitement en cours');
select is(pg_temp.al('DOSSOU', '{WARF-5}'), '1 CONDITION CAUTION', 'renouveler son traitement n''est pas un doublon');

select lives_ok($$select public.add_patient_treatment(pg_temp.pid('DOSSOU'), p_free_text => 'Gélule du tradithérapeute')$$, 'traitement inconnu noté');
select is(pg_temp.al('DOSSOU', '{PARA-500}'), '0 UNKNOWN UNKNOWN', 'traitement en cours non reconnu : dit');

-- Signature
select lives_ok($$select pg_temp.save('DOSSOU', '{AMOX-500:7 jours}')$$, 'le brouillon s''enregistre malgré l''alerte');
select is(pg_temp.hint($$select pg_temp.sign('DOSSOU')$$), 'OVERRIDE_REASON', 'signer sans raison : refusé');
select is(pg_temp.hint($$select pg_temp.sign('DOSSOU', 'Allergie non confirmée', 'autre')$$), 'OVERRIDE_REASON', 'alertes non relues : refusé');
select is(pg_temp.hint($$select pg_temp.sign('DOSSOU', '.', pg_temp.chk('DOSSOU', '{AMOX-500}') ->> 'fingerprint')$$), 'OVERRIDE_REASON', 'une raison vide de sens : refusée');
select lives_ok($$select pg_temp.sign('DOSSOU', 'Allergie non confirmée par le test', pg_temp.chk('DOSSOU', '{AMOX-500}') ->> 'fingerprint')$$,
                'signer avec la raison et les alertes lues');
select is((select override_reason from public.prescription_safety_checks where consultation_id = (pg_temp.cons('DOSSOU')).id),
          'Allergie non confirmée par le test', 'la raison est gardée');
select is((select alerts -> 0 ->> 'type' from public.prescription_safety_checks where consultation_id = (pg_temp.cons('DOSSOU')).id),
          'ALLERGY', 'les alertes sont gardées');
select throws_ok($$select pg_temp.chk('DOSSOU', '{AMOX-500}')$$, '22023', null, 'une consultation signée ne se contrôle plus');
select throws_ok($$insert into public.prescription_safety_checks (organization_id) values (gen_random_uuid())$$, '42501', null, 'pas d''écriture directe');
reset role;
select throws_ok($$update public.prescription_safety_checks set override_reason = 'x'$$, '22023', null, 'un contrôle ne se modifie pas');
select is((select count(*)::integer from public.domain_events where payload::text ilike '%allergie%'), 0, 'rien de clinique dans les événements');
set local role authenticated;

-- L'ordonnance signée court encore
select pg_temp.finish('DOSSOU');
select pg_temp.arrive('DOSSOU');
select is(pg_temp.al('DOSSOU', '{AMOXCLAV}'), '0 UNKNOWN UNKNOWN, 1 ALLERGY STRONG, 1 DUPLICATE CAUTION', 'déjà prescrit et encore en cours');

-- Autre médecin, autres métiers
select pg_temp.login(6);
select throws_ok($$select pg_temp.chk('DOSSOU', '{AMOX-500}')$$, '42501', null, 'un confrère ne contrôle pas le brouillon d''un autre');
select pg_temp.login(16);
select is((select count(*)::integer from public.prescription_safety_checks), 0, 'l''infirmier ne lit pas les alertes (il ne lit pas les grossesses)');
select pg_temp.login(4);
select is((select count(*)::integer from public.prescription_safety_checks), 0, 'la caisse ne lit pas les contrôles');
select throws_ok($$select pg_temp.chk('DOSSOU', '{AMOX-500}')$$, '42501', null, 'la caisse ne contrôle pas une ordonnance');
select pg_temp.login(5);
select lives_ok($$select pg_temp.save('DOSSOU', '{PARA-500}')$$, 'ordonnance sans alerte');
select lives_ok($$select pg_temp.sign('DOSSOU')$$, 'sans alerte forte, la signature ne demande rien');
select pg_temp.finish('DOSSOU');

-- Âge
select pg_temp.arrive('KPADONOU');
select is(pg_temp.al('KPADONOU', '{DOXY-100}'), '1 AGE STRONG', 'cycline avant 8 ans');
select pg_temp.save('KPADONOU', '{}');
select pg_temp.sign('KPADONOU');
select pg_temp.finish('KPADONOU');

-- Femme en âge d'avoir des enfants, puis grossesse
select pg_temp.arrive('AGOSSOU');
select is(pg_temp.al('AGOSSOU', '{VALP-500}'), '1 CHILDBEARING STRONG', 'valproate sans grossesse connue');
select is(pg_temp.al('AGOSSOU', '{IBU-400}'), '', 'anti-inflammatoire sans grossesse : permis');
select is(pg_temp.al('AGOSSOU', '{IBU-400}', '{Z34.9}'), '1 PREGNANCY STRONG', 'grossesse posée aujourd''hui, terme inconnu : le plus prudent');
select is(pg_temp.al('AGOSSOU', '{IBU-400}', '{"=Grossesse de 3 mois"}'), '1 PREGNANCY STRONG', 'grossesse écrite en clair');
select is(pg_temp.al('AGOSSOU', '{SP-500}', '{Z34.9}'), '1 PREGNANCY CAUTION', 'terme inconnu : vérifier le 1er trimestre, sans bloquer');
select pg_temp.login(8);
select public.register_pregnancy(pg_temp.pid('AGOSSOU'), pg_temp.fac(), current_date - 70, null, 1, 0);
select pg_temp.login(5);
select is(pg_temp.al('AGOSSOU', '{IBU-400}'), '1 PREGNANCY CAUTION', '10 semaines : précaution');
select is(pg_temp.al('AGOSSOU', '{SP-500}'), '1 PREGNANCY STRONG', 'sulfadoxine-pyriméthamine au 1er trimestre');
reset role;
update public.pregnancies set lmp_date = current_date - 154, expected_due_date = current_date + 98 where patient_id = pg_temp.pid('AGOSSOU');
set local role authenticated;
select is(pg_temp.al('AGOSSOU', '{IBU-400}'), '1 PREGNANCY STRONG', 'le terme corrigé par l''échographie l''emporte (26 semaines)');
select is(pg_temp.al('AGOSSOU', '{ACT-AL,PARA-500}'), '', 'traitement recommandé : aucune alerte');

select * from finish();
rollback;
