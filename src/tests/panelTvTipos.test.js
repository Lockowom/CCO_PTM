import { describe, expect, it } from 'vitest';
import { filtrarTipoNv, resumirTiposNv } from '../pages/Panel/tv/tvTipos';

describe('tipos de N.V. en modo TV', () => {
  const nvs = [{ tipoNv: 'N.V Ortopedia' }, { tipoNv: 'N.V Mobiliario' }, { tipoNv: null }];
  it('filtra por tipo y conserva las antiguas sin clasificación', () => {
    expect(filtrarTipoNv(nvs, 'Todos')).toHaveLength(3);
    expect(filtrarTipoNv(nvs, 'N.V Ortopedia')).toHaveLength(1);
    expect(filtrarTipoNv(nvs, 'Sin clasificar')).toHaveLength(1);
  });
  it('desglosa los totales por tipo', () => {
    expect(resumirTiposNv(nvs, ['N.V Ortopedia', 'Sin clasificar'])).toEqual([
      { tipo: 'N.V Ortopedia', cantidad: 1 }, { tipo: 'Sin clasificar', cantidad: 1 }
    ]);
  });
});
