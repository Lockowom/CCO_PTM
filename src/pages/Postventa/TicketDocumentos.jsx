import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { enlaceDocumentoPostventa, listarDocumentosPostventa, subirDocumentoPostventa } from '../../services/postventaDocumentosService';

export default function TicketDocumentos({ ticketId, canManage }) {
  const input = useRef(null);
  const qc = useQueryClient();
  const [subiendo, setSubiendo] = useState(false);
  const { data = [], isLoading, isError } = useQuery({ queryKey: ['pv_documentos', ticketId], queryFn: () => listarDocumentosPostventa(ticketId), enabled: !!ticketId });
  const subir = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setSubiendo(true);
    try { await subirDocumentoPostventa(ticketId, file); await qc.invalidateQueries({ queryKey: ['pv_documentos', ticketId] }); toast.success('Documento adjuntado al ticket'); }
    catch (error) { toast.error(error.message || 'No se pudo adjuntar el documento'); }
    finally { setSubiendo(false); }
  };
  const abrir = async (doc) => {
    try { const url = await enlaceDocumentoPostventa(doc.ruta, doc.nombre); const link = document.createElement('a'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.click(); }
    catch (error) { toast.error(error.message || 'No se pudo abrir el documento'); }
  };
  return <section aria-label="Cotizaciones y documentos" className="rounded-xl border border-slate-200 bg-slate-50 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-black text-slate-800">Cotizaciones y documentos</h4><p className="text-xs text-slate-500">PDF o Excel, hasta 15 MB por archivo.</p></div>
      {canManage && <><input ref={input} type="file" accept=".pdf,.xls,.xlsx" onChange={subir} className="hidden" /><button type="button" disabled={subiendo} onClick={() => input.current?.click()} className="rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{subiendo ? 'Subiendo…' : 'Adjuntar archivo'}</button></>}</div>
    {isLoading && <p className="mt-2 text-xs text-slate-500">Cargando documentos…</p>}
    {isError && <p role="alert" className="mt-2 text-xs text-rose-700">No se pudieron cargar los documentos. Verifica que el servicio esté disponible.</p>}
    {!isLoading && !isError && !data.length && <p className="mt-2 text-xs text-slate-500">Aún no hay documentos adjuntos.</p>}
    <ul className="mt-2 space-y-1">{data.map((doc) => <li key={doc.id}><button type="button" onClick={() => abrir(doc)} className="break-all text-left text-xs font-semibold text-blue-700 underline">{doc.nombre}</button></li>)}</ul>
  </section>;
}
