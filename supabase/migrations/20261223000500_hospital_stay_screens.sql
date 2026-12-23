-- =============================================================================
-- Hospitalisation : compléments pour l'écran du séjour.
--   * allergies_history : chaque saisie d'allergies garde son auteur et son heure ; une allergie
--     remplacée reste lisible au dossier ;
--   * avenant : identifiant d'envoi, pour qu'un envoi répété après une coupure ne crée pas de doublon
--     (un avenant signé ne s'efface pas).
-- =============================================================================
alter table public.admissions
  add column allergies_history jsonb not null default '[]'::jsonb
    check (jsonb_typeof(allergies_history) = 'array');
comment on column public.admissions.allergies_history is
  'Saisies successives des allergies : [{"text", "at", "by"}], de la plus ancienne à la plus récente.';

create or replace function public.set_admission_allergies(p_admission_id uuid, p_expected_updated_at timestamptz, p_allergies text)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.admissions;
  v_text text := app.optional_text(p_allergies, 500, 'Allergies');
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.care', 'hospitalization.visit'],
                              'Vous n''avez pas le droit de noter les allergies.', p_expected_updated_at);
  if v_text is null then
    raise exception 'Écrivez les allergies, ou « aucune connue ».' using errcode = '22023';
  end if;
  update public.admissions
  set allergies = v_text,
      allergies_history = allergies_history || jsonb_build_array(jsonb_build_object(
        'text', v_text, 'at', now(),
        'by', (select p.display_name from public.profiles p where p.id = auth.uid())))
  where id = v_row.id returning * into v_row;
  return v_row;
end;
$$;

alter table public.discharge_addenda
  add column client_request_id uuid,
  add column request_hash text,
  add constraint discharge_addenda_request_unique unique (organization_id, client_request_id);

drop function public.add_discharge_addendum(uuid, text);
create function public.add_discharge_addendum(p_discharge_id uuid, p_content text, p_request_id uuid default null)
returns public.discharge_addenda
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_discharge public.discharges;
  v_content   text := app.optional_text(p_content, 2000, 'Avenant');
  v_hash      text := md5(jsonb_build_array(auth.uid(), p_discharge_id, p_content)::text);
  v_row       public.discharge_addenda;
begin
  select d.* into v_discharge from public.discharges d
  where d.id = p_discharge_id and d.organization_id = app.current_organization_id();
  if not found or v_discharge.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view_record', v_discharge.facility_id) then
    raise exception 'Ce compte rendu est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('hospitalization.discharge', v_discharge.facility_id) then
    raise exception 'Seul un médecin complète un compte rendu de sortie.' using errcode = '42501';
  end if;
  select d.* into v_discharge from public.discharges d where d.id = p_discharge_id for update;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('discharge_addenda:' || p_request_id::text, 0));
    select x.* into v_row from public.discharge_addenda x
    where x.organization_id = v_discharge.organization_id and x.client_request_id = p_request_id;
    if found then
      perform app.check_care_replay(v_row.request_hash, v_hash, 'RECORDED');
      return v_row;
    end if;
  end if;
  if v_discharge.status <> 'SIGNED' then
    raise exception 'Cette décision de sortie a été annulée.' using errcode = '22023';
  end if;
  if v_content is null then
    raise exception 'Écrivez le texte de l''avenant.' using errcode = '22023';
  end if;
  insert into public.discharge_addenda (organization_id, facility_id, discharge_id, content, author_id, client_request_id, request_hash)
  values (v_discharge.organization_id, v_discharge.facility_id, v_discharge.id, v_content, auth.uid(), p_request_id, v_hash)
  returning * into v_row;
  perform app.emit_event('discharge.addendum_added', 'discharge', v_discharge.id, v_discharge.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.add_discharge_addendum is 'Ajoute un avenant à un compte rendu de sortie signé (hospitalization.discharge).';
revoke all on function public.add_discharge_addendum(uuid, text, uuid) from public, anon, service_role;
grant execute on function public.add_discharge_addendum(uuid, text, uuid) to authenticated;
