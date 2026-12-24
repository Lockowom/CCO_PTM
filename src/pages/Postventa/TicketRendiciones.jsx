import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '../../supabase';
import { rendicionesAdmin } from '../../services/rendicionesService';
import { publicUrl } from '../../lib/publicUrl';

export default function TicketRendiciones({ ticketId, canManage, canRead }) {
  const qc = useQueryClient();
  const [seleccion, setSeleccion] = useState('');
  const [vinculando, setVinculando] = useState(false);
  const [formulario, setFormulario] = useState(false);
  const query = useQuery({
    queryKey: ['pv_rendiciones', ticketId], enabled: !!ticketId && canRead,
    queryFn: async () => {
      const [{ data, error }, dashboard] = await Promise.all([
        supabase.from('postventa_rendicion_vinculos').select('rendicion_id,creado_en').eq('ticket_id', ticketId),
        rendicionesAdmin.dashboard(500)
      ]);
      if (error) throw error;
      return { vinculos: data || [], rendiciones: dashboard?.rendiciones || [] };
    }
  });
  const vincular = async () => {
    if (!seleccion) return;
    setVinculando(true);
    try {
      const { error } = await supabase.from('postventa_rendicion_vinculos').insert({ ticket_id: ticketId, rendicion_id: seleccion });
      if (error) throw error;
      setSeleccion(''); await qc.invalidateQueries({ queryKey: ['pv_rendiciones', ticketId] }); toast.success('Rendición vinculada al ticket');
    } catch (error) { toast.error(error.message || 'No se pudo vincular la rendición'); }
    finally { setVinculando(false); }
  };
  const vinculadas = new Set((query.data?.vinculos || []).map((v) => v.rendicion_id));
  const rendiciones = query.data?.rendiciones || [];
  return <section aria-label="Rendiciones del ticket" className="rounded-xl border border-slate-200 bg-slate-50 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-black text-slate-800">Rendiciones</h4><p className="text-xs text-slate-500">Registra los gastos con el formulario de Rendiciones y luego vincula la rendición creada.</p></div>
      {canManage && <button type="button" onClick={() => setFormulario((v) => !v)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold">{formulario ? 'Cerrar formulario' : 'Registrar rendición'}</button>}</div>
    {formulario && <iframe title="Formulario de rendición" src={publicUrl('/rendiciones')} className="mt-3 h-[70vh] min-h-96 w-full rounded-xl border border-slate-200 bg-white" />}
    {!canRead && <p className="mt-2 text-xs text-slate-500">Para consultar y vincular la rendición se requiere acceso al módulo Rendiciones.</p>}
    {canRead && query.isLoading && <p className="mt-2 text-xs text-slate-500">Cargando rendiciones…</p>}
    {canRead && query.isError && <p role="alert" className="mt-2 text-xs text-rose-700">No se pudieron cargar las rendiciones o sus vínculos. Revisa tus permisos y la disponibilidad del servicio.</p>}
    {canRead && !query.isLoading && !query.isError && <>
      <ul className="mt-2 space-y-1 text-xs text-slate-700">{(query.data?.vinculos || []).map((v) => { const item = rendiciones.find((r) => r.id === v.rendicion_id); return <li key={v.rendicion_id}>{item ? `${item.folio} · ${item.solicitante_tecnico_nombre || 'Sin técnico'} · ${item.estado}` : 'Rendición vinculada fuera de las 500 más recientes'}</li>; })}</ul>
      {!vinculadas.size && <p className="mt-2 text-xs text-slate-500">No hay rendiciones vinculadas.</p>}
      {canManage && <div className="mt-3 flex flex-wrap gap-2"><select aria-label="Rendición para vincular" value={seleccion} onChange={(e) => setSeleccion(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"><option value="">Selecciona una rendición reciente</option>{rendiciones.filter((r) => !vinculadas.has(r.id)).map((r) => <option key={r.id} value={r.id}>{r.folio} · {r.solicitante_tecnico_nombre || 'Sin técnico'}</option>)}</select><button type="button" onClick={vincular} disabled={!seleccion || vinculando} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">{vinculando ? 'Vinculando…' : 'Vincular'}</button><button type="button" onClick={() => query.refetch()} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold">Actualizar lista</button></div>}
      <a className="mt-3 inline-block text-xs font-bold text-blue-700 underline" href="/admin/rendiciones">Abrir módulo Rendiciones</a>
    </>}
  </section>;
}
