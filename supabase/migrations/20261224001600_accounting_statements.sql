-- =============================================================================
-- Comptabilité (4e tranche) : bilan, compte de résultat, créances et dettes par ancienneté, livre-journal,
-- arrêt définitif du trimestre et clôture de l'année.
--   * Bilan et compte de résultat suivent les postes du système normal du SYSCOHADA révisé. Chaque compte va dans un
--     poste et un seul (le préfixe le plus long l'emporte) : l'actif égale donc toujours le passif.
--   * Un tiers débiteur est à l'actif, un tiers créditeur au passif, un par un, sans compensation.
--   * Les soldes des comptes de bilan se suivent d'année en année tout seuls. Clôturer l'année remet les charges et
--     produits à zéro et porte leur différence au résultat (131 bénéfice, 139 perte), par une écriture au 31 décembre.
--     Les états de l'année se lisent AVANT cette écriture ; l'année suivante s'ouvre après elle.
--   * AUDCIF, article 22 : au moins une fois par trimestre, les enregistrements deviennent irréversibles, au plus tard à la
--     fin du trimestre suivant. Un mois clos se rouvre encore ; un mois arrêté définitivement, plus jamais.
-- =============================================================================

update public.permissions set description = 'Démarrer la comptabilité, ouvrir un exercice, clôturer un mois, un trimestre ou l''année' where code = 'accounting.close';
update public.permissions set description = 'Lire la comptabilité : journaux, grand livre, balance, bilan, compte de résultat' where code = 'accounting.view';

-- -----------------------------------------------------------------------------
-- Mois arrêtés définitivement, réouvertures, clôture d'un exercice
-- -----------------------------------------------------------------------------
alter table public.accounting_periods
  add column locked_at timestamptz,
  add column locked_by uuid references public.profiles (id),
  add constraint accounting_periods_locked check (num_nonnulls(locked_at, locked_by) in (0, 2) and (locked_at is null or status = 'CLOSED'));
comment on column public.accounting_periods.locked_at is 'Arrêté définitivement (trimestre ou année) : ce mois ne se rouvre plus.';

alter table public.fiscal_years
  add column closed_at timestamptz,
  add column closed_by uuid references public.profiles (id),
  add constraint fiscal_years_closed check ((status = 'CLOSED') = (closed_at is not null) and num_nonnulls(closed_at, closed_by) in (0, 2));

create table public.accounting_period_reopenings (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  accounting_period_id uuid         not null references public.accounting_periods (id) on delete cascade,
  -- Vide : réouverture d'avant ce registre.
  closed_at            timestamptz,
  closed_by            uuid         references public.profiles (id),
  reopened_at          timestamptz  not null,
  reopened_by          uuid         not null references public.profiles (id),
  reason               varchar(300) not null
);
comment on table public.accounting_period_reopenings is 'Toutes les réouvertures d''un mois : quand, par qui et pourquoi.';
create index accounting_period_reopenings_period_idx on public.accounting_period_reopenings (accounting_period_id, reopened_at);
insert into public.accounting_period_reopenings (organization_id, accounting_period_id, reopened_at, reopened_by, reason)
select p.organization_id, p.id, p.reopened_at, p.reopened_by, p.reopen_reason from public.accounting_periods p where p.reopened_at is not null;

-- Résultat de chaque établissement, porté au bilan par l'écriture de clôture.
create table public.fiscal_year_results (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  fiscal_year_id  uuid        not null,
  facility_id     uuid        not null,
  -- Positif : bénéfice ; négatif : perte.
  amount          bigint      not null,
  created_at      timestamptz not null default now(),
  constraint fiscal_year_results_unique unique (fiscal_year_id, facility_id),
  constraint fiscal_year_results_year foreign key (fiscal_year_id, organization_id) references public.fiscal_years (id, organization_id),
  constraint fiscal_year_results_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.fiscal_year_results is 'Résultat d''un exercice clos, par établissement ; chacun a son écriture de clôture.';
create index fiscal_year_results_facility_idx on public.fiscal_year_results (facility_id);

alter table public.accounting_entries drop constraint accounting_entries_source_type_check;
alter table public.accounting_entries add constraint accounting_entries_source_type_check
  check (source_type in ('INVOICE', 'PAYMENT', 'WAIVER', 'CASH_SESSION', 'SUPPLIER_INVOICE', 'SUPPLIER_PAYMENT', 'INSURER_SETTLEMENT', 'FUNDS_TRANSFER',
                         'YEAR_RESULT'));

alter table public.accounting_period_reopenings enable row level security;
alter table public.fiscal_year_results enable row level security;
revoke all on public.accounting_period_reopenings, public.fiscal_year_results from anon, authenticated;
grant select on public.accounting_period_reopenings, public.fiscal_year_results to authenticated;
create policy accounting_period_reopenings_select on public.accounting_period_reopenings for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('accounting.view')));
create policy fiscal_year_results_select on public.fiscal_year_results for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('accounting.view', facility_id));
create trigger audit after insert or update or delete on public.fiscal_year_results
  for each row execute function app.audit_row('accounting');

-- Un mois arrêté ne change plus ; chaque réouverture laisse sa trace.
create or replace function app.guard_accounting_period()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.locked_at is not null then
    raise exception 'Le mois % est arrêté définitivement : il ne se rouvre plus.', to_char(old.start_date, 'MM/YYYY') using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if old.status = 'CLOSED' and new.status = 'OPEN' then
    insert into public.accounting_period_reopenings (organization_id, accounting_period_id, closed_at, closed_by, reopened_at, reopened_by, reason)
    values (old.organization_id, old.id, old.closed_at, old.closed_by, new.reopened_at, new.reopened_by, new.reopen_reason);
  end if;
  return new;
end;
$$;
create trigger guard_change before update or delete on public.accounting_periods for each row execute function app.guard_accounting_period();

create or replace function app.guard_fiscal_year()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'L''exercice % est clos : il ne change plus.', old.code using errcode = '22023';
end;
$$;
create trigger guard_change before update or delete on public.fiscal_years
  for each row when (old.status = 'CLOSED') execute function app.guard_fiscal_year();

-- -----------------------------------------------------------------------------
-- Fonctions de la première tranche, avec l'écriture de clôture de l'année
-- -----------------------------------------------------------------------------
create or replace function app.guard_accounting_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_period public.accounting_periods;
  v_free   text[] := array['status', 'entry_number', 'posted_at', 'posted_by', 'decided_by', 'decided_at', 'decision_note',
                           'reversed_by_entry_id', 'updated_at'];
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Une écriture ne s''efface pas : elle se contre-passe.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free)
       or old.status in ('REFUSED', 'CANCELLED')
       -- Validée : seul le lien vers sa contre-passation s'ajoute, une fois.
       or (old.status = 'POSTED' and ((to_jsonb(new) - array['reversed_by_entry_id', 'updated_at'])
                                      <> (to_jsonb(old) - array['reversed_by_entry_id', 'updated_at'])
                                      or old.reversed_by_entry_id is not null)) then
      raise exception 'Une écriture enregistrée ne se modifie pas : contre-passez-la.' using errcode = '22023';
    end if;
  end if;
  if tg_op = 'INSERT' or (new.status = 'POSTED' and old.status <> 'POSTED') then
    select p.* into v_period from public.accounting_periods p where p.id = new.accounting_period_id for share;
    if new.entry_date not between v_period.start_date and v_period.end_date then
      raise exception 'La date de l''écriture n''est pas dans son mois.' using errcode = '22023';
    end if;
    -- L'écriture de clôture de l'année s'inscrit au 31 décembre, une fois tous les mois clos.
    if v_period.status <> 'OPEN' and new.source_type is distinct from 'YEAR_RESULT' then
      raise exception 'Le mois % est clos : il ne reçoit plus d''écriture.', to_char(v_period.start_date, 'MM/YYYY') using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
create or replace function app.guard_accounting_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_account  public.accounting_accounts;
  v_reversal boolean;
  v_closing  boolean;
begin
  if tg_op <> 'INSERT' then
    raise exception 'Une ligne d''écriture ne se modifie pas et ne s''efface pas : contre-passez l''écriture.' using errcode = '22023';
  end if;
  select e.reversal_of_entry_id is not null, e.source_type is not distinct from 'YEAR_RESULT' into v_reversal, v_closing from public.accounting_entries e
  where e.id = new.accounting_entry_id and e.created_at = now();
  if not found then
    raise exception 'On n''ajoute pas de ligne à une écriture déjà enregistrée.' using errcode = '22023';
  end if;
  if (new.debit < 0 or new.credit < 0) <> v_reversal then
    raise exception 'Un montant négatif ne sert qu''à annuler une écriture.' using errcode = '22023';
  end if;
  select a.* into v_account from public.accounting_accounts a where a.id = new.account_id for share;
  -- Une contre-passation, ou la clôture de l'année, reprend les comptes d'origine, même désactivés depuis.
  if not (v_account.allows_posting and v_account.is_active) and not v_reversal and not v_closing then
    raise exception 'Le compte % (%) ne reçoit pas d''écriture.', v_account.account_number, v_account.account_name using errcode = '22023';
  end if;
  if new.auxiliary_type is distinct from v_account.auxiliary_type then
    raise exception 'Le compte % (%) %.', v_account.account_number, v_account.account_name,
      case v_account.auxiliary_type when 'PATIENT' then 'demande un patient' when 'INSURER' then 'demande un assureur'
           when 'SUPPLIER' then 'demande un fournisseur' when 'STAFF' then 'demande un membre du personnel'
           when 'OTHER' then 'demande un débiteur ou un créditeur' else 'ne prend pas de tiers' end using errcode = '22023';
  end if;
  if new.auxiliary_id is not null and not app.accounting_auxiliary_exists(new.organization_id, new.auxiliary_type, new.auxiliary_id) then
    raise exception 'Le tiers de cette ligne est introuvable.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function app.accounting_movements(p_org uuid, p_facility_id uuid, p_year_start date, p_to date)
returns table (account_id uuid, account_class smallint, auxiliary_type text, auxiliary_id uuid, entry_date date, is_opening boolean, previous_year boolean, debit bigint, credit bigint)
language sql
stable
set search_path = ''
as $$
  select l.account_id, a.account_class, l.auxiliary_type::text, l.auxiliary_id, e.entry_date, j.code = 'AN', e.entry_date < p_year_start, l.debit, l.credit
  from public.accounting_entries e
  join public.accounting_entry_lines l on l.accounting_entry_id = e.id
  join public.accounting_accounts a on a.id = l.account_id
  join public.accounting_journals j on j.id = e.journal_id
  where e.organization_id = p_org and e.status = 'POSTED' and e.entry_date <= p_to and (p_facility_id is null or e.facility_id = p_facility_id)
    -- L'écriture de clôture remet les charges et produits à zéro : elle ne compte que vue de l'année suivante.
    and not (e.source_type is not distinct from 'YEAR_RESULT' and e.entry_date >= p_year_start)
$$;

create or replace function public.general_ledger(
  p_account_id uuid, p_from date, p_to date, p_facility_id uuid default null, p_auxiliary_id uuid default null
)
returns table (entry_id uuid, entry_number text, entry_date date, journal_code text, document_reference text, description text,
               auxiliary_name text, debit bigint, credit bigint, balance bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.require_accounting_view(p_facility_id);
  v_year    date := app.accounting_year_start(v_org, p_from, p_to);
  v_class   smallint;
  v_opening bigint;
begin
  select a.account_class into v_class from public.accounting_accounts a where a.id = p_account_id and a.organization_id = v_org;
  if v_class is null then
    raise exception 'Ce compte est introuvable.' using errcode = 'P0002';
  end if;
  select coalesce(sum(m.debit - m.credit), 0) into v_opening
  from app.accounting_movements(v_org, p_facility_id, v_year, p_to) m
  where m.account_id = p_account_id and (m.entry_date < p_from or m.is_opening) and (v_class < 6 or not m.previous_year) and (p_auxiliary_id is null or m.auxiliary_id = p_auxiliary_id);
  return query
  select null::uuid, null::text, p_from, null::text, null::text, 'Solde d''ouverture'::text, null::text,
         greatest(v_opening, 0), greatest(-v_opening, 0), v_opening
  union all
  (select e.id, e.entry_number::text, e.entry_date, j.code::text, e.document_reference::text, coalesce(l.description, e.description)::text,
          app.auxiliary_name(l.auxiliary_type, l.auxiliary_id), l.debit, l.credit,
          (v_opening + sum(l.debit - l.credit) over (order by e.entry_date, e.posted_at, e.entry_number, l.line_number rows unbounded preceding))::bigint
   from public.accounting_entries e
   join public.accounting_entry_lines l on l.accounting_entry_id = e.id
   join public.accounting_journals j on j.id = e.journal_id
   where e.organization_id = v_org and e.status = 'POSTED' and l.account_id = p_account_id and e.entry_date between p_from and p_to and j.code <> 'AN'
     and e.source_type is distinct from 'YEAR_RESULT'
     and (p_facility_id is null or e.facility_id = p_facility_id) and (p_auxiliary_id is null or l.auxiliary_id = p_auxiliary_id)
   order by e.entry_date, e.posted_at, e.entry_number, l.line_number);
end;
$$;

create or replace function app.accounting_year_start(p_org uuid, p_from date, p_to date)
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  v_start date;
begin
  select y.start_date into v_start from public.fiscal_years y
  where y.organization_id = p_org and p_from between y.start_date and y.end_date and p_to between p_from and y.end_date;
  if v_start is null then
    raise exception 'Choisissez des dates d''une même année, déjà ouverte dans « Mois et réglages ».' using errcode = '22023';
  end if;
  return v_start;
end;
$$;

-- -----------------------------------------------------------------------------
-- Postes des états
-- -----------------------------------------------------------------------------
-- parts : postes additionnés par un total. Dans le compte de résultat, une charge compte en négatif.
create or replace function app.statement_lines()
returns table (statement text, line_order int, code text, label text, parts text[])
language sql
immutable
set search_path = ''
as $$
  select v.statement, (row_number() over ())::int, v.code, v.label, v.parts::text[]
  from (values
    ('ASSETS', 'AD', 'Immobilisations incorporelles', '{AE,AF,AG,AH}'),
    ('ASSETS', 'AE', 'Frais de développement et de prospection', null),
    ('ASSETS', 'AF', 'Brevets, licences, logiciels et droits similaires', null),
    ('ASSETS', 'AG', 'Fonds commercial et droit au bail', null),
    ('ASSETS', 'AH', 'Autres immobilisations incorporelles', null),
    ('ASSETS', 'AI', 'Immobilisations corporelles', '{AJ,AK,AL,AM,AN}'),
    ('ASSETS', 'AJ', 'Terrains', null),
    ('ASSETS', 'AK', 'Bâtiments', null),
    ('ASSETS', 'AL', 'Aménagements, agencements et installations', null),
    ('ASSETS', 'AM', 'Matériel, mobilier et actifs biologiques', null),
    ('ASSETS', 'AN', 'Matériel de transport', null),
    ('ASSETS', 'AP', 'Avances et acomptes versés sur immobilisations', null),
    ('ASSETS', 'AQ', 'Immobilisations financières', '{AR,AS}'),
    ('ASSETS', 'AR', 'Titres de participation', null),
    ('ASSETS', 'AS', 'Autres immobilisations financières', null),
    ('ASSETS', 'AZ', 'Total de l''actif immobilisé', '{AE,AF,AG,AH,AJ,AK,AL,AM,AN,AP,AR,AS}'),
    ('ASSETS', 'BA', 'Actif circulant hors activités ordinaires', null),
    ('ASSETS', 'BB', 'Stocks et encours', null),
    ('ASSETS', 'BG', 'Créances et emplois assimilés', '{BH,BI,BJ}'),
    ('ASSETS', 'BH', 'Fournisseurs, avances versées', null),
    ('ASSETS', 'BI', 'Clients (patients et assureurs)', null),
    ('ASSETS', 'BJ', 'Autres créances', null),
    ('ASSETS', 'BK', 'Total de l''actif circulant', '{BA,BB,BH,BI,BJ}'),
    ('ASSETS', 'BQ', 'Titres de placement', null),
    ('ASSETS', 'BR', 'Valeurs à encaisser', null),
    ('ASSETS', 'BS', 'Banques, mobile money, caisse et assimilés', null),
    ('ASSETS', 'BT', 'Total de la trésorerie-actif', '{BQ,BR,BS}'),
    ('ASSETS', 'BU', 'Écart de conversion-actif', null),
    ('ASSETS', 'BZ', 'Total général', '{AE,AF,AG,AH,AJ,AK,AL,AM,AN,AP,AR,AS,BA,BB,BH,BI,BJ,BQ,BR,BS,BU}'),
    ('LIABILITIES', 'CA', 'Capital', null),
    ('LIABILITIES', 'CB', 'Apporteurs, capital non appelé', null),
    ('LIABILITIES', 'CD', 'Primes liées au capital social', null),
    ('LIABILITIES', 'CE', 'Écarts de réévaluation', null),
    ('LIABILITIES', 'CF', 'Réserves indisponibles', null),
    ('LIABILITIES', 'CG', 'Réserves libres', null),
    ('LIABILITIES', 'CH', 'Report à nouveau', null),
    -- Hors modèle officiel : montré seulement tant que le résultat d'une année passée n'est pas réparti.
    ('LIABILITIES', 'PRIOR', 'Résultat des années précédentes, pas encore réparti', null),
    ('LIABILITIES', 'CJ', 'Résultat net de l''exercice', null),
    ('LIABILITIES', 'CL', 'Subventions d''investissement', null),
    ('LIABILITIES', 'CM', 'Provisions réglementées', null),
    ('LIABILITIES', 'CP', 'Total des capitaux propres et ressources assimilées', '{CA,CB,CD,CE,CF,CG,CH,PRIOR,CJ,CL,CM}'),
    ('LIABILITIES', 'DA', 'Emprunts et dettes financières diverses', null),
    ('LIABILITIES', 'DB', 'Dettes de location-acquisition', null),
    ('LIABILITIES', 'DC', 'Provisions pour risques et charges', null),
    ('LIABILITIES', 'DD', 'Total des dettes financières et ressources assimilées', '{DA,DB,DC}'),
    ('LIABILITIES', 'DF', 'Total des ressources stables', '{CA,CB,CD,CE,CF,CG,CH,PRIOR,CJ,CL,CM,DA,DB,DC}'),
    ('LIABILITIES', 'DH', 'Dettes circulantes hors activités ordinaires', null),
    ('LIABILITIES', 'DI', 'Clients, avances reçues', null),
    ('LIABILITIES', 'DJ', 'Fournisseurs d''exploitation', null),
    ('LIABILITIES', 'DK', 'Dettes fiscales et sociales', null),
    ('LIABILITIES', 'DM', 'Autres dettes', null),
    ('LIABILITIES', 'DN', 'Provisions pour risques à court terme', null),
    ('LIABILITIES', 'DP', 'Total du passif circulant', '{DH,DI,DJ,DK,DM,DN}'),
    ('LIABILITIES', 'DQ', 'Banques, crédits d''escompte', null),
    ('LIABILITIES', 'DR', 'Banques, établissements financiers et crédits de trésorerie', null),
    ('LIABILITIES', 'DT', 'Total de la trésorerie-passif', '{DQ,DR}'),
    ('LIABILITIES', 'DV', 'Écart de conversion-passif', null),
    ('LIABILITIES', 'DZ', 'Total général', '{CA,CB,CD,CE,CF,CG,CH,PRIOR,CJ,CL,CM,DA,DB,DC,DH,DI,DJ,DK,DM,DN,DQ,DR,DV}'),
    ('INCOME', 'TA', 'Ventes de marchandises', null),
    ('INCOME', 'RA', 'Achats de marchandises', null),
    ('INCOME', 'RB', 'Variation de stocks de marchandises', null),
    ('INCOME', 'XA', 'Marge commerciale', '{TA,RA,RB}'),
    ('INCOME', 'TB', 'Ventes de produits fabriqués', null),
    ('INCOME', 'TC', 'Travaux, services vendus', null),
    ('INCOME', 'TD', 'Produits accessoires', null),
    ('INCOME', 'XB', 'Chiffre d''affaires', '{TA,TB,TC,TD}'),
    ('INCOME', 'TE', 'Production stockée', null),
    ('INCOME', 'TF', 'Production immobilisée', null),
    ('INCOME', 'TG', 'Subventions d''exploitation', null),
    ('INCOME', 'TH', 'Autres produits', null),
    ('INCOME', 'TI', 'Transferts de charges d''exploitation', null),
    ('INCOME', 'RC', 'Achats de matières premières et fournitures liées', null),
    ('INCOME', 'RD', 'Variation de stocks de matières premières et fournitures liées', null),
    ('INCOME', 'RE', 'Autres achats (médicaments, consommables, eau, électricité…)', null),
    ('INCOME', 'RF', 'Variation de stocks d''autres approvisionnements', null),
    ('INCOME', 'RG', 'Transports', null),
    ('INCOME', 'RH', 'Services extérieurs', null),
    ('INCOME', 'RI', 'Impôts et taxes', null),
    ('INCOME', 'RJ', 'Autres charges', null),
    ('INCOME', 'XC', 'Valeur ajoutée', '{TA,TB,TC,TD,RA,RB,TE,TF,TG,TH,TI,RC,RD,RE,RF,RG,RH,RI,RJ}'),
    ('INCOME', 'RK', 'Charges de personnel', null),
    ('INCOME', 'XD', 'Excédent brut d''exploitation', '{TA,TB,TC,TD,RA,RB,TE,TF,TG,TH,TI,RC,RD,RE,RF,RG,RH,RI,RJ,RK}'),
    ('INCOME', 'TJ', 'Reprises d''amortissements, provisions et dépréciations', null),
    ('INCOME', 'RL', 'Dotations aux amortissements, provisions et dépréciations', null),
    ('INCOME', 'XE', 'Résultat d''exploitation', '{TA,TB,TC,TD,RA,RB,TE,TF,TG,TH,TI,RC,RD,RE,RF,RG,RH,RI,RJ,RK,TJ,RL}'),
    ('INCOME', 'TK', 'Revenus financiers et assimilés', null),
    ('INCOME', 'TL', 'Reprises de provisions et dépréciations financières', null),
    ('INCOME', 'TM', 'Transferts de charges financières', null),
    ('INCOME', 'RM', 'Frais financiers et charges assimilées', null),
    ('INCOME', 'RN', 'Dotations aux provisions et dépréciations financières', null),
    ('INCOME', 'XF', 'Résultat financier', '{TK,TL,TM,RM,RN}'),
    ('INCOME', 'XG', 'Résultat des activités ordinaires', '{TA,TB,TC,TD,RA,RB,TE,TF,TG,TH,TI,RC,RD,RE,RF,RG,RH,RI,RJ,RK,TJ,RL,TK,TL,TM,RM,RN}'),
    ('INCOME', 'TN', 'Produits des cessions d''immobilisations', null),
    ('INCOME', 'TO', 'Autres produits hors activités ordinaires', null),
    ('INCOME', 'RO', 'Valeurs comptables des cessions d''immobilisations', null),
    ('INCOME', 'RP', 'Autres charges hors activités ordinaires', null),
    ('INCOME', 'XH', 'Résultat hors activités ordinaires', '{TN,TO,RO,RP}'),
    ('INCOME', 'RQ', 'Participation des travailleurs', null),
    ('INCOME', 'RS', 'Impôts sur le résultat', null),
    ('INCOME', 'XI', 'Résultat net', '{TA,TB,TC,TD,RA,RB,TE,TF,TG,TH,TI,RC,RD,RE,RF,RG,RH,RI,RJ,RK,TJ,RL,TK,TL,TM,RM,RN,TN,TO,RO,RP,RQ,RS}')
  ) as v (statement, code, label, parts)
$$;

-- Poste d'un compte selon que son solde est débiteur ou créditeur ; is_reduction : amortissement ou dépréciation, en
-- moins de l'actif. Le préfixe le plus long l'emporte, et chaque compte de deux chiffres en a un.
create or replace function app.statement_line_of(p_account_number text)
returns table (debit_code text, credit_code text, is_reduction boolean)
language sql
immutable
set search_path = ''
as $$
  select v.debit_code, v.credit_code, v.is_reduction
  from (values
    ('10', 'CA', 'CA', false), ('105', 'CD', 'CD', false), ('106', 'CE', 'CE', false), ('109', 'CB', 'CB', false),
    ('11', 'CG', 'CG', false), ('111', 'CF', 'CF', false), ('112', 'CF', 'CF', false), ('113', 'CF', 'CF', false),
    ('12', 'CH', 'CH', false), ('13', 'PRIOR', 'PRIOR', false), ('14', 'CL', 'CL', false), ('15', 'CM', 'CM', false),
    ('16', 'DA', 'DA', false), ('17', 'DB', 'DB', false), ('18', 'DA', 'DA', false), ('185', 'BJ', 'DM', false), ('186', 'BJ', 'DM', false),
    ('187', 'BJ', 'DM', false), ('19', 'DC', 'DC', false),
    ('20', 'AH', 'AH', false), ('21', 'AH', 'AH', false), ('211', 'AE', 'AE', false), ('2181', 'AE', 'AE', false), ('2191', 'AE', 'AE', false),
    ('212', 'AF', 'AF', false), ('213', 'AF', 'AF', false), ('214', 'AF', 'AF', false), ('2193', 'AF', 'AF', false), ('215', 'AG', 'AG', false), ('216', 'AG', 'AG', false),
    ('22', 'AJ', 'AJ', false), ('23', 'AK', 'AK', false), ('234', 'AL', 'AL', false), ('235', 'AL', 'AL', false), ('238', 'AL', 'AL', false),
    ('2392', 'AL', 'AL', false), ('2393', 'AL', 'AL', false), ('24', 'AM', 'AM', false), ('245', 'AN', 'AN', false), ('2495', 'AN', 'AN', false),
    ('25', 'AP', 'AP', false), ('26', 'AR', 'AR', false), ('27', 'AS', 'AS', false),
    -- 281 non détaillé : les seules immobilisations incorporelles du plan de départ sont des logiciels.
    ('28', 'AM', 'AM', true), ('281', 'AF', 'AF', true), ('2811', 'AE', 'AE', true), ('2815', 'AG', 'AG', true), ('2816', 'AG', 'AG', true),
    ('2817', 'AH', 'AH', true), ('2818', 'AH', 'AH', true), ('282', 'AJ', 'AJ', true), ('283', 'AK', 'AK', true), ('2834', 'AL', 'AL', true),
    ('2835', 'AL', 'AL', true), ('2838', 'AL', 'AL', true), ('2845', 'AN', 'AN', true),
    ('29', 'AM', 'AM', true), ('291', 'AF', 'AF', true), ('2911', 'AE', 'AE', true), ('2915', 'AG', 'AG', true), ('2916', 'AG', 'AG', true),
    ('2917', 'AH', 'AH', true), ('2918', 'AH', 'AH', true), ('2919', 'AH', 'AH', true), ('292', 'AJ', 'AJ', true), ('293', 'AK', 'AK', true),
    ('2934', 'AL', 'AL', true), ('2935', 'AL', 'AL', true), ('2938', 'AL', 'AL', true), ('2945', 'AN', 'AN', true), ('295', 'AP', 'AP', true),
    ('296', 'AR', 'AR', true), ('297', 'AS', 'AS', true),
    ('3', 'BB', 'BB', false), ('39', 'BB', 'BB', true),
    ('40', 'BH', 'DJ', false), ('41', 'BI', 'DI', false), ('42', 'BJ', 'DK', false), ('43', 'BJ', 'DK', false), ('44', 'BJ', 'DK', false),
    ('45', 'BJ', 'DM', false), ('46', 'BJ', 'DM', false), ('47', 'BJ', 'DM', false), ('478', 'BU', 'BU', false), ('479', 'DV', 'DV', false),
    ('48', 'BA', 'DH', false), ('49', 'BJ', 'BJ', true), ('490', 'BH', 'BH', true), ('491', 'BI', 'BI', true), ('498', 'BA', 'BA', true),
    ('499', 'DN', 'DN', false), ('4998', 'DH', 'DH', false),
    ('5', 'BS', 'BS', false), ('50', 'BQ', 'BQ', false), ('51', 'BR', 'BR', false), ('52', 'BS', 'DR', false), ('53', 'BS', 'DR', false),
    ('56', 'DR', 'DR', false), ('564', 'DQ', 'DQ', false), ('565', 'DQ', 'DQ', false), ('59', 'BS', 'BS', true), ('590', 'BQ', 'BQ', true),
    ('591', 'BR', 'BR', true), ('599', 'DN', 'DN', false),
    ('6', 'RJ', 'RJ', false), ('60', 'RE', 'RE', false), ('601', 'RA', 'RA', false), ('602', 'RC', 'RC', false), ('603', 'RF', 'RF', false), ('6031', 'RB', 'RB', false), ('6032', 'RD', 'RD', false),
    ('61', 'RG', 'RG', false), ('62', 'RH', 'RH', false), ('63', 'RH', 'RH', false), ('64', 'RI', 'RI', false), ('65', 'RJ', 'RJ', false),
    ('66', 'RK', 'RK', false), ('67', 'RM', 'RM', false), ('68', 'RL', 'RL', false), ('687', 'RN', 'RN', false), ('69', 'RL', 'RL', false), ('697', 'RN', 'RN', false),
    ('7', 'TH', 'TH', false), ('70', 'TC', 'TC', false), ('701', 'TA', 'TA', false), ('702', 'TB', 'TB', false), ('703', 'TB', 'TB', false), ('704', 'TB', 'TB', false),
    ('707', 'TD', 'TD', false), ('71', 'TG', 'TG', false), ('72', 'TF', 'TF', false), ('73', 'TE', 'TE', false), ('75', 'TH', 'TH', false),
    ('77', 'TK', 'TK', false), ('78', 'TI', 'TI', false), ('787', 'TM', 'TM', false), ('79', 'TJ', 'TJ', false), ('797', 'TL', 'TL', false),
    ('8', 'RP', 'RP', false), ('81', 'RO', 'RO', false), ('82', 'TN', 'TN', false), ('84', 'TO', 'TO', false), ('86', 'TO', 'TO', false), ('88', 'TO', 'TO', false),
    ('87', 'RQ', 'RQ', false), ('89', 'RS', 'RS', false)
  ) as v (prefix, debit_code, credit_code, is_reduction)
  where starts_with(p_account_number, v.prefix)
  order by length(v.prefix) desc limit 1
$$;

-- Postes du bilan à une date. p_opening_only : seulement les soldes de départ saisis à cette date, c'est-à-dire le bilan
-- de la veille quand la comptabilité démarre un 1er janvier.
create or replace function app.balance_sheet_at(p_org uuid, p_facility_id uuid, p_date date, p_opening_only boolean)
returns table (code text, gross bigint, reduction bigint)
language sql
stable
set search_path = ''
as $$
  with sums as (
    -- Un solde par compte et par tiers : ce qu'un patient doit ne se compense pas avec l'avance d'un autre.
    select m.account_id, m.account_class, m.account_class >= 6 and m.previous_year as is_prior, sum(m.debit - m.credit)::bigint as balance
    from app.accounting_movements(p_org, p_facility_id, date_trunc('year', p_date)::date, p_date) m
    where m.is_opening or not p_opening_only
    group by m.account_id, m.account_class, m.auxiliary_id, m.account_class >= 6 and m.previous_year
  ), accounts as materialized (
    -- Le poste se cherche une fois par compte, pas une fois par tiers.
    select a.id, l.* from public.accounting_accounts a cross join lateral app.statement_line_of(a.account_number) l where a.organization_id = p_org
  ), placed as (
    select case when b.account_class >= 6 then case when b.is_prior then 'PRIOR' else 'CJ' end
                when p_opening_only and x.code = 'PRIOR' then 'CJ' else x.code end as code,
           b.balance, a.is_reduction and b.account_class < 6 as is_reduction
    from sums b join accounts a on a.id = b.account_id
    cross join lateral (select case when b.balance >= 0 then a.debit_code else a.credit_code end as code) x
    where b.balance <> 0
  )
  select p.code, coalesce(sum(p.balance) filter (where not p.is_reduction), 0)::bigint, coalesce(sum(-p.balance) filter (where p.is_reduction), 0)::bigint
  from placed p group by p.code
$$;

create or replace function public.balance_sheet(p_date date, p_facility_id uuid default null)
returns table (side text, code text, label text, is_total boolean, gross bigint, reduction bigint, net bigint, previous_net bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.require_accounting_view(p_facility_id);
  v_year     date := app.accounting_year_start(v_org, p_date, p_date);
  v_start    date;
  v_opening  boolean;
  v_previous boolean;
begin
  select s.start_date into v_start from public.accounting_settings s where s.organization_id = v_org;
  if p_date < v_start then
    raise exception 'La comptabilité est tenue depuis le % : choisissez une date à partir de ce jour.', to_char(v_start, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  v_opening := v_start = v_year;
  v_previous := v_start <= v_year;
  return query
  with sheet as (
    select b.code, b.gross, b.reduction, 0::bigint as before from app.balance_sheet_at(v_org, p_facility_id, p_date, false) b
    union all
    select b.code, 0, 0, b.gross - b.reduction from app.balance_sheet_at(v_org, p_facility_id, case when v_opening then v_year else v_year - 1 end, v_opening) b
    where v_previous
  ), signed as (
    select l.statement, l.line_order, l.code, l.label, l.parts is not null as is_total, case l.statement when 'ASSETS' then 1 else -1 end as sign,
           coalesce(sum(s.gross), 0)::bigint as gross, coalesce(sum(s.reduction), 0)::bigint as reduction, coalesce(sum(s.before), 0)::bigint as before
    from app.statement_lines() l left join sheet s on s.code = l.code or s.code = any (l.parts)
    where l.statement <> 'INCOME' group by l.statement, l.line_order, l.code, l.label, l.parts
  )
  select s.statement, s.code, s.label, s.is_total, s.sign * s.gross, s.sign * s.reduction, s.sign * (s.gross - s.reduction),
         case when v_previous then s.sign * s.before end
  from signed s order by s.line_order;
end;
$$;
comment on function public.balance_sheet is
  'Bilan à une date (postes du SYSCOHADA révisé) : brut, amortissements et dépréciations, net, et net à la fin de l''année précédente (vide si elle n''est pas dans SIGAP). Avant l''écriture de clôture de l''année (accounting.view).';

create or replace function app.income_at(p_org uuid, p_facility_id uuid, p_from date, p_to date)
returns table (code text, amount bigint)
language sql
stable
set search_path = ''
as $$
  with sums as materialized (
    select m.account_id, sum(m.credit - m.debit)::bigint as amount
    from app.accounting_movements(p_org, p_facility_id, date_trunc('year', p_from)::date, p_to) m
    -- Les charges et produits mis dans les soldes de départ couvrent le début de l'année : ils ne sont pas l'activité d'un mois.
    where m.account_class >= 6 and m.entry_date >= p_from and (not m.is_opening or p_from = date_trunc('year', p_from)::date)
    group by m.account_id
  )
  select s.debit_code, sum(x.amount)::bigint
  from sums x join public.accounting_accounts a on a.id = x.account_id cross join lateral app.statement_line_of(a.account_number) s
  group by s.debit_code
$$;

create or replace function public.income_statement(p_from date, p_to date, p_facility_id uuid default null)
returns table (code text, label text, is_total boolean, amount bigint, previous_amount bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.require_accounting_view(p_facility_id);
  v_year     date := app.accounting_year_start(v_org, p_from, p_to);
  v_from     date := (p_from - interval '1 year')::date;
  v_to       date := (p_to - interval '1 year')::date;
  v_previous boolean;
begin
  -- Fin février : le dernier jour du mois répond au dernier jour du mois.
  if extract(day from p_to + 1) = 1 then
    v_to := (date_trunc('month', v_to) + interval '1 month - 1 day')::date;
  end if;
  -- L'année du départ, prise en entier, contient aussi les charges et produits mis dans les soldes de départ.
  select s.start_date <= v_from or (p_from = v_year and s.start_date <= v_to) into v_previous
  from public.accounting_settings s where s.organization_id = v_org;
  return query
  with income as (
    select i.code, i.amount, 0::bigint as before from app.income_at(v_org, p_facility_id, p_from, p_to) i
    union all
    select i.code, 0, i.amount from app.income_at(v_org, p_facility_id, v_from, v_to) i where v_previous
  )
  select l.code, l.label, l.parts is not null, coalesce(sum(i.amount), 0)::bigint, case when v_previous then coalesce(sum(i.before), 0)::bigint end
  from app.statement_lines() l left join income i on i.code = l.code or i.code = any (l.parts)
  where l.statement = 'INCOME' group by l.line_order, l.code, l.label, l.parts order by l.line_order;
end;
$$;
comment on function public.income_statement is
  'Compte de résultat d''une période d''un exercice (postes du SYSCOHADA révisé), et de la même période un an plus tôt. Un produit est positif, une charge négative : chaque total est une somme (accounting.view).';

-- -----------------------------------------------------------------------------
-- Créances et dettes par ancienneté, livre-journal, totaux des journaux
-- -----------------------------------------------------------------------------
-- Les règlements soldent d'abord les pièces les plus anciennes : ce qui reste dû est donc fait des plus récentes. Une pièce
-- et son annulation s'effacent. Le total de chaque tiers est son solde comptable, au franc près.
create or replace function public.auxiliary_aging(p_auxiliary_type text, p_date date, p_facility_id uuid default null)
returns table (auxiliary_id uuid, auxiliary_name text, account_number text, balance bigint, up_to_30 bigint, up_to_60 bigint, up_to_90 bigint, over_90 bigint,
               oldest_date date, from_opening boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_accounting_view(p_facility_id);
begin
  if p_auxiliary_type is null or p_auxiliary_type not in ('PATIENT', 'INSURER', 'SUPPLIER', 'STAFF', 'OTHER') or p_date is null then
    raise exception 'Choisissez une sorte de tiers et une date.' using errcode = '22023';
  end if;
  if p_date < (select s.start_date from public.accounting_settings s where s.organization_id = v_org) then
    raise exception 'La comptabilité n''était pas encore tenue dans SIGAP à cette date.' using errcode = '22023';
  end if;
  return query
  with moves as (
    select l.auxiliary_id, l.account_id, e.document_date, e.id as entry_id, j.code = 'AN' as is_opening, sum(l.debit - l.credit)::bigint as amount
    from public.accounting_entry_lines l join public.accounting_entries e on e.id = l.accounting_entry_id
    join public.accounting_journals j on j.id = e.journal_id
    where l.auxiliary_type = p_auxiliary_type and e.organization_id = v_org and e.status = 'POSTED' and e.entry_date <= p_date
      and (p_facility_id is null or e.facility_id = p_facility_id)
      and not exists (select 1 from public.accounting_entries r where r.id = coalesce(e.reversal_of_entry_id, e.reversed_by_entry_id)
                      and r.status = 'POSTED' and r.entry_date <= p_date)
    group by l.auxiliary_id, l.account_id, e.document_date, e.id, j.code
  ), totals as (
    select m.*, sum(m.amount) over (partition by m.auxiliary_id, m.account_id)::bigint as total from moves m
  ), newest as (
    -- Du côté du solde, de la plus récente à la plus ancienne ; before : ce que couvrent déjà les plus récentes.
    select t.*, coalesce(sum(abs(t.amount)) over (partition by t.auxiliary_id, t.account_id order by t.document_date desc, t.entry_id
                                                  rows between unbounded preceding and 1 preceding), 0) as before
    from totals t where t.total <> 0 and sign(t.amount) = sign(t.total)
  ), kept as (
    select n.auxiliary_id, n.account_id, n.total, n.is_opening, n.document_date, p_date - n.document_date as age,
           (sign(n.total) * least(abs(n.amount), abs(n.total) - n.before))::bigint as amount
    from newest n where n.before < abs(n.total)
  )
  select k.auxiliary_id, app.auxiliary_name(p_auxiliary_type, k.auxiliary_id), a.account_number::text, k.total,
         coalesce(sum(k.amount) filter (where k.age <= 30), 0)::bigint, coalesce(sum(k.amount) filter (where k.age between 31 and 60), 0)::bigint,
         coalesce(sum(k.amount) filter (where k.age between 61 and 90), 0)::bigint, coalesce(sum(k.amount) filter (where k.age > 90), 0)::bigint,
         min(k.document_date), bool_or(k.is_opening)
  from kept k join public.accounting_accounts a on a.id = k.account_id
  group by k.auxiliary_id, a.account_number, k.total
  order by abs(k.total) desc, 2, 1, 3;
end;
$$;
comment on function public.auxiliary_aging is
  'Solde de chaque tiers à une date, réparti selon l''âge des pièces (30, 60, 90 jours et plus) ; les règlements soldent d''abord les plus anciennes. from_opening : une part vient des soldes de départ, dont l''âge réel est plus grand. Positif : le tiers doit ; négatif : la clinique doit (accounting.view).';

-- Livre-journal : chaque ligne dans l'ordre, avec la date comptable et le moment de la validation. Par pages : p_offset, p_limit.
create or replace function public.journal_lines(p_from date, p_to date, p_journal_id uuid default null, p_facility_id uuid default null,
                                                p_offset int default 0, p_limit int default 1000)
returns table (entry_id uuid, line_number smallint, entry_date date, posted_at timestamptz, journal_code text, entry_number text, document_date date,
               document_reference text, description text, account_number text, account_name text, auxiliary_name text, debit bigint, credit bigint, is_closing boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_accounting_view(p_facility_id);
begin
  perform app.accounting_year_start(v_org, p_from, p_to);
  return query
  with page as materialized (
    select e.id, l.line_number, e.entry_date, e.posted_at, j.code, e.entry_number, e.document_date, e.document_reference,
           coalesce(l.description, e.description) as description, l.account_id, l.auxiliary_type, l.auxiliary_id, l.debit, l.credit,
           e.source_type is not distinct from 'YEAR_RESULT' as is_closing
    from public.accounting_entries e
    join public.accounting_entry_lines l on l.accounting_entry_id = e.id
    join public.accounting_journals j on j.id = e.journal_id
    where e.organization_id = v_org and e.status = 'POSTED' and e.entry_date between p_from and p_to
      and (p_journal_id is null or e.journal_id = p_journal_id) and (p_facility_id is null or e.facility_id = p_facility_id)
    order by e.entry_date, e.posted_at, e.entry_number, l.line_number
    offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 1000), 1), 1000)
  )
  select p.id, p.line_number, p.entry_date, p.posted_at, p.code::text, p.entry_number::text, p.document_date, p.document_reference::text, p.description::text,
         a.account_number::text, a.account_name::text, app.auxiliary_name(p.auxiliary_type, p.auxiliary_id), p.debit, p.credit, p.is_closing
  from page p join public.accounting_accounts a on a.id = p.account_id
  order by p.entry_date, p.posted_at, p.entry_number, p.line_number;
end;
$$;
comment on function public.journal_lines is
  'Livre-journal d''une période d''un exercice, d''un journal ou de tous, par pages de 1 000 lignes au plus (accounting.view).';

create or replace function public.journal_totals(p_from date, p_to date, p_facility_id uuid default null)
returns table (month date, journal_code text, journal_name text, entries bigint, debit bigint, credit bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_accounting_view(p_facility_id);
begin
  perform app.accounting_year_start(v_org, p_from, p_to);
  return query
  select date_trunc('month', e.entry_date)::date, j.code::text, j.name::text, count(distinct e.id), sum(l.debit)::bigint, sum(l.credit)::bigint
  from public.accounting_entries e
  join public.accounting_entry_lines l on l.accounting_entry_id = e.id
  join public.accounting_journals j on j.id = e.journal_id
  where e.organization_id = v_org and e.status = 'POSTED' and e.entry_date between p_from and p_to and (p_facility_id is null or e.facility_id = p_facility_id)
  group by 1, j.code, j.name, j.display_order order by 1, j.display_order;
end;
$$;
comment on function public.journal_totals is 'Totaux de chaque journal, mois par mois : nombre d''écritures, débit, crédit (accounting.view).';

-- -----------------------------------------------------------------------------
-- Arrêt définitif du trimestre
-- -----------------------------------------------------------------------------
create or replace function public.lock_accounting_quarter(p_fiscal_year_id uuid, p_quarter int)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.require_accounting('accounting.close');
  v_year  public.fiscal_years;
  v_end   date;
  v_count integer;
begin
  select y.* into v_year from public.fiscal_years y where y.id = p_fiscal_year_id and y.organization_id = v_org;
  if v_year.id is null or p_quarter is null or p_quarter not between 1 and 4 then
    raise exception 'Ce trimestre est introuvable.' using errcode = 'P0002';
  end if;
  v_end := (make_date(v_year.code::int, p_quarter * 3, 1) + interval '1 month - 1 day')::date;
  -- L'inventaire (amortissements, stocks, impôt) se passe en décembre : l'arrêter à part rendrait l'année fausse pour toujours.
  if p_quarter = 4 then
    raise exception 'Le 4e trimestre s''arrête avec la clôture de l''année, une fois l''inventaire passé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.fiscal_years y where y.organization_id = v_org and y.start_date < v_year.start_date and y.status = 'OPEN') then
    raise exception 'Clôturez d''abord l''année précédente : arrêter ce trimestre arrêterait aussi son mois de décembre.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.accounting_periods p where p.fiscal_year_id = v_year.id and p.end_date = v_end) then
    raise exception 'Ce trimestre est introuvable.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.accounting_periods p where p.organization_id = v_org and p.end_date <= v_end and p.status = 'OPEN') then
    raise exception 'Clôturez d''abord tous les mois jusqu''à la fin de ce trimestre.' using errcode = '22023';
  end if;
  -- Les mois plus anciens, déjà clos, s'arrêtent avec lui.
  update public.accounting_periods p set locked_at = now(), locked_by = auth.uid()
  where p.organization_id = v_org and p.end_date <= v_end and p.locked_at is null;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Ce trimestre est déjà arrêté définitivement.' using errcode = '22023';
  end if;
  perform app.emit_event('accounting_quarter.locked', 'fiscal_year', v_year.id, null, jsonb_build_object('quarter', p_quarter), v_org);
  return v_count;
end;
$$;
comment on function public.lock_accounting_quarter is
  'Arrête définitivement l''un des trois premiers trimestres, ses mois clos et l''année précédente close : ils ne se rouvrent plus (AUDCIF, article 22). Le quatrième s''arrête avec l''année. Sans retour (accounting.close).';

-- -----------------------------------------------------------------------------
-- Clôture de l'année
-- -----------------------------------------------------------------------------
create or replace function app.year_balances(p_org uuid, p_year_id uuid)
returns table (facility_id uuid, account_id uuid, account_number text, balance bigint)
language sql
stable
set search_path = ''
as $$
  select e.facility_id, l.account_id, a.account_number::text, sum(l.debit - l.credit)::bigint
  from public.accounting_entries e
  join public.accounting_entry_lines l on l.accounting_entry_id = e.id
  join public.accounting_accounts a on a.id = l.account_id
  where e.organization_id = p_org and e.fiscal_year_id = p_year_id and e.status = 'POSTED' and a.account_class >= 6 and e.source_type is distinct from 'YEAR_RESULT'
  group by e.facility_id, l.account_id, a.account_number having sum(l.debit - l.credit) <> 0
$$;

create or replace function public.fiscal_year_checks(p_fiscal_year_id uuid)
returns table (code text, is_blocking boolean, items bigint, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_year public.fiscal_years;
begin
  if v_org is null or auth.uid() is null or not app.has_org_permission('accounting.view') then
    raise exception 'Vous n''avez pas le droit de lire toute la comptabilité.' using errcode = '42501';
  end if;
  select y.* into v_year from public.fiscal_years y where y.id = p_fiscal_year_id and y.organization_id = v_org;
  if v_year.id is null then
    raise exception 'Cet exercice est introuvable.' using errcode = 'P0002';
  end if;
  return query
  with balances as (
    -- Soldes de fin d'année des comptes de bilan, et de l'année pour les charges et produits.
    select a.account_number::text as number, sum(m.debit - m.credit)::bigint as balance
    from app.accounting_movements(v_org, null, v_year.start_date, v_year.end_date) m join public.accounting_accounts a on a.id = m.account_id
    where m.account_class < 6 or not m.previous_year group by a.account_number
  )
  select x.code, x.is_blocking, x.items, x.detail from (
    select 1 as n, 'PREVIOUS_YEAR' as code, true as is_blocking, count(*) as items, min(y.code)::text as detail
    from public.fiscal_years y where y.organization_id = v_org and y.start_date < v_year.start_date and y.status = 'OPEN'
    union all
    select 2, 'MONTHS_OPEN', true, count(*), min(p.start_date)::text from public.accounting_periods p where p.fiscal_year_id = v_year.id and p.status = 'OPEN'
    union all
    -- Oublis courants au moment de l'inventaire : ils n'empêchent rien, l'expert-comptable tranche.
    select 3, 'NO_DEPRECIATION', false, count(*), null from (select 1 where exists (select 1 from balances b where b.number ~ '^2[134]' and b.balance > 0)
             and not exists (select 1 from balances b where b.number ~ '^68' and b.balance <> 0)) z
    union all
    select 4, 'NO_STOCK_CHANGE', false, count(*), null from (select 1 where exists (select 1 from balances b where b.number ~ '^60[1-5]' and b.number !~ '^603' and b.balance <> 0)
             and not exists (select 1 from balances b where b.number ~ '^603' and b.balance <> 0)) z
    union all
    select 5, 'NO_INCOME_TAX', false, count(*), null from (select 1 where exists (select 1 from balances b where b.number ~ '^[678]')
             and not exists (select 1 from balances b where b.number ~ '^89' and b.balance <> 0)) z
    union all
    select 6, 'PRIOR_RESULT', false, count(*), min(b.number) from balances b where b.number ~ '^13' and b.balance <> 0
    union all
    select 7, 'OPEN_TRANSFERS', false, count(*), min(b.number) from balances b where b.number ~ '^585' and b.balance <> 0
    union all
    -- Pièces de l'année arrivées après la clôture de leur mois : elles comptent l'année suivante, sauf si l'on rouvre décembre.
    select 8, 'LATE_DOCUMENTS', false, count(*), min(z.reference) from (
      select e.document_reference::text as reference from public.accounting_entries e
      where e.organization_id = v_org and e.status in ('POSTED', 'TO_VALIDATE') and e.reversal_of_entry_id is null and e.reversed_by_entry_id is null
        and e.document_date between v_year.start_date and v_year.end_date and e.entry_date > v_year.end_date
      union all
      -- Encore en attente : seulement si leur mois est clos, sinon elles y entreront.
      select w.reference from (
        select s.reference, s.operation_date from app.accounting_sources(v_org) s
        union all
        select r.settlement_number::text, r.received_on from public.insurer_settlements r where r.organization_id = v_org and r.status = 'TO_CONFIRM'
        union all
        select t.transfer_number::text, t.operation_date from public.funds_transfers t where t.organization_id = v_org and t.status = 'TO_CONFIRM'
        union all
        select f.invoice_number::text, f.invoice_date from public.supplier_invoices f where f.organization_id = v_org and f.status = 'TO_APPROVE'
      ) w join public.accounting_periods p on p.fiscal_year_id = v_year.id and p.status = 'CLOSED' and w.operation_date between p.start_date and p.end_date) z
  ) x where x.items > 0 and v_year.status = 'OPEN' order by x.n;
end;
$$;
comment on function public.fiscal_year_checks is 'Avant de clôturer l''année : ce qui bloque et ce qui mérite un regard (accounting.view, toute l''organisation).';

create or replace function public.close_fiscal_year(p_fiscal_year_id uuid, p_expected_result bigint)
returns public.fiscal_years
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.require_accounting('accounting.close');
  v_year     public.fiscal_years;
  v_check    record;
  v_result   bigint;
  v_facility record;
  v_account  uuid;
  v_row_id   uuid;
begin
  select y.* into v_year from public.fiscal_years y where y.id = p_fiscal_year_id and y.organization_id = v_org for update;
  if v_year.id is null then
    raise exception 'Cet exercice est introuvable.' using errcode = 'P0002';
  end if;
  if v_year.status = 'CLOSED' then
    raise exception 'L''exercice % est déjà clos.', v_year.code using errcode = '22023';
  end if;
  select c.code, c.detail into v_check from public.fiscal_year_checks(v_year.id) c where c.is_blocking limit 1;
  if v_check.code = 'PREVIOUS_YEAR' then
    raise exception 'Clôturez d''abord l''exercice %.', v_check.detail using errcode = '22023';
  elsif v_check.code is not null then
    raise exception 'Clôturez d''abord tous les mois de l''exercice %.', v_year.code using errcode = '22023';
  end if;
  select coalesce(-sum(b.balance), 0) into v_result from app.year_balances(v_org, v_year.id) b;
  if p_expected_result is distinct from v_result then
    raise exception 'Le résultat a changé depuis l''affichage (% FCFA maintenant) : relisez le compte de résultat.', app.fcfa(v_result) using errcode = '40001';
  end if;
  -- Une écriture par établissement : le bilan de chacun reste équilibré.
  for v_facility in
    select b.facility_id, -sum(b.balance)::bigint as result from app.year_balances(v_org, v_year.id) b group by b.facility_id order by b.facility_id
  loop
    select a.id into v_account from public.accounting_accounts a
    where a.organization_id = v_org and a.allows_posting and starts_with(a.account_number, case when v_facility.result >= 0 then '131' else '139' end)
    order by a.is_active desc, a.account_number limit 1;
    if v_account is null then
      raise exception 'Le plan comptable n''a pas de compte de résultat (131 bénéfice, 139 perte) : le comptable l''ajoute d''abord.' using errcode = '22023';
    end if;
    insert into public.fiscal_year_results (organization_id, fiscal_year_id, facility_id, amount)
    values (v_org, v_year.id, v_facility.facility_id, v_facility.result) returning id into v_row_id;
    perform app.insert_entry(v_org, v_facility.facility_id, 'OD', v_year.end_date, v_year.end_date, 'CLOTURE-' || v_year.code,
      'Clôture de l''exercice ' || v_year.code || ' : ' || case when v_facility.result >= 0 then 'bénéfice' else 'perte' end,
      (select jsonb_agg(jsonb_build_object('account_id', b.account_id, 'debit', greatest(-b.balance, 0), 'credit', greatest(b.balance, 0)) order by b.account_number)
       from app.year_balances(v_org, v_year.id) b where b.facility_id = v_facility.facility_id)
      || jsonb_build_object('account_id', v_account, 'debit', greatest(-v_facility.result, 0), 'credit', greatest(v_facility.result, 0)),
      'AUTO', 'POSTED', 'YEAR_RESULT', v_row_id, 'POST', null, null, null);
  end loop;
  update public.accounting_periods p set locked_at = now(), locked_by = auth.uid()
  where p.organization_id = v_org and p.end_date <= v_year.end_date and p.locked_at is null;
  update public.fiscal_years set status = 'CLOSED', closed_at = now(), closed_by = auth.uid() where id = v_year.id returning * into v_year;
  -- Sans le montant : ce registre se lit aussi sans droit sur la comptabilité.
  perform app.emit_event('fiscal_year.closed', 'fiscal_year', v_year.id, null, '{}'::jsonb, v_org);
  return v_year;
end;
$$;
comment on function public.close_fiscal_year is
  'Clôt l''année, sans retour : tous ses mois clos, exercices précédents clos. Solde les charges et produits par 131 ou 139, arrête tous les mois. p_expected_result : le résultat affiché (40001 s''il a changé). accounting.close.';

-- -----------------------------------------------------------------------------
-- Modèles d'écritures : ceux d'avant, et la répartition du résultat de l'année passée
-- -----------------------------------------------------------------------------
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
      ('Amortissement du matériel', 'OD', 'Dotation aux amortissements du matériel', array['681 D', '284 C']),
      ('Bénéfice de l''année passée : mise en réserve', 'OD', 'Affectation du bénéfice en réserves', array['131 D', '11 C']),
      ('Bénéfice de l''année passée : report à nouveau', 'OD', 'Affectation du bénéfice en report à nouveau', array['131 D', '121 C']),
      ('Perte de l''année passée : report à nouveau', 'OD', 'Affectation de la perte en report à nouveau', array['129 D', '139 C'])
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
select app.install_accounting_templates(s.organization_id) from public.accounting_settings s;

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
             and p.proname in ('guard_accounting_period', 'guard_fiscal_year', 'guard_accounting_entry', 'guard_accounting_line', 'accounting_movements', 'accounting_year_start',
                               'statement_lines', 'statement_line_of', 'balance_sheet_at', 'income_at', 'year_balances', 'install_accounting_templates') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('general_ledger', 'balance_sheet', 'income_statement', 'auxiliary_aging', 'journal_lines', 'journal_totals',
                               'lock_accounting_quarter', 'fiscal_year_checks', 'close_fiscal_year') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
