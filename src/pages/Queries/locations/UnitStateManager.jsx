import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLocationCatalog } from './locationReadService';
import { operateLocationDetail, operateUnit, readLocationOperationalState, readUnitOperationalState } from './unitOperationsService';

const blank = { accion: 'DECLARAR', ubicacion_id: '', codigo_sku: '', partida: '', serie: '', observacion_id: '', motivo: '' };
const clean = (value) => String(value || '').trim();

export default function UnitStateManager({ unitId, unitCode, locationId, locationCode, readOnly = false }) {
  const [data, setData] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [form, setForm] = useState(blank);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true); setError('');
    try {
      const [state, locations] = await Promise.all([unitId ? readUnitOperationalState(unitId) : readLocationOperationalState(locationId), unitId ? fetchLocationCatalog() : Promise.resolve([])]);
      if (id === seq.current) { setData(state); setCatalog(locations); }
    } catch (err) { if (id === seq.current) { setData(null); setError(`No se pudo cargar el estado de la unidad. Requiere migraciones y permisos. ${err?.message || ''}`); } }
    finally { if (id === seq.current) setLoading(false); }
  }, [unitId, locationId]);
  useEffect(() => { load(); return () => { seq.current += 1; }; }, [load]);
  const submit = async (event) => {
    event.preventDefault();
    if (!data || saving || loading || readOnly) return;
    setSaving(true); setError(''); setMessage('');
    let attempted = false;
    try {
      let command = pending;
      if (!command) {
        if (!globalThis.crypto?.randomUUID) throw new Error('No hay identificador seguro para esta operación.');
        const reason = clean(form.motivo);
        if (!reason) throw new Error('Ingresa el motivo.');
        const sku = clean(form.codigo_sku).toUpperCase();
        if (form.accion !== 'UBICACION' && !sku) throw new Error('Ingresa un SKU.');
        if (form.accion === 'VERIFICAR' && !form.observacion_id) throw new Error('Selecciona una observación verificada.');
        command = { ...(unitId ? { p_unidad_id: unitId } : { p_ubicacion_id: locationId }), p_revision: data.state?.revision ?? 0, p_accion: form.accion, p_datos: form.accion === 'UBICACION' ? { ubicacion_id: form.ubicacion_id || null } : { codigo_sku: sku, partida: clean(form.partida), serie: clean(form.serie), ...(form.accion === 'VERIFICAR' ? { observacion_id: form.observacion_id } : {}) }, p_motivo: reason, p_request_id: globalThis.crypto.randomUUID() };
        setPending(command);
      }
      attempted = true;
      await (unitId ? operateUnit(command) : operateLocationDetail(command));
      setPending(null); setForm(blank); setMessage('Operación declarativa registrada. No se modificó inventario.'); await load();
    } catch (err) {
      if (err?.code === '40001') { setPending(null); await load(); setError('La unidad cambió durante la operación. Revisa el estado actualizado antes de volver a decidir.'); }
      else if (['22023', '23505', '42501', 'P0002'].includes(err?.code)) { setPending(null); setError(`Operación rechazada; revisa los datos o restricciones. ${err?.message || ''}`); }
      else setError(attempted ? `No se pudo confirmar la operación. Si ya se envió, conserva la pantalla y reintenta el mismo identificador. ${err?.message || ''}` : (err?.message || 'No se pudo preparar la operación.'));
    } finally { setSaving(false); }
  };
  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal';
  return <section className="space-y-3 rounded-xl border border-orange-200 bg-white p-4"><h3 className="font-bold text-slate-900">Trazabilidad declarada · {unitCode || locationCode}</h3><p className="text-xs text-slate-500">Contenido declarado, sin cantidades ni movimientos. Verificación individual respaldada por una observación; no certifica toda la posición o unidad. Cada cambio usa una revisión y conserva su historial.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    {loading && <p className="text-sm text-slate-500">Consultando estado…</p>}{!data && !loading && <button type="button" onClick={load} className="text-sm font-bold text-orange-700">Reintentar</button>}
    {data && !loading && <><p className="text-sm text-slate-700">Revisión: {data.state?.revision ?? 0} · Posición declarada: {unitId ? data.state?.wms_ubicaciones_maestras?.ubicacion || 'SIN INFORMACIÓN' : locationCode}</p>{!data.state && <p className="text-xs text-amber-800">Sin estado inicializado en este modelo. Los registros históricos no se convierten automáticamente en contenido vigente.</p>}<h4 className="font-bold text-slate-800">Contenido declarado activo</h4><p className="text-xs text-slate-500">Hasta 500 registros. La ausencia de un registro no certifica ausencia física.</p>{data.items.length === 0 && <p className="text-sm text-slate-500">Sin contenido activo visible en este modelo.</p>}{data.items.map((item) => <article key={item.id} className="rounded-lg bg-slate-50 p-3 text-sm"><strong>{item.codigo_sku}</strong><p className="text-slate-600">Partida: {item.partida || 'SIN INFORMACIÓN'} · Serie: {item.serie || 'SIN INFORMACIÓN'}</p><p className="text-xs text-slate-500">{item.verificado ? 'Verificado mediante observación registrada' : 'Declarado; sin verificación vigente'}</p></article>)}
      {readOnly && <p className="rounded-lg bg-violet-50 p-3 text-xs text-violet-800">Posición especial o inactiva: solo consulta. La modificación requiere el flujo autorizado correspondiente.</p>}{!readOnly && <form onSubmit={submit} className="space-y-3"><fieldset disabled={saving || Boolean(pending)} className="grid gap-3 sm:grid-cols-2 disabled:opacity-60"><label className="text-xs font-bold">Acción<select value={form.accion} onChange={(event) => setForm({ ...form, accion: event.target.value })} className={input}><option value="DECLARAR">Declarar contenido</option><option value="RETIRAR_DECLARACION">Retirar declaración</option><option value="VERIFICAR">Vincular verificación</option>{unitId && <option value="UBICACION">Cambiar posición declarada</option>}</select></label>{form.accion === 'UBICACION' ? <label className="text-xs font-bold">Posición general activa<select value={form.ubicacion_id} onChange={(event) => setForm({ ...form, ubicacion_id: event.target.value })} className={input}><option value="">Sin posición declarada</option>{catalog.filter((row) => row.activo && row.tipo_uso === 'GENERAL').map((row) => <option key={row.id} value={row.id}>{row.ubicacion}</option>)}</select></label> : <>{[['codigo_sku', 'SKU', 100, true], ['partida', 'Partida', 200, false], ['serie', 'Serie', 200, false]].map(([name, label, length, required]) => <label key={name} className="text-xs font-bold">{label}<input required={required} maxLength={length} value={form[name]} onChange={(event) => setForm({ ...form, [name]: event.target.value })} className={input} /></label>)}{form.accion === 'VERIFICAR' && <label className="text-xs font-bold">Observación coincidente<select value={form.observacion_id} required onChange={(event) => setForm({ ...form, observacion_id: event.target.value })} className={input}><option value="">Seleccionar observación</option>{data.observations.map((row) => <option key={row.id} value={row.id}>{row.codigo_sku || 'Sin SKU'} · {row.partida || 'sin partida'} · {row.serie || 'sin serie'} · {new Date(row.creado_en).toLocaleString('es-CL')}</option>)}</select></label>}</>}<label className="text-xs font-bold sm:col-span-2">Motivo<textarea required maxLength={2000} value={form.motivo} onChange={(event) => setForm({ ...form, motivo: event.target.value })} className={input} /></label></fieldset>{pending && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Resultado pendiente de confirmar. Reintentar mantiene el identificador mientras esta pantalla permanezca abierta. Antes de salir, consulta el historial; el resultado podría haberse guardado.</p>}<button disabled={saving || loading} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{pending ? 'Reintentar misma operación' : 'Registrar operación declarativa'}</button></form>}
      <h4 className="font-bold text-slate-800">Historial de operaciones</h4><p className="text-xs text-slate-500">Hasta 100 eventos recientes; no modifica el historial anterior.</p>{data.events.map((item) => <article key={item.id} className="rounded-lg bg-slate-50 p-3 text-sm"><strong>{item.accion}</strong><p className="text-slate-600">{item.motivo}</p><p className="text-xs text-slate-500">{new Date(item.creado_en).toLocaleString('es-CL', { timeZone: 'America/Santiago' })} · Usuario: {item.actor_uid}</p></article>)}
    </>}
  </section>;
}
