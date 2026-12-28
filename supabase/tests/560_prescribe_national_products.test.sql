-- Prescrire un produit du répertoire national : qui cherche, texte de la ligne avec la DCI, contrôle des
-- contre-indications d'après la DCI, associations reconnues en partie, doublons des plans de soins.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(57);

create function pg_temp.login(p_n integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000' || lpad((1000 + p_n)::text, 4, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.atc(p_text text) returns text language sql as $$
  select coalesce(string_agg(atc_code, ',' order by atc_code), '') from app.recognize_drugs(pg_temp.org(), p_text)
$$;
create function pg_temp.unknown(p_text text) returns text language sql as $$
  select coalesce(string_agg(x, ',' order by x), '') from app.unknown_ingredients(pg_temp.org(), p_text) x
$$;
create function pg_temp.key(p_text text) returns text language sql as $$ select app.care_drug_key(null, p_text) $$;

-- Texte de la ligne -----------------------------------------------------------------------
select is(app.national_product_label('AZIBACT 500mg Comprimé B/3', 'AZITHROMYCINE'), 'AZIBACT 500mg Comprimé B/3 (DCI : AZITHROMYCINE)', 'nom et DCI');
select is(app.national_product_label('X', null), 'X (DCI : non précisée)', 'DCI absente : dite');
select is(app.national_product_label('X', repeat('A', 190)), 'X' || ' (DCI : ' || repeat('A', 190) || ')', '200 caractères : la DCI tient');
select is(app.national_product_label('X', repeat('A', 191)), 'X (DCI : non précisée)', 'DCI trop longue : jamais coupée');
select ok(length(app.national_product_label(repeat('B', 300), 'A')) <= 200, 'jamais plus de 200 caractères');
select is(app.written_inn('A 1g (DCI : X (10%) + Y)'), 'X (10%) + Y', 'DCI avec des parenthèses');
select is(app.written_inn('Paracétamol 1 g'), null, 'texte ordinaire : pas de DCI');
select is(app.written_inn('X (DCI : non précisée)'), null, 'non précisée : pas de DCI');

select is(app.written_inn('A (DCI : X (10%) + Y) x 3/j (matin)'), 'X (10%) + Y', 'texte ajouté après la DCI');

-- Reconnaissance --------------------------------------------------------------------------
select is(pg_temp.atc('AZIBACT 500mg (DCI : AZITHROMYCINE)'), 'J01FA10', 'une marque inconnue est reconnue par sa DCI');
select is(pg_temp.atc('PARACETA-WARFARINE (DCI : PARACETAMOL)'), 'N02BE01', 'la DCI l''emporte sur la marque');
select is(pg_temp.atc('DOLIPRANE 1g (DCI : non précisée)'), 'N02BE01', 'DCI inconnue : la marque sert encore');
select is(pg_temp.atc('Z (DCI : VALPROATE DE SODIUM)'), 'N03AG01', 'le valproate, quel que soit son sel');
select is(pg_temp.atc('Z (DCI : PARACETAMOL + ACECLOFENAC)'), 'M01AB16,N02BE01', 'un anti-inflammatoire caché dans une association');
select is(pg_temp.unknown('Z (DCI : PARACETAMOL + CAFEINE)'), 'CAFEINE', 'principe actif non reconnu : nommé');
select is(pg_temp.unknown('Z (DCI : ARTEMETHER + LUMEFANTRINE)'), '', 'association connue : rien à dire');
select is(pg_temp.unknown('Z (DCI : AMOXICILLINE + CLAVULANATE DE POTASSIUM)'), '', 'sel d''un principe actif connu');
select is(pg_temp.unknown('Doliprane'), '', 'texte ordinaire : rien');
select is(pg_temp.unknown('Z (DCI : PARACETAMOL + CAFEINE) 3 fois par jour.'), 'CAFEINE', 'un texte ajouté ne fait pas taire le contrôle');
select is(pg_temp.atc('Z (DCI : PARACETAMOL) + warfarine'), 'B01AA03,N02BE01', 'un médicament ajouté après la DCI est lu aussi');
select ok(pg_temp.atc('Z (DCI : ACIDE ACETYLSALICYLIQUE)') like '%N02BA01%', 'acide acétylsalicylique : règles de l''aspirine');
select is(pg_temp.atc('Z (DCI : CEFIXIME + CLAVULANATE DE POTASSIUM)'), pg_temp.atc('Céfixime'), 'le clavulanate n''est pas une pénicilline');
select is(pg_temp.atc('Z (DCI : SULFAMETHOXYPYRAZINE + PYRIMETHAMINE)'), 'P01BD01,P01BD51', 'sulfalène et pyriméthamine : règles des sulfamides antipaludiques');
select is(pg_temp.unknown('DOLIPRANE (DCI : non précisée)'), 'le reste de sa composition', 'marque reconnue sans DCI : dit');

-- Doublons des plans de soins --------------------------------------------------------------
select is(pg_temp.key('DOLIPRANE 1g (DCI : PARACETAMOL)'), pg_temp.key('Paracétamol'), 'marque et principe actif : même médicament');
select is(pg_temp.key('A (DCI : X + Y)'), pg_temp.key('B (DCI : Y + X)'), 'l''ordre des principes actifs ne compte pas');
select isnt(pg_temp.key('A (DCI : X + Y)'), pg_temp.key('B (DCI : X)'), 'une association n''est pas un seul principe actif');
select is(pg_temp.key((select name from public.medications where code = 'PARA-500')), pg_temp.key('PARACETAMOL'), 'nom du référentiel : même médicament');
select is(pg_temp.key('Sulfadoxine + pyriméthamine'), pg_temp.key('A (DCI : PYRIMETHAMINE + SULFADOXINE)'), 'association écrite en clair : même clé');
insert into public.pharmacy_products (id, organization_id, code, name, inn, category, dispensing_unit)
  select '00000000-0000-4000-8000-0000000eeeee', organization_id, 'ZZ-SP', 'ZZ SP', 'Sulfadoxine + pyriméthamine', category, dispensing_unit
  from public.pharmacy_products where category = 'MEDICATION' limit 1;
select is(app.care_drug_key('00000000-0000-4000-8000-0000000eeeee', 'ZZ SP'), pg_temp.key('Sulfadoxine + pyriméthamine'), 'produit de la pharmacie et texte : même clé');
select is(pg_temp.key('A (DCI : CHLORHYDRATE DE TRAMADOL)'), pg_temp.key('Tramadol'), 'le sel ne compte pas');
select isnt(pg_temp.key('A (DCI : CHLORHYDRATE DE TRAMADOL)'), pg_temp.key('Morphine'), 'deux molécules différentes');
select is((select count(distinct pg_temp.key(name)) from public.medications where atc_code like 'B05%'),
          (select count(distinct app.normalize_text(name)) from public.medications where atc_code like 'B05%'), 'les solutés gardent leur concentration');
select is(pg_temp.key('+ X'), 'x', 'signe + oublié');
select is(app.care_drug_key('00000000-0000-4000-8000-0000000fffff', 'Z'), 'product:00000000-0000-4000-8000-0000000fffff', 'produit sans DCI : lui-même');
select is(app.care_drug_key(null, null), app.normalize_text(null), 'sans rien : vide');

-- Recherche -------------------------------------------------------------------------------
insert into public.national_products (organization_id, authorization_number, designation, inn, expires_on, removed_on)
select pg_temp.org(), n, d, i, app.org_today(pg_temp.org()) + e, case when r then app.org_today(pg_temp.org()) end
from (values ('ZZ1', 'ZZAINS 100mg Comprimé B/10', 'PARACETAMOL + ACECLOFENAC', 10, false),
             ('ZZ2', 'ZZAINS 50mg Comprimé B/10', 'ACECLOFENAC', -10, false),
             ('ZZ3', 'ZZAINS 200mg Comprimé B/10', 'ACECLOFENAC', 10, true),
             ('ZZ4', 'ZZMYST 1g Sirop', 'ZZINCONNU + PARACETAMOL', 10, false)) v (n, d, i, e, r);

select ok(not has_function_privilege('anon', 'public.search_national_medicines(text, integer)', 'execute'), 'recherche fermée à anon');
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;
select pg_temp.login(5); -- médecin
select results_eq($$ select label, status from public.search_national_medicines('zzains') $$,
  $$ values ('ZZAINS 100mg Comprimé B/10 (DCI : PARACETAMOL + ACECLOFENAC)', 'VALID'), ('ZZAINS 50mg Comprimé B/10 (DCI : ACECLOFENAC)', 'EXPIRED') $$,
  'le médecin cherche : en cours d''abord, expirée ensuite, retirée jamais');
select ok((select count(*) from public.search_national_medicines('aceclofenac')) >= 2, 'recherche par DCI');
select is((select count(*)::int from public.search_national_medicines('z')), 0, 'deux lettres au moins');
select is((select count(*)::int from public.search_national_medicines('zzains', 1)), 1, 'nombre limité');
select throws_ok($$ update public.national_products set designation = 'X' $$, '42501', null, 'lire n''est pas écrire');
select throws_ok($$ select public.import_national_products(current_date, '[]') $$, '42501', null, 'le médecin n''importe toujours pas');

-- Contrôle d'une vraie consultation ---------------------------------------------------------
reset role;
create function pg_temp.pid() returns uuid language sql security definer as $$ select id from public.patients where last_name = 'DOSSOU' $$;
create function pg_temp.cons() returns uuid language sql security definer as $$
  select id from public.consultations where patient_id = pg_temp.pid() order by consultation_number desc limit 1
$$;
create function pg_temp.start() returns void language plpgsql security definer as $$
declare
  v_ticket uuid;
  v_fac    uuid := '00000000-0000-4000-8000-000000000101';
begin
  perform pg_temp.login(2);
  perform public.open_encounter(pg_temp.pid(), v_fac, 'Fièvre', 'URGENT', (select id from public.queues where code = 'CONSULTATION' and facility_id = v_fac));
  select t.id into v_ticket from public.queue_tickets t where t.patient_id = pg_temp.pid() and t.status = 'WAITING';
  perform pg_temp.login(5);
  perform public.start_ticket((public.call_ticket(v_ticket)).id);
  perform public.start_consultation(v_ticket);
end;
$$;
create function pg_temp.al(p_items jsonb, p_cares jsonb default '[]') returns text language sql as $$
  select coalesce(string_agg(distinct concat_ws(' ', a ->> 'kind', a ->> 'index', a ->> 'type', a ->> 'severity'), ', '), '')
  from jsonb_array_elements(public.check_prescription(pg_temp.cons(), p_items, p_cares, '[]') -> 'alerts') a
$$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;
select pg_temp.start();
select is(pg_temp.al('[{"free_text": "AZIBACT (DCI : AZITHROMYCINE)"}]'), '', 'produit reconnu, rien à signaler');
select is(pg_temp.al('[{"free_text": "ZZMYST (DCI : ZZINCONNU + PARACETAMOL)"}]'), 'ITEM 1 UNKNOWN UNKNOWN', 'association reconnue en partie : dite');
select is(pg_temp.al('[{"free_text": "ZZMYST (DCI : ZZINCONNU)"}]'), 'ITEM 1 UNKNOWN UNKNOWN', 'non reconnu : dit une fois');
select is(pg_temp.al('[{"free_text": "COUMA (DCI : WARFARINE)"}, {"free_text": "ZZAINS (DCI : PARACETAMOL + ACECLOFENAC)"}]'), 'ITEM 2 INTERACTION STRONG',
          'anti-inflammatoire d''une association avec une antivitamine K');
select is(pg_temp.al('[{"free_text": "COUMA (DCI : WARFARINE)"}]', '[{"care_type": "MEDICATION", "label": "ZZAINS (DCI : ACECLOFENAC)"}]'),
          'CARE 1 INTERACTION STRONG', 'le plan de soins est contrôlé de la même façon');
select is(pg_temp.al('[{"free_text": "A (DCI : PARACETAMOL)"}, {"free_text": "B (DCI : PARACETAMOL)"}]'), 'ITEM 2 DUPLICATE CAUTION', 'deux marques, même principe actif');
select ok(pg_temp.al('[{"free_text": "COUMA (DCI : WARFARINE)"}, {"free_text": "ZZASP 1000mg (DCI : ACIDE ACETYLSALICYLIQUE)"}]') like '%INTERACTION STRONG%', 'alerte forte avec une antivitamine K');
select ok(pg_temp.al('[{"free_text": "Cotrimoxazole"}, {"free_text": "ZZSP (DCI : SULFAMETHOXYPYRAZINE + PYRIMETHAMINE + ARTESUNATE)"}]') like '%ITEM 2 INTERACTION STRONG%', 'deux sulfamides');
select is(pg_temp.al('[{"free_text": "ZZSP (DCI : SULFAMETHOXYPYRAZINE + PYRIMETHAMINE + ARTESUNATE)"}]'), '', 'aucune fausse interaction dans un seul produit');
select ok(pg_temp.al('[{"free_text": "DOLIPRANE (DCI : non précisée)"}]') like '%UNKNOWN%', 'composition inconnue : dite');
select lives_ok($$ select public.add_patient_allergy(pg_temp.pid(), 'Pénicilline', 'MEDICATION') $$, 'allergie notée');
select is(pg_temp.al('[{"free_text": "ZZCLOX (DCI : FLUCLOXACILLINE)"}]'), 'ITEM 1 ALLERGY STRONG', 'allergie reconnue malgré la marque');
select lives_ok($$ select public.add_patient_treatment(pg_temp.pid(), p_free_text => 'ZZMYST (DCI : ZZINCONNU + PARACETAMOL)') $$, 'traitement noté');
select is(pg_temp.al('[{"free_text": "A (DCI : AZITHROMYCINE)"}]'), 'PATIENT 0 UNKNOWN UNKNOWN', 'traitement en cours reconnu en partie : dit');

select * from finish();
rollback;
