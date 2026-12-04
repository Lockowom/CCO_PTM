export default function FiltroTiposNV({ conteoTipos, total, valor, onChange, enBusqueda }) {
  const buttonClass = (selected) => `rounded-lg px-3 py-2 text-xs font-semibold ${selected ? 'bg-orange-600 text-white' : 'bg-gray-50 text-gray-600 hover:bg-orange-50'}`;
  return (
    <section aria-label="Conteo de N.V. por tipo" className="rounded-xl border border-gray-200 bg-white p-3">
      <p className="mb-2 text-xs font-bold text-gray-600">Filtrar por tipo de N.V. · {enBusqueda ? 'resultados de búsqueda' : 'estado seleccionado'}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={valor === 'Todos'} onClick={() => onChange('Todos')} className={buttonClass(valor === 'Todos')}>Todos: {total}</button>
        {conteoTipos.map(({ tipo, cantidad }) => (
          <button type="button" key={tipo} aria-pressed={valor === tipo} onClick={() => onChange(valor === tipo ? 'Todos' : tipo)} className={buttonClass(valor === tipo)}>{tipo}: {cantidad}</button>
        ))}
      </div>
    </section>
  );
}
