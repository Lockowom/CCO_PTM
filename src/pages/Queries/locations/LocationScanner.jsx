import { useState } from 'react';
import useBarcodeScanner from '../../../hooks/useBarcodeScanner';

const hasControlCharacters = (value) => [...value].some((char) => char.charCodeAt(0) < 32);

export default function LocationScanner({ onConsult, onUnit }) {
  const { startScan, isScanning, isSupportedDevice } = useBarcodeScanner();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const open = (raw) => {
    let code = String(raw || '').trim();
    if (/^https?:\/\//i.test(code)) {
      try {
        const url = new URL(code);
        if (url.pathname !== '/queries/locations') throw new Error('Ruta no compatible');
        const unit = url.searchParams.get('unidad');
        if (unit) {
          if (!onUnit) { setError('No tienes acceso al historial de unidades logísticas.'); return; }
          if (unit.length > 100 || hasControlCharacters(unit)) { setError('Código de unidad no válido.'); return; }
          setError(''); onUnit(unit.trim().toUpperCase()); return;
        }
        code = url.searchParams.get('ubicacion') || '';
      } catch (_) { setError('Este QR no corresponde a una ubicación de CCO.'); return; }
    }
    if (!code || code.length > 100 || hasControlCharacters(code)) { setError('Ingresa o escanea una ubicación válida.'); return; }
    setError(''); onConsult(code.toUpperCase());
  };
  return <section className="mx-auto max-w-3xl space-y-4 px-4 pb-8"><h2 className="text-xl font-black text-slate-900">Consultar con código o QR</h2><p className="text-sm text-slate-600">Escanea un QR de ubicación o unidad de CCO, o ingresa una ubicación manualmente. La consulta de unidades requiere permisos de administración. No cambia datos.</p><form onSubmit={(event) => { event.preventDefault(); open(value); }} className="flex flex-wrap gap-2"><input value={value} onChange={(event) => setValue(event.target.value)} aria-label="Código o enlace QR de ubicación" placeholder="Ej.: E-08-03" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2" /><button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white">Consultar</button></form>{isSupportedDevice ? <button type="button" disabled={isScanning} onClick={() => { setError(''); startScan({ onScan: open, onError: setError }); }} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{isScanning ? 'Escaneando…' : 'Escanear QR o código'}</button> : <p className="text-sm text-slate-500">Cámara nativa no disponible aquí; usa el ingreso manual o un lector físico.</p>}{error && <p role="alert" className="text-sm text-red-700">{error}</p>}</section>;
}
