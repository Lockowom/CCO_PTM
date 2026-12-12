import Dexie from 'dexie';
import { getCurrentUserId } from '../../../lib/syncManager';
import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';

// Base independiente de la cola genérica: nunca procesa RPC ni borra por antigüedad.
const draftDb = new Dexie('CCO_LocationObservationDrafts');
draftDb.version(1).stores({ drafts: 'id, userId, createdAt' });

async function requireOwner() {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('No hay una sesión identificable. No se puede acceder a los borradores.');
  return userId;
}

export async function listLocationDrafts() {
  const userId = await requireOwner();
  const drafts = await draftDb.drafts.where('userId').equals(userId).toArray();
  return drafts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createLocationDraft(values) {
  const userId = await requireOwner();
  const location = String(values.location || '').trim().toUpperCase();
  const note = String(values.note || '').trim();
  const unit = String(values.unit || '').trim().toUpperCase();
  const sku = String(values.sku || '').trim().toUpperCase();
  const batch = String(values.batch || '').trim();
  const serial = String(values.serial || '').trim();
  const status = values.status;
  if (!location || location.length > 100 || !note || note.length > 2000 || unit.length > 100 || sku.length > 100 || batch.length > 200 || serial.length > 200 || !['PENDIENTE', 'EN_REVISION', 'VERIFICADO', 'CON_DIFERENCIAS'].includes(status)) throw new Error('Completa ubicación, estado y observación con datos válidos.');
  if (!globalThis.crypto?.randomUUID) throw new Error('Este dispositivo no permite crear un identificador seguro para el borrador.');
  const draft = { id: globalThis.crypto.randomUUID(), userId, location, note, unit, sku, batch, serial, status, createdAt: new Date().toISOString(), lastError: null };
  await draftDb.drafts.add(draft);
  return draft;
}

export async function sendLocationDraft(id) {
  const userId = await requireOwner();
  const draft = await draftDb.drafts.get(id);
  if (!draft || draft.userId !== userId) throw new Error('El borrador no está disponible para esta sesión.');
  if (!navigator.onLine) throw new Error('Sin conexión. El borrador permanece en el dispositivo.');
  try {
    const location = await withTimeout(supabase.from('wms_ubicaciones_maestras').select('id').eq('ubicacion', draft.location).maybeSingle(), { label: 'Ubicación de borrador' });
    if (location.error) throw location.error;
    if (!location.data) throw new Error('Ubicación no encontrada en el catálogo; conserva el borrador para revisión.');
    let unitId = null;
    if (draft.unit) {
      const unit = await withTimeout(supabase.from('wms_unidades_logisticas_registro').select('id').eq('codigo', draft.unit).maybeSingle(), { label: 'Unidad de borrador' });
      if (unit.error) throw unit.error;
      if (!unit.data) throw new Error('Unidad logística no encontrada; conserva el borrador para revisión.');
      unitId = unit.data.id;
    }
    const row = { id: draft.id, ubicacion_id: location.data.id, unidad_id: unitId, codigo_sku: draft.sku || null, partida: draft.batch || null, serie: draft.serial || null, estado: draft.status, observacion: draft.note, creado_por: userId };
    // INSERT con UUID estable; nunca se usa UPSERT para no sobrescribir historia.
    const inserted = await withTimeout(supabase.from('wms_ubicacion_observaciones').insert(row), { label: 'Envío de observación' });
    if (inserted.error) {
      // Si se perdió la respuesta, solo se reconoce éxito ante igualdad exacta.
      const existing = await withTimeout(supabase.from('wms_ubicacion_observaciones').select('id,ubicacion_id,unidad_id,codigo_sku,partida,serie,estado,observacion,creado_por').eq('id', draft.id).maybeSingle(), { label: 'Confirmación de observación' });
      if (existing.error || !existing.data || Object.keys(row).some((field) => existing.data[field] !== row[field])) throw inserted.error;
    }
    // Comprobar nuevamente la identidad antes de eliminar datos locales.
    if ((await requireOwner()) !== userId) throw new Error('Cambió la sesión: el borrador se conserva en el dispositivo.');
    await draftDb.drafts.delete(id);
  } catch (error) {
    await draftDb.drafts.update(id, { lastError: error?.message || 'No se pudo sincronizar.' });
    throw error;
  }
}

// Envío explícito, secuencial y acotable. Los errores permanecen en cada borrador.
export async function sendLocationDraftBatch({ shouldStop, onProgress } = {}) {
  const owner = await requireOwner();
  if (!navigator.onLine) throw new Error('Sin conexión. Los borradores permanecen en el dispositivo.');
  const drafts = await listLocationDrafts();
  const result = { total: drafts.length, sent: 0, failed: 0, processed: 0, stopped: false };
  for (const draft of drafts) {
    if (shouldStop?.() || !navigator.onLine || (await requireOwner()) !== owner) { result.stopped = true; break; }
    try { await sendLocationDraft(draft.id); result.sent += 1; }
    catch (_) { result.failed += 1; }
    result.processed += 1;
    onProgress?.({ ...result });
  }
  return result;
}
