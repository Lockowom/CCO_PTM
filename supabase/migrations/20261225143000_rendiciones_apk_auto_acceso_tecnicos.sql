-- Auto-vinculación y auto-acceso a la APK Rendiciones para todo técnico de Postventa:
--   1. Al crear o actualizar un técnico en tms_postventa_tecnicos, si existe un
--      usuario CCO activo con el mismo nombre, se vincula automáticamente y se
--      le asigna el rol IAM `rendiciones_apk` (`use_rendiciones_app`).
--   2. Al vincular un técnico manualmente (Admin → Rendiciones), también se le
--      asigna automáticamente `rendiciones_apk` y se refresca IAM.
--   3. Al crear/activar un usuario en tms_usuarios cuyo nombre coincide con un
--      técnico de Postventa aún sin usuario, se vincula y habilita al instante.

begin;

create or replace function public._rendicion_apk_otorgar_rol(p_usuario_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_auth_uid uuid;
  v_role_id uuid;
  v_inserted boolean := false;
begin
  if p_usuario_id is null then return; end if;
  select u.auth_uid into v_auth_uid
  from public.tms_usuarios u
  where u.id = p_usuario_id and u.activo is true and u.auth_uid is not null;
  if v_auth_uid is null then return; end if;

  select id into v_role_id from iam.roles where codigo = 'rendiciones_apk' and activo is true limit 1;
  if v_role_id is null then return; end if;

  insert into iam.assignments (id, principal_type, principal_id, role_id, scope_type, scope_id, scope_code, granted_at)
  select gen_random_uuid(), 'user'::iam.principal_type, v_auth_uid, v_role_id, 'global'::iam.scope_type, null, null, now()
  where not exists (
    select 1 from iam.assignments a
    where a.principal_type = 'user'
      and a.principal_id = v_auth_uid
      and a.role_id = v_role_id
      and a.scope_type = 'global'
  );
  get diagnostics v_inserted = row_count;
  if v_inserted then
    perform authz.refresh_permissions();
  end if;
end $$;
revoke all on function public._rendicion_apk_otorgar_rol(uuid) from public, anon, authenticated;

create or replace function public._trg_tecnico_auto_apk_before()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid;
begin
  if new.usuario_id is null and new.activo is true and lower(btrim(coalesce(new.nombre, ''))) <> 'sin asignar' then
    select min(u.id::text)::uuid into v_uid
    from public.tms_usuarios u
    where u.activo is true
      and lower(btrim(u.nombre)) = lower(btrim(new.nombre))
    having count(*) = 1;
    if v_uid is not null and not exists (
      select 1 from public.tms_postventa_tecnicos t
      where t.usuario_id = v_uid and t.id is distinct from new.id
    ) then
      new.usuario_id := v_uid;
    end if;
  end if;
  return new;
end $$;
revoke all on function public._trg_tecnico_auto_apk_before() from public, anon, authenticated;

create or replace function public._trg_tecnico_auto_apk_after()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.activo is true and new.usuario_id is not null then
    perform public._rendicion_apk_otorgar_rol(new.usuario_id);
  end if;
  return new;
end $$;
revoke all on function public._trg_tecnico_auto_apk_after() from public, anon, authenticated;

drop trigger if exists trg_tecnico_auto_apk_before on public.tms_postventa_tecnicos;
create trigger trg_tecnico_auto_apk_before
before insert or update of nombre, activo, usuario_id on public.tms_postventa_tecnicos
for each row execute function public._trg_tecnico_auto_apk_before();

drop trigger if exists trg_tecnico_auto_apk_after on public.tms_postventa_tecnicos;
create trigger trg_tecnico_auto_apk_after
after insert or update of activo, usuario_id on public.tms_postventa_tecnicos
for each row execute function public._trg_tecnico_auto_apk_after();

create or replace function public._trg_usuario_auto_vincular_tecnico()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_tec_id uuid;
begin
  if new.activo is true and new.auth_uid is not null and nullif(btrim(coalesce(new.nombre, '')), '') is not null then
    if exists (select 1 from public.tms_postventa_tecnicos where usuario_id = new.id and activo is true) then
      perform public._rendicion_apk_otorgar_rol(new.id);
    elsif not exists (select 1 from public.tms_postventa_tecnicos where usuario_id = new.id) then
      select t.id into v_tec_id
      from public.tms_postventa_tecnicos t
      where t.usuario_id is null
        and t.activo is true
        and lower(btrim(t.nombre)) = lower(btrim(new.nombre))
        and lower(btrim(t.nombre)) <> 'sin asignar'
      limit 1;
      if v_tec_id is not null then
        update public.tms_postventa_tecnicos set usuario_id = new.id where id = v_tec_id;
      end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public._trg_usuario_auto_vincular_tecnico() from public, anon, authenticated;

drop trigger if exists trg_usuario_auto_vincular_tecnico on public.tms_usuarios;
create trigger trg_usuario_auto_vincular_tecnico
after insert or update of nombre, auth_uid, activo on public.tms_usuarios
for each row execute function public._trg_usuario_auto_vincular_tecnico();

commit;
