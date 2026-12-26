// Helpers de fechas del módulo Ingresar (port de lib/format.ts + lib/businessDays.ts).

/** Recorta un timestamp ISO a YYYY-MM-DD. Retorna `fallback` si el valor es falsy o no es string válido. */
export function soloFecha(v, fallback = '') {
  if (!v) return fallback;
  return typeof v === 'string' && v.length >= 10 ? v.slice(0, 10) : String(v);
}

/**
 * Formatea una fecha a "DD-MM-YYYY" SIN usar `new Date(...)` → sin corrimiento
 * por zona horaria. Toma el literal YYYY-MM-DD (recorta el timestamp si viene
 * con hora) y lo reordena. Muestra el dato EXACTO guardado. Para nulos devuelve
 * `fallback`.
 */
export function fmtFechaCL(v, fallback = '—') {
  if (!v) return fallback;
  const s = String(v).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(v);
}

import { sumarDiasHabilesChile, calcFechaCompromisoChile } from '../../../lib/feriadosChile';

/**
 * Suma `days` días hábiles de Chile (lun–vie, excluyendo feriados oficiales).
 * Si `startDate` cae en fin de semana o feriado, avanza al próximo día hábil.
 */
export function addBusinessDays(startDate, days) {
  return sumarDiasHabilesChile(startDate, days);
}

/**
 * Calcula la fecha compromiso: base + 2 días hábiles chilenos (sin feriados).
 * Prioridad: `fechaAprobacionReal` > `fechaAprobacion`.
 */
export function calcFechaCompromiso(fechaAprobacion, fechaAprobacionReal) {
  return calcFechaCompromisoChile(fechaAprobacion, fechaAprobacionReal, 2);
}
