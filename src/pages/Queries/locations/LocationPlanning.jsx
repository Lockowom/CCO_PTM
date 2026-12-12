import { useEffect, useMemo, useState } from 'react';
import { fetchLocationCatalog, fetchSkuRotation } from './locationReadService';
import DimensionComparison from './DimensionComparison';
import ProductCubing from './ProductCubing';
import SmartCandidates from './SmartCandidates';
import OperationalRules from './OperationalRules';

const key = (value) => String(value || '').trim().toUpperCase();

export default function LocationPlanning({ inventory, inventoryLoaded, lastLoadedAt, canCompareDimensions, canViewCubing, onConsult }) {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [sku, setSku] = useState('');
  const [submittedSku, setSubmittedSku] = useState('');
  const [revision, setRevision] = useState(0);
  const [onlyAbs, setOnlyAbs] = useState(false);
  const [limit, setLimit] = useState(20);
  const [rotationState, setRotationState] = useState({ sku: '', status: 'idle', data: null });
  const [productDimensions, setProductDimensions] = useState(null);
  useEffect(() => {
    let active = true;
    fetchLocationCatalog().then((rows) => { if (active) setCatalog(rows); })
      .catch(() => { if (active) setError('No se pudo leer el catálogo de ubicaciones.'); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!submittedSku) return undefined;
    let active = true;
    setRotationState({ sku: submittedSku, status: 'loading', data: null });
    Promise.resolve(fetchSkuRotation(submittedSku)).then(({ data, error: failure }) => {
      if (active) setRotationState({ sku: submittedSku, status: failure ? 'error' : 'ready', data: failure ? null : data });
    }).catch(() => { if (active) setRotationState({ sku: submittedSku, status: 'error', data: null }); });
    return () => { active = false; };
  }, [submittedSku, revision]);
  const result = useMemo(() => {
    if (!catalog || !inventoryLoaded || !submittedSku) return [];
    const itemMap = new Map(Object.entries(inventory).map(([location, items]) => [key(location), items]));
    return catalog.filter((row) => row.activo === true && row.tipo_uso === 'GENERAL' && (!onlyAbs || row.es_ubicacion_abs === true))
      .map((row) => ({ row, items: itemMap.get(key(row.ubicacion)) || [] }))
      .sort((a, b) => {
        const aKnown = a.items.some((item) => key(item.codigo) === submittedSku);
        const bKnown = b.items.some((item) => key(item.codigo) === submittedSku);
        return Number(bKnown) - Number(aKnown) || key(a.row.ubicacion).localeCompare(key(b.row.ubicacion), 'es', { numeric: true });
      });
  }, [catalog, inventory, inventoryLoaded, submittedSku, onlyAbs]);
  const rotation = rotationState.sku === submittedSku && rotationState.status === 'ready' ? rotationState.data : null;
  const rotationLabel = rotationState.sku !== submittedSku || rotationState.status === 'loading' ? 'CONSULTANDO' : rotationState.status === 'error' ? 'NO DISPONIBLE: ERROR DE CONSULTA' : rotation ? `${rotation.abs_categoria || 'SIN INFORMACIÓN'} · ${rotation.rotacion || 'SIN INFORMACIÓN'}` : 'SIN CLASIFICACIÓN EN EL CATÁLOGO';
  return <section className="mx-auto max-w-5xl space-y-4 px-4 pb-8">
    <h2 className="text-xl font-black text-slate-900">Posiciones para revisión</h2>
    <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Lista orientativa, no recomendación de almacenamiento confirmada. Revisa físicamente capacidad, disponibilidad, compatibilidad y restricciones antes de decidir. No reserva posiciones ni mueve productos.</p>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {catalog && canCompareDimensions && <OperationalRules catalog={catalog} onChanged={() => setRevision((value) => value + 1)} />}
    <form onSubmit={(event) => { event.preventDefault(); setSubmittedSku(key(sku)); setProductDimensions(null); setRevision((value) => value + 1); setLimit(20); }} className="flex flex-wrap gap-2"><input required maxLength={100} aria-label="SKU para revisar ubicaciones" value={sku} onChange={(event) => setSku(event.target.value)} placeholder="Código SKU exacto" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" /><button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white">Consultar</button></form>
    <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={onlyAbs} onChange={(event) => { setOnlyAbs(event.target.checked); setLimit(20); }} /> Mostrar solo posiciones marcadas ABS</label>
    {submittedSku && <>
      <p className="text-sm text-slate-700">SKU: <b>{submittedSku}</b> · ABS: {rotationLabel}</p>
      <p className="text-xs text-slate-500">Clasificación consultada en el catálogo del SKU, independientemente de su ubicación. Registros de ubicación CCO: {lastLoadedAt ? new Date(lastLoadedAt).toLocaleString('es-CL') : 'SIN INFORMACIÓN'}.</p>
      {canViewCubing && <ProductCubing key={`${submittedSku}:${revision}`} sku={submittedSku} onUse={canCompareDimensions ? setProductDimensions : undefined} />}
      {catalog && canCompareDimensions && <SmartCandidates key={`smart:${submittedSku}:${revision}`} catalog={catalog} sku={submittedSku} inventory={inventory} inventoryLoaded={inventoryLoaded} rotation={rotation} productDimensions={productDimensions} onConsult={onConsult} />}
      {catalog && canCompareDimensions && <DimensionComparison key={`${submittedSku}:${revision}`} catalog={catalog} sku={submittedSku} productDimensions={productDimensions} />}
      {!catalog || !inventoryLoaded ? <p className="text-sm text-slate-600">Esperando catálogo y registros CCO.</p> : <>
        <p className="text-sm text-slate-600">{result.length} posiciones activas de uso GENERAL. Las posiciones de Calidad, Transitorio y uso desconocido quedan fuera. Se muestran primero las que ya tienen un registro de este SKU; esto no confirma existencia física.</p>
        {result.length === 0 && <p className="text-sm text-slate-600">No hay posiciones para mostrar con estos filtros.</p>}
        <div className="grid gap-2">{result.slice(0, limit).map(({ row, items }) => <article key={row.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{row.ubicacion}</strong><button type="button" onClick={() => onConsult(row.ubicacion)} className="font-bold text-orange-700">Abrir consultor</button></div><p className="mt-1 text-slate-600">{items.some((item) => key(item.codigo) === submittedSku) ? 'SKU presente en registros CCO' : 'SKU sin coincidencia en registros cargados'} · {row.es_ubicacion_abs ? 'Posición marcada ABS' : 'Posición no marcada ABS'}</p><p className="mt-1 text-xs text-slate-500">Capacidad, estado físico y compatibilidad: NO VERIFICADOS.</p></article>)}</div>
        {result.length > limit && <button type="button" onClick={() => setLimit((current) => current + 20)} className="text-sm font-bold text-orange-700">Mostrar más</button>}
      </>}
    </>}
  </section>;
}
