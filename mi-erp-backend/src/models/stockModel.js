const pool = require('../config/db');

const CAMPOS_NUMERICOS_STOCK = [
    'precio_venta',
    'stock_minimo',
    'cantidad_fisica',
    'cantidad_reservada',
    'cantidad_disponible',
    'total_fisico',
    'total_reservado',
    'total_disponible',
    'total_vendido'
];

// CTE compartida para ventas reales por producto y sede (excluye cancelados, anulados y boletas automáticas simuladas)
const CTE_VENTAS_REALES = `
    WITH ventas_reales AS (
        SELECT
            dp.id_producto,
            p_ped.id_ubicacion,
            COALESCE(dp.cantidad, 0)::numeric AS cantidad
        FROM detalle_pedidos dp
        JOIN pedidos p_ped ON dp.id_pedido = p_ped.id_pedido
        WHERE COALESCE(p_ped.estado_pedido, '') != 'CANCELADO'

        UNION ALL

        SELECT
            (elem->>'id_producto')::int AS id_producto,
            c.id_ubicacion,
            COALESCE((elem->>'cantidad')::numeric, 0) AS cantidad
        FROM comprobantes c
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(c.items_json) = 'array' THEN c.items_json ELSE '[]'::jsonb END
        ) AS elem
        WHERE c.id_pedido IS NULL
          AND c.tipo_comprobante IN ('01', '03')
          AND COALESCE(c.estado_sunat, '') != 'ANULADO'
          AND COALESCE(c.origen_facturacion, 'MANUAL') != 'AUTOMATICA'
          AND COALESCE(elem->>'id_producto', '') ~ '^[0-9]+$'
    )
`;

const resolverOrderBy = (orden, columnaFallback) => {
    if (orden === 'mas_vendidas') return `total_vendido DESC, ${columnaFallback}`;
    if (orden === 'menos_vendidas') return `total_vendido ASC, ${columnaFallback}`;
    return columnaFallback;
};

const normalizarStockRow = (row) => {
    const normalizada = { ...row };
    for (const campo of CAMPOS_NUMERICOS_STOCK) {
        if (row[campo] !== undefined && row[campo] !== null) {
            normalizada[campo] = Number(row[campo]);
        }
    }
    return normalizada;
};

const Stock = {

    // Ver el stock de una ubicación específica
    obtenerStockPorUbicacion: async (idUbicacion, orden = 'nombre') => {
        try {
            const orderBy = resolverOrderBy(orden, 'p.nombre ASC');
            const query = `
                ${CTE_VENTAS_REALES},
                ventas_sede AS (
                    SELECT id_producto, COALESCE(SUM(cantidad), 0) AS total_vendido
                    FROM ventas_reales
                    WHERE id_ubicacion = $1::int
                    GROUP BY id_producto
                )
                SELECT 
                    p.id_producto,
                    p.sku,
                    p.nombre AS nombre_producto,
                    p.precio_venta,
                    p.stock_minimo,
                    p.id_unidad,
                    p.id_tipo_producto,
                    COALESCE(tp.nombre, 'Sin Tipo') AS tipo_producto_nombre,
                    COALESCE(p.unidad_medida, um.nombre, 'Unidad') AS unidad_medida,
                    COALESCE(um.simbolo, 'und') AS simbolo_unidad,
                    COALESCE(um.codigo, 'NIU') AS codigo_unidad,
                    $1::int AS id_ubicacion,
                    (SELECT nombre FROM ubicaciones WHERE id_ubicacion = $1::int) AS nombre_ubicacion,
                    COALESCE(i.cantidad_fisica, 0) AS cantidad_fisica,
                    COALESCE(i.cantidad_reservada, 0) AS cantidad_reservada,
                    COALESCE(i.cantidad_fisica - i.cantidad_reservada, 0) AS cantidad_disponible,
                    COALESCE(i.cantidad_fisica, 0) AS total_fisico,
                    COALESCE(i.cantidad_reservada, 0) AS total_reservado,
                    COALESCE(i.cantidad_fisica - i.cantidad_reservada, 0) AS total_disponible,
                    COALESCE(vs.total_vendido, 0) AS total_vendido,
                    i.ultima_actualizacion
                FROM productos p
                LEFT JOIN inventario i ON p.id_producto = i.id_producto AND i.id_ubicacion = $1::int
                LEFT JOIN ventas_sede vs ON p.id_producto = vs.id_producto
                LEFT JOIN unidades_medida um ON p.id_unidad = um.id_unidad
                LEFT JOIN tipos_producto tp ON p.id_tipo_producto = tp.id_tipo_producto
                WHERE p.activo = true
                  AND EXISTS (
                      SELECT 1 FROM productos_ubicaciones pu
                      WHERE pu.id_producto = p.id_producto
                        AND pu.id_ubicacion = $1::int
                        AND pu.activo = TRUE
                  )
                ORDER BY ${orderBy};
            `;
            const resultado = await pool.query(query, [idUbicacion]);
            return resultado.rows.map(normalizarStockRow);
        } catch (error) {
            throw error;
        }
    },

    // Ver el stock global consolidado de toda la empresa (total en primera vista)
    obtenerStockGlobal: async (orden = 'nombre') => {
        try {
            const orderBy = resolverOrderBy(orden, 'p.nombre ASC');
            const query = `
                ${CTE_VENTAS_REALES},
                ventas_global AS (
                    SELECT id_producto, COALESCE(SUM(cantidad), 0) AS total_vendido
                    FROM ventas_reales
                    GROUP BY id_producto
                )
                SELECT 
                    p.id_producto,
                    p.sku,
                    p.nombre AS nombre_producto,
                    p.precio_venta,
                    p.stock_minimo,
                    p.id_unidad,
                    p.id_tipo_producto,
                    COALESCE(tp.nombre, 'Sin Tipo') AS tipo_producto_nombre,
                    COALESCE(p.unidad_medida, um.nombre, 'Unidad') AS unidad_medida,
                    COALESCE(um.simbolo, 'und') AS simbolo_unidad,
                    COALESCE(um.codigo, 'NIU') AS codigo_unidad,
                    COALESCE(SUM(i.cantidad_fisica), 0) AS total_fisico,
                    COALESCE(SUM(i.cantidad_reservada), 0) AS total_reservado,
                    COALESCE(SUM(i.cantidad_fisica - i.cantidad_reservada), 0) AS total_disponible,
                    COALESCE(vg.total_vendido, 0) AS total_vendido,
                    COALESCE((
                        SELECT ARRAY_AGG(pu.id_ubicacion ORDER BY pu.id_ubicacion)
                        FROM productos_ubicaciones pu
                        JOIN ubicaciones ub ON ub.id_ubicacion = pu.id_ubicacion
                        WHERE pu.id_producto = p.id_producto AND pu.activo = TRUE AND COALESCE(ub.activo, TRUE) = TRUE
                    ), ARRAY[]::int[]) AS ubicaciones_ids
                FROM productos p
                LEFT JOIN inventario i ON p.id_producto = i.id_producto
                LEFT JOIN ventas_global vg ON p.id_producto = vg.id_producto
                LEFT JOIN unidades_medida um ON p.id_unidad = um.id_unidad
                LEFT JOIN tipos_producto tp ON p.id_tipo_producto = tp.id_tipo_producto
                WHERE p.activo = true
                GROUP BY p.id_producto, p.sku, p.nombre, p.precio_venta, p.stock_minimo, p.id_unidad, p.id_tipo_producto, tp.nombre, p.unidad_medida, um.nombre, um.simbolo, um.codigo, vg.total_vendido
                ORDER BY ${orderBy};
            `;
            const resultado = await pool.query(query);
            return resultado.rows.map(normalizarStockRow);
        } catch (error) {
            throw error;
        }
    },

    // Ver el stock desglosado por todas las ubicaciones
    obtenerStockPorTodasUbicaciones: async (orden = 'nombre') => {
        try {
            const orderBy = resolverOrderBy(orden, 's.nombre ASC, p.nombre ASC');
            const query = `
                ${CTE_VENTAS_REALES},
                ventas_por_sede AS (
                    SELECT id_producto, id_ubicacion, COALESCE(SUM(cantidad), 0) AS total_vendido
                    FROM ventas_reales
                    WHERE id_ubicacion IS NOT NULL
                    GROUP BY id_producto, id_ubicacion
                )
                SELECT 
                    p.id_producto,
                    p.sku,
                    p.nombre AS nombre_producto,
                    p.precio_venta,
                    p.stock_minimo,
                    p.id_unidad,
                    p.id_tipo_producto,
                    COALESCE(tp.nombre, 'Sin Tipo') AS tipo_producto_nombre,
                    COALESCE(p.unidad_medida, um.nombre, 'Unidad') AS unidad_medida,
                    COALESCE(um.simbolo, 'und') AS simbolo_unidad,
                    COALESCE(um.codigo, 'NIU') AS codigo_unidad,
                    s.id_ubicacion,
                    s.nombre AS nombre_ubicacion,
                    COALESCE(i.cantidad_fisica, 0) AS cantidad_fisica,
                    COALESCE(i.cantidad_reservada, 0) AS cantidad_reservada,
                    COALESCE(i.cantidad_fisica - i.cantidad_reservada, 0) AS cantidad_disponible,
                    COALESCE(i.cantidad_fisica, 0) AS total_fisico,
                    COALESCE(i.cantidad_reservada, 0) AS total_reservado,
                    COALESCE(i.cantidad_fisica - i.cantidad_reservada, 0) AS total_disponible,
                    COALESCE(vps.total_vendido, 0) AS total_vendido,
                    i.ultima_actualizacion
                FROM productos_ubicaciones pu
                JOIN productos p ON pu.id_producto = p.id_producto
                JOIN ubicaciones s ON pu.id_ubicacion = s.id_ubicacion
                LEFT JOIN inventario i ON i.id_producto = pu.id_producto AND i.id_ubicacion = pu.id_ubicacion
                LEFT JOIN ventas_por_sede vps ON pu.id_producto = vps.id_producto AND pu.id_ubicacion = vps.id_ubicacion
                LEFT JOIN unidades_medida um ON p.id_unidad = um.id_unidad
                LEFT JOIN tipos_producto tp ON p.id_tipo_producto = tp.id_tipo_producto
                WHERE p.activo = true
                  AND COALESCE(s.activo, TRUE) = TRUE
                  AND pu.activo = TRUE
                ORDER BY ${orderBy};
            `;
            const resultado = await pool.query(query);
            return resultado.rows.map(normalizarStockRow);
        } catch (error) {
            throw error;
        }
    },

    // REGLA DE NEGOCIO ETAPA 4: Alertas de stock mínimo reales (sin falsos positivos por CROSS JOIN)
    obtenerAlertasStockMinimo: async (idUbicacion = null) => {
        try {
            if (idUbicacion) {
                const query = `
                    SELECT 
                        p.id_producto,
                        p.sku,
                        p.nombre AS nombre_producto,
                        p.stock_minimo,
                        p.precio_venta,
                        u.id_ubicacion,
                        u.nombre AS nombre_ubicacion,
                        COALESCE(i.cantidad_fisica, 0) AS cantidad_fisica,
                        COALESCE(i.cantidad_reservada, 0) AS cantidad_reservada,
                        COALESCE(i.cantidad_fisica - i.cantidad_reservada, 0) AS cantidad_disponible,
                        CASE 
                            WHEN COALESCE(i.cantidad_fisica - i.cantidad_reservada, 0) <= 0 THEN 'CRITICO'
                            ELSE 'BAJO'
                        END AS nivel_alerta
                    FROM inventario i
                    JOIN productos p ON i.id_producto = p.id_producto
                    JOIN ubicaciones u ON i.id_ubicacion = u.id_ubicacion
                    WHERE p.activo = true
                      AND i.id_ubicacion = $1
                      AND EXISTS (
                          SELECT 1 FROM productos_ubicaciones pu
                          WHERE pu.id_producto = p.id_producto AND pu.id_ubicacion = i.id_ubicacion AND pu.activo = TRUE
                      )
                      AND (i.cantidad_fisica - i.cantidad_reservada) <= p.stock_minimo
                    ORDER BY cantidad_disponible ASC, p.nombre ASC;
                `;
                const resultado = await pool.query(query, [idUbicacion]);
                return resultado.rows.map(normalizarStockRow);
            } else {
                const query = `
                    SELECT 
                        p.id_producto,
                        p.sku,
                        p.nombre AS nombre_producto,
                        p.stock_minimo,
                        p.precio_venta,
                        u.id_ubicacion,
                        u.nombre AS nombre_ubicacion,
                        COALESCE(i.cantidad_fisica, 0) AS cantidad_fisica,
                        COALESCE(i.cantidad_reservada, 0) AS cantidad_reservada,
                        COALESCE(i.cantidad_fisica - i.cantidad_reservada, 0) AS cantidad_disponible,
                        CASE 
                            WHEN COALESCE(i.cantidad_fisica - i.cantidad_reservada, 0) <= 0 THEN 'CRITICO'
                            ELSE 'BAJO'
                        END AS nivel_alerta
                    FROM inventario i
                    JOIN productos p ON i.id_producto = p.id_producto
                    JOIN ubicaciones u ON i.id_ubicacion = u.id_ubicacion
                    WHERE p.activo = true
                      AND EXISTS (
                          SELECT 1 FROM productos_ubicaciones pu
                          WHERE pu.id_producto = p.id_producto AND pu.id_ubicacion = i.id_ubicacion AND pu.activo = TRUE
                      )
                      AND (i.cantidad_fisica - i.cantidad_reservada) <= p.stock_minimo

                    UNION ALL

                    SELECT 
                        p.id_producto,
                        p.sku,
                        p.nombre AS nombre_producto,
                        p.stock_minimo,
                        p.precio_venta,
                        NULL AS id_ubicacion,
                        'Sin stock asignado' AS nombre_ubicacion,
                        0 AS cantidad_fisica,
                        0 AS cantidad_reservada,
                        0 AS cantidad_disponible,
                        'CRITICO' AS nivel_alerta
                    FROM productos p
                    WHERE p.activo = true
                      AND NOT EXISTS (
                          SELECT 1 FROM inventario inv WHERE inv.id_producto = p.id_producto
                      )

                    ORDER BY cantidad_disponible ASC, nombre_producto ASC;
                `;
                const resultado = await pool.query(query);
                return resultado.rows.map(normalizarStockRow);
            }
        } catch (error) {
            throw error;
        }
    }

};

module.exports = Stock;