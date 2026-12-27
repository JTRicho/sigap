-- Registre n°102 (décisions de Richo du 27/12) : tout article remis pour un patient est facturé, au
-- prix fixé par les Finances ; pour un accouchement ou une intervention, les articles s'ajoutent au
-- prix de l'acte. Choix provisoires : le patient paie avant la remise, sauf urgence, intervention,
-- accouchement ou patient hospitalisé (facture après) ; un produit sans prix n'est pas facturé.
--
-- 1. Prix : chaque produit de la pharmacie peut recevoir un acte du catalogue, catégorie « Articles
--    de soins » (SUPPLIES), créé et chiffré par les Finances (billing.manage_prices).
-- 2. Caisse : « Articles de soins à encaisser » liste les demandes à la pharmacie faites pour un
--    patient ; bill_care_supplies en fait une facture à part, une ligne par article, payée en une
--    fois. Une facture annulée rend ses articles de nouveau « à encaisser ».
-- 3. Remise : un article chiffré d'une demande normale ne se remet qu'une fois payé.

-- -----------------------------------------------------------------------------
-- 1. Catégorie « Articles de soins » et prix des produits
-- -----------------------------------------------------------------------------
create or replace function app.service_categories()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['CONSULTATION', 'NURSING', 'PROCEDURE', 'SURGERY', 'MATERNITY',
               'LABORATORY', 'IMAGING', 'HOSPITALIZATION', 'SUPPLIES', 'OTHER']
$$;

alter table public.service_catalog drop constraint service_catalog_category_check;
alter table public.service_catalog
  add constraint service_catalog_category_check check (category = any (app.service_categories()));

alter table public.pharmacy_products add column service_catalog_id uuid;
comment on column public.pharmacy_products.service_catalog_id is
  'Acte du catalogue des prix (catégorie SUPPLIES) qui facture ce produit au patient ; vide : pas encore de prix.';
alter table public.pharmacy_products
  add constraint pharmacy_products_service_catalog
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id),
  add constraint pharmacy_products_service_catalog_unique unique (service_catalog_id);

-- L'acte d'un produit reste dans la catégorie « Articles de soins ».
create or replace function app.guard_supplies_catalog_item()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category <> 'SUPPLIES'
     and exists (select 1 from public.pharmacy_products p where p.service_catalog_id = new.id) then
    raise exception 'Cet acte facture un produit de la pharmacie : il reste dans la catégorie « Articles de soins ».'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_supplies_catalog_item() from public;
create trigger guard_supplies before update of category on public.service_catalog
  for each row execute function app.guard_supplies_catalog_item();

-- Le lien produit → acte ne change que par set_pharmacy_product_price.
create or replace function app.guard_product_catalog_link()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.service_catalog_id is distinct from old.service_catalog_id
     and current_setting('sigap.pharmacy_product_price', true) is distinct from old.id::text then
    raise exception 'Le prix d''un produit se fixe dans « Prix des articles de soins » (Finances).' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_product_catalog_link() from public;
create trigger guard_catalog_link before update of service_catalog_id on public.pharmacy_products
  for each row execute function app.guard_product_catalog_link();

-- Code d'acte d'un produit : ART- et le code du produit, unique dans l'organisation.
create or replace function app.supplies_catalog_code(p_org uuid, p_product_code text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_base text := left('ART-' || regexp_replace(upper(p_product_code), '[^A-Z0-9_-]', '-', 'g'), 30);
  v_code text := v_base;
  n      int  := 1;
begin
  while exists (select 1 from public.service_catalog c where c.organization_id = p_org and c.code = v_code) loop
    n := n + 1;
    v_code := left(v_base, 30 - length(n::text) - 1) || '-' || n;
  end loop;
  return v_code;
end;
$$;
revoke all on function app.supplies_catalog_code(uuid, text) from public;

create or replace function public.pharmacy_product_prices()
returns table (
  product_id        uuid,
  code              text,
  name              text,
  category          text,
  dispensing_unit   text,
  status            text,
  service_id        uuid,
  service_code      text,
  unit_price        integer,
  insured_price     integer,
  price_updated_at  timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or not (app.has_org_permission('billing.manage_prices') or app.has_permission('billing.create')) then
    raise exception 'Vous n''avez pas le droit de voir le prix des articles de soins.' using errcode = '42501';
  end if;
  return query
  select p.id, p.code::text, p.name::text, p.category::text, p.dispensing_unit::text, p.status::text,
         c.id, c.code::text, c.unit_price, c.insured_price, c.updated_at
  from public.pharmacy_products p
  left join public.service_catalog c on c.id = p.service_catalog_id
  where p.organization_id = v_org
  order by p.name, p.code;
end;
$$;
comment on function public.pharmacy_product_prices is
  'Produits de la pharmacie et leur prix au patient (billing.manage_prices, ou billing.create pour la caisse).';

create or replace function public.set_pharmacy_product_price(
  p_product_id          uuid,
  p_unit_price          integer,
  p_insured_price       integer     default null,
  p_expected_updated_at timestamptz default null
)
returns public.service_catalog
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_product public.pharmacy_products;
  v_item    public.service_catalog;
begin
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de fixer le prix des articles de soins.' using errcode = '42501';
  end if;
  if p_unit_price is null or p_unit_price not between 0 and 100000000 then
    raise exception 'Prix non assuré invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  if p_insured_price is not null and p_insured_price not between 0 and 100000000 then
    raise exception 'Prix assuré invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  select p.* into v_product from public.pharmacy_products p
  where p.id = p_product_id and p.organization_id = v_org
  for update;
  if not found then
    raise exception 'Ce produit est introuvable.' using errcode = 'P0002';
  end if;

  if v_product.service_catalog_id is null then
    insert into public.service_catalog (organization_id, code, name, category, unit_price, insured_price, tax_rate, is_active)
    values (v_org, app.supplies_catalog_code(v_org, v_product.code), left(v_product.name, 150), 'SUPPLIES',
            p_unit_price, coalesce(p_insured_price, p_unit_price), 0, true)
    returning * into v_item;
    perform set_config('sigap.pharmacy_product_price', v_product.id::text, true);
    update public.pharmacy_products set service_catalog_id = v_item.id where id = v_product.id;
    perform set_config('sigap.pharmacy_product_price', '', true);
  else
    select c.* into v_item from public.service_catalog c where c.id = v_product.service_catalog_id for update;
    if p_expected_updated_at is null or v_item.updated_at <> p_expected_updated_at then
      raise exception 'Ce prix a été modifié entre-temps. Rechargez la liste.' using errcode = '40001';
    end if;
    update public.service_catalog
       set unit_price = p_unit_price, insured_price = coalesce(p_insured_price, p_unit_price),
           name = left(v_product.name, 150), is_active = true
     where id = v_item.id
    returning * into v_item;
  end if;
  perform app.emit_event('catalog.saved', 'service_catalog', v_item.id, null,
                         jsonb_build_object('pharmacy_product_id', v_product.id), v_org);
  return v_item;
end;
$$;
comment on function public.set_pharmacy_product_price is
  'Les Finances fixent le prix d''un produit de la pharmacie facturé au patient (billing.manage_prices).';

-- -----------------------------------------------------------------------------
-- 2. Articles facturés
-- -----------------------------------------------------------------------------
create table public.invoice_care_supplies (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        not null,
  invoice_id      uuid        not null,
  request_item_id uuid        not null references public.pharmacy_request_items (id),
  quantity        integer     not null check (quantity > 0),
  -- Vrai : la facture a été annulée, l'article est de nouveau à encaisser.
  released        boolean     not null default false,
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  constraint invoice_care_supplies_invoice foreign key (invoice_id, facility_id) references public.invoices (id, facility_id),
  constraint invoice_care_supplies_once unique (invoice_id, request_item_id)
);
comment on table public.invoice_care_supplies is
  'Articles d''une demande à la pharmacie portés sur une facture (registre n°102) ; une facture annulée les rend.';
create index invoice_care_supplies_item_idx on public.invoice_care_supplies (request_item_id) where not released;

create trigger set_created_by before insert on public.invoice_care_supplies
  for each row execute function app.set_created_by();
create trigger audit after insert or update or delete on public.invoice_care_supplies
  for each row execute function app.audit_row('billing');

alter table public.invoice_care_supplies enable row level security;
create policy invoice_care_supplies_select on public.invoice_care_supplies
  for select to authenticated
  using (app.has_permission('billing.view', facility_id) or app.has_permission('billing.create', facility_id));
revoke all on public.invoice_care_supplies from anon, authenticated;
grant select on public.invoice_care_supplies to authenticated;

-- Facture annulée : ses articles redeviennent à encaisser.
create or replace function app.release_care_supplies()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.invoice_care_supplies set released = true where invoice_id = new.id and not released;
  return new;
end;
$$;
revoke all on function app.release_care_supplies() from public;
create trigger release_care_supplies after update of status on public.invoices
  for each row when (new.status = 'CANCELLED' and old.status <> 'CANCELLED')
  execute function app.release_care_supplies();

create or replace function app.billing_care_supplies_request_id()
returns uuid
language sql
stable
set search_path = ''
as $$ select nullif(current_setting('sigap.billing_care_supplies_request', true), '')::uuid $$;

create or replace function app.billing_without_encounter()
returns boolean
language sql
stable
set search_path = ''
as $$
  select num_nonnulls(app.billing_surgery_id(), app.billing_delivery_id(), app.billing_lab_order_id(),
                      app.billing_admission_id(), app.billing_imaging_order_id(),
                      app.billing_care_supplies_request_id()) > 0
$$;

-- Une ligne « Articles de soins » ne se saisit pas à la main : elle vient d'une demande à la pharmacie.
create or replace function app.check_supplies_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_request uuid := app.billing_care_supplies_request_id();
begin
  if not exists (select 1 from public.pharmacy_products p where p.service_catalog_id = new.service_id) then
    return new;
  end if;
  if v_request is null then
    raise exception 'Un article de soins se facture depuis la demande à la pharmacie (liste « Articles de soins à encaisser »).'
      using errcode = '22023';
  end if;
  if not exists (select 1 from public.pharmacy_request_items i join public.pharmacy_products p on p.id = i.product_id
                 where i.request_id = v_request and p.service_catalog_id = new.service_id) then
    raise exception 'Cet article ne fait pas partie de la demande facturée.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_supplies_invoice_line() from public;
create trigger check_supplies_line before insert or update of service_id on public.invoice_items
  for each row execute function app.check_supplies_invoice_line();

-- Quantité d'une ligne encore à facturer : autorisée (ou servie, si la demande est close), moins les
-- articles rapportés à la pharmacie (non utilisés), moins ce qui est déjà facturé.
create or replace function app.care_supplies_to_bill_quantity(p_item public.pharmacy_request_items, p_status text)
returns integer
language sql
stable
set search_path = ''
as $$
  select greatest(0,
           (case when p_status = 'CLOSED' then p_item.quantity_served
                 else greatest(p_item.quantity_authorized, p_item.quantity_served) end)
           - coalesce((select sum(t.quantity) from public.pharmacy_returns t where t.request_item_id = p_item.id), 0)
           - coalesce((select sum(s.quantity) from public.invoice_care_supplies s
                       where s.request_item_id = p_item.id and not s.released), 0))::integer
$$;
revoke all on function app.care_supplies_to_bill_quantity(public.pharmacy_request_items, text) from public;

-- Un prix ne vaut que pour les demandes faites après qu'il a été fixé (pas de facturation après coup
-- des anciennes demandes) ; un prix à 0 F ne se facture pas.
create or replace function app.supplies_price_applies(p_item public.service_catalog, p_requested_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$ select p_item.is_active and p_item.unit_price > 0 and p_item.created_at <= p_requested_at $$;
revoke all on function app.supplies_price_applies(public.service_catalog, timestamptz) from public;

create or replace function app.can_bill_supplies(p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_facility_id in (select app.current_facility_ids()) and app.has_permission('billing.create', p_facility_id)
$$;
revoke all on function app.can_bill_supplies(uuid) from public;

create or replace function public.care_supplies_to_bill(p_facility_id uuid)
returns table (
  request_id     uuid,
  request_number text,
  requested_at   timestamptz,
  priority       text,
  reason         text,
  patient_id     uuid,
  patient_number text,
  patient_name   text,
  item_count     integer,
  priced_total   integer,
  unpriced_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.can_bill_supplies(p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''encaisser dans cet établissement.' using errcode = '42501';
  end if;
  return query
  with lines as (
    select r.id as rid, p.service_catalog_id as sid, c.unit_price, app.care_supplies_to_bill_quantity(i, r.status) as qty
    from public.pharmacy_requests r
    join public.pharmacy_request_items i on i.request_id = r.id
    join public.pharmacy_products p on p.id = i.product_id
    left join public.service_catalog c on c.id = p.service_catalog_id and app.supplies_price_applies(c, r.requested_at)
    where r.facility_id = p_facility_id and r.patient_id is not null
      and r.status in ('APPROVED', 'PARTIALLY_SERVED', 'SERVED', 'CLOSED')
  )
  select r.id, r.request_number::text, r.requested_at, r.priority::text, r.reason::text, pt.id, pt.patient_number::text,
         upper(pt.last_name) || ' ' || pt.first_name,
         count(*) filter (where l.qty > 0)::integer,
         coalesce(sum(l.qty * l.unit_price) filter (where l.qty > 0 and l.unit_price is not null), 0)::integer,
         count(*) filter (where l.qty > 0 and l.unit_price is null)::integer
  from lines l
  join public.pharmacy_requests r on r.id = l.rid
  join public.patients pt on pt.id = r.patient_id
  group by r.id, pt.id
  having count(*) filter (where l.qty > 0 and l.unit_price is not null) > 0
  order by (r.priority = 'URGENT') desc, r.requested_at;
end;
$$;
comment on function public.care_supplies_to_bill is
  'Demandes à la pharmacie faites pour un patient dont des articles chiffrés restent à encaisser (billing.create).';

create or replace function public.care_supplies_bill_lines(p_request_id uuid)
returns table (
  request_item_id uuid,
  product_id      uuid,
  product_name    text,
  dispensing_unit text,
  quantity        integer,
  service_id      uuid,
  unit_price      integer,
  insured_price   integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.pharmacy_requests;
begin
  select r.* into v_row from public.pharmacy_requests r
  where r.id = p_request_id and r.organization_id = app.current_organization_id();
  if not found or not app.can_bill_supplies(v_row.facility_id) then
    raise exception 'Cette demande est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select i.id, p.id, p.name::text, p.dispensing_unit::text, app.care_supplies_to_bill_quantity(i, v_row.status),
         c.id, c.unit_price, c.insured_price
  from public.pharmacy_request_items i
  join public.pharmacy_products p on p.id = i.product_id
  left join public.service_catalog c on c.id = p.service_catalog_id and app.supplies_price_applies(c, v_row.requested_at)
  where i.request_id = v_row.id and v_row.patient_id is not null
    and v_row.status in ('APPROVED', 'PARTIALLY_SERVED', 'SERVED', 'CLOSED')
    and app.care_supplies_to_bill_quantity(i, v_row.status) > 0
  order by i.line_no;
end;
$$;
comment on function public.care_supplies_bill_lines is
  'Articles d''une demande encore à encaisser, avec leur prix (vide : pas de prix, non facturé) (billing.create).';

create or replace function public.bill_care_supplies(
  p_pharmacy_request_id     uuid,
  p_payment_method_id       uuid,
  p_amount_received         integer default null,
  p_reference               text    default null,
  p_expected_total          integer default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.pharmacy_requests;
  v_items  jsonb;
  v_lines  jsonb;
  v_result jsonb;
begin
  select r.* into v_row from public.pharmacy_requests r
  where r.id = p_pharmacy_request_id and r.organization_id = app.current_organization_id()
  for update;
  if not found or not app.can_bill_supplies(v_row.facility_id) then
    raise exception 'Cette demande est introuvable.' using errcode = 'P0002';
  end if;
  -- Rejeu : la facture de cette demande existe déjà. Un identifiant déjà servi pour une autre facture
  -- est refusé (sinon les articles seraient notés payés sans paiement).
  if p_request_id is not null and exists (select 1 from public.invoices i
                                          where i.organization_id = v_row.organization_id and i.request_id = p_request_id) then
    if not exists (select 1 from public.invoices i
                   join public.invoice_care_supplies s on s.invoice_id = i.id
                   join public.pharmacy_request_items ri on ri.id = s.request_item_id
                   where i.organization_id = v_row.organization_id and i.request_id = p_request_id
                     and ri.request_id = v_row.id) then
      raise exception 'Cet encaissement a déjà servi pour une autre facture. Rechargez la page.' using errcode = '22023';
    end if;
    return public.create_invoice_and_pay(p_patient_id => v_row.patient_id, p_facility_id => v_row.facility_id,
                                         p_items => '[]'::jsonb, p_payment_method_id => p_payment_method_id,
                                         p_request_id => p_request_id)
           || jsonb_build_object('pharmacy_request_id', v_row.id);
  end if;
  if v_row.patient_id is null or v_row.status not in ('APPROVED', 'PARTIALLY_SERVED', 'SERVED', 'CLOSED') then
    raise exception 'Cette demande n''a rien à encaisser (pas de patient, ou pas encore validée par le pharmacien).'
      using errcode = '22023';
  end if;

  select jsonb_agg(jsonb_build_object('request_item_id', l.request_item_id, 'service_id', l.service_id,
                                      'quantity', l.quantity, 'name', l.product_name) order by l.product_name)
    into v_lines
  from public.care_supplies_bill_lines(v_row.id) l
  where l.service_id is not null;
  if v_lines is null then
    raise exception 'Aucun article chiffré à encaisser sur cette demande.' using errcode = '22023';
  end if;
  -- Une ligne de facture compte 100 unités au plus : une quantité plus grande est répartie sur plusieurs lignes.
  select jsonb_agg(jsonb_build_object('service_id', e -> 'service_id',
                                      'quantity', least(100, (e ->> 'quantity')::int - 100 * k)))
    into v_items
  from jsonb_array_elements(v_lines) e
  cross join lateral generate_series(0, ((e ->> 'quantity')::int - 1) / 100) k;

  perform set_config('sigap.billing_care_supplies_request', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => v_items,
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_care_supplies_request', '', true);

  insert into public.invoice_care_supplies (organization_id, facility_id, invoice_id, request_item_id, quantity)
  select v_row.organization_id, v_row.facility_id, (v_result ->> 'invoice_id')::uuid,
         (e ->> 'request_item_id')::uuid, (e ->> 'quantity')::int
  from jsonb_array_elements(v_lines) e
  on conflict (invoice_id, request_item_id) do nothing;
  perform app.emit_event('pharmacy.care_supplies_billed', 'pharmacy_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('invoice_id', v_result ->> 'invoice_id'));
  return v_result || jsonb_build_object('pharmacy_request_id', v_row.id);
end;
$$;
comment on function public.bill_care_supplies is
  'Encaisse les articles chiffrés d''une demande à la pharmacie faite pour un patient : facture à part, une ligne par article (billing.create + payment.create).';

-- -----------------------------------------------------------------------------
-- 3. Remise : un article chiffré se paie avant, sauf urgence, intervention, accouchement ou séjour
-- -----------------------------------------------------------------------------
create or replace function app.guard_unpaid_care_supplies()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_req     public.pharmacy_requests;
  v_paid    integer;
  v_product text;
begin
  if new.quantity_served <= old.quantity_served then
    return new;
  end if;
  select r.* into v_req from public.pharmacy_requests r where r.id = new.request_id;
  if v_req.patient_id is null or v_req.priority = 'URGENT' or v_req.surgery_id is not null or v_req.delivery_id is not null
     or not exists (select 1 from public.pharmacy_products p join public.service_catalog c on c.id = p.service_catalog_id
                    where p.id = new.product_id and app.supplies_price_applies(c, v_req.requested_at))
     or exists (select 1 from public.admissions a
                where a.patient_id = v_req.patient_id and a.facility_id = v_req.facility_id
                  and a.status in ('ADMITTED', 'DISCHARGE_ORDERED'))
     or exists (select 1 from public.emergency_visits v
                where v.patient_id = v_req.patient_id and v.facility_id = v_req.facility_id
                  and v.status in ('WAITING', 'IN_CARE')) then
    return new;
  end if;
  select coalesce(sum(s.quantity), 0) into v_paid
  from public.invoice_care_supplies s join public.invoices i on i.id = s.invoice_id
  where s.request_item_id = new.id and not s.released and i.status = 'PAID';
  if v_paid < new.quantity_served then
    select p.name into v_product from public.pharmacy_products p where p.id = new.product_id;
    raise exception '% : % sur % payés. Envoyez le patient à la caisse avant la remise. Si c''est une urgence, demandez au service de refaire la demande en urgent.',
      v_product, v_paid, new.quantity_served using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_unpaid_care_supplies() from public;
create trigger guard_unpaid before update of quantity_served on public.pharmacy_request_items
  for each row execute function app.guard_unpaid_care_supplies();

-- Une demande dont des articles payés n'ont pas été remis ne s'annule ni ne se clôt : le directeur
-- financier annule d'abord la facture (remboursement, registre n°2 et 23) ; la caisse refacture ensuite
-- ce qui a été remis.
create or replace function app.guard_paid_care_supplies()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_invoices text;
begin
  if new.status not in ('CANCELLED', 'CLOSED') or new.status = old.status then
    return new;
  end if;
  select string_agg(distinct x.numbers, ', ') into v_invoices
  from (select string_agg(distinct i.invoice_number::text, ', ') as numbers
        from public.pharmacy_request_items ri
        join public.invoice_care_supplies s on s.request_item_id = ri.id and not s.released
        join public.invoices i on i.id = s.invoice_id and i.status <> 'CANCELLED'
        where ri.request_id = new.id
        group by ri.id, ri.quantity_served
        having sum(s.quantity) > (case when new.status = 'CANCELLED' then 0 else ri.quantity_served end)
                 - coalesce((select sum(t.quantity) from public.pharmacy_returns t where t.request_item_id = ri.id), 0)) x;
  if v_invoices is not null then
    raise exception 'Des articles de cette demande ont été payés mais pas remis (facture %). Le directeur financier doit d''abord annuler la facture pour rembourser le patient.',
      v_invoices using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_paid_care_supplies() from public;
create trigger guard_paid_supplies before update of status on public.pharmacy_requests
  for each row execute function app.guard_paid_care_supplies();

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.pharmacy_product_prices()',
    'public.set_pharmacy_product_price(uuid, integer, integer, timestamptz)',
    'public.care_supplies_to_bill(uuid)',
    'public.care_supplies_bill_lines(uuid)',
    'public.bill_care_supplies(uuid, uuid, integer, text, integer, uuid, integer)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
revoke all on function app.billing_care_supplies_request_id() from public;
grant execute on function app.billing_care_supplies_request_id() to authenticated;
