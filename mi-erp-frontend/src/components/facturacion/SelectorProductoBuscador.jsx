import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, PenLine, Search, X } from 'lucide-react';
import { esProductoVariosCatalogo, obtenerInfoUnidad } from '../../utils/unidades';

/**
 * Buscador desplegable de productos con soporte integrado para "Productos varios"
 * (ítems no registrados cuyo nombre se escribe manualmente antes de emitir).
 */
export default function SelectorProductoBuscador({
  productos = [],
  value = '',
  esVarios = false,
  onSelectProducto,
  placeholder = 'Buscar producto por nombre o código...',
  mostrarOpcionVarios = true,
  etiquetaVarios = 'Productos varios (escribir nombre a vender)',
  disabled = false
}) {
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const contenedorRef = useRef(null);

  const prodActual = useMemo(
    () => productos.find((p) => String(p.id_producto) === String(value)) || null,
    [productos, value]
  );

  useEffect(() => {
    const onDocMouseDown = (e) => {
      if (contenedorRef.current && !contenedorRef.current.contains(e.target)) {
        setAbierto(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  const productosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const filtrados = q
      ? productos.filter((p) => {
          const nombre = (p.nombre || '').toLowerCase();
          const sku = (p.sku || '').toLowerCase();
          const cat = (p.tipo_producto || p.categoria || '').toLowerCase();
          return nombre.includes(q) || sku.includes(q) || cat.includes(q);
        })
      : productos;
    return filtrados.slice(0, 60);
  }, [productos, busqueda]);

  const textoSeleccionado = esVarios && !prodActual
    ? 'Productos varios (texto libre)'
    : prodActual
    ? `${prodActual.nombre} (${obtenerInfoUnidad(prodActual).simbolo})`
    : '';

  const elegirCatalogo = (prod) => {
    setAbierto(false);
    setBusqueda('');
    if (onSelectProducto) {
      onSelectProducto(prod, esProductoVariosCatalogo(prod));
    }
  };

  const elegirVarios = () => {
    setAbierto(false);
    setBusqueda('');
    if (onSelectProducto) {
      onSelectProducto(null, true);
    }
  };

  return (
    <div ref={contenedorRef} className="relative w-full">
      <div className="flex items-stretch gap-1">
        <div className="relative flex-1 min-w-0">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            disabled={disabled}
            value={abierto ? busqueda : textoSeleccionado}
            onFocus={() => {
              if (!disabled) {
                setBusqueda('');
                setAbierto(true);
              }
            }}
            onChange={(e) => {
              setBusqueda(e.target.value);
              if (!abierto) setAbierto(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setAbierto(false);
                setBusqueda('');
              }
            }}
            placeholder={placeholder}
            className={`w-full pl-7 pr-13 py-1.5 rounded-lg border text-xs font-semibold outline-none transition-colors ${
              esVarios && !abierto
                ? 'bg-indigo-50/70 border-indigo-300 text-indigo-900 font-bold'
                : 'bg-white border-slate-300 text-slate-800 focus:ring-2 focus:ring-indigo-500'
            }`}
          />
          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
            {abierto && busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                title="Limpiar búsqueda"
              >
                <X size={12} />
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setAbierto((prev) => !prev);
                setBusqueda('');
              }}
              className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              title="Desplegar productos"
            >
              <ChevronDown size={14} className={`transition-transform ${abierto ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {mostrarOpcionVarios && (
          <button
            type="button"
            disabled={disabled}
            onClick={elegirVarios}
            title="Productos varios: escribir nombre de producto no registrado"
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer transition-colors ${
              esVarios
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                : 'bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border-slate-300'
            }`}
          >
            <PenLine size={12} />
            <span className="hidden sm:inline">Varios</span>
          </button>
        )}
      </div>

      {abierto && !disabled && (
        <div className="absolute left-0 min-w-full sm:min-w-[380px] max-w-[92vw] mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-50 max-h-72 overflow-y-auto divide-y divide-slate-100">
          {mostrarOpcionVarios && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                elegirVarios();
              }}
              className="w-full px-3 py-2 text-left bg-indigo-50/70 hover:bg-indigo-100/80 flex items-center justify-between gap-2 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-indigo-900 flex items-center gap-1.5">
                  <PenLine size={12} />
                  <span>{etiquetaVarios}</span>
                </div>
                <div className="text-[10px] text-indigo-700">
                  Para vender productos que no están registrados en inventario
                </div>
              </div>
            </button>
          )}

          {productosFiltrados.length === 0 ? (
            <div className="p-3 text-center text-xs text-slate-400">
              No se encontraron productos para &ldquo;{busqueda}&rdquo;. Usa <strong>Productos varios</strong> arriba para escribirlo libremente.
            </div>
          ) : (
            productosFiltrados.map((pr) => {
              const info = obtenerInfoUnidad(pr);
              const seleccionado = String(pr.id_producto) === String(value) && !esVarios;
              return (
                <button
                  key={pr.id_producto}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    elegirCatalogo(pr);
                  }}
                  className={`w-full px-3.5 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer ${
                    seleccionado ? 'bg-indigo-50/50' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 break-words leading-snug">{pr.nombre}</div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      {pr.sku ? `${pr.sku} · ` : ''}Unidad: {info.simbolo}
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-indigo-700 shrink-0 pr-1">
                    S/ {parseFloat(pr.precio_venta || 0).toFixed(2)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
