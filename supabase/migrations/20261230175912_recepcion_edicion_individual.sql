-- Permiso aditivo de creación y edición. No concede eliminación de recepciones.
insert into public.tms_permisos (id, nombre, modulo)
values ('edit_reception', 'Crear y editar recepciones', 'Inbound')
on conflict (id) do nothing;

insert into iam.permissions (codigo, recurso, accion, descripcion, grupo)
values ('edit_reception', 'reception', 'edit', 'Crear y editar recepciones de importación y nacionales', 'Inbound')
on conflict (codigo) do nothing;

create or replace function public._reception_edit_access()
returns boolean language sql stable security definer
set search_path = public, iam, authz
as $$
  select coalesce(public._reception_write_access(), false)
      or coalesce(public.usuario_tiene_algun_permiso(array['edit_reception']::text[]), false);
$$;
revoke execute on function public._reception_edit_access() from public, anon;
grant execute on function public._reception_edit_access() to authenticated, service_role;

-- Las líneas se reemplazan durante la edición; el borrado de cabeceras y la
-- RPC de eliminación completa siguen reservados al control anterior.
create policy recepciones_insert_edit on public.tms_recepciones for insert to authenticated with check (public._reception_edit_access());
create policy recepciones_update_edit on public.tms_recepciones for update to authenticated using (public._reception_edit_access()) with check (public._reception_edit_access());
create policy recepciones_nac_insert_edit on public.tms_recepciones_nacionales for insert to authenticated with check (public._reception_edit_access());
create policy recepciones_nac_update_edit on public.tms_recepciones_nacionales for update to authenticated using (public._reception_edit_access()) with check (public._reception_edit_access());
create policy recepcion_items_insert_edit on public.tms_recepcion_items for insert to authenticated with check (public._reception_edit_access());
create policy recepcion_items_update_edit on public.tms_recepcion_items for update to authenticated using (public._reception_edit_access()) with check (public._reception_edit_access());
create policy recepcion_items_delete_edit on public.tms_recepcion_items for delete to authenticated using (public._reception_edit_access());
create policy recep_items_nac_insert_edit on public.tms_recepcion_items_nacionales for insert to authenticated with check (public._reception_edit_access());
create policy recep_items_nac_update_edit on public.tms_recepcion_items_nacionales for update to authenticated using (public._reception_edit_access()) with check (public._reception_edit_access());
create policy recep_items_nac_delete_edit on public.tms_recepcion_items_nacionales for delete to authenticated using (public._reception_edit_access());
