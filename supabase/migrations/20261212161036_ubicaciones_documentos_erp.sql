-- Archivo documental independiente, inmutable y sin efectos sobre stock o ERP.
create table public.wms_ubicacion_documentos_erp (
 id uuid primary key, nombre text not null, tipo text not null, fecha_documento date,
 archivo text not null, hoja text not null, alcance text not null, estructura text not null, sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
 total integer not null check(total between 1 and 5000), alcance_completo_declarado boolean not null default false,
 solicitud jsonb not null, importado_por uuid not null, importado_en timestamptz not null default clock_timestamp()
);
create table public.wms_ubicacion_documentos_erp_filas (
 documento_id uuid not null references public.wms_ubicacion_documentos_erp(id), numero_fila integer not null check(numero_fila > 1),
 sku text not null, descripcion text, bodega text, cantidad numeric, lote text, serie text,
 primary key(documento_id,numero_fila)
);
create index wms_documentos_erp_filas_sku_idx on public.wms_ubicacion_documentos_erp_filas(sku,documento_id);
create index wms_documentos_erp_fecha_idx on public.wms_ubicacion_documentos_erp(importado_en desc,id desc);
alter table public.wms_ubicacion_documentos_erp enable row level security;
alter table public.wms_ubicacion_documentos_erp_filas enable row level security;
revoke all on public.wms_ubicacion_documentos_erp,public.wms_ubicacion_documentos_erp_filas from public,anon,authenticated;
grant select on public.wms_ubicacion_documentos_erp,public.wms_ubicacion_documentos_erp_filas to authenticated;
create policy ubicaciones_documentos_erp_select on public.wms_ubicacion_documentos_erp for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['view_stock','manage_inventory','manage_data_import'])));
create policy ubicaciones_documentos_erp_filas_select on public.wms_ubicacion_documentos_erp_filas for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['view_stock','manage_inventory','manage_data_import'])));

create function public.ubicaciones_importar_documento(p_documento jsonb,p_filas jsonb,p_request_id uuid,p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_old public.wms_ubicacion_documentos_erp%rowtype; v_request jsonb; v_count integer; v_item jsonb; v_number integer; v_sku text; v_qty numeric;
begin
 if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_data_import']),false) then raise exception 'Se requiere permiso de carga masiva' using errcode='42501'; end if;
 if p_request_id is null or jsonb_typeof(p_documento) is distinct from 'object' or jsonb_typeof(p_filas) is distinct from 'array' then raise exception 'Documento inválido' using errcode='22023'; end if;
 v_count:=jsonb_array_length(p_filas);
 if v_count not between 1 and 5000 or octet_length(p_documento::text)>4000 or octet_length(p_filas::text)>4000000 or char_length(btrim(coalesce(p_documento->>'nombre',''))) not between 1 and 200 or char_length(btrim(coalesce(p_documento->>'tipo',''))) not between 1 and 100 or char_length(btrim(coalesce(p_documento->>'archivo',''))) not between 1 and 255 or char_length(btrim(coalesce(p_documento->>'hoja',''))) not between 1 and 100 or char_length(btrim(coalesce(p_documento->>'alcance',''))) not between 1 and 150 or char_length(btrim(coalesce(p_documento->>'estructura',''))) not between 1 and 300 or coalesce(p_documento->>'sha256','') !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_documento->'alcance_completo_declarado') is distinct from 'boolean' then raise exception 'Documento o tamaño inválido' using errcode='22023'; end if;
 v_request:=jsonb_build_object('documento',p_documento,'filas_md5',pg_catalog.md5(p_filas::text),'total',v_count);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 select * into v_old from public.wms_ubicacion_documentos_erp where id=p_request_id;
 if found then
   if v_old.importado_por is distinct from v_actor or v_old.solicitud is distinct from v_request then raise exception 'Identificador de carga reutilizado' using errcode='22023'; end if;
   return jsonb_build_object('id',v_old.id,'total',v_old.total,'importado_en',v_old.importado_en);
 end if;
 insert into public.wms_ubicacion_documentos_erp(id,nombre,tipo,fecha_documento,archivo,hoja,alcance,estructura,sha256,total,alcance_completo_declarado,solicitud,importado_por)
 values(p_request_id,btrim(p_documento->>'nombre'),btrim(p_documento->>'tipo'),nullif(p_documento->>'fecha_documento','')::date,btrim(p_documento->>'archivo'),btrim(p_documento->>'hoja'),upper(btrim(p_documento->>'alcance')),p_documento->>'estructura',p_documento->>'sha256',v_count,(p_documento->>'alcance_completo_declarado')::boolean,v_request,v_actor);
 for v_item in select value from jsonb_array_elements(p_filas) loop
   v_number:=(v_item->>'numero_fila')::integer; v_sku:=upper(btrim(coalesce(v_item->>'sku',''))); v_qty:=nullif(v_item->>'cantidad','')::numeric;
   if v_number is null or v_number<=1 or char_length(v_sku) not between 1 and 100 or char_length(coalesce(v_item->>'descripcion',''))>500 or char_length(coalesce(v_item->>'bodega',''))>100 or char_length(coalesce(v_item->>'lote',''))>200 or char_length(coalesce(v_item->>'serie',''))>200 or (v_qty is not null and abs(v_qty)>1000000000000) then raise exception 'Fila documental inválida: %',v_number using errcode='22023'; end if;
   insert into public.wms_ubicacion_documentos_erp_filas(documento_id,numero_fila,sku,descripcion,bodega,cantidad,lote,serie)
   values(p_request_id,v_number,v_sku,nullif(btrim(v_item->>'descripcion'),''),nullif(btrim(v_item->>'bodega'),''),v_qty,nullif(btrim(v_item->>'lote'),''),nullif(btrim(v_item->>'serie'),''));
 end loop;
 return jsonb_build_object('id',p_request_id,'total',v_count);
end; $$;
revoke all on function public.ubicaciones_importar_documento(jsonb,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ubicaciones_importar_documento(jsonb,jsonb,uuid,uuid) to authenticated;

-- Señales entre informes con alcance y estructura idénticos declarados.
-- Una fila ausente se informa como ausencia documental, nunca como cero.
create view public.wms_ubicacion_erp_senales with (security_invoker=true,security_barrier=true) as
with rankeados as (
 select d.*,row_number() over(partition by upper(btrim(tipo)),alcance,estructura order by fecha_documento desc,importado_en desc,id desc) as orden
 from public.wms_ubicacion_documentos_erp d
 where alcance_completo_declarado and fecha_documento is not null and fecha_documento <= (now() at time zone 'America/Santiago')::date
   and string_to_array(estructura,',') @> array['sku','bodega','cantidad']
), pares as (
 select a.id as anterior,b.id as posterior,a.tipo,a.alcance,a.estructura,a.fecha_documento as fecha_anterior,b.fecha_documento as fecha_posterior
 from rankeados a join rankeados b on upper(btrim(a.tipo))=upper(btrim(b.tipo)) and a.alcance=b.alcance and a.estructura=b.estructura and a.orden=2 and b.orden=1
 where a.fecha_documento < b.fecha_documento
   and not exists (select 1 from public.wms_ubicacion_documentos_erp_filas f where f.documento_id in (a.id,b.id) and (f.cantidad is null or nullif(btrim(f.bodega),'') is null))
), agrupados as (
 select p.anterior,p.posterior,p.tipo,p.alcance,p.estructura,p.fecha_anterior,p.fecha_posterior,f.sku,upper(btrim(f.bodega)) as bodega,
   upper(btrim(coalesce(f.lote,''))) as lote,upper(btrim(coalesce(f.serie,''))) as serie,
   count(*) filter(where f.documento_id=p.anterior) as n_anterior,count(*) filter(where f.documento_id=p.posterior) as n_posterior,
   count(f.cantidad) filter(where f.documento_id=p.anterior) as q_anterior,count(f.cantidad) filter(where f.documento_id=p.posterior) as q_posterior,
   sum(f.cantidad) filter(where f.documento_id=p.anterior) as cantidad_anterior,sum(f.cantidad) filter(where f.documento_id=p.posterior) as cantidad_posterior
 from pares p join public.wms_ubicacion_documentos_erp_filas f on f.documento_id in (p.anterior,p.posterior)
 where nullif(btrim(f.bodega),'') is not null
 group by p.anterior,p.posterior,p.tipo,p.alcance,p.estructura,p.fecha_anterior,p.fecha_posterior,f.sku,upper(btrim(f.bodega)),upper(btrim(coalesce(f.lote,''))),upper(btrim(coalesce(f.serie,'')))
)
select case when n_anterior>1 or n_posterior>1 then 'ERP_DUPLICADO' when n_anterior=0 or n_posterior=0 then 'ERP_AUSENCIA_DOCUMENTAL' else 'ERP_CAMBIO_CANTIDAD' end::text as regla,
 null::uuid as ubicacion_id,sku as codigo_sku,'TRAZABILIDAD'::text as tipo,'MEDIA'::text as severidad,
 ('Comparación documental SKU ' || sku || ', bodega ' || bodega || case when lote<>'' then ', lote '||lote else '' end || case when serie<>'' then ', serie '||serie else '' end || '. Informe anterior ' || anterior::text || ', posterior ' || posterior::text || '. ' || case when n_anterior>1 or n_posterior>1 then 'Existen claves repetidas; revisar filas antes de sumar.' when n_anterior=0 or n_posterior=0 then 'Clave ausente de una versión; no se interpreta como cero.' else 'Cantidad informada distinta; verificar alcance y procedencia.' end || ' No es una diferencia física confirmada.')::text as descripcion,
 jsonb_build_array(upper(btrim(agrupados.tipo)),alcance,estructura,sku,bodega,lote,serie)::text as identidad,fecha_anterior,fecha_posterior
from agrupados
where n_anterior<=1 and n_posterior<=1 and (n_anterior=0 or n_posterior=0 or (q_anterior=n_anterior and q_posterior=n_posterior and cantidad_anterior is distinct from cantidad_posterior))
union all
select 'ERP_POSIBLE_CAMBIO_IDENTIFICACION',null::uuid,a.sku,'TRAZABILIDAD','MEDIA',
 ('Posible cambio documental de lote o serie para SKU '||a.sku||', bodega '||a.bodega||', entre informes '||a.anterior::text||' y '||a.posterior::text||'. Hay una identidad retirada y otra incorporada con cantidad coincidente; no se infiere traslado ni cambio físico.')::text,
 jsonb_build_array(upper(btrim(a.tipo)),a.alcance,a.estructura,a.sku,a.bodega,a.lote,a.serie,b.lote,b.serie)::text,a.fecha_anterior,a.fecha_posterior
from agrupados a join agrupados b on a.anterior=b.anterior and a.posterior=b.posterior and a.sku=b.sku and a.bodega=b.bodega
where a.n_anterior=1 and a.n_posterior=0 and a.q_anterior=1 and b.n_anterior=0 and b.n_posterior=1 and b.q_posterior=1
 and a.cantidad_anterior=b.cantidad_posterior and (a.lote,a.serie) is distinct from (b.lote,b.serie)
 and not exists(select 1 from agrupados x where x.anterior=a.anterior and x.posterior=a.posterior and x.sku=a.sku and x.bodega=a.bodega and x.n_anterior=1 and x.n_posterior=0 and (x.lote,x.serie) is distinct from (a.lote,a.serie))
 and not exists(select 1 from agrupados x where x.anterior=b.anterior and x.posterior=b.posterior and x.sku=b.sku and x.bodega=b.bodega and x.n_anterior=0 and x.n_posterior=1 and (x.lote,x.serie) is distinct from (b.lote,b.serie))
union all
select 'ERP_DUPLICADO_FILA',null::uuid,f.sku,'TRAZABILIDAD','MEDIA',
 ('La carga documental '||d.id::text||' contiene claves repetidas para SKU '||f.sku||'. Revisar filas originales; no acredita duplicidad física.')::text,
 jsonb_build_array(d.id,f.sku,upper(btrim(coalesce(f.bodega,''))),upper(btrim(coalesce(f.lote,''))),upper(btrim(coalesce(f.serie,''))))::text,
 d.fecha_documento,d.fecha_documento
from public.wms_ubicacion_documentos_erp d join public.wms_ubicacion_documentos_erp_filas f on f.documento_id=d.id
where d.fecha_documento is not null and d.fecha_documento <= (now() at time zone 'America/Santiago')::date
group by d.id,d.fecha_documento,f.sku,upper(btrim(coalesce(f.bodega,''))),upper(btrim(coalesce(f.lote,''))),upper(btrim(coalesce(f.serie,'')))
having count(*)>1;
revoke all on public.wms_ubicacion_erp_senales from public,anon,authenticated;
grant select on public.wms_ubicacion_erp_senales to authenticated;

-- Integra las señales ERP al evaluador ya existente, después de crear su fuente.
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
    union all
    select regla,ubicacion_id,codigo_sku,tipo,severidad,descripcion,identidad from public.wms_ubicacion_erp_senales
    where p_max_dias>0 and fecha_anterior >= ((now() at time zone 'America/Santiago')::date-p_max_dias) and fecha_posterior >= ((now() at time zone 'America/Santiago')::date-p_max_dias)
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
-- Agrega información documental de seguimiento; no cambia el estado de resolución humana.
create or replace view public.wms_ubicacion_hallazgos_consulta with (security_invoker=true,security_barrier=true) as
select h.id,h.ubicacion_id,m.ubicacion,h.codigo_sku,h.tipo,h.severidad,h.descripcion,h.creado_en,h.creado_por,
 coalesce(e.accion,'ABIERTO') as ultimo_estado_documentado,e.creado_en as fecha_ultimo_estado,e.creado_por as autor_ultimo_estado,
 h.regla_clave,r.estado_observacion,r.ultima_deteccion,r.detecciones
from public.wms_ubicacion_hallazgos h
left join public.wms_ubicaciones_maestras m on m.id=h.ubicacion_id
left join lateral (select accion,creado_en,creado_por from public.wms_ubicacion_hallazgos_eventos where hallazgo_id=h.id and accion in ('EN_REVISION','RESUELTO','REABIERTO') order by creado_en desc,id desc limit 1) e on true
left join public.wms_ubicacion_reglas_estado r on r.regla_clave=h.regla_clave;

-- Los hallazgos derivados de informes ERP conservan los permisos de stock.
alter policy hallazgos_ubicacion_manager_select on public.wms_ubicacion_hallazgos using (
 (select public.usuario_tiene_algun_permiso(array['manage_locations'])) and
 (left(coalesce(regla_clave,''),4)<>'ERP_' or (select public.usuario_tiene_algun_permiso(array['view_stock','manage_inventory','manage_data_import'])))
);
alter policy hallazgos_eventos_manager_select on public.wms_ubicacion_hallazgos_eventos using (
 (select public.usuario_tiene_algun_permiso(array['manage_locations'])) and exists(select 1 from public.wms_ubicacion_hallazgos h where h.id=hallazgo_id)
);
alter policy ubicaciones_hallazgo_responsables_manager_select on public.wms_ubicacion_hallazgo_responsables using (
 (select public.usuario_tiene_algun_permiso(array['manage_locations'])) and exists(select 1 from public.wms_ubicacion_hallazgos h where h.id=hallazgo_id)
);
alter policy ubicaciones_evidencias_select on public.wms_ubicacion_evidencias using (
 (select public.usuario_tiene_algun_permiso(array['manage_locations'])) and (hallazgo_id is null or exists(select 1 from public.wms_ubicacion_hallazgos h where h.id=hallazgo_id))
);
alter policy ubicaciones_evidencias_insert on public.wms_ubicacion_evidencias with check (
 (select auth.uid()) is not null and creado_por=(select auth.uid()) and (select public.usuario_tiene_algun_permiso(array['manage_locations']))
 and split_part(storage_path,'/',1)=(select auth.uid())::text and (hallazgo_id is null or exists(select 1 from public.wms_ubicacion_hallazgos h where h.id=hallazgo_id))
 and exists(select 1 from storage.objects o where o.bucket_id='ubicaciones-evidencias-privadas' and o.name=storage_path)
);
-- Consulta la vinculación con privilegios controlados para evitar que la RLS de
-- metadatos oculte un objeto protegido y lo haga pasar como "sin vincular".
create function private.ubicaciones_storage_visible(p_nombre text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare v_parent uuid; v_linked boolean;
begin
 if auth.uid() is null or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']),false) then return false; end if;
 select true,e.hallazgo_id into v_linked,v_parent from public.wms_ubicacion_evidencias e where e.storage_path=p_nombre limit 1;
 if not coalesce(v_linked,false) then return split_part(p_nombre,'/',1)=auth.uid()::text; end if;
 if v_parent is null then return true; end if;
 if exists(select 1 from public.wms_ubicacion_hallazgos h where h.id=v_parent and left(coalesce(h.regla_clave,''),4)='ERP_') then return coalesce(public.usuario_tiene_algun_permiso(array['view_stock','manage_inventory','manage_data_import']),false); end if;
 return true;
end; $$;
revoke all on function private.ubicaciones_storage_visible(text) from public,anon,authenticated;
grant execute on function private.ubicaciones_storage_visible(text) to authenticated;
alter policy ubicaciones_storage_select on storage.objects using (bucket_id='ubicaciones-evidencias-privadas' and (select private.ubicaciones_storage_visible(name)));
