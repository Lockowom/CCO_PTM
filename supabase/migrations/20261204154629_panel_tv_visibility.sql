-- Configuración global de visibilidad del Modo TV. No modifica operaciones.
create table public.tms_panel_tv_config (
  id boolean primary key default true check (id),
  owner_auth_uid uuid not null,
  estados_ocultos text[] not null default '{}',
  updated_at timestamptz not null default now()
);

do $$
declare v_uid uuid; v_count integer;
begin
  select count(*), (array_agg(auth_uid))[1] into v_count, v_uid
  from public.tms_usuarios
  where lower(btrim(email)) = 'admin@sistema.com' and activo = true and rol = 'ADMIN' and auth_uid is not null;
  if v_count <> 1 then raise exception 'No se encontró una única cuenta administradora activa para el control TV'; end if;
  insert into public.tms_panel_tv_config (id, owner_auth_uid, estados_ocultos)
  values (true, v_uid, array['Entregado', 'NULA', 'RECHAZADO', 'Sin estado']);
end $$;

alter table public.tms_panel_tv_config enable row level security;
revoke all on public.tms_panel_tv_config from public, anon, authenticated;
grant select on public.tms_panel_tv_config to authenticated;
grant update (estados_ocultos, updated_at) on public.tms_panel_tv_config to authenticated;
create policy panel_tv_config_read on public.tms_panel_tv_config for select to authenticated using (true);
create policy panel_tv_config_owner_update on public.tms_panel_tv_config for update to authenticated
  using (owner_auth_uid = (select auth.uid()) and (select public.is_admin()))
  with check (owner_auth_uid = (select auth.uid()) and (select public.is_admin()));
