-- =============================================================================
-- Achats et fournisseurs (4e tranche) : factures des fournisseurs (FF), jusqu'au « bon à payer ».
--   * Le comptable recopie la facture ; elle porte UN bon de commande, ou aucun (eau, électricité, loyer).
--   * La base la compare à la commande, aux réceptions et aux autres factures : les écarts se
--     CALCULENT, ils ne sont jamais saisis. Un écart n'interdit pas l'accord, il oblige à l'expliquer.
--   * Le directeur financier donne le « bon à payer », jamais sur une facture qu'il a saisie. Le
--     directeur s'engage aussi à partir du seuil des achats quand la facture n'a pas de commande
--     ou dépasse la sienne : sans commande, personne d'autre n'aurait validé la dépense. Un accord de la
--     direction une fois attendu le reste jusqu'au bout.
--   * Une facture ne se modifie pas : elle s'annule et se ressaisit. Le paiement viendra avec la
--     comptabilité ; l'AIB (acompte sur impôt) est recopié tel qu'il figure sur la facture.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('purchasing.record_invoice',  'purchasing', 'record_invoice',  'Saisir les factures des fournisseurs'),
  ('purchasing.approve_invoice', 'purchasing', 'approve_invoice', 'Donner le « bon à payer » d''une facture de fournisseur');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values ('COMPTABLE', 'purchasing.record_invoice'), ('DIRECTEUR_FINANCIER', 'purchasing.approve_invoice')) as v (role_code, perm)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.perm;

-- Une facture et sa commande : même établissement, même fournisseur.
alter table public.purchase_orders
  add constraint purchase_orders_same_supplier unique (id, facility_id, supplier_id);

create table public.supplier_invoices (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid          not null references public.organizations (id),
  facility_id         uuid          not null,
  invoice_number      varchar(30)   not null,
  supplier_id         uuid          not null,
  supplier_name       varchar(150)  not null,
  -- Numéro écrit par le fournisseur, et sa forme réduite aux lettres et chiffres (doublons).
  supplier_reference  varchar(50)   not null,
  reference_key       varchar(50)   not null generated always as (regexp_replace(upper(supplier_reference), '[^A-Z0-9]', '', 'g')) stored,
  invoice_date        date          not null,
  due_date            date          not null,
  purchase_order_id   uuid,
  subject             varchar(200),
  notes               varchar(500),
  subtotal            numeric(18,2) not null check (subtotal > 0),
  tax_amount          numeric(18,2) not null check (tax_amount >= 0),
  delivery_fee        numeric(18,2) not null default 0 check (delivery_fee >= 0),
  -- Acompte sur impôt ajouté par le fournisseur au bas de sa facture.
  aib_amount          numeric(18,2) not null default 0 check (aib_amount >= 0),
  -- Remise en bas de facture, ou acompte déjà facturé : taxes comprises, à retirer du total.
  deduction           numeric(18,2) not null default 0 check (deduction >= 0),
  -- Quelques francs entre le total imprimé et la somme des lignes (arrondi de la TVA).
  rounding            numeric(18,2) not null default 0 check (rounding between -10 and 10),
  total_amount        numeric(18,2) not null check (total_amount > 0),
  -- Seuil des achats le jour de la saisie : un réglage ultérieur ne change pas qui doit s'engager.
  approval_threshold  numeric(18,2) not null,
  -- TO_APPROVE attend le bon à payer ; APPROVED bon à payer donné ; REFUSED refusée, à revoir avec le
  -- fournisseur ; CANCELLED mal saisie.
  -- Facture refusée ou annulée que celle-ci corrige.
  replaces_id         uuid,
  -- L'accord de la direction était attendu à la première décision : il le reste, même si une autre
  -- facture est annulée entre-temps.
  direction_required  boolean       not null default false,
  status              varchar(20)   not null default 'TO_APPROVE' check (status in ('TO_APPROVE', 'APPROVED', 'REFUSED', 'CANCELLED')),
  recorded_by         uuid          not null references public.profiles (id),
  recorded_at         timestamptz   not null default clock_timestamp(),
  finance_by          uuid          references public.profiles (id),
  finance_at          timestamptz,
  finance_note        varchar(300),
  direction_by        uuid          references public.profiles (id),
  direction_at        timestamptz,
  direction_note      varchar(300),
  approved_at         timestamptz,
  -- Écarts connus de ceux qui ont décidé, tels qu'ils étaient ce jour-là.
  decision_issues     jsonb,
  ended_at            timestamptz,
  ended_by            uuid          references public.profiles (id),
  end_reason          varchar(300),
  submission_id       uuid,
  -- Empreinte de la saisie : le même envoi répété doit porter le même contenu.
  submission_hash     varchar(32),
  created_at          timestamptz   not null default now(),
  created_by          uuid          default auth.uid(),
  updated_at          timestamptz   not null default now(),
  updated_by          uuid,
  constraint supplier_invoices_number_unique unique (organization_id, invoice_number),
  constraint supplier_invoices_submission_unique unique (organization_id, submission_id),
  constraint supplier_invoices_same_facility unique (id, facility_id),
  constraint supplier_invoices_reference check (reference_key <> ''),
  constraint supplier_invoices_object check (purchase_order_id is not null or btrim(coalesce(subject, '')) <> ''),
  constraint supplier_invoices_due check (due_date >= invoice_date),
  constraint supplier_invoices_total check (total_amount = subtotal + tax_amount + delivery_fee + aib_amount - deduction + rounding),
  constraint supplier_invoices_finance check (num_nonnulls(finance_by, finance_at) in (0, 2)),
  constraint supplier_invoices_direction check (num_nonnulls(direction_by, direction_at) in (0, 2)),
  -- Jamais par celui qui a saisi, ni deux fois par la même personne.
  constraint supplier_invoices_two_people
    check (finance_by <> recorded_by and direction_by <> recorded_by and finance_by <> direction_by),
  constraint supplier_invoices_approved
    check ((approved_at is not null) or status <> 'APPROVED'),
  constraint supplier_invoices_approved_by_finance check (approved_at is null or finance_by is not null),
  constraint supplier_invoices_ended
    check ((status in ('REFUSED', 'CANCELLED')) = (num_nonnulls(ended_at, ended_by, end_reason) = 3)
           and num_nonnulls(ended_at, ended_by, end_reason) in (0, 3)),
  constraint supplier_invoices_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint supplier_invoices_supplier_same_org
    foreign key (supplier_id, organization_id) references public.pharmacy_suppliers (id, organization_id),
  constraint supplier_invoices_replaces
    foreign key (replaces_id, facility_id) references public.supplier_invoices (id, facility_id),
  constraint supplier_invoices_order
    foreign key (purchase_order_id, facility_id, supplier_id) references public.purchase_orders (id, facility_id, supplier_id)
);
comment on table public.supplier_invoices is
  'Factures reçues des fournisseurs (FF), avec ou sans bon de commande, jusqu''au « bon à payer » ; jamais modifiées.';
-- La même facture ne se saisit pas deux fois (un fournisseur peut recommencer sa numérotation chaque année).
create unique index supplier_invoices_one_active on public.supplier_invoices
  (organization_id, supplier_id, reference_key, (extract(year from invoice_date)))
  where status in ('TO_APPROVE', 'APPROVED');
create index supplier_invoices_facility_idx on public.supplier_invoices (facility_id, status, due_date);
create index supplier_invoices_date_idx on public.supplier_invoices (facility_id, invoice_date desc);
create index supplier_invoices_order_idx on public.supplier_invoices (purchase_order_id);
create index supplier_invoices_replaces_idx on public.supplier_invoices (replaces_id);
create index supplier_invoices_supplier_idx on public.supplier_invoices (supplier_id, invoice_date desc);

create table public.supplier_invoice_items (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid          not null references public.organizations (id),
  facility_id            uuid          not null,
  supplier_invoice_id    uuid          not null,
  line_number            integer       not null check (line_number >= 1),
  -- Ligne de la commande facturée ; vide : pas dans la commande, ou facture sans commande.
  purchase_order_item_id uuid          references public.purchase_order_items (id),
  description            varchar(200)  not null,
  unit_label             varchar(30),
  quantity               integer       not null check (quantity between 1 and 1000000),
  -- Tel qu'il est imprimé : hors taxes, ou taxes comprises. Au centime : un prix taxes comprises
  -- ramené hors taxes tombe rarement juste.
  unit_price             numeric(18,2) not null check (unit_price > 0 and unit_price <= 100000000000),
  price_includes_tax     boolean       not null default false,
  tax_rate               numeric(5,2)  not null default 0 check (tax_rate between 0 and 100),
  line_subtotal          numeric(18,2) not null generated always as (
    round(quantity * unit_price) - case when price_includes_tax then round(round(quantity * unit_price) * tax_rate / (100 + tax_rate)) else 0 end) stored,
  line_tax               numeric(18,2) not null generated always as (
    round(round(quantity * unit_price) * tax_rate / case when price_includes_tax then 100 + tax_rate else 100 end)) stored,
  created_at             timestamptz   not null default now(),
  constraint supplier_invoice_items_line_unique unique (supplier_invoice_id, line_number),
  constraint supplier_invoice_items_order_item_unique unique (supplier_invoice_id, purchase_order_item_id),
  constraint supplier_invoice_items_invoice
    foreign key (supplier_invoice_id, facility_id) references public.supplier_invoices (id, facility_id),
  constraint supplier_invoice_items_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.supplier_invoice_items is 'Lignes d''une facture de fournisseur, prix tel qu''imprimé (hors taxes ou taxes comprises) et TVA ligne par ligne.';
create index supplier_invoice_items_order_item_idx on public.supplier_invoice_items (purchase_order_item_id);

create trigger assign_number before insert on public.supplier_invoices
  for each row execute function app.assign_document_number('SUPPLIER_INVOICE', 'invoice_number');

-- Rien ne s'efface ; une facture ne change que par une décision ou une annulation.
create or replace function app.guard_supplier_invoice()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['status', 'finance_by', 'finance_at', 'finance_note', 'direction_by', 'direction_at', 'direction_note',
                         'approved_at', 'decision_issues', 'direction_required', 'ended_at', 'ended_by', 'end_reason', 'updated_at', 'updated_by',
                         -- Calculée après ce déclencheur : elle suit supplier_reference, qui ne change pas.
                         'reference_key'];
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Les factures des fournisseurs ne s''effacent pas : annulez avec un motif.' using errcode = '22023';
  end if;
  if tg_table_name = 'supplier_invoice_items' then
    raise exception 'Une ligne de facture ne se modifie pas : annulez la facture puis saisissez-la de nouveau.' using errcode = '22023';
  end if;
  if old.status in ('REFUSED', 'CANCELLED')
     or (old.status = 'APPROVED' and new.status <> 'CANCELLED')
     or (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
    raise exception 'Une facture enregistrée ne se modifie pas : annulez-la puis saisissez-la de nouveau.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_supplier_invoice() from public;

do $$
declare
  t text;
begin
  foreach t in array array['supplier_invoices', 'supplier_invoice_items'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''purchasing'')', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_supplier_invoice()', t);
    execute format('create trigger guard_change before update or delete on public.%I
                      for each row execute function app.guard_supplier_invoice()', t);
  end loop;
end;
$$;
create trigger set_updated_at before update on public.supplier_invoices
  for each row execute function app.set_updated_at();
create trigger set_created_by before insert on public.supplier_invoices
  for each row execute function app.set_created_by();

-- Lecture : purchasing.view sur l'établissement (ni le simple demandeur, ni l'accueil).
alter table public.supplier_invoices enable row level security;
alter table public.supplier_invoice_items enable row level security;
create policy supplier_invoices_select on public.supplier_invoices
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('purchasing.view', facility_id));
create policy supplier_invoice_items_select on public.supplier_invoice_items
  for select to authenticated
  using (exists (select 1 from public.supplier_invoices i where i.id = supplier_invoice_items.supplier_invoice_id));
revoke all on public.supplier_invoices, public.supplier_invoice_items from anon, authenticated;
grant select on public.supplier_invoices, public.supplier_invoice_items to authenticated;

-- -----------------------------------------------------------------------------
-- Contrôle de la facture
-- -----------------------------------------------------------------------------
-- Factures de la même commande qui passent AVANT celle-ci : celles qui ont déjà le bon à payer et,
-- tant qu'elle l'attend, celles saisies plus tôt. Le dépassement se voit donc sur la facture de trop.
create or replace function app.supplier_invoices_before(p_invoice public.supplier_invoices)
returns setof public.supplier_invoices
language sql
stable
set search_path = ''
as $$
  select x.* from public.supplier_invoices x
  where x.purchase_order_id = p_invoice.purchase_order_id and x.id <> p_invoice.id
    and case when p_invoice.approved_at is not null then x.status = 'APPROVED' and x.approved_at < p_invoice.approved_at
             else x.status = 'APPROVED' or (x.status = 'TO_APPROVE' and x.recorded_at < p_invoice.recorded_at) end
$$;
revoke all on function app.supplier_invoices_before(public.supplier_invoices) from public;

-- Commandes parties chez le fournisseur et pas encore entièrement facturées. delivered : des articles
-- reçus attendent leur facture ; sinon rien n'est encore livré (facture arrivée avant, ou acompte).
create or replace function app.orders_to_invoice(p_facility_id uuid, p_supplier_id uuid)
returns table (order_id uuid, delivered boolean, amount numeric)
language sql
stable
set search_path = ''
as $$
  with invoiced as materialized (
    select l.purchase_order_item_id as item_id, sum(l.quantity) as quantity
    from public.supplier_invoice_items l join public.supplier_invoices f on f.id = l.supplier_invoice_id
    where f.facility_id = p_facility_id and (p_supplier_id is null or f.supplier_id = p_supplier_id)
      and f.status in ('TO_APPROVE', 'APPROVED') and l.purchase_order_item_id is not null
    group by l.purchase_order_item_id
  ), waiting as (
    select o.id, o.status, i.quantity, i.line_subtotal + i.line_tax as amount, coalesce(v.quantity, 0) as invoiced,
           -- Une boîte entamée ne se facture pas : une facture compte des unités entières.
           floor(app.purchase_item_received(i.id)::numeric / i.units_per_unit) as received
    from public.purchase_orders o
    join public.purchase_order_items i on i.purchase_order_id = o.id
    left join invoiced v on v.item_id = i.id
    where o.facility_id = p_facility_id and (p_supplier_id is null or o.supplier_id = p_supplier_id)
      and o.status in ('ISSUED', 'CLOSED') and coalesce(v.quantity, 0) < i.quantity
  )
  select w.id, bool_or(w.received > w.invoiced),
         case when bool_or(w.received > w.invoiced)
              then sum(round(w.amount * greatest(w.received - w.invoiced, 0) / w.quantity))
              else sum(round(w.amount * (w.quantity - w.invoiced) / w.quantity)) end
  from waiting w
  group by w.id, w.status
  having w.status = 'ISSUED' or bool_or(w.received > w.invoiced)
$$;
revoke all on function app.orders_to_invoice(uuid, uuid) from public;

-- AIB plausible : 5 % au plus du montant hors taxes (le taux le plus haut au Bénin). Le reste d'un
-- montant tapé comme AIB compte comme une dépense ordinaire.
create or replace function app.supplier_invoice_aib_limit(p_invoice public.supplier_invoices)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select ceil((p_invoice.subtotal + p_invoice.delivery_fee) * 5 / 100)
$$;
revoke all on function app.supplier_invoice_aib_limit(public.supplier_invoices) from public;

-- Dépense engagée sur une commande, cette facture comprise ; un AIB plausible n'en est pas une.
create or replace function app.supplier_invoice_spent(p_invoice public.supplier_invoices)
returns numeric
language sql
stable
set search_path = ''
as $$
  select p_invoice.total_amount - least(p_invoice.aib_amount, app.supplier_invoice_aib_limit(p_invoice))
         + coalesce((select sum(x.total_amount - least(x.aib_amount, app.supplier_invoice_aib_limit(x))) from app.supplier_invoices_before(p_invoice) x), 0)
$$;
revoke all on function app.supplier_invoice_spent(public.supplier_invoices) from public;

-- Écarts : [{code, line, description, expected, actual, detail}].
--   OVER_ORDERED  facturé en plus de la quantité commandée     OVER_RECEIVED  facturé sans être reçu
--   PRICE         prix (taxes comprises) au-dessus du bon       NOT_ORDERED    article absent du bon
--   DELIVERY_FEE  frais de livraison au-dessus du bon           ORDER_CANCELLED commande annulée depuis
--   ORDER_OPEN    sans commande, alors que le fournisseur en a une pas encore facturée
--   SUPPLIER_SUSPENDED sans commande, à un fournisseur suspendu AIB          plus de 5 % du montant hors taxes
--   SPLIT         sans commande : avec celles des 15 jours autour, le seuil de la direction est atteint
--   OVER_TOTAL    factures de la commande, acomptes compris, au-dessus de son total
--   DUPLICATE     même fournisseur et même montant (à 10 FCFA près), à 15 jours près ou même numéro
--   ALREADY_REFUSED, ALREADY_APPROVED  la même a déjà été refusée, ou son bon à payer retiré
-- Une facture d'un autre établissement n'est pas nommée (detail vide) : le lecteur n'y a peut-être pas accès.
create or replace function app.supplier_invoice_issues(p_invoice public.supplier_invoices)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with lines as (
    select l.line_number, l.description, l.price_includes_tax, o.id as order_item_id, o.quantity as ordered,
           l.unit_price * case when l.price_includes_tax then 100 else 100 + l.tax_rate end / 100 as price,
           o.unit_price * (100 + o.tax_rate) / 100 as order_price,
           app.purchase_item_received(o.id)::numeric / o.units_per_unit as received,
           l.quantity + coalesce((select sum(xl.quantity) from app.supplier_invoices_before(p_invoice) x
                                  join public.supplier_invoice_items xl on xl.supplier_invoice_id = x.id
                                  where xl.purchase_order_item_id = o.id), 0) as invoiced
    from public.supplier_invoice_items l
    left join public.purchase_order_items o on o.id = l.purchase_order_item_id
    where l.supplier_invoice_id = p_invoice.id
  ), purchase as (
    select o.order_number, o.status, o.delivery_fee as expected, o.total_amount, app.supplier_invoice_spent(p_invoice) as spent,
           p_invoice.delivery_fee + coalesce((select sum(x.delivery_fee) from app.supplier_invoices_before(p_invoice) x), 0) as actual
    from public.purchase_orders o where o.id = p_invoice.purchase_order_id
  ), others as (
    select x.*, abs(x.total_amount - p_invoice.total_amount) <= 10 as same_amount, x.reference_key = p_invoice.reference_key as same_reference,
           abs(x.invoice_date - p_invoice.invoice_date) <= 15 as close_date,
           case when x.facility_id = p_invoice.facility_id then x.invoice_number || ' (' || x.supplier_reference || ')' end as label
    from public.supplier_invoices x
    where x.organization_id = p_invoice.organization_id and x.supplier_id = p_invoice.supplier_id and x.id <> p_invoice.id
      and x.recorded_at < p_invoice.recorded_at
  ), near as (
    -- Celles qui atteignent le seuil à elles seules ont déjà appelé la direction.
    select sum(x.total_amount + x.deduction) as total from others x
    where x.facility_id = p_invoice.facility_id and x.purchase_order_id is null and x.status in ('TO_APPROVE', 'APPROVED') and x.close_date
      and x.total_amount + x.deduction < p_invoice.approval_threshold
  ), issues (rank, line, code, description, expected, actual, detail) as (
    select 0, null::int, 'ORDER_CANCELLED', null::text, null::numeric, null::numeric, order_number::text from purchase where status in ('CANCELLED', 'REFUSED')
    union all
    select 1, line_number, 'OVER_ORDERED', description, ordered::numeric, invoiced::numeric, null
    from lines where invoiced > ordered
    union all
    -- La quantité au-delà de la commande est déjà dite.
    select 2, line_number, 'OVER_RECEIVED', description, trunc(received, 2), invoiced::numeric, null
    from lines where least(invoiced, ordered) > received
    union all
    -- Moins d'un franc d'écart, ou le franc supérieur, vient de l'arrondi entre prix hors taxes et taxes comprises.
    select 3, line_number, 'PRICE', description, round(order_price, 2), round(price, 2), null
    from lines where price - order_price > least(1, order_price / 200) and not (price_includes_tax and price <= ceil(order_price))
    union all
    select 4, line_number, 'NOT_ORDERED', description, null, null, null
    from lines where p_invoice.purchase_order_id is not null and order_item_id is null
    union all
    select 5, null, 'DELIVERY_FEE', null, expected, actual, null from purchase where p_invoice.delivery_fee > 0 and actual > expected
    union all
    -- Dit aussi un acompte oublié dans la facture finale.
    select 6, null, 'OVER_TOTAL', null, total_amount, spent, null from purchase where spent > total_amount + greatest(10, total_amount / 200)
    union all
    select 6, null, 'AIB', null, app.supplier_invoice_aib_limit(p_invoice), p_invoice.aib_amount, null
    where p_invoice.aib_amount > app.supplier_invoice_aib_limit(p_invoice) + 10
    union all
    select 7, null, 'ORDER_OPEN', null, null, null, string_agg(o.order_number, ', ' order by o.order_number)
    from app.orders_to_invoice(p_invoice.facility_id, p_invoice.supplier_id) w join public.purchase_orders o on o.id = w.order_id
    where p_invoice.purchase_order_id is null and o.ordered_at < p_invoice.recorded_at and o.order_date <= p_invoice.invoice_date
    having count(*) > 0
    union all
    select 8, null, 'SUPPLIER_SUSPENDED', null, null, null, null
    from public.pharmacy_suppliers p where p.id = p_invoice.supplier_id and p_invoice.purchase_order_id is null and p.status = 'SUSPENDED'
    union all
    select 9, null, 'SPLIT', null, p_invoice.approval_threshold, p_invoice.total_amount + p_invoice.deduction + near.total, null
    from near where p_invoice.purchase_order_id is null and p_invoice.total_amount + p_invoice.deduction < p_invoice.approval_threshold
      and p_invoice.total_amount + p_invoice.deduction + near.total >= p_invoice.approval_threshold
    union all
    select 10, null, 'DUPLICATE', null, null, x.total_amount, x.label
    from others x where x.status in ('TO_APPROVE', 'APPROVED') and x.same_amount and (x.close_date or x.same_reference)
      -- Deux livraisons égales d'une commande se facturent au même montant : les quantités disent déjà si c'est trop.
      and not (x.purchase_order_id is not distinct from p_invoice.purchase_order_id and p_invoice.purchase_order_id is not null and not x.same_reference
               and not exists (select 1 from lines l where l.order_item_id is null or l.invoiced > least(l.ordered, l.received)))
    union all
    -- Une correction annoncée (replaces_id) montre déjà le refus ; un bon à payer retiré se rappelle toujours.
    select 11, null, case when x.status = 'REFUSED' then 'ALREADY_REFUSED' else 'ALREADY_APPROVED' end, null, null, x.total_amount,
           x.label || ' : ' || x.end_reason
    from others x
    where (x.status = 'REFUSED' or (x.status = 'CANCELLED' and x.approved_at is not null))
      and (x.status = 'CANCELLED' or x.id is distinct from p_invoice.replaces_id)
      and ((x.same_reference and extract(year from x.invoice_date) = extract(year from p_invoice.invoice_date))
           or (x.same_amount and (x.same_reference or x.close_date or x.purchase_order_id = p_invoice.purchase_order_id)))
  )
  select case when p_invoice.status in ('TO_APPROVE', 'APPROVED')
              then coalesce(jsonb_agg(jsonb_build_object('code', code, 'line', line, 'description', description, 'expected', expected,
                                                         'actual', actual, 'detail', detail) order by rank, line, detail), '[]'::jsonb)
              else '[]'::jsonb end
  from issues
$$;
revoke all on function app.supplier_invoice_issues(public.supplier_invoices) from public;

-- Accords encore attendus. La direction s'engage à partir du seuil quand la dépense n'a pas de commande (ou
-- plus), quand les articles hors commande l'atteignent, ou quand les factures dépassent la commande de plus que
-- la tolérance (un AIB plausible n'est pas une dépense de plus).
create or replace function app.supplier_invoice_missing(p_invoice public.supplier_invoices)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_missing text[] := array[]::text[];
  v_amount  numeric;
  v_extra   numeric;
  v_needed  boolean;
begin
  if p_invoice.status <> 'TO_APPROVE' then
    return v_missing;
  end if;
  if p_invoice.finance_by is null then
    v_missing := v_missing || 'FINANCE'::text;
  end if;
  if p_invoice.purchase_order_id is not null then
    v_amount := app.supplier_invoice_spent(p_invoice);
    -- Hors commande : ses lignes, plus celles des factures d'avant que celle-ci ne déduit pas (acompte). Une
    -- facture qui n'ajoute rien n'a pas à répondre des précédentes.
    select coalesce(sum(l.line_subtotal + l.line_tax), 0) into v_extra
    from public.supplier_invoice_items l where l.supplier_invoice_id = p_invoice.id and l.purchase_order_item_id is null;
    if v_extra > 0 then
      select v_extra + greatest(coalesce(sum(l.line_subtotal + l.line_tax), 0) - p_invoice.deduction, 0) into v_extra
      from public.supplier_invoice_items l
      where l.purchase_order_item_id is null and l.supplier_invoice_id in (select x.id from app.supplier_invoices_before(p_invoice) x);
    end if;
    select v_extra >= p_invoice.approval_threshold
           or (v_amount >= p_invoice.approval_threshold
               and (o.status in ('CANCELLED', 'REFUSED') or v_amount > floor(o.total_amount * (100 + s.order_tolerance_percent) / 100)))
      into v_needed
    from public.purchase_orders o, app.get_purchasing_settings(p_invoice.organization_id) s
    where o.id = p_invoice.purchase_order_id;
  else
    -- Montant entier, avant déduction : payer en deux fois ne fait pas passer sous le seuil.
    v_needed := p_invoice.total_amount + p_invoice.deduction >= p_invoice.approval_threshold;
  end if;
  if (v_needed or p_invoice.direction_required) and p_invoice.direction_by is null then
    v_missing := v_missing || 'DIRECTION'::text;
  end if;
  return v_missing;
end;
$$;
revoke all on function app.supplier_invoice_missing(public.supplier_invoices) from public;

-- Qualité au titre de laquelle la personne connectée peut décider, ou null.
create or replace function app.supplier_invoice_capacity(p_invoice public.supplier_invoices)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_missing text[] := app.supplier_invoice_missing(p_invoice);
  v_me      uuid := auth.uid();
begin
  if v_me is null or v_me = p_invoice.recorded_by or v_me is not distinct from p_invoice.finance_by
     or v_me is not distinct from p_invoice.direction_by
     or exists (select 1 from public.purchase_orders o where o.id = p_invoice.purchase_order_id and o.ordered_by = v_me) then
    return null;
  end if;
  if 'FINANCE' = any (v_missing) and app.has_permission('purchasing.approve_invoice', p_invoice.facility_id) then
    return 'FINANCE';
  elsif 'DIRECTION' = any (v_missing) and app.has_permission('purchasing.approve_high', p_invoice.facility_id) then
    return 'DIRECTION';
  end if;
  return null;
end;
$$;
revoke all on function app.supplier_invoice_capacity(public.supplier_invoices) from public;

-- Facture verrouillée, sa commande d'abord : deux factures de la même commande se suivent.
create or replace function app.lock_supplier_invoice(p_id uuid)
returns public.supplier_invoices
language plpgsql
set search_path = ''
as $$
declare
  v_row public.supplier_invoices;
begin
  select i.* into v_row from public.supplier_invoices i
  where i.id = p_id and i.organization_id = app.current_organization_id();
  if v_row.id is null or auth.uid() is null or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('purchasing.view', v_row.facility_id) then
    raise exception 'Cette facture est introuvable.' using errcode = 'P0002';
  end if;
  perform 1 from public.purchase_orders o where o.id = v_row.purchase_order_id for update;
  select i.* into v_row from public.supplier_invoices i where i.id = p_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_supplier_invoice(uuid) from public;

-- -----------------------------------------------------------------------------
-- Saisie
-- -----------------------------------------------------------------------------
-- p_lines = [{order_item_id, description, quantity, unit_price, tax_rate}] : order_item_id pour un article de la
-- commande (son nom vient d'elle), sinon une description. p_total_amount : le total imprimé sur la facture.
-- p_prices_include_tax : les prix imprimés sont taxes comprises. p_deduction : remise ou acompte déjà facturé.
create or replace function public.record_supplier_invoice(
  p_facility_id        uuid,
  p_supplier_id        uuid,
  p_supplier_reference text,
  p_invoice_date       date,
  p_lines              jsonb,
  p_total_amount       bigint,
  p_purchase_order_id  uuid default null,
  p_due_date           date default null,
  p_delivery_fee       bigint default 0,
  p_aib_amount         bigint default 0,
  p_subject            text default null,
  p_notes              text default null,
  p_submission_id      uuid default null,
  p_deduction          bigint default 0,
  p_prices_include_tax boolean default false,
  p_replaces_id        uuid default null
)
returns public.supplier_invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_today     date;
  v_row       public.supplier_invoices;
  v_order     public.purchase_orders;
  v_supplier  public.pharmacy_suppliers;
  v_reference text := app.optional_text(p_supplier_reference, 50, 'Numéro de la facture');
  v_subject   text := app.optional_text(p_subject, 200, 'Objet');
  v_rec       record;
  v_label     text;
  v_item      public.purchase_order_items;
  v_item_id   uuid;
  v_text      text;
  v_seen      uuid[] := array[]::uuid[];
  v_qty       bigint;
  v_price     numeric;
  v_amount    numeric;
  v_part      numeric;
  v_rate      numeric;
  v_lines     jsonb := '[]'::jsonb;
  v_subtotal  numeric := 0;
  v_tax       numeric := 0;
  v_fee       numeric := coalesce(p_delivery_fee, 0);
  v_aib       numeric := coalesce(p_aib_amount, 0);
  v_deduction numeric := coalesce(p_deduction, 0);
  v_ttc       boolean := coalesce(p_prices_include_tax, false);
  v_hash      text;
  v_constraint text;
  v_replaces  uuid := p_replaces_id;
  v_sum       numeric;
  v_due       date;
begin
  if v_org is null or auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('purchasing.record_invoice', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de saisir une facture de fournisseur.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  if p_purchase_order_id is not null then
    select o.* into v_order from public.purchase_orders o
    where o.id = p_purchase_order_id and o.organization_id = v_org and o.facility_id = p_facility_id for update;
    if v_order.id is null then
      raise exception 'Cette commande est introuvable.' using errcode = 'P0002';
    end if;
  end if;
  if p_submission_id is not null then
    -- Deux envois simultanés de la même saisie se suivent, même sans commande.
    v_hash := md5(jsonb_build_array(p_facility_id, p_supplier_id, p_supplier_reference, p_invoice_date, p_lines, p_total_amount, p_purchase_order_id,
                                    p_due_date, p_delivery_fee, p_aib_amount, p_subject, p_notes, p_deduction, p_prices_include_tax, p_replaces_id)::text);
    perform pg_advisory_xact_lock(hashtextextended(p_submission_id::text, 0));
    select i.* into v_row from public.supplier_invoices i where i.organization_id = v_org and i.submission_id = p_submission_id;
    if v_row.id is not null then
      if v_row.recorded_by <> auth.uid() or v_row.submission_hash is distinct from v_hash then
        raise exception 'Cette saisie est déjà enregistrée (%). Pour la corriger, annulez cette facture puis saisissez-la de nouveau.',
          v_row.invoice_number using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if v_order.status in ('TO_APPROVE', 'REFUSED', 'CANCELLED') then
    raise exception 'La commande % n''est jamais partie, ou elle est annulée : elle ne se facture pas.', v_order.order_number
      using errcode = '22023';
  end if;
  -- Un fournisseur suspendu depuis reste à payer pour ce qu'il a livré.
  select s.* into v_supplier from public.pharmacy_suppliers s where s.id = p_supplier_id and s.organization_id = v_org for share;
  if v_supplier.id is null then
    raise exception 'Choisissez le fournisseur dans la liste des fournisseurs.' using errcode = '22023';
  end if;
  if v_order.supplier_id <> p_supplier_id then
    raise exception 'La commande % a été passée à %, pas à ce fournisseur.', v_order.order_number, v_order.supplier_name using errcode = '22023';
  end if;
  if v_reference is null or v_reference !~ '[A-Za-z0-9]' then
    raise exception 'Recopiez le numéro écrit sur la facture du fournisseur.' using errcode = '22023';
  end if;
  if p_invoice_date is null or p_invoice_date > v_today or p_invoice_date < v_today - 730 then
    raise exception 'Date de la facture : dans les deux dernières années, au plus tard aujourd''hui.' using errcode = '22023';
  end if;
  v_due := coalesce(p_due_date, p_invoice_date + coalesce(v_order.payment_days, v_supplier.payment_days));
  if v_due is null then
    raise exception 'Aucun délai de paiement n''est noté pour ce fournisseur : indiquez la date limite de paiement.' using errcode = '22023';
  end if;
  if v_due < p_invoice_date or v_due > p_invoice_date + 730 then
    raise exception 'La date limite de paiement vient après la date de la facture, dans les deux ans.' using errcode = '22023';
  end if;
  if v_order.id is null and v_subject is null then
    raise exception 'Sans bon de commande, écrivez ce que paie cette facture.' using errcode = '22023';
  end if;
  if p_replaces_id is not null and not exists (select 1 from public.supplier_invoices i where i.id = p_replaces_id
       and i.facility_id = p_facility_id and i.status in ('REFUSED', 'CANCELLED')) then
    raise exception 'La facture à corriger n''est ni refusée ni annulée.' using errcode = '22023';
  end if;
  -- Une correction elle-même mal saisie s'efface : on garde le lien avec la facture refusée au départ.
  select coalesce(i.replaces_id, i.id) into v_replaces from public.supplier_invoices i
  where i.id = p_replaces_id and i.status = 'CANCELLED' and i.approved_at is null;
  v_replaces := coalesce(v_replaces, p_replaces_id);
  select i.* into v_row from public.supplier_invoices i
  where i.organization_id = v_org and i.supplier_id = p_supplier_id and i.status in ('TO_APPROVE', 'APPROVED')
    and i.reference_key = regexp_replace(upper(v_reference), '[^A-Z0-9]', '', 'g')
    and extract(year from i.invoice_date) = extract(year from p_invoice_date);
  if v_row.id is not null then
    raise exception 'La facture % de % est déjà enregistrée (%).', v_reference, v_supplier.name,
      case when v_row.facility_id = p_facility_id then v_row.invoice_number else 'dans un autre établissement' end using errcode = '23505';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Facture invalide : la liste des lignes est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Une facture contient de 1 à 100 lignes.' using errcode = '22023';
  end if;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    v_item := null;
    v_item_id := app.json_uuid(v_rec.line, 'order_item_id', v_label || ' : article');
    if v_item_id is not null then
      select i.* into v_item from public.purchase_order_items i where i.id = v_item_id and i.purchase_order_id = v_order.id;
      if v_item.id is null then
        raise exception '% : cet article n''est pas dans la commande.', v_label using errcode = '22023';
      end if;
      if v_item.id = any (v_seen) then
        raise exception '% (%) : cet article figure deux fois, regroupez les quantités.', v_label, v_item.description using errcode = '22023';
      end if;
      v_seen := v_seen || v_item.id;
    end if;
    v_text := coalesce(v_item.description, app.json_text(v_rec.line, 'description', 200, v_label || ' : description'));
    if v_text is null then
      raise exception '% : écrivez ce qui est facturé.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', v_rec.n, v_text);
    v_qty := app.jsonb_int(v_rec.line -> 'quantity');
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité est un nombre entier de 1 à 1 000 000.', v_label using errcode = '22023';
    end if;
    if coalesce(v_rec.line ->> 'unit_price', '') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' or (v_rec.line ->> 'unit_price')::numeric not between 0.01 and 100000000000 then
      raise exception '% : indiquez le prix, en FCFA (deux décimales au plus).', v_label using errcode = '22023';
    end if;
    v_price := (v_rec.line ->> 'unit_price')::numeric;
    v_rate := 0;
    if coalesce(jsonb_typeof(v_rec.line -> 'tax_rate'), 'null') <> 'null' then
      if (v_rec.line ->> 'tax_rate') !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' or (v_rec.line ->> 'tax_rate')::numeric > 100 then
        raise exception '% : le taux de TVA va de 0 à 100.', v_label using errcode = '22023';
      end if;
      v_rate := (v_rec.line ->> 'tax_rate')::numeric;
    end if;
    -- Au franc entier, comme les colonnes calculées des lignes.
    v_amount := round(v_qty * v_price);
    v_part := round(v_amount * v_rate / case when v_ttc then 100 + v_rate else 100 end);
    v_subtotal := v_subtotal + v_amount - case when v_ttc then v_part else 0 end;
    v_tax := v_tax + v_part;
    v_lines := v_lines || jsonb_build_object('item', v_item.id, 'n', v_rec.n, 'text', v_text, 'unit', v_item.unit_label,
                                             'qty', v_qty, 'price', v_price, 'rate', v_rate);
  end loop;
  if v_subtotal < 1 then
    raise exception 'Les lignes de la facture font moins d''un franc : vérifiez les prix.' using errcode = '22023';
  end if;
  if v_fee not between 0 and 1000000000 or v_aib not between 0 and 1000000000 or v_deduction not between 0 and 100000000000 then
    raise exception 'Les frais de livraison, l''AIB et la somme à déduire sont des montants positifs, en FCFA entiers.' using errcode = '22023';
  end if;
  v_sum := v_subtotal + v_tax + v_fee + v_aib - v_deduction;
  if v_sum > 100000000000 then
    raise exception 'Le total (% FCFA) est trop grand : vérifiez les quantités et les prix.', app.fcfa(v_sum) using errcode = '22023';
  end if;
  -- Le total imprimé fait foi, à quelques francs d'arrondi près.
  if p_total_amount is null or p_total_amount < 1 or abs(p_total_amount - v_sum) > 10 then
    raise exception 'Les lignes font % FCFA, le total écrit sur la facture est % : vérifiez la saisie.', app.fcfa(v_sum),
      coalesce(app.fcfa(p_total_amount), 'vide') using errcode = '22023';
  end if;

  begin
    insert into public.supplier_invoices (organization_id, facility_id, supplier_id, supplier_name, supplier_reference, invoice_date, due_date,
                                          purchase_order_id, subject, notes, subtotal, tax_amount, delivery_fee, aib_amount, deduction, rounding,
                                          total_amount, approval_threshold, recorded_by, submission_id, submission_hash, replaces_id)
    select v_org, p_facility_id, p_supplier_id, v_supplier.name, v_reference, p_invoice_date, v_due, v_order.id, v_subject,
           app.optional_text(p_notes, 500, 'Remarques'), v_subtotal, v_tax, v_fee, v_aib, v_deduction, p_total_amount - v_sum,
           p_total_amount, s.high_value_threshold, auth.uid(), p_submission_id, v_hash, v_replaces
    from app.get_purchasing_settings(v_org) s
    returning * into v_row;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint <> 'supplier_invoices_one_active' then
      raise;
    end if;
    -- Saisie au même moment par quelqu'un d'autre.
    raise exception 'Cette facture vient d''être enregistrée par une autre personne.' using errcode = '23505';
  end;
  insert into public.supplier_invoice_items (organization_id, facility_id, supplier_invoice_id, line_number, purchase_order_item_id, description,
                                             unit_label, quantity, unit_price, price_includes_tax, tax_rate)
  select v_org, p_facility_id, v_row.id, (l.value ->> 'n')::int, (l.value ->> 'item')::uuid, l.value ->> 'text', l.value ->> 'unit',
         (l.value ->> 'qty')::int, (l.value ->> 'price')::numeric, v_ttc, (l.value ->> 'rate')::numeric
  from jsonb_array_elements(v_lines) l;
  perform app.emit_event('purchasing.invoice_recorded', 'supplier_invoice', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_supplier_invoice is
  'Saisit une facture de fournisseur, avec ou sans bon de commande (purchasing.record_invoice).';

-- -----------------------------------------------------------------------------
-- Décision et annulation
-- -----------------------------------------------------------------------------
-- p_expected_issues : les écarts que la personne a lus ; s'ils ont changé (livraison annulée…), elle relit.
create or replace function public.decide_supplier_invoice(
  p_id uuid, p_decision text, p_reason text, p_expected_updated_at timestamptz, p_expected_issues jsonb default null
)
returns public.supplier_invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.supplier_invoices := app.lock_supplier_invoice(p_id);
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_capacity text;
  v_issues   jsonb;
begin
  if v_row.status <> 'TO_APPROVE' then
    raise exception 'Cette facture n''attend plus de décision.' using errcode = '22023';
  end if;
  if v_row.recorded_by = auth.uid() then
    raise exception 'Celui qui a saisi la facture ne donne pas le bon à payer.' using errcode = '42501';
  end if;
  v_capacity := app.supplier_invoice_capacity(v_row);
  if v_capacity is null then
    raise exception 'Votre accord n''est pas attendu sur cette facture.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette facture a changé entre-temps. Relisez-la avant de décider.' using errcode = '40001';
  end if;
  v_issues := app.supplier_invoice_issues(v_row);
  if coalesce(p_expected_issues, '[]'::jsonb) <> v_issues then
    raise exception 'Les écarts de cette facture ont changé entre-temps. Relisez-la avant de décider.' using errcode = '40001';
  end if;
  if p_decision = 'REFUSED' then
    if v_reason is null then
      raise exception 'Indiquez le motif du refus.' using errcode = '22023';
    end if;
    update public.supplier_invoices
       set status = 'REFUSED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason, decision_issues = v_issues
     where id = p_id returning * into v_row;
  elsif p_decision = 'APPROVED' then
    if v_reason is null and jsonb_array_length(v_issues) > 0 then
      raise exception 'Cette facture a des écarts : écrivez pourquoi elle peut être payée.' using errcode = '22023';
    end if;
    v_row.direction_required := v_row.direction_required or 'DIRECTION' = any (app.supplier_invoice_missing(v_row));
    if v_capacity = 'FINANCE' then
      v_row.finance_by := auth.uid();
    else
      v_row.direction_by := auth.uid();
    end if;
    update public.supplier_invoices
       set finance_by = v_row.finance_by, direction_by = v_row.direction_by,
           finance_at = case when v_capacity = 'FINANCE' then now() else finance_at end,
           finance_note = case when v_capacity = 'FINANCE' then v_reason else finance_note end,
           direction_at = case when v_capacity = 'DIRECTION' then now() else direction_at end,
           direction_note = case when v_capacity = 'DIRECTION' then v_reason else direction_note end,
           decision_issues = v_issues, direction_required = v_row.direction_required,
           status = case when cardinality(app.supplier_invoice_missing(v_row)) = 0 then 'APPROVED' else status end,
           approved_at = case when cardinality(app.supplier_invoice_missing(v_row)) = 0 then clock_timestamp() end
     where id = p_id returning * into v_row;
  else
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  perform app.emit_event('purchasing.invoice_decided', 'supplier_invoice', p_id, v_row.facility_id,
                         jsonb_build_object('status', v_row.status));
  return v_row;
end;
$$;
comment on function public.decide_supplier_invoice is
  'Donne le « bon à payer » ou refuse ; un écart oblige à écrire une raison (purchasing.approve_invoice, et purchasing.approve_high à partir du seuil).';

create or replace function public.cancel_supplier_invoice(p_id uuid, p_reason text)
returns public.supplier_invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.supplier_invoices := app.lock_supplier_invoice(p_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  if v_row.status not in ('TO_APPROVE', 'APPROVED') then
    raise exception 'Cette facture est déjà refusée ou annulée.' using errcode = '22023';
  end if;
  -- Une fois le bon à payer donné, seules les finances reviennent dessus.
  if v_row.status = 'APPROVED' and not app.has_permission('purchasing.approve_invoice', v_row.facility_id) then
    raise exception 'Cette facture a son bon à payer : seul le directeur financier l''annule.' using errcode = '42501';
  elsif v_row.status = 'TO_APPROVE' and not app.has_permission('purchasing.record_invoice', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler cette facture.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous annulez cette facture.' using errcode = '22023';
  end if;
  update public.supplier_invoices set status = 'CANCELLED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
  where id = p_id returning * into v_row;
  perform app.emit_event('purchasing.invoice_cancelled', 'supplier_invoice', p_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_supplier_invoice is
  'Annule une facture mal saisie : le comptable tant qu''elle attend, le directeur financier après le bon à payer.';

-- -----------------------------------------------------------------------------
-- Lectures pour les écrans
-- -----------------------------------------------------------------------------
create or replace function public.supplier_invoice_follow_up(p_invoice_ids uuid[])
returns table (invoice_id uuid, missing text[], can_decide boolean, issues jsonb, pharmacy_receipt text, replaces text, replaced boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Connectez-vous pour lire les factures.' using errcode = '42501';
  end if;
  if cardinality(p_invoice_ids) > 500 then
    raise exception 'Trop de factures lues à la fois.' using errcode = '22023';
  end if;
  return query
  select i.id, app.supplier_invoice_missing(i), app.supplier_invoice_capacity(i) is not null, app.supplier_invoice_issues(i),
         -- Sans commande : la pharmacie a peut-être noté une livraison avec ce numéro de facture.
         (select r.receipt_number || ' du ' || to_char(r.received_on, 'DD/MM/YYYY') || coalesce(', commande ' || o.order_number, '')
          from public.pharmacy_receipts r
          left join public.purchase_order_pharmacy_receipts l on l.pharmacy_receipt_id = r.id
          left join public.purchase_orders o on o.id = l.purchase_order_id
          where i.purchase_order_id is null and r.facility_id = i.facility_id and r.supplier_id = i.supplier_id and r.cancelled_at is null
            and regexp_replace(upper(r.invoice_number), '[^A-Z0-9]', '', 'g') = i.reference_key
            and abs(r.received_on - i.invoice_date) <= 90
          order by r.received_on desc limit 1),
         -- Ce que cette facture corrige, et si elle a elle-même été corrigée.
         (select x.invoice_number || case x.status when 'REFUSED' then ', refusée : ' else ', annulée : ' end || x.end_reason
          from public.supplier_invoices x where x.id = i.replaces_id),
         exists (select 1 from public.supplier_invoices x where x.replaces_id = i.id and x.status <> 'CANCELLED')
  from public.supplier_invoices i
  where i.id = any (p_invoice_ids) and i.organization_id = app.current_organization_id()
    and app.has_permission('purchasing.view', i.facility_id);
end;
$$;
comment on function public.supplier_invoice_follow_up is
  'Par facture lisible : accords attendus, droit de décider, écarts avec la commande et les réceptions, réception de la pharmacie qui porte ce numéro, facture corrigée.';

-- Articles d'une commande, reçus et déjà facturés, en unités d'achat (pour préremplir une facture).
create or replace function public.purchase_order_invoicing(p_order_id uuid)
returns table (order_item_id uuid, quantity_received numeric, quantity_invoiced bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.purchase_orders o where o.id = p_order_id
       and o.organization_id = app.current_organization_id() and app.has_permission('purchasing.view', o.facility_id)) then
    raise exception 'Cette commande est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select i.id, trunc(app.purchase_item_received(i.id)::numeric / i.units_per_unit, 2),
         coalesce((select sum(l.quantity) from public.supplier_invoice_items l
                   join public.supplier_invoices f on f.id = l.supplier_invoice_id and f.status in ('TO_APPROVE', 'APPROVED')
                   where l.purchase_order_item_id = i.id), 0)::bigint
  from public.purchase_order_items i where i.purchase_order_id = p_order_id order by i.line_number;
end;
$$;
comment on function public.purchase_order_invoicing is 'Quantités reçues et déjà facturées d''une commande, article par article (purchasing.view).';

-- Commandes parties et pas encore entièrement facturées ; delivered : la facture est attendue, des articles sont reçus.
create or replace function public.purchase_orders_to_invoice(p_facility_id uuid)
returns table (order_id uuid, order_number text, supplier_id uuid, supplier_name text, order_date date, amount_to_invoice numeric, delivered boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or not app.has_permission('purchasing.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire les commandes à facturer.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number::text, o.supplier_id, o.supplier_name::text, o.order_date, w.amount, w.delivered
  from app.orders_to_invoice(p_facility_id, null) w join public.purchase_orders o on o.id = w.order_id
  where o.organization_id = app.current_organization_id()
  order by w.delivered desc, o.order_date, o.order_number limit 500;
end;
$$;
comment on function public.purchase_orders_to_invoice is 'Commandes parties et pas encore entièrement facturées, avec le montant attendu, livrées d''abord (purchasing.view).';

-- Sommes dues : factures avec bon à payer. Le paiement sera noté avec la comptabilité.
create or replace function public.supplier_balances(p_facility_id uuid)
returns table (supplier_id uuid, supplier_name text, approved_count bigint, approved_amount numeric, overdue_amount numeric,
               next_due_date date, waiting_count bigint, waiting_amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := app.org_today(app.current_organization_id());
begin
  if auth.uid() is null or p_facility_id is null or not app.has_permission('purchasing.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire les sommes dues.' using errcode = '42501';
  end if;
  return query
  select s.id, s.name::text, count(*) filter (where i.status = 'APPROVED'),
         coalesce(sum(i.total_amount) filter (where i.status = 'APPROVED'), 0),
         coalesce(sum(i.total_amount) filter (where i.status = 'APPROVED' and i.due_date < v_today), 0),
         min(i.due_date) filter (where i.status = 'APPROVED'),
         count(*) filter (where i.status = 'TO_APPROVE'),
         coalesce(sum(i.total_amount) filter (where i.status = 'TO_APPROVE'), 0)
  from public.supplier_invoices i join public.pharmacy_suppliers s on s.id = i.supplier_id
  where i.facility_id = p_facility_id and i.organization_id = app.current_organization_id() and i.status in ('TO_APPROVE', 'APPROVED')
  group by s.id order by min(i.due_date), s.name;
end;
$$;
comment on function public.supplier_balances is 'Par fournisseur : montant avec bon à payer, part en retard, prochaine date limite, montant à valider (purchasing.view).';

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('record_supplier_invoice', 'decide_supplier_invoice', 'cancel_supplier_invoice', 'supplier_invoice_follow_up',
                        'purchase_order_invoicing', 'purchase_orders_to_invoice', 'supplier_balances')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
