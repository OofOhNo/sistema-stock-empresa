/**
 * Política centralizada de acceso y filtrado por usuario en Facturación y Guías:
 * - Restringe por RUC y/o Razón Social cuando `facturacion_solo_cliente` está activo.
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

function obtenerPoliticaFacturacionUsuario(usuario = {}) {
    if (esAdminCentral(usuario)) {
        return {
            esAdmin: true,
            soloCliente: false,
            filtroRuc: '',
            filtroRazonSocial: '',
            puedeVerFacturas: true,
            puedeVerBoletas: true,
            puedeVerNotasCredito: true,
            puedeVerGuias: true,
            tiposComprobantePermitidos: ['01', '03', '07', '08']
        };
    }

    const soloCliente = Boolean(usuario.facturacion_solo_cliente);
    const filtroRuc = normalizarDocumento(usuario.facturacion_filtro_ruc);
    const filtroRazonSocial = normalizarRazonSocial(usuario.facturacion_filtro_razon_social);
    const puedeVerFacturas = usuario.puede_ver_facturas !== false;
    const puedeVerBoletas = usuario.puede_ver_boletas !== false;
    const puedeVerNotasCredito = usuario.puede_ver_notas_credito !== false;
    const puedeVerGuias = usuario.puede_ver_guias !== false;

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
        filtroRuc,
        filtroRazonSocial,
        puedeVerFacturas,
        puedeVerBoletas,
        puedeVerNotasCredito,
        puedeVerGuias,
        tiposComprobantePermitidos
    };
}

/**
 * Añade condiciones SQL a `conds` (mutando `params`) para filtrar comprobantes según
 * los permisos documentales, sede y restricción por cliente (RUC / Razón Social).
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
        if (pol.filtroRuc) {
            params.push(pol.filtroRuc);
            const idx = params.length;
            matchCliente.push(
                `REGEXP_REPLACE(COALESCE(${aliasComp}.cliente_numero_doc, ${aliasCliComp}.numero_documento, ${aliasCliPed}.numero_documento, ''), '[^0-9]', '', 'g') = $${idx}`
            );
        }
        if (pol.filtroRazonSocial) {
            params.push(pol.filtroRazonSocial);
            const idx = params.length;
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasComp}.cliente_nombre, ${aliasCliComp}.razon_social_o_nombre, ${aliasCliPed}.razon_social_o_nombre, '')), '\\s+', ' ', 'g')) = $${idx}`
            );
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasCliComp}.nombre_comercial, ${aliasCliPed}.nombre_comercial, '')), '\\s+', ' ', 'g')) = $${idx}`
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
        if (pol.filtroRuc) {
            params.push(pol.filtroRuc);
            matchCliente.push(
                `REGEXP_REPLACE(COALESCE(${aliasGre}.destinatario_num_doc, ''), '[^0-9]', '', 'g') = $${params.length}`
            );
        }
        if (pol.filtroRazonSocial) {
            params.push(pol.filtroRazonSocial);
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasGre}.destinatario_razon_social, '')), '\\s+', ' ', 'g')) = $${params.length}`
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
        if (pol.filtroRuc) {
            params.push(pol.filtroRuc);
            matchCliente.push(
                `REGEXP_REPLACE(COALESCE(${aliasNp}.cliente_documento, ${aliasCli}.numero_documento, ''), '[^0-9]', '', 'g') = $${params.length}`
            );
        }
        if (pol.filtroRazonSocial) {
            params.push(pol.filtroRazonSocial);
            const idx = params.length;
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasNp}.cliente_nombre, ${aliasCli}.razon_social_o_nombre, '')), '\\s+', ' ', 'g')) = $${idx}`
            );
            matchCliente.push(
                `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${aliasCli}.nombre_comercial, '')), '\\s+', ' ', 'g')) = $${idx}`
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
    const coincideRuc = Boolean(pol.filtroRuc && docNorm && docNorm === pol.filtroRuc);
    const coincideRazon = Boolean(
        pol.filtroRazonSocial &&
        ((razonNorm && razonNorm === pol.filtroRazonSocial) ||
         (comNorm && comNorm === pol.filtroRazonSocial))
    );
    return coincideRuc || coincideRazon;
}

function usuarioPuedeVerComprobanteRow(usuario, row) {
    const pol = obtenerPoliticaFacturacionUsuario(usuario);
    if (pol.esAdmin) return true;
    if (!row) return false;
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
    if (!row) return false;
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

module.exports = {
    esAdminCentral,
    normalizarDocumento,
    normalizarRazonSocial,
    obtenerPoliticaFacturacionUsuario,
    agregarFiltrosComprobanteSQL,
    agregarFiltrosGreSQL,
    agregarFiltrosNotaPedidoSQL,
    usuarioPuedeVerComprobanteRow,
    usuarioPuedeVerGreRow,
    usuarioPuedeVerNotaPedidoRow
};
