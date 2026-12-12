import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMasterLocationHistoryPage, OBSERVATION_PAGE_SIZE } from './locationReadService';

const fields = [
  ['ubicacion', 'Código'], ['descripcion', 'Descripción'], ['activo', 'Estado activo'],
  ['tipo_uso', 'Tipo de uso'], ['es_ubicacion_abs', 'Marcada ABS']
];
const format = (value) => value === true ? 'Sí' : value === false ? 'No' : value == null || value === '' ? 'SIN INFORMACIÓN' : String(value);

export default function LocationMasterHistory({ locationId, locationCode }) {
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const load = useCallback(async (cursor = null) => {
    const current = ++seq.current;
    setLoading(true); setError('');
    try {
      const page = await fetchMasterLocationHistoryPage({ locationId, cursor });
      if (current !== seq.current) return;
      setRows((previous) => cursor == null ? page : [...previous, ...page.filter((item) => !previous.some((row) => row.id === item.id))]);
      setMore(page.length === OBSERVATION_PAGE_SIZE); setLoaded(true);
    } catch (err) { if (current === seq.current) setError(err?.message || 'No se pudo cargar la auditoría del catálogo.'); }
    finally { if (current === seq.current) setLoading(false); }
  }, [locationId]);
  useEffect(() => { setRows([]); setLoaded(false); setMore(false); load(); return () => { seq.current += 1; }; }, [load]);
  return <section className="mt-4 space-y-3 border-t border-slate-100 pt-4" aria-label={`Auditoría del catálogo de ${locationCode}`}><h4 className="font-bold text-slate-800">Historial del catálogo</h4><p className="text-xs text-slate-500">Auditoría de altas, modificaciones y estados de la posición. Se ordena por identificador de registro; puede no incluir información anterior a la activación de la auditoría.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{loading && !loaded && <p className="text-sm text-slate-500">Consultando historial…</p>}{loaded && rows.length === 0 && <p className="text-sm text-slate-500">No hay eventos registrados en esta fuente.</p>}
    {rows.map((row) => { const before = row.datos_anteriores; const after = row.datos_nuevos || {}; const changes = fields.filter(([field]) => !before ? Object.prototype.hasOwnProperty.call(after, field) : before[field] !== after[field]); return <article key={String(row.id)} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{row.accion}</strong><time className="text-xs text-slate-500">{row.creado_en ? new Date(row.creado_en).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : 'Fecha no disponible'}</time></div><p className="mt-1 text-xs text-slate-500">Responsable: {row.actor_nombre || 'SIN INFORMACIÓN'}</p>{changes.length > 0 && <details className="mt-2"><summary className="cursor-pointer text-xs font-bold text-slate-700">Ver campos registrados</summary><dl className="mt-2 space-y-1">{changes.map(([field, label]) => <div key={field} className="text-xs text-slate-600"><dt className="font-bold">{label}</dt><dd>{before ? `${format(before[field])} → ` : ''}{format(after[field])}</dd></div>)}</dl></details>}</article>; })}
    {more && <button type="button" disabled={loading} onClick={() => load(rows[rows.length - 1].id)} className="text-sm font-bold text-orange-700 disabled:opacity-50">{loading ? 'Cargando…' : 'Ver eventos anteriores'}</button>}{error && <button type="button" disabled={loading} onClick={() => load()} className="block text-sm font-bold text-orange-700">Reintentar consulta</button>}
  </section>;
}
