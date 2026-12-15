import { describe, expect, it } from 'vitest';
import { getBatchStockStates } from '../pages/Queries/batchesStockStates';

describe('estados de partidas y series', () => {
  it('identifica reserva sin confundirla con tránsito', () => {
    expect(getBatchStockStates({ disponible: 0, reserva: 1, transitoria: 0, stock_total: 1 }))
      .toEqual([{ key: 'reserva', label: 'En reserva', value: 1 }]);
  });

  it('identifica tránsito y consignación por sus propias cantidades', () => {
    expect(getBatchStockStates({ transitoria: '2', stock_total: 2 })[0].label).toBe('En tránsito');
    expect(getBatchStockStates({ consignacion: 3, stock_total: 3 })[0].label).toBe('En consignación');
  });

  it('muestra todos los estados cuando el saldo está distribuido', () => {
    expect(getBatchStockStates({ disponible: 2, reserva: 1, transitoria: 3, consignacion: 4, stock_total: 10 }))
      .toEqual([
        { key: 'disponible', label: 'Disponible', value: 2 },
        { key: 'reserva', label: 'En reserva', value: 1 },
        { key: 'transitoria', label: 'En tránsito', value: 3 },
        { key: 'consignacion', label: 'En consignación', value: 4 }
      ]);
  });

  it('no inventa una categoría cuando no hay distribución', () => {
    expect(getBatchStockStates({ stock_total: 5 })[0]).toEqual({ key: 'unknown', label: 'Sin clasificar', value: 5 });
    expect(getBatchStockStates({ stock_total: 0 })[0].label).toBe('Sin stock');
    expect(getBatchStockStates({ stock_total: null })[0].label).toBe('Sin datos');
  });
});
