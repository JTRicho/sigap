-- Plan de soins, pour les écrans : identité complète du patient, doses des 24 dernières heures et début
-- de la prescription ; une dose donnée différente de la dose prescrite s'explique.

-- « 1,5 G » et « 1.5 g » sont la même dose.
create function app.dose_key(p_dose text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(replace(regexp_replace(p_dose, '\s', '', 'g'), ',', '.'))
$$;
revoke all on function app.dose_key(text) from public;

-- Les colonnes renvoyées changent : la fonction est recréée.
drop function public.care_plan(uuid, timestamptz, timestamptz, uuid, uuid);
create or replace function public.care_plan(
  p_facility_id  uuid,
  p_from         timestamptz,
  p_to           timestamptz,
  p_admission_id uuid default null,
  p_service_id   uuid default null
)
returns table (
  admission_id        uuid,
  admission_number    varchar,
  patient_id          uuid,
  patient_last_name   varchar,
  patient_first_name  varchar,
  patient_deceased    boolean,
  allergies           varchar,
  room_code           varchar,
  bed_code            varchar,
  care_order_id       uuid,
  order_status        varchar,
  care_type           varchar,
  label               varchar,
  product_id          uuid,
  product_name        varchar,
  dose                varchar,
  route               varchar,
  instructions        varchar,
  schedule_type       varchar,
  as_needed_reason    varchar,
  min_interval_minutes integer,
  max_per_24h         smallint,
  prescriber_name     varchar,
  planned_at          timestamptz,
  is_overdue          boolean,
  is_closed           boolean,
  performance_id      uuid,
  outcome             varchar,
  performed_at        timestamptz,
  performed_by        uuid,
  performer_name      varchar,
  not_done_reason     varchar,
  dose_given          varchar,
  result              varchar,
  product_source      varchar,
  -- Produits de la pharmacie réellement utilisés : [{"name", "quantity", "batch_number"}].
  given_products      jsonb,
  note                varchar,
  override_reason     varchar,
  outside_prescription boolean,
  -- Soin noté après l'heure du décès (à vérifier).
  is_after_death      boolean,
  -- Soin fait après avoir été noté « non fait » : le premier motif.
  earlier_not_done_reason varchar,
  performance_updated_at timestamptz,
  -- Dernière dose du même médicament pendant le séjour (ou dernier soin de cette prescription).
  last_done_at        timestamptz,
  -- Combien de fois pendant les 24 dernières heures (même règle que last_done_at).
  done_last_24h       integer,
  -- Début de la prescription : un soin « si besoin » peut commencer plus tard.
  start_at            timestamptz,
  -- De quoi reconnaître le patient sans ouvrir son dossier.
  patient_number      varchar,
  patient_middle_name varchar,
  patient_gender      varchar,
  patient_birth_date  date,
  patient_birth_estimated boolean,
  total_count         bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view_record', p_facility_id)
     or not app.has_permission('patient.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au plan de soins de cet établissement.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to <= p_from
     or p_to > p_from + (case when p_admission_id is null then interval '48 hours' else interval '8 days' end) then
    raise exception 'Période : 48 heures au plus pour un service, 8 jours pour un patient.' using errcode = '22023';
  end if;
  return query
  with orders as (
    select c as o, c.id as order_id, c.admission_id as adm_id,
           -- Fin réelle ; décès déclaré ailleurs et pas encore signé ici : maintenant.
           least(c.stopped_at, app.care_end(c.admission_id), case when pt.status = 'DECEASED' then now() end) as closed_at,
           c.status = 'ENTERED_IN_ERROR' as is_error
    from public.care_orders c
    join public.admissions a on a.id = c.admission_id
    join public.patients pt on pt.id = a.patient_id
    where c.facility_id = p_facility_id and c.organization_id = app.current_organization_id()
      and (p_admission_id is null or c.admission_id = p_admission_id)
      and (p_service_id is null or a.service_id = p_service_id)
      -- Tout un service : seulement les patients encore présents.
      and (p_admission_id is not null or a.status in ('ADMITTED', 'DISCHARGE_ORDERED'))
  ), planned as (
    select x.order_id, t.at as slot_at, (x.is_error or coalesce(t.at >= x.closed_at, false)) as closed
    from orders x
    cross join lateral app.care_due_times(
      x.o, case when p_to > now() then least(p_from, now() - interval '24 hours') else p_from end,
      least(p_to, x.closed_at + interval '4 hours'), true) t (at)
  ), slots as (
    -- Heures prévues pas encore notées.
    select s.order_id, null::uuid as perf_id, s.slot_at, s.closed from planned s
    join orders x on x.order_id = s.order_id
    where not exists (select 1 from public.care_performances p
                      where p.care_order_id = s.order_id and p.planned_at = s.slot_at and p.status = 'RECORDED')
      and (s.slot_at >= p_from or (not s.closed and s.slot_at < now()))
      and (not s.closed or x.closed_at > now() - interval '24 hours')
    union all
    -- Ce qui a été noté (un « non fait » suivi d'un « fait » ne donne qu'une ligne).
    select p.care_order_id, p.id, p.planned_at, false
    from public.care_performances p join orders x on x.order_id = p.care_order_id
    where p.status = 'RECORDED' and coalesce(p.planned_at, p.performed_at) >= p_from
      and coalesce(p.planned_at, p.performed_at) < p_to
      and not (p.outcome = 'NOT_DONE' and exists (
                 select 1 from public.care_performances q
                 where q.care_order_id = p.care_order_id and q.planned_at = p.planned_at and q.status = 'RECORDED'
                   and q.outcome = 'DONE'))
    union all
    -- Soins « si besoin » disponibles.
    select x.order_id, null, null, x.is_error or least(x.closed_at, (x.o).end_at) <= now() is true
    from orders x
    where (x.o).schedule_type = 'AS_NEEDED' and (x.o).start_at < p_to and p_to > now()
      and coalesce(least(x.closed_at, (x.o).end_at) > now() - interval '24 hours', true)
  )
  select a.id, a.admission_number, pt.id, pt.last_name, pt.first_name, pt.status = 'DECEASED', a.allergies, r.code, b.code,
         o.id, o.status, o.care_type, o.label, o.product_id, pp.name, o.dose, o.route, o.instructions, o.schedule_type,
         o.as_needed_reason, o.min_interval_minutes, o.max_per_24h, dr.display_name, s.slot_at,
         coalesce(s.perf_id is null and not s.closed and s.slot_at < now(), false), s.closed,
         d.id, d.outcome, d.performed_at, d.performed_by, nu.display_name, d.not_done_reason, d.dose_given, d.result,
         d.product_source,
         (select jsonb_agg(jsonb_build_object('name', gp.name, 'quantity', pa.quantity, 'batch_number', gb.batch_number)
                           order by gp.name, gb.batch_number)
          from public.care_performance_products l
          join public.pharmacy_administrations pa on pa.id = l.pharmacy_administration_id
          join public.pharmacy_products gp on gp.id = pa.product_id
          join public.pharmacy_batches gb on gb.id = pa.batch_id
          where l.care_performance_id = d.id),
         d.note, d.override_reason, coalesce(d.outside_prescription, false),
         coalesce(d.outcome = 'DONE' and o.care_type not in ('HYGIENE', 'OTHER') and d.performed_at > app.care_end(a.id), false),
         (select q.not_done_reason from public.care_performances q
          where d.outcome = 'DONE' and q.care_order_id = d.care_order_id and q.planned_at = d.planned_at
            and q.status = 'RECORDED' and q.outcome = 'NOT_DONE'),
         d.updated_at,
         (select max(t) from app.care_done_times(x.o) t),
         (select count(*)::integer from app.care_done_times(x.o) t where t > now() - interval '24 hours'),
         o.start_at, pt.patient_number, pt.middle_name, pt.gender, pt.birth_date, pt.birth_date_is_estimated,
         count(*) over ()
  from slots s
  join orders x on x.order_id = s.order_id
  join public.care_orders o on o.id = s.order_id
  join public.admissions a on a.id = o.admission_id
  join public.patients pt on pt.id = a.patient_id
  join public.profiles dr on dr.id = o.prescribed_by
  left join public.pharmacy_products pp on pp.id = o.product_id
  left join public.care_performances d on d.id = s.perf_id
  left join public.profiles nu on nu.id = d.performed_by
  left join public.bed_assignments ba on ba.admission_id = a.id and ba.status = 'ACTIVE'
  left join public.beds b on b.id = ba.bed_id
  left join public.rooms r on r.id = b.room_id
  order by (s.perf_id is not null), s.closed, coalesce(s.slot_at, d.performed_at) nulls first, r.code, b.code, o.label, o.id
  limit 1000;
end;
$$;
comment on function public.care_plan is 'Plan de soins : heures prévues et soins notés (hospitalization.view_record et patient.view).';
revoke all on function public.care_plan(uuid, timestamptz, timestamptz, uuid, uuid) from public, anon, service_role;
grant execute on function public.care_plan(uuid, timestamptz, timestamptz, uuid, uuid) to authenticated;

-- Même fonction qu'avant, avec l'écart de dose en plus.
create or replace function public.perform_care(
  p_order_id        uuid,
  p_outcome         text,
  p_planned_at      timestamptz default null,
  p_performed_at    timestamptz default null,
  p_not_done_reason text        default null,
  p_dose_given      text        default null,
  p_result          text        default null,
  p_product_source  text        default null,
  p_note            text        default null,
  p_override_reason text        default null,
  p_products        jsonb       default null,
  p_request_id      uuid        default null
)
returns public.care_performances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order    public.care_orders;
  v_adm      public.admissions;
  v_end      timestamptz;
  v_at       timestamptz := now();
  v_done     boolean := coalesce(p_outcome = 'DONE', false);
  v_drug     boolean;
  v_reason   text := app.optional_text(p_not_done_reason, 500, 'Motif');
  v_dose     text := app.optional_text(p_dose_given, 100, 'Dose donnée');
  v_result   text := app.optional_text(p_result, 300, 'Résultat');
  v_note     text := app.optional_text(p_note, 1000, 'Remarque');
  v_override text := app.optional_text(p_override_reason, 500, 'Explication');
  v_source   text := p_product_source;
  v_products jsonb := coalesce(nullif(p_products, 'null'::jsonb), '[]'::jsonb);
  v_gap      interval;
  v_outside  boolean := false;
  -- Écarts avec la prescription, à expliquer.
  v_issues   text[] := array[]::text[];
  -- Autres doses (sans les administrations que cette saisie rattache).
  v_times    timestamptz[];
  v_first    timestamptz;
  v_last     timestamptz;
  v_line     jsonb;
  v_given    public.pharmacy_products;
  v_key      text;
  v_exact    boolean := false;
  v_same     boolean := false;
  v_admin    public.pharmacy_administrations;
  v_admins   uuid[] := array[]::uuid[];
  v_linked   uuid[] := array[]::uuid[];
  v_hash     text := md5(jsonb_build_array(auth.uid(), p_order_id, p_outcome, p_planned_at, p_performed_at,
                                           p_not_done_reason, p_dose_given, p_result, p_product_source, p_note,
                                           p_override_reason, p_products)::text);
  v_row      public.care_performances;
begin
  select c.* into v_order from public.care_orders c
  where c.id = p_order_id and c.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce soin est introuvable.' using errcode = 'P0002';
  end if;
  v_adm := app.care_admission(v_order.admission_id, 'hospitalization.care',
                              'Vous n''avez pas le droit de noter un soin.', true);
  -- Les soins d'un même séjour se notent l'un après l'autre : deux prescriptions du même médicament
  -- ne contournent pas le délai entre deux doses.
  perform pg_advisory_xact_lock(hashtextextended('care_performance_admission:' || v_adm.id::text, 0));
  select c.* into v_order from public.care_orders c where c.id = p_order_id for update;
  if p_request_id is not null then
    select c.* into v_row from public.care_performances c
    where c.organization_id = v_order.organization_id and c.client_request_id = p_request_id;
    if found then
      perform app.check_care_replay(v_row.request_hash, v_hash, v_row.status);
      return v_row;
    end if;
  end if;

  v_drug := v_order.care_type in ('MEDICATION', 'INFUSION');
  v_end := app.care_end(v_adm.id);
  if p_outcome is null or p_outcome not in ('DONE', 'NOT_DONE') then
    raise exception 'Indiquez si le soin est fait ou non fait.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_products) <> 'array' or jsonb_array_length(v_products) > 10 then
    raise exception 'Produits utilisés : 10 au plus.' using errcode = '22023';
  end if;

  -- Heure prévue ---------------------------------------------------------------------------
  if v_order.schedule_type = 'AS_NEEDED' then
    if p_planned_at is not null then
      raise exception 'Un soin « si besoin » n''a pas d''heure prévue.' using errcode = '22023';
    end if;
    if not v_done then
      raise exception 'Un soin « si besoin » ne se note que s''il est fait.' using errcode = '22023';
    end if;
  else
    if p_planned_at is null or not isfinite(p_planned_at) or p_planned_at < v_order.start_at then
      raise exception 'Cette heure n''est pas prévue dans le plan de soins. Rechargez-le.' using errcode = '22023';
    end if;
    if p_planned_at > now() + interval '4 hours' then
      raise exception 'Ce soin est prévu dans plus de 4 heures.' using errcode = '22023';
    end if;
    if not exists (select 1 from app.care_due_times(v_order, p_planned_at, p_planned_at + interval '1 second', v_done) t
                   where t = p_planned_at) then
      raise exception 'Cette heure n''est pas (ou plus) prévue dans le plan de soins. Rechargez-le.' using errcode = '22023';
    end if;
    if exists (select 1 from public.care_performances c
               where c.care_order_id = v_order.id and c.planned_at = p_planned_at and c.status = 'RECORDED'
                 and (c.outcome = 'DONE' or not v_done)) then
      raise exception 'Ce soin a déjà été noté pour cette heure. Rechargez le plan de soins.' using errcode = '40001';
    end if;
  end if;

  if not v_done then
    if v_reason is null then
      raise exception 'Indiquez pourquoi le soin n''est pas fait.' using errcode = '22023';
    end if;
    if jsonb_array_length(v_products) > 0 then
      raise exception 'Un soin non fait n''utilise pas de produit.' using errcode = '22023';
    end if;
    v_dose := null; v_result := null; v_source := null; v_override := null;
  else
    v_reason := null;
    -- Heure réelle ---------------------------------------------------------------------------
    -- Administration déjà notée dans la pharmacie : c'est son heure qui compte.
    select coalesce(array_agg(distinct x.id), array[]::uuid[]) into v_linked
    from (select app.json_uuid(l.value, 'administration_id', 'Administration') as id from jsonb_array_elements(v_products) l) x
    where x.id is not null;
    select min(a.administered_at), max(a.administered_at) into v_first, v_last from public.pharmacy_administrations a
    where a.id = any (v_linked) and a.patient_id = v_adm.patient_id and a.facility_id = v_adm.facility_id;
    if v_last - v_first > interval '30 minutes' then
      raise exception 'Ces administrations sont deux doses différentes : rattachez-les séparément.' using errcode = '22023';
    end if;
    if v_first is null and p_performed_at is null and (v_end is not null or p_planned_at < now() - interval '1 hour') then
      raise exception 'Indiquez l''heure à laquelle le soin a été fait.' using errcode = '22023';
    end if;
    v_at := app.care_time(v_adm, coalesce(v_first, p_performed_at), 'Heure du soin');
    if v_at > v_adm.discharged_at then
      raise exception 'Heure du soin : le patient était déjà parti.' using errcode = '22023';
    end if;
    -- Après un décès : seulement la toilette et les autres soins du corps.
    if v_at > v_end and v_order.care_type not in ('HYGIENE', 'OTHER') then
      raise exception 'Heure du soin : après l''heure du décès.' using errcode = '22023';
    end if;
    if v_end is null and v_order.care_type not in ('HYGIENE', 'OTHER')
       and exists (select 1 from public.patients p where p.id = v_adm.patient_id and p.status = 'DECEASED') then
      v_issues := v_issues || 'le patient est enregistré comme décédé'::text;
    end if;

    -- Dose, valeur, provenance ---------------------------------------------------------------
    if v_drug and v_dose is null then
      raise exception 'Indiquez la dose donnée.' using errcode = '22023';
    end if;
    if v_order.care_type = 'MONITORING' and v_result is null then
      raise exception 'Indiquez le résultat relevé.' using errcode = '22023';
    end if;
    if jsonb_array_length(v_products) > 0 then
      v_source := 'PHARMACY';
    elsif v_source = 'PHARMACY' then
      raise exception 'Choisissez le produit remis par la pharmacie.' using errcode = '22023';
    elsif v_source is not null and v_source not in ('WARD_STOCK', 'OPENED_CONTAINER', 'PATIENT', 'OUTSIDE') then
      raise exception 'Provenance inconnue.' using errcode = '22023';
    elsif v_drug and v_source is null then
      raise exception 'Choisissez le produit remis par la pharmacie, ou indiquez la provenance du médicament.'
        using errcode = '22023';
    end if;

    -- Écarts avec la prescription --------------------------------------------------------------
    if v_drug and app.dose_key(v_dose) is distinct from app.dose_key(v_order.dose) then
      v_issues := v_issues || format('la dose donnée (%s) n''est pas la dose prescrite (%s)', v_dose, v_order.dose);
    end if;
    if v_order.status = 'ENTERED_IN_ERROR' then
      v_outside := true;
      v_issues := v_issues || 'la prescription a été signalée comme erronée'::text;
    elsif date_trunc('minute', v_at) > v_order.stopped_at then
      v_outside := true;
      v_issues := v_issues || 'le médecin avait arrêté ce soin'::text;
    end if;
    v_gap := app.care_gap(v_order);
    v_times := array(select t from app.care_done_times(v_order, v_linked) t);
    if v_order.schedule_type = 'AS_NEEDED' then
      if date_trunc('minute', v_at) < v_order.start_at or v_at >= v_order.end_at then
        v_outside := true;
        v_issues := v_issues || 'cette heure est en dehors de la période prescrite'::text;
      end if;
      if exists (select 1 from unnest(v_times) t
                 where t > v_at - make_interval(mins => v_order.min_interval_minutes)
                   and t < v_at + make_interval(mins => v_order.min_interval_minutes)) then
        v_issues := v_issues || 'le délai minimum entre deux prises n''est pas respecté'::text;
      end if;
      -- Toute période de 24 heures qui contient cette heure.
      if exists (select 1 from (select v_at as e union all
                                select t from unnest(v_times) t where t > v_at and t < v_at + interval '24 hours') w
                 where (select count(*) from unnest(v_times) t
                        where t > w.e - interval '24 hours' and t <= w.e) >= v_order.max_per_24h) then
        v_issues := v_issues || 'le maximum prescrit en 24 heures est dépassé'::text;
      end if;
    else
      if p_planned_at - v_at > least(interval '4 hours', v_gap / 2)
         or (v_drug and abs(extract(epoch from v_at - p_planned_at)) > 7200) then
        v_issues := v_issues || 'l''heure du soin est loin de l''heure prévue'::text;
      end if;
      if v_drug and exists (select 1 from unnest(v_times) t
                            where t > v_at - coalesce(v_gap / 2, interval '1 hour')
                              and t < v_at + coalesce(v_gap / 2, interval '1 hour')) then
        v_issues := v_issues || 'une dose du même médicament a été donnée peu avant ou peu après'::text;
      end if;
    end if;

    -- Produits de la pharmacie -----------------------------------------------------------------
    v_key := app.care_drug_key(v_order.product_id, v_order.label);
    -- Toujours dans le même ordre : deux saisies simultanées ne se bloquent pas l'une l'autre.
    for v_line in select l.value from jsonb_array_elements(v_products) l
                  order by l.value ->> 'administration_id', l.value ->> 'item_id', l.value ->> 'batch_id' loop
      if app.json_uuid(v_line, 'administration_id', 'Administration') is not null then
        select a.* into v_admin from public.pharmacy_administrations a
        where a.id = app.json_uuid(v_line, 'administration_id', 'Administration')
          and a.patient_id = v_adm.patient_id and a.facility_id = v_adm.facility_id
        for update;
        if not found or v_admin.id = any (v_admins) or v_admin.status <> 'RECORDED' or v_admin.administered_at < v_adm.admitted_at
           or exists (select 1 from public.care_performance_products l
                      join public.care_performances c on c.id = l.care_performance_id and c.status = 'RECORDED'
                      where l.pharmacy_administration_id = v_admin.id) then
          raise exception 'Cette administration n''est pas disponible pour ce soin. Rechargez la page.' using errcode = '22023';
        end if;
      else
        if not exists (select 1 from public.pharmacy_request_items i
                       join public.pharmacy_requests r on r.id = i.request_id and r.facility_id = v_adm.facility_id
                       where i.id = app.json_uuid(v_line, 'item_id', 'Produit') and i.organization_id = v_adm.organization_id) then
          raise exception 'Ce produit n''a pas été remis dans cet établissement.' using errcode = '22023';
        end if;
        if coalesce(v_line ->> 'quantity', '') !~ '^[0-9]{1,6}$' then
          raise exception 'Quantité administrée : au moins 1.' using errcode = '22023';
        end if;
        v_admin := public.record_pharmacy_administration(
          p_request_item_id => app.json_uuid(v_line, 'item_id', 'Produit'), p_quantity => (v_line ->> 'quantity')::integer,
          p_patient_id => v_adm.patient_id, p_administered_at => v_at,
          p_batch_id => app.json_uuid(v_line, 'batch_id', 'Lot'));
      end if;
      v_admins := v_admins || v_admin.id;
      select p.* into v_given from public.pharmacy_products p where p.id = v_admin.product_id;
      v_exact := v_exact or v_given.id = v_order.product_id;
      v_same := v_same or app.care_drug_key(v_given.id, null) = v_key;
    end loop;
    if v_drug and jsonb_array_length(v_products) > 0 and not v_exact then
      if v_order.product_id is null then
        v_issues := v_issues || 'le médecin n''a pas choisi de produit précis, vérifiez que c''est le bon'::text;
      elsif v_same then
        v_issues := v_issues || 'le produit est différent du produit prescrit (même principe actif)'::text;
      else
        v_outside := true;
        v_issues := v_issues || 'ce produit n''est pas celui qui est prescrit'::text;
      end if;
    end if;

    if cardinality(v_issues) > 0 and v_override is null then
      raise exception 'Attention : %. Si le soin a bien été donné, expliquez pourquoi et prévenez le médecin.',
        array_to_string(v_issues, ' ; ') using errcode = '22023', hint = 'OVERRIDE_REASON';
    end if;
  end if;

  insert into public.care_performances (organization_id, facility_id, care_order_id, planned_at, outcome, performed_at,
                                        performed_by, not_done_reason, dose_given, result, product_source, note,
                                        override_reason, outside_prescription, client_request_id, request_hash)
  values (v_order.organization_id, v_order.facility_id, v_order.id, p_planned_at, p_outcome, v_at, auth.uid(), v_reason,
          v_dose, v_result, v_source, v_note, v_override, v_outside, p_request_id, v_hash)
  returning * into v_row;
  insert into public.care_performance_products (organization_id, facility_id, care_performance_id,
                                                pharmacy_administration_id, was_linked)
  select v_row.organization_id, v_row.facility_id, v_row.id, x, x = any (v_linked) from unnest(v_admins) x;
  perform app.emit_event('care.' || case when v_done then 'performed' else 'not_performed' end, 'care_performance',
                         v_row.id, v_row.facility_id, jsonb_build_object('admission_id', v_adm.id));
  return v_row;
end;
$$;
