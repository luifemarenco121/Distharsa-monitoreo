// Módulo CRÉDITO: solicitud (sol_credito) donde la monitora digita el saldo
// actual; las compras del MES CALENDARIO ANTERIOR las calcula el servidor desde
// facturas_hist (HIST/HISTOLD, paso 23) y la rotación = compras / saldo
// también (no editable; saldo 0 = "sin saldo"). Productos,
// fecha de salida del pedido, monto y plazo. Bandeja de resolución
// (aut_credito) con reglas de monto/mora y bloqueo de autoaprobación.
import {
  html, useState, useEffect, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Estado, useCarga, accion, Seg,
  BuscadorCliente, SelProducto, Combo, dinero, num, fecha, fechaHora, aNum, UNIDADES, ModalTexto
, NumIn, BotonEliminar, esSupervision, ClienteTxt } from '../ui.js';
import { sb, q, rpc, catalogo, hoyISO } from '../supabase-client.js';

const TONO = { pendiente: 'amber', aprobada: 'teal', rechazada: 'red', anulada: '' };
const NIVEL = { monitora: 1, supervisora: 2, gerencia: 3 };
/* (paso 13) con saldo 0 la monitora dice qué tipo de crédito es; lo ve quien autoriza */
const TIPO_CRED = [{ v: 'nuevo', l: 'Crédito nuevo' }, { v: 'ya_compra', l: 'Ya nos compra a crédito' }];
export const tipoCredTxt = (t) => (TIPO_CRED.find((x) => x.v === t) || {}).l || '';

/* Misma fórmula que priv.rotacion_de en el servidor (que es la que vale) */
export function rotacionDe(compras, saldo) {
  if (compras == null || saldo == null) return { valor: null, texto: '—' };
  if (!(Number(saldo) > 0)) return { valor: null, texto: 'sin saldo' };
  const v = Math.round((Number(compras) / Number(saldo)) * 100) / 100;
  return { valor: v, texto: num(v) };
}

/* (paso 23) "noviembre 2026" a partir de '2026-11-01' */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const mesTxt = (iso) => (iso ? MESES[Number(String(iso).slice(5, 7)) - 1] + ' ' + String(iso).slice(0, 4) : '');
const finDeMes = (iso) => { const d = new Date(String(iso).slice(0, 7) + '-01T12:00:00'); d.setMonth(d.getMonth() + 1); d.setDate(0); return d.toISOString().slice(0, 10); };
/* Aviso de datos: hasta qué fecha llega el HIST cargado comparado con el fin del mes sumado */
export function avisoDatos(mes, hasta) {
  if (!mes) return '';
  if (!hasta || hasta < mes) return `Sin datos de ${mesTxt(mes)}: el HIST cargado llega hasta ${hasta ? fecha(hasta) : '—'}`;
  if (hasta < finDeMes(mes)) return `Mes incompleto: el HIST cargado llega hasta ${fecha(hasta)}`;
  return `Datos cargados hasta ${fecha(hasta)}`;
}
const mesIncompleto = (mes, hasta) => !!mes && (!hasta || hasta < finDeMes(mes));

export default function Credito({ ctx, vista }) {
  return vista === 'autorizar' ? html`<${Autorizar} ctx=${ctx} />` : html`<${Solicitar} ctx=${ctx} />`;
}

function Solicitar({ ctx }) {
  const tab = ctx.params.tab || 'nueva';
  return html`<${Pagina} titulo="Solicitud de crédito" texto="La resuelven Diana (DCC), Gloria (GTS1) o Gerencia. Nadie resuelve la suya.">
    <${Tabs} valor=${tab} onChange=${(t) => ctx.navegar('sol-credito', { tab: t })} opciones=${[{ id: 'nueva', label: 'Nueva solicitud' }, { id: 'mias', label: 'Mis solicitudes' }]} />
    ${tab === 'nueva' ? html`<${Nueva} ctx=${ctx} />` : html`<${Mias} ctx=${ctx} />`}
  <//>`;
}

function Nueva({ ctx }) {
  const p = ctx.params;
  const c = useCarga(async () => {
    const productos = await catalogo('productos');
    const cli = p.cliente ? await q(sb.from('clientes').select('*').eq('codigo', p.cliente).maybeSingle()) : null;
    const consumo = p.llamada ? await q(sb.from('llamada_consumo').select('producto, cantidad, precio').eq('llamada_id', p.llamada).eq('nos_compra', true).not('producto', 'is', null)) : [];
    return { productos, cli, consumo };
  }, [p.cliente, p.llamada]);
  return html`<${Estado} c=${c}>${(d) => html`<${Form} ctx=${ctx} d=${d} />`}<//>`;
}

function Form({ ctx, d }) {
  const p = ctx.params;
  const [cli, setCli] = useState(d.cli);
  const [f, setF] = useState({ saldo_actual: null, tipo_credito: '',
    fecha_salida_pedido: '', plazo_dias: null, justificacion: '' });
  const [prods, setProds] = useState(d.consumo.length ? d.consumo.map((x) => ({ producto: x.producto, cantidad: x.cantidad, precio: x.precio }))
    : [{ producto: '', cantidad: null, precio: null }]);
  const [ocupado, setOcupado] = useState(false);
  // (paso 23) compras del mes anterior: las calcula el servidor; aquí solo se muestran
  const [compras, setCompras] = useState(null);
  useEffect(() => {
    setCompras(null);
    if (!cli) return;
    let vivo = true;
    rpc('compras_mes_anterior', { p_cliente: cli.codigo }).then((r) => vivo && setCompras(r)).catch(() => vivo && setCompras({ error: true }));
    return () => { vivo = false; };
  }, [cli && cli.codigo]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'number' ? aNum(e.target.value) : e.target.value });

  const faltas = [];
  if (!cli) faltas.push('Cliente');
  const usados = prods.filter((x) => x.producto);
  const total = Math.round(usados.reduce((a, x) => a + (Number(x.cantidad) || 0) * (Number(x.precio) || 0), 0) * 100) / 100;
  usados.forEach((x, i) => { if (!(x.cantidad > 0) || !(x.precio > 0)) faltas.push(`Cantidad y precio de ${x.producto}`); });
  if (usados.length && !(total > 0)) faltas.push('Monto total');
  if (!f.fecha_salida_pedido) faltas.push('Cuándo sale el pedido');
  if (!prods.some((x) => x.producto)) faltas.push('Al menos un producto');
  if (f.saldo_actual == null || f.saldo_actual < 0) faltas.push('Saldo actual del cliente');
  const saldoCero = f.saldo_actual === 0;
  if (saldoCero && !f.tipo_credito) faltas.push('Tipo de crédito (saldo 0)');
  const comprasMes = compras && !compras.error ? compras.total : null;
  const rot = rotacionDe(comprasMes, f.saldo_actual);

  async function enviar() {
    setOcupado(true);
    try {
      await accion(() => q(sb.from('solicitudes_credito').insert({
        cliente: cli.codigo, llamada_id: p.llamada || null, bloque_id: p.bloque ? Number(p.bloque) : null,
        ...f, fecha_salida_pedido: f.fecha_salida_pedido || null, justificacion: f.justificacion || null,
        tipo_credito: saldoCero ? f.tipo_credito : null,
        monto_solicitado: total,   // el servidor lo vuelve a calcular: cantidad × precio
        productos_solicitados: usados.map((x) => ({ producto: x.producto, cantidad: x.cantidad, precio: x.precio }))
      }).select('id').single()), 'Solicitud de crédito enviada');
      ctx.navegar('sol-credito', { tab: 'mias' });
    } catch (e) { setOcupado(false); }
  }
  return html`
    ${p.llamada && html`<${Banner} tipo="ok">Solicitud ligada a la llamada recién cerrada.<//>`}
    <${Card} eyebrow="CLIENTE" titulo=${cli ? cli.nombre : 'Elija el cliente'}>
      ${cli ? html`<div class="row"><span class="mono">${cli.codigo} · ${cli.categoria} · ruta ${cli.ruta || '—'}</span>
        ${!p.cliente && html`<${Btn} sm variant="ghost" onClick=${() => setCli(null)}>Cambiar<//>`}</div>` : html`<${BuscadorCliente} onElegir=${setCli} />`}
    <//>
    ${cli && html`<${Card} titulo="Situación del cliente">
      <div class="grid">
        <${Campo} label="Saldo actual" req hint="Confírmelo con el cliente o con el estado de cuenta"><${NumIn} cls=${'in mono' + (f.saldo_actual == null ? ' bad' : '')} valor=${f.saldo_actual ?? ''} onNum=${(n) => setF({ ...f, saldo_actual: n })} /><//>
        <${Campo} label=${'Compras de ' + (compras && compras.mes ? mesTxt(compras.mes) : 'el mes anterior') + ' (calculadas)'}
          hint=${!compras ? 'Calculando…' : compras.error ? 'No se pudo calcular; el sistema lo hace al enviar.' : avisoDatos(compras.mes, compras.datos_hasta)}>
          <div class=${'ro mono' + (compras && !compras.error && mesIncompleto(compras.mes, compras.datos_hasta) ? ' ro-aviso' : '')}>${!compras ? '…' : comprasMes == null ? '—' : dinero(comprasMes) + ' · ' + num(compras.facturas, 0) + ' fact.'}</div><//>
        <${Campo} label="Rotación (calculada)" hint="Compras del mes anterior ÷ saldo. La calcula el sistema; no se edita.">
          <div class="ro mono">${rot.texto}</div><//>
        ${saldoCero && html`<${Campo} cls="full" label="Tipo de crédito" req hint="Saldo 0: diga si es la primera vez que se le da crédito o si ya nos compra a crédito y hoy no debe nada.">
          <${Seg} opciones=${TIPO_CRED} valor=${f.tipo_credito} mal=${!f.tipo_credito} onChange=${(v) => setF({ ...f, tipo_credito: v })} /><//>`}
      </div>
    <//>`}
    <${Card} titulo="Productos que solicita a crédito" acciones=${html`<${Btn} sm variant="ghost" onClick=${() => setProds(prods.concat([{ producto: '', cantidad: null, precio: null }]))}>+ Producto<//>`}>
      ${prods.map((x, i) => html`<div class="compra-fila cred">
        <${Campo} label=${'Producto ' + (i + 1)}><${SelProducto} valor=${x.producto} productos=${d.productos} onChange=${(v) => setProds(prods.map((y, k) => (k === i ? { ...y, producto: v || '' } : y)))} /><//>
        <${Campo} label="Cantidad"><${NumIn} valor=${x.cantidad} onNum=${(n) => setProds(prods.map((y, k) => (k === i ? { ...y, cantidad: n } : y)))} /><//>
        <${Campo} label="Precio ($)"><${NumIn} valor=${x.precio} onNum=${(n) => setProds(prods.map((y, k) => (k === i ? { ...y, precio: n } : y)))} /><//>
        <${Campo} label="Subtotal"><div class="ro mono">${dinero((Number(x.cantidad) || 0) * (Number(x.precio) || 0))}</div><//>
        ${prods.length > 1 ? html`<${Btn} sm variant="ghost" style="height:38px" title="Quitar" onClick=${() => setProds(prods.filter((_, k) => k !== i))}>×<//>` : html`<span></span>`}
      </div>`)}
      <div class="total-cred"><span>Monto total del crédito (cantidad × precio)</span><b class="mono">${dinero(total)}</b></div>
    <//>
    <${Card} titulo="Crédito solicitado">
      <div class="grid">
        <${Campo} label="¿Cuándo sale el pedido?" req><input class="in" type="date" min=${hoyISO()} value=${f.fecha_salida_pedido} onInput=${set('fecha_salida_pedido')} /><//>
        <${Campo} label="Monto solicitado (calculado)"><div class="ro mono">${dinero(total)}</div><//>
        <${Campo} label="Plazo (días)"><${NumIn} cls="in mono" valor=${f.plazo_dias ?? ''} onNum=${(n) => setF({ ...f, plazo_dias: n })} /><//>
        <${Campo} cls="full" label="Justificación"><textarea class="in" rows="3" value=${f.justificacion} onInput=${set('justificacion')}></textarea><//>
      </div>
    <//>
    ${faltas.length > 0 && html`<${Banner} tipo="warn"><b>Falta:</b> ${faltas.join(' · ')}<//>`}
    <div class="actions"><${Btn} onClick=${enviar} disabled=${ocupado || faltas.length > 0}>Enviar solicitud de crédito<//></div>`;
}

const listaProds = (ps) => (ps || []).map((x) => `${x.producto}${x.cantidad ? ' ×' + num(x.cantidad) : ''}${x.precio ? ' a ' + dinero(x.precio) : ''}`).join(', ');

function Mias({ ctx }) {
  const c = useCarga(() => q(sb.from('v_creditos').select('*').eq('solicitante_id', ctx.uid).order('creado_en', { ascending: false }).limit(200)), []);
  async function anular(id) {
    const r = await accion(() => q(sb.from('solicitudes_credito').update({ estado: 'anulada' }).eq('id', id).select('id')), 'Solicitud anulada');
    if (r.length) c.recargar();
  }
  return html`<${Estado} c=${c}>${(l) => html`<${Card} titulo="Mis solicitudes de crédito" flush>
    ${!l.length ? html`<${Vacio} titulo="Sin solicitudes" />` : html`<div class="scroll"><table><thead><tr><th>Fecha</th><th>Cliente</th><th>Productos</th><th class="num">Monto</th><th>Sale</th><th>Estado</th><th>Resolución</th></tr></thead>
      <tbody>${l.map((x) => html`<tr><td>${fecha(x.creado_en)}</td><td><${ClienteTxt} codigo=${x.cliente} nombre=${x.cliente_nombre} cat=${x.categoria} /><div class="sub">${x.tipo_credito ? tipoCredTxt(x.tipo_credito) : ''}</div></td><td class="small">${listaProds(x.productos_solicitados)}</td>
        <td class="num">${dinero(x.monto_solicitado)}</td><td>${fecha(x.fecha_salida_pedido)}</td><td><${Chip} tono=${TONO[x.estado]}>${x.estado}<//></td>
        <td>${x.estado === 'pendiente' ? html`<${BotonEliminar} tipo="sol_credito" id=${x.id} que="la solicitud de crédito" onListo=${c.recargar} />`
          : x.resuelto_por_nombre ? html`${x.estado === 'aprobada' ? dinero(x.monto_autorizado) + ' · ' : ''}${x.resuelto_por_nombre} (${x.instancia})<div class="sub">${x.observaciones || ''}</div>` : '—'}</td></tr>`)}</tbody></table></div>`}
  <//>`}<//>`;
}

function Autorizar({ ctx }) {
  const [tab, setTab] = useState('pendientes');
  const c = useCarga(async () => {
    const [l, reglas] = await Promise.all([
      tab === 'pendientes' ? q(sb.from('v_creditos').select('*').eq('estado', 'pendiente').order('fecha_salida_pedido'))
        : q(sb.from('v_creditos').select('*').in('estado', ['aprobada', 'rechazada']).order('resuelto_en', { ascending: false }).limit(150)),
      q(sb.from('reglas_credito').select('*').eq('activo', true))
    ]);
    return { l, reglas };
  }, [tab]);
  return html`<${Pagina} titulo="Autorizar crédito" texto="Se guarda quién resuelve, cuándo y con qué instancia (DCC / GTS1 / Gerencia).">
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${[{ id: 'pendientes', label: 'Pendientes', badge: tab === 'pendientes' && c.datos ? c.datos.l.length : '' }, { id: 'resueltas', label: 'Resueltas' }]} />
    <${Estado} c=${c}>${({ l, reglas }) => !l.length ? html`<${Card}><${Vacio} titulo=${tab === 'pendientes' ? 'Sin solicitudes pendientes' : 'Sin resoluciones'} /><//>`
      : html`<${Card} flush><div>${l.map((s) => html`<${Solicitud} key=${s.id} s=${s} ctx=${ctx} reglas=${reglas} pendiente=${tab === 'pendientes'} onListo=${c.recargar} />`)}</div><//>`}<//>
  <//>`;
}

/* La regla más exigente que aplica (misma lógica que el trigger) */
function reglaDe(s, reglas) {
  return reglas.filter((r) => (r.monto_desde != null && Number(s.monto_solicitado) >= Number(r.monto_desde))
    || (r.mora_desde != null && (s.dias_mora || 0) >= r.mora_desde))
    .sort((a, b) => NIVEL[b.rol_requerido] - NIVEL[a.rol_requerido])[0];
}

function Solicitud({ s, ctx, reglas, pendiente, onListo }) {
  const [monto, setMonto] = useState(s.monto_solicitado);
  const [inst, setInst] = useState(ctx.yo.etiqueta_autorizacion || ctx.yo.nombre);
  const [obs, setObs] = useState('');
  const [rechazo, setRechazo] = useState(false);
  const propia = s.solicitante_id === ctx.uid;
  const regla = reglaDe(s, reglas);
  const sinNivel = regla && NIVEL[ctx.yo.rol] < NIVEL[regla.rol_requerido];
  const bloqueado = propia || sinNivel;
  async function resolver(estado, observaciones) {
    const r = await accion(() => q(sb.from('solicitudes_credito').update({
      estado, monto_autorizado: estado === 'aprobada' ? monto : null, instancia: inst, observaciones: observaciones || obs || null
    }).eq('id', s.id).select('id')), estado === 'aprobada' ? 'Crédito aprobado' : 'Crédito rechazado');
    if (!r.length) throw new Error('No se pudo resolver (sin permiso o ya resuelta).');
    onListo();
  }
  return html`<div class="rev"><div class="rev-head">
    <div><div class="who"><${ClienteTxt} codigo=${s.cliente} nombre=${s.cliente_nombre} cat=${s.categoria} /> · ${dinero(s.monto_solicitado)}</div>
      <div class="meta">ruta ${s.ruta || '—'} · pidió <b>${s.solicitante_nombre}</b> ${fechaHora(s.creado_en)} · sale el pedido <b>${fecha(s.fecha_salida_pedido)}</b></div></div>
    <div class="stack" style="align-items:flex-end">
      ${pendiente && propia && html`<div class="propia">Usted la originó: no puede resolverla</div>`}
      ${esSupervision(ctx) && html`<div><${BotonEliminar} tipo="sol_credito" id=${s.id} que=${'la solicitud de crédito de ' + s.cliente_nombre} onListo=${onListo} /></div>`}
      ${pendiente && !propia && sinNivel && html`<div class="propia">Regla "${regla.nombre}": requiere ${regla.rol_requerido}</div>`}
      ${!pendiente && html`<${Chip} tono=${TONO[s.estado]}>${s.estado}<//>`}
    </div></div>
    <div style="padding:0 18px 14px"><div class="dl">
      <div><div class="k">Saldo</div><div class="v mono">${dinero(s.saldo_actual)}</div></div>
      ${s.tipo_credito && html`<div><div class="k">Tipo de crédito</div><div class="v"><${Chip} tono=${s.tipo_credito === 'nuevo' ? 'amber' : 'teal'}>${tipoCredTxt(s.tipo_credito)}<//></div></div>`}
      ${s.compras_mes ? html`<div><div class="k">Compras ${mesTxt(s.compras_mes)}</div><div class="v mono">${s.compras_mes_anterior == null ? '—' : dinero(s.compras_mes_anterior) + ' · ' + num(s.compras_facturas, 0) + ' fact.'}</div>
          <div class=${'sub' + (mesIncompleto(s.compras_mes, s.compras_datos_hasta) ? ' txt-aviso' : '')}>${avisoDatos(s.compras_mes, s.compras_datos_hasta)}</div></div>`
        : html`<div><div class="k">Compras 4 semanas</div><div class="v mono">${s.compras_4_semanas == null ? '—' : dinero(s.compras_4_semanas)}</div></div>`}
      <div><div class="k">Rotación</div><div class="v mono">${s.rotacion != null ? num(s.rotacion) : s.saldo_actual != null && !(Number(s.saldo_actual) > 0) ? 'sin saldo' : '—'}</div></div>
      <div><div class="k">Plazo</div><div class="v mono">${s.plazo_dias ?? '—'} días</div></div>
      <div><div class="k">Productos</div><div class="v small">${listaProds(s.productos_solicitados)}</div></div>
    </div>
    ${s.justificacion && html`<div class="note" style="margin-top:10px">${s.justificacion}</div>`}
    ${pendiente ? html`<div class="row" style="margin-top:12px">
      <${Campo} label="Monto autorizado"><${NumIn} cls="in mono" style="width:130px" valor=${monto ?? ''} disabled=${bloqueado} onNum=${(n) => setMonto(n)} /><//>
      <${Campo} label="Instancia"><${Combo} valor=${inst} disabled=${bloqueado} label="Instancia" placeholder="Instancia"
        opciones=${[...new Set([inst, 'DCC', 'GTS1', 'Gerencia'])].filter(Boolean).map((x) => ({ v: x, t: x }))} onChange=${(v) => setInst(v)} /><//>
      <${Campo} label="Observaciones" cls="full"><input class="in" style="min-width:260px" value=${obs} disabled=${bloqueado} onInput=${(e) => setObs(e.target.value)} /><//>
      <div class="row" style="align-self:flex-end">
        <${Btn} disabled=${bloqueado || !(monto > 0)} onClick=${() => resolver('aprobada')}>Aprobar<//>
        <${Btn} variant="danger" disabled=${bloqueado} onClick=${() => setRechazo(true)}>Rechazar<//>
      </div></div>` : html`<div class="hint">${s.resuelto_por_nombre} (${s.instancia}) · ${fechaHora(s.resuelto_en)} · ${s.estado === 'aprobada' ? 'autorizado ' + dinero(s.monto_autorizado) : ''} ${s.observaciones || ''}</div>`}
    ${rechazo && html`<${ModalTexto} titulo="Rechazar crédito" etiqueta="Observaciones (obligatorias)" boton="Rechazar" variante="danger" valorInicial=${obs}
      onCancelar=${() => setRechazo(false)} onAceptar=${async (t) => { await resolver('rechazada', t); setRechazo(false); }} />`}
  </div></div>`;
}
