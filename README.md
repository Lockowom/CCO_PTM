# CCO | Control Operacional — PTM

Plataforma integral **WMS + TMS + Calidad + Post-Venta + Rendiciones** para la operación logística
de PTM (insumos y equipos médicos): recepción, bodega, put-away, picking/packing, panel de Notas de
Venta, transporte, inventario, calidad ISO 13485, servicio técnico y rendiciones de gastos.

> **Versiones vigentes:**
> - **CCO Web / APK (`com.cco.wms`):** `v1.55.190` (fuente de verdad: `package.json`)
> - **APK Rendiciones (`com.cco.rendiciones`):** `v1.0.4` (fuente de verdad: `mobile/rendiciones/package.json`)
> - **Historial de cambios:** [`CHANGELOG.md`](CHANGELOG.md)
> - **Documentación técnica canónica:** [`DOCUMENTACION_PROYECTO.md`](DOCUMENTACION_PROYECTO.md)

## 🚀 Stack

- **Frontend:** React 18 · Vite 5 · TailwindCSS 3 · GSAP · Zustand 4 · TanStack React Query 5
- **Backend:** Supabase (PostgreSQL 17 + RLS + Realtime + Storage privado + Edge Functions + `pg_cron`)
  - `server.js` (Express) sirviendo el build en producción con proxys (`/api/geocode`, `/api/route`) y CSP estricta
- **Móvil:** Capacitor 8 (Android) — dos apps independientes (`com.cco.wms` y `com.cco.rendiciones`), escáner de cámara / ML Kit, Haptics y **OTA gratuito con GitHub Releases + Supabase**
- **Offline:** Dexie (cola de sincronización en PDA)
- **Mapas/Rutas:** Leaflet + OSM/OSRM (vía proxy propio) · **Gráficos:** Recharts · **Tests:** Vitest

## 📦 Módulos Vigentes

### 📊 Panel PTM (Notas de Venta)
- **Ingresar N.V. (`/panel/ingresar`)**: Formato *Ingreso Rápido + Cola de Sesión* con animaciones GSAP, barra de **fechas clave siempre visible** (`F. Aprobación Real`, `F. Compromiso +2 d háb. CL`, `F. Despacho`), vistas *Torre de Control* (`Compacta` / `Tarjetas` / `Kanban`), semáforo SLA, filtro de transportistas en `En Ruta` y modal amplio de 2 columnas.
- **Dashboard, Info N.V., Modo TV, Builder, Reaperturas y Configuración**: todos los cálculos de compromiso, SLA, atrasos y tiempos de ciclo usan el calendario oficial de **feriados de Chile** (`src/lib/feriadosChile.js`).
- Ver guía detallada: [`docs/PANEL_PTM_MANUAL_COMPLETO.md`](docs/PANEL_PTM_MANUAL_COMPLETO.md).

### 📥 Inbound
| Módulo | Descripción |
| :--- | :--- |
| Recepción (Importación / Nacional) | Llegadas de proveedores, validación de OC y bultos. |
| Put-Away / Confirmar Ubicaciones | Registro visual en racks con escáner de cámara para ubicaciones y SKU. |
| Carga Masiva | Importación de stock/maestros con historial y control de vigencia. |

### 📤 Outbound y 🚛 TMS
| Módulo | Descripción |
| :--- | :--- |
| Notas de Venta / Picking / Packing (+ TV) / Cubicaje | Preparación con validación de ubicación/SKU, bloqueo de concurrencia, verificación de bultos y cubicaje. |
| Planificación de Rutas / Torre de Control / Conductores | Optimización de rutas, seguimiento de flota, estados de entrega e incidencias. |

### 🏭 Inventario (7 módulos consolidados)
| Módulo | Descripción |
| :--- | :--- |
| **Carteles de Bodega** | Impresión de carteles (código gigante + CODE128) en formato Único/Doble/Cuádruple. |
| **Traspasos y Ajustes** | Módulo nativo agrupado por días/semanas, auto-detección de SKU/descripción/UM, listas desplegables de bodegas y carpetas, exportación Excel exclusiva Admin y notificaciones automáticas desde Postventa/Calidad. |
| **Solicitudes de Ubicaciones** | Bandeja de reportes *"No está aquí"* desde bodega con aprobación/rechazo auditado. |
| **Panel Insumos** | Control operativo de insumos de bodega. |
| **Indicadores de Inventario (BI)** | Capa privada `bi_inventario` (exclusiva `admin@sistema.com`): disponibilidad de críticos, quiebres, inmovilizado, obsolescencia y snapshot diario activable. |
| **Mapa de Calor** | Ocupación física de ubicaciones y racks. |
| **Gestión de Ubicaciones** | Maestro de ubicaciones WMS, protección de ubicaciones `CALIDAD` y auditoría automática. |

> Conteo Cíclico y Análisis de Códigos operan con pestañas internas integradas.

### 🔍 Consultas
| Módulo | Descripción |
| :--- | :--- |
| **Partidas & Series** | Consulta en 4 tablas (`Partidas / Lotes`, `Series / SN`, `Farmapack`, `Pesos`), semáforo **FEFO** (`Vencido`, `≤30d`, `≤90d`, `Vigente`), exportación CSV completa, panel consolidado de vigencia y limpieza automática a las **06:00 AM en días hábiles de Chile** (`pg_cron`). |
| **Ubicaciones WMS** | Consultor rápido virtualizado con stock físico, ubicaciones visuales Put-Away, flags de Calidad y reporte de discrepancias. |

### 🛡️ Calidad (ISO 13485)
- **Checklist de Ingreso**, **Monitoreo de Daños**, **Certificación de Salida** (firma HMAC-SHA256 + verificación pública `/verificar`) y **Asignaciones / Acciones de Calidad** con folios automáticos, vista Tabla/Tarjetas y sincronización de notificaciones hacia Inventario.

### 🔧 Post-Venta / Servicio Técnico
- **Tickets (`TKT-AAAA-###`)**, **Calendario / Agenda** (con notificación automática a Oscar Leiva al agendar), **Bandeja de Correos** (Microsoft Graph), **Rendiciones vinculadas al ticket** y **Portal Público `/soporte`** con creación de solicitudes y botón de **seguimiento público por folio**.
- **Gestión de Técnicos**: muestra credenciales CCO y acceso automático a **App Rendiciones**; permite marcar *Necesita usuario* (notifica a Admin) o *No necesita*, y crear el usuario/contraseña directamente desde el módulo.

### 🧾 Rendiciones (`/gestion/rendiciones`) y APK Rendiciones
- Módulo independiente separado de Configuración (administrado por `ADMIN` y `GERENCIA` / `oleiva`), con filtros avanzados por fecha, folio, estado y técnico.
- **APK Rendiciones (`com.cco.rendiciones` v1.0.4)**: app móvil dedicada con OTA automático en 3 fases, acceso automático para todo técnico vinculado y menú privado owner-only para monitoreo de capacidad BD/Storage.
- Ver detalle completo: [`docs/db/RENDICIONES_APK.md`](docs/db/RENDICIONES_APK.md).

## 🔐 Seguridad y Estabilidad
- RLS en todas las tablas · IAM granular default-deny · RPCs `SECURITY DEFINER` · Storage privado con URLs firmadas · CSP estricta · Retención automática con `pg_cron` · Cumplimiento **Ley 21.719** ([`INFORME_SEGURIDAD_LEY_CHILE.md`](INFORME_SEGURIDAD_LEY_CHILE.md)).
- Auto-recuperación silenciosa ante recargas tras despliegues (`vite:preloadError` + `ErrorBoundary`).

## 🛠️ Desarrollo

```bash
git clone https://github.com/Lockowom/CCO_PTM.git
cd CCO_PTM
npm install

npm run dev               # desarrollo CCO web (Vite)
npm run dev:rendiciones   # desarrollo APK Rendiciones (puerto 5174)
npm test                  # pruebas unitarias (Vitest)
npm run lint              # verificación ESLint
npm run build             # build producción CCO → dist/
npm run build:rendiciones # build producción Rendiciones → dist-rendiciones/
```

## 📚 Documentación Vigente

| Documento | Contenido |
| :--- | :--- |
| [`CHANGELOG.md`](CHANGELOG.md) | Registro cronológico completo de mejoras y versiones. |
| [`DOCUMENTACION_PROYECTO.md`](DOCUMENTACION_PROYECTO.md) | Arquitectura general, módulos, BD y RPCs. |
| [`docs/PANEL_PTM_MANUAL_COMPLETO.md`](docs/PANEL_PTM_MANUAL_COMPLETO.md) | Manual funcional, reglas, SLA y feriados CL del Panel PTM. |
| [`docs/db/RENDICIONES_APK.md`](docs/db/RENDICIONES_APK.md) | Arquitectura, permisos y operación de la APK Rendiciones. |
| [`FLUJO_SISTEMA.md`](FLUJO_SISTEMA.md) | Flujo operativo de punta a punta. |
| [`INFORME_SEGURIDAD_LEY_CHILE.md`](INFORME_SEGURIDAD_LEY_CHILE.md) | Seguridad y cumplimiento legal chileno. |
| [`supabase/README.md`](supabase/README.md) · [`supabase/DIAGRAMA_BD.md`](supabase/DIAGRAMA_BD.md) | Migraciones y esquema de base de datos. |
| [`MANUAL_USUARIO_V2.md`](MANUAL_USUARIO_V2.md) | Manual de usuario. |
| [`CLAUDE.md`](CLAUDE.md) | Reglas de desarrollo para agentes. |

## 📄 Licencia

Proyecto privado CCO/PTM — Todos los derechos reservados 2026.
