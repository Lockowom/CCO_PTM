import { useEffect, useState } from 'react';
import { supabase } from '../../../supabase';
import { fetchLocationCatalog } from './locationReadService';

const empty = { largo_cm: '', ancho_cm: '', alto_cm: '', peso_maximo_kg: '', observacion: '' };

export default function LocationDimensions({ onSimulate }) {
  const [catalog, setCatalog] = useState(null);
  const [locationId, setLocationId] = useState('');
  const [history, setHistory] = useState(null);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    let alive = true;
    fetchLocationCatalog().then((rows) => { if (alive) setCatalog(rows); }).catch((err) => { if (alive) setError(err?.message || 'No se pudo cargar el catálogo.'); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    let alive = true;
    setHistory(null);
    if (!locationId) return () => { alive = false; };
    supabase.from('wms_ubicacion_dimensiones_registro').select('id,largo_cm,ancho_cm,alto_cm,peso_maximo_kg,observacion,creado_en,creado_por').eq('ubicacion_id', locationId).order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(30)
      .then(({ data, error: failure }) => {
        if (!alive) return;
        if (failure) setError(`No se pueden consultar medidas: ${failure.message}. La migración local aún debe revisarse y aplicarse en una fase autorizada.`);
        else { setHistory(data || []); setError(''); }
      }).catch((err) => { if (alive) setError(err?.message || 'No se pueden consultar las dimensiones.'); });
    return () => { alive = false; };
  }, [locationId, refreshKey]);
  const submit = async (event) => {
    event.preventDefault(); setError(''); setMessage('');
    const measures = ['largo_cm', 'ancho_cm', 'alto_cm'];
    if (!locationId || measures.some((name) => !Number.isFinite(Number(form[name])) || Number(form[name]) <= 0 || Number(form[name]) > 1000000) || (form.peso_maximo_kg && (!Number.isFinite(Number(form.peso_maximo_kg)) || Number(form.peso_maximo_kg) <= 0 || Number(form.peso_maximo_kg) > 1000000))) { setError('Ingresa medidas positivas válidas y selecciona una ubicación.'); return; }
    setSaving(true);
    try {
      const payload = { ubicacion_id: locationId, largo_cm: Number(form.largo_cm), ancho_cm: Number(form.ancho_cm), alto_cm: Number(form.alto_cm), peso_maximo_kg: form.peso_maximo_kg ? Number(form.peso_maximo_kg) : null, observacion: form.observacion.trim() || null };
      const { error: failure } = await supabase.from('wms_ubicacion_dimensiones_registro').insert(payload);
      if (failure) throw failure;
      setForm(empty); setMessage('Medición declarada registrada. No se modificaron stock ni reservas.'); setRefreshKey((n) => n + 1);
    } catch (err) { setError(err?.message || 'No se pudo registrar la medición.'); }
    finally { setSaving(false); }
  };
  const location = catalog?.find((row) => row.id === locationId);
  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal';
  return <section className="mx-auto max-w-4xl space-y-4 px-4 pb-8"><h2 className="text-xl font-black text-slate-900">Dimensiones declaradas</h2>
    <p className="rounded-xl bg-sky-50 p-4 text-sm text-sky-900">Cada registro es una medición informada con fecha y autor. No confirma espacio libre. El peso máximo de estructura no representa el peso disponible actual.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    <label className="block text-sm font-bold text-slate-700">Ubicación<select disabled={saving} value={locationId} onChange={(event) => { setLocationId(event.target.value); setMessage(''); setError(''); setForm(empty); }} className={input}><option value="">Seleccionar</option>{catalog?.map((row) => <option key={row.id} value={row.id}>{row.ubicacion}{row.activo ? '' : ' · desactivada'}</option>)}</select></label>
    {locationId && history && <><form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">Registrar medición</h3><div className="grid gap-3 sm:grid-cols-2">{[['largo_cm', 'Largo interior', 'cm', true], ['ancho_cm', 'Ancho interior', 'cm', true], ['alto_cm', 'Alto interior', 'cm', true], ['peso_maximo_kg', 'Peso máximo de estructura', 'kg', false]].map(([field, label, unit, required]) => <label key={field} className="text-xs font-bold">{label} ({unit}){!required && ' · opcional'}<input type="number" step="0.01" min="0.01" max="1000000" required={required} value={form[field]} onChange={(event) => setForm({ ...form, [field]: event.target.value })} className={input} /></label>)}</div><label className="block text-xs font-bold">Origen u observaciones (opcional)<textarea value={form.observacion} maxLength={1000} onChange={(event) => setForm({ ...form, observacion: event.target.value })} className={input} /></label><button disabled={saving} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Guardar medición</button></form>
      <h3 className="font-bold text-slate-800">Historial de medidas</h3><p className="text-xs text-slate-500">Hasta 30 registros recientes. La última medición no certifica el estado físico actual.</p>{history.length === 0 && <p className="text-sm text-slate-600">SIN INFORMACIÓN: no hay medidas declaradas para esta ubicación.</p>}{history.map((row) => <article key={row.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><strong>{row.largo_cm} × {row.ancho_cm} × {row.alto_cm} cm</strong><p className="mt-1 text-slate-600">Peso máximo declarado: {row.peso_maximo_kg == null ? 'SIN INFORMACIÓN' : `${row.peso_maximo_kg} kg`}</p>{row.observacion && <p className="mt-1 text-slate-600">{row.observacion}</p>}<p className="mt-1 text-xs text-slate-500">{new Date(row.creado_en).toLocaleString('es-CL')} · Usuario: {row.creado_por}</p><button type="button" onClick={() => onSimulate({ location: location?.ubicacion, locationLength: row.largo_cm, locationWidth: row.ancho_cm, locationHeight: row.alto_cm, recordedAt: row.creado_en })} className="mt-3 text-sm font-bold text-orange-700">Usar dimensiones en simulador</button></article>)}</>}
  </section>;
}
