\set ON_ERROR_STOP on
set qa.permitir='si';
do $$
declare r jsonb; resultado jsonb; rid uuid; lote jsonb; n integer;
begin
  r := public.rendicion_app_crear('{"mantener_abierta":true,"items":[{"client_id":"uno","descripcion":"Prueba","monto":1000}]}'::jsonb);
  rid := (r->>'id')::uuid;
  insert into public.rendicion_items(rendicion_id,orden,fecha,categoria_codigo,subcategoria_codigo,descripcion,monto,tipo_documento)
    select rid, i, current_date, 'qa','transporte','Gasto sintético',1000,'Boleta' from generate_series(2,15) i;
  select jsonb_agg(jsonb_build_object('fecha',current_date,'categoria_codigo','qa','subcategoria_codigo','transporte','descripcion','Gasto sintético','monto',1000,'tipo_documento','Boleta')) into lote from generate_series(1,15);
  perform public.rendicion_app_agregar_items(rid,lote);
  perform public.rendicion_app_agregar_items(rid,lote);
  select jsonb_agg(jsonb_build_object('fecha',current_date,'categoria_codigo','qa','subcategoria_codigo','transporte','descripcion','Gasto sintético','monto',1000,'tipo_documento','Boleta')) into lote from generate_series(1,5);
  perform public.rendicion_app_agregar_items(rid,lote);
  select count(*) into n from public.rendicion_items where rendicion_id=rid;
  if n <> 50 then raise exception 'No se conservaron los 50 gastos'; end if;
  begin
    perform public.rendicion_app_agregar_items(rid,lote);
    raise exception 'Se aceptaron más de 50 gastos';
  exception when raise_exception then if sqlerrm not like 'Se alcanzó el máximo de 50 gastos%' then raise; end if; end;
  resultado := public.rendicion_app_finalizar(rid);
  if resultado->>'estado' <> 'Pendiente completar' or (resultado->>'total')::numeric <> 50000 then raise exception 'Cierre o total incorrecto'; end if;
  begin
    perform public.rendicion_app_finalizar(rid);
    raise exception 'Se aceptó cerrar dos veces';
  exception when raise_exception then if sqlerrm <> 'Esta rendición ya fue finalizada' then raise; end if; end;
  begin
    perform public.rendicion_app_agregar_items(rid,lote);
    raise exception 'Se aceptaron gastos después del cierre';
  exception when raise_exception then if sqlerrm <> 'La rendición ya fue cerrada y no admite nuevos gastos' then raise; end if; end;
end $$;
select 'OK: 15 a 50 gastos, límites y cierre' as resultado;
