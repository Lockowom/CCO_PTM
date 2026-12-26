import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '../../supabase';
import { rendicionesAdmin } from '../../services/rendicionesService';
import { publicUrl } from '../../lib/publicUrl';

const money = (value) => `$ ${Number(value || 0).toLocaleString('es-CL')}`;

export default function TicketRendiciones({
  ticketId,
  ticketNumero,
  tecnicoNombre,
  canManage,
  canRead
}) {
  const qc = useQueryClient();
  const [seleccion, setSeleccion] = useState('');
  const [vinculando, setVinculando] = useState(false);
  const [desvinculandoId, setDesvinculandoId] = useState('');
  const [formulario, setFormulario] = useState(false);

  const query = useQuery({
    queryKey: ['pv_rendiciones', ticketId],
    enabled: !!ticketId && canRead,
    queryFn: async () => {
      const [vinculadasRes, dashboard] = await Promise.all([
        supabase.rpc('pv_rendiciones_ticket', { p_ticket_id: ticketId }),
        rendicionesAdmin.dashboard(200)
      ]);
      if (vinculadasRes.error) throw vinculadasRes.error;
      return {
        vinculadas: Array.isArray(vinculadasRes.data) ? vinculadasRes.data : [],
        rendiciones: dashboard?.rendiciones || []
      };
    }
  });

  const vincularId = useCallback(
    async (rendicionId, { silent = false } = {}) => {
      if (!rendicionId || !ticketId) return;
      setVinculando(true);
      try {
        const { error } = await supabase
          .from('postventa_rendicion_vinculos')
          .insert({ ticket_id: ticketId, rendicion_id: rendicionId });
        if (error && error.code !== '23505') throw error;
        setSeleccion('');
        await qc.invalidateQueries({ queryKey: ['pv_rendiciones', ticketId] });
        if (!silent) toast.success('Rendición vinculada al ticket');
      } catch (error) {
        toast.error(error.message || 'No se pudo vincular la rendición');
      } finally {
        setVinculando(false);
      }
    },
    [qc, ticketId]
  );

  const desvincular = async (rendicionId) => {
    if (!rendicionId || !ticketId) return;
    setDesvinculandoId(rendicionId);
    try {
      const { error } = await supabase
        .from('postventa_rendicion_vinculos')
        .delete()
        .eq('ticket_id', ticketId)
        .eq('rendicion_id', rendicionId);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['pv_rendiciones', ticketId] });
      toast.success('Rendición desvinculada del ticket');
    } catch (error) {
      toast.error(error.message || 'No se pudo desvincular la rendición');
    } finally {
      setDesvinculandoId('');
    }
  };

  // Auto-vínculo cuando el usuario envía una rendición desde el formulario embebido del ticket
  useEffect(() => {
    if (!formulario || !canManage) return;
    const onMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (data?.type !== 'CCO_RENDICION_CREADA' || !data.rendicion_id) return;
      vincularId(data.rendicion_id, { silent: true }).then(() => {
        toast.success(
          `Rendición ${data.folio || ''} creada y vinculada automáticamente a este ticket`
        );
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [formulario, canManage, vincularId]);

  const vinculadasList = query.data?.vinculadas || [];
  const vinculadasIds = useMemo(() => new Set(vinculadasList.map((v) => v.id)), [vinculadasList]);
  const rendiciones = query.data?.rendiciones || [];
  const totalRendido = useMemo(
    () => vinculadasList.reduce((acc, r) => acc + Number(r.total || 0), 0),
    [vinculadasList]
  );

  const iframeSrc = useMemo(() => {
    const params = new URLSearchParams();
    if (tecnicoNombre) params.set('tecnico', tecnicoNombre);
    if (ticketNumero) params.set('ticket', ticketNumero);
    const qs = params.toString();
    return `${publicUrl('/rendiciones')}${qs ? `?${qs}` : ''}`;
  }, [tecnicoNombre, ticketNumero]);

  return (
    <section aria-label="Rendiciones del ticket" className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-black text-slate-800">Rendiciones del ticket</h4>
            {canRead && vinculadasList.length > 0 && (
              <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-bold text-orange-800">
                {vinculadasList.length} rendición(es) · Total {money(totalRendido)}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Registra una rendición aquí (se vincula sola al ticket) o asóciala desde la APK seleccionando este ticket.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setFormulario((v) => !v)}
            className="rounded-lg border border-orange-300 bg-white px-3 py-2 text-xs font-bold text-orange-700 hover:bg-orange-50"
          >
            {formulario ? 'Cerrar formulario' : '+ Registrar rendición'}
          </button>
        )}
      </div>

      {formulario && (
        <iframe
          title="Formulario de rendición"
          src={iframeSrc}
          className="mt-3 h-[70vh] min-h-96 w-full rounded-xl border border-slate-200 bg-white"
        />
      )}

      {!canRead && (
        <p className="mt-2 text-xs text-slate-500">
          Para consultar y vincular la rendición se requiere acceso al módulo Rendiciones.
        </p>
      )}
      {canRead && query.isLoading && <p className="mt-2 text-xs text-slate-500">Cargando rendiciones…</p>}
      {canRead && query.isError && (
        <p role="alert" className="mt-2 text-xs text-rose-700">
          No se pudieron cargar las rendiciones o sus vínculos. Revisa tus permisos y la disponibilidad del servicio.
        </p>
      )}

      {canRead && !query.isLoading && !query.isError && (
        <>
          {vinculadasList.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {vinculadasList.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-slate-900">{item.folio}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          item.cabecera_completa
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {item.estado}
                      </span>
                      <span className="font-bold text-slate-800">{money(item.total)}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {item.solicitante_tecnico_nombre || 'Sin técnico'} ·{' '}
                      {new Date(`${item.fecha_rendicion}T12:00:00`).toLocaleDateString('es-CL')} ·{' '}
                      {item.items} gasto(s) · {item.fotos} foto(s)
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => desvincular(item.id)}
                      disabled={desvinculandoId === item.id}
                      className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-500 hover:border-rose-300 hover:text-rose-700 disabled:opacity-40"
                    >
                      {desvinculandoId === item.id ? 'Quitando…' : 'Desvincular'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No hay rendiciones vinculadas a este ticket.</p>
          )}

          {canManage && (
            <div className="mt-3 flex flex-wrap gap-2">
              <select
                aria-label="Rendición para vincular"
                value={seleccion}
                onChange={(e) => setSeleccion(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
              >
                <option value="">Vincular una rendición ya creada…</option>
                {rendiciones
                  .filter((r) => !vinculadasIds.has(r.id))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.folio} · {r.solicitante_tecnico_nombre || 'Sin técnico'} · {money(r.total)}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={() => vincularId(seleccion)}
                disabled={!seleccion || vinculando}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
              >
                {vinculando ? 'Vinculando…' : 'Vincular'}
              </button>
              <button
                type="button"
                onClick={() => query.refetch()}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700"
              >
                Actualizar
              </button>
            </div>
          )}

          <a
            className="mt-3 inline-block text-xs font-bold text-blue-700 underline"
            href="/gestion/rendiciones"
          >
            Abrir módulo Rendiciones
          </a>
        </>
      )}
    </section>
  );
}
