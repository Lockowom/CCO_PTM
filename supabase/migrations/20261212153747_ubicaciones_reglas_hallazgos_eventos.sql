-- Evaluación explícita y acotada de reglas documentales, sin efectos sobre inventario.
create index wms_hallazgo_regla_clave_idx on public.wms_ubicacion_hallazgos (regla_clave, creado_en desc) where regla_clave is not null;
create table public.wms_ubicacion_evaluaciones (
  id uuid primary key, actor_uid uuid, solicitud jsonb not null, resultado jsonb not null,
  creado_en timestamptz not null default now()
);
alter table public.wms_ubicacion_evaluaciones enable row level security;
revoke all on public.wms_ubicacion_evaluaciones from public, anon, authenticated;
grant select on public.wms_ubicacion_evaluaciones to authenticated;
create policy ubicaciones_evaluaciones_manager_select on public.wms_ubicacion_evaluaciones for select to authenticated
  using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));

-- Historial por evaluación y último avistamiento; no supone resolución física.
create table public.wms_ubicacion_reglas_detecciones (
 evaluacion_id uuid not null references public.wms_ubicacion_evaluaciones(id) deferrable initially deferred,
 regla_clave text not null, detectado_en timestamptz not null default clock_timestamp(),
 primary key(evaluacion_id,regla_clave)
);
create index wms_reglas_detecciones_clave_idx on public.wms_ubicacion_reglas_detecciones(regla_clave,detectado_en desc);
create table public.wms_ubicacion_reglas_estado (
 regla_clave text primary key, primera_deteccion timestamptz not null default clock_timestamp(),
 ultima_deteccion timestamptz not null default clock_timestamp(), detecciones bigint not null default 1,
 ultima_evaluacion uuid, estado_observacion text not null default 'OBSERVADA' check (estado_observacion in ('OBSERVADA','NO_OBSERVADA_EN_EVALUACION'))
);
alter table public.wms_ubicacion_reglas_detecciones enable row level security;
alter table public.wms_ubicacion_reglas_estado enable row level security;
revoke all on public.wms_ubicacion_reglas_detecciones,public.wms_ubicacion_reglas_estado from public,anon,authenticated;
grant select on public.wms_ubicacion_reglas_detecciones,public.wms_ubicacion_reglas_estado to authenticated;
create policy ubicacion_reglas_detecciones_read on public.wms_ubicacion_reglas_detecciones for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create policy ubicacion_reglas_estado_read on public.wms_ubicacion_reglas_estado for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));

-- Reutiliza el despachador y sus suscripciones; no define destinatarios ni activa reglas.
create function public.ubicaciones_emitir_hallazgo() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.dominio_eventos(nombre,agregado,agregado_id,actor,payload)
    values (case when new.regla_clave like 'VERIFICACION_VENCIDA:%' then 'UBICACION.REVISION_VENCIDA' when new.severidad = 'ALTA' then 'UBICACION.HALLAZGO_CRITICO' else 'UBICACION.HALLAZGO_CREADO' end,'UBICACION',new.id::text,coalesce(new.creado_por::text, 'SISTEMA:UBICACIONES'),
      jsonb_build_object('hallazgo_id',new.id,'ubicacion_id',new.ubicacion_id,'codigo_sku',case when left(coalesce(new.regla_clave,''),4)='ERP_' then null else new.codigo_sku end,'tipo',new.tipo,'severidad',new.severidad,'origen',case when new.regla_clave is null then 'MANUAL' else 'REGLA' end));
  return new;
end; $$;
revoke all on function public.ubicaciones_emitir_hallazgo() from public, anon, authenticated;
create trigger ubicaciones_emitir_hallazgo_trigger after insert on public.wms_ubicacion_hallazgos
for each row execute function public.ubicaciones_emitir_hallazgo();

-- Solo hechos reproducibles desde tablas autorizadas. La vigencia es elegida
-- por el operador; ninguna regla afirma saldo ERP o corrige diferencias.
create function private.ubicaciones_evaluar_reglas_interna(p_max_dias integer, p_request_id uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := p_actor; v_prev public.wms_ubicacion_evaluaciones%rowtype; v_row record;
  v_key text; v_created integer := 0; v_skipped integer := 0; v_seen integer := 0; v_result jsonb; v_payload jsonb;
begin
  if p_request_id is null or p_max_dias is null or p_max_dias not between 0 and 3650 then raise exception 'Plazo inválido' using errcode = '22023'; end if;
  v_payload := jsonb_build_object('max_dias',p_max_dias);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ubicaciones-evaluacion-reglas',0));
  select * into v_prev from public.wms_ubicacion_evaluaciones where id=p_request_id;
  if found then
    if v_prev.actor_uid is distinct from v_actor or v_prev.solicitud <> v_payload then raise exception 'Identificador reutilizado' using errcode='22023'; end if;
    return v_prev.resultado;
  end if;
  for v_row in
    with candidates as (
    select 'SERIE_MULTIPLE'::text as regla, null::uuid as ubicacion_id, c.codigo_sku,
      'TRAZABILIDAD'::text as tipo, 'ALTA'::text as severidad,
      ('Serie ' || c.serie || ' tiene ' || c.declaraciones || ' declaraciones activas. Revisar fuentes; no acredita duplicidad física.')::text as descripcion,
      jsonb_build_array(c.codigo_sku,c.serie)::text as identidad
    from public.wms_trazabilidad_series_conflictos c
    union all
    select 'VERIFICACION_VENCIDA', m.id, null::text, 'UBICACION', 'MEDIA',
      ('Sin verificación completa y sin diferencias dentro de ' || p_max_dias || ' días según regla solicitada. No implica ausencia física.')::text,
      m.id::text
    from public.wms_ubicaciones_maestras m
    where p_max_dias > 0 and m.activo and m.tipo_uso = 'GENERAL'
      and not exists (select 1 from (select v.alcance, v.resultado, v.creado_en from public.wms_ubicacion_verificaciones v where v.ubicacion_id=m.id order by v.creado_en desc,v.id desc limit 1) latest where latest.alcance='COMPLETA_DECLARADA' and latest.resultado='SIN_DIFERENCIAS' and latest.creado_en between now()-pg_catalog.make_interval(days => p_max_dias) and now())
    union all
    select 'UBICACION_INACTIVA', m.id, null::text, 'UBICACION', 'ALTA',
      'Ubicación inactiva con contenido declarado activo. Revisar; no acredita stock físico.'::text, m.id::text
    from public.wms_ubicaciones_maestras m
    where not m.activo and exists (
      select 1 from public.wms_unidad_items_declarados i left join public.wms_unidad_estado_declarado e on e.unidad_id=i.unidad_id
      where i.activo and coalesce(i.ubicacion_id,e.ubicacion_id)=m.id)
    union all
    select 'CAPACIDAD_VENCIDA', m.id, null::text, 'CONDICION_FISICA', 'MEDIA',
      'La capacidad declarada superó su vigencia y requiere nueva revisión; no implica falta de espacio físico.'::text, m.id::text
    from public.wms_ubicaciones_maestras m join public.wms_ubicacion_capacidad_actual c on c.ubicacion_id=m.id
    where m.activo and not c.vigencia_declarada
    union all
    select 'CODIGO_UBICACION_NO_EN_CATALOGO', null::uuid, null::text, 'UBICACION', 'MEDIA',
      ('Registros CCO mencionan ' || upper(btrim(w.ubicacion)) || ' sin coincidencia exacta en el catálogo. Revisar normalización; no demuestra inexistencia física.')::text,
      upper(btrim(w.ubicacion))::text
    from public.wms_ubicaciones w
    where nullif(btrim(w.ubicacion),'') is not null and not exists(select 1 from public.wms_ubicaciones_maestras m where upper(btrim(m.ubicacion))=upper(btrim(w.ubicacion)))
    group by upper(btrim(w.ubicacion))
    union all
    select 'VENCIMIENTO_INFORMADO', m.id, upper(btrim(w.codigo)), 'TRAZABILIDAD', 'ALTA',
      ('Fecha informada ' || w.fecha_vencimiento::text || ' anterior al día de Chile. Revisar partida y fuente; no confirma saldo ERP ni estado físico.')::text,
      jsonb_build_array(m.id,upper(btrim(w.codigo)),coalesce(w.partida,''),w.fecha_vencimiento)::text
    from public.wms_ubicaciones w join public.wms_ubicaciones_maestras m on upper(btrim(w.ubicacion))=upper(btrim(m.ubicacion))
    where m.tipo_uso='GENERAL' and coalesce(w.cantidad,0)>0 and nullif(btrim(w.codigo),'') is not null and w.fecha_vencimiento is not null
      and w.fecha_vencimiento < (now() at time zone 'America/Santiago')::date
    group by m.id,upper(btrim(w.codigo)),coalesce(w.partida,''),w.fecha_vencimiento
    union all
    select 'CAPACIDAD_GEOMETRIA_INCONSISTENTE', m.id, null::text, 'CONDICION_FISICA', 'MEDIA',
      'El volumen libre declarado supera el volumen geométrico declarado de la posición. Revisar mediciones y fechas; no acredita sobrecarga física.'::text, m.id::text
    from public.wms_ubicaciones_maestras m join public.wms_ubicacion_capacidad_actual c on c.ubicacion_id=m.id
      join public.wms_ubicacion_geometria_actual g on g.ubicacion_id=m.id
    where m.activo and c.largo_libre_cm*c.ancho_libre_cm*c.alto_libre_cm > g.largo_cm*g.ancho_cm*g.alto_cm
    union all
    select 'SERIE_PARTIDAS_INCONSISTENTES', null::uuid, i.codigo_sku, 'TRAZABILIDAD', 'ALTA',
      ('Serie ' || i.serie || ' declarada con más de una partida activa. Revisar fuentes; no acredita diferencia física.')::text,
      jsonb_build_array(i.codigo_sku,i.serie)::text
    from public.wms_unidad_items_declarados i where i.activo and i.serie<>'' and i.partida<>''
    group by i.codigo_sku,i.serie having count(distinct i.partida)>1
    )
    select c.* from candidates c
    left join public.wms_ubicacion_reglas_estado e on e.regla_clave=c.regla || ':' || pg_catalog.md5(c.identidad)
    order by e.ultima_deteccion asc nulls first, c.regla, c.identidad limit 201
  loop
    v_seen := v_seen + 1;
    if v_seen > 200 then exit; end if;
    v_key := v_row.regla || ':' || pg_catalog.md5(v_row.identidad);
    insert into public.wms_ubicacion_reglas_detecciones(evaluacion_id,regla_clave) values(p_request_id,v_key);
    insert into public.wms_ubicacion_reglas_estado(regla_clave,ultima_evaluacion) values(v_key,p_request_id)
      on conflict (regla_clave) do update set ultima_deteccion=clock_timestamp(),detecciones=public.wms_ubicacion_reglas_estado.detecciones+1,ultima_evaluacion=p_request_id,estado_observacion='OBSERVADA';
    if exists(select 1 from public.wms_ubicacion_hallazgos_consulta h join public.wms_ubicacion_hallazgos base on base.id=h.id where base.regla_clave=v_key and h.ultimo_estado_documentado in ('ABIERTO','EN_REVISION','REABIERTO')) then
      v_skipped := v_skipped+1; continue;
    end if;
    insert into public.wms_ubicacion_hallazgos(ubicacion_id,codigo_sku,tipo,severidad,descripcion,creado_por,regla_clave)
      values(v_row.ubicacion_id,v_row.codigo_sku,v_row.tipo,v_row.severidad,v_row.descripcion,v_actor,v_key);
    v_created := v_created+1;
  end loop;
  if v_seen <= 200 then
    update public.wms_ubicacion_reglas_estado set estado_observacion='NO_OBSERVADA_EN_EVALUACION' where ultima_evaluacion is distinct from p_request_id;
  end if;
  v_result := jsonb_build_object('creados',v_created,'existentes',v_skipped,'evaluados',least(v_seen,200),'limite_alcanzado',v_seen>200,'max_dias',p_max_dias);
  insert into public.wms_ubicacion_evaluaciones(id,actor_uid,solicitud,resultado) values (p_request_id,v_actor,v_payload,v_result);
  return v_result;
end; $$;
revoke all on function private.ubicaciones_evaluar_reglas_interna(integer,uuid,uuid) from public, anon, authenticated;
create function public.ubicaciones_evaluar_reglas(p_max_dias integer, p_request_id uuid, p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or auth.uid() is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']),false) then raise exception 'Sin permiso para evaluar ubicaciones' using errcode='42501'; end if;
  return private.ubicaciones_evaluar_reglas_interna(p_max_dias,p_request_id,auth.uid());
end; $$;
revoke all on function public.ubicaciones_evaluar_reglas(integer,uuid,uuid) from public, anon, authenticated;
grant execute on function public.ubicaciones_evaluar_reglas(integer,uuid,uuid) to authenticated;

-- Responsabilidad explícita, historial aditivo y control optimista por último cambio.
create table public.wms_ubicacion_hallazgo_responsables (
 id uuid primary key, hallazgo_id uuid not null references public.wms_ubicacion_hallazgos(id),
 responsable_uid uuid not null, actor_uid uuid not null, motivo text not null check (char_length(btrim(motivo)) between 1 and 2000),
 solicitud jsonb not null, creado_en timestamptz not null default clock_timestamp()
);
create index wms_hallazgo_responsables_hist_idx on public.wms_ubicacion_hallazgo_responsables(hallazgo_id,creado_en desc,id desc);
alter table public.wms_ubicacion_hallazgo_responsables enable row level security;
revoke all on public.wms_ubicacion_hallazgo_responsables from public,anon,authenticated;
grant select on public.wms_ubicacion_hallazgo_responsables to authenticated;
create policy ubicaciones_hallazgo_responsables_manager_select on public.wms_ubicacion_hallazgo_responsables for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create function public.ubicaciones_asignar_hallazgo(p_hallazgo_id uuid,p_base_id uuid,p_responsable_uid uuid,p_motivo text,p_request_id uuid,p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_prev public.wms_ubicacion_hallazgo_responsables%rowtype; v_latest uuid; v_input jsonb; v_note text := btrim(coalesce(p_motivo,''));
begin
 if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']),false) then raise exception 'Sin permiso para gestionar ubicaciones' using errcode='42501'; end if;
 if exists(select 1 from public.wms_ubicacion_hallazgos where id=p_hallazgo_id and left(coalesce(regla_clave,''),4)='ERP_') and not coalesce(public.usuario_tiene_algun_permiso(array['view_stock','manage_inventory','manage_data_import']),false) then raise exception 'Sin permiso para hallazgo documental ERP' using errcode='42501'; end if;
 if p_hallazgo_id is null or p_request_id is null or p_responsable_uid is null or char_length(v_note) not between 1 and 2000 then raise exception 'Datos inválidos' using errcode='22023'; end if;
 v_input := jsonb_build_object('hallazgo_id',p_hallazgo_id,'base_id',p_base_id,'responsable_uid',p_responsable_uid,'motivo',v_note);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 select * into v_prev from public.wms_ubicacion_hallazgo_responsables where id=p_request_id;
 if found then
  if v_prev.actor_uid <> v_actor or v_prev.solicitud <> v_input then raise exception 'Identificador reutilizado' using errcode='22023'; end if;
  return jsonb_build_object('id',v_prev.id);
 end if;
 perform 1 from public.wms_ubicacion_hallazgos where id=p_hallazgo_id for update;
 if not found then raise exception 'Hallazgo no encontrado' using errcode='P0002'; end if;
 if not exists(select 1 from public.tms_usuarios where auth_uid=p_responsable_uid and activo=true) then raise exception 'El responsable no está activo' using errcode='22023'; end if;
 select id into v_latest from public.wms_ubicacion_hallazgo_responsables where hallazgo_id=p_hallazgo_id order by creado_en desc,id desc limit 1;
 if v_latest is distinct from p_base_id then raise exception 'La asignación cambió; vuelve a cargar' using errcode='40001'; end if;
 insert into public.wms_ubicacion_hallazgo_responsables(id,hallazgo_id,responsable_uid,actor_uid,motivo,solicitud) values(p_request_id,p_hallazgo_id,p_responsable_uid,v_actor,v_note,v_input);
 return jsonb_build_object('id',p_request_id);
end; $$;
revoke all on function public.ubicaciones_asignar_hallazgo(uuid,uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ubicaciones_asignar_hallazgo(uuid,uuid,uuid,text,uuid,uuid) to authenticated;
