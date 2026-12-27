-- =============================================================================
-- Majuscules (registre n°10, décision du 27/12/2026)
--   * noms de personnes : majuscule au début de chaque mot, aussi après un trait d'union ou une
--     apostrophe (N'Dri, D'Almeida) ; le reste du mot n'est pas touché, ni « de » dans « Bébé de Aïcha » ;
--   * titres et libellés saisis : première lettre en majuscule. Un sigle qui commence par une
--     minuscule suivie d'une majuscule reste tel quel (pH, hCG, pCO2).
-- Un déclencheur pose la règle quel que soit l'écran ou la RPC. En modification, seul un texte
-- qui change est repris : un document signé n'est jamais retouché.
-- =============================================================================

create function app.capitalize_first(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_text ~ '^[[:lower:]][[:upper:]]' then p_text
              else upper(left(p_text, 1)) || substr(p_text, 2) end
$$;
comment on function app.capitalize_first is 'Première lettre en majuscule, sauf sigle (pH, hCG) ; le reste est inchangé.';

create function app.capitalize_person(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select string_agg(case when m.rank > 1 and m.part[1] in ('de', 'du', 'des', 'et') then m.part[1]
                         else upper(left(m.part[1], 1)) || substr(m.part[1], 2) end || m.part[2], '' order by m.rank)
  from regexp_matches(p_text, '([^[:space:]''’ʼ-]*)([[:space:]''’ʼ-]|$)', 'g') with ordinality as m (part, rank)
$$;
comment on function app.capitalize_person is 'Majuscule au début de chaque mot d''un nom, aussi après un trait d''union ou une apostrophe.';

-- Arguments : « person:colonne » (nom de personne) ou « colonne » (titre, libellé).
create function app.capitalize_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_new     jsonb := to_jsonb(new);
  v_old     jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_changes jsonb := '{}';
  v_arg     text;
  v_column  text;
  v_value   text;
  v_clean   text;
begin
  foreach v_arg in array tg_argv loop
    v_column := replace(v_arg, 'person:', '');
    v_value := v_new ->> v_column;
    if v_value is null or v_value is not distinct from v_old ->> v_column then
      continue;
    end if;
    v_clean := case when v_arg like 'person:%' then app.capitalize_person(v_value) else app.capitalize_first(v_value) end;
    if v_clean is distinct from v_value then
      v_changes := v_changes || jsonb_build_object(v_column, v_clean);
    end if;
  end loop;
  if v_changes <> '{}' then
    new := jsonb_populate_record(new, v_changes);
  end if;
  return new;
end;
$$;
revoke all on function app.capitalize_first(text), app.capitalize_person(text), app.capitalize_columns() from public;
grant execute on function app.capitalize_first(text), app.capitalize_person(text) to authenticated, service_role;

do $$
declare
  t record;
begin
  for t in
    select * from (values
      -- Personnes
      ('patients',                   array['person:first_name', 'person:middle_name', 'birth_place', 'nationality', 'occupation']),
      ('patient_contacts',           array['person:name', 'relationship']),
      ('patient_insurances',         array['subscriber_name']),
      ('employees',                  array['person:first_name', 'person:last_name', 'person:emergency_contact_name',
                                           'emergency_contact_relation', 'birth_place', 'nationality']),
      ('employee_qualifications',    array['title', 'issuer']),
      ('profiles',                   array['person:display_name']),
      ('surgery_team_members',       array['person:external_name']),
      ('insurers',                   array['name', 'person:correspondent_name']),
      ('pharmacy_suppliers',         array['name', 'person:contact_name']),
      -- Établissement
      ('departments',                array['name']),
      ('services',                   array['name']),
      ('rooms',                      array['name']),
      ('operating_rooms',            array['name']),
      ('delivery_rooms',             array['name']),
      ('cash_registers',             array['name']),
      -- Catalogues et réglages
      ('service_catalog',            array['name']),
      ('lab_tests',                  array['name']),
      ('lab_test_parameters',        array['name']),
      ('imaging_exams',              array['name']),
      ('surgical_procedures',        array['name']),
      ('pharmacy_products',          array['name', 'brand_name']),
      ('emergency_triage_signs',     array['name']),
      ('positions',                  array['name']),
      ('shift_types',                array['name']),
      ('leave_types',                array['name']),
      ('allowance_types',            array['name']),
      ('public_holidays',            array['name']),
      ('payroll_inputs',             array['label']),
      ('asset_categories',           array['name']),
      ('assets',                     array['name']),
      ('accounting_accounts',        array['account_name']),
      ('accounting_third_parties',   array['name']),
      ('accounting_entry_templates', array['name']),
      ('purchase_request_items',     array['description']),
      -- Libellés du dossier médical
      ('patient_allergies',          array['substance']),
      ('patient_history_items',      array['label']),
      ('patient_treatments',         array['free_text']),
      ('consultation_diagnoses',     array['free_text']),
      ('prescription_items',         array['free_text']),
      ('consultation_cares',         array['label']),
      ('care_orders',                array['label']),
      ('emergency_cares',            array['label'])
    ) as v (table_name, columns)
  loop
    -- « a_ » : passe avant les contrôles de la table.
    execute format('create trigger a_capitalize before insert or update on public.%I
                      for each row execute function app.capitalize_columns(%s)',
                   t.table_name, (select string_agg(quote_literal(c), ', ' order by n) from unnest(t.columns) with ordinality as u (c, n)));
  end loop;
end;
$$;

-- Noms déjà enregistrés (les documents médicaux ne sont pas retouchés).
update public.patients
set first_name = app.capitalize_person(first_name), middle_name = app.capitalize_person(middle_name)
where first_name is distinct from app.capitalize_person(first_name)
   or middle_name is distinct from app.capitalize_person(middle_name);
update public.patient_contacts set name = app.capitalize_person(name)
where name is distinct from app.capitalize_person(name);
update public.profiles set display_name = app.capitalize_person(display_name)
where display_name is distinct from app.capitalize_person(display_name);
