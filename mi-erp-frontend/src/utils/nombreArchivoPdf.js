import { extraerFechaLimaYmd, obtenerHoyLimaYmd } from './fechasLima.js';

const PREFIJOS_DOCUMENTO = {
  '01': 'FACT',
  '03': 'BOLETA',
  '07': 'NOTA DE CREDITO',
  '08': 'NOTA DE DEBITO',
  '09': 'GUIA',
  '31': 'GUIA',
  GRE: 'GUIA',
  GUIA: 'GUIA',
  NOTA_PEDIDO: 'NT PEDIDO',
  NP: 'NT PEDIDO'
};

/**
 * Limpia un texto para usarlo de forma segura como parte de un nombre de archivo PDF.
 */
export function sanitizarSegmentoArchivo(valor, fallback = 'DOCUMENTO') {
  const sinControl = Array.from(String(valor ?? ''), (ch) =>
    ch.charCodeAt(0) < 32 ? ' ' : ch
  ).join('');
  const limpio = sinControl
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/g, '')
    .trim();
  return limpio || fallback;
}

/**
 * Convierte una fecha (ISO, YYYY-MM-DD o DD/MM/YYYY) al formato corto `DD.MM.YY` en hora Lima.
 */
export function formatearFechaCortaPdfLima(fecha) {
  let ymd = extraerFechaLimaYmd(fecha);

  if (!ymd && typeof fecha === 'string') {
    const matchLatam = fecha.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (matchLatam) {
      ymd = `${matchLatam[3]}-${matchLatam[2]}-${matchLatam[1]}`;
    }
  }

  if (!ymd) {
    ymd = obtenerHoyLimaYmd();
  }

  const [yyyy, mm, dd] = ymd.split('-');
  if (!yyyy || !mm || !dd) return ymd;
  return `${dd}.${mm}.${yyyy.slice(-2)}`;
}

/**
 * Construye el nombre estándar de descarga PDF (sin extensión `.pdf`):
 * `<ABREV> <CLIENTE> <DD.MM.YY> - <NUMERO>`
 */
export function construirNombreArchivoPdf({
  tipoDocumento = '01',
  prefijo = null,
  cliente = 'CLIENTES VARIOS',
  fecha = null,
  numero = 'BORRADOR'
} = {}) {
  const codigo = String(tipoDocumento || '01').trim().toUpperCase();
  const abrev = sanitizarSegmentoArchivo(
    prefijo || PREFIJOS_DOCUMENTO[codigo] || codigo,
    'DOC'
  );
  const nombreCliente = sanitizarSegmentoArchivo(cliente, 'CLIENTES VARIOS').slice(0, 90).trim();
  const fechaCorta = formatearFechaCortaPdfLima(fecha);
  const numDoc = sanitizarSegmentoArchivo(numero, 'BORRADOR');

  return `${abrev} ${nombreCliente} ${fechaCorta} - ${numDoc}`;
}

export function obtenerNombrePdfComprobante(comprobante = {}, esBorrador = false) {
  const tipo = String(comprobante.tipo_comprobante || '01');
  const numeroSerie = comprobante.serie
    ? `${comprobante.serie}-${String(comprobante.correlativo || 0).padStart(8, '0')}`
    : null;
  const numero = esBorrador
    ? 'BORRADOR'
    : (comprobante.numero_completo || numeroSerie || 'BORRADOR');

  return construirNombreArchivoPdf({
    tipoDocumento: tipo,
    cliente: comprobante.nombre_cliente || comprobante.cliente_nombre || 'CLIENTES VARIOS',
    fecha: comprobante.fecha_emision_lima || comprobante.fecha_emision || comprobante.creado_en || comprobante.fecha_emision_lima_texto,
    numero
  });
}

export function obtenerNombrePdfGre(guia = {}, esBorrador = false) {
  const numeroSerie = guia.serie
    ? `${guia.serie}-${String(guia.correlativo || 0).padStart(8, '0')}`
    : null;
  const numero = esBorrador
    ? 'BORRADOR'
    : (guia.numero_gre || numeroSerie || 'BORRADOR');

  return construirNombreArchivoPdf({
    tipoDocumento: 'GRE',
    cliente: guia.destinatario_razon_social || guia.cliente_nombre || 'DESTINATARIO',
    fecha: guia.fecha_emision_lima || guia.fecha_emision || guia.creado_en || guia.fecha_inicio_traslado_iso || guia.fecha_inicio_traslado,
    numero
  });
}

export function obtenerNombrePdfNotaPedido(nota = {}) {
  const idNota = nota.id_nota_pedido || nota.id_nota;
  const numero = nota.numero_nota || nota.numero_correlativo || (idNota ? `#${idNota}` : 'BORRADOR');
  return construirNombreArchivoPdf({
    tipoDocumento: 'NOTA_PEDIDO',
    cliente: nota.cliente_nombre || nota.nombre_cliente || 'CLIENTES VARIOS',
    fecha: nota.fecha_emision_lima || nota.fecha_emision || nota.creado_en,
    numero
  });
}
