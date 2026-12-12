import { useEffect, useMemo, useRef, useState } from 'react';
import { saveDeclaredGeometry } from './geometryService';

const blank = { zona: '', x_cm: '', y_cm: '', z_cm: '', largo_cm: '', ancho_cm: '', alto_cm: '', giro_grados: '0', nota: '' };
const names = [['x_cm','Coordenada X (cm)'], ['y_cm','Coordenada Y (cm)'], ['z_cm','Coordenada Z (cm)'], ['largo_cm','Largo (cm)'], ['ancho_cm','Ancho (cm)'], ['alto_cm','Alto (cm)'], ['giro_grados','Giro sobre eje Z (grados)']];

export default function GeometryEditor({ catalog, geometry, onSaved }) {
  const [locationId, setLocationId] = useState('');
  const [form, setForm] = useState(blank);
  const [pending, setPending] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const pendingRef = useRef(null);
  const current = useMemo(() => geometry.find((row) => row.ubicacion_id === locationId), [geometry, locationId]);
  useEffect(() => {
    if (pendingRef.current) return;
    setForm(current ? { zona: current.zona, x_cm: String(current.x_cm), y_cm: String(current.y_cm), z_cm: String(current.z_cm), largo_cm: String(current.largo_cm), ancho_cm: String(current.ancho_cm), alto_cm: String(current.alto_cm), giro_grados: String(current.giro_grados), nota: '' } : blank);
  }, [locationId, current]);
  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(''); setMessage('');
    let attempted = false;
    try {
      let command = pending;
      if (!command) {
        if (!globalThis.crypto?.randomUUID) throw new Error('El dispositivo no permite generar un identificador seguro.');
        const numeric = Object.fromEntries(names.map(([field]) => [field, form[field] === '' ? null : Number(form[field])]));
        if (!locationId || !form.zona.trim() || !form.nota.trim() || Object.values(numeric).some((value) => value == null || !Number.isFinite(value)) || ['x_cm','y_cm','z_cm'].some((key) => Math.abs(numeric[key]) > 1000000) || ['largo_cm','ancho_cm','alto_cm'].some((key) => numeric[key] <= 0 || numeric[key] > 1000000) || Math.abs(numeric.giro_grados) > 180) throw new Error('Completa posición, zona, coordenadas, dimensiones y motivo válidos.');
        command = { p_ubicacion_id: locationId, p_base_revision: current?.revision ?? 0, p_datos: { ...numeric, zona: form.zona.trim().toUpperCase(), nota: form.nota.trim() }, p_request_id: globalThis.crypto.randomUUID() };
        pendingRef.current = command;
        setPending(command);
      }
      attempted = true;
      await saveDeclaredGeometry(command);
      pendingRef.current = null; setPending(null); await onSaved(); setMessage('Geometría declarada registrada; no se modificó inventario.');
    } catch (err) {
      if (err?.code === '40001') { pendingRef.current = null; setPending(null); await onSaved(); setError('La geometría cambió. Revisa la versión recargada antes de volver a guardar.'); }
      else if (['22023', '23505', '42501', 'P0002', '23502', '23514', '22P02'].includes(err?.code)) { pendingRef.current = null; setPending(null); setError(`Geometría rechazada; revisa los datos o permisos. ${err?.message || ''}`); }
      else setError(attempted ? `Resultado no confirmado. Reintenta el mismo registro antes de abandonar la vista. ${err?.message || ''}` : (err?.message || 'No se pudo preparar la geometría.'));
    } finally { setSaving(false); }
  };
  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal';
  return <section className="space-y-3 rounded-xl border border-orange-200 bg-white p-4"><h3 className="font-bold text-slate-900">Configurar geometría declarada</h3><p className="text-xs text-slate-500">Define una zona y un origen común medido. X/Y describen el plano; Z es la altura del punto de origen de la posición. Largo y ancho parten de ese punto y pueden girar alrededor del eje Z. Registrar no verifica medidas ni cambia stock.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    <form onSubmit={submit} className="space-y-3"><fieldset disabled={saving || Boolean(pending)} className="grid gap-3 sm:grid-cols-2 disabled:opacity-60"><label className="text-xs font-bold">Ubicación<select required value={locationId} onChange={(event) => setLocationId(event.target.value)} className={input}><option value="">Seleccionar</option>{catalog.map((row) => <option key={row.id} value={row.id}>{row.ubicacion}{row.activo ? '' : ' · desactivada'}</option>)}</select></label><label className="text-xs font-bold">Zona de referencia<input required maxLength={100} value={form.zona} onChange={(event) => setForm({ ...form, zona: event.target.value })} className={input} /></label>{names.map(([field, label]) => <label key={field} className="text-xs font-bold">{label}<input required type="number" step="any" value={form[field]} onChange={(event) => setForm({ ...form, [field]: event.target.value })} className={input} /></label>)}<label className="text-xs font-bold sm:col-span-2">Origen de la medición y motivo<textarea required maxLength={1000} value={form.nota} onChange={(event) => setForm({ ...form, nota: event.target.value })} className={input} /></label></fieldset>
      {locationId && <p className="text-xs text-slate-500">Revisión consultada: {current?.revision ?? 0}. Cada registro conserva el anterior y detecta cambios concurrentes.</p>}
      {pending && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Resultado pendiente de confirmar. Reintenta con el mismo identificador mientras esta pantalla permanezca abierta; revisa la geometría antes de abandonarla.</p>}
      <button disabled={saving} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{pending ? 'Reintentar misma operación' : 'Guardar geometría'}</button>
    </form>
  </section>;
}
