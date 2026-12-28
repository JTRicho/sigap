-- Maternité : un prix par type d'accouchement (décision du 28/12) et lecture entre sites.
--   Voie basse : forfait selon le mode et le nombre d'enfants (mort-nés compris) ;
--   césarienne : forfait du bloc, plus un complément à la caisse pour 2 enfants ou plus ;
--   dossiers de maternité lisibles depuis tous les sites, écriture au site qui les tient.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(20);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name and first_name not like 'Bébé%'
$$;
create function pg_temp.deliv(p_last_name text) returns public.deliveries language sql security definer as $$
  select d.* from public.deliveries d where d.patient_id = pg_temp.pid(p_last_name) order by d.created_at desc limit 1
$$;
create function pg_temp.did(p_last_name text) returns uuid language sql security definer as $$
  select (pg_temp.deliv(p_last_name)).id
$$;
create function pg_temp.mid(p_code text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p_code
$$;
create function pg_temp.live() returns jsonb language sql as $$
  select jsonb_build_object('born_at', now(), 'sex', 'M', 'outcome', 'LIVE_BIRTH', 'birth_weight_g', 2500,
                            'apgar_1', 8, 'apgar_5', 10)
$$;
create function pg_temp.stillborn() returns jsonb language sql as $$
  select jsonb_build_object('born_at', now(), 'sex', 'F', 'outcome', 'STILLBIRTH', 'stillbirth_type', 'FRESH',
                            'birth_weight_g', 2100)
$$;
create function pg_temp.to_bill(p_last_name text) returns text language sql as $$
  select t.service_name || ' / ' || t.unit_price || ' / ' || t.baby_count
  from public.deliveries_to_bill('00000000-0000-4000-8000-000000000101') t
  where t.patient_id = pg_temp.pid(p_last_name)
$$;
create function pg_temp.items(p_last_name text) returns text[] language sql security definer as $$
  select array_agg(c.code || ' x' || it.quantity order by c.code)::text[]
  from public.invoices i join public.invoice_items it on it.invoice_id = i.id
  join public.service_catalog c on c.id = it.service_id
  where i.delivery_id = pg_temp.did(p_last_name) and i.status <> 'CANCELLED'
$$;
create function pg_temp.cesar(p_last_name text) returns public.surgeries language sql security definer as $$
  select s.* from public.surgeries s where s.patient_id = pg_temp.pid(p_last_name) order by s.created_at desc limit 1
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.deliv(text), pg_temp.did(text),
  pg_temp.mid(text), pg_temp.live(), pg_temp.stillborn(), pg_temp.to_bill(text), pg_temp.items(text),
  pg_temp.cesar(text) to authenticated;

-- Second site et sa sage-femme (lecture entre sites).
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

insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ALLAGBÉ', 'Nadège', 'F', '1993-03-03'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'HOUNSA', 'Carine', 'F', '1995-05-05');

set local role authenticated;

-- Jumeaux par voie basse, dont un mort-né : forfait « 2 enfants » ---------------------
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('ALLAGBÉ'), '00000000-0000-4000-8000-000000000101'),
                         public.admit_for_delivery(pg_temp.pid('HOUNSA'), '00000000-0000-4000-8000-000000000101')$$,
                'deux patientes admises');
select lives_ok($$select public.record_delivery(pg_temp.did('ALLAGBÉ'), (pg_temp.deliv('ALLAGBÉ')).updated_at, 'VAGINAL',
                                                jsonb_build_array(pg_temp.live(), pg_temp.stillborn()), 37,
                                                p_perineum => 'INTACT')$$,
                'ALLAGBÉ : jumeaux par voie basse, dont un mort-né');

-- Césarienne de jumeaux (HOUNSA) ; celle d'un seul enfant est testée dans 130.
select lives_ok($$select public.request_surgery(pg_temp.pid('HOUNSA'), '00000000-0000-4000-8000-000000000101',
                    (select id from public.surgical_procedures where code = 'CESAR'), 'EMERGENCY', 'Jumeaux, siège')$$,
                'césarienne demandée');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select public.schedule_surgery((pg_temp.cesar('HOUNSA')).id, (pg_temp.cesar('HOUNSA')).updated_at,
                    (select id from public.operating_rooms where code = 'BLOC-1'), now(), 60,
                    '00000000-0000-4000-8000-000000001006', '00000000-0000-4000-8000-000000001007'),
                         public.start_surgery((pg_temp.cesar('HOUNSA')).id)$$,
                'césarienne commencée');
select pg_temp.login('00000000-0000-4000-8000-000000001010');
select lives_ok($$select public.record_delivery(pg_temp.did('HOUNSA'), (pg_temp.deliv('HOUNSA')).updated_at, 'CESAREAN',
                                                jsonb_build_array(pg_temp.live(), pg_temp.live()), 37, 'FACILITY',
                                                (pg_temp.cesar('HOUNSA')).id)$$,
                'HOUNSA : jumeaux par césarienne');
select is(public.delivery_billing(pg_temp.did('HOUNSA')) ->> 'status', 'NOT_BILLED',
          'césarienne de jumeaux : complément à facturer');

select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is(pg_temp.to_bill('ALLAGBÉ'), 'Forfait accouchement voie basse, 2 enfants / 50000 / 2',
          'jumeaux par voie basse (mort-né compris) : forfait « 2 enfants »');
select is(pg_temp.to_bill('HOUNSA'), 'Complément césarienne, 2 enfants (s''ajoute au forfait du bloc) / 15000 / 2',
          'césarienne de jumeaux : le complément est dans la liste');
select lives_ok($$select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000)$$,
                'session de caisse ouverte');
select lives_ok($$select public.bill_delivery(pg_temp.did('ALLAGBÉ'), pg_temp.mid('CASH'), 50000, p_expected_total => 50000)$$,
                'ALLAGBÉ : forfait 2 enfants encaissé');
select is(pg_temp.items('ALLAGBÉ'), array['ACC-VB-2 x1'], 'une seule ligne : le forfait 2 enfants');
select lives_ok($$select public.bill_delivery(pg_temp.did('HOUNSA'), pg_temp.mid('CASH'), 15000, p_expected_total => 15000)$$,
                'HOUNSA : complément de césarienne encaissé');
select is(pg_temp.items('HOUNSA'), array['ACC-CES-2 x1'], 'la facture porte le complément « 2 enfants »');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('HOUNSA'), '00000000-0000-4000-8000-000000000101',
                     jsonb_build_array(jsonb_build_object('service_id', (select id from public.service_catalog where code = 'ACC-CES-2'),
                                                          'quantity', 1)),
                     pg_temp.mid('CASH'), null, 15000)$$,
                 '22023', null, 'le complément ne se facture pas hors de l''accouchement');

-- Lecture entre sites ---------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000009101');
select is((select count(*)::int from public.deliveries where id = pg_temp.did('ALLAGBÉ')), 1,
          'la sage-femme du site 2 lit l''accouchement du site 1');
select is((select count(*)::int from public.newborns where delivery_id = pg_temp.did('ALLAGBÉ')), 2,
          'et ses nouveau-nés');
select is((select count(*)::int from public.pregnancies where patient_id = pg_temp.pid('ALLAGBÉ')), 1,
          'et le dossier de grossesse');
select throws_ok($$select public.correct_delivery_mode(pg_temp.did('ALLAGBÉ'), (pg_temp.deliv('ALLAGBÉ')).updated_at, 'VAGINAL', 'x')$$,
                 '42501', null, 'mais n''écrit pas dans un dossier du site 1');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((select count(*)::int from public.deliveries), 0, 'le caissier (sans maternity.view) ne lit rien');

reset role;
-- Césarienne de jumeaux née AVANT l'arrivée du complément dans la grille : réglée par le bloc, rien ici.
update public.delivery_forfaits set created_at = now() + interval '1 day' where delivery_mode = 'CESAREAN';
select is((select app.delivery_desk_billable(d) from public.deliveries d where d.id = pg_temp.did('HOUNSA')), false,
          'césarienne de jumeaux antérieure à la grille : pas de complément (ni liste, ni retrait du corps)');

select * from finish();
rollback;
