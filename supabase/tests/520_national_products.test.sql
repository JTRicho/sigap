-- Répertoire national (liste de l'ABMed) : qui importe et qui lit, contrôles du fichier (tout ou
-- rien), mise à jour (ajouts, changements, retraits, retour), liste tronquée ou plus ancienne
-- refusée, état calculé à la date du jour, recherche, fiche de la pharmacie reliée.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(52);

create function pg_temp.today() returns date language sql as $$
  select app.org_today('00000000-0000-4000-8000-000000000001')
$$;
create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.line(p_number text, p_name text, p_expires date, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('number', p_number, 'designation', p_name, 'inn', 'AZITHROMYCINE', 'holder', 'Labo Test',
                            'country', 'Inde', 'price', '1548.06', 'expires_on', p_expires, 'vaccine', false) || p_extra
$$;
create function pg_temp.nat(p_number text) returns public.national_products language sql security definer as $$
  select * from public.national_products where authorization_number = p_number
    and organization_id = '00000000-0000-4000-8000-000000000001'
$$;
create function pg_temp.list1() returns jsonb language sql as $$
  select jsonb_build_array(
    pg_temp.line('AMM_T_1', 'ZZTEST 500mg Comprimé pelliculé B/3', pg_temp.today()),
    pg_temp.line('AMM_T_2', 'ZZTEST 250mg Gélule B/6', pg_temp.today() - 1),
    pg_temp.line('7132/07', 'ÉZZVAX Solution injectable B/1', pg_temp.today() + 400, '{"inn": "VIRUS DE LA FIÈVRE JAUNE", "vaccine": true}'),
    pg_temp.line('AMM_T_4', 'ZZSANSDATE 1g', null, '{"inn": null, "price": null, "holder": ""}'))
$$;
grant execute on function pg_temp.today(), pg_temp.login(text), pg_temp.line(text, text, date, jsonb), pg_temp.nat(text), pg_temp.list1()
  to authenticated;

select ok((select relrowsecurity from pg_class where oid = 'public.national_products'::regclass), 'RLS active sur le répertoire');
select ok((select relrowsecurity from pg_class where oid = 'public.national_product_imports'::regclass), 'RLS active sur les imports');
select ok(not has_table_privilege('anon', 'public.national_products', 'select'), 'rien pour anon');
select ok(not has_function_privilege('anon', 'public.import_national_products(date, jsonb)', 'execute'), 'import fermé à anon');
select ok(not has_function_privilege('anon', 'public.search_national_products(text, text, boolean, integer, integer)', 'execute'), 'recherche fermée à anon');
select is((select count(*)::int from pg_proc where proname = 'save_pharmacy_product'), 1, 'une seule version de save_pharmacy_product');

set local role authenticated;

-- Droits --------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005'); -- médecin
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1()) $$, '42501', null, 'un médecin n''importe pas la liste');
select pg_temp.login('00000000-0000-4000-8000-000000001009'); -- directeur financier
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1()) $$, '42501', null, 'les Finances non plus');

select pg_temp.login('00000000-0000-4000-8000-000000001015'); -- pharmacien
select throws_ok($$ insert into public.national_products (organization_id, authorization_number, designation)
                    values ('00000000-0000-4000-8000-000000000001', 'X', 'X') $$, '42501', null, 'pas d''écriture directe');

-- Contrôles du fichier --------------------------------------------------------------------
select throws_ok($$ select public.import_national_products(pg_temp.today() + 1, pg_temp.list1()) $$, '22023', null, 'date future refusée');
select throws_ok($$ select public.import_national_products(null, pg_temp.list1()) $$, '22023', null, 'date absente refusée');
select throws_ok($$ select public.import_national_products(pg_temp.today(), '[]') $$, '22023', 'Le fichier ne contient aucun produit.', 'fichier vide refusé');
select throws_ok($$ select public.import_national_products(pg_temp.today(), '{}') $$, '22023', null, 'autre chose qu''une liste refusé');
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1() || '[3]') $$, '22023',
                 'Produit n° 5 du fichier : ligne illisible. Rien n''a été importé.', 'ligne illisible');
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1() || pg_temp.line('N5', ' ', null)) $$, '22023',
                 'Produit n° 5 du fichier : désignation absente. Rien n''a été importé.', 'désignation absente');
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1() || pg_temp.line('', 'X', null)) $$, '22023',
                 'Produit n° 5 du fichier : numéro d''autorisation absent. Rien n''a été importé.', 'numéro absent');
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1() || pg_temp.line(' AMM_T_1 ', 'X', null)) $$, '22023',
                 'Produit n° 1 du fichier : numéro d''autorisation en double dans le fichier. Rien n''a été importé.', 'numéro en double');
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1() || pg_temp.line('N5', 'X', null, '{"expires_on": "2026-02-31"}')) $$,
                 '22023', 'Produit n° 5 du fichier : date d''expiration illisible. Rien n''a été importé.', 'date impossible');
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1() || pg_temp.line('N5', 'X', null, '{"price": "SANS COÛT"}')) $$,
                 '22023', 'Produit n° 5 du fichier : prix illisible. Rien n''a été importé.', 'prix illisible');
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1() || pg_temp.line('N5', 'X', null, '{"price": "-5"}')) $$,
                 '22023', null, 'prix négatif refusé');
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1() || pg_temp.line('N5', 'X', null, '{"price": "9999999999.99999"}')) $$,
                 '22023', null, 'prix démesuré refusé proprement');
select throws_ok($$ select public.import_national_products(pg_temp.today(), pg_temp.list1() || pg_temp.line('N5', 'X', null, '{"designation": {"a": 1}}')) $$,
                 '22023', 'Produit n° 5 du fichier : désignation absente. Rien n''a été importé.', 'une désignation est un texte');
select is((select count(*)::int from public.national_products), 0, 'aucun refus n''a laissé de produit');

-- Premier import ----------------------------------------------------------------------------
select results_eq($$ select row_count, added_count, changed_count, removed_count, imported_by
                     from public.import_national_products(pg_temp.today() - 2, pg_temp.list1()) $$,
                  $$ values (4, 4, 0, 0, '00000000-0000-4000-8000-000000001015'::uuid) $$, 'quatre produits ajoutés');
select is((pg_temp.nat('AMM_T_4')).holder, null, 'une case vide reste vide');
select is((pg_temp.nat('AMM_T_1')).wholesale_price, 1548.06, 'prix gardé tel quel');
select results_eq($$ select authorization_number, status from public.search_national_products('zz') order by 1 $$,
                  $$ values ('7132/07', 'VALID'), ('AMM_T_1', 'VALID'), ('AMM_T_2', 'EXPIRED'), ('AMM_T_4', 'UNKNOWN') $$,
                  'état : valable jusqu''au dernier jour compris, expirée la veille, sans date');

-- Recherche ---------------------------------------------------------------------------------
select results_eq($$ select authorization_number, total_count from public.search_national_products('fievre jaune') $$,
                  $$ values ('7132/07', 1::bigint) $$, 'par DCI, sans accents');
select is((select count(*)::int from public.search_national_products('zztest azithro 500')), 1, 'tous les mots sont exigés');
select is((select authorization_number from public.search_national_products('AMM_T_2')), 'AMM_T_2', 'par numéro (le _ n''est pas un joker)');
select is((select count(*)::int from public.search_national_products(null, 'EXPIRED')), 1, 'filtre sur l''état');
select is((select count(*)::int from public.search_national_products('', null, true)), 1, 'vaccins seulement');
select results_eq($$ select authorization_number, total_count from public.search_national_products('zz', null, false, 1, 1) $$,
                  $$ values ('7132/07', 4::bigint) $$, 'page suivante, total de toute la recherche');

-- Fiche de la pharmacie reliée ----------------------------------------------------------------
select lives_ok($$ select public.save_pharmacy_product(null, 'ZZ-500', 'ZZTest 500', 'MEDICATION', 'comprimé',
                     p_national_product_id => (pg_temp.nat('AMM_T_1')).id) $$, 'fiche créée depuis le répertoire');
select is((select pharmacy_product_name from public.search_national_products('AMM_T_1')), 'ZZTest 500', 'la recherche dit que la fiche existe');
select throws_ok($$ select public.save_pharmacy_product(null, 'ZZ-501', 'X', 'MEDICATION', 'comprimé',
                      p_national_product_id => '00000000-0000-4000-8000-00000000dead') $$, '22023',
                 'Ce produit du répertoire national est introuvable.', 'lien inconnu refusé');

-- Mise à jour ---------------------------------------------------------------------------------
select throws_ok($$ select public.import_national_products(pg_temp.today() - 3, pg_temp.list1()) $$, '22023', null, 'liste plus ancienne refusée');
select throws_ok($$ select public.import_national_products(pg_temp.today(), jsonb_build_array(pg_temp.line('AMM_T_1', 'X', null))) $$, '22023',
                 'Le fichier contient 1 produits alors que la liste actuelle en compte 4 : il semble incomplet, rien n''a été changé.', 'fichier tronqué refusé');
select throws_ok($$ select public.import_national_products(pg_temp.today(), jsonb_build_array(
                      pg_temp.line('Y1', 'A', null), pg_temp.line('Y2', 'B', null), pg_temp.line('Y3', 'C', null))) $$, '22023',
                 'Ce fichier retirerait 4 produits sur 4 : ce n''est sans doute pas la bonne liste, rien n''a été changé.', 'liste étrangère refusée');
select results_eq($$ select added_count, changed_count, removed_count from public.import_national_products(pg_temp.today() - 1, pg_temp.list1()) $$,
                  $$ values (0, 0, 0) $$, 'même liste : rien ne change');
select results_eq($$ select added_count, changed_count, removed_count from public.import_national_products(pg_temp.today() - 1, jsonb_build_array(
                       pg_temp.line('AMM_T_2', 'ZZTEST 250mg Gélule B/6', pg_temp.today() + 1800),
                       pg_temp.line('AMM_T_4', 'ZZSANSDATE 1g', null, '{"inn": null, "price": null, "holder": null}'),
                       pg_temp.line('7132/07', 'ÉZZVAX Solution injectable B/1', pg_temp.today() + 400, '{"inn": "VIRUS DE LA FIÈVRE JAUNE", "vaccine": true}'),
                       pg_temp.line('AMM_T_9', 'ZZNOUVEAU', pg_temp.today()))) $$,
                  $$ values (1, 1, 1) $$, 'un ajout, un renouvellement, un retrait');
select is((select status from public.search_national_products('AMM_T_2')), 'VALID', 'autorisation renouvelée');
select is((select status from public.search_national_products('AMM_T_1')), 'REMOVED', 'le produit disparu reste, marqué retiré');
select is((pg_temp.nat('AMM_T_1')).removed_on, pg_temp.today() - 1, 'à la date de la liste');
select is((select national_product_id from public.pharmacy_products where code = 'ZZ-500'), (pg_temp.nat('AMM_T_1')).id, 'la fiche garde son lien');
select results_eq($$ select added_count, changed_count, removed_count from public.import_national_products(pg_temp.today(), pg_temp.list1()) $$,
                  $$ values (0, 2, 1) $$, 'un produit revenu dans la liste n''est pas recréé');
select is((select status from public.search_national_products('AMM_T_1')), 'VALID', 'et redevient valable');

-- Lecture -------------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005'); -- médecin, sans pharmacy.view
select ok((select count(*) from public.search_national_products()) > 0, 'le répertoire se lit sans pharmacy.view (prescription)');
select is((select count(*)::int from public.national_product_imports), 0, 'mais pas l''historique des imports');
select is((select count(*)::int from public.national_product_imports), 0, 'ni les imports');

reset role;
select throws_ok($$ delete from public.national_products $$, '22023', null, 'rien ne s''efface');
select is((select count(*)::int from public.audit_logs where table_name = 'national_product_imports' and organization_id = '00000000-0000-4000-8000-000000000001'), 4,
          'chaque import est au journal');

select * from finish();
rollback;
