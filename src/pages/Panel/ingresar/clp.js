// Pesos chilenos no negativos, con hasta dos decimales cuando corresponda.
export function parseFacturaClp(input) {
  const text = String(input ?? '').trim().replace(/^\$\s*/, '');
  if (!text) return { value: '', error: '' };
  // La coma es decimal chilena; un formato ambiguo no se interpreta ni redondea.
  const match = text.match(/^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/);
  if (!match) return { error: 'Usa puntos para miles y coma para hasta dos decimales: 1.234,50.' };
  const digits = match[1].replace(/\./g, '').replace(/^0+(?=\d)/, '');
  const number = Number(digits);
  if (!Number.isSafeInteger(number)) return { error: 'El valor es demasiado grande.' };
  return { value: String(number) + (match[2] === undefined ? '' : `.${match[2]}`), error: '' };
}

export function formatFacturaClp(value) {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const fraction = String(value).match(/\.(\d+)$/)?.[1] || '';
  return new Intl.NumberFormat('es-CL', { minimumFractionDigits: fraction.length, maximumFractionDigits: 20 }).format(n);
}

// Excel recibe números, incluso cuando la API entrega un numeric como texto.
// No se interpretan cadenas ambiguas ni se redondean valores históricos.
export function facturaClpExcelValue(value) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : '';
  const text = String(value).trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return value;
  const n = Number(text);
  return Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : value;
}
