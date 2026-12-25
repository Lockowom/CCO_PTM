-- Verificación de 20261225120000_rendiciones_apk.sql sobre el fixture aislado.
-- Uso: fixture → migración → este archivo. Cualquier excepción = falla.
\set ON_ERROR_STOP on
-- Vincular Cesar (usuario 1) a su técnico, como administrador.
set test.perm='on';
set test.uid='00000000-0000-4000-8000-000000000001';
select public.rendicion_admin_vincular_tecnico('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
do $$begin
  begin
    perform public.rendicion_admin_vincular_tecnico('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001');
    raise exception 'Se permitió vincular un usuario a dos técnicos';
  exception when raise_exception then
    if sqlerrm not like 'Ese usuario ya%' then raise; end if;
  end;
end$$;

set role authenticated;

-- Sin permiso: rechazado.
set test.perm='off';
do $$begin
  begin perform public.rendicion_app_bootstrap(); raise exception 'Bootstrap sin permiso';
  exception when insufficient_privilege then null; end;
end$$;

-- Con permiso pero sin técnico vinculado: rechazado.
set test.perm='on';
set test.uid='00000000-0000-4000-8000-000000000002';
do $$begin
  begin perform public.rendicion_app_bootstrap(); raise exception 'Bootstrap sin técnico';
  exception when insufficient_privilege then null; end;
end$$;

-- Usuario vinculado: crea una rendición; el técnico enviado por el cliente se ignora.
set test.uid='00000000-0000-4000-8000-000000000001';
do $$
declare b jsonb; r jsonb; v_id uuid; v_item uuid; v_list jsonb;
begin
  b := public.rendicion_app_bootstrap();
  if b->'tecnico'->>'nombre' <> 'Cesar Tapia' then raise exception 'Técnico incorrecto en bootstrap'; end if;
  if not (b->>'envios_habilitados')::boolean then raise exception 'Envíos deberían estar habilitados'; end if;
  r := public.rendicion_app_crear(jsonb_build_object(
    'solicitante_tecnico_id','20000000-0000-4000-8000-000000000002',
    'items', jsonb_build_array(jsonb_build_object('client_id','c1','descripcion','Bencina','monto',1000))));
  if r->>'tecnico' <> 'Cesar Tapia' then raise exception 'El cliente pudo elegir el técnico'; end if;
  v_id := (r->>'id')::uuid;
  v_item := (r->'items'->0->>'id')::uuid;
  perform set_config('test.report', v_id::text, false);
  perform set_config('test.item', v_item::text, false);
  v_list := public.rendicion_app_mis_rendiciones(10);
  if jsonb_array_length(v_list) <> 1 then raise exception 'Mis rendiciones debería tener 1'; end if;
  perform public.rendicion_app_detalle(v_id);
end$$;

-- Storage: subir evidencia propia permitido; ruta ajena rechazada.
do $$
declare p text := current_setting('test.report')||'/'||current_setting('test.item')||'/'||gen_random_uuid()||'.jpg';
begin
  insert into storage.objects(bucket_id,name,metadata)
  values ('rendicion-evidencias',p,'{"mimetype":"image/jpeg","size":2048}');
  perform public.rendicion_app_registrar_foto(current_setting('test.report')::uuid,current_setting('test.item')::uuid,p);
  if jsonb_array_length(public.rendicion_app_detalle(current_setting('test.report')::uuid)->'fotos') <> 1 then
    raise exception 'Foto no registrada';
  end if;
  begin
    insert into storage.objects(bucket_id,name,metadata)
    values ('rendicion-evidencias',gen_random_uuid()||'/'||gen_random_uuid()||'/'||gen_random_uuid()||'.jpg','{}');
    raise exception 'Se permitió subir a una rendición ajena';
  exception when insufficient_privilege then null; end;
end$$;

-- Otro usuario vinculado no ve ni registra evidencias de Cesar.
reset role;
select public.rendicion_admin_vincular_tecnico('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003');
set role authenticated;
set test.uid='00000000-0000-4000-8000-000000000003';
do $$begin
  if jsonb_array_length(public.rendicion_app_mis_rendiciones(10)) <> 0 then raise exception 'Ve rendiciones ajenas'; end if;
  if exists(select 1 from storage.objects where bucket_id='rendicion-evidencias') then raise exception 'Ve evidencias ajenas'; end if;
  begin perform public.rendicion_app_detalle(current_setting('test.report')::uuid); raise exception 'Detalle ajeno visible';
  exception when raise_exception then if sqlerrm <> 'Rendición no encontrada' then raise; end if; end;
end$$;

-- Interruptor: desactivar el enlace APK bloquea envíos.
reset role;
update public.rendicion_public_links set activo=false where es_app;
set role authenticated;
do $$begin
  begin
    perform public.rendicion_app_crear(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('descripcion','x','monto',1))));
    raise exception 'Envío con APK deshabilitada';
  exception when raise_exception then if sqlerrm not like 'Los envíos desde la APK%' then raise; end if; end;
end$$;
reset role;
select 'OK rendiciones_apk' as resultado;
