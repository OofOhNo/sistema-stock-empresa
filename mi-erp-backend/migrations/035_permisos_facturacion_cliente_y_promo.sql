-- ==============================================================================
-- MIGRACIÓN 035: PERMISOS GRANULARES DE FACTURACIÓN POR USUARIO, FILTRO CLIENTE
-- (RUC / RAZÓN SOCIAL) Y MÓDULO PROMOCIONAL "CREA TU PROPIO SISTEMA"
-- ==============================================================================

BEGIN;

-- 1. Campos de alcance y visibilidad documental en Facturación por usuario
ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS facturacion_solo_cliente BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS facturacion_filtro_ruc VARCHAR(20),
    ADD COLUMN IF NOT EXISTS facturacion_filtro_razon_social VARCHAR(200),
    ADD COLUMN IF NOT EXISTS puede_ver_facturas BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS puede_ver_boletas BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS puede_ver_notas_credito BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS puede_ver_guias BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS puede_ver_crea_sistema BOOLEAN;

-- 2. Registrar módulo promocional "crea_tu_sistema" en permisos/roles_permisos
INSERT INTO permisos (modulo, codigo_permiso, descripcion)
VALUES (
    'crea_tu_sistema',
    'MOD_CREA_TU_SISTEMA',
    'Sección promocional Crea tu propio sistema (visible para clientes o roles elegidos)'
)
ON CONFLICT (codigo_permiso) DO NOTHING;

-- Habilitado por defecto solo para Admin Central y roles cuyo nombre incluya "cliente"
INSERT INTO roles_permisos (rol_id, permiso_id, puede_ver, puede_editar)
SELECT
    r.id_rol,
    p.id,
    (r.nombre = 'Admin Central' OR r.id_rol = 1 OR LOWER(r.nombre) LIKE '%cliente%'),
    (r.nombre = 'Admin Central' OR r.id_rol = 1)
FROM roles r
CROSS JOIN permisos p
WHERE p.modulo = 'crea_tu_sistema'
ON CONFLICT (rol_id, permiso_id) DO NOTHING;

COMMIT;
