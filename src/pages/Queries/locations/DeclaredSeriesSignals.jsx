import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';

export default function DeclaredSeriesSignals({ catalog, filter, onCreateFinding }) {
  const [rows, setRows] = useState(null); const [units, setUnits] = useState(new Map());
  const [error, setError] = useState(''); const [loadedAt, setLoadedAt] = useState(null); const [revision, setRevision] = useState(0);
  const load = useCallback(async (signal) => {
    const result = await withTimeout(supabase.from('wms_trazabilidad_series_conflictos').select('codigo_sku,serie,declaraciones,fuentes').order('codigo_sku').order('serie').limit(100), { signal, label: 'Señales de series declaradas' });
    if (result.error) throw result.error;
    const ids = [...new Set((result.data || []).flatMap((row) => (row.fuentes || []).map((source) => source.unidad_id).filter(Boolean)))];
    let names = new Map();
    if (ids.length) {
      const pages = [];
      for (let index = 0; index < ids.length; index += 200) pages.push(ids.slice(index, index + 200));
      const resultPages = await Promise.allSettled(pages.map((page) => withTimeout(supabase.from('wms_unidades_logisticas_registro').select('id,codigo').in('id', page), { signal, label: 'Unidades de señales' })));
      names = new Map(resultPages.flatMap((page) => page.status === 'fulfilled' && !page.value.error ? page.value.data || [] : []).map((unit) => [unit.id, unit.codigo]));
    }
    return { rows: result.data || [], units: names };
  }, []);
  useEffect(() => {
    let active = true; const controller = new AbortController(); setRows(null); setError('');
    load(controller.signal).then((result) => { if (active) { setRows(result.rows); setUnits(result.units); setLoadedAt(Date.now()); } }).catch((err) => { if (active) setError(`No se pudieron consultar señales de declaraciones. ${err?.message || ''}`); });
    return () => { active = false; controller.abort(); };
  }, [load, revision]);
  const locations = new Map(catalog.map((row) => [row.id, row.ubicacion]));
  const q = String(filter || '').trim().toUpperCase();
  const visible = (rows || []).filter((row) => `${row.codigo_sku} ${row.serie} ${(row.fuentes || []).map((source) => `${locations.get(source.ubicacion_id) || ''} ${units.get(source.unidad_id) || ''}`).join(' ')}`.toUpperCase().includes(q));
  return <section className="space-y-2 rounded-xl border border-violet-200 bg-violet-50 p-4"><h3 className="font-bold text-slate-900">Series en declaraciones activas</h3><p className="text-xs text-slate-600">Señales derivadas del modelo declarativo, no del ERP ni de todos los registros anteriores. Más de una declaración requiere revisión; no demuestra duplicidad física. Se muestran hasta 100 grupos y el filtro busca entre los cargados.</p>
    {error && <><p role="alert" className="text-sm text-red-700">{error}</p><button type="button" onClick={() => setRevision((value) => value + 1)} className="text-sm font-bold text-orange-700">Reintentar</button></>}{rows === null && !error && <p className="text-sm text-slate-600">Consultando…</p>}{rows && visible.length === 0 && <p className="text-sm text-slate-600">No hay señales visibles en los grupos cargados.</p>}
    {visible.map((row) => { const sources = (row.fuentes || []).map((source) => `${source.unidad_id ? `Unidad ${units.get(source.unidad_id) || 'sin nombre visible'}` : 'Registro directo'} en ${locations.get(source.ubicacion_id) || 'ubicación no informada'}${source.verificado ? ' · verificado por observación' : ' · sin verificación vigente'}`); return <article key={JSON.stringify([row.codigo_sku,row.serie])} className="rounded-lg border border-violet-200 bg-white p-3 text-sm"><strong>{row.codigo_sku} · Serie {row.serie}</strong><p className="mt-1 text-xs text-slate-600">{row.declaraciones} declaraciones: {sources.join('; ')}.</p><button type="button" onClick={() => onCreateFinding({ sku: row.codigo_sku, kind: 'TRAZABILIDAD', type: 'Serie con varias declaraciones activas', location: [...new Set((row.fuentes || []).map((source) => locations.get(source.ubicacion_id)).filter(Boolean))].join(', ') || 'Sin ubicación visible', detail: `Serie ${row.serie}: ${sources.join('; ')}. Requiere revisión; no acredita duplicidad física.`, sourceAt: loadedAt })} className="mt-2 text-xs font-bold text-orange-700">Preparar hallazgo para revisión</button></article>; })}
  </section>;
}
