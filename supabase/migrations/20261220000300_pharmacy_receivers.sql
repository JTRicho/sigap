-- =============================================================================
-- Pharmacie : liste des personnes qui peuvent recevoir une remise
-- =============================================================================
-- L'écran de remise du pharmacien doit proposer « qui reçoit les produits ». La règle est
-- celle de serve_pharmacy_request : un soignant actif de l'établissement (qui peut demander à
-- la pharmacie, ou aide-soignant), jamais quelqu'un de la pharmacie ni le pharmacien lui-même.
-- La règle est mise dans une aide unique, utilisée par la liste ET par la remise.

-- app.pharmacy_can_receive : p_user peut recevoir une remise de l'établissement (hors « soi-même »,
-- vérifié par l'appelant).
create or replace function app.pharmacy_can_receive(p_user uuid, p_facility_id uuid, p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null
     and exists (select 1 from public.profiles pr
                 where pr.id = p_user and pr.organization_id = p_organization_id and pr.status = 'ACTIVE')
     and (app.user_has_permission(p_user, 'pharmacy.request', p_facility_id)
          or exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id and r.is_active
                     where ur.user_id = p_user and r.code = 'AIDE_SOIGNANT' and ur.status = 'ACTIVE'
                       and (ur.facility_id is null or ur.facility_id = p_facility_id)
                       and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now())))
     and not app.user_has_permission(p_user, 'pharmacy.dispense', p_facility_id)
$$;
revoke all on function app.pharmacy_can_receive(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- pharmacy_receivers : soignants qui peuvent recevoir une remise (pharmacy.dispense), avec leurs
-- rôles actifs pour les reconnaître, sans l'appelant.
create or replace function public.pharmacy_receivers(p_facility_id uuid)
returns table (user_id uuid, display_name varchar, roles text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.dispense', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de remettre des produits dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select p.id, p.display_name,
         (select string_agg(distinct r.name, ', ' order by r.name)
          from public.user_roles ur join public.roles r on r.id = ur.role_id and r.is_active
          where ur.user_id = p.id and ur.status = 'ACTIVE'
            and (ur.facility_id is null or ur.facility_id = p_facility_id)
            and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now()))::text
  from public.profiles p
  where p.organization_id = app.current_organization_id() and p.id <> auth.uid()
    and app.pharmacy_can_receive(p.id, p_facility_id, app.current_organization_id())
  order by p.display_name;
end;
$$;
comment on function public.pharmacy_receivers is
  'Soignants de l''établissement qui peuvent recevoir une remise de la pharmacie (pharmacy.dispense).';

revoke all on function public.pharmacy_receivers(uuid) from public, anon, service_role;
grant execute on function public.pharmacy_receivers(uuid) to authenticated;
