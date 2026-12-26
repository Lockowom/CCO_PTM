import { useState, useMemo } from 'react';
import { toast } from 'sonner';
import {
  ListChecks,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Ban,
  Clock,
  Package,
  RefreshCw,
  Search,
  PlayCircle,
  GitBranch,
  LayoutGrid,
  Table2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  useAccionesCalidad,
  useAreasCalidad,
  useResolverAccion,
  useAnularAccion,
  TIPOS_ACCION,
  ESTADO_ACCION_META
} from '../../services/calidadService';
import useRealtimeTable from '../../hooks/useRealtimeTable';
import TrazabilidadModal from './TrazabilidadModal';
import AccionIntegracion from './AccionIntegracion';
import './qualityPremium.css';

const TIPO_LABEL = Object.fromEntries(TIPOS_ACCION.map((t) => [t.id, t.label]));

const DICTAMEN_CLS = {
  BAJA: 'bg-rose-100 text-rose-700 border-rose-200',
  RECHAZAR: 'bg-rose-100 text-rose-700 border-rose-200',
  CUARENTENA: 'bg-orange-100 text-orange-700 border-orange-200',
  REPROCESO: 'bg-amber-100 text-amber-700 border-amber-200',
  LIBERAR: 'bg-emerald-100 text-emerald-700 border-emerald-200'
};

const AccionesCalidad = () => {
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.rol === 'ADMIN' || user?.es_admin_delegado;
  const canManageQuality = hasPermission('manage_quality');
  const { data: acciones = [], isLoading, refetch, isFetching } = useAccionesCalidad();
  const { data: areas = [] } = useAreasCalidad();
  const resolver = useResolverAccion();
  const anular = useAnularAccion();
  useRealtimeTable('tms_calidad_acciones', ['calidad_acciones'], { debounceMs: 400 });

  const [filtro, setFiltro] = useState('pendientes'); // pendientes | mi_area | todas
  const [busqueda, setBusqueda] = useState('');
  const [areaFiltro, setAreaFiltro] = useState('TODAS');
  const [prioridadFiltro, setPrioridadFiltro] = useState('TODAS');
  const [vista, setVista] = useState('tabla'); // tabla | tarjetas
  const [resolviendo, setResolviendo] = useState(null); // id en edición
  const [texto, setTexto] = useState('');
  const [traza, setTraza] = useState(null); // acción cuya trazabilidad se ve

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
  const puedeResolver = (a) => isAdmin || misAreas.has(a.area_responsable);

  const lista = useMemo(() => {
    const q = busqueda.trim().toLocaleLowerCase('es-CL');
    return acciones.filter((a) => {
      if (filtro === 'pendientes' && !(a.estado === 'PENDIENTE' || a.estado === 'EN_PROCESO'))
        return false;
      if (filtro === 'mi_area' && !misAreas.has(a.area_responsable)) return false;
      if (areaFiltro !== 'TODAS' && a.area_responsable !== areaFiltro) return false;
      if (prioridadFiltro !== 'TODAS' && a.prioridad !== prioridadFiltro) return false;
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
        TIPO_LABEL[a.tipo_accion] || a.tipo_accion,
        a.dictamen
      ].some((v) =>
        String(v || '')
          .toLocaleLowerCase('es-CL')
          .includes(q)
      );
    });
  }, [acciones, filtro, misAreas, areaFiltro, prioridadFiltro, busqueda, areaByCode]);

  const kpis = useMemo(() => {
    let pend = 0;
    let proceso = 0;
    let resueltas = 0;
    let urgentes = 0;
    for (const a of acciones) {
      if (a.estado === 'PENDIENTE') pend += 1;
      if (a.estado === 'EN_PROCESO') proceso += 1;
      if (a.estado === 'RESUELTA') resueltas += 1;
      if (a.prioridad === 'URGENTE' && (a.estado === 'PENDIENTE' || a.estado === 'EN_PROCESO'))
        urgentes += 1;
    }
    return { pend, proceso, resueltas, urgentes };
  }, [acciones]);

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
      toast.success('Acción resuelta');
      setResolviendo(null);
      setTexto('');
    } catch (e) {
      toast.error(e.message);
    }
  };
  const anularAccion = async (a) => {
    if (!confirm(`¿Anular la acción ${a.folio}?`)) return;
    try {
      await anular.mutateAsync(a.id);
      toast.success('Acción anulada');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const FILTROS = [
    { id: 'pendientes', label: `Pendientes (${kpis.pend + kpis.proceso})` },
    { id: 'mi_area', label: 'Mi área' },
    { id: 'todas', label: `Todas (${acciones.length})` }
  ];

  const accionEnCierre = resolviendo ? acciones.find((x) => x.id === resolviendo) : null;

  return (
    <div className="h-full bg-slate-50/80 p-3 sm:p-6 min-h-screen">
      {/* Hero Premium */}
      <div className="q-fade-up bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 rounded-2xl sm:rounded-3xl border border-slate-800 shadow-xl shadow-slate-950/15 p-5 sm:p-6 mb-5 flex flex-wrap items-center justify-between gap-4 relative overflow-hidden text-white">
        <div className="q-hero-bar absolute top-0 left-0 w-full h-1.5" />
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 bg-emerald-500/15 border border-emerald-400/30 rounded-2xl flex items-center justify-center text-emerald-300">
            <ListChecks size={28} strokeWidth={2.4} />
          </div>
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <span className="q-pulse-dot" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-300">
                Seguimiento Foliado · ACC
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Acciones de <span className="text-emerald-400">Calidad</span>
            </h1>
            <p className="text-slate-300 font-medium text-xs sm:text-sm">
              Acciones recomendadas por Calidad asignadas a cada área operativa
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="grid grid-cols-4 gap-2">
            {[
              ['Pend.', kpis.pend, 'text-amber-300'],
              ['Proceso', kpis.proceso, 'text-sky-300'],
              ['Urgentes', kpis.urgentes, 'text-rose-300'],
              ['Resueltas', kpis.resueltas, 'text-emerald-300']
            ].map(([label, val, cls]) => (
              <div
                key={label}
                className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-center min-w-16"
              >
                <strong className={`block text-lg font-black tabular-nums ${cls}`}>{val}</strong>
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                  {label}
                </span>
              </div>
            ))}
          </div>
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="px-3.5 py-2.5 rounded-xl border border-white/15 bg-white/10 text-white text-xs font-black flex items-center gap-1.5 hover:bg-white/15 transition-all"
          >
            <RefreshCw size={15} className={isFetching ? 'animate-spin' : ''} /> Actualizar
          </button>
        </div>
      </div>

      {/* Barra de búsqueda, filtros y vista */}
      <div className="q-fade-up rounded-2xl border border-slate-200 bg-white p-4 shadow-sm mb-5 space-y-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <label className="relative flex-1 block">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por folio (ACC-…), SKU, producto, lote, área o descripción…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm font-medium outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-4 focus:ring-emerald-100"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por área"
              value={areaFiltro}
              onChange={(e) => setAreaFiltro(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:border-emerald-400 focus:bg-white"
            >
              <option value="TODAS">Todas las áreas</option>
              {areas.map((ar) => (
                <option key={ar.codigo} value={ar.codigo}>
                  {ar.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar por prioridad"
              value={prioridadFiltro}
              onChange={(e) => setPrioridadFiltro(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:border-emerald-400 focus:bg-white"
            >
              <option value="TODAS">Todas las prioridades</option>
              <option value="URGENTE">Urgente</option>
              <option value="ALTA">Alta</option>
              <option value="NORMAL">Normal</option>
            </select>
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTROS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFiltro(f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black border transition-colors ${
                  filtro === f.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-bold text-slate-400 tabular-nums">
            Mostrando {lista.length} de {acciones.length} acciones
          </span>
        </div>
      </div>

      {/* Modal rápido de resolución cuando se cierra desde la tabla */}
      {vista === 'tabla' && accionEnCierre && (
        <div className="q-fade-up mb-4 rounded-2xl border-2 border-emerald-300 bg-white p-4 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <span className="q-folio-chip">{accionEnCierre.folio}</span>
              <span className="text-sm font-black text-slate-900">
                Resolver acción · {accionEnCierre.codigo_producto}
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
              placeholder="Describe qué se hizo para cerrar esta acción…"
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-400 focus:ring-4 focus:ring-emerald-100"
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
          <Loader2 className="animate-spin text-emerald-500" size={36} />
        </div>
      ) : lista.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center rounded-2xl border border-dashed border-slate-200 bg-white">
          <ListChecks size={44} className="text-slate-200 mb-4" />
          <h3 className="text-base font-bold text-slate-500">
            Sin acciones que coincidan con el filtro
          </h3>
          {(busqueda || areaFiltro !== 'TODAS' || prioridadFiltro !== 'TODAS') && (
            <button
              type="button"
              onClick={() => {
                setBusqueda('');
                setAreaFiltro('TODAS');
                setPrioridadFiltro('TODAS');
              }}
              className="mt-2 text-xs font-black text-emerald-600 hover:text-emerald-700"
            >
              Limpiar búsqueda y filtros
            </button>
          )}
        </div>
      ) : vista === 'tabla' ? (
        <div className="q-fade-up overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Folio</th>
                <th className="py-3 px-3">SKU / Producto</th>
                <th className="py-3 px-3">Tipo / Dictamen</th>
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
                          <span
                            title="Urgente"
                            className="p-1 rounded-md bg-rose-100 text-rose-700"
                          >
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
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-indigo-50 text-indigo-700 border-indigo-200">
                          {TIPO_LABEL[a.tipo_accion] || a.tipo_accion}
                        </span>
                        {a.dictamen && (
                          <span
                            className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${DICTAMEN_CLS[a.dictamen] || 'bg-slate-100 text-slate-600 border-slate-200'}`}
                          >
                            {a.dictamen}
                          </span>
                        )}
                      </div>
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
                                title="Marcar en proceso"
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
                        {abierta && (isAdmin || canManageQuality) && (
                          <button
                            type="button"
                            onClick={() => anularAccion(a)}
                            title="Anular"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Ban size={13} />
                          </button>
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
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-teal-50 text-teal-700 border-teal-200">
                    → {area?.label || a.area_responsable}
                  </span>
                  {a.dictamen && (
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${DICTAMEN_CLS[a.dictamen] || 'bg-slate-100 text-slate-600 border-slate-200'}`}
                    >
                      {a.dictamen}
                    </span>
                  )}
                  {a.bodega_destino && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-slate-100 text-slate-600 border-slate-200">
                      BD {a.bodega_destino}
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
                  {a.fecha_limite ? ` · límite ${a.fecha_limite}` : ''}
                </p>
                <button
                  onClick={() => setTraza(a)}
                  className="mt-2 self-start px-2.5 py-1 rounded-lg border border-slate-200 text-slate-500 font-black text-[11px] flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <GitBranch size={12} /> Trazabilidad
                </button>

                {a.estado === 'RESUELTA' && (
                  <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-2.5 py-1.5 mt-2">
                    <b>Resuelta</b>
                    {a.resuelto_nombre ? ` por ${a.resuelto_nombre}` : ''}
                    {a.resuelto_en
                      ? ` · ${new Date(a.resuelto_en).toLocaleDateString('es-CL')}`
                      : ''}
                    {a.resolucion ? ` — ${a.resolucion}` : ''}
                  </p>
                )}

                {abierta && (
                  <div className="mt-3 pt-3 border-t border-slate-100">
                    {editando ? (
                      <div className="space-y-2">
                        <textarea
                          value={texto}
                          onChange={(e) => setTexto(e.target.value)}
                          rows={2}
                          autoFocus
                          placeholder="¿Qué se hizo? (acuse de la acción)"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-400 resize-none"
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
                        {puedeResolver(a) ? (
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
                        ) : (
                          <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                            <Clock size={13} /> Esperando a {area?.label || a.area_responsable}
                          </span>
                        )}
                        {(isAdmin || canManageQuality) && (
                          <button
                            onClick={() => anularAccion(a)}
                            title="Anular"
                            className="px-3 py-2 rounded-xl border border-slate-200 text-slate-400 font-black text-xs hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Ban size={14} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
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

export default AccionesCalidad;
