import { descargarHtmlComoPdf, escaparHtml, imprimirHtmlEnIframe } from './htmlPrint';
import { obtenerNombrePdfNotaPedido } from './nombreArchivoPdf';

function formatearFechaNotaEspanol(valor) {
  if (!valor) return '-';
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return String(valor);
  const texto = d.toLocaleDateString('es-PE', {
    timeZone: 'America/Lima',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  return texto.replace(/\bde\s+([a-záéíóúñ]+)/i, (m, mes) => `de ${mes.charAt(0).toUpperCase()}${mes.slice(1)}`);
}

/**
 * Construye el HTML oficial A4 de una Nota de Pedido para impresión o descarga directa en PDF.
 */
export function construirHtmlNotaPedido(nota = {}, items = []) {
  const numeroNotaMostrar = nota.numero_nota || nota.numero_correlativo || nota.id_nota_pedido || '';
  const fechaTexto = formatearFechaNotaEspanol(nota.fecha_emision || nota.creado_en);
  const total = parseFloat(nota.monto_total || 0).toFixed(2);
  const nombreArchivo = obtenerNombrePdfNotaPedido(nota);
  const baseUrl = window.location.origin;

  const filasHtml = (Array.isArray(items) ? items : []).map((it) => {
    const importeItem = Number(
      it.total ?? it.subtotal ?? ((Number(it.peso) > 0 ? Number(it.peso) : Number(it.cantidad || 1)) * Number(it.precio_unitario || 0))
    );
    return `
      <tr>
        <td style="padding:10px 14px;border:1.5px solid #0f172a;font-weight:600;font-size:12.5px;">${escaparHtml(it.descripcion)}</td>
        <td style="padding:10px 14px;border:1.5px solid #0f172a;text-align:center;font-weight:600;font-size:12.5px;">${it.peso ? Number(it.peso).toFixed(2) : '-'}</td>
        <td style="padding:10px 14px;border:1.5px solid #0f172a;text-align:right;font-weight:600;font-size:12.5px;">${Number(it.precio_unitario || 0).toFixed(2)}</td>
        <td style="padding:10px 14px;border:1.5px solid #0f172a;text-align:right;font-weight:bold;font-size:12.5px;">${importeItem.toFixed(2)}</td>
      </tr>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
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
      color: #000000;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 13px;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet-layout { width: 100%; border-collapse: collapse; }
    .sheet-layout > thead > tr > td,
    .sheet-layout > tfoot > tr > td { height: 12mm; border: none; padding: 0; }
    .sheet-layout > tbody > tr > td { padding: 0 14mm; border: none; vertical-align: top; }
    .logo-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 22px; gap: 16px; }
    .titulo-empresa { font-family: 'Berg Regular', Arial, Helvetica, sans-serif; font-size: 28px; font-weight: 400; letter-spacing: 1px; color: #000000; text-align: center; flex: 1; }
    .datos-cliente { font-size: 13.5px; line-height: 1.75; margin-bottom: 18px; }
    .datos-cliente strong { font-size: 13.5px; }
    .items-table { width: 100%; border-collapse: collapse; margin-top: 12px; border: 1.5px solid #0f172a; }
    .items-table th { border: 1.5px solid #0f172a; padding: 10px 14px; font-size: 12.5px; font-weight: 900; text-transform: uppercase; background: #f8fafc; }
    .total-row td { border: 1.5px solid #0f172a; padding: 12px 14px; font-weight: 900; font-size: 13.5px; }
  </style>
</head>
<body>
  <table class="sheet-layout">
    <thead><tr><td></td></tr></thead>
    <tfoot><tr><td></td></tr></tfoot>
    <tbody>
      <tr>
        <td>
          <div class="logo-header">
            <div style="width: 145px;">
              <img src="${baseUrl}/brand/logo-color-claro.png" alt="PROCESOS CÁRNICOS S.A.C." style="height: 80px; width: auto; object-fit: contain;" />
            </div>
            <div class="titulo-empresa">
              PROCESOS CÁRNICOS S.A.C.
            </div>
            <div style="width: 145px; text-align: right; font-size: 11px; font-weight: bold; color: #475569; white-space: nowrap;">
              ${escaparHtml(numeroNotaMostrar)}
            </div>
          </div>

          <div class="datos-cliente">
            <div><strong>Cliente:</strong> ${escaparHtml(nota.cliente_nombre || nota.nombre_cliente || 'CLIENTES VARIOS')}</div>
            <div style="margin-top: 5px;"><strong>Fecha de venta:</strong> ${escaparHtml(fechaTexto)}</div>
          </div>

          <table class="items-table">
            <thead>
              <tr>
                <th style="text-align:center;width:45%;">DESCRIPCIÓN</th>
                <th style="text-align:center;width:18%;">PESO</th>
                <th style="text-align:center;width:18%;">PRECIO</th>
                <th style="text-align:center;width:19%;">TOTAL</th>
              </tr>
            </thead>
            <tbody>
              ${filasHtml || '<tr><td colspan="4" style="padding:12px;text-align:center;border:1.5px solid #0f172a;">Sin productos registrados</td></tr>'}
              <tr class="total-row">
                <td colspan="3" style="text-align:center;font-weight:900;letter-spacing:1px;">TOTAL</td>
                <td style="text-align:right;font-weight:900;">${escaparHtml(total)}</td>
              </tr>
            </tbody>
          </table>

          ${nota.observaciones ? `<div style="margin-top:18px;font-size:11px;color:#475569;"><strong>Obs:</strong> ${escaparHtml(nota.observaciones)}</div>` : ''}
        </td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;
}

export async function imprimirNotaPedido(nota, items = [], iframeRef = null) {
  const html = construirHtmlNotaPedido(nota, items);
  const nombreArchivo = obtenerNombrePdfNotaPedido(nota);
  await imprimirHtmlEnIframe(html, iframeRef, nombreArchivo);
  return nombreArchivo;
}

export async function descargarNotaPedidoPdf(nota, items = []) {
  const html = construirHtmlNotaPedido(nota, items);
  const nombreArchivo = obtenerNombrePdfNotaPedido(nota);
  return descargarHtmlComoPdf(html, nombreArchivo);
}
