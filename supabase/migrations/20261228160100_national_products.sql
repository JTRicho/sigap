-- =============================================================================
-- Répertoire national des produits de santé homologués (décision de Richo du 28/12/2026).
-- La liste publiée par l'Agence béninoise du médicament (ABMed) est gardée À PART du référentiel
-- de la pharmacie : on y cherche un produit pour préremplir sa fiche, elle ne crée rien toute
-- seule. Y figurer ne veut pas dire « encore autorisé » : l'état se calcule avec la date
-- d'expiration de l'autorisation, à la date du jour.
-- La liste n'est pas dans le dépôt : le pharmacien importe le fichier, et le réimporte à chaque
-- mise à jour. Un produit disparu de la liste reste, marqué « retiré de la liste ».
-- =============================================================================

create table public.national_products (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid          not null references public.organizations (id),
  -- Numéro d'autorisation tel que publié : « AMM_2025_19786 », « AC_2025_19519 », « 9356/12 ».
  authorization_number varchar(50)   not null check (btrim(authorization_number) <> ''),
  designation          varchar(500)  not null check (btrim(designation) <> ''),
  inn                  varchar(2000) check (btrim(inn) <> ''),
  holder               varchar(300)  check (btrim(holder) <> ''),
  country              varchar(100)  check (btrim(country) <> ''),
  -- PGHT publié : prix indicatif, jamais un prix de vente.
  wholesale_price      numeric(14, 4) check (wholesale_price >= 0),
  expires_on           date,
  is_vaccine           boolean       not null default false,
  -- Première liste où le produit ne figurait plus ; vide = il y figure toujours.
  removed_on           date,
  search_text          text generated always as (
    app.normalize_text(designation || ' ' || coalesce(inn, '') || ' ' || coalesce(holder, '') || ' ' || authorization_number)
  ) stored,
  created_at           timestamptz   not null default now(),
  updated_at           timestamptz   not null default now(),
  constraint national_products_number_unique unique (organization_id, authorization_number),
  constraint national_products_same_org unique (id, organization_id)
);
comment on table public.national_products is
  'Répertoire national des produits homologués (liste de l''ABMed), à part du référentiel de la pharmacie.';
comment on column public.national_products.wholesale_price is 'PGHT publié par l''ABMed (FCFA), à titre indicatif : pas un prix de vente.';
comment on column public.national_products.removed_on is 'Date de la première liste importée où le produit ne figurait plus.';

create table public.national_product_imports (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  -- Date à laquelle la liste a été relevée sur le site de l'ABMed.
  extracted_on    date        not null,
  row_count       integer     not null check (row_count > 0),
  added_count     integer     not null,
  changed_count   integer     not null,
  removed_count   integer     not null,
  imported_by     uuid        not null references public.profiles (id),
  imported_at     timestamptz not null default now()
);
comment on table public.national_product_imports is 'Imports du répertoire national : date de la liste, nombre de produits, auteur.';
create index national_product_imports_latest_idx on public.national_product_imports (organization_id, extracted_on desc);

-- Le détail d'un import (des milliers de lignes) n'est pas journalisé ligne par ligne : c'est la
-- copie d'une liste publique. L'import lui-même l'est.
create trigger set_updated_at before update on public.national_products
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.national_product_imports
  for each row execute function app.audit_row('pharmacy');
do $$
declare
  t text;
begin
  foreach t in array array['national_products', 'national_product_imports'] loop
    execute format('create trigger guard_delete before delete on public.%I
                      for each row execute function app.guard_pharmacy()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_pharmacy()', t);
  end loop;
end;
$$;

alter table public.national_products enable row level security;
alter table public.national_product_imports enable row level security;
create policy national_products_select on public.national_products
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('pharmacy.view')));
create policy national_product_imports_select on public.national_product_imports
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('pharmacy.view')));
revoke all on public.national_products, public.national_product_imports from anon;
revoke insert, update, delete, truncate, references, trigger
  on public.national_products, public.national_product_imports from authenticated;
grant select on public.national_products, public.national_product_imports to authenticated;

-- Fiche de la pharmacie créée depuis le répertoire.
alter table public.pharmacy_products
  add column national_product_id uuid,
  add constraint pharmacy_products_national_product
    foreign key (national_product_id, organization_id) references public.national_products (id, organization_id);
create index pharmacy_products_national_product_idx on public.pharmacy_products (national_product_id);
comment on column public.pharmacy_products.national_product_id is
  'Produit du répertoire national (autorisation, date d''expiration) ; vide s''il n''y est pas ou n''est pas relié.';

-- -----------------------------------------------------------------------------
-- import_national_products : remplace la liste par celle du fichier, en une fois (tout ou rien).
-- Chaque ligne : {"designation", "inn", "holder", "country", "price", "number", "expires_on"
-- (AAAA-MM-JJ), "vaccine" (true/false)}. Le numéro d'autorisation reconnaît un produit d'une
-- liste à l'autre. Garde-fous : pas de liste plus ancienne que la dernière, et pas de fichier
-- tronqué ou étranger (moitié de la liste actuelle perdue).
-- -----------------------------------------------------------------------------
create or replace function public.import_national_products(p_extracted_on date, p_rows jsonb)
returns public.national_product_imports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.check_pharmacy_catalog_right();
  v_last    date;
  v_current integer;
  v_bad     record;
  v_total   integer;
  v_added   integer;
  v_changed integer;
  v_removed integer;
  v_row     public.national_product_imports;
begin
  if p_extracted_on is null or p_extracted_on > app.org_today(v_org) or p_extracted_on < date '2020-01-01' then
    raise exception 'Date de la liste : indiquez le jour où elle a été relevée (aujourd''hui au plus tard).' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Le fichier ne contient aucun produit.' using errcode = '22023';
  end if;
  v_total := jsonb_array_length(p_rows);
  if v_total > 20000 then
    raise exception 'Le fichier dépasse 20 000 produits.' using errcode = '22023';
  end if;

  -- Deux imports simultanés passent l'un après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('national_products:' || v_org::text, 0));
  select max(i.extracted_on) into v_last from public.national_product_imports i where i.organization_id = v_org;
  if p_extracted_on < v_last then
    raise exception 'Une liste plus récente (%) est déjà importée.', to_char(v_last, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  select count(*) into v_current from public.national_products n where n.organization_id = v_org and n.removed_on is null;
  if v_total * 2 < v_current then
    raise exception 'Le fichier contient % produits alors que la liste actuelle en compte % : il semble incomplet, rien n''a été changé.',
      v_total, v_current using errcode = '22023';
  end if;

  -- Première ligne refusée, avec sa raison.
  select r.n, r.problem into v_bad
  from (
    select e.n,
           case
             when jsonb_typeof(e.line) <> 'object' then 'ligne illisible'
             when jsonb_typeof(e.line -> 'designation') is distinct from 'string'
                  or app.normalize_text(e.line ->> 'designation') = '' then 'désignation absente'
             when length(e.line ->> 'designation') > 500 then 'désignation trop longue'
             when jsonb_typeof(e.line -> 'number') is distinct from 'string'
                  or app.normalize_text(e.line ->> 'number') = '' then 'numéro d''autorisation absent'
             when length(e.line ->> 'number') > 50 then 'numéro d''autorisation trop long'
             when length(e.line ->> 'inn') > 2000 then 'DCI trop longue'
             when length(e.line ->> 'holder') > 300 then 'titulaire trop long'
             when length(e.line ->> 'country') > 100 then 'pays trop long'
             when app.clean_text(e.line ->> 'price') !~ '^[0-9]{1,9}(\.[0-9]+)?$' then 'prix illisible'
             when app.clean_text(e.line ->> 'expires_on') is not null
                  and not (e.line ->> 'expires_on' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                           and pg_input_is_valid(e.line ->> 'expires_on', 'date')) then 'date d''expiration illisible'
             when coalesce(e.line ->> 'vaccine', 'false') not in ('true', 'false') then 'vaccin : oui ou non'
             when count(*) over (partition by app.clean_text(e.line ->> 'number')) > 1 then 'numéro d''autorisation en double dans le fichier'
           end as problem
    from jsonb_array_elements(p_rows) with ordinality as e (line, n)
  ) r
  where r.problem is not null order by r.n limit 1;
  if v_bad.n is not null then
    raise exception 'Produit n° % du fichier : %. Rien n''a été importé.', v_bad.n, v_bad.problem using errcode = '22023';
  end if;

  with incoming as (
    select app.clean_text(e.line ->> 'number') as number, app.clean_text(e.line ->> 'designation') as designation,
           app.clean_text(e.line ->> 'inn') as inn, app.clean_text(e.line ->> 'holder') as holder,
           app.clean_text(e.line ->> 'country') as country,
           round(app.clean_text(e.line ->> 'price')::numeric, 4) as price,
           app.clean_text(e.line ->> 'expires_on')::date as expires_on,
           coalesce((e.line ->> 'vaccine')::boolean, false) as is_vaccine
    from jsonb_array_elements(p_rows) as e (line)
  ), saved as (
    insert into public.national_products as n (organization_id, authorization_number, designation, inn, holder, country,
                                               wholesale_price, expires_on, is_vaccine)
    select v_org, i.number, i.designation, i.inn, i.holder, i.country, i.price, i.expires_on, i.is_vaccine from incoming i
    on conflict (organization_id, authorization_number) do update
      set designation = excluded.designation, inn = excluded.inn, holder = excluded.holder, country = excluded.country,
          wholesale_price = excluded.wholesale_price, expires_on = excluded.expires_on, is_vaccine = excluded.is_vaccine,
          removed_on = null
      where (n.designation, n.inn, n.holder, n.country, n.wholesale_price, n.expires_on, n.is_vaccine, n.removed_on)
            is distinct from
            (excluded.designation, excluded.inn, excluded.holder, excluded.country, excluded.wholesale_price,
             excluded.expires_on, excluded.is_vaccine, null::date)
    returning (n.xmax = 0) as added
  )
  select count(*) filter (where s.added), count(*) filter (where not s.added) into v_added, v_changed from saved s;

  update public.national_products n
     set removed_on = p_extracted_on
   where n.organization_id = v_org and n.removed_on is null
     and n.authorization_number not in (select app.clean_text(e.line ->> 'number') from jsonb_array_elements(p_rows) as e (line));
  get diagnostics v_removed = row_count;
  if v_removed * 2 > v_current then
    raise exception 'Ce fichier retirerait % produits sur % : ce n''est sans doute pas la bonne liste, rien n''a été changé.',
      v_removed, v_current using errcode = '22023';
  end if;

  insert into public.national_product_imports (organization_id, extracted_on, row_count, added_count, changed_count,
                                               removed_count, imported_by)
  values (v_org, p_extracted_on, v_total, v_added, v_changed, v_removed, auth.uid())
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.import_national_products is
  'Remplace le répertoire national par la liste d''un fichier (pharmacy.manage_catalog), en une fois.';

-- État d'une autorisation : REMOVED (n'est plus dans la liste), UNKNOWN (sans date), EXPIRED, VALID.
create or replace function app.national_product_status(p_removed_on date, p_expires_on date, p_today date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_removed_on is not null then 'REMOVED'
              when p_expires_on is null then 'UNKNOWN'
              when p_expires_on < p_today then 'EXPIRED'
              else 'VALID' end
$$;

-- search_national_products : tous les mots (5 au plus) doivent être trouvés (nom, DCI, titulaire ou numéro).
-- Sans texte, toute la liste. Les autorisations en cours d'abord. Soumise à la RLS.
create or replace function public.search_national_products(
  p_query         text    default null,
  p_status        text    default null,
  p_vaccines_only boolean default false,
  p_limit         integer default 50,
  p_offset        integer default 0
)
returns table (
  id uuid, authorization_number text, designation text, inn text, holder text, country text, wholesale_price numeric,
  expires_on date, is_vaccine boolean, status text, pharmacy_product_id uuid, pharmacy_product_name text, total_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  -- MATERIALIZED : la date du jour se calcule une fois, pas pour chaque produit.
  with input as materialized (
    select app.normalize_text(p_query) as text, app.search_patterns(p_query) as patterns,
           app.org_today((select app.current_organization_id())) as today
  ), found as (
    select n.*, app.national_product_status(n.removed_on, n.expires_on, i.today) as state, i.text as query
    from public.national_products n, input i
    where n.search_text like all (i.patterns)
      and (not coalesce(p_vaccines_only, false) or n.is_vaccine)
  )
  select f.id, f.authorization_number::text, f.designation::text, f.inn::text, f.holder::text, f.country::text,
         f.wholesale_price, f.expires_on, f.is_vaccine, f.state, p.id, p.name::text, count(*) over ()
  from found f
  left join lateral (
    select x.id, x.name from public.pharmacy_products x where x.national_product_id = f.id order by x.created_at, x.id limit 1
  ) p on true
  where p_status is null or f.state = p_status
  order by f.state = 'VALID' desc,
           f.query <> '' and starts_with(app.normalize_text(f.designation), f.query) desc,
           f.designation, f.authorization_number
  limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
$$;
comment on function public.search_national_products is
  'Recherche dans le répertoire national, avec l''état de l''autorisation et la fiche déjà créée. Soumise à la RLS.';

-- -----------------------------------------------------------------------------
-- save_pharmacy_product : identique, avec le lien vers le répertoire national (un paramètre de
-- plus, donc l'ancienne version est supprimée). Le lien se change aussi quand il y a du stock.
-- -----------------------------------------------------------------------------
drop function public.save_pharmacy_product(uuid, text, text, text, text, text, text, text, text, uuid, boolean, text, text, integer,
                                  integer, integer, text, text, timestamptz);
create function public.save_pharmacy_product(
  p_id                      uuid,
  p_code                    text,
  p_name                    text,
  p_category                text,
  p_dispensing_unit         text,
  p_form                    text    default null,
  p_strength                text    default null,
  p_inn                     text    default null,
  p_brand_name              text    default null,
  p_medication_id           uuid    default null,
  p_requires_prescription   boolean default null,
  p_storage_conditions      text    default null,
  p_purchase_unit           text    default null,
  p_units_per_purchase_unit integer default 1,
  p_minimum_stock           integer default 0,
  p_maximum_stock           integer default null,
  p_status                  text    default 'ACTIVE',
  p_status_reason           text    default null,
  p_expected_updated_at     timestamptz default null,
  p_national_product_id     uuid    default null
)
returns public.pharmacy_products
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.check_pharmacy_catalog_right();
  v_row      public.pharmacy_products;
  v_code     text := upper(app.clean_text(p_code));
  v_name     text := app.clean_text(p_name);
  v_unit     text := app.clean_text(p_dispensing_unit);
  v_form     text := app.optional_text(p_form, 50, 'Forme');
  v_strength text := app.optional_text(p_strength, 50, 'Dosage');
  v_inn      text := app.optional_text(p_inn, 150, 'DCI');
  v_brand    text := app.optional_text(p_brand_name, 100, 'Nom commercial');
  v_storage  text := app.optional_text(p_storage_conditions, 200, 'Conditions de conservation');
  v_purchase text := app.optional_text(p_purchase_unit, 30, 'Conditionnement d''achat');
  v_reason   text := app.optional_text(p_status_reason, 300, 'Motif');
  v_status   text := coalesce(p_status, 'ACTIVE');
  v_rx       boolean;
begin
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code : commence par une lettre ; lettres majuscules, chiffres, tiret ou tiret bas (30 caractères au plus).'
      using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Désignation : obligatoire, 150 caractères au plus.' using errcode = '22023';
  end if;
  if p_category is null
     or p_category not in ('MEDICATION', 'MEDICAL_DEVICE', 'CONSUMABLE', 'REAGENT', 'LAB_PRODUCT', 'OTHER') then
    raise exception 'Catégorie : médicament, dispositif médical, consommable médical, réactif, produit de laboratoire ou autre.'
      using errcode = '22023';
  end if;
  if v_unit is null or length(v_unit) > 30 then
    raise exception 'Unité de délivrance : obligatoire (comprimé, ampoule, flacon…), 30 caractères au plus.'
      using errcode = '22023';
  end if;
  if p_units_per_purchase_unit is null or p_units_per_purchase_unit not between 1 and 100000 then
    raise exception 'Nombre d''unités par conditionnement d''achat : entre 1 et 100 000.' using errcode = '22023';
  end if;
  if p_units_per_purchase_unit > 1 and v_purchase is null then
    raise exception 'Précisez le conditionnement d''achat (boîte, carton…).' using errcode = '22023';
  end if;
  if p_minimum_stock is null or p_minimum_stock not between 0 and 1000000 then
    raise exception 'Stock minimum : entre 0 et 1 000 000.' using errcode = '22023';
  end if;
  if p_maximum_stock is not null and (p_maximum_stock not between 1 and 1000000 or p_maximum_stock < p_minimum_stock) then
    raise exception 'Stock maximum : au moins égal au stock minimum (1 000 000 au plus).' using errcode = '22023';
  end if;
  if v_status not in ('ACTIVE', 'SUSPENDED', 'WITHDRAWN') then
    raise exception 'Statut : actif, suspendu ou retiré.' using errcode = '22023';
  end if;
  if v_status <> 'ACTIVE' and v_reason is null then
    raise exception 'Indiquez pourquoi ce produit est suspendu ou retiré.' using errcode = '22023';
  end if;
  if v_status = 'ACTIVE' then
    v_reason := null;
  end if;
  if p_medication_id is not null and p_category <> 'MEDICATION' then
    raise exception 'Seul un médicament se relie au référentiel des médicaments.' using errcode = '22023';
  end if;
  if p_medication_id is not null then
    select m.requires_prescription into v_rx from public.medications m
    where m.id = p_medication_id and m.organization_id = v_org;
    if not found then
      raise exception 'Ce médicament du référentiel est introuvable.' using errcode = '22023';
    end if;
  end if;

  if p_national_product_id is not null
     and not exists (select 1 from public.national_products n
                     where n.id = p_national_product_id and n.organization_id = v_org) then
    raise exception 'Ce produit du répertoire national est introuvable.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.pharmacy_products (organization_id, code, name, category, inn, brand_name, form, strength,
                                          dispensing_unit, purchase_unit, units_per_purchase_unit, medication_id,
                                          requires_prescription, storage_conditions, minimum_stock, maximum_stock,
                                          status, status_reason, national_product_id)
    values (v_org, v_code, v_name, p_category, v_inn, v_brand, v_form, v_strength, v_unit, v_purchase,
            p_units_per_purchase_unit, p_medication_id, coalesce(p_requires_prescription, v_rx, false), v_storage,
            p_minimum_stock, p_maximum_stock, v_status, v_reason, p_national_product_id)
    returning * into v_row;
  else
    select p.* into v_row from public.pharmacy_products p where p.id = p_id and p.organization_id = v_org for update;
    if not found then
      raise exception 'Ce produit est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ce produit a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
    end if;
    if exists (select 1 from public.pharmacy_batches b where b.product_id = p_id)
       and (p_category <> v_row.category or v_unit <> v_row.dispensing_unit
            or v_form is distinct from v_row.form or v_strength is distinct from v_row.strength
            or p_medication_id is distinct from v_row.medication_id) then
      raise exception 'Ce produit a déjà du stock : sa catégorie, sa forme, son dosage, son unité (%) et son médicament ne changent plus (créez un autre produit).',
        v_row.dispensing_unit using errcode = '22023';
    end if;
    update public.pharmacy_products
       set code = v_code, name = v_name, category = p_category, inn = v_inn, brand_name = v_brand, form = v_form,
           strength = v_strength, dispensing_unit = v_unit, purchase_unit = v_purchase,
           units_per_purchase_unit = p_units_per_purchase_unit, medication_id = p_medication_id,
           requires_prescription = coalesce(p_requires_prescription,
                                            case when p_medication_id is distinct from v_row.medication_id then v_rx end,
                                            v_row.requires_prescription),
           storage_conditions = v_storage, minimum_stock = p_minimum_stock, maximum_stock = p_maximum_stock,
           status = v_status, status_reason = v_reason, national_product_id = p_national_product_id
     where id = p_id
    returning * into v_row;
  end if;
  return v_row;
exception
  when unique_violation then
    raise exception 'Ce code de produit est déjà utilisé.' using errcode = '23505';
end;
$$;
comment on function public.save_pharmacy_product is 'Crée ou modifie un produit de la pharmacie (pharmacy.manage_catalog).';

revoke all on function
  public.import_national_products(date, jsonb),
  public.search_national_products(text, text, boolean, integer, integer),
  app.national_product_status(date, date, date),
  public.save_pharmacy_product(uuid, text, text, text, text, text, text, text, text, uuid, boolean, text, text, integer,
                                  integer, integer, text, text, timestamptz, uuid)
  from public, anon;
grant execute on function
  public.import_national_products(date, jsonb),
  public.search_national_products(text, text, boolean, integer, integer),
  app.national_product_status(date, date, date),
  public.save_pharmacy_product(uuid, text, text, text, text, text, text, text, text, uuid, boolean, text, text, integer,
                                  integer, integer, text, text, timestamptz, uuid)
  to authenticated;
