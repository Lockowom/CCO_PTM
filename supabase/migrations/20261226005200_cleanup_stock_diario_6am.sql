-- Limpieza automática diaria de stock (Lotes/Partidas, Series y Farmapack)
-- a las 06:00 AM hora de Chile (America/Santiago), contemplando cambio de hora
-- verano/invierno (UTC-3 / UTC-4) sin generar bloat (TRUNCATE).

create or replace function public._limpiar_stock_diario_6am()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now_cl timestamp := now() at time zone 'America/Santiago';
  v_hora_cl integer := extract(hour from v_now_cl)::integer;
  v_corte_hoy timestamptz := (date_trunc('day', v_now_cl) + interval '6 hours') at time zone 'America/Santiago';
  v_limpiadas text[] := array[]::text[];
  v_omitidas text[] := array[]::text[];
  v_tabla text;
  v_ya_cargada boolean;
begin
  -- pg_cron corre en UTC (09:00 y 10:00 UTC); solo ejecutar cuando en Chile sean las 06:xx.
  if v_hora_cl <> 6 then
    return jsonb_build_object(
      'ok', true,
      'skipped', true,
      'reason', 'fuera_de_ventana_6am_chile',
      'hora_chile', v_hora_cl
    );
  end if;

  foreach v_tabla in array array['tms_partidas', 'tms_series', 'tms_farmapack'] loop
    select exists(
      select 1
      from public.tms_historial_cargas h
      where h.tabla_destino = v_tabla
        and h.fecha_carga >= v_corte_hoy
    ) into v_ya_cargada;

    if v_ya_cargada then
      v_omitidas := array_append(v_omitidas, v_tabla);
    else
      execute format('truncate table public.%I', v_tabla);
      v_limpiadas := array_append(v_limpiadas, v_tabla);
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'skipped', false,
    'hora_chile', to_char(v_now_cl, 'YYYY-MM-DD HH24:MI:SS'),
    'limpiadas', v_limpiadas,
    'omitidas', v_omitidas
  );
end;
$$;

revoke all on function public._limpiar_stock_diario_6am() from public, anon, authenticated;

-- Reemplaza el job si ya existiera (idempotente)
do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname = 'cleanup-stock-diario-6am-cl';
  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;
  -- Corre a las 09:00 UTC (06:00 Chile verano) y 10:00 UTC (06:00 Chile invierno);
  -- la función verifica la hora real en America/Santiago.
  perform cron.schedule(
    'cleanup-stock-diario-6am-cl',
    '0 9,10 * * *',
    'select public._limpiar_stock_diario_6am();'
  );
end $$;
