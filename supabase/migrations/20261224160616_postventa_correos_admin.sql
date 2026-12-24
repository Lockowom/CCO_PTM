-- La bandeja y el contenido de los correos son privados de la cuenta administradora.
-- Las rutas de ingesta existentes conservan los mensajes, sin crear tickets.
create or replace function public.pv_puede_ver_correos()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tms_usuarios u join auth.users a on a.id = u.auth_uid
    where u.auth_uid = auth.uid() and u.activo is true and u.rol = 'ADMIN'
      and lower(btrim(a.email)) = 'admin@sistema.com'
  );
$$;
revoke all on function public.pv_puede_ver_correos() from public, anon;
grant execute on function public.pv_puede_ver_correos() to authenticated, service_role;

drop policy if exists pv_correos_select on public.tms_postventa_correos;
create policy pv_correos_select on public.tms_postventa_correos for select to authenticated
  using (public.pv_puede_ver_correos());

create or replace function public.pv_correos_ticket(p_numero text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.pv_puede_ver_correos() then
    raise exception 'Acceso reservado a la cuenta administradora autorizada' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id_correo',c.id_correo,'remitente_nombre',c.remitente_nombre,'remitente_email',c.remitente_email,
    'para',c.para,'cc',c.cc,'asunto',c.asunto,'cuerpo',c.cuerpo,'adjuntos',c.adjuntos,'recibido',c.recibido
  ) order by c.recibido,c.created_at,c.id),'[]'::jsonb) into v
  from public.tms_postventa_correos c join public.tms_postventa_tickets t on t.id=c.ticket_id
  where t.numero=p_numero;
  return v;
end $$;

create or replace function public.ingesta_pv_correo(
  p_id_correo text, p_conversation_id text default null, p_recibido text default null,
  p_remitente_nombre text default '', p_remitente_email text default '',
  p_para text default '', p_cc text default '', p_asunto text default '',
  p_cuerpo text default '', p_adjuntos text default ''
) returns public.tms_postventa_tickets language plpgsql security definer set search_path = '' as $$
declare r public.tms_postventa_tickets; v_conv text; v_recibido timestamptz;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Ingesta reservada al servicio autorizado' using errcode='42501';
  end if;
  if coalesce(btrim(p_id_correo),'')='' then raise exception 'id_correo requerido'; end if;
  if exists (select 1 from public.tms_postventa_descartados d where d.id_correo=p_id_correo) then return null; end if;
  if exists (select 1 from public.tms_postventa_correos c where c.id_correo=p_id_correo) then
    select t.* into r from public.tms_postventa_correos c join public.tms_postventa_tickets t on t.id=c.ticket_id where c.id_correo=p_id_correo;
    return r;
  end if;
  v_conv := coalesce(nullif(btrim(p_conversation_id),''),p_id_correo);
  begin v_recibido := nullif(btrim(coalesce(p_recibido,'')),'')::timestamptz;
  exception when invalid_datetime_format or datetime_field_overflow then v_recibido := null; end;
  select t.* into r from public.tms_postventa_tickets t where t.conversation_id=v_conv order by t.created_at limit 1;
  insert into public.tms_postventa_correos(id_correo,conversation_id,ticket_id,remitente_nombre,remitente_email,para,cc,asunto,cuerpo,adjuntos,recibido)
  values(p_id_correo,v_conv,r.id,nullif(btrim(p_remitente_nombre),''),nullif(btrim(p_remitente_email),''),nullif(btrim(p_para),''),nullif(btrim(p_cc),''),nullif(btrim(p_asunto),''),p_cuerpo,nullif(btrim(p_adjuntos),''),coalesce(v_recibido,now()))
  on conflict (id_correo) do nothing;
  return r;
end $$;
revoke all on function public.ingesta_pv_correo(text,text,text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ingesta_pv_correo(text,text,text,text,text,text,text,text,text,text) to service_role;

-- Las RPC antiguas operan con privilegios elevados: también deben comprobar identidad.
create or replace function public.eliminar_pv_correo(p_id_correo text,p_descartar boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare v_nombre text;
begin
  if not public.pv_puede_ver_correos() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  select u.nombre into v_nombre from public.tms_usuarios u where u.auth_uid=auth.uid() and u.activo is true limit 1;
  if p_descartar then
    insert into public.tms_postventa_descartados(id_correo,motivo,descartado_por,descartado_por_nombre)
      values(p_id_correo,'correo eliminado',auth.uid(),v_nombre) on conflict(id_correo) do nothing;
  end if;
  delete from public.tms_postventa_correos where id_correo=p_id_correo;
end $$;

create or replace function public.reasociar_pv_correo(p_id_correo text,p_numero_destino text)
returns public.tms_postventa_tickets language plpgsql security definer set search_path = '' as $$
declare v_dest public.tms_postventa_tickets; v_conv text;
begin
  if not public.pv_puede_ver_correos() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  select * into v_dest from public.tms_postventa_tickets where numero=btrim(p_numero_destino) limit 1;
  if v_dest.id is null then raise exception 'El ticket destino no existe'; end if;
  select conversation_id into v_conv from public.tms_postventa_correos where id_correo=p_id_correo;
  if not found then raise exception 'El correo no existe'; end if;
  if v_dest.conversation_id is null and v_conv is not null then
    update public.tms_postventa_tickets set conversation_id=v_conv,updated_at=now() where id=v_dest.id returning * into v_dest;
  end if;
  update public.tms_postventa_correos set ticket_id=v_dest.id,conversation_id=coalesce(v_dest.conversation_id,v_conv) where id_correo=p_id_correo;
  return v_dest;
end $$;
