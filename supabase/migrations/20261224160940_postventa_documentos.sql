-- Adjuntos privados del ticket; no usa el bucket público ni modifica Calidad.
create function public.pv_puede_ver_documentos()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.tms_usuarios where auth_uid=auth.uid() and activo is true)
    and (coalesce(private.is_admin(),false) or coalesce(public.usuario_tiene_algun_permiso(array['view_postventa','manage_postventa','supervise_postventa']),false));
$$;
create function public.pv_puede_adjuntar_documentos()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.tms_usuarios where auth_uid=auth.uid() and activo is true)
    and (coalesce(private.is_admin(),false) or coalesce(public.usuario_tiene_algun_permiso(array['manage_postventa','supervise_postventa']),false));
$$;
revoke all on function public.pv_puede_ver_documentos(),public.pv_puede_adjuntar_documentos() from public,anon;
grant execute on function public.pv_puede_ver_documentos(),public.pv_puede_adjuntar_documentos() to authenticated;
create table public.postventa_documentos (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tms_postventa_tickets(id) on delete restrict,
  nombre text not null check (length(nombre) between 1 and 255),
  ruta text not null unique,
  tipo text not null check (tipo in ('application/pdf','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')),
  tamano bigint not null check (tamano > 0 and tamano <= 15728640),
  estado text not null default 'pendiente' check (estado in ('pendiente','listo')),
  creado_por uuid not null default auth.uid(),
  creado_en timestamptz not null default now(),
  check (ruta = ticket_id::text || '/' || id::text)
);
create index postventa_documentos_ticket_idx on public.postventa_documentos(ticket_id,creado_en desc);
alter table public.postventa_documentos enable row level security;
revoke all on public.postventa_documentos from public,anon;
grant select,insert,update,delete on public.postventa_documentos to authenticated;

create policy pv_documentos_select on public.postventa_documentos for select to authenticated
  using (public.pv_puede_ver_documentos());
create policy pv_documentos_insert on public.postventa_documentos for insert to authenticated
  with check (creado_por=auth.uid() and estado='pendiente' and public.pv_puede_adjuntar_documentos());
create policy pv_documentos_update on public.postventa_documentos for update to authenticated
  using (creado_por=auth.uid() and estado='pendiente' and public.pv_puede_adjuntar_documentos())
  with check (creado_por=auth.uid() and estado='listo' and public.pv_puede_adjuntar_documentos());
create policy pv_documentos_delete on public.postventa_documentos for delete to authenticated
  using (creado_por=auth.uid() and estado='pendiente' and public.pv_puede_adjuntar_documentos());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('postventa-documentos','postventa-documentos',false,15728640,array['application/pdf','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
create policy pv_documentos_storage_select on storage.objects for select to authenticated using (
  bucket_id='postventa-documentos' and exists(select 1 from public.postventa_documentos d where d.ruta=name and d.estado='listo')
);
create policy pv_documentos_storage_insert on storage.objects for insert to authenticated with check (
  bucket_id='postventa-documentos' and exists(select 1 from public.postventa_documentos d where d.ruta=name and d.estado='pendiente' and d.creado_por=auth.uid())
  and public.pv_puede_adjuntar_documentos()
);
create policy pv_documentos_storage_delete on storage.objects for delete to authenticated using (
  bucket_id='postventa-documentos' and exists(select 1 from public.postventa_documentos d where d.ruta=name and d.estado='pendiente' and d.creado_por=auth.uid())
  and public.pv_puede_adjuntar_documentos()
);
