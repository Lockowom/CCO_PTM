-- Compatibilidad aditiva: registros previos conservan solicitud NULL.
alter table public.wms_ubicacion_hallazgos_eventos add column solicitud jsonb;
revoke insert (hallazgo_id, accion, detalle) on public.wms_ubicacion_hallazgos_eventos from authenticated;

-- El cliente no escribe la bitácora directamente: validación y append atómicos.
create function public.ubicaciones_seguir_hallazgo(p_hallazgo_id uuid, p_base_evento_id uuid, p_accion text, p_detalle text, p_request_id uuid, p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_action text := upper(btrim(coalesce(p_accion,''))); v_detail text := btrim(coalesce(p_detalle,''));
  v_solicitud jsonb; v_prev public.wms_ubicacion_hallazgos_eventos%rowtype; v_latest uuid; v_status text;
begin
  if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']),false) then raise exception 'Sin permiso para gestionar hallazgos' using errcode = '42501'; end if;
  if exists(select 1 from public.wms_ubicacion_hallazgos where id=p_hallazgo_id and left(coalesce(regla_clave,''),4)='ERP_') and not coalesce(public.usuario_tiene_algun_permiso(array['view_stock','manage_inventory','manage_data_import']),false) then raise exception 'Sin permiso para hallazgo documental ERP' using errcode='42501'; end if;
  if p_hallazgo_id is null or p_request_id is null or v_action not in ('EN_REVISION','RESUELTO','REABIERTO','NOTA') or char_length(v_detail) not between 1 and 2000 then raise exception 'Datos de seguimiento inválidos' using errcode = '22023'; end if;
  v_solicitud := jsonb_build_object('hallazgo_id',p_hallazgo_id,'base_evento_id',p_base_evento_id,'accion',v_action,'detalle',v_detail);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_prev from public.wms_ubicacion_hallazgos_eventos where id = p_request_id;
  if found then
    if v_prev.creado_por <> v_actor or v_prev.solicitud is distinct from v_solicitud then raise exception 'Identificador de operación reutilizado' using errcode = '22023'; end if;
    return jsonb_build_object('id',v_prev.id,'creado_en',v_prev.creado_en);
  end if;
  perform 1 from public.wms_ubicacion_hallazgos where id = p_hallazgo_id for update;
  if not found then raise exception 'Hallazgo no encontrado' using errcode = 'P0002'; end if;
  select id into v_latest from public.wms_ubicacion_hallazgos_eventos where hallazgo_id = p_hallazgo_id order by creado_en desc, id desc limit 1;
  if v_latest is distinct from p_base_evento_id then raise exception 'Conflicto: el hallazgo cambió; recarga antes de continuar' using errcode = '40001'; end if;
  select accion into v_status from public.wms_ubicacion_hallazgos_eventos where hallazgo_id = p_hallazgo_id and accion in ('EN_REVISION','RESUELTO','REABIERTO') order by creado_en desc, id desc limit 1;
  v_status := coalesce(v_status,'ABIERTO');
  if (v_action = 'REABIERTO' and v_status <> 'RESUELTO') or (v_action in ('EN_REVISION','RESUELTO') and v_status = 'RESUELTO') then raise exception 'Transición incompatible con el último estado documentado' using errcode = '22023'; end if;
  insert into public.wms_ubicacion_hallazgos_eventos(id,hallazgo_id,accion,detalle,solicitud,creado_por,creado_en)
    values (p_request_id,p_hallazgo_id,v_action,v_detail,v_solicitud,v_actor,clock_timestamp()) returning * into v_prev;
  return jsonb_build_object('id',v_prev.id,'creado_en',v_prev.creado_en);
end; $$;
revoke all on function public.ubicaciones_seguir_hallazgo(uuid,uuid,text,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.ubicaciones_seguir_hallazgo(uuid,uuid,text,text,uuid,uuid) to authenticated;
