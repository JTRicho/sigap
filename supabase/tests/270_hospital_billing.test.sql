-- Facturation du séjour (nuits et soins) : calcul (minuit passé, une nuit au minimum, changement de chambre), une
-- nuit jamais facturée deux fois, plusieurs factures, assurance, dispense, annulation, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(94);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p $$;
create function pg_temp.sid(p text) returns uuid language sql security definer as $$
  select id from public.service_catalog where code = p $$;
create function pg_temp.mid(p text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p $$;
create function pg_temp.adm(p text) returns public.admissions language sql security definer as $$
  select a.* from public.admissions a where a.patient_id = pg_temp.pid(p) order by a.admission_number desc limit 1 $$;
create function pg_temp.inv(p text) returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.patient_id = pg_temp.pid(p) order by i.invoice_number desc limit 1 $$;
create function pg_temp.lines(p text) returns text language sql security definer as $$
  select string_agg(c.code || ' x' || it.quantity, ', ' order by it.line_number)
  from public.invoice_items it join public.service_catalog c on c.id = it.service_id where it.invoice_id = (pg_temp.inv(p)).id $$;
create function pg_temp.nights(p text) returns text language sql security definer as $$
  select string_agg(n.room_type, ',' order by n.night) from app.admission_nights((pg_temp.adm(p)).id) n $$;
create function pg_temp.bed(p text) returns uuid language sql security definer as $$
  select b.id from public.beds b join public.rooms r on r.id = b.room_id where r.code = p order by b.code limit 1 $$;
-- Minuit à Porto-Novo, il y a n jours (0 = ce matin).
create function pg_temp.mn(p_days int) returns timestamptz language sql as $$
  select ((now() at time zone 'Africa/Porto-Novo')::date - p_days)::timestamp at time zone 'Africa/Porto-Novo' $$;
-- Séjour installé à une heure passée (écrit directement : les fonctions limitent l'antériorité).
create function pg_temp.stay(p text, p_room text, p_at timestamptz) returns void language plpgsql security definer as $$
begin
  insert into public.admissions (organization_id, facility_id, patient_id, admission_type, service_id, attending_doctor_id,
                                 reason, requested_by, status, admitted_at, admitted_by)
  select r.organization_id, r.facility_id, pg_temp.pid(p), 'URGENT', r.service_id, '00000000-0000-4000-8000-000000001005', 'x',
         '00000000-0000-4000-8000-000000001005', 'ADMITTED', p_at, '00000000-0000-4000-8000-000000001016'
  from public.rooms r where r.code = p_room;
  insert into public.bed_assignments (organization_id, facility_id, admission_id, bed_id, service_id, room_type, start_at, assigned_by)
  select r.organization_id, r.facility_id, (pg_temp.adm(p)).id, pg_temp.bed(p_room), r.service_id, r.room_type, p_at,
         '00000000-0000-4000-8000-000000001016' from public.rooms r where r.code = p_room;
end $$;
create function pg_temp.pay(p text, p_amount int, p_total int default null, p_req uuid default null) returns jsonb language sql as $$
  select public.bill_admission((pg_temp.adm(p)).id, pg_temp.mid('CASH'), p_amount, null, coalesce(p_total, p_amount), p_req) $$;
create function pg_temp.state(p text) returns text language sql as $$
  select (b ->> 'status') || ':' || (b ->> 'unbilled_nights') || ':' || (b ->> 'amount_due') || ':' || (b ->> 'mismatched_nights')
  from public.admission_billing((pg_temp.adm(p)).id) b $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select is((select count(*)::int from public.room_night_rates), 5, 'un prix par catégorie de chambre');

-- HOUNKPÈ : salle commune depuis 3 soirs, puis chambre individuelle hier à midi.
select pg_temp.stay('HOUNKPÈ', 'MED-1', pg_temp.mn(3) + interval '20 hours');
-- HOUNSOU (assurée, hospitalisation à 80 %) : chambre double depuis avant-hier.
select pg_temp.stay('HOUNSOU', 'MED-2', pg_temp.mn(2) + interval '10 hours');
-- DOSSOU : installé à l'instant.
select pg_temp.stay('DOSSOU', 'MED-3', now());
select is(pg_temp.nights('HOUNKPÈ'), 'WARD,WARD,WARD', 'trois minuits passés : trois nuits');
select is(pg_temp.nights('DOSSOU'), null, 'entré aujourd''hui : rien encore');
select throws_ok($$truncate public.invoice_nights$$, '22023', null, 'les nuits facturées ne s''effacent pas');

set local role authenticated;
-- Droits
select pg_temp.login(16);
select throws_ok($$select * from public.admissions_to_bill(pg_temp.fac())$$, '42501', null, 'l''infirmier ne facture pas');
select throws_ok($$select pg_temp.pay('HOUNKPÈ', 15000)$$, '42501', null, 'ni n''encaisse');
select is(pg_temp.state('HOUNKPÈ'), 'TO_BILL:3:0:0', 'mais voit les nuits à facturer');
select pg_temp.login(2);
select throws_ok($$select public.admission_billing((pg_temp.adm('HOUNKPÈ')).id)$$, 'P0002', null, 'l''accueil ne voit pas le séjour');
select pg_temp.login(4);
select throws_ok($$select pg_temp.pay('HOUNKPÈ', 15000)$$, '22023', 'Ouvrez d''abord votre session de caisse.', 'session de caisse obligatoire');
select public.open_cash_session((select id from public.cash_registers where code = 'CAISSE-1'), 10000);
select is((select count(*)::int from public.admissions), 0, 'le caissier ne lit pas les dossiers d''hospitalisation');
select is((select array_agg(split_part(patient_name, ' ', 1) order by patient_name) from public.admissions_to_bill(pg_temp.fac())),
          array['HOUNKPÈ', 'HOUNSOU'], 'séjours à encaisser');
select is((select items -> 0 ->> 'quantity' from public.admissions_to_bill(pg_temp.fac()) where patient_name like 'HOUNKPÈ%'), '3', 'avec leurs nuits');
select throws_ok($$select pg_temp.pay('DOSSOU', 20000)$$, '22023', 'Rien à facturer pour ce séjour.', 'rien à facturer le premier jour');

-- Encaissement
select throws_ok($$select pg_temp.pay('HOUNKPÈ', 15000, 10000)$$, '40001', null, 'total différent de l''affichage refusé');
select lives_ok($$select pg_temp.pay('HOUNKPÈ', 15000, 15000, 'c0000000-0000-4000-8000-000000000001')$$, 'trois nuits encaissées');
select is(pg_temp.lines('HOUNKPÈ'), 'NUIT-COMMUNE x3', 'une ligne de trois nuits');
select is((pg_temp.inv('HOUNKPÈ')).status::text, 'PAID', 'facture payée');
select is((select count(*)::int from public.invoice_nights), 3, 'trois nuits retenues');
select lives_ok($$select pg_temp.pay('HOUNKPÈ', 15000, 15000, 'c0000000-0000-4000-8000-000000000001')$$, 'même envoi rejoué');
select is((select count(*)::int from public.invoice_nights), 3, 'sans doublon');
select throws_ok($$select pg_temp.pay('HOUNKPÈ', 15000)$$, '22023', 'Rien à facturer pour ce séjour.', 'jamais deux fois la même nuit');
select throws_ok($$select pg_temp.pay('HOUNSOU', 5000, null, 'c0000000-0000-4000-8000-000000000001')$$, '22023',
                 'Cette demande a déjà servi pour une autre facture.', 'envoi d''un autre séjour refusé');
select is(pg_temp.state('HOUNKPÈ'), 'SETTLED:0:0:0', 'tout est réglé');
select throws_ok($$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), pg_temp.fac(),
                   jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('NUIT-VIP'), 'quantity', 1)), pg_temp.mid('CASH'), null, 40000)$$,
                 '22023', null, 'une nuit ne se facture pas à la main');
select lives_ok($$select public.create_invoice_and_pay(pg_temp.pid('DOSSOU'), pg_temp.fac(),
                   jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('PANS'), 'quantity', 1)), pg_temp.mid('CASH'), null, 2000)$$,
                 'les autres factures marchent comme avant');
select is((pg_temp.inv('DOSSOU')).admission_id, null::uuid, 'sans lien avec le séjour');

-- Assurance : 2 nuits à 12 000 (tarif assuré), 80 % pour l'assureur
select lives_ok($$select public.bill_admission((pg_temp.adm('HOUNSOU')).id, pg_temp.mid('CASH'), 4800, null, 24000, null, 4800)$$, 'l''assurée paie sa part');
select is((pg_temp.inv('HOUNSOU')).insurer_amount, 19200, 'part de l''assureur : 80 %');

-- Changement de chambre après la facture : la nuit ne correspond plus
reset role;
set local session_replication_role = replica;
update public.bed_assignments set end_at = pg_temp.mn(1) + interval '12 hours', status = 'ENDED' where admission_id = (pg_temp.adm('HOUNKPÈ')).id;
insert into public.bed_assignments (organization_id, facility_id, admission_id, bed_id, service_id, room_type, start_at, assigned_by)
select r.organization_id, r.facility_id, (pg_temp.adm('HOUNKPÈ')).id, b.id, r.service_id, r.room_type, pg_temp.mn(1) + interval '12 hours',
       '00000000-0000-4000-8000-000000001016'
from public.rooms r join public.beds b on b.room_id = r.id where r.code = 'CHIR-2';
set local session_replication_role = origin;
select is(pg_temp.nights('HOUNKPÈ'), 'WARD,WARD,PRIVATE', 'chaque nuit au prix de la chambre de minuit');
set local role authenticated;
select is(pg_temp.state('HOUNKPÈ'), 'SETTLED:0:0:1', 'nuit facturée à vérifier');

-- Annulation : les nuits redeviennent à facturer
select pg_temp.login(9);
select lives_ok($$select public.cancel_invoice((pg_temp.inv('HOUNKPÈ')).id, 'Mauvaise chambre')$$, 'le directeur financier annule la facture');
select pg_temp.login(4);
select throws_like($$select pg_temp.pay('HOUNKPÈ', 15000, 15000, 'c0000000-0000-4000-8000-000000000001')$$, '%annulée entre-temps%', 'ancien envoi refusé');
select lives_ok($$select public.request_admission_waiver((pg_temp.adm('HOUNKPÈ')).id, 'INDIGENT', 'Famille sans ressources', 30000)$$, 'dispense demandée sur les nuits');
select is(pg_temp.lines('HOUNKPÈ'), 'NUIT-COMMUNE x2, NUIT-INDIV x1', 'une ligne par catégorie');
select is(pg_temp.state('HOUNKPÈ'), 'WAIVER_PENDING:0:30000:0', 'dispense en attente');
select pg_temp.login(13);
select is(b ->> 'status' || ':' || coalesce(b ->> 'amount_due', 'cachée'), 'DUE:cachée', 'le médecin-chef voit que c''est à payer, ni la somme ni la dispense') from public.admission_billing((pg_temp.adm('HOUNKPÈ')).id) b;
reset role;
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001013', r.id, pg_temp.fac() from public.roles r where r.code = 'DIRECTEUR';
set local role authenticated;
select ok((public.admission_billing((pg_temp.adm('HOUNKPÈ')).id) ->> 'amount_due')::int > 0, 'sauf s''il est aussi directeur');
reset role;
delete from public.user_roles ur using public.roles r where r.id = ur.role_id and r.code = 'DIRECTEUR' and ur.user_id = '00000000-0000-4000-8000-000000001013';
set local role authenticated;
select pg_temp.login(5);
select is(b ->> 'status' || ':' || coalesce(b ->> 'amount_due', 'cachée'), 'DUE:cachée', 'un autre médecin non plus') from public.admission_billing((pg_temp.adm('HOUNKPÈ')).id) b;
select pg_temp.login(4);
select pg_temp.login(16);
select throws_like($$select public.undo_admission((pg_temp.adm('HOUNKPÈ')).id, (pg_temp.adm('HOUNKPÈ')).updated_at, 'x')$$, '%déjà facturés%',
                   'un séjour facturé ne s''annule plus');

-- Entré et sorti le même jour ; la sortie n'est jamais bloquée
select pg_temp.login(5);
select public.order_discharge((pg_temp.adm('DOSSOU')).id, (pg_temp.adm('DOSSOU')).updated_at, 'HOME', 'Malaise', 'Surveillance sans anomalie');
select is(pg_temp.nights('DOSSOU'), 'PRIVATE', 'une nuit au minimum, dès la sortie décidée');
select pg_temp.login(4);
select is((select split_part(patient_name, ' ', 1) from public.admissions_to_bill(pg_temp.fac()) limit 1), 'DOSSOU', 'la sortie décidée passe en premier');
reset role;
update public.service_catalog set is_active = false where code = 'NUIT-INDIV';
set local role authenticated;
select throws_like($$select pg_temp.pay('DOSSOU', 20000)$$, '%n''est plus proposé%', 'acte retiré du catalogue : message clair');
reset role;
update public.service_catalog set is_active = true where code = 'NUIT-INDIV';
set local role authenticated;
select pg_temp.login(16);
select throws_ok($$select public.confirm_departure((pg_temp.adm('DOSSOU')).id, (pg_temp.adm('DOSSOU')).updated_at, now() + interval '1 day')$$, '22023', null, 'heure future refusée');
select is(pg_temp.state('DOSSOU'), 'TO_BILL:1:0:0', 'nuit à régler signalée au soignant');

-- Prix des nuits
select throws_ok($$select public.set_room_night_rate('VIP', pg_temp.sid('NUIT-SI'))$$, '42501', null, 'l''infirmier ne règle pas les prix');
select pg_temp.login(9);
select throws_ok($$select public.set_room_night_rate('VIP', pg_temp.sid('PANS'))$$, '22023', null, 'acte d''une autre catégorie refusé');
select throws_ok($$select public.set_room_night_rate('VIP', pg_temp.sid('NUIT-SI'))$$, '22023', 'Cet acte sert déjà pour une autre catégorie de chambre.', 'acte déjà utilisé');
select lives_ok($$select public.set_room_night_rate('VIP', pg_temp.sid('NUIT-VIP'))$$, 'réglage du directeur financier');

select throws_ok($$update public.service_catalog set category = 'NURSING' where code = 'NUIT-VIP'$$, '42501', null, 'pas d''écriture directe au catalogue');
reset role;
select throws_ok($$update public.service_catalog set category = 'NURSING' where code = 'NUIT-VIP'$$, '22023', null, 'l''acte d''une nuit garde sa catégorie');

-- Heure d'arrivée corrigée après la facture : la nuit payée compte pour la nouvelle date
set local role authenticated;
select pg_temp.login(4);
select throws_ok($$select public.bill_admission((pg_temp.adm('DOSSOU')).id, pg_temp.mid('CASH'), 20000)$$, '22023', 'Indiquez le total affiché.', 'total affiché obligatoire');
select lives_ok($$select pg_temp.pay('DOSSOU', 20000)$$, 'nuit minimale payée');
reset role;
set local session_replication_role = replica;
update public.admissions set admitted_at = pg_temp.mn(0) - interval '2 hours' where id = (pg_temp.adm('DOSSOU')).id;
update public.bed_assignments set start_at = pg_temp.mn(0) - interval '2 hours' where admission_id = (pg_temp.adm('DOSSOU')).id;
set local session_replication_role = origin;
set local role authenticated;
select is(pg_temp.state('DOSSOU'), 'SETTLED:0:0:0', 'une seule nuit due : rien de plus à payer');
select is((select count(*)::int from public.admissions_to_bill(pg_temp.fac()) where patient_name like 'DOSSOU%'), 0, 'le séjour ne revient pas à la caisse');

-- Paiement en plusieurs fois, et nuits facturées en trop
reset role;
set local session_replication_role = replica;
update public.admissions set admitted_at = pg_temp.mn(4) - interval '2 hours' where id = (pg_temp.adm('DOSSOU')).id;
update public.bed_assignments set start_at = pg_temp.mn(4) - interval '2 hours' where admission_id = (pg_temp.adm('DOSSOU')).id;
set local session_replication_role = origin;
select is((select count(*)::int from app.unbilled_nights((pg_temp.adm('DOSSOU')).id)), 4, 'cinq nuits, une déjà payée');
set local role authenticated;
select lives_ok($$select public.bill_admission((pg_temp.adm('DOSSOU')).id, pg_temp.mid('CASH'), 40000, null, 40000, null, null,
                   (now() at time zone 'Africa/Porto-Novo')::date - 3)$$, 'la famille paie les deux premières nuits');
select is(pg_temp.state('DOSSOU'), 'TO_BILL:2:0:0', 'il en reste deux');
reset role;
set local session_replication_role = replica;
update public.admissions set admitted_at = pg_temp.mn(0) - interval '2 hours' where id = (pg_temp.adm('DOSSOU')).id;
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.login(9);
select is(pg_temp.state('DOSSOU'), 'SETTLED:0:0:2', 'le directeur financier voit deux nuits en trop');
select is((select invoices -> 0 ->> 'session_status' from public.stays_to_check(pg_temp.fac()) where patient_name like 'DOSSOU%'), 'OPEN',
          'la facture peut encore être annulée : session ouverte');
select is((select mismatched_nights || ':' || jsonb_array_length(invoices) from public.stays_to_check(pg_temp.fac()) where patient_name like 'DOSSOU%'),
          '2:2', 'avec les factures à vérifier');
select pg_temp.login(16);
select throws_ok($$select * from public.stays_to_check(pg_temp.fac())$$, '42501', null, 'pas l''infirmier');

-- Nuits gratuites
reset role;
update public.service_catalog set unit_price = 0, insured_price = 0 where code = 'NUIT-DOUBLE';
set local session_replication_role = replica;
update public.admissions set admitted_at = pg_temp.mn(4) + interval '1 hour' where id = (pg_temp.adm('HOUNSOU')).id;
update public.bed_assignments set start_at = pg_temp.mn(4) + interval '1 hour' where admission_id = (pg_temp.adm('HOUNSOU')).id;
set local session_replication_role = origin;
select is((select count(*)::int from app.unbilled_nights((pg_temp.adm('HOUNSOU')).id)), 2, 'deux nuits gratuites');
set local role authenticated;
select pg_temp.login(4);
select is(pg_temp.state('HOUNSOU'), 'SETTLED:0:0:0', 'rien à payer');
select is((select count(*)::int from public.admissions_to_bill(pg_temp.fac()) where patient_name like 'HOUNSOU%'), 0, 'ni à encaisser');

-- ---------------------------------------------------------------------------
-- Chaque soin fait est facturé
-- ---------------------------------------------------------------------------
reset role;
select is((select count(*)::int from public.care_rates), 6, 'un prix par type de soin');
create function pg_temp.care(p text, p_type text, p_label text, p_n int, p_minutes int default 0) returns void
language plpgsql security definer as $f$
declare
  v_adm public.admissions := pg_temp.adm(p);
  v_ord uuid;
begin
  insert into public.care_orders (organization_id, facility_id, admission_id, care_type, label, dose, schedule_type, as_needed_reason,
                                  start_at, prescribed_by)
  values (v_adm.organization_id, v_adm.facility_id, v_adm.id, p_type, p_label, case when p_type in ('MEDICATION', 'INFUSION') then '1' end,
          'AS_NEEDED', 'x', v_adm.admitted_at, '00000000-0000-4000-8000-000000001005') returning id into v_ord;
  insert into public.care_performances (organization_id, facility_id, care_order_id, outcome, performed_at, performed_by, created_at)
  select v_adm.organization_id, v_adm.facility_id, v_ord, 'DONE', now() - interval '3 hours' + make_interval(mins => n),
         '00000000-0000-4000-8000-000000001016', now() + make_interval(mins => p_minutes)
  from generate_series(1, p_n) n;
  -- Un soin non fait n'est jamais facturé.
  insert into public.care_performances (organization_id, facility_id, care_order_id, outcome, not_done_reason, performed_at, performed_by)
  values (v_adm.organization_id, v_adm.facility_id, v_ord, 'NOT_DONE', 'Refus', now(), '00000000-0000-4000-8000-000000001016');
end $f$;
create function pg_temp.st(p text) returns text language sql as $f$
  select (b ->> 'status') || ':' || (b ->> 'unbilled_cares') || ':' || (b ->> 'mismatched_cares')
  from public.admission_billing((pg_temp.adm(p)).id) b $f$;
-- ADJOVI : installée aujourd'hui, donc aucune nuit.
select pg_temp.stay('ADJOVI', 'CHIR-1', pg_temp.mn(0));
select pg_temp.care('ADJOVI', 'MEDICATION', 'Paracétamol', 3);
select pg_temp.care('ADJOVI', 'DRESSING', 'Pansement', 1);
grant execute on function pg_temp.st(text) to authenticated;
set local role authenticated;
select pg_temp.login(16);
select is(pg_temp.st('ADJOVI'), 'TO_BILL:4:0', 'quatre soins faits à facturer');
select is((select count(*)::int from public.invoice_cares), 0, 'aucun encore facturé');
select pg_temp.login(4);
select is((select string_agg((i ->> 'name') || ' x' || (i ->> 'quantity'), ', ') from public.admissions_to_bill(pg_temp.fac()) b, jsonb_array_elements(b.items) i
           where b.patient_name like 'ADJOVI%'), 'Administration d''un médicament x3, Pansement simple x1', 'la caisse voit les actes');
select is((select count(*)::int from public.admissions_to_bill(pg_temp.fac()) b, jsonb_array_elements(b.items) i where i ->> 'care_type' is not null), 0,
          'le type d''un soin n''est pas donné quand son acte suffit');
reset role;
select pg_temp.care('ADJOVI', 'MEDICATION', 'Ibuprofène', 1, 5);
set local role authenticated;
select throws_ok($$select pg_temp.pay('ADJOVI', 3500)$$, '40001', null, 'un soin noté entre-temps change le total');
select lives_ok($$select public.bill_admission((pg_temp.adm('ADJOVI')).id, pg_temp.mid('CASH'), 3500, null, 3500, null, null, null, now())$$,
                'mais le montant affiché reste encaissable');
select is(pg_temp.lines('ADJOVI'), 'SOIN-MED x3, PANS x1', 'une ligne par type de soin');
select is(pg_temp.st('ADJOVI'), 'TO_BILL:1:0', 'le soin suivant reste à facturer');
select is_empty($$select 1 from public.invoice_cares$$, 'la caisse ne lit pas les soins facturés');
reset role;
-- Le soin facturé était une erreur : celui qui n'est pas encore facturé prend sa place.
update public.care_performances set status = 'ENTERED_IN_ERROR', error_reason = 'x', error_at = now()
where id = (select x.care_performance_id from public.invoice_cares x where x.care_type = 'MEDICATION' limit 1);
set local role authenticated;
select is(pg_temp.st('ADJOVI'), 'SETTLED:0:0', 'erreur puis ressaisie : rien de plus à payer');
reset role;
update public.care_performances set status = 'ENTERED_IN_ERROR', error_reason = 'x', error_at = now()
where id = (select x.care_performance_id from public.invoice_cares x where x.care_type = 'DRESSING' limit 1);
set local role authenticated;
select is(pg_temp.st('ADJOVI'), 'SETTLED:0:1', 'pansement facturé par erreur');
select pg_temp.login(9);
select is((select mismatched_cares || ':' || (invoices -> 0 ->> 'error_cares') from public.stays_to_check(pg_temp.fac()) where patient_name like 'ADJOVI%'),
          '1:2', 'signalé au directeur financier avec sa facture');
select lives_ok($$select public.cancel_invoice((pg_temp.inv('ADJOVI')).id, 'Pansement noté par erreur')$$, 'facture annulée');
select is(pg_temp.st('ADJOVI'), 'TO_BILL:3:0', 'les vrais soins redeviennent à facturer');
select pg_temp.login(4);
select lives_ok($$select public.create_invoice_and_pay(pg_temp.pid('AGOSSOU'), pg_temp.fac(),
                   jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('PANS'), 'quantity', 1)), pg_temp.mid('CASH'), null, 2500, null, null, null, null)$$,
                 'un pansement se facture encore à la main pour un patient non hospitalisé');
reset role;
select pg_temp.care('ADJOVI', 'DRESSING', 'Pansement refait', 1);
set local role authenticated;
select throws_like($$select public.create_invoice_and_pay(pg_temp.pid('ADJOVI'), pg_temp.fac(),
                   jsonb_build_array(jsonb_build_object('service_id', pg_temp.sid('PANS'), 'quantity', 1)), pg_temp.mid('CASH'), null, 2500)$$,
                 '%Hospitalisations à encaisser%', 'un soin du séjour à payer ne se facture pas aussi à la main');
reset role;
-- Pendant le paiement, un soin facturé est signalé en erreur : la facture garde la trace exacte.
create function pg_temp.race() returns trigger language plpgsql security definer as $f$
begin
  update public.care_performances p set status = 'ENTERED_IN_ERROR', error_reason = 'x', error_at = now()
  from public.care_orders o where o.id = p.care_order_id and o.label = 'Pansement refait' and p.outcome = 'DONE' and p.status = 'RECORDED';
  return null;
end $f$;
create trigger race after insert on public.invoice_items for each row execute function pg_temp.race();
set local role authenticated;
select lives_ok($$select pg_temp.pay('ADJOVI', 3500)$$, 'paiement pendant une correction');
reset role;
drop trigger race on public.invoice_items;
set local role authenticated;
select is(pg_temp.st('ADJOVI'), 'SETTLED:0:1', 'le soin payé en trop est signalé');
reset role;
select pg_temp.care('ADJOVI', 'MEDICATION', 'Amoxicilline', 3);
select pg_temp.care('ADJOVI', 'MONITORING', 'Tension', 120);
set local role authenticated;
select is((select remaining from public.admissions_to_bill(pg_temp.fac()) where patient_name like 'ADJOVI%'), 20, 'plus de 100 surveillances : le reste est annoncé');
reset role;
delete from public.care_rates where care_type = 'MEDICATION';
set local role authenticated;
select is((select i ->> 'care_type' from public.admissions_to_bill(pg_temp.fac()) b, jsonb_array_elements(b.items) i
           where b.patient_name like 'ADJOVI%' and i ->> 'service_id' is null), 'MEDICATION', 'la caisse sait quel type de soin n''a pas de prix');
select throws_ok($$select pg_temp.pay('ADJOVI', 1500)$$, '22023',
                 'Aucun prix n''est réglé pour un type de soin de ce séjour : prévenez le directeur financier.', 'prix manquant : message clair');
select throws_ok($$select public.set_care_rate('MEDICATION', pg_temp.sid('SOIN-MED'))$$, '42501', null, 'la caisse ne règle pas les prix');
select pg_temp.login(9);
select throws_ok($$select public.set_care_rate('MEDICATION', pg_temp.sid('PANS'))$$, '22023', 'Cet acte sert déjà pour un autre type de soin.', 'acte déjà utilisé');
select throws_ok($$select public.set_care_rate('MEDICATION', pg_temp.sid('NUIT-VIP'))$$, '22023', null, 'acte d''une autre catégorie refusé');
select lives_ok($$select public.set_care_rate('MEDICATION', pg_temp.sid('SOIN-MED'))$$, 'prix du soin réglé');
reset role;
select throws_ok($$update public.service_catalog set category = 'PROCEDURE' where code = 'SOIN-MED'$$, '22023', null, 'l''acte d''un soin garde sa catégorie');
-- Soins gratuits : clos au départ, un prix fixé ensuite ne les fait pas revenir.
select pg_temp.stay('TOSSOU', 'MAT-1', now() - interval '1 minute');
update public.service_catalog set unit_price = 0, insured_price = 0 where code in ('SOIN-HYG', (
  select c.code from public.room_night_rates r join public.service_catalog c on c.id = r.service_catalog_id
  where r.room_type = (select room_type from public.rooms where code = 'MAT-1')));
select pg_temp.care('TOSSOU', 'HYGIENE', 'Toilette', 2);
set local role authenticated;
select pg_temp.login(5);
select public.order_discharge((pg_temp.adm('TOSSOU')).id, (pg_temp.adm('TOSSOU')).updated_at, 'HOME', 'Guéri', 'Sans anomalie');
select pg_temp.login(16);
select lives_ok($$select public.confirm_departure((pg_temp.adm('TOSSOU')).id, (pg_temp.adm('TOSSOU')).updated_at)$$, 'départ d''un séjour gratuit');
reset role;
update public.service_catalog set unit_price = 500 where code = 'SOIN-HYG';
set local role authenticated;
select is(pg_temp.st('TOSSOU'), 'NOTHING_DUE:0:0', 'un prix fixé après le départ ne change rien');
reset role;
select throws_ok($$delete from public.invoice_cares$$, '22023', null, 'les soins facturés ne s''effacent pas');

select * from finish();
rollback;
