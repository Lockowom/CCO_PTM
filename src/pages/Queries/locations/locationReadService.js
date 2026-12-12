import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';

// ABS pertenece al SKU, incluso cuando no tiene una ubicación vigente.
export function fetchSkuRotation(codigo) {
  return supabase.from('wms_sku_rotacion').select('codigo, abs_categoria, rotacion').eq('codigo', codigo).maybeSingle();
}

export async function fetchProductCubing(codigo, signal) {
  const result = await withTimeout(supabase.from('tms_pesos').select('codigo_producto,largo,ancho,alto,peso_unitario,updated_at').eq('codigo_producto', codigo).maybeSingle(), { signal, label: 'Cubicaje del producto' });
  if (result.error) throw result.error;
  return result.data;
}

export async function fetchCurrentCapacities({ signal, onlyValid = true } = {}) {
  const rows = [];
  let after = null;
  for (;;) {
    let query = supabase.from('wms_ubicacion_capacidad_actual').select('id,ubicacion_id,verificacion_id,largo_libre_cm,ancho_libre_cm,alto_libre_cm,peso_libre_kg,vigente_hasta,vigencia_declarada,nota,revision,creado_en').order('ubicacion_id').limit(300);
    if (onlyValid) query = query.eq('vigencia_declarada', true);
    if (after) query = query.gt('ubicacion_id', after);
    const { data, error } = await withTimeout(query, { signal, label: 'Capacidad declarada' });
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 300) return rows;
    after = data[data.length - 1].ubicacion_id;
  }
}

// Fuente del catálogo: no usa el plano estático ni interpreta reservas o stock ERP.
export async function fetchLocationCatalog({ signal } = {}) {
  const rows = [];
  const pageSize = 500;
  let after = null;
  for (;;) {
    let query = supabase.from('wms_ubicaciones_maestras')
      .select('id,ubicacion,descripcion,activo,tipo_uso,es_ubicacion_abs,actualizado_en')
      .order('id').limit(pageSize);
    if (after) query = query.gt('id', after);
    const { data, error } = await withTimeout(query, { signal, label: 'Catálogo de ubicaciones' });
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
    after = data[data.length - 1].id;
  }
}

export const OBSERVATION_PAGE_SIZE = 25;

function withHistoryCursor(query, cursor) {
  if (!cursor) return query;
  if (!/^\d{4}-\d\d-\d\dT[\d:.+-]+(?:Z)?$/.test(cursor.creado_en || '') || !/^[0-9a-f-]{36}$/i.test(cursor.id || '')) throw new Error('No se puede continuar la paginación con el último registro.');
  return query.or(`creado_en.lt.${cursor.creado_en},and(creado_en.eq.${cursor.creado_en},id.lt.${cursor.id})`);
}

// La clave compuesta evita repetir o saltar eventos con la misma fecha.
export async function fetchObservationPage({ locationId, unitId, cursor }) {
  if (Boolean(locationId) === Boolean(unitId)) throw new Error('Selecciona una ubicación o unidad para consultar.');
  let query = supabase.from('wms_ubicacion_observaciones')
    .select('id,estado,codigo_sku,partida,serie,observacion,creado_en,creado_por,wms_unidades_logisticas_registro(codigo),wms_ubicaciones_maestras(ubicacion)')
    .eq(locationId ? 'ubicacion_id' : 'unidad_id', locationId || unitId)
    .order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(OBSERVATION_PAGE_SIZE);
  query = withHistoryCursor(query, cursor);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function fetchFindingPage({ findingId, cursor, filters = {}, signal } = {}) {
  const events = Boolean(findingId);
  let query = supabase.from(events ? 'wms_ubicacion_hallazgos_eventos' : 'wms_ubicacion_hallazgos_consulta')
    .select(events ? 'id,accion,detalle,creado_en,creado_por' : 'id,ubicacion_id,ubicacion,tipo,severidad,descripcion,codigo_sku,creado_en,creado_por,ultimo_estado_documentado,fecha_ultimo_estado,regla_clave,estado_observacion,ultima_deteccion,detecciones');
  if (events) query = query.eq('hallazgo_id', findingId);
  else {
    if (filters.ubicacion_id) query = query.eq('ubicacion_id', filters.ubicacion_id);
    if (filters.codigo_sku) query = query.eq('codigo_sku', filters.codigo_sku.trim().toUpperCase());
    if (filters.tipo) query = query.eq('tipo', filters.tipo);
    if (filters.severidad) query = query.eq('severidad', filters.severidad);
    if (filters.estado === 'PENDIENTES') query = query.in('ultimo_estado_documentado', ['ABIERTO', 'EN_REVISION', 'REABIERTO']);
    else if (filters.estado) query = query.eq('ultimo_estado_documentado', filters.estado);
  }
  query = withHistoryCursor(query.order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(OBSERVATION_PAGE_SIZE), cursor);
  const { data, error } = await withTimeout(query, { signal, label: 'Hallazgos de ubicaciones' });
  if (error) throw error;
  return events ? data || [] : (data || []).map((row) => ({ ...row, wms_ubicaciones_maestras: row.ubicacion ? { ubicacion: row.ubicacion } : null }));
}

export async function fetchUnitContentPage({ unitId, cursor }) {
  if (!unitId) throw new Error('Selecciona una unidad logística.');
  let query = supabase.from('wms_unidad_contenido_declaraciones')
    .select('id,unidad_id,accion,codigo_sku,partida,serie,nota,creado_en,creado_por')
    .eq('unidad_id', unitId).order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(OBSERVATION_PAGE_SIZE);
  query = withHistoryCursor(query, cursor);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

// El historial maestro usa ID bigint secuencial, no UUID.
export async function fetchMasterLocationHistoryPage({ locationId, cursor }) {
  if (!locationId) throw new Error('Selecciona una ubicación.');
  let query = supabase.from('wms_ubicaciones_maestras_historial')
    .select('id,accion,actor_nombre,creado_en,datos_anteriores,datos_nuevos')
    .eq('ubicacion_maestra_id', locationId).order('id', { ascending: false }).limit(OBSERVATION_PAGE_SIZE);
  if (cursor != null) {
    if ((typeof cursor === 'number' && !Number.isSafeInteger(cursor)) || !/^\d{1,19}$/.test(String(cursor))) throw new Error('No se puede continuar: identificador de auditoría fuera de precisión segura.');
    query = query.lt('id', String(cursor));
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function fetchVerificationPage({ locationId, cursor }) {
  let query = supabase.from('wms_ubicacion_verificaciones')
    .select('id,alcance,resultado,declaracion,creado_en,creado_por,wms_ubicacion_verificacion_observaciones(observacion_id)')
    .eq('ubicacion_id', locationId).order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(OBSERVATION_PAGE_SIZE);
  query = withHistoryCursor(query, cursor);
  const { data, error } = await withTimeout(query, { label: 'Verificaciones de ubicación' });
  if (error) throw error;
  return data || [];
}

// Cada fuente de auditoría mantiene sus propias políticas RLS y su procedencia.
export async function fetchSkuLocationHistory(codigo) {
  const sku = String(codigo || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{1,100}$/.test(sku)) throw new Error('Ingresa un código SKU exacto válido.');
  const [before, after, visual] = await Promise.all([
    supabase.from('wms_ubicaciones_historial').select('id,accion,datos_anteriores,datos_nuevos,actor_nombre,creado_en')
      .eq('datos_anteriores->>codigo', sku).order('creado_en', { ascending: false }).limit(100),
    supabase.from('wms_ubicaciones_historial').select('id,accion,datos_anteriores,datos_nuevos,actor_nombre,creado_en')
      .eq('datos_nuevos->>codigo', sku).order('creado_en', { ascending: false }).limit(100),
    supabase.from('wms_putaway_ubicaciones_historial').select('id,accion,ubicacion_anterior,ubicacion_nueva,actor_nombre,creado_en')
      .eq('codigo', sku).order('creado_en', { ascending: false }).limit(100)
  ]);
  for (const result of [before, after, visual]) if (result.error) throw result.error;
  const unique = new Map();
  for (const row of [...(before.data || []), ...(after.data || [])]) {
    unique.set(`wms:${row.id}`, {
      key: `wms:${row.id}`, fuente: 'Inventario WMS / Put Away', accion: row.accion,
      anterior: row.datos_anteriores?.ubicacion, nueva: row.datos_nuevos?.ubicacion,
      actor: row.actor_nombre, fecha: row.creado_en
    });
  }
  for (const row of visual.data || []) unique.set(`visual:${row.id}`, {
    key: `visual:${row.id}`, fuente: 'Put Away visual anterior', accion: row.accion,
    anterior: row.ubicacion_anterior, nueva: row.ubicacion_nueva, actor: row.actor_nombre, fecha: row.creado_en
  });
  return [...unique.values()].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}
