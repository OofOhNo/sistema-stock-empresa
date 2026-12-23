const pool = require('../config/db');

function normalizarDiasCaducidad(valor) {
    if (valor === undefined || valor === null || String(valor).trim() === '') {
        return null;
    }
    const numero = Number(String(valor).trim());
    if (!Number.isInteger(numero) || numero <= 0) {
        throw new Error('El tiempo promedio de caducidad debe ser un número entero mayor a 0 días.');
    }
    return numero;
}

function normalizarUbicacionesIds(valor) {
    if (valor === undefined || valor === null) return null;
    if (!Array.isArray(valor)) {
        throw new Error('La lista de sedes seleccionadas no es válida.');
    }
    return Array.from(
        new Set(
            valor
                .map((v) => parseInt(v, 10))
                .filter((n) => Number.isInteger(n) && n > 0)
        )
    );
}

async function sincronizarUbicacionesProducto(db, idProducto, ubicacionesIdsRaw, esCreacion = false) {
    const idsNorm = normalizarUbicacionesIds(ubicacionesIdsRaw);
    if (idsNorm === null) {
        if (!esCreacion) return null;
        const { rows } = await db.query(`
            INSERT INTO productos_ubicaciones (id_producto, id_ubicacion, activo)
            SELECT $1::int, u.id_ubicacion, TRUE
            FROM ubicaciones u
            WHERE COALESCE(u.activo, TRUE) = TRUE
            ON CONFLICT (id_producto, id_ubicacion) DO UPDATE SET activo = TRUE
            RETURNING id_ubicacion;
        `, [idProducto]);
        return rows.map((r) => r.id_ubicacion);
    }

    if (idsNorm.length === 0) {
        throw new Error('Debes asignar el producto al menos a una sede.');
    }

    const resVal = await db.query(
        'SELECT id_ubicacion FROM ubicaciones WHERE id_ubicacion = ANY($1::int[]) AND COALESCE(activo, TRUE) = TRUE',
        [idsNorm]
    );
    if (resVal.rows.length !== idsNorm.length) {
        throw new Error('Una o más sedes seleccionadas no existen o están inactivas.');
    }

    await db.query('DELETE FROM productos_ubicaciones WHERE id_producto = $1::int', [idProducto]);
    await db.query(`
        INSERT INTO productos_ubicaciones (id_producto, id_ubicacion, activo)
        SELECT $1::int, unnest($2::int[]), TRUE
        ON CONFLICT (id_producto, id_ubicacion) DO UPDATE SET activo = TRUE;
    `, [idProducto, idsNorm]);

    return idsNorm;
}

const SELECT_UBICACIONES_SQL = `
    COALESCE((
        SELECT ARRAY_AGG(pu.id_ubicacion ORDER BY pu.id_ubicacion)
        FROM productos_ubicaciones pu
        JOIN ubicaciones ub ON ub.id_ubicacion = pu.id_ubicacion
        WHERE pu.id_producto = p.id_producto AND pu.activo = TRUE AND COALESCE(ub.activo, TRUE) = TRUE
    ), ARRAY[]::int[]) AS ubicaciones_ids,
    COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id_ubicacion', ub.id_ubicacion, 'nombre', ub.nombre) ORDER BY ub.id_ubicacion)
        FROM productos_ubicaciones pu
        JOIN ubicaciones ub ON ub.id_ubicacion = pu.id_ubicacion
        WHERE pu.id_producto = p.id_producto AND pu.activo = TRUE AND COALESCE(ub.activo, TRUE) = TRUE
    ), '[]'::jsonb) AS ubicaciones
`;

class ProductoModel {
    static async getAll(incluirInactivos = false, idUbicacion = null) {
        const params = [];
        const conds = [];
        if (!incluirInactivos) {
            conds.push('p.activo = true');
        }
        const ubNum = idUbicacion ? parseInt(idUbicacion, 10) : null;
        if (ubNum && Number.isInteger(ubNum)) {
            params.push(ubNum);
            conds.push(`EXISTS (
                SELECT 1 FROM productos_ubicaciones pu
                WHERE pu.id_producto = p.id_producto AND pu.id_ubicacion = $${params.length}::int AND pu.activo = TRUE
            )`);
        }

        const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
        const query = `
            SELECT 
                p.*,
                (p.precio_venta - COALESCE(p.precio_costo, 0)) AS margen,
                u.codigo AS codigo_unidad,
                u.simbolo AS simbolo_unidad,
                COALESCE(p.unidad_medida, u.nombre, 'Unidad') AS unidad_medida_nombre,
                COALESCE(tp.nombre, 'Sin Tipo') AS tipo_producto_nombre,
                ${SELECT_UBICACIONES_SQL}
            FROM productos p
            LEFT JOIN unidades_medida u ON p.id_unidad = u.id_unidad
            LEFT JOIN tipos_producto tp ON p.id_tipo_producto = tp.id_tipo_producto
            ${whereClause}
            ORDER BY p.id_producto DESC
        `;

        const { rows } = await pool.query(query, params);
        return rows;
    }

    static async getById(id, db = pool) {
        const query = `
            SELECT 
                p.*,
                (p.precio_venta - COALESCE(p.precio_costo, 0)) AS margen,
                u.codigo AS codigo_unidad,
                u.simbolo AS simbolo_unidad,
                COALESCE(p.unidad_medida, u.nombre, 'Unidad') AS unidad_medida_nombre,
                COALESCE(tp.nombre, 'Sin Tipo') AS tipo_producto_nombre,
                ${SELECT_UBICACIONES_SQL}
            FROM productos p
            LEFT JOIN unidades_medida u ON p.id_unidad = u.id_unidad
            LEFT JOIN tipos_producto tp ON p.id_tipo_producto = tp.id_tipo_producto
            WHERE p.id_producto = $1
        `;
        const { rows } = await db.query(query, [id]);
        return rows[0];
    }

    static async create(data, db = pool) {
        const {
            sku, nombre, descripcion, id_categoria, 
            precio_venta, precio_costo, stock_minimo,
            id_unidad, unidad_medida,
            id_tipo_producto,
            tipo_afectacion_igv, codigo_producto_sunat,
            cliente_habitual,
            dias_caducidad_promedio,
            ubicaciones_ids
        } = data;
        
        const query = `
            INSERT INTO productos (
                sku, nombre, descripcion, id_categoria, 
                precio_venta, precio_costo, stock_minimo, 
                id_unidad, unidad_medida, id_tipo_producto, tipo_afectacion_igv, codigo_producto_sunat, cliente_habitual, dias_caducidad_promedio, activo
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, true)
            RETURNING *
        `;
        const precioCostoVal = (precio_costo === undefined || precio_costo === null || precio_costo === '') ? 0 : precio_costo;
        const stockMinimoVal = (stock_minimo === undefined || stock_minimo === null || stock_minimo === '') ? 5 : stock_minimo;
        const clienteHabitualVal = cliente_habitual && String(cliente_habitual).trim()
            ? String(cliente_habitual).trim().slice(0, 255)
            : null;
        const diasCaducidadVal = normalizarDiasCaducidad(dias_caducidad_promedio);
        const values = [
            sku, nombre, descripcion, id_categoria || null,
            precio_venta, precioCostoVal, stockMinimoVal,
            id_unidad || null, unidad_medida || 'Unidad',
            id_tipo_producto ? parseInt(id_tipo_producto, 10) : 1,
            ['10', '20', '30', '40'].includes(String(tipo_afectacion_igv)) ? String(tipo_afectacion_igv) : '10',
            codigo_producto_sunat ? String(codigo_producto_sunat).trim() : null,
            clienteHabitualVal,
            diasCaducidadVal
        ];
        
        const { rows } = await db.query(query, values);
        const creado = rows[0];
        const idsAsignados = await sincronizarUbicacionesProducto(db, creado.id_producto, ubicaciones_ids, true);
        return { ...creado, ubicaciones_ids: idsAsignados };
    }

    static async update(id, data, db = pool) {
        const {
            sku, nombre, descripcion, id_categoria, 
            precio_venta, precio_costo, stock_minimo, activo,
            id_unidad, unidad_medida, id_tipo_producto,
            tipo_afectacion_igv, codigo_producto_sunat,
            cliente_habitual,
            dias_caducidad_promedio,
            ubicaciones_ids
        } = data;

        const actualizaClienteHabitual = cliente_habitual !== undefined;
        const clienteHabitualVal = actualizaClienteHabitual && String(cliente_habitual || '').trim()
            ? String(cliente_habitual).trim().slice(0, 255)
            : null;

        const actualizaDiasCaducidad = dias_caducidad_promedio !== undefined;
        const diasCaducidadVal = actualizaDiasCaducidad
            ? normalizarDiasCaducidad(dias_caducidad_promedio)
            : null;

        const query = `
            UPDATE productos 
            SET 
                sku = COALESCE($1, sku),
                nombre = COALESCE($2, nombre),
                descripcion = COALESCE($3, descripcion),
                id_categoria = COALESCE($4, id_categoria),
                precio_venta = COALESCE($5, precio_venta),
                precio_costo = COALESCE($6, precio_costo),
                stock_minimo = COALESCE($7, stock_minimo),
                activo = COALESCE($8, activo),
                id_unidad = COALESCE($9, id_unidad),
                unidad_medida = COALESCE($10, unidad_medida),
                id_tipo_producto = COALESCE($11, id_tipo_producto),
                tipo_afectacion_igv = COALESCE($12, tipo_afectacion_igv),
                codigo_producto_sunat = COALESCE($13, codigo_producto_sunat),
                cliente_habitual = CASE WHEN $14::boolean THEN $15::varchar ELSE cliente_habitual END,
                dias_caducidad_promedio = CASE WHEN $16::boolean THEN $17::integer ELSE dias_caducidad_promedio END
            WHERE id_producto = $18
            RETURNING *
        `;
        const values = [
            sku, nombre, descripcion, id_categoria,
            precio_venta, precio_costo, stock_minimo, activo,
            id_unidad || null, unidad_medida || null,
            id_tipo_producto ? parseInt(id_tipo_producto, 10) : null,
            ['10', '20', '30', '40'].includes(String(tipo_afectacion_igv)) ? String(tipo_afectacion_igv) : null,
            codigo_producto_sunat !== undefined ? (codigo_producto_sunat ? String(codigo_producto_sunat).trim() : null) : null,
            actualizaClienteHabitual,
            clienteHabitualVal,
            actualizaDiasCaducidad,
            diasCaducidadVal,
            id
        ];

        const { rows } = await db.query(query, values);
        const actualizado = rows[0];
        if (!actualizado) return null;
        if (ubicaciones_ids !== undefined) {
            const idsAsignados = await sincronizarUbicacionesProducto(db, actualizado.id_producto, ubicaciones_ids, false);
            return { ...actualizado, ubicaciones_ids: idsAsignados };
        }
        return actualizado;
    }

    static async delete(id, db = pool) {
        const query = 'UPDATE productos SET activo = false WHERE id_producto = $1 RETURNING *';
        const { rows } = await db.query(query, [id]);
        return rows[0];
    }

    static async getUnidades() {
        const query = 'SELECT * FROM unidades_medida WHERE activo = true ORDER BY id_unidad ASC';
        const { rows } = await pool.query(query);
        return rows;
    }

    static async createUnidad({ codigo, nombre, simbolo }) {
        const query = `
            INSERT INTO unidades_medida (codigo, nombre, simbolo)
            VALUES ($1, $2, $3)
            RETURNING *
        `;
        const { rows } = await pool.query(query, [
            codigo.trim().toUpperCase(),
            nombre.trim(),
            simbolo.trim()
        ]);
        return rows[0];
    }

    static async deleteUnidad(id) {
        const resCheck = await pool.query('SELECT COUNT(*) FROM productos WHERE id_unidad = $1', [id]);
        if (parseInt(resCheck.rows[0].count) > 0) {
            const query = 'UPDATE unidades_medida SET activo = false WHERE id_unidad = $1 RETURNING *';
            const { rows } = await pool.query(query, [id]);
            return rows[0];
        }
        const query = 'DELETE FROM unidades_medida WHERE id_unidad = $1 RETURNING *';
        const { rows } = await pool.query(query, [id]);
        return rows[0];
    }

    static async getTipos() {
        const query = 'SELECT * FROM tipos_producto WHERE activo = true ORDER BY id_tipo_producto ASC';
        const { rows } = await pool.query(query);
        return rows;
    }

    static async createTipo({ nombre, descripcion }) {
        const query = `
            INSERT INTO tipos_producto (nombre, descripcion, activo)
            VALUES ($1, $2, true)
            RETURNING *
        `;
        const { rows } = await pool.query(query, [
            nombre.trim(),
            descripcion ? descripcion.trim() : null
        ]);
        return rows[0];
    }

    static async deleteTipo(id) {
        const resCheck = await pool.query('SELECT COUNT(*) FROM productos WHERE id_tipo_producto = $1 AND activo = true', [id]);
        if (parseInt(resCheck.rows[0].count, 10) > 0) {
            const query = 'UPDATE tipos_producto SET activo = false WHERE id_tipo_producto = $1 RETURNING *';
            const { rows } = await pool.query(query, [id]);
            return rows[0];
        }
        const query = 'DELETE FROM tipos_producto WHERE id_tipo_producto = $1 RETURNING *';
        const { rows } = await pool.query(query, [id]);
        return rows[0];
    }
}

module.exports = ProductoModel;
