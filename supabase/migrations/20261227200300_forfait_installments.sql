-- =============================================================================
-- Forfait payé en plusieurs fois (bloc et accouchement), avance à l'admission en maternité,
-- et dispense « intervention interrompue ».
-- Les autres factures (consultation, examens, séjours) se règlent toujours en une fois.
-- =============================================================================
-- Avance versée avant la naissance : le mode d'accouchement, donc le forfait, n'est pas encore connu.
alter table public.payments add column advance_delivery_id uuid;
alter table public.payments add constraint payments_advance_delivery foreign key (advance_delivery_id, facility_id, organization_id) references public.deliveries (id, facility_id, organization_id);
-- Un identifiant par saisie : un envoi répété après une coupure rend le paiement déjà enregistré.
alter table public.payments add column request_id uuid;
create unique index payments_request_unique on public.payments (organization_id, request_id) where request_id is not null;
create index payments_advance_idx on public.payments (advance_delivery_id) where advance_delivery_id is not null;
comment on column public.payments.advance_delivery_id is 'Avance sur le forfait d''accouchement, versée avant la naissance ; elle sert à payer la facture dès qu''elle est établie.';

-- Une intervention interrompue : seul motif de dispense qui dépend de l'acte.
alter table public.invoice_waivers drop constraint invoice_waivers_reason_type_check;
alter table public.invoice_waivers add constraint invoice_waivers_reason_type_check check (reason_type in ('EMERGENCY', 'INDIGENT', 'ABORTED_SURGERY'));

create or replace function app.check_waiver_reason(p_reason_type text, p_surgery_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_reason_type is null or p_reason_type not in ('EMERGENCY', 'INDIGENT', 'ABORTED_SURGERY') then
    raise exception 'Choisissez le motif de la dispense (urgence ou patient sans ressources).' using errcode = '22023';
  end if;
  if p_reason_type = 'ABORTED_SURGERY'
     and not exists (select 1 from public.surgeries s where s.id = p_surgery_id and s.aborted_reason is not null) then
    raise exception 'Ce motif est réservé au forfait d''une intervention interrompue.' using errcode = '22023';
  end if;
end;
$$;

-- Ce qui reste d'une avance : ni déjà affecté à une facture, ni rendu ou à rendre au patient.
create or replace function app.advance_available(p_payment_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select case when p.status = 'COMPLETED' and p.advance_delivery_id is not null then
    (p.amount - coalesce((select sum(a.amount) from public.payment_allocations a where a.payment_id = p.id), 0)
              - coalesce((select sum(r.amount) from public.refunds r where r.payment_id = p.id and r.status <> 'CANCELLED'), 0))::integer
    else 0 end
  from public.payments p where p.id = p_payment_id
$$;

-- La césarienne de cet accouchement : liée, ou en cours pendant l'admission (pas celle d'une grossesse passée).
create or replace function app.is_delivery_caesarean(p_surgery_id uuid, p_delivery_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.surgeries s join public.surgical_procedures sp on sp.id = s.procedure_id and sp.is_caesarean
                 join public.deliveries d on d.id = p_delivery_id and d.patient_id = s.patient_id and d.facility_id = s.facility_id
                 where s.id = p_surgery_id and s.status <> 'CANCELLED'
                   and (d.surgery_id = s.id or (d.surgery_id is null and d.status = 'IN_LABOR' and coalesce(s.patient_out_room_at, s.closed_at, now()) >= d.admitted_at)))
$$;

-- Forfait de césarienne déjà facturé alors que la naissance n'est pas encore notée : une avance n'y serait plus déduite.
create or replace function app.caesarean_billed(p_delivery_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.deliveries d join public.invoices i on i.patient_id = d.patient_id and i.facility_id = d.facility_id and i.status <> 'CANCELLED' and i.surgery_id is not null
                 where d.id = p_delivery_id and app.is_delivery_caesarean(i.surgery_id, d.id))
$$;

-- Le paiement déjà enregistré pour cette saisie ; refus si elle a changé depuis.
create or replace function app.replayed_payment(p_org uuid, p_request_id uuid, p_amount integer, p_method_id uuid)
returns public.payments
language plpgsql
stable
set search_path = ''
as $$
declare
  v_payment public.payments;
begin
  if p_request_id is null then
    return null;
  end if;
  select p.* into v_payment from public.payments p where p.organization_id = p_org and p.request_id = p_request_id;
  if not found then
    return null;
  end if;
  if v_payment.received_by <> auth.uid() or v_payment.status <> 'COMPLETED' or v_payment.payment_method_id <> p_method_id
     or v_payment.amount <> coalesce(p_amount, v_payment.amount) then
    raise exception 'Un encaissement de % FCFA est déjà enregistré pour cette saisie (%). Revenez à la caisse et vérifiez avant de recommencer.',
      app.fcfa(v_payment.amount), v_payment.payment_number using errcode = '22023';
  end if;
  return v_payment;
end;
$$;

-- Avances utilisables pour un forfait : celles de l'accouchement, ou de la patiente quand il finit en césarienne.
create or replace function app.forfait_advances(p_surgery_id uuid, p_delivery_id uuid)
returns table (payment_id uuid, available integer)
language sql
stable
set search_path = ''
as $$
  select p.id, app.advance_available(p.id)
  from public.payments p join public.deliveries d on d.id = p.advance_delivery_id
  where app.advance_available(p.id) > 0
    and case when p_delivery_id is not null then d.id = p_delivery_id
             else app.is_delivery_caesarean(p_surgery_id, d.id) end
  order by p.paid_at, p.id
$$;

-- Les avances paient la facture qui vient d'être établie ; rend le reste à payer.
create or replace function app.apply_advances(p_invoice_id uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_balance integer := app.invoice_balance_due(p_invoice_id);
  v_use     integer;
  r         record;
begin
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id;
  perform 1 from public.payments p where p.id in (select x.payment_id from app.forfait_advances(v_invoice.surgery_id, v_invoice.delivery_id) x) order by p.id for update;
  for r in select * from app.forfait_advances(v_invoice.surgery_id, v_invoice.delivery_id) loop
    exit when v_balance <= 0;
    v_use := least(r.available, v_balance);
    insert into public.payment_allocations (organization_id, facility_id, payment_id, invoice_id, amount)
    values (v_invoice.organization_id, v_invoice.facility_id, r.payment_id, p_invoice_id, v_use);
    v_balance := v_balance - v_use;
  end loop;
  return v_balance;
end;
$$;

-- Mode de paiement, référence et montant remis d'un encaissement : mêmes contrôles partout.
create or replace function app.check_payment_input(p_org uuid, p_method_id uuid, p_reference text, p_amount integer, p_amount_received integer)
returns public.payment_methods
language plpgsql
stable
set search_path = ''
as $$
declare
  v_method public.payment_methods;
  v_used   text;
begin
  select m.* into v_method from public.payment_methods m where m.id = p_method_id and m.organization_id = p_org;
  if v_method.id is null or not v_method.is_active then
    raise exception 'Choisissez un mode de paiement valide.' using errcode = '22023';
  end if;
  if v_method.requires_reference and p_reference is null then
    raise exception 'Saisissez la référence de la transaction (%).', v_method.name using errcode = '22023';
  end if;
  if length(coalesce(p_reference, '')) > 100 then
    raise exception 'La référence ne doit pas dépasser 100 caractères.' using errcode = '22023';
  end if;
  select p.payment_number into v_used from public.payments p
  where p.organization_id = p_org and p.payment_method_id = v_method.id and p.status = 'COMPLETED' and upper(p.reference) = upper(p_reference);
  if found then
    raise exception 'Cette référence a déjà été utilisée (%).', v_used using errcode = '22023';
  end if;
  if v_method.method_type <> 'CASH' and p_amount_received is not null then
    raise exception 'Le montant remis ne se saisit que pour les espèces.' using errcode = '22023';
  end if;
  if v_method.method_type = 'CASH' and (p_amount_received is null or p_amount_received < p_amount) then
    raise exception 'Le montant remis doit couvrir la somme encaissée (% FCFA).', p_amount using errcode = '22023';
  end if;
  if p_amount_received > 1000000000 then
    raise exception 'Montant remis invalide.' using errcode = '22023';
  end if;
  return v_method;
end;
$$;
revoke all on function app.check_waiver_reason(text, uuid), app.advance_available(uuid), app.forfait_advances(uuid, uuid), app.apply_advances(uuid),
  app.is_delivery_caesarean(uuid, uuid), app.caesarean_billed(uuid), app.replayed_payment(uuid, uuid, integer, uuid),
  app.check_payment_input(uuid, uuid, text, integer, integer) from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- pay_invoice_balance : tout le reste, ou une partie pour un forfait
-- -----------------------------------------------------------------------------
drop function public.pay_invoice_balance(uuid, uuid, integer, text, uuid);

create function public.pay_invoice_balance(
  p_invoice_id         uuid,
  p_payment_method_id  uuid,
  p_amount_received    integer default null,
  p_reference          text    default null,
  p_complete_ticket_id uuid    default null,
  p_installment        integer default null,
  p_expected_balance   integer default null,
  p_request_id         uuid    default null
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
  v_amount    integer;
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
  v_payment := app.replayed_payment(v_org, p_request_id, p_installment, p_payment_method_id);
  if v_payment.id is not null and exists (select 1 from public.payment_allocations a where a.payment_id = v_payment.id and a.invoice_id = p_invoice_id) then
    return jsonb_build_object(
      'invoice_id', v_invoice.id, 'invoice_number', v_invoice.invoice_number, 'status', v_invoice.status,
      'payment_id', v_payment.id, 'payment_number', v_payment.payment_number, 'amount', v_payment.amount,
      'amount_received', v_payment.amount_received, 'change_given', v_payment.change_given,
      'balance_due', app.invoice_balance_due(v_invoice.id));
  end if;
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

  -- Le caissier a annoncé la somme affichée : elle doit être encore la bonne.
  if p_expected_balance <> v_balance or (p_installment is not null and p_expected_balance is null) then
    raise exception 'Le reste à payer a changé (% FCFA) : un versement vient peut-être d''être enregistré. Vérifiez avant d''encaisser.', v_balance using errcode = '40001';
  end if;
  v_amount := v_balance;
  if p_installment is not null then
    if v_invoice.surgery_id is null and v_invoice.delivery_id is null then
      raise exception 'Seul un forfait (bloc ou accouchement) se paie en plusieurs fois.' using errcode = '22023';
    end if;
    if p_installment not between 1 and v_balance then
      raise exception 'Le versement doit être entre 1 et % FCFA.', v_balance using errcode = '22023';
    end if;
    v_amount := p_installment;
  end if;
  v_method := app.check_payment_input(v_org, p_payment_method_id, v_reference, v_amount, p_amount_received);

  insert into public.payments (organization_id, facility_id, patient_id, cash_session_id, payment_method_id,
                               amount, amount_received, reference, received_by, request_id)
  values (v_org, v_invoice.facility_id, v_invoice.patient_id, v_session.id, v_method.id,
          v_amount, p_amount_received, v_reference, auth.uid(), p_request_id)
  returning * into v_payment;
  insert into public.payment_allocations (organization_id, facility_id, payment_id, invoice_id, amount)
  values (v_org, v_invoice.facility_id, v_payment.id, v_invoice.id, v_amount);
  if v_amount = v_balance then
    update public.invoices set status = 'PAID' where id = v_invoice.id returning * into v_invoice;
    perform app.emit_event('invoice.paid', 'invoice', v_invoice.id, v_invoice.facility_id,
                           jsonb_build_object('encounter_id', v_invoice.encounter_id, 'payment_id', v_payment.id));
  else
    perform app.emit_event('invoice.installment_paid', 'invoice', v_invoice.id, v_invoice.facility_id, jsonb_build_object('payment_id', v_payment.id));
  end if;
  if p_complete_ticket_id is not null then
    perform public.complete_ticket(p_complete_ticket_id);
  end if;
  return jsonb_build_object(
    'invoice_id', v_invoice.id, 'invoice_number', v_invoice.invoice_number, 'status', v_invoice.status,
    'payment_id', v_payment.id, 'payment_number', v_payment.payment_number, 'amount', v_payment.amount,
    'amount_received', v_payment.amount_received, 'change_given', v_payment.change_given,
    'balance_due', v_balance - v_amount);
exception when unique_violation then
  raise exception 'Cette référence vient d''être utilisée par un autre encaissement.' using errcode = '22023';
end;
$$;

comment on function public.pay_invoice_balance is 'Encaisse le reste à payer d''une facture ; un forfait peut se payer en plusieurs versements (p_installment).';
revoke all on function public.pay_invoice_balance(uuid, uuid, integer, text, uuid, integer, integer, uuid) from public, anon;
grant execute on function public.pay_invoice_balance(uuid, uuid, integer, text, uuid, integer, integer, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- bill_forfait : établit la facture du forfait, y met les avances, puis encaisse un premier versement (ou rien)
-- -----------------------------------------------------------------------------
create or replace function public.bill_forfait(
  p_surgery_id        uuid,
  p_delivery_id       uuid,
  p_expected_total    integer,
  p_expected_patient_amount integer,
  p_expected_advance  integer,
  p_request_id        uuid,
  p_payment_method_id uuid    default null,
  p_installment       integer default null,
  p_amount_received   integer default null,
  p_reference         text    default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_surgery  public.surgeries;
  v_delivery public.deliveries;
  v_session  public.cash_sessions;
  v_invoice  public.invoices;
  v_service  public.service_catalog;
  v_item     jsonb;
  v_items    jsonb;
  v_patient  uuid;
  v_facility uuid;
  v_org      uuid := app.current_organization_id();
  v_advance  integer;
  v_balance  integer;
  v_paid     jsonb := '{}'::jsonb;
begin
  if num_nonnulls(p_surgery_id, p_delivery_id) <> 1 or p_request_id is null then
    raise exception 'Choisissez l''intervention ou l''accouchement à facturer.' using errcode = '22023';
  end if;
  if p_surgery_id is not null then
    v_surgery := app.lock_surgery_for_billing(p_surgery_id, p_request_id);
    v_items := app.surgery_forfait_items(v_surgery);
    v_patient := v_surgery.patient_id;
    v_facility := v_surgery.facility_id;
  else
    v_delivery := app.lock_delivery_for_billing(p_delivery_id, p_request_id);
    v_items := app.delivery_forfait_items(v_delivery);
    v_patient := v_delivery.patient_id;
    v_facility := v_delivery.facility_id;
  end if;
  if not app.has_permission('payment.create', v_facility) then
    raise exception 'Vous n''avez pas le droit d''encaisser dans cet établissement.' using errcode = '42501';
  end if;
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = v_facility for update;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : même facture, rien de plus.
  select i.* into v_invoice from public.invoices i where i.organization_id = v_org and i.request_id = p_request_id;
  if found then
    if v_invoice.issued_by <> auth.uid() then
      raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
    end if;
    return jsonb_build_object('invoice_id', v_invoice.id, 'invoice_number', v_invoice.invoice_number, 'status', v_invoice.status,
                              'balance_due', app.invoice_balance_due(v_invoice.id));
  end if;
  if v_session.id is null then
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;

  perform set_config('sigap.billing_surgery_id', coalesce(p_surgery_id::text, ''), true);
  perform set_config('sigap.billing_delivery_id', coalesce(p_delivery_id::text, ''), true);
  insert into public.invoices (organization_id, facility_id, patient_id, cash_session_id, invoice_date, issued_by, request_id)
  values (v_org, v_facility, v_patient, v_session.id, app.org_today(v_org), auth.uid(), p_request_id)
  returning * into v_invoice;
  perform set_config('sigap.billing_surgery_id', '', true);
  perform set_config('sigap.billing_delivery_id', '', true);
  -- Les prix (tarif assuré ou non, parts) sont posés sur chaque ligne par la base, comme pour toute facture.
  for v_item in select value from jsonb_array_elements(v_items) loop
    select c.* into v_service from public.service_catalog c where c.id = (v_item ->> 'service_id')::uuid;
    insert into public.invoice_items (organization_id, facility_id, invoice_id, service_id, line_number, description, quantity, unit_price, tax_rate)
    values (v_org, v_facility, v_invoice.id, v_service.id, (select count(*) + 1 from public.invoice_items x where x.invoice_id = v_invoice.id),
            v_service.name, (v_item ->> 'quantity')::integer, v_service.unit_price, v_service.tax_rate);
  end loop;
  update public.invoices i
  set subtotal = t.subtotal, tax_amount = t.tax, total_amount = t.subtotal + t.tax
  from (select coalesce(sum(line_subtotal), 0)::integer as subtotal, coalesce(sum(tax_amount), 0)::integer as tax
        from public.invoice_items where invoice_id = v_invoice.id) t
  where i.id = v_invoice.id returning i.* into v_invoice;
  if v_invoice.total_amount = 0 or v_invoice.patient_amount = 0 then
    raise exception 'Le patient n''a rien à payer sur ce forfait : encaissez-le normalement.' using errcode = '22023';
  end if;
  if p_expected_total is distinct from v_invoice.total_amount or p_expected_patient_amount is distinct from v_invoice.patient_amount then
    raise exception 'Le prix a changé depuis l''affichage : le patient doit % FCFA. Vérifiez avant d''encaisser.', v_invoice.patient_amount using errcode = '40001';
  end if;

  v_balance := app.apply_advances(v_invoice.id);
  v_advance := v_invoice.patient_amount - v_balance;
  if coalesce(p_expected_advance, 0) <> v_advance then
    raise exception 'L''avance déjà versée est de % FCFA : vérifiez le reste à payer.', v_advance using errcode = '40001';
  end if;
  if v_balance = 0 then
    if coalesce(p_installment, 0) <> 0 then
      raise exception 'L''avance couvre tout le forfait : il n''y a rien à encaisser.' using errcode = '22023';
    end if;
    update public.invoices set status = 'PAID' where id = v_invoice.id;
    perform app.emit_event('invoice.paid', 'invoice', v_invoice.id, v_facility);
  elsif coalesce(p_installment, 0) <> 0 then
    v_paid := public.pay_invoice_balance(v_invoice.id, p_payment_method_id, p_amount_received, p_reference, null, p_installment, v_balance);
  elsif v_advance = 0 then
    raise exception 'Indiquez le premier versement.' using errcode = '22023';
  end if;
  return jsonb_build_object('invoice_id', v_invoice.id, 'invoice_number', v_invoice.invoice_number,
                            'status', (select i.status from public.invoices i where i.id = v_invoice.id), 'balance_due', app.invoice_balance_due(v_invoice.id),
                            'payment_number', v_paid ->> 'payment_number', 'change_given', (v_paid ->> 'change_given')::integer);
exception when unique_violation then
  raise exception 'Cette référence ou cette demande vient d''être utilisée par un autre encaissement.' using errcode = '22023';
end;
$$;
comment on function public.bill_forfait is 'Facture un forfait (bloc ou accouchement) payé en plusieurs fois : avances déjà versées, puis premier versement.';

-- -----------------------------------------------------------------------------
-- Avance à l'admission en maternité
-- -----------------------------------------------------------------------------
-- Le plafond est la part de la patiente sur le forfait le moins cher : une avance n'a normalement pas à être rendue.
create or replace function app.delivery_advance_limit(p_delivery public.deliveries)
returns integer
language sql
stable
set search_path = ''
as $$
  select min(x.line_total - x.insurer_amount)::integer
  from public.delivery_forfaits f join public.service_catalog c on c.id = f.service_catalog_id and c.is_active
  cross join lateral app.price_line(app.applicable_patient_insurance(p_delivery.patient_id, app.org_today(p_delivery.organization_id)), c.id, 1) x
  -- Le supplément par enfant en plus n'est pas un forfait.
  where f.organization_id = p_delivery.organization_id and f.delivery_mode <> 'EXTRA_BABY'
$$;
revoke all on function app.delivery_advance_limit(public.deliveries) from public, anon, authenticated, service_role;

create or replace function public.take_delivery_advance(
  p_delivery_id       uuid,
  p_payment_method_id uuid,
  p_amount            integer,
  p_expected_paid     integer,
  p_amount_received   integer default null,
  p_reference         text    default null,
  p_request_id        uuid    default null
)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.deliveries;
  v_session   public.cash_sessions;
  v_method    public.payment_methods;
  v_payment   public.payments;
  v_reference text := app.clean_text(p_reference);
  v_paid      integer;
  v_limit     integer;
begin
  select d.* into v_row from public.deliveries d where d.id = p_delivery_id and d.organization_id = app.current_organization_id();
  if auth.uid() is null or v_row.id is null or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cet accouchement est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('billing.create', v_row.facility_id) or not app.has_permission('payment.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''encaisser dans cet établissement.' using errcode = '42501';
  end if;
  -- Ordre de verrouillage : accouchement, puis session (comme la facturation du forfait).
  select d.* into v_row from public.deliveries d where d.id = p_delivery_id for no key update;
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = v_row.facility_id for update;
  if v_session.id is null then
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;
  v_payment := app.replayed_payment(v_row.organization_id, p_request_id, p_amount, p_payment_method_id);
  if v_payment.id is not null and v_payment.advance_delivery_id = p_delivery_id then
    return v_payment;
  end if;
  if app.caesarean_billed(p_delivery_id) then
    raise exception 'Le forfait de la césarienne est déjà facturé : encaissez le versement dans « Forfaits payés en partie », pas comme une avance.' using errcode = '22023';
  end if;
  if v_row.status <> 'IN_LABOR' then
    raise exception 'La naissance est enregistrée ou l''admission est terminée : facturez le forfait au lieu d''une avance.' using errcode = '22023';
  end if;
  select coalesce(sum(app.advance_available(p.id)), 0)::integer into v_paid from public.payments p where p.advance_delivery_id = p_delivery_id;
  -- Un envoi répété n'encaisse pas deux fois.
  if p_expected_paid is distinct from v_paid then
    raise exception 'Une avance vient d''être enregistrée : % FCFA déjà versés. Vérifiez avant d''encaisser.', v_paid using errcode = '40001';
  end if;
  v_limit := app.delivery_advance_limit(v_row);
  if v_limit is null then
    raise exception 'Les forfaits d''accouchement n''ont pas de prix au catalogue : prévenez le directeur financier.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > v_limit - v_paid then
    raise exception 'L''avance peut aller jusqu''à % FCFA pour cette patiente.', greatest(v_limit - v_paid, 0) using errcode = '22023';
  end if;
  v_method := app.check_payment_input(v_row.organization_id, p_payment_method_id, v_reference, p_amount, p_amount_received);

  insert into public.payments (organization_id, facility_id, patient_id, cash_session_id, payment_method_id, amount, amount_received, reference, received_by, advance_delivery_id, request_id)
  values (v_row.organization_id, v_row.facility_id, v_row.patient_id, v_session.id, v_method.id, p_amount, p_amount_received, v_reference, auth.uid(), p_delivery_id, p_request_id)
  returning * into v_payment;
  perform app.emit_event('delivery.advance_paid', 'delivery', p_delivery_id, v_row.facility_id, jsonb_build_object('payment_id', v_payment.id));
  return v_payment;
exception when unique_violation then
  raise exception 'Cette référence vient d''être utilisée par un autre encaissement.' using errcode = '22023';
end;
$$;
comment on function public.take_delivery_advance is 'Avance sur le forfait d''accouchement, avant la naissance (billing.create et payment.create).';

-- Accouchements en cours (avance possible), et avances qui n'ont pas encore servi.
create or replace function public.delivery_advances(p_facility_id uuid)
returns table (delivery_id uuid, delivery_number text, status text, patient_id uuid, patient_name text, patient_number text, admitted_at timestamptz,
               advance_paid integer, advance_limit integer, payments jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('payment.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir les avances.' using errcode = '42501';
  end if;
  return query
  select d.id, d.delivery_number::text, d.status::text, d.patient_id, pa.last_name || ' ' || pa.first_name, pa.patient_number::text, d.admitted_at,
         coalesce(x.paid, 0)::integer, app.delivery_advance_limit(d), coalesce(x.list, '[]'::jsonb)
  from public.deliveries d join public.patients pa on pa.id = d.patient_id
  left join lateral (
    select sum(app.advance_available(p.id)) as paid,
           jsonb_agg(jsonb_build_object('id', p.id, 'payment_number', p.payment_number, 'available', app.advance_available(p.id), 'paid_at', p.paid_at, 'received_by', p.received_by) order by p.paid_at)
             filter (where app.advance_available(p.id) > 0) as list
    from public.payments p where p.advance_delivery_id = d.id) x on true
  where d.facility_id = p_facility_id and (x.paid > 0 or (d.status = 'IN_LABOR' and not app.caesarean_billed(d.id)))
  order by d.admitted_at, d.delivery_number;
end;
$$;
comment on function public.delivery_advances is 'Accouchements en cours et avances pas encore utilisées (payment.view).';

-- Forfaits commencés à payer : ce qu'il reste à encaisser.
create or replace function public.forfaits_to_complete(p_facility_id uuid)
returns table (invoice_id uuid, invoice_number text, invoice_date date, patient_id uuid, patient_name text, patient_number text, service_name text,
               patient_amount integer, balance_due integer, surgery_cancelled boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('payment.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''encaisser dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select i.id, i.invoice_number::text, i.invoice_date, i.patient_id, pa.last_name || ' ' || pa.first_name, pa.patient_number::text,
         (select string_agg(l.description, ', ' order by l.line_number) from public.invoice_items l where l.invoice_id = i.id), i.patient_amount, app.invoice_balance_due(i.id),
         -- Rien à encaisser : le directeur financier doit faire rendre ce qui est versé.
         coalesce(s.status = 'CANCELLED', false)
  from public.invoices i join public.patients pa on pa.id = i.patient_id left join public.surgeries s on s.id = i.surgery_id
  where i.facility_id = p_facility_id and i.status = 'ISSUED' and num_nonnulls(i.surgery_id, i.delivery_id) > 0
    and exists (select 1 from public.payment_allocations a where a.invoice_id = i.id and a.status = 'ACTIVE')
    and not exists (select 1 from public.refunds r where r.invoice_id = i.id and r.status = 'ORDERED')
  order by i.invoice_date, i.invoice_number;
end;
$$;
comment on function public.forfaits_to_complete is 'Forfaits payés en partie : reste à encaisser (payment.create).';

-- Une avance qui n'a pas servi (départ sans accouchement, forfait moins cher) : rendue sur ordre du directeur financier.
create or replace function public.order_advance_refund(p_payment_id uuid, p_reason text)
returns public.refunds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_refund  public.refunds;
  v_reason  text;
  v_amount  integer;
begin
  select p.* into v_payment from public.payments p
  where p.id = p_payment_id and p.organization_id = app.current_organization_id() and p.advance_delivery_id is not null;
  if auth.uid() is null or v_payment.id is null then
    raise exception 'Cette avance est introuvable.' using errcode = 'P0002';
  end if;
  if v_payment.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.cancel', v_payment.facility_id) or not app.has_permission('payment.cancel', v_payment.facility_id) then
    raise exception 'Vous n''avez pas le droit d''ordonner un remboursement.' using errcode = '42501';
  end if;
  v_reason := app.require_reason(p_reason);
  if v_payment.received_by = auth.uid() then
    raise exception 'Vous ne pouvez pas faire rembourser un paiement que vous avez encaissé vous-même.' using errcode = '42501';
  end if;
  select p.* into v_payment from public.payments p where p.id = p_payment_id for update;
  v_amount := app.advance_available(p_payment_id);
  if v_amount <= 0 then
    raise exception 'Cette avance est déjà utilisée ou rendue.' using errcode = '22023';
  end if;
  insert into public.refunds (organization_id, facility_id, patient_id, payment_id, amount, reason, ordered_by)
  values (v_payment.organization_id, v_payment.facility_id, v_payment.patient_id, p_payment_id, v_amount, v_reason, auth.uid())
  returning * into v_refund;
  perform app.emit_event('refund.ordered', 'refund', v_refund.id, v_refund.facility_id, jsonb_build_object('payment_id', p_payment_id));
  return v_refund;
end;
$$;
comment on function public.order_advance_refund is 'Le directeur financier fait rendre une avance qui n''a pas servi (billing.cancel et payment.cancel).';

-- Directeur financier : interventions annulées mais payées, en tout ou en partie. L'argent est à rendre.
create or replace function public.refunds_to_order(p_facility_id uuid)
returns table (invoice_id uuid, invoice_number text, surgery_number text, patient_name text, patient_number text, paid integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('payment.cancel', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''ordonner un remboursement.' using errcode = '42501';
  end if;
  return query
  select i.id, i.invoice_number::text, s.surgery_number::text, pa.last_name || ' ' || pa.first_name, pa.patient_number::text, x.paid
  from public.invoices i join public.surgeries s on s.id = i.surgery_id and s.status = 'CANCELLED' join public.patients pa on pa.id = i.patient_id
  cross join lateral (select sum(a.amount)::integer as paid from public.payment_allocations a where a.invoice_id = i.id and a.status = 'ACTIVE') x
  where i.facility_id = p_facility_id and i.status <> 'CANCELLED' and x.paid > 0
    and not exists (select 1 from public.refunds r where r.invoice_id = i.id and r.status = 'ORDERED')
  order by i.issued_at;
end;
$$;
comment on function public.refunds_to_order is 'Forfaits payés d''une intervention annulée, à faire rembourser (payment.cancel).';

create or replace function app.dash_refunds_to_order(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_task('refunds_to_order',
    (select count(*) from public.refunds_to_order(p_facility_id))
    -- Avances d'une admission terminée sans accouchement ici.
    + (select count(*) from public.payments p join public.deliveries d on d.id = p.advance_delivery_id and d.status = 'CANCELLED'
       where p.facility_id = p_facility_id and app.advance_available(p.id) > 0))
$$;

-- Décès maternel : la caisse voit avec la direction avant de solliciter la famille, quelle que soit la facture.
create or replace function public.is_maternal_death(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.patients p join public.deliveries d on d.patient_id = p.id and d.status <> 'CANCELLED'
    left join public.surgeries s on s.id = d.surgery_id
    where p.id = p_patient_id and p.status = 'DECEASED' and p.organization_id = app.current_organization_id()
      and d.facility_id in (select app.current_facility_ids()) and app.has_permission('billing.view', d.facility_id)
      -- Décédée pendant l'admission : sortie « décédée », au bloc, ou admission restée ouverte.
      and (d.discharge_destination = 'DECEASED' or s.outcome_destination = 'DECEASED' or d.discharged_at is null))
$$;
comment on function public.is_maternal_death is 'La patiente est décédée pendant son admission en maternité (billing.view).';
revoke all on function app.dash_refunds_to_order(uuid) from public, anon, authenticated, service_role;
revoke all on function public.refunds_to_order(uuid), public.is_maternal_death(uuid) from public, anon;
grant execute on function public.refunds_to_order(uuid), public.is_maternal_death(uuid) to authenticated;

-- Avance déjà versée qui sera déduite de ce forfait (écran de facturation).
create or replace function public.forfait_advance(p_surgery_id uuid default null, p_delivery_id uuid default null)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_facility uuid;
begin
  select x.facility_id into v_facility from (
    select s.facility_id from public.surgeries s where s.id = p_surgery_id and s.organization_id = app.current_organization_id()
    union all
    select d.facility_id from public.deliveries d where p_surgery_id is null and d.id = p_delivery_id and d.organization_id = app.current_organization_id()) x;
  if auth.uid() is null or v_facility is null or v_facility not in (select app.current_facility_ids()) or not app.has_permission('billing.create', v_facility) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return coalesce((select sum(x.available) from app.forfait_advances(p_surgery_id, p_delivery_id) x), 0)::integer;
end;
$$;
comment on function public.forfait_advance is 'Avance déjà versée, à déduire du forfait d''une intervention ou d''un accouchement (billing.create).';
revoke all on function public.forfait_advance(uuid, uuid) from public, anon;
grant execute on function public.forfait_advance(uuid, uuid) to authenticated;

revoke all on function public.bill_forfait(uuid, uuid, integer, integer, integer, uuid, uuid, integer, integer, text),
  public.take_delivery_advance(uuid, uuid, integer, integer, integer, text, uuid), public.delivery_advances(uuid), public.forfaits_to_complete(uuid),
  public.order_advance_refund(uuid, text) from public, anon;
grant execute on function public.bill_forfait(uuid, uuid, integer, integer, integer, uuid, uuid, integer, integer, text),
  public.take_delivery_advance(uuid, uuid, integer, integer, integer, text, uuid), public.delivery_advances(uuid), public.forfaits_to_complete(uuid),
  public.order_advance_refund(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Encaissement en une fois et dispense : une avance déjà versée ne doit pas être oubliée
-- -----------------------------------------------------------------------------

create or replace function public.bill_surgery(
  p_surgery_id        uuid,
  p_payment_method_id uuid,
  p_amount_received   integer default null,
  p_reference         text    default null,
  p_expected_total    integer default null,
  p_request_id        uuid    default null,
  p_expected_patient_amount integer default null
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
  if exists (select 1 from app.forfait_advances(p_surgery_id, null))
     and not exists (select 1 from public.invoices i where i.organization_id = v_row.organization_id and i.request_id = p_request_id) then
    raise exception 'Une avance a déjà été versée pour ce forfait : rouvrez la facturation, elle sera déduite.' using errcode = '40001';
  end if;
  perform set_config('sigap.billing_surgery_id', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => app.surgery_forfait_items(v_row),
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_surgery_id', '', true);
  return v_result || jsonb_build_object('surgery_id', v_row.id);
end;
$$;


create or replace function public.request_surgery_waiver(
  p_surgery_id     uuid,
  p_reason_type    text,
  p_comment        text,
  p_expected_total integer default null,
  p_request_id     uuid    default null,
  p_expected_patient_amount integer default null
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
    p_request_id     => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_surgery_id', '', true);
  -- La dispense ne porte que sur ce que l'avance ne couvre pas.
  if app.apply_advances((v_result ->> 'invoice_id')::uuid) <= 0
     and exists (select 1 from public.invoice_waivers w where w.invoice_id = (v_result ->> 'invoice_id')::uuid and w.status = 'REQUESTED') then
    raise exception 'L''avance déjà versée couvre tout le forfait : aucune dispense à demander.' using errcode = '22023';
  end if;
  return v_result || jsonb_build_object('surgery_id', v_row.id);
end;
$$;


create or replace function public.bill_delivery(
  p_delivery_id       uuid,
  p_payment_method_id uuid,
  p_amount_received   integer default null,
  p_reference         text    default null,
  p_expected_total    integer default null,
  p_request_id        uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.deliveries;
  v_result jsonb;
begin
  v_row := app.lock_delivery_for_billing(p_delivery_id, p_request_id);
  if exists (select 1 from app.forfait_advances(null, p_delivery_id))
     and not exists (select 1 from public.invoices i where i.organization_id = v_row.organization_id and i.request_id = p_request_id) then
    raise exception 'Une avance a déjà été versée pour ce forfait : rouvrez la facturation, elle sera déduite.' using errcode = '40001';
  end if;
  perform set_config('sigap.billing_delivery_id', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => app.delivery_forfait_items(v_row),
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_delivery_id', '', true);
  return v_result || jsonb_build_object('delivery_id', v_row.id);
end;
$$;


create or replace function public.request_delivery_waiver(
  p_delivery_id    uuid,
  p_reason_type    text,
  p_comment        text,
  p_expected_total integer default null,
  p_request_id     uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.deliveries;
  v_result jsonb;
begin
  v_row := app.lock_delivery_for_billing(p_delivery_id, p_request_id);
  perform set_config('sigap.billing_delivery_id', v_row.id::text, true);
  v_result := public.request_invoice_waiver(
    p_patient_id     => v_row.patient_id,
    p_facility_id    => v_row.facility_id,
    p_items          => app.delivery_forfait_items(v_row),
    p_reason_type    => p_reason_type,
    p_comment        => p_comment,
    p_expected_total => p_expected_total,
    p_request_id     => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_delivery_id', '', true);
  -- La dispense ne porte que sur ce que l'avance ne couvre pas.
  if app.apply_advances((v_result ->> 'invoice_id')::uuid) <= 0
     and exists (select 1 from public.invoice_waivers w where w.invoice_id = (v_result ->> 'invoice_id')::uuid and w.status = 'REQUESTED') then
    raise exception 'L''avance déjà versée couvre tout le forfait : aucune dispense à demander.' using errcode = '22023';
  end if;
  return v_result || jsonb_build_object('delivery_id', v_row.id);
end;
$$;


create or replace function public.request_invoice_waiver(
  p_patient_id     uuid,
  p_facility_id    uuid,
  p_items          jsonb,
  p_reason_type    text,
  p_comment        text,
  p_encounter_id   uuid    default null,
  p_expected_total integer default null,
  p_request_id     uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_price        record;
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
  perform app.check_waiver_reason(p_reason_type, nullif(current_setting('sigap.billing_surgery_id', true), '')::uuid);
  if v_comment is null or length(v_comment) > 500 then
    raise exception 'Expliquez la situation du patient (500 caractères au plus).' using errcode = '22023';
  end if;
  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;

  -- Facture liée à un séjour, un forfait ou une demande d'examens : pas de venue.
  if v_encounter_id is null and not app.billing_without_encounter() then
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
    select * into v_price from app.price_line(v_invoice.patient_insurance_id, v_service.id, v_qty);
    v_total := v_total + v_price.line_total;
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
  if p_expected_patient_amount is not null and p_expected_patient_amount <> v_invoice.patient_amount then
    raise exception 'La part du patient a changé depuis l''affichage (carte ou taux modifiés) : vérifiez la nouvelle part (% FCFA).',
      v_invoice.patient_amount using errcode = '40001';
  end if;
  if v_invoice.patient_amount = 0 then
    raise exception 'La part du patient est nulle (prise en charge à 100 %%) : aucune dispense à demander.'
      using errcode = '22023';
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
  perform app.check_waiver_reason(p_reason_type, v_invoice.surgery_id);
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

-- La caisse voit qu'une intervention a été interrompue (redéfinie, sinon identique).
drop function public.surgeries_to_bill(uuid);
create function public.surgeries_to_bill(p_facility_id uuid)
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
  service_active   boolean,
  interrupted      boolean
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
         c.id, c.name, c.unit_price, c.tax_rate, c.is_active, s.aborted_reason is not null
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
revoke all on function public.surgeries_to_bill(uuid) from public, anon;
grant execute on function public.surgeries_to_bill(uuid) to authenticated;
