-- Interruptor controlado para iniciar el conteo diario de quiebre de stock
-- en bi_inventario.fact_stock_diario.
--
-- Queda APAGADO por defecto (SNAPSHOT_DIARIO_ACTIVO = 0). El cron diario corre
-- en modo inactivo y no inserta filas hasta que admin@sistema.com presione
-- "Iniciar conteo diario" en Inventario → Indicadores de Inventario.

begin;

insert into bi_inventario.config_kpi (owner_uid, codigo, valor_numerico, valor_texto, descripcion)
values
  (
    'c12e2286-9619-445e-afe4-e9aefc51996c',
    'SNAPSHOT_DIARIO_ACTIVO',
    0,
    null,
    '1 = captura diaria de stock activa; 0 = en pausa hasta iniciar conteo oficial'
  ),
  (
    'c12e2286-9619-445e-afe4-e9aefc51996c',
    'SNAPSHOT_DIARIO_INICIO',
    null,
    null,
    'Fecha/hora en que se inició oficialmente el conteo diario de días sin stock'
  )
on conflict (owner_uid, codigo) do nothing;

create or replace function bi_inventario.capturar_snapshot_stock_diario(p_forzar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner constant uuid := 'c12e2286-9619-445e-afe4-e9aefc51996c';
  v_activo numeric := 0;
  v_hoy date := (now() at time zone 'America/Santiago')::date;
  v_filas integer := 0;
begin
  select coalesce(valor_numerico, 0) into v_activo
  from bi_inventario.config_kpi
  where owner_uid = v_owner and codigo = 'SNAPSHOT_DIARIO_ACTIVO';

  if not p_forzar and coalesce(v_activo, 0) <> 1 then
    return jsonb_build_object('ok', true, 'capturado', false, 'motivo', 'en_pausa');
  end if;

  with src as (
    select
      coalesce(m.sku_canonico, upper(btrim(r.codigo_producto))) as sku_canonico,
      sum(coalesce(r.disponible, 0)) as disponible,
      sum(coalesce(r.reserva, 0)) as reserva,
      sum(coalesce(r.transitoria, 0)) as transitoria,
      sum(coalesce(r.consignacion, 0)) as consignacion,
      sum(coalesce(r.stock_total, 0)) as stock_total
    from public.tms_inventario_resumen r
    left join bi_inventario.map_sku_equivalencia m
      on m.owner_uid = v_owner
     and m.activo is true
     and upper(btrim(m.sku_origen)) = upper(btrim(r.codigo_producto))
    where nullif(btrim(coalesce(r.codigo_producto, '')), '') is not null
    group by 1
  )
  insert into bi_inventario.fact_stock_diario (
    owner_uid,
    fecha,
    sku_canonico,
    bodega,
    disponible,
    reserva,
    transitoria,
    consignacion,
    stock_total,
    bloqueado,
    costo_unitario,
    valor_inventario,
    fuente,
    fecha_corte
  )
  select
    v_owner,
    v_hoy,
    s.sku_canonico,
    'CONSOLIDADO',
    s.disponible,
    s.reserva,
    s.transitoria,
    s.consignacion,
    s.stock_total,
    0,
    coalesce(p.costo_unitario, 0),
    s.stock_total * coalesce(p.costo_unitario, 0),
    'CCO_SNAPSHOT_DIARIO',
    v_hoy
  from src s
  left join bi_inventario.dim_producto p
    on p.owner_uid = v_owner and p.sku_canonico = s.sku_canonico
  on conflict (owner_uid, fecha, sku_canonico, bodega, fuente) do update set
    disponible = excluded.disponible,
    reserva = excluded.reserva,
    transitoria = excluded.transitoria,
    consignacion = excluded.consignacion,
    stock_total = excluded.stock_total,
    costo_unitario = excluded.costo_unitario,
    valor_inventario = excluded.valor_inventario,
    fecha_corte = excluded.fecha_corte;

  get diagnostics v_filas = row_count;
  return jsonb_build_object('ok', true, 'capturado', true, 'fecha', v_hoy, 'filas', v_filas);
end $$;
revoke all on function bi_inventario.capturar_snapshot_stock_diario(boolean) from public, anon, authenticated;

create or replace function public.bi_inv_snapshot_estado()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner constant uuid := 'c12e2286-9619-445e-afe4-e9aefc51996c';
  v_activo boolean := false;
  v_inicio text;
  v_dias integer := 0;
  v_ultimo date;
  v_ultima_filas integer := 0;
begin
  if auth.uid() is distinct from v_owner then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select coalesce(valor_numerico, 0) = 1 into v_activo
  from bi_inventario.config_kpi
  where owner_uid = v_owner and codigo = 'SNAPSHOT_DIARIO_ACTIVO';

  select valor_texto into v_inicio
  from bi_inventario.config_kpi
  where owner_uid = v_owner and codigo = 'SNAPSHOT_DIARIO_INICIO';

  select count(distinct fecha), max(fecha)
  into v_dias, v_ultimo
  from bi_inventario.fact_stock_diario
  where owner_uid = v_owner and fuente = 'CCO_SNAPSHOT_DIARIO';

  if v_ultimo is not null then
    select count(*) into v_ultima_filas
    from bi_inventario.fact_stock_diario
    where owner_uid = v_owner and fuente = 'CCO_SNAPSHOT_DIARIO' and fecha = v_ultimo;
  end if;

  return jsonb_build_object(
    'activo', coalesce(v_activo, false),
    'iniciado_en', v_inicio,
    'dias_acumulados', coalesce(v_dias, 0),
    'ultimo_snapshot', v_ultimo,
    'ultima_cantidad', coalesce(v_ultima_filas, 0)
  );
end $$;
revoke all on function public.bi_inv_snapshot_estado() from public, anon;
grant execute on function public.bi_inv_snapshot_estado() to authenticated;

create or replace function public.bi_inv_snapshot_toggle(p_activo boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner constant uuid := 'c12e2286-9619-445e-afe4-e9aefc51996c';
  v_ahora text := to_char(now() at time zone 'America/Santiago', 'YYYY-MM-DD');
  v_snap jsonb := null;
begin
  if auth.uid() is distinct from v_owner then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  insert into bi_inventario.config_kpi (owner_uid, codigo, valor_numerico, descripcion, actualizado_en)
  values (
    v_owner,
    'SNAPSHOT_DIARIO_ACTIVO',
    case when p_activo then 1 else 0 end,
    '1 = captura diaria de stock activa; 0 = en pausa hasta iniciar conteo oficial',
    now()
  )
  on conflict (owner_uid, codigo) do update
  set valor_numerico = excluded.valor_numerico, actualizado_en = now();

  if p_activo then
    insert into bi_inventario.config_kpi (owner_uid, codigo, valor_texto, descripcion, actualizado_en)
    values (
      v_owner,
      'SNAPSHOT_DIARIO_INICIO',
      v_ahora,
      'Fecha en que se inició oficialmente el conteo diario de días sin stock',
      now()
    )
    on conflict (owner_uid, codigo) do update
    set valor_texto = coalesce(bi_inventario.config_kpi.valor_texto, excluded.valor_texto),
        actualizado_en = now();

    -- Toma la primera fotografía del día al instante de activar el conteo.
    v_snap := bi_inventario.capturar_snapshot_stock_diario(true);
  end if;

  return public.bi_inv_snapshot_estado() || jsonb_build_object('captura_inmediata', v_snap);
end $$;
revoke all on function public.bi_inv_snapshot_toggle(boolean) from public, anon;
grant execute on function public.bi_inv_snapshot_toggle(boolean) to authenticated;

-- Cron diario a las 04:05 UTC (~01:05 Chile). Mientras SNAPSHOT_DIARIO_ACTIVO = 0
-- no escribe ninguna fila.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'bi-inventario-snapshot-diario') then
    perform cron.unschedule('bi-inventario-snapshot-diario');
  end if;
  perform cron.schedule(
    'bi-inventario-snapshot-diario',
    '5 4 * * *',
    'select bi_inventario.capturar_snapshot_stock_diario(false);'
  );
end $$;

commit;
