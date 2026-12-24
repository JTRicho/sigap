-- =============================================================================
-- Rendez-vous (4/4) : rappels automatiques la veille, par WhatsApp puis par SMS si WhatsApp échoue.
-- Éteints par défaut. Le message donne la clinique, la date et l'heure : jamais le nom du patient,
-- le motif ni le service. Un message n'est jamais envoyé deux fois par le même moyen.
-- L'envoi est fait par la fonction Edge send-reminders, lancée toutes les cinq minutes.
-- =============================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Réglage par établissement (aucune ligne = éteint).
create table public.reminder_settings (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid        not null references public.organizations (id),
  facility_id      uuid        not null,
  is_enabled       boolean     not null default false,
  -- Heure à partir de laquelle les messages partent, la veille (heure de l'organisation).
  send_from        time        not null default '09:00' check (send_from between time '07:00' and time '18:00'),
  created_at       timestamptz not null default now(),
  created_by       uuid        default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  constraint reminder_settings_facility_unique unique (facility_id),
  constraint reminder_settings_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.reminder_settings is 'Rappels automatiques des rendez-vous : éteints tant qu''aucune ligne ne les allume.';

-- Accord du patient (aucune ligne = pas encore demandé, donc aucun message).
create table public.patient_reminder_consents (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid        not null references public.organizations (id),
  patient_id       uuid        not null,
  accepts          boolean     not null,
  -- PATIENT_MESSAGE : le patient a répondu STOP à un message.
  source           varchar(20) not null default 'RECEPTION' check (source in ('RECEPTION', 'PATIENT_MESSAGE')),
  created_at       timestamptz not null default now(),
  created_by       uuid        default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  constraint patient_reminder_consents_patient_unique unique (patient_id),
  constraint patient_reminder_consents_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint patient_reminder_consents_stop check (source = 'RECEPTION' or not accepts)
);
comment on table public.patient_reminder_consents is 'Le patient accepte ou refuse les rappels par WhatsApp ou SMS ; l''historique est dans le journal d''audit.';

-- Un message par rendez-vous et par moyen. Ni numéro ni texte : seulement ce qu'il est devenu.
create table public.appointment_reminders (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  facility_id          uuid         not null,
  appointment_id       uuid         not null references public.appointments (id),
  channel              varchar(10)  not null check (channel in ('WHATSAPP', 'SMS')),
  -- SENDING : confié à l'envoi, résultat inconnu.
  status               varchar(10)  not null default 'SENDING' check (status in ('SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED')),
  provider_message_id  varchar(200),
  error                varchar(300),
  claimed_at           timestamptz  not null default now(),
  status_at            timestamptz  not null default now(),
  constraint appointment_reminders_once unique (appointment_id, channel),
  constraint appointment_reminders_error check ((status = 'FAILED') = (error is not null)),
  constraint appointment_reminders_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.appointment_reminders is 'Rappels envoyés, écrits seulement par les fonctions Edge (service_role).';
create index appointment_reminders_facility_idx on public.appointment_reminders (facility_id, claimed_at);

-- Dernière panne de chaque moyen (compte refusé, facture impayée…), montrée dans les réglages.
create table public.reminder_channel_health (
  channel       varchar(10)  primary key check (channel in ('WHATSAPP', 'SMS')),
  last_run_at   timestamptz  not null default now(),
  problem       varchar(300)
);
comment on table public.reminder_channel_health is 'Dernier passage de l''envoi et panne en cours, par moyen.';

do $$
declare
  t text;
begin
  foreach t in array array['reminder_settings', 'patient_reminder_consents'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
  end loop;
  create trigger audit after insert or update or delete on public.reminder_settings
    for each row execute function app.audit_row('appointment');
  create trigger audit after insert or update or delete on public.patient_reminder_consents
    for each row execute function app.audit_row('patient');
  foreach t in array array['reminder_settings', 'patient_reminder_consents', 'appointment_reminders', 'reminder_channel_health'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
  end loop;
end;
$$;
grant select on public.patient_reminder_consents to authenticated;
create policy patient_reminder_consents_select on public.patient_reminder_consents
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('patient.view')));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Numéro du Bénin au format international (229 + 10 chiffres). Les anciens numéros à 8 chiffres
-- reçoivent 01. Null si le numéro est étranger ou mal écrit : aucun message, l'accueil appelle.
create function app.benin_msisdn(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_phone ~ '^\s*(\+|00)' and regexp_replace(p_phone, '[^0-9]', '', 'g') !~ '^(00)?229' then null
    when app.phone_digits(p_phone) ~ '^01[0-9]{8}$' then '229' || app.phone_digits(p_phone)
    when app.phone_digits(p_phone) ~ '^[0-9]{8}$' then '22901' || app.phone_digits(p_phone)
  end
$$;

-- L'adresse de la fonction d'envoi et son mot de passe sont rangés dans le coffre (Vault).
create function app.reminders_connected()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) = 2 from vault.decrypted_secrets s
  where s.name in ('reminders_project_url', 'reminders_secret') and btrim(coalesce(s.decrypted_secret, '')) <> ''
$$;

-- Lance l'envoi. Ne fait rien si aucun établissement n'a allumé les rappels ou si rien n'est relié.
create function app.launch_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.reminder_settings s where s.is_enabled) or not app.reminders_connected() then
    return;
  end if;
  perform net.http_post(
    url := (select rtrim(s.decrypted_secret, '/') from vault.decrypted_secrets s where s.name = 'reminders_project_url')
           || '/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-reminders-secret',
                 (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'reminders_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
end;
$$;

revoke all on function app.benin_msisdn(text), app.reminders_connected(), app.launch_reminders() from public;
grant execute on function app.benin_msisdn(text) to authenticated, service_role;

select cron.schedule('appointment-reminders', '*/5 * * * *', 'select app.launch_reminders()');

-- -----------------------------------------------------------------------------
-- Réglages et accord du patient
-- -----------------------------------------------------------------------------
create function public.get_reminder_settings(p_facility_id uuid)
returns table (
  is_enabled boolean, send_from time, updated_at timestamptz, connected boolean, facility_phone text,
  last_run_at timestamptz, whatsapp_problem text, sms_problem text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.facilities f where f.id = p_facility_id and f.organization_id = app.current_organization_id())
     or not (app.has_permission('admin.manage_settings', p_facility_id) or app.has_permission('appointment.view', p_facility_id)) then
    raise exception 'Vous n''avez pas accès à ces réglages.' using errcode = '42501';
  end if;
  return query
  select coalesce(s.is_enabled, false), coalesce(s.send_from, time '09:00'), s.updated_at, app.reminders_connected(),
         nullif(btrim(f.phone), '')::text,
         (select max(h.last_run_at) from public.reminder_channel_health h),
         (select h.problem::text from public.reminder_channel_health h where h.channel = 'WHATSAPP'),
         (select h.problem::text from public.reminder_channel_health h where h.channel = 'SMS')
  from public.facilities f left join public.reminder_settings s on s.facility_id = f.id
  where f.id = p_facility_id;
end;
$$;
comment on function public.get_reminder_settings is 'Réglage des rappels d''un établissement et état de l''envoi.';

create function public.save_reminder_settings(
  p_facility_id uuid, p_is_enabled boolean, p_send_from time, p_phone text, p_expected_updated_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_phone text := nullif(btrim(p_phone), '');
  v_row   public.reminder_settings;
begin
  if not exists (select 1 from public.facilities f where f.id = p_facility_id and f.organization_id = v_org)
     or not app.has_permission('admin.manage_settings', p_facility_id) then
    raise exception 'Seul l''administrateur règle les rappels automatiques.' using errcode = '42501';
  end if;
  if p_is_enabled is null or p_send_from is null or p_send_from not between time '07:00' and time '18:00' then
    raise exception 'Choisissez une heure d''envoi entre 7 h et 18 h.' using errcode = '22023';
  end if;
  if p_is_enabled and not app.reminders_connected() then
    raise exception 'L''envoi des messages n''est pas encore relié : les rappels ne peuvent pas être allumés.' using errcode = '22023';
  end if;
  if length(v_phone) > 30 or v_phone !~ '^[0-9+ ().-]*[0-9][0-9+ ().-]*$' then
    raise exception 'Téléphone de l''établissement : 30 caractères au plus, des chiffres et des espaces.' using errcode = '22023';
  end if;
  if p_is_enabled and v_phone is null then
    raise exception 'Indiquez le téléphone de l''établissement : le message le donne au patient.' using errcode = '22023';
  end if;
  insert into public.reminder_settings (organization_id, facility_id) values (v_org, p_facility_id)
  on conflict (facility_id) do nothing returning * into v_row;
  if v_row.id is null then
    select s.* into v_row from public.reminder_settings s where s.facility_id = p_facility_id for update;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ces réglages ont été modifiés entre-temps. Rechargez-les.' using errcode = '40001';
    end if;
  end if;
  update public.reminder_settings set is_enabled = p_is_enabled, send_from = p_send_from where id = v_row.id;
  update public.facilities set phone = v_phone where id = p_facility_id and phone is distinct from v_phone;
end;
$$;
comment on function public.save_reminder_settings is 'Allume ou éteint les rappels d''un établissement et note son téléphone (admin.manage_settings).';

create function public.set_reminder_consent(p_patient_id uuid, p_accepts boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_patient public.patients;
begin
  if not (app.has_permission('patient.update') or app.has_permission('appointment.manage') or app.has_permission('appointment.manage_own')) then
    raise exception 'Vous ne pouvez pas noter l''accord d''un patient.' using errcode = '42501';
  end if;
  select p.* into v_patient from public.patients p where p.id = p_patient_id and p.organization_id = v_org;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if p_accepts is null then
    raise exception 'Indiquez si le patient accepte ou refuse.' using errcode = '22023';
  end if;
  if p_accepts and v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;
  insert into public.patient_reminder_consents (organization_id, patient_id, accepts) values (v_org, p_patient_id, p_accepts)
  on conflict (patient_id) do update set accepts = excluded.accepts, source = 'RECEPTION';
end;
$$;
comment on function public.set_reminder_consent is 'Note que le patient accepte ou refuse les rappels par WhatsApp ou SMS.';

-- Pour chaque rendez-vous de la période : accord, numéro utilisable et dernier message.
create function public.list_appointment_reminders(p_facility_id uuid, p_from date, p_to date)
returns table (appointment_id uuid, accepts boolean, phone_ok boolean, channel text, status text, status_at timestamptz, error text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if not exists (select 1 from public.facilities f where f.id = p_facility_id and f.organization_id = v_org)
     or not app.has_permission('appointment.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux rendez-vous de cet établissement.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 42 then
    raise exception 'Choisissez une période de six semaines au plus.' using errcode = '22023';
  end if;
  return query
  select a.id, c.accepts, app.benin_msisdn(p.phone) is not null, r.channel::text, r.status::text, r.status_at, r.error::text
  from public.appointments a
  join public.patients p on p.id = a.patient_id
  left join public.patient_reminder_consents c on c.patient_id = a.patient_id
  -- Un message arrivé compte plus qu'un échec ou qu'un envoi sans nouvelle.
  left join lateral (
    select m.* from public.appointment_reminders m where m.appointment_id = a.id
    order by (m.status in ('DELIVERED', 'READ')) desc, m.claimed_at desc, m.channel limit 1) r on true
  where a.facility_id = p_facility_id
    and a.starts_at >= app.org_day_start(v_org, p_from) and a.starts_at < app.org_day_start(v_org, p_to + 1);
end;
$$;
comment on function public.list_appointment_reminders is 'Accord du patient et état du rappel, pour les rendez-vous d''une période.';

revoke all on function public.get_reminder_settings(uuid), public.save_reminder_settings(uuid, boolean, time, text, timestamptz),
  public.set_reminder_consent(uuid, boolean), public.list_appointment_reminders(uuid, date, date) from public, anon;
grant execute on function public.get_reminder_settings(uuid), public.save_reminder_settings(uuid, boolean, time, text, timestamptz),
  public.set_reminder_consent(uuid, boolean), public.list_appointment_reminders(uuid, date, date) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Envoi : réservé aux fonctions Edge (service_role)
-- -----------------------------------------------------------------------------

-- Prend les prochains messages à envoyer : rendez-vous de demain, entre l'heure réglée et 20 h.
-- La ligne est écrite AVANT l'envoi : en cas de panne, on préfère un message perdu à un message en double.
-- SMS : seulement si WhatsApp a échoué, ou reste sans nouvelle depuis deux heures.
create function public.claim_appointment_reminders(p_channel text, p_limit integer default 20, p_now timestamptz default now())
returns table (reminder_id uuid, phone text, facility_name text, facility_phone text, day date, at_time text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_channel is null or p_channel not in ('WHATSAPP', 'SMS') then
    raise exception 'Moyen d''envoi inconnu.' using errcode = '22023';
  end if;
  return query
  with due as (
    select a.id, a.organization_id, a.facility_id, app.benin_msisdn(p.phone) as phone, f.name, f.phone as facility_phone,
           app.org_local(a.organization_id, a.starts_at) as local_start
    from public.reminder_settings s
    join public.facilities f on f.id = s.facility_id and f.status = 'ACTIVE' and btrim(f.phone) <> ''
    join public.organizations o on o.id = s.organization_id and o.status = 'ACTIVE'
    cross join lateral (select app.org_local(s.organization_id, p_now) as t) l
    join public.appointments a on a.facility_id = s.facility_id and a.status in ('SCHEDULED', 'CONFIRMED')
      and a.starts_at >= app.org_day_start(s.organization_id, l.t::date + 1)
      and a.starts_at < app.org_day_start(s.organization_id, l.t::date + 2)
    join public.patients p on p.id = a.patient_id and p.status = 'ACTIVE' and app.benin_msisdn(p.phone) is not null
    join public.patient_reminder_consents c on c.patient_id = a.patient_id and c.accepts
    where s.is_enabled and l.t::time >= s.send_from and l.t::time < time '20:00'
      and not app.practitioner_is_absent(a.practitioner_id, a.facility_id, a.starts_at, a.ends_at)
      and not exists (select 1 from public.appointment_reminders r where r.appointment_id = a.id and r.channel = p_channel)
      and (p_channel = 'WHATSAPP' or exists (
        select 1 from public.appointment_reminders r where r.appointment_id = a.id and r.channel = 'WHATSAPP'
          and (r.status = 'FAILED' or (r.status in ('SENDING', 'SENT') and r.claimed_at <= p_now - interval '2 hours'))))
    order by a.starts_at, a.id
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    for update of a skip locked
  ), claimed as (
    insert into public.appointment_reminders as r (organization_id, facility_id, appointment_id, channel, claimed_at, status_at)
    select d.organization_id, d.facility_id, d.id, p_channel, p_now, p_now from due d
    on conflict on constraint appointment_reminders_once do nothing
    returning r.id, r.appointment_id
  )
  select k.id, d.phone, d.name::text, btrim(d.facility_phone)::text, d.local_start::date, to_char(d.local_start, 'HH24:MI')
  from claimed k join due d on d.id = k.appointment_id
  order by d.local_start;
end;
$$;
comment on function public.claim_appointment_reminders is 'Prend les rappels à envoyer maintenant par ce moyen (une seule fois chacun).';

-- Le compte a refusé (mot de passe, facture, limite) : rien n'est parti, on réessaiera au prochain passage.
create function public.release_appointment_reminders(p_reminder_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.appointment_reminders r where r.id = any (p_reminder_ids) and r.status = 'SENDING'
$$;
comment on function public.release_appointment_reminders is 'Rend des rappels pris mais sûrement pas partis.';

-- Ce que devient un message. Les nouvelles arrivent dans le désordre : on n'avance que vers l'avant.
create function public.record_reminder_status(
  p_reminder_id uuid, p_status text, p_error text default null, p_provider_message_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rank constant jsonb := '{"SENDING": 0, "SENT": 1, "FAILED": 2, "DELIVERED": 3, "READ": 4}'::jsonb;
begin
  if p_status is null or p_status not in ('SENT', 'DELIVERED', 'READ', 'FAILED') then
    raise exception 'État de message inconnu.' using errcode = '22023';
  end if;
  update public.appointment_reminders r
  set provider_message_id = coalesce(r.provider_message_id, left(p_provider_message_id, 200)),
      status    = case when n.forward then p_status else r.status end,
      status_at = case when n.forward then now() else r.status_at end,
      error     = case when not n.forward then r.error
                       when p_status = 'FAILED' then coalesce(nullif(left(btrim(p_error), 300), ''), 'Message refusé') end
  from (select m.id, (v_rank ->> p_status)::int > (v_rank ->> m.status::text)::int as forward
        from public.appointment_reminders m where m.id = p_reminder_id for update) n
  where r.id = n.id;
end;
$$;
comment on function public.record_reminder_status is 'Note le résultat d''un envoi ou une nouvelle du fournisseur.';

create function public.record_reminder_run(p_channel text, p_problem text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.reminder_channel_health (channel, last_run_at, problem)
  values (p_channel, now(), nullif(left(btrim(p_problem), 300), ''))
  on conflict (channel) do update set last_run_at = excluded.last_run_at, problem = excluded.problem
$$;
comment on function public.record_reminder_run is 'Note le passage de l''envoi et la panne éventuelle du compte.';

-- Le patient répond STOP : plus aucun message à ce numéro, même s'il sert à plusieurs patients.
create function public.stop_reminders_for_phone(p_phone text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := app.benin_msisdn('+' || regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'));
  v_count integer;
begin
  if v_phone is null then
    return 0;
  end if;
  insert into public.patient_reminder_consents (organization_id, patient_id, accepts, source)
  select p.organization_id, p.id, false, 'PATIENT_MESSAGE' from public.patients p
  where right(app.phone_digits(p.phone), 8) = right(v_phone, 8) and app.benin_msisdn(p.phone) = v_phone
  on conflict (patient_id) do update set accepts = false, source = 'PATIENT_MESSAGE'
    where public.patient_reminder_consents.accepts;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
comment on function public.stop_reminders_for_phone is 'Refus reçu par message (STOP).';

revoke all on function public.claim_appointment_reminders(text, integer, timestamptz), public.release_appointment_reminders(uuid[]),
  public.record_reminder_status(uuid, text, text, text), public.record_reminder_run(text, text),
  public.stop_reminders_for_phone(text) from public, anon, authenticated;
grant execute on function public.claim_appointment_reminders(text, integer, timestamptz), public.release_appointment_reminders(uuid[]),
  public.record_reminder_status(uuid, text, text, text), public.record_reminder_run(text, text),
  public.stop_reminders_for_phone(text) to service_role;
