import { useEffect, useMemo, useState } from 'react';
import { fetchLocationCatalog } from './locationReadService';
import DeclaredSeriesSignals from './DeclaredSeriesSignals';

const normalize = (value) => String(value || '').trim().toUpperCase();
const chileToday = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};
const validDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

// Vista derivada, sin guardar hallazgos ni inferir movimientos o existencias ERP.
export default function LocationInsights({ inventory, inventoryLoaded, lastLoadedAt, mode, onConsult, onCreateFinding }) {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [rack, setRack] = useState('TODOS');
  const [filter, setFilter] = useState('');
  const [today, setToday] = useState(chileToday);

  useEffect(() => {
    const timer = window.setInterval(() => setToday(chileToday()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    fetchLocationCatalog().then((data) => { if (active) setCatalog(data); })
      .catch(() => { if (active) setError('No se pudo consultar el catálogo maestro.'); });
    return () => { active = false; };
  }, []);

  const result = useMemo(() => {
    if (!catalog || !inventoryLoaded) return null;
    const masters = new Map(catalog.map((row) => [normalize(row.ubicacion), row]));
    const rows = Object.entries(inventory).flatMap(([location, items]) => items.map((item) => ({ ...item, location: normalize(location) })));
    const groups = new Map();
    const findings = [];
    for (const row of catalog) {
      const code = normalize(row.ubicacion);
      const parts = code.split('-');
      const rackName = parts.length >= 2 ? parts[0] : 'SIN IDENTIFICAR';
      if (!groups.has(rackName)) groups.set(rackName, []);
      groups.get(rackName).push(row);
    }
    for (const [location, items] of Object.entries(inventory)) {
      const code = normalize(location);
      const master = masters.get(code);
      if (!master) findings.push({ key: `missing:${code}`, location: code, type: 'Sin coincidencia exacta en catálogo', detail: `${items.length} registros en CCO. Revisa el código y su normalización; no acredita que la ubicación física no exista.` });
      else if (!master.activo) findings.push({ key: `inactive:${code}`, location: code, type: 'Ubicación desactivada con registros', detail: `${items.length} registros de CCO asociados. Revisar antes de tomar una decisión.` });
    }
    const series = new Map();
    for (const row of rows) {
      const code = normalize(row.codigo);
      const serie = normalize(row.serie);
      if (!code || !serie) continue;
      const id = `${code}\u0000${serie}`;
      if (!series.has(id)) series.set(id, { code, serie, locations: new Set() });
      series.get(id).locations.add(row.location);
    }
    for (const entry of series.values()) {
      if (entry.locations.size > 1) findings.push({ key: `series:${entry.code}:${entry.serie}`, location: [...entry.locations].join(', '), sku: entry.code, kind: 'TRAZABILIDAD', type: 'Serie informada en varias ubicaciones', detail: `SKU ${entry.code} · serie ${entry.serie}. Revisar origen y vigencia; no implica duplicidad física confirmada.` });
    }
    for (const row of rows) {
      const master = masters.get(row.location);
      const expiration = String(row.fecha_vencimiento || '').trim();
      if (master?.tipo_uso !== 'GENERAL' || row.fuente === 'putaway' || !(Number(row.cantidad) > 0) || !validDate(expiration) || expiration >= today) continue;
      findings.push({ key: `fecha:${row.id}`, location: row.location, sku: row.codigo, kind: 'TRAZABILIDAD', type: 'Fecha de vencimiento informada pasada', detail: `SKU ${row.codigo || 'sin informar'} · partida ${row.partida || 'sin informar'} · fecha ${expiration}. El registro CCO informa cantidad positiva; revisar vigencia de la fuente y situación física. No confirma saldo ERP ni estado actual del producto.` });
    }
    return { groups, findings };
  }, [catalog, inventory, inventoryLoaded, today]);

  const racks = result ? [...result.groups.keys()].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })) : [];
  const q = normalize(filter);
  const filteredFindings = result?.findings.filter((item) => normalize(`${item.location} ${item.type} ${item.detail}`).includes(q)) || [];
  return <section className="mx-auto max-w-5xl space-y-4 px-4 pb-8">
    <h2 className="text-xl font-black text-slate-900">{mode === 'mapa' ? 'Vista parcial por rack' : 'Señales para revisión'}</h2>
    <p className="rounded-xl bg-sky-50 p-4 text-sm text-sky-900">{mode === 'mapa'
      ? 'Agrupación por el primer segmento del código registrado. No representa geometría real, capacidad ni ocupación física confirmada.'
      : 'Señales calculadas al abrir esta vista a partir del catálogo y los registros CCO visibles. No son alertas guardadas ni determinan stock físico o saldo ERP.'}</p>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!result && !error && <p className="text-sm text-slate-600">Esperando catálogo y registros CCO; no es posible calcular las señales todavía.</p>}
    {result && <>
      {lastLoadedAt > 0 && <p className="text-xs text-slate-500">Registros CCO consultados: {new Date(lastLoadedAt).toLocaleString('es-CL')}. El catálogo se consulta al abrir la vista.</p>}
      {mode === 'mapa' ? <>
        <label className="text-sm font-bold text-slate-700">Rack según código <select value={rack} onChange={(event) => setRack(event.target.value)} className="ml-2 rounded-lg border border-slate-300 p-2"><option value="TODOS">Todos</option>{racks.map((name) => <option key={name}>{name}</option>)}</select></label>
        {racks.filter((name) => rack === 'TODOS' || rack === name).map((name) => <div key={name} className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="mb-3 font-bold">{name} · {result.groups.get(name).length} posiciones</h3><div className="flex flex-wrap gap-2">{result.groups.get(name).slice().sort((a, b) => normalize(a.ubicacion).localeCompare(normalize(b.ubicacion), 'es', { numeric: true })).map((row) => <button key={row.id} type="button" onClick={() => onConsult(row.ubicacion)} className={`rounded-lg border px-3 py-2 text-xs font-bold ${row.tipo_uso === 'CALIDAD' ? 'border-violet-300 bg-violet-50 text-violet-900' : row.activo ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-slate-300 bg-slate-200 text-slate-500'}`}>{row.ubicacion}{row.es_ubicacion_abs ? ' · ABS' : ''}</button>)}</div></div>)}
        <p className="text-xs text-slate-500">Leyenda: violeta = Calidad; gris oscuro = desactivada; gris claro = otra ubicación activa. ABS indica posición marcada en catálogo.</p>
      </> : <>
        <input aria-label="Filtrar señales" placeholder="Filtrar por ubicación, SKU o serie" value={filter} onChange={(event) => setFilter(event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <p className="text-sm text-slate-600">{filteredFindings.length} señales en las reglas disponibles. La fecha se compara con el día de Chile ({today}); solo se analizan fechas completas válidas en registros CCO con cantidad positiva y ubicación general identificada. Verificación física, capacidad, ERP y datos sin fuente siguen sin evaluar.</p>
        {onCreateFinding && <DeclaredSeriesSignals catalog={catalog} filter={filter} onCreateFinding={onCreateFinding} />}
        {filteredFindings.map((item) => <article key={item.key} className="rounded-xl border border-amber-200 bg-white p-4"><h3 className="font-bold text-slate-900">{item.type}</h3><p className="mt-1 text-sm font-semibold text-amber-800">{item.location}</p><p className="mt-1 text-sm text-slate-600">{item.detail}</p>{onCreateFinding && <button type="button" onClick={() => onCreateFinding({ ...item, sourceAt: lastLoadedAt || null })} className="mt-3 text-sm font-bold text-orange-700">Preparar hallazgo para revisión</button>}</article>)}
      </>}
    </>}
  </section>;
}
