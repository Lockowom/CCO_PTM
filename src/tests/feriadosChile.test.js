import { describe, expect, it } from 'vitest';
import {
  getFeriadosChile,
  esFeriadoChile,
  esDiaHabilChile,
  sumarDiasHabilesChile,
  calcFechaCompromisoChile,
  contarDiasHabilesChile
} from '../lib/feriadosChile';

describe('Calendario oficial de feriados de Chile y días hábiles', () => {
  it('detecta feriados fijos y móviles oficiales de 2026', () => {
    const feriados2026 = getFeriadosChile(2026);
    expect(feriados2026.get('2026-01-01')).toBe('Año Nuevo');
    expect(feriados2026.get('2026-04-03')).toBe('Viernes Santo');
    expect(feriados2026.get('2026-04-04')).toBe('Sábado Santo');
    expect(feriados2026.get('2026-05-01')).toBe('Día Nacional del Trabajo');
    expect(feriados2026.get('2026-05-21')).toBe('Día de las Glorias Navales');
    expect(feriados2026.get('2026-06-21')).toBe('Día Nacional de los Pueblos Indígenas');
    expect(feriados2026.get('2026-06-29')).toBe('San Pedro y San Pablo');
    expect(feriados2026.get('2026-07-16')).toBe('Día de la Virgen del Carmen');
    expect(feriados2026.get('2026-09-18')).toBe('Independencia Nacional');
    expect(feriados2026.get('2026-09-19')).toBe('Día de las Glorias del Ejército');
    expect(feriados2026.get('2026-10-12')).toBe('Encuentro de Dos Mundos');
    expect(feriados2026.get('2026-12-08')).toBe('Inmaculada Concepción');
    expect(feriados2026.get('2026-12-25')).toBe('Navidad');
  });

  it('aplica puentes legales de Fiestas Patrias (ej. 2024: 18 mié → 20 vie feriado)', () => {
    expect(esFeriadoChile('2024-09-20')).toBe(true);
    expect(esDiaHabilChile('2024-09-20')).toBe(false);
  });

  it('salta feriados al calcular fecha de compromiso (+2 días hábiles)', () => {
    // Jueves 24 dic 2026 + 2 días hábiles: salta vie 25 (Navidad) + sáb 26 + dom 27 → lun 28 (1) → mar 29 (2)
    expect(calcFechaCompromisoChile('2026-12-24')).toBe('2026-12-29');
    // Jueves 2 abr 2026 + 2 días hábiles: salta vie 3 (Viernes Santo) + sáb 4 + dom 5 → lun 6 (1) → mar 7 (2)
    expect(calcFechaCompromisoChile('2026-04-02')).toBe('2026-04-07');
    // Jueves 17 sep 2026 + 2 días hábiles: salta vie 18 + sáb 19 + dom 20 → lun 21 (1) → mar 22 (2)
    expect(calcFechaCompromisoChile('2026-09-17')).toBe('2026-09-22');
  });

  it('si la fecha base cae en feriado o fin de semana avanza primero al siguiente hábil', () => {
    // Viernes 25 dic 2026 (Navidad) → parte en lun 28 → +2 hábiles = mié 30 dic 2026
    const res = sumarDiasHabilesChile('2026-12-25', 2);
    expect(res.toISOString().slice(0, 10)).toBe('2026-12-30');
  });

  it('cuenta días hábiles reales (con signo) excluyendo fines de semana y feriados', () => {
    // Jue 24 dic → Lun 28 dic 2026 = 1 día hábil (no cuenta vie 25 Navidad ni sáb/dom)
    expect(contarDiasHabilesChile('2026-12-24', '2026-12-28')).toBe(1);
    expect(contarDiasHabilesChile('2026-12-28', '2026-12-24')).toBe(-1);
    expect(contarDiasHabilesChile('2026-12-24', '2026-12-25')).toBe(0);
    expect(contarDiasHabilesChile('2026-12-24', '2026-12-24')).toBe(0);
    // Semana Santa 2026: Jue 2 abr → Mar 7 abr = 2 días hábiles (lun 6 + mar 7)
    expect(contarDiasHabilesChile('2026-04-02', '2026-04-07')).toBe(2);
  });
});
