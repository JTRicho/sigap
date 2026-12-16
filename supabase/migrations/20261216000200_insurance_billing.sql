-- =============================================================================
-- Assurances (2e tranche : le calcul à la caisse) — note « Patients assurés et tarifs »
--   * chaque facture retient la carte applicable le jour de la facture
--     (app.applicable_patient_insurance) et son assureur ; sans carte : tarif non assuré ;
--   * chaque ligne est tarifée par la base elle-même (trigger), quelle que soit la fonction qui
--     facture (consultation, forfait du bloc, forfait d'accouchement, dispense) : tarif assuré ou
--     non assuré, taux de la catégorie, part assureur arrondie au franc inférieur, part patient =
--     le reste ; tout est figé sur la ligne (un changement de prix ou de carte ne la modifie pas) ;
--   * le patient ne paie que sa part : reste à payer, encaissement et dispense portent sur elle ;
--     part patient nulle (100 %) : facture réglée sans encaissement ;
--   * une carte déjà portée sur une facture non annulée ne se corrige ni ne s'annule plus
--     (on saisit une nouvelle carte) ;
--   * devis (quote_invoice) pour l'écran de la caisse, n° de bon de prise en charge facultatif,
--     montants dus par assureur (lecture).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Factures et lignes : carte, assureur, taux, parts
-- -----------------------------------------------------------------------------
alter table public.invoices
  add column patient_insurance_id       uuid,
  add column insurer_id                 uuid,
  add column insurer_amount             integer not null default 0 check (insurer_amount >= 0),
  add column prior_authorization_number varchar(50),
  add constraint invoices_insurance_same_org
    foreign key (patient_insurance_id, organization_id) references public.patient_insurances (id, organization_id),
  add constraint invoices_insurer_same_org
    foreign key (insurer_id, organization_id) references public.insurers (id, organization_id),
  add constraint invoices_insurance_coherent check ((patient_insurance_id is null) = (insurer_id is null)),
  add constraint invoices_insurer_amount_coherent
    check (insurer_amount <= total_amount and (patient_insurance_id is not null or insurer_amount = 0));
alter table public.invoices
  add column patient_amount integer generated always as (total_amount - insurer_amount) stored;
comment on column public.invoices.patient_insurance_id is 'Carte d''assurance appliquée (valide le jour de la facture), ou vide : tarif non assuré.';
comment on column public.invoices.insurer_amount is 'Part due par l''assureur (somme des lignes).';
comment on column public.invoices.patient_amount is 'Part du patient : ce que la caisse encaisse (total − part assureur).';
comment on column public.invoices.prior_authorization_number is 'N° de bon de prise en charge (accord préalable) de l''assureur, facultatif.';
create index invoices_patient_insurance_idx on public.invoices (patient_insurance_id);
create index invoices_insurer_idx on public.invoices (insurer_id);

alter table public.invoice_items
  add column price_type     varchar(20)  not null default 'UNINSURED' check (price_type in ('INSURED', 'UNINSURED')),
  add column coverage_rate  numeric(5,2) not null default 0 check (coverage_rate between 0 and 100),
  add column insurer_amount integer      not null default 0 check (insurer_amount >= 0);
alter table public.invoice_items
  add column patient_amount integer generated always as (
    quantity * unit_price + round(quantity * unit_price * tax_rate / 100)::integer - insurer_amount) stored,
  add constraint invoice_items_insurer_amount_coherent
    check (insurer_amount <= quantity * unit_price + round(quantity * unit_price * tax_rate / 100)::integer
           and (price_type = 'INSURED' or (coverage_rate = 0 and insurer_amount = 0)));
comment on column public.invoice_items.price_type is 'Tarif appliqué : INSURED (assuré) ou UNINSURED (non assuré).';
comment on column public.invoice_items.coverage_rate is 'Taux de prise en charge de la carte pour la catégorie de l''acte (%).';
comment on column public.invoice_items.insurer_amount is 'Part assureur de la ligne (arrondie au franc inférieur).';

-- -----------------------------------------------------------------------------
-- Tarification d'une ligne : une seule règle pour le devis et pour la facture.
-- -----------------------------------------------------------------------------
create or replace function app.price_line(p_insurance_id uuid, p_service_id uuid, p_quantity integer)
returns table (
  price_type     text,
  unit_price     integer,
  tax_rate       numeric,
  line_total     bigint,
  coverage_rate  numeric,
  insurer_amount bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_insurance_id is null then 'UNINSURED' else 'INSURED' end,
         pr.price, c.tax_rate, t.total, r.rate,
         floor(t.total * r.rate / 100)::bigint
  from public.service_catalog c
  cross join lateral (select case when p_insurance_id is null then c.unit_price else c.insured_price end as price) pr
  -- Calcul en bigint : le plafond de la facture est contrôlé par l'appelant, sans erreur de dépassement.
  cross join lateral (select p_quantity::bigint * pr.price
                             + round(p_quantity::bigint * pr.price * c.tax_rate / 100)::bigint as total) t
  cross join lateral (
    select coalesce((select x.coverage_rate from public.patient_insurance_rates x
                     where x.patient_insurance_id = p_insurance_id and x.category = c.category), 0) as rate
  ) r
  where c.id = p_service_id
$$;

-- Nouvelle facture : carte applicable le jour de la facture (fixée une fois pour toutes).
create or replace function app.set_invoice_insurance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_card  uuid;
  v_check uuid;
begin
  -- La carte retenue est verrouillée (partagé) jusqu'à la fin de la facture : une correction,
  -- une annulation ou un changement de taux en cours attend la facture (puis est refusé, la
  -- carte étant facturée), et la facture attend une modification déjà commencée. Après
  -- l'attente, la carte applicable est relue : si elle a changé, on recommence.
  -- Même ordre de verrous que les fonctions sur les cartes (patient, puis carte) : sinon la clé
  -- étrangère vers le patient, prise en fin d'insertion, pourrait se croiser avec elles.
  perform 1 from public.patients p where p.id = new.patient_id for key share;
  for i in 1..5 loop
    v_card := app.applicable_patient_insurance(new.patient_id, new.invoice_date);
    exit when v_card is null;
    perform 1 from public.patient_insurances pi where pi.id = v_card for share;
    v_check := app.applicable_patient_insurance(new.patient_id, new.invoice_date);
    exit when v_check is not distinct from v_card;
    v_card := null;
  end loop;
  if v_card is null and app.applicable_patient_insurance(new.patient_id, new.invoice_date) is not null then
    raise exception 'La carte d''assurance du patient est en cours de modification : réessayez.' using errcode = '40001';
  end if;
  new.patient_insurance_id := v_card;
  new.insurer_id := (select pi.insurer_id from public.patient_insurances pi where pi.id = v_card);
  new.insurer_amount := 0;
  return new;
end;
$$;
create trigger set_insurance before insert on public.invoices
  for each row execute function app.set_invoice_insurance();

-- Totaux recalculés par la fonction qui facture : la part assureur suit (somme des lignes).
-- La carte et l'assureur ne changent plus après la création.
create or replace function app.sync_invoice_insurer_amount()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.patient_insurance_id is distinct from old.patient_insurance_id
     or new.insurer_id is distinct from old.insurer_id then
    raise exception 'La carte d''assurance d''une facture ne se change pas.' using errcode = '22023';
  end if;
  if new.total_amount is distinct from old.total_amount or new.insurer_amount is distinct from old.insurer_amount then
    new.insurer_amount := coalesce((select sum(it.insurer_amount) from public.invoice_items it
                                    where it.invoice_id = new.id), 0);
  end if;
  return new;
end;
$$;
create trigger sync_insurer_amount before update on public.invoices
  for each row execute function app.sync_invoice_insurer_amount();

-- Nouvelle ligne : prix, taxe, taux et part assureur fixés par la base (selon la carte de la facture).
create or replace function app.price_invoice_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_insurance uuid;
  v_line      record;
begin
  select i.patient_insurance_id into v_insurance from public.invoices i where i.id = new.invoice_id;
  select * into v_line from app.price_line(v_insurance, new.service_id, new.quantity);
  if not found then
    raise exception 'Un acte de la facture est introuvable.' using errcode = '22023';
  end if;
  new.price_type := v_line.price_type;
  new.unit_price := v_line.unit_price;
  new.tax_rate := v_line.tax_rate;
  new.coverage_rate := v_line.coverage_rate;
  new.insurer_amount := v_line.insurer_amount;
  return new;
end;
$$;
create trigger price_line before insert on public.invoice_items
  for each row execute function app.price_invoice_item();

-- Une ligne facturée ne se réécrit pas.
create or replace function app.freeze_invoice_item()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.service_id, new.quantity, new.unit_price, new.tax_rate, new.price_type, new.coverage_rate, new.insurer_amount)
     is distinct from
     (old.service_id, old.quantity, old.unit_price, old.tax_rate, old.price_type, old.coverage_rate, old.insurer_amount) then
    raise exception 'Une ligne de facture ne se modifie pas.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger freeze_line before update on public.invoice_items
  for each row execute function app.freeze_invoice_item();

-- -----------------------------------------------------------------------------
-- Reste à payer = part du patient − paiements non annulés − dispenses accordées.
-- -----------------------------------------------------------------------------
create or replace view public.invoice_balances
with (security_invoker = true) as
select i.id as invoice_id,
       i.facility_id,
       i.status,
       i.total_amount,
       coalesce(p.paid, 0)::integer as amount_paid,
       (i.patient_amount - coalesce(p.paid, 0) - coalesce(w.waived, 0))::integer as balance_due,
       coalesce(w.waived, 0)::integer as amount_waived,
       i.insurer_amount,
       i.patient_amount
from public.invoices i
left join lateral (select sum(a.amount) as paid from public.payment_allocations a
                   where a.invoice_id = i.id and a.status = 'ACTIVE') p on true
left join lateral (select sum(x.amount) as waived from public.invoice_waivers x
                   where x.invoice_id = i.id and x.status = 'GRANTED') w on true;
comment on view public.invoice_balances is
  'Par facture : part assureur, part patient, montant payé, montant dispensé et reste à payer (sur la part patient).';

create or replace function app.invoice_balance_due(p_invoice_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select (i.patient_amount
          - coalesce((select sum(a.amount) from public.payment_allocations a
                      where a.invoice_id = i.id and a.status = 'ACTIVE'), 0)
          - coalesce((select sum(w.amount) from public.invoice_waivers w
                      where w.invoice_id = i.id and w.status = 'GRANTED'), 0))::integer
  from public.invoices i where i.id = p_invoice_id
$$;

-- Résultat d'un encaissement : parts et assureur en plus.
create or replace function app.invoice_payment_result(p_invoice_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'invoice_id', i.id, 'invoice_number', i.invoice_number,
    'status', i.status, 'payment_id', p.id, 'payment_number', p.payment_number,
    'total_amount', i.total_amount, 'amount_received', p.amount_received, 'change_given', p.change_given,
    'insurer_amount', i.insurer_amount, 'patient_amount', i.patient_amount,
    'insurer_code', ins.code, 'insurer_name', ins.name)
  from public.invoices i
  left join public.insurers ins on ins.id = i.insurer_id
  left join public.payment_allocations a on a.invoice_id = i.id
  left join public.payments p on p.id = a.payment_id
  where i.id = p_invoice_id
  limit 1
$$;

-- -----------------------------------------------------------------------------
-- create_invoice_and_pay et request_invoice_waiver (redéfinies, sinon identiques à
-- 20261213001600) : le patient paie sa part seulement ; part nulle = pas d'encaissement ni de dispense.
-- Nouveau paramètre p_expected_patient_amount : la part du patient affichée ; si elle a changé
-- (carte, taux, prix), refus 40001 comme pour le total. Plafond calculé sur les prix réellement
-- appliqués (tarif assuré ou non).
-- -----------------------------------------------------------------------------
drop function public.create_invoice_and_pay(uuid, uuid, jsonb, uuid, uuid, integer, text, uuid, integer, uuid);
create function public.create_invoice_and_pay(
  p_patient_id         uuid,
  p_facility_id        uuid,
  p_items              jsonb,
  p_payment_method_id  uuid,
  p_encounter_id       uuid    default null,
  p_amount_received    integer default null,
  p_reference          text    default null,
  p_complete_ticket_id uuid    default null,
  p_expected_total     integer default null,
  p_request_id         uuid    default null,
  p_expected_patient_amount integer default null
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
  v_price        record;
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
  -- Référence et montant remis : contrôlés après le calcul des parts (rien à encaisser si la
  -- part du patient est nulle).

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
    -- Plafond sur le prix réellement appliqué (tarif assuré ou non), calculé en bigint avant
    -- l'écriture de la ligne (pas d'erreur technique de dépassement).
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
    raise exception 'Le total de la facture est nul : rien à encaisser.' using errcode = '22023';
  end if;
  if p_expected_total is not null and p_expected_total <> v_invoice.total_amount then
    raise exception 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (% FCFA).',
      v_invoice.total_amount using errcode = '40001';
  end if;
  if p_expected_patient_amount is not null and p_expected_patient_amount <> v_invoice.patient_amount then
    raise exception 'La part du patient a changé depuis l''affichage (carte ou taux modifiés) : vérifiez la nouvelle part (% FCFA).',
      v_invoice.patient_amount using errcode = '40001';
  end if;
  -- Mode de paiement : référence et montant remis, seulement s'il y a quelque chose à encaisser.
  if v_invoice.patient_amount > 0 then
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
  end if;
  -- Le patient ne paie que sa part (le reste est dû par l'assureur).
  if v_invoice.patient_amount > 0 and v_method.method_type = 'CASH'
     and (p_amount_received is null or p_amount_received < v_invoice.patient_amount) then
    if v_invoice.insurer_amount > 0 then
      raise exception 'Le montant remis doit couvrir la part du patient (% FCFA).', v_invoice.patient_amount
        using errcode = '22023';
    end if;
    raise exception 'Le montant remis doit couvrir le total (% FCFA).', v_invoice.total_amount using errcode = '22023';
  end if;
  if p_amount_received > 1000000000 then
    raise exception 'Montant remis invalide.' using errcode = '22023';
  end if;

  -- Paiement complet de la part du patient (il paie tout avant de voir le médecin). Part
  -- patient nulle (prise en charge à 100 %) : aucun encaissement, la facture est réglée.
  if v_invoice.patient_amount > 0 then
    insert into public.payments (organization_id, facility_id, patient_id, cash_session_id, payment_method_id,
                                 amount, amount_received, reference, received_by)
    values (v_org, p_facility_id, p_patient_id, v_session.id, v_method.id,
            v_invoice.patient_amount, case when v_method.method_type = 'CASH' then p_amount_received end,
            v_reference, auth.uid())
    returning * into v_payment;

    insert into public.payment_allocations (organization_id, facility_id, payment_id, invoice_id, amount)
    values (v_org, p_facility_id, v_payment.id, v_invoice.id, v_payment.amount);
  end if;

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
comment on function public.create_invoice_and_pay is 'Facture (tarif assuré ou non selon la carte valide) et encaisse la part du patient dans la session ouverte (billing.create + payment.create) ; peut terminer le passage à la caisse.';

drop function public.request_invoice_waiver(uuid, uuid, jsonb, text, text, uuid, integer, uuid);
create function public.request_invoice_waiver(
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
comment on function public.request_invoice_waiver is 'Le caissier facture sans encaisser et demande une dispense sur la part du patient (billing.create + payment.create).';

-- -----------------------------------------------------------------------------
-- Une carte portée sur une facture non annulée ne se corrige ni ne s'annule plus :
-- la facture doit garder la carte telle qu'elle a été présentée. Le remplacement reste possible.
-- -----------------------------------------------------------------------------
create or replace function app.card_is_billed(p_insurance_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.invoices i
                 where i.patient_insurance_id = p_insurance_id and i.status <> 'CANCELLED')
$$;

create or replace function app.protect_billed_card()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'patient_insurances' then
    if (new.insurer_id, new.card_number, new.policy_number, new.subscriber_name, new.valid_from, new.valid_to)
         is distinct from
       (old.insurer_id, old.card_number, old.policy_number, old.subscriber_name, old.valid_from, old.valid_to)
       and app.card_is_billed(old.id) then
      raise exception 'Cette carte figure déjà sur une facture : saisissez une nouvelle carte au lieu de la corriger.'
        using errcode = '22023';
    end if;
    if new.status = 'CANCELLED' and old.status <> 'CANCELLED' and app.card_is_billed(old.id) then
      raise exception 'Cette carte figure déjà sur une facture : elle ne s''annule plus (saisissez une nouvelle carte).'
        using errcode = '22023';
    end if;
    return new;
  end if;
  -- Taux de la carte : la carte est d'abord verrouillée, pour attendre une facture en cours
  -- (qui la tient en partagé) et voir ensuite si elle est facturée.
  perform 1 from public.patient_insurances pi
  where pi.id = coalesce(new.patient_insurance_id, old.patient_insurance_id) for update;
  if app.card_is_billed(coalesce(new.patient_insurance_id, old.patient_insurance_id)) then
    raise exception 'Cette carte figure déjà sur une facture : saisissez une nouvelle carte au lieu de la corriger.'
      using errcode = '22023';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger protect_billed before update on public.patient_insurances
  for each row execute function app.protect_billed_card();
create trigger protect_billed before insert or update or delete on public.patient_insurance_rates
  for each row execute function app.protect_billed_card();

-- -----------------------------------------------------------------------------
-- quote_invoice : devis affiché par la caisse avant d'encaisser (mêmes prix et parts que la
-- facture qui sera créée aujourd'hui). p_items : [{"service_id": "...", "quantity": 1}, ...]
-- -----------------------------------------------------------------------------
create or replace function public.quote_invoice(p_patient_id uuid, p_facility_id uuid, p_items jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_insurance uuid;
  v_item      jsonb;
  v_service   public.service_catalog;
  v_qty       integer;
  v_line      record;
  v_lines     jsonb := '[]'::jsonb;
  v_total     bigint := 0;
  v_insurer   bigint := 0;
  v_card      jsonb;
begin
  if v_org is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'Lignes invalides (50 au plus).' using errcode = '22023';
  end if;

  v_insurance := app.applicable_patient_insurance(p_patient_id, app.org_today(v_org));
  if v_insurance is not null then
    select jsonb_build_object('patient_insurance_id', pi.id, 'insurer_code', i.code, 'insurer_name', i.name,
                              'card_number', pi.card_number, 'valid_to', pi.valid_to)
    into v_card
    from public.patient_insurances pi join public.insurers i on i.id = pi.insurer_id
    where pi.id = v_insurance;
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_qty := case when v_item ? 'quantity' then (v_item ->> 'quantity')::integer else 1 end;
      select c.* into v_service from public.service_catalog c
      where c.id = (v_item ->> 'service_id')::uuid and c.organization_id = v_org;
    exception when invalid_text_representation or numeric_value_out_of_range or cannot_coerce then
      raise exception 'Une ligne du devis est invalide.' using errcode = '22023';
    end;
    if v_service.id is null or v_qty is null or v_qty not between 1 and 100 then
      raise exception 'Une ligne du devis est invalide.' using errcode = '22023';
    end if;
    select * into v_line from app.price_line(v_insurance, v_service.id, v_qty);
    v_total := v_total + v_line.line_total;
    if v_total > 100000000 then
      raise exception 'Montant trop élevé pour une facture (100 000 000 FCFA au plus).' using errcode = '22023';
    end if;
    v_insurer := v_insurer + v_line.insurer_amount;
    v_lines := v_lines || jsonb_build_object(
      'service_id', v_service.id, 'quantity', v_qty, 'price_type', v_line.price_type,
      'unit_price', v_line.unit_price, 'tax_rate', v_line.tax_rate, 'line_total', v_line.line_total,
      'coverage_rate', v_line.coverage_rate, 'insurer_amount', v_line.insurer_amount,
      'patient_amount', v_line.line_total - v_line.insurer_amount);
    v_service := null;
  end loop;

  return jsonb_build_object(
    'insurance', v_card, 'lines', v_lines, 'total_amount', v_total,
    'insurer_amount', v_insurer, 'patient_amount', v_total - v_insurer,
    -- Patient marqué assuré mais sans carte applicable aujourd'hui (expirée, pas encore valide,
    -- assureur suspendu, aucune carte) : la caisse l'annonce.
    'insured_without_valid_card',
    v_insurance is null and exists (select 1 from public.patients p
                                    where p.id = p_patient_id and p.insurance_type = 'INSURED'));
end;
$$;
comment on function public.quote_invoice is
  'Devis de la caisse : prix (tarif assuré ou non), taux et parts patient / assureur de chaque ligne, carte appliquée (billing.create).';

-- -----------------------------------------------------------------------------
-- set_invoice_prior_authorization : n° de bon de prise en charge sur une facture assurée.
-- -----------------------------------------------------------------------------
create or replace function public.set_invoice_prior_authorization(p_invoice_id uuid, p_number text)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_number  text := upper(app.clean_text(p_number));
begin
  select i.* into v_invoice from public.invoices i
  where i.id = p_invoice_id and i.organization_id = app.current_organization_id()
  for update;
  if not found or v_invoice.facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('billing.create', v_invoice.facility_id)
             or app.has_permission('billing.validate', v_invoice.facility_id)) then
    raise exception 'Vous n''avez pas le droit de modifier cette facture.' using errcode = '42501';
  end if;
  if v_invoice.status = 'CANCELLED' then
    raise exception 'Cette facture est annulée.' using errcode = '22023';
  end if;
  if v_invoice.patient_insurance_id is null then
    raise exception 'Cette facture n''est pas prise en charge par une assurance.' using errcode = '22023';
  end if;
  if length(v_number) > 50 then
    raise exception 'N° de bon de prise en charge trop long (50 caractères au plus).' using errcode = '22023';
  end if;
  -- Une fois noté, le n° ne se change (ou ne s'efface) que par un responsable qui valide les
  -- factures (le changement est tracé dans le journal).
  if v_invoice.prior_authorization_number is not null
     and v_number is distinct from v_invoice.prior_authorization_number
     and not app.has_permission('billing.validate', v_invoice.facility_id) then
    raise exception 'Le n° de bon de prise en charge est déjà noté : seul le directeur financier peut le corriger.'
      using errcode = '42501';
  end if;
  update public.invoices set prior_authorization_number = v_number where id = p_invoice_id
  returning * into v_invoice;
  return v_invoice;
end;
$$;
comment on function public.set_invoice_prior_authorization is
  'Note le n° de bon de prise en charge d''une facture assurée (billing.create) ; le corriger ensuite demande billing.validate.';

-- -----------------------------------------------------------------------------
-- insurer_receivables : montants dus par chaque assureur (factures non annulées), en lecture.
-- Le suivi des règlements des assureurs viendra plus tard.
-- -----------------------------------------------------------------------------
create or replace function public.insurer_receivables(p_from date default null, p_to date default null)
returns table (
  insurer_id     uuid,
  insurer_code   text,
  insurer_name   text,
  invoice_count  integer,
  total_amount   bigint,
  insurer_amount bigint,
  patient_amount bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Réservé aux responsables (gestion des assurances ou tableaux de bord, toute l'organisation).
  if app.current_organization_id() is null
     or not (app.has_org_permission('insurance.manage') or app.has_org_permission('report.view')) then
    raise exception 'Vous n''avez pas accès aux montants dus par les assureurs.' using errcode = '42501';
  end if;
  return query
  select ins.id, ins.code::text, ins.name::text, count(*)::integer, sum(i.total_amount)::bigint,
         sum(i.insurer_amount)::bigint, sum(i.patient_amount)::bigint
  from public.invoices i
  join public.insurers ins on ins.id = i.insurer_id
  where i.organization_id = app.current_organization_id()
    and i.status <> 'CANCELLED'
    and (p_from is null or i.invoice_date >= p_from)
    and (p_to is null or i.invoice_date <= p_to)
  group by ins.id, ins.code, ins.name
  order by sum(i.insurer_amount) desc, ins.code;
end;
$$;
comment on function public.insurer_receivables is
  'Montants dus par assureur sur les factures non annulées (insurance.manage ou report.view sur toute l''organisation).';

-- -----------------------------------------------------------------------------
-- Forfaits du bloc et d'accouchement : même contrôle de la part du patient affichée.
-- (redéfinies, sinon identiques à 20261213001400 et 20261213001600)
-- -----------------------------------------------------------------------------
drop function public.bill_surgery(uuid, uuid, integer, text, integer, uuid);
create function public.bill_surgery(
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
comment on function public.bill_surgery is
  'Encaisse la part du patient sur le forfait d''une intervention programmée (billing.create + payment.create), une seule facture par intervention.';

drop function public.request_surgery_waiver(uuid, text, text, integer, uuid);
create function public.request_surgery_waiver(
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
  return v_result || jsonb_build_object('surgery_id', v_row.id);
end;
$$;
comment on function public.request_surgery_waiver is
  'Facture le forfait d''une intervention sans encaisser et demande une dispense sur la part du patient (billing.create + payment.create).';

drop function public.bill_delivery(uuid, uuid, integer, text, integer, uuid);
create function public.bill_delivery(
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
comment on function public.bill_delivery is
  'Encaisse la part de la patiente sur le forfait d''un accouchement par voie basse (billing.create + payment.create), une seule facture par accouchement.';

drop function public.request_delivery_waiver(uuid, text, text, integer, uuid);
create function public.request_delivery_waiver(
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
  return v_result || jsonb_build_object('delivery_id', v_row.id);
end;
$$;
comment on function public.request_delivery_waiver is
  'Facture le forfait d''un accouchement sans encaisser et demande une dispense sur la part de la patiente (billing.create + payment.create).';

-- delivery_billing (redéfinie) : dispense totale = dispense de toute la part de la patiente.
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
      'waived_in_full', v_waived > 0 and v_waived >= v_invoice.patient_amount);
  end if;
  if v_row.status not in ('DELIVERED', 'CLOSED') or v_row.delivery_mode = 'CESAREAN'
     or v_row.place_of_birth <> 'FACILITY' then
    return jsonb_build_object('status', 'NOT_BILLABLE', 'invoice_number', null);
  end if;
  return jsonb_build_object('status', 'NOT_BILLED', 'invoice_number', null);
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  app.price_line(uuid, uuid, integer),
  app.set_invoice_insurance(),
  app.sync_invoice_insurer_amount(),
  app.price_invoice_item(),
  app.freeze_invoice_item(),
  app.invoice_balance_due(uuid),
  app.invoice_payment_result(uuid),
  app.card_is_billed(uuid),
  app.protect_billed_card(),
  public.quote_invoice(uuid, uuid, jsonb),
  public.set_invoice_prior_authorization(uuid, text),
  public.insurer_receivables(date, date),
  public.create_invoice_and_pay(uuid, uuid, jsonb, uuid, uuid, integer, text, uuid, integer, uuid, integer),
  public.request_invoice_waiver(uuid, uuid, jsonb, text, text, uuid, integer, uuid, integer),
  public.bill_surgery(uuid, uuid, integer, text, integer, uuid, integer),
  public.request_surgery_waiver(uuid, text, text, integer, uuid, integer),
  public.bill_delivery(uuid, uuid, integer, text, integer, uuid, integer),
  public.request_delivery_waiver(uuid, text, text, integer, uuid, integer)
  from public, anon;
grant execute on function
  public.create_invoice_and_pay(uuid, uuid, jsonb, uuid, uuid, integer, text, uuid, integer, uuid, integer),
  public.request_invoice_waiver(uuid, uuid, jsonb, text, text, uuid, integer, uuid, integer),
  public.bill_surgery(uuid, uuid, integer, text, integer, uuid, integer),
  public.request_surgery_waiver(uuid, text, text, integer, uuid, integer),
  public.bill_delivery(uuid, uuid, integer, text, integer, uuid, integer),
  public.request_delivery_waiver(uuid, text, text, integer, uuid, integer),
  public.quote_invoice(uuid, uuid, jsonb),
  public.set_invoice_prior_authorization(uuid, text),
  public.insurer_receivables(date, date)
  to authenticated;
