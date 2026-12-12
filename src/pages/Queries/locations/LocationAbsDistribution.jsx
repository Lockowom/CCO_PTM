import { useEffect, useMemo, useState } from 'react';
import { fetchLocationCatalog } from './locationReadService';

const normalize = (value) => String(value || '').trim().toUpperCase();

export default function LocationAbsDistribution({ inventory, inventoryLoaded, skuRotation, onConsult }) {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('TODOS');
  const [limit, setLimit] = useState(50);
  useEffect(() => {
    let active = true;
    fetchLocationCatalog().then((rows) => { if (active) setCatalog(rows); })
      .catch(() => { if (active) setError('No se pudo consultar el catálogo maestro.'); });
    return () => { active = false; };
  }, []);
  const entries = useMemo(() => {
    if (!catalog || !inventoryLoaded) return [];
    const locations = new Map(catalog.map((row) => [normalize(row.ubicacion), row]));
    const q = normalize(query);
    return Object.entries(inventory).flatMap(([location, items]) => items.map((item) => {
      const rotation = skuRotation.get(normalize(item.codigo));
      const master = locations.get(normalize(location));
      return { ...item, location, rotation, master };
    })).filter((item) => {
      const matchesQuery = !q || [item.location, item.codigo, item.descripcion].some((value) => normalize(value).includes(q));
      return matchesQuery && (category === 'TODOS' || (category === 'SIN_DATOS' ? !item.rotation : normalize(item.rotation?.abs_categoria) === category));
    });
  }, [catalog, inventory, inventoryLoaded, skuRotation, query, category]);
  return <section className="mx-auto max-w-5xl space-y-4 px-4 pb-8">
    <h2 className="text-xl font-black text-slate-900">Distribución ABS en ubicaciones</h2>
    <p className="rounded-xl bg-sky-50 p-4 text-sm text-sky-900">La categoría pertenece al SKU y la marca de posición ABS al catálogo. Esta vista muestra solo registros actuales de CCO; no determina una zona preferente ni recomienda movimientos.</p>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2"><input value={query} onChange={(event) => { setQuery(event.target.value); setLimit(50); }} aria-label="Buscar SKU, descripción o ubicación" placeholder="SKU, descripción o ubicación" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" /><select value={category} onChange={(event) => { setCategory(event.target.value); setLimit(50); }} aria-label="Categoría ABS" className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="TODOS">Todas las categorías</option><option value="A">ABS A</option><option value="B">ABS B</option><option value="C">ABS C</option><option value="SIN_DATOS">Sin información disponible</option></select></div>
    {!catalog || !inventoryLoaded ? <p className="text-sm text-slate-600">Catálogo o registros CCO aún no disponibles.</p> : <><p className="text-sm text-slate-600">{entries.length} registros visibles. La ausencia de clasificación también puede indicar que la consulta ABS no está disponible.</p><div className="grid gap-2">{entries.slice(0, limit).map((item) => <article key={`${item.location}:${item.id}`} className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{item.codigo} · {item.location}</strong><button type="button" onClick={() => onConsult(item.location)} className="font-bold text-orange-700">Abrir ubicación</button></div><p className="mt-1 text-slate-600">{item.descripcion || 'Descripción sin informar'}</p><p className="mt-2 text-slate-700">Categoría del SKU: {item.rotation?.abs_categoria || 'SIN INFORMACIÓN'} · Rotación: {item.rotation?.rotacion || 'SIN INFORMACIÓN'}</p><p className="mt-1 text-xs text-slate-500">Posición ABS: {!item.master ? 'SIN COINCIDENCIA EXACTA EN CATÁLOGO' : item.master.es_ubicacion_abs ? 'SÍ' : 'NO MARCADA'} · Fuente: {item.fuente === 'putaway' ? 'asignación visual' : 'registro WMS CCO'}</p></article>)}</div>{entries.length > limit && <button type="button" onClick={() => setLimit((current) => current + 50)} className="text-sm font-bold text-orange-700">Mostrar más</button>}</>}
  </section>;
}
