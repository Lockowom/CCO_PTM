import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Link2,
  Loader2,
  LockKeyhole,
  MapPinned,
  RefreshCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Truck,
  X,
  Zap
} from 'lucide-react';
import {
  esDiaHabilChile,
  nombreFeriadoChile,
  sumarDiasHabilesChile
} from '../../../../lib/feriadosChile';
import { useFormNVStore } from '../store/useFormNVStore';
import { problemaEntrega } from '../requisitosEntrega';
import FacturaClpInput from './FacturaClpInput';
import OrangeAsociada from './OrangeAsociada';
import CanalBadge from './CanalBadge';
import { TransportBadge } from './ControlTowerViews';
import {
  ESTADOS,
  SHIPPING_SUBESTADOS,
  estadosDisponibles,
  estampaDespacho,
  siguienteEstadoPermitido
} from '../estados';
import PillNavEstado from './PillNavEstado';
import {
  CANALES,
  VARIOS_TIPOS,
  colorFor,
  ACCENT,
  INCIDENCIAS_NV,
  ESTADOS_INCIDENCIA
} from '../ingresarService';

function todayChileIso() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
}

function shiftIsoDays(iso, deltaDays) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  dt.setDate(dt.getDate() + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function nextBusinessDayChileIso(fromIso) {
  const dt = sumarDiasHabilesChile(fromIso, 1);
  if (!dt || Number.isNaN(dt.getTime())) return fromIso;
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatShortEsDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  const s = dt.toLocaleDateString('es-CL', {
    weekday: 'short',
    day: '2-digit',
    month: 'short'
  });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const TIPOS_NV_OPCIONES = [
  { value: 'N.V Mobiliario - Ortopédicos', short: 'Mobiliario - Ortopédicos' },
  { value: 'N.V Ortopedia', short: 'Ortopedia' },
  { value: 'N.V Mobiliario', short: 'Mobiliario' }
];

const INCIDENCIA_SHORT = {
  'PROBLEMAS DE DIRECCIÓN': 'Dirección',
  'PROBLEMAS DE TRANSPORTE': 'Transporte',
  'PROBLEMA DE ARMADO': 'Armado',
  OTRO: 'Otro'
};

/**
 * Input de fecha mejorado para WMS:
 * - Botones de 1 clic (Hoy, Ayer, Próx. hábil CL) para evitar tipear dd/mm/aaaa.
 * - Vista previa del día de la semana en español + aviso automático si cae feriado/fin de semana CL.
 * - Botón rápido de limpiar (×).
 */
function QuickDateField({
  label,
  icon: Icon = Calendar,
  value,
  onChange,
  presets = [],
  hint = '',
  accent = 'slate',
  checkHoliday = true
}) {
  const inputRef = useRef(null);
  const feriado = checkHoliday && value ? nombreFeriadoChile(value) : null;
  const noHabil = checkHoliday && value && !feriado && !esDiaHabilChile(value);
  const shortLabel = value ? formatShortEsDate(value) : '';

  const ringClass =
    accent === 'orange'
      ? 'border-orange-200/90 bg-orange-50/35 focus-within:border-orange-500 focus-within:ring-2 focus-within:ring-orange-100'
      : accent === 'sky'
        ? 'border-sky-200/90 bg-sky-50/35 focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-100'
        : 'border-slate-200 bg-white focus-within:border-orange-400 focus-within:ring-2 focus-within:ring-orange-100';

  const iconColor =
    accent === 'orange' ? 'text-orange-500' : accent === 'sky' ? 'text-sky-600' : 'text-slate-400';

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-1.5 mb-1.5 flex-wrap">
        <label className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-slate-500 flex items-center gap-1">
          <Icon size={12} className={iconColor} />
          <span>{label}</span>
        </label>
        <div className="flex items-center gap-1">
          {presets.map((p) => {
            const active = value && value === p.iso;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => onChange(p.iso)}
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition-all cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:border-orange-300 hover:text-orange-700'
                }`}
              >
                {p.label}
              </button>
            );
          })}
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              title="Limpiar fecha"
              className="rounded-md p-0.5 text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      <div
        className={`relative flex items-center rounded-xl border px-2.5 py-1.5 transition-all ${ringClass}`}
      >
        <input
          ref={inputRef}
          type="date"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-transparent text-[13px] font-bold text-slate-800 outline-none cursor-pointer"
        />
      </div>

      <div className="mt-1 min-h-[16px] flex items-center justify-between gap-1.5 text-[10.5px]">
        {feriado ? (
          <span className="font-bold text-amber-700 truncate">
            ⚠ Feriado CL: {feriado}
          </span>
        ) : noHabil ? (
          <span className="font-semibold text-amber-700 truncate">
            ⚠ {shortLabel} (fin de semana)
          </span>
        ) : shortLabel ? (
          <span className="font-semibold text-slate-500 truncate">{shortLabel}</span>
        ) : hint ? (
          <span className="text-slate-400 truncate">{hint}</span>
        ) : (
          <span className="text-slate-300">Sin definir</span>
        )}
      </div>
    </div>
  );
}

/**
 * Formato 2 — Ingreso Rápido de N.V. + Cola de Sesión (estilo ShipStation / Linear WMS)
 * con animaciones GSAP. Lee/escribe su estado desde useFormNVStore.
 */
export default function FormNV({
  options,
  transportistasOpts,
  vendedoresMaestro,
  onLookup,
  onLookupOrange,
  onSubmit,
  submitDisabled,
  submitLabel,
  canRequestReopen,
  onOpenReopen,
  sessionEntries = [],
  onSelectSessionEntry
}) {
  const s = useFormNVStore();
  const {
    canal,
    nv,
    lookupResult,
    lookupLoading,
    mode,
    estado,
    shippingSubestado,
    shippingPausaMotivo,
    tipoDespacho,
    tipoNv,
    transportista,
    fechaCompromiso,
    fechaAprobacion,
    fechaAprobacionReal,
    fechaFacturacion,
    fechaDespacho,
    factura,
    guia,
    bultos,
    valorFactura,
    numeroEnvio,
    urgente,
    variosTipo,
    variosCliente,
    variosVendedor,
    variosDivision,
    variosCcosto,
    orangeAssociationRequired,
    orangeAssociationNv,
    orangeAssociationData,
    orangeAssociationLoading,
    orangeAssociationError,
    incidencia,
    estadoIncidencia,
    observacionesIncidencia,
    errors,
    submitResult,
    submitting,
    patch,
    markAutoFilled,
    recalcCompromiso
  } = s;

  const [showAdvanced, setShowAdvanced] = useState(false);

  // Refs para animaciones GSAP
  const cardRef = useRef(null);
  const canalWrapRef = useRef(null);
  const canalIndicatorRef = useRef(null);
  const canalBtnRefs = useRef({});
  const canalMountedRef = useRef(false);
  const statusPillRef = useRef(null);
  const row2Ref = useRef(null);
  const compromisoBoxRef = useRef(null);
  const advancedRef = useRef(null);
  const firstRowRef = useRef(null);
  const lastSessionIdRef = useRef(null);

  const entregaPendiente = problemaEntrega(s);
  const nvEntregada = lookupResult?.found && lookupResult?.data?.estado === 'Entregado';
  const estadoOriginal = lookupResult?.data?.estado || ESTADOS.EN_PROCESO;
  const pausaActiva = Boolean(lookupResult?.data?.shipping_subestado);
  const estadosHabilitados = estadosDisponibles(estadoOriginal, {
    nuevo: mode === 'create',
    pausada: pausaActiva
  });
  const siguienteEstado = siguienteEstadoPermitido(estadoOriginal);

  // Auto-expandir detalles si el usuario está en modo actualización o tiene entrega pendiente
  useEffect(() => {
    if (mode === 'update' || entregaPendiente) {
      setShowAdvanced(true);
    } else if (mode === 'idle') {
      setShowAdvanced(false);
    }
  }, [mode, entregaPendiente]);

  // Auto-rellenar fechas según el estado elegido
  useEffect(() => {
    if (mode === 'idle') return;
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
    const despacha = estampaDespacho(estado);
    const esShipping = estado.toUpperCase() === ESTADOS.SHIPPING.toUpperCase();
    const patchObj = {};
    const added = [];
    if (despacha && !fechaDespacho) {
      patchObj.fechaDespacho = hoy;
      added.push('fechaDespacho');
    }
    if ((esShipping || despacha) && !fechaFacturacion) {
      patchObj.fechaFacturacion = hoy;
      added.push('fechaFacturacion');
    }
    if (added.length > 0) {
      patch(patchObj);
      markAutoFilled(added);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, mode]);

  // Auto-calcular fecha compromiso cuando cambia la fecha de aprobación real
  useEffect(() => {
    if (mode === 'idle') return;
    recalcCompromiso();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fechaAprobacionReal, mode]);

  // Animación GSAP: pulso suave cuando se recalcula la Fecha de Compromiso
  useEffect(() => {
    if (!compromisoBoxRef.current || !fechaCompromiso) return;
    gsap.fromTo(
      compromisoBoxRef.current,
      { scale: 0.97, backgroundColor: '#ffedd5' },
      {
        scale: 1,
        backgroundColor: '#fff7ed',
        duration: 0.4,
        ease: 'power2.out',
        clearProps: 'transform,backgroundColor'
      }
    );
  }, [fechaCompromiso]);

  // Animación GSAP: entrada inicial de la tarjeta
  useEffect(() => {
    if (!cardRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        cardRef.current,
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: 0.35, ease: 'power3.out', clearProps: 'transform' }
      );
    }, cardRef);
    return () => ctx.revert();
  }, []);

  // Animación GSAP: pill deslizante de Canal
  const moveCanalIndicator = useCallback(
    (animate = true) => {
      const ind = canalIndicatorRef.current;
      const btn = canalBtnRefs.current[canal];
      if (!ind || !btn) return;
      const props = {
        x: btn.offsetLeft,
        y: btn.offsetTop,
        width: btn.offsetWidth,
        height: btn.offsetHeight,
        opacity: 1
      };
      if (!animate) gsap.set(ind, props);
      else gsap.to(ind, { ...props, duration: 0.32, ease: 'power3.out', overwrite: 'auto' });
    },
    [canal]
  );

  useLayoutEffect(() => {
    moveCanalIndicator(canalMountedRef.current);
    canalMountedRef.current = true;
    const onResize = () => moveCanalIndicator(false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [moveCanalIndicator]);

  // Animación GSAP: pop del resultado inline cuando termina el lookup
  useEffect(() => {
    if (!statusPillRef.current || !lookupResult) return;
    gsap.fromTo(
      statusPillRef.current,
      { opacity: 0, x: -10, scale: 0.96 },
      { opacity: 1, x: 0, scale: 1, duration: 0.32, ease: 'back.out(1.7)', clearProps: 'transform' }
    );
  }, [lookupResult]);

  // Animación GSAP: revelación suave de la fila 2 cuando se activa el formulario
  useEffect(() => {
    if (!row2Ref.current || mode === 'idle') return;
    gsap.fromTo(
      row2Ref.current,
      { opacity: 0, y: 8 },
      { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out', clearProps: 'transform' }
    );
  }, [mode]);

  // Animación GSAP: despliegue suave de "+ Logística, fechas y documentos"
  useEffect(() => {
    if (!advancedRef.current || !showAdvanced) return;
    gsap.fromTo(
      advancedRef.current,
      { opacity: 0, y: -6 },
      { opacity: 1, y: 0, duration: 0.28, ease: 'power2.out', clearProps: 'transform' }
    );
  }, [showAdvanced]);

  // Animación GSAP: flash de nueva fila ingresada en la cola de sesión
  useEffect(() => {
    const newest = sessionEntries[0];
    if (!newest || newest.sessionKey === lastSessionIdRef.current) return;
    lastSessionIdRef.current = newest.sessionKey;
    if (firstRowRef.current) {
      gsap.fromTo(
        firstRowRef.current,
        { opacity: 0, x: -16, backgroundColor: '#ecfdf5' },
        {
          opacity: 1,
          x: 0,
          backgroundColor: '#ffffff',
          duration: 0.7,
          ease: 'power2.out',
          clearProps: 'transform,backgroundColor'
        }
      );
    }
  }, [sessionEntries]);

  // Mapa nombre→vendedor para auto-rellenar ccosto/división en Varios
  const vendedorPorNombre = useMemo(() => {
    const m = new Map();
    vendedoresMaestro.forEach((v) => m.set(v.nombre.trim().toLowerCase(), v));
    return m;
  }, [vendedoresMaestro]);

  const onVendedorChange = (nombre) => {
    const match = vendedorPorNombre.get(nombre.trim().toLowerCase());
    if (match) {
      patch({
        variosVendedor: nombre,
        variosDivision: match.division || '',
        variosCcosto: match.centro_costo || ''
      });
    } else {
      patch({ variosVendedor: nombre });
    }
  };

  const detectedInfo = lookupResult?.found ? lookupResult.data : lookupResult?.autoFill;
  const canalObj = CANALES.find((c) => c.value === canal) || CANALES[0];

  const handleSelectTipoNv = (val, e) => {
    patch({ tipoNv: val });
    if (e?.currentTarget) {
      gsap.fromTo(
        e.currentTarget,
        { scale: 0.94 },
        { scale: 1, duration: 0.3, ease: 'back.out(2.2)', clearProps: 'transform' }
      );
    }
  };

  return (
    <div className="space-y-4">
      {/* ── TARJETA SUPERIOR: INGRESO RÁPIDO DE N.V. ── */}
      <section
        ref={cardRef}
        className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_14px_38px_-26px_rgba(15,23,42,0.28)] space-y-4"
      >
        {/* Cabecera compacta */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-orange-50 border border-orange-200/80 text-orange-600">
              <Zap size={16} />
            </span>
            <div>
              <h2 className="text-[15px] sm:text-[16px] font-black text-slate-900 leading-tight">
                Ingreso Rápido de N.V.
              </h2>
              <p className="text-[11.5px] text-slate-400">
                Selecciona canal, ingresa el número y registra en 1 paso.
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-600">
            <span
              className={`w-2 h-2 rounded-full ${
                mode === 'idle'
                  ? 'bg-slate-300'
                  : nvEntregada
                    ? 'bg-red-500'
                    : lookupResult?.found
                      ? 'bg-blue-500'
                      : 'bg-emerald-500'
              }`}
            />
            {mode === 'idle'
              ? 'Listo para consultar'
              : nvEntregada
                ? 'Entregada · Bloqueada'
                : lookupResult?.found
                  ? 'Modo actualización'
                  : 'NV Nueva · Creación'}
          </span>
        </div>

        {/* FILA 1: Canal + N° N.V. + Botón Buscar + Resultado inline */}
        <div className="grid grid-cols-1 xl:grid-cols-[auto_minmax(220px,310px)_minmax(0,1fr)] items-end gap-3">
          {/* Selector de Canal con pill deslizante GSAP */}
          <div>
            <span className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-400 mb-1.5">
              Canal de venta
            </span>
            <div
              ref={canalWrapRef}
              className="relative inline-grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 border border-slate-200/70 w-full sm:w-auto"
              role="radiogroup"
              aria-label="Canal operativo"
            >
              <div
                ref={canalIndicatorRef}
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0 rounded-lg shadow-sm opacity-0"
                style={{ backgroundColor: canalObj.color }}
              />
              {CANALES.map((c) => {
                const active = canal === c.value;
                return (
                  <button
                    key={c.value}
                    ref={(el) => {
                      canalBtnRefs.current[c.value] = el;
                    }}
                    type="button"
                    onClick={() => {
                      if (canal !== c.value) {
                        patch({
                          canal: c.value,
                          lookupResult: null,
                          mode: 'idle',
                          submitResult: null,
                          errors: {}
                        });
                      }
                    }}
                    className={`relative z-10 px-3 py-2 rounded-lg text-[12px] font-extrabold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? c.value === 'orange'
                          ? 'text-amber-950'
                          : 'text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Input N° N.V. + Botón Buscar */}
          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-400 mb-1.5">
              N° Nota de Venta
            </label>
            <div className="flex gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  type="text"
                  inputMode={canal === 'varios' ? 'text' : 'numeric'}
                  value={nv}
                  onChange={(e) => patch({ nv: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onLookup();
                    }
                  }}
                  placeholder={canal === 'varios' ? 'Ej. DEMO-01' : 'Ej. 95000'}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-orange-400 focus:ring-2 focus:ring-orange-100 text-[13.5px] font-bold text-slate-900 outline-none transition-all"
                />
              </div>
              <button
                type="button"
                onClick={onLookup}
                disabled={lookupLoading || !String(nv || '').trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-bold active:scale-[0.98] disabled:opacity-45 transition-all shrink-0"
              >
                {lookupLoading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                Buscar
              </button>
            </div>
          </div>

          {/* Pill de resultado inline animado por GSAP */}
          <div className="min-w-0">
            {lookupResult ? (
              <div
                ref={statusPillRef}
                className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 flex-wrap ${
                  nvEntregada
                    ? 'border-red-200 bg-red-50/80 text-red-800'
                    : lookupResult.found
                      ? 'border-blue-200 bg-blue-50/80 text-blue-900'
                      : 'border-emerald-200 bg-emerald-50/80 text-emerald-900'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {nvEntregada ? (
                    <LockKeyhole size={15} className="shrink-0 text-red-600" />
                  ) : (
                    <CheckCircle2
                      size={15}
                      className={`shrink-0 ${lookupResult.found ? 'text-blue-600' : 'text-emerald-600'}`}
                    />
                  )}
                  <div className="min-w-0 text-[12px] leading-snug">
                    <span className="font-extrabold">
                      {nvEntregada
                        ? 'Entregada bloqueada'
                        : lookupResult.found
                          ? `Existente (${estadoOriginal})`
                          : 'NV Nueva'}
                    </span>
                    {detectedInfo?.cliente && (
                      <span className="font-semibold"> · {detectedInfo.cliente}</span>
                    )}
                    <span className="text-[11px] opacity-80 block sm:inline">
                      {detectedInfo?.ccosto ? ` · ${detectedInfo.ccosto}` : ''}
                      {detectedInfo?.vendedor ? ` · ${detectedInfo.vendedor}` : ''}
                      {fechaCompromiso ? ` · Comp: ${fechaCompromiso}` : ''}
                    </span>
                  </div>
                </div>
                {nvEntregada && canRequestReopen && (
                  <button
                    type="button"
                    onClick={onOpenReopen}
                    className="inline-flex items-center gap-1 rounded-lg bg-orange-500 hover:bg-orange-600 px-2.5 py-1 text-[11px] font-bold text-white shrink-0"
                  >
                    <RefreshCcw size={12} /> Solicitar reapertura
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2 text-[12px] text-slate-400">
                Ingresa el número y presiona <strong>Enter</strong> o <strong>Buscar</strong> para
                traer cliente, vendedor y compromiso hábil CL.
              </div>
            )}
          </div>
        </div>

        {/* FILA 2: Clasificación 1-clic + Urgente + Desplegable + Botón Ingresar */}
        {mode !== 'idle' && !nvEntregada && (
          <div ref={row2Ref} className="pt-3.5 border-t border-slate-100 space-y-3.5">
            {/* Si canal es Varios: tipo + campos manuales compactos */}
            {canal === 'varios' && (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 space-y-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-extrabold uppercase tracking-wide text-indigo-700">
                    Tipo Varios *
                  </span>
                  {VARIOS_TIPOS.map((vt) => {
                    const active = variosTipo === vt;
                    return (
                      <button
                        key={vt}
                        type="button"
                        onClick={() => patch({ variosTipo: vt })}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-all ${
                          active
                            ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                            : 'bg-white border-indigo-200 text-indigo-700 hover:bg-indigo-50'
                        }`}
                      >
                        {vt}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={variosCliente}
                    onChange={(e) => patch({ variosCliente: e.target.value })}
                    placeholder="Cliente *"
                    className="field-input"
                  />
                  <input
                    type="text"
                    list="vendedores-maestro-quick"
                    value={variosVendedor}
                    onChange={(e) => onVendedorChange(e.target.value)}
                    placeholder="Vendedor"
                    className="field-input"
                  />
                  <datalist id="vendedores-maestro-quick">
                    {vendedoresMaestro.map((v) => (
                      <option key={v.id || v.nombre} value={v.nombre} />
                    ))}
                  </datalist>
                  <input
                    type="text"
                    value={variosCcosto}
                    onChange={(e) => patch({ variosCcosto: e.target.value })}
                    placeholder="C. Costo"
                    className="field-input"
                  />
                  <input
                    type="text"
                    value={variosDivision}
                    onChange={(e) => patch({ variosDivision: e.target.value })}
                    placeholder="División"
                    className="field-input"
                  />
                </div>
              </div>
            )}

            {/* Asociación Orange obligatoria cuando aplica */}
            {orangeAssociationRequired && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
                <div className="flex items-center gap-2 text-[12px] font-bold text-amber-900 shrink-0">
                  <Link2 size={15} className="text-amber-600" />
                  N.V. Orange asociada *
                </div>
                <div className="flex items-center gap-1.5 flex-1 max-w-xs">
                  <input
                    type="text"
                    value={orangeAssociationNv}
                    disabled={orangeAssociationLoading}
                    onChange={(e) =>
                      patch({
                        orangeAssociationNv: e.target.value,
                        orangeAssociationData: null,
                        orangeAssociationError: ''
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        onLookupOrange?.(orangeAssociationNv);
                      }
                    }}
                    placeholder="Ej. 1017"
                    className="field-input"
                  />
                  <button
                    type="button"
                    onClick={() => onLookupOrange?.(orangeAssociationNv)}
                    disabled={orangeAssociationLoading || !String(orangeAssociationNv || '').trim()}
                    className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 disabled:opacity-50"
                  >
                    {orangeAssociationLoading ? <Loader2 size={13} className="animate-spin" /> : 'Validar'}
                  </button>
                </div>
                {orangeAssociationData && <OrangeAsociada numero={orangeAssociationNv} />}
                {orangeAssociationError && (
                  <span className="text-[11.5px] font-semibold text-red-600">
                    {orangeAssociationError}
                  </span>
                )}
              </div>
            )}

            {/* Barra horizontal principal: Chips Tipo N.V. + Urgente + Desplegable + Ingresar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-400 mr-1">
                  Tipo N.V. *
                </span>
                {TIPOS_NV_OPCIONES.map((opt) => {
                  const active = tipoNv === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={(e) => handleSelectTipoNv(opt.value, e)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-bold transition-all cursor-pointer ${
                        active
                          ? 'border-orange-500 bg-orange-50 text-orange-700 shadow-sm ring-1 ring-orange-200'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300 hover:bg-orange-50/40'
                      }`}
                    >
                      {active && <Check size={13} className="text-orange-600 shrink-0" />}
                      {opt.short}
                    </button>
                  );
                })}

                {/* Urgente */}
                <button
                  type="button"
                  onClick={() => patch({ urgente: !urgente })}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-bold transition-all cursor-pointer ${
                    urgente
                      ? 'border-red-500 bg-red-500 text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-red-300 hover:text-red-600'
                  }`}
                >
                  <span>🚨</span> Urgente
                </button>

                {/* Botón desplegable de campos opcionales / logística */}
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-semibold transition-all cursor-pointer ${
                    showAdvanced
                      ? 'border-slate-300 bg-slate-100 text-slate-800'
                      : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <SlidersHorizontal size={13} />
                  <span>Logística y documentos</span>
                  {showAdvanced ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </div>

              {/* Botón de envío directo */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onSubmit}
                  disabled={submitDisabled}
                  className="w-full lg:w-auto inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-[13px] font-black text-white shadow-sm active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed transition-all"
                  style={{ background: ACCENT }}
                >
                  {submitting ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : mode === 'update' ? (
                    <Save size={15} />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  <span>{submitLabel || (mode === 'update' ? 'Actualizar N.V.' : 'Ingresar N.V.')}</span>
                  {!submitting && <ArrowRight size={14} />}
                </button>
              </div>
            </div>

            {errors?.tipoNv && (
              <p className="text-xs font-semibold text-red-600">{errors.tipoNv}</p>
            )}

            {/* FECHAS CLAVE SIEMPRE VISIBLES: Aprobación Real + Compromiso (+2 d háb. CL) + Despacho */}
            {(() => {
              const hoyIso = todayChileIso();
              const ayerIso = shiftIsoDays(hoyIso, -1);
              const proxHabilIso = nextBusinessDayChileIso(hoyIso);
              return (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
                  <QuickDateField
                    label="F. Aprobación Real"
                    icon={Calendar}
                    value={fechaAprobacionReal}
                    onChange={(val) => patch({ fechaAprobacionReal: val })}
                    accent="orange"
                    presets={[
                      { label: 'Hoy', iso: hoyIso },
                      { label: 'Ayer', iso: ayerIso }
                    ]}
                    hint={
                      fechaAprobacion
                        ? `Base sistema: ${formatShortEsDate(fechaAprobacion) || fechaAprobacion}`
                        : 'Define el inicio del SLA'
                    }
                  />

                  {/* Compromiso automático (+2 d háb. CL) */}
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-1.5 mb-1.5">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-slate-500 flex items-center gap-1">
                        <Clock size={12} className="text-orange-500" />
                        <span>F. Compromiso</span>
                      </label>
                      <span className="rounded-md bg-orange-100/80 px-1.5 py-0.5 text-[10px] font-extrabold text-orange-700">
                        +2 d háb. CL
                      </span>
                    </div>
                    <div
                      ref={compromisoBoxRef}
                      className="flex items-center justify-between rounded-xl border border-orange-200/80 bg-orange-50/50 px-3 py-[7px] min-h-[38px]"
                    >
                      <span
                        className={`text-[13px] font-black ${
                          fechaCompromiso ? 'text-orange-950' : 'text-slate-400 font-semibold'
                        }`}
                      >
                        {fechaCompromiso || 'Se calcula automático'}
                      </span>
                      {fechaCompromiso && (
                        <span className="text-[11px] font-bold text-orange-700 shrink-0 ml-2">
                          {formatShortEsDate(fechaCompromiso)}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 min-h-[16px] text-[10.5px] text-slate-400">
                      Descuenta fines de semana y feriados CL
                    </div>
                  </div>

                  <QuickDateField
                    label="F. Despacho"
                    icon={Truck}
                    value={fechaDespacho}
                    onChange={(val) => patch({ fechaDespacho: val })}
                    accent="sky"
                    presets={[
                      { label: 'Hoy', iso: hoyIso },
                      { label: 'Próx. hábil', iso: proxHabilIso },
                      { label: 'Ayer', iso: ayerIso }
                    ]}
                    hint="Opcional · se estampa al despachar"
                  />
                </div>
              );
            })()}

            {/* Estado en modo actualización */}
            {mode === 'update' && (
              <div className="flex items-center gap-3 flex-wrap rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-slate-500">
                  Estado
                </span>
                <PillNavEstado
                  items={estadosHabilitados.map((c) => ({ value: c, label: c, color: colorFor(c) }))}
                  active={estado}
                  inline
                  onSelect={(c) => patch({ estado: c })}
                />
                <span className="text-[11px] text-slate-400 ml-auto">
                  {pausaActiva
                    ? 'Pausada en Shipping'
                    : siguienteEstado
                      ? `Secuencia: ${estadoOriginal} → ${siguienteEstado}`
                      : 'Estado final'}
                </span>
              </div>
            )}

            {entregaPendiente && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-800">
                {entregaPendiente.message}
              </div>
            )}

            {/* PANEL DESPLEGABLE: Logística, Facturación, Documentos e Incidencias */}
            {showAdvanced && (
              <div
                ref={advancedRef}
                className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="field-label">Tipo Despacho</label>
                    <select
                      value={tipoDespacho}
                      onChange={(e) => patch({ tipoDespacho: e.target.value })}
                      className="field-input bg-white"
                    >
                      <option value="">—</option>
                      {(options?.tiposDespacho || []).map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="field-label !mb-0">Transportista</label>
                      {transportista && (
                        <TransportBadge transportista={transportista} estado={estado} compact />
                      )}
                    </div>
                    <select
                      value={transportista}
                      onChange={(e) => patch({ transportista: e.target.value })}
                      className="field-input bg-white"
                    >
                      <option value="">—</option>
                      {(transportista && !transportistasOpts.includes(transportista)
                        ? [transportista, ...transportistasOpts]
                        : transportistasOpts
                      ).map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <QuickDateField
                    label="F. Facturación"
                    icon={Calendar}
                    value={fechaFacturacion}
                    onChange={(val) => patch({ fechaFacturacion: val })}
                    presets={[{ label: 'Hoy', iso: todayChileIso() }]}
                    checkHoliday={false}
                    hint="Se completa en Shipping"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                  <div>
                    <label className="field-label">Factura</label>
                    <input
                      type="text"
                      value={factura}
                      onChange={(e) => patch({ factura: e.target.value })}
                      className="field-input bg-white"
                      placeholder="N°"
                    />
                  </div>
                  <div>
                    <label className="field-label">Guía</label>
                    <input
                      type="text"
                      value={guia}
                      onChange={(e) => patch({ guia: e.target.value })}
                      className="field-input bg-white"
                      placeholder="N°"
                    />
                  </div>
                  <div>
                    <label className="field-label">N° Envío</label>
                    <input
                      type="text"
                      value={numeroEnvio}
                      onChange={(e) => patch({ numeroEnvio: e.target.value })}
                      className="field-input bg-white"
                      placeholder="OT"
                    />
                  </div>
                  <div>
                    <label className="field-label">Bultos</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={bultos}
                      onChange={(e) => patch({ bultos: e.target.value })}
                      className="field-input bg-white"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-2 lg:col-span-1">
                    <label className="field-label">Valor CLP</label>
                    <FacturaClpInput
                      value={valorFactura}
                      onChange={(value) => patch({ valorFactura: value })}
                      onValidityChange={(valid) => patch({ valorFacturaInvalido: !valid })}
                    />
                  </div>
                </div>

                {/* Pausa Shipping si está en Shipping */}
                {mode === 'update' && estadoOriginal === ESTADOS.SHIPPING && (
                  <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3 space-y-2">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wide text-violet-700">
                      Pausa Shipping (SLA)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => patch({ shippingSubestado: '', shippingPausaMotivo: '' })}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                          !shippingSubestado
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        Activa en Shipping
                      </button>
                      {SHIPPING_SUBESTADOS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => patch({ shippingSubestado: opt.value })}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                            shippingSubestado === opt.value
                              ? 'bg-violet-600 border-violet-600 text-white'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {shippingSubestado && (
                      <input
                        type="text"
                        value={shippingPausaMotivo}
                        onChange={(e) => patch({ shippingPausaMotivo: e.target.value })}
                        placeholder="Motivo obligatorio de pausa Shipping..."
                        className="field-input bg-white"
                      />
                    )}
                  </div>
                )}

                {/* Incidencias compactas */}
                <div className="pt-2 border-t border-slate-200/70 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
                      Incidencia
                    </span>
                    {INCIDENCIAS_NV.map((tipo) => {
                      const active = incidencia === tipo;
                      const Icon =
                        tipo === 'PROBLEMAS DE DIRECCIÓN'
                          ? MapPinned
                          : tipo === 'PROBLEMAS DE TRANSPORTE'
                            ? Truck
                            : AlertTriangle;
                      return (
                        <button
                          key={tipo}
                          type="button"
                          onClick={() =>
                            patch({
                              incidencia: active ? '' : tipo,
                              estadoIncidencia: active ? 'ABIERTA' : estadoIncidencia || 'ABIERTA',
                              observacionesIncidencia: active ? '' : observacionesIncidencia
                            })
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition-all ${
                            active
                              ? 'border-orange-500 bg-orange-500 text-white'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300'
                          }`}
                        >
                          <Icon size={12} />
                          {INCIDENCIA_SHORT[tipo] || tipo}
                        </button>
                      );
                    })}
                  </div>
                  {incidencia && (
                    <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-2">
                      <select
                        value={estadoIncidencia || 'ABIERTA'}
                        onChange={(e) => patch({ estadoIncidencia: e.target.value })}
                        className="field-input bg-white"
                      >
                        {ESTADOS_INCIDENCIA.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={observacionesIncidencia}
                        onChange={(e) => patch({ observacionesIncidencia: e.target.value })}
                        placeholder="Observaciones de la incidencia..."
                        className="field-input bg-white"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {submitResult && !submitResult.success && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
            ⚠ {submitResult.message}
          </div>
        )}
      </section>

      {/* ── TARJETA INFERIOR: COLA DE N.V. INGRESADAS EN ESTA SESIÓN ── */}
      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_12px_32px_-24px_rgba(15,23,42,0.2)] overflow-hidden">
        <header className="px-4 sm:px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock size={15} className="text-orange-500" />
            <h3 className="text-[13.5px] font-extrabold text-slate-900">
              Ingresadas en esta sesión
            </h3>
            <span className="inline-flex items-center justify-center min-w-[22px] px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 text-[11px] font-extrabold">
              {sessionEntries.length}
            </span>
          </div>
          <span className="text-[11px] text-slate-400 hidden sm:inline">
            Haz clic en cualquier fila para volver a cargarla
          </span>
        </header>

        {sessionEntries.length === 0 ? (
          <div className="px-5 py-9 text-center text-[12.5px] text-slate-400">
            Las N.V. que ingreses o actualices en esta sesión aparecerán aquí al instante para
            llevar el control de tu carga.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            <div className="hidden md:grid md:grid-cols-[135px_minmax(0,1.5fr)_minmax(0,1fr)_110px_115px_80px] gap-3 px-5 py-2 text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-400 bg-slate-50/70">
              <span>N.V. / Canal</span>
              <span>Cliente</span>
              <span>Tipo N.V.</span>
              <span>Compromiso</span>
              <span>Estado</span>
              <span className="text-right">Hora</span>
            </div>
            {sessionEntries.map((entry, idx) => (
              <div
                key={entry.sessionKey}
                ref={idx === 0 ? firstRowRef : undefined}
                onClick={() => onSelectSessionEntry?.(entry)}
                className="px-4 sm:px-5 py-2.5 grid grid-cols-1 md:grid-cols-[135px_minmax(0,1.5fr)_minmax(0,1fr)_110px_115px_80px] items-center gap-1.5 md:gap-3 hover:bg-orange-50/40 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-extrabold text-slate-900">NV {entry.nv}</span>
                  <CanalBadge canal={entry.canal} />
                  {entry.urgente && <span className="text-[10px]">🚨</span>}
                </div>
                <div className="text-[12.5px] font-semibold text-slate-700 truncate">
                  {entry.cliente || '—'}
                </div>
                <div className="text-[11.5px] text-slate-500 truncate">
                  {entry.tipoNv || 'Sin clasificar'}
                </div>
                <div className="text-[11.5px] font-semibold text-slate-600">
                  {entry.fechaCompromiso || '—'}
                </div>
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: colorFor(entry.estado) }}
                    />
                    {entry.estado}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 md:text-right">{entry.hora}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
