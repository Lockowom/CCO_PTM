import { supabase } from '../../../supabase';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchCurrentCapacities, fetchFindingPage, fetchLocationCatalog, OBSERVATION_PAGE_SIZE } from './locationReadService';
import { fetchDeclaredGeometry } from './geometryService';
import GeometryEditor from './GeometryEditor';

const vertices = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
const faceIndexes = [[0,1,2,3],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]];

function project(row, angle) {
  const x = Number(row.x_cm); const y = Number(row.y_cm); const z = Number(row.z_cm);
  const l = Number(row.largo_cm); const w = Number(row.ancho_cm); const h = Number(row.alto_cm);
  const turn = Number(row.giro_grados) * Math.PI / 180; const camera = angle * Math.PI / 180;
  if (![x,y,z,l,w,h,turn].every(Number.isFinite) || l <= 0 || w <= 0 || h <= 0) return null;
  return vertices.map(([a,b,c]) => {
    const worldX = x + a*l*Math.cos(turn) - b*w*Math.sin(turn);
    const worldY = y + a*l*Math.sin(turn) + b*w*Math.cos(turn);
    const depth = worldX*Math.sin(camera) + worldY*Math.cos(camera);
    return { x: worldX*Math.cos(camera) - worldY*Math.sin(camera), y: depth*0.48 - (z+c*h)*0.88, depth };
  });
}

export default function SpatialMap({ canManage, onConsult, inventory = {}, inventoryLoaded = false }) {
  const [catalog, setCatalog] = useState(null);
  const [geometry, setGeometry] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [zone, setZone] = useState('');
  const [rack, setRack] = useState('TODOS');
  const [level, setLevel] = useState('TODOS');
  const [layer, setLayer] = useState('USO');
  const [angle, setAngle] = useState(-35);
  const [zoom, setZoom] = useState(100);
  const [selected, setSelected] = useState(null);
  const [editing, setEditing] = useState(false);
  const [layerData, setLayerData] = useState({ kind: '', status: 'idle', rows: [], partial: false });
  const [layerRevision, setLayerRevision] = useState(0);
  const seq = useRef(0);
  const abort = useRef(null);
  const load = useCallback(async () => {
    const id = ++seq.current;
    abort.current?.abort(); abort.current = new AbortController();
    setLoading(true); setError('');
    try {
      const [locations, rows] = await Promise.all([fetchLocationCatalog({ signal: abort.current.signal }), fetchDeclaredGeometry({ signal: abort.current.signal })]);
      if (id === seq.current) { setCatalog(locations); setGeometry(rows); setSelected(null); }
    } catch (err) { if (id === seq.current) { setGeometry(null); setError(`No se pudo cargar la geometría. La función requiere la migración propuesta y los permisos correspondientes. ${err?.message || ''}`); } }
    finally { if (id === seq.current) setLoading(false); }
  }, []);
  useEffect(() => { load(); return () => { seq.current += 1; abort.current?.abort(); }; }, [load]);
  useEffect(() => {
    if (!canManage || !['CAPACIDAD', 'HALLAZGOS', 'VERIFICACIONES'].includes(layer)) return undefined;
    let active = true; const controller = new AbortController();
    setLayerData({ kind: layer, status: 'loading', rows: [], partial: false });
    const read = async () => {
      if (layer === 'CAPACIDAD') return { rows: await fetchCurrentCapacities({ signal: controller.signal, onlyValid: false }), partial: false };
      if (layer === 'VERIFICACIONES') { const { data, error: failure } = await supabase.from('wms_ubicacion_verificaciones').select('ubicacion_id,alcance,resultado,creado_en').order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(1000).abortSignal(controller.signal); if (failure) throw failure; return { rows: data || [], partial: (data || []).length === 1000 }; }
      const rows = []; let cursor = null; let partial = false;
      for (let page = 0; page < 8; page += 1) {
        const data = await fetchFindingPage({ filters: { estado: 'PENDIENTES' }, cursor, signal: controller.signal });
        rows.push(...data);
        if (data.length < OBSERVATION_PAGE_SIZE) return { rows, partial: false };
        cursor = data[data.length - 1]; partial = true;
      }
      return { rows, partial };
    };
    read().then((result) => { if (active) setLayerData({ kind: layer, status: 'ready', ...result }); }).catch(() => { if (active) setLayerData({ kind: layer, status: 'error', rows: [], partial: false }); });
    return () => { active = false; controller.abort(); };
  }, [layer, canManage, layerRevision]);
  const map = useMemo(() => new Map((catalog || []).map((row) => [row.id, row])), [catalog]);
  const zones = [...new Set((geometry || []).map((row) => row.zona))].sort();
  const geometryIds = new Set((geometry || []).map((row) => row.ubicacion_id));
  const missingGeometry = (catalog || []).filter((row) => !geometryIds.has(row.id)).length;
  const zoneRows = (geometry || []).filter((row) => row.zona === zone);
  const racks = [...new Set(zoneRows.map((row) => String(map.get(row.ubicacion_id)?.ubicacion || '').split('-')[0]).filter(Boolean))].sort();
  const rackRows = zoneRows.filter((row) => rack === 'TODOS' || String(map.get(row.ubicacion_id)?.ubicacion || '').split('-')[0] === rack);
  const levels = [...new Set(rackRows.map((row) => { const parts = String(map.get(row.ubicacion_id)?.ubicacion || '').split('-'); return parts.length === 3 ? parts[2] : ''; }).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'es', { numeric: true }));
  const filtered = rackRows.filter((row) => level === 'TODOS' || String(map.get(row.ubicacion_id)?.ubicacion || '').split('-')[2] === level);
  const displayed = filtered.slice(0, 200);
  const layerReady = canManage && layerData.kind === layer && layerData.status === 'ready';
  const layerByLocation = useMemo(() => { const result = new Map(); for (const row of layerData.rows || []) if (!result.has(row.ubicacion_id)) result.set(row.ubicacion_id, row); return result; }, [layerData.rows]);
  const scene = useMemo(() => {
    const polygons = [];
    for (const row of displayed) {
      const points = project(row, angle);
      if (!points) continue;
      const meta = map.get(row.ubicacion_id);
      let color = '#dbeafe';
      let status = meta?.tipo_uso || 'Sin uso visible';
      if (!meta?.activo) { color = '#cbd5e1'; status = meta ? 'Desactivada' : 'Sin datos de catálogo visibles'; }
      else if (layer === 'ABS') { color = meta.es_ubicacion_abs ? '#60a5fa' : '#e2e8f0'; status = meta.es_ubicacion_abs ? 'Marcada ABS' : 'No marcada ABS'; }
      else if (layer === 'REGISTROS') { const count = (inventory[meta.ubicacion] || []).length; color = !inventoryLoaded ? '#e2e8f0' : count ? '#67e8f9' : '#f1f5f9'; status = !inventoryLoaded ? 'Registros no cargados' : `${count} registros CCO visibles`; }
      else if (layer === 'VERIFICACIONES') { const record = layerReady ? layerByLocation.get(row.ubicacion_id) : null; color = record ? '#93c5fd' : '#e2e8f0'; status = !layerReady ? 'Fuente no disponible o cargando' : record ? `${record.alcance} · ${record.resultado}` : 'Sin coincidencia en la carga'; }
      else if (layer === 'CAPACIDAD') { const record = layerReady ? layerByLocation.get(row.ubicacion_id) : null; color = record ? record.vigencia_declarada ? '#86efac' : '#fcd34d' : '#e2e8f0'; status = !layerReady ? 'Fuente no disponible o cargando' : record ? record.vigencia_declarada ? 'Vigencia declarada al consultar' : 'Vigencia declarada vencida' : 'Sin declaración visible'; }
      else if (layer === 'HALLAZGOS') { const record = layerReady ? layerByLocation.get(row.ubicacion_id) : null; color = record ? '#fca5a5' : '#e2e8f0'; status = !layerReady ? 'Fuente no disponible o cargando' : record ? 'Hallazgo sin resolución documentada en la carga' : 'Sin coincidencia en la carga'; }
      else if (meta.tipo_uso === 'CALIDAD') color = '#c4b5fd';
      else if (meta.tipo_uso === 'TRANSITORIO') color = '#fcd34d';
      for (const indexes of faceIndexes) {
        const face = indexes.map((i) => points[i]);
        polygons.push({ key: `${row.id}:${indexes.join('')}`, row, meta, points: face, color, status, depth: face.reduce((sum, point) => sum + point.depth, 0) / face.length });
      }
    }
    if (!polygons.length) return null;
    polygons.sort((a,b) => a.depth - b.depth);
    const all = polygons.flatMap((face) => face.points);
    const xs = all.map((point) => point.x); const ys = all.map((point) => point.y);
    const minX = Math.min(...xs); const maxX = Math.max(...xs); const minY = Math.min(...ys); const maxY = Math.max(...ys);
    const spanX = Math.max(maxX-minX, 1) * 1.2 * 100/zoom; const spanY = Math.max(maxY-minY, 1) * 1.2 * 100/zoom;
    return { polygons, viewBox: `${(minX+maxX-spanX)/2} ${(minY+maxY-spanY)/2} ${spanX} ${spanY}` };
  }, [displayed, angle, zoom, layer, map, layerReady, layerByLocation, inventory, inventoryLoaded]);
  return <section className="mx-auto max-w-6xl space-y-4 px-4 pb-8"><h2 className="text-xl font-black text-slate-900">Mapa 3D declarado</h2><p className="rounded-xl bg-sky-50 p-4 text-sm text-sky-900">Proyección de geometría ingresada por usuarios, separada por zona. No representa ocupación, stock ni geometría verificada. Las posiciones no configuradas no se dibujan.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{loading && <p className="text-sm text-slate-500">Consultando geometría…</p>}<div className="flex flex-wrap gap-2"><button type="button" disabled={loading} onClick={load} className="rounded-lg border px-3 py-2 text-sm font-bold">Actualizar</button>{canManage && <button type="button" disabled={!geometry || !catalog || loading} onClick={() => setEditing((value) => !value)} className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">{editing ? 'Cerrar configuración' : 'Configurar geometría'}</button>}</div>
    {editing && canManage && geometry && catalog && <GeometryEditor catalog={catalog} geometry={geometry} onSaved={load} />}
    {canManage && ['CAPACIDAD', 'HALLAZGOS', 'VERIFICACIONES'].includes(layer) && layerData.kind === layer && <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{layerData.status === 'loading' ? 'Consultando capa…' : layerData.status === 'error' ? <>Fuente de la capa no disponible. <button type="button" onClick={() => setLayerRevision((value) => value + 1)} className="font-bold text-orange-700">Reintentar</button></> : layer === 'VERIFICACIONES' ? 'Azul: última verificación en la carga; gris: sin coincidencia. Se muestran hasta 1000 registros, no acredita ausencia.' : layer === 'CAPACIDAD' ? 'Verde: dentro de la vigencia declarada al consultar; ámbar: vigencia vencida; gris: sin declaración visible. No confirma disponibilidad física.' : `Rojo: hallazgo visible sin resolución documentada; gris: sin coincidencia en la carga, no acredita ausencia. ${layerData.partial ? 'Carga limitada a los 200 hallazgos más recientes.' : 'Solo incluye hallazgos visibles al consultar.'}`}</div>}
    {geometry && catalog && !loading && <><p className="text-xs text-slate-500">{geometry.length} posiciones con geometría declarada visible · {missingGeometry} posiciones del catálogo cargado sin geometría visible. Los datos pueden cambiar durante la consulta.</p>{zones.length === 0 ? <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">NO CONFIGURADO: todavía no hay geometría visible. Un usuario autorizado puede registrar coordenadas medidas.</p> : <><div className="flex flex-wrap gap-3"><label className="text-xs font-bold">Zona<select value={zone} onChange={(event) => { setZone(event.target.value); setRack('TODOS'); setLevel('TODOS'); setSelected(null); }} className="ml-2 rounded-lg border px-3 py-2"><option value="">Seleccionar</option>{zones.map((value) => <option key={value}>{value}</option>)}</select></label>{zone && <><label className="text-xs font-bold">Rack<select value={rack} onChange={(event) => { setRack(event.target.value); setLevel('TODOS'); setSelected(null); }} className="ml-2 rounded-lg border px-3 py-2"><option value="TODOS">Todos</option>{racks.map((value) => <option key={value}>{value}</option>)}</select></label><label className="text-xs font-bold">Nivel por código<select value={level} onChange={(event) => { setLevel(event.target.value); setSelected(null); }} className="ml-2 rounded-lg border px-3 py-2"><option value="TODOS">Todos</option>{levels.map((value) => <option key={value}>{value}</option>)}</select></label><label className="text-xs font-bold">Capa<select value={layer} onChange={(event) => setLayer(event.target.value)} className="ml-2 rounded-lg border px-3 py-2"><option value="USO">Uso</option><option value="ABS">Marca ABS</option><option value="REGISTROS">Registros CCO</option>{canManage && <><option value="CAPACIDAD">Capacidad declarada</option><option value="HALLAZGOS">Hallazgos documentados</option><option value="VERIFICACIONES">Verificaciones documentadas</option></>}</select></label></>}</div>
      {zone && <><p className="text-xs text-slate-500">{filtered.length} posiciones declaradas en el filtro; se representan hasta 200. Los colores dependen de la capa elegida; la leyenda de capacidad y hallazgos aparece arriba. La vista es conceptual y las medidas deben revisarse.</p><div className="flex flex-wrap gap-2"><button type="button" onClick={() => setAngle((value) => value - 20)} className="rounded-lg border px-3 py-2 text-xs font-bold">Girar izquierda</button><button type="button" onClick={() => setAngle((value) => value + 20)} className="rounded-lg border px-3 py-2 text-xs font-bold">Girar derecha</button><label className="flex items-center gap-2 text-xs font-bold">Zoom<input type="range" min="50" max="200" step="10" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />{zoom}%</label></div>{scene ? <svg viewBox={scene.viewBox} role="img" aria-label={`Proyección 3D de posiciones declaradas en la zona ${zone}`} className="h-80 w-full rounded-xl border border-slate-200 bg-slate-50">{scene.polygons.map((face) => <polygon key={face.key} points={face.points.map((point) => `${point.x},${point.y}`).join(' ')} fill={face.color} fillOpacity="0.8" stroke="#475569" strokeWidth="0.5" vectorEffect="non-scaling-stroke" tabIndex="0" role="button" aria-label={`Seleccionar ${face.meta?.ubicacion || 'posición sin código visible'} · ${face.status}`} onClick={() => setSelected(face.row)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(face.row); } }}><title>{face.meta?.ubicacion || 'Código no visible'} · {face.status}</title></polygon>)}</svg> : <p className="text-sm text-slate-600">No hay geometrías representables en este filtro.</p>}
      {selected && <div className="rounded-xl border border-orange-200 bg-white p-4"><h3 className="font-bold">{map.get(selected.ubicacion_id)?.ubicacion || 'Código no visible'}</h3><p className="mt-1 text-sm text-slate-600">Zona {selected.zona} · revisión {selected.revision} · {selected.largo_cm} × {selected.ancho_cm} × {selected.alto_cm} cm</p><p className="mt-1 text-xs text-slate-500">Registrada: {new Date(selected.creado_en).toLocaleString('es-CL', { timeZone: 'America/Santiago' })}. {selected.nota}</p>{map.get(selected.ubicacion_id)?.tipo_uso === 'CALIDAD' && <p className="mt-2 text-sm font-bold text-violet-800">Calidad: no retirar productos desde esta posición.</p>}{map.get(selected.ubicacion_id) && <button type="button" onClick={() => onConsult(map.get(selected.ubicacion_id).ubicacion)} className="mt-3 text-sm font-bold text-orange-700">Abrir consultor</button>}</div>}</>}
    </>}</>}
  </section>;
}
