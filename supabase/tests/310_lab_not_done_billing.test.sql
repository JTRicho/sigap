-- Laboratoire : un examen noté non réalisé n'est pas facturé.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000' || p_user,
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_name
$$;
create function pg_temp.tid(p_code text) returns uuid language sql security definer as $$
  select id from public.lab_tests where code = p_code
$$;
create function pg_temp.oid(p_name text) returns uuid language sql security definer as $$
  select id from public.lab_orders where patient_id = pg_temp.pid(p_name)
$$;
create function pg_temp.iid(p_name text, p_code text) returns uuid language sql security definer as $$
  select id from public.lab_order_items where lab_order_id = pg_temp.oid(p_name) and lab_test_id = pg_temp.tid(p_code)
$$;
create function pg_temp.cash() returns uuid language sql security definer as $$
  select id from public.payment_methods where code = 'CASH'
$$;
create function pg_temp.register() returns uuid language sql security definer as $$
  select id from public.cash_registers where code = 'CAISSE-1'
$$;
create function pg_temp.inv(p_name text) returns public.invoices language sql security definer as $$
  select * from public.invoices where lab_order_id = pg_temp.oid(p_name) and status <> 'CANCELLED'
$$;
create function pg_temp.wid(p_name text) returns uuid language sql security definer as $$
  select id from public.invoice_waivers where invoice_id = (pg_temp.inv(p_name)).id
$$;
create function pg_temp.rad() returns uuid language sql security definer as $$
  select id from public.imaging_orders where patient_id = pg_temp.pid('TOSSOU')
$$;
create function pg_temp.rad_total() returns integer language sql security definer as $$
  select sum(round(c.unit_price * (100 + c.tax_rate) / 100.0))::integer from public.imaging_order_items i
  join public.imaging_exams e on e.id = i.imaging_exam_id join public.service_catalog c on c.id = e.service_catalog_id
  where i.imaging_order_id = pg_temp.rad()
$$;
create function pg_temp.rad_item() returns uuid language sql security definer as $$
  select id from public.imaging_order_items where imaging_order_id = pg_temp.rad() order by id limit 1
$$;
create function pg_temp.rad_waiver() returns uuid language sql security definer as $$
  select w.id from public.invoice_waivers w join public.invoices i on i.id = w.invoice_id where i.imaging_order_id = pg_temp.rad()
$$;
grant execute on function pg_temp.wid(text), pg_temp.rad(), pg_temp.rad_total(), pg_temp.rad_item(), pg_temp.rad_waiver() to authenticated;
grant execute on function pg_temp.login(text), pg_temp.fac(), pg_temp.pid(text), pg_temp.tid(text), pg_temp.oid(text),
  pg_temp.iid(text, text), pg_temp.cash(), pg_temp.register(), pg_temp.inv(text) to authenticated;

set local role authenticated;
select pg_temp.login('1005');
select lives_ok($$select public.request_lab_order(pg_temp.pid(n), pg_temp.fac(), array[pg_temp.tid('NFS'), pg_temp.tid('GLY')])
                  from unnest(array['TOSSOU', 'ADJOVI', 'KPADONOU']) n$$, 'trois demandes : NFS (4000) et glycémie (1500)');
select pg_temp.login('1004');
select lives_ok($$select public.open_cash_session(pg_temp.register(), 0)$$, 'caisse ouverte');
select lives_ok($$select public.request_lab_order_waiver(pg_temp.oid('ADJOVI'), 'INDIGENT', 'Sans ressources', 5500)$$,
                'ADJOVI : facture émise, dispense demandée');
select pg_temp.login('1014');
select lives_ok($$select public.mark_lab_item_not_done(pg_temp.iid(n, 'GLY'), 'Automate en panne')
                  from unnest(array['TOSSOU', 'ADJOVI', 'KPADONOU']) n$$, 'glycémies non réalisées');
select lives_ok($$select public.mark_lab_item_not_done(pg_temp.iid('KPADONOU', 'NFS'), 'Automate en panne')$$,
                'KPADONOU : plus aucun examen réalisable');

select pg_temp.login('1004');
select is((select jsonb_agg(b.items) from public.lab_orders_to_bill(pg_temp.fac()) b) #>> '{0,0,name}',
          'Numération formule sanguine (NFS)', 'la caisse ne voit que l''examen réalisable');
select is((select array_agg(b.patient_id) from public.lab_orders_to_bill(pg_temp.fac()) b), array[pg_temp.pid('TOSSOU')],
          'une demande sans examen réalisable n''est plus à encaisser');
select throws_ok($$select public.bill_lab_order(pg_temp.oid('KPADONOU'), pg_temp.cash(), 5500)$$, '22023',
                 'Tous les examens de cette demande sont notés non réalisés : rien à facturer.', 'rien à facturer');
select lives_ok($$select public.bill_lab_order(pg_temp.oid('TOSSOU'), pg_temp.cash(), 4000, null, 4000)$$, 'TOSSOU paie la NFS seule');
select is((pg_temp.inv('TOSSOU')).total_amount, 4000, 'facture sans la glycémie');
reset role;
select throws_like($$insert into public.payment_allocations (organization_id, facility_id, invoice_id, payment_id, amount)
                     select organization_id, facility_id, id, gen_random_uuid(), 5500 from public.invoices where id = (pg_temp.inv('ADJOVI')).id$$,
                   'Un examen de cette facture n''a pas été réalisé%', 'ancienne facture à refaire');

-- L'ancienne facture ne reçoit plus de dispense ; on la refuse, on annule, on refacture la NFS seule.
set local role authenticated;
select pg_temp.login('1009');
select throws_like($$select public.decide_invoice_waiver(pg_temp.wid('ADJOVI'), true, 5500, 'Accordé')$$,
                   'Un examen de cette facture n''a pas été réalisé%', 'dispense refusée d''office sur une facture dépassée');
select lives_ok($$select public.decide_invoice_waiver(pg_temp.wid('ADJOVI'), false, null, 'Facture à refaire')$$,
                'le responsable peut refuser la dispense');
select lives_ok($$select public.cancel_invoice((pg_temp.inv('ADJOVI')).id, 'Glycémie non réalisée')$$, 'et annuler la facture');
select pg_temp.login('1004');
select is((select b.items #>> '{0,name}' from public.lab_orders_to_bill(pg_temp.fac()) b where b.patient_id = pg_temp.pid('ADJOVI')),
          'Numération formule sanguine (NFS)', 'la demande revient à la caisse avec la NFS seule');
select throws_ok($$select public.bill_lab_order(pg_temp.oid('ADJOVI'), pg_temp.cash(), 5500, null, 5500)$$, '40001', null,
                 'ancien total refusé');
select lives_ok($$select public.bill_lab_order(pg_temp.oid('ADJOVI'), pg_temp.cash(), 4000, null, 4000)$$, 'ADJOVI paie la NFS seule');

-- Radiologie : même garde sur la dispense.
select pg_temp.login('1005');
select lives_ok($$select public.request_imaging_order(pg_temp.pid('TOSSOU'), pg_temp.fac(),
                    (select jsonb_agg(jsonb_build_object('exam_id', e.id)) from (select id from public.imaging_exams
                       where not requires_side and is_active order by code limit 2) e), 'Toux')$$, 'demande de radiologie de deux examens');
select pg_temp.login('1004');
select lives_ok($$select public.request_imaging_order_waiver(pg_temp.rad(), 'INDIGENT', 'Sans ressources', pg_temp.rad_total())$$,
                'dispense demandée');
select pg_temp.login('1019');
select lives_ok($$select public.mark_imaging_item_not_done(pg_temp.rad_item(), (select updated_at from public.imaging_order_items where id = pg_temp.rad_item()), 'Appareil en panne')$$, 'un examen non réalisé');
select pg_temp.login('1009');
select throws_like($$select public.decide_invoice_waiver(pg_temp.rad_waiver(), true, 1000, 'Accordé')$$,
                   'Un examen de cette facture n''a pas été réalisé%', 'dispense impossible sur la facture dépassée');
select lives_ok($$select public.decide_invoice_waiver(pg_temp.rad_waiver(), false, null, 'Facture à refaire')$$, 'refus possible');

select * from finish();
rollback;
