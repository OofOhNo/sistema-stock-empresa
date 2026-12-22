import { useState } from 'react';
import {
  Sparkles, Receipt, Package, Truck, ShieldCheck, MessageSquare,
  Users, CheckCircle2, ArrowRight, Copy, Mail, Phone, Layers, ExternalLink
} from 'lucide-react';
import toast from 'react-hot-toast';

const DEFAULT_WHATSAPP = '+51 917 270 709';
const DEFAULT_EMAIL = 'eyesolucionesdesoftware@gmail.com';
const DEFAULT_INSTAGRAM = 'https://www.instagram.com/eye.soluciones.de.software/';

const FONT_SERIF = "Georgia, 'Playfair Display', 'Times New Roman', serif";

const MODULOS_DESTACADOS = [
  {
    icon: Receipt,
    titulo: 'Facturación Electrónica SUNAT',
    desc: 'Facturas, boletas, notas de crédito y descarga directa en PDF, XML y CDR con envío real.'
  },
  {
    icon: Truck,
    titulo: 'Guías de Remisión (GRE)',
    desc: 'Emisión integrada de guías remitente/transportista con múltiples puntos de llegada y vista previa A4.'
  },
  {
    icon: Package,
    titulo: 'Inventario, Lotes y Kardex',
    desc: 'Control multi-sede en tiempo real, trazabilidad por movimiento, stock mínimo y caducidad.'
  },
  {
    icon: Layers,
    titulo: 'Pedidos y Despachos',
    desc: 'Flujo completo desde la toma de pedido hasta balanza, despacho, evidencia fotográfica y facturación.'
  },
  {
    icon: Users,
    titulo: 'Roles y Permisos Granulares',
    desc: 'Define exactamente qué ve cada usuario o cliente: por sede, por empresa (RUC) o por tipo de documento.'
  },
  {
    icon: ShieldCheck,
    titulo: 'Calidad, Sanidad y Auditoría',
    desc: 'Certificados sanitarios, bitácora completa de cambios y seguridad pensada para crecer.'
  }
];

const BENEFICIOS = [
  '100% adaptable a tu rubro: distribuidoras, alimentos, comercio, logística o servicios.',
  'Integración directa con APIs de SUNAT, WhatsApp, correos y reportes en Excel.',
  'Portal privado para que tus propios clientes descarguen sus facturas y guías 24/7.',
  'Acceso desde computadora, tablet o celular con soporte cercano y mejoras continuas.'
];

function InstagramIcon({ size = 16, className = '' }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

export default function CreaTuSistema({ usuario, setVistaActual }) {
  const [nombreEmpresa, setNombreEmpresa] = useState(
    () => usuario?.facturacion_filtro_razon_social || ''
  );
  const [rubro, setRubro] = useState('');
  const [necesidad, setNecesidad] = useState('');
  const [copiado, setCopiado] = useState(false);

  const whatsappTexto = (import.meta.env.VITE_CONTACTO_SISTEMA_WHATSAPP || DEFAULT_WHATSAPP).trim();
  const whatsappDigitos = whatsappTexto.replace(/[^0-9]/g, '');
  const emailContacto = (import.meta.env.VITE_CONTACTO_SISTEMA_EMAIL || DEFAULT_EMAIL).trim();
  const instagramUrl = (import.meta.env.VITE_CONTACTO_SISTEMA_INSTAGRAM || DEFAULT_INSTAGRAM).trim();

  const puedeUsarMensajes =
    usuario?.rol === 'Admin Central' ||
    usuario?.permisos?.mensajes?.puede_ver === true ||
    usuario?.permisos?.mensajes?.puede_editar === true;

  const textoSolicitud = [
    'Hola E&E Software, me interesa crear un sistema ERP a medida como el que estoy usando.',
    nombreEmpresa.trim() ? `Empresa: ${nombreEmpresa.trim()}` : null,
    rubro.trim() ? `Rubro: ${rubro.trim()}` : null,
    necesidad.trim() ? `Lo que necesito: ${necesidad.trim()}` : null,
    usuario?.email ? `Contacto: ${usuario.email}` : null
  ]
    .filter(Boolean)
    .join('\n');

  const handleCopiarMensaje = async () => {
    try {
      await navigator.clipboard.writeText(textoSolicitud);
      setCopiado(true);
      toast.success('Solicitud copiada al portapapeles.');
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      toast.error('No se pudo copiar automáticamente; selecciona el texto manualmente.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-8">
      {/* HERO PROMOCIONAL — IDENTIDAD E&E SOFTWARE (#000000, #0F2557, #1D63ED, #00B4D8) */}
      <div
        className="relative overflow-hidden rounded-3xl text-white p-7 sm:p-10 shadow-2xl border border-[#1D63ED]/30"
        style={{
          background: 'linear-gradient(135deg, #000000 0%, #0F2557 62%, #1D63ED 100%)'
        }}
      >
        <div
          className="absolute -top-24 -right-24 w-80 h-80 rounded-full blur-3xl pointer-events-none opacity-35"
          style={{ background: '#00B4D8' }}
        />
        <div
          className="absolute -bottom-28 left-1/3 w-72 h-72 rounded-full blur-3xl pointer-events-none opacity-25"
          style={{ background: '#1D63ED' }}
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center gap-8 justify-between">
          <div className="max-w-2xl space-y-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-[#00B4D8]/50 text-[#7EE8FA] text-[11px] font-bold uppercase tracking-[0.22em]">
              <Sparkles size={13} className="text-[#00B4D8]" />
              <span>E&amp;E SOFTWARE · Desarrollo a Medida</span>
            </div>

            <h1
              className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight leading-tight text-white"
              style={{ fontFamily: FONT_SERIF }}
            >
              ¿Te gustó cómo funciona este sistema?
              <span className="block mt-1.5 bg-gradient-to-r from-[#00B4D8] via-sky-200 to-white bg-clip-text text-transparent">
                Creamos el tuyo adaptado a tu empresa.
              </span>
            </h1>

            <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
              En <strong className="text-white">E&amp;E SOFTWARE</strong> diseñamos plataformas web y sistemas ERP claros, ágiles y escalables para automatizar tu facturación SUNAT, inventario, pedidos, guías de remisión y portales para clientes en un solo lugar.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={`https://wa.me/${whatsappDigitos}?text=${encodeURIComponent(textoSolicitud)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#00B4D8] hover:bg-[#1D63ED] text-slate-950 hover:text-white text-sm font-extrabold shadow-lg transition-all"
              >
                <Phone size={16} />
                <span>WhatsApp {whatsappTexto}</span>
                <ArrowRight size={16} />
              </a>

              <a
                href={`mailto:${emailContacto}?subject=${encodeURIComponent('Consulta: Crear mi propio sistema ERP - E&E Software')}&body=${encodeURIComponent(textoSolicitud)}`}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white border border-white/25 text-sm font-bold transition-all"
              >
                <Mail size={16} />
                <span>Enviar correo</span>
              </a>

              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-black/50 hover:bg-black/80 text-white border border-[#00B4D8]/40 text-sm font-bold transition-all"
              >
                <InstagramIcon size={16} className="text-[#00B4D8]" />
                <span>@eye.soluciones.de.software</span>
                <ExternalLink size={13} className="opacity-70" />
              </a>
            </div>
          </div>

          {/* Versión Invertida Oficial — Fondo Negro Puro (#000000) con área de respeto */}
          <div className="shrink-0 mx-auto lg:mx-0">
            <div className="bg-black rounded-3xl p-6 border border-[#00B4D8]/35 shadow-2xl flex flex-col items-center justify-center">
              <img
                src="/brand/ee-software-oscuro.jpg"
                alt="E&E SOFTWARE"
                className="w-44 h-44 sm:w-52 sm:h-52 object-contain"
              />
            </div>
          </div>
        </div>

        {/* Separador oficial en degradado azul-cian */}
        <div
          className="relative z-10 mt-7 h-[2px] w-full rounded-full opacity-80"
          style={{ background: 'linear-gradient(90deg, #1D63ED 0%, #00B4D8 55%, transparent 100%)' }}
        />
      </div>

      {/* MÓDULOS DESTACADOS */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.26em] text-[#1D63ED]">
              Soluciones Digitales
            </p>
            <h2
              className="text-2xl font-bold text-[#0F2557] mt-0.5"
              style={{ fontFamily: FONT_SERIF }}
            >
              Módulos que podemos implementar para tu negocio
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            Elige solo lo que necesitas hoy y escala conforme creces.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {MODULOS_DESTACADOS.map((mod) => {
            const Icon = mod.icon;
            return (
              <div
                key={mod.titulo}
                className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs hover:shadow-md hover:border-[#00B4D8] transition-all space-y-2.5 group"
              >
                <div className="w-10 h-10 rounded-xl bg-[#0F2557] text-[#00B4D8] group-hover:bg-[#1D63ED] group-hover:text-white flex items-center justify-center transition-colors">
                  <Icon size={20} />
                </div>
                <h3 className="font-bold text-[#0F2557] text-sm">{mod.titulo}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{mod.desc}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* TARJETA DE MARCA + CANALES DIRECTOS + ARMADOR DE SOLICITUD */}
      <div id="bloque-solicitud-sistema" className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-slate-200 shadow-xs flex flex-col justify-between gap-5">
          <div className="space-y-4">
            {/* Versión Principal Oficial — Fondo Claro (#FFFFFF) con área de respeto */}
            <div className="flex items-center gap-4 pb-4 border-b border-slate-200">
              <div className="bg-white p-2 rounded-xl border border-slate-200 shrink-0">
                <img
                  src="/brand/ee-software-claro.jpg"
                  alt="E&E SOFTWARE"
                  className="w-16 h-16 object-contain"
                />
              </div>
              <div className="min-w-0">
                <div
                  className="text-xl font-bold text-[#0F2557] leading-none"
                  style={{ fontFamily: FONT_SERIF }}
                >
                  E&amp;E
                </div>
                <div className="text-[10px] font-bold tracking-[0.32em] text-[#1D63ED] mt-1 uppercase">
                  SOFTWARE
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Soluciones digitales claras, ágiles y escalables.
                </p>
              </div>
            </div>

            <ul className="space-y-2.5">
              {BENEFICIOS.map((texto) => (
                <li key={texto} className="flex items-start gap-2.5 text-xs text-slate-700">
                  <CheckCircle2 size={16} className="text-[#00B4D8] shrink-0 mt-0.5" />
                  <span>{texto}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2 pt-3 border-t border-slate-100 text-xs">
            <a
              href={`https://wa.me/${whatsappDigitos}?text=${encodeURIComponent(textoSolicitud)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-[#0F2557] text-[#0F2557] hover:text-white border border-slate-200 transition-colors font-semibold"
            >
              <span className="flex items-center gap-2">
                <Phone size={15} className="text-[#00B4D8]" />
                <span>{whatsappTexto}</span>
              </span>
              <ExternalLink size={13} className="opacity-60" />
            </a>

            <a
              href={`mailto:${emailContacto}?subject=${encodeURIComponent('Cotización: Sistema ERP a medida - E&E Software')}&body=${encodeURIComponent(textoSolicitud)}`}
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-[#1D63ED] text-[#0F2557] hover:text-white border border-slate-200 transition-colors font-semibold"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Mail size={15} className="text-[#1D63ED] shrink-0" />
                <span className="truncate">{emailContacto}</span>
              </span>
              <ExternalLink size={13} className="opacity-60 shrink-0" />
            </a>

            <a
              href={instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-black text-[#0F2557] hover:text-white border border-slate-200 transition-colors font-semibold"
            >
              <span className="flex items-center gap-2 min-w-0">
                <InstagramIcon size={15} className="text-[#00B4D8] shrink-0" />
                <span className="truncate">@eye.soluciones.de.software</span>
              </span>
              <ExternalLink size={13} className="opacity-60 shrink-0" />
            </a>
          </div>
        </div>

        <div className="lg:col-span-3 bg-white rounded-2xl p-6 border border-slate-200 shadow-xs space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h3
              className="text-xl font-bold text-[#0F2557]"
              style={{ fontFamily: FONT_SERIF }}
            >
              Prepara tu solicitud de cotización
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Completa estos datos y envíanos tu idea directo por WhatsApp, correo o Instagram.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold text-[#0F2557] mb-1">Nombre de tu empresa</label>
              <input
                type="text"
                value={nombreEmpresa}
                onChange={(e) => setNombreEmpresa(e.target.value)}
                placeholder="Ej: Distribuidora del Sur S.A.C."
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-[#1D63ED] outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-[#0F2557] mb-1">Rubro / actividad</label>
              <input
                type="text"
                value={rubro}
                onChange={(e) => setRubro(e.target.value)}
                placeholder="Ej: Alimentos, ferretería, transporte..."
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-[#1D63ED] outline-none"
              />
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-bold text-[#0F2557] mb-1">¿Qué procesos quieres digitalizar?</label>
            <textarea
              rows={4}
              value={necesidad}
              onChange={(e) => setNecesidad(e.target.value)}
              placeholder="Ej: Facturación electrónica SUNAT, control de almacén, pedidos de clientes, portal de descarga de facturas..."
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-[#1D63ED] outline-none resize-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <a
              href={`https://wa.me/${whatsappDigitos}?text=${encodeURIComponent(textoSolicitud)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00B4D8] hover:bg-[#0F2557] text-slate-950 hover:text-white text-xs font-extrabold shadow-xs transition-colors"
            >
              <Phone size={14} />
              <span>Enviar por WhatsApp</span>
            </a>

            <a
              href={`mailto:${emailContacto}?subject=${encodeURIComponent('Cotización: Sistema ERP a medida - E&E Software')}&body=${encodeURIComponent(textoSolicitud)}`}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#0F2557] text-white text-xs font-bold shadow-xs transition-colors"
            >
              <Mail size={14} />
              <span>Enviar por correo</span>
            </a>

            <a
              href={instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-black hover:bg-[#0F2557] text-white text-xs font-bold shadow-xs transition-colors"
            >
              <InstagramIcon size={14} className="text-[#00B4D8]" />
              <span>Instagram</span>
            </a>

            <button
              type="button"
              onClick={handleCopiarMensaje}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F2557] border border-slate-300 text-xs font-bold transition-colors cursor-pointer"
            >
              <Copy size={14} />
              <span>{copiado ? '¡Copiado!' : 'Copiar mensaje'}</span>
            </button>

            {puedeUsarMensajes && setVistaActual && (
              <button
                type="button"
                onClick={() => setVistaActual('mensajes')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F2557]/5 hover:bg-[#0F2557]/10 text-[#0F2557] border border-[#0F2557]/20 text-xs font-bold transition-colors cursor-pointer"
              >
                <MessageSquare size={14} />
                <span>Mensajería interna</span>
              </button>
            )}
          </div>

          <div
            className="h-[2px] w-full rounded-full mt-2"
            style={{ background: 'linear-gradient(90deg, #0F2557 0%, #1D63ED 50%, #00B4D8 100%)' }}
          />
          <p className="text-[11px] text-slate-400">
            Desarrollado por <strong className="text-[#0F2557]">E&amp;E SOFTWARE</strong> · @eye.soluciones.de.software
          </p>
        </div>
      </div>
    </div>
  );
}
