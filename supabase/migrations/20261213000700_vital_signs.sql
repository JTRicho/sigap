-- =============================================================================
-- Constantes (dictionnaire v1.1 §28 vital_signs)
-- Écart assumé avec le dictionnaire : la mesure est rattachée à la VENUE (encounter_id)
-- et non à la consultation, car au MVP les constantes sont prises AVANT la consultation
-- (circuit accueil → constantes → caisse → médecin). La consultation retrouvera les
-- constantes par sa venue.
-- Unités fixes au MVP (le référentiel des unités viendra plus tard) :
--   température °C, pouls bpm, fréquence respiratoire /min, tension mmHg,
--   saturation %, poids kg, taille cm.
-- Écriture uniquement par record_vital_signs / correct_vital_signs.
-- =============================================================================

create table public.vital_signs (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid         not null references public.organizations (id),
  facility_id        uuid         not null,
  patient_id         uuid         not null,
  encounter_id       uuid,
  recorded_by        uuid         not null references public.profiles (id),
  recorded_at        timestamptz  not null default now(),
  temperature        numeric(4,1) check (temperature between 30 and 45),
  heart_rate         smallint     check (heart_rate between 20 and 250),
  respiratory_rate   smallint     check (respiratory_rate between 4 and 80),
  systolic_bp        smallint     check (systolic_bp between 50 and 300),
  diastolic_bp       smallint     check (diastolic_bp between 20 and 200),
  oxygen_saturation  smallint     check (oxygen_saturation between 50 and 100),
  weight             numeric(5,2) check (weight between 0.3 and 350),
  height             numeric(4,1) check (height between 20 and 250),
  -- Indice de masse corporelle, calculé quand poids et taille sont connus.
  bmi                numeric(6,1) generated always as (
                       case when weight is not null and height is not null
                            then round(weight / ((height / 100) * (height / 100)), 1) end
                     ) stored,
  notes              varchar(500),
  status             varchar(20)  not null default 'ACTIVE' check (status in ('ACTIVE', 'ENTERED_IN_ERROR')),
  created_at         timestamptz  not null default now(),
  created_by         uuid         default auth.uid(),
  updated_at         timestamptz  not null default now(),
  updated_by         uuid,
  constraint vital_signs_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint vital_signs_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  -- La venue est celle du même patient, dans le même établissement.
  constraint vital_signs_encounter_coherent
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint vital_signs_bp_coherent check (systolic_bp is null or diastolic_bp is null or diastolic_bp < systolic_bp),
  constraint vital_signs_bp_pair check ((systolic_bp is null) = (diastolic_bp is null)),
  constraint vital_signs_not_empty check (num_nonnulls(temperature, heart_rate, respiratory_rate, systolic_bp,
                                                      oxygen_saturation, weight, height) > 0)
);
comment on table public.vital_signs is 'Constantes (dictionnaire v1.1 §28), rattachées à la venue. Écriture via record_vital_signs / correct_vital_signs.';
comment on column public.vital_signs.status is 'ENTERED_IN_ERROR : saisie annulée (erreur de patient…), gardée pour la traçabilité.';

create index vital_signs_patient_idx on public.vital_signs (patient_id, recorded_at desc);
create index vital_signs_encounter_idx on public.vital_signs (encounter_id);
create index vital_signs_facility_recorded_idx on public.vital_signs (facility_id, recorded_at desc);

create trigger set_created_by before insert on public.vital_signs
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.vital_signs
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.vital_signs
  for each row execute function app.audit_row('vitals');

alter table public.vital_signs enable row level security;
create policy vital_signs_select on public.vital_signs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('vitals.view', facility_id));

revoke all on public.vital_signs from anon;
revoke insert, update, delete on public.vital_signs from authenticated;
grant select on public.vital_signs to authenticated;

-- -----------------------------------------------------------------------------
-- Contrôles communs (messages en français)
-- -----------------------------------------------------------------------------
create or replace function app.validate_vital_signs(
  p_temperature       numeric,
  p_heart_rate        integer,
  p_respiratory_rate  integer,
  p_systolic_bp       integer,
  p_diastolic_bp      integer,
  p_oxygen_saturation integer,
  p_weight            numeric,
  p_height            numeric,
  p_notes             text
)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if num_nonnulls(p_temperature, p_heart_rate, p_respiratory_rate, p_systolic_bp, p_diastolic_bp,
                  p_oxygen_saturation, p_weight, p_height) = 0 then
    raise exception 'Saisissez au moins une mesure.' using errcode = '22023';
  end if;
  if p_temperature is not null and p_temperature not between 30 and 45 then
    raise exception 'Température invalide (30 à 45 °C).' using errcode = '22023';
  end if;
  if p_heart_rate is not null and p_heart_rate not between 20 and 250 then
    raise exception 'Pouls invalide (20 à 250 battements par minute).' using errcode = '22023';
  end if;
  if p_respiratory_rate is not null and p_respiratory_rate not between 4 and 80 then
    raise exception 'Fréquence respiratoire invalide (4 à 80 par minute).' using errcode = '22023';
  end if;
  if (p_systolic_bp is null) <> (p_diastolic_bp is null) then
    raise exception 'Saisissez les deux chiffres de la tension.' using errcode = '22023';
  end if;
  if p_systolic_bp is not null and (p_systolic_bp not between 50 and 300 or p_diastolic_bp not between 20 and 200) then
    raise exception 'Tension invalide (maxima 50 à 300, minima 20 à 200 mmHg).' using errcode = '22023';
  end if;
  if p_systolic_bp is not null and p_diastolic_bp >= p_systolic_bp then
    raise exception 'La minima doit être inférieure à la maxima.' using errcode = '22023';
  end if;
  if p_oxygen_saturation is not null and p_oxygen_saturation not between 50 and 100 then
    raise exception 'Saturation invalide (50 à 100 %%).' using errcode = '22023';
  end if;
  if p_weight is not null and p_weight not between 0.3 and 350 then
    raise exception 'Poids invalide (0,3 à 350 kg).' using errcode = '22023';
  end if;
  if p_height is not null and p_height not between 20 and 250 then
    raise exception 'Taille invalide (20 à 250 cm).' using errcode = '22023';
  end if;
  if length(coalesce(p_notes, '')) > 500 then
    raise exception 'La remarque ne doit pas dépasser 500 caractères.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.validate_vital_signs(numeric, integer, integer, integer, integer, integer, numeric, numeric, text)
  from public;

-- -----------------------------------------------------------------------------
-- record_vital_signs : enregistre une prise de constantes.
-- p_encounter_id : venue en cours du patient (facultatif : prise hors circuit).
-- p_complete_ticket_id : ticket du poste à terminer dans la même opération
-- (« Enregistrer et envoyer à la caisse ») ; il doit appartenir à cette venue.
-- -----------------------------------------------------------------------------
create or replace function public.record_vital_signs(
  p_patient_id         uuid,
  p_facility_id        uuid,
  p_encounter_id       uuid    default null,
  p_temperature        numeric default null,
  p_heart_rate         integer default null,
  p_respiratory_rate   integer default null,
  p_systolic_bp        integer default null,
  p_diastolic_bp       integer default null,
  p_oxygen_saturation  integer default null,
  p_weight             numeric default null,
  p_height             numeric default null,
  p_notes              text    default null,
  p_complete_ticket_id uuid    default null
)
returns public.vital_signs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_encounter public.encounters;
  v_vitals    public.vital_signs;
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('vitals.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de saisir des constantes dans cet établissement.'
      using errcode = '42501';
  end if;
  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.patients p where p.id = p_patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;

  if p_encounter_id is not null then
    -- Verrou sur la venue (même ordre que complete_ticket / cancel_encounter).
    select e.* into v_encounter from public.encounters e
    where e.id = p_encounter_id and e.organization_id = v_org
    for update;
    if not found or v_encounter.patient_id <> p_patient_id or v_encounter.facility_id <> p_facility_id then
      raise exception 'Cette venue ne correspond pas à ce patient.' using errcode = '22023';
    end if;
    if v_encounter.status <> 'OPEN' then
      raise exception 'Cette venue est terminée ou annulée.' using errcode = '22023';
    end if;
  end if;
  -- Le ticket à terminer est celui du poste des constantes, pour cette venue.
  if p_complete_ticket_id is not null and (p_encounter_id is null or not exists (
       select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
       where t.id = p_complete_ticket_id and t.encounter_id = p_encounter_id
         and q.serve_permission = 'vitals.create')) then
    raise exception 'Ce ticket ne correspond pas à cette venue.' using errcode = '22023';
  end if;

  perform app.validate_vital_signs(p_temperature, p_heart_rate, p_respiratory_rate, p_systolic_bp, p_diastolic_bp,
                                   p_oxygen_saturation, p_weight, p_height, p_notes);

  insert into public.vital_signs (organization_id, facility_id, patient_id, encounter_id, recorded_by,
                                  temperature, heart_rate, respiratory_rate, systolic_bp, diastolic_bp,
                                  oxygen_saturation, weight, height, notes)
  values (v_org, p_facility_id, p_patient_id, p_encounter_id, auth.uid(),
          p_temperature, p_heart_rate, p_respiratory_rate, p_systolic_bp, p_diastolic_bp,
          p_oxygen_saturation, p_weight, p_height, app.clean_text(p_notes))
  returning * into v_vitals;

  perform app.emit_event('vitals.recorded', 'vital_signs', v_vitals.id, p_facility_id,
                         jsonb_build_object('encounter_id', p_encounter_id));

  -- Fin du passage au poste (mêmes contrôles que le bouton « Terminer » de la file).
  if p_complete_ticket_id is not null then
    perform public.complete_ticket(p_complete_ticket_id);
  end if;
  return v_vitals;
end;
$$;
comment on function public.record_vital_signs is 'Enregistre des constantes (vitals.create) ; peut terminer le ticket du poste dans la même opération.';

-- -----------------------------------------------------------------------------
-- correct_vital_signs : REMPLACE toute la saisie (un champ absent est vidé : l'écran
-- envoie toujours la saisie complète), ou l'annule
-- (p_entered_in_error) si elle concerne le mauvais patient. Les anciennes valeurs
-- restent dans le journal d'audit. Refus si la saisie a été modifiée entre-temps.
-- -----------------------------------------------------------------------------
create or replace function public.correct_vital_signs(
  p_vital_signs_id      uuid,
  p_expected_updated_at timestamptz,
  p_temperature         numeric default null,
  p_heart_rate          integer default null,
  p_respiratory_rate    integer default null,
  p_systolic_bp         integer default null,
  p_diastolic_bp        integer default null,
  p_oxygen_saturation   integer default null,
  p_weight              numeric default null,
  p_height              numeric default null,
  p_notes               text    default null,
  p_entered_in_error    boolean default false
)
returns public.vital_signs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vitals public.vital_signs;
begin
  select v.* into v_vitals from public.vital_signs v
  where v.id = p_vital_signs_id and v.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette saisie est introuvable.' using errcode = 'P0002';
  end if;
  if v_vitals.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('vitals.update', v_vitals.facility_id) then
    raise exception 'Vous n''avez pas le droit de corriger des constantes.' using errcode = '42501';
  end if;
  select v.* into v_vitals from public.vital_signs v where v.id = p_vital_signs_id for update;
  if v_vitals.status <> 'ACTIVE' then
    raise exception 'Cette saisie a déjà été annulée.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_vitals.updated_at <> p_expected_updated_at then
    raise exception 'Cette saisie a été modifiée entre-temps. Rechargez-la avant de la corriger.'
      using errcode = '40001';
  end if;

  if coalesce(p_entered_in_error, false) then
    update public.vital_signs set status = 'ENTERED_IN_ERROR'
    where id = p_vital_signs_id returning * into v_vitals;
  else
    perform app.validate_vital_signs(p_temperature, p_heart_rate, p_respiratory_rate, p_systolic_bp, p_diastolic_bp,
                                     p_oxygen_saturation, p_weight, p_height, p_notes);
    update public.vital_signs
    set temperature = p_temperature, heart_rate = p_heart_rate, respiratory_rate = p_respiratory_rate,
        systolic_bp = p_systolic_bp, diastolic_bp = p_diastolic_bp, oxygen_saturation = p_oxygen_saturation,
        weight = p_weight, height = p_height, notes = app.clean_text(p_notes)
    where id = p_vital_signs_id
    returning * into v_vitals;
  end if;
  perform app.emit_event('vitals.corrected', 'vital_signs', v_vitals.id, v_vitals.facility_id);
  return v_vitals;
end;
$$;
comment on function public.correct_vital_signs is 'Corrige toute une saisie de constantes, ou l''annule (vitals.update). Refus 40001 si modifiée entre-temps.';

revoke all on function public.record_vital_signs(uuid, uuid, uuid, numeric, integer, integer, integer, integer, integer,
                                                 numeric, numeric, text, uuid),
  public.correct_vital_signs(uuid, timestamptz, numeric, integer, integer, integer, integer, integer, numeric, numeric,
                             text, boolean)
  from public, anon;
grant execute on function public.record_vital_signs(uuid, uuid, uuid, numeric, integer, integer, integer, integer, integer,
                                                    numeric, numeric, text, uuid),
  public.correct_vital_signs(uuid, timestamptz, numeric, integer, integer, integer, integer, integer, numeric, numeric,
                             text, boolean)
  to authenticated, service_role;

-- Journal d'audit : les anciennes et nouvelles valeurs des constantes sont des données
-- cliniques ; elles ne sont visibles qu'avec vitals.view (en plus de audit.view).
drop policy audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('audit.view', facility_id)
         and (module not in ('patient', 'queue') or (select app.has_permission('patient.view')))
         and (module <> 'vitals' or app.has_scoped_permission('vitals.view', facility_id)));
