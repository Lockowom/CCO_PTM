import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchVerificationPage, OBSERVATION_PAGE_SIZE } from './locationReadService';
import { executeLocationCommand } from './locationCommandQueue';

export default function LocationVerifications({ locationId, observations }) {
  const [chosen, setChosen] = useState([]);
  const [scope, setScope] = useState('PARCIAL');
  const [result, setResult] = useState('PENDIENTE_REVISION');
  const [note, setNote] = useState('');
  const [attest, setAttest] = useState(false);
  const [pending, setPending] = useState(null);
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const seq = useRef(0);
  const load = useCallback(async (cursor = null) => {
    const id = ++seq.current; setLoading(true); setError('');
    try { const page = await fetchVerificationPage({ locationId, cursor }); if (id === seq.current) { setRows((previous) => cursor ? [...(previous || []), ...page.filter((item) => !(previous || []).some((row) => row.id === item.id))] : page); setMore(page.length === OBSERVATION_PAGE_SIZE); } }
    catch (err) { if (id === seq.current) setError(`No se pudieron consultar verificaciones; requiere migración y permisos. ${err?.message || ''}`); }
    finally { if (id === seq.current) setLoading(false); }
  }, [locationId]);
  useEffect(() => { load(); return () => { seq.current += 1; }; }, [load]);
  const submit = async (event) => {
    event.preventDefault(); if (saving || loading) return; setSaving(true); setError(''); setMessage('');
    let attempted = false;
    try {
      let command = pending;
      if (!command) {
        if (!globalThis.crypto?.randomUUID) throw new Error('El dispositivo no permite generar un identificador seguro.');
        if (!chosen.length || chosen.length > 200 || !note.trim()) throw new Error('Selecciona observaciones revisadas y agrega una declaración.');
        if (scope === 'COMPLETA_DECLARADA' && !attest) throw new Error('Confirma expresamente el alcance declarado.');
        command = { p_ubicacion_id: locationId, p_alcance: scope, p_resultado: result, p_declaracion: note.trim(), p_observaciones: chosen, p_request_id: globalThis.crypto.randomUUID() };
        setPending(command);
      }
      attempted = true;
      await executeLocationCommand('ubicaciones_registrar_verificacion', command);
      setPending(null); setChosen([]); setNote(''); setAttest(false); setMessage('Verificación declarada registrada. No se modificó inventario.'); await load();
    } catch (err) {
      if (['22023', '23505', '42501', 'P0002', '23514'].includes(err?.code)) { setPending(null); setError(`Verificación rechazada; revisa los datos. ${err?.message || ''}`); }
      else setError(attempted ? `Resultado no confirmado. Reintenta el mismo registro mientras mantengas esta pantalla. ${err?.message || ''}` : (err?.message || 'No se pudo preparar la verificación.'));
    } finally { setSaving(false); }
  };
  const eligible = observations.filter((row) => ['VERIFICADO', 'CON_DIFERENCIAS'].includes(row.estado));
  return <section className="mt-4 space-y-3 rounded-xl border border-blue-200 bg-white p-4"><h4 className="font-bold text-slate-900">Verificaciones de la posición</h4><p className="text-xs text-slate-500">La cobertura completa es una declaración responsable, no una certificación automática del inventario. Selecciona observaciones revisadas; sus evidencias pueden adjuntarse en cada observación.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    {rows === null && loading ? <p className="text-sm text-slate-500">Consultando verificaciones…</p> : rows === null ? <button type="button" onClick={() => load()} className="text-sm font-bold text-orange-700">Reintentar consulta</button> : <><form onSubmit={submit} className="space-y-3"><fieldset disabled={saving || Boolean(pending)} className="space-y-3 disabled:opacity-60"><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold">Alcance<select value={scope} onChange={(event) => { setScope(event.target.value); setAttest(false); }} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"><option value="PARCIAL">Parcial</option><option value="COMPLETA_DECLARADA">Completa declarada por responsable</option></select></label><label className="text-xs font-bold">Resultado<select value={result} onChange={(event) => setResult(event.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"><option value="PENDIENTE_REVISION">Pendiente de revisión</option><option value="SIN_DIFERENCIAS">Sin diferencias declaradas</option><option value="CON_DIFERENCIAS">Con diferencias declaradas</option></select></label></div><div><p className="text-xs font-bold">Observaciones revisadas cargadas ({chosen.length} seleccionadas)</p><p className="text-xs text-slate-500">Usa «Ver observaciones anteriores» para cargar más. La cobertura completa requiere una observación general sin SKU.</p><div className="mt-2 max-h-56 space-y-2 overflow-auto">{eligible.map((row) => <label key={row.id} className="flex items-start gap-2 text-xs"><input type="checkbox" checked={chosen.includes(row.id)} onChange={(event) => { const checked = event.target.checked; setChosen((previous) => checked ? [...previous, row.id] : previous.filter((id) => id !== row.id)); }} /><span>{row.codigo_sku || 'Observación general'} · {row.estado.replaceAll('_', ' ')} · {new Date(row.creado_en).toLocaleString('es-CL')} · {row.observacion}</span></label>)}{!eligible.length && <p className="text-xs text-slate-500">No hay observaciones revisadas cargadas.</p>}</div></div><label className="block text-xs font-bold">Declaración de alcance, evidencia y criterio<textarea required maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal" /></label>{scope === 'COMPLETA_DECLARADA' && <label className="flex gap-2 text-xs font-bold text-amber-900"><input type="checkbox" checked={attest} onChange={(event) => setAttest(event.target.checked)} />Declaro bajo mi responsabilidad el alcance completo de esta revisión; no se ajustará inventario.</label>}</fieldset>{pending && <p className="rounded bg-amber-50 p-3 text-xs text-amber-900">Resultado sin confirmar. Reintenta el mismo registro mientras permanezcas en esta pantalla; revisa el historial antes de salir.</p>}<button disabled={saving || loading} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{pending ? 'Reintentar mismo registro' : 'Registrar verificación'}</button></form>
      <h5 className="font-bold text-slate-800">Historial de verificaciones</h5>{rows.length === 0 && <p className="text-sm text-slate-500">Sin registros visibles.</p>}{rows.map((row) => <article key={row.id} className="rounded-lg bg-slate-50 p-3 text-sm"><strong>{row.alcance.replaceAll('_',' ')} · {row.resultado.replaceAll('_',' ')}</strong><p className="text-slate-600">{row.declaracion}</p><p className="text-xs text-slate-500">{row.wms_ubicacion_verificacion_observaciones?.length || 0} observaciones vinculadas · {new Date(row.creado_en).toLocaleString('es-CL')} · Usuario: {row.creado_por}</p></article>)}{more && <button type="button" disabled={loading || saving} onClick={() => load(rows[rows.length - 1])} className="text-sm font-bold text-orange-700 disabled:opacity-50">Cargar verificaciones anteriores</button>}</>}
  </section>;
}
