-- Patient venu seulement pour des examens, avec l'ordonnance d'un médecin extérieur (question E).
-- L'accueil (ou le laborantin) saisit la demande avec le nom du prescripteur extérieur ; le patient
-- passe à la caisse (« Examens à encaisser »), puis au laboratoire. Aucun médecin de la clinique
-- n'est prescripteur : la demande n'apparaît dans aucun « résultats à voir », le compte rendu est
-- remis au patient.

alter table public.lab_orders alter column prescriber_id drop not null;
alter table public.lab_orders
  add column external_prescriber varchar(150),
  add column external_origin     varchar(150),
  add column external_contact    varchar(50),
  add constraint lab_orders_one_prescriber
    check (num_nonnulls(prescriber_id, external_prescriber) = 1),
  add constraint lab_orders_external_no_source
    check (external_prescriber is null
           or (num_nonnulls(consultation_id, antenatal_visit_id, surgery_id, encounter_id) = 0
               and results_seen_at is null)),
  add constraint lab_orders_origin_external
    check ((external_origin is null and external_contact is null) or external_prescriber is not null);
comment on column public.lab_orders.external_prescriber is
  'Médecin extérieur qui a rédigé l''ordonnance (patient venu seulement pour des examens). Vide si prescrit dans la clinique.';
comment on column public.lab_orders.external_origin is 'Établissement ou cabinet du prescripteur extérieur (facultatif).';
comment on column public.lab_orders.external_contact is
  'Téléphone du prescripteur extérieur, pour lui signaler une valeur critique (facultatif).';

insert into public.permissions (code, module, action, description) values
  ('lab.request_external', 'lab', 'request_external',
   'Enregistrer une demande d''examens sur ordonnance extérieure (patient venu pour des examens)');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values ('AGENT_ACCUEIL', 'lab.request_external'), ('LABORANTIN', 'lab.request_external')) v (role_code, perm)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.perm;

-- request_external_lab_order : l'accueil saisit l'ordonnance extérieure. Pas de venue, pas de
-- consultation : la demande part à la caisse et au laboratoire, comme les autres.
-- « Urgente » ouvre le prélèvement avant paiement : seul le laboratoire (lab.collect) en décide.
create function public.request_external_lab_order(
  p_patient_id    uuid,
  p_facility_id   uuid,
  p_test_ids      uuid[],
  p_prescriber    text,
  p_origin        text    default null,
  p_contact       text    default null,
  p_priority      text    default 'ROUTINE',
  p_clinical_info text    default null,
  p_request_id    uuid    default null
)
returns public.lab_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org        uuid := app.current_organization_id();
  v_patient    public.patients;
  v_row        public.lab_orders;
  v_test       public.lab_tests;
  v_id         uuid;
  v_prescriber text := app.optional_text(p_prescriber, 150, 'Prescripteur');
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('lab.request_external', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une ordonnance extérieure dans cet établissement.'
      using errcode = '42501';
  end if;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : même résultat, rien de plus.
  if p_request_id is not null then
    select o.* into v_row from public.lab_orders o where o.organization_id = v_org and o.request_id = p_request_id;
    if found then
      if v_row.created_by is distinct from auth.uid() or v_row.patient_id is distinct from p_patient_id
         or v_row.facility_id is distinct from p_facility_id or v_row.external_prescriber is null then
        raise exception 'Cette demande a déjà servi pour d''autres examens.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  select p.* into v_patient from public.patients p where p.id = p_patient_id and p.organization_id = v_org;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé : pas de nouvelle demande d''examens.' using errcode = '22023';
  end if;
  if v_prescriber is null or length(v_prescriber) < 3 then
    raise exception 'Indiquez le nom du médecin qui a rédigé l''ordonnance.' using errcode = '22023';
  end if;
  if p_priority is null or p_priority not in ('ROUTINE', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
  if p_priority = 'URGENT' and not app.has_permission('lab.collect', p_facility_id) then
    raise exception 'Seul le laboratoire marque une ordonnance extérieure « urgente ».' using errcode = '42501';
  end if;
  if p_test_ids is null or cardinality(p_test_ids) = 0 then
    raise exception 'Choisissez au moins un examen.' using errcode = '22023';
  end if;
  if cardinality(p_test_ids) > 30 then
    raise exception 'Une demande ne peut pas dépasser 30 examens.' using errcode = '22023';
  end if;
  if array_position(p_test_ids, null) is not null
     or (select count(distinct t) from unnest(p_test_ids) t) <> cardinality(p_test_ids) then
    raise exception 'Chaque examen ne se demande qu''une fois.' using errcode = '22023';
  end if;

  insert into public.lab_orders (organization_id, facility_id, patient_id, prescriber_id, external_prescriber,
                                 external_origin, external_contact, priority, clinical_info, request_id)
  values (v_org, p_facility_id, p_patient_id, null, v_prescriber, app.optional_text(p_origin, 150, 'Établissement'),
          app.optional_text(p_contact, 50, 'Téléphone du prescripteur'), p_priority, app.optional_text(p_clinical_info, 1000, 'Renseignements cliniques'), p_request_id)
  returning * into v_row;

  foreach v_id in array p_test_ids loop
    select t.* into v_test from public.lab_tests t where t.id = v_id and t.organization_id = v_org;
    if not found then
      raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
    end if;
    if not v_test.is_active then
      raise exception 'L''examen « % » n''est plus proposé.', v_test.name using errcode = '22023';
    end if;
    if not exists (select 1 from public.lab_test_parameters pa where pa.lab_test_id = v_test.id and pa.is_active) then
      raise exception 'L''examen « % » n''a pas encore de paramètre de résultat : prévenez le laboratoire.', v_test.name
        using errcode = '22023';
    end if;
    insert into public.lab_order_items (organization_id, facility_id, lab_order_id, lab_test_id)
    values (v_org, p_facility_id, v_row.id, v_test.id);
  end loop;

  perform app.emit_event('lab.order_requested', 'lab_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('external', true));
  return v_row;
exception when unique_violation then
  raise exception 'Cette demande vient d''être enregistrée. Rechargez.' using errcode = '40001';
end;
$$;
comment on function public.request_external_lab_order is
  'Enregistre une demande d''examens sur ordonnance extérieure (lab.request_external) : à payer à la caisse, puis au laboratoire.';
revoke all on function public.request_external_lab_order(uuid, uuid, uuid[], text, text, text, text, text, uuid) from public, anon;
grant execute on function public.request_external_lab_order(uuid, uuid, uuid[], text, text, text, text, text, uuid)
  to authenticated, service_role;


-- lab_pending_tests : parmi les examens cochés, ceux déjà demandés et pas encore rendus pour ce
-- patient (sans aucun résultat), pour éviter à l'accueil de faire payer deux fois le même examen.
-- Seulement les examens cochés : l'accueil n'apprend rien des autres demandes du patient.
create function public.lab_pending_tests(p_patient_id uuid, p_facility_id uuid, p_test_ids uuid[])
returns table (lab_test_id uuid, order_number varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('lab.request_external', p_facility_id) or app.has_permission('lab.view', p_facility_id)) then
    raise exception 'Vous n''avez pas accès au laboratoire de cet établissement.' using errcode = '42501';
  end if;
  return query
  select distinct on (i.lab_test_id) i.lab_test_id, o.order_number
  from public.lab_orders o join public.lab_order_items i on i.lab_order_id = o.id
  where o.patient_id = p_patient_id and o.facility_id = p_facility_id
    and o.organization_id = app.current_organization_id()
    and o.status not in ('CANCELLED', 'COMPLETED') and i.status not in ('VALIDATED', 'NOT_DONE')
    and i.lab_test_id = any (coalesce(p_test_ids, '{}'))
  order by i.lab_test_id, o.requested_at;
end;
$$;
comment on function public.lab_pending_tests is
  'Examens d''un patient demandés et pas encore rendus (lab.request_external ou lab.view) : numéro de demande seulement.';
revoke all on function public.lab_pending_tests(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.lab_pending_tests(uuid, uuid, uuid[]) to authenticated, service_role;

-- request_lab_order : un identifiant de demande déjà pris par une ordonnance extérieure (sans
-- prescripteur) est refusé, au lieu de rendre cette demande.
create or replace function public.request_lab_order(
  p_patient_id         uuid,
  p_facility_id        uuid,
  p_test_ids           uuid[],
  p_priority           text    default 'ROUTINE',
  p_clinical_info      text    default null,
  p_consultation_id    uuid    default null,
  p_antenatal_visit_id uuid    default null,
  p_surgery_id         uuid    default null,
  p_request_id         uuid    default null
)
returns public.lab_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_patient   public.patients;
  v_row       public.lab_orders;
  v_encounter uuid;
  v_test      public.lab_tests;
  v_id        uuid;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('lab.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander des examens dans cet établissement.' using errcode = '42501';
  end if;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : même résultat, rien de plus.
  if p_request_id is not null then
    select o.* into v_row from public.lab_orders o where o.organization_id = v_org and o.request_id = p_request_id;
    if found then
      if v_row.prescriber_id is distinct from auth.uid() or v_row.patient_id is distinct from p_patient_id then
        raise exception 'Cette demande a déjà servi pour d''autres examens.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  select p.* into v_patient from public.patients p where p.id = p_patient_id and p.organization_id = v_org;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé : pas de nouvelle demande d''examens.' using errcode = '22023';
  end if;
  if p_priority is null or p_priority not in ('ROUTINE', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
  if p_test_ids is null or cardinality(p_test_ids) = 0 then
    raise exception 'Choisissez au moins un examen.' using errcode = '22023';
  end if;
  if cardinality(p_test_ids) > 30 then
    raise exception 'Une demande ne peut pas dépasser 30 examens.' using errcode = '22023';
  end if;
  if array_position(p_test_ids, null) is not null
     or (select count(distinct t) from unnest(p_test_ids) t) <> cardinality(p_test_ids) then
    raise exception 'Chaque examen ne se demande qu''une fois.' using errcode = '22023';
  end if;
  if num_nonnulls(p_consultation_id, p_antenatal_visit_id, p_surgery_id) > 1 then
    raise exception 'Une demande vient d''une seule consultation, CPN ou intervention.' using errcode = '22023';
  end if;

  -- Origine : même patient, même établissement ; la venue suit.
  if p_consultation_id is not null then
    select c.encounter_id into v_encounter from public.consultations c
    where c.id = p_consultation_id and c.patient_id = p_patient_id and c.facility_id = p_facility_id;
    if not found then
      raise exception 'Cette consultation ne correspond pas à ce patient.' using errcode = '22023';
    end if;
  elsif p_antenatal_visit_id is not null then
    select v.encounter_id into v_encounter from public.antenatal_visits v
    where v.id = p_antenatal_visit_id and v.patient_id = p_patient_id and v.facility_id = p_facility_id;
    if not found then
      raise exception 'Cette consultation prénatale ne correspond pas à cette patiente.' using errcode = '22023';
    end if;
  elsif p_surgery_id is not null then
    perform 1 from public.surgeries s
    where s.id = p_surgery_id and s.patient_id = p_patient_id and s.facility_id = p_facility_id
      and s.status <> 'CANCELLED';
    if not found then
      raise exception 'Cette intervention ne correspond pas à ce patient ou a été annulée.' using errcode = '22023';
    end if;
  end if;

  insert into public.lab_orders (organization_id, facility_id, patient_id, encounter_id, consultation_id,
                                 antenatal_visit_id, surgery_id, prescriber_id, priority, clinical_info, request_id)
  values (v_org, p_facility_id, p_patient_id, v_encounter, p_consultation_id, p_antenatal_visit_id, p_surgery_id,
          auth.uid(), p_priority, app.optional_text(p_clinical_info, 1000, 'Renseignements cliniques'), p_request_id)
  returning * into v_row;

  foreach v_id in array p_test_ids loop
    select t.* into v_test from public.lab_tests t where t.id = v_id and t.organization_id = v_org;
    if not found then
      raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
    end if;
    if not v_test.is_active then
      raise exception 'L''examen « % » n''est plus proposé.', v_test.name using errcode = '22023';
    end if;
    if not exists (select 1 from public.lab_test_parameters pa where pa.lab_test_id = v_test.id and pa.is_active) then
      raise exception 'L''examen « % » n''a pas encore de paramètre de résultat : prévenez le laboratoire.', v_test.name
        using errcode = '22023';
    end if;
    insert into public.lab_order_items (organization_id, facility_id, lab_order_id, lab_test_id)
    values (v_org, p_facility_id, v_row.id, v_test.id);
  end loop;

  perform app.emit_event('lab.order_requested', 'lab_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
exception when unique_violation then
  -- Deux envois simultanés de la même demande.
  raise exception 'Cette demande vient d''être enregistrée. Rechargez.' using errcode = '40001';
end;
$$;

-- Caisse et liste de travail : le prescripteur extérieur s'affiche « Dr X (extérieur) ».
create or replace function public.lab_orders_to_bill(p_facility_id uuid)
returns table (
  lab_order_id   uuid,
  order_number   varchar,
  priority       varchar,
  status         varchar,
  requested_at   timestamptz,
  patient_id     uuid,
  patient_number varchar,
  patient_name   text,
  prescriber_name text,
  items          jsonb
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
  select o.id, o.order_number, o.priority, o.status, o.requested_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         (select jsonb_agg(jsonb_build_object('service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
                                              'insured_price', c.insured_price, 'tax_rate', c.tax_rate,
                                              'service_active', c.is_active)
                           order by t.display_order, t.name)
          from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
          join public.service_catalog c on c.id = t.service_catalog_id
          where i.lab_order_id = o.id)
  from public.lab_orders o
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  where o.facility_id = p_facility_id
    and o.status <> 'CANCELLED'
    and not exists (select 1 from public.invoices i where i.lab_order_id = o.id and i.status <> 'CANCELLED')
  order by o.priority = 'URGENT' desc, o.status = 'REQUESTED', o.requested_at, o.order_number;
end;
$$;

create or replace function public.lab_worklist(p_facility_id uuid, p_since date default null)
returns table (
  lab_order_id    uuid,
  order_number    varchar,
  priority        varchar,
  status          varchar,
  requested_at    timestamptz,
  completed_at    timestamptz,
  patient_id      uuid,
  patient_number  varchar,
  patient_name    text,
  patient_gender  varchar,
  patient_birth_date date,
  prescriber_name text,
  payment         text,
  can_collect     boolean,
  pending_count   integer,
  collected_count integer,
  entered_count   integer,
  validated_count integer,
  not_done_count  integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
           (select case when i.status = 'PAID' and exists (select 1 from public.invoice_waivers w
                                                          where w.invoice_id = i.id and w.status = 'GRANTED') then 'WAIVED'
                        when i.status = 'PAID' then 'PAID'
                        when exists (select 1 from public.invoice_waivers w
                                     where w.invoice_id = i.id and w.status = 'REQUESTED') then 'WAIVER_PENDING'
                        else 'DUE' end
            from public.invoices i where i.lab_order_id = o.id and i.status <> 'CANCELLED') as payment
    from public.lab_orders o
    where o.facility_id = p_facility_id
      and (o.status in ('REQUESTED', 'IN_PROGRESS', 'PARTIAL')
           or (o.status = 'COMPLETED' and app.org_date(o.organization_id, o.completed_at) >= v_since))
  )
  select o.id, o.order_number, o.priority, o.status, o.requested_at, o.completed_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, pa.gender, pa.birth_date,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         coalesce(pay.payment, 'NOT_BILLED'),
         o.status <> 'COMPLETED' and (o.priority = 'URGENT' or coalesce(pay.payment in ('PAID', 'WAIVED'), false)),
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
$$;

-- « Vu » : réservé aux demandes d'un prescripteur de la clinique.
create or replace function public.mark_lab_results_seen(p_order_id uuid, p_seen jsonb)
returns public.lab_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.lab_orders;
  v_current jsonb;
  v_given jsonb;
begin
  v_row := app.lock_lab_order(p_order_id, 'lab.request', 'Vous n''avez pas le droit de marquer ces résultats comme vus.');
  if v_row.status not in ('PARTIAL', 'COMPLETED') then
    raise exception 'Aucun résultat validé pour cette demande.' using errcode = '22023';
  end if;
  if v_row.prescriber_id is null then
    raise exception 'Demande d''un prescripteur extérieur : les résultats sont remis au patient.' using errcode = '22023';
  end if;
  if p_seen is null or jsonb_typeof(p_seen) <> 'array' then
    raise exception 'Indiquez les résultats lus.' using errcode = '22023';
  end if;

  -- Les examens sont verrouillés avec la demande (app.lock_lab_order) : l'état lu ici est stable.
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status, 'version', i.version) order by i.id), '[]')
    into v_current
    from public.lab_order_items i
   where i.lab_order_id = v_row.id and i.status in ('VALIDATED', 'NOT_DONE');
  select coalesce(jsonb_agg(jsonb_build_object('id', (e ->> 'id')::uuid, 'status', e ->> 'status',
                                               'version', (e ->> 'version')::int) order by (e ->> 'id')::uuid), '[]')
    into v_given
    from jsonb_array_elements(p_seen) e;
  if v_current <> v_given then
    raise exception 'Le laboratoire a rendu ou corrigé des résultats entre-temps : relisez la demande.' using errcode = '40001';
  end if;

  if v_row.results_seen_at is null then
    update public.lab_orders set results_seen_at = now(), results_seen_by = auth.uid()
    where id = v_row.id returning * into v_row;
    perform app.emit_event('lab.results_seen', 'lab_order', v_row.id, v_row.facility_id,
                           jsonb_build_object('items', v_current));
  end if;
  return v_row;
end;
$$;
