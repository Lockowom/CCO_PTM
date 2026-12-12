-- Configuración declarativa. No cambia ubicaciones, stock ni el catálogo ABS.
create table public.wms_ubicacion_reglas_operacionales (
 id uuid primary key, clase text not null check (clase in ('COMPATIBILIDAD','PREFERENCIA_ABS','CATEGORIA_SKU','INCOMPATIBILIDAD_CATEGORIAS','CONDICIONES_SKU','CONDICIONES_UBICACION')),
 clave text not null, revision bigint not null check (revision > 0), datos jsonb not null,
 solicitud jsonb not null, actor_uid uuid not null, creado_en timestamptz not null default clock_timestamp(),
 unique(clase,clave,revision)
);
create index wms_ubicacion_reglas_operacionales_actual_idx on public.wms_ubicacion_reglas_operacionales(clase,clave,revision desc);
alter table public.wms_ubicacion_reglas_operacionales enable row level security;
revoke all on public.wms_ubicacion_reglas_operacionales from public,anon,authenticated;
grant select on public.wms_ubicacion_reglas_operacionales to authenticated;
create policy ubicaciones_reglas_operacionales_select on public.wms_ubicacion_reglas_operacionales for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));
create view public.wms_ubicacion_reglas_operacionales_actual with (security_invoker=true,security_barrier=true) as
 select distinct on (clase,clave) id,clase,clave,revision,datos,actor_uid,creado_en from public.wms_ubicacion_reglas_operacionales order by clase,clave,revision desc;
revoke all on public.wms_ubicacion_reglas_operacionales_actual from public,anon,authenticated;
grant select on public.wms_ubicacion_reglas_operacionales_actual to authenticated;

create function public.ubicaciones_guardar_regla_operacional(p_clase text,p_clave text,p_revision bigint,p_datos jsonb,p_request_id uuid,p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_old public.wms_ubicacion_reglas_operacionales%rowtype; v_revision bigint; v_request jsonb; v_key text:=upper(btrim(coalesce(p_clave,''))); v_class text:=upper(btrim(coalesce(p_clase,''))); v_location uuid;
begin
 if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']),false) then raise exception 'Sin permiso para gestionar ubicaciones' using errcode='42501'; end if;
 if p_request_id is null or p_revision is null or p_revision<0 or jsonb_typeof(p_datos) is distinct from 'object' or octet_length(p_datos::text)>5000 or char_length(v_key) not between 1 and 200 or v_class not in ('COMPATIBILIDAD','PREFERENCIA_ABS','CATEGORIA_SKU','INCOMPATIBILIDAD_CATEGORIAS','CONDICIONES_SKU','CONDICIONES_UBICACION') then raise exception 'Datos de regla inválidos' using errcode='22023'; end if;
 if jsonb_typeof(p_datos->'activo') is distinct from 'boolean' or char_length(btrim(coalesce(p_datos->>'motivo',''))) not between 1 and 1000 then raise exception 'Indica estado y motivo' using errcode='22023'; end if;
 if v_class='COMPATIBILIDAD' then
   v_location:=nullif(p_datos->>'ubicacion_id','')::uuid;
   if v_location is null or not exists(select 1 from public.wms_ubicaciones_maestras where id=v_location) or v_key is distinct from (upper(v_location::text) || ':' || upper(btrim(coalesce(p_datos->>'sku','')))) or char_length(btrim(coalesce(p_datos->>'sku',''))) not between 1 and 100 or coalesce(p_datos->>'decision','') not in ('PERMITIDO','NO_PERMITIDO','REVISAR') or coalesce(p_datos->>'mezcla_sku','') not in ('PERMITIDA','PROHIBIDA','SIN_DEFINIR') or coalesce(p_datos->>'mezcla_lote','') not in ('PERMITIDA','PROHIBIDA','SIN_DEFINIR') then raise exception 'Compatibilidad inválida' using errcode='22023'; end if;
 elsif v_class='PREFERENCIA_ABS' then
   if v_key not in ('A','B','S') or nullif(btrim(coalesce(p_datos->>'zona_preferente','')),'') is null or coalesce(p_datos->>'prioridad','') not in ('PREFERENTE','ALTERNATIVA') or char_length(btrim(p_datos->>'zona_preferente'))>100 then raise exception 'Preferencia ABS inválida' using errcode='22023'; end if;
 elsif v_class in ('CONDICIONES_SKU','CONDICIONES_UBICACION') then
   if jsonb_typeof(p_datos->'etiquetas') is distinct from 'array' then raise exception 'Se requiere una lista estructurada' using errcode='22023'; end if;
   if jsonb_array_length(p_datos->'etiquetas')>30 or exists(select 1 from jsonb_array_elements(p_datos->'etiquetas') e where jsonb_typeof(e)<>'string' or (e #>> '{}') !~ '^[A-Z0-9_-]{1,80}$') then raise exception 'Condiciones inválidas' using errcode='22023'; end if;
   if v_class='CONDICIONES_SKU' and v_key is distinct from upper(btrim(coalesce(p_datos->>'sku',''))) then raise exception 'SKU inválido' using errcode='22023'; end if;
   if v_class='CONDICIONES_UBICACION' then
     v_location:=nullif(p_datos->>'ubicacion_id','')::uuid;
     if v_location is null or not exists(select 1 from public.wms_ubicaciones_maestras where id=v_location) or v_key is distinct from upper(v_location::text) or jsonb_typeof(p_datos->'completo') is distinct from 'boolean' then raise exception 'Condiciones de posición inválidas' using errcode='22023'; end if;
   end if;
 elsif v_class='CATEGORIA_SKU' then
   if v_key is distinct from upper(btrim(coalesce(p_datos->>'sku',''))) or char_length(v_key)>100 or upper(btrim(coalesce(p_datos->>'categoria',''))) !~ '^[A-Z0-9_-]{1,80}$' then raise exception 'Categoría de SKU inválida' using errcode='22023'; end if;
 else
   if char_length(btrim(coalesce(p_datos->>'categoria_a',''))) not between 1 and 80 or char_length(btrim(coalesce(p_datos->>'categoria_b',''))) not between 1 and 80 or coalesce(p_datos->>'decision','') not in ('PERMITIDO','NO_PERMITIDO','REVISAR') or v_key is distinct from (least(upper(btrim(p_datos->>'categoria_a')) collate "C",upper(btrim(p_datos->>'categoria_b')) collate "C") || ':' || greatest(upper(btrim(p_datos->>'categoria_a')) collate "C",upper(btrim(p_datos->>'categoria_b')) collate "C")) or upper(btrim(p_datos->>'categoria_a')) !~ '^[A-Z0-9_-]{1,80}$' or upper(btrim(p_datos->>'categoria_b')) !~ '^[A-Z0-9_-]{1,80}$' then raise exception 'Matriz de categorías inválida' using errcode='22023'; end if;
 end if;
 v_request:=jsonb_build_object('clase',v_class,'clave',v_key,'revision',p_revision,'datos',p_datos);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_class || ':' || v_key,0));
 select * into v_old from public.wms_ubicacion_reglas_operacionales where id=p_request_id;
 if found then if v_old.actor_uid<>v_actor or v_old.solicitud<>v_request then raise exception 'Identificador reutilizado' using errcode='22023'; end if; return jsonb_build_object('id',v_old.id,'revision',v_old.revision); end if;
 select coalesce(max(revision),0) into v_revision from public.wms_ubicacion_reglas_operacionales where clase=v_class and clave=v_key;
 if p_revision<>v_revision then raise exception 'La regla cambió. Recarga antes de continuar' using errcode='40001'; end if;
 insert into public.wms_ubicacion_reglas_operacionales(id,clase,clave,revision,datos,solicitud,actor_uid) values(p_request_id,v_class,v_key,v_revision+1,p_datos,v_request,v_actor);
 return jsonb_build_object('id',p_request_id,'revision',v_revision+1);
end; $$;
revoke all on function public.ubicaciones_guardar_regla_operacional(text,text,bigint,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ubicaciones_guardar_regla_operacional(text,text,bigint,jsonb,uuid,uuid) to authenticated;

-- Señales documentales. No impiden una operación ni modifican inventario.
create view public.wms_ubicacion_senales_reglas with (security_invoker=true,security_barrier=true) as
with ubicaciones_sku as (
 select distinct m.id as ubicacion_id, upper(btrim(w.codigo)) as codigo_sku
 from public.wms_ubicaciones w join public.wms_ubicaciones_maestras m on upper(btrim(m.ubicacion))=upper(btrim(w.ubicacion))
 where nullif(btrim(w.codigo),'') is not null
 union
 select distinct coalesce(i.ubicacion_id,e.ubicacion_id),i.codigo_sku
 from public.wms_unidad_items_declarados i left join public.wms_unidad_estado_declarado e on e.unidad_id=i.unidad_id
 where i.activo and coalesce(i.ubicacion_id,e.ubicacion_id) is not null
)
select 'COMPATIBILIDAD_PROHIBIDA'::text as regla,u.ubicacion_id,u.codigo_sku,'TRAZABILIDAD'::text as tipo,'ALTA'::text as severidad,
 'La regla documental prohíbe este SKU en la posición, pero hay una declaración CCO asociada. Revisar vigencia y situación física.'::text as descripcion,
 jsonb_build_array(u.ubicacion_id,u.codigo_sku)::text as identidad
from ubicaciones_sku u join public.wms_ubicacion_reglas_operacionales_actual r on r.clase='COMPATIBILIDAD' and r.clave=upper(u.ubicacion_id::text)||':'||u.codigo_sku
where (r.datos->>'activo')::boolean and r.datos->>'decision'='NO_PERMITIDO'
union all
select 'ABS_FUERA_PREFERENCIA',u.ubicacion_id,u.codigo_sku,'UBICACION','MEDIA',
 'Zona documentada fuera de las preferencias ABS configuradas. Revisar fuente y vigencia; no implica un error físico.',jsonb_build_array(u.ubicacion_id,u.codigo_sku)::text
from ubicaciones_sku u join public.wms_sku_rotacion rot on rot.codigo=u.codigo_sku
 join public.wms_ubicacion_reglas_operacionales_actual r on r.clase='PREFERENCIA_ABS' and r.clave=rot.abs_categoria
 join public.wms_ubicacion_geometria_actual g on g.ubicacion_id=u.ubicacion_id
where (r.datos->>'activo')::boolean and upper(g.zona)<>upper(r.datos->>'zona_preferente') and (coalesce(r.datos->>'zona_alternativa','')='' or upper(g.zona)<>upper(r.datos->>'zona_alternativa'))
union all
select 'CATEGORIAS_INCOMPATIBLES',a.ubicacion_id,a.codigo_sku,'TRAZABILIDAD','ALTA',
 ('Registros CCO asocian SKU '||a.codigo_sku||' y '||b.codigo_sku||' en la posición, con mezcla de categorías prohibida por configuración. Revisar vigencia y situación física.')::text,
 jsonb_build_array(a.ubicacion_id,a.codigo_sku,b.codigo_sku)::text
from ubicaciones_sku a join ubicaciones_sku b on a.ubicacion_id=b.ubicacion_id and a.codigo_sku collate "C" < b.codigo_sku collate "C"
join public.wms_ubicacion_reglas_operacionales_actual ca on ca.clase='CATEGORIA_SKU' and ca.clave=a.codigo_sku and (ca.datos->>'activo')::boolean
join public.wms_ubicacion_reglas_operacionales_actual cb on cb.clase='CATEGORIA_SKU' and cb.clave=b.codigo_sku and (cb.datos->>'activo')::boolean
join public.wms_ubicacion_reglas_operacionales_actual matriz on matriz.clase='INCOMPATIBILIDAD_CATEGORIAS'
 and matriz.clave=least(upper(ca.datos->>'categoria') collate "C",upper(cb.datos->>'categoria') collate "C")||':'||greatest(upper(ca.datos->>'categoria') collate "C",upper(cb.datos->>'categoria') collate "C")
where (matriz.datos->>'activo')::boolean and matriz.datos->>'decision'='NO_PERMITIDO'
union all
select 'CONDICIONES_INCOMPATIBLES',u.ubicacion_id,u.codigo_sku,'UBICACION','ALTA',
 'Los requisitos estructurados del SKU no aparecen en las capacidades completas declaradas de la posición. Revisar configuración y terreno.'::text,jsonb_build_array(u.ubicacion_id,u.codigo_sku)::text
from ubicaciones_sku u
join public.wms_ubicacion_reglas_operacionales_actual req on req.clase='CONDICIONES_SKU' and req.clave=u.codigo_sku and (req.datos->>'activo')::boolean
join public.wms_ubicacion_reglas_operacionales_actual cap on cap.clase='CONDICIONES_UBICACION' and cap.clave=upper(u.ubicacion_id::text) and (cap.datos->>'activo')::boolean and (cap.datos->>'completo')::boolean
where exists(select 1 from jsonb_array_elements_text(req.datos->'etiquetas') e where not (cap.datos->'etiquetas' ? e));
revoke all on public.wms_ubicacion_senales_reglas from public,anon,authenticated;
grant select on public.wms_ubicacion_senales_reglas to authenticated;

-- Amplía el evaluador existente después de crear las fuentes necesarias.
create or replace function private.ubicaciones_evaluar_reglas_interna(p_max_dias integer, p_request_id uuid, p_actor uuid)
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
    union all
    select regla,ubicacion_id,codigo_sku,tipo,severidad,descripcion,identidad from public.wms_ubicacion_senales_reglas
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
