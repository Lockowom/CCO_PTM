import { useState } from 'react';

export default function LocationVolumePreview({ length, width, height }) {
  const [open, setOpen] = useState(false);
  const [rotation, setRotation] = useState(-35);
  const [zoom, setZoom] = useState(100);
  const dimensions = [length, width, height].map(Number);
  const valid = dimensions.every((value) => Number.isFinite(value) && value > 0 && value <= 1000000);
  const [l, w, h] = valid ? dimensions : [0, 0, 0];
  const scale = valid ? 160 / Math.max(l, w, h) : 0;
  const [x, z, y] = [l * scale, w * scale, h * scale];
  const face = (faceWidth, faceHeight, transform, color) => ({
    position: 'absolute', left: '50%', top: '50%', width: `${faceWidth}px`, height: `${faceHeight}px`,
    marginLeft: `${-faceWidth / 2}px`, marginTop: `${-faceHeight / 2}px`,
    transform, border: '1px solid rgba(3,105,161,.75)', background: color, boxSizing: 'border-box'
  });
  return <section className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-bold text-slate-800">Vista 3D de la posición</h3><button type="button" onClick={() => setOpen((previous) => !previous)} aria-expanded={open} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold text-slate-700">{open ? 'Ocultar vista' : 'Mostrar vista'}</button></div>
    {open && <><p className="mt-2 text-xs text-slate-500">Prisma conceptual proporcional a las medidas ingresadas. No representa un rack, ocupación ni espacio disponible; no muestra holgura, obstáculos o carga.</p>
      {!valid ? <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Ingresa largo, ancho y alto positivos de la posición para mostrarla.</p> : <><p className="mt-3 text-sm text-slate-700">Largo: {l.toLocaleString('es-CL')} cm · Ancho: {w.toLocaleString('es-CL')} cm · Alto: {h.toLocaleString('es-CL')} cm</p>
        <div role="img" aria-label={`Representación conceptual de una posición de ${l} centímetros de largo, ${w} de ancho y ${h} de alto`} className="relative mt-3 h-64 overflow-hidden rounded-xl bg-slate-50" style={{ perspective: '850px' }}><div style={{ position: 'absolute', left: '50%', top: '50%', transformStyle: 'preserve-3d', transform: `rotateX(-20deg) rotateY(${rotation}deg) scale(${zoom / 100})` }}>
          <div style={face(x, y, `translateZ(${z / 2}px)`, 'rgba(56,189,248,.18)')} /><div style={face(x, y, `translateZ(${-z / 2}px)`, 'rgba(14,165,233,.12)')} />
          <div style={face(z, y, `rotateY(90deg) translateZ(${x / 2}px)`, 'rgba(2,132,199,.18)')} /><div style={face(z, y, `rotateY(90deg) translateZ(${-x / 2}px)`, 'rgba(2,132,199,.10)')} />
          <div style={face(x, z, `rotateX(90deg) translateZ(${y / 2}px)`, 'rgba(125,211,252,.17)')} /><div style={face(x, z, `rotateX(90deg) translateZ(${-y / 2}px)`, 'rgba(56,189,248,.10)')} />
        </div></div>
        <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" onClick={() => setRotation((value) => value - 30)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold">Girar a la izquierda</button><button type="button" onClick={() => setRotation((value) => value + 30)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold">Girar a la derecha</button><label className="flex items-center gap-2 text-xs font-bold text-slate-600">Zoom<input type="range" min="60" max="140" step="10" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />{zoom}%</label></div>
        <p className="mt-2 text-xs text-slate-500">Las proporciones extremas pueden resultar difíciles de ver en pantalla. Usa los valores numéricos para revisar las medidas.</p></>}
    </>}
  </section>;
}
