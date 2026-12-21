// Módulo EXPORTAR: un .xlsx con varias hojas para un rango de fechas.
// Pagina de 1000 en 1000 (límite de Supabase) para no perder filas.
import { html, useState, Pagina, Card, Btn, Campo, Banner, accion, descargarExcel, fecha, hora, etiquetaFrec } from '../ui.js';
import { sb, todas, hoyISO } from '../supabase-client.js';

const sumarDia = (iso) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };
/* límites en hora de El Salvador (UTC-6, sin horario de verano) */
const ini = (iso) => iso + 'T00:00:00-06:00';
const fin = (iso) => sumarDia(iso) + 'T00:00:00-06:00';

export default function Exportar() {
  const hoy = hoyISO();
  const [desde, setDesde] = useState(hoy.slice(0, 8) + '01');
  const [hasta, setHasta] = useState(hoy);
  const [hojas, setHojas] = useState({ llamadas: true, consumo: true, precios: true, creditos: true, bajas: true, personal: true });
  const [ocupado, setOcupado] = useState(false);
  const [res, setRes] = useState(null);

  async function exportar() {
    setOcupado(true); setRes(null);
    try {
      const libro = {};
      if (hojas.llamadas) {
        const l = await todas(() => sb.from('v_llamadas').select('*').eq('revision', 'confirmada').gte('fecha', desde).lte('fecha', hasta).order('inicio'));
        libro['Llamadas verificadas'] = l.map((x) => ({
          Fecha: x.fecha, Inicio: hora(x.inicio), 'Duración (s)': x.duracion_seg, Monitora: x.monitora_nombre, Código: x.cliente, Cliente: x.cliente_nombre,
          Categoría: x.categoria, Ruta: x.ruta, 'Fuera de cartera': x.fuera_de_cartera ? 'Sí' : 'No', Atendió: x.quien_atendio, Teléfono: x.telefono_contacto,
          Bloques: ((x.datos_autorizados && x.datos_autorizados.bloques) || []).map((b) => b.tipo + (b.detalle ? ': ' + b.detalle : '')).join(', '),
          'Nota libre': x.nota_original, 'Comentarios del cliente': x.comentarios_cliente, 'No nos compra nada': x.no_nos_compra ? 'Sí' : '', 'Verificó': x.revisado_por_nombre, 'Verificada': x.revisado_en ? fecha(x.revisado_en) + ' ' + hora(x.revisado_en) : '',
          'Veces devuelta': x.veces_devuelta
        }));
      }
      if (hojas.consumo) {
        const l = await todas(() => sb.from('v_consumo').select('*').gte('fecha', desde).lte('fecha', hasta).order('fecha'));
        libro['Consumo'] = l.map((x) => ({
          Fecha: x.fecha, Monitora: x.monitora_nombre, Código: x.cliente, Cliente: x.cliente_nombre, Revisión: x.revision,
          Producto: x.producto, 'Marca competencia': x.marca_competencia || x.marca_otra, 'Le compra a': x.proveedor || x.proveedor_otro, '¿Nos compra?': x.nos_compra === null ? '' : x.nos_compra ? 'Sí' : 'No',
          Cantidad: x.cantidad, Frecuencia: etiquetaFrec(x.frecuencia), Precio: x.precio,
          'No consume': x.no_consume ? 'Sí' : ''
        }));
      }
      if (hojas.precios) {
        const l = await todas(() => sb.from('v_precio_items').select('*').gte('creado_en', ini(desde)).lt('creado_en', fin(hasta)).order('creado_en'));
        libro['Solicitudes de precio'] = l.map((x) => ({
          Solicitud: x.solicitud_id, Fecha: fecha(x.creado_en), Solicitó: x.solicitante_nombre, Código: x.cliente, Cliente: x.cliente_nombre, Urgente: x.urgente ? 'Sí' : '',
          Producto: x.producto, 'Marca competencia': x.marca_competencia || x.producto_competencia || x.marca_otra, Competidor: x.competidor || x.competidor_otro, 'Precio competencia': x.precio_competencia,
          'Precio actual': x.precio_actual, 'Precio solicitado': x.precio_solicitado, Cantidad: x.cantidad, 'Forma de pago': x.forma_pago,
          Estado: x.estado, 'Precio autorizado': x.precio_autorizado, Resolvió: x.resuelto_por_nombre, Referencia: x.referencia_autorizacion,
          Resuelto: x.resuelto_en ? fecha(x.resuelto_en) : '', Comentario: x.comentario, 'Cliente enterado': x.cliente_enterado_en ? fecha(x.cliente_enterado_en) : ''
        }));
      }
      if (hojas.creditos) {
        const l = await todas(() => sb.from('v_creditos').select('*').gte('creado_en', ini(desde)).lt('creado_en', fin(hasta)).order('creado_en'));
        libro['Créditos'] = l.map((x) => ({
          Id: x.id, Fecha: fecha(x.creado_en), Solicitó: x.solicitante_nombre, Código: x.cliente, Cliente: x.cliente_nombre,
          Productos: (x.productos_solicitados || []).map((p) => p.producto + (p.cantidad ? ' x' + p.cantidad : '') + (p.precio ? ' a $' + p.precio : '')).join(', '),
          'Sale el pedido': x.fecha_salida_pedido, 'Monto solicitado (cant × precio)': x.monto_solicitado, 'Plazo (días)': x.plazo_dias, Saldo: x.saldo_actual, 'Tipo de crédito': x.tipo_credito === 'nuevo' ? 'Crédito nuevo' : x.tipo_credito === 'ya_compra' ? 'Ya nos compra a crédito' : '',
          'Compras mes anterior': x.compras_mes_anterior, 'Mes de compras': x.compras_mes ? x.compras_mes.slice(0, 7) : '', 'Facturas del mes': x.compras_facturas,
          'HIST cargado hasta': x.compras_datos_hasta || '', 'Compras 4 semanas (antes)': x.compras_4_semanas, Rotación: x.rotacion, 'Origen rotación': x.rotacion_origen, Justificación: x.justificacion,
          Estado: x.estado, 'Monto autorizado': x.monto_autorizado, Resolvió: x.resuelto_por_nombre, Instancia: x.instancia, Observaciones: x.observaciones
        }));
      }
      if (hojas.bajas) {
        const l = await todas(() => sb.from('v_bajas').select('*').gte('creado_en', ini(desde)).lt('creado_en', fin(hasta)).order('creado_en'));
        libro['Bajas'] = l.map((x) => ({
          Fecha: fecha(x.creado_en), Código: x.cliente, Cliente: x.cliente_nombre, Ruta: x.ruta, Motivo: x.motivo_nombre, Detalle: x.detalle,
          Reportó: x.reportado_por_nombre, Estado: x.estado, Resolvió: x.resuelto_por_nombre, Observaciones: x.observaciones, 'Cliente activo hoy': x.cliente_activo ? 'Sí' : 'No'
        }));
      }
      if (hojas.personal) {
        const l = await todas(() => sb.from('v_acciones_personal').select('*').gte('fecha', desde).lte('fecha', hasta).order('numero'));
        libro['Personal'] = l.map((x) => ({
          'N°': x.numero, Fecha: x.fecha, Empleado: x.empleado_nombre, Área: x.area, Tipo: x.tipo_nombre, Hora: x.hora ? x.hora.slice(0, 5) : '',
          Detalle: x.detalle, Reportó: x.reportado_por_nombre, Anulada: x.anulada ? 'Sí' : '', 'Motivo anulación': x.motivo_anulacion
        }));
      }
      await descargarExcel(`distharsa_monitoreo_${desde}_a_${hasta}.xlsx`, libro);
      setRes(Object.entries(libro).map(([k, v]) => k + ': ' + v.length).join(' · '));
    } catch (e) {
      accion(() => Promise.reject(e)).catch(() => {});
    }
    setOcupado(false);
  }
  const chk = (k, l) => html`<label class="check"><input type="checkbox" checked=${hojas[k]} onChange=${(e) => setHojas({ ...hojas, [k]: e.target.checked })} /> ${l}</label>`;
  return html`<${Pagina} titulo="Exportar" texto="Un archivo .xlsx con una hoja por tema. Solo trae lo que su usuario puede ver.">
    <${Card} titulo="Rango y hojas">
      <div class="filters">
        <${Campo} label="Desde"><input class="in" type="date" value=${desde} onChange=${(e) => setDesde(e.target.value)} /><//>
        <${Campo} label="Hasta"><input class="in" type="date" value=${hasta} onChange=${(e) => setHasta(e.target.value)} /><//>
      </div>
      <div class="row">${chk('llamadas', 'Llamadas verificadas')}${chk('consumo', 'Consumo')}${chk('precios', 'Solicitudes de precio')}
        ${chk('creditos', 'Créditos')}${chk('bajas', 'Bajas')}${chk('personal', 'Personal')}</div>
      ${res && html`<${Banner} tipo="ok">Descargado. ${res}<//>`}
      <div class="row" style="margin-top:12px"><${Btn} variant="gold" disabled=${ocupado || desde > hasta} onClick=${exportar}>${ocupado ? 'Preparando…' : 'Descargar Excel'}<//></div>
    <//>
  <//>`;
}
