import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

// ── Datos con forma de CCO (los que devolverían las RPC/tablas reales) ──────
const hoy = new Date();
const hoyYmd = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
const TICKETS = [
  {
    id: 't1',
    numero: 'TKT-2026-001',
    fecha_apertura: '2026-07-09',
    cliente: 'Hospital Regional',
    region: 'Metropolitana de Santiago',
    contacto: null,
    equipo_modelo: 'ADE X100',
    numero_serie: 'SN-1',
    tipo_solicitud: 'Falla Técnica',
    prioridad: 'Alta',
    tecnico_asignado: 'Cesar Tapia',
    estado: 'Abierto',
    fecha_programada: hoyYmd,
    hora_programada: '09:30:00',
    descripcion: 'Equipo no enciende',
    cotizar: 'No',
    fecha_cierre: null,
    resultado: null,
    observaciones: null,
    origen: 'Manual'
  },
  {
    id: 't2',
    numero: 'TKT-2026-002',
    fecha_apertura: '2026-07-08',
    cliente: 'Clínica Correo',
    region: 'Valparaíso',
    contacto: null,
    equipo_modelo: 'GIVAS V2',
    numero_serie: null,
    tipo_solicitud: 'Otro',
    prioridad: 'Media',
    tecnico_asignado: 'Sin Asignar',
    estado: 'Cerrado',
    descripcion: 'Desde correo',
    cotizar: 'No',
    fecha_cierre: '2026-07-09',
    resultado: 'Resuelto',
    observaciones: null,
    origen: 'Correo'
  }
];
const TECNICOS = [
  { id: 'tec1', nombre: 'Cesar Tapia', activo: true, orden: 1 },
  { id: 'tec2', nombre: 'Sin Asignar', activo: true, orden: 99 }
];
const DASHBOARD = {
  resumen: {
    total: 2,
    abiertos: 1,
    en_proceso: 0,
    pendiente_cliente: 0,
    cerrados: 1,
    prioridad_alta: 1
  },
  tiempos: { promedio_dias: 1, min_dias: 1, max_dias: 1, cerrados_mes: 1, sin_tecnico: 1 },
  por_tipo: { 'Falla Técnica': 1, Otro: 1 },
  por_estado: { Abierto: 1, Cerrado: 1 },
  por_tecnico: {
    'Cesar Tapia': { total: 1, abiertos: 1 },
    'Sin Asignar': { total: 1, abiertos: 0 }
  },
  tickets_recientes: TICKETS
};

const TABLE_DATA = {
  tms_postventa_tickets: TICKETS,
  tms_postventa_tecnicos: TECNICOS
};
const calls = vi.hoisted(() => ({ rpc: vi.fn() }));
const nvPanel = vi.hoisted(() => vi.fn());
vi.mock('../services/panelPtm', () => ({ fetchNvPanelPorCanal: nvPanel }));
const RPC_DATA = {
  pv_dashboard: DASHBOARD,
  listar_pv_tecnicos_detalle: TECNICOS,
  crear_pv_ticket: TICKETS[0],
  actualizar_pv_ticket: TICKETS[0],
  pv_familias_stock: [
    { familia: 'NGE', skus: 423, ejemplo: 'MANGO DE BISTURI Nº 3' },
    { familia: '0GI', skus: 52, ejemplo: 'CINTURON GIVAS' }
  ],
  pv_correos_ticket: [
    {
      id_correo: 'EID-A',
      remitente_nombre: 'Juan',
      remitente_email: 'juan@hospital.cl',
      para: 'postventa@ptm.cl',
      cc: '',
      asunto: 'Falla balanza',
      cuerpo: 'No enciende',
      adjuntos: '',
      recibido: '2026-06-18T10:00:00Z'
    }
  ]
};

function builder(data) {
  const res = { data, error: null, count: Array.isArray(data) ? data.length : null };
  const b = {};
  [
    'select',
    'order',
    'limit',
    'eq',
    'is',
    'or',
    'ilike',
    'gte',
    'lte',
    'in',
    'range',
    'not'
  ].forEach((m) => (b[m] = () => b));
  b.maybeSingle = () =>
    Promise.resolve({ data: Array.isArray(data) ? data[0] || null : data, error: null });
  b.single = b.maybeSingle;
  b.then = (resolve) => resolve(res);
  return b;
}

vi.mock('../supabase', () => ({
  supabase: {
    from: (table) => builder(TABLE_DATA[table] ?? []),
    rpc: (name, params) => { calls.rpc(name, params); return Promise.resolve({ data: RPC_DATA[name] ?? [], error: null }); }
  }
}));

const auth = vi.hoisted(() => ({ email: 'admin@sistema.com' }));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', rol: 'ADMIN', email: auth.email, es_admin_delegado: false, nombre: 'QA Tester' },
    hasPermission: () => true,
    logout: vi.fn()
  })
}));

import Postventa from '../pages/Postventa/Postventa';

function wrap(ui, route = '/postventa/tickets') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Post-Venta / Servicio Técnico (integrado en CCO)', () => {
  beforeEach(() => { cleanup(); vi.clearAllMocks(); auth.email = 'admin@sistema.com'; });

  it('monta el módulo y lista los tickets de CCO', async () => {
    wrap(<Postventa />);
    expect(screen.getByRole('heading', { name: /Servicio/i })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('TKT-2026-001')).toBeInTheDocument());
    // Chip de estado + prioridad del ticket.
    expect(screen.getByText('Hospital Regional')).toBeInTheDocument();
    expect(screen.getAllByText('Abierto').length).toBeGreaterThan(0);
  });

  it('la sección Dashboard (deep-link ?tab=dashboard) muestra los KPIs', async () => {
    wrap(<Postventa />, '/postventa/tickets?tab=dashboard');
    await waitFor(() => expect(screen.getByText('Carga por técnico')).toBeInTheDocument());
    expect(screen.getByText('Tiempos de resolución')).toBeInTheDocument();
  });

  it('la sección Nuevo Ticket (deep-link ?tab=nuevo) muestra el formulario de alta', async () => {
    wrap(<Postventa />, '/postventa/tickets?tab=nuevo');
    await waitFor(() => expect(screen.getByText(/Nuevo ticket de servicio/i)).toBeInTheDocument());
    expect(screen.getByText(/Cliente \/ Hospital/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Crear Ticket/i })).toBeInTheDocument();
  });

  it('asocia la N.V. Orange seleccionada y limpia el resultado al cambiar el número', async () => {
    nvPanel.mockResolvedValue({ nv: '7001', canal: 'Orange', nvPtm: '97369', nvOrange: '7001', cliente: 'Hospital Regional' });
    wrap(<Postventa />, '/postventa/tickets?tab=nuevo');
    fireEvent.change(screen.getByLabelText('Canal de la nota de venta'), { target: { value: 'orange' } });
    const input = screen.getByPlaceholderText(/N° de N.V./);
    fireEvent.change(input, { target: { value: '7001' } });
    fireEvent.click(screen.getByRole('button', { name: /Traer/i }));
    await waitFor(() => expect(nvPanel).toHaveBeenCalledWith('7001', 'orange'));
    expect(await screen.findByText('N.V. Orange 7001')).toBeInTheDocument();
    expect(screen.getByText('N.V. PTM asociada')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '7002' } });
    expect(screen.queryByText('N.V. Orange 7001')).not.toBeInTheDocument();
  });

  it('la Bandeja de Correos (deep-link ?tab=bandeja) muestra los casos de correo por gestionar', async () => {
    wrap(<Postventa />, '/postventa/tickets?tab=bandeja');
    expect(screen.getByText('Bandeja de Correos')).toBeInTheDocument();
    // El ticket origen='Correo' (TKT-2026-002) aparece (carga asíncrona) y se puede derivar.
    await waitFor(() => expect(screen.getByText('TKT-2026-002')).toBeInTheDocument());
    expect(screen.getByText(/Derivar a técnico/i)).toBeInTheDocument();
  });

  it('otro administrador no abre la bandeja mediante un enlace directo', async () => {
    auth.email = 'otro@example.invalid';
    wrap(<Postventa />, '/postventa/tickets?tab=bandeja');
    await waitFor(() => expect(screen.getByText('TKT-2026-001')).toBeInTheDocument());
    expect(screen.queryByText('Bandeja de Correos')).not.toBeInTheDocument();
  });

  it('muestra adjuntos y rendiciones en el detalle del ticket', async () => {
    wrap(<Postventa />);
    await screen.findByText('TKT-2026-001');
    fireEvent.click(screen.getAllByRole('button', { name: /Editar/i })[0]);
    expect(screen.getByRole('region', { name: 'Cotizaciones y documentos' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Rendiciones del ticket' })).toBeInTheDocument();
    expect(screen.getByText(/Historial del ticket/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Siguiente:|Dar por terminado/ })).not.toBeInTheDocument();
  });

  it('permite cambiar el estado desde el selector y guardar el ticket', async () => {
    wrap(<Postventa />);
    await screen.findByText('TKT-2026-001');
    fireEvent.click(screen.getAllByRole('button', { name: /Editar/i })[0]);
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'En Proceso' } });
    fireEvent.click(screen.getByRole('button', { name: /^Guardar$/i }));
    await waitFor(() => expect(calls.rpc).toHaveBeenCalledWith('actualizar_pv_ticket', expect.objectContaining({
      p_numero: 'TKT-2026-001', p_campos: expect.objectContaining({ estado: 'En Proceso' })
    })));
  });

  it('la sección Calendario (deep-link ?tab=calendario) muestra la grilla mensual', async () => {
    wrap(<Postventa />, '/postventa/tickets?tab=calendario');
    await waitFor(() => expect(screen.getByText('Lun')).toBeInTheDocument());
    expect(screen.getByText('Dom')).toBeInTheDocument();
    expect(screen.getByText(/Ubicar por/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Ubicar por')).toHaveValue('fecha_programada');
    const agenda = screen.getByRole('region', { name: 'Agenda del día seleccionado' });
    await waitFor(() => expect(within(agenda).getByText('09:30')).toBeInTheDocument());
    fireEvent.click(within(agenda).getByRole('button', { name: /TKT-2026-001/ }));
    expect(screen.getByRole('region', { name: 'Cotizaciones y documentos' })).toBeInTheDocument();
  });

  it('permite reprogramar un ticket sin cambiar su estado', async () => {
    wrap(<Postventa />, '/postventa/tickets?tab=calendario');
    fireEvent.click(await screen.findByRole('button', { name: 'Agendar visita' }));
    const formulario = screen.getByRole('region', { name: 'Agendar visita' });
    fireEvent.change(within(formulario).getByPlaceholderText(/al menos 2 caracteres/i), { target: { value: 'Hospital' } });
    fireEvent.click(await within(formulario).findByRole('button', { name: /TKT-2026-001/ }));
    fireEvent.change(within(formulario).getByLabelText(/Hora de visita/), { target: { value: '14:15' } });
    fireEvent.click(within(formulario).getByRole('button', { name: 'Guardar reprogramación' }));
    await waitFor(() => expect(calls.rpc).toHaveBeenCalledWith('actualizar_pv_ticket', {
      p_numero: 'TKT-2026-001', p_campos: { fecha_programada: hoyYmd, hora_programada: '14:15' }
    }));
  });

  it('la sección Técnicos (deep-link ?tab=tecnicos) lista el catálogo editable', async () => {
    wrap(<Postventa />, '/postventa/tickets?tab=tecnicos');
    expect(screen.getByPlaceholderText(/Nombre del técnico/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Cesar Tapia')).toBeInTheDocument());
  });
});
