import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';
import { calculateCapacity, orientationOptions } from './capacityMath';

const initial = { productLength: '', productWidth: '', productHeight: '', quantity: '', clearance: '0' };

export default function DimensionComparison({ catalog, sku, productDimensions }) {
  const [selected, setSelected] = useState([]);
  const [choice, setChoice] = useState('');
  const [values, setValues] = useState(initial);
  const [allowed, setAllowed] = useState(['LAH']);
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const controller = useRef(null);
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; controller.current?.abort(); }, []);
  useEffect(() => {
    if (!productDimensions) return;
    request.current += 1;
    controller.current?.abort();
    setLoading(false);
    setValues((previous) => ({ ...previous, productLength: productDimensions.productLength, productWidth: productDimensions.productWidth, productHeight: productDimensions.productHeight }));
    setResults(null); setError('');
  }, [productDimensions]);
  const candidates = catalog.filter((row) => row.activo === true && row.tipo_uso === 'GENERAL').slice().sort((a, b) => String(a.ubicacion).localeCompare(String(b.ubicacion), 'es', { numeric: true }));
  const invalidate = () => { setResults(null); setError(''); };
  const add = () => {
    const row = candidates.find((item) => item.id === choice);
    if (!row || selected.some((item) => item.id === row.id) || selected.length >= 6) return;
    setSelected((previous) => [...previous, row]); setChoice(''); invalidate();
  };
  const compare = async (event) => {
    event.preventDefault();
    if (!selected.length || !allowed.length) { setError('Selecciona al menos una ubicación y una orientación.'); return; }
    const required = ['productLength', 'productWidth', 'productHeight', 'quantity'];
    if (required.some((field) => !Number.isFinite(Number(values[field])) || Number(values[field]) <= 0 || Number(values[field]) > 1000000) || !Number.isSafeInteger(Number(values.quantity)) || values.clearance === '' || !Number.isFinite(Number(values.clearance)) || Number(values.clearance) < 0 || Number(values.clearance) > 1000000) { setError('Completa dimensiones positivas, cantidad entera y holgura válida.'); return; }
    const current = ++request.current;
    controller.current?.abort(); controller.current = new AbortController();
    const signal = controller.current.signal;
    setLoading(true); setResults(null); setError('');
    const fetched = await Promise.all(selected.map(async (location) => {
      try {
        const query = supabase.from('wms_ubicacion_dimensiones_registro').select('largo_cm,ancho_cm,alto_cm,creado_en').eq('ubicacion_id', location.id).order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
        const { data, error: failure } = await withTimeout(query, { signal, label: 'Dimensiones de Ubicaciones' });
        if (failure) throw failure;
        if (!data) return { location, status: 'MISSING' };
        const estimate = calculateCapacity({ ...values, locationLength: data.largo_cm, locationWidth: data.ancho_cm, locationHeight: data.alto_cm }, allowed);
        return { location, status: estimate ? 'READY' : 'INVALID', measurement: data, estimate };
      } catch (_) { return { location, status: 'ERROR' }; }
    }));
    if (current === request.current) { setResults(fetched); setLoading(false); }
  };
  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal';
  return <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold text-slate-900">Comparar medidas declaradas · {sku}</h3><p className="mt-1 text-xs text-slate-500">Elige hasta seis posiciones generales activas según el catálogo cargado; verifica su estado vigente antes de cualquier decisión. Se calcula una cuadrícula uniforme sobre la última medición declarada; no se evalúan carga existente, peso, disponibilidad, compatibilidad ni restricciones físicas. No reserva espacio ni asigna productos.</p>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <form onSubmit={compare} className="mt-3 space-y-3"><fieldset disabled={loading} className="space-y-3 disabled:opacity-60"><div className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 text-xs font-bold">Posición<select value={choice} onChange={(event) => setChoice(event.target.value)} className={input}><option value="">Seleccionar</option>{candidates.map((row) => <option key={row.id} value={row.id}>{row.ubicacion}{row.es_ubicacion_abs ? ' · ABS' : ''}</option>)}</select></label><button type="button" disabled={!choice || selected.length >= 6} onClick={add} className="rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50">Agregar</button></div><div className="flex flex-wrap gap-2">{selected.map((row) => <button type="button" key={row.id} onClick={() => { setSelected((previous) => previous.filter((item) => item.id !== row.id)); invalidate(); }} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold">{row.ubicacion} · quitar</button>)}</div><div className="grid gap-3 sm:grid-cols-2">{[['productLength', 'Largo embalaje (cm)'], ['productWidth', 'Ancho embalaje (cm)'], ['productHeight', 'Alto embalaje (cm)'], ['quantity', 'Cantidad a simular'], ['clearance', 'Holgura por dimensión (cm)']].map(([field, label]) => <label key={field} className="text-xs font-bold">{label}<input type="number" min="0" step={field === 'quantity' ? '1' : 'any'} value={values[field]} onChange={(event) => { setValues((previous) => ({ ...previous, [field]: event.target.value })); invalidate(); }} className={input} /></label>)}</div><div><p className="text-xs font-bold">Orientaciones autorizadas del embalaje</p><div className="mt-2 grid gap-2 sm:grid-cols-2">{orientationOptions.map((option) => <label key={option.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={allowed.includes(option.id)} onChange={(event) => { const checked = event.target.checked; setAllowed((previous) => checked ? [...previous, option.id] : previous.filter((id) => id !== option.id)); invalidate(); }} />{option.label}</label>)}</div></div></fieldset><button disabled={loading} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Consultando medidas…' : 'Comparar geometría'}</button></form>
    {results && <div className="mt-4 space-y-2"><p className="text-xs font-bold text-slate-600">Resultados geométricos para {sku}; no son recomendaciones ni confirmación de capacidad disponible.</p>{results.map(({ location, status, measurement, estimate }) => <article key={location.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"><strong>{location.ubicacion}{location.es_ubicacion_abs ? ' · posición ABS' : ''}</strong>{status === 'ERROR' ? <p className="text-red-700">No se pudo consultar la medición o el permiso. Comprueba la migración y vuelve a intentar.</p> : status === 'MISSING' ? <p className="text-slate-600">SIN MEDICIÓN DECLARADA VISIBLE.</p> : status === 'INVALID' ? <p className="text-slate-600">No se puede calcular con estas medidas y holgura.</p> : <><p className="mt-1 text-slate-700">Máximo geométrico estimado: {estimate.geometric} · orientación: {estimate.best.label} · cuadrícula: {estimate.best.distribution.join(' × ')}.</p><p className="text-slate-700">{Number(values.quantity) <= estimate.geometric ? 'La cuadrícula admite la cantidad simulada.' : 'La cuadrícula no admite la cantidad simulada.'} Verificación física y peso: PENDIENTES.</p><p className="mt-1 text-xs text-slate-500">Medidas declaradas: {measurement.largo_cm} × {measurement.ancho_cm} × {measurement.alto_cm} cm · registro: {new Date(measurement.creado_en).toLocaleString('es-CL', { timeZone: 'America/Santiago' })}.</p></>}</article>)}</div>}
  </section>;
}
