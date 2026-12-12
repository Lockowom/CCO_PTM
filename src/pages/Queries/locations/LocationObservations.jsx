import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../supabase';
import { fetchLocationCatalog } from './locationReadService';
import { createUnit } from './unitOperationsService';
import { createLocationDraft, sendLocationDraft } from './locationDrafts';

const blank = { ubicacion_id: '', unidad_id: '', codigo_sku: '', partida: '', serie: '', estado: 'PENDIENTE', observacion: '' };

export default function LocationObservations() {
  const [catalog, setCatalog] = useState([]);
  const [units, setUnits] = useState([]);
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(blank);
  const [unit, setUnit] = useState({ tipo: 'PALLET', motivo: '' });
  const [pendingUnit, setPendingUnit] = useState(null);
  const [pendingObservation, setPendingObservation] = useState(null);
  const [unitLookup, setUnitLookup] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [locations, unitResult, observationResult] = await Promise.all([
        fetchLocationCatalog(),
        supabase.from('wms_unidades_logisticas_registro').select('id,codigo,tipo').order('codigo').limit(1000),
        supabase.from('wms_ubicacion_observaciones').select('id,estado,codigo_sku,partida,serie,observacion,creado_en,creado_por,wms_ubicaciones_maestras(ubicacion),wms_unidades_logisticas_registro(codigo)').order('creado_en', { ascending: false }).limit(100)
      ]);
      if (unitResult.error) throw unitResult.error;
      if (observationResult.error) throw observationResult.error;
      setCatalog(locations); setUnits(unitResult.data || []); setRows(observationResult.data || []); setError(''); setAvailable(true);
    } catch (err) {
      setAvailable(false);
      setError(`No se pudieron cargar los registros. La funcionalidad necesita la migración y permisos correspondientes. ${err?.message || ''}`);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const submitUnit = async (event) => {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    let attempted = false;
    try {
      let command = pendingUnit;
      if (!command) {
        if (!globalThis.crypto?.randomUUID) throw new Error('No hay identificador seguro para esta operación.');
        if (!unit.motivo.trim()) throw new Error('Ingresa el motivo de creación.');
        command = { p_tipo: unit.tipo, p_motivo: unit.motivo.trim(), p_request_id: globalThis.crypto.randomUUID() };
        setPendingUnit(command);
      }
      attempted = true;
      const result = await createUnit(command);
      setPendingUnit(null); setUnit({ tipo: 'PALLET', motivo: '' }); await load(); setMessage(`Unidad ${result.codigo} creada con correlativo del servidor. No se movió ni reservó stock.`);
    } catch (err) { setError(attempted ? `No se pudo confirmar el resultado. Conserva la pantalla y reintenta la misma operación. ${err?.message || ''}` : (err?.message || 'No se pudo preparar la unidad.')); } finally { setSaving(false); }
  };
  const submitObservation = async (event) => {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      let draft = pendingObservation;
      if (!draft) {
        const location = catalog.find((row) => row.id === form.ubicacion_id);
        const selectedUnit = units.find((row) => row.id === form.unidad_id);
        if (!location || (form.unidad_id && !selectedUnit)) throw new Error('Selecciona una ubicación y unidad válidas.');
        draft = await createLocationDraft({ location: location.ubicacion, unit: selectedUnit?.codigo || '', sku: form.codigo_sku, batch: form.partida, serial: form.serie, status: form.estado, note: form.observacion });
        setPendingObservation(draft);
      }
      await sendLocationDraft(draft.id);
      setPendingObservation(null); setForm(blank); await load(); setMessage('Observación registrada. No se modificaron cantidades ni stock.');
    } catch (err) { setError(`${err?.message || 'No se pudo registrar la observación.'} Si quedó pendiente, puedes reintentarla aquí o en Borradores locales.`); } finally { setSaving(false); }
  };
  const findUnit = async () => {
    const code = unitLookup.trim().toUpperCase();
    if (!code || code.length > 100) { setError('Ingresa el código exacto de la unidad.'); return; }
    setSaving(true); setError(''); setMessage('');
    try {
      const { data, error: failure } = await supabase.from('wms_unidades_logisticas_registro').select('id,codigo,tipo').eq('codigo', code).maybeSingle();
      if (failure) throw failure;
      if (!data) { setError('No se encontró una unidad con ese código.'); return; }
      setUnits((previous) => previous.some((item) => item.id === data.id) ? previous : [...previous, data]);
      setForm((previous) => ({ ...previous, unidad_id: data.id }));
      setMessage(`Unidad ${data.codigo} seleccionada para la próxima observación.`);
    } catch (err) { setError(err?.message || 'No se pudo buscar la unidad.'); }
    finally { setSaving(false); }
  };
  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal';
  return <section className="mx-auto max-w-5xl space-y-4 px-4 pb-8">
    <h2 className="text-xl font-black text-slate-900">Verificaciones y unidades logísticas</h2>
    <p className="rounded-xl bg-sky-50 p-4 text-sm text-sky-900">Registro declarativo e histórico: no cambia stock, cantidades, reservas ni ERP. Una observación corresponde a un momento, no establece la ubicación actual de una unidad.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    {loading ? <p className="text-sm text-slate-500">Cargando información…</p> : available && <>
      <form onSubmit={submitUnit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">Crear unidad logística</h3><p className="text-xs text-slate-500">El servidor asigna un correlativo único. El alta no registra contenido ni posición. El selector carga hasta 1000 unidades; para otras, usa la búsqueda exacta.</p><fieldset disabled={saving || Boolean(pendingUnit)} className="grid gap-3 sm:grid-cols-2 disabled:opacity-50"><label className="text-xs font-bold">Tipo<select value={unit.tipo} onChange={(e) => setUnit({ ...unit, tipo: e.target.value })} className={input}><option>PALLET</option><option>CAJA</option><option>CONTENEDOR</option><option>OTRO</option></select></label><label className="text-xs font-bold">Motivo<input required maxLength={2000} value={unit.motivo} onChange={(e) => setUnit({ ...unit, motivo: e.target.value })} className={input} /></label></fieldset>{pendingUnit && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Resultado pendiente. Reintentar conserva el identificador mientras esta pantalla esté abierta; revisa el historial antes de salir.</p>}<button disabled={saving} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{pendingUnit ? 'Reintentar misma creación' : 'Crear unidad'}</button></form>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><label className="block text-xs font-bold">Buscar unidad por código exacto<input maxLength={100} value={unitLookup} onChange={(event) => setUnitLookup(event.target.value)} className={input} /></label><button type="button" disabled={saving} onClick={findUnit} className="mt-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold disabled:opacity-50">Buscar y seleccionar</button></div>
      <form onSubmit={submitObservation} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">Registrar observación física</h3><fieldset disabled={saving || Boolean(pendingObservation)}><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold">Ubicación<select required value={form.ubicacion_id} onChange={(e) => setForm({ ...form, ubicacion_id: e.target.value })} className={input}><option value="">Seleccionar</option>{catalog.map((row) => <option key={row.id} value={row.id}>{row.ubicacion}{row.activo ? '' : ' · desactivada'}</option>)}</select></label><label className="text-xs font-bold">Unidad logística (opcional)<select value={form.unidad_id} onChange={(e) => setForm({ ...form, unidad_id: e.target.value })} className={input}><option value="">Sin unidad</option>{units.map((row) => <option key={row.id} value={row.id}>{row.codigo} · {row.tipo}</option>)}</select></label>{[['codigo_sku', 'SKU'], ['partida', 'Partida'], ['serie', 'Serie']].map(([field, label]) => <label key={field} className="text-xs font-bold">{label} (opcional)<input maxLength={field === 'codigo_sku' ? 100 : 200} value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} className={input} /></label>)}<label className="text-xs font-bold">Estado<select value={form.estado} onChange={(e) => setForm({ ...form, estado: e.target.value })} className={input}><option value="PENDIENTE">Pendiente</option><option value="EN_REVISION">En revisión</option><option value="VERIFICADO">Verificado</option><option value="CON_DIFERENCIAS">Con diferencias</option></select></label></div><label className="block text-xs font-bold">Observación<textarea required maxLength={2000} value={form.observacion} onChange={(e) => setForm({ ...form, observacion: e.target.value })} className={input} /></label></fieldset>{pendingObservation && <p className="text-xs text-amber-800">Observación guardada localmente. Reintenta con el mismo identificador o revísala en Borradores locales.</p>}<button disabled={saving} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{pendingObservation ? 'Reintentar observación' : 'Guardar observación'}</button></form>
      <div className="space-y-2"><h3 className="font-bold">Últimas observaciones</h3><p className="text-xs text-slate-500">Se muestran hasta 100 registros recientes. El identificador del usuario corresponde a la sesión autenticada.</p>{rows.map((row) => <article key={row.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm"><strong>{row.wms_ubicaciones_maestras?.ubicacion || 'Ubicación sin información'} · {row.estado.replaceAll('_', ' ')}</strong><p className="text-slate-600">{row.observacion}</p><p className="mt-1 text-xs text-slate-500">SKU: {row.codigo_sku || 'Sin información'} · Partida: {row.partida || 'Sin información'} · Serie: {row.serie || 'Sin información'} · Unidad: {row.wms_unidades_logisticas_registro?.codigo || 'Sin información'} · {new Date(row.creado_en).toLocaleString('es-CL')} · Usuario: {row.creado_por}</p></article>)}</div>
    </>}
  </section>;
}
