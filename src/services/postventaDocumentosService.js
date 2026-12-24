import { supabase } from '../supabase';

const TIPOS = {
  pdf: 'application/pdf',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};
export function validarDocumentoPostventa(file) {
  const extension = String(file?.name || '').split('.').pop()?.toLowerCase();
  if (!TIPOS[extension]) throw new Error('Selecciona un archivo PDF o Excel (.xls o .xlsx).');
  if (!file.size || file.size > 15 * 1024 * 1024) throw new Error('El archivo debe pesar entre 1 byte y 15 MB.');
  return TIPOS[extension];
}

export async function listarDocumentosPostventa(ticketId) {
  const { data, error } = await supabase.from('postventa_documentos').select('id,nombre,ruta,tipo,tamano,creado_en')
    .eq('ticket_id', ticketId).eq('estado', 'listo').order('creado_en', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function subirDocumentoPostventa(ticketId, file) {
  const tipo = validarDocumentoPostventa(file);
  if (!ticketId || !globalThis.crypto?.randomUUID) throw new Error('No fue posible preparar el archivo en este dispositivo.');
  const id = globalThis.crypto.randomUUID();
  const ruta = `${ticketId}/${id}`;
  const { error: metadataError } = await supabase.from('postventa_documentos').insert({ id, ticket_id: ticketId, nombre: file.name, ruta, tipo, tamano: file.size });
  if (metadataError) throw metadataError;
  let uploaded = false;
  try {
    const { error } = await supabase.storage.from('postventa-documentos').upload(ruta, file, { contentType: tipo, upsert: false });
    if (error) throw error;
    uploaded = true;
    const { error: finalError } = await supabase.from('postventa_documentos').update({ estado: 'listo' }).eq('id', id).select('id').single();
    if (finalError) throw finalError;
  } catch (error) {
    if (uploaded) {
      const { error: storageError } = await supabase.storage.from('postventa-documentos').remove([ruta]);
      if (storageError) throw new Error(`${error.message || 'Falló la subida'}. El archivo quedó pendiente de revisión.`);
    }
    const { error: cleanupError } = await supabase.from('postventa_documentos').delete().eq('id', id);
    if (cleanupError) throw new Error(`${error.message || 'Falló la subida'}. El registro quedó pendiente de revisión.`);
    throw error;
  }
}

export async function enlaceDocumentoPostventa(ruta, nombre) {
  const { data, error } = await supabase.storage.from('postventa-documentos').createSignedUrl(ruta, 60, { download: nombre });
  if (error) throw error;
  if (!data?.signedUrl) throw new Error('No se pudo abrir el documento.');
  return data.signedUrl;
}
