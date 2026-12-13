-- =============================================================================
-- Bloc opératoire : facturation au forfait (3e tranche du bloc)
--   * chaque intervention du catalogue a un forfait (service_catalog, catégorie SURGERY) ;
--   * une intervention PROGRAMMÉE (ou commencée, terminée, clôturée) apparaît à la caisse
--     dans « Forfaits du bloc à facturer » ; le caissier l'encaisse ou demande une dispense ;
--   * le paiement n'est PAS exigé avant l'intervention (choix provisoire, registre n°15) ;
--   * un forfait du bloc ne se facture QUE depuis son intervention (jamais à la main),
--     et une intervention n'a qu'une facture non annulée ;
--   * facture annulée par le directeur financier : l'intervention redevient à facturer ;
--   * la facture du forfait n'est rattachée à AUCUNE venue : elle ne compte ni pour le passage à
--     la caisse du jour (complete_ticket), ni pour « une facture à payer par venue », ni pour
--     l'annulation d'une venue (le forfait se règle à son rythme, sans bloquer les autres actes) ;
--   * intervention annulée : son forfait ne s'encaisse plus et ne reçoit plus de dispense ;
--     le directeur financier annule la facture (remboursement d'un forfait déjà payé :
--     question ouverte du registre).
-- Les fonctions de caisse existantes (create_invoice_and_pay, request_invoice_waiver) font tout
-- le travail ; les fonctions ci-dessous verrouillent l'intervention, les appellent avec la ligne
-- du forfait, et la facture créée est rattachée à l'intervention.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Lien facture → intervention
-- -----------------------------------------------------------------------------
alter table public.invoices add column surgery_id uuid;
alter table public.invoices add constraint invoices_surgery_same_facility
  foreign key (surgery_id, facility_id, organization_id) references public.surgeries (id, facility_id, organization_id);
comment on column public.invoices.surgery_id is
  'Intervention dont la facture porte le forfait (rempli seulement par bill_surgery / request_surgery_waiver).';

-- Une intervention n'a qu'une facture non annulée.
create unique index invoices_one_per_surgery on public.invoices (surgery_id)
  where surgery_id is not null and status <> 'CANCELLED';

-- La facture en cours de création est celle de l'intervention que la fonction du bloc a
-- verrouillée ; elle n'est rattachée à aucune venue (voir l'en-tête). Ce déclencheur passe
-- avant one_open_invoice_per_encounter (ordre alphabétique des déclencheurs). Le repère vit le temps de la transaction (set_config local) et seules les
-- fonctions du bloc le posent : un utilisateur n'exécute pas de SQL libre (API uniquement).
create or replace function app.link_invoice_to_surgery()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_surgery text := nullif(current_setting('sigap.billing_surgery_id', true), '');
begin
  new.surgery_id := v_surgery::uuid;
  if new.surgery_id is not null then
    if not exists (select 1 from public.surgeries s
                   where s.id = new.surgery_id and s.patient_id = new.patient_id and s.facility_id = new.facility_id) then
      raise exception 'Cette facture ne correspond pas au patient de l''intervention.' using errcode = '22023';
    end if;
    new.encounter_id := null;
  end if;
  return new;
end;
$$;
revoke all on function app.link_invoice_to_surgery() from public;
create trigger link_surgery before insert on public.invoices
  for each row execute function app.link_invoice_to_surgery();

-- Un forfait du bloc (catégorie SURGERY) ne peut figurer que sur la facture de son
-- intervention, et c'est le forfait de l'acte prévu (pas celui d'une autre intervention).
create or replace function app.check_surgery_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_surgery_id uuid;
begin
  -- Forfait du bloc : catégorie SURGERY OU acte relié à une intervention du catalogue
  -- (changer la catégorie ne permet pas de le facturer à la main).
  if exists (select 1 from public.service_catalog c where c.id = new.service_id and c.category = 'SURGERY')
     or exists (select 1 from public.surgical_procedures p where p.service_catalog_id = new.service_id) then
    select i.surgery_id into v_surgery_id from public.invoices i where i.id = new.invoice_id;
    if v_surgery_id is null then
      raise exception 'Un forfait du bloc se facture depuis l''intervention (liste « Forfaits du bloc à facturer » de la caisse).'
        using errcode = '22023';
    end if;
    if not exists (select 1 from public.surgeries s
                   join public.surgical_procedures p on p.id = s.procedure_id
                   where s.id = v_surgery_id and p.service_catalog_id = new.service_id) then
      raise exception 'Ce forfait ne correspond pas à l''intervention facturée.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.check_surgery_invoice_line() from public;
create trigger check_surgery_line before insert on public.invoice_items
  for each row execute function app.check_surgery_invoice_line();

-- Intervention annulée : son forfait ne s'encaisse plus (pay_invoice_balance) et ne reçoit
-- plus de dispense (demande ou accord). Le retrait d'une demande reste possible, et le
-- directeur financier annule la facture.
create or replace function app.guard_cancelled_surgery_invoice()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'invoice_waivers' and new.status not in ('REQUESTED', 'GRANTED') then
    return new;
  end if;
  if exists (select 1 from public.invoices i join public.surgeries s on s.id = i.surgery_id
             where i.id = new.invoice_id and s.status = 'CANCELLED') then
    raise exception 'Cette intervention a été annulée : son forfait ne s''encaisse plus. Le directeur financier annule la facture.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_cancelled_surgery_invoice() from public;
create trigger guard_cancelled_surgery before insert on public.payment_allocations
  for each row execute function app.guard_cancelled_surgery_invoice();
create trigger guard_cancelled_surgery before insert or update of status on public.invoice_waivers
  for each row execute function app.guard_cancelled_surgery_invoice();

-- -----------------------------------------------------------------------------
-- Aide : verrouille l'intervention à facturer et rend le forfait à facturer.
-- Contrôles communs à l'encaissement et à la demande de dispense.
-- -----------------------------------------------------------------------------
create or replace function app.lock_surgery_for_billing(p_surgery_id uuid, p_request_id uuid)
returns public.surgeries
language plpgsql
set search_path = ''
as $$
declare
  v_row     public.surgeries;
  v_invoice public.invoices;
begin
  select s.* into v_row from public.surgeries s
  where s.id = p_surgery_id and s.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette intervention est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cette intervention est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('billing.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  -- Verrou : deux caisses ne facturent pas la même intervention au même instant
  -- (ordre : intervention, puis session de caisse, puis venue).
  select s.* into v_row from public.surgeries s where s.id = p_surgery_id for update;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : la fonction de caisse rendra
  -- le même résultat ; elle doit concerner cette intervention.
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.surgery_id is distinct from p_surgery_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % de ce forfait a été annulée entre-temps : rouvrez la facturation depuis la caisse.',
          v_invoice.invoice_number using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  if v_row.status not in ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED') then
    raise exception '%', case v_row.status
      when 'REQUESTED' then 'Cette intervention n''est pas encore programmée : rien à facturer pour l''instant.'
      else 'Cette intervention est annulée : rien à facturer.' end
      using errcode = '22023';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.surgery_id = p_surgery_id and i.status <> 'CANCELLED';
  if found then
    raise exception 'Cette intervention est déjà facturée (%).', v_invoice.invoice_number using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_surgery_for_billing(uuid, uuid) from public;

-- Ligne du forfait de l'intervention (prix lu dans le catalogue au moment de la facture).
create or replace function app.surgery_forfait_items(p_surgery public.surgeries)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_service public.service_catalog;
begin
  select c.* into v_service from public.surgical_procedures p
  join public.service_catalog c on c.id = p.service_catalog_id
  where p.id = p_surgery.procedure_id;
  if not found then
    raise exception 'Cette intervention n''a pas de forfait au catalogue des prix : prévenez le directeur financier.'
      using errcode = '22023';
  end if;
  if not v_service.is_active then
    raise exception 'Le forfait de cette intervention n''est plus proposé : prévenez le directeur financier.'
      using errcode = '22023';
  end if;
  return jsonb_build_array(jsonb_build_object('service_id', v_service.id, 'quantity', 1));
end;
$$;
revoke all on function app.surgery_forfait_items(public.surgeries) from public;

-- -----------------------------------------------------------------------------
-- bill_surgery : le caissier encaisse le forfait d'une intervention, dans SA session ouverte
-- (mêmes contrôles que create_invoice_and_pay : billing.create + payment.create, mode de
-- paiement, montant remis, référence, prix affiché, double clic).
-- La facture n'est rattachée à aucune venue (voir l'en-tête).
-- -----------------------------------------------------------------------------
create or replace function public.bill_surgery(
  p_surgery_id        uuid,
  p_payment_method_id uuid,
  p_amount_received   integer default null,
  p_reference         text    default null,
  p_expected_total    integer default null,
  p_request_id        uuid    default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.surgeries;
  v_result jsonb;
begin
  v_row := app.lock_surgery_for_billing(p_surgery_id, p_request_id);
  perform set_config('sigap.billing_surgery_id', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => app.surgery_forfait_items(v_row),
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id);
  perform set_config('sigap.billing_surgery_id', '', true);
  return v_result || jsonb_build_object('surgery_id', v_row.id);
end;
$$;
comment on function public.bill_surgery is
  'Encaisse le forfait d''une intervention programmée (billing.create + payment.create), une seule facture par intervention.';

-- -----------------------------------------------------------------------------
-- request_surgery_waiver : le caissier facture le forfait SANS encaisser et demande une
-- dispense (urgence, patient sans ressources), comme request_invoice_waiver.
-- -----------------------------------------------------------------------------
create or replace function public.request_surgery_waiver(
  p_surgery_id     uuid,
  p_reason_type    text,
  p_comment        text,
  p_expected_total integer default null,
  p_request_id     uuid    default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.surgeries;
  v_result jsonb;
begin
  v_row := app.lock_surgery_for_billing(p_surgery_id, p_request_id);
  perform set_config('sigap.billing_surgery_id', v_row.id::text, true);
  v_result := public.request_invoice_waiver(
    p_patient_id     => v_row.patient_id,
    p_facility_id    => v_row.facility_id,
    p_items          => app.surgery_forfait_items(v_row),
    p_reason_type    => p_reason_type,
    p_comment        => p_comment,
    p_expected_total => p_expected_total,
    p_request_id     => p_request_id);
  perform set_config('sigap.billing_surgery_id', '', true);
  return v_result || jsonb_build_object('surgery_id', v_row.id);
end;
$$;
comment on function public.request_surgery_waiver is
  'Facture le forfait d''une intervention sans encaisser et demande une dispense (billing.create + payment.create).';

-- -----------------------------------------------------------------------------
-- surgeries_to_bill : forfaits du bloc à facturer dans un établissement (billing.create).
-- Le caissier ne voit que ce qui sert à facturer : numéro, patient, forfait, date prévue.
-- -----------------------------------------------------------------------------
create or replace function public.surgeries_to_bill(p_facility_id uuid)
returns table (
  surgery_id       uuid,
  surgery_number   varchar,
  status           varchar,
  planned_start_at timestamptz,
  patient_id       uuid,
  patient_number   varchar,
  patient_name     text,
  service_id       uuid,
  service_name     varchar,
  unit_price       integer,
  tax_rate         numeric,
  service_active   boolean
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
  select s.id, s.surgery_number, s.status, s.planned_start_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text,
         c.id, c.name, c.unit_price, c.tax_rate, c.is_active
  from public.surgeries s
  join public.patients pa on pa.id = s.patient_id
  join public.surgical_procedures p on p.id = s.procedure_id
  left join public.service_catalog c on c.id = p.service_catalog_id
  where s.facility_id = p_facility_id
    and s.status in ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED')
    and not exists (select 1 from public.invoices i where i.surgery_id = s.id and i.status <> 'CANCELLED')
  order by s.planned_start_at, s.surgery_number;
end;
$$;
comment on function public.surgeries_to_bill is 'Interventions programmées dont le forfait n''est pas encore facturé (billing.create).';

-- -----------------------------------------------------------------------------
-- surgery_billing : où en est le forfait d'une intervention (surgery.view), pour l'équipe
-- du bloc qui n'a pas accès aux factures : NOT_BILLED, DUE (à payer : reste ou dispense en
-- attente) ou PAID (réglée, y compris par dispense), avec le numéro de facture.
-- -----------------------------------------------------------------------------
create or replace function public.surgery_billing(p_surgery_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row     public.surgeries;
  v_invoice public.invoices;
begin
  select s.* into v_row from public.surgeries s
  where s.id = p_surgery_id and s.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('surgery.view', v_row.facility_id) then
    raise exception 'Cette intervention est introuvable.' using errcode = 'P0002';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.surgery_id = p_surgery_id and i.status <> 'CANCELLED';
  if not found then
    return jsonb_build_object('status', 'NOT_BILLED', 'invoice_number', null);
  end if;
  return jsonb_build_object(
    'status', case when v_invoice.status = 'PAID' then 'PAID' else 'DUE' end,
    'invoice_number', v_invoice.invoice_number);
end;
$$;
comment on function public.surgery_billing is 'État du forfait d''une intervention (surgery.view) : NOT_BILLED, DUE ou PAID.';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function public.bill_surgery(uuid, uuid, integer, text, integer, uuid) from public, anon;
revoke all on function public.request_surgery_waiver(uuid, text, text, integer, uuid) from public, anon;
revoke all on function public.surgeries_to_bill(uuid) from public, anon;
revoke all on function public.surgery_billing(uuid) from public, anon;
grant execute on function public.bill_surgery(uuid, uuid, integer, text, integer, uuid) to authenticated;
grant execute on function public.request_surgery_waiver(uuid, text, text, integer, uuid) to authenticated;
grant execute on function public.surgeries_to_bill(uuid) to authenticated;
grant execute on function public.surgery_billing(uuid) to authenticated;
