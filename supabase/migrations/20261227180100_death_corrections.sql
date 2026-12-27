-- =============================================================================
-- Décès déclaré par erreur hors du bloc (décision de Richo du 27/12/2026)
-- La personne qui a déclaré le décès le corrige, ou le médecin-chef ; motif obligatoire, trace gardée.
-- Chaque déclaration se corrige là où elle a été faite. Le dossier du patient redevient actif, et une
-- grossesse arrêtée par ce décès reprend, quand plus aucun décès n'est déclaré pour lui.
-- Urgences et hospitalisation : patient encore là = la décision est annulée ; déjà parti = la vraie suite.
-- =============================================================================

alter table public.emergency_visits
  add column death_corrected_at      timestamptz,
  add column death_corrected_by      uuid references public.profiles (id),
  add column death_correction_reason varchar(200),
  add constraint emergency_visits_death_correction_coherent
    check (num_nonnulls(death_corrected_at, death_corrected_by, death_correction_reason) in (0, 3));
comment on column public.emergency_visits.death_corrected_at is 'Décès déclaré par erreur, corrigé par son auteur ou par le médecin-chef.';

alter table public.deliveries
  add column death_corrected_at      timestamptz,
  add column death_corrected_by      uuid references public.profiles (id),
  add column death_correction_reason varchar(200),
  add constraint deliveries_death_correction_coherent
    check (num_nonnulls(death_corrected_at, death_corrected_by, death_correction_reason) in (0, 3));
comment on column public.deliveries.death_corrected_at is 'Décès déclaré par erreur, corrigé par son auteur ou par le médecin-chef.';

alter table public.newborns
  add column death_corrected_at      timestamptz,
  add column death_corrected_by      uuid references public.profiles (id),
  add column death_correction_reason varchar(200),
  add constraint newborns_death_correction_coherent
    check (num_nonnulls(death_corrected_at, death_corrected_by, death_correction_reason) in (0, 3));
comment on column public.newborns.death_corrected_at is 'Décès déclaré par erreur, corrigé par son auteur ou par le médecin-chef.';

-- Où un décès est encore déclaré pour ce patient ; null = nulle part.
create function app.declared_death_place(p_patient_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when exists (select 1 from public.emergency_visits v where v.patient_id = p_patient_id and v.outcome = 'DECEASED')
      then 'aux urgences'
    when exists (select 1 from public.discharges d join public.admissions a on a.id = d.admission_id
                 where a.patient_id = p_patient_id and d.status = 'SIGNED' and d.discharge_type = 'DECEASED')
      then 'en hospitalisation'
    when exists (select 1 from public.deliveries d where d.patient_id = p_patient_id
                   and (d.discharge_destination = 'DECEASED' or d.cancel_type = 'MATERNAL_DEATH'))
      or exists (select 1 from public.newborns n where n.patient_id = p_patient_id and n.discharge_outcome = 'DECEASED')
      then 'en maternité'
    when exists (select 1 from public.surgeries s where s.patient_id = p_patient_id and s.outcome_destination = 'DECEASED')
      then 'au bloc opératoire'
  end
$$;

-- Après une correction. Rend l'endroit où un décès reste déclaré (le dossier reste alors « décédé »).
create function app.reactivate_patient(p_patient_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_place text := app.declared_death_place(p_patient_id);
begin
  if v_place is null then
    update public.patients set status = 'ACTIVE' where id = p_patient_id and status = 'DECEASED';
    update public.pregnancies
    set status = 'ONGOING', end_type = null, end_reason = null, ended_at = null, ended_by = null
    where patient_id = p_patient_id and status = 'ENDED' and end_type = 'MATERNAL_DEATH';
  end if;
  return jsonb_build_object('still_declared', v_place);
end;
$$;

create function app.check_death_corrector(p_author_id uuid, p_facility_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is distinct from p_author_id
     and not exists (select 1 from app.current_user_roles() r
                     where r.role_code = 'MEDECIN_CHEF' and (r.facility_id is null or r.facility_id = p_facility_id)) then
    raise exception 'Seuls la personne qui a déclaré ce décès et le médecin-chef le corrigent.' using errcode = '42501';
  end if;
end;
$$;

create function app.death_correction_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_reason text := app.clean_text(p_reason);
begin
  if v_reason is null or length(v_reason) > 200 then
    raise exception 'Indiquez le motif de la correction (200 caractères au plus).' using errcode = '22023';
  end if;
  return v_reason;
end;
$$;

revoke all on function app.declared_death_place(uuid), app.reactivate_patient(uuid), app.check_death_corrector(uuid, uuid),
  app.death_correction_reason(text) from public, anon, authenticated;

-- Identique à la version précédente, sauf la correction d'un décès sur un passage terminé.
create or replace function app.guard_emergency()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by', 'identity_pending'];
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Les données des urgences ne s''effacent pas.' using errcode = '22023';
  end if;
  if tg_table_name = 'emergency_triages' then
    raise exception 'Un tri enregistré ne se modifie pas : faites un nouveau tri.' using errcode = '22023';
  end if;
  if new.patient_id <> old.patient_id or new.facility_id <> old.facility_id
     or (new.encounter_id <> old.encounter_id
         and current_setting('sigap.emergency_followup', true) is distinct from old.encounter_id::text) then
    raise exception 'Un passage aux urgences ne change ni de patient, ni de venue.' using errcode = '22023';
  end if;
  if old.status in ('CLOSED', 'CANCELLED') then
    if old.status = 'CLOSED' and old.outcome = 'HOSPITALIZED' and new.status = 'ORIENTED' then
      v_free := v_free || array['status', 'departed_at', 'departed_by'];
    elsif old.status = 'CLOSED' and old.outcome = 'HOSPITALIZED' and old.care_started_at is null and new.status = 'WAITING' then
      v_free := v_free || array['status', 'departed_at', 'departed_by', 'outcome', 'outcome_at', 'outcome_by', 'admission_id'];
    elsif old.status = 'CLOSED' and old.outcome = 'DECEASED' and new.status = 'CLOSED' and new.outcome <> 'DECEASED'
          and new.death_corrected_at is distinct from old.death_corrected_at then
      v_free := v_free || array['outcome', 'destination', 'died_at', 'death_corrected_at', 'death_corrected_by', 'death_correction_reason'];
    end if;
    if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
      raise exception 'Ce passage aux urgences est terminé ou annulé.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

-- Identique à 20261227110100, sauf la correction d'un décès et la reprise de la grossesse.
create or replace function app.guard_maternity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_trace     text[] := array['death_corrected_at', 'death_corrected_by', 'death_correction_reason', 'updated_at', 'updated_by'];
  v_pregnancy text[] := array['status', 'end_type', 'end_reason', 'ended_at', 'ended_by', 'updated_at', 'updated_by'];
  v_delivery  text[] := v_trace || array['status', 'discharge_destination', 'cancel_type', 'cancel_reason', 'cancelled_at',
                                         'cancelled_by', 'delivery_room_id'];
  v_newborn   text[] := v_trace || array['discharge_outcome'];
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
    -- Décès déclaré par erreur : la grossesse reprend.
    if old.status = 'ENDED' and old.end_type = 'MATERNAL_DEATH' and new.status in ('ONGOING', 'TRANSFERRED')
       and to_jsonb(new) - v_pregnancy = to_jsonb(old) - v_pregnancy then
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
    -- Ou la correction d'un décès déclaré par erreur (correct_delivery_death).
    if ((old.status = 'CLOSED' and old.discharge_destination = 'DECEASED')
        or (old.status = 'CANCELLED' and old.cancel_type = 'MATERNAL_DEATH'))
       and new.death_corrected_at is distinct from old.death_corrected_at
       and to_jsonb(new) - v_delivery = to_jsonb(old) - v_delivery then
      return new;
    end if;
    if old.status in ('CLOSED', 'CANCELLED') then
      raise exception 'Ce dossier d''accouchement est clos ou annulé : ajoutez un avenant.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'newborns' and tg_op = 'UPDATE' then
    if to_jsonb(old) ->> 'discharge_outcome' = 'DECEASED'
       and (to_jsonb(new) ->> 'death_corrected_at') is distinct from (to_jsonb(old) ->> 'death_corrected_at')
       and to_jsonb(new) - v_newborn = to_jsonb(old) - v_newborn then
      return new;
    end if;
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

-- ---------------------------------------------------------------------------
-- Urgences
-- ---------------------------------------------------------------------------
create function public.correct_emergency_death(p_visit_id uuid, p_expected_updated_at timestamptz, p_reason text,
                                               p_outcome text default null, p_destination text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row         public.emergency_visits;
  v_reason      text;
  v_destination text := app.optional_text(p_destination, 200, 'Établissement d''accueil');
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.view'], 'Vous n''avez pas accès aux urgences.', p_expected_updated_at);
  if v_row.outcome is distinct from 'DECEASED' then
    raise exception 'Aucun décès n''est déclaré sur ce passage.' using errcode = '22023';
  end if;
  perform app.check_death_corrector(v_row.outcome_by, v_row.facility_id);
  v_reason := app.death_correction_reason(p_reason);
  if v_row.status = 'ORIENTED' then
    update public.emergency_visits
    set status = 'IN_CARE', outcome = null, outcome_at = null, outcome_by = null, outcome_notes = null, died_at = null,
        revoke_reason = v_reason, death_corrected_at = now(), death_corrected_by = auth.uid(), death_correction_reason = v_reason
    where id = v_row.id;
  else
    if p_outcome is null or p_outcome not in ('HOME', 'TRANSFERRED', 'AGAINST_ADVICE', 'ABSCONDED') then
      raise exception 'Indiquez où est allé le patient en quittant les urgences.' using errcode = '22023';
    end if;
    if p_outcome = 'TRANSFERRED' and v_destination is null then
      raise exception 'Indiquez l''établissement d''accueil.' using errcode = '22023';
    end if;
    update public.emergency_visits
    set outcome = p_outcome, destination = case when p_outcome = 'TRANSFERRED' then v_destination end, died_at = null,
        death_corrected_at = now(), death_corrected_by = auth.uid(), death_correction_reason = v_reason
    where id = v_row.id;
  end if;
  perform app.emit_event('emergency.death_corrected', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.reactivate_patient(v_row.patient_id);
end;
$$;
comment on function public.correct_emergency_death is
  'Corrige un décès déclaré par erreur aux urgences (son auteur ou le médecin-chef).';

-- ---------------------------------------------------------------------------
-- Hospitalisation : la sortie par décès est annulée ; si le lit est déjà libéré, la vraie sortie est signée.
-- ---------------------------------------------------------------------------
create function public.correct_discharge_death(p_admission_id uuid, p_expected_updated_at timestamptz, p_reason text,
                                               p_discharge_type text default null, p_final_diagnosis text default null,
                                               p_summary text default null, p_follow_up_instructions text default null,
                                               p_destination text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row         public.admissions;
  v_death       public.discharges;
  v_reason      text;
  v_diagnosis   text := app.optional_text(p_final_diagnosis, 500, 'Diagnostic de sortie');
  v_summary     text := app.optional_text(p_summary, 5000, 'Compte rendu');
  v_destination text := app.optional_text(p_destination, 200, 'Établissement d''accueil');
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.view_record'],
                              'Vous n''avez pas accès à ce dossier.', p_expected_updated_at);
  select d.* into v_death from public.discharges d
  where d.admission_id = v_row.id and d.status = 'SIGNED' and d.discharge_type = 'DECEASED' for update;
  if not found then
    raise exception 'Aucun décès n''est déclaré sur cette hospitalisation.' using errcode = '22023';
  end if;
  perform app.check_death_corrector(v_death.doctor_id, v_row.facility_id);
  v_reason := app.death_correction_reason(p_reason);
  if v_row.status = 'DISCHARGED' then
    if p_discharge_type is null or p_discharge_type not in ('HOME', 'TRANSFERRED', 'AGAINST_ADVICE', 'ABSCONDED') then
      raise exception 'Indiquez le vrai type de sortie.' using errcode = '22023';
    end if;
    if p_discharge_type = 'TRANSFERRED' and v_destination is null then
      raise exception 'Indiquez l''établissement d''accueil.' using errcode = '22023';
    end if;
    if v_diagnosis is null then
      raise exception 'Indiquez le diagnostic de sortie.' using errcode = '22023';
    end if;
    if v_summary is null then
      raise exception 'Rédigez le compte rendu de sortie.' using errcode = '22023';
    end if;
  end if;
  update public.discharges
  set status = 'REVOKED', revoked_at = now(), revoked_by = auth.uid(), revoke_reason = 'Décès déclaré par erreur : ' || v_reason
  where id = v_death.id;
  if v_row.status = 'DISCHARGED' then
    insert into public.discharges (organization_id, facility_id, admission_id, discharge_type, destination,
                                   final_diagnosis, summary, follow_up_instructions, doctor_id)
    values (v_row.organization_id, v_row.facility_id, v_row.id, p_discharge_type,
            case when p_discharge_type = 'TRANSFERRED' then v_destination end, v_diagnosis, v_summary,
            app.optional_text(p_follow_up_instructions, 2000, 'Consignes de sortie'), auth.uid());
  else
    update public.admissions set status = 'ADMITTED' where id = v_row.id;
  end if;
  perform app.emit_event('admission.death_corrected', 'admission', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.reactivate_patient(v_row.patient_id);
end;
$$;
comment on function public.correct_discharge_death is
  'Corrige un décès déclaré par erreur en hospitalisation (son auteur ou le médecin-chef).';

-- ---------------------------------------------------------------------------
-- Maternité : la mère (sortie, ou admission terminée sans naissance), ou un nouveau-né (p_newborn_id).
-- ---------------------------------------------------------------------------
create function public.correct_delivery_death(p_delivery_id uuid, p_expected_updated_at timestamptz, p_reason text,
                                              p_outcome text, p_newborn_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.deliveries;
  v_baby    public.newborns;
  v_patient uuid;
  v_author  uuid;
  v_reason  text;
  v_result  jsonb;
begin
  -- Patients d'abord (même ordre que les autres écritures de la maternité).
  perform 1 from public.patients p
  where p.id in (select d.patient_id from public.deliveries d where d.id = p_delivery_id and d.organization_id = app.current_organization_id()
                 union all select n.patient_id from public.newborns n where n.id = p_newborn_id and n.delivery_id = p_delivery_id
                             and n.organization_id = app.current_organization_id())
  order by p.id for no key update;
  v_row := app.lock_delivery(p_delivery_id, 'maternity.view', 'Vous n''avez pas accès à la maternité.');
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce dossier a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if p_newborn_id is not null then
    select n.* into v_baby from public.newborns n where n.id = p_newborn_id and n.delivery_id = v_row.id for update;
    if v_baby.discharge_outcome is distinct from 'DECEASED' then
      raise exception 'Aucun décès n''est déclaré pour cet enfant.' using errcode = '22023';
    end if;
    v_author := v_row.discharged_by;
    v_patient := v_baby.patient_id;
  elsif v_row.discharge_destination = 'DECEASED' then
    v_author := v_row.discharged_by;
    v_patient := v_row.patient_id;
  elsif v_row.cancel_type = 'MATERNAL_DEATH' then
    v_author := v_row.cancelled_by;
    v_patient := v_row.patient_id;
  else
    raise exception 'Aucun décès de la mère n''est déclaré sur ce dossier.' using errcode = '22023';
  end if;
  perform app.check_death_corrector(v_author, v_row.facility_id);
  v_reason := app.death_correction_reason(p_reason);

  if p_newborn_id is not null then
    if p_outcome is null or p_outcome not in ('WITH_MOTHER', 'TRANSFERRED') then
      raise exception 'Indiquez le vrai devenir de l''enfant.' using errcode = '22023';
    end if;
    if p_outcome = 'WITH_MOTHER' and v_row.discharge_destination = 'DECEASED' then
      raise exception 'La mère est notée décédée : corrigez d''abord son dossier, ou choisissez « transféré ».' using errcode = '22023';
    end if;
    update public.newborns
    set discharge_outcome = p_outcome, death_corrected_at = now(), death_corrected_by = auth.uid(), death_correction_reason = v_reason
    where id = v_baby.id;
  elsif v_row.status = 'CLOSED' then
    if p_outcome is null or p_outcome not in ('HOME', 'TRANSFER') then
      raise exception 'Indiquez où est allée la mère.' using errcode = '22023';
    end if;
    update public.deliveries
    set discharge_destination = p_outcome, death_corrected_at = now(), death_corrected_by = auth.uid(), death_correction_reason = v_reason
    where id = v_row.id;
  else
    if p_outcome is null or p_outcome not in ('IN_LABOR', 'FALSE_LABOR', 'REFERRED') then
      raise exception 'Indiquez la vraie situation de la patiente.' using errcode = '22023';
    end if;
    update public.deliveries d
    set status = case when p_outcome = 'IN_LABOR' then 'IN_LABOR' else 'CANCELLED' end,
        cancel_type = nullif(p_outcome, 'IN_LABOR'),
        cancel_reason = case when p_outcome <> 'IN_LABOR' then v_reason end,
        cancelled_at = case when p_outcome <> 'IN_LABOR' then d.cancelled_at end,
        cancelled_by = case when p_outcome <> 'IN_LABOR' then d.cancelled_by end,
        -- Sa salle a pu être donnée à une autre patiente.
        delivery_room_id = case when p_outcome = 'IN_LABOR' and exists (
            select 1 from public.deliveries o where o.delivery_room_id = d.delivery_room_id and o.status = 'IN_LABOR')
          then null else d.delivery_room_id end,
        death_corrected_at = now(), death_corrected_by = auth.uid(), death_correction_reason = v_reason
    where d.id = v_row.id;
  end if;

  v_result := app.reactivate_patient(v_patient);
  if p_newborn_id is null and v_row.status = 'CANCELLED' then
    if p_outcome = 'IN_LABOR' and v_result ->> 'still_declared' is not null then
      raise exception 'Un décès est aussi déclaré % : corrigez-le d''abord.', v_result ->> 'still_declared' using errcode = '22023';
    end if;
    if p_outcome = 'REFERRED' then
      update public.pregnancies
      set status = 'TRANSFERRED', end_type = null, end_reason = v_reason, ended_at = now(), ended_by = auth.uid()
      where id = v_row.pregnancy_id and status = 'ONGOING';
    elsif p_outcome = 'FALSE_LABOR' and v_row.pregnancy_from_facility_id is not null then
      -- Venue d'un autre site : le suivi y retourne (comme cancel_delivery_admission).
      update public.pregnancies
      set facility_id = v_row.pregnancy_from_facility_id, referent_id = v_row.pregnancy_from_referent_id
      where id = v_row.pregnancy_id and status = 'ONGOING' and facility_id = v_row.facility_id;
    end if;
  end if;
  perform app.emit_event('delivery.death_corrected', 'delivery', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_result;
end;
$$;
comment on function public.correct_delivery_death is
  'Corrige le décès d''une mère ou d''un nouveau-né déclaré par erreur en maternité (son auteur ou le médecin-chef).';

-- ---------------------------------------------------------------------------
-- Bloc opératoire : même règle pour le dossier quand un décès est aussi déclaré ailleurs. Avant, chaque
-- service renvoyait vers l'autre et rien ne pouvait être corrigé.
-- ---------------------------------------------------------------------------
drop function public.correct_surgery_death(uuid, text, text);
create function public.correct_surgery_death(p_surgery_id uuid, p_reason text, p_destination text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.surgeries;
  v_reason text := app.clean_text(p_reason);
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

  update public.surgeries
  set outcome_destination = p_destination, death_corrected_at = now(), death_corrected_by = auth.uid(),
      death_correction_reason = v_reason
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('surgery.death_corrected', 'surgery', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.reactivate_patient(v_row.patient_id);
end;
$$;
comment on function public.correct_surgery_death is
  'Corrige un décès déclaré par erreur au bloc (chirurgien ou anesthésiste de l''intervention) ; le dossier redevient actif si aucun autre décès n''est déclaré.';
revoke all on function public.correct_surgery_death(uuid, text, text) from public, anon;
grant execute on function public.correct_surgery_death(uuid, text, text) to authenticated;

revoke all on function public.correct_emergency_death(uuid, timestamptz, text, text, text),
  public.correct_discharge_death(uuid, timestamptz, text, text, text, text, text, text),
  public.correct_delivery_death(uuid, timestamptz, text, text, uuid) from public, anon;
grant execute on function public.correct_emergency_death(uuid, timestamptz, text, text, text),
  public.correct_discharge_death(uuid, timestamptz, text, text, text, text, text, text),
  public.correct_delivery_death(uuid, timestamptz, text, text, uuid) to authenticated;
