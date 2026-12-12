-- Alta documental idempotente: no crea movimientos ni notificaciones.
alter table public.wms_ubicacion_hallazgos add column solicitud jsonb;
revoke insert (ubicacion_id, codigo_sku, tipo, severidad, descripcion) on public.wms_ubicacion_hallazgos from authenticated;
create function public.ubicaciones_crear_hallazgo(p_datos jsonb, p_request_id uuid, p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_previous public.wms_ubicacion_hallazgos%rowtype; v_row public.wms_ubicacion_hallazgos%rowtype;
  v_location uuid; v_sku text; v_type text; v_severity text; v_description text; v_request jsonb;
begin
  if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']), false) then raise exception 'Sin permiso para gestionar ubicaciones' using errcode = '42501'; end if;
  if p_request_id is null or jsonb_typeof(p_datos) is distinct from 'object' or octet_length(p_datos::text) > 5000 then raise exception 'Datos inválidos' using errcode = '22023'; end if;
  v_location := nullif(p_datos->>'ubicacion_id','')::uuid;
  v_sku := nullif(upper(btrim(coalesce(p_datos->>'codigo_sku',''))),'');
  v_type := upper(btrim(coalesce(p_datos->>'tipo',''))); v_severity := upper(btrim(coalesce(p_datos->>'severidad',''))); v_description := btrim(coalesce(p_datos->>'descripcion',''));
  if v_type not in ('UBICACION','TRAZABILIDAD','CONDICION_FISICA','OTRO') or v_severity not in ('BAJA','MEDIA','ALTA') or char_length(v_description) not between 1 and 2000 or char_length(coalesce(v_sku,'')) > 100 then raise exception 'Datos inválidos' using errcode = '22023'; end if;
  v_request := jsonb_build_object('ubicacion_id',v_location,'codigo_sku',v_sku,'tipo',v_type,'severidad',v_severity,'descripcion',v_description);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
  select * into v_previous from public.wms_ubicacion_hallazgos where id = p_request_id;
  if found then
    if v_previous.creado_por <> v_actor or v_previous.solicitud is distinct from v_request then raise exception 'Identificador de operación reutilizado con otros datos' using errcode = '22023'; end if;
    return jsonb_build_object('id',v_previous.id);
  end if;
  insert into public.wms_ubicacion_hallazgos(id,ubicacion_id,codigo_sku,tipo,severidad,descripcion,creado_por,solicitud)
    values (p_request_id,v_location,v_sku,v_type,v_severity,v_description,v_actor,v_request) returning * into v_row;
  return jsonb_build_object('id',v_row.id);
end; $$;
revoke all on function public.ubicaciones_crear_hallazgo(jsonb,uuid,uuid) from public, anon, authenticated;
grant execute on function public.ubicaciones_crear_hallazgo(jsonb,uuid,uuid) to authenticated;
