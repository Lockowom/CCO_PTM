import { useState } from 'react';
import { fetchSkuLocationHistory } from './locationReadService';

export default function LocationHistory() {
  const [sku, setSku] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setLoading(true); setError(''); setResult(null);
    try { setResult(await fetchSkuLocationHistory(sku)); }
    catch (err) { setError(err?.message || 'No se pudo consultar el historial.'); }
    finally { setLoading(false); }
  };
  return (
    <section className="mx-auto max-w-4xl space-y-4 px-4 pb-8">
      <div><h2 className="text-xl font-black text-slate-900">Historial por SKU</h2><p className="mt-1 text-sm text-slate-500">Auditoría de registros de ubicación de CCO; no representa movimientos oficiales de stock.</p></div>
      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <input aria-label="SKU exacto para historial" value={sku} onChange={(event) => setSku(event.target.value)} placeholder="Código SKU exacto" className="min-w-0 flex-1 rounded-xl border border-slate-300 px-4 py-3" />
        <button disabled={loading} className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Consultando…' : 'Consultar historial'}</button>
      </form>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {result && <p className="text-xs text-slate-500">Hasta 100 eventos por consulta de auditoría. El historial refleja los eventos registrados, no necesariamente todos los movimientos físicos.</p>}
      {result?.length === 0 && <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No hay eventos registrados para este SKU en las fuentes consultadas.</p>}
      {result?.map((event) => <article key={event.key} className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap justify-between gap-2"><strong className="text-sm text-slate-900">{event.accion === 'INSERT' ? 'Registro' : event.accion === 'DELETE' ? 'Retiro de registro' : event.accion === 'UPDATE' ? 'Modificación' : event.accion}</strong><time className="text-xs text-slate-500">{event.fecha ? new Date(event.fecha).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : 'Fecha no disponible'}</time></div>
        <p className="mt-2 text-sm text-slate-600">Ubicación anterior: {event.anterior || '—'} · Ubicación nueva: {event.nueva || '—'}</p>
        <p className="mt-1 text-xs text-slate-500">{event.fuente} · {event.actor || 'Responsable no informado'}</p>
      </article>)}
    </section>
  );
}
