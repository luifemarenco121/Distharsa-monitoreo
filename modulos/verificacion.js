// Módulo VERIFICACIÓN (Gloria): meta diaria por monitora, filtros de llamadas
// cortas y fuera de cartera, nota original contra lo autorizado, y
// Confirmar / Devolver con motivo. Nadie verifica su propia llamada.
// Paso 7: al confirmar, la supervisora escribe el resumen (lo único que verán las
// monitoras en el historial del cliente) y ve el saldo que dijo el cliente.
import {
  html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Modal, ModalTexto, Estado, useCarga, accion,
  dinero, num, hora, fecha, fechaHora, duracion, etiquetaFrec
, Combo, toast, ModalEliminar, esSupervision, useEffect, Tabs, ClienteTxt, TituloCli, FichaCliente } from '../ui.js';
import { sb, q, catalogo, parametro, hoyISO } from '../supabase-client.js';
import { Historial, textoSaldo, difSaldo, saldoCliente, MOTIVO_SALDO, etiquetaMotivo, Razon, razonTxt } from './llamadas.js';

const TONO = { confirmada: 'teal', devuelta: 'red', pendiente: 'amber' };
// (paso 16) diferencia = lo que dice el cliente (contado o crédito en 0 = $0) menos el sistema al llamar
function chipSaldo(l) {
  const d = difSaldo(l.saldo_respuesta, l.saldo_segun_cliente, l.saldo_al_llamar);
  if (d !== null) {
    const base = Math.abs(d) < 0.01 ? html`<${Chip} tono="teal">cuadra<//>` : html`<${Chip} tono="red">${d > 0 ? '+' : '−'}${dinero(Math.abs(d))}<//>`;
    return html`${base}${l.saldo_motivo ? html`<div class=${'sub' + (l.saldo_motivo === 'posible_robo' ? ' txt-red' : '')}>${etiquetaMotivo(l.saldo_motivo)}</div>` : ''}`;
  }
  if (l.saldo_respuesta === 'no_sabe') return html`<span class="small muted">no sabe</span>`;
  if (l.saldo_respuesta === 'no_pregunto') return html`<span class="small muted">no se preguntó</span>`;
  return html`<span class="small muted">—</span>`;
}

export default function Verificacion({ ctx }) {
  const tab = ctx.params.tab === 'saldos' ? 'saldos' : 'llamadas';
  return html`<${Pagina} titulo="Verificación de llamadas" texto="Confirme o devuelva con motivo. Las llamadas cortas se marcan, no se bloquean.">
    <${Tabs} valor=${tab} onChange=${(t) => ctx.navegar('verificacion', t === 'saldos' ? { tab: t } : {})} opciones=${[{ id: 'llamadas', label: 'Llamadas' }, { id: 'saldos', label: 'Diferencias de saldo' }]} />
    ${tab === 'saldos' ? html`<${Saldos} ctx=${ctx} />` : html`<${Llamadas} ctx=${ctx} />`}
  <//>`;
}

/* (paso 16) lista de llamadas cerradas cuyo saldo no cuadra con el sistema, por ruta */
const restarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
function Saldos({ ctx }) {
  const [f, setF] = useState({ desde: restarDias(hoyISO(), 30), hasta: hoyISO(), ruta: '', motivo: '' });
  const [ver, setVer] = useState(null);
  const minimo = useCarga(() => parametro('duracion_minima_seg', 45), []);
  const datos = useCarga(() => q(sb.from('v_saldo_diferencias').select('*').gte('fecha', f.desde).lte('fecha', f.hasta)
    .order('fecha', { ascending: false }).order('inicio', { ascending: false }).limit(2000)), [f.desde, f.hasta]);
  async function abrir(id) {
    const r = await accion(() => q(sb.from('v_llamadas').select('*').eq('id', id)));
    if (r && r.length) setVer(r[0]);
  }
  return html`<div class="filters">
      <${Campo} label="Desde"><input class="in" type="date" value=${f.desde} onChange=${(e) => setF({ ...f, desde: e.target.value })} /><//>
      <${Campo} label="Hasta"><input class="in" type="date" value=${f.hasta} onChange=${(e) => setF({ ...f, hasta: e.target.value })} /><//>
    </div>
    <${Estado} c=${datos}>${(l) => {
      const rutas = [...new Set(l.map((x) => x.ruta || ''))].sort();
      const lista = l.filter((x) => (!f.ruta || (x.ruta || '') === f.ruta) && (!f.motivo || x.saldo_motivo === f.motivo));
      const porRuta = {};
      lista.forEach((x) => { const k = x.ruta || '—'; porRuta[k] = porRuta[k] || { n: 0, robo: 0, suma: 0 }; porRuta[k].n++; porRuta[k].suma += Math.abs(Number(x.saldo_diferencia)); if (x.saldo_motivo === 'posible_robo') porRuta[k].robo++; });
      return html`
        <div class="filters">
          <${Campo} label="Ruta"><${Combo} valor=${f.ruta} label="Ruta" opciones=${[{ v: '', t: 'Todas' }].concat(rutas.map((r) => ({ v: r, t: r || '(sin ruta)' })))} onChange=${(v) => setF({ ...f, ruta: v })} /><//>
          <${Campo} label="Motivo"><${Combo} valor=${f.motivo} label="Motivo" opciones=${[{ v: '', t: 'Todos' }].concat(MOTIVO_SALDO.map((m) => ({ v: m.v, t: m.l })))} onChange=${(v) => setF({ ...f, motivo: v })} /><//>
        </div>
        ${!!lista.length && html`<${Card} eyebrow="POR RUTA" titulo="Resumen">
          <div class="scroll"><table><thead><tr><th>Ruta</th><th>Llamadas con diferencia</th><th>Posible robo o desvío</th><th>Suma de diferencias</th></tr></thead>
          <tbody>${Object.keys(porRuta).sort().map((k) => html`<tr><td class="mono">${k}</td><td class="mono">${porRuta[k].n}</td>
            <td class="mono" style=${porRuta[k].robo ? 'color:var(--red);font-weight:700' : ''}>${porRuta[k].robo}</td><td class="mono">${dinero(porRuta[k].suma)}</td></tr>`)}</tbody></table></div>
        <//>`}
        <${Card} titulo=${lista.length + ' diferencia(s) de saldo'} flush>
          ${!lista.length ? html`<${Vacio} titulo="Sin diferencias de saldo con esos filtros" />` : html`<div class="scroll"><table class="tabla-saldos">
            <thead><tr><th>Fecha</th><th>Ruta</th><th>Cliente</th><th>Monitora</th><th>Sistema</th><th>Cliente dice</th><th>Diferencia</th><th>Motivo</th><th></th></tr></thead>
            <tbody>${lista.map((x) => {
              const d = Number(x.saldo_diferencia);
              return html`<tr class=${x.saldo_motivo === 'posible_robo' ? 'fila-robo' : ''}>
                <td class="mono">${fecha(x.fecha)}</td><td class="mono">${x.ruta || '—'}</td>
                <td><${ClienteTxt} codigo=${x.cliente} nombre=${x.cliente_nombre} cat=${x.categoria} /></td><td>${x.monitora_nombre}</td>
                <td class="mono">${dinero(x.saldo_al_llamar)}</td><td class="mono">${dinero(x.saldo_cliente)}</td>
                <td class="mono" style="color:var(--red);font-weight:700">${d > 0 ? '+' : '−'}${dinero(Math.abs(d))}</td>
                <td>${x.saldo_motivo ? etiquetaMotivo(x.saldo_motivo) : html`<span class="muted">sin motivo</span>`}${x.saldo_motivo_detalle ? html`<div class="sub">${x.saldo_motivo_detalle}</div>` : ''}</td>
                <td><${Btn} sm variant="ghost" onClick=${() => abrir(x.id)}>Ver<//></td></tr>`;
            })}</tbody></table></div>`}
        <//>`;
    }}<//>
    ${ver && html`<${Detalle} l=${ver} ctx=${ctx} minimo=${Number(minimo.datos || 45)} onClose=${() => setVer(null)} onListo=${() => { setVer(null); datos.recargar(); }} />`}`;
}

function Llamadas({ ctx }) {
  const [dia, setDia] = useState(hoyISO());
  const [f, setF] = useState({ monitora: '', revision: 'pendiente', cortas: false, fuera: false });
  const [ver, setVer] = useState(null);
  const base = useCarga(async () => {
    const [usuarios, meta, minimo] = await Promise.all([catalogo('usuarios'), parametro('meta_llamadas_dia', 10), parametro('duracion_minima_seg', 45)]);
    return { usuarios, meta: Number(meta), minimo: Number(minimo) };
  }, []);
  const datos = useCarga(async () => {
    const [metas, llamadas] = await Promise.all([
      q(sb.from('v_meta_diaria').select('*').eq('fecha', dia)),
      q(sb.from('v_llamadas').select('*').eq('fecha', dia).eq('estado', 'cerrada').order('inicio'))
    ]);
    return { metas, llamadas };
  }, [dia]);
  // (paso 8) la lista se actualiza sola cada 15 s mientras no haya una llamada abierta
  useEffect(() => {
    if (ver) return;
    const t = setInterval(() => document.visibilityState === 'visible' && datos.recargar(), 15000);
    return () => clearInterval(t);
  }, [ver, dia]);

  return html`<div class="filters">
      <${Campo} label="Día"><input class="in" type="date" value=${dia} onChange=${(e) => setDia(e.target.value)} /><//>
    </div>
    <${Estado} c=${base}>${(b) => html`<${Estado} c=${datos}>${(d) => {
      const monitoras = b.usuarios.filter((u) => u.activo && (u.rol === 'monitora' || d.metas.some((m) => m.monitora_id === u.id)));
      const lista = d.llamadas.filter((l) => (!f.monitora || l.monitora_id === f.monitora)
        && (!f.revision || l.revision === f.revision)
        && (!f.cortas || l.duracion_seg < b.minimo) && (!f.fuera || l.fuera_de_cartera));
      return html`
        <${Card} eyebrow="META DIARIA" titulo=${'Meta: ' + b.meta + ' llamadas por monitora'}>
          <div class="metabar">${monitoras.map((u) => {
            const m = d.metas.find((x) => x.monitora_id === u.id) || { cerradas: 0, cortas: 0, devueltas: 0, fuera_de_cartera: 0 };
            const pct = Math.min(100, Math.round((m.cerradas / b.meta) * 100));
            return html`<div class="m"><b>${u.nombre}</b><div class="barra"><i class=${pct < 100 ? 'baja' : ''} style=${'width:' + pct + '%'}></i></div>
              <div class="n">${m.cerradas}/${b.meta}${m.cortas ? html` · <span style="color:var(--amber)">${m.cortas} cortas</span>` : ''}</div></div>`;
          })}</div>
        <//>
        <div class="filters">
          <${Campo} label="Monitora"><${Combo} valor=${f.monitora} label="Monitora" opciones=${[{ v: '', t: 'Todas' }].concat(monitoras.map((u) => ({ v: u.id, t: u.nombre })))} onChange=${(v) => setF({ ...f, monitora: v })} /><//>
          <${Campo} label="Revisión"><${Combo} valor=${f.revision} label="Revisión" opciones=${[{ v: '', t: 'Todas' }, { v: 'pendiente', t: 'Pendientes' }, { v: 'confirmada', t: 'Confirmadas' }, { v: 'devuelta', t: 'Devueltas' }]} onChange=${(v) => setF({ ...f, revision: v })} /><//>
          <label class="check"><input type="checkbox" checked=${f.cortas} onChange=${(e) => setF({ ...f, cortas: e.target.checked })} /> Solo cortas (menos de ${b.minimo} s)</label>
          <label class="check"><input type="checkbox" checked=${f.fuera} onChange=${(e) => setF({ ...f, fuera: e.target.checked })} /> Solo fuera de cartera</label>
        </div>
        <${Card} titulo=${lista.length + ' llamada(s)'} flush>
          ${!lista.length ? html`<${Vacio} titulo="Nada con esos filtros" />` : html`<div class="scroll"><table>
            <thead><tr><th>Hora</th><th>Monitora</th><th>Cliente</th><th>Duración</th><th>Atendió</th><th>Razón</th><th>Saldo</th><th>Revisión</th><th></th></tr></thead>
            <tbody>${lista.map((l) => {
              return html`<tr>
                <td class="mono">${hora(l.inicio)}</td><td>${l.monitora_nombre}</td>
                <td><${ClienteTxt} codigo=${l.cliente} nombre=${l.cliente_nombre} cat=${l.categoria} /><div class="sub">ruta ${l.ruta || '—'}${l.fuera_de_cartera ? ' · fuera de cartera' : ''}</div></td>
                <td class="mono" style=${l.duracion_seg < b.minimo ? 'color:var(--amber);font-weight:700' : ''}>${duracion(l.duracion_seg)}</td>
                <td>${l.quien_atendio || '—'}</td>
                <td><${Razon} bloques=${(l.datos_autorizados || {}).bloques} /></td>
                <td>${chipSaldo(l)}</td>
                <td><${Chip} tono=${TONO[l.revision]}>${l.revision}<//>${l.veces_devuelta ? html`<div class="sub">devuelta ${l.veces_devuelta}×</div>` : ''}</td>
                <td><${Btn} sm variant="ghost" onClick=${() => setVer(l)}>Ver<//></td></tr>`;
            })}</tbody></table></div>`}
        <//>
        ${ver && html`<${Detalle} l=${ver} ctx=${ctx} minimo=${b.minimo} onClose=${() => setVer(null)} onListo=${() => { setVer(null); datos.recargar(); }} />`}`;
    }}<//>`}<//>`;
}

function Detalle({ l, ctx, minimo, onClose, onListo }) {
  const [devolver, setDevolver] = useState(false);
  const [eliminar, setEliminar] = useState(false);
  const extra = useCarga(() => q(sb.from('llamada_anotaciones').select('tipo, texto').eq('llamada_id', l.id)), [l.id]);
  const da = l.datos_autorizados || {};
  const cons = useCarga(() => q(sb.from('llamada_consumo').select('*').eq('llamada_id', l.id).order('id')), [l.id]);
  const nuestras = (cons.datos || []).filter((c) => c.nos_compra);
  const competencia = (cons.datos || []).filter((c) => !c.nos_compra);
  const propia = l.monitora_id === ctx.uid;
  const [resumen, setResumen] = useState(l.resumen_supervisora || '');
  const resumenOk = resumen.trim().length > 0;
  async function revisar(revision, motivo) {
    const cambios = { revision, revision_motivo: motivo || null };
    if (revision === 'confirmada') cambios.resumen_supervisora = resumen.trim();
    // si la monitora cambió la llamada mientras se revisaba, no se confirma a ciegas
    // rango de 1 ms: algunos servidores devuelven la hora sin microsegundos
    const t = new Date(l.actualizado), desde = t.toISOString(), hasta = new Date(t.getTime() + 1).toISOString();
    const r = await accion(() => q(sb.from('llamadas').update(cambios).eq('id', l.id).gte('actualizado', desde).lt('actualizado', hasta).select('id')));
    if (!r.length) {
      toast('La monitora modificó esta llamada mientras usted la revisaba. Se recargó la lista: ábrala de nuevo.', 'warn', 8000);
      return onListo();
    }
    toast(revision === 'confirmada' ? 'Llamada confirmada' : 'Llamada devuelta a la monitora');
    onListo();
  }
  // texto de la llamada para pegarlo en Gemini (o donde Gloria haga el resumen)
  function textoParaCopiar() {
    const lin = [`Cliente: ${l.cliente} · ${l.cliente_nombre} · ${l.categoria || ''} · ruta ${l.ruta || '—'}`, `Llamada del ${fechaHora(l.inicio)} · monitora ${l.monitora_nombre}`,
      `Razón de la llamada: ${razonTxt(da.bloques) || '—'}`,
      `Atendió: ${l.quien_atendio || '—'}${l.tercero_nombre ? ' (' + l.tercero_nombre + ')' : ''}`];
    const sc = saldoCliente(l.saldo_respuesta, l.saldo_segun_cliente);
    if (sc !== null) lin.push(`Saldo: sistema ${dinero(l.saldo_al_llamar)}; el cliente dice ${dinero(sc)}${l.saldo_respuesta === 'contado' ? ' (contado)' : l.saldo_respuesta === 'credito_cero' ? ' (crédito, saldo 0)' : ''}`
      + (l.saldo_motivo ? `; motivo de la diferencia: ${etiquetaMotivo(l.saldo_motivo)}${l.saldo_motivo_detalle ? ' (' + l.saldo_motivo_detalle + ')' : ''}` : ''));
    else if (l.saldo_respuesta === 'no_sabe') lin.push(`Saldo: el cliente no lo supo (sistema ${dinero(l.saldo_al_llamar)})`);
    if (l.no_nos_compra) lin.push('Nos compra: nada');
    else if (nuestras.length) lin.push('Nos compra: ' + nuestras.map((c) => `${c.producto} ${num(c.cantidad)} ${etiquetaFrec(c.frecuencia) || ''}`.trim()).join('; '));
    if (competencia.length) lin.push('Competencia: ' + competencia.map((c) => `${c.proveedor || c.proveedor_otro || '?'} ${c.marca_competencia || c.producto || c.marca_otra || ''} ${num(c.cantidad)} ${etiquetaFrec(c.frecuencia) || ''}`.trim()).join('; '));
    lin.push('', 'Notas de la monitora:', l.nota_original || '(sin notas)');
    return lin.join('\n');
  }
  async function copiar() {
    const t = textoParaCopiar();
    try { await navigator.clipboard.writeText(t); }
    catch (e) {   // algunos navegadores o marcos no dejan usar el portapapeles moderno
      const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0';
      document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove();
    }
    toast('Notas copiadas: péguelas en Gemini y luego pegue aquí el resumen');
  }
  async function guardarResumen() {
    const r = await accion(() => q(sb.from('llamadas').update({ resumen_supervisora: resumen.trim() }).eq('id', l.id).select('id')), 'Resumen actualizado');
    if (r.length) onListo();
  }
  return html`<${Modal} kicker=${l.monitora_nombre + ' · ' + fechaHora(l.inicio)} titulo=${html`<${TituloCli} nombre=${l.cliente_nombre} />`} onClose=${onClose} ancho="1320">
    <div class="verif-cols"><div class="verif-main">
    <div class="verif-top">
      <${FichaCliente} codigo=${l.cliente} cat=${l.categoria} ruta=${l.ruta} nombre=${l.cliente_nombre} />
      <div class="stat"><div class="k">Razón de la llamada</div><div class="v chico"><${Razon} bloques=${da.bloques} /></div></div>
    </div>
    <div class="dl">
      <div><div class="k">Duración</div><div class="v mono" style=${l.duracion_seg < minimo ? 'color:var(--amber)' : ''}>${duracion(l.duracion_seg)}${l.duracion_seg < minimo ? ' (corta)' : ''}</div></div>
      <div><div class="k">Atendió</div><div class="v">${l.quien_atendio || '—'}${l.tercero_nombre ? ' · ' + l.tercero_nombre : ''}</div></div>
      <div><div class="k">Teléfono</div><div class="v mono">${l.telefono_contacto || '—'}</div></div>
      <div><div class="k">Cartera</div><div class="v">${l.fuera_de_cartera ? 'Fuera de cartera' : 'Propia'}</div></div>
      <div><div class="k">Revisión</div><div class="v"><${Chip} tono=${TONO[l.revision]}>${l.revision}<//></div></div>
      <div style="grid-column:span 2"><div class="k">Confirmación de saldo</div><div class="v">${textoSaldo(l)}</div></div>
      ${l.actualizado && l.cierre && new Date(l.actualizado) - new Date(l.cierre) > 60000 && html`<div><div class="k">Corregida por la monitora</div><div class="v">${fechaHora(l.actualizado)}</div></div>`}
    </div>
    ${l.revision_motivo && html`<div class="block"><${Banner} tipo="warn">Último motivo de devolución: ${l.revision_motivo}<//></div>`}
    <div class="dos block">
      <div>
        <div class="row" style="justify-content:space-between;align-items:center"><div class="kv">Notas de la llamada</div>
          <${Btn} sm variant="ghost" onClick=${copiar}>Copiar notas<//></div>
        <div class="note pre">${l.nota_original || '(sin notas)'}</div>
        ${l.comentarios_cliente && html`<div class="note pre" style="margin-top:8px">${l.comentarios_cliente}</div>`}
      </div>
      <div>
        <div class="kv">Lo que nos compra</div>
        ${l.no_nos_compra ? html`<div class="note"><b>No nos compra nada</b></div>`
          : nuestras.length ? html`<table><thead><tr><th>Producto</th><th>Cant.</th><th>Cada cuánto</th><th>Precio</th></tr></thead><tbody>
            ${nuestras.map((c) => html`<tr><td class="mono">${c.producto}</td><td class="mono">${num(c.cantidad)}</td><td>${etiquetaFrec(c.frecuencia) || '—'}</td><td class="mono">${dinero(c.precio)}</td></tr>`)}</tbody></table>`
          : html`<div class="note empty-txt">${l.quien_atendio === 'No contestó' ? 'No contestó' : 'Sin registro'}</div>`}
        <div class="kv" style="margin-top:12px">A quién le compra (competencia)</div>
        ${competencia.length ? html`<table><thead><tr><th>Proveedor</th><th>Qué</th><th>Cant.</th><th>Cada cuánto</th><th>Precio</th></tr></thead><tbody>
          ${competencia.map((c) => html`<tr><td>${c.proveedor || c.proveedor_otro || '—'}</td><td class="mono">${c.marca_competencia || c.producto || c.marca_otra || '—'}</td>
            <td class="mono">${num(c.cantidad)}</td><td>${etiquetaFrec(c.frecuencia) || '—'}</td><td class="mono">${dinero(c.precio)}</td></tr>`)}</tbody></table>` : html`<div class="note empty-txt">Sin competencia registrada</div>`}
        ${(da.cobro || []).map((c) => html`<div class="hint">Cobro: ${c.tipo} ${dinero(c.monto)} ${c.frecuencia || ''}</div>`)}
        ${da.acciones && da.acciones.baja && html`<div class="hint warn">Reportó baja: ${da.acciones.baja.motivo} ${da.acciones.baja.detalle || ''}</div>`}
        ${(extra.datos || []).map((a) => html`<div class="hint"><b>${a.tipo}:</b> ${a.texto}</div>`)}
      </div>
    </div>
    ${!propia && html`<div class="block resumen-sup">
      <label class="lbl">Resumen para la próxima llamada ${l.revision !== 'confirmada' ? html`<span class="req">*</span>` : ''}</label>
      <textarea class="in" rows="4" placeholder="Solo lo importante: compromisos de pago, a qué hora llamar, reclamos pendientes, precios ofrecidos…"
        value=${resumen} onInput=${(e) => setResumen(e.target.value)}></textarea>
      <div class="row" style="justify-content:space-between;margin-top:6px">
        <div class="hint" style="margin:0">Es lo ÚNICO que verán las monitoras de esta llamada en el historial del cliente.</div>
        <div class="row" style="gap:10px"><${Btn} sm variant="ghost" onClick=${() => setResumen('Sin novedades')}>Sin novedades<//>
</div>
      </div>
    </div>`}
    <div class="row end" style="margin-top:20px">
      ${esSupervision(ctx) && html`<${Btn} variant="ghost" onClick=${() => setEliminar(true)}>Eliminar…<//><span style="flex:1"></span>`}
      ${propia && html`<span class="propia">Es su propia llamada: no puede verificarla</span>`}
      ${!propia && l.revision !== 'confirmada' && !resumenOk && html`<span class="small muted">Escriba el resumen para poder confirmar</span>`}
      <${Btn} variant="danger" disabled=${propia} onClick=${() => setDevolver(true)}>Devolver con motivo<//>
      ${l.revision === 'confirmada'
        ? html`<${Btn} disabled=${propia || !resumenOk || resumen.trim() === (l.resumen_supervisora || '')} onClick=${guardarResumen}>Guardar resumen<//>`
        : html`<${Btn} disabled=${propia || !resumenOk} onClick=${() => revisar('confirmada')}>Confirmar<//>`}
    </div>
    ${eliminar && html`<${ModalEliminar} tipo="llamada" id=${l.id} que=${'la llamada a ' + l.cliente_nombre} cambiarCliente
      onCancelar=${() => setEliminar(false)} onListo=${() => { setEliminar(false); onListo(); }} />`}
    ${devolver && html`<${ModalTexto} titulo="Devolver llamada" etiqueta="¿Qué debe corregir la monitora?" boton="Devolver" variante="danger"
      onCancelar=${() => setDevolver(false)} onAceptar=${(t) => revisar('devuelta', t)} />`}
    </div>
    <aside class="verif-hist"><${Historial} cliente=${l.cliente} actual=${l.id} /></aside></div>
  <//>`;
}
