-- Catalogue des prestations : catégories et familles, liste par défaut, prix à fixer, prix en lot,
-- activation et désactivation (directeur, directeur financier, médecin-chef).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.svc(p text) returns public.service_catalog language sql security definer as $$
  select * from public.service_catalog where code = p and organization_id = '00000000-0000-4000-8000-000000000001' $$;
create function pg_temp.cash() returns uuid language sql security definer as $$ select id from public.payment_methods where code = 'CASH' limit 1 $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p $$;
create function pg_temp.price(p text, p_unit int, p_insured int default null, p_at timestamptz default null) returns jsonb language sql security definer as $$
  select jsonb_build_object('id', (pg_temp.svc(p)).id, 'unit_price', p_unit, 'insured_price', p_insured,
                            'expected_updated_at', coalesce(p_at, (pg_temp.svc(p)).updated_at)) $$;
create function pg_temp.lab(p text) returns public.lab_tests language sql security definer as $$
  select t.* from public.lab_tests t where t.service_catalog_id = (pg_temp.svc(p)).id $$;
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Liste par défaut -----------------------------------------------------------------
select is((select count(*)::int from public.service_groups), 18, '18 catégories');
select is((select count(*)::int from app.default_services), 618, '618 prestations par défaut (628 lignes, 14 doublons, 4 certificats ajoutés)');
select is((select count(*)::int from app.default_services where code !~ '^[A-Z]{2}-[A-Z0-9]{1,8}$'), 0, 'codes courts : deux lettres, un tiret, l''acte');
select is((select count(*)::int from (select 1 from app.default_services group by family_code, lower(name) having count(*) > 1) x), 0,
          'pas deux fois le même libellé dans une famille');
select is((select count(*)::int from public.service_families f
           where not exists (select 1 from public.service_catalog c where c.family_code = f.code)), 0, 'aucune famille vide dans la clinique de démonstration');
select is((select count(*)::int from public.service_catalog where family_code is null), 0, 'tous les actes de la clinique sont rangés');
select is((pg_temp.svc('CO-GEN')).price_to_set, false, 'un acte déjà tarifé garde son prix');
select is((pg_temp.svc('EC-PEL')).family_code::text, '07-02', 'EC-PEL est une échographie');

insert into public.organizations (id, code, name) values ('51000000-0000-4000-8000-000000000001', 'N-51', 'Nouvelle clinique');
insert into public.service_catalog (organization_id, code, name, category, unit_price, insured_price)
values ('51000000-0000-4000-8000-000000000001', 'CO-GEN', 'Consultation maison', 'CONSULTATION', 7000, 6000);
select is(app.load_default_catalog('51000000-0000-4000-8000-000000000001'), 617, 'une nouvelle clinique reçoit la liste, sauf l''acte qu''elle a déjà');
select is(app.load_default_catalog('51000000-0000-4000-8000-000000000001'), 0, 'recommencer n''ajoute rien');
select results_eq($$select name::text, unit_price from public.service_catalog
                    where organization_id = '51000000-0000-4000-8000-000000000001' and code = 'CO-GEN'$$,
                  $$values ('Consultation maison', 7000)$$, 'et ne touche pas à l''acte de la clinique');
select is((select count(*)::int from public.service_catalog where organization_id = '51000000-0000-4000-8000-000000000001' and price_to_set and unit_price = 0),
          611, 'les autres arrivent sans prix, sauf 6 documents gratuits d''office');
select throws_ok($$update public.service_catalog set unit_price = 5 where price_to_set$$, '23514', null, 'un prix ne peut pas exister « à fixer »');

set local role authenticated;

-- Lecture --------------------------------------------------------------------------
select pg_temp.login(13);
select is((select count(*)::int from public.service_catalog where organization_id <> '00000000-0000-4000-8000-000000000001'), 0,
          'les prestations d''une autre clinique restent invisibles');
select throws_ok($$insert into public.service_groups values ('19', 'Autre')$$, '42501', null, 'les catégories ne se modifient pas');
select throws_ok($$select app.load_default_catalog('00000000-0000-4000-8000-000000000001')$$, '42501', null, 'la liste par défaut ne se charge pas depuis l''application');

-- Prix à fixer ---------------------------------------------------------------------
select pg_temp.login(4);
select lives_ok($$select public.open_cash_session((select id from public.cash_registers limit 1), 0)$$, 'caisse ouverte');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101',
                     jsonb_build_array(jsonb_build_object('service_id', (pg_temp.svc('CO-DER')).id)), pg_temp.cash(), null, 5000)$$,
                 '22023', 'Le prix de « Consultation dermatologique » n''est pas encore fixé. Demandez-le au directeur financier.', 'un acte sans prix ne se facture pas');
select throws_ok($$select public.save_service_prices(jsonb_build_array(pg_temp.price('CO-DER', 8000)))$$,
                 '42501', 'Vous n''avez pas le droit de modifier le catalogue des prix.', 'le caissier ne fixe pas les prix');

select pg_temp.login(11);
select throws_ok($$select public.save_service_prices('[]')$$, '22023', 'Saisissez au moins un prix.', 'liste vide refusée');
select throws_ok($$select public.save_service_prices(jsonb_build_array(pg_temp.price('CO-DER', 8000), pg_temp.price('CO-PSY', -1)))$$,
                 '22023', null, 'un prix négatif refuse tout');
select is((pg_temp.svc('CO-DER')).price_to_set, true, 'rien n''a été enregistré');
select throws_ok($$select public.save_service_prices(jsonb_build_array(pg_temp.price('CO-DER', 8000, 6000, '2000-01-01')))$$,
                 '40001', null, 'prix changé entre-temps : refus');
select is(public.save_service_prices(jsonb_build_array(pg_temp.price('CO-DER', 8000, 6000), pg_temp.price('CO-PSY', 0))), 2, 'le comptable fixe deux prix');
select results_eq($$select code::text, unit_price, insured_price, price_to_set from public.service_catalog where code in ('CO-DER', 'CO-PSY') order by code$$,
                  $$values ('CO-DER', 8000, 6000, false), ('CO-PSY', 0, 0, false)$$, 'prix enregistrés ; 0 = gratuit, plus « à fixer »');

-- Modifier une prestation sans toucher à son prix à fixer
select lives_ok($$select public.save_catalog_item((pg_temp.svc('CO-CAR')).id, 'CO-CAR', 'Consultation du cœur', 'CONSULTATION', null, 0, true,
                                                  (pg_temp.svc('CO-CAR')).updated_at, null, '01-01')$$, 'libellé et famille changés, prix laissé vide');
select results_eq($$select name::text, family_code::text, price_to_set from public.service_catalog where code = 'CO-CAR'$$,
                  $$values ('Consultation du cœur', '01-01', true)$$, 'le prix reste à fixer');
select throws_ok($$select public.save_catalog_item((pg_temp.svc('CO-GEN')).id, 'CO-GEN', 'Consultation', 'CONSULTATION', null, 0, true,
                                                   (pg_temp.svc('CO-GEN')).updated_at)$$, '22023', null, 'un prix fixé ne redevient pas vide');
select throws_ok($$select public.save_catalog_item(null, 'CO-NEUF', 'Acte neuf', 'CONSULTATION', 100, 0, true, null, null, '99-99')$$,
                 '22023', 'Famille invalide.', 'famille inconnue refusée');

-- Activer, désactiver --------------------------------------------------------------
select throws_ok($$select public.set_services_active(array[(pg_temp.svc('LB-NFS')).id], false)$$, '42501',
                 'Seuls le directeur, le directeur financier et le médecin-chef peuvent activer ou désactiver une prestation.', 'le comptable ne désactive pas');
select throws_ok($$select public.save_catalog_item((pg_temp.svc('CO-GEN')).id, 'CO-GEN', 'Consultation', 'CONSULTATION', 5000, 0, false,
                                                   (pg_temp.svc('CO-GEN')).updated_at)$$, '42501', null, 'ni par la modification d''un acte');
select pg_temp.login(13);
select throws_ok($$select public.set_services_active('{}', false)$$, '22023', 'Choisissez au moins une prestation.', 'aucune prestation choisie');
select throws_ok($$select public.set_services_active(array[gen_random_uuid()], false)$$, 'P0002', 'Cette prestation est introuvable.', 'prestation inconnue');
select is(public.set_services_active(array[(pg_temp.svc('LB-NFS')).id, (pg_temp.svc('CO-CAR')).id], false), 2, 'le médecin-chef en désactive deux');
select is(public.set_services_active(array[(pg_temp.svc('LB-NFS')).id], false), 0, 'déjà désactivée : rien ne change');
select is((pg_temp.lab('LB-NFS')).is_active, false, 'l''examen du laboratoire suit');
select is(public.set_services_active(array[(pg_temp.svc('LB-NFS')).id], true), 1, 'puis la réactive');
select is((pg_temp.lab('LB-NFS')).is_active, true, 'et l''examen revient');
reset role;
update public.lab_tests set is_active = false where id = (pg_temp.lab('LB-GLY')).id;
set local role authenticated;
select is(public.set_services_active(array[(pg_temp.svc('LB-GLY')).id], false), 1, 'prestation dont l''examen était déjà retiré');
select is(public.set_services_active(array[(pg_temp.svc('LB-GLY')).id], true), 1, 'réactivée');
select is((pg_temp.lab('LB-GLY')).is_active, false, 'l''examen retiré par le laboratoire ne revient pas tout seul');
reset role;

-- Type de venue : pas sans prix ------------------------------------------------------
select throws_ok($$update public.visit_types set service_catalog_id = (pg_temp.svc('CO-CAR')).id where name = 'Consultation générale'$$,
                 '22023', null, 'un type de venue ne prend pas un acte sans prix');

-- Nuits, soins, urgences : un acte sans prix passerait pour gratuit.
set local role authenticated;
select pg_temp.login(11);
select throws_ok($$select public.set_emergency_rate((pg_temp.svc('CO-DIA')).id)$$, '22023',
                 'Fixez d''abord le prix de « Consultation diabétologique » dans le catalogue.', 'urgences : pas d''acte sans prix');
select throws_ok($$select public.set_room_night_rate('WARD', (pg_temp.svc('HO-MED')).id)$$, '22023', null, 'nuits : pas d''acte sans prix');

-- Examens : pas proposés tant que leur prestation est désactivée ou sans prix.
select pg_temp.login(13);
select is(public.set_services_active(array[(pg_temp.svc('LB-NFS')).id], false), 1, 'NFS désactivée');
reset role;
select throws_ok($$update public.lab_tests set is_active = true where id = (pg_temp.lab('LB-NFS')).id$$, '22023', null,
                 'le laboratoire ne repropose pas un examen dont la prestation est désactivée');
select throws_ok($$update public.lab_tests set service_catalog_id = (pg_temp.svc('LB-HB')).id where id = (pg_temp.lab('LB-VS')).id$$, '22023', null,
                 'ni un examen relié à une prestation sans prix');

-- Article de soins désactivé : fixer son prix ne le réactive pas.
set local role authenticated;
select pg_temp.login(11);
select lives_ok($$select public.set_pharmacy_product_price((select id from public.pharmacy_products where service_catalog_id is null order by code limit 1), 500)$$,
                'prix d''un article de la pharmacie');
reset role;
create temp table article on commit drop as
  select p.id as product_id, c.id, c.updated_at, c.family_code from public.pharmacy_products p join public.service_catalog c on c.id = p.service_catalog_id
  where c.category = 'SUPPLIES' order by c.created_at desc limit 1;
grant select on article to authenticated;
select ok((select family_code in ('13-01', '13-06') from article), 'l''article est rangé avec la pharmacie');
update public.service_catalog set is_active = false where id = (select id from article);
set local role authenticated;
select throws_ok($$select public.set_pharmacy_product_price((select product_id from article), 700, null,
                     (select c.updated_at from public.service_catalog c where c.id = (select id from article)))$$, '22023', null,
                 'fixer le prix d''un article désactivé est refusé');
reset role;

select * from finish();
rollback;
