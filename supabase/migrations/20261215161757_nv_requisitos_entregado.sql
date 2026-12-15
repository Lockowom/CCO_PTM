-- Aplica solo a nuevas entradas al estado Entregado; no revalida datos históricos
-- ni altera la edición de otros estados. El servidor verifica la fila final.
CREATE OR REPLACE FUNCTION public.tms_operaciones_validar_entrega()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE faltantes text[] := ARRAY[]::text[]; fecha_valida boolean := false; partes text[];
BEGIN
  IF lower(btrim(coalesce(NEW.estado, ''))) <> 'entregado' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND lower(btrim(coalesce(OLD.estado, ''))) = 'entregado' THEN RETURN NEW; END IF;
  IF NEW.valor_factura IS NULL OR NEW.valor_factura::text IN ('NaN', 'Infinity', '-Infinity') THEN
    faltantes := array_append(faltantes, 'Valor factura');
  END IF;
  IF NEW.bultos IS NULL OR NEW.bultos <= 0 THEN
    faltantes := array_append(faltantes, 'Bultos (número entero positivo)');
  END IF;
  partes := regexp_match(btrim(coalesce(NEW.fecha_facturacion, '')), '^(\d{4})-(\d{2})-(\d{2})$');
  BEGIN
    IF partes IS NOT NULL THEN
      PERFORM make_date(partes[1]::integer, partes[2]::integer, partes[3]::integer);
      fecha_valida := partes[1]::integer >= 100;
    ELSE
      partes := regexp_match(btrim(coalesce(NEW.fecha_facturacion, '')), '^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$');
      IF partes IS NOT NULL THEN
        PERFORM make_date(partes[3]::integer, partes[2]::integer, partes[1]::integer);
        fecha_valida := partes[3]::integer >= 100;
      END IF;
    END IF;
  EXCEPTION WHEN datetime_field_overflow THEN fecha_valida := false;
  END;
  IF NOT fecha_valida THEN faltantes := array_append(faltantes, 'Fecha de facturación válida'); END IF;
  IF NEW.fecha_despacho IS NULL THEN faltantes := array_append(faltantes, 'Fecha de despacho'); END IF;
  IF coalesce(NEW.factura, '') !~ '[0-9]' AND coalesce(NEW.guia, '') !~ '[0-9]' THEN
    faltantes := array_append(faltantes, 'Número de factura o guía');
  END IF;
  IF cardinality(faltantes) > 0 THEN
    RAISE EXCEPTION 'Para marcar como Entregado completa: %.', array_to_string(faltantes, ', ') USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tms_operaciones_validar_entrega() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zz_tms_operaciones_validar_entrega
BEFORE INSERT OR UPDATE ON public.tms_operaciones
FOR EACH ROW EXECUTE FUNCTION public.tms_operaciones_validar_entrega();
