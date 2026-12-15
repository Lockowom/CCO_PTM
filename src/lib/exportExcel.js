import * as XLSX from 'xlsx';
import { saveReportBlob } from '../services/downloadService';

/**
 * Exporta una o varias hojas a un archivo .xlsx.
 *
 * @param {Object} params
 * @param {string} params.filename  Nombre base del archivo (sin extensión).
 * @param {Array<{name: string, rows: Array<Object>}>} params.sheets
 *        Lista de hojas. Cada `rows` es un arreglo de objetos planos
 *        (las claves se usan como encabezados de columna).
 */
export async function exportToExcel({ filename, sheets }) {
  const wb = XLSX.utils.book_new();

  (sheets || []).forEach((sheet, idx) => {
    const ws = XLSX.utils.json_to_sheet(sheet.rows || []);
    const formats = sheet.columnFormats || {};
    const range = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : null;
    if (range) {
      for (let column = range.s.c; column <= range.e.c; column++) {
        const header = ws[XLSX.utils.encode_cell({ r: range.s.r, c: column })]?.v;
        const format = formats[header];
        if (!format) continue;
        for (let row = range.s.r + 1; row <= range.e.r; row++) {
          const cell = ws[XLSX.utils.encode_cell({ r: row, c: column })];
          if (cell?.t === 'n') cell.z = format;
        }
      }
    }
    // Nombre de hoja: máx 31 chars, sin caracteres inválidos de Excel.
    const safeName = (sheet.name || `Hoja${idx + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  });

  const stamp = new Date().toISOString().slice(0, 10);
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return saveReportBlob(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    }),
    `${filename}_${stamp}.xlsx`,
    { label: 'Informe Excel' }
  );
}
