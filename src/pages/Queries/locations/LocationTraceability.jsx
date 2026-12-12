import { useMemo, useState } from 'react';
import ErpDocumentaryComparison from './ErpDocumentaryComparison';
import ErpDocumentArchive from './ErpDocumentArchive';

const key = (value) => String(value || '').trim().toUpperCase();

export default function LocationTraceability({ inventory, inventoryLoaded, onConsult }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(50);
  const rows = useMemo(() => {
    const q = key(query);
    if (!q) return [];
    return Object.entries(inventory).flatMap(([location, items]) => items
      .filter((item) => [location, item.codigo, item.descripcion, item.serie, item.partida].some((value) => key(value).includes(q)))
      .map((item) => ({ ...item, location })));
  }, [inventory, query]);
  return <section className="mx-auto max-w-5xl space-y-4 px-4 pb-8">
    <h2 className="text-xl font-black text-slate-900">Lotes y series informados</h2>
    <ErpDocumentArchive />
    <ErpDocumentaryComparison inventory={inventory} inventoryLoaded={inventoryLoaded} />
    <p className="rounded-xl bg-sky-50 p-4 text-sm text-sky-900">Consulta de los registros actuales de CCO. Una partida o serie informada no implica verificación física ni confirma saldo en Softland. El modelo actual puede no reflejar todas las partidas o series de un SKU.</p>
    <label className="block text-sm font-bold text-slate-700">Buscar ubicación, SKU, descripción, partida o serie<input value={query} onChange={(event) => { setQuery(event.target.value); setLimit(50); }} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" /></label>
    {!inventoryLoaded ? <p className="text-sm text-slate-600">Registros CCO no disponibles todavía.</p> : !key(query) ? <p className="text-sm text-slate-500">Ingresa un dato para consultar.</p> : <>
      <p className="text-sm text-slate-600">{rows.length} registros coincidentes; la ausencia de coincidencias no demuestra ausencia física.</p>
      <div className="grid gap-2">{rows.slice(0, limit).map((row) => <article key={`${row.location}:${row.id}`} className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{row.codigo || 'SKU sin informar'} · {row.location}</strong><button type="button" onClick={() => onConsult(row.location)} className="font-bold text-orange-700">Abrir ubicación</button></div><p className="mt-1 text-slate-600">{row.descripcion || 'Descripción sin informar'}</p><p className="mt-2 text-slate-600">Partida: {row.partida || 'SIN INFORMACIÓN'} · Serie: {row.serie || 'SIN INFORMACIÓN'} · Vencimiento: {row.fecha_vencimiento || 'SIN INFORMACIÓN'}</p><p className="mt-1 text-xs text-slate-500">Fuente: {row.fuente === 'putaway' ? 'asignación visual Put Away' : 'registro WMS de CCO'} · Verificación física: NO INFORMADA</p></article>)}</div>
      {rows.length > limit && <button type="button" onClick={() => setLimit((current) => current + 50)} className="text-sm font-bold text-orange-700">Mostrar más</button>}
    </>}
  </section>;
}
