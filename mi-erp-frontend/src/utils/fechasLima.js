/**
 * Utilidades de fechas y presets en zona horaria America/Lima (YYYY-MM-DD).
 */
export function obtenerHoyLimaYmd() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

export function desplazarDiasYmd(ymd, deltaDias) {
  const [y, m, d] = String(ymd || obtenerHoyLimaYmd()).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDias));
  return dt.toISOString().slice(0, 10);
}

export function calcularRangoPresetLima(preset) {
  const hoy = obtenerHoyLimaYmd();
  const [y, m] = hoy.split('-').map(Number);

  switch (preset) {
    case 'HOY':
      return { preset: 'HOY', fecha_inicio: hoy, fecha_fin: hoy, todo: false };
    case 'AYER': {
      const ayer = desplazarDiasYmd(hoy, -1);
      return { preset: 'AYER', fecha_inicio: ayer, fecha_fin: ayer, todo: false };
    }
    case 'ULTIMOS_7':
      return { preset: 'ULTIMOS_7', fecha_inicio: desplazarDiasYmd(hoy, -6), fecha_fin: hoy, todo: false };
    case 'ULTIMOS_30':
      return { preset: 'ULTIMOS_30', fecha_inicio: desplazarDiasYmd(hoy, -29), fecha_fin: hoy, todo: false };
    case 'ESTE_MES':
      return { preset: 'ESTE_MES', fecha_inicio: `${y}-${String(m).padStart(2, '0')}-01`, fecha_fin: hoy, todo: false };
    case 'MES_ANTERIOR': {
      const inicioPrev = new Date(Date.UTC(y, m - 2, 1));
      const finPrev = new Date(Date.UTC(y, m - 1, 0));
      return {
        preset: 'MES_ANTERIOR',
        fecha_inicio: inicioPrev.toISOString().slice(0, 10),
        fecha_fin: finPrev.toISOString().slice(0, 10),
        todo: false
      };
    }
    case 'TODO':
    default:
      return { preset: 'TODO', fecha_inicio: '', fecha_fin: '', todo: true };
  }
}

/**
 * Extrae una fecha YYYY-MM-DD en hora Lima desde campos precalculados o timestamps.
 */
export function extraerFechaLimaYmd(valor) {
  if (!valor) return '';
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor.trim())) {
    return valor.trim();
  }
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
}

export function coincideConRangoFechaLima(fechaYmd, filtro) {
  if (!filtro || filtro.todo) return true;
  if (!fechaYmd) return false;
  if (filtro.fecha_inicio && fechaYmd < filtro.fecha_inicio) return false;
  if (filtro.fecha_fin && fechaYmd > filtro.fecha_fin) return false;
  return true;
}
