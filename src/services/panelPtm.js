// ── Info de la N.V. para Calidad · Salida y Post-Venta ──────────────────────
// Tras el cutover del Panel a CCO, la FUENTE DE VERDAD de las Notas de Venta es
// `tms_operaciones` EN EL MISMO proyecto Supabase de CCO. Antes esto leía un
// proyecto Supabase EXTERNO (el Panel en Vercel) con su anon key embebida en el
// bundle → se eliminó: (1) ya no se expone la llave de otro proyecto ni se envía
// PII cross-project, y (2) se leen datos EN VIVO (el externo quedó obsoleto tras
// el cutover). Usa el cliente CCO autenticado (sesión del usuario + RLS).
import { supabase } from '../supabase';

const OPERACIONES_READ_VIEW = 'tms_operaciones_vigentes';

const CAMPOS = [
  'nv_ptm', 'cliente', 'vendedor', 'factura', 'guia', 'transportista',
  'empresa_transporte', 'bultos', 'estado', 'tipo_despacho', 'urgente',
  'numero_envio', 'fecha_compromiso', 'fecha_despacho', 'centro_costo', 'division',
].join(', ');

// Normaliza la fila de operaciones a los campos que usa Calidad · Salida / Post-Venta.
export const mapNvPanel = (row) => (row ? {
  nv: String(row.nv_ptm ?? ''),
  cliente: row.cliente || '',
  vendedor: row.vendedor || '',
  factura: row.factura || '',
  guia: row.guia || '',
  transportista: row.transportista || row.empresa_transporte || '',
  bultos: row.bultos != null ? String(row.bultos) : '',
  estado: row.estado || '',
  tipoDespacho: row.tipo_despacho || '',
  urgente: !!row.urgente,
  numeroEnvio: row.numero_envio || '',
  fechaCompromiso: row.fecha_compromiso || '',
  fechaDespacho: row.fecha_despacho || '',
  centroCosto: row.centro_costo || '',
  division: row.division || '',
} : null);

// Busca una N.V (canal PTM) por número exacto en la operación viva. null si no existe.
export async function fetchNvPanel(nv) {
  const num = String(nv || '').replace(/[^0-9]/g, '');
  if (!num) return null;
  const { data, error } = await supabase
    .from(OPERACIONES_READ_VIEW)
    .select(CAMPOS)
    .eq('nv_ptm', Number(num))
    .order('fecha_estado', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  return mapNvPanel((data && data[0]) || null);
}

// Postventa requiere resolver el canal explícitamente para evitar asociar dos
// notas diferentes que compartan número. La consulta de Calidad sigue intacta.
export async function fetchNvPanelPorCanal(nv, canal) {
  const valor = String(nv || '').trim();
  if (!valor) return null;
  if (!['ptm', 'orange'].includes(canal)) throw new Error('Selecciona un canal válido.');
  if (canal === 'ptm' && !/^\d+$/.test(valor)) throw new Error('La N.V. PTM debe ser numérica.');
  if (canal === 'orange' && !/^[a-z0-9-]+$/i.test(valor)) throw new Error('La N.V. Orange contiene caracteres no válidos.');
  const columna = canal === 'orange' ? 'nv_orange' : 'nv_ptm';
  const { data, error } = await supabase
    .from(OPERACIONES_READ_VIEW)
    .select(`${CAMPOS}, nv_orange`)
    .eq(columna, canal === 'ptm' ? Number(valor) : valor)
    .order('fecha_estado', { ascending: false })
    .limit(2);
  if (error) throw new Error(error.message);
  if ((data || []).length > 1) throw new Error('Hay más de una N.V. con ese número y canal. Verifica la información en el Panel antes de asociarla.');
  const row = data?.[0];
  if (!row) return null;
  return { ...mapNvPanel(row), nv: String(row[columna] ?? ''), canal: canal === 'orange' ? 'Orange' : 'PTM', nvPtm: String(row.nv_ptm ?? ''), nvOrange: String(row.nv_orange ?? '') };
}
