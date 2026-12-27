-- =============================================================================
-- SIGAP - Agrément des fournisseurs de produits de santé en deux accords (réponse de Richo au
-- registre, n°104, 27/12/2026)
--   * le pharmacien tient la fiche (coordonnées, justificatif proposé) mais n'agrée plus ;
--   * le médecin-chef agrée : numéro d'agrément et date de fin ; son nom et la date sont gardés
--     (statut TO_CONFIRM : il ne livre pas encore) ;
--   * le directeur donne le second accord (statut APPROVED : il peut livrer) ou renvoie le dossier
--     avec un motif. Jamais la même personne pour les deux accords ;
--   * un renouvellement repasse par les deux accords ; le pharmacien, le médecin-chef et le
--     directeur peuvent suspendre ; lever une suspension renvoie le fournisseur « à agréer » ;
--   * les fournisseurs des autres achats ne changent pas (tenus par les achats, sans agrément).
-- Les fournisseurs déjà agréés par le pharmacien seul repassent « à agréer ».
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('pharmacy.supplier_approve', 'pharmacy', 'supplier_approve',
   'Agréer un fournisseur de produits de santé : numéro d''agrément et date de fin (premier accord)'),
  ('pharmacy.supplier_confirm', 'pharmacy', 'supplier_confirm',
   'Donner le second accord à l''agrément d''un fournisseur de produits de santé (direction)');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values ('MEDECIN_CHEF', 'pharmacy.supplier_approve'), ('DIRECTEUR', 'pharmacy.supplier_confirm')) as v (role_code, code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.code
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Fournisseurs : premier accord (médecin-chef) et second accord (approved_by : directeur)
-- -----------------------------------------------------------------------------
alter table public.pharmacy_suppliers
  add column first_approved_by uuid references public.profiles (id),
  add column first_approved_at timestamptz;
comment on column public.pharmacy_suppliers.first_approved_by is
  'Produits de santé : médecin-chef qui a agréé (numéro d''agrément et date de fin), premier accord.';
comment on column public.pharmacy_suppliers.approved_by is
  'Produits de santé : directeur qui a donné le second accord. Autres achats : qui a activé la fiche.';

alter table public.pharmacy_suppliers drop constraint pharmacy_suppliers_status_check;
-- TO_CONFIRM : agréé par le médecin-chef, attend le second accord du directeur (ne livre pas).
alter table public.pharmacy_suppliers add constraint pharmacy_suppliers_status_check
  check (status in ('APPROVED', 'TO_CONFIRM', 'PENDING', 'SUSPENDED'));

-- Les agréments donnés par le pharmacien seul sont à refaire (un événement par fiche, comme tout
-- changement de statut).
do $$
declare
  r record;
begin
  for r in
    update public.pharmacy_suppliers
       set status = 'PENDING', approved_by = null, approved_at = null,
           status_reason = 'Agrément à refaire : le médecin-chef agrée, puis le directeur confirme.'
     where supplies_health_products and status = 'APPROVED'
    returning id, organization_id
  loop
    perform app.emit_event('pharmacy.supplier_status_changed', 'pharmacy_supplier', r.id, null,
                           jsonb_build_object('status', 'PENDING'), r.organization_id);
  end loop;
end;
$$;
update public.pharmacy_suppliers
   set approved_by = null, approved_at = null
 where supplies_health_products and status in ('PENDING', 'SUSPENDED') and approved_by is not null;

alter table public.pharmacy_suppliers drop constraint pharmacy_suppliers_approved_has_authorization;
alter table public.pharmacy_suppliers add constraint pharmacy_suppliers_approved_has_authorization
  check (case when not supplies_health_products
              then status <> 'APPROVED' or approved_by is not null
              else (status in ('TO_CONFIRM', 'APPROVED')) = (first_approved_by is not null and first_approved_at is not null)
                   and (status = 'APPROVED') = (approved_by is not null and approved_at is not null)
                   and (status not in ('TO_CONFIRM', 'APPROVED')
                        or (authorization_reference is not null and authorization_expires_on is not null))
                   and (status <> 'APPROVED' or approved_by <> first_approved_by)
         end);
alter table public.pharmacy_suppliers add constraint pharmacy_suppliers_other_no_first_approval
  check (supplies_health_products or first_approved_by is null);

comment on table public.pharmacy_suppliers is
  'Fournisseurs de la clinique ; pour les produits de santé, seul un fournisseur agréé par le médecin-chef puis confirmé par le directeur (justificatif valable) peut livrer.';

-- Le médecin-chef et le directeur lisent les fournisseurs de produits de santé.
create policy pharmacy_suppliers_select_approvers on public.pharmacy_suppliers
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and supplies_health_products
         and ((select app.has_permission('pharmacy.supplier_approve'))
              or (select app.has_permission('pharmacy.supplier_confirm'))));

-- Droit sur l'un des établissements de la personne ; rend l'organisation.
create or replace function app.check_pharmacy_supplier_right(p_permissions text[], p_denied text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or not exists (select 1 from app.current_facility_ids() f cross join unnest(p_permissions) c (code)
                                  where app.has_permission(c.code, f)) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke all on function app.check_pharmacy_supplier_right(text[], text) from public;

-- Fiche d'un fournisseur de produits de santé verrouillée, à la bonne version.
create or replace function app.lock_health_supplier(p_org uuid, p_id uuid, p_expected_updated_at timestamptz)
returns public.pharmacy_suppliers
language plpgsql
set search_path = ''
as $$
declare
  v_row public.pharmacy_suppliers;
begin
  select s.* into v_row from public.pharmacy_suppliers s where s.id = p_id and s.organization_id = p_org for update;
  if v_row.id is null then
    raise exception 'Ce fournisseur est introuvable.' using errcode = 'P0002';
  end if;
  if not v_row.supplies_health_products then
    raise exception 'Ce fournisseur est tenu par les achats : il ne livre pas de produits de santé.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null then
    raise exception 'Version de la fiche manquante : rechargez le fournisseur.' using errcode = '22023';
  end if;
  if v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce fournisseur a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_health_supplier(uuid, uuid, timestamptz) from public;

-- -----------------------------------------------------------------------------
-- save_pharmacy_supplier : le pharmacien tient la fiche ; il propose le justificatif tant que le
-- fournisseur est « à agréer », puis le numéro et la date sont ceux du médecin-chef. Il peut
-- mettre « à agréer » (retire l'agrément) ou suspendre ; il n'agrée pas.
-- -----------------------------------------------------------------------------
create or replace function public.save_pharmacy_supplier(
  p_id                       uuid,
  p_name                     text,
  p_supplier_type            text,
  p_status                   text,
  p_authorization_reference  text default null,
  p_authorization_expires_on date default null,
  p_status_reason            text default null,
  p_tax_id                   text default null,
  p_address                  text default null,
  p_phone                    text default null,
  p_email                    text default null,
  p_contact_name             text default null,
  p_contact_phone            text default null,
  p_notes                    text default null,
  p_expected_updated_at      timestamptz default null
)
returns public.pharmacy_suppliers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_pharmacy_catalog_right();
  v_row    public.pharmacy_suppliers;
  v_name   text := app.optional_text(p_name, 150, 'Raison sociale');
  v_auth   text := app.optional_text(p_authorization_reference, 100, 'Justificatif d''habilitation');
  v_reason text := app.optional_text(p_status_reason, 300, 'Motif');
  v_email  text := app.optional_text(p_email, 150, 'Courriel');
  v_keeps  boolean;
  v_old    text;
begin
  if v_name is null then
    raise exception 'Raison sociale : obligatoire.' using errcode = '22023';
  end if;
  if p_supplier_type is null or p_supplier_type not in ('WHOLESALER', 'MANUFACTURER', 'CENTRAL_PURCHASING', 'OTHER') then
    raise exception 'Catégorie : grossiste-répartiteur, fabricant, centrale d''achat ou autre.' using errcode = '22023';
  end if;
  if p_status is null or p_status not in ('APPROVED', 'TO_CONFIRM', 'PENDING', 'SUSPENDED') then
    raise exception 'Statut : à agréer ou suspendu.' using errcode = '22023';
  end if;
  if p_status = 'SUSPENDED' and v_reason is null then
    raise exception 'Indiquez pourquoi ce fournisseur est suspendu.' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Courriel invalide.' using errcode = '22023';
  end if;

  if p_id is null then
    if p_status not in ('PENDING', 'SUSPENDED') then
      raise exception 'Le pharmacien enregistre le fournisseur « à agréer » : le médecin-chef l''agrée, puis le directeur confirme.'
        using errcode = '22023';
    end if;
    insert into public.pharmacy_suppliers (organization_id, name, supplier_type, tax_id, address, phone, email,
                                           contact_name, contact_phone, authorization_reference,
                                           authorization_expires_on, status, status_reason, notes)
    values (v_org, v_name, p_supplier_type, app.optional_text(p_tax_id, 30, 'Numéro IFU'),
            app.optional_text(p_address, 300, 'Adresse'), app.optional_text(p_phone, 30, 'Téléphone'), v_email,
            app.optional_text(p_contact_name, 150, 'Représentant'),
            app.optional_text(p_contact_phone, 30, 'Téléphone du représentant'), v_auth, p_authorization_expires_on,
            p_status, case when p_status = 'SUSPENDED' then v_reason end, app.optional_text(p_notes, 500, 'Remarques'))
    returning * into v_row;
    perform app.emit_event('pharmacy.supplier_status_changed', 'pharmacy_supplier', v_row.id, null,
                           jsonb_build_object('status', v_row.status), v_org);
    return v_row;
  end if;

  select s.* into v_row from public.pharmacy_suppliers s where s.id = p_id and s.organization_id = v_org for update;
  if not found then
    raise exception 'Ce fournisseur est introuvable.' using errcode = 'P0002';
  end if;
  if not v_row.supplies_health_products then
    raise exception 'Ce fournisseur est tenu par les achats : ajoutez-le d''abord aux fournisseurs de la pharmacie.'
      using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce fournisseur a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  -- Agréé ou en attente du directeur : le pharmacien garde ce statut, ou suspend (avec un motif).
  if p_status in ('APPROVED', 'TO_CONFIRM') and p_status <> v_row.status then
    raise exception 'Le pharmacien n''agrée pas : le médecin-chef agrée, puis le directeur confirme.' using errcode = '42501';
  end if;
  if v_row.status in ('APPROVED', 'TO_CONFIRM') and p_status = 'PENDING' then
    raise exception 'Un agrément ne se retire pas sans motif : suspendez le fournisseur en indiquant pourquoi.' using errcode = '22023';
  end if;
  v_keeps := p_status in ('APPROVED', 'TO_CONFIRM');
  -- L'agrément porte sur une société : raison sociale, catégorie et IFU ne changent pas sous lui.
  if v_keeps and (v_name is distinct from v_row.name or p_supplier_type is distinct from v_row.supplier_type
                  or app.optional_text(p_tax_id, 30, 'Numéro IFU') is distinct from v_row.tax_id) then
    raise exception 'La raison sociale, la catégorie et l''IFU d''un fournisseur agréé ne changent pas : pour une autre société, créez une autre fiche ; pour une erreur, suspendez-le puis faites-le agréer de nouveau.'
      using errcode = '22023';
  end if;
  v_old := v_row.status;
  if v_keeps and (v_auth is distinct from v_row.authorization_reference
                  or p_authorization_expires_on is distinct from v_row.authorization_expires_on) then
    raise exception 'Le numéro d''agrément et sa date de fin sont ceux du médecin-chef : demandez-lui de renouveler l''agrément.'
      using errcode = '22023';
  end if;
  update public.pharmacy_suppliers
     set name = v_name, supplier_type = p_supplier_type, tax_id = app.optional_text(p_tax_id, 30, 'Numéro IFU'),
         address = app.optional_text(p_address, 300, 'Adresse'), phone = app.optional_text(p_phone, 30, 'Téléphone'),
         email = v_email, contact_name = app.optional_text(p_contact_name, 150, 'Représentant'),
         contact_phone = app.optional_text(p_contact_phone, 30, 'Téléphone du représentant'),
         authorization_reference = v_auth, authorization_expires_on = p_authorization_expires_on,
         status = p_status,
         -- Le motif d'un renvoi du directeur reste lisible tant que le dossier attend.
         status_reason = case when p_status = 'SUSPENDED' then v_reason
                              when p_status = 'PENDING' and v_row.status = 'PENDING' then v_row.status_reason end,
         notes = app.optional_text(p_notes, 500, 'Remarques'),
         first_approved_by = case when v_keeps then first_approved_by end,
         first_approved_at = case when v_keeps then first_approved_at end,
         approved_by = case when v_keeps then approved_by end,
         approved_at = case when v_keeps then approved_at end
   where id = p_id
  returning * into v_row;
  if v_row.status <> v_old then
    perform app.emit_event('pharmacy.supplier_status_changed', 'pharmacy_supplier', v_row.id, null,
                           jsonb_build_object('status', v_row.status), v_org);
  end if;
  return v_row;
exception when unique_violation then
  if exists (select 1 from public.pharmacy_suppliers s
             where s.organization_id = v_org and lower(s.name) = lower(v_name) and not s.supplies_health_products) then
    raise exception 'Ce fournisseur existe déjà pour les autres achats : ajoutez-le aux fournisseurs de la pharmacie.'
      using errcode = '23505';
  end if;
  raise exception 'Un fournisseur porte déjà ce nom.' using errcode = '23505';
end;
$$;
comment on function public.save_pharmacy_supplier is
  'Crée ou modifie la fiche d''un fournisseur de produits de santé ; « à agréer » ou suspendu, jamais agréé (pharmacy.manage_catalog).';

-- -----------------------------------------------------------------------------
-- Premier accord : le médecin-chef agrée (ou renouvelle) avec le numéro d'agrément et sa date de fin
-- -----------------------------------------------------------------------------
create or replace function public.approve_pharmacy_supplier(
  p_id                       uuid,
  p_authorization_reference  text,
  p_authorization_expires_on date,
  p_expected_updated_at      timestamptz
)
returns public.pharmacy_suppliers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.check_pharmacy_supplier_right(array['pharmacy.supplier_approve'],
                   'Vous n''avez pas le droit d''agréer les fournisseurs de la pharmacie (médecin-chef).');
  v_row  public.pharmacy_suppliers := app.lock_health_supplier(v_org, p_id, p_expected_updated_at);
  v_auth text := app.optional_text(p_authorization_reference, 100, 'Numéro d''agrément');
begin
  if v_row.status = 'SUSPENDED' then
    raise exception 'Ce fournisseur est suspendu (%) : la suspension se lève d''abord.', v_row.status_reason
      using errcode = '22023';
  end if;
  if v_auth is null then
    raise exception 'Indiquez le numéro d''agrément ou d''autorisation du fournisseur.' using errcode = '22023';
  end if;
  if p_authorization_expires_on is null then
    raise exception 'Indiquez jusqu''à quand l''agrément est valable.' using errcode = '22023';
  end if;
  if p_authorization_expires_on < app.org_today(v_org) then
    raise exception 'Cet agrément a expiré le % : il ne permet pas d''agréer ce fournisseur.',
      to_char(p_authorization_expires_on, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  update public.pharmacy_suppliers
     set status = 'TO_CONFIRM', status_reason = null, authorization_reference = v_auth,
         authorization_expires_on = p_authorization_expires_on,
         first_approved_by = auth.uid(), first_approved_at = now(), approved_by = null, approved_at = null
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pharmacy.supplier_status_changed', 'pharmacy_supplier', v_row.id, null,
                         jsonb_build_object('status', v_row.status), v_org);
  return v_row;
end;
$$;
comment on function public.approve_pharmacy_supplier is
  'Premier accord : le médecin-chef agrée un fournisseur de produits de santé (numéro, date de fin) ; il attend le directeur (pharmacy.supplier_approve).';

-- -----------------------------------------------------------------------------
-- Second accord : le directeur confirme, ou renvoie le dossier avec un motif
-- -----------------------------------------------------------------------------
create or replace function public.decide_pharmacy_supplier(
  p_id                  uuid,
  p_confirm             boolean,
  p_reason              text default null,
  p_expected_updated_at timestamptz default null
)
returns public.pharmacy_suppliers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_pharmacy_supplier_right(array['pharmacy.supplier_confirm'],
                     'Vous n''avez pas le droit de donner le second accord aux fournisseurs de la pharmacie (directeur).');
  v_row    public.pharmacy_suppliers := app.lock_health_supplier(v_org, p_id, p_expected_updated_at);
  -- 300 caractères en tout avec « Renvoyé par le directeur : ».
  v_reason text := app.optional_text(p_reason, 270, 'Motif');
begin
  if v_row.status <> 'TO_CONFIRM' then
    raise exception 'Ce fournisseur n''attend pas le second accord : le médecin-chef doit d''abord l''agréer.'
      using errcode = '22023';
  end if;
  if v_row.first_approved_by = auth.uid() then
    raise exception 'Vous avez donné le premier accord : le second vient d''une autre personne.' using errcode = '42501';
  end if;
  if p_confirm is null then
    raise exception 'Confirmez l''agrément ou renvoyez le dossier.' using errcode = '22023';
  end if;
  if p_confirm then
    if v_row.authorization_expires_on < app.org_today(v_org) then
      raise exception 'L''agrément a expiré le % : renvoyez le dossier au médecin-chef.',
        to_char(v_row.authorization_expires_on, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    update public.pharmacy_suppliers set status = 'APPROVED', approved_by = auth.uid(), approved_at = now()
     where id = v_row.id returning * into v_row;
  else
    if v_reason is null then
      raise exception 'Indiquez pourquoi vous renvoyez le dossier.' using errcode = '22023';
    end if;
    update public.pharmacy_suppliers
       set status = 'PENDING', status_reason = 'Renvoyé par le directeur : ' || v_reason,
           first_approved_by = null, first_approved_at = null
     where id = v_row.id returning * into v_row;
  end if;
  perform app.emit_event('pharmacy.supplier_status_changed', 'pharmacy_supplier', v_row.id, null,
                         jsonb_build_object('status', v_row.status), v_org);
  return v_row;
end;
$$;
comment on function public.decide_pharmacy_supplier is
  'Second accord du directeur sur l''agrément d''un fournisseur de produits de santé, ou renvoi motivé (pharmacy.supplier_confirm).';

-- -----------------------------------------------------------------------------
-- Suspension par le médecin-chef ou le directeur (le pharmacien suspend depuis la fiche)
-- -----------------------------------------------------------------------------
create or replace function public.suspend_pharmacy_supplier(
  p_id uuid, p_reason text, p_expected_updated_at timestamptz
)
returns public.pharmacy_suppliers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_pharmacy_supplier_right(
                     array['pharmacy.manage_catalog', 'pharmacy.supplier_approve', 'pharmacy.supplier_confirm'],
                     'Vous n''avez pas le droit de suspendre un fournisseur de la pharmacie.');
  v_row    public.pharmacy_suppliers := app.lock_health_supplier(v_org, p_id, p_expected_updated_at);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  if v_row.status = 'SUSPENDED' then
    raise exception 'Ce fournisseur est déjà suspendu.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi ce fournisseur est suspendu.' using errcode = '22023';
  end if;
  update public.pharmacy_suppliers
     set status = 'SUSPENDED', status_reason = v_reason,
         first_approved_by = null, first_approved_at = null, approved_by = null, approved_at = null
   where id = v_row.id returning * into v_row;
  perform app.emit_event('pharmacy.supplier_status_changed', 'pharmacy_supplier', v_row.id, null,
                         jsonb_build_object('status', v_row.status), v_org);
  return v_row;
end;
$$;
comment on function public.suspend_pharmacy_supplier is
  'Suspend un fournisseur de produits de santé, avec un motif (pharmacien, médecin-chef ou directeur).';

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('approve_pharmacy_supplier', 'decide_pharmacy_supplier', 'suspend_pharmacy_supplier')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Achats : même message pour un fournisseur qui n'a pas ses deux accords
-- -----------------------------------------------------------------------------
create or replace function app.check_purchase_supplier(p_organization_id uuid, p_supplier_id uuid, p_kind text)
returns public.pharmacy_suppliers
language plpgsql
set search_path = ''
as $$
declare
  v_row public.pharmacy_suppliers;
begin
  select s.* into v_row from public.pharmacy_suppliers s
  where s.id = p_supplier_id and s.organization_id = p_organization_id for share;
  if v_row.id is null then
    raise exception 'Choisissez le fournisseur dans la liste des fournisseurs.' using errcode = '22023';
  end if;
  if v_row.status = 'SUSPENDED' then
    raise exception 'Le fournisseur % est suspendu (%).', v_row.name, v_row.status_reason using errcode = '22023';
  end if;
  if p_kind = 'HEALTH' and (not v_row.supplies_health_products or v_row.status <> 'APPROVED'
                            or v_row.authorization_expires_on < app.org_today(p_organization_id)) then
    raise exception 'Le fournisseur % n''est pas agréé pour les produits de santé (accord du médecin-chef puis du directeur), ou son agrément a expiré.',
      v_row.name using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.check_purchase_supplier(uuid, uuid, text) from public;

-- -----------------------------------------------------------------------------
-- record_pharmacy_receipt : la même (migration 20261218000100), message juste pour un fournisseur
-- qui attend le second accord.
-- -----------------------------------------------------------------------------
create or replace function public.record_pharmacy_receipt(
  p_facility_id          uuid,
  p_supplier_id          uuid,
  p_lines                jsonb,
  p_invoice_number       text default null,
  p_delivery_note_number text default null,
  p_order_reference      text default null,
  p_received_on          date default null,
  p_notes                text default null,
  p_request_id           uuid default null
)
returns public.pharmacy_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.current_organization_id();
  v_today    date;
  v_received date;
  v_row      public.pharmacy_receipts;
  v_supplier public.pharmacy_suppliers;
  v_rec      record;
  v_line     jsonb;
  v_label    text;
  v_product  public.pharmacy_products;
  v_batch    public.pharmacy_batches;
  v_product_id uuid;
  v_number   text;
  v_expiry   date;
  v_mfg      date;
  v_quarantine boolean;
  v_qty      bigint;
  v_cost     numeric;
  v_invoice  text := app.optional_text(p_invoice_number, 50, 'Numéro de facture');
  v_delivery text := app.optional_text(p_delivery_note_number, 50, 'Numéro du bon de livraison');
  v_seen     text[] := array[]::text[];
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.receive', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une réception dans cet établissement.' using errcode = '42501';
  end if;

  -- Même réception déjà enregistrée (double clic, réseau coupé, deux envois simultanés) : même
  -- résultat, rien de plus, et aucun numéro REC consommé. Le verrou fait attendre le second envoi.
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_receipt:' || p_request_id::text, 0));
    select r.* into v_row from public.pharmacy_receipts r where r.organization_id = v_org and r.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.received_by <> auth.uid() or v_row.facility_id <> p_facility_id then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  v_today := app.org_today(v_org);
  v_received := coalesce(p_received_on, v_today);
  if v_received > v_today or v_received < v_today - 90 then
    raise exception 'Date de réception : aujourd''hui ou dans les 90 derniers jours.' using errcode = '22023';
  end if;
  if v_invoice is null and v_delivery is null then
    raise exception 'Indiquez la pièce qui justifie la réception : numéro de facture ou de bon de livraison.'
      using errcode = '22023';
  end if;
  -- Fournisseur verrouillé en partage : une suspension attend la fin de la réception.
  select s.* into v_supplier from public.pharmacy_suppliers s
  where s.id = p_supplier_id and s.organization_id = v_org for share;
  if v_supplier.id is null then
    raise exception 'Choisissez le fournisseur dans la liste des fournisseurs.' using errcode = '22023';
  end if;
  if v_supplier.status <> 'APPROVED' then
    raise exception 'Le fournisseur % n''est pas agréé (%) : la pharmacie ne peut pas recevoir sa livraison.',
      v_supplier.name, case v_supplier.status when 'PENDING' then 'à agréer par le médecin-chef' when 'TO_CONFIRM' then 'en attente du second accord du directeur' else 'suspendu' end
      using errcode = '22023';
  end if;
  if v_supplier.authorization_expires_on < v_today then
    raise exception 'L''agrément du fournisseur % a expiré le % : le médecin-chef doit le renouveler, puis le directeur le confirmer.',
      v_supplier.name, to_char(v_supplier.authorization_expires_on, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Réception invalide : la liste des produits reçus est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) = 0 then
    raise exception 'Ajoutez au moins un produit reçu.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 100 then
    raise exception 'Une réception ne peut pas dépasser 100 lignes.' using errcode = '22023';
  end if;

  insert into public.pharmacy_receipts (organization_id, facility_id, supplier_id, invoice_number, delivery_note_number,
                                        order_reference, received_on, notes, received_by, request_id)
  values (v_org, p_facility_id, v_supplier.id, v_invoice, v_delivery,
          app.optional_text(p_order_reference, 50, 'Référence de commande'), v_received,
          app.optional_text(p_notes, 500, 'Remarques'), auth.uid(), p_request_id)
  returning * into v_row;

  for v_rec in
    select l.value as line, l.n
    from jsonb_array_elements(p_lines) with ordinality as l (value, n)
    order by case when jsonb_typeof(l.value) = 'object'
                       and (l.value ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then (l.value ->> 'product_id')::uuid end,
             case when jsonb_typeof(l.value) = 'object' then upper(app.clean_text(l.value ->> 'batch_number')) end, l.n
  loop
    v_line := v_rec.line;
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    begin
      v_product_id := (v_line ->> 'product_id')::uuid;
    exception when invalid_text_representation then
      v_product_id := null;
    end;
    -- Verrou partagé : une suspension ou un changement d'unité attend la fin de la réception.
    select p.* into v_product from public.pharmacy_products p
    where p.id = v_product_id and p.organization_id = v_org
    for share;
    if v_product.id is null then
      raise exception '% : produit introuvable.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', v_rec.n, v_product.name);
    if v_product.status <> 'ACTIVE' then
      raise exception '% : ce produit est %, il ne se reçoit plus.', v_label,
        case v_product.status when 'SUSPENDED' then 'suspendu' else 'retiré' end using errcode = '22023';
    end if;

    if jsonb_typeof(v_line -> 'batch_number') not in ('string', 'number') then
      v_number := null;
    else
      v_number := upper(app.clean_text(v_line ->> 'batch_number'));
    end if;
    if v_number is null or length(v_number) > 50 then
      raise exception '% : numéro de lot obligatoire (50 caractères au plus).', v_label using errcode = '22023';
    end if;

    v_expiry := app.parse_expiry_date(v_line ->> 'expiry_date');
    if v_expiry is null then
      raise exception '% : date de péremption obligatoire, au format 31/03/2028 ou 03/2028.', v_label
        using errcode = '22023';
    end if;
    if v_expiry < v_today then
      raise exception '% : le lot % est périmé, il n''entre pas en stock.', v_label, v_number using errcode = '22023';
    end if;
    if v_expiry > v_today + 3653 then
      raise exception '% : date de péremption invraisemblable (plus de 10 ans).', v_label using errcode = '22023';
    end if;
    v_mfg := null;
    if coalesce(v_line -> 'manufactured_on', 'null'::jsonb) <> 'null'::jsonb then
      v_mfg := app.parse_manufacturing_date(v_line ->> 'manufactured_on');
      if v_mfg is null then
        raise exception '% : date de fabrication illisible (format 15/03/2026 ou 03/2026).', v_label
          using errcode = '22023';
      end if;
      if v_mfg > v_received or v_mfg >= v_expiry then
        raise exception '% : la date de fabrication doit précéder la réception et la péremption.', v_label
          using errcode = '22023';
      end if;
    end if;
    if coalesce(v_line -> 'quarantine', 'null'::jsonb) not in ('null'::jsonb, 'true'::jsonb, 'false'::jsonb) then
      raise exception '% : « quarantaine » vaut oui ou non.', v_label using errcode = '22023';
    end if;
    v_quarantine := coalesce((v_line ->> 'quarantine')::boolean, false);

    -- Quantité : en unités de délivrance, ou en conditionnements d'achat convertis.
    if (coalesce(v_line -> 'quantity', 'null'::jsonb) <> 'null'::jsonb)
       = (coalesce(v_line -> 'packs', 'null'::jsonb) <> 'null'::jsonb) then
      raise exception '% : indiquez la quantité reçue, soit en unités (%), soit en conditionnements (%).', v_label,
        v_product.dispensing_unit, coalesce(v_product.purchase_unit, 'non précisé') using errcode = '22023';
    end if;
    if coalesce(v_line -> 'packs', 'null'::jsonb) <> 'null'::jsonb then
      v_qty := app.jsonb_int(v_line -> 'packs') * v_product.units_per_purchase_unit;
    else
      v_qty := app.jsonb_int(v_line -> 'quantity');
    end if;
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité reçue doit être un nombre entier de 1 à 1 000 000 (unité : %).', v_label,
        v_product.dispensing_unit using errcode = '22023';
    end if;
    if coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb
       and coalesce(v_line -> 'pack_cost', 'null'::jsonb) <> 'null'::jsonb then
      raise exception '% : indiquez le coût par unité ou par conditionnement, pas les deux.', v_label
        using errcode = '22023';
    end if;
    v_cost := null;
    if coalesce(v_line -> 'pack_cost', 'null'::jsonb) <> 'null'::jsonb then
      v_cost := round(app.jsonb_int(v_line -> 'pack_cost')::numeric / v_product.units_per_purchase_unit, 4);
      if v_cost is null then
        raise exception '% : coût d''achat invalide (nombre entier de FCFA).', v_label using errcode = '22023';
      end if;
    elsif coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb then
      v_cost := app.jsonb_int(v_line -> 'unit_cost');
      if v_cost is null then
        raise exception '% : coût d''achat invalide (nombre entier de FCFA).', v_label using errcode = '22023';
      end if;
    end if;
    if v_cost > 100000000 then
      raise exception '% : coût d''achat invalide (nombre entier de FCFA).', v_label using errcode = '22023';
    end if;

    if (v_product.id::text || '|' || v_number) = any (v_seen) then
      raise exception '% : le lot % figure deux fois, regroupez les quantités.', v_label, v_number using errcode = '22023';
    end if;
    v_seen := v_seen || (v_product.id::text || '|' || v_number);

    -- Lot existant ou nouveau (verrouillé dans le déclencheur des mouvements).
    insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number, manufactured_on,
                                         expiry_date, receipt_id, supplier_id, status, status_reason, status_changed_at,
                                         status_changed_by)
    values (v_org, p_facility_id, v_product.id, v_number, v_mfg, v_expiry, v_row.id, v_supplier.id,
            case when v_quarantine then 'QUARANTINE' else 'AVAILABLE' end,
            case when v_quarantine then 'Contrôle à réception' end,
            case when v_quarantine then now() end, case when v_quarantine then auth.uid() end)
    on conflict (facility_id, product_id, batch_number) do nothing
    returning * into v_batch;
    if v_batch.id is null then
      select b.* into v_batch from public.pharmacy_batches b
      where b.facility_id = p_facility_id and b.product_id = v_product.id and b.batch_number = v_number
      for update;
      if v_batch.quantity_received = 0 and v_batch.quantity_available = 0 then
        -- Lot vidé par l'annulation de sa réception : il repart de cette réception.
        perform set_config('sigap.pharmacy_batch_reset', v_batch.id::text, true);
        update public.pharmacy_batches
           set expiry_date = v_expiry, manufactured_on = v_mfg, receipt_id = v_row.id, supplier_id = v_supplier.id,
               unit_cost = null, correction_reason = null,
               status = case when v_quarantine then 'QUARANTINE' else 'AVAILABLE' end,
               status_reason = case when v_quarantine then 'Contrôle à réception' end,
               status_changed_at = case when v_quarantine then now() end,
               status_changed_by = case when v_quarantine then auth.uid() end
         where id = v_batch.id
        returning * into v_batch;
        perform set_config('sigap.pharmacy_batch_reset', '', true);
      end if;
      if v_batch.expiry_date <> v_expiry then
        raise exception '% : le lot % est déjà en stock avec la péremption du %. Vérifiez la date ; si la première saisie était fausse, corrigez le lot.',
          v_label, v_number, to_char(v_batch.expiry_date, 'DD/MM/YYYY') using errcode = '22023';
      end if;
      if v_batch.status in ('RECALLED', 'DAMAGED') then
        raise exception '% : le lot % est %, il ne se reçoit plus.', v_label, v_number,
          case v_batch.status when 'RECALLED' then 'rappelé' else 'détérioré' end using errcode = '22023';
      end if;
      if v_quarantine and v_batch.status <> 'QUARANTINE' then
        raise exception '% : le lot % est déjà en stock et utilisable ; pour le contrôler, mettez tout le lot en quarantaine avant de recevoir la suite.',
          v_label, v_number using errcode = '22023';
      end if;
      if v_mfg is not null and v_batch.manufactured_on is distinct from v_mfg then
        if v_batch.manufactured_on is not null then
          raise exception '% : le lot % est déjà en stock avec la date de fabrication du %. Vérifiez la date ; si la première saisie était fausse, corrigez le lot.',
            v_label, v_number, to_char(v_batch.manufactured_on, 'DD/MM/YYYY') using errcode = '22023';
        end if;
        update public.pharmacy_batches set manufactured_on = v_mfg where id = v_batch.id;
      end if;
    end if;

    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                 quantity, unit_cost, receipt_id, performed_by)
    values (v_org, p_facility_id, v_batch.id, v_product.id, 'RECEIPT', v_qty, v_cost, v_row.id, auth.uid());
    v_product := null;
    v_batch := null;
  end loop;

  perform app.emit_event('pharmacy.receipt_recorded', 'pharmacy_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_pharmacy_receipt is
  'Enregistre une livraison d''un fournisseur agréé, justifiée par une pièce : lots, dates, quantités, coûts (pharmacy.receive).';


-- La pharmacie ne reçoit jamais d'un fournisseur « autres achats » (message à jour des deux accords).
create or replace function app.check_pharmacy_receipt_supplier()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.pharmacy_suppliers s
                 where s.id = new.supplier_id and s.supplies_health_products) then
    raise exception 'Ce fournisseur ne livre pas de produits de santé : le pharmacien doit d''abord l''ajouter à ses fournisseurs, puis le médecin-chef l''agréer et le directeur confirmer.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_pharmacy_receipt_supplier() from public;
