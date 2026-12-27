-- =============================================================================
-- Facture normalisée (e-MECeF, administration fiscale du Bénin).
-- Après l'encaissement, le caissier fait normaliser la facture : la fonction « normalize-invoice » l'envoie à
-- l'administration, qui rend un code, un numéro de machine, des compteurs et un QR code, imprimés sur la facture.
-- Une facture normalisée puis annulée ou remboursée doit avoir son avoir normalisé.
-- Le jeton d'accès n'est jamais dans la base : il est dans les secrets de la fonction.
-- =============================================================================
create table public.fiscal_settings (
  organization_id uuid        primary key references public.organizations (id),
  is_enabled      boolean     not null default false,
  -- TEST : les codes obtenus n'ont aucune valeur fiscale.
  environment     varchar(20) not null default 'TEST' check (environment in ('TEST', 'PRODUCTION')),
  -- Première activation de chaque environnement : les factures réglées avant ne sont pas réclamées.
  test_since       timestamptz,
  production_since timestamptz,
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  constraint fiscal_settings_since check (not is_enabled or case environment when 'TEST' then test_since else production_since end is not null)
);
comment on table public.fiscal_settings is 'Normalisation des factures : activée ou non, et environnement (test ou réel). L''IFU est dans organizations.tax_id.';
create trigger set_created_by before insert on public.fiscal_settings for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.fiscal_settings for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.fiscal_settings for each row execute function app.audit_row('billing');
alter table public.fiscal_settings enable row level security;
create policy fiscal_settings_select on public.fiscal_settings for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('billing.view'));
revoke all on public.fiscal_settings from anon;
revoke insert, update, delete on public.fiscal_settings from authenticated;
grant select on public.fiscal_settings to authenticated;

create table public.invoice_normalizations (
  id              uuid         primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  invoice_id      uuid         not null,
  -- FV : facture de vente ; FA : avoir de cette facture.
  kind            varchar(2)   not null check (kind in ('FV', 'FA')),
  environment     varchar(20)  not null check (environment in ('TEST', 'PRODUCTION')),
  -- TO_CHECK : l'administration a peut-être validé la facture, mais sa réponse s'est perdue.
  status          varchar(20)  not null default 'PENDING' check (status in ('PENDING', 'NORMALIZED', 'FAILED', 'TO_CHECK')),
  -- Ce qui est envoyé : ni nom ni coordonnées du patient, seulement son numéro de dossier.
  request         jsonb        not null,
  amount          integer      not null check (amount > 0),
  dgi_uid         varchar(100),
  dgi_code        varchar(40),
  dgi_nim         varchar(40),
  dgi_counters    varchar(100),
  dgi_datetime    varchar(40),
  dgi_qr          varchar(500),
  problem         varchar(300),
  requested_by    uuid         not null default auth.uid() references public.profiles (id),
  requested_at    timestamptz  not null default now(),
  completed_at    timestamptz,
  -- Réponse perdue : le directeur financier a vérifié sur le site de l'administration.
  resolved_by     uuid         references public.profiles (id),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint invoice_normalizations_invoice foreign key (invoice_id, facility_id) references public.invoices (id, facility_id),
  constraint invoice_normalizations_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint invoice_normalizations_done check (status <> 'NORMALIZED' or dgi_code is not null)
);
comment on table public.invoice_normalizations is 'Envois à e-MECeF : factures normalisées et avoirs. Un seul envoi non refusé par facture, sens et environnement.';
create unique index invoice_normalizations_one on public.invoice_normalizations (invoice_id, kind, environment) where status <> 'FAILED';
create index invoice_normalizations_open_idx on public.invoice_normalizations (facility_id, requested_at) where status in ('PENDING', 'TO_CHECK');
create index invoice_normalizations_invoice_idx on public.invoice_normalizations (invoice_id);
create trigger set_created_by before insert on public.invoice_normalizations for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.invoice_normalizations for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.invoice_normalizations for each row execute function app.audit_row('billing');
alter table public.invoice_normalizations enable row level security;
create policy invoice_normalizations_select on public.invoice_normalizations for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('payment.view', facility_id));
revoke all on public.invoice_normalizations from anon;
revoke insert, update, delete on public.invoice_normalizations from authenticated;
grant select on public.invoice_normalizations to authenticated;

-- La fonction s'arrête au bout de 150 secondes. Sans réponse après 3 minutes : rien n'a été validé si l'administration
-- n'avait pas encore donné d'identifiant ; sinon, il faut vérifier.
create or replace function app.normalization_status(p_row public.invoice_normalizations)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_row.status = 'PENDING' and p_row.requested_at < now() - interval '3 minutes'
              then case when p_row.dgi_uid is null then 'FAILED' else 'TO_CHECK' end
              else p_row.status end
$$;

-- Contenu envoyé. La dispense est une réduction : elle diminue le prix des lignes. La part de l'assureur est à crédit.
create or replace function app.normalization_request(p_invoice public.invoices)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org      public.organizations;
  v_regime   text;
  v_waived   integer;
  v_items    jsonb;
  v_payments jsonb;
  v_total    integer;
  v_paid     integer;
begin
  select o.* into v_org from public.organizations o where o.id = p_invoice.organization_id;
  select s.tax_regime into v_regime from public.accounting_settings s where s.organization_id = p_invoice.organization_id;
  if coalesce(v_org.tax_id, '') !~ '^\d{13}$' then
    raise exception 'Le numéro IFU de la clinique manque : le directeur financier le saisit dans Finances, Normalisation.' using errcode = '22023';
  end if;
  if v_regime is null then
    raise exception 'Le régime fiscal de la clinique n''est pas choisi : le directeur financier le choisit dans la comptabilité.' using errcode = '22023';
  end if;
  if exists (select 1 from public.invoice_items x where x.invoice_id = p_invoice.id and x.tax_rate not in (0, 18)) then
    raise exception 'Un acte de cette facture a un taux de taxe que l''administration ne connaît pas (0 ou 18 %%).' using errcode = '22023';
  end if;
  select coalesce(sum(w.amount), 0)::integer into v_waived from public.invoice_waivers w where w.invoice_id = p_invoice.id and w.status = 'GRANTED';

  with lines as (
    select x.*, sum(x.patient_amount) over (order by x.line_number) as upto, sum(x.patient_amount) over () as patient_total
    from public.invoice_items x where x.invoice_id = p_invoice.id
  ), net as (
    select l.*, l.line_total - case when v_waived = 0 or l.patient_total = 0 then 0
      -- Répartition au prorata de la part du patient, sans perdre un franc.
      else (floor(l.upto * v_waived::numeric / l.patient_total) - floor((l.upto - l.patient_amount) * v_waived::numeric / l.patient_total))::integer end as net_total
    from lines l
  )
  select jsonb_agg(
           case when n.net_total = n.line_total and n.line_total % n.quantity = 0
                then jsonb_build_object('name', n.description, 'price', n.line_total / n.quantity, 'quantity', n.quantity)
                else jsonb_build_object('name', n.description || case when n.quantity > 1 then ' (x' || n.quantity || ')' else '' end,
                                        'price', n.net_total, 'quantity', 1)
                     || case when n.net_total < n.line_total
                             then jsonb_build_object('originalPrice', n.line_total, 'priceModification', 'Réduction accordée') else '{}' end
           end || jsonb_build_object('taxGroup', case when v_regime = 'TPS' then 'E' when n.tax_rate = 18 then 'B' else 'A' end)
           order by n.line_number),
         sum(n.net_total)::integer
  into v_items, v_total
  from net n where n.net_total > 0;
  if v_items is null then
    raise exception 'Cette facture est entièrement dispensée : il n''y a rien à normaliser.' using errcode = '22023';
  end if;

  select jsonb_agg(jsonb_build_object('name', y.name, 'amount', y.amount) order by y.name), sum(y.amount)::integer into v_payments, v_paid
  from (
    select x.name, sum(x.amount)::integer as amount
    from (
      select case m.method_type when 'CASH' then 'ESPECES' when 'MOBILE_MONEY' then 'MOBILEMONEY' when 'CARD' then 'CARTEBANCAIRE'
                                when 'TRANSFER' then 'VIREMENT' when 'CHEQUE' then 'CHEQUES' else 'AUTRE' end as name, a.amount
      from public.payment_allocations a join public.payments p on p.id = a.payment_id join public.payment_methods m on m.id = p.payment_method_id
      where a.invoice_id = p_invoice.id and a.status = 'ACTIVE'
      union all
      select 'CREDIT', p_invoice.insurer_amount where p_invoice.insurer_amount > 0) x
    group by x.name) y;
  if v_paid is distinct from v_total then
    raise exception 'Les paiements de cette facture (% FCFA) ne correspondent pas à son montant (% FCFA) : prévenez le directeur financier.',
      coalesce(v_paid, 0), v_total using errcode = '22023';
  end if;
  return jsonb_build_object(
    'ifu', v_org.tax_id, 'type', 'FV', 'items', v_items, 'payment', v_payments,
    'client', jsonb_build_object('name', (select 'Patient ' || p.patient_number from public.patients p where p.id = p_invoice.patient_id)));
end;
$$;

-- Le caissier (ou le directeur financier) fait normaliser la facture payée, ou l'avoir de la facture annulée.
create or replace function public.request_invoice_normalization(p_invoice_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice  public.invoices;
  v_settings public.fiscal_settings;
  v_sale     public.invoice_normalizations;
  v_row      public.invoice_normalizations;
  v_kind     text := 'FV';
  v_request  jsonb;
begin
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id and i.organization_id = app.current_organization_id() for update;
  if auth.uid() is null or v_invoice.id is null or v_invoice.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cette facture est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('payment.create', v_invoice.facility_id) and not app.has_permission('billing.cancel', v_invoice.facility_id) then
    raise exception 'Vous n''avez pas le droit de normaliser une facture.' using errcode = '42501';
  end if;
  select s.* into v_settings from public.fiscal_settings s where s.organization_id = v_invoice.organization_id;
  if not coalesce(v_settings.is_enabled, false) then
    raise exception 'La normalisation n''est pas encore activée : il faut l''accès de l''administration fiscale (e-MECeF).' using errcode = '22023';
  end if;

  update public.invoice_normalizations n set status = app.normalization_status(n), completed_at = now(), problem = 'Aucune réponse reçue.'
  where n.invoice_id = p_invoice_id and n.status = 'PENDING' and app.normalization_status(n) <> 'PENDING';
  select n.* into v_sale from public.invoice_normalizations n
  where n.invoice_id = p_invoice_id and n.kind = 'FV' and n.environment = v_settings.environment and n.status <> 'FAILED';
  if v_invoice.status = 'CANCELLED' and v_sale.status = 'NORMALIZED' then
    v_kind := 'FA';
  elsif v_invoice.status = 'CANCELLED' and v_sale.id is null then
    raise exception 'Cette facture est annulée : il n''y a rien à normaliser.' using errcode = '22023';
  elsif v_invoice.status = 'ISSUED' then
    raise exception 'La facture n''est pas encore réglée : elle se normalise une fois tout payé.' using errcode = '22023';
  end if;
  select n.* into v_row from public.invoice_normalizations n
  where n.invoice_id = p_invoice_id and n.kind = v_kind and n.environment = v_settings.environment and n.status <> 'FAILED';
  if found then
    raise exception '%', case v_row.status
      when 'NORMALIZED' then case v_kind when 'FV' then 'Cette facture est déjà normalisée.' else 'L''avoir de cette facture est déjà normalisé.' end
      when 'PENDING' then 'Cette facture est déjà en cours d''envoi : attendez quelques instants.'
      else 'La réponse de l''administration s''est perdue : le directeur financier doit vérifier avant un nouvel envoi.' end using errcode = '22023';
  end if;
  if v_kind = 'FV' and exists (select 1 from public.refunds r where r.invoice_id = p_invoice_id and r.status = 'ORDERED') then
    raise exception 'Le remboursement de cette facture est ordonné : ne la normalisez pas.' using errcode = '22023';
  end if;

  -- L'avoir reprend exactement la facture d'origine, avec son code.
  v_request := case v_kind when 'FV' then app.normalization_request(v_invoice)
                           else v_sale.request || jsonb_build_object('type', 'FA', 'reference', replace(v_sale.dgi_code, '-', '')) end;
  insert into public.invoice_normalizations (organization_id, facility_id, invoice_id, kind, environment, request, amount, requested_by)
  values (v_invoice.organization_id, v_invoice.facility_id, v_invoice.id, v_kind, v_settings.environment, v_request,
          (select sum((x ->> 'price')::integer * (x ->> 'quantity')::integer) from jsonb_array_elements(v_request -> 'items') x), auth.uid())
  returning * into v_row;
  return jsonb_build_object('normalization_id', v_row.id, 'environment', v_row.environment, 'amount', v_row.amount,
                            'request', v_request || jsonb_build_object('operator', jsonb_build_object('name', app.person_name(auth.uid()))));
end;
$$;
comment on function public.request_invoice_normalization is 'Prépare l''envoi d''une facture réglée, ou de l''avoir d''une facture annulée (payment.create ou billing.cancel).';

-- Clé secrète du projet seulement : l'identifiant est noté AVANT la validation, pour savoir quoi vérifier si la réponse se perd.
create or replace function public.record_normalization_uid(p_id uuid, p_uid text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.invoice_normalizations n set dgi_uid = left(p_uid, 100) where n.id = p_id and app.normalization_status(n) = 'PENDING';
  if not found then
    raise exception 'Cet envoi est introuvable ou déjà terminé.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.complete_invoice_normalization(p_id uuid, p_status text, p_result jsonb default null, p_problem text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.invoice_normalizations;
begin
  if p_status is null or p_status not in ('NORMALIZED', 'FAILED', 'TO_CHECK') then
    raise exception 'Fin d''envoi inconnue.' using errcode = '22023';
  end if;
  update public.invoice_normalizations
  set status = p_status, completed_at = now(), problem = left(p_problem, 300),
      dgi_code = left(p_result ->> 'codeMECeFDGI', 40), dgi_nim = left(p_result ->> 'nim', 40), dgi_counters = left(p_result ->> 'counters', 100),
      dgi_datetime = left(p_result ->> 'dateTime', 40), dgi_qr = left(p_result ->> 'qrCode', 500)
  where id = p_id and status = 'PENDING' returning * into v_row;
  if not found then
    raise exception 'Cet envoi est introuvable ou déjà terminé.' using errcode = 'P0002';
  end if;
  if p_status = 'NORMALIZED' then
    perform app.emit_event('invoice.normalized', 'invoice', v_row.invoice_id, v_row.facility_id, jsonb_build_object('kind', v_row.kind, 'environment', v_row.environment));
  end if;
end;
$$;

-- Réponse perdue : après vérification sur le site de l'administration, le code trouvé, ou rien (un nouvel envoi redevient possible).
create or replace function public.resolve_invoice_normalization(p_id uuid, p_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.invoice_normalizations;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  select n.* into v_row from public.invoice_normalizations n where n.id = p_id and n.organization_id = app.current_organization_id() for update;
  if auth.uid() is null or v_row.id is null or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cet envoi est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('billing.cancel', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de vérifier une normalisation.' using errcode = '42501';
  end if;
  if app.normalization_status(v_row) <> 'TO_CHECK' then
    raise exception 'Cet envoi n''est pas à vérifier.' using errcode = '22023';
  end if;
  if v_code <> '' and length(v_code) <> 24 then
    raise exception 'Le code de l''administration a 24 lettres ou chiffres.' using errcode = '22023';
  end if;
  update public.invoice_normalizations
  set status = case when v_code = '' then 'FAILED' else 'NORMALIZED' end, completed_at = now(), resolved_by = auth.uid(),
      dgi_code = case when v_code <> '' then regexp_replace(v_code, '(.{4})(?=.)', '\1-', 'g') end
  where id = p_id;
end;
$$;
comment on function public.resolve_invoice_normalization is 'Le directeur financier tranche un envoi dont la réponse s''est perdue (billing.cancel).';

-- Pour le reçu : état, et ce qu'il reste à faire (FV, FA, ou rien).
create or replace function public.invoice_normalization(p_invoice_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_invoice  public.invoices;
  v_settings public.fiscal_settings;
  v_env      text;
  v_rows     jsonb;
begin
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id and i.organization_id = app.current_organization_id();
  if auth.uid() is null or v_invoice.id is null or v_invoice.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('payment.view', v_invoice.facility_id) then
    raise exception 'Cette facture est introuvable.' using errcode = 'P0002';
  end if;
  select s.* into v_settings from public.fiscal_settings s where s.organization_id = v_invoice.organization_id;
  -- Désactivée ensuite : une facture déjà normalisée garde son code sur le reçu.
  v_env := coalesce(v_settings.environment, 'TEST');
  select jsonb_object_agg(x.kind, to_jsonb(x) - 'kind') into v_rows from (
    select distinct on (n.kind) n.kind, n.id, app.normalization_status(n) as status, n.dgi_code, n.dgi_nim, n.dgi_counters, n.dgi_datetime, n.dgi_qr, n.problem, n.completed_at
    from public.invoice_normalizations n where n.invoice_id = p_invoice_id and n.environment = v_env order by n.kind, n.requested_at desc) x;
  return jsonb_build_object('enabled', coalesce(v_settings.is_enabled, false), 'environment', v_env,
    'tax_id', (select o.tax_id from public.organizations o where o.id = v_invoice.organization_id), 'sale', v_rows -> 'FV', 'credit_note', v_rows -> 'FA');
end;
$$;
comment on function public.invoice_normalization is 'État de la normalisation d''une facture et de son avoir (payment.view).';

-- Ce qu'il reste à normaliser, et les réponses perdues à vérifier.
create or replace function public.normalizations_to_do(p_facility_id uuid)
returns table (invoice_id uuid, invoice_number text, patient_name text, issued_at timestamptz, total_amount integer, kind text, status text,
               normalization_id uuid, problem text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.fiscal_settings;
  v_since    timestamptz;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('payment.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir les factures à normaliser.' using errcode = '42501';
  end if;
  select s.* into v_settings from public.fiscal_settings s where s.organization_id = app.current_organization_id() and s.is_enabled;
  if v_settings.organization_id is null then
    return;
  end if;
  v_since := case v_settings.environment when 'TEST' then v_settings.test_since else v_settings.production_since end;
  return query
  select i.id, i.invoice_number::text, pa.last_name || ' ' || pa.first_name, i.issued_at, i.total_amount, k.kind,
         coalesce(app.normalization_status(l), 'TO_DO'), l.id, l.problem::text
  from public.invoices i
  join public.patients pa on pa.id = i.patient_id
  left join lateral (select n.* from public.invoice_normalizations n where n.invoice_id = i.id and n.kind = 'FV' and n.environment = v_settings.environment
                     order by n.requested_at desc limit 1) fv on true
  cross join lateral (select case when i.status = 'CANCELLED' and fv.status = 'NORMALIZED' then 'FA' else 'FV' end as kind) k
  left join lateral (select n.* from public.invoice_normalizations n where n.invoice_id = i.id and n.kind = k.kind and n.environment = v_settings.environment
                     order by n.requested_at desc limit 1) l on true
  where i.facility_id = p_facility_id
    -- Un avoir se fait toujours ; une facture, si elle a été réglée depuis l'activation (même établie avant).
    and (k.kind = 'FA' or l.id is not null
         or greatest(i.issued_at, (select max(p.paid_at) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.invoice_id = i.id and a.status = 'ACTIVE'),
                     (select max(w.decided_at) from public.invoice_waivers w where w.invoice_id = i.id and w.status = 'GRANTED')) >= v_since)
    and coalesce(app.normalization_status(l), 'TO_DO') <> 'NORMALIZED'
    -- Annulée avant d'être normalisée : rien à faire, sauf si une réponse s'est perdue.
    and case when i.status = 'CANCELLED' then k.kind = 'FA' or app.normalization_status(l) in ('PENDING', 'TO_CHECK') else i.status = 'PAID' end
    and i.total_amount > (select coalesce(sum(w.amount), 0) from public.invoice_waivers w where w.invoice_id = i.id and w.status = 'GRANTED')
    and not exists (select 1 from public.refunds r where r.invoice_id = i.id and r.status = 'ORDERED' and k.kind = 'FV')
  order by coalesce(app.normalization_status(l), '') = 'TO_CHECK' desc, i.issued_at
  limit 200;
end;
$$;
comment on function public.normalizations_to_do is 'Factures réglées à normaliser, avoirs à faire et réponses à vérifier (payment.view).';

create or replace function public.set_fiscal_settings(p_tax_id text, p_environment text, p_is_enabled boolean)
returns public.fiscal_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_tax_id text := regexp_replace(coalesce(p_tax_id, ''), '\s', '', 'g');
  v_row    public.fiscal_settings;
begin
  if auth.uid() is null or not app.has_org_permission('accounting.close') then
    raise exception 'Vous n''avez pas le droit de régler la normalisation des factures.' using errcode = '42501';
  end if;
  if p_environment is null or p_environment not in ('TEST', 'PRODUCTION') or p_is_enabled is null then
    raise exception 'Choisissez l''essai ou le réel.' using errcode = '22023';
  end if;
  if (p_is_enabled or v_tax_id <> '') and v_tax_id !~ '^\d{13}$' then
    raise exception 'Le numéro IFU a 13 chiffres.' using errcode = '22023';
  end if;
  if p_is_enabled and not exists (select 1 from public.accounting_settings s where s.organization_id = v_org and s.tax_regime is not null) then
    raise exception 'Choisissez d''abord le régime fiscal dans la comptabilité.' using errcode = '22023';
  end if;
  update public.organizations o set tax_id = nullif(v_tax_id, '') where o.id = v_org and o.tax_id is distinct from nullif(v_tax_id, '');
  insert into public.fiscal_settings as f (organization_id, is_enabled, environment, test_since, production_since)
  values (v_org, p_is_enabled, p_environment, case when p_is_enabled and p_environment = 'TEST' then now() end, case when p_is_enabled and p_environment = 'PRODUCTION' then now() end)
  on conflict (organization_id) do update
    set is_enabled = excluded.is_enabled, environment = excluded.environment,
        -- Ni une pause ni un passage par l'essai ne font oublier les factures en retard.
        test_since = coalesce(f.test_since, excluded.test_since), production_since = coalesce(f.production_since, excluded.production_since)
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_fiscal_settings is 'IFU, environnement et activation de la normalisation des factures (accounting.close).';

revoke all on function app.normalization_status(public.invoice_normalizations), app.normalization_request(public.invoices) from public;
revoke all on function public.request_invoice_normalization(uuid), public.record_normalization_uid(uuid, text),
  public.complete_invoice_normalization(uuid, text, jsonb, text), public.resolve_invoice_normalization(uuid, text), public.invoice_normalization(uuid),
  public.normalizations_to_do(uuid), public.set_fiscal_settings(text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.request_invoice_normalization(uuid), public.resolve_invoice_normalization(uuid, text), public.invoice_normalization(uuid),
  public.normalizations_to_do(uuid), public.set_fiscal_settings(text, text, boolean) to authenticated;
grant execute on function public.record_normalization_uid(uuid, text), public.complete_invoice_normalization(uuid, text, jsonb, text) to service_role;
