-- Radiologie, images jointes : envoi au bon chemin seulement, rattachement par le radiologue, lecture
-- avec le compte rendu validé, retrait avec un motif, « vu » qui tient compte des images, verrous.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(61);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.exam(p_code text) returns uuid language sql security definer as $$
  select id from public.imaging_exams where code = p_code
$$;
create function pg_temp.items(p_list text) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('exam_id', pg_temp.exam(split_part(x, ':', 1)),
                                      'side', nullif(split_part(x, ':', 2), '')))
  from unnest(string_to_array(p_list, ',')) x
$$;
create function pg_temp.ord(p_last_name text) returns public.imaging_orders language sql security definer as $$
  select o.* from public.imaging_orders o where o.patient_id = pg_temp.pid(p_last_name)
  order by o.created_at desc, o.order_number desc limit 1
$$;
create function pg_temp.item(p_last_name text, p_exam text) returns public.imaging_order_items
language sql security definer as $$
  select i.* from public.imaging_order_items i
  where i.imaging_order_id = (pg_temp.ord(p_last_name)).id and i.imaging_exam_id = pg_temp.exam(p_exam)
$$;
-- Chemin de rangement pour la réalisation en cours d'un examen (n = suffixe du fichier).
create function pg_temp.path(p_exam text, p_n int, p_ext text default 'jpg') returns text language sql security definer as $$
  select (pg_temp.item('DOSSOU', p_exam)).performance_id::text || '/00000000-0000-4000-8000-' || lpad(p_n::text, 12, '0') || '.' || p_ext
$$;
-- Ce que fait l'espace de rangement à la réception d'un fichier.
create function pg_temp.upload(p_path text, p_mime text default 'image/jpeg', p_size int default 1000) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('imaging', p_path, auth.uid()::text, jsonb_build_object('mimetype', p_mime, 'size', p_size))
$$;
create function pg_temp.file(p_path text) returns public.imaging_files language sql security definer as $$
  select f.* from public.imaging_files f where f.storage_path = p_path
$$;
create function pg_temp.seen(p_files uuid[]) returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status, 'version', i.version, 'files', to_jsonb(p_files)))
  from public.imaging_order_items i
  where i.imaging_order_id = (pg_temp.ord('DOSSOU')).id and i.status = 'VALIDATED'
$$;

do $$
begin
  execute (select string_agg(format('grant execute on function %s to authenticated', p.oid::regprocedure), ';')
           from pg_proc p where p.pronamespace = pg_my_temp_schema());
end;
$$;

-- L'espace de rangement -------------------------------------------------------------------------
select results_eq($$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'imaging'$$,
                  $$values (false, 20971520::bigint, array['image/jpeg', 'image/png', 'application/pdf'])$$, 'espace privé, 20 Mo, JPEG, PNG et PDF');
select is_empty($$select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects'
                    and (cmd not in ('INSERT', 'SELECT') or roles <> '{authenticated}')$$,
                'ni remplacement, ni effacement, rien pour le visiteur anonyme');

-- Une demande urgente (réalisable avant paiement), deux examens, abdomen réalisé -------------------
set local role authenticated;
select pg_temp.login(5);
select lives_ok($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('ECHO_ABDO,ECHO_THYR'), 'Douleurs', 'URGENT')$$, 'demande urgente');
select pg_temp.login(19);
select lives_ok($$select public.perform_imaging_exam((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, (pg_temp.item('DOSSOU', 'ECHO_ABDO')).updated_at)$$, 'abdomen réalisé');

-- Envoi --------------------------------------------------------------------------------------------
select throws_ok($$select pg_temp.upload(pg_temp.path('ECHO_ABDO', 1))$$, '42501', null, 'le manipulateur n''envoie pas de fichier');
select pg_temp.login(5);
select throws_ok($$select pg_temp.upload(pg_temp.path('ECHO_ABDO', 1))$$, '42501', null, 'le médecin non plus');
select pg_temp.login(18);
select throws_ok($$select pg_temp.upload('00000000-0000-4000-8000-00000000dead/00000000-0000-4000-8000-000000000001.jpg')$$, '42501', null, 'réalisation inconnue');
select throws_ok($$select pg_temp.upload('ailleurs/photo.jpg')$$, '42501', null, 'chemin libre refusé');
select throws_ok($$select pg_temp.upload(pg_temp.path('ECHO_ABDO', 1, 'svg'))$$, '42501', null, 'autre type de fichier refusé');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('autre', pg_temp.path('ECHO_ABDO', 1))$$, '42501', null, 'autre espace refusé');
select throws_ok($$select public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', 1), 'a.jpg')$$, '22023',
                 'Le fichier n''est pas arrivé : envoyez-le à nouveau.', 'rattacher sans avoir envoyé');
select lives_ok($$select pg_temp.upload(pg_temp.path('ECHO_ABDO', 1))$$, 'le radiologue envoie');
select is_empty($$select 1 from storage.objects$$, 'un fichier pas encore rattaché n''est lisible par personne');

-- Rattachement ---------------------------------------------------------------------------------------
select throws_ok($$select public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_THYR')).id, pg_temp.path('ECHO_ABDO', 1), 'a.jpg')$$, '22023',
                 'Cet examen n''est pas réalisé : aucune image à joindre.', 'examen pas réalisé');
select throws_ok($$select public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, 'ailleurs/photo.jpg', 'a.jpg')$$, '40001', null, 'chemin d''un autre examen');
select throws_ok($$select public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', 1), ' ')$$, '22023',
                 'Le fichier n''a pas de nom.', 'nom obligatoire');
select throws_ok($$select public.attach_imaging_file('00000000-0000-4000-8000-00000000dead', pg_temp.path('ECHO_ABDO', 1), 'a.jpg')$$, 'P0002', null, 'examen inconnu');
select results_eq($$select file_name::text, mime_type::text, size_bytes, status::text, added_by from public.attach_imaging_file(
                      (pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', 1), ' foie.jpg ')$$,
                  $$values ('foie.jpg', 'image/jpeg', 1000, 'ACTIVE', '00000000-0000-4000-8000-000000001018'::uuid)$$, 'fichier joint, type et taille constatés');
select is((public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', 1), 'foie.jpg')).id,
          (pg_temp.file(pg_temp.path('ECHO_ABDO', 1))).id, 'double envoi : la même ligne');
select pg_temp.login(19);
select throws_ok($$select public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', 1), 'a.jpg')$$, '42501',
                 'Seul le radiologue joint des images.', 'le manipulateur ne joint pas');
select pg_temp.login(2);
select throws_ok($$select public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', 1), 'a.jpg')$$, 'P0002',
                 null, 'l''accueil ne sait même pas que la demande existe');

-- Lecture avec le compte rendu --------------------------------------------------------------------------
select pg_temp.login(18);
select is((select count(*)::int from storage.objects), 1, 'le radiologue ouvre l''image');
select lives_ok($$select public.save_imaging_report((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, (pg_temp.item('DOSSOU', 'ECHO_ABDO')).updated_at,
                    null, 'Foie normal', 'Examen normal')$$, 'brouillon');
select pg_temp.login(5);
select is_empty($$select 1 from public.imaging_files$$, 'avant validation : le médecin ne voit pas la liste');
select is_empty($$select 1 from storage.objects$$, 'avant validation : ni les images');
select pg_temp.login(18);
select lives_ok($$select public.validate_imaging_report((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, (pg_temp.item('DOSSOU', 'ECHO_ABDO')).updated_at)$$, 'compte rendu validé');
select pg_temp.login(5);
select is((select count(*)::int from public.imaging_files), 1, 'après validation : le médecin voit la liste');
select is((select count(*)::int from storage.objects), 1, 'et ouvre l''image');
select pg_temp.login(4);
select is_empty($$select 1 from public.imaging_files$$, 'le caissier ne voit rien');
select is_empty($$select 1 from storage.objects$$, 'et n''ouvre rien');

-- « Vu » avec les images ----------------------------------------------------------------------------------
select pg_temp.login(5);
select throws_ok($$select public.mark_imaging_results_seen((pg_temp.ord('DOSSOU')).id, pg_temp.seen('{}'))$$, '40001', null, 'image pas affichée : relire');
select throws_ok($$select public.mark_imaging_results_seen((pg_temp.ord('DOSSOU')).id, '[{"id":"00000000-0000-4000-8000-000000000001","files":["x"]}]')$$,
                 '22023', 'Les comptes rendus lus sont mal formés.', 'liste de fichiers mal formée');
select lives_ok($$select public.mark_imaging_results_seen((pg_temp.ord('DOSSOU')).id, pg_temp.seen(array[(pg_temp.file(pg_temp.path('ECHO_ABDO', 1))).id]))$$, 'vu avec l''image');
select isnt((pg_temp.ord('DOSSOU')).results_seen_at, null::timestamptz, '« vu » noté');
select pg_temp.login(18);
select lives_ok($$select pg_temp.upload(pg_temp.path('ECHO_ABDO', 2, 'pdf'), 'application/pdf')$$, 'PDF envoyé après validation');
select lives_ok($$select public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', 2, 'pdf'), 'compte rendu.pdf')$$, 'PDF joint');
select is((pg_temp.ord('DOSSOU')).results_seen_at, null::timestamptz, 'image ajoutée après lecture : à revoir');
select pg_temp.login(5);
select lives_ok($$select public.mark_imaging_results_seen((pg_temp.ord('DOSSOU')).id,
                    pg_temp.seen(array[(pg_temp.file(pg_temp.path('ECHO_ABDO', 2, 'pdf'))).id, (pg_temp.file(pg_temp.path('ECHO_ABDO', 1))).id]))$$, 'revu, dans n''importe quel ordre');

-- Retrait ---------------------------------------------------------------------------------------------------
select throws_ok($$select public.withdraw_imaging_file((pg_temp.file(pg_temp.path('ECHO_ABDO', 1))).id, 'Erreur')$$, '42501',
                 'Seul le radiologue retire une image.', 'le médecin ne retire pas');
select pg_temp.login(18);
select throws_ok($$select public.withdraw_imaging_file((pg_temp.file(pg_temp.path('ECHO_ABDO', 1))).id, ' ')$$, '22023',
                 'Indiquez pourquoi le fichier est retiré.', 'motif obligatoire');
select is((public.withdraw_imaging_file((pg_temp.file(pg_temp.path('ECHO_ABDO', 1))).id, 'Autre patient')).status::text, 'WITHDRAWN', 'fichier retiré');
select throws_ok($$select public.withdraw_imaging_file((pg_temp.file(pg_temp.path('ECHO_ABDO', 1))).id, 'Encore')$$, '22023', 'Ce fichier est déjà retiré.', 'une seule fois');
select is((pg_temp.ord('DOSSOU')).results_seen_at, null::timestamptz, 'image retirée après lecture : le médecin est prévenu');
select is((select count(*)::int from storage.objects), 1, 'l''image retirée ne s''ouvre plus, même pour le radiologue');
select pg_temp.login(5);
select is((select withdraw_reason::text from public.imaging_files where status = 'WITHDRAWN'), 'Autre patient', 'le médecin lit le motif');
select is((select count(*)::int from storage.objects), 1, 'mais n''ouvre plus l''image');

select pg_temp.login(18);
select throws_ok($$select public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', 1), 'foie.jpg')$$, '22023',
                 'Ce fichier a été joint puis retiré : choisissez-le à nouveau.', 'un fichier retiré ne se rejoint pas en silence');
-- Retiré avant la validation (ici : validation repoussée d'une heure) : le médecin n'en est pas informé.
reset role;
alter table public.imaging_reports disable trigger guard_imaging;
update public.imaging_reports set validated_at = now() + interval '1 hour' where validated_at is not null;
alter table public.imaging_reports enable trigger guard_imaging;
-- Un administrateur qui est aussi médecin lit le journal, sauf les fichiers de la radiologie.
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001005', (select id from public.roles where code = 'ADMIN_SYSTEME'), facility_id
from public.user_roles where user_id = '00000000-0000-4000-8000-000000001005' limit 1;
set local role authenticated;
select pg_temp.login(5);
select is_empty($$select 1 from public.imaging_files where status = 'WITHDRAWN'$$, 'retiré avant la validation : rien à signaler au médecin');
select isnt_empty($$select 1 from public.audit_logs where table_name = 'imaging_orders'$$, 'administrateur et médecin : lit le journal de la radiologie');
select is_empty($$select 1 from public.audit_logs where table_name = 'imaging_files'$$, 'mais pas les fichiers joints');

-- Trente fichiers au plus ----------------------------------------------------------------------------------
select pg_temp.login(18);
do $$
begin
  for n in 100..128 loop
    perform pg_temp.upload(pg_temp.path('ECHO_ABDO', n));
    perform public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', n), n || '.jpg');
  end loop;
  perform pg_temp.upload(pg_temp.path('ECHO_ABDO', 129));
end;
$$;
select throws_like($$select public.attach_imaging_file((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, pg_temp.path('ECHO_ABDO', 129), 'x.jpg')$$,
                   'Trente fichiers au plus%', 'trente fichiers au plus');

-- Examen à refaire : l'ancienne réalisation garde ses images, la nouvelle repart sans ------------------------
create temp table old_path as select pg_temp.path('ECHO_ABDO', 200) as path;
grant select on old_path to authenticated;
select lives_ok($$select public.redo_imaging_exam((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, (pg_temp.item('DOSSOU', 'ECHO_ABDO')).updated_at, 'Flou')$$, 'examen à refaire');
select throws_ok($$select pg_temp.upload((select path from old_path))$$, '42501', null, 'plus d''envoi sur la réalisation refusée');
select lives_ok($$select public.perform_imaging_exam((pg_temp.item('DOSSOU', 'ECHO_ABDO')).id, (pg_temp.item('DOSSOU', 'ECHO_ABDO')).updated_at)$$, 'examen refait');
select is_empty($$select 1 from public.imaging_files f where f.performance_id = (pg_temp.item('DOSSOU', 'ECHO_ABDO')).performance_id$$, 'la nouvelle réalisation repart sans image');

-- Verrous ------------------------------------------------------------------------------------------------------
select throws_ok($$insert into public.imaging_files (storage_path) values ('x')$$, '42501', null, 'pas d''écriture directe');
select is_empty($$with d as (update storage.objects set name = 'x' returning 1) select * from d$$, 'un fichier rangé ne se remplace pas');
reset role;
select throws_ok($$delete from public.imaging_files$$, '22023', null, 'rien ne s''efface');
select throws_ok($$truncate public.imaging_files$$, '22023', null, 'ni en masse');
select throws_ok($$update public.imaging_files set file_name = 'x' where status = 'ACTIVE'$$, '22023', null, 'un fichier joint ne se modifie pas');
select throws_ok($$update public.imaging_files set status = 'ACTIVE', withdrawn_at = null, withdrawn_by = null, withdraw_reason = null where status = 'WITHDRAWN'$$,
                 '22023', null, 'un fichier retiré le reste');

select * from finish();
rollback;
