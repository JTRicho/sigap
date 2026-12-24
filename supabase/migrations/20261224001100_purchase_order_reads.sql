-- Achats : lectures pour les écrans des commandes et des livraisons. Aucune écriture.

-- Ce que l'écran ne peut pas deviner d'une commande : accords attendus, droit de la personne connectée
-- de décider, avancement de la livraison, réception de remplacement possible.
create or replace function public.purchase_order_follow_up(p_order_ids uuid[])
returns table (order_id uuid, missing text[], can_decide boolean, delivery text, correctable boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Connectez-vous pour lire les commandes.' using errcode = '42501';
  end if;
  if cardinality(p_order_ids) > 500 then
    raise exception 'Trop de commandes lues à la fois.' using errcode = '22023';
  end if;
  return query
  select o.id, m.missing,
         -- Mêmes règles que decide_purchase_order, qui refait le contrôle.
         o.status = 'TO_APPROVE' and v_me <> o.ordered_by
           and (v_me = o.requested_by or v_me is distinct from r.created_by)
           and not exists (select 1 from public.purchase_approvals a
                           where a.purchase_order_id = o.id and a.decision = 'APPROVED' and a.decided_by = v_me)
           and (('FINANCE' = any (m.missing) and v_me <> o.requested_by and app.has_permission('purchasing.approve', o.facility_id))
                or ('DIRECTION' = any (m.missing) and app.has_permission('purchasing.approve_high', o.facility_id))),
         d.delivery,
         coalesce(app.purchase_order_correctable(o.id), false)
  from public.purchase_orders o
  join public.purchase_requests r on r.id = o.purchase_request_id
  cross join lateral (select case when o.status = 'TO_APPROVE' then app.purchase_missing_capacities(r, o.id, 1, o.approval_amount)
                                  else array[]::text[] end as missing) m
  cross join lateral (
    select case when bool_and(x.received >= x.ordered) then 'COMPLETE' when bool_or(x.received > 0) then 'PARTIAL' else 'NONE' end as delivery
    from (select i.quantity::bigint * i.units_per_unit as ordered, app.purchase_item_received(i.id) as received
          from public.purchase_order_items i where i.purchase_order_id = o.id) x) d
  where o.id = any (p_order_ids) and o.organization_id = app.current_organization_id()
    and app.can_read_purchase(o.facility_id, o.requested_by, o.kind);
end;
$$;
revoke all on function public.purchase_order_follow_up(uuid[]) from public, anon, service_role;
grant execute on function public.purchase_order_follow_up(uuid[]) to authenticated;
comment on function public.purchase_order_follow_up is
  'Par commande lisible : accords attendus, droit de décider, livraison (NONE, PARTIAL, COMPLETE), réception à ressaisir.';

-- Montant déjà commandé d'une demande, et montant que ses commandes peuvent atteindre sans nouvelle validation.
create or replace function public.purchase_request_budget(p_request_id uuid)
returns table (committed_amount numeric, authorized_amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.purchase_requests;
begin
  select r.* into v_req from public.purchase_requests r
  where r.id = p_request_id and r.organization_id = app.current_organization_id()
    and app.has_permission('purchasing.view', r.facility_id);
  if auth.uid() is null or v_req.id is null then
    raise exception 'Cette demande d''achat est introuvable.' using errcode = 'P0002';
  end if;
  return query select app.purchase_committed_amount(v_req.id), app.purchase_authorized_amount(v_req);
end;
$$;
revoke all on function public.purchase_request_budget(uuid) from public, anon, service_role;
grant execute on function public.purchase_request_budget(uuid) to authenticated;
comment on function public.purchase_request_budget is
  'Montant déjà commandé d''une demande et montant autorisé sans nouvelle validation (purchasing.view).';

-- Livraisons hors pharmacie déjà notées, SANS les prix : pour vérifier une saisie ou l'annuler.
create or replace function public.purchase_recent_receipts(p_facility_id uuid, p_since date)
returns table (
  receipt_id uuid, receipt_number varchar, order_id uuid, order_number varchar, supplier_name varchar, received_on date,
  delivery_note_number varchar, notes varchar, received_by_name varchar, created_at timestamptz,
  cancelled_at timestamptz, cancel_reason varchar, can_cancel boolean, lines jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me      uuid := auth.uid();
  v_receive boolean;
  v_request boolean;
  v_view    boolean;
begin
  if v_me is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) then
    raise exception 'Vous n''avez pas accès aux livraisons de cet établissement.' using errcode = '42501';
  end if;
  v_receive := app.has_permission('purchasing.receive', p_facility_id);
  v_request := app.has_permission('purchasing.request', p_facility_id);
  v_view := app.has_permission('purchasing.view', p_facility_id);
  if not (v_receive or v_request or v_view) then
    raise exception 'Vous n''avez pas accès aux livraisons de cet établissement.' using errcode = '42501';
  end if;
  return query
  select x.id, x.receipt_number, x.order_id, x.order_number, x.supplier_name, x.received_on, x.delivery_note_number, x.notes,
         pr.display_name::varchar, x.created_at, x.cancelled_at, x.cancel_reason,
         -- Mêmes règles que cancel_purchase_receipt, qui refait le contrôle.
         x.cancelled_at is null and x.created_at >= now() - interval '7 days' and x.ordered_by <> v_me
           and (v_receive or (v_request and x.requested_by = v_me)),
         (select coalesce(jsonb_agg(jsonb_build_object('description', i.description, 'unit_label', i.unit_label,
                   'quantity_received', ri.quantity_received, 'quantity_rejected', ri.quantity_rejected,
                   'reject_reason', ri.reject_reason) order by i.line_number), '[]'::jsonb)
          from public.purchase_receipt_items ri join public.purchase_order_items i on i.id = ri.purchase_order_item_id
          where ri.purchase_receipt_id = x.id)
  from (select r.*, o.id as order_id, o.order_number, o.supplier_name, o.ordered_by, o.requested_by
        from public.purchase_receipts r join public.purchase_orders o on o.id = r.purchase_order_id
        where r.facility_id = p_facility_id
          -- Une livraison ancienne notée aujourd'hui doit pouvoir se relire et s'annuler.
          and (r.received_on >= coalesce(p_since, app.org_today(r.organization_id) - 30)
               or r.created_at >= coalesce(p_since, app.org_today(r.organization_id) - 30))
          and (v_receive or v_view or o.requested_by = v_me)
        order by r.created_at desc limit 100) x
  join public.profiles pr on pr.id = x.received_by
  order by x.created_at desc, x.id;
end;
$$;
revoke all on function public.purchase_recent_receipts(uuid, date) from public, anon, service_role;
grant execute on function public.purchase_recent_receipts(uuid, date) to authenticated;
comment on function public.purchase_recent_receipts is
  'Les 100 dernières livraisons hors pharmacie reçues ou notées depuis une date, sans les prix (demandeur, accueil ou purchasing.view).';

-- Commandes qui demandent encore quelque chose : à valider, à livrer (même en partie), ou soldées avec une
-- réception annulée à ressaisir. Une commande entièrement reçue reste « passée » mais n'en fait plus partie.
create or replace function public.purchase_open_orders(p_facility_id uuid, p_kind text default null)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me      uuid := auth.uid();
  v_view    boolean;
  v_request boolean;
  v_pharma  boolean;
begin
  if v_me is null then
    raise exception 'Connectez-vous pour lire les commandes.' using errcode = '42501';
  end if;
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) then
    return;
  end if;
  -- Mêmes droits que app.can_read_purchase, lus une seule fois pour l'établissement.
  v_view := app.has_permission('purchasing.view', p_facility_id);
  v_request := app.has_permission('purchasing.request', p_facility_id);
  v_pharma := app.has_permission('pharmacy.receive', p_facility_id);
  if not (v_view or v_request or v_pharma) then
    return;
  end if;
  return query
  select o.id from public.purchase_orders o
  where o.facility_id = p_facility_id and o.organization_id = app.current_organization_id()
    and o.status in ('TO_APPROVE', 'ISSUED', 'CLOSED')
    and (p_kind is null or o.kind = p_kind)
    and (v_view or (v_request and o.requested_by = v_me) or (v_pharma and o.kind = 'HEALTH'))
    and case o.status
          when 'TO_APPROVE' then true
          -- Le calcul complet seulement pour les rares commandes soldées dont une réception a été annulée.
          when 'CLOSED' then
            (exists (select 1 from public.purchase_receipts r where r.purchase_order_id = o.id and r.cancelled_at >= o.ended_at)
             or exists (select 1 from public.purchase_order_pharmacy_receipts l join public.pharmacy_receipts pr on pr.id = l.pharmacy_receipt_id
                        where l.purchase_order_id = o.id and pr.cancelled_at >= o.ended_at))
            and app.purchase_order_correctable(o.id)
          else true end
    and (o.status = 'TO_APPROVE' or exists (
           select 1 from public.purchase_order_items i where i.purchase_order_id = o.id
           and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit))
  order by o.expected_on nulls last, o.ordered_at
  limit 200;
end;
$$;
revoke all on function public.purchase_open_orders(uuid, text) from public, anon, service_role;
grant execute on function public.purchase_open_orders(uuid, text) to authenticated;
comment on function public.purchase_open_orders is
  'Commandes lisibles encore à valider, à livrer ou à ressaisir (200 au plus), les plus attendues d''abord.';
