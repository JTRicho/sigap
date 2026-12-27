-- =============================================================================
-- Maternité : réponses de Richo au registre des questions (27/12)
--   * n°25 : une patiente suivie sur un autre site de la clinique peut accoucher ici. À l'admission,
--     le suivi de sa grossesse passe au site où elle accouche (l'équipe qui l'accouche voit ainsi
--     son terme, ses risques et ses dépistages). Les CPN restent rattachées au site où elles ont
--     été faites, et restent lisibles par l'équipe qui suit désormais la grossesse.
--   * n°37 : un supplément par enfant en plus (jumeaux, triplés…) s'ajoute au forfait d'accouchement
--     par voie basse. Le supplément est un acte du catalogue des prix (prix fictif, réglable par le
--     directeur financier), relié au forfait par delivery_forfaits (mode EXTRA_BABY).
--   * n°39 : le mode d'accouchement (voie basse simple ou assistée, qui fixe le prix du forfait) se
--     corrige tant que le forfait n'est pas facturé. La correction est tracée par un avenant
--     automatique et le journal d'audit. La césarienne, reliée au bloc, ne se corrige pas ainsi.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- n°25 : la grossesse peut changer de site
-- -----------------------------------------------------------------------------
-- Les CPN, les avenants et les accouchements gardent le site où ils ont eu lieu : leur lien vers la
-- grossesse ne fige plus son site (même organisation et même patiente restent garanties).
alter table public.pregnancies add constraint pregnancies_same_org unique (id, organization_id);

alter table public.antenatal_visits drop constraint antenatal_visits_pregnancy;
alter table public.antenatal_visits add constraint antenatal_visits_pregnancy
  foreign key (pregnancy_id, organization_id) references public.pregnancies (id, organization_id);

alter table public.deliveries drop constraint deliveries_pregnancy;
alter table public.deliveries add constraint deliveries_pregnancy
  foreign key (pregnancy_id, organization_id) references public.pregnancies (id, organization_id);

alter table public.maternity_addenda drop constraint maternity_addenda_pregnancy;
alter table public.maternity_addenda add constraint maternity_addenda_pregnancy
  foreign key (pregnancy_id, organization_id) references public.pregnancies (id, organization_id);

-- Une CPN (et un avenant) se lit au site où elle a été faite ET au site qui suit la grossesse maintenant.
drop policy antenatal_visits_select on public.antenatal_visits;
create policy antenatal_visits_select on public.antenatal_visits
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('maternity.view', facility_id)
              or exists (select 1 from public.pregnancies g
                         where g.id = pregnancy_id and app.has_permission('maternity.view', g.facility_id))));
drop policy maternity_addenda_select on public.maternity_addenda;
create policy maternity_addenda_select on public.maternity_addenda
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('maternity.view', facility_id)
              or exists (select 1 from public.pregnancies g
                         where g.id = pregnancy_id and app.has_permission('maternity.view', g.facility_id))));

-- L'accouchement garde d'où venait la grossesse : une admission close sans naissance (faux travail,
-- erreur) la rend au site et à la référente d'origine.
alter table public.deliveries
  add column pregnancy_from_facility_id uuid references public.facilities (id),
  add column pregnancy_from_referent_id uuid references public.profiles (id);
comment on column public.deliveries.pregnancy_from_facility_id is
  'Site qui suivait la grossesse avant cette admission (vide : déjà suivie ici ou ouverte à l''admission).';

-- admit_for_delivery (redéfinie, sinon identique) : grossesse suivie sur un autre site = son suivi
-- passe au site de l'accouchement (au lieu d'un refus).
create or replace function public.admit_for_delivery(
  p_patient_id        uuid,
  p_facility_id       uuid,
  p_room_id           uuid        default null,
  p_admitted_at       timestamptz default null,
  p_labor_started_at  timestamptz default null,
  p_notes             text        default null,
  p_lmp_date          date        default null,
  p_expected_due_date date        default null,
  p_gravida           integer     default null,
  p_parity            integer     default null,
  p_estimated_weeks   integer     default null
)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_patient   public.patients;
  v_pregnancy public.pregnancies;
  v_from      uuid;
  v_from_referent uuid;
  v_edd       date;
  v_at        timestamptz;
  v_row       public.deliveries;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.record_delivery', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''admettre une patiente en salle de naissance.' using errcode = '42501';
  end if;
  v_patient := app.check_maternity_patient(p_patient_id);
  -- Verrou sur la patiente (même ordre que register_pregnancy), puis sur la grossesse.
  perform 1 from public.patients p where p.id = v_patient.id for no key update;
  select g.* into v_pregnancy from public.pregnancies g
  where g.patient_id = v_patient.id and g.status = 'ONGOING'
  for update;
  perform app.check_no_open_delivery(v_patient.id);
  if v_pregnancy.id is not null
     and num_nonnulls(p_lmp_date, p_expected_due_date, p_gravida, p_parity, p_estimated_weeks) > 0 then
    raise exception 'Cette patiente a déjà un dossier de grossesse : corrigez-le depuis son dossier.' using errcode = '22023';
  end if;
  v_at := app.past_time(p_admitted_at, interval '2 days', 'Heure d''admission');
  if p_labor_started_at is not null then
    if p_labor_started_at > v_at + interval '5 minutes' then
      raise exception 'Début du travail : au plus tard à l''admission (notez-le ensuite sinon).' using errcode = '22023';
    end if;
    if p_labor_started_at < v_at - interval '3 days' then
      raise exception 'Début du travail : trop ancien.' using errcode = '22023';
    end if;
  end if;
  if p_room_id is not null then
    perform 1 from public.delivery_rooms r
    where r.id = p_room_id and r.facility_id = p_facility_id and r.is_active
    for update;
    if not found then
      raise exception 'Choisissez une salle de naissance de l''établissement.' using errcode = '22023';
    end if;
    if exists (select 1 from public.deliveries d where d.delivery_room_id = p_room_id and d.status = 'IN_LABOR') then
      raise exception 'Cette salle de naissance est occupée.' using errcode = '22023';
    end if;
  end if;

  -- Suivie sur un autre site : le suivi passe ici (le référent devient la personne qui l'admet).
  if v_pregnancy.id is not null and v_pregnancy.facility_id <> p_facility_id then
    v_from := v_pregnancy.facility_id;
    v_from_referent := v_pregnancy.referent_id;
    update public.pregnancies
    set facility_id = p_facility_id, referent_id = auth.uid()
    where id = v_pregnancy.id
    returning * into v_pregnancy;
    perform app.emit_event('pregnancy.transferred', 'pregnancy', v_pregnancy.id, v_pregnancy.facility_id,
                           jsonb_build_object('from_facility_id', v_from));
  end if;

  if v_pregnancy.id is null then
    v_edd := app.check_pregnancy_dates(v_org, p_lmp_date, p_expected_due_date, p_estimated_weeks, p_gravida, p_parity,
                                       false);
    insert into public.pregnancies (organization_id, facility_id, patient_id, lmp_date, expected_due_date,
                                    due_date_is_estimated, gravida, parity, notes, referent_id, registered_by,
                                    opened_at_admission)
    values (v_org, p_facility_id, v_patient.id, p_lmp_date, v_edd, p_estimated_weeks is not null, p_gravida, p_parity,
            'Dossier ouvert à l''admission en salle de naissance.', auth.uid(), auth.uid(), true)
    returning * into v_pregnancy;
    perform app.emit_event('pregnancy.registered', 'pregnancy', v_pregnancy.id, v_pregnancy.facility_id, '{}'::jsonb);
  end if;

  insert into public.deliveries (organization_id, facility_id, pregnancy_id, patient_id, delivery_room_id,
                                 admitted_at, admitted_by, admission_notes, labor_started_at,
                                 pregnancy_from_facility_id, pregnancy_from_referent_id)
  values (v_org, p_facility_id, v_pregnancy.id, v_patient.id, p_room_id, v_at, auth.uid(),
          app.optional_text(p_notes, 1000, 'Remarques d''admission'), p_labor_started_at, v_from, v_from_referent)
  returning * into v_row;
  perform app.emit_event('delivery.admitted', 'delivery', v_row.id, v_row.facility_id,
                         jsonb_build_object('pregnancy_id', v_row.pregnancy_id, 'room_id', p_room_id,
                                            'from_facility_id', v_from));
  return v_row;
exception when unique_violation then
  raise exception 'Cette patiente ou cette salle vient d''être prise par une autre admission. Rechargez.'
    using errcode = '40001';
end;
$$;
comment on function public.admit_for_delivery is
  'Admet une patiente en salle de naissance (maternity.record_delivery), ouvre la grossesse si besoin ; une grossesse suivie sur un autre site passe à ce site.';

-- cancel_delivery_admission (redéfinie) : faux travail ou erreur d'admission d'une patiente suivie
-- sur un autre site : sa grossesse retourne à ce site et à sa référente.
create or replace function public.cancel_delivery_admission(p_delivery_id uuid, p_type text, p_reason text)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.deliveries;
  v_pregnancy public.pregnancies;
  v_reason    text := app.require_reason(p_reason);
begin
  -- Patiente d'abord (même ordre qu'admit_for_delivery) : sa fiche peut passer à « décédée ».
  perform 1 from public.patients p
  where p.id = (select d.patient_id from public.deliveries d
                where d.id = p_delivery_id and d.organization_id = app.current_organization_id())
  for no key update;
  v_row := app.lock_delivery(p_delivery_id, 'maternity.record_delivery',
                             'Vous n''avez pas le droit d''annuler une admission en salle de naissance.');
  if v_row.status <> 'IN_LABOR' then
    raise exception 'Seule une admission sans naissance enregistrée s''annule.' using errcode = '22023';
  end if;
  if p_type is null or p_type not in ('FALSE_LABOR', 'ERROR', 'REFERRED', 'MATERNAL_DEATH') then
    raise exception 'Indiquez pourquoi l''admission se termine sans naissance.' using errcode = '22023';
  end if;
  update public.deliveries
  set status = 'CANCELLED', cancel_type = p_type, cancel_reason = v_reason, cancelled_at = now(),
      cancelled_by = auth.uid()
  where id = v_row.id
  returning * into v_row;

  select g.* into v_pregnancy from public.pregnancies g where g.id = v_row.pregnancy_id;
  if v_pregnancy.status = 'ONGOING' then
    if p_type = 'REFERRED' then
      update public.pregnancies
      set status = 'TRANSFERRED', end_reason = v_reason, ended_at = now(), ended_by = auth.uid()
      where id = v_pregnancy.id;
    elsif p_type = 'MATERNAL_DEATH' then
      update public.pregnancies
      set status = 'ENDED', end_type = 'MATERNAL_DEATH', end_reason = v_reason, ended_at = now(), ended_by = auth.uid()
      where id = v_pregnancy.id;
    elsif p_type in ('FALSE_LABOR', 'ERROR') and v_row.pregnancy_from_facility_id is not null
          and v_pregnancy.facility_id = v_row.facility_id then
      -- Venue d'un autre site : le suivi y retourne.
      update public.pregnancies
      set facility_id = v_row.pregnancy_from_facility_id, referent_id = v_row.pregnancy_from_referent_id
      where id = v_pregnancy.id;
      perform app.emit_event('pregnancy.transferred', 'pregnancy', v_pregnancy.id, v_row.facility_id,
                             jsonb_build_object('to_facility_id', v_row.pregnancy_from_facility_id, 'returned', true));
    elsif p_type = 'ERROR' and v_pregnancy.opened_at_admission and v_pregnancy.updated_at = v_pregnancy.created_at
          and not exists (select 1 from public.antenatal_visits v where v.pregnancy_id = v_pregnancy.id)
          and not exists (select 1 from public.deliveries d where d.pregnancy_id = v_pregnancy.id and d.id <> v_row.id) then
      update public.pregnancies
      set status = 'CANCELLED', end_reason = v_reason, ended_at = now(), ended_by = auth.uid()
      where id = v_pregnancy.id;
    end if;
  end if;
  if p_type = 'MATERNAL_DEATH' then
    update public.patients set status = 'DECEASED' where id = v_row.patient_id and status <> 'DECEASED';
  end if;
  perform app.emit_event('delivery.cancelled', 'delivery', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_delivery_admission is
  'Termine une admission sans naissance ici : faux travail, erreur, référée, décès maternel (maternity.record_delivery) ; une grossesse venue d''un autre site y retourne (faux travail, erreur).';

-- Écran d'admission : la patiente a-t-elle une grossesse suivie sur un AUTRE site ? (numéro et site
-- seulement, pour prévenir que son dossier passera ici.)
create or replace function public.ongoing_pregnancy_elsewhere(p_patient_id uuid, p_facility_id uuid)
returns table (pregnancy_number varchar, facility_name varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.record_delivery', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''admettre une patiente en salle de naissance.' using errcode = '42501';
  end if;
  return query
  select g.pregnancy_number, f.name
  from public.pregnancies g join public.facilities f on f.id = g.facility_id
  where g.patient_id = p_patient_id and g.organization_id = app.current_organization_id()
    and g.status = 'ONGOING' and g.facility_id <> p_facility_id;
end;
$$;
comment on function public.ongoing_pregnancy_elsewhere is
  'Grossesse en cours suivie sur un autre site (numéro et site), pour l''écran d''admission (maternity.record_delivery).';

-- -----------------------------------------------------------------------------
-- n°37 : supplément par enfant en plus
-- -----------------------------------------------------------------------------
alter table public.delivery_forfaits drop constraint delivery_forfaits_delivery_mode_check;
alter table public.delivery_forfaits add constraint delivery_forfaits_delivery_mode_check
  check (delivery_mode in ('VAGINAL', 'ASSISTED', 'EXTRA_BABY'));
comment on table public.delivery_forfaits is
  'Forfait (acte du catalogue des prix) de chaque mode d''accouchement par voie basse, et supplément par enfant en plus (EXTRA_BABY). La césarienne est facturée par le bloc.';

-- Organisations déjà en service (celles qui ont un forfait de voie basse) : le supplément est créé
-- (prix FICTIF à régler par le directeur financier), sinon aucune naissance multiple ne se facturerait.
insert into public.service_catalog (organization_id, code, name, category, unit_price)
select distinct f.organization_id, 'ACC-SUPP', 'Supplément par enfant en plus (accouchement)', 'MATERNITY', 15000
from public.delivery_forfaits f
where not exists (select 1 from public.service_catalog c where c.organization_id = f.organization_id and c.code = 'ACC-SUPP');
insert into public.delivery_forfaits (organization_id, delivery_mode, service_catalog_id)
select c.organization_id, 'EXTRA_BABY', c.id from public.service_catalog c
where c.code = 'ACC-SUPP'
  and exists (select 1 from public.delivery_forfaits f where f.organization_id = c.organization_id)
  and not exists (select 1 from public.delivery_forfaits f
                  where f.organization_id = c.organization_id and f.delivery_mode = 'EXTRA_BABY');

-- Nombre d'enfants en plus du premier (nés vivants ou mort-nés : le travail est le même).
create or replace function app.delivery_extra_babies(p_delivery_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$ select greatest(count(*) - 1, 0)::int from public.newborns n where n.delivery_id = p_delivery_id $$;
revoke all on function app.delivery_extra_babies(uuid) from public;

-- Lignes de la facture : le forfait du mode, puis le supplément × enfants en plus.
create or replace function app.delivery_forfait_items(p_delivery public.deliveries)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_service public.service_catalog;
  v_extra   integer := app.delivery_extra_babies(p_delivery.id);
  v_items   jsonb;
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
  v_items := jsonb_build_array(jsonb_build_object('service_id', v_service.id, 'quantity', 1));
  if v_extra > 0 then
    select c.* into v_service from public.delivery_forfaits f
    join public.service_catalog c on c.id = f.service_catalog_id
    where f.organization_id = p_delivery.organization_id and f.delivery_mode = 'EXTRA_BABY';
    if not found then
      raise exception 'Le supplément par enfant en plus n''est pas au catalogue des prix : prévenez le directeur financier.'
        using errcode = '22023';
    end if;
    if not v_service.is_active then
      raise exception 'Le supplément par enfant en plus n''est plus proposé : prévenez le directeur financier.'
        using errcode = '22023';
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('service_id', v_service.id, 'quantity', v_extra));
  end if;
  return v_items;
end;
$$;
revoke all on function app.delivery_forfait_items(public.deliveries) from public;

-- Contrôle des lignes : le forfait du mode de l'accouchement, ou le supplément si plusieurs enfants.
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
                   join public.delivery_forfaits f on f.organization_id = d.organization_id
                   where d.id = v_delivery_id and f.service_catalog_id = new.service_id
                     and (f.delivery_mode = d.delivery_mode
                          or (f.delivery_mode = 'EXTRA_BABY' and d.delivery_mode in ('VAGINAL', 'ASSISTED')
                              and d.place_of_birth = 'FACILITY'
                              and new.quantity = app.delivery_extra_babies(d.id) and new.quantity > 0))) then
      raise exception 'Ce forfait ne correspond pas à l''accouchement facturé.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.check_delivery_invoice_line() from public;

-- deliveries_to_bill (redéfinie) : avec le supplément par enfant en plus.
drop function public.deliveries_to_bill(uuid);
create function public.deliveries_to_bill(p_facility_id uuid)
returns table (
  delivery_id           uuid,
  delivery_number       varchar,
  delivery_mode         varchar,
  delivered_at          timestamptz,
  discharged_at         timestamptz,
  discharge_destination varchar,
  patient_id            uuid,
  patient_number        varchar,
  patient_name          text,
  service_id            uuid,
  service_name          varchar,
  unit_price            integer,
  tax_rate              numeric,
  service_active        boolean,
  extra_babies          integer,
  extra_service_id      uuid,
  extra_service_name    varchar,
  extra_unit_price      integer,
  extra_tax_rate        numeric,
  extra_service_active  boolean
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
         c.id, c.name, c.unit_price, c.tax_rate, c.is_active,
         x.n, xc.id, xc.name, xc.unit_price, xc.tax_rate, xc.is_active
  from public.deliveries d
  join public.patients pa on pa.id = d.patient_id
  cross join lateral (select app.delivery_extra_babies(d.id) as n) x
  left join public.delivery_forfaits f on f.organization_id = d.organization_id and f.delivery_mode = d.delivery_mode
  left join public.service_catalog c on c.id = f.service_catalog_id
  left join public.delivery_forfaits xf on x.n > 0 and xf.organization_id = d.organization_id
                                       and xf.delivery_mode = 'EXTRA_BABY'
  left join public.service_catalog xc on xc.id = xf.service_catalog_id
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
  'Accouchements par voie basse dont le forfait n''est pas encore facturé, avec le supplément par enfant en plus (billing.create).';

-- -----------------------------------------------------------------------------
-- n°39 : correction du mode d'accouchement avant la facturation
-- -----------------------------------------------------------------------------
-- Le garde-fou laisse passer, sur un dossier clos, la seule correction du mode (faite par la fonction).
create or replace function app.guard_maternity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données de la maternité ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'pregnancies' then
    if tg_op = 'DELETE' then
      raise exception 'Une grossesse ne s''efface pas.' using errcode = '22023';
    end if;
    -- Accouchée : seuls les dépistages se complètent encore (jusqu'à la sortie, contrôlé par la fonction).
    if old.status = 'DELIVERED' and new.status = 'DELIVERED'
       and (to_jsonb(new) - array['hiv_status', 'hiv_tested_on', 'hbsag_status', 'hbsag_tested_on', 'syphilis_status',
                                  'syphilis_tested_on', 'updated_at', 'updated_by'])
           = (to_jsonb(old) - array['hiv_status', 'hiv_tested_on', 'hbsag_status', 'hbsag_tested_on', 'syphilis_status',
                                    'syphilis_tested_on', 'updated_at', 'updated_by']) then
      return new;
    end if;
    if old.status <> 'ONGOING' then
      raise exception 'Cette grossesse est terminée : ajoutez un avenant.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'deliveries' then
    if tg_op = 'DELETE' then
      raise exception 'Un accouchement ne s''efface pas : annulez l''admission.' using errcode = '22023';
    end if;
    -- Forfait facturé : le mode (qui fixe son prix) ne change plus, quel que soit le chemin.
    if tg_op = 'UPDATE' and new.delivery_mode is distinct from old.delivery_mode and old.delivery_mode is not null
       and exists (select 1 from public.invoices i where i.delivery_id = old.id and i.status <> 'CANCELLED') then
      raise exception 'Le forfait de cet accouchement est facturé : le mode ne se corrige plus.' using errcode = '22023';
    end if;
    -- Dossier clos : seule la correction du mode de voie basse (correct_delivery_mode) passe.
    if old.status = 'CLOSED' and new.status = 'CLOSED'
       and old.delivery_mode in ('VAGINAL', 'ASSISTED') and new.delivery_mode in ('VAGINAL', 'ASSISTED')
       and (to_jsonb(new) - array['delivery_mode', 'updated_at', 'updated_by'])
           = (to_jsonb(old) - array['delivery_mode', 'updated_at', 'updated_by']) then
      return new;
    end if;
    if old.status in ('CLOSED', 'CANCELLED') then
      raise exception 'Ce dossier d''accouchement est clos ou annulé : ajoutez un avenant.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'newborns' and tg_op = 'UPDATE' then
    if to_jsonb(old) ->> 'discharge_outcome' is null and to_jsonb(new) ->> 'discharge_outcome' is not null
       and (to_jsonb(new) - array['discharge_outcome', 'discharge_at', 'updated_at', 'updated_by'])
           = (to_jsonb(old) - array['discharge_outcome', 'discharge_at', 'updated_at', 'updated_by']) then
      return new;
    end if;
  end if;
  -- antenatal_visits, newborns, maternity_addenda
  raise exception 'Ce document est signé : il ne se modifie pas (ajoutez un avenant).' using errcode = '22023';
end;
$$;
revoke all on function app.guard_maternity() from public;

create or replace function public.correct_delivery_mode(
  p_delivery_id         uuid,
  p_expected_updated_at timestamptz,
  p_delivery_mode       text,
  p_reason              text
)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.deliveries;
  v_reason  text := app.clean_text(p_reason);
  v_invoice public.invoices;
  v_old     text;
begin
  -- Verrou de l'accouchement (la caisse le verrouille aussi avant de facturer : l'une attend l'autre).
  v_row := app.lock_delivery(p_delivery_id, 'maternity.record_delivery',
                             'Vous n''avez pas le droit de corriger cet accouchement.');
  if v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'Ce dossier vient d''être modifié par quelqu''un d''autre : rechargez la page.' using errcode = '40001';
  end if;
  if v_row.status not in ('DELIVERED', 'CLOSED') then
    raise exception 'La naissance n''est pas enregistrée : rien à corriger.' using errcode = '22023';
  end if;
  if v_row.delivery_mode = 'CESAREAN' or p_delivery_mode is null or p_delivery_mode not in ('VAGINAL', 'ASSISTED') then
    raise exception 'Seule la voie basse (simple ou assistée) se corrige ici ; une césarienne est reliée au bloc.'
      using errcode = '22023';
  end if;
  if p_delivery_mode = v_row.delivery_mode then
    raise exception 'Le mode d''accouchement est déjà celui-ci.' using errcode = '22023';
  end if;
  if v_reason is null or length(v_reason) > 500 then
    raise exception 'Indiquez pourquoi le mode est corrigé (500 caractères au plus).' using errcode = '22023';
  end if;
  select i.* into v_invoice from public.invoices i where i.delivery_id = v_row.id and i.status <> 'CANCELLED';
  if found then
    raise exception 'Le forfait est déjà facturé (facture %) : pour corriger le mode, faites d''abord annuler cette facture par le directeur financier.',
      v_invoice.invoice_number using errcode = '22023';
  end if;

  v_old := v_row.delivery_mode;
  update public.deliveries set delivery_mode = p_delivery_mode where id = v_row.id returning * into v_row;
  -- Trace lisible dans le dossier : un avenant automatique (le journal d'audit garde l'avant / après).
  insert into public.maternity_addenda (organization_id, facility_id, pregnancy_id, document, document_id, author_id,
                                        content)
  values (v_row.organization_id, v_row.facility_id, v_row.pregnancy_id, 'DELIVERY', v_row.id, auth.uid(),
          format('Mode d''accouchement corrigé : %s → %s. Motif : %s',
                 case v_old when 'VAGINAL' then 'voie basse' else 'voie basse assistée' end,
                 case p_delivery_mode when 'VAGINAL' then 'voie basse' else 'voie basse assistée' end,
                 v_reason));
  perform app.emit_event('delivery.mode_corrected', 'delivery', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.correct_delivery_mode is
  'Corrige la voie basse (simple ou assistée) tant que le forfait n''est pas facturé (maternity.record_delivery) ; avenant automatique.';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function public.deliveries_to_bill(uuid) from public, anon;
revoke all on function public.correct_delivery_mode(uuid, timestamptz, text, text) from public, anon;
revoke all on function public.ongoing_pregnancy_elsewhere(uuid, uuid) from public, anon;
grant execute on function public.ongoing_pregnancy_elsewhere(uuid, uuid) to authenticated;
grant execute on function public.deliveries_to_bill(uuid) to authenticated;
grant execute on function public.correct_delivery_mode(uuid, timestamptz, text, text) to authenticated;
