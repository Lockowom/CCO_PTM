import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';
import { executeLocationCommand } from './locationCommandQueue';

export async function fetchDeclaredGeometry({ signal } = {}) {
  const rows = [];
  let after = null;
  for (;;) {
    let query = supabase.from('wms_ubicacion_geometria_actual').select('id,ubicacion_id,zona,x_cm,y_cm,z_cm,largo_cm,ancho_cm,alto_cm,giro_grados,nota,revision,creado_en,creado_por').order('ubicacion_id').limit(300);
    if (after) query = query.gt('ubicacion_id', after);
    const { data, error } = await withTimeout(query, { signal, label: 'Geometría de ubicaciones' });
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 300) return rows;
    after = data[data.length - 1].ubicacion_id;
  }
}

export async function saveDeclaredGeometry(command) {
  return executeLocationCommand('ubicaciones_registrar_geometria', command);
}
