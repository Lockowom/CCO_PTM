-- Borrador aditivo: información declarativa, sin efectos en inventario ni ERP.
-- No modifica wms_ubicaciones, sus restricciones, ni el catálogo de ubicaciones.
create table public.wms_unidades_logisticas_registro (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo = upper(btrim(codigo)) and char_length(codigo) between 1 and 100),
  tipo text not null check (tipo in ('PALLET', 'CAJA', 'CONTENEDOR', 'OTRO')),
  creado_por uuid not null default auth.uid() check (creado_por = auth.uid()),
  creado_en timestamptz not null default now()
);

-- Cada fila es una observación inmutable, no un saldo, reserva ni confirmación ERP.
create table public.wms_ubicacion_observaciones (
  id uuid primary key default gen_random_uuid(),
  ubicacion_id uuid not null references public.wms_ubicaciones_maestras(id),
  unidad_id uuid references public.wms_unidades_logisticas_registro(id),
  codigo_sku text check (codigo_sku is null or char_length(btrim(codigo_sku)) between 1 and 100),
  partida text check (partida is null or char_length(btrim(partida)) between 1 and 200),
  serie text check (serie is null or char_length(btrim(serie)) between 1 and 200),
  estado text not null check (estado in ('PENDIENTE', 'EN_REVISION', 'VERIFICADO', 'CON_DIFERENCIAS')),
  observacion text not null check (char_length(btrim(observacion)) between 1 and 2000),
  creado_por uuid not null default auth.uid() check (creado_por = auth.uid()),
  creado_en timestamptz not null default now()
);
create index wms_ubicacion_observaciones_ubicacion_fecha_idx on public.wms_ubicacion_observaciones (ubicacion_id, creado_en desc);
create index wms_ubicacion_observaciones_sku_fecha_idx on public.wms_ubicacion_observaciones (codigo_sku, creado_en desc);
create index wms_ubicacion_observaciones_unidad_fecha_idx on public.wms_ubicacion_observaciones (unidad_id, creado_en desc);

alter table public.wms_unidades_logisticas_registro enable row level security;
alter table public.wms_ubicacion_observaciones enable row level security;
revoke all on public.wms_unidades_logisticas_registro, public.wms_ubicacion_observaciones from public, anon, authenticated;
grant select on public.wms_unidades_logisticas_registro, public.wms_ubicacion_observaciones to authenticated;
grant insert (id, ubicacion_id, unidad_id, codigo_sku, partida, serie, estado, observacion, creado_por) on public.wms_ubicacion_observaciones to authenticated;

create policy unidades_logisticas_manager_select on public.wms_unidades_logisticas_registro for select to authenticated
  using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy ubicacion_observaciones_manager_select on public.wms_ubicacion_observaciones for select to authenticated
  using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy ubicacion_observaciones_manager_insert on public.wms_ubicacion_observaciones for insert to authenticated
  with check ((select auth.uid()) is not null and creado_por = (select auth.uid()) and (select public.usuario_tiene_algun_permiso(array['manage_locations'])));

comment on table public.wms_unidades_logisticas_registro is 'Identidades declarativas inmutables, no representan saldo de stock.';
comment on table public.wms_ubicacion_observaciones is 'Observaciones físicas históricas; no ajustan WMS, Softland, ERP ni inventario.';
