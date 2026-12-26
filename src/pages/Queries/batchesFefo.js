// Utilidades FEFO (First Expired, First Out), búsqueda completa y exportación CSV
// para el módulo Lotes y Series (Batches.jsx).

/**
 * Parsea fechas de vencimiento en formatos habituales de Softland / Excel / ISO:
 * - YYYY-MM-DD (o ISO completo YYYY-MM-DDTHH:mm:ss...)
 * - DD-MM-YYYY o DD/MM/YYYY
 * Devuelve Date al mediodía local para evitar desfases de zona horaria, o null.
 */
export function parseExpiryDate(raw) {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : new Date(raw.getFullYear(), raw.getMonth(), raw.getDate(), 12, 0, 0);
  }
  const s = String(raw).trim();
  if (!s || s === '-' || s.toLowerCase() === 'n/a') return null;

  // YYYY-MM-DD (con o sin hora)
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return new Date(y, mo - 1, d, 12, 0, 0);
    }
  }

  // DD-MM-YYYY o DD/MM/YYYY
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return new Date(y, mo - 1, d, 12, 0, 0);
    }
  }

  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime())
    ? null
    : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0);
}

/**
 * Evalúa el estado FEFO de un vencimiento respecto a hoy:
 * - expired:  < 0 días (vencido)
 * - critical: 0..30 días
 * - warning:  31..90 días
 * - ok:       > 90 días
 * - none:     sin fecha válida
 */
export function getFefoStatus(rawDate, now = new Date()) {
  const exp = parseExpiryDate(rawDate);
  if (!exp) {
    return { level: 'none', daysLeft: null, label: 'Sin vencimiento', shortLabel: '—', date: null };
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const daysLeft = Math.round((exp.getTime() - today.getTime()) / 86400000);

  if (daysLeft < 0) {
    const abs = Math.abs(daysLeft);
    return {
      level: 'expired',
      daysLeft,
      label: `Vencido hace ${abs}d`,
      shortLabel: `Vencido (${abs}d)`,
      date: exp
    };
  }
  if (daysLeft === 0) {
    return {
      level: 'critical',
      daysLeft: 0,
      label: 'Vence hoy',
      shortLabel: 'Vence hoy',
      date: exp
    };
  }
  if (daysLeft <= 30) {
    return {
      level: 'critical',
      daysLeft,
      label: `Crítico · ${daysLeft}d`,
      shortLabel: `${daysLeft}d`,
      date: exp
    };
  }
  if (daysLeft <= 90) {
    return {
      level: 'warning',
      daysLeft,
      label: `Por vencer · ${daysLeft}d`,
      shortLabel: `${daysLeft}d`,
      date: exp
    };
  }
  return {
    level: 'ok',
    daysLeft,
    label: `Vigente · ${daysLeft}d`,
    shortLabel: `${daysLeft}d`,
    date: exp
  };
}

export function sortRowsFefo(rows) {
  return [...(rows || [])].sort((a, b) => {
    const da = parseExpiryDate(a?.fecha_vencimiento);
    const db = parseExpiryDate(b?.fecha_vencimiento);
    if (!da && !db) return 0;
    if (!da) return 1;
    if (!db) return -1;
    return da.getTime() - db.getTime();
  });
}

const SEARCHABLE_FIELDS_BY_TAB = {
  partidas: [
    'codigo_producto',
    'producto',
    'descripcion',
    'unidad_medida',
    'partida',
    'fecha_vencimiento',
    'disponible',
    'reserva',
    'transitoria',
    'consignacion',
    'stock_total'
  ],
  series: [
    'codigo_producto',
    'producto',
    'descripcion',
    'unidad_medida',
    'serie',
    'disponible',
    'reserva',
    'transitoria',
    'consignacion',
    'stock_total'
  ],
  farmapack: ['codigo_producto', 'producto', 'descripcion', 'lote', 'fecha_vencimiento', 'disponible', 'estado'],
  pesos: ['codigo_producto', 'descripcion', 'peso_unitario', 'largo', 'ancho', 'alto']
};

export function matchesSubFilter(row, tabId, rawFilter) {
  const q = String(rawFilter || '').trim().toLowerCase();
  if (!q) return true;
  const fields = SEARCHABLE_FIELDS_BY_TAB[tabId] || Object.keys(row || {});
  return fields.some((key) => String(row?.[key] ?? '').toLowerCase().includes(q));
}

export const EXPORT_COLUMNS_BY_TAB = {
  partidas: [
    { header: 'Código SKU', get: (r) => r.codigo_producto || '' },
    { header: 'Producto', get: (r) => r.producto || r.descripcion || '' },
    { header: 'Unidad', get: (r) => r.unidad_medida || '' },
    { header: 'Partida / Lote', get: (r) => r.partida || '' },
    { header: 'Vencimiento', get: (r) => r.fecha_vencimiento || '' },
    { header: 'Estado FEFO', get: (r) => getFefoStatus(r.fecha_vencimiento).label },
    { header: 'Disponible', get: (r) => r.disponible ?? 0 },
    { header: 'Reserva', get: (r) => r.reserva ?? 0 },
    { header: 'Tránsito', get: (r) => r.transitoria ?? 0 },
    { header: 'Consignación', get: (r) => r.consignacion ?? 0 },
    { header: 'Stock Total', get: (r) => r.stock_total ?? 0 }
  ],
  series: [
    { header: 'Código SKU', get: (r) => r.codigo_producto || '' },
    { header: 'Producto', get: (r) => r.producto || r.descripcion || '' },
    { header: 'Unidad', get: (r) => r.unidad_medida || '' },
    { header: 'Serie (SN)', get: (r) => r.serie || '' },
    { header: 'Disponible', get: (r) => r.disponible ?? 0 },
    { header: 'Reserva', get: (r) => r.reserva ?? 0 },
    { header: 'Tránsito', get: (r) => r.transitoria ?? 0 },
    { header: 'Consignación', get: (r) => r.consignacion ?? 0 },
    { header: 'Stock Total', get: (r) => r.stock_total ?? 0 }
  ],
  farmapack: [
    { header: 'Código SKU', get: (r) => r.codigo_producto || '' },
    { header: 'Producto', get: (r) => r.producto || r.descripcion || '' },
    { header: 'Lote', get: (r) => r.lote || '' },
    { header: 'Vencimiento', get: (r) => r.fecha_vencimiento || '' },
    { header: 'Estado FEFO', get: (r) => getFefoStatus(r.fecha_vencimiento).label },
    { header: 'Disponible', get: (r) => r.disponible ?? 0 },
    { header: 'Estado', get: (r) => r.estado || '' }
  ],
  pesos: [
    { header: 'Código SKU', get: (r) => r.codigo_producto || '' },
    { header: 'Descripción', get: (r) => r.descripcion || '' },
    { header: 'Peso Unitario (kg)', get: (r) => r.peso_unitario ?? '' },
    { header: 'Largo (cm)', get: (r) => r.largo ?? '' },
    { header: 'Ancho (cm)', get: (r) => r.ancho ?? '' },
    { header: 'Alto (cm)', get: (r) => r.alto ?? '' },
    { header: 'Actualizado', get: (r) => r.updated_at || '' }
  ]
};
