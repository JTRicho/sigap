-- Registre n°102 (réponse de Richo du 27/12) : l'infirmier ouvre le plan de soins d'un patient et
-- liste les articles nécessaires au soin (cathéter, gants, seringues…). La liste part à la pharmacie
-- comme une demande pour ce patient, rattachée au soin. La facturation à la caisse viendra ensuite.

alter table public.pharmacy_requests add column care_id uuid;
comment on column public.pharmacy_requests.care_id is
  'Soin prescrit en consultation pour lequel l''infirmier demande ces articles (plan de soins).';
alter table public.pharmacy_requests
  add constraint pharmacy_requests_care
    foreign key (care_id, facility_id, organization_id)
    references public.consultation_cares (id, facility_id, organization_id),
  add constraint pharmacy_requests_care_needs_patient
    check (care_id is null or (patient_id is not null and num_nonnulls(surgery_id, delivery_id) = 0));
create index pharmacy_requests_care_idx on public.pharmacy_requests (care_id) where care_id is not null;

-- Le soin d'une demande ne change jamais.
create or replace function app.guard_pharmacy_request_care()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.care_id is distinct from old.care_id then
    raise exception 'Le soin d''une demande à la pharmacie ne change pas.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_pharmacy_request_care() from public;
create trigger guard_care before update of care_id on public.pharmacy_requests
  for each row execute function app.guard_pharmacy_request_care();

drop function public.submit_pharmacy_request(uuid, uuid, text, jsonb, text, uuid, uuid, uuid, uuid, uuid);

create or replace function public.submit_pharmacy_request(
  p_facility_id  uuid,
  p_service_id   uuid,
  p_reason       text,
  p_lines        jsonb,
  p_priority     text default 'NORMAL',
  p_patient_id   uuid default null,
  p_encounter_id uuid default null,
  p_surgery_id   uuid default null,
  p_delivery_id  uuid default null,
  p_request_id   uuid default null,
  p_care_id      uuid default null
)
returns public.pharmacy_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_row    public.pharmacy_requests;
  v_reason text := app.optional_text(p_reason, 500, 'Motif');
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander des produits à la pharmacie de cet établissement.'
      using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_request:' || p_request_id::text, 0));
    select r.* into v_row from public.pharmacy_requests r where r.organization_id = v_org and r.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.requested_by <> auth.uid() then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      if v_row.care_id is distinct from p_care_id then
        raise exception 'Cette demande a déjà été enregistrée pour un autre soin.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if not exists (select 1 from public.services s
                 where s.id = p_service_id and s.facility_id = p_facility_id and s.is_active
                   and s.service_type in ('MEDICAL', 'SURGICAL', 'DIAGNOSTIC', 'OTHER')) then
    raise exception 'Choisissez le service demandeur parmi les services de soins de l''établissement.'
      using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la demande.' using errcode = '22023';
  end if;
  if p_priority is null or p_priority not in ('NORMAL', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
  if p_patient_id is null and num_nonnulls(p_encounter_id, p_surgery_id, p_delivery_id) > 0 then
    raise exception 'Une venue, une intervention ou un accouchement se rattache à un patient : indiquez-le.'
      using errcode = '22023';
  end if;
  if p_patient_id is not null then
    if not app.has_permission('patient.view')
       or not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
      raise exception 'Ce patient est introuvable.' using errcode = '22023';
    end if;
  end if;
  if p_encounter_id is not null and not exists (select 1 from public.encounters e
                                                where e.id = p_encounter_id and e.patient_id = p_patient_id
                                                  and e.facility_id = p_facility_id) then
    raise exception 'Cette venue n''est pas celle de ce patient dans cet établissement.' using errcode = '22023';
  end if;
  if p_encounter_id is not null and exists (select 1 from public.encounters e
                                            where e.id = p_encounter_id and e.status = 'CANCELLED') then
    raise exception 'Cette venue a été annulée.' using errcode = '22023';
  end if;
  if p_encounter_id is not null and p_surgery_id is not null
     and exists (select 1 from public.surgeries s
                 where s.id = p_surgery_id and s.encounter_id is distinct from p_encounter_id
                   and s.encounter_id is not null) then
    raise exception 'Cette intervention n''a pas été demandée pendant cette venue.' using errcode = '22023';
  end if;
  if p_care_id is not null then
    if p_patient_id is null or num_nonnulls(p_surgery_id, p_delivery_id) > 0 then
      raise exception 'Les articles d''un soin se demandent pour le patient de ce soin, sans intervention ni accouchement.'
        using errcode = '22023';
    end if;
    if not (app.has_permission('consultation.care', p_facility_id) or app.has_permission('consultation.sign', p_facility_id)) then
      raise exception 'Vous n''avez pas le droit de faire les soins de ce patient.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.consultation_cares c
                   where c.id = p_care_id and c.organization_id = v_org and c.facility_id = p_facility_id
                     and c.patient_id = p_patient_id) then
      raise exception 'Ce soin est introuvable pour ce patient dans cet établissement.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.consultation_cares c where c.id = p_care_id and c.status = 'ACTIVE') then
      raise exception 'Ce soin n''est plus en cours : il a été arrêté ou n''est pas encore prescrit.' using errcode = '22023';
    end if;
  end if;
  if num_nonnulls(p_surgery_id, p_delivery_id) > 1 then
    raise exception 'Rattachez la demande à une intervention OU à un accouchement.' using errcode = '22023';
  end if;
  if p_surgery_id is not null and not exists (select 1 from public.surgeries s
                                              where s.id = p_surgery_id and s.patient_id = p_patient_id
                                                and s.facility_id = p_facility_id
                                                and s.status not in ('CANCELLED', 'CLOSED')) then
    raise exception 'Cette intervention n''est pas en cours pour ce patient dans cet établissement.' using errcode = '22023';
  end if;
  if p_delivery_id is not null and not exists (select 1 from public.deliveries d
                                               where d.id = p_delivery_id and d.patient_id = p_patient_id
                                                 and d.facility_id = p_facility_id
                                                 and d.status not in ('CANCELLED', 'CLOSED')) then
    raise exception 'Cet accouchement n''est pas en cours pour cette patiente dans cet établissement.' using errcode = '22023';
  end if;

  insert into public.pharmacy_requests (organization_id, facility_id, service_id, requested_by, priority, reason,
                                        patient_id, encounter_id, surgery_id, delivery_id, request_id, care_id)
  values (v_org, p_facility_id, p_service_id, auth.uid(), p_priority, v_reason, p_patient_id, p_encounter_id,
          p_surgery_id, p_delivery_id, p_request_id, p_care_id)
  returning * into v_row;
  perform app.write_pharmacy_request_items(v_row, p_lines);
  perform app.emit_event('pharmacy.request_submitted', 'pharmacy_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('priority', v_row.priority, 'care_id', v_row.care_id));
  return v_row;
end;
$$;
comment on function public.submit_pharmacy_request is
  'Envoie une demande de produits à la pharmacie, pour un service, un patient ou un soin du plan de soins (pharmacy.request).';
revoke all on function public.submit_pharmacy_request(uuid, uuid, text, jsonb, text, uuid, uuid, uuid, uuid, uuid, uuid)
  from public, anon, service_role;
grant execute on function public.submit_pharmacy_request(uuid, uuid, text, jsonb, text, uuid, uuid, uuid, uuid, uuid, uuid)
  to authenticated;
