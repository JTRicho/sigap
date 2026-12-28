-- =============================================================================
-- SIGAP - Circuit des demandes d'achat (étape 2 du circuit voulu par Richo, 28/12/2026)
--   * Le magasinier demande l'achat des articles du magasin arrivés à leur seuil critique, ou d'un
--     article demandé par un service et non stocké.
--   * Aucun demandeur n'indique de prix : c'est toujours le responsable des achats.
--   * Avis motivé : le médecin-chef pour un achat médical (sans voir les montants, il peut le donner
--     avant les prix), le directeur financier pour les autres. L'avis, favorable ou non, est transmis.
--   * Le directeur approuve ou refuse, quel que soit le montant. Pour les demandes, le seuil ne sert
--     plus qu'au nombre de devis ; il reste celui des factures et des paiements au personnel.
--   * Celui qui demande au titre d'une qualité n'a pas à donner son propre avis (médecin-chef pour un
--     achat médical, directeur financier pour un autre) : sa demande va droit au directeur.
-- Les demandes déjà validées ne changent pas ; celles en cours suivent le nouveau circuit.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('purchasing.advise_medical', 'purchasing', 'advise_medical', 'Donner un avis motivé sur les achats médicaux (sans les montants)');
update public.permissions set description = 'Donner un avis motivé sur les achats non médicaux et valider les commandes qui dépassent (finances)'
where code = 'purchasing.approve';
update public.permissions set description = 'Approuver ou refuser toute demande d''achat (direction)' where code = 'purchasing.approve_high';
update public.permissions set description = 'Régler le montant de contrôle, le nombre de devis et la tolérance des achats' where code = 'purchasing.manage_settings';
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values ('MEDECIN_CHEF', 'purchasing.advise_medical'), ('MAGASINIER', 'purchasing.request')) as v (role_code, perm_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.perm_code
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Colonnes
-- -----------------------------------------------------------------------------
alter table public.purchase_requests
  add column medical boolean not null default false,
  add column content_round integer not null default 1;
comment on column public.purchase_requests.medical is
  'Achat médical (produits de santé, matériel de soins) : avis du médecin-chef. Sinon : avis du directeur financier.';
comment on column public.purchase_requests.content_round is
  'Version (round) du dernier envoi par le demandeur : l''avis du médecin-chef, donné sans les prix, vaut tant que le contenu ne change pas.';
comment on column public.purchase_requests.approval_threshold is
  'Seuil en vigueur à l''envoi. Il ne décide plus du nombre d''accords depuis le 28/12/2026 (le directeur approuve tous les montants).';
-- Reprise : sans passer par le verrou des demandes terminées.
alter table public.purchase_requests disable trigger user;
update public.purchase_requests set medical = true where kind = 'HEALTH';
-- L'accord déjà donné par la direction avant l'avis est à redonner, sur la demande avec son avis.
update public.purchase_requests r set round = r.round + 1
where r.status = 'SUBMITTED'
  and exists (select 1 from public.purchase_approvals a
              where a.purchase_request_id = r.id and a.purchase_order_id is null and a.round = r.round
                and a.capacity = 'DIRECTION' and a.decision = 'APPROVED');
alter table public.purchase_requests enable trigger user;
alter table public.purchase_requests
  add constraint purchase_requests_medical check (kind <> 'HEALTH' or medical),
  add constraint purchase_requests_content_round check (content_round between 1 and round),
  drop constraint purchase_requests_to_price,
  add constraint purchase_requests_to_price check (status <> 'TO_PRICE' or priced_by is null);

-- Article du magasin que la ligne réapprovisionne (rempli par la base pour un produit de santé).
alter table public.purchase_request_items
  add column store_item_id uuid,
  add constraint purchase_request_items_store_item foreign key (store_item_id, organization_id) references public.store_items (id, organization_id),
  add constraint purchase_request_items_store_item_unique unique (purchase_request_id, store_item_id);
create index purchase_request_items_store_item_idx on public.purchase_request_items (store_item_id);

-- MEDICAL médecin-chef et FINANCE directeur financier : avis sur la demande (APPROVED favorable, UNFAVORABLE
-- défavorable), toujours transmis au directeur. FINANCE valide aussi les commandes qui dépassent.
alter table public.purchase_approvals drop constraint purchase_approvals_capacity_check;
alter table public.purchase_approvals add constraint purchase_approvals_capacity_check
  check (capacity in ('MEDICAL', 'FINANCE', 'DIRECTION', 'PURCHASING'));
alter table public.purchase_approvals drop constraint purchase_approvals_decision_check;
alter table public.purchase_approvals add constraint purchase_approvals_decision_check
  check (decision in ('APPROVED', 'UNFAVORABLE', 'REFUSED', 'CHANGES_REQUESTED'));
alter table public.purchase_approvals add constraint purchase_approvals_advice
  check ((decision <> 'UNFAVORABLE' or (capacity in ('MEDICAL', 'FINANCE') and purchase_order_id is null))
         and (capacity <> 'MEDICAL' or (decision <> 'REFUSED' and purchase_order_id is null and amount = 0
                                        and btrim(coalesce(reason, '')) <> '')));
drop index public.purchase_approvals_one_per_capacity;
create unique index purchase_approvals_one_per_capacity on public.purchase_approvals
  (purchase_request_id, coalesce(purchase_order_id, '00000000-0000-0000-0000-000000000000'::uuid), round, capacity)
  where decision in ('APPROVED', 'UNFAVORABLE');
drop index public.purchase_approvals_one_per_person;
create unique index purchase_approvals_one_per_person on public.purchase_approvals
  (purchase_request_id, coalesce(purchase_order_id, '00000000-0000-0000-0000-000000000000'::uuid), round, decided_by)
  where decision in ('APPROVED', 'UNFAVORABLE');

-- -----------------------------------------------------------------------------
-- Lecture et verrous
-- -----------------------------------------------------------------------------
-- Produits de santé : le pharmacien et le magasinier les demandent, et reprennent la demande d'un collègue.
create or replace function app.can_request_health_purchase(p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select app.has_permission('purchasing.request', p_facility_id)
     and (app.has_permission('pharmacy.manage_stock', p_facility_id) or app.has_permission('store.issue', p_facility_id))
$$;

create or replace function app.can_read_purchase(p_facility_id uuid, p_requested_by uuid, p_kind text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select app.has_permission('purchasing.view', p_facility_id)
      or (p_requested_by = (select auth.uid()) and app.has_permission('purchasing.request', p_facility_id))
      or (p_kind = 'HEALTH' and (app.has_permission('pharmacy.receive', p_facility_id) or app.has_permission('store.issue', p_facility_id)))
$$;

create or replace function app.guard_purchasing()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_free   text[] := array['status', 'issued_at', 'ended_at', 'ended_by', 'end_reason', 'reopened_at', 'reopened_by',
                           'reopen_reason', 'updated_at', 'updated_by'];
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données des achats ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'purchase_request_items' then
    select r.status into v_status from public.purchase_requests r
    where r.id = case when tg_op = 'INSERT' then new.purchase_request_id else old.purchase_request_id end;
    if tg_op = 'UPDATE' then
      -- Seul le prix estimé se saisit après coup, par les achats, avant la validation. Le total de la
      -- ligne est calculé par la base après ce contrôle.
      if v_status not in ('TO_PRICE', 'SUBMITTED')
         or (to_jsonb(new) - array['estimated_unit_price', 'estimated_total'])
            <> (to_jsonb(old) - array['estimated_unit_price', 'estimated_total']) then
        raise exception 'Une ligne de demande d''achat ne se modifie pas : la demande est soumise de nouveau.' using errcode = '22023';
      end if;
      return new;
    end if;
    if v_status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED') then
      raise exception 'Les lignes d''une demande d''achat validée ou close ne changent plus.' using errcode = '22023';
    end if;
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Les données des achats ne s''effacent pas : annulez avec un motif.' using errcode = '22023';
  end if;
  if tg_table_name = 'purchase_receipts' then
    if old.cancelled_at is not null
       or (to_jsonb(new) - array['cancelled_at', 'cancelled_by', 'cancel_reason'])
          <> (to_jsonb(old) - array['cancelled_at', 'cancelled_by', 'cancel_reason']) then
      raise exception 'Une réception enregistrée ne se modifie pas : annulez-la puis saisissez-la de nouveau.'
        using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'purchase_orders' then
    -- Une commande soldée peut seulement être rouverte.
    if old.status in ('REFUSED', 'CANCELLED') or (old.status = 'CLOSED' and new.status <> 'ISSUED')
       or (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
      raise exception 'Un bon de commande ne se modifie pas : annulez-le et faites-en un autre.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'purchase_requests' then
    if old.status in ('REFUSED', 'CANCELLED', 'CLOSED')
       or (old.status = 'APPROVED' and (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free)) then
      raise exception 'Une demande d''achat validée ou close ne se modifie plus.' using errcode = '22023';
    end if;
    return new;
  end if;
  raise exception 'Cette ligne des achats ne se modifie pas.' using errcode = '22023';
end;
$$;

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
  v_pharma := app.has_permission('pharmacy.receive', p_facility_id) or app.has_permission('store.issue', p_facility_id);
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

-- -----------------------------------------------------------------------------
-- Demande : jamais de prix, nature médicale ou non, articles du magasin
-- -----------------------------------------------------------------------------

drop function app.insert_purchase_request_items(public.purchase_requests, jsonb);
create or replace function app.insert_purchase_request_items(p_request public.purchase_requests, p_lines jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rec     record;
  v_line    jsonb;
  v_label   text;
  v_product public.pharmacy_products;
  v_item    public.store_items;
  v_item_id uuid;
  v_desc    text;
  v_unit    text;
  v_factor  integer;
  v_qty     bigint;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Demande invalide : la liste des articles est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Une demande contient de 1 à 100 articles.' using errcode = '22023';
  end if;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_line := v_rec.line;
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    v_product := null;
    v_item := null;
    if p_request.kind = 'HEALTH' then
      select p.* into v_product from public.pharmacy_products p
      where p.id = app.json_uuid(v_line, 'product_id', v_label || ' : produit') and p.organization_id = p_request.organization_id
      for share;
      if v_product.id is null then
        raise exception '% : choisissez un produit de la pharmacie.', v_label using errcode = '22023';
      end if;
      v_label := format('Ligne %s (%s)', v_rec.n, v_product.name);
      if v_product.status <> 'ACTIVE' then
        raise exception '% : ce produit est suspendu ou retiré, il ne s''achète plus.', v_label using errcode = '22023';
      end if;
      if exists (select 1 from public.purchase_request_items i
                 where i.purchase_request_id = p_request.id and i.product_id = v_product.id) then
        raise exception '% : ce produit figure deux fois, regroupez les quantités.', v_label using errcode = '22023';
      end if;
      v_desc := v_product.name;
      v_unit := coalesce(v_product.purchase_unit, v_product.dispensing_unit);
      v_factor := v_product.units_per_purchase_unit;
      select s.* into v_item from public.store_items s where s.product_id = v_product.id;
    else
      if coalesce(jsonb_typeof(v_line -> 'product_id'), 'null') <> 'null' then
        raise exception '% : les produits de la pharmacie se demandent dans une demande de produits de santé.', v_label
          using errcode = '22023';
      end if;
      if coalesce(jsonb_typeof(v_line -> 'store_item_id'), 'null') <> 'null' then
        v_item_id := app.json_uuid(v_line, 'store_item_id', v_label || ' : article du magasin');
        select s.* into v_item from public.store_items s
        where s.id = v_item_id and s.organization_id = p_request.organization_id for share;
        if v_item.id is null or v_item.kind <> 'GENERAL' then
          raise exception '% : choisissez une fourniture du magasin.', v_label using errcode = '22023';
        end if;
        if not app.has_permission('store.issue', p_request.facility_id) then
          raise exception 'Seul le magasinier demande l''achat d''un article du magasin : demandez-le au magasin.' using errcode = '42501';
        end if;
        if p_request.medical then
          raise exception '% : les fournitures du magasin ne sont pas des achats médicaux.', v_label using errcode = '22023';
        end if;
        v_label := format('Ligne %s (%s)', v_rec.n, v_item.name);
        if v_item.status <> 'ACTIVE' then
          raise exception '% : cet article est suspendu ou retiré, il ne s''achète plus.', v_label using errcode = '22023';
        end if;
        if exists (select 1 from public.purchase_request_items i
                   where i.purchase_request_id = p_request.id and i.store_item_id = v_item.id) then
          raise exception '% : cet article figure deux fois, regroupez les quantités.', v_label using errcode = '22023';
        end if;
        v_desc := v_item.name;
        v_unit := coalesce(v_item.purchase_unit, v_item.unit_label);
      else
        v_desc := app.json_text(v_line, 'description', 200, v_label || ' : désignation');
        if v_desc is null then
          raise exception '% : écrivez ce qu''il faut acheter.', v_label using errcode = '22023';
        end if;
        v_unit := coalesce(app.json_text(v_line, 'unit_label', 30, v_label || ' : unité'), 'unité');
      end if;
      -- Hors pharmacie, commandes et livraisons se comptent en unités d'achat.
      v_factor := 1;
    end if;
    v_qty := app.jsonb_int(v_line -> 'quantity');
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité est un nombre entier de 1 à 1 000 000 (unité : %).', v_label, v_unit
        using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(v_line -> 'estimated_unit_price'), 'null') <> 'null' then
      raise exception '% : le prix n''est pas saisi par le demandeur, c''est le responsable des achats qui l''indique.', v_label
        using errcode = '22023';
    end if;
    insert into public.purchase_request_items (organization_id, facility_id, purchase_request_id, line_number, product_id, store_item_id,
                                               description, unit_label, units_per_unit, quantity, notes)
    values (p_request.organization_id, p_request.facility_id, p_request.id, v_rec.n, v_product.id, v_item.id, v_desc, v_unit, v_factor, v_qty,
            app.json_text(v_line, 'notes', 300, v_label || ' : précision'));
  end loop;
end;
$$;

drop function public.submit_purchase_request(uuid, text, text, jsonb, uuid, date, text, uuid);
create or replace function public.submit_purchase_request(
  p_facility_id   uuid,
  p_kind          text,
  p_reason        text,
  p_lines         jsonb,
  p_service_id    uuid default null,
  p_needed_by     date default null,
  p_priority      text default 'NORMAL',
  p_submission_id uuid default null,
  p_medical       boolean default false
)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_reason text := app.optional_text(p_reason, 500, 'Raison de l''achat');
  v_row    public.purchase_requests;
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('purchasing.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander un achat dans cet établissement.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('HEALTH', 'GENERAL') then
    raise exception 'Type d''achat : produits de santé ou autres achats.' using errcode = '22023';
  end if;
  if p_kind = 'HEALTH' and not app.can_request_health_purchase(p_facility_id) then
    raise exception 'Seuls le pharmacien et le magasinier demandent l''achat de produits de santé.' using errcode = '42501';
  end if;
  if p_submission_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('purchase_request:' || p_submission_id::text, 0));
    select r.* into v_row from public.purchase_requests r where r.organization_id = v_org and r.submission_id = p_submission_id;
    if v_row.id is not null then
      if v_row.requested_by <> auth.uid() or v_row.facility_id <> p_facility_id then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  perform app.check_purchase_request_fields(v_org, p_facility_id, v_reason, p_priority, p_service_id, p_needed_by);
  insert into public.purchase_requests (organization_id, facility_id, kind, service_id, reason, priority, needed_by,
                                        estimated_total, approval_threshold, requested_by, submission_id, status, medical)
  select v_org, p_facility_id, p_kind, p_service_id, v_reason, p_priority, p_needed_by, 0, s.high_value_threshold, auth.uid(),
         p_submission_id, 'TO_PRICE', p_kind = 'HEALTH' or coalesce(p_medical, false)
  from app.get_purchasing_settings(v_org) s
  returning * into v_row;
  perform app.insert_purchase_request_items(v_row, p_lines);
  perform app.emit_event('purchasing.request_submitted', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('kind', v_row.kind, 'medical', v_row.medical));
  return v_row;
end;
$$;
comment on function public.submit_purchase_request is
  'Demande un achat, sans prix. p_medical : matériel de soins, soumis à l''avis du médecin-chef (toujours vrai pour les produits de santé) (purchasing.request).';

drop function public.update_purchase_request(uuid, text, jsonb, uuid, date, text, timestamptz);
create or replace function public.update_purchase_request(
  p_id                  uuid,
  p_reason              text,
  p_lines               jsonb,
  p_service_id          uuid,
  p_needed_by           date,
  p_priority            text,
  p_expected_updated_at timestamptz,
  p_medical             boolean default null
)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_requests := app.lock_purchase_request(p_id);
  v_reason text := app.optional_text(p_reason, 500, 'Raison de l''achat');
begin
  if not app.has_permission('purchasing.request', v_row.facility_id)
     or (v_row.kind = 'GENERAL' and v_row.requested_by <> auth.uid())
     or (v_row.kind = 'HEALTH' and not app.can_request_health_purchase(v_row.facility_id)) then
    raise exception 'Seul le demandeur modifie sa demande d''achat (ou un collègue de la pharmacie ou du magasin, pour les produits de santé).'
      using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED') then
    raise exception 'Cette demande ne se modifie plus.' using errcode = '22023';
  end if;
  perform app.check_purchase_request_fields(v_row.organization_id, v_row.facility_id, v_reason, p_priority, p_service_id,
                                            case when p_needed_by is distinct from v_row.needed_by then p_needed_by end);
  delete from public.purchase_request_items i where i.purchase_request_id = p_id;
  v_row.medical := v_row.kind = 'HEALTH' or coalesce(p_medical, v_row.medical);
  perform app.insert_purchase_request_items(v_row, p_lines);
  update public.purchase_requests
     set reason = v_reason, service_id = p_service_id, needed_by = p_needed_by, priority = p_priority,
         medical = v_row.medical,
         estimated_total = 0, status = 'TO_PRICE', round = round + 1, content_round = round + 1, requested_by = auth.uid(), priced_by = null, priced_at = null, pricers = '{}',
         approval_threshold = (select s.high_value_threshold from app.get_purchasing_settings(v_row.organization_id) s)
   where id = p_id returning * into v_row;
  -- Les devis portaient sur l'ancien contenu.
  update public.purchase_quotes set status = 'WITHDRAWN', withdraw_reason = 'La demande a été modifiée'
  where purchase_request_id = p_id and status = 'ACTIVE';
  perform app.emit_event('purchasing.request_submitted', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('kind', v_row.kind, 'medical', v_row.medical));
  return v_row;
end;
$$;
comment on function public.update_purchase_request is
  'Le demandeur corrige et envoie de nouveau sa demande tant qu''elle n''est pas approuvée ; prix, avis et devis tombent. p_medical vide : nature inchangée.';

create or replace function public.cancel_purchase_request(p_id uuid, p_reason text)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_requests := app.lock_purchase_request(p_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  if v_row.requested_by <> auth.uid()
     and not (v_row.kind = 'HEALTH' and app.can_request_health_purchase(v_row.facility_id)) then
    raise exception 'Seul le demandeur retire sa demande d''achat (ou un collègue de la pharmacie ou du magasin, pour les produits de santé).'
      using errcode = '42501';
  end if;
  if v_row.status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED') then
    raise exception 'Cette demande est déjà terminée.' using errcode = '22023';
  end if;
  if exists (select 1 from public.purchase_orders o where o.purchase_request_id = p_id
             and o.status in ('TO_APPROVE', 'ISSUED', 'CLOSED')) then
    raise exception 'Une commande a déjà été passée pour cette demande : voyez avec le responsable des achats.'
      using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous retirez cette demande.' using errcode = '22023';
  end if;
  update public.purchase_requests
     set status = 'CANCELLED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
   where id = p_id returning * into v_row;
  perform app.emit_event('purchasing.request_cancelled', 'purchase_request', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;

-- Produits de santé compris. Corriger un prix annule l'avis du directeur financier (il porte sur un
-- montant), pas celui du médecin-chef.
create or replace function public.price_purchase_request(p_id uuid, p_prices jsonb, p_expected_updated_at timestamptz)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.purchase_requests := app.lock_purchase_request(p_id);
  v_item  record;
  v_given jsonb;
  v_price bigint;
  v_total numeric := 0;
  v_same  boolean := true;
begin
  if not app.has_permission('purchasing.order', v_row.facility_id) then
    raise exception 'Seul le responsable des achats indique les prix.' using errcode = '42501';
  end if;
  if auth.uid() = v_row.requested_by then
    raise exception 'Personne n''indique les prix de sa propre demande.' using errcode = '42501';
  end if;
  if v_row.medical and (app.purchase_advice(v_row)).decided_by = auth.uid() then
    raise exception 'La personne qui a donné l''avis n''indique pas les prix.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status not in ('TO_PRICE', 'SUBMITTED') then
    raise exception 'Les prix de cette demande ne se saisissent pas ou plus.' using errcode = '22023';
  end if;
  if p_prices is null or jsonb_typeof(p_prices) <> 'array' then
    raise exception 'Prix invalides : la liste est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_prices) <> (select count(*) from public.purchase_request_items i where i.purchase_request_id = p_id) then
    raise exception 'Donnez un prix pour chaque article de la demande.' using errcode = '22023';
  end if;
  for v_item in select i.* from public.purchase_request_items i where i.purchase_request_id = p_id order by i.line_number loop
    select p.value into v_given from jsonb_array_elements(p_prices) p
    where jsonb_typeof(p.value) = 'object' and p.value ->> 'item_id' = v_item.id::text limit 1;
    v_price := app.jsonb_int(v_given -> 'estimated_unit_price');
    if v_price is null or v_price not between 1 and 1000000000 then
      raise exception 'Ligne % (%) : donnez un prix estimé, en FCFA entiers, taxes comprises (unité : %).',
        v_item.line_number, v_item.description, v_item.unit_label using errcode = '22023';
    end if;
    v_same := v_same and v_item.estimated_unit_price is not distinct from v_price;
    update public.purchase_request_items set estimated_unit_price = v_price where id = v_item.id;
    v_total := v_total + v_item.quantity::numeric * v_price;
  end loop;
  if v_total > 100000000000 then
    raise exception 'Le total estimé (% FCFA) est trop grand : vérifiez les quantités et les prix.', app.fcfa(v_total)
      using errcode = '22023';
  end if;
  -- Renvoyer les mêmes prix annulerait pour rien l'avis déjà donné. Anciennes demandes du pharmacien :
  -- les achats peuvent reprendre à leur compte des prix qu'ils n'ont pas saisis.
  if v_same and v_row.priced_by is not null then
    raise exception 'Aucun prix n''a changé.' using errcode = '22023';
  end if;
  update public.purchase_requests
     set estimated_total = v_total, round = round + case when status = 'SUBMITTED' then 1 else 0 end, status = 'SUBMITTED',
         priced_by = auth.uid(), priced_at = now(), pricers = array_append(array_remove(pricers, auth.uid()), auth.uid()),
         approval_threshold = (select s.high_value_threshold from app.get_purchasing_settings(v_row.organization_id) s)
   where id = p_id returning * into v_row;
  perform app.emit_event('purchasing.request_priced', 'purchase_request', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- Avis, puis approbation
-- -----------------------------------------------------------------------------
-- Avis qui vaut pour la version actuelle de la demande (ligne vide : pas encore donné).
create or replace function app.purchase_advice(p_request public.purchase_requests)
returns public.purchase_approvals
language sql
stable
set search_path = ''
as $$
  select a.* from public.purchase_approvals a
  where a.purchase_request_id = p_request.id and a.purchase_order_id is null
    and a.capacity = case when p_request.medical then 'MEDICAL' else 'FINANCE' end
    and a.decision in ('APPROVED', 'UNFAVORABLE')
    and a.round >= case when p_request.medical then p_request.content_round else p_request.round end
  order by a.decided_at desc limit 1
$$;

-- Qui doit encore se prononcer, dans l'ordre. Demande : l'avis (sauf si le demandeur a lui-même cette
-- qualité), puis la direction, quel que soit le montant. Commande qui dépasse le montant approuvé :
-- les finances et la direction, sans ordre.
drop function app.purchase_missing_capacities(public.purchase_requests, uuid, integer, numeric);
create or replace function app.purchase_missing_capacities(p_request public.purchase_requests, p_order_id uuid, p_round integer)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_given   text[];
  v_missing text[] := array[]::text[];
  -- Le demandeur a lui-même la qualité attendue : on ne lui demande pas son propre avis. Sauf s'il est
  -- aussi directeur : sa demande doit être vue par quelqu'un d'autre.
  v_skip    boolean := app.user_has_permission(p_request.requested_by,
                         case when p_request.medical and p_order_id is null then 'purchasing.advise_medical' else 'purchasing.approve' end, p_request.facility_id)
                       and not app.user_has_permission(p_request.requested_by, 'purchasing.approve_high', p_request.facility_id);
begin
  select coalesce(array_agg(a.capacity::text), '{}') into v_given
  from public.purchase_approvals a
  where a.purchase_request_id = p_request.id and a.purchase_order_id is not distinct from p_order_id
    and a.round = p_round and a.decision = 'APPROVED';
  if p_order_id is not null then
    if not 'FINANCE' = any (v_given) and not v_skip then
      v_missing := v_missing || 'FINANCE'::text;
    end if;
  elsif (app.purchase_advice(p_request)).id is null
        and not v_skip then
    v_missing := v_missing || case when p_request.medical then 'MEDICAL' else 'FINANCE' end::text;
  end if;
  if not 'DIRECTION' = any (v_given) then
    v_missing := v_missing || 'DIRECTION'::text;
  end if;
  return v_missing;
end;
$$;

-- Ce que la personne connectée peut faire maintenant de la demande : ADVISE donner l'avis, DECIDE
-- approuver, refuser ou renvoyer, REFUSE refuser seulement (l'avis ou les prix manquent), vide : rien.
create or replace function app.purchase_request_action(p_request public.purchase_requests)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_me     uuid := auth.uid();
  v_advice public.purchase_approvals;
  v_first  text;
begin
  if v_me is null or p_request.status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED') or v_me = any (p_request.pricers) then
    return null;
  end if;
  v_first := (app.purchase_missing_capacities(p_request, null, p_request.round))[1];
  -- Un avis non médical porte sur un montant : il attend les prix.
  if v_me not in (p_request.requested_by, p_request.created_by)
     and ((v_first = 'MEDICAL' and p_request.status in ('TO_PRICE', 'SUBMITTED') and app.has_permission('purchasing.advise_medical', p_request.facility_id))
          or (v_first = 'FINANCE' and p_request.status = 'SUBMITTED' and app.has_permission('purchasing.approve', p_request.facility_id))) then
    return 'ADVISE';
  end if;
  if not app.has_permission('purchasing.approve_high', p_request.facility_id) then
    return null;
  end if;
  v_advice := app.purchase_advice(p_request);
  if v_advice.decided_by = v_me then
    return null;
  end if;
  -- Demande du directeur lui-même : personne n'est au-dessus de lui, mais il lui faut l'avis favorable
  -- d'un autre. created_by : la demande reprise par un collègue reste aussi celle de son premier auteur.
  if v_me in (p_request.requested_by, p_request.created_by) then
    return case when v_me = p_request.requested_by and p_request.status = 'SUBMITTED' and v_advice.decision = 'APPROVED' then 'DECIDE' end;
  end if;
  return case when p_request.status = 'SUBMITTED' and v_first = 'DIRECTION' then 'DECIDE' else 'REFUSE' end;
end;
$$;

-- advise_purchase_request : FAVORABLE, UNFAVORABLE, ou CHANGES_REQUESTED (renvoi au demandeur) ; toujours motivé.
-- p_expected_round : version lue (content_round pour un achat médical, dont l'avis ignore les prix ;
-- round pour les autres). Ne rend rien : le médecin-chef ne voit pas les montants.
create or replace function public.advise_purchase_request(p_id uuid, p_opinion text, p_reason text, p_expected_round integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_requests;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_right  text;
begin
  select r.* into v_row from public.purchase_requests r
  where r.id = p_id and r.organization_id = app.current_organization_id() for update;
  v_right := case when v_row.medical then 'purchasing.advise_medical' else 'purchasing.approve' end;
  if v_row.id is null or auth.uid() is null or v_row.facility_id not in (select app.current_facility_ids())
     or not (app.has_permission(v_right, v_row.facility_id) or app.can_read_purchase(v_row.facility_id, v_row.requested_by, v_row.kind)) then
    raise exception 'Cette demande d''achat est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission(v_right, v_row.facility_id) then
    raise exception 'L''avis attendu est celui %.', case when v_row.medical then 'du médecin-chef' else 'du directeur financier' end
      using errcode = '42501';
  end if;
  if auth.uid() in (v_row.requested_by, v_row.created_by) then
    raise exception 'Personne ne donne un avis sur sa propre demande d''achat.' using errcode = '42501';
  end if;
  if auth.uid() = any (v_row.pricers) then
    raise exception 'La personne qui a indiqué les prix ne donne pas d''avis sur la demande.' using errcode = '42501';
  end if;
  if p_opinion is null or p_opinion not in ('FAVORABLE', 'UNFAVORABLE', 'CHANGES_REQUESTED') then
    raise exception 'Avis : favorable, défavorable, ou renvoi au demandeur.' using errcode = '22023';
  end if;
  if p_expected_round is distinct from (case when v_row.medical then v_row.content_round else v_row.round end) then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status <> 'SUBMITTED' and not (v_row.medical and v_row.status = 'TO_PRICE') then
    raise exception 'Cette demande n''attend pas d''avis.' using errcode = '22023';
  end if;
  if app.purchase_request_action(v_row) is distinct from 'ADVISE' then
    raise exception 'L''avis sur cette demande est déjà donné, ou n''est pas nécessaire.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Un avis est motivé : écrivez pourquoi, le directeur et le demandeur le liront.' using errcode = '22023';
  end if;
  insert into public.purchase_approvals (organization_id, facility_id, purchase_request_id, round, capacity, decision,
                                         amount, reason, decided_by)
  values (v_row.organization_id, v_row.facility_id, p_id, v_row.round, case when v_row.medical then 'MEDICAL' else 'FINANCE' end,
          case p_opinion when 'FAVORABLE' then 'APPROVED' else p_opinion end,
          case when v_row.medical then 0 else v_row.estimated_total end, v_reason, auth.uid());
  if p_opinion = 'CHANGES_REQUESTED' then
    update public.purchase_requests set status = 'CHANGES_REQUESTED' where id = p_id;
  elsif v_row.status = 'SUBMITTED' then
    -- Le directeur recharge la demande avec son avis. Pendant que les achats saisissent les prix, rien ne bouge pour eux.
    update public.purchase_requests set updated_at = now() where id = p_id;
  end if;
  perform app.emit_event('purchasing.request_advised', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('opinion', p_opinion));
end;
$$;
comment on function public.advise_purchase_request is
  'Avis motivé sur une demande d''achat, transmis au directeur : médecin-chef pour un achat médical (purchasing.advise_medical), directeur financier pour les autres (purchasing.approve).';

-- decide_purchase_request : le directeur approuve après l'avis ; il peut refuser à tout moment.
create or replace function public.decide_purchase_request(
  p_id uuid, p_decision text, p_reason text, p_expected_updated_at timestamptz
)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_requests := app.lock_purchase_request(p_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_advice public.purchase_approvals := app.purchase_advice(v_row);
  v_own    boolean := auth.uid() in (v_row.requested_by, v_row.created_by);
  v_action text;
begin
  if not app.has_permission('purchasing.approve_high', v_row.facility_id) then
    raise exception 'Seul le directeur approuve ou refuse une demande d''achat.' using errcode = '42501';
  end if;
  if auth.uid() = any (v_row.pricers) then
    raise exception 'La personne qui a indiqué les prix ne valide pas la demande.' using errcode = '42501';
  end if;
  if v_advice.decided_by = auth.uid() then
    raise exception 'Vous avez donné l''avis sur cette demande : une autre personne doit l''approuver.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('APPROVED', 'REFUSED', 'CHANGES_REQUESTED') then
    raise exception 'Décision : approuver, refuser ou renvoyer au demandeur.' using errcode = '22023';
  end if;
  if v_own and (auth.uid() <> v_row.requested_by or p_decision <> 'APPROVED') then
    raise exception 'C''est votre demande : vous ne pouvez que la modifier, la retirer, ou l''approuver après un avis favorable.'
      using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED') or (v_row.status <> 'SUBMITTED' and p_decision <> 'REFUSED') then
    raise exception 'Cette demande n''est pas à approuver.' using errcode = '22023';
  end if;
  v_action := app.purchase_request_action(v_row);
  if v_action is distinct from 'DECIDE' and p_decision <> 'REFUSED' then
    if v_own and v_advice.decision = 'UNFAVORABLE' then
      raise exception 'L''avis sur votre propre demande est défavorable : modifiez-la ou retirez-la.' using errcode = '42501';
    end if;
    raise exception 'L''avis % n''est pas encore donné.', case when v_row.medical then 'du médecin-chef' else 'du directeur financier' end
      using errcode = '22023';
  end if;
  if p_decision <> 'APPROVED' and v_reason is null then
    raise exception 'Indiquez le motif, le demandeur le lira.' using errcode = '22023';
  end if;
  if p_decision = 'APPROVED' and v_advice.decision = 'UNFAVORABLE' and v_reason is null then
    raise exception 'L''avis est défavorable : écrivez pourquoi vous approuvez quand même.' using errcode = '22023';
  end if;
  insert into public.purchase_approvals (organization_id, facility_id, purchase_request_id, round, capacity, decision,
                                         amount, reason, decided_by)
  values (v_row.organization_id, v_row.facility_id, p_id, v_row.round, 'DIRECTION', p_decision, v_row.estimated_total,
          v_reason, auth.uid());
  update public.purchase_requests
     set status = p_decision, approved_at = case when p_decision = 'APPROVED' then now() end
   where id = p_id returning * into v_row;
  perform app.emit_event('purchasing.request_decided', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('decision', p_decision, 'status', v_row.status));
  return v_row;
end;
$$;
comment on function public.decide_purchase_request is
  'Le directeur approuve (après l''avis), refuse ou renvoie une demande d''achat, quel que soit son montant (purchasing.approve_high).';

-- Montant que les commandes d'une demande peuvent atteindre sans nouvelle validation : le montant
-- approuvé + la tolérance, ou un dépassement déjà accepté pour une commande en cours ou soldée.
create or replace function app.purchase_authorized_amount(p_request public.purchase_requests)
returns numeric
language sql
stable
set search_path = ''
as $$
  select greatest(
    floor(p_request.estimated_total * (100 + s.order_tolerance_percent) / 100),
    (select coalesce(max(o.approval_amount - (select coalesce(sum(x.total_amount), 0) from public.purchase_orders x
                                              where x.id = any (o.approval_order_ids)
                                                and x.status in ('REFUSED', 'CANCELLED'))), 0)
     from public.purchase_orders o
     where o.purchase_request_id = p_request.id and o.status in ('ISSUED', 'CLOSED')))
  from app.get_purchasing_settings(p_request.organization_id) s
$$;
-- Commande qui dépasse : les finances ET la direction, quel que soit le montant.
create or replace function public.decide_purchase_order(
  p_id uuid, p_decision text, p_reason text, p_expected_updated_at timestamptz
)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.purchase_orders := app.lock_purchase_order(p_id);
  v_req      public.purchase_requests;
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_capacity text;
  v_missing  text[];
begin
  if not (app.has_permission('purchasing.approve', v_row.facility_id)
          or app.has_permission('purchasing.approve_high', v_row.facility_id)) then
    raise exception 'Vous n''avez pas le droit de valider une commande.' using errcode = '42501';
  end if;
  -- Exception : le directeur qui a fait la demande donne lui-même l'accord de la direction sur un
  -- dépassement ; les finances valident de toute façon.
  select r.* into v_req from public.purchase_requests r where r.id = v_row.purchase_request_id;
  if auth.uid() = any (v_req.pricers) then
    raise exception 'La personne qui a indiqué les prix ne valide pas la commande.' using errcode = '42501';
  end if;
  if auth.uid() = v_row.ordered_by
     or (auth.uid() = v_req.created_by and auth.uid() <> v_row.requested_by)
     or (auth.uid() = v_row.requested_by and not app.has_permission('purchasing.approve_high', v_row.facility_id)) then
    raise exception 'Ni le demandeur ni celui qui passe la commande ne la valident.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('APPROVED', 'REFUSED') then
    raise exception 'Décision : valider ou refuser.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette commande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status <> 'TO_APPROVE' then
    raise exception 'Cette commande n''est pas à valider.' using errcode = '22023';
  end if;
  if p_decision = 'REFUSED' and v_reason is null then
    raise exception 'Indiquez le motif du refus.' using errcode = '22023';
  end if;
  if exists (select 1 from public.purchase_approvals a where a.purchase_order_id = p_id
             and a.decision = 'APPROVED' and a.decided_by = auth.uid()) then
    raise exception 'Vous avez déjà validé cette commande : une autre personne doit la valider.' using errcode = '22023';
  end if;
  v_missing := app.purchase_missing_capacities(v_req, p_id, 1);
  if auth.uid() = v_row.requested_by then
    v_missing := array_remove(v_missing, 'FINANCE');
    if cardinality(v_missing) = 0 then
      raise exception 'Vous avez fait la demande : le directeur financier valide cette commande.' using errcode = '42501';
    end if;
  end if;
  v_capacity := app.purchase_decider_capacity(v_row.facility_id, v_missing);
  if p_decision = 'APPROVED' then
    perform app.check_purchase_supplier(v_row.organization_id, v_row.supplier_id, v_row.kind);
  end if;
  insert into public.purchase_approvals (organization_id, facility_id, purchase_request_id, purchase_order_id, round,
                                         capacity, decision, amount, reason, decided_by)
  values (v_row.organization_id, v_row.facility_id, v_row.purchase_request_id, p_id, 1, v_capacity, p_decision,
          v_row.approval_amount, v_reason, auth.uid());
  if p_decision = 'REFUSED' then
    update public.purchase_orders set status = 'REFUSED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
    where id = p_id returning * into v_row;
  elsif cardinality(app.purchase_missing_capacities(v_req, p_id, 1)) = 0 then
    update public.purchase_orders set status = 'ISSUED', issued_at = now() where id = p_id returning * into v_row;
  else
    update public.purchase_orders set updated_at = now() where id = p_id returning * into v_row;
  end if;
  perform app.emit_event('purchasing.order_decided', 'purchase_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('decision', p_decision, 'status', v_row.status));
  return v_row;
end;
$$;
comment on function public.decide_purchase_order is
  'Valide ou refuse une commande qui dépasse le montant approuvé : finances ET direction (purchasing.approve, purchasing.approve_high).';
comment on function public.set_purchasing_settings is
  'Règle le montant à partir duquel il faut plusieurs devis, leur nombre et la tolérance des commandes (purchasing.manage_settings).';

-- -----------------------------------------------------------------------------
-- Lectures
-- -----------------------------------------------------------------------------
drop function public.purchase_missing_approvals(uuid[]);
create or replace function public.purchase_missing_approvals(p_request_ids uuid[])
returns table (request_id uuid, requested_by_direction boolean, missing text[], action text)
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
         case when r.status in ('TO_PRICE', 'SUBMITTED')
              then app.purchase_missing_capacities(r, null, r.round)
              else array[]::text[] end,
         app.purchase_request_action(r)
  from public.purchase_requests r
  where r.id = any (p_request_ids) and r.organization_id = app.current_organization_id()
    and app.can_read_purchase(r.facility_id, r.requested_by, r.kind);
end;
$$;
comment on function public.purchase_missing_approvals is
  'Par demande lisible : qui doit encore se prononcer (MEDICAL ou FINANCE avis, puis DIRECTION), et ce que la personne connectée peut faire (ADVISE, DECIDE, REFUSE).';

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
         o.status = 'TO_APPROVE' and v_me <> o.ordered_by and v_me <> all (r.pricers)
           and (v_me = o.requested_by or v_me is distinct from r.created_by)
           and not exists (select 1 from public.purchase_approvals a
                           where a.purchase_order_id = o.id and a.decision = 'APPROVED' and a.decided_by = v_me)
           and (('FINANCE' = any (m.missing) and v_me <> o.requested_by and app.has_permission('purchasing.approve', o.facility_id))
                or ('DIRECTION' = any (m.missing) and app.has_permission('purchasing.approve_high', o.facility_id))),
         d.delivery,
         coalesce(app.purchase_order_correctable(o.id), false)
  from public.purchase_orders o
  join public.purchase_requests r on r.id = o.purchase_request_id
  cross join lateral (select case when o.status = 'TO_APPROVE' then app.purchase_missing_capacities(r, o.id, 1)
                                  else array[]::text[] end as missing) m
  cross join lateral (
    select case when bool_and(x.received >= x.ordered) then 'COMPLETE' when bool_or(x.received > 0) then 'PARTIAL' else 'NONE' end as delivery
    from (select i.quantity::bigint * i.units_per_unit as ordered, app.purchase_item_received(i.id) as received
          from public.purchase_order_items i where i.purchase_order_id = o.id) x) d
  where o.id = any (p_order_ids) and o.organization_id = app.current_organization_id()
    and app.can_read_purchase(o.facility_id, o.requested_by, o.kind);
end;
$$;

-- Achats médicaux pour l'avis du médecin-chef, SANS les montants, avec les stocks du magasin et de la
-- pharmacie. p_pending : ceux qui attendent un avis ; sinon ceux dont l'avis a été donné depuis p_since.
create or replace function public.purchase_medical_advice(p_facility_id uuid, p_pending boolean default true, p_since date default null)
returns table (
  request_id uuid, request_number varchar, kind varchar, content_round integer, service_name varchar, reason varchar, priority varchar,
  needed_by date, requested_at timestamptz, requested_by_name varchar, status varchar, can_advise boolean,
  opinion varchar, opinion_reason varchar, advised_at timestamptz, advised_by_name varchar, items jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org   uuid := app.current_organization_id();
  v_today date;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('purchasing.advise_medical', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux avis sur les achats médicaux de cet établissement.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  return query
  select r.id, r.request_number, r.kind, r.content_round, s.name::varchar, r.reason, r.priority, r.needed_by, r.requested_at,
         rq.display_name::varchar, r.status, coalesce(app.purchase_request_action(r) = 'ADVISE', false),
         a.decision, a.reason, a.decided_at, ad.display_name::varchar,
         (select jsonb_agg(jsonb_build_object(
                   'description', i.description, 'quantity', i.quantity, 'unit_label', i.unit_label, 'units_per_unit', i.units_per_unit,
                   'notes', i.notes, 'stock_unit', p.dispensing_unit,
                   'store_available', case when i.store_item_id is not null then
                     (select coalesce(sum(l.quantity_available), 0) from public.store_lots l
                      where l.facility_id = r.facility_id and l.item_id = i.store_item_id and l.quantity_available > 0 and app.store_lot_usable(l)) end,
                   'critical_level', si.critical_level,
                   'pharmacy_available', case when i.product_id is not null then
                     (select coalesce(sum(b.quantity_available), 0) from public.pharmacy_batches b
                      where b.facility_id = r.facility_id and b.product_id = i.product_id and b.status = 'AVAILABLE' and b.expiry_date >= v_today) end,
                   'pharmacy_minimum', p.minimum_stock) order by i.line_number)
          from public.purchase_request_items i
          left join public.store_items si on si.id = i.store_item_id
          left join public.pharmacy_products p on p.id = i.product_id
          where i.purchase_request_id = r.id)
  from public.purchase_requests r
  join public.profiles rq on rq.id = r.requested_by
  left join public.services s on s.id = r.service_id
  -- Dernier avis, renvoi compris, sur le contenu actuel.
  left join lateral (select x.* from public.purchase_approvals x
                     where x.purchase_request_id = r.id and x.capacity = 'MEDICAL' and x.round >= r.content_round
                     order by x.decided_at desc limit 1) a on true
  left join public.profiles ad on ad.id = a.decided_by
  where r.facility_id = p_facility_id and r.organization_id = v_org and r.medical
    and case when coalesce(p_pending, true)
             then a.id is null and r.status in ('TO_PRICE', 'SUBMITTED')
                  and 'MEDICAL' = any (app.purchase_missing_capacities(r, null, r.round))
             else a.decided_at >= app.org_day_start(v_org, coalesce(p_since, v_today - 90)) end
  order by case when coalesce(p_pending, true) then r.priority end desc,
           case when coalesce(p_pending, true) then r.requested_at end, a.decided_at desc
  limit 200;
end;
$$;
comment on function public.purchase_medical_advice is
  'Demandes d''achat médicales à étudier par le médecin-chef, sans les montants, avec les stocks (purchasing.advise_medical).';

-- Articles du magasin à leur seuil critique, ce qui est déjà demandé ou commandé, et la quantité à
-- proposer (jusqu'au stock maximum, sinon deux fois le seuil), en unités d'achat.
create or replace function public.store_purchase_needs(p_facility_id uuid)
returns table (
  item_id uuid, product_id uuid, kind varchar, name varchar, unit_label varchar, stock_unit varchar, units_per_unit integer,
  critical_level integer, maximum_level integer, quantity_available bigint, quantity_expected bigint, suggested_quantity bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au stock du magasin de cet établissement.' using errcode = '42501';
  end if;
  return query
  with need as (
    select i.*, coalesce((select sum(l.quantity_available) from public.store_lots l
                          where l.facility_id = p_facility_id and l.item_id = i.id and l.quantity_available > 0 and app.store_lot_usable(l)), 0)::bigint as available
    from public.store_items i
    where i.organization_id = app.current_organization_id() and i.status = 'ACTIVE' and i.critical_level > 0
  ), waited as (
    select n.*,
           -- Lignes de demandes en cours pas encore commandées, et commandes pas encore reçues, en unités de stock.
           ((select coalesce(sum(greatest(x.quantity - app.purchase_item_ordered(x.id), 0)), 0)
             from public.purchase_request_items x join public.purchase_requests r on r.id = x.purchase_request_id
             where r.facility_id = p_facility_id and r.status in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED')
               and (x.store_item_id = n.id or x.product_id = n.product_id))
            + (select coalesce(sum(greatest(o.quantity - app.purchase_item_received(o.id)::numeric / o.units_per_unit, 0)), 0)
               from public.purchase_order_items o
               join public.purchase_orders c on c.id = o.purchase_order_id
               join public.purchase_request_items x on x.id = o.purchase_request_item_id
               where c.facility_id = p_facility_id and c.status in ('TO_APPROVE', 'ISSUED')
                 and (x.store_item_id = n.id or x.product_id = n.product_id))) * n.units_per_purchase_unit as expected
    from need n where n.available <= n.critical_level
  )
  select w.id, w.product_id, w.kind, w.name, coalesce(w.purchase_unit, w.unit_label), w.unit_label, w.units_per_purchase_unit,
         w.critical_level, w.maximum_level, w.available, w.expected::bigint,
         ceil(greatest(coalesce(w.maximum_level, w.critical_level::bigint * 2) - w.available - w.expected, 0)::numeric / w.units_per_purchase_unit)::bigint
  from waited w
  order by w.kind desc, w.name;
end;
$$;
comment on function public.store_purchase_needs is
  'Articles du magasin à leur seuil critique, quantité attendue et quantité à proposer à l''achat (store.view).';

-- Dernier prix payé, taxes comprises, pour chaque ligne d'une demande : aide aux achats à chiffrer.
create or replace function public.purchase_last_prices(p_request_id uuid)
returns table (request_item_id uuid, unit_price bigint, order_date date, supplier_name varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not exists (
       select 1 from public.purchase_requests r
       where r.id = p_request_id and r.organization_id = app.current_organization_id()
         and app.has_permission('purchasing.view', r.facility_id)) then
    raise exception 'Cette demande d''achat est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select i.id, l.price, l.order_date, l.supplier_name
  from public.purchase_request_items i
  cross join lateral (
    select round(oi.unit_price * (1 + oi.tax_rate / 100))::bigint as price, o.order_date, o.supplier_name
    from public.purchase_order_items oi
    join public.purchase_orders o on o.id = oi.purchase_order_id and o.status in ('ISSUED', 'CLOSED')
    join public.purchase_request_items x on x.id = oi.purchase_request_item_id
    where o.organization_id = i.organization_id and o.purchase_request_id <> p_request_id
      and (x.product_id = i.product_id or x.store_item_id = i.store_item_id)
      -- Même conditionnement, sinon les prix ne se comparent pas.
      and oi.unit_label = i.unit_label and oi.units_per_unit = i.units_per_unit
    order by o.order_date desc, o.created_at desc limit 1) l
  where i.purchase_request_id = p_request_id;
end;
$$;
comment on function public.purchase_last_prices is 'Dernier prix payé (taxes comprises) des articles d''une demande, quand on le connaît (purchasing.view).';

-- Une demande de produits de santé attend maintenant ses prix : elle compte comme déjà demandée.
create or replace function public.pharmacy_purchase_needs(p_facility_id uuid)
returns table (
  product_id uuid, code varchar, name varchar, unit_label varchar, units_per_unit integer, minimum_stock integer,
  maximum_stock integer, quantity_available bigint, quantity_expected bigint, suggested_quantity bigint, last_unit_cost bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_today date;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au stock de la pharmacie de cet établissement.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  return query
  with need as (
    select p.id, p.code, p.name, coalesce(p.purchase_unit, p.dispensing_unit) as unit_label,
           p.units_per_purchase_unit as factor, p.minimum_stock, p.maximum_stock,
           (select coalesce(sum(b.quantity_available), 0) from public.pharmacy_batches b
            where b.facility_id = p_facility_id and b.product_id = p.id and b.status = 'AVAILABLE'
              and b.expiry_date >= v_today)::bigint as available,
           -- Attendu : lignes de demandes en cours pas encore commandées, et commandes pas encore reçues.
           (select coalesce(sum(greatest(i.quantity - app.purchase_item_ordered(i.id), 0) * i.units_per_unit), 0)
            from public.purchase_request_items i join public.purchase_requests r on r.id = i.purchase_request_id
            where i.product_id = p.id and r.facility_id = p_facility_id
              and r.status in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED'))::bigint
           + (select coalesce(sum(greatest(i.quantity::bigint * i.units_per_unit - app.purchase_item_received(i.id), 0)), 0)
              from public.purchase_order_items i join public.purchase_orders o on o.id = i.purchase_order_id
              where i.product_id = p.id and o.facility_id = p_facility_id and o.status in ('TO_APPROVE', 'ISSUED'))::bigint
             as expected,
           (select b.unit_cost from public.pharmacy_batches b
            join public.pharmacy_receipts pr on pr.id = b.receipt_id
            where b.facility_id = p_facility_id and b.product_id = p.id and b.unit_cost is not null
            order by pr.received_on desc, b.created_at desc limit 1) as cost
    from public.pharmacy_products p
    where p.organization_id = v_org and p.status = 'ACTIVE' and p.minimum_stock > 0
  )
  select n.id, n.code, n.name, n.unit_label, n.factor, n.minimum_stock, n.maximum_stock, n.available, n.expected,
         ceil(greatest(coalesce(n.maximum_stock, n.minimum_stock::bigint * 2) - n.available - n.expected, 0)::numeric
              / n.factor)::bigint,
         round(n.cost * n.factor)::bigint
  from need n
  where n.available < n.minimum_stock
  order by n.name;
end;
$$;

-- -----------------------------------------------------------------------------
-- Tableaux de bord
-- -----------------------------------------------------------------------------

create or replace function app.dash_purchases_to_decide(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_parts('purchases_to_decide', jsonb_build_array(
    (select app.dash_task('REQUESTS', count(*), count(*) filter (where r.priority = 'URGENT'))
     from public.purchase_requests r
     where r.facility_id = p_facility_id and r.status = 'SUBMITTED' and app.purchase_request_action(r) in ('ADVISE', 'DECIDE')
       -- L'avis médical a sa propre tâche.
       and not (r.medical and app.purchase_request_action(r) = 'ADVISE')),
    (select app.dash_task('ORDERS', count(*))
     from public.purchase_order_follow_up((select coalesce(array_agg(o.id), '{}') from (
       select z.id from public.purchase_orders z where z.facility_id = p_facility_id and z.status = 'TO_APPROVE' order by z.ordered_at limit 500) o)) f
     where f.can_decide),
    (select app.dash_task('INVOICES', count(*)) from public.supplier_invoices i
     where i.facility_id = p_facility_id and i.status = 'TO_APPROVE' and app.supplier_invoice_capacity(i) is not null)))
$$;

create or replace function app.dashboard_medecin_chef(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  w      record;
  v_from timestamptz;
begin
  select * into w from app.dash_periods(v_org);
  v_from := app.org_day_start(v_org, w.today - 29);
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      -- Même point de départ que pour chaque médecin : début de la consultation, sortie de salle, examen réalisé.
      app.dash_parts('unsigned_reports', jsonb_build_array(
        (select app.dash_task('CONSULTATIONS', count(*)) from public.consultations c
         where c.facility_id = p_facility_id and c.status = 'DRAFT' and c.created_at < now() - interval '24 hours'),
        (select app.dash_task('OPERATIVE', count(*)) from public.surgeries s
         where s.facility_id = p_facility_id and s.status = 'COMPLETED' and s.patient_out_room_at < now() - interval '24 hours'
           and not exists (select 1 from public.operative_reports r where r.surgery_id = s.id and r.status = 'SIGNED')),
        (select app.dash_task('ANESTHESIA', count(*)) from public.surgeries s
         where s.facility_id = p_facility_id and s.status = 'COMPLETED' and s.patient_out_room_at < now() - interval '24 hours'
           and not exists (select 1 from public.anesthesia_records r where r.surgery_id = s.id and r.status = 'SIGNED')),
        (select app.dash_task('IMAGING', count(*))
         from public.imaging_order_items i
         join public.imaging_orders o on o.id = i.imaging_order_id and o.status <> 'CANCELLED'
         join public.imaging_performances p on p.id = i.performance_id
         where i.facility_id = p_facility_id and i.status in ('PERFORMED', 'REPORTED') and p.performed_at < now() - interval '24 hours'))),
      (select app.dash_task('purchases_to_advise', count(*), count(*) filter (where r.priority = 'URGENT')) from public.purchase_requests r
       where r.facility_id = p_facility_id and r.medical and r.status in ('TO_PRICE', 'SUBMITTED') and app.purchase_request_action(r) = 'ADVISE')),
    'figures', jsonb_build_array(
      (select app.dash_figure('consultations_month', count(*) filter (where c.signed_at >= w.month_start), count(*) filter (where c.signed_at < w.prev_month_end))
       from public.consultations c where c.facility_id = p_facility_id and c.signed_at >= w.prev_month_start),
      app.dash_bed_occupancy(p_facility_id),
      (select app.dash_figure('stay_length', round((avg(extract(epoch from a.discharged_at - a.admitted_at)) / 86400)::numeric, 1), null, count(*))
       from public.admissions a where a.facility_id = p_facility_id and a.status = 'DISCHARGED' and a.discharged_at >= w.month_start),
      -- Décès constatés dans la clinique : séjour, urgences, bloc, maternité. Un patient compte une seule fois ; un mort-né n'en est pas un.
      (select app.dash_figure('deaths_month', count(distinct x.patient_id))
       from (select a.patient_id from public.discharges d join public.admissions a on a.id = d.admission_id
             where d.facility_id = p_facility_id and d.status = 'SIGNED' and d.died_at >= w.month_start
             union all
             select v.patient_id from public.emergency_visits v where v.facility_id = p_facility_id and v.died_at >= w.month_start and v.outcome = 'DECEASED'
             union all
             select s.patient_id from public.surgeries s
             where s.facility_id = p_facility_id and s.outcome_destination = 'DECEASED' and s.patient_out_room_at >= w.month_start
             union all
             select d.patient_id from public.deliveries d
             where d.facility_id = p_facility_id and ((d.discharge_destination = 'DECEASED' and d.discharged_at >= w.month_start)
                                                      or (d.cancel_type = 'MATERNAL_DEATH' and d.cancelled_at >= w.month_start))
             union all
             select coalesce(n.patient_id, n.id) from public.newborns n
             where n.facility_id = p_facility_id and n.discharge_outcome = 'DECEASED' and n.discharge_at >= w.month_start) x)),
    -- Une ligne par activité : des consultations et des séjours ne s'additionnent pas.
    'chart', (
      select jsonb_build_object('key', 'activity_by_kind', 'points',
                                jsonb_agg(jsonb_build_object('label', x.label, 'values', jsonb_build_array(x.n)) order by x.rank, x.n desc, x.label) filter (where x.n > 0 or x.rank < 5))
      from (select 1 as rank, 'CONSULTATIONS' as label, count(*) as n from public.consultations c where c.facility_id = p_facility_id and c.signed_at >= v_from
            union all
            select 2, 'EMERGENCIES', count(*) from public.emergency_visits v where v.facility_id = p_facility_id and v.status <> 'CANCELLED' and v.arrived_at >= v_from
            union all
            select 3, 'SURGERIES', count(*) from public.surgeries s
            where s.facility_id = p_facility_id and s.patient_in_room_at >= v_from and (s.aborted_reason is null or s.incision_at is not null)
            union all
            select 4, 'DELIVERIES', count(*) from public.deliveries d where d.facility_id = p_facility_id and d.delivered_at >= v_from
              and d.status in ('DELIVERED', 'CLOSED') and d.place_of_birth = 'FACILITY'
            union all
            select 5, s.name, count(*) from public.admissions a join public.services s on s.id = a.service_id
            where a.facility_id = p_facility_id and a.admitted_at >= v_from and a.status <> 'CANCELLED' group by s.id, s.name) x));
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('submit_purchase_request', 'update_purchase_request', 'advise_purchase_request', 'purchase_missing_approvals',
                        'purchase_medical_advice', 'store_purchase_needs', 'purchase_last_prices')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace
      and p.proname in ('can_request_health_purchase', 'insert_purchase_request_items', 'purchase_advice', 'purchase_missing_capacities', 'purchase_request_action')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end;
$$;
