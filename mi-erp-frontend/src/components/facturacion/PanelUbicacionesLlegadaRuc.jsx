import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Loader2, MapPin, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  consultarPuntosLlegadaRucApi,
  eliminarPuntoLlegadaRucApi,
  guardarPuntoLlegadaRucApi,
  parsearEstablecimientosSunat
} from './greUtils';

/**
 * Gestor de múltiples sucursales y ubicaciones de llegada (para Guías de Remisión) asociado al RUC/DNI de un cliente.
 * No usa <form> interno para poder incrustarse dentro del modal de edición de Clientes.
 */
export default function PanelUbicacionesLlegadaRuc({ ruc = '', soloLectura = false }) {
  const [puntos, setPuntos] = useState([]);
  const [meta, setMeta] = useState({ tiene_token_anexos: false });
  const [cargando, setCargando] = useState(false);
  const [abiertoNuevo, setAbiertoNuevo] = useState(false);
  const [abiertoPegar, setAbiertoPegar] = useState(false);
  const [textoSunat, setTextoSunat] = useState('');
  const [importandoSunat, setImportandoSunat] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [eliminandoId, setEliminandoId] = useState(null);
  const [nuevo, setNuevo] = useState({
    tipo: 'SUCURSAL / ANEXO',
    ubigeo: '',
    direccion: ''
  });

  const rucLimpio = String(ruc || '').trim();

  const recargar = useCallback(async () => {
    if (!rucLimpio || rucLimpio === '00000000' || rucLimpio.length < 8) {
      setPuntos([]);
      return;
    }
    setCargando(true);
    try {
      const res = await consultarPuntosLlegadaRucApi(rucLimpio);
      setPuntos(res.puntos || []);
      setMeta(res.meta || { tiene_token_anexos: false });
    } catch {
      setPuntos([]);
    } finally {
      setCargando(false);
    }
  }, [rucLimpio]);

  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => {
      if (alive) void recargar();
    });
    return () => {
      alive = false;
    };
  }, [recargar]);

  if (!rucLimpio || rucLimpio === '00000000' || rucLimpio.length < 8) return null;

  const handleAgregar = async () => {
    if (!nuevo.direccion.trim()) {
      return toast.error('Escribe la dirección de la sucursal o punto de llegada.');
    }
    if (nuevo.ubigeo && !/^\d{6}$/.test(nuevo.ubigeo.trim())) {
      return toast.error('El Ubigeo debe tener 6 dígitos (ej: 040101) o quedar vacío.');
    }
    setGuardando(true);
    try {
      await guardarPuntoLlegadaRucApi({
        ruc: rucLimpio,
        tipo: nuevo.tipo || 'SUCURSAL / ANEXO',
        ubigeo: nuevo.ubigeo.trim(),
        direccion: nuevo.direccion.trim()
      });
      toast.success('Ubicación de llegada guardada para este cliente.');
      setNuevo({ tipo: 'SUCURSAL / ANEXO', ubigeo: '', direccion: '' });
      setAbiertoNuevo(false);
      await recargar();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo guardar la ubicación de llegada.');
    } finally {
      setGuardando(false);
    }
  };

  const handleImportarSunat = async () => {
    const lista = parsearEstablecimientosSunat(textoSunat);
    if (lista.length === 0) {
      return toast.error('No se reconocieron establecimientos. Pega las filas de SUNAT con Tipo, Ubigeo (6 díg.) y Domicilio.');
    }
    setImportandoSunat(true);
    let ok = 0;
    try {
      for (const item of lista) {
        await guardarPuntoLlegadaRucApi({
          ruc: rucLimpio,
          tipo: item.tipo,
          ubigeo: item.ubigeo,
          direccion: item.direccion
        });
        ok += 1;
      }
      toast.success(`${ok} ubicación${ok === 1 ? '' : 'es'} importada${ok === 1 ? '' : 's'} correctamente.`);
      setTextoSunat('');
      setAbiertoPegar(false);
      await recargar();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || `Se importaron ${ok} de ${lista.length} ubicaciones.`);
    } finally {
      setImportandoSunat(false);
    }
  };

  const handleEliminar = async (pt) => {
    if (!pt?.id_punto_llegada) return;
    setEliminandoId(pt.id_punto_llegada);
    try {
      await eliminarPuntoLlegadaRucApi(pt.id_punto_llegada);
      toast.success('Ubicación eliminada.');
      setPuntos((prev) => prev.filter((p) => p.id_punto_llegada !== pt.id_punto_llegada));
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo eliminar la ubicación.');
    } finally {
      setEliminandoId(null);
    }
  };

  return (
    <div className="p-3.5 bg-sky-50/60 border border-sky-200 rounded-xl space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-sky-950">
          <MapPin size={14} className="text-sky-600" />
          <span>Ubicaciones de Llegada / Sucursales para Guías GRE ({puntos.length})</span>
          {cargando && <Loader2 size={12} className="animate-spin text-sky-600" />}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void recargar()}
            disabled={cargando}
            className="p-1.5 text-sky-700 hover:bg-sky-100 rounded-lg cursor-pointer"
            title="Actualizar desde BD / SUNAT"
          >
            <RefreshCw size={12} className={cargando ? 'animate-spin' : ''} />
          </button>
          {!soloLectura && (
            <>
              <button
                type="button"
                onClick={() => {
                  setAbiertoPegar((v) => !v);
                  setAbiertoNuevo(false);
                }}
                className="px-2.5 py-1 bg-white hover:bg-sky-100 text-sky-800 border border-sky-300 rounded-lg font-bold cursor-pointer"
              >
                {abiertoPegar ? 'Cerrar' : 'Pegar de SUNAT'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAbiertoNuevo((v) => !v);
                  setAbiertoPegar(false);
                }}
                className="px-2.5 py-1 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={12} />
                <span>{abiertoNuevo ? 'Cerrar' : 'Agregar sucursal'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {abiertoPegar && !soloLectura && (
        <div className="p-2.5 bg-white border border-sky-200 rounded-lg space-y-2">
          <p className="text-[11px] text-slate-600 leading-snug">
            Copia las filas de la tabla <strong>Establecimientos</strong> desde el portal SUNAT y pégalas aquí (detecta automáticamente Tipo, Ubigeo de 6 dígitos y Domicilio):
          </p>
          <textarea
            rows={4}
            value={textoSunat}
            onChange={(e) => setTextoSunat(e.target.value)}
            placeholder={'DOMICILIO FISCAL\t211101\tJR. LAMPA NRO. 321 PUNO - SAN ROMAN - JULIACA\nVIKINGOS GRILL\t040126\tCAL. FELIPE TAMASO MARINETTI MZ. 10 LOTE. 10 AREQUIPA - YANAHUARA'}
            className="w-full p-2 border border-slate-300 rounded-lg text-[11px] font-mono bg-slate-50 focus:bg-white outline-none focus:ring-2 focus:ring-sky-500"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAbiertoPegar(false)}
              className="px-2.5 py-1 text-slate-500 hover:bg-slate-100 rounded-lg font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={importandoSunat}
              onClick={() => void handleImportarSunat()}
              className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold cursor-pointer disabled:opacity-50"
            >
              {importandoSunat ? 'Importando...' : 'Importar establecimientos'}
            </button>
          </div>
        </div>
      )}

      {abiertoNuevo && !soloLectura && (
        <div className="p-2.5 bg-white border border-sky-200 rounded-lg space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={nuevo.tipo}
              onChange={(e) => setNuevo((prev) => ({ ...prev, tipo: e.target.value }))}
              className="p-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
            >
              <option value="SUCURSAL / ANEXO">SUCURSAL / ANEXO</option>
              <option value="LOCAL COMERCIAL">LOCAL COMERCIAL</option>
              <option value="ALMACÉN / DEPÓSITO">ALMACÉN / DEPÓSITO</option>
              <option value="TIENDA / PUNTO VENTA">TIENDA / PUNTO VENTA</option>
            </select>
            <input
              type="text"
              maxLength={6}
              value={nuevo.ubigeo}
              onChange={(e) => setNuevo((prev) => ({ ...prev, ubigeo: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
              placeholder="Ubigeo 6 díg. (ej: 040101)"
              className="p-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold bg-white"
            />
            <input
              type="text"
              value={nuevo.direccion}
              onChange={(e) => setNuevo((prev) => ({ ...prev, direccion: e.target.value }))}
              placeholder="Dirección completa de entrega *"
              className="p-1.5 border border-slate-300 rounded-lg text-xs bg-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAbiertoNuevo(false)}
              className="px-2.5 py-1 text-slate-500 hover:bg-slate-100 rounded-lg font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={() => void handleAgregar()}
              className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold cursor-pointer disabled:opacity-50"
            >
              {guardando ? 'Guardando...' : 'Guardar Ubicación'}
            </button>
          </div>
        </div>
      )}

      {puntos.length === 0 ? (
        <p className="text-[11px] text-slate-500">
          {cargando ? 'Consultando establecimientos...' : 'No hay ubicaciones registradas aún para este documento.'}
        </p>
      ) : (
        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
          {puntos.map((pt) => (
            <div
              key={pt.id_punto_llegada || pt.direccion}
              className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-sky-100"
            >
              <div className="min-w-0">
                <div className="font-bold text-slate-800 truncate">
                  {pt.ubigeo ? `[${pt.ubigeo}] ` : ''}
                  <span className="text-sky-800">{pt.tipo}</span> — {pt.direccion}
                </div>
              </div>
              {!soloLectura && pt.origen !== 'SUNAT' && pt.origen !== 'SUNAT_ANEXO' && pt.id_punto_llegada && (
                <button
                  type="button"
                  disabled={eliminandoId === pt.id_punto_llegada}
                  onClick={() => void handleEliminar(pt)}
                  title="Eliminar ubicación guardada"
                  className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer shrink-0"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {!meta.tiene_token_anexos && (
        <p className="text-[10px] text-sky-800 leading-relaxed">
          SUNAT no ofrece API gratuita sin token para establecimientos anexos; solo devuelve el Domicilio Fiscal principal. Usa <strong>Pegar de SUNAT</strong> o <strong>Agregar sucursal</strong> aquí, o configura un token de <strong>apiperu.dev / apis.net.pe v2</strong> en Facturación → Config. SUNAT para traerlos automáticamente.
        </p>
      )}
    </div>
  );
}
