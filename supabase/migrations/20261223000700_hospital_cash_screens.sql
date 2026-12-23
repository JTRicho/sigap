-- Séjours à encaisser : chaque ligne de soins dit son type. Un type sans prix réglé peut ainsi être nommé à
-- l'écran (« Pansement : aucun prix »), au lieu d'une ligne vide.
create or replace function app.stay_lines(p_organization_id uuid, p_items jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', 'NIGHT', 'room_type', g.room_type, 'quantity', g.quantity, 'first_night', g.first_night,
             'last_night', g.last_night, 'service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
             'insured_price', c.insured_price, 'tax_rate', c.tax_rate, 'service_active', coalesce(c.is_active, false))
             order by g.first_night, g.room_type)
    from (select x.room_type, count(*)::int as quantity, min(x.night) as first_night, max(x.night) as last_night
          from jsonb_to_recordset(p_items -> 'nights') x (night date, room_type text) group by x.room_type) g
    left join public.room_night_rates r on r.organization_id = p_organization_id and r.room_type = g.room_type
    left join public.service_catalog c on c.id = r.service_catalog_id), '[]'::jsonb)
  || coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', 'CARE', 'care_type', g.care_type, 'quantity', g.quantity, 'service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
             'insured_price', c.insured_price, 'tax_rate', c.tax_rate, 'service_active', coalesce(c.is_active, false))
             order by c.name nulls first)
    from (select x.care_type, count(*)::int as quantity
          from jsonb_to_recordset(p_items -> 'cares') x (id uuid, care_type text) group by x.care_type) g
    left join public.care_rates r on r.organization_id = p_organization_id and r.care_type = g.care_type
    left join public.service_catalog c on c.id = r.service_catalog_id), '[]'::jsonb)
$$;
