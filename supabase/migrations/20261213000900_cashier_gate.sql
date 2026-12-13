-- =============================================================================
-- Caisse : le passage au poste de caisse ne se termine qu'une fois la venue payée
-- (décision du 13/12/2026 : paiement complet avant le médecin). Les urgences peuvent
-- toujours être envoyées directement en consultation par l'accueil.
-- =============================================================================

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
  -- Décision du 13/12/2026 : le patient paie tout à la caisse avant de voir le médecin.
  -- Le passage à la caisse se termine donc par l'encaissement (create_invoice_and_pay).
  if exists (select 1 from public.queues q where q.id = v_ticket.queue_id and q.serve_permission = 'payment.create') then
    -- Verrou partagé : une annulation de facture simultanée attend la fin du passage.
    perform 1 from public.invoices i
    where i.encounter_id = v_ticket.encounter_id and i.status = 'PAID'
    limit 1
    for share;
    if not found then
      raise exception 'Ce patient n''a pas encore payé : utilisez « Facturer ».' using errcode = '22023';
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
-- open_encounter (redéfinie) : une venue NORMALE ne peut pas sauter la caisse.
-- -----------------------------------------------------------------------------
create or replace function public.open_encounter(
  p_patient_id     uuid,
  p_facility_id    uuid,
  p_reason         text default null,
  p_priority       text default 'NORMAL',
  p_first_queue_id uuid default null
)
returns public.encounters
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_patient   public.patients;
  v_queue     public.queues;
  v_today     date;
  v_daily     integer;
  v_encounter public.encounters;
  v_priority  text := upper(btrim(coalesce(p_priority, 'NORMAL')));
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('queue.manage', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''orienter des patients dans cet établissement.'
      using errcode = '42501';
  end if;
  if v_priority not in ('NORMAL', 'URGENT') then
    raise exception 'Priorité inconnue.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_reason, ''))) > 200 then
    raise exception 'Le motif ne doit pas dépasser 200 caractères.' using errcode = '22023';
  end if;

  -- Verrou sur le patient : deux clics simultanés ne créent pas deux venues.
  select p.* into v_patient
  from public.patients p
  where p.id = p_patient_id and p.organization_id = v_org
  for update;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.encounters e where e.patient_id = p_patient_id and e.status = 'OPEN') then
    raise exception 'Ce patient a déjà une venue en cours.' using errcode = '22023';
  end if;

  if p_first_queue_id is null then
    select q.* into v_queue from public.queues q
    where q.facility_id = p_facility_id and q.is_active
    order by q.step_order limit 1;
  else
    select q.* into v_queue from public.queues q
    where q.id = p_first_queue_id and q.facility_id = p_facility_id and q.is_active;
  end if;
  if v_queue.id is null then
    raise exception 'Aucune file d''attente active pour cet établissement.' using errcode = '22023';
  end if;
  -- Paiement avant le médecin : seule une urgence peut être envoyée au-delà de la caisse.
  if v_priority <> 'URGENT' and exists (
       select 1 from public.queues q
       where q.facility_id = p_facility_id and q.is_active and q.serve_permission = 'payment.create'
         and q.step_order < v_queue.step_order) then
    raise exception 'Seule une urgence peut être envoyée directement après la caisse.' using errcode = '22023';
  end if;

  -- Numéro du jour : verrou par établissement et par jour, puis le suivant.
  v_today := app.org_today(v_org);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('encounter_daily:' || p_facility_id::text || ':' || v_today::text, 0));
  select coalesce(max(e.daily_number), 0) + 1 into v_daily
  from public.encounters e
  where e.facility_id = p_facility_id and e.arrival_date = v_today;

  insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number, reason, priority)
  values (v_org, p_facility_id, p_patient_id, v_today, v_daily, app.clean_text(p_reason), v_priority)
  returning * into v_encounter;

  insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority)
  values (v_org, p_facility_id, v_encounter.id, p_patient_id, v_queue.id, v_priority);

  perform app.emit_event('encounter.opened', 'encounter', v_encounter.id, p_facility_id,
                         jsonb_build_object('queue_code', v_queue.code, 'priority', v_priority));
  return v_encounter;
end;
$$;

-- -----------------------------------------------------------------------------
-- requeue_ticket (redéfinie) : un patient en cours peut aussi être remis en attente
-- (à la caisse : il n'a pas l'argent sur lui), sans être compté absent.
-- -----------------------------------------------------------------------------
create or replace function public.requeue_ticket(p_ticket_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.queue_tickets := app.lock_ticket_for_service(p_ticket_id);
begin
  if v_ticket.status not in ('CALLED', 'IN_SERVICE') then
    raise exception 'Seul un patient appelé ou en cours peut être remis en attente.' using errcode = '22023';
  end if;
  -- Absent à l'appel (CALLED) : compté comme absence. En cours (IN_SERVICE) : le patient
  -- s'éloigne un moment (chercher de l'argent…), sans être compté absent.
  update public.queue_tickets
  set status = 'WAITING', requeued_at = clock_timestamp(),
      no_show_count = no_show_count + case when v_ticket.status = 'CALLED' then 1 else 0 end,
      called_at = null, called_by = null, started_at = null
  where id = v_ticket.id
  returning * into v_ticket;
  return v_ticket;
end;
$$;
comment on function public.requeue_ticket is 'Remet un patient appelé (absent) ou en cours en fin de file.';

-- -----------------------------------------------------------------------------
-- create_invoice_and_pay (redéfinie) : depuis la file, refuse de facturer une seconde
-- fois une venue déjà payée.
-- -----------------------------------------------------------------------------
create or replace function public.create_invoice_and_pay(
  p_patient_id         uuid,
  p_facility_id        uuid,
  p_items              jsonb,
  p_payment_method_id  uuid,
  p_encounter_id       uuid    default null,
  p_amount_received    integer default null,
  p_reference          text    default null,
  p_complete_ticket_id uuid    default null,
  p_expected_total     integer default null,
  p_request_id         uuid    default null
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
  v_method       public.payment_methods;
  v_invoice      public.invoices;
  v_payment      public.payments;
  v_item         jsonb;
  v_service      public.service_catalog;
  v_qty          integer;
  v_total        bigint := 0;
  v_line         smallint := 0;
  v_seen         uuid[] := array[]::uuid[];
  v_reference    text := app.clean_text(p_reference);
  v_used         text;
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id)
     or not app.has_permission('payment.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer et d''encaisser dans cet établissement.'
      using errcode = '42501';
  end if;

  -- La session ouverte du caissier, dans cet établissement (verrouillée : une clôture
  -- simultanée attend la fin de l'encaissement, et une demande renvoyée attend la première).
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = p_facility_id
  for update;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : même résultat, rien de plus.
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_org and i.request_id = p_request_id;
    if found then
      if v_invoice.issued_by <> auth.uid() or v_invoice.patient_id <> p_patient_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      return app.invoice_payment_result(v_invoice.id);
    end if;
  end if;

  if v_session.id is null then
    if exists (select 1 from public.cash_sessions s where s.cashier_id = auth.uid() and s.status = 'OPEN') then
      raise exception 'Votre session de caisse est ouverte dans un autre établissement.' using errcode = '22023';
    end if;
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;

  -- Sans venue précisée : la venue en cours du patient dans cet établissement, s'il en a une.
  if v_encounter_id is null then
    select e.id into v_encounter_id from public.encounters e
    where e.patient_id = p_patient_id and e.facility_id = p_facility_id and e.status = 'OPEN';
  end if;
  if v_encounter_id is not null then
    -- Verrou sur la venue (même ordre que complete_ticket / cancel_encounter).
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
      raise exception 'Cette venue a été annulée : facturez sans venue ou ouvrez une nouvelle venue.'
        using errcode = '22023';
    end if;
  end if;
  -- Le ticket à terminer est celui du poste de caisse, pour cette venue, en cours de service.
  if p_complete_ticket_id is not null then
    if v_encounter_id is null or not exists (
         select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
         where t.id = p_complete_ticket_id and t.encounter_id = v_encounter_id
           and q.serve_permission = 'payment.create') then
      raise exception 'Ce ticket ne correspond pas à cette venue.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.queue_tickets t where t.id = p_complete_ticket_id and t.status = 'IN_SERVICE') then
      raise exception 'Ce patient n''est plus en cours de prise en charge à la caisse : rappelez-le depuis la file.'
        using errcode = '22023';
    end if;
  end if;
  -- Venue déjà payée et patient encore au poste de caisse : pas de seconde facture par
  -- erreur ; le passage se termine avec « Déjà payé » (un acte en plus se facture depuis
  -- la fiche du patient).
  if p_complete_ticket_id is not null then
    select i.invoice_number into v_used from public.invoices i
    where i.encounter_id = v_encounter_id and i.status = 'PAID'
    limit 1;
    if found then
      raise exception 'Cette venue est déjà payée (%) : utilisez « Déjà payé » dans la file d''attente.', v_used
        using errcode = '22023';
    end if;
  end if;

  -- Mode de paiement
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

  -- Lignes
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
    -- Plafond avant tout calcul en entier (pas d'erreur technique de dépassement).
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
    raise exception 'Le total de la facture est nul : rien à encaisser.' using errcode = '22023';
  end if;
  if p_expected_total is not null and p_expected_total <> v_invoice.total_amount then
    raise exception 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (% FCFA).',
      v_invoice.total_amount using errcode = '40001';
  end if;
  if v_method.method_type = 'CASH' and (p_amount_received is null or p_amount_received < v_invoice.total_amount) then
    raise exception 'Le montant remis doit couvrir le total (% FCFA).', v_invoice.total_amount using errcode = '22023';
  end if;
  if p_amount_received > 1000000000 then
    raise exception 'Montant remis invalide.' using errcode = '22023';
  end if;

  -- Paiement complet (au MVP, le patient paie tout avant de voir le médecin).
  insert into public.payments (organization_id, facility_id, patient_id, cash_session_id, payment_method_id,
                               amount, amount_received, reference, received_by)
  values (v_org, p_facility_id, p_patient_id, v_session.id, v_method.id,
          v_invoice.total_amount, p_amount_received, v_reference, auth.uid())
  returning * into v_payment;

  insert into public.payment_allocations (organization_id, facility_id, payment_id, invoice_id, amount)
  values (v_org, p_facility_id, v_payment.id, v_invoice.id, v_payment.amount);

  update public.invoices set status = 'PAID' where id = v_invoice.id returning * into v_invoice;

  perform app.emit_event('invoice.paid', 'invoice', v_invoice.id, p_facility_id,
                         jsonb_build_object('encounter_id', v_encounter_id, 'payment_id', v_payment.id));

  -- Fin du passage à la caisse (mêmes contrôles que le bouton « Terminer » de la file).
  if p_complete_ticket_id is not null then
    perform public.complete_ticket(p_complete_ticket_id);
  end if;

  return app.invoice_payment_result(v_invoice.id);
exception when unique_violation then
  -- Deux caisses ont saisi la même référence au même instant.
  raise exception 'Cette référence ou cette demande vient d''être utilisée par un autre encaissement.'
    using errcode = '22023';
end;
$$;
