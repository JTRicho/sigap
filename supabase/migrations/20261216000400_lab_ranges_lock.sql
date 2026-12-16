-- =============================================================================
-- Laboratoire : verrou de version sur les valeurs de référence
--
-- set_lab_reference_ranges remplace toutes les tranches d'un paramètre. Sans contrôle, deux
-- laborantins qui modifient le même paramètre s'écrasaient sans le savoir : on exige désormais
-- la version lue (updated_at du paramètre), comme pour les examens et les paramètres (40001).
-- Les messages parlent de « valeurs de référence » et de « seuils critiques », comme l'écran.
-- =============================================================================

drop function public.set_lab_reference_ranges(uuid, jsonb);

-- p_ranges : [{"sex": "M"|"F"|null, "age_min_days", "age_max_days", "low", "high",
-- "critical_low", "critical_high"}]. Deux tranches d'un même sexe ne se chevauchent pas.
create function public.set_lab_reference_ranges(
  p_parameter_id        uuid,
  p_ranges              jsonb,
  p_expected_updated_at timestamptz
)
returns setof public.lab_reference_ranges
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.check_lab_catalog_right();
  v_param public.lab_test_parameters;
  v_r     jsonb;
begin
  select pa.* into v_param from public.lab_test_parameters pa
  where pa.id = p_parameter_id and pa.organization_id = v_org for update;
  if not found then
    raise exception 'Ce paramètre est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_param.updated_at <> p_expected_updated_at then
    raise exception 'Ce paramètre a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_param.result_type <> 'NUMERIC' then
    raise exception 'Les valeurs de référence ne concernent qu''un paramètre numérique.' using errcode = '22023';
  end if;
  if p_ranges is null or jsonb_typeof(p_ranges) <> 'array' or jsonb_array_length(p_ranges) > 20 then
    raise exception 'Les valeurs de référence sont mal formées (20 tranches au plus).' using errcode = '22023';
  end if;
  delete from public.lab_reference_ranges r where r.parameter_id = p_parameter_id;
  begin
    for v_r in select * from jsonb_array_elements(p_ranges) loop
      insert into public.lab_reference_ranges (organization_id, parameter_id, sex, age_min_days, age_max_days,
                                               low, high, critical_low, critical_high)
      values (v_org, p_parameter_id, nullif(v_r ->> 'sex', ''), coalesce((v_r ->> 'age_min_days')::int, 0),
              (v_r ->> 'age_max_days')::int, (v_r ->> 'low')::numeric, (v_r ->> 'high')::numeric,
              (v_r ->> 'critical_low')::numeric, (v_r ->> 'critical_high')::numeric);
    end loop;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range
              or string_data_right_truncation then
    raise exception 'Valeurs de référence invalides : bornes (min ≤ max, seuils critiques au-delà), âges en jours.'
      using errcode = '22023';
  end;
  if exists (select 1 from public.lab_reference_ranges a join public.lab_reference_ranges b
               on b.parameter_id = a.parameter_id and b.id <> a.id
              and (a.sex is not distinct from b.sex)
              and a.age_min_days < coalesce(b.age_max_days, 100000)
              and b.age_min_days < coalesce(a.age_max_days, 100000)
             where a.parameter_id = p_parameter_id) then
    raise exception 'Deux tranches d''âge se chevauchent pour le même sexe.' using errcode = '22023';
  end if;
  update public.lab_test_parameters set updated_at = now() where id = p_parameter_id;
  return query select r.* from public.lab_reference_ranges r where r.parameter_id = p_parameter_id
               order by r.sex nulls first, r.age_min_days;
end;
$$;
comment on function public.set_lab_reference_ranges is
  'Remplace les valeurs de référence d''un paramètre numérique, par sexe et tranche d''âge, à la version lue (lab.manage_catalog).';

revoke all on function public.set_lab_reference_ranges(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.set_lab_reference_ranges(uuid, jsonb, timestamptz) to authenticated, service_role;
