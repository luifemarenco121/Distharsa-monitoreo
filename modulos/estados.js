// Módulo ESTADOS DE CUENTA (paso 18, Diana): libro propio factura por factura que
// reemplaza la hoja "CONTROL DE CREDITO". Facturas de crédito (traídas del HIST),
// abonos reportados por las monitoras (efectivo: Diana; transferencia: Gloria; cheque: con
// su número de reserva), cheques por reservar
// y cuadre contra el saldo del sistema (SALFN de CLIENTE.DBF) en cada carga.
// Nada se borra: se anula con motivo.
import {
  html, useState, useEffect, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Modal, ModalTexto, Estado, useCarga, accion,
  BuscadorCliente, NumIn, Combo, dinero, fecha, fechaHora, ClienteTxt, TituloCli, FichaCliente, toast
} from '../ui.js';
import { sb, q, rpc, hoyISO, todas } from '../supabase-client.js';
import { FormAbono, VerFoto, etiquetaForma, TONO_ABONO, ETQ_ABONO, ETQ_CHEQUE } from './abonos.js';

const HIST = {
  cuadra: { t: 'cuadra con HIST', tono: 'teal' },
  retencion: { t: 'retención 1 %', tono: 'teal' },
  monto_distinto: { t: 'monto distinto al HIST', tono: 'red' },
  otro_cliente: { t: 'en HIST con otro código', tono: 'amber' },
  no_encontrada: { t: 'no está en HIST', tono: 'amber' },
  no_aplica: { t: 'saldo anterior', tono: '' }
};
const ChipHist = ({ f }) => {
  const h = HIST[f.hist_estado] || { t: f.hist_estado, tono: '' };
  return html`<${Chip} tono=${h.tono}>${h.t}${f.hist_estado === 'otro_cliente' && f.hist_cliente ? ' ' + f.hist_cliente : ''}<//>`;
};
const Dif = ({ v }) => (v === null || v === undefined ? html`<span class="muted">—</span>` : Math.abs(v) < 0.01
  ? html`<${Chip} tono="teal">cuadra<//>` : html`<${Chip} tono="red">${v > 0 ? 'sistema +' : 'sistema −'}${dinero(Math.abs(v))}<//>`);

export default function Estados({ ctx }) {
  const p = ctx.params;
  if (p.cliente) return html`<${EstadoCuenta} ctx=${ctx} cliente=${p.cliente} />`;
  const tab = ['clientes', 'factura', 'abonos', 'cheques', 'cuadre'].includes(p.tab) ? p.tab : 'clientes';
  const ir = (t) => ctx.navegar('estados', t === 'clientes' ? {} : { tab: t });
  const pend = useCarga(() => q(sb.from('cxc_abonos').select('id', { count: 'exact', head: false }).eq('estado', 'reportado')), [tab]);
  const npend = pend.datos ? pend.datos.length : 0;
  return html`<${Pagina} titulo="Estados de cuenta" texto="Facturas de crédito y abonos de cada cliente. Lo que está aquí es el saldo correcto; el sistema se compara contra esto en cada carga de CLIENTE.DBF.">
    <${Tabs} valor=${tab} onChange=${ir} opciones=${[
      { id: 'clientes', label: 'Clientes' },
      { id: 'factura', label: 'Agregar factura' },
      { id: 'abonos', label: 'Abonos por confirmar', badge: npend || '' },
      { id: 'cheques', label: 'Cheques' },
      { id: 'cuadre', label: 'Cuadre con el sistema' }]} />
    ${tab === 'clientes' && html`<${Clientes} ctx=${ctx} />`}
    ${tab === 'factura' && html`<${NuevaFactura} ctx=${ctx} />`}
    ${tab === 'abonos' && html`<${AbonosPorConfirmar} ctx=${ctx} onCambio=${pend.recargar} />`}
    ${tab === 'cheques' && html`<${Cheques} ctx=${ctx} />`}
    ${tab === 'cuadre' && html`<${Cuadre} ctx=${ctx} />`}
  <//>`;
}

// ------------------------------------------------------------------ clientes
function Clientes({ ctx }) {
  const [f, setF] = useState({ txt: '', ruta: '', solo: '' });
  const c = useCarga(() => todas(() => sb.from('v_cxc_clientes').select('*').order('cliente')), []);
  return html`<${Estado} c=${c}>${(l) => {
    const rutas = [...new Set(l.map((x) => x.ruta || ''))].sort();
    const t = f.txt.trim().toLowerCase();
    const lista = l.filter((x) => (!t || x.cliente.toLowerCase().includes(t) || (x.cliente_nombre || '').toLowerCase().includes(t))
      && (!f.ruta || (x.ruta || '') === f.ruta)
      && (f.solo !== 'saldo' || Number(x.saldo_libro) > 0.005)
      && (f.solo !== 'vencido' || Number(x.vencido) > 0.005)
      && (f.solo !== 'dif' || Math.abs(Number(x.diferencia)) >= 0.01));
    const tot = lista.reduce((s, x) => s + Number(x.saldo_libro || 0), 0);
    return html`<div class="filters">
        <${Campo} label="Buscar"><input class="in" placeholder="Código o nombre" value=${f.txt} onInput=${(e) => setF({ ...f, txt: e.target.value })} /><//>
        <${Campo} label="Ruta"><${Combo} valor=${f.ruta} label="Ruta" opciones=${[{ v: '', t: 'Todas' }].concat(rutas.map((r) => ({ v: r, t: r || '(sin ruta)' })))} onChange=${(v) => setF({ ...f, ruta: v })} /><//>
        <${Campo} label="Mostrar"><${Combo} valor=${f.solo} label="Mostrar" opciones=${[{ v: '', t: 'Todos' }, { v: 'saldo', t: 'Con saldo' }, { v: 'vencido', t: 'Con facturas vencidas' }, { v: 'dif', t: 'No cuadra con el sistema' }]} onChange=${(v) => setF({ ...f, solo: v })} /><//>
      </div>
      <${Card} titulo=${lista.length + ' cliente(s) · saldo ' + dinero(tot)} flush>
        ${!lista.length ? html`<${Vacio} titulo="Sin clientes" texto="Cuando agregue facturas de crédito, los clientes aparecen aquí." />` : html`<div class="scroll"><table>
          <thead><tr><th>Cliente</th><th>Ruta</th><th class="num">Facturas</th><th class="num">Saldo (libro)</th><th class="num">Sistema</th><th>Cuadre</th><th class="num">Vencido</th><th></th></tr></thead>
          <tbody>${lista.map((x) => html`<tr>
            <td><${ClienteTxt} codigo=${x.cliente} nombre=${x.cliente_nombre} cat=${x.categoria} /></td>
            <td class="mono">${x.ruta || '—'}</td>
            <td class="num mono">${x.facturas_pendientes}</td>
            <td class="num mono"><b>${dinero(x.saldo_libro)}</b>${Number(x.por_confirmar) > 0 ? html`<div class="sub">${dinero(x.por_confirmar)} por confirmar</div>` : ''}</td>
            <td class="num mono">${dinero(x.saldo_sistema)}</td>
            <td><${Dif} v=${Number(x.diferencia)} /></td>
            <td class="num mono" style=${Number(x.vencido) > 0 ? 'color:var(--red);font-weight:700' : ''}>${Number(x.vencido) > 0 ? dinero(x.vencido) : '—'}${x.max_dias > 0 ? html`<div class="sub">${x.max_dias} días</div>` : ''}</td>
            <td><${Btn} sm variant="ghost" onClick=${() => ctx.navegar('estados', { cliente: x.cliente })}>Estado de cuenta<//></td></tr>`)}</tbody></table></div>`}
      <//>`;
  }}<//>`;
}

// ------------------------------------------------------------------ estado de cuenta de un cliente
function EstadoCuenta({ ctx, cliente }) {
  const [todasF, setTodasF] = useState(false);
  const [modal, setModal] = useState(null);     // 'factura' | 'abono' | {anular} | {rechazar}
  const c = useCarga(async () => {
    const [cli, res, facturas, abonos] = await Promise.all([
      q(sb.from('clientes').select('codigo, nombre, categoria, ruta, saldo_sistema, limite_credito, plazo, telefonos').eq('codigo', cliente).maybeSingle()),
      q(sb.from('v_cxc_clientes').select('*').eq('cliente', cliente)),
      q(sb.from('v_cxc_facturas').select('*').eq('cliente', cliente).order('fecha').order('id')),
      q(sb.from('v_cxc_abonos').select('*').eq('cliente', cliente).order('fecha', { ascending: false }).order('registrado_en', { ascending: false }))]);
    return { cli, r: res[0] || null, facturas, abonos };
  }, [cliente]);
  const listo = () => { setModal(null); c.recargar(); };
  return html`<${Estado} c=${c}>${({ cli, r, facturas, abonos }) => {
    if (!cli) return html`<${Banner} tipo="error">El cliente ${cliente} no existe.<//>`;
    const visibles = facturas.filter((x) => todasF || Number(x.saldo) > 0.005);
    const saldo = r ? Number(r.saldo_libro) : 0;
    const vencido = facturas.filter((x) => Number(x.saldo) > 0.005 && x.dias_vencida > 0).reduce((s, x) => s + Number(x.saldo), 0);
    return html`<${Pagina} titulo=${html`<${TituloCli} nombre=${cli.nombre} />`} texto=${'Estado de cuenta al ' + fecha(hoyISO()) + ' · plazo ' + (Number(String(cli.plazo || '').replace(/\D/g, '')) || 7) + ' días'}>
      <div class="row no-print" style="margin-bottom:14px;gap:8px">
        <${Btn} variant="ghost" onClick=${() => ctx.navegar('estados', {})}>← Clientes<//>
        <span style="flex:1"></span>
        <${Btn} variant="ghost" onClick=${() => setModal('factura')}>Agregar factura<//>
        <${Btn} variant="ghost" onClick=${() => setModal('abono')}>Registrar abono<//>
        <${Btn} variant="ghost" onClick=${() => setModal({ teams: textoTeams(cli, facturas, abonos) })}>Copiar para Teams<//>
        <${Btn} onClick=${() => window.print()}>Imprimir<//>
      </div>
      <div class="solo-print imp-cab"><b>DISTHARSA</b> · Estado de cuenta · ${cli.codigo} ${cli.nombre} · al ${fecha(hoyISO())}</div>
      <div class="stats">
        <${FichaCliente} codigo=${cli.codigo} cat=${cli.categoria} ruta=${cli.ruta} nombre=${cli.nombre} />
        <div class="stat"><div class="k">Saldo</div><div class="v">${dinero(saldo)}</div></div>
        <div class="stat"><div class="k">Vencido</div><div class=${'v' + (vencido > 0 ? ' rojo' : '')}>${dinero(vencido)}</div></div>
        <div class="stat no-print"><div class="k">Sistema (SALFN)</div><div class="v">${dinero(cli.saldo_sistema)}</div><div style="margin-top:4px"><${Dif} v=${r ? Number(r.diferencia) : null} /></div></div>
      </div>
      ${r && r.causa && Math.abs(Number(r.diferencia)) >= 0.01 && html`<div class="no-print"><${Banner} tipo="warn"><b>Posible causa:</b> ${r.causa}<//></div>`}
      ${r && Number(r.pendiente_aplicar) > 0 && html`<div class="no-print"><${Banner} tipo="info">${dinero(r.pendiente_aplicar)} en abonos confirmados aquí que el sistema todavía no refleja (se marca aplicado cuando cuadra una carga de CLIENTE.DBF).<//></div>`}
      <${Card} titulo="Facturas" acciones=${html`<label class="check no-print"><input type="checkbox" checked=${todasF} onChange=${(e) => setTodasF(e.target.checked)} /> Ver pagadas y anuladas</label>`} flush>
        ${!visibles.length ? html`<${Vacio} titulo="Sin facturas pendientes" />` : html`<div class="scroll"><table>
          <thead><tr><th>Factura</th><th>Fecha</th><th>Vence</th><th class="num">Monto</th><th class="num">Abonado</th><th class="num">Saldo</th><th class="no-print">HIST</th><th class="no-print"></th></tr></thead>
          <tbody>${visibles.map((x) => html`<tr class=${x.estado === 'anulada' ? 'anulada' : ''}>
            <td class="mono"><b>${x.documento}</b>${x.tipo === 'saldo_anterior' ? html`<div class="sub">saldo anterior</div>` : ''}${x.nota ? html`<div class="sub">${x.nota}</div>` : ''}</td>
            <td class="mono">${fecha(x.fecha)}</td>
            <td class="mono" style=${Number(x.saldo) > 0 && x.dias_vencida > 0 ? 'color:var(--red);font-weight:700' : ''}>${fecha(x.vence)}${Number(x.saldo) > 0 && x.dias_vencida > 0 ? html`<div class="sub">${x.dias_vencida} días vencida</div>` : ''}</td>
            <td class="num mono">${dinero(x.monto)}</td><td class="num mono">${Number(x.abonado) ? dinero(x.abonado) : '—'}</td>
            <td class="num mono"><b>${x.estado === 'anulada' ? 'anulada' : dinero(x.saldo)}</b>${x.estado === 'anulada' ? html`<div class="sub">${x.anulada_motivo}</div>` : ''}</td>
            <td class="no-print"><${ChipHist} f=${x} />${x.hist_total && x.hist_estado !== 'cuadra' ? html`<div class="sub">HIST ${dinero(x.hist_total)}</div>` : ''}</td>
            <td class="no-print">${x.estado === 'activa' && html`<${Btn} sm variant="ghost" onClick=${() => setModal({ anular: x })}>Anular<//>`}</td></tr>`)}</tbody>
          <tfoot><tr><td colspan="5"><b>Saldo total</b></td><td class="num mono"><b>${dinero(facturas.filter((x) => x.estado === 'activa').reduce((s, x) => s + Number(x.saldo), 0))}</b></td><td class="no-print" colspan="2"></td></tr></tfoot>
          </table></div>`}
      <//>
      <${Card} titulo="Abonos" flush>
        ${!abonos.length ? html`<${Vacio} titulo="Sin abonos" />` : html`<div class="scroll"><table>
          <thead><tr><th>Fecha</th><th>Nota</th><th class="num">Monto</th><th>Forma</th><th>Aplicado a</th><th>Estado</th><th class="no-print">Registró</th><th class="no-print"></th></tr></thead>
          <tbody>${abonos.map((a) => html`<tr class=${a.estado === 'rechazado' || a.estado === 'anulado' ? 'anulada' : ''}>
            <td class="mono">${fecha(a.fecha)}</td><td class="mono">${a.nota_numero || '—'}</td><td class="num mono">${dinero(a.monto)}<span class="no-print"><${ChipSaldo} a=${a} /></span></td>
            <td>${etiquetaForma(a.forma)}${a.forma === 'cheque' ? html`<div class="sub">${a.banco || ''} ${a.numero || ''} · ${a.reserva_numero ? 'reserva ' + a.reserva_numero : ETQ_CHEQUE[a.cheque_estado] + ' ' + fecha(a.fecha_reserva)}</div>` : ''}</td>
            <td class="mono small">${a.aplicado_a || (a.factura_texto ? 'dijo ' + a.factura_texto : '—')}${a.estado === 'confirmado' && Number(a.aplicado) < Number(a.monto) - 0.005 ? html`<div class="sub">${dinero(Number(a.monto) - Number(a.aplicado))} a favor</div>` : ''}</td>
            <td><${Chip} tono=${TONO_ABONO[a.estado]}>${ETQ_ABONO[a.estado]}<//>${a.motivo ? html`<div class="sub">${a.motivo}</div>` : ''}${a.estado === 'confirmado' && !a.aplicado_carga ? html`<div class="sub no-print">pendiente de aplicar en el sistema</div>` : ''}</td>
            <td class="no-print small">${a.registrado_por_nombre}<div class="sub">${fechaHora(a.registrado_en)}</div></td>
            <td class="no-print"><${AccionesAbono} a=${a} rol=${ctx.yo && ctx.yo.rol} onListo=${c.recargar} /></td></tr>`)}</tbody></table></div>`}
      <//>
      ${modal && modal.teams && html`<${ModalTeams} texto=${modal.teams} onClose=${() => setModal(null)} />`}
      ${modal === 'factura' && html`<${Modal} titulo="Agregar factura" onClose=${() => setModal(null)} ancho="720"><${FormFactura} cli=${cli} onListo=${listo} /><//>`}
      ${modal === 'abono' && html`<${Modal} titulo="Registrar abono" onClose=${() => setModal(null)} ancho="720"><${FormAbono} clienteCodigo=${cli.codigo} onListo=${listo} /><//>`}
      ${modal && modal.anular && html`<${ModalTexto} titulo=${'Anular factura ' + modal.anular.documento} etiqueta="Motivo de la anulación" boton="Anular" variante="danger"
        onCancelar=${() => setModal(null)} onAceptar=${async (t) => { await accion(() => rpc('anular_factura', { p_id: modal.anular.id, p_motivo: t }), 'Factura anulada'); listo(); }} />`}
    <//>`;
  }}<//>`;
}

/* efectivo: confirma quien lleva estados de cuenta · transferencia: solo supervisora o gerencia ·
   cheque: cuenta al registrar el número de reserva */
const SUPERVISA = ['supervisora', 'gerencia'];
export function ModalReserva({ a, onListo, onCancelar }) {
  return html`<${ModalTexto} titulo=${'Reserva del cheque ' + (a.numero || '')} etiqueta="Número de reserva" obligatorio=${false} boton="Registrar reserva"
    onCancelar=${onCancelar} onAceptar=${async (t) => { await accion(() => rpc('cheque_estado', { p_id: a.id, p_estado: 'reservado', p_reserva: t }), 'Cheque reservado: ya cuenta en el estado de cuenta'); onListo(); }} />`;
}
function AccionesAbono({ a, onListo, rol }) {
  const [m, setM] = useState(null);
  const hacer = async (acc, motivo) => { await accion(() => rpc('revisar_abono', { p_id: a.id, p_accion: acc, p_motivo: motivo || null }),
    acc === 'confirmar' ? 'Abono confirmado' : acc === 'rechazar' ? 'Abono rechazado' : 'Abono anulado'); setM(null); onListo(); };
  const puedeTransf = SUPERVISA.includes(rol);
  return html`<div class="row" style="gap:6px;flex-wrap:nowrap">
    <${VerFoto} path=${a.foto_path} />
    ${a.estado === 'reportado' && a.forma === 'efectivo' && html`<${Btn} sm onClick=${() => hacer('confirmar')}>Confirmar<//>`}
    ${a.estado === 'reportado' && a.forma === 'transferencia' && (puedeTransf
      ? html`<${Btn} sm onClick=${() => hacer('confirmar')}>Ya está en el banco<//>`
      : html`<span class="muted small" style="white-space:nowrap">la confirma Gloria</span>`)}
    ${a.estado === 'reportado' && a.forma === 'cheque' && html`<${Btn} sm onClick=${() => setM('reserva')}>Registrar reserva<//>`}
    ${a.estado === 'reportado' && html`<${Btn} sm variant="danger" onClick=${() => setM('rechazar')}>Rechazar<//>`}
    ${a.estado === 'confirmado' && html`<${Btn} sm variant="ghost" onClick=${() => setM('anular')}>Anular<//>`}
    ${m === 'reserva' && html`<${ModalReserva} a=${a} onCancelar=${() => setM(null)} onListo=${() => { setM(null); onListo(); }} />`}
    ${(m === 'rechazar' || m === 'anular') && html`<${ModalTexto} titulo=${m === 'rechazar' ? 'Rechazar abono' : 'Anular abono'} etiqueta="Motivo (le llega a quien lo registró)" boton=${m === 'rechazar' ? 'Rechazar' : 'Anular'} variante="danger"
      onCancelar=${() => setM(null)} onAceptar=${(t) => hacer(m, t)} />`}
  </div>`;
}

/* chip "revisar saldo": el saldo que dictó el motorista no cuadró con el libro al registrar */
export const ChipSaldo = ({ a }) => a.revisar_saldo
  ? html`<div><${Chip} tono="amber">revisar saldo<//><div class="sub">dictó ${dinero(a.saldo_dictado)} · libro ${dinero(a.saldo_esperado)}</div></div>` : '';

/* texto para el grupo de créditos en Teams (mismo formato que usaban) */
const usd = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d) => String(d).slice(0, 10).split('-').reverse().join('/');
export function textoTeams(cli, facturas, abonos) {
  const pend = facturas.filter((x) => x.estado === 'activa' && Number(x.saldo) > 0.005);
  const total = pend.reduce((s, x) => s + Number(x.saldo), 0);
  const lineas = [cli.codigo + ' Actualizado ' + dmy(hoyISO()) + ' » CON FACTURA', ''];
  pend.forEach((x) => lineas.push(dmy(x.fecha) + '   ' + x.documento + '   ' + usd(x.saldo)));
  lineas.push('_________________________________', 'SALDO TOTAL:   ' + usd(total));
  const ult = abonos.filter((a) => a.estado === 'confirmado').sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
  if (ult) lineas.push('Último abono: ' + dmy(ult.fecha) + (ult.nota_numero ? '   nota ' + ult.nota_numero : '') + '   ' + usd(ult.monto));
  return lineas.join('\n');
}
function ModalTeams({ texto, onClose }) {
  const [ok, setOk] = useState(false);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); setOk(true); toast('Copiado: péguelo en el grupo de créditos de Teams', 'ok'); }
    catch (e) { toast('No se pudo copiar solo: seleccione el texto y cópielo con Ctrl+C', 'error'); }
  };
  return html`<${Modal} titulo="Estado de cuenta para Teams" onClose=${onClose} ancho="560">
    <textarea class="in mono teams-txt" rows="16" readonly value=${texto} onFocus=${(e) => e.target.select()}></textarea>
    <div class="row end" style="margin-top:12px"><${Btn} variant="ghost" onClick=${onClose}>Cerrar<//><${Btn} onClick=${copiar}>${ok ? 'Copiado ✓' : 'Copiar'}<//></div>
  <//>`;
}

// ------------------------------------------------------------------ agregar factura
function FormFactura({ cli: cli0, onListo }) {
  const [doc, setDoc] = useState('');
  const [cands, setCands] = useState(null);
  const [cli, setCli] = useState(cli0 || null);
  const [f, setF] = useState({ fecha: hoyISO(), monto: null, nota: '' });
  const [hist, setHist] = useState(null);       // candidato elegido del HIST
  const [ocupado, setOcupado] = useState(false);
  async function buscar() {
    if (!doc.trim()) return;
    const l = await accion(() => rpc('buscar_factura_hist', { p_doc: doc.trim() }));
    setCands(l || []);
    const propio = (l || []).find((x) => cli0 && x.cliente === cli0.codigo && !x.ya_registrada) || ((l || []).length === 1 && !cli0 ? l[0] : null);
    if (propio) elegir(propio);
  }
  function elegir(x) {
    setHist(x);
    if (!cli0) setCli({ codigo: x.cliente, nombre: x.cliente_nombre, categoria: x.categoria });
    setF((v) => ({ ...v, fecha: x.fecha, monto: Number(x.total) }));
  }
  const avisos = [];
  if (hist && cli && hist.cliente !== cli.codigo) avisos.push('En el HIST esta factura es del cliente ' + hist.cliente + ' (' + (hist.cliente_nombre || '') + '). Si es de la familia, déjela en el código correcto.');
  if (hist && f.monto && Math.abs(Number(hist.total) - f.monto) > 0.05) {
    const ret = Math.round(Number(hist.total) * 1.12 / 1.13 * 100) / 100;
    avisos.push(Math.abs(ret - f.monto) <= 0.05 ? 'El monto es el del HIST menos la retención del 1 %.' : 'El monto no cuadra con el HIST (' + dinero(hist.total) + ').');
  }
  if (cands && !cands.length) avisos.push('Esta factura no está en el HIST cargado. Puede agregarla igual: se vuelve a buscar cuando suban el HIST.');
  const ok = cli && doc.trim() && f.fecha && f.monto > 0;
  async function guardar() {
    setOcupado(true);
    try {
      const r = await accion(() => rpc('registrar_factura', { p_cliente: cli.codigo, p_documento: doc.trim(), p_fecha: f.fecha, p_monto: f.monto, p_nota: f.nota || null }));
      toast('Factura ' + doc.trim() + ' agregada · ' + (HIST[r.hist_estado] || {}).t);
      onListo && onListo(r);
    } catch (e) { setOcupado(false); }
  }
  return html`<div>
    <div class="grid">
      <${Campo} label="Número de factura" req>
        <div class="row" style="gap:6px;flex-wrap:nowrap"><input class="in mono" value=${doc} placeholder="Ej.: 5351 o -12726" onInput=${(e) => { setDoc(e.target.value); setCands(null); setHist(null); }}
          onKeyDown=${(e) => { if (e.key === 'Enter') buscar(); }} /><${Btn} variant="ghost" onClick=${buscar}>Buscar en HIST<//></div>
      <//>
    </div>
    ${cands && cands.length > 0 && html`<div class="block"><div class="lbl">En el HIST</div><div class="sol-list">${cands.map((x) => html`
      <div class=${'sol' + (hist === x ? ' elegido' : '')}><div><div class="who"><${ClienteTxt} codigo=${x.cliente} nombre=${x.cliente_nombre || '(no está en clientes)'} cat=${x.categoria} /></div>
        <div class="meta">${fecha(x.fecha)} · ${dinero(x.total)} · ${x.lineas} línea(s)${x.ya_registrada ? ' · YA ESTÁ EN EL LIBRO' : ''}</div></div>
        <div class="right">${!x.ya_registrada && html`<${Btn} sm variant=${hist === x ? 'primary' : 'ghost'} onClick=${() => elegir(x)}>${hist === x ? 'Elegida' : 'Usar esta'}<//>`}</div></div>`)}</div></div>`}
    ${cands && html`<div class="grid" style="margin-top:10px">
      <${Campo} label="Cliente" req>${cli0 ? html`<${ClienteTxt} codigo=${cli0.codigo} nombre=${cli0.nombre} cat=${cli0.categoria} />`
        : cli ? html`<div class="row" style="gap:8px"><${ClienteTxt} codigo=${cli.codigo} nombre=${cli.nombre} cat=${cli.categoria} /><${Btn} sm variant="ghost" onClick=${() => setCli(null)}>Cambiar<//></div>`
        : html`<${BuscadorCliente} onElegir=${setCli} />`}<//>
      <${Campo} label="Fecha" req><input class="in" type="date" value=${f.fecha} onChange=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
      <${Campo} label="Monto con IVA ($)" req><${NumIn} cls=${'in mono' + (!f.monto ? ' bad' : '')} valor=${f.monto ?? ''} onNum=${(n) => setF({ ...f, monto: n })} /><//>
      <${Campo} label="Nota (opcional)"><input class="in" value=${f.nota} onInput=${(e) => setF({ ...f, nota: e.target.value })} /><//>
    </div>`}
    ${avisos.map((a) => html`<div class="hint warn">${a}</div>`)}
    <div class="row end" style="margin-top:12px">${!cands
      ? html`<span class="small muted">Escriba el número y pulse "Buscar en HIST".</span>`
      : html`<${Btn} disabled=${!ok || ocupado} onClick=${guardar}>${ocupado ? 'Guardando…' : 'Agregar al libro'}<//>`}</div>
  </div>`;
}

function NuevaFactura({ ctx }) {
  const [n, setN] = useState(0);
  const rev = useCarga(() => q(sb.from('v_cxc_facturas').select('*').eq('estado', 'activa').in('hist_estado', ['no_encontrada', 'monto_distinto', 'otro_cliente'])
    .order('fecha', { ascending: false }).limit(300)), [n]);
  return html`<${Card} titulo="Agregar factura de crédito"><${FormFactura} key=${n} onListo=${() => setN((x) => x + 1)} /><//>
    <${Estado} c=${rev}>${(l) => html`<${Card} titulo=${'Facturas por revisar contra el HIST (' + l.length + ')'} flush>
      ${!l.length ? html`<${Vacio} titulo="Todo cuadra con el HIST" />` : html`<div class="scroll"><table>
        <thead><tr><th>Factura</th><th>Cliente</th><th>Fecha</th><th class="num">Monto</th><th>HIST</th><th></th></tr></thead>
        <tbody>${l.map((x) => html`<tr><td class="mono"><b>${x.documento}</b></td><td><${ClienteTxt} codigo=${x.cliente} nombre=${x.cliente_nombre} cat=${x.categoria} /></td>
          <td class="mono">${fecha(x.fecha)}</td><td class="num mono">${dinero(x.monto)}</td>
          <td><${ChipHist} f=${x} />${x.hist_total ? html`<div class="sub">HIST ${dinero(x.hist_total)}</div>` : ''}</td>
          <td><${Btn} sm variant="ghost" onClick=${() => ctx.navegar('estados', { cliente: x.cliente })}>Ver<//></td></tr>`)}</tbody></table></div>`}
    <//>`}<//>`;
}

// ------------------------------------------------------------------ abonos por confirmar
function AbonosPorConfirmar({ ctx, onCambio }) {
  const c = useCarga(() => q(sb.from('v_cxc_abonos').select('*').eq('estado', 'reportado').order('registrado_en')), []);
  const rec = useCarga(() => q(sb.from('v_cxc_abonos').select('*').neq('estado', 'reportado').order('revisado_en', { ascending: false, nullsFirst: false }).limit(60)), []);
  const listo = () => { c.recargar(); rec.recargar(); onCambio && onCambio(); };
  const Tabla = ({ l, revisados }) => html`<div class="scroll"><table>
    <thead><tr><th>Nota</th><th>Cliente</th><th class="num">Monto</th><th>Forma</th><th>Fecha</th><th>Factura</th><th>${revisados ? 'Estado' : 'Registró'}</th><th></th></tr></thead>
    <tbody>${l.map((a) => html`<tr>
      <td class="mono"><b>${a.nota_numero || '—'}</b></td>
      <td><${ClienteTxt} codigo=${a.cliente} nombre=${a.cliente_nombre} cat=${a.categoria} /><div class="sub">ruta ${a.ruta || '—'}${a.nota ? ' · ' + a.nota : ''}</div></td>
      <td class="num mono"><b>${dinero(a.monto)}</b><${ChipSaldo} a=${a} /></td>
      <td>${etiquetaForma(a.forma)}${a.forma === 'cheque' ? html`<div class="sub">${a.banco || ''} ${a.numero || ''} · ${a.reserva_numero ? 'reserva ' + a.reserva_numero : 'reservar ' + fecha(a.fecha_reserva)}</div>` : a.numero ? html`<div class="sub">${a.numero}</div>` : ''}</td>
      <td class="mono">${fecha(a.fecha)}</td>
      <td class="mono small">${a.factura_doc || a.factura_texto || '—'}</td>
      <td>${revisados ? html`<${Chip} tono=${TONO_ABONO[a.estado]}>${ETQ_ABONO[a.estado]}<//><div class="sub">${a.revisado_por_nombre || ''} ${a.motivo || ''}</div>` : html`${a.registrado_por_nombre}<div class="sub">${fechaHora(a.registrado_en)}</div>`}</td>
      <td><${AccionesAbono} a=${a} rol=${ctx.yo && ctx.yo.rol} onListo=${listo} /></td></tr>`)}</tbody></table></div>`;
  return html`<${Estado} c=${c}>${(l) => html`<${Card} titulo=${l.length + ' abono(s) por confirmar'} flush>
      ${!l.length ? html`<${Vacio} titulo="Nada por confirmar" texto="Cuando una monitora registre un abono, aparece aquí y le llega un aviso." />` : html`<${Tabla} l=${l} />`}
    <//>`}<//>
    <${Estado} c=${rec}>${(l) => html`<${Card} titulo="Revisados recientemente" flush>${!l.length ? html`<${Vacio} titulo="Sin revisiones" />` : html`<${Tabla} l=${l} revisados=${true} />`}<//>`}<//>`;
}

// ------------------------------------------------------------------ cheques
function Cheques({ ctx }) {
  const hoy = hoyISO();
  const c = useCarga(() => q(sb.from('v_cxc_abonos').select('*').eq('forma', 'cheque').order('fecha_reserva').limit(500)), []);
  const [res, setRes] = useState(null);
  const marcar = async (a, e) => { await accion(() => rpc('cheque_estado', { p_id: a.id, p_estado: e }), 'Cheque marcado como rebotado: el abono queda anulado'); c.recargar(); };
  return html`<${Estado} c=${c}>${(l) => {
    const por = l.filter((a) => a.cheque_estado === 'por_reservar' && a.estado !== 'rechazado' && a.estado !== 'anulado');
    const otros = l.filter((a) => !por.includes(a)).sort((a, b) => String(b.fecha_reserva).localeCompare(String(a.fecha_reserva))).slice(0, 80);
    const fila = (a, acciones) => html`<tr class=${acciones && a.fecha_reserva <= hoy ? 'fila-hoy' : ''}>
      <td class="mono"><b>${fecha(a.fecha_reserva)}</b>${acciones && a.fecha_reserva < hoy ? html`<div class="sub" style="color:var(--red)">atrasado</div>` : acciones && a.fecha_reserva === hoy ? html`<div class="sub">hoy</div>` : ''}</td>
      <td><${ClienteTxt} codigo=${a.cliente} nombre=${a.cliente_nombre} cat=${a.categoria} /></td>
      <td class="num mono">${dinero(a.monto)}</td><td>${a.banco || '—'}<div class="sub mono">${a.numero || ''}${a.reserva_numero ? ' · reserva ' + a.reserva_numero : ''}</div></td>
      <td><${Chip} tono=${TONO_ABONO[a.estado]}>${ETQ_ABONO[a.estado]}<//> ${!acciones ? html`<${Chip} tono=${a.cheque_estado === 'rebotado' ? 'red' : 'teal'}>${ETQ_CHEQUE[a.cheque_estado]}<//>` : ''}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap"><${VerFoto} path=${a.foto_path} />${acciones && html`<${Btn} sm onClick=${() => setRes(a)}>Registrar reserva<//><${Btn} sm variant="danger" onClick=${() => marcar(a, 'rebotado')}>Rebotó<//>`}</div></td></tr>`;
    return html`${res && html`<${ModalReserva} a=${res} onCancelar=${() => setRes(null)} onListo=${() => { setRes(null); c.recargar(); }} />`}
      <${Card} titulo=${por.length + ' cheque(s) por reservar'} flush>
        ${!por.length ? html`<${Vacio} titulo="No hay cheques por reservar" />` : html`<div class="scroll"><table>
          <thead><tr><th>Reservar</th><th>Cliente</th><th class="num">Monto</th><th>Banco / número</th><th>Abono</th><th></th></tr></thead>
          <tbody>${por.map((a) => fila(a, true))}</tbody></table></div>`}
      <//>
      <${Card} titulo="Reservados y rebotados" flush>${!otros.length ? html`<${Vacio} titulo="Sin historial" />` : html`<div class="scroll"><table>
        <thead><tr><th>Fecha</th><th>Cliente</th><th class="num">Monto</th><th>Banco / número</th><th>Estado</th><th></th></tr></thead>
        <tbody>${otros.map((a) => fila(a, false))}</tbody></table></div>`}<//>`;
  }}<//>`;
}

// ------------------------------------------------------------------ cuadre
function Cuadre({ ctx }) {
  const [ruta, setRuta] = useState('');
  const c = useCarga(() => todas(() => sb.from('v_cxc_clientes').select('*').order('cliente')), []);
  return html`<${Estado} c=${c}>${(l) => {
    const rutas = [...new Set(l.map((x) => x.ruta || ''))].sort();
    const lista = l.filter((x) => x.dif_ultima_carga !== null && Math.abs(Number(x.dif_ultima_carga)) >= 0.01 && (!ruta || (x.ruta || '') === ruta))
      .sort((a, b) => (b.seguidas || 0) - (a.seguidas || 0) || Math.abs(b.dif_ultima_carga) - Math.abs(a.dif_ultima_carga));
    const sinCuadre = l.every((x) => x.dif_ultima_carga === null);
    return html`${sinCuadre && html`<${Banner} tipo="info">Todavía no hay cuadre: se hace solo cada vez que Gloria sube CLIENTE.DBF.<//>`}
      <div class="filters"><${Campo} label="Ruta"><${Combo} valor=${ruta} label="Ruta" opciones=${[{ v: '', t: 'Todas' }].concat(rutas.map((r) => ({ v: r, t: r || '(sin ruta)' })))} onChange=${setRuta} /><//></div>
      <${Card} titulo=${lista.length + ' cliente(s) que no cuadran en la última carga'} flush>
        ${!lista.length ? html`<${Vacio} titulo="Todo cuadra" />` : html`<div class="scroll"><table>
          <thead><tr><th>Cliente</th><th>Ruta</th><th class="num">Libro</th><th class="num">Sistema</th><th>Diferencia</th><th class="num">Cargas</th><th>Posible causa</th><th></th></tr></thead>
          <tbody>${lista.map((x) => html`<tr class=${x.seguidas >= 3 ? 'fila-robo' : ''}>
            <td><${ClienteTxt} codigo=${x.cliente} nombre=${x.cliente_nombre} cat=${x.categoria} /></td><td class="mono">${x.ruta || '—'}</td>
            <td class="num mono">${dinero(x.saldo_libro)}</td><td class="num mono">${dinero(x.saldo_sistema)}</td>
            <td><${Dif} v=${Number(x.dif_ultima_carga)} /></td>
            <td class="num mono">${x.seguidas}${x.seguidas >= 3 ? html`<div class="sub">avisado</div>` : ''}</td>
            <td class="small">${x.causa || html`<span class="muted">revisar factura por factura</span>`}${Number(x.pendiente_aplicar) > 0 ? html`<div class="sub">${dinero(x.pendiente_aplicar)} pendiente de aplicar</div>` : ''}</td>
            <td><${Btn} sm variant="ghost" onClick=${() => ctx.navegar('estados', { cliente: x.cliente })}>Ver<//></td></tr>`)}</tbody></table></div>`}
      <//>`;
  }}<//>`;
}
