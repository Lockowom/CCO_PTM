import { describe, expect, it, vi } from 'vitest';

vi.mock('../supabase', () => ({ supabase: {} }));

import {
  EXPORT_COLUMNS_BY_TAB,
  getFefoStatus,
  matchesSubFilter,
  parseExpiryDate,
  sortRowsFefo
} from '../pages/Queries/batchesFefo';
import { getCycleStart } from '../hooks/useStockFreshness';

describe('batchesFefo', () => {
  const refNow = new Date(2026, 11, 26, 12, 0, 0); // 26-12-2026

  it('parsea fechas YYYY-MM-DD, DD-MM-YYYY y DD/MM/YYYY', () => {
    expect(parseExpiryDate('2027-03-15')?.getFullYear()).toBe(2027);
    expect(parseExpiryDate('15-03-2027')?.getMonth()).toBe(2);
    expect(parseExpiryDate('15/03/2027')?.getDate()).toBe(15);
    expect(parseExpiryDate('invalida')).toBeNull();
  });

  it('clasifica vencimientos FEFO (vencido, crítico ≤30d, por vencer ≤90d, vigente)', () => {
    expect(getFefoStatus('2026-12-20', refNow).level).toBe('expired');
    expect(getFefoStatus('2026-12-26', refNow).level).toBe('critical');
    expect(getFefoStatus('2027-01-15', refNow).level).toBe('critical');
    expect(getFefoStatus('2027-02-20', refNow).level).toBe('warning');
    expect(getFefoStatus('2027-08-01', refNow).level).toBe('ok');
  });

  it('ordena FEFO poniendo primero los que vencen antes y sin fecha al final', () => {
    const rows = [
      { id: 1, fecha_vencimiento: '' },
      { id: 2, fecha_vencimiento: '2027-06-01' },
      { id: 3, fecha_vencimiento: '10/01/2027' },
      { id: 4, fecha_vencimiento: '2026-12-01' }
    ];
    expect(sortRowsFefo(rows).map((r) => r.id)).toEqual([4, 3, 2, 1]);
  });

  it('filtra por SKU, producto y lote en partidas', () => {
    const row = {
      codigo_producto: 'NGE50151205P',
      producto: 'Bisturí Estéril #15',
      partida: 'LOTE-998',
      disponible: 10
    };
    expect(matchesSubFilter(row, 'partidas', 'nge501')).toBe(true);
    expect(matchesSubFilter(row, 'partidas', 'bisturí')).toBe(true);
    expect(matchesSubFilter(row, 'partidas', '998')).toBe(true);
    expect(matchesSubFilter(row, 'partidas', 'no-existe')).toBe(false);
  });

  it('exporta todas las columnas de partidas sin campos vacíos', () => {
    const row = {
      codigo_producto: 'SKU1',
      producto: 'Guante Nitrilo',
      unidad_medida: 'CJ',
      partida: 'L1',
      fecha_vencimiento: '2027-06-01',
      disponible: 5,
      reserva: 2,
      transitoria: 1,
      consignacion: 0,
      stock_total: 8
    };
    const vals = EXPORT_COLUMNS_BY_TAB.partidas.map((c) => c.get(row));
    expect(vals[0]).toBe('SKU1');
    expect(vals[1]).toBe('Guante Nitrilo');
    expect(vals[6]).toBe(5);
    expect(vals[10]).toBe(8);
  });

  it('getCycleStart retrocede al último día hábil CL en sábado después de Navidad', () => {
    // Sábado 26-12-2026 15:00 UTC (12:00 Chile) → último hábil fue Jueves 24-12-2026 06:00 CL (09:00 UTC)
    const cycle = getCycleStart(new Date('2026-12-26T15:00:00Z'));
    expect(cycle.toISOString()).toBe('2026-12-24T09:00:00.000Z');
  });
});
