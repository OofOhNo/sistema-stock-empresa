const ProductoModel = require('../models/productoModel');
const pool = require('../config/db');
const { registrarAuditoria } = require('../utils/auditoria');

const getAllProductos = async (req, res) => {
    try {
        const incluirInactivos = req.query.todos === 'true';
        const esAdmin = req.usuario?.nombre_rol === 'Admin Central';
        const puedeVerOtras = esAdmin || req.usuario?.puede_ver_otras_ubicaciones === true;
        const idUbicacionFiltro = puedeVerOtras
            ? (req.query.id_ubicacion || null)
            : (req.usuario?.id_ubicacion || null);
        const productos = await ProductoModel.getAll(incluirInactivos, idUbicacionFiltro);

        let puedeEditar = false;
        if (req.usuario?.nombre_rol === 'Admin Central') {
            puedeEditar = true;
        } else if (req.usuario?.nombre_rol) {
            const resPerm = await pool.query(`
                SELECT rp.puede_editar
                FROM roles_permisos rp
                JOIN roles r ON rp.rol_id = r.id_rol
                JOIN permisos p ON rp.permiso_id = p.id
                WHERE r.nombre = $1 AND p.modulo = 'productos';
            `, [req.usuario.nombre_rol]);
            puedeEditar = resPerm.rows[0]?.puede_editar === true;
        }

        res.setHeader('X-Puede-Editar', puedeEditar ? 'true' : 'false');
        res.status(200).json({
            exito: true,
            datos: productos,
            puede_editar: puedeEditar,
            productos: productos
        });
    } catch (error) {
        console.error('Error fetching productos:', error);
        res.status(500).json({ message: 'Error fetching productos', error: error.message });
    }
};

const getProductoById = async (req, res) => {
    try {
        const { id } = req.params;
        const producto = await ProductoModel.getById(id);
        if (!producto) {
            return res.status(404).json({ message: 'Producto no encontrado' });
        }
        res.status(200).json(producto);
    } catch (error) {
        console.error('Error fetching producto by id:', error);
        res.status(500).json({ message: 'Error fetching producto', error: error.message });
    }
};

const createProducto = async (req, res) => {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const nuevoProducto = await ProductoModel.create(req.body, client);
        
        await registrarAuditoria(
            client, 
            req.usuario?.id_usuario || null, 
            'CREAR_PRODUCTO', 
            'productos', 
            nuevoProducto.id_producto, 
            null, 
            nuevoProducto
        );

        await client.query('COMMIT');
        res.status(201).json(nuevoProducto);
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Error creating producto:', error);
        if (error.message?.includes('caducidad') || error.message?.includes('sede')) {
            return res.status(400).json({ message: error.message, error: error.message });
        }
        if (error.code === '23505') {
            return res.status(400).json({ message: 'Ya existe un producto con ese SKU.', error: error.message });
        }
        res.status(500).json({ message: 'Error creating producto', error: error.message });
    } finally {
        client.release();
    }
};

const updateProducto = async (req, res) => {
    const client = await pool.connect();
    try {
        const { id } = req.params;
        await client.query('BEGIN');

        const anterior = await ProductoModel.getById(id, client);
        if (!anterior) {
            await client.query('ROLLBACK');
            return res.status(404).json({ message: 'Producto no encontrado' });
        }

        const productoActualizado = await ProductoModel.update(id, req.body, client);
        
        await registrarAuditoria(
            client, 
            req.usuario?.id_usuario || null, 
            'ACTUALIZAR_PRODUCTO', 
            'productos', 
            Number(id), 
            anterior, 
            productoActualizado
        );

        await client.query('COMMIT');
        res.status(200).json(productoActualizado);
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Error updating producto:', error);
        if (error.message?.includes('caducidad') || error.message?.includes('sede')) {
            return res.status(400).json({ message: error.message, error: error.message });
        }
        if (error.code === '23505') {
            return res.status(400).json({ message: 'Ya existe otro producto con ese SKU.', error: error.message });
        }
        res.status(500).json({ message: 'Error updating producto', error: error.message });
    } finally {
        client.release();
    }
};

const deleteProducto = async (req, res) => {
    const client = await pool.connect();
    try {
        const { id } = req.params;
        await client.query('BEGIN');

        const anterior = await ProductoModel.getById(id, client);
        if (!anterior) {
            await client.query('ROLLBACK');
            return res.status(404).json({ message: 'Producto no encontrado' });
        }

        // Baja lógica
        const productoEliminado = await ProductoModel.delete(id, client);
        
        await registrarAuditoria(
            client, 
            req.usuario?.id_usuario || null, 
            'BAJA_LOGICA_PRODUCTO', 
            'productos', 
            Number(id), 
            anterior, 
            productoEliminado
        );

        await client.query('COMMIT');
        res.status(200).json({ message: 'Producto dado de baja lógicamente (activo = false)', producto: productoEliminado });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Error deleting producto:', error);
        res.status(500).json({ message: 'Error deleting producto', error: error.message });
    } finally {
        client.release();
    }
};

const getUnidades = async (req, res) => {
    try {
        const unidades = await ProductoModel.getUnidades();
        res.status(200).json({ exito: true, unidades });
    } catch (error) {
        console.error('Error fetching unidades:', error);
        res.status(500).json({ exito: false, message: 'Error al obtener unidades de medida', error: error.message });
    }
};

const createUnidad = async (req, res) => {
    const { codigo, nombre, simbolo } = req.body;
    if (!codigo || !nombre || !simbolo) {
        return res.status(400).json({ exito: false, message: 'Código, nombre y símbolo son obligatorios.' });
    }
    try {
        const nueva = await ProductoModel.createUnidad({ codigo, nombre, simbolo });
        res.status(201).json({ exito: true, mensaje: 'Unidad de medida creada exitosamente.', unidad: nueva });
    } catch (error) {
        if (error.code === '23505') {
            return res.status(400).json({ 
                exito: false, 
                message: `Ya existe una unidad de medida registrada con el código "${codigo}".` 
            });
        }
        console.error('Error creating unidad:', error);
        res.status(500).json({ exito: false, message: 'Error al crear unidad de medida', error: error.message });
    }
};

const deleteUnidad = async (req, res) => {
    try {
        const { id } = req.params;
        const eliminada = await ProductoModel.deleteUnidad(id);
        if (!eliminada) {
            return res.status(404).json({ exito: false, message: 'Unidad de medida no encontrada.' });
        }
        res.status(200).json({ exito: true, message: 'Unidad de medida eliminada o retirada con éxito.' });
    } catch (error) {
        console.error('Error deleting unidad:', error);
        res.status(500).json({ exito: false, message: 'Error al eliminar unidad de medida', error: error.message });
    }
};

const getTipos = async (req, res) => {
    try {
        const tipos = await ProductoModel.getTipos();
        res.status(200).json({ exito: true, tipos });
    } catch (error) {
        console.error('Error fetching tipos:', error);
        res.status(500).json({ exito: false, message: 'Error al obtener tipos de producto', error: error.message });
    }
};

const createTipo = async (req, res) => {
    const { nombre, descripcion } = req.body;
    if (!nombre || !nombre.trim()) {
        return res.status(400).json({ exito: false, message: 'El nombre del tipo de producto es obligatorio.' });
    }
    try {
        const nuevo = await ProductoModel.createTipo({ nombre, descripcion });
        res.status(201).json({ exito: true, mensaje: 'Tipo de producto creado exitosamente.', tipo: nuevo });
    } catch (error) {
        if (error.code === '23505') {
            return res.status(400).json({ 
                exito: false, 
                message: `Ya existe un tipo de producto registrado con el nombre "${nombre}".` 
            });
        }
        console.error('Error creating tipo:', error);
        res.status(500).json({ exito: false, message: 'Error al crear tipo de producto', error: error.message });
    }
};

const deleteTipo = async (req, res) => {
    try {
        const { id } = req.params;
        await ProductoModel.deleteTipo(id);
        res.status(200).json({ exito: true, message: 'Tipo de producto eliminado con éxito.' });
    } catch (error) {
        console.error('Error deleting tipo:', error);
        res.status(400).json({ exito: false, message: error.message || 'Error al eliminar tipo de producto' });
    }
};

module.exports = {
    getTipos,
    createTipo,
    deleteTipo,
    getAllProductos,
    getProductoById,
    createProducto,
    updateProducto,
    deleteProducto,
    getUnidades,
    createUnidad,
    deleteUnidad
};
