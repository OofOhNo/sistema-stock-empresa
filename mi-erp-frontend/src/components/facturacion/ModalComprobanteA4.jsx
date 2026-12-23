import { useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Download, FileDown, Printer, Receipt, Truck, X } from 'lucide-react';
import { construirMatrizQr } from '../../utils/qrSunat';
import { construirModeloComprobanteA4, descargarComprobantePdf, imprimirComprobanteA4 } from '../../utils/comprobanteA4Html';
import { imprimirBoletaEnIframe } from '../../utils/boletaTicketHtml';
import { descargarArchivoSunat, registrarAuditoriaDescarga } from '../../utils/sunatDownload';

function QrSunatSvg({ cadena = '', size = 96 }) {
  const matriz = useMemo(() => construirMatrizQr(cadena), [cadena]);
  const n = matriz.length;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${n + 4} ${n + 4}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="border border-slate-300 bg-white rounded-md shrink-0"
    >
      <rect width={n + 4} height={n + 4} fill="#ffffff" />
      {matriz.map((fila, r) =>
        fila.map((activo, c) =>
          activo ? (
            <rect key={`${r}-${c}`} x={c + 2} y={r + 2} width={1} height={1} fill="#0f172a" />
          ) : null
        )
      )}
    </svg>
  );
}

/**
 * Visor e impresor reglamentario A4 (y Ticket 80mm para Boletas) sin recortes de modal.
 */
export default function ModalComprobanteA4({
  modalPdf,
  configSunat = {},
  infoModo = { etiqueta: 'APIsPERU · SUNAT Real', esReal: true },
  onClose
}) {
  const [imprimiendo, setImprimiendo] = useState(false);
  const [descargandoPdf, setDescargandoPdf] = useState(false);
  const iframeA4Ref = useRef(null);
  const iframeTicketRef = useRef(null);

  if (!modalPdf?.comprobante) return null;

  const { comprobante, items = [], esBorrador = false, onVerOtraVista = null, labelOtraVista = '' } = modalPdf;
  const emisor = modalPdf.emisor || configSunat || {};
  const m = construirModeloComprobanteA4(comprobante, emisor, items, { esBorrador });
  const esDemo = !infoModo.esReal;

  const handleImprimirA4 = async () => {
    setImprimiendo(true);
    try {
      await imprimirComprobanteA4(comprobante, emisor, items, iframeA4Ref, { esBorrador });
    } catch (err) {
      toast.error(err.message || 'No se pudo preparar la impresión A4.');
    } finally {
      setImprimiendo(false);
    }
  };

  const handleDescargarPdf = async () => {
    setDescargandoPdf(true);
    try {
      const archivo = await descargarComprobantePdf(comprobante, emisor, items, { esBorrador });
      if (!esBorrador && comprobante?.id_comprobante) {
        registrarAuditoriaDescarga({
          accion: 'DESCARGAR_PDF_COMPROBANTE',
          id_registro: comprobante.id_comprobante
        });
      }
      toast.success(`PDF descargado: ${archivo}`);
    } catch (err) {
      toast.error(err.message || 'No se pudo generar el PDF.');
    } finally {
      setDescargandoPdf(false);
    }
  };

  const handleImprimirTicket = async () => {
    setImprimiendo(true);
    try {
      await imprimirBoletaEnIframe(
        {
          ...comprobante,
          items_json: items,
          cliente_nombre: m.clienteNombre,
          cliente_documento: m.clienteDocNum,
          monto_en_letras: m.montoEnLetras,
          cadena_qr: m.qrContenido
        },
        iframeTicketRef
      );
    } catch (err) {
      toast.error(err.message || 'No se pudo imprimir el ticket.');
    } finally {
      setImprimiendo(false);
    }
  };

  return (
    <div
      id="modal-comprobante-a4-backdrop"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto"
    >
      <div
        id="modal-comprobante-a4-card"
        className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="no-print p-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-bold">
              {m.tipoLabel} · {m.numeroCompleto}
            </span>
            {esBorrador && (
              <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase tracking-wide">
                Vista Previa (Sin emitir)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onVerOtraVista && (
              <button
                type="button"
                onClick={onVerOtraVista}
                className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Truck size={13} />
                <span>{labelOtraVista || 'Ver Guía (GRE)'}</span>
              </button>
            )}
            {!esBorrador && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    descargarArchivoSunat(
                      comprobante.enlace_xml || `/api/facturacion/${comprobante.id_comprobante}/xml`,
                      `${comprobante.serie}-${comprobante.correlativo}.xml`
                    ).catch(() => toast.error('No se pudo descargar el XML.'))
                  }
                  className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Download size={13} />
                  <span>XML</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    descargarArchivoSunat(
                      comprobante.enlace_cdr || `/api/facturacion/${comprobante.id_comprobante}/cdr`,
                      `R-${comprobante.serie}-${comprobante.correlativo}.xml`
                    ).catch(() => toast.error('No se pudo descargar el CDR.'))
                  }
                  className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Download size={13} />
                  <span>CDR</span>
                </button>
                {m.tipo === '03' && (
                  <button
                    type="button"
                    disabled={imprimiendo}
                    onClick={handleImprimirTicket}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Receipt size={13} />
                    <span>Ticket 80mm</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              disabled={descargandoPdf}
              onClick={handleDescargarPdf}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileDown size={14} />
              <span>{descargandoPdf ? 'Generando PDF...' : 'Descargar PDF'}</span>
            </button>
            <button
              type="button"
              disabled={imprimiendo}
              onClick={handleImprimirA4}
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer size={14} />
              <span>Imprimir A4</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div id="modal-comprobante-a4-body" className="p-6 sm:p-8 overflow-y-auto space-y-5 bg-white text-xs text-slate-900">
          {esBorrador && (
            <div className="px-4 py-2.5 rounded-xl border-2 border-amber-400 bg-amber-50 text-amber-900 text-center font-extrabold text-xs tracking-wide">
              VISTA PREVIA BORRADOR — DOCUMENTO AÚN NO EMITIDO NI ENVIADO A SUNAT
            </div>
          )}
          {/* Cabecera Emisor y Recuadro RUC */}
          <div className="flex flex-col sm:flex-row justify-between items-stretch gap-4 border-b-2 border-slate-900 pb-4">
            <div className="flex items-center gap-4">
              <img
                src="/brand/logo-color-claro.png"
                alt={m.nombreComercialEmisor}
                className="h-16 sm:h-20 w-auto shrink-0 object-contain"
              />
              <div>
                <h2 className="text-xl sm:text-2xl font-brand text-slate-900">{m.nombreComercialEmisor}</h2>
                <p className="text-[11px] font-bold text-slate-700 mt-0.5">{m.razonSocialEmisor}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {m.direccionEmisor}{m.ubigeoTexto ? ` · ${m.ubigeoTexto}` : ''}
                </p>
                <p className="text-[11px] text-slate-500">Sede de emisión: {m.sedeNombre}</p>
              </div>
            </div>
            <div className="border-2 border-slate-900 rounded-lg overflow-hidden text-center min-w-[230px] flex flex-col justify-center shrink-0">
              <div className="px-3 py-1.5 font-bold bg-white">R.U.C. N° {m.rucEmisor}</div>
              <div className="px-3 py-1.5 font-extrabold bg-slate-900 text-white uppercase tracking-wide text-[11px]">
                {m.tipoLabel}
              </div>
              <div className="px-3 py-1.5 font-mono text-base font-black bg-slate-50 whitespace-nowrap">
                {m.numeroCompleto}
              </div>
            </div>
          </div>

          {/* Datos Cliente y Operación */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 bg-slate-50 p-3.5 rounded-lg border border-slate-300">
            <div><strong>Cliente / Razón Social:</strong> {m.clienteNombre}</div>
            <div><strong>Fecha de Emisión:</strong> {m.fechaTexto}</div>
            <div><strong>{m.clienteDocLabel}:</strong> <span className="font-mono">{m.clienteDocNum}</span></div>
            <div>
              <strong>Moneda:</strong> SOLES (PEN) &nbsp;|&nbsp; <strong>Pago:</strong> {m.formaPago}
              {m.formaPago === 'CREDITO' && m.diasCredito ? ` (${m.diasCredito} días)` : ''}
            </div>
            <div className="sm:col-span-2"><strong>Dirección:</strong> {m.clienteDireccion}</div>
            {m.pesoTotal && (
              <div><strong>Peso Bruto Total:</strong> <span className="font-mono">{m.pesoTotal.toFixed(2)} kg</span></div>
            )}
            {m.fechaVencimiento && (
              <div>
                <strong>Vencimiento Crédito:</strong> <span className="font-mono">{m.fechaVencimiento}</span> ({m.cantidadCuotas} cuota{m.cantidadCuotas > 1 ? 's' : ''})
              </div>
            )}
            {m.refSerie && (
              <div className="sm:col-span-2">
                <strong>Documento de Referencia:</strong> {m.refSerie}-{String(m.refCorrelativo || '').padStart(8, '0')}
                {m.motivoNc ? ` · Motivo: ${m.motivoNc}` : ''}
              </div>
            )}
            {m.aplicaDetraccion && (
              <div className="sm:col-span-2 text-amber-900 font-semibold">
                <strong>Operación sujeta al SPOT (Detracción {m.porcentajeDetraccion}%):</strong> S/ {m.montoDetraccion.toFixed(2)}
                {m.cuentaDetraccion ? ` · Cuenta BN: ${m.cuentaDetraccion}` : ''}
              </div>
            )}
          </div>

          {/* Tabla de ítems */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-900 text-white text-[11px] uppercase">
                  <th className="p-2 text-center border border-slate-800 w-10">Item</th>
                  <th className="p-2 text-center border border-slate-800 w-20">Código</th>
                  <th className="p-2 border border-slate-800">Descripción</th>
                  <th className="p-2 text-center border border-slate-800 w-14">Und.</th>
                  <th className="p-2 text-right border border-slate-800 w-16">Cant.</th>
                  <th className="p-2 text-right border border-slate-800 w-20">Peso</th>
                  <th className="p-2 text-right border border-slate-800 w-24">P. Unit</th>
                  <th className="p-2 text-right border border-slate-800 w-24">Importe</th>
                </tr>
              </thead>
              <tbody>
                {m.itemsNormalizados.map((it) => (
                  <tr key={it.nro} className="even:bg-slate-50 border-b border-slate-200">
                    <td className="p-2 text-center border-x border-slate-200">{it.nro}</td>
                    <td className="p-2 text-center border-x border-slate-200 font-mono">{it.codigo}</td>
                    <td className="p-2 border-x border-slate-200">{it.descripcion}</td>
                    <td className="p-2 text-center border-x border-slate-200 uppercase">{it.unidad}</td>
                    <td className="p-2 text-right border-x border-slate-200 font-mono">{it.cantidadTexto.split(' ')[0]}</td>
                    <td className="p-2 text-right border-x border-slate-200 font-mono text-slate-700">{it.pesoKg > 0 ? `${it.pesoKg.toFixed(2)} kg` : '-'}</td>
                    <td className="p-2 text-right border-x border-slate-200 font-mono">S/ {it.precioUnit.toFixed(2)}</td>
                    <td className="p-2 text-right border-x border-slate-200 font-mono font-bold">S/ {it.subtotal.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pie con QR, Letras, CDR y Totales */}
          <div className="flex flex-col sm:flex-row justify-between items-stretch gap-4 pt-1">
            <div className="flex-1 flex items-start gap-3 border border-slate-300 rounded-lg p-3 bg-white">
              <QrSunatSvg cadena={m.qrContenido} size={96} />
              <div className="space-y-1 text-[11px] text-slate-700 min-w-0">
                {m.montoEnLetras && (
                  <div className="font-extrabold text-slate-900 pb-1 border-b border-dashed border-slate-300">
                    {m.montoEnLetras}
                  </div>
                )}
                {m.codigoHash && (
                  <div className="break-all">
                    <strong>Resumen Hash:</strong> <span className="font-mono">{m.codigoHash}</span>
                  </div>
                )}
                <div>
                  <strong>Canal / Estado SUNAT:</strong> {esBorrador ? 'BORRADOR (VISTA PREVIA)' : `${infoModo.etiqueta} · ${m.estadoSunat}`}
                </div>
                {m.mensajeCdr && (
                  <div className="text-emerald-800 font-semibold">
                    <strong>Constancia (CDR):</strong> {m.mensajeCdr}
                  </div>
                )}
              </div>
            </div>

            <div className="sm:w-64 border border-slate-300 rounded-lg overflow-hidden bg-slate-50 shrink-0 self-end w-full">
              <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
                <span>Op. Gravada:</span>
                <span className="font-mono">S/ {m.gravada.toFixed(2)}</span>
              </div>
              {m.exonerada > 0 && (
                <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
                  <span>Op. Exonerada:</span>
                  <span className="font-mono">S/ {m.exonerada.toFixed(2)}</span>
                </div>
              )}
              {m.inafecta > 0 && (
                <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
                  <span>Op. Inafecta:</span>
                  <span className="font-mono">S/ {m.inafecta.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
                <span>I.G.V. (18%):</span>
                <span className="font-mono">S/ {m.igv.toFixed(2)}</span>
              </div>
              <div className="flex justify-between px-3 py-2 bg-slate-900 text-white font-black text-sm">
                <span>TOTAL:</span>
                <span className="font-mono">S/ {m.total.toFixed(2)}</span>
              </div>
            </div>
          </div>

          <p className="text-center text-[10px] text-slate-500 pt-2 border-t border-slate-200">
            Representación impresa de la {m.tipoLabel} emitida electrónicamente{esDemo ? ' en entorno de pruebas Sandbox' : ' y autorizada ante la SUNAT'}.
          </p>
        </div>
      </div>
    </div>
  );
}
