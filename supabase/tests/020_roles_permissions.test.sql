-- Rôles, permissions, fonctions d'accès et RLS associées.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(37);

-- Référentiel ----------------------------------------------------------------
select is((select count(*)::int from public.roles), 23, '23 rôles au référentiel');
select is((select count(*)::int from public.roles where is_active), 22, '22 rôles actifs');
select is(
  (select array_agg(code::text order by code) from public.roles where is_active),
  array['ACHETEUR', 'ADMIN_SYSTEME', 'AGENT_ACCUEIL', 'AIDE_SOIGNANT', 'ANESTHESISTE', 'CAISSIER',
        'CHIRURGIEN', 'COMPTABLE', 'DIRECTEUR', 'DIRECTEUR_FINANCIER', 'GYNECOLOGUE', 'INFIRMIER', 'LABORANTIN',
        'MAGASINIER', 'MANIPULATEUR_RADIO', 'MEDECIN_CHEF', 'MEDECIN_GENERALISTE', 'PHARMACIEN', 'RADIOLOGUE', 'RH', 'SAGE_FEMME', 'URGENTISTE'],
  'les 22 rôles actifs (MVP + laboratoire + pharmacie + infirmier + urgentiste + radiologie + achats + RH + magasin)'
);
select throws_ok(
  $$insert into public.permissions (code, module, action, description) values ('Billing.Validate', 'Billing', 'Validate', 'x')$$,
  '23514', null, 'une permission doit respecter le format module.action en minuscules'
);
select ok(
  not exists (select 1 from public.permissions p
              where not exists (select 1 from public.role_permissions rp where rp.permission_id = p.id)),
  'chaque permission est attribuée à au moins un rôle'
);
select ok(
  not exists (select 1 from public.roles r where r.is_active
              and not exists (select 1 from public.role_permissions rp where rp.role_id = r.id)),
  'chaque rôle actif a au moins une permission'
);

-- Gynécologue (décision du 13/12/2026) ------------------------------------------
select is(
  (select array_agg(p.code::text order by p.code) from public.role_permissions rp
   join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
   where r.code = 'GYNECOLOGUE' and p.module <> 'hospitalization' and p.code not in ('patient.export_medical', 'document.issue_medical')),
  (select array_agg(p.code::text order by p.code) from public.role_permissions rp
   join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
   where r.code = 'SAGE_FEMME' and p.module <> 'hospitalization'),
  'le gynécologue a les mêmes droits que la sage-femme (CPN, accouchement, demande au bloc), hors hospitalisation (lui décide la sortie) export du dossier et certificats médicaux (médecins seulement)'
);
select ok(
  not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
              join public.permissions p on p.id = rp.permission_id
              where r.code = 'GYNECOLOGUE' and p.code in ('surgery.perform', 'surgery.sign', 'surgery.schedule')),
  'le gynécologue n''opère pas : la césarienne reste au chirurgien'
);

-- Jeu d'essai : deux organisations ---------------------------------------------
insert into public.organizations (id, code, name) values
  ('20000000-0000-4000-8000-000000000001', 'T-A', 'Org A'),
  ('20000000-0000-4000-8000-000000000002', 'T-B', 'Org B');
insert into public.facilities (id, organization_id, code, name) values
  ('20000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'A1', 'Site A1'),
  ('20000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'A2', 'Site A2'),
  ('20000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000002', 'B1', 'Site B1');
insert into auth.users (id, email) values
  ('20000000-0000-4000-8000-0000000000a1', 'admin-a@test.local'),
  ('20000000-0000-4000-8000-0000000000a2', 'caisse-a1@test.local'),
  ('20000000-0000-4000-8000-0000000000a3', 'medecin-a@test.local'),
  ('20000000-0000-4000-8000-0000000000b1', 'user-b@test.local'),
  ('20000000-0000-4000-8000-0000000000a4', 'admin-site-a1@test.local');
insert into public.profiles (id, organization_id, username, display_name) values
  ('20000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-000000000001', 't_admin_a', 'Admin A'),
  ('20000000-0000-4000-8000-0000000000a2', '20000000-0000-4000-8000-000000000001', 't_caisse_a1', 'Caissier A1'),
  ('20000000-0000-4000-8000-0000000000a3', '20000000-0000-4000-8000-000000000001', 't_medecin_a', 'Médecin A'),
  ('20000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-000000000002', 't_user_b', 'User B'),
  ('20000000-0000-4000-8000-0000000000a4', '20000000-0000-4000-8000-000000000001', 't_admin_a1', 'Admin du site A1');
insert into public.user_roles (user_id, role_id, facility_id)
select v.user_id::uuid, r.id, v.facility_id::uuid
from (values
  ('20000000-0000-4000-8000-0000000000a1', 'ADMIN_SYSTEME', null),
  ('20000000-0000-4000-8000-0000000000a2', 'CAISSIER', '20000000-0000-4000-8000-000000000011'),
  ('20000000-0000-4000-8000-0000000000b1', 'ADMIN_SYSTEME', null),
  ('20000000-0000-4000-8000-0000000000a4', 'ADMIN_SYSTEME', '20000000-0000-4000-8000-000000000011')
) as v(user_id, role_code, facility_id)
join public.roles r on r.code = v.role_code;
-- Médecin A : affectation expirée
insert into public.user_roles (user_id, role_id, valid_from, valid_to)
select '20000000-0000-4000-8000-0000000000a3', id, now() - interval '30 days', now() - interval '1 day'
from public.roles where code = 'MEDECIN_GENERALISTE';

select throws_ok(
  $$insert into public.user_roles (user_id, role_id, facility_id)
    select '20000000-0000-4000-8000-0000000000a2', id, '20000000-0000-4000-8000-000000000021'
    from public.roles where code = 'CAISSIER'$$,
  '23514', null, 'impossible d''affecter un rôle sur un établissement d''une autre organisation'
);

-- Caissier A1 ----------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);

select ok(app.has_permission('payment.create'), 'le caissier peut encaisser');
select ok(app.has_permission('payment.create', '20000000-0000-4000-8000-000000000011'), '… sur son établissement A1');
select ok(not app.has_permission('payment.create', '20000000-0000-4000-8000-000000000012'), '… mais pas sur A2');
select ok(not app.has_permission('consultation.sign'), 'le caissier ne peut pas signer une consultation');
select ok(not app.has_permission('payment.cancel'), 'le caissier ne peut pas annuler un paiement');
select ok(not app.has_permission('billing.validate'), 'le caissier ne valide pas ses propres factures');
select ok(not app.has_permission('cash.validate_session'), 'le caissier ne valide pas sa propre clôture de caisse');
select ok(app.has_role('CAISSIER'), 'has_role reconnaît le rôle');
select results_eq('select app.current_facility_ids()', array['20000000-0000-4000-8000-000000000011'::uuid],
                  'le caissier n''accède qu''à A1');
select ok('payment.create' = any(array(select public.my_permissions())), 'my_permissions renvoie ses permissions');
select throws_ok(
  $$insert into public.facilities (organization_id, code, name) values ('20000000-0000-4000-8000-000000000001', 'A3', 'Site A3')$$,
  '42501', null, 'le caissier ne peut pas créer d''établissement'
);
select throws_ok(
  $$insert into public.user_roles (user_id, role_id) select '20000000-0000-4000-8000-0000000000a2', id from public.roles where code = 'ADMIN_SYSTEME'$$,
  '42501', null, 'le caissier ne peut pas s''attribuer le rôle administrateur'
);
select throws_ok($$update public.roles set is_active = true where code = 'RH'$$,
                 '42501', null, 'personne ne modifie les rôles via l''API');

-- Médecin A (affectation expirée) ---------------------------------------------
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-0000000000a3","role":"authenticated"}', true);
select ok(not app.has_permission('consultation.view'), 'une affectation expirée ne donne plus aucun droit');

-- Administrateur A -------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select lives_ok(
  $$insert into public.facilities (organization_id, code, name) values ('20000000-0000-4000-8000-000000000001', 'A3', 'Site A3')$$,
  'l''administrateur crée un établissement dans son organisation'
);
select throws_ok(
  $$insert into public.facilities (organization_id, code, name) values ('20000000-0000-4000-8000-000000000002', 'B9', 'Intrus')$$,
  '42501', null, '… mais pas dans une autre organisation'
);
select lives_ok(
  $$insert into public.user_roles (user_id, role_id, facility_id)
    select '20000000-0000-4000-8000-0000000000a3', id, '20000000-0000-4000-8000-000000000012'
    from public.roles where code = 'MEDECIN_GENERALISTE'$$,
  'l''administrateur affecte un rôle à un utilisateur de son organisation'
);
select throws_ok(
  $$insert into public.user_roles (user_id, role_id) select '20000000-0000-4000-8000-0000000000b1', id from public.roles where code = 'CAISSIER'$$,
  '42501', null, '… mais pas à un utilisateur d''une autre organisation'
);
select is((select count(*)::int from public.user_roles), 5, 'l''administrateur A ne voit que les affectations de son organisation');
select throws_ok(
  $$insert into public.user_roles (user_id, role_id) select auth.uid(), id from public.roles where code = 'MEDECIN_GENERALISTE'$$,
  '42501', null, 'un administrateur ne peut pas s''attribuer un rôle (par exemple médical)'
);
select is_empty($$update public.profiles set username = 'root' where id = auth.uid() returning id$$,
                'un administrateur ne peut pas modifier son propre profil');
select throws_ok($$delete from public.user_roles$$, '42501', null, 'on ne supprime pas une affectation, on la révoque');

-- Administrateur limité au site A1 -------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-0000000000a4","role":"authenticated"}', true);
select throws_ok(
  $$insert into public.facilities (organization_id, code, name) values ('20000000-0000-4000-8000-000000000001', 'A9', 'Site A9')$$,
  '42501', null, 'un administrateur de site ne peut pas créer d''établissement'
);
select is_empty($$update public.organizations set name = 'X' returning id$$,
                'un administrateur de site ne peut pas modifier l''organisation');
select throws_ok(
  $$insert into public.user_roles (user_id, role_id, facility_id)
    select '20000000-0000-4000-8000-0000000000a2', id, '20000000-0000-4000-8000-000000000012'
    from public.roles where code = 'AIDE_SOIGNANT'$$,
  '42501', null, 'un administrateur de site ne peut pas attribuer un rôle sur un autre site'
);
select lives_ok(
  $$insert into public.user_roles (user_id, role_id, facility_id)
    select '20000000-0000-4000-8000-0000000000a2', id, '20000000-0000-4000-8000-000000000011'
    from public.roles where code = 'AIDE_SOIGNANT'$$,
  '… mais il peut le faire sur son propre site'
);

-- Le médecin réaffecté retrouve ses droits, sur A2 seulement
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-0000000000a3","role":"authenticated"}', true);
select ok(app.has_permission('consultation.sign', '20000000-0000-4000-8000-000000000012'),
          'le médecin réaffecté retrouve ses droits sur A2');

-- Établissement fermé : les affectations sur ce site ne donnent plus de droits
reset role;
update public.facilities set status = 'CLOSED' where id = '20000000-0000-4000-8000-000000000011';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
select ok(not app.has_permission('payment.create'), 'un établissement fermé ne donne plus aucun droit');

select * from finish();
rollback;
