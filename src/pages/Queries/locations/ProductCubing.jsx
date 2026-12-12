import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchProductCubing } from './locationReadService';

export default function ProductCubing({ sku, onUse }) {
  const [state, setState] = useState({ status: 'loading', data: null });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setState({ status: 'loading', data: null });
    fetchProductCubing(sku, controller.signal).then((data) => { if (active) setState({ status: 'ready', data }); })
      .catch(() => { if (active) setState({ status: 'error', data: null }); });
    return () => { active = false; controller.abort(); };
  }, [sku, revision]);
  const data = state.data;
  const valid = data && ['largo', 'ancho', 'alto'].every((field) => Number.isFinite(Number(data[field])) && Number(data[field]) > 0);
  return <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold text-slate-900">Cubicaje del SKU</h3><p className="mt-1 text-xs text-slate-500">Fuente: registro de Cubicaje de CCO. Confirma que las medidas correspondan al embalaje y producto que estás evaluando; no se aplica ninguna orientación automáticamente.</p>
    {state.status === 'loading' ? <p className="mt-2 text-sm text-slate-500">Consultando…</p> : state.status === 'error' ? <><p role="alert" className="mt-2 text-sm text-red-700">No se pudo consultar Cubicaje.</p><button type="button" onClick={() => setRevision((value) => value + 1)} className="mt-2 text-sm font-bold text-orange-700">Reintentar</button></> : !data ? <p className="mt-2 text-sm text-slate-600">SIN REGISTRO VISIBLE para este SKU.</p> : <><p className="mt-2 text-sm text-slate-700">Medidas declaradas: {valid ? `${data.largo} × ${data.ancho} × ${data.alto} cm` : 'INCOMPLETAS O NO INFORMADAS'} · Peso unitario: {Number(data.peso_unitario) > 0 ? `${data.peso_unitario} kg` : 'SIN INFORMACIÓN'}</p><p className="mt-1 text-xs text-slate-500">Actualizado: {data.updated_at ? new Date(data.updated_at).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : 'SIN INFORMACIÓN'}. El registro no confirma su vigencia ni capacidad física.</p>{valid && onUse && <button type="button" onClick={() => onUse({ productLength: data.largo, productWidth: data.ancho, productHeight: data.alto, recordedAt: data.updated_at })} className="mt-3 text-sm font-bold text-orange-700">Usar medidas en comparación</button>}</>}
    <p className="mt-3 text-xs"><Link to="/inbound/cubing" className="font-bold text-blue-700 underline">Abrir registro de Cubicaje</Link></p>
  </section>;
}
