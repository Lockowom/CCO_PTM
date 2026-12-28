import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  WalletCards,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { signedUrls } from '../../lib/storageUrl';
import { downloadRendicionExcel, downloadRendicionPDF } from '../../lib/exportRendicion';
import { cleanHumanText, hasRealLetters, TIPOS_FONDO } from '../../lib/rendicionValidation';
import { rendicionesAdmin } from '../../services/rendicionesService';
import './Rendiciones.css';
import './RendicionesExtras.css';

const money = (value) => `$ ${Number(value || 0).toLocaleString('es-CL')}`;

function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDatePresetRange(preset) {
  const today = new Date();
  if (preset === 'hoy') {
    const iso = toIsoDate(today);
    return { from: iso, to: iso };
  }
  if (preset === '7d') {
    const start = new Date(today);
    start.setDate(today.getDate() - 6);
    return { from: toIsoDate(start), to: toIsoDate(today) };
  }
  if (preset === 'mes') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: toIsoDate(start), to: toIsoDate(today) };
  }
  if (preset === 'mes_anterior') {
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 0);
    return { from: toIsoDate(start), to: toIsoDate(end) };
  }
  return { from: '', to: '' };
}

export default function Rendiciones() {
  const { user, hasPermission } = useAuth();
  const canManage =
    hasPermission('manage_rendiciones') || user?.rol === 'ADMIN' || user?.es_admin_delegado;
  const canComplete = canManage || hasPermission('complete_rendiciones');

  const [data, setData] = useState({
    rendiciones: [],
    centros: [],
    colaboradores: [],
    por_tecnico: []
  });
  const [loading, setLoading] = useState(true);

  // Filtros del panel
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [techFilter, setTechFilter] = useState('todos');
  const [datePreset, setDatePreset] = useState('todas');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState('recientes');

  // Modal de detalle
  const [detail, setDetail] = useState(null);
  const [headerDraft, setHeaderDraft] = useState(null);
  const [savingHeader, setSavingHeader] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dashboard, colaboradores] = await Promise.all([
        rendicionesAdmin.dashboard(500),
        rendicionesAdmin.colaboradoresDetalle()
      ]);
      setData({ ...dashboard, colaboradores });
    } catch (error) {
      toast.error(error.message || 'No se pudieron cargar las rendiciones.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const applyPreset = (preset) => {
    setDatePreset(preset);
    const { from, to } = getDatePresetRange(preset);
    setDateFrom(from);
    setDateTo(to);
  };

  const clearFilters = () => {
    setQuery('');
    setStatusFilter('todos');
    setTechFilter('todos');
    setDatePreset('todas');
    setDateFrom('');
    setDateTo('');
    setSortBy('recientes');
  };

  const hasActiveFilters =
    Boolean(query.trim()) ||
    statusFilter !== 'todos' ||
    techFilter !== 'todos' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    sortBy !== 'recientes';

  const statusOptions = useMemo(() => {
    const unique = new Set();
    (data.rendiciones || []).forEach((r) => {
      if (r.estado) unique.add(String(r.estado));
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b, 'es'));
  }, [data.rendiciones]);

  const technicianOptions = useMemo(() => {
    const unique = new Set();
    (data.rendiciones || []).forEach((r) => {
      const name = r.solicitante_tecnico_nombre || r.responsable_nombre;
      if (name) unique.add(String(name));
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b, 'es'));
  }, [data.rendiciones]);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('es');

    const matches = (data.rendiciones || []).filter((r) => {
      // Filtro de texto (folio, técnico, responsable, centro, estado, tickets)
      if (term) {
        const ticketsText = Array.isArray(r.tickets)
          ? r.tickets.map((tk) => `${tk.numero || ''} ${tk.cliente || ''}`).join(' ')
          : '';
        const fields = [
          r.folio,
          r.folio_texto,
          r.solicitante_tecnico_nombre,
          r.responsable_nombre,
          r.centro_costo_codigo,
          r.centro_costo_nombre,
          r.estado,
          ticketsText
        ];
        const hit = fields.some((value) =>
          String(value || '')
            .toLocaleLowerCase('es')
            .includes(term)
        );
        if (!hit) return false;
      }

      // Filtro de estado
      if (statusFilter === '__pendientes__') {
        if (r.cabecera_completa) return false;
      } else if (statusFilter === '__completas__') {
        if (!r.cabecera_completa) return false;
      } else if (statusFilter !== 'todos') {
        if (String(r.estado || '') !== statusFilter) return false;
      }

      // Filtro de técnico
      if (techFilter !== 'todos') {
        const techName = r.solicitante_tecnico_nombre || r.responsable_nombre || '';
        if (techName !== techFilter) return false;
      }

      // Filtro de fechas (YYYY-MM-DD)
      const fecha = String(r.fecha_rendicion || '').slice(0, 10);
      if (dateFrom && (!fecha || fecha < dateFrom)) return false;
      if (dateTo && (!fecha || fecha > dateTo)) return false;

      return true;
    });

    const sorted = [...matches];
    if (sortBy === 'antiguas') {
      sorted.sort((a, b) => String(a.fecha_rendicion || '').localeCompare(String(b.fecha_rendicion || '')));
    } else if (sortBy === 'mayor_monto') {
      sorted.sort((a, b) => Number(b.total || 0) - Number(a.total || 0));
    } else if (sortBy === 'menor_monto') {
      sorted.sort((a, b) => Number(a.total || 0) - Number(b.total || 0));
    } else if (sortBy === 'folio') {
      sorted.sort((a, b) => String(b.folio || '').localeCompare(String(a.folio || '')));
    } else {
      sorted.sort((a, b) => {
        const diffFecha = String(b.fecha_rendicion || '').localeCompare(String(a.fecha_rendicion || ''));
        if (diffFecha !== 0) return diffFecha;
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      });
    }
    return sorted;
  }, [data.rendiciones, query, statusFilter, techFilter, dateFrom, dateTo, sortBy]);

  const summary = useMemo(() => {
    let totalMonto = 0;
    let pendientes = 0;
    let completas = 0;
    for (const r of filtered) {
      totalMonto += Number(r.total || 0);
      if (r.cabecera_completa) completas += 1;
      else pendientes += 1;
    }
    return {
      count: filtered.length,
      totalMonto,
      pendientes,
      completas
    };
  }, [filtered]);

  const openDetail = async (id) => {
    try {
      const found = await rendicionesAdmin.detalle(id);
      const urls = await signedUrls(
        'rendicion-evidencias',
        found.fotos.map((photo) => photo.storage_path),
        900
      );
      found.fotos = found.fotos.map((photo) => ({ ...photo, url: urls[photo.storage_path] || '' }));
      setDetail(found);
      setHeaderDraft({
        fecha_rendicion: found.rendicion.fecha_rendicion || '',
        centro_costo_id: found.rendicion.centro_costo_id || '',
        responsable_rut: found.rendicion.responsable_rut || '',
        direccion_area: found.rendicion.direccion_area || '',
        unidad: found.rendicion.unidad || '',
        tecnico: found.rendicion.tecnico || found.rendicion.solicitante_tecnico_nombre || '',
        tipo_fondo: found.rendicion.tipo_fondo || '',
        fondo_por_rendir: found.rendicion.fondo_por_rendir || '',
        detalle: found.rendicion.detalle || ''
      });
    } catch (error) {
      toast.error(error.message);
    }
  };

  const saveHeader = async (event) => {
    event.preventDefault();
    if (!canComplete || !detail || !headerDraft) return;
    const payload = {
      ...headerDraft,
      responsable_rut: cleanHumanText(headerDraft.responsable_rut),
      direccion_area: cleanHumanText(headerDraft.direccion_area),
      unidad: cleanHumanText(headerDraft.unidad),
      tecnico: cleanHumanText(headerDraft.tecnico),
      detalle: cleanHumanText(headerDraft.detalle),
      fondo_por_rendir: headerDraft.fondo_por_rendir || null
    };
    if (!payload.centro_costo_id || !payload.fecha_rendicion || !payload.tipo_fondo)
      return toast.error('Completa fecha, centro de costo y tipo de fondo.');
    if (
      ![payload.direccion_area, payload.unidad, payload.tecnico, payload.detalle].every(
        hasRealLetters
      )
    )
      return toast.error('Los campos de texto deben contener información real.');
    setSavingHeader(true);
    try {
      await rendicionesAdmin.completarCabecera(detail.rendicion.id, payload);
      toast.success('Datos de la rendición completados. El PDF ya está habilitado.');
      await openDetail(detail.rendicion.id);
      await load();
    } catch (error) {
      toast.error(error.message || 'No fue posible guardar los datos de la rendición.');
    } finally {
      setSavingHeader(false);
    }
  };

  const deleteReport = async (report) => {
    if (!canManage) return;
    const confirmation = window.prompt(
      `Esta acción elimina la rendición y sus evidencias. Escribe ${report.folio} para confirmar.`
    );
    if (confirmation !== report.folio) {
      if (confirmation != null) toast.error('El folio no coincide. No se eliminó nada.');
      return;
    }
    try {
      await rendicionesAdmin.eliminar(report.id);
      if (detail?.rendicion?.id === report.id) setDetail(null);
      toast.success(`${report.folio} eliminada y registrada en auditoría.`);
      await load();
    } catch (error) {
      toast.error(error.message || 'No se pudo eliminar la rendición.');
    }
  };

  return (
    <main className="ra-page">
      <header className="ra-header">
        <div className="ra-icon">
          <WalletCards />
        </div>
        <div>
          <span>GESTIÓN · RENDICIONES</span>
          <h1>Panel de rendiciones</h1>
          <p>Filtra por fechas, folio, estado o técnico, revisa comprobantes y exporta a PDF/Excel.</p>
        </div>
        <button type="button" onClick={load} disabled={loading}>
          <RefreshCw size={17} className={loading ? 'spin' : ''} /> Actualizar
        </button>
      </header>

      <section className="ra-metrics">
        <article>
          <WalletCards />
          <div>
            <b>{summary.count}</b>
            <span>{hasActiveFilters ? `de ${data.rendiciones.length} rendiciones` : 'Rendiciones registradas'}</span>
          </div>
        </article>
        <article>
          <DollarSign />
          <div>
            <b>{money(summary.totalMonto)}</b>
            <span>Monto total filtrado</span>
          </div>
        </article>
        <article>
          <Clock />
          <div>
            <b>{summary.pendientes}</b>
            <span>Pendientes de completar</span>
          </div>
        </article>
        <article>
          <CheckCircle2 />
          <div>
            <b>{summary.completas}</b>
            <span>Listas para exportar</span>
          </div>
        </article>
      </section>

      <section className="ra-panel">
        <div className="ra-filters-shell">
          <div className="ra-filters-top">
            <div className="ra-filters-heading">
              <Filter size={16} />
              <div>
                <h2>Rendiciones recibidas</h2>
                <p>
                  Mostrando <strong>{filtered.length}</strong> de {data.rendiciones.length} · Total:{' '}
                  <strong>{money(summary.totalMonto)}</strong>
                </p>
              </div>
            </div>

            <div className="ra-date-presets" role="group" aria-label="Rangos rápidos de fecha">
              {[
                { id: 'todas', label: 'Todas' },
                { id: 'hoy', label: 'Hoy' },
                { id: '7d', label: '7 días' },
                { id: 'mes', label: 'Este mes' },
                { id: 'mes_anterior', label: 'Mes anterior' }
              ].map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`ra-preset-btn ${datePreset === preset.id ? 'active' : ''}`}
                  onClick={() => applyPreset(preset.id)}
                >
                  {preset.label}
                </button>
              ))}
              {hasActiveFilters && (
                <button type="button" className="ra-clear-btn" onClick={clearFilters}>
                  <RotateCcw size={13} /> Limpiar
                </button>
              )}
            </div>
          </div>

          <div className="ra-filters-grid">
            <label className="ra-filter-field ra-filter-search">
              <span>Buscar folio, técnico o ticket</span>
              <div className="ra-input-icon">
                <Search size={15} />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ej.: REN-2026-000001, Oscar, PV-…"
                />
              </div>
            </label>

            <label className="ra-filter-field">
              <span>
                <Calendar size={12} /> Desde
              </span>
              <input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateFrom(e.target.value);
                }}
              />
            </label>

            <label className="ra-filter-field">
              <span>
                <Calendar size={12} /> Hasta
              </span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateTo(e.target.value);
                }}
              />
            </label>

            <label className="ra-filter-field">
              <span>Estado</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="todos">Todos los estados</option>
                <option value="__pendientes__">Pendientes de completar</option>
                <option value="__completas__">Listas para exportar</option>
                {statusOptions.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>

            <label className="ra-filter-field">
              <span>Técnico</span>
              <select value={techFilter} onChange={(e) => setTechFilter(e.target.value)}>
                <option value="todos">Todos los técnicos</option>
                {technicianOptions.map((tech) => (
                  <option key={tech} value={tech}>
                    {tech}
                  </option>
                ))}
              </select>
            </label>

            <label className="ra-filter-field">
              <span>Ordenar por</span>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                <option value="recientes">Más recientes</option>
                <option value="antiguas">Más antiguas</option>
                <option value="mayor_monto">Mayor monto</option>
                <option value="menor_monto">Menor monto</option>
                <option value="folio">Folio</option>
              </select>
            </label>
          </div>
        </div>

        <div className="ra-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Folio</th>
                <th>Fecha</th>
                <th>Realizada por</th>
                <th>Responsable</th>
                <th>Centro de costo</th>
                <th>Gastos</th>
                <th>Fotos</th>
                <th>Total</th>
                <th>Estado</th>
                {canManage && <th>Acción</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} onClick={() => openDetail(r.id)}>
                  <td>
                    <b>{r.folio}</b>
                    {Array.isArray(r.tickets) && r.tickets.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                        {r.tickets.map((tk) => (
                          <span
                            key={tk.id}
                            title={tk.cliente || tk.numero}
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: 999,
                              background: '#eef2ff',
                              color: '#3730a3'
                            }}
                          >
                            {tk.numero}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>{new Date(`${r.fecha_rendicion}T12:00:00`).toLocaleDateString('es-CL')}</td>
                  <td>
                    <b>{r.solicitante_tecnico_nombre || 'Sin identificar'}</b>
                  </td>
                  <td>{r.responsable_nombre || '—'}</td>
                  <td>
                    {r.centro_costo_codigo ? `${r.centro_costo_codigo} · ` : ''}
                    {r.centro_costo_nombre || 'Pendiente'}
                  </td>
                  <td>{r.items}</td>
                  <td>{r.fotos}</td>
                  <td>
                    <b>{money(r.total)}</b>
                  </td>
                  <td>
                    <span
                      className={`ra-state ${r.cabecera_completa ? 'ra-state-ok' : 'ra-state-pending'}`}
                      style={
                        r.estado === 'Abierta'
                          ? { background: '#ffedd5', color: '#c2410c', fontWeight: 800 }
                          : undefined
                      }
                    >
                      {r.estado === 'Abierta' ? 'En curso · Abierta' : r.estado}
                    </span>
                  </td>
                  {canManage && (
                    <td>
                      <button
                        type="button"
                        className="ra-delete-report"
                        title={`Eliminar ${r.folio}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          deleteReport(r);
                        }}
                      >
                        <Trash2 size={16} /> Eliminar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && filtered.length === 0 && (
            <div className="ra-empty">
              No se encontraron rendiciones con los filtros actuales.
              {hasActiveFilters && (
                <button
                  type="button"
                  className="ra-clear-btn"
                  style={{ marginLeft: 10 }}
                  onClick={clearFilters}
                >
                  <RotateCcw size={13} /> Limpiar filtros
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {detail && (
        <div
          className="ra-modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDetail(null);
          }}
        >
          <section className="ra-modal">
            <header>
              <div>
                <span>RENDICIÓN</span>
                <h2>{detail.rendicion.folio_texto}</h2>
                <p>
                  {detail.rendicion.responsable_nombre} · {money(detail.rendicion.total)}
                </p>
              </div>
              <div className="ra-modal-actions">
                <button
                  disabled={!detail.rendicion.cabecera_completa}
                  title={
                    detail.rendicion.cabecera_completa
                      ? 'Descargar PDF'
                      : 'Completa primero el bloque 01'
                  }
                  onClick={() =>
                    downloadRendicionPDF(detail).catch((error) =>
                      toast.error(error.message || 'No se pudo generar el PDF.')
                    )
                  }
                >
                  <Download size={16} /> PDF
                </button>
                <button
                  disabled={!detail.rendicion.cabecera_completa}
                  title={
                    detail.rendicion.cabecera_completa
                      ? 'Descargar Excel'
                      : 'Completa primero el bloque 01'
                  }
                  onClick={() =>
                    downloadRendicionExcel(detail).catch((error) =>
                      toast.error(error.message || 'No se pudo generar el Excel.')
                    )
                  }
                >
                  <FileSpreadsheet size={16} /> Excel
                </button>
                <button
                  type="button"
                  className="close"
                  aria-label="Cerrar detalle de rendición"
                  onClick={() => setDetail(null)}
                >
                  <X />
                </button>
              </div>
            </header>
            {!detail.rendicion.cabecera_completa && (
              <div className="ra-completion-alert">
                <b>Pendiente de completar</b>
                Completa y guarda el bloque 01 antes de descargar el PDF o Excel.
              </div>
            )}
            {canComplete && headerDraft && (
              <form className="ra-header-editor" onSubmit={saveHeader}>
                <div className="ra-editor-title">
                  <span>01</span>
                  <div>
                    <h3>Datos de la rendición</h3>
                    <p>Completa y corrige la cabecera administrativa antes de exportar.</p>
                  </div>
                </div>
                <div className="ra-editor-grid">
                  <label>
                    Responsable
                    <input value={detail.rendicion.responsable_nombre || 'Oscar Leiva'} disabled />
                  </label>
                  <label>
                    RUT responsable *
                    <input
                      value={headerDraft.responsable_rut}
                      onChange={(e) =>
                        setHeaderDraft({ ...headerDraft, responsable_rut: e.target.value })
                      }
                      placeholder="16.068.403-8"
                    />
                  </label>
                  <label>
                    Fecha de rendición *
                    <input
                      type="date"
                      max={new Date().toLocaleDateString('en-CA')}
                      value={headerDraft.fecha_rendicion}
                      onChange={(e) =>
                        setHeaderDraft({ ...headerDraft, fecha_rendicion: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Centro de costo *
                    <select
                      value={headerDraft.centro_costo_id}
                      onChange={(e) =>
                        setHeaderDraft({ ...headerDraft, centro_costo_id: e.target.value })
                      }
                    >
                      <option value="">Seleccionar…</option>
                      {(data.centros || []).map((center) => (
                        <option key={center.id} value={center.id}>
                          {center.codigo} · {center.nombre}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Dirección / área *
                    <input
                      value={headerDraft.direccion_area}
                      onChange={(e) =>
                        setHeaderDraft({ ...headerDraft, direccion_area: e.target.value })
                      }
                      placeholder="Operaciones"
                    />
                  </label>
                  <label>
                    Unidad *
                    <input
                      value={headerDraft.unidad}
                      onChange={(e) => setHeaderDraft({ ...headerDraft, unidad: e.target.value })}
                      placeholder="PV - ST"
                    />
                  </label>
                  <label>
                    Técnico *
                    <input
                      value={headerDraft.tecnico}
                      onChange={(e) => setHeaderDraft({ ...headerDraft, tecnico: e.target.value })}
                      placeholder="Nombre del técnico"
                    />
                  </label>
                  <label>
                    Tipo de fondo *
                    <select
                      value={headerDraft.tipo_fondo}
                      onChange={(e) =>
                        setHeaderDraft({ ...headerDraft, tipo_fondo: e.target.value })
                      }
                    >
                      <option value="">Seleccionar…</option>
                      {TIPOS_FONDO.map((type) => (
                        <option key={type}>{type}</option>
                      ))}
                    </select>
                  </label>
                  {headerDraft.tipo_fondo === 'Fondo por rendir' && (
                    <label>
                      Monto fondo por rendir *
                      <input
                        type="number"
                        min="1"
                        max="999999999"
                        value={headerDraft.fondo_por_rendir}
                        onChange={(e) =>
                          setHeaderDraft({ ...headerDraft, fondo_por_rendir: e.target.value })
                        }
                      />
                    </label>
                  )}
                  <label className="ra-editor-full">
                    Detalle general *
                    <textarea
                      maxLength="500"
                      value={headerDraft.detalle}
                      onChange={(e) => setHeaderDraft({ ...headerDraft, detalle: e.target.value })}
                      placeholder="Detalle administrativo de la rendición…"
                    />
                  </label>
                </div>
                <button className="ra-save-header" disabled={savingHeader}>
                  <Save size={17} /> {savingHeader ? 'Guardando…' : 'Guardar y habilitar descarga'}
                </button>
              </form>
            )}
            <div className="ra-section-label">
              <span>02</span>
              <b>Detalle de gastos enviado</b>
            </div>
            <div className="ra-detail-grid">
              <div>
                <b>Fecha</b>
                <span>
                  {new Date(`${detail.rendicion.fecha_rendicion}T12:00:00`).toLocaleDateString(
                    'es-CL'
                  )}
                </span>
              </div>
              <div>
                <b>Centro de costo</b>
                <span>
                  {detail.rendicion.centro_costo_codigo} · {detail.rendicion.centro_costo_nombre}
                </span>
              </div>
              <div>
                <b>Tipo de fondo</b>
                <span>
                  {detail.rendicion.tipo_fondo}
                  {detail.rendicion.fondo_por_rendir
                    ? ` · ${money(detail.rendicion.fondo_por_rendir)}`
                    : ''}
                </span>
              </div>
              <div>
                <b>Realizada por</b>
                <span>{detail.rendicion.solicitante_tecnico_nombre || 'Sin identificar'}</span>
              </div>
              <div>
                <b>RUT / área</b>
                <span>
                  {detail.rendicion.solicitante_rut || '—'} ·{' '}
                  {detail.rendicion.solicitante_direccion_area || '—'}
                </span>
              </div>
              <div>
                <b>Estado</b>
                <span>{detail.rendicion.estado}</span>
              </div>
            </div>
            <div className="ra-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nº</th>
                    <th>Fecha</th>
                    <th>Descripción</th>
                    <th>Categoría</th>
                    <th>Documento</th>
                    <th>Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.id}>
                      <td>{item.orden}</td>
                      <td>{new Date(`${item.fecha}T12:00:00`).toLocaleDateString('es-CL')}</td>
                      <td>{item.descripcion}</td>
                      <td>
                        {item.categoria_nombre}
                        <small>{item.subcategoria_nombre}</small>
                      </td>
                      <td>
                        {item.tipo_documento}
                        <small>{item.numero_documento}</small>
                      </td>
                      <td>{money(item.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {detail.fotos.length > 0 && (
              <div className="ra-gallery">
                {detail.fotos.map((photo) => (
                  <a href={photo.url} target="_blank" rel="noreferrer" key={photo.id}>
                    <img src={photo.url} alt="Comprobante" />
                    <span>
                      <ExternalLink size={15} /> Abrir
                    </span>
                  </a>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
