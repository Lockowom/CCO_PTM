import { createPortal } from 'react-dom';

export default function ConfirmarUbicaciones({ count, onCancel, onConfirm }) {
  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="confirmar-ubicaciones-titulo" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <h2 id="confirmar-ubicaciones-titulo" className="text-lg font-black text-slate-900">Guardar ubicaciones visuales</h2>
        <p className="mt-3 text-sm text-slate-700">¿Guardar {count} {count === 1 ? 'registro' : 'registros'} de la cola?</p>
        <p className="mt-2 text-sm text-slate-600">El inventario y el stock no se modificarán.</p>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="rounded-xl border border-slate-300 px-4 py-3 font-bold text-slate-700">Volver</button>
          <button type="button" onClick={onConfirm} className="rounded-xl bg-orange-600 px-4 py-3 font-bold text-white">Confirmar guardado</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
