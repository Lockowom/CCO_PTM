import { useState, useMemo } from 'react';
import { toast } from 'sonner';
import {
  Inbox,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Package,
  RefreshCw,
  PlayCircle,
  GitBranch,
  Search,
  LayoutGrid,
  Table2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  useAccionesCalidad,
  useAreasCalidad,
  useResolverAccion,
  TIPOS_ACCION,
  ESTADO_ACCION_META
} from '../../services/calidadService';
import useRealtimeTable from '../../hooks/useRealtimeTable';
import TrazabilidadModal from './TrazabilidadModal';
import AccionIntegracion from './AccionIntegracion';
import './qualityPremium.css';

const TIPO_LABEL = Object.fromEntries(TIPOS_ACCION.map((t) => [t.id, t.label]));

const MiBandeja = () => {
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.rol === 'ADMIN' || user?.es_admin_delegado;
  const canQuality = hasPermission('manage_quality') || hasPermission('manage_monitoreo');
  const { data: acciones = [], isLoading, refetch, isFetching } = useAccionesCalidad();
  const { data: areas = [] } = useAreasCalidad();
  const resolver = useResolverAccion();
  useRealtimeTable('tms_calidad_acciones', ['calidad_acciones'], { debounceMs: 400 });

  const [verTodas, setVerTodas] = useState(false); // admin/calidad: ver todas las áreas
  const [soloPend, setSoloPend] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [vista, setVista] = useState('tabla'); // tabla | tarjetas
  const [resolviendo, setResolviendo] = useState(null);
  const [texto, setTexto] = useState('');
  const [traza, setTraza] = useState(null);

  const areaByCode = useMemo(() => Object.fromEntries(areas.map((a) => [a.codigo, a])), [areas]);
  const misAreas = useMemo(
    () =>
      new Set(
        areas
          .filter((a) => Array.isArray(a.roles) && a.roles.includes(user?.rol))
          .map((a) => a.codigo)
      ),
    [areas, user?.rol]
  );
  const puedeVerTodo = isAdmin || canQuality;
  const puedeResolver = (a) => isAdmin || misAreas.has(a.area_responsable);

  const efectivoTodas = (verTodas && puedeVerTodo) || (puedeVerTodo && misAreas.size === 0);
  const lista = useMemo(() => {
    const q = busqueda.trim().toLocaleLowerCase('es-CL');
    return acciones.filter((a) => {
      if (!efectivoTodas && !misAreas.has(a.area_responsable)) return false;
      if (soloPend && !(a.estado === 'PENDIENTE' || a.estado === 'EN_PROCESO')) return false;
      if (!q) return true;
      const areaLabel = areaByCode[a.area_responsable]?.label || a.area_responsable;
      return [
        a.folio,
        a.codigo_producto,
        a.producto,
        a.partida,
        a.ubicacion,
        a.descripcion,
        areaLabel,
        TIPO_LABEL[a.tipo_accion] || a.tipo_accion
      ].some((v) =>
        String(v || '')
          .toLocaleLowerCase('es-CL')
          .includes(q)
      );
    });
  }, [acciones, efectivoTodas, misAreas, soloPend, busqueda, areaByCode]);

  const pendientesMias = acciones.filter(
    (a) =>
      (a.estado === 'PENDIENTE' || a.estado === 'EN_PROCESO') &&
      (efectivoTodas || misAreas.has(a.area_responsable))
  ).length;

  const nombreAreas =
    areas
      .filter((a) => misAreas.has(a.codigo))
      .map((a) => a.label)
      .join(', ') || (puedeVerTodo ? 'Calidad / Supervisión' : 'Sin área asignada');

  const marcarEnProceso = async (a) => {
    try {
      await resolver.mutateAsync({ accionId: a.id, resolucion: '', estado: 'EN_PROCESO' });
      toast.success('Marcada en proceso');
    } catch (e) {
      toast.error(e.message);
    }
  };
  const cerrar = async (a) => {
    if (!texto.trim()) {
      toast.error('Escribe qué se hizo para cerrar');
      return;
    }
    try {
      await resolver.mutateAsync({ accionId: a.id, resolucion: texto.trim(), estado: 'RESUELTA' });
      toast.success('Tarea resuelta');
      setResolviendo(null);
      setTexto('');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const accionEnCierre = resolviendo ? acciones.find((x) => x.id === resolviendo) : null;

  return (
    <div className="h-full bg-slate-50/80 p-3 sm:p-6 min-h-screen">
      {/* Hero Premium */}
      <div className="q-fade-up bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950 rounded-2xl sm:rounded-3xl border border-slate-800 shadow-xl shadow-slate-950/15 p-5 sm:p-6 mb-5 flex flex-wrap items-center justify-between gap-4 relative overflow-hidden text-white">
        <div className="q-hero-bar-sky absolute top-0 left-0 w-full h-1.5" />
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 bg-sky-500/15 border border-sky-400/30 rounded-2xl flex items-center justify-center text-sky-300">
            <Inbox size={28} strokeWidth={2.3} />
          </div>
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <span className="q-pulse-dot" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-sky-300">
                Bandeja Operativa · Calidad
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Mi <span className="text-sky-400">Bandeja</span>
            </h1>
            <p className="text-slate-300 font-medium text-xs sm:text-sm">
              {nombreAreas} · <strong className="text-white">{pendientesMias}</strong> pendiente(s)
            </p>
          </div>
        </div>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="px-4 py-2.5 rounded-xl border border-white/15 bg-white/10 text-white text-xs font-black flex items-center gap-2 hover:bg-white/15 transition-all"
        >
          <RefreshCw size={15} className={isFetching ? 'animate-spin' : ''} /> Actualizar
        </button>
      </div>

      {/* Buscador, filtros y vista */}
      <div className="q-fade-up rounded-2xl border border-slate-200 bg-white p-4 shadow-sm mb-5 space-y-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <label className="relative flex-1 block">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por folio (ACC-…), SKU, producto, lote o descripción…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm font-medium outline-none transition focus:border-sky-400 focus:bg-white focus:ring-4 focus:ring-sky-100"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setSoloPend(true)}
              className={`px-3 py-2 rounded-xl text-xs font-black border transition-colors ${soloPend ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
            >
              Pendientes
            </button>
            <button
              onClick={() => setSoloPend(false)}
              className={`px-3 py-2 rounded-xl text-xs font-black border transition-colors ${!soloPend ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
            >
              Todas
            </button>
            {puedeVerTodo && (
              <label className="ml-1 flex items-center gap-2 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={verTodas}
                  onChange={(e) => setVerTodas(e.target.checked)}
                />
                Todas las áreas
              </label>
            )}
            <div className="q-view-toggle" role="group" aria-label="Cambiar vista">
              <button
                type="button"
                onClick={() => setVista('tabla')}
                className={
                  vista === 'tabla'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }
              >
                <Table2 size={14} /> Tabla
              </button>
              <button
                type="button"
                onClick={() => setVista('tarjetas')}
                className={
                  vista === 'tarjetas'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }
              >
                <LayoutGrid size={14} /> Tarjetas
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Cierre rápido en línea para vista tabla */}
      {vista === 'tabla' && accionEnCierre && (
        <div className="q-fade-up mb-4 rounded-2xl border-2 border-sky-300 bg-white p-4 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <span className="q-folio-chip">{accionEnCierre.folio}</span>
              <span className="text-sm font-black text-slate-900">
                Cerrar tarea · {accionEnCierre.codigo_producto}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setResolviendo(null);
                setTexto('');
              }}
              className="text-xs font-bold text-slate-400 hover:text-slate-600"
            >
              Cancelar
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              autoFocus
              placeholder="¿Qué se hizo? (acuse de la tarea)"
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
            />
            <button
              type="button"
              onClick={() => cerrar(accionEnCierre)}
              disabled={resolver.isPending}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center justify-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 size={15} /> Confirmar cierre
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="animate-spin text-sky-500" size={36} />
        </div>
      ) : lista.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center rounded-2xl border border-dashed border-slate-200 bg-white">
          <Inbox size={44} className="text-slate-200 mb-4" />
          <h3 className="text-base font-bold text-slate-500">Bandeja al día</h3>
          <p className="text-xs text-slate-400 mt-1">
            No tienes tareas {soloPend ? 'pendientes' : ''} que coincidan con tu búsqueda.
          </p>
        </div>
      ) : vista === 'tabla' ? (
        <div className="q-fade-up overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Folio</th>
                <th className="py-3 px-3">SKU / Producto</th>
                <th className="py-3 px-3">Tipo</th>
                <th className="py-3 px-3">Área</th>
                <th className="py-3 px-3">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {lista.map((a) => {
                const meta = ESTADO_ACCION_META[a.estado] || {};
                const abierta = a.estado === 'PENDIENTE' || a.estado === 'EN_PROCESO';
                const area = areaByCode[a.area_responsable];
                return (
                  <tr key={a.id} className="q-table-row">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="q-folio-chip">{a.folio || '—'}</span>
                        {a.prioridad === 'URGENTE' && abierta && (
                          <span title="Urgente" className="p-1 rounded-md bg-rose-100 text-rose-700">
                            <AlertTriangle size={12} />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 max-w-[260px]">
                      <p className="font-black text-slate-900 truncate">
                        {a.codigo_producto || '—'}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {a.producto || a.descripcion || '—'}
                      </p>
                      <AccionIntegracion accion={a} puedeActuar={puedeResolver(a)} />
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-indigo-50 text-indigo-700 border-indigo-200">
                        {TIPO_LABEL[a.tipo_accion] || a.tipo_accion}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-teal-50 text-teal-700 border-teal-200">
                        {area?.label || a.area_responsable}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full border ${meta.cls}`}
                      >
                        {meta.label || a.estado}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setTraza(a)}
                          title="Trazabilidad"
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                        >
                          <GitBranch size={13} />
                        </button>
                        {abierta && puedeResolver(a) && (
                          <>
                            {a.estado === 'PENDIENTE' && (
                              <button
                                type="button"
                                onClick={() => marcarEnProceso(a)}
                                disabled={resolver.isPending}
                                className="px-2 py-1.5 rounded-lg border border-sky-200 bg-sky-50 text-sky-700 font-black hover:bg-sky-100"
                              >
                                Proceso
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setResolviendo(a.id);
                                setTexto('');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-black hover:bg-emerald-700"
                            >
                              Resolver
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="q-stagger grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {lista.map((a) => {
            const meta = ESTADO_ACCION_META[a.estado] || {};
            const abierta = a.estado === 'PENDIENTE' || a.estado === 'EN_PROCESO';
            const area = areaByCode[a.area_responsable];
            const editando = resolviendo === a.id;
            return (
              <div
                key={a.id}
                className={`q-card-premium bg-white rounded-2xl border p-5 flex flex-col ${abierta ? 'border-amber-200' : 'border-slate-200'}`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="q-folio-chip">{a.folio || '—'}</span>
                  <div className="flex items-center gap-1.5">
                    {a.prioridad === 'URGENTE' && abierta && (
                      <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md border bg-rose-100 text-rose-700 border-rose-200 flex items-center gap-1">
                        <AlertTriangle size={11} /> Urgente
                      </span>
                    )}
                    <span
                      className={`text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full border ${meta.cls}`}
                    >
                      {meta.label || a.estado}
                    </span>
                  </div>
                </div>

                <p className="font-black text-slate-900 text-sm flex items-center gap-1.5">
                  <Package size={14} className="text-slate-400" />
                  {a.codigo_producto || '—'}
                </p>
                <p className="text-xs text-slate-500 truncate">{a.producto || ''}</p>

                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-indigo-50 text-indigo-700 border-indigo-200">
                    {TIPO_LABEL[a.tipo_accion] || a.tipo_accion}
                  </span>
                  {verTodas && puedeVerTodo && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-teal-50 text-teal-700 border-teal-200">
                      {area?.label || a.area_responsable}
                    </span>
                  )}
                  {a.bodega_destino && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-slate-100 text-slate-600 border-slate-200">
                      BD {a.bodega_destino}
                    </span>
                  )}
                  {a.dictamen && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-slate-100 text-slate-600 border-slate-200">
                      {a.dictamen}
                    </span>
                  )}
                </div>

                {a.descripcion && (
                  <p className="text-xs text-slate-600 mt-2 italic">“{a.descripcion}”</p>
                )}
                <AccionIntegracion accion={a} puedeActuar={puedeResolver(a)} />
                <p className="text-[11px] text-slate-400 mt-2">
                  {a.ubicacion ? `${a.ubicacion} · ` : ''}
                  {a.cantidad != null ? `${a.cantidad} u · ` : ''}
                  {a.creado_nombre ? `por ${a.creado_nombre}` : ''}
                </p>

                {a.estado === 'RESUELTA' && a.resolucion && (
                  <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-2.5 py-1.5 mt-2">
                    <b>Resuelta:</b> {a.resolucion}
                  </p>
                )}

                <div className="mt-3 pt-3 border-t border-slate-100">
                  {editando ? (
                    <div className="space-y-2">
                      <textarea
                        value={texto}
                        onChange={(e) => setTexto(e.target.value)}
                        rows={2}
                        autoFocus
                        placeholder="¿Qué se hizo? (acuse de la tarea)"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-sky-400 resize-none"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => cerrar(a)}
                          disabled={resolver.isPending}
                          className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 text-white font-black text-xs flex items-center justify-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 size={14} /> Confirmar cierre
                        </button>
                        <button
                          onClick={() => {
                            setResolviendo(null);
                            setTexto('');
                          }}
                          className="px-3 py-2 rounded-xl border border-slate-200 text-slate-500 font-black text-xs hover:bg-slate-50"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => setTraza(a)}
                        className="px-3 py-2 rounded-xl border border-slate-200 text-slate-600 font-black text-xs flex items-center gap-1.5 hover:bg-slate-50"
                      >
                        <GitBranch size={14} /> Trazabilidad
                      </button>
                      {abierta && puedeResolver(a) && (
                        <>
                          {a.estado === 'PENDIENTE' && (
                            <button
                              onClick={() => marcarEnProceso(a)}
                              disabled={resolver.isPending}
                              className="px-3 py-2 rounded-xl border border-slate-200 text-sky-700 font-black text-xs flex items-center gap-1.5 hover:bg-sky-50"
                            >
                              <PlayCircle size={14} /> En proceso
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setResolviendo(a.id);
                              setTexto('');
                            }}
                            className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 text-white font-black text-xs flex items-center justify-center gap-1.5 hover:bg-emerald-700"
                          >
                            <CheckCircle2 size={14} /> Resolver
                          </button>
                        </>
                      )}
                      {abierta && !puedeResolver(a) && (
                        <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                          <Clock size={13} /> {area?.label || a.area_responsable}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {traza && (
        <TrazabilidadModal
          codigo={traza.codigo_producto}
          partida={traza.partida}
          ubicacion={traza.ubicacion}
          producto={traza.producto}
          onClose={() => setTraza(null)}
        />
      )}
    </div>
  );
};

export default MiBandeja;
