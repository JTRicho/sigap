-- =============================================================================
-- Rôle GYNECOLOGUE (décision du 13/12/2026)
-- Les consultations prénatales sont faites par la sage-femme et/ou un gynécologue.
-- Le gynécologue suit les grossesses et les accouchements et peut demander une
-- intervention au bloc ; la césarienne elle-même reste opérée par le CHIRURGIEN.
-- =============================================================================
insert into public.roles (code, name, description, is_active) values
  ('GYNECOLOGUE', 'Gynécologue', 'Suivi de grossesse, consultations prénatales, accouchement', true);

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join lateral unnest(array[
  'patient.view', 'appointment.view', 'queue.view', 'queue.call', 'vitals.view', 'vitals.create',
  'consultation.view', 'consultation.create', 'consultation.sign',
  'maternity.view', 'maternity.follow_pregnancy', 'maternity.record_delivery',
  'surgery.view', 'surgery.request'
]) as perm(code)
join public.permissions p on p.code = perm.code
where r.code = 'GYNECOLOGUE';

comment on table public.roles is 'Référentiel des rôles (19 rôles, 10 actifs au MVP).';
