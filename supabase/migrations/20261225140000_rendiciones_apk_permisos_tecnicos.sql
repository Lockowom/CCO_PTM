-- Habilita el permiso use_rendiciones_app para Oscar Leiva (rol rendiciones_oscar)
-- y para cualquier técnico de Postventa vinculado a un usuario activo de CCO,
-- refrescando la caché de IAM (authz.refresh_permissions).

begin;

insert into iam.roles (id, codigo, nombre, descripcion, es_sistema, activo)
values (
  gen_random_uuid(),
  'rendiciones_apk',
  'APK Rendiciones',
  'Acceso para enviar y consultar rendiciones propias desde la APK',
  true,
  true
)
on conflict (codigo) do update set activo = true, descripcion = excluded.descripcion;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
from iam.roles r
cross join iam.permissions p
where r.codigo in ('rendiciones_apk', 'rendiciones_oscar')
  and p.codigo = 'use_rendiciones_app'
on conflict do nothing;

insert into iam.assignments (id, principal_type, principal_id, role_id, scope_type, scope_id, scope_code, granted_at)
select gen_random_uuid(), 'user'::iam.principal_type, u.auth_uid, r.id, 'global'::iam.scope_type, null, null, now()
from public.tms_postventa_tecnicos t
join public.tms_usuarios u on u.id = t.usuario_id
cross join iam.roles r
where t.activo is true
  and u.activo is true
  and u.auth_uid is not null
  and r.codigo = 'rendiciones_apk'
  and not exists (
    select 1 from iam.assignments a
    where a.principal_type = 'user'
      and a.principal_id = u.auth_uid
      and a.role_id = r.id
      and a.scope_type = 'global'
  );

select authz.refresh_permissions();

commit;
