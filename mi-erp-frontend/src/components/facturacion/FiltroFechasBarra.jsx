import { Calendar } from 'lucide-react';
import { calcularRangoPresetLima, obtenerHoyLimaYmd } from '../../utils/fechasLima';

const PRESETS_DEFAULT = [
  { id: 'TODO', label: 'Todos los días' },
  { id: 'HOY', label: 'Hoy' },
  { id: 'AYER', label: 'Ayer' },
  { id: 'ULTIMOS_7', label: 'Últimos 7 días' },
  { id: 'ESTE_MES', label: 'Este mes' }
];

/**
 * Barra reutilizable de filtro por día único, rango de fechas o accesos rápidos (Lima).
 */
export default function FiltroFechasBarra({
  filtro,
  onChange,
  presets = PRESETS_DEFAULT,
  etiqueta = 'Filtrar por fecha:',
  compact = false
}) {
  const hoy = obtenerHoyLimaYmd();
  const esUnDia = !filtro?.todo && Boolean(filtro?.fecha_inicio) && filtro.fecha_inicio === filtro.fecha_fin;

  const seleccionarPreset = (presetId) => {
    onChange(calcularRangoPresetLima(presetId));
  };

  const seleccionarDiaExacto = (ymd) => {
    if (!ymd) {
      onChange(calcularRangoPresetLima('TODO'));
      return;
    }
    onChange({
      preset: 'DIA_EXACTO',
      fecha_inicio: ymd,
      fecha_fin: ymd,
      todo: false
    });
  };

  const cambiarLimite = (campo, ymd) => {
    const nuevo = {
      preset: 'RANGO',
      fecha_inicio: campo === 'fecha_inicio' ? ymd : (filtro?.fecha_inicio || ''),
      fecha_fin: campo === 'fecha_fin' ? ymd : (filtro?.fecha_fin || ''),
      todo: false
    };
    if (campo === 'fecha_inicio' && ymd && !nuevo.fecha_fin) {
      nuevo.fecha_fin = hoy >= ymd ? hoy : ymd;
    }
    if (campo === 'fecha_fin' && ymd && !nuevo.fecha_inicio) {
      nuevo.fecha_inicio = ymd;
    }
    if (!nuevo.fecha_inicio && !nuevo.fecha_fin) {
      onChange(calcularRangoPresetLima('TODO'));
      return;
    }
    if (nuevo.fecha_inicio && nuevo.fecha_fin && nuevo.fecha_inicio > nuevo.fecha_fin) {
      if (campo === 'fecha_inicio') nuevo.fecha_fin = nuevo.fecha_inicio;
      else nuevo.fecha_inicio = nuevo.fecha_fin;
    }
    onChange(nuevo);
  };

  return (
    <div className={`flex flex-wrap items-center justify-between gap-2.5 ${compact ? 'text-[11px]' : 'text-xs'}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-slate-600 font-bold mr-1">
          <Calendar size={14} className="text-indigo-600" />
          <span>{etiqueta}</span>
        </span>
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => seleccionarPreset(p.id)}
            className={`px-2.5 py-1.5 rounded-xl font-bold border transition-colors cursor-pointer ${
              filtro?.preset === p.id
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-2.5 py-1">
          <span className="text-[11px] font-bold text-slate-500">Día:</span>
          <input
            type="date"
            value={esUnDia ? filtro.fecha_inicio : ''}
            onChange={(e) => seleccionarDiaExacto(e.target.value)}
            title="Elegir un día específico"
            className="text-xs font-semibold text-slate-700 focus:outline-none bg-transparent"
          />
        </div>

        <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-2.5 py-1">
          <span className="text-[11px] font-bold text-slate-500">Desde:</span>
          <input
            type="date"
            value={filtro?.todo ? '' : (filtro?.fecha_inicio || '')}
            onChange={(e) => cambiarLimite('fecha_inicio', e.target.value)}
            className="text-xs font-semibold text-slate-700 focus:outline-none bg-transparent"
          />
          <span className="text-[11px] font-bold text-slate-400">Hasta:</span>
          <input
            type="date"
            value={filtro?.todo ? '' : (filtro?.fecha_fin || '')}
            onChange={(e) => cambiarLimite('fecha_fin', e.target.value)}
            className="text-xs font-semibold text-slate-700 focus:outline-none bg-transparent"
          />
        </div>

        {!filtro?.todo && (
          <button
            type="button"
            onClick={() => seleccionarPreset('TODO')}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
          >
            Limpiar fechas
          </button>
        )}
      </div>
    </div>
  );
}
