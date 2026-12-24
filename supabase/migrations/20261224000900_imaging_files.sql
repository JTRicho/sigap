-- =============================================================================
-- Radiologie : images et PDF joints aux examens — décision du 24/12/2026 (remplace le choix D de
-- 20261223001200, « les images ne sont pas enregistrées »).
-- Le radiologue joint des fichiers (JPEG, PNG ou PDF, 20 Mo au plus) à un examen réalisé.
-- Les autres soignants (imaging.view) les voient AVEC le compte rendu : seulement une fois
-- celui-ci validé, comme le texte.
-- Le fichier est rangé dans l'espace privé « imaging » (Supabase Storage), sous le chemin
-- <réalisation>/<uuid>.<extension>, sans nom de patient ; la ligne imaging_files dit à quel examen
-- il appartient. Ordre : envoi du fichier, puis attach_imaging_file. Un fichier envoyé mais jamais
-- rattaché n'est lisible par personne.
-- Rien ne s'efface : un fichier joint par erreur est retiré avec un motif, et n'est plus lisible
-- (limite : une copie déjà téléchargée, ou un lien signé créé avant le retrait, échappe à cette règle).
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('imaging', 'imaging', false, 20971520, array['image/jpeg', 'image/png', 'application/pdf']);

create table public.imaging_files (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid          not null references public.organizations (id),
  facility_id           uuid          not null,
  imaging_order_item_id uuid          not null,
  -- Réalisation montrée par l'image : un examen refait repart sans image.
  performance_id        uuid          not null,
  storage_path          text          not null,
  -- Nom du fichier sur le poste du radiologue, pour l'affichage.
  file_name             varchar(200)  not null,
  mime_type             varchar(50)   not null check (mime_type in ('image/jpeg', 'image/png', 'application/pdf')),
  size_bytes            integer       not null check (size_bytes between 1 and 20971520),
  status                varchar(10)   not null default 'ACTIVE' check (status in ('ACTIVE', 'WITHDRAWN')),
  added_at              timestamptz   not null default now(),
  added_by              uuid          not null references public.profiles (id),
  withdrawn_at          timestamptz,
  withdrawn_by          uuid          references public.profiles (id),
  withdraw_reason       varchar(500),
  created_at            timestamptz   not null default now(),
  created_by            uuid          default auth.uid(),
  updated_at            timestamptz   not null default now(),
  updated_by            uuid,
  constraint imaging_files_path_unique unique (storage_path),
  constraint imaging_files_item
    foreign key (imaging_order_item_id, facility_id, organization_id)
    references public.imaging_order_items (id, facility_id, organization_id),
  constraint imaging_files_performance
    foreign key (performance_id, imaging_order_item_id)
    references public.imaging_performances (id, imaging_order_item_id),
  constraint imaging_files_withdraw_coherent
    check ((status = 'WITHDRAWN') = (withdrawn_at is not null and withdrawn_by is not null and withdraw_reason is not null))
);
comment on table public.imaging_files is
  'Image ou PDF joint à un examen d''imagerie réalisé ; visible avec le compte rendu validé ; retiré avec un motif, jamais effacé.';
create index imaging_files_item_idx on public.imaging_files (imaging_order_item_id);
create index imaging_files_performance_idx on public.imaging_files (performance_id);

-- Verrou en base : rien ne s'efface, un fichier ne change que pour être retiré, une seule fois.
create or replace function app.guard_imaging_files()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by', 'status', 'withdrawn_at', 'withdrawn_by', 'withdraw_reason'];
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Les images de la radiologie ne s''effacent pas : retirez-les avec un motif.' using errcode = '22023';
  end if;
  if old.status = 'WITHDRAWN' or (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
    raise exception 'Un fichier joint ne se modifie pas : retirez-le puis joignez le bon.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger set_created_by before insert on public.imaging_files
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.imaging_files
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.imaging_files
  for each row execute function app.audit_row('imaging');
create trigger guard_imaging before update or delete on public.imaging_files
  for each row execute function app.guard_imaging_files();
create trigger guard_truncate before truncate on public.imaging_files
  for each statement execute function app.guard_imaging_files();

alter table public.imaging_files enable row level security;
revoke all on public.imaging_files from anon;
revoke insert, update, delete, truncate, references, trigger, maintain on public.imaging_files from authenticated;
grant select on public.imaging_files to authenticated;

-- Même règle que le compte rendu : avant sa validation, la radiologie seulement. Un fichier retiré
-- avant la validation n'a été vu par personne d'autre : il ne leur est pas signalé.
create policy imaging_files_select on public.imaging_files
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('imaging.view', facility_id)
         and (app.has_permission('imaging.report', facility_id)
              or exists (select 1 from public.imaging_reports r
                         where r.performance_id = imaging_files.performance_id and r.validated_at is not null
                           and (imaging_files.status = 'ACTIVE' or imaging_files.withdrawn_at >= r.validated_at))));

-- Journal d'audit : comme les comptes rendus, seulement la radiologie. Règle à part (RESTRICTIVE),
-- qui s'ajoute à audit_logs_select sans la réécrire.
create policy audit_logs_imaging_files on public.audit_logs
  as restrictive for select to authenticated
  using (table_name <> 'imaging_files' or app.has_scoped_permission('imaging.report', facility_id));

-- -----------------------------------------------------------------------------
-- Espace de rangement « imaging » : ni remplacement ni effacement (aucune règle UPDATE / DELETE).
-- -----------------------------------------------------------------------------

-- Peut-on envoyer un fichier à ce chemin ? <réalisation>/<uuid>.<extension>, réalisation en cours
-- d'utilisation, dans un établissement où l'utilisateur rédige les comptes rendus.
create or replace function app.can_upload_imaging_file(p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_path is null or p_path !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|pdf)$' then
    return false;
  end if;
  return exists (
    select 1 from public.imaging_performances p
    where p.id = split_part(p_path, '/', 1)::uuid and p.status = 'DONE'
      and p.organization_id = app.current_organization_id()
      and app.has_permission('imaging.report', p.facility_id));
end;
$$;

create policy imaging_files_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'imaging' and app.can_upload_imaging_file(name));
-- Lecture : exactement les fichiers visibles dans imaging_files (sa règle s'applique ici), non retirés.
create policy imaging_files_read on storage.objects
  for select to authenticated
  using (bucket_id = 'imaging'
         and exists (select 1 from public.imaging_files f where f.storage_path = objects.name and f.status = 'ACTIVE'));

-- -----------------------------------------------------------------------------
-- Joindre, retirer
-- -----------------------------------------------------------------------------

-- Le compte rendu de cette réalisation est-il déjà validé (donc peut-être déjà lu) ?
create or replace function app.imaging_performance_reported(p_performance_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.imaging_reports r where r.performance_id = p_performance_id and r.validated_at is not null)
$$;

-- attach_imaging_file : rattache un fichier déjà envoyé. Rejouable : le même chemin rend la même ligne.
create or replace function public.attach_imaging_file(p_item_id uuid, p_path text, p_file_name text)
returns public.imaging_files
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.imaging_orders;
  v_item  public.imaging_order_items;
  v_file  public.imaging_files;
  v_name  text := app.optional_text(p_file_name, 200, 'Nom du fichier');
  v_meta  jsonb;
begin
  select i.* into v_item from public.imaging_order_items i
  where i.id = p_item_id and i.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
  end if;
  v_order := app.lock_imaging_order(v_item.imaging_order_id, 'imaging.report', 'Seul le radiologue joint des images.');
  select i.* into v_item from public.imaging_order_items i where i.id = p_item_id for update;

  select f.* into v_file from public.imaging_files f
  where f.storage_path = p_path and f.imaging_order_item_id = v_item.id;
  if found then
    if v_file.status = 'WITHDRAWN' then
      raise exception 'Ce fichier a été joint puis retiré : choisissez-le à nouveau.' using errcode = '22023';
    end if;
    return v_file;
  end if;
  if v_item.performance_id is null then
    raise exception 'Cet examen n''est pas réalisé : aucune image à joindre.' using errcode = '22023';
  end if;
  if not coalesce(app.can_upload_imaging_file(p_path), false) or split_part(p_path, '/', 1) <> v_item.performance_id::text then
    raise exception 'Cet examen a changé entre-temps. Rechargez la page puis joignez à nouveau le fichier.' using errcode = '40001';
  end if;
  if v_name is null then
    raise exception 'Le fichier n''a pas de nom.' using errcode = '22023';
  end if;
  -- Type et taille constatés par l'espace de rangement ; seul celui qui a envoyé le fichier le rattache.
  select o.metadata into v_meta from storage.objects o
  where o.bucket_id = 'imaging' and o.name = p_path and o.owner_id = auth.uid()::text;
  if v_meta is null then
    raise exception 'Le fichier n''est pas arrivé : envoyez-le à nouveau.' using errcode = '22023';
  end if;
  if (select count(*) from public.imaging_files f where f.performance_id = v_item.performance_id and f.status = 'ACTIVE') >= 30 then
    raise exception 'Trente fichiers au plus par examen : gardez les images utiles au diagnostic.' using errcode = '22023';
  end if;
  insert into public.imaging_files (organization_id, facility_id, imaging_order_item_id, performance_id, storage_path, file_name,
                                    mime_type, size_bytes, added_by)
  values (v_item.organization_id, v_item.facility_id, v_item.id, v_item.performance_id, p_path, v_name,
          v_meta ->> 'mimetype', (v_meta ->> 'size')::integer, auth.uid())
  returning * into v_file;
  -- Ajout après validation : le médecin qui avait tout vu est prévenu de nouveau.
  if app.imaging_performance_reported(v_item.performance_id) then
    perform app.imaging_results_changed(v_order.id);
  end if;
  perform app.emit_event('imaging.file_attached', 'imaging_order', v_order.id, v_order.facility_id,
                         jsonb_build_object('item_id', v_item.id, 'file_id', v_file.id));
  return v_file;
end;
$$;
comment on function public.attach_imaging_file is
  'Joint à un examen réalisé un fichier déjà envoyé dans l''espace « imaging » (imaging.report).';

-- withdraw_imaging_file : fichier joint par erreur (autre patient, mauvais cliché). Il n'est plus
-- lisible par personne ; la ligne reste, avec le motif, et le médecin est prévenu s'il l'avait vu.
create or replace function public.withdraw_imaging_file(p_file_id uuid, p_reason text)
returns public.imaging_files
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_file   public.imaging_files;
  v_order  public.imaging_orders;
  v_reason text := app.imaging_reason(p_reason, 'Indiquez pourquoi le fichier est retiré.');
begin
  select f.* into v_file from public.imaging_files f
  where f.id = p_file_id and f.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce fichier est introuvable.' using errcode = 'P0002';
  end if;
  v_order := app.lock_imaging_order((select i.imaging_order_id from public.imaging_order_items i where i.id = v_file.imaging_order_item_id),
                                    'imaging.report', 'Seul le radiologue retire une image.');
  select f.* into v_file from public.imaging_files f where f.id = p_file_id for update;
  if v_file.status = 'WITHDRAWN' then
    raise exception 'Ce fichier est déjà retiré.' using errcode = '22023';
  end if;
  update public.imaging_files
     set status = 'WITHDRAWN', withdrawn_at = clock_timestamp(), withdrawn_by = auth.uid(), withdraw_reason = v_reason
   where id = v_file.id returning * into v_file;
  if app.imaging_performance_reported(v_file.performance_id) then
    perform app.imaging_results_changed(v_order.id);
  end if;
  perform app.emit_event('imaging.file_withdrawn', 'imaging_order', v_order.id, v_order.facility_id,
                         jsonb_build_object('item_id', v_file.imaging_order_item_id, 'file_id', v_file.id));
  return v_file;
end;
$$;
comment on function public.withdraw_imaging_file is
  'Retire, avec un motif, un fichier joint par erreur : plus personne ne peut l''ouvrir (imaging.report).';

-- -----------------------------------------------------------------------------
-- « J'ai vu » : le médecin envoie aussi les fichiers affichés ([{id, status, version, files}]) ;
-- une image ajoutée ou retirée entre-temps est refusée comme un compte rendu changé (40001).
-- Sinon identique à 20261223001200.
-- -----------------------------------------------------------------------------
create or replace function app.imaging_files_shown(p_item public.imaging_order_items)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(f.id order by f.id), '[]')
  from public.imaging_files f
  where p_item.status = 'VALIDATED' and f.performance_id = p_item.performance_id and f.status = 'ACTIVE'
$$;

create or replace function public.mark_imaging_results_seen(p_order_id uuid, p_seen jsonb)
returns public.imaging_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.imaging_orders;
  v_current jsonb;
  v_given   jsonb;
begin
  v_row := app.lock_imaging_order(p_order_id, 'imaging.request', 'Vous n''avez pas le droit de marquer ces comptes rendus comme vus.');
  if v_row.prescriber_id is null then
    raise exception 'Demande d''un prescripteur extérieur : le compte rendu est remis au patient.' using errcode = '22023';
  end if;
  if p_seen is null or jsonb_typeof(p_seen) <> 'array' then
    raise exception 'Indiquez les comptes rendus lus.' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status, 'version', i.version, 'files', app.imaging_files_shown(i)) order by i.id), '[]')
    into v_current
  from public.imaging_order_items i
  where i.imaging_order_id = v_row.id and (i.status in ('VALIDATED', 'NOT_DONE') or i.version > 1);
  if v_current = '[]'::jsonb then
    raise exception 'Aucun compte rendu validé pour cette demande.' using errcode = '22023';
  end if;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', (e ->> 'id')::uuid, 'status', e ->> 'status',
                                                 'version', (e ->> 'version')::int,
                                                 'files', (select coalesce(jsonb_agg(x::uuid order by x::uuid), '[]')
                                                           from jsonb_array_elements_text(
                                                             case jsonb_typeof(e -> 'files') when 'array' then e -> 'files' else '[]' end) x))
                              order by (e ->> 'id')::uuid), '[]')
      into v_given
    from jsonb_array_elements(p_seen) e;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Les comptes rendus lus sont mal formés.' using errcode = '22023';
  end;
  if v_current <> v_given then
    raise exception 'La radiologie a changé un compte rendu ou ses images entre-temps : relisez la demande.' using errcode = '40001';
  end if;
  if v_row.results_seen_at is null then
    update public.imaging_orders set results_seen_at = now(), results_seen_by = auth.uid()
    where id = v_row.id returning * into v_row;
    perform app.emit_event('imaging.results_seen', 'imaging_order', v_row.id, v_row.facility_id,
                           '{}'::jsonb);
  end if;
  return v_row;
end;
$$;

revoke all on function app.guard_imaging_files, app.can_upload_imaging_file, app.imaging_performance_reported, app.imaging_files_shown
  from public;
-- Appelée par la règle d'envoi de l'espace de rangement.
grant execute on function app.can_upload_imaging_file(text) to authenticated;
revoke all on function public.attach_imaging_file, public.withdraw_imaging_file from public, anon;
grant execute on function public.attach_imaging_file, public.withdraw_imaging_file to authenticated, service_role;
