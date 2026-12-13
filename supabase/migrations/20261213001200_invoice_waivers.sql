-- =============================================================================
-- Dispense de paiement (décisions du 13/12/2026)
--   * une dispense efface tout ou partie d'une facture : urgence ou patient sans ressources ;
--   * elle est ACCORDÉE par un responsable (permission billing.grant_waiver : directeur
--     financier, directeur de la clinique, médecin-chef ; l'administrateur pourra la donner
--     à un autre rôle de responsable), jamais par le caissier ;
--   * tout part d'une DEMANDE du caissier (pas d'accord direct) ;
--   * dispense partielle possible ; pas de plafond ;
--   * une dispense n'est pas de l'argent : elle n'entre jamais dans la caisse.
-- Écriture uniquement par les fonctions ci-dessous (SECURITY DEFINER).
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('billing.grant_waiver', 'billing', 'grant_waiver', 'Accorder ou refuser une dispense de paiement');

-- Directeur de la clinique : rôle activé (lecture des tableaux de bord et des factures, dispenses).
update public.roles set is_active = true,
  description = 'Direction de la clinique : tableaux de bord, factures, dispenses de paiement'
where code = 'DIRECTEUR';

-- Médecin-chef : rôle AJOUTÉ au compte d'un médecin (qui garde son rôle de médecin).
insert into public.roles (code, name, description, is_active) values
  ('MEDECIN_CHEF', 'Médecin-chef', 'Responsabilités du médecin-chef (s''ajoute au rôle de médecin) : dispenses de paiement', true);

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('DIRECTEUR_FINANCIER', 'billing.grant_waiver'),
  ('DIRECTEUR',           'billing.grant_waiver'),
  ('MEDECIN_CHEF',        'billing.grant_waiver'),
  ('MEDECIN_CHEF',        'billing.view'),
  ('MEDECIN_CHEF',        'patient.view')
) as v (role_code, permission_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.permission_code;

comment on table public.roles is 'Référentiel des rôles (20 rôles, 13 actifs au MVP).';

-- -----------------------------------------------------------------------------
-- Table des dispenses
-- -----------------------------------------------------------------------------
create table public.invoice_waivers (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid          not null references public.organizations (id),
  facility_id      uuid          not null,
  invoice_id       uuid          not null,
  reason_type      varchar(20)   not null check (reason_type in ('EMERGENCY', 'INDIGENT')),
  request_comment  varchar(500)  not null check (btrim(request_comment) <> ''),
  requested_by     uuid          not null references public.profiles (id),
  requested_at     timestamptz   not null default now(),
  status           varchar(20)   not null default 'REQUESTED'
                                 check (status in ('REQUESTED', 'GRANTED', 'REFUSED', 'CANCELLED')),
  -- Montant effacé (dispense accordée seulement).
  amount           integer       check (amount > 0),
  decided_by       uuid          references public.profiles (id),
  decided_at       timestamptz,
  decision_note    varchar(200),
  cancelled_at     timestamptz,
  cancelled_by     uuid          references public.profiles (id),
  created_at       timestamptz   not null default now(),
  created_by       uuid          default auth.uid(),
  updated_at       timestamptz   not null default now(),
  updated_by       uuid,
  constraint invoice_waivers_invoice
    foreign key (invoice_id, facility_id) references public.invoices (id, facility_id),
  constraint invoice_waivers_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  -- Accordée : montant obligatoire. Annulée (facture annulée) : la décision est gardée pour l'historique.
  constraint invoice_waivers_amount_when_granted
    check ((status <> 'GRANTED' or amount is not null) and (amount is null or status in ('GRANTED', 'CANCELLED'))),
  constraint invoice_waivers_decided_coherent
    check ((status not in ('GRANTED', 'REFUSED') or (decided_by is not null and decided_at is not null))
           and (decided_by is null or status in ('GRANTED', 'REFUSED', 'CANCELLED'))),
  constraint invoice_waivers_cancelled_coherent check ((status = 'CANCELLED') = (cancelled_at is not null)),
  constraint invoice_waivers_amount_decided check (amount is null or decided_by is not null),
  -- Le responsable n'accorde jamais une dispense qu'il a lui-même demandée.
  constraint invoice_waivers_not_self check (decided_by is null or decided_by <> requested_by)
);
comment on table public.invoice_waivers is 'Dispenses de paiement : demandées par le caissier, accordées (totales ou partielles) ou refusées par un responsable (billing.grant_waiver).';

-- Une seule demande en attente par facture.
create unique index invoice_waivers_one_pending on public.invoice_waivers (invoice_id) where status = 'REQUESTED';
create index invoice_waivers_invoice_idx on public.invoice_waivers (invoice_id);
create index invoice_waivers_pending_idx on public.invoice_waivers (facility_id, requested_at) where status = 'REQUESTED';

create trigger set_created_by before insert on public.invoice_waivers for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.invoice_waivers for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.invoice_waivers
  for each row execute function app.audit_row('billing');

alter table public.invoice_waivers enable row level security;
create policy invoice_waivers_select on public.invoice_waivers
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('billing.view', facility_id)
              or app.has_permission('billing.grant_waiver', facility_id)));
revoke all on public.invoice_waivers from anon;
revoke insert, update, delete on public.invoice_waivers from authenticated;
grant select on public.invoice_waivers to authenticated;

-- Reste à payer = total − paiements non annulés − dispenses accordées.
create or replace view public.invoice_balances
with (security_invoker = true) as
select i.id as invoice_id,
       i.facility_id,
       i.status,
       i.total_amount,
       coalesce(p.paid, 0)::integer as amount_paid,
       (i.total_amount - coalesce(p.paid, 0) - coalesce(w.waived, 0))::integer as balance_due,
       coalesce(w.waived, 0)::integer as amount_waived
from public.invoices i
left join lateral (select sum(a.amount) as paid from public.payment_allocations a
                   where a.invoice_id = i.id and a.status = 'ACTIVE') p on true
left join lateral (select sum(x.amount) as waived from public.invoice_waivers x
                   where x.invoice_id = i.id and x.status = 'GRANTED') w on true;
comment on view public.invoice_balances is 'Montant payé, montant dispensé et reste à payer par facture.';

-- Reste à payer d'une facture (lu par les fonctions, sans la RLS de l'utilisateur).
create or replace function app.invoice_balance_due(p_invoice_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select (i.total_amount
          - coalesce((select sum(a.amount) from public.payment_allocations a
                      where a.invoice_id = i.id and a.status = 'ACTIVE'), 0)
          - coalesce((select sum(w.amount) from public.invoice_waivers w
                      where w.invoice_id = i.id and w.status = 'GRANTED'), 0))::integer
  from public.invoices i where i.id = p_invoice_id
$$;
revoke all on function app.invoice_balance_due(uuid) from public;

-- Facture annulée (directeur financier) : sa dispense, demandée ou accordée, l'est aussi.
create or replace function app.cancel_waivers_of_cancelled_invoice()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'CANCELLED' and old.status <> 'CANCELLED' then
    update public.invoice_waivers
    set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid()
    where invoice_id = new.id and status in ('REQUESTED', 'GRANTED');
  end if;
  return new;
end;
$$;
revoke all on function app.cancel_waivers_of_cancelled_invoice() from public;
create trigger cancel_waivers after update of status on public.invoices
  for each row execute function app.cancel_waivers_of_cancelled_invoice();

-- Une venue n'a qu'une facture « à payer » à la fois : tant qu'elle n'est pas réglée
-- (dispense en attente, reste à payer après une dispense partielle ou un refus), le caissier
-- encaisse le reste ou la fait annuler, il n'en crée pas une deuxième.
create or replace function app.one_open_invoice_per_encounter()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_number text;
begin
  if new.encounter_id is not null then
    select i.invoice_number into v_number from public.invoices i
    where i.encounter_id = new.encounter_id and i.status = 'ISSUED' and i.id <> new.id
    limit 1;
    if found then
      raise exception 'Cette venue a déjà une facture à payer (%) : encaissez le reste ou faites-la annuler.', v_number
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.one_open_invoice_per_encounter() from public;
create trigger one_open_invoice_per_encounter before insert on public.invoices
  for each row execute function app.one_open_invoice_per_encounter();

-- -----------------------------------------------------------------------------
-- request_invoice_waiver : le caissier facture les actes SANS encaisser et demande une
-- dispense. La facture reste « à payer » ; le patient attend la décision d'un responsable.
-- p_items, p_encounter_id, p_expected_total, p_request_id : comme create_invoice_and_pay.
-- -----------------------------------------------------------------------------
create or replace function public.request_invoice_waiver(
  p_patient_id     uuid,
  p_facility_id    uuid,
  p_items          jsonb,
  p_reason_type    text,
  p_comment        text,
  p_encounter_id   uuid    default null,
  p_expected_total integer default null,
  p_request_id     uuid    default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org          uuid := app.current_organization_id();
  v_session      public.cash_sessions;
  v_encounter_id uuid := p_encounter_id;
  v_encounter    public.encounters;
  v_invoice      public.invoices;
  v_waiver       public.invoice_waivers;
  v_item         jsonb;
  v_service      public.service_catalog;
  v_qty          integer;
  v_total        bigint := 0;
  v_line         smallint := 0;
  v_seen         uuid[] := array[]::uuid[];
  v_comment      text := app.clean_text(p_comment);
  v_used         text;
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id)
     or not app.has_permission('payment.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;

  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = p_facility_id
  for update;

  -- Même demande déjà enregistrée (double clic) : même résultat.
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_org and i.request_id = p_request_id;
    if found then
      if v_invoice.issued_by <> auth.uid() or v_invoice.patient_id <> p_patient_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      select w.* into v_waiver from public.invoice_waivers w where w.invoice_id = v_invoice.id
      order by w.requested_at limit 1;
      if v_waiver.id is null then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      return jsonb_build_object('invoice_id', v_invoice.id, 'invoice_number', v_invoice.invoice_number,
                                'total_amount', v_invoice.total_amount, 'waiver_id', v_waiver.id);
    end if;
  end if;

  if v_session.id is null then
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;
  if p_reason_type is null or p_reason_type not in ('EMERGENCY', 'INDIGENT') then
    raise exception 'Choisissez le motif de la dispense (urgence ou patient sans ressources).' using errcode = '22023';
  end if;
  if v_comment is null or length(v_comment) > 500 then
    raise exception 'Expliquez la situation du patient (500 caractères au plus).' using errcode = '22023';
  end if;
  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;

  if v_encounter_id is null then
    select e.id into v_encounter_id from public.encounters e
    where e.patient_id = p_patient_id and e.facility_id = p_facility_id and e.status = 'OPEN';
  end if;
  if v_encounter_id is not null then
    select e.* into v_encounter from public.encounters e
    where e.id = v_encounter_id and e.organization_id = v_org
    for update;
    if not found then
      raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
    end if;
    if v_encounter.patient_id <> p_patient_id or v_encounter.facility_id <> p_facility_id then
      raise exception 'Cette venue ne correspond pas à ce patient.' using errcode = '22023';
    end if;
    if v_encounter.status = 'CANCELLED' then
      raise exception 'Cette venue a été annulée.' using errcode = '22023';
    end if;
    select i.invoice_number into v_used from public.invoices i
    join public.invoice_waivers w on w.invoice_id = i.id and w.status = 'REQUESTED'
    where i.encounter_id = v_encounter_id and i.status = 'ISSUED'
    limit 1;
    if found then
      raise exception 'Une demande de dispense est déjà en attente pour cette venue (%).', v_used using errcode = '22023';
    end if;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Ajoutez au moins un acte à la facture.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'Une facture ne peut pas dépasser 50 lignes.' using errcode = '22023';
  end if;

  insert into public.invoices (organization_id, facility_id, patient_id, encounter_id, cash_session_id,
                               invoice_date, issued_by, request_id)
  values (v_org, p_facility_id, p_patient_id, v_encounter_id, v_session.id, app.org_today(v_org), auth.uid(),
          p_request_id)
  returning * into v_invoice;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Une ligne de la facture est invalide.' using errcode = '22023';
    end if;
    begin
      v_qty := case when v_item ? 'quantity' then (v_item ->> 'quantity')::integer else 1 end;
      select c.* into v_service from public.service_catalog c
      where c.id = (v_item ->> 'service_id')::uuid and c.organization_id = v_org;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Une ligne de la facture est invalide.' using errcode = '22023';
    end;
    if v_service.id is null then
      raise exception 'Un acte de la facture est introuvable.' using errcode = '22023';
    end if;
    if not v_service.is_active then
      raise exception 'L''acte « % » n''est plus proposé : retirez-le de la facture.', v_service.name
        using errcode = '22023';
    end if;
    if v_service.id = any (v_seen) then
      raise exception 'L''acte « % » est en double : modifiez plutôt la quantité.', v_service.name
        using errcode = '22023';
    end if;
    if v_qty is null or v_qty not between 1 and 100 then
      raise exception 'Quantité invalide pour « % » (1 à 100).', v_service.name using errcode = '22023';
    end if;
    v_total := v_total + v_qty::bigint * v_service.unit_price * (100 + v_service.tax_rate) / 100;
    if v_total > 100000000 then
      raise exception 'Montant trop élevé pour une facture (100 000 000 FCFA au plus).' using errcode = '22023';
    end if;
    v_seen := v_seen || v_service.id;
    v_line := v_line + 1;
    insert into public.invoice_items (organization_id, facility_id, invoice_id, service_id, line_number,
                                      description, quantity, unit_price, tax_rate)
    values (v_org, p_facility_id, v_invoice.id, v_service.id, v_line,
            v_service.name, v_qty, v_service.unit_price, v_service.tax_rate);
    v_service := null;
  end loop;

  update public.invoices i
  set subtotal = t.subtotal, tax_amount = t.tax, total_amount = t.subtotal + t.tax
  from (select coalesce(sum(line_subtotal), 0)::integer as subtotal, coalesce(sum(tax_amount), 0)::integer as tax
        from public.invoice_items where invoice_id = v_invoice.id) t
  where i.id = v_invoice.id
  returning i.* into v_invoice;

  if v_invoice.total_amount = 0 then
    raise exception 'Le total de la facture est nul : aucune dispense à demander.' using errcode = '22023';
  end if;
  if p_expected_total is not null and p_expected_total <> v_invoice.total_amount then
    raise exception 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (% FCFA).',
      v_invoice.total_amount using errcode = '40001';
  end if;

  insert into public.invoice_waivers (organization_id, facility_id, invoice_id, reason_type, request_comment,
                                      requested_by)
  values (v_org, p_facility_id, v_invoice.id, p_reason_type, v_comment, auth.uid())
  returning * into v_waiver;

  perform app.emit_event('invoice.waiver_requested', 'invoice', v_invoice.id, p_facility_id,
                         jsonb_build_object('waiver_id', v_waiver.id, 'encounter_id', v_encounter_id));
  return jsonb_build_object('invoice_id', v_invoice.id, 'invoice_number', v_invoice.invoice_number,
                            'total_amount', v_invoice.total_amount, 'waiver_id', v_waiver.id);
exception when unique_violation then
  raise exception 'Cette demande vient d''être enregistrée par un autre poste.' using errcode = '22023';
end;
$$;
comment on function public.request_invoice_waiver is 'Le caissier facture sans encaisser et demande une dispense (billing.create + payment.create).';

-- -----------------------------------------------------------------------------
-- decide_invoice_waiver : un responsable (billing.grant_waiver) accorde tout ou partie
-- du reste à payer, ou refuse. Jamais sur une facture qu'il a établie ou une demande
-- qu'il a faite. Dispense totale : la facture est réglée (le passage à la caisse peut se terminer).
-- -----------------------------------------------------------------------------
create or replace function public.decide_invoice_waiver(
  p_waiver_id uuid,
  p_grant     boolean,
  p_amount    integer default null,
  p_note      text    default null
)
returns public.invoice_waivers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_waiver  public.invoice_waivers;
  v_invoice public.invoices;
  v_note    text := app.clean_text(p_note);
  v_balance integer;
begin
  select w.* into v_waiver from public.invoice_waivers w
  where w.id = p_waiver_id and w.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette demande de dispense est introuvable.' using errcode = 'P0002';
  end if;
  if v_waiver.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.grant_waiver', v_waiver.facility_id) then
    raise exception 'Vous n''avez pas le droit d''accorder une dispense.' using errcode = '42501';
  end if;
  -- Ordre de verrouillage : venue, facture, puis dispense (comme pay_invoice_balance).
  perform 1 from public.encounters e
  where e.id = (select i.encounter_id from public.invoices i where i.id = v_waiver.invoice_id)
  for update;
  select i.* into v_invoice from public.invoices i where i.id = v_waiver.invoice_id for update;
  select w.* into v_waiver from public.invoice_waivers w where w.id = p_waiver_id for update;
  if v_waiver.status <> 'REQUESTED' then
    raise exception 'Cette demande a déjà été traitée ou retirée.' using errcode = '22023';
  end if;
  if v_invoice.status <> 'ISSUED' then
    raise exception 'Cette facture n''est plus à payer.' using errcode = '22023';
  end if;
  -- Séparation des tâches, même si une personne cumule les rôles.
  if v_waiver.requested_by = auth.uid() or v_invoice.issued_by = auth.uid() then
    raise exception 'Vous ne pouvez pas décider d''une dispense que vous avez demandée.' using errcode = '42501';
  end if;
  if p_grant and exists (select 1 from public.encounters e
                         where e.id = v_invoice.encounter_id and e.status = 'CANCELLED') then
    raise exception 'La venue de ce patient a été annulée : refusez la dispense ; la facture sera annulée par le directeur financier.'
      using errcode = '22023';
  end if;
  if p_grant is null then
    raise exception 'Indiquez si vous accordez ou refusez la dispense.' using errcode = '22023';
  end if;
  if v_note is null or length(v_note) > 200 then
    raise exception 'Indiquez le motif de votre décision (200 caractères au plus).' using errcode = '22023';
  end if;

  if p_grant then
    v_balance := app.invoice_balance_due(v_invoice.id);
    if p_amount is null or p_amount < 1 or p_amount > v_balance then
      raise exception 'Le montant dispensé doit être compris entre 1 et % FCFA (reste à payer).', v_balance
        using errcode = '22023';
    end if;
    update public.invoice_waivers
    set status = 'GRANTED', amount = p_amount, decided_by = auth.uid(), decided_at = now(), decision_note = v_note
    where id = p_waiver_id
    returning * into v_waiver;
    perform app.emit_event('invoice.waiver_granted', 'invoice', v_invoice.id, v_invoice.facility_id,
                           jsonb_build_object('waiver_id', v_waiver.id, 'amount', p_amount));
    if p_amount = v_balance then
      update public.invoices set status = 'PAID' where id = v_invoice.id;
      perform app.emit_event('invoice.paid', 'invoice', v_invoice.id, v_invoice.facility_id,
                             jsonb_build_object('encounter_id', v_invoice.encounter_id, 'waiver_id', v_waiver.id,
                                                'settled_by', 'waiver'));
    end if;
  else
    if p_amount is not null then
      raise exception 'Un refus ne porte pas de montant.' using errcode = '22023';
    end if;
    update public.invoice_waivers
    set status = 'REFUSED', decided_by = auth.uid(), decided_at = now(), decision_note = v_note
    where id = p_waiver_id
    returning * into v_waiver;
    perform app.emit_event('invoice.waiver_refused', 'invoice', v_invoice.id, v_invoice.facility_id,
                           jsonb_build_object('waiver_id', v_waiver.id));
  end if;
  return v_waiver;
end;
$$;
comment on function public.decide_invoice_waiver is 'Accorde (montant) ou refuse une dispense (billing.grant_waiver), motif obligatoire, jamais sur sa propre demande.';

-- -----------------------------------------------------------------------------
-- withdraw_invoice_waiver : un caissier retire la demande (le patient préfère payer).
-- Tout caissier de l'établissement peut le faire (relève d'équipe), pas seulement le demandeur.
-- -----------------------------------------------------------------------------
create or replace function public.withdraw_invoice_waiver(p_waiver_id uuid)
returns public.invoice_waivers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_waiver public.invoice_waivers;
begin
  select w.* into v_waiver from public.invoice_waivers w
  where w.id = p_waiver_id and w.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette demande de dispense est introuvable.' using errcode = 'P0002';
  end if;
  if v_waiver.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('payment.create', v_waiver.facility_id) then
    raise exception 'Vous n''avez pas le droit de retirer cette demande.' using errcode = '42501';
  end if;
  perform 1 from public.invoices i where i.id = v_waiver.invoice_id for update;
  select w.* into v_waiver from public.invoice_waivers w where w.id = p_waiver_id for update;
  if v_waiver.status <> 'REQUESTED' then
    raise exception 'Cette demande a déjà été traitée ou retirée.' using errcode = '22023';
  end if;
  update public.invoice_waivers set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid()
  where id = p_waiver_id
  returning * into v_waiver;
  perform app.emit_event('invoice.waiver_withdrawn', 'invoice', v_waiver.invoice_id, v_waiver.facility_id,
                         jsonb_build_object('waiver_id', v_waiver.id));
  return v_waiver;
end;
$$;
comment on function public.withdraw_invoice_waiver is 'Retire une demande de dispense en attente (payment.create).';

-- -----------------------------------------------------------------------------
-- pay_invoice_balance : le caissier encaisse le reste à payer d'une facture émise
-- (après une dispense partielle ou un refus), dans SA session ouverte ; peut terminer
-- le passage à la caisse. Pas pendant qu'une demande de dispense est en attente.
-- -----------------------------------------------------------------------------
create or replace function public.pay_invoice_balance(
  p_invoice_id         uuid,
  p_payment_method_id  uuid,
  p_amount_received    integer default null,
  p_reference          text    default null,
  p_complete_ticket_id uuid    default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_invoice   public.invoices;
  v_session   public.cash_sessions;
  v_method    public.payment_methods;
  v_payment   public.payments;
  v_balance   integer;
  v_reference text := app.clean_text(p_reference);
  v_used      text;
begin
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id and i.organization_id = v_org;
  if not found then
    raise exception 'Cette facture est introuvable.' using errcode = 'P0002';
  end if;
  if v_invoice.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('payment.create', v_invoice.facility_id) then
    raise exception 'Vous n''avez pas le droit d''encaisser dans cet établissement.' using errcode = '42501';
  end if;

  -- Ordre de verrouillage : session, venue, facture (comme create_invoice_and_pay puis complete_ticket).
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = v_invoice.facility_id
  for update;
  if v_session.id is null then
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;
  if v_invoice.encounter_id is not null then
    perform 1 from public.encounters e where e.id = v_invoice.encounter_id for update;
    if exists (select 1 from public.encounters e where e.id = v_invoice.encounter_id and e.status = 'CANCELLED') then
      raise exception 'La venue de ce patient a été annulée : faites annuler la facture par le directeur financier.'
        using errcode = '22023';
    end if;
  end if;
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id for update;
  if v_invoice.status <> 'ISSUED' then
    raise exception 'Cette facture n''est plus à payer.' using errcode = '22023';
  end if;
  if exists (select 1 from public.invoice_waivers w where w.invoice_id = p_invoice_id and w.status = 'REQUESTED') then
    raise exception 'Une demande de dispense est en attente : attendez la décision ou retirez la demande.'
      using errcode = '22023';
  end if;
  v_balance := app.invoice_balance_due(p_invoice_id);
  if v_balance <= 0 then
    raise exception 'Il ne reste rien à payer sur cette facture.' using errcode = '22023';
  end if;

  if p_complete_ticket_id is not null and (v_invoice.encounter_id is null or not exists (
       select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
       where t.id = p_complete_ticket_id and t.encounter_id = v_invoice.encounter_id
         and q.serve_permission = 'payment.create')) then
    raise exception 'Ce ticket ne correspond pas à cette facture.' using errcode = '22023';
  end if;

  select m.* into v_method from public.payment_methods m
  where m.id = p_payment_method_id and m.organization_id = v_org;
  if not found or not v_method.is_active then
    raise exception 'Choisissez un mode de paiement valide.' using errcode = '22023';
  end if;
  if v_method.requires_reference and v_reference is null then
    raise exception 'Saisissez la référence de la transaction (%).', v_method.name using errcode = '22023';
  end if;
  if length(coalesce(v_reference, '')) > 100 then
    raise exception 'La référence ne doit pas dépasser 100 caractères.' using errcode = '22023';
  end if;
  if v_reference is not null then
    select p.payment_number into v_used from public.payments p
    where p.organization_id = v_org and p.payment_method_id = v_method.id and p.status = 'COMPLETED'
      and upper(p.reference) = upper(v_reference);
    if found then
      raise exception 'Cette référence a déjà été utilisée (%).', v_used using errcode = '22023';
    end if;
  end if;
  if v_method.method_type <> 'CASH' and p_amount_received is not null then
    raise exception 'Le montant remis ne se saisit que pour les espèces.' using errcode = '22023';
  end if;
  if v_method.method_type = 'CASH' and (p_amount_received is null or p_amount_received < v_balance) then
    raise exception 'Le montant remis doit couvrir le reste à payer (% FCFA).', v_balance using errcode = '22023';
  end if;
  if p_amount_received > 1000000000 then
    raise exception 'Montant remis invalide.' using errcode = '22023';
  end if;

  insert into public.payments (organization_id, facility_id, patient_id, cash_session_id, payment_method_id,
                               amount, amount_received, reference, received_by)
  values (v_org, v_invoice.facility_id, v_invoice.patient_id, v_session.id, v_method.id,
          v_balance, p_amount_received, v_reference, auth.uid())
  returning * into v_payment;
  insert into public.payment_allocations (organization_id, facility_id, payment_id, invoice_id, amount)
  values (v_org, v_invoice.facility_id, v_payment.id, v_invoice.id, v_balance);
  update public.invoices set status = 'PAID' where id = v_invoice.id returning * into v_invoice;

  perform app.emit_event('invoice.paid', 'invoice', v_invoice.id, v_invoice.facility_id,
                         jsonb_build_object('encounter_id', v_invoice.encounter_id, 'payment_id', v_payment.id));
  if p_complete_ticket_id is not null then
    perform public.complete_ticket(p_complete_ticket_id);
  end if;
  return jsonb_build_object(
    'invoice_id', v_invoice.id, 'invoice_number', v_invoice.invoice_number, 'status', v_invoice.status,
    'payment_id', v_payment.id, 'payment_number', v_payment.payment_number, 'amount', v_payment.amount,
    'amount_received', v_payment.amount_received, 'change_given', v_payment.change_given);
exception when unique_violation then
  raise exception 'Cette référence vient d''être utilisée par un autre encaissement.' using errcode = '22023';
end;
$$;
comment on function public.pay_invoice_balance is 'Encaisse le reste à payer d''une facture émise (payment.create), dans la session ouverte ; peut terminer le passage.';

-- -----------------------------------------------------------------------------
-- request_waiver_for_invoice : nouvelle demande sur une facture déjà émise (après un refus,
-- une dispense partielle ou un retrait), pour le reste à payer. Pas de nouvelle facture.
-- -----------------------------------------------------------------------------
create or replace function public.request_waiver_for_invoice(
  p_invoice_id  uuid,
  p_reason_type text,
  p_comment     text
)
returns public.invoice_waivers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_session public.cash_sessions;
  v_waiver  public.invoice_waivers;
  v_comment text := app.clean_text(p_comment);
begin
  select i.* into v_invoice from public.invoices i
  where i.id = p_invoice_id and i.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette facture est introuvable.' using errcode = 'P0002';
  end if;
  if v_invoice.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', v_invoice.facility_id)
     or not app.has_permission('payment.create', v_invoice.facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  -- Ordre de verrouillage : session, venue, facture.
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = v_invoice.facility_id
  for update;
  if v_session.id is null then
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;
  if v_invoice.encounter_id is not null then
    perform 1 from public.encounters e where e.id = v_invoice.encounter_id for update;
    if exists (select 1 from public.encounters e where e.id = v_invoice.encounter_id and e.status = 'CANCELLED') then
      raise exception 'La venue de ce patient a été annulée : faites annuler la facture par le directeur financier.'
        using errcode = '22023';
    end if;
  end if;
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id for update;
  if v_invoice.status <> 'ISSUED' then
    raise exception 'Cette facture n''est plus à payer.' using errcode = '22023';
  end if;
  if exists (select 1 from public.invoice_waivers w where w.invoice_id = p_invoice_id and w.status = 'REQUESTED') then
    raise exception 'Une demande de dispense est déjà en attente pour cette facture.' using errcode = '22023';
  end if;
  if app.invoice_balance_due(p_invoice_id) <= 0 then
    raise exception 'Il ne reste rien à payer sur cette facture.' using errcode = '22023';
  end if;
  if p_reason_type is null or p_reason_type not in ('EMERGENCY', 'INDIGENT') then
    raise exception 'Choisissez le motif de la dispense (urgence ou patient sans ressources).' using errcode = '22023';
  end if;
  if v_comment is null or length(v_comment) > 500 then
    raise exception 'Expliquez la situation du patient (500 caractères au plus).' using errcode = '22023';
  end if;

  insert into public.invoice_waivers (organization_id, facility_id, invoice_id, reason_type, request_comment,
                                      requested_by)
  values (v_invoice.organization_id, v_invoice.facility_id, v_invoice.id, p_reason_type, v_comment, auth.uid())
  returning * into v_waiver;
  perform app.emit_event('invoice.waiver_requested', 'invoice', v_invoice.id, v_invoice.facility_id,
                         jsonb_build_object('waiver_id', v_waiver.id, 'encounter_id', v_invoice.encounter_id));
  return v_waiver;
exception when unique_violation then
  raise exception 'Une demande de dispense vient d''être enregistrée par un autre poste.' using errcode = '22023';
end;
$$;
comment on function public.request_waiver_for_invoice is 'Nouvelle demande de dispense sur le reste à payer d''une facture émise (billing.create + payment.create).';

revoke all on function
  public.request_invoice_waiver(uuid, uuid, jsonb, text, text, uuid, integer, uuid),
  public.decide_invoice_waiver(uuid, boolean, integer, text),
  public.withdraw_invoice_waiver(uuid),
  public.request_waiver_for_invoice(uuid, text, text),
  public.pay_invoice_balance(uuid, uuid, integer, text, uuid)
  from public, anon;
grant execute on function
  public.request_invoice_waiver(uuid, uuid, jsonb, text, text, uuid, integer, uuid),
  public.decide_invoice_waiver(uuid, boolean, integer, text),
  public.withdraw_invoice_waiver(uuid),
  public.request_waiver_for_invoice(uuid, text, text),
  public.pay_invoice_balance(uuid, uuid, integer, text, uuid)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- complete_ticket (redéfinie) : à la caisse, il faut une facture réglée ET plus aucune facture
-- à payer sur la venue (une dispense en attente ou un reste à payer bloque le passage).
-- -----------------------------------------------------------------------------
create or replace function public.complete_ticket(p_ticket_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket  public.queue_tickets;
  v_step    smallint;
  v_next    public.queues;
  v_perm    text;
begin
  -- Même ordre de verrouillage que cancel_encounter (venue, puis ticket) : pas d'interblocage.
  perform 1 from public.encounters e
  where e.id = (select t.encounter_id from public.queue_tickets t
                where t.id = p_ticket_id and t.organization_id = app.current_organization_id())
  for update;
  v_ticket := app.lock_ticket_for_service(p_ticket_id);
  if v_ticket.status <> 'IN_SERVICE' then
    raise exception 'Ce patient n''est pas en cours de prise en charge.' using errcode = '22023';
  end if;
  select q.serve_permission into v_perm from public.queues q where q.id = v_ticket.queue_id;
  -- Décision du 13/12/2026 : le patient paie tout à la caisse avant de voir le médecin.
  if v_perm = 'payment.create' then
    -- Verrou partagé : une annulation de facture simultanée attend la fin du passage.
    perform 1 from public.invoices i
    where i.encounter_id = v_ticket.encounter_id and i.status = 'PAID'
    limit 1
    for share;
    if not found then
      raise exception 'Ce patient n''a pas encore payé : utilisez « Facturer ».' using errcode = '22023';
    end if;
    if exists (select 1 from public.invoices i
               where i.encounter_id = v_ticket.encounter_id and i.status = 'ISSUED') then
      raise exception 'Ce patient a encore une facture à payer (dispense en attente ou reste à payer).'
        using errcode = '22023';
    end if;
  end if;
  -- Au poste du médecin, le passage se termine par la signature de la consultation.
  if v_perm = 'consultation.create' then
    perform 1 from public.consultations c
    where c.encounter_id = v_ticket.encounter_id and c.status = 'SIGNED';
    if not found then
      raise exception 'La consultation n''est pas encore signée : utilisez « Consulter ».' using errcode = '22023';
    end if;
  end if;

  update public.queue_tickets
  set status = 'COMPLETED', completed_at = now(), completed_by = auth.uid()
  where id = v_ticket.id
  returning * into v_ticket;

  select q.step_order into v_step from public.queues q where q.id = v_ticket.queue_id;
  select q.* into v_next from public.queues q
  where q.facility_id = v_ticket.facility_id and q.is_active and q.step_order > v_step
  order by q.step_order limit 1;

  if v_next.id is not null then
    insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id,
                                      priority, previous_ticket_id)
    values (v_ticket.organization_id, v_ticket.facility_id, v_ticket.encounter_id, v_ticket.patient_id,
            v_next.id, v_ticket.priority, v_ticket.id);
  else
    update public.encounters set status = 'COMPLETED', closed_at = now()
    where id = v_ticket.encounter_id and status = 'OPEN';
    perform app.emit_event('encounter.completed', 'encounter', v_ticket.encounter_id, v_ticket.facility_id);
  end if;
  return v_ticket;
end;
$$;

-- -----------------------------------------------------------------------------
-- cancel_encounter (redéfinie) : « venue payée » = un paiement encore remboursable (session du
-- PAIEMENT ouverte), ou une facture réglée par dispense dont la session de facturation est ouverte.
-- -----------------------------------------------------------------------------
create or replace function public.cancel_encounter(p_encounter_id uuid, p_reason text)
returns public.encounters
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_encounter public.encounters;
begin
  select e.* into v_encounter from public.encounters e
  where e.id = p_encounter_id and e.organization_id = app.current_organization_id()
  for update;
  if not found then
    raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
  end if;
  if v_encounter.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('queue.manage', v_encounter.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une venue.' using errcode = '42501';
  end if;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est déjà terminée ou annulée.' using errcode = '22023';
  end if;
  -- Une venue payée ne s'annule pas en silence : le remboursement passe d'abord par
  -- le directeur financier (annulation de la facture).
  -- Si la session de caisse est déjà clôturée, la facture ne peut plus être annulée :
  -- la venue s'annule quand même (patient reparti) et un événement le signale.
  if exists (select 1 from public.invoices i
             where i.encounter_id = p_encounter_id and i.status = 'PAID'
               and (exists (select 1 from public.payment_allocations a
                            join public.payments y on y.id = a.payment_id
                            join public.cash_sessions s on s.id = y.cash_session_id
                            where a.invoice_id = i.id and a.status = 'ACTIVE' and s.status = 'OPEN')
                    or (not exists (select 1 from public.payment_allocations a
                                    where a.invoice_id = i.id and a.status = 'ACTIVE')
                        and exists (select 1 from public.cash_sessions s
                                    where s.id = i.cash_session_id and s.status = 'OPEN')))) then
    raise exception 'Cette venue a été payée : faites d''abord annuler la facture par le directeur financier.'
      using errcode = '22023';
  end if;
  -- Consultation verrouillée après la venue (même ordre que sign_consultation).
  perform 1 from public.consultations c where c.encounter_id = p_encounter_id for update;
  if exists (select 1 from public.consultations c where c.encounter_id = p_encounter_id and c.status = 'SIGNED') then
    raise exception 'Le médecin a déjà signé la consultation de cette venue : elle ne peut plus être annulée.'
      using errcode = '22023';
  end if;
  if app.clean_text(p_reason) is null then
    raise exception 'Indiquez le motif de l''annulation.' using errcode = '22023';
  end if;
  if length(btrim(p_reason)) > 200 then
    raise exception 'Le motif ne doit pas dépasser 200 caractères.' using errcode = '22023';
  end if;

  update public.queue_tickets set status = 'CANCELLED'
  where encounter_id = p_encounter_id and status in ('WAITING', 'CALLED', 'IN_SERVICE');

  update public.encounters
  set status = 'CANCELLED', closed_at = now(), cancel_reason = btrim(p_reason)
  where id = p_encounter_id
  returning * into v_encounter;

  perform app.emit_event('encounter.cancelled', 'encounter', v_encounter.id, v_encounter.facility_id,
                         jsonb_build_object('paid', exists (select 1 from public.invoices i
                                                            where i.encounter_id = p_encounter_id
                                                              and i.status = 'PAID')));
  return v_encounter;
end;
$$;
comment on function public.cancel_encounter is 'Annule une venue en cours (queue.manage) ; refusée si un paiement est encore remboursable (session ouverte), si une dispense totale est récente (session ouverte) ou si la consultation est signée.';
