import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { forgetLocationCommand, listLocationCommands, sendLocationCommand } from './locationCommandQueue';
import LocationConflictReview from './LocationConflictReview';

const names = {
  ubicaciones_crear_unidad: 'Crear unidad', ubicaciones_crear_hallazgo: 'Crear hallazgo', ubicaciones_evaluar_reglas: 'Evaluar reglas', ubicaciones_importar_documento: 'Importar documento ERP', ubicaciones_guardar_regla_operacional: 'Guardar regla operacional', ubicaciones_asignar_hallazgo: 'Asignar responsable', ubicaciones_operar_unidad: 'Operar unidad',
  ubicaciones_operar_detalle: 'Trazabilidad de posición', ubicaciones_registrar_geometria: 'Geometría',
  ubicaciones_registrar_capacidad: 'Capacidad declarada', ubicaciones_seguir_hallazgo: 'Seguimiento de hallazgo',
  ubicaciones_registrar_verificacion: 'Verificación'
};
const statusLabels = { PENDING: 'PENDIENTE', SENDING: 'ENVIANDO O RECUPERANDO', UNKNOWN: 'SIN CONFIRMACIÓN', CONFLICT: 'CONFLICTO', REJECTED: 'RECHAZADA', CONFIRMED: 'CONFIRMADA' };

export default function LocationCommandQueue() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]); const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(null); const [progress, setProgress] = useState(null);
  const sequence = useRef(0); const stop = useRef(false);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try { const items = await listLocationCommands(); if (request === sequence.current) setRows(items); }
    catch (err) { if (request === sequence.current) { setRows([]); setError(err?.message || 'No se pudo leer la cola.'); } }
  }, []);
  useEffect(() => { stop.current = false; setRows([]); setError(''); setMessage(''); refresh(); return () => { sequence.current += 1; stop.current = true; }; }, [user?.auth_uid, refresh]);
  const visible = rows.filter((row) => user?.auth_uid && row.userId === user.auth_uid);
  const send = async (row) => {
    setBusy(true); setError(''); setMessage('');
    try { const result = await sendLocationCommand(row.id); await refresh(); setMessage(`Operación confirmada${result?.codigo ? `: ${result.codigo}` : ''}.`); }
    catch (err) { await refresh(); setError(err?.message || 'El resultado no está confirmado.'); }
    finally { setBusy(false); }
  };
  const sendPending = async () => {
    const items = visible.filter((row) => ['PENDING', 'UNKNOWN'].includes(row.status)).reverse();
    if (!items.length) return;
    stop.current = false; setBusy(true); setError(''); setMessage(''); setProgress({ processed: 0, total: items.length });
    let processed = 0;
    try {
      for (const row of items) {
        if (stop.current) break;
        await sendLocationCommand(row.id);
        processed += 1; setProgress({ processed, total: items.length });
      }
      await refresh(); setMessage(`Confirmadas ${processed} de ${items.length}. ${stop.current ? 'Envío detenido por el usuario.' : ''}`);
    } catch (err) { await refresh(); setError(`Envío detenido tras ${processed} confirmaciones. Revisa el elemento con error; los demás permanecen locales. ${err?.message || ''}`); }
    finally { setBusy(false); setProgress(null); }
  };
  const remove = async (row) => {
    setBusy(true); setError(''); setMessage('');
    try { await forgetLocationCommand(row.id); setConfirm(null); await refresh(); setMessage('Registro local eliminado; no se modificó el servidor.'); }
    catch (err) { setError(err?.message || 'No se pudo eliminar el registro local.'); }
    finally { setBusy(false); }
  };
  return <section className="mx-auto max-w-5xl space-y-4 px-4 pb-8"><h2 className="text-xl font-black text-slate-900">Sincronización de Ubicaciones</h2><p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Cola declarativa por usuario, separada de inventario. No se envía automáticamente. Una operación sin confirmación podría haber llegado al servidor: reintentar conserva su identificador. Los conflictos requieren revisar el estado y crear una nueva decisión. Los datos locales no están cifrados frente a quien acceda al perfil del navegador.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy} onClick={refresh} className="rounded-lg border px-3 py-2 text-sm font-bold">Actualizar lista</button><button type="button" disabled={busy || !visible.some((row) => ['PENDING','UNKNOWN'].includes(row.status))} onClick={sendPending} className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">Enviar pendientes</button>{progress && <><span role="status" className="text-xs text-slate-600">Confirmadas: {progress.processed}/{progress.total}</span><button type="button" onClick={() => { stop.current = true; }} className="rounded-lg border px-3 py-2 text-xs">Detener después de la actual</button></>}</div>
    <p className="text-xs text-slate-500">{visible.length} registros visibles para esta sesión. Borrar datos locales o desinstalar puede eliminar operaciones no confirmadas.</p>
    {visible.map((row) => <article key={row.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{names[row.rpc] || 'Operación declarativa'} · {statusLabels[row.status] || row.status}</strong><time className="text-xs text-slate-500">{new Date(row.createdAt).toLocaleString('es-CL', { timeZone: 'America/Santiago' })}</time></div><p className="text-xs text-slate-600">Operación: {row.id}{row.command?.p_accion ? ` · Acción: ${row.command.p_accion}` : ''}{row.command?.p_datos?.codigo_sku ? ` · SKU: ${row.command.p_datos.codigo_sku}` : ''}{row.result?.codigo ? ` · Unidad: ${row.result.codigo}` : ''}</p>{row.error && <p className="text-xs text-red-700">Último resultado: {row.error}</p>}{row.status === 'CONFLICT' && <p className="text-xs font-bold text-amber-800">Revisa la entidad y su nueva revisión antes de preparar otra operación. Esta solicitud no se reenvía automáticamente.</p>}{row.status === 'CONFLICT' && ['ubicaciones_operar_unidad','ubicaciones_operar_detalle','ubicaciones_registrar_geometria','ubicaciones_registrar_capacidad','ubicaciones_guardar_regla_operacional','ubicaciones_seguir_hallazgo','ubicaciones_asignar_hallazgo'].includes(row.rpc) && <LocationConflictReview item={row} onChanged={refresh} />}<div className="flex flex-wrap gap-2">{row.status !== 'CONFIRMED' && row.status !== 'CONFLICT' && <button type="button" disabled={busy} onClick={() => send(row)} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Reintentar misma operación</button>}{row.status === 'CONFIRMED' && (confirm === row.id ? <><span className="self-center text-xs text-amber-800">Eliminar solo el registro local. Si no está confirmada, revisa primero el servidor.</span><button type="button" disabled={busy} onClick={() => remove(row)} className="rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white">Confirmar eliminación local</button><button type="button" onClick={() => setConfirm(null)} className="rounded-lg border px-3 py-2 text-xs">Cancelar</button></> : <button type="button" disabled={busy} onClick={() => setConfirm(row.id)} className="rounded-lg border px-3 py-2 text-xs">Eliminar registro local</button>)}</div></article>)}
  </section>;
}
