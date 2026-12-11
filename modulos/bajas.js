// Módulo BAJAS (aut_baja): aprobar/rechazar bajas reportadas en llamadas y
// reactivar un cliente dado de baja por error (RPC reactivar_cliente, solo
// Supervisora o Gerencia). La baja original nunca se borra.
import { html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, ModalTexto, Estado, useCarga, accion, BuscadorCliente, dinero, fechaHora, BotonEliminar, esSupervision, ClienteTxt } from '../ui.js';
import { sb, q, rpc } from '../supabase-client.js';

const TONO = { pendiente: 'amber', aprobada: 'teal', rechazada: 'red', anulada: '' };

export default function Bajas({ ctx }) {
  const [tab, setTab] = useState('pendientes');
  const puedeReactivar = ['supervisora', 'gerencia'].includes(ctx.yo.rol);
  return html`<${Pagina} titulo="Bajas de clientes" texto="Una baja aprobada saca al cliente de la agenda. La carga del Excel no lo reactiva.">
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${[{ id: 'pendientes', label: 'Pendientes' }, puedeReactivar && { id: 'reactivar', label: 'Reactivar cliente' }, { id: 'historial', label: 'Historial' }]} />
    ${tab === 'pendientes' && html`<${Pendientes} ctx=${ctx} />`}
    ${tab === 'reactivar' && html`<${Reactivar} />`}
    ${tab === 'historial' && html`<${Historial} />`}
  <//>`;
}

function Pendientes({ ctx }) {
  const c = useCarga(() => q(sb.from('v_bajas').select('*').eq('estado', 'pendiente').order('creado_en')), []);
  const [rech, setRech] = useState(null);
  async function resolver(b, estado, obs) {
    const r = await accion(() => q(sb.from('bajas_cliente').update({ estado, observaciones: obs || null }).eq('id', b.id).select('id')),
      estado === 'aprobada' ? 'Baja aprobada: cliente desactivado' : 'Baja rechazada');
    if (!r.length) throw new Error('No se pudo resolver.');
    c.recargar();
  }
  return html`<${Estado} c=${c}>${(l) => html`<${Card} titulo=${l.length + ' pendiente(s)'} flush>
    ${!l.length ? html`<${Vacio} titulo="Sin bajas pendientes" />` : html`<div class="sol-list">${l.map((b) => {
      const propia = b.reportado_por === ctx.uid;
      return html`<div class="sol"><div><div class="who"><${ClienteTxt} codigo=${b.cliente} nombre=${b.cliente_nombre} cat=${b.categoria} /></div>
          <div class="meta">ruta ${b.ruta || '—'} · reportó ${b.reportado_por_nombre} ${fechaHora(b.creado_en)}</div>
          <div class="prods"><b>${b.motivo_nombre}</b>${b.detalle ? ' — ' + b.detalle : ''}</div></div>
        <div class="right">${(propia || esSupervision(ctx)) && html`<${BotonEliminar} tipo="baja" id=${b.id} que=${'la baja de ' + b.cliente_nombre} onListo=${c.recargar} />`}
          ${propia ? html`<span class="propia">Usted la reportó: no puede resolverla</span>` : html`<div class="row">
          <${Btn} sm variant="danger" onClick=${() => setRech(b)}>Rechazar<//>
          <${Btn} sm onClick=${() => resolver(b, 'aprobada')}>Aprobar baja<//></div>`}</div></div>`;
    })}</div>`}
    ${rech && html`<${ModalTexto} titulo=${'Rechazar baja de ' + rech.cliente_nombre} etiqueta="Observaciones" boton="Rechazar" variante="danger"
      onCancelar=${() => setRech(null)} onAceptar=${async (t) => { await resolver(rech, 'rechazada', t); setRech(null); }} />`}
  <//>`}<//>`;
}

function Reactivar() {
  const [cli, setCli] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [hecho, setHecho] = useState(null);
  async function reactivar() {
    const r = await accion(() => rpc('reactivar_cliente', { p_codigo: cli.codigo, p_motivo: motivo }), 'Cliente reactivado');
    setHecho({ ...r, nombre: cli.nombre }); setCli(null); setMotivo('');
  }
  return html`<${Card} titulo="Reactivar un cliente dado de baja por error">
    ${hecho && html`<${Banner} tipo="ok" onClose=${() => setHecho(null)}>${hecho.nombre} vuelve a estar activo. La baja original queda en el historial.<//>`}
    <${Campo} label="Cliente de baja"><${BuscadorCliente} inactivos onElegir=${setCli} placeholder="Código o nombre (solo clientes de baja)" /><//>
    ${cli && html`<div class="block">
      <div class="row"><b>${cli.nombre}</b><span class="mono muted">${cli.codigo} · saldo ${dinero(cli.saldo_sistema)}</span></div>
      <${Campo} cls="block" label="Motivo de la reactivación" req><textarea class="in" rows="3" value=${motivo} onInput=${(e) => setMotivo(e.target.value)}></textarea><//>
      <div class="row" style="margin-top:12px"><${Btn} disabled=${motivo.trim().length < 5} onClick=${reactivar}>Reactivar cliente<//>
        <${Btn} variant="ghost" onClick=${() => setCli(null)}>Cancelar<//></div>
    </div>`}
  <//>`;
}

function Historial() {
  const c = useCarga(async () => ({
    bajas: await q(sb.from('v_bajas').select('*').neq('estado', 'pendiente').order('resuelto_en', { ascending: false }).limit(200)),
    react: await q(sb.from('reactivaciones_cliente').select('*').order('reactivado_en', { ascending: false }).limit(100))
  }), []);
  return html`<${Estado} c=${c}>${({ bajas, react }) => html`
    <${Card} titulo="Bajas resueltas" flush>${!bajas.length ? html`<${Vacio} />` : html`<div class="scroll"><table>
      <thead><tr><th>Cliente</th><th>Motivo</th><th>Reportó</th><th>Estado</th><th>Resolvió</th><th>Cliente hoy</th></tr></thead>
      <tbody>${bajas.map((b) => html`<tr><td><${ClienteTxt} codigo=${b.cliente} nombre=${b.cliente_nombre} cat=${b.categoria} /></td><td>${b.motivo_nombre}<div class="sub">${b.detalle || ''}</div></td>
        <td>${b.reportado_por_nombre}</td><td><${Chip} tono=${TONO[b.estado]}>${b.estado}<//></td>
        <td>${b.resuelto_por_nombre || '—'}<div class="sub">${fechaHora(b.resuelto_en)} ${b.observaciones || ''}</div></td>
        <td>${b.cliente_activo ? html`<${Chip} tono="teal">activo<//>` : html`<${Chip}>de baja<//>`}</td></tr>`)}</tbody></table></div>`}<//>
    <${Card} titulo="Reactivaciones" flush>${!react.length ? html`<${Vacio} titulo="Ninguna" />` : html`<div class="scroll"><table>
      <thead><tr><th>Cliente</th><th>Motivo</th><th>Cuándo</th></tr></thead>
      <tbody>${react.map((r) => html`<tr><td class="mono">${r.cliente}</td><td>${r.motivo}</td><td>${fechaHora(r.reactivado_en)}</td></tr>`)}</tbody></table></div>`}<//>`}<//>`;
}
