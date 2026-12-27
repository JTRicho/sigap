-- Référentiels médicaux : listes, codes ATC et LOINC, recherche, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(32);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.login(text) to authenticated;

select ok((select count(*) from public.diagnoses) >= 270, 'au moins 270 diagnostics');
select is_empty($$select code from public.medications where atc_code is null or ingredients = '{}'$$,
                'chaque médicament a son code ATC et ses principes actifs');
select is_empty($$select i from public.medications, unnest(ingredients) i where i <> app.normalize_text(i)$$,
                'les principes actifs sont en minuscules, sans accents');
select is_empty($$select code from public.medications where name not like generic_name || '%' and source is not null$$,
                'un médicament de la liste nationale porte sa DCI');
select ok((select count(*) from public.lab_test_parameters where loinc_code is not null) >= 39,
          'les paramètres courants du laboratoire ont leur code LOINC');

select ok(app.is_loinc('718-7') and app.is_loinc('20454-5') and app.is_loinc('10331-7'), 'codes LOINC justes');
select ok(not app.is_loinc('718-8'), 'chiffre de contrôle LOINC faux');
select ok(not app.is_loinc('718') and not app.is_loinc('') and not app.is_loinc('abc-1') and not app.is_loinc('718-7 '),
          'codes LOINC mal formés');
select throws_ok($$update public.lab_tests set loinc_code = '58410-3' where code = 'NFS'$$, '23514', null,
                 'la base refuse un code LOINC faux');
select throws_ok($$update public.medications set atc_code = 'j01ca04' where code = 'AMOX-500'$$, '23514', null,
                 'la base refuse un code ATC mal formé');

update public.diagnoses set is_active = false where code = 'B73';
insert into public.organizations (id, code, name) values ('00000000-0000-4000-8000-0000000000ff', 'AUTRE', 'Autre clinique');
insert into public.diagnoses (organization_id, code, name)
values ('00000000-0000-4000-8000-0000000000ff', 'B54', 'Paludisme d''une autre clinique');

set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001005');

select is((select code from public.search_diagnoses('b509') limit 1), 'B50.9', 'code sans le point');
select is((select code from public.search_diagnoses('B50.9') limit 1), 'B50.9', 'code avec le point');
select is((select code from public.search_diagnoses('HTA') limit 1), 'I10', 'abréviation : HTA');
select is((select code from public.search_diagnoses('drepanocytose crise') order by code limit 1), 'D57.0',
          'plusieurs mots, sans accents');
select ok(not exists (select 1 from public.search_diagnoses('paludisme', 50) where name like '%autre clinique'),
          'pas les listes d''une autre organisation');
select is_empty($$select code from public.search_diagnoses('onchocercose')$$, 'pas un diagnostic retiré');
select is_empty($$select code from public.search_diagnoses('p')$$, 'une seule lettre : rien');
select is_empty($$select code from public.search_diagnoses(null)$$, 'recherche vide : rien');
select is_empty($$select code from public.search_diagnoses('%%')$$, 'les caractères spéciaux ne trouvent pas tout');
select is((select count(*)::int from public.search_diagnoses('sans précision', 1000)), 50, 'cinquante lignes au plus');
select is((select count(*)::int from public.search_diagnoses('sans précision')), 20, 'vingt lignes par défaut');

select is((select count(*)::int from public.search_medications('amoxicilline')), 3, 'recherche par DCI');
select is((select atc_code from public.search_medications('amoxicilline clavulanique')), 'J01CR02', 'association');
select is((select code from public.search_medications('paracetamol 500') limit 1), 'PARA-500', 'nom et dosage');

select is((select code from public.search_medications('paracetamol, 500') limit 1), 'PARA-500', 'la ponctuation ne gêne pas');
select is_empty($$select code from public.search_diagnoses(',,,')$$, 'ponctuation seule : rien');
select is((select code from public.search_diagnoses('IST') limit 1), 'A64', 'abréviation générale : forme non précisée');

reset role;
set local role service_role;
select lives_ok($$update public.lab_tests set name = name where code = 'NFS'$$, 'le serveur peut écrire malgré la contrainte LOINC');
reset role;
select is((select strength from public.medications where code = 'NICAR-INJ'), '10 mg/10 ml', 'nicardipine : 1 mg/ml');
select is_empty($$select code from public.diagnoses where synonyms like '%, %' and synonyms <> btrim(synonyms, ' ,')$$,
                'autres noms bien séparés');
select ok(not has_function_privilege('anon', 'public.search_diagnoses(text, integer)', 'execute'),
          'le visiteur ne cherche pas dans les diagnostics');
select ok(not has_function_privilege('anon', 'public.search_medications(text, integer)', 'execute'),
          'le visiteur ne cherche pas dans les médicaments');

select * from finish();
rollback;
