// Módulo LLAMADAS: buscar cliente → Iniciar llamada (el servidor marca la hora) →
// nota libre + ficha del bot → "Autorizar y cerrar llamada" (RPC guardar_llamada).
// También: llamadas en curso, devueltas por la supervisora y avance del día.
import {
  html, useState, useEffect, useMemo, useRef, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Seg,
  Estado, useCarga, accion, toast, BuscadorCliente, SelProducto, dinero, num, hora, fecha, duracion, aNum,
  UNIDADES, FRECUENCIAS, ETIQUETA_FREC
} from '../ui.js';
import { sb, q, rpc, diccionario, catalogo, parametro, hoyISO } from '../supabase-client.js';

const ATENDIO = ['Cliente', 'Familiar o tercero', 'No contestó'];
let idLocal = 0;
const nuevoId = () => 'l' + (++idLocal);

/* Línea del bot → línea editable */
function desdeBot(l) {
  return {
    _id: nuevoId(), texto_original: l.texto_original, producto: l.producto, marca_competencia: l.marca_competencia,
    candidatos: l.candidatos || [], equivalentes: l.equivalentes || [], proveedor: l.proveedor,
    nos_compra: l.nos_compra, cantidad: l.cantidad, unidad: l.unidad, frecuencia: l.frecuencia, dia: l.dia,
    precio: l.precio, no_consume: !!l.no_consume, confirmar: !!l.confirmar, alertas: l.alertas || [],
    revisada: false, origen: 'bot'
  };
}
const lineaVacia = () => ({ _id: nuevoId(), texto_original: '', producto: null, marca_competencia: null, candidatos: [],
  equivalentes: [], proveedor: null, nos_compra: null, cantidad: null, unidad: null, frecuencia: null, dia: null,
  precio: null, no_consume: false, confirmar: false, alertas: [], revisada: false, origen: 'manual' });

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
  return html`<${Pagina} titulo="Llamadas" texto="Registro de llamadas de monitoreo. La hora de inicio y de cierre la pone el servidor.">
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
    ${(d.cortas > 0 || d.devueltas > 0) && html`<div class="hint">${d.cortas ? d.cortas + ' llamada(s) corta(s). ' : ''}${d.devueltas ? d.devueltas + ' devuelta(s).' : ''}</div>`}
  </div></div>`;
}

function Nueva({ ctx, abiertas }) {
  const [cli, setCli] = useState(null);
  const [rot, setRot] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const rutas = useCarga(() => q(sb.from('monitora_rutas').select('ruta').eq('usuario_id', ctx.uid)), []);
  const misRutas = rutas.datos ? rutas.datos.map((r) => r.ruta) : [];
  useEffect(() => {
    setRot(null);
    if (cli) rpc('rotacion_cliente', { p_codigo: cli.codigo }).then((r) => setRot(r && r[0])).catch(() => {});
  }, [cli && cli.codigo]);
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
          <div><div class="k">Rotación</div><div class="v mono">${rot && rot.valor != null ? num(rot.valor) + ' (' + rot.origen + ')' : num(cli.rotacion)}</div></div>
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
  const c = useCarga(() => q(sb.from('v_llamadas').select('id, cliente, cliente_nombre, estado, inicio, duracion_seg, revision, fuera_de_cartera, quien_atendio')
    .eq('monitora_id', ctx.uid).eq('fecha', dia).order('inicio', { ascending: false })), [dia]);
  return html`<${Card} titulo="Mis llamadas" acciones=${html`<input class="in" type="date" value=${dia} onChange=${(e) => setDia(e.target.value)} />`} flush>
    <${Estado} c=${c}>${(l) => !l.length ? html`<${Vacio} titulo="Sin llamadas ese día" />` : html`<div class="scroll"><table>
      <thead><tr><th>Hora</th><th>Cliente</th><th>Atendió</th><th>Duración</th><th>Estado</th><th>Revisión</th></tr></thead>
      <tbody>${l.map((x) => html`<tr>
        <td class="mono">${hora(x.inicio)}</td><td>${x.cliente_nombre}<div class="sub">${x.cliente}${x.fuera_de_cartera ? ' · fuera de cartera' : ''}</div></td>
        <td>${x.quien_atendio || '—'}</td><td class="mono">${duracion(x.duracion_seg)}</td>
        <td>${x.estado === 'abierta' ? html`<${Btn} sm variant="ghost" onClick=${() => ctx.navegar('llamadas', { llamada: x.id })}>Continuar<//>` : 'Cerrada'}</td>
        <td><${Chip} tono=${{ confirmada: 'teal', devuelta: 'red', pendiente: '' }[x.revision]}>${x.revision}<//></td></tr>`)}</tbody></table></div>`}<//>
  <//>`;
}

// =====================================================================
// Editor de una llamada (abierta o devuelta)
// =====================================================================
function Editor({ ctx, id }) {
  const c = useCarga(async () => {
    const ll = await q(sb.from('v_llamadas').select('*').eq('id', id).maybeSingle());
    if (!ll) throw new Error('La llamada no existe o no es suya.');
    const [cli, dic, productos, marcas, actores, bloques, motivos, minimo] = await Promise.all([
      q(sb.from('clientes').select('*').eq('codigo', ll.cliente).single()),
      diccionario(), catalogo('productos'), catalogo('marcas'), catalogo('actores'),
      catalogo('tipos_bloque'), catalogo('motivos_baja'), parametro('duracion_minima_seg', 45)
    ]);
    const bajaPrevia = await q(sb.from('bajas_cliente').select('id, estado, llamada_id').eq('cliente', ll.cliente).eq('estado', 'pendiente'));
    // solicitudes ya creadas desde esta llamada (al corregir una devuelta no se repiten)
    const [precioPrevio, creditoPrevio] = await Promise.all([
      ctx.tiene('sol_precio') ? q(sb.from('solicitudes_precio').select('id').eq('llamada_id', id)) : [],
      ctx.tiene('sol_credito') ? q(sb.from('solicitudes_credito').select('id').eq('llamada_id', id)) : []
    ]);
    return { ll, cli, dic, productos, marcas, actores, bloques, motivos, minimo: Number(minimo), bajaPrevia,
      yaPrecio: precioPrevio.length > 0, yaCredito: creditoPrevio.length > 0 };
  }, [id]);
  return html`<${Estado} c=${c}>${(d) => html`<${Formulario} ctx=${ctx} d=${d} />`}<//>`;
}

function Formulario({ ctx, d }) {
  const { ll, cli, dic } = d;
  const editable = ll.monitora_id === ctx.uid && (ll.estado === 'abierta' || ll.revision === 'devuelta');
  const previo = ll.datos_autorizados && ll.datos_autorizados.version ? ll.datos_autorizados : null;
  const [form, setForm] = useState(previo ? previo.form : {
    quien_atendio: ll.quien_atendio || '', telefono_contacto: ll.telefono_contacto || cli.telefonos || '',
    tercero_nombre: ll.tercero_nombre || '', tercero_relacion: ll.tercero_relacion || '' });
  const [bloques, setBloques] = useState(previo ? previo.bloques : []);
  const [nota, setNota] = useState(ll.nota_original || '');
  const [lineas, setLineas] = useState(previo ? previo.consumo.map((l) => ({ ...l, _id: nuevoId() })) : []);
  const [cobro, setCobro] = useState(previo ? previo.cobro : []);
  const [sinc, setSinc] = useState(!previo);           // la ficha sigue a la nota hasta que se edite a mano
  const [acc, setAcc] = useState(previo ? previo.acciones : { precio: false, credito: false, baja: null, pedido: '', queja: '' });
  const [ocupado, setOcupado] = useState(false);
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(t); }, []);

  // el bot corre en cada cambio de nota (es determinístico y tarda < 1 ms)
  const prop = useMemo(() => window.ParserBot.analizar(nota, dic), [nota, dic]);
  useEffect(() => {
    if (!sinc) return;
    setLineas(prop.consumo.map(desdeBot));
    setCobro(prop.cobro.map((x) => ({ ...x, revisado: false })));
  }, [prop, sinc]);

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const editarLinea = (lid, cambios) => { setSinc(false); setLineas((ls) => ls.map((l) => (l._id === lid ? { ...l, ...cambios } : l))); };
  const quitarLinea = (lid) => { setSinc(false); setLineas((ls) => ls.filter((l) => l._id !== lid)); };
  const tieneBloque = (t) => bloques.some((b) => b.tipo === t);
  function toggleBloque(t) {
    setBloques((bs) => (bs.some((b) => b.tipo === t) ? bs.filter((b) => b.tipo !== t) : bs.concat([{ tipo: t, detalle: '' }])));
  }
  const seg = Math.max(0, Math.round(((ll.cierre ? new Date(ll.cierre).getTime() : ahora) - new Date(ll.inicio).getTime()) / 1000));

  // ---------------- validación antes de cerrar
  const faltas = [];
  if (!form.quien_atendio) faltas.push('Indique quién atendió');
  if (form.quien_atendio === 'Familiar o tercero' && !form.tercero_nombre.trim()) faltas.push('Nombre del tercero');
  if (!bloques.length) faltas.push('Marque al menos un tipo de gestión');
  bloques.forEach((b) => {
    const t = d.bloques.find((x) => x.codigo === b.tipo);
    if (t && t.requiere_detalle && !b.detalle.trim()) faltas.push('Detalle de "' + t.nombre + '"');
  });
  lineas.forEach((l, i) => {
    if (!l.producto && !l.marca_competencia) faltas.push(`Línea ${i + 1}: elija producto o marca`);
    if (l.confirmar && !l.revisada) faltas.push(`Línea ${i + 1}: confirme lo marcado en ámbar`);
  });
  cobro.forEach((x, i) => { if (x.confirmar && !x.revisado) faltas.push(`Cobro ${i + 1}: confirme el monto`); });
  if (acc.baja) {
    const m = d.motivos.find((x) => x.codigo === acc.baja.motivo);
    if (!m) faltas.push('Motivo de la baja');
    else if (m.requiere_detalle && !(acc.baja.detalle || '').trim()) faltas.push('Detalle de la baja');
  }

  function datos() {
    const limpias = lineas.map(({ _id, revisada, origen, ...l }) => ({ ...l, revisada, origen }));
    const bloquesFinal = bloques.map((b) => (b.tipo === 'cobro' ? { ...b, datos: { cobro } } : b));
    const anot = [];
    if (acc.pedido.trim()) anot.push({ tipo: 'pedido', texto: acc.pedido.trim() });
    if (acc.queja.trim()) anot.push({ tipo: 'queja', texto: acc.queja.trim() });
    return {
      ...form, nota_original: nota, propuesta_bot: prop, parser_version: prop.parser_version, dic_version: prop.dic_version,
      datos_autorizados: { version: 1, form, bloques, consumo: limpias, cobro, acciones: acc },
      bloques: bloquesFinal,
      consumo: window.ParserBot.aFilasConsumo(limpias, null, null).map(({ llamada_id, bloque_id, ...f }) => f),
      anotaciones: anot,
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
      if (pPrecio || pCredito) toast('No tiene el módulo para crear la solicitud marcada; avise a su supervisora.', 'warn', 8000);
      ctx.navegar('llamadas', { tab: 'nueva' });
    } catch (e) { setOcupado(false); }
  }

  if (!editable) {
    return html`<${Pagina} titulo="Llamada"><${Banner} tipo="warn">Esta llamada ya está cerrada y en revisión; no se puede editar.<//>
      <${Btn} variant="ghost" onClick=${() => ctx.navegar('llamadas')}>Volver<//><//>`;
  }
  const sugeridos = prop.bloques_sugeridos.filter((b) => !tieneBloque(b));
  return html`<${Pagina} titulo=${cli.nombre} texto=${`${cli.codigo} · ${cli.categoria} · ruta ${cli.ruta || '—'}`}>
    ${ll.revision === 'devuelta' && html`<${Banner} tipo="error"><b>Devuelta por ${ll.revisado_por_nombre}:</b> ${ll.revision_motivo}<br/>Corrija y pulse "Corregir y reenviar".<//>`}
    ${ll.fuera_de_cartera && html`<${Banner} tipo="warn">Cliente fuera de su cartera: la llamada queda marcada.<//>`}
    <div class="stats">
      <div class="stat"><div class="k">Tiempo de llamada</div><div class=${'reloj' + (seg < d.minimo ? ' corta' : '')}>${duracion(seg)}</div></div>
      <${StatC} k="Saldo en sistema" v=${dinero(cli.saldo_sistema)} />
      <${StatC} k="Rotación" v=${num(cli.rotacion)} />
      <${StatC} k="Límite de crédito" v=${dinero(cli.limite_credito)} />
      <${StatC} k="Última compra" v=${fecha(cli.ultima_compra)} />
    </div>

    <${Card} eyebrow="PASO 2" titulo="Contacto">
      <div class="grid">
        <${Campo} label="¿Quién atendió?" req><${Seg} opciones=${ATENDIO} valor=${form.quien_atendio} onChange=${set('quien_atendio')} mal=${!form.quien_atendio} /><//>
        <${Campo} label="Teléfono de contacto"><input class="in mono" value=${form.telefono_contacto} onInput=${(e) => set('telefono_contacto')(e.target.value)} /><//>
        ${form.quien_atendio === 'Familiar o tercero' && html`
          <${Campo} label="Nombre del tercero" req><input class="in" value=${form.tercero_nombre} onInput=${(e) => set('tercero_nombre')(e.target.value)} /><//>
          <${Campo} label="Relación"><input class="in" value=${form.tercero_relacion} onInput=${(e) => set('tercero_relacion')(e.target.value)} /><//>`}
      </div>
    <//>

    <${Card} titulo="Tipo de gestión" eyebrow="BLOQUES DE LA LLAMADA">
      <div class="toggles">
        ${d.bloques.map((b) => html`<button class=${tieneBloque(b.codigo) ? 'on' : sugeridos.includes(b.codigo) ? 'sug' : ''} onClick=${() => toggleBloque(b.codigo)}>${b.nombre}</button>`)}
      </div>
      ${sugeridos.length > 0 && html`<div class="hint">El bot sugiere: ${sugeridos.join(', ')} (borde punteado).</div>`}
      ${bloques.filter((b) => (d.bloques.find((x) => x.codigo === b.tipo) || {}).requiere_detalle).map((b) => html`
        <${Campo} cls="block" label=${'Detalle de "' + (d.bloques.find((x) => x.codigo === b.tipo) || {}).nombre + '"'} req>
          <input class=${'in' + (!b.detalle.trim() ? ' bad' : '')} value=${b.detalle}
            onInput=${(e) => setBloques((bs) => bs.map((x) => (x.tipo === b.tipo ? { ...x, detalle: e.target.value } : x)))} />
        <//>`)}
    <//>

    <div class="dos">
      <${Card} eyebrow="ASISTENTE" titulo="Nota de la llamada">
        <textarea class="in nota-in" placeholder="Ej.: 3 qq ss c/s a molsa, famosa 2 qq a dist. molina; ab $50 c/15d"
          value=${nota} onInput=${(e) => setNota(e.target.value)}></textarea>
        <div class="hint">El bot lee la nota mientras escribe y arma la ficha. Lo dudoso queda en ámbar.</div>
        ${prop.alertas.map((a) => html`<div class="hint warn">⚠ ${a.texto}</div>`)}
        ${!sinc && html`<div class="row" style="margin-top:10px"><span class="small muted">Editó la ficha a mano; ya no sigue a la nota.</span>
          <${Btn} sm variant="ghost" onClick=${() => setSinc(true)}>Volver a armar la ficha desde la nota<//></div>`}
      <//>
      <${Card} eyebrow="PARA CERRAR" titulo="Acciones derivadas">
        <div class="stack" style="gap:10px">
          ${ctx.tiene('sol_precio') && html`<label class="check"><input type="checkbox" checked=${acc.precio} disabled=${d.yaPrecio} onChange=${(e) => setAcc({ ...acc, precio: e.target.checked })} /> Solicitud de precio ${d.yaPrecio ? html`<span class="small muted">(ya enviada desde esta llamada)</span>` : '(se abre al cerrar)'}</label>`}
          ${ctx.tiene('sol_credito') && html`<label class="check"><input type="checkbox" checked=${acc.credito} disabled=${d.yaCredito} onChange=${(e) => setAcc({ ...acc, credito: e.target.checked })} /> Solicitud de crédito ${d.yaCredito ? html`<span class="small muted">(ya enviada desde esta llamada)</span>` : '(se abre al cerrar)'}</label>`}
          <label class="check"><input type="checkbox" checked=${!!acc.baja} disabled=${d.bajaPrevia.length > 0}
            onChange=${(e) => setAcc({ ...acc, baja: e.target.checked ? { motivo: '', detalle: '' } : null })} /> Baja de cliente
            ${d.bajaPrevia.length > 0 && html`<span class="small muted"> (ya hay una baja pendiente)</span>`}</label>
          ${acc.baja && html`<div class="grid" style="width:100%">
            <${Campo} label="Motivo" req><select class=${'in' + (!acc.baja.motivo ? ' bad' : '')} value=${acc.baja.motivo} onChange=${(e) => setAcc({ ...acc, baja: { ...acc.baja, motivo: e.target.value } })}>
              <option value="">—</option>${d.motivos.map((m) => html`<option value=${m.codigo}>${m.nombre}</option>`)}</select><//>
            <${Campo} label="Detalle" req=${(d.motivos.find((m) => m.codigo === acc.baja.motivo) || {}).requiere_detalle}>
              <input class="in" value=${acc.baja.detalle} onInput=${(e) => setAcc({ ...acc, baja: { ...acc.baja, detalle: e.target.value } })} /><//>
          </div>`}
          <${Campo} cls="full" label="Pedido"><textarea class="in" rows="2" value=${acc.pedido} onInput=${(e) => setAcc({ ...acc, pedido: e.target.value })}></textarea><//>
          <${Campo} cls="full" label="Queja"><textarea class="in" rows="2" value=${acc.queja} onInput=${(e) => setAcc({ ...acc, queja: e.target.value })}></textarea><//>
        </div>
      <//>
    </div>

    <${Card} eyebrow="FICHA DE AUTORIZACIÓN" titulo="Consumo" acciones=${html`<${Btn} sm variant="ghost" onClick=${() => { setSinc(false); setLineas((l) => l.concat([lineaVacia()])); }}>+ Línea<//>`}>
      ${!lineas.length && html`<div class="muted small">Sin productos. Escriba la nota o agregue una línea.</div>`}
      ${lineas.map((l, i) => html`<${LineaFicha} key=${l._id} n=${i + 1} l=${l} d=${d} onCambio=${(c) => editarLinea(l._id, c)} onQuitar=${() => quitarLinea(l._id)} />`)}
      ${cobro.length > 0 && html`<div class="block"><div class="k">Cobro detectado</div>${cobro.map((x, i) => html`
        <div class=${'ficha-l' + (x.confirmar && !x.revisado ? ' confirmar' : ' ok')}>
          <div class="fila">
            <${Campo} label="Tipo"><div class="ro">${x.tipo}</div><//>
            <${Campo} label="Monto"><input class=${'in mono' + (x.confirmar ? ' amb' : '')} type="number" step="0.01" value=${x.monto ?? ''}
              onInput=${(e) => setCobro((cs) => cs.map((y, k) => (k === i ? { ...y, monto: aNum(e.target.value) } : y)))} /><//>
            <${Campo} label="Frecuencia"><select class="in" value=${x.frecuencia || ''} onChange=${(e) => setCobro((cs) => cs.map((y, k) => (k === i ? { ...y, frecuencia: e.target.value || null } : y)))}>
              <option value="">—</option>${FRECUENCIAS.map((f) => html`<option value=${f}>${ETIQUETA_FREC[f]}</option>`)}</select><//>
          </div>
          ${(x.alertas || []).map((a) => html`<div class="alertas">⚠ ${a.texto}</div>`)}
          ${x.confirmar && html`<div class="pie"><span></span><label class="check"><input type="checkbox" checked=${x.revisado}
            onChange=${(e) => setCobro((cs) => cs.map((y, k) => (k === i ? { ...y, revisado: e.target.checked } : y)))} /> Revisado</label></div>`}
        </div>`)}</div>`}
    <//>

    ${faltas.length > 0 && html`<${Banner} tipo="warn"><b>Antes de cerrar:</b> ${faltas.join(' · ')}<//>`}
    <div class="actions">
      <${Btn} onClick=${() => guardar(true)} disabled=${ocupado || faltas.length > 0}>${ll.revision === 'devuelta' ? 'Corregir y reenviar' : 'Autorizar y cerrar llamada'}<//>
      ${ll.estado === 'abierta' && html`<${Btn} variant="ghost" onClick=${() => guardar(false)} disabled=${ocupado}>Guardar borrador<//>`}
      <${Btn} variant="ghost" onClick=${() => ctx.navegar('llamadas', { tab: 'curso' })}>Salir sin guardar<//>
    </div>
  <//>`;
}
const StatC = ({ k, v }) => html`<div class="stat"><div class="k">${k}</div><div class="v" style="font-size:18px">${v}</div></div>`;

function LineaFicha({ n, l, d, onCambio, onQuitar }) {
  const amb = l.confirmar && !l.revisada;
  const esMarca = !!l.marca_competencia && !l.producto;
  const equiv = l.marca_competencia ? (l.equivalentes && l.equivalentes.length ? l.equivalentes : []) : [];
  return html`<div class=${'ficha-l' + (amb ? ' confirmar' : ' ok')}>
    <div class="row" style="justify-content:space-between;margin-bottom:8px">
      <div><b class="mono">#${n}</b> <span class="texto">${l.texto_original || '(línea manual)'}</span> ${l.origen === 'bot' && html`<span class="bot">bot</span>`}</div>
      <button class="rm" title="Quitar" onClick=${onQuitar}>×</button>
    </div>
    <div class="fila">
      <${Campo} label="Producto nuestro">
        <${SelProducto} valor=${l.producto} productos=${d.productos} amb=${amb && !esMarca} onChange=${(v) => onCambio({ producto: v })} />
      <//>
      <${Campo} label="Marca competencia">
        <select class=${'in' + (amb && esMarca ? ' amb' : '')} value=${l.marca_competencia || ''} onChange=${(e) => onCambio({ marca_competencia: e.target.value || null, nos_compra: e.target.value ? false : l.nos_compra })}>
          <option value="">—</option>${d.marcas.map((m) => html`<option value=${m.codigo}>${m.codigo}</option>`)}</select>
      <//>
      <${Campo} label="Cantidad"><input class="in mono" type="number" step="0.01" value=${l.cantidad ?? ''} onInput=${(e) => onCambio({ cantidad: aNum(e.target.value) })} /><//>
      <${Campo} label="Unidad"><select class="in" value=${l.unidad || ''} onChange=${(e) => onCambio({ unidad: e.target.value || null })}>
        <option value="">—</option>${UNIDADES.map((u) => html`<option value=${u}>${u}</option>`)}</select><//>
      <${Campo} label="Frecuencia"><select class="in" value=${l.frecuencia || ''} onChange=${(e) => onCambio({ frecuencia: e.target.value || null })}>
        <option value="">—</option>${FRECUENCIAS.map((f) => html`<option value=${f}>${ETIQUETA_FREC[f]}${f === 'dia_especifico' && l.dia ? ': ' + l.dia : ''}</option>`)}</select><//>
      <${Campo} label="Le compra a"><select class="in" value=${l.proveedor || ''} onChange=${(e) => onCambio({ proveedor: e.target.value || null, nos_compra: e.target.value ? e.target.value === 'DISTHARSA' : null })}>
        <option value="">—</option>${d.actores.map((a) => html`<option value=${a.codigo}>${a.codigo}</option>`)}</select><//>
      <${Campo} label="¿Nos compra?"><${Seg} mini opciones=${[{ v: true, l: 'Sí' }, { v: false, l: 'No' }]} valor=${l.nos_compra} onChange=${(v) => onCambio({ nos_compra: v === '' ? null : v })} /><//>
      <${Campo} label="Precio"><input class=${'in mono' + (l.alertas.some((a) => a.codigo === 'precio_inferido') && amb ? ' amb' : '')} type="number" step="0.01" value=${l.precio ?? ''} onInput=${(e) => onCambio({ precio: aNum(e.target.value) })} /><//>
    </div>
    ${l.candidatos && l.candidatos.length > 0 && html`<div class="cand"><span class="small muted">Candidatos:</span>${l.candidatos.map((c) => html`
      <button onClick=${() => onCambio(d.productos.some((p) => p.codigo === c) ? { producto: c } : { marca_competencia: c })}>${c}</button>`)}</div>`}
    ${equiv.length > 0 && html`<div class="hint">Equivale a: <b class="mono">${equiv.join(', ')}</b></div>`}
    ${l.alertas.length > 0 && html`<div class="alertas">${l.alertas.map((a) => html`<div>⚠ ${a.texto}</div>`)}</div>`}
    <div class="pie">
      <label class="check" style="padding:0"><input type="checkbox" checked=${l.no_consume} onChange=${(e) => onCambio({ no_consume: e.target.checked })} /> No lo consume</label>
      ${l.confirmar && html`<label class="check" style="padding:0"><input type="checkbox" checked=${l.revisada} onChange=${(e) => onCambio({ revisada: e.target.checked })} /> <b>Revisado y correcto</b></label>`}
    </div>
  </div>`;
}
