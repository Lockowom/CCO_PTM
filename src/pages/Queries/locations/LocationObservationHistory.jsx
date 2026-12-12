import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchObservationPage, OBSERVATION_PAGE_SIZE } from './locationReadService';
import LocationEvidenceFiles from './LocationEvidenceFiles';
import LocationVerifications from './LocationVerifications';

export default function LocationObservationHistory({ locationId, locationCode }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const sequence = useRef(0);

  const load = useCallback(async (cursor = null) => {
    const request = ++sequence.current;
    setLoading(true); setError('');
    try {
      const data = await fetchObservationPage({ locationId, cursor });
      if (request !== sequence.current) return;
      setRows((previous) => cursor ? [...previous, ...(data || []).filter((item) => !previous.some((row) => row.id === item.id))] : data || []);
      setMore(data.length === OBSERVATION_PAGE_SIZE); setLoaded(true);
    } catch (err) {
      if (request === sequence.current) setError(`No se pudo leer el historial. La función requiere la migración propuesta y el permiso correspondiente. ${err?.message || ''}`);
    } finally { if (request === sequence.current) setLoading(false); }
  }, [locationId]);
  useEffect(() => { setRows([]); setLoaded(false); setMore(false); load(); return () => { sequence.current += 1; }; }, [load]);
  return <section className="mt-4 space-y-3 border-t border-slate-100 pt-4" aria-label={`Observaciones históricas de ${locationCode}`}>
    <h4 className="font-bold text-slate-800">Observaciones de esta ubicación</h4>
    <p className="text-xs text-slate-500">Registros históricos declarados por usuarios. El estado de una observación no certifica la posición completa ni el saldo actual.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {loading && rows.length === 0 && <p className="text-sm text-slate-600">Consultando observaciones…</p>}
    {loaded && rows.length === 0 && <p className="text-sm text-slate-600">No hay observaciones registradas en esta fuente.</p>}
    {rows.length > 0 && <p className="text-xs font-semibold text-slate-600">Última observación registrada: {new Date(rows[0].creado_en).toLocaleString('es-CL', { timeZone: 'America/Santiago' })} · {rows[0].estado.replaceAll('_', ' ')}</p>}
    {rows.map((row) => <article key={row.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{row.estado.replaceAll('_', ' ')}</strong><time className="text-xs text-slate-500">{new Date(row.creado_en).toLocaleString('es-CL', { timeZone: 'America/Santiago' })}</time></div><p className="mt-1 text-slate-700">{row.observacion}</p><p className="mt-1 text-xs text-slate-500">SKU: {row.codigo_sku || 'SIN INFORMACIÓN'} · Partida: {row.partida || 'SIN INFORMACIÓN'} · Serie: {row.serie || 'SIN INFORMACIÓN'} · Unidad: {row.wms_unidades_logisticas_registro?.codigo || 'SIN INFORMACIÓN'}</p><p className="mt-1 text-xs text-slate-500">Usuario: {row.creado_por}</p><LocationEvidenceFiles observationId={row.id} /></article>)}
    {more && <button type="button" disabled={loading} onClick={() => load(rows[rows.length - 1])} className="text-sm font-bold text-orange-700 disabled:opacity-50">{loading ? 'Cargando…' : 'Ver observaciones anteriores'}</button>}
    {error && <button type="button" disabled={loading} onClick={() => load()} className="block text-sm font-bold text-orange-700">Reintentar consulta</button>}
    {loaded && <LocationVerifications key={locationId} locationId={locationId} observations={rows} />}
  </section>;
}
