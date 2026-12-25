-- Optimización segura de almacenamiento en Supabase (0 filas borradas):
--   1. Elimina índices pesados con 0 usos en operación (trigram/búsqueda) e
--      índices B-Tree duplicados exactos sobre columnas que ya tienen UNIQUE.
--   2. Acota el snapshot diario de bi_inventario.fact_stock_diario a los SKU
--      críticos (es_critico = true o clase_abc IN ('A', 'B')), reduciendo el
--      crecimiento futuro de ~36 MB/mes a ~4 MB/mes.

begin;

-- ---------------------------------------------------------------------------
-- 1. Índices grandes sin uso (idx_scan = 0)
-- ---------------------------------------------------------------------------
drop index if exists public.idx_trgm_partidas_producto;
drop index if exists public.idx_trgm_series_producto;
drop index if exists public.idx_series_search;
drop index if exists public.idx_system_logs_auth_uid_created_at;
drop index if exists public.idx_trgm_matriz_producto;
drop index if exists public.idx_trgm_nv_cliente;
drop index if exists public.idx_trgm_nv_producto;
drop index if exists public.idx_inv_gen_cod;

-- ---------------------------------------------------------------------------
-- 2. Índices B-Tree duplicados exactos (ya cubiertos por restricción UNIQUE)
-- ---------------------------------------------------------------------------
drop index if exists public.idx_wms_layout_ubicacion;
drop index if exists public.idx_entregas_nv;
drop index if exists public.idx_usuarios_email;
drop index if exists public.idx_usuarios_auth_uid;
drop index if exists public.rendicion_items_report_idx;
drop index if exists public.ix_tms_operacion_bultos_operacion;
drop index if exists public.tms_devolucion_items_devolucion_idx;

-- ---------------------------------------------------------------------------
-- 3. Snapshot diario optimizado: solo SKU críticos (es_critico o clase A/B)
-- ---------------------------------------------------------------------------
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

  with criticos as (
    select p.sku_canonico, coalesce(p.costo_unitario, 0) as costo_unitario
    from bi_inventario.dim_producto p
    where p.owner_uid = v_owner
      and p.es_inventariable is true
      and (p.es_critico is true or p.clase_abc in ('A', 'B'))
  ),
  stock_actual as (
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
    c.sku_canonico,
    'CONSOLIDADO',
    coalesce(s.disponible, 0),
    coalesce(s.reserva, 0),
    coalesce(s.transitoria, 0),
    coalesce(s.consignacion, 0),
    coalesce(s.stock_total, 0),
    0,
    c.costo_unitario,
    coalesce(s.stock_total, 0) * c.costo_unitario,
    'CCO_SNAPSHOT_DIARIO',
    v_hoy
  from criticos c
  left join stock_actual s on s.sku_canonico = c.sku_canonico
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

commit;
