import { describe, it, expect } from 'vitest';
import {
  lotesOf,
  totalCantidad,
  groupRecordsByPeriod,
  buildTraspasoEmail
} from '../services/traspasosService';

describe('traspasosService', () => {
  it('normaliza lotes heredados y suma cantidades', () => {
    expect(lotesOf({ cantidad: '5', partida: 'L1' })).toEqual([
      { cantidad: '5', partida: 'L1', serie: '' }
    ]);
    expect(
      totalCantidad({
        lotes: [
          { cantidad: '4', partida: 'A' },
          { cantidad: 6, partida: 'B' }
        ]
      })
    ).toBe(10);
  });

  it('agrupa registros por día, semana y carpeta', () => {
    const now = Date.now();
    const yesterday = now - 24 * 60 * 60 * 1000;
    const twoWeeksAgo = now - 14 * 24 * 60 * 60 * 1000;
    const rows = [
      { id: '1', sku: 'SKU1', folder: 'CALIDAD', createdAt: now },
      { id: '2', sku: 'SKU2', folder: 'CALIDAD', createdAt: yesterday },
      { id: '3', sku: 'SKU3', folder: '', createdAt: twoWeeksAgo }
    ];

    const byDay = groupRecordsByPeriod(rows, 'dia');
    expect(byDay[0].label).toBe('Hoy');
    expect(byDay[1].label).toBe('Ayer');
    expect(byDay.length).toBe(3);

    const byWeek = groupRecordsByPeriod(rows, 'semana');
    expect(byWeek.some((g) => g.label === 'Esta semana')).toBe(true);
    expect(byWeek.length).toBeGreaterThanOrEqual(2);

    const byFolder = groupRecordsByPeriod(rows, 'carpeta');
    expect(byFolder[0].label).toBe('CALIDAD');
    expect(byFolder[1].label).toBe('Sin carpeta');
  });

  it('genera correo HTML y texto para traspasos y ajustes', () => {
    const mailTras = buildTraspasoEmail(
      [
        {
          id: 't1',
          sku: '0SK74802810P',
          descripcion: 'CAMILLA',
          um: 'UNI',
          lotes: [{ cantidad: '2', partida: 'P1', serie: '' }],
          origen: '113 DISPONIBLE',
          destino: '21 DISPONIBLE'
        }
      ],
      'traspasos'
    );
    expect(mailTras.subject).toContain('0SK74802810P');
    expect(mailTras.html).toContain('ORIGEN');
    expect(mailTras.html).toContain('113 DISPONIBLE');
    expect(mailTras.text).toContain('113 DISPONIBLE  →  21 DISPONIBLE');

    const mailAj = buildTraspasoEmail(
      [
        {
          id: 'a1',
          sku: 'NVI1',
          descripcion: 'MESA',
          um: 'UNI',
          lotes: [{ cantidad: '4', partida: 'L9', serie: '' }],
          accion: 'SUMAR',
          destSku: 'NVI2',
          obs: 'Cambio código'
        }
      ],
      'ajustes'
    );
    expect(mailAj.html).toContain('sumar');
    expect(mailAj.html).toContain('NVI2');
    expect(mailAj.text).toContain('Cambio código');
  });
});
