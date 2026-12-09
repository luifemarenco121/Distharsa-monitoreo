// Módulo LLAMADAS (paso 5: 100 % manual, sin bot): buscar cliente → Iniciar llamada →
// contacto y gestión · nota libre · comentarios del cliente · lo que nos compra ·
// a quién le compra → "Cerrar llamada" (RPC guardar_llamada).
// La hora de inicio y de cierre la sigue poniendo el servidor, pero no se muestra aquí:
// la usa la verificación de la supervisora.
// También: llamadas en curso, devueltas por la supervisora y avance del día.
import {
  html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Seg,
  Estado, useCarga, accion, toast, BuscadorCliente, SelProducto, dinero, num, hora, fecha, aNum, UNIDADES, Combo, FrecIn, frecOk
, NumIn } from '../ui.js';
import { sb, q, rpc, catalogo, parametro, hoyISO } from '../supabase-client.js';

const ATENDIO = ['Cliente', 'Familiar o tercero', 'No contestó'];
let idLocal = 0;
const nuevoId = () => 'f' + (++idLocal);
const filaNos = () => ({ _id: nuevoId(), producto: null, cantidad: null, frecuencia: '', unidad: null, precio: null });
const frecBase = (f) => f || '';
const filaComp = () => ({ _id: nuevoId(), proveedor: '', proveedor_otro: '', que: '', que_otro: '', cantidad: null, frecuencia: '', unidad: null, precio: null });

export default function Llamadas({ ctx }) {
  const { params, navegar } = ctx;
  if (params.llamada) return html`<${Editor} ctx=${ctx} id=${params.llamada} />`;
  const tab = params.tab || 'nueva';
  const abiertas = useCarga(() => q(sb.from('v_llamadas').select('id, cliente, cliente_nombre, inicio, fecha')
    .eq('monitora_id', ctx.uid).eq('estado', 'abierta').order('inicio', { ascending: false })), []);
  const devueltas = useCarga(() => q(sb.from('v_llamadas').select('id, cliente, cliente_nombre, fecha, revision_motivo, revisado_por_nombre, revisado_en, veces_devuelta')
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
        <div class="sol"><div><div class="who">${x.cliente_nombre}</div><div class="meta">${x.cliente} · iniciada ${fecha(x.fecha)} ${hora(x.inicio)}</div></div>
          <div class="right"><${Btn} sm onClick=${() => navegar('llamadas', { llamada: x.id })}>Continuar<//></div></div>`)}</div>`}
    <//>`}<//>`}
    ${tab === 'devueltas' && html`<${Estado} c=${devueltas}>${(l) => html`<${Card} titulo="Devueltas por la supervisora" flush>
      ${!l.length ? html`<${Vacio} titulo="Nada devuelto" texto="Cuando Gloria devuelva una llamada, aparece aquí con el motivo." />` : html`<div class="sol-list">${l.map((x) => html`
        <div class="sol"><div><div class="who">${x.cliente_nombre}</div>
          <div class="meta">${x.cliente} · llamada del ${fecha(x.fecha)} · devuelta por ${x.revisado_por_nombre} ${fechaHoraCorta(x.revisado_en)}${x.veces_devuelta > 1 ? ' · ' + x.veces_devuelta + ' veces' : ''}</div>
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
          <div><div class="k">Cliente</div><div class="v"><b>${cli.nombre}</b><div class="mono small">${cli.codigo}</div></div></div>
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
    <//>`;
}

function MisLlamadas({ ctx }) {
  const [dia, setDia] = useState(hoyISO());
  const c = useCarga(() => q(sb.from('v_llamadas').select('id, cliente, cliente_nombre, estado, inicio, revision, fuera_de_cartera, quien_atendio')
    .eq('monitora_id', ctx.uid).eq('fecha', dia).order('inicio', { ascending: false })), [dia]);
  return html`<${Card} titulo="Mis llamadas" acciones=${html`<input class="in" type="date" value=${dia} onChange=${(e) => setDia(e.target.value)} />`} flush>
    <${Estado} c=${c}>${(l) => !l.length ? html`<${Vacio} titulo="Sin llamadas ese día" />` : html`<div class="scroll"><table>
      <thead><tr><th>Hora</th><th>Cliente</th><th>Atendió</th><th>Estado</th><th>Revisión</th></tr></thead>
      <tbody>${l.map((x) => html`<tr>
        <td class="mono">${hora(x.inicio)}</td><td>${x.cliente_nombre}<div class="sub">${x.cliente}${x.fuera_de_cartera ? ' · fuera de cartera' : ''}</div></td>
        <td>${x.quien_atendio || '—'}</td>
        <td>${x.estado === 'abierta' ? html`<${Btn} sm variant="ghost" onClick=${() => ctx.navegar('llamadas', { llamada: x.id })}>Continuar<//>` : 'Cerrada'}</td>
        <td><${Chip} tono=${{ confirmada: 'teal', devuelta: 'red', pendiente: '' }[x.revision]}>${x.revision}<//></td></tr>`)}</tbody></table></div>`}<//>
  <//>`;
}


// =====================================================================
// Editor de una llamada (abierta o devuelta) — todo manual
// =====================================================================
function Editor({ ctx, id }) {
  const c = useCarga(async () => {
    const ll = await q(sb.from('v_llamadas').select('*').eq('id', id).maybeSingle());
    if (!ll) throw new Error('La llamada no existe o no es suya.');
    const [cli, productos, marcas, actores, bloques, motivos] = await Promise.all([
      q(sb.from('clientes').select('*').eq('codigo', ll.cliente).single()),
      catalogo('productos'), catalogo('marcas'), catalogo('actores'), catalogo('tipos_bloque'), catalogo('motivos_baja')
    ]);
    const bajaPrevia = await q(sb.from('bajas_cliente').select('id, estado, llamada_id').eq('cliente', ll.cliente).eq('estado', 'pendiente'));
    // solicitudes ya creadas desde esta llamada (al corregir una devuelta no se repiten)
    const [precioPrevio, creditoPrevio] = await Promise.all([
      ctx.tiene('sol_precio') ? q(sb.from('solicitudes_precio').select('id').eq('llamada_id', id)) : [],
      ctx.tiene('sol_credito') ? q(sb.from('solicitudes_credito').select('id').eq('llamada_id', id)) : []
    ]);
    return { ll, cli, productos, marcas, actores: actores.filter((a) => a.codigo !== 'DISTHARSA'), bloques, motivos, bajaPrevia,
      yaPrecio: precioPrevio.length > 0, yaCredito: creditoPrevio.length > 0 };
  }, [id]);
  return html`<${Estado} c=${c}>${(d) => html`<${Formulario} ctx=${ctx} d=${d} />`}<//>`;
}

/* Lo guardado antes (borrador o llamada devuelta) → estado de la pantalla */
function desdeGuardado(ll, cli) {
  const p = ll.datos_autorizados || {};
  const form = p.form || { quien_atendio: ll.quien_atendio || '', telefono_contacto: ll.telefono_contacto || cli.telefonos || '',
    tercero_nombre: ll.tercero_nombre || '', tercero_relacion: ll.tercero_relacion || '' };
  if (p.version === 2) {
    return { form, bloques: p.bloques || [], nota: ll.nota_original || '', comentarios: ll.comentarios_cliente || '',
      noNos: !!ll.no_nos_compra, nos: (p.nos_compra || []).map((x) => ({ ...x, _id: nuevoId() })),
      comp: (p.competencia || []).map((x) => ({ ...x, _id: nuevoId() })),
      acc: p.acciones || { precio: false, credito: false, baja: null } };
  }
  // llamadas guardadas con la pantalla anterior (con bot): se reacomodan
  const cons = p.consumo || [];
  return { form, bloques: p.bloques || [], nota: ll.nota_original || '', comentarios: ll.comentarios_cliente || '',
    noNos: !!ll.no_nos_compra,
    nos: cons.filter((x) => x.nos_compra === true).map((x) => ({ ...filaNos(), producto: x.producto, cantidad: x.cantidad, frecuencia: frecBase(x.frecuencia), unidad: x.unidad, precio: x.precio })),
    comp: cons.filter((x) => x.nos_compra !== true).map((x) => ({ ...filaComp(), proveedor: x.proveedor || '',
      que: x.marca_competencia ? 'm:' + x.marca_competencia : x.producto ? 'p:' + x.producto : '', cantidad: x.cantidad, frecuencia: frecBase(x.frecuencia), unidad: x.unidad, precio: x.precio })),
    acc: p.acciones ? { precio: !!p.acciones.precio, credito: !!p.acciones.credito, baja: p.acciones.baja || null } : { precio: false, credito: false, baja: null } };
}

function Formulario({ ctx, d }) {
  const { ll, cli } = d;
  const editable = ll.monitora_id === ctx.uid && (ll.estado === 'abierta' || ll.revision === 'devuelta');
  const ini = desdeGuardado(ll, cli);
  const [form, setForm] = useState(ini.form);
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
    if (!noNos && !nos.length) faltas.push('Registre lo que nos compra o marque "No nos compra nada"');
    if (!noNos) nos.forEach((x, i) => { if (!x.producto) faltas.push(`Nos compra, fila ${i + 1}: elija el producto`); if (!frecOk(x.frecuencia)) faltas.push(`Nos compra, fila ${i + 1}: cada cuánto compra`); });
    comp.forEach((x, i) => {
      if (!x.proveedor || (x.proveedor === 'otro' && !x.proveedor_otro.trim())) faltas.push(`Competencia, fila ${i + 1}: a quién le compra`);
      if (!x.que || (x.que === 'otro' && !x.que_otro.trim())) faltas.push(`Competencia, fila ${i + 1}: qué le compra`);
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
      datos_autorizados: { version: 2, form, bloques, nos_compra: limpia(nosFinal), competencia: limpia(compFinal), acciones: acc },
      bloques, consumo,
      baja: acc.baja && !d.bajaPrevia.length ? acc.baja : null
    };
  }
  async function guardar(cerrar) {
    setOcupado(true);
    try {
      const r = await accion(() => rpc('guardar_llamada', { p_llamada: ll.id, p_datos: datos(), p_cerrar: cerrar }),
        cerrar ? (ll.revision === 'devuelta' ? 'Llamada corregida y reenviada a revisión' : 'Llamada cerrada') : 'Borrador guardado');
      if (!cerrar) { setOcupado(false); return; }
      const bloque = r.bloques && r.bloques[0] ? r.bloques[0].id : '';
      const base = { llamada: ll.id, bloque, cliente: ll.cliente };
      const pPrecio = acc.precio && !d.yaPrecio, pCredito = acc.credito && !d.yaCredito;
      if (pPrecio && ctx.tiene('sol_precio')) return ctx.navegar('sol-precio', { ...base, luego: pCredito && ctx.tiene('sol_credito') ? 'credito' : '' });
      if (pCredito && ctx.tiene('sol_credito')) return ctx.navegar('sol-credito', base);
      if (ll.revision === 'devuelta') return ctx.navegar('llamadas', { tab: 'devueltas' });
      ctx.navegar('llamadas', { tab: 'nueva' });
    } catch (e) { setOcupado(false); }
  }

  if (!editable) {
    return html`<${Pagina} titulo="Llamada"><${Banner} tipo="warn">Esta llamada ya está cerrada y en revisión; no se puede editar.<//>
      <${Btn} variant="ghost" onClick=${() => ctx.navegar('llamadas')}>Volver<//><//>`;
  }
  const otroBloque = (t) => (d.bloques.find((x) => x.codigo === t) || {});
  return html`<${Pagina} titulo=${cli.nombre} texto=${`Código ${cli.codigo} · ${cli.categoria} · ruta ${cli.ruta || '—'}`}>
    ${ll.revision === 'devuelta' && html`<${Banner} tipo="error"><b>Devuelta por ${ll.revisado_por_nombre}:</b> ${ll.revision_motivo}<br/>Corrija y pulse "Corregir y reenviar".<//>`}
    ${ll.fuera_de_cartera && html`<${Banner} tipo="warn">Cliente fuera de su cartera: la llamada queda marcada.<//>`}
    <div class="stats">
      <${StatC} k="Saldo en sistema" v=${dinero(cli.saldo_sistema)} />
      <${StatC} k="Límite de crédito" v=${dinero(cli.limite_credito)} />
      <${StatC} k="Última compra" v=${fecha(cli.ultima_compra)} />
      <${StatC} k="Teléfonos" v=${telefonos.join(' · ') || '—'} />
    </div>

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

    ${noContesto ? html`<${Banner} tipo="info">No contestó: no se piden compras. Marque el tipo de gestión, anote lo necesario y cierre.<//>` : html`
    <${Card} eyebrow="2" titulo="Lo que nos compra a nosotros"
      acciones=${!noNos && html`<${Btn} sm variant="ghost" onClick=${() => setNos((l) => l.concat([filaNos()]))}>+ Agregar producto<//>`}>
      <label class=${'nonos' + (noNos ? ' on' : '')}><input type="checkbox" checked=${noNos}
        onChange=${(e) => setNoNos(e.target.checked)} /> No nos compra nada</label>
      ${noNos && nos.length > 0 && html`<div class="hint warn">Las ${nos.length} fila(s) escritas no se guardarán mientras esté marcado "No nos compra nada".</div>`}
      ${!noNos && !nos.length && html`<div class="muted small">Sin productos. Pulse "+ Agregar producto" o marque "No nos compra nada".</div>`}
      ${!noNos && nos.map((x, i) => html`<div class="compra-fila" key=${x._id}>
        <${Campo} label=${'Producto ' + (i + 1)}><${SelProducto} valor=${x.producto} productos=${d.productos} amb=${!x.producto} onChange=${(v) => cambiarNos(x._id, { producto: v })} /><//>
        <${Campo} label="Cantidad"><${NumIn} cls="in mono" valor=${x.cantidad ?? ''} onNum=${(n) => cambiarNos(x._id, { cantidad: n })} /><//>
        <${Campo} label="Cada cuánto"><${FrecIn} valor=${x.frecuencia} amb=${!frecOk(x.frecuencia)} onChange=${(v) => cambiarNos(x._id, { frecuencia: v })} /><//>
        <${Campo} label="Precio ($)"><${NumIn} cls="in mono" valor=${x.precio ?? ''} onNum=${(n) => cambiarNos(x._id, { precio: n })} /><//>
        <${Btn} sm variant="ghost" style="height:38px" title="Quitar fila" onClick=${() => setNos((l) => l.filter((y) => y._id !== x._id))}>×<//>
      </div>`)}
    <//>

    <${Card} eyebrow="3" titulo="A quién le compra (competencia)"
      acciones=${html`<${Btn} sm variant="ghost" onClick=${() => setComp((l) => l.concat([filaComp()]))}>+ Agregar proveedor<//>`}>
      ${!comp.length && html`<div class="muted small">Si le compra a otro proveedor, pulse "+ Agregar proveedor" (una fila por cada uno).</div>`}
      ${comp.map((x, i) => html`<div class="compra-fila comp" key=${x._id}>
        <${Campo} label=${'Proveedor ' + (i + 1)}>
          <${Combo} amb=${!x.proveedor} valor=${x.proveedor} placeholder="Escriba a quién le compra" label="Proveedor"
            opciones=${d.actores.map((a) => ({ v: a.codigo, t: a.nombre || a.codigo })).concat([{ v: 'otro', t: 'Otro (escribir)' }])}
            onChange=${(v) => cambiarComp(x._id, { proveedor: v })} />
          ${x.proveedor === 'otro' && html`<input class="in" style="margin-top:6px" placeholder="Nombre del proveedor" value=${x.proveedor_otro} onInput=${(e) => cambiarComp(x._id, { proveedor_otro: e.target.value })} />`}
        <//>
        <${Campo} label="Qué le compra">
          <${Combo} amb=${!x.que} valor=${x.que} placeholder="Escriba marca o producto" label="Qué le compra"
            opciones=${d.marcas.map((m) => ({ v: 'm:' + m.codigo, t: m.codigo, g: 'Marcas de la competencia' }))
              .concat(d.productos.map((p) => ({ v: 'p:' + p.codigo, t: p.codigo + ' · ' + p.nombre, g: 'Tipo de producto (nuestro catálogo)' })))
              .concat([{ v: 'otro', t: 'Otro (escribir)', g: 'Otro' }])}
            onChange=${(v) => cambiarComp(x._id, { que: v })} />
          ${x.que === 'otro' && html`<input class="in" style="margin-top:6px" placeholder="Qué le compra" value=${x.que_otro} onInput=${(e) => cambiarComp(x._id, { que_otro: e.target.value })} />`}
        <//>
        <${Campo} label="Cantidad"><${NumIn} cls="in mono" valor=${x.cantidad ?? ''} onNum=${(n) => cambiarComp(x._id, { cantidad: n })} /><//>
        <${Campo} label="Cada cuánto"><${FrecIn} valor=${x.frecuencia} amb=${!frecOk(x.frecuencia)} onChange=${(v) => cambiarComp(x._id, { frecuencia: v })} /><//>
        <${Campo} label="Precio ($)"><${NumIn} cls="in mono" valor=${x.precio ?? ''} onNum=${(n) => cambiarComp(x._id, { precio: n })} /><//>
        <${Btn} sm variant="ghost" style="height:38px" title="Quitar fila" onClick=${() => setComp((l) => l.filter((y) => y._id !== x._id))}>×<//>
      </div>`)}
    <//>`}

    <${Card} eyebrow="4" titulo="Notas de la llamada">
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
      <${Btn} onClick=${() => guardar(true)} disabled=${ocupado || faltas.length > 0}>${ll.revision === 'devuelta' ? 'Corregir y reenviar' : 'Cerrar llamada'}<//>
      ${ll.estado === 'abierta' && html`<${Btn} variant="ghost" onClick=${() => guardar(false)} disabled=${ocupado}>Guardar borrador<//>`}
      <${Btn} variant="ghost" onClick=${() => ctx.navegar('llamadas', { tab: 'curso' })}>Salir sin guardar<//>
    </div>
  <//>`;
}
const StatC = ({ k, v }) => html`<div class="stat"><div class="k">${k}</div><div class="v" style="font-size:18px">${v}</div></div>`;
const SelUnidad = ({ valor, onChange }) => html`<select class="in" value=${valor || ''} onChange=${(e) => onChange(e.target.value || null)}>
  <option value="">—</option>${UNIDADES.map((u) => html`<option value=${u}>${u}</option>`)}</select>`;
