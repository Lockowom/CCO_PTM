import { useEffect, useMemo, useState } from 'react';
import { fetchLocationCatalog } from './locationReadService';
import LocationQr from './LocationQr';
import LocationObservationHistory from './LocationObservationHistory';
import LocationMasterHistory from './LocationMasterHistory';
import LocationEvidence from './LocationEvidence';
import UnitStateManager from './UnitStateManager';
import CapacityDeclaration from './CapacityDeclaration';

const key = (value) => String(value || '').trim().toUpperCase();

export default function LocationOverview({ inventory, inventoryLoaded, lastLoadedAt, canViewHistory, onConsult }) {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [useType, setUseType] = useState('TODOS');
  const [status, setStatus] = useState('TODOS');
  const [absOnly, setAbsOnly] = useState(false);
  const [limit, setLimit] = useState(50);
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    let active = true;
    fetchLocationCatalog().then((rows) => { if (active) setCatalog(rows); })
      .catch(() => { if (active) setError('No se pudo consultar el catálogo maestro.'); });
    return () => { active = false; };
  }, []);
  const itemsByLocation = useMemo(() => new Map(Object.entries(inventory).map(([location, items]) => [key(location), items])), [inventory]);
  const filtered = useMemo(() => {
    const q = key(query);
    return (catalog || []).filter((row) => {
      const items = itemsByLocation.get(key(row.ubicacion)) || [];
      const matchesQuery = !q || [row.ubicacion, row.descripcion, ...items.flatMap((item) => [item.codigo, item.descripcion, item.serie, item.partida])].some((value) => key(value).includes(q));
      return matchesQuery && (useType === 'TODOS' || row.tipo_uso === useType) &&
        (status === 'TODOS' || (status === 'ACTIVA' ? row.activo === true : row.activo === false)) &&
        (!absOnly || row.es_ubicacion_abs === true);
    });
  }, [catalog, itemsByLocation, query, useType, status, absOnly]);
  const metrics = useMemo(() => {
    if (!catalog || !inventoryLoaded) return null;
    const assigned = filtered.filter((row) => (itemsByLocation.get(key(row.ubicacion)) || []).length > 0);
    const positive = filtered.filter((row) => (itemsByLocation.get(key(row.ubicacion)) || []).some((item) => item.fuente !== 'putaway' && Number(item.cantidad) > 0));
    const visualOnly = assigned.filter((row) => (itemsByLocation.get(key(row.ubicacion)) || []).every((item) => item.fuente === 'putaway'));
    const skus = new Set(filtered.flatMap((row) => itemsByLocation.get(key(row.ubicacion)) || []).map((item) => key(item.codigo)).filter(Boolean));
    return [
      ['Ubicaciones del catálogo', filtered.length], ['Activas', filtered.filter((row) => row.activo === true).length],
      ['Desactivadas', filtered.filter((row) => row.activo === false).length], ['Con registros', assigned.length],
      ['Sin registros en CCO', filtered.length - assigned.length], ['Con cantidad WMS positiva', positive.length],
      ['Solo referencias visuales', visualOnly.length], ['SKU distintos en ubicaciones filtradas', skus.size],
      ['Ubicaciones de Calidad', filtered.filter((row) => row.tipo_uso === 'CALIDAD').length],
      ['Ubicaciones transitorias', filtered.filter((row) => row.tipo_uso === 'TRANSITORIO').length],
      ['Posiciones ABS', filtered.filter((row) => row.es_ubicacion_abs === true).length]
    ];
  }, [catalog, filtered, itemsByLocation, inventoryLoaded]);
  return (
    <section className="mx-auto max-w-5xl space-y-4 px-4 pb-8" aria-label="Vista general de ubicaciones">
      <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
        Datos de CCO, no saldos oficiales. Una referencia visual no confirma ocupación física. Softland es la fuente oficial del stock.
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!inventoryLoaded && <p className="text-sm text-slate-600">Los registros WMS aún no están disponibles; las búsquedas por SKU, descripción, serie y partida pueden estar incompletas.</p>}
      <div className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <input aria-label="Buscar ubicación, SKU, descripción, serie o partida" placeholder="Ubicación, SKU, descripción, serie…" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(50); }} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <select aria-label="Tipo de uso" value={useType} onChange={(event) => { setUseType(event.target.value); setLimit(50); }} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="TODOS">Todos los usos</option><option value="GENERAL">General</option><option value="CALIDAD">Calidad</option><option value="TRANSITORIO">Transitorio</option></select>
        <select aria-label="Estado de ubicación" value={status} onChange={(event) => { setStatus(event.target.value); setLimit(50); }} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="TODOS">Todos los estados</option><option value="ACTIVA">Activas</option><option value="INACTIVA">Desactivadas</option></select>
        <label className="flex items-center gap-2 px-2 text-sm text-slate-600"><input type="checkbox" checked={absOnly} onChange={(event) => { setAbsOnly(event.target.checked); setLimit(50); }} /> Solo posiciones ABS</label>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        {(metrics || [['Catálogo y registros', error ? 'SIN INFORMACIÓN' : 'CARGANDO']]).map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-2 text-xl font-black text-slate-900">{value}</p>
          </div>
        ))}
        {['Capacidad volumétrica', 'Verificación física', 'Anomalías'].map((label) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-2 text-xs font-bold text-slate-400">SIN RESUMEN GLOBAL</p></div>
        ))}
      </div>
      {inventoryLoaded && lastLoadedAt > 0 && <p className="text-xs text-slate-500">Registros CCO consultados: {new Date(lastLoadedAt).toLocaleString('es-CL')}. La ausencia de registros no acredita que una ubicación esté físicamente vacía.</p>}
      {catalog && <div className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="mb-3 text-sm font-bold text-slate-800">Catálogo filtrado · {filtered.length} ubicaciones</h3>
        <div className="grid gap-2 sm:grid-cols-2">{filtered.slice(0, limit).map((row) => <button type="button" key={row.id} onClick={() => setSelected(row)} className="rounded-lg border border-slate-100 px-3 py-2 text-left text-sm hover:bg-orange-50"><strong>{row.ubicacion}</strong><span className="ml-2 text-xs text-slate-500">{row.activo ? 'Activa' : 'Desactivada'} · {row.tipo_uso || 'Sin tipo'}{row.es_ubicacion_abs ? ' · ABS' : ''}</span></button>)}</div>
        {filtered.length > limit && <button type="button" onClick={() => setLimit((current) => current + 50)} className="mt-3 text-sm font-bold text-orange-700">Mostrar más</button>}
      </div>}
      {selected && <section className="rounded-xl border border-orange-200 bg-white p-4" aria-label={`Detalle de ${selected.ubicacion}`}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-black text-slate-900">{selected.ubicacion}</h3><p className="text-sm text-slate-500">{selected.descripcion || 'Descripción no informada'}</p></div><button type="button" onClick={() => setSelected(null)} className="rounded-lg px-3 py-2 text-sm text-slate-500" aria-label="Cerrar detalle">Cerrar</button></div>
        <p className="mt-3 text-sm text-slate-700">{selected.activo ? 'Activa' : 'Desactivada'} · Uso: {selected.tipo_uso || 'SIN INFORMACIÓN'} · {selected.es_ubicacion_abs ? 'Posición ABS' : 'No marcada como posición ABS'}</p>
        {selected.tipo_uso === 'CALIDAD' && <p className="mt-2 rounded-lg bg-violet-50 p-2 text-sm font-bold text-violet-800">Ubicación de Calidad protegida: no se pueden retirar productos desde aquí.</p>}
        <p className="mt-2 text-xs text-slate-500">Última modificación de catálogo: {selected.actualizado_en ? new Date(selected.actualizado_en).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : 'SIN INFORMACIÓN'} · Capacidad disponible: NO VERIFICADA</p>
        <p className="mt-3 text-sm text-slate-600">{inventoryLoaded ? `${(itemsByLocation.get(key(selected.ubicacion)) || []).length} registros asociados en CCO.` : 'Registros asociados: SIN INFORMACIÓN.'}</p>
        {inventoryLoaded && <div className="mt-2 space-y-2">{(itemsByLocation.get(key(selected.ubicacion)) || []).slice(0, 10).map((item) => <div key={item.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-600"><p className="font-bold text-slate-800">{item.codigo || 'SKU sin informar'} · {item.descripcion || 'Descripción sin informar'}</p><p className="mt-1">Origen: {item.fuente === 'putaway' ? 'asignación visual Put Away' : 'registro WMS de CCO'} · Cantidad informada en CCO: {item.fuente === 'putaway' ? 'NO APLICA A REFERENCIA VISUAL' : item.cantidad ?? 'SIN INFORMACIÓN'}</p><p className="mt-1">Partida: {item.partida || 'SIN INFORMACIÓN'} · Serie: {item.serie || 'SIN INFORMACIÓN'}</p></div>)}{(itemsByLocation.get(key(selected.ubicacion)) || []).length > 10 && <p className="text-xs text-slate-500">Se muestran 10 registros; abre el consultor para ver los demás.</p>}</div>}
        <button type="button" onClick={() => onConsult(selected.ubicacion)} className="mt-3 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">Abrir registros en el consultor</button>
        <LocationQr location={selected.ubicacion} />
        {canViewHistory && <LocationEvidence key={`evidence:${selected.id}`} locationId={selected.id} />}
        {canViewHistory && <CapacityDeclaration key={`capacity:${selected.id}`} locationId={selected.id} readOnly={!selected.activo || selected.tipo_uso !== 'GENERAL'} />}
        {canViewHistory && <UnitStateManager key={`trace:${selected.id}`} locationId={selected.id} locationCode={selected.ubicacion} readOnly={!selected.activo || selected.tipo_uso !== 'GENERAL'} />}
        {canViewHistory && <LocationMasterHistory key={`master:${selected.id}`} locationId={selected.id} locationCode={selected.ubicacion} />}
        {canViewHistory && <LocationObservationHistory key={selected.id} locationId={selected.id} locationCode={selected.ubicacion} />}
      </section>}
    </section>
  );
}
