import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { Link } from 'react-router-dom';
import { supabase } from '../../../supabase';

export default function LocationRuleSchedule() {
  const { user, canAccessRoute } = useAuth(); const [config, setConfig] = useState(null); const [runs, setRuns] = useState([]);
  const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ habilitado: false, periodicidad: 'DIARIA', max_dias: 0 }); const [confirm, setConfirm] = useState(false);
  const load = useCallback(async () => {
    const [settings, executions] = await Promise.all([
      supabase.from('wms_ubicacion_reglas_config').select('habilitado,periodicidad,max_dias,actualizado_en').eq('id', true).single(),
      supabase.from('wms_ubicacion_reglas_ejecuciones').select('id,inicio,fin,estado,resultado,error_sqlstate,error_mensaje').order('inicio', { ascending: false }).limit(15)
    ]);
    if (settings.error) throw settings.error;
    if (executions.error) throw executions.error;
    setConfig(settings.data); setForm({ habilitado: settings.data.habilitado, periodicidad: settings.data.periodicidad, max_dias: settings.data.max_dias }); setRuns(executions.data || []);
  }, []);
  useEffect(() => { load().catch((err) => setError(`No se pudo leer la programación. ${err?.message || ''}`)); }, [load]);
  const save = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      const days = Number(form.max_dias);
      if (!Number.isInteger(days) || days < 0 || days > 3650) throw new Error('El plazo debe estar entre 0 y 3650 días.');
      const { error: failure } = await supabase.rpc('ubicaciones_configurar_programacion', { p_habilitado: form.habilitado, p_periodicidad: form.periodicidad, p_max_dias: days });
      if (failure) throw failure;
      setConfirm(false); await load(); setMessage('Configuración registrada. La ejecución de reglas no cambia inventario.');
    } catch (err) { setError(err?.message || 'No se pudo cambiar la programación.'); }
    finally { setBusy(false); }
  };
  const canConfigure = user?.rol === 'ADMIN' || user?.es_admin_delegado;
  return <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">Programación de reglas</h3><p className="text-xs text-slate-600">La migración no activa el trabajo. El horario usa la zona horaria configurada en PostgreSQL, normalmente UTC. Cada ejecución registra su resultado; puede crear hasta 200 hallazgos y emitir eventos a las reglas de notificación activas. No mueve stock.</p>{canAccessRoute('/admin/eventos') && <p className="text-xs"><Link className="font-bold text-orange-700" to="/admin/eventos">Administrar reglas y destinatarios en Eventos</Link></p>}{error && <p role="alert" className="text-xs text-red-700">{error}</p>}{message && <p role="status" className="text-xs text-emerald-700">{message}</p>}{config && <><p className="text-sm">Estado: <strong>{config.habilitado ? 'HABILITADO' : 'DESHABILITADO'}</strong> · {config.periodicidad}</p>{canConfigure && <><div className="flex flex-wrap gap-3 text-xs"><label><input type="checkbox" checked={form.habilitado} onChange={(event) => { setConfirm(false); setForm({ ...form, habilitado: event.target.checked }); }} /> Habilitar ejecución</label><label>Frecuencia <select value={form.periodicidad} onChange={(event) => { setConfirm(false); setForm({ ...form, periodicidad: event.target.value }); }}><option>HORARIA</option><option>DIARIA</option><option>SEMANAL</option></select></label><label>Vigencia en días (0 desactiva verificaciones y ERP) <input type="number" min="0" max="3650" value={form.max_dias} onChange={(event) => { setConfirm(false); setForm({ ...form, max_dias: event.target.value }); }} className="w-20 rounded border p-1" /></label></div>{confirm ? <div className="space-x-2"><span className="text-xs text-amber-800">Confirma la programación y las suscripciones de notificaciones antes de habilitar.</span><button type="button" disabled={busy} onClick={save} className="rounded bg-orange-700 px-3 py-2 text-xs font-bold text-white">Confirmar</button><button type="button" onClick={() => setConfirm(false)} className="rounded border px-3 py-2 text-xs">Cancelar</button></div> : <button type="button" onClick={() => setConfirm(true)} className="rounded border px-3 py-2 text-xs font-bold">Guardar configuración</button>}</>}<details><summary className="cursor-pointer text-xs font-bold">Últimas 15 ejecuciones programadas</summary>{!runs.length && <p className="text-xs text-slate-500">Sin ejecuciones registradas.</p>}{runs.map((run) => <p key={run.id} className="mt-1 text-xs text-slate-600">{new Date(run.inicio).toLocaleString('es-CL')} · {run.estado} · {run.resultado ? `${run.resultado.creados} creados${run.resultado.limite_alcanzado ? ' · quedan candidatos' : ''}` : run.error_mensaje || 'Sin resultado'}{run.error_sqlstate ? ` · ${run.error_sqlstate}` : ''}</p>)}</details></>}</section>;
}
