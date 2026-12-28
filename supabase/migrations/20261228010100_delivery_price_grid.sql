-- =============================================================================
-- Maternité : un prix par type d'accouchement (décision de Richo, 28/12)
--   Le catalogue des prix porte un forfait par mode ET par nombre d'enfants : voie basse 1 enfant,
--   voie basse 2 enfants, 3 enfants ou plus ; de même pour la voie basse assistée. Il remplace le
--   supplément par enfant en plus (ACC-SUPP, réponse n°37). Un enfant mort-né compte (décision du 28/12).
--   Césarienne : le bloc garde son forfait (payable avant l'opération) ; pour 2 enfants ou plus, la caisse
--   encaisse après la naissance un « complément césarienne » de la grille (décision du 28/12).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- La grille : (mode, nombre d'enfants) → acte du catalogue
-- -----------------------------------------------------------------------------
alter table public.delivery_forfaits add column baby_count smallint not null default 1;
alter table public.delivery_forfaits add constraint delivery_forfaits_baby_count_check check (baby_count between 1 and 3);
comment on column public.delivery_forfaits.baby_count is
  'Nombre d''enfants nés (vivants ou mort-nés) : 1, 2, ou 3 pour « 3 enfants ou plus ».';

-- Organisations déjà en service : les forfaits 2 et 3 enfants reprennent le prix d'aujourd'hui
-- (forfait + supplément × enfants en plus), que le directeur financier peut ensuite changer.
insert into public.service_catalog (organization_id, code, name, category, unit_price, insured_price, tax_rate)
select c.organization_id, c.code || '-' || n.k, left(c.name, 128) || n.label, c.category,
       c.unit_price + coalesce(s.unit_price, 0) * (n.k - 1),
       coalesce(c.insured_price, c.unit_price) + coalesce(s.insured_price, s.unit_price, 0) * (n.k - 1), c.tax_rate
from public.delivery_forfaits f
join public.service_catalog c on c.id = f.service_catalog_id
cross join (values (2, ', 2 enfants'), (3, ', 3 enfants ou plus')) as n (k, label)
left join public.delivery_forfaits sf on sf.organization_id = f.organization_id and sf.delivery_mode = 'EXTRA_BABY'
left join public.service_catalog s on s.id = sf.service_catalog_id
where f.delivery_mode in ('VAGINAL', 'ASSISTED')
  and not exists (select 1 from public.service_catalog x where x.organization_id = c.organization_id
                                                         and x.code = c.code || '-' || n.k);

-- Complément césarienne 2 et 3 enfants ou plus : le supplément d'aujourd'hui × enfants en plus. Sans
-- supplément, il est créé DÉSACTIVÉ (prix à fixer par le directeur financier avant d'être proposé).
insert into public.service_catalog (organization_id, code, name, category, unit_price, insured_price, is_active)
select o.organization_id, 'ACC-CES-' || n.k, 'Complément césarienne' || n.label || ' (s''ajoute au forfait du bloc)', 'MATERNITY',
       coalesce(s.unit_price, 15000) * (n.k - 1), coalesce(s.insured_price, s.unit_price, 15000) * (n.k - 1), s.id is not null
from (select distinct organization_id from public.delivery_forfaits) o
cross join (values (2, ', 2 enfants'), (3, ', 3 enfants ou plus')) as n (k, label)
left join public.delivery_forfaits sf on sf.organization_id = o.organization_id and sf.delivery_mode = 'EXTRA_BABY'
left join public.service_catalog s on s.id = sf.service_catalog_id
where not exists (select 1 from public.service_catalog x where x.organization_id = o.organization_id
                                                         and x.code = 'ACC-CES-' || n.k);

-- Le supplément disparaît : retiré de la grille et du catalogue (les factures passées le gardent).
update public.service_catalog c set is_active = false
where c.id in (select f.service_catalog_id from public.delivery_forfaits f where f.delivery_mode = 'EXTRA_BABY');
delete from public.delivery_forfaits where delivery_mode = 'EXTRA_BABY';

alter table public.delivery_forfaits drop constraint delivery_forfaits_delivery_mode_check;
alter table public.delivery_forfaits add constraint delivery_forfaits_delivery_mode_check
  check (delivery_mode in ('VAGINAL', 'ASSISTED', 'CESAREAN'));
-- Césarienne d'un seul enfant : le forfait du bloc suffit, pas de complément.
alter table public.delivery_forfaits add constraint delivery_forfaits_cesarean_complement
  check (delivery_mode <> 'CESAREAN' or baby_count >= 2);
alter table public.delivery_forfaits drop constraint delivery_forfaits_pkey;
alter table public.delivery_forfaits add constraint delivery_forfaits_pkey
  primary key (organization_id, delivery_mode, baby_count);

insert into public.delivery_forfaits (organization_id, delivery_mode, baby_count, service_catalog_id)
select f.organization_id, f.delivery_mode, n.k, x.id
from public.delivery_forfaits f
join public.service_catalog c on c.id = f.service_catalog_id
cross join (values (2), (3)) as n (k)
join public.service_catalog x on x.organization_id = c.organization_id and x.code = c.code || '-' || n.k
where f.baby_count = 1
on conflict do nothing;
insert into public.delivery_forfaits (organization_id, delivery_mode, baby_count, service_catalog_id)
select c.organization_id, 'CESAREAN', n.k, c.id
from (values (2), (3)) as n (k)
join public.service_catalog c on c.code = 'ACC-CES-' || n.k
where exists (select 1 from public.delivery_forfaits f where f.organization_id = c.organization_id)
on conflict do nothing;

comment on table public.delivery_forfaits is
  'Forfait (acte du catalogue des prix) de chaque accouchement selon le mode et le nombre d''enfants : voie basse simple ou assistée, et complément de césarienne pour 2 enfants ou plus (le forfait de la césarienne est facturé par le bloc).';

-- -----------------------------------------------------------------------------
-- Nombre d'enfants retenu pour le prix (1, 2, ou 3 = « 3 ou plus »)
-- -----------------------------------------------------------------------------
create or replace function app.delivery_baby_count(p_delivery_id uuid)
returns smallint
language sql
stable
set search_path = ''
as $$ select least(greatest(count(*), 1), 3)::smallint from public.newborns n where n.delivery_id = p_delivery_id $$;
revoke all on function app.delivery_baby_count(uuid) from public;

create or replace function app.baby_count_label(p_count integer)
returns text
language sql
immutable
set search_path = ''
as $$ select case p_count when 1 then '1 enfant' when 2 then '2 enfants' else '3 enfants ou plus' end $$;
revoke all on function app.baby_count_label(integer) from public;

create or replace function app.delivery_mode_label(p_mode text)
returns text
language sql
immutable
set search_path = ''
as $$ select case p_mode when 'VAGINAL' then 'voie basse' when 'ASSISTED' then 'voie basse assistée'
                         else 'complément de césarienne' end $$;
revoke all on function app.delivery_mode_label(text) from public;

-- Accouchement à facturer à la caisse de la maternité : voie basse née ici, ou césarienne de 2 enfants
-- ou plus née APRÈS l'arrivée du complément dans la grille (les césariennes passées sont réglées par le bloc).
create or replace function app.delivery_desk_billable(p_delivery public.deliveries)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_delivery.status in ('DELIVERED', 'CLOSED') and p_delivery.place_of_birth = 'FACILITY'
     and (p_delivery.delivery_mode in ('VAGINAL', 'ASSISTED')
          or (p_delivery.delivery_mode = 'CESAREAN' and app.delivery_baby_count(p_delivery.id) >= 2
              and p_delivery.delivered_at >= coalesce(
                    (select min(f.created_at) from public.delivery_forfaits f
                     where f.organization_id = p_delivery.organization_id and f.delivery_mode = 'CESAREAN'),
                    'infinity'::timestamptz)))
$$;
revoke all on function app.delivery_desk_billable(public.deliveries) from public;

-- Verrou et contrôles avant de facturer (redéfini) : une césarienne de 2 enfants ou plus se
-- facture ici (complément), une césarienne d'un enfant reste au bloc.
create or replace function app.lock_delivery_for_billing(p_delivery_id uuid, p_request_id uuid)
returns public.deliveries
language plpgsql
set search_path = ''
as $$
declare
  v_row     public.deliveries;
  v_invoice public.invoices;
begin
  select d.* into v_row from public.deliveries d
  where d.id = p_delivery_id and d.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cet accouchement est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('billing.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  -- Verrou : deux caisses ne facturent pas le même accouchement au même instant
  -- (ordre : accouchement, puis session de caisse).
  select d.* into v_row from public.deliveries d where d.id = p_delivery_id for no key update;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : la fonction de caisse rendra
  -- le même résultat ; elle doit concerner cet accouchement.
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.delivery_id is distinct from p_delivery_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % de ce forfait a été annulée entre-temps : rouvrez la facturation depuis la caisse.',
          v_invoice.invoice_number using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  if v_row.status not in ('DELIVERED', 'CLOSED') then
    raise exception '%', case v_row.status
      when 'IN_LABOR' then 'La naissance n''est pas encore enregistrée : rien à facturer pour l''instant.'
      else 'Cette admission s''est terminée sans accouchement : rien à facturer.' end
      using errcode = '22023';
  end if;
  if v_row.delivery_mode = 'CESAREAN' and not app.delivery_desk_billable(v_row) then
    raise exception 'Une césarienne se facture par le forfait du bloc opératoire.' using errcode = '22023';
  end if;
  if v_row.place_of_birth <> 'FACILITY' then
    raise exception 'L''enfant n''est pas né dans l''établissement : pas de forfait d''accouchement.' using errcode = '22023';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.delivery_id = p_delivery_id and i.status <> 'CANCELLED';
  if found then
    raise exception 'Cet accouchement est déjà facturé (%).', v_invoice.invoice_number using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_delivery_for_billing(uuid, uuid) from public;

-- Ligne de la facture : le forfait du mode et du nombre d'enfants.
create or replace function app.delivery_forfait_items(p_delivery public.deliveries)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_count   smallint := app.delivery_baby_count(p_delivery.id);
  v_service public.service_catalog;
begin
  if p_delivery.delivery_mode = 'CESAREAN' and not app.delivery_desk_billable(p_delivery) then
    raise exception 'Une césarienne se facture par le forfait du bloc opératoire.' using errcode = '22023';
  end if;
  select c.* into v_service from public.delivery_forfaits f
  join public.service_catalog c on c.id = f.service_catalog_id
  where f.organization_id = p_delivery.organization_id and f.delivery_mode = p_delivery.delivery_mode
    and f.baby_count = v_count;
  if not found then
    raise exception 'Pas de prix au catalogue pour cet accouchement (%, %) : prévenez le directeur financier.',
      app.delivery_mode_label(p_delivery.delivery_mode), app.baby_count_label(v_count) using errcode = '22023';
  end if;
  if not v_service.is_active then
    raise exception 'Le forfait de cet accouchement n''est plus proposé : prévenez le directeur financier.'
      using errcode = '22023';
  end if;
  return jsonb_build_array(jsonb_build_object('service_id', v_service.id, 'quantity', 1));
end;
$$;
revoke all on function app.delivery_forfait_items(public.deliveries) from public;

-- Contrôle des lignes : le forfait du mode et du nombre d'enfants de l'accouchement facturé.
create or replace function app.check_delivery_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_delivery_id uuid;
begin
  if exists (select 1 from public.delivery_forfaits f where f.service_catalog_id = new.service_id) then
    select i.delivery_id into v_delivery_id from public.invoices i where i.id = new.invoice_id;
    if v_delivery_id is null then
      raise exception 'Un forfait d''accouchement se facture depuis l''accouchement (liste « Forfaits d''accouchement à facturer » de la caisse).'
        using errcode = '22023';
    end if;
    if new.quantity <> 1 or not exists (
         select 1 from public.deliveries d
         join public.delivery_forfaits f on f.organization_id = d.organization_id and f.delivery_mode = d.delivery_mode
         where d.id = v_delivery_id and f.service_catalog_id = new.service_id
           and f.baby_count = app.delivery_baby_count(d.id)) then
      raise exception 'Ce forfait ne correspond pas à l''accouchement facturé.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.check_delivery_invoice_line() from public;

-- Avance à l'admission : plafond = part de la patiente sur le forfait le moins cher (inchangé).
create or replace function app.delivery_advance_limit(p_delivery public.deliveries)
returns integer
language sql
stable
set search_path = ''
as $$
  select min(x.line_total - x.insurer_amount)::integer
  from public.delivery_forfaits f join public.service_catalog c on c.id = f.service_catalog_id and c.is_active
  cross join lateral app.price_line(app.applicable_patient_insurance(p_delivery.patient_id, app.org_today(p_delivery.organization_id)), c.id, 1) x
  where f.organization_id = p_delivery.organization_id and f.delivery_mode in ('VAGINAL', 'ASSISTED')
$$;
revoke all on function app.delivery_advance_limit(public.deliveries) from public, anon, authenticated, service_role;

-- deliveries_to_bill (redéfinie) : le forfait du mode et du nombre d'enfants.
drop function public.deliveries_to_bill(uuid);
create function public.deliveries_to_bill(p_facility_id uuid)
returns table (
  delivery_id           uuid,
  delivery_number       varchar,
  delivery_mode         varchar,
  baby_count            smallint,
  delivered_at          timestamptz,
  discharged_at         timestamptz,
  discharge_destination varchar,
  patient_id            uuid,
  patient_number        varchar,
  patient_name          text,
  service_id            uuid,
  service_name          varchar,
  unit_price            integer,
  tax_rate              numeric,
  service_active        boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select d.id, d.delivery_number, d.delivery_mode, n.k, d.delivered_at, d.discharged_at, d.discharge_destination,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text,
         c.id, c.name, c.unit_price, c.tax_rate, c.is_active
  from public.deliveries d
  join public.patients pa on pa.id = d.patient_id
  cross join lateral (select app.delivery_baby_count(d.id) as k) n
  left join public.delivery_forfaits f on f.organization_id = d.organization_id and f.delivery_mode = d.delivery_mode
                                      and f.baby_count = n.k
  left join public.service_catalog c on c.id = f.service_catalog_id
  where d.facility_id = p_facility_id
    and app.delivery_desk_billable(d)
    and not exists (select 1 from public.invoices i where i.delivery_id = d.id and i.status <> 'CANCELLED')
  -- Sorties sans paiement d'abord (à relancer), puis les patientes encore hospitalisées.
  order by d.discharged_at is null, d.delivered_at, d.delivery_number;
end;
$$;
comment on function public.deliveries_to_bill is
  'Accouchements dont le forfait (voie basse, selon le mode et le nombre d''enfants) ou le complément de césarienne (2 enfants ou plus) n''est pas encore facturé (billing.create).';
revoke all on function public.deliveries_to_bill(uuid) from public, anon;
grant execute on function public.deliveries_to_bill(uuid) to authenticated;

-- delivery_billing (redéfinie, sinon identique) : une césarienne de 2 enfants ou plus a un complément à facturer.
create or replace function public.delivery_billing(p_delivery_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row     public.deliveries;
  v_invoice public.invoices;
  v_waived  integer;
  v_pending boolean;
begin
  select d.* into v_row from public.deliveries d
  where d.id = p_delivery_id and d.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.view', v_row.facility_id) then
    raise exception 'Cet accouchement est introuvable.' using errcode = 'P0002';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.delivery_id = p_delivery_id and i.status <> 'CANCELLED';
  if found then
    select coalesce(sum(w.amount) filter (where w.status = 'GRANTED'), 0)::int,
           bool_or(w.status = 'REQUESTED')
      into v_waived, v_pending
    from public.invoice_waivers w where w.invoice_id = v_invoice.id;
    return jsonb_build_object(
      'status', app.visible_payment_status(case when v_invoice.status = 'PAID' and v_waived > 0 then 'WAIVED'
                     when v_invoice.status = 'PAID' then 'PAID'
                     when coalesce(v_pending, false) then 'WAIVER_PENDING'
                     else 'DUE' end, v_row.facility_id),
      'invoice_number', case when not app.hides_money(v_row.facility_id) then v_invoice.invoice_number end,
      'waived_in_full', not app.hides_money(v_row.facility_id) and v_waived > 0 and v_waived >= v_invoice.patient_amount);
  end if;
  if not app.delivery_desk_billable(v_row) then
    return jsonb_build_object('status', 'NOT_BILLABLE', 'invoice_number', null);
  end if;
  return jsonb_build_object('status', 'NOT_BILLED', 'invoice_number', null);
end;
$$;

-- patient_unbilled (redéfinie, sinon identique) : le complément de césarienne compte avant le retrait du corps.
create or replace function app.patient_unbilled(p_patient_id uuid)
returns text[]
language sql
stable
set search_path = ''
as $$
  select array_remove(array[
    -- Venue urgente passée devant la caisse, ou facture annulée. Les urgences comptent leur consultation elles-mêmes.
    case when exists (
      select 1 from public.consultations c join public.encounters e on e.id = c.encounter_id
      where c.patient_id = p_patient_id and c.status <> 'ABANDONED'
        and not exists (select 1 from public.emergency_visits v
                        where v.status <> 'CANCELLED' and c.encounter_id = any (v.previous_encounter_ids || v.encounter_id))
        and not exists (select 1 from public.invoices i where i.encounter_id = c.encounter_id and i.status <> 'CANCELLED')
        -- Facturée après coup, sans la venue.
        and not exists (select 1 from public.invoices i
                        join public.invoice_items it on it.invoice_id = i.id
                        join public.service_catalog s on s.id = it.service_id and s.category = 'CONSULTATION'
                        where i.patient_id = p_patient_id and i.encounter_id is null and i.status <> 'CANCELLED' and i.issued_at >= e.arrived_at))
      then 'consultation' end,
    case when exists (
      select 1 from public.emergency_visits v
      where v.patient_id = p_patient_id and v.status <> 'CANCELLED'
        and app.stay_lines_payable(app.emergency_lines(v.organization_id, app.emergency_items(v.id)), v.patient_id, app.org_today(v.organization_id)))
      then 'passage aux urgences' end,
    case when exists (
      select 1 from public.admissions a
      where a.patient_id = p_patient_id
        and app.stay_lines_payable(app.stay_lines(a.organization_id, app.stay_items(a.id)), a.patient_id, app.org_today(a.organization_id)))
      then 'hospitalisation' end,
    case when exists (
      select 1 from public.surgeries s
      where s.patient_id = p_patient_id and s.status in ('IN_PROGRESS', 'COMPLETED', 'CLOSED')
        and not exists (select 1 from public.invoices i where i.surgery_id = s.id and i.status <> 'CANCELLED'))
      then 'intervention au bloc' end,
    case when exists (
      select 1 from public.deliveries d
      where d.patient_id = p_patient_id and app.delivery_desk_billable(d)
        and not exists (select 1 from public.invoices i where i.delivery_id = d.id and i.status <> 'CANCELLED'))
      then 'accouchement' end,
    case when exists (
      select 1 from public.lab_orders o
      where o.patient_id = p_patient_id and o.status in ('IN_PROGRESS', 'PARTIAL', 'COMPLETED')
        and exists (select 1 from public.lab_order_items x where x.lab_order_id = o.id and x.status not in ('PENDING', 'NOT_DONE'))
        and not exists (select 1 from public.invoices i where i.lab_order_id = o.id and i.status <> 'CANCELLED'))
      then 'examens de laboratoire' end,
    case when exists (
      select 1 from public.imaging_orders o
      where o.patient_id = p_patient_id and o.status in ('IN_PROGRESS', 'PARTIAL', 'COMPLETED')
        and exists (select 1 from public.imaging_order_items x where x.imaging_order_id = o.id and x.status <> 'NOT_DONE'
                      and (x.status <> 'PENDING' or exists (select 1 from public.imaging_performances f where f.imaging_order_item_id = x.id)))
        and not exists (select 1 from public.invoices i where i.imaging_order_id = o.id and i.status <> 'CANCELLED'))
      then 'examens de radiologie' end,
    -- Seuls les articles remis comptent, comme pour une demande close : ce qui est validé mais jamais remis n'est pas dû.
    case when exists (
      select 1 from public.pharmacy_requests r
      join public.pharmacy_request_items i on i.request_id = r.id
      join public.pharmacy_products p on p.id = i.product_id
      join public.service_catalog c on c.id = p.service_catalog_id
      where r.patient_id = p_patient_id and r.status in ('APPROVED', 'PARTIALLY_SERVED', 'SERVED', 'CLOSED')
        and app.supplies_price_applies(c, r.requested_at)
        and app.care_supplies_to_bill_quantity(i, 'CLOSED') > 0)
      then 'articles de soins' end
  ], null)
$$;

drop function app.delivery_extra_babies(uuid);

-- =============================================================================
-- Lecture entre sites (décision de Richo, 28/12) : le dossier de grossesse, les CPN, l'accouchement,
-- les nouveau-nés et les avenants se lisent depuis TOUS les sites de la clinique par qui a
-- maternity.view (sur au moins un site). Seul le site qui tient le dossier écrit (contrôlé par chaque RPC).
-- =============================================================================
drop policy pregnancies_select on public.pregnancies;
create policy pregnancies_select on public.pregnancies
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('maternity.view')));
drop policy antenatal_visits_select on public.antenatal_visits;
create policy antenatal_visits_select on public.antenatal_visits
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('maternity.view')));
drop policy deliveries_select on public.deliveries;
create policy deliveries_select on public.deliveries
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('maternity.view')));
drop policy newborns_select on public.newborns;
create policy newborns_select on public.newborns
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('maternity.view')));
drop policy maternity_addenda_select on public.maternity_addenda;
create policy maternity_addenda_select on public.maternity_addenda
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('maternity.view')));
