# Postventa y Rendiciones: cambios locales

La rama `feat/postventa-rendiciones` prepara tres migraciones aditivas o de reemplazo puntual. Este documento describe la preparación y sus pruebas; el estado efectivo debe verificarse en el historial de despliegue de la base de datos.

- `20261224160616_postventa_correos_admin.sql`: conserva correos sin crear tickets y restringe la lectura y operaciones de hilos a la cuenta ADMIN autenticada `admin@sistema.com`. Los correos nuevos sin ticket se pueden vincular manualmente; los mensajes de una conversación ya vinculada se asocian al ticket existente. Los correos y tickets históricos no se borran.
- `20261224160940_postventa_documentos.sql`: bucket privado y metadatos de documentos PDF/XLS/XLSX por ticket, con RLS y límite de 15 MB. Los documentos registrados impiden eliminar su ticket, para evitar borrar o abandonar archivos de forma accidental; falta definir una política de retiro auditado y limpieza de almacenamiento.
- `20261224161132_postventa_rendiciones_notificaciones.sql`: relación entre ticket y rendición; notificación in-app exclusivamente al usuario activo Oscar Leiva. Si el destinatario no está disponible, el aviso queda pendiente y un administrador puede reintentarlo. No se detiene la creación por una falla del aviso.

El formulario de rendición se reutiliza dentro del ticket. La asociación de una rendición creada es manual y requiere acceso a Rendiciones; el selector consulta las 500 más recientes. Las descargas PDF y Excel siguen requiriendo la cabecera completa.

La validación local usa datos ficticios y un PostgreSQL aislado con IAM simulado. No reemplaza una prueba de Storage, permisos y notificaciones con usuarios reales en un entorno seguro. La APK independiente no forma parte de estos cambios.

Antes de desplegar: comprobar las políticas y funciones remotas vigentes, compatibilidad de los dos conectores de correo, integridad de migraciones, Storage, acceso real de la cuenta administradora y de Oscar, y la recuperación de avisos pendientes. Aplicar solo con autorización de producción.
