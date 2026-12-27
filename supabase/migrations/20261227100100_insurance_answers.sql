-- =============================================================================
-- Assurances : réponses de Richo au registre des questions (27/12/2026).
--   n°42 et 62 : part assureur arrondie ligne par ligne au franc le plus proche
--                (et non plus au franc inférieur) ; le patient paie le reste.
--   n°54       : n° de police et entité souscriptrice obligatoires sur une carte.
--   n°53       : les taux dépendent de la police de chaque souscripteur. Pour une
--                nouvelle carte, l'accueil peut reprendre les taux d'une carte déjà
--                saisie avec la même police chez le même assureur (policy_rates).
-- Les factures déjà émises gardent leurs montants (parts figées sur chaque ligne).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- n°42 / n°62 : arrondi au franc le plus proche (0,5 F arrondi vers le haut).
-- -----------------------------------------------------------------------------
create or replace function app.price_line(p_insurance_id uuid, p_service_id uuid, p_quantity integer)
returns table (
  price_type     text,
  unit_price     integer,
  tax_rate       numeric,
  line_total     bigint,
  coverage_rate  numeric,
  insurer_amount bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_insurance_id is null then 'UNINSURED' else 'INSURED' end,
         pr.price, c.tax_rate, t.total, r.rate,
         round(t.total * r.rate / 100)::bigint
  from public.service_catalog c
  cross join lateral (select case when p_insurance_id is null then c.unit_price else c.insured_price end as price) pr
  -- Calcul en bigint : le plafond de la facture est contrôlé par l'appelant, sans erreur de dépassement.
  cross join lateral (select p_quantity::bigint * pr.price
                             + round(p_quantity::bigint * pr.price * c.tax_rate / 100)::bigint as total) t
  cross join lateral (
    select coalesce((select x.coverage_rate from public.patient_insurance_rates x
                     where x.patient_insurance_id = p_insurance_id and x.category = c.category), 0) as rate
  ) r
  where c.id = p_service_id
$$;
comment on function app.price_line(uuid, uuid, integer) is
  'Tarif d''une ligne (assuré ou non) et part assureur arrondie au franc le plus proche ; le patient paie le reste.';

comment on column public.invoice_items.insurer_amount is
  'Part assureur de la ligne (arrondie au franc le plus proche, figée à la facturation).';

-- -----------------------------------------------------------------------------
-- n°54 : police et souscripteur obligatoires (ajout et correction d'une carte).
-- Les cartes déjà saisies sans police restent appliquées ; on les complète à la
-- prochaine correction.
-- -----------------------------------------------------------------------------
create or replace function app.validate_insurance_card(
  p_card_number     text,
  p_policy_number   text,
  p_subscriber_name text,
  p_valid_from      date,
  p_valid_to        date
)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if app.clean_text(p_card_number) is null or length(app.clean_text(p_card_number)) > 50 then
    raise exception 'Indiquez le numéro de la carte (50 caractères au plus).' using errcode = '22023';
  end if;
  if app.clean_text(p_policy_number) is null or length(app.clean_text(p_policy_number)) > 50 then
    raise exception 'Indiquez le numéro de police (50 caractères au plus).' using errcode = '22023';
  end if;
  if app.clean_text(p_subscriber_name) is null or length(app.clean_text(p_subscriber_name)) > 150 then
    raise exception 'Indiquez l''entité souscriptrice (150 caractères au plus).' using errcode = '22023';
  end if;
  if p_valid_from is null or p_valid_to is null then
    raise exception 'Indiquez la date d''effet et la date de fin de validité de la carte.' using errcode = '22023';
  end if;
  if p_valid_to < p_valid_from then
    raise exception 'La date de fin de validité est avant la date d''effet.' using errcode = '22023';
  end if;
  if p_valid_from < date '2000-01-01' or p_valid_to > date '2100-12-31' then
    raise exception 'Dates de validité invalides.' using errcode = '22023';
  end if;
  if p_valid_to > p_valid_from + interval '5 years' then
    raise exception 'Une carte valable plus de 5 ans est sans doute une erreur de saisie : vérifiez les dates.'
      using errcode = '22023';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- n°53 : taux d'une police déjà connue.
-- -----------------------------------------------------------------------------
create index patient_insurances_policy_idx
  on public.patient_insurances (insurer_id, regexp_replace(upper(policy_number), '[^A-Z0-9]', '', 'g'))
  where policy_number is not null;

-- Taux de la carte la plus récente (non annulée) portant la même police chez le même
-- assureur, et nombre de patients couverts par cette police. Aucun nom de patient n'est rendu.
create or replace function public.policy_rates(p_insurer_id uuid, p_policy_number text)
returns table (patient_count integer, rates jsonb, subscriber_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  v_key text := regexp_replace(upper(coalesce(p_policy_number, '')), '[^A-Z0-9]', '', 'g');
begin
  -- Mêmes personnes que celles qui saisissent les cartes (accueil).
  if v_org is null or not app.has_permission('patient.update') then
    raise exception 'Vous n''avez pas le droit de saisir une carte d''assurance.' using errcode = '42501';
  end if;
  if v_key = '' then
    return;
  end if;
  return query
  with same_policy as (
    select pi.*
    from public.patient_insurances pi
    where pi.organization_id = v_org
      and pi.insurer_id = p_insurer_id
      and pi.status <> 'CANCELLED'
      and pi.policy_number is not null
      and regexp_replace(upper(pi.policy_number), '[^A-Z0-9]', '', 'g') = v_key
  ), latest as (
    select sp.* from same_policy sp order by sp.created_at desc limit 1
  )
  select (select count(distinct sp.patient_id)::integer from same_policy sp),
         coalesce((select jsonb_object_agg(r.category, r.coverage_rate)
                   from public.patient_insurance_rates r
                   where r.patient_insurance_id = l.id and r.coverage_rate > 0), '{}'::jsonb),
         l.subscriber_name::text
  from latest l;
end;
$$;
comment on function public.policy_rates(uuid, text) is
  'Taux de prise en charge déjà saisis pour une police (même assureur), à reprendre sur une nouvelle carte.';

revoke all on function public.policy_rates(uuid, text) from public, anon;
grant execute on function public.policy_rates(uuid, text) to authenticated;
