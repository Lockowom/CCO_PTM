-- Reglas preventivas de salud y capacidad para mantener CCO dentro del plan
-- Free de Supabase sin borrar datos de negocio ni sensibles:
--   1. Autovacuum más agresivo en tablas de alta rotación (system_logs,
--      notificacion, tms_inventario_general) para reciclar espacio sin bloat.
--   2. Ampliar vacuum-analyze-weekly para incluir system_logs, notificacion,
--      tms_inventario_general y bi_inventario.dim_producto.
--   3. Retención de 14 días en cron.job_run_details (evita crecimiento infinito
--      del historial interno de pg_cron).
--   4. Retención de 90 días solo para notificaciones ya LEÍDAS (nunca borra
--      pendientes).
--   5. Monitor diario de capacidad: avisa in-app a admin@sistema.com si la BD
--      supera 375 MB (75% de 500 MB) o Storage supera 768 MB (75% de 1 GB),
--      máximo 1 aviso cada 7 días.

begin;

-- ---------------------------------------------------------------------------
-- 1. Autovacuum más frecuente en tablas de alta rotación (0 filas borradas)
-- ---------------------------------------------------------------------------
alter table public.system_logs
  set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);

alter table public.notificacion
  set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);

alter table public.tms_inventario_general
  set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);

-- ---------------------------------------------------------------------------
-- 2. Diagnóstico rápido + alerta preventiva de capacidad (BD y Storage)
-- ---------------------------------------------------------------------------
create or replace function public.admin_db_health_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_db_mb numeric;
  v_storage_mb numeric;
  v_storage_files bigint;
  v_top jsonb;
begin
  if not coalesce(public.usuario_tiene_algun_permiso(array['admin_monitor', 'manage_cleanup']), false) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select round(pg_database_size(current_database()) / 1048576.0, 2) into v_db_mb;
  select count(*), round(coalesce(sum((metadata ->> 'size')::bigint), 0) / 1048576.0, 2)
  into v_storage_files, v_storage_mb
  from storage.objects;

  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_top from (
    select schemaname || '.' || relname as tabla,
           n_live_tup as filas,
           round(pg_total_relation_size(relid) / 1048576.0, 2) as total_mb
    from pg_stat_user_tables
    order by pg_total_relation_size(relid) desc
    limit 8
  ) x;

  return jsonb_build_object(
    'db_mb', v_db_mb,
    'db_limit_mb', 500,
    'db_pct', round((v_db_mb / 500.0) * 100, 1),
    'storage_mb', v_storage_mb,
    'storage_limit_mb', 1024,
    'storage_pct', round((v_storage_mb / 1024.0) * 100, 1),
    'storage_files', v_storage_files,
    'top_tables', v_top
  );
end $$;
revoke all on function public.admin_db_health_summary() from public, anon;
grant execute on function public.admin_db_health_summary() to authenticated;

create or replace function public._verificar_capacidad_supabase()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_db_mb numeric;
  v_storage_mb numeric;
  v_admin_id uuid;
  v_reciente boolean;
  v_alertas text[] := '{}';
begin
  select round(pg_database_size(current_database()) / 1048576.0, 2) into v_db_mb;
  select round(coalesce(sum((metadata ->> 'size')::bigint), 0) / 1048576.0, 2)
  into v_storage_mb
  from storage.objects;

  if v_db_mb >= 375 then
    v_alertas := array_append(v_alertas, 'Base de datos en ' || v_db_mb || ' MB / 500 MB');
  end if;
  if v_storage_mb >= 768 then
    v_alertas := array_append(v_alertas, 'Storage en ' || v_storage_mb || ' MB / 1.024 MB');
  end if;

  if array_length(v_alertas, 1) is null then
    return jsonb_build_object('ok', true, 'alerta', false, 'db_mb', v_db_mb, 'storage_mb', v_storage_mb);
  end if;

  select id into v_admin_id
  from public.tms_usuarios
  where lower(email) = 'admin@sistema.com' and activo is true
  limit 1;

  if v_admin_id is null then
    return jsonb_build_object('ok', true, 'alerta', false, 'motivo', 'sin_admin');
  end if;

  select exists (
    select 1 from public.notificacion
    where destinatario_id = v_admin_id
      and coalesce(payload ->> 'tipo', '') = 'ALERTA_CAPACIDAD_SUPABASE'
      and creado_en > now() - interval '7 days'
  ) into v_reciente;

  if not v_reciente then
    insert into public.notificacion (canal, destinatario_id, titulo, mensaje, payload)
    values (
      'in-app',
      v_admin_id,
      'Alerta de capacidad Supabase (≥75%)',
      array_to_string(v_alertas, ' · ') || '. Revisa limpieza/compactación.',
      jsonb_build_object(
        'tipo', 'ALERTA_CAPACIDAD_SUPABASE',
        'route', '/admin/observability',
        'db_mb', v_db_mb,
        'storage_mb', v_storage_mb
      )
    );
  end if;

  return jsonb_build_object('ok', true, 'alerta', not v_reciente, 'db_mb', v_db_mb, 'storage_mb', v_storage_mb);
end $$;
revoke all on function public._verificar_capacidad_supabase() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Jobs programados de mantenimiento preventivo (pg_cron)
-- ---------------------------------------------------------------------------
do $$
begin
  -- Ampliar VACUUM ANALYZE semanal a tablas de alta rotación
  if exists (select 1 from cron.job where jobname = 'vacuum-analyze-weekly') then
    perform cron.unschedule('vacuum-analyze-weekly');
  end if;
  perform cron.schedule(
    'vacuum-analyze-weekly',
    '0 4 * * 0',
    'VACUUM ANALYZE public.system_logs, public.notificacion, public.tms_inventario_general, bi_inventario.dim_producto, public.wms_ubicaciones, public.tms_nv_diarias, public.tms_matriz_codigos, public.tms_partidas, public.tms_direcciones, public.tms_control_despacho'
  );

  -- Limpiar historial de ejecuciones de pg_cron mayor a 14 días
  if exists (select 1 from cron.job where jobname = 'cleanup-cron-history-14d') then
    perform cron.unschedule('cleanup-cron-history-14d');
  end if;
  perform cron.schedule(
    'cleanup-cron-history-14d',
    '45 3 * * 0',
    $job$DELETE FROM cron.job_run_details WHERE end_time < NOW() - INTERVAL '14 days'$job$
  );

  -- Limpiar solo notificaciones YA LEÍDAS con más de 90 días (nunca borra pendientes)
  if exists (select 1 from cron.job where jobname = 'cleanup-notificaciones-leidas-90d') then
    perform cron.unschedule('cleanup-notificaciones-leidas-90d');
  end if;
  perform cron.schedule(
    'cleanup-notificaciones-leidas-90d',
    '50 3 * * 0',
    $job$DELETE FROM public.notificacion WHERE estado = 'leido' AND creado_en < NOW() - INTERVAL '90 days'$job$
  );

  -- Watchdog diario de capacidad (avisa al 75% de BD o Storage)
  if exists (select 1 from cron.job where jobname = 'monitor-capacidad-supabase') then
    perform cron.unschedule('monitor-capacidad-supabase');
  end if;
  perform cron.schedule(
    'monitor-capacidad-supabase',
    '15 4 * * *',
    'select public._verificar_capacidad_supabase();'
  );
end $$;

commit;
