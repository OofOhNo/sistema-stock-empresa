import { generarSvgQrString } from './qrSunat';
import { descargarHtmlComoPdf, escaparHtml, generarPdfBlobDesdeHtml, imprimirHtmlEnIframe } from './htmlPrint';
import { obtenerNombrePdfGre } from './nombreArchivoPdf';

function formatearFechaGreLima(guia = {}) {
  if (guia.fecha_emision_lima_texto) return guia.fecha_emision_lima_texto;
  if (!guia.fecha_emision) return 'Por emitir (Vista previa)';
  const d = new Date(guia.fecha_emision);
  if (Number.isNaN(d.getTime())) return String(guia.fecha_emision);
  return d.toLocaleString('es-PE', { timeZone: 'America/Lima' });
}

/**
 * Construye el documento HTML A4 completo para Guía de Remisión Electrónica (emitida o borrador)
 * manteniendo el número `N° T001-00000003` en una sola línea sin saltos ni encabezados del navegador.
 */
export function construirHtmlGreA4(guia = {}, emisor = {}, { esBorrador = false } = {}) {
  const rucEmisor = emisor.ruc_emisor || '20608725394';
  const razonSocialEmisor = emisor.razon_social || 'PROCESOS CARNICOS SOCIEDAD ANONIMA CERRADA';
  const numeroGre = esBorrador
    ? `${guia.serie || 'T001'}-BORRADOR`
    : (guia.numero_gre || `${guia.serie || 'T001'}-${String(guia.correlativo || 0).padStart(8, '0')}`);

  const qrSvg = generarSvgQrString(
    guia.cadena_qr || `${rucEmisor}|09|${guia.serie || 'T001'}|${guia.correlativo || 0}`,
    115
  );
  const bienes = Array.isArray(guia.bienes_json) ? guia.bienes_json : [];
  const fechaEmisionStr = formatearFechaGreLima(guia);
  const nombrePdf = obtenerNombrePdfGre(guia, esBorrador);
  const baseUrl = window.location.origin;

  const filasBienes = bienes.map((b, i) => `
    <tr>
      <td style="text-align:center;">${i + 1}</td>
      <td style="text-align:center;">${b.bien_normalizado ? 'Sí' : 'No'}</td>
      <td>${escaparHtml(b.codigo_bien || '-')}</td>
      <td>${escaparHtml(b.codigo_sunat || '-')}</td>
      <td>${escaparHtml(b.descripcion || '')}</td>
      <td style="text-align:center;">${escaparHtml(b.codigo_unidad_sunat || b.unidad_medida || 'KGM')}</td>
      <td style="text-align:right;font-weight:bold;font-family:'Courier New',monospace;">${Number(b.cantidad || 0).toFixed(2)}</td>
    </tr>
  `).join('');

  const facturaRef = guia.factura_serie
    ? `Factura ${guia.factura_serie}-${String(guia.factura_correlativo || 0).padStart(8, '0')}`
    : (guia.documento_relacionado_serie
      ? `${guia.documento_relacionado_tipo === '03' ? 'Boleta' : 'Factura'} ${guia.documento_relacionado_serie}-${String(guia.documento_relacionado_numero || 0).padStart(8, '0')}`
      : '');

  const esPublico = String(guia.modalidad_traslado || '').toLowerCase().includes('público')
    || String(guia.modalidad_traslado || '').toLowerCase().includes('publico');

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escaparHtml(nombrePdf)}</title>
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
      line-height: 1.44;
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
    .header {
      display: flex;
      justify-content: space-between;
      align-items: stretch;
      gap: 14px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 12px;
    }
    .emisor-wrap {
      display: flex;
      align-items: center;
      gap: 12px;
      flex: 1;
      min-width: 0;
    }
    .emisor-wrap img {
      height: 66px;
      width: auto;
      object-fit: contain;
      flex-shrink: 0;
    }
    .emisor-title {
      font-family: 'Berg Regular', Arial, Helvetica, sans-serif;
      font-size: 19px;
      font-weight: 400;
      letter-spacing: 0.5px;
      color: #0f172a;
      line-height: 1.15;
    }
    .title-box {
      min-width: 245px;
      flex-shrink: 0;
      border: 2px solid #0f172a;
      padding: 10px 16px;
      text-align: center;
      border-radius: 6px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      background: #ffffff;
    }
    .title-box .t-top {
      font-weight: 800;
      font-size: 10.5px;
      letter-spacing: 0.4px;
      color: #334155;
    }
    .title-box .t-sub {
      font-weight: 800;
      font-size: 11.5px;
      margin-top: 2px;
      color: #0f172a;
    }
    .title-box .t-num {
      font-family: 'Courier New', monospace;
      font-size: 15px;
      font-weight: 900;
      margin-top: 6px;
      color: #0f172a;
      white-space: nowrap;
      word-break: keep-all;
    }
    .sec {
      margin-bottom: 12px;
      line-height: 1.5;
    }
    .sec-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      background: #f8fafc;
      padding: 9px 12px;
      margin-bottom: 12px;
    }
    .sec-title {
      font-weight: 800;
      text-transform: uppercase;
      font-size: 10.5px;
      color: #0f172a;
      border-bottom: 1px solid #cbd5e1;
      margin-bottom: 6px;
      padding-bottom: 3px;
      letter-spacing: 0.3px;
    }
    .items-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 6px;
    }
    .items-table th {
      background: #0f172a;
      color: #ffffff;
      font-size: 9.5px;
      text-transform: uppercase;
      letter-spacing: 0.35px;
      padding: 6px 7px;
      border: 1px solid #0f172a;
      text-align: left;
    }
    .items-table td {
      border: 1px solid #cbd5e1;
      padding: 6px 7px;
      font-size: 10.5px;
      vertical-align: top;
    }
    .items-table tr:nth-child(even) td { background: #f8fafc; }
    .qr-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      margin-top: 16px;
      padding-top: 10px;
      border-top: 1px solid #cbd5e1;
      page-break-inside: avoid;
      break-inside: avoid;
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
          ${esBorrador ? '<div class="draft-banner">VISTA PREVIA BORRADOR — GUÍA DE REMISIÓN SIN EMITIR NI ENVIAR A SUNAT</div>' : ''}
          <div class="header">
            <div class="emisor-wrap">
              <img src="${baseUrl}/brand/logo-color-claro.png" alt="PROCESOS CÁRNICOS S.A.C." />
              <div>
                <div class="emisor-title">${escaparHtml(razonSocialEmisor)}</div>
                <div style="margin-top:4px;font-size:11px;">RUC: <b>${escaparHtml(rucEmisor)}</b></div>
                <div style="margin-top:2px;color:#475569;font-size:10px;">${escaparHtml(guia.punto_partida_direccion || emisor.direccion_fiscal || '')}</div>
              </div>
            </div>
            <div class="title-box">
              <div class="t-top">GUÍA DE REMISIÓN ELECTRÓNICA</div>
              <div class="t-sub">${escaparHtml(guia.tipo_gre || 'REMITENTE')}</div>
              <div class="t-num">N° ${escaparHtml(numeroGre)}</div>
            </div>
          </div>

          <div class="sec-box">
            <div><b>Fecha y hora de emisión:</b> ${escaparHtml(fechaEmisionStr)}</div>
            <div><b>Fecha de inicio de traslado:</b> ${escaparHtml(guia.fecha_inicio_traslado_iso || guia.fecha_inicio_traslado || '-')}</div>
            <div><b>Punto de Partida:</b> ${guia.punto_partida_ubigeo ? `(${escaparHtml(guia.punto_partida_ubigeo)}) ` : ''}${escaparHtml(guia.punto_partida_direccion || '-')}</div>
            <div><b>Punto de Llegada:</b> ${guia.punto_llegada_ubigeo ? `(${escaparHtml(guia.punto_llegada_ubigeo)}) ` : ''}${escaparHtml(guia.punto_llegada_direccion || '-')}</div>
            <div><b>Motivo de Traslado:</b> ${escaparHtml(guia.motivo_traslado || 'Venta')}</div>
            ${facturaRef ? `<div><b>Comprobante Asociado:</b> ${escaparHtml(facturaRef)}</div>` : ''}
          </div>

          <div class="sec">
            <div class="sec-title">Datos del Destinatario</div>
            <div><b>Apellidos y nombres / Razón Social:</b> ${escaparHtml(guia.destinatario_razon_social || '-')}</div>
            <div><b>Tipo y número de documento:</b> ${guia.destinatario_tipo_doc === '6' ? 'RUC' : (guia.destinatario_tipo_doc === '1' ? 'DNI' : 'DOC')} ${escaparHtml(guia.destinatario_num_doc || '-')}</div>
          </div>

          <div class="sec">
            <div class="sec-title">Datos de los Bienes a Transportar</div>
            <table class="items-table">
              <thead>
                <tr>
                  <th style="text-align:center;width:30px;">N°</th>
                  <th style="text-align:center;width:54px;">Norm.</th>
                  <th style="width:74px;">Cód. Bien</th>
                  <th style="width:74px;">Cód. SUNAT</th>
                  <th>Descripción Detallada</th>
                  <th style="text-align:center;width:56px;">Und.</th>
                  <th style="text-align:right;width:72px;">Cantidad</th>
                </tr>
              </thead>
              <tbody>${filasBienes || '<tr><td colspan="7" style="text-align:center;">Sin bienes registrados</td></tr>'}</tbody>
            </table>
            <div style="margin-top:8px;">
              <b>Unidad de Medida del Peso Bruto:</b> ${escaparHtml(guia.unidad_peso_bruto || 'KGM')} &nbsp;&nbsp;|&nbsp;&nbsp;
              <b>Peso Bruto Total de la Carga:</b> <span style="font-family:'Courier New',monospace;font-weight:900;">${Number(guia.peso_bruto_total || 0).toFixed(2)}</span>
              ${guia.numero_de_bultos ? `&nbsp;&nbsp;|&nbsp;&nbsp; <b>Bultos:</b> ${Number(guia.numero_de_bultos)}` : ''}
            </div>
          </div>

          <div class="sec-box">
            <div class="sec-title">Datos del Traslado</div>
            <div><b>Modalidad de Traslado:</b> ${escaparHtml(guia.modalidad_traslado || 'Privado')}</div>
            ${esPublico ? `
              <div><b>Transportista:</b> ${escaparHtml(guia.transportista_razon_social || '-')} | RUC: ${escaparHtml(guia.transportista_ruc || '-')} | MTC: ${escaparHtml(guia.transportista_nro_mtc || '-')}</div>
            ` : `
              <div><b>Vehículo(s) Placa N°:</b> ${escaparHtml(guia.vehiculo_placa || '-')}</div>
              <div><b>Conductor(es):</b> ${escaparHtml(guia.conductor_nombres || '-')} | Doc: ${escaparHtml(guia.conductor_num_doc || '-')} | Licencia: ${escaparHtml(guia.conductor_licencia || '-')}</div>
            `}
            ${guia.observaciones ? `<div style="margin-top:4px;"><b>Observaciones:</b> ${escaparHtml(guia.observaciones)}</div>` : ''}
          </div>

          <div class="qr-row">
            <div style="font-size:10px;color:#475569;max-width:460px;">
              ${esBorrador
                ? 'Documento en borrador generado para verificación previa antes de su envío electrónico ante SUNAT.'
                : `Representación impresa de la Guía de Remisión Electrónica (${escaparHtml(numeroGre)}) emitida mediante Sistema ERP integrado.`}
            </div>
            <div>${qrSvg}</div>
          </div>
        </td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;
}

export async function imprimirGreA4(guia, emisor = {}, iframeRef = null, { esBorrador = false } = {}) {
  const html = construirHtmlGreA4(guia, emisor, { esBorrador });
  const nombreArchivo = obtenerNombrePdfGre(guia, esBorrador);
  await imprimirHtmlEnIframe(html, iframeRef, nombreArchivo);
  return nombreArchivo;
}

export async function descargarGrePdf(guia, emisor = {}, { esBorrador = false } = {}) {
  const html = construirHtmlGreA4(guia, emisor, { esBorrador });
  const nombreArchivo = obtenerNombrePdfGre(guia, esBorrador);
  return descargarHtmlComoPdf(html, nombreArchivo);
}

/**
 * Genera el Blob PDF A4 de la Guía de Remisión (reutilizado por el empaquetado mensual ZIP).
 */
export async function generarPdfBlobGre(guia, emisor = {}, { esBorrador = false } = {}) {
  const html = construirHtmlGreA4(guia, emisor, { esBorrador });
  const nombreBase = obtenerNombrePdfGre(guia, esBorrador);
  const blob = await generarPdfBlobDesdeHtml(html);
  return { blob, filename: `${nombreBase}.pdf` };
}
