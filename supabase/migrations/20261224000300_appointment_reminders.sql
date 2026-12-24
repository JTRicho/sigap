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
  send_from        time        not null default '09:00' check (send_from between time '07:00' and time '17:00'),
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
  -- Numéro (international) au moment de la réponse : s'il change, on redemande.
  phone            varchar(20),
  -- PATIENT_MESSAGE : le patient a répondu STOP à un message.
  source           varchar(20) not null default 'RECEPTION' check (source in ('RECEPTION', 'PATIENT_MESSAGE')),
  created_at       timestamptz not null default now(),
  created_by       uuid        default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  constraint patient_reminder_consents_patient_unique unique (patient_id),
  constraint patient_reminder_consents_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint patient_reminder_consents_phone check (not accepts or phone is not null),
  constraint patient_reminder_consents_stop check (source = 'RECEPTION' or not accepts)
);
comment on table public.patient_reminder_consents is 'Le patient accepte ou refuse les rappels par WhatsApp ou SMS ; l''historique est dans le journal d''audit.';

-- Numéros qui ont répondu STOP : plus rien n'y part, quel que soit le patient, jusqu'à un nouvel accord confirmé.
create table public.reminder_stopped_phones (
  phone       varchar(20) primary key,
  stopped_at  timestamptz not null default now()
);
comment on table public.reminder_stopped_phones is 'Numéros (format international) qui ne veulent plus de messages.';
-- Recherche des patients d'un numéro, toutes organisations confondues.
create index patients_phone_digits_tail_idx on public.patients (right(app.phone_digits(phone), 8));

-- Un message par rendez-vous et par moyen. Ni numéro ni texte : seulement ce qu'il est devenu.
create table public.appointment_reminders (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  facility_id          uuid         not null,
  appointment_id       uuid         not null references public.appointments (id),
  channel              varchar(10)  not null check (channel in ('WHATSAPP', 'SMS')),
  -- SENDING : confié à l'envoi, résultat inconnu. WAITING : sûrement pas parti (compte en panne), sera réessayé.
  status               varchar(10)  not null default 'SENDING'
                         check (status in ('SENDING', 'SENT', 'WAITING', 'DELIVERED', 'READ', 'FAILED')),
  provider_message_id  varchar(200),
  -- Essais précédents, refusés : leurs nouvelles tardives ne comptent plus.
  failed_message_ids   text[] not null default '{}',
  error                varchar(300),
  -- Premier essai : c'est lui qui fait partir le délai avant le SMS.
  first_claimed_at     timestamptz  not null default now(),
  claimed_at           timestamptz  not null default now(),
  next_try_at          timestamptz,
  status_at            timestamptz  not null default now(),
  constraint appointment_reminders_once unique (appointment_id, channel),
  constraint appointment_reminders_error check ((status in ('FAILED', 'WAITING')) = (error is not null) and (status = 'WAITING') = (next_try_at is not null)),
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
  foreach t in array array['reminder_settings', 'patient_reminder_consents', 'appointment_reminders', 'reminder_channel_health', 'reminder_stopped_phones'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
  end loop;
end;
$$;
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

-- Le patient est-il encore attendu, à cette date, par ce praticien ? (jamais de rappel sinon)
create function app.reminder_is_useful(p_appointment public.appointments)
returns boolean
language sql
stable
set search_path = ''
as $$
  select app.appointment_state(p_appointment) in ('SCHEDULED', 'CONFIRMED')
         and exists (select 1 from public.patients p where p.id = p_appointment.patient_id and p.status = 'ACTIVE')
         and app.is_bookable(p_appointment.practitioner_id, p_appointment.facility_id)
         and exists (select 1 from public.practitioner_agendas g
                     where g.practitioner_id = p_appointment.practitioner_id and g.facility_id = p_appointment.facility_id and g.is_active)
         and not app.practitioner_is_absent(p_appointment.practitioner_id, p_appointment.facility_id, p_appointment.starts_at, p_appointment.ends_at)
$$;

-- Le même message (établissement, heure, téléphone) est déjà parti pour un autre rendez-vous :
-- deux enfants d'une famille, ou rendez-vous redonné à la même heure.
create function app.same_reminder_sent(a public.appointments, p_channel text default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.appointments o
    join public.appointment_reminders r on r.appointment_id = o.id
    join public.patients p on p.id = o.patient_id
    where o.facility_id = a.facility_id and o.starts_at = a.starts_at and o.id <> a.id
      and (r.status in ('DELIVERED', 'READ') or (r.status in ('SENDING', 'SENT') and r.channel = coalesce(p_channel, r.channel)))
      and app.benin_msisdn(p.phone) = (select app.benin_msisdn(q.phone) from public.patients q where q.id = a.patient_id))
$$;

-- Réponse du patient pour son numéro actuel : true, false, ou null s'il faut (re)demander.
create function app.reminder_consent(p_patient_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when exists (select 1 from public.reminder_stopped_phones t where t.phone = app.benin_msisdn(p.phone)) then false
    when c.accepts and c.phone is distinct from app.benin_msisdn(p.phone) then null
    else c.accepts
  end
  from public.patients p left join public.patient_reminder_consents c on c.patient_id = p.id
  where p.id = p_patient_id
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

-- Les messages partent-ils en ce moment ? L'envoi passe toutes les cinq minutes : un silence de vingt minutes est une panne.
create function app.reminders_work(p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.reminders_connected() and exists (
    select 1 from public.reminder_settings s
    join public.facilities f on f.id = s.facility_id and f.status = 'ACTIVE' and btrim(f.phone) <> ''
    left join public.reminder_channel_health h on h.channel = 'WHATSAPP'
    where s.facility_id = p_facility_id and s.is_enabled and h.problem is null
      and greatest(h.last_run_at, s.updated_at) > now() - interval '20 minutes')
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
    timeout_milliseconds := 120000);
end;
$$;

revoke all on function app.benin_msisdn(text), app.reminders_connected(), app.launch_reminders(), app.reminders_work(uuid),
  app.same_reminder_sent(public.appointments, text),
  app.reminder_is_useful(public.appointments), app.reminder_consent(uuid) from public;
grant execute on function app.benin_msisdn(text) to authenticated, service_role;

select cron.schedule('appointment-reminders', '*/5 * * * *', 'select app.launch_reminders()');

-- -----------------------------------------------------------------------------
-- Réglages et accord du patient
-- -----------------------------------------------------------------------------
create function public.get_reminder_settings(p_facility_id uuid)
returns table (
  is_enabled boolean, send_from time, updated_at timestamptz, connected boolean, working boolean, sms_available boolean,
  facility_phone text, last_sent_at timestamptz, problem text)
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
         app.reminders_work(f.id),
         exists (select 1 from public.reminder_channel_health h where h.channel = 'SMS' and h.last_run_at > now() - interval '1 day'),
         nullif(btrim(f.phone), '')::text,
         (select max(r.status_at) from public.appointment_reminders r
          where r.facility_id = f.id and r.status in ('SENT', 'DELIVERED', 'READ')),
         -- Détail technique du fournisseur : pour l'administrateur seulement.
         case when app.has_permission('admin.manage_settings', p_facility_id) then
           (select string_agg(h.channel || ' : ' || h.problem, ' ; ' order by h.channel desc)
            from public.reminder_channel_health h where h.problem is not null) end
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
  -- Null = numéro pas touché à l'écran (ne pas écraser celui qu'un collègue vient de corriger).
  v_phone text := btrim(p_phone);
  v_row   public.reminder_settings;
begin
  if not exists (select 1 from public.facilities f where f.id = p_facility_id and f.organization_id = v_org)
     or not app.has_permission('admin.manage_settings', p_facility_id) then
    raise exception 'Seul l''administrateur règle les rappels automatiques.' using errcode = '42501';
  end if;
  if p_is_enabled is null or p_send_from is null or p_send_from not between time '07:00' and time '17:00' then
    raise exception 'Choisissez une heure d''envoi entre 7 h et 17 h.' using errcode = '22023';
  end if;
  if p_is_enabled and not app.reminders_connected() then
    raise exception 'L''envoi des messages n''est pas encore relié : les rappels ne peuvent pas être allumés.' using errcode = '22023';
  end if;
  if length(v_phone) > 30 or v_phone <> '' and v_phone !~ '^[0-9+ ().-]*[0-9][0-9+ ().-]*$' then
    raise exception 'Téléphone de l''établissement : 30 caractères au plus, des chiffres et des espaces.' using errcode = '22023';
  end if;
  if p_is_enabled and coalesce(v_phone, (select f.phone from public.facilities f where f.id = p_facility_id), '') !~ '[0-9]' then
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
  if v_phone is not null then
    update public.facilities set phone = nullif(v_phone, '') where id = p_facility_id and phone is distinct from nullif(v_phone, '');
  end if;
end;
$$;
comment on function public.save_reminder_settings is 'Allume ou éteint les rappels d''un établissement et note son téléphone (admin.manage_settings).';

create function public.get_reminder_consent(p_patient_id uuid)
returns table (accepts boolean, stopped_at timestamptz, phone_ok boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.has_permission('patient.view') then
    raise exception 'Vous n''avez pas accès aux patients.' using errcode = '42501';
  end if;
  return query
  select app.reminder_consent(p.id), t.stopped_at, app.benin_msisdn(p.phone) is not null
  from public.patients p left join public.reminder_stopped_phones t on t.phone = app.benin_msisdn(p.phone)
  where p.id = p_patient_id and p.organization_id = app.current_organization_id();
end;
$$;
comment on function public.get_reminder_consent is 'Le patient accepte-t-il les rappels ? Null : à demander (jamais demandé, ou numéro changé).';

create function public.set_reminder_consent(p_patient_id uuid, p_accepts boolean, p_confirmed boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_patient public.patients;
  v_phone   text;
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
  v_phone := app.benin_msisdn(v_patient.phone);
  if p_accepts and v_phone is null then
    raise exception 'Notez d''abord un numéro du Bénin dans la fiche du patient : l''accord vaut pour ce numéro.' using errcode = '22023';
  end if;
  if p_accepts and exists (select 1 from public.reminder_stopped_phones t where t.phone = v_phone) then
    if p_confirmed is not true then
      raise exception 'Ce numéro a répondu STOP. Notez l''accord seulement si le patient redemande lui-même les messages.'
        using errcode = '22023', hint = 'CONFIRM:STOPPED';
    end if;
    delete from public.reminder_stopped_phones t where t.phone = v_phone;
  end if;
  insert into public.patient_reminder_consents (organization_id, patient_id, accepts, phone) values (v_org, p_patient_id, p_accepts, v_phone)
  on conflict (patient_id) do update set accepts = excluded.accepts, phone = excluded.phone, source = 'RECEPTION';
end;
$$;
comment on function public.set_reminder_consent is 'Note que le patient accepte ou refuse les rappels par WhatsApp ou SMS.';

-- Pour chaque rendez-vous de la période : dernier message, ou pourquoi il n'y en a pas (plan).
--   OFF éteints ; NONE pas de rappel utile ; ASK accord à demander ; REFUSED ; BAD_PHONE ;
--   LATE trop tard (20 h passées la veille) ; BROKEN l'envoi est en panne ; PLANNED prévu ; null : un message est parti.
create function public.list_appointment_reminders(p_facility_id uuid, p_from date, p_to date)
returns table (appointment_id uuid, plan text, channel text, status text, status_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_time time := app.org_local(v_org, now())::time;
  v_work boolean := app.reminders_work(p_facility_id);
begin
  if not exists (select 1 from public.facilities f where f.id = p_facility_id and f.organization_id = v_org)
     or not app.has_permission('appointment.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux rendez-vous de cet établissement.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 42 then
    raise exception 'Choisissez une période de six semaines au plus.' using errcode = '22023';
  end if;
  return query
  select a.id,
         case when r.id is not null then null
              when not coalesce(s.is_enabled, false) then 'OFF'
              when not app.reminder_is_useful(a) or a.starts_at < app.org_day_start(v_org, app.org_today(v_org) + 1) then 'NONE'
              when not app.reminder_consent(a.patient_id) then 'REFUSED'
              when app.benin_msisdn(p.phone) is null then 'BAD_PHONE'
              when app.reminder_consent(a.patient_id) is null then 'ASK'
              when app.same_reminder_sent(a) then 'SHARED'
              when a.starts_at < app.org_day_start(v_org, app.org_today(v_org) + 2) and v_time >= time '20:00' then 'LATE'
              when not v_work or exists (select 1 from public.appointment_reminders m where m.appointment_id = a.id and m.status = 'WAITING')
                then 'BROKEN'
              else 'PLANNED' end,
         r.channel::text, r.status::text, r.status_at
  from public.appointments a
  join public.patients p on p.id = a.patient_id
  left join public.reminder_settings s on s.facility_id = a.facility_id
  -- Un message arrivé compte plus qu'un échec ou qu'un envoi sans nouvelle ; un message en attente n'est pas parti.
  left join lateral (
    select m.* from public.appointment_reminders m where m.appointment_id = a.id and m.status <> 'WAITING'
    order by (m.status in ('DELIVERED', 'READ')) desc, m.claimed_at desc, m.channel limit 1) r on true
  where a.facility_id = p_facility_id
    and a.starts_at >= app.org_day_start(v_org, p_from) and a.starts_at < app.org_day_start(v_org, p_to + 1);
end;
$$;
comment on function public.list_appointment_reminders is 'Rappel de chaque rendez-vous d''une période : message parti, prévu, ou raison de son absence.';

revoke all on function public.get_reminder_settings(uuid), public.save_reminder_settings(uuid, boolean, time, text, timestamptz),
  public.get_reminder_consent(uuid),
  public.set_reminder_consent(uuid, boolean, boolean), public.list_appointment_reminders(uuid, date, date) from public, anon;
grant execute on function public.get_reminder_settings(uuid), public.save_reminder_settings(uuid, boolean, time, text, timestamptz),
  public.get_reminder_consent(uuid),
  public.set_reminder_consent(uuid, boolean, boolean), public.list_appointment_reminders(uuid, date, date) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Envoi : réservé aux fonctions Edge (service_role)
-- -----------------------------------------------------------------------------

-- Prend les prochains messages à envoyer : rendez-vous de demain, entre l'heure réglée et 20 h.
-- La ligne est écrite AVANT l'envoi : en cas de coupure, on préfère un message perdu à un message en double.
-- Un message en attente (compte en panne) repasse après ceux jamais essayés : il ne bloque pas les autres.
-- SMS : si WhatsApp a échoué, ou n'est pas arrivé après deux heures (une demi-heure à partir de 17 h).
create function public.claim_appointment_reminders(p_channel text, p_limit integer default 1, p_now timestamptz default now())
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
    join public.appointments a on a.facility_id = s.facility_id and a.status in ('SCHEDULED', 'CONFIRMED', 'ARRIVED')
      and a.starts_at >= app.org_day_start(s.organization_id, l.t::date + 1)
      and a.starts_at < app.org_day_start(s.organization_id, l.t::date + 2)
    join public.patients p on p.id = a.patient_id
    left join public.appointment_reminders w on w.appointment_id = a.id and w.channel = 'WHATSAPP'
    left join public.appointment_reminders m on m.appointment_id = a.id and m.channel = 'SMS'
    where s.is_enabled and l.t::time >= s.send_from and l.t::time < time '20:00'
      and app.benin_msisdn(p.phone) is not null
      and app.reminder_consent(p.id)
      and app.reminder_is_useful(a)
      -- Deux enfants à la même heure, rendez-vous redonné : le même message n'arrive qu'une fois sur un téléphone.
      and not app.same_reminder_sent(a, p_channel)
      and case p_channel
        when 'WHATSAPP' then m.id is null and (w.id is null or (w.status = 'WAITING' and w.next_try_at <= p_now))
        else (m.id is null or (m.status = 'WAITING' and m.next_try_at <= p_now))
             and (w.status = 'FAILED' or (w.status in ('SENDING', 'SENT', 'WAITING') and w.first_claimed_at <=
                    p_now - case when l.t::time >= time '17:00' then interval '30 minutes' else interval '2 hours' end))
      end
    order by (case p_channel when 'WHATSAPP' then w.next_try_at else m.next_try_at end) nulls first, a.starts_at, a.id
    limit least(greatest(coalesce(p_limit, 1), 1), 100)
    for update of a skip locked
  ), claimed as (
    insert into public.appointment_reminders as r
      (organization_id, facility_id, appointment_id, channel, first_claimed_at, claimed_at, status_at)
    select d.organization_id, d.facility_id, d.id, p_channel, p_now, p_now, p_now from due d
    on conflict on constraint appointment_reminders_once do update
      set status = 'SENDING', claimed_at = p_now, status_at = p_now, next_try_at = null, error = null,
          failed_message_ids = array_remove(r.failed_message_ids || r.provider_message_id::text, null), provider_message_id = null
      where r.status = 'WAITING'
    returning r.id, r.appointment_id
  )
  -- Meta refuse les retours à la ligne et les longues suites d'espaces.
  select k.id, d.phone, left(regexp_replace(btrim(d.name), '\s+', ' ', 'g'), 100), regexp_replace(btrim(d.facility_phone), '\s+', ' ', 'g'),
         d.local_start::date, to_char(d.local_start, 'HH24:MI')
  from claimed k join due d on d.id = k.appointment_id
  order by d.local_start;
end;
$$;
comment on function public.claim_appointment_reminders is 'Prend les rappels à envoyer maintenant par ce moyen (une seule fois chacun).';

-- Ce que devient un message. Les nouvelles arrivent dans le désordre : on n'avance que vers l'avant.
-- WAITING : le compte a refusé (clé, facture, limite), le message n'est pas parti ; nouvel essai dans quinze minutes.
create function public.record_reminder_status(
  p_reminder_id uuid, p_status text, p_error text default null, p_provider_message_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rank constant jsonb := '{"SENDING": 0, "SENT": 1, "WAITING": 2, "FAILED": 2, "DELIVERED": 3, "READ": 4}'::jsonb;
  v_row  public.appointment_reminders;
begin
  if p_status is null or p_status not in ('SENT', 'WAITING', 'DELIVERED', 'READ', 'FAILED') then
    raise exception 'État de message inconnu.' using errcode = '22023';
  end if;
  select r.* into v_row from public.appointment_reminders r where r.id = p_reminder_id for update;
  if not found
     or ((v_rank ->> p_status)::integer <= (v_rank ->> v_row.status::text)::integer
         -- Cru perdu, mais Meta annonce qu'il est bien parti.
         and not coalesce(p_status = 'SENT' and v_row.status = 'WAITING' and v_row.provider_message_id is null and p_provider_message_id <> '', false))
     -- Échec d'un essai précédent, reçu après un nouvel essai.
     or (p_status in ('SENT', 'WAITING', 'FAILED')
         and (v_row.provider_message_id <> p_provider_message_id or p_provider_message_id = any (v_row.failed_message_ids))) then
    return;
  end if;
  update public.appointment_reminders
  set status = p_status, status_at = now(),
      provider_message_id = coalesce(left(p_provider_message_id, 200), provider_message_id),
      next_try_at = case when p_status = 'WAITING' then now() + interval '15 minutes' end,
      error = case when p_status in ('WAITING', 'FAILED') then coalesce(nullif(left(btrim(p_error), 300), ''), 'Message refusé') end
  where id = v_row.id;
  -- Un ennui isolé peut venir de ce seul message ; répété à un nouvel essai, c'est le compte.
  if p_status = 'WAITING' and v_row.claimed_at > v_row.first_claimed_at then
    insert into public.reminder_channel_health as h (channel, problem)
    values (v_row.channel, coalesce(nullif(left(btrim(p_error), 300), ''), 'Message refusé'))
    on conflict (channel) do update set problem = excluded.problem;
  end if;
end;
$$;
comment on function public.record_reminder_status is 'Note le résultat d''un envoi ou une nouvelle du fournisseur.';

-- Un passage sans panne ni message parti ne prouve rien : la panne précédente reste affichée.
create function public.record_reminder_run(p_channel text, p_problem text default null, p_sent integer default 0)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.reminder_channel_health as h (channel, last_run_at, problem)
  values (p_channel, now(), nullif(left(btrim(p_problem), 300), ''))
  on conflict (channel) do update set last_run_at = excluded.last_run_at,
    problem = case when excluded.problem is not null then excluded.problem 
                   when p_sent > 0 or h.problem = 'compte pas encore relié' then null else h.problem end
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
  insert into public.reminder_stopped_phones (phone) values (v_phone) on conflict (phone) do nothing;
  insert into public.patient_reminder_consents (organization_id, patient_id, accepts, phone, source)
  select p.organization_id, p.id, false, v_phone, 'PATIENT_MESSAGE' from public.patients p
  where right(app.phone_digits(p.phone), 8) = right(v_phone, 8) and app.benin_msisdn(p.phone) = v_phone
  on conflict (patient_id) do update set accepts = false, phone = excluded.phone, source = 'PATIENT_MESSAGE'
    where public.patient_reminder_consents.accepts;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
comment on function public.stop_reminders_for_phone is 'Refus reçu par message (STOP).';

revoke all on function public.claim_appointment_reminders(text, integer, timestamptz),
  public.record_reminder_status(uuid, text, text, text), public.record_reminder_run(text, text, integer),
  public.stop_reminders_for_phone(text) from public, anon, authenticated;
grant execute on function public.claim_appointment_reminders(text, integer, timestamptz),
  public.record_reminder_status(uuid, text, text, text), public.record_reminder_run(text, text, integer),
  public.stop_reminders_for_phone(text) to service_role;
