-- Habilita view_rendiciones y manage_rendiciones para el rol GERENCIA (Oscar Leiva)
-- y actualiza las rutas de notificaciones pendientes de /admin/rendiciones a /gestion/rendiciones.

begin;

update public.tms_roles
   set permisos_json = (
     select jsonb_agg(distinct val)
     from jsonb_array_elements(
       coalesce(permisos_json, '[]'::jsonb) || '["view_rendiciones","manage_rendiciones"]'::jsonb
     ) as t(val)
   )
 where id = 'GERENCIA';

update public.notificacion
   set payload = jsonb_set(payload, '{route}', '"/gestion/rendiciones"'::jsonb, true)
 where coalesce(payload->>'route', '') = '/admin/rendiciones';

commit;
