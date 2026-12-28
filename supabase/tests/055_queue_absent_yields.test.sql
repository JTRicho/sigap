-- File d'attente : un patient absent, même URGENT, laisse passer le suivant (file du médecin).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(27);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.qid() returns uuid language sql security definer as $$
  select id from public.queues where code = 'CONSULTATION' and facility_id = '00000000-0000-4000-8000-000000000101'
$$;
-- Appelle le suivant et renvoie son nom.
create function pg_temp.suivant() returns text language sql as $$
  select p.last_name::text from public.call_next_ticket(pg_temp.qid()) t join public.patients p on p.id = t.patient_id
$$;
-- Remet en attente le patient appelé par l'utilisateur connecté.
create function pg_temp.absent() returns void language sql as $$
  select public.requeue_ticket(t.id) from public.queue_tickets t
  where t.queue_id = pg_temp.qid() and t.status in ('CALLED', 'IN_SERVICE') and t.called_by = auth.uid()
$$;
create function pg_temp.tableau() returns text language sql as $$
  select string_agg(last_name, ',' order by n)
  from (select last_name, row_number() over () n from public.queue_board('00000000-0000-4000-8000-000000000101')
        where queue_id = pg_temp.qid() and status = 'WAITING') b
$$;
-- Un patient arrive dans la file du médecin (p_minutes : depuis combien de temps il attend).
create function pg_temp.arrive(p_name text, p_priority text, p_minutes int) returns void
language plpgsql security definer as $$
declare
  v_encounter uuid;
begin
  insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number, priority)
  select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', p.id, current_date,
         500 + (select count(*) from public.encounters), p_priority
  from public.patients p where p.last_name = p_name
  returning id into v_encounter;
  insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority, enqueued_at)
  select e.organization_id, e.facility_id, e.id, e.patient_id, pg_temp.qid(), p_priority,
         clock_timestamp() - make_interval(mins => p_minutes)
  from public.encounters e where e.id = v_encounter;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.arrive('DOSSOU', 'NORMAL', 50);
select pg_temp.arrive('HOUNKPÈ', 'NORMAL', 40);
select pg_temp.arrive('KPADONOU', 'NORMAL', 30);
select pg_temp.arrive('AGOSSOU', 'URGENT', 20);
select pg_temp.arrive('TOSSOU', 'URGENT', 10);

set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001005');

select is(pg_temp.suivant(), 'AGOSSOU', 'la première urgence d''abord');
select pg_temp.absent();
select is(pg_temp.tableau(), 'TOSSOU,DOSSOU,HOUNKPÈ,KPADONOU,AGOSSOU', 'le tableau montre l''ordre d''appel');
select is(pg_temp.suivant(), 'TOSSOU', 'urgence absente : l''autre urgence passe avant les patients normaux');
select pg_temp.absent();
select is(pg_temp.suivant(), 'DOSSOU', 'deux urgences absentes ne bloquent pas la file');
select pg_temp.absent();
select is(pg_temp.suivant(), 'AGOSSOU', 'après un patient normal, même absent, l''urgence reprend la tête');
select pg_temp.absent();
select is(pg_temp.suivant(), 'TOSSOU', 'puis la seconde urgence');
select pg_temp.absent();
select is(pg_temp.suivant(), 'HOUNKPÈ', 'puis le patient normal suivant');

-- Plusieurs médecins : chacun garde la mémoire de ses propres remises en attente.
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is(pg_temp.suivant(), 'AGOSSOU', 'un autre médecin reçoit l''urgence dès que quelqu''un est passé');
select pg_temp.absent();
select is(pg_temp.suivant(), 'TOSSOU', 'puis l''autre urgence');
select pg_temp.absent();
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select public.start_ticket(t.id) from public.queue_tickets t
                  where t.queue_id = pg_temp.qid() and t.status = 'CALLED' and t.called_by = auth.uid()$$,
                'le patient normal est présent');
select lives_ok('select pg_temp.absent()', 'puis il s''éloigne un moment');
select isnt(pg_temp.suivant(), 'HOUNKPÈ', 'un patient en cours remis en attente ne revient pas aussitôt');

-- Deux patients seulement, dont un arrivé après l'absence.
reset role;
update public.queue_tickets set status = 'CANCELLED' where queue_id = pg_temp.qid() and status <> 'COMPLETED';
update public.encounters set status = 'CANCELLED', closed_at = now(), cancel_reason = 'Test' where status = 'OPEN';
select pg_temp.arrive('AGOSSOU', 'URGENT', 5);
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is(pg_temp.suivant(), 'AGOSSOU', 'seul dans la file');
select pg_temp.absent();
select is(pg_temp.suivant(), 'AGOSSOU', 'personne d''autre n''attend : le même patient est rappelé');
select pg_temp.absent();
select pg_temp.arrive('ADJOVI', 'NORMAL', 0);
select is(pg_temp.suivant(), 'ADJOVI', 'un patient arrivé après l''absence passe quand même');
select pg_temp.absent();
select is(pg_temp.suivant(), 'AGOSSOU', 'puis l''urgence reprend la tête');
select ok((select enqueued_at < requeued_at and no_show_count = 2
           from public.queue_tickets where status = 'CALLED' and queue_id = pg_temp.qid()),
          'l''heure d''arrivée réelle et le nombre d''absences sont gardés');

-- A remet une urgence en attente ; B l'appelle à son tour (absente), puis un patient normal annulé ensuite.
reset role;
update public.queue_tickets set status = 'CANCELLED' where queue_id = pg_temp.qid() and status <> 'COMPLETED';
update public.encounters set status = 'CANCELLED', closed_at = now(), cancel_reason = 'Test' where status = 'OPEN';
select pg_temp.arrive('AGOSSOU', 'URGENT', 5);
select pg_temp.arrive('DOSSOU', 'NORMAL', 50);
select pg_temp.arrive('HOUNKPÈ', 'NORMAL', 40);
select pg_temp.arrive('KPADONOU', 'NORMAL', 30);
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is(pg_temp.suivant(), 'AGOSSOU', 'A appelle l''urgence');
select pg_temp.absent();
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is(pg_temp.suivant(), 'DOSSOU', 'B reçoit le suivant');
select pg_temp.absent();
reset role;
update public.queue_tickets set status = 'CANCELLED' where status = 'WAITING' and patient_id = (select id from public.patients where last_name = 'DOSSOU');
set local role authenticated;
select is(pg_temp.suivant(), 'AGOSSOU', 'l''urgence ne cède qu''un tour, même si ce patient est ensuite annulé');
select pg_temp.absent();
select is(pg_temp.suivant(), 'HOUNKPÈ', 'B reçoit le suivant');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is(pg_temp.suivant(), 'KPADONOU', 'A n''a appelé personne depuis : l''urgence absente ne lui revient pas');

-- Une urgence présente (prise en charge) puis remise en attente reste en tête pour les collègues.
select pg_temp.absent();
select is(pg_temp.suivant(), 'AGOSSOU', 'A rappelle l''urgence');
select lives_ok($$select public.start_ticket(t.id) from public.queue_tickets t
                  where t.queue_id = pg_temp.qid() and t.status = 'CALLED' and t.called_by = auth.uid()$$, 'elle est présente');
select lives_ok('select pg_temp.absent()', 'A la remet en attente');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok('select pg_temp.absent()', 'B libère son patient');
select is(pg_temp.suivant(), 'AGOSSOU', 'B reçoit l''urgence en premier');

select * from finish();
rollback;
