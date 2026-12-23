import { useMemo, useState } from 'react';
import {
  Search, ShieldCheck, Building2, CheckCircle2, XCircle, Sparkles, SlidersHorizontal, FileText
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../api';

export default function PanelFacturacionClientes({
  usuarios = [],
  roles = [],
  permisosLista = [],
  puedeEditar = false,
  onConfigurarUsuario,
  onPermisoRolActualizado
}) {
  const [busqueda, setBusqueda] = useState('');
  const [soloClientesFiltro, setSoloClientesFiltro] = useState(false);
  const [actualizandoRolId, setActualizandoRolId] = useState(null);

  const mapaFacturacionPorRol = useMemo(() => {
    const mapa = {};
    for (const r of roles) {
      if (r.nombre === 'Admin Central' || Number(r.id_rol) === 1) {
        mapa[r.id_rol] = { puede_ver: true, puede_editar: true };
        continue;
      }
      const p = permisosLista.find(
        (x) => Number(x.rol_id) === Number(r.id_rol) && x.modulo === 'facturacion'
      );
      mapa[r.id_rol] = {
        puede_ver: Boolean(p?.puede_ver || p?.puede_editar),
        puede_editar: Boolean(p?.puede_editar)
      };
    }
    return mapa;
  }, [roles, permisosLista]);

  const mapaPromoPorRol = useMemo(() => {
    const mapa = {};
    for (const r of roles) {
      if (r.nombre === 'Admin Central' || Number(r.id_rol) === 1) {
        mapa[r.id_rol] = true;
        continue;
      }
      const p = permisosLista.find(
        (x) => Number(x.rol_id) === Number(r.id_rol) && x.modulo === 'crea_tu_sistema'
      );
      mapa[r.id_rol] = Boolean(p?.puede_ver || p?.puede_editar);
    }
    return mapa;
  }, [roles, permisosLista]);

  const obtenerListaEmpresasUsuario = (u) => {
    const arr = Array.isArray(u?.facturacion_filtros_clientes) ? u.facturacion_filtros_clientes : [];
    const validos = arr.filter((f) => f?.ruc || f?.razon_social);
    if (validos.length > 0) return validos;
    if (u?.facturacion_filtro_ruc || u?.facturacion_filtro_razon_social) {
      return [{ ruc: u.facturacion_filtro_ruc || '', razon_social: u.facturacion_filtro_razon_social || '' }];
    }
    return [];
  };

  const usuariosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return usuarios.filter((u) => {
      if (soloClientesFiltro && !u.facturacion_solo_cliente) return false;
      if (!q) return true;
      const empLista = obtenerListaEmpresasUsuario(u);
      const matchEmp = empLista.some(
        (e) =>
          (e.ruc || '').toLowerCase().includes(q) ||
          (e.razon_social || '').toLowerCase().includes(q)
      );
      return (
        (u.nombre_completo || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.nombre_rol || '').toLowerCase().includes(q) ||
        matchEmp
      );
    });
  }, [usuarios, busqueda, soloClientesFiltro]);

  const toggleFacturacionRol = async (rolObj) => {
    if (!puedeEditar || !rolObj || Number(rolObj.id_rol) === 1 || rolObj.nombre === 'Admin Central') return;
    const actual = mapaFacturacionPorRol[rolObj.id_rol] || { puede_ver: false, puede_editar: false };
    const nuevoVer = !actual.puede_ver;
    setActualizandoRolId(rolObj.id_rol);
    try {
      await api.put('/usuarios/permisos', {
        rol_id: rolObj.id_rol,
        modulo: 'facturacion',
        puede_ver: nuevoVer,
        puede_editar: nuevoVer ? Boolean(actual.puede_editar) : false
      });
      toast.success(
        nuevoVer
          ? `Facturación activada para el rol "${rolObj.nombre}".`
          : `Facturación ocultada para el rol "${rolObj.nombre}".`
      );
      onPermisoRolActualizado?.();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo actualizar el permiso del rol.');
    } finally {
      setActualizandoRolId(null);
    }
  };

  const togglePromoRol = async (rolObj) => {
    if (!puedeEditar || !rolObj || Number(rolObj.id_rol) === 1 || rolObj.nombre === 'Admin Central') return;
    const nuevoVer = !mapaPromoPorRol[rolObj.id_rol];
    setActualizandoRolId(`promo-${rolObj.id_rol}`);
    try {
      await api.put('/usuarios/permisos', {
        rol_id: rolObj.id_rol,
        modulo: 'crea_tu_sistema',
        puede_ver: nuevoVer,
        puede_editar: false
      });
      toast.success(
        nuevoVer
          ? `"Crea tu propio sistema" visible para "${rolObj.nombre}".`
          : `"Crea tu propio sistema" oculto para "${rolObj.nombre}".`
      );
      onPermisoRolActualizado?.();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo actualizar la visibilidad promocional.');
    } finally {
      setActualizandoRolId(null);
    }
  };

  const modosTexto = {
    AMBAS: 'Ambas (Pedidos y Manual)',
    PEDIDOS: 'Solo Pedidos',
    MANUAL: 'Solo Manual',
    CONSULTA: 'Solo Consulta'
  };

  const renderDocChip = (label, activo) => (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
        activo
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-rose-50 text-rose-600 border-rose-200 line-through opacity-80'
      }`}
    >
      {activo ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
      {label}
    </span>
  );

  return (
    <div className="space-y-5">
      {/* 1. Interruptores rápidos por ROL: ¿Puede ver Facturación? / ¿Ve Crea tu propio sistema? */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheck size={20} className="text-indigo-600 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm sm:text-base font-bold text-blue-950">
              1. Acceso rápido por Rol: Facturación y &ldquo;Crea tu propio sistema&rdquo;
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Activa o desactiva en un clic si cada rol (por ejemplo <strong>Cliente</strong>) puede ver el módulo de <strong>Facturación</strong> y la sección promocional de <strong>E&amp;E SOFTWARE</strong>.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {roles.map((r) => {
            const esAdmin = Number(r.id_rol) === 1 || r.nombre === 'Admin Central';
            const veFact = mapaFacturacionPorRol[r.id_rol]?.puede_ver;
            const vePromo = mapaPromoPorRol[r.id_rol];
            return (
              <div
                key={r.id_rol}
                className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 truncate">{r.nombre}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-500 shrink-0">
                    {r.total_usuarios || 0} usr.
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={esAdmin || !puedeEditar || actualizandoRolId === r.id_rol}
                    onClick={() => toggleFacturacionRol(r)}
                    className={`flex-1 min-w-[125px] px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed ${
                      veFact
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                        : 'bg-white text-slate-500 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <FileText size={12} />
                    <span>{veFact ? 'Facturación: SÍ' : 'Facturación: NO'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={esAdmin || !puedeEditar || actualizandoRolId === `promo-${r.id_rol}`}
                    onClick={() => togglePromoRol(r)}
                    className={`flex-1 min-w-[115px] px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed ${
                      vePromo
                        ? 'bg-[#0F2557] text-[#7EE8FA] border-[#1D63ED] hover:bg-[#1D63ED] hover:text-white'
                        : 'bg-white text-slate-500 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <Sparkles size={12} />
                    <span>{vePromo ? 'Promo E&E: SÍ' : 'Promo E&E: NO'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Asignación por usuario: qué Razón Social / RUC ve qué facturas y qué documentos */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-start gap-2.5">
            <Building2 size={20} className="text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-blue-950">
                2. Qué Razón Social / RUC puede ver cada usuario (Facturas, Boletas, NC y Guías)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Pulsa <strong>Configurar</strong> en cualquier usuario para asignarle su RUC o Razón Social (evitando que vea facturas de otros clientes) y elegir qué tipos de comprobante puede ver.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar usuario, RUC o razón social..."
                className="pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs w-60 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={soloClientesFiltro}
                onChange={(e) => setSoloClientesFiltro(e.target.checked)}
                className="rounded accent-indigo-600"
              />
              <span>Solo restringidos</span>
            </label>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {usuariosFiltrados.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No se encontraron usuarios con ese filtro.
            </div>
          ) : (
            usuariosFiltrados.map((u) => {
              const esAdmin = u.nombre_rol === 'Admin Central' || Number(u.rol_id) === 1;
              const rolTieneFact = mapaFacturacionPorRol[u.rol_id]?.puede_ver;
              const modoLabel = esAdmin ? 'Acceso total' : (modosTexto[u.seccion_facturacion || 'AMBAS'] || 'Ambas');
              return (
                <div
                  key={u.id_usuario}
                  className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 text-sm">{u.nombre_completo}</span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
                        {u.nombre_rol}
                      </span>
                      {!rolTieneFact && !esAdmin && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[10px] font-bold text-rose-700">
                          Facturación apagada en su rol
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 font-mono truncate">{u.email}</div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                    <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold border border-slate-200">
                      {modoLabel}
                    </span>

                    {u.facturacion_solo_cliente && !esAdmin ? (() => {
                      const empLista = obtenerListaEmpresasUsuario(u);
                      if (empLista.length === 0) {
                        return (
                          <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-300 text-[11px] font-bold">
                            Solo cliente (sin empresas aún)
                          </span>
                        );
                      }
                      return (
                        <div className="flex flex-wrap gap-1">
                          {empLista.map((emp, idx) => (
                            <span
                              key={`${emp.ruc}-${emp.razon_social}-${idx}`}
                              className="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-900 border border-indigo-200 text-[10px] font-bold"
                            >
                              {emp.razon_social || 'RUC'}
                              {emp.ruc ? ` · ${emp.ruc}` : ''}
                            </span>
                          ))}
                        </div>
                      );
                    })() : (
                      <span className="px-2.5 py-1 rounded-lg bg-white text-slate-500 border border-slate-200 text-[11px] font-semibold">
                        Todas las razones sociales
                      </span>
                    )}

                    <div className="flex flex-wrap items-center gap-1">
                      {renderDocChip('Facturas', esAdmin || u.puede_ver_facturas !== false)}
                      {renderDocChip('Boletas', esAdmin || u.puede_ver_boletas !== false)}
                      {renderDocChip('NC', esAdmin || u.puede_ver_notas_credito !== false)}
                      {renderDocChip('Guías', esAdmin || u.puede_ver_guias !== false)}
                      {!esAdmin && u.puede_ver_notas_pedido === false && renderDocChip('Notas Ped.', false)}
                      {!esAdmin && u.puede_ver_estado_sunat === false && renderDocChip('Est. SUNAT', false)}
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                        u.puede_ver_crea_sistema === true
                          ? 'bg-[#0F2557] text-[#7EE8FA] border-[#1D63ED]'
                          : u.puede_ver_crea_sistema === false
                            ? 'bg-slate-100 text-slate-500 border-slate-200'
                            : 'bg-sky-50 text-sky-800 border-sky-200'
                      }`}
                    >
                      Promo: {u.puede_ver_crea_sistema === true ? 'ON' : u.puede_ver_crea_sistema === false ? 'OFF' : 'Según rol'}
                    </span>

                    {puedeEditar && (
                      <button
                        type="button"
                        onClick={() => onConfigurarUsuario?.(u)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-2xs cursor-pointer transition-colors"
                      >
                        <SlidersHorizontal size={13} />
                        <span>Configurar</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
