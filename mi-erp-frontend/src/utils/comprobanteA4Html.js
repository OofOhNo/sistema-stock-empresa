import { generarSvgQrString } from './qrSunat';
import { descargarHtmlComoPdf, escaparHtml, generarPdfBlobDesdeHtml, imprimirHtmlEnIframe } from './htmlPrint';
import { obtenerNombrePdfComprobante } from './nombreArchivoPdf';

const NOMBRES_TIPO = {
  '01': 'Factura Electrónica',
  '03': 'Boleta de Venta Electrónica',
  '07': 'Nota de Crédito Electrónica',
  '08': 'Nota de Débito Electrónica'
};

const LABELS_DOC_CLIENTE = {
  '6': 'RUC',
  '1': 'DNI',
  '4': 'Carnet Extranjería',
  '7': 'Pasaporte',
  '0': 'Sin Doc.'
};

function formatearFechaHoraLimaTexto(comprobante) {
  if (comprobante?.fecha_emision_lima_texto) {
    return comprobante.fecha_emision_lima_texto;
  }
  const fechaBase = comprobante?.fecha_emision || comprobante?.creado_en;
  if (!fechaBase) return '-';
  const d = new Date(fechaBase);
  if (Number.isNaN(d.getTime())) return String(fechaBase);
  return d.toLocaleString('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/**
 * Normaliza los campos fiscales del comprobante para vista previa A4 e impresión.
 */
export function construirModeloComprobanteA4(comprobante = {}, emisor = {}, items = [], { esBorrador = false } = {}) {
  const tipo = String(comprobante.tipo_comprobante || '01');
  const tipoLabel = NOMBRES_TIPO[tipo] || `Comprobante (${tipo})`;
  const numeroCompleto = esBorrador
    ? `${comprobante.serie || (tipo === '03' ? 'B001' : tipo === '07' ? 'FC01' : 'F001')}-BORRADOR`
    : `${comprobante.serie || 'F001'}-${String(comprobante.correlativo || 0).padStart(8, '0')}`;
  const rucEmisor = emisor?.ruc_emisor || '20608725394';
  const razonSocialEmisor = emisor?.razon_social || 'PROCESOS CARNICOS SOCIEDAD ANONIMA CERRADA';
  const nombreComercialEmisor = emisor?.nombre_comercial || 'PROCESOS CÁRNICOS S.A.C.';
  const direccionEmisor = emisor?.direccion_fiscal || 'Arequipa / Lima - Perú';
  const ubigeoTexto = [emisor?.distrito, emisor?.provincia, emisor?.departamento].filter(Boolean).join(' - ');

  const total = Number(comprobante.monto_total || 0);
  const igv = Number(comprobante.monto_igv ?? (total - total / 1.18));
  const gravada = Number(
    comprobante.monto_gravada !== undefined && comprobante.monto_gravada !== null
      ? comprobante.monto_gravada
      : (total / 1.18)
  );
  const exonerada = Number(comprobante.monto_exonerada || 0);
  const inafecta = Number(comprobante.monto_inafecta || 0);

  const clienteTipoDoc = String(comprobante.cliente_tipo_doc || comprobante.tipo_documento_cliente || '6');
  const clienteDocLabel = LABELS_DOC_CLIENTE[clienteTipoDoc] || 'Doc.';
  const clienteDocNum = comprobante.cliente_documento || comprobante.documento_cliente || comprobante.cliente_numero_doc || '-';
  const clienteNombre = comprobante.nombre_cliente || comprobante.cliente_nombre || 'CLIENTE GENERAL';
  const clienteDireccion = comprobante.cliente_direccion || comprobante.direccion_cliente || '-';

  const qrContenido =
    comprobante.cadena_qr ||
    `${rucEmisor}|${tipo}|${comprobante.serie || ''}|${String(comprobante.correlativo || 0).padStart(8, '0')}|${igv.toFixed(2)}|${total.toFixed(2)}|${comprobante.fecha_emision_lima || ''}|${clienteTipoDoc}|${clienteDocNum}|${comprobante.codigo_hash || ''}|`;

  const itemsNormalizados = (Array.isArray(items) ? items : []).map((it, idx) => {
    const cantidadNum = Number(it.cantidad ?? it.peso ?? 1);
    const unidadCod = String(it.codigo_unidad_sunat || it.codigo_unidad || '').toUpperCase();
    const unidadDesc =
      unidadCod === 'KGM' || String(it.unidad_medida || '').toLowerCase().includes('kilo')
        ? 'kg'
        : (unidadCod === 'NIU' ? 'und' : (it.simbolo_unidad || it.unidad_medida || 'und'));
    return {
      nro: idx + 1,
      codigo: it.sku || it.codigo || (it.id_producto ? `P-${it.id_producto}` : '-'),
      descripcion: it.descripcion || it.nombre || 'Producto / Servicio',
      unidad: unidadDesc,
      cantidadTexto: Number.isFinite(cantidadNum)
        ? `${Number.isInteger(cantidadNum) ? cantidadNum : cantidadNum.toFixed(2)} ${unidadDesc}`
        : String(it.peso ? `${it.peso} kg` : (it.cantidad || '1')),
      pesoKg: Number(it.peso || 0),
      precioUnit: Number(it.precio_unitario || 0),
      subtotal: Number(it.subtotal || 0)
    };
  });

  return {
    tipo,
    tipoLabel,
    numeroCompleto,
    rucEmisor,
    razonSocialEmisor,
    nombreComercialEmisor,
    direccionEmisor,
    ubigeoTexto,
    sedeNombre: comprobante.nombre_ubicacion || 'Principal',
    fechaTexto: formatearFechaHoraLimaTexto(comprobante),
    formaPago: comprobante.forma_pago || 'CONTADO',
    diasCredito: Number(comprobante.dias_credito || 0),
    fechaVencimiento: comprobante.fecha_vencimiento_iso || null,
    cantidadCuotas: Number(comprobante.cantidad_cuotas || 1),
    aplicaDetraccion: Boolean(comprobante.aplica_detraccion),
    porcentajeDetraccion: Number(comprobante.porcentaje_detraccion || 0),
    montoDetraccion: Number(comprobante.monto_detraccion || 0),
    cuentaDetraccion: emisor?.detraccion_cuenta_bn || '',
    clienteNombre,
    clienteDocLabel,
    clienteDocNum,
    clienteDireccion,
    pesoTotal: comprobante.peso_total ? Number(comprobante.peso_total) : null,
    refSerie: comprobante.ref_serie || null,
    refCorrelativo: comprobante.ref_correlativo || null,
    motivoNc: comprobante.descripcion_motivo_nc || null,
    estadoSunat: comprobante.estado_sunat || 'ACEPTADO',
    modoEmision: comprobante.modo_emision || 'DEMO_NUBEFACT',
    mensajeCdr: comprobante.mensaje_cdr || '',
    codigoHash: comprobante.codigo_hash || '',
    montoEnLetras: comprobante.monto_en_letras || '',
    qrContenido,
    gravada,
    exonerada,
    inafecta,
    igv,
    total,
    itemsNormalizados
  };
}

/**
 * Construye un documento HTML A4 completo y sin recortes de modal para Facturas,
 * Boletas de Venta y Notas de Crédito electrónicas.
 */
export function construirHtmlComprobanteA4(comprobante, emisor = {}, items = [], { esBorrador = false } = {}) {
  const m = construirModeloComprobanteA4(comprobante, emisor, items, { esBorrador });
  const qrSvg = generarSvgQrString(m.qrContenido, 108);
  const baseUrl = window.location.origin;
  const nombreArchivo = obtenerNombrePdfComprobante(comprobante, esBorrador);

  const filasHtml = m.itemsNormalizados.map((it) => `
    <tr>
      <td class="c">${it.nro}</td>
      <td class="mono c">${escaparHtml(it.codigo)}</td>
      <td>${escaparHtml(it.descripcion)}</td>
      <td class="c">${escaparHtml(it.unidad.toUpperCase())}</td>
      <td class="r mono">${Number(it.cantidadTexto.split(' ')[0] || 0).toFixed(it.unidad === 'und' && Number.isInteger(Number(it.cantidadTexto.split(' ')[0])) ? 0 : 2)}</td>
      <td class="r mono">${it.pesoKg > 0 ? `${it.pesoKg.toFixed(2)} kg` : '-'}</td>
      <td class="r mono">S/ ${it.precioUnit.toFixed(2)}</td>
      <td class="r mono bold">S/ ${it.subtotal.toFixed(2)}</td>
    </tr>
  `).join('');

  const esDemo = m.modoEmision !== 'APISPERU' && m.modoEmision !== 'NUBEFACT_REAL';

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escaparHtml(nombreArchivo)}</title>
  <style>
    @font-face {
      font-family: 'Berg Regular';
      src: url('${baseUrl}/fonts/Berg_Regular_400.ttf') format('truetype');
      font-weight: 400;
      font-style: normal;
    }
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: #ffffff;
      color: #0f172a;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11px;
      line-height: 1.42;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet-layout {
      width: 100%;
      border-collapse: collapse;
    }
    .sheet-layout > thead > tr > td,
    .sheet-layout > tfoot > tr > td {
      height: 11mm;
      border: none;
      padding: 0;
    }
    .sheet-layout > tbody > tr > td {
      padding: 0 13mm;
      border: none;
      vertical-align: top;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: stretch;
      gap: 14px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 12px;
    }
    .emisor {
      display: flex;
      align-items: center;
      gap: 12px;
      flex: 1;
    }
    .emisor img {
      height: 68px;
      width: auto;
      object-fit: contain;
    }
    .emisor-brand {
      font-family: 'Berg Regular', Arial, Helvetica, sans-serif;
      font-size: 20px;
      font-weight: 400;
      color: #0f172a;
      letter-spacing: 0.4px;
      line-height: 1.15;
    }
    .emisor-sub {
      font-size: 10.5px;
      font-weight: 700;
      color: #334155;
      margin-top: 2px;
    }
    .emisor-meta {
      font-size: 9.5px;
      color: #475569;
      margin-top: 2px;
    }
    .ruc-box {
      width: 235px;
      border: 2px solid #0f172a;
      border-radius: 6px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      justify-content: center;
      text-align: center;
      flex-shrink: 0;
    }
    .ruc-box .ruc-line {
      padding: 6px 10px;
      font-weight: 800;
      font-size: 11.5px;
      background: #ffffff;
    }
    .ruc-box .tipo-line {
      padding: 6px 10px;
      background: #0f172a;
      color: #ffffff;
      font-weight: 800;
      font-size: 10.5px;
      letter-spacing: 0.5px;
      text-transform: uppercase;
    }
    .ruc-box .num-line {
      padding: 7px 10px;
      font-family: 'Courier New', monospace;
      font-size: 14px;
      font-weight: 900;
      color: #0f172a;
      background: #f8fafc;
      white-space: nowrap;
    }
    .draft-banner {
      background: #fef3c7;
      border: 1.5px solid #d97706;
      color: #92400e;
      font-weight: 800;
      font-size: 10.5px;
      text-align: center;
      padding: 6px 10px;
      border-radius: 6px;
      margin-bottom: 10px;
      letter-spacing: 0.4px;
    }
    .info-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      background: #f8fafc;
      padding: 9px 12px;
      margin-bottom: 12px;
      display: grid;
      grid-template-columns: 1.35fr 1fr;
      gap: 4px 16px;
      font-size: 10.5px;
    }
    .info-box .full { grid-column: 1 / -1; }
    .items-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
    }
    .items-table th {
      background: #0f172a;
      color: #ffffff;
      font-size: 9.5px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      padding: 7px 6px;
      border: 1px solid #0f172a;
      text-align: left;
    }
    .items-table td {
      padding: 6px;
      border: 1px solid #cbd5e1;
      font-size: 10.5px;
      vertical-align: top;
    }
    .items-table tr:nth-child(even) td { background: #f8fafc; }
    .c { text-align: center !important; }
    .r { text-align: right !important; }
    .mono { font-family: 'Courier New', monospace; }
    .bold { font-weight: 700; }
    .bottom-grid {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .left-notes {
      flex: 1;
      display: flex;
      gap: 12px;
      align-items: flex-start;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 9px 11px;
      background: #ffffff;
    }
    .qr-wrap { flex-shrink: 0; }
    .notes-text { font-size: 9.5px; color: #334155; }
    .letras-line {
      font-size: 10.5px;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 5px;
      padding-bottom: 4px;
      border-bottom: 1px dashed #cbd5e1;
    }
    .totals-box {
      width: 240px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      overflow: hidden;
      flex-shrink: 0;
      background: #f8fafc;
    }
    .tot-row {
      display: flex;
      justify-content: space-between;
      padding: 5px 10px;
      border-bottom: 1px solid #e2e8f0;
      font-size: 10.5px;
    }
    .tot-row.final {
      background: #0f172a;
      color: #ffffff;
      font-size: 12.5px;
      font-weight: 900;
      border-bottom: none;
      padding: 7px 10px;
    }
    .legal-footer {
      margin-top: 12px;
      padding-top: 8px;
      border-top: 1px solid #cbd5e1;
      font-size: 9px;
      color: #64748b;
      text-align: center;
    }
  </style>
</head>
<body>
  <table class="sheet-layout">
    <thead><tr><td></td></tr></thead>
    <tfoot><tr><td></td></tr></tfoot>
    <tbody>
      <tr>
        <td>
          ${esBorrador ? '<div class="draft-banner">VISTA PREVIA BORRADOR — COMPROBANTE SIN EMITIR NI ENVIAR A SUNAT</div>' : ''}
          <div class="header">
            <div class="emisor">
              <img src="${baseUrl}/brand/logo-color-claro.png" alt="${escaparHtml(m.nombreComercialEmisor)}" />
              <div>
                <div class="emisor-brand">${escaparHtml(m.nombreComercialEmisor)}</div>
                <div class="emisor-sub">${escaparHtml(m.razonSocialEmisor)}</div>
                <div class="emisor-meta">${escaparHtml(m.direccionEmisor)}${m.ubigeoTexto ? ` · ${escaparHtml(m.ubigeoTexto)}` : ''}</div>
                <div class="emisor-meta">Sede de emisión: ${escaparHtml(m.sedeNombre)}</div>
              </div>
            </div>
            <div class="ruc-box">
              <div class="ruc-line">R.U.C. N° ${escaparHtml(m.rucEmisor)}</div>
              <div class="tipo-line">${escaparHtml(m.tipoLabel)}</div>
              <div class="num-line">${escaparHtml(m.numeroCompleto)}</div>
            </div>
          </div>

          <div class="info-box">
            <div><strong>Cliente / Razón Social:</strong> ${escaparHtml(m.clienteNombre)}</div>
            <div><strong>Fecha de Emisión:</strong> ${escaparHtml(m.fechaTexto)}</div>
            <div><strong>${escaparHtml(m.clienteDocLabel)}:</strong> <span class="mono">${escaparHtml(m.clienteDocNum)}</span></div>
            <div><strong>Moneda:</strong> SOLES (PEN) &nbsp;|&nbsp; <strong>Pago:</strong> ${escaparHtml(m.formaPago)}${m.formaPago === 'CREDITO' && m.diasCredito ? ` (${m.diasCredito} días)` : ''}</div>
            <div class="full"><strong>Dirección:</strong> ${escaparHtml(m.clienteDireccion)}</div>
            ${m.pesoTotal ? `<div><strong>Peso Bruto Total:</strong> <span class="mono">${m.pesoTotal.toFixed(2)} kg</span></div>` : ''}
            ${m.fechaVencimiento ? `<div><strong>Vencimiento Crédito:</strong> <span class="mono">${escaparHtml(m.fechaVencimiento)}</span> (${m.cantidadCuotas} cuota${m.cantidadCuotas > 1 ? 's' : ''})</div>` : ''}
            ${m.refSerie ? `<div class="full"><strong>Documento de Referencia:</strong> ${escaparHtml(m.refSerie)}-${escaparHtml(String(m.refCorrelativo || '').padStart(8, '0'))}${m.motivoNc ? ` · Motivo: ${escaparHtml(m.motivoNc)}` : ''}</div>` : ''}
            ${m.aplicaDetraccion ? `<div class="full"><strong>Operación sujeta al SPOT (Detracción ${m.porcentajeDetraccion}%):</strong> S/ ${m.montoDetraccion.toFixed(2)}${m.cuentaDetraccion ? ` · Cuenta BN: ${escaparHtml(m.cuentaDetraccion)}` : ''}</div>` : ''}
          </div>

          <table class="items-table">
            <thead>
              <tr>
                <th class="c" style="width:30px;">Item</th>
                <th class="c" style="width:66px;">Código</th>
                <th>Descripción</th>
                <th class="c" style="width:46px;">Und.</th>
                <th class="r" style="width:52px;">Cant.</th>
                <th class="r" style="width:64px;">Peso</th>
                <th class="r" style="width:74px;">P. Unit</th>
                <th class="r" style="width:80px;">Importe</th>
              </tr>
            </thead>
            <tbody>
              ${filasHtml || '<tr><td colspan="8" class="c">Sin ítems registrados</td></tr>'}
            </tbody>
          </table>

          <div class="bottom-grid">
            <div class="left-notes">
              <div class="qr-wrap">${qrSvg}</div>
              <div class="notes-text">
                ${m.montoEnLetras ? `<div class="letras-line">${escaparHtml(m.montoEnLetras)}</div>` : ''}
                ${m.codigoHash ? `<div><strong>Resumen Hash:</strong> <span class="mono">${escaparHtml(m.codigoHash)}</span></div>` : ''}
                <div><strong>Estado SUNAT:</strong> ${esBorrador ? 'BORRADOR (VISTA PREVIA)' : `${escaparHtml(m.estadoSunat)}${esDemo ? ' (Modo Demo Sandbox)' : ''}`}</div>
                ${m.mensajeCdr ? `<div><strong>Constancia (CDR):</strong> ${escaparHtml(m.mensajeCdr)}</div>` : ''}
              </div>
            </div>

            <div class="totals-box">
              <div class="tot-row"><span>Op. Gravada</span><span class="mono">S/ ${m.gravada.toFixed(2)}</span></div>
              ${m.exonerada > 0 ? `<div class="tot-row"><span>Op. Exonerada</span><span class="mono">S/ ${m.exonerada.toFixed(2)}</span></div>` : ''}
              ${m.inafecta > 0 ? `<div class="tot-row"><span>Op. Inafecta</span><span class="mono">S/ ${m.inafecta.toFixed(2)}</span></div>` : ''}
              <div class="tot-row"><span>I.G.V. (18%)</span><span class="mono">S/ ${m.igv.toFixed(2)}</span></div>
              <div class="tot-row final"><span>IMPORTE TOTAL</span><span class="mono">S/ ${m.total.toFixed(2)}</span></div>
            </div>
          </div>

          <div class="legal-footer">
            Representación impresa de la ${escaparHtml(m.tipoLabel)} emitida electrónicamente${esDemo ? ' en entorno de pruebas Sandbox' : ' y autorizada ante la SUNAT'}.
          </div>
        </td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;
}

/**
 * Envía el comprobante A4 limpio a la impresora mediante un iframe oculto.
 */
export async function imprimirComprobanteA4(comprobante, emisor = {}, items = [], iframeRef = null, { esBorrador = false } = {}) {
  const html = construirHtmlComprobanteA4(comprobante, emisor, items, { esBorrador });
  const nombreArchivo = obtenerNombrePdfComprobante(comprobante, esBorrador);
  await imprimirHtmlEnIframe(html, iframeRef, nombreArchivo);
  return nombreArchivo;
}

/**
 * Genera y descarga directamente un PDF A4 del comprobante con su nomenclatura oficial.
 */
export async function descargarComprobantePdf(comprobante, emisor = {}, items = [], { esBorrador = false } = {}) {
  const html = construirHtmlComprobanteA4(comprobante, emisor, items, { esBorrador });
  const nombreArchivo = obtenerNombrePdfComprobante(comprobante, esBorrador);
  return descargarHtmlComoPdf(html, nombreArchivo);
}

/**
 * Genera el Blob PDF A4 del comprobante (reutilizado por el empaquetado mensual ZIP).
 */
export async function generarPdfBlobComprobante(comprobante, emisor = {}, items = [], { esBorrador = false } = {}) {
  const html = construirHtmlComprobanteA4(comprobante, emisor, items, { esBorrador });
  const nombreBase = obtenerNombrePdfComprobante(comprobante, esBorrador);
  const blob = await generarPdfBlobDesdeHtml(html);
  return { blob, filename: `${nombreBase}.pdf` };
}
