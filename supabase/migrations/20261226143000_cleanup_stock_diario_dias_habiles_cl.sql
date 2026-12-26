-- Ajusta la limpieza automática diaria de stock (06:00 AM Chile) para que solo
-- se ejecute en días hábiles de Chile (lunes a viernes, excluyendo feriados
-- nacionales oficiales), evitando que sábados, domingos o feriados quede en 0.

begin;

create or replace function public._es_dia_habil_chile(p_fecha date)
returns boolean
language plpgsql
immutable
as $$
declare
  v_dow integer := extract(isodow from p_fecha)::integer; -- 1=Lun .. 7=Dom
  v_y integer := extract(year from p_fecha)::integer;
  v_mmdd text := to_char(p_fecha, 'MM-DD');
  -- Algoritmo anónimo gregoriano para Domingo de Pascua (Viernes Santo = -2 días)
  a integer; b integer; c integer; d integer; e integer;
  f integer; g integer; h integer; i integer; k integer;
  l integer; m integer; v_month integer; v_day integer;
  v_easter date;
  v_san_pedro date;
  v_dia_raza date;
  v_iglesias date;
begin
  -- Sábado o Domingo
  if v_dow in (6, 7) then
    return false;
  end if;

  -- Feriados nacionales fijos de Chile
  if v_mmdd in (
    '01-01', -- Año Nuevo
    '05-01', -- Día del Trabajo
    '05-21', -- Glorias Navales
    '07-16', -- Virgen del Carmen
    '08-15', -- Asunción de la Virgen
    '09-18', -- Independencia Nacional
    '09-19', -- Glorias del Ejército
    '11-01', -- Todos los Santos
    '12-08', -- Inmaculada Concepción
    '12-25'  -- Navidad
  ) then
    return false;
  end if;

  -- Viernes Santo
  a := v_y % 19; b := v_y / 100; c := v_y % 100;
  d := b / 4; e := b % 4; f := (b + 8) / 25;
  g := (b - f + 1) / 3; h := (19 * a + b - d - g + 15) % 30;
  i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - h - k) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  v_month := (h + l - 7 * m + 114) / 31;
  v_day := ((h + l - 7 * m + 114) % 31) + 1;
  v_easter := make_date(v_y, v_month, v_day);
  if p_fecha = (v_easter - 2) then
    return false;
  end if;

  -- Ley 19.668 (traslado a lunes): San Pedro y San Pablo (29-06) y Encuentro Dos Mundos (12-10)
  v_san_pedro := make_date(v_y, 6, 29);
  case extract(isodow from v_san_pedro)::integer
    when 2 then v_san_pedro := v_san_pedro - 1;
    when 3 then v_san_pedro := v_san_pedro - 2;
    when 4 then v_san_pedro := v_san_pedro - 3;
    when 5 then v_san_pedro := v_san_pedro + 3;
    else null;
  end case;
  if p_fecha = v_san_pedro then return false; end if;

  v_dia_raza := make_date(v_y, 10, 12);
  case extract(isodow from v_dia_raza)::integer
    when 2 then v_dia_raza := v_dia_raza - 1;
    when 3 then v_dia_raza := v_dia_raza - 2;
    when 4 then v_dia_raza := v_dia_raza - 3;
    when 5 then v_dia_raza := v_dia_raza + 3;
    else null;
  end case;
  if p_fecha = v_dia_raza then return false; end if;

  -- Día de las Iglesias Evangélicas (31-10: mar->vie anterior, mié->vie siguiente)
  v_iglesias := make_date(v_y, 10, 31);
  if extract(isodow from v_iglesias)::integer = 2 then
    v_iglesias := v_iglesias - 4;
  elsif extract(isodow from v_iglesias)::integer = 3 then
    v_iglesias := v_iglesias + 2;
  end if;
  if p_fecha = v_iglesias then return false; end if;

  -- Fiestas Patrias puente (Ley 20.215): 17-09 si 18 es mar/mié, 20-09 si 18 es mié/jue
  if v_mmdd = '09-17' and extract(isodow from make_date(v_y, 9, 18))::integer in (2, 3) then
    return false;
  end if;
  if v_mmdd = '09-20' and extract(isodow from make_date(v_y, 9, 18))::integer in (3, 4) then
    return false;
  end if;

  -- Día Nacional de los Pueblos Indígenas (solsticio: 20 o 21 de junio según año)
  if v_y >= 2021 and p_fecha = make_date(v_y, 6, case when v_y in (2024, 2025, 2028) then 20 else 21 end) then
    return false;
  end if;

  return true;
end;
$$;

create or replace function public._limpiar_stock_diario_6am()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now_cl timestamp := now() at time zone 'America/Santiago';
  v_fecha_cl date := v_now_cl::date;
  v_hora_cl integer := extract(hour from v_now_cl)::integer;
  v_corte_hoy timestamptz := (date_trunc('day', v_now_cl) + interval '6 hours') at time zone 'America/Santiago';
  v_limpiadas text[] := array[]::text[];
  v_omitidas text[] := array[]::text[];
  v_tabla text;
  v_ya_cargada boolean;
begin
  -- pg_cron corre en UTC (09:00 y 10:00 UTC); solo ejecutar cuando en Chile sean las 06:xx.
  if v_hora_cl <> 6 then
    return jsonb_build_object(
      'ok', true,
      'skipped', true,
      'reason', 'fuera_de_ventana_6am_chile',
      'hora_chile', v_hora_cl
    );
  end if;

  -- No limpiar fines de semana ni feriados oficiales de Chile
  if not public._es_dia_habil_chile(v_fecha_cl) then
    return jsonb_build_object(
      'ok', true,
      'skipped', true,
      'reason', 'dia_inhabil_chile',
      'fecha_chile', to_char(v_fecha_cl, 'YYYY-MM-DD')
    );
  end if;

  foreach v_tabla in array array['tms_partidas', 'tms_series', 'tms_farmapack'] loop
    select exists(
      select 1
      from public.tms_historial_cargas h
      where h.tabla_destino = v_tabla
        and h.fecha_carga >= v_corte_hoy
    ) into v_ya_cargada;

    if v_ya_cargada then
      v_omitidas := array_append(v_omitidas, v_tabla);
    else
      execute format('truncate table public.%I', v_tabla);
      v_limpiadas := array_append(v_limpiadas, v_tabla);
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'skipped', false,
    'hora_chile', to_char(v_now_cl, 'YYYY-MM-DD HH24:MI:SS'),
    'limpiadas', v_limpiadas,
    'omitidas', v_omitidas
  );
end;
$$;

revoke all on function public._limpiar_stock_diario_6am() from public, anon, authenticated;

commit;
