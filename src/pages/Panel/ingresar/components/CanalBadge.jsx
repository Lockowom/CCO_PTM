const colors = {
  ptm: 'border-orange-300 bg-orange-100 text-orange-900',
  orange: 'border-amber-300 bg-amber-50 text-amber-950',
  farmapack: 'border-blue-300 bg-blue-100 text-blue-900',
  varios: 'border-indigo-200 bg-indigo-50 text-indigo-800'
};

export default function CanalBadge({ canal }) {
  const key = String(canal || '').toLowerCase();
  if (!key) return null;
  return (
    <span className={`inline-flex rounded-md border px-2 py-1 text-[10px] font-bold uppercase tracking-wide ${colors[key] || 'border-slate-200 bg-slate-50 text-slate-700'}`}>
      {canal}
    </span>
  );
}
