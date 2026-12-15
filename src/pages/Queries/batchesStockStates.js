const CATEGORIES = [
  ['disponible', 'Disponible'],
  ['reserva', 'En reserva'],
  ['transitoria', 'En tránsito'],
  ['consignacion', 'En consignación']
];

const numberOrNull = (value) => {
  if (value == null || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

// Cada etiqueta representa su propia categoría, no el total combinado.
export function getBatchStockStates(row) {
  const states = CATEGORIES.flatMap(([key, label]) => {
    const value = numberOrNull(row[key]);
    return value > 0 ? [{ key, label, value }] : [];
  });
  if (states.length) return states;

  const total = numberOrNull(row.stock_total);
  if (total === null) return [{ key: 'unknown', label: 'Sin datos', value: null }];
  if (total === 0) return [{ key: 'empty', label: 'Sin stock', value: 0 }];
  return [{ key: 'unknown', label: 'Sin clasificar', value: total }];
}
