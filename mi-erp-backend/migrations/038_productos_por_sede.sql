-- ==============================================================================
-- MIGRACIÓN 038: PRODUCTOS ASIGNADOS POR SEDE / UBICACIÓN
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS productos_ubicaciones (
    id_producto INTEGER NOT NULL REFERENCES productos(id_producto) ON DELETE CASCADE,
    id_ubicacion INTEGER NOT NULL REFERENCES ubicaciones(id_ubicacion) ON DELETE CASCADE,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id_producto, id_ubicacion)
);

CREATE INDEX IF NOT EXISTS idx_productos_ubicaciones_ubicacion
    ON productos_ubicaciones (id_ubicacion)
    WHERE activo = TRUE;

-- Backfill inicial: todos los productos existentes quedan habilitados en las sedes activas actuales
-- para no interrumpir ningún flujo vigente; desde Productos se puede elegir qué sedes usa cada uno.
INSERT INTO productos_ubicaciones (id_producto, id_ubicacion, activo)
SELECT p.id_producto, u.id_ubicacion, TRUE
FROM productos p
CROSS JOIN ubicaciones u
WHERE COALESCE(p.activo, TRUE) = TRUE
  AND COALESCE(u.activo, TRUE) = TRUE
ON CONFLICT (id_producto, id_ubicacion) DO NOTHING;

COMMIT;
