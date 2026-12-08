// Módulo CRÉDITO: solicitud (sol_credito) donde la monitora digita el saldo
// actual y las compras de las últimas 4 semanas; la rotación = compras / saldo
// la calcula el servidor (no editable; saldo 0 = "sin saldo"). Productos,
// fecha de salida del pedido, monto y plazo. Bandeja de resolución
// (aut_credito) con reglas de monto/mora y bloqueo de autoaprobación.
import {
  html, useState, useEffect, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Estado, useCarga, accion,
  BuscadorCliente, SelProducto, dinero, num, fecha, fechaHora, aNum, UNIDADES, ModalTexto
} from '../ui.js';
import { sb, q, catalogo, hoyISO } from '../supabase-client.js';

const TONO = { pendiente: 'amber', aprobada: 'teal', rechazada: 'red', anulada: '' };
const NIVEL = { monitora: 1, supervisora: 2, gerencia: 3 };

/* Misma fórmula que priv.rotacion_de en el servidor (que es la que vale) */
export function rotacionDe(compras, saldo) {
  if (compras == null || saldo == null) return { valor: null, texto: '—' };
  if (!(Number(saldo) > 0)) return { valor: null, texto: 'sin saldo' };
  const v = Math.round((Number(compras) / Number(saldo)) * 100) / 100;
  return { valor: v, texto: num(v) };
}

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
    const consumo = p.llamada ? await q(sb.from('llamada_consumo').select('producto, cantidad, unidad').eq('llamada_id', p.llamada).not('producto', 'is', null)) : [];
    return { productos, cli, consumo };
  }, [p.cliente, p.llamada]);
  return html`<${Estado} c=${c}>${(d) => html`<${Form} ctx=${ctx} d=${d} />`}<//>`;
}

function Form({ ctx, d }) {
  const p = ctx.params;
  const [cli, setCli] = useState(d.cli);
  const [f, setF] = useState({ saldo_actual: null, compras_4_semanas: null, limite_actual: null, dias_mora: null,
    fecha_salida_pedido: '', monto_solicitado: null, plazo_dias: null, justificacion: '' });
  const [prods, setProds] = useState(d.consumo.length ? d.consumo.map((x) => ({ producto: x.producto, cantidad: x.cantidad, unidad: x.unidad || '' }))
    : [{ producto: '', cantidad: null, unidad: '' }]);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!cli) return;
    // el saldo NO se precarga: la monitora lo confirma con el cliente (el DBF puede estar atrasado)
    setF((x) => ({ ...x, limite_actual: cli.limite_credito }));
  }, [cli && cli.codigo]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'number' ? aNum(e.target.value) : e.target.value });

  const faltas = [];
  if (!cli) faltas.push('Cliente');
  if (!(f.monto_solicitado > 0)) faltas.push('Monto solicitado');
  if (!f.fecha_salida_pedido) faltas.push('Cuándo sale el pedido');
  if (!prods.some((x) => x.producto)) faltas.push('Al menos un producto');
  if (f.saldo_actual == null || f.saldo_actual < 0) faltas.push('Saldo actual del cliente');
  if (f.compras_4_semanas == null || f.compras_4_semanas < 0) faltas.push('Compras de las últimas 4 semanas');
  const rot = rotacionDe(f.compras_4_semanas, f.saldo_actual);

  async function enviar() {
    setOcupado(true);
    try {
      await accion(() => q(sb.from('solicitudes_credito').insert({
        cliente: cli.codigo, llamada_id: p.llamada || null, bloque_id: p.bloque ? Number(p.bloque) : null,
        ...f, fecha_salida_pedido: f.fecha_salida_pedido || null, justificacion: f.justificacion || null,
        productos_solicitados: prods.filter((x) => x.producto).map((x) => ({ producto: x.producto, cantidad: x.cantidad, unidad: x.unidad || null }))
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
        <${Campo} label="Saldo actual" req hint="Confírmelo con el cliente o con el estado de cuenta"><input class=${'in mono' + (f.saldo_actual == null ? ' bad' : '')} type="number" step="0.01" min="0" value=${f.saldo_actual ?? ''} onInput=${set('saldo_actual')} /><//>
        <${Campo} label="Compras últimas 4 semanas" req hint="Total en $ de lo que compró en las últimas 4 semanas"><input class=${'in mono' + (f.compras_4_semanas == null ? ' bad' : '')} type="number" step="0.01" min="0" value=${f.compras_4_semanas ?? ''} onInput=${set('compras_4_semanas')} /><//>
        <${Campo} label="Rotación (calculada)" hint="Compras 4 semanas ÷ saldo. La calcula el sistema; no se edita.">
          <div class="ro mono">${rot.texto}</div><//>
        <${Campo} label="Límite actual"><input class="in mono" type="number" step="0.01" value=${f.limite_actual ?? ''} onInput=${set('limite_actual')} /><//>
        <${Campo} label="Días de mora"><input class="in mono" type="number" value=${f.dias_mora ?? ''} onInput=${set('dias_mora')} /><//>
      </div>
    <//>`}
    <${Card} titulo="Productos que solicita a crédito" acciones=${html`<${Btn} sm variant="ghost" onClick=${() => setProds(prods.concat([{ producto: '', cantidad: null, unidad: '' }]))}>+ Producto<//>`}>
      ${prods.map((x, i) => html`<div class="grid" style="margin-bottom:10px">
        <${SelProducto} valor=${x.producto} productos=${d.productos} onChange=${(v) => setProds(prods.map((y, k) => (k === i ? { ...y, producto: v || '' } : y)))} />
        <input class="in mono" type="number" step="0.01" placeholder="Cantidad" value=${x.cantidad ?? ''} onInput=${(e) => setProds(prods.map((y, k) => (k === i ? { ...y, cantidad: aNum(e.target.value) } : y)))} />
        <div class="row"><select class="in" style="flex:1" value=${x.unidad} onChange=${(e) => setProds(prods.map((y, k) => (k === i ? { ...y, unidad: e.target.value } : y)))}>
          <option value="">unidad</option>${UNIDADES.map((u) => html`<option value=${u}>${u}</option>`)}</select>
          ${prods.length > 1 && html`<button class="rm" onClick=${() => setProds(prods.filter((_, k) => k !== i))}>×</button>`}</div>
      </div>`)}
    <//>
    <${Card} titulo="Crédito solicitado">
      <div class="grid">
        <${Campo} label="¿Cuándo sale el pedido?" req><input class="in" type="date" min=${hoyISO()} value=${f.fecha_salida_pedido} onInput=${set('fecha_salida_pedido')} /><//>
        <${Campo} label="Monto solicitado" req><input class="in mono" type="number" step="0.01" value=${f.monto_solicitado ?? ''} onInput=${set('monto_solicitado')} /><//>
        <${Campo} label="Plazo (días)"><input class="in mono" type="number" value=${f.plazo_dias ?? ''} onInput=${set('plazo_dias')} /><//>
        <${Campo} cls="full" label="Justificación"><textarea class="in" rows="3" value=${f.justificacion} onInput=${set('justificacion')}></textarea><//>
      </div>
    <//>
    ${faltas.length > 0 && html`<${Banner} tipo="warn"><b>Falta:</b> ${faltas.join(' · ')}<//>`}
    <div class="actions"><${Btn} onClick=${enviar} disabled=${ocupado || faltas.length > 0}>Enviar solicitud de crédito<//></div>`;
}

const listaProds = (ps) => (ps || []).map((x) => `${x.producto}${x.cantidad ? ' ×' + num(x.cantidad) : ''}${x.unidad ? ' ' + x.unidad : ''}`).join(', ');

function Mias({ ctx }) {
  const c = useCarga(() => q(sb.from('v_creditos').select('*').eq('solicitante_id', ctx.uid).order('creado_en', { ascending: false }).limit(200)), []);
  async function anular(id) {
    const r = await accion(() => q(sb.from('solicitudes_credito').update({ estado: 'anulada' }).eq('id', id).select('id')), 'Solicitud anulada');
    if (r.length) c.recargar();
  }
  return html`<${Estado} c=${c}>${(l) => html`<${Card} titulo="Mis solicitudes de crédito" flush>
    ${!l.length ? html`<${Vacio} titulo="Sin solicitudes" />` : html`<div class="scroll"><table><thead><tr><th>Fecha</th><th>Cliente</th><th>Productos</th><th class="num">Monto</th><th>Sale</th><th>Estado</th><th>Resolución</th></tr></thead>
      <tbody>${l.map((x) => html`<tr><td>${fecha(x.creado_en)}</td><td>${x.cliente_nombre}<div class="sub">${x.cliente}</div></td><td class="small">${listaProds(x.productos_solicitados)}</td>
        <td class="num">${dinero(x.monto_solicitado)}</td><td>${fecha(x.fecha_salida_pedido)}</td><td><${Chip} tono=${TONO[x.estado]}>${x.estado}<//></td>
        <td>${x.estado === 'pendiente' ? html`<${Btn} sm variant="ghost" onClick=${() => anular(x.id)}>Anular<//>`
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
    <div><div class="who">${s.cliente_nombre} · ${dinero(s.monto_solicitado)}</div>
      <div class="meta">${s.cliente} · ruta ${s.ruta || '—'} · pidió <b>${s.solicitante_nombre}</b> ${fechaHora(s.creado_en)} · sale el pedido <b>${fecha(s.fecha_salida_pedido)}</b></div></div>
    <div class="stack" style="align-items:flex-end">
      ${pendiente && propia && html`<div class="propia">Usted la originó: no puede resolverla</div>`}
      ${pendiente && !propia && sinNivel && html`<div class="propia">Regla "${regla.nombre}": requiere ${regla.rol_requerido}</div>`}
      ${!pendiente && html`<${Chip} tono=${TONO[s.estado]}>${s.estado}<//>`}
    </div></div>
    <div style="padding:0 18px 14px"><div class="dl">
      <div><div class="k">Saldo</div><div class="v mono">${dinero(s.saldo_actual)}</div></div>
      <div><div class="k">Límite actual</div><div class="v mono">${dinero(s.limite_actual)}</div></div>
      <div><div class="k">Mora</div><div class="v mono">${s.dias_mora ?? '—'} días</div></div>
      <div><div class="k">Compras 4 semanas</div><div class="v mono">${s.compras_4_semanas == null ? '—' : dinero(s.compras_4_semanas)}</div></div>
      <div><div class="k">Rotación</div><div class="v mono">${s.compras_4_semanas == null ? (s.rotacion == null ? '—' : num(s.rotacion) + ' (anterior)') : rotacionDe(s.compras_4_semanas, s.saldo_actual).texto}</div></div>
      <div><div class="k">Plazo</div><div class="v mono">${s.plazo_dias ?? '—'} días</div></div>
      <div><div class="k">Productos</div><div class="v small">${listaProds(s.productos_solicitados)}</div></div>
    </div>
    ${s.justificacion && html`<div class="note" style="margin-top:10px">${s.justificacion}</div>`}
    ${pendiente ? html`<div class="row" style="margin-top:12px">
      <${Campo} label="Monto autorizado"><input class="in mono" style="width:130px" type="number" step="0.01" value=${monto ?? ''} disabled=${bloqueado} onInput=${(e) => setMonto(aNum(e.target.value))} /><//>
      <${Campo} label="Instancia"><select class="in" value=${inst} disabled=${bloqueado} onChange=${(e) => setInst(e.target.value)}>
        ${[...new Set([inst, 'DCC', 'GTS1', 'Gerencia'])].map((x) => html`<option value=${x}>${x}</option>`)}</select><//>
      <${Campo} label="Observaciones" cls="full"><input class="in" style="min-width:260px" value=${obs} disabled=${bloqueado} onInput=${(e) => setObs(e.target.value)} /><//>
      <div class="row" style="align-self:flex-end">
        <${Btn} disabled=${bloqueado || !(monto > 0)} onClick=${() => resolver('aprobada')}>Aprobar<//>
        <${Btn} variant="danger" disabled=${bloqueado} onClick=${() => setRechazo(true)}>Rechazar<//>
      </div></div>` : html`<div class="hint">${s.resuelto_por_nombre} (${s.instancia}) · ${fechaHora(s.resuelto_en)} · ${s.estado === 'aprobada' ? 'autorizado ' + dinero(s.monto_autorizado) : ''} ${s.observaciones || ''}</div>`}
    ${rechazo && html`<${ModalTexto} titulo="Rechazar crédito" etiqueta="Observaciones (obligatorias)" boton="Rechazar" variante="danger" valorInicial=${obs}
      onCancelar=${() => setRechazo(false)} onAceptar=${async (t) => { await resolver('rechazada', t); setRechazo(false); }} />`}
  </div></div>`;
}
