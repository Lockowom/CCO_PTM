import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ ranges: [], filters: [], failSecond: false, total: 501 }));
vi.mock('../supabase', () => ({ supabase: { from: () => {
  let start = 0;
  let soloConteo = false;
  const query = {
    select: (_columns, options) => { soloConteo = options?.head === true; return query; },
    gte: (field, value) => { mock.filters.push(['gte', field, value]); return query; },
    lte: (field, value) => { mock.filters.push(['lte', field, value]); return query; },
    order: () => query,
    range: (from, to) => { start = from; mock.ranges.push([from, to]); return query; },
    eq: (field, value) => { mock.filters.push(['eq', field, value]); return query; },
    then: (resolve) => resolve(soloConteo ? { data: null, error: null, count: mock.total } : start === 0
      ? { data: Array.from({ length: 500 }, (_, id) => ({ id })), error: null, count: mock.total }
      : mock.failSecond ? { data: null, error: new Error('Fallo de red'), count: mock.total } : { data: [{ id: 500 }], error: null, count: mock.total })
  };
  return query;
} } }));
import { fetchPvAgenda } from '../services/postventaService';

describe('consulta de agenda de Postventa', () => {
  beforeEach(() => { mock.ranges = []; mock.filters = []; mock.failSecond = false; mock.total = 501; });
  it('consulta el mes por fecha de visita y recupera todas las páginas', async () => {
    const tickets = await fetchPvAgenda({ desde: '2026-12-01', hasta: '2026-12-31', tecnico: 'Ana' });
    expect(tickets).toHaveLength(501);
    expect(mock.ranges).toEqual([[0, 499], [500, 999]]);
    expect(mock.filters).toContainEqual(['gte', 'fecha_programada', '2026-12-01']);
    expect(mock.filters).toContainEqual(['lte', 'fecha_programada', '2026-12-31']);
    expect(mock.filters).toContainEqual(['eq', 'tecnico_asignado', 'Ana']);
  });
  it('no solicita una página inexistente cuando el total es exactamente 500', async () => {
    mock.total = 500;
    const tickets = await fetchPvAgenda({ desde: '2026-12-01', hasta: '2026-12-31' });
    expect(tickets).toHaveLength(500);
    expect(mock.ranges).toEqual([[0, 499]]);
  });
  it('retorna una agenda vacía sin pedir un rango inválido', async () => {
    mock.total = 0;
    const tickets = await fetchPvAgenda({ desde: '2026-12-01', hasta: '2026-12-31' });
    expect(tickets).toEqual([]);
    expect(mock.ranges).toEqual([]);
  });
  it('rechaza filtros no admitidos y no entrega resultados parciales ante errores', async () => {
    await expect(fetchPvAgenda({ desde: '2026-12-01', hasta: '2026-12-31', campo: 'descripcion' })).rejects.toThrow('no es válido');
    mock.failSecond = true;
    await expect(fetchPvAgenda({ desde: '2026-12-01', hasta: '2026-12-31' })).rejects.toThrow('Fallo de red');
  });
});
