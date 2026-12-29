import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Search,
  X,
  Download,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Package,
  MapPin,
  ArrowUpDown,
  Layers,
  AlertTriangle
} from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useWarehouseStore } from '../../stores/warehouseStore';
import { useCalidadFlags } from '../../hooks/useCalidadFlags';
import CalidadBadge from '../../components/ui/CalidadBadge';
import LocationReportModal from '../../components/locations/LocationReportModal';
import { useAuth } from '../../context/AuthContext';
import LocationOverview from './locations/LocationOverview';
import LocationHistory from './locations/LocationHistory';
import CapacitySimulator from './locations/CapacitySimulator';
import LocationInsights from './locations/LocationInsights';
import { fetchSkuRotation } from './locations/locationReadService';
import LocationTraceability from './locations/LocationTraceability';
import LocationAbsDistribution from './locations/LocationAbsDistribution';
import LocationObservations from './locations/LocationObservations';
import LocationPlanning from './locations/LocationPlanning';
import LocationScanner from './locations/LocationScanner';
import LogisticUnitHistory from './locations/LogisticUnitHistory';
import LocationDrafts from './locations/LocationDrafts.jsx';
import LocationDimensions from './locations/LocationDimensions';
import LocationRackGrid from './locations/LocationRackGrid';
import LocationFindings from './locations/LocationFindings';
import OfflineLocationCatalog from './locations/OfflineLocationCatalog.jsx';
import SpatialMap from './locations/SpatialMap';
import LocationCommandQueue from './locations/LocationCommandQueue.jsx';
import { supabase } from '../../supabase';
import {
  absAssignmentCopy,
  isAbsSkuSearch,
  latestAbsAssignment,
  normalizeAbsSku
} from '../../lib/absAssignments';

// Estimaciones iniciales; la altura real la mide el virtualizer (measureElement).
const COLLAPSED_HEIGHT = 92;
const ITEM_HEIGHT = 44;

function LocationNavigation({ view, onChange, canViewHistory, canAccessRoute }) {
  const groups = [
    ['Consultar', [['consulta', 'Consultor'], ['general', 'Vista general'], ['trazabilidad', 'Lotes y series'], ['abs', 'Distribución ABS'], ['escanear', 'Consultar QR'], ['catalogo-local', 'Catálogo sin conexión']]],
    ['Planificación y mapas', [['planificacion', 'Posiciones para revisión'], ['capacidad', 'Simulador de capacidad'], ['mapa-parcial', 'Vista por rack'], ['matriz-rack', 'Matriz por rack'], ['mapa-3d', 'Mapa 3D declarado'], ['senales', 'Señales para revisión']]],
    ...(canViewHistory ? [['Gestión y auditoría', [['dimensiones', 'Dimensiones'], ['historial', 'Historial'], ['observaciones', 'Verificaciones y unidades'], ['unidad', 'Historial de unidad'], ['hallazgos', 'Hallazgos'], ['borradores', 'Borradores locales'], ['sincronizacion', 'Sincronización de Ubicaciones']]]] : [])
  ];
  return <nav aria-label="Secciones de Ubicaciones" className="space-y-3 py-4">
    <div className="flex flex-wrap items-center justify-center gap-2">{[['consulta', 'Consultor'], ['general', 'Vista general'], ['planificacion', 'Planificación']].map(([value, label]) => <button key={value} type="button" aria-pressed={view === value} onClick={() => onChange(value)} className={`rounded-lg px-3 py-2 text-xs font-bold ${view === value ? 'bg-orange-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-orange-50'}`}>{label}</button>)}</div>
    <label className="mx-auto block max-w-md text-left text-xs font-bold text-slate-600">Todas las secciones<select aria-label="Seleccionar sección de Ubicaciones" value={view} onChange={(event) => onChange(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800">{groups.map(([label, items]) => <optgroup key={label} label={label}>{items.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</optgroup>)}</select></label>
    <div className="flex flex-wrap justify-center gap-2">{canAccessRoute('/queries/heatmap') && <Link to="/queries/heatmap" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-orange-50">Mapa existente</Link>}
    {canAccessRoute('/admin/locations') && <Link to="/admin/locations" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-orange-50">Administración y catálogo</Link>}
    {canAccessRoute('/admin/location-requests') && <Link to="/admin/location-requests" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-orange-50">Solicitudes</Link>}</div>
  </nav>;
}

const LocationGroup = React.memo(
  ({
    group,
    searchQuery,
    isExpanded,
    onToggle,
    flagForItem,
    onReport,
    isQualityLocation,
    rotationForCode
  }) => {
    const matchingItems = group.matchingItems;
    const totalItems = group.allItems.length;
    const totalStock = group.allItems.reduce((acc, i) => acc + (Number(i.cantidad) || 0), 0);
    const matchStock = matchingItems.reduce((acc, i) => acc + (Number(i.cantidad) || 0), 0);
    const hasSearch = searchQuery.length > 0;
    const displayItems = hasSearch ? matchingItems : group.allItems;
    const showItems = isExpanded ? displayItems : displayItems.slice(0, 1);
    const stock = hasSearch ? matchStock : totalStock;
    const skus = hasSearch ? matchingItems.length : totalItems;
    const conStock = stock > 0;
    const visuales = displayItems.filter((item) => item.fuente === 'putaway').length;
    const soloVisual = displayItems.length > 0 && visuales === displayItems.length;
    const searchCode = searchQuery.trim().toUpperCase();
    const hideRepeatedCode =
      searchCode.length >= 3 &&
      displayItems.length > 0 &&
      displayItems.every((item) =>
        String(item.codigo || '')
          .toUpperCase()
          .includes(searchCode)
      );

    return (
      <div className="bg-white border border-slate-200/70 rounded-2xl hover:border-amber-200 hover:shadow-[0_4px_20px_-8px_rgba(245,158,11,0.25)] transition-all overflow-hidden">
        <div
          className="flex items-center gap-3 px-4 sm:px-5 py-3.5 cursor-pointer select-none hover:bg-amber-50/30 transition-colors"
          onClick={onToggle}
        >
          {/* Barra de estado: stock físico, ubicación visual o ubicación vacía */}
          <div
            className={`w-1 self-stretch rounded-full shrink-0 ${conStock ? 'bg-emerald-400' : soloVisual ? 'bg-violet-400' : 'bg-slate-200'}`}
          />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-sm sm:text-base font-black font-mono tracking-tight ${conStock ? 'text-slate-900' : 'text-slate-400'}`}
              >
                {group.ubicacion}
              </span>
              {isQualityLocation && (
                <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-violet-700">
                  Calidad protegida
                </span>
              )}
              {hasSearch && matchingItems.length < totalItems && (
                <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-100">
                  {matchingItems.length}/{totalItems}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 mt-0.5 text-xs text-slate-400">
              <Package size={11} />
              <span className="font-bold text-slate-500">{skus}</span>
              <span>{skus === 1 ? 'SKU' : 'SKUs'}</span>
              {visuales > 0 && (
                <span className="ml-1 rounded-full border border-violet-100 bg-violet-50 px-2 py-0.5 text-[9px] font-black text-violet-600">
                  {visuales} Put Away
                </span>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            {soloVisual ? (
              <span className="rounded-full border border-violet-100 bg-violet-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-violet-600">
                Visual
              </span>
            ) : (
              <>
                <span
                  className={`text-lg sm:text-xl font-black tabular-nums ${conStock ? 'text-slate-900' : 'text-slate-300'}`}
                >
                  {stock}
                </span>
                <span className="text-[10px] text-slate-400 font-medium ml-0.5">uds</span>
              </>
            )}
          </div>
          <div className="w-6 h-6 rounded-lg bg-slate-50 flex items-center justify-center text-slate-400 shrink-0">
            {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </div>
        </div>

        {showItems.length > 0 && (
          <div className="border-t border-slate-100">
            {showItems.map((item, idx) => {
              const flag = flagForItem
                ? flagForItem(item.codigo, item.ubicacion || group.ubicacion)
                : null;
              const rotation = rotationForCode?.(item.codigo);
              return (
                <div
                  key={item.id || idx}
                  className={`flex items-center gap-3 px-4 sm:px-5 py-2.5 text-sm ${idx > 0 ? 'border-t border-slate-50' : ''} hover:bg-amber-50/20 transition-colors`}
                >
                  {!hideRepeatedCode && (
                    <span className="text-xs font-bold font-mono text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-100 shrink-0">
                      {item.codigo}
                    </span>
                  )}
                  {item.fuente === 'putaway' && (
                    <span className="shrink-0 rounded-md border border-violet-100 bg-violet-50 px-2 py-0.5 text-[9px] font-black uppercase text-violet-600">
                      Ubicación visual
                    </span>
                  )}
                  {flag && (
                    <CalidadBadge estado={flag.estado_calidad} size="xs" title={flag.nota} />
                  )}
                  {rotation ? (
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-[9px] font-black uppercase ${
                        rotation.abs_categoria === 'A'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : rotation.abs_categoria === 'B'
                            ? 'border-sky-200 bg-sky-50 text-sky-700'
                            : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                      title={`ABS ${rotation.abs_categoria} · Rotación ${rotation.rotacion}`}
                    >
                      ABS {rotation.abs_categoria} · {rotation.rotacion}
                    </span>
                  ) : (
                    <span
                      className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[9px] font-bold text-slate-400"
                      title="Este SKU no aparece aún en el catálogo ABS ROTACION"
                    >
                      Sin ABS aún
                    </span>
                  )}
                  <span className="text-slate-500 truncate flex-1 min-w-0">{item.descripcion}</span>
                  <span className="text-sm font-black text-slate-800 tabular-nums shrink-0">
                    {item.fuente === 'putaway' ? '—' : Number(item.cantidad) || 0}
                  </span>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onReport(item);
                    }}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-black text-amber-700 transition hover:border-amber-300 hover:bg-amber-100"
                    title="Reportar que el producto se agotó o fue movido"
                  >
                    <AlertTriangle size={12} />
                    <span className="hidden sm:inline">No está aquí</span>
                  </button>
                </div>
              );
            })}
            {!isExpanded && displayItems.length > 1 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggle();
                }}
                className="w-full py-2 text-xs font-bold text-slate-400 hover:text-amber-600 hover:bg-amber-50/30 transition-colors border-t border-slate-50"
              >
                +{displayItems.length - 1} más
              </button>
            )}
          </div>
        )}
      </div>
    );
  }
);

const WmsLocations = () => {
  const { inventory, loading, loaded, lastLoadedAt, fetchWarehouseData } = useWarehouseStore();
  const { user, hasPermission, canAccessRoute } = useAuth();
  // La navegación avanzada de Ubicaciones es exclusiva del rol ADMIN.
  // manage_locations por sí solo no debe alterar el consultor tradicional.
  const isAdminRole = user?.rol === 'ADMIN';
  const canViewHistory = isAdminRole && hasPermission('manage_locations');
  const [view, setView] = useState('consulta');
  const [findingDraft, setFindingDraft] = useState(null);
  const [simulationDimensions, setSimulationDimensions] = useState(null);
  const { flagForItem } = useCalidadFlags();
  const [search, setSearch] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const [stockFilter, setStockFilter] = useState('all');
  const [sortAsc, setSortAsc] = useState(true);
  const [expandedKeys, setExpandedKeys] = useState(new Set());
  const [reportItem, setReportItem] = useState(null);
  const [qualityLocations, setQualityLocations] = useState(() => new Set());
  const [skuRotation, setSkuRotation] = useState(() => new Map());
  const [absSearchResult, setAbsSearchResult] = useState({ rotation: null, assignment: null });
  const parentRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    if ((!isAdminRole && view !== 'consulta') || (!canViewHistory && ['dimensiones', 'historial', 'observaciones', 'unidad', 'hallazgos', 'borradores', 'sincronizacion'].includes(view))) {
      setSimulationDimensions(null);
      setView('consulta');
    }
  }, [canViewHistory, isAdminRole, view]);

  useEffect(() => {
    const location = searchParams.get('ubicacion');
    const unit = searchParams.get('unidad');
    if (unit && unit.length <= 100 && canViewHistory) {
      setView('unidad');
      return;
    }
    if (location && location.length <= 100) {
      setSearch(location.trim());
      setView('consulta');
    }
  }, [searchParams, canViewHistory]);

  useEffect(() => {
    fetchWarehouseData();
  }, [fetchWarehouseData]);

  useEffect(() => {
    let active = true;

    const loadQualityLocations = async () => {
      const { data, error } = await supabase
        .from('wms_ubicaciones_maestras')
        .select('ubicacion')
        .eq('tipo_uso', 'CALIDAD');

      if (!error && active) {
        setQualityLocations(
          new Set((data || []).map(({ ubicacion }) => String(ubicacion || '').trim().toUpperCase()))
        );
      }
    };

    loadQualityLocations();
    const channel = supabase
      .channel('wms-location-uses-query')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wms_ubicaciones_maestras' },
        loadQualityLocations
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const codes = [
      ...new Set(
        Object.values(inventory)
          .flat()
          .map((item) => String(item.codigo || '').trim().toUpperCase())
          .filter(Boolean)
      )
    ];

    if (codes.length === 0) {
      setSkuRotation(new Map());
      return undefined;
    }

    const loadRotations = async () => {
      const chunks = [];
      for (let index = 0; index < codes.length; index += 500) {
        chunks.push(codes.slice(index, index + 500));
      }

      const results = await Promise.all(
        chunks.map((chunk) =>
          supabase
            .from('wms_sku_rotacion')
            .select('codigo, abs_categoria, rotacion')
            .in('codigo', chunk)
        )
      );

      if (!active || results.some(({ error }) => error)) return;
      setSkuRotation(
        new Map(
          results
            .flatMap(({ data }) => data || [])
            .map((row) => [String(row.codigo || '').trim().toUpperCase(), row])
        )
      );
    };

    loadRotations();
    return () => {
      active = false;
    };
  }, [inventory]);

  // Un SKU ABS puede no tener una fila vigente (por retiro, archivo o
  // traslado). En ese caso consultamos su catálogo y la última asignación
  // visual; no se alteran ubicaciones, cantidades ni stock.
  useEffect(() => {
    const codigo = normalizeAbsSku(search);
    if (!isAbsSkuSearch(codigo)) {
      setAbsSearchResult({ rotation: null, assignment: null });
      return undefined;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      const [rotationResult, assignmentResult] = await Promise.all([
        fetchSkuRotation(codigo),
        supabase
          .from('wms_abs_asignaciones')
          .select('ubicacion, es_ubicacion_abs, estado, asignada_en, cerrada_en, motivo_cierre')
          .eq('codigo', codigo)
          .order('asignada_en', { ascending: false })
          .limit(1)
      ]);

      if (!active || rotationResult.error) return;
      setAbsSearchResult({
        rotation: rotationResult.data || null,
        // Si la migración aún no está aplicada, el historial falla de forma
        // segura y la consulta de ubicaciones sigue funcionando normalmente.
        assignment: assignmentResult.error ? null : latestAbsAssignment(assignmentResult.data || [])
      });
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search]);

  // Búsqueda INSTANTÁNEA: el inventario ya está en memoria, así que filtramos
  // en cada tecla sin debounce → escribir/borrar refleja al instante.
  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const locationGroups = useMemo(() => {
    const groups = {};
    Object.entries(inventory).forEach(([ubicacion, items]) => {
      if (!groups[ubicacion]) groups[ubicacion] = { ubicacion, allItems: [], matchingItems: [] };
      groups[ubicacion].allItems = items;
    });
    return groups;
  }, [inventory]);

  const filteredGroups = useMemo(() => {
    const q = search.toLowerCase().trim();
    // Search-first: sin término no renderizamos nada (evita construir/virtualizar
    // miles de tarjetas al entrar → la vista abre instantánea y liviana).
    if (!q) return [];
    let results = Object.values(locationGroups);

    results = results.map((group) => {
      let matching;
      if (q) {
        matching = group.allItems.filter(
          (item) =>
            (item.ubicacion || '').toLowerCase().includes(q) ||
            (item.codigo || '').toLowerCase().includes(q) ||
            (item.descripcion || '').toLowerCase().includes(q) ||
            String(item.serie || '').toLowerCase().includes(q) ||
            String(item.partida || '').toLowerCase().includes(q)
        );
      } else {
        matching = group.allItems;
      }
      return { ...group, matchingItems: matching };
    });

    if (q) results = results.filter((g) => g.matchingItems.length > 0);

    if (stockFilter === 'stock') {
      results = results.filter((g) => {
        const items = q ? g.matchingItems : g.allItems;
        return items.some((i) => Number(i.cantidad) > 0);
      });
    } else if (stockFilter === 'empty') {
      results = results.filter(
        (g) =>
          g.allItems.some((item) => item.fuente !== 'putaway') &&
          g.allItems.reduce((acc, i) => acc + (Number(i.cantidad) || 0), 0) === 0
      );
    }

    results.sort((a, b) => {
      const cmp = a.ubicacion.localeCompare(b.ubicacion);
      return sortAsc ? cmp : -cmp;
    });

    return results;
  }, [locationGroups, search, stockFilter, sortAsc]);

  const summaryStats = useMemo(() => {
    const totalLocations = filteredGroups.length;
    const totalItems = filteredGroups.reduce(
      (acc, g) => acc + (search ? g.matchingItems : g.allItems).length,
      0
    );
    const totalStock = filteredGroups.reduce(
      (acc, g) =>
        acc +
        (search ? g.matchingItems : g.allItems).reduce((a, i) => a + (Number(i.cantidad) || 0), 0),
      0
    );
    return { totalLocations, totalItems, totalStock };
  }, [filteredGroups, search]);

  const qualityResults = useMemo(
    () =>
      filteredGroups.filter((group) =>
        qualityLocations.has(String(group.ubicacion || '').trim().toUpperCase())
      ),
    [filteredGroups, qualityLocations]
  );

  const rotationForCode = useCallback(
    (codigo) => skuRotation.get(String(codigo || '').trim().toUpperCase()) || null,
    [skuRotation]
  );

  const hasCurrentSkuMatch = useMemo(() => {
    const codigo = normalizeAbsSku(search);
    if (!isAbsSkuSearch(codigo)) return false;
    return filteredGroups.some((group) =>
      group.matchingItems.some((item) => normalizeAbsSku(item.codigo) === codigo)
    );
  }, [filteredGroups, search]);

  const absSearchCopy = useMemo(() => {
    if (!absSearchResult.rotation || hasCurrentSkuMatch) return null;
    return (
      absAssignmentCopy(absSearchResult.assignment) || {
        title: 'SKU ABS sin ubicación visual activa',
        detail: 'La clasificación ABS se conserva y se mostrará al registrar nuevamente una ubicación.'
      }
    );
  }, [absSearchResult, hasCurrentSkuMatch]);

  const toggleExpand = useCallback((key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const virtualizer = useVirtualizer({
    count: filteredGroups.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => {
      const group = filteredGroups[index];
      if (!group) return COLLAPSED_HEIGHT;
      const isExpanded = expandedKeys.has(group.ubicacion);
      const q = search.toLowerCase().trim();
      const displayItems = q ? group.matchingItems : group.allItems;
      if (isExpanded) return COLLAPSED_HEIGHT + displayItems.length * ITEM_HEIGHT + 8;
      return (
        COLLAPSED_HEIGHT +
        (displayItems.length > 0 ? ITEM_HEIGHT : 0) +
        (displayItems.length > 1 ? 32 : 0) +
        8
      );
    },
    overscan: 8
  });

  useEffect(() => {
    virtualizer.measure();
  }, [expandedKeys, search, stockFilter]);

  const exportCSV = useCallback(() => {
    const headers = ['Ubicacion', 'Codigo', 'Descripcion', 'Tipo registro', 'Cantidad'];
    const rows = [];
    filteredGroups.forEach((group) => {
      (search ? group.matchingItems : group.allItems).forEach((item) => {
        rows.push([
          `"${(item.ubicacion || '').replace(/"/g, '""')}"`,
          `"${(item.codigo || '').replace(/"/g, '""')}"`,
          `"${(item.descripcion || '').replace(/"/g, '""')}"`,
          item.fuente === 'putaway' ? 'Put Away visual' : 'Inventario WMS',
          item.fuente === 'putaway' ? '' : item.cantidad || 0
        ]);
      });
    });
    const csvContent = [headers, ...rows].map((e) => e.join(',')).join('\n');
    const blob = new Blob(['﻿' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `WMS_UBICACIONES_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [filteredGroups, search]);

  const filterTabs = [
    { key: 'all', label: 'Todos' },
    { key: 'stock', label: 'Con stock' },
    { key: 'empty', label: 'Vacías' }
  ];

  if (isAdminRole && view !== 'consulta') {
    return <div className="h-full overflow-y-auto bg-[#F9FAFB]">
      <header className="px-4 pt-6 text-center"><h1 className="text-2xl font-black text-orange-600 sm:text-4xl">Ubicaciones</h1>
        <LocationNavigation view={view} onChange={(next) => { if (next === 'capacidad') setSimulationDimensions(null); setView(next); }} canViewHistory={canViewHistory} canAccessRoute={canAccessRoute} />
      </header>
      {view === 'general' && <LocationOverview inventory={inventory} inventoryLoaded={loaded} lastLoadedAt={lastLoadedAt} canViewHistory={canViewHistory} onConsult={(location) => { setSearch(location); setView('consulta'); }} />}
      {view === 'capacidad' && <CapacitySimulator dimensions={canViewHistory ? simulationDimensions : null} />}
      {view === 'dimensiones' && canViewHistory && <LocationDimensions onSimulate={(dimensions) => { setSimulationDimensions(dimensions); setView('capacidad'); }} />}
      {view === 'trazabilidad' && <LocationTraceability inventory={inventory} inventoryLoaded={loaded} onConsult={(location) => { setSearch(location); setView('consulta'); }} />}
      {view === 'abs' && <LocationAbsDistribution inventory={inventory} inventoryLoaded={loaded} skuRotation={skuRotation} onConsult={(location) => { setSearch(location); setView('consulta'); }} />}
      {view === 'planificacion' && <LocationPlanning inventory={inventory} inventoryLoaded={loaded} lastLoadedAt={lastLoadedAt} canCompareDimensions={canViewHistory} canViewCubing={canAccessRoute('/inbound/cubing')} onConsult={(location) => { setSearch(location); setView('consulta'); }} />}
      {view === 'escanear' && <LocationScanner onConsult={(location) => { setSearch(location); setView('consulta'); }} onUnit={canViewHistory ? (unit) => { setSearchParams({ unidad: unit }); setView('unidad'); } : undefined} />}
      {view === 'catalogo-local' && <OfflineLocationCatalog />}
      {(view === 'mapa-parcial' || view === 'senales') && <LocationInsights inventory={inventory} inventoryLoaded={loaded} lastLoadedAt={lastLoadedAt} mode={view === 'mapa-parcial' ? 'mapa' : 'senales'} onConsult={(location) => { setSearch(location); setView('consulta'); }} onCreateFinding={canViewHistory ? (signal) => { setFindingDraft(signal); setView('hallazgos'); } : undefined} />}
      {view === 'matriz-rack' && <LocationRackGrid canManage={canViewHistory} inventory={inventory} inventoryLoaded={loaded} lastLoadedAt={lastLoadedAt} onConsult={(location) => { setSearch(location); setView('consulta'); }} />}
      {view === 'mapa-3d' && <SpatialMap inventory={inventory} inventoryLoaded={loaded} canManage={canViewHistory} onConsult={(location) => { setSearch(location); setView('consulta'); }} />}
      {view === 'historial' && canViewHistory && <LocationHistory />}
      {view === 'observaciones' && canViewHistory && <LocationObservations />}
      {view === 'unidad' && canViewHistory && <LogisticUnitHistory initialCode={searchParams.get('unidad') || ''} />}
      {view === 'borradores' && canViewHistory && <LocationDrafts />}
      {view === 'sincronizacion' && canViewHistory && <LocationCommandQueue />}
      {view === 'hallazgos' && canViewHistory && <LocationFindings initialSignal={findingDraft} onSignalConsumed={() => setFindingDraft(null)} />}
    </div>;
  }

  return (
    <div className="h-full flex flex-col bg-[#F9FAFB] overflow-hidden">
      {/* HERO — buscador central protagónico */}
      <header className="shrink-0 px-4 pt-6 sm:pt-8 pb-4">
        <div className="max-w-2xl mx-auto text-center">
          <div className="inline-flex w-14 h-14 rounded-2xl bg-white border border-slate-200 shadow-sm items-center justify-center mb-3">
            <MapPin className="text-amber-500" size={28} strokeWidth={2.2} />
          </div>
          <h1 className="text-2xl sm:text-4xl font-black tracking-tighter">
            <span className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 bg-clip-text text-transparent">
              Ubicaciones
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1 font-medium">
            Inventario WMS y ubicaciones visuales de Put Away, siempre sincronizados
          </p>
          {isAdminRole && <LocationNavigation view={view} onChange={(next) => { if (next === 'capacidad') setSimulationDimensions(null); setView(next); }} canViewHistory={canViewHistory} canAccessRoute={canAccessRoute} />}

          {/* Barra de búsqueda con halo animado al enfocar */}
          <div className="relative mt-5 group">
            <div className="absolute -inset-1.5 bg-gradient-to-r from-amber-400/20 to-orange-400/20 rounded-[1.4rem] blur-lg opacity-0 group-focus-within:opacity-100 transition-opacity duration-500" />
            <div className="relative flex items-center gap-3 bg-white border-2 border-slate-100 rounded-2xl px-4 h-14 sm:h-16 shadow-sm transition-all duration-300 focus-within:border-amber-400 focus-within:ring-4 focus-within:ring-amber-100/70 focus-within:-translate-y-0.5">
              <Search
                size={20}
                className="text-slate-300 group-focus-within:text-amber-500 transition-colors shrink-0"
              />
              <input
                ref={searchRef}
                type="text"
                autoFocus
                placeholder="Buscar ubicación, SKU, descripción, serie o partida..."
                className="flex-1 min-w-0 bg-transparent outline-none text-base sm:text-lg font-medium text-slate-900 placeholder:text-slate-300"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search ? (
                <>
                  <span className="text-[11px] text-slate-400 font-mono font-bold shrink-0 tabular-nums">
                    {summaryStats.totalLocations} ubic.
                  </span>
                  <button
                    onClick={() => {
                      setSearch('');
                      searchRef.current?.focus();
                    }}
                    className="w-6 h-6 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center hover:bg-rose-500 hover:text-white transition-all shrink-0"
                  >
                    <X size={13} />
                  </button>
                </>
              ) : (
                <span className="hidden sm:inline text-[10px] text-slate-300 font-mono shrink-0">
                  Ctrl K
                </span>
              )}
            </div>
          </div>

          {search.trim() && qualityResults.length > 0 && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-left text-xs font-semibold text-violet-800">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span>
                Ubicación de Calidad protegida: no se puede sacar productos de ahí. Los resultados
                identificados como Calidad permanecen resguardados.
              </span>
            </div>
          )}

          {absSearchCopy && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-left text-xs font-semibold text-sky-900">
              <Package size={16} className="mt-0.5 shrink-0 text-sky-600" />
              <span>
                <strong>
                  ABS {absSearchResult.rotation.abs_categoria} · {absSearchResult.rotation.rotacion}.
                </strong>{' '}
                {absSearchCopy.detail}
              </span>
            </div>
          )}

          {/* Filtros + acciones */}
          <div className="flex items-center justify-center flex-wrap gap-2 mt-4">
            <div className="flex items-center gap-0.5 bg-slate-100 rounded-lg p-0.5">
              {filterTabs.map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setStockFilter(tab.key)}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${stockFilter === tab.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => setSortAsc((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-all"
            >
              <ArrowUpDown size={13} /> {sortAsc ? 'A→Z' : 'Z→A'}
            </button>
            <button
              onClick={exportCSV}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-all"
            >
              <Download size={13} /> <span className="hidden sm:inline">Exportar</span>
            </button>
            <button
              onClick={() => fetchWarehouseData(true)}
              className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-all"
              title="Actualizar"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </header>

      {/* RESULTADOS */}
      <main ref={parentRef} className="flex-1 overflow-y-auto px-3 sm:px-4 pb-6">
        <div className="max-w-3xl mx-auto">
          {!search.trim() ? (
            <div className="flex flex-col items-center justify-center py-28 text-center">
              <Search size={40} className="text-slate-200 mb-4" />
              <h3 className="text-base font-bold text-slate-400 mb-1">Empieza a escribir</h3>
              <p className="text-xs text-slate-300">
                Busca por ubicación, SKU, descripción, serie o partida para ver resultados
              </p>
            </div>
          ) : loading && filteredGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-28">
              <div className="w-11 h-11 border-4 border-amber-100 border-t-amber-500 rounded-full animate-spin mb-5" />
              <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">
                Cargando datos...
              </p>
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-28">
              <Layers size={40} className="text-slate-200 mb-4" />
              <h3 className="text-base font-bold text-slate-400 mb-1">Sin resultados</h3>
              <p className="text-xs text-slate-300">No se encontró "{search}"</p>
            </div>
          ) : (
            <div className="relative" style={{ height: `${virtualizer.getTotalSize()}px` }}>
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const group = filteredGroups[virtualRow.index];
                return (
                  <div
                    key={group.ubicacion}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    className="absolute top-0 left-0 w-full"
                    style={{ transform: `translateY(${virtualRow.start}px)`, paddingBottom: '8px' }}
                  >
                    <LocationGroup
                      group={group}
                      searchQuery={search}
                      isExpanded={expandedKeys.has(group.ubicacion)}
                      onToggle={() => toggleExpand(group.ubicacion)}
                      flagForItem={flagForItem}
                      onReport={setReportItem}
                      isQualityLocation={qualityLocations.has(
                        String(group.ubicacion || '').trim().toUpperCase()
                      )}
                      rotationForCode={rotationForCode}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
      {reportItem && (
        <LocationReportModal
          item={reportItem}
          locations={Object.keys(inventory)}
          onClose={() => setReportItem(null)}
        />
      )}
    </div>
  );
};

export default WmsLocations;
