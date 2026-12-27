-- =============================================================================
-- Journal des actions sur les consultations (registre n°9, décision du 27/12/2026)
-- L'administrateur système (audit.view) voit qui a fait quoi, quand et sur quel dossier. Ni le
-- contenu médical, ni les motifs écrits, ni le nom du patient (son numéro seulement) : la lecture
-- directe de audit_logs reste fermée à qui n'a pas consultation.view.
-- =============================================================================

create index audit_logs_consultation_idx on public.audit_logs (organization_id, occurred_at desc)
  where module = 'consultation';

-- Une ligne par geste : toutes les écritures d'une même transaction portent la même heure.
create function public.consultation_journal(
  p_facility_id uuid,
  p_from        date,
  p_to          date,
  p_search      text        default null,
  p_before      timestamptz default null
)
returns table (occurred_at timestamptz, user_name text, action text, consultation_number text, patient_number text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_zone   text;
  v_search text := app.clean_text(p_search);
begin
  if v_org is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('audit.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire le journal des actions.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choisissez une période d''un an au plus.' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Africa/Porto-Novo') into v_zone from public.organizations o where o.id = v_org;

  return query
  with entries as (
    select l.occurred_at, l.user_id, l.action, l.table_name, l.changed_fields, l.new_values ->> 'status' as status,
           case l.table_name
             when 'consultations' then app.jsonb_uuid(coalesce(l.new_values, l.old_values), 'id')
             when 'consultation_care_sessions' then
               (select c.consultation_id from public.consultation_cares c
                where c.id = app.jsonb_uuid(coalesce(l.new_values, l.old_values), 'care_id'))
             when 'prescription_items' then
               (select r.consultation_id from public.prescriptions r
                where r.id = app.jsonb_uuid(coalesce(l.new_values, l.old_values), 'prescription_id'))
             else app.jsonb_uuid(coalesce(l.new_values, l.old_values), 'consultation_id')
           end as consultation_id
    from public.audit_logs l
    where l.module = 'consultation' and l.organization_id = v_org and l.facility_id = p_facility_id
      and l.occurred_at >= p_from::timestamp at time zone v_zone
      and l.occurred_at < (p_to + 1)::timestamp at time zone v_zone
      and (p_before is null or l.occurred_at < p_before)
      and l.table_name in ('consultations', 'consultation_diagnoses', 'prescriptions', 'prescription_items',
                           'consultation_addenda', 'consultation_cares', 'consultation_care_sessions', 'consultation_reviews')
  ), ranked as (
    select e.occurred_at, e.user_id, e.consultation_id,
           min(case
             when e.table_name = 'consultations' and e.action = 'INSERT' then 1
             when e.table_name = 'consultations' and e.status = 'SIGNED' and 'status' = any (e.changed_fields) then 2
             when e.table_name = 'consultations' and e.status = 'ABANDONED' and 'status' = any (e.changed_fields) then 3
             when e.table_name = 'consultations' and 'doctor_id' = any (e.changed_fields) then 4
             when e.table_name = 'consultation_addenda' then 5
             when e.table_name = 'consultation_cares' and e.status = 'STOPPED' and 'status' = any (e.changed_fields) then 6
             when e.table_name = 'consultation_care_sessions' and e.action = 'INSERT' then 7
             when e.table_name = 'consultation_care_sessions' then 8
             when e.table_name = 'consultation_reviews' then 9
             else 10
           end) as kind
    from entries e
    where e.consultation_id is not null
    group by e.occurred_at, e.user_id, e.consultation_id
  )
  select r.occurred_at, p.display_name::text,
         (array['STARTED', 'SIGNED', 'ABANDONED', 'TAKEN_OVER', 'ADDENDUM_ADDED', 'CARE_STOPPED', 'CARE_RECORDED',
                'CARE_CORRECTED', 'AI_REVIEWED', 'DRAFT_SAVED'])[r.kind],
         c.consultation_number::text, pt.patient_number::text
  from ranked r
  join public.consultations c on c.id = r.consultation_id
  join public.patients pt on pt.id = c.patient_id
  left join public.profiles p on p.id = r.user_id
  where v_search is null
     or strpos(lower(coalesce(p.display_name, '')), lower(v_search)) > 0
     or strpos(lower(c.consultation_number), lower(v_search)) > 0
     or strpos(lower(pt.patient_number), lower(v_search)) > 0
  order by r.occurred_at desc
  limit 100;
end;
$$;
comment on function public.consultation_journal is
  'Qui a fait quoi, et quand, sur les consultations (audit.view) : sans contenu médical ni nom du patient. 100 lignes, la suite avec p_before.';
revoke all on function public.consultation_journal(uuid, date, date, text, timestamptz) from public, anon;
grant execute on function public.consultation_journal(uuid, date, date, text, timestamptz) to authenticated;
