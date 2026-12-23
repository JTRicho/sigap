-- Écrans de caisse de l'hospitalisation.
-- Lignes d'un séjour : les nuits portent toutes leurs dates (un patient peut changer de chambre puis revenir) ;
-- un soin sans prix réglé dit son type (« Pansement : aucun prix »). Le type n'est donné que dans ce cas : sinon
-- la caisse voit l'acte du catalogue, comme avant.
create or replace function app.stay_lines(p_organization_id uuid, p_items jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', 'NIGHT', 'room_type', g.room_type, 'quantity', g.quantity, 'first_night', g.first_night,
             'last_night', g.last_night, 'nights', g.nights, 'service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
             'insured_price', c.insured_price, 'tax_rate', c.tax_rate, 'service_active', coalesce(c.is_active, false))
             order by g.first_night, g.room_type)
    from (select x.room_type, count(*)::int as quantity, min(x.night) as first_night, max(x.night) as last_night,
                 jsonb_agg(x.night order by x.night) as nights
          from jsonb_to_recordset(p_items -> 'nights') x (night date, room_type text) group by x.room_type) g
    left join public.room_night_rates r on r.organization_id = p_organization_id and r.room_type = g.room_type
    left join public.service_catalog c on c.id = r.service_catalog_id), '[]'::jsonb)
  || coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', 'CARE', 'care_type', case when c.id is null then g.care_type end, 'quantity', g.quantity, 'service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
             'insured_price', c.insured_price, 'tax_rate', c.tax_rate, 'service_active', coalesce(c.is_active, false))
             order by c.name nulls first)
    from (select x.care_type, count(*)::int as quantity
          from jsonb_to_recordset(p_items -> 'cares') x (id uuid, care_type text) group by x.care_type) g
    left join public.care_rates r on r.organization_id = p_organization_id and r.care_type = g.care_type
    left join public.service_catalog c on c.id = r.service_catalog_id), '[]'::jsonb)
$$;

-- Même nom de liste que l'écran.
create or replace function app.check_night_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_admission uuid;
  v_night     boolean := exists (select 1 from public.room_night_rates r where r.service_catalog_id = new.service_id);
begin
  -- Un ancien acte de nuit (remplacé depuis) ne se facture pas non plus à la main.
  select i.admission_id into v_admission from public.invoices i where i.id = new.invoice_id;
  if v_admission is null and (v_night or exists (
       select 1 from public.invoice_items it join public.invoices i on i.id = it.invoice_id
       join public.service_catalog c on c.id = it.service_id and c.category = 'HOSPITALIZATION'
       where it.service_id = new.service_id and i.admission_id is not null)) then
    raise exception 'Une nuit d''hospitalisation se facture depuis le séjour (liste « Hospitalisations à encaisser » de la caisse).'
      using errcode = '22023';
  end if;
  if v_admission is null and exists (
       select 1 from public.care_rates r
       join public.care_orders o on o.organization_id = r.organization_id and o.care_type = r.care_type
       join public.admissions a on a.id = o.admission_id
       join public.invoices i on i.id = new.invoice_id and i.patient_id = a.patient_id and i.facility_id = a.facility_id
       where r.service_catalog_id = new.service_id
         and exists (select 1 from app.unbilled_cares(a.id) u where u.care_type = r.care_type)) then
    raise exception 'Ce patient a déjà ce soin à payer pour son hospitalisation : facturez-le depuis « Hospitalisations à encaisser ».'
      using errcode = '22023';
  end if;
  if v_admission is not null and not v_night
     and not exists (select 1 from public.care_rates r where r.service_catalog_id = new.service_id) then
    raise exception 'La facture d''un séjour ne contient que des nuits et des soins.' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- Factures à vérifier : session_status dit si l'annulation est encore possible. NONE = aucun paiement (dispense,
-- prise en charge à 100 %, à payer) ; OPEN = session de caisse ouverte ; CLOSED = clôturée, annulation refusée.
create or replace function public.stays_to_check(p_facility_id uuid)
returns table (
  admission_id      uuid,
  admission_number  varchar,
  patient_id        uuid,
  patient_number    varchar,
  patient_name      text,
  mismatched_nights integer,
  mismatched_cares  integer,
  -- Factures actives du séjour qui portent une nuit absente du séjour ou d'une autre catégorie, ou un soin
  -- signalé en erreur : nights = dates, error_cares = nombre de soins en erreur (mismatched_cares ne compte
  -- que ceux qu'aucun autre soin du même type ne remplace).
  invoices          jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir les factures de cet établissement.' using errcode = '42501';
  end if;
  return query
  -- Tri rapide : trop de nuits facturées, chambres de catégories différentes, ou soin facturé en erreur.
  with candidates as materialized (
    select c.admission_id as id from app.stay_night_counts(p_facility_id) c
    where c.billed > 0
      and (c.billed > c.due
           or (select count(distinct t.room_type) from (
                 select ba.room_type from public.bed_assignments ba where ba.admission_id = c.admission_id and ba.status <> 'CANCELLED'
                 union all
                 select x.room_type from public.invoice_nights x where x.admission_id = c.admission_id and not x.released) t) > 1)
    union
    select x.admission_id from public.invoice_cares x
    join public.care_performances p on p.id = x.care_performance_id and p.status <> 'RECORDED'
    where x.facility_id = p_facility_id and not x.released
  ), checked as materialized (
    select c.id, app.mismatched_nights(c.id) as nights, app.mismatched_cares(c.id) as cares from candidates c
  )
  select a.id, a.admission_number, pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, m.nights, m.cares,
         (select jsonb_agg(jsonb_build_object('invoice_id', i.id, 'invoice_number', i.invoice_number,
                                              'nights', coalesce(w.nights, '[]'::jsonb), 'error_cares', coalesce(k.cares, 0),
                                              'session_status', coalesce(z.status, 'NONE'), 'session_id', z.id,
                                              'cashier_name', z.cashier_name, 'paid_at', z.paid_at)
                           order by i.invoice_number)
          from public.invoices i
          -- Une session clôturée suffit à empêcher l'annulation : elle passe en premier.
          left join lateral (
            select s.id, case when s.status = 'OPEN' then 'OPEN' else 'CLOSED' end as status, pr.display_name as cashier_name, p.paid_at
            from public.payment_allocations al
            join public.payments p on p.id = al.payment_id and p.status = 'COMPLETED'
            join public.cash_sessions s on s.id = p.cash_session_id
            left join public.profiles pr on pr.id = s.cashier_id
            where al.invoice_id = i.id
            order by (s.status <> 'OPEN') desc, p.paid_at desc limit 1) z on true
          left join lateral (
            select jsonb_agg(x.night order by x.night) as nights from public.invoice_nights x
            where x.invoice_id = i.id and not x.released
              and not exists (select 1 from app.admission_nights(a.id) n where n.night = x.night and n.room_type = x.room_type)) w on true
          left join lateral (
            select count(*)::int as cares from public.invoice_cares x
            join public.care_performances p on p.id = x.care_performance_id and p.status <> 'RECORDED'
            where x.invoice_id = i.id and not x.released) k on true
          where i.admission_id = a.id and (w.nights is not null or k.cares > 0))
  from checked m
  join public.admissions a on a.id = m.id
  join public.patients pa on pa.id = a.patient_id
  where (a.discharged_at is null or a.discharged_at > now() - interval '1 year')
    and exists (select 1 from public.invoices i where i.admission_id = a.id and i.status <> 'CANCELLED')
    and m.nights + m.cares > 0
  order by a.admitted_at desc;
end;
$$;
