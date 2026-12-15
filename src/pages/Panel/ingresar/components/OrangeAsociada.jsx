export default function OrangeAsociada({ numero }) {
  const valor = String(numero ?? '').trim();
  if (!valor) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-bold text-amber-950">
      N.V. Orange asociada: {valor}
    </span>
  );
}
