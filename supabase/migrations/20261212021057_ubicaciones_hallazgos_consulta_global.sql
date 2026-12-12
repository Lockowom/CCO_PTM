-- Lectura con los mismos permisos RLS de las tablas subyacentes (Postgres 15+).
-- Una nota no cambia el último estado documentado; no serializa acciones concurrentes.
create view public.wms_ubicacion_hallazgos_consulta
with (security_invoker = true, security_barrier = true) as
select h.id, h.ubicacion_id, m.ubicacion, h.codigo_sku, h.tipo, h.severidad,
       h.descripcion, h.creado_en, h.creado_por,
       coalesce(e.accion, 'ABIERTO') as ultimo_estado_documentado,
       e.creado_en as fecha_ultimo_estado, e.creado_por as autor_ultimo_estado
from public.wms_ubicacion_hallazgos h
left join public.wms_ubicaciones_maestras m on m.id = h.ubicacion_id
left join lateral (
  select accion, creado_en, creado_por
  from public.wms_ubicacion_hallazgos_eventos
  where hallazgo_id = h.id and accion in ('EN_REVISION', 'RESUELTO', 'REABIERTO')
  order by creado_en desc, id desc limit 1
) e on true;
revoke all on public.wms_ubicacion_hallazgos_consulta from public, anon, authenticated;
grant select on public.wms_ubicacion_hallazgos_consulta to authenticated;
comment on view public.wms_ubicacion_hallazgos_consulta is 'Último estado documentado bajo RLS; no verifica resolución física ni corrige inventario.';
