-- =============================================================================
-- Prescrire un médicament du répertoire national — demande de Richo du 28/12/2026.
-- Le médecin cherche un médicament autorisé au Bénin par nom ou DCI, dans l'ordonnance et dans les
-- plans de soins (consultation, hospitalisation, urgences). La ligne garde le texte complet, avec la DCI :
-- « AZIBACT 500mg Comprimé pelliculé B/3 (DCI : AZITHROMYCINE) ». Une nouvelle liste importée ne change
-- donc jamais une ordonnance déjà écrite, et les contrôles lisent la DCI plutôt que la marque.
-- =============================================================================

-- Le répertoire est la copie d'une liste publique : tout le personnel de l'organisation peut le lire,
-- comme le référentiel des médicaments. L'import et son historique restent à la pharmacie.
alter policy national_products_select on public.national_products
  using (organization_id = (select app.current_organization_id()));

-- -----------------------------------------------------------------------------
-- La DCI écrite dans une ligne
-- -----------------------------------------------------------------------------

-- « … (DCI : X + Y) » → « X + Y », même suivi d'un autre texte ; null si la DCI n'est pas écrite ou pas connue.
create or replace function app.written_inn(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(nullif(btrim(coalesce(
    substring(p_text from '\(DCI : ((?:[^()]|\([^()]*\))*)\)'),
    -- Parenthèses mal fermées dans la DCI elle-même.
    substring(p_text from '\(DCI : (.*)\)'))), ''), 'non précisée')
$$;
revoke all on function app.written_inn(text) from public;

-- Texte d'une ligne pour un produit du répertoire. DCI absente ou trop longue pour tenir en 200 caractères :
-- « non précisée », jamais une DCI coupée (il manquerait un principe actif au contrôle).
create or replace function app.national_product_label(p_designation text, p_inn text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when btrim(p_inn) <> '' and length(p_designation) + length(btrim(p_inn)) + 9 <= 200
              then p_designation || ' (DCI : ' || btrim(p_inn) || ')'
              else left(p_designation, 178) || ' (DCI : non précisée)' end
$$;
revoke all on function app.national_product_label(text, text) from public;
-- Appelée par la recherche ci-dessous, soumise à la RLS.
grant execute on function app.national_product_label(text, text) to authenticated;

create or replace function public.search_national_medicines(p_query text, p_limit integer default 20)
returns table (id uuid, label text, status text, expires_on date)
language sql
stable
security invoker
set search_path = ''
as $$
  with input as materialized (
    select app.normalize_text(p_query) as text, app.search_patterns(p_query) as patterns,
           app.org_today((select app.current_organization_id())) as today
  )
  select n.id, app.national_product_label(n.designation, n.inn), app.national_product_status(n.removed_on, n.expires_on, i.today), n.expires_on
  from public.national_products n, input i
  where length(i.text) >= 2 and i.patterns <> '{}' and n.removed_on is null
    and n.search_text like all (i.patterns)
  order by app.national_product_status(n.removed_on, n.expires_on, i.today) = 'VALID' desc,
           starts_with(app.normalize_text(n.designation), i.text) or starts_with(app.normalize_text(n.inn), i.text) desc,
           n.designation, n.authorization_number
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;
comment on function public.search_national_medicines is
  'Produits du répertoire national à prescrire : texte de la ligne avec la DCI, état de l''autorisation. Les produits retirés de la liste n''y sont pas. Soumise à la RLS.';
revoke all on function public.search_national_medicines(text, integer) from public, anon;
grant execute on function public.search_national_medicines(text, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- Contrôle des contre-indications
-- -----------------------------------------------------------------------------

-- Seulement des familles que les règles couvrent déjà : reconnaître un médicament sans règle ferait croire
-- qu'il a été vérifié. À VALIDER PAR LE PHARMACIEN, comme le reste de la liste.
insert into public.medication_known_names (term, atc_code) values
  ('aceclofenac', 'M01AB16'), ('etodolac', 'M01AB08'), ('ketorolac', 'M01AB15'), ('tenoxicam', 'M01AC02'), ('lornoxicam', 'M01AC05'), ('flurbiprofene', 'M01AE09'), ('acide tiaprofenique', 'M01AE11'), ('dexketoprofene', 'M01AE17'), ('etoricoxib', 'M01AH05'), ('nimesulide', 'M01AX17'),
  ('piperacilline', 'J01CA12'), ('ticarcilline', 'J01CA13'), ('phenoxymethylpenicilline', 'J01CE02'), ('flucloxacilline', 'J01CF05'), ('sultamicilline', 'J01CR04'),
  ('cefazoline', 'J01DB04'), ('cefaclor', 'J01DC04'), ('cefoperazone', 'J01DD12'), ('cefpodoxime', 'J01DD13'), ('cefdinir', 'J01DD15'), ('cefepime', 'J01DE01'),
  ('lomefloxacine', 'J01MA07'), ('sparfloxacine', 'J01MA09'), ('moxifloxacine', 'J01MA14'), ('gemifloxacine', 'J01MA15'), ('gatifloxacine', 'J01MA16'),
  ('lymecycline', 'J01AA04'), ('minocycline', 'J01AA08'), ('tobramycine', 'J01GB01'), ('neomycine', 'J01GB05'), ('netilmicine', 'J01GB07'),
  ('sulfadiazine', 'J01EC02'),
  -- Sulfalène : n'existe ici qu'associé à la pyriméthamine contre le paludisme, mêmes règles que la sulfadoxine.
  ('sulfalene', 'P01BD51'), ('sulfamethoxypyrazine', 'P01BD51'), ('sulfamethoxypyramine', 'P01BD51'), ('pyrimethamine', 'P01BD01'),
  ('ornidazole', 'P01AB03'), ('secnidazole', 'P01AB07'), ('artemisinine', 'P01BE01'),
  ('valproate', 'N03AG01'), ('oxcarbazepine', 'N03AF02'),
  ('quinapril', 'C09AA06'), ('benazepril', 'C09AA07'), ('fosinopril', 'C09AA09'), ('trandolapril', 'C09AA10'), ('olmesartan', 'C09CA08'),
  ('pravastatine', 'C10AA03'), ('fluvastatine', 'C10AA04'), ('pitavastatine', 'C10AA08'), ('glipizide', 'A10BB07'),
  ('oxazepam', 'N05BA04'), ('clorazepate', 'N05BA05'), ('lorazepam', 'N05BA06'), ('prazepam', 'N05BA11'),
  ('triamcinolone', 'H02AB08'), ('chlorpheniramine', 'R06AB04'), ('fer', 'B03AA07'), ('fumarate ferreux', 'B03AA02'),
  -- La liste nationale écrit « acide acétylsalicylique » : mêmes règles que « aspirine », quelle que soit la dose.
  ('acide acetylsalicylique', 'N02BA01'),
  ('rivaroxaban', 'B01AF01'), ('apixaban', 'B01AF02'), ('prasugrel', 'B01AC22'), ('ticagrelor', 'B01AC24'),
  ('indapamide', 'C03BA11'), ('chlortalidone', 'C03BA04'), ('torasemide', 'C03CA04'), ('labetalol', 'C07AG01'), ('lercanidipine', 'C08CA13'), ('zofenopril', 'C09AA15'),
  ('carteolol', 'S01ED05'), ('fentanyl', 'N02AB03'), ('risperidone', 'N05AX08'), ('deflazacort', 'H02AB13'),
  ('acemetacine', 'M01AB11'), ('fenoprofene', 'M01AE04'), ('roxithromycine', 'J01FA06'), ('voriconazole', 'J02AC03'),
  ('gentamycine', 'J01GB03'), ('mynocycline', 'J01AA08'), ('methylergonovine', 'G02AB01');

-- Identique, mais lit la DCI quand elle est écrite (une marque peut contenir un autre nom), et ce qui a été
-- ajouté après elle. Une seule spécialité peut réunir plus de quatre codes : la limite ne vaut que sans DCI.
create or replace function app.recognize_drugs(p_organization_id uuid, p_text text)
returns table (atc_code text, ingredients text[])
language sql
stable
set search_path = ''
as $$
  with t as (select app.words(case when app.written_inn(p_text) is null then p_text else split_part(p_text, '(DCI : ', 2) end) as w)
  select distinct m.atc_code::text, m.ingredients
  from public.medications m, t
  where m.organization_id = p_organization_id and m.atc_code is not null and cardinality(m.ingredients) > 0
    and not exists (select 1 from unnest(m.ingredients) i where strpos(t.w, app.words(i)) = 0)
  union
  select k.atc_code::text, array[k.term::text]
  from public.medication_known_names k, t
  where strpos(t.w, ' ' || k.term || ' ') > 0
  order by 1, 2 limit case when app.written_inn(p_text) is null then 4 else 20 end
$$;

-- Principes actifs d'une DCI écrite (« X + Y ») que rien ne reconnaît. L'acide clavulanique n'y est pas : il
-- accompagne toujours une pénicilline ou une céphalosporine, et ce sont leurs règles qui comptent.
create or replace function app.unknown_ingredients(p_organization_id uuid, p_text text)
returns setof text
language sql
stable
set search_path = ''
as $$
  with known as materialized (
    select app.words(i) as w from app.recognize_drugs(p_organization_id, p_text) r cross join lateral unnest(r.ingredients) i
  )
  select distinct btrim(x) from regexp_split_to_table(app.written_inn(p_text), '\+') x
  where btrim(x) <> '' and not exists (select 1 from known k where strpos(app.words(x), k.w) > 0)
    and app.words(x) !~ ' (acide clavulanique|clavulanate) '
  union
  -- Marque reconnue, mais liste nationale sans DCI ou DCI trop longue : il peut contenir autre chose.
  select 'le reste de sa composition' where p_text like '%(DCI : non précisée)%'
$$;
revoke all on function app.unknown_ingredients(uuid, text) from public;

-- Identique, plus : une association reconnue en partie est signalée.
-- p_lines : [{"kind": "ITEM" | "CARE", "index": 1, "medication_id"?, "text"?, "other"? (soin qui n'est pas un médicament)}] ; p_diagnoses : [{"code"?, "text"}].
-- « PATIENT » (rang 0) : ce que le contrôle n'a pas pu lire dans le dossier.
-- Rend [{"kind", "index", "rule", "type", "severity", "message", "source"}], les plus graves d'abord.
create or replace function app.prescription_alerts(p_consultation public.consultations, p_lines jsonb, p_diagnoses jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with today as (select app.org_today(p_consultation.organization_id) as d),
  patient as (
    select p.gender,
           case when p.birth_date is not null then
             (extract(year from age(t.d, p.birth_date)) * 12 + extract(month from age(t.d, p.birth_date)))::integer end as months
    from public.patients p, today t where p.id = p_consultation.patient_id
  ),
  lines as (
    select l ->> 'kind' as kind, (l ->> 'index')::integer as idx,
           (l ->> 'index')::integer + case when l ->> 'kind' = 'CARE' then 100 else 0 end as rank,
           m.id as medication_id, m.atc_code::text as atc, m.ingredients,
           case when l ->> 'kind' = 'CARE' then coalesce(l ->> 'text', m.name) else coalesce(m.name, l ->> 'text') end as name,
           coalesce((l ->> 'other')::boolean, false) as other
    from jsonb_array_elements(p_lines) l
    left join public.medications m on m.id = (l ->> 'medication_id')::uuid and m.organization_id = p_consultation.organization_id
  ),
  drugs as (
    select l.kind, l.idx, l.rank, l.name, l.atc, l.ingredients from lines l where l.atc is not null
    union
    -- Le nom d'un soin compte aussi, même quand un produit est choisi.
    select l.kind, l.idx, l.rank, l.name, r.atc_code, r.ingredients
    from lines l cross join lateral app.recognize_drugs(p_consultation.organization_id, l.name) r
    where l.atc is null or l.kind = 'CARE'
  ),
  -- Ce que le patient prend déjà.
  taken as (
    select m.atc_code::text as atc, m.ingredients, m.name::text as name, 'traitement en cours' as origin, null::integer as too_early
    from public.patient_treatments x join public.medications m on m.id = x.medication_id
    where x.patient_id = p_consultation.patient_id and x.status = 'ACTIVE' and m.atc_code is not null
    union all
    select r.atc_code, r.ingredients, x.free_text, 'traitement en cours', null
    from public.patient_treatments x cross join lateral app.recognize_drugs(p_consultation.organization_id, x.free_text) r
    where x.patient_id = p_consultation.patient_id and x.status = 'ACTIVE'
    union all
    select coalesce(m.atc_code, r.atc_code), coalesce(m.ingredients, r.ingredients), coalesce(m.name, i.free_text),
           'ordonnance du ' || to_char(app.org_date(o.organization_id, o.prescription_date), 'DD/MM/YYYY'),
           app.org_date(o.organization_id, o.prescription_date) + app.duration_days(i.duration)
             - least(7, app.duration_days(i.duration) / 4) - t.d
    from public.prescriptions o
    join public.prescription_items i on i.prescription_id = o.id
    left join public.medications m on m.id = i.medication_id
    left join lateral app.recognize_drugs(o.organization_id, i.free_text) r on i.free_text is not null
    cross join today t
    where o.patient_id = p_consultation.patient_id and o.organization_id = p_consultation.organization_id
      and o.status = 'SIGNED' and o.consultation_id <> p_consultation.id
      and app.has_permission('consultation.view', o.facility_id)
      and app.org_date(o.organization_id, o.prescription_date) + app.duration_days(i.duration) >= t.d
      and coalesce(m.atc_code, r.atc_code) is not null
    union all
    select coalesce(m.atc_code, r.atc_code), coalesce(m.ingredients, r.ingredients), c.label, 'feuille de soins', 999
    from public.consultation_cares c
    left join public.pharmacy_products x on x.id = c.product_id
    left join public.medications m on m.id = x.medication_id
    left join lateral app.recognize_drugs(c.organization_id, c.label) r on m.id is null
    cross join today t
    where c.patient_id = p_consultation.patient_id and c.organization_id = p_consultation.organization_id
      and c.status = 'ACTIVE' and c.care_type in ('MEDICATION', 'INFUSION') and c.consultation_id <> p_consultation.id
      and app.has_permission('consultation.view', c.facility_id)
      and coalesce(c.starts_on, app.org_date(c.organization_id, c.activated_at))
          + (c.sessions_planned * coalesce(c.interval_hours, 24)) / 24 + 1 >= t.d
      and coalesce(m.atc_code, r.atc_code) is not null
  ),
  allergies as (
    select a.substance, a.category, a.atc_code::text as atc, app.words(a.substance) as w,
           array(select r.atc_code from app.recognize_drugs(p_consultation.organization_id, a.substance) r) as known
    from public.patient_allergies a
    where a.patient_id = p_consultation.patient_id and a.status = 'ACTIVE'
  ),
  -- Maladies : ce qui est posé aujourd'hui, les antécédents (sauf familiaux), les consultations passées.
  conditions as (
    select d ->> 'code' as code, app.affirmed_words(d ->> 'text') as w, d ->> 'text' as label, 0 as days, true as now, false as history
    from jsonb_array_elements(p_diagnoses) d
    union all
    -- Un antécédent vaut pour toujours, sauf pour les maladies qui passent : clos, ou daté d'une autre année, il ne compte plus.
    select g.code, app.affirmed_words(h.label), h.label,
           case when h.status <> 'ACTIVE' or coalesce(h.onset_year, substring(h.label from '(?:19|20)\d\d')::integer) < extract(year from t.d)
                then 9999 else t.d - app.org_date(h.organization_id, h.recorded_at) end, false, true
    from public.patient_history_items h left join public.diagnoses g on g.id = h.diagnosis_id cross join today t
    where h.patient_id = p_consultation.patient_id and h.status <> 'ENTERED_IN_ERROR' and h.category <> 'FAMILY'
    union all
    select g.code, app.affirmed_words(coalesce(d.free_text, g.name)), coalesce(d.free_text, g.name),
           t.d - app.org_date(c.organization_id, c.consultation_date), false, false
    from public.consultations c
    join public.consultation_diagnoses d on d.consultation_id = c.id
    left join public.diagnoses g on g.id = d.diagnosis_id
    cross join today t
    where c.patient_id = p_consultation.patient_id and c.organization_id = p_consultation.organization_id
      and c.status = 'SIGNED' and c.id <> p_consultation.id
      and app.has_permission('consultation.view', c.facility_id)
  ),
  -- Grossesse suivie, ou posée comme diagnostic, codé ou écrit en clair (terme alors inconnu).
  pregnancy as (
    select min(x.weeks) as weeks, bool_or(x.pregnant) as pregnant
    from (
      select app.gestational_age_days(g, t.d) / 7 as weeks, true as pregnant
      from public.pregnancies g, today t
      where g.patient_id = p_consultation.patient_id and g.status = 'ONGOING'
        and coalesce(g.expected_due_date, g.lmp_date + 280, app.org_date(g.organization_id, g.created_at) + 280) >= t.d - 21
      union all
      select null, true from conditions c
      where (c.now and c.code is null and c.w ~ ' (grossesse|enceinte|gravid)' and c.w !~ '(extra uterine|desir|negati|contracept|arret|post partum)')
         or (c.now and c.code ~ '^(Z3[345]|Z32\.1|O1|O2|O3|O4[0-8]|O98|O99)')
         -- Vue enceinte à une consultation des neuf derniers mois, sans suivi ouvert puis clos ni issue notée depuis.
         or (not c.history and not c.now and c.days <= 250 and c.code ~ '^(Z3[45]|Z32\.1|O1[0-6]|O2|O3|O4[0-8])'
             and not exists (select 1 from conditions e where not e.history and e.days <= c.days and e.code ~ '^(O0|O7|O8|Z39|Z37)')
             and not exists (select 1 from public.pregnancies g where g.patient_id = p_consultation.patient_id and g.status <> 'ONGOING'
                             and g.created_at > now() - interval '300 days'))
    ) x
  ),
  raw as (
    -- Allergie : la substance même, son code, ou sa famille.
    select d.kind, d.idx, 'ALLERGIE' as rule, 'ALLERGY' as type, 'STRONG' as severity,
           d.name || ' : allergie notée au dossier (' || a.substance || ').' as message, null::text as source
    from drugs d join allergies a
      on (a.atc is not null and starts_with(d.atc, a.atc)) or d.atc = any (a.known)
      or exists (select 1 from unnest(d.ingredients) i where strpos(a.w, app.words(i)) > 0)
    union
    select d.kind, d.idx, r.code, r.kind, r.severity, d.name || ' : allergie notée au dossier (' || a.substance || '). ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'ALLERGY' and app.atc_in(d.atc, r.atc_a)
    join allergies a on (a.atc is not null and app.atc_in(a.atc, r.atc_b))
      or exists (select 1 from unnest(a.known) k where app.atc_in(k, r.atc_b))
      or exists (select 1 from unnest(r.terms) x where strpos(a.w, ' ' || x) > 0)
    union
    select d.kind, d.idx, r.code, r.kind,
           -- Règle du début de grossesse et terme inconnu : à vérifier, sans exiger une raison.
           case when g.weeks is null and r.range_to is not null then 'CAUTION' else r.severity end,
           d.name || ', grossesse' || coalesce(' (' || g.weeks || ' semaines)', ' (terme inconnu, à préciser)') || '. ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'PREGNANCY' and app.atc_in(d.atc, r.atc_a)
    join pregnancy g on g.pregnant
      -- Terme inconnu : toutes les règles s'appliquent.
      and (g.weeks is null or (g.weeks >= coalesce(r.range_from, 0) and g.weeks < coalesce(r.range_to, 99)))
    union
    select d.kind, d.idx, r.code, r.kind, r.severity, d.name || '. ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'CHILDBEARING' and app.atc_in(d.atc, r.atc_a)
    join patient p on p.gender = 'F' and p.months >= r.range_from and p.months < r.range_to
    where not exists (select 1 from pregnancy g where g.pregnant)
    union
    select d.kind, d.idx, r.code, r.kind, r.severity, d.name || '. ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'AGE' and app.atc_in(d.atc, r.atc_a)
    join patient p on p.months >= coalesce(r.range_from, 0) and p.months < coalesce(r.range_to, 9999)
    union
    select d.kind, d.idx, r.code, r.kind, r.severity, d.name || ', patient avec « ' || min(c.label) || ' ». ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'CONDITION' and app.atc_in(d.atc, r.atc_a)
    join conditions c on (c.days <= r.lookback_days or (c.history and r.lookback_days > 31))
      and (exists (select 1 from unnest(r.icd) x where starts_with(c.code, x))
           or (c.code is null and exists (select 1 from unnest(r.terms) x where strpos(c.w, ' ' || x) > 0)))
    group by d.kind, d.idx, r.code, r.kind, r.severity, d.name, r.message, r.source
    union
    -- Associations, une seule alerte par règle : avec les lignes d'avant (ou un autre médicament écrit sur la même ligne)…
    select d.kind, d.idx, r.code, r.kind, r.severity,
           d.name || case when bool_and(o.same_line) then '. ' else ' avec ' || string_agg(distinct o.label, ', ') filter (where not o.same_line) || '. ' end
             || r.message, r.source
    from drugs d
    cross join lateral (
      select x.atc, x.ingredients, x.name as label, x.rank = d.rank as same_line from drugs x
      where x.rank < d.rank or (x.rank = d.rank and x.atc < d.atc)
      union all
      -- … et avec ce que le patient prend déjà, sauf ce qui est renouvelé ici (déjà comparé entre les lignes).
      select k.atc, k.ingredients, k.name || ' (' || k.origin || ')', false from taken k
      where not exists (select 1 from drugs x where x.atc = k.atc)
    ) o
    join public.medication_safety_rules r on r.kind = 'INTERACTION'
      and ((app.atc_in(d.atc, r.atc_a) and app.atc_in(o.atc, r.atc_b)) or (app.atc_in(d.atc, r.atc_b) and app.atc_in(o.atc, r.atc_a)))
    where o.atc <> d.atc and not o.ingredients && d.ingredients
    group by d.kind, d.idx, r.code, r.kind, r.severity, d.name, r.message, r.source
    union
    -- Même principe actif deux fois (les solutés de perfusion se répètent sans danger).
    select d.kind, d.idx, 'DOUBLON', 'DUPLICATE', 'CAUTION',
           d.name || ' et ' || o.name || ' contiennent le même principe actif : vérifier la dose totale.', null
    from drugs d join drugs o on o.rank < d.rank and (o.ingredients && d.ingredients or o.atc = d.atc)
    -- Deux insulines, ou l'artésunate injectable puis son relais en comprimés : habituels.
    where not app.atc_in(d.atc, '{B05,A07CA,A10A}') and not app.atc_in(o.atc, '{B05,A07CA,A10A}')
      and not (d.atc <> o.atc and app.atc_in(d.atc, '{P01BE,P01BF}') and app.atc_in(o.atc, '{P01BE,P01BF}'))
    union
    select d.kind, d.idx, 'DOUBLON', 'DUPLICATE', 'CAUTION',
           d.name || ' : déjà prescrit (' || o.origin || ') et encore en cours. Vérifier la dose totale.', null
    -- Renouveler à la fin (dernier quart, une semaine au plus) est normal.
    from drugs d join taken o on o.too_early > 0 and (o.ingredients && d.ingredients or o.atc = d.atc)
    where not app.atc_in(d.atc, '{B05,A07CA,A10A}')
      and not (d.atc <> o.atc and app.atc_in(d.atc, '{P01BE,P01BF}') and app.atc_in(o.atc, '{P01BE,P01BF}'))
    union
    select l.kind, l.idx, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           l.name || ' : médicament non reconnu, aucune vérification automatique n''a été faite.', null
    from lines l where l.name is not null and not l.other and not exists (select 1 from drugs d where d.rank = l.rank)
    union
    select l.kind, l.idx, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           l.name || ' : trop de médicaments sur une seule ligne, tous n''ont pas été vérifiés. Écrivez-en un par ligne.', null
    from lines l where app.written_inn(l.name) is null and (select count(*) from drugs d where d.rank = l.rank) >= 4
    union
    -- Association dont une partie seulement est reconnue : le reste n'a pas été vérifié.
    select l.kind, l.idx, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           l.name || ' : « ' || string_agg(u, ' », « ' order by u) || ' » non reconnu, ses contre-indications n''ont pas été vérifiées.', null
    from lines l cross join lateral app.unknown_ingredients(p_consultation.organization_id, l.name) u
    where not l.other and l.medication_id is null and exists (select 1 from drugs d where d.rank = l.rank)
    group by l.kind, l.idx, l.rank, l.name
    union
    select 'PATIENT', 0, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           'Traitement en cours « ' || x.free_text || ' » : « ' || string_agg(u, ' », « ' order by u)
             || ' » non reconnu, ses interactions n''ont pas été vérifiées.', null
    from public.patient_treatments x cross join lateral app.unknown_ingredients(p_consultation.organization_id, x.free_text) u
    where x.patient_id = p_consultation.patient_id and x.status = 'ACTIVE'
      and exists (select 1 from app.recognize_drugs(p_consultation.organization_id, x.free_text))
      and exists (select 1 from lines l where not l.other)
    group by x.id, x.free_text
    union
    select 'PATIENT', 0, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           'Traitement en cours « ' || coalesce(m.name, x.free_text) || ' » non reconnu : ses interactions n''ont pas été vérifiées.', null
    from public.patient_treatments x left join public.medications m on m.id = x.medication_id
    where x.patient_id = p_consultation.patient_id and x.status = 'ACTIVE' and m.atc_code is null
      and not exists (select 1 from app.recognize_drugs(p_consultation.organization_id, coalesce(m.name, x.free_text)))
      and exists (select 1 from lines l where not l.other)
    union
    select 'PATIENT', 0, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           'Allergie « ' || a.substance || ' » non reconnue : comparez vous-même avec l''ordonnance.', null
    from allergies a
    where a.category in ('MEDICATION', 'OTHER') and a.atc is null and cardinality(a.known) = 0
      and not exists (select 1 from public.medication_safety_rules r, unnest(r.terms) x where r.kind = 'ALLERGY' and strpos(a.w, ' ' || x) > 0)
      and exists (select 1 from lines l where not l.other)
    union
    select 'PATIENT', 0, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN', 'Date de naissance inconnue : les règles liées à l''âge n''ont pas été vérifiées.', null
    from patient p where p.months is null and exists (select 1 from lines l where not l.other)
  ),
  -- Une famille déjà signalée pour la substance même n'est pas répétée ; la précaution s'efface devant l'alerte forte.
  kept as (
    select r.* from raw r
    where not (r.type = 'ALLERGY' and r.rule <> 'ALLERGIE'
               and exists (select 1 from raw s where s.kind = r.kind and s.idx = r.idx and s.rule = 'ALLERGIE'))
      and not (r.type = 'PREGNANCY' and r.severity = 'CAUTION'
               and exists (select 1 from raw s where s.kind = r.kind and s.idx = r.idx and s.type = 'PREGNANCY' and s.severity = 'STRONG'))
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', k.kind, 'index', k.idx, 'rule', k.rule, 'type', k.type, 'severity', k.severity,
                                               'message', k.message, 'source', k.source)
                            order by array_position(array['STRONG', 'CAUTION', 'UNKNOWN'], k.severity), k.kind desc, k.idx, k.rule, k.message),
                  '[]'::jsonb)
  from kept k
$$;

-- -----------------------------------------------------------------------------
-- Même médicament deux fois (hospitalisation, urgences, feuille de soins)
-- -----------------------------------------------------------------------------
-- Identique, mais lit la DCI écrite, reconnaît un nom du référentiel, et ne tient plus compte des accents
-- (« PARACETAMOL » et « Paracétamol »), de l'ordre des principes actifs, ni du sel (« chlorhydrate de … »).
-- Les solutés gardent leur nom : « Glucose 5 % » et « Glucose 30 % » ne sont pas le même soin.
create or replace function app.care_drug_key(p_product_id uuid, p_label text)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select string_agg(y.part, ' + ' order by y.part)
     from regexp_split_to_table(app.normalize_text(coalesce(
            (select nullif(btrim(p.inn), '') from public.pharmacy_products p where p.id = p_product_id),
            case when p_product_id is null then coalesce(
              app.written_inn(p_label),
              (select min(m.generic_name) from public.medications m
               where app.normalize_text(m.name) = app.normalize_text(p_label) and m.atc_code not like 'B05%'),
              p_label) end)), '\+') x
     cross join lateral (select btrim(regexp_replace(btrim(x),
       '^(di)?(chlorhydrate|phosphate|maleate|mesylate|besylate) (de |d'')(?!(sodium|potassium|calcium|magnesium|aluminium))', '')) as part) y
     where y.part <> ''),
    'product:' || p_product_id::text, app.normalize_text(p_label))
$$;
