import { supabase } from '../../../supabase';
import { ESTADOS, ESTADO_MIGRACION, calcFechaCompromiso, soloFecha, sumaDias } from './dashHelpers';
import { Logger } from '../../../lib/logger';
import { WEEKLY_TREND_RELIABLE_FROM } from './weeklyTrendConfig';

const OPERACIONES_READ_VIEW = 'tms_operaciones_vigentes';
const CONSOLIDADO_KEYS_CACHE_TTL_MS = 60 * 1000;
const DASHBOARD_CACHE_TTL_MS = 45 * 1000;
const DASHBOARD_SESSION_CACHE_TTL_MS = 2 * 60 * 1000;
const DASHBOARD_SESSION_CACHE_PREFIX = 'cco:panel-dashboard:v2:';
const INCIDENCIAS_CACHE_TTL_MS = 15 * 1000;
const TV_ESTADOS_CACHE_TTL_MS = 10 * 1000;
let consolidadoKeysCache = { ts: 0, data: null, promise: null };
const dashboardCache = new Map();
const incidenciasCache = new Map();
const tvEstadosCache = new Map();

function hasFreshDashCacheValue(entry, ttlMs) {
  return (
    Boolean(entry) &&
    Object.prototype.hasOwnProperty.call(entry, 'value') &&
    Date.now() - entry.ts < ttlMs
  );
}

function getDashMapCache(cache, key, ttlMs) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.promise) return entry.promise;
  if (hasFreshDashCacheValue(entry, ttlMs)) return entry.value;
  cache.delete(key);
  return null;
}

function setDashMapCacheValue(cache, key, value) {
  cache.set(key, { ts: Date.now(), value });
  return value;
}

function setDashMapCachePromise(cache, key, promise) {
  cache.set(key, { ts: Date.now(), promise });
  return promise;
}

function readDashboardSessionCache(key) {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(`${DASHBOARD_SESSION_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    return hasFreshDashCacheValue(entry, DASHBOARD_SESSION_CACHE_TTL_MS) ? entry.value : null;
  } catch (_) {
    return null;
  }
}

function writeDashboardSessionCache(key, value) {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(
      `${DASHBOARD_SESSION_CACHE_PREFIX}${key}`,
      JSON.stringify({ ts: Date.now(), value })
    );
  } catch (_) {
    // Cachear es opcional: el dashboard debe continuar si el navegador no lo permite.
  }
}

function isTransientDashboardError(error) {
  const status = Number(error?.status || error?.statusCode || 0);
  return (
    [408, 429, 500, 502, 503, 504].includes(status) ||
    /network|fetch|timeout|connection pool|temporar/i.test(String(error?.message || error || ''))
  );
}

async function retryDashboardRead(fn, attempts = 3) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (!isTransientDashboardError(error) || attempt === attempts - 1) throw error;
      const delayMs = 250 * 2 ** attempt + Math.floor(Math.random() * 100);
      Logger.warn(error, {
        module: 'panel',
        screen: 'PanelDashboard',
        action: 'dashboard_retry',
        message: 'Reintento de carga del dashboard por error transitorio',
        attempt: attempt + 1,
        delayMs
      });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function dashDuration(startedAt) {
  return Math.round(Math.max(0, performance.now() - startedAt));
}

async function runDashboardRead(
  action,
  fn,
  { screen = 'PanelDashboard', payload = null, slowMs = 1200, message = '' } = {}
) {
  const startedAt = performance.now();
  try {
    const result = await fn();
    const durationMs = dashDuration(startedAt);
    if (durationMs >= slowMs) {
      Logger.performance({
        module: 'panel',
        screen,
        action,
        message: message || `Operacion lenta del dashboard: ${action}`,
        durationMs,
        status: 'ok',
        payload
      });
    }
    return result;
  } catch (error) {
    Logger.error(error, {
      module: 'panel',
      screen,
      action,
      message: `Fallo operacion de dashboard: ${action}`,
      durationMs: dashDuration(startedAt),
      status: 'error',
      payload
    });
    throw error;
  }
}

function fechaAprobEfectiva(r) {
  return r.fecha_aprobacion_real || r.fecha_aprobacion || null;
}

// ¿La NV cae dentro del rango de fechas del dashboard, por su fecha de
// aprobación efectiva (real > sistema)?
function dentroRangoAprob(r, from, to) {
  if (!from || !to) return true;
  const f = fechaAprobEfectiva(r);
  if (!f) return false;
  const key = String(f).slice(0, 10);
  return key >= from && key <= to;
}

// Días entre dos fechas (b - a). Descarta nulos, fechas inválidas, negativos
// y outliers > 365 días (datos sucios) para no contaminar los promedios.
function diffDias(a, b) {
  if (!a || !b) return null;
  const t1 = new Date(a).getTime();
  const t2 = new Date(b).getTime();
  if (isNaN(t1) || isNaN(t2)) return null;
  const d = (t2 - t1) / (1000 * 60 * 60 * 24);
  if (d < 0 || d > 365) return null;
  return d;
}

// Tiempos de ciclo a partir de las columnas de fecha por estado (no del AUDIT).
function calcularTiemposCiclo(rows) {
  const etapasDef = [
    {
      nombre: 'En Proceso → Shipping',
      from: (r) => fechaAprobEfectiva(r),
      to: (r) => r.fecha_shipping
    },
    { nombre: 'Shipping → En Ruta', from: (r) => r.fecha_shipping, to: (r) => r.fecha_en_ruta },
    { nombre: 'En Ruta → Entregado', from: (r) => r.fecha_en_ruta, to: (r) => r.fecha_entregado }
  ];
  const etapas = etapasDef.map((def) => {
    let sum = 0,
      n = 0;
    rows.forEach((r) => {
      const d = diffDias(def.from(r), def.to(r));
      if (d !== null) {
        sum += d;
        n++;
      }
    });
    return { nombre: def.nombre, dias: n > 0 ? +(sum / n).toFixed(1) : null, n };
  });

  // Lead time total: aprobación → entregado (fallback: despacho).
  let ltSum = 0,
    ltN = 0;
  rows.forEach((r) => {
    const fin = r.fecha_entregado || r.fecha_despacho;
    const d = diffDias(fechaAprobEfectiva(r), fin);
    if (d !== null) {
      ltSum += d;
      ltN++;
    }
  });
  const leadTimeTotal = ltN > 0 ? +(ltSum / ltN).toFixed(1) : null;

  // Cuello de botella: etapa con mayor promedio de días.
  const conDatos = etapas.filter((e) => e.dias !== null);
  const cuelloBotella =
    conDatos.length > 0 ? conDatos.reduce((max, e) => (e.dias > max.dias ? e : max)) : null;

  return {
    etapas,
    leadTimeTotal,
    leadTimeTotalN: ltN,
    cuelloBotella: cuelloBotella ? { nombre: cuelloBotella.nombre, dias: cuelloBotella.dias } : null
  };
}

const ESTADOS_DESCARTADOS = ['NULA', 'REFACTURADO', 'RECHAZADO'];

// Migración estados viejos → nuevos: reusa la SSOT. `normalizaEstado` conserva
// null (a diferencia de `normEstado`) porque varios cálculos lo esperan.
function normalizaEstado(estado) {
  if (!estado) return estado;
  return ESTADO_MIGRACION[estado] || estado;
}

const ESTADOS_PRE_SHIPPING = [ESTADOS.EN_PROCESO];
const ESTADOS_ACTIVOS = [ESTADOS.EN_PROCESO, ESTADOS.SHIPPING, ESTADOS.EN_RUTA];
const ESTADOS_DESPACHADOS = [ESTADOS.EN_RUTA, ESTADOS.ENTREGADO];
const ESTADOS_ENTREGADOS = [ESTADOS.ENTREGADO];
const ESTADOS_FLUJO = [ESTADOS.EN_PROCESO, ESTADOS.SHIPPING, ESTADOS.EN_RUTA, ESTADOS.ENTREGADO];

const ESTADOS_VALIDOS = [...ESTADOS_FLUJO, 'NULA', 'REFACTURADO', 'RECHAZADO'];

// Fecha en que la NV dejó "En Proceso" (cambió a CUALQUIER otro estado).
function fechaSalidaProceso(r) {
  return r.fecha_shipping || r.fecha_en_ruta || r.fecha_entregado || r.fecha_despacho || null;
}

// Fecha promesa efectiva para logística: MAX(compromiso, aprobación).
function fechaPromesaEfectiva(r) {
  const comp =
    r.fecha_compromiso || calcFechaCompromiso(r.fecha_aprobacion, r.fecha_aprobacion_real);
  if (!comp) return null;
  const aprob = fechaAprobEfectiva(r);
  const pausaDias = Math.ceil(Math.max(0, Number(r.shipping_pausa_total_segundos) || 0) / 86400);
  const ajustarPausa = (fecha) =>
    pausaDias > 0 ? sumaDias(String(fecha).slice(0, 10), pausaDias) : String(fecha).slice(0, 10);
  if (!aprob) return { fecha: ajustarPausa(comp), diasAtraso: 0, pausaDias };
  const compMs = new Date(comp).getTime();
  const aprobMs = new Date(aprob).getTime();
  if (aprobMs > compMs) {
    const diasAtraso = Math.round((aprobMs - compMs) / (1000 * 60 * 60 * 24));
    return { fecha: ajustarPausa(aprob.split('T')[0]), diasAtraso, pausaDias };
  }
  return { fecha: ajustarPausa(comp), diasAtraso: 0, pausaDias };
}

function esPausaSlaActiva(r) {
  return Boolean(r?.shipping_subestado) && r?.shipping_pausa_elegible_sla === true;
}

function evaluaFillRate(r, hoyMs) {
  if (ESTADOS_DESCARTADOS.includes(r.estado || '')) return null;
  if (esPausaSlaActiva(r)) return null;
  const promesa = fechaPromesaEfectiva(r);
  if (!promesa) return null;
  const comp = new Date(promesa.fecha + 'T23:59:59').getTime();

  if (ESTADOS_PRE_SHIPPING.includes(r.estado || '')) {
    return hoyMs > comp ? false : null;
  }

  const salida = fechaSalidaProceso(r);
  if (!salida) return null;
  return new Date(salida).getTime() <= comp;
}

// Devuelve el lunes (YYYY-MM-DD) de la semana de `fechaStr`.
function inicioSemana(fechaStr) {
  const d = new Date(fechaStr + 'T12:00:00');
  if (isNaN(d.getTime())) return '';
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.getFullYear(), d.getMonth(), diff);
  if (isNaN(monday.getTime())) return '';
  return monday.toISOString().split('T')[0];
}

function etiquetaSemana(week) {
  const monday = new Date(`${week}T12:00:00`);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const months = [
    'Ene',
    'Feb',
    'Mar',
    'Abr',
    'May',
    'Jun',
    'Jul',
    'Ago',
    'Sep',
    'Oct',
    'Nov',
    'Dic'
  ];
  const from = String(monday.getDate()).padStart(2, '0');
  const to = String(sunday.getDate()).padStart(2, '0');
  const fromMonth = months[monday.getMonth()];
  const toMonth = months[sunday.getMonth()];
  return fromMonth === toMonth
    ? `${from}–${to} ${fromMonth}`
    : `${from} ${fromMonth}–${to} ${toMonth}`;
}

// Dos cohortes distintas y deliberadas:
//  - aprobadasRows: entradas agrupadas por fecha de aprobación efectiva.
//  - entregadasRows: salidas agrupadas por fecha real de entrega.
// De este modo una semana puede entregar más de lo aprobado y evidenciar que
// se redujo la cola acumulada de semanas anteriores.
export function construirTendenciaSemanal(aprobadasRows, entregadasRows, ahoraMs = Date.now()) {
  const weeks = {};
  const ensureWeek = (weekKey) => {
    if (!weeks[weekKey]) {
      weeks[weekKey] = {
        aprobadas: 0,
        entregadas: 0,
        tardanza: [],
        fillrateOk: 0,
        fillrateTotal: 0
      };
    }
    return weeks[weekKey];
  };

  aprobadasRows.forEach((r) => {
    const fechaAprob = fechaAprobEfectiva(r);
    if (!fechaAprob) return;
    const fechaAprobDia = String(fechaAprob).slice(0, 10);
    if (fechaAprobDia < WEEKLY_TREND_RELIABLE_FROM) return;
    const weekKey = inicioSemana(fechaAprobDia);
    if (!weekKey) return;
    const week = ensureWeek(weekKey);
    week.aprobadas += 1;
    const fr = evaluaFillRate(r, ahoraMs);
    if (fr !== null) {
      week.fillrateTotal += 1;
      if (fr) week.fillrateOk += 1;
    }
    if (r.fecha_despacho) {
      const promesa = fechaPromesaEfectiva(r);
      if (promesa) {
        const tardDays =
          (new Date(r.fecha_despacho).getTime() - new Date(promesa.fecha).getTime()) /
          (1000 * 60 * 60 * 24);
        if (tardDays > 0 && tardDays <= 30) week.tardanza.push(tardDays);
      }
    }
  });

  entregadasRows.forEach((r) => {
    if (!r.fecha_entregado) return;
    const fechaEntregaDia = String(r.fecha_entregado).slice(0, 10);
    if (fechaEntregaDia < WEEKLY_TREND_RELIABLE_FROM) return;
    const weekKey = inicioSemana(fechaEntregaDia);
    if (!weekKey) return;
    ensureWeek(weekKey).entregadas += 1;
  });

  return Object.entries(weeks)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, data]) => {
      const tardanza =
        data.tardanza.length > 0
          ? +(data.tardanza.reduce((sum, value) => sum + value, 0) / data.tardanza.length).toFixed(
              1
            )
          : 0;
      const fillRate =
        data.fillrateTotal > 0 ? +((data.fillrateOk / data.fillrateTotal) * 100).toFixed(1) : 0;
      return {
        semana: etiquetaSemana(week),
        semanaInicio: week,
        aprobadas: data.aprobadas,
        entregadas: data.entregadas,
        aprobadasDia: +(data.aprobadas / 5).toFixed(1),
        entregadasDia: +(data.entregadas / 5).toFixed(1),
        balanceCola: data.entregadas - data.aprobadas,
        tardanza,
        fillRate
      };
    });
}

function horasDesde(fechaStr) {
  if (!fechaStr) return 0;
  const ms = Date.now() - new Date(fechaStr).getTime();
  if (Number.isNaN(ms)) return 0;
  return ms / (1000 * 60 * 60);
}

function clasificarIncidencia(texto, observaciones = '') {
  const t = `${texto || ''} ${observaciones || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (t.includes('direccion') || t.includes('domicilio') || t.includes('contacto'))
    return 'direccion';
  if (
    t.includes('transport') ||
    t.includes('courier') ||
    t.includes('currier') ||
    t.includes('ruta') ||
    t.includes('flete')
  )
    return 'transporte';
  return 'otro';
}

const DASHBOARD_COLUMNS =
  'nv_ptm,nv_orange,nv_farmapack,varios,cliente,vendedor,transportista,estado,division,tipo_despacho,fecha_aprobacion,fecha_aprobacion_real,fecha_compromiso,fecha_despacho,fecha_facturacion,fecha_estado,fecha_registro_nv,fecha_shipping,fecha_en_ruta,fecha_entregado,fecha_en_proceso,incidencia,estado_incidencia,observaciones_incidencia,dias_incidencia,guia,factura,urgente,reabierta,motivo_reapertura,fecha_reapertura,shipping_subestado,shipping_pausa_desde,shipping_pausa_motivo,shipping_pausa_total_segundos,shipping_pausa_elegible_sla,incidencia_area,incidencia_origen';
const DELIVERY_EVENT_COLUMNS = 'nv_ptm,nv_orange,nv_farmapack,varios,fecha_entregado';

async function fetchAll(columns, dateFrom, dateTo) {
  const allRows = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    let query = supabase
      .from(OPERACIONES_READ_VIEW)
      .select(columns)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (dateFrom && dateTo) {
      query = query.or(
        `and(fecha_aprobacion_real.gte.${dateFrom},fecha_aprobacion_real.lte.${dateTo}),` +
          `and(fecha_aprobacion_real.is.null,fecha_aprobacion.gte.${dateFrom},fecha_aprobacion.lte.${dateTo})`
      );
    } else if (dateFrom) {
      query = query.or(
        `fecha_aprobacion_real.gte.${dateFrom},` +
          `and(fecha_aprobacion_real.is.null,fecha_aprobacion.gte.${dateFrom})`
      );
    } else if (dateTo) {
      query = query.or(
        `fecha_aprobacion_real.lte.${dateTo},` +
          `and(fecha_aprobacion_real.is.null,fecha_aprobacion.lte.${dateTo})`
      );
    }
    const { data, error } = await query;
    if (error) throw error;
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
}

// Lee eventos por su propia fecha. Es importante para indicadores de flujo:
// una entrega pertenece a la semana en que realmente se entregó, no a la
// semana en que la N.V. fue aprobada.
async function fetchAllByDate(columns, dateColumn, dateFrom, dateTo) {
  const allowedColumns = new Set(['fecha_entregado']);
  if (!allowedColumns.has(dateColumn)) throw new Error('Columna de evento no permitida.');
  const allRows = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    let query = supabase
      .from(OPERACIONES_READ_VIEW)
      .select(columns)
      .not(dateColumn, 'is', null)
      .order(dateColumn, { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (dateFrom) query = query.gte(dateColumn, dateFrom);
    if (dateTo) query = query.lte(dateColumn, dateTo);
    const { data, error } = await query;
    if (error) throw error;
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
}

// Valores CRUDOS en Supabase de los estados ACTIVOS (pendientes de avanzar).
const ESTADOS_DB_ACTIVOS = [
  ESTADOS.EN_PROCESO,
  'EN PROCESO',
  'P / VENDEDOR',
  'P / STOCK',
  'P / RETIRO',
  ESTADOS.SHIPPING,
  'SHIPPING',
  'EN SHIPPING',
  'Currier',
  'CURRIER',
  ESTADOS.EN_RUTA,
  'EN RUTA'
];

// Clave canal:nv de una fila cruda de `operaciones`.
function nvKey(r) {
  const canal = r.nv_ptm ? 'ptm' : r.nv_orange ? 'orange' : r.nv_farmapack ? 'farmapack' : 'varios';
  const nv = r.nv_ptm ? String(r.nv_ptm) : r.nv_orange || r.nv_farmapack || r.varios || '';
  return `${canal}:${nv}`;
}

// Safety-net local por si una consulta futura vuelve a apuntar a la tabla cruda.
function dedupePorNv(rows) {
  const best = new Map();
  for (const r of rows) {
    const key = nvKey(r);
    if (!key.endsWith(':')) {
      const prev = best.get(key);
      if (!prev) {
        best.set(key, r);
        continue;
      }
      const ta =
        Date.parse(r.fecha_estado || '') ||
        Date.parse(r.fecha_aprobacion_real || '') ||
        Date.parse(r.fecha_aprobacion || '') ||
        0;
      const tb =
        Date.parse(prev.fecha_estado || '') ||
        Date.parse(prev.fecha_aprobacion_real || '') ||
        Date.parse(prev.fecha_aprobacion || '') ||
        0;
      if (ta > tb || (ta === tb && Number(r.id || 0) > Number(prev.id || 0))) best.set(key, r);
    } else {
      best.set(`__sinnv__${best.size}`, r);
    }
  }
  return Array.from(best.values());
}

// Trae la última fila real por N.V. y deja solo las que siguen activas.
async function fetchActivas(columns, incluirTodos = false) {
  const allRows = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    let query = supabase
      .from(OPERACIONES_READ_VIEW)
      .select(columns);
    if (!incluirTodos) query = query.in('estado', ESTADOS_DB_ACTIVOS);
    const { data, error } = await query
      .order('fecha_estado', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
}

// Estados CRUDOS visibles en la LISTA de /ingresar (pestaña Buscar).
const ESTADOS_DB_LISTA = [
  ESTADOS.EN_PROCESO,
  'EN PROCESO',
  'P / VENDEDOR',
  'P / STOCK',
  'P / RETIRO',
  ESTADOS.SHIPPING,
  'SHIPPING',
  'EN SHIPPING',
  'Currier',
  'CURRIER',
  ESTADOS.EN_RUTA,
  'EN RUTA'
];

// Fast-path: lee las NVs activas de la lista DIRECTO de Supabase.
export async function fetchActivasLista() {
  const cols =
    'nv_ptm,nv_orange,nv_farmapack,varios,cliente,vendedor,estado,transportista,fecha_compromiso,guia,factura,fecha_aprobacion,fecha_aprobacion_real';
  const allRows = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabase
      .from(OPERACIONES_READ_VIEW)
      .select(cols)
      .in('estado', ESTADOS_DB_LISTA)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  const mapped = allRows
    .map((r) => {
      const canal = r.nv_ptm
        ? 'ptm'
        : r.nv_orange
          ? 'orange'
          : r.nv_farmapack
            ? 'farmapack'
            : 'varios';
      const nv = r.nv_ptm ? String(r.nv_ptm) : r.nv_orange || r.nv_farmapack || r.varios || '';
      return {
        canal,
        nv,
        cliente: r.cliente || '',
        vendedor: r.vendedor || '',
        estado: normalizaEstado(r.estado) || '',
        transportista: r.transportista || '',
        fecha_compromiso:
          soloFecha(r.fecha_compromiso) ||
          calcFechaCompromiso(soloFecha(r.fecha_aprobacion), soloFecha(r.fecha_aprobacion_real)),
        guia: r.guia || '',
        factura: r.factura || '',
        fecha_aprobacion: soloFecha(r.fecha_aprobacion),
        fecha_aprobacion_real: soloFecha(r.fecha_aprobacion_real)
      };
    })
    .filter((x) => x.nv);

  // Deduplicar por canal:nv — quedarse con la fila más avanzada en el flujo.
  const ESTADOS_FLUJO_ORDEN = ESTADOS_FLUJO;
  const dedup = new Map();
  for (const item of mapped) {
    const key = `${item.canal}:${item.nv}`;
    const existing = dedup.get(key);
    if (
      !existing ||
      ESTADOS_FLUJO_ORDEN.indexOf(item.estado) > ESTADOS_FLUJO_ORDEN.indexOf(existing.estado)
    ) {
      dedup.set(key, item);
    }
  }
  return Array.from(dedup.values());
}

// ===================== Consolidados =====================
export async function fetchConsolidados() {
  const [{ data: cons, error: e1 }, { data: nvs, error: e2 }] = await Promise.all([
    supabase
      .from('tms_consolidados')
      .select('id, ticket, fecha_comprometida, estado, observacion, created_by, created_at')
      .order('id', { ascending: false }),
    supabase.from('tms_consolidado_nvs').select('id, consolidado_id, nv, canal, cliente')
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  const byId = {};
  (nvs || []).forEach((n) => {
    (byId[n.consolidado_id] = byId[n.consolidado_id] || []).push({
      id: n.id,
      nv: n.nv,
      canal: n.canal,
      cliente: n.cliente
    });
  });
  return (cons || []).map((c) => ({ ...c, nvs: byId[c.id] || [] }));
}

// Valida una NV contra operaciones (busca en los 4 canales).
export async function buscarNvBasico(nv) {
  const t = nv.trim();
  if (!t) return null;
  const ors = [];
  if (/^\d+$/.test(t)) ors.push(`nv_ptm.eq.${Number(t)}`);
  ors.push(`nv_orange.eq.${t}`, `nv_farmapack.eq.${t}`, `varios.ilike.*${t}*`);
  const { data, error } = await supabase
    .from(OPERACIONES_READ_VIEW)
    .select('nv_ptm, nv_orange, nv_farmapack, varios, cliente, estado, fecha_estado')
    .or(ors.join(','))
    .order('fecha_estado', { ascending: false })
    .limit(1);
  if (error || !data || data.length === 0) return null;
  const r = data[0];
  const canal = r.nv_ptm ? 'ptm' : r.nv_orange ? 'orange' : r.nv_farmapack ? 'farmapack' : 'varios';
  const nvStr = r.nv_ptm ? String(r.nv_ptm) : r.nv_orange || r.nv_farmapack || r.varios || t;
  return { nv: nvStr, canal, cliente: r.cliente || null, estado: normalizaEstado(r.estado) };
}

// Set de claves canal:nv que están en algún consolidado → para excluir de métricas.
export async function fetchConsolidadoKeys() {
  return runDashboardRead(
    'fetch_consolidado_keys',
    async () => {
      const now = Date.now();
      if (
        consolidadoKeysCache.data &&
        now - consolidadoKeysCache.ts < CONSOLIDADO_KEYS_CACHE_TTL_MS
      ) {
        return consolidadoKeysCache.data;
      }
      if (consolidadoKeysCache.promise) {
        return consolidadoKeysCache.promise;
      }

      const run = async () => {
        const { data, error } = await supabase.from('tms_consolidado_nvs').select('nv, canal');
        const keys = error
          ? new Set()
          : new Set((data || []).map((n) => `${n.canal || 'ptm'}:${n.nv}`));
        consolidadoKeysCache = { ts: Date.now(), data: keys, promise: null };
        return keys;
      };

      consolidadoKeysCache.promise = run().catch((error) => {
        consolidadoKeysCache.promise = null;
        throw error;
      });
      return consolidadoKeysCache.promise;
    },
    {
      payload: { feature: 'consolidados' },
      slowMs: 500,
      message: 'Carga de claves consolidadas para dashboard'
    }
  );
}

export async function fetchDashboardData(dateFrom, dateTo, { force = false } = {}) {
  return runDashboardRead(
    'fetch_dashboard_data',
    async () => {
      const cacheKey = `${dateFrom || ''}:${dateTo || ''}`;
      if (force) {
        dashboardCache.delete(cacheKey);
      } else {
        const cached = getDashMapCache(dashboardCache, cacheKey, DASHBOARD_CACHE_TTL_MS);
        if (cached) return cached;
        const sessionCached = readDashboardSessionCache(cacheKey);
        if (sessionCached) {
          dashboardCache.set(cacheKey, { ts: Date.now(), value: sessionCached });
          return sessionCached;
        }
      }

      const run = async () => {
        const deliveryDateFrom =
          !dateFrom || dateFrom < WEEKLY_TREND_RELIABLE_FROM
            ? WEEKLY_TREND_RELIABLE_FROM
            : dateFrom;
        const deliveryRangeHasCoverage = !dateTo || dateTo >= WEEKLY_TREND_RELIABLE_FROM;
        const [rows, activasRows, entregasEventoRows, consolidadoKeys] = await Promise.all([
          fetchAll(DASHBOARD_COLUMNS, dateFrom, dateTo),
          fetchActivas(DASHBOARD_COLUMNS),
          deliveryRangeHasCoverage
            ? fetchAllByDate(DELIVERY_EVENT_COLUMNS, 'fecha_entregado', deliveryDateFrom, dateTo)
            : Promise.resolve([]),
          fetchConsolidadoKeys()
        ]);

        const enrichRow = (r) => {
          r.estado = normalizaEstado(r.estado);
          r._consolidado = consolidadoKeys.has(nvKey(r));
          if (!r.fecha_compromiso) {
            r.fecha_compromiso =
              calcFechaCompromiso(r.fecha_aprobacion, r.fecha_aprobacion_real) || null;
          }
        };
        activasRows.forEach(enrichRow);
        rows.forEach(enrichRow);
        entregasEventoRows.forEach((row) => {
          row._consolidado = consolidadoKeys.has(nvKey(row));
        });

        // Dos vistas del backlog activo, a propósito:
        //  • activasSnapshot = TODAS las activas EN VIVO (idéntico al Modo TV). Alimenta
        //    el KPI "NVs Activas" y las Alertas de Riesgo: son un "ahora", no dependen
        //    del rango (una NV abierta importa aunque se aprobara antes de la ventana).
        //  • activasFiltradas = las activas cuya aprobación cae DENTRO del rango. Alimenta
        //    la TABLA de estados, su resumen y el embudo, para que esas tablas SÍ
        //    respondan al filtro de fechas (si no, parecería que el filtro no funciona).
        const activasSnapshot = activasRows;
        const activasFiltradas = activasSnapshot.filter((r) =>
          dentroRangoAprob(r, dateFrom, dateTo)
        );

        const rowsM = rows.filter((r) => !r._consolidado);
        const activasM = activasSnapshot.filter((r) => !r._consolidado);
        const entregasEventoM = entregasEventoRows.filter((r) => !r._consolidado);

        // === KPIs ===
        const total = rows.length;
        const countNvPtm = rows.filter((r) => r.nv_ptm).length;
        const nvOrange = rows.filter((r) => r.nv_orange).length;
        const nvFarmapack = rows.filter((r) => r.nv_farmapack).length;
        const nvVarios = rows.filter((r) => r.varios).length;

        const estadoCounts = {};
        rows.forEach((r) => {
          const e = r.estado || 'null';
          estadoCounts[e] = (estadoCounts[e] || 0) + 1;
        });
        ESTADOS_ACTIVOS.forEach((e) => {
          estadoCounts[e] = 0;
        });
        activasFiltradas.forEach((r) => {
          const e = r.estado || 'null';
          estadoCounts[e] = (estadoCounts[e] || 0) + 1;
        });

        const entregadas = rows.filter((r) => ESTADOS_ENTREGADOS.includes(r.estado)).length;
        const nulas = estadoCounts['NULA'] || 0;
        const refacturados = estadoCounts['REFACTURADO'] || 0;
        const rechazados = estadoCounts['RECHAZADO'] || 0;
        // KPI "NVs Activas": snapshot en vivo (TV), NO depende del rango.
        // Las pausas SLA vigentes se muestran en su KPI dedicado, pero no
        // contaminan la carga activa ni los indicadores contractuales.
        const activas = activasSnapshot.filter((row) => !esPausaSlaActiva(row)).length;

        const despachosReales = total - nulas - refacturados - rechazados;
        const tasaEntrega =
          despachosReales > 0 ? ((entregadas / despachosReales) * 100).toFixed(1) : '0';

        const entregadosConFechas = rowsM.filter(
          (r) => ESTADOS_ENTREGADOS.includes(r.estado) && r.fecha_despacho && r.fecha_compromiso
        );
        let tardanzaSum = 0;
        let tardanzaCount = 0;
        let atiempoCount = 0;
        entregadosConFechas.forEach((r) => {
          const promesa = fechaPromesaEfectiva(r);
          if (!promesa) return;
          const despacho = new Date(r.fecha_despacho);
          const compromiso = new Date(promesa.fecha);
          const diffDays = (despacho.getTime() - compromiso.getTime()) / (1000 * 60 * 60 * 24);
          if (Math.abs(diffDays) > 30) return;
          if (diffDays > 0) {
            tardanzaSum += diffDays;
            tardanzaCount++;
          } else {
            atiempoCount++;
          }
        });
        const leadTimeTardanza = tardanzaCount > 0 ? (tardanzaSum / tardanzaCount).toFixed(1) : '0';
        const validEntregados = tardanzaCount + atiempoCount;
        const pctAtiempo =
          validEntregados > 0 ? ((atiempoCount / validEntregados) * 100).toFixed(0) : '0';

        const tieneIncidenciaActiva = (r) => {
          const incidencia = String(r?.incidencia || '').trim();
          const estadoIncidencia = String(r?.estado_incidencia || '')
            .trim()
            .toUpperCase();
          return incidencia.length > 0 && estadoIncidencia !== 'RESUELTA';
        };
        const incidenciasActivasRows = rowsM.filter(tieneIncidenciaActiva);
        const incidencias = incidenciasActivasRows.length;

        // === Fill Rate (shipping dentro de plazo) ===
        const ahoraMs = Date.now();
        let frCumple = 0;
        let frNoCumple = 0;
        rowsM.forEach((r) => {
          const res = evaluaFillRate(r, ahoraMs);
          if (res === true) frCumple++;
          else if (res === false) frNoCumple++;
        });
        const frEvaluables = frCumple + frNoCumple;
        const fillRateShipping = {
          pct: frEvaluables > 0 ? ((frCumple / frEvaluables) * 100).toFixed(1) : null,
          cumple: frCumple,
          noCumple: frNoCumple,
          evaluables: frEvaluables
        };

        // === Cumplimiento NV Semanal ===
        const hoyISO = new Date().toISOString().split('T')[0];
        const semanaActualKey = inicioSemana(hoyISO);
        const nowMs = Date.now();

        const nvsSemana = rowsM.filter((r) => {
          if (!r.fecha_registro_nv) return false;
          if (ESTADOS_DESCARTADOS.includes(r.estado || '')) return false;
          const regStr =
            typeof r.fecha_registro_nv === 'string'
              ? r.fecha_registro_nv.split('T')[0]
              : new Date(r.fecha_registro_nv).toISOString().split('T')[0];
          return inicioSemana(regStr) === semanaActualKey;
        });

        let nvCumple = 0;
        let nvNoCumple = 0;
        nvsSemana.forEach((r) => {
          if (esPausaSlaActiva(r)) return;
          const promesa = fechaPromesaEfectiva(r);
          if (!promesa) return;
          const compromisoMs = new Date(promesa.fecha + 'T23:59:59').getTime();

          if (ESTADOS_PRE_SHIPPING.includes(r.estado)) {
            if (nowMs > compromisoMs) nvNoCumple++;
          } else {
            const exitDate = r.fecha_shipping || r.fecha_en_ruta || r.fecha_entregado;
            if (exitDate) {
              if (new Date(exitDate).getTime() <= compromisoMs) nvCumple++;
              else nvNoCumple++;
            }
          }
        });

        const nvEvaluables = nvCumple + nvNoCumple;
        const cumplimientoNV = {
          pct: nvEvaluables > 0 ? ((nvCumple / nvEvaluables) * 100).toFixed(1) : null,
          cumple: nvCumple,
          noCumple: nvNoCumple,
          evaluables: nvEvaluables,
          totalSemana: nvsSemana.filter((row) => !esPausaSlaActiva(row)).length
        };

        const shippingPausadas = activasM.filter((r) => Boolean(r.shipping_subestado));
        const kpis = {
          total,
          countNvPtm,
          nvVarios,
          nvOrange,
          nvFarmapack,
          estadoCounts,
          entregadas,
          activas,
          tasaEntrega,
          leadTimeTardanza,
          pctAtiempo,
          incidencias,
          fillRateShipping,
          cumplimientoNV,
          shippingPausadas: {
            total: shippingPausadas.length,
            excluidasSla: shippingPausadas.filter(esPausaSlaActiva).length,
            rezagadaComercial: shippingPausadas.filter(
              (r) => r.shipping_subestado === 'REZAGADA_COMERCIAL'
            ).length,
            retiroCliente: shippingPausadas.filter((r) => r.shipping_subestado === 'RETIRO_CLIENTE')
              .length
          }
        };

        // === Estado Table ===
        const estadoGrouped = {};
        const acumular = (r) => {
          const e = r.estado || 'null';
          if (!estadoGrouped[e])
            estadoGrouped[e] = { farmapack: 0, orange: 0, ptm: 0, varios: 0, total: 0 };
          if (r.nv_farmapack) estadoGrouped[e].farmapack++;
          if (r.nv_orange) estadoGrouped[e].orange++;
          if (r.nv_ptm) estadoGrouped[e].ptm++;
          if (r.varios) estadoGrouped[e].varios++;
          estadoGrouped[e].total++;
        };
        rows.forEach((r) => {
          if (ESTADOS_ACTIVOS.includes(r.estado || '')) return; // los activos se cuentan aparte
          acumular(r);
        });
        activasFiltradas.forEach((r) => {
          if (ESTADOS_ACTIVOS.includes(r.estado || '')) acumular(r);
        });
        const estadoTable = Object.entries(estadoGrouped)
          .map(([estado, counts]) => ({ estado, ...counts }))
          .filter((row) => ESTADOS_FLUJO.includes(row.estado))
          .sort((a, b) => ESTADOS_FLUJO.indexOf(a.estado) - ESTADOS_FLUJO.indexOf(b.estado));

        // === Divisions ===
        const divCounts = {};
        rows.forEach((r) => {
          const d = r.division || 'SIN DIVISIÓN';
          divCounts[d] = (divCounts[d] || 0) + 1;
        });
        const divisions = Object.entries(divCounts)
          .map(([division, cantidad]) => ({ division, cantidad }))
          .sort((a, b) => b.cantidad - a.cantidad);

        // === Transportistas ===
        const transCounts = {};
        rows.forEach((r) => {
          const t = r.transportista || 'SIN TRANSPORTISTA';
          transCounts[t] = (transCounts[t] || 0) + 1;
        });
        const transportistas = Object.entries(transCounts)
          .map(([transportista, cantidad]) => ({ transportista, cantidad }))
          .sort((a, b) => b.cantidad - a.cantidad);

        // === Tendencia semanal de flujo real ===
        // Entradas por fecha de aprobación y salidas por fecha de entrega.
        const weeklyTrend = construirTendenciaSemanal(rowsM, entregasEventoM, ahoraMs);

        // === Estado Resumen (active states only) ===
        const resumenCounts = {};
        activasFiltradas.forEach((r) => {
          if (ESTADOS_ACTIVOS.includes(r.estado || '')) {
            resumenCounts[r.estado] = (resumenCounts[r.estado] || 0) + 1;
          }
        });
        const estadoResumen = Object.entries(resumenCounts)
          .map(([estado, count]) => ({ estado, count }))
          .sort((a, b) => b.count - a.count);

        // === Lead Time Semanal ===
        const ltWeeks = {};
        rowsM.forEach((r) => {
          if (!ESTADOS_ENTREGADOS.includes(r.estado) || !r.fecha_despacho || !r.fecha_compromiso)
            return;
          const fechaAprob = fechaAprobEfectiva(r);
          if (!fechaAprob) return;
          const weekKey = inicioSemana(fechaAprob);
          if (!weekKey) return;
          if (!ltWeeks[weekKey])
            ltWeeks[weekKey] = { tardanzaSum: 0, tardanzaCount: 0, atiempoCount: 0 };
          const promesa = fechaPromesaEfectiva(r);
          if (!promesa) return;
          const desp = new Date(r.fecha_despacho);
          const comp = new Date(promesa.fecha);
          const dias = (desp.getTime() - comp.getTime()) / (1000 * 60 * 60 * 24);
          if (Math.abs(dias) > 30) return;
          if (dias > 0) {
            ltWeeks[weekKey].tardanzaSum += dias;
            ltWeeks[weekKey].tardanzaCount++;
          } else {
            ltWeeks[weekKey].atiempoCount++;
          }
        });
        const leadTimeSemanal = Object.entries(ltWeeks)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([week, d]) => {
            const date = new Date(week + 'T12:00:00');
            const weekNum = Math.ceil(
              ((date.getTime() - new Date(date.getFullYear(), 0, 1).getTime()) / 86400000 + 1) / 7
            );
            const totalWeek = d.tardanzaCount + d.atiempoCount;
            return {
              semana: `Semana ${weekNum}`,
              dias: d.tardanzaCount > 0 ? +(d.tardanzaSum / d.tardanzaCount).toFixed(1) : 0,
              count: totalWeek,
              pctAtiempo: totalWeek > 0 ? +((d.atiempoCount / totalWeek) * 100).toFixed(0) : 0
            };
          });

        // === Alertas de Riesgo ===
        const estadosActivos = ESTADOS_ACTIVOS;
        const hoy = new Date();
        hoy.setHours(0, 0, 0, 0);
        const hoyMs = hoy.getTime();
        const msPerDay = 1000 * 60 * 60 * 24;

        let alertaVencidos = 0;
        let alertaHoy = 0;
        let alertaManana = 0;
        const alertaDetalle = [];

        // Riesgo sobre el backlog ACTIVO EN VIVO (activasM), no sobre las filas del
        // rango: una NV activa vencida importa aunque se haya aprobado antes de la ventana.
        activasM.forEach((r) => {
          if (esPausaSlaActiva(r)) return;
          if (!estadosActivos.includes(r.estado || '')) return;
          const promesa = fechaPromesaEfectiva(r);
          if (!promesa) return;
          const comp = new Date(promesa.fecha + 'T12:00:00');
          comp.setHours(0, 0, 0, 0);
          const diasRestantes = Math.round((comp.getTime() - hoyMs) / msPerDay);

          if (diasRestantes > 1) return;

          if (diasRestantes < 0) alertaVencidos++;
          else if (diasRestantes === 0) alertaHoy++;
          else if (diasRestantes === 1) alertaManana++;

          alertaDetalle.push({
            nv: (r.nv_ptm && String(r.nv_ptm)) || r.nv_orange || r.nv_farmapack || r.varios || '—',
            cliente: r.cliente || '—',
            vendedor: r.vendedor || '—',
            transportista: r.transportista || '—',
            estado: r.estado || '—',
            division: r.division || '—',
            fecha_compromiso: r.fecha_compromiso,
            diasVencido: -diasRestantes
          });
        });

        alertaDetalle.sort((a, b) => b.diasVencido - a.diasVencido);

        const alertas = {
          vencidos: alertaVencidos,
          hoy: alertaHoy,
          manana: alertaManana,
          total: alertaVencidos + alertaHoy + alertaManana,
          detalle: alertaDetalle
        };

        // === Calidad de Datos ===
        const calidadPorTipo = {};
        const sumarTipo = (t) => {
          calidadPorTipo[t] = (calidadPorTipo[t] || 0) + 1;
        };
        const calidadDetalle = [];

        rows.forEach((r) => {
          const problemas = [];
          const estado = String(r.estado || '').trim();
          const descartado = ESTADOS_DESCARTADOS.includes(estado);

          // 1. Estado vacio o no reconocido (typo)
          if (!estado) {
            problemas.push('Sin estado');
            sumarTipo('Sin estado');
          } else if (!ESTADOS_VALIDOS.includes(estado)) {
            problemas.push(`Estado no reconocido: "${estado}"`);
            sumarTipo('Estado no reconocido');
          }

          const terminado = ESTADOS_ENTREGADOS.includes(estado);
          if (!descartado && !terminado) {
            if (!r.cliente) {
              problemas.push('Sin cliente');
              sumarTipo('Sin cliente');
            }
            if (!r.vendedor) {
              problemas.push('Sin vendedor');
              sumarTipo('Sin vendedor');
            }
            if (!r.division) {
              problemas.push('Sin división');
              sumarTipo('Sin división');
            }
            if (ESTADOS_DESPACHADOS.includes(estado) && !r.transportista) {
              problemas.push('Sin transportista');
              sumarTipo('Sin transportista');
            }
            const fcEfectiva =
              r.fecha_compromiso ||
              calcFechaCompromiso(r.fecha_aprobacion, r.fecha_aprobacion_real);
            if (ESTADOS_ACTIVOS.includes(estado) && !fcEfectiva) {
              problemas.push('Sin fecha compromiso');
              sumarTipo('Sin fecha compromiso');
            }

            // Coherencia de fechas (solo si ambas existen → sin falsos positivos)
            const aprob = fechaAprobEfectiva(r);
            if (
              aprob &&
              r.fecha_despacho &&
              new Date(r.fecha_despacho).getTime() < new Date(aprob).getTime()
            ) {
              problemas.push('Despacho anterior a la aprobación');
              sumarTipo('Fecha incoherente');
            }
            if (
              r.fecha_entregado &&
              r.fecha_despacho &&
              new Date(r.fecha_entregado).getTime() < new Date(r.fecha_despacho).getTime()
            ) {
              problemas.push('Entrega anterior al despacho');
              sumarTipo('Fecha incoherente');
            }
          }

          if (problemas.length > 0) {
            calidadDetalle.push({
              nv:
                (r.nv_ptm && String(r.nv_ptm)) || r.nv_orange || r.nv_farmapack || r.varios || '—',
              cliente: r.cliente || '—',
              estado: estado || '—',
              division: r.division || '—',
              vendedor: r.vendedor || '—',
              problemas
            });
          }
        });

        calidadDetalle.sort((a, b) => b.problemas.length - a.problemas.length);

        const calidad = {
          total: calidadDetalle.length,
          porTipo: calidadPorTipo,
          detalle: calidadDetalle
        };

        // === OTIF (On Time In Full) ===
        let otifCumple = 0;
        let otifTotal = 0;
        rowsM.forEach((r) => {
          if (!ESTADOS_ENTREGADOS.includes(r.estado)) return;
          if (!r.fecha_despacho || !r.fecha_compromiso) return;
          const promesa = fechaPromesaEfectiva(r);
          if (!promesa) return;
          otifTotal++;
          const desp = new Date(r.fecha_despacho);
          const comp = new Date(promesa.fecha);
          const onTime = desp.getTime() <= comp.getTime();
          const inFull = true;
          if (onTime && inFull) otifCumple++;
        });
        const otif = {
          pct: otifTotal > 0 ? +((otifCumple / otifTotal) * 100).toFixed(1) : null,
          cumple: otifCumple,
          total: otifTotal
        };

        // === Ranking Transportistas (con rendimiento) ===
        const transpPerf = {};
        rowsM.forEach((r) => {
          const t = (r.transportista || '').trim();
          if (!t || t === 'SIN TRANSPORTISTA') return;
          if (!transpPerf[t])
            transpPerf[t] = { total: 0, entregadas: 0, aTiempo: 0, tardanzaSum: 0, tardanzaN: 0 };
          transpPerf[t].total++;
          if (ESTADOS_ENTREGADOS.includes(r.estado)) {
            transpPerf[t].entregadas++;
            if (r.fecha_despacho && r.fecha_compromiso) {
              const promesa = fechaPromesaEfectiva(r);
              if (promesa) {
                const diff =
                  (new Date(r.fecha_despacho).getTime() - new Date(promesa.fecha).getTime()) /
                  (1000 * 60 * 60 * 24);
                if (Math.abs(diff) <= 30) {
                  if (diff <= 0) transpPerf[t].aTiempo++;
                  else {
                    transpPerf[t].tardanzaSum += diff;
                    transpPerf[t].tardanzaN++;
                  }
                }
              }
            }
          }
        });
        const rankingTransportistas = Object.entries(transpPerf)
          .map(([nombre, d]) => ({
            nombre,
            total: d.total,
            entregadas: d.entregadas,
            pctATiempo:
              d.aTiempo + d.tardanzaN > 0
                ? +((d.aTiempo / (d.aTiempo + d.tardanzaN)) * 100).toFixed(0)
                : null,
            tardanzaProm: d.tardanzaN > 0 ? +(d.tardanzaSum / d.tardanzaN).toFixed(1) : null
          }))
          .sort((a, b) => b.total - a.total)
          .slice(0, 10);

        // === Ranking Vendedores ===
        const vendPerf = {};
        rowsM.forEach((r) => {
          const v = (r.vendedor || '').trim();
          if (!v || v === '—') return;
          if (!vendPerf[v])
            vendPerf[v] = { total: 0, entregadas: 0, aTiempo: 0, activas: 0, reabiertas: 0 };
          vendPerf[v].total++;
          if (ESTADOS_ENTREGADOS.includes(r.estado)) vendPerf[v].entregadas++;
          if (ESTADOS_ACTIVOS.includes(r.estado)) vendPerf[v].activas++;
          if (r.reabierta === true) vendPerf[v].reabiertas++;
          if (ESTADOS_ENTREGADOS.includes(r.estado) && r.fecha_despacho && r.fecha_compromiso) {
            const promesa = fechaPromesaEfectiva(r);
            if (promesa) {
              const diff =
                (new Date(r.fecha_despacho).getTime() - new Date(promesa.fecha).getTime()) /
                (1000 * 60 * 60 * 24);
              if (diff <= 0 && Math.abs(diff) <= 30) vendPerf[v].aTiempo++;
            }
          }
        });
        const incidenciasPorVendedor = Object.entries(
          incidenciasActivasRows.reduce((acc, r) => {
            const vendedor = (r.vendedor || 'Sin vendedor').trim() || 'Sin vendedor';
            const key = vendedor;
            if (!acc[key]) {
              acc[key] = {
                vendedor: key,
                total: 0,
                direccion: 0,
                transporte: 0,
                otros: 0,
                fuera48h: 0,
                clientes: new Set(),
                transportistas: new Set(),
                maxHoras: 0,
                maxDias: 0,
                tipos: {}
              };
            }
            const item = acc[key];
            item.total += 1;
            item.clientes.add(r.cliente || 'Sin cliente');
            if (r.transportista) item.transportistas.add(r.transportista);
            const categoria = clasificarIncidencia(r.incidencia, r.observaciones_incidencia);
            if (categoria === 'direccion') item.direccion += 1;
            else if (categoria === 'transporte') item.transporte += 1;
            else item.otros += 1;
            item.tipos[r.incidencia] = (item.tipos[r.incidencia] || 0) + 1;
            const baseFecha = r.fecha_aprobacion_real || r.fecha_aprobacion || r.fecha_estado;
            const horas = horasDesde(baseFecha);
            if (horas > 48) item.fuera48h += 1;
            if (horas > item.maxHoras) item.maxHoras = horas;
            const dias = Number(r.dias_incidencia) || Math.max(0, Math.floor(horas / 24));
            if (dias > item.maxDias) item.maxDias = dias;
            return acc;
          }, {})
        )
          .map(([, item]) => ({
            vendedor: item.vendedor,
            total: item.total,
            direccion: item.direccion,
            transporte: item.transporte,
            otros: item.otros,
            fuera48h: item.fuera48h,
            clientes: item.clientes.size,
            transportistas: item.transportistas.size,
            maxDias: item.maxDias,
            topTipo: Object.entries(item.tipos).sort((a, b) => b[1] - a[1])[0]?.[0] || '—'
          }))
          .sort((a, b) => b.fuera48h - a.fuera48h || b.total - a.total || b.maxDias - a.maxDias)
          .slice(0, 12);

        const incidenciasPorVendedorMap = incidenciasPorVendedor.reduce((acc, item) => {
          acc[item.vendedor] = item;
          return acc;
        }, {});

        const rankingVendedores = Object.entries(vendPerf)
          .map(([nombre, d]) => {
            const errores = incidenciasPorVendedorMap[nombre];
            return {
              nombre,
              total: d.total,
              entregadas: d.entregadas,
              activas: d.activas,
              reabiertas: d.reabiertas,
              pctATiempo: d.entregadas > 0 ? +((d.aTiempo / d.entregadas) * 100).toFixed(0) : null,
              erroresActivos: errores?.total || 0,
              errores48h: errores?.fuera48h || 0,
              errorPrincipal: errores?.topTipo || '—'
            };
          })
          .sort(
            (a, b) =>
              b.errores48h - a.errores48h ||
              b.erroresActivos - a.erroresActivos ||
              b.reabiertas - a.reabiertas ||
              b.total - a.total
          )
          .slice(0, 10);

        // === Alertas Operacionales (NVs estancadas por estado) ===
        const UMBRAL_DIAS = {
          [ESTADOS.EN_PROCESO]: 3,
          [ESTADOS.SHIPPING]: 2,
          [ESTADOS.EN_RUTA]: 3,
          [ESTADOS.ENTREGADO]: 5
        };
        const estancadas = [];
        const hoyAlertMs = Date.now();
        ESTADOS_ACTIVOS.forEach((est) => {
          const umbral = UMBRAL_DIAS[est] || 5;
          const nvsEstancadas = [];
          activasRows.forEach((r) => {
            if (r.estado !== est) return;
            if (r._consolidado) return; // consolidados no se miden por estancamiento de 48hrs
            if (esPausaSlaActiva(r)) return;
            const fechaRef = r.fecha_estado || r.fecha_registro_nv;
            if (!fechaRef) return;
            const dias = (hoyAlertMs - new Date(fechaRef).getTime()) / (1000 * 60 * 60 * 24);
            if (dias > umbral) {
              const nvStr =
                (r.nv_ptm && String(r.nv_ptm)) || r.nv_orange || r.nv_farmapack || r.varios || '?';
              nvsEstancadas.push(nvStr);
            }
          });
          if (nvsEstancadas.length > 0) {
            estancadas.push({
              estado: est,
              cantidad: nvsEstancadas.length,
              nvs: nvsEstancadas.slice(0, 5)
            });
          }
        });
        const alertasOperacionales = estancadas;

        // === Funnel del flujo (En Proceso → Shipping → En Ruta → Entregado) ===
        const FUNNEL_ETAPAS = [
          {
            etapa: ESTADOS.EN_PROCESO,
            incluye: [...ESTADOS_PRE_SHIPPING, ESTADOS.SHIPPING, ESTADOS.EN_RUTA, ESTADOS.ENTREGADO]
          },
          {
            etapa: ESTADOS.SHIPPING,
            incluye: [ESTADOS.SHIPPING, ESTADOS.EN_RUTA, ESTADOS.ENTREGADO]
          },
          { etapa: ESTADOS.EN_RUTA, incluye: [ESTADOS.EN_RUTA, ESTADOS.ENTREGADO] },
          { etapa: ESTADOS.ENTREGADO, incluye: [ESTADOS.ENTREGADO] }
        ];
        const funnelEstados = FUNNEL_ETAPAS.map(({ etapa, incluye }) => {
          let cantidad = 0;
          rows.forEach((r) => {
            if (incluye.includes(r.estado || '')) cantidad++;
          });
          activasFiltradas.forEach((r) => {
            // sumar activas que estén en esta etapa (dentro del rango de fechas)
            if (ESTADOS_ACTIVOS.includes(r.estado || '') && incluye.includes(r.estado || ''))
              cantidad++;
          });
          return { etapa, cantidad };
        });

        // === Heatmap Estado × Transportista ===
        const heatPairs = {};
        rows.forEach((r) => {
          const est = r.estado || 'Sin estado';
          if (!ESTADOS_FLUJO.includes(est)) return;
          const trans = (r.transportista || '').trim() || 'Sin transportista';
          const key = `${est}|||${trans}`;
          heatPairs[key] = (heatPairs[key] || 0) + 1;
        });
        const heatmapData = Object.entries(heatPairs)
          .map(([key, cantidad]) => {
            const [estado, transportista] = key.split('|||');
            return { estado, transportista, cantidad };
          })
          .sort((a, b) => b.cantidad - a.cantidad);

        const result = {
          kpis,
          estadoTable,
          divisions,
          transportistas,
          weeklyTrend,
          estadoResumen,
          leadTimeSemanal,
          alertas,
          calidad,
          tiemposCiclo: calcularTiemposCiclo(rowsM),
          otif,
          rankingTransportistas,
          rankingVendedores,
          incidenciasPorVendedor,
          alertasOperacionales,
          funnelEstados,
          heatmapData
        };
        writeDashboardSessionCache(cacheKey, result);
        return setDashMapCacheValue(dashboardCache, cacheKey, result);
      };

      const promise = retryDashboardRead(run).catch((error) => {
        dashboardCache.delete(cacheKey);
        throw error;
      });
      return setDashMapCachePromise(dashboardCache, cacheKey, promise);
    },
    {
      payload: { dateFrom: dateFrom || null, dateTo: dateTo || null },
      slowMs: 1800,
      message: 'Carga principal de datos del dashboard del Panel'
    }
  );
}

// Detalle completo para el informe PDF. Usa exactamente el mismo filtro de
// aprobacion efectiva (real > sistema) que alimenta el Dashboard.
export async function fetchDashboardExportRows(dateFrom, dateTo) {
  return runDashboardRead(
    'fetch_dashboard_export_rows',
    async () => {
      const rows = await retryDashboardRead(() => fetchAll(DASHBOARD_COLUMNS, dateFrom, dateTo));
      return rows
        .map((row) => ({
          nv:
            (row.nv_ptm && String(row.nv_ptm)) ||
            row.nv_orange ||
            row.nv_farmapack ||
            row.varios ||
            '—',
          canal: row.nv_ptm
            ? 'PTM'
            : row.nv_orange
              ? 'Orange'
              : row.nv_farmapack
                ? 'Farmapack'
                : 'Varios',
          cliente: row.cliente || '—',
          vendedor: row.vendedor || '—',
          transportista: row.transportista || '—',
          estado: normalizaEstado(row.estado) || 'Sin estado',
          division: row.division || '—',
          tipo_despacho: row.tipo_despacho || '—',
          fecha_registro_nv: row.fecha_registro_nv || null,
          fecha_aprobacion: fechaAprobEfectiva(row),
          fecha_compromiso:
            row.fecha_compromiso ||
            calcFechaCompromiso(row.fecha_aprobacion, row.fecha_aprobacion_real) ||
            null,
          fecha_shipping: row.fecha_shipping || null,
          fecha_en_ruta: row.fecha_en_ruta || null,
          fecha_despacho: row.fecha_despacho || null,
          fecha_entregado: row.fecha_entregado || null,
          guia: row.guia || '—',
          factura: row.factura || '—',
          urgente: row.urgente === true || String(row.urgente) === 'true',
          reabierta: row.reabierta === true,
          motivo_reapertura: row.motivo_reapertura || '',
          fecha_reapertura: row.fecha_reapertura || null,
          incidencia: row.incidencia || '',
          estado_incidencia: row.estado_incidencia || '',
          observaciones_incidencia: row.observaciones_incidencia || '',
          shipping_subestado: row.shipping_subestado || '',
          shipping_pausa_desde: row.shipping_pausa_desde || null,
          shipping_pausa_motivo: row.shipping_pausa_motivo || '',
          shipping_pausa_elegible_sla: row.shipping_pausa_elegible_sla === true
        }))
        .sort((a, b) =>
          String(b.fecha_aprobacion || '').localeCompare(String(a.fecha_aprobacion || ''))
        );
    },
    {
      payload: { dateFrom: dateFrom || null, dateTo: dateTo || null },
      slowMs: 1600,
      message: 'Carga de detalle para exportación PDF del dashboard'
    }
  );
}

export async function getIncidenciasActivas(dateFrom, dateTo) {
  return runDashboardRead(
    'get_incidencias_activas',
    async () => {
      const cacheKey = `${dateFrom || ''}:${dateTo || ''}`;
      const cached = getDashMapCache(incidenciasCache, cacheKey, INCIDENCIAS_CACHE_TTL_MS);
      if (cached) return cached;

      const run = async () => {
        const cols =
          'nv_ptm, nv_orange, nv_farmapack, varios, cliente, vendedor, transportista, estado, incidencia, estado_incidencia, observaciones_incidencia, dias_incidencia, fecha_aprobacion, fecha_aprobacion_real, incidencia_area, incidencia_origen, incidencia_reportada_at';
        if (!supabase) return [];
        const allRows = [];
        let from = 0;
        const pageSize = 1000;
        while (true) {
          let q = supabase
            .from(OPERACIONES_READ_VIEW)
            .select(cols)
            .not('incidencia', 'is', null)
            .neq('estado_incidencia', 'RESUELTA')
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);
          if (dateFrom)
            q = q.or(
              `fecha_aprobacion_real.gte.${dateFrom},and(fecha_aprobacion_real.is.null,fecha_aprobacion.gte.${dateFrom})`
            );
          if (dateTo)
            q = q.or(
              `fecha_aprobacion_real.lte.${dateTo},and(fecha_aprobacion_real.is.null,fecha_aprobacion.lte.${dateTo})`
            );
          const { data, error } = await q;
          if (error || !data || data.length === 0) break;
          allRows.push(...data);
          if (data.length < pageSize) break;
          from += pageSize;
        }

        return setDashMapCacheValue(
          incidenciasCache,
          cacheKey,
          allRows
            .map((r) => ({
              nv:
                (r.nv_ptm && String(r.nv_ptm)) || r.nv_orange || r.nv_farmapack || r.varios || '—',
              fecha:
                r.incidencia_reportada_at || r.fecha_aprobacion_real || r.fecha_aprobacion || null,
              cliente: r.cliente || '—',
              vendedor: r.vendedor || '—',
              transportista: r.transportista || '—',
              estado: normalizaEstado(r.estado) || '—',
              incidencia: r.incidencia || '—',
              estado_incidencia: r.estado_incidencia || '—',
              observaciones: r.observaciones_incidencia || '—',
              area: r.incidencia_area || 'OPERACIONES',
              origen: r.incidencia_origen || 'OPERACION',
              reportada_at: r.incidencia_reportada_at || null,
              dias: r.dias_incidencia || 0
            }))
            .sort((a, b) => b.dias - a.dias)
        );
      };

      const promise = run().catch((error) => {
        incidenciasCache.delete(cacheKey);
        throw error;
      });
      return setDashMapCachePromise(incidenciasCache, cacheKey, promise);
    },
    {
      payload: { dateFrom: dateFrom || null, dateTo: dateTo || null },
      slowMs: 900,
      message: 'Carga de incidencias activas del dashboard'
    }
  );
}

export async function getOperacionesPorEstado(estado, dateFrom, dateTo) {
  return runDashboardRead(
    'get_operaciones_por_estado',
    async () => {
      const cols =
        'nv_ptm, nv_orange, nv_farmapack, varios, cliente, vendedor, transportista, estado, fecha_despacho, fecha_compromiso, division, fecha_aprobacion, fecha_aprobacion_real, fecha_registro_nv, fecha_shipping, fecha_en_ruta, fecha_entregado, tipo_despacho, fecha_estado, reabierta, motivo_reapertura, fecha_reapertura, shipping_subestado, shipping_pausa_desde, shipping_pausa_hasta, shipping_pausa_motivo, shipping_pausa_total_segundos, shipping_pausa_elegible_sla';
      const esActivasKpi = estado === 'ACTIVAS';
      const esPausaShipping = estado === 'SHIPPING_PAUSADAS';
      const esEstadoActivo = esActivasKpi || esPausaShipping || ESTADOS_ACTIVOS.includes(estado);
      const dataRaw = esEstadoActivo
        ? await fetchActivas(cols)
        : await fetchAll(cols, dateFrom, dateTo);
      const consolidadoKeys = esPausaShipping ? await fetchConsolidadoKeys() : null;
      const dataBase = esPausaShipping
        ? dataRaw.filter((row) => !consolidadoKeys.has(nvKey(row)))
        : dataRaw;
      const data =
        esEstadoActivo && !esActivasKpi && !esPausaShipping
          ? dataBase.filter((r) => dentroRangoAprob(r, dateFrom, dateTo))
          : dataBase;

      data.forEach((r) => {
        r.estado = normalizaEstado(r.estado);
      });

      const filtered = data.filter((r) => {
        if (estado === 'ACTIVAS') return ESTADOS_ACTIVOS.includes(r.estado || '');
        if (estado === 'SHIPPING_PAUSADAS') {
          return r.estado === ESTADOS.SHIPPING && Boolean(r.shipping_subestado);
        }
        if (estado === 'TARDIAS') {
          if (!ESTADOS_ENTREGADOS.includes(r.estado) || !r.fecha_despacho || !r.fecha_compromiso)
            return false;
          const promesa = fechaPromesaEfectiva(r);
          if (!promesa) return false;
          const diff =
            (new Date(r.fecha_despacho).getTime() - new Date(promesa.fecha).getTime()) /
            (1000 * 60 * 60 * 24);
          return diff > 0 && Math.abs(diff) <= 30;
        }
        if (estado === 'ATIEMPO') {
          if (!ESTADOS_ENTREGADOS.includes(r.estado) || !r.fecha_despacho || !r.fecha_compromiso)
            return false;
          const promesa = fechaPromesaEfectiva(r);
          if (!promesa) return false;
          const diff =
            (new Date(r.fecha_despacho).getTime() - new Date(promesa.fecha).getTime()) /
            (1000 * 60 * 60 * 24);
          return diff <= 0 && Math.abs(diff) <= 30;
        }
        if (estado === 'ENTREGADAS') return ESTADOS_ENTREGADOS.includes(r.estado);
        if (estado === 'FILLRATE_CUMPLE') return evaluaFillRate(r, Date.now()) === true;
        if (estado === 'FILLRATE_NOCUMPLE') return evaluaFillRate(r, Date.now()) === false;
        if (estado === 'NVCUMPLE' || estado === 'NVNOCUMPLE') {
          if (!r.fecha_registro_nv) return false;
          if (ESTADOS_DESCARTADOS.includes(r.estado || '')) return false;
          const regStr =
            typeof r.fecha_registro_nv === 'string'
              ? r.fecha_registro_nv.split('T')[0]
              : new Date(r.fecha_registro_nv).toISOString().split('T')[0];
          const hoyKey = inicioSemana(new Date().toISOString().split('T')[0]);
          if (inicioSemana(regStr) !== hoyKey) return false;
          const promesa = fechaPromesaEfectiva(r);
          if (!promesa) return false;
          const compMs = new Date(promesa.fecha + 'T23:59:59').getTime();
          if (ESTADOS_PRE_SHIPPING.includes(r.estado)) {
            return estado === 'NVNOCUMPLE' && Date.now() > compMs;
          }
          const exitDate = r.fecha_shipping || r.fecha_en_ruta || r.fecha_entregado;
          if (!exitDate) return false;
          const cumple = new Date(exitDate).getTime() <= compMs;
          return estado === 'NVCUMPLE' ? cumple : !cumple;
        }
        if (estado === 'CANAL:PTM') return !!r.nv_ptm;
        if (estado === 'CANAL:ORANGE') return !!r.nv_orange;
        if (estado === 'CANAL:FARMAPACK') return !!r.nv_farmapack;
        if (estado === 'CANAL:VARIOS') return !!r.varios;
        if (estado === 'null' || estado === 'SIN ESTADO') return !r.estado;
        return r.estado === estado;
      });

      return filtered
        .map((r) => {
          let difAprobacion = null;
          if (r.fecha_aprobacion && r.fecha_aprobacion_real) {
            const sistema = new Date(r.fecha_aprobacion);
            const real = new Date(r.fecha_aprobacion_real);
            difAprobacion = Math.round(
              (real.getTime() - sistema.getTime()) / (1000 * 60 * 60 * 24)
            );
          }
          let diasEntrega = null;
          const promesa = fechaPromesaEfectiva(r);
          const fechaPromesaReal = promesa?.fecha || r.fecha_compromiso;
          const diasAtrasoIngreso = promesa?.diasAtraso || 0;
          if (r.fecha_despacho && fechaPromesaReal) {
            const desp = new Date(r.fecha_despacho);
            const comp = new Date(fechaPromesaReal);
            diasEntrega = Math.round((desp.getTime() - comp.getTime()) / (1000 * 60 * 60 * 24));
          }
          return {
            nv: (r.nv_ptm && String(r.nv_ptm)) || r.nv_orange || r.nv_farmapack || r.varios || '—',
            cliente: r.cliente || '—',
            vendedor: r.vendedor || '—',
            transportista: r.transportista || '—',
            division: r.division || '—',
            fecha_registro_nv: r.fecha_registro_nv || null,
            fecha_aprobacion: r.fecha_aprobacion || null,
            fecha_aprobacion_real: r.fecha_aprobacion_real || null,
            dif_aprobacion: difAprobacion,
            fecha_despacho: r.fecha_despacho || null,
            fecha_compromiso: r.fecha_compromiso || null,
            fecha_promesa_efectiva: fechaPromesaReal || null,
            dias_atraso_ingreso: diasAtrasoIngreso,
            dias_entrega: diasEntrega,
            tipo_despacho: r.tipo_despacho || null,
            reabierta: r.reabierta === true,
            motivo_reapertura: r.motivo_reapertura || '',
            fecha_reapertura: r.fecha_reapertura || null,
            estado: r.estado || '',
            shipping_subestado: r.shipping_subestado || '',
            shipping_pausa_desde: r.shipping_pausa_desde || null,
            shipping_pausa_hasta: r.shipping_pausa_hasta || null,
            shipping_pausa_motivo: r.shipping_pausa_motivo || '',
            shipping_pausa_total_segundos: Number(r.shipping_pausa_total_segundos) || 0,
            shipping_pausa_elegible_sla: r.shipping_pausa_elegible_sla === true
          };
        })
        .sort((a, b) => (b.fecha_aprobacion || '').localeCompare(a.fecha_aprobacion || ''));
    },
    {
      payload: { estado, dateFrom: dateFrom || null, dateTo: dateTo || null },
      slowMs: 1100,
      message: 'Detalle de operaciones por estado en dashboard'
    }
  );
}

// La tabla `audit_log` NO existe en la BD destino → sin consulta.
export async function fetchAuditStats() {
  return { operadores: [], total: 0 };
}

export async function fetchAuditRecent() {
  return [];
}

export async function fetchTendenciaHistorica(meses = 6) {
  const desde = new Date();
  desde.setMonth(desde.getMonth() - meses);
  const desdeStr = desde.toISOString().split('T')[0];

  const TENDENCIA_COLS =
    'estado,fecha_aprobacion,fecha_aprobacion_real,fecha_compromiso,fecha_despacho,fecha_entregado,fecha_estado,fecha_registro_nv,fecha_shipping,fecha_en_ruta,nv_ptm,nv_orange,nv_farmapack,varios,shipping_subestado,shipping_pausa_total_segundos,shipping_pausa_elegible_sla';
  const rows = await fetchAll(TENDENCIA_COLS, desdeStr);
  rows.forEach((r) => {
    r.estado = normalizaEstado(r.estado);
    if (!r.fecha_compromiso)
      r.fecha_compromiso = calcFechaCompromiso(r.fecha_aprobacion, r.fecha_aprobacion_real) || null;
  });

  const mesesMap = {};

  const MESES_LABEL = [
    'Ene',
    'Feb',
    'Mar',
    'Abr',
    'May',
    'Jun',
    'Jul',
    'Ago',
    'Sep',
    'Oct',
    'Nov',
    'Dic'
  ];

  rows.forEach((r) => {
    const fechaAprob = fechaAprobEfectiva(r);
    if (!fechaAprob) return;
    const d = new Date(fechaAprob);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!mesesMap[key]) {
      mesesMap[key] = {
        label: `${MESES_LABEL[d.getMonth()]} ${d.getFullYear()}`,
        entregadas: 0,
        aTiempo: 0,
        totalEval: 0,
        otifCumple: 0,
        otifTotal: 0,
        ltSum: 0,
        ltN: 0,
        activas: 0
      };
    }
    const m = mesesMap[key];

    if (ESTADOS_ACTIVOS.includes(r.estado)) m.activas++;

    if (ESTADOS_ENTREGADOS.includes(r.estado)) {
      m.entregadas++;

      if (r.fecha_despacho && r.fecha_compromiso) {
        const promesa = fechaPromesaEfectiva(r);
        if (promesa) {
          const diff =
            (new Date(r.fecha_despacho).getTime() - new Date(promesa.fecha).getTime()) /
            (1000 * 60 * 60 * 24);
          if (Math.abs(diff) <= 30) {
            m.totalEval++;
            if (diff <= 0) m.aTiempo++;
            m.otifTotal++;
            if (diff <= 0) m.otifCumple++;
          }
        }
      }

      const fin = r.fecha_entregado || r.fecha_despacho;
      const lt = diffDias(fechaAprobEfectiva(r), fin);
      if (lt !== null) {
        m.ltSum += lt;
        m.ltN++;
      }
    }
  });

  return Object.entries(mesesMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, m]) => ({
      label: m.label,
      entregadas: m.entregadas,
      pctATiempo: m.totalEval > 0 ? +((m.aTiempo / m.totalEval) * 100).toFixed(0) : null,
      otif: m.otifTotal > 0 ? +((m.otifCumple / m.otifTotal) * 100).toFixed(0) : null,
      leadTime: m.ltN > 0 ? +(m.ltSum / m.ltN).toFixed(1) : null,
      activas: m.activas
    }));
}

/* ──────────────── Dashboard Builder: lectura ──────────────── */
export async function fetchDashboards() {
  const { data, error } = await supabase
    .from('dashboard_layouts')
    .select('id, name, owner, min_role_edit, config')
    .order('updated_at', { ascending: false });
  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id,
    name: r.name,
    owner: r.owner,
    minRoleEdit: r.min_role_edit || 'supervisor',
    config: r.config || { widgets: [], gridLayout: [] }
  }));
}

/* ──────────────── Módulo Maestro: Transportistas (lectura) ──────────────── */
export async function fetchTransportistas(incluirInactivos = false) {
  if (!supabase) return [];
  let q = supabase
    .from('transportistas')
    .select('id, nombre, codigo, telefono, email, activo')
    .order('nombre', { ascending: true });
  if (!incluirInactivos) q = q.eq('activo', true);
  const { data, error } = await q;
  if (error || !data) return [];
  return data;
}

/* ──────────────── Módulo Maestro: Vendedores (lectura) ──────────────── */
export async function fetchVendedores(incluirInactivos = false) {
  if (!supabase) return [];
  let q = supabase
    .from('vendedores')
    .select('id, nombre, codigo, telefono, email, activo, centro_costo, division')
    .order('nombre', { ascending: true });
  if (!incluirInactivos) q = q.eq('activo', true);
  const { data, error } = await q;
  if (error || !data) return [];
  return data;
}

/* ──────────────── Campos calculados del Builder (lectura) ──────────────── */
export async function fetchCalculatedFields(incluirInactivos = false) {
  if (!supabase) return [];
  let q = supabase
    .from('builder_calculated_fields')
    .select('id, nombre, formula, tipo, descripcion, activo, created_by')
    .order('nombre', { ascending: true });
  if (!incluirInactivos) q = q.eq('activo', true);
  const { data, error } = await q;
  if (error || !data) return [];
  return data;
}

/** Muestra de NVs reales (para el preview del editor de campos calculados). */
const CALC_PREVIEW_COLS =
  'nv_ptm,nv_orange,nv_farmapack,varios,cliente,vendedor,transportista,estado,fecha_aprobacion,fecha_aprobacion_real,fecha_compromiso,fecha_despacho,fecha_facturacion,fecha_registro_nv,fecha_en_proceso,fecha_shipping,fecha_en_ruta,fecha_entregado,fecha_estado';
export async function fetchOperacionesSample(limit = 25) {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from(OPERACIONES_READ_VIEW)
    .select(CALC_PREVIEW_COLS)
    .order('fecha_estado', { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map((r) => mapOperacionRow(r));
}

/** Mapea una fila cruda de `operaciones` a la forma que consumen las fórmulas. */
function mapOperacionRow(r) {
  const fc =
    soloFecha(r.fecha_compromiso) ||
    calcFechaCompromiso(soloFecha(r.fecha_aprobacion), soloFecha(r.fecha_aprobacion_real));
  return {
    ...r,
    estado: normalizaEstado(r.estado) || r.estado,
    fecha_compromiso: fc || null,
    nv: r.nv_ptm ? String(r.nv_ptm) : r.nv_orange || r.nv_farmapack || r.varios || '—',
    fecha_entrega: r.fecha_entregado,
    fecha_creacion: r.fecha_registro_nv
  };
}

/** Bitácora / trazabilidad de una NV (creación, cambios de estado, ediciones).
 *  Lee la RPC `nv_bitacora` (migración 146) y la mapea a la forma que consume
 *  el feed de Actividad de NvDetalle. Si no hay canal, matchea por nº de N.V. */
export async function fetchAuditByNv(nv, canal = 'ptm', limit = 60) {
  if (!supabase || !nv) return [];
  const { data, error } = await supabase.rpc('nv_bitacora', {
    p_nv: String(nv),
    p_canal: canal ? String(canal).toLowerCase() : null,
    p_limit: limit
  });
  if (error || !data) return [];
  return data.map((e) => ({
    id: e.id,
    accion: e.accion,
    operador: e.operador || 'Sistema',
    campos: e.campos || '',
    estadoAnterior: e.estado_anterior,
    estadoNuevo: e.estado_nuevo,
    exito: e.exito !== false,
    timestamp: e.ts
  }));
}

/** Filas crudas de NVs ACTIVAS para el Builder (fuente "operaciones"). */
export async function fetchOperacionesRows() {
  const rows = await fetchActivas(CALC_PREVIEW_COLS + ',fecha_estado');
  return rows.map((r) => mapOperacionRow(r));
}

// ---------------------------------------------------------------------------
// TV Dashboard — fetch de estados activos + NVs por estado (panel interactivo)
// ---------------------------------------------------------------------------
export async function fetchTVEstados() {
  return runDashboardRead(
    'fetch_tv_estados',
    async () => {
      const cacheKey = 'default';
      const cached = getDashMapCache(tvEstadosCache, cacheKey, TV_ESTADOS_CACHE_TTL_MS);
      if (cached) return cached;

      const run = async () => {
        const rows = await fetchActivas(
          'nv_ptm, nv_orange, nv_farmapack, varios, cliente, vendedor, transportista, estado, tipo_nv, fecha_compromiso, fecha_estado, fecha_despacho, fecha_entregado, fecha_aprobacion, fecha_aprobacion_real, urgente, shipping_subestado, shipping_pausa_desde, shipping_pausa_motivo, shipping_pausa_elegible_sla', true
        );
        const hoyMs = Date.now();
        const msPerDay = 1000 * 60 * 60 * 24;
        const diasDesde = (f) =>
          f ? Math.floor((hoyMs - new Date(f + 'T12:00:00').getTime()) / msPerDay) : null;

        const grupos = {};
        const urgentes = [];
        let total = 0;

        rows.forEach((r) => {
          const est = normalizaEstado(r.estado) || 'Sin estado';
          const nv =
            (r.nv_ptm && String(r.nv_ptm)) || r.nv_orange || r.nv_farmapack || r.varios || '?';
          const canal = r.nv_ptm
            ? 'PTM'
            : r.nv_orange
              ? 'Orange'
              : r.nv_farmapack
                ? 'Farmapack'
                : 'Varios';
          const esUrgente = r.urgente === true || String(r.urgente) === 'true';
          const fechaEst = soloFecha(r.fecha_estado);
          const fechaAprob = soloFecha(r.fecha_aprobacion);
          const fechaAprobReal = soloFecha(r.fecha_aprobacion_real);
          const fechaAprobEfectivaVal = fechaAprobReal || fechaAprob;
          const fcRaw =
            r.fecha_compromiso || calcFechaCompromiso(r.fecha_aprobacion, r.fecha_aprobacion_real);
          const item = {
            nv,
            canal,
            estado: est,
            tipoNv: r.tipo_nv || 'Sin clasificar',
            cliente: r.cliente || '—',
            vendedor: r.vendedor || '—',
            transportista: r.transportista || '—',
            fecha_compromiso: soloFecha(fcRaw),
            fecha_estado: fechaEst,
            fecha_despacho: soloFecha(r.fecha_despacho),
            fecha_entregado: soloFecha(r.fecha_entregado),
            fecha_aprobacion: fechaAprob,
            fecha_aprobacion_real: fechaAprobReal,
            fecha_aprob_efectiva: fechaAprobEfectivaVal,
            diasEnEstado: diasDesde(fechaEst),
            diasDesdeAprobacion: diasDesde(fechaAprobEfectivaVal),
            shippingSubestado: r.shipping_subestado || '',
            shippingPausaDesde: r.shipping_pausa_desde || '',
            shippingPausaMotivo: r.shipping_pausa_motivo || '',
            shippingPausaElegibleSla: r.shipping_pausa_elegible_sla === true,
            urgente: esUrgente
          };
          if (!grupos[est]) grupos[est] = [];
          grupos[est].push(item);
          const estTerminal = [
            ESTADOS.ENTREGADO,
            ESTADOS.RECIBIDO_CONFORME,
            ESTADOS.RECIBIDO_OBS
          ].includes(est);
          if (esUrgente && !estTerminal) urgentes.push(item);
          total++;
        });

        const ORDEN = [...ESTADOS_ACTIVOS, ESTADOS.ENTREGADO, ...Object.keys(grupos).filter((e) => ![...ESTADOS_ACTIVOS, ESTADOS.ENTREGADO].includes(e))];
        const estados = ORDEN.filter((e) => (grupos[e]?.length || 0) > 0).map((e) => ({
          estado: e,
          cantidad: grupos[e].length,
          nvs: grupos[e].sort((a, b) => (b.urgente ? 1 : 0) - (a.urgente ? 1 : 0))
        }));

        return setDashMapCacheValue(tvEstadosCache, cacheKey, { estados, total, urgentes });
      };

      const promise = run().catch((error) => {
        tvEstadosCache.delete(cacheKey);
        throw error;
      });
      return setDashMapCachePromise(tvEstadosCache, cacheKey, promise);
    },
    {
      screen: 'PanelTV',
      payload: { source: 'tv_estados' },
      slowMs: 1200,
      message: 'Carga de estados para Modo TV'
    }
  );
}

// ---------------------------------------------------------------------------
// TV Dashboard v2 — datos completos para centro de control operacional
// ---------------------------------------------------------------------------
export async function fetchTVData() {
  return runDashboardRead(
    'fetch_tv_data',
    async () => {
      const [tvEstados, dashData] = await Promise.all([fetchTVEstados(), fetchDashboardData()]);

      const hoy = new Date().toISOString().slice(0, 10);
      const entregadasHoy =
        dashData.estadoTable?.filter((r) => r.fecha_entregado?.slice(0, 10) === hoy).length || 0;

      return {
        ...tvEstados,
        otif: dashData.otif,
        alertas: dashData.alertas,
        rankingTransportistas: dashData.rankingTransportistas,
        rankingVendedores: dashData.rankingVendedores,
        alertasOperacionales: dashData.alertasOperacionales,
        funnelEstados: dashData.funnelEstados,
        entregadasHoy
      };
    },
    {
      screen: 'PanelTV',
      payload: { source: 'tv_data' },
      slowMs: 1800,
      message: 'Carga integral del Modo TV del Panel'
    }
  );
}

// Exporta funciones puras internas para testing (no para uso en componentes).
export const _internal = {
  normalizaEstado,
  nvKey,
  dedupePorNv,
  diffDias,
  fechaAprobEfectiva,
  dentroRangoAprob,
  fechaPromesaEfectiva,
  evaluaFillRate,
  inicioSemana,
  fechaSalidaProceso
};
