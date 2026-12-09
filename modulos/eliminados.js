// Módulo ELIMINADOS (paso 8): lo que se borró (llamadas, solicitudes, bajas, reportes),
// quién lo borró, cuándo y por qué. Solo Supervisora y Gerencia (RLS: priv.es_supervision).
import { html, useState, Pagina, Card, Btn, Chip, Vacio, Modal, Estado, useCarga, dinero, fecha, fechaHora, hora, etiquetaFrec, num, esSupervision, Banner } from '../ui.js';
import { sb, q, catalogo } from '../supabase-client.js';

const TIPOS = { llamada: 'Llamada', sol_precio: 'Solicitud de precio', sol_credito: 'Solicitud de crédito', baja: 'Baja de cliente', accion: 'Reporte de personal' };

export default function Eliminados({ ctx }) {
  if (!esSupervision(ctx)) return html`<${Pagina} titulo="Eliminados"><${Banner} tipo="warn">Solo Supervisora y Gerencia ven lo eliminado.<//><//>`;
  const [tipo, setTipo] = useState('');
  const [ver, setVer] = useState(null);
  const c = useCarga(async () => {
    const [l, usuarios] = await Promise.all([
      q(sb.from('registros_eliminados').select('*').order('eliminado_en', { ascending: false }).limit(300)), catalogo('usuarios')]);
    return { l, nom: Object.fromEntries(usuarios.map((u) => [u.id, u.nombre])) };
  }, []);
  return html`<${Pagina} titulo="Eliminados" texto="Lo que se borró ya no aparece en ninguna pantalla. Aquí queda quién lo borró, cuándo y por qué.">
    <${Estado} c=${c}>${({ l, nom }) => {
      const f = l.filter((x) => !tipo || x.tipo === tipo);
      return html`<${Card} titulo=${f.length + ' eliminado(s)'} flush acciones=${html`<select class="in" style="width:auto" value=${tipo} onChange=${(e) => setTipo(e.target.value)}>
          <option value="">Todo</option>${Object.entries(TIPOS).map(([k, v]) => html`<option value=${k}>${v}</option>`)}</select>`}>
        ${!f.length ? html`<${Vacio} titulo="Nada eliminado" />` : html`<div class="scroll"><table>
          <thead><tr><th>Eliminado</th><th>Quién</th><th>Qué</th><th>Cliente</th><th>Motivo</th><th></th></tr></thead>
          <tbody>${f.map((x) => html`<tr><td class="mono">${fechaHora(x.eliminado_en)}</td><td><b>${nom[x.eliminado_por] || '—'}</b></td>
            <td>${TIPOS[x.tipo] || x.tipo}<div class="sub">${x.descripcion || ''}</div></td>
            <td class="mono">${x.cliente || '—'}</td><td>${x.motivo || '—'}</td>
            <td><${Btn} sm variant="ghost" onClick=${() => setVer(x)}>Ver<//></td></tr>`)}</tbody></table></div>`}
        ${ver && html`<${Detalle} x=${ver} nom=${nom} onClose=${() => setVer(null)} />`}
      <//>`;
    }}<//>
  <//>`;
}

function Detalle({ x, nom, onClose }) {
  const d = x.datos || {};
  const ll = (d.llamadas || [])[0];
  return html`<${Modal} kicker=${(TIPOS[x.tipo] || x.tipo) + ' · eliminada por ' + (nom[x.eliminado_por] || '—') + ' · ' + fechaHora(x.eliminado_en)} titulo=${x.descripcion || ''} onClose=${onClose} ancho="900">
    ${x.motivo && html`<div class="hint" style="margin-top:0">Motivo: <b>${x.motivo}</b></div>`}
    ${ll && html`<div class="dl block">
      <div><div class="k">Cliente</div><div class="v">${ll.cliente} · ${ll.cliente_nombre}</div></div>
      <div><div class="k">Monitora</div><div class="v">${ll.monitora_nombre}</div></div>
      <div><div class="k">Fecha</div><div class="v">${fecha(ll.fecha)} ${hora(ll.inicio)}</div></div>
      <div><div class="k">Estado</div><div class="v">${ll.estado} · revisión ${ll.revision}</div></div>
      <div><div class="k">Atendió</div><div class="v">${ll.quien_atendio || '—'}</div></div>
      <div><div class="k">Saldo</div><div class="v">${ll.saldo_respuesta || '—'}${ll.saldo_segun_cliente != null ? ' · ' + dinero(ll.saldo_segun_cliente) : ''}</div></div>
    </div>
    ${ll.nota_original && html`<div class="block"><div class="k lbl">Notas</div><div class="nota-vista">${ll.nota_original}</div></div>`}
    ${(d.consumo || []).length > 0 && html`<div class="block"><div class="k lbl">Compras registradas</div><ul class="vista-lista">${d.consumo.map((c) => html`<li>${c.nos_compra ? 'Nos compra' : 'Competencia'}: ${c.producto || c.marca_competencia || c.marca_otra || '—'} ${c.proveedor || c.proveedor_otro ? '(' + (c.proveedor || c.proveedor_otro) + ')' : ''} · ${num(c.cantidad)} · ${etiquetaFrec(c.frecuencia) || ''} ${c.precio != null ? '· ' + dinero(c.precio) : ''}</li>`)}</ul></div>`}`}
    ${(d.solicitudes_precio || []).map((s) => html`<div class="block"><div class="k lbl">Solicitud de precio (${s.estado})</div><ul class="vista-lista">${(s.items || []).map((i) => html`<li>${i.producto}: pidió ${dinero(i.precio_solicitado)} · ${i.estado}${i.precio_autorizado != null ? ' ' + dinero(i.precio_autorizado) : ''}</li>`)}</ul></div>`)}
    ${(d.solicitudes_credito || []).map((s) => html`<div class="block"><div class="k lbl">Solicitud de crédito</div><div>${dinero(s.monto_solicitado)} · ${s.estado}${s.monto_autorizado != null ? ' · autorizado ' + dinero(s.monto_autorizado) : ''}</div></div>`)}
    ${(d.bajas || []).map((s) => html`<div class="block"><div class="k lbl">Baja</div><div>${s.motivo} ${s.detalle || ''} · ${s.estado}</div></div>`)}
    ${(d.reportes || []).map((a) => html`<div class="block"><div class="k lbl">Reporte N° ${a.numero}</div><div>${a.empleado_nombre} · ${a.tipo_nombre} · ${fecha(a.fecha)} ${a.hora ? a.hora.slice(0, 5) : ''}<div class="sub">${a.detalle || ''}</div></div></div>`)}
  <//>`;
}
