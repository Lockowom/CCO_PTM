-- Informe de lectura: estados vigentes y eventos reales registrados en el día chileno.
-- No modifica operaciones ni amplía el ámbito de lectura del usuario.
create function public.panel_informe_diario_nv(p_dias_alerta integer default 2)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Santiago')::date;
  v_desde timestamptz; v_hasta timestamptz; v_panel boolean; v_total boolean; v_centros text[]; v_allowed boolean; v_result jsonb;
begin
  if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
  if not coalesce(private.is_admin(),false) or not exists (
    select 1 from auth.users u where u.id=auth.uid() and lower(btrim(u.email))='admin@sistema.com'
  ) then raise exception 'Informe reservado a la cuenta administradora autorizada' using errcode='42501'; end if;
  if p_dias_alerta is null or p_dias_alerta not between 0 and 30 then raise exception 'Plazo de alerta inválido' using errcode='22023'; end if;
  v_allowed := coalesce(private.is_admin(),false) or coalesce(public.usuario_tiene_algun_permiso(array['panel_ingresar','manage_panel']),false);
  if not coalesce(authz.apply_surface_override('screen','panel.nv.entry',v_allowed),false)
     or not coalesce(authz.apply_surface_override('function','panel.nv.entry.view',v_allowed),false) then
    raise exception 'Sin permiso para consultar el informe' using errcode='42501';
  end if;
  v_panel := coalesce(authz.operaciones_lectura_panel(),false);
  v_total := coalesce(authz.operaciones_lectura_total(),false);
  v_centros := coalesce(authz.operaciones_centros_lectura(),'{}'::text[]);
  if not v_panel and not v_total then raise exception 'Sin ámbito de lectura' using errcode='42501'; end if;
  v_desde := v_hoy::timestamp at time zone 'America/Santiago';
  v_hasta := (v_hoy+1)::timestamp at time zone 'America/Santiago';
  with visibles as materialized (
    -- Reproduce la vista vigente DESPUÉS de aplicar el alcance, como su RLS invoker.
    select x.id,coalesce(x.nv_ptm::text,x.nv_orange,x.nv_farmapack,x.varios) as nv_operacion,
      case when x.nv_ptm is not null then 'ptm' when x.nv_orange is not null then 'orange' when x.nv_farmapack is not null then 'farmapack' else 'varios' end as canal_operacion,
      x.cliente,x.estado,x.fecha_compromiso,x.shipping_subestado
    from (
      select o.*,row_number() over (partition by case when o.nv_ptm is not null then 'ptm:'||o.nv_ptm::text
        when nullif(btrim(coalesce(o.nv_orange,'')),'') is not null then 'orange:'||lower(btrim(o.nv_orange))
        when nullif(btrim(coalesce(o.nv_farmapack,'')),'') is not null then 'farmapack:'||lower(btrim(o.nv_farmapack))
        when nullif(btrim(coalesce(o.varios,'')),'') is not null then 'varios:'||lower(btrim(o.varios)) else 'row:'||o.id::text end
        order by coalesce(o.fecha_estado,o.fecha_aprobacion_real::timestamptz,o.fecha_aprobacion::timestamptz,o.created_at) desc,o.id desc) as rn
      from public.tms_operaciones o
      where v_total or (v_panel and (nullif(btrim(coalesce(o.centro_costo,'')),'') is null or btrim(o.centro_costo)=any(v_centros)))
    ) x where x.rn=1
  ), activas as materialized (
    select *, case when fecha_compromiso is null then 'SIN_FECHA' when fecha_compromiso<v_hoy then 'VENCIDA' when fecha_compromiso=v_hoy then 'VENCE_HOY' when fecha_compromiso<=v_hoy+p_dias_alerta then 'POR_VENCER' else 'EN_PLAZO' end as alerta
    from visibles where estado in ('En Proceso','Shipping')
  ), eventos as materialized (
    select b.id,b.operacion_id,b.accion,b.estado_anterior,b.estado_nuevo,b.ts,v.nv_operacion,v.canal_operacion,v.cliente
    from public.tms_nv_bitacora b join visibles v on v.id=b.operacion_id
    where b.ts>=v_desde and b.ts<v_hasta and b.exito is true and coalesce(b.operador,'') <> 'Histórico'
      and ((b.accion='create' and b.estado_nuevo='En Proceso') or (b.accion='estado' and b.estado_nuevo='En Proceso' and b.estado_anterior is distinct from 'En Proceso') or (b.accion='estado' and b.estado_anterior='En Proceso' and b.estado_nuevo='Shipping'))
  )
  select jsonb_build_object(
    'fecha',v_hoy,'generado_en',now(),'zona','America/Santiago','dias_alerta',p_dias_alerta,
    'en_proceso',(select count(*) from activas where estado='En Proceso'),
    'shipping',(select count(*) from activas where estado='Shipping'),
    'nuevas_en_proceso',(select count(distinct operacion_id) from eventos where accion='create'),
    'nv_ingresaron_proceso',(select count(distinct operacion_id) from eventos where estado_nuevo='En Proceso'),
    'movimientos_ingreso',(select count(*) from eventos where estado_nuevo='En Proceso'),
    'nv_a_shipping',(select count(distinct operacion_id) from eventos where accion='estado' and estado_nuevo='Shipping'),
    'movimientos_a_shipping',(select count(*) from eventos where accion='estado' and estado_nuevo='Shipping'),
    'vencidas',(select count(*) from activas where alerta='VENCIDA'),
    'vence_hoy',(select count(*) from activas where alerta='VENCE_HOY'),
    'por_vencer',(select count(*) from activas where alerta='POR_VENCER'),
    'sin_fecha',(select count(*) from activas where alerta='SIN_FECHA'),
    'alertas_por_estado',coalesce((select jsonb_agg(to_jsonb(a) order by a.estado) from (select estado,count(*) as total,count(*) filter(where alerta='VENCIDA') as vencidas,count(*) filter(where alerta='VENCE_HOY') as vence_hoy,count(*) filter(where alerta='POR_VENCER') as por_vencer,count(*) filter(where alerta='SIN_FECHA') as sin_fecha from activas group by estado) a),'[]'::jsonb),
    'activas_total',(select count(*) from activas),
    'activas',coalesce((select jsonb_agg(to_jsonb(x) order by x.fecha_compromiso nulls last,x.id) from (select * from activas order by fecha_compromiso nulls last,id limit 1000) x),'[]'::jsonb),
    'eventos_total',(select count(*) from eventos),
    'eventos',coalesce((select jsonb_agg(to_jsonb(x) order by x.ts desc,x.id desc) from (select * from eventos order by ts desc,id desc limit 1000) x),'[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;
revoke all on function public.panel_informe_diario_nv(integer) from public,anon;
grant execute on function public.panel_informe_diario_nv(integer) to authenticated;
comment on function public.panel_informe_diario_nv(integer) is 'Informe de hoy por evento auditado y notas visibles; plazos en días calendario, ámbito IAM y zona de Chile.';
