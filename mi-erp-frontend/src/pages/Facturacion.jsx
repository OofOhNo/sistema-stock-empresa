import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import api from '../api';
import {
  FileText, Plus, AlertCircle, RefreshCw,
  Search, ShieldCheck, DollarSign, Receipt,
  X, Printer, Eye, Loader2, Settings, Download, CheckCircle2,
  Trash2, Layers, Tag, CreditCard, ChevronRight,
  ShieldAlert, Lock, Unlock, ShoppingBag, Zap, Banknote, Minus,
  Truck, Bot, AlertTriangle, Wifi, WifiOff, FileMinus2, PenLine, FileDown, Archive
} from 'lucide-react';
import SeccionGreFactura from '../components/facturacion/SeccionGreFactura';
import SelectorDecreceStock from '../components/facturacion/SelectorDecreceStock';
import SelectorEmitirGre from '../components/facturacion/SelectorEmitirGre';
import { crearEstadoGreInicial, validarFormularioGre } from '../components/facturacion/greUtils';
import GrePdfModal from '../components/facturacion/GrePdfModal';
import ModalGreSuelta from '../components/facturacion/ModalGreSuelta';
import PanelBoletasAutomaticas from '../components/facturacion/PanelBoletasAutomaticas';
import ModalComprobanteA4 from '../components/facturacion/ModalComprobanteA4';
import ModalPaqueteMensualZip from '../components/facturacion/ModalPaqueteMensualZip';
import ModalAnularComprobanteNC from '../components/facturacion/ModalAnularComprobanteNC';
import SelectorProductoBuscador from '../components/facturacion/SelectorProductoBuscador';
import FiltroFechasBarra from '../components/facturacion/FiltroFechasBarra';
import PaginacionLista from '../components/facturacion/PaginacionLista';
import { descargarNotaPedidoPdf, imprimirNotaPedido } from '../utils/notaPedidoHtml';
import { descargarComprobantePdf } from '../utils/comprobanteA4Html';
import { descargarGrePdf } from '../utils/greA4Html';
import { descargarArchivoSunat, registrarAuditoriaDescarga } from '../utils/sunatDownload';
import { esProductoVariosCatalogo, obtenerInfoUnidad } from '../utils/unidades';
import { calcularRangoPresetLima, extraerFechaLimaYmd, coincideConRangoFechaLima } from '../utils/fechasLima';
import { exportarTablaExcel, fechaHoraLocalTexto } from '../utils/excelExport';
import BotonExportarExcel from '../components/BotonExportarExcel';

// Logo oficial PROCESOS CÁRNICOS S.A.C.
function LogoProcesosCarnicos({ className = "h-20 w-auto" }) {
  return (
    <img
      src="/brand/logo-color-claro.png"
      alt="PROCESOS CÁRNICOS S.A.C."
      className={`object-contain ${className}`}
    />
  );
}

// Helpers de formato de fecha
function formatearEtiquetaPedido(id, fechaIso) {
  const d = fechaIso ? new Date(fechaIso) : new Date();
  const dia = String(d.getDate()).padStart(2, '0');
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const anio = d.getFullYear();
  return `Pedido-${dia}/${mes}/${anio}#${id}`;
}

function formatearFechaTextoEspanol(fecha) {
  const meses = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
  ];
  const d = fecha ? new Date(fecha) : new Date();
  const dia = d.getDate();
  const mes = meses[d.getMonth()];
  const anio = d.getFullYear();
  return `${dia} de ${mes} del ${anio}`;
}

export default function Facturacion({ usuario }) {
  const [comprobantes, setComprobantes] = useState([]);
  const [notasPedido, setNotasPedido] = useState([]);
  const [pedidosFacturables, setPedidosFacturables] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [productos, setProductos] = useState([]);
  const [ubicaciones, setUbicaciones] = useState([]);
  const [configSunat, setConfigSunat] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [procesandoEstadoPagoId, setProcesandoEstadoPagoId] = useState(null);
  const [estadoSunat, setEstadoSunat] = useState(null);
  const [verificandoSunat, setVerificandoSunat] = useState(false);
  const [advertenciaSunatModal, setAdvertenciaSunatModal] = useState(null); // { origen: 'pedido' | 'manual' } | null
  const [filtroTipo, setFiltroTipo] = useState('todos');
  const [filtroOrigenComprobantes, setFiltroOrigenComprobantes] = useState('TODOS'); // 'TODOS' | 'MANUAL_PEDIDO' | 'AUTOMATICA'
  const [filtroFechaComprobantes, setFiltroFechaComprobantes] = useState(() => calcularRangoPresetLima('TODO'));
  const [paginaComprobantes, setPaginaComprobantes] = useState(1);
  const [porPaginaComprobantes, setPorPaginaComprobantes] = useState(15);
  const [filtroFechaGre, setFiltroFechaGre] = useState(() => calcularRangoPresetLima('TODO'));
  const [busquedaGre, setBusquedaGre] = useState('');
  const [paginaGre, setPaginaGre] = useState(1);
  const [porPaginaGre, setPorPaginaGre] = useState(15);
  const [filtroFechaNotas, setFiltroFechaNotas] = useState(() => calcularRangoPresetLima('TODO'));
  const [paginaNotas, setPaginaNotas] = useState(1);
  const [porPaginaNotas, setPorPaginaNotas] = useState(15);
  const [modalZipAbierto, setModalZipAbierto] = useState(false);
  const [descargandoFilaKey, setDescargandoFilaKey] = useState(null);

  // Estados Modo Emergencia / Pánico y Desbloqueo Secreto
  const [modoEmergencia, setModoEmergencia] = useState(() => {
    return localStorage.getItem('erp_modo_emergencia') === 'true';
  });

  // Permisos y secciones
  const esAdminCentral = usuario?.rol === 'Admin Central';
  const esSoloCliente = !esAdminCentral && Boolean(usuario?.facturacion_solo_cliente);
  const puedeEditarFacturacion = !esSoloCliente && (esAdminCentral || usuario?.permisos?.facturacion?.puede_editar === true);
  const puedeVerFacturas = esAdminCentral || usuario?.puede_ver_facturas !== false;
  const puedeVerBoletas = esAdminCentral || usuario?.puede_ver_boletas !== false;
  const puedeVerNotasCredito = esAdminCentral || usuario?.puede_ver_notas_credito !== false;
  const puedeVerGuias = esAdminCentral || usuario?.puede_ver_guias !== false;
  const puedeVerNotasPedido = !modoEmergencia && (esAdminCentral || usuario?.puede_ver_notas_pedido !== false);
  const puedeVerEstadoSunat = esAdminCentral || usuario?.puede_ver_estado_sunat !== false;
  const seccionAsignada = usuario?.seccion_facturacion || 'AMBAS';
  const tieneAccesoPedidos = !esSoloCliente && (esAdminCentral || seccionAsignada === 'AMBAS' || seccionAsignada === 'PEDIDOS');
  const tieneAccesoManual = !esSoloCliente && (esAdminCentral || seccionAsignada === 'AMBAS' || seccionAsignada === 'MANUAL');
  const mostrarTabHistorial = puedeVerFacturas || puedeVerBoletas || puedeVerNotasCredito;
  const mostrarTabGuias = puedeVerGuias;
  const mostrarTabBoletasAuto = !modoEmergencia && puedeVerBoletas && !esSoloCliente;

  // Pestaña principal activa: 'pedidos' | 'manual' | 'notas' | 'historial' | 'gre' | 'boletas_auto'
  const [tabActivaRaw, setTabActiva] = useState(() => {
    if (tieneAccesoPedidos) return 'pedidos';
    if (tieneAccesoManual) return 'manual';
    if (mostrarTabHistorial) return 'historial';
    if (mostrarTabGuias) return 'gre';
    if (puedeVerNotasPedido) return 'notas';
    return 'historial';
  });

  const esTabPermitida = (tab) =>
    (tab === 'pedidos' && tieneAccesoPedidos) ||
    (tab === 'manual' && tieneAccesoManual) ||
    (tab === 'notas' && puedeVerNotasPedido) ||
    (tab === 'historial' && mostrarTabHistorial) ||
    (tab === 'gre' && mostrarTabGuias) ||
    (tab === 'boletas_auto' && mostrarTabBoletasAuto);

  const tabActiva = esTabPermitida(tabActivaRaw)
    ? tabActivaRaw
    : tieneAccesoPedidos
      ? 'pedidos'
      : tieneAccesoManual
        ? 'manual'
        : mostrarTabHistorial
          ? 'historial'
          : mostrarTabGuias
            ? 'gre'
            : puedeVerNotasPedido
              ? 'notas'
              : tabActivaRaw;

  // Modal Emitir Comprobante (Por Pedido)
  const [modalEmitir, setModalEmitir] = useState(false);
  const [pedidoSeleccionado, setPedidoSeleccionado] = useState(null);
  const [tipoComprobante, setTipoComprobante] = useState('01'); // '01' Factura, '03' Boleta
  const [formaPago, setFormaPago] = useState('CONTADO'); // 'CONTADO' | 'CREDITO'
  const [diasCredito, setDiasCredito] = useState(28); // Múltiplos de 7
  const [esPlazoPersonalizado, setEsPlazoPersonalizado] = useState(false);
  const [cantidadCuotas, setCantidadCuotas] = useState(1);
  const [medioPagoSunat, setMedioPagoSunat] = useState('008');
  const [aplicaDetraccion, setAplicaDetraccion] = useState(false);
  const [pesoTotalFactura, setPesoTotalFactura] = useState('');
  const [pedidoPesoEditado, setPedidoPesoEditado] = useState(false);
  const [itemsEditables, setItemsEditables] = useState([]);
  const [pedidoDecreceStock, setPedidoDecreceStock] = useState(false);
  const [pedidoEmitirGre, setPedidoEmitirGre] = useState(true);
  const [procesando, setProcesando] = useState(false);

  // Pago dividido entre múltiples clientes (Req 2 - Opción A)
  const [esPagoDividido, setEsPagoDividido] = useState(false);
  const [pagosDivididos, setPagosDivididos] = useState([]);

  // Modal Facturación Manual (Sin Pedido Previo)
  const [modalManual, setModalManual] = useState(false);
  const [manualClienteModo, setManualClienteModo] = useState('REGISTRADO'); // 'REGISTRADO' | 'DIRECTO'
  const [manualClienteId, setManualClienteId] = useState('');
  const [manualRucDoc, setManualRucDoc] = useState('');
  const [manualRucNombre, setManualRucNombre] = useState('');
  const [manualRucDireccion, setManualRucDireccion] = useState('');
  const [manualRucEmail, setManualRucEmail] = useState('');
  const [buscandoRucSunat, setBuscandoRucSunat] = useState(false);
  const [infoRucLookup, setInfoRucLookup] = useState(null);
  const [manualUbicacionId, setManualUbicacionId] = useState('');
  const [manualTipoComp, setManualTipoComp] = useState('01');
  const [manualFormaPago, setManualFormaPago] = useState('CONTADO');
  const [manualDiasCredito, setManualDiasCredito] = useState(28);
  const [manualCuotas, setManualCuotas] = useState(1);
  const [manualMedioPago, setManualMedioPago] = useState('008');
  const [manualAplicaDetraccion, setManualAplicaDetraccion] = useState(false);
  const [manualCodigoDetraccion, setManualCodigoDetraccion] = useState('014');
  const [manualPesoTotal, setManualPesoTotal] = useState('');
  const [manualPesoEditado, setManualPesoEditado] = useState(false);
  const [manualDecreceStock, setManualDecreceStock] = useState(false);
  const [manualEmitirGre, setManualEmitirGre] = useState(true);
  const [manualItems, setManualItems] = useState([
    { id_producto: '', descripcion: '', cantidad: 1, peso: '', precio_unitario: 0, subtotal: 0 }
  ]);

  // Modal Crear Nota de Pedido (Req 13, 16)
  const [modalNotaPedido, setModalNotaPedido] = useState(false);
  const [notaDecreceStock, setNotaDecreceStock] = useState(false);
  const [notaUbicacionId, setNotaUbicacionId] = useState('');
  const [formNota, setFormNota] = useState({
    id_cliente: '',
    cliente_nombre: '',
    cliente_documento: '',
    observaciones: '',
    items: [
      { id_producto: '', descripcion: '', peso: '', precio_unitario: '', total: '' }
    ]
  });
  const [guardandoNota, setGuardandoNota] = useState(false);

  // Modal Ver / Imprimir Nota de Pedido
  const [modalVerNota, setModalVerNota] = useState(null); // { nota, items }

  // Modal Ver / Imprimir Comprobante A4
  const [modalPdf, setModalPdf] = useState(null);
  const [cargandoPdf, setCargandoPdf] = useState(false);

  // Modal Configuración SUNAT
  const [modalConfig, setModalConfig] = useState(false);
  const [formConfig, setFormConfig] = useState({
    ruc_emisor: '20608725394',
    razon_social: 'PROCESOS CARNICOS S.A.C.',
    nombre_comercial: 'PROCESOS CÁRNICOS S.A.C.',
    direccion_fiscal: 'Lima - Perú',
    ubigeo: '150101',
    departamento: 'LIMA',
    provincia: 'LIMA',
    distrito: 'LIMA',
    modo_integracion: 'DEMO_NUBEFACT',
    apisperu_url: 'https://facturacion.apisperu.com/api/v1',
    apisperu_token: '',
    apisnet_token: '',
    detraccion_cuenta_bn: '00-000-000000',
    serie_gre_remitente: 'T001',
    serie_gre_transportista: 'V001'
  });
  const [guardandoConfig, setGuardandoConfig] = useState(false);
  const [probandoConexion, setProbandoConexion] = useState(false);

  // Estados Modo Emergencia / Pánico y Desbloqueo Secreto
  const [modalConfirmarEmergencia, setModalConfirmarEmergencia] = useState(false);
  const [modalDesbloqueoSecreto, setModalDesbloqueoSecreto] = useState(false);
  const [pinDesbloqueo, setPinDesbloqueo] = useState('');
  const [errorPin, setErrorPin] = useState('');
  const clicsSecretosRef = useRef({ count: 0, lastTime: 0 });

  // Estados para Venta Rápida de Mostrador / Cafetería (POS)
  const [submodoManual, setSubmodoManual] = useState('CAFETERIA'); // 'CAFETERIA' | 'DETALLADO'
  const [busquedaProdPos, setBusquedaProdPos] = useState('');
  const [categoriaPos, setCategoriaPos] = useState('TODOS');
  const [carritoPos, setCarritoPos] = useState([]);
  const [metodoPagoPos, setMetodoPagoPos] = useState('EFECTIVO'); // 'EFECTIVO' | 'YAPE' | 'TARJETA'
  const [montoEntregadoPos, setMontoEntregadoPos] = useState('');
  const [manualPosDecreceStock, setManualPosDecreceStock] = useState(false);
  const [cobrandoPos, setCobrandoPos] = useState(false);
  const [posVarioAbierto, setPosVarioAbierto] = useState(false);
  const [posVarioForm, setPosVarioForm] = useState({
    descripcion: '',
    codigo_unidad_sunat: 'NIU',
    cantidad: '1',
    precio_unitario: ''
  });

  // Guías de Remisión Electrónica (GRE)
  const [catalogosGre, setCatalogosGre] = useState({ puntos_partida: [], vehiculos: [], conductores: [], bienes_frecuentes: [] });
  const [guiasRemision, setGuiasRemision] = useState([]);
  const [greFormPedido, setGreFormPedido] = useState(() => crearEstadoGreInicial());
  const [greFormManual, setGreFormManual] = useState(() => crearEstadoGreInicial());
  const [guiaPreview, setGuiaPreview] = useState(null);
  const [borradorPreview, setBorradorPreview] = useState(null);
  const [modalGreSuelta, setModalGreSuelta] = useState(false);
  const [procesandoGreId, setProcesandoGreId] = useState(null);
  const [consultandoEstadoId, setConsultandoEstadoId] = useState(null);
  const [comprobanteAnularNc, setComprobanteAnularNc] = useState(null);
  const [greAEliminar, setGreAEliminar] = useState(null);
  const [eliminandoGre, setEliminandoGre] = useState(false);
  const yaSeleccionoPedidoRef = useRef(false);
  const catalogosGreRef = useRef({ puntos_partida: [], vehiculos: [], conductores: [], bienes_frecuentes: [] });

  const seleccionarPedido = useCallback((ped, catGre = null) => {
    setPedidoSeleccionado(ped);
    if (!ped) return;

    // Regla tributaria inicial: si tiene RUC -> Factura (01), si no -> Boleta (03)
    const doc = String(ped.ruc_cliente || '').trim();
    const esRuc = ped.tipo_documento_cliente === '6' && /^(10|15|16|17|20)\d{9}$/.test(doc);
    setTipoComprobante(esRuc ? '01' : '03');

    // Req 10: Si ya está listo para despacho, pre-llenar peso registrado; si no, calcular automáticamente
    const itemsRaw = Array.isArray(ped.items) && ped.items.length > 0
      ? ped.items
      : [
          {
            id_producto: null,
            descripcion: ped.descripcion || `Pedido #${ped.id_pedido}`,
            cantidad: 1,
            unidad_medida: 'Unidad',
            simbolo_unidad: 'UND',
            codigo_unidad_sunat: 'NIU',
            peso: ped.peso_total || '',
            precio_unitario: parseFloat(ped.monto_total || 0),
            subtotal: parseFloat(ped.monto_total || 0)
          }
        ];

    setPedidoPesoEditado(false);
    if (ped.estado_pedido === 'LISTO_DESPACHO' && ped.peso_total) {
      setPesoTotalFactura(String(ped.peso_total));
    } else {
      setPesoTotalFactura(calcularPesoTotalSugerido(itemsRaw));
    }

    // Cargar ítems editables (Req 9)
    setItemsEditables(itemsRaw.map(it => {
      const cant = Number(it.cantidad) || 1;
      const precio = parseFloat(it.precio_unitario || 0);
      return {
        ...it,
        cantidad: cant,
        unidad_medida: it.unidad_medida || 'Unidad',
        simbolo_unidad: it.simbolo_unidad || it.unidad_medida || 'UND',
        codigo_unidad_sunat: it.codigo_unidad_sunat || 'NIU',
        peso: it.peso || '',
        precio_unitario: precio,
        subtotal: parseFloat(it.subtotal || (cant * precio) || 0)
      };
    }));

    // Resetear pagos divididos y descuento de stock (por default en No)
    setEsPagoDividido(false);
    setPagosDivididos([]);
    setPedidoDecreceStock(false);
    setPedidoEmitirGre(true);
    setGreFormPedido(crearEstadoGreInicial(catGre || catalogosGreRef.current, ped.direccion_cliente || ''));
  }, []);

  const verificarEstadoSunat = useCallback(async (mostrarToast = false) => {
    if (!puedeVerEstadoSunat) return;
    setVerificandoSunat(true);
    try {
      const res = await api.get('/facturacion/estado-sunat');
      setEstadoSunat(res.data || null);
      if (mostrarToast) {
        if (res.data?.estado === 'ONLINE') {
          toast.success(res.data.mensaje || 'SUNAT responde correctamente.');
        } else {
          toast.error(res.data?.mensaje || 'SUNAT presenta demoras o podría estar caída.');
        }
      }
    } catch {
      setEstadoSunat({
        estado: 'CAIDO',
        mensaje: 'No se pudo comprobar el estado de SUNAT. Revisa manualmente antes de emitir.'
      });
      if (mostrarToast) toast.error('No se pudo consultar el estado de SUNAT.');
    } finally {
      setVerificandoSunat(false);
    }
  }, [puedeVerEstadoSunat]);

  const cargarDatos = useCallback(async () => {
    setCargando(true);
    try {
      const [resComp, resNotas, resPed, resConf, resCli, resProd, resUbic, resGreCat, resGres, resSunat] = await Promise.all([
        api.get('/facturacion'),
        puedeVerNotasPedido
          ? api.get('/facturacion/notas-pedido').catch(() => ({ data: { notas: [] } }))
          : Promise.resolve({ data: { notas: [] } }),
        api.get('/pedidos/calendario').catch(() => ({ data: { eventos: [] } })),
        api.get('/facturacion/configuracion').catch(() => ({ data: {} })),
        api.get('/clientes').catch(() => ({ data: { datos: [] } })),
        api.get('/productos').catch(() => ({ data: { datos: [] } })),
        api.get('/ubicaciones').catch(() => ({ data: { datos: [] } })),
        api.get('/facturacion/gre/catalogos').catch(() => ({ data: {} })),
        api.get('/facturacion/gre').catch(() => ({ data: { guias: [] } })),
        puedeVerEstadoSunat
          ? api.get('/facturacion/estado-sunat').catch(() => ({ data: null }))
          : Promise.resolve({ data: null })
      ]);

      if (resSunat?.data) setEstadoSunat(resSunat.data);

      setComprobantes(resComp.data.comprobantes || []);
      setNotasPedido(resNotas.data.notas || []);
      if (resGreCat.data?.puntos_partida) {
        catalogosGreRef.current = resGreCat.data;
        setCatalogosGre(resGreCat.data);
        setGreFormPedido((prev) => prev.id_punto_partida ? prev : crearEstadoGreInicial(resGreCat.data, prev.punto_llegada_direccion));
        setGreFormManual((prev) => prev.id_punto_partida ? prev : crearEstadoGreInicial(resGreCat.data, prev.punto_llegada_direccion));
      }
      setGuiasRemision(resGres.data?.guias || []);
      const listaCli = resCli.data.datos || resCli.data.clientes || [];
      setClientes(listaCli);
      const listaProd = resProd.data.datos || resProd.data.productos || [];
      setProductos(listaProd);
      const listaUbic = resUbic.data.datos || resUbic.data.ubicaciones || [];
      setUbicaciones(listaUbic);
      if (listaUbic.length > 0) {
        setManualUbicacionId((prev) => prev || usuario?.id_ubicacion || listaUbic[0].id_ubicacion);
      }

      if (resConf.data?.configuracion) {
        setConfigSunat(resConf.data.configuracion);
        const modoSeguro = resConf.data.configuracion.modo_integracion === 'APISPERU' ? 'APISPERU' : 'DEMO_NUBEFACT';
        setFormConfig({
          ruc_emisor: resConf.data.configuracion.ruc_emisor || '20608725394',
          razon_social: resConf.data.configuracion.razon_social || 'PROCESOS CARNICOS S.A.C.',
          nombre_comercial: resConf.data.configuracion.nombre_comercial || 'PROCESOS CÁRNICOS S.A.C.',
          direccion_fiscal: resConf.data.configuracion.direccion_fiscal || '',
          ubigeo: resConf.data.configuracion.ubigeo || '150101',
          departamento: resConf.data.configuracion.departamento || 'LIMA',
          provincia: resConf.data.configuracion.provincia || 'LIMA',
          distrito: resConf.data.configuracion.distrito || 'LIMA',
          modo_integracion: modoSeguro,
          apisperu_url: resConf.data.configuracion.apisperu_url || 'https://facturacion.apisperu.com/api/v1',
          apisperu_token: resConf.data.configuracion.apisperu_token || '',
          apisnet_token: resConf.data.configuracion.apisnet_token || '',
          detraccion_cuenta_bn: resConf.data.configuracion.detraccion_cuenta_bn || '00-000-000000',
          serie_gre_remitente: resConf.data.configuracion.serie_gre_remitente || 'T001',
          serie_gre_transportista: resConf.data.configuracion.serie_gre_transportista || 'V001'
        });
      }

      const disponibles = (resPed.data.eventos || []).filter(
        p => p.estado_pedido !== 'CANCELADO' && !p.tiene_factura && p.estado_pedido !== 'FACTURADO'
      );
      setPedidosFacturables(disponibles);
      if (disponibles.length > 0 && !yaSeleccionoPedidoRef.current) {
        yaSeleccionoPedidoRef.current = true;
        seleccionarPedido(disponibles[0], resGreCat.data?.puntos_partida ? resGreCat.data : null);
      }
    } catch (error) {
      toast.error('No se pudieron cargar los comprobantes: ' + (error.response?.data?.mensaje || error.message));
    } finally {
      setCargando(false);
    }
  }, [usuario?.id_ubicacion, seleccionarPedido, puedeVerNotasPedido, puedeVerEstadoSunat]);

  const handleDescargarPdfComprobanteFila = async (comp) => {
    const key = `comp-pdf-${comp.id_comprobante}`;
    setDescargandoFilaKey(key);
    try {
      const res = await api.get(`/facturacion/${comp.id_comprobante}/detalle`);
      const archivo = await descargarComprobantePdf(
        res.data.comprobante || comp,
        res.data.emisor || configSunat || {},
        res.data.items || []
      );
      registrarAuditoriaDescarga({
        accion: 'DESCARGAR_PDF_COMPROBANTE',
        id_registro: comp.id_comprobante
      });
      toast.success(`PDF descargado: ${archivo}`);
    } catch (err) {
      toast.error(err.response?.data?.mensaje || err.message || 'No se pudo descargar el PDF.');
    } finally {
      setDescargandoFilaKey(null);
    }
  };

  const handleDescargarPdfGreFila = async (g) => {
    const key = `gre-pdf-${g.id_gre}`;
    setDescargandoFilaKey(key);
    try {
      let guiaCompleta = g;
      if (!Array.isArray(g.bienes_json)) {
        const res = await api.get(`/facturacion/gre/${g.id_gre}/detalle`);
        if (res.data?.guia) guiaCompleta = res.data.guia;
      }
      const archivo = await descargarGrePdf(guiaCompleta, configSunat || {});
      registrarAuditoriaDescarga({
        accion: 'DESCARGAR_PDF_GRE',
        id_registro: g.id_gre
      });
      toast.success(`PDF descargado: ${archivo}`);
    } catch (err) {
      toast.error(err.response?.data?.mensaje || err.message || 'No se pudo descargar el PDF de la GRE.');
    } finally {
      setDescargandoFilaKey(null);
    }
  };

  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => {
      if (alive) void cargarDatos();
    });
    return () => {
      alive = false;
    };
  }, [cargarDatos]);

  useEffect(() => {
    const abrirVencidasSiCorresponde = () => {
      if (sessionStorage.getItem('facturacion_filtro_vencidas') === '1') {
        sessionStorage.removeItem('facturacion_filtro_vencidas');
        setTabActiva('historial');
        setFiltroTipo('vencidas');
      }
    };
    abrirVencidasSiCorresponde();
    window.addEventListener('facturacion_ver_vencidas', abrirVencidasSiCorresponde);
    return () => window.removeEventListener('facturacion_ver_vencidas', abrirVencidasSiCorresponde);
  }, []);

  useEffect(() => {
    const onRestaurar = () => setModoEmergencia(false);
    window.addEventListener('restaurar_modo_emergencia', onRestaurar);
    return () => window.removeEventListener('restaurar_modo_emergencia', onRestaurar);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const recargarCatalogosGre = async () => {
    try {
      const resCat = await api.get('/facturacion/gre/catalogos');
      if (resCat.data?.exito) setCatalogosGre(resCat.data);
    } catch {
      // Silencioso
    }
  };

  // Recalcular subtotal de un ítem editable
  const actualizarItemEditable = (idx, campo, valor) => {
    const copia = [...itemsEditables];
    copia[idx] = { ...copia[idx], [campo]: valor };
    if (campo === 'cantidad' || campo === 'precio_unitario') {
      const cant = parseFloat(copia[idx].cantidad) || 0;
      const pu = parseFloat(copia[idx].precio_unitario) || 0;
      copia[idx].subtotal = Number((cant * pu).toFixed(2));
    }
    setItemsEditables(copia);
    if (!pedidoPesoEditado && (pedidoSeleccionado?.estado_pedido !== 'LISTO_DESPACHO' || !pedidoSeleccionado?.peso_total)) {
      setPesoTotalFactura(calcularPesoTotalSugerido(copia));
    }
  };

  // Total recalculado de los ítems editables
  const totalItemsCalculado = useMemo(() => {
    return itemsEditables.reduce((acc, it) => acc + (parseFloat(it.subtotal) || 0), 0);
  }, [itemsEditables]);

  // Repartir monto y porcentaje de forma equitativa entre todos los participantes
  const recalcularDivididosEquitativo = (lista, totalBase) => {
    const n = lista.length;
    if (n === 0) return [];
    const totalNum = Number(totalBase) || 0;
    const porcBase = Number((100 / n).toFixed(2));
    const montoBase = Number((totalNum / n).toFixed(2));
    let sumaPorc = 0;
    let sumaMonto = 0;

    return lista.map((item, index) => {
      if (index === n - 1) {
        return {
          ...item,
          porcentaje: Number((100 - sumaPorc).toFixed(2)),
          monto: Number((totalNum - sumaMonto).toFixed(2))
        };
      }
      sumaPorc += porcBase;
      sumaMonto += montoBase;
      return {
        ...item,
        porcentaje: porcBase,
        monto: montoBase
      };
    });
  };

  // Inicializar pagos divididos cuando el usuario marca el checkbox
  const togglePagoDividido = (activar) => {
    setEsPagoDividido(activar);
    if (activar && pedidoSeleccionado) {
      const total = totalItemsCalculado || parseFloat(pedidoSeleccionado.monto_total);
      setPagosDivididos(
        recalcularDivididosEquitativo([
          {
            id_cliente: pedidoSeleccionado.id_cliente,
            nombre_cliente: pedidoSeleccionado.cliente,
            tipo_comprobante: tipoComprobante,
            monto: 0,
            porcentaje: 0
          },
          {
            id_cliente: '',
            nombre_cliente: '',
            tipo_comprobante: '01',
            monto: 0,
            porcentaje: 0
          }
        ], total)
      );
    }
  };

  const actualizarPagoDividido = (idx, campo, valor) => {
    const copia = [...pagosDivididos];
    copia[idx] = { ...copia[idx], [campo]: valor };
    const total = totalItemsCalculado || parseFloat(pedidoSeleccionado?.monto_total || 0);

    if (campo === 'porcentaje') {
      const porc = parseFloat(valor) || 0;
      copia[idx].monto = Number(((porc / 100) * total).toFixed(2));
    } else if (campo === 'monto') {
      const m = parseFloat(valor) || 0;
      copia[idx].porcentaje = total > 0 ? Number(((m / total) * 100).toFixed(2)) : 0;
    } else if (campo === 'id_cliente') {
      const cli = clientes.find(c => String(c.id_cliente) === String(valor));
      if (cli) {
        copia[idx].nombre_cliente = cli.razon_social_o_nombre || cli.nombre_comercial;
        const esRuc = cli.tipo_documento === '6' && /^(10|15|16|17|20)\d{9}$/.test(cli.numero_documento);
        copia[idx].tipo_comprobante = esRuc ? '01' : '03';
      }
    }
    setPagosDivididos(copia);
  };

  const agregarFilaPagoDividido = () => {
    const total = totalItemsCalculado || parseFloat(pedidoSeleccionado?.monto_total || 0);
    const nuevaLista = [
      ...pagosDivididos,
      { id_cliente: '', nombre_cliente: '', tipo_comprobante: '01', monto: 0, porcentaje: 0 }
    ];
    setPagosDivididos(recalcularDivididosEquitativo(nuevaLista, total));
  };

  const eliminarFilaPagoDividido = (idx) => {
    if (pagosDivididos.length <= 2) {
      return toast.error('El pago dividido requiere al menos 2 clientes.');
    }
    const total = totalItemsCalculado || parseFloat(pedidoSeleccionado?.monto_total || 0);
    const restante = pagosDivididos.filter((_, i) => i !== idx);
    setPagosDivididos(recalcularDivididosEquitativo(restante, total));
  };

  // Validaciones tributarias previas
  const validarTributarioAntesDeEmitir = (tipo, docCliente, montoTotal = 0) => {
    const doc = String(docCliente || '').trim();
    // Req 17: Boleta no puede tener RUC
    if (tipo === '03' && (doc.length === 11 || /^(10|15|16|17|20)\d{9}$/.test(doc))) {
      return 'Por disposición de SUNAT, una Boleta de Venta no puede emitirse con RUC. Debe utilizar DNI (8 dígitos), "Clientes Varios" o cambiar a Factura (01).';
    }
    if (tipo === '03' && (doc === '00000000' || doc === '-' || doc === '')) {
      if (montoTotal >= 700) {
        return 'Por normativa de SUNAT (RS 007-99), para Boletas de Venta de S/ 700 a más es obligatorio identificar al cliente con su DNI.';
      }
      return null;
    }
    if (tipo === '01' && (!doc || doc.length !== 11)) {
      return 'Para emitir una Factura Electrónica (01), el cliente debe tener un RUC válido de 11 dígitos.';
    }
    return null;
  };

  // Abrir Modal de Emisión de Pedido
  const abrirModalEmitirConPedido = (ped = null) => {
    const p = ped || pedidosFacturables[0];
    if (!p) {
      toast.error('No hay pedidos pendientes para facturar. Puedes usar "Facturación Manual" para ventas directas.');
      return;
    }
    seleccionarPedido(p);
    setFormaPago('CONTADO');
    setDiasCredito(28);
    setEsPlazoPersonalizado(false);
    setCantidadCuotas(1);
    setMedioPagoSunat('008');
    setAplicaDetraccion(false);
    setPedidoDecreceStock(false);
    setPedidoEmitirGre(true);
    setModalEmitir(true);
  };

  // Emitir Comprobante de Pedido
  const ejecutarEmisionPedido = async () => {
    setProcesando(true);
    try {
      const aplicaGrePedido =
        tipoComprobante === '01' ||
        (esPagoDividido && pagosDivididos.some((p) => p.tipo_comprobante === '01'));

      const payload = {
        id_pedido: pedidoSeleccionado.id_pedido,
        tipo_comprobante: tipoComprobante,
        forma_pago: formaPago,
        dias_credito: formaPago === 'CREDITO' ? parseInt(diasCredito, 10) : 0,
        cantidad_cuotas: formaPago === 'CREDITO' ? parseInt(cantidadCuotas, 10) : 1,
        medio_pago_sunat: formaPago === 'CREDITO' ? '006' : medioPagoSunat,
        aplica_detraccion: tipoComprobante === '01' ? aplicaDetraccion : false,
        codigo_detraccion: '014',
        peso_total: pesoTotalFactura ? parseFloat(pesoTotalFactura) : null,
        decrece_stock: Boolean(pedidoDecreceStock && !pedidoSeleccionado?.stock_descontado),
        items: itemsEditables,
        es_pago_dividido: esPagoDividido,
        pagos: esPagoDividido ? pagosDivididos : null,
        emitir_gre: Boolean(aplicaGrePedido && pedidoEmitirGre),
        gre: aplicaGrePedido && pedidoEmitirGre ? greFormPedido : null
      };

      const res = await api.post('/facturacion/emitir', payload);
      if (res.data?.gre_observada) {
        toast.error(res.data.mensaje, { duration: 6000 });
      } else {
        toast.success(res.data.mensaje || '¡Comprobante emitido y validado con SUNAT!');
      }
      setModalEmitir(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo emitir el comprobante.');
    } finally {
      setProcesando(false);
    }
  };

  const handleEmitirComprobante = async (e) => {
    e.preventDefault();
    if (!pedidoSeleccionado) {
      return toast.error('Selecciona un pedido para facturar.');
    }

    // Validación Boleta con RUC (Req 17)
    const docPedido = pedidoSeleccionado.ruc_cliente || pedidoSeleccionado.documento_cliente;
    const errorTrib = validarTributarioAntesDeEmitir(tipoComprobante, docPedido);
    if (errorTrib) {
      return toast.error(errorTrib);
    }

    // Validación pago dividido
    if (esPagoDividido) {
      const sumaMontos = pagosDivididos.reduce((acc, p) => acc + (parseFloat(p.monto) || 0), 0);
      const totalEsp = totalItemsCalculado || parseFloat(pedidoSeleccionado.monto_total);
      if (Math.abs(sumaMontos - totalEsp) > 0.05) {
        return toast.error(`La suma de los pagos divididos (S/ ${sumaMontos.toFixed(2)}) debe coincidir con el total del pedido (S/ ${totalEsp.toFixed(2)}).`);
      }
      for (const p of pagosDivididos) {
        if (!p.id_cliente) return toast.error('Selecciona el cliente para todas las partes del pago dividido.');
      }
    }

    const llevaGrePedido =
      (tipoComprobante === '01' || (esPagoDividido && pagosDivididos.some((p) => p.tipo_comprobante === '01')))
      && pedidoEmitirGre;
    if (llevaGrePedido) {
      const errGre = validarFormularioGre({
        ...greFormPedido,
        punto_llegada_direccion: greFormPedido.punto_llegada_direccion || pedidoSeleccionado.direccion_cliente || pedidoSeleccionado.direccion || ''
      }, configSunat);
      if (errGre) return toast.error(errGre);
    }

    if (tipoComprobante === '01') {
      void verificarEstadoSunat(false);
      setAdvertenciaSunatModal({ origen: 'pedido' });
      return;
    }

    await ejecutarEmisionPedido();
  };

  function calcularPesoTotalSugerido(listaItems = []) {
    if (!Array.isArray(listaItems)) return '';
    const suma = listaItems.reduce((acc, it) => {
      const pesoExplicit = parseFloat(it.peso);
      if (Number.isFinite(pesoExplicit) && pesoExplicit > 0) {
        return acc + pesoExplicit;
      }
      const cod = String(it.codigo_unidad_sunat || it.codigo_unidad || '').toUpperCase();
      const unidadNom = String(it.unidad_medida || '').toLowerCase();
      const cant = parseFloat(it.cantidad) || 0;
      if (!(cant > 0)) return acc;
      if (cod === 'KGM' || unidadNom.includes('kilo') || (!cod && !obtenerInfoUnidad(it).esEntero)) {
        return acc + cant;
      }
      if (cod === 'TNE') {
        return acc + cant * 1000;
      }
      return acc;
    }, 0);
    return suma > 0 ? String(+suma.toFixed(2)) : '';
  }

  const NOMBRES_UNIDAD_SUNAT = {
    KGM: 'Kilogramo',
    NIU: 'Unidad',
    BG: 'Bolsa',
    BX: 'Caja',
    LTR: 'Litro',
    TNE: 'Tonelada',
    DZN: 'Docena',
    SA: 'Saco',
    GLL: 'Galón',
    ZZ: 'Servicio'
  };

  const crearItemManualBase = (prod = null) => {
    const esVarios = !prod || esProductoVariosCatalogo(prod);
    const precio = parseFloat(prod?.precio_venta || 0);
    const infoUnidad = prod ? obtenerInfoUnidad(prod) : { nombre: 'Kilogramo', simbolo: 'kg', esEntero: false };
    const codigoUnidadSunat = prod?.codigo_unidad || (infoUnidad.esEntero ? 'NIU' : 'KGM');
    return {
      id_producto: prod?.id_producto ? String(prod.id_producto) : '',
      es_varios: esVarios,
      sku: prod?.sku || (esVarios ? 'VARIOS' : ''),
      descripcion: esVarios ? '' : (prod?.nombre || ''),
      unidad_medida: prod?.unidad_medida_nombre || prod?.unidad_medida || infoUnidad.nombre,
      codigo_unidad_sunat: codigoUnidadSunat,
      tipo_afectacion_igv: prod?.tipo_afectacion_igv || '10',
      cantidad: 1,
      peso: '',
      precio_unitario: precio,
      subtotal: precio
    };
  };

  // Handlers para Facturación Manual
  const abrirModalManual = (modoInicial = 'REGISTRADO') => {
    const modo = modoInicial === 'DIRECTO' ? 'DIRECTO' : 'REGISTRADO';
    setManualClienteModo(modo);
    setManualClienteId(modo === 'DIRECTO' ? '' : 'CLIENTES_VARIOS');
    setManualRucDoc('');
    setManualRucNombre('');
    setManualRucDireccion('');
    setManualRucEmail('');
    setInfoRucLookup(null);
    setManualUbicacionId(usuario?.id_ubicacion || ubicaciones[0]?.id_ubicacion || '');
    setManualTipoComp(modo === 'DIRECTO' ? '01' : '03');
    setManualFormaPago('CONTADO');
    setManualDiasCredito(28);
    setManualCuotas(1);
    setManualMedioPago('008');
    setManualAplicaDetraccion(false);
    setManualCodigoDetraccion('014');
    const itemsIniciales = [crearItemManualBase(productos[0] || null)];
    setManualPesoEditado(false);
    setManualDecreceStock(false);
    setManualEmitirGre(true);
    setManualItems(itemsIniciales);
    setManualPesoTotal(calcularPesoTotalSugerido(itemsIniciales));
    setGreFormManual(crearEstadoGreInicial(catalogosGre, ''));
    setModalManual(true);
  };

  const buscarRucEnSunat = async (rucInput = manualRucDoc, silencioso = false) => {
    const rucLimpio = String(rucInput || '').trim();
    if (!/^(10|15|16|17|20)\d{9}$/.test(rucLimpio)) {
      if (!silencioso) {
        toast.error('Ingresa un RUC válido de 11 dígitos (inicia con 10, 15, 16, 17 o 20).');
      }
      return;
    }

    setBuscandoRucSunat(true);
    try {
      const res = await api.get(`/facturacion/consultar-ruc/${encodeURIComponent(rucLimpio)}`);
      const info = res.data || {};
      setInfoRucLookup(info);
      if (info.razon_social) {
        setManualRucNombre(info.razon_social);
      } else if (!silencioso) {
        toast('No se pudo obtener la razón social desde SUNAT; escríbela manualmente abajo.', { icon: 'ℹ️' });
      }
      if (info.direccion) {
        setManualRucDireccion(info.direccion);
        setGreFormManual((prev) => ({
          ...prev,
          punto_llegada_ubigeo: info.ubigeo || prev.punto_llegada_ubigeo,
          punto_llegada_direccion: prev.punto_llegada_direccion || info.direccion
        }));
      }
      if (info.email && !manualRucEmail) {
        setManualRucEmail(info.email);
      }
      if (info.razon_social && !silencioso) {
        toast.success(`RUC encontrado: ${info.razon_social}`);
      }
    } catch (err) {
      if (!silencioso) {
        toast.error(err.response?.data?.mensaje || 'No se pudo consultar el RUC en SUNAT.');
      }
    } finally {
      setBuscandoRucSunat(false);
    }
  };

  const sincronizarPesoManualSiAplica = (nextItems) => {
    if (!manualPesoEditado) {
      setManualPesoTotal(calcularPesoTotalSugerido(nextItems));
    }
  };

  const agregarFilaManual = () => {
    const next = [...manualItems, crearItemManualBase(productos[0] || null)];
    setManualItems(next);
    sincronizarPesoManualSiAplica(next);
  };

  const seleccionarProductoManual = (idx, p, esVariosMode = false) => {
    const copia = [...manualItems];
    if (!p) {
      const puActual = parseFloat(copia[idx].precio_unitario) || 0;
      const cantActual = parseFloat(copia[idx].cantidad) || 1;
      copia[idx] = {
        ...copia[idx],
        id_producto: '',
        es_varios: true,
        sku: 'VARIOS',
        unidad_medida: copia[idx].unidad_medida || 'Kilogramo',
        codigo_unidad_sunat: copia[idx].codigo_unidad_sunat || 'KGM',
        subtotal: Number((cantActual * puActual).toFixed(2))
      };
    } else {
      let cantAjustada = parseFloat(copia[idx].cantidad) || 1;
      const infoUnidad = obtenerInfoUnidad(p);
      if (infoUnidad.esEntero) {
        cantAjustada = Math.max(1, Math.round(cantAjustada));
      }
      const esVar = Boolean(esVariosMode || esProductoVariosCatalogo(p));
      const precioBase = parseFloat(p.precio_venta || 0);
      const precioFinal = esVar && !(precioBase > 0) ? (parseFloat(copia[idx].precio_unitario) || 0) : precioBase;
      copia[idx] = {
        ...copia[idx],
        id_producto: String(p.id_producto),
        es_varios: esVar,
        sku: p.sku || '',
        descripcion: esVar ? (esProductoVariosCatalogo(copia[idx].descripcion) ? '' : (copia[idx].descripcion || '')) : p.nombre,
        unidad_medida: p.unidad_medida_nombre || p.unidad_medida || infoUnidad.nombre,
        codigo_unidad_sunat: p.codigo_unidad || (infoUnidad.esEntero ? 'NIU' : 'KGM'),
        tipo_afectacion_igv: p.tipo_afectacion_igv || '10',
        cantidad: cantAjustada,
        precio_unitario: precioFinal,
        subtotal: Number((cantAjustada * precioFinal).toFixed(2))
      };
    }
    setManualItems(copia);
    sincronizarPesoManualSiAplica(copia);
  };

  const actualizarFilaManual = (idx, campo, valor) => {
    const copia = [...manualItems];
    copia[idx] = { ...copia[idx], [campo]: valor };
    if (campo === 'id_producto') {
      const p = productos.find(prod => String(prod.id_producto) === String(valor));
      seleccionarProductoManual(idx, p || null, !p || esProductoVariosCatalogo(p));
      return;
    } else if (campo === 'codigo_unidad_sunat') {
      const cod = String(valor || 'KGM').toUpperCase();
      copia[idx].codigo_unidad_sunat = cod;
      copia[idx].unidad_medida = NOMBRES_UNIDAD_SUNAT[cod] || cod;
    } else if (campo === 'cantidad' || campo === 'precio_unitario') {
      const c = parseFloat(copia[idx].cantidad) || 0;
      const pu = parseFloat(copia[idx].precio_unitario) || 0;
      copia[idx].subtotal = Number((c * pu).toFixed(2));
    }
    setManualItems(copia);
    if (campo === 'cantidad' || campo === 'peso' || campo === 'codigo_unidad_sunat') {
      sincronizarPesoManualSiAplica(copia);
    }
  };

  const eliminarFilaManual = (idx) => {
    if (manualItems.length <= 1) return toast.error('Debe incluir al menos un producto.');
    const next = manualItems.filter((_, i) => i !== idx);
    setManualItems(next);
    sincronizarPesoManualSiAplica(next);
  };

  const totalManualCalculado = useMemo(() => {
    return manualItems.reduce((acc, it) => acc + (parseFloat(it.subtotal) || 0), 0);
  }, [manualItems]);

  const ejecutarEmisionManual = async () => {
    setProcesando(true);
    try {
      const esDirecto = manualClienteModo === 'DIRECTO';
      const docDirecto = manualRucDoc.trim();
      const emitirGreAhora = Boolean(manualTipoComp === '01' && manualEmitirGre);

      const res = await api.post('/facturacion/emitir-manual', {
        id_cliente: esDirecto ? null : manualClienteId,
        cliente_directo: esDirecto
          ? {
              tipo_documento: manualTipoComp === '01' ? '6' : (/^\d{8}$/.test(docDirecto) ? '1' : '6'),
              numero_documento: docDirecto,
              razon_social_o_nombre: manualRucNombre.trim(),
              direccion: manualRucDireccion.trim(),
              email: manualRucEmail.trim()
            }
          : null,
        id_ubicacion: manualUbicacionId || null,
        tipo_comprobante: manualTipoComp,
        forma_pago: manualFormaPago,
        dias_credito: manualFormaPago === 'CREDITO' ? parseInt(manualDiasCredito, 10) : 0,
        cantidad_cuotas: manualFormaPago === 'CREDITO' ? parseInt(manualCuotas, 10) : 1,
        medio_pago_sunat: manualFormaPago === 'CREDITO' ? '006' : manualMedioPago,
        aplica_detraccion: manualTipoComp === '01' ? manualAplicaDetraccion : false,
        codigo_detraccion: manualTipoComp === '01' && manualAplicaDetraccion ? (manualCodigoDetraccion || '014') : '014',
        peso_total: manualPesoTotal ? parseFloat(manualPesoTotal) : null,
        decrece_stock: Boolean(manualDecreceStock),
        items: manualItems,
        emitir_gre: emitirGreAhora,
        gre: emitirGreAhora ? greFormManual : null
      });

      if (res.data?.gre_observada) {
        toast.error(res.data.mensaje, { duration: 6000 });
      } else {
        toast.success(res.data.mensaje || '¡Comprobante manual emitido con éxito!');
      }
      setModalManual(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo emitir la factura manual.');
    } finally {
      setProcesando(false);
    }
  };

  const handleEmitirManual = async (e) => {
    e.preventDefault();
    if (manualClienteModo === 'DIRECTO') {
      const docDir = manualRucDoc.trim();
      const errorTrib = validarTributarioAntesDeEmitir(manualTipoComp, docDir, totalManualCalculado);
      if (errorTrib) return toast.error(errorTrib);
      if (manualRucNombre.trim().length < 2) {
        return toast.error('Ingresa la Razón Social o Nombre del destinatario para emitir sin registrar en clientes.');
      }
    } else {
      if (!manualClienteId) return toast.error('Selecciona un cliente o "Clientes Varios".');
      if (manualClienteId === 'CLIENTES_VARIOS') {
        if (manualTipoComp === '01') {
          return toast.error('No se puede emitir Factura (01) a Clientes Varios. Debe emitirse con Boleta de Venta (03).');
        }
        if (totalManualCalculado >= 700) {
          return toast.error('Por normativa de SUNAT (RS 007-99), para importes de S/ 700.00 a más en Boleta es obligatorio ingresar el DNI del cliente.');
        }
      } else {
        const cli = clientes.find(c => String(c.id_cliente) === String(manualClienteId));
        const errorTrib = validarTributarioAntesDeEmitir(manualTipoComp, cli?.numero_documento, totalManualCalculado);
        if (errorTrib) return toast.error(errorTrib);
      }
    }

    for (let i = 0; i < manualItems.length; i += 1) {
      const it = manualItems[i];
      if (!String(it.descripcion || '').trim() || String(it.descripcion).trim().length < 2) {
        return toast.error(`Ingresa una descripción válida para el ítem #${i + 1}.`);
      }
      if (!(Number(it.cantidad) > 0)) {
        return toast.error(`La cantidad del ítem #${i + 1} debe ser mayor a 0.`);
      }
      if (!(Number(it.precio_unitario) > 0)) {
        return toast.error(`El precio unitario del ítem #${i + 1} debe ser mayor a S/ 0.00.`);
      }
    }
    if (!(totalManualCalculado > 0)) {
      return toast.error('El importe total del comprobante debe ser mayor a S/ 0.00.');
    }

    if (manualTipoComp === '01' && manualEmitirGre) {
      const cliSel = manualClienteModo === 'REGISTRADO'
        ? clientes.find(c => String(c.id_cliente) === String(manualClienteId))
        : null;
      const errGre = validarFormularioGre({
        ...greFormManual,
        punto_llegada_direccion: greFormManual.punto_llegada_direccion
          || (manualClienteModo === 'DIRECTO' ? manualRucDireccion.trim() : cliSel?.direccion)
          || ''
      }, configSunat);
      if (errGre) return toast.error(errGre);
    }

    if (manualTipoComp === '01') {
      void verificarEstadoSunat(false);
      setAdvertenciaSunatModal({ origen: 'manual' });
      return;
    }

    await ejecutarEmisionManual();
  };

  // Handlers para Notas de Pedido (Req 13, 16)
  const abrirModalNotaPedido = () => {
    setNotaDecreceStock(false);
    setNotaUbicacionId(usuario?.id_ubicacion || ubicaciones[0]?.id_ubicacion || '');
    setFormNota({
      id_cliente: clientes[0]?.id_cliente || '',
      cliente_nombre: clientes[0]?.razon_social_o_nombre || clientes[0]?.nombre_comercial || '',
      cliente_documento: clientes[0]?.numero_documento || '',
      observaciones: '',
      items: [
        { id_producto: productos[0]?.id_producto || '', descripcion: productos[0]?.nombre || 'Chuleta de cogote', peso: '11.60', precio_unitario: '15.00', total: '174.00' }
      ]
    });
    setModalNotaPedido(true);
  };

  const agregarFilaNota = () => {
    const prod = productos[0];
      setFormNota({
        ...formNota,
        items: [
          ...formNota.items,
          { id_producto: prod?.id_producto || '', es_varios: !prod || esProductoVariosCatalogo(prod), descripcion: !prod || esProductoVariosCatalogo(prod) ? '' : (prod?.nombre || ''), peso: '', precio_unitario: prod?.precio_venta || '', total: '' }
        ]
      });
    };

  const seleccionarProductoNota = (idx, prod, esVar = false) => {
    const items = [...formNota.items];
    if (!prod) {
      items[idx] = { ...items[idx], id_producto: '', es_varios: true };
    } else {
      const esV = Boolean(esVar || esProductoVariosCatalogo(prod));
      items[idx] = {
        ...items[idx],
        id_producto: prod.id_producto,
        es_varios: esV,
        descripcion: esV ? '' : prod.nombre,
        precio_unitario: prod.precio_venta || items[idx].precio_unitario || ''
      };
      const p = parseFloat(items[idx].peso) || 0;
      const pu = parseFloat(items[idx].precio_unitario) || 0;
      if (p > 0 && pu > 0) items[idx].total = (p * pu).toFixed(2);
    }
    setFormNota({ ...formNota, items });
  };

  const actualizarFilaNota = (idx, campo, valor) => {
    const items = [...formNota.items];
    const anterior = items[idx];
    items[idx] = { ...anterior, [campo]: valor };
    if (campo === 'peso' || campo === 'precio_unitario') {
      const p = parseFloat(items[idx].peso) || 0;
      const pu = parseFloat(items[idx].precio_unitario) || 0;
      if (p > 0 && pu > 0) {
        items[idx].total = (p * pu).toFixed(2);
      } else if (Number(anterior.peso) > 0 && Number(anterior.precio_unitario) > 0) {
        items[idx].total = '';
      }
    } else if (campo === 'id_producto') {
      const prod = productos.find(pr => String(pr.id_producto) === String(valor));
      if (prod) {
        items[idx].descripcion = prod.nombre;
        items[idx].precio_unitario = prod.precio_venta || '';
        const p = parseFloat(items[idx].peso) || 0;
        const pu = parseFloat(prod.precio_venta) || 0;
        if (p > 0 && pu > 0) items[idx].total = (p * pu).toFixed(2);
      }
    }
    setFormNota({ ...formNota, items });
  };

  const eliminarFilaNota = (idx) => {
    if (formNota.items.length <= 1) return toast.error('Debe haber al menos un producto.');
    setFormNota({ ...formNota, items: formNota.items.filter((_, i) => i !== idx) });
  };

  const totalNotaCalculado = useMemo(() => {
    return formNota.items.reduce((acc, it) => acc + (parseFloat(it.total) || 0), 0);
  }, [formNota.items]);

  const handleCrearNotaPedido = async (e) => {
    e.preventDefault();
    if (!formNota.cliente_nombre.trim()) {
      return toast.error('Escribe el nombre del cliente para la nota de pedido.');
    }
    for (const it of formNota.items) {
      if (!it.descripcion.trim()) return toast.error('Cada fila debe tener una descripción de producto.');
    }

    setGuardandoNota(true);
    try {
      const payload = {
        id_cliente: formNota.id_cliente || null,
        cliente_nombre: formNota.cliente_nombre.trim(),
        cliente_documento: formNota.cliente_documento.trim(),
        observaciones: formNota.observaciones,
        decrece_stock: Boolean(notaDecreceStock),
        id_ubicacion: notaDecreceStock && notaUbicacionId ? Number(notaUbicacionId) : null,
        items: formNota.items.map(it => ({
          id_producto: it.id_producto || null,
          descripcion: it.descripcion,
          peso: it.peso ? parseFloat(it.peso) : null,
          precio_unitario: it.precio_unitario ? parseFloat(it.precio_unitario) : 0,
          subtotal: it.total ? parseFloat(it.total) : 0
        }))
      };

      const res = await api.post('/facturacion/notas-pedido', payload);
      toast.success(res.data.mensaje || '¡Nota de pedido creada con éxito!');
      setModalNotaPedido(false);
      await cargarDatos();

      // Abrir vista previa de la nota creada
      if (res.data?.nota) {
        setModalVerNota({
          nota: res.data.nota,
          items: res.data.items || payload.items
        });
      }
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo crear la nota de pedido.');
    } finally {
      setGuardandoNota(false);
    }
  };

  // Abrir Visor de Nota de Pedido existente
  const abrirDetalleNota = async (np) => {
    try {
      const res = await api.get(`/facturacion/notas-pedido/${np.id_nota_pedido}`);
      setModalVerNota({
        nota: res.data.nota || np,
        items: res.data.items || []
      });
    } catch {
      toast.error('No se pudo abrir el detalle de la nota.');
    }
  };

  const construirBorradorGre = ({
    greForm,
    destTipoDoc,
    destNumDoc,
    destRazon,
    direccionLlegadaFallback,
    pesoBruto,
    bienes,
    facturaRefSerie
  }) => {
    const partidaSel = (catalogosGre?.puntos_partida || []).find(
      (p) => String(p.id_punto_partida) === String(greForm?.id_punto_partida)
    ) || catalogosGre?.puntos_partida?.[0] || {};
    return {
      serie: configSunat?.serie_gre_remitente || 'T001',
      correlativo: 0,
      tipo_gre: 'REMITENTE',
      fecha_emision: new Date().toISOString(),
      fecha_inicio_traslado_iso: greForm?.fecha_inicio_traslado || '',
      motivo_traslado: greForm?.motivo_traslado || 'Venta',
      destinatario_tipo_doc: destTipoDoc || '6',
      destinatario_num_doc: destNumDoc || '-',
      destinatario_razon_social: destRazon || 'DESTINATARIO',
      punto_partida_ubigeo: partidaSel.ubigeo || greForm?.punto_partida_ubigeo || '',
      punto_partida_direccion: partidaSel.direccion || greForm?.punto_partida_direccion || '',
      punto_llegada_ubigeo: greForm?.punto_llegada_ubigeo || '',
      punto_llegada_direccion: greForm?.punto_llegada_direccion || direccionLlegadaFallback || '-',
      modalidad_traslado: greForm?.modalidad_traslado || 'Privado',
      vehiculo_placa: greForm?.vehiculo_placa || '',
      conductor_nombres: greForm?.conductor_nombres || '',
      conductor_num_doc: greForm?.conductor_num_doc || '',
      conductor_licencia: greForm?.conductor_licencia || '',
      transportista_ruc: greForm?.transportista_ruc || '',
      transportista_razon_social: greForm?.transportista_razon_social || '',
      transportista_nro_mtc: greForm?.transportista_nro_mtc || '',
      peso_bruto_total: Number(pesoBruto || 0),
      unidad_peso_bruto: 'KGM',
      numero_de_bultos: Number(greForm?.numero_de_bultos || 1),
      observaciones: greForm?.observaciones || '',
      factura_serie: facturaRefSerie || null,
      factura_correlativo: facturaRefSerie ? 0 : null,
      bienes_json: (Array.isArray(bienes) ? bienes : []).map((it, idx) => ({
        orden: idx + 1,
        bien_normalizado: Boolean(greForm?.bien_normalizado),
        codigo_bien: it.sku || `ITEM-${idx + 1}`,
        codigo_sunat: greForm?.codigo_sunat || '',
        descripcion: it.descripcion || 'Producto',
        unidad_medida: it.unidad_medida || 'Kilogramo',
        codigo_unidad_sunat: it.codigo_unidad_sunat || 'KGM',
        cantidad: Number(it.peso || it.cantidad || 1)
      }))
    };
  };

  const abrirVistaPreviaPedido = (vistaInicial = 'COMPROBANTE') => {
    if (!pedidoSeleccionado) return;
    const total = Number(totalItemsCalculado || pedidoSeleccionado.monto_total || 0);
    const gravada = Number((total / 1.18).toFixed(2));
    const igv = Number((total - gravada).toFixed(2));
    const sedeActiva = ubicaciones.find((u) => String(u.id_ubicacion) === String(pedidoSeleccionado.id_ubicacion)) || null;
    const cliObj = clientes.find((c) => String(c.id_cliente) === String(pedidoSeleccionado.id_cliente)) || null;
    const tipoDocCli = pedidoSeleccionado.tipo_documento_cliente
      || cliObj?.tipo_documento
      || (String(pedidoSeleccionado.ruc_cliente || '').length === 11 ? '6' : '1');
    const numDocCli = pedidoSeleccionado.ruc_cliente || pedidoSeleccionado.documento_cliente || cliObj?.numero_documento || '-';
    const nombreCli = esPagoDividido && pagosDivididos.length > 0
      ? `${pedidoSeleccionado.cliente} (Dividido)`
      : (pedidoSeleccionado.cliente || 'CLIENTE GENERAL');
    const aplicaDetr = tipoComprobante === '01' && aplicaDetraccion;

    const comprobante = {
      tipo_comprobante: tipoComprobante,
      serie: tipoComprobante === '01' ? 'F001' : 'B001',
      correlativo: 0,
      fecha_emision: new Date().toISOString(),
      nombre_ubicacion: sedeActiva?.nombre || pedidoSeleccionado.sede || 'Principal',
      nombre_cliente: nombreCli,
      cliente_tipo_doc: tipoDocCli,
      cliente_documento: numDocCli,
      cliente_direccion: pedidoSeleccionado.direccion_cliente || cliObj?.direccion || '-',
      forma_pago: formaPago,
      dias_credito: formaPago === 'CREDITO' ? diasCredito : 0,
      cantidad_cuotas: formaPago === 'CREDITO' ? cantidadCuotas : 1,
      peso_total: pesoTotalFactura ? Number(pesoTotalFactura) : null,
      aplica_detraccion: aplicaDetr,
      porcentaje_detraccion: aplicaDetr ? 4 : 0,
      monto_detraccion: aplicaDetr ? Number((total * 0.04).toFixed(2)) : 0,
      monto_gravada: gravada,
      monto_igv: igv,
      monto_total: total,
      estado_sunat: 'BORRADOR'
    };

    const llevaGre = (tipoComprobante === '01' || (esPagoDividido && pagosDivididos.some((p) => p.tipo_comprobante === '01')))
      && pedidoEmitirGre;
    const pesoGre = Number(pesoTotalFactura || calcularPesoTotalSugerido(itemsEditables) || 1);
    const guia = llevaGre
      ? construirBorradorGre({
          greForm: greFormPedido,
          destTipoDoc: tipoDocCli,
          destNumDoc: numDocCli,
          destRazon: nombreCli,
          direccionLlegadaFallback: pedidoSeleccionado.direccion_cliente || cliObj?.direccion || '-',
          pesoBruto: pesoGre,
          bienes: itemsEditables,
          facturaRefSerie: 'F001'
        })
      : null;

    setBorradorPreview({
      vista: vistaInicial === 'GRE' && guia ? 'GRE' : 'COMPROBANTE',
      comprobante,
      items: itemsEditables,
      guia
    });
  };

  const abrirVistaPreviaManual = (vistaInicial = 'COMPROBANTE') => {
    const total = Number(totalManualCalculado || 0);
    const gravada = Number((total / 1.18).toFixed(2));
    const igv = Number((total - gravada).toFixed(2));
    const sedeActiva = ubicaciones.find((u) => String(u.id_ubicacion) === String(manualUbicacionId)) || null;
    const esDirecto = manualClienteModo === 'DIRECTO';
    const cliObj = !esDirecto && manualClienteId !== 'CLIENTES_VARIOS'
      ? clientes.find((c) => String(c.id_cliente) === String(manualClienteId)) || null
      : null;

    const docDirecto = manualRucDoc.trim();
    const tipoDocCli = esDirecto
      ? (manualTipoComp === '01' ? '6' : (/^\d{8}$/.test(docDirecto) ? '1' : '6'))
      : (cliObj?.tipo_documento || '0');
    const numDocCli = esDirecto
      ? (docDirecto || '-')
      : (cliObj?.numero_documento || '00000000');
    const nombreCli = esDirecto
      ? (manualRucNombre.trim() || 'CLIENTE DIRECTO')
      : (cliObj?.razon_social_o_nombre || cliObj?.nombre_comercial || 'CLIENTES VARIOS');
    const dirCli = esDirecto
      ? (manualRucDireccion.trim() || '-')
      : (cliObj?.direccion || 'Venta en Mostrador');

    const porcDetrMap = { '014': 4, '027': 4, '037': 12, '022': 12 };
    const aplicaDetr = manualTipoComp === '01' && manualAplicaDetraccion;
    const porcDetr = aplicaDetr ? (porcDetrMap[manualCodigoDetraccion] || 4) : 0;

    const comprobante = {
      tipo_comprobante: manualTipoComp,
      serie: manualTipoComp === '01' ? 'F001' : 'B001',
      correlativo: 0,
      fecha_emision: new Date().toISOString(),
      nombre_ubicacion: sedeActiva?.nombre || 'Principal',
      nombre_cliente: nombreCli,
      cliente_tipo_doc: tipoDocCli,
      cliente_documento: numDocCli,
      cliente_direccion: dirCli,
      forma_pago: manualFormaPago,
      dias_credito: manualFormaPago === 'CREDITO' ? manualDiasCredito : 0,
      cantidad_cuotas: manualFormaPago === 'CREDITO' ? manualCuotas : 1,
      peso_total: manualPesoTotal ? Number(manualPesoTotal) : null,
      aplica_detraccion: aplicaDetr,
      porcentaje_detraccion: porcDetr,
      monto_detraccion: aplicaDetr ? Number(((total * porcDetr) / 100).toFixed(2)) : 0,
      monto_gravada: gravada,
      monto_igv: igv,
      monto_total: total,
      estado_sunat: 'BORRADOR'
    };

    const llevaGre = manualTipoComp === '01' && manualEmitirGre;
    const pesoGre = Number(manualPesoTotal || calcularPesoTotalSugerido(manualItems) || 1);
    const guia = llevaGre
      ? construirBorradorGre({
          greForm: greFormManual,
          destTipoDoc: tipoDocCli,
          destNumDoc: numDocCli,
          destRazon: nombreCli,
          direccionLlegadaFallback: dirCli,
          pesoBruto: pesoGre,
          bienes: manualItems,
          facturaRefSerie: 'F001'
        })
      : null;

    setBorradorPreview({
      vista: vistaInicial === 'GRE' && guia ? 'GRE' : 'COMPROBANTE',
      comprobante,
      items: manualItems,
      guia
    });
  };

  // Imprimir o descargar PDF Nota de Pedido
  const imprimirNotaPedidoActual = async () => {
    if (!modalVerNota?.nota) return;
    try {
      await imprimirNotaPedido(modalVerNota.nota, modalVerNota.items || []);
    } catch (err) {
      toast.error(err.message || 'No se pudo imprimir la Nota de Pedido.');
    }
  };

  const descargarNotaPedidoActual = async () => {
    if (!modalVerNota?.nota) return;
    try {
      const archivo = await descargarNotaPedidoPdf(modalVerNota.nota, modalVerNota.items || []);
      toast.success(`PDF descargado: ${archivo}`);
    } catch (err) {
      toast.error(err.message || 'No se pudo generar el PDF de la Nota de Pedido.');
    }
  };

  // Helper de nombre de tipo comprobante
  const nombreTipo = (tipo) => {
    switch (tipo) {
      case '01': return 'Factura Electrónica';
      case '03': return 'Boleta de Venta Electrónica';
      case '07': return 'Nota de Crédito Electrónica';
      default: return `Comprobante (${tipo})`;
    }
  };

  const badgeTipo = (tipo) => {
    switch (tipo) {
      case '01': return 'bg-indigo-100 text-indigo-700 border-indigo-200';
      case '03': return 'bg-emerald-100 text-emerald-700 border-emerald-200';
      case '07': return 'bg-purple-100 text-purple-700 border-purple-200';
      default: return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  const obtenerInfoModoEmision = (modo) => {
    const mapaModos = {
      APISPERU: {
        etiqueta: 'APIsPERU · SUNAT Real',
        esReal: true,
        clase: 'bg-sky-50 text-sky-800 border-sky-200'
      },
      NUBEFACT_REAL: {
        etiqueta: 'NubeFact · SUNAT Real',
        esReal: true,
        clase: 'bg-indigo-50 text-indigo-800 border-indigo-200'
      },
      DEMO_NUBEFACT: {
        etiqueta: 'Demo Sandbox (No SUNAT)',
        esReal: false,
        clase: 'bg-amber-50 text-amber-800 border-amber-200'
      }
    };
    const clave = String(modo || 'DEMO_NUBEFACT').trim().toUpperCase();
    return mapaModos[clave] || mapaModos.DEMO_NUBEFACT;
  };

  // Clic secreto en el título o icono para desbloquear (5 clics en 3 segundos)
  const registrarClicSecreto = () => {
    const ahora = Date.now();
    if (ahora - clicsSecretosRef.current.lastTime > 3000) {
      clicsSecretosRef.current.count = 1;
    } else {
      clicsSecretosRef.current.count += 1;
    }
    clicsSecretosRef.current.lastTime = ahora;

    if (clicsSecretosRef.current.count >= 5) {
      clicsSecretosRef.current.count = 0;
      setPinDesbloqueo('');
      setErrorPin('');
      setModalDesbloqueoSecreto(true);
    }
  };

  // Manejo de búsqueda y detección de código de desbloqueo *7777#
  const handleCambioBusqueda = (valor) => {
    const limpio = valor.trim();
    if (limpio === '*7777#' || limpio === '*7777' || limpio.toLowerCase() === '*desbloqueo#') {
      localStorage.removeItem('erp_modo_emergencia');
      setModoEmergencia(false);
      setBusqueda('');
      setPaginaComprobantes(1);
      toast.success('🔓 Código de desbloqueo aceptado. Modo normal restaurado.');
      return;
    }
    setBusqueda(valor);
    setPaginaComprobantes(1);
  };

  // Botón de emergencia: Descarga de backup y activación de modo seguro
  const activarModoEmergenciaYDescargarBackup = () => {
    try {
      const backupData = {
        fecha_exportacion: new Date().toISOString(),
        usuario_responsable: usuario?.nombre || 'Administrador',
        empresa_emisora: {
          ruc: configSunat?.ruc_emisor || '20608725394',
          razon_social: configSunat?.razon_social || 'PROCESOS CARNICOS S.A.C.',
          modo_integracion: configSunat?.modo_integracion || 'DEMO_NUBEFACT'
        },
        notas_de_credito: comprobantes.filter(c => c.tipo_comprobante === '07' || c.estado_sunat === 'ANULADO'),
        notas_de_pedido: notasPedido,
        boletas_automaticas: comprobantes.filter(c => c.origen_facturacion === 'AUTOMATICA'),
        total_comprobantes: comprobantes.length,
        total_facturado_soles: totalMonto
      };

      const jsonStr = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      link.href = url;
      link.download = `backup_seguridad_facturas_${timestamp}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      localStorage.setItem('erp_modo_emergencia', 'true');
      setModoEmergencia(true);
      if (tabActiva === 'notas' || tabActiva === 'boletas_auto') {
        setTabActiva(tieneAccesoPedidos ? 'pedidos' : 'manual');
      }
      setModalConfirmarEmergencia(false);
      toast.success('🛡️ Respaldo descargado y Modo Seguro activado.');
    } catch (err) {
      toast.error('Error al generar respaldo: ' + err.message);
    }
  };

  const desbloquearConPin = (e) => {
    e.preventDefault();
    if (pinDesbloqueo.trim() === '7777') {
      localStorage.removeItem('erp_modo_emergencia');
      setModoEmergencia(false);
      setModalDesbloqueoSecreto(false);
      setPinDesbloqueo('');
      setErrorPin('');
      toast.success('🔓 Modo normal restaurado exitosamente.');
    } else {
      setErrorPin('Código incorrecto. Ingresa el PIN correcto (7777).');
    }
  };

  // Handlers para POS Cafetería / Venta Rápida de Mostrador
  const agregarProductoAlPos = (prod) => {
    const existe = carritoPos.find(it => it.id_producto === prod.id_producto);
    const precio = parseFloat(prod.precio_venta || 0);
    if (existe) {
      setCarritoPos(carritoPos.map(it => {
        if (it.id_producto === prod.id_producto) {
          const nuevaCant = it.cantidad + 1;
          return { ...it, cantidad: nuevaCant, subtotal: Number((nuevaCant * it.precio_unitario).toFixed(2)) };
        }
        return it;
      }));
    } else {
      setCarritoPos([
        ...carritoPos,
        {
          id_producto: prod.id_producto,
          descripcion: prod.nombre,
          cantidad: 1,
          peso: '',
          precio_unitario: precio,
          subtotal: precio,
          sku: prod.sku || 'PROD',
          unidad_medida: prod.unidad_medida || 'Unidad',
          codigo_unidad_sunat: prod.codigo_unidad_sunat || 'NIU'
        }
      ]);
    }
  };

  const agregarProductoVarioAlPos = (e) => {
    e.preventDefault();
    const desc = posVarioForm.descripcion.trim();
    const cant = Number(posVarioForm.cantidad);
    const precio = Number(posVarioForm.precio_unitario);
    if (desc.length < 2) {
      return toast.error('Escribe el nombre del producto vario a vender.');
    }
    if (!(cant > 0)) {
      return toast.error('La cantidad debe ser mayor a 0.');
    }
    if (!(precio > 0)) {
      return toast.error('El precio unitario debe ser mayor a S/ 0.00.');
    }
    const cod = String(posVarioForm.codigo_unidad_sunat || 'NIU').toUpperCase();
    setCarritoPos([
      ...carritoPos,
      {
        id_producto: null,
        es_varios: true,
        descripcion: desc,
        cantidad: cant,
        peso: '',
        precio_unitario: precio,
        subtotal: Number((cant * precio).toFixed(2)),
        sku: 'VARIOS',
        unidad_medida: NOMBRES_UNIDAD_SUNAT[cod] || 'Unidad',
        codigo_unidad_sunat: cod
      }
    ]);
    setPosVarioForm({
      descripcion: '',
      codigo_unidad_sunat: posVarioForm.codigo_unidad_sunat,
      cantidad: '1',
      precio_unitario: ''
    });
    setPosVarioAbierto(false);
    toast.success(`"${desc}" agregado a la boleta.`);
  };

  const modificarCantidadPos = (idx, delta) => {
    const item = carritoPos[idx];
    const nuevaCant = item.cantidad + delta;
    if (nuevaCant <= 0) {
      setCarritoPos(carritoPos.filter((_, i) => i !== idx));
    } else {
      const copia = [...carritoPos];
      copia[idx] = {
        ...item,
        cantidad: nuevaCant,
        subtotal: Number((nuevaCant * item.precio_unitario).toFixed(2))
      };
      setCarritoPos(copia);
    }
  };

  const eliminarItemPos = (idx) => {
    setCarritoPos(carritoPos.filter((_, i) => i !== idx));
  };

  const totalPosCalculado = useMemo(() => {
    return carritoPos.reduce((sum, it) => sum + (parseFloat(it.subtotal) || 0), 0);
  }, [carritoPos]);

  const vueltoPosCalculado = useMemo(() => {
    const entrega = parseFloat(montoEntregadoPos) || 0;
    const vuelto = entrega - totalPosCalculado;
    return vuelto > 0 ? Number(vuelto.toFixed(2)) : 0;
  }, [montoEntregadoPos, totalPosCalculado]);

  const handleCobrarPos = async () => {
    if (carritoPos.length === 0) {
      return toast.error('Agrega al menos un producto al pedido de mostrador.');
    }
    if (metodoPagoPos === 'EFECTIVO' && montoEntregadoPos) {
      const entrega = parseFloat(montoEntregadoPos) || 0;
      if (entrega < totalPosCalculado) {
        return toast.error(`El monto entregado (S/ ${entrega.toFixed(2)}) es menor al total a pagar (S/ ${totalPosCalculado.toFixed(2)}).`);
      }
    }

    setCobrandoPos(true);
    try {
      const medioPagoMap = {
        EFECTIVO: '008',
        YAPE: '003',
        TARJETA: '006'
      };

      const res = await api.post('/facturacion/emitir-manual', {
        id_cliente: 'CLIENTES_VARIOS',
        id_ubicacion: manualUbicacionId,
        tipo_comprobante: '03',
        forma_pago: 'CONTADO',
        medio_pago_sunat: medioPagoMap[metodoPagoPos] || '008',
        decrece_stock: Boolean(manualPosDecreceStock),
        items: carritoPos.map(it => ({
          id_producto: it.id_producto,
          descripcion: it.descripcion,
          cantidad: it.cantidad,
          peso: it.peso || null,
          precio_unitario: it.precio_unitario,
          subtotal: it.subtotal,
          sku: it.sku,
          unidad_medida: it.unidad_medida,
          codigo_unidad_sunat: it.codigo_unidad_sunat
        }))
      });

      toast.success(res.data.mensaje || '¡Venta de mostrador registrada con éxito!');
      setCarritoPos([]);
      setMontoEntregadoPos('');
      setManualPosDecreceStock(false);
      await cargarDatos();

      if (res.data?.comprobante) {
        const compId = res.data.comprobante.id_comprobante;
        api.get(`/facturacion/${compId}/detalle`)
          .then(det => {
            setModalPdf({
              comprobante: det.data.comprobante,
              emisor: det.data.emisor,
              items: det.data.items
            });
          })
          .catch(() => {});
      }
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo procesar la venta.');
    } finally {
      setCobrandoPos(false);
    }
  };

  const categoriasDisponibles = useMemo(() => {
    const cats = new Set();
    productos.forEach(p => {
      if (p.tipo_producto) cats.add(p.tipo_producto);
      else if (p.categoria) cats.add(p.categoria);
    });
    return ['TODOS', ...Array.from(cats)];
  }, [productos]);

  const productosPosFiltrados = useMemo(() => {
    return productos.filter(p => {
      if (categoriaPos !== 'TODOS') {
        const cat = p.tipo_producto || p.categoria;
        if (cat !== categoriaPos) return false;
      }
      if (busquedaProdPos.trim()) {
        const q = busquedaProdPos.toLowerCase();
        const nom = (p.nombre || '').toLowerCase();
        const sku = (p.sku || '').toLowerCase();
        return nom.includes(q) || sku.includes(q);
      }
      return true;
    });
  }, [productos, categoriaPos, busquedaProdPos]);

  const handleConsultarGreSunat = async (g) => {
    setProcesandoGreId(g.id_gre);
    try {
      const res = await api.post(`/facturacion/gre/${g.id_gre}/consultar`);
      toast.success(res.data?.mensaje || 'Estado de GRE actualizado.');
      await cargarDatos();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo consultar la GRE en SUNAT.');
    } finally {
      setProcesandoGreId(null);
    }
  };

  const handleReenviarGreSunat = async (g) => {
    setProcesandoGreId(g.id_gre);
    try {
      const res = await api.post(`/facturacion/gre/${g.id_gre}/reenviar`);
      toast.success(res.data?.mensaje || 'GRE reenviada a SUNAT.');
      await cargarDatos();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo reenviar la GRE.');
    } finally {
      setProcesandoGreId(null);
    }
  };

  const confirmarEliminarGre = async () => {
    if (!greAEliminar || eliminandoGre) return;
    setEliminandoGre(true);
    try {
      const res = await api.delete(`/facturacion/gre/${greAEliminar.id_gre}`);
      toast.success(res.data?.mensaje || 'Guía de Remisión eliminada.');
      setGreAEliminar(null);
      await cargarDatos();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo eliminar la Guía de Remisión.');
    } finally {
      setEliminandoGre(false);
    }
  };

  const handleConsultarEstadoComprobante = async (comp) => {
    setConsultandoEstadoId(comp.id_comprobante);
    try {
      const res = await api.post(`/facturacion/${comp.id_comprobante}/consultar-estado`);
      toast.success(res.data?.mensaje || 'Estado de SUNAT actualizado.');
      await cargarDatos();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo consultar el CDR en SUNAT.');
    } finally {
      setConsultandoEstadoId(null);
    }
  };

  // Handlers para Configuración SUNAT
  const handleProbarConexion = async () => {
    setProbandoConexion(true);
    try {
      const res = await api.post('/facturacion/probar-conexion', {
        modo_integracion: formConfig.modo_integracion,
        apisperu_url: formConfig.apisperu_url,
        apisperu_token: formConfig.apisperu_token,
        ruc_emisor: formConfig.ruc_emisor,
        razon_social: formConfig.razon_social,
        direccion_fiscal: formConfig.direccion_fiscal,
        ubigeo: formConfig.ubigeo,
        departamento: formConfig.departamento,
        provincia: formConfig.provincia,
        distrito: formConfig.distrito
      });
      if (res.data.exito) {
        toast.success(res.data.mensaje || '¡Conexión verificada con éxito!');
      } else {
        toast.error(res.data.mensaje || 'No se pudo verificar la conexión.');
      }
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'Error al conectar con el servicio de facturación electrónica.');
    } finally {
      setProbandoConexion(false);
    }
  };

  const handleGuardarConfig = async (e) => {
    e.preventDefault();
    setGuardandoConfig(true);
    try {
      const res = await api.put('/facturacion/configuracion', formConfig);
      toast.success(res.data.mensaje || '¡Configuración guardada correctamente!');
      if (res.data.configuracion) {
        setConfigSunat(res.data.configuracion);
      }
      setModalConfig(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo guardar la configuración.');
    } finally {
      setGuardandoConfig(false);
    }
  };

  // Comprobantes visibles considerando Modo Emergencia y permisos documentales del usuario
  const comprobantesVisibles = useMemo(() => {
    return comprobantes.filter((c) => {
      const tipo = String(c.tipo_comprobante || '');
      if ((tipo === '01' || tipo === '08') && !puedeVerFacturas) return false;
      if (tipo === '03' && !puedeVerBoletas) return false;
      if (tipo === '07' && !puedeVerNotasCredito) return false;
      if (modoEmergencia && (tipo === '07' || c.origen_facturacion === 'AUTOMATICA')) return false;
      return true;
    });
  }, [comprobantes, modoEmergencia, puedeVerFacturas, puedeVerBoletas, puedeVerNotasCredito]);

  const comprobantesVencidos = useMemo(
    () => comprobantesVisibles.filter(c => c.esta_vencida === true),
    [comprobantesVisibles]
  );

  const paginarLista = (lista, paginaActual, porPagina) => {
    const limite = Math.max(1, porPagina);
    const totalPaginas = Math.max(1, Math.ceil(lista.length / limite));
    const paginaSegura = Math.min(Math.max(1, paginaActual), totalPaginas);
    const inicio = (paginaSegura - 1) * limite;
    return {
      paginaSegura,
      totalPaginas,
      items: lista.slice(inicio, inicio + limite)
    };
  };

  // Filtros del historial (fecha Lima + origen manual/automático + tipo + búsqueda + paginación)
  const comprobantesPorFechaVisibles = useMemo(
    () =>
      comprobantesVisibles.filter((c) =>
        coincideConRangoFechaLima(c.fecha_emision_lima || extraerFechaLimaYmd(c.fecha_emision), filtroFechaComprobantes)
      ),
    [comprobantesVisibles, filtroFechaComprobantes]
  );

  const totalManualesFecha = useMemo(
    () => comprobantesPorFechaVisibles.filter((c) => c.origen_facturacion !== 'AUTOMATICA').length,
    [comprobantesPorFechaVisibles]
  );

  const totalAutomaticasFecha = useMemo(
    () => comprobantesPorFechaVisibles.filter((c) => c.origen_facturacion === 'AUTOMATICA').length,
    [comprobantesPorFechaVisibles]
  );

  const comprobantesBaseTabla = useMemo(() => {
    if (filtroOrigenComprobantes === 'MANUAL_PEDIDO') {
      return comprobantesPorFechaVisibles.filter((c) => c.origen_facturacion !== 'AUTOMATICA');
    }
    if (filtroOrigenComprobantes === 'AUTOMATICA') {
      return comprobantesPorFechaVisibles.filter((c) => c.origen_facturacion === 'AUTOMATICA');
    }
    return comprobantesPorFechaVisibles;
  }, [comprobantesPorFechaVisibles, filtroOrigenComprobantes]);

  const comprobantesActivosBase = useMemo(
    () => comprobantesBaseTabla.filter((c) => c.estado_sunat !== 'ANULADO'),
    [comprobantesBaseTabla]
  );
  const totalFacturasTabla = useMemo(
    () => comprobantesActivosBase.filter((c) => c.tipo_comprobante === '01').length,
    [comprobantesActivosBase]
  );
  const totalBoletasTabla = useMemo(
    () => comprobantesActivosBase.filter((c) => c.tipo_comprobante === '03').length,
    [comprobantesActivosBase]
  );
  const totalNotasTabla = useMemo(
    () => comprobantesActivosBase.filter((c) => c.tipo_comprobante === '07').length,
    [comprobantesActivosBase]
  );
  const totalVencidasTabla = useMemo(
    () => comprobantesActivosBase.filter((c) => c.esta_vencida === true).length,
    [comprobantesActivosBase]
  );
  const totalAnuladasTabla = useMemo(
    () => comprobantesBaseTabla.filter((c) => c.estado_sunat === 'ANULADO').length,
    [comprobantesBaseTabla]
  );

  const comprobantesFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return comprobantesBaseTabla.filter((c) => {
      if (filtroTipo === 'anuladas') {
        if (c.estado_sunat !== 'ANULADO') return false;
      } else if (filtroTipo === 'vencidas') {
        if (!c.esta_vencida || c.estado_sunat === 'ANULADO') return false;
      } else {
        if (c.estado_sunat === 'ANULADO') return false;
        if (filtroTipo !== 'todos' && c.tipo_comprobante !== filtroTipo) return false;
      }
      if (!q) return true;
      const serieCorr = `${c.serie}-${c.correlativo}`.toLowerCase();
      const serieCorrPadded = `${c.serie}-${String(c.correlativo).padStart(8, '0')}`.toLowerCase();
      const cliente = (c.nombre_cliente || '').toLowerCase();
      const doc = (c.documento_cliente || '').toLowerCase();
      return serieCorr.includes(q) || serieCorrPadded.includes(q) || cliente.includes(q) || doc.includes(q);
    });
  }, [comprobantesBaseTabla, filtroTipo, busqueda]);

  const { items: comprobantesPaginados, paginaSegura: paginaComprobantesSegura } = paginarLista(
    comprobantesFiltrados,
    paginaComprobantes,
    porPaginaComprobantes
  );

  const guiasFiltradas = useMemo(() => {
    const q = busquedaGre.trim().toLowerCase();
    return guiasRemision.filter((g) => {
      const fechaYmd = g.fecha_emision_lima || extraerFechaLimaYmd(g.fecha_emision || g.fecha_inicio_traslado_iso);
      if (!coincideConRangoFechaLima(fechaYmd, filtroFechaGre)) return false;
      if (!q) return true;
      const numGre = `${g.serie}-${g.correlativo}`.toLowerCase();
      const numGrePad = `${g.serie}-${String(g.correlativo).padStart(8, '0')}`.toLowerCase();
      const numFac = g.factura_serie ? `${g.factura_serie}-${String(g.factura_correlativo).padStart(8, '0')}`.toLowerCase() : '';
      const dest = (g.destinatario_razon_social || '').toLowerCase();
      const doc = (g.destinatario_num_doc || '').toLowerCase();
      const placa = (g.vehiculo_placa || '').toLowerCase();
      return numGre.includes(q) || numGrePad.includes(q) || numFac.includes(q) || dest.includes(q) || doc.includes(q) || placa.includes(q);
    });
  }, [guiasRemision, filtroFechaGre, busquedaGre]);

  const { items: guiasPaginadas, paginaSegura: paginaGreSegura } = paginarLista(
    guiasFiltradas,
    paginaGre,
    porPaginaGre
  );

  const notasFiltradas = useMemo(
    () =>
      notasPedido.filter((np) => {
        const fechaYmd = np.fecha_emision_lima || extraerFechaLimaYmd(np.fecha_emision || np.creado_en);
        return coincideConRangoFechaLima(fechaYmd, filtroFechaNotas);
      }),
    [notasPedido, filtroFechaNotas]
  );

  const { items: notasPaginadas, paginaSegura: paginaNotasSegura } = paginarLista(
    notasFiltradas,
    paginaNotas,
    porPaginaNotas
  );

  const cambiarEstadoPagoComprobante = async (comp, nuevoEstado) => {
    setProcesandoEstadoPagoId(comp.id_comprobante);
    try {
      const res = await api.patch(`/facturacion/${comp.id_comprobante}/estado-pago`, {
        estado_pago: nuevoEstado
      });
      toast.success(res.data?.mensaje || 'Estado de cobranza actualizado.');
      window.dispatchEvent(new Event('actualizar_alertas_layout'));
      await cargarDatos();
    } catch (error) {
      toast.error(error.response?.data?.mensaje || 'No se pudo actualizar el estado de pago.');
    } finally {
      setProcesandoEstadoPagoId(null);
    }
  };

  const exportarPedidosFacturablesExcel = () => {
    exportarTablaExcel({
      nombreArchivo: 'facturacion_pedidos_pendientes',
      nombreHoja: 'Pedidos por Facturar',
      filas: pedidosFacturables,
      columnas: [
        { header: 'Pedido', value: (p) => formatearEtiquetaPedido(p.id_pedido, p.fecha_limite_despacho || p.creado_en) },
        { header: 'Cliente', key: 'cliente' },
        { header: 'Documento Cliente', key: 'ruc_cliente' },
        { header: 'Sede', value: (p) => p.nombre_ubicacion || '' },
        { header: 'Estado Preparación', key: 'estado_pedido' },
        { header: 'Peso Balanza (kg)', value: (p) => Number(p.peso_total || 0) },
        { header: 'Monto Total (S/)', value: (p) => Number(p.monto_total || 0) }
      ]
    });
  };

  const exportarNotasPedidoExcel = () => {
    exportarTablaExcel({
      nombreArchivo: 'facturacion_notas_pedido',
      nombreHoja: 'Notas de Pedido',
      filas: notasFiltradas,
      columnas: [
        { header: 'Número Documento', value: (r) => r.numero_nota || r.numero_correlativo || `NotaPedido#${r.id_nota_pedido}` },
        { header: 'Cliente', key: 'cliente_nombre' },
        { header: 'Fecha Emisión', value: (r) => r.fecha_emision_lima || fechaHoraLocalTexto(r.fecha_emision || r.creado_en) },
        { header: 'Sede / Emisor', value: (r) => r.nombre_ubicacion || 'Sede Principal' },
        { header: 'Importe Total (S/)', value: (r) => Number(r.monto_total || 0) }
      ]
    });
  };

  const exportarGreExcel = () => {
    const serieGre = configSunat?.serie_gre_remitente || 'T001';
    exportarTablaExcel({
      nombreArchivo: 'facturacion_guias_remision',
      nombreHoja: `Guías ${serieGre}`,
      filas: guiasFiltradas,
      columnas: [
        { header: 'GRE N°', value: (g) => `${g.serie}-${String(g.correlativo).padStart(8, '0')}` },
        { header: 'Factura Asociada', value: (g) => (g.factura_serie ? `${g.factura_serie}-${String(g.factura_correlativo).padStart(8, '0')}` : '') },
        { header: 'Destinatario', key: 'destinatario_razon_social' },
        { header: 'Doc Destinatario', key: 'destinatario_num_doc' },
        { header: 'Fecha Emisión', value: (g) => g.fecha_emision_lima_texto || fechaHoraLocalTexto(g.fecha_emision) },
        { header: 'Fecha Traslado', key: 'fecha_inicio_traslado_iso' },
        { header: 'Punto Llegada', key: 'punto_llegada_direccion' },
        { header: 'Placa Vehículo', value: (g) => g.vehiculo_placa || '' },
        { header: 'Conductor', value: (g) => g.conductor_nombres || '' },
        { header: 'Peso Bruto', value: (g) => Number(g.peso_bruto_total || 0) }
      ]
    });
  };

  const exportarComprobantesExcel = () => {
    exportarTablaExcel({
      nombreArchivo: 'facturacion_comprobantes',
      nombreHoja: 'Comprobantes',
      filas: comprobantesFiltrados,
      columnas: [
        { header: 'Comprobante', value: (c) => `${c.serie}-${String(c.correlativo).padStart(8, '0')}` },
        { header: 'Tipo', value: (c) => nombreTipo(c.tipo_comprobante) },
        { header: 'Origen', value: (c) => (c.origen_facturacion === 'AUTOMATICA' ? 'Automática' : 'Manual / Pedido') },
        { header: 'Cliente', key: 'nombre_cliente' },
        { header: 'Documento Cliente', key: 'documento_cliente' },
        { header: 'Sede', key: 'nombre_ubicacion' },
        { header: 'Fecha Emisión (Lima)', value: (c) => c.fecha_emision_lima_texto || fechaHoraLocalTexto(c.fecha_emision) },
        { header: 'Forma de Pago', value: (c) => c.forma_pago || 'CONTADO' },
        { header: 'Días Crédito', value: (c) => Number(c.dias_credito || 0) },
        { header: 'Fecha Vencimiento Crédito', value: (c) => c.fecha_vencimiento_iso || '' },
        { header: 'Estado Cobranza', value: (c) => (c.forma_pago === 'CREDITO' ? (c.estado_pago || 'PENDIENTE') : 'PAGADO') },
        { header: 'Vencida', value: (c) => (c.esta_vencida ? `SÍ (${c.dias_vencido}d)` : 'No') },
        { header: 'Peso Total (kg)', value: (c) => Number(c.peso_total || 0) },
        { header: 'Importe Total (S/)', value: (c) => Number(c.monto_total || 0) },
        { header: 'Estado SUNAT', key: 'estado_sunat' },
        { header: 'Canal / Modo Emisión', value: (c) => obtenerInfoModoEmision(c.modo_emision).etiqueta },
        { header: 'Respuesta CDR SUNAT', value: (c) => c.mensaje_cdr || '' }
      ]
    });
  };

  const totalFacturas = comprobantesVisibles.filter(c => c.tipo_comprobante === '01' && c.estado_sunat !== 'ANULADO').length;
  const totalBoletas = comprobantesVisibles.filter(c => c.tipo_comprobante === '03' && c.estado_sunat !== 'ANULADO').length;
  const totalMonto = comprobantesVisibles
    .filter(c => c.estado_sunat === 'ACEPTADO' && c.tipo_comprobante !== '07')
    .reduce((acc, c) => acc + parseFloat(c.monto_total || 0), 0);

  // Múltiplos de 7 días por default (Req 6)
  const opcionesMultiplos7 = [7, 14, 21, 28, 35, 42, 49, 56, 63, 70];

  return (
    <div className="space-y-6">
      {/* CABECERA PRINCIPAL */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-start sm:items-center space-x-3">
          <div
            onClick={registrarClicSecreto}
            className="p-3 bg-indigo-100 text-indigo-600 rounded-xl shadow-xs shrink-0 cursor-pointer select-none transition-transform hover:scale-105 active:scale-95"
            title="Facturación Electrónica SUNAT"
          >
            <Receipt size={24} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                onClick={registrarClicSecreto}
                className="text-2xl font-bold text-blue-950 cursor-pointer select-none"
                title={puedeVerNotasPedido ? 'Facturación y Notas de Pedido' : 'Facturación y Comprobantes'}
              >
                {puedeVerNotasPedido ? 'Facturación y Notas de Pedido' : 'Facturación y Comprobantes'}
              </h1>
              {puedeVerEstadoSunat && (
                configSunat?.modo_integracion === 'APISPERU' ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-300 shadow-2xs">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span>APIsPERU Oficial (SUNAT Real) Activa</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300 shadow-2xs">
                    <CheckCircle2 size={13} className="text-amber-600" />
                    <span>Modo Prueba Sandbox Activo</span>
                  </span>
                )
              )}
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              Empresa Emisora: <strong className="text-slate-700">{configSunat?.razon_social || 'PROCESOS CARNICOS S.A.C.'}</strong> (RUC: <span className="font-mono font-bold">{configSunat?.ruc_emisor || '20608725394'}</span>){puedeVerEstadoSunat ? ' · SUNAT UBL 2.1' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={cargarDatos}
            disabled={cargando}
            className="p-2.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
            title="Actualizar lista"
          >
            <RefreshCw size={18} className={cargando ? 'animate-spin' : ''} />
          </button>

          {esAdminCentral && (
            <button
              type="button"
              onClick={() => setModalConfig(true)}
              className="flex items-center space-x-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-2 rounded-xl font-semibold text-xs border border-slate-200 transition-colors cursor-pointer"
            >
              <Settings size={15} />
              <span>Configuración Emisor</span>
            </button>
          )}

          {/* BOTÓN DE EMERGENCIA (Oculto cuando está en modo emergencia) */}
          {!modoEmergencia && puedeEditarFacturacion && (
            <button
              type="button"
              onClick={() => setModalConfirmarEmergencia(true)}
              className="flex items-center space-x-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3 py-2 rounded-xl font-bold text-xs transition-colors cursor-pointer shadow-2xs"
              title="Descargar respaldo y ocultar secciones sensibles"
            >
              <ShieldAlert size={15} className="text-rose-600" />
              <span>Modo Seguro</span>
            </button>
          )}

          {/* BOTÓN AL LADO DE EMITIR FACTURA: EMITIR NOTA DE PEDIDO (Req 16 - Oculto en modo emergencia) */}
          {!modoEmergencia && puedeEditarFacturacion && (
            <button
              onClick={abrirModalNotaPedido}
              className="flex items-center space-x-2 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2.5 rounded-xl font-semibold text-sm shadow-sm transition-colors cursor-pointer"
            >
              <FileText size={17} />
              <span>Emitir Nota de Pedido</span>
            </button>
          )}

          {puedeEditarFacturacion && (
            <button
              onClick={() => {
                if (tieneAccesoPedidos && pedidosFacturables.length > 0) {
                  abrirModalEmitirConPedido();
                } else if (tieneAccesoManual) {
                  abrirModalManual();
                } else {
                  abrirModalEmitirConPedido();
                }
              }}
              className="flex items-center space-x-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-xl font-semibold text-sm shadow-sm transition-colors cursor-pointer"
            >
              <Plus size={17} />
              <span>Emitir Factura o Boleta</span>
            </button>
          )}
        </div>
      </div>

      {/* TARJETAS DE RESUMEN */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${!puedeVerNotasPedido ? 'lg:grid-cols-3' : 'lg:grid-cols-4'} gap-4`}>
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Facturas (F001)</span>
            <FileText size={18} className="text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-blue-950 mt-2">{totalFacturas}</div>
          <span className="text-xs text-slate-500 font-medium">Empresas con RUC</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Boletas (B001)</span>
            <Receipt size={18} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-blue-950 mt-2">{totalBoletas}</div>
          <span className="text-xs text-slate-500 font-medium">Personas Naturales y Mostrador</span>
        </div>

        {puedeVerNotasPedido && (
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Notas de Pedido</span>
              <Tag size={18} className="text-amber-600" />
            </div>
            <div className="text-2xl font-black text-blue-950 mt-2">{notasPedido.length}</div>
            <span className="text-xs text-slate-500 font-medium">Documentos Internos Imprimibles</span>
          </div>
        )}

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Facturado</span>
            <DollarSign size={18} className="text-amber-500" />
          </div>
          <div className="text-2xl font-black text-blue-950 mt-2">
            S/ {totalMonto.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <span className="text-xs text-emerald-600 font-bold">
            {puedeVerEstadoSunat ? 'Aceptado SUNAT' : 'Comprobantes emitidos'}
          </span>
        </div>
      </div>

      {/* MONITOR EN VIVO DE DISPONIBILIDAD DE SUNAT */}
      {puedeVerEstadoSunat && (
      <div
        className={`rounded-2xl border p-3.5 px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
          estadoSunat?.estado === 'CAIDO'
            ? 'bg-rose-50 border-rose-300 text-rose-950'
            : estadoSunat?.estado === 'INESTABLE'
            ? 'bg-amber-50 border-amber-300 text-amber-950'
            : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
        }`}
      >
        <div className="flex items-center gap-2.5">
          {estadoSunat?.estado === 'CAIDO' ? (
            <WifiOff size={17} className="text-rose-600 shrink-0" />
          ) : estadoSunat?.estado === 'INESTABLE' ? (
            <AlertTriangle size={17} className="text-amber-600 shrink-0" />
          ) : (
            <Wifi size={17} className="text-emerald-600 shrink-0" />
          )}
          <div>
            <span className="font-extrabold">
              Estado SUNAT:{' '}
              {estadoSunat?.estado === 'CAIDO'
                ? 'Posible caída / sin respuesta'
                : estadoSunat?.estado === 'INESTABLE'
                ? 'Lenta / Inestable'
                : estadoSunat?.estado === 'ONLINE'
                ? `En línea (${estadoSunat.latencia_ms} ms)`
                : 'Verificando...'}
            </span>
            {estadoSunat?.mensaje && (
              <span className="ml-2 text-[11px] opacity-85">{estadoSunat.mensaje}</span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => verificarEstadoSunat(true)}
          disabled={verificandoSunat}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 font-bold text-xs cursor-pointer disabled:opacity-50 self-start sm:self-auto shrink-0"
        >
          <RefreshCw size={13} className={verificandoSunat ? 'animate-spin' : ''} />
          <span>{verificandoSunat ? 'Revisando...' : 'Revisar SUNAT ahora'}</span>
        </button>
      </div>
      )}

      {/* AVISO DE FACTURAS A CRÉDITO CON PLAZO DE PAGO VENCIDO */}
      {comprobantesVencidos.length > 0 && (
        <div className="bg-rose-50 border border-rose-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 rounded-xl bg-rose-600 text-white shrink-0">
              <AlertCircle size={18} />
            </div>
            <div>
              <p className="text-sm font-extrabold text-rose-950">
                Tienes {comprobantesVencidos.length} comprobante{comprobantesVencidos.length === 1 ? '' : 's'} a crédito con plazo de pago vencido
              </p>
              <p className="text-xs text-rose-800">
                Revisa la pestaña Comprobantes Emitidos para gestionar el cobro o marcarlos como Pagados.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setTabActiva('historial');
              setFiltroOrigenComprobantes('TODOS');
              setFiltroFechaComprobantes(calcularRangoPresetLima('TODO'));
              setFiltroTipo('vencidas');
              setPaginaComprobantes(1);
            }}
            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer shrink-0 self-start sm:self-auto"
          >
            Ver vencidas ({comprobantesVencidos.length})
          </button>
        </div>
      )}

      {/* AVISO DE VISTA RESTRINGIDA PARA USUARIO CLIENTE */}
      {esSoloCliente && (() => {
        const filtros = Array.isArray(usuario?.facturacion_filtros_clientes) && usuario.facturacion_filtros_clientes.length > 0
          ? usuario.facturacion_filtros_clientes
          : (usuario?.facturacion_filtro_razon_social || usuario?.facturacion_filtro_ruc)
            ? [{ razon_social: usuario.facturacion_filtro_razon_social, ruc: usuario.facturacion_filtro_ruc }]
            : [];
        const resumen = filtros.length > 0
          ? filtros.map((f) => [f.razon_social, f.ruc].filter(Boolean).join(' · ')).join(', ')
          : 'tu empresa (sin RUC/Razón Social configurados aún)';
        return (
          <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3.5 flex items-center gap-3 text-xs text-indigo-950 shadow-xs">
            <ShieldCheck size={18} className="text-indigo-600 shrink-0" />
            <span>
              <strong>Vista exclusiva de cliente:</strong> estás viendo únicamente los comprobantes y documentos correspondientes a{' '}
              <strong>{resumen}</strong>.
            </span>
          </div>
        );
      })()}

      {/* SELECTOR DE PESTAÑAS (SECCIONES FACTURACIÓN SEGÚN ASIGNACIÓN - Req 18 & 13) */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        {tieneAccesoPedidos && (
          <button
            type="button"
            onClick={() => setTabActiva('pedidos')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 cursor-pointer ${
              tabActiva === 'pedidos'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Layers size={14} />
            <span>Facturación por Pedidos ({pedidosFacturables.length})</span>
          </button>
        )}

        {tieneAccesoManual && (
          <button
            type="button"
            onClick={() => setTabActiva('manual')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 cursor-pointer ${
              tabActiva === 'manual'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Plus size={14} />
            <span>Facturación Manual / Mostrador</span>
          </button>
        )}

        {puedeVerNotasPedido && (
          <button
            type="button"
            onClick={() => setTabActiva('notas')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 cursor-pointer ${
              tabActiva === 'notas'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FileText size={14} />
            <span>Notas de Pedido ({notasPedido.length})</span>
          </button>
        )}

        {mostrarTabHistorial && (
          <button
            type="button"
            onClick={() => setTabActiva('historial')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 cursor-pointer ${
              tabActiva === 'historial'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Receipt size={14} />
            <span>Comprobantes Emitidos ({comprobantesVisibles.length})</span>
          </button>
        )}

        {mostrarTabGuias && (
          <button
            type="button"
            onClick={() => setTabActiva('gre')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 cursor-pointer ${
              tabActiva === 'gre'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Truck size={14} />
            <span>Guías de Remisión {configSunat?.serie_gre_remitente || 'T001'} ({guiasRemision.length})</span>
          </button>
        )}

        {mostrarTabBoletasAuto && (
          <button
            type="button"
            onClick={() => setTabActiva('boletas_auto')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 cursor-pointer ${
              tabActiva === 'boletas_auto'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Bot size={14} />
            <span>Boletas Automáticas</span>
          </button>
        )}
      </div>

      {/* PESTAÑA 1: FACTURACIÓN POR PEDIDOS */}
      {tabActiva === 'pedidos' && tieneAccesoPedidos && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
            <div>
              <h3 className="text-base font-bold text-blue-950">Pedidos Pendientes de Facturación</h3>
              <p className="text-xs text-slate-500">
                Selecciona un pedido para emitir su factura o boleta electrónica SUNAT.
              </p>
            </div>
            <BotonExportarExcel
              onClick={exportarPedidosFacturablesExcel}
              label="Exportar Excel (Pedidos)"
              cantidad={pedidosFacturables.length}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                  <th className="p-4 font-semibold">Identificador Pedido</th>
                  <th className="p-4 font-semibold">Cliente</th>
                  <th className="p-4 font-semibold text-center">Estado Preparación</th>
                  <th className="p-4 font-semibold text-center">Peso en Balanza</th>
                  <th className="p-4 font-semibold text-right">Monto Total</th>
                  <th className="p-4 font-semibold text-center">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {pedidosFacturables.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="p-8 text-center text-slate-400 text-xs">
                      No hay pedidos pendientes de facturar en este momento.
                    </td>
                  </tr>
                ) : (
                  pedidosFacturables.map(p => {
                    const etiquetaFormateada = formatearEtiquetaPedido(p.id_pedido, p.fecha_limite_despacho || p.creado_en);
                    const estaListo = p.estado_pedido === 'LISTO_DESPACHO';

                    return (
                      <tr key={p.id_pedido} className="hover:bg-slate-50 transition-colors">
                        <td className="p-4 font-mono font-bold text-slate-900 text-xs">
                          {etiquetaFormateada}
                        </td>
                        <td className="p-4">
                          <div className="font-semibold text-slate-900">{p.cliente}</div>
                          <div className="text-[11px] text-slate-500 font-mono">Doc: {p.ruc_cliente || '-'}</div>
                        </td>
                        <td className="p-4 text-center">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                            estaListo
                              ? 'bg-amber-300 text-amber-950 border-amber-500'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}>
                            {estaListo ? 'Listo para Despacho' : 'En Preparación'}
                          </span>
                        </td>
                        <td className="p-4 text-center">
                          {p.peso_total ? (
                            <span className="font-bold text-amber-900 font-mono text-xs bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                              ⚖️ {Number(p.peso_total).toFixed(2)} kg
                            </span>
                          ) : (
                            <span className="text-slate-400 text-xs italic">Por ingresar</span>
                          )}
                        </td>
                        <td className="p-4 text-right font-mono font-bold text-slate-900">
                          S/ {parseFloat(p.monto_total || 0).toFixed(2)}
                        </td>
                        <td className="p-4 text-center">
                          <button
                            type="button"
                            onClick={() => abrirModalEmitirConPedido(p)}
                            className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer inline-flex items-center gap-1"
                          >
                            <span>Facturar</span>
                            <ChevronRight size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PESTAÑA 2: FACTURACIÓN MANUAL / VENTA RÁPIDA DE MOSTRADOR */}
      {tabActiva === 'manual' && tieneAccesoManual && (
        <div className="space-y-4">
          {/* Barra superior con selector de modo */}
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Modo de Venta:</span>
              <div className="inline-flex p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSubmodoManual('CAFETERIA')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    submodoManual === 'CAFETERIA'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Zap size={14} className="text-amber-500" />
                  <span>⚡ Venta Rápida de Mostrador / Cafetería</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubmodoManual('DETALLADO')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    submodoManual === 'DETALLADO'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText size={14} className="text-indigo-600" />
                  <span>🏢 Venta Detallada a Cliente (RUC / DNI)</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-600 shrink-0">📍 Descontar Stock de:</label>
              <select
                value={manualUbicacionId}
                onChange={(e) => setManualUbicacionId(e.target.value)}
                className="bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800"
              >
                {ubicaciones.map(u => (
                  <option key={u.id_ubicacion} value={u.id_ubicacion}>{u.nombre}</option>
                ))}
              </select>
            </div>
          </div>

          {submodoManual === 'CAFETERIA' ? (
            /* INTERFAZ RÁPIDA DE MOSTRADOR / CAFETERÍA */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* COLUMNA IZQUIERDA: CATÁLOGO DE PRODUCTOS (7 COLS) */}
              <div className="lg:col-span-7 bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-blue-950 flex items-center gap-2">
                      <ShoppingBag size={18} className="text-indigo-600" />
                      <span>Catálogo de Productos Disponibles</span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      Toca cualquier producto para sumarlo a la boleta con un solo clic.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    <div className="relative flex-1 sm:w-52">
                      <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
                      <input
                        type="text"
                        value={busquedaProdPos}
                        onChange={(e) => setBusquedaProdPos(e.target.value)}
                        placeholder="Buscar producto o código..."
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs font-medium focus:bg-white focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setPosVarioAbierto((v) => !v)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                        posVarioAbierto
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                      }`}
                    >
                      <PenLine size={13} />
                      <span>Producto vario</span>
                    </button>
                  </div>
                </div>

                {posVarioAbierto && (
                  <form onSubmit={agregarProductoVarioAlPos} className="p-3 bg-indigo-50/60 border border-indigo-200 rounded-xl space-y-2 text-xs">
                    <div className="font-bold text-indigo-950 flex items-center justify-between gap-2">
                      <span>Agregar producto vario (no registrado en inventario)</span>
                      <button
                        type="button"
                        onClick={() => setPosVarioAbierto(false)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        required
                        placeholder="Nombre del producto a vender *"
                        value={posVarioForm.descripcion}
                        onChange={(e) => setPosVarioForm((prev) => ({ ...prev, descripcion: e.target.value }))}
                        className="sm:col-span-5 p-2 bg-white border border-indigo-200 rounded-lg text-xs font-semibold"
                      />
                      <select
                        value={posVarioForm.codigo_unidad_sunat}
                        onChange={(e) => setPosVarioForm((prev) => ({ ...prev, codigo_unidad_sunat: e.target.value }))}
                        className="sm:col-span-2 p-2 bg-white border border-indigo-200 rounded-lg text-xs font-bold"
                      >
                        <option value="NIU">und (NIU)</option>
                        <option value="KGM">kg (KGM)</option>
                        <option value="BG">bolsa (BG)</option>
                        <option value="BX">caja (BX)</option>
                        <option value="ZZ">serv (ZZ)</option>
                      </select>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        placeholder="Cant."
                        value={posVarioForm.cantidad}
                        onChange={(e) => setPosVarioForm((prev) => ({ ...prev, cantidad: e.target.value }))}
                        className="sm:col-span-2 p-2 bg-white border border-indigo-200 rounded-lg text-xs font-mono font-bold text-center"
                      />
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        placeholder="Precio S/"
                        value={posVarioForm.precio_unitario}
                        onChange={(e) => setPosVarioForm((prev) => ({ ...prev, precio_unitario: e.target.value }))}
                        className="sm:col-span-2 p-2 bg-white border border-indigo-200 rounded-lg text-xs font-mono font-bold text-right"
                      />
                      <button
                        type="submit"
                        className="sm:col-span-1 p-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold cursor-pointer flex items-center justify-center"
                        title="Agregar al cobro"
                      >
                        <Plus size={15} />
                      </button>
                    </div>
                  </form>
                )}

                {/* Filtros de Categoría / Tipo de Producto */}
                {categoriasDisponibles.length > 2 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1.5 text-xs">
                    {categoriasDisponibles.map(cat => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoriaPos(cat)}
                        className={`px-3.5 py-2 rounded-xl font-bold text-xs shrink-0 transition-colors cursor-pointer ${
                          categoriaPos === cat
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}

                {/* Grilla de productos rápidos */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[520px] overflow-y-auto pr-1">
                  {productosPosFiltrados.length === 0 ? (
                    <div className="col-span-full py-12 text-center text-slate-400 text-xs">
                      No se encontraron productos en esta categoría.
                    </div>
                  ) : (
                    productosPosFiltrados.map(prod => {
                      const yaEnCarrito = carritoPos.find(it => it.id_producto === prod.id_producto);
                      return (
                        <button
                          key={prod.id_producto}
                          type="button"
                          onClick={() => agregarProductoAlPos(prod)}
                          className={`p-3.5 min-h-[98px] rounded-xl border text-left transition-all relative flex flex-col justify-between hover:shadow-md cursor-pointer select-none ${
                            yaEnCarrito
                              ? 'border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-500/20'
                              : 'border-slate-200 bg-white hover:border-indigo-300'
                          }`}
                        >
                          {yaEnCarrito && (
                            <span className="absolute top-2 right-2 bg-indigo-600 text-white font-extrabold text-[10px] w-5 h-5 rounded-full flex items-center justify-center">
                              {yaEnCarrito.cantidad}
                            </span>
                          )}
                          <div>
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
                              {prod.tipo_producto || prod.categoria || 'Producto'}
                            </span>
                            <span className="font-bold text-slate-900 text-xs line-clamp-2 mt-0.5 leading-snug">
                              {prod.nombre}
                            </span>
                          </div>
                          <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                            <span className="text-xs font-mono font-black text-indigo-700">
                              S/ {parseFloat(prod.precio_venta || 0).toFixed(2)}
                            </span>
                            <span className="text-[10px] text-slate-400 font-semibold">
                              + Agregar
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* COLUMNA DERECHA: ORDEN DE VENTA / COBRO DE CAJA (5 COLS) */}
              <div className="lg:col-span-5 bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
                <div className="pb-3 border-b border-slate-100 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-blue-950 flex items-center gap-1.5">
                      <Receipt size={17} className="text-emerald-600" />
                      <span>Boleta de Venta Rápida (B001)</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Cliente: <strong className="text-slate-800">CLIENTES VARIOS / CONSUMIDOR FINAL</strong> (DNI: <span className="font-mono">00000000</span>)
                    </p>
                  </div>
                  {carritoPos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCarritoPos([])}
                      className="text-[11px] text-rose-600 hover:underline font-bold cursor-pointer"
                    >
                      Vaciar
                    </button>
                  )}
                </div>

                {/* Lista de ítems en carrito */}
                <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                  {carritoPos.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 text-xs space-y-2">
                      <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
                        <ShoppingBag size={20} />
                      </div>
                      <p className="font-medium">El pedido está vacío.</p>
                      <p className="text-[11px] text-slate-400">Haz clic en los productos para agregarlos al cobro.</p>
                    </div>
                  ) : (
                    carritoPos.map((it, idx) => (
                      <div key={idx} className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-800 truncate leading-tight">{it.descripcion}</p>
                          <p className="text-[10px] text-slate-500 font-mono">
                            S/ {it.precio_unitario.toFixed(2)} c/u
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => modificarCantidadPos(idx, -1)}
                            className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 active:bg-slate-200 flex items-center justify-center cursor-pointer font-bold"
                            aria-label="Restar cantidad"
                          >
                            <Minus size={14} />
                          </button>
                          <span className="w-7 text-center font-bold font-mono text-sm">{it.cantidad}</span>
                          <button
                            type="button"
                            onClick={() => modificarCantidadPos(idx, 1)}
                            className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 active:bg-slate-200 flex items-center justify-center cursor-pointer font-bold"
                            aria-label="Sumar cantidad"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                        <div className="text-right shrink-0 min-w-[60px]">
                          <span className="font-mono font-bold text-slate-900 block">
                            S/ {it.subtotal.toFixed(2)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => eliminarItemPos(idx)}
                          className="text-slate-400 hover:text-rose-600 p-2 rounded-lg hover:bg-rose-50 cursor-pointer shrink-0"
                          title="Eliminar"
                          aria-label="Eliminar producto"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Métodos de Pago Rápido */}
                <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
                  <span className="block font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                    Método de Pago
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setMetodoPagoPos('EFECTIVO')}
                      className={`py-3 px-2 rounded-xl border text-center font-bold text-xs transition-all cursor-pointer flex flex-col items-center gap-1.5 ${
                        metodoPagoPos === 'EFECTIVO'
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-500/20'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Banknote size={17} />
                      <span>Efectivo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetodoPagoPos('YAPE')}
                      className={`py-3 px-2 rounded-xl border text-center font-bold text-xs transition-all cursor-pointer flex flex-col items-center gap-1.5 ${
                        metodoPagoPos === 'YAPE'
                          ? 'border-purple-600 bg-purple-50 text-purple-900 ring-2 ring-purple-500/20'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Zap size={17} />
                      <span>Yape / Plin</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetodoPagoPos('TARJETA')}
                      className={`py-3 px-2 rounded-xl border text-center font-bold text-xs transition-all cursor-pointer flex flex-col items-center gap-1.5 ${
                        metodoPagoPos === 'TARJETA'
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <CreditCard size={17} />
                      <span>Tarjeta</span>
                    </button>
                  </div>

                  {/* Cálculo de vuelto si paga en efectivo */}
                  {metodoPagoPos === 'EFECTIVO' && totalPosCalculado > 0 && (
                    <div className="p-3 bg-emerald-50/60 rounded-xl border border-emerald-100 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-emerald-900">Paga con billete:</span>
                        <div className="flex flex-wrap gap-1.5">
                          {[10, 20, 50, 100].map(billete => (
                            <button
                              key={billete}
                              type="button"
                              onClick={() => setMontoEntregadoPos(String(billete))}
                              className="px-2.5 py-1.5 bg-white border border-emerald-200 hover:bg-emerald-100 rounded-lg text-xs font-bold text-emerald-800 cursor-pointer"
                            >
                              S/ {billete}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setMontoEntregadoPos(String(totalPosCalculado))}
                            className="px-2.5 py-1.5 bg-white border border-emerald-200 hover:bg-emerald-100 rounded-lg text-xs font-bold text-emerald-800 cursor-pointer"
                          >
                            Exacto
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 items-center">
                        <div>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={montoEntregadoPos}
                            onChange={(e) => setMontoEntregadoPos(e.target.value)}
                            placeholder="Monto entregado S/"
                            className="w-full p-2 bg-white border border-emerald-300 rounded-lg text-xs font-mono font-bold text-slate-900"
                          />
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-emerald-800 block">Vuelto a entregar:</span>
                          <span className="text-sm font-mono font-black text-emerald-900">
                            S/ {vueltoPosCalculado.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Resumen de totales */}
                <div className="bg-slate-900 text-white p-4 rounded-xl space-y-1 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Op. Gravada:</span>
                    <span className="font-mono">S/ {(totalPosCalculado / 1.18).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>I.G.V. (18% SUNAT):</span>
                    <span className="font-mono">S/ {(totalPosCalculado - (totalPosCalculado / 1.18)).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-700 text-base font-black">
                    <span>TOTAL A PAGAR:</span>
                    <span className="text-emerald-400 font-mono">
                      S/ {totalPosCalculado.toFixed(2)}
                    </span>
                  </div>
                </div>

                <SelectorDecreceStock
                  value={manualPosDecreceStock}
                  onChange={setManualPosDecreceStock}
                  compact
                />

                {/* Botón de cobro rápido */}
                <button
                  type="button"
                  onClick={handleCobrarPos}
                  disabled={cobrandoPos || carritoPos.length === 0}
                  className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-black text-sm shadow-md transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  {cobrandoPos ? <Loader2 size={16} className="animate-spin" /> : <Zap size={16} />}
                  <span>{cobrandoPos ? 'Emitiendo Boleta SUNAT...' : `⚡ Cobrar e Imprimir Boleta (S/ ${totalPosCalculado.toFixed(2)})`}</span>
                </button>
              </div>
            </div>
          ) : (
            /* MODO DETALLADO A CLIENTE ESPECÍFICO (RUC O DNI) */
            <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-blue-950">Facturación Detallada por Cliente</h3>
                  <p className="text-xs text-slate-500">
                    Para clientes corporativos con RUC (Factura), RUC directo sin agregar a tu base de clientes, o Boletas con DNI.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => abrirModalManual('DIRECTO')}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Search size={14} />
                    <span>Facturar con RUC Directo (Sin Registrar)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => abrirModalManual('REGISTRADO')}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Plus size={15} />
                    <span>Abrir Formulario Completo</span>
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-600">
                Elige un cliente guardado, ingresa directamente un RUC ocasional sin añadirlo a Clientes y decide si deseas emitir Guía de Remisión (GRE) o solo la Factura.
              </p>
            </div>
          )}
        </div>
      )}

      {/* PESTAÑA 3: NOTAS DE PEDIDO (Req 13, 16 - Solo si no está en Modo Emergencia y tiene permiso) */}
      {tabActiva === 'notas' && puedeVerNotasPedido && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
            <div>
              <h3 className="text-base font-bold text-blue-950">Notas de Pedido Registradas</h3>
              <p className="text-xs text-slate-500">
                Documentos comerciales internos con formato oficial de Proceso Cárnicos para impresión rápida.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <BotonExportarExcel
                onClick={exportarNotasPedidoExcel}
                label="Exportar Excel (Notas)"
                cantidad={notasFiltradas.length}
              />
              {puedeEditarFacturacion && (
                <button
                  type="button"
                  onClick={abrirModalNotaPedido}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Plus size={15} />
                  <span>+ Emitir Nota de Pedido</span>
                </button>
              )}
            </div>
          </div>

          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/30">
            <FiltroFechasBarra
              filtro={filtroFechaNotas}
              onChange={(nuevo) => {
                setFiltroFechaNotas(nuevo);
                setPaginaNotas(1);
              }}
              compact
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                  <th className="p-4 font-semibold">Número Documento</th>
                  <th className="p-4 font-semibold">Cliente</th>
                  <th className="p-4 font-semibold">Fecha de Venta</th>
                  <th className="p-4 font-semibold">Sede / Emisor</th>
                  <th className="p-4 font-semibold text-right">Importe Total</th>
                  <th className="p-4 font-semibold text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {notasFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="p-8 text-center text-slate-400 text-xs">
                      {notasPedido.length === 0
                        ? 'No hay notas de pedido registradas todavía. Puedes crear una con el botón de arriba.'
                        : 'No hay notas de pedido para el filtro de fechas seleccionado.'}
                    </td>
                  </tr>
                ) : (
                  notasPaginadas.map(np => (
                    <tr key={np.id_nota_pedido} className="hover:bg-slate-50 transition-colors">
                      <td className="p-4 font-mono font-bold text-slate-900 text-xs">
                        {np.numero_nota || np.numero_correlativo || `NotaPedido#${np.id_nota_pedido}`}
                      </td>
                      <td className="p-4 font-semibold text-slate-900">
                        {np.cliente_nombre}
                      </td>
                      <td className="p-4 text-slate-600 text-xs">
                        {formatearFechaTextoEspanol(
                          np.fecha_emision_lima ? new Date(`${np.fecha_emision_lima}T12:00:00`) : (np.fecha_emision || np.creado_en)
                        )}
                      </td>
                      <td className="p-4 text-slate-600 text-xs">
                        {np.nombre_ubicacion || 'Sede Principal'}
                      </td>
                      <td className="p-4 text-right font-mono font-bold text-slate-900">
                        S/ {parseFloat(np.monto_total || 0).toFixed(2)}
                      </td>
                      <td className="p-4 text-center">
                        <button
                          type="button"
                          onClick={() => abrirDetalleNota(np)}
                          className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Eye size={13} />
                          <span>Ver / Imprimir</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginacionLista
            paginaActual={paginaNotasSegura}
            totalRegistros={notasFiltradas.length}
            porPagina={porPaginaNotas}
            onCambiarPagina={setPaginaNotas}
            onCambiarPorPagina={(n) => {
              setPorPaginaNotas(n);
              setPaginaNotas(1);
            }}
            etiquetaItem="notas de pedido"
          />
        </div>
      )}

      {/* PESTAÑA: GUÍAS DE REMISIÓN ELECTRÓNICAS */}
      {tabActiva === 'gre' && mostrarTabGuias && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-sky-50/40">
            <div>
              <h3 className="text-base font-bold text-blue-950">
                Guías de Remisión Electrónica (Serie {configSunat?.serie_gre_remitente || 'T001'})
              </h3>
              <p className="text-xs text-slate-500">
                Emitidas junto a Facturas (01) o de forma independiente • Envío integrado a SUNAT ({configSunat?.modo_integracion === 'APISPERU' ? 'APIsPERU' : configSunat?.modo_integracion === 'NUBEFACT_REAL' ? 'NubeFact' : 'Modo Demo'})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {puedeEditarFacturacion && (
                <button
                  type="button"
                  onClick={() => setModalGreSuelta(true)}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Nueva GRE (Sin Factura)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setModalZipAbierto(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                title="Descargar PDF, XML y CDR de todo el mes en un archivo ZIP"
              >
                <Archive size={14} />
                <span>Descargar mes (.zip)</span>
              </button>
              <BotonExportarExcel
                onClick={exportarGreExcel}
                label="Exportar Excel (Guías)"
                cantidad={guiasFiltradas.length}
              />
            </div>
          </div>

          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <FiltroFechasBarra
              filtro={filtroFechaGre}
              onChange={(nuevo) => {
                setFiltroFechaGre(nuevo);
                setPaginaGre(1);
              }}
              compact
            />
            <div className="relative w-full lg:w-64 shrink-0">
              <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={busquedaGre}
                onChange={(e) => {
                  setBusquedaGre(e.target.value);
                  setPaginaGre(1);
                }}
                placeholder="Buscar GRE, factura, cliente o placa..."
                className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-1.5 text-xs font-medium focus:ring-2 focus:ring-sky-500 focus:outline-hidden"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  <th className="p-4">GRE N°</th>
                  <th className="p-4">Factura Asociada</th>
                  <th className="p-4">Destinatario</th>
                  <th className="p-4">Traslado / Emisión</th>
                  <th className="p-4">Vehículo / Conductor</th>
                  <th className="p-4 text-right">Peso Total</th>
                  <th className="p-4 text-center">Estado SUNAT</th>
                  <th className="p-4 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {guiasFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="p-10 text-center text-slate-400">
                      {guiasRemision.length === 0
                        ? 'Aún no se han emitido Guías de Remisión. Se generan automáticamente al emitir una Factura (01).'
                        : 'No hay Guías de Remisión para los filtros seleccionados.'}
                    </td>
                  </tr>
                ) : (
                  guiasPaginadas.map((g) => (
                    <tr key={g.id_gre} className="hover:bg-slate-50">
                      <td className="p-4 font-mono font-bold text-sky-800">
                        {g.serie}-{String(g.correlativo).padStart(8, '0')}
                      </td>
                      <td className="p-4 font-mono text-slate-700">
                        {g.factura_serie ? `${g.factura_serie}-${String(g.factura_correlativo).padStart(8, '0')}` : '-'}
                      </td>
                      <td className="p-4">
                        <div className="font-bold text-slate-900">{g.destinatario_razon_social}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{g.destinatario_num_doc}</div>
                      </td>
                      <td className="p-4 text-slate-600">
                        <div>Inicio: <span className="font-mono font-bold">{g.fecha_inicio_traslado_iso}</span></div>
                        {g.fecha_emision_lima_texto && (
                          <div className="text-[11px] text-slate-400">Emitida: {g.fecha_emision_lima_texto}</div>
                        )}
                        <div className="text-[11px] truncate max-w-xs">{g.punto_llegada_direccion}</div>
                      </td>
                      <td className="p-4 text-slate-600">
                        <div className="font-mono font-bold">{g.vehiculo_placa || '-'}</div>
                        <div className="text-[11px] truncate max-w-[180px]">{g.conductor_nombres || '-'}</div>
                      </td>
                      <td className="p-4 text-right font-mono font-bold text-slate-900">
                        {Number(g.peso_bruto_total || 0).toFixed(2)} {g.unidad_peso_bruto || 'KGM'}
                      </td>
                      <td className="p-4 text-center">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          g.estado_sunat === 'ACEPTADO'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : g.estado_sunat === 'OBSERVADO'
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}>
                          {g.estado_sunat || 'ACEPTADO'}
                        </span>
                      </td>
                      <td className="p-4 text-center">
                        <div className="inline-flex items-center gap-1 flex-wrap justify-center">
                          <button
                            type="button"
                            onClick={() => {
                              setGuiaPreview(g);
                              registrarAuditoriaDescarga({ accion: 'VER_GRE', id_registro: g.id_gre });
                            }}
                            className="px-2 py-1 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                            title="Ver vista previa de la Guía de Remisión"
                          >
                            <Eye size={12} />
                            <span>Ver</span>
                          </button>
                          <button
                            type="button"
                            disabled={descargandoFilaKey === `gre-pdf-${g.id_gre}`}
                            onClick={() => handleDescargarPdfGreFila(g)}
                            className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                            title="Descargar PDF de la Guía de Remisión"
                          >
                            {descargandoFilaKey === `gre-pdf-${g.id_gre}` ? <Loader2 size={11} className="animate-spin" /> : <FileDown size={11} />}
                            <span>PDF</span>
                          </button>
                          {(g.enlace_xml || g.xml_firmado) && (
                            <button
                              type="button"
                              onClick={() =>
                                descargarArchivoSunat(
                                  g.enlace_xml || `/api/facturacion/gre/${g.id_gre}/xml`,
                                  `${g.serie}-${String(g.correlativo).padStart(8, '0')}.xml`
                                ).catch(() => toast.error('No se pudo descargar el XML de la GRE.'))
                              }
                              className="px-2 py-1 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                              title="Descargar XML de la GRE"
                            >
                              <Download size={11} />
                              <span>XML</span>
                            </button>
                          )}
                          {(g.enlace_cdr || g.cdr_xml || g.cdr_zip_base64) && (
                            <button
                              type="button"
                              onClick={() =>
                                descargarArchivoSunat(
                                  g.enlace_cdr || `/api/facturacion/gre/${g.id_gre}/cdr`,
                                  `R-${g.serie}-${String(g.correlativo).padStart(8, '0')}.xml`
                                ).catch(() => toast.error('No se pudo descargar el CDR de la GRE.'))
                              }
                              className="px-2 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                              title="Descargar constancia CDR de la GRE"
                            >
                              <Download size={11} />
                              <span>CDR</span>
                            </button>
                          )}
                          {puedeEditarFacturacion && puedeVerEstadoSunat && (g.modo_emision === 'APISPERU' || g.modo_emision === 'NUBEFACT_REAL') && g.estado_sunat === 'PENDIENTE_ENVIO' && (
                            <button
                              type="button"
                              onClick={() => handleConsultarGreSunat(g)}
                              disabled={procesandoGreId === g.id_gre}
                              className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                            >
                              <RefreshCw size={11} className={procesandoGreId === g.id_gre ? 'animate-spin' : ''} />
                              <span>Consultar</span>
                            </button>
                          )}
                          {puedeEditarFacturacion && puedeVerEstadoSunat && (g.modo_emision === 'APISPERU' || g.modo_emision === 'NUBEFACT_REAL') && g.estado_sunat === 'OBSERVADO' && (
                            <button
                              type="button"
                              onClick={() => handleReenviarGreSunat(g)}
                              disabled={procesandoGreId === g.id_gre}
                              className="px-2 py-1 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                            >
                              <RefreshCw size={11} className={procesandoGreId === g.id_gre ? 'animate-spin' : ''} />
                              <span>Reenviar</span>
                            </button>
                          )}
                          {puedeEditarFacturacion && (
                            <button
                              type="button"
                              onClick={() => setGreAEliminar(g)}
                              className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                              title="Eliminar Guía de Remisión"
                            >
                              <Trash2 size={11} />
                              <span>Eliminar</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginacionLista
            paginaActual={paginaGreSegura}
            totalRegistros={guiasFiltradas.length}
            porPagina={porPaginaGre}
            onCambiarPagina={setPaginaGre}
            onCambiarPorPagina={(n) => {
              setPorPaginaGre(n);
              setPaginaGre(1);
            }}
            etiquetaItem="guías de remisión"
          />
        </div>
      )}

      {/* PESTAÑA: BOLETAS AUTOMÁTICAS Y COLA DE IMPRESIÓN */}
      {tabActiva === 'boletas_auto' && mostrarTabBoletasAuto && (
        <PanelBoletasAutomaticas
          ubicaciones={ubicaciones}
          configSunat={configSunat || {}}
          onBoletaGenerada={cargarDatos}
          puedeEditar={puedeEditarFacturacion}
        />
      )}

      {/* PESTAÑA 4: HISTORIAL DE COMPROBANTES EMITIDOS */}
      {tabActiva === 'historial' && mostrarTabHistorial && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col gap-3 bg-slate-50/50">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFiltroTipo('todos');
                    setPaginaComprobantes(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    filtroTipo === 'todos' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                  }`}
                >
                  Todos ({comprobantesActivosBase.length})
                </button>
                {puedeVerFacturas && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiltroTipo('01');
                      setPaginaComprobantes(1);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      filtroTipo === '01' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                    }`}
                  >
                    Facturas ({totalFacturasTabla})
                  </button>
                )}
                {puedeVerBoletas && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiltroTipo('03');
                      setPaginaComprobantes(1);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      filtroTipo === '03' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                    }`}
                  >
                    Boletas ({totalBoletasTabla})
                  </button>
                )}
                {!modoEmergencia && puedeVerNotasCredito && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiltroTipo('07');
                      setPaginaComprobantes(1);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      filtroTipo === '07' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                    }`}
                  >
                    Notas de Crédito ({totalNotasTabla})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setFiltroTipo('vencidas');
                    setPaginaComprobantes(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    filtroTipo === 'vencidas'
                      ? 'bg-rose-600 text-white'
                      : totalVencidasTabla > 0
                      ? 'bg-rose-100 text-rose-800 border border-rose-300 hover:bg-rose-200'
                      : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                  }`}
                >
                  Vencidas ({totalVencidasTabla})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFiltroTipo('anuladas');
                    setPaginaComprobantes(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    filtroTipo === 'anuladas'
                      ? 'bg-slate-800 text-white'
                      : totalAnuladasTabla > 0
                      ? 'bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-200'
                      : 'bg-slate-200 text-slate-500 hover:bg-slate-300'
                  }`}
                >
                  Anuladas ({totalAnuladasTabla})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search size={16} className="absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={busqueda}
                    onChange={(e) => handleCambioBusqueda(e.target.value)}
                    placeholder="Buscar por serie, número o cliente..."
                    className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setModalZipAbierto(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                  title="Descargar PDF, XML y CDR de todo el mes en un archivo ZIP"
                >
                  <Archive size={14} />
                  <span>Descargar mes (.zip)</span>
                </button>
                <BotonExportarExcel
                  onClick={exportarComprobantesExcel}
                  label="Exportar Excel"
                  cantidad={comprobantesFiltrados.length}
                />
              </div>
            </div>

            {!modoEmergencia && puedeVerBoletas && !esSoloCliente && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70">
                <span className="text-[11px] font-bold text-slate-500">Origen:</span>
                {[
                  { id: 'TODOS', label: `Todos (${comprobantesPorFechaVisibles.length})` },
                  { id: 'MANUAL_PEDIDO', label: `Manual / Pedidos (${totalManualesFecha})` },
                  { id: 'AUTOMATICA', label: `Boletas Automáticas (${totalAutomaticasFecha})` }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setFiltroOrigenComprobantes(opt.id);
                      setPaginaComprobantes(1);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                      filtroOrigenComprobantes === opt.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-slate-200/70">
              <FiltroFechasBarra
                filtro={filtroFechaComprobantes}
                onChange={(nuevo) => {
                  setFiltroFechaComprobantes(nuevo);
                  setPaginaComprobantes(1);
                }}
                compact
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                  <th className="p-4 font-semibold">Comprobante</th>
                  <th className="p-4 font-semibold">Cliente / Razón Social</th>
                  <th className="p-4 font-semibold text-center">Fecha Emisión</th>
                  <th className="p-4 font-semibold">Cobranza / Plazo</th>
                  <th className="p-4 font-semibold text-center">Peso</th>
                  <th className="p-4 font-semibold text-right">Importe Total</th>
                  <th className="p-4 font-semibold text-center">Estado SUNAT</th>
                  <th className="p-4 font-semibold text-center">Archivos Tributarios</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {comprobantesFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="p-8 text-center text-slate-400 text-xs">
                      No hay comprobantes para mostrar con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  comprobantesPaginados.map(comp => {
                    const esCredito = comp.forma_pago === 'CREDITO';
                    const estaAnulado = comp.estado_sunat === 'ANULADO';
                    const pagado = !esCredito || comp.estado_pago === 'PAGADO';
                    const estaVencida = Boolean(comp.esta_vencida);

                    return (
                    <tr key={comp.id_comprobante} className={`${estaVencida ? 'bg-rose-50/70 hover:bg-rose-50' : 'hover:bg-slate-50'} transition-colors`}>
                      <td className="p-4">
                        <div className="font-mono font-bold text-slate-900">
                          {comp.serie}-{String(comp.correlativo).padStart(8, '0')}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badgeTipo(comp.tipo_comprobante)}`}>
                            {nombreTipo(comp.tipo_comprobante)}
                          </span>
                          {comp.origen_facturacion === 'AUTOMATICA' && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Auto
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="font-semibold text-slate-900">{comp.nombre_cliente}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{comp.documento_cliente}</div>
                      </td>
                      <td className="p-4 text-center text-xs text-slate-600 whitespace-nowrap">
                        {comp.fecha_emision_lima_texto ||
                          new Date(comp.fecha_emision).toLocaleDateString('es-PE', {
                            timeZone: 'America/Lima',
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric'
                          })}
                      </td>
                      <td className="p-4 text-xs">
                        {esCredito && !estaAnulado && comp.tipo_comprobante !== '07' ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  pagado
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : estaVencida
                                    ? 'bg-rose-600 text-white border-rose-600'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}
                              >
                                {pagado
                                  ? 'Crédito · Pagada'
                                  : estaVencida
                                  ? `VENCIDA (${comp.dias_vencido}d)`
                                  : 'Crédito · Pendiente'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              Vence: {comp.fecha_vencimiento_iso || '-'}
                            </div>
                            {puedeEditarFacturacion && (
                              <button
                                type="button"
                                disabled={procesandoEstadoPagoId === comp.id_comprobante}
                                onClick={() => cambiarEstadoPagoComprobante(comp, pagado ? 'PENDIENTE' : 'PAGADO')}
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border cursor-pointer disabled:opacity-50 ${
                                  pagado
                                    ? 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                                    : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                                }`}
                              >
                                {pagado ? 'Marcar Pendiente' : 'Marcar Pagada'}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                            {estaAnulado ? 'Anulado' : 'Contado'}
                          </span>
                        )}
                      </td>
                      <td className="p-4 text-center">
                        {comp.peso_total ? (
                          <span className="font-bold text-amber-900 text-xs font-mono bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            ⚖️ {Number(comp.peso_total).toFixed(2)} kg
                          </span>
                        ) : (
                          <span className="text-slate-400 text-xs">-</span>
                        )}
                      </td>
                      <td className="p-4 text-right font-mono font-bold text-slate-900">
                        S/ {parseFloat(comp.monto_total || 0).toFixed(2)}
                      </td>
                      <td className="p-4 text-center">
                        {(() => {
                          const infoModo = obtenerInfoModoEmision(comp.modo_emision);
                          const esObservado = comp.estado_sunat === 'OBSERVADO';
                          return (
                            <div className="flex flex-col items-center gap-1">
                              {estaAnulado ? (
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200">
                                  <X size={13} />
                                  <span>
                                    Anulado
                                    {comp.nc_anulacion_serie ? ` (${comp.nc_anulacion_serie}-${comp.nc_anulacion_correlativo})` : ''}
                                  </span>
                                </span>
                              ) : esObservado ? (
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-300">
                                  <AlertTriangle size={13} />
                                  <span>Observado</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                                  <CheckCircle2 size={13} />
                                  <span>Aceptado</span>
                                </span>
                              )}
                              {puedeVerEstadoSunat && (
                                <>
                                  <span
                                    title={comp.mensaje_cdr || infoModo.etiqueta}
                                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${infoModo.clase}`}
                                  >
                                    {infoModo.etiqueta}
                                  </span>
                                  {comp.mensaje_cdr && (
                                    <span
                                      title={comp.mensaje_cdr}
                                      className="text-[10px] text-slate-500 max-w-[210px] truncate"
                                    >
                                      {comp.mensaje_cdr}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="p-4 text-center">
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          <button
                            type="button"
                            disabled={cargandoPdf}
                            onClick={() => {
                              setCargandoPdf(true);
                              api.get(`/facturacion/${comp.id_comprobante}/detalle`)
                                .then((res) => {
                                  setModalPdf({ comprobante: res.data.comprobante, emisor: res.data.emisor, items: res.data.items });
                                  registrarAuditoriaDescarga({ accion: 'VER_COMPROBANTE', id_registro: comp.id_comprobante });
                                })
                                .catch(() => toast.error('No se pudo cargar el detalle.'))
                                .finally(() => setCargandoPdf(false));
                            }}
                            className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                            title="Ver vista previa A4"
                          >
                            <Eye size={12} />
                            <span>Ver</span>
                          </button>
                          <button
                            type="button"
                            disabled={descargandoFilaKey === `comp-pdf-${comp.id_comprobante}`}
                            onClick={() => handleDescargarPdfComprobanteFila(comp)}
                            className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                            title="Descargar PDF directamente"
                          >
                            {descargandoFilaKey === `comp-pdf-${comp.id_comprobante}` ? <Loader2 size={11} className="animate-spin" /> : <FileDown size={11} />}
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              descargarArchivoSunat(
                                comp.enlace_xml || `/api/facturacion/${comp.id_comprobante}/xml`,
                                `${comp.serie}-${String(comp.correlativo || 0).padStart(8, '0')}.xml`
                              ).catch(() => toast.error('No se pudo descargar el XML.'))
                            }
                            className="px-2 py-1 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1"
                            title="Descargar XML directamente"
                          >
                            <Download size={11} />
                            <span>XML</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              descargarArchivoSunat(
                                comp.enlace_cdr || `/api/facturacion/${comp.id_comprobante}/cdr`,
                                `R-${comp.serie}-${String(comp.correlativo || 0).padStart(8, '0')}.xml`
                              ).catch(() => toast.error('No se pudo descargar el CDR.'))
                            }
                            className="px-2 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-lg text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1"
                            title="Descargar Constancia CDR directamente"
                          >
                            <Download size={11} />
                            <span>CDR</span>
                          </button>
                          {puedeVerEstadoSunat
                            && !esSoloCliente
                            && configSunat?.modo_integracion === 'APISPERU'
                            && (comp.tipo_comprobante === '01' || comp.tipo_comprobante === '03')
                            && (comp.estado_sunat === 'OBSERVADO' || comp.estado_sunat === 'PENDIENTE_ENVIO') && (
                              <button
                                type="button"
                                disabled={consultandoEstadoId === comp.id_comprobante}
                                onClick={() => handleConsultarEstadoComprobante(comp)}
                                title="Consultar estado y CDR directo en SUNAT (/invoice/status)"
                                className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <RefreshCw size={11} className={consultandoEstadoId === comp.id_comprobante ? 'animate-spin' : ''} />
                                <span>Revisar CDR</span>
                              </button>
                            )}
                          {puedeEditarFacturacion
                            && !estaAnulado
                            && (comp.tipo_comprobante === '01' || comp.tipo_comprobante === '03') && (
                              <button
                                type="button"
                                onClick={() => setComprobanteAnularNc(comp)}
                                title="Eliminar / Anular definitivamente emitiendo Nota de Crédito SUNAT"
                                className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1"
                              >
                                <FileMinus2 size={11} />
                                <span>Anular (NC)</span>
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginacionLista
            paginaActual={paginaComprobantesSegura}
            totalRegistros={comprobantesFiltrados.length}
            porPagina={porPaginaComprobantes}
            onCambiarPagina={setPaginaComprobantes}
            onCambiarPorPagina={(n) => {
              setPorPaginaComprobantes(n);
              setPaginaComprobantes(1);
            }}
            etiquetaItem="comprobantes"
          />
        </div>
      )}

      {/* MODAL 1: EMITIR FACTURA / BOLETA DESDE PEDIDO */}
      {modalEmitir && pedidoSeleccionado && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-100 overflow-hidden my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <FileText size={18} className="text-indigo-400" />
                <h3 className="text-base font-bold !text-white" style={{ color: '#ffffff' }}>
                  Emitir Comprobante Electrónico (SUNAT)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalEmitir(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleEmitirComprobante} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* 1. Selector de Pedido Formateado (Req 1) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  1. Pedido a Facturar *
                </label>
                <select
                  value={pedidoSeleccionado.id_pedido}
                  onChange={(e) => {
                    const sel = pedidosFacturables.find(p => String(p.id_pedido) === e.target.value);
                    if (sel) seleccionarPedido(sel);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:ring-2 focus:ring-indigo-500 font-mono"
                >
                  {pedidosFacturables.map(p => (
                    <option key={p.id_pedido} value={p.id_pedido}>
                      {formatearEtiquetaPedido(p.id_pedido, p.fecha_limite_despacho || p.creado_en)} - Cliente: {p.cliente} (S/ {parseFloat(p.monto_total).toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Tipo de Comprobante con Validación RUC/DNI (Req 17) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  2. Tipo de Comprobante Electrónico *
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setTipoComprobante('01')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      tipoComprobante === '01'
                        ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 font-bold ring-2 ring-indigo-500/20'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700 font-medium'
                    }`}
                  >
                    <div className="text-sm">Factura (F001)</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Para empresas con RUC</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTipoComprobante('03')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      tipoComprobante === '03'
                        ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 font-bold ring-2 ring-indigo-500/20'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700 font-medium'
                    }`}
                  >
                    <div className="text-sm">Boleta de Venta (B001)</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Exclusivo personas con DNI</div>
                  </button>
                </div>

                {/* Advertencia en vivo si Boleta tiene RUC (Req 17) */}
                {tipoComprobante === '03' && (pedidoSeleccionado.tipo_documento_cliente === '6' || String(pedidoSeleccionado.ruc_cliente || '').length === 11) && (
                  <div className="mt-2 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-900 font-bold flex items-center gap-2">
                    <AlertCircle size={16} className="text-red-600 shrink-0" />
                    <span>
                      ⚠️ SUNAT prohíbe emitir Boletas de Venta a clientes con RUC. Debe usar DNI (8 dígitos) o cambiar a Factura (01).
                    </span>
                  </div>
                )}
              </div>

              {/* 3. Ítems del Pedido: Precio y Peso Editables (Req 9 & 10) */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                    3. Detalle de Ítems (Precios y Pesos Editables)
                  </label>
                  <span className="text-[11px] text-slate-500">Puedes corregir precios o pesos antes de emitir</span>
                </div>

                <div className="space-y-2.5">
                  {itemsEditables.map((it, idx) => (
                    <div key={idx} className="bg-white p-3 rounded-xl border border-slate-200 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                        <div className="font-bold text-slate-800 break-words leading-snug">{it.descripcion}</div>
                        <span className="text-[11px] font-bold text-indigo-600 shrink-0">
                          Cant: {Number(it.cantidad || 0)} {it.simbolo_unidad || it.unidad_medida || 'UND'} ({it.codigo_unidad_sunat || 'NIU'}) · descuenta stock
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                        <div className="sm:col-span-4">
                          <label className="block text-[10px] text-slate-500 mb-0.5">Peso (kg) (en factura):</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={it.peso}
                            onChange={(e) => actualizarItemEditable(idx, 'peso', e.target.value)}
                            placeholder="Ej: 11.60"
                            className="w-full p-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="block text-[10px] text-slate-500 mb-0.5">Precio (S/):</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={it.precio_unitario}
                            onChange={(e) => actualizarItemEditable(idx, 'precio_unitario', e.target.value)}
                            className="w-full p-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold"
                          />
                        </div>
                        <div className="sm:col-span-4 text-right">
                          <span className="text-[10px] text-slate-500 block">Subtotal:</span>
                          <span className="font-mono font-bold text-sm text-indigo-700">
                            S/ {parseFloat(it.subtotal || 0).toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Peso Total General en Balanza (Req 10) */}
                <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-bold text-slate-700">Peso Total en Balanza (kg): </span>
                    <span className="text-slate-500">
                      {pedidoSeleccionado.estado_pedido === 'LISTO_DESPACHO' && pedidoSeleccionado.peso_total
                        ? '(Pre-cargado desde balanza de despacho, editable)'
                        : '(Calculado automáticamente desde ítems, editable)'}
                    </span>
                    {pedidoPesoEditado && (
                      <button
                        type="button"
                        onClick={() => {
                          setPedidoPesoEditado(false);
                          setPesoTotalFactura(calcularPesoTotalSugerido(itemsEditables));
                        }}
                        className="ml-2 text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                      >
                        Auto
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={pesoTotalFactura}
                    onChange={(e) => {
                      setPedidoPesoEditado(true);
                      setPesoTotalFactura(e.target.value);
                    }}
                    placeholder="Ej: 11.60 kg"
                    className="w-36 p-1.5 bg-white border border-amber-300 rounded-lg font-mono font-bold text-xs text-amber-950 focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              {/* 4. Condición de Pago, Plazos en múltiplos de 7 y Tarjeta Forzada (Req 6, 7, 8) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    4. Condición de Pago
                  </label>
                  <select
                    value={formaPago}
                    onChange={(e) => {
                      const nuevaForma = e.target.value;
                      setFormaPago(nuevaForma);
                      if (nuevaForma === 'CREDITO') {
                        setMedioPagoSunat('006');
                      }
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    <option value="CONTADO">💵 Al Contado</option>
                    <option value="CREDITO">🗓️ Al Crédito (Obliga Tarjeta / Cuotas)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    5. Medio de Pago (Catálogo 59 SUNAT)
                  </label>
                  <select
                    disabled={formaPago === 'CREDITO'}
                    value={medioPagoSunat}
                    onChange={(e) => setMedioPagoSunat(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    <option value="008">Transferencia Bancaria (008)</option>
                    <option value="009">Efectivo (009)</option>
                    <option value="005">Tarjeta de Débito (005)</option>
                    <option value="006">Tarjeta de Crédito (006)</option>
                    <option value="999">Billetera Digital Yape / Plin (999)</option>
                  </select>
                  {formaPago === 'CREDITO' && (
                    <span className="text-[10px] text-purple-700 font-semibold mt-1 block">
                      🔒 Por regla de Crédito, se fuerza a Tarjeta de Crédito.
                    </span>
                  )}
                </div>
              </div>

              {/* Si es CRÉDITO: Plazo en múltiplos de 7 y Cantidad de Cuotas (Req 6 y 8) */}
              {formaPago === 'CREDITO' && (
                <div className="p-4 bg-purple-50/80 rounded-xl border border-purple-200 space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-purple-950 uppercase mb-1">
                        Plazo de Pago (Múltiplos de 7):
                      </label>
                      <select
                        value={esPlazoPersonalizado ? 'otro' : diasCredito}
                        onChange={(e) => {
                          if (e.target.value === 'otro') {
                            setEsPlazoPersonalizado(true);
                          } else {
                            setEsPlazoPersonalizado(false);
                            setDiasCredito(Number(e.target.value));
                          }
                        }}
                        className="w-full p-2 bg-white border border-purple-300 rounded-lg font-bold text-purple-950 text-xs"
                      >
                        {opcionesMultiplos7.map(d => (
                          <option key={d} value={d}>
                            {d} días ({d / 7} semana{d / 7 > 1 ? 's' : ''})
                          </option>
                        ))}
                        <option value="otro">✍️ Escribir otro plazo...</option>
                      </select>
                      {esPlazoPersonalizado && (
                        <input
                          type="number"
                          min="1"
                          value={diasCredito}
                          onChange={(e) => setDiasCredito(parseInt(e.target.value, 10) || 1)}
                          placeholder="Número de días"
                          className="w-full mt-1.5 p-1.5 bg-white border border-purple-300 rounded-lg text-xs font-bold"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block font-bold text-purple-950 uppercase mb-1">
                        Cantidad de Cuotas (Req 8):
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="48"
                        value={cantidadCuotas}
                        onChange={(e) => setCantidadCuotas(parseInt(e.target.value, 10) || 1)}
                        className="w-full p-2 bg-white border border-purple-300 rounded-lg font-bold text-purple-950 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 5. División de Pago entre Varios Clientes / Razones Sociales (Req 2 - Opción A) */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <label className="flex items-center space-x-2.5 cursor-pointer font-bold text-xs text-slate-800">
                  <input
                    type="checkbox"
                    checked={esPagoDividido}
                    onChange={(e) => togglePagoDividido(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                  />
                  <span>Dividir pago de este pedido entre varios clientes / razones sociales</span>
                </label>

                {esPagoDividido && (
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <p className="text-[11px] text-slate-500">
                      Asigna el porcentaje o monto que pagará cada cliente. El total debe sumar 100% (S/ {totalItemsCalculado.toFixed(2)}).
                    </p>
                    {pagosDivididos.map((pago, pIdx) => (
                      <div key={pIdx} className="bg-white p-2.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs">
                        <div className="sm:col-span-5">
                          <select
                            value={pago.id_cliente}
                            onChange={(e) => actualizarPagoDividido(pIdx, 'id_cliente', e.target.value)}
                            className="w-full p-1.5 border border-slate-300 rounded-lg font-medium text-xs bg-white"
                          >
                            <option value="">Selecciona Cliente...</option>
                            {clientes.map(c => (
                              <option key={c.id_cliente} value={c.id_cliente}>
                                {c.nombre_comercial || c.razon_social_o_nombre} ({c.numero_documento})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <select
                            value={pago.tipo_comprobante}
                            onChange={(e) => actualizarPagoDividido(pIdx, 'tipo_comprobante', e.target.value)}
                            className="w-full p-1.5 border border-slate-300 rounded-lg font-bold text-xs bg-white"
                          >
                            <option value="01">Factura</option>
                            <option value="03">Boleta</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <div className="relative">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              max="100"
                              value={pago.porcentaje}
                              onChange={(e) => actualizarPagoDividido(pIdx, 'porcentaje', e.target.value)}
                              placeholder="%"
                              className="w-full p-1.5 pr-6 border border-slate-300 rounded-lg font-mono text-xs text-center font-bold"
                            />
                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-500 pointer-events-none">%</span>
                          </div>
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={pago.monto}
                            onChange={(e) => actualizarPagoDividido(pIdx, 'monto', e.target.value)}
                            placeholder="S/"
                            className="w-full p-1.5 border border-slate-300 rounded-lg font-mono font-bold text-xs"
                          />
                        </div>
                        <div className="sm:col-span-1 text-center">
                          <button
                            type="button"
                            onClick={() => eliminarFilaPagoDividido(pIdx)}
                            className="text-slate-400 hover:text-red-600 p-1 cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={agregarFilaPagoDividido}
                      className="text-xs text-indigo-600 font-bold hover:underline cursor-pointer pt-1"
                    >
                      + Agregar otro cliente a la división
                    </button>
                  </div>
                )}
              </div>

              {(tipoComprobante === '01' || (esPagoDividido && pagosDivididos.some((p) => p.tipo_comprobante === '01'))) && (
                <div className="space-y-3">
                  <SelectorEmitirGre
                    value={pedidoEmitirGre}
                    onChange={setPedidoEmitirGre}
                  />
                  {pedidoEmitirGre && (
                    <SeccionGreFactura
                      greForm={greFormPedido}
                      setGreForm={setGreFormPedido}
                      catalogosGre={catalogosGre}
                      esAdminCentral={esAdminCentral}
                      onCatalogosActualizados={recargarCatalogosGre}
                      destinatarioNombre={pedidoSeleccionado.cliente}
                      destinatarioDocumento={pedidoSeleccionado.ruc_cliente || pedidoSeleccionado.documento_cliente}
                      pesoBrutoTotal={pesoTotalFactura || itemsEditables.reduce((acc, it) => acc + (Number(it.peso || it.cantidad || 0)), 0)}
                      bienesResumen={itemsEditables}
                    />
                  )}
                </div>
              )}

              {/* 6. Resumen de Precios y Peso (Req 11 & 12) */}
              <div className="bg-slate-900 text-white p-4 rounded-xl space-y-1.5 text-xs shadow-md">
                <div className="flex justify-between text-slate-300">
                  <span>Cliente Principal:</span>
                  <span className="font-bold text-white">{pedidoSeleccionado.cliente}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Peso Total en Balanza (Req 11, 12):</span>
                  <span className="font-mono font-bold text-amber-400">
                    {pesoTotalFactura ? `${parseFloat(pesoTotalFactura).toFixed(2)} kg` : '(Sin registrar)'}
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Subtotal Gravado (Sin IGV):</span>
                  <span className="font-mono">S/ {(totalItemsCalculado / 1.18).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>I.G.V. (18% SUNAT):</span>
                  <span className="font-mono">S/ {(totalItemsCalculado - (totalItemsCalculado / 1.18)).toFixed(2)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-700 text-sm font-black">
                  <span>IMPORTE TOTAL:</span>
                  <span className="text-emerald-400 font-mono">
                    S/ {totalItemsCalculado.toFixed(2)}
                  </span>
                </div>
              </div>

              <SelectorDecreceStock
                value={Boolean(!pedidoSeleccionado.stock_descontado && pedidoDecreceStock)}
                onChange={setPedidoDecreceStock}
                disabled={Boolean(pedidoSeleccionado.stock_descontado)}
                notaExtra={
                  pedidoSeleccionado.stock_descontado
                    ? 'El stock de este pedido ya fue descontado previamente (al despachar).'
                    : ''
                }
              />

              {tipoComprobante === '01' && (
                <div className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  estadoSunat?.estado === 'CAIDO'
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}>
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      <strong>Recordatorio previo (no bloqueante):</strong> antes de emitir una Factura (01), verifica si la SUNAT está operando con normalidad ({estadoSunat?.estado || 'revisar'}).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => verificarEstadoSunat(true)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-bold text-[11px] cursor-pointer"
                  >
                    Revisar SUNAT
                  </button>
                </div>
              )}

              <div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={procesando}
                    onClick={() => abrirVistaPreviaPedido('COMPROBANTE')}
                    className="px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye size={14} />
                    <span>{tipoComprobante === '01' && pedidoEmitirGre ? 'Vista previa Factura / GRE' : 'Vista previa'}</span>
                  </button>
                </div>
                <div className="flex items-center space-x-3">
                  <button
                    type="button"
                    onClick={() => setModalEmitir(false)}
                    disabled={procesando}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={procesando}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {procesando && <Loader2 size={14} className="animate-spin" />}
                    <span>{procesando ? 'Enviando a SUNAT...' : 'Emitir Comprobante Oficial'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: FACTURACIÓN MANUAL (Req 3 & 18) */}
      {modalManual && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-slate-100 overflow-hidden my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <Plus size={18} className="text-emerald-400" />
                <h3 className="text-base font-bold !text-white" style={{ color: '#ffffff' }}>
                  Facturación Manual Directa
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalManual(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleEmitirManual} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Cliente / Destinatario *
                  </label>
                  <div className="inline-flex p-0.5 bg-slate-100 rounded-xl border border-slate-200 text-xs">
                    <button
                      type="button"
                      onClick={() => setManualClienteModo('REGISTRADO')}
                      className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                        manualClienteModo === 'REGISTRADO'
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Cliente registrado / Varios
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setManualClienteModo('DIRECTO');
                        if (manualTipoComp !== '01') setManualTipoComp('01');
                      }}
                      className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                        manualClienteModo === 'DIRECTO'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      RUC directo (sin registrar)
                    </button>
                  </div>
                </div>

                {manualClienteModo === 'DIRECTO' ? (
                  <div className="p-3.5 bg-emerald-50/50 border border-emerald-200 rounded-xl space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          RUC (11 díg.) o DNI (8 díg.) *
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            maxLength={11}
                            required
                            value={manualRucDoc}
                            onChange={(e) => {
                              const val = e.target.value.replace(/\D/g, '').slice(0, 11);
                              setManualRucDoc(val);
                              setInfoRucLookup(null);
                              if (/^(10|15|16|17|20)\d{9}$/.test(val)) {
                                setManualTipoComp('01');
                                void buscarRucEnSunat(val, true);
                              } else if (/^\d{8}$/.test(val)) {
                                setManualTipoComp('03');
                              }
                            }}
                            placeholder="Ej: 20100047218"
                            className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                          <button
                            type="button"
                            disabled={buscandoRucSunat || !/^(10|15|16|17|20)\d{9}$/.test(manualRucDoc.trim())}
                            onClick={() => void buscarRucEnSunat(manualRucDoc, false)}
                            title="Consultar Razón Social y Dirección en SUNAT"
                            className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-bold inline-flex items-center gap-1 shrink-0 disabled:opacity-40 cursor-pointer"
                          >
                            {buscandoRucSunat ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                            <span>SUNAT</span>
                          </button>
                        </div>
                      </div>

                      <div className="sm:col-span-7">
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Razón Social o Nombre Completo *
                        </label>
                        <input
                          type="text"
                          required
                          value={manualRucNombre}
                          onChange={(e) => setManualRucNombre(e.target.value)}
                          placeholder="Se completa automático desde SUNAT o escríbelo aquí"
                          className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Dirección Fiscal / Entrega (Opcional)
                        </label>
                        <input
                          type="text"
                          value={manualRucDireccion}
                          onChange={(e) => {
                            const dir = e.target.value;
                            setManualRucDireccion(dir);
                            setGreFormManual((prev) => ({ ...prev, punto_llegada_direccion: dir }));
                          }}
                          placeholder="Av. / Calle / Distrito..."
                          className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Correo electrónico (Opcional)
                        </label>
                        <input
                          type="email"
                          value={manualRucEmail}
                          onChange={(e) => setManualRucEmail(e.target.value)}
                          placeholder="facturacion@empresa.com"
                          className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-emerald-900 font-medium">
                        No se agregará a tu base de clientes; solo quedará registrado en este comprobante.
                      </span>
                      {infoRucLookup?.encontrado && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold border border-emerald-300">
                          {infoRucLookup.estado ? `SUNAT: ${infoRucLookup.estado}` : 'Datos obtenidos'}
                          {infoRucLookup.condicion ? ` · ${infoRucLookup.condicion}` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <select
                    value={manualClienteId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setManualClienteId(val);
                      if (val === 'CLIENTES_VARIOS') {
                        setManualTipoComp('03');
                      } else {
                        const cliObj = clientes.find(c => String(c.id_cliente) === String(val));
                        const esRuc = cliObj && cliObj.tipo_documento === '6' && /^(10|15|16|17|20)\d{9}$/.test(String(cliObj.numero_documento || '').trim());
                        if (cliObj) setManualTipoComp(esRuc ? '01' : '03');
                        if (cliObj?.direccion) {
                          setGreFormManual((prev) => ({ ...prev, punto_llegada_direccion: cliObj.direccion }));
                        }
                      }
                    }}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                    required
                  >
                    <option value="CLIENTES_VARIOS">⚡ CLIENTES VARIOS / CONSUMIDOR FINAL (Doc: 00000000 - Mostrador)</option>
                    {clientes.filter(c => c.numero_documento !== '00000000').map(c => (
                      <option key={c.id_cliente} value={c.id_cliente}>
                        {c.nombre_comercial || c.razon_social_o_nombre} ({c.numero_documento})
                      </option>
                    ))}
                  </select>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Sede / Almacén *
                  </label>
                  <select
                    value={manualUbicacionId}
                    onChange={(e) => setManualUbicacionId(e.target.value)}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                    required
                  >
                    {ubicaciones.map(u => (
                      <option key={u.id_ubicacion} value={u.id_ubicacion}>
                        {u.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Tipo de Comprobante *
                  </label>
                  <select
                    value={manualTipoComp}
                    onChange={(e) => {
                      const val = e.target.value;
                      setManualTipoComp(val);
                      if (val !== '01') setManualAplicaDetraccion(false);
                    }}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                  >
                    <option value="01">Factura (01 - Empresas con RUC)</option>
                    <option value="03">Boleta de Venta (03 - Personas con DNI)</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Peso Total en Balanza (kg)
                    </label>
                    {manualPesoEditado ? (
                      <button
                        type="button"
                        onClick={() => {
                          setManualPesoEditado(false);
                          setManualPesoTotal(calcularPesoTotalSugerido(manualItems));
                        }}
                        className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                      >
                        Auto-calcular
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold text-emerald-700">Auto (editable)</span>
                    )}
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={manualPesoTotal}
                    onChange={(e) => {
                      setManualPesoEditado(true);
                      setManualPesoTotal(e.target.value);
                    }}
                    placeholder="Se calcula automático o escribe el peso..."
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold"
                  />
                </div>
              </div>

              {/* Condición de Pago, Medio SUNAT y Detracción SPOT */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Condición de Pago
                  </label>
                  <select
                    value={manualFormaPago}
                    onChange={(e) => {
                      const nuevaForma = e.target.value;
                      setManualFormaPago(nuevaForma);
                      if (nuevaForma === 'CREDITO') setManualMedioPago('006');
                    }}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                  >
                    <option value="CONTADO">💵 Al Contado</option>
                    <option value="CREDITO">🗓️ Al Crédito (Con Cuotas SUNAT)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Medio de Pago (Cat. 59)
                  </label>
                  <select
                    disabled={manualFormaPago === 'CREDITO'}
                    value={manualMedioPago}
                    onChange={(e) => setManualMedioPago(e.target.value)}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    <option value="008">Transferencia Bancaria (008)</option>
                    <option value="009">Efectivo (009)</option>
                    <option value="005">Tarjeta de Débito (005)</option>
                    <option value="006">Tarjeta de Crédito (006)</option>
                    <option value="999">Billetera Digital Yape / Plin (999)</option>
                  </select>
                </div>
              </div>

              {manualFormaPago === 'CREDITO' && (
                <div className="p-3 bg-purple-50/80 rounded-xl border border-purple-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-bold text-purple-950 uppercase mb-1">Plazo de Crédito (días):</label>
                    <input
                      type="number"
                      min="1"
                      max="365"
                      value={manualDiasCredito}
                      onChange={(e) => setManualDiasCredito(parseInt(e.target.value, 10) || 1)}
                      className="w-full p-2 bg-white border border-purple-300 rounded-lg font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-purple-950 uppercase mb-1">Cantidad de Cuotas:</label>
                    <input
                      type="number"
                      min="1"
                      max="48"
                      value={manualCuotas}
                      onChange={(e) => setManualCuotas(parseInt(e.target.value, 10) || 1)}
                      className="w-full p-2 bg-white border border-purple-300 rounded-lg font-mono font-bold text-xs"
                    />
                  </div>
                </div>
              )}

              {manualTipoComp === '01' && (
                <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <label className="flex items-center space-x-2 cursor-pointer font-bold text-amber-950">
                    <input
                      type="checkbox"
                      checked={manualAplicaDetraccion}
                      onChange={(e) => setManualAplicaDetraccion(e.target.checked)}
                      className="rounded text-amber-600"
                    />
                    <span>Operación sujeta a Detracción SPOT (Op. 1001 · BN)</span>
                  </label>
                  {manualAplicaDetraccion && (
                    <select
                      value={manualCodigoDetraccion}
                      onChange={(e) => setManualCodigoDetraccion(e.target.value)}
                      className="p-1.5 bg-white border border-amber-300 rounded-lg text-xs font-bold text-amber-950"
                    >
                      <option value="014">014 - Carnes y despojos comestibles (4%)</option>
                      <option value="027">027 - Servicio de transporte de carga (4%)</option>
                      <option value="037">037 - Demás servicios gravados con IGV (12%)</option>
                      <option value="022">022 - Otros servicios empresariales (12%)</option>
                    </select>
                  )}
                </div>
              )}

              {/* Filas de productos */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Productos a Facturar y Descontar
                  </span>
                  <button
                    type="button"
                    onClick={agregarFilaManual}
                    className="text-xs text-indigo-600 font-bold hover:underline cursor-pointer"
                  >
                    + Agregar Producto
                  </button>
                </div>

                {(() => {
                  const productosSedeManual = manualUbicacionId
                    ? productos.filter((pr) => {
                        if (esProductoVariosCatalogo(pr)) return true;
                        if (!Array.isArray(pr.ubicaciones_ids) || pr.ubicaciones_ids.length === 0) return false;
                        return pr.ubicaciones_ids.map(Number).includes(Number(manualUbicacionId));
                      })
                    : productos;

                  return (
                    <>
                {productosSedeManual.length === 0 && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900">
                    No hay productos habilitados para esta sede ahora mismo. Puedes escribir libremente la descripción abajo o asignar productos a esta sede en el módulo <strong>Productos</strong>.
                  </div>
                )}

                {manualItems.map((it, idx) => {
                  const prodManual = productos.find(pr => String(pr.id_producto) === String(it.id_producto));
                  const infoUnidadManual = obtenerInfoUnidad(prodManual || it);
                  const usaDescripcionLibre = Boolean(it.es_varios) || !it.id_producto || esProductoVariosCatalogo(prodManual) || productosSedeManual.length === 0;
                  return (
                  <div key={idx} className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5 text-xs">
                    {/* Fila 1: Nombre producto a lo ancho completo */}
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {usaDescripcionLibre ? 'Nombre producto (Buscador / Productos varios *)' : 'Nombre producto'}
                      </label>
                      {productosSedeManual.length > 0 && (
                        <SelectorProductoBuscador
                          productos={productosSedeManual}
                          value={it.id_producto || ''}
                          esVarios={usaDescripcionLibre}
                          onSelectProducto={(prod, esVar) => seleccionarProductoManual(idx, prod, esVar)}
                          placeholder="Buscar producto por nombre o SKU..."
                        />
                      )}
                      {usaDescripcionLibre && (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            required
                            value={it.descripcion || ''}
                            onChange={(e) => actualizarFilaManual(idx, 'descripcion', e.target.value)}
                            placeholder="Escribe el nombre del producto a vender *"
                            className="w-full p-2 border border-indigo-300 bg-indigo-50/30 rounded-lg text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                          />
                          <select
                            value={it.codigo_unidad_sunat || 'KGM'}
                            onChange={(e) => actualizarFilaManual(idx, 'codigo_unidad_sunat', e.target.value)}
                            title="Unidad SUNAT del ítem"
                            className="p-2 border border-slate-300 rounded-lg text-xs font-bold bg-white shrink-0"
                          >
                            <option value="KGM">kg (KGM)</option>
                            <option value="NIU">und (NIU)</option>
                            <option value="BG">bolsa (BG)</option>
                            <option value="BX">caja (BX)</option>
                            <option value="LTR">litro (LTR)</option>
                            <option value="TNE">ton (TNE)</option>
                            <option value="SA">saco (SA)</option>
                            <option value="DZN">doc (DZN)</option>
                            <option value="ZZ">serv (ZZ)</option>
                          </select>
                        </div>
                      )}
                    </div>

                    {/* Fila 2: Cantidad | Peso | Precio | Total (+ Quitar) */}
                    <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end pt-1 border-t border-slate-100">
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          Cantidad ({infoUnidadManual.simbolo}) · stock:
                        </label>
                        <input
                          type="number"
                          min={infoUnidadManual.esEntero ? '1' : '0'}
                          step={infoUnidadManual.esEntero ? '1' : 'any'}
                          value={it.cantidad}
                          onChange={(e) => actualizarFilaManual(idx, 'cantidad', e.target.value)}
                          className="w-full p-2 border border-slate-300 rounded-lg font-mono text-xs font-bold"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          Peso (kg) · en factura:
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={it.peso}
                          onChange={(e) => actualizarFilaManual(idx, 'peso', e.target.value)}
                          placeholder="Ej: 11.60"
                          className="w-full p-2 border border-slate-300 rounded-lg font-mono text-xs font-bold"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Precio (S/):</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={it.precio_unitario}
                          onChange={(e) => actualizarFilaManual(idx, 'precio_unitario', e.target.value)}
                          className="w-full p-2 border border-slate-300 rounded-lg font-mono font-bold text-xs"
                        />
                      </div>
                      <div className="sm:col-span-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-right">
                        <span className="text-[10px] font-bold text-slate-500 block">Total:</span>
                        <span className="font-mono font-black text-indigo-700 text-xs">
                          S/ {parseFloat(it.subtotal || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="col-span-2 sm:col-span-1 flex justify-end sm:justify-center pb-1">
                        <button
                          type="button"
                          onClick={() => eliminarFilaManual(idx)}
                          title="Quitar producto"
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                  );
                })}
                    </>
                  );
                })()}
              </div>

              {manualTipoComp === '01' && (() => {
                const cliManualObj = manualClienteModo === 'REGISTRADO'
                  ? clientes.find(c => String(c.id_cliente) === String(manualClienteId))
                  : null;
                const destNombre = manualClienteModo === 'DIRECTO'
                  ? (manualRucNombre.trim() || 'Cliente')
                  : (cliManualObj?.razon_social_o_nombre || cliManualObj?.nombre_comercial || 'Cliente');
                const destDoc = manualClienteModo === 'DIRECTO'
                  ? manualRucDoc.trim()
                  : (cliManualObj?.numero_documento || '');
                return (
                  <div className="space-y-3">
                    <SelectorEmitirGre
                      value={manualEmitirGre}
                      onChange={setManualEmitirGre}
                    />
                    {manualEmitirGre && (
                      <SeccionGreFactura
                        greForm={greFormManual}
                        setGreForm={setGreFormManual}
                        catalogosGre={catalogosGre}
                        esAdminCentral={esAdminCentral}
                        onCatalogosActualizados={recargarCatalogosGre}
                        destinatarioNombre={destNombre}
                        destinatarioDocumento={destDoc}
                        pesoBrutoTotal={manualPesoTotal || manualItems.reduce((acc, it) => acc + (Number(it.peso || it.cantidad || 0)), 0)}
                        bienesResumen={manualItems}
                      />
                    )}
                  </div>
                );
              })()}

              {/* Total y botones */}
              <div className="bg-slate-900 text-white p-4 rounded-xl flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-400 block">Total a Facturar:</span>
                  <span className="text-xl font-black text-emerald-400 font-mono">
                    S/ {totalManualCalculado.toFixed(2)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-slate-400 block">Peso Total:</span>
                  <span className="font-mono font-bold text-amber-400">
                    {manualPesoTotal ? `${parseFloat(manualPesoTotal).toFixed(2)} kg` : '-'}
                  </span>
                </div>
              </div>

              <SelectorDecreceStock
                value={manualDecreceStock}
                onChange={setManualDecreceStock}
              />

              {manualTipoComp === '01' && (
                <div className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  estadoSunat?.estado === 'CAIDO'
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}>
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      <strong>Recordatorio previo (no bloqueante):</strong> antes de emitir una Factura (01), verifica si la SUNAT está operando con normalidad ({estadoSunat?.estado || 'revisar'}).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => verificarEstadoSunat(true)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-bold text-[11px] cursor-pointer"
                  >
                    Revisar SUNAT
                  </button>
                </div>
              )}

              <div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={procesando}
                  onClick={() => abrirVistaPreviaManual('COMPROBANTE')}
                  className="px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye size={14} />
                  <span>{manualTipoComp === '01' && manualEmitirGre ? 'Vista previa Factura / GRE' : 'Vista previa'}</span>
                </button>
                <div className="flex items-center space-x-3">
                  <button
                    type="button"
                    onClick={() => setModalManual(false)}
                    disabled={procesando}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={procesando}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {procesando && <Loader2 size={14} className="animate-spin" />}
                    <span>
                      {procesando
                        ? 'Emitiendo...'
                        : (manualTipoComp === '01' ? 'Emitir Factura Manual' : 'Emitir Boleta Manual')}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: CREAR NOTA DE PEDIDO (Req 13, 16) */}
      {modalNotaPedido && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-100 overflow-hidden my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-amber-700 text-white flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <FileText size={18} className="text-amber-200" />
                <h3 className="text-base font-bold !text-white" style={{ color: '#ffffff' }}>
                  Nueva Nota de Pedido (PROCESOS CÁRNICOS S.A.C.)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalNotaPedido(false)}
                className="text-amber-200 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCrearNotaPedido} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Cliente / Razón Social *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Javier Daza"
                    value={formNota.cliente_nombre}
                    onChange={(e) => setFormNota({ ...formNota, cliente_nombre: e.target.value })}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    DNI / RUC (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: 10458796 o 2060..."
                    value={formNota.cliente_documento}
                    onChange={(e) => setFormNota({ ...formNota, cliente_documento: e.target.value })}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-mono"
                  />
                </div>
              </div>

              {/* Filas de productos tipo ticket imagen */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Filas de la Nota (DESCRIPCIÓN | PESO | PRECIO | TOTAL)
                  </span>
                  <button
                    type="button"
                    onClick={agregarFilaNota}
                    className="text-xs text-amber-700 font-bold hover:underline cursor-pointer"
                  >
                    + Agregar otra fila
                  </button>
                </div>

                {formNota.items.map((it, idx) => (
                  <div key={idx} className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5 text-xs">
                    {/* Fila 1: Nombre producto a lo ancho completo */}
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Nombre producto (buscar o escribir libre)
                      </label>
                      {productos.length > 0 && (
                        <SelectorProductoBuscador
                          productos={productos}
                          value={it.id_producto || ''}
                          esVarios={Boolean(it.es_varios || !it.id_producto)}
                          onSelectProducto={(prod, esVar) => seleccionarProductoNota(idx, prod, esVar)}
                          placeholder="Buscar producto..."
                        />
                      )}
                      <input
                        type="text"
                        required
                        value={it.descripcion}
                        onChange={(e) => actualizarFilaNota(idx, 'descripcion', e.target.value)}
                        placeholder="Ej: Chuleta de cogote"
                        className="w-full p-2 border border-slate-300 rounded-lg text-xs font-semibold"
                      />
                    </div>
                    {/* Fila 2: Peso | Precio | Total | Quitar */}
                    <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end pt-1 border-t border-slate-100">
                      <div className="sm:col-span-4">
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Peso (kg):</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={it.peso}
                          onChange={(e) => actualizarFilaNota(idx, 'peso', e.target.value)}
                          placeholder="11.60"
                          className="w-full p-2 border border-slate-300 rounded-lg font-mono text-xs font-bold"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Precio:</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={it.precio_unitario}
                          onChange={(e) => actualizarFilaNota(idx, 'precio_unitario', e.target.value)}
                          placeholder="15.00"
                          className="w-full p-2 border border-slate-300 rounded-lg font-mono text-xs font-bold"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Total:</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={it.total}
                          onChange={(e) => actualizarFilaNota(idx, 'total', e.target.value)}
                          placeholder="174.00"
                          className="w-full p-2 border border-slate-300 rounded-lg font-mono font-bold text-xs text-right"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1 flex justify-end sm:justify-center pb-1">
                        <button
                          type="button"
                          onClick={() => eliminarFilaNota(idx)}
                          title="Quitar fila"
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Total Row */}
              <div className="p-4 bg-slate-900 text-white rounded-xl flex items-center justify-between text-xs">
                <span className="font-bold uppercase tracking-wider text-slate-300">Total Nota de Pedido:</span>
                <span className="text-2xl font-black text-amber-400 font-mono">
                  S/ {totalNotaCalculado.toFixed(2)}
                </span>
              </div>

              <div className="space-y-2.5">
                <SelectorDecreceStock
                  value={notaDecreceStock}
                  onChange={setNotaDecreceStock}
                  compact
                />
                {notaDecreceStock && ubicaciones.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 bg-emerald-50/50 border border-emerald-200 rounded-xl p-2.5">
                    <label className="text-[11px] font-bold text-emerald-950 shrink-0">
                      Sede donde descontar stock:
                    </label>
                    <select
                      value={notaUbicacionId}
                      onChange={(e) => setNotaUbicacionId(e.target.value)}
                      className="p-1.5 bg-white border border-emerald-300 rounded-lg text-xs font-bold text-slate-800"
                    >
                      {ubicaciones.map((u) => (
                        <option key={u.id_ubicacion} value={u.id_ubicacion}>
                          {u.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex justify-end space-x-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalNotaPedido(false)}
                  disabled={guardandoNota}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoNota}
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {guardandoNota && <Loader2 size={14} className="animate-spin" />}
                  <span>{guardandoNota ? 'Guardando...' : 'Crear y Ver Nota'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: VER / IMPRIMIR NOTA DE PEDIDO (IDÉNTICA A LA IMAGEN) */}
      {modalVerNota && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto"
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col my-6"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header del modal */}
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <span className="text-xs font-bold font-mono">
                {modalVerNota.nota?.numero_nota || modalVerNota.nota?.numero_correlativo || 'Nota de Pedido'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={descargarNotaPedidoActual}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <FileDown size={14} />
                  <span>Descargar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={imprimirNotaPedidoActual}
                  className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={14} />
                  <span>Imprimir Nota</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalVerNota(null)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Hoja oficial PROCESOS CÁRNICOS S.A.C. */}
            <div className="p-6 sm:p-8 bg-white text-slate-900 space-y-6">
              <div className="flex items-center justify-between gap-4">
                <LogoProcesosCarnicos className="h-20 sm:h-24 w-auto shrink-0" />
                <h2 className="text-2xl sm:text-3xl font-brand text-black tracking-wide text-center flex-1">
                  PROCESOS CÁRNICOS S.A.C.
                </h2>
                <div className="hidden sm:block w-20"></div>
              </div>

              <div className="space-y-1 text-sm font-semibold">
                <div>
                  <strong>Cliente:</strong> {modalVerNota.nota?.cliente_nombre}
                </div>
                <div>
                  <strong>Fecha de venta:</strong> {formatearFechaTextoEspanol(modalVerNota.nota?.fecha_emision || modalVerNota.nota?.creado_en)}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse border-[1.5px] border-black text-xs font-semibold">
                  <thead>
                    <tr className="border-b-[1.5px] border-black text-center font-black">
                      <th className="p-3 border-r-[1.5px] border-black uppercase w-[45%] text-center">
                        DESCRIPCIÓN
                      </th>
                      <th className="p-3 border-r-[1.5px] border-black uppercase w-[18%] text-center">
                        PESO
                      </th>
                      <th className="p-3 border-r-[1.5px] border-black uppercase w-[18%] text-center">
                        PRECIO
                      </th>
                      <th className="p-3 uppercase w-[19%] text-center">
                        TOTAL
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(modalVerNota.items || []).map((it, idx) => (
                      <tr key={idx} className="border-b-[1.5px] border-black">
                        <td className="p-3 border-r-[1.5px] border-black text-left">
                          {it.descripcion}
                        </td>
                        <td className="p-3 border-r-[1.5px] border-black text-center font-mono">
                          {it.peso ? Number(it.peso).toFixed(2) : '-'}
                        </td>
                        <td className="p-3 border-r-[1.5px] border-black text-right font-mono">
                          {Number(it.precio_unitario || 0).toFixed(2)}
                        </td>
                        <td className="p-3 text-right font-mono font-bold">
                          {Number(it.total ?? it.subtotal ?? ((Number(it.peso) > 0 ? Number(it.peso) : Number(it.cantidad || 1)) * Number(it.precio_unitario || 0))).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                    <tr className="font-black text-sm">
                      <td colSpan="3" className="p-3 border-r-[1.5px] border-black text-center tracking-widest">
                        TOTAL
                      </td>
                      <td className="p-3 text-right font-mono">
                        {Number(modalVerNota.nota?.monto_total || 0).toFixed(2)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: VER / IMPRIMIR COMPROBANTE SUNAT (A4 REGLAMENTARIO) */}
      {modalPdf?.comprobante && (
        <ModalComprobanteA4
          modalPdf={modalPdf}
          configSunat={configSunat || {}}
          infoModo={obtenerInfoModoEmision(modalPdf.comprobante.modo_emision)}
          onClose={() => setModalPdf(null)}
        />
      )}

      {/* MODAL CONFIGURACIÓN SUNAT RESTAURADO */}
      {modalConfig && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-100 overflow-hidden my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <Settings size={18} className="text-indigo-400" />
                <h3 className="text-base font-bold !text-white" style={{ color: '#ffffff' }}>
                  Configuración Emisor SUNAT y API Electrónica
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalConfig(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleGuardarConfig} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto text-xs">
              {/* 1. Selector de Modo: Demo Sandbox vs APIsPERU */}
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  1. Modo de Facturación Electrónica *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setFormConfig({ ...formConfig, modo_integracion: 'DEMO_NUBEFACT' })}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      formConfig.modo_integracion === 'DEMO_NUBEFACT'
                        ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 font-bold ring-2 ring-indigo-500/20'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0"></span>
                      <span className="font-bold text-xs">🧪 Modo Demo Sandbox</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 font-normal leading-relaxed">
                      Pruebas internas sin envío fiscal a SUNAT.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormConfig((prev) => ({
                      ...prev,
                      modo_integracion: 'APISPERU',
                      apisperu_url: prev.apisperu_url || 'https://facturacion.apisperu.com/api/v1'
                    }))}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      formConfig.modo_integracion === 'APISPERU'
                        ? 'border-emerald-600 bg-emerald-50/80 text-emerald-950 font-bold ring-2 ring-emerald-500/20'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0"></span>
                      <span className="font-bold text-xs">🚀 APIsPERU Oficial</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 font-normal leading-relaxed">
                      Facturas, Boletas, Notas de Crédito y GRE directas con SUNAT (Beta o Producción).
                    </p>
                  </button>
                </div>
              </div>

              {/* Parámetros de conexión APIsPERU Oficial */}
              {formConfig.modo_integracion === 'APISPERU' && (
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <p className="font-bold text-emerald-950 text-xs flex items-center gap-1.5">
                      <ShieldCheck size={16} className="text-emerald-700" />
                      <span>Credenciales de APIsPERU (Facturación + GRE 2022)</span>
                    </p>
                    <span className="text-[11px] font-semibold text-emerald-800">
                      El entorno Beta / Producción se configura en tu panel APIsPERU
                    </span>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">URL Base APIsPERU *</label>
                    <input
                      type="url"
                      required
                      value={formConfig.apisperu_url}
                      onChange={(e) => setFormConfig({ ...formConfig, apisperu_url: e.target.value })}
                      placeholder="https://facturacion.apisperu.com/api/v1"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Token Bearer de la Empresa (APIsPERU) *</label>
                    <input
                      type="password"
                      required
                      value={formConfig.apisperu_token}
                      onChange={(e) => setFormConfig({ ...formConfig, apisperu_token: e.target.value })}
                      placeholder="Pega aquí el Token permanente de tu empresa generado en facturacion.apisperu.com"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Token Establecimientos Anexos RUC (apiperu.dev / apis.net.pe v2 - Opcional)
                    </label>
                    <input
                      type="password"
                      value={formConfig.apisnet_token || ''}
                      onChange={(e) => setFormConfig({ ...formConfig, apisnet_token: e.target.value })}
                      placeholder="Pega tu Bearer Token de apiperu.dev o apis.net.pe v2 para cargar todos los locales anexos SUNAT"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              {/* Datos del Emisor (PROCESOS CÁRNICOS S.A.C.) */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <span className="block font-bold text-slate-700 uppercase tracking-wider">
                  2. Datos Fiscales de la Empresa Emisora
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">RUC Emisor *</label>
                    <input
                      type="text"
                      required
                      maxLength={11}
                      value={formConfig.ruc_emisor}
                      onChange={(e) => setFormConfig({ ...formConfig, ruc_emisor: e.target.value })}
                      className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Razón Social *</label>
                    <input
                      type="text"
                      required
                      value={formConfig.razon_social}
                      onChange={(e) => setFormConfig({ ...formConfig, razon_social: e.target.value })}
                      className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl font-bold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Nombre Comercial</label>
                    <input
                      type="text"
                      value={formConfig.nombre_comercial}
                      onChange={(e) => setFormConfig({ ...formConfig, nombre_comercial: e.target.value })}
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Dirección Fiscal *</label>
                    <input
                      type="text"
                      value={formConfig.direccion_fiscal}
                      onChange={(e) => setFormConfig({ ...formConfig, direccion_fiscal: e.target.value })}
                      placeholder="Ej: Mz. 12 Semirural Pachacutec, Arequipa"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Ubigeo SUNAT (6 dígitos) *</label>
                    <input
                      type="text"
                      maxLength={6}
                      value={formConfig.ubigeo}
                      onChange={(e) => setFormConfig({ ...formConfig, ubigeo: e.target.value.replace(/\D/g, '') })}
                      placeholder="040101"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Departamento</label>
                    <input
                      type="text"
                      value={formConfig.departamento}
                      onChange={(e) => setFormConfig({ ...formConfig, departamento: e.target.value.toUpperCase() })}
                      placeholder="AREQUIPA"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl uppercase"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Provincia</label>
                    <input
                      type="text"
                      value={formConfig.provincia}
                      onChange={(e) => setFormConfig({ ...formConfig, provincia: e.target.value.toUpperCase() })}
                      placeholder="AREQUIPA"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl uppercase"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Distrito</label>
                    <input
                      type="text"
                      value={formConfig.distrito}
                      onChange={(e) => setFormConfig({ ...formConfig, distrito: e.target.value.toUpperCase() })}
                      placeholder="CERRO COLORADO"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl uppercase"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Cuenta Detracciones Banco de la Nación</label>
                    <input
                      type="text"
                      value={formConfig.detraccion_cuenta_bn}
                      onChange={(e) => setFormConfig({ ...formConfig, detraccion_cuenta_bn: e.target.value })}
                      placeholder="00-000-000000"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Serie GRE Remitente</label>
                    <input
                      type="text"
                      maxLength={4}
                      value={formConfig.serie_gre_remitente}
                      onChange={(e) => setFormConfig({ ...formConfig, serie_gre_remitente: e.target.value.toUpperCase() })}
                      placeholder="T001"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-mono font-bold uppercase"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Serie GRE Transportista</label>
                    <input
                      type="text"
                      maxLength={4}
                      value={formConfig.serie_gre_transportista}
                      onChange={(e) => setFormConfig({ ...formConfig, serie_gre_transportista: e.target.value.toUpperCase() })}
                      placeholder="V001"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-mono font-bold uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* Botones de acción */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={handleProbarConexion}
                  disabled={probandoConexion}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  {probandoConexion ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  <span>Probar Conexión</span>
                </button>

                <div className="flex items-center space-x-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setModalConfig(false)}
                    disabled={guardandoConfig}
                    className="px-4 py-2.5 text-slate-600 hover:bg-slate-100 font-bold rounded-xl cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={guardandoConfig}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-md cursor-pointer flex items-center gap-1.5"
                  >
                    {guardandoConfig && <Loader2 size={14} className="animate-spin" />}
                    <span>Guardar Configuración</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAR MODO SEGURO / EMERGENCIA */}
      {modalConfirmarEmergencia && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-rose-100 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-rose-950 text-white flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <ShieldAlert size={20} className="text-rose-400" />
                <h3 className="text-base font-bold !text-white" style={{ color: '#ffffff' }}>
                  Activar Modo Seguro / Respaldo
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalConfirmarEmergencia(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-950 space-y-2">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertCircle size={15} className="text-rose-600 shrink-0" />
                  <span>¿Qué ocurrirá al activar el Modo Seguro?</span>
                </p>
                <ul className="list-disc list-inside space-y-1 text-slate-700">
                  <li>Se <strong>descargará automáticamente un archivo de respaldo (backup JSON)</strong> con todas las Notas de Crédito, Notas de Pedido, Boletas Automáticas y anulaciones del sistema.</li>
                  <li>Las secciones de <strong>Notas de Crédito, Notas de Pedido y Boletas Automáticas desaparecerán de la pantalla</strong> y de los filtros.</li>
                  <li>El propio botón de Modo Seguro <strong>se ocultará por completo</strong>.</li>
                </ul>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-600">
                <p className="font-bold text-slate-800 mb-1">🔐 ¿Cómo rehabilitar las secciones más adelante?</p>
                <p>
                  Escribe el código secreto <strong className="font-mono text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">*7777#</strong> en cualquier buscador, o haz <strong>5 clics seguidos</strong> sobre el título o icono de Facturación.
                </p>
              </div>

              <div className="flex justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalConfirmarEmergencia(false)}
                  className="px-4 py-2.5 text-slate-600 hover:bg-slate-100 font-bold rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={activarModoEmergenciaYDescargarBackup}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl shadow-md cursor-pointer flex items-center gap-1.5"
                >
                  <Download size={15} />
                  <span>Descargar Backup y Ocultar</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DESBLOQUEO SECRETO */}
      {modalDesbloqueoSecreto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
        >
          <div
            className="bg-white rounded-2xl max-w-sm w-full shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Lock size={18} className="text-indigo-400" />
                <h3 className="text-base font-bold !text-white" style={{ color: '#ffffff' }}>
                  Acceso de Seguridad
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalDesbloqueoSecreto(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={desbloquearConPin} className="p-6 space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Ingresa el PIN de seguridad de 4 dígitos para restaurar el modo normal y visualizar todas las secciones:
              </p>

              <div>
                <input
                  type="password"
                  maxLength={10}
                  autoFocus
                  value={pinDesbloqueo}
                  onChange={(e) => { setPinDesbloqueo(e.target.value); setErrorPin(''); }}
                  placeholder="PIN secreto (7777)"
                  className="w-full p-3 text-center font-mono font-bold text-lg tracking-widest bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
                {errorPin && (
                  <p className="text-rose-600 font-bold text-[11px] mt-1.5 text-center flex items-center justify-center gap-1">
                    <AlertCircle size={13} />
                    <span>{errorPin}</span>
                  </p>
                )}
              </div>

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalDesbloqueoSecreto(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 font-bold rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Unlock size={14} />
                  <span>Desbloquear</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {guiaPreview && (
        <GrePdfModal
          guia={guiaPreview}
          emisor={configSunat || {}}
          ocultarEstadoTecnico={!puedeVerEstadoSunat}
          onClose={() => setGuiaPreview(null)}
        />
      )}

      {modalZipAbierto && (
        <ModalPaqueteMensualZip
          abierto={modalZipAbierto}
          comprobantes={comprobantes}
          guiasRemision={guiasRemision}
          configSunat={configSunat || {}}
          puedeVerFacturas={puedeVerFacturas}
          puedeVerBoletas={puedeVerBoletas}
          puedeVerNotasCredito={puedeVerNotasCredito}
          puedeVerGuias={puedeVerGuias}
          onClose={() => setModalZipAbierto(false)}
        />
      )}

      {borradorPreview?.vista === 'COMPROBANTE' && borradorPreview?.comprobante && (
        <ModalComprobanteA4
          modalPdf={{
            comprobante: borradorPreview.comprobante,
            emisor: configSunat || {},
            items: borradorPreview.items || [],
            esBorrador: true,
            onVerOtraVista: borradorPreview.guia
              ? () => setBorradorPreview((prev) => (prev ? { ...prev, vista: 'GRE' } : null))
              : null,
            labelOtraVista: 'Ver Borrador Guía (GRE)'
          }}
          configSunat={configSunat || {}}
          infoModo={{ etiqueta: 'VISTA PREVIA BORRADOR', esReal: false }}
          onClose={() => setBorradorPreview(null)}
        />
      )}

      {borradorPreview?.vista === 'GRE' && borradorPreview?.guia && (
        <GrePdfModal
          guia={borradorPreview.guia}
          emisor={configSunat || {}}
          esBorrador
          onVerComprobanteBorrador={() => setBorradorPreview((prev) => (prev ? { ...prev, vista: 'COMPROBANTE' } : null))}
          onClose={() => setBorradorPreview(null)}
        />
      )}

      {modalGreSuelta && (
        <ModalGreSuelta
          onClose={() => setModalGreSuelta(false)}
          clientes={clientes}
          productos={productos}
          ubicaciones={ubicaciones}
          comprobantes={comprobantes}
          configSunat={configSunat || {}}
          catalogosGre={catalogosGre}
          esAdminCentral={esAdminCentral}
          onCatalogosActualizados={recargarCatalogosGre}
          onGreEmitida={async (guiaNueva) => {
            await cargarDatos();
            if (guiaNueva) setGuiaPreview(guiaNueva);
          }}
        />
      )}

      {comprobanteAnularNc && (
        <ModalAnularComprobanteNC
          comprobante={comprobanteAnularNc}
          configSunat={configSunat || {}}
          onClose={() => setComprobanteAnularNc(null)}
          onAnulado={async () => {
            await cargarDatos();
          }}
        />
      )}

      {greAEliminar && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-rose-200 overflow-hidden"
          >
            <div className="p-5 bg-rose-950 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Trash2 size={18} className="text-rose-300" />
                <h3 className="text-base font-bold !text-white" style={{ color: '#ffffff' }}>
                  Eliminar Guía de Remisión {greAEliminar.serie}-{String(greAEliminar.correlativo).padStart(8, '0')}
                </h3>
              </div>
              <button
                type="button"
                disabled={eliminandoGre}
                onClick={() => setGreAEliminar(null)}
                className="text-rose-200 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs text-slate-700">
              <p>
                ¿Deseas eliminar la Guía de Remisión{' '}
                <strong className="font-mono text-slate-900">
                  {greAEliminar.serie}-{String(greAEliminar.correlativo).padStart(8, '0')}
                </strong>{' '}
                para <strong>{greAEliminar.destinatario_razon_social}</strong>?
              </p>
              {greAEliminar.estado_sunat === 'ACEPTADO' && (greAEliminar.modo_emision === 'APISPERU' || greAEliminar.modo_emision === 'NUBEFACT_REAL') && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-[11px] flex items-start gap-2">
                  <AlertTriangle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Esta guía ya fue <strong>ACEPTADA en SUNAT</strong>. Al eliminarla se quitará del sistema ERP; si el traslado no se realizó, recuerda darle de baja también desde tu portal <strong>SUNAT Clave SOL</strong> (SUNAT no expone baja automática vía API para GRE).
                  </span>
                </div>
              )}
              {greAEliminar.stock_descontado && !greAEliminar.id_comprobante && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-[11px] font-semibold">
                  Esta GRE descontó stock de forma independiente; al eliminarla se devolverán los productos al inventario.
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={eliminandoGre}
                  onClick={() => setGreAEliminar(null)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 font-bold rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={eliminandoGre}
                  onClick={() => void confirmarEliminarGre()}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {eliminandoGre ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  <span>{eliminandoGre ? 'Eliminando...' : 'Eliminar Guía'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADVERTENCIA PREVIA NO BLOQUEANTE ANTES DE EMITIR FACTURA (01) */}
      {advertenciaSunatModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-amber-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-amber-50 border-b border-amber-200 flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500 text-white shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-amber-950">
                  Revisar estado de SUNAT antes de emitir
                </h3>
                <p className="text-xs text-amber-800 mt-0.5">
                  Advertencia preventiva (no bloquea la emisión de la factura)
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              <p className="leading-relaxed">
                Antes de emitir cualquier Factura electrónica, recuerda revisar si los servidores de <strong>SUNAT</strong> se encuentran operando normalmente o si sufrieron una caída.
              </p>

              <div
                className={`p-3 rounded-xl border font-semibold ${
                  estadoSunat?.estado === 'CAIDO'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : estadoSunat?.estado === 'INESTABLE'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <div>
                  Estado actual:{' '}
                  {verificandoSunat
                    ? 'Verificando conexión...'
                    : estadoSunat?.estado === 'CAIDO'
                    ? 'Posible caída / sin respuesta'
                    : estadoSunat?.estado === 'INESTABLE'
                    ? 'Lenta / inestable'
                    : estadoSunat?.estado === 'ONLINE'
                    ? `En línea (${estadoSunat.latencia_ms} ms)`
                    : 'Sin datos recientes'}
                </div>
                {estadoSunat?.mensaje && (
                  <p className="text-[11px] font-normal mt-1 opacity-90">{estadoSunat.mensaje}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => verificarEstadoSunat(true)}
                  disabled={verificandoSunat}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={13} className={verificandoSunat ? 'animate-spin' : ''} />
                  <span>Revisar SUNAT</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAdvertenciaSunatModal(null)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-bold cursor-pointer"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const origen = advertenciaSunatModal.origen;
                      setAdvertenciaSunatModal(null);
                      if (origen === 'pedido') {
                        await ejecutarEmisionPedido();
                      } else {
                        await ejecutarEmisionManual();
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-xs cursor-pointer"
                  >
                    Emitir Factura de todas formas
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
