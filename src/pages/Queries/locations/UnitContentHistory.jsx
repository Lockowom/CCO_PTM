import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchUnitContentPage, OBSERVATION_PAGE_SIZE } from './locationReadService';

export default function UnitContentHistory({ unitId, unitCode }) {
  const [entries, setEntries] = useState(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const load = useCallback(async (cursor = null) => {
    const request = ++sequence.current;
    setLoading(true); setError('');
    try {
      const page = await fetchUnitContentPage({ unitId, cursor });
      if (request !== sequence.current) return;
      setEntries((previous) => cursor ? [...(previous || []), ...page.filter((item) => !(previous || []).some((row) => row.id === item.id))] : page);
      setMore(page.length === OBSERVATION_PAGE_SIZE);
    } catch (err) { if (request === sequence.current) setError(`No se pudo consultar el historial anterior. ${err?.message || ''}`); }
    finally { if (request === sequence.current) setLoading(false); }
  }, [unitId]);
  useEffect(() => { setEntries(null); load(); return () => { sequence.current += 1; }; }, [load]);
  return <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold text-slate-900">Declaraciones históricas anteriores · {unitCode}</h3><p className="text-xs text-slate-500">Solo lectura. Estos eventos anteriores no se convierten automáticamente al estado actual de la unidad. El contenido vigente se gestiona por el flujo con revisión y auditoría.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{loading && entries === null && <p className="text-sm text-slate-500">Cargando…</p>}{entries?.length === 0 && <p className="text-sm text-slate-500">No hay declaraciones históricas visibles.</p>}{entries?.map((row) => <article key={row.id} className="rounded-lg bg-slate-50 p-3 text-sm"><strong>{row.accion === 'DECLARAR' ? 'Contenido declarado' : 'Deja de declararse'} · {row.codigo_sku}</strong><p className="mt-1 text-slate-600">Partida: {row.partida || 'SIN INFORMACIÓN'} · Serie: {row.serie || 'SIN INFORMACIÓN'}</p><p className="mt-1 text-slate-700">{row.nota}</p><p className="mt-1 text-xs text-slate-500">{new Date(row.creado_en).toLocaleString('es-CL', { timeZone: 'America/Santiago' })} · Usuario: {row.creado_por}</p></article>)}{more && <button type="button" disabled={loading} onClick={() => load(entries[entries.length - 1])} className="text-sm font-bold text-orange-700 disabled:opacity-50">{loading ? 'Cargando…' : 'Ver declaraciones anteriores'}</button>}{error && <button type="button" disabled={loading} onClick={() => load()} className="block text-sm font-bold text-orange-700">Reintentar</button>}
  </section>;
}
