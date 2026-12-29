import { describe, it, expect, vi } from 'vitest';

// Fila de prueba (hoisted para poder usarla dentro del mock del cliente supabase).
const { FILA } = vi.hoisted(() => ({
  FILA: {
    nv_ptm: 97369, nv_orange: '7001', cliente: 'BLUE PANDA SPA', vendedor: 'Sebastian Fraiman',
    factura: null, guia: 'G-123', transportista: null, empresa_transporte: 'STARKEN',
    bultos: 4, estado: 'Shipping', tipo_despacho: 'Normal', urgente: true,
    numero_envio: 'ENV-9', fecha_compromiso: '2026-07-14', fecha_despacho: null,
    centro_costo: 'CC1', division: 'MED',
  },
}));

// El servicio ahora lee tms_operaciones EN EL PROYECTO CCO (cliente autenticado),
// no un proyecto externo. Mockeamos el cliente supabase con un builder encadenable
// que devuelve FILA solo cuando se consulta por nv_ptm = 97369.
vi.mock('../supabase', () => ({
  supabase: {
    from: () => {
      let nvArg = null;
      let nvCol = null;
      const b = {
        select: () => b,
        eq: (col, v) => { nvCol = col; nvArg = v; return b; },
        order: () => b,
        limit: () => Promise.resolve({ data: (nvCol === 'nv_ptm' && nvArg === 97369) || (nvCol === 'nv_orange' && nvArg === '7001') ? [FILA] : nvCol === 'nv_orange' && nvArg === '9999' ? [FILA, FILA] : [], error: null }),
      };
      return b;
    },
  },
}));

const { fetchNvPanel, fetchNvPanelPorCanal, mapNvPanel } = await import('../services/panelPtm');

describe('Info de la N.V para Calidad · Salida (tms_operaciones CCO)', () => {
  it('mapNvPanel normaliza la fila (transportista cae a empresa_transporte)', () => {
    const i = mapNvPanel(FILA);
    expect(i.nv).toBe('97369');
    expect(i.cliente).toBe('BLUE PANDA SPA');
    expect(i.transportista).toBe('STARKEN');
    expect(i.bultos).toBe('4');
    expect(i.urgente).toBe(true);
    expect(mapNvPanel(null)).toBeNull();
  });

  it('fetchNvPanel consulta por número exacto y devuelve null si no existe', async () => {
    const i = await fetchNvPanel(' 97369 ');
    expect(i.cliente).toBe('BLUE PANDA SPA');
    expect(await fetchNvPanel('1')).toBeNull();
    expect(await fetchNvPanel('')).toBeNull();
  });

  it('busca Orange por su propio número y conserva la N.V. PTM vinculada', async () => {
    const info = await fetchNvPanelPorCanal('7001', 'orange');
    expect(info).toMatchObject({ nv: '7001', canal: 'Orange', nvPtm: '97369', nvOrange: '7001' });
    expect(await fetchNvPanelPorCanal('7001', 'ptm')).toBeNull();
  });

  it('no asocia resultados ambiguos o canales inválidos', async () => {
    await expect(fetchNvPanelPorCanal('9999', 'orange')).rejects.toThrow('más de una');
    await expect(fetchNvPanelPorCanal('7001', 'otro')).rejects.toThrow('canal válido');
    await expect(fetchNvPanelPorCanal('ABC', 'ptm')).rejects.toThrow('numérica');
  });
});
