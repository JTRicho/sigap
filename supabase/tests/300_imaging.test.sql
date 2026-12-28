-- Radiologie : examens, demande (motif, côté), ordonnance extérieure, rendez-vous, encaissement
-- (deux côtés, tarif assuré, dispense), réalisation (payée ou urgente, grossesse, contraste),
-- examen à refaire ou non réalisé, compte rendu (brouillon caché, validation, correction), « vu »,
-- annulation, droits de lecture, verrous en base.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(170);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.pnum(p_last_name text) returns text language sql security definer as $$
  select patient_number::text from public.patients where last_name = p_last_name
$$;
create function pg_temp.exam(p_code text) returns uuid language sql security definer as $$
  select id from public.imaging_exams where code = p_code
$$;
-- « THORAX,GENOU:BOTH » → examens d'une demande.
create function pg_temp.items(p_list text) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('exam_id', pg_temp.exam(split_part(x, ':', 1)),
                                      'side', nullif(split_part(x, ':', 2), '')))
  from unnest(string_to_array(p_list, ',')) x
$$;
-- Dernière demande du patient, et son examen (lus sans RLS).
create function pg_temp.ord(p_last_name text) returns public.imaging_orders language sql security definer as $$
  select o.* from public.imaging_orders o where o.patient_id = pg_temp.pid(p_last_name)
  order by o.created_at desc, o.order_number desc limit 1
$$;
create function pg_temp.item(p_last_name text, p_exam text) returns public.imaging_order_items
language sql security definer as $$
  select i.* from public.imaging_order_items i
  where i.imaging_order_id = (pg_temp.ord(p_last_name)).id and i.imaging_exam_id = pg_temp.exam(p_exam)
$$;
create function pg_temp.report(p_last_name text, p_exam text, p_version int default 1) returns public.imaging_reports
language sql security definer as $$
  select r.* from public.imaging_reports r
  where r.imaging_order_item_id = (pg_temp.item(p_last_name, p_exam)).id and r.version = p_version
$$;
create function pg_temp.seen(p_last_name text) returns jsonb language sql security definer as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status, 'version', i.version)), '[]')
  from public.imaging_order_items i
  where i.imaging_order_id = (pg_temp.ord(p_last_name)).id and (i.status in ('VALIDATED', 'NOT_DONE') or i.version > 1)
$$;
create function pg_temp.mid(p_code text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p_code
$$;
create function pg_temp.register() returns uuid language sql security definer as $$
  select id from public.cash_registers where code = 'CAISSE-1'
$$;
create function pg_temp.inv(p_last_name text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.imaging_order_id = (pg_temp.ord(p_last_name)).id and i.status <> 'CANCELLED'
$$;
create function pg_temp.to_bill() returns text[] language sql as $$
  select coalesce(array_agg(t.patient_number::text order by t.ord), '{}')
  from (select b.patient_number, row_number() over () as ord from public.imaging_orders_to_bill(pg_temp.fac()) b) t
$$;
-- Réalise un examen avec les arguments qui comptent pour le test.
create function pg_temp.perform(p_last_name text, p_exam text, p_pregnancy text default null, p_note text default null,
                                p_contrast text default null, p_checked boolean default false, p_remark text default null,
                                p_at timestamptz default null, p_side text default null)
returns text language sql as $$
  select (public.perform_imaging_exam((pg_temp.item(p_last_name, p_exam)).id, (pg_temp.item(p_last_name, p_exam)).updated_at,
            p_at, coalesce(nullif(p_side, '-'), (pg_temp.item(p_last_name, p_exam)).side), 2, '0,1 mGy', p_pregnancy, p_note, p_contrast, p_checked, p_remark)).status::text
$$;

-- Les fonctions d'aide ci-dessus sont appelées sous le rôle authenticated.
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = pg_my_temp_schema() and p.prosrc is not null and p.proname in
             ('login', 'fac', 'pid', 'pnum', 'exam', 'items', 'ord', 'item', 'report', 'seen', 'mid', 'register', 'inv',
              'to_bill', 'perform') loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- Référentiel ------------------------------------------------------------------------
select is((select count(*)::int from public.imaging_exams where is_active), 25, '25 examens de démonstration');
select is((select count(*)::int from public.imaging_exams e join public.service_catalog c on c.id = e.service_catalog_id
           where c.category = 'IMAGING'), 25, 'chaque examen a son prix dans la catégorie Imagerie');
select is((select array_agg(distinct modality::text order by modality::text) from public.imaging_exams where not uses_radiation),
          array['ULTRASOUND'], 'seule l''échographie se fait sans rayons X parmi les examens de démonstration');
select is((select array_agg(r.code::text order by r.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code = 'imaging.report'), array['RADIOLOGUE'], 'seul le radiologue rédige et valide');
select is((select array_agg(r.code::text order by r.code) from public.role_permissions rp
           join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
           where p.code = 'imaging.perform'), array['MANIPULATEUR_RADIO', 'RADIOLOGUE'], 'le manipulateur et le radiologue réalisent');

-- Préparation : une consultation pour DOSSOU, une grossesse en cours (AGOSSOU), une grossesse
-- jamais close mais terminée depuis longtemps (HOUNSOU), un patient décédé, un acte sans examen.
insert into public.encounters (id, organization_id, facility_id, patient_id, encounter_number, arrival_date, daily_number)
values ('e0000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000001', pg_temp.fac(),
        pg_temp.pid('DOSSOU'), 'VIS-TEST-301', current_date, 901);
insert into public.consultations (id, organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id)
values ('c0000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000001', pg_temp.fac(),
        pg_temp.pid('DOSSOU'), 'e0000000-0000-4000-8000-000000000301', 'CON-TEST-301', '00000000-0000-4000-8000-000000001005');
insert into public.pregnancies (organization_id, facility_id, patient_id, pregnancy_number, lmp_date, expected_due_date,
                                referent_id, registered_by)
values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.pid('AGOSSOU'), 'GRO-TEST-301', current_date - 80,
        current_date + 200, '00000000-0000-4000-8000-000000001008', '00000000-0000-4000-8000-000000001008'),
       ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.pid('HOUNSOU'), 'GRO-TEST-302', current_date - 400,
        current_date - 120, '00000000-0000-4000-8000-000000001008', '00000000-0000-4000-8000-000000001008');
insert into public.service_catalog (organization_id, code, name, category, unit_price)
values ('00000000-0000-4000-8000-000000000001', 'RAD-NOUV', 'Nouvel examen', 'IMAGING', 100);
insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date, status)
values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), 'DÉCÉDÉ', 'Test', 'M', '1970-01-01', 'DECEASED');

set local role authenticated;

-- Demande ----------------------------------------------------------------------------
select pg_temp.login(4);
select throws_ok($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('THORAX'), 'Toux')$$,
                 '42501', 'Vous n''avez pas le droit de demander des examens d''imagerie dans cet établissement.',
                 'le caissier ne demande pas d''examen');
select pg_temp.login(19);
select throws_ok($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('THORAX'), 'Toux')$$,
                 '42501', null, 'le manipulateur ne prescrit pas');
select pg_temp.login(5);
select throws_ok($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), '[]', 'Toux')$$,
                 '22023', 'Choisissez au moins un examen.', 'au moins un examen');
select throws_ok($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('THORAX'), '  ')$$,
                 '22023', 'Écrivez le motif de l''examen : ce que le médecin cherche.', 'motif obligatoire');
select throws_ok($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('GENOU'), 'Chute')$$,
                 '22023', 'Précisez le côté pour « Radiographie du genou » : droit, gauche ou les deux.', 'côté obligatoire');
select throws_ok($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('THORAX:LEFT'), 'Toux')$$,
                 '22023', 'L''examen « Radiographie du thorax » n''a pas de côté.', 'pas de côté pour le thorax');
select throws_like($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('GENOU:LEFT,GENOU:RIGHT'), 'Chute')$$,
                   '%demandé deux fois%', 'le même examen une seule fois');
select throws_ok($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), '[{"exam_id":"abc"}]', 'Toux')$$,
                 '22023', null, 'identifiant mal formé : message clair');
select throws_ok($$select public.request_imaging_order(pg_temp.pid('HOUNSOU'), pg_temp.fac(), pg_temp.items('THORAX'), 'Toux',
                                                       'ROUTINE', 'c0000000-0000-4000-8000-000000000301')$$,
                 '22023', 'Cette consultation ne correspond pas à ce patient.', 'consultation d''un autre patient');
select throws_like($$select public.request_imaging_order(pg_temp.pid('DÉCÉDÉ'), pg_temp.fac(), pg_temp.items('THORAX'), 'Toux')$$,
                   '%décédé%', 'pas de demande pour un patient décédé');
select lives_ok($$select public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('THORAX,GENOU:BOTH'),
                    'Toux depuis 3 semaines, douleur des genoux', 'ROUTINE', 'c0000000-0000-4000-8000-000000000301',
                    p_request_id => 'a0000000-0000-4000-8000-000000000301')$$,
                'le médecin demande un thorax et les deux genoux');
select matches((pg_temp.ord('DOSSOU')).order_number::text, '^RAD-[0-9]{4}-[0-9]+$', 'numéro RAD attribué');
select is((pg_temp.ord('DOSSOU')).encounter_id, 'e0000000-0000-4000-8000-000000000301'::uuid, 'la venue de la consultation est reprise');
select is((public.request_imaging_order(pg_temp.pid('DOSSOU'), pg_temp.fac(), pg_temp.items('THORAX'), 'Toux',
                                        p_request_id => 'a0000000-0000-4000-8000-000000000301')).id,
          (pg_temp.ord('DOSSOU')).id, 'double clic : même demande');
select throws_ok($$select public.request_imaging_order(pg_temp.pid('ADJOVI'), pg_temp.fac(), pg_temp.items('THORAX'), 'Toux',
                                                       p_request_id => 'a0000000-0000-4000-8000-000000000301')$$,
                 '22023', null, 'même identifiant de demande pour un autre patient : refusé');
select is((select payload from public.domain_events where event_type = 'imaging.order_requested'), '{}'::jsonb,
          'l''événement ne porte aucune donnée médicale');
select lives_ok($$select public.request_imaging_order(pg_temp.pid('KPADONOU'), pg_temp.fac(), pg_temp.items('COUDE:LEFT'),
                    'Chute, déformation', 'URGENT')$$, 'demande urgente (enfant)');
select pg_temp.login(8);
select lives_ok($$select public.request_imaging_order(pg_temp.pid('AGOSSOU'), pg_temp.fac(), pg_temp.items('ECHO_OBS,THORAX'),
                    'Suivi de grossesse, dyspnée')$$, 'la sage-femme demande une échographie et un thorax');
select pg_temp.login(5);
select lives_ok($$select public.request_imaging_order(pg_temp.pid('HOUNSOU'), pg_temp.fac(), pg_temp.items('TDM_ABDO,MAMMO:RIGHT'),
                    'Masse abdominale')$$, 'scanner et mammographie pour HOUNSOU (assurée)');

-- Ordonnance extérieure ----------------------------------------------------------------
select pg_temp.login(2);
select throws_ok($$select public.request_external_imaging_order(pg_temp.pid('ADJOVI'), pg_temp.fac(), pg_temp.items('RACH_LOMB'),
                     'Lombalgie', 'Dr Extérieur', p_priority => 'URGENT')$$,
                 '42501', 'Seule la radiologie marque une ordonnance extérieure « urgente ».', 'l''accueil ne marque pas « urgent »');
select throws_ok($$select public.request_external_imaging_order(pg_temp.pid('ADJOVI'), pg_temp.fac(), pg_temp.items('RACH_LOMB'),
                     'Lombalgie', ' ')$$,
                 '22023', 'Indiquez le nom du médecin qui a rédigé l''ordonnance.', 'prescripteur extérieur obligatoire');
select lives_ok($$select public.request_external_imaging_order(pg_temp.pid('ADJOVI'), pg_temp.fac(), pg_temp.items('RACH_LOMB'),
                    'Lombalgie', 'Dr Extérieur', 'Clinique voisine', '+229 01 00 00 00 00')$$,
                'l''accueil enregistre une ordonnance extérieure');
select is_empty($$select 1 from public.imaging_orders$$, 'l''accueil ne lit pas les demandes');
select is((select order_number::text from public.imaging_pending_exams(pg_temp.pid('ADJOVI'), pg_temp.fac(),
                                                                       array[pg_temp.exam('RACH_LOMB'), pg_temp.exam('THORAX')])),
          (pg_temp.ord('ADJOVI')).order_number::text, 'examen déjà demandé : l''accueil est averti');
select throws_ok($$select public.imaging_pregnancy_check(pg_temp.pid('AGOSSOU'), pg_temp.fac())$$, '42501', null,
                 'l''accueil n''apprend pas une grossesse');

-- Grossesse : à qui poser la question ----------------------------------------------------
select pg_temp.login(19);
select is(public.imaging_pregnancy_check(pg_temp.pid('AGOSSOU'), pg_temp.fac()), '{"question": true, "known": true}'::jsonb,
          'grossesse suivie en cours : connue');
select is(public.imaging_pregnancy_check(pg_temp.pid('HOUNSOU'), pg_temp.fac()), '{"question": true, "known": false}'::jsonb,
          'ancienne grossesse jamais close : la question se pose, sans blocage');
select is(public.imaging_pregnancy_check(pg_temp.pid('ADJOVI'), pg_temp.fac()), '{"question": false, "known": false}'::jsonb,
          'patiente de 70 ans : pas de question');
select is(public.imaging_pregnancy_check(pg_temp.pid('DOSSOU'), pg_temp.fac()), '{"question": false, "known": false}'::jsonb,
          'homme : pas de question');
select throws_ok($$select public.imaging_pregnancy_check(pg_temp.pid('HOUNKPÈ'), pg_temp.fac())$$, '42501', null,
                 'sans demande d''imagerie, la radiologie n''interroge pas le dossier');

-- Liste de travail ------------------------------------------------------------------------
select is((select array_agg(w.patient_number::text order by w.n) from
             (select patient_number, row_number() over () as n from public.imaging_worklist(pg_temp.fac())) w where n = 1),
          array[pg_temp.pnum('KPADONOU')], 'l''urgence est en tête de liste');
select is((select can_perform from public.imaging_worklist(pg_temp.fac()) where patient_number = pg_temp.pnum('DOSSOU')), false,
          'non payé : pas encore à réaliser');
select is((select prescriber_name from public.imaging_worklist(pg_temp.fac()) where patient_number = pg_temp.pnum('ADJOVI')),
          'Dr Extérieur (extérieur)', 'médecin extérieur nommé');
select pg_temp.login(3);
select throws_ok($$select public.imaging_worklist(pg_temp.fac())$$, '42501',
                 'Vous n''avez pas accès à la radiologie de cet établissement.', 'l''aide-soignant n''a pas la liste');

-- Caisse ----------------------------------------------------------------------------------
select pg_temp.login(4);
select is_empty($$select 1 from public.imaging_orders$$, 'le caissier ne lit pas les demandes');
select is(pg_temp.to_bill(), array[pg_temp.pnum('KPADONOU'), pg_temp.pnum('DOSSOU'), pg_temp.pnum('AGOSSOU'),
                                   pg_temp.pnum('HOUNSOU'), pg_temp.pnum('ADJOVI')], 'à encaisser : l''urgence d''abord');
select is((select b.items -> 1 ->> 'quantity' from public.imaging_orders_to_bill(pg_temp.fac()) b
           where b.patient_number = pg_temp.pnum('DOSSOU')), '2', 'les deux genoux comptent pour deux');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$, 'session de caisse ouverte');
select throws_ok(
  $$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), pg_temp.fac(),
      jsonb_build_array(jsonb_build_object('service_id', (select id from public.service_catalog where code = 'RAD-THORAX'))),
      pg_temp.mid('CASH'), null, 8000)$$,
  '22023', 'Un examen d''imagerie se facture depuis sa demande (liste « À facturer, par patient » de la caisse).',
  'un examen ne se facture pas à la main');
select throws_ok($$select public.bill_imaging_order((pg_temp.ord('DOSSOU')).id, pg_temp.mid('CASH'), 24000, null, 16000)$$,
                 null, null, 'prix affiché dépassé : refusé');
select lives_ok($$select public.bill_imaging_order((pg_temp.ord('DOSSOU')).id, pg_temp.mid('CASH'), 25000, null, 24000,
                                                   'b0000000-0000-4000-8000-000000000301')$$, 'le caissier encaisse DOSSOU');
select is((public.bill_imaging_order((pg_temp.ord('DOSSOU')).id, pg_temp.mid('CASH'), 25000, null, 24000,
                                     'b0000000-0000-4000-8000-000000000301') ->> 'invoice_id')::uuid,
          (pg_temp.inv('DOSSOU')).id, 'double clic à la caisse : même facture');
select is((pg_temp.inv('DOSSOU')).status::text, 'PAID', 'facture payée');
select is((pg_temp.inv('DOSSOU')).patient_amount, 24000, 'thorax 8000 + deux genoux 16000');
select is((pg_temp.inv('DOSSOU')).encounter_id, null::uuid, 'la facture n''est rattachée à aucune venue');
select throws_like($$select public.bill_imaging_order((pg_temp.ord('DOSSOU')).id, pg_temp.mid('CASH'), 24000)$$,
                   'Ces examens sont déjà facturés (%).', 'pas de deuxième facture');
select lives_ok($$select public.bill_imaging_order((pg_temp.ord('HOUNSOU')).id, pg_temp.mid('CASH'), 125000)$$,
                'HOUNSOU (assurée) paie sa part');
select is((pg_temp.inv('HOUNSOU')).insurer_amount + (pg_temp.inv('HOUNSOU')).patient_amount, 125000, 'part assureur + part patient = total');
select cmp_ok((pg_temp.inv('HOUNSOU')).insurer_amount, '>', 0, 'l''assureur prend une part');
select lives_ok($$select public.request_imaging_order_waiver((pg_temp.ord('AGOSSOU')).id, 'INDIGENT', 'Sans ressources', 23000)$$,
                'dispense demandée pour AGOSSOU');
select is(pg_temp.to_bill(), array[pg_temp.pnum('KPADONOU'), pg_temp.pnum('ADJOVI')], 'reste à encaisser : KPADONOU et ADJOVI');

-- Rendez-vous -------------------------------------------------------------------------------
select pg_temp.login(5);
select is(public.imaging_order_billing((pg_temp.ord('AGOSSOU')).id) ->> 'status', 'DUE', 'le médecin voit que c''est à payer, pas la dispense demandée');
select throws_ok($$select public.schedule_imaging_order((pg_temp.ord('DOSSOU')).id, (pg_temp.ord('DOSSOU')).updated_at, now() + interval '1 day')$$,
                 '42501', 'Vous n''avez pas le droit de donner un rendez-vous.', 'le médecin ne fixe pas le rendez-vous');
select pg_temp.login(19);
select throws_ok($$select public.schedule_imaging_order((pg_temp.ord('DOSSOU')).id, (pg_temp.ord('DOSSOU')).updated_at, now() - interval '1 day')$$,
                 '22023', 'Rendez-vous : choisissez une date à venir, dans l''année.', 'pas de rendez-vous passé');
select throws_ok($$select public.schedule_imaging_order((pg_temp.ord('DOSSOU')).id, '2000-01-01', now() + interval '1 day')$$,
                 '40001', null, 'rendez-vous sur une version périmée');
select lives_ok($$select public.schedule_imaging_order((pg_temp.ord('DOSSOU')).id, (pg_temp.ord('DOSSOU')).updated_at,
                    now() + interval '1 day', 'Venir à jeun')$$, 'rendez-vous donné');
select is((pg_temp.ord('DOSSOU')).schedule_note::text, 'Venir à jeun', 'consigne enregistrée');
select lives_ok($$select public.schedule_imaging_order((pg_temp.ord('DOSSOU')).id, (pg_temp.ord('DOSSOU')).updated_at, null)$$,
                'rendez-vous retiré');

-- Réalisation -------------------------------------------------------------------------------
select pg_temp.login(5);
select throws_ok($$select pg_temp.perform('DOSSOU', 'THORAX')$$, '42501', 'Vous n''avez pas le droit de réaliser un examen d''imagerie.',
                 'le médecin ne réalise pas l''examen');
select pg_temp.login(4);
select throws_ok($$select pg_temp.perform('DOSSOU', 'THORAX')$$, 'P0002', 'Cette demande d''imagerie est introuvable.',
                 'le caissier n''apprend pas que la demande existe');
select pg_temp.login(19);
select throws_ok($$select pg_temp.perform('ADJOVI', 'RACH_LOMB')$$, '22023',
                 'Ces examens ne sont pas encore payés : le patient passe d''abord à la caisse.', 'non payé : refusé');
select throws_like($$select pg_temp.perform('KPADONOU', 'COUDE', p_side => 'RIGHT')$$, 'Côté différent de la demande (gauche)%', 'mauvais côté : refusé');
select throws_ok($$select public.perform_imaging_exam((pg_temp.item('KPADONOU', 'COUDE')).id, (pg_temp.item('KPADONOU', 'COUDE')).updated_at)$$,
                 '22023', 'Confirmez le côté examiné.', 'côté à confirmer');
select is(pg_temp.perform('KPADONOU', 'COUDE'), 'PERFORMED', 'urgence réalisée avant paiement');
select throws_ok($$select pg_temp.perform('DOSSOU', 'THORAX', p_at => now() + interval '1 hour')$$, '22023', null, 'heure future refusée');
select throws_ok($$select pg_temp.perform('DOSSOU', 'THORAX', p_at => now() - interval '1 day')$$, '22023',
                 'Examen : l''heure est avant la demande.', 'heure avant la demande refusée');
select is(pg_temp.perform('DOSSOU', 'THORAX'), 'PERFORMED', 'thorax réalisé');
select is((pg_temp.ord('DOSSOU')).status::text, 'IN_PROGRESS', 'demande en cours');
select throws_ok($$select pg_temp.perform('DOSSOU', 'THORAX')$$, '22023', 'Cet examen est déjà réalisé.', 'pas deux réalisations');
select throws_ok($$select public.perform_imaging_exam((pg_temp.item('DOSSOU', 'GENOU')).id, '2000-01-01')$$, '40001', null,
                 'version périmée refusée');
select throws_like($$select pg_temp.perform('HOUNSOU', 'MAMMO')$$, 'Demandez à la patiente%', 'question de la grossesse obligatoire');
select throws_like($$select pg_temp.perform('HOUNSOU', 'MAMMO', 'POSSIBLE')$$, 'Grossesse possible ou en cours%', 'peut-être : raison et médecin obligatoires');
select is(pg_temp.perform('HOUNSOU', 'MAMMO', 'NO', 'ignoré'), 'PERFORMED', 'réponse non : examen réalisé');
select throws_like($$select pg_temp.perform('HOUNSOU', 'TDM_ABDO', 'NO', p_contrast => 'Iohexol 100 ml')$$,
                   'Avant une injection%', 'contraste : allergies et reins à vérifier');
select throws_like($$select pg_temp.perform('HOUNSOU', 'TDM_ABDO', 'NO')$$, 'Cet examen prévoit un produit de contraste%',
                   'contraste prévu mais non injecté : à expliquer');
select is(pg_temp.perform('HOUNSOU', 'TDM_ABDO', 'NO', null, 'Iohexol 100 ml', true), 'PERFORMED', 'scanner avec injection');

-- Dispense accordée, grossesse connue.
select pg_temp.login(12);
select lives_ok($$select public.decide_invoice_waiver((select w.id from public.invoice_waivers w
                                                       where w.invoice_id = (pg_temp.inv('AGOSSOU')).id), true, 23000, 'Accordé')$$, 'dispense accordée');
select pg_temp.login(19);
select is(pg_temp.perform('AGOSSOU', 'ECHO_OBS'), 'PERFORMED', 'échographie : pas de question sur les rayons');
select throws_like($$select pg_temp.perform('AGOSSOU', 'THORAX', 'NO')$$, 'Une grossesse en cours est suivie%', 'réponse non refusée si la grossesse est connue');
select is(pg_temp.perform('AGOSSOU', 'THORAX', 'YES', 'Embolie suspectée, accord du Dr Mensah'), 'PERFORMED',
          'grossesse connue : examen justifié et réalisé');

-- À refaire, non réalisé ----------------------------------------------------------------------
select throws_ok($$select public.redo_imaging_exam((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at, ' ')$$,
                 '22023', 'Indiquez pourquoi l''examen est à refaire.', 'motif obligatoire pour refaire');
select is((public.redo_imaging_exam((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at, 'Patient a bougé')).status::text,
          'PENDING', 'thorax à refaire');
select is((pg_temp.ord('DOSSOU')).status::text, 'IN_PROGRESS', 'la demande reste en cours');
select throws_ok($$select pg_temp.perform('DOSSOU', 'THORAX', p_at => now() - interval '2 minutes')$$, '22023',
                 'Examen refait : l''heure est avant celle de l''examen refusé.', 'refait avant l''examen refusé : impossible');
select is(pg_temp.perform('DOSSOU', 'THORAX'), 'PERFORMED', 'thorax refait');
select is((select count(*)::int from public.imaging_performances where imaging_order_item_id = (pg_temp.item('DOSSOU', 'THORAX')).id), 2,
          'les deux réalisations restent, avec leur dose');

-- Compte rendu ---------------------------------------------------------------------------------
select throws_ok($$select public.save_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at,
                     null, 'x', 'y')$$, '42501', 'Seul le radiologue rédige un compte rendu.', 'le manipulateur ne rédige pas');
select pg_temp.login(18);
select throws_ok($$select public.save_imaging_report((pg_temp.item('DOSSOU', 'GENOU')).id, (pg_temp.item('DOSSOU', 'GENOU')).updated_at,
                     null, 'x', 'y')$$, '22023', 'Cet examen n''est pas encore réalisé.', 'pas de compte rendu avant l''examen');
select is((public.save_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at,
             'Face', 'Opacité du sommet droit', null, true, null)).status::text, 'REPORTED', 'brouillon enregistré');
select throws_ok($$select public.validate_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at)$$,
                 '22023', 'Un compte rendu validé contient les résultats et la conclusion.', 'conclusion obligatoire');
select lives_ok($$select public.save_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at,
                    'Face', 'Opacité du sommet droit', 'Aspect évocateur de tuberculose', true, null)$$, 'brouillon complété');
select lives_ok($$select public.save_imaging_report((pg_temp.item('AGOSSOU', 'ECHO_OBS')).id, (pg_temp.item('AGOSSOU', 'ECHO_OBS')).updated_at,
                    null, 'Placenta : ___', 'Grossesse évolutive')$$, 'modèle pas encore complété : brouillon accepté');
select throws_like($$select public.validate_imaging_report((pg_temp.item('AGOSSOU', 'ECHO_OBS')).id, (pg_temp.item('AGOSSOU', 'ECHO_OBS')).updated_at)$$,
                   'Le compte rendu contient encore%', 'modèle pas complété : validation refusée');
select throws_like($$select public.validate_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at)$$,
                   'Résultat à signaler tout de suite%', 'résultat grave : qui a été prévenu ?');
select lives_ok($$select public.save_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at,
                    'Face', 'Opacité du sommet droit', 'Aspect évocateur de tuberculose', true, 'Dr Mensah, 10 h 15')$$, 'personne prévenue notée');
select is((select count(*)::int from public.imaging_reports where imaging_order_item_id = (pg_temp.item('DOSSOU', 'THORAX')).id), 1,
          'le brouillon est remplacé, pas dupliqué');
select pg_temp.login(5);
select is_empty($$select 1 from public.imaging_reports$$, 'le médecin ne lit pas un brouillon');
select throws_ok($$select public.mark_imaging_results_seen((pg_temp.ord('DOSSOU')).id, '[]')$$, '22023',
                 'Aucun compte rendu validé pour cette demande.', 'rien à marquer comme vu');
select pg_temp.login(19);
select is_empty($$select 1 from public.imaging_reports$$, 'le manipulateur ne lit pas un brouillon');
select throws_like($$select public.redo_imaging_exam((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at, 'Flou')$$,
                   'Le radiologue a commencé%', 'compte rendu commencé : seul le radiologue fait refaire');
select pg_temp.login(18);
select is((public.validate_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at)).status::text,
          'VALIDATED', 'compte rendu validé');
select is((pg_temp.ord('DOSSOU')).status::text, 'PARTIAL', 'demande rendue en partie');
select throws_ok($$select public.save_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at, null, 'x', 'y')$$,
                 '22023', 'Ce compte rendu est déjà validé : faites une correction.', 'validé : plus de brouillon');
select is((public.save_imaging_report((pg_temp.item('KPADONOU', 'COUDE')).id, (pg_temp.item('KPADONOU', 'COUDE')).updated_at,
             null, 'Illisible', null)).status::text, 'REPORTED', 'brouillon pour le coude');
select is((public.redo_imaging_exam((pg_temp.item('KPADONOU', 'COUDE')).id, (pg_temp.item('KPADONOU', 'COUDE')).updated_at, 'Mauvais côté')).status::text,
          'PENDING', 'le radiologue fait refaire le coude');
select is((pg_temp.report('KPADONOU', 'COUDE')).id, null::uuid, 'le brouillon de l''examen refusé est effacé');

-- « Vu » et correction --------------------------------------------------------------------------
select pg_temp.login(5);
select is((select count(*)::int from public.imaging_reports), 1, 'le médecin lit le compte rendu validé');
select throws_ok($$select public.mark_imaging_results_seen((pg_temp.ord('DOSSOU')).id, '[]')$$, '40001', null, 'comptes rendus changés depuis la lecture');
select throws_ok($$select public.mark_imaging_results_seen((pg_temp.ord('DOSSOU')).id, '[{"id":"x"}]')$$, '22023',
                 'Les comptes rendus lus sont mal formés.', 'liste mal formée');
select lives_ok($$select public.mark_imaging_results_seen((pg_temp.ord('DOSSOU')).id, pg_temp.seen('DOSSOU'))$$, 'le médecin a vu');
select is((pg_temp.ord('DOSSOU')).results_seen_by, '00000000-0000-4000-8000-000000001005'::uuid, 'vu par le médecin');
select pg_temp.login(18);
select throws_ok($$select public.correct_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at,
                     'Face', 'Opacité du sommet gauche', 'Tuberculose possible', false, null, '')$$, '22023',
                 'Indiquez le motif de la correction.', 'motif de correction obligatoire');
select is((public.correct_imaging_report((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at,
             'Face', 'Opacité du sommet gauche', 'Tuberculose possible', false, null, 'Erreur de côté')).version::int, 2, 'version 2 créée');
select is((pg_temp.report('DOSSOU', 'THORAX', 1)).findings::text, 'Opacité du sommet droit', 'la version 1 reste lisible');
select is((pg_temp.ord('DOSSOU')).results_seen_at, null::timestamptz, 'correction : « vu » remis à zéro');
select pg_temp.login(19);
select is((public.mark_imaging_item_not_done((pg_temp.item('DOSSOU', 'GENOU')).id, (pg_temp.item('DOSSOU', 'GENOU')).updated_at, 'Appareil en panne')).status::text,
          'NOT_DONE', 'genoux non réalisés');
select is((public.restore_imaging_item((pg_temp.item('DOSSOU', 'GENOU')).id, (pg_temp.item('DOSSOU', 'GENOU')).updated_at)).status::text,
          'PENDING', 'appareil réparé : genoux remis à faire, déjà payés');
select lives_ok($$select public.mark_imaging_item_not_done((pg_temp.item('DOSSOU', 'GENOU')).id, (pg_temp.item('DOSSOU', 'GENOU')).updated_at, 'Patient reparti')$$,
                'finalement non réalisés');
select is((pg_temp.ord('DOSSOU')).status::text, 'COMPLETED', 'la demande se termine sans l''examen non réalisé');
select throws_ok($$select public.schedule_imaging_order((pg_temp.ord('DOSSOU')).id, (pg_temp.ord('DOSSOU')).updated_at, now() + interval '1 day')$$,
                 '22023', 'Cette demande n''a plus d''examen à réaliser.', 'plus de rendez-vous après la fin');

-- Compte rendu annulé après lecture : le médecin est averti et le confirme.
select pg_temp.login(18);
select is((public.redo_imaging_exam((pg_temp.item('DOSSOU', 'THORAX')).id, (pg_temp.item('DOSSOU', 'THORAX')).updated_at, 'Mauvais cliché')).status::text,
          'PENDING', 'compte rendu rectifié puis annulé');
select pg_temp.login(5);
select lives_ok($$select public.mark_imaging_results_seen((pg_temp.ord('DOSSOU')).id, pg_temp.seen('DOSSOU'))$$,
                'le médecin confirme avoir vu l''annulation, avant le nouveau compte rendu');

-- Facture émise (dispense demandée puis retirée), examen noté non réalisé : plus d'encaissement.
select pg_temp.login(5);
select lives_ok($$select public.request_imaging_order(pg_temp.pid('HOUNKPÈ'), pg_temp.fac(), pg_temp.items('ECHO_ABDO,ECHO_THYR'), 'Douleurs')$$, 'demande pour HOUNKPÈ');
select pg_temp.login(4);
select lives_ok($$select public.request_imaging_order_waiver((pg_temp.ord('HOUNKPÈ')).id, 'INDIGENT', 'Sans ressources', 30000)$$, 'dispense demandée');
select pg_temp.login(19);
select lives_ok($$select public.mark_imaging_item_not_done((pg_temp.item('HOUNKPÈ', 'ECHO_THYR')).id, (pg_temp.item('HOUNKPÈ', 'ECHO_THYR')).updated_at, 'Panne')$$, 'thyroïde non réalisée');
reset role;
select throws_like($$insert into public.payment_allocations (organization_id, facility_id, invoice_id, payment_id, amount)
                     select organization_id, facility_id, id, gen_random_uuid(), 30000 from public.invoices where id = (pg_temp.inv('HOUNKPÈ')).id$$,
                   'Un examen de cette facture n''a pas été réalisé%', 'facture à refaire sans l''examen non réalisé');
set local role authenticated;

-- Annulation ---------------------------------------------------------------------------------------
select pg_temp.login(5);
select pg_temp.login(5);
select throws_like($$select public.cancel_imaging_order((pg_temp.ord('DOSSOU')).id, 'Erreur')$$, 'Un examen a déjà été réalisé%', 'pas d''annulation après réalisation');
select throws_ok($$select public.cancel_imaging_order('a0000000-0000-4000-8000-00000000dead', 'Erreur')$$, 'P0002', null, 'demande inconnue');
select throws_ok($$select public.cancel_imaging_order((pg_temp.ord('ADJOVI')).id, ' ')$$, '22023', 'Indiquez le motif de l''annulation.', 'motif d''annulation obligatoire');
select lives_ok($$select public.cancel_imaging_order((pg_temp.ord('ADJOVI')).id, 'Patient reparti')$$, 'demande non payée annulée');
select pg_temp.login(4);
select throws_ok($$select public.bill_imaging_order((pg_temp.ord('ADJOVI')).id, pg_temp.mid('CASH'), 12000)$$, '22023',
                 'Cette demande d''imagerie a été annulée : rien à facturer.', 'demande annulée : rien à encaisser');
select is(pg_temp.to_bill(), array[pg_temp.pnum('KPADONOU')], 'l''urgence reste due');

-- Ordonnance extérieure : urgence par la radiologie, pas de « vu » -----------------------------------
select pg_temp.login(18);
select lives_ok($$select public.request_external_imaging_order(pg_temp.pid('TOSSOU'), pg_temp.fac(), pg_temp.items('TDM_CER'),
                    'Traumatisme crânien', 'Dr Extérieur', p_priority => 'URGENT')$$, 'la radiologie enregistre une urgence extérieure');
select is(pg_temp.perform('TOSSOU', 'TDM_CER'), 'PERFORMED', 'le radiologue réalise lui-même');
select lives_ok($$select public.save_imaging_report((pg_temp.item('TOSSOU', 'TDM_CER')).id, (pg_temp.item('TOSSOU', 'TDM_CER')).updated_at, null, 'Normal', 'Normal')$$, 'brouillon');
select lives_ok($$select public.validate_imaging_report((pg_temp.item('TOSSOU', 'TDM_CER')).id, (pg_temp.item('TOSSOU', 'TDM_CER')).updated_at)$$, 'validé');
select is((pg_temp.ord('TOSSOU')).status::text, 'COMPLETED', 'demande terminée');
select pg_temp.login(5);
select throws_ok($$select public.mark_imaging_results_seen((pg_temp.ord('TOSSOU')).id, pg_temp.seen('TOSSOU'))$$, '22023',
                 'Demande d''un prescripteur extérieur : le compte rendu est remis au patient.', 'pas de « vu » pour l''extérieur');

-- Mauvais patient découvert après validation : le radiologue annule et fait refaire.
select pg_temp.login(19);
select throws_ok($$select public.redo_imaging_exam((pg_temp.item('TOSSOU', 'TDM_CER')).id, (pg_temp.item('TOSSOU', 'TDM_CER')).updated_at, 'Mauvais patient')$$,
                 '42501', null, 'le manipulateur n''annule pas un compte rendu validé');
select pg_temp.login(18);
select is((public.redo_imaging_exam((pg_temp.item('TOSSOU', 'TDM_CER')).id, (pg_temp.item('TOSSOU', 'TDM_CER')).updated_at, 'Mauvais patient')).version::int, 2,
          'compte rendu annulé, version suivante attendue');
select is((pg_temp.ord('TOSSOU')).status::text, 'IN_PROGRESS', 'la demande repart');
select is((select p.status::text from public.imaging_performances p where p.id = (pg_temp.report('TOSSOU', 'TDM_CER')).performance_id), 'REJECTED',
          'l''ancien compte rendu reste lisible, sa réalisation est refusée');
select is(pg_temp.perform('TOSSOU', 'TDM_CER'), 'PERFORMED', 'scanner refait sans nouveau paiement');
select lives_ok($$select public.save_imaging_report((pg_temp.item('TOSSOU', 'TDM_CER')).id, (pg_temp.item('TOSSOU', 'TDM_CER')).updated_at, null, 'Normal', 'Normal')$$, 'brouillon de la version 2');
select is((public.validate_imaging_report((pg_temp.item('TOSSOU', 'TDM_CER')).id, (pg_temp.item('TOSSOU', 'TDM_CER')).updated_at)).status::text, 'VALIDATED', 'version 2 validée');

-- Un examen non réalisé n'est pas facturé, et ne revient pas gratuitement --------------------------------
select lives_ok($$select public.request_external_imaging_order(pg_temp.pid('TOSSOU'), pg_temp.fac(), pg_temp.items('THORAX,ASP'),
                    'Douleurs', 'Dr Extérieur', p_priority => 'URGENT')$$, 'deuxième demande urgente');
select lives_ok($$select public.mark_imaging_item_not_done(i.id, i.updated_at, 'Panne') from public.imaging_order_items i
                  where i.imaging_exam_id = pg_temp.exam('ASP')$$, 'abdomen non réalisé');
select pg_temp.login(4);
select is((select sum(jsonb_array_length(b.items))::int from public.imaging_orders_to_bill(pg_temp.fac()) b
           where b.patient_number = pg_temp.pnum('TOSSOU')), 2, 'la caisse ne voit ni l''examen non réalisé ni son prix');
select lives_ok($$select public.bill_imaging_order(b.imaging_order_id, pg_temp.mid('CASH'), 8000)
                  from public.imaging_orders_to_bill(pg_temp.fac()) b
                  where b.patient_number = pg_temp.pnum('TOSSOU') and b.items -> 0 ->> 'name' = 'Radiographie du thorax'$$, 'le caissier encaisse');
reset role;
select is((select i.total_amount from public.invoices i join public.imaging_order_items it on it.imaging_order_id = i.imaging_order_id
           where it.imaging_exam_id = pg_temp.exam('ASP')), 8000, 'seul le thorax est facturé');
set local role authenticated;
select pg_temp.login(19);
select throws_like($$select public.restore_imaging_item(i.id, i.updated_at) from public.imaging_order_items i
                     where i.imaging_exam_id = pg_temp.exam('ASP')$$, 'Cet examen ne figure pas sur la facture%', 'écarté de la facture : nouvelle demande');

-- Liste des examens ------------------------------------------------------------------------------------
select pg_temp.login(5);
select throws_ok($$select public.save_imaging_exam(null, (select id from public.service_catalog where code = 'RAD-NOUV'), 'NOUV', 'Nouvel examen', 'XRAY')$$,
                 '42501', 'Vous n''avez pas le droit de gérer les examens d''imagerie.', 'le médecin ne gère pas la liste');
select pg_temp.login(18);
select throws_ok($$select public.save_imaging_exam(null, (select id from public.service_catalog where code = 'CONS-GEN'), 'NOUV', 'Nouvel examen', 'XRAY')$$,
                 '22023', 'Reliez l''examen à un acte de la catégorie « Imagerie » du catalogue des prix.', 'acte d''une autre catégorie');
select throws_ok($$select public.save_imaging_exam(null, (select id from public.service_catalog where code = 'RAD-NOUV'), 'NOUV', 'Nouvel examen', 'LASER')$$,
                 '22023', 'Choisissez le type d''appareil.', 'type d''appareil inconnu');
select lives_ok($$select public.save_imaging_exam(null, (select id from public.service_catalog where code = 'RAD-NOUV'), 'nouv', 'Nouvel examen', 'MRI')$$,
                'le radiologue crée un examen sur un acte préparé par la finance');
select throws_ok($$select public.save_imaging_exam(e.id, (select id from public.service_catalog where code = 'RAD-NOUV'), e.code, e.name, e.modality,
                                                   p_expected_updated_at => e.updated_at) from public.imaging_exams e where e.code = 'THORAX'$$,
                 '42501', 'Seule la direction financière peut changer l''acte (le prix) relié à un examen.', 'le radiologue ne change pas le prix');
select throws_like($$select public.save_imaging_exam(e.id, e.service_catalog_id, e.code, e.name, 'ULTRASOUND',
                                                     p_expected_updated_at => e.updated_at) from public.imaging_exams e where e.code = 'THORAX'$$,
                   'Cet examen a déjà été demandé%', 'un examen demandé garde son type d''appareil');

-- Verrous en base ---------------------------------------------------------------------------------------
select throws_ok($$update public.imaging_orders set status = 'COMPLETED'$$, '42501', null, 'pas d''écriture directe');
select throws_ok($$delete from public.imaging_reports$$, '42501', null, 'pas d''effacement direct');
reset role;
select throws_like($$update public.imaging_reports set findings = 'x' where validated_at is not null$$, 'Un compte rendu validé ne change plus%', 'compte rendu validé verrouillé');
select throws_like($$delete from public.imaging_reports where validated_at is not null$$, 'Un compte rendu validé ne change plus%', 'compte rendu validé : pas d''effacement');
select throws_like($$update public.imaging_performances set dose = 'x' where status = 'DONE'$$, 'Un examen réalisé ne se modifie pas%', 'réalisation verrouillée');
select throws_ok($$update public.service_catalog set category = 'OTHER' where code = 'RAD-THORAX'$$, '22023', null, 'l''acte reste dans la catégorie Imagerie');
select is((select count(*)::int from public.domain_events where event_type like 'imaging.%'
           and payload::text ~* '(toux|tuberculose|grossesse|mensah)'), 0, 'les événements ne portent aucune donnée médicale');
select is((select count(*)::int from public.imaging_performances where pregnancy = 'NO' and pregnancy_note is not null), 0,
          'réponse non : aucune note de grossesse gardée');

select * from finish();
rollback;
