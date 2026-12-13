-- Journal d'audit, numérotation, événements métier.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

-- Jeu d'essai ------------------------------------------------------------------
insert into public.organizations (id, code, name) values
  ('30000000-0000-4000-8000-000000000001', 'N-A', 'Org A'),
  ('30000000-0000-4000-8000-000000000002', 'N-B', 'Org B');
insert into public.facilities (id, organization_id, code, name) values
  ('30000000-0000-4000-8000-000000000011', '30000000-0000-4000-8000-000000000001', 'A1', 'Site A1'),
  ('30000000-0000-4000-8000-000000000012', '30000000-0000-4000-8000-000000000001', 'A2', 'Site A2'),
  ('30000000-0000-4000-8000-000000000021', '30000000-0000-4000-8000-000000000002', 'B1', 'Site B1');
insert into auth.users (id, email) values
  ('30000000-0000-4000-8000-0000000000a1', 'admin-a@test.local'),
  ('30000000-0000-4000-8000-0000000000a2', 'caisse-a1@test.local');
insert into public.profiles (id, organization_id, username, display_name) values
  ('30000000-0000-4000-8000-0000000000a1', '30000000-0000-4000-8000-000000000001', 'n_admin_a', 'Admin A'),
  ('30000000-0000-4000-8000-0000000000a2', '30000000-0000-4000-8000-000000000001', 'n_caisse_a1', 'Caissier A1');
insert into public.user_roles (user_id, role_id, facility_id)
select v.u::uuid, r.id, v.f::uuid
from (values ('30000000-0000-4000-8000-0000000000a1', 'ADMIN_SYSTEME', null),
             ('30000000-0000-4000-8000-0000000000a2', 'CAISSIER', '30000000-0000-4000-8000-000000000011')) v(u, code, f)
join public.roles r on r.code = v.code;

-- 1. Audit -----------------------------------------------------------------------
select ok(exists (select 1 from public.audit_logs where table_name = 'facilities' and action = 'INSERT'
                  and record_id = '30000000-0000-4000-8000-000000000011'),
          'la création d''un établissement est journalisée');
select ok(exists (select 1 from public.audit_logs where table_name = 'user_roles' and action = 'INSERT'
                  and organization_id = '30000000-0000-4000-8000-000000000001'),
          'l''attribution d''un rôle est journalisée, rattachée à l''organisation de l''utilisateur');

select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select set_config('request.headers', '{"x-forwarded-for":"41.79.1.2, 10.0.0.1","user-agent":"Test/1.0"}', true);
update public.facilities set name = 'Site A1 rénové' where id = '30000000-0000-4000-8000-000000000011';

select is(
  (select changed_fields from public.audit_logs where table_name = 'facilities' and action = 'UPDATE'
   and record_id = '30000000-0000-4000-8000-000000000011'),
  array['name'], 'une modification journalise les champs changés (sans updated_at)'
);
select is(
  (select array[old_values ->> 'name', new_values ->> 'name', user_id::text, ip_address, user_agent]
   from public.audit_logs where table_name = 'facilities' and action = 'UPDATE'
   and record_id = '30000000-0000-4000-8000-000000000011'),
  array['Site A1', 'Site A1 rénové', '30000000-0000-4000-8000-0000000000a1', '41.79.1.2', 'Test/1.0'],
  'l''audit garde l''ancienne et la nouvelle valeur, l''auteur, l''IP et le navigateur'
);
update public.facilities set name = name where id = '30000000-0000-4000-8000-000000000011';
select is((select count(*)::int from public.audit_logs where table_name = 'facilities' and action = 'UPDATE'
           and record_id = '30000000-0000-4000-8000-000000000011'), 1,
          'une mise à jour sans changement n''est pas journalisée');

set local role authenticated;
select ok((select count(*) from public.audit_logs) > 0, 'l''administrateur lit le journal de son organisation');
select is((select count(*)::int from public.audit_logs where organization_id <> '30000000-0000-4000-8000-000000000001'), 0,
          '… et seulement celui de son organisation');
select throws_ok($$delete from public.audit_logs$$, '42501', null, 'personne ne supprime une ligne d''audit');
select throws_ok($$update public.audit_logs set action = 'X'$$, '42501', null, 'personne ne modifie une ligne d''audit');
select throws_ok($$insert into public.audit_logs (action) values ('FAUX')$$, '42501', null, 'personne n''écrit directement dans l''audit');

select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
select is_empty('select id from public.audit_logs', 'le caissier (sans audit.view) ne voit pas le journal');

-- 2. Numérotation ------------------------------------------------------------------
reset role;
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix, include_year) values
  ('30000000-0000-4000-8000-000000000001', null, 'PATIENT', 'PAT', true),
  ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000011', 'INVOICE', 'FA1', true),
  ('30000000-0000-4000-8000-000000000001', null, 'INVOICE', 'FAC', false);

select is(app.next_document_number('PATIENT', '30000000-0000-4000-8000-000000000011'),
          'PAT-' || extract(year from now() at time zone 'Africa/Porto-Novo') || '-000001', 'premier numéro patient');
select is(app.next_document_number('PATIENT', '30000000-0000-4000-8000-000000000012'),
          'PAT-' || extract(year from now() at time zone 'Africa/Porto-Novo') || '-000002',
          'la séquence d''organisation est partagée entre établissements');
select is(app.next_document_number('INVOICE', '30000000-0000-4000-8000-000000000011'),
          'FA1-' || extract(year from now() at time zone 'Africa/Porto-Novo') || '-000001',
          'la séquence d''établissement est prioritaire');
select is(app.next_document_number('INVOICE', '30000000-0000-4000-8000-000000000012'), 'FAC-000001',
          'sinon la séquence d''organisation s''applique (ici sans année)');

update public.numbering_sequences set current_year = 2000, current_number = 41
where document_type = 'PATIENT' and organization_id = '30000000-0000-4000-8000-000000000001';
select is(app.next_document_number('PATIENT', '30000000-0000-4000-8000-000000000011'),
          'PAT-' || extract(year from now() at time zone 'Africa/Porto-Novo') || '-000001',
          'la séquence annuelle repart à 1 au changement d''année');

select throws_ok($$select app.next_document_number('PAYMENT', '30000000-0000-4000-8000-000000000021')$$,
                 'P0002', null, 'erreur claire quand aucune séquence n''existe');

create temporary table tmp_docs (id uuid default gen_random_uuid(), facility_id uuid, doc_number text) on commit drop;
create trigger assign_number before insert on tmp_docs
  for each row execute function app.assign_document_number('INVOICE', 'doc_number');
insert into tmp_docs (facility_id) values ('30000000-0000-4000-8000-000000000011');
insert into tmp_docs (facility_id, doc_number) values ('30000000-0000-4000-8000-000000000011', 'MANUEL-1');
select results_eq('select doc_number from tmp_docs order by doc_number',
                  array['FA1-' || extract(year from now() at time zone 'Africa/Porto-Novo') || '-000002', 'MANUEL-1'],
                  'le trigger remplit le numéro s''il est vide et respecte un numéro fourni');

-- 3. Événements ----------------------------------------------------------------------
select ok(app.emit_event('invoice.validated', 'invoice', gen_random_uuid(), '30000000-0000-4000-8000-000000000011',
                         '{"amount": 15000}') > 0, 'app.emit_event enregistre un événement');
select app.emit_event('invoice.validated', 'invoice', gen_random_uuid(), '30000000-0000-4000-8000-000000000012');
select throws_ok($$select app.emit_event('InvoiceValidated', 'invoice', null, '30000000-0000-4000-8000-000000000011')$$,
                 '23514', null, 'le type d''événement doit suivre le format entite.fait');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
select results_eq('select facility_id from public.domain_events',
                  array['30000000-0000-4000-8000-000000000011'::uuid],
                  'le caissier ne voit que les événements de son établissement');
select throws_ok($$insert into public.domain_events (organization_id, event_type, entity_type) values
                   ('30000000-0000-4000-8000-000000000001', 'x.y', 'x')$$,
                 '42501', null, 'on n''écrit pas d''événement directement par l''API');

select * from finish();
rollback;
