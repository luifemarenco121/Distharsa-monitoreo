// Módulo LLAMADAS (paso 5: 100 % manual, sin bot): buscar cliente → Iniciar llamada →
// contacto y gestión · nota libre · comentarios del cliente · lo que nos compra ·
// a quién le compra → "Cerrar llamada" (RPC guardar_llamada).
// La hora de inicio y de cierre la sigue poniendo el servidor, pero no se muestra aquí:
// la usa la verificación de la supervisora.
// También: llamadas en curso, devueltas por la supervisora y avance del día.
// Paso 7: historial del cliente a la derecha (solo el resumen que deja la supervisora al
// confirmar), confirmación de saldo, y la monitora edita su llamada hasta que la confirmen.
import {
  html, useState, useEffect, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Seg,
  Estado, useCarga, accion, toast, BuscadorCliente, SelProducto, dinero, num, hora, fecha, aNum, UNIDADES, Combo, FrecIn, frecOk
, NumIn, etiquetaFrec, ModalEliminar, esSupervision, ClienteTxt, TituloCli, FichaCliente } from '../ui.js';
import { sb, q, rpc, catalogo, parametro, hoyISO } from '../supabase-client.js';
import { ModalOtro, ResumenOtro, otroCompleto, catalogoOtro } from './otro.js';

const ATENDIO = ['Cliente', 'Familiar o tercero', 'No contestó'];
let idLocal = 0;
const nuevoId = () => 'f' + (++idLocal);
const filaNos = () => ({ _id: nuevoId(), producto: null, cantidad: null, frecuencia: '', unidad: null, precio: null });
const frecBase = (f) => f || '';
/* (paso 10) "Qué le compra": los artículos asignados a ese proveedor, todos nuestros productos y "Otro".
   Con proveedor no registrado salen todos los artículos. Lo ya elegido siempre se muestra. */
function opcionesQue(d, x) {
  if (!x.proveedor) return [];
  const nomP = (d.actores.find((a) => a.codigo === x.proveedor) || {}).nombre || x.proveedor;
  const asig = x.proveedor === 'otro' ? null : d.provArt.filter((a) => a.proveedor === x.proveedor);
  const marcas = d.marcas.filter((m) => !asig || asig.some((a) => a.marca === m.codigo) || x.que === 'm:' + m.codigo);
  const prods = d.productos.filter((p) => (asig ? asig.some((a) => a.producto === p.codigo) : false) || x.que === 'p:' + p.codigo);
  const g = asig ? 'Artículos de ' + nomP : 'Artículos registrados';
  // la competencia también vende nuestros productos (ej. West): siempre salen todos, aparte
  const nuestros = d.productos.filter((p) => !prods.includes(p));
  return marcas.map((m) => ({ v: 'm:' + m.codigo, t: m.codigo, g }))
    .concat(prods.map((p) => ({ v: 'p:' + p.codigo, t: p.codigo + ' · ' + p.nombre, g })))
    .concat(nuestros.map((p) => ({ v: 'p:' + p.codigo, t: p.codigo + ' · ' + p.nombre, g: 'Nuestros productos (que también vende la competencia)' })))
    .concat([{ v: 'otro', t: 'Otro (no está en la lista)', g: 'Otro' }]);
}
const filaComp = () => ({ _id: nuevoId(), proveedor: '', proveedor_otro: '', que: '', que_otro: '', cantidad: null, frecuencia: '', unidad: null, precio: null });

export default function Llamadas({ ctx }) {
  const { params, navegar } = ctx;
  if (params.llamada) return html`<${Editor} ctx=${ctx} id=${params.llamada} />`;
  const tab = params.tab || 'nueva';
  const abiertas = useCarga(() => q(sb.from('v_llamadas').select('id, cliente, cliente_nombre, categoria, inicio, fecha')
    .eq('monitora_id', ctx.uid).eq('estado', 'abierta').order('inicio', { ascending: false })), []);
  const devueltas = useCarga(() => q(sb.from('v_llamadas').select('id, cliente, cliente_nombre, categoria, fecha, revision_motivo, revisado_por_nombre, revisado_en, veces_devuelta')
    .eq('monitora_id', ctx.uid).eq('revision', 'devuelta').order('revisado_en', { ascending: false })), []);
  const nA = abiertas.datos ? abiertas.datos.length : 0, nD = devueltas.datos ? devueltas.datos.length : 0;
  const ir = (t) => navegar('llamadas', { tab: t });
  return html`<${Pagina} titulo="Llamadas" texto="Registro manual de llamadas de monitoreo.">
    <${MetaHoy} ctx=${ctx} />
    <${Tabs} valor=${tab} onChange=${ir} opciones=${[
      { id: 'nueva', label: 'Nueva llamada' },
      { id: 'curso', label: 'En curso', badge: nA || '' },
      { id: 'devueltas', label: 'Devueltas', badge: nD || '' },
      { id: 'hoy', label: 'Mis llamadas' }
    ]} />
    ${tab === 'nueva' && html`<${Nueva} ctx=${ctx} abiertas=${nA} />`}
    ${tab === 'curso' && html`<${Estado} c=${abiertas}>${(l) => html`<${Card} titulo="Llamadas sin cerrar" flush>
      ${!l.length ? html`<${Vacio} titulo="No tiene llamadas abiertas" />` : html`<div class="sol-list">${l.map((x) => html`
        <div class="sol"><div><div class="who"><${ClienteTxt} codigo=${x.cliente} nombre=${x.cliente_nombre} cat=${x.categoria} /></div><div class="meta">iniciada ${fecha(x.fecha)} ${hora(x.inicio)}</div></div>
          <div class="right"><${Btn} sm onClick=${() => navegar('llamadas', { llamada: x.id })}>Continuar<//>
            <${BotonEliminar} x=${x} onListo=${abiertas.recargar} /></div></div>`)}</div>`}
    <//>`}<//>`}
    ${tab === 'devueltas' && html`<${Estado} c=${devueltas}>${(l) => html`<${Card} titulo="Devueltas por la supervisora" flush>
      ${!l.length ? html`<${Vacio} titulo="Nada devuelto" texto="Cuando Gloria devuelva una llamada, aparece aquí con el motivo." />` : html`<div class="sol-list">${l.map((x) => html`
        <div class="sol"><div><div class="who"><${ClienteTxt} codigo=${x.cliente} nombre=${x.cliente_nombre} cat=${x.categoria} /></div>
          <div class="meta">llamada del ${fecha(x.fecha)} · devuelta por ${x.revisado_por_nombre} ${fechaHoraCorta(x.revisado_en)}${x.veces_devuelta > 1 ? ' · ' + x.veces_devuelta + ' veces' : ''}</div>
          <div class="rev-nota" style="margin:8px 0 0">Motivo: ${x.revision_motivo}</div></div>
          <div class="right"><${Btn} variant="gold" sm onClick=${() => navegar('llamadas', { llamada: x.id })}>Corregir y reenviar<//></div></div>`)}</div>`}
    <//>`}<//>`}
    ${tab === 'hoy' && html`<${MisLlamadas} ctx=${ctx} />`}
  <//>`;
}
const fechaHoraCorta = (v) => (v ? fecha(v) + ' ' + hora(v) : '');

function MetaHoy({ ctx }) {
  const c = useCarga(async () => {
    const [fila, meta] = await Promise.all([
      q(sb.from('v_meta_diaria').select('*').eq('monitora_id', ctx.uid).eq('fecha', hoyISO()).maybeSingle()),
      parametro('meta_llamadas_dia', 10)
    ]);
    return { cerradas: fila ? fila.cerradas : 0, cortas: fila ? fila.cortas : 0, devueltas: fila ? fila.devueltas : 0, meta: Number(meta) };
  }, []);
  if (!c.datos) return null;
  const d = c.datos, pct = Math.min(100, Math.round((d.cerradas / (d.meta || 10)) * 100));
  return html`<div class="card"><div class="body"><div class="metabar"><div class="m">
    <b>Meta de hoy</b><div class="barra"><i class=${pct < 100 ? 'baja' : ''} style=${'width:' + pct + '%'}></i></div>
    <div class="n">${d.cerradas} / ${d.meta}</div></div></div>
    ${d.devueltas > 0 && html`<div class="hint">${d.devueltas} devuelta(s) por corregir.</div>`}
  </div></div>`;
}

function Nueva({ ctx, abiertas }) {
  const [cli, setCli] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const rutas = useCarga(() => q(sb.from('monitora_rutas').select('ruta').eq('usuario_id', ctx.uid)), []);
  const misRutas = rutas.datos ? rutas.datos.map((r) => r.ruta) : [];
  const fuera = cli && misRutas.length > 0 && !misRutas.includes(cli.ruta);
  async function iniciar() {
    setOcupado(true);
    try {
      const fila = await accion(() => q(sb.from('llamadas').insert({ cliente: cli.codigo }).select('id').single()));
      ctx.navegar('llamadas', { llamada: fila.id });
    } catch (e) { setOcupado(false); }
  }
  return html`
    ${abiertas > 0 && html`<${Banner} tipo="warn">Tiene ${abiertas} llamada(s) sin cerrar en "En curso".<//>`}
    <${Card} eyebrow="PASO 1" titulo="¿A quién va a llamar?">
      <${BuscadorCliente} onElegir=${setCli} rutasPropias=${misRutas} />
      ${cli && html`<div class="block">
        <div class="dl">
          <div><div class="k">Cliente</div><div class="v"><${ClienteTxt} codigo=${cli.codigo} nombre=${cli.nombre} cat=${cli.categoria} /></div></div>
          <div><div class="k">Categoría · ruta</div><div class="v">${cli.categoria} · ${cli.ruta || '—'} ${fuera ? html`<${Chip} tono="amber">fuera de cartera<//>` : ''}</div></div>
          <div><div class="k">Saldo en sistema</div><div class="v mono">${dinero(cli.saldo_sistema)}</div></div>
          <div><div class="k">Última compra</div><div class="v mono">${fecha(cli.ultima_compra)}</div></div>
        </div>
        ${fuera && html`<div class="hint warn">No es de sus rutas (${misRutas.join(', ')}). Puede registrarla; quedará marcada como fuera de cartera.</div>`}
        <div class="row" style="margin-top:16px">
          <${Btn} onClick=${iniciar} disabled=${ocupado}>${ocupado ? 'Iniciando…' : 'Iniciar llamada'}<//>
          <${Btn} variant="ghost" onClick=${() => setCli(null)}>Cambiar cliente<//>
        </div>
      </div>`}
    <//>
    ${cli && html`<${Historial} cliente=${cli.codigo} saldoHoy=${cli.saldo_sistema} />`}`;
}

function MisLlamadas({ ctx }) {
  const [dia, setDia] = useState(hoyISO());
  const c = useCarga(() => q(sb.from('v_llamadas').select('id, cliente, cliente_nombre, categoria, estado, inicio, revision, fuera_de_cartera, quien_atendio, datos_autorizados')
    .eq('monitora_id', ctx.uid).eq('fecha', dia).order('inicio', { ascending: false })), [dia]);
  return html`<${Card} titulo="Mis llamadas" acciones=${html`<input class="in" type="date" value=${dia} onChange=${(e) => setDia(e.target.value)} />`} flush>
    <${Estado} c=${c}>${(l) => !l.length ? html`<${Vacio} titulo="Sin llamadas ese día" />` : html`<div class="scroll"><table>
      <thead><tr><th>Hora</th><th>Cliente</th><th>Atendió · razón</th><th></th><th>Revisión</th></tr></thead>
      <tbody>${l.map((x) => html`<tr>
        <td class="mono">${hora(x.inicio)}</td><td><${ClienteTxt} codigo=${x.cliente} nombre=${x.cliente_nombre} cat=${x.categoria} />${x.fuera_de_cartera ? html`<div class="sub">fuera de cartera</div>` : ''}</td>
        <td>${x.quien_atendio || '—'}<div class="sub">${razonTxt((x.datos_autorizados || {}).bloques)}</div></td>
        <td>${x.estado === 'abierta' ? html`<${Btn} sm variant="ghost" onClick=${() => ctx.navegar('llamadas', { llamada: x.id })}>Continuar<//>`
          : x.revision === 'confirmada' ? html`<${Btn} sm variant="ghost" onClick=${() => ctx.navegar('llamadas', { llamada: x.id })}>Ver<//>`
          : html`<${Btn} sm variant=${x.revision === 'devuelta' ? 'gold' : 'ghost'} onClick=${() => ctx.navegar('llamadas', { llamada: x.id })}>Editar<//>`}
          ${(x.revision !== 'confirmada' || esSupervision(ctx)) && html` <${BotonEliminar} x=${x} onListo=${c.recargar} />`}</td>
        <td><${Chip} tono=${{ confirmada: 'teal', devuelta: 'red', pendiente: '' }[x.revision]}>${x.estado === 'abierta' ? 'en curso' : x.revision === 'pendiente' ? 'en revisión (editable)' : x.revision}<//></td></tr>`)}</tbody></table></div>`}<//>
  <//>`;
}


// =====================================================================
// Editor de una llamada (abierta o devuelta) — todo manual
// =====================================================================
function Editor({ ctx, id }) {
  const c = useCarga(async () => {
    const ll = await q(sb.from('v_llamadas').select('*').eq('id', id).maybeSingle());
    if (!ll) throw new Error('La llamada no existe o no es suya.');
    const [cli, productos, marcas, actores, bloques, motivos, provArt] = await Promise.all([
      q(sb.from('clientes').select('*').eq('codigo', ll.cliente).single()),
      catalogo('productos'), catalogo('marcas'), catalogo('actores'), catalogo('tipos_bloque'), catalogo('motivos_baja'), catalogo('prov_articulos')
    ]);
    const bajaPrevia = await q(sb.from('bajas_cliente').select('id, estado, llamada_id').eq('cliente', ll.cliente).eq('estado', 'pendiente'));
    // solicitudes ya creadas desde esta llamada (al corregir una devuelta no se repiten)
    const [precioPrevio, creditoPrevio] = await Promise.all([
      ctx.tiene('sol_precio') ? q(sb.from('solicitudes_precio').select('id').eq('llamada_id', id)) : [],
      ctx.tiene('sol_credito') ? q(sb.from('solicitudes_credito').select('id').eq('llamada_id', id)) : []
    ]);
    const uc = await rpc('consumo_cliente', { p_cliente: ll.cliente });   // consumo de 4 semanas (HIST/HISTOLD)
    return { ll, cli, productos, marcas, provArt, actores: actores.filter((a) => a.codigo !== 'DISTHARSA'), bloques, motivos, bajaPrevia, uc,
      yaPrecio: precioPrevio.length > 0, yaCredito: creditoPrevio.length > 0 };
  }, [id]);
  return html`<${Estado} c=${c}>${(d) => html`<${Formulario} key=${d.ll.cliente} ctx=${ctx} d=${d} onRecargar=${c.recargar} />`}<//>`;
}

/* Lo guardado antes (borrador o llamada devuelta) → estado de la pantalla */
function desdeGuardado(ll, cli, uc) {
  const p = ll.datos_autorizados || {};
  // llamada nueva: lo que nos compra arranca con su consumo de 4 semanas (HIST/HISTOLD):
  // la cantidad es lo de 4 semanas, por eso "cada cuánto" arranca en Mensual
  if (!ll.datos_autorizados && ll.estado === 'abierta' && uc && (uc.productos || []).length) {
    p.version = 2;
    p.nos_compra = uc.productos.map((x) => ({ producto: x.producto, cantidad: Number(x.cantidad), frecuencia: 'mensual', unidad: null, precio: x.precio === null ? null : Number(x.precio), de_hist: true }));
  }
  const form = p.form || { quien_atendio: ll.quien_atendio || '', telefono_contacto: ll.telefono_contacto || cli.telefonos || '',
    tercero_nombre: ll.tercero_nombre || '', tercero_relacion: ll.tercero_relacion || '' };
  const saldo = { resp: ll.saldo_respuesta || '', monto: ll.saldo_segun_cliente === null || ll.saldo_segun_cliente === undefined ? null : Number(ll.saldo_segun_cliente),
    motivo: ll.saldo_motivo || '', detalle: ll.saldo_motivo_detalle || '' };
  if (p.version === 2) {
    return { form, saldo, bloques: p.bloques || [], nota: ll.nota_original || '', comentarios: ll.comentarios_cliente || '',
      noNos: !!ll.no_nos_compra, nos: (p.nos_compra || []).map((x) => ({ ...x, _id: nuevoId() })),
      comp: (p.competencia || []).map((x) => ({ ...x, _id: nuevoId() })),
      acc: p.acciones || { precio: false, credito: false, baja: null } };
  }
  // llamadas guardadas con la pantalla anterior (con bot): se reacomodan
  const cons = p.consumo || [];
  return { form, saldo, bloques: p.bloques || [], nota: ll.nota_original || '', comentarios: ll.comentarios_cliente || '',
    noNos: !!ll.no_nos_compra,
    nos: cons.filter((x) => x.nos_compra === true).map((x) => ({ ...filaNos(), producto: x.producto, cantidad: x.cantidad, frecuencia: frecBase(x.frecuencia), unidad: x.unidad, precio: x.precio })),
    comp: cons.filter((x) => x.nos_compra !== true).map((x) => ({ ...filaComp(), proveedor: x.proveedor || '',
      que: x.marca_competencia ? 'm:' + x.marca_competencia : x.producto ? 'p:' + x.producto : '', cantidad: x.cantidad, frecuencia: frecBase(x.frecuencia), unidad: x.unidad, precio: x.precio })),
    acc: p.acciones ? { precio: !!p.acciones.precio, credito: !!p.acciones.credito, baja: p.acciones.baja || null } : { precio: false, credito: false, baja: null } };
}

function Formulario({ ctx, d, onRecargar }) {
  const { ll, cli } = d;
  // (paso 7) la dueña edita mientras la supervisora no confirme; confirmada = solo ver
  const editable = ll.monitora_id === ctx.uid && ll.revision !== 'confirmada';
  const cerradaEnRevision = ll.estado === 'cerrada' && ll.revision === 'pendiente';
  const ini = desdeGuardado(ll, cli, d.uc);
  const [eliminar, setEliminar] = useState(false);
  const [form, setForm] = useState(ini.form);
  const [saldo, setSaldo] = useState(ini.saldo);
  const saldoRef = ll.saldo_al_llamar !== null && ll.saldo_al_llamar !== undefined ? Number(ll.saldo_al_llamar) : Number(cli.saldo_sistema || 0);   // saldo del día en que se llamó
  const [bloques, setBloques] = useState(ini.bloques);
  const [nota, setNota] = useState(ini.nota);
  const [comentarios, setComentarios] = useState(ini.comentarios);
  const [noNos, setNoNos] = useState(ini.noNos);
  const [nos, setNos] = useState(ini.nos);
  const [comp, setComp] = useState(ini.comp);
  const [acc, setAcc] = useState(ini.acc);
  const [ocupado, setOcupado] = useState(false);

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const tieneBloque = (t) => bloques.some((b) => b.tipo === t);
  function toggleBloque(t) {
    setBloques((bs) => (bs.some((b) => b.tipo === t) ? bs.filter((b) => b.tipo !== t) : bs.concat([{ tipo: t, detalle: '' }])));
  }
  const cambiarNos = (fid, c) => setNos((l) => l.map((x) => (x._id === fid ? { ...x, ...c } : x)));
  const cambiarComp = (fid, c) => setComp((l) => l.map((x) => (x._id === fid ? { ...x, ...c } : x)));
  // (paso 21) ventana "Otro": { id de la fila, tipo 'prov' | 'marca' }
  const [ventana, setVentana] = useState(null);
  const [catOtro, setCatOtro] = useState(null);
  useEffect(() => { catalogoOtro().then(setCatOtro).catch(() => {}); }, []);
  const datosOtro = (x, t) => (x.otro_datos || {})[t] || null;
  const conOtro = (x, t, v) => { const o = { ...(x.otro_datos || {}) }; if (v) o[t] = v; else delete o[t]; return Object.keys(o).length ? o : null; };
  function elegirProv(x, v) {
    if (v === 'otro') { cambiarComp(x._id, { proveedor: 'otro', que: x.proveedor === 'otro' ? x.que : '' }); if (!datosOtro(x, 'prov')) setVentana({ id: x._id, tipo: 'prov' }); return; }
    cambiarComp(x._id, { proveedor: v, proveedor_otro: '', que: v && v === x.proveedor ? x.que : '', otro_datos: conOtro(x, 'prov', null) });
  }
  function elegirQue(x, v) {
    if (v === 'otro') { cambiarComp(x._id, { que: 'otro' }); if (!datosOtro(x, 'marca')) setVentana({ id: x._id, tipo: 'marca' }); return; }
    cambiarComp(x._id, { que: v, que_otro: '', otro_datos: conOtro(x, 'marca', null) });
  }
  function cerrarVentana(datos) {
    const x = comp.find((y) => y._id === ventana.id), t = ventana.tipo;
    setVentana(null);
    if (!x) return;
    if (datos) return cambiarComp(x._id, { [t === 'prov' ? 'proveedor_otro' : 'que_otro']: datos.nombre, otro_datos: conOtro(x, t, datos) });
    // canceló sin haber llenado nunca: se quita el "Otro"
    if (!datosOtro(x, t)) cambiarComp(x._id, t === 'prov' ? { proveedor: '', proveedor_otro: '', que: '' } : { que: '', que_otro: '' });
  }
  const noContesto = form.quien_atendio === 'No contestó';
  const telefonos = [cli.telefonos, cli.telefono2].filter(Boolean);

  // ---------------- validación antes de cerrar
  const faltas = [];
  if (!form.quien_atendio) faltas.push('Indique quién atendió');
  if (form.quien_atendio === 'Familiar o tercero' && !form.tercero_nombre.trim()) faltas.push('Nombre del tercero');
  if (!bloques.length) faltas.push('Marque al menos un tipo de gestión');
  bloques.forEach((b) => {
    const t = d.bloques.find((x) => x.codigo === b.tipo);
    if (t && t.requiere_detalle && !b.detalle.trim()) faltas.push('Detalle de "' + t.nombre + '"');
  });
  if (!noContesto) {
    if (!saldo.resp) faltas.push('Confirmación de saldo: elija una opción');
    if (saldo.resp === 'dio_saldo' && saldo.monto === null) faltas.push('Escriba el saldo que dice el cliente');
    const dif = difSaldo(saldo.resp, saldo.monto, saldoRef);
    if (dif !== null && Math.abs(dif) >= 0.01) {
      if (!saldo.motivo) faltas.push('El saldo no cuadra con el sistema: elija el motivo de la diferencia');
      else if (MOTIVO_DETALLE.includes(saldo.motivo) && !saldo.detalle.trim()) faltas.push('Explique en una línea el motivo de la diferencia de saldo');
    }
    if (!noNos && !nos.length) faltas.push('Registre lo que nos compra o marque "No nos compra nada"');
    if (!noNos) nos.forEach((x, i) => { if (!x.producto) faltas.push(`Nos compra, fila ${i + 1}: elija el producto`); if (!frecOk(x.frecuencia)) faltas.push(`Nos compra, fila ${i + 1}: cada cuánto compra`); });
    comp.forEach((x, i) => {
      if (!x.proveedor || (x.proveedor === 'otro' && !x.proveedor_otro.trim())) faltas.push(`Competencia, fila ${i + 1}: a quién le compra`);
      else if (x.proveedor === 'otro' && !otroCompleto(datosOtro(x, 'prov'), 'prov')) faltas.push(`Competencia, fila ${i + 1}: llene los datos del proveedor nuevo`);
      if (!x.que || (x.que === 'otro' && !x.que_otro.trim())) faltas.push(`Competencia, fila ${i + 1}: qué le compra`);
      else if (x.que === 'otro' && !otroCompleto(datosOtro(x, 'marca'), 'marca')) faltas.push(`Competencia, fila ${i + 1}: llene los datos de la marca nueva`);
      if (!frecOk(x.frecuencia)) faltas.push(`Competencia, fila ${i + 1}: cada cuánto compra`);
    });
  }
  if (acc.baja) {
    const m = d.motivos.find((x) => x.codigo === acc.baja.motivo);
    if (!m) faltas.push('Motivo de la baja');
    else if (m.requiere_detalle && !(acc.baja.detalle || '').trim()) faltas.push('Detalle de la baja');
  }

  function datos() {
    const nosFinal = noContesto || noNos ? [] : nos;
    const compFinal = noContesto ? [] : comp;
    const consumo = nosFinal.map((x) => ({ producto: x.producto, nos_compra: true, cantidad: x.cantidad, frecuencia: x.frecuencia ? x.frecuencia.trim() : null, unidad: x.unidad, precio: x.precio }))
      .concat(compFinal.map((x) => ({
        nos_compra: false,
        proveedor: x.proveedor && x.proveedor !== 'otro' ? x.proveedor : null,
        proveedor_otro: x.proveedor === 'otro' ? x.proveedor_otro : null,
        marca_competencia: x.que.startsWith('m:') ? x.que.slice(2) : null,
        producto: x.que.startsWith('p:') ? x.que.slice(2) : null,
        marca_otra: x.que === 'otro' ? x.que_otro : null,
        cantidad: x.cantidad, frecuencia: x.frecuencia ? x.frecuencia.trim() : null, unidad: x.unidad, precio: x.precio })));
    const limpia = (l) => l.map(({ _id, ...x }) => x);
    return {
      ...form, nota_original: nota, comentarios_cliente: '', no_nos_compra: !noContesto && noNos,
      saldo_respuesta: noContesto ? null : saldo.resp || null,
      saldo_segun_cliente: !noContesto && saldo.resp === 'dio_saldo' ? saldo.monto : null,
      saldo_motivo: !noContesto && saldo.motivo ? saldo.motivo : null,
      saldo_motivo_detalle: !noContesto && saldo.motivo ? saldo.detalle.trim() || null : null,
      datos_autorizados: { version: 2, form, bloques, nos_compra: limpia(nosFinal), competencia: limpia(compFinal), acciones: acc },
      bloques, consumo,
      baja: acc.baja && !d.bajaPrevia.length ? acc.baja : null
    };
  }
  async function guardar(cerrar) {
    setOcupado(true);
    try {
      const r = await accion(() => rpc('guardar_llamada', { p_llamada: ll.id, p_datos: datos(), p_cerrar: cerrar }),
        cerrar ? (ll.revision === 'devuelta' ? 'Llamada corregida y reenviada a revisión' : cerradaEnRevision ? 'Cambios guardados' : 'Llamada cerrada') : 'Borrador guardado');
      if (!cerrar) { setOcupado(false); return; }
      const bloque = r.bloques && r.bloques[0] ? r.bloques[0].id : '';
      const base = { llamada: ll.id, bloque, cliente: ll.cliente };
      const pPrecio = acc.precio && !d.yaPrecio, pCredito = acc.credito && !d.yaCredito;
      if (pPrecio && ctx.tiene('sol_precio')) return ctx.navegar('sol-precio', { ...base, luego: pCredito && ctx.tiene('sol_credito') ? 'credito' : '' });
      if (pCredito && ctx.tiene('sol_credito')) return ctx.navegar('sol-credito', base);
      if (ll.revision === 'devuelta') return ctx.navegar('llamadas', { tab: 'devueltas' });
      if (cerradaEnRevision) return ctx.navegar('llamadas', { tab: 'hoy' });
      ctx.navegar('llamadas', { tab: 'nueva' });
    } catch (e) { setOcupado(false); }
  }

  if (!editable) return html`<${VistaLlamada} ctx=${ctx} d=${d} ini=${ini} saldoRef=${saldoRef} />`;
  const otroBloque = (t) => (d.bloques.find((x) => x.codigo === t) || {});
  return html`<${Pagina} titulo=${html`<${TituloCli} nombre=${cli.nombre} />`}>
    ${ll.revision === 'devuelta' && html`<${Banner} tipo="error"><b>Devuelta por ${ll.revisado_por_nombre}:</b> ${ll.revision_motivo}<br/>Corrija y pulse "Corregir y reenviar".<//>`}
    ${cerradaEnRevision && html`<${Banner} tipo="info">Esta llamada ya está cerrada y espera la revisión de la supervisora. Puede corregirla hasta que la confirme.<//>`}
    ${ll.fuera_de_cartera && html`<${Banner} tipo="warn">Cliente fuera de su cartera: la llamada queda marcada.<//>`}
    <div class="llamada-cols"><div class="llamada-main">
    <div class="stats">
      <${FichaCliente} codigo=${cli.codigo} cat=${cli.categoria} ruta=${cli.ruta} nombre=${cli.nombre} />
      <${StatC} k="Saldo en sistema" v=${dinero(cli.saldo_sistema)} />
      <${StatC} k="Límite de crédito" v=${dinero(cli.limite_credito)} />
      <${StatC} k="Última compra" v=${fecha(cli.ultima_compra)} />
      <${StatC} k="Teléfonos" v=${telefonos.join(' · ') || '—'} />
    </div>
    <${FacturasCliente} ctx=${ctx} cliente=${cli.codigo} />

    <${Card} eyebrow="1" titulo="Contacto y gestión">
      <div class="grid">
        <${Campo} label="¿A qué teléfono llamó?">
          <input class="in mono" list="tels-cliente" value=${form.telefono_contacto} onInput=${(e) => set('telefono_contacto')(e.target.value)} />
          <datalist id="tels-cliente">${telefonos.map((t) => html`<option value=${t} />`)}</datalist>
        <//>
        <${Campo} label="¿Quién atendió?" req><${Seg} opciones=${ATENDIO} valor=${form.quien_atendio} onChange=${set('quien_atendio')} mal=${!form.quien_atendio} /><//>
        ${form.quien_atendio === 'Familiar o tercero' && html`
          <${Campo} label="Nombre del tercero" req><input class="in" value=${form.tercero_nombre} onInput=${(e) => set('tercero_nombre')(e.target.value)} /><//>
          <${Campo} label="Relación"><input class="in" value=${form.tercero_relacion} onInput=${(e) => set('tercero_relacion')(e.target.value)} /><//>`}
      </div>
      <div class="block">
        <div class="k" style="font-size:10.5px;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);font-weight:600;margin-bottom:7px">Tipo de gestión *</div>
        <div class="toggles">
          ${d.bloques.map((b) => html`<button class=${tieneBloque(b.codigo) ? 'on' : ''} onClick=${() => toggleBloque(b.codigo)}>${b.nombre}</button>`)}
        </div>
        ${bloques.filter((b) => otroBloque(b.tipo).requiere_detalle).map((b) => html`
          <${Campo} cls="block" label=${'Detalle de "' + otroBloque(b.tipo).nombre + '"'} req>
            <input class=${'in' + (!b.detalle.trim() ? ' bad' : '')} value=${b.detalle}
              onInput=${(e) => setBloques((bs) => bs.map((x) => (x.tipo === b.tipo ? { ...x, detalle: e.target.value } : x)))} />
          <//>`)}
      </div>
    <//>

    ${noContesto ? html`<${Banner} tipo="info">No contestó: no se piden compras ni saldo. Marque el tipo de gestión, anote lo necesario y cierre.<//>` : html`
    <${Card} eyebrow="2" titulo="Confirmación de saldo">
      <${SaldoConf} saldo=${saldo} setSaldo=${setSaldo} saldoRef=${saldoRef} />
    <//>
    <${Card} eyebrow="3" titulo="Lo que nos compra a nosotros"
      acciones=${!noNos && html`<${Btn} sm variant="ghost" onClick=${() => setNos((l) => l.concat([filaNos()]))}>+ Agregar producto<//>`}>
      <label class=${'nonos' + (noNos ? ' on' : '')}><input type="checkbox" checked=${noNos}
        onChange=${(e) => setNoNos(e.target.checked)} /> No nos compra nada</label>
      ${noNos && nos.length > 0 && html`<div class="hint warn">Las ${nos.length} fila(s) escritas no se guardarán mientras esté marcado "No nos compra nada".</div>`}
      ${d.uc ? html`<div class="uc-info">Última compra: <b>${fecha(d.uc.ultima_fecha)}</b>${(d.uc.ultimas_facturas || []).length ? ' · factura ' + d.uc.ultimas_facturas.join(', ') : ''}.
        <span class="uc-det">${d.uc.modo === 'reciente' ? 'Consumo de las últimas 4 semanas' : 'No ha comprado en las últimas 4 semanas: consumo de las 4 semanas antes de su última compra'},
        del ${fecha(d.uc.desde)} al ${fecha(d.uc.hasta)} (${d.uc.facturas} ${d.uc.facturas === 1 ? 'factura' : 'facturas'}). Precio con IVA de su factura más reciente.
        ${nos.some((x) => x.de_hist) ? ' Se llenó solo: confirme con el cliente cantidades y cada cuánto.' : ''}</span>
        ${d.uc.corte < hoyISO() ? html`<span class="uc-det muted">Ventas cargadas hasta el ${fecha(d.uc.corte)}.</span>` : ''}</div>`
      : html`<div class="uc-info">Sin compras en HIST/HISTOLD para este cliente.</div>`}
      ${!noNos && !nos.length && html`<div class="muted small">Sin productos. Pulse "+ Agregar producto" o marque "No nos compra nada".</div>`}
      ${!noNos && nos.map((x, i) => html`<div class="compra-fila" key=${x._id}>
        <${Campo} label=${'Producto ' + (i + 1)}><${SelProducto} valor=${x.producto} productos=${d.productos} amb=${!x.producto} onChange=${(v) => cambiarNos(x._id, { producto: v })} /><//>
        <${Campo} label="Cantidad"><${NumIn} cls="in mono" valor=${x.cantidad ?? ''} onNum=${(n) => cambiarNos(x._id, { cantidad: n })} /><//>
        <${Campo} label="Cada cuánto"><${FrecIn} valor=${x.frecuencia} amb=${!frecOk(x.frecuencia)} onChange=${(v) => cambiarNos(x._id, { frecuencia: v })} /><//>
        <${Campo} label="Precio ($)"><${NumIn} cls="in mono" valor=${x.precio ?? ''} onNum=${(n) => cambiarNos(x._id, { precio: n })} /><//>
        <${Btn} sm variant="ghost" style="height:38px" title="Quitar fila" onClick=${() => setNos((l) => l.filter((y) => y._id !== x._id))}>×<//>
      </div>`)}
    <//>

    <${Card} eyebrow="4" titulo="A quién le compra (competencia)"
      acciones=${html`<${Btn} sm variant="ghost" onClick=${() => setComp((l) => l.concat([filaComp()]))}>+ Agregar proveedor<//>`}>
      ${!comp.length && html`<div class="muted small">Si le compra a otro proveedor, pulse "+ Agregar proveedor" (una fila por cada uno).</div>`}
      ${comp.map((x, i) => html`<div class="compra-fila comp" key=${x._id}>
        <${Campo} label=${'Proveedor ' + (i + 1)}>
          <${Combo} amb=${!x.proveedor} valor=${x.proveedor} placeholder="Escriba a quién le compra" label="Proveedor"
            opciones=${d.actores.map((a) => ({ v: a.codigo, t: a.nombre || a.codigo })).concat([{ v: 'otro', t: 'Otro (escribir)' }])}
            onChange=${(v) => elegirProv(x, v)} />
          ${x.proveedor === 'otro' && html`<${ResumenOtro} o=${datosOtro(x, 'prov')} tipo="prov" cat=${catOtro} onEditar=${() => setVentana({ id: x._id, tipo: 'prov' })} />`}
        <//>
        <${Campo} label="Qué le compra">
          <${Combo} amb=${!x.que && !!x.proveedor} disabled=${!x.proveedor} valor=${x.que} label="Qué le compra"
            placeholder=${x.proveedor ? 'Escriba el artículo' : 'Elija primero el proveedor'}
            opciones=${opcionesQue(d, x)} onChange=${(v) => elegirQue(x, v)} />
          ${x.que === 'otro' && html`<${ResumenOtro} o=${datosOtro(x, 'marca')} tipo="marca" cat=${catOtro} onEditar=${() => setVentana({ id: x._id, tipo: 'marca' })} />`}
        <//>
        <${Campo} label="Cantidad"><${NumIn} cls="in mono" valor=${x.cantidad ?? ''} onNum=${(n) => cambiarComp(x._id, { cantidad: n })} /><//>
        <${Campo} label="Cada cuánto"><${FrecIn} valor=${x.frecuencia} amb=${!frecOk(x.frecuencia)} onChange=${(v) => cambiarComp(x._id, { frecuencia: v })} /><//>
        <${Campo} label="Precio ($)"><${NumIn} cls="in mono" valor=${x.precio ?? ''} onNum=${(n) => cambiarComp(x._id, { precio: n })} /><//>
        <${Btn} sm variant="ghost" style="height:38px" title="Quitar fila" onClick=${() => setComp((l) => l.filter((y) => y._id !== x._id))}>×<//>
      </div>`)}
    <//>`}

    <${Card} eyebrow="5" titulo="Notas de la llamada">
      <textarea class="in nota-in" placeholder="Lo que habló con el cliente: comentarios, quejas, pedidos, avisos" value=${nota} onInput=${(e) => setNota(e.target.value)}></textarea>
    <//>

    <${Card} eyebrow="OPCIONAL" titulo="Después de cerrar">
      <div class="stack" style="gap:10px">
        <div class="hint" style="margin-top:0">Nada se abre solo: marque únicamente lo que usted decida tramitar.</div>
        ${ctx.tiene('sol_precio') && html`<label class="check"><input type="checkbox" checked=${acc.precio} disabled=${d.yaPrecio} onChange=${(e) => setAcc({ ...acc, precio: e.target.checked })} /> Hacer solicitud de precio ${d.yaPrecio ? html`<span class="small muted">(ya enviada desde esta llamada)</span>` : ''}</label>`}
        ${ctx.tiene('sol_credito') && html`<label class="check"><input type="checkbox" checked=${acc.credito} disabled=${d.yaCredito} onChange=${(e) => setAcc({ ...acc, credito: e.target.checked })} /> Hacer solicitud de crédito ${d.yaCredito ? html`<span class="small muted">(ya enviada desde esta llamada)</span>` : ''}</label>`}
        <label class="check"><input type="checkbox" checked=${!!acc.baja} disabled=${d.bajaPrevia.length > 0}
          onChange=${(e) => setAcc({ ...acc, baja: e.target.checked ? { motivo: '', detalle: '' } : null })} /> Reportar baja de cliente
          ${d.bajaPrevia.length > 0 && html`<span class="small muted"> (ya hay una baja pendiente)</span>`}</label>
        ${acc.baja && html`<div class="grid" style="width:100%">
          <${Campo} label="Motivo" req><${Combo} bad=${!acc.baja.motivo} valor=${acc.baja.motivo} placeholder="Escriba el motivo" label="Motivo"
            opciones=${d.motivos.map((m) => ({ v: m.codigo, t: m.nombre }))} onChange=${(v) => setAcc({ ...acc, baja: { ...acc.baja, motivo: v } })} /><//>
          <${Campo} label="Detalle" req=${(d.motivos.find((m) => m.codigo === acc.baja.motivo) || {}).requiere_detalle}>
            <input class="in" value=${acc.baja.detalle} onInput=${(e) => setAcc({ ...acc, baja: { ...acc.baja, detalle: e.target.value } })} /><//>
        </div>`}
      </div>
    <//>

    ${faltas.length > 0 && html`<${Banner} tipo="warn"><b>Antes de cerrar:</b> ${faltas.join(' · ')}<//>`}
    <div class="actions">
      <${Btn} onClick=${() => guardar(true)} disabled=${ocupado || faltas.length > 0}>${ll.revision === 'devuelta' ? 'Corregir y reenviar' : cerradaEnRevision ? 'Guardar cambios' : 'Cerrar llamada'}<//>
      ${ll.estado === 'abierta' && html`<${Btn} variant="ghost" onClick=${() => guardar(false)} disabled=${ocupado}>Guardar borrador<//>`}
      <${Btn} variant="ghost" onClick=${() => ctx.navegar('llamadas', { tab: ll.estado === 'abierta' ? 'curso' : ll.revision === 'devuelta' ? 'devueltas' : 'hoy' })}>Salir sin guardar<//>
      <span style="flex:1"></span>
      <${Btn} variant="danger" onClick=${() => setEliminar(true)}>Eliminar llamada<//>
    </div>
    ${ventana && (() => { const x = comp.find((y) => y._id === ventana.id) || {};
      return html`<${ModalOtro} tipo=${ventana.tipo} inicial=${datosOtro(x, ventana.tipo) || { nombre: ventana.tipo === 'prov' ? x.proveedor_otro || '' : x.que_otro || '' }}
        proveedor=${ventana.tipo === 'marca' ? (x.proveedor === 'otro' ? x.proveedor_otro : (d.actores.find((a) => a.codigo === x.proveedor) || {}).nombre) : ''}
        onAceptar=${cerrarVentana} onCancelar=${() => cerrarVentana(null)} />`; })()}
    ${eliminar && html`<${ModalEliminar} tipo="llamada" id=${ll.id} que="esta llamada" cambiarCliente
      onCancelar=${() => setEliminar(false)} onListo=${(r) => { setEliminar(false); if (r === 'cambiado') onRecargar(); else ctx.navegar('llamadas', { tab: 'hoy' }); }} />`}
    </div>
    <aside class="llamada-hist"><${Historial} cliente=${cli.codigo} actual=${ll.id} saldoHoy=${cli.saldo_sistema} /></aside>
    </div>
  <//>`;
}
const StatC = ({ k, v }) => html`<div class="stat"><div class="k">${k}</div><div class="v" style="font-size:18px">${v}</div></div>`;
const SelUnidad = ({ valor, onChange }) => html`<select class="in" value=${valor || ''} onChange=${(e) => onChange(e.target.value || null)}>
  <option value="">—</option>${UNIDADES.map((u) => html`<option value=${u}>${u}</option>`)}</select>`;

// =====================================================================
// Paso 7: confirmación de saldo, historial del cliente y vista de solo lectura
// =====================================================================
// (paso 18) facturas de crédito con saldo (del estado de cuenta de Diana), vencidas en rojo
function FacturasCliente({ ctx, cliente }) {
  const c = useCarga(() => rpc('facturas_pendientes', { p_cliente: cliente }).catch(() => []), [cliente]);
  const l = c.datos || [];
  if (!l.length) return null;
  const tot = l.reduce((s, x) => s + Number(x.saldo), 0), venc = l.filter((x) => x.dias_vencida > 0);
  return html`<${Card} eyebrow="ESTADO DE CUENTA" titulo=${'Facturas de crédito pendientes: ' + dinero(tot)}
      acciones=${ctx.tiene('abonos') && html`<${Btn} sm variant="ghost" onClick=${() => ctx.navegar('abonos', { cliente })}>Registrar abono<//>`}>
    ${venc.length > 0 && html`<${Banner} tipo="error">${venc.length} factura(s) vencida(s) por ${dinero(venc.reduce((s, x) => s + Number(x.saldo), 0))}<//>`}
    <div class="scroll facturas-llamada"><table><thead><tr><th>Factura</th><th>Fecha</th><th>Vence</th><th class="num">Saldo</th></tr></thead>
      <tbody>${l.map((x) => html`<tr><td class="mono">${x.documento}</td><td class="mono">${fecha(x.fecha)}</td>
        <td class=${'mono' + (x.dias_vencida > 0 ? ' vencida' : '')}>${fecha(x.vence)}${x.dias_vencida > 0 ? ' · ' + x.dias_vencida + ' días' : ''}</td>
        <td class="num mono">${dinero(x.saldo)}</td></tr>`)}</tbody></table></div>
  <//>`;
}
// (paso 17) razón de la llamada (tipo de gestión) con su nombre, no el código interno
const RAZON = { atencion: 'Atención', bajo_consumo: 'Bajo consumo', cobro: 'Cobro', seguimiento: 'Seguimiento', reactivacion: 'Reactivación', otro: 'Otro' };
let razonCat = null;
catalogo('tipos_bloque').then((l) => { razonCat = Object.fromEntries((l || []).map((t) => [t.codigo, t.nombre])); }).catch(() => {});
export const nombreRazon = (t) => (razonCat && razonCat[t]) || RAZON[t] || t;
export const razonTxt = (bloques) => (bloques || []).map((b) => nombreRazon(b.tipo) + (b.detalle ? ' (' + b.detalle + ')' : '')).join(' · ');
export const Razon = ({ bloques }) => !(bloques || []).length ? html`<span class="muted">—</span>`
  : html`${bloques.map((b) => html`<span class="razon">${nombreRazon(b.tipo)}</span>${b.detalle ? html`<span class="small">${b.detalle} </span>` : ''}`)}`;
const SALDO_OPC = [{ v: 'dio_saldo', l: 'Dio un saldo' }, { v: 'contado', l: 'Contado' }, { v: 'credito_cero', l: 'Crédito, saldo 0' }, { v: 'no_sabe', l: 'No sabe' }, { v: 'no_pregunto', l: 'No se preguntó' }];
// (paso 16) lo que el cliente dice que debe: dio un saldo = ese monto; contado o crédito en 0 = $0; no sabe / no se preguntó = sin dato
export function saldoCliente(resp, monto) {
  if (resp === 'dio_saldo') return monto === null || monto === undefined || monto === '' ? null : Number(monto);
  if (resp === 'contado' || resp === 'credito_cero') return 0;
  return null;
}
export function difSaldo(resp, monto, sistema) {
  const c = saldoCliente(resp, monto);
  if (c === null || sistema === null || sistema === undefined) return null;
  return Math.round((c - Number(sistema)) * 100) / 100;
}
export const MOTIVO_SALDO = [{ v: 'no_se_acordaba', l: 'No se acordaba' }, { v: 'pago_no_aplicado', l: 'Pago no aplicado' },
  { v: 'posible_robo', l: 'Posible robo o desvío' }, { v: 'otro', l: 'Otro' }];
const MOTIVO_DETALLE = ['posible_robo', 'otro'];
export const etiquetaMotivo = (m) => (MOTIVO_SALDO.find((x) => x.v === m) || {}).l || m || '';
function Diferencia({ dif }) {
  if (dif === null || dif === undefined) return null;
  if (Math.abs(dif) < 0.01) return html`<${Chip} tono="teal">Cuadra con el sistema<//>`;
  return html`<${Chip} tono="red">${dif > 0 ? 'Cliente dice ' + dinero(dif) + ' más' : 'Cliente dice ' + dinero(-dif) + ' menos'}<//>`;
}
function SaldoConf({ saldo, setSaldo, saldoRef }) {
  const dif = difSaldo(saldo.resp, saldo.monto, saldoRef);
  const hayDif = dif !== null && Math.abs(dif) >= 0.01;
  const pideDet = MOTIVO_DETALLE.includes(saldo.motivo);
  return html`<div class="saldo-conf">
    <div class="saldo-sis"><div class="k">Saldo en sistema</div><div class="v mono">${dinero(saldoRef)}</div></div>
    <div>
      <label class="lbl">¿Qué saldo dice el cliente? <span class="req">*</span></label>
      <${Seg} opciones=${SALDO_OPC} valor=${saldo.resp} mal=${!saldo.resp} onChange=${(v) => setSaldo((s) => ({ ...s, resp: v }))} />
      <div class="hint">Pregúntele cuánto cree que debe, sin decirle antes la cifra del sistema.</div>
    </div>
    ${saldo.resp === 'dio_saldo' && html`<div>
      <label class="lbl">Saldo según el cliente ($) <span class="req">*</span></label>
      <${NumIn} cls=${'in mono' + (saldo.monto === null ? ' bad' : '')} valor=${saldo.monto ?? ''} onNum=${(n) => setSaldo((s) => ({ ...s, monto: n }))} />
    </div>`}
    ${dif !== null && html`<div><${Diferencia} dif=${dif} /></div>`}
    ${hayDif && html`<div class="saldo-motivo">
      <label class="lbl">¿Por qué no cuadra? <span class="req">*</span></label>
      <${Seg} opciones=${MOTIVO_SALDO} valor=${saldo.motivo} mal=${!saldo.motivo} onChange=${(v) => setSaldo((s) => ({ ...s, motivo: v }))} />
      ${saldo.motivo && html`<div style="margin-top:8px">
        <label class="lbl">Detalle en una línea ${pideDet ? html`<span class="req">*</span>` : html`<span class="muted">(opcional)</span>`}</label>
        <input class=${'in' + (pideDet && !saldo.detalle.trim() ? ' bad' : '')} maxlength="200" value=${saldo.detalle}
          placeholder=${saldo.motivo === 'posible_robo' ? 'Ej.: dice que le pagó $150 al vendedor el lunes' : ''}
          onInput=${(e) => setSaldo((s) => ({ ...s, detalle: e.target.value }))} />
        ${saldo.motivo === 'posible_robo' && html`<div class="hint">Al cerrar, le llega un aviso inmediato a la supervisora y a gerencia.</div>`}
      </div>`}
    </div>`}
  </div>`;
}
/* (paso 16) siempre los dos datos: sistema al llamar y lo que dijo el cliente, más la diferencia y su motivo */
export function textoSaldo(h) {
  const r = h.saldo_respuesta;
  if (!r) return '';
  const sis = h.saldo_al_llamar === null || h.saldo_al_llamar === undefined ? null : Number(h.saldo_al_llamar);
  const cli = saldoCliente(r, h.saldo_segun_cliente);
  const dif = difSaldo(r, h.saldo_segun_cliente, sis);
  const que = { dio_saldo: 'dio saldo', contado: 'contado', credito_cero: 'crédito, saldo 0', no_sabe: 'no supo su saldo', no_pregunto: 'no se preguntó' }[r] || r;
  return html`<span class="saldo-txt">Sistema <span class="mono">${sis === null ? '—' : dinero(sis)}</span> · Cliente <b class="mono">${cli === null ? '—' : dinero(cli)}</b> <span class="muted">(${que})</span>
    ${dif !== null && html` <${Diferencia} dif=${dif} />`}
    ${h.saldo_motivo && html`<span class="saldo-mot"> Motivo: <b>${etiquetaMotivo(h.saldo_motivo)}</b>${h.saldo_motivo_detalle ? ' · ' + h.saldo_motivo_detalle : ''}</span>`}</span>`;
}
/* Historial: lo único que se ve de llamadas anteriores es el resumen de la supervisora */
export function Historial({ cliente, actual, saldoHoy }) {
  const c = useCarga(() => rpc('historial_cliente', { p_cliente: cliente, p_limite: 15 }), [cliente]);
  return html`<section class="card hist-card">
    <header><div><div class="eyebrow">HISTORIAL DEL CLIENTE</div><h3>Llamadas anteriores</h3></div></header>
    <div class="body flush"><${Estado} c=${c}>${(l) => html`${histNuevas(l, actual)}<${HistAntes} cliente=${cliente} abrir=${!l.some((h) => h.id !== actual)} />`}<//></div>
  </section>`;
}
/* (paso 14) llamadas de antes del sistema (Excel), plegadas, de la más reciente a la más vieja */
function HistAntes({ cliente, abrir }) {
  const [abierto, setAbierto] = useState(!!abrir);
  const c = useCarga(() => q(sb.from('llamadas_historicas').select('id, fecha, quien, texto').eq('cliente', cliente)
    .order('fecha', { ascending: false, nullsFirst: false }).limit(500)), [cliente]);
  if (!c.datos || !c.datos.length) return null;
  const l = c.datos;
  return html`<div class="hist-antes">
    <button class="linkbtn hist-antes-btn" onClick=${() => setAbierto(!abierto)}>${abierto ? '▾' : '▸'} Antes del sistema (${l.length})</button>
    ${abierto && html`<div class="hist-lista">${l.map((h) => html`<div class="hist-item" key=${'h' + h.id}>
      <div class="hist-top"><b>${h.fecha ? fecha(h.fecha) : 'sin fecha'}</b>${h.quien ? html` · <span class="muted">${h.quien}</span>` : ''} <span class="chip-hist">histórica</span></div>
      <div class="hist-resumen">${h.texto}</div></div>`)}</div>`}
  </div>`;
}
function histNuevas(l, actual) {
  {
      const otras = l.filter((h) => h.id !== actual);
      if (!otras.length) return html`<div class="empty" style="padding:22px 16px">Sin llamadas en el sistema todavía.</div>`;
      return html`<div class="hist-lista">${otras.map((h) => html`<div class="hist-item" key=${h.id}>
        <div class="hist-top"><b>${fecha(h.fecha)}</b> <span class="muted">${hora(h.inicio)}</span> · ${h.propia ? 'usted' : h.monitora}
          ${h.quien_atendio && h.quien_atendio !== 'Cliente' ? html` · <span class="muted">${h.quien_atendio}</span>` : ''}</div>
        ${h.revision === 'confirmada'
          ? html`<div class="hist-resumen">${h.resumen}</div>`
          : html`<div class="hist-pend">${h.revision === 'devuelta' ? 'Devuelta para corregir' : 'En revisión'}: la supervisora aún no deja el resumen.</div>`}
        ${h.saldo_respuesta && html`<div class="hist-saldo">${textoSaldo(h)}</div>`}
      </div>`)}</div>`;
  }
}
/* Llamada confirmada: solo lectura */
function VistaLlamada({ ctx, d, ini, saldoRef }) {
  const { ll, cli } = d;
  const prod = (cod) => { const p = d.productos.find((x) => x.codigo === cod); return p ? p.codigo + ' · ' + p.nombre : cod || '—'; };
  const actor = (cod) => { const a = d.actores.find((x) => x.codigo === cod); return a ? a.nombre || a.codigo : cod || '—'; };
  const nomBloque = (t) => (d.bloques.find((x) => x.codigo === t) || {}).nombre || t;
  const propia = ll.monitora_id === ctx.uid;
  return html`<${Pagina} titulo=${html`<${TituloCli} nombre=${cli.nombre} />`} texto=${`Llamada del ${fecha(ll.fecha)} ${hora(ll.inicio)} · ${ll.monitora_nombre}`}>
    <div class="stats"><${FichaCliente} codigo=${cli.codigo} cat=${cli.categoria} ruta=${cli.ruta} nombre=${cli.nombre} /></div>
    <${Banner} tipo=${ll.revision === 'confirmada' ? 'ok' : 'warn'}>${ll.revision === 'confirmada'
      ? html`Confirmada por <b>${ll.revisado_por_nombre}</b> el ${fecha(ll.revisado_en)}: ya no se puede editar, solo ver.`
      : propia ? 'Esta llamada no se puede editar.' : 'Esta llamada es de otra monitora: solo se puede ver.'}<//>
    <div class="llamada-cols"><div class="llamada-main">
    ${ll.resumen_supervisora && html`<${Card} eyebrow="SUPERVISORA" titulo="Resumen para la próxima llamada"><div class="hist-resumen" style="margin:0">${ll.resumen_supervisora}</div><//>`}
    <${Card} titulo="Lo que se registró">
      <div class="dl">
        <div><div class="k">Atendió</div><div class="v">${ll.quien_atendio || '—'}${ll.tercero_nombre ? ' · ' + ll.tercero_nombre : ''}</div></div>
        <div><div class="k">Teléfono</div><div class="v mono">${ll.telefono_contacto || '—'}</div></div>
        <div><div class="k">Razón de la llamada</div><div class="v">${ini.bloques.map((b) => nomBloque(b.tipo) + (b.detalle ? ' (' + b.detalle + ')' : '')).join(' · ') || '—'}</div></div>
        <div><div class="k">Saldo</div><div class="v">${textoSaldo({ ...ll, saldo_al_llamar: saldoRef }) || '—'}</div></div>
      </div>
      ${ll.quien_atendio !== 'No contestó' && html`<div class="block">
        <div class="k lbl">Nos compra</div>
        ${ll.no_nos_compra ? html`<div>No nos compra nada.</div>` : !ini.nos.length ? html`<div class="muted">—</div>` : html`<ul class="vista-lista">${ini.nos.map((x) => html`<li>${prod(x.producto)} · ${num(x.cantidad)} · ${etiquetaFrec(x.frecuencia)}${x.precio ? ' · ' + dinero(x.precio) : ''}</li>`)}</ul>`}
        <div class="k lbl" style="margin-top:12px">Competencia</div>
        ${!ini.comp.length ? html`<div class="muted">—</div>` : html`<ul class="vista-lista">${ini.comp.map((x) => html`<li>${x.proveedor === 'otro' ? x.proveedor_otro : actor(x.proveedor)} · ${x.que === 'otro' ? x.que_otro : x.que.startsWith('p:') ? prod(x.que.slice(2)) : x.que.slice(2)} · ${num(x.cantidad)} · ${etiquetaFrec(x.frecuencia)}${x.precio ? ' · ' + dinero(x.precio) : ''}</li>`)}</ul>`}
      </div>`}
      ${ll.nota_original && html`<div class="block"><div class="k lbl">Notas de la llamada</div><div class="nota-vista">${ll.nota_original}</div></div>`}
    <//>
    <div class="actions"><${Btn} variant="ghost" onClick=${() => ctx.navegar('llamadas', { tab: 'hoy' })}>Volver<//></div>
    </div>
    <aside class="llamada-hist"><${Historial} cliente=${cli.codigo} actual=${ll.id} /></aside></div>
  <//>`;
}

/* (paso 8) eliminar o corregir el cliente desde las listas */
function BotonEliminar({ x, onListo }) {
  const [abrir, setAbrir] = useState(false);
  return html`<${Btn} sm variant="ghost" title="Eliminar o cambiar el cliente" onClick=${() => setAbrir(true)}>Eliminar<//>
    ${abrir && html`<${ModalEliminar} tipo="llamada" id=${x.id} que=${'la llamada a ' + x.cliente_nombre} cambiarCliente
      onCancelar=${() => setAbrir(false)} onListo=${() => { setAbrir(false); onListo(); }} />`}`;
}
