import {
  Lock, Sparkles, ArrowRight, Package, Tag, Building2, ShoppingCart,
  FileText, ShieldCheck, MapPin, Calendar, CalendarDays, Users, Bug, MessageSquare,
  CheckCircle2, BarChart3, Clock, AlertCircle
} from 'lucide-react';

const FONT_SERIF = "Georgia, 'Playfair Display', 'Times New Roman', serif";

const CONFIG_PREVIEWS = {
  stock: {
    titulo: 'Inventario y Stock Multi-Sede',
    subtitulo: 'Controla existencias en tiempo real, reservas, lotes, stock mínimo y kardex por almacén.',
    icon: Package,
    kpis: [
      { label: 'Productos Activos', value: '148', nota: 'Ejemplo demostrativo' },
      { label: 'Sedes Conectadas', value: '3', nota: 'Tiempo real' },
      { label: 'Alertas Stock Bajo', value: '5', nota: 'Aviso automático' }
    ],
    columnas: ['Producto (Demo)', 'Sede', 'Disponible', 'Estado'],
    filas: [
      ['Producto Ejemplo A', 'Almacén Central', '120.50 kg', 'Óptimo'],
      ['Producto Ejemplo B', 'Sucursal Norte', '8.00 und', 'Bajo'],
      ['Producto Ejemplo C', 'Almacén Central', '340.00 kg', 'Óptimo'],
      ['Producto Ejemplo D', 'Planta Principal', '0.00 und', 'Sin stock']
    ]
  },
  productos: {
    titulo: 'Catálogo de Productos y Precios',
    subtitulo: 'Administra SKUs, precios de venta, unidades SUNAT, tipos de producto y días de caducidad.',
    icon: Tag,
    kpis: [
      { label: 'Categorías', value: '12', nota: 'Organización clara' },
      { label: 'Unidades SUNAT', value: 'KGM / NIU', nota: 'Listo para facturar' },
      { label: 'Con Caducidad', value: '86%', nota: 'Control sanitario' }
    ],
    columnas: ['SKU Demo', 'Nombre', 'Unidad', 'Precio Ref.'],
    filas: [
      ['SKU-DEMO-01', 'Artículo Ejemplo Premium', 'KGM (kg)', 'S/ 18.50'],
      ['SKU-DEMO-02', 'Artículo Ejemplo Estándar', 'NIU (und)', 'S/ 12.00'],
      ['SKU-DEMO-03', 'Presentación Familiar', 'BX (caja)', 'S/ 95.00'],
      ['SKU-DEMO-04', 'Servicio Demostrativo', 'ZZ (serv)', 'S/ 150.00']
    ]
  },
  clientes: {
    titulo: 'Directorio Comercial de Clientes',
    subtitulo: 'Centraliza RUC/DNI, contactos, múltiples puntos de llegada y permisos de visualización.',
    icon: Building2,
    kpis: [
      { label: 'Clientes Demo', value: '64', nota: 'Con RUC / DNI' },
      { label: 'Direcciones GRE', value: '112', nota: 'Multi-llegada' },
      { label: 'Con Portal Propio', value: '19', nota: 'Acceso privado' }
    ],
    columnas: ['RUC (Demo)', 'Razón Social', 'Sede Entrega', 'Estado'],
    filas: [
      ['20000000001', 'Empresa Demostrativa Alfa S.A.C.', 'Distrito Ejemplo 1', 'Activo'],
      ['20000000002', 'Comercial Beta E.I.R.L.', 'Distrito Ejemplo 2', 'Activo'],
      ['20000000003', 'Distribuidora Gamma S.A.', 'Distrito Ejemplo 3', 'Frecuente']
    ]
  },
  pedidos: {
    titulo: 'Pedidos y Control de Despachos',
    subtitulo: 'Registra pedidos (incluso sin stock), programa entregas, pesa en balanza y adjunta evidencias.',
    icon: ShoppingCart,
    kpis: [
      { label: 'Pedidos de Hoy', value: '14', nota: 'Calendario visual' },
      { label: 'En Preparación', value: '6', nota: 'Etiquetado / Vacío' },
      { label: 'Despachados', value: '8', nota: 'Listo para facturar' }
    ],
    columnas: ['Pedido Demo', 'Cliente Ejemplo', 'Entrega', 'Estado'],
    filas: [
      ['#DEMO-101', 'Cliente Ejemplo A', 'Hoy 10:00', 'Listo Despacho'],
      ['#DEMO-102', 'Cliente Ejemplo B', 'Hoy 14:30', 'Pendiente'],
      ['#DEMO-103', 'Cliente Ejemplo C', 'Mañana 09:00', 'Despachado']
    ]
  },
  facturacion: {
    titulo: 'Facturación Electrónica y Guías SUNAT',
    subtitulo: 'Emite Facturas, Boletas, Notas de Crédito y Guías de Remisión con PDF, XML y CDR en un clic.',
    icon: FileText,
    kpis: [
      { label: 'Comprobantes Demo', value: '320', nota: 'SUNAT en línea' },
      { label: 'Guías Emitidas', value: '84', nota: 'Serie T001' },
      { label: 'Descarga Directa', value: 'PDF / XML', nota: 'Con CDR oficial' }
    ],
    columnas: ['Serie - N°', 'Documento', 'Fecha', 'Estado'],
    filas: [
      ['F001-00000001', 'Factura Electrónica', 'Demo', 'Aceptado'],
      ['T001-00000001', 'Guía de Remisión', 'Demo', 'Aceptado'],
      ['B001-00000001', 'Boleta Electrónica', 'Demo', 'Aceptado']
    ]
  },
  calidad: {
    titulo: 'Calidad y Sanidad',
    subtitulo: 'Emite certificados de calidad desde tus pedidos, controla trazabilidad y cumplimiento sanitario.',
    icon: ShieldCheck,
    kpis: [
      { label: 'Certificados Demo', value: '42', nota: 'Autollenado por pedido' },
      { label: 'Controles OK', value: '100%', nota: 'Trazabilidad total' },
      { label: 'Lotes Auditados', value: '28', nota: 'Historial seguro' }
    ],
    columnas: ['Certificado', 'Producto Demo', 'Lote', 'Resultado'],
    filas: [
      ['CERT-DEMO-01', 'Producto Ejemplo A', 'L-2026-01', 'Aprobado'],
      ['CERT-DEMO-02', 'Producto Ejemplo B', 'L-2026-02', 'Aprobado'],
      ['CERT-DEMO-03', 'Producto Ejemplo C', 'L-2026-03', 'En revisión']
    ]
  },
  ubicaciones: {
    titulo: 'Ubicaciones, Sedes y Vehículos',
    subtitulo: 'Gestiona almacenes, plantas de proceso, puntos de partida, flota de vehículos y conductores.',
    icon: MapPin,
    kpis: [
      { label: 'Sedes Activas', value: '3', nota: 'Permisos por sede' },
      { label: 'Puntos Partida', value: '4', nota: 'Ubigeos listos' },
      { label: 'Vehículos Demo', value: '5', nota: 'Para GRE' }
    ],
    columnas: ['Sede (Demo)', 'Tipo', 'Ubicación', 'Estado'],
    filas: [
      ['Planta Principal Demo', 'Producción', 'Zona Industrial Ejemplo', 'Activa'],
      ['Almacén Norte Demo', 'Distribución', 'Av. Ejemplo 456', 'Activa'],
      ['Oficina Central Demo', 'Administración', 'Centro Ejemplo 789', 'Activa']
    ]
  },
  reuniones: {
    titulo: 'Agenda de Reuniones y Acuerdos',
    subtitulo: 'Organiza salas, asistentes, horarios y seguimiento de acuerdos del equipo en un solo lugar.',
    icon: Calendar,
    kpis: [
      { label: 'Esta Semana', value: '7', nota: 'Calendario compartido' },
      { label: 'Salas Demo', value: '3', nota: 'Sin cruces' },
      { label: 'Acuerdos Activos', value: '12', nota: 'Seguimiento claro' }
    ],
    columnas: ['Reunión (Demo)', 'Fecha', 'Sala', 'Estado'],
    filas: [
      ['Planificación Semanal Demo', 'Lunes 09:00', 'Sala A', 'Programada'],
      ['Revisión Comercial Demo', 'Miércoles 15:00', 'Sala B', 'Confirmada'],
      ['Cierre Operativo Demo', 'Viernes 11:00', 'Virtual', 'Pendiente']
    ]
  },
  calendario_pagos: {
    titulo: 'Calendario Personal de Pagos',
    subtitulo: 'Controla vencimientos, pagos recurrentes, monedas y alertas automáticas de ayer, hoy y mañana.',
    icon: CalendarDays,
    kpis: [
      { label: 'Próximos 7 días', value: '4', nota: 'Aviso en inicio' },
      { label: 'Recurrentes', value: '6', nota: 'Automáticos' },
      { label: 'Pagados del Mes', value: '9', nota: 'Historial limpio' }
    ],
    columnas: ['Concepto (Demo)', 'Vencimiento', 'Monto Demo', 'Estado'],
    filas: [
      ['Servicio Ejemplo Mensual', 'Día 05', 'S/ ---.--', 'Pendiente'],
      ['Proveedor Demo SRL', 'Día 12', 'S/ ---.--', 'Programado'],
      ['Suscripción Demo', 'Día 20', 'S/ ---.--', 'Pagado']
    ]
  },
  usuarios: {
    titulo: 'Personal, Roles y Permisos',
    subtitulo: 'Controla jerarquías, cierre automático de sesión, acceso por sede y filtros por Razón Social.',
    icon: Users,
    kpis: [
      { label: 'Roles Flexibles', value: 'Ilimitados', nota: 'Nivel 1 al 10' },
      { label: 'Permisos por Módulo', value: '100%', nota: 'Ver / Editar' },
      { label: 'Auditoría Completa', value: 'Activa', nota: 'Quién hizo qué' }
    ],
    columnas: ['Rol (Demo)', 'Nivel', 'Alcance', 'Estado'],
    filas: [
      ['Gerencia General', 'Nivel 1', 'Todas las sedes', 'Activo'],
      ['Ventas y Facturación', 'Nivel 4', 'Módulos comerciales', 'Activo'],
      ['Portal Cliente', 'Nivel 8', 'Solo sus facturas', 'Restringido']
    ]
  },
  errores: {
    titulo: 'Centro de Reportes e Incidencias',
    subtitulo: 'Permite a tu equipo reportar dudas o incidencias desde cualquier pantalla con seguimiento.',
    icon: Bug,
    kpis: [
      { label: 'Resueltos Demo', value: '24', nota: 'Soporte rápido' },
      { label: 'En Revisión', value: '2', nota: 'Priorizados' },
      { label: 'Tiempo Medio', value: '< 2 h', nota: 'Atención directa' }
    ],
    columnas: ['Ticket Demo', 'Módulo', 'Prioridad', 'Estado'],
    filas: [
      ['#INC-001', 'Facturación', 'Media', 'Resuelto'],
      ['#INC-002', 'Pedidos', 'Baja', 'Cerrado'],
      ['#INC-003', 'Inventario', 'Alta', 'En revisión']
    ]
  },
  mensajes: {
    titulo: 'Mensajería Interna y Grupos',
    subtitulo: 'Chatea con tu equipo por área, crea grupos de trabajo, comparte archivos y coordina entregas al instante.',
    icon: MessageSquare,
    kpis: [
      { label: 'Chats Activos', value: '18', nota: 'Tiempo real' },
      { label: 'Grupos por Área', value: '5', nota: 'Planta y ventas' },
      { label: 'Archivos Compartidos', value: '94', nota: 'Historial seguro' }
    ],
    columnas: ['Conversación (Demo)', 'Tipo', 'Participantes', 'Estado'],
    filas: [
      ['Equipo de Ventas', 'Grupo', '6 personas', 'Activo'],
      ['Despachos y Ruta', 'Grupo', '4 personas', 'Activo'],
      ['Administración', 'Directo', '2 personas', 'En línea']
    ]
  }
};

export default function VistaPreviaModulo({ modulo, onIrACreaSistema, puedeVerCreaSistema = true }) {
  const cfg = CONFIG_PREVIEWS[modulo] || {
    titulo: 'Módulo Avanzado del Sistema',
    subtitulo: 'Este módulo forma parte de nuestra plataforma ERP personalizable para empresas.',
    icon: BarChart3,
    kpis: [
      { label: 'Personalizable', value: '100%', nota: 'A tu rubro' },
      { label: 'Escalable', value: 'Multi-sede', nota: 'Crece contigo' },
      { label: 'Soporte', value: 'Directo', nota: 'E&E SOFTWARE' }
    ],
    columnas: ['Función Demo', 'Beneficio', 'Disponibilidad'],
    filas: [
      ['Flujo automatizado', 'Ahorro de tiempo', 'Incluido'],
      ['Reportes Excel / PDF', 'Control gerencial', 'Incluido'],
      ['Permisos por rol', 'Seguridad total', 'Incluido']
    ]
  };

  const Icon = cfg.icon;
  const manejarClick = () => {
    if (onIrACreaSistema) onIrACreaSistema();
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-8">
      {/* Cinta superior E&E SOFTWARE */}
      <div
        className="rounded-2xl p-4 sm:px-6 text-white shadow-lg border border-[#00B4D8]/45 flex flex-wrap items-center justify-between gap-4"
        style={{
          background: 'linear-gradient(135deg, #000000 0%, #0F2557 62%, #1D63ED 100%)'
        }}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="bg-black p-1.5 rounded-xl border border-[#00B4D8]/40 shrink-0">
            <img
              src="/brand/ee-software-oscuro.jpg"
              alt="E&E SOFTWARE"
              className="w-10 h-10 object-contain"
            />
          </div>
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-[#7EE8FA]">
              <Lock size={11} className="text-[#00B4D8]" />
              <span>Vista previa · Datos ficticios de ejemplo</span>
            </div>
            <h2
              className="text-lg sm:text-xl font-bold text-white leading-tight truncate"
              style={{ fontFamily: FONT_SERIF }}
            >
              {cfg.titulo}
            </h2>
          </div>
        </div>

        <button
          type="button"
          onClick={manejarClick}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#00B4D8] hover:bg-white text-slate-950 text-xs sm:text-sm font-extrabold shadow-md transition-colors cursor-pointer shrink-0"
        >
          <Sparkles size={15} />
          <span>{puedeVerCreaSistema ? 'Crear mi propio sistema' : 'Conocer E&E SOFTWARE'}</span>
          <ArrowRight size={15} />
        </button>
      </div>

      {/* Lienzo de Vista Previa interactivo: al tocarlo lleva a "Crea tu propio sistema" */}
      <div
        role="button"
        tabIndex={0}
        onClick={manejarClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') manejarClick();
        }}
        className="relative rounded-3xl overflow-hidden border-2 border-[#1D63ED]/25 bg-white shadow-sm cursor-pointer group"
        title="Haz clic para descubrir cómo tener este módulo en tu propio sistema"
      >
        {/* Contenido simulado (100% ficticio, ligeramente difuminado) */}
        <div className="p-6 sm:p-8 space-y-6 select-none pointer-events-none filter blur-[1.4px] opacity-80 group-hover:blur-[2px] group-hover:opacity-65 transition-all">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#0F2557] text-[#00B4D8] flex items-center justify-center">
                <Icon size={22} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">{cfg.titulo}</h3>
                <p className="text-xs text-slate-500">{cfg.subtitulo}</p>
              </div>
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-slate-100 text-slate-500 text-xs font-bold">
              + Nuevo registro (demo)
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {cfg.kpis.map((kpi) => (
              <div
                key={kpi.label}
                className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {kpi.label}
                </span>
                <div className="text-2xl font-black text-[#0F2557] mt-1 font-mono">
                  {kpi.value}
                </div>
                <span className="text-[11px] text-[#1D63ED] font-semibold">
                  {kpi.nota}
                </span>
              </div>
            ))}
          </div>

          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-500 uppercase text-[11px]">
                <tr>
                  {cfg.columnas.map((col) => (
                    <th key={col} className="p-3 font-bold">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cfg.filas.map((fila, idx) => (
                  <tr key={idx} className="bg-white">
                    {fila.map((celda, cIdx) => (
                      <td
                        key={cIdx}
                        className={`p-3 ${
                          cIdx === 0 ? 'font-bold text-slate-800' : 'text-slate-600'
                        }`}
                      >
                        {cIdx === fila.length - 1 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-[#0F2557] border border-indigo-200 text-[10px] font-bold">
                            {idx === 0 ? (
                              <CheckCircle2 size={10} className="text-emerald-600" />
                            ) : idx === 1 ? (
                              <Clock size={10} className="text-amber-600" />
                            ) : (
                              <AlertCircle size={10} className="text-[#1D63ED]" />
                            )}
                            {celda}
                          </span>
                        ) : (
                          celda
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Overlay invitando a tocar para ir a Crea tu propio sistema */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F2557]/85 via-[#0F2557]/25 to-transparent flex items-end sm:items-center justify-center p-5">
          <div className="bg-white/95 backdrop-blur-sm rounded-2xl p-5 sm:p-6 max-w-md w-full text-center shadow-2xl border border-[#00B4D8]/50 space-y-3 transform group-hover:scale-[1.02] transition-transform">
            <div className="w-11 h-11 rounded-2xl bg-black mx-auto flex items-center justify-center border border-[#00B4D8]/50 p-1">
              <img
                src="/brand/ee-software-oscuro.jpg"
                alt="E&E SOFTWARE"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#1D63ED]">
                Vista demostrativa · Sin datos reales
              </span>
              <h3
                className="text-lg sm:text-xl font-bold text-[#0F2557] mt-1"
                style={{ fontFamily: FONT_SERIF }}
              >
                ¿Quieres este módulo en tu empresa?
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {cfg.subtitulo} Haz clic aquí para conocer cómo crear tu propio sistema con <strong>E&amp;E SOFTWARE</strong>.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#0F2557] to-[#1D63ED] text-white text-xs font-extrabold shadow-md">
              <Sparkles size={14} className="text-[#00B4D8]" />
              <span>Ir a Crea tu propio sistema</span>
              <ArrowRight size={14} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
