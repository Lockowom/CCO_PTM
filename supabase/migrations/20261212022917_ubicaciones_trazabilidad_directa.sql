-- Detalle directo complementario a WMS; reutiliza la misma estructura de
-- identidades que las unidades y no modifica wms_ubicaciones.
create table public.wms_ubicacion_detalle_revision (
  ubicacion_id uuid primary key references public.wms_ubicaciones_maestras(id),
  revision bigint not null default 0 check (revision >= 0),
  actualizado_en timestamptz not null default now()
);
create table public.wms_ubicacion_detalle_eventos (
  id uuid primary key default gen_random_uuid(),
  ubicacion_id uuid not null references public.wms_ubicaciones_maestras(id),
  request_id uuid not null,
  actor_uid uuid not null,
  accion text not null,
  solicitud jsonb not null,
  anterior jsonb,
  nuevo jsonb not null,
  motivo text not null check (char_length(btrim(motivo)) between 1 and 2000),
  creado_en timestamptz not null default now(),
  unique (actor_uid, request_id)
);
create index wms_detalle_eventos_ubicacion_idx on public.wms_ubicacion_detalle_eventos (ubicacion_id, creado_en desc, id desc);
create index wms_detalle_items_ubicacion_idx on public.wms_unidad_items_declarados (ubicacion_id, activo, codigo_sku) where unidad_id is null;
alter table public.wms_ubicacion_detalle_revision enable row level security;
alter table public.wms_ubicacion_detalle_eventos enable row level security;
revoke all on public.wms_ubicacion_detalle_revision, public.wms_ubicacion_detalle_eventos from public, anon, authenticated;
grant select on public.wms_ubicacion_detalle_revision, public.wms_ubicacion_detalle_eventos to authenticated;
create policy ubicacion_detalle_revision_select on public.wms_ubicacion_detalle_revision for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy ubicacion_detalle_eventos_select on public.wms_ubicacion_detalle_eventos for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));

create function public.ubicaciones_operar_detalle(p_ubicacion_id uuid, p_revision bigint, p_accion text, p_datos jsonb, p_motivo text, p_request_id uuid, p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_action text := upper(btrim(coalesce(p_accion,''))); v_note text := btrim(coalesce(p_motivo,''));
  v_data jsonb := coalesce(p_datos,'{}'::jsonb); v_request jsonb; v_previous public.wms_ubicacion_detalle_eventos%rowtype;
  v_state public.wms_ubicacion_detalle_revision%rowtype; v_item public.wms_unidad_items_declarados%rowtype;
  v_use text; v_active boolean; v_sku text; v_batch text; v_serial text; v_observation uuid; v_before jsonb; v_result jsonb;
begin
  if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']),false) then raise exception 'Sin permiso para gestionar ubicaciones' using errcode = '42501'; end if;
  if p_ubicacion_id is null or p_request_id is null or p_revision is null or p_revision < 0 or jsonb_typeof(v_data) <> 'object' or v_action not in ('DECLARAR','RETIRAR_DECLARACION','VERIFICAR') or char_length(v_note) not between 1 and 2000 then raise exception 'Datos de operación inválidos' using errcode = '22023'; end if;
  v_request := jsonb_build_object('ubicacion_id',p_ubicacion_id,'revision',p_revision,'accion',v_action,'datos',v_data,'motivo',v_note);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_previous from public.wms_ubicacion_detalle_eventos where actor_uid = v_actor and request_id = p_request_id;
  if found then
    if v_previous.solicitud <> v_request then raise exception 'Identificador de operación reutilizado' using errcode = '22023'; end if;
    return v_previous.nuevo;
  end if;
  select tipo_uso, activo into v_use, v_active from public.wms_ubicaciones_maestras where id = p_ubicacion_id for update;
  if not found then raise exception 'Ubicación no encontrada' using errcode = 'P0002'; end if;
  if not v_active or v_use is distinct from 'GENERAL' then raise exception 'Posición inactiva o especial: requiere el flujo autorizado correspondiente' using errcode = '42501'; end if;
  insert into public.wms_ubicacion_detalle_revision(ubicacion_id) values (p_ubicacion_id) on conflict (ubicacion_id) do nothing;
  select * into v_state from public.wms_ubicacion_detalle_revision where ubicacion_id = p_ubicacion_id for update;
  if v_state.revision <> p_revision then raise exception 'Conflicto: la posición cambió; recarga antes de continuar' using errcode = '40001'; end if;
  v_sku := upper(btrim(coalesce(v_data->>'codigo_sku',''))); v_batch := btrim(coalesce(v_data->>'partida','')); v_serial := btrim(coalesce(v_data->>'serie',''));
  if char_length(v_sku) not between 1 and 100 or char_length(v_batch) > 200 or char_length(v_serial) > 200 then raise exception 'Identidad de contenido inválida' using errcode = '22023'; end if;
  select * into v_item from public.wms_unidad_items_declarados where ubicacion_id = p_ubicacion_id and unidad_id is null and codigo_sku = v_sku and partida = v_batch and serie = v_serial;
  v_before := jsonb_build_object('revision',v_state.revision,'item',case when found then to_jsonb(v_item) else null end);
  if v_action = 'DECLARAR' then
    if v_item.id is not null and v_item.activo then raise exception 'El contenido ya está declarado' using errcode = '23505'; end if;
    insert into public.wms_unidad_items_declarados(ubicacion_id,codigo_sku,partida,serie,revision) values (p_ubicacion_id,v_sku,v_batch,v_serial,v_state.revision + 1)
      on conflict (ubicacion_id,codigo_sku,partida,serie) where unidad_id is null do update set activo = true, verificado = false, observacion_id = null, revision = excluded.revision returning * into v_item;
  elsif v_action = 'RETIRAR_DECLARACION' then
    update public.wms_unidad_items_declarados set activo = false, verificado = false, observacion_id = null, revision = v_state.revision + 1 where ubicacion_id = p_ubicacion_id and unidad_id is null and codigo_sku = v_sku and partida = v_batch and serie = v_serial and activo returning * into v_item;
    if not found then raise exception 'Contenido activo no encontrado' using errcode = 'P0002'; end if;
  else
    v_observation := nullif(v_data->>'observacion_id','')::uuid;
    if v_observation is null or not exists (select 1 from public.wms_ubicacion_observaciones o where o.id = v_observation and o.ubicacion_id = p_ubicacion_id and o.unidad_id is null and upper(btrim(coalesce(o.codigo_sku,''))) = v_sku and btrim(coalesce(o.partida,'')) = v_batch and btrim(coalesce(o.serie,'')) = v_serial and o.estado = 'VERIFICADO') then raise exception 'Se requiere observación verificada de la misma identidad y posición' using errcode = '22023'; end if;
    update public.wms_unidad_items_declarados set verificado = true, observacion_id = v_observation, revision = v_state.revision + 1 where ubicacion_id = p_ubicacion_id and unidad_id is null and codigo_sku = v_sku and partida = v_batch and serie = v_serial and activo returning * into v_item;
    if not found then raise exception 'Contenido activo no encontrado' using errcode = 'P0002'; end if;
  end if;
  update public.wms_ubicacion_detalle_revision set revision = revision + 1, actualizado_en = now() where ubicacion_id = p_ubicacion_id returning * into v_state;
  v_result := jsonb_build_object('ubicacion_id',p_ubicacion_id,'revision',v_state.revision,'item',to_jsonb(v_item));
  insert into public.wms_ubicacion_detalle_eventos(ubicacion_id,request_id,actor_uid,accion,solicitud,anterior,nuevo,motivo) values (p_ubicacion_id,p_request_id,v_actor,v_action,v_request,v_before,v_result,v_note);
  return v_result;
end; $$;
revoke all on function public.ubicaciones_operar_detalle(uuid,bigint,text,jsonb,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.ubicaciones_operar_detalle(uuid,bigint,text,jsonb,text,uuid,uuid) to authenticated;

-- Consulta de una sola instantánea; SECURITY INVOKER conserva los RLS.
create function public.ubicaciones_consultar_trazabilidad(p_unidad_id uuid default null, p_ubicacion_id uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_state jsonb; v_items jsonb; v_obs jsonb; v_events jsonb;
begin
  if auth.uid() is null or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']),false) then raise exception 'Sin permiso para consultar trazabilidad' using errcode = '42501'; end if;
  if (p_unidad_id is null) = (p_ubicacion_id is null) then raise exception 'Selecciona una unidad o una ubicación' using errcode = '22023'; end if;
  if p_unidad_id is not null then
    select to_jsonb(s) || jsonb_build_object('wms_ubicaciones_maestras', (select jsonb_build_object('ubicacion',m.ubicacion,'tipo_uso',m.tipo_uso) from public.wms_ubicaciones_maestras m where m.id = s.ubicacion_id)) into v_state from public.wms_unidad_estado_declarado s where s.unidad_id = p_unidad_id;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.codigo_sku,t.id),'[]'::jsonb) into v_items from (select id,codigo_sku,partida,serie,activo,verificado,observacion_id,revision from public.wms_unidad_items_declarados where unidad_id = p_unidad_id and activo order by codigo_sku,id limit 500) t;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.creado_en desc,t.id desc),'[]'::jsonb) into v_obs from (select id,ubicacion_id,codigo_sku,partida,serie,estado,creado_en from public.wms_ubicacion_observaciones where unidad_id = p_unidad_id and estado = 'VERIFICADO' order by creado_en desc,id desc limit 100) t;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.creado_en desc,t.id desc),'[]'::jsonb) into v_events from (select id,accion,anterior,nuevo,motivo,actor_uid,creado_en from public.wms_unidad_eventos_operacion where unidad_id = p_unidad_id order by creado_en desc,id desc limit 100) t;
  else
    select to_jsonb(s) into v_state from public.wms_ubicacion_detalle_revision s where s.ubicacion_id = p_ubicacion_id;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.codigo_sku,t.id),'[]'::jsonb) into v_items from (select id,codigo_sku,partida,serie,activo,verificado,observacion_id,revision from public.wms_unidad_items_declarados where ubicacion_id = p_ubicacion_id and unidad_id is null and activo order by codigo_sku,id limit 500) t;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.creado_en desc,t.id desc),'[]'::jsonb) into v_obs from (select id,ubicacion_id,codigo_sku,partida,serie,estado,creado_en from public.wms_ubicacion_observaciones where ubicacion_id = p_ubicacion_id and unidad_id is null and estado = 'VERIFICADO' order by creado_en desc,id desc limit 100) t;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.creado_en desc,t.id desc),'[]'::jsonb) into v_events from (select id,accion,anterior,nuevo,motivo,actor_uid,creado_en from public.wms_ubicacion_detalle_eventos where ubicacion_id = p_ubicacion_id order by creado_en desc,id desc limit 100) t;
  end if;
  return jsonb_build_object('state',v_state,'items',v_items,'observations',v_obs,'events',v_events);
end; $$;
revoke all on function public.ubicaciones_consultar_trazabilidad(uuid,uuid) from public, anon, authenticated;
grant execute on function public.ubicaciones_consultar_trazabilidad(uuid,uuid) to authenticated;

-- Señales derivadas únicamente de declaraciones activas, no de saldos ERP.
create view public.wms_trazabilidad_series_conflictos with (security_invoker = true, security_barrier = true) as
select i.codigo_sku, i.serie, count(*) as declaraciones,
       jsonb_agg(jsonb_build_object('unidad_id',i.unidad_id,'ubicacion_id',coalesce(i.ubicacion_id,s.ubicacion_id),'partida',i.partida,'verificado',i.verificado) order by i.id) as fuentes
from public.wms_unidad_items_declarados i
left join public.wms_unidad_estado_declarado s on s.unidad_id = i.unidad_id
where i.activo and i.serie <> ''
group by i.codigo_sku, i.serie
having count(*) > 1;
revoke all on public.wms_trazabilidad_series_conflictos from public, anon, authenticated;
grant select on public.wms_trazabilidad_series_conflictos to authenticated;
comment on view public.wms_trazabilidad_series_conflictos is 'Declaraciones de una misma serie que requieren revisión; no acredita duplicidad física.';
