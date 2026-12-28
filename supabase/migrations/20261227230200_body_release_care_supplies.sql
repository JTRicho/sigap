-- Retrait du corps (n°1) : les articles de soins remis au patient et pas encore facturés (n°102)
-- comptent aussi dans ce qui reste à régler. Le reste de la fonction est inchangé.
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
      where d.patient_id = p_patient_id and d.status in ('DELIVERED', 'CLOSED')
        and d.delivery_mode in ('VAGINAL', 'ASSISTED') and d.place_of_birth = 'FACILITY'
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
