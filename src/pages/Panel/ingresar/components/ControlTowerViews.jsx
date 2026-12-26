import { memo } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, Clock, PauseCircle, Truck } from 'lucide-react';
import CanalBadge from './CanalBadge';
import OrangeAsociada from './OrangeAsociada';
import { colorFor, SHIPPING_SUBESTADOS } from '../ingresarService';

const soloFecha = (v) => (v ? String(v).slice(0, 10) : '');

export function hoyChileIso() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function addBusinessDays(start, days) {
  const r = new Date(start);
  let added = 0;
  const dow = r.getDay();
  if (dow === 0) r.setDate(r.getDate() + 1);
  else if (dow === 6) r.setDate(r.getDate() + 2);
  while (added < days) {
    r.setDate(r.getDate() + 1);
    const d = r.getDay();
    if (d !== 0 && d !== 6) added++;
  }
  return r;
}

function calcCompromisoFallback(aprob, aprobReal) {
  const base = soloFecha(aprobReal) || soloFecha(aprob);
  if (!base) return '';
  const d = new Date(`${base}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  const r = addBusinessDays(d, 2);
  return `${r.getFullYear()}-${String(r.getMonth() + 1).padStart(2, '0')}-${String(r.getDate()).padStart(2, '0')}`;
}

export function computeSlaMeta(item, todayIso) {
  const estado = String(item?.estado || '');
  const comp =
    soloFecha(item?.fechaCompromiso) ||
    calcCompromisoFallback(item?.fechaAprobacion, item?.fechaAprobacionReal);

  if (item?.shippingSubestado) {
    const subLabel =
      SHIPPING_SUBESTADOS.find((s) => s.value === item.shippingSubestado)?.label ||
      item.shippingSubestado;
    return {
      status: 'pausada',
      label: 'Pausada',
      subLabel,
      date: comp,
      borderColor: '#7c3aed',
      pillBg: 'bg-violet-50 border-violet-200 text-violet-700',
      daysDiff: null
    };
  }

  if (estado === 'Entregado') {
    return {
      status: 'entregada',
      label: 'Entregada',
      date: comp,
      borderColor: '#10b981',
      pillBg: 'bg-emerald-50 border-emerald-200 text-emerald-700',
      daysDiff: 0
    };
  }

  if (!comp) {
    return {
      status: 'sin_fecha',
      label: 'Sin comp.',
      date: '',
      borderColor: '#cbd5e1',
      pillBg: 'bg-slate-50 border-slate-200 text-slate-500',
      daysDiff: null
    };
  }

  const todayMs = new Date(`${todayIso}T12:00:00`).getTime();
  const compMs = new Date(`${comp}T12:00:00`).getTime();
  const diff = Math.round((compMs - todayMs) / 86400000);

  if (diff < 0) {
    return {
      status: 'vencida',
      label: `Vencida ${Math.abs(diff)}d`,
      date: comp,
      borderColor: '#ef4444',
      pillBg: 'bg-red-50 border-red-200 text-red-700',
      daysDiff: diff
    };
  }
  if (diff === 0) {
    return {
      status: 'hoy',
      label: 'Vence hoy',
      date: comp,
      borderColor: '#f59e0b',
      pillBg: 'bg-amber-50 border-amber-200 text-amber-800',
      daysDiff: 0
    };
  }
  if (diff === 1) {
    return {
      status: 'manana',
      label: 'Mañana',
      date: comp,
      borderColor: '#fb923c',
      pillBg: 'bg-orange-50 border-orange-200 text-orange-700',
      daysDiff: 1
    };
  }
  return {
    status: 'ok',
    label: `En plazo · +${diff}d`,
    date: comp,
    borderColor: '#10b981',
    pillBg: 'bg-emerald-50 border-emerald-200 text-emerald-700',
    daysDiff: diff
  };
}

const CARRIER_PALETTES = [
  { bg: '#ecfdf5', border: '#a7f3d0', text: '#047857', dot: '#10b981' }, // emerald
  { bg: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8', dot: '#3b82f6' }, // blue
  { bg: '#fefce8', border: '#fde047', text: '#a16207', dot: '#eab308' }, // amber
  { bg: '#fff7ed', border: '#fed7aa', text: '#c2410c', dot: '#f97316' }, // orange
  { bg: '#eef2ff', border: '#c7d2fe', text: '#4338ca', dot: '#6366f1' }, // indigo
  { bg: '#fdf2f8', border: '#fbcfe8', text: '#be185d', dot: '#ec4899' }, // pink
  { bg: '#f0fdfa', border: '#99f6e4', text: '#0f766e', dot: '#14b8a6' }, // teal
  { bg: '#faf5ff', border: '#e9d5ff', text: '#7e22ce', dot: '#a855f7' } // purple
];

export function getTransportTheme(name) {
  const raw = String(name || '').trim();
  if (!raw) {
    return { bg: '#fffbeb', border: '#fde68a', text: '#b45309', dot: '#f59e0b' };
  }
  const low = raw.toLowerCase();
  if (low.includes('starken') || low.includes('turbus')) return CARRIER_PALETTES[0];
  if (low.includes('blue')) return CARRIER_PALETTES[1];
  if (low.includes('chilexpress') || low.includes('dhl')) return CARRIER_PALETTES[2];
  if (low.includes('ptm') || low.includes('propio') || low.includes('camion') || low.includes('furgon'))
    return CARRIER_PALETTES[3];
  if (low.includes('pullman') || low.includes('fedex')) return CARRIER_PALETTES[4];
  if (low.includes('retiro') || low.includes('cliente')) return CARRIER_PALETTES[7];

  let hash = 0;
  for (let idx = 0; idx < low.length; idx++) {
    hash = (hash * 31 + low.charCodeAt(idx)) % CARRIER_PALETTES.length;
  }
  return CARRIER_PALETTES[Math.abs(hash) % CARRIER_PALETTES.length];
}

export function TransportBadge({ transportista, estado, compact = false }) {
  const nombre = String(transportista || '').trim();
  const isEnRuta = estado === 'En Ruta';
  if (!nombre && !isEnRuta) return null;

  const theme = getTransportTheme(nombre);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border font-bold max-w-full ${
        compact ? 'px-2 py-0.5 text-[10.5px]' : 'px-2.5 py-1 text-[11px]'
      }`}
      style={{
        backgroundColor: theme.bg,
        borderColor: theme.border,
        color: theme.text
      }}
      title={nombre ? `Transporte: ${nombre}` : 'En Ruta sin transporte asignado'}
    >
      <Truck size={compact ? 11 : 12} className="shrink-0" />
      <span className="truncate">{nombre || 'Sin transporte'}</span>
    </span>
  );
}

const FLOW_ORDER = ['En Proceso', 'Shipping', 'En Ruta', 'Entregado'];

function MiniFlowSteps({ estado }) {
  const idx = FLOW_ORDER.indexOf(estado);
  if (idx < 0) return null;
  return (
    <span className="inline-flex items-center gap-1" title={`Etapa ${idx + 1} de 4: ${estado}`}>
      {FLOW_ORDER.map((step, i) => {
        const done = i < idx;
        const current = i === idx;
        return (
          <span
            key={step}
            className="h-1.5 rounded-full transition-all"
            style={{
              width: current ? 14 : 6,
              backgroundColor: current
                ? colorFor(estado)
                : done
                  ? '#10b981'
                  : '#e2e8f0'
            }}
          />
        );
      })}
    </span>
  );
}

function SlaBadge({ sla, showDate = true }) {
  const Icon =
    sla.status === 'vencida'
      ? AlertCircle
      : sla.status === 'pausada'
        ? PauseCircle
        : sla.status === 'entregada' || sla.status === 'ok'
          ? CheckCircle2
          : Clock;
  return (
    <span className="inline-flex flex-col items-start lg:items-end gap-0.5">
      <span
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${sla.pillBg}`}
      >
        <Icon size={11} className="shrink-0" />
        {sla.label}
      </span>
      {showDate && sla.date && (
        <span className="text-[10px] font-medium text-slate-400 whitespace-nowrap">
          Comp: {sla.date}
        </span>
      )}
    </span>
  );
}

// ── 1) Vista Compacta (Torre de Control en columnas) ────────────────────────
export const NvCompactRow = memo(function NvCompactRow({ i, onOpen, todayIso }) {
  const sla = computeSlaMeta(i, todayIso);
  const isEnRuta = i.estado === 'En Ruta';

  return (
    <div
      onClick={() => onOpen(i)}
      className={`group relative overflow-hidden rounded-xl border bg-white hover:border-orange-300 hover:shadow-[0_6px_18px_-12px_rgba(15,23,42,0.3)] transition-all cursor-pointer ${
        i.urgente ? 'border-red-300 bg-red-50/15' : 'border-slate-200/90'
      }`}
      style={{ borderLeftWidth: 4, borderLeftColor: sla.borderColor }}
    >
      <div className="px-3.5 py-2.5 grid grid-cols-1 lg:grid-cols-[170px_minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_122px_138px_18px] items-center gap-2 lg:gap-3">
        {/* Col 1: Folio + Canal */}
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="text-[13.5px] font-extrabold text-slate-900 tracking-tight whitespace-nowrap">
            NV {i.nv}
          </span>
          <CanalBadge canal={i.canal} />
          {String(i.canal).toLowerCase() === 'varios' && (
            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-700 truncate max-w-[110px]">
              {i.variosTipo || 'Varios'}
            </span>
          )}
          {i.urgente && (
            <span className="text-[11px]" title="Urgente">
              🚨
            </span>
          )}
        </div>

        {/* Col 2: Cliente + Vendedor */}
        <div className="min-w-0">
          <div className="text-[12.5px] font-semibold text-slate-800 truncate">
            {i.cliente || '—'}
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            {i.vendedor || 'Sin vendedor'}
            {i.fechaAprobacionReal || i.fechaAprobacion
              ? ` · Aprob ${i.fechaAprobacionReal || i.fechaAprobacion}`
              : ''}
          </div>
        </div>

        {/* Col 3: Tipo N.V. + Orange asociada */}
        <div className="min-w-0 flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-600 truncate">
            {i.tipoNv || 'Sin clasificar'}
          </span>
          {i.canal === 'ptm' && i.nvOrangeAsociada && (
            <span className="inline-flex">
              <OrangeAsociada numero={i.nvOrangeAsociada} />
            </span>
          )}
        </div>

        {/* Col 4: Transporte + Guía/Factura */}
        <div className="min-w-0 flex flex-col items-start gap-1">
          {(i.transportista || isEnRuta) && (
            <TransportBadge transportista={i.transportista} estado={i.estado} compact />
          )}
          {(i.guia || i.factura) && (
            <span className="text-[10.5px] text-slate-400 truncate max-w-full">
              {i.guia ? `Guía ${i.guia}` : ''}
              {i.guia && i.factura ? ' · ' : ''}
              {i.factura ? `Fact ${i.factura}` : ''}
            </span>
          )}
          {!i.transportista && !isEnRuta && !i.guia && !i.factura && (
            <span className="text-[10.5px] text-slate-300">—</span>
          )}
        </div>

        {/* Col 5: SLA / Compromiso */}
        <div className="flex lg:justify-end">
          <SlaBadge sla={sla} />
        </div>

        {/* Col 6: Estado + Mini-progreso */}
        <div className="flex lg:flex-col items-center lg:items-end justify-between gap-1">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-50 border border-slate-200/80 text-slate-700 whitespace-nowrap">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colorFor(i.estado) }} />
            {i.estado}
          </span>
          <MiniFlowSteps estado={i.estado} />
        </div>

        {/* Col 7: Chevron */}
        <ChevronRight
          size={16}
          className="hidden lg:block text-slate-300 group-hover:text-orange-500 group-hover:translate-x-0.5 transition-all shrink-0"
        />
      </div>
    </div>
  );
});

// ── 2) Vista Tarjetas (Grid 2 columnas en desktop, sin huecos vacíos) ───────
export const NvCardItem = memo(function NvCardItem({ i, onOpen, todayIso }) {
  const sla = computeSlaMeta(i, todayIso);
  const isEnRuta = i.estado === 'En Ruta';

  return (
    <div
      onClick={() => onOpen(i)}
      className={`group rounded-2xl border bg-white p-3.5 hover:border-orange-300 hover:shadow-[0_10px_24px_-16px_rgba(15,23,42,0.3)] transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
        i.urgente ? 'border-red-300 bg-red-50/15' : 'border-slate-200/90'
      }`}
      style={{ borderLeftWidth: 4, borderLeftColor: sla.borderColor }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[14px] font-extrabold text-slate-900">NV {i.nv}</span>
            <CanalBadge canal={i.canal} />
            {String(i.canal).toLowerCase() === 'varios' && (
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                {i.variosTipo || 'Sin especificar'}
              </span>
            )}
            {i.urgente && <span className="text-[11px]">🚨</span>}
          </div>
          <div className="text-[12.5px] font-semibold text-slate-700 truncate mt-1">
            {i.cliente || '—'}
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            {i.vendedor || 'Sin vendedor'} · {i.tipoNv || 'Sin clasificar'}
          </div>
        </div>
        <SlaBadge sla={sla} />
      </div>

      <div className="flex items-center flex-wrap gap-1.5">
        {i.canal === 'ptm' && i.nvOrangeAsociada && <OrangeAsociada numero={i.nvOrangeAsociada} />}
        {(i.transportista || isEnRuta) && (
          <TransportBadge transportista={i.transportista} estado={i.estado} compact />
        )}
        {(i.guia || i.factura) && (
          <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
            {i.guia ? `Guía ${i.guia}` : ''}
            {i.guia && i.factura ? ' · ' : ''}
            {i.factura ? `Fact ${i.factura}` : ''}
          </span>
        )}
      </div>

      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
          <span className="w-2 h-2 rounded-full" style={{ background: colorFor(i.estado) }} />
          {i.estado}
        </span>
        <div className="flex items-center gap-2">
          <MiniFlowSteps estado={i.estado} />
          <ChevronRight
            size={15}
            className="text-slate-300 group-hover:text-orange-500 transition-colors"
          />
        </div>
      </div>
    </div>
  );
});

// ── 3) Vista Kanban (3 columnas: En Proceso | Shipping | En Ruta) ───────────
const KANBAN_COLS = [
  { estado: 'En Proceso', accent: '#f59e0b', bg: 'bg-amber-50/40' },
  { estado: 'Shipping', accent: '#0d9488', bg: 'bg-teal-50/40' },
  { estado: 'En Ruta', accent: '#2563eb', bg: 'bg-blue-50/40' }
];

export const NvKanbanBoard = memo(function NvKanbanBoard({ items, onOpen, todayIso }) {
  const byEstado = {
    'En Proceso': [],
    Shipping: [],
    'En Ruta': []
  };
  items.forEach((item) => {
    if (byEstado[item.estado]) byEstado[item.estado].push(item);
  });

  // Resumen de transportes activos dentro de En Ruta
  const enRutaCarriers = Object.entries(
    byEstado['En Ruta'].reduce((acc, row) => {
      const key = String(row.transportista || '').trim() || 'Sin transporte';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 items-start">
      {KANBAN_COLS.map((col) => {
        const colItems = byEstado[col.estado] || [];
        return (
          <section
            key={col.estado}
            className={`rounded-2xl border border-slate-200/90 ${col.bg} overflow-hidden flex flex-col`}
          >
            <header className="px-3.5 py-3 bg-white border-b border-slate-200/80">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ background: col.accent }}
                  />
                  <h3 className="text-[13px] font-extrabold text-slate-900">{col.estado}</h3>
                </div>
                <span
                  className="inline-flex items-center justify-center min-w-[26px] px-2 py-0.5 rounded-full text-[11px] font-extrabold"
                  style={{ background: `${col.accent}18`, color: col.accent }}
                >
                  {colItems.length}
                </span>
              </div>

              {col.estado === 'En Ruta' && enRutaCarriers.length > 0 && (
                <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                  {enRutaCarriers.slice(0, 6).map(([carrier, count]) => {
                    const theme = getTransportTheme(carrier === 'Sin transporte' ? '' : carrier);
                    return (
                      <span
                        key={carrier}
                        className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold"
                        style={{
                          backgroundColor: theme.bg,
                          borderColor: theme.border,
                          color: theme.text
                        }}
                      >
                        <Truck size={10} />
                        {carrier} ({count})
                      </span>
                    );
                  })}
                </div>
              )}
            </header>

            <div className="p-2.5 space-y-2 max-h-[68vh] overflow-y-auto">
              {colItems.length === 0 ? (
                <div className="py-10 text-center text-[12px] text-slate-400">
                  Sin N.V. en {col.estado}
                </div>
              ) : (
                colItems.slice(0, 80).map((item) => {
                  const sla = computeSlaMeta(item, todayIso);
                  return (
                    <article
                      key={item.key}
                      onClick={() => onOpen(item)}
                      className="rounded-xl border border-slate-200/90 bg-white p-2.5 hover:border-orange-300 hover:shadow-sm transition-all cursor-pointer space-y-1.5"
                      style={{ borderLeftWidth: 3.5, borderLeftColor: sla.borderColor }}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[12.5px] font-extrabold text-slate-900 whitespace-nowrap">
                            NV {item.nv}
                          </span>
                          <CanalBadge canal={item.canal} />
                          {item.urgente && <span className="text-[10px]">🚨</span>}
                        </div>
                        <SlaBadge sla={sla} showDate={false} />
                      </div>
                      <div className="text-[11.5px] font-semibold text-slate-700 truncate">
                        {item.cliente || '—'}
                      </div>
                      <div className="flex items-center flex-wrap gap-1">
                        {(item.transportista || col.estado === 'En Ruta') && (
                          <TransportBadge
                            transportista={item.transportista}
                            estado={item.estado}
                            compact
                          />
                        )}
                        {item.canal === 'ptm' && item.nvOrangeAsociada && (
                          <OrangeAsociada numero={item.nvOrangeAsociada} />
                        )}
                      </div>
                      {(item.guia || sla.date) && (
                        <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
                          <span className="truncate">{item.guia ? `Guía ${item.guia}` : item.tipoNv || ''}</span>
                          {sla.date && <span className="whitespace-nowrap">Comp: {sla.date}</span>}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
              {colItems.length > 80 && (
                <div className="text-center text-[11px] font-semibold text-slate-400 py-2">
                  +{colItems.length - 80} N.V. más (usa el buscador o vista Compacta)
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
});
