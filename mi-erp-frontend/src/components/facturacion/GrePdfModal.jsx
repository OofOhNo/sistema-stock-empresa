import { useRef, useState } from 'react';
import { X, Printer, Truck, Download, FileDown, FileText } from 'lucide-react';
import toast from 'react-hot-toast';
import { generarSvgQrString } from '../../utils/qrSunat';
import { descargarArchivoSunat, registrarAuditoriaDescarga } from '../../utils/sunatDownload';
import { descargarGrePdf, imprimirGreA4 } from '../../utils/greA4Html';

export default function GrePdfModal({
  guia,
  emisor = {},
  esBorrador = false,
  ocultarEstadoTecnico = false,
  onVerComprobanteBorrador = null,
  onClose
}) {
  const [imprimiendo, setImprimiendo] = useState(false);
  const [descargandoPdf, setDescargandoPdf] = useState(false);
  const iframeRef = useRef(null);

  if (!guia) return null;

  const rucEmisor = emisor.ruc_emisor || '20608725394';
  const razonSocialEmisor = emisor.razon_social || 'PROCESOS CARNICOS SOCIEDAD ANONIMA CERRADA';
  const numeroGre = esBorrador
    ? `${guia.serie || 'T001'}-BORRADOR`
    : (guia.numero_gre || `${guia.serie || 'T001'}-${String(guia.correlativo || 0).padStart(8, '0')}`);
  const qrSvg = generarSvgQrString(guia.cadena_qr || `${rucEmisor}|09|${guia.serie || 'T001'}|${guia.correlativo || 0}`, 120);
  const bienes = Array.isArray(guia.bienes_json) ? guia.bienes_json : [];

  const fechaEmisionStr = guia.fecha_emision
    ? new Date(guia.fecha_emision).toLocaleString('es-PE', { timeZone: 'America/Lima' })
    : 'Por emitir (Vista previa)';

  const handleImprimirGre = async () => {
    setImprimiendo(true);
    try {
      await imprimirGreA4(guia, emisor, iframeRef, { esBorrador });
    } catch (err) {
      toast.error(err.message || 'No se pudo preparar la impresión de la GRE.');
    } finally {
      setImprimiendo(false);
    }
  };

  const handleDescargarPdf = async () => {
    setDescargandoPdf(true);
    try {
      const archivo = await descargarGrePdf(guia, emisor, { esBorrador });
      if (!esBorrador && guia?.id_gre) {
        registrarAuditoriaDescarga({
          accion: 'DESCARGAR_PDF_GRE',
          id_registro: guia.id_gre
        });
      }
      toast.success(`PDF descargado: ${archivo}`);
    } catch (err) {
      toast.error(err.message || 'No se pudo generar el PDF de la GRE.');
    } finally {
      setDescargandoPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden my-6">
        <div className="bg-slate-900 text-white px-6 py-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2 flex-wrap">
            <Truck size={18} className="text-sky-400 shrink-0" />
            <h3 className="font-bold text-sm text-white">Guía de Remisión Electrónica {numeroGre}</h3>
            {esBorrador && (
              <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase tracking-wide">
                Vista Previa (Sin emitir)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onVerComprobanteBorrador && (
              <button
                type="button"
                onClick={onVerComprobanteBorrador}
                className="inline-flex items-center gap-1.5 bg-indigo-500 hover:bg-indigo-400 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                <FileText size={14} />
                <span>Ver Comprobante</span>
              </button>
            )}
            {!esBorrador && guia.enlace_pdf && (
              <a
                href={guia.enlace_pdf}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center space-x-1.5 bg-slate-700 hover:bg-slate-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold"
              >
                <span>PDF SUNAT</span>
              </a>
            )}
            <button
              type="button"
              disabled={descargandoPdf}
              onClick={handleDescargarPdf}
              className="inline-flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <FileDown size={14} />
              <span>{descargandoPdf ? 'Generando...' : 'Descargar PDF'}</span>
            </button>
            <button
              type="button"
              disabled={imprimiendo}
              onClick={handleImprimirGre}
              className="inline-flex items-center space-x-1.5 bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Printer size={14} />
              <span>Imprimir GRE</span>
            </button>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-white p-1 cursor-pointer">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
          {esBorrador && (
            <div className="px-4 py-2.5 rounded-xl border-2 border-amber-400 bg-amber-50 text-amber-900 text-center font-extrabold text-xs tracking-wide">
              VISTA PREVIA BORRADOR — GUÍA DE REMISIÓN SIN EMITIR NI ENVIAR A SUNAT
            </div>
          )}

          {!esBorrador && !ocultarEstadoTecnico && (guia.estado_sunat || guia.mensaje_cdr) && (
            <div className={`px-3.5 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
              guia.estado_sunat === 'ACEPTADO'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : guia.estado_sunat === 'OBSERVADO'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}>
              <div>
                <span className="font-bold">Estado SUNAT ({guia.modo_emision || 'DEMO_NUBEFACT'}): {guia.estado_sunat}</span>
                {guia.mensaje_cdr && <p className="text-[11px] opacity-90 mt-0.5">{guia.mensaje_cdr}</p>}
              </div>
              <div className="flex items-center gap-2">
                {(guia.enlace_xml || guia.xml_firmado) && (
                  <button
                    type="button"
                    onClick={() => descargarArchivoSunat(guia.enlace_xml || `/api/facturacion/gre/${guia.id_gre}/xml`, `${numeroGre}.xml`).catch(() => toast.error('No se pudo descargar el XML de la GRE.'))}
                    className="inline-flex items-center gap-1 underline font-bold cursor-pointer hover:opacity-80"
                  >
                    <Download size={12} />
                    <span>XML</span>
                  </button>
                )}
                {(guia.enlace_cdr || guia.cdr_xml || guia.cdr_zip_base64) && (
                  <button
                    type="button"
                    onClick={() => descargarArchivoSunat(guia.enlace_cdr || `/api/facturacion/gre/${guia.id_gre}/cdr`, `R-${numeroGre}.xml`).catch(() => toast.error('No se pudo descargar el CDR de la GRE.'))}
                    className="inline-flex items-center gap-1 underline font-bold cursor-pointer hover:opacity-80"
                  >
                    <Download size={12} />
                    <span>CDR</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3.5">
              <img
                src="/brand/logo-color-claro.png"
                alt="PROCESOS CÁRNICOS S.A.C."
                className="h-16 w-auto object-contain shrink-0"
              />
              <div>
                <h2 className="text-lg sm:text-xl font-brand text-slate-900">{razonSocialEmisor}</h2>
                <p className="font-mono font-bold text-slate-700">RUC: {rucEmisor}</p>
                <p className="text-slate-500 mt-1">{guia.punto_partida_direccion}</p>
              </div>
            </div>
            <div className="border-2 border-slate-900 rounded-xl px-5 py-3 text-center shrink-0 min-w-[235px]">
              <div className="font-bold text-[10px] uppercase text-slate-600">Guía de Remisión Electrónica</div>
              <div className="font-bold text-slate-900">{guia.tipo_gre || 'REMITENTE'}</div>
              <div className="text-base font-black font-mono text-indigo-700 mt-0.5 whitespace-nowrap">N° {numeroGre}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div><span className="font-bold text-slate-600">Emisión:</span> {fechaEmisionStr}</div>
            <div><span className="font-bold text-slate-600">Inicio Traslado:</span> <span className="font-mono font-bold">{guia.fecha_inicio_traslado_iso || guia.fecha_inicio_traslado || '-'}</span></div>
            <div className="sm:col-span-2"><span className="font-bold text-slate-600">Punto de Partida:</span> {guia.punto_partida_ubigeo ? `(${guia.punto_partida_ubigeo}) ` : ''}{guia.punto_partida_direccion || '-'}</div>
            <div className="sm:col-span-2"><span className="font-bold text-slate-600">Punto de Llegada:</span> {guia.punto_llegada_ubigeo ? `(${guia.punto_llegada_ubigeo}) ` : ''}{guia.punto_llegada_direccion || '-'}</div>
            <div><span className="font-bold text-slate-600">Destinatario:</span> {guia.destinatario_razon_social || '-'}</div>
            <div><span className="font-bold text-slate-600">Doc. Destinatario:</span> <span className="font-mono">{guia.destinatario_num_doc || '-'}</span></div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 text-[11px] font-bold text-slate-600 uppercase border-b border-slate-200">
                  <th className="p-2.5">N°</th>
                  <th className="p-2.5">Descripción</th>
                  <th className="p-2.5">Unidad</th>
                  <th className="p-2.5 text-right">Cantidad</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bienes.map((b, idx) => (
                  <tr key={idx}>
                    <td className="p-2.5">{idx + 1}</td>
                    <td className="p-2.5 font-medium">{b.descripcion}</td>
                    <td className="p-2.5">{b.codigo_unidad_sunat || b.unidad_medida || 'KGM'}</td>
                    <td className="p-2.5 text-right font-mono font-bold">{Number(b.cantidad || 0).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div className="space-y-1">
              <div><span className="font-bold">Peso Bruto Total:</span> <span className="font-mono font-bold">{Number(guia.peso_bruto_total || 0).toFixed(2)} {guia.unidad_peso_bruto || 'KGM'}</span></div>
              <div><span className="font-bold">Vehículo Placa:</span> <span className="font-mono font-bold">{guia.vehiculo_placa || '-'}</span> ({guia.modalidad_traslado || 'Privado'})</div>
              <div><span className="font-bold">Conductor:</span> {guia.conductor_nombres || '-'} • DNI: {guia.conductor_num_doc || '-'} • Lic: {guia.conductor_licencia || '-'}</div>
            </div>
            <div className="shrink-0" dangerouslySetInnerHTML={{ __html: qrSvg }} />
          </div>
        </div>
      </div>
    </div>
  );
}
