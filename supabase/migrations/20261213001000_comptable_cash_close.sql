-- =============================================================================
-- Clôture de la caisse d'un caissier absent : le COMPTABLE (décision du 13/12/2026)
-- « Le directeur financier ne doit pas clôturer une caisse lui-même. En dehors du
-- caissier, le comptable peut faire la clôture de la caisse. »
-- Le directeur financier valide ensuite cette clôture (séparation des tâches).
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('cash.force_close', 'cash', 'force_close', 'Clôturer la session d''un caissier absent (comptage du tiroir, motif)');

-- Le comptable devient un rôle actif : il voit les sessions, les encaissements et les factures,
-- et clôture la session d'un caissier absent. Il n'encaisse pas, n'annule pas, ne valide pas.
update public.roles set is_active = true,
  description = 'Comptabilité ; clôture la caisse d''un caissier absent (jamais validée par lui)'
where code = 'COMPTABLE';

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join lateral unnest(array[
  'patient.view', 'billing.view', 'payment.view', 'cash.force_close'
]) as perm(code)
join public.permissions p on p.code = perm.code
where r.code = 'COMPTABLE';

comment on table public.roles is 'Référentiel des rôles (19 rôles, 11 actifs au MVP).';

-- Le comptable voit les sessions de l'établissement (pour trouver celle du caissier absent).
drop policy cash_sessions_select on public.cash_sessions;
create policy cash_sessions_select on public.cash_sessions
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (cashier_id = (select auth.uid())
              or app.has_permission('cash.validate_session', facility_id)
              or app.has_permission('cash.force_close', facility_id)
              or app.has_permission('report.view', facility_id)));

-- -----------------------------------------------------------------------------
-- force_close_cash_session (redéfinie) : réservée à cash.force_close (le comptable).
-- Le directeur financier, qui valide, ne clôture plus lui-même.
-- -----------------------------------------------------------------------------
create or replace function public.force_close_cash_session(p_session_id uuid, p_counted_cash integer, p_reason text)
returns public.cash_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
  v_reason  text;
begin
  select s.* into v_session from public.cash_sessions s
  where s.id = p_session_id and s.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette session de caisse est introuvable.' using errcode = 'P0002';
  end if;
  if v_session.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('cash.force_close', v_session.facility_id) then
    raise exception 'Vous n''avez pas le droit de clôturer la session d''un caissier.' using errcode = '42501';
  end if;
  if v_session.cashier_id = auth.uid() then
    raise exception 'Clôturez votre propre session depuis l''écran de caisse.' using errcode = '42501';
  end if;
  -- Celui qui valide les clôtures ne clôture jamais lui-même, même s'il cumule les rôles.
  if app.has_permission('cash.validate_session', v_session.facility_id) then
    raise exception 'Le directeur financier ne clôture pas une caisse lui-même : demandez au comptable.' using errcode = '42501';
  end if;
  if app.clean_text(p_reason) is null then
    raise exception 'Indiquez le motif de la clôture.' using errcode = '22023';
  end if;
  v_reason := app.require_reason(p_reason);
  if p_counted_cash is null or p_counted_cash not between 0 and 1000000000 then
    raise exception 'Indiquez le montant des espèces comptées.' using errcode = '22023';
  end if;
  select s.* into v_session from public.cash_sessions s where s.id = p_session_id for update;
  if v_session.status <> 'OPEN' then
    raise exception 'Cette session est déjà clôturée.' using errcode = '22023';
  end if;

  update public.cash_sessions
  set status = 'CLOSED', closed_at = now(), closed_by = auth.uid(), counted_cash = p_counted_cash,
      expected_cash = app.cash_session_expected_cash(p_session_id),
      closing_notes = 'Clôturée à la place du caissier : ' || v_reason
  where id = p_session_id
  returning * into v_session;

  perform app.emit_event('cash_session.closed', 'cash_session', v_session.id, v_session.facility_id,
                         jsonb_build_object('forced', true));
  return v_session;
end;
$$;
comment on function public.force_close_cash_session is 'Clôture la session d''un caissier absent (cash.force_close, le comptable), motif obligatoire.';
