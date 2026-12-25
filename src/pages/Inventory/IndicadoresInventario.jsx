import { Navigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  CircleDollarSign,
  Clock3,
  Database,
  PackageX,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  TrendingDown
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import {
  INVENTORY_INDICATORS_OWNER_UID,
  useInventoryIndicators,
  useSnapshotEstado,
  useToggleSnapshotDiario
} from '../../services/inventoryIndicatorsService';

const number = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('es-CL', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2
});
const currency = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0
});

const formatDate = (value) => {
  if (!value) return 'Sin fecha';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('es-CL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date);
};

const toneClasses = {
  orange: 'border-orange-100 bg-orange-50 text-orange-700',
  red: 'border-red-100 bg-red-50 text-red-700',
  amber: 'border-amber-100 bg-amber-50 text-amber-700',
  blue: 'border-blue-100 bg-blue-50 text-blue-700',
  slate: 'border-slate-200 bg-slate-50 text-slate-700'
};

function KpiCard({ label, value, detail, icon: Icon, tone = 'slate' }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.14em] text-slate-400">{label}</p>
          <p className="mt-2 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
            {value}
          </p>
          <p className="mt-1 text-xs font-semibold text-slate-500">{detail}</p>
        </div>
        <span
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${toneClasses[tone]}`}
        >
          <Icon size={21} />
        </span>
      </div>
    </article>
  );
}

function Section({ title, description, children }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="border-b border-slate-100 px-4 py-4 sm:px-6">
        <h2 className="text-base font-black text-slate-900">{title}</h2>
        <p className="mt-1 text-xs font-semibold text-slate-500">{description}</p>
      </header>
      {children}
    </section>
  );
}

function EmptyRow({ columns, text }) {
  return (
    <tr>
      <td colSpan={columns} className="px-5 py-10 text-center text-sm font-semibold text-slate-400">
        {text}
      </td>
    </tr>
  );
}

function LoadingState() {
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <div className="flex items-center gap-3 text-sm font-bold text-slate-500">
        <RefreshCw className="animate-spin text-orange-500" size={20} />
        Consolidando indicadores de inventario...
      </div>
    </div>
  );
}

function SnapshotDiarioCard() {
  const { data: snap, isLoading } = useSnapshotEstado();
  const toggle = useToggleSnapshotDiario();

  const activo = Boolean(snap?.activo);

  const handleToggle = async () => {
    const next = !activo;
    const msg = next
      ? '¿Iniciar el conteo diario de días sin stock desde hoy? Se tomará la primera fotografía del stock ahora mismo y luego una automática cada madrugada.'
      : '¿Pausar el conteo diario de días sin stock? Los días ya registrados se conservarán intactos.';
    if (!window.confirm(msg)) return;
    try {
      const res = await toggle.mutateAsync(next);
      if (next) {
        const filas = res?.captura_inmediata?.filas;
        toast.success(
          `Conteo diario iniciado${filas ? ` (${number.format(filas)} SKUs fotografiados hoy)` : ''}.`
        );
      } else {
        toast.info('Conteo diario pausado.');
      }
    } catch (err) {
      toast.error(err?.message || 'No se pudo actualizar el estado del conteo diario.');
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-black uppercase tracking-[0.14em] text-slate-400">
              Conteo diario de días sin stock
            </p>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                activo
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                  : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${activo ? 'bg-emerald-500' : 'bg-slate-400'}`}
              />
              {isLoading ? 'Consultando…' : activo ? 'Activo · Contando' : 'En pausa (sin iniciar)'}
            </span>
          </div>
          <p className="mt-1 text-xs font-semibold text-slate-600">
            {activo
              ? `Iniciado el ${formatDate(snap?.iniciado_en)} · ${number.format(snap?.dias_acumulados || 0)} día(s) acumulado(s)${snap?.ultimo_snapshot ? ` · Última foto: ${formatDate(snap.ultimo_snapshot)} (${number.format(snap?.ultima_cantidad || 0)} SKUs)` : ''}.`
              : 'Cuando llegue el día oficial, presiona "Iniciar conteo diario" para tomar la primera foto y acumular los días sin stock automáticamente cada día.'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleToggle}
          disabled={isLoading || toggle.isPending}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-black transition disabled:opacity-50 ${
            activo
              ? 'border border-slate-300 bg-white text-slate-700 hover:border-rose-300 hover:text-rose-700'
              : 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
          }`}
        >
          {activo ? <Pause size={15} /> : <Play size={15} />}
          {toggle.isPending
            ? 'Guardando…'
            : activo
              ? 'Pausar conteo diario'
              : 'Iniciar conteo diario'}
        </button>
      </div>
    </section>
  );
}

function IndicatorsDashboard() {
  const { data, isLoading, isError, error, refetch, isFetching } = useInventoryIndicators();

  if (isLoading) return <LoadingState />;

  if (isError) {
    return (
      <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-red-200 bg-white p-6">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 text-red-600" size={22} />
            <div>
              <h1 className="font-black text-slate-900">No fue posible cargar los indicadores</h1>
              <p className="mt-1 text-sm text-slate-600">
                {error?.message || 'La consulta privada de inventario no respondió.'}
              </p>
              <button
                type="button"
                onClick={() => refetch()}
                className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-sm font-black text-white"
              >
                Reintentar
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!data?.authorized || !data?.kpi) {
    return <Navigate to="/inventory/analisis" replace />;
  }

  const { kpi, quiebres, inmovilizado, cobertura, fuentes } = data;
  const corte = formatDate(kpi.fecha_stock);

  return (
    <div className="min-h-screen space-y-5 bg-slate-50 p-3 text-slate-700 sm:p-6">
      <header className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white px-5 py-5 shadow-sm sm:rounded-[2rem] sm:px-7">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-orange-500 via-amber-400 to-orange-500" />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-orange-100 bg-orange-50 text-orange-600 sm:h-14 sm:w-14">
              <BarChart3 size={24} />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-600">
                Inventario · Acceso privado
              </p>
              <h1 className="truncate text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
                Indicadores de Inventario
              </h1>
              <p className="mt-1 text-xs font-semibold text-slate-500">
                Stock, quiebres, cobertura e inventario sin movimiento
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-black text-slate-700 transition hover:border-orange-200 hover:text-orange-700 disabled:opacity-60"
          >
            <RefreshCw size={16} className={isFetching ? 'animate-spin' : ''} />
            Actualizar
          </button>
        </div>
      </header>

      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 sm:px-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 shrink-0 text-amber-700" size={19} />
          <div>
            <p className="text-sm font-black text-amber-900">Datos preliminares · corte {corte}</p>
            <p className="mt-0.5 text-xs font-semibold leading-relaxed text-amber-800">
              El archivo ACI informa una fecha futura distinta al corte operativo. Los resultados ya
              son utilizables para análisis, pero deben regularizarse antes de declararlos KPI oficial.
            </p>
          </div>
        </div>
      </div>

      <SnapshotDiarioCard />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard
          label="Disponibilidad críticos"
          value={`${decimal.format(Number(kpi.disponibilidad_criticos_pct || 0))}%`}
          detail={`${number.format(kpi.criticos_en_quiebre || 0)} de ${number.format(kpi.productos_criticos || 0)} críticos en quiebre`}
          icon={ShieldCheck}
          tone="orange"
        />
        <KpiCard
          label="Críticos en quiebre"
          value={number.format(kpi.criticos_en_quiebre || 0)}
          detail="SKU críticos sin disponibilidad operacional"
          icon={PackageX}
          tone="red"
        />
        <KpiCard
          label="Valor inmovilizado"
          value={currency.format(Number(kpi.valor_inmovilizado || 0))}
          detail="Sin venta, inmovilizado u obsolescencia potencial"
          icon={CircleDollarSign}
          tone="amber"
        />
        <KpiCard
          label="Obsolescencia potencial"
          value={currency.format(Number(kpi.valor_obsolescencia_potencial || 0))}
          detail="Parte del valor inmovilizado con mayor antigüedad"
          icon={Clock3}
          tone="red"
        />
        <KpiCard
          label="SKU con sobrestock"
          value={number.format(kpi.skus_sobrestock || 0)}
          detail="Cobertura superior al umbral definido"
          icon={Boxes}
          tone="blue"
        />
        <KpiCard
          label="Riesgo de quiebre"
          value={number.format(kpi.skus_riesgo_quiebre || 0)}
          detail="Cobertura inferior a un mes"
          icon={TrendingDown}
          tone="orange"
        />
      </section>

      <div className="grid gap-5 2xl:grid-cols-2">
        <Section
          title="Productos críticos en quiebre"
          description="Ordenados por ventas de los últimos 12 meses para priorizar reposición."
        >
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">SKU / Producto</th>
                  <th className="px-4 py-3 text-right">Disponible</th>
                  <th className="px-4 py-3 text-right">Ventas 12M</th>
                  <th className="px-5 py-3 text-right">ABC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {quiebres.length === 0 ? (
                  <EmptyRow columns={4} text="No hay productos críticos en quiebre." />
                ) : (
                  quiebres.map((row) => (
                    <tr key={row.sku_canonico} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-black text-slate-900">{row.sku_canonico}</p>
                        <p className="mt-0.5 max-w-md truncate font-semibold text-slate-500">
                          {row.descripcion || 'Sin descripción'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-black text-red-600">
                        {number.format(Number(row.disponible_operacional || 0))}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-slate-700">
                        {number.format(Number(row.ventas_12m || 0))}
                      </td>
                      <td className="px-5 py-3 text-right font-black text-slate-700">
                        {row.clase_abc || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Section>

        <Section
          title="Mayor valor inmovilizado"
          description="Productos con capital detenido, ordenados por impacto económico."
        >
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">SKU / Producto</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3 text-right">Días sin venta</th>
                  <th className="px-5 py-3 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inmovilizado.length === 0 ? (
                  <EmptyRow columns={4} text="No hay inventario inmovilizado en el corte." />
                ) : (
                  inmovilizado.map((row) => (
                    <tr key={row.sku_canonico} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-black text-slate-900">{row.sku_canonico}</p>
                        <p className="mt-0.5 max-w-md truncate font-semibold text-slate-500">
                          {row.descripcion || 'Sin descripción'}
                        </p>
                        <p className="mt-1 text-[10px] font-black uppercase text-amber-700">
                          {row.estado_inmovilidad}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-bold">
                        {number.format(Number(row.stock_total || 0))}
                      </td>
                      <td className="px-4 py-3 text-right font-bold">
                        {row.dias_sin_venta == null ? '—' : number.format(row.dias_sin_venta)}
                      </td>
                      <td className="px-5 py-3 text-right font-black text-slate-900">
                        {currency.format(Number(row.valor_total || 0))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <Section
          title="Cobertura fuera de rango"
          description="SKU con riesgo de quiebre o sobrestock según ventas de los últimos 12 meses."
        >
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">SKU / Producto</th>
                  <th className="px-4 py-3 text-right">Disponible</th>
                  <th className="px-4 py-3 text-right">Meses cobertura</th>
                  <th className="px-5 py-3 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cobertura.length === 0 ? (
                  <EmptyRow columns={4} text="No hay coberturas fuera de rango." />
                ) : (
                  cobertura.map((row) => (
                    <tr key={row.sku_canonico} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-black text-slate-900">{row.sku_canonico}</p>
                        <p className="mt-0.5 max-w-md truncate font-semibold text-slate-500">
                          {row.descripcion || 'Sin descripción'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-bold">
                        {number.format(Number(row.disponible_operacional || 0))}
                      </td>
                      <td className="px-4 py-3 text-right font-black">
                        {row.meses_cobertura == null
                          ? '—'
                          : decimal.format(Number(row.meses_cobertura))}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-black ${row.estado_cobertura === 'RIESGO' ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}
                        >
                          {row.estado_cobertura}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Section>

        <Section
          title="Estado de fuentes"
          description="Trazabilidad de las bases consolidadas para el indicador."
        >
          <div className="divide-y divide-slate-100">
            {fuentes.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm font-semibold text-slate-400">
                Sin fuentes registradas.
              </div>
            ) : (
              fuentes.map((row) => (
                <div key={row.fuente} className="flex items-start gap-3 px-5 py-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                    <Database size={17} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black text-slate-900">{row.fuente}</p>
                    <p className="mt-0.5 text-xs font-semibold text-slate-500">
                      {number.format(Number(row.registros || 0))} registros
                    </p>
                    <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                      Actualizado {formatDate(row.ultima_actualizacion)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </Section>
      </div>
    </div>
  );
}

export default function IndicadoresInventario() {
  const { user } = useAuth();

  if (user?.auth_uid !== INVENTORY_INDICATORS_OWNER_UID) {
    return <Navigate to="/inventory/analisis" replace />;
  }

  return <IndicatorsDashboard />;
}
