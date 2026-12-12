import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { createLocationDraft, listLocationDrafts, sendLocationDraft, sendLocationDraftBatch } from './locationDrafts';

const initial = { location: '', unit: '', sku: '', batch: '', serial: '', status: 'PENDIENTE', note: '' };

export default function LocationDrafts() {
  const { user } = useAuth();
  const [form, setForm] = useState(initial);
  const [drafts, setDrafts] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const stopBatch = useRef(false);
  const refresh = useCallback(async () => {
    try { setDrafts(await listLocationDrafts()); }
    catch (err) { setDrafts([]); setError(err?.message || 'No se pudieron leer los borradores.'); }
  }, []);
  useEffect(() => { stopBatch.current = false; setDrafts([]); setForm(initial); setMessage(''); setError(''); refresh(); return () => { stopBatch.current = true; }; }, [user?.auth_uid, refresh]);
  const create = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { await createLocationDraft(form); setForm(initial); await refresh(); setMessage('Borrador guardado solo en este dispositivo. Aún no se ha enviado.'); }
    catch (err) { setError(err?.message || 'No se pudo guardar el borrador.'); }
    finally { setBusy(false); }
  };
  const send = async (id) => {
    setBusy(true); setError(''); setMessage('');
    try { await sendLocationDraft(id); await refresh(); setMessage('Observación recibida o reconocida en CCO. El borrador local fue retirado.'); }
    catch (err) { await refresh(); setError(err?.message || 'No se pudo enviar. El borrador permanece local.'); }
    finally { setBusy(false); }
  };
  const visibleDrafts = drafts.filter((draft) => user?.auth_uid && draft.userId === user.auth_uid);
  const sendBatch = async () => {
    stopBatch.current = false; setBusy(true); setError(''); setMessage(''); setProgress({ total: visibleDrafts.length, processed: 0, sent: 0, failed: 0 });
    try {
      const result = await sendLocationDraftBatch({ shouldStop: () => stopBatch.current, onProgress: setProgress });
      await refresh();
      setMessage(`Enviados: ${result.sent}; con error y conservados: ${result.failed}; sin procesar: ${result.total - result.processed}${result.stopped ? ' (envío detenido)' : ''}.`);
    } catch (err) { await refresh(); setError(err?.message || 'No se completó el envío. Los borradores no confirmados permanecen locales.'); }
    finally { setBusy(false); setProgress(null); }
  };
  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal';
  return <section className="mx-auto max-w-4xl space-y-4 px-4 pb-8"><h2 className="text-xl font-black text-slate-900">Borradores de observación</h2>
    <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Se guardan en este dispositivo, separados por usuario. No se envían automáticamente. Borrar datos del navegador o desinstalar la aplicación puede eliminarlos. La fecha del registro remoto será la de recepción, no la de captura.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    <form onSubmit={create} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">Nuevo borrador</h3><div className="grid gap-3 sm:grid-cols-2">{[['location', 'Ubicación', 100, true], ['unit', 'Unidad logística', 100, false], ['sku', 'SKU', 100, false], ['batch', 'Partida', 200, false], ['serial', 'Serie', 200, false]].map(([field, label, max, required]) => <label key={field} className="text-xs font-bold">{label}{!required && ' (opcional)'}<input required={required} maxLength={max} value={form[field]} onChange={(event) => setForm({ ...form, [field]: event.target.value })} className={input} /></label>)}<label className="text-xs font-bold">Estado<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })} className={input}><option value="PENDIENTE">Pendiente</option><option value="EN_REVISION">En revisión</option><option value="VERIFICADO">Verificado</option><option value="CON_DIFERENCIAS">Con diferencias</option></select></label></div><label className="block text-xs font-bold">Observación<textarea required maxLength={2000} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} className={input} /></label><button disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Guardar en este dispositivo</button></form>
    <div className="flex flex-wrap items-center gap-3"><h3 className="font-bold text-slate-900">Pendientes de esta sesión: {visibleDrafts.length}</h3><button type="button" disabled={busy || !visibleDrafts.length} onClick={sendBatch} className="rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Enviar pendientes</button>{progress && <><span role="status" className="text-xs text-slate-600">Procesados: {progress.processed}/{progress.total} · Enviados: {progress.sent} · Con error: {progress.failed}</span><button type="button" onClick={() => { stopBatch.current = true; }} className="rounded-lg border px-3 py-2 text-xs">Detener después del actual</button></>}</div>{visibleDrafts.map((draft) => <article key={draft.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm"><strong>{draft.location} · {draft.status.replaceAll('_', ' ')}</strong><p className="text-slate-700">{draft.note}</p><p className="text-xs text-slate-500">SKU: {draft.sku || '—'} · Unidad: {draft.unit || '—'} · Captura local: {new Date(draft.createdAt).toLocaleString('es-CL')}</p>{draft.lastError && <p className="text-xs text-red-700">Último error: {draft.lastError}</p>}<div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => send(draft.id)} className="rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Enviar ahora</button></div></article>)}
  </section>;
}
