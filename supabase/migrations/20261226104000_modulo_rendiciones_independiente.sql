-- Registra Rendiciones como módulo independiente en tms_modules_config
-- para que aparezca en Configuración -> Vistas y pueda activarse/desactivarse
-- de forma autónoma (separado de Configuración/Admin).

begin;

insert into public.tms_modules_config (id, enabled, label, description, updated_at, updated_by)
values (
  'rendiciones',
  true,
  'Rendiciones',
  'Módulo independiente de rendiciones de gastos, aprobación, exportación y APK móvil.',
  now(),
  'migration'
)
on conflict (id) do update
set
  enabled = true,
  label = excluded.label,
  description = excluded.description,
  updated_at = now();

commit;
