const present = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const fechaValida = (v) => {
  const text = String(v ?? '').trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const local = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!iso && !local) return false;
  const year = Number(iso ? iso[1] : local[3]);
  const month = Number(iso ? iso[2] : local[2]);
  const day = Number(iso ? iso[3] : local[1]);
  if (year < 100 || year > 9999) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

// Recibe los valores efectivos del formulario o de la ficha, sin mutarlos.
export function requisitosEntrega(values = {}) {
  const missing = [];
  if (!present(values.valorFactura) || !/^-?\d+(?:\.\d+)?$/.test(String(values.valorFactura).trim()) || !Number.isFinite(Number(values.valorFactura))) missing.push('Valor factura');
  const bultos = Number(values.bultos);
  if (!present(values.bultos) || !/^\d+$/.test(String(values.bultos).trim()) || !Number.isSafeInteger(bultos) || bultos <= 0) missing.push('Bultos (número entero positivo)');
  if (!fechaValida(values.fechaFacturacion)) missing.push('Fecha de facturación válida');
  if (!fechaValida(values.fechaDespacho)) missing.push('Fecha de despacho válida');
  if (!/\d/.test(String(values.factura ?? '')) && !/\d/.test(String(values.guia ?? ''))) missing.push('Número de factura o guía');
  return missing;
}

export function problemaEntrega(values) {
  if (String(values?.estado ?? '').trim().toLowerCase() !== 'entregado') return null;
  const missing = requisitosEntrega(values);
  return missing.length ? {
    field: 'estado', code: 'ENTREGA_DATOS_REQUERIDOS', faltantes: missing,
    message: `Para marcar como Entregado completa: ${missing.join(', ')}.`
  } : null;
}

export function faltantesEntregaServidor(message) {
  const match = String(message ?? '').match(/Para marcar como Entregado completa:\s*(.+?)\.?$/i);
  return match ? match[1].split(/,\s*/).filter(Boolean) : null;
}
