-- ==============================================================================
-- MIGRACIÓN 036: MÚLTIPLES RAZONES SOCIALES / RUCS POR USUARIO EN FACTURACIÓN
-- ==============================================================================

BEGIN;

ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS facturacion_filtros_clientes JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Migrar filtros únicos existentes al nuevo arreglo JSONB sin perder datos
UPDATE usuarios
SET facturacion_filtros_clientes = jsonb_build_array(
    jsonb_build_object(
        'ruc', COALESCE(NULLIF(REGEXP_REPLACE(COALESCE(facturacion_filtro_ruc, ''), '[^0-9]', '', 'g'), ''), ''),
        'razon_social', COALESCE(NULLIF(TRIM(REGEXP_REPLACE(COALESCE(facturacion_filtro_razon_social, ''), '\s+', ' ', 'g')), ''), '')
    )
)
WHERE COALESCE(jsonb_array_length(facturacion_filtros_clientes), 0) = 0
  AND (
      NULLIF(TRIM(COALESCE(facturacion_filtro_ruc, '')), '') IS NOT NULL
      OR NULLIF(TRIM(COALESCE(facturacion_filtro_razon_social, '')), '') IS NOT NULL
  );

COMMIT;
