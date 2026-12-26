# APK "Rendiciones CCO" (`com.cco.rendiciones`)

Aplicación Android independiente (`com.cco.rendiciones`, versión vigente **`v1.0.4`**) dentro del
repositorio `CCO_PTM`, conectada directamente a la misma base Supabase de CCO con sistema de
actualización OTA automático en 3 fases.

## Arquitectura y migraciones aplicadas
- `20261225120000_rendiciones_apk.sql`:
  - Permiso `use_rendiciones_app`, columna `tms_postventa_tecnicos.usuario_id`, enlace interno `es_app = true`, `rendiciones.creado_por_usuario_id`, RPCs `rendicion_app_*` y políticas de Storage privado por técnico.
- `20261225140000_rendiciones_apk_permisos_tecnicos.sql` y `20261225143000_rendiciones_apk_auto_acceso_tecnicos.sql`:
  - Auto-vinculación 1:1 entre técnicos de Postventa y `tms_usuarios` + asignación automática del rol IAM `rendiciones_apk`.
- `20261225190000_postventa_ticket_rendiciones_auto.sql`:
  - Integración directa de rendiciones dentro de cada ticket de Postventa.
- `20261226104000_modulo_rendiciones_independiente.sql` y `20261226104500_rendiciones_ruta_y_permisos_oleiva.sql`:
  - Separación de **Rendiciones** como módulo independiente en `/gestion/rendiciones` con administración habilitada para `ADMIN` y rol `GERENCIA` (`oleiva`).
- `20261226120000_rendiciones_apk_admin_privado.sql`:
  - RPCs privadas exclusivas de `admin@sistema.com` para monitorear capacidad de BD/Storage y eliminar rendiciones de cualquier usuario desde el menú oculto de la APK.
- `20261226140000_postventa_tecnicos_acceso_rendiciones.sql`:
  - Flujo desde **Post-Venta → Técnicos** para solicitar usuario (notificando a Admin), marcar *No necesita* o crear correo/contraseña directamente con habilitación inmediata en la App de Rendiciones.

## Funcionalidades clave
- **App móvil (`src/apps/rendiciones/` + `vite.rendiciones.config.js` → `dist-rendiciones/`)**:
  - Autenticación con cuenta CCO (correo/clave + TOTP si está activo).
  - Bloqueo de ingreso/envío sin conexión para evitar pérdida de comprobantes.
  - Pantallas: *Mis rendiciones*, *Nueva rendición* (compresión automática de fotos con `optimizePhoto`), *Detalle* y *Menú privado Admin* (5 toques en `✓` o versión, solo `admin@sistema.com`).
  - Actualización OTA automática (overlay visual en 3 fases: detectando → descargando → aplicando) mediante GitHub Releases + Supabase.
- **Panel web en CCO (`/gestion/rendiciones`, `src/pages/Admin/Rendiciones.jsx`)**:
  - Filtros por rango/presets de fecha, folio/búsqueda, estado, técnico y ordenamiento.

## Comandos
- Desarrollo local: `npm run dev:rendiciones` (puerto 5174).
- Compilar bundle web: `npm run build:rendiciones`.
- Sincronizar con Android: `npm run cap:rendiciones:sync`.
- Generar APK debug: `npm run apk:rendiciones:debug` → `android-rendiciones/app/build/outputs/apk/debug/app-debug.apk`.
- Publicación OTA automática: al subir versión en `mobile/rendiciones/package.json` y hacer push a `main`, el workflow `OTA RENDICIONES → BETA (GitHub + Supabase)` publica el bundle automáticamente.
