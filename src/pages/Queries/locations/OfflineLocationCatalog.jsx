import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { downloadOfflineLocationCatalog, readOfflineLocationCatalog, removeOfflineLocationCatalog } from './offlineLocationCatalog';

const normalize = (value) => String(value || '').trim().toUpperCase();

export default function OfflineLocationCatalog() {
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState(null);
  const [query, setQuery] = useState('');
  const [usage, setUsage] = useState('TODOS');
  const [status, setStatus] = useState('TODOS');
  const [limit, setLimit] = useState(50);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const sequence = useRef(0);
  const controller = useRef(null);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setSnapshot(null); setSelected(null); setError(''); setChecking(true);
    try { const value = await readOfflineLocationCatalog(); if (current === sequence.current) setSnapshot(value); }
    catch (err) { if (current === sequence.current) setError(err?.message || 'No se pudo leer la copia local.'); }
    finally { if (current === sequence.current) setChecking(false); }
  }, []);
  useEffect(() => { controller.current?.abort(); setLoading(false); setMessage(''); setConfirmDelete(false); load(); return () => { sequence.current += 1; controller.current?.abort(); }; }, [user?.auth_uid, load]);
  const download = async () => {
    const current = ++sequence.current;
    controller.current?.abort(); controller.current = new AbortController();
    setLoading(true); setError(''); setMessage('');
    try {
      const value = await downloadOfflineLocationCatalog({ signal: controller.current.signal });
      if (current === sequence.current) { setSnapshot(value); setSelected(null); setMessage('Copia local guardada en este dispositivo.'); }
    } catch (err) { if (current === sequence.current) setError(err?.message || 'No se pudo actualizar la copia; se conserva la anterior.'); }
    finally { if (current === sequence.current) setLoading(false); }
  };
  const remove = async () => {
    const current = ++sequence.current;
    setLoading(true); setError(''); setMessage('');
    try { await removeOfflineLocationCatalog(); if (current === sequence.current) { setSnapshot(null); setSelected(null); setConfirmDelete(false); setMessage('Copia del catálogo eliminada de este dispositivo.'); } }
    catch (err) { if (current === sequence.current) setError(err?.message || 'No se pudo eliminar la copia local.'); }
    finally { if (current === sequence.current) setLoading(false); }
  };
  // No mostrar datos de un usuario si la sesión de la interfaz cambió durante una lectura.
  const visibleSnapshot = user?.auth_uid && snapshot?.userId === user.auth_uid ? snapshot : null;
  const filtered = useMemo(() => {
    const q = normalize(query);
    return (visibleSnapshot?.locations || []).filter((row) => (!q || [row.ubicacion, row.descripcion].some((value) => normalize(value).includes(q))) && (usage === 'TODOS' || row.tipo_uso === usage) && (status === 'TODOS' || (status === 'ACTIVA' ? row.activo === true : row.activo === false)));
  }, [visibleSnapshot, query, usage, status]);
  return <section className="mx-auto max-w-5xl space-y-4 px-4 pb-8"><h2 className="text-xl font-black text-slate-900">Catálogo disponible en este dispositivo</h2>
    <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Copia consultiva del catálogo, sin registros de SKU, saldos ni reservas. Puede quedar desactualizada: confirma estado, uso y restricciones en línea antes de operar. Requiere aplicación y sesión autorizada disponibles. La copia no está cifrada frente a quien acceda al perfil del navegador.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    <div className="flex flex-wrap gap-2"><button type="button" disabled={loading || !user?.auth_uid} onClick={download} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Procesando…' : 'Descargar o actualizar catálogo'}</button>{visibleSnapshot && !confirmDelete && <button type="button" disabled={loading} onClick={() => setConfirmDelete(true)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold">Eliminar copia local</button>}{visibleSnapshot && confirmDelete && <><button type="button" disabled={loading} onClick={remove} className="rounded-lg bg-red-700 px-4 py-2 text-sm font-bold text-white">Confirmar eliminación</button><button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg border px-4 py-2 text-sm">Cancelar</button></>}</div>
    {checking ? <p className="text-sm text-slate-600">Consultando copia en este dispositivo…</p> : !visibleSnapshot ? !error && <p className="text-sm text-slate-600">No hay copia local visible para esta sesión. Descárgala mientras tengas conexión.</p> : <>
      <p className="text-xs text-slate-500">Captura en este dispositivo: {new Date(visibleSnapshot.capturedAt).toLocaleString('es-CL', { timeZone: 'America/Santiago' })} · {visibleSnapshot.locations.length} posiciones guardadas. Una descarga con cambios simultáneos no es una instantánea transaccional.</p>
      <div className="grid gap-2 sm:grid-cols-3"><input value={query} onChange={(event) => { setQuery(event.target.value); setLimit(50); setSelected(null); }} placeholder="Código o descripción" aria-label="Buscar en catálogo local" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" /><select value={usage} onChange={(event) => { setUsage(event.target.value); setLimit(50); setSelected(null); }} aria-label="Filtrar copia local por uso" className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="TODOS">Todos los usos</option><option value="GENERAL">General</option><option value="CALIDAD">Calidad</option><option value="TRANSITORIO">Transitorio</option></select><select value={status} onChange={(event) => { setStatus(event.target.value); setLimit(50); setSelected(null); }} aria-label="Filtrar copia local por estado" className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="TODOS">Todos los estados</option><option value="ACTIVA">Activas al capturar</option><option value="INACTIVA">Desactivadas al capturar</option></select></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="mb-3 text-sm font-bold">{filtered.length} posiciones en la copia</h3><div className="grid gap-2 sm:grid-cols-2">{filtered.slice(0, limit).map((row) => <button type="button" key={row.id} onClick={() => setSelected(row)} className="rounded-lg border border-slate-200 px-3 py-2 text-left text-sm"><strong>{row.ubicacion}</strong><span className="ml-2 text-xs text-slate-500">{row.tipo_uso || 'Uso sin información'} · {row.activo ? 'Activa al capturar' : 'Desactivada al capturar'}</span></button>)}</div>{filtered.length > limit && <button type="button" onClick={() => setLimit((value) => value + 50)} className="mt-3 text-sm font-bold text-orange-700">Mostrar más</button>}</div>
      {selected && <div className="rounded-xl border border-orange-200 bg-white p-4"><h3 className="font-bold">{selected.ubicacion}</h3><p className="mt-1 text-sm text-slate-600">{selected.descripcion || 'Descripción sin informar'} · {selected.es_ubicacion_abs ? 'Marcada ABS al capturar' : 'Sin marca ABS al capturar'}</p>{selected.tipo_uso === 'CALIDAD' && <p className="mt-2 rounded-lg bg-violet-50 p-2 text-sm font-bold text-violet-800">Calidad según la copia: no retirar productos de esta ubicación.</p>}<p className="mt-2 text-xs text-slate-500">Datos históricos de la captura; no confirman estado actual ni disponibilidad física.</p></div>}
    </>}
  </section>;
}
