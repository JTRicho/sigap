-- Achats : lectures des commandes et des livraisons pour les écrans (suivi, budget, réceptions récentes).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(48);

-- 2 accueil · 4 caissier · 5 médecin · 9 DF · 11 comptable · 12 directeur · 15 pharmacien · 16 infirmier · 20 acheteur
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.uid(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.sup(p_like text) returns uuid language sql security definer as $$
  select id from public.pharmacy_suppliers where name like p_like || '%'
$$;
create function pg_temp.prod(p_code text) returns uuid language sql security definer as $$
  select id from public.pharmacy_products where code = p_code
$$;
-- Lignes lues sans RLS, par la raison de la demande.
create function pg_temp.da(p_reason text) returns public.purchase_requests language sql security definer as $$
  select r.* from public.purchase_requests r where r.reason = p_reason
$$;
create function pg_temp.dai(p_reason text, p_n int default 1) returns uuid language sql security definer as $$
  select i.id from public.purchase_request_items i join public.purchase_requests r on r.id = i.purchase_request_id
  where r.reason = p_reason and i.line_number = p_n
$$;
create function pg_temp.bc(p_notes text) returns public.purchase_orders language sql security definer as $$
  select o.* from public.purchase_orders o where o.notes = p_notes
$$;
create function pg_temp.bci(p_notes text, p_n int default 1) returns uuid language sql security definer as $$
  select i.id from public.purchase_order_items i join public.purchase_orders o on o.id = i.purchase_order_id
  where o.notes = p_notes and i.line_number = p_n
$$;
-- Prix saisis par la responsable des achats, le même pour chaque ligne ; rend la main à p_n.
create function pg_temp.price(p_n int, p_reason text, p_price int) returns text language plpgsql as $$
declare v_status text;
begin
  perform pg_temp.login(20);
  v_status := (public.price_purchase_request((pg_temp.da(p_reason)).id,
    (select jsonb_agg(jsonb_build_object('item_id', i.id, 'estimated_unit_price', p_price)) from public.purchase_request_items i
     where i.purchase_request_id = (pg_temp.da(p_reason)).id), (pg_temp.da(p_reason)).updated_at)).status;
  perform pg_temp.login(p_n);
  return v_status;
end;
$$;
create function pg_temp.ask(p_n int, p_reason text, p_qty int, p_price int) returns void language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  perform public.submit_purchase_request(pg_temp.fac(), 'GENERAL', p_reason,
    jsonb_build_array(jsonb_build_object('description', 'Article ' || p_reason, 'quantity', p_qty)));
  perform pg_temp.price(p_n, p_reason, p_price);
end;
$$;
-- Avis de la version lue : 9 directeur financier, 13 médecin-chef (20 : acheteur, dans les essais de cumul).
create function pg_temp.advise(p_n int, p_reason text, p_opinion text default 'FAVORABLE', p_why text default 'Avis du test')
returns text language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  perform public.advise_purchase_request((pg_temp.da(p_reason)).id, p_opinion, p_why,
    case when (pg_temp.da(p_reason)).medical then (pg_temp.da(p_reason)).content_round else (pg_temp.da(p_reason)).round end);
  return (pg_temp.da(p_reason)).status;
end;
$$;
create function pg_temp.decide(p_n int, p_reason text, p_decision text default 'APPROVED', p_why text default null)
returns text language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  return (public.decide_purchase_request((pg_temp.da(p_reason)).id, p_decision, p_why, (pg_temp.da(p_reason)).updated_at)).status;
end;
$$;
-- Avis favorable puis accord du directeur.
create function pg_temp.pass(p_reason text) returns text language plpgsql as $$
begin
  perform pg_temp.advise(case when (pg_temp.da(p_reason)).medical then 13 else 9 end, p_reason);
  return pg_temp.decide(12, p_reason);
end;
$$;
-- Signature du directeur financier ; rend la main à qui l'avait.
create function pg_temp.sign(p_notes text, p_n int default 9, p_decision text default 'SIGNED', p_why text default null)
returns text language plpgsql as $$
declare v_me text := current_setting('request.jwt.claims', true); v_status text;
begin
  perform pg_temp.login(p_n);
  v_status := (public.sign_purchase_order((pg_temp.bc(p_notes)).id, p_decision, p_why, (pg_temp.bc(p_notes)).updated_at)).status;
  perform set_config('request.jwt.claims', v_me, true);
  return v_status;
end;
$$;
-- Commande, signée si elle tient dans le montant approuvé.
create function pg_temp.buy(p_reason text, p_notes text, p_qty int, p_price int, p_sup text default 'Papeterie',
                            p_why text default null, p_rate numeric default 0, p_total bigint default null)
returns text language plpgsql as $$
declare v_status text;
begin
  v_status := (public.create_purchase_order((pg_temp.da(p_reason)).id, pg_temp.sup(p_sup),
    jsonb_build_array(jsonb_build_object('request_item_id', pg_temp.dai(p_reason), 'quantity', p_qty, 'unit_price', p_price,
                                         'tax_rate', p_rate)),
    coalesce(p_total, p_qty::bigint * p_price + round(p_qty::numeric * p_price * p_rate / 100)::bigint), null, p_why, p_notes)).status;
  return case when v_status = 'TO_SIGN' then pg_temp.sign(p_notes) else v_status end;
end;
$$;
create function pg_temp.get(p_notes text, p_qty int, p_rejected int default 0, p_why text default null, p_n int default 22)
returns public.purchase_receipts language plpgsql as $$
declare v_me text := current_setting('request.jwt.claims', true); v_id uuid; v_row public.purchase_receipts;
begin
  -- Le magasinier note la livraison ; rend la main à qui l'avait.
  perform pg_temp.login(p_n);
  select x.receipt_id into v_id from public.receive_store_order((pg_temp.bc(p_notes)).id,
    jsonb_build_array(jsonb_build_object('order_item_id', pg_temp.bci(p_notes), 'packs', p_qty,
                                         'quantity_rejected', p_rejected, 'reject_reason', p_why))) x;
  select r.* into v_row from public.purchase_receipts r where r.id = v_id;
  perform set_config('request.jwt.claims', v_me, true);
  return v_row;
end;
$$;
create function pg_temp.follow(p_notes text) returns text language sql as $$
  select array_to_string(f.missing, '+') || '|' || f.can_decide || '|' || f.can_sign || '|' || f.delivery || '|' || f.correctable
  from public.purchase_order_follow_up(array[(pg_temp.bc(p_notes)).id]) f
$$;
create function pg_temp.decide_order(p_n int, p_notes text, p_decision text default 'APPROVED') returns text language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  return (public.decide_purchase_order((pg_temp.bc(p_notes)).id, p_decision, 'Motif', (pg_temp.bc(p_notes)).updated_at)).status;
end;
$$;

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

set local role authenticated;

-- ---------------------------------------------------------------- suivi : dépassement
select pg_temp.ask(2, 'bancs', 10, 40000);
select pg_temp.pass('bancs');
select pg_temp.login(20);
select is((select committed_amount || '/' || authorized_amount from purchase_request_budget((pg_temp.da('bancs')).id)), '0/440000',
          'budget : rien commandé, montant validé et tolérance');
select is(pg_temp.buy('bancs', 'BC-A', 4, 40000), 'ISSUED', 'première commande');
select is(pg_temp.follow('BC-A'), '|false|false|NONE|false', 'commande passée : rien à décider, rien reçu');
select is(pg_temp.buy('bancs', 'BC-B', 6, 60000, p_why => 'Seul disponible'), 'TO_APPROVE', 'la suite dépasse');
select is((select committed_amount::int from purchase_request_budget((pg_temp.da('bancs')).id)), 520000, 'les deux comptent');
select is(pg_temp.follow('BC-B'), 'DIRECTION|false|false|NONE|false', 'accord du directeur attendu, l''acheteur ne décide pas');
select pg_temp.login(9);
select is(pg_temp.follow('BC-B'), 'DIRECTION|false|false|NONE|false', 'le directeur financier ne signe pas encore');
select throws_ok($$select pg_temp.decide_order(9, 'BC-B')$$, '42501', null, 'ni n''accepte le dépassement');
select pg_temp.login(2);
select is(pg_temp.follow('BC-B'), 'DIRECTION|false|false|NONE|false', 'le demandeur suit sa commande sans décider');
select pg_temp.login(11);
select is(pg_temp.follow('BC-B'), 'DIRECTION|false|false|NONE|false', 'le comptable lit');
select pg_temp.login(12);
select is(pg_temp.follow('BC-B'), 'DIRECTION|true|false|NONE|false', 'au directeur');
select is(pg_temp.decide_order(12, 'BC-B'), 'TO_SIGN', 'dépassement accepté : à signer');
select is(pg_temp.follow('BC-B'), '|false|false|NONE|false', 'le directeur ne signe pas');
select pg_temp.login(9);
select is(pg_temp.follow('BC-B'), '|false|true|NONE|false', 'le directeur financier signe');
select is((select count(*)::int from purchase_open_orders(pg_temp.fac()) x where x = (pg_temp.bc('BC-B')).id), 1, 'à signer : commande en cours');
select pg_temp.sign('BC-B');
select is(pg_temp.follow('BC-B'), '|false|false|NONE|false', 'signée : plus rien à décider');
select is((select authorized_amount::int from purchase_request_budget((pg_temp.da('bancs')).id)), 520000, 'le dépassement accepté devient le plafond');
select pg_temp.login(5);
select is((select count(*)::int from purchase_order_follow_up(array[(pg_temp.bc('BC-B')).id])), 0, 'un médecin étranger à la demande ne voit rien');
select pg_temp.login(4);
select is((select count(*)::int from purchase_order_follow_up(array[(pg_temp.bc('BC-B')).id])), 0, 'un caissier non plus');

-- ---------------------------------------------------------------- suivi : demande du directeur
select pg_temp.ask(12, 'fauteuil', 1, 100000);
select pg_temp.pass('fauteuil');
select pg_temp.login(20);
select is(pg_temp.buy('fauteuil', 'BC-D', 1, 200000), 'TO_APPROVE', 'dépassement sur la demande du directeur');
select pg_temp.login(12);
select is(pg_temp.follow('BC-D'), 'DIRECTION|true|false|NONE|false', 'son accord, même sur sa demande');
select pg_temp.login(20);
select pg_temp.ask(12, 'groupe', 1, 400000);
select pg_temp.pass('groupe');
select pg_temp.login(20);
select pg_temp.buy('groupe', 'BC-G', 1, 700000, p_why => 'Seul modèle');
select pg_temp.login(12);
select is(pg_temp.follow('BC-G'), 'DIRECTION|true|false|NONE|false', 'il donne l''accord de la direction');
select is(pg_temp.decide_order(12, 'BC-G'), 'TO_SIGN', 'la base dit pareil');

-- ---------------------------------------------------------------- budget : lecture
select pg_temp.login(2);
select throws_ok($$select * from purchase_request_budget((pg_temp.da('bancs')).id)$$, 'P0002', null, 'budget réservé à purchasing.view');

-- ---------------------------------------------------------------- réceptions récentes
select pg_temp.login(16);
select pg_temp.ask(16, 'lampes', 5, 1000);
select pg_temp.pass('lampes');
select pg_temp.login(20);
select pg_temp.buy('lampes', 'BC-L', 5, 1000);
select pg_temp.login(22);
select isnt((pg_temp.get('BC-L', 3, 1, 'Cassée')).id, null, 'le magasinier reçoit pour l''infirmier');
select is((select (lines -> 0 ->> 'description') || ' ' || (lines -> 0 ->> 'quantity_received') || '/' || (lines -> 0 ->> 'quantity_rejected') || ' ' || (lines -> 0 ->> 'reject_reason') || ' ' || can_cancel || ' ' || supplier_name
           from purchase_recent_receipts(pg_temp.fac(), null)), 'Article lampes 3/1 Cassée true Papeterie Démo (fictive)',
          'il relit ce qu''il a noté, sans prix');
select pg_temp.login(16);
select is(pg_temp.follow('BC-L'), '|false|false|PARTIAL|false', 'livrée en partie');
select is((select count(*)::int from purchase_recent_receipts(pg_temp.fac(), null) where not can_cancel), 1, 'le demandeur lit, le magasin corrige');
select pg_temp.login(5);
select is((select count(*)::int from purchase_recent_receipts(pg_temp.fac(), null)), 0, 'un autre demandeur ne voit rien');
select pg_temp.login(20);
select is((select count(*)::int from purchase_recent_receipts(pg_temp.fac(), null) where not can_cancel), 1, 'l''acheteur lit sans pouvoir annuler');
select is((select count(*)::int from purchase_recent_receipts(pg_temp.fac(), current_date + 1)), 0, 'date de début respectée');
select ok((select not (lines::text ~ 'price|cost|amount') from purchase_recent_receipts(pg_temp.fac(), null)), 'aucun prix dans les lignes');
reset role;
set local session_replication_role = replica;
update public.purchase_receipts set received_on = current_date - 40;
set local session_replication_role = origin;
set local role authenticated;
select is((select count(*)::int from purchase_recent_receipts(pg_temp.fac(), current_date - 1)), 1, 'une livraison antidatée mais notée récemment reste visible');
select pg_temp.login(4);
select throws_ok($$select * from purchase_recent_receipts(pg_temp.fac(), null)$$, '42501', null, 'un caissier n''y a pas accès');
select pg_temp.login(2);
select throws_ok($$select * from purchase_recent_receipts(gen_random_uuid(), null)$$, '42501', null, 'ni personne sur un autre établissement');

-- commande soldée puis réception annulée : à ressaisir
select pg_temp.login(20);
select is((end_purchase_order((pg_temp.bc('BC-L')).id, 'Reste abandonné')).status, 'CLOSED', 'soldée');
select is(pg_temp.follow('BC-L'), '|false|false|PARTIAL|false', 'soldée : pas de correction');
select pg_temp.login(22);
select cancel_purchase_receipt((select receipt_id from purchase_recent_receipts(pg_temp.fac(), null)), 'Erreur');
select is((select cancel_reason || can_cancel from purchase_recent_receipts(pg_temp.fac(), null)), 'Erreurfalse', 'annulée, ne s''annule plus');
select pg_temp.login(16);
select is(pg_temp.follow('BC-L'), '|false|false|NONE|true', 'la bonne quantité peut se ressaisir');

-- ---------------------------------------------------------------- commandes en cours
select pg_temp.login(20);
select is((select count(*)::int from purchase_open_orders(pg_temp.fac())), 5, 'à valider, à livrer ou à ressaisir');
select is((select count(*)::int from purchase_open_orders(pg_temp.fac(), 'HEALTH')), 0, 'par nature d''achat');
select pg_temp.login(16);
select is((select array_agg(x) from purchase_open_orders(pg_temp.fac()) x), array[(pg_temp.bc('BC-L')).id], 'un demandeur : les siennes');
select pg_temp.get('BC-L', 5);
select is((select count(*)::int from purchase_open_orders(pg_temp.fac())), 0, 'entièrement reçue : plus rien à attendre');
select is(pg_temp.follow('BC-L'), '|false|false|COMPLETE|false', 'reçue');
select pg_temp.login(4);
select is((select count(*)::int from purchase_open_orders(pg_temp.fac())), 0, 'un caissier ne voit rien');
select pg_temp.login(20);
select is((select count(*)::int from purchase_open_orders(gen_random_uuid())), 0, 'ni personne sur un autre établissement');

-- ---------------------------------------------------------------- limites
select throws_ok($$select * from purchase_order_follow_up(array_fill(gen_random_uuid(), array[501]))$$, '22023', null, '500 commandes au plus');
reset role;
select ok(not has_function_privilege('anon', 'public.purchase_order_follow_up(uuid[])', 'execute')
          and not has_function_privilege('anon', 'public.purchase_request_budget(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.purchase_recent_receipts(uuid,date)', 'execute')
          and not has_function_privilege('anon', 'public.purchase_open_orders(uuid,text)', 'execute'), 'rien pour un visiteur non connecté');

select * from finish();
rollback;
