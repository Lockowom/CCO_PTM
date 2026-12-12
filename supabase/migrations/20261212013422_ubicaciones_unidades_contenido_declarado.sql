-- Declaraciones históricas: no son existencias, cantidades ni movimientos.
create table public.wms_unidad_contenido_declaraciones (
  id uuid primary key default gen_random_uuid(),
  unidad_id uuid not null references public.wms_unidades_logisticas_registro(id),
  accion text not null check (accion in ('DECLARAR', 'DEJAR_DE_DECLARAR')),
  codigo_sku text not null check (codigo_sku = upper(btrim(codigo_sku)) and char_length(codigo_sku) between 1 and 100),
  partida text check (partida is null or char_length(btrim(partida)) between 1 and 200),
  serie text check (serie is null or char_length(btrim(serie)) between 1 and 200),
  nota text not null check (char_length(btrim(nota)) between 1 and 2000),
  creado_por uuid not null default auth.uid() check (creado_por = auth.uid()),
  creado_en timestamptz not null default now()
);
create index wms_unidad_contenido_historial_idx on public.wms_unidad_contenido_declaraciones (unidad_id, creado_en desc, id desc);
create index wms_unidad_contenido_sku_idx on public.wms_unidad_contenido_declaraciones (codigo_sku, creado_en desc);
alter table public.wms_unidad_contenido_declaraciones enable row level security;
revoke all on public.wms_unidad_contenido_declaraciones from public, anon, authenticated;
grant select on public.wms_unidad_contenido_declaraciones to authenticated;
create policy unidad_contenido_manager_select on public.wms_unidad_contenido_declaraciones for select to authenticated
  using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
comment on table public.wms_unidad_contenido_declaraciones is 'Historial de declaraciones sin cantidades ni cambios de stock o ERP.';
