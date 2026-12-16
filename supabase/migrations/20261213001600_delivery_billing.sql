-- =============================================================================
-- Maternité : facturation du forfait d'accouchement (3e tranche de la maternité)
--   * un accouchement par voie basse (simple ou assistée) NÉ DANS L'ÉTABLISSEMENT a un forfait,
--     choisi selon le mode dans delivery_forfaits (prix dans le catalogue des prix) ;
--   * la césarienne n'a PAS de forfait ici : elle est déjà facturée par le forfait du bloc
--     (intervention CESAR) ; une naissance à domicile ou en route n'est pas facturée
--     (choix provisoire, registre) ;
--   * dès la naissance enregistrée (DELIVERED, puis CLOSED), l'accouchement apparaît à la caisse
--     dans « Forfaits d'accouchement à facturer » ; le caissier l'encaisse ou demande une
--     dispense ; le paiement n'est pas exigé avant la sortie (choix provisoire, registre) ;
--   * un forfait d'accouchement ne se facture QUE depuis son accouchement (jamais à la main),
--     un accouchement n'a qu'une facture non annulée ; facture annulée par le directeur
--     financier : l'accouchement redevient à facturer ;
--   * la facture n'est rattachée à AUCUNE venue (comme le forfait du bloc).
-- Une naissance enregistrée ne s'annule plus (cancel_delivery_admission : IN_LABOR seulement),
-- donc pas de garde « accouchement annulé » comme pour le bloc.
-- Corrige aussi maternity_staff : la liste filtre sur la permission demandée (l'accoucheur doit
-- avoir maternity.record_delivery, le référent maternity.follow_pregnancy).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Forfait de chaque mode d'accouchement (par organisation)
-- -----------------------------------------------------------------------------
create table public.delivery_forfaits (
  organization_id    uuid        not null references public.organizations (id),
  delivery_mode      varchar(20) not null check (delivery_mode in ('VAGINAL', 'ASSISTED')),
  service_catalog_id uuid        not null,
  created_at         timestamptz not null default now(),
  constraint delivery_forfaits_pkey primary key (organization_id, delivery_mode),
  constraint delivery_forfaits_service_unique unique (service_catalog_id),
  constraint delivery_forfaits_catalog_same_org
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.delivery_forfaits is
  'Forfait (acte du catalogue des prix) facturé pour chaque mode d''accouchement par voie basse. La césarienne est facturée par le bloc.';

alter table public.delivery_forfaits enable row level security;
create policy delivery_forfaits_select on public.delivery_forfaits
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
revoke all on public.delivery_forfaits from anon;

-- Un forfait d'accouchement n'est ni un forfait du bloc (catégorie SURGERY) ni l'acte d'une
-- intervention : sinon les deux contrôles de lignes se contredisent et il ne se facturerait nulle part.
create or replace function app.check_delivery_forfait_service()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'delivery_forfaits' then
    if exists (select 1 from public.service_catalog c where c.id = new.service_catalog_id and c.category = 'SURGERY')
       or exists (select 1 from public.surgical_procedures p where p.service_catalog_id = new.service_catalog_id) then
      raise exception 'Un forfait du bloc ne peut pas servir de forfait d''accouchement.' using errcode = '22023';
    end if;
  elsif new.category = 'SURGERY'
        and exists (select 1 from public.delivery_forfaits f where f.service_catalog_id = new.id) then
    raise exception 'Ce forfait d''accouchement ne peut pas être rangé dans le bloc opératoire.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_delivery_forfait_service() from public;
create trigger check_forfait_service before insert or update on public.delivery_forfaits
  for each row execute function app.check_delivery_forfait_service();
create trigger check_delivery_forfait before update of category on public.service_catalog
  for each row execute function app.check_delivery_forfait_service();
revoke insert, update, delete on public.delivery_forfaits from authenticated;
grant select on public.delivery_forfaits to authenticated;

-- -----------------------------------------------------------------------------
-- Lien facture → accouchement
-- -----------------------------------------------------------------------------
alter table public.invoices add column delivery_id uuid;
alter table public.invoices add constraint invoices_delivery_same_facility
  foreign key (delivery_id, facility_id, organization_id) references public.deliveries (id, facility_id, organization_id);
alter table public.invoices add constraint invoices_one_forfait_link
  check (delivery_id is null or surgery_id is null);
comment on column public.invoices.delivery_id is
  'Accouchement dont la facture porte le forfait (rempli seulement par bill_delivery / request_delivery_waiver).';

-- Un accouchement n'a qu'une facture non annulée.
create unique index invoices_one_per_delivery on public.invoices (delivery_id)
  where delivery_id is not null and status <> 'CANCELLED';

-- Même mécanisme que le bloc (20261213001400) : repère local à la transaction, posé seulement
-- par les fonctions de facturation de l'accouchement. Le déclencheur link_delivery passe avant
-- link_surgery et one_open_invoice_per_encounter (ordre alphabétique).
create or replace function app.billing_delivery_id()
returns uuid
language sql
stable
set search_path = ''
as $$ select nullif(current_setting('sigap.billing_delivery_id', true), '')::uuid $$;
revoke all on function app.billing_delivery_id() from public;

create or replace function app.link_invoice_to_delivery()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.delivery_id := app.billing_delivery_id();
  if new.delivery_id is not null then
    if not exists (select 1 from public.deliveries d
                   where d.id = new.delivery_id and d.patient_id = new.patient_id and d.facility_id = new.facility_id) then
      raise exception 'Cette facture ne correspond pas à la patiente de l''accouchement.' using errcode = '22023';
    end if;
    new.encounter_id := null;
  end if;
  return new;
end;
$$;
revoke all on function app.link_invoice_to_delivery() from public;
create trigger link_delivery before insert on public.invoices
  for each row execute function app.link_invoice_to_delivery();

-- Un forfait d'accouchement ne figure que sur la facture de son accouchement, et c'est le
-- forfait du mode de cet accouchement.
create or replace function app.check_delivery_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_delivery_id uuid;
begin
  if exists (select 1 from public.delivery_forfaits f where f.service_catalog_id = new.service_id) then
    select i.delivery_id into v_delivery_id from public.invoices i where i.id = new.invoice_id;
    if v_delivery_id is null then
      raise exception 'Un forfait d''accouchement se facture depuis l''accouchement (liste « Forfaits d''accouchement à facturer » de la caisse).'
        using errcode = '22023';
    end if;
    if not exists (select 1 from public.deliveries d
                   join public.delivery_forfaits f
                     on f.organization_id = d.organization_id and f.delivery_mode = d.delivery_mode
                   where d.id = v_delivery_id and f.service_catalog_id = new.service_id) then
      raise exception 'Ce forfait ne correspond pas à l''accouchement facturé.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.check_delivery_invoice_line() from public;
create trigger check_delivery_line before insert on public.invoice_items
  for each row execute function app.check_delivery_invoice_line();

-- -----------------------------------------------------------------------------
-- create_invoice_and_pay et request_invoice_waiver (redéfinies, sinon identiques à
-- 20261213001400) : pour un forfait d'accouchement non plus, elles ne cherchent PAS la venue
-- en cours de la patiente.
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
  -- Forfait du bloc ou d'accouchement : pas de venue (voir 20261213001400 et 20261213001600).
  if v_encounter_id is null and app.billing_surgery_id() is null and app.billing_delivery_id() is null then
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

  -- Forfait du bloc ou d'accouchement : pas de venue (voir 20261213001400 et 20261213001600).
  if v_encounter_id is null and app.billing_surgery_id() is null and app.billing_delivery_id() is null then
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
-- Aide : verrouille l'accouchement à facturer (contrôles communs à l'encaissement et à la
-- demande de dispense).
-- -----------------------------------------------------------------------------
create or replace function app.lock_delivery_for_billing(p_delivery_id uuid, p_request_id uuid)
returns public.deliveries
language plpgsql
set search_path = ''
as $$
declare
  v_row     public.deliveries;
  v_invoice public.invoices;
begin
  select d.* into v_row from public.deliveries d
  where d.id = p_delivery_id and d.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cet accouchement est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('billing.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  -- Verrou : deux caisses ne facturent pas le même accouchement au même instant
  -- (ordre : accouchement, puis session de caisse).
  select d.* into v_row from public.deliveries d where d.id = p_delivery_id for no key update;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : la fonction de caisse rendra
  -- le même résultat ; elle doit concerner cet accouchement.
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.delivery_id is distinct from p_delivery_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % de ce forfait a été annulée entre-temps : rouvrez la facturation depuis la caisse.',
          v_invoice.invoice_number using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  if v_row.status not in ('DELIVERED', 'CLOSED') then
    raise exception '%', case v_row.status
      when 'IN_LABOR' then 'La naissance n''est pas encore enregistrée : rien à facturer pour l''instant.'
      else 'Cette admission s''est terminée sans accouchement : rien à facturer.' end
      using errcode = '22023';
  end if;
  if v_row.delivery_mode = 'CESAREAN' then
    raise exception 'Une césarienne se facture par le forfait du bloc opératoire.' using errcode = '22023';
  end if;
  if v_row.place_of_birth <> 'FACILITY' then
    raise exception 'L''enfant n''est pas né dans l''établissement : pas de forfait d''accouchement.' using errcode = '22023';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.delivery_id = p_delivery_id and i.status <> 'CANCELLED';
  if found then
    raise exception 'Cet accouchement est déjà facturé (%).', v_invoice.invoice_number using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_delivery_for_billing(uuid, uuid) from public;

-- Ligne du forfait de l'accouchement (prix lu dans le catalogue au moment de la facture).
create or replace function app.delivery_forfait_items(p_delivery public.deliveries)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_service public.service_catalog;
begin
  select c.* into v_service from public.delivery_forfaits f
  join public.service_catalog c on c.id = f.service_catalog_id
  where f.organization_id = p_delivery.organization_id and f.delivery_mode = p_delivery.delivery_mode;
  if not found then
    raise exception 'Ce mode d''accouchement n''a pas de forfait au catalogue des prix : prévenez le directeur financier.'
      using errcode = '22023';
  end if;
  if not v_service.is_active then
    raise exception 'Le forfait de cet accouchement n''est plus proposé : prévenez le directeur financier.'
      using errcode = '22023';
  end if;
  return jsonb_build_array(jsonb_build_object('service_id', v_service.id, 'quantity', 1));
end;
$$;
revoke all on function app.delivery_forfait_items(public.deliveries) from public;

-- -----------------------------------------------------------------------------
-- bill_delivery : le caissier encaisse le forfait d'un accouchement, dans SA session ouverte
-- (mêmes contrôles que create_invoice_and_pay). La facture n'est rattachée à aucune venue.
-- -----------------------------------------------------------------------------
create or replace function public.bill_delivery(
  p_delivery_id       uuid,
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
  v_row    public.deliveries;
  v_result jsonb;
begin
  v_row := app.lock_delivery_for_billing(p_delivery_id, p_request_id);
  perform set_config('sigap.billing_delivery_id', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => app.delivery_forfait_items(v_row),
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id);
  perform set_config('sigap.billing_delivery_id', '', true);
  return v_result || jsonb_build_object('delivery_id', v_row.id);
end;
$$;
comment on function public.bill_delivery is
  'Encaisse le forfait d''un accouchement par voie basse (billing.create + payment.create), une seule facture par accouchement.';

-- -----------------------------------------------------------------------------
-- request_delivery_waiver : le caissier facture le forfait SANS encaisser et demande une
-- dispense (urgence, patiente sans ressources), comme request_invoice_waiver.
-- -----------------------------------------------------------------------------
create or replace function public.request_delivery_waiver(
  p_delivery_id    uuid,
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
    p_request_id     => p_request_id);
  perform set_config('sigap.billing_delivery_id', '', true);
  return v_result || jsonb_build_object('delivery_id', v_row.id);
end;
$$;
comment on function public.request_delivery_waiver is
  'Facture le forfait d''un accouchement sans encaisser et demande une dispense (billing.create + payment.create).';

-- -----------------------------------------------------------------------------
-- deliveries_to_bill : forfaits d'accouchement à facturer dans un établissement
-- (billing.create). Le caissier ne voit que ce qui sert à facturer.
-- -----------------------------------------------------------------------------
create or replace function public.deliveries_to_bill(p_facility_id uuid)
returns table (
  delivery_id     uuid,
  delivery_number varchar,
  delivery_mode   varchar,
  delivered_at    timestamptz,
  discharged_at   timestamptz,
  discharge_destination varchar,
  patient_id      uuid,
  patient_number  varchar,
  patient_name    text,
  service_id      uuid,
  service_name    varchar,
  unit_price      integer,
  tax_rate        numeric,
  service_active  boolean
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
  select d.id, d.delivery_number, d.delivery_mode, d.delivered_at, d.discharged_at, d.discharge_destination,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text,
         c.id, c.name, c.unit_price, c.tax_rate, c.is_active
  from public.deliveries d
  join public.patients pa on pa.id = d.patient_id
  left join public.delivery_forfaits f on f.organization_id = d.organization_id and f.delivery_mode = d.delivery_mode
  left join public.service_catalog c on c.id = f.service_catalog_id
  where d.facility_id = p_facility_id
    and d.status in ('DELIVERED', 'CLOSED')
    and d.delivery_mode in ('VAGINAL', 'ASSISTED')
    and d.place_of_birth = 'FACILITY'
    and not exists (select 1 from public.invoices i where i.delivery_id = d.id and i.status <> 'CANCELLED')
  -- Sorties sans paiement d'abord (à relancer), puis les patientes encore hospitalisées.
  order by d.discharged_at is null, d.delivered_at, d.delivery_number;
end;
$$;
comment on function public.deliveries_to_bill is
  'Accouchements par voie basse dont le forfait n''est pas encore facturé (billing.create).';

-- -----------------------------------------------------------------------------
-- delivery_billing : où en est le forfait d'un accouchement (maternity.view), pour l'équipe
-- de la maternité qui n'a pas accès aux factures : NOT_BILLABLE (césarienne, naissance hors
-- établissement, pas encore né, annulé), NOT_BILLED, DUE (à payer), WAIVER_PENDING (dispense en
-- attente de décision), PAID (payé) ou WAIVED (réglé par dispense, waived_in_full si totale).
-- -----------------------------------------------------------------------------
create or replace function public.delivery_billing(p_delivery_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row     public.deliveries;
  v_invoice public.invoices;
  v_waived  integer;
  v_pending boolean;
begin
  select d.* into v_row from public.deliveries d
  where d.id = p_delivery_id and d.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.view', v_row.facility_id) then
    raise exception 'Cet accouchement est introuvable.' using errcode = 'P0002';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.delivery_id = p_delivery_id and i.status <> 'CANCELLED';
  if found then
    select coalesce(sum(w.amount) filter (where w.status = 'GRANTED'), 0)::int,
           bool_or(w.status = 'REQUESTED')
      into v_waived, v_pending
    from public.invoice_waivers w where w.invoice_id = v_invoice.id;
    return jsonb_build_object(
      'status', case when v_invoice.status = 'PAID' and v_waived > 0 then 'WAIVED'
                     when v_invoice.status = 'PAID' then 'PAID'
                     when coalesce(v_pending, false) then 'WAIVER_PENDING'
                     else 'DUE' end,
      'invoice_number', v_invoice.invoice_number,
      'waived_in_full', v_waived >= v_invoice.total_amount);
  end if;
  if v_row.status not in ('DELIVERED', 'CLOSED') or v_row.delivery_mode = 'CESAREAN'
     or v_row.place_of_birth <> 'FACILITY' then
    return jsonb_build_object('status', 'NOT_BILLABLE', 'invoice_number', null);
  end if;
  return jsonb_build_object('status', 'NOT_BILLED', 'invoice_number', null);
end;
$$;
comment on function public.delivery_billing is
  'État du forfait d''un accouchement (maternity.view) : NOT_BILLABLE, NOT_BILLED, DUE, WAIVER_PENDING, PAID ou WAIVED.';

-- -----------------------------------------------------------------------------
-- maternity_staff (corrigée) : professionnels actifs qui ont la permission demandée
-- (maternity.follow_pregnancy pour le référent, maternity.record_delivery pour l'accoucheur).
-- -----------------------------------------------------------------------------
drop function public.maternity_staff(uuid);
create function public.maternity_staff(
  p_facility_id uuid,
  p_permission  text default 'maternity.follow_pregnancy'
)
returns table (user_id uuid, display_name varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès à la maternité de cet établissement.' using errcode = '42501';
  end if;
  if p_permission is null or p_permission not in ('maternity.follow_pregnancy', 'maternity.record_delivery') then
    raise exception 'Liste demandée inconnue.' using errcode = '22023';
  end if;
  return query
  select p.id, p.display_name
  from public.profiles p
  where p.organization_id = app.current_organization_id() and p.status = 'ACTIVE'
    and app.user_has_permission(p.id, p_permission, p_facility_id)
  order by p.display_name;
end;
$$;
comment on function public.maternity_staff is
  'Professionnels actifs d''un établissement ayant la permission demandée (follow_pregnancy ou record_delivery) ; maternity.view.';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function public.bill_delivery(uuid, uuid, integer, text, integer, uuid) from public, anon;
revoke all on function public.request_delivery_waiver(uuid, text, text, integer, uuid) from public, anon;
revoke all on function public.deliveries_to_bill(uuid) from public, anon;
revoke all on function public.delivery_billing(uuid) from public, anon;
revoke all on function public.maternity_staff(uuid, text) from public, anon;
grant execute on function public.bill_delivery(uuid, uuid, integer, text, integer, uuid) to authenticated;
grant execute on function public.request_delivery_waiver(uuid, text, text, integer, uuid) to authenticated;
grant execute on function public.deliveries_to_bill(uuid) to authenticated;
grant execute on function public.delivery_billing(uuid) to authenticated;
grant execute on function public.maternity_staff(uuid, text) to authenticated;
