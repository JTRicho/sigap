-- =============================================================================
-- Pharmacie : lectures pour les écrans d'administration au patient
-- =============================================================================
-- Les soignants ne lisent ni les lots ni les mouvements (réservés à la pharmacie), ni les
-- demandes de leurs collègues. Pour noter une administration, ils doivent pourtant savoir quels
-- lots restent au service pour une ligne remise, et voir les administrations déjà notées dans le
-- dossier du patient, avec le nom du produit et du lot. Deux lectures dédiées, avec les mêmes
-- conditions que l'écriture.

-- La règle du receveur (20261220000300) existait déjà : app.is_pharmacy_care_staff. L'aide créée
-- pour la liste « Reçu par » s'y ramène, pour qu'il n'y ait qu'une seule règle.
create or replace function app.pharmacy_can_receive(p_user uuid, p_facility_id uuid, p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and app.is_pharmacy_care_staff(p_user, p_organization_id, p_facility_id)
$$;
revoke all on function app.pharmacy_can_receive(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- pharmacy_item_batches : lots remis pour une ligne de demande et qui en ont encore au service
-- (remis − administré − rapporté), du plus proche de la péremption au plus lointain.
-- Lecture : qui peut noter une administration (administer) ou la pharmacie (dispense) ; pour une
-- demande faite pour un patient, il faut aussi patient.view. Les numéros de lot ne sont pas
-- montrés à qui peut seulement demander (ils sont réservés à la pharmacie).
create or replace function public.pharmacy_item_batches(p_request_item_id uuid)
returns table (batch_id uuid, batch_number varchar, expiry_date date, remaining bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.pharmacy_requests;
begin
  select r.* into v_req from public.pharmacy_request_items i
  join public.pharmacy_requests r on r.id = i.request_id
  where i.id = p_request_item_id and i.organization_id = app.current_organization_id();
  if v_req.id is null or v_req.facility_id not in (select app.current_facility_ids())
     or (v_req.patient_id is not null
         and not (app.has_permission('patient.view', v_req.facility_id)
                  and (app.has_permission('pharmacy.administer', v_req.facility_id)
                       or app.has_permission('pharmacy.dispense', v_req.facility_id))))
     or (v_req.patient_id is null
         and not (app.has_permission('pharmacy.administer', v_req.facility_id)
                  or app.has_permission('pharmacy.dispense', v_req.facility_id))) then
    raise exception 'Vous n''avez pas accès aux produits remis pour cette demande.' using errcode = '42501';
  end if;
  return query
  select b.id, b.batch_number, b.expiry_date, x.remaining
  from (select distinct m.batch_id from public.pharmacy_stock_movements m
        where m.request_item_id = p_request_item_id and m.handover_id is not null) l
  join public.pharmacy_batches b on b.id = l.batch_id
  cross join lateral (select app.pharmacy_item_batch_remaining(p_request_item_id, b.id) as remaining) x
  where x.remaining > 0
  order by b.expiry_date, b.batch_number;
end;
$$;
comment on function public.pharmacy_item_batches is
  'Lots remis pour une ligne de demande et encore au service, avec la quantité restante.';

-- pharmacy_patient_administrations : administrations notées dans le dossier d'un patient, avec
-- produit, lot et auteur (même lecture que la table : patient.view + administer, dispense ou view).
create or replace function public.pharmacy_patient_administrations(p_patient_id uuid, p_facility_id uuid)
returns table (
  id                uuid,
  request_item_id   uuid,
  product_name      varchar,
  dispensing_unit   varchar,
  batch_number      varchar,
  expiry_date       date,
  quantity          integer,
  administered_at   timestamptz,
  administered_by   uuid,
  administered_by_name varchar,
  note              varchar,
  status            varchar,
  error_reason      varchar,
  surgery_id        uuid,
  delivery_id       uuid,
  updated_at        timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('patient.view', p_facility_id)
     or not (app.has_permission('pharmacy.administer', p_facility_id) or app.has_permission('pharmacy.dispense', p_facility_id)
             or app.has_permission('pharmacy.view', p_facility_id)) then
    raise exception 'Vous n''avez pas accès aux administrations des patients de cet établissement.' using errcode = '42501';
  end if;
  return query
  select a.id, a.request_item_id, p.name, p.dispensing_unit, b.batch_number, b.expiry_date, a.quantity,
         a.administered_at, a.administered_by, pr.display_name, a.note, a.status, a.error_reason,
         a.surgery_id, a.delivery_id, a.updated_at
  from public.pharmacy_administrations a
  join public.pharmacy_products p on p.id = a.product_id
  join public.pharmacy_batches b on b.id = a.batch_id
  join public.profiles pr on pr.id = a.administered_by
  where a.patient_id = p_patient_id and a.facility_id = p_facility_id
    and a.organization_id = app.current_organization_id()
  order by a.administered_at desc, a.created_at desc
  limit 200;
end;
$$;
comment on function public.pharmacy_patient_administrations is
  'Administrations de produits notées pour un patient (200 dernières), avec produit, lot et auteur.';

revoke all on function public.pharmacy_item_batches(uuid), public.pharmacy_patient_administrations(uuid, uuid)
  from public, anon, service_role;
grant execute on function public.pharmacy_item_batches(uuid), public.pharmacy_patient_administrations(uuid, uuid)
  to authenticated;
