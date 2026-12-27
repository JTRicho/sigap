-- =============================================================================
-- Décès déclaré par erreur au bloc (registre n°19, décision du 27/12/2026)
-- Seuls le chirurgien et l'anesthésiste de l'intervention le corrigent, même intervention close :
-- motif et vraie destination obligatoires ; le dossier du patient redevient actif. Qui, quand et
-- pourquoi restent sur l'intervention. Un décès aussi déclaré ailleurs (urgences, hospitalisation,
-- maternité, autre intervention) n'est pas effacé d'ici.
-- =============================================================================

alter table public.surgeries
  add column death_corrected_at      timestamptz,
  add column death_corrected_by      uuid references public.profiles (id),
  add column death_correction_reason varchar(200),
  add constraint surgeries_death_correction_coherent
    check ((death_corrected_at is null) = (death_corrected_by is null)
           and (death_corrected_at is null) = (death_correction_reason is null)
           and (death_corrected_at is null or outcome_destination <> 'DECEASED'));
comment on column public.surgeries.death_corrected_at is 'Décès déclaré par erreur, corrigé par le chirurgien ou l''anesthésiste.';

-- Identique à 20261213001300, sauf la correction d'un décès sur une intervention close.
create or replace function app.guard_surgery()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_free   text[] := array['outcome_destination', 'death_corrected_at', 'death_corrected_by', 'death_correction_reason',
                           'updated_at', 'updated_by'];
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données du bloc opératoire ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'surgeries' then
    if tg_op = 'DELETE' then
      raise exception 'Une intervention ne s''efface pas : annulez-la.' using errcode = '22023';
    end if;
    if old.status = 'CLOSED' and old.outcome_destination = 'DECEASED' and new.death_corrected_at is not null
       and to_jsonb(old) - v_free = to_jsonb(new) - v_free then
      return new;
    end if;
    if old.status in ('CLOSED', 'CANCELLED') then
      raise exception 'Cette intervention est close ou annulée : ajoutez un avenant.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name in ('anesthesia_assessments', 'surgical_safety_checks', 'surgery_addenda') then
    if tg_op <> 'INSERT' then
      raise exception 'Ce document est signé : il ne se modifie pas.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name in ('anesthesia_records', 'operative_reports') then
    if tg_op = 'DELETE' or old.status = 'SIGNED' then
      raise exception 'Ce document est signé : ajoutez un avenant.' using errcode = '22023';
    end if;
    return new;
  end if;
  -- surgery_team_members
  select s.status into v_status from public.surgeries s
  where s.id = coalesce(new.surgery_id, old.surgery_id);
  if v_status in ('COMPLETED', 'CLOSED', 'CANCELLED') then
    raise exception 'L''équipe d''une intervention terminée ne change plus.' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create function public.correct_surgery_death(p_surgery_id uuid, p_reason text, p_destination text)
returns public.surgeries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.surgeries;
  v_reason text := app.clean_text(p_reason);
  v_place  text;
begin
  v_row := app.lock_surgery(p_surgery_id, 'surgery.perform', 'Vous n''avez pas le droit de renseigner une intervention.');
  if auth.uid() is distinct from v_row.surgeon_id and auth.uid() is distinct from v_row.anesthetist_id then
    raise exception 'Seuls le chirurgien et l''anesthésiste de l''intervention corrigent un décès.' using errcode = '42501';
  end if;
  if v_row.outcome_destination is distinct from 'DECEASED' then
    raise exception 'Aucun décès n''est déclaré sur cette intervention.' using errcode = '22023';
  end if;
  if v_reason is null or length(v_reason) > 200 then
    raise exception 'Indiquez le motif de la correction (200 caractères au plus).' using errcode = '22023';
  end if;
  if p_destination is null or p_destination not in ('WARD', 'HOME', 'ICU', 'TRANSFER') then
    raise exception 'Indiquez où est allé le patient à la sortie de salle.' using errcode = '22023';
  end if;
  perform 1 from public.patients p where p.id = v_row.patient_id for update;
  v_place := case
    when exists (select 1 from public.emergency_visits v where v.patient_id = v_row.patient_id and v.outcome = 'DECEASED')
      then 'aux urgences'
    when exists (select 1 from public.discharges d join public.admissions a on a.id = d.admission_id
                 where a.patient_id = v_row.patient_id and d.status = 'SIGNED' and d.discharge_type = 'DECEASED')
      then 'en hospitalisation'
    when exists (select 1 from public.deliveries d where d.patient_id = v_row.patient_id and d.discharge_destination = 'DECEASED')
      or exists (select 1 from public.newborns n where n.patient_id = v_row.patient_id and n.discharge_outcome = 'DECEASED')
      or exists (select 1 from public.pregnancies g where g.patient_id = v_row.patient_id and g.end_type = 'MATERNAL_DEATH')
      then 'en maternité'
    when exists (select 1 from public.surgeries s where s.patient_id = v_row.patient_id and s.id <> v_row.id
                   and s.outcome_destination = 'DECEASED')
      then 'sur une autre intervention'
  end;
  if v_place is not null then
    raise exception 'Le décès est aussi déclaré % : il ne se corrige pas seulement ici.', v_place using errcode = '22023';
  end if;

  update public.surgeries
  set outcome_destination = p_destination, death_corrected_at = now(), death_corrected_by = auth.uid(),
      death_correction_reason = v_reason
  where id = v_row.id
  returning * into v_row;
  update public.patients set status = 'ACTIVE' where id = v_row.patient_id and status = 'DECEASED';
  perform app.emit_event('surgery.death_corrected', 'surgery', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.correct_surgery_death is
  'Corrige un décès déclaré par erreur au bloc (chirurgien ou anesthésiste de l''intervention) ; le dossier redevient actif.';
revoke all on function public.correct_surgery_death(uuid, text, text) from public, anon;
grant execute on function public.correct_surgery_death(uuid, text, text) to authenticated;
