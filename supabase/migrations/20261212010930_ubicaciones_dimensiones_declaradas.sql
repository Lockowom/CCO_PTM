-- Mediciones declaradas e históricas, separadas de saldos, reservas y stock.
create table public.wms_ubicacion_dimensiones_registro (
  id uuid primary key default gen_random_uuid(),
  ubicacion_id uuid not null references public.wms_ubicaciones_maestras(id),
  largo_cm numeric(10,2) not null check (largo_cm > 0 and largo_cm <= 1000000),
  ancho_cm numeric(10,2) not null check (ancho_cm > 0 and ancho_cm <= 1000000),
  alto_cm numeric(10,2) not null check (alto_cm > 0 and alto_cm <= 1000000),
  peso_maximo_kg numeric(10,2) check (peso_maximo_kg > 0 and peso_maximo_kg <= 1000000),
  observacion text check (observacion is null or char_length(btrim(observacion)) between 1 and 1000),
  creado_por uuid not null default auth.uid() check (creado_por = auth.uid()),
  creado_en timestamptz not null default now()
);
create index wms_ubicacion_dimensiones_historial_idx on public.wms_ubicacion_dimensiones_registro (ubicacion_id, creado_en desc, id desc);
alter table public.wms_ubicacion_dimensiones_registro enable row level security;
revoke all on public.wms_ubicacion_dimensiones_registro from public, anon, authenticated;
grant select on public.wms_ubicacion_dimensiones_registro to authenticated;
grant insert (ubicacion_id, largo_cm, ancho_cm, alto_cm, peso_maximo_kg, observacion) on public.wms_ubicacion_dimensiones_registro to authenticated;
create policy dimensiones_ubicacion_manager_select on public.wms_ubicacion_dimensiones_registro for select to authenticated
  using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy dimensiones_ubicacion_manager_insert on public.wms_ubicacion_dimensiones_registro for insert to authenticated
  with check ((select auth.uid()) is not null and creado_por = (select auth.uid()) and (select public.usuario_tiene_algun_permiso(array['manage_locations'])));
comment on table public.wms_ubicacion_dimensiones_registro is 'Medidas declaradas históricas; no confirma capacidad física libre ni modifica stock.';
