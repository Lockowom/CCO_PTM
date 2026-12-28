import { supabase } from '../../supabase';

// Mensajes de la base pensados para el usuario final. Cualquier otro error se
// reemplaza por un texto genérico para no exponer detalles internos.
const KNOWN_PREFIXES = [
  'Usuario no habilitado',
  'Sin permiso',
  'Tu usuario no está vinculado',
  'Los envíos desde la APK',
  'Demasiados envios',
  'La rendicion debe',
  'La descripcion',
  'Fecha invalida',
  'Monto invalido',
  'Categoria/subcategoria',
  'Tipo de documento',
  'Numero de documento',
  'Tecnico no registrado',
  'Rendición no encontrada',
  'Evidencia inválida',
  'La evidencia no fue subida',
  'Se alcanzó el máximo',
  'Ticket de Postventa',
  'La rendición ya fue',
  'Esta rendición ya'
];

export function friendlyError(error) {
  const message = String(error?.message || error || '');
  if (/invalid login credentials/i.test(message)) return 'Correo o clave incorrectos.';
  if (/email not confirmed/i.test(message)) return 'El correo aún no está confirmado.';
  if (/failed to fetch|network|load failed/i.test(message))
    return 'Sin conexión con CCO. Revisa tu internet e intenta nuevamente.';
  if (KNOWN_PREFIXES.some((prefix) => message.startsWith(prefix))) return message;
  return 'No se pudo completar la operación. Intenta nuevamente.';
}

export function isAccessError(error) {
  return (
    error?.code === '42501' ||
    /^(Usuario no habilitado|Sin permiso|Tu usuario no está vinculado)/.test(
      String(error?.message || '')
    )
  );
}

async function rpc(name, params = {}) {
  const { data, error } = await supabase.rpc(name, params);
  if (error) throw error;
  return data;
}

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif'
};

export const rendicionesApp = {
  bootstrap: () => rpc('rendicion_app_bootstrap'),
  crear: (payload) => rpc('rendicion_app_crear', { p_payload: payload }),
  agregarItems: (rendicionId, items) =>
    rpc('rendicion_app_agregar_items', { p_rendicion_id: rendicionId, p_items: items }),
  finalizar: (rendicionId) => rpc('rendicion_app_finalizar', { p_rendicion_id: rendicionId }),
  misRendiciones: (limit = 50) => rpc('rendicion_app_mis_rendiciones', { p_limit: limit }),

  async detalle(id) {
    const data = await rpc('rendicion_app_detalle', { p_id: id });
    const fotos = Array.isArray(data?.fotos) ? data.fotos : [];
    if (!fotos.length) return { ...data, fotos: [] };
    const { data: signed, error } = await supabase.storage
      .from('rendicion-evidencias')
      .createSignedUrls(
        fotos.map((f) => f.storage_path),
        600
      );
    if (error) throw error;
    const urlByPath = Object.fromEntries((signed || []).map((s) => [s.path, s.signedUrl]));
    return {
      ...data,
      fotos: fotos.map(({ storage_path, ...f }) => ({ ...f, url: urlByPath[storage_path] || '' }))
    };
  },

  async subirFoto(reportId, itemId, file) {
    const ext = EXT_BY_MIME[file?.type];
    if (!ext) throw new Error('Evidencia inválida');
    const path = `${reportId}/${itemId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from('rendicion-evidencias')
      .upload(path, file, { contentType: file.type, upsert: false, cacheControl: '3600' });
    if (error) throw error;
    return rpc('rendicion_app_registrar_foto', {
      p_rendicion_id: reportId,
      p_item_id: itemId,
      p_path: path
    });
  },

  adminCapacidad: () => rpc('rendicion_app_admin_capacidad'),

  adminListar: (limit = 120) => rpc('rendicion_app_admin_listar', { p_limit: limit }),

  async adminEliminar(id) {
    const res = await rpc('rendicion_app_admin_eliminar', { p_id: id });
    const paths = Array.isArray(res?.storage_paths) ? res.storage_paths.filter(Boolean) : [];
    if (paths.length > 0) {
      await supabase.storage
        .from('rendicion-evidencias')
        .remove(paths)
        .catch(() => {});
    }
    return res;
  }
};

/**
 * Crea la rendición (cerrada o abierta para actividad multi-día) y luego sube sus fotos.
 */
export async function enviarRendicion(form, api = rendicionesApp) {
  const payload = {
    ...(form.solicitante_tecnico_id ? { solicitante_tecnico_id: form.solicitante_tecnico_id } : {}),
    ...(form.ticket_id ? { ticket_id: form.ticket_id } : {}),
    ...(form.mantener_abierta ? { mantener_abierta: true } : {}),
    items: form.items.map(({ photos: _photos, ...item }) => ({ ...item }))
  };
  const report = await api.crear(payload);
  const itemMap = Object.fromEntries((report.items || []).map((i) => [i.client_id, i.id]));
  let failed = 0;
  for (const item of form.items) {
    for (const photo of item.photos || []) {
      try {
        await api.subirFoto(report.id, itemMap[item.client_id], photo);
      } catch {
        failed += 1;
      }
    }
  }
  return { report, failed };
}

/**
 * Agrega nuevos gastos y fotografías a una rendición que sigue en estado 'Abierta'.
 */
export async function agregarGastosRendicion(rendicionId, items, api = rendicionesApp) {
  const cleanItems = items.map(({ photos: _photos, ...item }) => ({ ...item }));
  const report = await api.agregarItems(rendicionId, cleanItems);
  const itemIds = Array.isArray(report?.item_ids) ? report.item_ids : [];
  let failed = 0;
  for (let idx = 0; idx < items.length; idx += 1) {
    const targetItemId = itemIds[idx];
    if (!targetItemId) continue;
    for (const photo of items[idx].photos || []) {
      try {
        await api.subirFoto(rendicionId, targetItemId, photo);
      } catch {
        failed += 1;
      }
    }
  }
  return { report, failed };
}
