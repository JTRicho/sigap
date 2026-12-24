-- =============================================================================
-- Immobilisations (1re tranche, suite) : ce que font les personnes. Fiches, décisions, déplacements, révisions, sorties,
-- lectures. Les tables, le calcul et les écritures sont dans la migration précédente.
-- =============================================================================

-- Lignes d'écriture à inscrire : achats sur un compte 21 à 24, avec ce que les fiches en couvrent déjà. Les comptes « en cours »
-- (219, 239, 249…) attendent : le bien s'inscrit quand il passe sur son compte définitif.
create or replace function app.asset_purchase_lines(p_org uuid, p_facility_id uuid)
returns table (line_id uuid, entry_id uuid, facility_id uuid, account_id uuid, entry_date date, document_date date, is_opening boolean, amount bigint,
               registered bigint, is_ignored boolean)
language sql
stable
set search_path = ''
as $$
  select l.id, e.id, e.facility_id, l.account_id, e.entry_date, e.document_date, j.code = 'AN', l.debit,
         coalesce((select sum(s.amount) from public.asset_sources s join public.assets x on x.id = s.asset_id
                   where s.entry_line_id = l.id and x.status not in ('REFUSED', 'CANCELLED')), 0)::bigint,
         exists (select 1 from public.asset_ignored_lines i where i.entry_line_id = l.id)
  from public.accounting_accounts a
  join public.accounting_entry_lines l on l.account_id = a.id and l.debit > 0
  join public.accounting_entries e on e.id = l.accounting_entry_id
  join public.accounting_journals j on j.id = e.journal_id
  where a.organization_id = p_org and a.account_number ~ '^2[1-4]' and a.account_number !~ '^2[1-4]9'
    and e.status = 'POSTED' and e.reversed_by_entry_id is null and e.reversal_of_entry_id is null
    and (p_facility_id is null or e.facility_id = p_facility_id)
$$;

-- Par établissement et par compte 21 à 24 et 28 : solde en comptabilité, et valeur au registre. Comme en comptabilité, une dotation
-- ou une sortie compte une fois son écriture passée.
create or replace function app.asset_balances(p_org uuid, p_facility_id uuid)
returns table (facility_id uuid, account_id uuid, ledger bigint, register bigint)
language sql
stable
set search_path = ''
as $$
  select z.facility_id, z.account_id, sum(z.ledger)::bigint, sum(z.register)::bigint
  from (
    select e.facility_id, l.account_id, l.debit - l.credit as ledger, 0::bigint as register
    from public.accounting_accounts a
    join public.accounting_entry_lines l on l.account_id = a.id
    join public.accounting_entries e on e.id = l.accounting_entry_id
    where a.organization_id = p_org and a.account_number ~ '^2([1-4]|8)' and a.account_number !~ '^2[1-4]9' and e.status = 'POSTED'
    union all
    select a.facility_id, v.id, 0, v.amount from public.assets a
    cross join lateral (values (a.asset_account_id, a.cost), (a.depreciation_account_id, -a.opening_accumulated)) v (id, amount)
    where a.organization_id = p_org and a.status in ('ACTIVE', 'DISPOSED')
    union all
    select l.facility_id, a.depreciation_account_id, 0, -l.amount
    from public.asset_depreciation_lines l join public.assets a on a.id = l.asset_id
    where l.organization_id = p_org and exists (
      select 1 from public.accounting_entries e where e.source_type = 'DEPRECIATION' and e.source_id = l.depreciation_id and e.source_event = 'POST')
    union all
    select d.facility_id, v.id, 0, v.amount from public.asset_disposals d join public.assets a on a.id = d.asset_id
    cross join lateral (values (a.asset_account_id, -d.cost), (a.depreciation_account_id, d.accumulated)) v (id, amount)
    where d.organization_id = p_org and exists (
      select 1 from public.accounting_entries e where e.source_type = 'ASSET_DISPOSAL' and e.source_id = d.id and e.source_event = 'POST'
        and e.reversed_by_entry_id is null)
  ) z
  where z.account_id is not null and (p_facility_id is null or z.facility_id = p_facility_id) group by z.facility_id, z.account_id
$$;

-- Avant de clôturer un mois ou une année : ce qui manque au registre fausse les amortissements.
create or replace function app.asset_checks(p_org uuid, p_end date)
returns table (code text, is_blocking boolean, items bigint, detail text)
language sql
stable
set search_path = ''
as $$
  with lines as materialized (select l.* from app.asset_purchase_lines(p_org, null) l)
  select x.code, false, x.items, x.detail from (
    select 1 as n, 'ASSETS_TO_REGISTER' as code, count(*) as items, min(e.document_reference)::text as detail
    from lines l join public.accounting_entries e on e.id = l.entry_id
    where l.entry_date <= p_end and not l.is_ignored and l.registered < l.amount
    union all
    select 2, 'ASSETS_TO_VALIDATE', count(*), min(a.asset_number) from public.assets a
    where a.organization_id = p_org and a.status = 'TO_VALIDATE' and coalesce(a.in_service_date, a.acquisition_date) <= p_end
    union all
    select 3, 'ASSET_CHANGES_TO_VALIDATE', count(*), min(z.asset_number) from (
      select a.asset_number from public.asset_plans p join public.assets a on a.id = p.asset_id
      where p.organization_id = p_org and p.status = 'TO_VALIDATE' and coalesce(p.from_date, p_end) <= p_end
      union all
      select a.asset_number from public.asset_disposals d join public.assets a on a.id = d.asset_id
      where d.organization_id = p_org and d.status = 'TO_VALIDATE' and d.disposal_date <= p_end) z
    union all
    -- Écart que rien de ce qui précède n'explique : achat laissé de côté sans être reclassé, écriture passée à la main. Il se mesure
    -- aujourd'hui, pas à la fin du mois contrôlé. Les amortissements (28) se comparent une fois que tout est inscrit et validé.
    select 4, 'ASSET_ACCOUNT_GAP', count(*), min(c.account_number) from (
      select b.account_id from app.asset_balances(p_org, null) b
      join public.accounting_accounts a on a.id = b.account_id and (a.account_number ~ '^2[1-4]' or not exists (
        select 1 from lines l where l.facility_id = b.facility_id and not l.is_ignored and l.registered < l.amount)
        and not exists (select 1 from public.assets s where s.facility_id = b.facility_id and s.status = 'TO_VALIDATE'))
      left join lateral (
        select sum(l.amount - l.registered) as amount from lines l
        where l.account_id = b.account_id and l.facility_id = b.facility_id and not l.is_ignored) todo on true
      left join lateral (
        select sum(s.cost) as amount from public.assets s
        where s.asset_account_id = b.account_id and s.facility_id = b.facility_id and s.status = 'TO_VALIDATE') waiting on true
      where b.ledger - b.register - coalesce(todo.amount, 0) - coalesce(waiting.amount, 0) <> 0) g
    join public.accounting_accounts c on c.id = g.account_id
  ) x where x.items > 0 order by x.n
$$;

alter function public.accounting_period_checks(uuid) set schema app;
alter function app.accounting_period_checks(uuid) rename to accounting_treasury_checks;
create function public.accounting_period_checks(p_period_id uuid)
returns table (code text, is_blocking boolean, items bigint, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Contrôle aussi le droit et l'existence du mois.
  return query select * from app.accounting_treasury_checks(p_period_id);
  return query select c.* from public.accounting_periods p cross join lateral app.asset_checks(p.organization_id, p.end_date) c where p.id = p_period_id;
end;
$$;
comment on function public.accounting_period_checks is
  'Avant de clôturer un mois : ce qui bloque (is_blocking) et ce qui mérite un regard (accounting.view, toute l''organisation).';

alter function public.fiscal_year_checks(uuid) set schema app;
alter function app.fiscal_year_checks(uuid) rename to accounting_year_checks;
create function public.fiscal_year_checks(p_fiscal_year_id uuid)
returns table (code text, is_blocking boolean, items bigint, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query select * from app.accounting_year_checks(p_fiscal_year_id);
  return query select c.* from public.fiscal_years y cross join lateral app.asset_checks(y.organization_id, y.end_date) c
               where y.id = p_fiscal_year_id and y.status = 'OPEN';
end;
$$;
comment on function public.fiscal_year_checks is
  'Avant de clôturer l''année : ce qui bloque et ce qui mérite un regard (accounting.view, toute l''organisation).';

create or replace function public.save_asset_category(
  p_id uuid, p_code text, p_name text, p_asset_account_id uuid, p_depreciation_account_id uuid, p_default_method text, p_default_life_months int,
  p_is_active boolean default true, p_expected_updated_at timestamptz default null
)
returns public.asset_categories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_accounting('asset.record');
  v_code text := upper(app.clean_text(p_code));
  v_name text := app.optional_text(p_name, 100, 'Nom de la famille');
  v_row  public.asset_categories;
begin
  if v_name is null or v_code is null or v_code !~ '^[A-Z][A-Z0-9_]{0,19}$' then
    raise exception 'Donnez un nom à la famille, et un code en lettres et chiffres (20 au plus).' using errcode = '22023';
  end if;
  if not exists (select 1 from public.accounting_accounts a where a.id = p_asset_account_id and a.organization_id = v_org and a.allows_posting
                   and a.is_active and a.account_number ~ '^2[1-4]' and a.account_number !~ '^2[1-4]9') then
    raise exception 'Choisissez un compte d''immobilisation actif (21 à 24, sauf les comptes en cours).' using errcode = '22023';
  end if;
  if p_default_method is null or p_default_method not in ('LINEAR', 'DECLINING', 'NONE') then
    raise exception 'Choisissez le mode d''amortissement.' using errcode = '22023';
  end if;
  if p_default_method = 'NONE' then
    if p_depreciation_account_id is not null or p_default_life_months is not null then
      raise exception 'Une famille qui ne s''amortit pas n''a ni compte d''amortissement ni durée.' using errcode = '22023';
    end if;
  else
    if not exists (select 1 from public.accounting_accounts a where a.id = p_depreciation_account_id and a.organization_id = v_org and a.allows_posting
                     and a.is_active and a.account_number ~ '^28') then
      raise exception 'Choisissez un compte d''amortissement actif (28).' using errcode = '22023';
    end if;
    if p_default_life_months is null or p_default_life_months not between (case p_default_method when 'DECLINING' then 36 else 1 end) and 1200 then
      raise exception 'Indiquez la durée en mois (100 ans au plus ; au moins 36 mois en dégressif).' using errcode = '22023';
    end if;
  end if;
  if p_id is null then
    insert into public.asset_categories (organization_id, code, name, asset_account_id, depreciation_account_id, default_method, default_life_months, is_active)
    values (v_org, v_code, v_name, p_asset_account_id, p_depreciation_account_id, p_default_method, p_default_life_months, coalesce(p_is_active, true))
    returning * into v_row;
    return v_row;
  end if;
  select c.* into v_row from public.asset_categories c where c.id = p_id and c.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cette famille est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette famille a changé entre-temps. Relisez-la avant de l''enregistrer.' using errcode = '40001';
  end if;
  -- Les fiches gardent leurs comptes et leur durée : seules les prochaines suivent.
  update public.asset_categories
     set code = v_code, name = v_name, asset_account_id = p_asset_account_id, depreciation_account_id = p_depreciation_account_id,
         default_method = p_default_method, default_life_months = p_default_life_months, is_active = coalesce(p_is_active, true)
   where id = p_id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Le code % sert déjà à une autre famille.', v_code using errcode = '23505';
end;
$$;
comment on function public.save_asset_category is
  'Ajoute ou modifie une famille d''immobilisations (asset.record, toute l''organisation) ; les fiches existantes ne changent pas.';

-- -----------------------------------------------------------------------------
-- Fiches
-- -----------------------------------------------------------------------------
create or replace function app.require_asset_permission(p_facility_id uuid, p_permission text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission(p_permission, p_facility_id) then
    raise exception 'Vous n''avez pas ce droit sur les immobilisations de cet établissement.' using errcode = '42501';
  end if;
  return app.current_organization_id();
end;
$$;

-- Fiche lisible par la personne connectée ; un bien d'ailleurs est « introuvable », comme un bien qui n'existe pas.
create or replace function app.read_asset(p_id uuid)
returns public.assets
language plpgsql
stable
set search_path = ''
as $$
declare
  v_row public.assets;
begin
  select a.* into v_row from public.assets a where a.id = p_id and a.organization_id = app.current_organization_id();
  if v_row.id is null or auth.uid() is null or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('asset.view', v_row.facility_id) then
    raise exception 'Cette fiche est introuvable.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

create or replace function app.lock_asset(p_id uuid, p_permission text)
returns public.assets
language plpgsql
set search_path = ''
as $$
declare
  v_row public.assets := app.read_asset(p_id);
begin
  perform app.require_asset_permission(v_row.facility_id, p_permission);
  perform app.lock_accounting(v_row.organization_id);
  select a.* into v_row from public.assets a where a.id = p_id for update;
  return v_row;
end;
$$;

create or replace function app.json_day(p_obj jsonb, p_key text, p_label text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text := app.json_text(p_obj, p_key, 10, p_label);
begin
  if v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception '% : date attendue (AAAA-MM-JJ).', p_label using errcode = '22023';
  end if;
  return make_date(split_part(v_text, '-', 1)::int, split_part(v_text, '-', 2)::int, split_part(v_text, '-', 3)::int);
exception when datetime_field_overflow then
  raise exception '% : cette date n''existe pas.', p_label using errcode = '22023';
end;
$$;

-- Nombre entier facultatif ; refuse ce qui est illisible au lieu de le prendre pour zéro.
create or replace function app.json_amount(p_obj jsonb, p_key text, p_label text)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
begin
  if coalesce(p_obj -> p_key, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb) then
    return null;
  end if;
  if app.jsonb_int(p_obj -> p_key) is null then
    raise exception '% : nombre entier attendu.', p_label using errcode = '22023';
  end if;
  return app.jsonb_int(p_obj -> p_key);
end;
$$;

-- Description : modifiable toute la vie du bien.
create or replace function app.read_asset_description(p_row public.assets, p_values jsonb, p_label text)
returns public.assets
language plpgsql
stable
set search_path = ''
as $$
begin
  p_row.name := app.json_text(p_values, 'name', 150, p_label || 'Désignation');
  if p_row.name is null then
    raise exception '%Donnez un nom à ce bien.', p_label using errcode = '22023';
  end if;
  p_row.tag := app.json_text(p_values, 'tag', 40, p_label || 'Code de la clinique');
  p_row.brand := app.json_text(p_values, 'brand', 100, p_label || 'Marque');
  p_row.model := app.json_text(p_values, 'model', 100, p_label || 'Modèle');
  p_row.serial_number := app.json_text(p_values, 'serial_number', 100, p_label || 'Numéro de série');
  p_row.warranty_end := app.json_day(p_values, 'warranty_end', p_label || 'Fin de garantie');
  p_row.notes := app.json_text(p_values, 'notes', 500, p_label || 'Remarques');
  p_row.funding := coalesce(app.json_text(p_values, 'funding', 10, p_label || 'Financement'), 'OWN');
  if p_row.funding not in ('OWN', 'LOAN', 'LEASE', 'GRANT', 'DONATION') then
    raise exception '%Financement inconnu.', p_label using errcode = '22023';
  end if;
  if p_row.tag is not null and exists (
       select 1 from public.assets x where x.organization_id = p_row.organization_id and upper(x.tag) = upper(p_row.tag)
         and x.status in ('TO_VALIDATE', 'ACTIVE') and x.id is distinct from p_row.id) then
    raise exception '%Le code « % » est déjà sur un autre bien.', p_label, p_row.tag using errcode = '23505';
  end if;
  return p_row;
end;
$$;

create or replace function app.read_asset_place(p_row public.assets, p_values jsonb, p_label text)
returns public.assets
language plpgsql
stable
set search_path = ''
as $$
begin
  p_row.service_id := app.json_uuid(p_values, 'service_id', p_label || 'Service');
  p_row.location := app.json_text(p_values, 'location', 150, p_label || 'Emplacement');
  p_row.custodian := app.json_text(p_values, 'custodian', 150, p_label || 'Responsable');
  p_row.condition := coalesce(app.json_text(p_values, 'condition', 10, p_label || 'État'), 'WORKING');
  if p_row.condition not in ('WORKING', 'BROKEN', 'REPAIR', 'IDLE') then
    raise exception '%État inconnu.', p_label using errcode = '22023';
  end if;
  if p_row.service_id is not null
     and not exists (select 1 from public.services s where s.id = p_row.service_id and s.facility_id = p_row.facility_id) then
    raise exception '%Ce service n''est pas dans cet établissement.', p_label using errcode = '22023';
  end if;
  return p_row;
end;
$$;

-- Valeur et amortissement : jusqu'à la validation seulement. La ligne d'écriture est déjà dans p_row.
create or replace function app.read_asset_values(p_row public.assets, p_values jsonb, p_label text)
returns public.assets
language plpgsql
stable
set search_path = ''
as $$
declare
  v_today    date := app.org_today(p_row.organization_id);
  v_line     record;
  v_category public.asset_categories;
  v_parent   public.assets;
  v_start    date;
begin
  select l.*, a.account_number, e.source_type, e.source_id into v_line
  from app.asset_purchase_lines(p_row.organization_id, p_row.facility_id) l
  join public.accounting_accounts a on a.id = l.account_id
  join public.accounting_entries e on e.id = l.entry_id
  where l.line_id = p_row.source_line_id;
  if v_line.line_id is null then
    raise exception 'Cet achat n''est plus dans la comptabilité : son écriture est annulée.' using errcode = '22023';
  end if;
  select c.* into v_category from public.asset_categories c
  where c.id = app.json_uuid(p_values, 'category_id', p_label || 'Famille') and c.organization_id = p_row.organization_id;
  if v_category.id is null or not v_category.is_active then
    raise exception '%Choisissez une famille.', p_label using errcode = '22023';
  end if;
  if v_category.asset_account_id <> v_line.account_id then
    raise exception '%La famille « % » n''est pas celle du compte % où l''achat est passé. Choisissez une autre famille, ou reclassez l''achat.',
      p_label, v_category.name, v_line.account_number using errcode = '22023';
  end if;
  p_row.category_id := v_category.id;
  p_row.asset_account_id := v_category.asset_account_id;

  p_row.parent_asset_id := app.json_uuid(p_values, 'parent_asset_id', p_label || 'Équipement principal');
  if p_row.parent_asset_id is not null then
    select a.* into v_parent from public.assets a where a.id = p_row.parent_asset_id and a.facility_id = p_row.facility_id;
    if v_parent.id is null or v_parent.status not in ('TO_VALIDATE', 'ACTIVE') or v_parent.parent_asset_id is not null or v_parent.id = p_row.id
       or exists (select 1 from public.assets c where c.parent_asset_id = p_row.id and c.status in ('TO_VALIDATE', 'ACTIVE')) then
      raise exception '%L''équipement principal est un bien du registre qui n''est pas lui-même une partie d''un autre.', p_label using errcode = '22023';
    end if;
  end if;

  p_row.cost := app.json_amount(p_values, 'cost', p_label || 'Valeur');
  if p_row.cost is null or p_row.cost < 1 then
    raise exception '%Indiquez la valeur du bien, en FCFA entiers.', p_label using errcode = '22023';
  end if;
  p_row.residual_value := coalesce(app.json_amount(p_values, 'residual_value', p_label || 'Valeur en fin de vie'), 0);
  p_row.acquisition_date := coalesce(app.json_day(p_values, 'acquisition_date', p_label || 'Date d''achat'), v_line.document_date);
  p_row.in_service_date := app.json_day(p_values, 'in_service_date', p_label || 'Mise en service');
  if p_row.acquisition_date > v_today or p_row.acquisition_date < date '1950-01-01' then
    raise exception '%La date d''achat est au plus tard aujourd''hui, et après 1950.', p_label using errcode = '22023';
  end if;
  if p_row.in_service_date > v_today or p_row.in_service_date < p_row.acquisition_date then
    raise exception '%La mise en service est entre l''achat et aujourd''hui. Laissez-la vide si le bien n''est pas encore en service.', p_label
      using errcode = '22023';
  end if;
  p_row.supplier_id := coalesce(
    app.json_uuid(p_values, 'supplier_id', p_label || 'Fournisseur'),
    (select f.supplier_id from public.supplier_invoices f where v_line.source_type = 'SUPPLIER_INVOICE' and f.id = v_line.source_id));
  if p_row.supplier_id is not null
     and not exists (select 1 from public.pharmacy_suppliers s where s.id = p_row.supplier_id and s.organization_id = p_row.organization_id) then
    raise exception '%Ce fournisseur est introuvable.', p_label using errcode = '22023';
  end if;

  -- Une famille sans compte d'amortissement (terrain) ne s'amortit jamais ; dans une autre, un bien peut quand même ne pas s'amortir.
  p_row.method := coalesce(app.json_text(p_values, 'method', 10, p_label || 'Mode d''amortissement'), v_category.default_method);
  if p_row.method not in ('LINEAR', 'DECLINING', 'NONE') or (p_row.method <> 'NONE' and v_category.depreciation_account_id is null) then
    raise exception '%Ce mode d''amortissement ne va pas avec la famille « % ».', p_label, v_category.name using errcode = '22023';
  end if;
  p_row.opening_accumulated := coalesce(app.json_amount(p_values, 'opening_accumulated', p_label || 'Amortissement déjà passé'), 0);
  p_row.opening_date := app.json_day(p_values, 'opening_date', p_label || 'Date de l''amortissement déjà passé');
  if p_row.method = 'NONE' then
    if p_row.opening_accumulated > 0 then
      raise exception '%Un bien qui ne s''amortit pas n''a pas d''amortissement déjà passé.', p_label using errcode = '22023';
    end if;
    p_row.life_months := null;
    p_row.depreciation_account_id := null;
    p_row.opening_date := null;
    p_row.residual_value := 0;
    return p_row;
  end if;
  p_row.depreciation_account_id := v_category.depreciation_account_id;
  p_row.life_months := least(coalesce(app.json_amount(p_values, 'life_months', p_label || 'Durée'), v_category.default_life_months), 9999);
  if p_row.life_months is null or p_row.life_months not between 1 and 1200 then
    raise exception '%Indiquez la durée d''amortissement, de 1 mois à 100 ans.', p_label using errcode = '22023';
  end if;
  if p_row.method = 'DECLINING' and p_row.life_months < 36 then
    raise exception '%Le mode dégressif demande une durée d''au moins 3 ans.', p_label using errcode = '22023';
  end if;
  if p_row.residual_value + p_row.opening_accumulated > p_row.cost then
    raise exception '%La valeur en fin de vie et l''amortissement déjà passé dépassent la valeur du bien.', p_label using errcode = '22023';
  end if;
  -- Repris dans les soldes de départ : ses amortissements d'avant y sont aussi, même s'ils sont à zéro.
  if v_line.is_opening then
    p_row.opening_date := coalesce(p_row.opening_date, v_line.entry_date - 1);
  end if;
  select s.start_date into v_start from public.accounting_settings s where s.organization_id = p_row.organization_id;
  if p_row.opening_accumulated > 0 and p_row.opening_date is null then
    raise exception '%Dites jusqu''à quelle fin de mois l''amortissement est déjà passé.', p_label using errcode = '22023';
  end if;
  if p_row.opening_date is not null then
    if extract(day from p_row.opening_date + 1) <> 1 or p_row.opening_date < v_start - 1 or p_row.opening_date >= v_today then
      raise exception '%L''amortissement déjà passé s''arrête à une fin de mois, au plus tôt le % (veille du départ de la comptabilité).', p_label,
        to_char(v_start - 1, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    if p_row.opening_accumulated > 0 and (p_row.in_service_date is null or p_row.in_service_date > p_row.opening_date) then
      raise exception '%Un bien déjà amorti a été mis en service avant le %.', p_label, to_char(p_row.opening_date + 1, 'DD/MM/YYYY')
        using errcode = '22023';
    end if;
  end if;
  -- Refuse une durée déjà finie alors qu'il reste à amortir.
  perform app.first_asset_plan(p_row);
  return p_row;
end;
$$;

create or replace function app.insert_asset_movement(p_asset public.assets, p_date date, p_note text)
returns void
language sql
set search_path = ''
as $$
  insert into public.asset_movements (organization_id, facility_id, asset_id, moved_on, service_id, location, custodian, condition, note)
  values (p_asset.organization_id, p_asset.facility_id, p_asset.id, p_date, p_asset.service_id, p_asset.location, p_asset.custodian, p_asset.condition, p_note)
$$;

-- D'où vient la valeur : p_values.other_sources = [{entry_line_id, amount}] pour le transport, la douane, un acompte… ; le reste vient
-- de la ligne principale.
create or replace function app.save_asset_sources(p_asset public.assets, p_values jsonb, p_label text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_others jsonb := coalesce(nullif(p_values -> 'other_sources', 'null'::jsonb), '[]'::jsonb);
  v_source record;
  v_line   record;
  v_amount bigint;
  v_rest   bigint := p_asset.cost;
begin
  if jsonb_typeof(v_others) <> 'array' or jsonb_array_length(v_others) > 50 then
    raise exception '%Autres achats illisibles (50 au plus).', p_label using errcode = '22023';
  end if;
  -- Fiche corrigée sans parler de ses autres achats : ils restent.
  if not p_values ? 'other_sources' then
    select coalesce(jsonb_agg(jsonb_build_object('entry_line_id', s.entry_line_id, 'amount', s.amount)), '[]'::jsonb) into v_others
    from public.asset_sources s where s.asset_id = p_asset.id and s.entry_line_id <> p_asset.source_line_id;
  end if;
  delete from public.asset_sources s where s.asset_id = p_asset.id;
  for v_source in select app.json_uuid(x.value, 'entry_line_id', p_label || 'Autre achat') as line_id, x.value from jsonb_array_elements(v_others) x (value) loop
    select l.* into v_line from app.asset_purchase_lines(p_asset.organization_id, p_asset.facility_id) l where l.line_id = v_source.line_id;
    if v_line.line_id is null or v_line.account_id <> p_asset.asset_account_id or v_line.is_ignored or v_source.line_id = p_asset.source_line_id then
      raise exception '%Un autre achat est une autre ligne à inscrire, sur le même compte que le bien.', p_label using errcode = '22023';
    end if;
    v_amount := app.json_amount(v_source.value, 'amount', p_label || 'Montant d''un autre achat');
    if v_amount is null or v_amount < 1 then
      raise exception '%Indiquez la part de chaque autre achat, en FCFA.', p_label using errcode = '22023';
    end if;
    if exists (select 1 from public.asset_sources s where s.asset_id = p_asset.id and s.entry_line_id = v_source.line_id) then
      raise exception '%Le même achat est cité deux fois.', p_label using errcode = '22023';
    end if;
    insert into public.asset_sources (asset_id, entry_line_id, organization_id, facility_id, amount)
    values (p_asset.id, v_source.line_id, p_asset.organization_id, p_asset.facility_id, v_amount);
    v_rest := v_rest - v_amount;
  end loop;
  if v_rest < 1 then
    raise exception '%La valeur du bien comprend tous ses achats : elle dépasse la somme des autres achats.', p_label using errcode = '22023';
  end if;
  insert into public.asset_sources (asset_id, entry_line_id, organization_id, facility_id, amount)
  values (p_asset.id, p_asset.source_line_id, p_asset.organization_id, p_asset.facility_id, v_rest);
end;
$$;

-- Aucune ligne d'achat de ces biens n'est inscrite pour plus que son montant.
create or replace function app.check_asset_sources(p_asset_ids uuid[], p_org uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_line record;
begin
  select l.* into v_line from app.asset_purchase_lines(p_org, null) l
  where l.registered > l.amount and l.line_id in (select s.entry_line_id from public.asset_sources s where s.asset_id = any (p_asset_ids)) limit 1;
  if v_line.line_id is not null then
    raise exception 'Les fiches de cet achat font % FCFA, mais l''écriture n''en porte que %.', app.fcfa(v_line.registered), app.fcfa(v_line.amount)
      using errcode = '22023';
  end if;
end;
$$;

-- p_assets : une fiche par bien (cinq lits : cinq fiches), chacune avec tous ses champs ; voir app.save_asset_sources pour un bien payé
-- par plusieurs achats.
create or replace function public.register_assets(p_entry_line_id uuid, p_assets jsonb, p_submission_id uuid default null)
returns setof public.assets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_line  record;
  v_hash  text;
  v_known text;
  v_rec   record;
  v_label text;
  v_row   public.assets;
  v_empty public.assets;
  v_ids   uuid[] := array[]::uuid[];
begin
  select l.* into v_line from app.asset_purchase_lines(v_org, null) l where l.line_id = p_entry_line_id;
  if v_line.line_id is null or not app.has_permission('asset.view', v_line.facility_id) then
    raise exception 'Cette ligne d''achat est introuvable.' using errcode = 'P0002';
  end if;
  perform app.require_asset_permission(v_line.facility_id, 'asset.record');
  perform app.lock_accounting(v_org);
  if p_submission_id is not null then
    v_hash := md5(jsonb_build_array(p_entry_line_id, p_assets, auth.uid())::text);
    select a.submission_hash into v_known from public.assets a where a.organization_id = v_org and a.submission_id = p_submission_id limit 1;
    if found then
      perform app.check_resubmission(v_hash, v_known);
      return query select a.* from public.assets a
                   where a.organization_id = v_org and a.submission_id = p_submission_id order by a.submission_position;
      return;
    end if;
  end if;
  if p_assets is null or jsonb_typeof(p_assets) <> 'array' or jsonb_array_length(p_assets) not between 1 and 200 then
    raise exception 'Remplissez de 1 à 200 fiches à la fois.' using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_ignored_lines i where i.entry_line_id = p_entry_line_id) then
    raise exception 'Cet achat a été laissé hors du registre : remettez-le d''abord dans la liste.' using errcode = '22023';
  end if;
  for v_rec in select x.value, x.n from jsonb_array_elements(p_assets) with ordinality as x (value, n) order by x.n loop
    v_label := case when jsonb_array_length(p_assets) > 1 then format('Fiche %s : ', v_rec.n) else '' end;
    if jsonb_typeof(v_rec.value) <> 'object' then
      raise exception '%Fiche illisible.', v_label using errcode = '22023';
    end if;
    v_row := v_empty;
    v_row.id := gen_random_uuid();
    v_row.organization_id := v_org;
    v_row.facility_id := v_line.facility_id;
    v_row.source_line_id := p_entry_line_id;
    v_row := app.read_asset_description(v_row, v_rec.value, v_label);
    v_row := app.read_asset_place(v_row, v_rec.value, v_label);
    v_row := app.read_asset_values(v_row, v_rec.value, v_label);
    insert into public.assets (id, organization_id, facility_id, category_id, parent_asset_id, name, tag, brand, model, serial_number, supplier_id,
                               source_line_id, asset_account_id, depreciation_account_id, acquisition_date, cost, in_service_date, opening_date,
                               opening_accumulated, residual_value, method, life_months, funding, service_id, location, custodian, condition,
                               warranty_end, notes, recorded_by, editors, submission_id, submission_hash, submission_position)
    values (v_row.id, v_org, v_row.facility_id, v_row.category_id, v_row.parent_asset_id, v_row.name, v_row.tag, v_row.brand, v_row.model,
            v_row.serial_number, v_row.supplier_id, v_row.source_line_id, v_row.asset_account_id, v_row.depreciation_account_id, v_row.acquisition_date,
            v_row.cost, v_row.in_service_date, v_row.opening_date, v_row.opening_accumulated, v_row.residual_value, v_row.method, v_row.life_months,
            v_row.funding, v_row.service_id, v_row.location, v_row.custodian, v_row.condition, v_row.warranty_end, v_row.notes, auth.uid(), array[auth.uid()],
            p_submission_id, v_hash, case when p_submission_id is not null then v_rec.n end)
    returning * into v_row;
    perform app.save_asset_sources(v_row, v_rec.value, v_label);
    v_ids := v_ids || v_row.id;
    perform app.insert_asset_movement(v_row, coalesce(v_row.in_service_date, v_row.acquisition_date), null);
    perform app.emit_event('asset.registered', 'asset', v_row.id, v_row.facility_id, '{}'::jsonb);
    return next v_row;
  end loop;
  perform app.check_asset_sources(v_ids, v_org);
end;
$$;
comment on function public.register_assets is
  'Inscrit un ou plusieurs biens depuis une ligne d''achat validée (asset.record) ; ils attendent la validation du directeur financier.';

create or replace function public.update_asset(p_id uuid, p_values jsonb, p_expected_updated_at timestamptz)
returns public.assets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.assets := app.lock_asset(p_id, 'asset.record');
  v_last public.asset_movements;
begin
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette fiche a changé entre-temps. Relisez-la avant de l''enregistrer.' using errcode = '40001';
  end if;
  if v_row.status in ('CANCELLED', 'DISPOSED') then
    raise exception 'Ce bien n''est plus au registre : sa fiche ne change plus.' using errcode = '22023';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Fiche illisible.' using errcode = '22023';
  end if;
  v_row := app.read_asset_description(v_row, p_values, '');
  if v_row.status = 'ACTIVE' then
    -- Le directeur financier décide sur le bien qu'il a lu.
    if exists (select 1 from public.asset_disposals d where d.asset_id = p_id and d.status = 'TO_VALIDATE') then
      raise exception 'La sortie de ce bien attend sa validation : sa fiche ne change pas entre-temps.' using errcode = '22023';
    end if;
    update public.assets
       set name = v_row.name, tag = v_row.tag, brand = v_row.brand, model = v_row.model, serial_number = v_row.serial_number,
           warranty_end = v_row.warranty_end, notes = v_row.notes, funding = v_row.funding
     where id = p_id returning * into v_row;
    return v_row;
  end if;
  v_row := app.read_asset_place(v_row, p_values, '');
  v_row := app.read_asset_values(v_row, p_values, '');
  -- Corrigée, elle attend de nouveau le directeur financier.
  update public.assets
     set category_id = v_row.category_id, parent_asset_id = v_row.parent_asset_id, name = v_row.name, tag = v_row.tag, brand = v_row.brand,
         model = v_row.model, serial_number = v_row.serial_number, supplier_id = v_row.supplier_id, asset_account_id = v_row.asset_account_id,
         depreciation_account_id = v_row.depreciation_account_id, acquisition_date = v_row.acquisition_date, cost = v_row.cost,
         in_service_date = v_row.in_service_date, opening_date = v_row.opening_date, opening_accumulated = v_row.opening_accumulated,
         residual_value = v_row.residual_value, method = v_row.method, life_months = v_row.life_months, funding = v_row.funding,
         service_id = v_row.service_id, location = v_row.location, custodian = v_row.custodian, condition = v_row.condition,
         warranty_end = v_row.warranty_end, notes = v_row.notes, status = 'TO_VALIDATE', recorded_by = auth.uid(), recorded_at = now(),
         editors = array(select distinct x from unnest(v_row.editors || auth.uid()) x),
         decided_by = null, decided_at = null, decision_note = null
   where id = p_id returning * into v_row;
  perform app.save_asset_sources(v_row, p_values, '');
  perform app.check_asset_sources(array[p_id], v_row.organization_id);
  select m.* into v_last from public.asset_movements m where m.asset_id = p_id order by m.created_at desc limit 1;
  if (v_last.service_id, v_last.location, v_last.custodian, v_last.condition)
     is distinct from (v_row.service_id, v_row.location, v_row.custodian, v_row.condition) then
    perform app.insert_asset_movement(v_row, coalesce(v_row.in_service_date, v_row.acquisition_date), 'Fiche corrigée avant sa validation');
  end if;
  return v_row;
end;
$$;
comment on function public.update_asset is
  'Corrige toute la fiche avant sa validation ; ensuite, seulement sa description (asset.record). 40001 si elle a changé depuis sa lecture.';

create or replace function app.activate_first_plan(p_asset public.assets)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_plan public.asset_plans := app.first_asset_plan(p_asset);
begin
  if v_plan.from_date is null then
    return;
  end if;
  insert into public.asset_plans (organization_id, facility_id, asset_id, plan_number, method, life_months, residual_value, from_date,
                                  opening_accumulated, depreciable_amount, duration_days, status, recorded_by, decided_by, decided_at)
  values (v_plan.organization_id, v_plan.facility_id, v_plan.asset_id, 1, v_plan.method, v_plan.life_months, v_plan.residual_value, v_plan.from_date,
          v_plan.opening_accumulated, v_plan.depreciable_amount, v_plan.duration_days, 'ACTIVE', p_asset.recorded_by, p_asset.decided_by,
          p_asset.decided_at);
end;
$$;

-- p_assets = [{id, updated_at}] : la version que la personne a lue.
create or replace function public.decide_assets(p_assets jsonb, p_decision text, p_reason text default null)
returns setof public.assets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_rec    record;
  v_row    public.assets;
begin
  if p_decision is null or p_decision not in ('ACTIVE', 'REFUSED') then
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  if p_decision = 'REFUSED' and v_reason is null then
    raise exception 'Indiquez le motif du refus.' using errcode = '22023';
  end if;
  if p_assets is null or jsonb_typeof(p_assets) <> 'array' or jsonb_array_length(p_assets) not between 1 and 200 then
    raise exception 'Choisissez de 1 à 200 fiches.' using errcode = '22023';
  end if;
  for v_rec in
    select app.json_uuid(x.value, 'id', 'Fiche') as id, x.value ->> 'updated_at' as updated_at from jsonb_array_elements(p_assets) x (value)
  loop
    v_row := app.lock_asset(v_rec.id, 'asset.validate');
    if v_row.status <> 'TO_VALIDATE' then
      raise exception 'La fiche % n''attend plus de décision.', v_row.asset_number using errcode = '22023';
    end if;
    if not coalesce(pg_input_is_valid(v_rec.updated_at, 'timestamptz'), false) or v_row.updated_at <> v_rec.updated_at::timestamptz then
      raise exception 'La fiche % a changé depuis que vous l''avez lue. Relisez-la.', v_row.asset_number using errcode = '40001';
    end if;
    if auth.uid() = any (v_row.editors) then
      raise exception 'Celui qui a rempli ou corrigé la fiche % ne la valide pas.', v_row.asset_number using errcode = '42501';
    end if;
    update public.assets set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = v_reason
    where id = v_row.id returning * into v_row;
    if p_decision = 'ACTIVE' then
      perform app.activate_first_plan(v_row);
    end if;
    perform app.emit_event('asset.decided', 'asset', v_row.id, v_row.facility_id, jsonb_build_object('status', p_decision));
    return next v_row;
  end loop;
end;
$$;
comment on function public.decide_assets is
  'Valide (ACTIVE) ou refuse des fiches (asset.validate), jamais les siennes ; validées, elles s''amortissent au prochain passage.';

-- La date de mise en service lance l'amortissement : le comptable la demande, le directeur financier la valide avec
-- decide_asset_plan. Un bien qui ne s'amortit pas se met en service tout de suite.
create or replace function public.request_asset_in_service(p_id uuid, p_date date)
returns public.assets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.assets := app.lock_asset(p_id, 'asset.record');
begin
  if v_row.status <> 'ACTIVE' or v_row.in_service_date is not null then
    raise exception 'Seul un bien validé et pas encore en service se met en service.' using errcode = '22023';
  end if;
  if p_date is null or p_date > app.org_today(v_row.organization_id) or p_date < v_row.acquisition_date then
    raise exception 'La mise en service est entre l''achat (%) et aujourd''hui.', to_char(v_row.acquisition_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_plans p where p.asset_id = p_id and p.status = 'TO_VALIDATE') then
    raise exception 'La mise en service de ce bien attend déjà sa validation.' using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_disposals d where d.asset_id = p_id and d.status = 'TO_VALIDATE') then
    raise exception 'La sortie de ce bien attend sa validation.' using errcode = '22023';
  end if;
  if v_row.method = 'NONE' then
    update public.assets set in_service_date = p_date where id = p_id returning * into v_row;
    return v_row;
  end if;
  insert into public.asset_plans (organization_id, facility_id, asset_id, plan_number, method, life_months, residual_value, from_date, reason, status, recorded_by)
  values (v_row.organization_id, v_row.facility_id, p_id, (select coalesce(max(p.plan_number), 0) + 1 from public.asset_plans p where p.asset_id = p_id),
          v_row.method, v_row.life_months, v_row.residual_value, p_date, 'Mise en service', 'TO_VALIDATE', auth.uid());
  perform app.emit_event('asset.in_service_requested', 'asset', p_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.request_asset_in_service is
  'Demande la mise en service d''un bien validé (asset.record) ; validée par decide_asset_plan, son amortissement commence ce jour-là.';

-- Déplacement, nouveau responsable, panne ou remise en marche. p_values = {service_id, location, custodian, condition}.
create or replace function public.move_asset(p_id uuid, p_values jsonb, p_moved_on date, p_note text, p_expected_updated_at timestamptz)
returns public.assets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.assets := app.lock_asset(p_id, 'asset.record');
  v_note text := app.optional_text(p_note, 300, 'Remarque');
  v_old  public.assets := v_row;
begin
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette fiche a changé entre-temps. Relisez-la avant de l''enregistrer.' using errcode = '40001';
  end if;
  if v_row.status <> 'ACTIVE' then
    raise exception 'Seul un bien au registre se déplace.' using errcode = '22023';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Fiche illisible.' using errcode = '22023';
  end if;
  if p_moved_on is null or p_moved_on > app.org_today(v_row.organization_id)
     or p_moved_on < (select max(m.moved_on) from public.asset_movements m where m.asset_id = p_id) then
    raise exception 'La date est entre le dernier changement noté et aujourd''hui.' using errcode = '22023';
  end if;
  v_row := app.read_asset_place(v_row, p_values, '');
  if (v_row.service_id, v_row.location, v_row.custodian, v_row.condition)
     is not distinct from (v_old.service_id, v_old.location, v_old.custodian, v_old.condition) then
    raise exception 'Rien n''a changé : service, emplacement, responsable et état sont les mêmes.' using errcode = '22023';
  end if;
  update public.assets set service_id = v_row.service_id, location = v_row.location, custodian = v_row.custodian, condition = v_row.condition
  where id = p_id returning * into v_row;
  perform app.insert_asset_movement(v_row, p_moved_on, v_note);
  return v_row;
end;
$$;
comment on function public.move_asset is
  'Note un déplacement, un nouveau responsable ou un changement d''état ; l''historique reste (asset.record).';

create or replace function public.cancel_asset(p_id uuid, p_reason text)
returns public.assets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.assets := app.read_asset(p_id);
begin
  -- Avant la validation, celui qui remplit retire ; après, seul le directeur financier annule.
  v_row := app.lock_asset(p_id, case when v_row.status in ('TO_VALIDATE', 'REFUSED') then 'asset.record' else 'asset.validate' end);
  if v_row.status not in ('TO_VALIDATE', 'REFUSED', 'ACTIVE') then
    raise exception 'Cette fiche ne s''annule plus.' using errcode = '22023';
  end if;
  -- Relue sous verrou : elle a pu être validée entre-temps.
  if v_row.status = 'ACTIVE' then
    perform app.require_asset_permission(v_row.facility_id, 'asset.validate');
    if auth.uid() = any (v_row.editors) then
      raise exception 'Celui qui a rempli la fiche ne l''annule pas une fois validée.' using errcode = '42501';
    end if;
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous annulez cette fiche.' using errcode = '22023';
  end if;
  if exists (select 1 from public.assets c where c.parent_asset_id = p_id and c.status in ('TO_VALIDATE', 'ACTIVE')) then
    raise exception 'Ce bien a des parties au registre : annulez-les d''abord.' using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_plans p where p.asset_id = p_id and p.status = 'TO_VALIDATE')
     or exists (select 1 from public.asset_disposals d where d.asset_id = p_id and d.status = 'TO_VALIDATE') then
    raise exception 'Une mise en service, une révision ou une sortie de ce bien attend une décision : refusez-la d''abord.' using errcode = '22023';
  end if;
  if v_row.status = 'ACTIVE' then
    perform app.take_back_depreciation(v_row, null);
  end if;
  update public.assets set status = 'CANCELLED', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = v_reason
  where id = p_id returning * into v_row;
  perform app.emit_event('asset.cancelled', 'asset', p_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_asset is
  'Annule une fiche fausse : par celui qui remplit avant la validation (asset.record), par le directeur financier ensuite (asset.validate). Ses amortissements sont repris, et l''achat peut être inscrit de nouveau.';

create or replace function public.ignore_asset_line(p_entry_line_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_line   record;
begin
  select l.* into v_line from app.asset_purchase_lines(v_org, null) l where l.line_id = p_entry_line_id;
  if v_line.line_id is null or not app.has_permission('asset.view', v_line.facility_id) then
    raise exception 'Cette ligne d''achat est introuvable.' using errcode = 'P0002';
  end if;
  perform app.require_asset_permission(v_line.facility_id, 'asset.record');
  perform app.lock_accounting(v_org);
  -- Sans motif : la ligne revient dans la liste.
  delete from public.asset_ignored_lines i where i.entry_line_id = p_entry_line_id;
  if v_reason is not null then
    insert into public.asset_ignored_lines (entry_line_id, organization_id, facility_id, reason)
    values (p_entry_line_id, v_org, v_line.facility_id, v_reason);
  end if;
end;
$$;
comment on function public.ignore_asset_line is
  'Laisse un achat (ou ce qu''il en reste) hors du registre, avec un motif ; sans motif, le remet dans la liste (asset.record).';

-- -----------------------------------------------------------------------------
-- Révision du plan
-- -----------------------------------------------------------------------------
-- p_remaining_months compte à partir du premier jour pas encore amorti.
create or replace function public.request_asset_revision(p_id uuid, p_method text, p_remaining_months int, p_residual_value bigint, p_reason text)
returns public.asset_plans
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_asset  public.assets := app.lock_asset(p_id, 'asset.record');
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_plan   public.asset_plans;
begin
  if v_asset.status <> 'ACTIVE' or not exists (select 1 from public.asset_plans p where p.asset_id = p_id and p.status = 'ACTIVE') then
    raise exception 'Seul un bien en service et amorti se révise.' using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_plans p where p.asset_id = p_id and p.status = 'TO_VALIDATE') then
    raise exception 'Une révision de ce bien attend déjà sa validation.' using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_disposals d where d.asset_id = p_id and d.status = 'TO_VALIDATE') then
    raise exception 'La sortie de ce bien attend sa validation.' using errcode = '22023';
  end if;
  if p_method is null or p_method not in ('LINEAR', 'DECLINING') then
    raise exception 'Choisissez le mode d''amortissement.' using errcode = '22023';
  end if;
  if p_remaining_months is null or p_remaining_months not between (case p_method when 'DECLINING' then 36 else 1 end) and 1200 then
    raise exception 'Indiquez combien de mois il reste à amortir (100 ans au plus ; au moins 36 mois en dégressif).' using errcode = '22023';
  end if;
  if p_residual_value is null or p_residual_value < 0
     or p_residual_value > v_asset.cost - (select b.accumulated from app.asset_booked(p_id) b) then
    raise exception 'La valeur en fin de vie est entre zéro et ce qui reste à amortir.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi le plan change.' using errcode = '22023';
  end if;
  insert into public.asset_plans (organization_id, facility_id, asset_id, plan_number, method, life_months, residual_value, reason, status, recorded_by)
  values (v_asset.organization_id, v_asset.facility_id, p_id, (select max(p.plan_number) + 1 from public.asset_plans p where p.asset_id = p_id),
          p_method, p_remaining_months, p_residual_value, v_reason, 'TO_VALIDATE', auth.uid()) returning * into v_plan;
  perform app.emit_event('asset.revision_requested', 'asset', p_id, v_asset.facility_id, '{}'::jsonb);
  return v_plan;
end;
$$;
comment on function public.request_asset_revision is
  'Demande une nouvelle durée, un autre mode ou une autre valeur en fin de vie, pour la suite seulement (asset.record).';

create or replace function public.decide_asset_plan(p_plan_id uuid, p_decision text, p_reason text default null)
returns public.asset_plans
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_plan   public.asset_plans;
  v_first  public.asset_plans;
  v_asset  public.assets;
  v_from   date;
  v_last   date;
  v_booked record;
begin
  if p_decision is null or p_decision not in ('ACTIVE', 'REFUSED', 'CANCELLED') then
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  select p.* into v_plan from public.asset_plans p where p.id = p_plan_id;
  -- Le comptable peut retirer une demande ; le directeur financier décide.
  v_asset := app.lock_asset(v_plan.asset_id, case when p_decision = 'CANCELLED' then 'asset.record' else 'asset.validate' end);
  select p.* into v_plan from public.asset_plans p where p.id = p_plan_id for update;
  if v_plan.status <> 'TO_VALIDATE' then
    raise exception 'Cette demande n''attend plus de décision.' using errcode = '22023';
  end if;
  if p_decision <> 'CANCELLED' and v_plan.recorded_by = auth.uid() then
    raise exception 'Celui qui fait la demande ne la décide pas.' using errcode = '42501';
  end if;
  if p_decision <> 'ACTIVE' then
    if v_reason is null then
      raise exception 'Indiquez le motif.' using errcode = '22023';
    end if;
    update public.asset_plans set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = v_reason
    where id = p_plan_id returning * into v_plan;
    return v_plan;
  end if;
  -- Mise en service : from_date porte la date demandée.
  if v_asset.in_service_date is null then
    update public.assets set in_service_date = v_plan.from_date where id = v_asset.id returning * into v_asset;
    v_first := app.first_asset_plan(v_asset);
    update public.asset_plans
       set status = 'ACTIVE', decided_by = auth.uid(), decided_at = now(), decision_note = v_reason, from_date = v_first.from_date,
           opening_accumulated = v_first.opening_accumulated, depreciable_amount = v_first.depreciable_amount, duration_days = v_first.duration_days
     where id = p_plan_id returning * into v_plan;
    perform app.emit_event('asset.put_in_service', 'asset', v_asset.id, v_asset.facility_id, '{}'::jsonb);
    return v_plan;
  end if;
  -- Les mois finis suivent l'ancien plan ; le nouveau prend la suite.
  perform app.prepare_depreciations(v_asset.organization_id, v_asset.facility_id);
  select b.* into v_booked from app.asset_booked(v_asset.id) b;
  v_last := date_trunc('month', app.org_today(v_asset.organization_id))::date - 1;
  select min(p.from_date) into v_from from public.asset_plans p where p.asset_id = v_asset.id and p.status = 'ACTIVE';
  -- Des mois finis pas encore passés (mois clôturés) : le nouveau plan part de là où l'on s'est arrêté.
  v_from := greatest(v_from, 1 + case when v_booked.accumulated = app.asset_accumulated(v_asset.id, v_last) then greatest(v_last, v_booked.booked_to)
                                      else v_booked.booked_to end);
  if v_asset.cost - v_plan.residual_value - v_booked.accumulated < 0 then
    raise exception 'La valeur en fin de vie dépasse maintenant ce qui reste à amortir : refusez cette demande.' using errcode = '22023';
  end if;
  update public.asset_plans
     set status = 'ACTIVE', decided_by = auth.uid(), decided_at = now(), decision_note = v_reason, from_date = v_from,
         opening_accumulated = v_booked.accumulated, depreciable_amount = v_asset.cost - v_plan.residual_value - v_booked.accumulated,
         duration_days = v_plan.life_months * 30
   where id = p_plan_id returning * into v_plan;
  perform app.emit_event('asset.revised', 'asset', v_asset.id, v_asset.facility_id, '{}'::jsonb);
  return v_plan;
end;
$$;
comment on function public.decide_asset_plan is
  'Valide (ACTIVE) ou refuse une mise en service ou une révision (asset.validate) ; CANCELLED retire la demande (asset.record). Rien de déjà passé ne change.';

-- -----------------------------------------------------------------------------
-- Sorties
-- -----------------------------------------------------------------------------
create or replace function public.request_asset_disposal(
  p_id uuid, p_disposal_type text, p_disposal_date date, p_reason text, p_price bigint default 0, p_buyer text default null
)
returns public.asset_disposals
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_asset  public.assets := app.lock_asset(p_id, 'asset.record');
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_buyer  text := app.optional_text(p_buyer, 150, 'Acheteur');
  v_row    public.asset_disposals;
begin
  if v_asset.status <> 'ACTIVE' then
    raise exception 'Seul un bien au registre peut en sortir.' using errcode = '22023';
  end if;
  if p_disposal_type is null or p_disposal_type not in ('SALE', 'SCRAP', 'LOSS', 'DONATION') then
    raise exception 'Dites comment le bien sort : vente, rebut, perte ou don.' using errcode = '22023';
  end if;
  if p_disposal_date is null or p_disposal_date > app.org_today(v_asset.organization_id)
     or p_disposal_date < greatest(v_asset.acquisition_date, v_asset.in_service_date, v_asset.opening_date + 1,
                                   (select s.start_date from public.accounting_settings s where s.organization_id = v_asset.organization_id)) then
    raise exception 'La date de sortie est entre l''arrivée du bien (ou le départ de la comptabilité) et aujourd''hui.' using errcode = '22023';
  end if;
  if p_price < 0 or p_price > 100000000000 or (p_disposal_type = 'SALE') <> (coalesce(p_price, 0) > 0) then
    raise exception 'Une vente a un prix ; les autres sorties n''en ont pas.' using errcode = '22023';
  end if;
  if p_disposal_type = 'SALE' and v_buyer is null then
    raise exception 'Indiquez qui achète.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi ce bien sort du registre.' using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_disposals d where d.asset_id = p_id and d.status = 'TO_VALIDATE') then
    raise exception 'La sortie de ce bien attend déjà sa validation.' using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_plans p where p.asset_id = p_id and p.status = 'TO_VALIDATE') then
    raise exception 'Une révision de ce bien attend une décision.' using errcode = '22023';
  end if;
  if exists (select 1 from public.assets c where c.parent_asset_id = p_id and c.status in ('TO_VALIDATE', 'ACTIVE')) then
    raise exception 'Ce bien a des parties au registre : sortez-les d''abord.' using errcode = '22023';
  end if;
  insert into public.asset_disposals (organization_id, facility_id, asset_id, disposal_type, disposal_date, price, buyer, reason, recorded_by)
  values (v_asset.organization_id, v_asset.facility_id, p_id, p_disposal_type, p_disposal_date, coalesce(p_price, 0),
          -- Pour un don : à qui.
          case when p_disposal_type in ('SALE', 'DONATION') then v_buyer end, v_reason, auth.uid()) returning * into v_row;
  perform app.emit_event('asset.disposal_requested', 'asset', p_id, v_asset.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.request_asset_disposal is 'Demande la sortie d''un bien : vente, rebut, perte ou vol, don (asset.record).';

create or replace function public.decide_asset_disposal(p_disposal_id uuid, p_decision text, p_reason text default null)
returns public.asset_disposals
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.asset_disposals;
  v_asset  public.assets;
  v_total  bigint;
begin
  if p_decision is null or p_decision not in ('CONFIRMED', 'REFUSED', 'CANCELLED') then
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  select d.* into v_row from public.asset_disposals d where d.id = p_disposal_id;
  v_asset := app.lock_asset(v_row.asset_id,
                            case when p_decision = 'CANCELLED' and v_row.status = 'TO_VALIDATE' then 'asset.record' else 'asset.validate' end);
  select d.* into v_row from public.asset_disposals d where d.id = p_disposal_id for update;
  if v_row.status <> 'TO_VALIDATE' and not (v_row.status = 'CONFIRMED' and p_decision = 'CANCELLED') then
    raise exception 'Cette sortie n''attend plus de décision.' using errcode = '22023';
  end if;
  -- Relue sous verrou : elle a pu être validée entre-temps.
  if v_row.status = 'CONFIRMED' then
    perform app.require_asset_permission(v_asset.facility_id, 'asset.validate');
  end if;
  if v_row.recorded_by = auth.uid() and not (p_decision = 'CANCELLED' and v_row.status = 'TO_VALIDATE') then
    raise exception 'Celui qui demande une sortie ne la décide pas.' using errcode = '42501';
  end if;
  if p_decision = 'CONFIRMED' then
    if app.accounting_open_date(v_asset.organization_id, v_row.disposal_date) is null then
      raise exception 'Aucun mois n''est ouvert pour une sortie du %.', to_char(v_row.disposal_date, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    -- Amorti jusqu'au jour de la sortie, ni plus ni moins.
    perform app.prepare_depreciations(v_asset.organization_id, v_asset.facility_id);
    v_total := app.asset_accumulated(v_asset.id, v_row.disposal_date);
    perform app.take_back_depreciation(v_asset, v_row.disposal_date);
    perform app.insert_asset_depreciation(v_asset, v_row.disposal_date, v_total - (select b.accumulated from app.asset_booked(v_asset.id) b));
    update public.assets set status = 'DISPOSED' where id = v_asset.id;
    update public.asset_disposals set status = 'CONFIRMED', confirmed_by = auth.uid(), confirmed_at = now(), cost = v_asset.cost, accumulated = v_total
    where id = p_disposal_id returning * into v_row;
  else
    if v_reason is null then
      raise exception 'Indiquez le motif.' using errcode = '22023';
    end if;
    -- Le bien revient au registre ; les mois manqués se rattrapent au prochain passage.
    if v_row.status = 'CONFIRMED' then
      if exists (select 1 from public.accounting_accounts c
                 where c.id in (v_asset.asset_account_id, v_asset.depreciation_account_id) and not (c.is_active and c.allows_posting)) then
        raise exception 'Un compte de ce bien est désactivé : réactivez-le d''abord dans le plan comptable.' using errcode = '22023';
      end if;
      if exists (select 1 from public.assets x where x.organization_id = v_asset.organization_id and upper(x.tag) = upper(v_asset.tag)
                   and x.status in ('TO_VALIDATE', 'ACTIVE')) then
        raise exception 'Le code « % » est maintenant sur un autre bien : changez-le d''abord là-bas.', v_asset.tag using errcode = '23505';
      end if;
      update public.assets set status = 'ACTIVE' where id = v_asset.id;
    end if;
    update public.asset_disposals set status = p_decision, ended_by = auth.uid(), ended_at = now(), end_reason = v_reason
    where id = p_disposal_id returning * into v_row;
  end if;
  perform app.emit_event('asset.disposal_decided', 'asset', v_asset.id, v_asset.facility_id, jsonb_build_object('status', p_decision));
  return v_row;
end;
$$;
comment on function public.decide_asset_disposal is
  'Valide (CONFIRMED) ou refuse une sortie ; CANCELLED retire une demande (asset.record) ou annule une sortie validée (asset.validate).';

-- -----------------------------------------------------------------------------
-- Lectures
-- -----------------------------------------------------------------------------
create or replace function public.assets_to_register(p_facility_id uuid, p_include_ignored boolean default false)
returns table (entry_line_id uuid, entry_id uuid, entry_number text, document_date date, document_reference text, description text, account_id uuid,
               account_number text, account_name text, supplier_id uuid, supplier_name text, is_opening boolean, amount bigint, registered_amount bigint,
               remaining_amount bigint, ignored_reason text, items jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_asset_permission(p_facility_id, 'asset.view');
begin
  return query
  select l.line_id, l.entry_id, e.entry_number::text, e.document_date, e.document_reference::text, coalesce(n.description, e.description)::text,
         l.account_id, a.account_number::text, a.account_name::text, f.supplier_id, f.supplier_name::text, l.is_opening, l.amount, l.registered,
         l.amount - l.registered, i.reason::text,
         -- Ce que dit la facture : quantités et désignations, pour remplir les fiches.
         (select jsonb_agg(jsonb_build_object('description', x.description, 'quantity', x.quantity) order by x.line_number)
          from public.supplier_invoice_items x where x.supplier_invoice_id = f.id)
  from app.asset_purchase_lines(v_org, p_facility_id) l
  join public.accounting_entries e on e.id = l.entry_id
  join public.accounting_entry_lines n on n.id = l.line_id
  join public.accounting_accounts a on a.id = l.account_id
  left join public.supplier_invoices f on e.source_type = 'SUPPLIER_INVOICE' and f.id = e.source_id
  left join public.asset_ignored_lines i on i.entry_line_id = l.line_id
  where l.registered < l.amount and (coalesce(p_include_ignored, false) or not l.is_ignored)
  order by e.document_date, e.entry_number, n.line_number;
end;
$$;
comment on function public.assets_to_register is
  'Achats passés sur un compte d''immobilisation (21 à 24) et pas encore entièrement inscrits au registre (asset.view).';

-- Fiches avec leur valeur nette : coût moins amortissements passés, jusqu'à la sortie s'il y en a une.
create or replace function public.list_assets(p_facility_id uuid, p_status text default null, p_asset_id uuid default null)
returns table (asset_id uuid, asset_number text, name text, tag text, category_name text, account_number text, service_name text, location text,
               condition text, acquisition_date date, in_service_date date, cost bigint, accumulated bigint, net_value bigint, booked_to date, method text,
               life_months smallint, status text, has_pending_plan boolean, has_pending_disposal boolean, parent_asset_number text,
               supplier_name text, recorded_by_name text, decided_by_name text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_asset_permission(p_facility_id, 'asset.view');
begin
  return query
  select a.id, a.asset_number::text, a.name::text, a.tag::text, c.name::text, n.account_number::text, s.name::text, a.location::text,
         a.condition::text, a.acquisition_date, a.in_service_date, a.cost, b.accumulated, a.cost - b.accumulated, b.booked_to, a.method::text,
         a.life_months, a.status::text,
         exists (select 1 from public.asset_plans p where p.asset_id = a.id and p.status = 'TO_VALIDATE'),
         exists (select 1 from public.asset_disposals d where d.asset_id = a.id and d.status = 'TO_VALIDATE'),
         m.asset_number::text, f.name::text, app.person_name(a.recorded_by), app.person_name(a.decided_by), a.updated_at
  from public.assets a
  join public.asset_categories c on c.id = a.category_id
  join public.accounting_accounts n on n.id = a.asset_account_id
  cross join lateral app.asset_booked(a.id) b
  left join public.services s on s.id = a.service_id
  left join public.assets m on m.id = a.parent_asset_id
  left join public.pharmacy_suppliers f on f.id = a.supplier_id
  where a.organization_id = v_org and a.facility_id = p_facility_id and (p_asset_id is null or a.id = p_asset_id)
    and case when p_status is not null then a.status = p_status else p_asset_id is not null or a.status <> 'CANCELLED' end
  order by a.asset_number;
end;
$$;
comment on function public.list_assets is
  'Registre d''un établissement, avec amortissements passés et valeur nette (asset.view). Sans état choisi, tout sauf les fiches annulées.';

-- Tableau d'amortissement, par année ou par mois d'une année ; il se lit aussi avant la validation de la fiche.
create or replace function public.asset_schedule(p_id uuid, p_year int default null)
returns table (start_date date, end_date date, opening_net bigint, depreciation bigint, accumulated bigint, closing_net bigint, booked bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_asset public.assets := app.read_asset(p_id);
  v_plans public.asset_plans[];
  v_first date;
  v_last  date;
  v_out   date;
  v_step  interval := case when p_year is null then interval '1 year' else interval '1 month' end;
begin
  if p_year not between 1950 and 2300 then
    raise exception 'Année inconnue.' using errcode = '22023';
  end if;
  v_plans := case when v_asset.status in ('TO_VALIDATE', 'REFUSED') then array[app.first_asset_plan(v_asset)]
                  else array(select p from public.asset_plans p where p.asset_id = p_id and p.status = 'ACTIVE') end;
  select min(x.from_date) into v_first from unnest(v_plans) x;
  if v_first is null then
    return;
  end if;
  -- Dernier mois du dernier plan : jours restants comptés en mois de 30 jours, arrondis au mois entamé.
  select (date_trunc('month', x.from_date) + make_interval(months => (least(extract(day from x.from_date)::int, 30) - 1 + x.duration_days + 29) / 30)
          - interval '1 day')::date into v_last
  from unnest(v_plans) x order by x.plan_number desc limit 1;
  select d.disposal_date into v_out from public.asset_disposals d where d.asset_id = p_id and d.status = 'CONFIRMED';
  v_last := least(v_last, v_out);
  return query
  with spans as (
    select g::date as from_day, (g + v_step - interval '1 day')::date as to_day
    from generate_series(case when p_year is null then date_trunc('year', v_first::timestamp) else make_date(p_year, 1, 1)::timestamp end,
                         case when p_year is null then v_last::timestamp else make_date(p_year, 12, 31)::timestamp end, v_step) g
  ), totals as (
    select s.from_day, s.to_day, app.plans_accumulated(v_plans, v_asset.opening_accumulated, least(s.from_day - 1, v_out)) as before,
           app.plans_accumulated(v_plans, v_asset.opening_accumulated, least(s.to_day, v_out)) as after
    from spans s where s.to_day >= v_first and s.from_day <= v_last
  )
  select t.from_day, t.to_day, v_asset.cost - t.before, t.after - t.before, t.after, v_asset.cost - t.after,
         coalesce((select sum(l.amount) from public.asset_depreciation_lines l join public.asset_depreciations d on d.id = l.depreciation_id
                   where l.asset_id = p_id and d.depreciated_to between t.from_day and t.to_day), 0)::bigint
  from totals t order by t.from_day;
end;
$$;
comment on function public.asset_schedule is
  'Tableau d''amortissement d''un bien, année par année, ou mois par mois pour une année : prévu, et déjà passé (booked) (asset.view).';

-- Le registre et la comptabilité, compte par compte. Un écart se cherche : achat pas inscrit, écriture passée à la main.
create or replace function public.asset_account_check(p_facility_id uuid)
returns table (account_id uuid, account_number text, account_name text, ledger_balance bigint, register_balance bigint, difference bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_asset_permission(p_facility_id, 'asset.view');
begin
  return query
  select a.id, a.account_number::text, a.account_name::text, b.ledger, b.register, b.ledger - b.register
  from app.asset_balances(v_org, p_facility_id) b join public.accounting_accounts a on a.id = b.account_id
  where b.ledger <> 0 or b.register <> 0
  order by a.account_number;
end;
$$;
comment on function public.asset_account_check is
  'Solde comptable et valeur au registre de chaque compte 21 à 24 et 28, et leur écart (asset.view).';

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
             and p.proname in ('asset_purchase_lines', 'asset_balances', 'asset_checks', 'accounting_treasury_checks', 'accounting_year_checks', 'require_asset_permission', 'read_asset', 'lock_asset', 'json_day',
                               'json_amount', 'read_asset_description', 'read_asset_place', 'read_asset_values', 'insert_asset_movement',
                               'save_asset_sources', 'check_asset_sources', 'activate_first_plan') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('accounting_period_checks', 'fiscal_year_checks', 'save_asset_category', 'register_assets', 'update_asset', 'decide_assets',
                               'request_asset_in_service', 'move_asset', 'cancel_asset', 'ignore_asset_line', 'request_asset_revision',
                               'decide_asset_plan', 'request_asset_disposal', 'decide_asset_disposal', 'assets_to_register', 'list_assets',
                               'asset_schedule', 'asset_account_check') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
