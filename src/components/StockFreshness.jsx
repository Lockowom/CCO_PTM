import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Layers,
  Barcode,
  Package,
  Scale,
  User
} from 'lucide-react';
import {
  useStockFreshness,
  getCycleStart,
  TABLES_24H,
  RESET_LABEL
} from '../hooks/useStockFreshness';
import { useAuth } from '../context/AuthContext';

const TABLE_META = [
  { key: 'tms_partidas', label: 'Partidas / Lotes', icon: Layers },
  { key: 'tms_series', label: 'Series / SN', icon: Barcode },
  { key: 'tms_farmapack', label: 'Farmapack', icon: Package },
  { key: 'tms_pesos', label: 'Pesos / Cubicaje', icon: Scale }
];

const fmtShortDateTime = (d) =>
  new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(d);

const StockFreshness = ({ table }) => {
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  const { data: latest } = useStockFreshness();

  const canImport =
    user?.rol === 'ADMIN' || user?.es_admin_delegado || hasPermission('manage_data_import');

  const { items, staleCount } = useMemo(() => {
    const cycleStart = getCycleStart();
    const list = TABLE_META.map((meta) => {
      const rec = latest?.[meta.key];
      const lastUpdate = rec?.fecha_carga ? new Date(rec.fecha_carga) : null;
      const aplica24h = TABLES_24H.includes(meta.key);
      const isFresh = lastUpdate ? lastUpdate >= cycleStart : false;
      const isStale = aplica24h && (!lastUpdate || !isFresh);
      return { ...meta, rec, lastUpdate, aplica24h, isStale };
    });
    return {
      items: list,
      staleCount: list.filter((x) => x.isStale).length
    };
  }, [latest]);

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-8 mt-4 sm:mt-5 space-y-3">
      {/* Barra consolidada de frescura de las 4 tablas */}
      <div className="rounded-2xl border border-slate-200/90 bg-white/90 backdrop-blur-md p-3.5 sm:p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-700">
            <Clock size={14} className="text-orange-500 shrink-0" />
            <span>Estado del stock diario</span>
            <span className="text-[11px] font-semibold text-slate-400">
              · Corte {RESET_LABEL} hrs CL (días hábiles)
            </span>
          </div>

          {staleCount > 0 ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-[11px] font-extrabold text-red-700">
                <AlertTriangle size={12} />
                {staleCount === 1
                  ? '1 tabla pendiente de carga'
                  : `${staleCount} tablas pendientes de carga`}
              </span>
              {canImport ? (
                <button
                  type="button"
                  onClick={() => navigate('/inbound/data-import')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 px-3 py-1.5 text-[11px] font-black text-white shadow-xs transition-all cursor-pointer"
                >
                  Actualizar stock <ArrowRight size={13} />
                </button>
              ) : (
                <span className="text-[11px] font-semibold text-slate-500">
                  Avisa a Inventario para cargar el stock del día
                </span>
              )}
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-700">
              <CheckCircle2 size={12} />
              Stock al día
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {items.map((item) => {
            const Icon = item.icon;
            const isSelected = table === item.key;
            return (
              <div
                key={item.key}
                className={`rounded-xl border px-3 py-2.5 transition-all ${
                  item.isStale
                    ? 'border-red-200 bg-red-50/50'
                    : item.aplica24h
                      ? 'border-emerald-200/80 bg-emerald-50/40'
                      : 'border-slate-200/80 bg-slate-50/60'
                } ${isSelected ? 'ring-2 ring-orange-400/60' : ''}`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-slate-800 truncate">
                    <Icon size={13} className="text-slate-500 shrink-0" />
                    {item.label}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-black uppercase tracking-wider shrink-0 ${
                      item.isStale
                        ? 'bg-red-100 text-red-700'
                        : item.aplica24h
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-200/80 text-slate-600'
                    }`}
                  >
                    {item.aplica24h ? (item.isStale ? 'Desact.' : 'Al día') : 'Maestro'}
                  </span>
                </div>

                {item.lastUpdate ? (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="font-bold tabular-nums truncate">
                      {fmtShortDateTime(item.lastUpdate)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-500 truncate max-w-[110px]">
                      <User size={11} className="shrink-0" />
                      {item.rec?.usuario_nombre || '—'}
                    </span>
                  </div>
                ) : (
                  <p className="text-[11px] font-semibold text-slate-400">Sin cargas</p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default StockFreshness;
