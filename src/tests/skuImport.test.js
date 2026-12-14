import { describe, expect, it } from 'vitest';
import { parseSkuImportLine, skuHeaderMapping, skuImportLines } from '../lib/skuImport';

const groupColumns = [
  { key: 'grupo', label: 'Grupo', required: true },
  { key: 'codigo_producto', label: 'Cod. Producto', required: true },
  { key: 'producto', label: 'Producto' },
  { key: 'unidad_medida', label: 'Cod. U. Medida' }
];
const masterColumns = groupColumns.filter((column) => column.key !== 'grupo').map((column) => ({
  ...column, required: ['codigo_producto', 'producto'].includes(column.key)
}));

describe('Importación de maestros SKU', () => {
  it('respeta columnas reordenadas y mantiene ceros iniciales', () => {
    const mapping = skuHeaderMapping(['Descripción', 'SKU', 'Grupo'], groupColumns);
    const cells = parseSkuImportLine('"Equipo, prueba",0AD76650105S,DIAGNÓSTICO', ',');
    expect(cells[mapping.codigo_producto]).toBe('0AD76650105S');
    expect(cells[mapping.producto]).toBe('Equipo, prueba');
    expect(cells[mapping.grupo]).toBe('DIAGNÓSTICO');
  });
  it('reconoce encabezados habituales para el maestro', () => {
    expect(skuHeaderMapping(['Cod. Producto', 'Producto', 'Cod. U. Medida'], masterColumns))
      .toEqual({ codigo_producto: 0, producto: 1, unidad_medida: 2 });
  });
  it('rechaza encabezados incompletos o ambiguos', () => {
    expect(() => skuHeaderMapping(['SKU', 'Producto'], groupColumns)).toThrow('Grupo');
    expect(() => skuHeaderMapping(['SKU', 'Código', 'Grupo'], groupColumns)).toThrow('más de una vez');
  });
  it('conserva formato sin encabezados y rechaza CSV truncado', () => {
    expect(skuHeaderMapping(['DIAGNÓSTICO', '0AD76650105S', 'Equipo'], groupColumns)).toBeNull();
    expect(() => parseSkuImportLine('"Equipo sin cierre,0AD76650105S', ',')).toThrow('comillas');
    expect(parseSkuImportLine('Equipo 2";SKU', ';')).toEqual(['Equipo 2"', 'SKU']);
  });
  it('no desplaza columnas si la primera celda está vacía', () => {
    const lines = skuImportLines('Grupo\tCod. Producto\tProducto\n\t0045689789\tPENDON\n');
    const mapping = skuHeaderMapping(parseSkuImportLine(lines[0], '\t'), groupColumns);
    const cells = parseSkuImportLine(lines[1], '\t');
    expect(cells[mapping.grupo]).toBe('');
    expect(cells[mapping.codigo_producto]).toBe('0045689789');
  });
});
