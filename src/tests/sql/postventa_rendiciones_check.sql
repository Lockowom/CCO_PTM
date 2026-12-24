set test.role='service_role';
select public.ingesta_pv_correo('correo-1','sin-caso',null,'Remitente','r@example.invalid','','','Asunto','Cuerpo','');
select public.ingesta_pv_correo('correo-1','sin-caso',null,'Remitente','r@example.invalid','','','Asunto','Cuerpo','');
do $$begin
 if (select count(*) from public.tms_postventa_tickets)<>1 then raise exception 'Se creó un ticket por correo'; end if;
 if (select count(*) from public.tms_postventa_correos where ticket_id is null)<>1 then raise exception 'Ingesta sin ticket o idempotencia incorrecta'; end if;
end$$;
set test.role='authenticated'; set test.perm='on'; set test.admin='on';
set test.uid='00000000-0000-4000-8000-000000000002';
set role authenticated;
do $$begin
 if exists(select 1 from public.tms_postventa_correos) then raise exception 'Otro administrador puede leer correos'; end if;
 begin perform public.pv_correos_ticket('TKT-1'); raise exception 'Se permitió leer el hilo'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set test.uid='00000000-0000-4000-8000-000000000001';
set role authenticated;
do $$begin
 if (select count(*) from public.tms_postventa_correos)<>1 then raise exception 'Admin autorizado no ve el correo'; end if;
 perform public.reasociar_pv_correo('correo-1','TKT-1');
 if jsonb_array_length(public.pv_correos_ticket('TKT-1'))<>1 then raise exception 'No se vinculó el correo'; end if;
end$$;
insert into public.postventa_documentos(id,ticket_id,nombre,ruta,tipo,tamano) values ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','cotizacion.pdf','20000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000001','application/pdf',100);
insert into storage.objects(bucket_id,name) values ('postventa-documentos','20000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000001');
update public.postventa_documentos set estado='listo' where id='30000000-0000-4000-8000-000000000001';
do $$begin if not exists(select 1 from storage.objects where bucket_id='postventa-documentos') then raise exception 'No se puede leer el adjunto listo'; end if; end$$;
reset role;
insert into public.rendiciones(id,folio,solicitante_tecnico_nombre) values ('40000000-0000-4000-8000-000000000001',1,'Técnico de prueba');
do $$begin
 if (select count(*) from public.notificacion where destinatario_id='10000000-0000-4000-8000-000000000002' and canal='in-app')<>1 then raise exception 'Aviso a Oscar incorrecto'; end if;
 if (select count(*) from public.notificacion)<>1 then raise exception 'Aviso enviado a otro destinatario'; end if;
 if (select count(*) from public.rendicion_avisos_pendientes where notificacion_id is not null)<>1 then raise exception 'Falta trazabilidad del aviso'; end if;
end$$;
set role authenticated;
do $$begin if exists(select 1 from public.notificacion) then raise exception 'Otro usuario puede leer el aviso privado de Oscar'; end if; end$$;
reset role;
set test.uid='00000000-0000-4000-8000-000000000002';
set role authenticated;
do $$begin if (select count(*) from public.notificacion)<>1 then raise exception 'Oscar no puede leer su aviso'; end if; end$$;
reset role;
set test.uid='00000000-0000-4000-8000-000000000001';
set role authenticated;
insert into public.postventa_rendicion_vinculos(ticket_id,rendicion_id) values ('20000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001');
reset role;
set test.uid='00000000-0000-4000-8000-000000000002'; set test.admin='off'; set test.perm='off';
set role authenticated;
do $$begin
 if exists(select 1 from public.postventa_documentos) or exists(select 1 from storage.objects) then raise exception 'Lectura de adjuntos sin permiso'; end if;
 if exists(select 1 from public.postventa_rendicion_vinculos) then raise exception 'Lectura de vínculos sin permiso'; end if;
end$$;
reset role;
update public.tms_usuarios set activo=false where nombre='Oscar Leiva';
insert into public.rendiciones(id,folio,solicitante_tecnico_nombre) values ('40000000-0000-4000-8000-000000000002',2,'Técnico de prueba');
do $$begin
 if not exists(select 1 from public.rendicion_avisos_pendientes where rendicion_id='40000000-0000-4000-8000-000000000002' and notificacion_id is null) then raise exception 'Falta aviso pendiente'; end if;
end$$;
update public.tms_usuarios set activo=true where nombre='Oscar Leiva';
set test.uid='00000000-0000-4000-8000-000000000001'; set test.perm='on';
set role authenticated;
do $$declare resultado jsonb; begin
 resultado:=public.rendicion_reintentar_avisos();
 if (resultado->>'enviados')::integer<>1 or (resultado->>'pendientes')::integer<>0 then raise exception 'El reintento no entregó el aviso'; end if;
end$$;
reset role;
do $$begin if (select count(*) from public.notificacion)<>2 then raise exception 'Faltan avisos o se generaron duplicados'; end if; end$$;
