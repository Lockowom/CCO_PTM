-- Relación explícita: una rendición existente puede vincularse a un ticket.
create table public.postventa_rendicion_vinculos (
  ticket_id uuid not null references public.tms_postventa_tickets(id) on delete cascade,
  rendicion_id uuid not null references public.rendiciones(id) on delete cascade,
  creado_por uuid not null default auth.uid(),
  creado_en timestamptz not null default now(),
  primary key(ticket_id,rendicion_id)
);
alter table public.postventa_rendicion_vinculos enable row level security;
revoke all on public.postventa_rendicion_vinculos from public,anon;
grant select,insert on public.postventa_rendicion_vinculos to authenticated;
create policy pv_rendicion_ver on public.postventa_rendicion_vinculos for select to authenticated using (
  public.pv_puede_ver_documentos()
  and public.usuario_tiene_algun_permiso(array['view_rendiciones','manage_rendiciones'])
);
create policy pv_rendicion_crear on public.postventa_rendicion_vinculos for insert to authenticated with check (
  creado_por=auth.uid()
  and public.pv_puede_adjuntar_documentos()
  and public.usuario_tiene_algun_permiso(array['view_rendiciones','manage_rendiciones'])
);

-- Cola durable para no perder el aviso si el destinatario no está configurado.
-- La política existente permite inspección administrativa: para este tipo de
-- aviso se exige además ser el destinatario, incluso en consultas directas.
create policy rendicion_aviso_privado on public.notificacion as restrictive for select to authenticated using (
  coalesce(payload->>'tipo','') <> 'RENDICION_OSCAR'
  or exists (select 1 from public.tms_usuarios u where u.auth_uid=auth.uid() and u.activo is true and u.id=notificacion.destinatario_id)
);

create table public.rendicion_avisos_pendientes (
  rendicion_id uuid primary key references public.rendiciones(id) on delete cascade,
  notificacion_id bigint,
  intentos integer not null default 0,
  ultimo_error text,
  creado_en timestamptz not null default now(),
  enviado_en timestamptz
);
alter table public.rendicion_avisos_pendientes enable row level security;
revoke all on public.rendicion_avisos_pendientes from public,anon,authenticated;

create function public._rendicion_enviar_aviso(p_rendicion_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_receptor uuid; v_n integer; v_r public.rendiciones; v_notificacion bigint;
begin
  perform 1 from public.rendicion_avisos_pendientes where rendicion_id=p_rendicion_id and notificacion_id is null for update;
  if not found then return false; end if;
  update public.rendicion_avisos_pendientes set intentos=intentos+1 where rendicion_id=p_rendicion_id;
  select count(*) into v_n from public.tms_usuarios where activo is true and lower(btrim(nombre))='oscar leiva';
  if v_n<>1 then
    update public.rendicion_avisos_pendientes set ultimo_error='Destinatario activo ausente o ambiguo' where rendicion_id=p_rendicion_id;
    return false;
  end if;
  select id into v_receptor from public.tms_usuarios where activo is true and lower(btrim(nombre))='oscar leiva';
  select * into v_r from public.rendiciones where id=p_rendicion_id;
  begin
    insert into public.notificacion(canal,destinatario_id,titulo,mensaje,payload)
    values ('in-app',v_receptor,'Nueva rendición',
      coalesce(nullif(v_r.solicitante_tecnico_nombre,''),'Un usuario') || ' registró una rendición.',
      jsonb_build_object('tipo','RENDICION_OSCAR','route','/admin/rendiciones','rendicion_id',v_r.id,'folio',v_r.folio))
    returning id into v_notificacion;
    update public.rendicion_avisos_pendientes set notificacion_id=v_notificacion,enviado_en=now(),ultimo_error=null where rendicion_id=p_rendicion_id;
    return true;
  exception when others then
    update public.rendicion_avisos_pendientes set ultimo_error=left(sqlstate || ': ' || sqlerrm,500) where rendicion_id=p_rendicion_id;
    return false;
  end;
end $$;
revoke all on function public._rendicion_enviar_aviso(uuid) from public,anon,authenticated;

create function public._rendicion_encolar_aviso()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.rendicion_avisos_pendientes(rendicion_id) values(new.id) on conflict do nothing;
  perform public._rendicion_enviar_aviso(new.id);
  return new;
end $$;
revoke all on function public._rendicion_encolar_aviso() from public,anon,authenticated;
create trigger rendicion_aviso_oscar after insert on public.rendiciones for each row execute function public._rendicion_encolar_aviso();

create function public.rendicion_reintentar_avisos()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_total integer:=0; v_enviados integer:=0;
begin
  if not coalesce(public.usuario_tiene_algun_permiso(array['manage_rendiciones']),false) then raise exception 'Acceso denegado' using errcode='42501'; end if;
  for r in select rendicion_id from public.rendicion_avisos_pendientes where notificacion_id is null order by creado_en limit 100 loop
    v_total:=v_total+1;
    if public._rendicion_enviar_aviso(r.rendicion_id) then v_enviados:=v_enviados+1; end if;
  end loop;
  return jsonb_build_object('procesados',v_total,'enviados',v_enviados,'pendientes',(select count(*) from public.rendicion_avisos_pendientes where notificacion_id is null));
end $$;
revoke all on function public.rendicion_reintentar_avisos() from public,anon;
grant execute on function public.rendicion_reintentar_avisos() to authenticated;
