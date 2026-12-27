-- =============================================================================
-- Remboursement décidé par le directeur financier, même quand la caisse d'origine est clôturée.
-- Le directeur financier donne l'ordre (motif) ; un caissier dont la session est ouverte rend l'argent et signe.
-- La session clôturée ne change pas : l'argent sort de la session du caissier qui rembourse.
-- =============================================================================
create table public.refunds (
  id                uuid          primary key default gen_random_uuid(),
  organization_id   uuid          not null references public.organizations (id),
  facility_id       uuid          not null,
  refund_number     varchar(30)   not null,
  patient_id        uuid          not null,
  -- Une facture payée (annulée quand l'argent est rendu), ou une avance qui n'a pas servi.
  invoice_id        uuid,
  payment_id        uuid,
  amount            integer       not null check (amount > 0),
  reason            varchar(200)  not null,
  status            varchar(20)   not null default 'ORDERED' check (status in ('ORDERED', 'PAID', 'CANCELLED')),
  ordered_by        uuid          not null references public.profiles (id),
  ordered_at        timestamptz   not null default now(),
  cash_session_id   uuid,
  payment_method_id uuid,
  reference         varchar(100),
  received_by       varchar(150),
  paid_by           uuid          references public.profiles (id),
  paid_at           timestamptz,
  cancelled_by      uuid          references public.profiles (id),
  cancelled_at      timestamptz,
  cancel_reason     varchar(200),
  created_at        timestamptz   not null default now(),
  created_by        uuid          default auth.uid(),
  updated_at        timestamptz   not null default now(),
  updated_by        uuid,
  constraint refunds_number_unique unique (organization_id, refund_number),
  constraint refunds_facility_same_org foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint refunds_patient_same_org foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint refunds_invoice foreign key (invoice_id, facility_id) references public.invoices (id, facility_id),
  constraint refunds_payment foreign key (payment_id, facility_id) references public.payments (id, facility_id),
  constraint refunds_session foreign key (cash_session_id, facility_id) references public.cash_sessions (id, facility_id),
  constraint refunds_method foreign key (payment_method_id, organization_id) references public.payment_methods (id, organization_id),
  constraint refunds_one_target check (num_nonnulls(invoice_id, payment_id) = 1),
  constraint refunds_paid_coherent check ((status = 'PAID') = (paid_at is not null)
    and (status <> 'PAID' or num_nulls(cash_session_id, payment_method_id, received_by, paid_by) = 0)),
  constraint refunds_cancel_coherent check ((status = 'CANCELLED') = (cancelled_at is not null)
    and (status <> 'CANCELLED' or num_nulls(cancelled_by, cancel_reason) = 0)),
  -- Celui qui décide ne sort pas l'argent.
  constraint refunds_two_people check (paid_by is null or paid_by <> ordered_by)
);
comment on table public.refunds is 'Remboursements ordonnés par le directeur financier (billing.cancel et payment.cancel) et exécutés par un caissier dont la session est ouverte.';
create unique index refunds_one_per_invoice on public.refunds (invoice_id) where status <> 'CANCELLED' and invoice_id is not null;
create unique index refunds_one_open_per_payment on public.refunds (payment_id) where status = 'ORDERED' and payment_id is not null;
create index refunds_payment_idx on public.refunds (payment_id) where payment_id is not null;
create index refunds_ordered_idx on public.refunds (facility_id, ordered_at) where status = 'ORDERED';
create index refunds_session_idx on public.refunds (cash_session_id) where cash_session_id is not null;
create index refunds_patient_idx on public.refunds (patient_id);
create index refunds_paid_idx on public.refunds (facility_id, paid_at) where status = 'PAID';

create trigger a_capitalize before insert or update on public.refunds for each row execute function app.capitalize_columns('received_by');
create trigger set_created_by before insert on public.refunds for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.refunds for each row execute function app.set_updated_at();
create trigger assign_number before insert on public.refunds for each row execute function app.assign_document_number('REFUND', 'refund_number');
create trigger audit after insert or update or delete on public.refunds for each row execute function app.audit_row('billing');

alter table public.refunds enable row level security;
create policy refunds_select on public.refunds for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('payment.view', facility_id));
revoke all on public.refunds from anon;
revoke insert, update, delete on public.refunds from authenticated;
grant select on public.refunds to authenticated;

insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
select s.organization_id, s.facility_id, 'REFUND', 'RMB' from public.numbering_sequences s where s.document_type = 'PAYMENT';

-- Tant qu'un remboursement est ordonné, la facture ne reçoit plus ni paiement ni dispense.
create or replace function app.guard_refund_ordered()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text;
begin
  -- Deux tests séparés : une ligne de règlement d'assureur n'a pas de statut.
  if tg_table_name = 'invoice_waivers' then
    if new.status not in ('REQUESTED', 'GRANTED') then
      return new;
    end if;
  end if;
  select r.refund_number into v_number from public.refunds r where r.invoice_id = new.invoice_id and r.status = 'ORDERED';
  if v_number is not null then
    raise exception 'Le remboursement de cette facture est ordonné (%) : elle ne reçoit plus ni paiement, ni dispense, ni règlement d''assureur.', v_number using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_refund_ordered() from public, anon, authenticated;
create trigger guard_refund_ordered before insert on public.payment_allocations for each row execute function app.guard_refund_ordered();
create trigger guard_refund_ordered before insert or update of status on public.invoice_waivers for each row execute function app.guard_refund_ordered();
create trigger guard_refund_ordered before insert on public.insurer_settlement_lines for each row execute function app.guard_refund_ordered();

-- Une partie de ce paiement est déjà sortie de la caisse, ou paie une autre facture : l'annuler en entier rendrait l'argent deux fois.
create or replace function app.payment_is_shared(p_payment_id uuid, p_invoice_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.refunds r where r.payment_id = p_payment_id and r.status <> 'CANCELLED')
      or exists (select 1 from public.payment_allocations a where a.payment_id = p_payment_id and a.invoice_id <> p_invoice_id)
$$;
revoke all on function app.payment_is_shared(uuid, uuid) from public, anon, authenticated, service_role;

-- Les ordres et les sorties d'argent ne se lisent qu'avec les paiements.
create policy domain_events_refunds on public.domain_events as restrictive for select to authenticated
using ((entity_type <> 'refund' and event_type <> 'delivery.advance_paid') or app.has_scoped_permission('payment.view', facility_id));

-- -----------------------------------------------------------------------------
-- order_refund : le directeur financier annule une facture payée et fait rendre l'argent
-- -----------------------------------------------------------------------------
create or replace function public.order_refund(p_invoice_id uuid, p_reason text)
returns public.refunds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_refund  public.refunds;
  v_reason  text;
  v_amount  integer;
  v_number  text;
begin
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id and i.organization_id = app.current_organization_id();
  if auth.uid() is null or v_invoice.id is null then
    raise exception 'Cette facture est introuvable.' using errcode = 'P0002';
  end if;
  if v_invoice.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.cancel', v_invoice.facility_id) or not app.has_permission('payment.cancel', v_invoice.facility_id) then
    raise exception 'Vous n''avez pas le droit d''ordonner un remboursement.' using errcode = '42501';
  end if;
  v_reason := app.require_reason(p_reason);
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id for update;
  if v_invoice.status = 'CANCELLED' then
    raise exception 'Cette facture est déjà annulée.' using errcode = '22023';
  end if;
  select r.refund_number into v_number from public.refunds r where r.invoice_id = p_invoice_id and r.status = 'ORDERED';
  if found then
    raise exception 'Le remboursement de cette facture est déjà ordonné (%).', v_number using errcode = '22023';
  end if;
  select sum(a.amount)::integer into v_amount from public.payment_allocations a where a.invoice_id = p_invoice_id and a.status = 'ACTIVE';
  if v_amount is null then
    raise exception 'Le patient n''a rien payé sur cette facture : annulez-la, il n''y a rien à rembourser.' using errcode = '22023';
  end if;
  -- Séparation des tâches, même si une personne cumule les rôles.
  if exists (select 1 from public.payment_allocations a join public.payments p on p.id = a.payment_id
             where a.invoice_id = p_invoice_id and a.status = 'ACTIVE' and p.received_by = auth.uid()) then
    raise exception 'Vous ne pouvez pas faire rembourser un paiement que vous avez encaissé vous-même.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.payment_allocations a join public.payments p on p.id = a.payment_id join public.cash_sessions s on s.id = p.cash_session_id
                 where a.invoice_id = p_invoice_id and a.status = 'ACTIVE' and (s.status <> 'OPEN' or app.payment_is_shared(p.id, p_invoice_id))) then
    raise exception 'La caisse de ce paiement est encore ouverte : annulez simplement la facture.' using errcode = '22023';
  end if;
  select x.settlement_number into v_number from public.insurer_settlement_lines l join public.insurer_settlements x on x.id = l.insurer_settlement_id
  where l.invoice_id = p_invoice_id and x.status in ('TO_CONFIRM', 'CONFIRMED') order by x.recorded_at limit 1;
  if found then
    raise exception 'L''assureur a réglé cette facture (%) : annulez d''abord ce règlement.', v_number using errcode = '22023';
  end if;

  insert into public.refunds (organization_id, facility_id, patient_id, invoice_id, amount, reason, ordered_by)
  values (v_invoice.organization_id, v_invoice.facility_id, v_invoice.patient_id, v_invoice.id, v_amount, v_reason, auth.uid())
  returning * into v_refund;
  perform app.emit_event('refund.ordered', 'refund', v_refund.id, v_refund.facility_id, jsonb_build_object('invoice_id', p_invoice_id));
  return v_refund;
exception when unique_violation then
  raise exception 'Le remboursement de cette facture vient d''être ordonné.' using errcode = '22023';
end;
$$;
comment on function public.order_refund is 'Le directeur financier ordonne le remboursement d''une facture dont la caisse est clôturée (billing.cancel et payment.cancel).';

-- cancel_refund : l'ordre est retiré tant que l'argent n'est pas rendu
create or replace function public.cancel_refund(p_refund_id uuid, p_reason text)
returns public.refunds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refund public.refunds;
  v_reason text;
begin
  select r.* into v_refund from public.refunds r where r.id = p_refund_id and r.organization_id = app.current_organization_id() for update;
  if auth.uid() is null or v_refund.id is null or v_refund.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Ce remboursement est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('billing.cancel', v_refund.facility_id) or not app.has_permission('payment.cancel', v_refund.facility_id) then
    raise exception 'Vous n''avez pas le droit de retirer un remboursement.' using errcode = '42501';
  end if;
  v_reason := app.require_reason(p_reason);
  if v_refund.status <> 'ORDERED' then
    raise exception '%', case v_refund.status when 'PAID' then 'L''argent a déjà été rendu.' else 'Ce remboursement est déjà retiré.' end using errcode = '22023';
  end if;
  update public.refunds set status = 'CANCELLED', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = v_reason
  where id = p_refund_id returning * into v_refund;
  perform app.emit_event('refund.cancelled', 'refund', v_refund.id, v_refund.facility_id);
  return v_refund;
end;
$$;
comment on function public.cancel_refund is 'Retire un ordre de remboursement pas encore exécuté (billing.cancel et payment.cancel).';

-- -----------------------------------------------------------------------------
-- pay_refund : le caissier rend l'argent depuis sa session ouverte ; la facture est alors annulée
-- -----------------------------------------------------------------------------
create or replace function public.pay_refund(p_refund_id uuid, p_payment_method_id uuid, p_received_by text, p_reference text default null)
returns public.refunds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refund    public.refunds;
  v_session   public.cash_sessions;
  v_method    public.payment_methods;
  v_received  text := app.clean_text(p_received_by);
  v_reference text := app.optional_text(p_reference, 100, 'Référence');
begin
  select r.* into v_refund from public.refunds r where r.id = p_refund_id and r.organization_id = app.current_organization_id();
  if auth.uid() is null or v_refund.id is null or v_refund.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Ce remboursement est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('payment.create', v_refund.facility_id) then
    raise exception 'Vous n''avez pas le droit de rembourser à la caisse.' using errcode = '42501';
  end if;
  -- Ordre de verrouillage : session, facture, paiement, remboursement.
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = v_refund.facility_id for update;
  if v_session.id is null then
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;
  perform 1 from public.invoices i where i.id = v_refund.invoice_id for update;
  if v_refund.payment_id is not null then
    perform 1 from public.payments p where p.id = v_refund.payment_id and p.status = 'COMPLETED' for update;
    if not found then
      raise exception 'Cette avance a été annulée : son argent est déjà rendu.' using errcode = '22023';
    end if;
  end if;
  select r.* into v_refund from public.refunds r where r.id = p_refund_id for update;
  if v_refund.status <> 'ORDERED' then
    raise exception '%', case v_refund.status when 'PAID' then 'Ce remboursement est déjà enregistré : ne rendez pas l''argent une deuxième fois.'
                              else 'Le directeur financier a retiré ce remboursement.' end using errcode = '22023';
  end if;
  if v_refund.ordered_by = auth.uid() then
    raise exception 'Celui qui ordonne un remboursement ne sort pas l''argent.' using errcode = '42501';
  end if;
  if v_received is null or length(v_received) > 150 then
    raise exception 'Indiquez qui reçoit l''argent (150 caractères au plus).' using errcode = '22023';
  end if;
  select m.* into v_method from public.payment_methods m where m.id = p_payment_method_id and m.organization_id = v_refund.organization_id;
  if v_method.id is null or not v_method.is_active then
    raise exception 'Choisissez un mode de paiement valide.' using errcode = '22023';
  end if;
  if v_method.requires_reference and v_reference is null then
    raise exception 'Saisissez la référence de la transaction (%).', v_method.name using errcode = '22023';
  end if;
  if v_method.method_type = 'CASH' and app.cash_session_expected_cash(v_session.id) < v_refund.amount then
    raise exception 'Votre tiroir n''a pas assez d''espèces pour ce remboursement (% FCFA) : attendez d''autres encaissements ou choisissez un autre mode.',
      app.fcfa(v_refund.amount) using errcode = '22023';
  end if;

  update public.refunds
  set status = 'PAID', cash_session_id = v_session.id, payment_method_id = v_method.id, reference = v_reference, received_by = v_received,
      paid_by = auth.uid(), paid_at = now()
  where id = p_refund_id returning * into v_refund;
  if v_refund.invoice_id is not null then
    -- Les encaissements d'origine restent dans leur session ; ils ne paient simplement plus cette facture.
    update public.payment_allocations set status = 'CANCELLED' where invoice_id = v_refund.invoice_id and status = 'ACTIVE';
    update public.invoices set status = 'CANCELLED', cancelled_at = now(), cancelled_by = v_refund.ordered_by, cancel_reason = v_refund.reason
    where id = v_refund.invoice_id;
    perform app.emit_event('invoice.cancelled', 'invoice', v_refund.invoice_id, v_refund.facility_id, jsonb_build_object('refund_id', v_refund.id));
  end if;
  perform app.emit_event('refund.paid', 'refund', v_refund.id, v_refund.facility_id);
  return v_refund;
end;
$$;
comment on function public.pay_refund is 'Le caissier rend l''argent d''un remboursement ordonné, depuis sa session ouverte (payment.create) ; la facture est annulée.';

-- list_refunds : à exécuter (caisse), et suivi des 12 derniers mois
create or replace function public.list_refunds(p_facility_id uuid, p_pending_only boolean default false)
returns table (id uuid, refund_number text, status text, amount integer, reason text, patient_id uuid, patient_name text, patient_number text,
               invoice_id uuid, invoice_number text, payment_number text, paid_with text, ordered_by uuid, ordered_by_name text, ordered_at timestamptz,
               method_name text, reference text, received_by text, paid_by_name text, paid_at timestamptz, cash_session_id uuid,
               cancelled_by_name text, cancelled_at timestamptz, cancel_reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('payment.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir les remboursements.' using errcode = '42501';
  end if;
  return query
  select r.id, r.refund_number::text, r.status::text, r.amount, r.reason::text, r.patient_id, pa.last_name || ' ' || pa.first_name, pa.patient_number::text,
         r.invoice_id, i.invoice_number::text, ap.payment_number::text,
         (select string_agg(distinct m.name, ', ') from public.payments p join public.payment_methods m on m.id = p.payment_method_id
          where p.id = r.payment_id or p.id in (select a.payment_id from public.payment_allocations a where a.invoice_id = r.invoice_id)),
         r.ordered_by, app.person_name(r.ordered_by), r.ordered_at, pm.name::text, r.reference::text, r.received_by::text, app.person_name(r.paid_by), r.paid_at, r.cash_session_id,
         app.person_name(r.cancelled_by), r.cancelled_at, r.cancel_reason::text
  from public.refunds r
  join public.patients pa on pa.id = r.patient_id
  left join public.invoices i on i.id = r.invoice_id
  left join public.payments ap on ap.id = r.payment_id
  left join public.payment_methods pm on pm.id = r.payment_method_id
  where r.facility_id = p_facility_id and case when p_pending_only then r.status = 'ORDERED' else r.status = 'ORDERED' or r.ordered_at >= now() - interval '12 months' end
  order by r.status = 'ORDERED' desc, case when r.status = 'ORDERED' then r.ordered_at end, r.ordered_at desc
  limit 300;
end;
$$;
comment on function public.list_refunds is 'Remboursements ordonnés, rendus ou retirés (payment.view).';

revoke all on function public.order_refund(uuid, text), public.cancel_refund(uuid, text), public.pay_refund(uuid, uuid, text, text), public.list_refunds(uuid, boolean) from public, anon;
grant execute on function public.order_refund(uuid, text), public.cancel_refund(uuid, text), public.pay_refund(uuid, uuid, text, text), public.list_refunds(uuid, boolean) to authenticated;

-- L'annulation simple reste réservée aux caisses ouvertes : le message dit quoi faire sinon.

create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_reason  text;
begin
  select i.* into v_invoice from public.invoices i
  where i.id = p_invoice_id and i.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette facture est introuvable.' using errcode = 'P0002';
  end if;
  if v_invoice.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.cancel', v_invoice.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une facture.' using errcode = '42501';
  end if;
  v_reason := app.require_reason(p_reason);

  -- Ordre de verrouillage : sessions, puis facture, puis paiements.
  perform 1 from public.cash_sessions s
  where s.id in (select p.cash_session_id from public.payment_allocations a
                 join public.payments p on p.id = a.payment_id where a.invoice_id = p_invoice_id)
  order by s.id
  for update;
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id for update;
  if v_invoice.status = 'CANCELLED' then
    raise exception 'Cette facture est déjà annulée.' using errcode = '22023';
  end if;

  if exists (select 1 from public.payment_allocations a join public.payments p on p.id = a.payment_id
             where a.invoice_id = p_invoice_id and p.status = 'COMPLETED') then
    if not app.has_permission('payment.cancel', v_invoice.facility_id) then
      raise exception 'Vous n''avez pas le droit d''annuler le paiement de cette facture.' using errcode = '42501';
    end if;
    -- Séparation des tâches, même si une personne cumule les rôles.
    if exists (select 1 from public.payment_allocations a join public.payments p on p.id = a.payment_id
               where a.invoice_id = p_invoice_id and p.status = 'COMPLETED' and p.received_by = auth.uid()) then
      raise exception 'Vous ne pouvez pas annuler un paiement que vous avez encaissé vous-même.' using errcode = '42501';
    end if;
    if exists (select 1 from public.payment_allocations a
               join public.payments p on p.id = a.payment_id
               join public.cash_sessions s on s.id = p.cash_session_id
               where a.invoice_id = p_invoice_id and p.status = 'COMPLETED' and s.status <> 'OPEN') then
      raise exception 'La caisse de ce paiement est clôturée : ordonnez plutôt son remboursement, un caissier dont la caisse est ouverte rendra l''argent.'
        using errcode = '22023';
    end if;
    perform 1 from public.payments p where p.id in (select a.payment_id from public.payment_allocations a where a.invoice_id = p_invoice_id) order by p.id for update;
    if exists (select 1 from public.payment_allocations a join public.payments p on p.id = a.payment_id
               where a.invoice_id = p_invoice_id and p.status = 'COMPLETED' and app.payment_is_shared(p.id, p_invoice_id)) then
      raise exception 'Une partie de cette avance a déjà été rendue ou utilisée ailleurs : ouvrez le reçu de la facture et choisissez « Faire rembourser cette facture ».'
        using errcode = '22023';
    end if;
    update public.payments p
    set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
    where p.status = 'COMPLETED'
      and p.id in (select a.payment_id from public.payment_allocations a where a.invoice_id = p_invoice_id);
    update public.payment_allocations set status = 'CANCELLED'
    where invoice_id = p_invoice_id and status = 'ACTIVE';
  end if;

  update public.invoices
  set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = p_invoice_id
  returning * into v_invoice;

  perform app.emit_event('invoice.cancelled', 'invoice', v_invoice.id, v_invoice.facility_id);
  return v_invoice;
end;
$$;


-- -----------------------------------------------------------------------------
-- Tiroir, liste des sorties d'espèces et tableaux de bord
-- -----------------------------------------------------------------------------

create or replace function app.cash_session_expected_cash(p_session_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select (s.opening_float + coalesce((
    select sum(p.amount) from public.payments p
    join public.payment_methods m on m.id = p.payment_method_id
    where p.cash_session_id = s.id and p.status = 'COMPLETED' and m.method_type = 'CASH'
  ), 0) - coalesce((select sum(x.amount) from public.supplier_payments x where x.cash_session_id = s.id and x.status = 'PAID'), 0)
    - coalesce((select sum(x.amount) from public.staff_payments x where x.cash_session_id = s.id and x.status = 'PAID'), 0)
    - coalesce((select sum(x.amount) from public.refunds x join public.payment_methods m on m.id = x.payment_method_id
                where x.cash_session_id = s.id and x.status = 'PAID' and m.method_type = 'CASH'), 0))::integer
  from public.cash_sessions s where s.id = p_session_id
$$;


create or replace function app.guard_drawer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.cash_session_expected_cash(new.cash_session_id) < 0 then
    raise exception 'Le tiroir n''a plus assez d''espèces pour rembourser ce patient : une partie est déjà sortie (fournisseur, agent ou autre remboursement). Attendez d''autres encaissements.'
      using errcode = '22023';
  end if;
  return null;
end;
$$;


drop function public.cash_session_payouts(uuid);
create function public.cash_session_payouts(p_session_id uuid)
returns table (id uuid, kind text, payment_number text, supplier_name text, beneficiary text, amount bigint, invoices text, paid_at timestamptz, paid_by_name text, status text, end_reason text,
               method_type text, method_name text, reference text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
  v_names   boolean;
  v_refunds boolean;
begin
  select s.* into v_session from public.cash_sessions s where s.id = p_session_id and s.organization_id = app.current_organization_id()
    and (s.cashier_id = auth.uid() or app.has_permission('cash.validate_session', s.facility_id) or app.has_permission('cash.force_close', s.facility_id)
         or app.has_permission('report.view', s.facility_id));
  if auth.uid() is null or v_session.id is null then
    raise exception 'Cette session de caisse est introuvable.' using errcode = 'P0002';
  end if;
  -- Le montant versé à un agent dit son salaire : son nom ne se montre qu'au caissier qui a payé et à qui lit les salaires.
  v_names := v_session.cashier_id = auth.uid() or app.has_permission('hr.pay_salaries', v_session.facility_id) or app.has_permission('hr.view_salary', v_session.facility_id);
  -- Un remboursement nomme un patient et son motif : réservé au caissier de la session et à qui voit les paiements.
  v_refunds := v_session.cashier_id = auth.uid() or app.has_permission('payment.view', v_session.facility_id);
  return query
  select x.* from (
    select p.id, 'SUPPLIER', p.payment_number::text, p.supplier_name::text, p.beneficiary::text, p.amount,
           (select string_agg(i.supplier_reference, ', ' order by i.invoice_date) from public.supplier_payment_lines l join public.supplier_invoices i on i.id = l.supplier_invoice_id
            where l.supplier_payment_id = p.id), p.paid_at, app.person_name(p.paid_by), p.status::text, p.end_reason::text, 'CASH', 'Espèces', null::text
    from public.supplier_payments p where p.cash_session_id = p_session_id
    union all
    select p.id, 'STAFF', p.payment_number::text, case when v_names then e.last_name || ' ' || e.first_name else 'Un agent' end, case when v_names then p.received_by else '' end, p.amount,
           p.subject::text, p.paid_at, app.person_name(p.paid_by), p.status::text, case when v_names then p.end_reason::text end, 'CASH', 'Espèces', null
    from public.staff_payments p join public.staff_payment_lines l on l.staff_payment_id = p.id join public.employees e on e.id = l.employee_id where p.cash_session_id = p_session_id
    union all
    select r.id, 'REFUND', r.refund_number::text, pa.last_name || ' ' || pa.first_name, r.received_by::text, r.amount,
           coalesce('Remboursement, facture ' || i.invoice_number, 'Remboursement d''une avance'), r.paid_at, app.person_name(r.paid_by), 'PAID', r.reason::text, m.method_type::text, m.name::text, r.reference::text
    from public.refunds r join public.patients pa on pa.id = r.patient_id join public.payment_methods m on m.id = r.payment_method_id
    left join public.invoices i on i.id = r.invoice_id where r.cash_session_id = p_session_id and r.status = 'PAID' and v_refunds
  ) x (id, kind, number, name, beneficiary, amount, invoices, paid, payer, status, reason, method_type, method_name, reference) order by x.paid;
end;
$$;
revoke all on function public.cash_session_payouts(uuid) from public, anon;
grant execute on function public.cash_session_payouts(uuid) to authenticated;
comment on function public.cash_session_payouts is 'Argent sorti pendant une session : fournisseurs, personnel, remboursements (tous modes ; seules les espèces sortent du tiroir).';


create or replace function app.dashboard_caissier(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_wait record;
  v_session uuid;
  v_closed jsonb;
begin
  select * into v_wait from app.dash_waiting(p_facility_id, 'payment.create');
  select s.id into v_session from public.cash_sessions s
  where s.facility_id = p_facility_id and s.cashier_id = auth.uid() and s.status = 'OPEN'
  order by s.opened_at desc limit 1;
  -- L'écran « Caisse » ne montre ces listes qu'une fois la caisse ouverte.
  v_closed := jsonb_build_object('closed', v_session is null);
  return jsonb_build_object(
    'tasks', jsonb_build_array(
      app.dash_task('cashier_waiting', v_wait.waiting, v_wait.urgent),
      -- Les listes de l'écran « Caisse » : urgences, laboratoire, radiologie, séjours, bloc, accouchements.
      app.dash_task('to_bill',
        (select count(*) from public.emergencies_to_bill(p_facility_id))
        + (select count(*) from public.lab_orders_to_bill(p_facility_id))
        + (select count(*) from public.imaging_orders_to_bill(p_facility_id))
        + (select count(*) from public.admissions_to_bill(p_facility_id))
        + (select count(*) from public.surgeries_to_bill(p_facility_id))
        + (select count(*) from public.deliveries_to_bill(p_facility_id))) || v_closed,
      app.dash_task('refunds_to_pay', (select count(*) from public.refunds x where x.facility_id = p_facility_id and x.status = 'ORDERED')) || v_closed,
      app.dash_task('cash_payouts',
        (select count(*) from public.supplier_payments x where x.facility_id = p_facility_id and x.method = 'CASH' and x.status = 'TO_PAY')
        + (select count(*) from public.staff_payments x where x.facility_id = p_facility_id and x.method = 'CASH' and x.status = 'TO_PAY')) || v_closed),
    -- Caisse fermée : montants vides, l'écran dit « caisse fermée ».
    'figures', jsonb_build_array(
      (select app.dash_figure('session_collected', case when v_session is not null then coalesce(sum(p.amount), 0) end, null, count(p.id))
       from public.payments p where p.cash_session_id = v_session and p.status = 'COMPLETED'),
      app.dash_figure('session_expected_cash', case when v_session is not null then app.cash_session_expected_cash(v_session) end),
      (select app.dash_figure('waivers_pending', count(*)) from public.invoice_waivers v
       where v.facility_id = p_facility_id and v.status = 'REQUESTED')),
    'chart', (
      select jsonb_build_object('key', 'session_by_method', 'points',
                                coalesce(jsonb_agg(jsonb_build_object('label', x.name, 'values', jsonb_build_array(x.total))
                                                   order by x.total desc, x.name), '[]'::jsonb))
      from (select m.name, sum(p.amount) as total
            from public.payments p join public.payment_methods m on m.id = p.payment_method_id
            where p.cash_session_id = v_session and p.status = 'COMPLETED'
            group by m.name) x));
end;
$$;


-- Encaissé = reçu moins rendu, au jour où l'argent sort.
create or replace function app.dash_collected(p_facility_id uuid, p_from date)
returns table (day date, patients bigint, insurers bigint)
language sql
stable
set search_path = ''
as $$
  select x.day, sum(x.patients)::bigint, sum(x.insurers)::bigint
  from (select app.org_local(p.organization_id, p.paid_at)::date as day, p.amount as patients, 0 as insurers
        from public.payments p
        where p.facility_id = p_facility_id and p.status = 'COMPLETED' and p.paid_at >= app.org_day_start(app.current_organization_id(), p_from)
        union all
        select app.org_local(r.organization_id, r.paid_at)::date, -r.amount, 0
        from public.refunds r
        where r.facility_id = p_facility_id and r.status = 'PAID' and r.paid_at >= app.org_day_start(app.current_organization_id(), p_from)
        union all
        select s.received_on, 0, s.amount from public.insurer_settlements s
        where s.facility_id = p_facility_id and s.status = 'CONFIRMED' and s.received_on >= p_from) x
  group by x.day
$$;


create or replace function app.dash_collected_month(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_figure('collected_month', coalesce(p.now, 0) + coalesce(s.now, 0), coalesce(p.before, 0) + coalesce(s.before, 0))
  from app.dash_periods(app.current_organization_id()) w
  cross join lateral (
    select sum(x.amount) filter (where x.paid_at >= w.month_start) as now, sum(x.amount) filter (where x.paid_at < w.prev_month_end) as before
    from (select y.amount, y.paid_at from public.payments y where y.facility_id = p_facility_id and y.status = 'COMPLETED' and y.paid_at >= w.prev_month_start
          union all
          select -r.amount, r.paid_at from public.refunds r where r.facility_id = p_facility_id and r.status = 'PAID' and r.paid_at >= w.prev_month_start) x) p
  cross join lateral (
    select sum(x.amount) filter (where x.received_on >= d.month_day) as now, sum(x.amount) filter (where x.received_on <= d.prev_end and x.received_on < d.month_day) as before
    from (select date_trunc('month', w.today)::date as month_day, app.org_local(app.current_organization_id(), w.prev_month_end)::date as prev_end) d
    join public.insurer_settlements x on x.facility_id = p_facility_id and x.status = 'CONFIRMED' and x.received_on >= (d.month_day - interval '1 month')::date) s
$$;


-- -----------------------------------------------------------------------------
-- Comptabilité : l'argent rendu au patient, une fois la session du remboursement validée
-- -----------------------------------------------------------------------------
-- La facture annulée et son écriture inverse passent comme avant ; l'encaissement d'origine reste, le remboursement le solde.
alter table public.accounting_entries drop constraint accounting_entries_source_type_check;
alter table public.accounting_entries add constraint accounting_entries_source_type_check
  check (source_type in ('INVOICE', 'PAYMENT', 'WAIVER', 'CASH_SESSION', 'SUPPLIER_INVOICE', 'SUPPLIER_PAYMENT', 'INSURER_SETTLEMENT', 'FUNDS_TRANSFER',
                         'YEAR_RESULT', 'DEPRECIATION', 'ASSET_DISPOSAL', 'PAYROLL', 'STAFF_PAYMENT', 'STAFF_RETURN', 'REFUND'));

alter function app.accounting_sources(uuid) rename to accounting_payroll_sources;
create function app.accounting_sources(p_org uuid)
returns table (facility_id uuid, source_type text, source_id uuid, source_event text, operation_date date, reference text, amount bigint,
               needs_account boolean, rank int)
language sql
stable
set search_path = ''
as $$
  select * from app.accounting_payroll_sources(p_org)
  union all
  select r.facility_id, 'REFUND', r.id, 'POST', d.on_date, r.refund_number::text, r.amount::bigint, false, 15
  from public.accounting_settings s
  join public.organizations o on o.id = s.organization_id
  join public.refunds r on r.organization_id = s.organization_id and r.status = 'PAID'
  join public.cash_sessions c on c.id = r.cash_session_id and c.status = 'VALIDATED'
  cross join lateral (select (r.paid_at at time zone o.timezone)::date as on_date) d
  where s.organization_id = p_org and d.on_date >= s.start_date
    and not exists (select 1 from public.accounting_entries e where e.source_type = 'REFUND' and e.source_id = r.id and e.source_event = 'POST')
$$;
revoke all on function app.accounting_sources(uuid) from public, anon, authenticated, service_role;

alter function app.post_source(uuid, text, uuid, text, date, jsonb) rename to post_payroll_source;
create function app.post_source(p_org uuid, p_type text, p_id uuid, p_event text, p_operation_date date, p_charges jsonb)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_date     date := app.accounting_open_date(p_org, p_operation_date);
  v_refund   public.refunds;
  v_treasury uuid;
begin
  if p_event <> 'POST' or p_type <> 'REFUND' then
    return app.post_payroll_source(p_org, p_type, p_id, p_event, p_operation_date, p_charges);
  end if;
  if v_date is null then
    raise exception 'Aucun mois n''est ouvert pour une opération du %.', to_char(p_operation_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  select r.* into v_refund from public.refunds r where r.id = p_id for share;
  select app.mapped_account(p_org, 'PAYMENT_' || m.code) into v_treasury from public.payment_methods m where m.id = v_refund.payment_method_id;
  return app.insert_entry(p_org, v_refund.facility_id,
    (select case left(a.account_number, 2) when '57' then 'CA' when '55' then 'MM' else 'BQ' end from public.accounting_accounts a where a.id = v_treasury),
    v_date, p_operation_date, v_refund.refund_number, 'Remboursement ' || v_refund.refund_number,
    jsonb_build_array(
      jsonb_build_object('account_id', app.mapped_account(p_org, 'PATIENTS'), 'auxiliary_id', v_refund.patient_id, 'debit', v_refund.amount),
      jsonb_build_object('account_id', v_treasury, 'credit', v_refund.amount)),
    'AUTO', 'POSTED', p_type, p_id, p_event, null, null, null);
end;
$$;
revoke all on function app.post_source(uuid, text, uuid, text, date, jsonb) from public, anon, authenticated, service_role;
