# APK "Rendiciones CCO"

Aplicación Android independiente (`com.cco.rendiciones`) dentro del repositorio `CCO_PTM`, conectada directamente a la misma base Supabase de CCO.

## Qué incluye
- **Migración aditiva** (`supabase/migrations/20261225120000_rendiciones_apk.sql`):
  - Permiso `use_rendiciones_app`.
  - Columna `tms_postventa_tecnicos.usuario_id` (vínculo 1:1 técnico ↔ usuario CCO).
  - Enlace interno `rendicion_public_links.es_app = true` (interruptor para pausar envíos desde la APK sin afectar el enlace web).
  - Columna `rendiciones.creado_por_usuario_id`.
  - RPCs `rendicion_app_bootstrap`, `rendicion_app_crear`, `rendicion_app_mis_rendiciones`, `rendicion_app_detalle`, `rendicion_app_registrar_foto`, `rendicion_admin_tecnicos_app`, `rendicion_admin_vincular_tecnico`.
  - Políticas de Storage para que cada técnico suba y vea solo las evidencias de sus propias rendiciones.
- **App dedicada** (`src/apps/rendiciones/` + `vite.rendiciones.config.js` → `dist-rendiciones/`):
  - Ingreso con correo/clave de CCO (y segundo factor TOTP si el usuario lo tiene activo).
  - Bloqueo de ingreso y envío sin conexión a internet.
  - Pantallas: *Mis rendiciones*, *Nueva rendición* (reutiliza `rendicionValidation.js` y `optimizePhoto`) y *Detalle*.
- **Administración CCO**: panel en `Admin → Rendiciones` para vincular cada técnico de Postventa a su usuario CCO.
- **Proyecto Android** (`mobile/rendiciones/capacitor.config.json` + `android-rendiciones/`): convive en el mismo teléfono con `com.cco.wms`.

## Comandos
- Desarrollo local: `npm run dev:rendiciones` (puerto 5174).
- Compilar bundle web: `npm run build:rendiciones`.
- Sincronizar con Android: `npm run cap:rendiciones:sync`.
- Generar APK debug: `npm run apk:rendiciones:debug` → `android-rendiciones/app/build/outputs/apk/debug/app-debug.apk`.

## Antes de pasar a producción
1. Aplicar `supabase/migrations/20261225120000_rendiciones_apk.sql` con autorización de producción.
2. En CCO (`Admin → Roles/Acceso`), otorgar `use_rendiciones_app` a los usuarios autorizados.
3. En CCO (`Admin → Rendiciones`), vincular cada técnico de Postventa a su usuario CCO.
4. Compilar el bundle con las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` de producción y firmar la APK de release con tu keystore.
