-- Verificación documental separada del conteo y de cualquier movimiento de stock.
create table public.wms_ubicacion_verificaciones (
  id uuid primary key,
  ubicacion_id uuid not null references public.wms_ubicaciones_maestras(id),
  alcance text not null check (alcance in ('PARCIAL','COMPLETA_DECLARADA')),
  resultado text not null check (resultado in ('SIN_DIFERENCIAS','CON_DIFERENCIAS','PENDIENTE_REVISION')),
  declaracion text not null check (char_length(btrim(declaracion)) between 1 and 2000),
  solicitud jsonb not null,
  creado_por uuid not null,
  creado_en timestamptz not null default now()
);
create table public.wms_ubicacion_verificacion_observaciones (
  verificacion_id uuid not null references public.wms_ubicacion_verificaciones(id),
  observacion_id uuid not null references public.wms_ubicacion_observaciones(id),
  primary key (verificacion_id, observacion_id)
);
create index wms_verificaciones_ubicacion_idx on public.wms_ubicacion_verificaciones (ubicacion_id, creado_en desc, id desc);
create index wms_verificaciones_observacion_idx on public.wms_ubicacion_verificacion_observaciones (observacion_id);
alter table public.wms_ubicacion_verificaciones enable row level security;
alter table public.wms_ubicacion_verificacion_observaciones enable row level security;
revoke all on public.wms_ubicacion_verificaciones, public.wms_ubicacion_verificacion_observaciones from public, anon, authenticated;
grant select on public.wms_ubicacion_verificaciones, public.wms_ubicacion_verificacion_observaciones to authenticated;
create policy ubicacion_verificaciones_manager_select on public.wms_ubicacion_verificaciones for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy ubicacion_verificacion_obs_manager_select on public.wms_ubicacion_verificacion_observaciones for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));

-- Enlace atómico e inmutable: cada observación debe corresponder a la ubicación.
create function public.ubicaciones_registrar_verificacion(p_ubicacion_id uuid, p_alcance text, p_resultado text, p_declaracion text, p_observaciones uuid[], p_request_id uuid, p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_note text := btrim(coalesce(p_declaracion,'')); v_request jsonb;
  v_old public.wms_ubicacion_verificaciones%rowtype; v_count integer; v_distinct integer;
begin
  if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']),false) then raise exception 'Sin permiso para verificar ubicaciones' using errcode = '42501'; end if;
  if p_ubicacion_id is null or p_request_id is null or p_alcance not in ('PARCIAL','COMPLETA_DECLARADA') or p_resultado not in ('SIN_DIFERENCIAS','CON_DIFERENCIAS','PENDIENTE_REVISION') or char_length(v_note) not between 1 and 2000 or coalesce(cardinality(p_observaciones),0) not between 1 and 200 or array_position(p_observaciones,null) is not null then raise exception 'Datos de verificación inválidos' using errcode = '22023'; end if;
  select count(distinct item) into v_distinct from unnest(p_observaciones) as u(item);
  if v_distinct <> cardinality(p_observaciones) then raise exception 'Observaciones duplicadas' using errcode = '22023'; end if;
  v_request := jsonb_build_object('ubicacion_id',p_ubicacion_id,'alcance',p_alcance,'resultado',p_resultado,'declaracion',v_note,'observaciones',p_observaciones);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_old from public.wms_ubicacion_verificaciones where id = p_request_id;
  if found then
    if v_old.creado_por <> v_actor or v_old.solicitud <> v_request then raise exception 'Identificador de operación reutilizado' using errcode = '22023'; end if;
    return jsonb_build_object('id',v_old.id,'creado_en',v_old.creado_en);
  end if;
  select count(*) into v_count from public.wms_ubicacion_observaciones where id = any(p_observaciones) and ubicacion_id = p_ubicacion_id and estado in ('VERIFICADO','CON_DIFERENCIAS');
  if v_count <> cardinality(p_observaciones) then raise exception 'Las observaciones deben pertenecer a la ubicación y estar revisadas' using errcode = '22023'; end if;
  if p_resultado = 'SIN_DIFERENCIAS' and exists(select 1 from public.wms_ubicacion_observaciones where id = any(p_observaciones) and estado <> 'VERIFICADO') then raise exception 'Hay observaciones con diferencias; no puede declararse sin diferencias' using errcode = '22023'; end if;
  if p_alcance = 'COMPLETA_DECLARADA' and not exists(select 1 from public.wms_ubicacion_observaciones where id = any(p_observaciones) and codigo_sku is null) then raise exception 'La cobertura completa requiere una observación general de la posición' using errcode = '22023'; end if;
  insert into public.wms_ubicacion_verificaciones(id,ubicacion_id,alcance,resultado,declaracion,solicitud,creado_por)
    values (p_request_id,p_ubicacion_id,p_alcance,p_resultado,v_note,v_request,v_actor);
  insert into public.wms_ubicacion_verificacion_observaciones(verificacion_id,observacion_id)
    select p_request_id, item from unnest(p_observaciones) as u(item);
  return jsonb_build_object('id',p_request_id);
end; $$;
revoke all on function public.ubicaciones_registrar_verificacion(uuid,text,text,text,uuid[],uuid,uuid) from public, anon, authenticated;
grant execute on function public.ubicaciones_registrar_verificacion(uuid,text,text,text,uuid[],uuid,uuid) to authenticated;
comment on table public.wms_ubicacion_verificaciones is 'Cobertura declarada por una persona; no constituye ajuste o certificación automática de inventario.';
