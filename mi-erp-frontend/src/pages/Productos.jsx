import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import api from '../api';
import { Package, Edit, Trash, Plus, Ruler, Search, AlertTriangle, X, Check, MapPin } from 'lucide-react';
import { obtenerInfoUnidad } from '../utils/unidades';
import { exportarTablaExcel } from '../utils/excelExport';
import BotonExportarExcel from '../components/BotonExportarExcel';

const crearFormProductoInicial = (idUnidad = '', ubicacionesIds = []) => ({
  sku: '',
  nombre: '',
  descripcion: '',
  id_categoria: '',
  id_tipo_producto: '',
  precio_venta: '',
  precio_costo: '',
  stock_minimo: '',
  id_unidad: idUnidad,
  tipo_afectacion_igv: '10',
  cliente_habitual: '',
  caducidad_valor: '',
  caducidad_unidad: 'DIAS',
  ubicaciones_ids: ubicacionesIds
});

function calcularDiasCaducidadPromedio(valor, unidad) {
  if (valor === undefined || valor === null || String(valor).trim() === '') {
    return { ok: true, dias: null };
  }
  const num = Number(String(valor).trim());
  if (!Number.isInteger(num) || num <= 0) {
    return { ok: false, dias: null };
  }
  if (unidad === 'ANOS') return { ok: true, dias: num * 365 };
  if (unidad === 'MESES') return { ok: true, dias: num * 30 };
  return { ok: true, dias: num };
}

function descomponerDiasCaducidad(dias) {
  if (dias === undefined || dias === null || dias === '' || Number(dias) <= 0) {
    return { valor: '', unidad: 'DIAS' };
  }
  const n = parseInt(dias, 10);
  if (n % 365 === 0) return { valor: String(n / 365), unidad: 'ANOS' };
  if (n % 30 === 0 && n >= 30) return { valor: String(n / 30), unidad: 'MESES' };
  return { valor: String(n), unidad: 'DIAS' };
}

function formatearCaducidadLegible(dias) {
  if (dias === undefined || dias === null || Number(dias) <= 0) return null;
  const { valor, unidad } = descomponerDiasCaducidad(dias);
  const n = Number(valor);
  if (unidad === 'ANOS') return `${n} ${n === 1 ? 'año' : 'años'}`;
  if (unidad === 'MESES') return `${n} ${n === 1 ? 'mes' : 'meses'}`;
  return `${n} ${n === 1 ? 'día' : 'días'}`;
}

export default function Productos({ usuario }) {
  const [productos, setProductos] = useState([]);
  const [unidades, setUnidades] = useState([]);
  const [tiposProducto, setTiposProducto] = useState([]);
  const [clientesLista, setClientesLista] = useState([]);
  const [ubicacionesLista, setUbicacionesLista] = useState([]);
  const [filtroSede, setFiltroSede] = useState('todas');
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [puedeEditarBackend, setPuedeEditarBackend] = useState(null);
  const esAdminCentral = usuario?.rol === 'Admin Central';
  const puedeVerOtrasUbicaciones = esAdminCentral || usuario?.puede_ver_otras_ubicaciones === true;
  const idUbicacionUsuario = usuario?.id_ubicacion;
  const puedeEditar =
    puedeEditarBackend ??
    (esAdminCentral || usuario?.permisos?.productos?.puede_editar === true);

  const [form, setForm] = useState(() => crearFormProductoInicial());
  const [editando, setEditando] = useState(null);
  const [guardandoProd, setGuardandoProd] = useState(false);

  // Modal para crear nuevo formato de unidad de medida
  const [modalUnidad, setModalUnidad] = useState(false);
  const [modalTipo, setModalTipo] = useState(false);
  const [formTipo, setFormTipo] = useState({ nombre: '', descripcion: '' });
  const [guardandoTipo, setGuardandoTipo] = useState(false);
  const [tipoAEliminar, setTipoAEliminar] = useState(null);
  const [formUnidad, setFormUnidad] = useState({
    codigo: '',
    nombre: '',
    simbolo: ''
  });
  const [guardandoUnidad, setGuardandoUnidad] = useState(false);

  // Modales limpios de confirmación (en lugar de toasts infinitos con lenguaje técnico)
  const [productoADesactivar, setProductoADesactivar] = useState(null);
  const [unidadAEliminar, setUnidadAEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);

  const cargarDatos = useCallback(async () => {
    setCargando(true);
    try {
      const [resProd, resUni, resTipos, resCli, resUbic] = await Promise.all([
        api.get('/productos'),
        api.get('/productos/unidades'),
        api.get('/productos/tipos').catch(() => ({ data: { tipos: [] } })),
        api.get('/clientes').catch(() => ({ data: { datos: [] } })),
        api.get('/ubicaciones').catch(() => ({ data: { datos: [] } }))
      ]);
      const listaProds = Array.isArray(resProd.data)
        ? resProd.data
        : (resProd.data?.datos || resProd.data?.productos || []);
      setProductos(listaProds);

      if (resProd.data?.puede_editar !== undefined) {
        setPuedeEditarBackend(Boolean(resProd.data.puede_editar));
      }

      const listaUnidades = resUni.data?.unidades || [];
      setUnidades(listaUnidades);
      setTiposProducto(resTipos.data?.tipos || []);
      setClientesLista(resCli.data?.datos || resCli.data?.clientes || []);
      const listaUbic = (resUbic.data?.ubicaciones || resUbic.data?.datos || []).filter((u) => u.activo !== false);
      setUbicacionesLista(listaUbic);
      const idsUbicDefault = puedeVerOtrasUbicaciones
        ? listaUbic.map((u) => Number(u.id_ubicacion))
        : (idUbicacionUsuario ? [Number(idUbicacionUsuario)] : listaUbic.map((u) => Number(u.id_ubicacion)));

      if (listaUnidades.length > 0 || idsUbicDefault.length > 0) {
        setForm((f) => ({
          ...f,
          id_unidad: f.id_unidad || (listaUnidades[0]?.id_unidad ?? ''),
          ubicaciones_ids: f.ubicaciones_ids?.length > 0 ? f.ubicaciones_ids : idsUbicDefault
        }));
      }
    } catch {
      toast.error('No se pudo cargar la lista de productos.');
    } finally {
      setCargando(false);
    }
  }, [puedeVerOtrasUbicaciones, idUbicacionUsuario]);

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
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setModalUnidad(false);
        setModalTipo(false);
        setTipoAEliminar(null);
        setProductoADesactivar(null);
        setUnidadAEliminar(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const cargarProductos = async () => {
    try {
      const res = await api.get('/productos');
      const listaProds = Array.isArray(res.data)
        ? res.data
        : (res.data?.datos || res.data?.productos || []);
      setProductos(listaProds);
      if (res.data?.puede_editar !== undefined) {
        setPuedeEditarBackend(Boolean(res.data.puede_editar));
      }
    } catch {
      toast.error('No se pudo actualizar la lista de productos.');
    }
  };

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.sku.trim() || !form.nombre.trim()) {
      toast.error('Por favor escribe el código y el nombre del producto.');
      return;
    }

    const { ok: caducidadValida, dias: diasCaducidad } = calcularDiasCaducidadPromedio(
      form.caducidad_valor,
      form.caducidad_unidad
    );
    if (!caducidadValida) {
      toast.error('Si indicas un tiempo promedio de caducidad, debe ser un número entero mayor a 0.');
      return;
    }

    const sedesIdsSeleccionadas = (Array.isArray(form.ubicaciones_ids) ? form.ubicaciones_ids : [])
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0);
    if (ubicacionesLista.length > 0 && sedesIdsSeleccionadas.length === 0) {
      toast.error('Selecciona al menos una sede donde esté disponible este producto.');
      return;
    }

    setGuardandoProd(true);
    try {
      const unidadSeleccionada = unidades.find(u => String(u.id_unidad) === String(form.id_unidad));

      const data = {
        ...form,
        sku: form.sku.trim().toUpperCase(),
        nombre: form.nombre.trim(),
        descripcion: form.descripcion ? form.descripcion.trim() : '',
        id_categoria: form.id_categoria ? parseInt(form.id_categoria, 10) : null,
        id_tipo_producto: form.id_tipo_producto ? parseInt(form.id_tipo_producto, 10) : null,
        precio_venta: form.precio_venta !== '' ? parseFloat(form.precio_venta) : 0,
        precio_costo: form.precio_costo !== '' ? parseFloat(form.precio_costo) : 0,
        stock_minimo: form.stock_minimo !== '' ? parseInt(form.stock_minimo, 10) : 5,
        id_unidad: form.id_unidad ? parseInt(form.id_unidad, 10) : null,
        unidad_medida: unidadSeleccionada ? unidadSeleccionada.nombre : 'Unidad',
        cliente_habitual: form.cliente_habitual ? form.cliente_habitual.trim() : '',
        dias_caducidad_promedio: diasCaducidad,
        ubicaciones_ids: sedesIdsSeleccionadas.length > 0 ? sedesIdsSeleccionadas : undefined
      };

      if (editando) {
        await api.put(`/productos/${editando}`, data);
        toast.success('Producto actualizado con éxito.');
      } else {
        await api.post('/productos', data);
        toast.success('Producto guardado con éxito.');
      }

      const idsDefault = puedeVerOtrasUbicaciones
        ? ubicacionesLista.map((u) => Number(u.id_ubicacion))
        : (usuario?.id_ubicacion ? [Number(usuario.id_ubicacion)] : []);
      setForm(crearFormProductoInicial(unidades[0]?.id_unidad || '', idsDefault));
      setEditando(null);
      cargarProductos();
    } catch (err) {
      const msg = err.response?.data?.mensaje || err.response?.data?.message || err.message;
      toast.error('No se pudo guardar el producto: ' + msg);
    } finally {
      setGuardandoProd(false);
    }
  };

  const handleEdit = (prod) => {
    const caducidad = descomponerDiasCaducidad(prod.dias_caducidad_promedio);
    const idsProd = Array.isArray(prod.ubicaciones_ids) && prod.ubicaciones_ids.length > 0
      ? prod.ubicaciones_ids.map((id) => Number(id))
      : ubicacionesLista.map((u) => Number(u.id_ubicacion));
    setForm({
      sku: prod.sku || '',
      nombre: prod.nombre || '',
      descripcion: prod.descripcion || '',
      id_categoria: prod.id_categoria || '',
      id_tipo_producto: prod.id_tipo_producto || '',
      precio_venta: prod.precio_venta ?? '',
      precio_costo: prod.precio_costo ?? '',
      stock_minimo: prod.stock_minimo ?? '',
      id_unidad: prod.id_unidad || unidades[0]?.id_unidad || '',
      tipo_afectacion_igv: prod.tipo_afectacion_igv || '10',
      cliente_habitual: prod.cliente_habitual || '',
      caducidad_valor: caducidad.valor,
      caducidad_unidad: caducidad.unidad,
      ubicaciones_ids: idsProd
    });
    setEditando(prod.id_producto);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleSedeFormulario = (idUbicacion) => {
    const idNum = Number(idUbicacion);
    setForm((prev) => {
      const actuales = Array.isArray(prev.ubicaciones_ids) ? prev.ubicaciones_ids.map(Number) : [];
      const existe = actuales.includes(idNum);
      return {
        ...prev,
        ubicaciones_ids: existe ? actuales.filter((x) => x !== idNum) : [...actuales, idNum]
      };
    });
  };

  const confirmarDesactivarProducto = async () => {
    if (!productoADesactivar) return;
    setEliminando(true);
    try {
      await api.delete(`/productos/${productoADesactivar.id_producto}`);
      toast.success(`Producto "${productoADesactivar.nombre}" retirado del catálogo.`);
      if (editando === productoADesactivar.id_producto) {
        setEditando(null);
        setForm(crearFormProductoInicial(unidades[0]?.id_unidad || ''));
      }
      setProductoADesactivar(null);
      cargarProductos();
    } catch (err) {
      const msg = err.response?.data?.mensaje || err.response?.data?.message || err.message;
      toast.error('No se pudo retirar el producto: ' + msg);
    } finally {
      setEliminando(false);
    }
  };

  const handleCrearUnidad = async (e) => {
    e.preventDefault();
    if (!formUnidad.nombre.trim()) {
      toast.error('Por favor escribe el nombre de la unidad de medida.');
      return;
    }

    setGuardandoUnidad(true);
    try {
      const nombreLimpio = formUnidad.nombre.trim().toUpperCase();
      const simboloLimpio = (formUnidad.simbolo || nombreLimpio.slice(0, 3)).trim().toLowerCase();
      const codigoAuto = (nombreLimpio.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'UNI') + Math.floor(Math.random() * 90 + 10);

      const res = await api.post('/productos/unidades', {
        codigo: codigoAuto,
        nombre: nombreLimpio,
        simbolo: simboloLimpio
      });

      toast.success('¡Unidad de medida agregada!');
      const nueva = res.data.unidad;

      const resUnidades = await api.get('/productos/unidades');
      const actualizadas = resUnidades.data?.unidades || [];
      setUnidades(actualizadas);
      if (nueva?.id_unidad) {
        setForm(f => ({ ...f, id_unidad: nueva.id_unidad }));
      }

      setFormUnidad({ codigo: '', nombre: '', simbolo: '' });
      setModalUnidad(false);
    } catch (err) {
      const msg = err.response?.data?.mensaje || err.response?.data?.message || err.message;
      toast.error('No se pudo crear la unidad: ' + msg);
    } finally {
      setGuardandoUnidad(false);
    }
  };

  
  const handleGuardarTipo = async (e) => {
    e.preventDefault();
    if (!formTipo.nombre.trim()) return toast.error('El nombre del tipo de producto es obligatorio.');
    setGuardandoTipo(true);
    try {
      const res = await api.post('/productos/tipos', formTipo);
      toast.success(res.data.mensaje || '¡Tipo de producto agregado!');
      const resTipos = await api.get('/productos/tipos');
      const actualizados = resTipos.data?.tipos || [];
      setTiposProducto(actualizados);
      if (res.data?.tipo?.id_tipo_producto) {
        setForm(f => ({ ...f, id_tipo_producto: res.data.tipo.id_tipo_producto }));
      }
      setFormTipo({ nombre: '', descripcion: '' });
      setModalTipo(false);
    } catch (err) {
      toast.error('No se pudo crear el tipo: ' + (err.response?.data?.mensaje || err.message));
    } finally {
      setGuardandoTipo(false);
    }
  };

  const confirmarRetirarTipo = async () => {
    if (!tipoAEliminar) return;
    setEliminando(true);
    try {
      await api.delete(`/productos/tipos/${tipoAEliminar.id_tipo_producto}`);
      toast.success(`Tipo "${tipoAEliminar.nombre}" retirado.`);
      const resTipos = await api.get('/productos/tipos');
      setTiposProducto(resTipos.data?.tipos || []);
      setTipoAEliminar(null);
    } catch (err) {
      toast.error('No se pudo retirar el tipo: ' + (err.response?.data?.mensaje || err.message));
    } finally {
      setEliminando(false);
    }
  };

  const confirmarRetirarUnidad = async () => {
    if (!unidadAEliminar) return;
    setEliminando(true);
    try {
      await api.delete(`/productos/unidades/${unidadAEliminar.id_unidad}`);
      toast.success(`Unidad "${unidadAEliminar.nombre}" retirada.`);
      const resUni = await api.get('/productos/unidades');
      const actualizadas = resUni.data?.unidades || [];
      setUnidades(actualizadas);
      if (String(form.id_unidad) === String(unidadAEliminar.id_unidad) && actualizadas.length > 0) {
        setForm(f => ({ ...f, id_unidad: actualizadas[0].id_unidad }));
      }
      setUnidadAEliminar(null);
    } catch (err) {
      const msg = err.response?.data?.mensaje || err.response?.data?.message || err.message;
      toast.error('No se pudo retirar la unidad: ' + msg);
    } finally {
      setEliminando(false);
    }
  };

  const productosFiltrados = productos.filter(p => {
    if (filtroSede !== 'todas') {
      const ids = Array.isArray(p.ubicaciones_ids) ? p.ubicaciones_ids.map(Number) : [];
      if (!ids.includes(Number(filtroSede))) return false;
    }
    const q = busqueda.toLowerCase().trim();
    if (!q) return true;
    return (
      (p.sku || '').toLowerCase().includes(q) ||
      (p.nombre || '').toLowerCase().includes(q) ||
      (p.descripcion || '').toLowerCase().includes(q) ||
      (p.cliente_habitual || '').toLowerCase().includes(q)
    );
  });

  if (cargando) return <div className="p-8 text-slate-500 font-medium">Cargando lista de productos...</div>;

  return (
    <div className="space-y-6">

      {/* CABECERA */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center space-x-3">
          <div className="p-3 bg-slate-900 text-white rounded-xl shadow-xs">
            <Package size={24} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-blue-950">Lista de Productos</h1>
            <p className="text-slate-500 text-sm">
              Administra tus productos, precios en Soles (S/), unidades de medida y aviso de stock mínimo
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <BotonExportarExcel
            onClick={() =>
              exportarTablaExcel({
                nombreArchivo: 'productos_catalogo',
                nombreHoja: 'Productos',
                filas: productos,
                columnas: [
                  { header: 'ID', key: 'id_producto' },
                  { header: 'SKU', key: 'sku' },
                  { header: 'Producto', key: 'nombre' },
                  { header: 'Tipo de Producto', value: (p) => p.tipo_producto_nombre || p.tipo_nombre || '' },
                  { header: 'Unidad Medida', value: (p) => p.unidad_medida || p.simbolo_unidad || 'Unidad' },
                  { header: 'Símbolo', value: (p) => p.simbolo_unidad || 'und' },
                  { header: 'Código SUNAT', value: (p) => p.codigo_unidad || 'NIU' },
                  { header: 'Precio Venta (S/)', value: (p) => Number(p.precio_venta || 0) },
                  { header: 'Stock Mínimo', value: (p) => Number(p.stock_minimo || 0) },
                  { header: 'Caducidad Promedio (días)', value: (p) => (p.dias_caducidad_promedio ? Number(p.dias_caducidad_promedio) : '') },
                  { header: 'Peso Promedio (kg)', value: (p) => Number(p.peso_promedio || 0) },
                  { header: 'Cliente Habitual', value: (p) => p.cliente_habitual || '' },
                  { header: 'Sedes', value: (p) => (Array.isArray(p.ubicaciones) ? p.ubicaciones.map((u) => u.nombre).join(' / ') : '') },
                  { header: 'Estado', value: (p) => (p.activo === false ? 'Inactivo' : 'Activo') }
                ]
              })
            }
            label="Exportar Excel (Productos)"
            cantidad={productos.length}
          />
          {puedeEditar && (
            <button
              type="button"
              onClick={() => setModalUnidad(true)}
              className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center space-x-2 transition-colors cursor-pointer"
            >
              <Ruler size={16} />
              <span>+ Unidades de Medida</span>
            </button>
          )}
        </div>
      </div>

      {/* FORMULARIO DE PRODUCTO (SOLO SI TIENE PERMISO DE EDICIÓN) */}
      {puedeEditar ? (
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h2 className="text-lg font-bold text-blue-950 mb-4 flex items-center space-x-2">
            <span>{editando ? '✏️ Modificar Producto' : '➕ Agregar Nuevo Producto'}</span>
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">

              {/* Código corto */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Código del Producto *
                </label>
                <input
                  name="sku"
                  value={form.sku}
                  onChange={handleChange}
                  placeholder="Ej: PROD-001"
                  className="w-full border border-slate-300 p-2.5 rounded-xl text-sm uppercase focus:outline-none focus:border-indigo-500"
                  required
                />
              </div>

              {/* Nombre */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Nombre del Producto *
                </label>
                <input
                  name="nombre"
                  value={form.nombre}
                  onChange={handleChange}
                  placeholder="Ej: Pulpa de Cerdo"
                  className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                  required
                />
              </div>

              
              {/* Tipo de Producto */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Tipo de Producto
                  </label>
                  <button
                    type="button"
                    onClick={() => setModalTipo(true)}
                    className="text-xs text-indigo-600 hover:text-indigo-800 font-bold flex items-center space-x-1 cursor-pointer"
                  >
                    <Plus size={13} />
                    <span>Nuevo Tipo</span>
                  </button>
                </div>
                <select
                  name="id_tipo_producto"
                  value={form.id_tipo_producto}
                  onChange={handleChange}
                  className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:outline-none focus:border-indigo-500 bg-white font-medium"
                >
                  <option value="">(Sin tipo específico)</option>
                  {tiposProducto.map(t => (
                    <option key={t.id_tipo_producto} value={t.id_tipo_producto}>
                      {t.nombre}
                    </option>
                  ))}
                </select>
              </div>

              {/* Unidad de Medida */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Unidad de Medida *
                  </label>
                  <button
                    type="button"
                    onClick={() => setModalUnidad(true)}
                    className="text-xs text-indigo-600 hover:text-indigo-800 font-bold flex items-center space-x-1 cursor-pointer"
                  >
                    <Plus size={13} />
                    <span>Nueva</span>
                  </button>
                </div>
                <select
                  name="id_unidad"
                  value={form.id_unidad}
                  onChange={handleChange}
                  className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:outline-none focus:border-indigo-500 bg-white font-medium"
                  required
                >
                  {unidades.map(u => (
                    <option key={u.id_unidad} value={u.id_unidad}>
                      {u.nombre.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              {/* Tipo de Afectación IGV (Catálogo 07 SUNAT) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Impuesto (IGV SUNAT)
                </label>
                <select
                  name="tipo_afectacion_igv"
                  value={form.tipo_afectacion_igv || '10'}
                  onChange={handleChange}
                  className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:outline-none focus:border-indigo-500 bg-white font-medium"
                >
                  <option value="10">Con IGV (18% - Gravado)</option>
                  <option value="20">Exonerado de IGV (0%)</option>
                  <option value="30">Inafecto de IGV (0%)</option>
                </select>
              </div>

              {/* Descripción */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Descripción (Opcional)
                </label>
                <input
                  name="descripcion"
                  value={form.descripcion}
                  onChange={handleChange}
                  placeholder="Presentación o detalle breve"
                  className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Precio Costo */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Costo de Compra (S/)
                </label>
                <input
                  name="precio_costo"
                  type="number"
                  min="0"
                  step="any"
                  value={form.precio_costo}
                  onChange={handleChange}
                  placeholder="0.00"
                  className="w-full border border-slate-300 p-2.5 rounded-xl text-sm font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Precio Venta */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Precio de Venta (S/) *
                </label>
                <input
                  name="precio_venta"
                  type="number"
                  min="0"
                  step="any"
                  value={form.precio_venta}
                  onChange={handleChange}
                  placeholder="0.00"
                  className="w-full border border-slate-300 p-2.5 rounded-xl text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-indigo-500"
                  required
                />
              </div>

              {/* Stock Mínimo */}
              {(() => {
                const unidadForm = unidades.find(u => String(u.id_unidad) === String(form.id_unidad));
                const infoUnidadForm = obtenerInfoUnidad(unidadForm);
                return (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Avisar cuando queden menos de ({infoUnidadForm.simbolo})
                    </label>
                    <input
                      name="stock_minimo"
                      type="number"
                      min="0"
                      step={infoUnidadForm.esEntero ? '1' : 'any'}
                      value={form.stock_minimo}
                      onChange={handleChange}
                      placeholder="Ej: 5"
                      className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                );
              })()}

              {/* Cliente habitual que suele consumir este producto */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Cliente habitual (Quién suele pedirlo)
                </label>
                <input
                  name="cliente_habitual"
                  list="lista-clientes-habituales"
                  value={form.cliente_habitual}
                  onChange={handleChange}
                  placeholder="Ej: Parrilla El Vikingo, Restaurante Sur..."
                  className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                />
                <datalist id="lista-clientes-habituales">
                  {clientesLista.map((c) => (
                    <option key={c.id_cliente} value={c.nombre_comercial || c.razon_social_o_nombre} />
                  ))}
                </datalist>
              </div>

              {/* Tiempo promedio en caducar (Opcional) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Caducidad promedio (Opcional)
                </label>
                <div className="flex gap-2">
                  <input
                    name="caducidad_valor"
                    type="number"
                    min="1"
                    step="1"
                    value={form.caducidad_valor}
                    onChange={handleChange}
                    placeholder="Ej: 15"
                    className="w-full border border-slate-300 p-2.5 rounded-xl text-sm font-mono focus:outline-none focus:border-indigo-500"
                  />
                  <select
                    name="caducidad_unidad"
                    value={form.caducidad_unidad}
                    onChange={handleChange}
                    className="border border-slate-300 p-2.5 rounded-xl text-sm bg-white font-medium focus:outline-none focus:border-indigo-500 shrink-0"
                  >
                    <option value="DIAS">Días</option>
                    <option value="MESES">Meses</option>
                    <option value="ANOS">Años</option>
                  </select>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Se usará como referencia al generar certificados de calidad
                </p>
              </div>

              {/* Sedes donde está disponible este producto */}
              {ubicacionesLista.length > 0 && (
                <div className="md:col-span-4 p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                      <MapPin size={14} className="text-indigo-600" />
                      <span>Sedes donde estará disponible este producto *</span>
                    </label>
                    {puedeVerOtrasUbicaciones && ubicacionesLista.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const todosIds = ubicacionesLista.map((u) => Number(u.id_ubicacion));
                          const seleccionados = Array.isArray(form.ubicaciones_ids) ? form.ubicaciones_ids.map(Number) : [];
                          const yaEstanTodos = todosIds.every((id) => seleccionados.includes(id));
                          setForm((prev) => ({
                            ...prev,
                            ubicaciones_ids: yaEstanTodos ? [todosIds[0]] : todosIds
                          }));
                        }}
                        className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                      >
                        {(form.ubicaciones_ids?.length || 0) === ubicacionesLista.length
                          ? 'Dejar solo primera sede'
                          : 'Marcar todas las sedes'}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ubicacionesLista.map((ub) => {
                      const idUb = Number(ub.id_ubicacion);
                      const activo = Array.isArray(form.ubicaciones_ids) && form.ubicaciones_ids.map(Number).includes(idUb);
                      return (
                        <button
                          key={ub.id_ubicacion}
                          type="button"
                          onClick={() => toggleSedeFormulario(idUb)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                            activo
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {activo && <Check size={13} />}
                          <span>{ub.nombre}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Solo aparecerá en Inventario, Pedidos y Facturación Manual de las sedes seleccionadas.
                  </p>
                </div>
              )}

            </div>

            <div className="flex items-center space-x-3 pt-2">
              <button
                type="submit"
                disabled={guardandoProd}
                className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center space-x-2 shadow-xs transition-colors cursor-pointer"
              >
                <Plus size={16} />
                <span>{guardandoProd ? 'Guardando...' : editando ? 'Guardar Cambios' : 'Guardar Producto'}</span>
              </button>
              {editando && (
                <button
                  type="button"
                  onClick={() => {
                    const idsDefault = puedeVerOtrasUbicaciones
                      ? ubicacionesLista.map((u) => Number(u.id_ubicacion))
                      : (usuario?.id_ubicacion ? [Number(usuario.id_ubicacion)] : []);
                    setEditando(null);
                    setForm(crearFormProductoInicial(unidades[0]?.id_unidad || '', idsDefault));
                  }}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>
          </form>
        </div>
      ) : (
        <div className="bg-blue-50/60 border border-blue-200 text-blue-900 px-5 py-4 rounded-2xl text-xs flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <Package size={18} className="text-blue-700 shrink-0" />
            <span>
              <strong>Modo Solo Lectura:</strong> Puedes consultar la lista de productos, sus unidades de medida y precios de venta.
            </span>
          </div>
          <span className="font-semibold text-blue-800 bg-white px-3 py-1 rounded-lg border border-blue-200 shadow-2xs shrink-0 ml-2">
            Solo Consulta
          </span>
        </div>
      )}

      {/* TABLA DE PRODUCTOS */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-4 bg-slate-50/75 border-b border-slate-200 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-blue-950 text-sm">Productos Registrados ({productosFiltrados.length})</h3>
              <span className="text-xs text-slate-500">Todos los precios están en Soles (S/)</span>
            </div>

            <div className="relative w-full sm:w-72">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar producto o código..."
                className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {puedeVerOtrasUbicaciones && ubicacionesLista.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/70">
              <span className="text-[11px] font-bold text-slate-500 mr-1 inline-flex items-center gap-1">
                <MapPin size={12} />
                Filtrar por sede:
              </span>
              <button
                type="button"
                onClick={() => setFiltroSede('todas')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  filtroSede === 'todas'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Todas las sedes ({productos.length})
              </button>
              {ubicacionesLista.map((ub) => {
                const countUb = productos.filter(
                  (p) => Array.isArray(p.ubicaciones_ids) && p.ubicaciones_ids.map(Number).includes(Number(ub.id_ubicacion))
                ).length;
                return (
                  <button
                    key={ub.id_ubicacion}
                    type="button"
                    onClick={() => setFiltroSede(String(ub.id_ubicacion))}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                      String(filtroSede) === String(ub.id_ubicacion)
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {ub.nombre} ({countUb})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                <th className="p-4">Código</th>
                <th className="p-4">Producto</th>
                <th className="p-4">Sedes</th>
                <th className="p-4">Cliente Habitual</th>
                <th className="p-4 text-center">Unidad de Medida</th>
                <th className="p-4 text-right">Costo</th>
                <th className="p-4 text-right">Precio Venta</th>
                <th className="p-4 text-right">Ganancia</th>
                <th className="p-4 text-center">Stock Mínimo</th>
                <th className="p-4 text-center">Caducidad Prom.</th>
                {puedeEditar && <th className="p-4 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {productosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={puedeEditar ? 11 : 10} className="p-10 text-center text-slate-500 text-sm">
                    No se encontraron productos con esa búsqueda o sede.
                  </td>
                </tr>
              ) : (
                productosFiltrados.map(p => (
                  <tr key={p.id_producto} className="hover:bg-slate-50 transition-colors">
                    <td className="p-4 font-mono text-xs font-bold text-slate-700">{p.sku}</td>
                    <td className="p-4">
                      <div className="font-semibold text-slate-800">{p.nombre}</div>
                      {p.descripcion && <div className="text-xs text-slate-400">{p.descripcion}</div>}
                    </td>
                    <td className="p-4 text-xs">
                      {Array.isArray(p.ubicaciones) && p.ubicaciones.length > 0 ? (
                        ubicacionesLista.length > 1 && p.ubicaciones.length === ubicacionesLista.length ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            Todas ({p.ubicaciones.length})
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1 max-w-[180px]">
                            {p.ubicaciones.map((ub) => (
                              <span
                                key={ub.id_ubicacion}
                                className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-800 border border-sky-200"
                              >
                                {ub.nombre}
                              </span>
                            ))}
                          </div>
                        )
                      ) : (
                        <span className="text-slate-400 italic">Sin sede</span>
                      )}
                    </td>
                    <td className="p-4 text-xs">
                      {p.cliente_habitual ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          {p.cliente_habitual}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Sin asignar</span>
                      )}
                    </td>

                    <td className="p-4 text-center">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-800 border border-slate-200 uppercase tracking-wide">
                        {(p.unidad_medida_nombre || p.unidad_medida || 'UNIDAD').toUpperCase()}
                      </span>
                    </td>

                    <td className="p-4 font-mono text-right text-slate-600 text-xs">
                      S/ {parseFloat(p.precio_costo || 0).toFixed(2)}
                    </td>
                    <td className="p-4 font-mono font-bold text-right text-slate-900">
                      S/ {parseFloat(p.precio_venta || 0).toFixed(2)}
                    </td>
                    <td className="p-4 font-mono font-semibold text-right text-emerald-600 text-xs">
                      S/ {parseFloat(p.margen ?? ((p.precio_venta || 0) - (p.precio_costo || 0))).toFixed(2)}
                    </td>
                    <td className="p-4 text-center font-mono text-xs text-slate-600">
                      {p.stock_minimo} {p.simbolo_unidad || 'und'}
                    </td>
                    <td className="p-4 text-center text-xs">
                      {p.dias_caducidad_promedio ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {formatearCaducidadLegible(p.dias_caducidad_promedio)}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">No definida</span>
                      )}
                    </td>
                    {puedeEditar && (
                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end space-x-2">
                          <button
                            type="button"
                            onClick={() => handleEdit(p)}
                            className="px-2.5 py-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer inline-flex items-center space-x-1 text-xs font-semibold"
                            title="Modificar producto"
                          >
                            <Edit size={14} />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setProductoADesactivar(p)}
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            title="Retirar producto del catálogo"
                          >
                            <Trash size={16} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL CREAR / ADMINISTRAR UNIDADES DE MEDIDA */}
      {modalUnidad && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between p-6 border-b border-slate-100">
              <div className="flex items-center space-x-2.5">
                <div className="p-2 bg-indigo-100 text-indigo-700 rounded-xl">
                  <Ruler size={18} />
                </div>
                <h3 className="text-lg font-bold text-blue-950">Unidades de Medida</h3>
              </div>
              <button
                type="button"
                onClick={() => setModalUnidad(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCrearUnidad} className="p-6 space-y-4">
              <p className="text-xs text-slate-500">
                Agrega una unidad de medida (por ejemplo: KILOGRAMO, UNIDAD, GRAMO, LITRO, CAJA, SACO) para elegirla al crear tus productos.
              </p>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Nombre de la Unidad *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: KILOGRAMO, CAJA, PAQUETE"
                  value={formUnidad.nombre}
                  onChange={(e) => setFormUnidad({ ...formUnidad, nombre: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold uppercase focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Abreviatura Corta (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ej: kg, cja, paq, und"
                  value={formUnidad.simbolo}
                  onChange={(e) => setFormUnidad({ ...formUnidad, simbolo: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end space-x-3 pt-2">
                <button
                  type="submit"
                  disabled={guardandoUnidad}
                  className="w-full py-2.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-xs transition-colors flex items-center justify-center space-x-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Check size={16} />
                  <span>{guardandoUnidad ? 'Guardando...' : '+ Agregar Unidad de Medida'}</span>
                </button>
              </div>
            </form>

            <div className="p-6 pt-3 border-t border-slate-100 bg-slate-50">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Unidades Registradas ({unidades.length})
              </h4>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {unidades.map(u => (
                  <div
                    key={u.id_unidad}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 shadow-2xs"
                  >
                    <span className="font-semibold">{u.nombre}</span>
                    {u.simbolo && <span className="text-[10px] text-slate-400 font-mono">({u.simbolo})</span>}
                    <button
                      type="button"
                      onClick={() => setUnidadAEliminar(u)}
                      className="text-slate-400 hover:text-red-600 p-0.5 rounded cursor-pointer transition-colors ml-1"
                      title={`Retirar "${u.nombre}"`}
                    >
                      <Trash size={12} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={() => setModalUnidad(false)}
                  className="px-4 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAR RETIRO DE PRODUCTO */}
      {productoADesactivar && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-center space-x-3">
              <div className="p-3 bg-red-100 text-red-600 rounded-xl shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-blue-950">¿Retirar este producto?</h3>
                <p className="text-xs text-slate-500">Código: {productoADesactivar.sku}</p>
              </div>
            </div>

            <p className="text-sm text-slate-600">
              Vas a retirar <strong>{productoADesactivar.nombre}</strong> de la lista activa. Ya no aparecerá al crear nuevos pedidos, pero los pedidos y facturas anteriores se conservarán intactos.
            </p>

            <div className="flex justify-end space-x-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={eliminando}
                onClick={() => setProductoADesactivar(null)}
                className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                No, conservar
              </button>
              <button
                type="button"
                disabled={eliminando}
                onClick={confirmarDesactivarProducto}
                className="px-5 py-2 text-sm font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {eliminando ? 'Retirando...' : 'Sí, retirar producto'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAR RETIRO DE UNIDAD DE MEDIDA */}
      {unidadAEliminar && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 space-y-4 animate-in fade-in zoom-in-95 duration-150"
            data-target="unidad"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-red-100 text-red-600 rounded-xl shrink-0">
                <AlertTriangle size={20} />
              </div>
              <h3 className="text-base font-bold text-blue-950">¿Retirar unidad "{unidadAEliminar.nombre}"?</h3>
            </div>
            <p className="text-xs text-slate-600">
              Dejará de aparecer en la lista para nuevos productos.
            </p>
            <div className="flex justify-end space-x-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={eliminando}
                onClick={() => setUnidadAEliminar(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={eliminando}
                onClick={confirmarRetirarUnidad}
                className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {eliminando ? 'Retirando...' : 'Sí, retirar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL GESTIÓN DE TIPOS DE PRODUCTO */}
      {modalTipo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="p-6 pb-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <Package size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-blue-950">Tipos de Producto</h3>
                  <p className="text-xs text-slate-500">Agrupa tus productos por categoría</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalTipo(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleGuardarTipo} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Nombre del Tipo *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Carnes Rojas, Pollo, Embutidos"
                  value={formTipo.nombre}
                  onChange={(e) => setFormTipo({ ...formTipo, nombre: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Descripción (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ej: Cortes de res y cerdo"
                  value={formTipo.descripcion}
                  onChange={(e) => setFormTipo({ ...formTipo, descripcion: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={guardandoTipo}
                  className="w-full py-2.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-xs transition-colors flex items-center justify-center space-x-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Check size={16} />
                  <span>{guardandoTipo ? 'Guardando...' : '+ Agregar Tipo de Producto'}</span>
                </button>
              </div>
            </form>

            <div className="p-6 pt-3 border-t border-slate-100 bg-slate-50">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Tipos Registrados ({tiposProducto.length})
              </h4>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {tiposProducto.map((t) => (
                  <div
                    key={t.id_tipo_producto}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 shadow-2xs"
                  >
                    <span className="font-semibold">{t.nombre}</span>
                    <button
                      type="button"
                      onClick={() => setTipoAEliminar(t)}
                      className="text-slate-400 hover:text-red-600 p-0.5 rounded cursor-pointer transition-colors ml-1"
                      title={`Retirar "${t.nombre}"`}
                    >
                      <Trash size={12} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={() => setModalTipo(false)}
                  className="px-4 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAR RETIRO DE TIPO DE PRODUCTO */}
      {tipoAEliminar && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 space-y-4 animate-in fade-in zoom-in-95 duration-150"
            data-target="tipo"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-red-100 text-red-600 rounded-xl shrink-0">
                <AlertTriangle size={20} />
              </div>
              <h3 className="text-base font-bold text-blue-950">¿Retirar tipo "{tipoAEliminar.nombre}"?</h3>
            </div>
            <p className="text-xs text-slate-600">
              Dejará de aparecer en la lista para nuevos productos.
            </p>
            <div className="flex justify-end space-x-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={eliminando}
                onClick={() => setTipoAEliminar(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={eliminando}
                onClick={confirmarRetirarTipo}
                className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {eliminando ? 'Retirando...' : 'Sí, retirar'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
