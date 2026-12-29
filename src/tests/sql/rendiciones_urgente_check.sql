\set ON_ERROR_STOP on
set qa.permitir='si';
do $$
declare a jsonb; b jsonb; c jsonb; rid uuid; antes integer;
begin
  a := public.rendicion_app_crear('{"items":[{"client_id":"uno","descripcion":"Prueba","monto":1000}]}'::jsonb);
  if a->>'id' is null or a ? 'ticket_id' then raise exception 'Falló creación sin ticket'; end if;
  if exists(select 1 from public.postventa_rendicion_vinculos where rendicion_id=(a->>'id')::uuid) then raise exception 'Vínculo inesperado'; end if;
  b := public.rendicion_app_crear('{"ticket_id":"30000000-0000-4000-8000-000000000001","mantener_abierta":true,"items":[{"client_id":"uno","descripcion":"Prueba","monto":1000}]}'::jsonb);
  rid := (b->>'id')::uuid;
  if b->>'ticket_numero' <> 'TKT-QA' or not exists(select 1 from public.postventa_rendicion_vinculos where rendicion_id=rid) then raise exception 'Falló asociación de ticket'; end if;
  c := public.rendicion_app_agregar_items(rid, jsonb_build_array(jsonb_build_object('fecha',current_date,'categoria_codigo','qa','subcategoria_codigo','transporte','descripcion','Taxi de prueba','monto',2000,'tipo_documento','Boleta')));
  if jsonb_array_length(c->'item_ids') <> 1 or (c->>'total')::numeric <> 3000 then raise exception 'Falló agregar gastos'; end if;
  select count(*) into antes from public.rendiciones;
  begin
    perform public.rendicion_app_crear('{"ticket_id":"invalido","items":[{}]}'::jsonb);
    raise exception 'Se aceptó ticket inválido';
  exception when raise_exception then if sqlerrm <> 'Ticket de Postventa no encontrado' then raise; end if; end;
  if (select count(*) from public.rendiciones) <> antes then raise exception 'Ticket inválido creó datos'; end if;
end $$;
set qa.permitir='no';
do $$begin
  begin perform public.rendicion_app_crear('{"items":[{}]}'::jsonb); raise exception 'Se permitió acceso sin permiso';
  exception when insufficient_privilege then null; end;
end$$;
select 'OK: sin ticket, con ticket, gastos y acceso' as resultado;
