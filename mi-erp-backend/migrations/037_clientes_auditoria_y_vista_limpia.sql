-- ==============================================================================
-- MIGRACIÓN 037: VISTA LIMPIA PARA CLIENTES (NOTAS DE PEDIDO Y ESTADO SUNAT)
-- ==============================================================================

BEGIN;

ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS puede_ver_notas_pedido BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS puede_ver_estado_sunat BOOLEAN NOT NULL DEFAULT TRUE;

COMMIT;
