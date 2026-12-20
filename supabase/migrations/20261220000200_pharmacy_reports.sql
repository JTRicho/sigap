-- =============================================================================
-- Pharmacie (5e tranche : états et tableau de bord) — note de conception révisée v2.0, §15.
-- Lecture seule : aucune table nouvelle. Le droit pharmacy.reports ouvre les états à la
-- direction, aux finances et au pharmacien, sans droit de modifier le stock. L'état des
-- consommations nominatives par patient exige le droit pharmacy.patient_reports (pharmacien) et
-- patient.view. Les listes détaillées s'arrêtent à 1000 lignes (limite de l'API) et donnent le
-- nombre total de lignes (total_count) pour signaler une liste tronquée.
-- La période porte sur la date d'enregistrement (performed_at, administered_at, approved_at,
-- received_on pour les réceptions) : un état d'une période close ne change pas après coup ;
-- la date du constat (occurred_on) est rendue à côté.
-- Les périodes sont des dates du fuseau de l'organisation (du … au … inclus, 366 jours au plus).
-- Les valeurs sont au coût d'acquisition du lot (francs CFA, arrondis à l'unité).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droit
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('pharmacy.reports',         'pharmacy', 'reports',         'Consulter les états et le tableau de bord de la pharmacie'),
  ('pharmacy.patient_reports', 'pharmacy', 'patient_reports', 'Consulter les consommations nominatives par patient (données de santé)');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('PHARMACIEN'),
  ('DIRECTEUR'),
  ('DIRECTEUR_FINANCIER'),
  ('COMPTABLE'),
  ('AUDITEUR')
) as v (role_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = 'pharmacy.reports'
on conflict do nothing;

-- Consommations nominatives (quel patient a reçu quel produit) : données de santé, réservées
-- au pharmacien ; la direction et les finances voient les états sans nom de patient.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.code = 'pharmacy.patient_reports'
where r.code = 'PHARMACIEN'
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------
-- Contrôle commun : établissement de l'utilisateur, droit pharmacy.reports, période valide.
create or replace function app.check_pharmacy_report(p_facility_id uuid, p_from date, p_to date)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.reports', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux états de la pharmacie de cet établissement.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null then
    raise exception 'Indiquez la période (du … au …).' using errcode = '22023';
  end if;
  if p_from > p_to then
    raise exception 'La date de début est après la date de fin.' using errcode = '22023';
  end if;
  if p_to - p_from > 365 then
    raise exception 'La période ne peut pas dépasser un an.' using errcode = '22023';
  end if;
end;
$$;

-- Début de journée (minuit) d'une date dans le fuseau de l'organisation.
create or replace function app.org_day_start(p_organization_id uuid, p_day date)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select p_day::timestamp at time zone coalesce(
           (select o.timezone from public.organizations o where o.id = p_organization_id),
           'Africa/Porto-Novo')
$$;

-- Coût unitaire d'un mouvement pour sa valorisation : celui du mouvement ; pour l'annulation
-- d'une réception (enregistrée sans coût), celui de la réception annulée ; à défaut, le coût
-- connu du lot. Un ajustement garde le coût relevé au comptage (comme l'état d'inventaire).
-- Null si aucun coût n'est connu : la valeur compte alors pour 0 et la ligne est signalée.
create or replace function app.pharmacy_movement_cost(
  p_movement_type text, p_unit_cost numeric, p_receipt_id uuid, p_batch_id uuid, p_batch_cost numeric)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case
           when p_unit_cost is not null then p_unit_cost
           when p_movement_type = 'ADJUSTMENT' then null
           when p_movement_type = 'RECEIPT_CANCEL' then
             coalesce((select r.unit_cost from public.pharmacy_stock_movements r
                       where r.receipt_id = p_receipt_id and r.batch_id = p_batch_id and r.movement_type = 'RECEIPT'
                       order by r.performed_at limit 1), p_batch_cost)
           else p_batch_cost end
$$;

-- Coût unitaire d'une administration : celui de la sortie (remise) du même lot pour la même
-- ligne de demande, à défaut celui du lot.
create or replace function app.pharmacy_administration_cost(p_request_item_id uuid, p_batch_id uuid, p_batch_cost numeric)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce((select m.unit_cost from public.pharmacy_stock_movements m
                   where m.request_item_id = p_request_item_id and m.batch_id = p_batch_id
                     and m.movement_type in ('ISSUE_SERVICE', 'ISSUE_PATIENT') and m.unit_cost is not null
                   order by m.performed_at desc limit 1), p_batch_cost)
$$;

-- Aides appelées seulement depuis les fonctions d'états (propriétaire) : aucun droit d'exécution.
revoke all on function app.check_pharmacy_report(uuid, date, date), app.org_day_start(uuid, date),
  app.pharmacy_movement_cost(text, numeric, uuid, uuid, numeric),
  app.pharmacy_administration_cost(uuid, uuid, numeric)
  from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- État général du stock : ouvert aussi au droit pharmacy.reports (ruptures, sous le minimum et
-- valorisation au coût d'acquisition se lisent dans cet état).
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_stock(p_facility_id uuid)
returns table (
  product_id            uuid,
  code                  varchar,
  name                  varchar,
  category              varchar,
  inn                   varchar,
  form                  varchar,
  strength              varchar,
  dispensing_unit       varchar,
  requires_prescription boolean,
  status                varchar,
  minimum_stock         integer,
  maximum_stock         integer,
  quantity_available    bigint,
  quantity_blocked      bigint,
  quantity_expired      bigint,
  usable_batch_count    integer,
  next_expiry           date,
  out_of_stock          boolean,
  below_minimum         boolean,
  above_maximum         boolean,
  expiring_soon         boolean,
  has_expired_stock     boolean,
  has_quarantine        boolean,
  has_recalled          boolean,
  stock_value           bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_today date;
  v_alert integer;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('pharmacy.view', p_facility_id)
             or app.has_permission('pharmacy.reports', p_facility_id)) then
    raise exception 'Vous n''avez pas accès au stock de la pharmacie de cet établissement.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  v_alert := app.pharmacy_expiry_alert_days(v_org);
  return query
  with s as (
    select b.product_id,
           coalesce(sum(b.quantity_available) filter (where b.expiry_date >= v_today and b.status = 'AVAILABLE'), 0)::bigint
             as usable,
           coalesce(sum(b.quantity_available) filter (where b.expiry_date >= v_today and b.status <> 'AVAILABLE'), 0)::bigint
             as blocked,
           coalesce(sum(b.quantity_available) filter (where b.expiry_date < v_today), 0)::bigint as expired,
           count(*) filter (where b.quantity_available > 0 and b.expiry_date >= v_today and b.status = 'AVAILABLE')::int
             as batches,
           min(b.expiry_date) filter (where b.quantity_available > 0 and b.expiry_date >= v_today
                                        and b.status = 'AVAILABLE') as next_expiry,
           bool_or(b.quantity_available > 0 and b.status = 'QUARANTINE') as quarantine,
           bool_or(b.quantity_available > 0 and b.status = 'RECALLED') as recalled,
           round(coalesce(sum(b.quantity_available * coalesce(b.unit_cost, 0))
                      filter (where b.expiry_date >= v_today and b.status = 'AVAILABLE'), 0))::bigint as value
    from public.pharmacy_batches b
    where b.facility_id = p_facility_id
    group by b.product_id
  )
  select p.id, p.code, p.name, p.category, p.inn, p.form, p.strength, p.dispensing_unit, p.requires_prescription,
         p.status, p.minimum_stock, p.maximum_stock,
         coalesce(s.usable, 0), coalesce(s.blocked, 0), coalesce(s.expired, 0), coalesce(s.batches, 0), s.next_expiry,
         p.status = 'ACTIVE' and coalesce(s.usable, 0) = 0,
         p.status = 'ACTIVE' and coalesce(s.usable, 0) < p.minimum_stock,
         p.maximum_stock is not null and coalesce(s.usable, 0) > p.maximum_stock,
         s.next_expiry is not null and s.next_expiry <= v_today + v_alert,
         coalesce(s.expired, 0) > 0,
         coalesce(s.quarantine, false),
         coalesce(s.recalled, false),
         coalesce(s.value, 0)
  from public.pharmacy_products p
  left join s on s.product_id = p.id
  where p.organization_id = v_org
    and (p.status = 'ACTIVE' or coalesce(s.usable, 0) + coalesce(s.blocked, 0) + coalesce(s.expired, 0) > 0)
  order by p.name, p.code;
end;
$$;
comment on function public.pharmacy_stock is
  'État du stock de la pharmacie d''un établissement, un produit par ligne, avec les alertes (pharmacy.view ou pharmacy.reports).';


-- -----------------------------------------------------------------------------
-- État des lots en stock : par produit et par lot, avec filtre
--   ALL tous les lots encore en stock ; EXPIRED périmés ; EXPIRING utilisables proches de la
--   péremption (délai paramétré, comme l'alerte de l'état du stock) ; BLOCKED en quarantaine,
--   suspendus, rappelés ou détériorés (non périmés).
-- cost_missing signale un lot sans coût d'acquisition connu (valeur comptée 0).
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_batch_report(
  p_facility_id uuid,
  p_filter      text    default 'ALL',
  p_limit       integer default 1000
)
returns table (
  batch_id        uuid,
  product_id      uuid,
  product_code    varchar,
  product_name    varchar,
  dispensing_unit varchar,
  batch_number    varchar,
  expiry_date     date,
  days_to_expiry  integer,
  status          varchar,
  quantity        integer,
  unit_cost       numeric,
  stock_value     bigint,
  cost_missing    boolean,
  supplier_name   varchar,
  receipt_number  varchar,
  received_on     date,
  total_count     bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_today  date := app.org_today(v_org);
  v_alert  integer := app.pharmacy_expiry_alert_days(v_org);
  v_filter text := upper(btrim(coalesce(p_filter, 'ALL')));
  v_limit  integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
begin
  perform app.check_pharmacy_report(p_facility_id, v_today, v_today);
  if v_filter not in ('ALL', 'EXPIRED', 'EXPIRING', 'BLOCKED') then
    raise exception 'Filtre inconnu : choisissez tous les lots, périmés, proches de la péremption ou bloqués.'
      using errcode = '22023';
  end if;
  return query
  select b.id, p.id, p.code, p.name, p.dispensing_unit, b.batch_number, b.expiry_date,
         (b.expiry_date - v_today)::int, b.status, b.quantity_available, b.unit_cost,
         round(b.quantity_available * coalesce(b.unit_cost, 0))::bigint, b.unit_cost is null,
         su.name, rc.receipt_number, rc.received_on,
         count(*) over ()
  from public.pharmacy_batches b
  join public.pharmacy_products p on p.id = b.product_id
  left join public.pharmacy_receipts rc on rc.id = b.receipt_id
  left join public.pharmacy_suppliers su on su.id = b.supplier_id
  where b.facility_id = p_facility_id
    and b.quantity_available > 0
    and case v_filter
          when 'EXPIRED'  then b.expiry_date < v_today
          when 'EXPIRING' then b.status = 'AVAILABLE' and b.expiry_date between v_today and v_today + v_alert
          when 'BLOCKED'  then b.status <> 'AVAILABLE' and b.expiry_date >= v_today
          else true end
  order by b.expiry_date, p.name, b.batch_number
  limit v_limit;
end;
$$;
comment on function public.pharmacy_batch_report is
  'État des lots en stock (tous, périmés, proches de la péremption, bloqués), valorisés au coût d''acquisition (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- État des réceptions : une ligne par réception enregistrée dans la période (date de
-- réception), avec ses justificatifs, le nombre de lots, la valeur et l'annulation éventuelle.
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_receipt_report(
  p_facility_id uuid,
  p_from        date,
  p_to          date,
  p_supplier_id uuid    default null,
  p_limit       integer default 1000
)
returns table (
  receipt_id           uuid,
  receipt_number       varchar,
  received_on          date,
  supplier_id          uuid,
  supplier_name        varchar,
  invoice_number       varchar,
  delivery_note_number varchar,
  order_reference      varchar,
  received_by_name     varchar,
  batch_count          integer,
  quantity             bigint,
  receipt_value        bigint,
  lines_without_cost   integer,
  cancelled            boolean,
  cancel_reason        varchar,
  total_count          bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
begin
  perform app.check_pharmacy_report(p_facility_id, p_from, p_to);
  return query
  select r.id, r.receipt_number, r.received_on, su.id, su.name, r.invoice_number, r.delivery_note_number,
         r.order_reference, pr.display_name,
         coalesce(x.batches, 0), coalesce(x.qty, 0), coalesce(x.value, 0), coalesce(x.no_cost, 0),
         r.cancelled_at is not null, r.cancel_reason,
         count(*) over ()
  from public.pharmacy_receipts r
  join public.pharmacy_suppliers su on su.id = r.supplier_id
  left join public.profiles pr on pr.id = r.received_by
  left join lateral (
    select count(distinct m.batch_id)::int as batches, sum(m.quantity)::bigint as qty,
           round(sum(m.quantity * coalesce(m.unit_cost, 0)))::bigint as value,
           (count(*) filter (where m.unit_cost is null))::int as no_cost
    from public.pharmacy_stock_movements m
    where m.receipt_id = r.id and m.movement_type = 'RECEIPT'
  ) x on true
  where r.facility_id = p_facility_id
    and r.received_on between p_from and p_to
    and (p_supplier_id is null or r.supplier_id = p_supplier_id)
  order by r.received_on desc, r.receipt_number desc
  limit v_limit;
end;
$$;
comment on function public.pharmacy_receipt_report is
  'Réceptions d''une période (justificatifs, lots, valeur, annulation), filtrables par fournisseur (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- Journal des mouvements sur une période : réceptions, sorties, retours, pertes et casses,
-- ajustements… filtrable par type, produit et utilisateur (historique par utilisateur).
-- Sans données patient : une sortie pour un patient affiche seulement le service, et le motif
-- ou la référence des mouvements liés aux soins (sortie pour un patient, retour, destruction
-- d'un retour refusé) ne s'affiche qu'avec le droit pharmacy.patient_reports.
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_movement_report(
  p_facility_id uuid,
  p_from        date,
  p_to          date,
  p_types       text[]  default null,
  p_product_id  uuid    default null,
  p_user_id     uuid    default null,
  p_limit       integer default 1000
)
returns table (
  movement_id        uuid,
  performed_at       timestamptz,
  movement_type      varchar,
  product_id         uuid,
  product_code       varchar,
  product_name       varchar,
  batch_number       varchar,
  expiry_date        date,
  quantity           integer,
  unit_cost          numeric,
  movement_value     bigint,
  cost_missing       boolean,
  reason             varchar,
  occurred_on        date,
  document_reference varchar,
  performed_by       uuid,
  performed_by_name  varchar,
  service_name       varchar,
  supplier_name      varchar,
  receipt_number     varchar,
  request_number     varchar,
  handover_number    varchar,
  return_number      varchar,
  inventory_number   varchar,
  total_count        bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_start   timestamptz;
  v_end     timestamptz;
  v_limit   integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
  v_nominal boolean;
begin
  perform app.check_pharmacy_report(p_facility_id, p_from, p_to);
  if p_types is not null and exists (
       select 1 from unnest(p_types) t
       where t is null or t not in ('RECEIPT', 'RECEIPT_CANCEL', 'ISSUE_SERVICE', 'ISSUE_PATIENT', 'SERVICE_RETURN',
                                    'TRANSFER_OUT', 'TRANSFER_IN', 'LOSS', 'DAMAGE', 'EXPIRY', 'RECALL', 'ADJUSTMENT')) then
    raise exception 'Type de mouvement inconnu.' using errcode = '22023';
  end if;
  v_nominal := app.has_permission('pharmacy.patient_reports', p_facility_id);
  v_start := app.org_day_start(v_org, p_from);
  v_end   := app.org_day_start(v_org, p_to + 1);
  return query
  with mv as (
    select m.*, b.batch_number, b.expiry_date,
           app.pharmacy_movement_cost(m.movement_type, m.unit_cost, m.receipt_id, m.batch_id, b.unit_cost) as cost,
           (m.movement_type = 'ISSUE_PATIENT' or m.return_id is not null) as care_linked
    from public.pharmacy_stock_movements m
    join public.pharmacy_batches b on b.id = m.batch_id
    where m.facility_id = p_facility_id
      and m.performed_at >= v_start and m.performed_at < v_end
      and (p_types is null or m.movement_type = any (p_types))
      and (p_product_id is null or m.product_id = p_product_id)
      and (p_user_id is null or m.performed_by = p_user_id)
  )
  select m.id, m.performed_at, m.movement_type, p.id, p.code, p.name, m.batch_number, m.expiry_date, m.quantity,
         m.cost, round(m.quantity * coalesce(m.cost, 0))::bigint, m.cost is null,
         case when m.care_linked and not v_nominal then null else m.reason end,
         m.occurred_on,
         case when m.care_linked and not v_nominal then null else m.document_reference end,
         m.performed_by, pr.display_name,
         sv.name, su.name, rc.receipt_number, rq.request_number, h.handover_number, ret.return_number,
         inv.inventory_number,
         count(*) over ()
  from mv m
  join public.pharmacy_products p on p.id = m.product_id
  left join public.profiles pr on pr.id = m.performed_by
  left join public.pharmacy_returns ret on ret.id = m.return_id
  left join public.pharmacy_request_items ri on ri.id = coalesce(m.request_item_id, ret.request_item_id)
  left join public.pharmacy_requests rq on rq.id = ri.request_id
  left join public.services sv on sv.id = rq.service_id
  left join public.pharmacy_handovers h on h.id = m.handover_id
  left join public.pharmacy_receipts rc on rc.id = m.receipt_id
  left join public.pharmacy_suppliers su on su.id = rc.supplier_id
  left join public.pharmacy_inventory_lines il on il.id = m.inventory_line_id
  left join public.pharmacy_inventories inv on inv.id = il.inventory_id
  order by m.performed_at desc, m.id
  limit v_limit;
end;
$$;
comment on function public.pharmacy_movement_report is
  'Journal des mouvements de stock d''une période, filtrable par type, produit et utilisateur (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- Sorties par service : par service et par produit, quantités remises, retournées et nettes,
-- valeur nette au coût de la sortie. Un retour refusé compte comme retour (le produit est
-- revenu à la pharmacie) ; sa destruction figure dans les pertes et casses. Un retour de la
-- période pour une remise antérieure peut rendre la quantité nette négative.
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_service_issue_report(p_facility_id uuid, p_from date, p_to date)
returns table (
  service_id        uuid,
  service_name      varchar,
  product_id        uuid,
  product_code      varchar,
  product_name      varchar,
  dispensing_unit   varchar,
  quantity_issued   bigint,
  quantity_returned bigint,
  quantity_net      bigint,
  net_value         bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_start timestamptz;
  v_end   timestamptz;
begin
  perform app.check_pharmacy_report(p_facility_id, p_from, p_to);
  v_start := app.org_day_start(v_org, p_from);
  v_end   := app.org_day_start(v_org, p_to + 1);
  return query
  select sv.id, sv.name, p.id, p.code, p.name, p.dispensing_unit,
         coalesce(-sum(m.quantity) filter (where m.movement_type in ('ISSUE_SERVICE', 'ISSUE_PATIENT')), 0)::bigint,
         coalesce(sum(m.quantity) filter (where m.movement_type = 'SERVICE_RETURN'), 0)::bigint,
         (-sum(m.quantity))::bigint,
         round(-sum(m.quantity * coalesce(m.unit_cost, b.unit_cost, 0)))::bigint
  from public.pharmacy_stock_movements m
  join public.pharmacy_products p on p.id = m.product_id
  join public.pharmacy_batches b on b.id = m.batch_id
  left join public.pharmacy_returns ret on ret.id = m.return_id
  join public.pharmacy_request_items ri on ri.id = coalesce(m.request_item_id, ret.request_item_id)
  join public.pharmacy_requests rq on rq.id = ri.request_id
  join public.services sv on sv.id = rq.service_id
  where m.facility_id = p_facility_id
    and m.movement_type in ('ISSUE_SERVICE', 'ISSUE_PATIENT', 'SERVICE_RETURN')
    and m.performed_at >= v_start and m.performed_at < v_end
  group by sv.id, sv.name, p.id, p.code, p.name, p.dispensing_unit
  order by sv.name, p.name;
end;
$$;
comment on function public.pharmacy_service_issue_report is
  'Sorties de la pharmacie par service et par produit sur une période, retours déduits (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- Consommations par patient : les administrations enregistrées (hors « saisies par erreur »),
-- avec le lot, la valeur (coût de la remise) et l'acte. Données de santé nominatives : exige
-- pharmacy.patient_reports et patient.view.
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_patient_consumption_report(
  p_facility_id uuid,
  p_from        date,
  p_to          date,
  p_patient_id  uuid    default null,
  p_limit       integer default 1000
)
returns table (
  administration_id    uuid,
  administered_at      timestamptz,
  patient_id           uuid,
  patient_number       varchar,
  patient_name         text,
  product_id           uuid,
  product_code         varchar,
  product_name         varchar,
  dispensing_unit      varchar,
  batch_number         varchar,
  quantity             integer,
  unit_cost            numeric,
  consumption_value    bigint,
  act_kind             text,
  act_number           varchar,
  service_name         varchar,
  administered_by      uuid,
  administered_by_name varchar,
  total_count          bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_start timestamptz;
  v_end   timestamptz;
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
begin
  perform app.check_pharmacy_report(p_facility_id, p_from, p_to);
  if not (app.has_permission('pharmacy.patient_reports', p_facility_id)
          and app.has_permission('patient.view', p_facility_id)) then
    raise exception 'L''état des consommations par patient (données de santé) est réservé au pharmacien.'
      using errcode = '42501';
  end if;
  v_start := app.org_day_start(v_org, p_from);
  v_end   := app.org_day_start(v_org, p_to + 1);
  return query
  with a as (
    select x.*, b.batch_number,
           app.pharmacy_administration_cost(x.request_item_id, x.batch_id, b.unit_cost) as cost
    from public.pharmacy_administrations x
    join public.pharmacy_batches b on b.id = x.batch_id
    where x.facility_id = p_facility_id
      and x.status = 'RECORDED'
      and x.administered_at >= v_start and x.administered_at < v_end
      and (p_patient_id is null or x.patient_id = p_patient_id)
  )
  select a.id, a.administered_at, pt.id, pt.patient_number,
         btrim(pt.last_name || ' ' || pt.first_name), p.id, p.code, p.name, p.dispensing_unit, a.batch_number,
         a.quantity, a.cost, round(a.quantity * coalesce(a.cost, 0))::bigint,
         case when a.surgery_id is not null then 'SURGERY'
              when a.delivery_id is not null then 'DELIVERY'
              when a.encounter_id is not null then 'ENCOUNTER'
              else 'NONE' end,
         coalesce(sg.surgery_number, dl.delivery_number, en.encounter_number),
         sv.name, a.administered_by, pr.display_name,
         count(*) over ()
  from a
  join public.patients pt on pt.id = a.patient_id
  join public.pharmacy_products p on p.id = a.product_id
  join public.pharmacy_request_items ri on ri.id = a.request_item_id
  join public.pharmacy_requests rq on rq.id = ri.request_id
  join public.services sv on sv.id = rq.service_id
  left join public.surgeries sg on sg.id = a.surgery_id
  left join public.deliveries dl on dl.id = a.delivery_id
  left join public.encounters en on en.id = a.encounter_id
  left join public.profiles pr on pr.id = a.administered_by
  order by pt.last_name, pt.first_name, a.administered_at, a.id
  limit v_limit;
end;
$$;
comment on function public.pharmacy_patient_consumption_report is
  'Consommations (administrations) par patient sur une période (pharmacy.patient_reports et patient.view).';

-- -----------------------------------------------------------------------------
-- Consommations par acte ou prestation : administrations regroupées par type d'acte
-- (intervention par geste opératoire, accouchement, consultation, sans acte) et par produit,
-- avec le nombre d'actes concernés (0 pour « sans acte »). Sans données nominatives.
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_act_consumption_report(p_facility_id uuid, p_from date, p_to date)
returns table (
  act_kind          text,
  procedure_id      uuid,
  procedure_name    varchar,
  product_id        uuid,
  product_code      varchar,
  product_name      varchar,
  dispensing_unit   varchar,
  act_count         bigint,
  quantity          bigint,
  consumption_value bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_start timestamptz;
  v_end   timestamptz;
begin
  perform app.check_pharmacy_report(p_facility_id, p_from, p_to);
  v_start := app.org_day_start(v_org, p_from);
  v_end   := app.org_day_start(v_org, p_to + 1);
  return query
  with a as (
    select case when x.surgery_id is not null then 'SURGERY'
                when x.delivery_id is not null then 'DELIVERY'
                when x.encounter_id is not null then 'ENCOUNTER'
                else 'NONE' end as kind,
           coalesce(x.surgery_id, x.delivery_id, x.encounter_id) as act_id,
           sg.procedure_id, x.product_id, x.quantity,
           round(x.quantity * coalesce(app.pharmacy_administration_cost(x.request_item_id, x.batch_id, b.unit_cost), 0))
             as value
    from public.pharmacy_administrations x
    join public.pharmacy_batches b on b.id = x.batch_id
    left join public.surgeries sg on sg.id = x.surgery_id
    where x.facility_id = p_facility_id
      and x.status = 'RECORDED'
      and x.administered_at >= v_start and x.administered_at < v_end
  )
  select a.kind, sp.id, sp.name, p.id, p.code, p.name, p.dispensing_unit,
         count(distinct a.act_id), sum(a.quantity)::bigint, sum(a.value)::bigint
  from a
  join public.pharmacy_products p on p.id = a.product_id
  left join public.surgical_procedures sp on sp.id = a.procedure_id
  group by a.kind, sp.id, sp.name, p.id, p.code, p.name, p.dispensing_unit
  order by case a.kind when 'SURGERY' then 1 when 'DELIVERY' then 2 when 'ENCOUNTER' then 3 else 4 end,
           sp.name nulls last, p.name;
end;
$$;
comment on function public.pharmacy_act_consumption_report is
  'Consommations par type d''acte (geste opératoire, accouchement, consultation) et par produit sur une période (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- Ajustements d'inventaire : lignes des inventaires validés dans la période (quantités
-- théorique et comptée, écart, valeur, motif, catégorie, qui a compté, ouvert et validé).
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_inventory_report(
  p_facility_id      uuid,
  p_from             date,
  p_to               date,
  p_differences_only boolean default false,
  p_limit            integer default 1000
)
returns table (
  inventory_id         uuid,
  inventory_number     varchar,
  scope                varchar,
  counted_on           date,
  started_by_name      varchar,
  approved_by_name     varchar,
  approved_at          timestamptz,
  line_id              uuid,
  product_code         varchar,
  product_name         varchar,
  batch_number         varchar,
  expiry_date          date,
  theoretical_quantity integer,
  counted_quantity     integer,
  difference           integer,
  unit_cost            numeric,
  difference_value     bigint,
  variance_category    varchar,
  reason               varchar,
  counted_by_name      varchar,
  counted_at           timestamptz,
  total_count          bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_start timestamptz;
  v_end   timestamptz;
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
begin
  perform app.check_pharmacy_report(p_facility_id, p_from, p_to);
  v_start := app.org_day_start(v_org, p_from);
  v_end   := app.org_day_start(v_org, p_to + 1);
  return query
  select i.id, i.inventory_number, i.scope, i.counted_on, ps.display_name, pa.display_name, i.approved_at,
         l.id, p.code, p.name, b.batch_number, b.expiry_date, l.theoretical_quantity, l.counted_quantity,
         l.difference, l.unit_cost, round(coalesce(l.difference_value, 0))::bigint, l.variance_category, l.reason,
         pc.display_name, l.counted_at,
         count(*) over ()
  from public.pharmacy_inventories i
  join public.pharmacy_inventory_lines l on l.inventory_id = i.id
  join public.pharmacy_products p on p.id = l.product_id
  join public.pharmacy_batches b on b.id = l.batch_id
  left join public.profiles ps on ps.id = i.started_by
  left join public.profiles pa on pa.id = i.approved_by
  left join public.profiles pc on pc.id = l.counted_by
  where i.facility_id = p_facility_id
    and i.status = 'APPROVED'
    and i.approved_at >= v_start and i.approved_at < v_end
    and (not coalesce(p_differences_only, false) or coalesce(l.difference, 0) <> 0)
  order by i.approved_at desc, p.name, b.batch_number, l.id
  limit v_limit;
end;
$$;
comment on function public.pharmacy_inventory_report is
  'Lignes des inventaires validés sur une période, avec écarts, valeurs, motifs et intervenants (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- Tableau de bord : indicateurs du jour et de la période.
--   Du jour : valeur du stock utilisable (= état du stock), valeur bloquée et périmée encore en
--   stock, produits actifs, ruptures, sous le minimum (ruptures comprises, comme l'état du
--   stock), lots proches de la péremption (utilisables), périmés, bloqués, lots sans coût
--   connu, demandes à valider et à servir, inventaires en cours.
--   De la période : pertes et casses (perte, casse, péremption, rappel, retour refusé),
--   ajustements d'inventaire (net), réceptions (net des annulations), sorties par service.
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_dashboard(p_facility_id uuid, p_from date, p_to date)
returns table (
  stock_value             bigint,
  blocked_value           bigint,
  expired_value           bigint,
  active_product_count    integer,
  out_of_stock_count      integer,
  below_minimum_count     integer,
  expiring_batch_count    integer,
  expired_batch_count     integer,
  blocked_batch_count     integer,
  uncosted_batch_count    integer,
  submitted_request_count integer,
  to_serve_request_count  integer,
  open_inventory_count    integer,
  loss_value              bigint,
  adjustment_value        bigint,
  receipt_value           bigint,
  service_issues          jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_today date := app.org_today(v_org);
  v_alert integer := app.pharmacy_expiry_alert_days(v_org);
  v_start timestamptz;
  v_end   timestamptz;
begin
  perform app.check_pharmacy_report(p_facility_id, p_from, p_to);
  v_start := app.org_day_start(v_org, p_from);
  v_end   := app.org_day_start(v_org, p_to + 1);
  return query
  with st as (
    select coalesce(sum(s.stock_value), 0)::bigint as value,
           (count(*) filter (where s.status = 'ACTIVE'))::int as active,
           (count(*) filter (where s.out_of_stock))::int as rupture,
           (count(*) filter (where s.below_minimum))::int as below
    from public.pharmacy_stock(p_facility_id) s
  ), bt as (
    select (count(*) filter (where b.status = 'AVAILABLE' and b.expiry_date between v_today and v_today + v_alert))::int
             as expiring,
           (count(*) filter (where b.expiry_date < v_today))::int as expired,
           (count(*) filter (where b.status <> 'AVAILABLE' and b.expiry_date >= v_today))::int as blocked,
           (count(*) filter (where b.unit_cost is null))::int as uncosted,
           round(coalesce(sum(b.quantity_available * coalesce(b.unit_cost, 0))
                            filter (where b.expiry_date < v_today), 0))::bigint as expired_value,
           round(coalesce(sum(b.quantity_available * coalesce(b.unit_cost, 0))
                            filter (where b.status <> 'AVAILABLE' and b.expiry_date >= v_today), 0))::bigint
             as blocked_value
    from public.pharmacy_batches b
    where b.facility_id = p_facility_id and b.quantity_available > 0
  ), rq as (
    select (count(*) filter (where r.status = 'SUBMITTED'))::int as submitted,
           (count(*) filter (where r.status in ('APPROVED', 'PARTIALLY_SERVED')))::int as to_serve
    from public.pharmacy_requests r
    where r.facility_id = p_facility_id and r.status in ('SUBMITTED', 'APPROVED', 'PARTIALLY_SERVED')
  ), mv as (
    select round(coalesce(-sum(x.quantity * coalesce(x.cost, 0))
                   filter (where x.movement_type in ('LOSS', 'DAMAGE', 'EXPIRY', 'RECALL')), 0))::bigint as loss,
           round(coalesce(sum(x.quantity * coalesce(x.cost, 0))
                   filter (where x.movement_type = 'ADJUSTMENT'), 0))::bigint as adjustment,
           round(coalesce(sum(x.quantity * coalesce(x.cost, 0))
                   filter (where x.movement_type in ('RECEIPT', 'RECEIPT_CANCEL')), 0))::bigint as receipt
    from (
      select m.movement_type, m.quantity,
             app.pharmacy_movement_cost(m.movement_type, m.unit_cost, m.receipt_id, m.batch_id, b.unit_cost) as cost
      from public.pharmacy_stock_movements m
      join public.pharmacy_batches b on b.id = m.batch_id
      where m.facility_id = p_facility_id
        and m.movement_type in ('LOSS', 'DAMAGE', 'EXPIRY', 'RECALL', 'ADJUSTMENT', 'RECEIPT', 'RECEIPT_CANCEL')
        and m.performed_at >= v_start and m.performed_at < v_end
    ) x
  ), sv as (
    select coalesce(jsonb_agg(jsonb_build_object('service_id', x.service_id, 'service_name', x.service_name,
                                                 'quantity', x.qty, 'value', x.value)
                              order by x.value desc, x.service_name), '[]'::jsonb) as issues
    from (
      select r.service_id, s.name as service_name, sum(-m.quantity)::bigint as qty,
             round(sum(-m.quantity * coalesce(m.unit_cost, b.unit_cost, 0)))::bigint as value
      from public.pharmacy_stock_movements m
      join public.pharmacy_batches b on b.id = m.batch_id
      left join public.pharmacy_returns ret on ret.id = m.return_id
      join public.pharmacy_request_items ri on ri.id = coalesce(m.request_item_id, ret.request_item_id)
      join public.pharmacy_requests r on r.id = ri.request_id
      join public.services s on s.id = r.service_id
      where m.facility_id = p_facility_id
        and m.movement_type in ('ISSUE_SERVICE', 'ISSUE_PATIENT', 'SERVICE_RETURN')
        and m.performed_at >= v_start and m.performed_at < v_end
      group by r.service_id, s.name
    ) x
  )
  select st.value, bt.blocked_value, bt.expired_value, st.active, st.rupture, st.below,
         bt.expiring, bt.expired, bt.blocked, bt.uncosted,
         rq.submitted, rq.to_serve,
         (select count(*)::int from public.pharmacy_inventories i
           where i.facility_id = p_facility_id and i.status in ('OPEN', 'SUBMITTED')),
         mv.loss, mv.adjustment, mv.receipt, sv.issues
  from st, bt, rq, mv, sv;
end;
$$;
comment on function public.pharmacy_dashboard is
  'Tableau de bord de la pharmacie : indicateurs du jour et de la période (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution (utilisateurs connectés seulement)
-- -----------------------------------------------------------------------------
revoke all on function
  public.pharmacy_batch_report(uuid, text, integer),
  public.pharmacy_receipt_report(uuid, date, date, uuid, integer),
  public.pharmacy_movement_report(uuid, date, date, text[], uuid, uuid, integer),
  public.pharmacy_service_issue_report(uuid, date, date),
  public.pharmacy_patient_consumption_report(uuid, date, date, uuid, integer),
  public.pharmacy_act_consumption_report(uuid, date, date),
  public.pharmacy_inventory_report(uuid, date, date, boolean, integer),
  public.pharmacy_dashboard(uuid, date, date)
  from public, anon, service_role;
grant execute on function
  public.pharmacy_batch_report(uuid, text, integer),
  public.pharmacy_receipt_report(uuid, date, date, uuid, integer),
  public.pharmacy_movement_report(uuid, date, date, text[], uuid, uuid, integer),
  public.pharmacy_service_issue_report(uuid, date, date),
  public.pharmacy_patient_consumption_report(uuid, date, date, uuid, integer),
  public.pharmacy_act_consumption_report(uuid, date, date),
  public.pharmacy_inventory_report(uuid, date, date, boolean, integer),
  public.pharmacy_dashboard(uuid, date, date)
  to authenticated;
