import { useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, FileMinus2, Loader2, ShieldAlert, X } from 'lucide-react';
import api from '../../api';

const MOTIVOS_SUNAT_NC = [
  { codigo: '01', nombre: '01 - Anulación de la operación (recomendado para eliminar comprobante)' },
  { codigo: '02', nombre: '02 - Anulación por error en el RUC' },
  { codigo: '06', nombre: '06 - Devolución total de mercadería' },
  { codigo: '03', nombre: '03 - Corrección por error en la descripción' },
  { codigo: '10', nombre: '10 - Otros conceptos' }
];

/**
 * Modal unificado para anular / eliminar definitivamente Facturas (01) y Boletas (03)
 * emitiendo una Nota de Crédito Electrónica (07) válida ante SUNAT.
 */
export default function ModalAnularComprobanteNC({
  comprobante,
  configSunat = {},
  onClose,
  onAnulado
}) {
  const [codigoMotivoNc, setCodigoMotivoNc] = useState('01');
  const [motivo, setMotivo] = useState('Anulación de la operación');
  const [enviando, setEnviando] = useState(false);

  if (!comprobante) return null;

  const esFactura = comprobante.tipo_comprobante === '01';
  const serieNcPreview = esFactura ? 'FC01' : 'BC01';
  const numeroDocComp = `${comprobante.serie}-${String(comprobante.correlativo).padStart(8, '0')}`;
  const nombreDoc = esFactura ? 'Factura Electrónica' : 'Boleta de Venta Electrónica';
  const clienteNombre = comprobante.nombre_cliente || comprobante.cliente_nombre || 'Cliente';
  const clienteDoc = comprobante.documento_cliente || comprobante.cliente_numero_doc || '-';
  const modoReal = (comprobante.modo_emision || configSunat?.modo_integracion) === 'APISPERU';

  const handleConfirmar = async (e) => {
    e.preventDefault();
    if (!motivo.trim()) {
      return toast.error('Escribe el motivo de anulación para la Nota de Crédito.');
    }
    setEnviando(true);
    try {
      const res = await api.post('/facturacion/anular', {
        id_comprobante: comprobante.id_comprobante,
        codigo_motivo_nc: codigoMotivoNc,
        motivo: motivo.trim()
      });
      toast.success(res.data?.mensaje || 'Comprobante anulado mediante Nota de Crédito.');
      if (onAnulado) await onAnulado(res.data);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo emitir la Nota de Crédito de anulación.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      onClick={() => !enviando && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-rose-200 overflow-hidden my-6"
      >
        <div className="p-5 bg-rose-950 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileMinus2 size={19} className="text-rose-300" />
            <div>
              <h3 className="text-base font-bold !text-white" style={{ color: '#ffffff' }}>
                Eliminar / Anular con Nota de Crédito ({serieNcPreview})
              </h3>
              <p className="text-[11px] text-rose-200">
                {nombreDoc} {numeroDocComp}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={enviando}
            onClick={onClose}
            className="text-rose-200 hover:text-white p-1 rounded-lg cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleConfirmar} className="p-6 space-y-4 text-xs">
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-950 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <ShieldAlert size={15} className="text-emerald-700 shrink-0" />
              <span>Anulación tributaria definitiva mediante Nota de Crédito (07)</span>
            </div>
            <p className="text-[11px] leading-relaxed text-emerald-900">
              En lugar de usar Comunicación de Baja / derogación (que SUNAT rechaza pasado el plazo o según estado), se emitirá una{' '}
              <strong>Nota de Crédito Electrónica ({serieNcPreview})</strong>{' '}
              {modoReal ? 'directamente ante SUNAT vía APIsPERU' : 'en Modo Demo'}, dejando este comprobante sin efecto contable y fiscal.
            </p>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-2 gap-2">
            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Comprobante</span>
              <span className="font-mono font-bold text-slate-900">{numeroDocComp}</span>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Importe Total</span>
              <span className="font-mono font-bold text-slate-900">
                S/ {parseFloat(comprobante.monto_total || 0).toFixed(2)}
              </span>
            </div>
            <div className="col-span-2 pt-1 border-t border-slate-200/70">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Cliente</span>
              <span className="font-semibold text-slate-800">{clienteNombre}</span>{' '}
              <span className="font-mono text-slate-500">({clienteDoc})</span>
            </div>
          </div>

          {comprobante.estado_sunat === 'PENDIENTE_ENVIO' && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-[11px] flex items-start gap-2">
              <AlertTriangle size={15} className="text-amber-600 shrink-0 mt-0.5" />
              <span>
                Este comprobante figura como <strong>PENDIENTE_ENVIO</strong>. Si aún no fue confirmado, consulta primero su <strong>CDR</strong> en la tabla antes de emitir la Nota de Crédito.
              </span>
            </div>
          )}

          {comprobante.gre_serie && (
            <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl text-sky-900 text-[11px] flex items-start gap-2">
              <AlertTriangle size={15} className="text-sky-600 shrink-0 mt-0.5" />
              <span>
                Esta factura tiene vinculada la GRE{' '}
                <strong className="font-mono">
                  {comprobante.gre_serie}-{String(comprobante.gre_correlativo).padStart(8, '0')}
                </strong>. La Nota de Crédito anula la factura; si también necesitas quitar la guía del ERP, elimínala desde la pestaña <strong>Guías de Remisión</strong> (y dale de baja en SUNAT SOL si fue aceptada).
              </span>
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Motivo Tributario SUNAT (Catálogo 09) *
            </label>
            <select
              value={codigoMotivoNc}
              onChange={(e) => setCodigoMotivoNc(e.target.value)}
              className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold"
            >
              {MOTIVOS_SUNAT_NC.map((m) => (
                <option key={m.codigo} value={m.codigo}>
                  {m.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Sustento / Motivo de la Anulación *
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej: Anulación de la operación por error en datos / cliente desistió"
              className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-rose-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={enviando}
              onClick={onClose}
              className="px-4 py-2.5 text-slate-600 hover:bg-slate-100 font-bold rounded-xl cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={enviando}
              className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {enviando ? <Loader2 size={14} className="animate-spin" /> : <FileMinus2 size={14} />}
              <span>{enviando ? 'Emitiendo Nota de Crédito...' : `Emitir Nota de Crédito (${serieNcPreview})`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
