import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Package, FileText, Scan, Wrench, Inbox, LayoutDashboard } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../supabase';
import { withTimeout } from '../../lib/supabaseQuery';

const QUICK_ACTIONS = [
  {
    title: 'Lotes / Series',
    subtitle: 'Consultas · Stock por partida y serie',
    path: '/queries/batches',
    icon: <Package size={16} className="text-emerald-600" />
  },
  {
    title: 'Panel PTM',
    subtitle: 'Dashboard y seguimiento de N.V.',
    path: '/panel',
    icon: <LayoutDashboard size={16} className="text-indigo-600" />
  },
  {
    title: 'Servicio Técnico (Postventa)',
    subtitle: 'Tickets, calendario y seguimiento',
    path: '/postventa/tickets',
    icon: <Wrench size={16} className="text-orange-600" />
  },
  {
    title: 'Recepción Importaciones',
    subtitle: 'Inbound · Registro de carga',
    path: '/inbound/reception',
    icon: <Inbox size={16} className="text-sky-600" />
  },
  {
    title: 'PDA Operativa (Bodega)',
    subtitle: 'Picking y ubicaciones',
    path: '/mobile/pda',
    icon: <Scan size={16} className="text-amber-600" />
  }
];

const CommandPalette = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 60);
      setQuery('');
      setResults([]);
      setSelectedIndex(0);
    }
  }, [isOpen]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSelectedIndex(0);
      return;
    }

    let cancelled = false;
    const searchData = async () => {
      setIsLoading(true);

      try {
        // Buscar en productos (wms_ubicaciones) — con timeout para que el
        // spinner del palette no quede colgado si la red no responde.
        const { data: locs } = await withTimeout(
          supabase
            .from('wms_ubicaciones')
            .select('codigo, descripcion, ubicacion')
            .ilike('codigo', `%${q}%`)
            .limit(4),
          { ms: 10000, label: 'búsqueda rápida' }
        );

        // Buscar en notas de venta (tms_nv_diarias)
        const { data: nvs } = await withTimeout(
          supabase
            .from('tms_nv_diarias')
            .select('nv, cliente, estado')
            .ilike('nv', `%${q}%`)
            .limit(4),
          { ms: 10000, label: 'búsqueda rápida' }
        );

        if (cancelled) return;
        const newResults = [];

        if (locs) {
          locs.forEach((l) => {
            newResults.push({
              type: 'product',
              icon: <Package size={16} className="text-emerald-600" />,
              title: l.codigo,
              subtitle: l.descripcion || l.ubicacion || 'Producto WMS',
              action: () => navigate(`/queries/batches?q=${encodeURIComponent(l.codigo)}`)
            });
          });
        }

        if (nvs) {
          nvs.forEach((n) => {
            newResults.push({
              type: 'nv',
              icon: <FileText size={16} className="text-indigo-600" />,
              title: `NV #${n.nv}`,
              subtitle: `${n.cliente || 'Cliente'} · ${n.estado || ''}`,
              action: () => navigate(`/panel/info?nv=${encodeURIComponent(n.nv)}`)
            });
          });
        }

        const matchedActions = QUICK_ACTIONS.filter(
          (a) =>
            a.title.toLowerCase().includes(q.toLowerCase()) ||
            a.subtitle.toLowerCase().includes(q.toLowerCase())
        );

        matchedActions.forEach((a) => {
          newResults.push({
            type: 'action',
            icon: a.icon,
            title: a.title,
            subtitle: a.subtitle,
            action: () => navigate(a.path)
          });
        });

        setResults(newResults);
        setSelectedIndex(0);
      } catch (err) {
        if (!cancelled) console.error('Command execution error:', err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    const debounce = setTimeout(searchData, 260);
    return () => {
      cancelled = true;
      clearTimeout(debounce);
    };
  }, [query, navigate]);

  const activeItems = query.trim()
    ? results
    : QUICK_ACTIONS.map((a) => ({
        type: 'action',
        icon: a.icon,
        title: a.title,
        subtitle: a.subtitle,
        action: () => navigate(a.path)
      }));

  const handleKeyDown = (e) => {
    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < activeItems.length - 1 ? prev + 1 : prev));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : prev));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeItems[selectedIndex]) {
        activeItems[selectedIndex].action();
        setIsOpen(false);
      }
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Buscador rápido CCO"
    >
      {/* Backdrop oscuro sutil que separa claramente el buscador de la navbar y fondo */}
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm"
        onClick={() => setIsOpen(false)}
      />

      <div
        className="relative z-10 w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-[0_24px_70px_-15px_rgba(15,23,42,0.45)] overflow-hidden flex flex-col"
        onKeyDown={handleKeyDown}
      >
        {/* Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 bg-white">
          <Search size={19} className="text-orange-500 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            className="w-full min-w-0 bg-transparent border-0 p-0 text-slate-900 placeholder:text-slate-400 font-medium text-base !outline-none !ring-0 !shadow-none focus:outline-none focus-visible:outline-none"
            placeholder="Buscar notas de venta, SKU o accesos rápidos..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label="Cerrar buscador"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[60vh] overflow-y-auto p-2">
          {!query.trim() && (
            <p className="px-3 pt-1.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Accesos rápidos
            </p>
          )}
          {isLoading ? (
            <div className="p-6 text-center text-slate-500 text-sm font-medium">Buscando…</div>
          ) : activeItems.length > 0 ? (
            activeItems.map((result, index) => (
              <button
                key={`${result.type}-${result.title}-${index}`}
                type="button"
                className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                  index === selectedIndex
                    ? 'bg-orange-50 text-slate-900 ring-1 ring-orange-200'
                    : 'hover:bg-slate-50 text-slate-800'
                }`}
                onClick={() => {
                  result.action();
                  setIsOpen(false);
                }}
                onMouseEnter={() => setSelectedIndex(index)}
              >
                <div className="p-2 bg-white border border-slate-200 rounded-lg shrink-0">
                  {result.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-sm font-bold text-slate-900 truncate">{result.title}</h4>
                  <p className="text-xs text-slate-500 truncate">{result.subtitle}</p>
                </div>
              </button>
            ))
          ) : (
            <div className="p-6 text-center text-slate-500 text-sm">
              No se encontraron resultados para &ldquo;{query}&rdquo;
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-slate-50 px-4 py-2.5 border-t border-slate-200 flex flex-wrap justify-between items-center gap-2 text-xs text-slate-500">
          <div className="flex flex-wrap gap-3">
            <span className="flex items-center gap-1">
              <kbd className="bg-white border border-slate-300 px-1.5 py-0.5 rounded font-mono text-[11px]">
                ↑
              </kbd>
              <kbd className="bg-white border border-slate-300 px-1.5 py-0.5 rounded font-mono text-[11px]">
                ↓
              </kbd>
              Navegar
            </span>
            <span className="flex items-center gap-1">
              <kbd className="bg-white border border-slate-300 px-1.5 py-0.5 rounded font-mono text-[11px]">
                Enter
              </kbd>
              Seleccionar
            </span>
            <span className="flex items-center gap-1">
              <kbd className="bg-white border border-slate-300 px-1.5 py-0.5 rounded font-mono text-[11px]">
                Esc
              </kbd>
              Cerrar
            </span>
          </div>
          <span className="text-[11px] font-semibold text-slate-400">Ctrl + K</span>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default CommandPalette;
