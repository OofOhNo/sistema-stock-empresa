import api from '../api';

/**
 * Obtiene el Blob y nombre de archivo de un XML o CDR servido por /api/facturacion/...
 */
export async function obtenerBlobArchivoSunat(url, fallbackNombre = 'archivo-sunat.xml') {
  if (!url || /^https?:\/\//i.test(url)) {
    throw new Error('URL externa no empaquetable directamente.');
  }
  const rutaRelativa = url.replace(/^\/api(?=\/)/i, '');
  const res = await api.get(rutaRelativa, { responseType: 'blob' });
  const disp = res.headers?.['content-disposition'] || '';
  const match = /filename="?([^";]+)"?/i.exec(disp);
  const filename = match ? match[1] : fallbackNombre;
  return { blob: res.data, filename };
}

/**
 * Descarga un archivo XML o CDR desde URL externa o ruta protegida /api/facturacion/...
 */
export async function descargarArchivoSunat(url, fallbackNombre = 'archivo-sunat.xml') {
  if (!url) return;
  if (/^https?:\/\//i.test(url)) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }

  const { blob, filename } = await obtenerBlobArchivoSunat(url, fallbackNombre);
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

/**
 * Registra en auditoría del servidor una descarga o visualización de PDF/comprobante/GRE/ZIP.
 */
export function registrarAuditoriaDescarga({ accion, id_registro = null, detalle = {} }) {
  if (!accion) return Promise.resolve();
  return api.post('/facturacion/auditoria-descarga', {
    accion,
    id_registro,
    detalle
  }).catch(() => {});
}
