import { ChevronLeft, ChevronRight } from 'lucide-react';

function generarPaginasVisibles(paginaActual, totalPaginas) {
  if (totalPaginas <= 7) {
    return Array.from({ length: totalPaginas }, (_, idx) => idx + 1);
  }
  const paginas = [1];
  const inicio = Math.max(2, paginaActual - 1);
  const fin = Math.min(totalPaginas - 1, paginaActual + 1);

  if (inicio > 2) paginas.push('dots-left');
  for (let p = inicio; p <= fin; p += 1) {
    paginas.push(p);
  }
  if (fin < totalPaginas - 1) paginas.push('dots-right');
  paginas.push(totalPaginas);
  return paginas;
}

/**
 * Controles dinámicos de paginación en pestañas numéricas (1, 2, 3, ...) y tamaño de página.
 */
export default function PaginacionLista({
  paginaActual = 1,
  totalRegistros = 0,
  porPagina = 15,
  onCambiarPagina,
  onCambiarPorPagina,
  opcionesPorPagina = [10, 15, 25, 50, 100],
  etiquetaItem = 'registros'
}) {
  if (totalRegistros <= 0) return null;

  const totalPaginas = Math.max(1, Math.ceil(totalRegistros / Math.max(1, porPagina)));
  const paginaSegura = Math.min(Math.max(1, paginaActual), totalPaginas);
  const desde = (paginaSegura - 1) * porPagina + 1;
  const hasta = Math.min(totalRegistros, paginaSegura * porPagina);
  const paginas = generarPaginasVisibles(paginaSegura, totalPaginas);

  return (
    <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
      <div className="flex flex-wrap items-center gap-3 text-slate-600">
        <span>
          Mostrando <strong>{desde}</strong>–<strong>{hasta}</strong> de{' '}
          <strong>{totalRegistros}</strong> {etiquetaItem}
        </span>

        {onCambiarPorPagina && (
          <label className="inline-flex items-center gap-1.5">
            <span className="text-slate-500 font-semibold">Por página:</span>
            <select
              value={porPagina}
              onChange={(e) => onCambiarPorPagina(Number(e.target.value))}
              className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
            >
              {opcionesPorPagina.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => onCambiarPagina(paginaSegura - 1)}
          disabled={paginaSegura <= 1}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          title="Página anterior"
        >
          <ChevronLeft size={14} />
          <span className="hidden sm:inline">Anterior</span>
        </button>

        {paginas.map((item) =>
          typeof item === 'string' ? (
            <span key={item} className="px-2 py-1 text-slate-400 font-bold select-none">
              ...
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onCambiarPagina(item)}
              className={`min-w-[32px] h-8 px-2.5 rounded-lg font-bold border transition-colors cursor-pointer ${
                item === paginaSegura
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {item}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onCambiarPagina(paginaSegura + 1)}
          disabled={paginaSegura >= totalPaginas}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          title="Siguiente página"
        >
          <span className="hidden sm:inline">Siguiente</span>
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
