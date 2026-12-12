import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';
import { executeLocationCommand } from './locationCommandQueue';

const empty = { verificacion_id: '', largo_libre_cm: '', ancho_libre_cm: '', alto_libre_cm: '', peso_libre_kg: '', vigente_hasta: '', nota: '' };
const sizes = [['largo_libre_cm','Largo libre continuo (cm)'], ['ancho_libre_cm','Ancho libre continuo (cm)'], ['alto_libre_cm','Alto libre continuo (cm)'], ['peso_libre_kg','Peso libre informado (kg, opcional)']];

export default function CapacityDeclaration({ locationId, readOnly }) {
  const [state, setState] = useState(null); const [form, setForm] = useState(empty);
  const [pending, setPending] = useState(null); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false); const [saving, setSaving] = useState(false); const sequence = useRef(0);
  const load = useCallback(async () => {
    const id = ++sequence.current; setLoading(true); setError('');
    try {
      const queries = [supabase.from('wms_ubicacion_capacidad_actual').select('id,revision,largo_libre_cm,ancho_libre_cm,alto_libre_cm,peso_libre_kg,vigente_hasta,vigencia_declarada,creado_en,nota').eq('ubicacion_id', locationId).maybeSingle(), supabase.from('wms_ubicacion_verificaciones').select('id,creado_en,declaracion').eq('ubicacion_id', locationId).eq('alcance', 'COMPLETA_DECLARADA').eq('resultado', 'SIN_DIFERENCIAS').order('creado_en', { ascending: false }).limit(50)];
      const [latest, checks] = await Promise.all(queries.map((query) => withTimeout(query, { label: 'Capacidad declarada' })));
      if (latest.error) throw latest.error; if (checks.error) throw checks.error;
      if (id === sequence.current) setState({ latest: latest.data, checks: checks.data || [] });
    } catch (err) { if (id === sequence.current) { setState(null); setError(`No se pudo consultar la capacidad. Se requieren migraciones y permisos. ${err?.message || ''}`); } }
    finally { if (id === sequence.current) setLoading(false); }
  }, [locationId]);
  useEffect(() => { load(); return () => { sequence.current += 1; }; }, [load]);
  const save = async (event) => {
    event.preventDefault(); if (saving || loading || readOnly || !state) return; setSaving(true); setError(''); setMessage(''); let attempted = false;
    try {
      let command = pending;
      if (!command) {
        if (!globalThis.crypto?.randomUUID) throw new Error('El dispositivo no permite generar un identificador seguro.');
        const nums = Object.fromEntries(sizes.map(([key]) => [key, form[key] === '' ? null : Number(form[key])]));
        if (!form.verificacion_id || !form.nota.trim() || !form.vigente_hasta || sizes.slice(0,3).some(([key]) => !Number.isFinite(nums[key]) || nums[key] <= 0 || nums[key] > 1000000) || (nums.peso_libre_kg !== null && (!Number.isFinite(nums.peso_libre_kg) || nums.peso_libre_kg <= 0 || nums.peso_libre_kg > 1000000))) throw new Error('Completa verificación, espacio continuo, vigencia y declaración válidos.');
        const until = new Date(form.vigente_hasta); if (!Number.isFinite(until.getTime())) throw new Error('Vigencia no válida.');
        command = { p_ubicacion_id: locationId, p_base_revision: state.latest?.revision ?? 0, p_datos: { ...nums, verificacion_id: form.verificacion_id, vigente_hasta: until.toISOString(), nota: form.nota.trim() }, p_request_id: globalThis.crypto.randomUUID() };
        setPending(command);
      }
      attempted = true;
      await executeLocationCommand('ubicaciones_registrar_capacidad', command);
      setPending(null); setForm(empty); await load(); setMessage('Capacidad declarada registrada. No se creó reserva ni se modificó stock.');
    } catch (err) {
      if (err?.code === '40001') { setPending(null); await load(); setError('La capacidad cambió. Revisa la revisión actual antes de continuar.'); }
      else if (['22023','23505','42501','P0002','23502','23514','22P02'].includes(err?.code)) { setPending(null); setError(`Registro rechazado. ${err?.message || ''}`); }
      else setError(attempted ? `Resultado no confirmado. Reintenta el mismo registro mientras permanezcas aquí. ${err?.message || ''}` : (err?.message || 'No se pudo preparar la declaración.'));
    } finally { setSaving(false); }
  };
  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal';
  return <section className="mt-4 space-y-3 rounded-xl border border-blue-200 bg-white p-4"><h4 className="font-bold text-slate-900">Espacio libre declarado</h4><p className="text-xs text-slate-500">Rectángulo continuo declarado por un responsable con respaldo documental. Su vigencia es una fecha informada y puede quedar desactualizada inmediatamente. No constituye reserva, disponibilidad garantizada ni certificación estructural.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}{loading && <p className="text-sm text-slate-500">Consultando…</p>}
    {state && !loading && <>{state.latest ? <p className="text-sm text-slate-700">Última declaración: {state.latest.largo_libre_cm} × {state.latest.ancho_libre_cm} × {state.latest.alto_libre_cm} cm · {state.latest.vigencia_declarada ? 'dentro de la vigencia informada' : 'vigencia informada vencida'} · hasta {new Date(state.latest.vigente_hasta).toLocaleString('es-CL', { timeZone: 'America/Santiago' })} · revisión {state.latest.revision}. {state.latest.nota}</p> : <p className="text-sm text-slate-600">SIN DECLARACIÓN VISIBLE.</p>}
      {readOnly ? <p className="text-sm text-violet-800">Posición especial o inactiva: configuración disponible solo mediante su flujo autorizado.</p> : <form onSubmit={save} className="space-y-3"><fieldset disabled={saving || Boolean(pending)} className="grid gap-3 sm:grid-cols-2 disabled:opacity-60"><label className="text-xs font-bold sm:col-span-2">Verificación completa declarada sin diferencias<select value={form.verificacion_id} required onChange={(event) => setForm({ ...form, verificacion_id: event.target.value })} className={input}><option value="">Seleccionar</option>{state.checks.map((row) => <option key={row.id} value={row.id}>{new Date(row.creado_en).toLocaleString('es-CL')} · {row.declaracion.slice(0, 70)}</option>)}</select></label>{sizes.map(([field, label], index) => <label key={field} className="text-xs font-bold">{label}<input type="number" min="0.01" step="0.01" max="1000000" required={index < 3} value={form[field]} onChange={(event) => setForm({ ...form, [field]: event.target.value })} className={input} /></label>)}<label className="text-xs font-bold">Vigente hasta (hora local del dispositivo)<input type="datetime-local" required value={form.vigente_hasta} onChange={(event) => setForm({ ...form, vigente_hasta: event.target.value })} className={input} /></label><label className="text-xs font-bold sm:col-span-2">Condiciones y observaciones<textarea required maxLength={2000} value={form.nota} onChange={(event) => setForm({ ...form, nota: event.target.value })} className={input} /></label></fieldset>{pending && <p className="rounded bg-amber-50 p-3 text-xs text-amber-900">Resultado no confirmado. Reintenta con el mismo identificador mientras mantengas esta vista.</p>}<button disabled={saving || loading || !state.checks.length} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{pending ? 'Reintentar registro' : 'Registrar declaración de espacio'}</button>{!state.checks.length && <p className="text-xs text-slate-500">Se requiere una verificación completa declarada sin diferencias de esta ubicación.</p>}</form>}
    </>}{!state && !loading && <button type="button" onClick={load} className="text-sm font-bold text-orange-700">Reintentar consulta</button>}
  </section>;
}
