-- =============================================================================
-- Pharmacie (5e tranche : états et tableau de bord) — note de conception révisée v2.0, §15.
-- Lecture seule : aucune table nouvelle. Le droit pharmacy.reports ouvre les états à la
-- direction, aux finances et au pharmacien, sans droit de modifier le stock. L'état des
-- consommations par patient exige en plus patient.view (données de santé).
-- Les périodes sont des dates du fuseau de l'organisation (du … au … inclus, 366 jours au plus).
-- Les valeurs sont au coût d'acquisition du lot (francs CFA, arrondis à l'unité).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droit
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('pharmacy.reports', 'pharmacy', 'reports', 'Consulter les états et le tableau de bord de la pharmacie');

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

revoke all on function app.check_pharmacy_report(uuid, date, date), app.org_day_start(uuid, date)
  from public, anon, service_role;
grant execute on function app.check_pharmacy_report(uuid, date, date), app.org_day_start(uuid, date)
  to authenticated;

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
--   ALL tous les lots encore en stock ; EXPIRED périmés ; EXPIRING proches de la péremption
--   (délai paramétré) ; BLOCKED en quarantaine, suspendus, rappelés ou détériorés.
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_batch_report(p_facility_id uuid, p_filter text default 'ALL')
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
  supplier_name   varchar,
  receipt_number  varchar,
  received_on     date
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
begin
  perform app.check_pharmacy_report(p_facility_id, v_today, v_today);
  if v_filter not in ('ALL', 'EXPIRED', 'EXPIRING', 'BLOCKED') then
    raise exception 'Filtre inconnu : choisissez tous les lots, périmés, proches de la péremption ou bloqués.'
      using errcode = '22023';
  end if;
  return query
  select b.id, p.id, p.code, p.name, p.dispensing_unit, b.batch_number, b.expiry_date,
         (b.expiry_date - v_today)::int, b.status, b.quantity_available, b.unit_cost,
         round(b.quantity_available * coalesce(b.unit_cost, 0))::bigint,
         su.name, rc.receipt_number, rc.received_on
  from public.pharmacy_batches b
  join public.pharmacy_products p on p.id = b.product_id
  left join public.pharmacy_receipts rc on rc.id = b.receipt_id
  left join public.pharmacy_suppliers su on su.id = b.supplier_id
  where b.facility_id = p_facility_id
    and b.quantity_available > 0
    and case v_filter
          when 'EXPIRED'  then b.expiry_date < v_today
          when 'EXPIRING' then b.expiry_date between v_today and v_today + v_alert
          when 'BLOCKED'  then b.status <> 'AVAILABLE' and b.expiry_date >= v_today
          else true end
  order by b.expiry_date, p.name, b.batch_number;
end;
$$;
comment on function public.pharmacy_batch_report is
  'État des lots en stock (tous, périmés, proches de la péremption, bloqués), valorisés au coût d''acquisition (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- Journal des mouvements sur une période : réceptions, sorties, retours, pertes et casses,
-- ajustements… filtrable par type, produit et utilisateur (historique par utilisateur).
-- Sans données patient : une sortie pour un patient affiche seulement le service.
-- Au plus p_limit lignes (5000 au maximum), les plus récentes d'abord ; total_count donne le
-- nombre total de lignes correspondantes pour signaler une liste tronquée.
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_movement_report(
  p_facility_id uuid,
  p_from        date,
  p_to          date,
  p_types       text[] default null,
  p_product_id  uuid   default null,
  p_user_id     uuid   default null,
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
  v_org   uuid := app.current_organization_id();
  v_start timestamptz;
  v_end   timestamptz;
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 5000);
begin
  perform app.check_pharmacy_report(p_facility_id, p_from, p_to);
  if p_types is not null and exists (
       select 1 from unnest(p_types) t
       where t is null or t not in ('RECEIPT', 'RECEIPT_CANCEL', 'ISSUE_SERVICE', 'ISSUE_PATIENT', 'SERVICE_RETURN',
                                    'TRANSFER_OUT', 'TRANSFER_IN', 'LOSS', 'DAMAGE', 'EXPIRY', 'RECALL', 'ADJUSTMENT')) then
    raise exception 'Type de mouvement inconnu.' using errcode = '22023';
  end if;
  v_start := app.org_day_start(v_org, p_from);
  v_end   := app.org_day_start(v_org, p_to + 1);
  return query
  select m.id, m.performed_at, m.movement_type, p.id, p.code, p.name, b.batch_number, b.expiry_date, m.quantity,
         coalesce(m.unit_cost, b.unit_cost),
         round(m.quantity * coalesce(m.unit_cost, b.unit_cost, 0))::bigint,
         m.reason, m.occurred_on, m.document_reference, m.performed_by, pr.display_name,
         sv.name, su.name, rc.receipt_number, rq.request_number, h.handover_number, ret.return_number,
         inv.inventory_number,
         count(*) over ()
  from public.pharmacy_stock_movements m
  join public.pharmacy_products p on p.id = m.product_id
  join public.pharmacy_batches b on b.id = m.batch_id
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
  where m.facility_id = p_facility_id
    and m.performed_at >= v_start and m.performed_at < v_end
    and (p_types is null or m.movement_type = any (p_types))
    and (p_product_id is null or m.product_id = p_product_id)
    and (p_user_id is null or m.performed_by = p_user_id)
  order by m.performed_at desc, m.id
  limit v_limit;
end;
$$;
comment on function public.pharmacy_movement_report is
  'Journal des mouvements de stock d''une période, filtrable par type, produit et utilisateur (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- Sorties par service : par service et par produit, quantités remises, retournées et nettes,
-- valeur nette au coût d'acquisition. Un retour refusé compte comme retour (le produit est
-- revenu à la pharmacie) ; sa destruction figure dans les pertes et casses.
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
-- avec le lot, la valeur et l'acte. Données de santé : exige aussi patient.view.
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_patient_consumption_report(
  p_facility_id uuid,
  p_from        date,
  p_to          date,
  p_patient_id  uuid default null
)
returns table (
  administration_id  uuid,
  administered_at    timestamptz,
  patient_id         uuid,
  patient_number     varchar,
  patient_name       text,
  product_id         uuid,
  product_code       varchar,
  product_name       varchar,
  dispensing_unit    varchar,
  batch_number       varchar,
  quantity           integer,
  unit_cost          numeric,
  consumption_value  bigint,
  act_kind           text,
  act_number         varchar,
  service_name       varchar,
  administered_by    uuid,
  administered_by_name varchar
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
  if not app.has_permission('patient.view', p_facility_id) then
    raise exception 'L''état des consommations par patient est réservé aux personnes autorisées à voir les dossiers patients.'
      using errcode = '42501';
  end if;
  v_start := app.org_day_start(v_org, p_from);
  v_end   := app.org_day_start(v_org, p_to + 1);
  return query
  select a.id, a.administered_at, pt.id, pt.patient_number,
         btrim(pt.last_name || ' ' || pt.first_name), p.id, p.code, p.name, p.dispensing_unit, b.batch_number,
         a.quantity, b.unit_cost, round(a.quantity * coalesce(b.unit_cost, 0))::bigint,
         case when a.surgery_id is not null then 'SURGERY'
              when a.delivery_id is not null then 'DELIVERY'
              when a.encounter_id is not null then 'ENCOUNTER'
              else 'NONE' end,
         coalesce(sg.surgery_number, dl.delivery_number, en.encounter_number),
         sv.name, a.administered_by, pr.display_name
  from public.pharmacy_administrations a
  join public.patients pt on pt.id = a.patient_id
  join public.pharmacy_products p on p.id = a.product_id
  join public.pharmacy_batches b on b.id = a.batch_id
  join public.pharmacy_request_items ri on ri.id = a.request_item_id
  join public.pharmacy_requests rq on rq.id = ri.request_id
  join public.services sv on sv.id = rq.service_id
  left join public.surgeries sg on sg.id = a.surgery_id
  left join public.deliveries dl on dl.id = a.delivery_id
  left join public.encounters en on en.id = a.encounter_id
  left join public.profiles pr on pr.id = a.administered_by
  where a.facility_id = p_facility_id
    and a.status = 'RECORDED'
    and a.administered_at >= v_start and a.administered_at < v_end
    and (p_patient_id is null or a.patient_id = p_patient_id)
  order by pt.last_name, pt.first_name, a.administered_at;
end;
$$;
comment on function public.pharmacy_patient_consumption_report is
  'Consommations (administrations) par patient sur une période (pharmacy.reports et patient.view).';

-- -----------------------------------------------------------------------------
-- Consommations par acte ou prestation : administrations regroupées par type d'acte
-- (intervention par geste opératoire, accouchement, consultation, sans acte) et par produit,
-- avec le nombre d'actes concernés. Sans données nominatives.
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
           sg.procedure_id, x.product_id, x.quantity, x.quantity * coalesce(b.unit_cost, 0) as value
    from public.pharmacy_administrations x
    join public.pharmacy_batches b on b.id = x.batch_id
    left join public.surgeries sg on sg.id = x.surgery_id
    where x.facility_id = p_facility_id
      and x.status = 'RECORDED'
      and x.administered_at >= v_start and x.administered_at < v_end
  )
  select a.kind, sp.id, sp.name, p.id, p.code, p.name, p.dispensing_unit,
         count(distinct a.act_id), sum(a.quantity)::bigint, round(sum(a.value))::bigint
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
  p_facility_id     uuid,
  p_from            date,
  p_to              date,
  p_differences_only boolean default false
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
  counted_at           timestamptz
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
  select i.id, i.inventory_number, i.scope, i.counted_on, ps.display_name, pa.display_name, i.approved_at,
         l.id, p.code, p.name, b.batch_number, b.expiry_date, l.theoretical_quantity, l.counted_quantity,
         l.difference, l.unit_cost, round(coalesce(l.difference_value, 0))::bigint, l.variance_category, l.reason,
         pc.display_name, l.counted_at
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
  order by i.approved_at desc, p.name, b.batch_number;
end;
$$;
comment on function public.pharmacy_inventory_report is
  'Lignes des inventaires validés sur une période, avec écarts, valeurs, motifs et intervenants (pharmacy.reports).';

-- -----------------------------------------------------------------------------
-- Tableau de bord : indicateurs du jour (valeur du stock, ruptures, sous le minimum, lots
-- proches de la péremption, périmés, bloqués, demandes et inventaires en cours) et de la période
-- (pertes et casses, ajustements, sorties par service).
-- -----------------------------------------------------------------------------
create or replace function public.pharmacy_dashboard(p_facility_id uuid, p_from date, p_to date)
returns table (
  stock_value           bigint,
  active_product_count  integer,
  out_of_stock_count    integer,
  below_minimum_count   integer,
  expiring_batch_count  integer,
  expired_batch_count   integer,
  blocked_batch_count   integer,
  expired_value         bigint,
  submitted_request_count integer,
  to_serve_request_count  integer,
  open_inventory_count  integer,
  loss_value            bigint,
  adjustment_value      bigint,
  receipt_value         bigint,
  service_issues        jsonb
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
           (count(*) filter (where s.below_minimum and not s.out_of_stock))::int as below
    from public.pharmacy_stock(p_facility_id) s
  ), bt as (
    select (count(*) filter (where b.status = 'AVAILABLE' and b.expiry_date between v_today and v_today + v_alert))::int
             as expiring,
           (count(*) filter (where b.expiry_date < v_today))::int as expired,
           (count(*) filter (where b.status <> 'AVAILABLE' and b.expiry_date >= v_today))::int as blocked,
           round(coalesce(sum(b.quantity_available * coalesce(b.unit_cost, 0))
                            filter (where b.expiry_date < v_today), 0))::bigint as expired_value
    from public.pharmacy_batches b
    where b.facility_id = p_facility_id and b.quantity_available > 0
  ), rq as (
    select (count(*) filter (where r.status = 'SUBMITTED'))::int as submitted,
           (count(*) filter (where r.status in ('APPROVED', 'PARTIALLY_SERVED')))::int as to_serve
    from public.pharmacy_requests r
    where r.facility_id = p_facility_id and r.status in ('SUBMITTED', 'APPROVED', 'PARTIALLY_SERVED')
  ), mv as (
    select round(coalesce(-sum(m.quantity * coalesce(m.unit_cost, b.unit_cost, 0))
                   filter (where m.movement_type in ('LOSS', 'DAMAGE', 'EXPIRY', 'RECALL')), 0))::bigint as loss,
           round(coalesce(sum(m.quantity * coalesce(m.unit_cost, b.unit_cost, 0))
                   filter (where m.movement_type = 'ADJUSTMENT'), 0))::bigint as adjustment,
           round(coalesce(sum(m.quantity * coalesce(m.unit_cost, b.unit_cost, 0))
                   filter (where m.movement_type in ('RECEIPT', 'RECEIPT_CANCEL')), 0))::bigint as receipt
    from public.pharmacy_stock_movements m
    join public.pharmacy_batches b on b.id = m.batch_id
    where m.facility_id = p_facility_id
      and m.performed_at >= v_start and m.performed_at < v_end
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
  select st.value, st.active, st.rupture, st.below, bt.expiring, bt.expired, bt.blocked, bt.expired_value,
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
  public.pharmacy_batch_report(uuid, text),
  public.pharmacy_movement_report(uuid, date, date, text[], uuid, uuid, integer),
  public.pharmacy_service_issue_report(uuid, date, date),
  public.pharmacy_patient_consumption_report(uuid, date, date, uuid),
  public.pharmacy_act_consumption_report(uuid, date, date),
  public.pharmacy_inventory_report(uuid, date, date, boolean),
  public.pharmacy_dashboard(uuid, date, date)
  from public, anon, service_role;
grant execute on function
  public.pharmacy_batch_report(uuid, text),
  public.pharmacy_movement_report(uuid, date, date, text[], uuid, uuid, integer),
  public.pharmacy_service_issue_report(uuid, date, date),
  public.pharmacy_patient_consumption_report(uuid, date, date, uuid),
  public.pharmacy_act_consumption_report(uuid, date, date),
  public.pharmacy_inventory_report(uuid, date, date, boolean),
  public.pharmacy_dashboard(uuid, date, date)
  to authenticated;
