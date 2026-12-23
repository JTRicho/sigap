-- =============================================================================
-- Laboratoire : un examen noté « non réalisé » n'est plus facturé (comme en radiologie).
-- Une demande déjà facturée mais pas encore payée doit être refacturée sans cet examen : son
-- ancienne facture ne reçoit ni paiement ni dispense (refus et retrait de dispense restent possibles).
-- Même règle ajoutée à la radiologie, qui laissait encore accorder une dispense.
-- Les fonctions sont sinon identiques à 20261216000300, 20261217000200 et 20261223001200.
-- =============================================================================
create or replace function app.guard_cancelled_lab_order_invoice()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  if tg_table_name = 'invoice_waivers' and new.status not in ('REQUESTED', 'GRANTED') then
    return new;
  end if;
  select o.status into v_status from public.invoices i join public.lab_orders o on o.id = i.lab_order_id
  where i.id = new.invoice_id
  for share of o;
  if v_status = 'CANCELLED' then
    raise exception 'Cette demande d''examens a été annulée : elle ne s''encaisse plus.' using errcode = '22023';
  end if;
  if exists (
       select 1 from public.invoices i
       join public.lab_order_items it on it.lab_order_id = i.lab_order_id and it.status = 'NOT_DONE'
       join public.lab_tests t on t.id = it.lab_test_id
       join public.invoice_items l on l.invoice_id = i.id and l.service_id = t.service_catalog_id
       where i.id = new.invoice_id) then
    raise exception 'Un examen de cette facture n''a pas été réalisé : le directeur financier l''annule, puis refaites la facture sans cet examen.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function app.lab_order_billing_items(p_order public.lab_orders, p_request_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_name  text;
  v_items jsonb;
begin
  -- Demande déjà facturée (double clic) : la fonction de caisse rend la même facture sans lire
  -- les lignes ; un acte désactivé entre-temps ne fait pas échouer le rejeu.
  if p_request_id is not null
     and exists (select 1 from public.invoices i where i.organization_id = p_order.organization_id
                 and i.request_id = p_request_id) then
    return '[]'::jsonb;
  end if;
  select c.name into v_name
  from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
  join public.service_catalog c on c.id = t.service_catalog_id
  where i.lab_order_id = p_order.id and i.status <> 'NOT_DONE' and not c.is_active
  limit 1;
  if found then
    raise exception 'L''acte « % » n''est plus proposé au catalogue des prix : prévenez le directeur financier.', v_name
      using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('service_id', t.service_catalog_id, 'quantity', 1) order by t.display_order, t.name)
    into v_items
  from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
  where i.lab_order_id = p_order.id and i.status <> 'NOT_DONE';
  if v_items is null then
    raise exception 'Tous les examens de cette demande sont notés non réalisés : rien à facturer.' using errcode = '22023';
  end if;
  return v_items;
end;
$$;

create or replace function public.lab_orders_to_bill(p_facility_id uuid)
returns table (
  lab_order_id   uuid,
  order_number   varchar,
  priority       varchar,
  status         varchar,
  requested_at   timestamptz,
  patient_id     uuid,
  patient_number varchar,
  patient_name   text,
  prescriber_name text,
  items          jsonb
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
  select o.id, o.order_number, o.priority, o.status, o.requested_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         (select jsonb_agg(jsonb_build_object('service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
                                              'insured_price', c.insured_price, 'tax_rate', c.tax_rate,
                                              'service_active', c.is_active)
                           order by t.display_order, t.name)
          from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
          join public.service_catalog c on c.id = t.service_catalog_id
          where i.lab_order_id = o.id and i.status <> 'NOT_DONE')
  from public.lab_orders o
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  where o.facility_id = p_facility_id
    and o.status <> 'CANCELLED'
    and not exists (select 1 from public.invoices i where i.lab_order_id = o.id and i.status <> 'CANCELLED')
    and exists (select 1 from public.lab_order_items i where i.lab_order_id = o.id and i.status <> 'NOT_DONE')
  order by o.priority = 'URGENT' desc, o.status = 'REQUESTED', o.requested_at, o.order_number;
end;
$$;

-- Radiologie : même garde, étendue aux dispenses.
create or replace function app.guard_cancelled_imaging_invoice()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  if tg_table_name = 'invoice_waivers' and new.status not in ('REQUESTED', 'GRANTED') then
    return new;
  end if;
  select o.status into v_status from public.invoices i join public.imaging_orders o on o.id = i.imaging_order_id
  where i.id = new.invoice_id
  for share of o;
  if v_status = 'CANCELLED' then
    raise exception 'Cette demande d''imagerie a été annulée : elle ne s''encaisse plus.' using errcode = '22023';
  end if;
  if exists (
       select 1 from public.invoices i
       join public.imaging_order_items it on it.imaging_order_id = i.imaging_order_id and it.status = 'NOT_DONE'
       join public.imaging_exams e on e.id = it.imaging_exam_id
       join public.invoice_items l on l.invoice_id = i.id and l.service_id = e.service_catalog_id
       where i.id = new.invoice_id) then
    raise exception 'Un examen de cette facture n''a pas été réalisé : le directeur financier l''annule, puis refaites la facture sans cet examen.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
