-- =============================================================================
-- Laboratoire : réponses de Richo du 27/12 au registre des questions.
--  n°72 : deux tubes citrate distincts, 1:4 (VS) et 1:9 (coagulation).
--  n°86 : méthode ou automate et commentaire d'interprétation par examen, valeur proposée par
--         défaut pour un paramètre à liste, historique des changements du catalogue.
--  n°87 : nombre de demandes en cours touchées avant de retirer un examen ou un paramètre.
--  n°67/78 (décision du 27/12) : bornes « impossibles » par paramètre numérique, refusées à la
--         saisie ; une valeur inhabituelle mais possible garde le simple signalement.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- n°72 : BLOOD_CITRATE devient BLOOD_CITRATE_ESR (1:4, VS) ou BLOOD_CITRATE_COAG (1:9).
-- Un examen existant est classé VS s'il s'agit de la vitesse de sédimentation, sinon
-- coagulation ; un tube déjà prélevé prend le type de ses examens (un ancien tube qui portait à la
-- fois une VS et une coagulation est classé 1:9 : seul l'étiquetage des anciennes données change).
-- -----------------------------------------------------------------------------
alter table public.lab_tests drop constraint lab_tests_sample_type_check;
alter table public.lab_samples drop constraint lab_samples_sample_type_check;

alter table public.lab_tests disable trigger guard_lab;
alter table public.lab_samples disable trigger guard_lab;

update public.lab_tests
   set sample_type = case when code = 'VS' or name ~* 's[ée]dimentation' then 'BLOOD_CITRATE_ESR'
                          else 'BLOOD_CITRATE_COAG' end
 where sample_type = 'BLOOD_CITRATE';

update public.lab_samples s
   set sample_type = coalesce((select min(t.sample_type) from public.lab_order_items i
                               join public.lab_tests t on t.id = i.lab_test_id
                               where i.sample_id = s.id and t.sample_type like 'BLOOD_CITRATE_%'),
                              'BLOOD_CITRATE_COAG')
 where sample_type = 'BLOOD_CITRATE';

alter table public.lab_tests enable trigger guard_lab;
alter table public.lab_samples enable trigger guard_lab;

alter table public.lab_tests add constraint lab_tests_sample_type_check
  check (sample_type in ('BLOOD_EDTA', 'BLOOD_DRY', 'BLOOD_CITRATE_ESR', 'BLOOD_CITRATE_COAG', 'BLOOD_FLUORIDE',
                         'CAPILLARY', 'URINE', 'STOOL', 'SWAB', 'OTHER'));
alter table public.lab_samples add constraint lab_samples_sample_type_check
  check (sample_type in ('BLOOD_EDTA', 'BLOOD_DRY', 'BLOOD_CITRATE_ESR', 'BLOOD_CITRATE_COAG', 'BLOOD_FLUORIDE',
                         'CAPILLARY', 'URINE', 'STOOL', 'SWAB', 'OTHER'));

-- -----------------------------------------------------------------------------
-- n°86 : nouveaux champs du catalogue.
-- -----------------------------------------------------------------------------
alter table public.lab_tests
  add column method         varchar(100) check (btrim(method) <> ''),
  add column interpretation varchar(1000) check (btrim(interpretation) <> '');
comment on column public.lab_tests.method is 'Méthode ou automate (imprimé sous le nom de l''examen au compte rendu).';
comment on column public.lab_tests.interpretation is 'Commentaire d''interprétation fixe, imprimé après les résultats de l''examen.';

alter table public.lab_test_parameters
  add column default_choice varchar(50),
  add constraint lab_test_parameters_default_in_choices
    check (default_choice is null or (result_type = 'CHOICE' and default_choice = any (choices)));
comment on column public.lab_test_parameters.default_choice is
  'Valeur de la liste proposée d''avance à la première saisie (le laborantin la vérifie avant d''enregistrer). '
  'Réservée aux examens d''urines (bandelette) : jamais sur un examen de dépistage (paludisme, VIH, groupe…).';

-- Méthode et commentaire d'interprétation figés à la validation (un ancien compte rendu se réimprime
-- tel qu'il a été rendu, même si l'automate change ensuite).
alter table public.lab_order_items
  add column method         varchar(100),
  add column interpretation varchar(1000);
comment on column public.lab_order_items.method is 'Méthode du catalogue au moment de la validation.';
comment on column public.lab_order_items.interpretation is 'Commentaire d''interprétation du catalogue au moment de la validation.';

create or replace function app.freeze_lab_item_method()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'VALIDATED' and (old.status is distinct from 'VALIDATED' or new.version <> old.version) then
    select t.method, t.interpretation into new.method, new.interpretation
    from public.lab_tests t where t.id = new.lab_test_id;
  end if;
  return new;
end;
$$;
revoke all on function app.freeze_lab_item_method() from public;
create trigger freeze_method before update of status, version on public.lab_order_items
  for each row execute function app.freeze_lab_item_method();

-- Examens déjà validés : on reprend le catalogue actuel (vide jusqu'ici).
alter table public.lab_order_items disable trigger guard_lab;
update public.lab_order_items i set method = t.method, interpretation = t.interpretation
from public.lab_tests t where t.id = i.lab_test_id and i.status = 'VALIDATED' and (t.method is not null or t.interpretation is not null);
alter table public.lab_order_items enable trigger guard_lab;

alter table public.lab_test_parameters
  add column plausible_min numeric(12,4),
  add column plausible_max numeric(12,4),
  add constraint lab_test_parameters_plausible check (
    (plausible_min is null and plausible_max is null)
    or (result_type = 'NUMERIC' and (plausible_min is null or plausible_max is null or plausible_min < plausible_max)));
comment on column public.lab_test_parameters.plausible_min is
  'En dessous, la valeur est physiologiquement impossible : refusée à la saisie (faute de frappe, unité).';
comment on column public.lab_test_parameters.plausible_max is
  'Au-dessus, la valeur est physiologiquement impossible : refusée à la saisie (ex. Hb 90 au lieu de 9,0).';

-- Refus d'une valeur impossible, quel que soit le chemin de saisie (saisie, correction).
create or replace function app.check_lab_plausible()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v      public.lab_test_parameters;
  v_unit text;
  v_lo   text;
  v_hi   text;
begin
  if new.value_numeric is null then
    return new;
  end if;
  select pa.* into v from public.lab_test_parameters pa where pa.id = new.parameter_id;
  if (v.plausible_min is not null and new.value_numeric < v.plausible_min)
     or (v.plausible_max is not null and new.value_numeric > v.plausible_max) then
    v_unit := coalesce(' ' || v.unit, '');
    v_lo := replace(trim_scale(v.plausible_min)::text, '.', ',');
    v_hi := replace(trim_scale(v.plausible_max)::text, '.', ',');
    raise exception '« % » : % est impossible (%). Vérifiez la saisie : virgule, unité, patient.',
      v.name, replace(trim_scale(new.value_numeric)::text, '.', ',') || v_unit,
      case when v_lo is not null and v_hi is not null then 'attendu entre ' || v_lo || ' et ' || v_hi || v_unit
           when v_lo is not null then 'attendu au moins ' || v_lo || v_unit
           else 'attendu au plus ' || v_hi || v_unit end
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_lab_plausible() from public;
create trigger check_plausible before insert on public.lab_results
  for each row execute function app.check_lab_plausible();

drop function public.save_lab_test(uuid, uuid, text, text, text, text, integer, integer, boolean, timestamptz);
drop function public.save_lab_parameter(uuid, uuid, text, text, text, text, integer, text[], text[], boolean,
                                        integer, boolean, timestamptz);

-- save_lab_test : crée (p_id vide) ou modifie un examen. Le prix est celui de l'acte relié.
create or replace function public.save_lab_test(
  p_id                  uuid,
  p_service_catalog_id  uuid,
  p_code                text,
  p_name                text,
  p_section             text,
  p_sample_type         text,
  p_turnaround_minutes  integer default null,
  p_display_order       integer default 0,
  p_is_active           boolean default true,
  p_expected_updated_at timestamptz default null,
  p_method              text        default null,
  p_interpretation      text        default null
)
returns public.lab_tests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.check_lab_catalog_right();
  v_row  public.lab_tests;
  v_code text := upper(app.clean_text(p_code));
  v_name text := app.clean_text(p_name);
  v_method text := app.optional_text(p_method, 100, 'Méthode ou automate');
  v_interp text := app.optional_text(p_interpretation, 1000, 'Commentaire d''interprétation');
begin
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code : lettres majuscules, chiffres, tiret (30 caractères au plus).' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Nom de l''examen : obligatoire, 150 caractères au plus.' using errcode = '22023';
  end if;
  if p_display_order is null or p_display_order not between 0 and 9999 then
    raise exception 'Ordre d''affichage : entre 0 et 9999.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.lab_tests (organization_id, code, name, section, sample_type, service_catalog_id,
                                  turnaround_minutes, display_order, is_active, method, interpretation)
    values (v_org, v_code, v_name, p_section, p_sample_type, p_service_catalog_id, p_turnaround_minutes,
            p_display_order, coalesce(p_is_active, true), v_method, v_interp)
    returning * into v_row;
  else
    select t.* into v_row from public.lab_tests t where t.id = p_id and t.organization_id = v_org for update;
    if not found then
      raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Cet examen a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
    end if;
    -- Changer l'acte relié change le prix : réservé à ceux qui gèrent les prix.
    if p_service_catalog_id is distinct from v_row.service_catalog_id
       and not app.has_org_permission('billing.manage_prices') then
      raise exception 'Seule la direction financière peut changer l''acte (le prix) relié à un examen.'
        using errcode = '42501';
    end if;
    update public.lab_tests
       set code = v_code, name = v_name, section = p_section, sample_type = p_sample_type,
           service_catalog_id = p_service_catalog_id, turnaround_minutes = p_turnaround_minutes,
           display_order = p_display_order, is_active = coalesce(p_is_active, true),
           method = v_method, interpretation = v_interp
     where id = p_id
    returning * into v_row;
    if v_row.section <> 'URINE' then
      update public.lab_test_parameters set default_choice = null
       where lab_test_id = v_row.id and default_choice is not null;
    end if;
  end if;
  return v_row;
exception
  when unique_violation then
    raise exception 'Ce code d''examen ou cet acte du catalogue est déjà utilisé.' using errcode = '23505';
  when check_violation then
    raise exception 'Rubrique, type de prélèvement ou délai invalide.' using errcode = '22023';
  when foreign_key_violation or not_null_violation then
    raise exception 'Choisissez l''acte du catalogue des prix qui porte le prix de l''examen.' using errcode = '22023';
end;
$$;
comment on function public.save_lab_test is
  'Crée ou modifie un examen de laboratoire (lab.manage_catalog). Méthode et interprétation : la valeur envoyée remplace (vide = effacée).';
revoke all on function public.save_lab_test from public, anon;
grant execute on function public.save_lab_test to authenticated, service_role;

-- save_lab_parameter : crée (p_id vide) ou modifie un paramètre d'examen. Un paramètre déjà
-- utilisé dans un résultat ne change plus de type (on le désactive et on en crée un autre).
-- p_default_choice : valeur de la liste proposée d'avance (examens d'urines seulement).
-- p_plausible_min / max : bornes « impossibles » d'un nombre (refusées à la saisie).
create or replace function public.save_lab_parameter(
  p_id                  uuid,
  p_lab_test_id         uuid,
  p_code                text,
  p_name                text,
  p_result_type         text,
  p_unit                text    default null,
  p_decimals            integer default 0,
  p_choices             text[]  default null,
  p_normal_choices      text[]  default null,
  p_is_required         boolean default true,
  p_display_order       integer default 0,
  p_is_active           boolean default true,
  p_expected_updated_at timestamptz default null,
  p_default_choice      text        default null,
  p_plausible_min       numeric     default null,
  p_plausible_max       numeric     default null
)
returns public.lab_test_parameters
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.check_lab_catalog_right();
  v_row     public.lab_test_parameters;
  v_code    text := upper(app.clean_text(p_code));
  v_name    text := app.clean_text(p_name);
  v_unit    text := app.clean_text(p_unit);
  v_choices text[];
  v_normal  text[];
  v_old_unit text;
  v_default text := app.clean_text(p_default_choice);
begin
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code : lettres majuscules, chiffres, tiret (30 caractères au plus).' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 100 then
    raise exception 'Nom du paramètre : obligatoire, 100 caractères au plus.' using errcode = '22023';
  end if;
  if length(coalesce(v_unit, '')) > 20 then
    raise exception 'Unité : 20 caractères au plus.' using errcode = '22023';
  end if;
  if p_display_order is null or p_display_order not between 0 and 9999 then
    raise exception 'Ordre d''affichage : entre 0 et 9999.' using errcode = '22023';
  end if;
  if p_result_type = 'NUMERIC' and (abs(p_plausible_min) >= 100000000 or abs(p_plausible_max) >= 100000000) then
    raise exception 'Valeurs impossibles : nombre trop grand.' using errcode = '22023';
  end if;
  if p_result_type = 'NUMERIC' and p_plausible_min is not null and p_plausible_max is not null
     and p_plausible_min >= p_plausible_max then
    raise exception 'Valeurs impossibles : la borne basse doit être plus petite que la borne haute.' using errcode = '22023';
  end if;
  -- Une valeur de référence ou critique déjà saisie doit rester possible.
  if p_id is not null and p_result_type = 'NUMERIC' and exists (
       select 1 from public.lab_reference_ranges r, lateral (values (r.low), (r.high), (r.critical_low), (r.critical_high)) b (v)
       where r.parameter_id = p_id and b.v is not null
         and ((p_plausible_min is not null and b.v < p_plausible_min) or (p_plausible_max is not null and b.v > p_plausible_max))) then
    raise exception 'Valeurs impossibles : elles excluent une valeur de référence ou critique de ce paramètre.' using errcode = '22023';
  end if;
  if p_result_type = 'CHOICE' then
    select array_agg(distinct btrim(c)) filter (where btrim(c) <> '') into v_choices from unnest(p_choices) c;
    select array_agg(distinct btrim(c)) filter (where btrim(c) <> '') into v_normal from unnest(p_normal_choices) c;
    if exists (select 1 from unnest(v_choices) c where length(c) > 50) then
      raise exception 'Chaque choix : 50 caractères au plus.' using errcode = '22023';
    end if;
    -- Ordre saisi conservé.
    select array_agg(c order by o) into v_choices
    from (select btrim(c) c, min(o) o from unnest(p_choices) with ordinality as u (c, o)
          where btrim(c) <> '' group by btrim(c)) s;
    if v_normal is not null and not (v_normal <@ coalesce(v_choices, array[]::text[])) then
      raise exception 'Les valeurs normales doivent faire partie des choix.' using errcode = '22023';
    end if;
    if v_default is not null and not (v_default = any (coalesce(v_choices, array[]::text[]))) then
      raise exception 'La valeur proposée par défaut doit faire partie des choix.' using errcode = '22023';
    end if;
    if v_default is not null and not exists (select 1 from public.lab_tests t
                                             where t.id = p_lab_test_id and t.section = 'URINE') then
      raise exception 'Une valeur proposée d''avance n''est permise que pour les examens d''urines (bandelette) : jamais pour un dépistage (paludisme, VIH, groupe sanguin…).'
        using errcode = '22023';
    end if;
  else
    v_default := null;
  end if;
  if not exists (select 1 from public.lab_tests t where t.id = p_lab_test_id and t.organization_id = v_org) then
    raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
  end if;
  if p_id is null then
    insert into public.lab_test_parameters (organization_id, lab_test_id, code, name, result_type, unit, decimals,
                                            choices, normal_choices, is_required, display_order, is_active,
                                            default_choice, plausible_min, plausible_max)
    values (v_org, p_lab_test_id, v_code, v_name, p_result_type,
            case when p_result_type = 'NUMERIC' then v_unit end,
            case when p_result_type = 'NUMERIC' then coalesce(p_decimals, 0) else 0 end,
            v_choices, v_normal, coalesce(p_is_required, true), p_display_order, coalesce(p_is_active, true),
            v_default,
            case when p_result_type = 'NUMERIC' then p_plausible_min end,
            case when p_result_type = 'NUMERIC' then p_plausible_max end)
    returning * into v_row;
  else
    select pa.* into v_row from public.lab_test_parameters pa
    where pa.id = p_id and pa.organization_id = v_org and pa.lab_test_id = p_lab_test_id for update;
    if not found then
      raise exception 'Ce paramètre est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ce paramètre a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
    end if;
    v_old_unit := v_row.unit;
    if not coalesce(p_is_active, true) and v_row.is_active
       and not exists (select 1 from public.lab_test_parameters o
                       where o.lab_test_id = p_lab_test_id and o.id <> p_id and o.is_active)
       and exists (select 1 from public.lab_order_items i
                   where i.lab_test_id = p_lab_test_id and i.status in ('PENDING', 'COLLECTED', 'ENTERED')) then
      raise exception 'C''est le dernier paramètre de cet examen et des demandes sont en cours : ajoutez d''abord un autre paramètre.'
        using errcode = '22023';
    end if;
    if p_result_type is distinct from v_row.result_type
       and exists (select 1 from public.lab_results r where r.parameter_id = p_id) then
      raise exception 'Ce paramètre a déjà des résultats : son type ne change plus (désactivez-le et créez-en un autre).'
        using errcode = '22023';
    end if;
    update public.lab_test_parameters
       set code = v_code, name = v_name, result_type = p_result_type,
           unit = case when p_result_type = 'NUMERIC' then v_unit end,
           decimals = case when p_result_type = 'NUMERIC' then coalesce(p_decimals, 0) else 0 end,
           choices = v_choices, normal_choices = v_normal, is_required = coalesce(p_is_required, true),
           display_order = p_display_order, is_active = coalesce(p_is_active, true),
           default_choice = v_default,
           plausible_min = case when p_result_type = 'NUMERIC' then p_plausible_min end,
           plausible_max = case when p_result_type = 'NUMERIC' then p_plausible_max end
     where id = p_id
    returning * into v_row;
  end if;
  -- Les normes ne valent que pour un nombre dans cette unité.
  if p_result_type <> 'NUMERIC' or (p_id is not null and v_unit is distinct from v_old_unit) then
    delete from public.lab_reference_ranges r where r.parameter_id = v_row.id;
  end if;
  return v_row;
exception
  when unique_violation then
    raise exception 'Ce code de paramètre est déjà utilisé dans cet examen.' using errcode = '23505';
  when check_violation then
    raise exception 'Type de résultat, décimales (0 à 4) ou choix (2 à 20) invalides.' using errcode = '22023';
end;
$$;
comment on function public.save_lab_parameter is 'Crée ou modifie un paramètre d''examen (lab.manage_catalog).';
revoke all on function public.save_lab_parameter from public, anon;
grant execute on function public.save_lab_parameter to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- n°86 : historique d'un examen, de ses paramètres et de leurs valeurs de référence (le plus
-- récent d'abord). Les valeurs de référence sont remplacées d'un bloc : une seule ligne par
-- enregistrement, avec la nouvelle grille (vide si tout a été effacé).
-- -----------------------------------------------------------------------------
create or replace function public.lab_catalog_history(p_test_id uuid)
returns table (
  occurred_at    timestamptz,
  table_name     text,
  action         text,
  user_name      text,
  parameter_name text,
  changed_fields text[],
  old_values     jsonb,
  new_values     jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or not (exists (select 1 from app.current_facility_ids() f where app.has_permission('lab.manage_catalog', f))
                           or app.has_org_permission('audit.view')) then
    raise exception 'Vous n''avez pas le droit de voir l''historique du catalogue du laboratoire.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.lab_tests t where t.id = p_test_id and t.organization_id = v_org) then
    raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
  end if;
  return query
  with params as (
    select pa.id, pa.name from public.lab_test_parameters pa where pa.lab_test_id = p_test_id
  ), src as (
    select a.id, a.occurred_at, a.table_name::text tbl, a.action::text act, a.user_id, a.changed_fields, a.old_values,
           a.new_values, coalesce(a.new_values ->> 'parameter_id', a.old_values ->> 'parameter_id') range_param
    from public.audit_logs a
    where a.organization_id = v_org
      and ((a.table_name = 'lab_tests' and a.record_id = p_test_id::text)
           or (a.table_name = 'lab_test_parameters' and a.record_id in (select id::text from params))
           or (a.table_name = 'lab_reference_ranges'
               and coalesce(a.new_values ->> 'parameter_id', a.old_values ->> 'parameter_id') in (select id::text from params)))
  )
  select r.occurred_at, r.tbl, r.act, coalesce(pr.display_name::text, 'Système'),
         (select pa.name::text from params pa
           where pa.id::text = coalesce(r.range_param, case when r.tbl = 'lab_test_parameters' then (r.new_values ->> 'id') end,
                                        case when r.tbl = 'lab_test_parameters' then (r.old_values ->> 'id') end)),
         r.changed_fields, r.old_values, r.new_values
  from src r
  left join public.profiles pr on pr.id = r.user_id
  where r.tbl <> 'lab_reference_ranges'
  union all
  select g.occurred_at, 'lab_reference_ranges', 'REPLACE', coalesce(pr.display_name::text, 'Système'),
         (select pa.name::text from params pa where pa.id::text = g.range_param),
         null::text[], null::jsonb, g.new_set
  from (select r.occurred_at, r.user_id, r.range_param,
               coalesce(jsonb_agg(r.new_values order by (r.new_values ->> 'sex') nulls first,
                                  (r.new_values ->> 'age_min_days')::int)
                          filter (where r.act = 'INSERT'), '[]'::jsonb) new_set
        from src r
        where r.tbl = 'lab_reference_ranges'
        group by r.occurred_at, r.user_id, r.range_param) g
  left join public.profiles pr on pr.id = g.user_id
  order by 1 desc, 2;
end;
$$;
comment on function public.lab_catalog_history is
  'Historique d''un examen du laboratoire, de ses paramètres et normes (lab.manage_catalog ou audit.view).';
revoke all on function public.lab_catalog_history(uuid) from public, anon;
grant execute on function public.lab_catalog_history(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- n°87 : demandes en cours (non annulées) qui comprennent un examen encore à rendre.
-- -----------------------------------------------------------------------------
create or replace function public.lab_test_open_orders(p_test_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.check_lab_catalog_right();
begin
  return (select count(distinct i.lab_order_id)::integer
          from public.lab_order_items i
          join public.lab_orders o on o.id = i.lab_order_id
          where i.lab_test_id = p_test_id and o.organization_id = v_org
            and i.status in ('PENDING', 'COLLECTED', 'ENTERED') and o.status <> 'CANCELLED');
end;
$$;
comment on function public.lab_test_open_orders is
  'Nombre de demandes en cours avec cet examen encore à rendre (lab.manage_catalog), avant de le retirer.';
revoke all on function public.lab_test_open_orders(uuid) from public, anon;
grant execute on function public.lab_test_open_orders(uuid) to authenticated, service_role;

-- Majuscule en tête des libellés saisis (règle du registre n°10).
create trigger a_capitalize_method before insert or update on public.lab_tests
  for each row execute function app.capitalize_columns('method', 'interpretation');
