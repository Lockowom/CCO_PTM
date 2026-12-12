-- Bucket privado dedicado; no modifica evidencias de Calidad ni almacena stock.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ubicaciones-evidencias-privadas', 'ubicaciones-evidencias-privadas', false, 10485760, array['image/jpeg','image/png','application/pdf']);

create table public.wms_ubicacion_evidencias (
  id uuid primary key default gen_random_uuid(),
  observacion_id uuid references public.wms_ubicacion_observaciones(id),
  hallazgo_id uuid references public.wms_ubicacion_hallazgos(id),
  storage_path text not null unique check (char_length(storage_path) between 1 and 250),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 200),
  mime text not null check (mime in ('image/jpeg','image/png','application/pdf')),
  bytes bigint not null check (bytes between 1 and 10485760),
  creado_por uuid not null default auth.uid() check (creado_por = auth.uid()),
  creado_en timestamptz not null default now(),
  constraint wms_evidencia_un_destino check (num_nonnulls(observacion_id, hallazgo_id) = 1)
);
create index wms_evidencia_observacion_idx on public.wms_ubicacion_evidencias (observacion_id, creado_en desc);
create index wms_evidencia_hallazgo_idx on public.wms_ubicacion_evidencias (hallazgo_id, creado_en desc);
alter table public.wms_ubicacion_evidencias enable row level security;
revoke all on public.wms_ubicacion_evidencias from public, anon, authenticated;
grant select on public.wms_ubicacion_evidencias to authenticated;
grant insert (id,observacion_id,hallazgo_id,storage_path,nombre,mime,bytes,creado_por) on public.wms_ubicacion_evidencias to authenticated;
create policy ubicaciones_evidencias_select on public.wms_ubicacion_evidencias for select to authenticated
  using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy ubicaciones_evidencias_insert on public.wms_ubicacion_evidencias for insert to authenticated
  with check ((select auth.uid()) is not null and creado_por = (select auth.uid()) and (select public.usuario_tiene_algun_permiso(array['manage_locations'])) and split_part(storage_path,'/',1) = (select auth.uid())::text and exists (select 1 from storage.objects o where o.bucket_id = 'ubicaciones-evidencias-privadas' and o.name = storage_path));
create policy ubicaciones_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'ubicaciones-evidencias-privadas' and (select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy ubicaciones_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ubicaciones-evidencias-privadas' and (select auth.uid()) is not null and split_part(name,'/',1) = (select auth.uid())::text and (select public.usuario_tiene_algun_permiso(array['manage_locations'])));
comment on table public.wms_ubicacion_evidencias is 'Metadatos de evidencias documentales privadas; no modifica inventario.';
