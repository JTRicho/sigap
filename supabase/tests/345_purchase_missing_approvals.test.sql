-- Achats : accords encore attendus, lus par les écrans (purchase_missing_approvals).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.uid(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
-- Lignes lues sans RLS, par la raison de la demande.
create function pg_temp.da(p_reason text) returns public.purchase_requests language sql security definer as $$
  select r.* from public.purchase_requests r where r.reason = p_reason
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
create function pg_temp.decide(p_n int, p_reason text, p_decision text default 'APPROVED', p_why text default null)
returns text language plpgsql as $$
begin
  perform pg_temp.login(p_n);
  return (public.decide_purchase_request((pg_temp.da(p_reason)).id, p_decision, p_why, (pg_temp.da(p_reason)).updated_at)).status;
end;
$$;
create function pg_temp.miss(p_reason text) returns text language sql as $$
  select m.requested_by_direction || ' ' || array_to_string(m.missing, ',')
  from public.purchase_missing_approvals(array[(pg_temp.da(p_reason)).id]) m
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

select pg_temp.ask(2, 'petite', 1, 100000);
select pg_temp.ask(2, 'grosse', 1, 500000);
select pg_temp.ask(12, 'directeur petite', 1, 100000);
select pg_temp.ask(12, 'directeur grosse', 1, 900000);

select pg_temp.login(9);
select is(pg_temp.miss('petite'), 'false FINANCE,DIRECTION', 'sous le seuil : l''un ou l''autre');
select is(pg_temp.miss('grosse'), 'false FINANCE,DIRECTION', 'au seuil : les deux');
select is(pg_temp.miss('directeur petite'), 'true FINANCE', 'demande du directeur : les finances seulement');
select is(pg_temp.miss('directeur grosse'), 'true FINANCE,DIRECTION', 'au seuil : il accepte aussi le montant fixé par les achats');
select is((select count(*)::int from purchase_missing_approvals(array[(pg_temp.da('petite')).id, (pg_temp.da('grosse')).id])), 2,
          'plusieurs demandes à la fois');
select is((select count(*)::int from purchase_missing_approvals(array[]::uuid[])), 0, 'aucune demande : rien');
select is((select count(*)::int from purchase_missing_approvals(null)), 0, 'liste absente : rien');

select is(pg_temp.decide(9, 'grosse'), 'SUBMITTED', 'premier des deux accords');
select is(pg_temp.miss('grosse'), 'false DIRECTION', 'reste la direction');
select is(pg_temp.decide(12, 'grosse'), 'APPROVED', 'second accord');
select is(pg_temp.miss('grosse'), 'false ', 'validée : plus rien');
select is(pg_temp.decide(9, 'directeur grosse'), 'SUBMITTED', 'les finances ne suffisent pas');
select is(pg_temp.decide(12, 'directeur grosse'), 'APPROVED', 'le directeur accepte le montant');

select pg_temp.login(2);
select is(pg_temp.miss('petite'), 'false FINANCE,DIRECTION', 'le demandeur lit sa demande');
select is(pg_temp.miss('directeur petite'), null, 'pas celle d''un autre');
select throws_ok($$select * from purchase_missing_approvals(array(select gen_random_uuid() from generate_series(1, 501)))$$,
                 '22023', null, 'lecture limitée');
set local role anon;
select throws_ok($$select * from purchase_missing_approvals(array[]::uuid[])$$, '42501', null, 'refusé sans connexion');

select * from finish();
rollback;
