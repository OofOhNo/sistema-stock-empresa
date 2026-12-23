/**
 * Política centralizada de acceso y filtrado por usuario en Facturación y Guías:
 * - Restringe por uno o varios RUCs y/o Razones Sociales cuando `facturacion_solo_cliente` está activo.
 * - Controla la visibilidad de Facturas (01), Boletas (03), Notas de Crédito (07) y Guías (GRE).
 */

function esAdminCentral(usuario) {
    return usuario?.nombre_rol === 'Admin Central' || usuario?.rol === 'Admin Central';
}

function normalizarDocumento(valor) {
    return String(valor ?? '').replace(/[^0-9]/g, '').trim();
}

function normalizarRazonSocial(valor) {
    return String(valor ?? '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
}

function limpiarTextoRazonSocial(valor) {
    return String(valor ?? '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 200);
}

/**
 * Normaliza un arreglo JSON de filtros `{ ruc, razon_social }`, con fallback a los campos legacy únicos.
 */
function normalizarFiltrosClientes(listaRaw, rucLegacy = '', razonLegacy = '') {
    let origen = [];
    if (Array.isArray(listaRaw)) {
        origen = listaRaw;
    } else if (typeof listaRaw === 'string' && listaRaw.trim().startsWith('[')) {
        try {
            const parsed = JSON.parse(listaRaw);
            if (Array.isArray(parsed)) origen = parsed;
        } catch {
            origen = [];
        }
    }

    const resultados = [];
    const vistos = new Set();

    const agregar = (rucVal, razonVal) => {
        const ruc = normalizarDocumento(rucVal);
        const razon_social = limpiarTextoRazonSocial(razonVal);
        if (!ruc && !razon_social) return;
        const clave = `${ruc}|${razon_social.toLowerCase()}`;
        if (vistos.has(clave)) return;
        vistos.add(clave);
        resultados.push({ ruc, razon_social });
    };

    for (const item of origen) {
        if (!item || typeof item !== 'object') continue;
        agregar(item.ruc ?? item.numero_documento, item.razon_social ?? item.nombre);
    }

    if (resultados.length === 0 && (rucLegacy || razonLegacy)) {
        agregar(rucLegacy, razonLegacy);
    }

    return resultados;
}

function obtenerPoliticaFacturacionUsuario(usuario = {}) {
    if (esAdminCentral(usuario)) {
        return {
            esAdmin: true,
            soloCliente: false,
            filtrosClientes: [],
            filtrosRuc: [],
            filtrosRazonSocial: [],
            filtroRuc: '',
            filtroRazonSocial: '',
            puedeVerFacturas: true,
            puedeVerBoletas: true,
            puedeVerNotasCredito: true,
            puedeVerGuias: true,
            puedeVerNotasPedido: true,
            puedeVerEstadoSunat: true,
            tiposComprobantePermitidos: ['01', '03', '07', '08']
        };
    }

    const soloCliente = Boolean(usuario.facturacion_solo_cliente);
    const filtrosClientes = normalizarFiltrosClientes(
        usuario.facturacion_filtros_clientes,
        usuario.facturacion_filtro_ruc,
        usuario.facturacion_filtro_razon_social
    );
    const filtrosRuc = Array.from(new Set(filtrosClientes.map((f) => f.ruc).filter(Boolean)));
    const filtrosRazonSocial = Array.from(
        new Set(filtrosClientes.map((f) => normalizarRazonSocial(f.razon_social)).filter(Boolean))
    );

    const puedeVerFacturas = usuario.puede_ver_facturas !== false;
    const puedeVerBoletas = usuario.puede_ver_boletas !== false;
    const puedeVerNotasCredito = usuario.puede_ver_notas_credito !== false;
    const puedeVerGuias = usuario.puede_ver_guias !== false;
    const puedeVerNotasPedido = usuario.puede_ver_notas_pedido !== false;
    const puedeVerEstadoSunat = usuario.puede_ver_estado_sunat !== false;

    const tiposComprobantePermitidos = [];
    if (puedeVerFacturas) {
        tiposComprobantePermitidos.push('01', '08');
    }
    if (puedeVerBoletas) {
        tiposComprobantePermitidos.push('03');
    }
    if (puedeVerNotasCredito) {
        tiposComprobantePermitidos.push('07');
    }

    return {
        esAdmin: false,
        soloCliente,
        filtrosClientes,
        filtrosRuc,
        filtrosRazonSocial,
        filtroRuc: filtrosRuc[0] || '',
        filtroRazonSocial: filtrosRazonSocial[0] || '',
        puedeVerFacturas,
        puedeVerBoletas,
        puedeVerNotasCredito,
        puedeVerGuias,
        puedeVerNotasPedido,
        puedeVerEstadoSunat,
        tiposComprobantePermitidos
    };
}

/**
 * Añade condiciones SQL a `conds` (mutando `params`) para filtrar comprobantes según
 * los permisos documentales, sede y restricción por una o varias empresas (RUC / Razón Social).
 */
function agregarFiltrosComprobanteSQL(
    usuario,
    {
        aliasComp = 'c',
        aliasPed = 'p',
        aliasCliPed = 'cl',
        aliasCliComp = 'cl_comp',
        params,
        conds
    }
) {
    const pol = obtenerPoliticaFacturacionUsuario(usuario);
    if (pol.esAdmin) return pol;

    if (pol.tiposComprobantePermitidos.length === 0) {
        conds.push('1 = 0');
        return pol;
    }

    params.push(pol.tiposComprobantePermitidos);
    conds.push(`${aliasComp}.tipo_comprobante = ANY($${params.length}::text[])`);

    if (pol.soloCliente) {
        const matchCliente = [];
        if (pol.filtrosRuc.length > 0) {
            params.push(pol.filtrosRuc);
            const idx = params.length;
            matchCliente.push(
                `REGEXP_REPLACE(COALESCE(${aliasComp}.cliente_numero_doc, ${aliasCliComp}.numero_documento, ${aliasCliPed}.numero_documento, ''), '[^0-9]', '', 'g') = ANY($${idx}::text[])`
            );
        }
        if (pol.filtrosRazonSocial.length > 0) {
            params.push(pol.filtrosRazonSocial);
            const idx = params.length;
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasComp}.cliente_nombre, ${aliasCliComp}.razon_social_o_nombre, ${aliasCliPed}.razon_social_o_nombre, '')), '\\s+', ' ', 'g')) = ANY($${idx}::text[])`
            );
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasCliComp}.nombre_comercial, ${aliasCliPed}.nombre_comercial, '')), '\\s+', ' ', 'g')) = ANY($${idx}::text[])`
            );
        }
        // Fail-closed: si no hay RUC ni razón social configurados, no exponer ningún comprobante ajeno
        conds.push(matchCliente.length > 0 ? `(${matchCliente.join(' OR ')})` : '1 = 0');
        return pol;
    }

    if (usuario?.puede_ver_otras_ubicaciones !== true && usuario?.id_ubicacion) {
        params.push(usuario.id_ubicacion);
        conds.push(`(${aliasPed}.id_ubicacion = $${params.length}::int OR ${aliasComp}.id_ubicacion = $${params.length}::int)`);
    }

    return pol;
}

function agregarFiltrosGreSQL(usuario, { aliasGre = 'g', params, conds }) {
    const pol = obtenerPoliticaFacturacionUsuario(usuario);
    if (pol.esAdmin) return pol;

    if (!pol.puedeVerGuias) {
        conds.push('1 = 0');
        return pol;
    }

    if (pol.soloCliente) {
        const matchCliente = [];
        if (pol.filtrosRuc.length > 0) {
            params.push(pol.filtrosRuc);
            matchCliente.push(
                `REGEXP_REPLACE(COALESCE(${aliasGre}.destinatario_num_doc, ''), '[^0-9]', '', 'g') = ANY($${params.length}::text[])`
            );
        }
        if (pol.filtrosRazonSocial.length > 0) {
            params.push(pol.filtrosRazonSocial);
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasGre}.destinatario_razon_social, '')), '\\s+', ' ', 'g')) = ANY($${params.length}::text[])`
            );
        }
        conds.push(matchCliente.length > 0 ? `(${matchCliente.join(' OR ')})` : '1 = 0');
    }

    return pol;
}

function agregarFiltrosNotaPedidoSQL(usuario, { aliasNp = 'np', aliasCli = 'cl', params, conds }) {
    const pol = obtenerPoliticaFacturacionUsuario(usuario);
    if (pol.esAdmin) return pol;

    if (pol.soloCliente) {
        const matchCliente = [];
        if (pol.filtrosRuc.length > 0) {
            params.push(pol.filtrosRuc);
            matchCliente.push(
                `REGEXP_REPLACE(COALESCE(${aliasNp}.cliente_documento, ${aliasCli}.numero_documento, ''), '[^0-9]', '', 'g') = ANY($${params.length}::text[])`
            );
        }
        if (pol.filtrosRazonSocial.length > 0) {
            params.push(pol.filtrosRazonSocial);
            const idx = params.length;
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasNp}.cliente_nombre, ${aliasCli}.razon_social_o_nombre, '')), '\\s+', ' ', 'g')) = ANY($${idx}::text[])`
            );
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasCli}.nombre_comercial, '')), '\\s+', ' ', 'g')) = ANY($${idx}::text[])`
            );
        }
        conds.push(matchCliente.length > 0 ? `(${matchCliente.join(' OR ')})` : '1 = 0');
        return pol;
    }

    if (usuario?.puede_ver_otras_ubicaciones !== true && usuario?.id_ubicacion) {
        params.push(usuario.id_ubicacion);
        conds.push(`${aliasNp}.id_ubicacion = $${params.length}::int`);
    }

    return pol;
}

function coincideClienteEnMemoria(pol, { doc, razon, comercial }) {
    if (!pol.soloCliente) return true;
    const docNorm = normalizarDocumento(doc);
    const razonNorm = normalizarRazonSocial(razon);
    const comNorm = normalizarRazonSocial(comercial);
    const coincideRuc = Boolean(docNorm && pol.filtrosRuc.includes(docNorm));
    const coincideRazon = Boolean(
        (razonNorm && pol.filtrosRazonSocial.includes(razonNorm)) ||
        (comNorm && pol.filtrosRazonSocial.includes(comNorm))
    );
    return coincideRuc || coincideRazon;
}

function usuarioPuedeVerComprobanteRow(usuario, row) {
    const pol = obtenerPoliticaFacturacionUsuario(usuario);
    if (pol.esAdmin) return true;
    if (!row || !pol.puedeVerNotasPedido) return false;
    const tipo = String(row.tipo_comprobante || '');
    if (!pol.tiposComprobantePermitidos.includes(tipo)) return false;

    if (pol.soloCliente) {
        return coincideClienteEnMemoria(pol, {
            doc: row.cliente_documento || row.cliente_numero_doc || row.documento_cliente,
            razon: row.nombre_cliente || row.cliente_nombre || row.razon_social_o_nombre,
            comercial: row.cliente_comercial || row.nombre_comercial
        });
    }

    if (usuario?.puede_ver_otras_ubicaciones !== true && usuario?.id_ubicacion) {
        const ubicRow = row.id_ubicacion_final ?? row.id_ubicacion;
        if (ubicRow && Number(ubicRow) !== Number(usuario.id_ubicacion)) {
            return false;
        }
    }
    return true;
}

function usuarioPuedeVerGreRow(usuario, row) {
    const pol = obtenerPoliticaFacturacionUsuario(usuario);
    if (pol.esAdmin) return true;
    if (!row || !pol.puedeVerGuias) return false;
    if (pol.soloCliente) {
        return coincideClienteEnMemoria(pol, {
            doc: row.destinatario_num_doc,
            razon: row.destinatario_razon_social,
            comercial: null
        });
    }
    return true;
}

function usuarioPuedeVerNotaPedidoRow(usuario, row) {
    const pol = obtenerPoliticaFacturacionUsuario(usuario);
    if (pol.esAdmin) return true;
    if (!row || !pol.puedeVerNotasPedido) return false;
    if (pol.soloCliente) {
        return coincideClienteEnMemoria(pol, {
            doc: row.cliente_documento || row.cliente_documento_bd,
            razon: row.cliente_nombre,
            comercial: row.nombre_comercial
        });
    }
    if (usuario?.puede_ver_otras_ubicaciones !== true && usuario?.id_ubicacion) {
        if (row.id_ubicacion && Number(row.id_ubicacion) !== Number(usuario.id_ubicacion)) {
            return false;
        }
    }
    return true;
}

/**
 * Fuerza modo solo lectura en servidor para cuentas con `facturacion_solo_cliente = true`,
 * incluso si el rol del usuario conserva marcado `puede_editar = true` por error.
 */
function bloquearClientesEscrituraFacturacion(req, res, next) {
    if (!esAdminCentral(req.usuario) && Boolean(req.usuario?.facturacion_solo_cliente)) {
        return res.status(403).json({
            exito: false,
            mensaje: 'Las cuentas de cliente son de solo lectura y no pueden emitir, modificar ni eliminar comprobantes o guías.'
        });
    }
    return next();
}

module.exports = {
    esAdminCentral,
    normalizarDocumento,
    normalizarRazonSocial,
    limpiarTextoRazonSocial,
    normalizarFiltrosClientes,
    obtenerPoliticaFacturacionUsuario,
    agregarFiltrosComprobanteSQL,
    agregarFiltrosGreSQL,
    agregarFiltrosNotaPedidoSQL,
    usuarioPuedeVerComprobanteRow,
    usuarioPuedeVerGreRow,
    usuarioPuedeVerNotaPedidoRow,
    bloquearClientesEscrituraFacturacion
};
