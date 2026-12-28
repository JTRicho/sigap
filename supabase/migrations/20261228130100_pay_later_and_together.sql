-- =============================================================================
-- Encaisser plus tard, et facturer plusieurs prestations ensemble (demande de Richo, 28/12/2026)
--
-- 1. ENCAISSER PLUS TARD. La décision du 13/12 (« le patient paie avant de voir le médecin ») reste la
--    règle, mais le caissier peut désormais envoyer un patient en consultation, aux examens ou aux soins
--    et l'encaisser ensuite (patient habitué, ou qui règle tout son parcours en une fois) :
--      - defer_visit_payment : depuis la file de la caisse, vaut pour toute la venue (consultation, examens
--        et articles demandés pendant cette venue) ;
--      - defer_item_payment : pour une seule demande (laboratoire, radiologie, articles de soins).
--    Rien n'est effacé : la prestation reste « à facturer » à la caisse jusqu'à son paiement, qui met fin à l'accord, avec le nom
--    du caissier qui a donné son accord. cancel_payment_deferral retire l'accord.
--
-- 2. UNE SEULE FACTURE POUR PLUSIEURS PRESTATIONS (bill_together). Une facture ne portait qu'une venue,
--    une demande ou un séjour. invoice_sources dit désormais tout ce qu'elle couvre ; elle est aussi
--    remplie pour les factures ordinaires, et c'est par elle que l'on sait si une venue ou une demande
--    est facturée ou payée. Séjour, passage aux urgences, intervention et accouchement gardent leur
--    colonne (un seul de chaque par facture). Annuler la facture groupée remet tout « à facturer ».
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ce que couvre une facture
-- -----------------------------------------------------------------------------
alter table public.invoices add column is_grouped boolean not null default false;
comment on column public.invoices.is_grouped is 'Facture de plusieurs prestations cochées ensemble à la caisse (bill_together) : voir invoice_sources.';
alter table public.invoices drop constraint invoices_one_forfait_link;
alter table public.invoices add constraint invoices_one_forfait_link
  check (is_grouped or num_nonnulls(delivery_id, surgery_id, lab_order_id, admission_id, emergency_visit_id, imaging_order_id) <= 1);

create table public.invoice_sources (
  id               uuid        primary key default gen_random_uuid(),
  organization_id  uuid        not null references public.organizations (id),
  facility_id      uuid        not null,
  invoice_id       uuid        not null,
  patient_id       uuid        not null,
  encounter_id     uuid,
  lab_order_id     uuid,
  imaging_order_id uuid,
  source_id        uuid        not null generated always as (coalesce(encounter_id, lab_order_id, imaging_order_id)) stored,
  -- Venue d'une facture groupée : l'acte facturé pour elle (son prix sert si le patient est réorienté ensuite).
  service_id       uuid,
  released         boolean     not null default false,
  created_at       timestamptz not null default now(),
  created_by       uuid        default auth.uid(),
  constraint invoice_sources_one_target check (num_nonnulls(encounter_id, lab_order_id, imaging_order_id) = 1),
  constraint invoice_sources_once unique (invoice_id, source_id),
  constraint invoice_sources_invoice foreign key (invoice_id, facility_id) references public.invoices (id, facility_id),
  constraint invoice_sources_encounter foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint invoice_sources_lab foreign key (lab_order_id, facility_id, patient_id) references public.lab_orders (id, facility_id, patient_id),
  constraint invoice_sources_imaging foreign key (imaging_order_id, facility_id, patient_id) references public.imaging_orders (id, facility_id, patient_id),
  constraint invoice_sources_service foreign key (service_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.invoice_sources is 'Venues et demandes d''examens couvertes par une facture (une ligne chacune) ; released = facture annulée, donc de nouveau à facturer.';
create index invoice_sources_source_idx on public.invoice_sources (source_id);
create index invoice_sources_encounter_idx on public.invoice_sources (encounter_id) where encounter_id is not null;
create unique index invoice_sources_one_per_lab_order on public.invoice_sources (lab_order_id) where lab_order_id is not null and not released;
create unique index invoice_sources_one_per_imaging_order on public.invoice_sources (imaging_order_id) where imaging_order_id is not null and not released;

create trigger set_created_by before insert on public.invoice_sources for each row execute function app.set_created_by();
create trigger audit after insert or update or delete on public.invoice_sources for each row execute function app.audit_row('billing');
alter table public.invoice_sources enable row level security;
create policy invoice_sources_select on public.invoice_sources for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('billing.view', facility_id));
revoke all on public.invoice_sources from anon, authenticated;
grant select on public.invoice_sources to authenticated;

insert into public.invoice_sources (organization_id, facility_id, invoice_id, patient_id, encounter_id, lab_order_id, imaging_order_id,
                                    released, created_at, created_by)
select i.organization_id, i.facility_id, i.id, i.patient_id, i.encounter_id, i.lab_order_id, i.imaging_order_id,
       i.status = 'CANCELLED', i.created_at, i.created_by
from public.invoices i
where num_nonnulls(i.encounter_id, i.lab_order_id, i.imaging_order_id) = 1;

-- Venues et demandes de la facture groupée en cours d'écriture (null = facture ordinaire).
create or replace function app.billing_group()
returns jsonb language sql stable set search_path = ''
as $$ select nullif(current_setting('sigap.billing_group', true), '')::jsonb $$;

create or replace function app.mark_grouped_invoice()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.is_grouped := app.billing_group() is not null;
  return new;
end;
$$;
create trigger mark_grouped before insert on public.invoices for each row execute function app.mark_grouped_invoice();

create or replace function app.save_invoice_sources()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.is_grouped then
    insert into public.invoice_sources (organization_id, facility_id, invoice_id, patient_id, encounter_id, lab_order_id, imaging_order_id, service_id)
    select new.organization_id, new.facility_id, new.id, new.patient_id, x.encounter_id, x.lab_order_id, x.imaging_order_id, x.service_id
    from jsonb_to_recordset(app.billing_group()) x (encounter_id uuid, lab_order_id uuid, imaging_order_id uuid, service_id uuid);
  elsif num_nonnulls(new.encounter_id, new.lab_order_id, new.imaging_order_id) = 1 then
    insert into public.invoice_sources (organization_id, facility_id, invoice_id, patient_id, encounter_id, lab_order_id, imaging_order_id)
    values (new.organization_id, new.facility_id, new.id, new.patient_id, new.encounter_id, new.lab_order_id, new.imaging_order_id);
  end if;
  return new;
end;
$$;
create trigger save_sources after insert on public.invoices for each row execute function app.save_invoice_sources();

create or replace function app.release_invoice_sources()
returns trigger language plpgsql set search_path = ''
as $$
begin
  update public.invoice_sources set released = true where invoice_id = new.id and not released;
  return new;
end;
$$;
create trigger release_sources after update of status on public.invoices
  for each row when (new.status = 'CANCELLED' and old.status <> 'CANCELLED') execute function app.release_invoice_sources();

-- Factures (annulées comprises) d'une venue, d'une demande de laboratoire ou de radiologie.
create or replace function app.invoices_of(p_source_id uuid)
returns setof public.invoices language sql stable set search_path = ''
as $$
  select i.* from public.invoice_sources x join public.invoices i on i.id = x.invoice_id where x.source_id = p_source_id
$$;

-- Les lignes d'une facture groupée sont calculées par la base (bill_together) : les contrôles qui
-- rattachent une ligne à UNE demande ou UN séjour ne la concernent pas.
drop trigger check_surgery_line on public.invoice_items;
create trigger check_surgery_line before insert on public.invoice_items
  for each row when (app.billing_group() is null) execute function app.check_surgery_invoice_line();
drop trigger check_delivery_line on public.invoice_items;
create trigger check_delivery_line before insert on public.invoice_items
  for each row when (app.billing_group() is null) execute function app.check_delivery_invoice_line();
drop trigger check_lab_line on public.invoice_items;
create trigger check_lab_line before insert on public.invoice_items
  for each row when (app.billing_group() is null) execute function app.check_lab_invoice_line();
drop trigger check_imaging_line on public.invoice_items;
create trigger check_imaging_line before insert on public.invoice_items
  for each row when (app.billing_group() is null) execute function app.check_imaging_invoice_line();
drop trigger check_night_line on public.invoice_items;
create trigger check_night_line before insert on public.invoice_items
  for each row when (app.billing_group() is null) execute function app.check_night_invoice_line();
drop trigger check_supplies_line on public.invoice_items;
create trigger check_supplies_line before insert or update of service_id on public.invoice_items
  for each row when (app.billing_group() is null) execute function app.check_supplies_invoice_line();

create or replace function app.billing_without_encounter()
returns boolean language sql stable set search_path = ''
as $$
  select app.billing_group() is not null
      or num_nonnulls(app.billing_surgery_id(), app.billing_delivery_id(), app.billing_lab_order_id(),
                      app.billing_admission_id(), app.billing_imaging_order_id(),
                      app.billing_care_supplies_request_id()) > 0
$$;

-- Facture groupée : seulement l'acte de cette venue, pas celui d'une autre venue ou des urgences.
create or replace function app.paid_consultations(p_encounter_id uuid)
returns bigint language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(case when i.is_grouped then it.unit_price else it.line_subtotal end), 0)::bigint
  from public.invoice_sources x
  join public.invoices i on i.id = x.invoice_id and i.status = 'PAID'
  join public.invoice_items it on it.invoice_id = i.id and (not i.is_grouped or it.service_id = x.service_id)
  join public.service_catalog c on c.id = it.service_id
  where x.encounter_id = p_encounter_id
    and (c.category = 'CONSULTATION' or exists (select 1 from public.visit_types v where v.service_catalog_id = c.id))
$$;

-- -----------------------------------------------------------------------------
-- 2. À encaisser plus tard, avec l'accord de la caisse
-- -----------------------------------------------------------------------------
create table public.payment_deferrals (
  id                  uuid        primary key default gen_random_uuid(),
  organization_id     uuid        not null references public.organizations (id),
  facility_id         uuid        not null,
  patient_id          uuid        not null,
  -- Venue : vaut aussi pour les examens et les articles demandés pendant cette venue.
  encounter_id        uuid,
  lab_order_id        uuid,
  imaging_order_id    uuid,
  pharmacy_request_id uuid,
  source_id           uuid        not null
                        generated always as (coalesce(encounter_id, lab_order_id, imaging_order_id, pharmacy_request_id)) stored,
  deferred_at         timestamptz not null default now(),
  deferred_by         uuid        not null references public.profiles (id),
  cancelled_at        timestamptz,
  cancelled_by        uuid        references public.profiles (id),
  created_at          timestamptz not null default now(),
  created_by          uuid        default auth.uid(),
  updated_at          timestamptz not null default now(),
  updated_by          uuid,
  constraint payment_deferrals_one_target check (num_nonnulls(encounter_id, lab_order_id, imaging_order_id, pharmacy_request_id) = 1),
  constraint payment_deferrals_cancelled check ((cancelled_at is null) = (cancelled_by is null)),
  constraint payment_deferrals_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint payment_deferrals_patient foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint payment_deferrals_encounter foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint payment_deferrals_lab foreign key (lab_order_id, facility_id, patient_id) references public.lab_orders (id, facility_id, patient_id),
  constraint payment_deferrals_imaging foreign key (imaging_order_id, facility_id, patient_id) references public.imaging_orders (id, facility_id, patient_id),
  constraint payment_deferrals_supplies foreign key (pharmacy_request_id, facility_id) references public.pharmacy_requests (id, facility_id)
);
comment on table public.payment_deferrals is 'Accords de la caisse pour encaisser plus tard : le patient passe à la suite, la prestation reste à facturer.';
create unique index payment_deferrals_one_active on public.payment_deferrals (source_id) where cancelled_at is null;
create index payment_deferrals_facility_idx on public.payment_deferrals (facility_id) where cancelled_at is null;

create trigger set_created_by before insert on public.payment_deferrals for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.payment_deferrals for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.payment_deferrals for each row execute function app.audit_row('billing');
alter table public.payment_deferrals enable row level security;
create policy payment_deferrals_select on public.payment_deferrals for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('billing.view', facility_id));
revoke all on public.payment_deferrals from anon, authenticated;
grant select on public.payment_deferrals to authenticated;

-- Accord donné pour la demande elle-même, ou pour toute la venue.
create or replace function app.payment_is_deferred(p_encounter_id uuid, p_source_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  select exists (select 1 from public.payment_deferrals d
                 where d.cancelled_at is null and d.source_id in (p_encounter_id, p_source_id))
$$;

-- DEFERRED = pas payé, mais le service peut commencer.
create or replace function app.payment_or_deferred(p_status text, p_deferred boolean)
returns text language sql immutable set search_path = ''
as $$
  select case when p_deferred and p_status not in ('PAID', 'WAIVED') then 'DEFERRED' else p_status end
$$;

-- Factures en cours (non annulées) de la consultation d'une venue ; ni son complément, ni les autres actes.
create or replace function app.visit_invoices(p_encounter_id uuid)
returns setof public.invoices language sql stable set search_path = ''
as $$
  select i.* from app.invoices_of(p_encounter_id) i
  where i.status <> 'CANCELLED'
    and not exists (select 1 from public.visit_type_changes c where c.invoice_id = i.id)
    and (i.is_grouped
         or exists (select 1 from public.invoice_items it join public.service_catalog c on c.id = it.service_id
                    where it.invoice_id = i.id
                      and (c.category = 'CONSULTATION' or exists (select 1 from public.visit_types v where v.service_catalog_id = c.id)))
         -- Payée avant la consultation, comme d'habitude : le caissier a choisi les actes de la venue.
         or not exists (select 1 from public.payment_deferrals d where d.encounter_id = p_encounter_id))
$$;

-- Consultation à facturer. Celle d'un passage aux urgences se facture avec le passage.
create or replace function app.visit_is_unbilled(p_encounter public.encounters)
returns boolean language sql stable set search_path = ''
as $$
  select p_encounter.status <> 'CANCELLED'
    and not exists (select 1 from app.visit_invoices(p_encounter.id))
    and not exists (select 1 from public.emergency_visits v
                    where v.patient_id = p_encounter.patient_id and v.status <> 'CANCELLED'
                      and p_encounter.id = any (v.previous_encounter_ids || v.encounter_id))
    -- Facturée après coup, sans la venue. Une venue « à encaisser plus tard » reste due : elle se facture elle-même.
    and (exists (select 1 from public.payment_deferrals d where d.encounter_id = p_encounter.id)
         or not exists (select 1 from public.invoices i
                        join public.invoice_items it on it.invoice_id = i.id
                        join public.service_catalog s on s.id = it.service_id and s.category = 'CONSULTATION'
                        where i.patient_id = p_encounter.patient_id and i.encounter_id is null and not i.is_grouped
                          and i.emergency_visit_id is null and i.status <> 'CANCELLED' and i.issued_at >= p_encounter.arrived_at))
$$;

-- Payé : l'accord a servi. Un examen demandé ensuite, ou un remboursement, redemande la décision de la caisse.
create or replace function app.settle_payment_deferrals()
returns trigger language plpgsql set search_path = ''
as $$
begin
  update public.payment_deferrals d set cancelled_at = now(), cancelled_by = coalesce(auth.uid(), d.deferred_by)
  where d.cancelled_at is null
    and d.source_id in (select x.source_id from public.invoice_sources x where x.invoice_id = new.id)
    -- Venue : seulement si sa consultation (ou son complément) est sur la facture.
    and (d.encounter_id is null or new.is_grouped
         or exists (select 1 from public.invoice_items it join public.service_catalog c on c.id = it.service_id
                    where it.invoice_id = new.id
                      and (c.category = 'CONSULTATION' or exists (select 1 from public.visit_types v where v.service_catalog_id = c.id))));
  return new;
end;
$$;
create trigger settle_deferrals after update of status on public.invoices
  for each row when (new.status = 'PAID' and old.status <> 'PAID') execute function app.settle_payment_deferrals();

create or replace function app.settle_supplies_deferral()
returns trigger language plpgsql set search_path = ''
as $$
begin
  update public.payment_deferrals d set cancelled_at = now(), cancelled_by = coalesce(auth.uid(), d.deferred_by)
  where d.cancelled_at is null
    and d.pharmacy_request_id = (select i.request_id from public.pharmacy_request_items i where i.id = new.request_item_id);
  return new;
end;
$$;
create trigger settle_deferral after insert on public.invoice_care_supplies
  for each row execute function app.settle_supplies_deferral();

-- La même consultation ne se facture pas deux fois : deux caisses, ou un écran resté ouvert.
create or replace function app.check_visit_invoice_line()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_used    text;
begin
  if app.billing_visit_change_id() is not null
     or not exists (select 1 from public.service_catalog c where c.id = new.service_id
                    and (c.category = 'CONSULTATION' or exists (select 1 from public.visit_types v where v.service_catalog_id = c.id))) then
    return new;
  end if;
  select i.* into v_invoice from public.invoices i where i.id = new.invoice_id;
  if v_invoice.encounter_id is not null then
    select i.invoice_number into v_used from app.visit_invoices(v_invoice.encounter_id) i
    join public.invoice_sources x on x.invoice_id = i.id and x.encounter_id = v_invoice.encounter_id
    join public.invoice_items it on it.invoice_id = i.id and it.service_id = new.service_id
    where i.id <> v_invoice.id and (not i.is_grouped or x.service_id = new.service_id)
    limit 1;
    if found then
      raise exception 'La consultation de cette venue est déjà facturée (%).', v_used using errcode = '22023';
    end if;
  elsif not app.billing_without_encounter() and v_invoice.emergency_visit_id is null then
    -- Sans venue, alors qu'une consultation « à encaisser plus tard » attend : elle serait réclamée deux fois.
    select e.encounter_number into v_used from public.encounters e
    where e.patient_id = v_invoice.patient_id and e.facility_id = v_invoice.facility_id
      and exists (select 1 from public.payment_deferrals d where d.encounter_id = e.id)
      and app.visit_is_unbilled(e)
    order by e.arrived_at limit 1;
    if found then
      raise exception 'Ce patient a déjà une consultation à régler (%) : facturez-la depuis la caisse, « À facturer, par patient ».', v_used
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
create trigger check_visit_line before insert on public.invoice_items
  for each row when (app.billing_group() is null) execute function app.check_visit_invoice_line();

-- Le complément n'a de sens qu'avec la consultation qu'il complète : il s'annule d'abord.
create or replace function app.guard_visit_complement()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_number text;
begin
  select k.invoice_number into v_number
  from public.invoice_sources x
  join public.visit_type_changes c on c.encounter_id = x.encounter_id and c.invoice_id <> new.id
  join public.invoices k on k.id = c.invoice_id and k.status <> 'CANCELLED'
  where x.invoice_id = new.id
    and exists (select 1 from app.visit_invoices(x.encounter_id) i where i.id = new.id)
  limit 1;
  if found then
    raise exception 'Un complément de cette consultation est facturé (%) : annulez ou remboursez d''abord ce complément.', v_number
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_visit_complement before update of status on public.invoices
  for each row when (new.status = 'CANCELLED' and old.status <> 'CANCELLED') execute function app.guard_visit_complement();

-- -----------------------------------------------------------------------------
-- 3. Fonctions existantes : facture lue par invoice_sources, accord de la caisse accepté
--    (le reste de chaque fonction est inchangé)
-- -----------------------------------------------------------------------------
-- Facture d'une venue ou d'une demande : par invoice_sources, qui couvre aussi les factures groupées.

create or replace function app.lab_order_is_paid(p_order_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (select 1 from app.invoices_of(p_order_id) i where i.status = 'PAID')
      or exists (select 1 from public.lab_orders o where o.id = p_order_id and app.payment_is_deferred(o.encounter_id, o.id))
$function$;

comment on function app.lab_order_is_paid is 'Demande d''examens réglée, ou à encaisser plus tard avec l''accord de la caisse : le prélèvement peut se faire.';

create or replace function app.imaging_payment(p_order_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select app.payment_or_deferred(coalesce(
    (select case when i.status = 'PAID' and exists (select 1 from public.invoice_waivers w
                                                    where w.invoice_id = i.id and w.status = 'GRANTED') then 'WAIVED'
                 when i.status = 'PAID' then 'PAID'
                 when exists (select 1 from public.invoice_waivers w
                              where w.invoice_id = i.id and w.status = 'REQUESTED') then 'WAIVER_PENDING'
                 else 'DUE' end
     from app.invoices_of(p_order_id) i where i.status <> 'CANCELLED'), 'NOT_BILLED'),
    exists (select 1 from public.imaging_orders o where o.id = p_order_id and app.payment_is_deferred(o.encounter_id, o.id)))
$function$;

create or replace function app.lock_lab_order_for_billing(p_order_id uuid, p_request_id uuid)
 RETURNS lab_orders
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_row     public.lab_orders;
  v_invoice public.invoices;
begin
  v_row := app.lock_lab_order(p_order_id, 'billing.create', 'Vous n''avez pas le droit de facturer dans cet établissement.');

  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.lab_order_id is distinct from p_order_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % de ces examens a été annulée entre-temps : rouvrez la facturation depuis la caisse.',
          v_invoice.invoice_number using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  if v_row.status = 'CANCELLED' then
    raise exception 'Cette demande d''examens a été annulée : rien à facturer.' using errcode = '22023';
  end if;
  select i.* into v_invoice from app.invoices_of(p_order_id) i
  where i.status <> 'CANCELLED';
  if found then
    raise exception 'Ces examens sont déjà facturés (%).', v_invoice.invoice_number using errcode = '22023';
  end if;
  return v_row;
end;
$function$;

create or replace function app.lock_imaging_order_for_billing(p_order_id uuid, p_request_id uuid)
 RETURNS imaging_orders
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_row     public.imaging_orders;
  v_invoice public.invoices;
begin
  v_row := app.lock_imaging_order(p_order_id, 'billing.create', 'Vous n''avez pas le droit de facturer dans cet établissement.');
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.imaging_order_id is distinct from p_order_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % de ces examens a été annulée entre-temps : rouvrez la facturation depuis la caisse.',
          v_invoice.invoice_number using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette demande d''imagerie a été annulée : rien à facturer.' using errcode = '22023';
  end if;
  select i.* into v_invoice from app.invoices_of(p_order_id) i where i.status <> 'CANCELLED';
  if found then
    raise exception 'Ces examens sont déjà facturés (%).', v_invoice.invoice_number using errcode = '22023';
  end if;
  return v_row;
end;
$function$;

create or replace function app.guard_cancelled_lab_order_invoice()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_status text;
begin
  if tg_table_name = 'invoice_waivers' and new.status not in ('REQUESTED', 'GRANTED') then
    return new;
  end if;
  select o.status into v_status from public.invoice_sources x join public.lab_orders o on o.id = x.lab_order_id
  where x.invoice_id = new.invoice_id
  order by o.status = 'CANCELLED' desc
  for share of o;
  if v_status = 'CANCELLED' then
    raise exception 'Cette demande d''examens a été annulée : elle ne s''encaisse plus.' using errcode = '22023';
  end if;
  if exists (
       select 1 from public.invoice_sources i
       join public.lab_order_items it on it.lab_order_id = i.lab_order_id and it.status = 'NOT_DONE'
       join public.lab_tests t on t.id = it.lab_test_id
       join public.invoice_items l on l.invoice_id = i.invoice_id and l.service_id = t.service_catalog_id
       where i.invoice_id = new.invoice_id) then
    raise exception 'Un examen de cette facture n''a pas été réalisé : le directeur financier l''annule, puis refaites la facture sans cet examen.'
      using errcode = '22023';
  end if;
  return new;
end;
$function$;

create or replace function app.guard_cancelled_imaging_invoice()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_status text;
begin
  if tg_table_name = 'invoice_waivers' and new.status not in ('REQUESTED', 'GRANTED') then
    return new;
  end if;
  select o.status into v_status from public.invoice_sources x join public.imaging_orders o on o.id = x.imaging_order_id
  where x.invoice_id = new.invoice_id
  order by o.status = 'CANCELLED' desc
  for share of o;
  if v_status = 'CANCELLED' then
    raise exception 'Cette demande d''imagerie a été annulée : elle ne s''encaisse plus.' using errcode = '22023';
  end if;
  if exists (
       select 1 from public.invoice_sources i
       join public.imaging_order_items it on it.imaging_order_id = i.imaging_order_id and it.status = 'NOT_DONE'
       join public.imaging_exams e on e.id = it.imaging_exam_id
       join public.invoice_items l on l.invoice_id = i.invoice_id and l.service_id = e.service_catalog_id
       where i.invoice_id = new.invoice_id) then
    raise exception 'Un examen de cette facture n''a pas été réalisé : le directeur financier l''annule, puis refaites la facture sans cet examen.'
      using errcode = '22023';
  end if;
  return new;
end;
$function$;

create or replace function app.emergency_items(p_visit_id uuid, p_until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with cares as materialized (
    select c.care_id, c.care_type, row_number() over (partition by c.care_type order by c.performed_at, c.care_id) as rank
    from app.unbilled_emergency_cares(p_visit_id, p_until) c
  )
  select jsonb_build_object(
    'consultation', exists (
      select 1 from public.emergency_visits v
      where v.id = p_visit_id and v.status <> 'CANCELLED' and v.care_started_at <= coalesce(p_until, 'infinity')
        and not exists (select 1 from public.invoice_emergency_items x
                        where x.visit_id = v.id and x.emergency_care_id is null and not x.released)
        -- Venu de la salle d'attente, consultation déjà facturée à l'accueil.
        and not exists (select 1 from public.invoice_sources x join public.invoices i on i.id = x.invoice_id
                        join public.invoice_items it on it.invoice_id = i.id
                        join public.service_catalog s on s.id = it.service_id and s.category = 'CONSULTATION'
                        where x.encounter_id = any (v.previous_encounter_ids || v.encounter_id) and i.status <> 'CANCELLED'
                          and (not i.is_grouped or it.service_id = x.service_id))),
    'cares', (select coalesce(jsonb_agg(jsonb_build_object('id', c.care_id, 'care_type', c.care_type)), '[]'::jsonb)
              from cares c where c.rank <= 100),
    'remaining', (select count(*) from cares c where c.rank > 100))
$function$;

create or replace function app.one_open_invoice_per_encounter()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_number text;
begin
  if new.encounter_id is not null then
    select i.invoice_number into v_number from app.invoices_of(new.encounter_id) i
    where i.status = 'ISSUED' and i.id <> new.id
    limit 1;
    if found then
      raise exception 'Cette venue a déjà une facture à payer (%) : encaissez le reste ou faites-la annuler.', v_number
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function app.visit_price_gap(p_encounter_id uuid)
 RETURNS visit_type_changes
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select x.* from (
    select c.* from public.visit_type_changes c
    where c.encounter_id = p_encounter_id order by c.changed_at desc, c.id limit 1) x
  join public.encounters e on e.id = x.encounter_id and e.status <> 'CANCELLED'
  where x.price_gap <> 0
    and app.paid_consultations(x.encounter_id) = x.paid_amount
    and exists (select 1 from app.invoices_of(x.encounter_id) i where i.status = 'PAID')
    -- Pris en charge aux urgences depuis : sa consultation est celle des urgences.
    and not exists (select 1 from public.emergency_visits v
                    where v.patient_id = x.patient_id and v.status <> 'CANCELLED'
                      and (v.care_started_at is not null or (v.status = 'WAITING' and not v.resumed_encounter))
                      and x.encounter_id = any (v.previous_encounter_ids || v.encounter_id))
$function$;

create or replace function app.patient_unbilled(p_patient_id uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select array_remove(array[
    -- Venue urgente passée devant la caisse, ou facture annulée. Les urgences comptent leur consultation elles-mêmes.
    case when exists (
      select 1 from public.encounters e
      where e.patient_id = p_patient_id
        and (exists (select 1 from public.consultations c where c.encounter_id = e.id and c.status <> 'ABANDONED')
             or (exists (select 1 from public.antenatal_visits a where a.encounter_id = e.id)
                 and exists (select 1 from public.payment_deferrals d where d.encounter_id = e.id)))
        and app.visit_is_unbilled(e))
      then 'consultation' end,
    -- Urgence réorientée après paiement : elle voit le médecin avant de payer la différence.
    case when exists (
      select 1 from public.consultations c
      where c.patient_id = p_patient_id and c.status <> 'ABANDONED' and (app.due_visit_complement(c.encounter_id)).id is not null)
      then 'complément de consultation' end,
    case when exists (
      select 1 from public.emergency_visits v
      where v.patient_id = p_patient_id and v.status <> 'CANCELLED'
        and app.stay_lines_payable(app.emergency_lines(v.organization_id, app.emergency_items(v.id)), v.patient_id, app.org_today(v.organization_id)))
      then 'passage aux urgences' end,
    case when exists (
      select 1 from public.admissions a
      where a.patient_id = p_patient_id
        and app.stay_lines_payable(app.stay_lines(a.organization_id, app.stay_items(a.id)), a.patient_id, app.org_today(a.organization_id)))
      then 'hospitalisation' end,
    case when exists (
      select 1 from public.surgeries s
      where s.patient_id = p_patient_id and s.status in ('IN_PROGRESS', 'COMPLETED', 'CLOSED')
        and not exists (select 1 from public.invoices i where i.surgery_id = s.id and i.status <> 'CANCELLED'))
      then 'intervention au bloc' end,
    case when exists (
      select 1 from public.deliveries d
      where d.patient_id = p_patient_id and app.delivery_desk_billable(d)
        and not exists (select 1 from public.invoices i where i.delivery_id = d.id and i.status <> 'CANCELLED'))
      then 'accouchement' end,
    case when exists (
      select 1 from public.lab_orders o
      where o.patient_id = p_patient_id and o.status in ('IN_PROGRESS', 'PARTIAL', 'COMPLETED')
        and exists (select 1 from public.lab_order_items x where x.lab_order_id = o.id and x.status not in ('PENDING', 'NOT_DONE'))
        and not exists (select 1 from app.invoices_of(o.id) i where i.status <> 'CANCELLED'))
      then 'examens de laboratoire' end,
    case when exists (
      select 1 from public.imaging_orders o
      where o.patient_id = p_patient_id and o.status in ('IN_PROGRESS', 'PARTIAL', 'COMPLETED')
        and exists (select 1 from public.imaging_order_items x where x.imaging_order_id = o.id and x.status <> 'NOT_DONE'
                      and (x.status <> 'PENDING' or exists (select 1 from public.imaging_performances f where f.imaging_order_item_id = x.id)))
        and not exists (select 1 from app.invoices_of(o.id) i where i.status <> 'CANCELLED'))
      then 'examens de radiologie' end,
    -- Seuls les articles remis comptent, comme pour une demande close : ce qui est validé mais jamais remis n'est pas dû.
    case when exists (
      select 1 from public.pharmacy_requests r
      join public.pharmacy_request_items i on i.request_id = r.id
      join public.pharmacy_products p on p.id = i.product_id
      join public.service_catalog c on c.id = p.service_catalog_id
      where r.patient_id = p_patient_id and r.status in ('APPROVED', 'PARTIALLY_SERVED', 'SERVED', 'CLOSED')
        and app.supplies_price_applies(c, r.requested_at)
        and app.care_supplies_to_bill_quantity(i, 'CLOSED') > 0)
      then 'articles de soins' end
  ], null)
$function$;

create or replace function app.guard_unpaid_care_supplies()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_req     public.pharmacy_requests;
  v_paid    integer;
  v_product text;
begin
  if new.quantity_served <= old.quantity_served then
    return new;
  end if;
  select r.* into v_req from public.pharmacy_requests r where r.id = new.request_id;
  if v_req.patient_id is null or v_req.priority = 'URGENT' or v_req.surgery_id is not null or v_req.delivery_id is not null
     or not exists (select 1 from public.pharmacy_products p join public.service_catalog c on c.id = p.service_catalog_id
                    where p.id = new.product_id and app.supplies_price_applies(c, v_req.requested_at))
     or exists (select 1 from public.admissions a
                where a.patient_id = v_req.patient_id and a.facility_id = v_req.facility_id
                  and a.status in ('ADMITTED', 'DISCHARGE_ORDERED'))
     or exists (select 1 from public.emergency_visits v
                where v.patient_id = v_req.patient_id and v.facility_id = v_req.facility_id
                  and v.status in ('WAITING', 'IN_CARE')) then
    return new;
  end if;
  -- À encaisser plus tard, avec l'accord de la caisse.
  if app.payment_is_deferred(v_req.encounter_id, v_req.id) then
    return new;
  end if;
  select coalesce(sum(s.quantity), 0) into v_paid
  from public.invoice_care_supplies s join public.invoices i on i.id = s.invoice_id
  where s.request_item_id = new.id and not s.released and i.status = 'PAID';
  if v_paid < new.quantity_served then
    select p.name into v_product from public.pharmacy_products p where p.id = new.product_id;
    raise exception '% : % sur % payés. Envoyez le patient à la caisse avant la remise. Si c''est une urgence, demandez au service de refaire la demande en urgent.',
      v_product, v_paid, new.quantity_served using errcode = '22023';
  end if;
  return new;
end;
$function$;

create or replace function public.cancel_emergency_visit(p_visit_id uuid, p_expected_updated_at timestamp with time zone, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row    public.emergency_visits;
  v_reason text;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.register', 'emergency.triage'],
                                    'Vous n''avez pas le droit d''annuler une arrivée.', p_expected_updated_at);
  v_reason := app.hospitalization_reason(p_reason, 200);
  if v_row.status <> 'WAITING' then
    raise exception 'Ce patient est déjà pris en charge, ou son passage est terminé.' using errcode = '22023';
  end if;
  -- Un patient trié disparaîtrait du tableau : c'est à un soignant de l'annuler.
  if (v_row.triage_level is not null or exists (
        select 1 from public.vital_signs s where s.encounter_id = v_row.encounter_id and s.status = 'ACTIVE'
          and s.recorded_at >= v_row.created_at))
     and not app.has_permission('emergency.triage', v_row.facility_id) then
    raise exception 'Ce patient a déjà été examiné : demandez à l''infirmier d''annuler son arrivée.' using errcode = '42501';
  end if;
  if not v_row.resumed_encounter
     and exists (select 1 from app.invoices_of(v_row.encounter_id) i where i.status <> 'CANCELLED') then
    raise exception 'Cette venue a déjà une facture : notez plutôt le départ du patient.' using errcode = '22023';
  end if;
  update public.emergency_visits
  set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = v_row.id
  returning * into v_row;
  if v_row.resumed_encounter then
    -- Le patient attendait déjà en consultation : il retrouve sa place dans sa file.
    update public.encounters set priority = coalesce(v_row.previous_priority, 'NORMAL') where id = v_row.encounter_id;
    insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority, enqueued_at,
                                      requeued_at, no_show_count, previous_ticket_id)
    select t.organization_id, t.facility_id, t.encounter_id, t.patient_id, t.queue_id, t.priority, t.enqueued_at, t.requeued_at,
           t.no_show_count, t.previous_ticket_id
    from public.queue_tickets t where t.id = v_row.withdrawn_ticket_id;
  else
    update public.encounters
    set status = 'CANCELLED', closed_at = now(), cancel_reason = 'Arrivée aux urgences enregistrée par erreur'
    where id = v_row.encounter_id;
    perform app.emit_event('encounter.cancelled', 'encounter', v_row.encounter_id, v_row.facility_id);
  end if;
  perform app.emit_event('emergency.cancelled', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.emergency_visit_result(v_row);
end;
$function$;

create or replace function public.cancel_encounter(p_encounter_id uuid, p_reason text)
 RETURNS encounters
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if exists (select 1 from app.invoices_of(p_encounter_id) i
             where i.status = 'PAID'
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
                         jsonb_build_object('paid', exists (select 1 from app.invoices_of(p_encounter_id) i
                                                            where i.status = 'PAID')));
  return v_encounter;
end;
$function$;

create or replace function public.cancel_lab_order(p_order_id uuid, p_reason text)
 RETURNS lab_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row    public.lab_orders;
  v_reason text := app.clean_text(p_reason);
  v_number text;
begin
  select o.* into v_row from public.lab_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cette demande d''examens est introuvable.' using errcode = 'P0002';
  end if;
  if not (app.has_permission('lab.request', v_row.facility_id) or app.has_permission('lab.collect', v_row.facility_id)) then
    raise exception 'Vous n''avez pas le droit d''annuler une demande d''examens.' using errcode = '42501';
  end if;
  select o.* into v_row from public.lab_orders o where o.id = p_order_id for update;
  if v_reason is null then
    raise exception 'Indiquez le motif de l''annulation.' using errcode = '22023';
  end if;
  if length(v_reason) > 500 then
    raise exception 'Motif : 500 caractères au plus.' using errcode = '22023';
  end if;
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette demande est déjà annulée.' using errcode = '22023';
  end if;
  if v_row.status <> 'REQUESTED' or exists (select 1 from public.lab_samples s where s.lab_order_id = v_row.id) then
    raise exception 'Un prélèvement a déjà été fait : la demande ne s''annule plus.' using errcode = '22023';
  end if;
  -- Toute nouvelle facture passe par le verrou de la demande (pris ci-dessus) : pas de verrou
  -- sur la facture, sinon interblocage avec une dispense décidée au même moment.
  select i.invoice_number into v_number from app.invoices_of(v_row.id) i
  where i.status <> 'CANCELLED';
  if found then
    raise exception 'Cette demande est facturée (%) : le directeur financier doit d''abord annuler la facture.', v_number
      using errcode = '22023';
  end if;
  update public.lab_orders
     set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('lab.order_cancelled', 'lab_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$function$;

create or replace function public.cancel_imaging_order(p_order_id uuid, p_reason text)
 RETURNS imaging_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row    public.imaging_orders;
  v_number text;
begin
  select o.* into v_row from public.imaging_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  v_row := app.lock_imaging_order(
    p_order_id, case when app.has_permission('imaging.perform', v_row.facility_id) then 'imaging.perform' else 'imaging.request' end,
    'Vous n''avez pas le droit d''annuler une demande d''imagerie.');
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette demande est déjà annulée.' using errcode = '22023';
  end if;
  if v_row.status <> 'REQUESTED' then
    raise exception 'Un examen a déjà été réalisé ou noté non réalisé : la demande ne s''annule plus.' using errcode = '22023';
  end if;
  -- Toute nouvelle facture passe par le verrou de la demande (pris ci-dessus).
  select i.invoice_number into v_number from app.invoices_of(v_row.id) i
  where i.status <> 'CANCELLED';
  if found then
    raise exception 'Cette demande est facturée (%) : le directeur financier doit d''abord annuler la facture.', v_number
      using errcode = '22023';
  end if;
  update public.imaging_orders
     set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = app.imaging_reason(p_reason, 'Indiquez le motif de l''annulation.')
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('imaging.order_cancelled', 'imaging_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$function$;

create or replace function public.change_visit_type(p_encounter_id uuid, p_visit_type_id uuid, p_current_type_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_encounter public.encounters;
  v_ticket    public.queue_tickets;
  v_perm      text;
  v_type      public.visit_types;
  v_service   public.service_catalog;
  v_name      text;
  v_paid      bigint := 0;
  v_gap       integer := 0;
  v_cashier   public.queues;
  v_sent      boolean := false;
begin
  select e.* into v_encounter from public.encounters e
  where e.id = p_encounter_id and e.organization_id = app.current_organization_id();
  if v_encounter.id is null then
    raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
  end if;
  -- L'accueil, ou le soignant qui voit l'erreur aux constantes ou en consultation. Pas la caisse : elle encaisse l'écart.
  if v_encounter.facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('queue.manage', v_encounter.facility_id)
             or (app.has_permission('queue.call', v_encounter.facility_id)
                 and (app.has_permission('vitals.create', v_encounter.facility_id)
                      or app.has_permission('consultation.create', v_encounter.facility_id)))) then
    raise exception 'Vous n''avez pas le droit de réorienter un patient.' using errcode = '42501';
  end if;
  select e.* into v_encounter from public.encounters e where e.id = p_encounter_id for update;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est terminée ou annulée.' using errcode = '22023';
  end if;
  if v_encounter.visit_type_id is distinct from p_current_type_id then
    raise exception 'Ce patient vient d''être réorienté par quelqu''un d''autre. Rechargez.' using errcode = '40001';
  end if;
  select v.* into v_type from public.visit_types v
  where v.id = p_visit_type_id and v.organization_id = v_encounter.organization_id and v.is_active;
  select c.* into v_service from public.service_catalog c where c.id = v_type.service_catalog_id and c.is_active;
  if v_service.id is null then
    raise exception 'Choisissez un type de venue proposé.' using errcode = '22023';
  end if;
  if v_type.id = v_encounter.visit_type_id then
    raise exception 'Ce patient a déjà ce type de venue.' using errcode = '22023';
  end if;

  select t.* into v_ticket from public.queue_tickets t
  where t.encounter_id = p_encounter_id and t.status in ('WAITING', 'CALLED', 'IN_SERVICE') for update;
  if v_ticket.id is null then
    raise exception 'Ce patient n''est pas dans la file d''attente (urgences ou hospitalisation).' using errcode = '22023';
  end if;
  if exists (select 1 from public.consultations c where c.encounter_id = p_encounter_id and c.status <> 'ABANDONED')
     or exists (select 1 from public.antenatal_visits a where a.encounter_id = p_encounter_id) then
    raise exception 'La consultation de cette venue est commencée : abandonnez-la d''abord, avec retour dans la file.'
      using errcode = '22023';
  end if;
  select q.serve_permission into v_perm from public.queues q where q.id = v_ticket.queue_id;
  if v_perm = 'payment.create' and v_ticket.status = 'IN_SERVICE' then
    raise exception 'Ce patient est en train de payer : réorientez-le après la caisse.' using errcode = '22023';
  end if;
  if v_perm = 'consultation.create' and v_ticket.status <> 'WAITING' and v_ticket.called_by is distinct from auth.uid() then
    select p.display_name into v_name from public.profiles p where p.id = v_ticket.called_by;
    raise exception 'Ce patient est appelé par % : demandez-lui de le réorienter.', coalesce(v_name, 'un praticien')
      using errcode = '22023';
  end if;
  if exists (select 1 from app.invoices_of(p_encounter_id) i where i.status = 'ISSUED') then
    raise exception 'Une facture de cette venue attend son règlement ou une dispense : terminez-la d''abord à la caisse.'
      using errcode = '22023';
  end if;

  -- Déjà payée ? Écart entre le nouvel acte et les consultations payées, au tarif du patient aujourd'hui.
  if exists (select 1 from app.invoices_of(p_encounter_id) i where i.status = 'PAID') then
    v_paid := app.paid_consultations(p_encounter_id);
    select pl.unit_price - v_paid into v_gap
    from app.price_line(app.applicable_patient_insurance(v_encounter.patient_id, app.org_today(v_encounter.organization_id)),
                        v_service.id, 1) pl;
  end if;

  -- Seule la dernière réorientation compte : un complément pas encore payé est remplacé.
  insert into public.visit_type_changes (organization_id, facility_id, encounter_id, patient_id, from_type_id, to_type_id,
                                         service_catalog_id, price_gap, paid_amount, changed_by)
  values (v_encounter.organization_id, v_encounter.facility_id, p_encounter_id, v_encounter.patient_id,
          v_encounter.visit_type_id, v_type.id, v_service.id, v_gap, v_paid, auth.uid());
  update public.encounters set visit_type_id = v_type.id where id = p_encounter_id;

  if v_perm = 'consultation.create' then
    select q.* into v_cashier from public.queues q
    where q.facility_id = v_encounter.facility_id and q.is_active and q.serve_permission = 'payment.create'
    order by q.step_order limit 1;
    if v_gap > 0 and v_ticket.priority <> 'URGENT' and v_cashier.id is not null then
      -- Le complément se paie avant le médecin, comme la consultation. Une urgence, elle, n'attend pas.
      update public.queue_tickets set status = 'CANCELLED' where id = v_ticket.id;
      insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority, previous_ticket_id)
      values (v_ticket.organization_id, v_ticket.facility_id, p_encounter_id, v_ticket.patient_id, v_cashier.id,
              v_ticket.priority, v_ticket.id);
      v_sent := true;
    elsif v_ticket.status <> 'WAITING' then
      -- Appelé par erreur : il reprend sa place, pour le praticien qui convient.
      update public.queue_tickets
      set status = 'WAITING', called_at = null, called_by = null, started_at = null
      where id = v_ticket.id;
    end if;
  end if;
  -- Les tableaux des autres postes suivent les tickets : on signale le nouveau type tout de suite.
  update public.queue_tickets set updated_at = now()
  where encounter_id = p_encounter_id and status in ('WAITING', 'CALLED', 'IN_SERVICE');

  perform app.emit_event('encounter.reoriented', 'encounter', p_encounter_id, v_encounter.facility_id,
                         jsonb_build_object('visit_type_id', v_type.id));
  -- Aucun montant : les soignants ne voient pas la caisse.
  return jsonb_build_object('visit_type_name', v_type.name, 'sent_to_cashier', v_sent,
                            'price', case when v_gap > 0 then 'TO_PAY' when v_gap < 0 then 'OVERPAID' else 'SAME' end);
end;
$function$;

create or replace function public.complete_ticket(p_ticket_id uuid)
 RETURNS queue_tickets
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ticket  public.queue_tickets;
  v_step    smallint;
  v_next    public.queues;
  v_perm    text;
  v_later   boolean;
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
    -- Richo, 28/12/2026 : ou, si le caissier l'a décidé, il paiera plus tard (defer_visit_payment).
    v_later := app.payment_is_deferred(v_ticket.encounter_id, null);
    -- Verrou partagé : une annulation de facture simultanée attend la fin du passage.
    perform 1 from public.invoices i
    where i.id in (select x.invoice_id from public.invoice_sources x where x.encounter_id = v_ticket.encounter_id)
      and i.status = 'PAID'
    limit 1
    for share;
    if not found and not v_later then
      raise exception 'Ce patient n''a pas encore payé : utilisez « Facturer ».' using errcode = '22023';
    end if;
    if exists (select 1 from app.invoices_of(v_ticket.encounter_id) i
               where i.status = 'ISSUED') then
      raise exception 'Ce patient a encore une facture à payer (dispense en attente ou reste à payer).'
        using errcode = '22023';
    end if;
    if not v_later and (app.due_visit_complement(v_ticket.encounter_id)).id is not null then
      raise exception 'Ce patient a été réorienté : encaissez d''abord le complément de sa consultation.' using errcode = '22023';
    end if;
  end if;
  -- Au poste du médecin, le passage se termine par la signature de la consultation, ou par
  -- une consultation prénatale (CPN) notée pendant la venue.
  if v_perm = 'consultation.create' then
    if not exists (select 1 from public.consultations c
                   where c.encounter_id = v_ticket.encounter_id and c.status = 'SIGNED')
       and not exists (select 1 from public.antenatal_visits v where v.encounter_id = v_ticket.encounter_id) then
      raise exception 'La consultation n''est pas encore signée : utilisez « Consulter ».' using errcode = '22023';
    end if;
    -- Une CPN ne termine pas le passage par-dessus le brouillon d'un médecin.
    if exists (select 1 from public.consultations c
               where c.encounter_id = v_ticket.encounter_id and c.status = 'DRAFT') then
      raise exception 'Une consultation est en cours de rédaction pour cette venue : signez-la d''abord.'
        using errcode = '22023';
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
$function$;

create or replace function public.create_invoice_and_pay(p_patient_id uuid, p_facility_id uuid, p_items jsonb, p_payment_method_id uuid, p_encounter_id uuid DEFAULT NULL::uuid, p_amount_received integer DEFAULT NULL::integer, p_reference text DEFAULT NULL::text, p_complete_ticket_id uuid DEFAULT NULL::uuid, p_expected_total integer DEFAULT NULL::integer, p_request_id uuid DEFAULT NULL::uuid, p_expected_patient_amount integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- Facture liée à un séjour, un forfait ou une demande d'examens : pas de venue.
  if v_encounter_id is null and not app.billing_without_encounter() then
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
    select i.invoice_number into v_used from app.invoices_of(v_encounter_id) i
    where i.status = 'PAID'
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
$function$;

create or replace function public.lab_order_billing(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row     public.lab_orders;
  v_invoice public.invoices;
  v_waived  integer;
  v_pending boolean;
begin
  select o.* into v_row from public.lab_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('lab.view', v_row.facility_id) then
    raise exception 'Cette demande d''examens est introuvable.' using errcode = 'P0002';
  end if;
  select i.* into v_invoice from app.invoices_of(p_order_id) i
  where i.status <> 'CANCELLED';
  if not found then
    return jsonb_build_object('status', app.payment_or_deferred('NOT_BILLED', app.payment_is_deferred(v_row.encounter_id, v_row.id)), 'invoice_number', null);
  end if;
  select coalesce(sum(w.amount) filter (where w.status = 'GRANTED'), 0)::int, bool_or(w.status = 'REQUESTED')
    into v_waived, v_pending
  from public.invoice_waivers w where w.invoice_id = v_invoice.id;
  return jsonb_build_object(
    'status', app.visible_payment_status(app.payment_or_deferred(case when v_invoice.status = 'PAID' and v_waived > 0 then 'WAIVED'
                   when v_invoice.status = 'PAID' then 'PAID'
                   when coalesce(v_pending, false) then 'WAIVER_PENDING'
                   else 'DUE' end, app.payment_is_deferred(v_row.encounter_id, v_row.id)), v_row.facility_id),
    'invoice_number', case when not app.hides_money(v_row.facility_id) then v_invoice.invoice_number end,
    'waived_in_full', not app.hides_money(v_row.facility_id) and v_waived > 0 and v_waived >= v_invoice.patient_amount);
end;
$function$;

create or replace function public.imaging_order_billing(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.imaging_orders;
begin
  select o.* into v_row from public.imaging_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('imaging.view', v_row.facility_id) then
    raise exception 'Cette demande d''imagerie est introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'status', app.visible_payment_status(app.imaging_payment(p_order_id), v_row.facility_id),
    'invoice_number', (select i.invoice_number from app.invoices_of(p_order_id) i
                       where i.status <> 'CANCELLED' and not app.hides_money(v_row.facility_id)));
end;
$function$;

create or replace function public.lab_orders_to_bill(p_facility_id uuid)
 RETURNS TABLE(lab_order_id uuid, order_number character varying, priority character varying, status character varying, requested_at timestamp with time zone, patient_id uuid, patient_number character varying, patient_name text, prescriber_name text, items jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.priority, o.status, o.requested_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         (select jsonb_agg(jsonb_build_object('service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
                                              'insured_price', c.insured_price, 'tax_rate', c.tax_rate,
                                              'service_active', c.is_active)
                           order by t.display_order, t.name)
          from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
          join public.service_catalog c on c.id = t.service_catalog_id
          where i.lab_order_id = o.id and i.status <> 'NOT_DONE')
  from public.lab_orders o
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  where o.facility_id = p_facility_id
    and o.status <> 'CANCELLED'
    and not exists (select 1 from public.invoice_sources x where x.source_id = o.id and not x.released)
    and exists (select 1 from public.lab_order_items i where i.lab_order_id = o.id and i.status <> 'NOT_DONE')
  order by o.priority = 'URGENT' desc, o.status = 'REQUESTED', o.requested_at, o.order_number;
end;
$function$;

create or replace function public.imaging_orders_to_bill(p_facility_id uuid)
 RETURNS TABLE(imaging_order_id uuid, order_number character varying, priority character varying, status character varying, requested_at timestamp with time zone, patient_id uuid, patient_number character varying, patient_name text, prescriber_name text, items jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.priority, o.status, o.requested_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         (select jsonb_agg(jsonb_build_object('service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
                                              'insured_price', c.insured_price, 'tax_rate', c.tax_rate,
                                              'service_active', c.is_active,
                                              'quantity', case when i.side = 'BOTH' then 2 else 1 end)
                           order by e.display_order, e.name)
          from public.imaging_order_items i join public.imaging_exams e on e.id = i.imaging_exam_id
          join public.service_catalog c on c.id = e.service_catalog_id
          where i.imaging_order_id = o.id and i.status <> 'NOT_DONE')
  from public.imaging_orders o
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  where o.facility_id = p_facility_id
    and o.status <> 'CANCELLED'
    and not exists (select 1 from public.invoice_sources x where x.source_id = o.id and not x.released)
    -- Rien n'a pu être réalisé avant paiement : rien à encaisser.
    and exists (select 1 from public.imaging_order_items i where i.imaging_order_id = o.id and i.status <> 'NOT_DONE')
  order by o.priority = 'URGENT' desc, o.status = 'REQUESTED', o.requested_at, o.order_number;
end;
$function$;

create or replace function public.lab_worklist(p_facility_id uuid, p_since date DEFAULT NULL::date)
 RETURNS TABLE(lab_order_id uuid, order_number character varying, priority character varying, status character varying, requested_at timestamp with time zone, completed_at timestamp with time zone, patient_id uuid, patient_number character varying, patient_name text, patient_gender character varying, patient_birth_date date, prescriber_name text, payment text, can_collect boolean, pending_count integer, collected_count integer, entered_count integer, validated_count integer, not_done_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_since date;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('lab.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au laboratoire de cet établissement.' using errcode = '42501';
  end if;
  v_since := coalesce(p_since, app.org_today(app.current_organization_id()));
  return query
  with pay as (
    select o.id,
           app.payment_or_deferred(coalesce((select case when i.status = 'PAID' and exists (select 1 from public.invoice_waivers w
                                                          where w.invoice_id = i.id and w.status = 'GRANTED') then 'WAIVED'
                        when i.status = 'PAID' then 'PAID'
                        when exists (select 1 from public.invoice_waivers w
                                     where w.invoice_id = i.id and w.status = 'REQUESTED') then 'WAIVER_PENDING'
                        else 'DUE' end
            from app.invoices_of(o.id) i where i.status <> 'CANCELLED'), 'NOT_BILLED'),
                                  app.payment_is_deferred(o.encounter_id, o.id)) as payment
    from public.lab_orders o
    where o.facility_id = p_facility_id
      and (o.status in ('REQUESTED', 'IN_PROGRESS', 'PARTIAL')
           or (o.status = 'COMPLETED' and app.org_date(o.organization_id, o.completed_at) >= v_since))
  )
  select o.id, o.order_number, o.priority, o.status, o.requested_at, o.completed_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, pa.gender, pa.birth_date,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         app.visible_payment_status(pay.payment, p_facility_id),
         o.status <> 'COMPLETED' and (o.priority = 'URGENT' or pay.payment in ('PAID', 'WAIVED', 'DEFERRED')),
         (count(*) filter (where i.status = 'PENDING'))::int,
         (count(*) filter (where i.status = 'COLLECTED'))::int,
         (count(*) filter (where i.status = 'ENTERED'))::int,
         (count(*) filter (where i.status = 'VALIDATED'))::int,
         (count(*) filter (where i.status = 'NOT_DONE'))::int
  from pay
  join public.lab_orders o on o.id = pay.id
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  join public.lab_order_items i on i.lab_order_id = o.id
  group by o.id, pa.id, pr.id, pay.payment
  order by o.priority = 'URGENT' desc, o.requested_at, o.order_number;
end;
$function$;

create or replace function public.imaging_worklist(p_facility_id uuid, p_since date DEFAULT NULL::date)
 RETURNS TABLE(imaging_order_id uuid, order_number character varying, priority character varying, status character varying, requested_at timestamp with time zone, scheduled_at timestamp with time zone, completed_at timestamp with time zone, patient_id uuid, patient_number character varying, patient_name text, patient_gender character varying, patient_birth_date date, prescriber_name text, payment text, can_perform boolean, items jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_since date := coalesce(p_since, app.org_today(app.current_organization_id()));
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('imaging.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès à la radiologie de cet établissement.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.priority, o.status, o.requested_at, o.scheduled_at, o.completed_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, pa.gender::varchar, pa.birth_date,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         app.visible_payment_status(pay.payment, p_facility_id),
         exists (select 1 from public.imaging_order_items i where i.imaging_order_id = o.id and i.status = 'PENDING')
           and (o.priority = 'URGENT' or pay.payment in ('PAID', 'WAIVED', 'DEFERRED')),
         (select jsonb_agg(jsonb_build_object('id', i.id, 'name', e.name, 'modality', e.modality, 'side', i.side,
                                              'status', i.status) order by e.display_order, e.name)
          from public.imaging_order_items i join public.imaging_exams e on e.id = i.imaging_exam_id
          where i.imaging_order_id = o.id)
  from public.imaging_orders o
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  cross join lateral (select app.imaging_payment(o.id) as payment) pay
  where o.facility_id = p_facility_id
    and (o.status in ('REQUESTED', 'IN_PROGRESS', 'PARTIAL')
         or (o.status = 'COMPLETED' and app.org_date(o.organization_id, o.completed_at) >= v_since))
  order by o.priority = 'URGENT' desc, coalesce(o.scheduled_at, o.requested_at), o.order_number;
end;
$function$;

create or replace function public.perform_imaging_exam(p_item_id uuid, p_expected_updated_at timestamp with time zone, p_performed_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_side text DEFAULT NULL::text, p_images_count integer DEFAULT NULL::integer, p_dose text DEFAULT NULL::text, p_pregnancy text DEFAULT NULL::text, p_pregnancy_note text DEFAULT NULL::text, p_contrast_product text DEFAULT NULL::text, p_contrast_checked boolean DEFAULT false, p_note text DEFAULT NULL::text)
 RETURNS imaging_order_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item      public.imaging_order_items;
  v_order     public.imaging_orders;
  v_exam      public.imaging_exams;
  v_check     record;
  v_perf_id   uuid;
  v_at        timestamptz;
  v_preg_note text := app.optional_text(p_pregnancy_note, 500, 'Grossesse');
  v_contrast  text := app.optional_text(p_contrast_product, 200, 'Produit de contraste');
  v_note      text := app.optional_text(p_note, 1000, 'Remarque');
begin
  v_item := app.lock_imaging_item(p_item_id, 'imaging.perform', 'Vous n''avez pas le droit de réaliser un examen d''imagerie.',
                                  p_expected_updated_at);
  if v_item.status <> 'PENDING' then
    raise exception '%', case v_item.status when 'NOT_DONE' then 'Cet examen est noté non réalisé.'
                                            else 'Cet examen est déjà réalisé.' end using errcode = '22023';
  end if;
  select o.* into v_order from public.imaging_orders o where o.id = v_item.imaging_order_id;
  select e.* into v_exam from public.imaging_exams e where e.id = v_item.imaging_exam_id;
  if v_order.priority <> 'URGENT' and app.imaging_payment(v_order.id) not in ('PAID', 'WAIVED', 'DEFERRED') then
    raise exception 'Ces examens ne sont pas encore payés : le patient passe d''abord à la caisse.' using errcode = '22023';
  end if;
  v_at := app.past_time(p_performed_at, interval '2 days', 'Examen');
  if v_at < v_order.requested_at - interval '5 minutes' then
    raise exception 'Examen : l''heure est avant la demande.' using errcode = '22023';
  end if;
  if exists (select 1 from public.imaging_performances p
             where p.imaging_order_item_id = v_item.id and p.performed_at > v_at) then
    raise exception 'Examen refait : l''heure est avant celle de l''examen refusé.' using errcode = '22023';
  end if;
  if p_side is distinct from v_item.side then
    raise exception '%', case
        when v_item.side is null then 'Cet examen n''a pas de côté.'
        when p_side is null then 'Confirmez le côté examiné.'
        else 'Côté différent de la demande (' || case v_item.side when 'LEFT' then 'gauche' when 'RIGHT' then 'droit' else 'les deux' end
             || ') : vérifiez avec le patient et le prescripteur.' end
      using errcode = '22023', hint = 'SIDE';
  end if;
  if p_images_count is not null and p_images_count not between 1 and 9999 then
    raise exception 'Nombre d''images : entre 1 et 9999.' using errcode = '22023';
  end if;

  -- Grossesse : question obligatoire avant des rayons X ; oui ou peut-être se justifie.
  if v_exam.uses_radiation then
    select * into v_check from app.imaging_pregnancy(v_order.patient_id);
    if p_pregnancy is not null and p_pregnancy not in ('NO', 'POSSIBLE', 'YES') then
      raise exception 'Grossesse : répondez non, peut-être ou oui.' using errcode = '22023';
    end if;
    if v_check.question and p_pregnancy is null then
      raise exception 'Demandez à la patiente si elle est ou peut être enceinte avant cet examen à rayons X. Si elle ne peut pas répondre, choisissez « peut-être ».'
        using errcode = '22023', hint = 'PREGNANCY';
    end if;
    if v_check.known and p_pregnancy <> 'YES' then
      raise exception 'Une grossesse en cours est suivie à la clinique pour cette patiente : répondez « oui » et indiquez le médecin qui a donné son accord.'
        using errcode = '22023', hint = 'PREGNANCY';
    end if;
    if p_pregnancy in ('POSSIBLE', 'YES') and v_preg_note is null then
      raise exception 'Grossesse possible ou en cours : écrivez pourquoi l''examen est nécessaire et quel médecin a donné son accord.'
        using errcode = '22023', hint = 'PREGNANCY';
    end if;
    if p_pregnancy = 'NO' or p_pregnancy is null then
      v_preg_note := null;
    end if;
  else
    p_pregnancy := null;
    v_preg_note := null;
  end if;

  if v_contrast is not null and not coalesce(p_contrast_checked, false) then
    raise exception 'Avant une injection, vérifiez les allergies et la fonction des reins, puis cochez la case.'
      using errcode = '22023';
  end if;
  if v_exam.uses_contrast and v_contrast is null and v_note is null then
    raise exception 'Cet examen prévoit un produit de contraste : indiquez le produit, ou expliquez dans la remarque pourquoi il n''a pas été injecté.'
      using errcode = '22023';
  end if;

  insert into public.imaging_performances (organization_id, facility_id, imaging_order_item_id, performed_at, performed_by,
                                           side, images_count, dose, pregnancy, pregnancy_note, contrast_product,
                                           contrast_checked, note)
  values (v_item.organization_id, v_item.facility_id, v_item.id, v_at, auth.uid(), v_item.side, p_images_count,
          app.optional_text(p_dose, 100, 'Dose'), p_pregnancy, v_preg_note, v_contrast, v_contrast is not null, v_note)
  returning id into v_perf_id;
  update public.imaging_order_items set status = 'PERFORMED', performance_id = v_perf_id
  where id = v_item.id returning * into v_item;
  perform app.refresh_imaging_order_status(v_order.id);
  perform app.emit_event('imaging.exam_performed', 'imaging_order', v_order.id, v_order.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$function$;

create or replace function public.restore_imaging_item(p_item_id uuid, p_expected_updated_at timestamp with time zone)
 RETURNS imaging_order_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item public.imaging_order_items;
begin
  v_item := app.lock_imaging_item(p_item_id, 'imaging.perform', 'Vous n''avez pas le droit de remettre un examen à faire.',
                                  p_expected_updated_at);
  if v_item.status <> 'NOT_DONE' then
    raise exception 'Cet examen n''est pas noté non réalisé.' using errcode = '22023';
  end if;
  -- Facturée après coup, la demande ne comprend pas cet examen : il n'a pas été payé.
  if exists (select 1 from app.invoices_of(v_item.imaging_order_id) i where i.status <> 'CANCELLED')
     and not exists (
       select 1 from app.invoices_of(v_item.imaging_order_id) i
       join public.invoice_items l on l.invoice_id = i.id
       join public.imaging_exams e on e.service_catalog_id = l.service_id
       where i.status <> 'CANCELLED' and e.id = v_item.imaging_exam_id) then
    raise exception 'Cet examen ne figure pas sur la facture de la demande : faites une nouvelle demande.' using errcode = '22023';
  end if;
  update public.imaging_order_items
     set status = 'PENDING', not_done_reason = null, not_done_at = null, not_done_by = null
   where id = v_item.id returning * into v_item;
  perform app.refresh_imaging_order_status(v_item.imaging_order_id);
  perform app.emit_event('imaging.item_restored', 'imaging_order', v_item.imaging_order_id, v_item.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$function$;

-- Messages qui nommaient les anciennes listes de la caisse, regroupées par patient.

create or replace function app.check_lab_invoice_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_order_id uuid;
begin
  if exists (select 1 from public.lab_tests t where t.service_catalog_id = new.service_id) then
    select i.lab_order_id into v_order_id from public.invoices i where i.id = new.invoice_id;
    if v_order_id is null then
      raise exception 'Un examen de laboratoire se facture depuis sa demande (liste « À facturer, par patient » de la caisse).'
        using errcode = '22023';
    end if;
    if not exists (select 1 from public.lab_order_items it join public.lab_tests t on t.id = it.lab_test_id
                   where it.lab_order_id = v_order_id and t.service_catalog_id = new.service_id) then
      raise exception 'Cet examen ne fait pas partie de la demande facturée.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function app.check_surgery_invoice_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_surgery_id uuid;
begin
  -- Forfait du bloc : catégorie SURGERY OU acte relié à une intervention du catalogue
  -- (changer la catégorie ne permet pas de le facturer à la main).
  if exists (select 1 from public.service_catalog c where c.id = new.service_id and c.category = 'SURGERY')
     or exists (select 1 from public.surgical_procedures p where p.service_catalog_id = new.service_id) then
    select i.surgery_id into v_surgery_id from public.invoices i where i.id = new.invoice_id;
    if v_surgery_id is null then
      raise exception 'Un forfait du bloc se facture depuis l''intervention (liste « À facturer, par patient » de la caisse).'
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
$function$;

create or replace function app.check_night_invoice_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_admission uuid;
  v_emergency uuid;
  v_night     boolean := exists (select 1 from public.room_night_rates r where r.service_catalog_id = new.service_id);
begin
  select i.admission_id, i.emergency_visit_id into v_admission, v_emergency from public.invoices i where i.id = new.invoice_id;
  -- Facture d'un passage aux urgences : sa consultation et ses soins, rien d'autre.
  if v_emergency is not null then
    if not exists (select 1 from public.care_rates r where r.service_catalog_id = new.service_id)
       and not exists (select 1 from public.emergency_rates r where r.service_catalog_id = new.service_id) then
      raise exception 'La facture d''un passage aux urgences ne contient que la consultation et les soins.' using errcode = '22023';
    end if;
    return new;
  end if;
  -- La venue d'un passage pris en charge, ou arrivé directement aux urgences : sa consultation est celle des urgences.
  if v_admission is null and exists (
       select 1 from public.invoices i
       join public.emergency_visits v on v.patient_id = i.patient_id and v.status <> 'CANCELLED'
         and (v.care_started_at is not null or (v.status = 'WAITING' and not v.resumed_encounter))
         and i.encounter_id = any (v.previous_encounter_ids || v.encounter_id)
       join public.service_catalog c on c.id = new.service_id and c.category = 'CONSULTATION'
       where i.id = new.invoice_id) then
    raise exception 'Ce patient est suivi aux urgences : sa consultation se facture depuis « À facturer, par patient ».' using errcode = '22023';
  end if;
  if v_admission is null and exists (
       select 1 from public.invoices i
       join public.emergency_visits v on v.patient_id = i.patient_id and v.facility_id = i.facility_id and v.status <> 'CANCELLED'
       cross join lateral jsonb_array_elements(app.emergency_lines(v.organization_id, app.emergency_items(v.id))) l
       where i.id = new.invoice_id and l.value ->> 'service_id' = new.service_id::text) then
    raise exception 'Ce patient a déjà cet acte à payer pour son passage aux urgences : facturez-le depuis « À facturer, par patient ».'
      using errcode = '22023';
  end if;
  -- Un ancien acte de nuit (remplacé depuis) ne se facture pas non plus à la main.
  if v_admission is null and (v_night or exists (
       select 1 from public.invoice_items it join public.invoices i on i.id = it.invoice_id
       join public.service_catalog c on c.id = it.service_id and c.category = 'HOSPITALIZATION'
       where it.service_id = new.service_id and i.admission_id is not null)) then
    raise exception 'Une nuit d''hospitalisation se facture depuis le séjour (liste « À facturer, par patient » de la caisse).'
      using errcode = '22023';
  end if;
  if v_admission is null and exists (
       select 1 from public.care_rates r
       join public.care_orders o on o.organization_id = r.organization_id and o.care_type = r.care_type
       join public.admissions a on a.id = o.admission_id
       join public.invoices i on i.id = new.invoice_id and i.patient_id = a.patient_id and i.facility_id = a.facility_id
       where r.service_catalog_id = new.service_id
         and exists (select 1 from app.unbilled_cares(a.id) u where u.care_type = r.care_type)) then
    raise exception 'Ce patient a déjà ce soin à payer pour son hospitalisation : facturez-le depuis « À facturer, par patient ».'
      using errcode = '22023';
  end if;
  if v_admission is not null and not v_night
     and not exists (select 1 from public.care_rates r where r.service_catalog_id = new.service_id) then
    raise exception 'La facture d''un séjour ne contient que des nuits et des soins.' using errcode = '22023';
  end if;
  return new;
end;
$function$;

create or replace function app.check_imaging_invoice_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_order_id uuid;
begin
  select i.imaging_order_id into v_order_id from public.invoices i where i.id = new.invoice_id;
  if v_order_id is null then
    if exists (select 1 from public.imaging_exams e where e.service_catalog_id = new.service_id) then
      raise exception 'Un examen d''imagerie se facture depuis sa demande (liste « À facturer, par patient » de la caisse).'
        using errcode = '22023';
    end if;
  elsif not exists (select 1 from public.imaging_order_items it join public.imaging_exams e on e.id = it.imaging_exam_id
                    where it.imaging_order_id = v_order_id and e.service_catalog_id = new.service_id) then
    raise exception 'Cet acte ne fait pas partie de la demande d''imagerie facturée.' using errcode = '22023';
  end if;
  return new;
end;
$function$;

create or replace function app.check_supplies_invoice_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_request uuid := app.billing_care_supplies_request_id();
begin
  if not exists (select 1 from public.pharmacy_products p where p.service_catalog_id = new.service_id) then
    return new;
  end if;
  if v_request is null then
    raise exception 'Un article de soins se facture depuis la demande à la pharmacie (liste « À facturer, par patient »).'
      using errcode = '22023';
  end if;
  if not exists (select 1 from public.pharmacy_request_items i join public.pharmacy_products p on p.id = i.product_id
                 where i.request_id = v_request and p.service_catalog_id = new.service_id) then
    raise exception 'Cet article ne fait pas partie de la demande facturée.' using errcode = '22023';
  end if;
  return new;
end;
$function$;

create or replace function app.check_delivery_invoice_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_delivery_id uuid;
begin
  if exists (select 1 from public.delivery_forfaits f where f.service_catalog_id = new.service_id) then
    select i.delivery_id into v_delivery_id from public.invoices i where i.id = new.invoice_id;
    if v_delivery_id is null then
      raise exception 'Un forfait d''accouchement se facture depuis l''accouchement (liste « À facturer, par patient » de la caisse).'
        using errcode = '22023';
    end if;
    if new.quantity <> 1 or not exists (
         select 1 from public.deliveries d
         join public.delivery_forfaits f on f.organization_id = d.organization_id and f.delivery_mode = d.delivery_mode
         where d.id = v_delivery_id and f.service_catalog_id = new.service_id
           and f.baby_count = app.delivery_baby_count(d.id)) then
      raise exception 'Ce forfait ne correspond pas à l''accouchement facturé.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$function$;

-- -----------------------------------------------------------------------------
-- 4. Consultations à facturer
-- -----------------------------------------------------------------------------
-- Acte du type de la venue, s'il est encore au catalogue.
create or replace function app.visit_service(p_encounter public.encounters)
returns public.service_catalog language sql stable set search_path = ''
as $$
  select c.* from public.visit_types v join public.service_catalog c on c.id = v.service_catalog_id and c.is_active
  where v.id = p_encounter.visit_type_id
$$;

create or replace function public.visits_to_bill(p_facility_id uuid)
returns table (encounter_id uuid, encounter_number text, arrived_at timestamptz, patient_id uuid, patient_number text, patient_name text,
               visit_type_name text, service_id uuid, service_name text, unit_price integer, tax_rate numeric, seen boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select e.id, e.encounter_number::text, e.arrived_at, pa.id, pa.patient_number::text, pa.last_name || ' ' || pa.first_name,
         t.name::text, c.id, c.name::text, c.unit_price, c.tax_rate, w.seen
  from (
    -- La caisse a accepté d'encaisser plus tard (même si elle a retiré son accord depuis), ou le patient a été vu sans facture (urgence, facture annulée).
    select k.id, bool_or(k.seen) as seen from (
      select d.encounter_id as id, false as seen from public.payment_deferrals d
      where d.facility_id = p_facility_id and d.encounter_id is not null
      union all
      select x.encounter_id, true from public.consultations x where x.facility_id = p_facility_id and x.status <> 'ABANDONED'
        and not exists (select 1 from public.invoice_sources f where f.encounter_id = x.encounter_id and not f.released
                          and not exists (select 1 from public.payment_deferrals d where d.encounter_id = x.encounter_id))
      union all
      select a.encounter_id, true from public.antenatal_visits a where a.facility_id = p_facility_id and a.encounter_id is not null
        and not exists (select 1 from public.invoice_sources f where f.encounter_id = a.encounter_id and not f.released
                          and not exists (select 1 from public.payment_deferrals d where d.encounter_id = a.encounter_id))
    ) k group by k.id
  ) w
  join public.encounters e on e.id = w.id and e.facility_id = p_facility_id
  join public.patients pa on pa.id = e.patient_id
  left join public.visit_types t on t.id = e.visit_type_id
  left join lateral app.visit_service(e) c on true
  where app.visit_is_unbilled(e)
  order by e.arrived_at;
end;
$$;
comment on function public.visits_to_bill is 'Consultations à facturer : envoyées par la caisse avant de payer, ou faites sans facture (billing.create).';

-- Articles de soins : avec l'état de la demande (un article déjà remis n'attend plus d'accord).
drop function public.care_supplies_to_bill(uuid);
create function public.care_supplies_to_bill(p_facility_id uuid)
returns table (
  request_id     uuid,
  request_number text,
  requested_at   timestamptz,
  priority       text,
  reason         text,
  patient_id     uuid,
  patient_number text,
  patient_name   text,
  item_count     integer,
  priced_total   integer,
  unpriced_count integer,
  status         text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.can_bill_supplies(p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''encaisser dans cet établissement.' using errcode = '42501';
  end if;
  return query
  with lines as (
    select r.id as rid, p.service_catalog_id as sid, c.unit_price, app.care_supplies_to_bill_quantity(i, r.status) as qty
    from public.pharmacy_requests r
    join public.pharmacy_request_items i on i.request_id = r.id
    join public.pharmacy_products p on p.id = i.product_id
    left join public.service_catalog c on c.id = p.service_catalog_id and app.supplies_price_applies(c, r.requested_at)
    where r.facility_id = p_facility_id and r.patient_id is not null
      and r.status in ('APPROVED', 'PARTIALLY_SERVED', 'SERVED', 'CLOSED')
  )
  select r.id, r.request_number::text, r.requested_at, r.priority::text, r.reason::text, pt.id, pt.patient_number::text,
         upper(pt.last_name) || ' ' || pt.first_name,
         count(*) filter (where l.qty > 0)::integer,
         coalesce(sum(l.qty * l.unit_price) filter (where l.qty > 0 and l.unit_price is not null), 0)::integer,
         count(*) filter (where l.qty > 0 and l.unit_price is null)::integer, r.status::text
  from lines l
  join public.pharmacy_requests r on r.id = l.rid
  join public.patients pt on pt.id = r.patient_id
  group by r.id, pt.id
  having count(*) filter (where l.qty > 0 and l.unit_price is not null) > 0
  order by (r.priority = 'URGENT') desc, r.requested_at;
end;
$$;
comment on function public.care_supplies_to_bill is
  'Demandes à la pharmacie faites pour un patient dont des articles chiffrés restent à encaisser (billing.create).';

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
      -- La liste « À facturer, par patient » : consultations, articles de soins, urgences, laboratoire, radiologie, séjours, bloc, accouchements.
      app.dash_task('to_bill',
        (select count(*) from public.visits_to_bill(p_facility_id))
        + (select count(*) from public.care_supplies_to_bill(p_facility_id))
        + (select count(*) from public.emergencies_to_bill(p_facility_id))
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

-- -----------------------------------------------------------------------------
-- 5. Accord de la caisse
-- -----------------------------------------------------------------------------
create or replace function app.can_defer_payment(p_facility_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  select p_facility_id in (select app.current_facility_ids())
     and app.has_permission('billing.create', p_facility_id) and app.has_permission('payment.create', p_facility_id)
$$;

create or replace function public.defer_visit_payment(p_ticket_id uuid)
returns public.queue_tickets
language plpgsql security definer set search_path = ''
as $$
declare
  v_ticket public.queue_tickets;
  v_new    uuid;
begin
  -- Même ordre de verrous que complete_ticket : la venue, puis le ticket.
  perform 1 from public.encounters e
  where e.id = (select t.encounter_id from public.queue_tickets t
                where t.id = p_ticket_id and t.organization_id = app.current_organization_id())
  for update;
  select t.* into v_ticket from public.queue_tickets t
  join public.queues q on q.id = t.queue_id and q.serve_permission = 'payment.create'
  where t.id = p_ticket_id and t.organization_id = app.current_organization_id();
  if v_ticket.id is null then
    raise exception 'Ce patient n''est pas à la caisse.' using errcode = 'P0002';
  end if;
  if app.can_defer_payment(v_ticket.facility_id) is not true then
    raise exception 'Seule la caisse peut décider d''encaisser plus tard.' using errcode = '42501';
  end if;
  if exists (select 1 from app.invoices_of(v_ticket.encounter_id) i where i.status = 'PAID')
     and (app.due_visit_complement(v_ticket.encounter_id)).id is null then
    raise exception 'Cette venue est déjà payée : utilisez « Déjà payé » dans la file d''attente.' using errcode = '22023';
  end if;
  insert into public.payment_deferrals (organization_id, facility_id, patient_id, encounter_id, deferred_by)
  values (v_ticket.organization_id, v_ticket.facility_id, v_ticket.patient_id, v_ticket.encounter_id, auth.uid())
  on conflict (source_id) where cancelled_at is null do nothing
  returning id into v_new;
  if v_new is not null then
    perform app.emit_event('payment.deferred', 'encounter', v_ticket.encounter_id, v_ticket.facility_id, jsonb_build_object('deferral_id', v_new));
  end if;
  return public.complete_ticket(p_ticket_id);
end;
$$;
comment on function public.defer_visit_payment is 'Le caissier envoie le patient à la suite et l''encaissera plus tard : termine son passage à la caisse (billing.create et payment.create).';

create or replace function public.defer_item_payment(p_kind text, p_source_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_lab      public.lab_orders;
  v_imaging  public.imaging_orders;
  v_supplies public.pharmacy_requests;
  v_facility uuid;
  v_patient  uuid;
  v_org      uuid;
  v_id       uuid;
begin
  if p_kind = 'LAB' then
    v_lab := app.lock_lab_order(p_source_id, 'billing.create', 'Seule la caisse peut décider d''encaisser plus tard.');
    v_org := v_lab.organization_id; v_facility := v_lab.facility_id; v_patient := v_lab.patient_id;
    if v_lab.status = 'CANCELLED' then
      raise exception 'Cette demande a été annulée.' using errcode = '22023';
    end if;
  elsif p_kind = 'IMAGING' then
    v_imaging := app.lock_imaging_order(p_source_id, 'billing.create', 'Seule la caisse peut décider d''encaisser plus tard.');
    v_org := v_imaging.organization_id; v_facility := v_imaging.facility_id; v_patient := v_imaging.patient_id;
    if v_imaging.status = 'CANCELLED' then
      raise exception 'Cette demande a été annulée.' using errcode = '22023';
    end if;
  elsif p_kind = 'SUPPLIES' then
    select r.* into v_supplies from public.pharmacy_requests r
    where r.id = p_source_id and r.organization_id = app.current_organization_id() for update;
    v_org := v_supplies.organization_id; v_facility := v_supplies.facility_id; v_patient := v_supplies.patient_id;
    if v_patient is null or v_supplies.status not in ('APPROVED', 'PARTIALLY_SERVED') then
      raise exception 'Cette demande n''attend pas de paiement.' using errcode = '22023';
    end if;
  else
    raise exception 'Prestation inconnue.' using errcode = '22023';
  end if;
  if app.can_defer_payment(v_facility) is not true then
    raise exception 'Seule la caisse peut décider d''encaisser plus tard.' using errcode = '42501';
  end if;
  if p_kind in ('LAB', 'IMAGING') and exists (select 1 from app.invoices_of(p_source_id) i where i.status = 'PAID') then
    raise exception 'Cette demande est déjà payée.' using errcode = '22023';
  end if;
  insert into public.payment_deferrals (organization_id, facility_id, patient_id, lab_order_id, imaging_order_id, pharmacy_request_id, deferred_by)
  values (v_org, v_facility, v_patient, v_lab.id, v_imaging.id, v_supplies.id, auth.uid())
  on conflict (source_id) where cancelled_at is null do nothing
  returning id into v_id;
  if v_id is null then
    select d.id into v_id from public.payment_deferrals d where d.source_id = p_source_id and d.cancelled_at is null;
  else
    perform app.emit_event('payment.deferred',
                           case p_kind when 'LAB' then 'lab_order' when 'IMAGING' then 'imaging_order' else 'pharmacy_request' end,
                           p_source_id, v_facility, jsonb_build_object('deferral_id', v_id));
  end if;
  return v_id;
end;
$$;
comment on function public.defer_item_payment is 'Le caissier laisse faire des examens ou remettre des articles, à encaisser plus tard (LAB, IMAGING ou SUPPLIES).';

create or replace function public.cancel_payment_deferral(p_deferral_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.payment_deferrals;
begin
  select d.* into v_row from public.payment_deferrals d
  where d.id = p_deferral_id and d.organization_id = app.current_organization_id() for update;
  if v_row.id is null or app.can_defer_payment(v_row.facility_id) is not true then
    raise exception 'Seule la caisse peut retirer cet accord.' using errcode = '42501';
  end if;
  if v_row.cancelled_at is not null then
    return;
  end if;
  update public.payment_deferrals set cancelled_at = now(), cancelled_by = auth.uid() where id = v_row.id;
  perform app.emit_event('payment.deferral_cancelled', 'payment_deferral', v_row.id, v_row.facility_id, '{}'::jsonb);
end;
$$;
comment on function public.cancel_payment_deferral is 'Retire l''accord d''encaisser plus tard : les examens et articles pas encore faits redemandent un paiement.';

-- Prestations pas encore payées que la caisse a accepté d'encaisser plus tard. own = accord donné pour elle seule.
create or replace function public.deferred_payments(p_facility_id uuid)
returns table (source_id uuid, deferral_id uuid, own boolean, deferred_at timestamptz, deferred_by_name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if app.can_defer_payment(p_facility_id) is not true then
    raise exception 'Vous n''avez pas le droit d''encaisser dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select distinct on (x.source_id) x.source_id, d.id, x.own, d.deferred_at, p.display_name::text
  from public.payment_deferrals d
  join public.profiles p on p.id = d.deferred_by
  cross join lateral (
    select d.source_id, true as own
    union all select o.id, false from public.lab_orders o where o.encounter_id = d.encounter_id and o.status <> 'CANCELLED'
    union all select o.id, false from public.imaging_orders o where o.encounter_id = d.encounter_id and o.status <> 'CANCELLED'
    union all select r.id, false from public.pharmacy_requests r where r.encounter_id = d.encounter_id and r.patient_id is not null
  ) x
  where d.facility_id = p_facility_id and d.cancelled_at is null
    -- L'accord d'une venue s'arrête à son paiement : tant qu'il est là, il se montre (et se retire).
    and (x.source_id = d.encounter_id
         or not exists (select 1 from public.invoice_sources f where f.source_id = x.source_id and not f.released))
  order by x.source_id, x.own desc;
end;
$$;
comment on function public.deferred_payments is 'Prestations à encaisser plus tard avec l''accord de la caisse, pas encore facturées.';

-- -----------------------------------------------------------------------------
-- 6. Plusieurs prestations du même patient sur une seule facture, payée en entier
-- -----------------------------------------------------------------------------
create or replace function public.bill_together(
  p_patient_id              uuid,
  p_facility_id             uuid,
  p_sources                 jsonb,
  p_payment_method_id       uuid,
  p_expected_total          integer,
  p_amount_received         integer default null,
  p_reference               text    default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_order     text[] := array['VISIT', 'STAY', 'EMERGENCY', 'SURGERY', 'DELIVERY', 'LAB', 'IMAGING', 'SUPPLIES'];
  v_src       record;
  v_invoice   public.invoices;
  v_visit     public.encounters;
  v_service   public.service_catalog;
  v_stay      public.admissions;
  v_emergency public.emergency_visits;
  v_surgery   public.surgeries;
  v_delivery  public.deliveries;
  v_lab       public.lab_orders;
  v_imaging   public.imaging_orders;
  v_supplies  public.pharmacy_requests;
  v_owner     uuid;
  v_place     uuid;
  v_stay_items      jsonb;
  v_emergency_items jsonb;
  v_supply_lines    jsonb := '[]'::jsonb;
  v_part      jsonb;
  v_lines     jsonb := '[]'::jsonb;
  v_group     jsonb := '[]'::jsonb;
  v_name      text;
  v_result    jsonb;
begin
  if app.can_defer_payment(p_facility_id) is not true then
    raise exception 'Vous n''avez pas le droit de facturer et d''encaisser dans cet établissement.' using errcode = '42501';
  end if;
  -- Verrou sur le patient : un double clic attend ici, puis retrouve la facture déjà faite.
  perform 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org for no key update;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i where i.organization_id = v_org and i.request_id = p_request_id;
    if found then
      if not v_invoice.is_grouped or v_invoice.patient_id <> p_patient_id or v_invoice.issued_by <> auth.uid() then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % a été annulée entre-temps : rouvrez la facturation depuis la caisse.', v_invoice.invoice_number
          using errcode = '22023';
      end if;
      return app.invoice_payment_result(v_invoice.id);
    end if;
  end if;
  if p_expected_total is null then
    raise exception 'Indiquez le total affiché.' using errcode = '22023';
  end if;
  if p_sources is null or jsonb_typeof(p_sources) <> 'array' or jsonb_array_length(p_sources) not between 1 and 30 then
    raise exception 'Cochez de 1 à 30 prestations.' using errcode = '22023';
  end if;
  begin
    if exists (select 1 from jsonb_to_recordset(p_sources) x (kind text, id uuid) where x.id is null or x.kind is null or x.kind <> all (v_order))
       or (select count(*) <> count(distinct x.id) from jsonb_to_recordset(p_sources) x (kind text, id uuid)) then
      raise exception 'Une prestation cochée est inconnue ou en double.' using errcode = '22023';
    end if;
  exception when invalid_text_representation then
    raise exception 'Une prestation cochée est inconnue ou en double.' using errcode = '22023';
  end;
  if exists (select 1 from jsonb_to_recordset(p_sources) x (kind text, id uuid)
             where x.kind in ('STAY', 'EMERGENCY', 'SURGERY', 'DELIVERY') group by x.kind having count(*) > 1) then
    raise exception 'Une facture couvre une seule hospitalisation, un seul passage aux urgences, une seule intervention et un seul accouchement : facturez le deuxième à part.'
      using errcode = '22023';
  end if;

  -- Toujours dans le même ordre : deux caisses ne se bloquent pas l'une l'autre.
  for v_src in select x.kind, x.id from jsonb_to_recordset(p_sources) x (kind text, id uuid)
               order by array_position(v_order, x.kind), x.id loop
    case v_src.kind
      when 'VISIT' then
        select e.* into v_visit from public.encounters e where e.id = v_src.id and e.organization_id = v_org for update;
        v_owner := v_visit.patient_id; v_place := v_visit.facility_id;
        if v_visit.id is not null and not app.visit_is_unbilled(v_visit) then
          raise exception 'La consultation % n''est plus à facturer (déjà facturée, annulée ou suivie aux urgences). Rechargez.', v_visit.encounter_number
            using errcode = '40001';
        end if;
        select s.* into v_service from app.visit_service(v_visit) s;
        if v_visit.id is not null and v_service.id is null then
          raise exception 'La consultation % n''a pas d''acte au catalogue : facturez-la seule.', v_visit.encounter_number using errcode = '22023';
        end if;
        v_part := jsonb_build_array(jsonb_build_object('service_id', v_service.id, 'quantity', 1));
        v_group := v_group || jsonb_build_object('encounter_id', v_src.id, 'service_id', v_service.id);
      when 'STAY' then
        v_stay := app.lock_admission_for_billing(v_src.id, null, p_expected_total);
        v_owner := v_stay.patient_id; v_place := v_stay.facility_id;
        v_stay_items := app.stay_items(v_stay.id, null, null);
        v_part := app.admission_billing_items(app.stay_lines(v_org, v_stay_items));
      when 'EMERGENCY' then
        v_emergency := app.lock_emergency_for_billing(v_src.id, null, p_expected_total);
        v_owner := v_emergency.patient_id; v_place := v_emergency.facility_id;
        v_emergency_items := app.emergency_items(v_emergency.id, null);
        v_part := app.emergency_billing_items(app.emergency_lines(v_org, v_emergency_items));
      when 'SURGERY' then
        v_surgery := app.lock_surgery_for_billing(v_src.id, null);
        v_owner := v_surgery.patient_id; v_place := v_surgery.facility_id;
        if exists (select 1 from app.forfait_advances(v_surgery.id, null)) then
          raise exception 'Une avance a déjà été versée pour cette intervention : facturez-la seule, l''avance sera déduite.' using errcode = '22023';
        end if;
        v_part := app.surgery_forfait_items(v_surgery);
      when 'DELIVERY' then
        v_delivery := app.lock_delivery_for_billing(v_src.id, null);
        v_owner := v_delivery.patient_id; v_place := v_delivery.facility_id;
        if exists (select 1 from app.forfait_advances(null, v_delivery.id)) then
          raise exception 'Une avance a déjà été versée pour cet accouchement : facturez-le seul, l''avance sera déduite.' using errcode = '22023';
        end if;
        v_part := app.delivery_forfait_items(v_delivery);
      when 'LAB' then
        v_lab := app.lock_lab_order_for_billing(v_src.id, null);
        v_owner := v_lab.patient_id; v_place := v_lab.facility_id;
        v_part := app.lab_order_billing_items(v_lab, null);
        v_group := v_group || jsonb_build_object('lab_order_id', v_src.id);
      when 'IMAGING' then
        v_imaging := app.lock_imaging_order_for_billing(v_src.id, null);
        v_owner := v_imaging.patient_id; v_place := v_imaging.facility_id;
        v_part := app.imaging_billing_items(v_imaging, null);
        v_group := v_group || jsonb_build_object('imaging_order_id', v_src.id);
      when 'SUPPLIES' then
        select r.* into v_supplies from public.pharmacy_requests r where r.id = v_src.id and r.organization_id = v_org for update;
        v_owner := v_supplies.patient_id; v_place := v_supplies.facility_id;
        v_part := null;
        if v_supplies.id is not null then
          select jsonb_agg(jsonb_build_object('request_item_id', l.request_item_id, 'service_id', l.service_id, 'quantity', l.quantity)
                           order by l.product_name)
            into v_part
          from public.care_supplies_bill_lines(v_supplies.id) l where l.service_id is not null;
          if v_part is null then
            raise exception 'La demande % n''a plus d''article à encaisser. Rechargez.', v_supplies.request_number using errcode = '40001';
          end if;
          v_supply_lines := v_supply_lines || v_part;
        end if;
    end case;
    if v_owner is distinct from p_patient_id or v_place is distinct from p_facility_id then
      raise exception 'Une prestation cochée ne correspond pas à ce patient.' using errcode = '22023';
    end if;
    v_lines := v_lines || v_part;
  end loop;

  -- Un même acte dans plusieurs prestations : une seule ligne, quantités additionnées.
  select c.name into v_name
  from jsonb_to_recordset(v_lines) l (service_id uuid, quantity integer) join public.service_catalog c on c.id = l.service_id
  group by c.id having sum(l.quantity) > 100 limit 1;
  if found then
    raise exception 'Plus de 100 fois « % » : facturez ces prestations en deux fois.', v_name using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('service_id', m.service_id, 'quantity', m.quantity) order by m.rank) into v_lines
  from (select l.value ->> 'service_id' as service_id, sum((l.value ->> 'quantity')::integer) as quantity, min(l.ordinality) as rank
        from jsonb_array_elements(v_lines) with ordinality l group by 1) m;

  perform set_config('sigap.billing_group', v_group::text, true);
  perform set_config('sigap.billing_admission_id', coalesce(v_stay.id::text, ''), true);
  perform set_config('sigap.billing_emergency_id', coalesce(v_emergency.id::text, ''), true);
  perform set_config('sigap.billing_surgery_id', coalesce(v_surgery.id::text, ''), true);
  perform set_config('sigap.billing_delivery_id', coalesce(v_delivery.id::text, ''), true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => p_patient_id,
    p_facility_id       => p_facility_id,
    p_items             => v_lines,
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_group', '', true);
  perform set_config('sigap.billing_admission_id', '', true);
  perform set_config('sigap.billing_emergency_id', '', true);
  perform set_config('sigap.billing_surgery_id', '', true);
  perform set_config('sigap.billing_delivery_id', '', true);

  if v_stay.id is not null then
    perform app.save_invoice_stay(v_stay, (v_result ->> 'invoice_id')::uuid, v_stay_items);
  end if;
  if v_emergency.id is not null then
    perform app.save_invoice_emergency(v_emergency, (v_result ->> 'invoice_id')::uuid, v_emergency_items);
  end if;
  insert into public.invoice_care_supplies (organization_id, facility_id, invoice_id, request_item_id, quantity)
  select v_org, p_facility_id, (v_result ->> 'invoice_id')::uuid, l.request_item_id, l.quantity
  from jsonb_to_recordset(v_supply_lines) l (request_item_id uuid, quantity integer);
  return v_result;
end;
$$;
comment on function public.bill_together is
  'Facture et encaisse plusieurs prestations du même patient en une fois : [{kind: VISIT, STAY, EMERGENCY, SURGERY, DELIVERY, LAB, IMAGING ou SUPPLIES, id}].';

-- -----------------------------------------------------------------------------
-- 7. Droits d'exécution
-- -----------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
           where p.pronamespace = 'app'::regnamespace and p.proname in
             ('billing_group', 'mark_grouped_invoice', 'save_invoice_sources', 'release_invoice_sources', 'invoices_of',
              'payment_is_deferred', 'payment_or_deferred', 'visit_is_unbilled', 'visit_invoices', 'visit_service', 'settle_payment_deferrals',
              'settle_supplies_deferral', 'check_visit_invoice_line', 'guard_visit_complement', 'can_defer_payment') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in
             ('visits_to_bill', 'care_supplies_to_bill', 'defer_visit_payment', 'defer_item_payment', 'cancel_payment_deferral', 'deferred_payments', 'bill_together') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
