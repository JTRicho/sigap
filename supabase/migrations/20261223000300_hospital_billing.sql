-- =============================================================================
-- Hospitalisation (3e tranche : la facturation du séjour) — note de conception du 23/12/2026.
-- Décidé : chaque soin fait est facturé (question E), pas d'acompte (C), sortie jamais bloquée par un
-- impayé (D). Provisoire : le décompte des nuits (B) et leur ajout aux forfaits (F).
--   * une nuit compte quand minuit est passé, à l'heure de l'organisation ; une nuit au minimum ;
--   * prix = acte du catalogue relié à la catégorie de la chambre où le patient était à minuit ;
--   * pas d'acompte : la caisse facture à tout moment les nuits passées pas encore facturées, donc
--     un séjour peut avoir plusieurs factures ;
--   * un reste à payer est signalé et ne bloque jamais la sortie ;
--   * les nuits s'ajoutent aux forfaits du bloc et de l'accouchement ;
--   * un soin noté « fait » est facturé une fois, au prix de l'acte relié à son type de soin. Un soin non
--     fait ou signalé en erreur ne l'est pas. Le produit de la pharmacie n'est pas facturé à part.
-- Les nuits se calculent à la lecture ; invoice_nights et invoice_cares retiennent ce qui est facturé.
-- Tarif assuré, part de l'assureur, dispense : mêmes règles que les autres actes.
-- Ordre des verrous : patient, hospitalisation, puis session de caisse.
-- =============================================================================

-- Acte du catalogue par catégorie de chambre.
create table public.room_night_rates (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid        not null references public.organizations (id),
  room_type          varchar(20) not null check (room_type in ('WARD', 'DOUBLE', 'PRIVATE', 'VIP', 'INTENSIVE_CARE')),
  service_catalog_id uuid        not null,
  created_at         timestamptz not null default now(),
  created_by         uuid        default auth.uid(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid,
  constraint room_night_rates_type_unique unique (organization_id, room_type),
  constraint room_night_rates_service_unique unique (service_catalog_id),
  constraint room_night_rates_service
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.room_night_rates is 'Acte facturé pour une nuit, par catégorie de chambre ; le prix est celui du catalogue.';
create trigger set_created_by before insert on public.room_night_rates
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.room_night_rates
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.room_night_rates
  for each row execute function app.audit_row('admin');

-- Nuits facturées. released : la facture a été annulée, la nuit est de nouveau à facturer.
create table public.invoice_nights (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        not null,
  -- Vide : nuit gratuite, close au départ sans facture.
  invoice_id      uuid,
  admission_id    uuid        not null,
  -- Date du soir : la nuit du 23 au 24 est la nuit du 23.
  night           date        not null,
  room_type       varchar(20) not null,
  released        boolean     not null default false,
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  constraint invoice_nights_invoice foreign key (invoice_id, facility_id) references public.invoices (id, facility_id),
  constraint invoice_nights_admission
    foreign key (admission_id, facility_id, organization_id) references public.admissions (id, facility_id, organization_id)
);
comment on table public.invoice_nights is 'Nuits d''hospitalisation portées sur une facture ; jamais deux fois la même nuit.';
create unique index invoice_nights_once on public.invoice_nights (admission_id, night) where not released;
create index invoice_nights_invoice_idx on public.invoice_nights (invoice_id);

-- Acte du catalogue par type de soin.
create table public.care_rates (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid        not null references public.organizations (id),
  care_type          varchar(20) not null
                       check (care_type in ('MEDICATION', 'INFUSION', 'DRESSING', 'MONITORING', 'HYGIENE', 'OTHER')),
  service_catalog_id uuid        not null,
  created_at         timestamptz not null default now(),
  created_by         uuid        default auth.uid(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid,
  constraint care_rates_type_unique unique (organization_id, care_type),
  constraint care_rates_service_unique unique (service_catalog_id),
  constraint care_rates_service
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.care_rates is 'Acte facturé pour un soin fait pendant une hospitalisation, par type de soin.';
create trigger set_created_by before insert on public.care_rates
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.care_rates
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.care_rates
  for each row execute function app.audit_row('admin');

-- Soins facturés. released : la facture a été annulée, le soin est de nouveau à facturer.
create table public.invoice_cares (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid        not null references public.organizations (id),
  facility_id         uuid        not null,
  -- Vide : soin gratuit, clos au départ sans facture.
  invoice_id          uuid,
  admission_id        uuid        not null,
  care_performance_id uuid        not null,
  care_type           varchar(20) not null,
  released            boolean     not null default false,
  created_at          timestamptz not null default now(),
  created_by          uuid        default auth.uid(),
  constraint invoice_cares_invoice foreign key (invoice_id, facility_id) references public.invoices (id, facility_id),
  constraint invoice_cares_admission
    foreign key (admission_id, facility_id, organization_id) references public.admissions (id, facility_id, organization_id),
  constraint invoice_cares_performance
    foreign key (care_performance_id, facility_id, organization_id)
    references public.care_performances (id, facility_id, organization_id)
);
comment on table public.invoice_cares is 'Soins d''hospitalisation portés sur une facture ; jamais deux fois le même soin.';
create unique index invoice_cares_once on public.invoice_cares (care_performance_id) where not released;
create index invoice_cares_invoice_idx on public.invoice_cares (invoice_id);
create index invoice_cares_admission_idx on public.invoice_cares (admission_id);

alter table public.care_rates enable row level security;
alter table public.invoice_cares enable row level security;
create policy care_rates_select on public.care_rates
  for select to authenticated using (organization_id = (select app.current_organization_id()));
-- Le type de soin renseigne sur l'état du patient : lecture par les soignants ; la caisse voit les actes
-- sur la facture.
create policy invoice_cares_select on public.invoice_cares
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('hospitalization.view_record', facility_id));
revoke all on public.care_rates, public.invoice_cares from anon;
revoke insert, update, delete, truncate, references, trigger, maintain on public.care_rates, public.invoice_cares
  from authenticated;
grant select on public.care_rates, public.invoice_cares to authenticated;

alter table public.room_night_rates enable row level security;
alter table public.invoice_nights enable row level security;
create policy room_night_rates_select on public.room_night_rates
  for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy invoice_nights_select on public.invoice_nights
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('billing.view', facility_id));
revoke all on public.room_night_rates, public.invoice_nights from anon;
revoke insert, update, delete, truncate, references, trigger, maintain on public.room_night_rates, public.invoice_nights
  from authenticated;
grant select on public.room_night_rates, public.invoice_nights to authenticated;

create or replace function app.guard_invoice_nights()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Les nuits et les soins facturés ne s''effacent pas.' using errcode = '22023';
  end if;
  if old.released or not new.released or (to_jsonb(new) - 'released') <> (to_jsonb(old) - 'released') then
    raise exception 'Une nuit ou un soin facturé ne se modifie pas.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_invoice_nights() from public;
create trigger guard_nights before update or delete on public.invoice_nights
  for each row execute function app.guard_invoice_nights();
create trigger guard_truncate before truncate on public.invoice_nights
  for each statement execute function app.guard_invoice_nights();
create trigger guard_cares before update or delete on public.invoice_cares
  for each row execute function app.guard_invoice_nights();
create trigger guard_truncate before truncate on public.invoice_cares
  for each statement execute function app.guard_invoice_nights();

-- Facture annulée : ses nuits et ses soins redeviennent à facturer.
create or replace function app.release_invoice_nights()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.invoice_nights set released = true where invoice_id = new.id and not released;
  update public.invoice_cares set released = true where invoice_id = new.id and not released;
  return null;
end;
$$;
revoke all on function app.release_invoice_nights() from public;
create trigger release_nights after update of status on public.invoices
  for each row when (new.status = 'CANCELLED' and old.status <> 'CANCELLED')
  execute function app.release_invoice_nights();

-- -----------------------------------------------------------------------------
-- Lien facture → hospitalisation (même mécanisme que le bloc, la maternité et le laboratoire)
-- -----------------------------------------------------------------------------
alter table public.admissions add constraint admissions_invoice_link unique (id, facility_id, patient_id);
alter table public.invoices add column admission_id uuid;
alter table public.invoices add constraint invoices_admission_same_facility
  foreign key (admission_id, facility_id, patient_id) references public.admissions (id, facility_id, patient_id);
alter table public.invoices drop constraint invoices_one_forfait_link;
alter table public.invoices add constraint invoices_one_forfait_link
  check (num_nonnulls(delivery_id, surgery_id, lab_order_id, admission_id) <= 1);
comment on column public.invoices.admission_id is
  'Hospitalisation dont la facture règle des nuits et des soins (rempli seulement par bill_admission / request_admission_waiver).';
create index invoices_admission_idx on public.invoices (admission_id) where admission_id is not null;

create or replace function app.billing_admission_id()
returns uuid
language sql
stable
set search_path = ''
as $$ select nullif(current_setting('sigap.billing_admission_id', true), '')::uuid $$;
revoke all on function app.billing_admission_id() from public;

-- link_admission passe avant les autres déclencheurs de lien et avant one_open_invoice_per_encounter
-- (ordre alphabétique) : la facture n'a pas de venue.
create or replace function app.link_invoice_to_admission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.admission_id := app.billing_admission_id();
  if new.admission_id is not null then
    if not exists (select 1 from public.admissions a
                   where a.id = new.admission_id and a.patient_id = new.patient_id and a.facility_id = new.facility_id) then
      raise exception 'Cette facture ne correspond pas au patient de l''hospitalisation.' using errcode = '22023';
    end if;
    new.encounter_id := null;
  end if;
  return new;
end;
$$;
revoke all on function app.link_invoice_to_admission() from public;
create trigger link_admission before insert on public.invoices
  for each row execute function app.link_invoice_to_admission();

-- L'acte d'une nuit ne figure que sur la facture d'une hospitalisation, qui ne contient que des nuits et des
-- soins. L'acte d'un soin (pansement…) se facture aussi à la main, pour un patient non hospitalisé.
create or replace function app.check_night_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_admission uuid;
  v_night     boolean := exists (select 1 from public.room_night_rates r where r.service_catalog_id = new.service_id);
begin
  -- Un ancien acte de nuit (remplacé depuis) ne se facture pas non plus à la main.
  select i.admission_id into v_admission from public.invoices i where i.id = new.invoice_id;
  if v_admission is null and (v_night or exists (
       select 1 from public.invoice_items it join public.invoices i on i.id = it.invoice_id
       join public.service_catalog c on c.id = it.service_id and c.category = 'HOSPITALIZATION'
       where it.service_id = new.service_id and i.admission_id is not null)) then
    raise exception 'Une nuit d''hospitalisation se facture depuis le séjour (liste « Séjours à encaisser » de la caisse).'
      using errcode = '22023';
  end if;
  if v_admission is null and exists (
       select 1 from public.care_rates r
       join public.care_orders o on o.organization_id = r.organization_id and o.care_type = r.care_type
       join public.admissions a on a.id = o.admission_id
       join public.invoices i on i.id = new.invoice_id and i.patient_id = a.patient_id and i.facility_id = a.facility_id
       where r.service_catalog_id = new.service_id
         and exists (select 1 from app.unbilled_cares(a.id) u where u.care_type = r.care_type)) then
    raise exception 'Ce patient a déjà ce soin à payer pour son hospitalisation : facturez-le depuis « Séjours à encaisser ».'
      using errcode = '22023';
  end if;
  if v_admission is not null and not v_night
     and not exists (select 1 from public.care_rates r where r.service_catalog_id = new.service_id) then
    raise exception 'La facture d''un séjour ne contient que des nuits et des soins.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_night_invoice_line() from public;
create trigger check_night_line before insert on public.invoice_items
  for each row execute function app.check_night_invoice_line();
create index invoice_items_service_idx on public.invoice_items (service_id);

-- Le taux de l'assureur dépend de la catégorie : l'acte d'une nuit reste dans « Hospitalisation », celui
-- d'un soin dans « Soins infirmiers ».
create or replace function app.check_night_service_category()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category <> 'HOSPITALIZATION'
     and exists (select 1 from public.room_night_rates r where r.service_catalog_id = new.id) then
    raise exception 'Cet acte est le prix d''une nuit : il reste dans la catégorie « Hospitalisation ».'
      using errcode = '22023';
  end if;
  if new.category <> 'NURSING' and exists (select 1 from public.care_rates r where r.service_catalog_id = new.id) then
    raise exception 'Cet acte est le prix d''un soin d''hospitalisation : il reste dans la catégorie « Soins infirmiers ».'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_night_service_category() from public;
create trigger check_night_category before update of category on public.service_catalog
  for each row execute function app.check_night_service_category();

-- -----------------------------------------------------------------------------
-- Calcul des nuits
-- -----------------------------------------------------------------------------

-- Nuits d'un séjour, de l'installation au départ (ou au décès, ou à maintenant), avec la catégorie de la
-- chambre à minuit. Entré et sorti le même jour : une nuit, due dès que la sortie est décidée (le
-- patient paie avant de partir).
create or replace function app.admission_nights(p_admission_id uuid)
returns table (night date, room_type varchar)
language sql
stable
set search_path = ''
as $$
  with stay as (
    select a.id, a.status, o.timezone as tz, a.admitted_at at time zone o.timezone as start_local,
           least(a.discharged_at, now(),
                 (select d.died_at from public.discharges d where d.admission_id = a.id and d.status = 'SIGNED'))
             at time zone o.timezone as end_local
    from public.admissions a join public.organizations o on o.id = a.organization_id
    where a.id = p_admission_id and a.status in ('ADMITTED', 'DISCHARGE_ORDERED', 'DISCHARGED')
  ), nights as (
    select s.id, s.tz, d.day::date as night
    from stay s
    cross join lateral generate_series(s.start_local::date::timestamp, s.end_local::date::timestamp - interval '1 day',
                                       interval '1 day') d (day)
    union all
    select s.id, s.tz, s.start_local::date from stay s
    where s.start_local::date >= s.end_local::date and s.status in ('DISCHARGE_ORDERED', 'DISCHARGED')
  )
  select n.night,
         (select ba.room_type from public.bed_assignments ba
          where ba.admission_id = n.id and ba.status <> 'CANCELLED'
          -- Chambre occupée à minuit ; à défaut (sortie le même jour), la dernière avant minuit.
          order by (ba.start_at < (n.night + 1)::timestamp at time zone n.tz) desc, ba.start_at desc
          limit 1)
  from nights n
$$;
revoke all on function app.admission_nights(uuid) from public;

-- Nuits déjà facturées qui ne sont plus dans le séjour (heure d'arrivée ou de départ corrigée après la
-- facture) : le patient les a payées, elles comptent donc pour les plus anciennes nuits non facturées.
create or replace function app.unbilled_nights(p_admission_id uuid)
returns table (night date, room_type varchar)
language sql
stable
set search_path = ''
as $$
  with stay as materialized (select * from app.admission_nights(p_admission_id)),
  billed as materialized (
    select x.night from public.invoice_nights x where x.admission_id = p_admission_id and not x.released
  )
  select n.night, n.room_type from stay n
  where not exists (select 1 from billed b where b.night = n.night)
  order by n.night
  offset (select count(*) from billed b where not exists (select 1 from stay n where n.night = b.night))
$$;
revoke all on function app.unbilled_nights(uuid) from public;

-- Nuits facturées en trop, ou dans une autre catégorie de chambre que celle du séjour. Tant que le
-- patient est là, la nuit en cours compte (sortie décidée, nuit payée, puis sortie annulée).
create or replace function app.mismatched_nights(p_admission_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  with billed as materialized (
    select x.night, x.room_type from public.invoice_nights x where x.admission_id = p_admission_id and not x.released
  ), covered as (
    select n.room_type from app.admission_nights(p_admission_id) n
    where not exists (select 1 from app.unbilled_nights(p_admission_id) u where u.night = n.night)
    union all
    select ba.room_type
    from public.admissions a
    join public.organizations o on o.id = a.organization_id
    join public.bed_assignments ba on ba.admission_id = a.id and ba.status = 'ACTIVE'
    where a.id = p_admission_id and a.status = 'ADMITTED'
      and exists (select 1 from billed b where b.night = (now() at time zone o.timezone)::date)
  )
  select coalesce(sum(greatest(b.n - coalesce(c.n, 0), 0)), 0)::int
  from (select room_type, count(*) as n from billed group by room_type) b
  left join (select room_type, count(*) as n from covered group by room_type) c on c.room_type = b.room_type
$$;
revoke all on function app.mismatched_nights(uuid) from public;

-- Soins faits, pas encore facturés. Un soin facturé puis signalé en erreur est déjà payé : il compte pour
-- le plus ancien soin du même type non facturé (erreur puis ressaisie : rien de plus à payer).
-- p_cares_until : seulement les soins enregistrés jusqu'à cette heure.
create or replace function app.unbilled_cares(p_admission_id uuid, p_cares_until timestamptz default null)
returns table (care_performance_id uuid, care_type varchar, performed_at timestamptz, recorded_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with pending as (
    select p.id, o.care_type, p.performed_at, p.created_at,
           row_number() over (partition by o.care_type order by p.performed_at, p.id) as rank
    from public.care_orders o
    join public.care_performances p on p.care_order_id = o.id and p.status = 'RECORDED' and p.outcome = 'DONE'
    where o.admission_id = p_admission_id
      and (p_cares_until is null or p.created_at <= p_cares_until)
      and not exists (select 1 from public.invoice_cares x where x.care_performance_id = p.id and not x.released)
  )
  select n.id, n.care_type, n.performed_at, n.created_at from pending n
  where n.rank > (select count(*) from public.invoice_cares x
                  join public.care_performances p on p.id = x.care_performance_id and p.status <> 'RECORDED'
                  where x.admission_id = p_admission_id and not x.released and x.care_type = n.care_type)
$$;
revoke all on function app.unbilled_cares(uuid, timestamptz) from public;

-- Soins facturés puis signalés en erreur, sans autre soin du même type pour les compenser.
create or replace function app.mismatched_cares(p_admission_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(greatest(e.n - (
           select count(*) from public.care_orders o
           join public.care_performances p on p.care_order_id = o.id and p.status = 'RECORDED' and p.outcome = 'DONE'
           where o.admission_id = p_admission_id and o.care_type = e.care_type
             and not exists (select 1 from public.invoice_cares y where y.care_performance_id = p.id and not y.released)), 0)), 0)::int
  from (select x.care_type, count(*) as n from public.invoice_cares x
        join public.care_performances p on p.id = x.care_performance_id and p.status <> 'RECORDED'
        where x.admission_id = p_admission_id and not x.released group by x.care_type) e
$$;
revoke all on function app.mismatched_cares(uuid) from public;

-- Ce que porterait la prochaine facture : liste exacte des nuits et des soins, lue en UNE requête. La
-- facture et la trace de ce qu'elle porte partent toutes deux de cette liste : une annulation de facture ou
-- un soin signalé en erreur au même moment ne les fait pas diverger.
--   * 100 nuits au plus, et 100 soins par type (quantité maximale d'une ligne), les plus anciens d'abord ;
--   * remaining : nuits et soins laissés pour une facture suivante par cette limite ;
--   * p_last_night, p_cares_until : ne pas aller au-delà.
create or replace function app.stay_items(p_admission_id uuid, p_last_night date default null, p_cares_until timestamptz default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with nights as materialized (
    select n.night, n.room_type, row_number() over (order by n.night) as rank
    from app.unbilled_nights(p_admission_id) n where p_last_night is null or n.night <= p_last_night
  ), cares as materialized (
    select c.care_performance_id, c.care_type,
           row_number() over (partition by c.care_type order by c.performed_at, c.care_performance_id) as rank
    from app.unbilled_cares(p_admission_id, p_cares_until) c
  )
  select jsonb_build_object(
    'nights', (select coalesce(jsonb_agg(jsonb_build_object('night', n.night, 'room_type', n.room_type)), '[]'::jsonb)
               from nights n where n.rank <= 100),
    'cares', (select coalesce(jsonb_agg(jsonb_build_object('id', c.care_performance_id, 'care_type', c.care_type)), '[]'::jsonb)
              from cares c where c.rank <= 100),
    'remaining', (select count(*) from nights n where n.rank > 100) + (select count(*) from cares c where c.rank > 100))
$$;
revoke all on function app.stay_items(uuid, date, timestamptz) from public;

-- Lignes correspondantes, avec le prix du catalogue : une par catégorie de chambre, puis une par type de
-- soin (sans nommer le type : la caisse voit l'acte du catalogue).
create or replace function app.stay_lines(p_organization_id uuid, p_items jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', 'NIGHT', 'room_type', g.room_type, 'quantity', g.quantity, 'first_night', g.first_night,
             'last_night', g.last_night, 'service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
             'insured_price', c.insured_price, 'tax_rate', c.tax_rate, 'service_active', coalesce(c.is_active, false))
             order by g.first_night, g.room_type)
    from (select x.room_type, count(*)::int as quantity, min(x.night) as first_night, max(x.night) as last_night
          from jsonb_to_recordset(p_items -> 'nights') x (night date, room_type text) group by x.room_type) g
    left join public.room_night_rates r on r.organization_id = p_organization_id and r.room_type = g.room_type
    left join public.service_catalog c on c.id = r.service_catalog_id), '[]'::jsonb)
  || coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', 'CARE', 'quantity', g.quantity, 'service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
             'insured_price', c.insured_price, 'tax_rate', c.tax_rate, 'service_active', coalesce(c.is_active, false))
             order by c.name nulls first)
    from (select x.care_type, count(*)::int as quantity
          from jsonb_to_recordset(p_items -> 'cares') x (id uuid, care_type text) group by x.care_type) g
    left join public.care_rates r on r.organization_id = p_organization_id and r.care_type = g.care_type
    left join public.service_catalog c on c.id = r.service_catalog_id), '[]'::jsonb)
$$;
revoke all on function app.stay_lines(uuid, jsonb) from public;

-- Ces lignes coûtent-elles quelque chose au tarif du patient (assuré ou non) ? Vrai aussi si un prix
-- manque : la caisse doit le voir. Des lignes toutes gratuites ne se facturent pas.
create or replace function app.stay_lines_payable(p_lines jsonb, p_patient_id uuid, p_on date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(bool_or(coalesce(
           (case when t.insured then l.value ->> 'insured_price' else l.value ->> 'unit_price' end)::int, 1) > 0), false)
  from (select app.applicable_patient_insurance(p_patient_id, p_on) is not null as insured) t
  cross join jsonb_array_elements(p_lines) l
$$;
revoke all on function app.stay_lines_payable(jsonb, uuid, date) from public;

-- Nuits dues d'après les seules dates, et nuits facturées, pour tous les séjours d'un établissement : tri
-- rapide avant le calcul exact.
create or replace function app.stay_night_counts(p_facility_id uuid)
returns table (admission_id uuid, due integer, billed integer)
language sql
stable
set search_path = ''
as $$
  select a.id,
         greatest((least(a.discharged_at, now(), d.died_at) at time zone o.timezone)::date
                    - (a.admitted_at at time zone o.timezone)::date,
                  case when a.status = 'ADMITTED' then 0 else 1 end),
         coalesce(b.billed, 0)::int
  from public.admissions a
  join public.organizations o on o.id = a.organization_id
  left join public.discharges d on d.admission_id = a.id and d.status = 'SIGNED'
  left join (select x.admission_id, count(*) as billed from public.invoice_nights x
             where x.facility_id = p_facility_id and not x.released group by x.admission_id) b on b.admission_id = a.id
  where a.facility_id = p_facility_id and a.status in ('ADMITTED', 'DISCHARGE_ORDERED', 'DISCHARGED')
$$;
revoke all on function app.stay_night_counts(uuid) from public;

-- Au départ, si tout ce qui reste est gratuit : clos sans facture. Un prix fixé plus tard ne fait pas
-- réapparaître d'anciens séjours à la caisse.
create or replace function app.close_free_stay()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_items jsonb := app.stay_items(new.id);
begin
  if not app.stay_lines_payable(app.stay_lines(new.organization_id, v_items), new.patient_id, app.org_today(new.organization_id)) then
    perform app.save_invoice_stay(new, null, v_items);
  end if;
  return null;
end;
$$;
revoke all on function app.close_free_stay() from public;
create trigger close_free_stay after update of status on public.admissions
  for each row when (new.status = 'DISCHARGED' and old.status <> 'DISCHARGED')
  execute function app.close_free_stay();

-- Un séjour facturé ne s'annule plus (complète la 2e tranche).
alter function app.admission_cancel_blocker(uuid) rename to admission_care_blocker;
create or replace function app.admission_cancel_blocker(p_admission_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case when exists (select 1 from public.invoices i where i.admission_id = p_admission_id and i.status <> 'CANCELLED')
                then 'Des nuits ou des soins de ce séjour sont déjà facturés : la facture doit d''abord être annulée.'
              else app.admission_care_blocker(p_admission_id) end
$$;
revoke all on function app.admission_cancel_blocker(uuid) from public;

-- =============================================================================
-- create_invoice_and_pay et request_invoice_waiver (redéfinies, sinon identiques à
-- 20261216000300) : pour un séjour, elles ne cherchent PAS la venue en cours du patient.
-- =============================================================================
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
  if v_encounter_id is null and app.billing_surgery_id() is null and app.billing_delivery_id() is null
     and app.billing_lab_order_id() is null and app.billing_admission_id() is null then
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
  if v_encounter_id is null and app.billing_surgery_id() is null and app.billing_delivery_id() is null
     and app.billing_lab_order_id() is null and app.billing_admission_id() is null then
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

-- =============================================================================
-- Caisse
-- =============================================================================

-- Hospitalisation verrouillée pour la facturer (ordre : patient, hospitalisation, session de caisse).
create or replace function app.lock_admission_for_billing(
  p_admission_id uuid, p_request_id uuid, p_expected_total integer)
returns public.admissions
language plpgsql
set search_path = ''
as $$
declare
  v_row     public.admissions;
  v_invoice public.invoices;
begin
  select a.* into v_row from public.admissions a
  where a.id = p_admission_id and a.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer cette hospitalisation.' using errcode = '42501';
  end if;
  perform 1 from public.patients p where p.id = v_row.patient_id for no key update;
  select a.* into v_row from public.admissions a where a.id = p_admission_id for update;
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.admission_id is distinct from p_admission_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % de ce séjour a été annulée entre-temps : rouvrez la facturation depuis la caisse.',
          v_invoice.invoice_number using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  -- Minuit peut passer, ou un soin être noté, entre l'affichage et le paiement : jamais un montant de plus
  -- sans le dire.
  if p_expected_total is null then
    raise exception 'Indiquez le total affiché.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_admission_for_billing(uuid, uuid, integer) from public;

-- Lignes de la facture (une par catégorie de chambre, puis une par type de soin).
create or replace function app.admission_billing_items(p_lines jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_line jsonb;
begin
  if jsonb_array_length(p_lines) = 0 then
    raise exception 'Rien à facturer pour ce séjour.' using errcode = '22023';
  end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    if v_line ->> 'service_id' is null then
      raise exception '%', case v_line ->> 'kind'
        when 'NIGHT' then 'Aucun prix de nuit n''est réglé pour cette catégorie de chambre : prévenez le directeur financier.'
        else 'Aucun prix n''est réglé pour un type de soin de ce séjour : prévenez le directeur financier.' end using errcode = '22023';
    elsif not (v_line ->> 'service_active')::boolean then
      raise exception 'L''acte « % » n''est plus proposé au catalogue des prix : prévenez le directeur financier.',
        v_line ->> 'name' using errcode = '22023';
    end if;
  end loop;
  return (select jsonb_agg(jsonb_build_object('service_id', l.value ->> 'service_id', 'quantity', (l.value ->> 'quantity')::int)
                           order by l.ordinality)
          from jsonb_array_elements(p_lines) with ordinality l);
end;
$$;
revoke all on function app.admission_billing_items(jsonb) from public;

-- Retient les nuits et les soins portés par la facture (sans facture : gratuits, clos au départ).
create or replace function app.save_invoice_stay(p_admission public.admissions, p_invoice_id uuid, p_items jsonb)
returns void
language sql
set search_path = ''
as $$
  insert into public.invoice_nights (organization_id, facility_id, invoice_id, admission_id, night, room_type)
  select p_admission.organization_id, p_admission.facility_id, p_invoice_id, p_admission.id, x.night, x.room_type
  from jsonb_to_recordset(p_items -> 'nights') x (night date, room_type text);
  insert into public.invoice_cares (organization_id, facility_id, invoice_id, admission_id, care_performance_id, care_type)
  select p_admission.organization_id, p_admission.facility_id, p_invoice_id, p_admission.id, x.id, x.care_type
  from jsonb_to_recordset(p_items -> 'cares') x (id uuid, care_type text);
$$;
revoke all on function app.save_invoice_stay(public.admissions, uuid, jsonb) from public;

-- bill_admission : le caissier encaisse la part du patient pour les nuits passées et les soins faits pas
-- encore facturés, dans SA session ouverte (mêmes contrôles que create_invoice_and_pay). p_last_night : dernière
-- nuit affichée ; la famille peut ainsi ne payer qu'une partie des nuits, les plus anciennes d'abord, et
-- le montant reste encaissable si minuit passe pendant le paiement. p_cares_until : de même, soins
-- enregistrés jusqu'à l'heure de l'affichage (colonne as_of de admissions_to_bill).
create or replace function public.bill_admission(
  p_admission_id            uuid,
  p_payment_method_id       uuid,
  p_amount_received         integer default null,
  p_reference               text    default null,
  p_expected_total          integer default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null,
  p_last_night              date    default null,
  p_cares_until             timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.admissions;
  v_replay boolean;
  v_items  jsonb;
  v_result jsonb;
begin
  v_row := app.lock_admission_for_billing(p_admission_id, p_request_id, p_expected_total);
  v_replay := exists (select 1 from public.invoices i where i.organization_id = v_row.organization_id and i.request_id = p_request_id);
  if not v_replay then
    v_items := app.stay_items(v_row.id, p_last_night, p_cares_until);
  end if;
  perform set_config('sigap.billing_admission_id', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => case when v_replay then '[]'::jsonb else app.admission_billing_items(app.stay_lines(v_row.organization_id, v_items)) end,
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_admission_id', '', true);
  if not v_replay then
    perform app.save_invoice_stay(v_row, (v_result ->> 'invoice_id')::uuid, v_items);
  end if;
  return v_result || jsonb_build_object('admission_id', v_row.id);
end;
$$;
comment on function public.bill_admission is
  'Encaisse la part du patient pour les nuits et les soins d''hospitalisation pas encore facturés (billing.create + payment.create).';

-- request_admission_waiver : facture ces nuits et ces soins SANS encaisser et demande une dispense.
create or replace function public.request_admission_waiver(
  p_admission_id            uuid,
  p_reason_type             text,
  p_comment                 text,
  p_expected_total          integer default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null,
  p_last_night              date    default null,
  p_cares_until             timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.admissions;
  v_replay boolean;
  v_items  jsonb;
  v_result jsonb;
begin
  v_row := app.lock_admission_for_billing(p_admission_id, p_request_id, p_expected_total);
  v_replay := exists (select 1 from public.invoices i where i.organization_id = v_row.organization_id and i.request_id = p_request_id);
  if not v_replay then
    v_items := app.stay_items(v_row.id, p_last_night, p_cares_until);
  end if;
  perform set_config('sigap.billing_admission_id', v_row.id::text, true);
  v_result := public.request_invoice_waiver(
    p_patient_id     => v_row.patient_id,
    p_facility_id    => v_row.facility_id,
    p_items          => case when v_replay then '[]'::jsonb else app.admission_billing_items(app.stay_lines(v_row.organization_id, v_items)) end,
    p_reason_type    => p_reason_type,
    p_comment        => p_comment,
    p_expected_total => p_expected_total,
    p_request_id     => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_admission_id', '', true);
  if not v_replay then
    perform app.save_invoice_stay(v_row, (v_result ->> 'invoice_id')::uuid, v_items);
  end if;
  return v_result || jsonb_build_object('admission_id', v_row.id);
end;
$$;
comment on function public.request_admission_waiver is
  'Facture les nuits et les soins sans encaisser et demande une dispense sur la part du patient (billing.create + payment.create).';

-- admissions_to_bill : séjours qui ont des nuits ou des soins à facturer (billing.create). Sorties décidées d'abord :
-- le patient attend pour partir. Jamais le motif ni le compte rendu.
create or replace function public.admissions_to_bill(p_facility_id uuid)
returns table (
  admission_id     uuid,
  admission_number varchar,
  status           varchar,
  admitted_at      timestamptz,
  discharged_at    timestamptz,
  patient_id       uuid,
  patient_number   varchar,
  patient_name     text,
  service_name     varchar,
  -- Une ligne par catégorie de chambre (kind NIGHT, avec les dates), puis une par acte de soin (kind CARE).
  items            jsonb,
  -- Nuits et soins au-delà de 100 par ligne : à encaisser ensuite sur une autre facture.
  remaining        integer,
  -- Heure de lecture, à renvoyer dans p_cares_until.
  as_of            timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return query
  -- D'abord un tri rapide (nuits dues moins nuits facturées, soins sans facture), puis le calcul exact
  -- pour ces seuls séjours (materialized : sinon tous les séjours passés seraient recalculés).
  with candidates as materialized (
    select c.admission_id as id from app.stay_night_counts(p_facility_id) c where c.due > c.billed
    union
    select co.admission_id
    from public.care_performances cp
    join public.care_orders co on co.id = cp.care_order_id
    where cp.facility_id = p_facility_id and cp.status = 'RECORDED' and cp.outcome = 'DONE'
      and not exists (select 1 from public.invoice_cares x where x.care_performance_id = cp.id and not x.released)
  ), listed as materialized (
    select c.id, app.stay_items(c.id) as content from candidates c
  ), priced as materialized (
    select l.id, app.stay_lines(a.organization_id, l.content) as lines, (l.content ->> 'remaining')::int as remaining
    from listed l join public.admissions a on a.id = l.id
  )
  select a.id, a.admission_number, a.status, a.admitted_at, a.discharged_at, pa.id, pa.patient_number,
         (pa.last_name || ' ' || pa.first_name)::text, s.name, l.lines, l.remaining, now()
  from priced l
  join public.admissions a on a.id = l.id
  join public.patients pa on pa.id = a.patient_id
  join public.services s on s.id = a.service_id
  where app.stay_lines_payable(l.lines, a.patient_id, app.org_today(a.organization_id))
  order by case a.status when 'DISCHARGE_ORDERED' then 0 when 'DISCHARGED' then 1 else 2 end, a.admitted_at;
end;
$$;
comment on function public.admissions_to_bill is 'Séjours qui ont des nuits ou des soins à facturer, sorties décidées d''abord (billing.create).';

-- admission_billing : où en est le paiement d'un séjour, pour les soignants (view_record) et la caisse :
-- nuits à facturer, factures à payer. mismatched_nights : nuits facturées qui ne correspondent plus
-- au séjour (heure de départ ou de changement de lit saisie après la facture), à vérifier par la caisse.
create or replace function public.admission_billing(p_admission_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row      public.admissions;
  v_unbilled integer := 0;
  v_cares    integer := 0;
  v_due      integer;
  v_pending  boolean;
begin
  select a.* into v_row from public.admissions a
  where a.id = p_admission_id and a.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('hospitalization.view_record', v_row.facility_id)
             or app.has_permission('billing.view', v_row.facility_id)) then
    raise exception 'Cette hospitalisation est introuvable.' using errcode = 'P0002';
  end if;
  -- Des nuits ou des soins gratuits ne sont pas à facturer.
  if app.stay_lines_payable(app.stay_lines(v_row.organization_id, app.stay_items(v_row.id)), v_row.patient_id, app.org_today(v_row.organization_id)) then
    select count(*)::int into v_unbilled from app.unbilled_nights(v_row.id);
    select count(*)::int into v_cares from app.unbilled_cares(v_row.id);
  end if;
  select coalesce(sum(app.invoice_balance_due(i.id)), 0)::int,
         coalesce(bool_or(exists (select 1 from public.invoice_waivers w
                                  where w.invoice_id = i.id and w.status = 'REQUESTED')), false)
    into v_due, v_pending
  from public.invoices i where i.admission_id = v_row.id and i.status = 'ISSUED';
  return jsonb_build_object(
    'status', case when v_unbilled + v_cares > 0 then 'TO_BILL' when v_pending then 'WAIVER_PENDING' when v_due > 0 then 'DUE'
                   when exists (select 1 from public.invoices i where i.admission_id = v_row.id and i.status = 'PAID')
                     then 'SETTLED'
                   else 'NOTHING_DUE' end,
    'total_nights', (select count(*) from app.admission_nights(v_row.id)),
    'unbilled_nights', v_unbilled,
    'unbilled_cares', v_cares,
    'amount_due', v_due,
    'mismatched_nights', app.mismatched_nights(v_row.id),
    'mismatched_cares', app.mismatched_cares(v_row.id));
end;
$$;
comment on function public.admission_billing is
  'État du paiement d''un séjour (hospitalization.view_record ou billing.view) ; n''empêche jamais la sortie.';

-- stays_to_check : séjours (en cours ou terminés depuis un an) dont des nuits facturées ne correspondent plus
-- au séjour, ou dont des soins facturés ont été signalés en erreur, avec leurs factures (billing.view : la caisse signale, le directeur financier corrige).
create or replace function public.stays_to_check(p_facility_id uuid)
returns table (
  admission_id      uuid,
  admission_number  varchar,
  patient_id        uuid,
  patient_number    varchar,
  patient_name      text,
  mismatched_nights integer,
  mismatched_cares  integer,
  -- Factures actives du séjour qui portent une nuit absente du séjour ou d'une autre catégorie, ou un soin
  -- signalé en erreur : nights = dates, error_cares = nombre de soins en erreur (mismatched_cares ne compte
  -- que ceux qu'aucun autre soin du même type ne remplace).
  invoices          jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir les factures de cet établissement.' using errcode = '42501';
  end if;
  return query
  -- Tri rapide : trop de nuits facturées, chambres de catégories différentes, ou soin facturé en erreur.
  with candidates as materialized (
    select c.admission_id as id from app.stay_night_counts(p_facility_id) c
    where c.billed > 0
      and (c.billed > c.due
           or (select count(distinct t.room_type) from (
                 select ba.room_type from public.bed_assignments ba where ba.admission_id = c.admission_id and ba.status <> 'CANCELLED'
                 union all
                 select x.room_type from public.invoice_nights x where x.admission_id = c.admission_id and not x.released) t) > 1)
    union
    select x.admission_id from public.invoice_cares x
    join public.care_performances p on p.id = x.care_performance_id and p.status <> 'RECORDED'
    where x.facility_id = p_facility_id and not x.released
  ), checked as materialized (
    select c.id, app.mismatched_nights(c.id) as nights, app.mismatched_cares(c.id) as cares from candidates c
  )
  select a.id, a.admission_number, pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, m.nights, m.cares,
         (select jsonb_agg(jsonb_build_object('invoice_id', i.id, 'invoice_number', i.invoice_number,
                                              'nights', coalesce(w.nights, '[]'::jsonb), 'error_cares', coalesce(k.cares, 0))
                           order by i.invoice_number)
          from public.invoices i
          left join lateral (
            select jsonb_agg(x.night order by x.night) as nights from public.invoice_nights x
            where x.invoice_id = i.id and not x.released
              and not exists (select 1 from app.admission_nights(a.id) n where n.night = x.night and n.room_type = x.room_type)) w on true
          left join lateral (
            select count(*)::int as cares from public.invoice_cares x
            join public.care_performances p on p.id = x.care_performance_id and p.status <> 'RECORDED'
            where x.invoice_id = i.id and not x.released) k on true
          where i.admission_id = a.id and (w.nights is not null or k.cares > 0))
  from checked m
  join public.admissions a on a.id = m.id
  join public.patients pa on pa.id = a.patient_id
  where (a.discharged_at is null or a.discharged_at > now() - interval '1 year')
    and exists (select 1 from public.invoices i where i.admission_id = a.id and i.status <> 'CANCELLED')
    and m.nights + m.cares > 0
  order by a.admitted_at desc;
end;
$$;
comment on function public.stays_to_check is 'Séjours dont des nuits ou des soins facturés ne correspondent plus au séjour (billing.view).';

-- set_room_night_rate : relie une catégorie de chambre à un acte « hospitalisation » du catalogue.
create or replace function public.set_room_night_rate(p_room_type text, p_service_catalog_id uuid)
returns public.room_night_rates
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  v_row public.room_night_rates;
begin
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de régler le prix des nuits.' using errcode = '42501';
  end if;
  if p_room_type is null or p_room_type not in ('WARD', 'DOUBLE', 'PRIVATE', 'VIP', 'INTENSIVE_CARE') then
    raise exception 'Choisissez la catégorie de chambre.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.service_catalog c
                 where c.id = p_service_catalog_id and c.organization_id = v_org and c.is_active
                   and c.category = 'HOSPITALIZATION') then
    raise exception 'Choisissez un acte actif de la catégorie « hospitalisation ».' using errcode = '22023';
  end if;
  if exists (select 1 from public.delivery_forfaits f where f.service_catalog_id = p_service_catalog_id)
     or exists (select 1 from public.surgical_procedures sp where sp.service_catalog_id = p_service_catalog_id) then
    raise exception 'Cet acte est déjà le forfait d''un accouchement ou d''une intervention.' using errcode = '22023';
  end if;
  insert into public.room_night_rates (organization_id, room_type, service_catalog_id)
  values (v_org, p_room_type, p_service_catalog_id)
  on conflict (organization_id, room_type) do update set service_catalog_id = excluded.service_catalog_id
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Cet acte sert déjà pour une autre catégorie de chambre.' using errcode = '22023';
end;
$$;
comment on function public.set_room_night_rate is 'Choisit l''acte facturé pour une nuit dans une catégorie de chambre (billing.manage_prices).';

-- set_care_rate : relie un type de soin à un acte « soins infirmiers » du catalogue.
create or replace function public.set_care_rate(p_care_type text, p_service_catalog_id uuid)
returns public.care_rates
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  v_row public.care_rates;
begin
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de régler le prix des soins.' using errcode = '42501';
  end if;
  if p_care_type is null or p_care_type not in ('MEDICATION', 'INFUSION', 'DRESSING', 'MONITORING', 'HYGIENE', 'OTHER') then
    raise exception 'Choisissez le type de soin.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.service_catalog c
                 where c.id = p_service_catalog_id and c.organization_id = v_org and c.is_active
                   and c.category = 'NURSING') then
    raise exception 'Choisissez un acte actif de la catégorie « soins infirmiers ».' using errcode = '22023';
  end if;
  if exists (select 1 from public.delivery_forfaits f where f.service_catalog_id = p_service_catalog_id)
     or exists (select 1 from public.surgical_procedures sp where sp.service_catalog_id = p_service_catalog_id) then
    raise exception 'Cet acte est déjà le forfait d''un accouchement ou d''une intervention.' using errcode = '22023';
  end if;
  insert into public.care_rates (organization_id, care_type, service_catalog_id)
  values (v_org, p_care_type, p_service_catalog_id)
  on conflict (organization_id, care_type) do update set service_catalog_id = excluded.service_catalog_id
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Cet acte sert déjà pour un autre type de soin.' using errcode = '22023';
end;
$$;
comment on function public.set_care_rate is 'Choisit l''acte facturé pour un type de soin (billing.manage_prices).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  public.bill_admission(uuid, uuid, integer, text, integer, uuid, integer, date, timestamptz),
  public.request_admission_waiver(uuid, text, text, integer, uuid, integer, date, timestamptz),
  public.admissions_to_bill(uuid),
  public.admission_billing(uuid),
  public.stays_to_check(uuid),
  public.set_room_night_rate(text, uuid),
  public.set_care_rate(text, uuid)
  from public, anon, service_role;
grant execute on function
  public.bill_admission(uuid, uuid, integer, text, integer, uuid, integer, date, timestamptz),
  public.request_admission_waiver(uuid, text, text, integer, uuid, integer, date, timestamptz),
  public.admissions_to_bill(uuid),
  public.admission_billing(uuid),
  public.stays_to_check(uuid),
  public.set_room_night_rate(text, uuid),
  public.set_care_rate(text, uuid)
  to authenticated;
