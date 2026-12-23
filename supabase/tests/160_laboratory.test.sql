-- Laboratoire : catalogue, demande d'examens, encaissement à la caisse (tarif assuré, dispense),
-- prélèvements (payé ou urgent), saisie, validation, correction, refus de prélèvement,
-- annulation, « vu », droits de lecture des résultats non validés, verrous en base.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(127);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.tid(p_code text) returns uuid language sql security definer as $$
  select id from public.lab_tests where code = p_code
$$;
create function pg_temp.par(p_test text, p_code text) returns uuid language sql security definer as $$
  select p.id from public.lab_test_parameters p join public.lab_tests t on t.id = p.lab_test_id
  where t.code = p_test and p.code = p_code
$$;
-- Version d'un paramètre (pour set_lab_reference_ranges).
create function pg_temp.pver(p_test text, p_code text) returns timestamptz language sql security definer as $$
  select p.updated_at from public.lab_test_parameters p where p.id = pg_temp.par(p_test, p_code)
$$;
-- Dernière demande du patient (lue sans RLS).
create function pg_temp.ord(p_last_name text) returns public.lab_orders language sql security definer as $$
  select o.* from public.lab_orders o where o.patient_id = pg_temp.pid(p_last_name)
  order by o.created_at desc, o.order_number desc limit 1
$$;
create function pg_temp.item(p_last_name text, p_test text) returns public.lab_order_items
language sql security definer as $$
  select i.* from public.lab_order_items i
  where i.lab_order_id = (pg_temp.ord(p_last_name)).id and i.lab_test_id = pg_temp.tid(p_test)
$$;
create function pg_temp.flag(p_last_name text, p_test text, p_param text, p_version int default 1) returns text
language sql security definer as $$
  select r.flag::text from public.lab_results r
  where r.lab_order_item_id = (pg_temp.item(p_last_name, p_test)).id and r.parameter_id = pg_temp.par(p_test, p_param)
    and r.version = p_version
$$;
create function pg_temp.v(p_test text, p_param text, p_value text) returns jsonb language sql as $$
  select jsonb_build_object('parameter_id', pg_temp.par(p_test, p_param), 'value', p_value)
$$;
create function pg_temp.mid(p_code text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p_code
$$;
create function pg_temp.register() returns uuid language sql security definer as $$
  select id from public.cash_registers where code = 'CAISSE-1'
$$;
create function pg_temp.inv(p_last_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.lab_order_id = (pg_temp.ord(p_last_name)).id and i.status <> 'CANCELLED'
$$;
create function pg_temp.to_bill() returns text[] language sql as $$
  select coalesce(array_agg(t.patient_number::text order by t.ord), '{}')
  from (select b.patient_number, row_number() over () as ord
        from public.lab_orders_to_bill('00000000-0000-4000-8000-000000000101') b) t
$$;
create function pg_temp.pnum(p_last_name text) returns text language sql security definer as $$
  select patient_number::text from public.patients where last_name = p_last_name
$$;
create function pg_temp.full_nfs(p_hb text) returns jsonb language sql as $$
  select jsonb_agg(pg_temp.v('NFS', v.code, v.val))
  from (values ('HB', p_hb), ('HT', '40'), ('GR', '4.6'), ('VGM', '88'), ('TCMH', '29'), ('CCMH', '33'),
               ('GB', '7.2'), ('NEUT', '60'), ('LYMPH', '30'), ('MONO', '6'), ('EOS', '3'), ('PLQ', '250'))
    as v (code, val)
$$;
create function pg_temp.seen(p_last_name text) returns jsonb language sql security definer as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status, 'version', i.version)), '[]')
  from public.lab_order_items i where i.lab_order_id = (pg_temp.ord(p_last_name)).id and i.status in ('VALIDATED', 'NOT_DONE')
$$;
create function pg_temp.ev_count(p_type text, p_id uuid) returns int language sql security definer as $$
  select count(*)::int from public.domain_events where event_type = p_type and entity_id = p_id
$$;
grant execute on function pg_temp.seen(text), pg_temp.ev_count(text, uuid) to authenticated;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.tid(text), pg_temp.par(text, text), pg_temp.pver(text, text),
  pg_temp.ord(text), pg_temp.item(text, text), pg_temp.flag(text, text, text, int), pg_temp.v(text, text, text),
  pg_temp.mid(text), pg_temp.register(), pg_temp.inv(text), pg_temp.to_bill(), pg_temp.pnum(text),
  pg_temp.full_nfs(text) to authenticated;

-- Catalogue et rôles -----------------------------------------------------------------
select is((select count(*)::int from public.lab_tests where is_active), 25, '25 examens de démonstration');
select is((select count(*)::int from public.lab_tests t join public.service_catalog c on c.id = t.service_catalog_id
           where c.category = 'LABORATORY'), 25, 'chaque examen a son prix dans la catégorie Laboratoire');
select is_empty($$select t.code from public.lab_tests t
                  where not exists (select 1 from public.lab_test_parameters p where p.lab_test_id = t.id)$$,
                'chaque examen a au moins un paramètre');
select ok((select is_active from public.roles where code = 'LABORANTIN'), 'le rôle laborantin est actif');
select is((select count(*)::int from public.roles where is_active), 19, '19 rôles actifs (radiologie ajoutée)');

-- Données de préparation : une consultation pour DOSSOU, un patient décédé.
insert into public.encounters (id, organization_id, facility_id, patient_id, encounter_number, arrival_date, daily_number)
values ('e0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000101', pg_temp.pid('DOSSOU'), 'VIS-TEST-1', current_date, 900);
insert into public.consultations (id, organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id)
values ('c0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000101', pg_temp.pid('DOSSOU'), 'e0000000-0000-4000-8000-000000000001',
        'CON-TEST-1', '00000000-0000-4000-8000-000000001005');
insert into public.service_catalog (organization_id, code, name, category, unit_price)
values ('00000000-0000-4000-8000-000000000001', 'LAB-NOUV', 'Nouvel examen', 'LABORATORY', 100);
insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date, status)
values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'DÉCÉDÉ', 'Test', 'M',
        '1970-01-01', 'DECEASED');

set local role authenticated;

-- Demande d'examens ------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.request_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                   array[pg_temp.tid('GLY')])$$,
                 '42501', 'Vous n''avez pas le droit de demander des examens dans cet établissement.',
                 'le caissier ne demande pas d''examens');

select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.request_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                   array[]::uuid[])$$,
                 '22023', 'Choisissez au moins un examen.', 'au moins un examen');
select throws_ok($$select public.request_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                   array[pg_temp.tid('GLY'), pg_temp.tid('GLY')])$$,
                 '22023', 'Chaque examen ne se demande qu''une fois.', 'pas deux fois le même examen');
select throws_ok($$select public.request_lab_order(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                                   array[pg_temp.tid('GLY')], 'ROUTINE', null,
                                                   'c0000000-0000-4000-8000-000000000001')$$,
                 '22023', 'Cette consultation ne correspond pas à ce patient.', 'consultation d''un autre patient');
select throws_ok($$select public.request_lab_order(pg_temp.pid('DÉCÉDÉ'), '00000000-0000-4000-8000-000000000101',
                                                   array[pg_temp.tid('GLY')])$$,
                 '22023', 'Ce patient est enregistré comme décédé : pas de nouvelle demande d''examens.',
                 'pas de demande pour un patient décédé');
select throws_ok($$select public.request_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                   array[pg_temp.tid('GLY')], 'ASAP')$$,
                 '22023', 'Priorité : normale ou urgente.', 'priorité invalide');
select lives_ok($$select public.request_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                  array[pg_temp.tid('NFS'), pg_temp.tid('GLY')], 'ROUTINE',
                                                  'Asthénie, pâleur', 'c0000000-0000-4000-8000-000000000001',
                                                  p_request_id => 'a0000000-0000-4000-8000-000000000001')$$,
                'le médecin demande NFS et glycémie pendant la consultation');
select matches((pg_temp.ord('DOSSOU')).order_number::text, '^LAB-[0-9]{4}-[0-9]+$', 'numéro LAB attribué');
select is((pg_temp.ord('DOSSOU')).encounter_id, 'e0000000-0000-4000-8000-000000000001'::uuid,
          'la venue de la consultation est reprise');
select is((select array_agg(status::text) from public.lab_order_items where lab_order_id = (pg_temp.ord('DOSSOU')).id),
          array['PENDING', 'PENDING'], 'deux examens en attente');
select is((public.request_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                    array[pg_temp.tid('NFS'), pg_temp.tid('GLY')],
                                    p_request_id => 'a0000000-0000-4000-8000-000000000001')).id,
          (pg_temp.ord('DOSSOU')).id, 'double clic : même demande');
select is((select count(*)::int from public.lab_orders), 1, 'une seule demande enregistrée');
select is((select payload from public.domain_events where event_type = 'lab.order_requested'), '{}'::jsonb,
          'l''événement ne porte aucune donnée médicale');

select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.request_lab_order(pg_temp.pid('HOUNSOU'), '00000000-0000-4000-8000-000000000101',
                                                  array[pg_temp.tid('BHCG'), pg_temp.tid('NFS'), pg_temp.tid('VIH')])$$,
                'la sage-femme demande un bilan pour HOUNSOU (assurée)');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select public.request_lab_order(pg_temp.pid('KPADONOU'), '00000000-0000-4000-8000-000000000101',
                                                  array[pg_temp.tid('GE'), pg_temp.tid('NFS')], 'URGENT',
                                                  'Fièvre 40 °C, convulsions')$$,
                'demande urgente pour KPADONOU (enfant)');
select lives_ok($$select public.request_lab_order(pg_temp.pid('ADJOVI'), '00000000-0000-4000-8000-000000000101',
                                                  array[pg_temp.tid('CRP')])$$, 'demande normale pour ADJOVI');

-- Lecture ------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is_empty($$select 1 from public.lab_orders$$, 'le caissier ne lit pas les demandes d''examens');
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select throws_ok($$select public.lab_worklist('00000000-0000-4000-8000-000000000101')$$, '42501',
                 'Vous n''avez pas accès au laboratoire de cet établissement.',
                 'l''aide-soignant n''a pas la liste du laboratoire');

-- Caisse -------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.to_bill(), array[pg_temp.pnum('KPADONOU'), pg_temp.pnum('DOSSOU'), pg_temp.pnum('HOUNSOU'),
                                   pg_temp.pnum('ADJOVI')],
          'à encaisser : l''urgence d''abord, puis par heure de demande');
select is((select jsonb_array_length(b.items) from public.lab_orders_to_bill('00000000-0000-4000-8000-000000000101') b
           where b.patient_number = pg_temp.pnum('HOUNSOU')), 3, 'le caissier voit les trois examens et leur prix');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$, 'session de caisse ouverte');
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('service_id', (select id from public.service_catalog where code = 'LAB-GLY'))),
      pg_temp.mid('CASH'), null, 1500)$$,
  '22023', 'Un examen de laboratoire se facture depuis sa demande (liste « Examens à encaisser » de la caisse).',
  'un examen ne se facture pas à la main');
select lives_ok($$select public.bill_lab_order((pg_temp.ord('DOSSOU')).id, pg_temp.mid('CASH'), 6000, null, 5500,
                                               'b0000000-0000-4000-8000-000000000001')$$,
                'le caissier encaisse les examens de DOSSOU');
select is((pg_temp.inv('DOSSOU')).status::text, 'PAID', 'facture payée');
select is((pg_temp.inv('DOSSOU')).patient_amount, 5500, 'carte expirée : DOSSOU paie le tarif plein');
select is((pg_temp.inv('DOSSOU')).encounter_id, null::uuid, 'la facture n''est rattachée à aucune venue');
select is((select count(*)::int from public.invoice_items where invoice_id = (pg_temp.inv('DOSSOU')).id), 2,
          'une ligne par examen');
select throws_like($$select public.bill_lab_order((pg_temp.ord('DOSSOU')).id, pg_temp.mid('CASH'), 5500)$$,
                   'Ces examens sont déjà facturés (%).', 'pas de deuxième facture');
select lives_ok($$select public.bill_lab_order((pg_temp.ord('HOUNSOU')).id, pg_temp.mid('CASH'), 3000, null, 10000,
                                               null, 3000)$$,
                'HOUNSOU (assurée à 70 % pour le laboratoire) paie sa part');
select is((pg_temp.inv('HOUNSOU')).insurer_amount, 7000, 'part de l''assureur : 70 %');
select lives_ok($$select public.request_lab_order_waiver((pg_temp.ord('KPADONOU')).id, 'EMERGENCY',
                                                         'Urgence, famille absente', 5500)$$,
                'dispense demandée pour l''urgence de KPADONOU');
select is(pg_temp.to_bill(), array[pg_temp.pnum('ADJOVI')], 'il ne reste que la demande d''ADJOVI à encaisser');

-- Prélèvements -------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.collect_lab_samples((pg_temp.ord('DOSSOU')).id, '[{"sample_type":"BLOOD_EDTA"}]')$$,
                 '42501', 'Vous n''avez pas le droit d''enregistrer un prélèvement.', 'le médecin ne prélève pas ici');
select is(public.lab_order_billing((pg_temp.ord('KPADONOU')).id) ->> 'status', 'WAIVER_PENDING',
          'le médecin voit que la dispense attend une décision');

select pg_temp.login('00000000-0000-4000-8000-000000001014');
select throws_ok($$select public.collect_lab_samples((pg_temp.ord('ADJOVI')).id, '[{"sample_type":"BLOOD_DRY"}]')$$,
                 '22023', 'Ces examens ne sont pas encore payés : le patient passe d''abord à la caisse.',
                 'demande normale non payée : pas de prélèvement');
select lives_ok($$select public.collect_lab_samples((pg_temp.ord('KPADONOU')).id,
                                                    '[{"sample_type":"CAPILLARY"},{"sample_type":"BLOOD_EDTA"}]')$$,
                'urgence : prélevée avant paiement');
select throws_ok($$select public.collect_lab_samples((pg_temp.ord('DOSSOU')).id, '[{"sample_type":"URINE"}]')$$,
                 '22023', 'Aucun examen de cette demande n''attend ce type de prélèvement.', 'tube inutile refusé');
select throws_ok($$select public.collect_lab_samples((pg_temp.ord('DOSSOU')).id,
                                                     '[{"sample_type":"BLOOD_EDTA"},{"sample_type":"BLOOD_EDTA"}]')$$,
                 '22023', 'Un seul prélèvement par type de tube.', 'un prélèvement par type de tube');
select throws_ok($$select public.collect_lab_samples((pg_temp.ord('DOSSOU')).id,
                     jsonb_build_array(jsonb_build_object('sample_type', 'BLOOD_EDTA',
                                                          'collected_at', now() + interval '1 hour')))$$,
                 '22023', 'Prélèvement : l''heure ne peut pas être dans le futur.', 'heure future refusée');
select lives_ok($$select public.collect_lab_samples((pg_temp.ord('DOSSOU')).id,
                                                    '[{"sample_type":"BLOOD_EDTA"},{"sample_type":"BLOOD_FLUORIDE"}]')$$,
                'DOSSOU : tube violet et tube gris');
select is((select count(*)::int from public.lab_samples where lab_order_id = (pg_temp.ord('DOSSOU')).id
             and sample_number like 'PRL-%'), 2, 'deux prélèvements numérotés PRL');
select is((pg_temp.ord('DOSSOU')).status::text, 'IN_PROGRESS', 'demande en analyse');
select is((pg_temp.item('DOSSOU', 'GLY')).status::text, 'COLLECTED', 'glycémie prélevée');

-- Saisie et validation -----------------------------------------------------------------
select throws_ok($$select public.enter_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                     jsonb_build_array(pg_temp.v('GLY', 'GLY', '0,95')), null, now() - interval '1 day')$$,
                 '40001', 'Cet examen a été modifié entre-temps. Rechargez-le.', 'saisie sur une version périmée');
select throws_ok($$select public.enter_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                     jsonb_build_array(pg_temp.v('GLY', 'GLY', 'beaucoup')), null, (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$,
                 '22023', '« Glycémie » : saisissez un nombre.', 'valeur non numérique refusée');
select throws_ok($$select public.enter_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                     jsonb_build_array(pg_temp.v('GLY', 'GLY', '0.955')), null, (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$,
                 '22023', '« Glycémie » : 2 décimale(s) au plus.', 'trop de décimales');
select throws_ok($$select public.enter_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                     jsonb_build_array(pg_temp.v('NFS', 'HB', '12')), null, (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$,
                 '22023', 'Ce paramètre ne fait pas partie de cet examen.', 'paramètre d''un autre examen');
select lives_ok($$select public.enter_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                    jsonb_build_array(pg_temp.v('GLY', 'GLY', '0,95')), null, (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$,
                'glycémie saisie (virgule acceptée)');
select is(pg_temp.flag('DOSSOU', 'GLY', 'GLY'), 'NORMAL', '0,95 g/L : normal');
select lives_ok($$select public.enter_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                    jsonb_build_array(pg_temp.v('GLY', 'GLY', '1.32')), 'À jeun confirmé',
                    (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$,
                'glycémie ressaisie avant validation');
select is(pg_temp.flag('DOSSOU', 'GLY', 'GLY'), 'HIGH', '1,32 g/L : haut');
select is((select count(*)::int from public.lab_results
           where lab_order_item_id = (pg_temp.item('DOSSOU', 'GLY')).id), 1, 'la ressaisie remplace la valeur');
select lives_ok($$select public.enter_lab_results((pg_temp.item('DOSSOU', 'NFS')).id,
                    jsonb_build_array(pg_temp.v('NFS', 'HB', '9.5')), 'Anémie à contrôler', (pg_temp.item('DOSSOU', 'NFS')).updated_at)$$,
                'NFS saisie en partie, avec un commentaire');
select is(pg_temp.flag('DOSSOU', 'NFS', 'HB'), 'LOW', 'homme adulte, Hb 9,5 g/dL : bas');
select is((select reference_low from public.lab_results
           where lab_order_item_id = (pg_temp.item('DOSSOU', 'NFS')).id), 13.0::numeric,
          'la norme de l''homme adulte est recopiée');
select throws_like($$select public.validate_lab_results((pg_temp.item('DOSSOU', 'NFS')).id,
                                                        (pg_temp.item('DOSSOU', 'NFS')).updated_at)$$,
                   'Résultats incomplets : Hématocrite, %', 'pas de validation d''une NFS incomplète');

select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is_empty($$select 1 from public.lab_results$$, 'le médecin ne voit pas les résultats non validés');
select is_empty($$select 1 from public.lab_result_notes$$, 'ni le commentaire d''un résultat non validé');
select throws_ok($$select public.validate_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                                                      (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$,
                 '42501', 'Vous n''avez pas le droit de valider des résultats.', 'le médecin ne valide pas');

select pg_temp.login('00000000-0000-4000-8000-000000001014');
select lives_ok($$select public.validate_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                                                     (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$,
                'le laborantin valide la glycémie (sa propre saisie)');
select is((pg_temp.ord('DOSSOU')).status::text, 'PARTIAL', 'demande : résultats partiels');
select throws_ok($$select public.enter_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                     jsonb_build_array(pg_temp.v('GLY', 'GLY', '1.00')), null, (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$,
                 '22023', 'Cet examen est déjà validé : faites une correction.', 'un résultat validé ne se ressaisit pas');
select lives_ok($$select public.enter_lab_results((pg_temp.item('DOSSOU', 'NFS')).id, pg_temp.full_nfs('9.5'), 'Anémie à contrôler',
                                                  (pg_temp.item('DOSSOU', 'NFS')).updated_at),
                         public.validate_lab_results((pg_temp.item('DOSSOU', 'NFS')).id,
                                                     (pg_temp.item('DOSSOU', 'NFS')).updated_at)$$,
                'NFS complète saisie et validée');
select is((pg_temp.ord('DOSSOU')).status::text, 'COMPLETED', 'tous les examens validés : résultats disponibles');
select ok((pg_temp.ord('DOSSOU')).completed_at is not null, 'heure de fin notée');

select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select count(*)::int from public.lab_results r join public.lab_order_items i on i.id = r.lab_order_item_id
           where i.lab_order_id = (pg_temp.ord('DOSSOU')).id), 13, 'le médecin voit les 13 valeurs validées');
select is((select comment::text from public.lab_result_notes
           where lab_order_item_id = (pg_temp.item('DOSSOU', 'NFS')).id), 'Anémie à contrôler',
          'commentaire lisible une fois validé');
select throws_ok($$select public.mark_lab_results_seen((pg_temp.ord('HOUNSOU')).id, '[]')$$, '22023',
                 'Aucun résultat validé pour cette demande.', 'rien à marquer vu sans résultat validé');
select throws_ok($$select public.mark_lab_results_seen((pg_temp.ord('DOSSOU')).id, '[]')$$, '40001', null,
                 'résultats rendus depuis la lecture : « vu » refusé');
select lives_ok($$select public.mark_lab_results_seen((pg_temp.ord('DOSSOU')).id, pg_temp.seen('DOSSOU'))$$, 'le médecin a vu les résultats');
select is(pg_temp.ev_count('lab.results_seen', (pg_temp.ord('DOSSOU')).id), 1, '« vu » tracé par un événement');
select is((pg_temp.ord('DOSSOU')).results_seen_by, '00000000-0000-4000-8000-000000001005'::uuid, 'vu par le médecin');

select pg_temp.login('00000000-0000-4000-8000-000000001014');
select throws_ok($$select public.reject_lab_sample((pg_temp.item('DOSSOU', 'NFS')).sample_id, 'Tube perdu')$$, '22023',
                 'Tous les examens de ce prélèvement sont déjà validés.', 'tube aux examens tous validés : pas de refus');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.mark_lab_results_seen((pg_temp.ord('DOSSOU')).id, '[]')$$, 'P0002',
                 'Cette demande d''examens est introuvable.', 'sans accès au laboratoire : demande « introuvable »');

-- Correction après validation ----------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001014');
select throws_ok($$select public.mark_lab_results_seen((pg_temp.ord('DOSSOU')).id, '[]')$$, '42501',
                 'Vous n''avez pas le droit de marquer ces résultats comme vus.', 'seul un prescripteur marque « vu »');
select throws_ok($$select public.correct_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                     jsonb_build_array(pg_temp.v('GLY', 'GLY', '1.03')), null, ' ', (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$,
                 '22023', 'Indiquez le motif de la correction.', 'correction sans motif refusée');
select lives_ok($$select public.correct_lab_results((pg_temp.item('DOSSOU', 'GLY')).id,
                    jsonb_build_array(pg_temp.v('GLY', 'GLY', '1.03')), null, 'Erreur de recopie de l''automate',
                    (pg_temp.item('DOSSOU', 'GLY')).updated_at)$$, 'glycémie corrigée');
select is((pg_temp.item('DOSSOU', 'GLY')).version, 2::smallint, 'version 2 des résultats');
select is(pg_temp.flag('DOSSOU', 'GLY', 'GLY', 2), 'NORMAL', 'nouvelle valeur normale');
select is((pg_temp.ord('DOSSOU')).results_seen_at, null::timestamptz, 'la demande redevient « non vue »');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select array_agg(r.value_numeric order by r.version) from public.lab_results r
           where r.lab_order_item_id = (pg_temp.item('DOSSOU', 'GLY')).id), array[1.32, 1.03]::numeric[],
          'le médecin lit l''ancienne et la nouvelle valeur');

-- Valeurs critiques, choix, refus de prélèvement --------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001014');
select lives_ok($$select public.enter_lab_results((pg_temp.item('KPADONOU', 'NFS')).id, pg_temp.full_nfs('5.5'), null,
                                                  (pg_temp.item('KPADONOU', 'NFS')).updated_at)$$, 'NFS de l''enfant saisie');
select is(pg_temp.flag('KPADONOU', 'NFS', 'HB'), 'CRITICAL_LOW', 'enfant, Hb 5,5 g/dL : seuil d''alerte');
select is((select reference_low from public.lab_results
           where lab_order_item_id = (pg_temp.item('KPADONOU', 'NFS')).id and parameter_id = pg_temp.par('NFS', 'HB')),
          11.0::numeric, 'la norme de l''enfant est recopiée');
select lives_ok($$select public.reject_lab_sample((pg_temp.item('KPADONOU', 'NFS')).sample_id, 'Prélèvement coagulé')$$,
                'tube violet refusé');
select is((pg_temp.item('KPADONOU', 'NFS')).status::text, 'PENDING', 'la NFS est à reprélever');
select is((select count(*)::int from public.lab_results
           where lab_order_item_id = (pg_temp.item('KPADONOU', 'NFS')).id), 0, 'les valeurs saisies sont effacées');
select is((pg_temp.item('KPADONOU', 'GE')).status::text, 'COLLECTED', 'la goutte épaisse n''est pas touchée');
select lives_ok($$select public.collect_lab_samples((pg_temp.ord('KPADONOU')).id, '[{"sample_type":"BLOOD_EDTA"}]')$$,
                'nouveau tube violet');

select lives_ok($$select public.collect_lab_samples((pg_temp.ord('HOUNSOU')).id,
                                                    '[{"sample_type":"BLOOD_DRY"},{"sample_type":"BLOOD_EDTA"}]')$$,
                'HOUNSOU prélevée (payée)');
select throws_ok($$select public.enter_lab_results((pg_temp.item('HOUNSOU', 'VIH')).id,
                     jsonb_build_array(pg_temp.v('VIH', 'RES', 'Peut-être')), null, (pg_temp.item('HOUNSOU', 'VIH')).updated_at)$$,
                 '22023', '« Résultat » : choisissez une valeur de la liste.', 'valeur hors de la liste refusée');
select lives_ok($$select public.enter_lab_results((pg_temp.item('HOUNSOU', 'VIH')).id,
                    jsonb_build_array(pg_temp.v('VIH', 'RES', 'Positif')), null, (pg_temp.item('HOUNSOU', 'VIH')).updated_at),
                         public.enter_lab_results((pg_temp.item('HOUNSOU', 'BHCG')).id,
                    jsonb_build_array(pg_temp.v('BHCG', 'RES', 'Positif')), null, (pg_temp.item('HOUNSOU', 'BHCG')).updated_at)$$,
                'sérologie et test de grossesse saisis');
select is(pg_temp.flag('HOUNSOU', 'VIH', 'RES'), 'ABNORMAL', 'VIH positif : anormal');
select is(pg_temp.flag('HOUNSOU', 'BHCG', 'RES'), null, 'grossesse positive : pas d''anomalie signalée');
select is((select is_abnormal from public.lab_results
           where lab_order_item_id = (pg_temp.item('HOUNSOU', 'BHCG')).id), null::boolean,
          'sans norme, l''anomalie est « inconnue », pas « normale »');
select throws_ok($$select public.mark_lab_item_not_done((pg_temp.item('HOUNSOU', 'NFS')).id, '')$$, '22023',
                 'Indiquez pourquoi l''examen n''a pas été réalisé.', 'non réalisé : motif obligatoire');
select lives_ok($$select public.mark_lab_item_not_done((pg_temp.item('HOUNSOU', 'NFS')).id, 'Automate en panne')$$,
                'NFS notée non réalisée');
select lives_ok($$select public.validate_lab_results((pg_temp.item('HOUNSOU', 'VIH')).id,
                                                     (pg_temp.item('HOUNSOU', 'VIH')).updated_at),
                         public.validate_lab_results((pg_temp.item('HOUNSOU', 'BHCG')).id,
                                                     (pg_temp.item('HOUNSOU', 'BHCG')).updated_at)$$,
                'les deux autres examens validés');
select is((pg_temp.ord('HOUNSOU')).status::text, 'COMPLETED', 'la demande se termine sans l''examen non réalisé');

-- Liste de travail ----------------------------------------------------------------------
select is((select array_agg(w.patient_number::text order by w.ord)
           from (select l.patient_number, row_number() over () as ord
                 from public.lab_worklist('00000000-0000-4000-8000-000000000101') l) w),
          array[pg_temp.pnum('KPADONOU'), pg_temp.pnum('DOSSOU'), pg_temp.pnum('HOUNSOU'), pg_temp.pnum('ADJOVI')],
          'liste de travail : urgence d''abord');
select is((select l.can_collect from public.lab_worklist('00000000-0000-4000-8000-000000000101') l
           where l.patient_number = pg_temp.pnum('ADJOVI')), false, 'ADJOVI non payée : pas encore à prélever');
select is((select l.payment from public.lab_worklist('00000000-0000-4000-8000-000000000101') l
           where l.patient_number = pg_temp.pnum('HOUNSOU')), 'PAID', 'HOUNSOU : payé');

-- Annulation ----------------------------------------------------------------------------
select throws_ok($$select public.cancel_lab_order((pg_temp.ord('DOSSOU')).id, 'Erreur')$$, '22023',
                 'Un prélèvement a déjà été fait : la demande ne s''annule plus.', 'demande prélevée : pas d''annulation');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.cancel_lab_order((pg_temp.ord('ADJOVI')).id, '')$$, '22023',
                 'Indiquez le motif de l''annulation.', 'motif obligatoire');
select lives_ok($$select public.cancel_lab_order((pg_temp.ord('ADJOVI')).id, 'Examen déjà fait la veille ailleurs')$$,
                'le médecin annule la demande non payée');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select throws_ok($$select public.bill_lab_order((pg_temp.ord('ADJOVI')).id, pg_temp.mid('CASH'), 4000)$$, '22023',
                 'Cette demande d''examens a été annulée : rien à facturer.', 'demande annulée : rien à encaisser');
select is(pg_temp.to_bill(), '{}'::text[], 'plus rien à encaisser');

-- Catalogue -----------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.set_lab_reference_ranges(pg_temp.par('GLY', 'GLY'), '[]', pg_temp.pver('GLY', 'GLY'))$$, '42501',
                 'Vous n''avez pas le droit de gérer le catalogue du laboratoire.', 'le médecin ne gère pas les normes');
select pg_temp.login('00000000-0000-4000-8000-000000001014');
select throws_ok($$select public.set_lab_reference_ranges(pg_temp.par('GLY', 'GLY'),
                     '[{"low":0.7,"high":1.1},{"age_min_days":5479,"low":0.7,"high":1.26}]', pg_temp.pver('GLY', 'GLY'))$$, '22023',
                 'Deux tranches d''âge se chevauchent pour le même sexe.', 'tranches qui se chevauchent refusées');
select throws_ok($$select public.set_lab_reference_ranges(pg_temp.par('VIH', 'RES'), '[{"low":0,"high":1}]', pg_temp.pver('VIH', 'RES'))$$, '22023',
                 'Les valeurs de référence ne concernent qu''un paramètre numérique.', 'pas de norme pour un choix');
select lives_ok($$select public.set_lab_reference_ranges(pg_temp.par('GLY', 'GLY'),
                    '[{"age_max_days":5479,"low":0.6,"high":1.0},{"age_min_days":5479,"low":0.7,"high":1.1,"critical_low":0.4}]', pg_temp.pver('GLY', 'GLY'))$$,
                'le laborantin change les normes de la glycémie');
select is(pg_temp.flag('DOSSOU', 'GLY', 'GLY', 2), 'NORMAL', 'un ancien résultat ne change pas');
select throws_ok($$select public.set_lab_reference_ranges(pg_temp.par('GLY', 'GLY'), '[{"high":6,"critical_low":10}]', pg_temp.pver('GLY', 'GLY'))$$,
                 '22023', 'Valeurs de référence invalides : bornes (min ≤ max, seuils critiques au-delà), âges en jours.',
                 'seuil d''alerte incohérent refusé');
select throws_ok($$select public.set_lab_reference_ranges(pg_temp.par('GLY', 'GLY'), '[{"low":0.7,"high":1.1}]',
                     '2000-01-01'::timestamptz)$$, '40001', 'Ce paramètre a été modifié entre-temps. Rechargez-le.',
                 'valeurs de référence : version périmée refusée');
select throws_ok($$select public.save_lab_test(t.id, (select id from public.service_catalog where code = 'LAB-NOUV'),
                                               t.code, t.name, t.section, t.sample_type, t.turnaround_minutes,
                                               t.display_order, true, t.updated_at)
                   from public.lab_tests t where t.code = 'GLY'$$, '42501',
                 'Seule la direction financière peut changer l''acte (le prix) relié à un examen.',
                 'le laborantin ne change pas le prix d''un examen');
select lives_ok($$select public.save_lab_test(null, (select id from public.service_catalog where code = 'LAB-NOUV'),
                                              'NOUV', 'Nouvel examen', 'OTHER', 'BLOOD_DRY')$$,
                'le laborantin crée un examen sur un acte préparé par la finance');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.request_lab_order(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                   array[pg_temp.tid('NOUV')])$$, '22023',
                 'L''examen « Nouvel examen » n''a pas encore de paramètre de résultat : prévenez le laboratoire.',
                 'un examen sans paramètre ne se demande pas');
select pg_temp.login('00000000-0000-4000-8000-000000001014');
select throws_ok($$select public.save_lab_test(null, (select id from public.service_catalog where code = 'CONS-GEN'),
                                               'TEST', 'Examen test', 'OTHER', 'OTHER')$$, '22023',
                 'Reliez l''examen à un acte de la catégorie « Laboratoire » du catalogue des prix.',
                 'un examen se relie à un acte du laboratoire');

-- Verrous en base ------------------------------------------------------------------------
select throws_ok($$delete from public.lab_results$$, '42501', null, 'personne n''efface un résultat directement');
select throws_ok($$update public.lab_orders set status = 'COMPLETED'$$, '42501', null,
                 'personne ne modifie une demande directement');
reset role;
select throws_ok($$delete from public.lab_results where lab_order_item_id = (pg_temp.item('DOSSOU', 'GLY')).id$$,
                 '22023', 'Un résultat validé ne s''efface pas : faites une correction.',
                 'même en base, un résultat validé ne s''efface pas');
select throws_ok($$update public.service_catalog set category = 'OTHER' where code = 'LAB-NFS'$$, '22023',
                 'Cet acte est le prix d''un examen de laboratoire : il reste dans la catégorie « Laboratoire ».',
                 'l''acte d''un examen reste dans la catégorie Laboratoire');

select * from finish();
rollback;
