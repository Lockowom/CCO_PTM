import PanelModal from '../../PanelModal';

export default function EntregaIncompletaModal({ faltantes, onClose }) {
  return (
    <PanelModal titulo="No se puede guardar la N.V." onClose={onClose} maxWidth="max-w-md">
      <div role="dialog" aria-modal="true" aria-label="Datos pendientes para entregar" className="p-5 space-y-4">
        <p className="text-sm text-slate-700">Para cambiar el estado a <strong>Entregado</strong>, completa o corrige:</p>
        <ul className="list-disc space-y-2 rounded-xl border border-amber-200 bg-amber-50 py-4 pl-9 pr-4 text-sm text-amber-900">
          {faltantes.map((field) => <li key={field}>{field}</li>)}
        </ul>
        <p className="text-xs text-slate-500">El número de envío (OT) es opcional. Debes indicar al menos factura o guía.</p>
        <button type="button" autoFocus onClick={onClose} className="w-full rounded-xl bg-orange-500 px-4 py-3 text-sm font-bold text-white hover:bg-orange-600">
          Volver y completar
        </button>
      </div>
    </PanelModal>
  );
}
