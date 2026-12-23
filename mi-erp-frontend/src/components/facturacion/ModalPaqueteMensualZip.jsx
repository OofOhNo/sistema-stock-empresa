import { useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import toast from 'react-hot-toast';
import { Archive, CheckCircle2, FileDown, Loader2, X } from 'lucide-react';
import api from '../../api';
import { extraerFechaLimaYmd, obtenerHoyLimaYmd } from '../../utils/fechasLima';
import { generarPdfBlobComprobante } from '../../utils/comprobanteA4Html';
import { generarPdfBlobGre } from '../../utils/greA4Html';
import { obtenerBlobArchivoSunat, registrarAuditoriaDescarga } from '../../utils/sunatDownload';

function escaparCsv(valor) {
  const txt = String(valor ?? '').replace(/\r?\n/g, ' ');
  if (/[",;]/.test(txt)) {
    return `"${txt.replace(/"/g, '""')}"`;
  }
  return txt;
}

function carpetaPorTipoComprobante(tipo) {
  if (tipo === '03') return 'Boletas';
  if (tipo === '07') return 'Notas_de_Credito';
  return 'Facturas';
}

function nombreTipoTexto(tipo) {
  if (tipo === '01') return 'Factura';
  if (tipo === '03') return 'Boleta';
  if (tipo === '07') return 'Nota de Crédito';
  if (tipo === '08') return 'Nota de Débito';
  return tipo || 'Comprobante';
}

function asegurarUnico(nombreUsados, carpeta, filename) {
  const baseKey = `${carpeta}/${filename}`;
  if (!nombreUsados.has(baseKey)) {
    nombreUsados.add(baseKey);
    return `${carpeta}/${filename}`;
  }
  const punto = filename.lastIndexOf('.');
  const stem = punto > 0 ? filename.slice(0, punto) : filename;
  const ext = punto > 0 ? filename.slice(punto) : '';
  let n = 2;
  while (nombreUsados.has(`${carpeta}/${stem} (${n})${ext}`)) n += 1;
  const finalPath = `${carpeta}/${stem} (${n})${ext}`;
  nombreUsados.add(finalPath);
  return finalPath;
}

async function empaquetarComprobante({
  comp,
  configSunat,
  incluirPdf,
  incluirXml,
  incluirCdr,
  zip,
  usados
}) {
  const numero = `${comp.serie}-${String(comp.correlativo || 0).padStart(8, '0')}`;
  const carpeta = carpetaPorTipoComprobante(comp.tipo_comprobante);
  const incluidos = [];
  const notas = [];
  let ok = 0;
  let err = 0;

  if (incluirPdf) {
    try {
      const detRes = await api.get(`/facturacion/${comp.id_comprobante}/detalle`);
      const { blob, filename } = await generarPdfBlobComprobante(
        detRes.data.comprobante || comp,
        detRes.data.emisor || configSunat || {},
        detRes.data.items || []
      );
      zip.file(asegurarUnico(usados, carpeta, filename), blob);
      incluidos.push('PDF');
      ok += 1;
    } catch {
      notas.push('PDF no disponible');
      err += 1;
    }
  }

  if (incluirXml) {
    try {
      const { blob, filename } = await obtenerBlobArchivoSunat(
        `/api/facturacion/${comp.id_comprobante}/xml`,
        `${numero}.xml`
      );
      zip.file(asegurarUnico(usados, carpeta, filename), blob);
      incluidos.push('XML');
      ok += 1;
    } catch {
      notas.push('XML no disponible');
      err += 1;
    }
  }

  if (incluirCdr) {
    try {
      const { blob, filename } = await obtenerBlobArchivoSunat(
        `/api/facturacion/${comp.id_comprobante}/cdr`,
        `R-${numero}.xml`
      );
      zip.file(asegurarUnico(usados, carpeta, filename), blob);
      incluidos.push('CDR');
      ok += 1;
    } catch {
      notas.push('CDR no disponible');
      err += 1;
    }
  }

  const fila = [
    carpeta,
    nombreTipoTexto(comp.tipo_comprobante),
    numero,
    extraerFechaLimaYmd(comp.fecha_emision_lima || comp.fecha_emision || comp.creado_en),
    comp.nombre_cliente || comp.cliente_nombre || '',
    comp.documento_cliente || comp.cliente_documento || '',
    comp.estado_sunat || '',
    `S/ ${Number(comp.monto_total || 0).toFixed(2)}`,
    incluidos.join(' / '),
    notas.join('; ')
  ];
  return { fila, ok, err };
}

async function empaquetarGre({
  guia,
  configSunat,
  incluirPdf,
  incluirXml,
  incluirCdr,
  zip,
  usados
}) {
  const numero = `${guia.serie}-${String(guia.correlativo || 0).padStart(8, '0')}`;
  const carpeta = 'Guias_de_Remision';
  const incluidos = [];
  const notas = [];
  let ok = 0;
  let err = 0;

  if (incluirPdf) {
    try {
      let guiaCompleta = guia;
      if (!Array.isArray(guia.bienes_json)) {
        const detRes = await api.get(`/facturacion/gre/${guia.id_gre}/detalle`).catch(() => null);
        if (detRes?.data?.guia) guiaCompleta = detRes.data.guia;
      }
      const { blob, filename } = await generarPdfBlobGre(guiaCompleta, configSunat || {});
      zip.file(asegurarUnico(usados, carpeta, filename), blob);
      incluidos.push('PDF');
      ok += 1;
    } catch {
      notas.push('PDF no disponible');
      err += 1;
    }
  }

  if (incluirXml) {
    try {
      const { blob, filename } = await obtenerBlobArchivoSunat(
        `/api/facturacion/gre/${guia.id_gre}/xml`,
        `${numero}.xml`
      );
      zip.file(asegurarUnico(usados, carpeta, filename), blob);
      incluidos.push('XML');
      ok += 1;
    } catch {
      notas.push('XML no disponible');
      err += 1;
    }
  }

  if (incluirCdr) {
    try {
      const { blob, filename } = await obtenerBlobArchivoSunat(
        `/api/facturacion/gre/${guia.id_gre}/cdr`,
        `R-${numero}.xml`
      );
      zip.file(asegurarUnico(usados, carpeta, filename), blob);
      incluidos.push('CDR');
      ok += 1;
    } catch {
      notas.push('CDR no disponible');
      err += 1;
    }
  }

  const fila = [
    carpeta,
    'Guía de Remisión',
    numero,
    extraerFechaLimaYmd(guia.fecha_emision_lima || guia.fecha_emision || guia.creado_en || guia.fecha_inicio_traslado_iso),
    guia.destinatario_razon_social || '',
    guia.destinatario_num_doc || '',
    guia.estado_sunat || '',
    `${Number(guia.peso_bruto_total || 0).toFixed(2)} ${guia.unidad_peso_bruto || 'KGM'}`,
    incluidos.join(' / '),
    notas.join('; ')
  ];
  return { fila, ok, err };
}

async function generarPaqueteMensualZip({
  periodo,
  comprobantesMes,
  guiasMes,
  configSunat,
  incluirPdf,
  incluirXml,
  incluirCdr,
  estaCancelado,
  onProgreso
}) {
  const totalDocs = comprobantesMes.length + guiasMes.length;
  const zip = new JSZip();
  const usados = new Set();
  const filasResumen = [
    ['Carpeta', 'Tipo', 'Número', 'Fecha Emisión', 'Cliente / Destinatario', 'RUC / Doc', 'Estado', 'Total (S/) / Peso (kg)', 'Archivos incluidos', 'Observaciones']
  ];
  let actual = 0;
  let archivosOk = 0;
  let archivosError = 0;

  for (const comp of comprobantesMes) {
    if (estaCancelado()) return null;
    actual += 1;
    const numero = `${comp.serie}-${String(comp.correlativo || 0).padStart(8, '0')}`;
    onProgreso({ actual, total: totalDocs, texto: `Empaquetando ${numero}...` });
    const res = await empaquetarComprobante({
      comp,
      configSunat,
      incluirPdf,
      incluirXml,
      incluirCdr,
      zip,
      usados
    });
    filasResumen.push(res.fila);
    archivosOk += res.ok;
    archivosError += res.err;
  }

  for (const guia of guiasMes) {
    if (estaCancelado()) return null;
    actual += 1;
    const numero = `${guia.serie}-${String(guia.correlativo || 0).padStart(8, '0')}`;
    onProgreso({ actual, total: totalDocs, texto: `Empaquetando GRE ${numero}...` });
    const res = await empaquetarGre({
      guia,
      configSunat,
      incluirPdf,
      incluirXml,
      incluirCdr,
      zip,
      usados
    });
    filasResumen.push(res.fila);
    archivosOk += res.ok;
    archivosError += res.err;
  }

  if (estaCancelado()) return null;

  const csvTexto = '\uFEFF' + filasResumen.map((fila) => fila.map(escaparCsv).join(',')).join('\r\n');
  zip.file('RESUMEN_MES.csv', csvTexto);

  onProgreso({ actual: totalDocs, total: totalDocs, texto: 'Comprimiendo archivo ZIP...' });
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const zipNombre = `PAQUETE_COMPROBANTES_${periodo}.zip`;
  return { zipBlob, zipNombre, archivosOk, archivosError };
}

export default function ModalPaqueteMensualZip({
  abierto,
  comprobantes = [],
  guiasRemision = [],
  configSunat = {},
  puedeVerFacturas = true,
  puedeVerBoletas = true,
  puedeVerNotasCredito = true,
  puedeVerGuias = true,
  onClose
}) {
  const [periodo, setPeriodo] = useState(() => obtenerHoyLimaYmd().slice(0, 7));
  const [incluirPdf, setIncluirPdf] = useState(true);
  const [incluirXml, setIncluirXml] = useState(true);
  const [incluirCdr, setIncluirCdr] = useState(true);
  const [generando, setGenerando] = useState(false);
  const [progreso, setProgreso] = useState({ actual: 0, total: 0, texto: '' });
  const canceladoRef = useRef(false);

  const comprobantesMes = useMemo(() => {
    if (!periodo) return [];
    return comprobantes.filter((c) => {
      if (c.tipo_comprobante === '01' && !puedeVerFacturas) return false;
      if (c.tipo_comprobante === '08' && !puedeVerFacturas) return false;
      if (c.tipo_comprobante === '03' && !puedeVerBoletas) return false;
      if (c.tipo_comprobante === '07' && !puedeVerNotasCredito) return false;
      const ymd = extraerFechaLimaYmd(c.fecha_emision_lima || c.fecha_emision || c.creado_en);
      return ymd.startsWith(periodo);
    });
  }, [comprobantes, periodo, puedeVerFacturas, puedeVerBoletas, puedeVerNotasCredito]);

  const guiasMes = useMemo(() => {
    if (!periodo || !puedeVerGuias) return [];
    return guiasRemision.filter((g) => {
      const ymd = extraerFechaLimaYmd(
        g.fecha_emision_lima || g.fecha_emision || g.creado_en || g.fecha_inicio_traslado_iso
      );
      return ymd.startsWith(periodo);
    });
  }, [guiasRemision, periodo, puedeVerGuias]);

  if (!abierto) return null;

  const totalDocs = comprobantesMes.length + guiasMes.length;
  const hayFormato = incluirPdf || incluirXml || incluirCdr;

  const cerrarModal = () => {
    if (generando) {
      canceladoRef.current = true;
    }
    onClose?.();
  };

  const handleDescargarZip = async () => {
    if (!periodo) {
      toast.error('Selecciona el mes a descargar.');
      return;
    }
    if (!hayFormato) {
      toast.error('Selecciona al menos un formato (PDF, XML o CDR).');
      return;
    }
    if (totalDocs === 0) {
      toast.error('No hay comprobantes ni guías disponibles para ese mes.');
      return;
    }

    canceladoRef.current = false;
    setGenerando(true);
    setProgreso({ actual: 0, total: totalDocs, texto: 'Preparando paquete...' });

    try {
      const resultado = await generarPaqueteMensualZip({
        periodo,
        comprobantesMes,
        guiasMes,
        configSunat,
        incluirPdf,
        incluirXml,
        incluirCdr,
        estaCancelado: () => canceladoRef.current,
        onProgreso: setProgreso
      });
      if (!resultado) return;

      const { zipBlob, zipNombre, archivosOk, archivosError } = resultado;
      const blobUrl = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = zipNombre;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);

      registrarAuditoriaDescarga({
        accion: 'DESCARGAR_ZIP_MENSUAL',
        detalle: {
          periodo,
          cantidad_comprobantes: comprobantesMes.length,
          cantidad_guias: guiasMes.length,
          incluye_pdf: incluirPdf,
          incluye_xml: incluirXml,
          incluye_cdr: incluirCdr,
          archivos_ok: archivosOk,
          archivos_error: archivosError
        }
      });

      toast.success(
        archivosError > 0
          ? `ZIP descargado (${archivosOk} archivos, ${archivosError} no disponibles).`
          : `Paquete ${zipNombre} descargado (${archivosOk} archivos).`
      );
      onClose?.();
    } catch (err) {
      toast.error(err.message || 'No se pudo generar el archivo ZIP.');
    } finally {
      setGenerando(false);
    }
  };

  const pct = progreso.total > 0 ? Math.min(100, Math.round((progreso.actual / progreso.total) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
    >
      <div
        className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-blue-950 text-white px-5 py-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Archive size={18} className="text-sky-400 shrink-0" />
            <div>
              <h3 className="font-bold text-sm">Descargar mes completo (.zip)</h3>
              <p className="text-[11px] text-slate-300">
                Carpetas separadas por tipo de documento + RESUMEN_MES.csv
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={cerrarModal}
            className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1.5">
              Mes a descargar
            </label>
            <input
              type="month"
              value={periodo}
              disabled={generando}
              onChange={(e) => setPeriodo(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500 outline-none disabled:bg-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
              <div className="text-[11px] font-semibold text-indigo-700">Comprobantes</div>
              <div className="text-xl font-black text-indigo-950 mt-0.5">{comprobantesMes.length}</div>
              <div className="text-[10px] text-indigo-600">Facturas / Boletas / NC</div>
            </div>
            <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
              <div className="text-[11px] font-semibold text-sky-700">Guías de Remisión</div>
              <div className="text-xl font-black text-sky-950 mt-0.5">{guiasMes.length}</div>
              <div className="text-[10px] text-sky-600">GRE emitidas en el mes</div>
            </div>
          </div>

          <div className="space-y-2">
            <span className="block font-bold text-slate-700">Archivos a incluir por documento</span>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'pdf', label: 'PDF (A4)', activo: incluirPdf, toggle: () => setIncluirPdf((v) => !v) },
                { key: 'xml', label: 'XML SUNAT', activo: incluirXml, toggle: () => setIncluirXml((v) => !v) },
                { key: 'cdr', label: 'CDR Const.', activo: incluirCdr, toggle: () => setIncluirCdr((v) => !v) }
              ].map((op) => (
                <button
                  key={op.key}
                  type="button"
                  disabled={generando}
                  onClick={op.toggle}
                  className={`px-3 py-2 rounded-xl border font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-60 ${
                    op.activo
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  {op.activo && <CheckCircle2 size={13} />}
                  <span>{op.label}</span>
                </button>
              ))}
            </div>
            {incluirPdf && totalDocs > 25 && (
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                Hay {totalDocs} documentos este mes; generar PDFs para todos puede tardar unos segundos. Si solo necesitas los XML/CDR contables, desmarca PDF.
              </p>
            )}
          </div>

          {generando && (
            <div className="space-y-1.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                <span className="truncate flex items-center gap-1.5">
                  <Loader2 size={13} className="animate-spin text-indigo-600 shrink-0" />
                  <span>{progreso.texto}</span>
                </span>
                <span className="font-mono">{pct}%</span>
              </div>
              <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={cerrarModal}
              className="px-4 py-2 rounded-xl font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={generando || totalDocs === 0 || !hayFormato}
              onClick={handleDescargarZip}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {generando ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
              <span>{generando ? 'Generando ZIP...' : `Descargar ZIP (${totalDocs})`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
