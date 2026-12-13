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
  if exists (select 1 from public.queues q where q.id = v_ticket.queue_id and q.serve_permission = 'payment.create')
     and not exists (select 1 from public.invoices i
                     where i.encounter_id = v_ticket.encounter_id and i.status = 'PAID') then
    raise exception 'Ce patient n''a pas encore payé : utilisez « Facturer ».' using errcode = '22023';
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
