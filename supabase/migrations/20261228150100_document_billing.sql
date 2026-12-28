-- =============================================================================
-- Documents médicaux : prix et caisse
--   * chaque document délivré est relié à un acte du catalogue (document_services). L'acte a un
--     prix : une ligne à facturer (document_charges) apparaît à la caisse. Sans prix, prix à
--     fixer, prix 0 ou acte désactivé : gratuit, rien n'apparaît ;
--   * la délivrance n'attend jamais le paiement ;
--   * la caisse voit le nom de l'acte et le numéro du document, jamais son contenu ;
--   * document annulé : plus rien à facturer. Document remplacé : la ligne suit le nouveau, qui
--     n'est jamais facturé une deuxième fois ;
--   * une feuille ratée refaite est gratuite ; un duplicata se facture au plus une fois par jour,
--     et seulement si le patient a eu ce document à payer. Lancé par erreur, il se retire ;
--   * une réquisition de police ou de justice n'est jamais réclamée à la victime ;
--   * un document impayé ne retient pas le corps d'un défunt (patient_unbilled ne change pas).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Catalogue : actes manquants, documents gratuits d'office
-- -----------------------------------------------------------------------------
alter table app.default_services add column is_free boolean not null default false;
comment on column app.default_services.is_free is 'Proposée gratuite d''office (prix 0) au lieu d''arriver avec un prix à fixer.';

insert into app.default_services (code, family_code, category, name) values
  ('CE-GRO', '18-01', 'OTHER', 'Certificat de grossesse'),
  ('CE-ACC', '18-01', 'OTHER', 'Certificat d''accouchement'),
  ('CE-ATR', '18-01', 'OTHER', 'Certificat d''accident du travail'),
  ('CE-RTR', '18-01', 'OTHER', 'Certificat de reprise du travail');
update app.default_services set is_free = true where code in ('AT-HOS', 'AT-PRE', 'AT-SOI', 'CE-DEC', 'CE-GRO', 'CE-ACC');

create table public.document_services (
  organization_id    uuid        not null references public.organizations (id),
  -- Type du document ; FITNESS se partage en sport et travail ; DUPLICATE : feuille imprimée de nouveau.
  document_type      varchar(20) not null
                       check (document_type in ('GENERAL', 'REST', 'HOSPITALIZATION', 'CARE', 'PRESENCE', 'DEATH', 'PREGNANCY', 'DELIVERY',
                                                'FITNESS_SPORT', 'FITNESS_WORK', 'INJURY', 'WORK_ACCIDENT', 'WORK_RETURN',
                                                'MEDICAL_REPORT', 'OPERATIVE_REPORT', 'DUPLICATE')),
  service_catalog_id uuid        not null,
  primary key (organization_id, document_type),
  constraint document_services_service foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id),
  constraint document_services_one_type unique (service_catalog_id)
);
comment on table public.document_services is 'Acte du catalogue qui donne le prix de chaque type de document (rempli par app.load_default_catalog).';
alter table public.document_services enable row level security;
create policy document_services_select on public.document_services for select to authenticated
  using (organization_id = (select app.current_organization_id()));
revoke all on public.document_services from anon, authenticated;
grant select on public.document_services to authenticated;

create or replace function app.load_default_catalog(p_organization_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.service_catalog (organization_id, code, name, category, family_code, unit_price, insured_price, price_to_set)
  select p_organization_id, d.code, d.name, d.category, d.family_code, 0, 0, not d.is_free
  from app.default_services d
  on conflict (organization_id, code) do nothing;
  get diagnostics v_count = row_count;
  insert into public.document_services (organization_id, document_type, service_catalog_id)
  select p_organization_id, m.document_type, c.id
  from (values ('GENERAL', 'CE-MED'), ('REST', 'CE-REP'), ('HOSPITALIZATION', 'AT-HOS'), ('CARE', 'AT-SOI'), ('PRESENCE', 'AT-PRE'),
               ('DEATH', 'CE-DEC'), ('PREGNANCY', 'CE-GRO'), ('DELIVERY', 'CE-ACC'), ('FITNESS_SPORT', 'CE-SPO'), ('FITNESS_WORK', 'CE-PRO'),
               ('INJURY', 'CE-CON'), ('WORK_ACCIDENT', 'CE-ATR'), ('WORK_RETURN', 'CE-RTR'), ('MEDICAL_REPORT', 'DC-CRM'),
               ('OPERATIVE_REPORT', 'DC-CRO'), ('DUPLICATE', 'DC-DUP')) m (document_type, code)
  join public.service_catalog c on c.organization_id = p_organization_id and c.code = m.code
  on conflict do nothing;
  return v_count;
end;
$$;
comment on function app.load_default_catalog is
  'Ajoute à une clinique les prestations par défaut qui lui manquent (prix à fixer, ou gratuites d''office) et relie les documents médicaux à leur acte. Les actes déjà présents ne changent pas.';

-- Cliniques existantes : les documents gratuits d'office, si personne n'a encore fixé leur prix.
update public.service_catalog c set price_to_set = false
from app.default_services d
where d.code = c.code and d.is_free and c.price_to_set and c.unit_price = 0;
do $$
declare
  v_org uuid;
begin
  for v_org in select distinct c.organization_id from public.service_catalog c loop
    perform app.load_default_catalog(v_org);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Lignes à facturer
-- -----------------------------------------------------------------------------
create table public.document_charges (
  id              uuid        primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        not null,
  patient_id      uuid        not null,
  -- Le document valable aujourd'hui : après un remplacement, le nouveau.
  document_id     uuid        not null references public.medical_documents (id),
  -- Rempli : la ligne facture ce duplicata, pas le document.
  print_id        uuid        unique references public.medical_document_prints (id),
  service_id      uuid        not null,
  cancelled_at    timestamptz,
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  constraint document_charges_same_patient unique (id, facility_id, patient_id),
  constraint document_charges_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint document_charges_patient foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint document_charges_service foreign key (service_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.document_charges is
  'Documents médicaux et duplicata payants : une ligne chacun, facturée par bill_document ou bill_together. Le prix se lit au catalogue au moment de la facture.';
create unique index document_charges_one_per_document on public.document_charges (document_id) where print_id is null;
create index document_charges_document_idx on public.document_charges (document_id);
create index document_charges_open_idx on public.document_charges (facility_id) where cancelled_at is null;
create index document_charges_patient_idx on public.document_charges (patient_id) where cancelled_at is null;
create trigger set_created_by before insert on public.document_charges for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.document_charges for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.document_charges for each row execute function app.audit_row('billing');
alter table public.document_charges enable row level security;
create policy document_charges_select on public.document_charges for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('billing.view', facility_id));
revoke all on public.document_charges from anon, authenticated;
grant select on public.document_charges to authenticated;

create function app.document_service_type(p_document public.medical_documents)
returns text language sql immutable set search_path = ''
as $$
  select case when p_document.kind = 'FITNESS' then 'FITNESS_' || (p_document.content -> 'facts' ->> 'purpose') else p_document.kind end
$$;

-- L'acte payant d'un type de document ; aucune ligne = gratuit.
create function app.document_paid_service(p_organization_id uuid, p_type text)
returns uuid language sql stable set search_path = ''
as $$
  select c.id from public.document_services s join public.service_catalog c on c.id = s.service_catalog_id
  where s.organization_id = p_organization_id and s.document_type = p_type
    and c.is_active and not c.price_to_set and greatest(c.unit_price, c.insured_price) > 0
$$;

-- Le patient est venu pour ce document : sa venue se facture déjà avec cet acte.
create function app.document_paid_with_visit(p_document public.medical_documents, p_service_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select 1 from public.encounters e cross join lateral app.visit_service(e) v
    where e.id = coalesce((select c.encounter_id from public.consultations c where c.id = p_document.consultation_id),
                          (select a.encounter_id from public.antenatal_visits a where a.id = p_document.antenatal_visit_id),
                          p_document.encounter_id)
      and v.id = p_service_id)
$$;

-- Ce que coûte un document qui vient d'être signé (null = gratuit).
create function app.document_own_service(p_document public.medical_documents)
returns uuid language sql stable set search_path = ''
as $$
  select x.service_id
  from (select app.document_paid_service(p_document.organization_id, app.document_service_type(p_document)) as service_id) x
  where x.service_id is not null
    -- Repos prescrit pendant les soins : examen de moins de 24 heures, ou séjour en cours ou fini depuis moins de 24 heures.
    and not (p_document.kind = 'REST' and (
      (p_document.content -> 'facts' ->> 'examined_at')::timestamptz > p_document.signed_at - interval '24 hours'
      or exists (select 1 from public.admissions a where a.id = p_document.admission_id
                   and (a.discharged_at is null or a.discharged_at > p_document.signed_at - interval '24 hours'))))
    and p_document.content -> 'facts' ->> 'requisition' is null
    and not app.document_paid_with_visit(p_document, x.service_id)
$$;

create function app.charge_document()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_old     public.medical_documents;
  v_charge  public.document_charges;
  v_service uuid := app.document_own_service(new);
begin
  if new.replaces_id is not null then
    select d.* into v_old from public.medical_documents d where d.id = new.replaces_id;
    select c.* into v_charge from public.document_charges c where c.document_id = v_old.id and c.print_id is null for update;
    if found then
      -- Corriger ne coûte rien de plus : la ligne, payée ou non, suit le nouveau document.
      if exists (select 1 from public.invoice_sources x where x.document_charge_id = v_charge.id and not x.released) then
        update public.document_charges set document_id = new.id, cancelled_at = null where id = v_charge.id;
      elsif app.document_service_type(v_old) <> app.document_service_type(new) then
        update public.document_charges
        set document_id = new.id, service_id = coalesce(v_service, service_id), cancelled_at = case when v_service is null then now() end
        where id = v_charge.id;
      else
        -- L'annulation de l'ancien document vient d'annuler sa ligne : elle revit, sauf si elle portait l'acte d'un autre type.
        update public.document_charges
        set document_id = new.id,
            cancelled_at = case when not exists (select 1 from public.document_services m where m.service_catalog_id = v_charge.service_id
                                                   and m.document_type = app.document_service_type(new)) then now() end
        where id = v_charge.id;
      end if;
      return new;
    end if;
    if app.document_service_type(v_old) = app.document_service_type(new) then
      return new;
    end if;
  end if;
  if v_service is not null then
    insert into public.document_charges (organization_id, facility_id, patient_id, document_id, service_id)
    values (new.organization_id, new.facility_id, new.patient_id, new.id, v_service);
  end if;
  return new;
end;
$$;
create trigger charge_document after insert on public.medical_documents for each row execute function app.charge_document();

create function app.cancel_document_charges()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.document_charges set cancelled_at = now() where document_id = new.id and cancelled_at is null;
  return new;
end;
$$;
create trigger cancel_charges after update of status on public.medical_documents
  for each row when (new.status = 'CANCELLED' and old.status <> 'CANCELLED') execute function app.cancel_document_charges();

-- Un duplicata de ce document serait-il facturé ?
create function app.duplicate_paid_service(p_document public.medical_documents)
returns uuid language sql stable set search_path = ''
as $$
  select app.document_paid_service(p_document.organization_id, 'DUPLICATE')
  where (exists (select 1 from public.document_charges c where c.document_id = p_document.id and c.print_id is null and c.cancelled_at is null)
         or app.document_paid_with_visit(p_document, app.document_paid_service(p_document.organization_id, app.document_service_type(p_document))))
    and not exists (
      select 1 from public.document_charges c join public.organizations o on o.id = c.organization_id
      where c.document_id = p_document.id and c.print_id is not null and c.cancelled_at is null
        and (c.created_at at time zone o.timezone)::date = app.org_today(o.id))
$$;

create function app.charge_document_print()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_doc     public.medical_documents;
  v_service uuid;
begin
  select d.* into v_doc from public.medical_documents d where d.id = new.document_id;
  v_service := app.duplicate_paid_service(v_doc);
  if v_service is not null then
    insert into public.document_charges (organization_id, facility_id, patient_id, document_id, print_id, service_id)
    values (v_doc.organization_id, v_doc.facility_id, v_doc.patient_id, v_doc.id, new.id, v_service);
  end if;
  return new;
end;
$$;
create trigger charge_print after insert on public.medical_document_prints
  for each row when (new.kind = 'DUPLICATE') execute function app.charge_document_print();

-- Duplicata lancé par erreur : retiré tant qu'il n'est pas facturé. L'impression reste inscrite.
create function public.withdraw_duplicate_charge(p_charge_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.document_charges;
  v_doc public.medical_documents;
begin
  select c.* into v_row from public.document_charges c
  where c.id = p_charge_id and c.organization_id = app.current_organization_id() and c.print_id is not null for update;
  select d.* into v_doc from public.medical_documents d where d.id = v_row.document_id;
  if v_doc.id is null or not app.can_read_document(v_doc.kind, v_doc.facility_id) then
    raise exception 'Ce duplicata est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('document.cancel_any', v_doc.facility_id)
     and not exists (select 1 from public.medical_document_prints p where p.id = v_row.print_id and p.printed_by = auth.uid()) then
    raise exception 'Seuls la personne qui a imprimé ce duplicata et le médecin-chef le retirent.' using errcode = '42501';
  end if;
  if exists (select 1 from public.invoice_sources x where x.document_charge_id = v_row.id and not x.released) then
    raise exception 'Ce duplicata est déjà facturé : voyez avec le directeur financier.' using errcode = '22023';
  end if;
  update public.document_charges set cancelled_at = now() where id = v_row.id and cancelled_at is null;
end;
$$;
comment on function public.withdraw_duplicate_charge is 'Retire de la caisse un duplicata lancé par erreur, pas encore facturé (qui l''a imprimé, ou document.cancel_any).';

-- -----------------------------------------------------------------------------
-- 3. Lien facture → document
-- -----------------------------------------------------------------------------
alter table public.invoice_sources add column document_charge_id uuid;
alter table public.invoice_sources alter column source_id set expression as (coalesce(encounter_id, lab_order_id, imaging_order_id, document_charge_id));
alter table public.invoice_sources drop constraint invoice_sources_one_target;
alter table public.invoice_sources add constraint invoice_sources_one_target
  check (num_nonnulls(encounter_id, lab_order_id, imaging_order_id, document_charge_id) = 1);
alter table public.invoice_sources add constraint invoice_sources_document
  foreign key (document_charge_id, facility_id, patient_id) references public.document_charges (id, facility_id, patient_id);
create unique index invoice_sources_one_per_document_charge on public.invoice_sources (document_charge_id)
  where document_charge_id is not null and not released;
comment on table public.invoice_sources is
  'Venues, demandes d''examens et documents médicaux couverts par une facture (une ligne chacun) ; released = facture annulée, donc de nouveau à facturer.';

-- Facture annulée : si le document payé a changé de type entre-temps, la ligne reprend l'acte du document d'aujourd'hui.
create function app.refresh_released_document_charge()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_doc     public.medical_documents;
  v_service uuid;
begin
  select d.* into v_doc from public.document_charges c join public.medical_documents d on d.id = c.document_id
  join public.document_services m on m.service_catalog_id = c.service_id and m.document_type <> app.document_service_type(d)
  where c.id = new.document_charge_id and c.print_id is null and c.cancelled_at is null;
  if found then
    v_service := app.document_own_service(v_doc);
    update public.document_charges set service_id = coalesce(v_service, service_id), cancelled_at = case when v_service is null then now() end
    where id = new.document_charge_id;
  end if;
  return new;
end;
$$;
create trigger refresh_document_charge after update of released on public.invoice_sources
  for each row when (new.released and not old.released and new.document_charge_id is not null) execute function app.refresh_released_document_charge();

create function app.billing_document_charge_id()
returns uuid language sql stable set search_path = ''
as $$ select nullif(current_setting('sigap.billing_document_charge_id', true), '')::uuid $$;

create or replace function app.save_invoice_sources()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.is_grouped then
    insert into public.invoice_sources (organization_id, facility_id, invoice_id, patient_id, encounter_id, lab_order_id, imaging_order_id, document_charge_id, service_id)
    select new.organization_id, new.facility_id, new.id, new.patient_id, x.encounter_id, x.lab_order_id, x.imaging_order_id, x.document_charge_id, x.service_id
    from jsonb_to_recordset(app.billing_group()) x (encounter_id uuid, lab_order_id uuid, imaging_order_id uuid, document_charge_id uuid, service_id uuid);
  elsif app.billing_document_charge_id() is not null then
    insert into public.invoice_sources (organization_id, facility_id, invoice_id, patient_id, document_charge_id)
    values (new.organization_id, new.facility_id, new.id, new.patient_id, app.billing_document_charge_id());
  elsif num_nonnulls(new.encounter_id, new.lab_order_id, new.imaging_order_id) = 1 then
    insert into public.invoice_sources (organization_id, facility_id, invoice_id, patient_id, encounter_id, lab_order_id, imaging_order_id)
    values (new.organization_id, new.facility_id, new.id, new.patient_id, new.encounter_id, new.lab_order_id, new.imaging_order_id);
  end if;
  return new;
end;
$$;

create or replace function app.billing_without_encounter()
returns boolean language sql stable set search_path = ''
as $$
  select app.billing_group() is not null
      or num_nonnulls(app.billing_surgery_id(), app.billing_delivery_id(), app.billing_lab_order_id(),
                      app.billing_admission_id(), app.billing_imaging_order_id(),
                      app.billing_care_supplies_request_id(), app.billing_document_charge_id()) > 0
$$;

-- L'acte d'un document se facture depuis le document délivré, sinon il serait facturé deux fois.
-- Exception : l'acte du type de la venue facturée.
create function app.check_document_invoice_line()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_charge uuid := app.billing_document_charge_id();
begin
  if v_charge is null then
    if exists (select 1 from public.document_services s where s.service_catalog_id = new.service_id)
       and not exists (select 1 from public.invoices i join public.encounters e on e.id = i.encounter_id cross join lateral app.visit_service(e) v
                       where i.id = new.invoice_id and v.id = new.service_id) then
      raise exception 'Un certificat ou une attestation se facture depuis le document délivré (liste « À facturer, par patient » de la caisse).'
        using errcode = '22023';
    end if;
  elsif not exists (select 1 from public.document_charges c where c.id = v_charge and c.service_id = new.service_id) then
    raise exception 'Cet acte n''est pas celui du document facturé.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_document_line before insert on public.invoice_items
  for each row when (app.billing_group() is null) execute function app.check_document_invoice_line();

-- Document annulé : sa facture encore due ne s'encaisse plus et ne reçoit plus de dispense.
create function app.guard_cancelled_document_invoice()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_cancelled timestamptz;
begin
  if tg_table_name = 'invoice_waivers' and new.status not in ('REQUESTED', 'GRANTED') then
    return new;
  end if;
  select c.cancelled_at into v_cancelled from public.invoice_sources x join public.document_charges c on c.id = x.document_charge_id
  where x.invoice_id = new.invoice_id
  order by c.cancelled_at nulls last
  for share of c;
  if v_cancelled is not null then
    raise exception 'Le document de cette facture a été annulé : elle ne s''encaisse plus. Le directeur financier l''annule.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_cancelled_document before insert on public.payment_allocations
  for each row execute function app.guard_cancelled_document_invoice();
create trigger guard_cancelled_document before insert or update of status on public.invoice_waivers
  for each row execute function app.guard_cancelled_document_invoice();

-- Reste à facturer : ni annulée, ni déjà sur une facture, acte proposé, avec un prix pour ce patient (assuré ou non).
create function app.document_charge_is_due(p_charge public.document_charges)
returns boolean language sql stable set search_path = ''
as $$
  select p_charge.cancelled_at is null
     and not exists (select 1 from public.invoice_sources x where x.document_charge_id = p_charge.id and not x.released)
     and exists (select 1 from public.service_catalog c where c.id = p_charge.service_id and c.is_active and not c.price_to_set
                   and case when app.applicable_patient_insurance(p_charge.patient_id, app.org_today(p_charge.organization_id)) is not null
                            then c.insured_price else c.unit_price end > 0)
$$;

create function app.lock_document_charge_for_billing(p_charge_id uuid, p_request_id uuid)
returns public.document_charges language plpgsql set search_path = ''
as $$
declare
  v_row     public.document_charges;
  v_invoice public.invoices;
begin
  select c.* into v_row from public.document_charges c
  where c.id = p_charge_id and c.organization_id = app.current_organization_id() for update;
  if not found or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Ce document à facturer est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('billing.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.is_grouped or not exists (select 1 from public.invoice_sources x where x.invoice_id = v_invoice.id and x.document_charge_id = p_charge_id) then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % de ce document a été annulée entre-temps : rouvrez la facturation depuis la caisse.', v_invoice.invoice_number
          using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if v_row.cancelled_at is not null then
    raise exception 'Ce document a été annulé : rien à facturer.' using errcode = '22023';
  end if;
  select i.* into v_invoice from app.invoices_of(p_charge_id) i where i.status <> 'CANCELLED';
  if found then
    raise exception 'Ce document est déjà facturé (%).', v_invoice.invoice_number using errcode = '22023';
  end if;
  return v_row;
end;
$$;

create function public.bill_document(
  p_charge_id               uuid,
  p_payment_method_id       uuid,
  p_amount_received         integer default null,
  p_reference               text    default null,
  p_expected_total          integer default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_row    public.document_charges;
  v_result jsonb;
begin
  v_row := app.lock_document_charge_for_billing(p_charge_id, p_request_id);
  perform set_config('sigap.billing_document_charge_id', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => jsonb_build_array(jsonb_build_object('service_id', v_row.service_id, 'quantity', 1)),
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_document_charge_id', '', true);
  return v_result;
end;
$$;
comment on function public.bill_document is
  'Encaisse un document médical payant ou un duplicata (billing.create + payment.create).';

create function public.request_document_waiver(
  p_charge_id               uuid,
  p_reason_type             text,
  p_comment                 text,
  p_expected_total          integer default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_row    public.document_charges;
  v_result jsonb;
begin
  v_row := app.lock_document_charge_for_billing(p_charge_id, p_request_id);
  perform set_config('sigap.billing_document_charge_id', v_row.id::text, true);
  v_result := public.request_invoice_waiver(
    p_patient_id     => v_row.patient_id,
    p_facility_id    => v_row.facility_id,
    p_items          => jsonb_build_array(jsonb_build_object('service_id', v_row.service_id, 'quantity', 1)),
    p_reason_type    => p_reason_type,
    p_comment        => p_comment,
    p_expected_total => p_expected_total,
    p_request_id     => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_document_charge_id', '', true);
  return v_result;
end;
$$;
comment on function public.request_document_waiver is
  'Facture un document médical sans encaisser et demande une dispense sur la part du patient (billing.create + payment.create).';

-- Documents sans facture. Le caissier voit le nom de l'acte et le numéro, ni le contenu ni le signataire.
create function public.documents_to_bill(p_facility_id uuid)
returns table (
  charge_id       uuid,
  document_number varchar,
  is_duplicate    boolean,
  issued_at       timestamptz,
  patient_id      uuid,
  patient_number  varchar,
  patient_name    text,
  deceased        boolean,
  service_id      uuid,
  service_name    varchar,
  unit_price      integer,
  insured_price   integer,
  tax_rate        numeric
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select h.id, d.document_number, h.print_id is not null, h.created_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, pa.status = 'DECEASED',
         c.id, c.name, c.unit_price, c.insured_price, c.tax_rate
  from public.document_charges h
  join public.medical_documents d on d.id = h.document_id
  join public.patients pa on pa.id = h.patient_id
  join public.service_catalog c on c.id = h.service_id
  where h.facility_id = p_facility_id and h.cancelled_at is null and app.document_charge_is_due(h)
  order by h.created_at, d.document_number;
end;
$$;
comment on function public.documents_to_bill is 'Documents médicaux et duplicata payants, pas encore facturés (billing.create).';

-- Pour qui lit le document : payé ou non (jamais le montant), et si un nouveau duplicata serait facturé.
create function public.document_billing(p_document_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_doc public.medical_documents;
begin
  select d.* into v_doc from public.medical_documents d
  where d.id = p_document_id and d.organization_id = app.current_organization_id();
  if not found or not app.can_read_document(v_doc.kind, v_doc.facility_id) then
    raise exception 'Ce document est introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'duplicate_charged', v_doc.status = 'ISSUED' and app.duplicate_paid_service(v_doc) is not null,
    'charges', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'is_duplicate', h.print_id is not null, 'charged_at', h.created_at,
                                          'status', app.visible_payment_status(p.status, h.facility_id)) order by h.print_id is not null, h.created_at)
      from public.document_charges h
      cross join lateral (
        select coalesce((select case
            when i.status = 'PAID' and exists (select 1 from public.invoice_waivers w where w.invoice_id = i.id and w.status = 'GRANTED') then 'WAIVED'
            when i.status = 'PAID' then 'PAID'
            when exists (select 1 from public.invoice_waivers w where w.invoice_id = i.id and w.status = 'REQUESTED') then 'WAIVER_PENDING'
            else 'DUE' end
          from app.invoices_of(h.id) i where i.status <> 'CANCELLED'),
          case when app.document_charge_is_due(h) then 'NOT_BILLED' end) as status) p
      where h.document_id = v_doc.id and p.status is not null), '[]'::jsonb));
end;
$$;
comment on function public.document_billing is 'Où en est le paiement d''un document et de ses duplicata, sans montant, pour qui peut le lire.';

-- -----------------------------------------------------------------------------
-- 4. Fonctions reprises de la caisse par patient, avec les documents en plus
-- -----------------------------------------------------------------------------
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
      -- La liste « À facturer, par patient » : consultations, articles de soins, urgences, laboratoire, radiologie, séjours, bloc, accouchements, documents.
      app.dash_task('to_bill',
        (select count(*) from public.visits_to_bill(p_facility_id))
        + (select count(*) from public.care_supplies_to_bill(p_facility_id))
        + (select count(*) from public.emergencies_to_bill(p_facility_id))
        + (select count(*) from public.lab_orders_to_bill(p_facility_id))
        + (select count(*) from public.imaging_orders_to_bill(p_facility_id))
        + (select count(*) from public.admissions_to_bill(p_facility_id))
        + (select count(*) from public.surgeries_to_bill(p_facility_id))
        + (select count(*) from public.deliveries_to_bill(p_facility_id))
        + (select count(*) from public.documents_to_bill(p_facility_id))) || v_closed,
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
  v_order     text[] := array['VISIT', 'STAY', 'EMERGENCY', 'SURGERY', 'DELIVERY', 'LAB', 'IMAGING', 'SUPPLIES', 'DOCUMENT'];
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
  v_document  public.document_charges;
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
      when 'DOCUMENT' then
        v_document := app.lock_document_charge_for_billing(v_src.id, null);
        v_owner := v_document.patient_id; v_place := v_document.facility_id;
        v_part := jsonb_build_array(jsonb_build_object('service_id', v_document.service_id, 'quantity', 1));
        v_group := v_group || jsonb_build_object('document_charge_id', v_src.id);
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
  'Facture et encaisse plusieurs prestations du même patient en une fois : [{kind: VISIT, STAY, EMERGENCY, SURGERY, DELIVERY, LAB, IMAGING, SUPPLIES ou DOCUMENT, id}].';

-- Factures payées dont l'intervention, ou le document (30 derniers jours), a été annulé depuis.
drop function public.refunds_to_order(uuid);
create function public.refunds_to_order(p_facility_id uuid)
returns table (invoice_id uuid, invoice_number text, surgery_number text, document_number text, is_grouped boolean, patient_name text, patient_number text, paid integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('payment.cancel', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''ordonner un remboursement.' using errcode = '42501';
  end if;
  return query
  select i.id, i.invoice_number::text, w.surgery_number, w.document_number, i.is_grouped, pa.last_name || ' ' || pa.first_name, pa.patient_number::text, x.paid
  from (
    select v.id as invoice_id, s.surgery_number::text, null::text as document_number
    from public.invoices v join public.surgeries s on s.id = v.surgery_id and s.status = 'CANCELLED' where v.facility_id = p_facility_id
    union all
    select k.invoice_id, null, string_agg(distinct d.document_number::text, ', ')
    from public.document_charges c join public.invoice_sources k on k.document_charge_id = c.id and not k.released
    join public.medical_documents d on d.id = c.document_id
    where c.facility_id = p_facility_id and c.cancelled_at > now() - interval '30 days'
    group by k.invoice_id) w
  join public.invoices i on i.id = w.invoice_id
  join public.patients pa on pa.id = i.patient_id
  cross join lateral (select sum(a.amount)::integer as paid from public.payment_allocations a where a.invoice_id = i.id and a.status = 'ACTIVE') x
  where i.facility_id = p_facility_id and i.status <> 'CANCELLED' and x.paid > 0
    and not exists (select 1 from public.refunds r where r.invoice_id = i.id and r.status = 'ORDERED')
  order by i.issued_at;
end;
$$;
comment on function public.refunds_to_order is 'Factures payées d''une intervention ou d''un document médical annulé, à faire rembourser (payment.cancel).';

-- -----------------------------------------------------------------------------
-- 5. Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  app.document_service_type(public.medical_documents),
  app.document_paid_service(uuid, text),
  app.document_paid_with_visit(public.medical_documents, uuid),
  app.document_own_service(public.medical_documents),
  app.refresh_released_document_charge(),
  app.charge_document(),
  app.cancel_document_charges(),
  app.duplicate_paid_service(public.medical_documents),
  app.charge_document_print(),
  app.billing_document_charge_id(),
  app.check_document_invoice_line(),
  app.guard_cancelled_document_invoice(),
  app.document_charge_is_due(public.document_charges),
  app.lock_document_charge_for_billing(uuid, uuid)
  from public, anon, authenticated;
revoke all on function
  public.bill_document(uuid, uuid, integer, text, integer, uuid, integer),
  public.request_document_waiver(uuid, text, text, integer, uuid, integer),
  public.documents_to_bill(uuid),
  public.document_billing(uuid),
  public.withdraw_duplicate_charge(uuid),
  public.refunds_to_order(uuid)
  from public, anon;
grant execute on function
  public.bill_document(uuid, uuid, integer, text, integer, uuid, integer),
  public.request_document_waiver(uuid, text, text, integer, uuid, integer),
  public.documents_to_bill(uuid),
  public.document_billing(uuid),
  public.withdraw_duplicate_charge(uuid),
  public.refunds_to_order(uuid)
  to authenticated, service_role;
