import { useEffect, useMemo, useState } from 'react';
import { fetchLocationCatalog, fetchCurrentCapacities } from './locationReadService';
import { supabase } from '../../../supabase';

const key = (value) => String(value || '').trim().toUpperCase();
const parse = (value) => {
  const match = /^([A-Z0-9]+)-(\d{1,3})-(\d{1,3})$/.exec(key(value));
  return match ? { rack: match[1], column: Number(match[2]), level: Number(match[3]) } : null;
};

export default function LocationRackGrid({ inventory, inventoryLoaded, lastLoadedAt, onConsult, canManage }) {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [rack, setRack] = useState('');
  const [layer, setLayer] = useState('USO');
  const [selected, setSelected] = useState(null);
  const [layerData, setLayerData] = useState({ kind: '', rows: null, error: '' });
  useEffect(() => {
    let alive = true;
    fetchLocationCatalog().then((rows) => { if (alive) setCatalog(rows); }).catch(() => { if (alive) setError('No se pudo leer el catálogo.'); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!canManage || !['CAPACIDAD','HALLAZGOS','VERIFICACIONES'].includes(layer) || !catalog || !rack) return undefined;
    let active = true; setLayerData({ kind: layer, rows: null, error: '' });
    const ids = catalog.filter((row) => parse(row.ubicacion)?.rack === rack).map((row) => row.id);
    const load = async () => {
      if (layer === 'CAPACIDAD') return fetchCurrentCapacities({ onlyValid: false });
      const pages = [];
      for (let offset = 0; offset < ids.length; offset += 100) {
        const source = layer === 'HALLAZGOS' ? 'wms_ubicacion_hallazgos_consulta' : 'wms_ubicacion_verificaciones';
        let query = supabase.from(source).select(layer === 'HALLAZGOS' ? 'ubicacion_id,ultimo_estado_documentado' : 'ubicacion_id,alcance,resultado,creado_en').in('ubicacion_id', ids.slice(offset, offset + 100)).limit(1000);
        if (layer === 'HALLAZGOS') query = query.in('ultimo_estado_documentado', ['ABIERTO','EN_REVISION','REABIERTO']);
        else query = query.order('creado_en', { ascending: false });
        const { data, error: failure } = await query; if (failure) throw failure; pages.push(...(data || []));
      }
      return pages;
    };
    load().then((data) => { if (active) setLayerData({ kind: layer, rows: data, error: '' }); }).catch((err) => { if (active) setLayerData({ kind: layer, rows: null, error: err?.message || 'Fuente no disponible.' }); });
    return () => { active = false; };
  }, [canManage, catalog, rack, layer]);
  const { racks, unparsed } = useMemo(() => {
    const groups = new Map();
    const unknown = [];
    for (const row of catalog || []) {
      const parts = parse(row.ubicacion);
      if (!parts) { unknown.push(row); continue; }
      if (!groups.has(parts.rack)) groups.set(parts.rack, []);
      groups.get(parts.rack).push({ ...row, ...parts });
    }
    return { racks: groups, unparsed: unknown };
  }, [catalog]);
  const rackNames = [...racks.keys()].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  const rows = racks.get(rack) || [];
  const allColumns = [...new Set(rows.map((row) => row.column))].sort((a, b) => a - b);
  const allLevels = [...new Set(rows.map((row) => row.level))].sort((a, b) => b - a);
  const columns = allColumns.slice(0, 50);
  const levels = allLevels.slice(0, 25);
  const cells = useMemo(() => {
    const result = new Map();
    for (const row of rows) {
      const id = `${row.level}:${row.column}`;
      if (!result.has(id)) result.set(id, []);
      result.get(id).push(row);
    }
    return result;
  }, [rows]);
  const inventoryMap = useMemo(() => new Map(Object.entries(inventory).map(([name, items]) => [key(name), items])), [inventory]);
  const describe = (row) => {
    if (!row.activo) return { label: 'Desactivada', style: 'border-slate-400 bg-slate-200 text-slate-700' };
    if (layer === 'USO') {
      if (row.tipo_uso === 'CALIDAD') return { label: 'Calidad', style: 'border-violet-300 bg-violet-100 text-violet-900' };
      if (row.tipo_uso === 'TRANSITORIO') return { label: 'Transitorio', style: 'border-amber-300 bg-amber-100 text-amber-900' };
      return { label: row.tipo_uso || 'Sin tipo', style: 'border-slate-200 bg-white text-slate-700' };
    }
    if (layer === 'ABS') return row.es_ubicacion_abs ? { label: 'Marcada ABS', style: 'border-blue-300 bg-blue-100 text-blue-900' } : { label: 'No marcada ABS', style: 'border-slate-200 bg-white text-slate-700' };
    if (['CAPACIDAD','HALLAZGOS','VERIFICACIONES'].includes(layer)) {
      if (layerData.kind !== layer || !layerData.rows) return { label: 'Fuente no disponible o cargando', style: 'border-slate-200 bg-slate-100 text-slate-700' };
      const entry = layerData.rows.find((item) => item.ubicacion_id === row.id);
      if (layer === 'CAPACIDAD') return entry ? { label: entry.vigencia_declarada ? 'Capacidad declarada vigente' : 'Capacidad declarada vencida', style: entry.vigencia_declarada ? 'border-green-300 bg-green-100 text-green-900' : 'border-amber-300 bg-amber-100 text-amber-900' } : { label: 'Sin capacidad visible', style: 'border-slate-200 bg-white text-slate-700' };
      if (layer === 'HALLAZGOS') return entry ? { label: 'Hallazgo pendiente visible', style: 'border-red-300 bg-red-100 text-red-900' } : { label: 'Sin coincidencia en carga', style: 'border-slate-200 bg-white text-slate-700' };
      return entry ? { label: `${entry.alcance.replaceAll('_',' ')} · ${entry.resultado.replaceAll('_',' ')}`, style: 'border-blue-300 bg-blue-100 text-blue-900' } : { label: 'Sin verificación visible', style: 'border-slate-200 bg-white text-slate-700' };
    }
    if (!inventoryLoaded) return { label: 'Registros sin cargar', style: 'border-slate-200 bg-slate-100 text-slate-700' };
    const items = inventoryMap.get(key(row.ubicacion)) || [];
    return items.length ? { label: `${items.length} registros CCO`, style: 'border-cyan-300 bg-cyan-100 text-cyan-900' } : { label: 'Sin registros CCO', style: 'border-slate-200 bg-white text-slate-700' };
  };
  return <section className="mx-auto max-w-6xl space-y-4 px-4 pb-8"><h2 className="text-xl font-black text-slate-900">Matriz por código de rack</h2><p className="rounded-xl bg-sky-50 p-4 text-sm text-sky-900">Vista parcial construida con los segmentos RACK-COLUMNA-NIVEL del catálogo, no con mediciones físicas. Una celda sin código significa «sin posición catalogada», no espacio libre. Los registros CCO no confirman ocupación física ni stock ERP.</p>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}{!catalog && !error && <p className="text-sm text-slate-600">Cargando catálogo…</p>}
    {catalog && <><div className="flex flex-wrap gap-3"><label className="text-sm font-bold text-slate-700">Rack<select value={rack} onChange={(event) => { setRack(event.target.value); setSelected(null); }} className="ml-2 rounded-lg border border-slate-300 px-3 py-2"><option value="">Seleccionar</option>{rackNames.map((name) => <option key={name}>{name}</option>)}</select></label><label className="text-sm font-bold text-slate-700">Capa<select value={layer} onChange={(event) => setLayer(event.target.value)} className="ml-2 rounded-lg border border-slate-300 px-3 py-2"><option value="USO">Tipo de uso</option><option value="ABS">Posición ABS</option><option value="REGISTROS">Registros CCO</option>{canManage && <><option value="CAPACIDAD">Capacidad declarada</option><option value="HALLAZGOS">Hallazgos</option><option value="VERIFICACIONES">Verificaciones</option></>}</select></label></div>
      {layerData.kind === layer && layerData.error && <p role="alert" className="text-xs text-red-700">{layerData.error}</p>}
      {['HALLAZGOS','VERIFICACIONES','CAPACIDAD'].includes(layer) && <p className="text-xs text-slate-500">Datos documentales visibles, limitados a 1000 filas por grupo. La ausencia en la carga no confirma que no existan registros ni demuestra disponibilidad física.</p>}
      {layer === 'REGISTROS' && <p className="text-xs text-slate-500">{inventoryLoaded ? `Datos de registros CCO: ${lastLoadedAt ? new Date(lastLoadedAt).toLocaleString('es-CL') : 'fecha no disponible'}.` : 'Registros CCO aún no cargados.'} La ausencia de registros no confirma que la ubicación esté vacía. Las comparaciones de código son exactas tras mayúsculas y espacios.</p>}
      {rack && <><p className="text-xs text-slate-500">Leyenda: gris = desactivada; violeta = Calidad; ámbar = Transitorio; azul = marcada ABS; celeste = con registros CCO. Los colores dependen de la capa elegida.</p>{(allColumns.length > columns.length || allLevels.length > levels.length) && <p className="text-sm text-amber-800">Vista limitada a 50 columnas y 25 niveles; existen posiciones adicionales en el catálogo.</p>}
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="min-w-max border-collapse text-center text-xs"><caption className="p-3 text-left font-bold text-slate-700">Rack {rack}: niveles y columnas derivados del código</caption><thead><tr><th scope="col" className="border p-2">Nivel / columna</th>{columns.map((column) => <th scope="col" key={column} className="border p-2">{column}</th>)}</tr></thead><tbody>{levels.map((level) => <tr key={level}><th scope="row" className="border p-2">{level}</th>{columns.map((column) => <td key={column} className="border p-1 align-top">{(cells.get(`${level}:${column}`) || []).map((row) => { const status = describe(row); return <button type="button" key={row.id} onClick={() => setSelected(row)} title={status.label} className={`m-0.5 block rounded border px-2 py-2 font-bold ${status.style}`}>{row.ubicacion}<span className="block text-[10px] font-normal">{status.label}</span></button>; })}</td>)}</tr>)}</tbody></table></div>
        {selected && <div className="rounded-xl border border-orange-200 bg-white p-4"><h3 className="font-bold">{selected.ubicacion}</h3><p className="mt-1 text-sm text-slate-600">{selected.activo ? 'Activa' : 'Desactivada'} · {selected.tipo_uso || 'Uso sin información'} · {selected.es_ubicacion_abs ? 'Posición marcada ABS' : 'Posición no marcada ABS'}</p>{selected.tipo_uso === 'CALIDAD' && <p className="mt-2 text-sm font-bold text-violet-800">Ubicación de Calidad protegida: no retirar productos desde aquí.</p>}<button type="button" onClick={() => onConsult(selected.ubicacion)} className="mt-3 text-sm font-bold text-orange-700">Abrir registros en consultor</button></div>}
      </>}
      {unparsed.length > 0 && <details className="rounded-xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer text-sm font-bold text-slate-700">{unparsed.length} códigos sin formato compatible con la matriz</summary><p className="mt-2 text-xs text-slate-500">Se conservan en el catálogo y pueden consultarse; no se les asigna geometría.</p><div className="mt-2 flex flex-wrap gap-2">{unparsed.map((row) => <button type="button" key={row.id} onClick={() => onConsult(row.ubicacion)} className="rounded border border-slate-200 px-2 py-1 text-xs font-bold">{row.ubicacion}</button>)}</div></details>}
    </>}
  </section>;
}
