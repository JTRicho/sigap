-- =============================================================================
-- SIGAP — Urgences : listes pour le dossier (médecins, produits notés seulement dans la pharmacie)
-- =============================================================================

-- emergency_doctors : médecins qui peuvent donner un ordre aux urgences.
create or replace function public.emergency_doctors(p_facility_id uuid)
returns table (user_id uuid, display_name varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('emergency.view_record', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux dossiers des urgences de cet établissement.' using errcode = '42501';
  end if;
  return query
  select pr.id, pr.display_name from public.profiles pr
  where pr.organization_id = app.current_organization_id()
    and app.user_has_permission(pr.id, 'emergency.treat', p_facility_id)
  order by pr.display_name;
end;
$$;
comment on function public.emergency_doctors is 'Médecins qui peuvent prescrire aux urgences (emergency.view_record).';

-- Produits donnés pendant le passage et rattachés à aucun soin : à voir avant de redonner un médicament.
create or replace function public.emergency_unlinked_administrations(p_visit_id uuid)
returns table (administration_id uuid, product_id uuid, product_name varchar, batch_number varchar, quantity integer,
               administered_at timestamptz, administered_by_name varchar, note varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.emergency_visits;
begin
  select v.* into v_row from public.emergency_visits v
  where v.id = p_visit_id and v.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('emergency.view_record', v_row.facility_id)
     or not app.has_permission('patient.view', v_row.facility_id) then
    raise exception 'Ce passage aux urgences est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select pa.id, p.id, p.name, b.batch_number, pa.quantity, pa.administered_at, pr.display_name, pa.note
  from public.pharmacy_administrations pa
  join public.pharmacy_products p on p.id = pa.product_id
  join public.pharmacy_batches b on b.id = pa.batch_id
  join public.profiles pr on pr.id = pa.administered_by
  where pa.patient_id = v_row.patient_id and pa.facility_id = v_row.facility_id and pa.status = 'RECORDED'
    and pa.administered_at >= v_row.arrived_at and (v_row.departed_at is null or pa.administered_at <= v_row.departed_at)
    and not exists (select 1 from public.care_performance_products l
                    join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                    where l.pharmacy_administration_id = pa.id)
    and not app.given_in_emergency(pa.id)
  order by pa.administered_at desc
  limit 200;
end;
$$;
comment on function public.emergency_unlinked_administrations is
  'Produits donnés pendant le passage aux urgences et notés seulement dans la pharmacie (emergency.view_record et patient.view).';

revoke all on function public.emergency_doctors(uuid), public.emergency_unlinked_administrations(uuid) from public, anon, service_role;
grant execute on function public.emergency_doctors(uuid), public.emergency_unlinked_administrations(uuid) to authenticated;

-- Le dossier des urgences nomme les produits donnés : lien direct de l'administration vers le
-- produit (les soignants ne lisent pas les lots). Déjà garanti par le lot, donc sans effet sur les données.
alter table public.pharmacy_administrations
  add constraint pharmacy_administrations_product
  foreign key (product_id, organization_id) references public.pharmacy_products (id, organization_id);
