-- Registre n°102 : prix des articles par les Finances, encaissement des articles d'une demande
-- faite pour un patient (facture à part, une ligne par article), remise après paiement, facture
-- annulée qui rend les articles « à encaisser ».
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(28);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.prod(p_code text) returns public.pharmacy_products language sql security definer as $$
  select * from public.pharmacy_products where code = p_code
$$;
create function pg_temp.svc(p_code text) returns uuid language sql security definer as $$
  select id from public.services where code = p_code and facility_id = '00000000-0000-4000-8000-000000000101'
$$;
create function pg_temp.req() returns public.pharmacy_requests language sql security definer as $$
  select * from public.pharmacy_requests where request_id = 'c0000000-0000-4000-8000-000000000480'
$$;
create function pg_temp.item(p_code text) returns uuid language sql security definer as $$
  select i.id from public.pharmacy_request_items i where i.request_id = (pg_temp.req()).id and i.product_id = (pg_temp.prod(p_code)).id
$$;
create function pg_temp.mid(p_code text) returns uuid language sql security definer as $$
  select id from public.payment_methods where code = p_code
$$;
create function pg_temp.register() returns uuid language sql security definer as $$
  select id from public.cash_registers where code = 'CAISSE-1'
$$;
create function pg_temp.inv() returns public.invoices language sql security definer as $$
  select i.* from public.invoices i where i.request_id = 'c0000000-0000-4000-8000-000000000481'
$$;
create function pg_temp.serve(p_code text, p_qty int) returns void language sql as $$
  select null::void from public.serve_pharmacy_request((pg_temp.req()).id,
    jsonb_build_array(jsonb_build_object('item_id', pg_temp.item(p_code), 'quantity', p_qty)),
    '00000000-0000-4000-8000-000000001016')
$$;
do $$
begin
  execute (select string_agg(format('grant execute on function %s to authenticated', p.oid::regprocedure), ';')
           from pg_proc p where p.pronamespace = pg_my_temp_schema());
end;
$$;

-- L'infirmière demande paracétamol et amoxicilline pour ADJOVI ; le pharmacien valide.
set local role authenticated;
select pg_temp.login(16);
select lives_ok($$select public.submit_pharmacy_request(pg_temp.fac(), pg_temp.svc('CONS'), 'Soins de la plaie',
  jsonb_build_array(jsonb_build_object('product_id', (pg_temp.prod('PARA-500')).id, 'quantity', 10),
                    jsonb_build_object('product_id', (pg_temp.prod('AMOX-500')).id, 'quantity', 5)),
  'NORMAL', (select id from public.patients where last_name = 'ADJOVI'), p_request_id => 'c0000000-0000-4000-8000-000000000480')$$,
  'demande pour le patient');
select pg_temp.login(15);
select lives_ok($$select public.review_pharmacy_request((pg_temp.req()).id, 'APPROVE', (pg_temp.req()).updated_at,
                    jsonb_build_array(jsonb_build_object('item_id', pg_temp.item('PARA-500'), 'quantity', 10),
                                      jsonb_build_object('item_id', pg_temp.item('AMOX-500'), 'quantity', 5)))$$,
                'le pharmacien valide');

-- Prix ---------------------------------------------------------------------------------------
select pg_temp.login(4);
select throws_ok($$select public.set_pharmacy_product_price((pg_temp.prod('PARA-500')).id, 50)$$, '42501', null,
                 'le caissier ne fixe pas les prix');
select pg_temp.login(9);
select is((public.set_pharmacy_product_price((pg_temp.prod('PARA-500')).id, 50, 40)).code::text, 'ART-PARA-500',
          'les Finances fixent le prix : acte ART-…');
select is((select category::text from public.service_catalog where code = 'ART-PARA-500'), 'SUPPLIES', 'catégorie Articles de soins');
select throws_ok($$select public.set_pharmacy_product_price((pg_temp.prod('PARA-500')).id, 60, null, now() - interval '1 day')$$,
                 '40001', null, 'prix changé entre-temps : refusé');
select is((select count(*)::int from public.pharmacy_product_prices() where service_id is not null), 1, 'un seul produit a un prix');

-- Caisse -------------------------------------------------------------------------------------
select pg_temp.login(4);
select lives_ok($$select public.open_cash_session(pg_temp.register(), 10000)$$, 'session de caisse ouverte');
select throws_ok($$select public.create_invoice_and_pay((select id from public.patients where last_name = 'ADJOVI'), pg_temp.fac(),
      jsonb_build_array(jsonb_build_object('service_id', (select id from public.service_catalog where code = 'ART-PARA-500'))),
      pg_temp.mid('CASH'), null, 100)$$,
  '22023', 'Un article de soins se facture depuis la demande à la pharmacie (liste « Articles de soins à encaisser »).',
  'un article ne se facture pas à la main');
select results_eq($$select priced_total, unpriced_count, item_count from public.care_supplies_to_bill(pg_temp.fac())$$,
                  $$values (500, 1, 2)$$, 'à encaisser : 10 × 50 F, l''amoxicilline sans prix');

-- Remise avant paiement.
select pg_temp.login(15);
select throws_like($$select pg_temp.serve('PARA-500', 10)$$, 'Paracétamol 500 mg : 0 sur 10 payés. Envoyez le patient à la caisse%',
                   'un article chiffré ne se remet pas avant paiement');
select lives_ok($$select pg_temp.serve('AMOX-500', 5)$$, 'un article sans prix se remet');

select pg_temp.login(4);
select lives_ok($$select public.bill_care_supplies((pg_temp.req()).id, pg_temp.mid('CASH'), 500, null, 500,
                                                   'c0000000-0000-4000-8000-000000000481')$$, 'le caissier encaisse');
select is((public.bill_care_supplies((pg_temp.req()).id, pg_temp.mid('CASH'), 500, null, 500,
                                     'c0000000-0000-4000-8000-000000000481') ->> 'invoice_id')::uuid,
          (pg_temp.inv()).id, 'double clic : même facture');
select is((pg_temp.inv()).status::text, 'PAID', 'facture payée');
select is((select count(*)::int from public.invoice_items where invoice_id = (pg_temp.inv()).id), 1, 'une ligne par article chiffré');
select is_empty($$select 1 from public.care_supplies_to_bill(pg_temp.fac())$$, 'plus rien à encaisser');
select throws_ok($$select public.bill_care_supplies((pg_temp.req()).id, pg_temp.mid('CASH'), 500)$$, '22023',
                 'Aucun article chiffré à encaisser sur cette demande.', 'pas de deuxième facture');
-- Un identifiant d'encaissement déjà servi pour une autre facture ne marque pas les articles payés.
select lives_ok($$select public.create_invoice_and_pay((select id from public.patients where last_name = 'ADJOVI'), pg_temp.fac(),
      jsonb_build_array(jsonb_build_object('service_id', (select id from public.service_catalog where code = 'IN-INJ'))),
      pg_temp.mid('CASH'), null, 1000, p_request_id => 'c0000000-0000-4000-8000-0000000004ff')$$, 'autre facture');
select throws_ok($$select public.bill_care_supplies((pg_temp.req()).id, pg_temp.mid('CASH'), null, null, null,
                                                   'c0000000-0000-4000-8000-0000000004ff')$$, '22023',
                 'Cet encaissement a déjà servi pour une autre facture. Rechargez la page.', 'identifiant d''une autre facture : refusé');

select pg_temp.login(15);
select lives_ok($$select pg_temp.serve('PARA-500', 10)$$, 'payé : le pharmacien remet');
reset role;
select throws_like($$update public.pharmacy_requests set status = 'CANCELLED', closed_by = '00000000-0000-4000-8000-000000001016',
                   closed_at = now(), close_reason = 'Erreur' where id = (pg_temp.req()).id$$,
                   '%payés mais pas remis%', 'payée mais pas tout remis : pas d''annulation avant le remboursement');
select lives_ok($$update public.pharmacy_requests set status = 'CLOSED', closed_by = '00000000-0000-4000-8000-000000001015',
                closed_at = now(), close_reason = 'Reste non remis' where id = (pg_temp.req()).id$$,
                'tout le payé est remis : la demande peut être close');
set local role authenticated;

-- Facture annulée : les articles redeviennent à encaisser.
select pg_temp.login(9);
select lives_ok($$select public.cancel_invoice((pg_temp.inv()).id, 'Erreur de patient')$$, 'le directeur financier annule');
select pg_temp.login(4);
select results_eq($$select priced_total from public.care_supplies_to_bill(pg_temp.fac())$$, $$values (500)$$,
                  'facture annulée : de nouveau à encaisser');

-- En base.
reset role;
select throws_ok($$update public.service_catalog set category = 'OTHER' where code = 'ART-PARA-500'$$, '22023', null,
                 'l''acte d''un produit reste « Articles de soins »');
select throws_ok($$update public.pharmacy_products set service_catalog_id = null where code = 'PARA-500'$$, '22023', null,
                 'le lien produit → prix ne change que par les Finances');
select ok(not has_function_privilege('anon', 'public.bill_care_supplies(uuid, uuid, integer, text, integer, uuid, integer)', 'execute'),
          'pas d''accès anonyme');

select * from finish();
rollback;
