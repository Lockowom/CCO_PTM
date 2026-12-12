import { useMemo, useState } from 'react';
import LocationVolumePreview from './LocationVolumePreview';
import { calculateCapacity, orientationOptions } from './capacityMath';

const fields = [
  ['locationLength', 'Largo interior', 'cm'], ['locationWidth', 'Ancho interior', 'cm'], ['locationHeight', 'Alto interior', 'cm'],
  ['productLength', 'Largo del embalaje', 'cm'], ['productWidth', 'Ancho del embalaje', 'cm'], ['productHeight', 'Alto del embalaje', 'cm'],
  ['clearance', 'Holgura por dimensión', 'cm'], ['quantity', 'Cantidad solicitada', 'unidades'],
  ['unitWeight', 'Peso por unidad', 'kg'], ['maxWeight', 'Peso máximo disponible', 'kg']
];

export default function CapacitySimulator({ dimensions }) {
  const [values, setValues] = useState({ clearance: '0', ...(dimensions ? { locationLength: dimensions.locationLength, locationWidth: dimensions.locationWidth, locationHeight: dimensions.locationHeight } : {}) });
  const [allowed, setAllowed] = useState(['LAH']);
  const result = useMemo(() => calculateCapacity(values, allowed), [values, allowed]);
  return <section className="mx-auto max-w-4xl space-y-4 px-4 pb-8">
    <div><h2 className="text-xl font-black text-slate-900">Simulador de capacidad</h2><p className="mt-1 text-sm text-slate-500">Estimación de cajas rectangulares en una cuadrícula uniforme. No reserva espacio ni modifica inventario.</p></div>
    {dimensions && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Dimensiones declaradas para {dimensions.location}; registradas el {new Date(dimensions.recordedAt).toLocaleString('es-CL')}. Verifica su vigencia. El peso disponible debe determinarse por separado.</p>}
    <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map(([id, label, unit]) => <label key={id} className="text-xs font-bold text-slate-600">{label} ({unit})<input type="number" min="0" step={id === 'quantity' ? '1' : 'any'} value={values[id] ?? ''} onChange={(event) => setValues((prev) => ({ ...prev, [id]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label>)}
    </div>
    <LocationVolumePreview length={values.locationLength} width={values.locationWidth} height={values.locationHeight} />
    <fieldset className="rounded-2xl border border-slate-200 bg-white p-4"><legend className="px-2 text-sm font-bold text-slate-700">Orientaciones permitidas</legend><p className="mb-3 text-xs text-slate-500">El orden indica qué lado del embalaje se coloca en el largo, ancho y alto de la posición. Marca solo orientaciones autorizadas para el producto.</p><div className="grid gap-2 sm:grid-cols-2">{orientationOptions.map((option) => <label key={option.id} className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={allowed.includes(option.id)} onChange={(event) => setAllowed((previous) => event.target.checked ? [...previous, option.id] : previous.filter((id) => id !== option.id))} />{option.label}</label>)}</div></fieldset>
    {!result ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">SIN INFORMACIÓN: completa dimensiones positivas de hasta 1.000.000, holgura y cantidad entera, y selecciona al menos una orientación. Los pesos informados deben ser positivos.</p> : <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 space-y-1">
      <p>Volumen interior con holgura: <b>{result.volume.toLocaleString('es-CL')} cm³</b></p><p>Volumen solicitado: <b>{result.requestedVolume.toLocaleString('es-CL')} cm³</b> ({result.usage.toFixed(1)} % del volumen).</p>
      <p>Capacidad geométrica estimada: <b>{result.geometric} unidades</b>; {result.maxByWeight !== null ? `con límite de peso: ${result.max} unidades.` : 'peso no considerado.'}</p>
      <p>Mejor cuadrícula uniforme: <b>{result.best.label}</b>, {result.best.distribution.join(' × ')} embalajes por largo, ancho y alto de la posición.</p>
      <p className="font-bold">{Number(values.quantity) <= result.max ? 'La distribución uniforme estimada admite la cantidad, sujeta a validación física.' : 'La cantidad no cabe en esta estimación uniforme.'}</p>
      <details className="pt-2"><summary className="cursor-pointer font-bold">Ver orientaciones calculadas</summary><ul className="mt-2 list-disc pl-5">{result.orientations.map((option) => <li key={option.id}>{option.label}: {option.distribution.join(' × ')} = {option.maximum} unidades geométricas.</li>)}</ul></details>
      <p>{result.partialWeight ? 'Completa ambos pesos para considerar la restricción de peso. ' : ''}No considera geometrías irregulares, carga ya presente, estabilidad ni otras restricciones; no confirma disponibilidad física.</p>
    </div>}
  </section>;
}
