// ============================================================================
//  Calendario oficial de feriados nacionales de Chile + Días Hábiles (SSOT)
//  Cubre feriados fijos, Semana Santa (algoritmo gregoriano), Ley 19.668
//  (traslado a lunes), Ley 20.299 (31 oct), Ley 21.357 (Pueblos Indígenas) y
//  Leyes 20.215 / 20.983 (puentes de Fiestas Patrias y Año Nuevo).
// ============================================================================

const SOLSTICIO_INVIERNO_CHILE = {
  2023: '06-21',
  2024: '06-20',
  2025: '06-20',
  2026: '06-21',
  2027: '06-21',
  2028: '06-20',
  2029: '06-20',
  2030: '06-21'
};

// Feriados extraordinarios decretados por ley (elecciones/censos) si aplican.
const FERIADOS_EXTRAORDINARIOS = {
  '2024-10-27': 'Elecciones Municipales y Regionales',
  '2025-11-16': 'Elecciones Presidenciales y Parlamentarias',
  '2025-12-14': 'Segunda Vuelta Presidencial'
};

const holidaysCache = new Map();

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toIsoLocal(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function normalizeIsoDate(input) {
  if (!input) return '';
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? '' : toIsoLocal(input);
  }
  const s = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : toIsoLocal(d);
}

function parseIsoNoon(iso) {
  const clean = normalizeIsoDate(iso);
  if (!clean) return null;
  const d = new Date(`${clean}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Algoritmo gregoriano (Meeus/Jones/Butcher) para Domingo de Resurrección.
function computeEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12, 0, 0);
}

// Ley 19.668: si cae martes, miércoles o jueves → lunes anterior; si cae viernes → lunes siguiente.
function applyMondayRule(year, monthIndex, day) {
  const d = new Date(year, monthIndex, day, 12, 0, 0);
  const dow = d.getDay();
  if (dow === 2) d.setDate(d.getDate() - 1);
  else if (dow === 3) d.setDate(d.getDate() - 2);
  else if (dow === 4) d.setDate(d.getDate() - 3);
  else if (dow === 5) d.setDate(d.getDate() + 3);
  return toIsoLocal(d);
}

/**
 * Devuelve un Map<'YYYY-MM-DD', 'Nombre'> con todos los feriados legales
 * nacionales de Chile para el año indicado (cacheado por año).
 */
export function getFeriadosChile(year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1900 || y > 2100) return new Map();
  if (holidaysCache.has(y)) return holidaysCache.get(y);

  const map = new Map();
  const add = (iso, name) => {
    if (iso) map.set(iso, name);
  };

  // Fijos nacionales
  add(`${y}-01-01`, 'Año Nuevo');
  add(`${y}-05-01`, 'Día Nacional del Trabajo');
  add(`${y}-05-21`, 'Día de las Glorias Navales');
  add(`${y}-07-16`, 'Día de la Virgen del Carmen');
  add(`${y}-08-15`, 'Asunción de la Virgen');
  add(`${y}-09-18`, 'Independencia Nacional');
  add(`${y}-09-19`, 'Día de las Glorias del Ejército');
  add(`${y}-11-01`, 'Día de Todos los Santos');
  add(`${y}-12-08`, 'Inmaculada Concepción');
  add(`${y}-12-25`, 'Navidad');

  // Semana Santa (Viernes y Sábado Santo)
  const easter = computeEasterSunday(y);
  const goodFriday = new Date(easter);
  goodFriday.setDate(easter.getDate() - 2);
  const holySaturday = new Date(easter);
  holySaturday.setDate(easter.getDate() - 1);
  add(toIsoLocal(goodFriday), 'Viernes Santo');
  add(toIsoLocal(holySaturday), 'Sábado Santo');

  // Día Nacional de los Pueblos Indígenas (Ley 21.357, desde 2021)
  if (y >= 2021) {
    add(`${y}-${SOLSTICIO_INVIERNO_CHILE[y] || '06-21'}`, 'Día Nacional de los Pueblos Indígenas');
  }

  // Ley 19.668: San Pedro y San Pablo (29 jun) y Encuentro de Dos Mundos (12 oct)
  add(applyMondayRule(y, 5, 29), 'San Pedro y San Pablo');
  add(applyMondayRule(y, 9, 12), 'Encuentro de Dos Mundos');

  // Ley 20.299: Día de las Iglesias Evangélicas (31 oct; mar → vie 27 oct; mié → vie 2 nov)
  const oct31 = new Date(y, 9, 31, 12, 0, 0);
  const oct31Dow = oct31.getDay();
  if (oct31Dow === 2) add(`${y}-10-27`, 'Día de las Iglesias Evangélicas y Protestantes');
  else if (oct31Dow === 3) add(`${y}-11-02`, 'Día de las Iglesias Evangélicas y Protestantes');
  else add(`${y}-10-31`, 'Día de las Iglesias Evangélicas y Protestantes');

  // Puentes legales: Año Nuevo (Ley 20.983) y Fiestas Patrias (Ley 20.215 / 20.983)
  const jan1Dow = new Date(y, 0, 1, 12, 0, 0).getDay();
  if (jan1Dow === 0) add(`${y}-01-02`, 'Feriado adicional Año Nuevo');

  const sep18Dow = new Date(y, 8, 18, 12, 0, 0).getDay();
  if (sep18Dow === 2) add(`${y}-09-17`, 'Feriado adicional Fiestas Patrias');
  else if (sep18Dow === 3) add(`${y}-09-20`, 'Feriado adicional Fiestas Patrias');
  else if (sep18Dow === 6) add(`${y}-09-17`, 'Feriado adicional Fiestas Patrias');

  const sep19Dow = new Date(y, 8, 19, 12, 0, 0).getDay();
  if (sep19Dow === 4) add(`${y}-09-20`, 'Feriado adicional Fiestas Patrias');

  // Extraordinarios
  Object.entries(FERIADOS_EXTRAORDINARIOS).forEach(([iso, name]) => {
    if (iso.startsWith(`${y}-`)) add(iso, name);
  });

  holidaysCache.set(y, map);
  return map;
}

export function nombreFeriadoChile(dateOrIso) {
  const iso = normalizeIsoDate(dateOrIso);
  if (!iso) return null;
  const year = Number(iso.slice(0, 4));
  return getFeriadosChile(year).get(iso) || null;
}

export function esFeriadoChile(dateOrIso) {
  return Boolean(nombreFeriadoChile(dateOrIso));
}

export function esDiaHabilChile(dateOrIso) {
  const d = parseIsoNoon(dateOrIso);
  if (!d) return false;
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  return !esFeriadoChile(toIsoLocal(d));
}

/**
 * Suma `days` días hábiles de Chile (lunes a viernes, excluyendo feriados oficiales).
 * Si `startDate` cae en fin de semana o feriado, avanza primero al próximo día hábil.
 * Devuelve un objeto Date (compatible con el contrato histórico de addBusinessDays).
 */
export function sumarDiasHabilesChile(startDate, days = 0) {
  const base = startDate instanceof Date ? new Date(startDate) : parseIsoNoon(startDate);
  if (!base || Number.isNaN(base.getTime())) return new Date(NaN);
  base.setHours(12, 0, 0, 0);

  while (!esDiaHabilChile(base)) {
    base.setDate(base.getDate() + 1);
  }

  let remaining = Math.max(0, Math.round(Number(days) || 0));
  while (remaining > 0) {
    base.setDate(base.getDate() + 1);
    if (esDiaHabilChile(base)) remaining -= 1;
  }
  return base;
}

/**
 * Calcula fecha de compromiso (+2 días hábiles chilenos por defecto).
 * Prioridad: `fechaAprobacionReal` > `fechaAprobacion`.
 */
export function calcFechaCompromisoChile(fechaAprobacion, fechaAprobacionReal, diasHabiles = 2) {
  const base = normalizeIsoDate(fechaAprobacionReal) || normalizeIsoDate(fechaAprobacion);
  if (!base) return '';
  const result = sumarDiasHabilesChile(base, diasHabiles);
  return Number.isNaN(result.getTime()) ? '' : toIsoLocal(result);
}

/**
 * Cuenta los días hábiles de Chile (con signo) entre `fromDate` y `toDate`,
 * excluyendo sábados, domingos y feriados oficiales de Chile.
 * - Mismo día => 0
 * - Jue 24/12/2026 → Lun 28/12/2026 => 1 (excluye Vie 25 Navidad + Sáb 26 + Dom 27)
 * - Si `toDate < fromDate` => devuelve número negativo (ej. -2).
 */
export function contarDiasHabilesChile(fromDate, toDate) {
  const fromIso = normalizeIsoDate(fromDate);
  const toIso = normalizeIsoDate(toDate);
  if (!fromIso || !toIso) return null;
  if (fromIso === toIso) return 0;

  const forward = toIso > fromIso;
  const start = parseIsoNoon(forward ? fromIso : toIso);
  const end = parseIsoNoon(forward ? toIso : fromIso);
  if (!start || !end) return null;

  // Safety cap: evita loops extremos con fechas corruptas (> 2 años)
  const rawDays = Math.abs(Math.round((end.getTime() - start.getTime()) / 86400000));
  if (rawDays > 730) return null;

  let count = 0;
  const cursor = new Date(start);
  while (toIsoLocal(cursor) < toIsoLocal(end)) {
    cursor.setDate(cursor.getDate() + 1);
    if (esDiaHabilChile(cursor)) count += 1;
  }
  return forward ? count : -count;
}
