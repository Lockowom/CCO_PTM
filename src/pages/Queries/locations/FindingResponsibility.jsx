import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../supabase';
import { executeLocationCommand } from './locationCommandQueue';

export default function FindingResponsibility({ findingId }) {
  const [users, setUsers] = useState([]); const [history, setHistory] = useState(null);
  const [responsible, setResponsible] = useState(''); const [reason, setReason] = useState('');
  const [pending, setPending] = useState(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    const [people, assignments] = await Promise.all([
      supabase.from('tms_usuarios').select('auth_uid,nombre').eq('activo', true).not('auth_uid', 'is', null).order('nombre').limit(1000),
      supabase.from('wms_ubicacion_hallazgo_responsables').select('id,responsable_uid,actor_uid,motivo,creado_en').eq('hallazgo_id', findingId).order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(25)
    ]);
    if (people.error) throw people.error;
    if (assignments.error) throw assignments.error;
    setUsers(people.data || []); setHistory(assignments.data || []);
  }, [findingId]);
  useEffect(() => { setHistory(null); load().catch((err) => setError(`No se pudo cargar la asignación. ${err?.message || ''}`)); }, [load]);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      let command = pending;
      if (!command) {
        if (!responsible || !reason.trim() || !globalThis.crypto?.randomUUID) throw new Error('Selecciona un responsable y escribe el motivo.');
        command = { p_hallazgo_id: findingId, p_base_id: history?.[0]?.id || null, p_responsable_uid: responsible, p_motivo: reason.trim(), p_request_id: globalThis.crypto.randomUUID() }; setPending(command);
      }
      await executeLocationCommand('ubicaciones_asignar_hallazgo', command);
      setPending(null); setReason(''); await load(); setMessage('Responsable registrado con historial.');
    } catch (err) {
      if (['40001','22023','42501','P0002'].includes(err?.code)) { setPending(null); if (err.code === '40001') await load(); }
      setError(`${err?.message || 'Resultado no confirmado.'} Revisa la asignación o la cola de sincronización.`);
    } finally { setBusy(false); }
  };
  const name = (uid) => users.find((user) => user.auth_uid === uid)?.nombre || uid;
  return <section className="space-y-2 rounded-lg bg-slate-50 p-3"><h4 className="font-bold">Responsable del hallazgo</h4><p className="text-xs text-slate-600">La asignación documenta seguimiento; no concede permisos ni modifica el estado del hallazgo. Se muestran hasta 1000 usuarios activos y 25 asignaciones recientes.</p>{error && <p role="alert" className="text-xs text-red-700">{error}</p>}{message && <p role="status" className="text-xs text-emerald-700">{message}</p>}{history && <><p className="text-sm">Actual: <strong>{history[0] ? name(history[0].responsable_uid) : 'Sin asignar'}</strong></p><form onSubmit={submit} className="space-y-2"><fieldset disabled={busy || Boolean(pending)} className="space-y-2"><label className="block text-xs font-bold">Responsable<select required value={responsible} onChange={(event) => setResponsible(event.target.value)} className="mt-1 w-full rounded border p-2"><option value="">Seleccionar</option>{users.map((user) => <option key={user.auth_uid} value={user.auth_uid}>{user.nombre}</option>)}</select></label><label className="block text-xs font-bold">Motivo<input required maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 w-full rounded border p-2" /></label></fieldset><button disabled={busy} className="rounded bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{pending ? 'Reintentar misma asignación' : 'Asignar responsable'}</button></form><details><summary className="cursor-pointer text-xs font-bold">Historial de asignaciones</summary>{history.map((row) => <p key={row.id} className="mt-1 text-xs text-slate-600">{name(row.responsable_uid)} · {row.motivo} · {new Date(row.creado_en).toLocaleString('es-CL')} · Autor: {name(row.actor_uid)}</p>)}</details></>}</section>;
}
