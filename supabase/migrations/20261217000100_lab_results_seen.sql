-- « J'ai vu les résultats » : le médecin confirme ce qu'il a VU.
-- Il envoie l'état des examens rendus affiché à l'écran (id, statut, version). Si le laboratoire a
-- validé, corrigé ou noté « non réalisé » un examen entre-temps, la demande est refusée (40001) :
-- le médecin recharge et relit avant de confirmer. Chaque « vu » laisse une trace (événement).

drop function public.mark_lab_results_seen(uuid);

create function public.mark_lab_results_seen(p_order_id uuid, p_seen jsonb)
returns public.lab_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.lab_orders;
  v_current jsonb;
  v_given jsonb;
begin
  v_row := app.lock_lab_order(p_order_id, 'lab.request', 'Vous n''avez pas le droit de marquer ces résultats comme vus.');
  if v_row.status not in ('PARTIAL', 'COMPLETED') then
    raise exception 'Aucun résultat validé pour cette demande.' using errcode = '22023';
  end if;
  if p_seen is null or jsonb_typeof(p_seen) <> 'array' then
    raise exception 'Indiquez les résultats lus.' using errcode = '22023';
  end if;

  -- Les examens sont verrouillés avec la demande (app.lock_lab_order) : l'état lu ici est stable.
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status, 'version', i.version) order by i.id), '[]')
    into v_current
    from public.lab_order_items i
   where i.lab_order_id = v_row.id and i.status in ('VALIDATED', 'NOT_DONE');
  select coalesce(jsonb_agg(jsonb_build_object('id', (e ->> 'id')::uuid, 'status', e ->> 'status',
                                               'version', (e ->> 'version')::int) order by (e ->> 'id')::uuid), '[]')
    into v_given
    from jsonb_array_elements(p_seen) e;
  if v_current <> v_given then
    raise exception 'Le laboratoire a rendu ou corrigé des résultats entre-temps : relisez la demande.' using errcode = '40001';
  end if;

  if v_row.results_seen_at is null then
    update public.lab_orders set results_seen_at = now(), results_seen_by = auth.uid()
    where id = v_row.id returning * into v_row;
    perform app.emit_event('lab.results_seen', 'lab_order', v_row.id, v_row.facility_id,
                           jsonb_build_object('items', v_current));
  end if;
  return v_row;
end;
$$;
comment on function public.mark_lab_results_seen(uuid, jsonb) is
  'Marque les résultats d''une demande comme vus (lab.request), à condition qu''ils n''aient pas changé depuis la lecture (40001).';

revoke all on function public.mark_lab_results_seen(uuid, jsonb) from public, anon;
grant execute on function public.mark_lab_results_seen(uuid, jsonb) to authenticated, service_role;
