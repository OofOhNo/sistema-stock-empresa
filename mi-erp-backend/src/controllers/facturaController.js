const pool = require('../config/db');
const { registrarAuditoria } = require('../utils/auditoria');
const { descontarStockPorItems, parsearDecreceStock } = require('../utils/stockFacturacion');
const {
    CATALOGOS_SUNAT,
    numeroALetrasSoles,
    validarReglasTributarias,
    calcularDesgloseTributario,
    generarXmlUbl21YDatosSunat,
    emitirComprobanteEnOse
} = require('../utils/sunatNubefactService');
const {
    DEFAULT_APISPERU_URL,
    resolverModoIntegracion,
    obtenerCredencialesApisperu,
    normalizarUnidadSunat,
    extraerXmlDeZipBase64,
    consultarComprobanteEstadoApisperu,
    probarConexionApisperu
} = require('../utils/apisperuService');
const {
    generarUnaBoletaAutomatica,
    reprogramarBoletasAutomaticas,
    calcularProximaEjecucionAleatoria,
    dentroDeHorarioLima,
    obtenerProgresoTopeActual
} = require('../utils/boletaAutoService');
const {
    obtenerCatalogosGre,
    crearGreInterna,
    consultarGreEnNubefact,
    reenviarGreEnNubefact,
    consultarPuntosLlegadaDetallado,
    consultarDatosRucSunat
} = require('../utils/greService');
const {
    obtenerPoliticaFacturacionUsuario,
    agregarFiltrosComprobanteSQL,
    agregarFiltrosGreSQL,
    agregarFiltrosNotaPedidoSQL,
    usuarioPuedeVerComprobanteRow,
    usuarioPuedeVerGreRow,
    usuarioPuedeVerNotaPedidoRow
} = require('../utils/facturacionAcceso');

function debeEmitirGreParaComprobante(body, tipoComprobante) {
    if (tipoComprobante !== '01') return false;
    if (body?.emitir_gre !== undefined && body?.emitir_gre !== null && body?.emitir_gre !== '') {
        return parsearDecreceStock(body.emitir_gre);
    }
    return body?.gre !== null;
}

function validarYmd(valor) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(valor || ''))) return false;
    const [y, m, d] = String(valor).split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Resuelve y valida un rango de fechas en zona horaria America/Lima.
 */
async function resolverRangoFechasLima(query = {}, { defaultTodo = false } = {}) {
    const { fecha_inicio, fecha_fin, todo } = query || {};
    const hayFechas = Boolean(String(fecha_inicio || '').trim() || String(fecha_fin || '').trim());
    const incluirTodo = todo === '1' || todo === 'true' || (defaultTodo && !hayFechas);

    if (incluirTodo) {
        return { incluirTodo: true, inicioParam: null, finParam: null, error: null };
    }
    if (fecha_inicio && !validarYmd(fecha_inicio)) {
        return { error: 'Fecha de inicio inválida (usa formato YYYY-MM-DD).' };
    }
    if (fecha_fin && !validarYmd(fecha_fin)) {
        return { error: 'Fecha de fin inválida (usa formato YYYY-MM-DD).' };
    }

    const hoyLimaRes = await pool.query(
        "SELECT to_char(CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima', 'YYYY-MM-DD') AS hoy"
    );
    const hoyLima = hoyLimaRes.rows[0].hoy;
    const inicioParam = fecha_inicio || fecha_fin || hoyLima;
    const finParam = fecha_fin || fecha_inicio || hoyLima;

    if (inicioParam > finParam) {
        return { error: 'La fecha de inicio no puede ser mayor que la fecha fin.' };
    }
    return { incluirTodo: false, inicioParam, finParam, error: null };
}

async function obtenerConfigEmisor(clientOrPool = pool) {
    try {
        const res = await clientOrPool.query('SELECT * FROM configuracion_empresa_sunat WHERE id_config = 1');
        if (res.rows.length > 0) {
            return res.rows[0];
        }
    } catch {
        // Fallback seguro si la tabla aún no fue consultada
    }
    return {
        ruc_emisor: process.env.SUNAT_RUC_EMISOR || '20600000001',
        razon_social: process.env.SUNAT_RAZON_SOCIAL || 'EMPRESA DEMO ERP S.A.C.',
        nombre_comercial: process.env.SUNAT_NOMBRE_COMERCIAL || 'SISTEMA ERP PERÚ',
        direccion_fiscal: process.env.SUNAT_DIRECCION_FISCAL || 'Av. Empresarial 100, Lima - Perú',
        ubigeo: '150101',
        departamento: 'LIMA',
        provincia: 'LIMA',
        distrito: 'LIMA',
        modo_integracion: process.env.APISPERU_MODO || process.env.NUBEFACT_MODO || 'DEMO_NUBEFACT',
        nubefact_ruta: process.env.NUBEFACT_RUTA || 'https://demo.nubefact.com/api/v1/demo-integrada-erp',
        nubefact_token: process.env.NUBEFACT_TOKEN || 'DEMO_TOKEN_NUBEFACT_2026_ACTIVO',
        apisperu_url: process.env.APISPERU_URL || DEFAULT_APISPERU_URL,
        apisperu_token: process.env.APISPERU_TOKEN || '',
        apisnet_token: process.env.APISNET_TOKEN || '',
        serie_gre_remitente: 'T001',
        serie_gre_transportista: 'V001',
        igv_porcentaje: 18.00,
        detraccion_cuenta_bn: '00-000-000000',
        enviar_automaticamente_sunat: true,
        enviar_automaticamente_cliente: true
    };
}

/**
 * Calcula los parámetros SPOT de detracción según tipo de comprobante, monto y código.
 */
function calcularInfoDetraccion(tipoComprobante, montoTotal, aplicaDetraccion, codigoDetraccion = '014') {
    const detInfo = CATALOGOS_SUNAT.codigos_detraccion.find(d => d.codigo === codigoDetraccion)
        || CATALOGOS_SUNAT.codigos_detraccion[0];
    const aplica = Boolean(aplicaDetraccion && tipoComprobante === '01');
    const porcentaje = aplica ? detInfo.porcentaje : 0;
    const monto = aplica ? +(Number(montoTotal || 0) * (porcentaje / 100)).toFixed(2) : 0;
    return {
        aplica,
        codigo: aplica ? detInfo.codigo : null,
        porcentaje,
        monto,
        tipoOperacionSunat: aplica ? '1001' : '0101'
    };
}

/**
 * Resuelve un id_ubicacion válido existente en ubicaciones (sin asumir id=1).
 */
async function resolverUbicacionValida(clientOrPool, idSolicitado, idUsuario) {
    const candidatos = [idSolicitado, idUsuario]
        .map((v) => parseInt(v, 10))
        .filter((v) => Number.isInteger(v) && v > 0);

    for (const idCand of candidatos) {
        const check = await clientOrPool.query(
            'SELECT id_ubicacion FROM ubicaciones WHERE id_ubicacion = $1 LIMIT 1',
            [idCand]
        );
        if (check.rows.length > 0) return check.rows[0].id_ubicacion;
    }

    const fallback = await clientOrPool.query(
        'SELECT id_ubicacion FROM ubicaciones ORDER BY activo DESC, id_ubicacion ASC LIMIT 1'
    );
    return fallback.rows.length > 0 ? fallback.rows[0].id_ubicacion : null;
}

/**
 * Combina el detalle autoritativo del pedido en BD con los ajustes de peso/precio
 * enviados por el frontend, ignorando el placeholder legado de UI si existen filas reales.
 */
function resolverItemsComprobantePedido(detalleRows = [], bodyItems = []) {
    const tieneDetalleReal = Array.isArray(detalleRows) && detalleRows.length > 0;
    const tieneBodyItems = Array.isArray(bodyItems) && bodyItems.length > 0;

    const esPlaceholderLegado = tieneBodyItems
        && bodyItems.length === 1
        && !bodyItems[0]?.id_detalle
        && bodyItems[0]?.descripcion === 'Cortes Cárnicos Seleccionados';

    if (!tieneDetalleReal) {
        if (!tieneBodyItems) return [];
        return bodyItems.map(it => {
            const cant = Number(it.cantidad) || 1;
            const precio = Number(it.precio_unitario) || 0;
            return {
                id_producto: it.id_producto || null,
                sku: it.sku || 'PROD',
                descripcion: it.descripcion || 'Producto',
                unidad_medida: it.unidad_medida || 'Unidad',
                simbolo_unidad: it.simbolo_unidad || 'UND',
                codigo_unidad_sunat: it.codigo_unidad_sunat || 'NIU',
                tipo_afectacion_igv: it.tipo_afectacion_igv || '10',
                codigo_producto_sunat: it.codigo_producto_sunat || null,
                cantidad: cant,
                peso: Number(it.peso) || 0,
                precio_unitario: precio,
                subtotal: +(cant * precio).toFixed(2)
            };
        });
    }

    const bodyValidos = (!tieneBodyItems || esPlaceholderLegado) ? [] : bodyItems;

    return detalleRows.map((det, idx) => {
        const byDetalle = bodyValidos.find(
            b => b.id_detalle && det.id_detalle && Number(b.id_detalle) === Number(det.id_detalle)
        );
        const byPos = bodyValidos[idx] && Number(bodyValidos[idx].id_producto) === Number(det.id_producto)
            ? bodyValidos[idx]
            : null;
        const match = byDetalle || byPos || bodyValidos.find(b => Number(b.id_producto) === Number(det.id_producto));

        const cant = Number(det.cantidad) || 1;
        const precio = match && match.precio_unitario !== undefined && match.precio_unitario !== ''
            ? (Number(match.precio_unitario) || 0)
            : (Number(det.precio_unitario) || 0);
        const peso = match ? (Number(match.peso) || 0) : (Number(det.peso) || 0);

        return {
            id_detalle: det.id_detalle,
            id_producto: det.id_producto,
            sku: det.sku || 'PROD',
            descripcion: det.descripcion || 'Producto',
            unidad_medida: det.unidad_medida || 'Unidad',
            simbolo_unidad: det.simbolo_unidad || 'UND',
            codigo_unidad_sunat: det.codigo_unidad_sunat || 'NIU',
            tipo_afectacion_igv: det.tipo_afectacion_igv || '10',
            codigo_producto_sunat: det.codigo_producto_sunat || null,
            cantidad: cant,
            peso,
            precio_unitario: precio,
            subtotal: +(cant * precio).toFixed(2)
        };
    });
}

/**
 * Registra salida en kardex y descuenta stock físico/reservado usando el detalle real del pedido.
 */
async function descontarStockPedido(client, { detalleRows, idUbicacion, idUsuario, motivo }) {
    return descontarStockPorItems(client, {
        items: detalleRows,
        idUbicacion,
        idUsuario,
        motivo,
        liberarReserva: true
    });
}

/**
 * Sirve el XML firmado o la Constancia CDR de un comprobante electrónico,
 * regenerando la estructura UBL 2.1 si aún no estuviera persistida.
 */
async function descargarArchivoSunatComprobante(req, res, tipoArchivo) {
    const esCdr = tipoArchivo === 'cdr';
    try {
        const { id } = req.params;
        const resComp = await pool.query(`
            SELECT c.*,
                COALESCE(c.id_ubicacion, p.id_ubicacion) AS id_ubicacion_final,
                COALESCE(c.cliente_tipo_doc, cl.tipo_documento, '6') AS tipo_documento,
                COALESCE(c.cliente_numero_doc, cl.numero_documento, '-') AS numero_documento,
                COALESCE(c.cliente_nombre, cl.razon_social_o_nombre, 'CLIENTE GENERAL') AS razon_social_o_nombre,
                cl.nombre_comercial AS cliente_comercial,
                COALESCE(c.cliente_direccion, cl.direccion, '') AS direccion
            FROM comprobantes c
            LEFT JOIN pedidos p ON c.id_pedido = p.id_pedido
            LEFT JOIN clientes cl ON COALESCE(c.id_cliente, p.id_cliente) = cl.id_cliente
            WHERE c.id_comprobante = $1
        `, [id]);

        if (resComp.rows.length === 0) {
            return res.status(404).json({ exito: false, mensaje: 'Comprobante no encontrado.' });
        }

        const comp = resComp.rows[0];
        if (!usuarioPuedeVerComprobanteRow(req.usuario, comp)) {
            return res.status(403).json({
                exito: false,
                mensaje: 'No tienes permiso para descargar este comprobante.'
            });
        }
        const configEmisor = await obtenerConfigEmisor(pool);
        let contenido = esCdr ? comp.cdr_xml : comp.xml_firmado;

        const baseName = `${configEmisor.ruc_emisor}-${comp.tipo_comprobante}-${comp.serie}-${String(comp.correlativo).padStart(8, '0')}.xml`;
        const numeroComp = `${comp.serie}-${String(comp.correlativo).padStart(8, '0')}`;
        const detalleAud = {
            numero: numeroComp,
            tipo_comprobante: comp.tipo_comprobante,
            cliente_doc: comp.numero_documento || comp.cliente_numero_doc || '',
            cliente_nombre: comp.razon_social_o_nombre || comp.cliente_nombre || '',
            solo_cliente: Boolean(req.usuario?.facturacion_solo_cliente)
        };

        if (esCdr && !contenido && comp.cdr_zip_base64) {
            contenido = extraerXmlDeZipBase64(comp.cdr_zip_base64);
            if (!contenido) {
                const zipBuf = Buffer.from(String(comp.cdr_zip_base64).replace(/\s+/g, ''), 'base64');
                const zipName = `R-${configEmisor.ruc_emisor}-${comp.tipo_comprobante}-${comp.serie}-${String(comp.correlativo).padStart(8, '0')}.zip`;
                registrarAuditoria(
                    pool,
                    req.usuario?.id_usuario || null,
                    'DESCARGAR_CDR_COMPROBANTE',
                    'comprobantes',
                    comp.id_comprobante,
                    null,
                    { ...detalleAud, formato: 'ZIP' }
                ).catch(() => {});
                res.setHeader('Content-Type', 'application/zip');
                res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
                return res.status(200).send(zipBuf);
            }
        }

        if (!contenido) {
            const { itemsCalculados, totales } = calcularDesgloseTributario([{
                id_producto: 1,
                sku: 'ITEM-01',
                descripcion: `Pedido #${comp.id_pedido || comp.id_comprobante}`,
                codigo_unidad_sunat: 'NIU',
                tipo_afectacion_igv: '10',
                cantidad: 1,
                precio_unitario: Number(comp.monto_total),
                subtotal: Number(comp.monto_total)
            }]);
            const generado = generarXmlUbl21YDatosSunat({
                tipo_comprobante: comp.tipo_comprobante,
                serie: comp.serie,
                correlativo: comp.correlativo,
                configEmisor,
                cliente: comp,
                itemsCalculados,
                totales,
                monto_en_letras: comp.monto_en_letras || numeroALetrasSoles(comp.monto_total)
            });
            contenido = esCdr ? generado.cdrXml : generado.xmlFirmado;
        }

        registrarAuditoria(
            pool,
            req.usuario?.id_usuario || null,
            esCdr ? 'DESCARGAR_CDR_COMPROBANTE' : 'DESCARGAR_XML_COMPROBANTE',
            'comprobantes',
            comp.id_comprobante,
            null,
            { ...detalleAud, formato: 'XML' }
        ).catch(() => {});

        const filename = esCdr ? `R-${baseName}` : baseName;
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.status(200).send(contenido);
    } catch (error) {
        console.error(`Error al descargar ${esCdr ? 'CDR' : 'XML'}:`, error);
        return res.status(500).json({
            exito: false,
            mensaje: esCdr
                ? 'No se pudo descargar la Constancia CDR de SUNAT.'
                : 'No se pudo descargar el XML del comprobante.'
        });
    }
}

/**
 * Sirve el XML firmado o la Constancia CDR de una Guía de Remisión Electrónica (09/31).
 */
async function descargarArchivoSunatGre(req, res, tipoArchivo) {
    const esCdr = tipoArchivo === 'cdr';
    try {
        const id = parseInt(req.params.id, 10);
        const resGre = await pool.query('SELECT * FROM guias_remision WHERE id_gre = $1', [id]);
        if (resGre.rows.length === 0) {
            return res.status(404).json({ exito: false, mensaje: 'Guía de Remisión no encontrada.' });
        }
        const gre = resGre.rows[0];
        if (!usuarioPuedeVerGreRow(req.usuario, gre)) {
            return res.status(403).json({
                exito: false,
                mensaje: 'No tienes permiso para descargar esta Guía de Remisión.'
            });
        }
        const configEmisor = await obtenerConfigEmisor(pool);
        const tipoCod = gre.tipo_gre === 'TRANSPORTISTA' ? '31' : '09';
        const baseName = `${configEmisor.ruc_emisor}-${tipoCod}-${gre.serie}-${String(gre.correlativo).padStart(8, '0')}`;

        const detalleAudGre = {
            numero: `${gre.serie}-${String(gre.correlativo).padStart(8, '0')}`,
            tipo_gre: gre.tipo_gre || 'REMITENTE',
            destinatario_doc: gre.destinatario_num_doc || '',
            destinatario_nombre: gre.destinatario_razon_social || '',
            solo_cliente: Boolean(req.usuario?.facturacion_solo_cliente)
        };

        let contenido = esCdr ? gre.cdr_xml : gre.xml_firmado;
        if (esCdr && !contenido && gre.cdr_zip_base64) {
            contenido = extraerXmlDeZipBase64(gre.cdr_zip_base64);
            if (!contenido) {
                const zipBuf = Buffer.from(String(gre.cdr_zip_base64).replace(/\s+/g, ''), 'base64');
                registrarAuditoria(
                    pool,
                    req.usuario?.id_usuario || null,
                    'DESCARGAR_CDR_GRE',
                    'guias_remision',
                    gre.id_gre,
                    null,
                    { ...detalleAudGre, formato: 'ZIP' }
                ).catch(() => {});
                res.setHeader('Content-Type', 'application/zip');
                res.setHeader('Content-Disposition', `attachment; filename="R-${baseName}.zip"`);
                return res.status(200).send(zipBuf);
            }
        }

        if (!contenido) {
            return res.status(404).json({
                exito: false,
                mensaje: esCdr
                    ? 'Esta GRE aún no cuenta con Constancia CDR en el sistema.'
                    : 'Esta GRE aún no tiene archivo XML almacenado en el sistema.'
            });
        }

        registrarAuditoria(
            pool,
            req.usuario?.id_usuario || null,
            esCdr ? 'DESCARGAR_CDR_GRE' : 'DESCARGAR_XML_GRE',
            'guias_remision',
            gre.id_gre,
            null,
            { ...detalleAudGre, formato: 'XML' }
        ).catch(() => {});

        const filename = esCdr ? `R-${baseName}.xml` : `${baseName}.xml`;
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.status(200).send(contenido);
    } catch (error) {
        console.error(`Error al descargar ${esCdr ? 'CDR' : 'XML'} GRE:`, error);
        return res.status(500).json({ exito: false, mensaje: 'No se pudo descargar el archivo SUNAT de la GRE.' });
    }
}

const facturaController = {

    obtenerConfiguracionYCatalogos: async (req, res) => {
        try {
            const esAdminCentral = req.usuario?.nombre_rol === 'Admin Central';
            const [configEmisor, resSeries] = await Promise.all([
                obtenerConfigEmisor(pool),
                pool.query('SELECT * FROM series_sunat ORDER BY tipo_comprobante ASC, serie ASC')
            ]);

            const tokenRaw = String(configEmisor?.nubefact_token || '');
            const apisperuTokenRaw = String(configEmisor?.apisperu_token || '');
            const apisnetTokenRaw = String(configEmisor?.apisnet_token || process.env.APISNET_TOKEN || '');
            const configuracionSegura = esAdminCentral
                ? {
                    ...configEmisor,
                    apisperu_url: configEmisor?.apisperu_url || DEFAULT_APISPERU_URL,
                    nubefact_token_configurado: Boolean(tokenRaw),
                    apisperu_token_configurado: Boolean(apisperuTokenRaw),
                    apisnet_token_configurado: Boolean(apisnetTokenRaw)
                }
                : {
                    ...configEmisor,
                    nubefact_ruta: '',
                    nubefact_token: '',
                    nubefact_token_enmascarado: tokenRaw ? '•••••••• (Solo Admin Central)' : '',
                    nubefact_token_configurado: Boolean(tokenRaw),
                    apisperu_url: '',
                    apisperu_token: '',
                    apisperu_token_enmascarado: apisperuTokenRaw ? '•••••••• (Solo Admin Central)' : '',
                    apisperu_token_configurado: Boolean(apisperuTokenRaw),
                    apisnet_token: '',
                    apisnet_token_configurado: Boolean(apisnetTokenRaw),
                    credenciales_restringidas: true
                };

            res.status(200).json({
                exito: true,
                configuracion: configuracionSegura,
                series: resSeries.rows,
                catalogos: CATALOGOS_SUNAT
            });
        } catch (error) {
            console.error('Error al obtener configuración SUNAT:', error);
            res.status(500).json({
                exito: false,
                mensaje: 'No se pudo cargar la configuración de facturación.',
                error: error.message
            });
        }
    },

    actualizarConfiguracionSunat: async (req, res) => {
        try {
            const {
                ruc_emisor,
                razon_social,
                nombre_comercial,
                direccion_fiscal,
                ubigeo,
                departamento,
                provincia,
                distrito,
                modo_integracion,
                nubefact_ruta,
                nubefact_token,
                apisperu_url,
                apisperu_token,
                apisnet_token,
                detraccion_cuenta_bn,
                serie_gre_remitente,
                serie_gre_transportista,
                enviar_automaticamente_sunat,
                enviar_automaticamente_cliente
            } = req.body;

            const configActual = await obtenerConfigEmisor(pool);
            const rucLimpio = String(ruc_emisor || '').trim();
            if (!/^(10|15|16|17|20)\d{9}$/.test(rucLimpio)) {
                return res.status(400).json({
                    exito: false,
                    mensaje: 'El RUC de la empresa emisora debe tener 11 dígitos válidos (empezar con 10 o 20).'
                });
            }

            if (!razon_social || !String(razon_social).trim()) {
                return res.status(400).json({
                    exito: false,
                    mensaje: 'Escribe la Razón Social de la empresa emisora.'
                });
            }

            const modoNormalizado = String(modo_integracion || 'DEMO_NUBEFACT').toUpperCase();
            const modoFinal = modoNormalizado === 'APISPERU' ? 'APISPERU' : 'DEMO_NUBEFACT';

            const ubigeoLimpio = String(ubigeo || configActual?.ubigeo || '150101').trim();
            if (modoFinal === 'APISPERU' && !/^\d{6}$/.test(ubigeoLimpio)) {
                return res.status(400).json({
                    exito: false,
                    mensaje: 'Para emitir con APIsPERU el Ubigeo fiscal del emisor debe tener exactamente 6 dígitos (ej. 040101 Arequipa o 150101 Lima).'
                });
            }

            const rutaLimpia = nubefact_ruta !== undefined ? String(nubefact_ruta || '').trim() : String(configActual?.nubefact_ruta || '');
            const tokenLimpio = nubefact_token !== undefined ? String(nubefact_token || '').trim() : String(configActual?.nubefact_token || '');
            const apisperuUrlLimpia = String(
                apisperu_url !== undefined ? (apisperu_url || DEFAULT_APISPERU_URL) : (configActual?.apisperu_url || DEFAULT_APISPERU_URL)
            ).trim().replace(/\/+$/, '');
            const apisperuTokenLimpio = apisperu_token !== undefined
                ? String(apisperu_token || '').trim()
                : String(configActual?.apisperu_token || '');
            const apisnetTokenLimpio = apisnet_token !== undefined
                ? String(apisnet_token || '').trim()
                : String(configActual?.apisnet_token || '');

            if (modoFinal === 'NUBEFACT_REAL') {
                if (!rutaLimpia || !/^https?:\/\//i.test(rutaLimpia) || rutaLimpia.includes('demo-integrada-erp')) {
                    return res.status(400).json({
                        exito: false,
                        mensaje: 'Para activar NubeFact Oficial Real debes ingresar la Ruta API oficial (https://api.nubefact.com/api/v1/...).'
                    });
                }
                if (!tokenLimpio || tokenLimpio === 'DEMO_TOKEN_NUBEFACT_2026_ACTIVO') {
                    return res.status(400).json({
                        exito: false,
                        mensaje: 'Para activar NubeFact Oficial Real debes ingresar tu Token real de seguridad de NubeFact.'
                    });
                }
            }

            if (modoFinal === 'APISPERU') {
                if (!apisperuUrlLimpia || !/^https?:\/\//i.test(apisperuUrlLimpia)) {
                    return res.status(400).json({
                        exito: false,
                        mensaje: 'Ingresa una URL válida para APIsPERU (por defecto https://facturacion.apisperu.com/api/v1).'
                    });
                }
                if (!apisperuTokenLimpio || apisperuTokenLimpio.length < 10) {
                    return res.status(400).json({
                        exito: false,
                        mensaje: 'Para activar APIsPERU Oficial debes pegar el Token de tu empresa generado en tu panel de APIsPERU.'
                    });
                }
            }

            const serieGreRemFinal = String(serie_gre_remitente || 'T001').trim().toUpperCase().slice(0, 10) || 'T001';
            const serieGreTranspFinal = String(serie_gre_transportista || 'V001').trim().toUpperCase().slice(0, 10) || 'V001';

            const { rows } = await pool.query(`
                INSERT INTO configuracion_empresa_sunat (
                    id_config, ruc_emisor, razon_social, nombre_comercial,
                    direccion_fiscal, ubigeo, departamento, provincia, distrito,
                    modo_integracion, nubefact_ruta, nubefact_token,
                    apisperu_url, apisperu_token, apisnet_token,
                    detraccion_cuenta_bn, serie_gre_remitente, serie_gre_transportista,
                    enviar_automaticamente_sunat, enviar_automaticamente_cliente,
                    actualizado_en
                ) VALUES (
                    1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, CURRENT_TIMESTAMP
                )
                ON CONFLICT (id_config) DO UPDATE SET
                    ruc_emisor = EXCLUDED.ruc_emisor,
                    razon_social = EXCLUDED.razon_social,
                    nombre_comercial = EXCLUDED.nombre_comercial,
                    direccion_fiscal = EXCLUDED.direccion_fiscal,
                    ubigeo = EXCLUDED.ubigeo,
                    departamento = EXCLUDED.departamento,
                    provincia = EXCLUDED.provincia,
                    distrito = EXCLUDED.distrito,
                    modo_integracion = EXCLUDED.modo_integracion,
                    nubefact_ruta = EXCLUDED.nubefact_ruta,
                    nubefact_token = EXCLUDED.nubefact_token,
                    apisperu_url = EXCLUDED.apisperu_url,
                    apisperu_token = EXCLUDED.apisperu_token,
                    apisnet_token = EXCLUDED.apisnet_token,
                    detraccion_cuenta_bn = EXCLUDED.detraccion_cuenta_bn,
                    serie_gre_remitente = EXCLUDED.serie_gre_remitente,
                    serie_gre_transportista = EXCLUDED.serie_gre_transportista,
                    enviar_automaticamente_sunat = EXCLUDED.enviar_automaticamente_sunat,
                    enviar_automaticamente_cliente = EXCLUDED.enviar_automaticamente_cliente,
                    actualizado_en = CURRENT_TIMESTAMP
                RETURNING *;
            `, [
                rucLimpio,
                String(razon_social).trim(),
                nombre_comercial ? String(nombre_comercial).trim() : String(razon_social).trim(),
                direccion_fiscal ? String(direccion_fiscal).trim() : '',
                ubigeoLimpio,
                String(departamento || configActual?.departamento || 'LIMA').trim().toUpperCase(),
                String(provincia || configActual?.provincia || 'LIMA').trim().toUpperCase(),
                String(distrito || configActual?.distrito || 'LIMA').trim().toUpperCase(),
                modoFinal,
                rutaLimpia || 'https://demo.nubefact.com/api/v1/demo-integrada-erp',
                tokenLimpio || 'DEMO_TOKEN_NUBEFACT_2026_ACTIVO',
                apisperuUrlLimpia || DEFAULT_APISPERU_URL,
                apisperuTokenLimpio,
                apisnetTokenLimpio,
                detraccion_cuenta_bn ? String(detraccion_cuenta_bn).trim() : '00-000-000000',
                serieGreRemFinal,
                serieGreTranspFinal,
                enviar_automaticamente_sunat !== false,
                enviar_automaticamente_cliente !== false
            ]);

            res.status(200).json({
                exito: true,
                mensaje: modoFinal === 'APISPERU'
                    ? 'Configuración de SUNAT y APIsPERU guardada correctamente.'
                    : 'Configuración de SUNAT guardada correctamente.',
                configuracion: rows[0]
            });
        } catch (error) {
            console.error('Error al actualizar configuración SUNAT:', error);
            res.status(500).json({
                exito: false,
                mensaje: 'No se pudo guardar la configuración de SUNAT.',
                error: error.message
            });
        }
    },

    probarConexionNubefact: async (req, res) => {
        try {
            const config = await obtenerConfigEmisor(pool);
            const modo = req.body?.modo_integracion || config.modo_integracion;

            if (modo === 'APISPERU') {
                const resultadoApisperu = await probarConexionApisperu({
                    configEmisor: {
                        ...config,
                        ...(req.body?.ruc_emisor ? { ruc_emisor: req.body.ruc_emisor } : {}),
                        ...(req.body?.razon_social ? { razon_social: req.body.razon_social } : {}),
                        ...(req.body?.direccion_fiscal ? { direccion_fiscal: req.body.direccion_fiscal } : {}),
                        ...(req.body?.ubigeo ? { ubigeo: req.body.ubigeo } : {}),
                        ...(req.body?.departamento ? { departamento: req.body.departamento } : {}),
                        ...(req.body?.provincia ? { provincia: req.body.provincia } : {}),
                        ...(req.body?.distrito ? { distrito: req.body.distrito } : {})
                    },
                    apisperuUrl: req.body?.apisperu_url,
                    apisperuToken: req.body?.apisperu_token
                });
                return res.status(200).json(resultadoApisperu);
            }

            const ruta = req.body?.nubefact_ruta || config.nubefact_ruta;
            const token = req.body?.nubefact_token || config.nubefact_token;

            if (modo === 'DEMO_NUBEFACT' || !ruta || ruta.includes('demo-integrada-erp')) {
                return res.status(200).json({
                    exito: true,
                    modo: 'DEMO_NUBEFACT',
                    mensaje: `Conexión DEMO Sandbox activa para RUC ${config.ruc_emisor} (${config.razon_social}). Generación de XML UBL 2.1, Firma Hash SHA-256, QR oficial y CDR código 0 operativa al 100%.`
                });
            }

            // Si es NUBEFACT_REAL, hacemos una consulta de estado de prueba a la ruta configurada
            if (!token || token === 'DEMO_TOKEN_NUBEFACT_2026_ACTIVO') {
                return res.status(400).json({
                    exito: false,
                    mensaje: 'Ingresa tu Token real de NubeFact antes de probar la conexión oficial.'
                });
            }

            const authHeader = token.startsWith('Token ') || token.startsWith('Bearer ')
                ? token
                : `Bearer ${token}`;

            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 10000);
            let resPing;
            try {
                resPing = await fetch(ruta, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': authHeader
                    },
                    body: JSON.stringify({
                        operacion: 'consultar_comprobante',
                        tipo_de_comprobante: 1,
                        serie: 'F001',
                        numero: 1
                    }),
                    signal: controller.signal
                });
            } finally {
                clearTimeout(timeout);
            }

            const dataPing = await resPing.json().catch(() => ({}));
            if (resPing.status === 401 || resPing.status === 403) {
                return res.status(400).json({
                    exito: false,
                    mensaje: 'NubeFact rechazó el Token de autorización (401/403). Verifica tu Token en el panel de NubeFact.'
                });
            }

            return res.status(200).json({
                exito: true,
                modo: 'NUBEFACT_REAL',
                mensaje: `Conexión exitosa con el servidor de NubeFact (${ruta}). Respuesta recibida correctamente.`,
                detalle_respuesta: dataPing
            });
        } catch (error) {
            return res.status(400).json({
                exito: false,
                mensaje: `No se pudo conectar con la ruta indicada: ${error.message}`
            });
        }
    },

    consultarEstadoSunat: async (req, res) => {
        const pol = obtenerPoliticaFacturacionUsuario(req.usuario);
        if (!pol.puedeVerEstadoSunat) {
            return res.status(403).json({
                exito: false,
                mensaje: 'No tienes permiso para consultar el estado técnico de SUNAT.'
            });
        }
        const config = await obtenerConfigEmisor(pool);
        const sunatWsdlUrl = 'https://e-factura.sunat.gob.pe/ol-ti-itcpfegem/billService?wsdl';
        const inicioMs = Date.now();
        let estado = 'CAIDO';
        let codigoHttp = null;
        let detalle = '';
        let oseAlcanzable = null;

        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 4500);
            try {
                const resp = await fetch(sunatWsdlUrl, {
                    method: 'GET',
                    signal: controller.signal,
                    headers: { 'User-Agent': 'ERP-SistemaStock-HealthCheck/1.0' }
                });
                codigoHttp = resp.status;
                const latencia = Date.now() - inicioMs;
                if (resp.ok && latencia < 3000) {
                    estado = 'ONLINE';
                    detalle = `Servicios de SUNAT respondiendo normalmente (${latencia} ms).`;
                } else if (resp.status < 500) {
                    estado = 'INESTABLE';
                    detalle = `SUNAT respondió con demora (${latencia} ms, HTTP ${resp.status}). Verifica antes de emitir.`;
                } else {
                    estado = 'CAIDO';
                    detalle = `SUNAT devolvió error HTTP ${resp.status}. Es posible que esté caído o en mantenimiento.`;
                }
            } finally {
                clearTimeout(timeout);
            }
        } catch (err) {
            estado = 'CAIDO';
            detalle = err?.name === 'AbortError'
                ? 'Tiempo de espera agotado (>4.5s) al consultar SUNAT. Podría estar caída o con congestión.'
                : `No se pudo conectar con SUNAT (${err.message}). Revisa si el portal SUNAT está caído.`;
        }

        const latenciaTotal = Date.now() - inicioMs;
        const modoActivo = resolverModoIntegracion(config);
        const urlOseCheck = modoActivo === 'APISPERU'
            ? obtenerCredencialesApisperu(config).baseUrl
            : (modoActivo === 'NUBEFACT_REAL' && config?.nubefact_ruta && !config.nubefact_ruta.includes('demo-integrada-erp')
                ? config.nubefact_ruta
                : '');

        if (urlOseCheck) {
            try {
                const c2 = new AbortController();
                const t2 = setTimeout(() => c2.abort(), 3000);
                try {
                    const r2 = await fetch(new URL(urlOseCheck).origin, { method: 'HEAD', signal: c2.signal });
                    oseAlcanzable = r2.status < 500;
                } finally {
                    clearTimeout(t2);
                }
            } catch {
                oseAlcanzable = false;
            }
        }

        return res.status(200).json({
            exito: true,
            estado,
            codigo_http: codigoHttp,
            latencia_ms: latenciaTotal,
            modo_integracion: modoActivo,
            ose_alcanzable: oseAlcanzable,
            mensaje: detalle,
            verificado_en: new Date().toISOString()
        });
    },

    emitirComprobante: async (req, res) => {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            const {
                id_pedido,
                tipo_comprobante,
                forma_pago,
                dias_credito,
                fecha_vencimiento_cuota,
                medio_pago_sunat = '008',
                aplica_detraccion = false,
                codigo_detraccion = '014',
                decrece_stock = false
            } = req.body;
            const decreceStock = parsearDecreceStock(decrece_stock);

            if (!id_pedido || !tipo_comprobante) {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Por favor selecciona un pedido y el tipo de comprobante (Factura o Boleta).' });
            }
            if (tipo_comprobante !== '01' && tipo_comprobante !== '03') {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Selecciona Factura (01) o Boleta de Venta (03).' });
            }

            const configEmisor = await obtenerConfigEmisor(client);

            const esCredito = forma_pago === 'CREDITO';
            const formaPagoFinal = esCredito ? 'CREDITO' : 'CONTADO';
            const diasCreditoFinal = esCredito ? (parseInt(dias_credito, 10) || 30) : 0;
            let fechaVencimientoFinal = null;
            if (esCredito) {
                if (fecha_vencimiento_cuota) {
                    fechaVencimientoFinal = fecha_vencimiento_cuota;
                } else {
                    const f = new Date();
                    f.setDate(f.getDate() + diasCreditoFinal);
                    fechaVencimientoFinal = f.toISOString().split('T')[0];
                }
            }

            // Bloquear fila del pedido para evitar doble facturación simultánea
            const queryPedido = `
                SELECT 
                    p.id_pedido, p.id_cliente, p.id_usuario, p.monto_total, p.id_ubicacion,
                    p.estado_pedido, COALESCE(p.stock_descontado, false) AS stock_descontado,
                    p.peso_total,
                    c.tipo_documento, c.numero_documento, c.razon_social_o_nombre, c.direccion, c.email
                FROM pedidos p
                JOIN clientes c ON p.id_cliente = c.id_cliente
                WHERE p.id_pedido = $1
                FOR UPDATE OF p;
            `;
            const resPedido = await client.query(queryPedido, [id_pedido]);
            if (resPedido.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ exito: false, mensaje: 'Pedido no encontrado.' });
            }

            const pedido = resPedido.rows[0];
            if (pedido.estado_pedido === 'CANCELADO') {
                await client.query('ROLLBACK');
                return res.status(400).json({
                    exito: false,
                    mensaje: 'No se puede facturar un pedido que fue cancelado.'
                });
            }
            const descontarAhora = decreceStock && !pedido.stock_descontado;

            const queryDetalle = `
                SELECT 
                    dp.id_detalle,
                    dp.id_producto,
                    pr.sku,
                    pr.nombre AS descripcion,
                    COALESCE(um.nombre, pr.unidad_medida, 'Unidad') AS unidad_medida,
                    COALESCE(um.simbolo, 'UND') AS simbolo_unidad,
                    COALESCE(um.codigo, 'NIU') AS codigo_unidad_sunat,
                    COALESCE(pr.tipo_afectacion_igv, '10') AS tipo_afectacion_igv,
                    pr.codigo_producto_sunat,
                    dp.cantidad,
                    dp.precio_unitario,
                    dp.subtotal
                FROM detalle_pedidos dp
                JOIN productos pr ON dp.id_producto = pr.id_producto
                LEFT JOIN unidades_medida um ON pr.id_unidad = um.id_unidad
                WHERE dp.id_pedido = $1
                ORDER BY dp.id_detalle ASC;
            `;
            const resDetalle = await client.query(queryDetalle, [id_pedido]);
            const items = resolverItemsComprobantePedido(resDetalle.rows, req.body.items);

            // Req 2: Pago dividido entre múltiples clientes / razones sociales (Opción A: por montos/porcentajes)
            if (req.body.es_pago_dividido && Array.isArray(req.body.pagos) && req.body.pagos.length > 0) {
                const comprobantesEmitidos = [];
                for (const pago of req.body.pagos) {
                    const resCli = await client.query('SELECT * FROM clientes WHERE id_cliente = $1', [pago.id_cliente]);
                    if (resCli.rows.length === 0) throw new Error('Cliente del pago dividido no encontrado.');
                    const cliDividido = resCli.rows[0];
                    const tipoComp = pago.tipo_comprobante || '01';
                    const montoPago = parseFloat(pago.monto || 0);
                    const porcPago = parseFloat(pago.porcentaje || 0);

                    if (montoPago <= 0) {
                        throw new Error('El monto a pagar de cada cliente en el pago dividido debe ser mayor a 0.');
                    }

                    const valSunat = validarReglasTributarias({
                        tipo_comprobante: tipoComp,
                        cliente: cliDividido,
                        monto_total: montoPago,
                        fecha_emision: new Date()
                    });
                    if (!valSunat.valido) throw new Error(valSunat.mensaje);

                    const serieDividida = tipoComp === '01' ? 'F001' : 'B001';
                    const resS = await client.query('SELECT ultimo_correlativo FROM series_sunat WHERE serie = $1 FOR UPDATE', [serieDividida]);
                    let correlativoDiv = 1;
                    if (resS.rows.length === 0) {
                        await client.query('INSERT INTO series_sunat (tipo_comprobante, serie, ultimo_correlativo) VALUES ($1, $2, 1)', [tipoComp, serieDividida]);
                    } else {
                        correlativoDiv = resS.rows[0].ultimo_correlativo + 1;
                        await client.query('UPDATE series_sunat SET ultimo_correlativo = $1 WHERE serie = $2', [correlativoDiv, serieDividida]);
                    }

                    const itemDiv = [{
                        id_producto: null,
                        sku: 'PART-PEDIDO',
                        descripcion: `Pago ${porcPago > 0 ? `(${porcPago}%) ` : ''}del Pedido #${id_pedido}`,
                        unidad_medida: 'Unidad',
                        codigo_unidad_sunat: 'NIU',
                        tipo_afectacion_igv: '10',
                        cantidad: 1,
                        precio_unitario: montoPago,
                        subtotal: montoPago
                    }];
                    const desgloseDiv = calcularDesgloseTributario(itemDiv, configEmisor.igv_porcentaje);
                    const letrasDiv = numeroALetrasSoles(desgloseDiv.totales.monto_total);

                    const datosUblDiv = generarXmlUbl21YDatosSunat({
                        tipo_comprobante: tipoComp,
                        serie: serieDividida,
                        correlativo: correlativoDiv,
                        configEmisor,
                        cliente: cliDividido,
                        itemsCalculados: desgloseDiv.itemsCalculados,
                        totales: desgloseDiv.totales,
                        monto_en_letras: letrasDiv,
                        forma_pago: pago.forma_pago || 'CONTADO'
                    });

                    const respOseDiv = await emitirComprobanteEnOse({
                        tipo_comprobante: tipoComp,
                        serie: serieDividida,
                        correlativo: correlativoDiv,
                        cliente: cliDividido,
                        itemsCalculados: desgloseDiv.itemsCalculados,
                        totales: desgloseDiv.totales,
                        forma_pago: pago.forma_pago || 'CONTADO',
                        dias_credito: pago.forma_pago === 'CREDITO' ? (parseInt(pago.dias_credito, 10) || 7) : 0,
                        medio_pago_sunat: pago.forma_pago === 'CREDITO' ? '006' : '008',
                        monto_en_letras: letrasDiv,
                        configEmisor,
                        datosUbl: datosUblDiv
                    });

                    const resC = await client.query(`
                        INSERT INTO comprobantes (
                            id_pedido, id_cliente, id_ubicacion,
                            cliente_tipo_doc, cliente_numero_doc, cliente_nombre, cliente_direccion, cliente_email,
                            tipo_comprobante, serie, correlativo,
                            monto_subtotal, monto_gravada, monto_exonerada, monto_inafecta,
                            monto_igv, monto_total, forma_pago, dias_credito, medio_pago_sunat,
                            estado_sunat, codigo_hash, mensaje_cdr, cadena_qr, monto_en_letras,
                            enlace_pdf, enlace_xml, enlace_cdr, xml_firmado, cdr_xml, cdr_zip_base64,
                            respuesta_ose_json, modo_emision, peso_total, es_pago_dividido, monto_dividido,
                            porcentaje_dividido, stock_descontado, items_json
                        )
                        VALUES (
                            $1, $2, $3,
                            $4, $5, $6, $7, $8,
                            $9, $10, $11,
                            $12, $13, $14, $15,
                            $16, $17, $18, $19, $20,
                            $21, $22, $23, $24, $25,
                            $26, $27, $28, $29, $30, $31,
                            $32, $33, $34, TRUE, $35, $36, $37, $38
                        ) RETURNING *;
                    `, [
                        id_pedido,
                        pago.id_cliente,
                        pedido.id_ubicacion,
                        cliDividido.tipo_documento || '6',
                        cliDividido.numero_documento || '',
                        cliDividido.razon_social_o_nombre || '',
                        cliDividido.direccion || '',
                        cliDividido.email || '',
                        tipoComp,
                        serieDividida,
                        correlativoDiv,
                        desgloseDiv.totales.monto_subtotal.toFixed(2),
                        desgloseDiv.totales.monto_gravada.toFixed(2),
                        desgloseDiv.totales.monto_exonerada.toFixed(2),
                        desgloseDiv.totales.monto_inafecta.toFixed(2),
                        desgloseDiv.totales.monto_igv.toFixed(2),
                        desgloseDiv.totales.monto_total.toFixed(2),
                        pago.forma_pago || 'CONTADO',
                        pago.forma_pago === 'CREDITO' ? (parseInt(pago.dias_credito, 10) || 7) : 0,
                        pago.forma_pago === 'CREDITO' ? '006' : '008',
                        respOseDiv.estado_sunat,
                        respOseDiv.codigo_hash,
                        respOseDiv.mensaje_cdr,
                        respOseDiv.cadena_qr,
                        letrasDiv,
                        respOseDiv.enlace_pdf,
                        respOseDiv.enlace_xml,
                        respOseDiv.enlace_cdr,
                        respOseDiv.xml_firmado || datosUblDiv.xmlFirmado,
                        respOseDiv.cdr_xml || datosUblDiv.cdrXml,
                        respOseDiv.cdr_zip_base64 || null,
                        JSON.stringify(respOseDiv.respuesta_ose_json || {}),
                        respOseDiv.modo_emision,
                        req.body.peso_total || pedido.peso_total || null,
                        montoPago,
                        porcPago,
                        descontarAhora,
                        JSON.stringify(itemDiv)
                    ]);
                    const compDivCreado = resC.rows[0];
                    if (debeEmitirGreParaComprobante(req.body, tipoComp)) {
                        const pesoProp = ((Number(req.body.peso_total || pedido.peso_total || 0)) * (porcPago / 100));
                        compDivCreado.guia_remision = await crearGreInterna(client, {
                            id_comprobante: compDivCreado.id_comprobante,
                            id_pedido,
                            cliente: cliDividido,
                            items,
                            peso_bruto_total: pesoProp > 0 ? pesoProp : undefined,
                            gre: req.body.gre || {},
                            configEmisor,
                            idUsuario: req.usuario?.id_usuario || null,
                            noLanzarSiFallaOse: true
                        });
                    }
                    comprobantesEmitidos.push(compDivCreado);
                }

                if (descontarAhora) {
                    const detalleDescuento = resDetalle.rows.length > 0 ? resDetalle.rows : items;
                    await descontarStockPedido(client, {
                        detalleRows: detalleDescuento,
                        idUbicacion: pedido.id_ubicacion,
                        idUsuario: req.usuario?.id_usuario || pedido.id_usuario,
                        motivo: `Venta Facturada (Pago Dividido): Pedido #${id_pedido}`
                    });
                }

                await client.query(
                    "UPDATE pedidos SET estado_pedido = 'FACTURADO', stock_descontado = (COALESCE(stock_descontado, false) OR $2) WHERE id_pedido = $1",
                    [id_pedido, descontarAhora]
                );
                await client.query('COMMIT');

                return res.status(201).json({
                    exito: true,
                    mensaje: `¡Pago dividido emitido con éxito! Se generaron ${comprobantesEmitidos.length} comprobantes para este pedido.`,
                    comprobantes: comprobantesEmitidos
                });
            }

            // Verificar que no tenga ya una factura o boleta vigente (no anulada)
            const resCompExistente = await client.query(`
                SELECT serie, correlativo
                FROM comprobantes
                WHERE id_pedido = $1
                  AND tipo_comprobante IN ('01', '03')
                  AND estado_sunat != 'ANULADO'
                LIMIT 1;
            `, [id_pedido]);

            if (resCompExistente.rows.length > 0) {
                const prev = resCompExistente.rows[0];
                await client.query('ROLLBACK');
                return res.status(400).json({
                    exito: false,
                    mensaje: `Este pedido ya tiene el comprobante ${prev.serie}-${String(prev.correlativo).padStart(8, '0')} emitido.`
                });
            }

            // Validar reglas tributarias de SUNAT (RUC 11 dígitos para Factura, DNI en Boletas >= S/ 700, etc.)
            const validacionSunat = validarReglasTributarias({
                tipo_comprobante,
                cliente: pedido,
                monto_total: pedido.monto_total,
                fecha_emision: new Date()
            });

            if (!validacionSunat.valido) {
                await client.query('ROLLBACK');
                return res.status(400).json({
                    exito: false,
                    mensaje: validacionSunat.mensaje
                });
            }

            // Nota: resDetalle e items ya fueron resueltos al inicio del pedido para cubrir tanto pago normal como dividido

            // Req 7 & 8: Tarjeta de crédito obligatoria en crédito, cuotas y peso
            const medioPagoFinal = esCredito ? '006' : (medio_pago_sunat || '008');
            const cantidadCuotasFinal = esCredito ? (parseInt(req.body.cantidad_cuotas, 10) || 1) : 1;
            const pesoTotalFinal = req.body.peso_total !== undefined && req.body.peso_total !== null && req.body.peso_total !== '' 
                ? parseFloat(req.body.peso_total) 
                : (pedido.peso_total || null);

            // Calcular desglose tributario exacto según Catálogo 07 de cada ítem
            const { itemsCalculados, totales } = calcularDesgloseTributario(items, configEmisor.igv_porcentaje);
            const montoEnLetras = numeroALetrasSoles(totales.monto_total);

            // Detracción SPOT (si aplica y supera S/ 700)
            const detInfo = calcularInfoDetraccion(tipo_comprobante, totales.monto_total, aplica_detraccion, codigo_detraccion);
            const aplicaDetFinal = detInfo.aplica;
            const porcentajeDetFinal = detInfo.porcentaje;
            const montoDetFinal = detInfo.monto;
            const tipoOperacionSunat = detInfo.tipoOperacionSunat;

            const serie = tipo_comprobante === '01' ? 'F001' : 'B001';

            const resSerie = await client.query(`
                SELECT ultimo_correlativo 
                FROM series_sunat 
                WHERE serie = $1 FOR UPDATE
            `, [serie]);

            let correlativo = 1;
            if (resSerie.rows.length === 0) {
                await client.query(`
                    INSERT INTO series_sunat (tipo_comprobante, serie, ultimo_correlativo)
                    VALUES ($1, $2, $3)
                `, [tipo_comprobante, serie, 1]);
            } else {
                correlativo = resSerie.rows[0].ultimo_correlativo + 1;
                await client.query(`
                    UPDATE series_sunat 
                    SET ultimo_correlativo = $1 
                    WHERE serie = $2
                `, [correlativo, serie]);
            }

            // Construir payload OSE/PSE (APIsPERU o NubeFact) y XML UBL 2.1 respaldo
            const datosUbl = generarXmlUbl21YDatosSunat({
                tipo_comprobante,
                serie,
                correlativo,
                configEmisor,
                cliente: pedido,
                itemsCalculados,
                totales,
                monto_en_letras: montoEnLetras,
                forma_pago: formaPagoFinal,
                fecha_vencimiento_cuota: fechaVencimientoFinal
            });

            const respuestaOse = await emitirComprobanteEnOse({
                tipo_comprobante,
                serie,
                correlativo,
                cliente: pedido,
                itemsCalculados,
                totales,
                forma_pago: formaPagoFinal,
                dias_credito: diasCreditoFinal,
                cantidad_cuotas: cantidadCuotasFinal,
                fecha_vencimiento_cuota: fechaVencimientoFinal,
                medio_pago_sunat,
                aplica_detraccion: aplicaDetFinal,
                codigo_detraccion: aplicaDetFinal ? detInfo.codigo : null,
                porcentaje_detraccion: porcentajeDetFinal,
                monto_detraccion: montoDetFinal,
                monto_en_letras: montoEnLetras,
                configEmisor,
                datosUbl
            });

            const queryComprobante = `
                INSERT INTO comprobantes (
                    id_pedido, id_cliente, id_ubicacion,
                    cliente_tipo_doc, cliente_numero_doc, cliente_nombre, cliente_direccion, cliente_email,
                    tipo_comprobante, serie, correlativo, 
                    monto_subtotal, monto_gravada, monto_exonerada, monto_inafecta,
                    monto_igv, monto_total, 
                    forma_pago, dias_credito, fecha_vencimiento_cuota,
                    medio_pago_sunat, tipo_operacion_sunat,
                    aplica_detraccion, codigo_detraccion, porcentaje_detraccion, monto_detraccion,
                    estado_sunat, codigo_hash, mensaje_cdr,
                    cadena_qr, monto_en_letras,
                    enlace_pdf, enlace_xml, enlace_cdr,
                    xml_firmado, cdr_xml, cdr_zip_base64, respuesta_ose_json, modo_emision,
                    peso_total, cantidad_cuotas, stock_descontado, items_json, estado_pago
                )
                VALUES (
                    $1, $2, $3,
                    $4, $5, $6, $7, $8,
                    $9, $10, $11,
                    $12, $13, $14, $15,
                    $16, $17,
                    $18, $19, $20,
                    $21, $22,
                    $23, $24, $25, $26,
                    $27, $28, $29,
                    $30, $31,
                    $32, $33, $34,
                    $35, $36, $37, $38, $39,
                    $40, $41, $42, $43, $44
                )
                RETURNING *;
            `;
            const resComprobante = await client.query(queryComprobante, [
                id_pedido,
                pedido.id_cliente,
                pedido.id_ubicacion,
                pedido.tipo_documento || '6',
                pedido.numero_documento || '',
                pedido.razon_social_o_nombre || '',
                pedido.direccion || '',
                pedido.email || '',
                tipo_comprobante,
                serie,
                correlativo,
                totales.monto_subtotal.toFixed(2),
                totales.monto_gravada.toFixed(2),
                totales.monto_exonerada.toFixed(2),
                totales.monto_inafecta.toFixed(2),
                totales.monto_igv.toFixed(2),
                totales.monto_total.toFixed(2),
                formaPagoFinal,
                diasCreditoFinal,
                fechaVencimientoFinal,
                medioPagoFinal,
                tipoOperacionSunat,
                aplicaDetFinal,
                aplicaDetFinal ? detInfo.codigo : null,
                porcentajeDetFinal,
                montoDetFinal,
                respuestaOse.estado_sunat,
                respuestaOse.codigo_hash,
                respuestaOse.mensaje_cdr,
                respuestaOse.cadena_qr,
                montoEnLetras,
                respuestaOse.enlace_pdf,
                respuestaOse.enlace_xml,
                respuestaOse.enlace_cdr,
                respuestaOse.xml_firmado || datosUbl.xmlFirmado,
                respuestaOse.cdr_xml || datosUbl.cdrXml,
                respuestaOse.cdr_zip_base64 || null,
                JSON.stringify(respuestaOse.respuesta_ose_json || {}),
                respuestaOse.modo_emision,
                pesoTotalFinal,
                cantidadCuotasFinal,
                descontarAhora,
                JSON.stringify(items),
                formaPagoFinal === 'CREDITO' ? 'PENDIENTE' : 'PAGADO'
            ]);

            const compCreado = resComprobante.rows[0];

            // Si no vino enlace externo de XML/CDR, guardar las rutas internas de descarga UBL 2.1 y CDR
            if (!compCreado.enlace_xml || !compCreado.enlace_cdr) {
                const updEnlaces = await client.query(`
                    UPDATE comprobantes
                    SET enlace_xml = COALESCE(enlace_xml, $1),
                        enlace_cdr = COALESCE(enlace_cdr, $2)
                    WHERE id_comprobante = $3
                    RETURNING *;
                `, [
                    `/api/facturacion/${compCreado.id_comprobante}/xml`,
                    `/api/facturacion/${compCreado.id_comprobante}/cdr`,
                    compCreado.id_comprobante
                ]);
                Object.assign(compCreado, updEnlaces.rows[0]);
            }

            // Descontar stock físico SOLO si el usuario eligió "Sí" en ¿Decrece stock? y no había sido descontado antes
            if (descontarAhora) {
                const detalleDescuento = resDetalle.rows.length > 0 ? resDetalle.rows : items;
                await descontarStockPedido(client, {
                    detalleRows: detalleDescuento,
                    idUbicacion: pedido.id_ubicacion,
                    idUsuario: req.usuario?.id_usuario || pedido.id_usuario,
                    motivo: `Venta Facturada: ${serie}-${correlativo} (Pedido #${id_pedido})`
                });
            }

            // Si el pedido ya estaba DESPACHADO conserva DESPACHADO; si estaba PENDIENTE o LISTO_DESPACHO pasa a FACTURADO
            const nuevoEstadoPedido = pedido.estado_pedido === 'DESPACHADO' ? 'DESPACHADO' : 'FACTURADO';
            await client.query(`
                UPDATE pedidos 
                SET estado_pedido = $1,
                    stock_descontado = (COALESCE(stock_descontado, false) OR $2)
                WHERE id_pedido = $3;
            `, [nuevoEstadoPedido, descontarAhora, id_pedido]);

            let guiaRemisionCreada = null;
            if (debeEmitirGreParaComprobante(req.body, tipo_comprobante)) {
                guiaRemisionCreada = await crearGreInterna(client, {
                    id_comprobante: compCreado.id_comprobante,
                    id_pedido,
                    cliente: pedido,
                    items,
                    peso_bruto_total: req.body.peso_total || pedido.peso_total || null,
                    gre: req.body.gre || {},
                    configEmisor,
                    idUsuario: req.usuario?.id_usuario || null,
                    noLanzarSiFallaOse: true
                });
            }

            await registrarAuditoria(
                client,
                req.usuario?.id_usuario || null,
                'EMITIR_COMPROBANTE',
                'comprobantes',
                compCreado.id_comprobante,
                null,
                {
                    id_comprobante: compCreado.id_comprobante,
                    serie: compCreado.serie,
                    correlativo: compCreado.correlativo,
                    monto_total: compCreado.monto_total,
                    codigo_hash: compCreado.codigo_hash,
                    modo_emision: compCreado.modo_emision
                }
            );

            await client.query('COMMIT');

            const greObservada = guiaRemisionCreada?.estado_sunat === 'OBSERVADO';
            res.status(201).json({
                exito: true,
                gre_observada: greObservada,
                mensaje: guiaRemisionCreada
                    ? (greObservada
                        ? `Factura ${serie}-${String(correlativo).padStart(8, '0')} emitida, pero la GRE ${guiaRemisionCreada.serie}-${String(guiaRemisionCreada.correlativo).padStart(8, '0')} quedó OBSERVADA: ${guiaRemisionCreada.mensaje_cdr}`
                        : `¡Factura ${serie}-${String(correlativo).padStart(8, '0')} y GRE ${guiaRemisionCreada.serie}-${String(guiaRemisionCreada.correlativo).padStart(8, '0')} emitidas con éxito!`)
                    : `¡Comprobante ${serie}-${String(correlativo).padStart(8, '0')} emitido y aceptado por SUNAT!`,
                comprobante: compCreado,
                guia_remision: guiaRemisionCreada
            });

        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error al emitir factura:', error);
            res.status(500).json({
                exito: false,
                mensaje: error.message || 'No se pudo emitir el comprobante.',
                error: error.message
            });
        } finally {
            client.release();
        }
    },

    anularComprobante: async (req, res) => {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const { id_comprobante, motivo, codigo_motivo_nc = '01' } = req.body;

            if (!id_comprobante || !motivo || !String(motivo).trim()) {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Por favor escribe el motivo por el cual deseas anular este comprobante.' });
            }

            const resComp = await client.query("SELECT * FROM comprobantes WHERE id_comprobante = $1 FOR UPDATE", [id_comprobante]);
            if (resComp.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ exito: false, mensaje: 'Comprobante no encontrado.' });
            }
            const compOriginal = resComp.rows[0];

            if (compOriginal.estado_sunat === 'ANULADO') {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Este comprobante ya fue anulado anteriormente.' });
            }
            if (compOriginal.tipo_comprobante === '07') {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Una Nota de Crédito de anulación no puede volver a anularse.' });
            }

            const configEmisor = await obtenerConfigEmisor(client);
            const motivoCat09 = CATALOGOS_SUNAT.motivos_nota_credito.find(m => m.codigo === codigo_motivo_nc)
                || CATALOGOS_SUNAT.motivos_nota_credito[0];

            // Obtener cliente e ítems del comprobante original para armar la Nota de Crédito UBL 2.1 y NubeFact v1
            let clienteDatos = {
                tipo_documento: compOriginal.tipo_comprobante === '01' ? '6' : '1',
                numero_documento: '20000000001',
                razon_social_o_nombre: 'CLIENTE GENERAL',
                direccion: '',
                email: ''
            };
            let itemsOriginales = [];

            if (compOriginal.id_pedido && !compOriginal.es_pago_dividido) {
                const resPedCli = await client.query(`
                    SELECT c.tipo_documento, c.numero_documento, c.razon_social_o_nombre, c.direccion, c.email
                    FROM pedidos p
                    JOIN clientes c ON p.id_cliente = c.id_cliente
                    WHERE p.id_pedido = $1
                `, [compOriginal.id_pedido]);
                if (resPedCli.rows.length > 0) {
                    clienteDatos = resPedCli.rows[0];
                }

                if (Array.isArray(compOriginal.items_json) && compOriginal.items_json.length > 0) {
                    itemsOriginales = compOriginal.items_json;
                } else {
                    const resDet = await client.query(`
                        SELECT 
                            dp.id_producto, pr.sku, pr.nombre AS descripcion,
                            COALESCE(pr.unidad_medida, 'Unidad') AS unidad_medida,
                            COALESCE(um.codigo, 'NIU') AS codigo_unidad_sunat,
                            COALESCE(pr.tipo_afectacion_igv, '10') AS tipo_afectacion_igv,
                            dp.cantidad, dp.precio_unitario, dp.subtotal
                        FROM detalle_pedidos dp
                        JOIN productos pr ON dp.id_producto = pr.id_producto
                        LEFT JOIN unidades_medida um ON pr.id_unidad = um.id_unidad
                        WHERE dp.id_pedido = $1
                    `, [compOriginal.id_pedido]);
                    itemsOriginales = resDet.rows;
                }
            } else {
                if (compOriginal.id_cliente) {
                    const resCliDirecto = await client.query(
                        'SELECT tipo_documento, numero_documento, razon_social_o_nombre, direccion, email FROM clientes WHERE id_cliente = $1',
                        [compOriginal.id_cliente]
                    );
                    if (resCliDirecto.rows.length > 0) {
                        clienteDatos = resCliDirecto.rows[0];
                    }
                }
                if ((!compOriginal.id_cliente || !clienteDatos?.numero_documento) && (compOriginal.cliente_numero_doc || compOriginal.cliente_nombre)) {
                    clienteDatos = {
                        tipo_documento: compOriginal.cliente_tipo_doc || (compOriginal.tipo_comprobante === '01' ? '6' : '1'),
                        numero_documento: compOriginal.cliente_numero_doc || '-',
                        razon_social_o_nombre: compOriginal.cliente_nombre || 'CLIENTE GENERAL',
                        direccion: compOriginal.cliente_direccion || '',
                        email: compOriginal.cliente_email || ''
                    };
                }
                if (Array.isArray(compOriginal.items_json) && compOriginal.items_json.length > 0) {
                    itemsOriginales = compOriginal.items_json;
                }
            }

            if (itemsOriginales.length === 0) {
                itemsOriginales = [{
                    id_producto: 0,
                    sku: 'ANUL-01',
                    descripcion: `Anulación de ${compOriginal.serie}-${String(compOriginal.correlativo).padStart(8, '0')}`,
                    codigo_unidad_sunat: 'NIU',
                    tipo_afectacion_igv: '10',
                    cantidad: 1,
                    precio_unitario: Number(compOriginal.monto_total),
                    subtotal: Number(compOriginal.monto_total)
                }];
            }

            const { itemsCalculados, totales } = calcularDesgloseTributario(itemsOriginales, configEmisor.igv_porcentaje);
            const montoEnLetrasNC = numeroALetrasSoles(totales.monto_total);

            const serieNC = compOriginal.tipo_comprobante === '01' ? 'FC01' : 'BC01';
            const resSerie = await client.query(`
                SELECT ultimo_correlativo 
                FROM series_sunat 
                WHERE serie = $1 FOR UPDATE
            `, [serieNC]);

            let correlativoNC = 1;
            if (resSerie.rows.length === 0) {
                await client.query(`
                    INSERT INTO series_sunat (tipo_comprobante, serie, ultimo_correlativo)
                    VALUES ($1, $2, $3)
                `, ['07', serieNC, 1]);
            } else {
                correlativoNC = resSerie.rows[0].ultimo_correlativo + 1;
                await client.query(`
                    UPDATE series_sunat 
                    SET ultimo_correlativo = $1 
                    WHERE serie = $2
                `, [correlativoNC, serieNC]);
            }

            const descripcionMotivoFinal = `${motivoCat09.nombre}: ${String(motivo).trim()}`;

            const datosUblNC = generarXmlUbl21YDatosSunat({
                tipo_comprobante: '07',
                serie: serieNC,
                correlativo: correlativoNC,
                configEmisor,
                cliente: clienteDatos,
                itemsCalculados,
                totales,
                monto_en_letras: montoEnLetrasNC,
                comprobante_referencia: compOriginal,
                codigo_motivo_nc: motivoCat09.codigo,
                descripcion_motivo_nc: descripcionMotivoFinal
            });

            const respuestaOseNC = await emitirComprobanteEnOse({
                tipo_comprobante: '07',
                serie: serieNC,
                correlativo: correlativoNC,
                cliente: clienteDatos,
                itemsCalculados,
                totales,
                comprobante_referencia: compOriginal,
                codigo_motivo_nc: motivoCat09.codigo,
                descripcion_motivo_nc: descripcionMotivoFinal,
                monto_en_letras: montoEnLetrasNC,
                configEmisor,
                datosUbl: datosUblNC
            });

            const resNC = await client.query(`
                INSERT INTO comprobantes (
                    id_pedido, id_cliente, id_ubicacion,
                    cliente_tipo_doc, cliente_numero_doc, cliente_nombre, cliente_direccion, cliente_email,
                    tipo_comprobante, serie, correlativo,
                    monto_subtotal, monto_gravada, monto_exonerada, monto_inafecta,
                    monto_igv, monto_total,
                    id_comprobante_referencia, codigo_motivo_nc, descripcion_motivo_nc,
                    estado_sunat, codigo_hash, mensaje_cdr,
                    cadena_qr, monto_en_letras,
                    enlace_pdf, enlace_xml, enlace_cdr,
                    xml_firmado, cdr_xml, cdr_zip_base64, respuesta_ose_json, modo_emision
                )
                VALUES (
                    $1, $2, $3,
                    $4, $5, $6, $7, $8,
                    '07', $9, $10,
                    $11, $12, $13, $14,
                    $15, $16,
                    $17, $18, $19,
                    $20, $21, $22,
                    $23, $24,
                    $25, $26, $27,
                    $28, $29, $30, $31, $32
                )
                RETURNING *;
            `, [
                compOriginal.id_pedido,
                compOriginal.id_cliente || null,
                compOriginal.id_ubicacion || null,
                clienteDatos.tipo_documento || '6',
                clienteDatos.numero_documento || '-',
                clienteDatos.razon_social_o_nombre || 'CLIENTE GENERAL',
                clienteDatos.direccion || '',
                clienteDatos.email || '',
                serieNC,
                correlativoNC,
                totales.monto_subtotal.toFixed(2),
                totales.monto_gravada.toFixed(2),
                totales.monto_exonerada.toFixed(2),
                totales.monto_inafecta.toFixed(2),
                totales.monto_igv.toFixed(2),
                totales.monto_total.toFixed(2),
                compOriginal.id_comprobante,
                motivoCat09.codigo,
                descripcionMotivoFinal,
                respuestaOseNC.estado_sunat || 'ACEPTADO',
                respuestaOseNC.codigo_hash,
                respuestaOseNC.mensaje_cdr,
                respuestaOseNC.cadena_qr,
                montoEnLetrasNC,
                respuestaOseNC.enlace_pdf,
                respuestaOseNC.enlace_xml,
                respuestaOseNC.enlace_cdr,
                respuestaOseNC.xml_firmado || datosUblNC.xmlFirmado,
                respuestaOseNC.cdr_xml || datosUblNC.cdrXml,
                respuestaOseNC.cdr_zip_base64 || null,
                JSON.stringify(respuestaOseNC.respuesta_ose_json || {}),
                respuestaOseNC.modo_emision
            ]);

            const ncCreada = resNC.rows[0];
            if (!ncCreada.enlace_xml || !ncCreada.enlace_cdr) {
                const updNC = await client.query(`
                    UPDATE comprobantes
                    SET enlace_xml = COALESCE(enlace_xml, $1),
                        enlace_cdr = COALESCE(enlace_cdr, $2)
                    WHERE id_comprobante = $3
                    RETURNING *;
                `, [
                    `/api/facturacion/${ncCreada.id_comprobante}/xml`,
                    `/api/facturacion/${ncCreada.id_comprobante}/cdr`,
                    ncCreada.id_comprobante
                ]);
                Object.assign(ncCreada, updNC.rows[0]);
            }

            await client.query(`
                UPDATE comprobantes 
                SET estado_sunat = 'ANULADO' 
                WHERE id_comprobante = $1
            `, [id_comprobante]);

            let seDevolvioStock = false;
            // Devolver el stock físico descontado al inventario y dejar registro de entrada en movimientos
            if (compOriginal.id_pedido) {
                let debeProcesarPedido = true;
                if (compOriginal.es_pago_dividido) {
                    const resOtrosActivos = await client.query(`
                        SELECT COUNT(*)::int AS activos
                        FROM comprobantes
                        WHERE id_pedido = $1
                          AND id_comprobante <> $2
                          AND tipo_comprobante IN ('01', '03')
                          AND estado_sunat <> 'ANULADO'
                    `, [compOriginal.id_pedido, compOriginal.id_comprobante]);
                    debeProcesarPedido = (resOtrosActivos.rows[0]?.activos || 0) === 0;
                }

                if (debeProcesarPedido) {
                    const resPedido = await client.query(
                        'SELECT id_pedido, id_ubicacion, COALESCE(stock_descontado, true) AS stock_descontado FROM pedidos WHERE id_pedido = $1 FOR UPDATE',
                        [compOriginal.id_pedido]
                    );

                    if (resPedido.rows.length > 0) {
                        const ped = resPedido.rows[0];
                        if (ped.stock_descontado && motivoCat09.devuelve_stock) {
                            const resItems = await client.query(
                                'SELECT id_producto, cantidad FROM detalle_pedidos WHERE id_pedido = $1',
                                [ped.id_pedido]
                            );
                            for (const item of resItems.rows) {
                                await client.query(`
                                    UPDATE inventario
                                    SET cantidad_fisica = cantidad_fisica + $1,
                                        ultima_actualizacion = CURRENT_TIMESTAMP
                                    WHERE id_producto = $2 AND id_ubicacion = $3;
                                `, [item.cantidad, item.id_producto, ped.id_ubicacion]);

                                await client.query(`
                                    INSERT INTO movimientos_kardex (id_producto, id_ubicacion, id_usuario, tipo_movimiento, cantidad, motivo)
                                    VALUES ($1, $2, $3, 'INGRESO', $4, $5);
                                `, [
                                    item.id_producto,
                                    ped.id_ubicacion,
                                    req.usuario?.id_usuario || null,
                                    item.cantidad,
                                    `Devolución de stock por Nota de Crédito ${serieNC}-${correlativoNC} (Anula ${compOriginal.serie}-${compOriginal.correlativo})`
                                ]);
                            }
                            seDevolvioStock = true;
                        }

                        await client.query(`
                            UPDATE pedidos 
                            SET estado_pedido = 'CANCELADO',
                                stock_descontado = CASE WHEN $2 THEN false ELSE stock_descontado END
                            WHERE id_pedido = $1
                        `, [ped.id_pedido, seDevolvioStock]);
                    }
                }
            } else if (
                compOriginal.stock_descontado === true
                && Array.isArray(compOriginal.items_json)
                && motivoCat09.devuelve_stock
            ) {
                const idUbicDev = compOriginal.id_ubicacion || req.usuario?.id_ubicacion || null;
                if (idUbicDev) {
                    for (const item of compOriginal.items_json) {
                        const cantDev = Number(item.cantidad) || 0;
                        if (item.id_producto && cantDev > 0) {
                            await client.query(`
                                UPDATE inventario
                                SET cantidad_fisica = cantidad_fisica + $1,
                                    ultima_actualizacion = CURRENT_TIMESTAMP
                                WHERE id_producto = $2 AND id_ubicacion = $3;
                            `, [cantDev, item.id_producto, idUbicDev]);

                            await client.query(`
                                INSERT INTO movimientos_kardex (id_producto, id_ubicacion, id_usuario, tipo_movimiento, cantidad, motivo)
                                VALUES ($1, $2, $3, 'INGRESO', $4, $5);
                            `, [
                                item.id_producto,
                                idUbicDev,
                                req.usuario?.id_usuario || null,
                                cantDev,
                                `Devolución de stock por Nota de Crédito ${serieNC}-${correlativoNC} (Anula venta manual ${compOriginal.serie}-${compOriginal.correlativo})`
                            ]);
                            seDevolvioStock = true;
                        }
                    }
                }
            }

            await registrarAuditoria(client, req.usuario?.id_usuario || null, 'ANULAR_COMPROBANTE', 'comprobantes', id_comprobante, { id_comprobante, estado_sunat: compOriginal.estado_sunat }, { id_comprobante, estado_sunat: 'ANULADO', motivo: descripcionMotivoFinal });
            await registrarAuditoria(client, req.usuario?.id_usuario || null, 'EMITIR_NOTA_CREDITO', 'comprobantes', ncCreada.id_comprobante, null, { id_comprobante: ncCreada.id_comprobante, serie: ncCreada.serie, correlativo: ncCreada.correlativo });

            await client.query('COMMIT');

            res.status(201).json({
                exito: true,
                mensaje: seDevolvioStock
                    ? `¡Comprobante anulado con Nota de Crédito ${serieNC}-${String(correlativoNC).padStart(8, '0')} y stock devuelto al inventario!`
                    : `¡Comprobante anulado con Nota de Crédito ${serieNC}-${String(correlativoNC).padStart(8, '0')}!`,
                nota_credito: ncCreada
            });
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error al anular comprobante:', error);
            res.status(500).json({ exito: false, mensaje: 'Error al anular comprobante', error: error.message });
        } finally {
            client.release();
        }
    },

    listarComprobantes: async (req, res) => {
        try {
            const params = [];
            const conds = [];

            agregarFiltrosComprobanteSQL(req.usuario, { params, conds });

            const { fecha_inicio, fecha_fin, todo } = req.query;
            if (fecha_inicio || fecha_fin) {
                const rango = await resolverRangoFechasLima({ fecha_inicio, fecha_fin, todo }, { defaultTodo: true });
                if (rango.error) {
                    return res.status(400).json({ exito: false, mensaje: rango.error });
                }
                if (!rango.incluirTodo) {
                    if (rango.inicioParam) {
                        params.push(rango.inicioParam);
                        conds.push(`((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date >= $${params.length}::date`);
                    }
                    if (rango.finParam) {
                        params.push(rango.finParam);
                        conds.push(`((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date <= $${params.length}::date`);
                    }
                }
            }

            const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';

            const query = `
                SELECT 
                    c.id_comprobante, c.id_pedido, c.id_cliente, c.id_ubicacion,
                    c.tipo_comprobante, c.serie, c.correlativo,
                    c.monto_subtotal, c.monto_gravada, c.monto_exonerada, c.monto_inafecta,
                    c.monto_igv, c.monto_total,
                    c.forma_pago, c.dias_credito, c.fecha_vencimiento_cuota,
                    TO_CHAR(c.fecha_vencimiento_cuota, 'YYYY-MM-DD') AS fecha_vencimiento_iso,
                    TO_CHAR(((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima'), 'YYYY-MM-DD') AS fecha_emision_lima,
                    TO_CHAR(((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima'), 'DD/MM/YYYY HH24:MI') AS fecha_emision_lima_texto,
                    c.estado_pago, c.fecha_pago,
                    CASE
                        WHEN c.forma_pago = 'CREDITO'
                             AND COALESCE(c.estado_pago, 'PENDIENTE') = 'PENDIENTE'
                             AND COALESCE(c.estado_sunat, '') != 'ANULADO'
                             AND c.tipo_comprobante IN ('01', '03')
                             AND c.fecha_vencimiento_cuota IS NOT NULL
                             AND c.fecha_vencimiento_cuota < (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date
                        THEN TRUE
                        ELSE FALSE
                    END AS esta_vencida,
                    CASE
                        WHEN c.fecha_vencimiento_cuota IS NOT NULL
                        THEN ((CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date - c.fecha_vencimiento_cuota)::int
                        ELSE 0
                    END AS dias_vencido,
                    c.medio_pago_sunat, c.tipo_operacion_sunat,
                    c.aplica_detraccion, c.codigo_detraccion, c.porcentaje_detraccion, c.monto_detraccion,
                    c.id_comprobante_referencia, c.codigo_motivo_nc, c.descripcion_motivo_nc,
                    c.estado_sunat, c.codigo_hash, c.mensaje_cdr, c.cadena_qr, c.monto_en_letras,
                    c.enlace_pdf, c.enlace_xml, c.enlace_cdr, c.modo_emision, c.fecha_emision,
                    c.peso_total, c.cantidad_cuotas, c.origen_facturacion,
                    c.es_pago_dividido, c.monto_dividido, c.porcentaje_dividido,
                    COALESCE(c.id_ubicacion, p.id_ubicacion) AS id_ubicacion_final, 
                    COALESCE(u.nombre, u_comp.nombre, 'Sede Principal') AS nombre_ubicacion, 
                    COALESCE(c.cliente_nombre, cl_comp.razon_social_o_nombre, cl.razon_social_o_nombre, 'Cliente General') AS nombre_cliente,
                    COALESCE(c.cliente_numero_doc, cl_comp.numero_documento, cl.numero_documento, '-') AS documento_cliente,
                    COALESCE(c.cliente_tipo_doc, cl_comp.tipo_documento, cl.tipo_documento, '6') AS tipo_documento_cliente,
                    COALESCE(c.cliente_direccion, cl_comp.direccion, cl.direccion, '') AS direccion_cliente,
                    ref.serie AS ref_serie,
                    ref.correlativo AS ref_correlativo,
                    nc_anul.id_comprobante AS nc_anulacion_id,
                    nc_anul.serie AS nc_anulacion_serie,
                    nc_anul.correlativo AS nc_anulacion_correlativo,
                    gre_vin.id_gre AS gre_id,
                    gre_vin.serie AS gre_serie,
                    gre_vin.correlativo AS gre_correlativo,
                    gre_vin.estado_sunat AS gre_estado_sunat
                FROM comprobantes c
                LEFT JOIN pedidos p ON c.id_pedido = p.id_pedido
                LEFT JOIN ubicaciones u ON p.id_ubicacion = u.id_ubicacion
                LEFT JOIN ubicaciones u_comp ON c.id_ubicacion = u_comp.id_ubicacion
                LEFT JOIN clientes cl ON p.id_cliente = cl.id_cliente
                LEFT JOIN clientes cl_comp ON c.id_cliente = cl_comp.id_cliente
                LEFT JOIN comprobantes ref ON c.id_comprobante_referencia = ref.id_comprobante
                LEFT JOIN LATERAL (
                    SELECT nc.id_comprobante, nc.serie, nc.correlativo
                    FROM comprobantes nc
                    WHERE nc.id_comprobante_referencia = c.id_comprobante
                      AND nc.tipo_comprobante = '07'
                    ORDER BY nc.id_comprobante DESC
                    LIMIT 1
                ) nc_anul ON TRUE
                LEFT JOIN LATERAL (
                    SELECT g.id_gre, g.serie, g.correlativo, g.estado_sunat
                    FROM guias_remision g
                    WHERE g.id_comprobante = c.id_comprobante
                    ORDER BY g.id_gre DESC
                    LIMIT 1
                ) gre_vin ON TRUE
                ${whereClause}
                ORDER BY c.id_comprobante DESC;
            `;
            const { rows } = await pool.query(query, params);
            res.json({ exito: true, comprobantes: rows });
        } catch (error) {
            console.error('Error al listar comprobantes:', error);
            res.status(500).json({ exito: false, mensaje: 'Error al listar comprobantes', error: error.message });
        }
    },

    obtenerDetalleComprobante: async (req, res) => {
        try {
            const { id } = req.params;
            const [resComp, configEmisor] = await Promise.all([
                pool.query(`
                    SELECT 
                        c.*,
                        TO_CHAR(c.fecha_vencimiento_cuota, 'YYYY-MM-DD') AS fecha_vencimiento_iso,
                        TO_CHAR(((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima'), 'YYYY-MM-DD') AS fecha_emision_lima,
                        TO_CHAR(((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima'), 'DD/MM/YYYY HH24:MI') AS fecha_emision_lima_texto,
                        COALESCE(c.id_ubicacion, p.id_ubicacion) AS id_ubicacion,
                        p.solicitado_por,
                        p.etiquetado,
                        p.sellado_vacio,
                        COALESCE(u.nombre, u_comp.nombre, 'Sede Principal') AS nombre_ubicacion,
                        COALESCE(u.direccion_completa, u_comp.direccion_completa, '') AS direccion_ubicacion,
                        COALESCE(u.telefono_contacto, u_comp.telefono_contacto, '') AS telefono_ubicacion,
                        COALESCE(c.cliente_tipo_doc, cl_comp.tipo_documento, cl.tipo_documento, '6') AS cliente_tipo_doc,
                        COALESCE(c.cliente_numero_doc, cl_comp.numero_documento, cl.numero_documento, '-') AS cliente_documento,
                        COALESCE(c.cliente_nombre, cl_comp.razon_social_o_nombre, cl.razon_social_o_nombre, 'CLIENTE GENERAL') AS nombre_cliente,
                        COALESCE(cl_comp.nombre_comercial, cl.nombre_comercial, c.cliente_nombre) AS cliente_comercial,
                        COALESCE(c.cliente_direccion, cl_comp.direccion, cl.direccion, '') AS cliente_direccion,
                        COALESCE(c.cliente_email, cl_comp.email, cl.email, '') AS cliente_email,
                        ref.tipo_comprobante AS ref_tipo_comprobante,
                        ref.serie AS ref_serie,
                        ref.correlativo AS ref_correlativo,
                        ref.fecha_emision AS ref_fecha_emision
                    FROM comprobantes c
                    LEFT JOIN pedidos p ON c.id_pedido = p.id_pedido
                    LEFT JOIN ubicaciones u ON p.id_ubicacion = u.id_ubicacion
                    LEFT JOIN ubicaciones u_comp ON c.id_ubicacion = u_comp.id_ubicacion
                    LEFT JOIN clientes cl ON p.id_cliente = cl.id_cliente
                    LEFT JOIN clientes cl_comp ON c.id_cliente = cl_comp.id_cliente
                    LEFT JOIN comprobantes ref ON c.id_comprobante_referencia = ref.id_comprobante
                    WHERE c.id_comprobante = $1;
                `, [id]),
                obtenerConfigEmisor(pool)
            ]);

            if (resComp.rows.length === 0) {
                return res.status(404).json({ exito: false, mensaje: 'Comprobante no encontrado.' });
            }

            const comprobante = resComp.rows[0];
            if (!usuarioPuedeVerComprobanteRow(req.usuario, comprobante)) {
                return res.status(403).json({
                    exito: false,
                    mensaje: 'No tienes permiso para ver este comprobante.'
                });
            }
            if (!comprobante.monto_en_letras) {
                comprobante.monto_en_letras = numeroALetrasSoles(comprobante.monto_total);
            }
            if (!comprobante.cadena_qr) {
                const fechaIso = new Date(comprobante.fecha_emision || Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
                comprobante.cadena_qr = `${configEmisor.ruc_emisor}|${comprobante.tipo_comprobante}|${comprobante.serie}|${String(comprobante.correlativo).padStart(8, '0')}|${Number(comprobante.monto_igv || 0).toFixed(2)}|${Number(comprobante.monto_total || 0).toFixed(2)}|${fechaIso}|${comprobante.cliente_tipo_doc || '6'}|${comprobante.cliente_documento || '-'}|${comprobante.codigo_hash || ''}|`;
            }

            let items = [];
            if (comprobante.items_json && Array.isArray(comprobante.items_json) && comprobante.items_json.length > 0) {
                items = comprobante.items_json;
            } else if (comprobante.id_pedido) {
                const resItems = await pool.query(`
                    SELECT 
                        dp.id_producto,
                        pr.sku,
                        pr.nombre AS descripcion,
                        COALESCE(pr.unidad_medida, 'Unidad') AS unidad_medida,
                        COALESCE(um.codigo, 'NIU') AS codigo_unidad_sunat,
                        COALESCE(pr.tipo_afectacion_igv, '10') AS tipo_afectacion_igv,
                        dp.cantidad,
                        dp.precio_unitario,
                        dp.subtotal
                    FROM detalle_pedidos dp
                    JOIN productos pr ON dp.id_producto = pr.id_producto
                    LEFT JOIN unidades_medida um ON pr.id_unidad = um.id_unidad
                    WHERE dp.id_pedido = $1
                    ORDER BY dp.id_detalle ASC;
                `, [comprobante.id_pedido]);
                items = resItems.rows;
            }

            res.status(200).json({
                exito: true,
                comprobante,
                emisor: configEmisor,
                items
            });
        } catch (error) {
            console.error('Error al obtener detalle de comprobante:', error);
            res.status(500).json({ exito: false, mensaje: 'No se pudo cargar el detalle del comprobante.' });
        }
    },

    descargarXmlComprobante: async (req, res) => {
        return descargarArchivoSunatComprobante(req, res, 'xml');
    },

    descargarCdrComprobante: async (req, res) => {
        return descargarArchivoSunatComprobante(req, res, 'cdr');
    },

    descargarXmlGre: async (req, res) => {
        return descargarArchivoSunatGre(req, res, 'xml');
    },

    descargarCdrGre: async (req, res) => {
        return descargarArchivoSunatGre(req, res, 'cdr');
    },

    obtenerGraficosFacturacion: async (req, res) => {
        try {
            const polGraf = obtenerPoliticaFacturacionUsuario(req.usuario);
            if (polGraf.soloCliente) {
                return res.status(403).json({
                    exito: false,
                    mensaje: 'Los gráficos de facturación no están disponibles para usuarios cliente.'
                });
            }
            const anioActual = new Date().getFullYear();
            const filterParams = [];
            const filterConds = [
                `c.estado_sunat != 'ANULADO'`,
                `c.tipo_comprobante IN ('01', '03')`
            ];
            agregarFiltrosComprobanteSQL(req.usuario, { params: filterParams, conds: filterConds });
            const baseWhere = filterConds.join(' AND ');
            const joinsBase = `
                FROM comprobantes c
                LEFT JOIN pedidos p ON c.id_pedido = p.id_pedido
                LEFT JOIN clientes cl ON p.id_cliente = cl.id_cliente
                LEFT JOIN clientes cl_comp ON c.id_cliente = cl_comp.id_cliente
            `;

            const [querySemanaActual, queryMesActual, queryTrimestres, queryAnios] = await Promise.all([
                pool.query(`
                    SELECT 
                        EXTRACT(ISODOW FROM (c.fecha_emision AT TIME ZONE 'America/Lima'))::int AS dia_iso,
                        to_char(c.fecha_emision AT TIME ZONE 'America/Lima', 'YYYY-MM-DD') AS fecha_str,
                        COALESCE(SUM(c.monto_total), 0) AS total,
                        COUNT(c.id_comprobante)::int AS cantidad
                    ${joinsBase}
                    WHERE ${baseWhere}
                      AND (c.fecha_emision AT TIME ZONE 'America/Lima') >= date_trunc('week', (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima'))
                      AND (c.fecha_emision AT TIME ZONE 'America/Lima') < date_trunc('week', (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')) + INTERVAL '7 days'
                    GROUP BY dia_iso, fecha_str;
                `, filterParams),
                pool.query(`
                    SELECT 
                        CASE 
                            WHEN EXTRACT(DAY FROM (c.fecha_emision AT TIME ZONE 'America/Lima')) BETWEEN 1 AND 7 THEN 1
                            WHEN EXTRACT(DAY FROM (c.fecha_emision AT TIME ZONE 'America/Lima')) BETWEEN 8 AND 14 THEN 2
                            WHEN EXTRACT(DAY FROM (c.fecha_emision AT TIME ZONE 'America/Lima')) BETWEEN 15 AND 21 THEN 3
                            WHEN EXTRACT(DAY FROM (c.fecha_emision AT TIME ZONE 'America/Lima')) BETWEEN 22 AND 28 THEN 4
                            ELSE 5
                        END AS num_semana,
                        COALESCE(SUM(c.monto_total), 0) AS total,
                        COUNT(c.id_comprobante)::int AS cantidad
                    ${joinsBase}
                    WHERE ${baseWhere}
                      AND (c.fecha_emision AT TIME ZONE 'America/Lima') >= date_trunc('month', (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima'))
                      AND (c.fecha_emision AT TIME ZONE 'America/Lima') < date_trunc('month', (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')) + INTERVAL '1 month'
                    GROUP BY num_semana
                    ORDER BY num_semana ASC;
                `, filterParams),
                pool.query(`
                    SELECT 
                        EXTRACT(QUARTER FROM (c.fecha_emision AT TIME ZONE 'America/Lima'))::int AS q_num,
                        EXTRACT(YEAR FROM (c.fecha_emision AT TIME ZONE 'America/Lima'))::int AS anio,
                        COALESCE(SUM(c.monto_total), 0) AS total,
                        COUNT(c.id_comprobante)::int AS cantidad
                    ${joinsBase}
                    WHERE ${baseWhere}
                    GROUP BY q_num, anio
                    ORDER BY anio ASC, q_num ASC;
                `, filterParams),
                pool.query(`
                    SELECT 
                        EXTRACT(YEAR FROM (c.fecha_emision AT TIME ZONE 'America/Lima'))::int AS anio,
                        COALESCE(SUM(c.monto_total), 0) AS total,
                        COUNT(c.id_comprobante)::int AS cantidad
                    ${joinsBase}
                    WHERE ${baseWhere}
                    GROUP BY anio
                    ORDER BY anio ASC;
                `, filterParams)
            ]);

            const hoy = new Date();
            const diaSemanaHoy = hoy.getDay() === 0 ? 7 : hoy.getDay();
            const lunesSemana = new Date(hoy);
            lunesSemana.setDate(hoy.getDate() - diaSemanaHoy + 1);

            const nombresDias = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
            const semanal = nombresDias.map((nombreDia, idx) => {
                const diaIso = idx + 1;
                const d = new Date(lunesSemana);
                d.setDate(lunesSemana.getDate() + idx);
                const diaNum = String(d.getDate()).padStart(2, '0');
                const mesNum = String(d.getMonth() + 1).padStart(2, '0');
                const fechaCorta = `${diaNum}/${mesNum}`;

                const match = querySemanaActual.rows.find(r => r.dia_iso === diaIso);
                return {
                    etiqueta: `${nombreDia.slice(0, 3)} ${diaNum}`,
                    nombreCompleto: `${nombreDia} ${fechaCorta}`,
                    total: match ? parseFloat(match.total) : 0,
                    cantidad: match ? match.cantidad : 0
                };
            });

            const semanasDef = [
                { num: 1, etiqueta: 'Sem 1', label: 'Semana 1 (Días 1 al 7)' },
                { num: 2, etiqueta: 'Sem 2', label: 'Semana 2 (Días 8 al 14)' },
                { num: 3, etiqueta: 'Sem 3', label: 'Semana 3 (Días 15 al 21)' },
                { num: 4, etiqueta: 'Sem 4', label: 'Semana 4 (Días 22 al 28)' },
                { num: 5, etiqueta: 'Sem 5', label: 'Semana 5 (Días 29 a Fin)' }
            ];

            const mensual = semanasDef.map(sem => {
                const match = queryMesActual.rows.find(r => r.num_semana === sem.num);
                return {
                    etiqueta: sem.etiqueta,
                    nombreCompleto: sem.label,
                    numSemana: sem.num,
                    total: match ? parseFloat(match.total) : 0,
                    cantidad: match ? match.cantidad : 0
                };
            });

            const trimestresNombres = [
                { id: 1, nombre: 'T1 (Ene-Mar)' },
                { id: 2, nombre: 'T2 (Abr-Jun)' },
                { id: 3, nombre: 'T3 (Jul-Set)' },
                { id: 4, nombre: 'T4 (Oct-Dic)' }
            ];
            const trimestral = trimestresNombres.map(t => {
                const match = queryTrimestres.rows.find(r => r.q_num === t.id && r.anio === anioActual);
                return {
                    trimestre: t.nombre,
                    id: t.id,
                    total: match ? parseFloat(match.total) : 0,
                    cantidad: match ? match.cantidad : 0
                };
            });

            const aniosRango = [anioActual - 2, anioActual - 1, anioActual, anioActual + 1];
            const anual = aniosRango.map(anio => {
                const match = queryAnios.rows.find(r => r.anio === anio);
                return {
                    anio: String(anio),
                    total: match ? parseFloat(match.total) : 0,
                    cantidad: match ? match.cantidad : 0
                };
            });

            const totalHistorico = queryAnios.rows.reduce((sum, r) => sum + parseFloat(r.total), 0);
            const totalComprobantes = queryAnios.rows.reduce((sum, r) => sum + r.cantidad, 0);

            res.status(200).json({
                exito: true,
                moneda: 'PEN (S/)',
                resumen: {
                    totalHistorico,
                    totalComprobantes,
                    promedioMensual: totalHistorico > 0 ? (totalHistorico / 12).toFixed(2) : '0.00'
                },
                graficos: {
                    semanal,
                    mensual,
                    trimestral,
                    anual
                }
            });

        } catch (error) {
            console.error('Error al generar gráficos de facturación:', error);
            res.status(500).json({ exito: false, mensaje: 'Error al generar métricas de facturación', error: error.message });
        }
    },

    emitirComprobanteManual: async (req, res) => {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const {
                id_cliente,
                cliente_directo,
                tipo_comprobante,
                forma_pago,
                dias_credito,
                cantidad_cuotas,
                fecha_vencimiento_cuota,
                medio_pago_sunat = '008',
                aplica_detraccion = false,
                codigo_detraccion = '014',
                peso_total,
                items,
                decrece_stock = false
            } = req.body;
            const decreceStock = parsearDecreceStock(decrece_stock);

            if (!tipo_comprobante) {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Selecciona el tipo de comprobante (Factura o Boleta).' });
            }
            if (tipo_comprobante !== '01' && tipo_comprobante !== '03') {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Selecciona Factura (01) o Boleta de Venta (03).' });
            }
            if (!items || !Array.isArray(items) || items.length === 0) {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Debes agregar al menos un producto para emitir el comprobante.' });
            }

            let cliente;
            const usaClienteDirecto =
                (cliente_directo && typeof cliente_directo === 'object' && String(cliente_directo.numero_documento || '').trim() !== '')
                || id_cliente === 'DIRECTO';

            if (usaClienteDirecto) {
                const cd = cliente_directo && typeof cliente_directo === 'object' ? cliente_directo : {};
                const numDoc = String(cd.numero_documento || req.body.cliente_numero_doc || '').trim();
                const esRuc = /^(10|15|16|17|20)\d{9}$/.test(numDoc);
                const tipoDoc = cd.tipo_documento
                    ? String(cd.tipo_documento).trim()
                    : (esRuc ? '6' : (/^\d{8}$/.test(numDoc) ? '1' : '6'));

                let razonSocial = String(cd.razon_social_o_nombre || req.body.cliente_nombre || '').trim();
                let direccionDir = String(cd.direccion || req.body.cliente_direccion || '').trim();
                let emailDir = String(cd.email || req.body.cliente_email || '').trim();

                if (!razonSocial && esRuc) {
                    const lookup = await consultarDatosRucSunat(pool, numDoc).catch(() => null);
                    if (lookup?.encontrado && lookup.razon_social) {
                        razonSocial = lookup.razon_social;
                        if (!direccionDir && lookup.direccion) direccionDir = lookup.direccion;
                        if (!emailDir && lookup.email) emailDir = lookup.email;
                    }
                }

                if (!razonSocial || razonSocial.length < 2) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({
                        exito: false,
                        mensaje: 'Ingresa la Razón Social o Nombre Completo para emitir el comprobante sin registrar al cliente.'
                    });
                }

                // Cliente ocasional en memoria: NO se inserta en la tabla clientes (id_cliente queda NULL)
                cliente = {
                    id_cliente: null,
                    tipo_documento: tipoDoc,
                    numero_documento: numDoc,
                    razon_social_o_nombre: razonSocial,
                    nombre_comercial: razonSocial,
                    direccion: direccionDir || '-',
                    email: emailDir || ''
                };
            } else if (id_cliente === 'CLIENTES_VARIOS' || id_cliente === 'VARIOS' || id_cliente === '0' || !id_cliente) {
                const resVarios = await client.query("SELECT * FROM clientes WHERE numero_documento = '00000000' OR razon_social_o_nombre ILIKE '%CLIENTES VARIOS%' LIMIT 1");
                if (resVarios.rows.length > 0) {
                    cliente = resVarios.rows[0];
                } else {
                    const insertVarios = await client.query(`
                        INSERT INTO clientes (razon_social_o_nombre, nombre_comercial, tipo_documento, numero_documento, direccion)
                        VALUES ('CLIENTES VARIOS', 'CONSUMIDOR FINAL', '0', '00000000', 'Venta en Mostrador')
                        RETURNING *
                    `);
                    cliente = insertVarios.rows[0];
                }
            } else {
                const resCliente = await client.query('SELECT * FROM clientes WHERE id_cliente = $1', [id_cliente]);
                if (resCliente.rows.length === 0) {
                    await client.query('ROLLBACK');
                    return res.status(404).json({ exito: false, mensaje: 'Cliente no encontrado.' });
                }
                cliente = resCliente.rows[0];
            }

            const idsProdSolicitados = [...new Set(
                items.map((it) => parseInt(it?.id_producto, 10)).filter((id) => Number.isInteger(id) && id > 0)
            )];
            const productosDbMap = new Map();
            if (idsProdSolicitados.length > 0) {
                const resProds = await client.query(`
                    SELECT p.id_producto, p.sku, p.nombre, p.unidad_medida, p.tipo_afectacion_igv,
                           u.codigo AS codigo_unidad_sunat
                    FROM productos p
                    LEFT JOIN unidades_medida u ON p.id_unidad = u.id_unidad
                    WHERE p.id_producto = ANY($1::int[])
                `, [idsProdSolicitados]);
                for (const row of resProds.rows) {
                    productosDbMap.set(Number(row.id_producto), row);
                }
            }

            const itemsValidados = [];
            for (let idx = 0; idx < items.length; idx++) {
                const item = items[idx] || {};
                const idProd = parseInt(item.id_producto, 10);
                const prodDb = Number.isInteger(idProd) && idProd > 0 ? productosDbMap.get(idProd) : null;
                const descripcion = String(item.descripcion || prodDb?.nombre || '').trim();
                const cant = Number(item.cantidad);
                const precio = Number(item.precio_unitario);
                const peso = Number(item.peso) || 0;

                if (!descripcion) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({
                        exito: false,
                        mensaje: `El ítem #${idx + 1} debe tener una descripción válida.`
                    });
                }
                if (!Number.isFinite(cant) || cant <= 0) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({
                        exito: false,
                        mensaje: `La cantidad de "${descripcion}" debe ser mayor a 0.`
                    });
                }
                if (!Number.isFinite(precio) || precio <= 0) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({
                        exito: false,
                        mensaje: `El precio unitario de "${descripcion}" debe ser mayor a S/ 0.00.`
                    });
                }

                const codigoUnidadSunat = normalizarUnidadSunat(
                    item.codigo_unidad_sunat || prodDb?.codigo_unidad_sunat || item.unidad_medida || prodDb?.unidad_medida,
                    'NIU'
                );
                const subtotal = +(cant * precio).toFixed(2);

                itemsValidados.push({
                    id_producto: Number.isInteger(idProd) && idProd > 0 ? idProd : null,
                    sku: item.sku || prodDb?.sku || 'PROD',
                    descripcion,
                    unidad_medida: item.unidad_medida || prodDb?.unidad_medida || (codigoUnidadSunat === 'KGM' ? 'Kilogramo' : 'Unidad'),
                    codigo_unidad_sunat: codigoUnidadSunat,
                    tipo_afectacion_igv: item.tipo_afectacion_igv || prodDb?.tipo_afectacion_igv || '10',
                    cantidad: cant,
                    precio_unitario: precio,
                    peso: peso,
                    subtotal: subtotal
                });
            }

            const montoCalculadoTotal = +itemsValidados.reduce((sum, it) => sum + Number(it.subtotal || 0), 0).toFixed(2);
            if (montoCalculadoTotal <= 0) {
                await client.query('ROLLBACK');
                return res.status(400).json({
                    exito: false,
                    mensaje: 'El importe total del comprobante debe ser mayor a S/ 0.00.'
                });
            }

            // Validar reglas tributarias (DNI obligatorio en Boletas, RUC en Facturas)
            const validacionSunat = validarReglasTributarias({
                tipo_comprobante,
                cliente,
                monto_total: montoCalculadoTotal,
                fecha_emision: new Date()
            });
            if (!validacionSunat.valido) {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: validacionSunat.mensaje });
            }

            const configEmisor = await obtenerConfigEmisor(client);
            const esCredito = forma_pago === 'CREDITO';
            const formaPagoFinal = esCredito ? 'CREDITO' : 'CONTADO';
            const diasCreditoFinal = esCredito ? (parseInt(dias_credito, 10) || 7) : 0;
            const cuotasFinal = esCredito ? (parseInt(cantidad_cuotas, 10) || 1) : 1;
            const medioPagoFinal = esCredito ? '006' : (medio_pago_sunat || '008');

            let fechaVencimientoFinal = null;
            if (esCredito) {
                if (fecha_vencimiento_cuota) {
                    fechaVencimientoFinal = fecha_vencimiento_cuota;
                } else {
                    const f = new Date();
                    f.setDate(f.getDate() + diasCreditoFinal);
                    fechaVencimientoFinal = f.toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
                }
            }

            const idUbicacionUsuario = await resolverUbicacionValida(client, req.body?.id_ubicacion, req.usuario?.id_ubicacion);

            if (decreceStock) {
                await descontarStockPorItems(client, {
                    items: itemsValidados,
                    idUbicacion: idUbicacionUsuario,
                    idUsuario: req.usuario?.id_usuario || null,
                    motivo: (it) => `Venta Manual Directa (${it.descripcion || 'Producto'})`,
                    liberarReserva: false
                });
            }

            const { itemsCalculados, totales } = calcularDesgloseTributario(itemsValidados, configEmisor.igv_porcentaje);
            const montoEnLetras = numeroALetrasSoles(totales.monto_total);
            const detInfo = calcularInfoDetraccion(tipo_comprobante, totales.monto_total, aplica_detraccion, codigo_detraccion);

            const serie = tipo_comprobante === '01' ? 'F001' : 'B001';
            const resSerie = await client.query('SELECT ultimo_correlativo FROM series_sunat WHERE serie = $1 FOR UPDATE', [serie]);
            let correlativo = 1;
            if (resSerie.rows.length === 0) {
                await client.query('INSERT INTO series_sunat (tipo_comprobante, serie, ultimo_correlativo) VALUES ($1, $2, 1)', [tipo_comprobante, serie]);
            } else {
                correlativo = resSerie.rows[0].ultimo_correlativo + 1;
                await client.query('UPDATE series_sunat SET ultimo_correlativo = $1 WHERE serie = $2', [correlativo, serie]);
            }

            const pesoFinal = peso_total !== undefined && peso_total !== null && peso_total !== '' 
                ? parseFloat(peso_total) 
                : itemsValidados.reduce((acc, it) => acc + (Number(it.peso) || 0), 0);

            const datosUbl = generarXmlUbl21YDatosSunat({
                tipo_comprobante,
                serie,
                correlativo,
                configEmisor,
                cliente,
                itemsCalculados,
                totales,
                monto_en_letras: montoEnLetras,
                forma_pago: formaPagoFinal,
                fecha_vencimiento_cuota: fechaVencimientoFinal
            });

            const respuestaOse = await emitirComprobanteEnOse({
                tipo_comprobante,
                serie,
                correlativo,
                cliente,
                itemsCalculados,
                totales,
                forma_pago: formaPagoFinal,
                dias_credito: diasCreditoFinal,
                cantidad_cuotas: cuotasFinal,
                fecha_vencimiento_cuota: fechaVencimientoFinal,
                medio_pago_sunat: medioPagoFinal,
                aplica_detraccion: detInfo.aplica,
                codigo_detraccion: detInfo.codigo,
                porcentaje_detraccion: detInfo.porcentaje,
                monto_detraccion: detInfo.monto,
                monto_en_letras: montoEnLetras,
                configEmisor,
                datosUbl
            });

            const queryComprobante = `
                INSERT INTO comprobantes (
                    id_pedido, id_cliente, id_ubicacion,
                    cliente_tipo_doc, cliente_numero_doc, cliente_nombre, cliente_direccion, cliente_email,
                    tipo_comprobante, serie, correlativo, 
                    monto_subtotal, monto_gravada, monto_exonerada, monto_inafecta,
                    monto_igv, monto_total, 
                    forma_pago, dias_credito, fecha_vencimiento_cuota,
                    medio_pago_sunat, tipo_operacion_sunat,
                    aplica_detraccion, codigo_detraccion, porcentaje_detraccion, monto_detraccion,
                    estado_sunat, codigo_hash, mensaje_cdr,
                    cadena_qr, monto_en_letras,
                    enlace_pdf, enlace_xml, enlace_cdr,
                    xml_firmado, cdr_xml, cdr_zip_base64, respuesta_ose_json, modo_emision,
                    peso_total, cantidad_cuotas, origen_facturacion, stock_descontado, items_json, estado_pago
                )
                VALUES (
                    NULL, $1, $2,
                    $3, $4, $5, $6, $7,
                    $8, $9, $10,
                    $11, $12, $13, $14,
                    $15, $16,
                    $17, $18, $19,
                    $20, $21,
                    $22, $23, $24, $25,
                    $26, $27, $28,
                    $29, $30,
                    $31, $32, $33,
                    $34, $35, $36, $37, $38,
                    $39, $40, 'MANUAL', $41, $42, $43
                )
                RETURNING *;
            `;

            const resComp = await client.query(queryComprobante, [
                cliente.id_cliente || null,
                idUbicacionUsuario,
                cliente.tipo_documento || '6',
                cliente.numero_documento || '',
                cliente.razon_social_o_nombre || '',
                cliente.direccion || '',
                cliente.email || '',
                tipo_comprobante,
                serie,
                correlativo,
                totales.monto_subtotal.toFixed(2),
                totales.monto_gravada.toFixed(2),
                totales.monto_exonerada.toFixed(2),
                totales.monto_inafecta.toFixed(2),
                totales.monto_igv.toFixed(2),
                totales.monto_total.toFixed(2),
                formaPagoFinal,
                diasCreditoFinal,
                fechaVencimientoFinal,
                medioPagoFinal,
                detInfo.tipoOperacionSunat,
                detInfo.aplica,
                detInfo.codigo,
                detInfo.porcentaje,
                detInfo.monto,
                respuestaOse.estado_sunat,
                respuestaOse.codigo_hash,
                respuestaOse.mensaje_cdr,
                respuestaOse.cadena_qr,
                montoEnLetras,
                respuestaOse.enlace_pdf,
                respuestaOse.enlace_xml,
                respuestaOse.enlace_cdr,
                respuestaOse.xml_firmado || datosUbl.xmlFirmado,
                respuestaOse.cdr_xml || datosUbl.cdrXml,
                respuestaOse.cdr_zip_base64 || null,
                JSON.stringify(respuestaOse.respuesta_ose_json || {}),
                respuestaOse.modo_emision,
                pesoFinal,
                cuotasFinal,
                decreceStock,
                JSON.stringify(itemsValidados),
                formaPagoFinal === 'CREDITO' ? 'PENDIENTE' : 'PAGADO'
            ]);

            const compCreado = resComp.rows[0];
            if (!compCreado.enlace_xml || !compCreado.enlace_cdr) {
                const updEnlaces = await client.query(`
                    UPDATE comprobantes
                    SET enlace_xml = COALESCE(enlace_xml, $1),
                        enlace_cdr = COALESCE(enlace_cdr, $2)
                    WHERE id_comprobante = $3
                    RETURNING *;
                `, [
                    `/api/facturacion/${compCreado.id_comprobante}/xml`,
                    `/api/facturacion/${compCreado.id_comprobante}/cdr`,
                    compCreado.id_comprobante
                ]);
                Object.assign(compCreado, updEnlaces.rows[0]);
            }

            let guiaRemisionCreada = null;
            if (debeEmitirGreParaComprobante(req.body, tipo_comprobante)) {
                guiaRemisionCreada = await crearGreInterna(client, {
                    id_comprobante: compCreado.id_comprobante,
                    id_pedido: null,
                    cliente,
                    items: itemsValidados,
                    peso_bruto_total: pesoFinal,
                    gre: req.body.gre || {},
                    configEmisor,
                    idUsuario: req.usuario?.id_usuario || null,
                    noLanzarSiFallaOse: true
                });
            }

            await registrarAuditoria(
                client,
                req.usuario?.id_usuario || null,
                'EMITIR_FACTURA_MANUAL',
                'comprobantes',
                compCreado.id_comprobante,
                null,
                compCreado
            );

            await client.query('COMMIT');
            const greObservada = guiaRemisionCreada?.estado_sunat === 'OBSERVADO';
            const textoStock = decreceStock ? ' y stock descontado' : '';
            res.status(201).json({
                exito: true,
                gre_observada: greObservada,
                mensaje: guiaRemisionCreada
                    ? (greObservada
                        ? `Factura ${serie}-${String(correlativo).padStart(8, '0')} emitida, pero la GRE ${guiaRemisionCreada.serie}-${String(guiaRemisionCreada.correlativo).padStart(8, '0')} quedó OBSERVADA: ${guiaRemisionCreada.mensaje_cdr}`
                        : `¡Factura ${serie}-${String(correlativo).padStart(8, '0')} y GRE ${guiaRemisionCreada.serie}-${String(guiaRemisionCreada.correlativo).padStart(8, '0')} emitidas${textoStock} con éxito!`)
                    : `¡Comprobante ${serie}-${String(correlativo).padStart(8, '0')} emitido${textoStock} con éxito!`,
                comprobante: compCreado,
                guia_remision: guiaRemisionCreada
            });
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error al emitir factura manual:', error);
            res.status(500).json({ exito: false, mensaje: error.message || 'Error al emitir factura manual' });
        } finally {
            client.release();
        }
    },

    listarNotasPedido: async (req, res) => {
        try {
            const pol = obtenerPoliticaFacturacionUsuario(req.usuario);
            if (!pol.puedeVerNotasPedido) {
                return res.json({ exito: true, notas: [] });
            }
            const params = [];
            const conds = [];
            agregarFiltrosNotaPedidoSQL(req.usuario, { aliasNp: 'np', aliasCli: 'cl', params, conds });
            const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
            const query = `
                SELECT 
                    np.*,
                    TO_CHAR(COALESCE(np.fecha_emision, (np.creado_en AT TIME ZONE 'America/Lima')::date), 'YYYY-MM-DD') AS fecha_emision_lima,
                    u.nombre AS nombre_ubicacion,
                    usr.nombre_completo AS nombre_usuario,
                    cl.numero_documento AS cliente_documento_bd,
                    cl.nombre_comercial AS nombre_comercial,
                    cl.direccion AS cliente_direccion_bd
                FROM notas_pedido np
                LEFT JOIN ubicaciones u ON np.id_ubicacion = u.id_ubicacion
                LEFT JOIN usuarios usr ON np.id_usuario = usr.id_usuario
                LEFT JOIN clientes cl ON np.id_cliente = cl.id_cliente
                ${whereClause}
                ORDER BY np.id_nota_pedido DESC;
            `;
            const { rows } = await pool.query(query, params);
            res.json({ exito: true, notas: rows });
        } catch (error) {
            console.error('Error al listar notas de pedido:', error);
            res.status(500).json({ exito: false, mensaje: 'Error al listar notas de pedido', error: error.message });
        }
    },

    crearNotaPedido: async (req, res) => {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const {
                id_cliente,
                cliente_nombre,
                cliente_documento,
                id_pedido,
                observaciones,
                items,
                decrece_stock = false,
                id_ubicacion: idUbicacionBody = null
            } = req.body;
            const decreceStock = parsearDecreceStock(decrece_stock);

            if (!cliente_nombre || !cliente_nombre.trim()) {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Por favor indica el nombre del cliente para la nota de pedido.' });
            }
            if (!items || !Array.isArray(items) || items.length === 0) {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'Debes agregar al menos un producto a la nota de pedido.' });
            }

            const idUbicacion = idUbicacionBody || req.usuario?.id_ubicacion || 1;
            const idUsuario = req.usuario?.id_usuario || null;

            const resCorr = await client.query(`
                UPDATE correlativos_internos 
                SET ultimo_correlativo = ultimo_correlativo + 1 
                WHERE tipo_documento = 'NOTA_PEDIDO' 
                RETURNING ultimo_correlativo;
            `);
            const correlativo = resCorr.rows[0].ultimo_correlativo;

            const ahora = new Date();
            const diaStr = String(ahora.getDate()).padStart(2, '0');
            const mesStr = String(ahora.getMonth() + 1).padStart(2, '0');
            const anioStr = ahora.getFullYear();
            const numeroNota = `NotaPedido-${diaStr}/${mesStr}/${anioStr}#${correlativo}`;

            const meses = [
                'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
            ];
            const fechaTexto = `${ahora.getDate()} de ${meses[ahora.getMonth()]} del ${ahora.getFullYear()}`;

            let montoTotal = 0;
            let pesoTotal = 0;

            const itemsValidados = items.map(it => {
                const cant = Number(it.cantidad) || 1;
                const peso = Number(it.peso) || 0;
                const precio = Number(it.precio_unitario || it.precio) || 0;
                const totalItem = +(peso > 0 ? (peso * precio) : (cant * precio)).toFixed(2);
                montoTotal += totalItem;
                pesoTotal += peso;

                return {
                    id_producto: it.id_producto || null,
                    descripcion: it.descripcion || 'Producto',
                    peso: peso,
                    cantidad: cant,
                    precio_unitario: precio,
                    total: totalItem
                };
            });

            const descontarAhoraNota = decreceStock && !id_pedido;
            // Descontar inventario de la sede SOLO si el usuario marcó "Sí" y no proviene de un pedido con stock reservado
            if (descontarAhoraNota) {
                await descontarStockPorItems(client, {
                    items: itemsValidados,
                    idUbicacion,
                    idUsuario,
                    motivo: `Emisión de ${numeroNota}`,
                    liberarReserva: false
                });
            }

            const queryNota = `
                INSERT INTO notas_pedido (
                    correlativo, numero_nota, id_pedido, id_cliente,
                    cliente_nombre, cliente_documento, fecha_emision, fecha_texto,
                    id_ubicacion, id_usuario, peso_total, monto_total, stock_descontado, observaciones
                )
                VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11, $12, $13)
                RETURNING *;
            `;
            const resNota = await client.query(queryNota, [
                correlativo,
                numeroNota,
                id_pedido || null,
                id_cliente || null,
                cliente_nombre.trim(),
                cliente_documento || null,
                fechaTexto,
                idUbicacion,
                idUsuario,
                pesoTotal.toFixed(2),
                montoTotal.toFixed(2),
                descontarAhoraNota,
                observaciones || null
            ]);
            const notaCreada = resNota.rows[0];

            for (const it of itemsValidados) {
                await client.query(`
                    INSERT INTO detalle_notas_pedido (
                        id_nota_pedido, id_producto, descripcion, peso, cantidad, precio_unitario, total
                    )
                    VALUES ($1, $2, $3, $4, $5, $6, $7);
                `, [
                    notaCreada.id_nota_pedido,
                    it.id_producto,
                    it.descripcion,
                    it.peso,
                    it.cantidad,
                    it.precio_unitario,
                    it.total
                ]);
            }

            await registrarAuditoria(
                client,
                idUsuario,
                'CREAR_NOTA_PEDIDO',
                'notas_pedido',
                notaCreada.id_nota_pedido,
                null,
                notaCreada
            );

            await client.query('COMMIT');
            res.status(201).json({
                exito: true,
                mensaje: `¡${numeroNota} creada exitosamente!`,
                nota: notaCreada,
                items: itemsValidados
            });
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error al crear nota de pedido:', error);
            res.status(500).json({ exito: false, mensaje: error.message || 'Error al crear nota de pedido' });
        } finally {
            client.release();
        }
    },

    obtenerDetalleNotaPedido: async (req, res) => {
        try {
            const pol = obtenerPoliticaFacturacionUsuario(req.usuario);
            if (!pol.puedeVerNotasPedido) {
                return res.status(403).json({
                    exito: false,
                    mensaje: 'No tienes permiso para ver Notas de Pedido.'
                });
            }
            const { id } = req.params;
            const resNota = await pool.query(`
                SELECT 
                    np.*,
                    u.nombre AS nombre_ubicacion,
                    usr.nombre_completo AS nombre_usuario,
                    cl.numero_documento AS cliente_documento_bd,
                    cl.nombre_comercial AS nombre_comercial
                FROM notas_pedido np
                LEFT JOIN ubicaciones u ON np.id_ubicacion = u.id_ubicacion
                LEFT JOIN usuarios usr ON np.id_usuario = usr.id_usuario
                LEFT JOIN clientes cl ON np.id_cliente = cl.id_cliente
                WHERE np.id_nota_pedido = $1;
            `, [id]);

            if (resNota.rows.length === 0) {
                return res.status(404).json({ exito: false, mensaje: 'Nota de pedido no encontrada.' });
            }

            const nota = resNota.rows[0];
            if (!usuarioPuedeVerNotaPedidoRow(req.usuario, nota)) {
                return res.status(403).json({
                    exito: false,
                    mensaje: 'No tienes permiso para ver esta Nota de Pedido.'
                });
            }
            const resDetalles = await pool.query(`
                SELECT * FROM detalle_notas_pedido WHERE id_nota_pedido = $1 ORDER BY id_detalle ASC;
            `, [id]);

            res.json({
                exito: true,
                nota,
                items: resDetalles.rows,
                emisor: {
                    ruc: '20608725394',
                    razon_social: 'PROCESOS CÁRNICOS S.A.C.'
                }
            });
        } catch (error) {
            console.error('Error al obtener detalle de nota de pedido:', error);
            res.status(500).json({ exito: false, mensaje: 'Error al obtener detalle de nota de pedido', error: error.message });
        }
    },

    // =========================================================================
    // BOLETAS AUTOMÁTICAS + COLA DE IMPRESIÓN EN SEGUNDO PLANO
    // =========================================================================
    obtenerConfigBoletasAuto: async (req, res) => {
        try {
            const resCfg = await pool.query(`
                SELECT c.*, u.nombre AS nombre_ubicacion
                FROM config_boletas_automaticas c
                LEFT JOIN ubicaciones u ON c.id_ubicacion = u.id_ubicacion
                WHERE c.id_config = 1;
            `);
            const cfg = resCfg.rows[0] || null;
            const progresoTope = cfg ? await obtenerProgresoTopeActual(pool, cfg) : null;
            res.json({ exito: true, config: cfg, progreso_tope: progresoTope });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'Error al leer configuración de boletas automáticas.' });
        }
    },

    actualizarConfigBoletasAuto: async (req, res) => {
        const client = await pool.connect();
        try {
            const {
                activo,
                intervalo_minutos,
                intervalo_min_minutos,
                intervalo_max_minutos,
                monto_minimo,
                monto_maximo,
                peso_minimo_item,
                peso_maximo_item,
                hora_inicio,
                hora_fin,
                solo_horario_laboral,
                id_ubicacion,
                auto_imprimir_navegador,
                decrece_stock,
                monto_tope_total,
                reiniciar_tope
            } = req.body;

            await client.query('BEGIN');

            const resActual = await client.query('SELECT * FROM config_boletas_automaticas WHERE id_config = 1 FOR UPDATE');
            const actual = resActual.rows[0] || {};

            let finalMontoTope = actual.monto_tope_total != null ? Number(actual.monto_tope_total) : null;
            if (monto_tope_total !== undefined) {
                if (monto_tope_total === null || String(monto_tope_total).trim() === '') {
                    finalMontoTope = null;
                } else {
                    const parsedTope = Number(monto_tope_total);
                    if (!Number.isFinite(parsedTope) || parsedTope < 1 || parsedTope > 999999999.99) {
                        await client.query('ROLLBACK');
                        return res.status(400).json({
                            exito: false,
                            mensaje: 'El monto máximo acumulado debe ser al menos S/ 1.00 (o déjalo vacío si no deseas límite).'
                        });
                    }
                    finalMontoTope = +parsedTope.toFixed(2);
                }
            }

            const minRaw = intervalo_min_minutos ?? intervalo_minutos ?? actual.intervalo_min_minutos ?? actual.intervalo_minutos ?? 5;
            const maxRaw = intervalo_max_minutos ?? intervalo_minutos ?? actual.intervalo_max_minutos ?? actual.intervalo_minutos ?? 10;
            const minMin = Math.max(1, Math.min(1440, parseInt(minRaw, 10) || 5));
            const maxMin = Math.max(minMin, Math.min(1440, parseInt(maxRaw, 10) || minMin));

            const pesoMin = Math.max(0.50, Number(peso_minimo_item ?? actual.peso_minimo_item ?? 0.50));
            const pesoMax = Math.max(pesoMin, Number(peso_maximo_item ?? actual.peso_maximo_item ?? 8.00));
            const montoMax = Math.min(699.00, Math.max(25.00, Number(monto_maximo ?? actual.monto_maximo ?? 680.00)));
            const montoMin = Math.max(15.00, Math.min(montoMax - 5, Number(monto_minimo ?? actual.monto_minimo ?? 35.00)));

            let finalActivo = activo !== undefined ? Boolean(activo) : Boolean(actual.activo);
            const finalSoloHorario = solo_horario_laboral !== undefined ? Boolean(solo_horario_laboral) : Boolean(actual.solo_horario_laboral);
            const finalHoraInicio = hora_inicio || actual.hora_inicio || '08:00';
            const finalHoraFin = hora_fin || actual.hora_fin || '20:00';

            let reiniciarDesdeAhora = false;
            let finalTopeAlcanzado = false;
            let mensajeExtra = '';

            if (finalMontoTope && finalMontoTope > 0) {
                const teniaTopePrevio = actual.monto_tope_total != null && Number(actual.monto_tope_total) > 0;
                const sinMarcaInicio = !actual.tope_acumulado_desde;
                const pidioReinicio = Boolean(reiniciar_tope);

                if (!teniaTopePrevio || sinMarcaInicio || pidioReinicio) {
                    reiniciarDesdeAhora = true;
                    finalTopeAlcanzado = false;
                } else {
                    const progresoPrevio = await obtenerProgresoTopeActual(client, {
                        ...actual,
                        monto_tope_total: finalMontoTope
                    });
                    const acumuladoPrev = Number(progresoPrevio.acumulado_actual || 0);

                    if (Boolean(actual.tope_alcanzado)) {
                        if (finalActivo && finalMontoTope <= acumuladoPrev) {
                            // Ya había completado el lote anterior y volvió a pulsar Play: iniciar ciclo nuevo desde S/ 0.00
                            reiniciarDesdeAhora = true;
                            finalTopeAlcanzado = false;
                            mensajeExtra = ' El contador de la meta comenzó un nuevo ciclo desde S/ 0.00.';
                        } else if (finalMontoTope > acumuladoPrev) {
                            // Subió la meta por encima de lo ya emitido: continuar acumulando
                            finalTopeAlcanzado = false;
                        } else {
                            finalTopeAlcanzado = true;
                            finalActivo = false;
                        }
                    } else if (acumuladoPrev >= finalMontoTope) {
                        finalTopeAlcanzado = true;
                        finalActivo = false;
                        mensajeExtra = ' El acumulado actual ya alcanzó este tope, por lo que quedó detenido.';
                    }
                }
            }

            let proximaEjecucion = null;
            if (finalActivo && (!finalSoloHorario || dentroDeHorarioLima(finalHoraInicio, finalHoraFin))) {
                proximaEjecucion = calcularProximaEjecucionAleatoria(minMin, maxMin).fecha.toISOString();
            }

            const { rows } = await client.query(`
                UPDATE config_boletas_automaticas
                SET activo = $1::boolean,
                    intervalo_minutos = $2::int,
                    intervalo_min_minutos = $2::int,
                    intervalo_max_minutos = $3::int,
                    monto_minimo = $4::numeric,
                    monto_maximo = $5::numeric,
                    peso_minimo_item = $6::numeric,
                    peso_maximo_item = $7::numeric,
                    hora_inicio = $8::varchar,
                    hora_fin = $9::varchar,
                    solo_horario_laboral = $10::boolean,
                    id_ubicacion = COALESCE($11::int, id_ubicacion),
                    auto_imprimir_navegador = COALESCE($12::boolean, auto_imprimir_navegador),
                    decrece_stock = COALESCE($13::boolean, decrece_stock),
                    proxima_ejecucion = $14::timestamptz,
                    monto_tope_total = $15::numeric,
                    tope_acumulado_desde = CASE
                        WHEN $15::numeric IS NULL THEN NULL
                        WHEN $16::boolean THEN CURRENT_TIMESTAMP
                        ELSE COALESCE(tope_acumulado_desde, CURRENT_TIMESTAMP)
                    END,
                    tope_alcanzado = $17::boolean,
                    actualizado_en = CURRENT_TIMESTAMP
                WHERE id_config = 1
                RETURNING *;
            `, [
                finalActivo,
                minMin,
                maxMin,
                montoMin,
                montoMax,
                pesoMin,
                pesoMax,
                finalHoraInicio,
                finalHoraFin,
                finalSoloHorario,
                id_ubicacion ? parseInt(id_ubicacion, 10) : null,
                auto_imprimir_navegador !== undefined ? Boolean(auto_imprimir_navegador) : null,
                decrece_stock !== undefined ? parsearDecreceStock(decrece_stock) : null,
                proximaEjecucion,
                finalMontoTope,
                reiniciarDesdeAhora,
                finalTopeAlcanzado
            ]);

            await client.query('COMMIT');
            await reprogramarBoletasAutomaticas();

            const progresoTope = await obtenerProgresoTopeActual(pool, rows[0]);
            res.json({
                exito: true,
                mensaje: `Configuración de boletas automáticas actualizada.${mensajeExtra}`,
                config: rows[0],
                progreso_tope: progresoTope
            });
        } catch (error) {
            await client.query('ROLLBACK').catch(() => {});
            res.status(500).json({ exito: false, mensaje: error.message || 'Error al actualizar configuración.' });
        } finally {
            client.release();
        }
    },

    reiniciarTopeBoletasAuto: async (req, res) => {
        try {
            const { rows } = await pool.query(`
                UPDATE config_boletas_automaticas
                SET tope_acumulado_desde = CURRENT_TIMESTAMP,
                    tope_alcanzado = FALSE,
                    actualizado_en = CURRENT_TIMESTAMP
                WHERE id_config = 1
                RETURNING *;
            `);
            if (rows.length === 0) {
                return res.status(404).json({ exito: false, mensaje: 'Configuración de boletas no encontrada.' });
            }

            await registrarAuditoria(
                pool,
                req.usuario?.id_usuario || null,
                'BOLETA_AUTO_REINICIAR_TOPE',
                'config_boletas_automaticas',
                1,
                null,
                { monto_tope_total: rows[0].monto_tope_total }
            );

            await reprogramarBoletasAutomaticas();
            const progresoTope = await obtenerProgresoTopeActual(pool, rows[0]);
            res.json({
                exito: true,
                mensaje: 'Contador del tope máximo reiniciado a S/ 0.00.',
                config: rows[0],
                progreso_tope: progresoTope
            });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'No se pudo reiniciar el contador del tope.' });
        }
    },

    obtenerResumenBoletasAuto: async (req, res) => {
        try {
            const pol = obtenerPoliticaFacturacionUsuario(req.usuario);
            const rango = await resolverRangoFechasLima(req.query, { defaultTodo: false });
            if (rango.error) {
                return res.status(400).json({ exito: false, mensaje: rango.error });
            }
            const { incluirTodo, inicioParam, finParam } = rango;

            if (!pol.puedeVerBoletas || pol.soloCliente) {
                return res.json({
                    exito: true,
                    periodo: { todo: incluirTodo, fecha_inicio: inicioParam, fecha_fin: finParam },
                    resumen: {
                        cantidad_boletas: 0,
                        total_facturado: 0,
                        total_igv: 0,
                        promedio_boleta: 0,
                        cantidad_anuladas: 0,
                        total_anulado: 0,
                        primera_emision_lima: null,
                        ultima_emision_lima: null
                    },
                    por_dia: []
                });
            }

            const [resTotal, resPorDia] = await Promise.all([
                pool.query(`
                    SELECT
                        COUNT(*) FILTER (WHERE c.estado_sunat != 'ANULADO')::int AS cantidad_boletas,
                        COALESCE(SUM(c.monto_total) FILTER (WHERE c.estado_sunat != 'ANULADO'), 0)::numeric(12,2) AS total_facturado,
                        COALESCE(SUM(c.monto_igv) FILTER (WHERE c.estado_sunat != 'ANULADO'), 0)::numeric(12,2) AS total_igv,
                        COALESCE(AVG(c.monto_total) FILTER (WHERE c.estado_sunat != 'ANULADO'), 0)::numeric(12,2) AS promedio_boleta,
                        COUNT(*) FILTER (WHERE c.estado_sunat = 'ANULADO')::int AS cantidad_anuladas,
                        COALESCE(SUM(c.monto_total) FILTER (WHERE c.estado_sunat = 'ANULADO'), 0)::numeric(12,2) AS total_anulado,
                        to_char(MIN((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima'), 'DD/MM/YYYY HH24:MI') AS primera_emision_lima,
                        to_char(MAX((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima'), 'DD/MM/YYYY HH24:MI') AS ultima_emision_lima
                    FROM comprobantes c
                    WHERE c.origen_facturacion = 'AUTOMATICA'
                      AND c.tipo_comprobante = '03'
                      AND ($1::date IS NULL OR ((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date >= $1::date)
                      AND ($2::date IS NULL OR ((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date <= $2::date);
                `, [inicioParam, finParam]),
                pool.query(`
                    SELECT
                        to_char(((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS fecha,
                        to_char(((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date, 'DD/MM/YYYY') AS fecha_formato,
                        COUNT(*) FILTER (WHERE c.estado_sunat != 'ANULADO')::int AS cantidad_boletas,
                        COALESCE(SUM(c.monto_total) FILTER (WHERE c.estado_sunat != 'ANULADO'), 0)::numeric(12,2) AS total_facturado,
                        COUNT(*) FILTER (WHERE c.estado_sunat = 'ANULADO')::int AS cantidad_anuladas
                    FROM comprobantes c
                    WHERE c.origen_facturacion = 'AUTOMATICA'
                      AND c.tipo_comprobante = '03'
                      AND ($1::date IS NULL OR ((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date >= $1::date)
                      AND ($2::date IS NULL OR ((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date <= $2::date)
                    GROUP BY ((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date
                    ORDER BY ((c.fecha_emision AT TIME ZONE 'UTC') AT TIME ZONE 'America/Lima')::date DESC
                    LIMIT 120;
                `, [inicioParam, finParam])
            ]);

            const fila = resTotal.rows[0] || {};
            res.json({
                exito: true,
                periodo: {
                    todo: incluirTodo,
                    fecha_inicio: inicioParam,
                    fecha_fin: finParam
                },
                resumen: {
                    cantidad_boletas: Number(fila.cantidad_boletas || 0),
                    total_facturado: Number(fila.total_facturado || 0),
                    total_igv: Number(fila.total_igv || 0),
                    promedio_boleta: Number(fila.promedio_boleta || 0),
                    cantidad_anuladas: Number(fila.cantidad_anuladas || 0),
                    total_anulado: Number(fila.total_anulado || 0),
                    primera_emision_lima: fila.primera_emision_lima || null,
                    ultima_emision_lima: fila.ultima_emision_lima || null
                },
                por_dia: resPorDia.rows.map((r) => ({
                    fecha: r.fecha,
                    fecha_formato: r.fecha_formato,
                    cantidad_boletas: Number(r.cantidad_boletas || 0),
                    total_facturado: Number(r.total_facturado || 0),
                    cantidad_anuladas: Number(r.cantidad_anuladas || 0)
                }))
            });
        } catch (error) {
            console.error('Error al obtener resumen de boletas automáticas:', error);
            res.status(500).json({ exito: false, mensaje: 'No se pudo consultar el resumen de boletas automáticas.' });
        }
    },

    generarBoletaAutoAhora: async (req, res) => {
        try {
            const resultado = await generarUnaBoletaAutomatica({
                forzar: true,
                idUsuario: req.usuario?.id_usuario || null
            });
            if (!resultado.generada) {
                return res.status(400).json({ exito: false, mensaje: resultado.motivo });
            }
            await reprogramarBoletasAutomaticas();
            res.status(201).json({
                exito: true,
                tope_alcanzado: Boolean(resultado.tope_alcanzado),
                mensaje: `Boleta automática ${resultado.comprobante.serie}-${String(resultado.comprobante.correlativo).padStart(8, '0')} generada (S/ ${Number(resultado.comprobante.monto_total).toFixed(2)}) y enviada a la cola de impresión.${resultado.tope_alcanzado ? ' Además se alcanzó la meta máxima y el automático quedó detenido.' : ''}`,
                comprobante: resultado.comprobante,
                cola: resultado.cola
            });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: error.message || 'Error al generar boleta automática.' });
        }
    },

    listarColaImpresion: async (req, res) => {
        try {
            const pol = obtenerPoliticaFacturacionUsuario(req.usuario);
            if (!pol.puedeVerBoletas || pol.soloCliente) {
                return res.json({
                    exito: true,
                    cola: [],
                    conteos: { total: 0, pendientes: 0, impresas: 0, omitidas: 0 },
                    paginacion: { page: 1, limit: 15, total_filtrado: 0, total_pages: 1 }
                });
            }
            const { estado, fecha_inicio, fecha_fin, todo, page, limit, paginado, exportar } = req.query;
            const rango = await resolverRangoFechasLima(
                { fecha_inicio, fecha_fin, todo },
                { defaultTodo: true }
            );
            if (rango.error) {
                return res.status(400).json({ exito: false, mensaje: rango.error });
            }

            const dateParams = [];
            const dateConds = [];
            const colFechaLima = "(COALESCE(q.creado_en, (c.fecha_emision AT TIME ZONE 'UTC')) AT TIME ZONE 'America/Lima')::date";

            if (!rango.incluirTodo) {
                if (rango.inicioParam) {
                    dateParams.push(rango.inicioParam);
                    dateConds.push(`${colFechaLima} >= $${dateParams.length}::date`);
                }
                if (rango.finParam) {
                    dateParams.push(rango.finParam);
                    dateConds.push(`${colFechaLima} <= $${dateParams.length}::date`);
                }
            }

            const dateWhere = dateConds.length > 0 ? `WHERE ${dateConds.join(' AND ')}` : '';
            const conteosQuery = `
                SELECT
                    COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE q.estado = 'PENDIENTE')::int AS pendientes,
                    COUNT(*) FILTER (WHERE q.estado = 'IMPRESO')::int AS impresas,
                    COUNT(*) FILTER (WHERE q.estado = 'OMITIDO')::int AS omitidas
                FROM cola_impresion_boletas q
                JOIN comprobantes c ON q.id_comprobante = c.id_comprobante
                ${dateWhere};
            `;

            const listParams = [...dateParams];
            const listConds = [...dateConds];
            const estadoNorm = String(estado || '').trim().toUpperCase();
            if (estadoNorm && ['PENDIENTE', 'IMPRESO', 'OMITIDO'].includes(estadoNorm)) {
                listParams.push(estadoNorm);
                listConds.push(`q.estado = $${listParams.length}`);
            }
            const listWhere = listConds.length > 0 ? `WHERE ${listConds.join(' AND ')}` : '';

            const usarPaginacion = page !== undefined || paginado === '1' || paginado === 'true';
            const esExportacion = exportar === '1' || exportar === 'true';
            const paginaNum = Math.max(1, parseInt(page, 10) || 1);
            const limiteDefault = usarPaginacion ? 15 : (esExportacion ? 5000 : 120);
            const limiteNum = Math.min(5000, Math.max(1, parseInt(limit, 10) || limiteDefault));
            const offsetNum = usarPaginacion ? (paginaNum - 1) * limiteNum : 0;

            listParams.push(limiteNum);
            const limitIdx = listParams.length;
            listParams.push(offsetNum);
            const offsetIdx = listParams.length;

            const selectQuery = `
                SELECT
                    q.*,
                    COUNT(*) OVER()::int AS total_filtrado,
                    to_char(${colFechaLima}, 'YYYY-MM-DD') AS fecha_lima,
                    to_char((COALESCE(q.creado_en, (c.fecha_emision AT TIME ZONE 'UTC')) AT TIME ZONE 'America/Lima'), 'DD/MM/YYYY HH24:MI') AS fecha_lima_texto,
                    c.tipo_comprobante, c.serie, c.correlativo,
                    c.monto_subtotal, c.monto_gravada, c.monto_exonerada, c.monto_inafecta,
                    c.monto_igv, c.monto_total, c.peso_total,
                    c.forma_pago, c.estado_sunat, c.modo_emision, c.mensaje_cdr,
                    c.fecha_emision, c.items_json, c.cadena_qr, c.codigo_hash,
                    c.monto_en_letras,
                    COALESCE(c.cliente_tipo_doc, cl.tipo_documento, '0') AS cliente_tipo_doc,
                    COALESCE(c.cliente_nombre, cl.razon_social_o_nombre, 'CLIENTES VARIOS') AS cliente_nombre,
                    COALESCE(c.cliente_numero_doc, cl.numero_documento, '00000000') AS cliente_documento,
                    COALESCE(c.cliente_direccion, cl.direccion, 'Venta en Mostrador') AS cliente_direccion
                FROM cola_impresion_boletas q
                JOIN comprobantes c ON q.id_comprobante = c.id_comprobante
                LEFT JOIN clientes cl ON c.id_cliente = cl.id_cliente
                ${listWhere}
                ORDER BY CASE WHEN q.estado = 'PENDIENTE' THEN 0 ELSE 1 END, q.creado_en DESC, q.id_cola DESC
                LIMIT $${limitIdx} OFFSET $${offsetIdx};
            `;

            const [resConteos, resCola] = await Promise.all([
                pool.query(conteosQuery, dateParams),
                pool.query(selectQuery, listParams)
            ]);

            const conteoRow = resConteos.rows[0] || {};
            const totalFiltrado = resCola.rows[0]?.total_filtrado ?? 0;
            const totalPages = Math.max(1, Math.ceil(totalFiltrado / limiteNum));
            const filasLimpias = resCola.rows.map(({ total_filtrado: _omit, ...resto }) => resto);

            res.json({
                exito: true,
                cola: filasLimpias,
                conteos: {
                    total: Number(conteoRow.total || 0),
                    pendientes: Number(conteoRow.pendientes || 0),
                    impresas: Number(conteoRow.impresas || 0),
                    omitidas: Number(conteoRow.omitidas || 0)
                },
                paginacion: {
                    page: paginaNum,
                    limit: limiteNum,
                    total_filtrado: Number(totalFiltrado || 0),
                    total_pages: totalPages
                }
            });
        } catch (error) {
            console.error('Error al consultar la cola de impresión:', error);
            res.status(500).json({ exito: false, mensaje: 'Error al consultar la cola de impresión.' });
        }
    },

    actualizarEstadoColaImpresion: async (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);
            if (!id || Number.isNaN(id)) {
                return res.status(400).json({ exito: false, mensaje: 'ID de cola inválido.' });
            }
            const { estado } = req.body;
            if (!['PENDIENTE', 'IMPRESO', 'OMITIDO'].includes(estado)) {
                return res.status(400).json({ exito: false, mensaje: 'Estado de cola inválido.' });
            }
            const { rows } = await pool.query(`
                UPDATE cola_impresion_boletas
                SET estado = $1::varchar,
                    impreso_en = CASE WHEN $1::varchar = 'IMPRESO' THEN CURRENT_TIMESTAMP ELSE NULL END
                WHERE id_cola = $2::int
                RETURNING *;
            `, [estado, id]);
            if (rows.length === 0) return res.status(404).json({ exito: false, mensaje: 'Elemento de cola no encontrado.' });
            res.json({ exito: true, item: rows[0] });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'Error al actualizar cola de impresión.' });
        }
    },

    // =========================================================================
    // GUÍAS DE REMISIÓN ELECTRÓNICA (GRE EG07) Y CATÁLOGOS FRECUENTES
    // =========================================================================
    listarCatalogosGre: async (req, res) => {
        try {
            const catalogos = await obtenerCatalogosGre(pool);
            res.json({ exito: true, ...catalogos });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'Error al cargar catálogos de GRE.' });
        }
    },

    crearPuntoPartidaGre: async (req, res) => {
        try {
            const { tipo = '-', ubigeo, domicilio } = req.body;
            if (!ubigeo || !domicilio) return res.status(400).json({ exito: false, mensaje: 'Ubigeo y domicilio son obligatorios.' });
            const { rows } = await pool.query(
                `INSERT INTO gre_puntos_partida (tipo, ubigeo, domicilio) VALUES ($1, $2, $3) RETURNING *;`,
                [tipo.trim() || '-', ubigeo.trim(), domicilio.trim()]
            );
            res.status(201).json({ exito: true, punto: rows[0] });
        } catch (error) {
            res.status(400).json({ exito: false, mensaje: error.message || 'No se pudo guardar el punto de partida.' });
        }
    },

    eliminarPuntoPartidaGre: async (req, res) => {
        try {
            await pool.query('UPDATE gre_puntos_partida SET activo = FALSE WHERE id_punto = $1', [parseInt(req.params.id, 10)]);
            res.json({ exito: true });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'Error al eliminar punto de partida.' });
        }
    },

    crearVehiculoGre: async (req, res) => {
        try {
            const { placa, descripcion = '', entidad_emisora = '', numero_autorizacion = '' } = req.body;
            if (!placa || !placa.trim()) return res.status(400).json({ exito: false, mensaje: 'La placa del vehículo es obligatoria.' });
            const { rows } = await pool.query(
                `INSERT INTO gre_vehiculos (placa, descripcion, entidad_emisora, numero_autorizacion, activo)
                 VALUES (UPPER($1), $2, $3, $4, TRUE)
                 ON CONFLICT (placa) DO UPDATE SET
                    activo = TRUE,
                    descripcion = COALESCE(NULLIF(EXCLUDED.descripcion, ''), gre_vehiculos.descripcion),
                    entidad_emisora = EXCLUDED.entidad_emisora,
                    numero_autorizacion = EXCLUDED.numero_autorizacion
                 RETURNING *;`,
                [placa.trim(), String(descripcion || '').trim(), String(entidad_emisora || '').trim(), String(numero_autorizacion || '').trim()]
            );
            res.status(201).json({ exito: true, mensaje: 'Vehículo guardado correctamente.', vehiculo: rows[0] });
        } catch (error) {
            res.status(400).json({ exito: false, mensaje: error.message || 'Error al registrar vehículo.' });
        }
    },

    actualizarVehiculoGre: async (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);
            const { placa, descripcion, entidad_emisora, numero_autorizacion } = req.body;
            if (!placa || !placa.trim()) return res.status(400).json({ exito: false, mensaje: 'La placa es obligatoria.' });
            const { rows } = await pool.query(
                `UPDATE gre_vehiculos
                 SET placa = UPPER($1),
                     descripcion = COALESCE($2, descripcion),
                     entidad_emisora = COALESCE($3, entidad_emisora),
                     numero_autorizacion = COALESCE($4, numero_autorizacion)
                 WHERE id_vehiculo = $5
                 RETURNING *;`,
                [
                    placa.trim(),
                    descripcion !== undefined ? String(descripcion || '').trim() : null,
                    entidad_emisora !== undefined ? String(entidad_emisora || '').trim() : null,
                    numero_autorizacion !== undefined ? String(numero_autorizacion || '').trim() : null,
                    id
                ]
            );
            if (rows.length === 0) return res.status(404).json({ exito: false, mensaje: 'Vehículo no encontrado.' });
            res.json({ exito: true, mensaje: 'Vehículo actualizado correctamente.', vehiculo: rows[0] });
        } catch (error) {
            const msg = error.code === '23505' ? 'Ya existe otro vehículo con esa placa.' : (error.message || 'Error al actualizar vehículo.');
            res.status(400).json({ exito: false, mensaje: msg });
        }
    },

    obtenerPuntosLlegadaPorRuc: async (req, res) => {
        try {
            const ruc = String(req.params.ruc || '').trim();
            const detalle = await consultarPuntosLlegadaDetallado(pool, ruc);
            res.json({
                exito: true,
                ruc,
                puntos: detalle.puntos,
                meta: {
                    tiene_token_anexos: detalle.tiene_token_anexos,
                    anexos_sunat_ok: detalle.anexos_sunat_ok
                }
            });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'Error al consultar puntos de llegada por RUC.' });
        }
    },

    guardarPuntoLlegadaRuc: async (req, res) => {
        try {
            const { ruc, tipo = 'SUCURSAL / ANEXO', ubigeo = '', direccion, codigo_anexo = '' } = req.body;
            if (!ruc || !direccion || !direccion.trim()) {
                return res.status(400).json({ exito: false, mensaje: 'RUC y dirección de llegada son obligatorios.' });
            }
            const rucLimpio = String(ruc).trim();
            const codigoFinal = String(codigo_anexo || '').trim() || `MAN-${Date.now().toString().slice(-4)}`;
            const { rows } = await pool.query(`
                INSERT INTO gre_puntos_llegada_cliente (ruc, codigo_anexo, tipo, ubigeo, direccion, origen)
                VALUES ($1, $2, $3, $4, $5, 'MANUAL')
                ON CONFLICT (ruc, direccion) DO UPDATE SET
                    ubigeo = COALESCE(NULLIF(EXCLUDED.ubigeo, ''), gre_puntos_llegada_cliente.ubigeo),
                    tipo = EXCLUDED.tipo,
                    activo = TRUE
                RETURNING *;
            `, [rucLimpio, codigoFinal.slice(0, 20), String(tipo).trim() || 'SUCURSAL / ANEXO', String(ubigeo || '').trim(), direccion.trim()]);
            res.status(201).json({ exito: true, punto: rows[0] });
        } catch (error) {
            res.status(400).json({ exito: false, mensaje: error.message || 'No se pudo guardar el punto de llegada.' });
        }
    },

    eliminarPuntoLlegadaRuc: async (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);
            if (!Number.isFinite(id) || id <= 0) {
                return res.status(400).json({ exito: false, mensaje: 'ID de ubicación inválido.' });
            }
            const resDel = await pool.query(
                'DELETE FROM gre_puntos_llegada_cliente WHERE id_punto_llegada = $1 RETURNING *',
                [id]
            );
            if (resDel.rows.length === 0) {
                return res.status(404).json({ exito: false, mensaje: 'Ubicación de llegada no encontrada.' });
            }
            return res.json({ exito: true, mensaje: 'Ubicación de llegada eliminada.' });
        } catch (error) {
            return res.status(500).json({ exito: false, mensaje: error.message || 'No se pudo eliminar la ubicación de llegada.' });
        }
    },

    eliminarVehiculoGre: async (req, res) => {
        try {
            await pool.query('UPDATE gre_vehiculos SET activo = FALSE WHERE id_vehiculo = $1', [parseInt(req.params.id, 10)]);
            res.json({ exito: true });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'Error al eliminar vehículo.' });
        }
    },

    crearConductorGre: async (req, res) => {
        try {
            const { licencia, tipo_documento = 'DOCUMENTO NACIONAL DE IDENTIDAD', numero_documento, apellidos_nombres } = req.body;
            if (!licencia || !numero_documento || !apellidos_nombres) {
                return res.status(400).json({ exito: false, mensaje: 'Licencia, documento y nombres del conductor son obligatorios.' });
            }
            const { rows } = await pool.query(
                `INSERT INTO gre_conductores (licencia, tipo_documento, numero_documento, apellidos_nombres, activo)
                 VALUES (UPPER($1), $2, $3, UPPER($4), TRUE)
                 ON CONFLICT (numero_documento) DO UPDATE SET activo = TRUE, licencia = EXCLUDED.licencia, apellidos_nombres = EXCLUDED.apellidos_nombres
                 RETURNING *;`,
                [licencia.trim(), tipo_documento, numero_documento.trim(), apellidos_nombres.trim()]
            );
            res.status(201).json({ exito: true, conductor: rows[0] });
        } catch (error) {
            res.status(400).json({ exito: false, mensaje: error.message || 'Error al registrar conductor.' });
        }
    },

    eliminarConductorGre: async (req, res) => {
        try {
            await pool.query('UPDATE gre_conductores SET activo = FALSE WHERE id_conductor = $1', [parseInt(req.params.id, 10)]);
            res.json({ exito: true });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'Error al eliminar conductor.' });
        }
    },

    listarGres: async (req, res) => {
        try {
            const { fecha_inicio, fecha_fin, todo } = req.query;
            const params = [];
            const conds = [];
            agregarFiltrosGreSQL(req.usuario, { aliasGre: 'g', params, conds });
            if (fecha_inicio || fecha_fin) {
                const rango = await resolverRangoFechasLima({ fecha_inicio, fecha_fin, todo }, { defaultTodo: true });
                if (rango.error) {
                    return res.status(400).json({ exito: false, mensaje: rango.error });
                }
                if (!rango.incluirTodo) {
                    if (rango.inicioParam) {
                        params.push(rango.inicioParam);
                        conds.push(`(g.fecha_emision AT TIME ZONE 'America/Lima')::date >= $${params.length}::date`);
                    }
                    if (rango.finParam) {
                        params.push(rango.finParam);
                        conds.push(`(g.fecha_emision AT TIME ZONE 'America/Lima')::date <= $${params.length}::date`);
                    }
                }
            }
            const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
            const { rows } = await pool.query(`
                SELECT
                    g.*,
                    TO_CHAR(g.fecha_inicio_traslado, 'YYYY-MM-DD') AS fecha_inicio_traslado_iso,
                    TO_CHAR((g.fecha_emision AT TIME ZONE 'America/Lima'), 'YYYY-MM-DD') AS fecha_emision_lima,
                    TO_CHAR((g.fecha_emision AT TIME ZONE 'America/Lima'), 'DD/MM/YYYY HH24:MI') AS fecha_emision_lima_texto,
                    c.serie AS factura_serie,
                    c.correlativo AS factura_correlativo
                FROM guias_remision g
                LEFT JOIN comprobantes c ON g.id_comprobante = c.id_comprobante
                ${whereClause}
                ORDER BY g.id_gre DESC
                LIMIT 2000;
            `, params);
            res.json({ exito: true, guias: rows });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'Error al listar Guías de Remisión.' });
        }
    },

    emitirGreStandalone: async (req, res) => {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const configEmisor = await obtenerConfigEmisor(client);
            let cliente = null;
            if (req.body.id_cliente) {
                const cRes = await client.query('SELECT * FROM clientes WHERE id_cliente = $1', [parseInt(req.body.id_cliente, 10)]);
                if (cRes.rows.length > 0) cliente = cRes.rows[0];
            }

            const idComprobanteGre = req.body.id_comprobante ? parseInt(req.body.id_comprobante, 10) : null;
            const idPedidoGre = req.body.id_pedido ? parseInt(req.body.id_pedido, 10) : null;
            const decreceStock = parsearDecreceStock(req.body?.decrece_stock);
            const descontarAhoraGre = decreceStock && !idComprobanteGre && !idPedidoGre;

            const greCreada = await crearGreInterna(client, {
                id_comprobante: idComprobanteGre,
                id_pedido: idPedidoGre,
                cliente,
                items: req.body.bienes || [],
                peso_bruto_total: req.body.peso_bruto_total,
                gre: req.body,
                configEmisor,
                idUsuario: req.usuario?.id_usuario || null
            });

            if (descontarAhoraGre) {
                const idUbicacionGre = await resolverUbicacionValida(client, req.body.id_ubicacion, req.usuario?.id_ubicacion);
                await descontarStockPorItems(client, {
                    items: req.body.bienes || [],
                    idUbicacion: idUbicacionGre,
                    idUsuario: req.usuario?.id_usuario || null,
                    motivo: `GRE Independiente ${greCreada.serie}-${greCreada.correlativo}`,
                    liberarReserva: false
                });
                const updGreStock = await client.query(
                    'UPDATE guias_remision SET stock_descontado = TRUE, id_ubicacion = $2 WHERE id_gre = $1 RETURNING stock_descontado, id_ubicacion',
                    [greCreada.id_gre, idUbicacionGre]
                );
                greCreada.stock_descontado = updGreStock.rows[0]?.stock_descontado ?? true;
                greCreada.id_ubicacion = updGreStock.rows[0]?.id_ubicacion ?? idUbicacionGre;
            }

            await client.query('COMMIT');
            res.status(201).json({
                exito: true,
                mensaje: `GRE ${greCreada.serie}-${String(greCreada.correlativo).padStart(8, '0')} emitida${descontarAhoraGre ? ' y stock descontado' : ''} con éxito.`,
                guia: greCreada
            });
        } catch (error) {
            await client.query('ROLLBACK');
            res.status(500).json({ exito: false, mensaje: error.message || 'Error al emitir Guía de Remisión.' });
        } finally {
            client.release();
        }
    },

    obtenerDetalleGre: async (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);
            const { rows } = await pool.query(`
                SELECT
                    g.*,
                    TO_CHAR(g.fecha_inicio_traslado, 'YYYY-MM-DD') AS fecha_inicio_traslado_iso,
                    c.serie AS factura_serie,
                    c.correlativo AS factura_correlativo
                FROM guias_remision g
                LEFT JOIN comprobantes c ON g.id_comprobante = c.id_comprobante
                WHERE g.id_gre = $1;
            `, [id]);
            if (rows.length === 0) return res.status(404).json({ exito: false, mensaje: 'GRE no encontrada.' });
            if (!usuarioPuedeVerGreRow(req.usuario, rows[0])) {
                return res.status(403).json({
                    exito: false,
                    mensaje: 'No tienes permiso para ver esta Guía de Remisión.'
                });
            }
            const configEmisor = await obtenerConfigEmisor(pool);
            res.json({ exito: true, guia: rows[0], emisor: configEmisor });
        } catch (error) {
            res.status(500).json({ exito: false, mensaje: 'Error al obtener detalle de GRE.' });
        }
    },

    consultarGreSunat: async (req, res) => {
        try {
            const pol = obtenerPoliticaFacturacionUsuario(req.usuario);
            if (!pol.puedeVerEstadoSunat) {
                return res.status(403).json({
                    exito: false,
                    mensaje: 'No tienes permiso para consultar el estado técnico en SUNAT.'
                });
            }
            const id = parseInt(req.params.id, 10);
            if (!id || Number.isNaN(id)) {
                return res.status(400).json({ exito: false, mensaje: 'ID de GRE inválido.' });
            }
            const resCheckGre = await pool.query('SELECT * FROM guias_remision WHERE id_gre = $1', [id]);
            if (resCheckGre.rows.length === 0) {
                return res.status(404).json({ exito: false, mensaje: 'GRE no encontrada.' });
            }
            if (!usuarioPuedeVerGreRow(req.usuario, resCheckGre.rows[0])) {
                return res.status(403).json({
                    exito: false,
                    mensaje: 'No tienes permiso para consultar esta Guía de Remisión.'
                });
            }
            const configEmisor = await obtenerConfigEmisor(pool);
            const guiaActualizada = await consultarGreEnNubefact(pool, id, configEmisor);
            res.json({
                exito: true,
                mensaje: guiaActualizada.mensaje_cdr || `Estado GRE: ${guiaActualizada.estado_sunat}`,
                guia: guiaActualizada
            });
        } catch (error) {
            res.status(400).json({ exito: false, mensaje: error.message || 'No se pudo consultar el estado de la GRE en NubeFact.' });
        }
    },

    reenviarGreSunat: async (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);
            if (!id || Number.isNaN(id)) {
                return res.status(400).json({ exito: false, mensaje: 'ID de GRE inválido.' });
            }
            const configEmisor = await obtenerConfigEmisor(pool);
            const guiaActualizada = await reenviarGreEnNubefact(pool, id, configEmisor);
            res.json({
                exito: true,
                mensaje: guiaActualizada.mensaje_cdr || `GRE procesada (${guiaActualizada.estado_sunat}).`,
                guia: guiaActualizada
            });
        } catch (error) {
            res.status(400).json({ exito: false, mensaje: error.message || 'No se pudo reenviar la GRE a NubeFact.' });
        }
    },

    eliminarGre: async (req, res) => {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const id = parseInt(req.params.id, 10);
            if (!Number.isFinite(id) || id <= 0) {
                await client.query('ROLLBACK');
                return res.status(400).json({ exito: false, mensaje: 'ID de Guía de Remisión inválido.' });
            }

            const resGre = await client.query('SELECT * FROM guias_remision WHERE id_gre = $1 FOR UPDATE', [id]);
            if (resGre.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ exito: false, mensaje: 'Guía de Remisión no encontrada.' });
            }
            const gre = resGre.rows[0];

            let devolvioStock = false;
            if (!gre.id_comprobante && gre.stock_descontado === true && Array.isArray(gre.bienes_json)) {
                const idUbicDev = await resolverUbicacionValida(client, gre.id_ubicacion, req.usuario?.id_ubicacion);
                if (idUbicDev) {
                    for (const item of gre.bienes_json) {
                        const cantDev = Number(item?.cantidad) || 0;
                        if (cantDev <= 0) continue;
                        let idProdDev = parseInt(item?.id_producto, 10);
                        if ((!Number.isInteger(idProdDev) || idProdDev <= 0) && item?.codigo_bien) {
                            const resSku = await client.query(
                                'SELECT id_producto FROM productos WHERE sku = $1 LIMIT 1',
                                [String(item.codigo_bien).trim()]
                            );
                            if (resSku.rows.length > 0) idProdDev = resSku.rows[0].id_producto;
                        }
                        if (Number.isInteger(idProdDev) && idProdDev > 0) {
                            await client.query(`
                                UPDATE inventario
                                SET cantidad_fisica = cantidad_fisica + $1,
                                    ultima_actualizacion = CURRENT_TIMESTAMP
                                WHERE id_producto = $2 AND id_ubicacion = $3;
                            `, [cantDev, idProdDev, idUbicDev]);

                            await client.query(`
                                INSERT INTO movimientos_kardex (id_producto, id_ubicacion, id_usuario, tipo_movimiento, cantidad, motivo)
                                VALUES ($1, $2, $3, 'INGRESO', $4, $5);
                            `, [
                                idProdDev,
                                idUbicDev,
                                req.usuario?.id_usuario || null,
                                cantDev,
                                `Devolución de stock por eliminación de GRE ${gre.serie}-${String(gre.correlativo).padStart(8, '0')}`
                            ]);
                            devolvioStock = true;
                        }
                    }
                }
            }

            await registrarAuditoria(
                client,
                req.usuario?.id_usuario || null,
                'ELIMINAR_GRE',
                'guias_remision',
                id,
                {
                    id_gre: gre.id_gre,
                    serie: gre.serie,
                    correlativo: gre.correlativo,
                    estado_sunat: gre.estado_sunat,
                    modo_emision: gre.modo_emision,
                    id_comprobante: gre.id_comprobante,
                    destinatario_num_doc: gre.destinatario_num_doc,
                    destinatario_razon_social: gre.destinatario_razon_social
                },
                {
                    eliminado: true,
                    motivo: String(req.body?.motivo || 'Eliminada desde Facturación').trim(),
                    devolvio_stock: devolvioStock
                }
            );

            await client.query('DELETE FROM guias_remision WHERE id_gre = $1', [id]);
            await client.query('COMMIT');

            const numGreStr = `${gre.serie}-${String(gre.correlativo).padStart(8, '0')}`;
            return res.json({
                exito: true,
                devolvio_stock: devolvioStock,
                mensaje: devolvioStock
                    ? `Guía de Remisión ${numGreStr} eliminada y stock devuelto al inventario.`
                    : `Guía de Remisión ${numGreStr} eliminada del sistema.`
            });
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error al eliminar GRE:', error);
            return res.status(500).json({ exito: false, mensaje: error.message || 'No se pudo eliminar la Guía de Remisión.' });
        } finally {
            client.release();
        }
    },

    listarFacturasVencidas: async (req, res) => {
        try {
            const params = [];
            const conds = [
                `c.forma_pago = 'CREDITO'`,
                `COALESCE(c.estado_pago, 'PENDIENTE') = 'PENDIENTE'`,
                `COALESCE(c.estado_sunat, '') != 'ANULADO'`,
                `c.tipo_comprobante IN ('01', '03')`,
                `c.fecha_vencimiento_cuota IS NOT NULL`,
                `c.fecha_vencimiento_cuota < (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date`
            ];
            agregarFiltrosComprobanteSQL(req.usuario, { params, conds });

            const query = `
                SELECT
                    c.id_comprobante,
                    c.id_pedido,
                    c.tipo_comprobante,
                    c.serie,
                    c.correlativo,
                    c.monto_total,
                    c.forma_pago,
                    c.dias_credito,
                    c.estado_pago,
                    c.fecha_vencimiento_cuota,
                    TO_CHAR(c.fecha_vencimiento_cuota, 'YYYY-MM-DD') AS fecha_vencimiento_iso,
                    ((CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date - c.fecha_vencimiento_cuota)::int AS dias_vencido,
                    COALESCE(c.id_ubicacion, p.id_ubicacion) AS id_ubicacion_final,
                    COALESCE(u.nombre, u_comp.nombre, 'Sede Principal') AS nombre_ubicacion,
                    COALESCE(c.cliente_nombre, cl_comp.razon_social_o_nombre, cl.razon_social_o_nombre, 'Cliente General') AS nombre_cliente,
                    COALESCE(c.cliente_numero_doc, cl_comp.numero_documento, cl.numero_documento, '-') AS documento_cliente
                FROM comprobantes c
                LEFT JOIN pedidos p ON c.id_pedido = p.id_pedido
                LEFT JOIN ubicaciones u ON p.id_ubicacion = u.id_ubicacion
                LEFT JOIN ubicaciones u_comp ON c.id_ubicacion = u_comp.id_ubicacion
                LEFT JOIN clientes cl ON p.id_cliente = cl.id_cliente
                LEFT JOIN clientes cl_comp ON c.id_cliente = cl_comp.id_cliente
                WHERE ${conds.join(' AND ')}
                ORDER BY c.fecha_vencimiento_cuota ASC, c.id_comprobante DESC;
            `;
            const { rows } = await pool.query(query, params);
            return res.status(200).json({
                exito: true,
                total: rows.length,
                vencidas: rows
            });
        } catch (error) {
            console.error('Error al listar facturas vencidas:', error);
            return res.status(500).json({ exito: false, mensaje: 'Error al consultar facturas a crédito vencidas.' });
        }
    },

    actualizarEstadoPagoComprobante: async (req, res) => {
        try {
            const idComprobante = parseInt(req.params.id, 10);
            if (!Number.isFinite(idComprobante) || idComprobante <= 0) {
                return res.status(400).json({ exito: false, mensaje: 'ID de comprobante inválido.' });
            }

            const estadoSolicitado = String(req.body?.estado_pago || '').toUpperCase().trim();
            if (!['PAGADO', 'PENDIENTE'].includes(estadoSolicitado)) {
                return res.status(400).json({ exito: false, mensaje: 'Estado de pago inválido. Usa PAGADO o PENDIENTE.' });
            }

            const check = await pool.query(`
                SELECT c.*, p.id_ubicacion AS pedido_ubicacion
                FROM comprobantes c
                LEFT JOIN pedidos p ON c.id_pedido = p.id_pedido
                WHERE c.id_comprobante = $1::int;
            `, [idComprobante]);

            if (check.rows.length === 0) {
                return res.status(404).json({ exito: false, mensaje: 'Comprobante no encontrado.' });
            }

            const comp = check.rows[0];
            const puedeVerTodas = req.usuario?.nombre_rol === 'Admin Central' || req.usuario?.puede_ver_otras_ubicaciones === true;
            const ubicacionComp = comp.id_ubicacion || comp.pedido_ubicacion;
            if (!puedeVerTodas && req.usuario?.id_ubicacion && ubicacionComp && Number(ubicacionComp) !== Number(req.usuario.id_ubicacion)) {
                return res.status(403).json({ exito: false, mensaje: 'No tienes permiso para actualizar comprobantes de otra sede.' });
            }

            if (comp.forma_pago !== 'CREDITO') {
                return res.status(400).json({ exito: false, mensaje: 'Solo los comprobantes emitidos a CRÉDITO permiten cambiar su estado de cobranza.' });
            }
            if (comp.estado_sunat === 'ANULADO' || comp.tipo_comprobante === '07') {
                return res.status(400).json({ exito: false, mensaje: 'No se puede cambiar el estado de pago de un comprobante anulado o nota de crédito.' });
            }

            const { rows } = await pool.query(`
                UPDATE comprobantes
                SET estado_pago = $1::varchar,
                    fecha_pago = CASE WHEN $1::varchar = 'PAGADO' THEN NOW() ELSE NULL END,
                    pagado_por = CASE WHEN $1::varchar = 'PAGADO' THEN $2::int ELSE NULL END
                WHERE id_comprobante = $3::int
                RETURNING id_comprobante, serie, correlativo, forma_pago, estado_pago, fecha_pago, TO_CHAR(fecha_vencimiento_cuota, 'YYYY-MM-DD') AS fecha_vencimiento_iso;
            `, [estadoSolicitado, req.usuario?.id_usuario || null, idComprobante]);

            await registrarAuditoria(
                pool,
                req.usuario?.id_usuario || null,
                'ACTUALIZAR_ESTADO_PAGO_COMPROBANTE',
                'comprobantes',
                idComprobante,
                { estado_pago: comp.estado_pago },
                { estado_pago: estadoSolicitado, serie: comp.serie, correlativo: comp.correlativo }
            );

            return res.status(200).json({
                exito: true,
                mensaje: estadoSolicitado === 'PAGADO'
                    ? `Comprobante ${comp.serie}-${String(comp.correlativo).padStart(8, '0')} marcado como Pagado.`
                    : `Comprobante ${comp.serie}-${String(comp.correlativo).padStart(8, '0')} devuelto a Pendiente de pago.`,
                comprobante: rows[0]
            });
        } catch (error) {
            console.error('Error al actualizar estado de pago del comprobante:', error);
            return res.status(500).json({ exito: false, mensaje: 'Error al actualizar el estado de pago.' });
        }
    },

    consultarEstadoComprobanteSunat: async (req, res) => {
        try {
            const pol = obtenerPoliticaFacturacionUsuario(req.usuario);
            if (!pol.puedeVerEstadoSunat) {
                return res.status(403).json({
                    exito: false,
                    mensaje: 'No tienes permiso para consultar el estado técnico en SUNAT.'
                });
            }
            const idComprobante = parseInt(req.params.id, 10);
            if (!idComprobante) {
                return res.status(400).json({ exito: false, mensaje: 'ID de comprobante inválido.' });
            }
            const resComp = await pool.query(`
                SELECT c.*,
                       COALESCE(c.id_ubicacion, p.id_ubicacion) AS id_ubicacion_final,
                       COALESCE(c.cliente_numero_doc, cl_comp.numero_documento, cl.numero_documento, '-') AS cliente_documento,
                       COALESCE(c.cliente_nombre, cl_comp.razon_social_o_nombre, cl.razon_social_o_nombre, 'CLIENTE GENERAL') AS nombre_cliente,
                       COALESCE(cl_comp.nombre_comercial, cl.nombre_comercial, c.cliente_nombre) AS cliente_comercial
                FROM comprobantes c
                LEFT JOIN pedidos p ON c.id_pedido = p.id_pedido
                LEFT JOIN clientes cl ON p.id_cliente = cl.id_cliente
                LEFT JOIN clientes cl_comp ON c.id_cliente = cl_comp.id_cliente
                WHERE c.id_comprobante = $1
            `, [idComprobante]);
            if (resComp.rows.length === 0) {
                return res.status(404).json({ exito: false, mensaje: 'Comprobante no encontrado.' });
            }
            const comp = resComp.rows[0];
            if (!usuarioPuedeVerComprobanteRow(req.usuario, comp)) {
                return res.status(403).json({
                    exito: false,
                    mensaje: 'No tienes permiso para consultar este comprobante.'
                });
            }
            if (comp.tipo_comprobante !== '01' && comp.tipo_comprobante !== '03') {
                return res.status(400).json({
                    exito: false,
                    mensaje: 'La consulta de estado /invoice/status solo aplica a Facturas (01) y Boletas (03).'
                });
            }

            const configEmisor = await obtenerConfigEmisor(pool);
            if (resolverModoIntegracion(configEmisor) !== 'APISPERU') {
                return res.status(400).json({
                    exito: false,
                    mensaje: 'La consulta directa de CDR en SUNAT (/invoice/status) requiere modo de integración APIsPERU.'
                });
            }

            const consulta = await consultarComprobanteEstadoApisperu(comp, configEmisor);
            const enlaceCdrLocal = `/api/facturacion/${idComprobante}/cdr`;
            const { rows } = await pool.query(`
                UPDATE comprobantes
                SET estado_sunat = CASE WHEN estado_sunat = 'ANULADO' THEN 'ANULADO' ELSE $1::varchar END,
                    mensaje_cdr = COALESCE($2, mensaje_cdr),
                    cdr_xml = COALESCE($3, cdr_xml),
                    cdr_zip_base64 = COALESCE($4, cdr_zip_base64),
                    enlace_cdr = CASE WHEN ($3 IS NOT NULL OR $4 IS NOT NULL) THEN COALESCE(enlace_cdr, $5::text) ELSE enlace_cdr END,
                    respuesta_ose_json = COALESCE(respuesta_ose_json, '{}'::jsonb) || jsonb_build_object('ultima_consulta_status', $6::jsonb)
                WHERE id_comprobante = $7
                RETURNING *;
            `, [
                consulta.estado_sunat,
                consulta.mensaje_cdr,
                consulta.cdr_xml,
                consulta.cdr_zip_base64,
                enlaceCdrLocal,
                JSON.stringify(consulta.respuesta_ose_json || {}),
                idComprobante
            ]);

            await registrarAuditoria(
                pool,
                req.usuario?.id_usuario || null,
                'CONSULTAR_ESTADO_COMPROBANTE_SUNAT',
                'comprobantes',
                idComprobante,
                { estado_sunat: comp.estado_sunat },
                { estado_sunat: rows[0].estado_sunat, mensaje_cdr: rows[0].mensaje_cdr }
            );

            return res.status(200).json({
                exito: true,
                mensaje: rows[0].mensaje_cdr || `Estado actualizado desde SUNAT: ${rows[0].estado_sunat}.`,
                comprobante: rows[0]
            });
        } catch (error) {
            console.error('Error al consultar estado CDR de comprobante en APIsPERU:', error);
            return res.status(500).json({
                exito: false,
                mensaje: error.message || 'No se pudo consultar el estado del comprobante en SUNAT.'
            });
        }
    },

    consultarRucPublico: async (req, res) => {
        try {
            const resultado = await consultarDatosRucSunat(pool, req.params.ruc);
            if (!resultado.valido) {
                return res.status(400).json({ exito: false, ...resultado });
            }
            return res.status(200).json({ exito: true, ...resultado });
        } catch (error) {
            console.error('Error al consultar RUC SUNAT:', error);
            return res.status(500).json({ exito: false, mensaje: 'No se pudo consultar el RUC en SUNAT.' });
        }
    },

    registrarAuditoriaDescarga: async (req, res) => {
        const ACCIONES_PERMITIDAS = new Set([
            'DESCARGAR_PDF_COMPROBANTE',
            'DESCARGAR_PDF_GRE',
            'VER_COMPROBANTE',
            'VER_GRE',
            'DESCARGAR_ZIP_MENSUAL'
        ]);

        try {
            const accion = String(req.body?.accion || '').trim().toUpperCase();
            if (!ACCIONES_PERMITIDAS.has(accion)) {
                return res.status(400).json({ exito: false, mensaje: 'Acción de auditoría no válida.' });
            }

            const idUsuario = req.usuario?.id_usuario || null;
            const soloCliente = Boolean(req.usuario?.facturacion_solo_cliente);
            const detalleInput = req.body?.detalle && typeof req.body.detalle === 'object'
                ? req.body.detalle
                : {};

            if (accion === 'DESCARGAR_ZIP_MENSUAL') {
                const payloadAud = {
                    periodo: String(detalleInput.periodo || '').slice(0, 7),
                    cantidad_comprobantes: Number(detalleInput.cantidad_comprobantes || 0),
                    cantidad_guias: Number(detalleInput.cantidad_guias || 0),
                    incluye_pdf: Boolean(detalleInput.incluye_pdf),
                    incluye_xml: Boolean(detalleInput.incluye_xml),
                    incluye_cdr: Boolean(detalleInput.incluye_cdr),
                    archivos_ok: Number(detalleInput.archivos_ok || 0),
                    archivos_error: Number(detalleInput.archivos_error || 0),
                    solo_cliente: soloCliente
                };
                await registrarAuditoria(pool, idUsuario, accion, 'comprobantes', null, null, payloadAud);
                return res.status(200).json({ exito: true });
            }

            const idRegistro = parseInt(req.body?.id_registro, 10);
            if (!idRegistro || Number.isNaN(idRegistro)) {
                return res.status(400).json({ exito: false, mensaje: 'ID de documento inválido.' });
            }

            if (accion === 'DESCARGAR_PDF_COMPROBANTE' || accion === 'VER_COMPROBANTE') {
                const resComp = await pool.query(`
                    SELECT c.id_comprobante, c.tipo_comprobante, c.serie, c.correlativo, c.id_ubicacion,
                           COALESCE(c.id_ubicacion, p.id_ubicacion) AS id_ubicacion_final,
                           COALESCE(c.cliente_numero_doc, cl_comp.numero_documento, cl.numero_documento, '') AS cliente_documento,
                           COALESCE(c.cliente_nombre, cl_comp.razon_social_o_nombre, cl.razon_social_o_nombre, '') AS nombre_cliente,
                           COALESCE(cl_comp.nombre_comercial, cl.nombre_comercial, '') AS cliente_comercial
                    FROM comprobantes c
                    LEFT JOIN pedidos p ON c.id_pedido = p.id_pedido
                    LEFT JOIN clientes cl ON p.id_cliente = cl.id_cliente
                    LEFT JOIN clientes cl_comp ON c.id_cliente = cl_comp.id_cliente
                    WHERE c.id_comprobante = $1
                `, [idRegistro]);
                if (resComp.rows.length === 0) {
                    return res.status(404).json({ exito: false, mensaje: 'Comprobante no encontrado.' });
                }
                const comp = resComp.rows[0];
                if (!usuarioPuedeVerComprobanteRow(req.usuario, comp)) {
                    return res.status(403).json({ exito: false, mensaje: 'No tienes permiso para acceder a este comprobante.' });
                }
                await registrarAuditoria(pool, idUsuario, accion, 'comprobantes', comp.id_comprobante, null, {
                    numero: `${comp.serie}-${String(comp.correlativo).padStart(8, '0')}`,
                    tipo_comprobante: comp.tipo_comprobante,
                    cliente_doc: comp.cliente_documento,
                    cliente_nombre: comp.nombre_cliente,
                    solo_cliente: soloCliente
                });
                return res.status(200).json({ exito: true });
            }

            const resGre = await pool.query(
                'SELECT id_gre, tipo_gre, serie, correlativo, destinatario_num_doc, destinatario_razon_social FROM guias_remision WHERE id_gre = $1',
                [idRegistro]
            );
            if (resGre.rows.length === 0) {
                return res.status(404).json({ exito: false, mensaje: 'Guía de Remisión no encontrada.' });
            }
            const gre = resGre.rows[0];
            if (!usuarioPuedeVerGreRow(req.usuario, gre)) {
                return res.status(403).json({ exito: false, mensaje: 'No tienes permiso para acceder a esta Guía de Remisión.' });
            }
            await registrarAuditoria(pool, idUsuario, accion, 'guias_remision', gre.id_gre, null, {
                numero: `${gre.serie}-${String(gre.correlativo).padStart(8, '0')}`,
                tipo_gre: gre.tipo_gre || 'REMITENTE',
                destinatario_doc: gre.destinatario_num_doc || '',
                destinatario_nombre: gre.destinatario_razon_social || '',
                solo_cliente: soloCliente
            });
            return res.status(200).json({ exito: true });
        } catch (error) {
            console.error('Error al registrar auditoría de descarga:', error);
            return res.status(500).json({ exito: false, mensaje: 'No se pudo registrar la auditoría.' });
        }
    },

};

module.exports = facturaController;
