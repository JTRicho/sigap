-- Maternité : réponses de Richo au registre (27/12).
--   n°25 : une patiente suivie sur un autre site accouche ici (le suivi passe au site de l'accouchement,
--          ses CPN restent lisibles) ;
--   n°37 : supplément par enfant en plus sur le forfait d'accouchement par voie basse ;
--   n°39 : mode d'accouchement corrigeable tant que le forfait n'est pas facturé.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(52);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name and first_name not like 'Bébé%'
$$;
create function pg_temp.preg(p_last_name text) returns public.pregnancies language sql security definer as $$
  select g.* from public.pregnancies g where g.patient_id = pg_temp.pid(p_last_name)
$$;
create function pg_temp.deliv(p_last_name text) returns public.deliveries language sql security definer as $$
  select d.* from public.deliveries d where d.patient_id = pg_temp.pid(p_last_name)
  order by d.created_at desc limit 1
$$;
create function pg_temp.did(p_last_name text) returns uuid language sql security definer as $$
  select (pg_temp.deliv(p_last_name)).id
$$;
create function pg_temp.mid(p_code text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p_code
$$;
create function pg_temp.live() returns jsonb language sql as $$
  select jsonb_build_object('born_at', now(), 'sex', 'F', 'outcome', 'LIVE_BIRTH', 'birth_weight_g', 2600,
                            'apgar_1', 8, 'apgar_5', 10)
$$;
create function pg_temp.to_bill(p_last_name text) returns record language sql as $$
  select t.service_name, t.unit_price, t.extra_babies, t.extra_service_name, t.extra_unit_price
  from public.deliveries_to_bill('00000000-0000-4000-8000-000000000101') t
  where t.patient_id = pg_temp.pid(p_last_name)
$$;
create function pg_temp.items(p_last_name text) returns text[] language sql security definer as $$
  select array_agg(c.code || ' x' || it.quantity order by c.code)::text[]
  from public.invoices i join public.invoice_items it on it.invoice_id = i.id
  join public.service_catalog c on c.id = it.service_id
  where i.delivery_id = pg_temp.did(p_last_name) and i.status <> 'CANCELLED'
$$;
create function pg_temp.addenda(p_last_name text) returns text language sql security definer as $$
  select string_agg(a.content, ' | ' order by a.created_at) from public.maternity_addenda a
  where a.document = 'DELIVERY' and a.document_id = pg_temp.did(p_last_name)
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.preg(text), pg_temp.deliv(text),
  pg_temp.did(text), pg_temp.mid(text), pg_temp.live(), pg_temp.to_bill(text), pg_temp.items(text),
  pg_temp.addenda(text) to authenticated;

-- Un second site, avec sa propre sage-femme.
insert into public.facilities (id, organization_id, code, name, facility_type)
values ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001', 'CSL-PN', 'Site test Porto-Novo',
        'CLINIC');
insert into auth.users (id, aud, role, email) values
  ('00000000-0000-4000-8000-000000009101', 'authenticated', 'authenticated', 'sf2@test.example');
insert into public.profiles (id, organization_id, default_facility_id, username, display_name)
values ('00000000-0000-4000-8000-000000009101', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000102', 'sf2', 'Sage-femme site 2');
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000009101', id, '00000000-0000-4000-8000-000000000102'
from public.roles where code = 'SAGE_FEMME';
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000102', 'DELIVERY', 'ACC-PN');

insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'DEGBO', 'Rosine', 'F', '1994-02-02'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'AZONHIHO', 'Awa', 'F', '1992-05-05'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'GNANCADJA', 'Edwige', 'F', '1997-07-07'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'HOUESSOU', 'Prisca', 'F', '1996-06-06');

set local role authenticated;

-- n°25 ---------------------------------------------------------------------------
-- Suivie au site 1 (dossier + une CPN), elle accouche au site 2.
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.register_pregnancy(pg_temp.pid('DEGBO'), '00000000-0000-4000-8000-000000000101',
                                                   current_date - 260, null, 2, 1)$$,
                'DEGBO : grossesse suivie au site 1');
select lives_ok($$select public.record_antenatal_visit((pg_temp.preg('DEGBO')).id, p_systolic_bp => 115,
                                                       p_diastolic_bp => 70)$$,
                'DEGBO : une CPN au site 1');

select pg_temp.login('00000000-0000-4000-8000-000000009101');
select is((select count(*)::int from public.pregnancies where patient_id = pg_temp.pid('DEGBO')), 0,
          'avant l''admission, la sage-femme du site 2 ne voit pas la grossesse');
select throws_ok($$select public.admit_for_delivery(pg_temp.pid('DEGBO'), '00000000-0000-4000-8000-000000000102',
                                                    p_lmp_date => current_date - 260)$$, '22023',
                 'Cette patiente a déjà un dossier de grossesse : corrigez-le depuis son dossier.',
                 'pas de second dossier de grossesse pour une patiente suivie ailleurs');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('DEGBO'), '00000000-0000-4000-8000-000000000102')$$,
                'DEGBO admise au site 2 alors que sa grossesse est suivie au site 1');
select is((pg_temp.preg('DEGBO')).facility_id, '00000000-0000-4000-8000-000000000102'::uuid,
          'le suivi de la grossesse passe au site de l''accouchement');
select is((pg_temp.preg('DEGBO')).referent_id, '00000000-0000-4000-8000-000000009101'::uuid,
          'la sage-femme qui l''admet devient la référente');
select is((select count(*)::int from public.pregnancies where patient_id = pg_temp.pid('DEGBO')), 1,
          'toujours un seul dossier de grossesse (pas de doublon)');
select is((pg_temp.deliv('DEGBO')).pregnancy_id, (pg_temp.preg('DEGBO')).id, 'l''accouchement suit la même grossesse');
select is((select count(*)::int from public.antenatal_visits where pregnancy_id = (pg_temp.preg('DEGBO')).id), 1,
          'le site 2 lit la CPN faite au site 1');
select is((select facility_id from public.antenatal_visits where pregnancy_id = (pg_temp.preg('DEGBO')).id),
          '00000000-0000-4000-8000-000000000101'::uuid, 'la CPN reste rattachée au site où elle a été faite');
select is((select count(*)::int from public.domain_events
           where event_type = 'pregnancy.transferred' and entity_id = (pg_temp.preg('DEGBO')).id
             and payload ->> 'from_facility_id' = '00000000-0000-4000-8000-000000000101'), 1,
          'le changement de site est tracé (événement)');
select lives_ok($$select public.record_delivery(pg_temp.did('DEGBO'), (pg_temp.deliv('DEGBO')).updated_at, 'VAGINAL',
                                                jsonb_build_array(pg_temp.live()), 38, p_perineum => 'INTACT')$$,
                'DEGBO accouche au site 2');

select pg_temp.login('00000000-0000-4000-8000-000000001008');
select is((select count(*)::int from public.antenatal_visits where pregnancy_id = (pg_temp.preg('DEGBO')).id), 1,
          'le site 1 garde la lecture de la CPN qu''il a faite');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('DEGBO')).id)$$, '42501', null,
                 'le site 1 n''ajoute plus de CPN à une grossesse passée au site 2');

-- Faux travail au site 2 : la grossesse retourne au site 1 et à sa référente.
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.register_pregnancy(pg_temp.pid('HOUESSOU'), '00000000-0000-4000-8000-000000000101',
                                                   current_date - 250, null, 1, 0)$$,
                'HOUESSOU : grossesse suivie au site 1');
select pg_temp.login('00000000-0000-4000-8000-000000009101');
select is((select array_agg(e.pregnancy_number || ' @ ' || e.facility_name)::text
           from public.ongoing_pregnancy_elsewhere(pg_temp.pid('HOUESSOU'), '00000000-0000-4000-8000-000000000102') e),
          (select array_agg((pg_temp.preg('HOUESSOU')).pregnancy_number || ' @ ' || name)::text from public.facilities
           where id = '00000000-0000-4000-8000-000000000101'),
          'l''écran d''admission du site 2 sait que la grossesse est suivie au site 1');
select throws_ok($$select * from public.ongoing_pregnancy_elsewhere(pg_temp.pid('HOUESSOU'), '00000000-0000-4000-8000-000000000101')$$,
                 '42501', null, 'pas pour un site où l''on n''a pas le droit d''admettre');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('HOUESSOU'), '00000000-0000-4000-8000-000000000102')$$,
                'HOUESSOU admise au site 2');
select lives_ok($$select public.cancel_delivery_admission(pg_temp.did('HOUESSOU'), 'FALSE_LABOR', 'Faux travail, retour à domicile')$$,
                'faux travail : sortie sans accouchement');
select is((pg_temp.preg('HOUESSOU')).facility_id, '00000000-0000-4000-8000-000000000101'::uuid,
          'la grossesse retourne au site qui la suivait');
select is((pg_temp.preg('HOUESSOU')).referent_id, '00000000-0000-4000-8000-000000001008'::uuid, 'avec sa référente');
select is((pg_temp.preg('HOUESSOU')).status::text, 'ONGOING', 'toujours en cours');
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUESSOU')).id, p_systolic_bp => 110, p_diastolic_bp => 70)$$,
                'le site 1 refait sa CPN suivante');

-- n°37 ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('AZONHIHO'), '00000000-0000-4000-8000-000000000101'),
                         public.admit_for_delivery(pg_temp.pid('GNANCADJA'), '00000000-0000-4000-8000-000000000101')$$,
                'AZONHIHO et GNANCADJA admises au site 1');
select lives_ok($$select public.record_delivery(pg_temp.did('AZONHIHO'), (pg_temp.deliv('AZONHIHO')).updated_at, 'VAGINAL',
                                                jsonb_build_array(pg_temp.live(), pg_temp.live(), pg_temp.live()), 36,
                                                p_perineum => 'INTACT')$$,
                'AZONHIHO : triplés par voie basse');
select lives_ok($$select public.record_delivery(pg_temp.did('GNANCADJA'), (pg_temp.deliv('GNANCADJA')).updated_at, 'VAGINAL',
                                                jsonb_build_array(pg_temp.live()), 39, p_perineum => 'INTACT')$$,
                'GNANCADJA : un enfant par voie basse');

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.to_bill('AZONHIHO')::text,
          '("Forfait accouchement voie basse",35000,2,"Supplément par enfant en plus (accouchement)",15000)',
          'à facturer : le forfait et 2 suppléments (triplés)');
select is(pg_temp.to_bill('GNANCADJA')::text, '("Forfait accouchement voie basse",35000,0,,)',
          'un seul enfant : pas de supplément');
select lives_ok($$select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000)$$,
                'session de caisse ouverte');
select throws_ok($$select public.bill_delivery(pg_temp.did('AZONHIHO'), pg_temp.mid('CASH'), 65000, p_expected_total => 35000)$$,
                 '40001', null, 'le total attendu sans supplément est refusé (le prix a changé)');
select lives_ok($$select public.bill_delivery(pg_temp.did('AZONHIHO'), pg_temp.mid('CASH'), 65000, p_expected_total => 65000)$$,
                'AZONHIHO : forfait et suppléments encaissés (65 000)');
select is(pg_temp.items('AZONHIHO'), array['ACC-SUPP x2', 'ACC-VB x1'], 'la facture porte le forfait et 2 suppléments');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('GNANCADJA'), '00000000-0000-4000-8000-000000000101',
                     jsonb_build_array(jsonb_build_object('service_id', (select id from public.service_catalog where code = 'ACC-SUPP'),
                                                          'quantity', 1)),
                     pg_temp.mid('CASH'), null, 15000)$$,
                 '22023', null, 'le supplément ne se facture pas hors d''un accouchement');

-- n°39 ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select throws_ok($$select public.correct_delivery_mode(pg_temp.did('GNANCADJA'), now() - interval '1 day', 'ASSISTED', 'Ventouse oubliée')$$,
                 '40001', null, 'dossier modifié entre-temps : rechargez');
select throws_ok($$select public.correct_delivery_mode(pg_temp.did('GNANCADJA'), (pg_temp.deliv('GNANCADJA')).updated_at, 'ASSISTED', '  ')$$,
                 '22023', null, 'le motif est obligatoire');
select throws_ok($$select public.correct_delivery_mode(pg_temp.did('GNANCADJA'), (pg_temp.deliv('GNANCADJA')).updated_at, 'CESAREAN', 'Erreur')$$,
                 '22023', null, 'on ne corrige pas vers une césarienne');
select throws_ok($$select public.correct_delivery_mode(pg_temp.did('GNANCADJA'), (pg_temp.deliv('GNANCADJA')).updated_at, 'VAGINAL', 'Erreur')$$,
                 '22023', 'Le mode d''accouchement est déjà celui-ci.', 'même mode : rien à corriger');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.correct_delivery_mode(pg_temp.did('GNANCADJA'), (pg_temp.deliv('GNANCADJA')).updated_at, 'ASSISTED', 'Erreur')$$,
                 '42501', null, 'le médecin (lecture seule) ne corrige pas');

select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.discharge_delivery(pg_temp.did('GNANCADJA'), (pg_temp.deliv('GNANCADJA')).updated_at, 'HOME',
                    (select jsonb_agg(jsonb_build_object('newborn_id', n.id, 'outcome', 'WITH_MOTHER'))
                     from public.newborns n where n.delivery_id = pg_temp.did('GNANCADJA')))$$,
                'GNANCADJA sort : dossier clos');
select lives_ok($$select public.correct_delivery_mode(pg_temp.did('GNANCADJA'), (pg_temp.deliv('GNANCADJA')).updated_at, 'ASSISTED',
                                                      'Ventouse posée, oubliée à la saisie')$$,
                'dossier clos, forfait non facturé : le mode se corrige');
select is((pg_temp.deliv('GNANCADJA')).delivery_mode::text, 'ASSISTED', 'le mode est corrigé');
select is((pg_temp.deliv('GNANCADJA')).status::text, 'CLOSED', 'le dossier reste clos');
select is(pg_temp.addenda('GNANCADJA'),
          'Mode d''accouchement corrigé : voie basse → voie basse assistée. Motif : Ventouse posée, oubliée à la saisie',
          'un avenant automatique trace la correction');
select is((select count(*)::int from public.domain_events
           where event_type = 'delivery.mode_corrected' and entity_id = pg_temp.did('GNANCADJA')), 1, 'événement émis');
select throws_ok($$update public.deliveries set blood_loss_ml = 100 where id = pg_temp.did('GNANCADJA')$$,
                 '42501', null, 'personne ne modifie directement la table');

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.to_bill('GNANCADJA')::text, '("Forfait accouchement voie basse assistée",50000,0,,)',
          'la caisse voit le forfait du mode corrigé');
select lives_ok($$select public.bill_delivery(pg_temp.did('GNANCADJA'), pg_temp.mid('CASH'), 50000, p_expected_total => 50000)$$,
                'GNANCADJA : forfait assisté encaissé');

select pg_temp.login('00000000-0000-4000-8000-000000001008');
select throws_ok($$select public.correct_delivery_mode(pg_temp.did('GNANCADJA'), (pg_temp.deliv('GNANCADJA')).updated_at, 'VAGINAL', 'Erreur')$$,
                 '22023', null, 'forfait facturé : le mode ne se corrige plus');
select throws_ok($$select public.correct_delivery_mode(pg_temp.did('AZONHIHO'), (pg_temp.deliv('AZONHIHO')).updated_at, 'ASSISTED', 'Erreur')$$,
                 '22023', null, 'idem pour les triplés déjà facturés');

reset role;
-- Le garde-fou ne laisse passer, sur un dossier clos, que le mode de voie basse.
select throws_ok($$update public.deliveries set delivery_notes = 'x' where id = pg_temp.did('GNANCADJA')$$,
                 '22023', null, 'dossier clos : rien d''autre ne se modifie');
select throws_ok($$update public.deliveries set delivery_mode = 'VAGINAL' where id = pg_temp.did('GNANCADJA')$$,
                 '22023', 'Le forfait de cet accouchement est facturé : le mode ne se corrige plus.',
                 'forfait facturé : le garde-fou refuse tout changement de mode, quel que soit le chemin');

select * from finish();
rollback;
