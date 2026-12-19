// Módulo PRECIOS: solicitar (sol_precio), seguimiento con "Cliente enterado",
// y bandeja de autorización por producto (aut_precio). Nadie autoriza lo que
// pidió: la interfaz lo bloquea y el trigger lo rechaza de todas formas.
import {
  html, useState, useEffect, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Seg, Estado, useCarga, accion,
  BuscadorCliente, SelProducto, dinero, num, fecha, fechaHora, aNum, UNIDADES, ModalTexto, Combo, FrecIn, frecOk
, NumIn, BotonEliminar, esSupervision, ClienteTxt } from '../ui.js';
import { sb, q, rpc, catalogo, precioActual } from '../supabase-client.js';
import { ModalOtro, ResumenOtro, otroCompleto, catalogoOtro } from './otro.js';

const PAGO = ['Contado', 'Crédito', 'Mixto', 'No dijo'];
const TONO = { pendiente: '', aprobada: 'teal', rechazada: 'red', anulada: '' };
let n = 0;
// que: 'm:MARCA' (de la competencia), 'p:CODIGO' (nuestro producto, que la competencia también vende) u 'otro' (texto libre)
const filaVacia = () => ({ _id: ++n, que: '', que_otro: '', producto: '', competidor: '', competidor_otro: '', precio_competencia: null,
  precio_actual: null, fuente: '', precio_solicitado: null, cantidad: null, unidad: '', frecuencia: '' });
const opcionesMarca = (d) => [{ v: '', t: '— (no sabe / sin marca)' }]
  .concat(d.marcas.map((m) => ({ v: 'm:' + m.codigo, t: m.codigo, g: 'Marcas de la competencia' })))
  .concat(d.productos.map((p) => ({ v: 'p:' + p.codigo, t: p.codigo + ' · ' + p.nombre, g: 'Nuestros productos (que también vende la competencia)' })))
  .concat([{ v: 'otro', t: 'Otro (no está en la lista)', g: 'Otro' }]);
/* para mostrar lo que compra y a quién, con lo escrito en "Otro" mientras la supervisora no lo registre */
export const marcaTxt = (i) => i.marca_competencia || (i.producto_competencia ? i.producto_competencia + ' (nuestro)' : '') || (i.marca_otra ? i.marca_otra + ' (otro)' : '');
export const competidorTxt = (i) => i.competidor || (i.competidor_otro ? i.competidor_otro + ' (otro)' : '');

export default function Precios({ ctx, vista }) {
  return vista === 'autorizar' ? html`<${Autorizar} ctx=${ctx} />` : html`<${Solicitar} ctx=${ctx} />`;
}

// ---------------------------------------------------------------- solicitar
function Solicitar({ ctx }) {
  const tab = ctx.params.tab || (ctx.params.cliente ? 'nueva' : 'nueva');
  return html`<${Pagina} titulo="Solicitud de precio" texto="Una fila por producto. Gloria o Gerencia autorizan producto por producto.">
    <${Tabs} valor=${tab} onChange=${(t) => ctx.navegar('sol-precio', { tab: t })} opciones=${[
      { id: 'nueva', label: 'Nueva solicitud' }, { id: 'seguimiento', label: 'Seguimiento' }]} />
    ${tab === 'nueva' ? html`<${Nueva} ctx=${ctx} />` : html`<${Seguimiento} ctx=${ctx} />`}
  <//>`;
}

function Nueva({ ctx }) {
  const p = ctx.params;
  const cat = useCarga(async () => {
    const [productos, marcas, actores, equivalencias] = await Promise.all([catalogo('productos'), catalogo('marcas'), catalogo('actores'), catalogo('equivalencias')]);
    let cli = null, consumo = [];
    if (p.cliente) cli = await q(sb.from('clientes').select('*').eq('codigo', p.cliente).maybeSingle());
    if (p.llamada) consumo = await q(sb.from('llamada_consumo').select('*').eq('llamada_id', p.llamada));
    return { productos, marcas, actores, equivalencias, cli, consumo };
  }, [p.cliente, p.llamada]);
  return html`<${Estado} c=${cat}>${(d) => html`<${Form} ctx=${ctx} d=${d} />`}<//>`;
}

function Form({ ctx, d }) {
  const p = ctx.params;
  const eqDe = (marca) => (d.equivalencias.filter((e) => e.marca === marca)[0] || {}).producto || '';
  const [cli, setCli] = useState(d.cli);
  const [cab, setCab] = useState({ ha_comprado: '', prueba: '', prestara_factura: '', forma_pago: '', urgente: false, info_adicional: '' });
  // si viene de una llamada, se precargan las líneas de competencia que dijo el cliente
  const [filas, setFilas] = useState(() => {
    const deLlamada = d.consumo.filter((c) => c.nos_compra === false).map((c) => ({
      ...filaVacia(), que: c.marca_competencia ? 'm:' + c.marca_competencia : c.producto ? 'p:' + c.producto : c.marca_otra ? 'otro' : '',
      que_otro: c.marca_otra || '', producto: c.producto || eqDe(c.marca_competencia),
      competidor: c.proveedor_otro ? 'otro' : c.proveedor && c.proveedor !== 'DISTHARSA' ? c.proveedor : '', competidor_otro: c.proveedor_otro || '',
      precio_competencia: c.precio,
      cantidad: c.cantidad, unidad: c.unidad || '', frecuencia: c.frecuencia || '',
      _deLlamada: !!(c.marca_otra || c.proveedor_otro)   // ese "Otro" ya le llegó a la supervisora desde la llamada
    }));
    return deLlamada.length ? deLlamada : [filaVacia()];
  });
  const [ocupado, setOcupado] = useState(false);
  const setF = (id, c) => setFilas((fs) => fs.map((f) => (f._id === id ? { ...f, ...c } : f)));
  // (paso 21) ventana "Otro": { id de la fila, tipo 'prov' | 'marca' }
  const [ventana, setVentana] = useState(null);
  const [catOtro, setCatOtro] = useState(null);
  useEffect(() => { catalogoOtro().then(setCatOtro).catch(() => {}); }, []);
  const datosOtro = (f, t) => (f.otro_datos || {})[t] || null;
  const conOtro = (f, t, v) => { const o = { ...(f.otro_datos || {}) }; if (v) o[t] = v; else delete o[t]; return Object.keys(o).length ? o : null; };
  const pideOtro = (f, t) => !f._deLlamada && !otroCompleto(datosOtro(f, t), t);
  function cerrarVentana(datos) {
    const f = filas.find((y) => y._id === ventana.id), t = ventana.tipo;
    setVentana(null);
    if (!f) return;
    if (datos) return setF(f._id, { [t === 'prov' ? 'competidor_otro' : 'que_otro']: datos.nombre, otro_datos: conOtro(f, t, datos), _deLlamada: false });
    if (!datosOtro(f, t) && !f._deLlamada) setF(f._id, t === 'prov' ? { competidor: '', competidor_otro: '' } : { que: '', que_otro: '' });
  }

  // precio actual nuestro cuando cambia el producto
  useEffect(() => {
    if (!cli) return;
    filas.forEach((f) => {
      if (f.producto && f._precioDe !== f.producto) {
        precioActual(cli, f.producto).then((r) => setF(f._id, { _precioDe: f.producto, precio_actual: r ? r.precio : f.precio_actual, fuente: r ? r.fuente : 'sin precio de referencia' }));
      }
    });
  }, [filas.map((f) => f.producto).join(), cli && cli.codigo]);

  const faltas = [];
  if (!cli) faltas.push('Cliente');
  filas.forEach((f, i) => {
    if (!f.producto) faltas.push(`Fila ${i + 1}: nuestro producto`);
    if (f.precio_competencia == null) faltas.push(`Fila ${i + 1}: precio de la competencia`);
    if (!f.competidor || (f.competidor === 'otro' && !f.competidor_otro.trim())) faltas.push(`Fila ${i + 1}: a quién le compra`);
    else if (f.competidor === 'otro' && pideOtro(f, 'prov')) faltas.push(`Fila ${i + 1}: llene los datos del proveedor nuevo`);
    if (f.que === 'otro' && !f.que_otro.trim()) faltas.push(`Fila ${i + 1}: escriba la marca que compra`);
    else if (f.que === 'otro' && pideOtro(f, 'marca')) faltas.push(`Fila ${i + 1}: llene los datos de la marca nueva`);
  });
  if (!cab.forma_pago) faltas.push('Forma de pago');

  async function enviar() {
    setOcupado(true);
    try {
      await accion(() => rpc('crear_solicitud_precio', {
        p_cab: { ...cab, cliente: cli.codigo, llamada_id: p.llamada || null, bloque_id: p.bloque || null },
        p_items: filas.map((f) => ({
          producto: f.producto, precio_actual: f.precio_actual, precio_competencia: f.precio_competencia,
          precio_solicitado: f.precio_solicitado, cantidad: f.cantidad, unidad: f.unidad,
          frecuencia: frecOk(f.frecuencia) ? f.frecuencia.trim() : null,
          marca_competencia: f.que.startsWith('m:') ? f.que.slice(2) : null,
          producto_competencia: f.que.startsWith('p:') ? f.que.slice(2) : null,
          marca_otra: f.que === 'otro' ? f.que_otro.trim() : null,
          competidor: f.competidor && f.competidor !== 'otro' ? f.competidor : null,
          competidor_otro: f.competidor === 'otro' ? f.competidor_otro.trim() : null,
          otro_datos: f.otro_datos || null
        }))
      }), 'Solicitud enviada');
      if (p.luego === 'credito') ctx.navegar('sol-credito', { llamada: p.llamada, bloque: p.bloque, cliente: p.cliente });
      else ctx.navegar('sol-precio', { tab: 'seguimiento' });
    } catch (e) { setOcupado(false); }
  }

  return html`
    ${p.llamada && html`<${Banner} tipo="ok">Solicitud ligada a la llamada recién cerrada.${p.luego === 'credito' ? ' Al enviar, sigue la solicitud de crédito.' : ''}<//>`}
    <${Card} eyebrow="CLIENTE" titulo=${cli ? cli.nombre : 'Elija el cliente'}>
      ${cli ? html`<div class="dl">
        <div><div class="k">Código</div><div class="v mono">${cli.codigo}</div></div>
        <div><div class="k">Categoría · lista</div><div class="v">${cli.categoria} · ${cli.lista_precio || '—'}</div></div>
        <div><div class="k">Saldo</div><div class="v mono">${dinero(cli.saldo_sistema)}</div></div>
        ${!p.cliente && html`<div><${Btn} sm variant="ghost" onClick=${() => setCli(null)}>Cambiar<//></div>`}
      </div>` : html`<${BuscadorCliente} onElegir=${setCli} />`}
    <//>
    <${Card} titulo="Productos" acciones=${html`<${Btn} sm variant="ghost" onClick=${() => setFilas((f) => f.concat([filaVacia()]))}>+ Producto<//>`}>
      ${filas.map((f, i) => {
        const dif = f.precio_actual != null && f.precio_competencia != null ? f.precio_actual - f.precio_competencia : null;
        const pct = dif != null && f.precio_competencia ? (dif / f.precio_competencia) * 100 : null;
        const marca = f.que.startsWith('m:') ? f.que.slice(2) : '';
        const eqs = marca ? d.equivalencias.filter((e) => e.marca === marca).map((e) => e.producto) : [];
        return html`<div class="ficha-l ok" key=${f._id}>
          <div class="row" style="justify-content:space-between;margin-bottom:6px"><b class="mono">#${i + 1}</b>
            ${filas.length > 1 && html`<button class="rm" onClick=${() => setFilas((fs) => fs.filter((x) => x._id !== f._id))}>×</button>`}</div>
          <div class="fila">
            <${Campo} label="Marca que compra"><${Combo} valor=${f.que} placeholder="Escriba la marca" label="Marca que compra"
              opciones=${opcionesMarca(d)}
              onChange=${(v) => { if (v === 'otro') { setF(f._id, { que: 'otro' }); if (!datosOtro(f, 'marca')) setVentana({ id: f._id, tipo: 'marca' }); return; }
                setF(f._id, { que: v || '', que_otro: '', otro_datos: conOtro(f, 'marca', null), producto: f.producto || (v && v.startsWith('m:') ? eqDe(v.slice(2)) : v && v.startsWith('p:') ? v.slice(2) : '') }); }} />
              ${f.que === 'otro' && (f._deLlamada && !datosOtro(f, 'marca') ? html`<div class="otro-res"><b>${f.que_otro}</b> <span class="muted">(de la llamada: ya le llegó a la supervisora)</span></div>`
                : html`<${ResumenOtro} o=${datosOtro(f, 'marca')} tipo="marca" cat=${catOtro} onEditar=${() => setVentana({ id: f._id, tipo: 'marca' })} />`)}<//>
            <${Campo} label="Nuestro producto" req hint=${eqs.length ? 'Equivalentes: ' + eqs.join(', ') : marca ? 'Marca sin equivalente definido' : ''} warn=${marca && !eqs.length}>
              <${SelProducto} valor=${f.producto} productos=${d.productos} onChange=${(v) => setF(f._id, { producto: v || '' })} /><//>
            <${Campo} label="Le compra a" req><${Combo} valor=${f.competidor} placeholder="Escriba el proveedor" label="Le compra a"
              opciones=${d.actores.filter((a) => a.codigo !== 'DISTHARSA').map((a) => ({ v: a.codigo, t: a.codigo, sub: a.nombre && a.nombre !== a.codigo ? a.nombre : '' }))
                .concat([{ v: 'otro', t: 'Otro (escribir)' }])}
              onChange=${(v) => { if (v === 'otro') { setF(f._id, { competidor: 'otro' }); if (!datosOtro(f, 'prov')) setVentana({ id: f._id, tipo: 'prov' }); return; }
                setF(f._id, { competidor: v || '', competidor_otro: '', otro_datos: conOtro(f, 'prov', null) }); }} />
              ${f.competidor === 'otro' && (f._deLlamada && !datosOtro(f, 'prov') ? html`<div class="otro-res"><b>${f.competidor_otro}</b> <span class="muted">(de la llamada: ya le llegó a la supervisora)</span></div>`
                : html`<${ResumenOtro} o=${datosOtro(f, 'prov')} tipo="prov" cat=${catOtro} onEditar=${() => setVentana({ id: f._id, tipo: 'prov' })} />`)}<//>
            <${Campo} label="Precio competencia" req><${NumIn} cls="in mono" valor=${f.precio_competencia ?? ''} onNum=${(n) => setF(f._id, { precio_competencia: n })} /><//>
            <${Campo} label="Nuestro precio actual" hint=${f.fuente}><${NumIn} cls="in mono" valor=${f.precio_actual ?? ''} onNum=${(n) => setF(f._id, { precio_actual: n })} /><//>
            <${Campo} label="Diferencia"><div class=${'ro dif ' + (dif > 0 ? 'neg' : 'pos')}>${dif == null ? '—' : (dif > 0 ? '+' : '') + dinero(dif) + ' (' + num(pct, 1) + '%)'}</div><//>
            <${Campo} label="Precio solicitado"><${NumIn} cls="in mono" valor=${f.precio_solicitado ?? ''} onNum=${(n) => setF(f._id, { precio_solicitado: n })} /><//>
            <${Campo} label="Cantidad"><${NumIn} cls="in mono" valor=${f.cantidad ?? ''} onNum=${(n) => setF(f._id, { cantidad: n })} /><//>
            <${Campo} label="Cada cuánto compra"><${FrecIn} valor=${f.frecuencia} label="Cada cuánto compra" onChange=${(v) => setF(f._id, { frecuencia: v })} /><//>
          </div>
        </div>`;
      })}
    <//>
    <${Card} titulo="Condiciones">
      <div class="grid">
        <${Campo} label="¿Ya nos ha comprado?"><${Seg} opciones=${['Sí', 'No']} valor=${cab.ha_comprado} onChange=${(v) => setCab({ ...cab, ha_comprado: v })} /><//>
        <${Campo} label="¿Presta factura de la competencia?"><${Seg} opciones=${['Sí', 'No']} valor=${cab.prestara_factura} onChange=${(v) => setCab({ ...cab, prestara_factura: v })} /><//>
        <${Campo} label="Forma de pago" req><${Seg} opciones=${PAGO} valor=${cab.forma_pago} onChange=${(v) => setCab({ ...cab, forma_pago: v })} mal=${!cab.forma_pago} /><//>
        <${Campo} cls="full" label="Información adicional"><textarea class="in" rows="2" value=${cab.info_adicional} onInput=${(e) => setCab({ ...cab, info_adicional: e.target.value })}></textarea><//>
        <label class="check"><input type="checkbox" checked=${cab.urgente} onChange=${(e) => setCab({ ...cab, urgente: e.target.checked })} /> Urgente</label>
      </div>
    <//>
    ${faltas.length > 0 && html`<${Banner} tipo="warn"><b>Falta:</b> ${faltas.join(' · ')}<//>`}
    <div class="actions">
      <${Btn} onClick=${enviar} disabled=${ocupado || faltas.length > 0}>Enviar solicitud<//>
      ${p.luego === 'credito' && html`<${Btn} variant="ghost" onClick=${() => ctx.navegar('sol-credito', { llamada: p.llamada, bloque: p.bloque, cliente: p.cliente })}>Omitir y pasar a crédito<//>`}
    </div>
    ${ventana && (() => { const f = filas.find((y) => y._id === ventana.id) || {};
      return html`<${ModalOtro} tipo=${ventana.tipo} inicial=${datosOtro(f, ventana.tipo) || { nombre: ventana.tipo === 'prov' ? f.competidor_otro || '' : f.que_otro || '' }}
        proveedor=${ventana.tipo === 'marca' ? (f.competidor === 'otro' ? f.competidor_otro : (d.actores.find((a) => a.codigo === f.competidor) || {}).nombre) : ''}
        onAceptar=${cerrarVentana} onCancelar=${() => cerrarVentana(null)} />`; })()}`;
}

/* agrupa filas de v_precio_items por solicitud */
function agrupar(items) {
  const m = new Map();
  items.forEach((i) => { if (!m.has(i.solicitud_id)) m.set(i.solicitud_id, []); m.get(i.solicitud_id).push(i); });
  return [...m.values()];
}

function Seguimiento({ ctx }) {
  const c = useCarga(() => q(sb.from('v_precio_items').select('*').eq('solicitante_id', ctx.uid).order('creado_en', { ascending: false }).limit(300)), []);
  async function enterado(sid) {
    await accion(() => q(sb.from('solicitud_precio_items').update({ cliente_enterado_en: new Date().toISOString() })
      .eq('solicitud_id', sid).in('estado', ['aprobada', 'rechazada']).is('cliente_enterado_en', null).select('id')), 'Marcado: cliente enterado');
    c.recargar();
  }
  return html`<${Estado} c=${c}>${(items) => {
    const grupos = agrupar(items);
    if (!grupos.length) return html`<${Card}><${Vacio} titulo="Todavía no ha enviado solicitudes" /><//>`;
    return html`<${Card} titulo="Mis solicitudes" flush><div>${grupos.map((g) => {
      const s = g[0];
      const porAvisar = g.filter((i) => (i.estado === 'aprobada' || i.estado === 'rechazada') && !i.cliente_enterado_en).length;
      return html`<div class="rev"><div class="rev-head">
          <div><div class="who"><${ClienteTxt} codigo=${s.cliente} nombre=${s.cliente_nombre} cat=${s.categoria} /> ${s.urgente && html`<${Chip} tono="red">urgente<//>`}</div>
            <div class="meta">enviada ${fechaHora(s.creado_en)} · ${s.forma_pago || ''}</div></div>
          <div class="row">${porAvisar > 0 ? html`<${Btn} sm variant="gold" onClick=${() => enterado(s.solicitud_id)}>Cliente enterado (${porAvisar})<//>`
            : g.every((i) => i.cliente_enterado_en) ? html`<${Chip} tono="teal">cliente enterado<//>` : ''}
            ${g.every((i) => i.estado === 'pendiente') && html`<${BotonEliminar} tipo="sol_precio" id=${s.solicitud_id} que="la solicitud de precio" onListo=${c.recargar} />`}</div></div>
        <div class="scroll"><table><thead><tr><th>Producto</th><th>Competencia</th><th class="num">Solicitado</th><th>Estado</th><th class="num">Autorizado</th><th>Por</th><th>Comentario</th></tr></thead>
        <tbody>${g.map((i) => html`<tr><td class="mono">${i.producto}</td><td>${marcaTxt(i) || '—'} · ${dinero(i.precio_competencia)}</td>
          <td class="num">${dinero(i.precio_solicitado)}</td><td><${Chip} tono=${TONO[i.estado]}>${i.estado}<//></td>
          <td class="num">${dinero(i.precio_autorizado)}</td><td>${i.resuelto_por_nombre ? i.resuelto_por_nombre + ' · ' + (i.referencia_autorizacion || '') : '—'}</td>
          <td>${i.comentario || ''}${i.cliente_enterado_en ? html`<div class="sub">Enterado ${fechaHora(i.cliente_enterado_en)}</div>` : ''}</td></tr>`)}</tbody></table></div>
      </div>`;
    })}</div><//>`;
  }}<//>`;
}

// ---------------------------------------------------------------- autorizar
function Autorizar({ ctx }) {
  const [tab, setTab] = useState('pendientes');
  const c = useCarga(() => (tab === 'pendientes'
    ? q(sb.from('v_precio_items').select('*').eq('estado', 'pendiente').eq('estado_solicitud', 'pendiente').order('creado_en'))
    : q(sb.from('v_precio_items').select('*').neq('estado', 'pendiente').order('resuelto_en', { ascending: false }).limit(150))), [tab]);
  return html`<${Pagina} titulo="Autorizar precios" texto="Resolución por producto. Lo que usted pidió no lo puede autorizar.">
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${[{ id: 'pendientes', label: 'Pendientes', badge: tab === 'pendientes' && c.datos ? c.datos.length : '' }, { id: 'resueltas', label: 'Resueltas' }]} />
    <${Estado} c=${c}>${(items) => {
      const grupos = agrupar(items).sort((a, b) => (b[0].urgente - a[0].urgente));
      if (!grupos.length) return html`<${Card}><${Vacio} titulo=${tab === 'pendientes' ? 'Sin solicitudes pendientes' : 'Sin resoluciones'} /><//>`;
      return html`<${Card} flush><div>${grupos.map((g) => html`<${Grupo} key=${g[0].solicitud_id} g=${g} ctx=${ctx} pendientes=${tab === 'pendientes'} onListo=${c.recargar} />`)}</div><//>`;
    }}<//>
  <//>`;
}

function Grupo({ g, ctx, pendientes, onListo }) {
  const s = g[0];
  const propia = s.solicitante_id === ctx.uid;
  return html`<div class="rev"><div class="rev-head">
      <div><div class="who"><${ClienteTxt} codigo=${s.cliente} nombre=${s.cliente_nombre} cat=${s.categoria} /> ${s.urgente && html`<${Chip} tono="red">urgente<//>`}</div>
        <div class="meta">lista ${s.lista_precio || '—'} · pidió <b>${s.solicitante_nombre}</b> ${fechaHora(s.creado_en)}<br/>
          Ya compró: ${s.ha_comprado || '—'} · Presta factura: ${s.prestara_factura || '—'} · Pago: ${s.forma_pago || '—'}</div></div>
      <div class="row">${propia && pendientes && html`<div class="propia">Usted la originó: no puede autorizarla</div>`}
        ${esSupervision(ctx) && html`<${BotonEliminar} tipo="sol_precio" id=${s.solicitud_id} que=${'la solicitud de precio de ' + s.cliente_nombre} onListo=${onListo} />`}</div>
    </div>
    ${s.info_adicional && html`<div class="rev-nota">${s.info_adicional}</div>`}
    <div class="scroll"><table class="revtabla"><thead><tr><th>Producto</th><th>Competencia</th><th class="num">Actual</th><th class="num">Dif.</th><th class="num">Solicitado</th><th>Cant.</th>
      <th>${pendientes ? 'Resolver' : 'Resolución'}</th></tr></thead>
      <tbody>${g.map((i) => html`<${FilaAut} key=${i.id} i=${i} ctx=${ctx} propia=${propia} pendientes=${pendientes} onListo=${onListo} />`)}</tbody></table></div>
  </div>`;
}

function FilaAut({ i, ctx, propia, pendientes, onListo }) {
  const [precio, setPrecio] = useState(i.precio_solicitado ?? i.precio_competencia);
  const [ref, setRef] = useState(ctx.yo.etiqueta_autorizacion || ctx.yo.nombre);
  const [coment, setComent] = useState('');
  const [rechazo, setRechazo] = useState(false);
  const dif = i.precio_actual != null && i.precio_competencia != null ? i.precio_actual - i.precio_competencia : null;
  async function resolver(estado, comentario) {
    const r = await accion(() => q(sb.from('solicitud_precio_items').update({
      estado, precio_autorizado: estado === 'aprobada' ? precio : null, referencia_autorizacion: ref, comentario: comentario || coment || null
    }).eq('id', i.id).select('id')), estado === 'aprobada' ? 'Precio aprobado' : 'Precio rechazado');
    if (!r.length) throw new Error('No se pudo resolver (sin permiso o ya resuelto).');
    onListo();
  }
  const prod = html`<td><b class="mono">${i.producto}</b>${marcaTxt(i) ? html`<div class="sub">vs ${marcaTxt(i)}</div>` : ''}</td>
    <td>${competidorTxt(i) || '—'}<div class="sub">${dinero(i.precio_competencia)}</div></td>
    <td class="num">${dinero(i.precio_actual)}</td>
    <td class=${'num dif ' + (dif > 0 ? 'neg' : 'pos')}>${dif == null ? '—' : dinero(dif)}</td>
    <td class="num">${dinero(i.precio_solicitado)}</td><td class="mono">${num(i.cantidad)}</td>`;
  if (!pendientes) {
    return html`<tr>${prod}<td><${Chip} tono=${TONO[i.estado]}>${i.estado}<//> ${i.estado === 'aprobada' ? dinero(i.precio_autorizado) : ''}
      <div class="sub">${i.resuelto_por_nombre} · ${i.referencia_autorizacion || ''} · ${fechaHora(i.resuelto_en)}${i.comentario ? ' · ' + i.comentario : ''}</div></td></tr>`;
  }
  return html`<tr>${prod}<td>
    <div class="row">
      <${NumIn} cls="in mono" style="width:100px" valor=${precio ?? ''} disabled=${propia} onNum=${(n) => setPrecio(n)} title="Precio autorizado" />
      <select class="in" style="width:120px" value=${ref} disabled=${propia} onChange=${(e) => setRef(e.target.value)}>
        ${[...new Set([ref, 'GTS1', 'Gerencia', ctx.yo.nombre])].map((x) => html`<option value=${x}>${x}</option>`)}</select>
      <input class="in" style="width:160px" placeholder="Comentario" value=${coment} disabled=${propia} onInput=${(e) => setComent(e.target.value)} />
      <${Btn} sm disabled=${propia || precio == null} onClick=${() => resolver('aprobada')}>Aprobar<//>
      <${Btn} sm variant="danger" disabled=${propia} onClick=${() => setRechazo(true)}>Rechazar<//>
    </div>
    ${rechazo && html`<${ModalTexto} titulo=${'Rechazar ' + i.producto} etiqueta="Motivo del rechazo" boton="Rechazar" variante="danger"
      valorInicial=${coment} onCancelar=${() => setRechazo(false)} onAceptar=${async (t) => { await resolver('rechazada', t); setRechazo(false); }} />`}
  </td></tr>`;
}
