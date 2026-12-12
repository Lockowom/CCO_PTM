-- Preparación de la programación: esta migración no registra ni activa trabajos cron.
create table public.wms_ubicacion_reglas_config (
 id boolean primary key default true check (id), habilitado boolean not null default false,
 periodicidad text not null default 'DIARIA' check (periodicidad in ('HORARIA','DIARIA','SEMANAL')),
 max_dias integer not null default 0 check (max_dias between 0 and 3650),
 actualizado_por uuid, actualizado_en timestamptz not null default now()
);
insert into public.wms_ubicacion_reglas_config(id) values(true);
create table public.wms_ubicacion_reglas_config_historial (
 id bigint generated always as identity primary key, actor_uid uuid not null,
 anterior jsonb not null, nuevo jsonb not null, creado_en timestamptz not null default clock_timestamp()
);
alter table public.wms_ubicacion_reglas_config_historial enable row level security;
revoke all on public.wms_ubicacion_reglas_config_historial from public,anon,authenticated;
grant select on public.wms_ubicacion_reglas_config_historial to authenticated;
create policy ubicacion_reglas_config_historial_read on public.wms_ubicacion_reglas_config_historial for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create table public.wms_ubicacion_reglas_ejecuciones (
 id uuid primary key default gen_random_uuid(), inicio timestamptz not null default clock_timestamp(),
 fin timestamptz, estado text not null check (estado in ('EJECUTANDO','OK','ERROR')),
 resultado jsonb, error_sqlstate text, error_mensaje text
);
create index wms_reglas_ejecuciones_fecha_idx on public.wms_ubicacion_reglas_ejecuciones(inicio desc,id desc);
alter table public.wms_ubicacion_reglas_config enable row level security;
alter table public.wms_ubicacion_reglas_ejecuciones enable row level security;
revoke all on public.wms_ubicacion_reglas_config, public.wms_ubicacion_reglas_ejecuciones from public,anon,authenticated;
grant select on public.wms_ubicacion_reglas_config, public.wms_ubicacion_reglas_ejecuciones to authenticated;
create policy ubicacion_reglas_config_read on public.wms_ubicacion_reglas_config for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy ubicacion_reglas_ejecuciones_read on public.wms_ubicacion_reglas_ejecuciones for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));

-- Función privada: sin suplantar auth.uid. Los errores quedan registrados y no
-- se relanzan para que la transacción conserve su diagnóstico.
create function private.ubicaciones_ejecutar_programado() returns void language plpgsql security definer set search_path='' as $$
declare v_config public.wms_ubicacion_reglas_config%rowtype; v_run uuid; v_result jsonb; v_error text; v_state text;
begin
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('ubicaciones-ejecucion-programada',0)) then return; end if;
 select * into v_config from public.wms_ubicacion_reglas_config where id=true;
 if not found or not v_config.habilitado then return; end if;
 insert into public.wms_ubicacion_reglas_ejecuciones(estado) values('EJECUTANDO') returning id into v_run;
 begin
   v_result := private.ubicaciones_evaluar_reglas_interna(v_config.max_dias,v_run,null);
   update public.wms_ubicacion_reglas_ejecuciones set estado='OK',fin=clock_timestamp(),resultado=v_result where id=v_run;
 exception when others then
   get stacked diagnostics v_state = returned_sqlstate, v_error = message_text;
   update public.wms_ubicacion_reglas_ejecuciones set estado='ERROR',fin=clock_timestamp(),error_sqlstate=v_state,error_mensaje=left(v_error,500) where id=v_run;
 end;
end; $$;
revoke all on function private.ubicaciones_ejecutar_programado() from public,anon,authenticated;

-- RPC administrativa: solo agenda este trabajo tras decisión explícita de un admin.
create function public.ubicaciones_configurar_programacion(p_habilitado boolean,p_periodicidad text,p_max_dias integer)
returns void language plpgsql security definer set search_path='' as $$
declare v_cron text; v_anterior jsonb;
begin
 if auth.uid() is null or not coalesce(private.is_admin(),false) then raise exception 'Solo administración puede configurar la programación' using errcode='42501'; end if;
 if p_habilitado is null or p_periodicidad not in ('HORARIA','DIARIA','SEMANAL') or p_max_dias is null or p_max_dias not between 0 and 3650 then raise exception 'Configuración inválida' using errcode='22023'; end if;
 if not exists(select 1 from pg_catalog.pg_extension where extname='pg_cron') then raise exception 'pg_cron no está disponible; no se cambió la configuración' using errcode='55000'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ubicaciones-configuracion-cron',0));
 select to_jsonb(c) into v_anterior from public.wms_ubicacion_reglas_config c where c.id=true for update;
 if exists(select 1 from cron.job where jobname='ubicaciones-evaluar-hallazgos') then perform cron.unschedule('ubicaciones-evaluar-hallazgos'); end if;
 update public.wms_ubicacion_reglas_config set habilitado=p_habilitado,periodicidad=p_periodicidad,max_dias=p_max_dias,actualizado_por=auth.uid(),actualizado_en=clock_timestamp() where id=true;
 insert into public.wms_ubicacion_reglas_config_historial(actor_uid,anterior,nuevo) select auth.uid(),v_anterior,to_jsonb(c) from public.wms_ubicacion_reglas_config c where c.id=true;
 if p_habilitado then
   v_cron := case p_periodicidad when 'HORARIA' then '17 * * * *' when 'DIARIA' then '17 5 * * *' else '17 5 * * 0' end;
   perform cron.schedule('ubicaciones-evaluar-hallazgos',v_cron,'select private.ubicaciones_ejecutar_programado();');
 end if;
end; $$;
revoke all on function public.ubicaciones_configurar_programacion(boolean,text,integer) from public,anon,authenticated;
grant execute on function public.ubicaciones_configurar_programacion(boolean,text,integer) to authenticated;

-- Un evento por hecho insertado, sin destinatarios codificados ni despacho paralelo.
create function private.ubicaciones_emitir_seguimiento() returns trigger language plpgsql security definer set search_path='' as $$
declare v_nombre text; v_actor uuid; v_id uuid; v_payload jsonb;
begin
 if tg_table_name='wms_ubicacion_hallazgo_responsables' then
   v_nombre := 'UBICACION.HALLAZGO_ASIGNADO'; v_actor := new.actor_uid; v_id := new.hallazgo_id;
   v_payload := jsonb_build_object('hallazgo_id',v_id,'responsable_uid',new.responsable_uid,'asignacion_id',new.id);
 elsif tg_table_name='wms_ubicacion_hallazgos_eventos' and new.accion='RESUELTO' then
   v_nombre := 'UBICACION.HALLAZGO_RESUELTO'; v_actor := new.creado_por; v_id := new.hallazgo_id;
   v_payload := jsonb_build_object('hallazgo_id',v_id,'seguimiento_id',new.id);
 else return new;
 end if;
 insert into public.dominio_eventos(nombre,agregado,agregado_id,actor,payload)
 values(v_nombre,'UBICACION',v_id::text,v_actor::text,v_payload);
 return new;
end; $$;
revoke all on function private.ubicaciones_emitir_seguimiento() from public,anon,authenticated;
create trigger ubicaciones_responsable_evento after insert on public.wms_ubicacion_hallazgo_responsables for each row execute function private.ubicaciones_emitir_seguimiento();
create trigger ubicaciones_resolucion_evento after insert on public.wms_ubicacion_hallazgos_eventos for each row execute function private.ubicaciones_emitir_seguimiento();
