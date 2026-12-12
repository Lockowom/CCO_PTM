import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../../supabase';
import { getCurrentUserId } from '../../../lib/syncManager';
import { withTimeout } from '../../../lib/supabaseQuery';

const bucket = 'ubicaciones-evidencias-privadas';
const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
const limit = 10485760;

export default function LocationEvidenceFiles({ observationId, findingId }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const [file, setFile] = useState(null);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [links, setLinks] = useState({});
  const sequence = useRef(0);
  const field = observationId ? 'observacion_id' : 'hallazgo_id';
  const parent = observationId || findingId;
  const load = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const query = supabase.from('wms_ubicacion_evidencias').select('id,nombre,mime,bytes,storage_path,creado_en,creado_por').eq(field, parent).order('creado_en', { ascending: false }).limit(50);
      const { data, error: failure } = await withTimeout(query, { label: 'Evidencias de Ubicaciones' });
      if (failure) throw failure;
      if (request === sequence.current) setRows(data || []);
    } catch (err) { if (request === sequence.current) { setRows(null); setError(`No se pudieron consultar evidencias. ${err?.message || ''}`); } }
  }, [field, parent]);
  useEffect(() => { if (open) load(); return () => { sequence.current += 1; }; }, [open, load]);
  const linkMetadata = async (attempt) => {
    const result = await withTimeout(supabase.from('wms_ubicacion_evidencias').insert(attempt.row), { label: 'Vincular evidencia' });
    if (result.error) {
      const existing = await withTimeout(supabase.from('wms_ubicacion_evidencias').select('id,observacion_id,hallazgo_id,storage_path,nombre,mime,bytes,creado_por').eq('id', attempt.row.id).maybeSingle(), { label: 'Confirmar evidencia' });
      if (existing.error || !existing.data || Object.keys(attempt.row).some((key) => existing.data[key] !== attempt.row[key])) throw result.error;
    }
  };
  const upload = async () => {
    if (busy || !parent) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const owner = await getCurrentUserId();
      if (!owner) throw new Error('Se requiere una sesión identificable.');
      let attempt = pending;
      if (attempt && attempt.row.creado_por !== owner) throw new Error('Cambió la sesión. Vuelve al usuario que inició el envío.');
      if (!attempt) {
        if (!file || !file.name.trim() || !allowed.includes(file.type) || file.size < 1 || file.size > limit) throw new Error('Selecciona un archivo con nombre JPEG, PNG o PDF de hasta 10 MB.');
        if (!globalThis.crypto?.randomUUID) throw new Error('El dispositivo no permite generar un identificador seguro.');
        const id = globalThis.crypto.randomUUID();
        attempt = { stage: 'upload', file, row: { id, observacion_id: observationId || null, hallazgo_id: findingId || null, storage_path: `${owner}/${id}`, nombre: file.name.slice(0, 200), mime: file.type, bytes: file.size, creado_por: owner } };
        setPending(attempt);
      }
      if (attempt.stage !== 'uploaded') {
        // Si el resultado previo es incierto, verificar primero el mismo objeto.
        if (attempt.stage === 'uncertain') {
          const found = await withTimeout(supabase.storage.from(bucket).list(owner, { search: attempt.row.id, limit: 100 }), { label: 'Comprobar archivo' });
          if (found.error) throw found.error;
          const object = (found.data || []).find((item) => item.name === attempt.row.id);
          if (object) {
            const metadata = object.metadata || {};
            if (Number(metadata.size) !== attempt.row.bytes || metadata.mimetype !== attempt.row.mime) throw new Error('El objeto existe, pero su tamaño o tipo no se pudo confirmar. Solicita revisión administrativa.');
            attempt = { ...attempt, stage: 'uploaded' }; setPending(attempt);
          }
        }
        if (attempt.stage !== 'uploaded') {
          // Upsert desactivado: un reintento no sustituye un archivo existente.
          setPending({ ...attempt, stage: 'uncertain' });
          const uploaded = await withTimeout(supabase.storage.from(bucket).upload(attempt.row.storage_path, attempt.file, { contentType: attempt.row.mime, upsert: false }), { label: 'Subir evidencia' });
          if (uploaded.error) throw uploaded.error;
          attempt = { ...attempt, stage: 'uploaded' }; setPending(attempt);
        }
      }
      if ((await getCurrentUserId()) !== owner) throw new Error('Cambió la sesión; conserva la pantalla y vuelve al usuario original.');
      await linkMetadata(attempt);
      setPending(null); setFile(null); setMessage('Evidencia vinculada.'); await load();
    } catch (err) { setError(`No se pudo confirmar toda la operación. Conserva la pantalla y reintenta; el archivo podría haber llegado al servidor. ${err?.message || ''}`); }
    finally { setBusy(false); }
  };
  const sign = async (row) => {
    setError('');
    try {
      const result = await withTimeout(supabase.storage.from(bucket).createSignedUrl(row.storage_path, 60), { label: 'Abrir evidencia' });
      if (result.error) throw result.error;
      setLinks((previous) => ({ ...previous, [row.id]: result.data.signedUrl }));
    } catch (err) { setError(err?.message || 'No se pudo generar el acceso temporal.'); }
  };
  return <div className="mt-3 border-t border-slate-200 pt-3"><button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="text-xs font-bold text-orange-700">{open ? 'Ocultar evidencias' : 'Ver o adjuntar evidencias'}</button>
    {open && <div className="mt-2 space-y-2"><p className="text-xs text-slate-500">Archivo privado JPEG, PNG o PDF de hasta 10 MB. La evidencia documenta la revisión; no cambia stock.</p>{error && <p role="alert" className="text-xs text-red-700">{error}</p>}{message && <p role="status" className="text-xs text-emerald-700">{message}</p>}
      {!pending && <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(event) => setFile(event.target.files?.[0] || null)} className="block w-full text-xs" />}{pending && <p className="rounded bg-amber-50 p-2 text-xs text-amber-900">Envío pendiente de confirmar. Reintenta en esta pantalla; el archivo podría existir sin vínculo si sales antes de completar.</p>}
      <button type="button" disabled={busy || (!file && !pending)} onClick={upload} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Procesando…' : pending ? 'Reintentar mismo envío' : 'Adjuntar'}</button>
      <p className="text-xs text-slate-500">Hasta 50 evidencias recientes. Los enlaces duran 60 segundos.</p>{rows === null ? <button type="button" onClick={load} className="text-xs font-bold text-orange-700">Consultar evidencias</button> : rows.map((row) => <div key={row.id} className="flex flex-wrap items-center gap-2 text-xs"><span>{row.nombre} · {new Date(row.creado_en).toLocaleString('es-CL')}</span><button type="button" onClick={() => sign(row)} className="font-bold text-orange-700">Generar acceso</button>{links[row.id] && <a href={links[row.id]} target="_blank" rel="noopener noreferrer" className="font-bold text-blue-700 underline">Abrir archivo</a>}</div>)}
    </div>}
  </div>;
}
