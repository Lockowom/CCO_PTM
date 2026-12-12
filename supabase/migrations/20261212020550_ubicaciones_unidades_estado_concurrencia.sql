-- Modelo declarativo aditivo; no escribe en WMS, ERP ni inventario.
-- Depende de 20261212005632. No reconstruye unidades históricas.
create sequence public.wms_unidades_codigo_seq;
revoke all on sequence public.wms_unidades_codigo_seq from public, anon, authenticated;

create table public.wms_unidad_estado_declarado (
  unidad_id uuid primary key references public.wms_unidades_logisticas_registro(id),
  ubicacion_id uuid references public.wms_ubicaciones_maestras(id),
  revision bigint not null default 0 check (revision >= 0),
  actualizado_en timestamptz not null default now()
);
create table public.wms_unidad_items_declarados (
  id uuid primary key default gen_random_uuid(),
  unidad_id uuid references public.wms_unidades_logisticas_registro(id),
  ubicacion_id uuid references public.wms_ubicaciones_maestras(id),
  codigo_sku text not null check (codigo_sku = upper(btrim(codigo_sku)) and char_length(codigo_sku) between 1 and 100),
  partida text not null default '' check (char_length(partida) <= 200),
  serie text not null default '' check (char_length(serie) <= 200),
  activo boolean not null default true,
  verificado boolean not null default false,
  observacion_id uuid references public.wms_ubicacion_observaciones(id),
  revision bigint not null,
  constraint wms_unidad_items_identidad_key unique (unidad_id, codigo_sku, partida, serie),
  constraint wms_unidad_items_un_origen_check check ((unidad_id is not null) <> (ubicacion_id is not null)),
  constraint wms_unidad_items_verificacion_check check ((verificado and activo and observacion_id is not null) or (not verificado and observacion_id is null))
);
create unique index wms_unidad_serie_verificada_unica_idx
  on public.wms_unidad_items_declarados (codigo_sku, serie) where activo and verificado and serie <> '';
create unique index wms_ubicacion_items_identidad_key on public.wms_unidad_items_declarados (ubicacion_id, codigo_sku, partida, serie) where unidad_id is null;
create index wms_unidad_items_unidad_idx on public.wms_unidad_items_declarados (unidad_id, activo, codigo_sku);
create table public.wms_unidad_eventos_operacion (
  id uuid primary key default gen_random_uuid(),
  unidad_id uuid not null references public.wms_unidades_logisticas_registro(id),
  request_id uuid not null,
  actor_uid uuid not null,
  accion text not null,
  solicitud jsonb not null,
  anterior jsonb,
  nuevo jsonb not null,
  motivo text not null check (char_length(btrim(motivo)) between 1 and 2000),
  creado_en timestamptz not null default now(),
  constraint wms_unidad_eventos_actor_request_key unique (actor_uid, request_id)
);
create index wms_unidad_eventos_historial_idx on public.wms_unidad_eventos_operacion (unidad_id, creado_en desc, id desc);
alter table public.wms_unidad_estado_declarado enable row level security;
alter table public.wms_unidad_items_declarados enable row level security;
alter table public.wms_unidad_eventos_operacion enable row level security;
revoke all on public.wms_unidad_estado_declarado, public.wms_unidad_items_declarados, public.wms_unidad_eventos_operacion from public, anon, authenticated;
grant select on public.wms_unidad_estado_declarado, public.wms_unidad_items_declarados, public.wms_unidad_eventos_operacion to authenticated;
create policy unidad_estado_manager_select on public.wms_unidad_estado_declarado for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy unidad_items_manager_select on public.wms_unidad_items_declarados for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy unidad_eventos_manager_select on public.wms_unidad_eventos_operacion for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));

-- SECURITY DEFINER se usa para que estado e historial cambien atómicamente;
-- no se conceden escrituras directas. Se comprueban sesión, permiso y solicitud.
create function public.ubicaciones_crear_unidad(p_tipo text, p_motivo text, p_request_id uuid, p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_tipo text := upper(btrim(coalesce(p_tipo, '')));
  v_motivo text := btrim(coalesce(p_motivo, '')); v_solicitud jsonb;
  v_prev public.wms_unidad_eventos_operacion%rowtype; v_unit uuid; v_codigo text; v_seq text; v_count integer := 0; v_result jsonb;
begin
  if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']), false) then raise exception 'Sin permiso para gestionar ubicaciones' using errcode = '42501'; end if;
  if p_request_id is null or v_tipo not in ('PALLET','CAJA','CONTENEDOR','OTRO') or char_length(v_motivo) not between 1 and 2000 then raise exception 'Datos de unidad inválidos' using errcode = '22023'; end if;
  v_solicitud := jsonb_build_object('tipo', v_tipo, 'motivo', v_motivo);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_prev from public.wms_unidad_eventos_operacion where actor_uid = v_actor and request_id = p_request_id;
  if found then
    if v_prev.accion <> 'CREAR' or v_prev.solicitud <> v_solicitud then raise exception 'Identificador de operación reutilizado con otros datos' using errcode = '22023'; end if;
    return v_prev.nuevo;
  end if;
  loop
    v_count := v_count + 1;
    if v_count > 100 then raise exception 'No fue posible asignar correlativo' using errcode = '23505'; end if;
    v_seq := nextval('public.wms_unidades_codigo_seq'::regclass)::text;
    v_codigo := 'UNI-' || lpad(v_seq, greatest(6, char_length(v_seq)), '0');
    insert into public.wms_unidades_logisticas_registro(codigo, tipo, creado_por) values (v_codigo, v_tipo, v_actor)
      on conflict (codigo) do nothing returning id into v_unit;
    exit when v_unit is not null;
  end loop;
  insert into public.wms_unidad_estado_declarado(unidad_id) values (v_unit);
  v_result := jsonb_build_object('unidad_id', v_unit, 'codigo', v_codigo, 'revision', 0);
  insert into public.wms_unidad_eventos_operacion(unidad_id, request_id, actor_uid, accion, solicitud, nuevo, motivo)
    values (v_unit, p_request_id, v_actor, 'CREAR', v_solicitud, v_result, v_motivo);
  return v_result;
end; $$;

create function public.ubicaciones_operar_unidad(p_unidad_id uuid, p_revision bigint, p_accion text, p_datos jsonb, p_motivo text, p_request_id uuid, p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_accion text := upper(btrim(coalesce(p_accion, ''))); v_motivo text := btrim(coalesce(p_motivo, ''));
  v_datos jsonb := coalesce(p_datos, '{}'::jsonb); v_solicitud jsonb; v_prev public.wms_unidad_eventos_operacion%rowtype;
  v_state public.wms_unidad_estado_declarado%rowtype; v_item public.wms_unidad_items_declarados%rowtype;
  v_location uuid; v_old_use text; v_new_use text; v_sku text; v_batch text; v_serial text; v_observation uuid; v_result jsonb; v_before jsonb;
begin
  if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']), false) then raise exception 'Sin permiso para gestionar ubicaciones' using errcode = '42501'; end if;
  if p_unidad_id is null or p_request_id is null or p_revision is null or p_revision < 0 or jsonb_typeof(v_datos) <> 'object' or char_length(v_motivo) not between 1 and 2000 or v_accion not in ('UBICACION','DECLARAR','RETIRAR_DECLARACION','VERIFICAR') then raise exception 'Datos de operación inválidos' using errcode = '22023'; end if;
  v_solicitud := jsonb_build_object('unidad_id', p_unidad_id, 'revision', p_revision, 'accion', v_accion, 'datos', v_datos, 'motivo', v_motivo);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_prev from public.wms_unidad_eventos_operacion where actor_uid = v_actor and request_id = p_request_id;
  if found then
    if v_prev.solicitud <> v_solicitud then raise exception 'Identificador de operación reutilizado con otros datos' using errcode = '22023'; end if;
    return v_prev.nuevo;
  end if;
  -- Las unidades anteriores se incorporan únicamente cuando un usuario autorizado opera sobre ellas.
  if not exists (select 1 from public.wms_unidades_logisticas_registro where id = p_unidad_id) then raise exception 'Unidad no encontrada' using errcode = 'P0002'; end if;
  insert into public.wms_unidad_estado_declarado(unidad_id) values (p_unidad_id) on conflict (unidad_id) do nothing;
  select * into v_state from public.wms_unidad_estado_declarado where unidad_id = p_unidad_id for update;
  if v_state.revision <> p_revision then raise exception 'Conflicto: la unidad cambió; recarga antes de continuar' using errcode = '40001'; end if;
  v_before := jsonb_build_object('revision', v_state.revision, 'ubicacion_id', v_state.ubicacion_id);
  if v_accion = 'UBICACION' then
    v_location := nullif(v_datos->>'ubicacion_id', '')::uuid;
    -- Bloquear ambas posiciones en orden estable evita cambiar su uso mientras
    -- se valida la protección de Calidad o Transitorio.
    perform 1 from public.wms_ubicaciones_maestras where id = any(array_remove(array[v_state.ubicacion_id,v_location],null)) order by id for share;
    if v_state.ubicacion_id is not null then select tipo_uso into v_old_use from public.wms_ubicaciones_maestras where id = v_state.ubicacion_id; end if;
    if v_location is not null then select tipo_uso into v_new_use from public.wms_ubicaciones_maestras where id = v_location and activo = true; if not found then raise exception 'Ubicación no registrada o inactiva' using errcode = '22023'; end if; end if;
    if (v_state.ubicacion_id is not null and v_old_use is distinct from 'GENERAL') or (v_location is not null and v_new_use is distinct from 'GENERAL') then raise exception 'Ubicación especial: requiere el flujo autorizado correspondiente' using errcode = '42501'; end if;
    if v_state.ubicacion_id is not distinct from v_location then raise exception 'La ubicación declarada no cambió' using errcode = '22023'; end if;
    update public.wms_unidad_items_declarados set verificado = false, observacion_id = null, revision = v_state.revision + 1 where unidad_id = p_unidad_id and verificado;
    update public.wms_unidad_estado_declarado set ubicacion_id = v_location, revision = revision + 1, actualizado_en = now() where unidad_id = p_unidad_id returning * into v_state;
  else
    if v_state.ubicacion_id is not null then
      select tipo_uso into v_old_use from public.wms_ubicaciones_maestras where id = v_state.ubicacion_id and activo = true for share;
      if not found or v_old_use is distinct from 'GENERAL' then raise exception 'Ubicación especial o inactiva: requiere el flujo autorizado correspondiente' using errcode = '42501'; end if;
    end if;
    v_sku := upper(btrim(coalesce(v_datos->>'codigo_sku',''))); v_batch := btrim(coalesce(v_datos->>'partida','')); v_serial := btrim(coalesce(v_datos->>'serie',''));
    if char_length(v_sku) not between 1 and 100 or char_length(v_batch) > 200 or char_length(v_serial) > 200 then raise exception 'Identidad de contenido inválida' using errcode = '22023'; end if;
    select * into v_item from public.wms_unidad_items_declarados where unidad_id = p_unidad_id and codigo_sku = v_sku and partida = v_batch and serie = v_serial;
    v_before := v_before || jsonb_build_object('item', case when found then to_jsonb(v_item) else null end);
    if v_accion = 'DECLARAR' then
      if v_item.id is not null and v_item.activo then raise exception 'El contenido ya está declarado' using errcode = '23505'; end if;
      insert into public.wms_unidad_items_declarados(unidad_id,codigo_sku,partida,serie,revision) values (p_unidad_id,v_sku,v_batch,v_serial,v_state.revision + 1)
        on conflict (unidad_id,codigo_sku,partida,serie) do update set activo = true, verificado = false, observacion_id = null, revision = excluded.revision returning * into v_item;
    elsif v_accion = 'RETIRAR_DECLARACION' then
      update public.wms_unidad_items_declarados set activo = false, verificado = false, observacion_id = null, revision = v_state.revision + 1 where unidad_id = p_unidad_id and codigo_sku = v_sku and partida = v_batch and serie = v_serial and activo returning * into v_item;
      if not found then raise exception 'Contenido activo no encontrado' using errcode = 'P0002'; end if;
    else
      v_observation := nullif(v_datos->>'observacion_id', '')::uuid;
      if v_state.ubicacion_id is null or v_observation is null or not exists (select 1 from public.wms_ubicacion_observaciones o where o.id = v_observation and o.unidad_id = p_unidad_id and o.ubicacion_id = v_state.ubicacion_id and upper(btrim(coalesce(o.codigo_sku,''))) = v_sku and btrim(coalesce(o.partida,'')) = v_batch and btrim(coalesce(o.serie,'')) = v_serial and o.estado = 'VERIFICADO') then raise exception 'Se requiere observación verificada del mismo contenido y posición' using errcode = '22023'; end if;
      update public.wms_unidad_items_declarados set verificado = true, observacion_id = v_observation, revision = v_state.revision + 1 where unidad_id = p_unidad_id and codigo_sku = v_sku and partida = v_batch and serie = v_serial and activo returning * into v_item;
      if not found then raise exception 'Contenido activo no encontrado' using errcode = 'P0002'; end if;
    end if;
    update public.wms_unidad_estado_declarado set revision = revision + 1, actualizado_en = now() where unidad_id = p_unidad_id returning * into v_state;
  end if;
  v_result := jsonb_build_object('unidad_id', p_unidad_id, 'revision', v_state.revision, 'ubicacion_id', v_state.ubicacion_id, 'item', case when v_accion = 'UBICACION' then null else to_jsonb(v_item) end);
  insert into public.wms_unidad_eventos_operacion(unidad_id, request_id, actor_uid, accion, solicitud, anterior, nuevo, motivo)
    values (p_unidad_id, p_request_id, v_actor, v_accion, v_solicitud, v_before, v_result, v_motivo);
  return v_result;
end; $$;

revoke all on function public.ubicaciones_crear_unidad(text,text,uuid,uuid) from public, anon, authenticated;
revoke all on function public.ubicaciones_operar_unidad(uuid,bigint,text,jsonb,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.ubicaciones_crear_unidad(text,text,uuid,uuid) to authenticated;
grant execute on function public.ubicaciones_operar_unidad(uuid,bigint,text,jsonb,text,uuid,uuid) to authenticated;
