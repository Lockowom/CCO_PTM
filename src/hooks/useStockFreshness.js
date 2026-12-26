import { useQuery } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { esDiaHabilChile } from '../lib/feriadosChile';

// Tabs de Lotes y Series → tabla real
export const STOCK_TABLES = {
  partidas: 'tms_partidas',
  series: 'tms_series',
  farmapack: 'tms_farmapack',
  pesos: 'tms_pesos',
};

// Tablas sujetas a la regla de vigencia diaria (ciclo 06:00 → 06:00 en días hábiles CL)
export const TABLES_24H = ['tms_partidas', 'tms_series', 'tms_farmapack'];

export const RESET_HOUR = 6;
export const RESET_MIN = 0;
export const RESET_LABEL = `${String(RESET_HOUR).padStart(2, '0')}:${String(RESET_MIN).padStart(2, '0')}`;

// Extrae partes de fecha/hora reales en America/Santiago (independiente del reloj del dispositivo)
function getChileParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const map = {};
  fmt.formatToParts(date).forEach((p) => {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  });
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
  };
}

// Convierte una fecha calendario (YYYY, M, D) + HH:MM en America/Santiago a instante Date UTC real
function chileWallTimeToDate(year, month, day, hour = RESET_HOUR, minute = RESET_MIN) {
  // Estimación inicial en UTC-3; se corrige exactamente con el offset real de America/Santiago
  const guessUtc = Date.UTC(year, month - 1, day, hour + 3, minute, 0);
  const parts = getChileParts(new Date(guessUtc));
  const diffMin =
    (parts.day - day) * 1440 + (parts.hour - hour) * 60 + (parts.minute - minute);
  return new Date(guessUtc - diffMin * 60000);
}

function shiftYmd(year, month, day, delta) {
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

function toIsoYmd({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Inicio del ciclo vigente de stock en hora oficial de Chile (America/Santiago):
 * - En días hábiles de Chile (L–V sin feriados oficiales), el corte es a las 06:00 CL.
 * - Antes de las 06:00 CL, o durante fines de semana / feriados CL, retrocede a las
 *   06:00 CL del último día hábil de Chile para no marcar como vencido el stock del viernes.
 */
export function getCycleStart(now = new Date()) {
  const cl = getChileParts(now);
  let cursor = { year: cl.year, month: cl.month, day: cl.day };

  const beforeReset =
    cl.hour < RESET_HOUR || (cl.hour === RESET_HOUR && cl.minute < RESET_MIN);
  if (beforeReset) {
    cursor = shiftYmd(cursor.year, cursor.month, cursor.day, -1);
  }

  let guard = 0;
  while (!esDiaHabilChile(toIsoYmd(cursor)) && guard < 14) {
    cursor = shiftYmd(cursor.year, cursor.month, cursor.day, -1);
    guard += 1;
  }

  return chileWallTimeToDate(cursor.year, cursor.month, cursor.day, RESET_HOUR, RESET_MIN);
}

// Última carga (fecha + usuario) por cada tabla de stock, desde tms_historial_cargas.
export function useStockFreshness() {
  return useQuery({
    queryKey: ['stock_freshness'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tms_historial_cargas')
        .select('tabla_destino, usuario_nombre, fecha_carga')
        .in('tabla_destino', Object.values(STOCK_TABLES))
        .order('fecha_carga', { ascending: false })
        .limit(80);
      if (error) throw error;
      const latest = {};
      (data || []).forEach((r) => {
        if (r.tabla_destino && !latest[r.tabla_destino]) latest[r.tabla_destino] = r;
      });
      return latest;
    },
    // Se re-evalúa cada minuto para detectar el cruce de las 06:00 CL sin recargar.
    refetchInterval: 60000,
    staleTime: 30000,
  });
}
