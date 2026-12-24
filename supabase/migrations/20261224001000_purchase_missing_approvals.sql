-- Accords encore attendus sur des demandes d'achat, tels que decide_purchase_request les exige.
-- L'écran ne peut pas les deviner : la demande du directeur vaut accord de la direction, et les
-- droits d'une autre personne ne se lisent pas.
create or replace function public.purchase_missing_approvals(p_request_ids uuid[])
returns table (request_id uuid, requested_by_direction boolean, missing text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Connectez-vous pour lire les demandes d''achat.' using errcode = '42501';
  end if;
  if cardinality(p_request_ids) > 500 then
    raise exception 'Trop de demandes lues à la fois.' using errcode = '22023';
  end if;
  return query
  select r.id,
         app.user_has_permission(r.requested_by, 'purchasing.approve_high', r.facility_id),
         case when r.status = 'SUBMITTED'
              then app.purchase_missing_capacities(r, null, r.round, r.estimated_total)
              else array[]::text[] end
  from public.purchase_requests r
  where r.id = any (p_request_ids) and r.organization_id = app.current_organization_id()
    and app.can_read_purchase(r.facility_id, r.requested_by, r.kind);
end;
$$;
revoke all on function public.purchase_missing_approvals(uuid[]) from public, anon;
grant execute on function public.purchase_missing_approvals(uuid[]) to authenticated;
comment on function public.purchase_missing_approvals is
  'Accords (FINANCE, DIRECTION) encore attendus par demande lisible ; vide si elle n''est pas à valider.';
