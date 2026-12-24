-- =============================================================================
-- Comptabilité (2e tranche) : ce qu'il faut aux écrans du comptable.
--   * Modèles d'écritures (loyer, salaires, frais bancaires…) : un journal, un libellé et des lignes à compléter.
--     Un modèle ne passe rien en comptabilité : il remplit la saisie, qui suit les règles habituelles.
--   * Règles de saisie réglables : longueur des nouveaux numéros de compte, longueur minimale du numéro de pièce
--     et du libellé.
--   * Lectures : lignes des écritures avec leurs tiers, recherche d'un tiers, comptes par usage, contrôles d'un mois.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Règles de saisie
-- -----------------------------------------------------------------------------
alter table public.accounting_settings
  -- Vide : de 2 à 10 chiffres, comme le plan de départ.
  add column account_number_length  smallint check (account_number_length between 4 and 10),
  add column reference_min_length   smallint not null default 1 check (reference_min_length between 1 and 20),
  add column description_min_length smallint not null default 1 check (description_min_length between 1 and 50);
comment on column public.accounting_settings.account_number_length is 'Nombre de chiffres des nouveaux comptes qui reçoivent des écritures ; vide : libre.';

create or replace function public.set_accounting_entry_rules(p_account_number_length int, p_reference_min_length int, p_description_min_length int)
returns public.accounting_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_accounting('accounting.manage_accounts');
  v_row public.accounting_settings;
begin
  if p_account_number_length is not null and p_account_number_length not between 4 and 10 then
    raise exception 'La longueur d''un numéro de compte va de 4 à 10 chiffres, ou reste libre.' using errcode = '22023';
  end if;
  if p_reference_min_length is null or p_reference_min_length not between 1 and 20 then
    raise exception 'Un numéro de pièce demande de 1 à 20 caractères au moins.' using errcode = '22023';
  end if;
  if p_description_min_length is null or p_description_min_length not between 1 and 50 then
    raise exception 'Un libellé demande de 1 à 50 caractères au moins.' using errcode = '22023';
  end if;
  update public.accounting_settings
     set account_number_length = p_account_number_length, reference_min_length = p_reference_min_length, description_min_length = p_description_min_length
   where organization_id = v_org returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_accounting_entry_rules is
  'Longueur des nouveaux numéros de compte, longueur minimale des numéros de pièce et des libellés (accounting.manage_accounts) ; pour les prochaines saisies.';

-- Un compte ajouté par une personne. Le plan de départ (mise en service, date corrigée) garde ses numéros.
create or replace function app.check_account_number_length()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_length smallint;
begin
  if auth.uid() is null or not new.allows_posting
     or exists (select 1 from public.accounting_accounts a where a.organization_id = new.organization_id and a.account_number = new.account_number) then
    return new;
  end if;
  select s.account_number_length into v_length from public.accounting_settings s where s.organization_id = new.organization_id;
  if v_length <> length(new.account_number) then
    raise exception 'Un nouveau compte a % chiffres ici : « % » en a %.', v_length, new.account_number, length(new.account_number) using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_number_length before insert on public.accounting_accounts
  for each row execute function app.check_account_number_length();

-- Saisie manuelle seulement ; une contre-passation reprend la pièce d'origine.
create or replace function app.check_entry_texts()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_rules public.accounting_settings;
begin
  select s.* into v_rules from public.accounting_settings s where s.organization_id = new.organization_id;
  if length(btrim(new.document_reference)) < v_rules.reference_min_length then
    raise exception 'Le numéro de pièce a au moins % caractères.', v_rules.reference_min_length using errcode = '22023';
  end if;
  if length(btrim(new.description)) < v_rules.description_min_length then
    raise exception 'Le libellé a au moins % caractères.', v_rules.description_min_length using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_texts before insert on public.accounting_entries
  for each row when (new.origin = 'MANUAL' and new.reversal_of_entry_id is null) execute function app.check_entry_texts();

-- -----------------------------------------------------------------------------
-- Modèles d'écritures
-- -----------------------------------------------------------------------------
create table public.accounting_entry_templates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  name            varchar(100) not null check (btrim(name) <> ''),
  journal_id      uuid         not null,
  description     varchar(200) not null check (btrim(description) <> ''),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint accounting_entry_templates_same_org unique (id, organization_id),
  constraint accounting_entry_templates_journal
    foreign key (journal_id, organization_id) references public.accounting_journals (id, organization_id)
);
comment on table public.accounting_entry_templates is 'Modèles d''écritures par type d''opération : ils remplissent la saisie manuelle.';
create unique index accounting_entry_templates_name_unique on public.accounting_entry_templates (organization_id, (upper(btrim(name))));
create index accounting_entry_templates_journal_idx on public.accounting_entry_templates (journal_id);

create table public.accounting_entry_template_lines (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null,
  template_id     uuid         not null,
  line_number     smallint     not null check (line_number > 0),
  account_id      uuid         not null,
  side            varchar(6)   not null check (side in ('DEBIT', 'CREDIT')),
  -- Vide : à saisir chaque fois.
  amount          bigint       check (amount between 1 and 100000000000),
  description     varchar(200),
  constraint accounting_entry_template_lines_number unique (template_id, line_number),
  constraint accounting_entry_template_lines_template
    foreign key (template_id, organization_id) references public.accounting_entry_templates (id, organization_id),
  constraint accounting_entry_template_lines_account
    foreign key (account_id, organization_id) references public.accounting_accounts (id, organization_id)
);
comment on table public.accounting_entry_template_lines is 'Lignes d''un modèle : compte, côté, montant habituel facultatif. Le tiers se choisit à la saisie.';
create index accounting_entry_template_lines_account_idx on public.accounting_entry_template_lines (account_id);

create trigger set_created_by before insert on public.accounting_entry_templates for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.accounting_entry_templates for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.accounting_entry_templates
  for each row execute function app.audit_row('accounting');
create trigger audit after insert or update or delete on public.accounting_entry_template_lines
  for each row execute function app.audit_row('accounting');

alter table public.accounting_entry_templates enable row level security;
alter table public.accounting_entry_template_lines enable row level security;
revoke all on public.accounting_entry_templates, public.accounting_entry_template_lines from anon, authenticated;
grant select on public.accounting_entry_templates, public.accounting_entry_template_lines to authenticated;
create policy accounting_entry_templates_select on public.accounting_entry_templates for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('accounting.view')));
create policy accounting_entry_template_lines_select on public.accounting_entry_template_lines for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('accounting.view')));

-- p_lines = [{account_id, side, amount, description}]
create or replace function public.save_accounting_template(
  p_id uuid, p_name text, p_journal_code text, p_description text, p_lines jsonb, p_is_active boolean default true,
  p_expected_updated_at timestamptz default null
)
returns public.accounting_entry_templates
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org         uuid := app.require_accounting('accounting.record');
  v_name        text := app.optional_text(p_name, 100, 'Nom du modèle');
  v_description text := app.optional_text(p_description, 200, 'Libellé');
  v_journal     uuid;
  v_row         public.accounting_entry_templates;
  v_rec         record;
  v_label       text;
  v_account     public.accounting_accounts;
  v_amount      bigint;
begin
  if v_name is null then
    raise exception 'Donnez un nom au modèle.' using errcode = '22023';
  end if;
  if v_description is null then
    raise exception 'Écrivez le libellé proposé.' using errcode = '22023';
  end if;
  select j.id into v_journal from public.accounting_journals j where j.organization_id = v_org and j.code = p_journal_code and j.accepts_manual and j.code <> 'AN';
  if v_journal is null then
    raise exception 'Choisissez le journal : caisse, mobile money, banque ou opérations diverses.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 2 and 50 then
    raise exception 'Un modèle a de 2 à 50 lignes.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.accounting_entry_templates (organization_id, name, journal_id, description, is_active)
    values (v_org, v_name, v_journal, v_description, coalesce(p_is_active, true)) returning * into v_row;
  else
    select t.* into v_row from public.accounting_entry_templates t where t.id = p_id and t.organization_id = v_org for update;
    if v_row.id is null then
      raise exception 'Ce modèle est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ce modèle a changé entre-temps. Relisez-le avant de l''enregistrer.' using errcode = '40001';
    end if;
    update public.accounting_entry_templates
       set name = v_name, journal_id = v_journal, description = v_description, is_active = coalesce(p_is_active, true)
     where id = p_id returning * into v_row;
    delete from public.accounting_entry_template_lines l where l.template_id = p_id;
  end if;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    select a.* into v_account from public.accounting_accounts a
    where a.id = app.json_uuid(v_rec.line, 'account_id', v_label || ' : compte') and a.organization_id = v_org;
    -- Un modèle qu'on désactive peut garder un compte désactivé lui aussi.
    if v_account.id is null or v_row.is_active and not (v_account.allows_posting and v_account.is_active) then
      raise exception '% : choisissez un compte actif qui reçoit des écritures.', v_label using errcode = '22023';
    end if;
    if coalesce(v_rec.line ->> 'side', '') not in ('DEBIT', 'CREDIT') then
      raise exception '% : débit ou crédit.', v_label using errcode = '22023';
    end if;
    v_amount := null;
    if coalesce(v_rec.line -> 'amount', 'null'::jsonb) <> 'null'::jsonb then
      v_amount := app.jsonb_int(v_rec.line -> 'amount');
      if v_amount is null or v_amount not between 1 and 100000000000 then
        raise exception '% : montant en FCFA entiers, ou vide.', v_label using errcode = '22023';
      end if;
    end if;
    insert into public.accounting_entry_template_lines (organization_id, template_id, line_number, account_id, side, amount, description)
    values (v_org, v_row.id, v_rec.n, v_account.id, v_rec.line ->> 'side', v_amount, app.json_text(v_rec.line, 'description', 200, v_label || ' : libellé'));
  end loop;
  if (select count(distinct l.side) from public.accounting_entry_template_lines l where l.template_id = v_row.id) < 2 then
    raise exception 'Un modèle a au moins une ligne au débit et une au crédit.' using errcode = '22023';
  end if;
  return v_row;
exception when unique_violation then
  raise exception 'Un modèle « % » existe déjà.', v_name using errcode = '22023';
end;
$$;
comment on function public.save_accounting_template is 'Crée, change ou désactive un modèle d''écriture (accounting.record, toute l''organisation).';

-- Modèles de départ, posés avec la comptabilité ; la clinique les change ou les désactive.
create or replace function app.install_accounting_templates(p_org uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rec record;
  v_id  uuid;
begin
  for v_rec in
    select * from (values
      ('Loyer payé par banque', 'BQ', 'Loyer du mois', array['622 D', '5211 C']),
      ('Électricité payée par banque', 'BQ', 'Facture d''électricité', array['6052 D', '5211 C']),
      ('Eau payée par banque', 'BQ', 'Facture d''eau', array['6051 D', '5211 C']),
      ('Frais bancaires', 'BQ', 'Frais bancaires du mois', array['631 D', '5211 C']),
      ('Versement de la caisse à la banque : sortie de caisse', 'CA', 'Versement d''espèces à la banque', array['585 D', '5711 C']),
      ('Versement de la caisse à la banque : arrivée en banque', 'BQ', 'Versement d''espèces reçu en banque', array['5211 D', '585 C']),
      ('Salaire dû à un agent', 'OD', 'Salaire du mois', array['661 D', '422 C', '431 C', '447 C']),
      ('Cotisations sociales de l''employeur', 'OD', 'Part de l''employeur à la CNSS', array['664 D', '431 C']),
      ('Cotisations CNSS payées par banque', 'BQ', 'Paiement de la CNSS', array['431 D', '5211 C']),
      ('Impôts retenus sur salaires payés par banque', 'BQ', 'Paiement des impôts retenus', array['447 D', '5211 C']),
      ('Salaire payé par banque', 'BQ', 'Paiement du salaire', array['422 D', '5211 C']),
      ('Avance sur salaire en espèces', 'CA', 'Avance sur salaire', array['421 D', '5711 C']),
      ('Amortissement du matériel', 'OD', 'Dotation aux amortissements du matériel', array['681 D', '284 C'])
    ) as v (name, journal, description, lines)
  loop
    -- Un plan modifié peut ne plus avoir ces comptes : le modèle est alors laissé de côté.
    continue when (select count(*) from unnest(v_rec.lines) x join public.accounting_accounts a
                     on a.organization_id = p_org and a.account_number = split_part(x, ' ', 1) and a.allows_posting and a.is_active) < cardinality(v_rec.lines);
    v_id := null;
    insert into public.accounting_entry_templates (organization_id, name, journal_id, description)
    select p_org, v_rec.name, j.id, v_rec.description from public.accounting_journals j where j.organization_id = p_org and j.code = v_rec.journal
    on conflict do nothing returning id into v_id;
    continue when v_id is null;
    insert into public.accounting_entry_template_lines (organization_id, template_id, line_number, account_id, side)
    select p_org, v_id, x.n, a.id, case split_part(x.line, ' ', 2) when 'D' then 'DEBIT' else 'CREDIT' end
    from unnest(v_rec.lines) with ordinality as x (line, n)
    join public.accounting_accounts a on a.organization_id = p_org and a.account_number = split_part(x.line, ' ', 1);
  end loop;
end;
$$;

create or replace function app.install_templates_on_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.install_accounting_templates(new.organization_id);
  return null;
end;
$$;
create trigger install_templates after insert on public.accounting_settings
  for each row execute function app.install_templates_on_start();
select app.install_accounting_templates(s.organization_id) from public.accounting_settings s;

-- -----------------------------------------------------------------------------
-- Lectures
-- -----------------------------------------------------------------------------
create or replace function public.accounting_entry_details(p_entry_ids uuid[])
returns table (entry_id uuid, line_number smallint, account_id uuid, account_number text, account_name text, auxiliary_id uuid, auxiliary_name text,
               description text, debit bigint, credit bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or cardinality(p_entry_ids) > 500 then
    raise exception 'Demandez 500 écritures au plus.' using errcode = '22023';
  end if;
  return query
  select e.id, l.line_number, a.id, a.account_number::text, a.account_name::text, l.auxiliary_id, app.auxiliary_name(l.auxiliary_type, l.auxiliary_id),
         l.description::text, l.debit, l.credit
  from public.accounting_entries e
  join public.accounting_entry_lines l on l.accounting_entry_id = e.id
  join public.accounting_accounts a on a.id = l.account_id
  where e.id = any (p_entry_ids) and e.organization_id = app.current_organization_id() and app.can_account('accounting.view', e.facility_id)
  order by e.id, l.line_number;
end;
$$;
comment on function public.accounting_entry_details is 'Lignes de plusieurs écritures, avec le nom des comptes et des tiers (accounting.view).';

create or replace function public.search_accounting_parties(p_auxiliary_type text, p_search text)
returns table (id uuid, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_norm text := replace(replace(replace(app.normalize_text(p_search), '\', '\\'), '%', '\%'), '_', '\_');
  v_text text := '%' || v_norm || '%';
  v_words text[];
begin
  if v_org is null or auth.uid() is null or not app.has_permission('accounting.view') then
    raise exception 'Vous n''avez pas le droit de lire la comptabilité.' using errcode = '42501';
  end if;
  if p_auxiliary_type = 'PATIENT' then
    -- Pas de liste ouverte des patients : au moins trois lettres, et le nom seulement avec le droit de voir les patients.
    if length(v_norm) < 3 then
      return;
    end if;
    if not app.has_permission('patient.view') then
      return query select x.id, x.patient_number::text from public.patients x
      where x.organization_id = v_org and lower(x.patient_number) like v_text order by x.patient_number limit 20;
      return;
    end if;
    -- Chaque mot, dans n'importe quel ordre ; le plus long d'abord, seul, pour servir l'index de recherche.
    select array_agg('%' || w || '%' order by length(w) desc) into v_words from regexp_split_to_table(v_norm, ' ') w where w <> '';
    return query select x.id, app.auxiliary_name('PATIENT', x.id)
    from (select p.id, p.last_name, p.first_name from public.patients p
          where p.organization_id = v_org and p.search_text like v_words[1] and p.search_text like all (v_words)
          order by p.last_name, p.first_name limit 20) x
    order by x.last_name, x.first_name;
  elsif p_auxiliary_type = 'INSURER' then
    return query select x.id, x.name::text from public.insurers x where x.organization_id = v_org and app.normalize_text(x.name) like v_text order by 2 limit 50;
  elsif p_auxiliary_type = 'SUPPLIER' then
    return query select x.id, x.name::text from public.pharmacy_suppliers x where x.organization_id = v_org and app.normalize_text(x.name) like v_text order by 2 limit 50;
  elsif p_auxiliary_type = 'STAFF' then
    return query select x.id, x.display_name::text from public.profiles x where x.organization_id = v_org and app.normalize_text(x.display_name) like v_text order by 2 limit 50;
  elsif p_auxiliary_type = 'OTHER' then
    return query select x.id, x.name::text from public.accounting_third_parties x
    where x.organization_id = v_org and x.is_active and app.normalize_text(x.name) like v_text order by 2 limit 50;
  else
    raise exception 'Sorte de tiers inconnue.' using errcode = '22023';
  end if;
end;
$$;
comment on function public.search_accounting_parties is 'Cherche un tiers par son nom (accounting.view) ; un patient demande au moins trois lettres.';

create or replace function public.accounting_usages()
returns table (code text, method_name text, account_id uuid, account_class smallint, auxiliary_type text, is_optional boolean, default_code text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or auth.uid() is null or not app.has_permission('accounting.view') then
    raise exception 'Vous n''avez pas le droit de lire la comptabilité.' using errcode = '42501';
  end if;
  return query
  select u.code, u.method_name, m.account_id, r.account_class, r.auxiliary_type, r.optional, r.fallback
  from (
    select x.code, null::text as method_name, x.n from unnest(array['PATIENTS', 'INSURERS', 'SUPPLIERS', 'CASH', 'MOBILE_MONEY', 'CARD', 'TRANSFER', 'CHEQUE',
      'CASH_SURPLUS', 'CASH_SHORTAGE', 'CASHIER_SHORTAGE', 'HEALTH_PURCHASES', 'VAT_COLLECTED', 'VAT_DEDUCTIBLE', 'AIB']) with ordinality as x (code, n)
    union all
    select 'REVENUE_' || c.name, null, 100 + c.n from unnest(app.service_categories()) with ordinality as c (name, n)
    union all
    select 'PAYMENT_' || p.code, p.name::text, 200 from public.payment_methods p where p.organization_id = v_org and p.is_active
  ) u
  cross join lateral app.accounting_mapping_rule(v_org, u.code) r
  left join public.accounting_mappings m on m.organization_id = v_org and m.code = u.code
  order by u.n, u.code;
end;
$$;
comment on function public.accounting_usages is 'Usages des écritures automatiques et leur compte ; sans compte propre, un usage facultatif suit default_code (accounting.view).';

-- Ce qui empêche de clôturer un mois, et ce qu'il vaut mieux regarder avant.
create or replace function public.accounting_period_checks(p_period_id uuid)
returns table (code text, is_blocking boolean, items bigint, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_period public.accounting_periods;
  v_start  date;
  v_zone   text;
begin
  if v_org is null or auth.uid() is null or not app.has_org_permission('accounting.view') then
    raise exception 'Vous n''avez pas le droit de lire toute la comptabilité.' using errcode = '42501';
  end if;
  select p.* into v_period from public.accounting_periods p where p.id = p_period_id and p.organization_id = v_org;
  if v_period.id is null then
    raise exception 'Ce mois est introuvable.' using errcode = 'P0002';
  end if;
  select s.start_date, o.timezone into v_start, v_zone from public.accounting_settings s join public.organizations o on o.id = s.organization_id where s.organization_id = v_org;
  return query
  select x.code, x.is_blocking, x.items, x.detail from (
    -- Mêmes conditions que close_accounting_period, qui passe d'abord elle-même ce qui est prêt.
    select 1 as n, 'CASH_SESSIONS' as code, true as is_blocking, count(*) as items, null::text as detail
    from public.cash_sessions c
    where c.organization_id = v_org and c.status <> 'VALIDATED' and (c.opened_at at time zone v_zone)::date <= v_period.end_date
      and (c.closed_at is null or (c.closed_at at time zone v_zone)::date >= v_start)
    union all
    -- Le tout premier passage se vérifie d'abord (date de départ, comptes) : une clôture ne le lance pas à la place du comptable.
    select case when s.needs_account then 2 else 4 end, case when s.needs_account then 'TO_POST' when g.started then 'READY' else 'FIRST_POSTING' end,
           s.needs_account or not g.started, count(*), min(s.reference)
    from app.accounting_sources(v_org) s
    cross join (select exists (select 1 from public.accounting_entries e where e.organization_id = v_org and e.origin = 'AUTO') as started) g
    where s.operation_date <= v_period.end_date group by s.needs_account, g.started
    union all
    select 3, 'TO_VALIDATE', true, count(*), min(e.document_reference) from public.accounting_entries e
    where e.accounting_period_id = p_period_id and e.status = 'TO_VALIDATE'
    union all
    select 5, 'SUPPLIER_INVOICES', false, count(*), min(f.invoice_number) from public.supplier_invoices f
    where f.organization_id = v_org and f.status = 'TO_APPROVE' and f.invoice_date <= v_period.end_date
    union all
    -- Une caisse ou un compte mobile money ne contient pas moins que rien : une sortie est en double, ou une recette manque.
    select 6, 'NEGATIVE_CASH', false, count(*), min(z.account_number) from (
      select a.account_number::text as account_number from public.accounting_entries e
      join public.accounting_entry_lines l on l.accounting_entry_id = e.id join public.accounting_accounts a on a.id = l.account_id
      where e.organization_id = v_org and e.status = 'POSTED' and e.entry_date <= v_period.end_date and a.account_number ~ '^(55|57)'
      group by a.account_number, e.facility_id having sum(l.debit - l.credit) < 0) z
    union all
    -- Un virement de fonds a une sortie et une arrivée : un reste sur 585 veut dire qu'une des deux manque.
    select 7, 'OPEN_TRANSFERS', false, count(*), min(z.account_number) from (
      select a.account_number::text as account_number from public.accounting_entries e
      join public.accounting_entry_lines l on l.accounting_entry_id = e.id join public.accounting_accounts a on a.id = l.account_id
      where e.organization_id = v_org and e.status = 'POSTED' and e.entry_date <= v_period.end_date and starts_with(a.account_number, '585')
      group by a.account_number having sum(l.debit - l.credit) <> 0) z
  ) x where x.items > 0 order by x.n;
end;
$$;
comment on function public.accounting_period_checks is 'Avant de clôturer un mois : ce qui bloque (is_blocking) et ce qui mérite un regard (accounting.view, toute l''organisation).';

-- Comme avant, avec le nom du caissier pour un écart de caisse (le directeur financier décide qui supporte le manque)
-- et ce que paie une facture de fournisseur (le comptable choisit son compte).
drop function public.accounting_to_post(uuid);
create function public.accounting_to_post(p_facility_id uuid)
returns table (source_type text, source_id uuid, source_event text, operation_date date, reference text, party text, amount bigint,
               cost_amount bigint, reason text, message text, suggested_account_id uuid, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_accounting_view(p_facility_id);
begin
  return query
  select s.source_type, s.source_id, s.source_event, s.operation_date, s.reference,
         case when s.source_type = 'CASH_SESSION' then (select p.display_name::text from public.cash_sessions c join public.profiles p on p.id = c.cashier_id where c.id = s.source_id)
              else f.supplier_name::text end,
         s.amount,
         case when s.source_event = 'POST' then app.supplier_invoice_cost(f, x.recover_vat) end,
         case when app.accounting_open_date(v_org, s.operation_date) is null then 'NO_OPEN_PERIOD' when s.needs_account and s.source_event = 'CANCEL' then 'OPENING_BALANCE' when s.needs_account and s.source_type = 'CASH_SESSION' then 'DECIDE_SHORTAGE'
              when s.needs_account then 'CHOOSE_ACCOUNT'
              when e.message is not null then 'ERROR' else 'READY' end,
         e.message::text,
         -- Dernier compte utilisé pour ce fournisseur.
         case when s.needs_account and s.source_event = 'POST' then (
           select l.account_id from public.accounting_entries n
           join public.accounting_entry_lines l on l.accounting_entry_id = n.id and l.debit > 0
           join public.accounting_accounts a on a.id = l.account_id and a.account_class in (2, 6) and a.is_active and a.allows_posting
           join public.supplier_invoices z on z.id = n.source_id and z.supplier_id = f.supplier_id
           where n.organization_id = v_org and n.facility_id = s.facility_id and n.source_type = 'SUPPLIER_INVOICE' and n.source_event = 'POST'
           order by n.created_at desc, l.debit desc limit 1) end,
         left(coalesce(f.subject, (select string_agg(i.description, ', ' order by i.line_number) from public.supplier_invoice_items i where i.supplier_invoice_id = f.id)), 200)
  from app.accounting_sources(v_org) s
  join public.accounting_settings x on x.organization_id = v_org
  left join public.supplier_invoices f on s.source_type = 'SUPPLIER_INVOICE' and f.id = s.source_id
  left join public.accounting_posting_errors e on e.source_type = s.source_type and e.source_id = s.source_id and e.source_event = s.source_event
  where p_facility_id is null or s.facility_id = p_facility_id
  -- D'abord ce qui demande une action.
  order by (s.needs_account or e.message is not null) desc, s.operation_date, s.rank, s.reference limit 500;
end;
$$;
comment on function public.accounting_to_post is 
  'Documents pas encore comptabilisés (accounting.view). reason : READY, CHOOSE_ACCOUNT, DECIDE_SHORTAGE, OPENING_BALANCE, NO_OPEN_PERIOD ou ERROR ; party : fournisseur ou caissier ; detail : ce que paie la facture.';

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
             and p.proname in ('check_account_number_length', 'check_entry_texts', 'install_accounting_templates', 'install_templates_on_start') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('set_accounting_entry_rules', 'save_accounting_template', 'accounting_entry_details', 'search_accounting_parties',
                               'accounting_usages', 'accounting_period_checks', 'accounting_to_post') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
