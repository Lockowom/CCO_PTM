-- Hallazgos de Ubicaciones: seguimiento documental, sin acciones de stock.
create table public.wms_ubicacion_hallazgos (
  id uuid primary key default gen_random_uuid(),
  ubicacion_id uuid references public.wms_ubicaciones_maestras(id),
  codigo_sku text check (codigo_sku is null or char_length(btrim(codigo_sku)) between 1 and 100),
  tipo text not null check (tipo in ('UBICACION', 'TRAZABILIDAD', 'CONDICION_FISICA', 'OTRO')),
  severidad text not null check (severidad in ('BAJA', 'MEDIA', 'ALTA')),
  descripcion text not null check (char_length(btrim(descripcion)) between 1 and 2000),
  regla_clave text,
  creado_por uuid default auth.uid() check (creado_por = auth.uid()),
  creado_en timestamptz not null default now()
);

-- Historial solo aditivo: no se sobreescriben resoluciones ni revisiones.
create table public.wms_ubicacion_hallazgos_eventos (
  id uuid primary key default gen_random_uuid(),
  hallazgo_id uuid not null references public.wms_ubicacion_hallazgos(id),
  accion text not null check (accion in ('EN_REVISION', 'RESUELTO', 'REABIERTO', 'NOTA')),
  detalle text not null check (char_length(btrim(detalle)) between 1 and 2000),
  creado_por uuid not null default auth.uid() check (creado_por = auth.uid()),
  creado_en timestamptz not null default now()
);
create index wms_ubicacion_hallazgos_fecha_idx on public.wms_ubicacion_hallazgos (creado_en desc, id desc);
create index wms_ubicacion_hallazgos_ubicacion_idx on public.wms_ubicacion_hallazgos (ubicacion_id, creado_en desc);
create index wms_ubicacion_hallazgos_eventos_historial_idx on public.wms_ubicacion_hallazgos_eventos (hallazgo_id, creado_en desc, id desc);

alter table public.wms_ubicacion_hallazgos enable row level security;
alter table public.wms_ubicacion_hallazgos_eventos enable row level security;
revoke all on public.wms_ubicacion_hallazgos, public.wms_ubicacion_hallazgos_eventos from public, anon, authenticated;
grant select on public.wms_ubicacion_hallazgos, public.wms_ubicacion_hallazgos_eventos to authenticated;
grant insert (ubicacion_id, codigo_sku, tipo, severidad, descripcion) on public.wms_ubicacion_hallazgos to authenticated;
grant insert (hallazgo_id, accion, detalle) on public.wms_ubicacion_hallazgos_eventos to authenticated;
create policy hallazgos_ubicacion_manager_select on public.wms_ubicacion_hallazgos for select to authenticated
  using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy hallazgos_ubicacion_manager_insert on public.wms_ubicacion_hallazgos for insert to authenticated
  with check ((select auth.uid()) is not null and creado_por = (select auth.uid()) and (select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy hallazgos_eventos_manager_select on public.wms_ubicacion_hallazgos_eventos for select to authenticated
  using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy hallazgos_eventos_manager_insert on public.wms_ubicacion_hallazgos_eventos for insert to authenticated
  with check ((select auth.uid()) is not null and creado_por = (select auth.uid()) and (select public.usuario_tiene_algun_permiso(array['manage_locations'])));
comment on table public.wms_ubicacion_hallazgos is 'Hallazgos documentales, no producen ajustes, reservas ni movimientos de stock.';
comment on table public.wms_ubicacion_hallazgos_eventos is 'Bitácora documental aditiva de seguimiento y resolución.';
