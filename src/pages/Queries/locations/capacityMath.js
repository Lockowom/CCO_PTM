export const orientationOptions = [
  { id: 'LAH', label: 'Largo × ancho × alto', indexes: [0, 1, 2] },
  { id: 'LHA', label: 'Largo × alto × ancho', indexes: [0, 2, 1] },
  { id: 'ALH', label: 'Ancho × largo × alto', indexes: [1, 0, 2] },
  { id: 'AHL', label: 'Ancho × alto × largo', indexes: [1, 2, 0] },
  { id: 'HLA', label: 'Alto × largo × ancho', indexes: [2, 0, 1] },
  { id: 'HAL', label: 'Alto × ancho × largo', indexes: [2, 1, 0] }
];

const keys = ['locationLength', 'locationWidth', 'locationHeight', 'productLength', 'productWidth', 'productHeight', 'clearance', 'quantity', 'unitWeight', 'maxWeight'];

// Estimación uniforme; no confirma espacio libre, peso disponible ni compatibilidad.
export function calculateCapacity(values, allowed) {
  const n = Object.fromEntries(keys.map((key) => [key, values[key] === '' || values[key] == null ? null : Number(values[key])]));
  const required = ['locationLength', 'locationWidth', 'locationHeight', 'productLength', 'productWidth', 'productHeight', 'quantity'];
  if (required.some((key) => !Number.isFinite(n[key]) || n[key] <= 0 || n[key] > 1000000) || !Number.isSafeInteger(n.quantity) || !Number.isFinite(n.clearance) || n.clearance < 0 || !allowed.length) return null;
  if (['unitWeight', 'maxWeight'].some((key) => n[key] !== null && (!Number.isFinite(n[key]) || n[key] <= 0 || n[key] > 1000000))) return null;
  const dims = [n.locationLength, n.locationWidth, n.locationHeight].map((value) => value - n.clearance);
  if (dims.some((value) => value <= 0)) return null;
  const product = [n.productLength, n.productWidth, n.productHeight];
  const orientations = orientationOptions.filter((option) => allowed.includes(option.id)).map((option) => {
    const shape = option.indexes.map((index) => product[index]);
    const distribution = shape.map((side, index) => Math.floor(dims[index] / side));
    return { ...option, shape, distribution, maximum: distribution.reduce((total, count) => total * count, 1) };
  });
  if (!orientations.length || orientations.some((item) => !Number.isSafeInteger(item.maximum))) return null;
  const best = orientations.reduce((previous, item) => item.maximum > previous.maximum ? item : previous);
  const geometric = best.maximum;
  const hasWeights = n.unitWeight !== null || n.maxWeight !== null;
  const weightValid = n.unitWeight > 0 && n.maxWeight > 0;
  const maxByWeight = weightValid ? Math.floor(n.maxWeight / n.unitWeight) : null;
  const max = weightValid ? Math.min(geometric, maxByWeight) : geometric;
  const volume = dims.reduce((a, b) => a * b, 1);
  const requestedVolume = product.reduce((a, b) => a * b, 1) * n.quantity;
  if (!Number.isFinite(volume) || !Number.isFinite(requestedVolume) || !Number.isFinite(requestedVolume / volume * 100)) return null;
  return { geometric, max, maxByWeight, volume, requestedVolume, best, orientations, usage: requestedVolume / volume * 100, partialWeight: hasWeights && !weightValid };
}
