set test.session='on'; set test.perm='on'; set test.deny='off'; set test.admin='on';
set role authenticated;
do $$ declare r jsonb; begin
 r:=public.panel_informe_diario_nv(2);
 if (r->>'en_proceso')::int<>1 or (r->>'shipping')::int<>1 then raise exception 'Conteos activos o ámbito incorrectos'; end if;
 if (r->>'nuevas_en_proceso')::int<>1 or (r->>'nv_a_shipping')::int<>2 or (r->>'movimientos_a_shipping')::int<>3 then raise exception 'Eventos o deduplicación incorrectos'; end if;
 if (r->>'nv_ingresaron_proceso')::int<>1 or (r->>'movimientos_ingreso')::int<>2 then raise exception 'Ingreso y reingreso incorrectos'; end if;
 if (r->>'vencidas')::int<>1 or (r->>'vence_hoy')::int<>1 or (r->>'por_vencer')::int<>0 then raise exception 'Alertas incorrectas'; end if;
 if jsonb_array_length(r->'alertas_por_estado')<>2 then raise exception 'Desglose por estado incorrecto'; end if;
 if jsonb_array_length(r->'eventos')<>5 or jsonb_array_length(r->'activas')<>2 then raise exception 'Detalle o ámbito incorrectos'; end if;
 begin perform public.panel_informe_diario_nv(31); raise exception 'No se rechazó el plazo'; exception when invalid_parameter_value then null; end;
 perform set_config('test.deny','on',false);
 begin perform public.panel_informe_diario_nv(2); raise exception 'Se ignoró la denegación IAM'; exception when insufficient_privilege then null; end;
 perform set_config('test.deny','off',false); perform set_config('test.perm','off',false);
 perform set_config('test.admin','off',false);
 begin perform public.panel_informe_diario_nv(2); raise exception 'Se aceptó sin rol administrador'; exception when insufficient_privilege then null; end;
 perform set_config('test.admin','on',false); perform set_config('test.other','on',false);
 begin perform public.panel_informe_diario_nv(2); raise exception 'Se aceptó otro administrador'; exception when insufficient_privilege then null; end;
 perform set_config('test.other','off',false);
end $$;
reset role;
set role authenticated; set test.session='off'; set test.perm='on';
do $$ begin
 begin perform public.panel_informe_diario_nv(2); raise exception 'Se aceptó sin sesión'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.panel_informe_diario_nv(2); raise exception 'Se aceptó acceso anónimo'; exception when insufficient_privilege then null; end;
end $$;
reset role;
