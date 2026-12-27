-- =============================================================================
-- Référentiels médicaux (observation A4 de Richo, 26/12/2026).
--   * diagnostics : autres noms (« HTA », « palu ») pour retrouver un code ;
--   * médicaments : code ATC de l'OMS et principes actifs (contre-indications, échanges) ;
--   * laboratoire : code LOINC des examens et des paramètres (échanges) ;
--   * recherche côté serveur : les listes peuvent dépasser les 1000 lignes que l'API renvoie.
-- Les listes elles-mêmes sont dans supabase/seeds/references.sql.
-- =============================================================================

alter table public.diagnoses
  add column synonyms varchar(300) check (btrim(synonyms) <> ''),
  -- Le code est cherché avec et sans son point : « B50.9 » ou « B509 ».
  add column search_text text generated always as (
    app.normalize_text(code || ' ' || replace(code, '.', '') || ' ' || name || ' ' || coalesce(synonyms, ''))
  ) stored;
comment on column public.diagnoses.synonyms is 'Autres noms et abréviations, séparés par des virgules (recherche seulement).';

alter table public.medications
  -- Niveau 5 de l'ATC (substance), ou niveau 4 quand la substance n'a pas de code (ex. SRO : A07CA).
  add column atc_code varchar(7) check (atc_code ~ '^[A-Z][0-9]{2}[A-Z]{2}([0-9]{2})?$'),
  add column ingredients text[] not null default '{}',
  add column source varchar(50) check (btrim(source) <> ''),
  add column search_text text generated always as (
    app.normalize_text(name || ' ' || generic_name || ' ' || code)
  ) stored;
comment on column public.medications.atc_code is 'Code ATC de l''OMS (classe et substance).';
comment on column public.medications.ingredients is
  'Principes actifs, un par élément, en minuscules sans accents (contrôle des allergies et contre-indications).';
comment on column public.medications.source is
  'Liste officielle où figure la molécule (LNME-BJ-2018 : médicaments essentiels du Bénin, 8e édition).';

-- Chiffre de contrôle LOINC (modulo 10) : refuse une faute de frappe.
create or replace function app.is_loinc(p_code text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_code ~ '^[1-9][0-9]{0,6}-[0-9]$'
     and (select (10 - sum(case when d.rank % 2 = 1 then d.digit * 2 / 10 + d.digit * 2 % 10 else d.digit end) % 10) % 10
          from (select c.digit::integer as digit, row_number() over (order by c.place desc) as rank
                from regexp_split_to_table(split_part(p_code, '-', 1), '') with ordinality as c (digit, place)
                where c.digit ~ '^[0-9]$') d)
         = nullif(regexp_replace(split_part(p_code, '-', 2), '[^0-9]', '', 'g'), '')::bigint
$$;
comment on function app.is_loinc(text) is 'Vrai si le code LOINC est bien formé et son chiffre de contrôle juste.';

alter table public.lab_tests
  add column loinc_code varchar(10) check (app.is_loinc(loinc_code));
alter table public.lab_test_parameters
  add column loinc_code varchar(10) check (app.is_loinc(loinc_code));
comment on column public.lab_tests.loinc_code is 'Code LOINC du bilan (loinc.org), vide sans correspondance sûre.';
comment on column public.lab_test_parameters.loinc_code is 'Code LOINC du paramètre (loinc.org), vide sans correspondance sûre.';

-- -----------------------------------------------------------------------------
-- Recherche : tous les mots doivent être trouvés (5 au plus), sans accents ni majuscules.
-- Ordre : code exact, code qui commence ainsi, nom qui commence ainsi, puis ressemblance.
-- -----------------------------------------------------------------------------
create or replace function app.search_patterns(p_query text)
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(array_agg('%' || replace(replace(replace(w.word, '\', '\\'), '%', '\%'), '_', '\_') || '%'), '{}')
  from (select word
        from (select btrim(part, ',;:.()«»"''') as word, place
              from regexp_split_to_table(app.normalize_text(p_query), ' ') with ordinality as s (part, place)) t
        where word <> '' order by place limit 5) w
$$;
comment on function app.search_patterns(text) is 'Motifs LIKE d''une recherche : un par mot, caractères spéciaux neutralisés.';

create or replace function public.search_diagnoses(p_query text, p_limit integer default 20)
returns setof public.diagnoses
language sql
stable
security invoker
set search_path = ''
as $$
  with input as (select app.normalize_text(p_query) as text, app.search_patterns(p_query) as patterns)
  select d.*
  from public.diagnoses d, input i
  where length(i.text) >= 2
    and i.patterns <> '{}'
    and d.is_active
    and d.search_text like all (i.patterns)
  order by replace(lower(d.code), '.', '') = replace(i.text, '.', '') desc,
           starts_with(replace(lower(d.code), '.', ''), replace(i.text, '.', '')) desc,
           starts_with(app.normalize_text(d.name), i.text) desc,
           extensions.word_similarity(i.text, d.search_text) desc,
           d.code
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;
comment on function public.search_diagnoses is
  'Diagnostics actifs dont le code, le nom ou un autre nom contient tous les mots. Soumise à la RLS.';

create or replace function public.search_medications(p_query text, p_limit integer default 20)
returns setof public.medications
language sql
stable
security invoker
set search_path = ''
as $$
  with input as (select app.normalize_text(p_query) as text, app.search_patterns(p_query) as patterns)
  select m.*
  from public.medications m, input i
  where length(i.text) >= 2
    and i.patterns <> '{}'
    and m.is_active
    and m.search_text like all (i.patterns)
  order by starts_with(app.normalize_text(m.name), i.text) desc,
           extensions.word_similarity(i.text, m.search_text) desc,
           m.name
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;
comment on function public.search_medications is
  'Médicaments actifs dont le nom, la DCI ou le code contient tous les mots. Soumise à la RLS.';

revoke all on function app.is_loinc(text), app.search_patterns(text),
                       public.search_diagnoses(text, integer), public.search_medications(text, integer)
  from public, anon;
-- is_loinc sert dans des contraintes CHECK : elles s'exécutent avec le rôle qui écrit.
grant execute on function app.is_loinc(text), app.search_patterns(text) to authenticated, service_role;
grant execute on function public.search_diagnoses(text, integer), public.search_medications(text, integer)
  to authenticated, service_role;
