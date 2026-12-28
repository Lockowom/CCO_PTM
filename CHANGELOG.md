# Changelog — CCO PTM & APK Rendiciones

Registro oficial de mejoras funcionales, arquitectura, base de datos y lanzamientos OTA/APK.

---

## CCO `v1.55.192` & APK Rendiciones `v1.0.5` — 2026-12-28
- **Rendiciones abiertas multi-día (`20261228200000_rendiciones_abiertas_multidia.sql`, `NuevaRendicion.jsx`, `DetalleRendicion.jsx`, `MisRendiciones.jsx`, `RendicionesApp.jsx`, `Admin/Rendiciones.jsx`)**:
  - Permite guardar una rendición en estado **`Abierta`** para actividades de varios días (ej. 1 semana) sin cerrarla automáticamente.
  - Al seleccionar un ticket que ya tiene una rendición abierta, avisa al técnico y ofrece continuar el mismo folio para no duplicar rendiciones.
  - Desde el detalle de una rendición abierta se pueden **agregar más gastos y boletas** (hasta 50 gastos y 40 fotos, sin límite de 24 h) y **Finalizar y enviar** cuando termina la actividad.
- **Corrección fotos en iOS (`NuevaRendicion.jsx`, `RendicionPublica.jsx`)**:
  - Eliminado `capture="environment"` y cambiado a `accept="image/*"` para que en iPhone/Safari se muestre el menú nativo (Fototeca / Tomar foto / Seleccionar archivo) en lugar de forzar solo cámara.
- **Versión Web móvil / PWA para iPhone (`RendicionesIosWeb.jsx`, `TicketsIosWeb.jsx`, `manifest-rendiciones.webmanifest`, `manifest-tickets.webmanifest`)**:
  - Habilitadas las rutas `/app-rendiciones` y `/app-tickets` con login CCO, banner de instalación en pantalla de inicio para iOS y navegación móvil limpia.
- **OTA Android**: publicadas **APK Rendiciones `v1.0.5`** (`versionCode 5`) y **APK WMS CCO `v1.55.192`** (`versionCode 129`).

## CCO `v1.55.191` — 2026-12-28
- **Post-Venta · Correlativo de Tickets (`20261228160000_fix_postventa_tickets_correlativo.sql`, `SolicitudPublica.jsx`)**:
  - Renumeración atómica de todos los tickets existentes a secuencia continua `TKT-2026-001` .. `TKT-2026-008` (sincronizada con `CAL-2026-001` .. `CAL-2026-008` y con las referencias en Calidad sin enlaces rotos).
  - Blindaje de `siguiente_pv_numero()` y trigger `trg_pv_ticket_correlativo_guard` para asegurar correlativos limpios hacia adelante (próximo ticket: `TKT-2026-009`).
- **OTA Android**: publicada `v1.55.191` (`versionCode 128`) en GitHub Releases + Supabase BETA.

## CCO `v1.55.190` — 2026-12-26
- **Marca PTM + CCO (`CcoBrandLockup.jsx`, `Navbar.jsx`, `SidebarBrand.jsx`)**: nuevo encabezado limpio con el logo oficial `ptm health care`, separador vertical fino, tipografía **CCO** con animación **GSAP** (entrada letra por letra + efecto elástico en ola al interactuar) y subtítulo *Control Operacional*. Eliminadas las etiquetas `SYSTEM`, `WMS` y `Operativo` / `En línea`.
- **OTA Android**: publicada `v1.55.190` (`versionCode 127`) en GitHub Releases + Supabase BETA.

## CCO `v1.55.189` — 2026-12-26
- **Partidas & Series (`Batches.jsx`, `batchesFefo.js`, `StockFreshness.jsx`, `useStockFreshness.js`)**:
  - Semáforo **FEFO** (`Vencido`, `Crítico ≤30d`, `Por vencer ≤90d`, `Vigente`) en Partidas y Farmapack, ordenamiento FEFO y filtro rápido `≤90d / Vencidos`.
  - Corrección de exportación CSV (ahora exporta todas las columnas reales), sub-filtro en todos los campos y auto-cambio a la pestaña con resultados.
  - Panel consolidado de frescura de las 4 tablas (`Partidas`, `Series`, `Farmapack`, `Pesos`) con zona horaria oficial `America/Santiago`.
  - Migración `20261226143000_cleanup_stock_diario_dias_habiles_cl.sql`: limpieza automática de las 06:00 AM restringida a **días hábiles de Chile** (excluye fines de semana y feriados oficiales CL).
- **Post-Venta → Técnicos (`TabTecnicos.jsx`, `postventaService.js`, `NotificationBell.jsx`)**:
  - Migración `20261226140000_postventa_tecnicos_acceso_rendiciones.sql`: estado de acceso CCO (`CON_USUARIO`, `SOLICITADO`, `NO_NECESITA`, `SIN_DEFINIR`) y credenciales visibles para envío al técnico.
  - Botón *Necesita usuario* con notificación automática a Admin y botón *No necesita*.
  - Modal Admin para crear/vincular usuario CCO + contraseña directamente desde el módulo con activación automática de acceso a **App Rendiciones** y aviso de vuelta al solicitante.
- **Panel PTM · Ingresar N.V. (`FormNV.jsx`)**:
  - Barra de **fechas clave siempre visible** (`F. Aprobación Real`, `F. Compromiso +2 d háb. CL`, `F. Despacho`) con accesos rápidos de 1 clic (`Hoy`, `Próx. hábil`, `Ayer`), vista previa de día de la semana y alertas de feriados/fines de semana CL.
- **Estabilidad web (`main.jsx`, `ErrorBoundary.jsx`)**: auto-recuperación silenciosa (con enfriamiento de 15 s) ante errores de chunks/CSS obsoletos tras despliegues nuevos (`vite:preloadError`).

## CCO `v1.55.188` — 2026-12-26
- **Panel PTM · Ingresar N.V.**: rediseño *Formato 2 — Ingreso Rápido + Cola de Sesión* con animaciones GSAP en `FormNV.jsx` y `PanelIngresar.jsx`.

## CCO `v1.55.187` — 2026-12-26
- **Calendario oficial de feriados de Chile (`src/lib/feriadosChile.js`)**: fuente única de verdad con feriados fijos, móviles (Semana Santa, Ley 19.668, Ley 20.215, Pueblos Indígenas) integrada en todos los cálculos de fecha compromiso, SLA, tiempos de ciclo, atrasos y alertas del Panel PTM.

## CCO `v1.55.186` — 2026-12-26
- **Panel PTM · Detalle N.V.**: nuevo modal amplio de 2 columnas (*Formato 2*), eliminando el stepper vertical de Progreso, con botón de avance rápido en cabecera y resumen fijo lateral.

## CCO `v1.55.185` — 2026-12-26
- **Panel PTM · Torre de Control (`ControlTowerViews.jsx`)**: vistas intercambiables `Compacta` / `Tarjetas` / `Kanban`, semáforo SLA, filtros de urgencia y barra *Transportes en Ruta* con badges por transportista.

## CCO `v1.55.184` — 2026-12-26
- **Panel PTM**: eliminación de la pestaña obsoleta `Consolidados`, pestañas superiores animadas con indicador deslizante GSAP y buscador compactado.

## CCO `v1.55.183` — 2026-12-26
- **Panel de Rendiciones (`/gestion/rendiciones`)**: interfaz depurada con filtros por rangos/presets de fecha, folio/búsqueda, estado, técnico y orden.

## CCO `v1.55.182` — 2026-12-26
- **Módulo Rendiciones independiente**: separado de Configuración en menú, Vistas y permisos IAM, trasladado a `/gestion/rendiciones` con acceso para rol `GERENCIA` (`oleiva`). Migraciones `20261226104000` y `20261226104500`.

## APK Rendiciones `v1.0.4` — 2026-12-26
- **Menú privado Admin (`admin@sistema.com`)**: acceso oculto (5 toques en versión/`✓`) con monitor de capacidad de BD y Storage + gestión/eliminación global de rendiciones. Migración `20261226120000_rendiciones_apk_admin_privado.sql`.
- **v1.0.3**: overlay visual de actualización OTA en 3 fases y chequeo automático al abrir la app.

## CCO `v1.55.178` – `v1.55.181` — 2026-12-25 / 2026-12-26
- **Put-Away (`v1.55.181`)**: escáner de cámara habilitado para ubicaciones y códigos SKU con vista compacta renovada.
- **Centro de Notificaciones (`v1.55.180`)**: detalle enriquecido con folio, cliente, equipo, prioridad y navegación directa (`20261226040000_notificaciones_detalladas.sql`).
- **Post-Venta (`v1.55.179`)**:
  - Seguimiento público de tickets para clientes desde `/soporte` (`20261226030000_pv_seguimiento_publico.sql`).
  - Corrección de eliminación de tickets con modal nativo y limpieza de adjuntos (`20261226033000_fix_eliminar_pv_ticket.sql`).
  - Integración de rendiciones directamente dentro de cada ticket (`20261225190000_postventa_ticket_rendiciones_auto.sql`).
- **Traspasos y Ajustes (`v1.55.178`)**: rediseño nativo agrupado por días/semanas, auto-detección de SKU/descripción/UM, listas desplegables de bodegas y carpetas, Excel exclusivo Admin, archivo 2026 y notificaciones automáticas desde Postventa/Calidad (`20261226020000_postventa_calidad_notificar_inventario_traspaso.sql`).
- **Inventario**: consolidación del menú a 7 módulos clave + **Indicadores de Inventario** (esquema privado `bi_inventario` con snapshot diario activable).
- **Calidad**: folios automáticos por tarea (`20261226012000_calidad_folios_tareas.sql`), modal de asignación centrado en portal y vista Tabla/Tarjetas.
- **Limpieza general**: eliminación de módulos obsoletos (*Control de Despacho*, *Historial N.V.*, *Estado N.V.*), corrección del buscador rápido `Ctrl+K`, limpieza automática de stock 06:00 AM y optimización preventiva de base de datos Supabase (`20261225170000` / `20261225180000`).
