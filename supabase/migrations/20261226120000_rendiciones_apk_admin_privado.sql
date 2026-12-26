-- =============================================================================
-- Panel privado exclusivo del propietario (admin@sistema.com) en APK Rendiciones
-- - Monitoreo de capacidad BD y Storage (Supabase Free Plan)
-- - Listado global y eliminación de rendiciones de cualquier usuario
-- - Aislamiento estricto: cualquier otro usuario recibe 42501 (No autorizado)
-- =============================================================================

create or replace function public._es_owner_rendiciones_apk()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select auth.uid() is not null
     and exists (
       select 1
       from auth.users u
       where u.id = auth.uid()
         and lower(coalesce(u.email, '')) = 'admin@sistema.com'
     );
$$;

revoke all on function public._es_owner_rendiciones_apk() from public, anon;
grant execute on function public._es_owner_rendiciones_apk() to authenticated;

-- -----------------------------------------------------------------------------
-- 1) Capacidad de Base de Datos y Storage (Free Plan: 500 MB DB / 1 GB Storage)
-- -----------------------------------------------------------------------------
create or replace function public.rendicion_app_admin_capacidad()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, storage, pg_catalog
as $$
declare
  v_db_bytes bigint;
  v_db_limit bigint := 524288000; -- 500 MB
  v_storage_bytes bigint;
  v_storage_limit bigint := 1073741824; -- 1 GB
  v_storage_files bigint;
  v_ren_storage_bytes bigint;
  v_ren_storage_files bigint;
  v_top_tablas jsonb;
begin
  if not public._es_owner_rendiciones_apk() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  v_db_bytes := pg_database_size(current_database());

  select
    coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0),
    count(*)
  into v_storage_bytes, v_storage_files
  from storage.objects o;

  select
    coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0),
    count(*)
  into v_ren_storage_bytes, v_ren_storage_files
  from storage.objects o
  where o.bucket_id = 'rendicion-evidencias';

  select coalesce(jsonb_agg(t), '[]'::jsonb)
  into v_top_tablas
  from (
    select
      c.relname as tabla,
      pg_total_relation_size(c.oid) as bytes,
      greatest(c.reltuples::bigint, 0) as filas
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
    order by pg_total_relation_size(c.oid) desc
    limit 8
  ) t;

  return jsonb_build_object(
    'db_bytes', v_db_bytes,
    'db_limit_bytes', v_db_limit,
    'db_pct', round((v_db_bytes::numeric / v_db_limit::numeric) * 100, 1),
    'storage_bytes', v_storage_bytes,
    'storage_limit_bytes', v_storage_limit,
    'storage_files', v_storage_files,
    'storage_pct', round((v_storage_bytes::numeric / v_storage_limit::numeric) * 100, 1),
    'rendiciones_storage_bytes', v_ren_storage_bytes,
    'rendiciones_storage_files', v_ren_storage_files,
    'total_rendiciones', (select count(*) from public.rendiciones),
    'total_items', (select count(*) from public.rendicion_items),
    'total_fotos', (select count(*) from public.rendicion_fotos),
    'top_tablas', v_top_tablas,
    'consultado_en', now()
  );
end;
$$;

revoke all on function public.rendicion_app_admin_capacidad() from public, anon;
grant execute on function public.rendicion_app_admin_capacidad() to authenticated;

-- -----------------------------------------------------------------------------
-- 2) Listar TODAS las rendiciones de todos los usuarios
-- -----------------------------------------------------------------------------
create or replace function public.rendicion_app_admin_listar(p_limit integer default 120)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 120), 300));
begin
  if not public._es_owner_rendiciones_apk() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(x order by x.created_at desc)
    from (
      select
        r.id,
        r.folio,
        'REN-' || extract(year from r.fecha_rendicion)::int || '-' || lpad(r.folio::text, 6, '0') as folio_texto,
        r.fecha_rendicion,
        r.estado,
        r.total,
        r.created_at,
        public.rendicion_cabecera_completa(r) as cabecera_completa,
        r.responsable_nombre,
        r.solicitante_tecnico_nombre,
        r.tecnico,
        u.nombre as creado_por_nombre,
        u.email as creado_por_correo,
        (select count(*) from public.rendicion_items i where i.rendicion_id = r.id) as items,
        (select count(*) from public.rendicion_fotos f where f.rendicion_id = r.id) as fotos,
        coalesce((select sum(coalesce(f.bytes, 0)) from public.rendicion_fotos f where f.rendicion_id = r.id), 0) as fotos_bytes,
        (
          select t.numero
          from public.postventa_rendicion_vinculos v
          join public.tms_postventa_tickets t on t.id = v.ticket_id
          where v.rendicion_id = r.id
          order by v.creado_en desc
          limit 1
        ) as ticket_numero,
        (
          select t.cliente
          from public.postventa_rendicion_vinculos v
          join public.tms_postventa_tickets t on t.id = v.ticket_id
          where v.rendicion_id = r.id
          order by v.creado_en desc
          limit 1
        ) as ticket_cliente
      from public.rendiciones r
      left join public.tms_usuarios u on u.id = r.creado_por_usuario_id
      order by r.created_at desc
      limit v_limit
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.rendicion_app_admin_listar(integer) from public, anon;
grant execute on function public.rendicion_app_admin_listar(integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 3) Eliminar cualquier rendición + devolver paths de Storage para liberar peso
-- -----------------------------------------------------------------------------
create or replace function public.rendicion_app_admin_eliminar(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_folio_texto text;
  v_paths jsonb;
begin
  if not public._es_owner_rendiciones_apk() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select 'REN-' || extract(year from r.fecha_rendicion)::int || '-' || lpad(r.folio::text, 6, '0')
  into v_folio_texto
  from public.rendiciones r
  where r.id = p_id;

  if v_folio_texto is null then
    raise exception 'Rendición no encontrada';
  end if;

  select coalesce(jsonb_agg(f.storage_path), '[]'::jsonb)
  into v_paths
  from public.rendicion_fotos f
  where f.rendicion_id = p_id
    and f.storage_path is not null;

  delete from public.rendicion_avisos_pendientes where rendicion_id = p_id;
  delete from public.rendicion_public_log where rendicion_id = p_id;
  delete from public.postventa_rendicion_vinculos where rendicion_id = p_id;
  delete from public.rendicion_fotos where rendicion_id = p_id;
  delete from public.rendicion_items where rendicion_id = p_id;
  delete from public.rendiciones where id = p_id;

  return jsonb_build_object(
    'ok', true,
    'deleted_id', p_id,
    'folio_texto', v_folio_texto,
    'storage_paths', v_paths
  );
end;
$$;

revoke all on function public.rendicion_app_admin_eliminar(uuid) from public, anon;
grant execute on function public.rendicion_app_admin_eliminar(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4) Permitir al propietario inspeccionar el detalle de cualquier rendición
-- -----------------------------------------------------------------------------
create or replace function public.rendicion_app_detalle(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ctx record;
  v_result jsonb;
begin
  select * into v_ctx from public._rendicion_app_contexto();
  select jsonb_build_object(
    'rendicion', (to_jsonb(r) - 'view_token_hash' - 'created_ip') || jsonb_build_object(
      'folio_texto', 'REN-' || extract(year from r.fecha_rendicion)::int || '-' || lpad(r.folio::text, 6, '0'),
      'cabecera_completa', public.rendicion_cabecera_completa(r)
    ),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.orden) from public.rendicion_items i where i.rendicion_id = r.id), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(jsonb_build_object(
                'id', f.id, 'item_id', f.item_id, 'storage_path', f.storage_path,
                'mime_type', f.mime_type, 'bytes', f.bytes, 'created_at', f.created_at) order by f.created_at)
              from public.rendicion_fotos f where f.rendicion_id = r.id), '[]'::jsonb)
  ) into v_result
  from public.rendiciones r
  where r.id = p_id
    and (r.creado_por_usuario_id = v_ctx.usuario_id or public._es_owner_rendiciones_apk());

  if v_result is null then
    raise exception 'Rendición no encontrada';
  end if;
  return v_result;
end;
$$;
