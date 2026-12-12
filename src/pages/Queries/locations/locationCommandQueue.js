import Dexie from 'dexie';
import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';
import { getCurrentUserId } from '../../../lib/syncManager';

// Cola separada: solo RPC declarativas con idempotencia y sin operaciones de stock.
const queue = new Dexie('CCO_LocationCommands');
queue.version(1).stores({ commands: 'id,userId,status,createdAt' });
const allowed = new Set(['ubicaciones_crear_unidad', 'ubicaciones_crear_hallazgo', 'ubicaciones_evaluar_reglas', 'ubicaciones_importar_documento', 'ubicaciones_guardar_regla_operacional', 'ubicaciones_asignar_hallazgo', 'ubicaciones_operar_unidad', 'ubicaciones_operar_detalle', 'ubicaciones_registrar_geometria', 'ubicaciones_registrar_capacidad', 'ubicaciones_seguir_hallazgo', 'ubicaciones_registrar_verificacion']);
const stable = (value) => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])])) : value;
const fingerprint = (value) => JSON.stringify(stable(value));

async function ownerId() {
  const id = await getCurrentUserId();
  if (!id) throw new Error('No hay sesión identificable. La operación no se envió.');
  return id;
}

async function remember(rpc, command) {
  const userId = await ownerId();
  if (!allowed.has(rpc) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(command?.p_request_id || '')) throw new Error('Operación declarativa no autorizada o identificador inválido.');
  const id = command.p_request_id;
  await queue.transaction('rw', queue.commands, async () => {
    const existing = await queue.commands.get(id);
    if (existing) {
      if (existing.userId !== userId || existing.rpc !== rpc || fingerprint(existing.command) !== fingerprint(command)) throw new Error('El identificador ya pertenece a otra operación.');
      return;
    }
    await queue.commands.add({ id, userId, rpc, command, status: 'PENDING', createdAt: new Date().toISOString(), attempts: 0, error: null, leaseUntil: null, result: null });
  });
  return id;
}

export async function listLocationCommands() {
  const userId = await ownerId();
  const rows = await queue.commands.where('userId').equals(userId).toArray();
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function sendLocationCommand(id) {
  const userId = await ownerId();
  if (!navigator.onLine) throw new Error('Sin conexión. La operación permanece pendiente en este dispositivo.');
  let item;
  await queue.transaction('rw', queue.commands, async () => {
    item = await queue.commands.get(id);
    if (!item || item.userId !== userId || !allowed.has(item.rpc)) throw new Error('La operación no está disponible para esta sesión.');
    if (item.status === 'CONFIRMED') return;
    if (item.status === 'CONFLICT') throw new Error('Existe un conflicto. Revisa el estado remoto y prepara una operación nueva.');
    if (item.status === 'SENDING' && item.leaseUntil > Date.now()) throw new Error('Esta operación ya está en curso.');
    await queue.commands.update(id, { status: 'SENDING', leaseUntil: Date.now() + 60000, attempts: (item.attempts || 0) + 1, error: null });
  });
  if (item.status === 'CONFIRMED') return item.result;
  try {
    if ((await ownerId()) !== userId) throw new Error('Cambió la sesión; la operación no se enviará.');
    const { data, error } = await withTimeout(supabase.rpc(item.rpc, item.command), { label: 'Sincronización de Ubicaciones' });
    if (error) throw error;
    if ((await ownerId()) !== userId) throw new Error('Cambió la sesión. Revisa la confirmación con el usuario original.');
    await queue.commands.update(id, { status: 'CONFIRMED', result: data, leaseUntil: null, error: null });
    return data;
  } catch (err) {
    const status = err?.code === '40001' ? 'CONFLICT' : ['22023', '23505', '42501', 'P0002', '23502', '23503', '23514', '22P02'].includes(err?.code) ? 'REJECTED' : 'UNKNOWN';
    await queue.commands.update(id, { status, leaseUntil: null, error: String(err?.message || 'Resultado sin confirmar.').slice(0, 500) });
    throw err;
  }
}

export async function executeLocationCommand(rpc, command) {
  const userId = await ownerId();
  const id = await remember(rpc, { ...command, p_expected_actor: userId });
  return sendLocationCommand(id);
}

export async function forgetLocationCommand(id) {
  const userId = await ownerId();
  await queue.transaction('rw', queue.commands, async () => {
    const item = await queue.commands.get(id);
    if (!item || item.userId !== userId) throw new Error('La operación no está disponible para esta sesión.');
    if (item.status !== 'CONFIRMED') throw new Error('La operación debe conservarse hasta confirmar su persistencia en el servidor.');
    await queue.commands.delete(id);
  });
}
const conflictFields = {
  ubicaciones_operar_unidad: 'p_revision', ubicaciones_operar_detalle: 'p_revision',
  ubicaciones_registrar_geometria: 'p_base_revision', ubicaciones_registrar_capacidad: 'p_base_revision',
  ubicaciones_guardar_regla_operacional: 'p_revision', ubicaciones_seguir_hallazgo: 'p_base_evento_id', ubicaciones_asignar_hallazgo: 'p_base_id'
};
export async function inspectLocationConflict(id) {
  const userId = await ownerId(); const item = await queue.commands.get(id); const field = conflictFields[item?.rpc];
  if (!item || item.userId !== userId || item.status !== 'CONFLICT' || !field) throw new Error('Conflicto no disponible para revisión guiada.');
  let query;
  if (item.rpc === 'ubicaciones_operar_unidad' || item.rpc === 'ubicaciones_operar_detalle') {
    const args = item.rpc === 'ubicaciones_operar_unidad' ? { p_unidad_id: item.command.p_unidad_id } : { p_ubicacion_id: item.command.p_ubicacion_id };
    query = supabase.rpc('ubicaciones_consultar_trazabilidad', args);
  } else if (item.rpc === 'ubicaciones_registrar_geometria' || item.rpc === 'ubicaciones_registrar_capacidad') {
    query = supabase.from(item.rpc === 'ubicaciones_registrar_geometria' ? 'wms_ubicacion_geometria_actual' : 'wms_ubicacion_capacidad_actual').select('*').eq('ubicacion_id',item.command.p_ubicacion_id).maybeSingle();
  } else if (item.rpc === 'ubicaciones_guardar_regla_operacional') {
    query = supabase.from('wms_ubicacion_reglas_operacionales_actual').select('clase,clave,revision,datos,creado_en').eq('clase',item.command.p_clase).eq('clave',item.command.p_clave).maybeSingle();
  } else {
    query = supabase.from(item.rpc === 'ubicaciones_seguir_hallazgo' ? 'wms_ubicacion_hallazgos_eventos' : 'wms_ubicacion_hallazgo_responsables').select('*').eq('hallazgo_id',item.command.p_hallazgo_id).order('creado_en',{ascending:false}).order('id',{ascending:false}).limit(1).maybeSingle();
  }
  const { data, error } = await withTimeout(query, { label: 'Estado actual del conflicto' });
  if (error) throw error;
  if ((await ownerId()) !== userId) throw new Error('Cambió la sesión; no se mostrará el estado.');
  const version = field === 'p_base_evento_id' || field === 'p_base_id' ? data?.id || null : Number(data?.state?.revision ?? data?.revision ?? 0);
  return { field, version, current: data };
}

export async function reconcileLocationConflict(id, field, version, reason) {
  const userId = await ownerId(); const item = await queue.commands.get(id);
  if (!item || item.userId !== userId || item.status !== 'CONFLICT' || conflictFields[item.rpc] !== field) throw new Error('Conflicto no disponible para esta sesión.');
  if (item.resolutionId) return sendLocationCommand(item.resolutionId);
  const idVersion = ['p_base_id','p_base_evento_id'].includes(field);
  if ((!idVersion && (!Number.isSafeInteger(version) || version < 0)) || (idVersion && version !== null && !/^[0-9a-f-]{36}$/i.test(version)) || !String(reason || '').trim() || String(reason).trim().length > 1000 || !globalThis.crypto?.randomUUID) throw new Error('Revisa la versión actual e ingresa un motivo de hasta 1000 caracteres.');
  const command = { ...item.command, [field]: version, p_request_id: crypto.randomUUID(), p_expected_actor: userId };
  if (['ubicaciones_registrar_geometria','ubicaciones_registrar_capacidad'].includes(item.rpc)) command.p_datos = { ...command.p_datos, nota: String(reason).trim() };
  else if (item.rpc === 'ubicaciones_guardar_regla_operacional') command.p_datos = { ...command.p_datos, motivo: String(reason).trim() };
  else if (item.rpc === 'ubicaciones_seguir_hallazgo') command.p_detalle = String(reason).trim();
  else command.p_motivo = String(reason).trim();
  let newId = command.p_request_id;
  await queue.transaction('rw', queue.commands, async () => {
    const current = await queue.commands.get(id);
    if (!current || current.userId !== userId || current.status !== 'CONFLICT') throw new Error('El conflicto ya no está disponible.');
    if (current.resolutionId) { newId = current.resolutionId; return; }
    await queue.commands.add({ id: newId, userId, rpc: item.rpc, command, status: 'PENDING', createdAt: new Date().toISOString(), attempts: 0, error: null, leaseUntil: null, result: null });
    await queue.commands.update(id, { resolutionId: newId });
  });
  return sendLocationCommand(newId);
}
