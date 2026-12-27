-- Agrément des fournisseurs de produits de santé en deux accords (registre n°104) : le pharmacien
-- tient la fiche sans agréer, le médecin-chef agrée (numéro, date de fin), le directeur confirme
-- ou renvoie ; jamais la même personne ; renouvellement, suspension, livraison bloquée avant le
-- second accord, verrous en base.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(61);

create function pg_temp.today() returns date language sql as $$
  select app.org_today('00000000-0000-4000-8000-000000000001')
$$;
create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.sup(p_name text) returns public.pharmacy_suppliers language sql security definer as $$
  select * from public.pharmacy_suppliers where name = p_name
$$;
create function pg_temp.ev_count() returns int language sql security definer as $$
  select count(*)::int from public.domain_events where event_type = 'pharmacy.supplier_status_changed'
$$;
-- Réception d'une boîte de SRO chez ce fournisseur (pharmacien connecté).
create function pg_temp.receive(p_supplier text, p_invoice text) returns public.pharmacy_receipts language sql as $$
  select public.record_pharmacy_receipt(
    '00000000-0000-4000-8000-000000000101', (pg_temp.sup(p_supplier)).id,
    jsonb_build_array(jsonb_build_object('product_id', (select id from public.pharmacy_products where code = 'SRO'),
                                         'batch_number', 'AGR-' || p_invoice, 'expiry_date', pg_temp.today() + 300,
                                         'quantity', 5)),
    p_invoice)
$$;
grant execute on function pg_temp.today(), pg_temp.login(text), pg_temp.sup(text), pg_temp.ev_count(),
  pg_temp.receive(text, text) to authenticated;

-- Droits ------------------------------------------------------------------------------------
select is((select array_agg(r.code order by r.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code = 'pharmacy.supplier_approve'), array['MEDECIN_CHEF']::varchar[], 'le médecin-chef agrée');
select is((select array_agg(r.code order by r.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code = 'pharmacy.supplier_confirm'), array['DIRECTEUR']::varchar[], 'le directeur confirme');
select is((pg_temp.sup('Grossiste Démo (fictif)')).status::text, 'APPROVED', 'le grossiste de démo a ses deux accords');

set local role authenticated;

-- Le pharmacien crée la fiche, propose le justificatif, n'agrée pas -------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select lives_ok($$select public.save_pharmacy_supplier(null, 'Fournisseur Agrément', 'WHOLESALER', 'PENDING', 'AGR-P',
                                                        pg_temp.today() + 200)$$,
                'le pharmacien crée un fournisseur à agréer, avec le justificatif proposé');
select is((pg_temp.sup('Fournisseur Agrément')).authorization_reference::text, 'AGR-P', 'justificatif proposé gardé');
select throws_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'AGR-1',
                     pg_temp.today() + 100, (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '42501', 'Vous n''avez pas le droit d''agréer les fournisseurs de la pharmacie (médecin-chef).',
                 'le pharmacien ne donne pas le premier accord');
select throws_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, true, null,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '42501', 'Vous n''avez pas le droit de donner le second accord aux fournisseurs de la pharmacie (directeur).',
                 'ni le second');
select throws_ok($$select pg_temp.receive('Fournisseur Agrément', 'AG-0')$$, '22023',
                 'Le fournisseur Fournisseur Agrément n''est pas agréé (à agréer par le médecin-chef) : la pharmacie ne peut pas recevoir sa livraison.',
                 'à agréer : ne livre pas');

-- Lecture par le médecin-chef et le directeur ; pas par un autre ----------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select is((select count(*)::int from public.pharmacy_suppliers), 3, 'le médecin-chef lit les fournisseurs de produits de santé');
select throws_ok($$select public.save_pharmacy_supplier(null, 'Autre', 'WHOLESALER', 'PENDING')$$, '42501',
                 'Vous n''avez pas le droit de gérer le référentiel de la pharmacie.', 'mais ne tient pas les fiches');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select is((select count(*)::int from public.pharmacy_suppliers where supplies_health_products), 3, 'le directeur aussi');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select count(*)::int from public.pharmacy_suppliers), 0, 'un médecin ne les lit pas');

-- Premier accord du médecin-chef --------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select throws_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, ' ', pg_temp.today() + 100,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', 'Indiquez le numéro d''agrément ou d''autorisation du fournisseur.', 'numéro obligatoire');
select throws_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'AGR-1', null,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', 'Indiquez jusqu''à quand l''agrément est valable.', 'date de fin obligatoire');
select throws_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'AGR-1', pg_temp.today() - 1,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', format('Cet agrément a expiré le %s : il ne permet pas d''agréer ce fournisseur.',
                                 to_char(pg_temp.today() - 1, 'DD/MM/YYYY')), 'agrément expiré refusé');
select throws_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'AGR-1', pg_temp.today() + 100,
                     '2000-01-01')$$,
                 '40001', 'Ce fournisseur a été modifié entre-temps. Rechargez-le.', 'version périmée');
select throws_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, true, null,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '42501', 'Vous n''avez pas le droit de donner le second accord aux fournisseurs de la pharmacie (directeur).',
                 'le médecin-chef ne donne pas le second accord');
select lives_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, ' AGR-1 ', pg_temp.today() + 100,
                    (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                'le médecin-chef agrée');
select is(((pg_temp.sup('Fournisseur Agrément')).status, (pg_temp.sup('Fournisseur Agrément')).authorization_reference,
           (pg_temp.sup('Fournisseur Agrément')).authorization_expires_on, (pg_temp.sup('Fournisseur Agrément')).first_approved_by,
           (pg_temp.sup('Fournisseur Agrément')).approved_by)::text,
          format('(TO_CONFIRM,AGR-1,%s,00000000-0000-4000-8000-000000001013,)', pg_temp.today() + 100),
          'en attente du directeur : son numéro, sa date, son nom');
select isnt((pg_temp.sup('Fournisseur Agrément')).first_approved_at, null, 'et l''heure du premier accord');

-- Le pharmacien ne change pas l'agrément ni le statut ; la livraison attend ----------------------
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select pg_temp.receive('Fournisseur Agrément', 'AG-1')$$, '22023',
                 'Le fournisseur Fournisseur Agrément n''est pas agréé (en attente du second accord du directeur) : la pharmacie ne peut pas recevoir sa livraison.',
                 'en attente du directeur : ne livre pas');
select throws_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'Fournisseur Agrément', 'WHOLESALER',
                     'TO_CONFIRM', 'AGR-2', pg_temp.today() + 100, p_expected_updated_at => (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', 'Le numéro d''agrément et sa date de fin sont ceux du médecin-chef : demandez-lui de renouveler l''agrément.',
                 'le pharmacien ne change pas le numéro');
select throws_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'Fournisseur Agrément', 'WHOLESALER',
                     'APPROVED', 'AGR-1', pg_temp.today() + 100, p_expected_updated_at => (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '42501', 'Le pharmacien n''agrée pas : le médecin-chef agrée, puis le directeur confirme.',
                 'ni ne passe le fournisseur « agréé »');
select lives_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'Fournisseur Agrément', 'WHOLESALER',
                    'TO_CONFIRM', 'AGR-1', pg_temp.today() + 100, p_phone => '+229 01 02 03 04',
                    p_expected_updated_at => (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                'il met à jour les coordonnées');
select is(((pg_temp.sup('Fournisseur Agrément')).status, (pg_temp.sup('Fournisseur Agrément')).first_approved_by)::text,
          '(TO_CONFIRM,00000000-0000-4000-8000-000000001013)', 'sans toucher au premier accord');

-- Second accord : jamais la personne du premier ---------------------------------------------------
reset role;
savepoint both_roles;
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001013', r.id, null from public.roles r where r.code = 'DIRECTEUR';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select throws_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, true, null,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '42501', 'Vous avez donné le premier accord : le second vient d''une autre personne.',
                 'qui a les deux rôles ne donne pas les deux accords');
reset role;
rollback to savepoint both_roles;
set local role authenticated;

select pg_temp.login('00000000-0000-4000-8000-000000001012');
select throws_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'AGR-1', pg_temp.today() + 100,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '42501', 'Vous n''avez pas le droit d''agréer les fournisseurs de la pharmacie (médecin-chef).',
                 'le directeur ne donne pas le premier accord');
select throws_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, false, '  ',
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', 'Indiquez pourquoi vous renvoyez le dossier.', 'renvoi motivé');
select throws_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, false, repeat('x', 271),
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', null, 'motif de renvoi trop long : message clair, pas d''erreur brute');
select throws_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, true)$$,
                 '22023', 'Version de la fiche manquante : rechargez le fournisseur.', 'version obligatoire');
select throws_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, null, null,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', 'Confirmez l''agrément ou renvoyez le dossier.', 'décision obligatoire');
select lives_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, false, 'Copie de l''agrément illisible',
                    (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                'le directeur renvoie le dossier');
select is(((pg_temp.sup('Fournisseur Agrément')).status, (pg_temp.sup('Fournisseur Agrément')).status_reason,
           (pg_temp.sup('Fournisseur Agrément')).first_approved_by)::text,
          '(PENDING,"Renvoyé par le directeur : Copie de l''agrément illisible",)', 'à agréer de nouveau, avec le motif');
select throws_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, true, null,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', 'Ce fournisseur n''attend pas le second accord : le médecin-chef doit d''abord l''agréer.',
                 'rien à confirmer sans premier accord');

-- Le pharmacien met à jour la fiche : le motif du renvoi reste
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select lives_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'Fournisseur Agrément', 'WHOLESALER',
                    'PENDING', 'AGR-1B', pg_temp.today() + 120, p_expected_updated_at => (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                'le pharmacien joint le bon justificatif');
select is((pg_temp.sup('Fournisseur Agrément')).status_reason::text, 'Renvoyé par le directeur : Copie de l''agrément illisible',
          'le motif du renvoi reste lisible');

select pg_temp.login('00000000-0000-4000-8000-000000001013');
select lives_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'AGR-1B', pg_temp.today() + 120,
                    (pg_temp.sup('Fournisseur Agrément')).updated_at)$$, 'nouvel agrément du médecin-chef');
select is((pg_temp.sup('Fournisseur Agrément')).status_reason, null, 'le motif du renvoi s''efface');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select lives_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, true, null,
                    (pg_temp.sup('Fournisseur Agrément')).updated_at)$$, 'le directeur confirme');
select is(((pg_temp.sup('Fournisseur Agrément')).status, (pg_temp.sup('Fournisseur Agrément')).first_approved_by,
           (pg_temp.sup('Fournisseur Agrément')).approved_by)::text,
          '(APPROVED,00000000-0000-4000-8000-000000001013,00000000-0000-4000-8000-000000001012)', 'agréé : les deux noms sont gardés');
select isnt((pg_temp.sup('Fournisseur Agrément')).approved_at, null, 'et l''heure du second accord');

select pg_temp.login('00000000-0000-4000-8000-000000001015');
select lives_ok($$select pg_temp.receive('Fournisseur Agrément', 'AG-2')$$, 'après les deux accords, il livre');

-- Renouvellement : de nouveau les deux accords -----------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select lives_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'AGR-2027', pg_temp.today() + 400,
                    (pg_temp.sup('Fournisseur Agrément')).updated_at)$$, 'le médecin-chef renouvelle l''agrément');
select is(((pg_temp.sup('Fournisseur Agrément')).status, (pg_temp.sup('Fournisseur Agrément')).approved_by)::text,
          '(TO_CONFIRM,)', 'le renouvellement attend le directeur');
select pg_temp.login('00000000-0000-4000-8000-000000001012');
select lives_ok($$select public.decide_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, true, null,
                    (pg_temp.sup('Fournisseur Agrément')).updated_at)$$, 'puis il est confirmé');

-- Suspension, puis levée par le pharmacien : à agréer ---------------------------------------------
select throws_ok($$select public.suspend_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, ' ',
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', 'Indiquez pourquoi ce fournisseur est suspendu.', 'suspension motivée');
select lives_ok($$select public.suspend_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'Rappel de lots',
                    (pg_temp.sup('Fournisseur Agrément')).updated_at)$$, 'le directeur suspend');
select is(((pg_temp.sup('Fournisseur Agrément')).status, (pg_temp.sup('Fournisseur Agrément')).first_approved_by,
           (pg_temp.sup('Fournisseur Agrément')).approved_by)::text, '(SUSPENDED,,)', 'suspendu : les accords tombent');
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select throws_ok($$select public.approve_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'AGR-2027', pg_temp.today() + 400,
                     (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                 '22023', 'Ce fournisseur est suspendu (Rappel de lots) : la suspension se lève d''abord.',
                 'pas d''agrément d''un fournisseur suspendu');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select lives_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Fournisseur Agrément')).id, 'Fournisseur Agrément', 'WHOLESALER',
                    'PENDING', 'AGR-2027', pg_temp.today() + 400, p_expected_updated_at => (pg_temp.sup('Fournisseur Agrément')).updated_at)$$,
                'le pharmacien lève la suspension');
select is(((pg_temp.sup('Fournisseur Agrément')).status, (pg_temp.sup('Fournisseur Agrément')).status_reason)::text, '(PENDING,)',
          'il redevient à agréer');

-- Retrait de l'agrément par le pharmacien
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.suspend_pharmacy_supplier((pg_temp.sup('Grossiste Démo (fictif)')).id, 'Test', now())$$,
                 '42501', 'Vous n''avez pas le droit de suspendre un fournisseur de la pharmacie.', 'un médecin ne suspend pas');
select pg_temp.login('00000000-0000-4000-8000-000000001015');
select throws_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Grossiste Démo (fictif)')).id, 'Grossiste Démo (fictif)', 'WHOLESALER',
                     'PENDING', 'AGR-DEMO-2026-01 (fictif)', (pg_temp.sup('Grossiste Démo (fictif)')).authorization_expires_on,
                     p_expected_updated_at => (pg_temp.sup('Grossiste Démo (fictif)')).updated_at)$$,
                 '22023', 'Un agrément ne se retire pas sans motif : suspendez le fournisseur en indiquant pourquoi.',
                 'le pharmacien ne retire pas un agrément sans motif');
select throws_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Grossiste Démo (fictif)')).id, 'Autre Société SARL', 'WHOLESALER',
                     'APPROVED', 'AGR-DEMO-2026-01 (fictif)', (pg_temp.sup('Grossiste Démo (fictif)')).authorization_expires_on,
                     p_phone => '+229 00 00 00 00', p_contact_name => 'M. Représentant Démo',
                     p_expected_updated_at => (pg_temp.sup('Grossiste Démo (fictif)')).updated_at)$$,
                 '22023', 'La raison sociale, la catégorie et l''IFU d''un fournisseur agréé ne changent pas : pour une autre société, créez une autre fiche ; pour une erreur, suspendez-le puis faites-le agréer de nouveau.',
                 'ni ne change la société sous l''agrément');
select throws_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Grossiste Démo (fictif)')).id, 'Grossiste Démo (fictif)', 'WHOLESALER',
                     'APPROVED', 'AGR-DEMO-2026-01 (fictif)', (pg_temp.sup('Grossiste Démo (fictif)')).authorization_expires_on,
                     p_tax_id => '9999999999', p_expected_updated_at => (pg_temp.sup('Grossiste Démo (fictif)')).updated_at)$$,
                 '22023', 'La raison sociale, la catégorie et l''IFU d''un fournisseur agréé ne changent pas : pour une autre société, créez une autre fiche ; pour une erreur, suspendez-le puis faites-le agréer de nouveau.',
                 'ni son IFU');
select lives_ok($$select public.save_pharmacy_supplier((pg_temp.sup('Grossiste Démo (fictif)')).id, 'Grossiste Démo (fictif)', 'WHOLESALER',
                    'SUSPENDED', 'AGR-DEMO-2026-01 (fictif)', (pg_temp.sup('Grossiste Démo (fictif)')).authorization_expires_on,
                    'Lots non conformes', p_expected_updated_at => (pg_temp.sup('Grossiste Démo (fictif)')).updated_at)$$,
                'le pharmacien suspend, avec un motif');
select is(((pg_temp.sup('Grossiste Démo (fictif)')).first_approved_by, (pg_temp.sup('Grossiste Démo (fictif)')).approved_by)::text,
          '(,)', 'les deux accords tombent');

select is(pg_temp.ev_count(), 10, 'chaque changement de statut est tracé par un événement');

-- Verrous en base -----------------------------------------------------------------------------------
select throws_ok($$update public.pharmacy_suppliers set status = 'APPROVED'$$, '42501', null, 'pas d''agrément direct');
reset role;
select throws_ok($$update public.pharmacy_suppliers set status = 'APPROVED', approved_by = first_approved_by, approved_at = now()
                   where name = 'Fournisseur Agrément'$$,
                 '23514', null, 'même en accès technique : deux accords exigés');
select throws_ok($$update public.pharmacy_suppliers set approved_by = '00000000-0000-4000-8000-000000001012', approved_at = now()
                   where name = 'Fournisseur Agrément'$$,
                 '23514', null, 'pas de second accord sans statut agréé');

select * from finish();
rollback;
