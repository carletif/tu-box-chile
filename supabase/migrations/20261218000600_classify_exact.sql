-- Tu Box Chile — clasificación por volumen exacto y por tamaño de categoría (no por precio).
-- Antes se comparaba el volumen redondeado a 2 decimales (20,0046 L contaba como 20 L) y las
-- categorías se recorrían por precio: si el admin cambiaba precios se podía asignar mal.
create or replace function public.classify_package(
  p_weight numeric, p_l numeric, p_w numeric, p_h numeric, p_tariff jsonb, p_limits jsonb,
  out category text, out volume_liters numeric, out violations text[]
) language plpgsql immutable set search_path = public, pg_temp as $$
declare
  c jsonb;
  v_cm3 numeric;
begin
  violations := array[]::text[];
  if p_weight is null or p_l is null or p_w is null or p_h is null
     or p_weight <= 0 or p_l <= 0 or p_w <= 0 or p_h <= 0 then
    violations := array['El peso y las tres medidas deben ser mayores que cero.'];
    return;
  end if;
  v_cm3 := p_l * p_w * p_h;
  volume_liters := round(v_cm3 / 1000.0, 2);
  if p_weight > (p_limits ->> 'maxWeightKg')::numeric then
    violations := violations || format('Supera el peso máximo de %s kg.', p_limits ->> 'maxWeightKg');
  end if;
  if greatest(p_l, p_w, p_h) > (p_limits ->> 'maxSideCm')::numeric then
    violations := violations || format('Un lado mide %s cm y el máximo es %s cm.', greatest(p_l, p_w, p_h), p_limits ->> 'maxSideCm');
  end if;
  if p_l + p_w + p_h > (p_limits ->> 'maxSumCm')::numeric then
    violations := violations || format('Largo + ancho + alto suman %s cm y el máximo es %s cm.', p_l + p_w + p_h, p_limits ->> 'maxSumCm');
  end if;
  if cardinality(violations) > 0 then return; end if;
  for c in select value from jsonb_array_elements(p_tariff -> 'categories')
           order by case value ->> 'code' when 'CHICO' then 1 when 'MEDIANO' then 2 when 'GRANDE' then 3 else 9 end loop
    if p_weight <= (c ->> 'maxWeightKg')::numeric
       and (c -> 'maxLiters' = 'null'::jsonb or c ->> 'maxLiters' is null or v_cm3 <= (c ->> 'maxLiters')::numeric * 1000) then
      category := c ->> 'code';
      return;
    end if;
  end loop;
  violations := array['Ninguna categoría admite este paquete.'];
end $$;
