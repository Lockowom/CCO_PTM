import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';
import { executeLocationCommand } from './locationCommandQueue';

const unwrap = ({ data, error }) => { if (error) throw error; return data; };

async function readTraceability(params) {
  const data = unwrap(await withTimeout(supabase.rpc('ubicaciones_consultar_trazabilidad', params), { label: 'Trazabilidad de ubicaciones' }));
  return { state: data?.state || null, items: data?.items || [], observations: data?.observations || [], events: data?.events || [] };
}

export const readUnitOperationalState = (unitId) => readTraceability({ p_unidad_id: unitId, p_ubicacion_id: null });
export const readLocationOperationalState = (locationId) => readTraceability({ p_unidad_id: null, p_ubicacion_id: locationId });

export async function operateUnit(command) {
  return executeLocationCommand('ubicaciones_operar_unidad', command);
}

export async function operateLocationDetail(command) {
  return executeLocationCommand('ubicaciones_operar_detalle', command);
}

export async function createUnit(command) {
  return executeLocationCommand('ubicaciones_crear_unidad', command);
}
