import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function LocationQr({ location, parameter = 'ubicacion' }) {
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setImage('');
    setError('');
    if (!location || !/^https?:$/.test(window.location.protocol)) {
      setError('Para generar un enlace QR, abre CCO desde su dirección web.');
      return () => { active = false; };
    }
    const url = new URL('/queries/locations', window.location.origin);
    url.searchParams.set(parameter, location);
    QRCode.toDataURL(url.toString(), { width: 260, margin: 2, errorCorrectionLevel: 'M' })
      .then((data) => { if (active) setImage(data); })
      .catch(() => { if (active) setError('No fue posible generar el código QR.'); });
    return () => { active = false; };
  }, [location, parameter]);
  return <div className="mt-4 border-t border-slate-100 pt-3">
    <p className="text-sm font-bold text-slate-700">QR de {parameter === 'unidad' ? 'unidad logística' : 'ubicación'}</p>
    <p className="mt-1 text-xs text-slate-500">Abre la consulta de CCO. Se requiere iniciar sesión y contar con el permiso habitual.</p>
    {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
    {image && <><img src={image} alt={`Código QR de ${location}`} className="mt-2 h-40 w-40" /><a href={image} download={`${parameter}-${location}.png`} className="text-sm font-bold text-orange-700">Descargar QR</a></>}
  </div>;
}
