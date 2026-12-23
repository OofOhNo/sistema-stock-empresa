import { useEffect, useState } from 'react';
import {
  X, ShieldCheck, Building2, FileText, Receipt, FileMinus2, Truck,
  Sparkles, Loader2, AlertTriangle, Check, Plus, Trash2
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../api';

function inicializarFiltrosUsuario(usuario) {
  const listaRaw = Array.isArray(usuario?.facturacion_filtros_clientes)
    ? usuario.facturacion_filtros_clientes
    : [];
  const limpios = listaRaw
    .map((f) => ({
      ruc: String(f?.ruc || '').replace(/[^0-9]/g, '').trim(),
      razon_social: String(f?.razon_social || '').trim().replace(/\s+/g, ' ')
    }))
    .filter((f) => f.ruc || f.razon_social);
  if (limpios.length > 0) return limpios;

  const rucLegacy = String(usuario?.facturacion_filtro_ruc || '').replace(/[^0-9]/g, '').trim();
  const razonLegacy = String(usuario?.facturacion_filtro_razon_social || '').trim().replace(/\s+/g, ' ');
  if (rucLegacy || razonLegacy) {
    return [{ ruc: rucLegacy, razon_social: razonLegacy }];
  }
  return [];
}

export default function ModalAccesoFacturacionUsuario({
  usuario,
  rolTieneFacturacion = true,
  onActivarFacturacionRol = null,
  onClose,
  onGuardado
}) {
  const [clientes, setClientes] = useState([]);
  const [cargandoClientes, setCargandoClientes] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [activandoRol, setActivandoRol] = useState(false);

  const [seccionFacturacion, setSeccionFacturacion] = useState(() => usuario?.seccion_facturacion || 'AMBAS');
  const [soloCliente, setSoloCliente] = useState(() => Boolean(usuario?.facturacion_solo_cliente));
  const [filtrosClientes, setFiltrosClientes] = useState(() => inicializarFiltrosUsuario(usuario));
  const [nuevoRuc, setNuevoRuc] = useState('');
  const [nuevaRazon, setNuevaRazon] = useState('');
  const [puedeVerFacturas, setPuedeVerFacturas] = useState(() => usuario?.puede_ver_facturas !== false);
  const [puedeVerBoletas, setPuedeVerBoletas] = useState(() => usuario?.puede_ver_boletas !== false);
  const [puedeVerNotasCredito, setPuedeVerNotasCredito] = useState(() => usuario?.puede_ver_notas_credito !== false);
  const [puedeVerGuias, setPuedeVerGuias] = useState(() => usuario?.puede_ver_guias !== false);
  const [puedeVerNotasPedido, setPuedeVerNotasPedido] = useState(() => usuario?.puede_ver_notas_pedido !== false);
  const [puedeVerEstadoSunat, setPuedeVerEstadoSunat] = useState(() => usuario?.puede_ver_estado_sunat !== false);
  const [puedeVerCreaSistema, setPuedeVerCreaSistema] = useState(() => {
    if (usuario?.puede_ver_crea_sistema === true) return 'SI';
    if (usuario?.puede_ver_crea_sistema === false) return 'NO';
    return 'ROL';
  });

  useEffect(() => {
    let alive = true;
    api.get('/clientes')
      .then((res) => {
        if (!alive) return;
        const lista = res.data?.clientes || res.data?.datos || (Array.isArray(res.data) ? res.data : []);
        setClientes(lista);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setCargandoClientes(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!usuario) return null;

  const esCuentaAdmin = usuario.nombre_rol === 'Admin Central' || usuario.rol === 'Admin Central';

  const agregarEmpresaFiltro = (rucRaw, razonRaw) => {
    const ruc = String(rucRaw || '').replace(/[^0-9]/g, '').trim();
    const razon_social = String(razonRaw || '').trim().replace(/\s+/g, ' ');
    if (!ruc && !razon_social) {
      toast.error('Ingresa al menos un RUC o una Razón Social.');
      return false;
    }
    const clave = `${ruc}|${razon_social.toLowerCase()}`;
    if (filtrosClientes.some((f) => `${f.ruc}|${f.razon_social.toLowerCase()}` === clave)) {
      toast('Esa empresa ya está en la lista.', { icon: 'ℹ️' });
      return false;
    }
    setFiltrosClientes((prev) => [...prev, { ruc, razon_social }]);
    if (!soloCliente) setSoloCliente(true);
    if (seccionFacturacion === 'AMBAS' || seccionFacturacion === 'PEDIDOS' || seccionFacturacion === 'MANUAL') {
      setSeccionFacturacion('CONSULTA');
    }
    return true;
  };

  const aplicarClienteSeleccionado = (idCliente) => {
    const cli = clientes.find((c) => String(c.id_cliente) === String(idCliente));
    if (!cli) return;
    agregarEmpresaFiltro(
      cli.numero_documento || '',
      cli.razon_social_o_nombre || cli.nombre_comercial || ''
    );
  };

  const quitarEmpresaFiltro = (idx) => {
    setFiltrosClientes((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleToggleSoloCliente = (activo) => {
    setSoloCliente(activo);
    if (activo) {
      if (seccionFacturacion === 'AMBAS') {
        setSeccionFacturacion('CONSULTA');
      }
      setPuedeVerNotasPedido(false);
      setPuedeVerEstadoSunat(false);
    }
  };

  const handleGuardar = async (e) => {
    e.preventDefault();
    let listaFinal = [...filtrosClientes];
    if (soloCliente && (nuevoRuc.trim() || nuevaRazon.trim())) {
      const rucExtra = nuevoRuc.replace(/[^0-9]/g, '').trim();
      const razonExtra = nuevaRazon.trim().replace(/\s+/g, ' ');
      const claveExtra = `${rucExtra}|${razonExtra.toLowerCase()}`;
      if ((rucExtra || razonExtra) && !listaFinal.some((f) => `${f.ruc}|${f.razon_social.toLowerCase()}` === claveExtra)) {
        listaFinal.push({ ruc: rucExtra, razon_social: razonExtra });
      }
    }

    if (soloCliente && listaFinal.length === 0) {
      toast('Aviso: no agregaste ningún RUC ni Razón Social; este usuario no verá ningún documento hasta que agregues al menos una empresa.', {
        icon: '⚠️'
      });
    }

    setGuardando(true);
    try {
      const payload = {
        seccion_facturacion: seccionFacturacion,
        facturacion_solo_cliente: esCuentaAdmin ? false : soloCliente,
        facturacion_filtros_clientes: esCuentaAdmin ? [] : listaFinal,
        facturacion_filtro_ruc: esCuentaAdmin ? null : (listaFinal[0]?.ruc || null),
        facturacion_filtro_razon_social: esCuentaAdmin ? null : (listaFinal[0]?.razon_social || null),
        puede_ver_facturas: esCuentaAdmin ? true : puedeVerFacturas,
        puede_ver_boletas: esCuentaAdmin ? true : puedeVerBoletas,
        puede_ver_notas_credito: esCuentaAdmin ? true : puedeVerNotasCredito,
        puede_ver_guias: esCuentaAdmin ? true : puedeVerGuias,
        puede_ver_notas_pedido: esCuentaAdmin ? true : puedeVerNotasPedido,
        puede_ver_estado_sunat: esCuentaAdmin ? true : puedeVerEstadoSunat,
        puede_ver_crea_sistema:
          puedeVerCreaSistema === 'SI' ? true
            : puedeVerCreaSistema === 'NO' ? false : null
      };

      const res = await api.put(`/usuarios/${usuario.id_usuario}/configuracion`, payload);
      toast.success(res.data?.mensaje || `Permisos de facturación actualizados para ${usuario.nombre_completo}.`);
      onGuardado?.(res.data?.usuario);
      onClose?.();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo guardar la configuración.');
    } finally {
      setGuardando(false);
    }
  };

  const docOptions = [
    {
      id: 'facturas',
      label: 'Facturas (01)',
      desc: 'Comprobantes electrónicos Serie F',
      icon: FileText,
      checked: esCuentaAdmin ? true : puedeVerFacturas,
      onChange: () => setPuedeVerFacturas((v) => !v)
    },
    {
      id: 'boletas',
      label: 'Boletas (03)',
      desc: 'Boletas de venta y boletas automáticas',
      icon: Receipt,
      checked: esCuentaAdmin ? true : puedeVerBoletas,
      onChange: () => setPuedeVerBoletas((v) => !v)
    },
    {
      id: 'nc',
      label: 'Notas de Crédito (07)',
      desc: 'Anulaciones y ajustes Serie FC / BC',
      icon: FileMinus2,
      checked: esCuentaAdmin ? true : puedeVerNotasCredito,
      onChange: () => setPuedeVerNotasCredito((v) => !v)
    },
    {
      id: 'guias',
      label: 'Guías de Remisión (GRE)',
      desc: 'Guías remitente / transportista Serie T',
      icon: Truck,
      checked: esCuentaAdmin ? true : puedeVerGuias,
      onChange: () => setPuedeVerGuias((v) => !v)
    }
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-blue-950 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-bold text-base truncate">
                Acceso en Facturación y Promoción
              </h3>
              <p className="text-xs text-slate-300 truncate">
                {usuario.nombre_completo} · {usuario.nombre_rol || 'Usuario'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleGuardar} className="p-6 space-y-5 overflow-y-auto text-xs">
          {esCuentaAdmin && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-semibold">
              Las cuentas con rol <strong>Admin Central</strong> siempre tienen acceso completo a todos los comprobantes y guías. Solo puedes ajustar la visibilidad individual de &ldquo;Crea tu propio sistema&rdquo;.
            </div>
          )}

          {!esCuentaAdmin && !rolTieneFacturacion && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <span>
                  El rol <strong>{usuario.nombre_rol}</strong> tiene desactivado el módulo <strong>Facturación</strong>. Actívalo para que este usuario pueda entrar a ver sus comprobantes.
                </span>
              </div>
              {onActivarFacturacionRol && (
                <button
                  type="button"
                  disabled={activandoRol}
                  onClick={async () => {
                    setActivandoRol(true);
                    try {
                      await onActivarFacturacionRol();
                    } finally {
                      setActivandoRol(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {activandoRol ? 'Activando...' : 'Activar en su rol'}
                </button>
              )}
            </div>
          )}

          {/* 1. Sección de Facturación */}
          <div className="space-y-1.5">
            <label className="block font-bold text-slate-700 uppercase tracking-wider">
              Modo de uso en Facturación
            </label>
            <select
              disabled={esCuentaAdmin || guardando}
              value={seccionFacturacion}
              onChange={(e) => setSeccionFacturacion(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl font-semibold text-slate-800 disabled:bg-slate-100"
            >
              <option value="AMBAS">Ambas (Facturación por Pedidos y Manual)</option>
              <option value="PEDIDOS">Solo Facturación por Pedidos</option>
              <option value="MANUAL">Solo Facturación Manual</option>
              <option value="CONSULTA">Solo Consulta (ver y descargar documentos, sin emitir)</option>
            </select>
          </div>

          {/* 2. Restricción exclusiva por Cliente (RUC / Razón Social) */}
          <div className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/40 space-y-3">
            <label className={`flex items-start gap-3 ${esCuentaAdmin ? 'opacity-60' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                disabled={esCuentaAdmin || guardando}
                checked={esCuentaAdmin ? false : soloCliente}
                onChange={(e) => handleToggleSoloCliente(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-indigo-600 rounded"
              />
              <div>
                <span className="font-bold text-blue-950 text-sm flex items-center gap-1.5">
                  <Building2 size={15} className="text-indigo-600" />
                  <span>Restringir solo a facturas y documentos de su empresa (Usuario Cliente)</span>
                </span>
                <p className="text-slate-600 mt-0.5">
                  Si se activa, este usuario <strong>no verá comprobantes de otros clientes</strong>; únicamente los que coincidan con el RUC o la Razón Social indicados abajo (validado en servidor).
                </p>
              </div>
            </label>

            {soloCliente && !esCuentaAdmin && (
              <div className="space-y-3 pt-2 border-t border-indigo-200/70">
                <div>
                  <label className="block font-bold text-indigo-950 mb-1">
                    Agregar empresa desde cliente registrado
                  </label>
                  <select
                    disabled={cargandoClientes || guardando}
                    value=""
                    onChange={(e) => {
                      if (e.target.value) aplicarClienteSeleccionado(e.target.value);
                    }}
                    className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl font-medium text-slate-800"
                  >
                    <option value="">
                      {cargandoClientes ? 'Cargando clientes...' : '-- Seleccionar cliente para agregar a la lista --'}
                    </option>
                    {clientes.map((c) => (
                      <option key={c.id_cliente} value={c.id_cliente}>
                        {c.razon_social_o_nombre} ({c.numero_documento || 'Sin doc'})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-4">
                    <label className="block font-bold text-slate-700 mb-1">
                      RUC / Documento
                    </label>
                    <input
                      type="text"
                      value={nuevoRuc}
                      onChange={(e) => setNuevoRuc(e.target.value)}
                      placeholder="Ej: 20607411311"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <label className="block font-bold text-slate-700 mb-1">
                      Razón Social / Empresa
                    </label>
                    <input
                      type="text"
                      value={nuevaRazon}
                      onChange={(e) => setNuevaRazon(e.target.value)}
                      placeholder="Ej: GILMA DISTRIBUCIONES S.A.C."
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-semibold focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      disabled={guardando}
                      onClick={() => {
                        if (agregarEmpresaFiltro(nuevoRuc, nuevaRazon)) {
                          setNuevoRuc('');
                          setNuevaRazon('');
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>Agregar</span>
                    </button>
                  </div>
                </div>

                {/* Lista de empresas autorizadas */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-indigo-950">
                      Empresas / Razones Sociales autorizadas ({filtrosClientes.length})
                    </span>
                  </div>
                  {filtrosClientes.length === 0 ? (
                    <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 flex items-start gap-2">
                      <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        Agrega al menos un <strong>RUC</strong> o <strong>Razón Social</strong>. Mientras la lista esté vacía, por seguridad este usuario no verá ningún comprobante ni guía.
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                      {filtrosClientes.map((emp, idx) => (
                        <div
                          key={`${emp.ruc}-${emp.razon_social}-${idx}`}
                          className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-indigo-200"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 block truncate">
                              {emp.razon_social || 'Por RUC'}
                            </span>
                            <span className="text-[11px] font-mono text-slate-500">
                              {emp.ruc ? `RUC: ${emp.ruc}` : 'Sin RUC (solo coincidencia por razón social)'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => quitarEmpresaFiltro(idx)}
                            title="Quitar empresa"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 3. Visibilidad granular por tipo de documento */}
          <div className="space-y-2.5">
            <label className="block font-bold text-slate-700 uppercase tracking-wider">
              Documentos que puede ver en Facturación
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {docOptions.map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={esCuentaAdmin || guardando}
                    onClick={opt.onChange}
                    className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed ${
                      opt.checked
                        ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                        : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Icon size={16} className={`mt-0.5 shrink-0 ${opt.checked ? 'text-emerald-600' : 'text-slate-400'}`} />
                      <div className="min-w-0">
                        <div className="font-bold text-xs">{opt.label}</div>
                        <div className="text-[11px] opacity-80 truncate">{opt.desc}</div>
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                        opt.checked
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-300 text-transparent'
                      }`}
                    >
                      <Check size={13} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3.5. Opciones de vista limpia (ocultar elementos internos/técnicos) */}
          <div className="space-y-2.5">
            <label className="block font-bold text-slate-700 uppercase tracking-wider">
              Elementos internos y técnicos (Vista limpia para clientes)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={esCuentaAdmin || guardando}
                onClick={() => setPuedeVerNotasPedido((v) => !v)}
                className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed ${
                  (esCuentaAdmin ? true : puedeVerNotasPedido)
                    ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold text-xs">Pestaña Notas de Pedido</div>
                  <div className="text-[11px] opacity-80">Documentos internos previos a factura</div>
                </div>
                <span
                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                    (esCuentaAdmin ? true : puedeVerNotasPedido)
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-white border-slate-300 text-transparent'
                  }`}
                >
                  <Check size={13} />
                </span>
              </button>
              <button
                type="button"
                disabled={esCuentaAdmin || guardando}
                onClick={() => setPuedeVerEstadoSunat((v) => !v)}
                className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed ${
                  (esCuentaAdmin ? true : puedeVerEstadoSunat)
                    ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold text-xs">Estado técnico SUNAT</div>
                  <div className="text-[11px] opacity-80">Barra de conexión, Sandbox/APIsPERU y CDR técnico</div>
                </div>
                <span
                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                    (esCuentaAdmin ? true : puedeVerEstadoSunat)
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-white border-slate-300 text-transparent'
                  }`}
                >
                  <Check size={13} />
                </span>
              </button>
            </div>
          </div>

          {/* 4. Sección promocional "Crea tu propio sistema" */}
          <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <Sparkles size={16} className="text-amber-600 mt-0.5 shrink-0" />
              <div>
                <h4 className="font-bold text-slate-900">
                  Sección promocional &ldquo;Crea tu propio sistema&rdquo;
                </h4>
                <p className="text-slate-600 text-[11px]">
                  Por defecto sigue lo configurado para su rol en <strong>Permisos por Rol</strong>, pero puedes mostrarla u ocultarla específicamente para este usuario.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { val: 'ROL', label: 'Según su rol' },
                { val: 'SI', label: 'Siempre mostrar' },
                { val: 'NO', label: 'Ocultar' }
              ].map((op) => (
                <button
                  key={op.val}
                  type="button"
                  disabled={guardando}
                  onClick={() => setPuedeVerCreaSistema(op.val)}
                  className={`py-2 px-3 rounded-xl border font-bold text-xs transition cursor-pointer ${
                    puedeVerCreaSistema === op.val
                      ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-2xs'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50'
                  }`}
                >
                  {op.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={guardando}
              onClick={onClose}
              className="px-4 py-2 font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {guardando && <Loader2 size={14} className="animate-spin" />}
              <span>{guardando ? 'Guardando...' : 'Guardar Acceso'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
