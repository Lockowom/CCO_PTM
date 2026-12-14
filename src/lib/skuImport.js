const aliases = {
  codigo_producto: ['codproducto', 'codigoproducto', 'codigo', 'sku', 'codsku'],
  producto: ['producto', 'descripcion', 'descripcionproducto'],
  grupo: ['grupo', 'grupoproducto', 'gruposku'],
  unidad_medida: ['codumedida', 'codigounidadmedida', 'unidadmedida', 'unidad']
};

const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function skuImportLines(text) {
  return text.split('\n').map((line) => line.replace(/\r$/, '')).filter((line) => line.trim().length > 0);
}

export function parseSkuImportLine(line, separator) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"' && (quoted || value.trim() === '')) {
      if (quoted && line[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (char === separator && !quoted) {
      cells.push(value.trim());
      value = '';
    } else value += char;
  }
  cells.push(value.trim());
  if (quoted) throw new Error('Hay comillas sin cerrar en el archivo.');
  return cells;
}

export function skuHeaderMapping(cells, columns) {
  const mapping = {};
  for (const [index, cell] of cells.entries()) {
    const normalized = normalize(cell);
    const key = Object.keys(aliases).find((name) => aliases[name].includes(normalized));
    if (!key || !columns.some((column) => column.key === key)) continue;
    if (mapping[key] !== undefined) throw new Error(`La columna ${key} aparece más de una vez.`);
    mapping[key] = index;
  }
  if (!Object.keys(mapping).length) return null;
  const missing = columns.filter((column) => column.required && mapping[column.key] === undefined);
  if (missing.length) throw new Error(`Faltan encabezados obligatorios: ${missing.map((c) => c.label).join(', ')}.`);
  return mapping;
}
