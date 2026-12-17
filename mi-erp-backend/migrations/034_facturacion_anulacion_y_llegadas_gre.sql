-- ==============================================================================
-- MIGRACIÓN 034: UBICACIÓN EN GRE Y TOKEN OPCIONAL PARA ANEXOS RUC SUNAT
-- ==============================================================================

BEGIN;

ALTER TABLE guias_remision
    ADD COLUMN IF NOT EXISTS id_ubicacion INTEGER REFERENCES ubicaciones(id_ubicacion) ON DELETE SET NULL;

ALTER TABLE configuracion_empresa_sunat
    ADD COLUMN IF NOT EXISTS apisnet_token TEXT DEFAULT '';

COMMIT;
