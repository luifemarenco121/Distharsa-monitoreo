// Módulo VERIFICACIÓN (Gloria): meta diaria por monitora, filtros de llamadas
// cortas y fuera de cartera, nota original contra lo autorizado, y
// Confirmar / Devolver con motivo. Nadie verifica su propia llamada.
import {
  html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Modal, ModalTexto, Estado, useCarga, accion,
  dinero, num, hora, fecha, fechaHora, duracion, ETIQUETA_FREC
} from '../ui.js';
import { sb, q, catalogo, parametro, hoyISO } from '../supabase-client.js';

const TONO = { confirmada: 'teal', devuelta: 'red', pendiente: 'amber' };

export default function Verificacion({ ctx }) {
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

  return html`<${Pagina} titulo="Verificación de llamadas" texto="Confirme o devuelva con motivo. Las llamadas cortas se marcan, no se bloquean.">
    <div class="filters">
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
          <${Campo} label="Monitora"><select class="in" value=${f.monitora} onChange=${(e) => setF({ ...f, monitora: e.target.value })}>
            <option value="">Todas</option>${monitoras.map((u) => html`<option value=${u.id}>${u.nombre}</option>`)}</select><//>
          <${Campo} label="Revisión"><select class="in" value=${f.revision} onChange=${(e) => setF({ ...f, revision: e.target.value })}>
            <option value="">Todas</option><option value="pendiente">Pendientes</option><option value="confirmada">Confirmadas</option><option value="devuelta">Devueltas</option></select><//>
          <label class="check"><input type="checkbox" checked=${f.cortas} onChange=${(e) => setF({ ...f, cortas: e.target.checked })} /> Solo cortas (menos de ${b.minimo} s)</label>
          <label class="check"><input type="checkbox" checked=${f.fuera} onChange=${(e) => setF({ ...f, fuera: e.target.checked })} /> Solo fuera de cartera</label>
        </div>
        <${Card} titulo=${lista.length + ' llamada(s)'} flush>
          ${!lista.length ? html`<${Vacio} titulo="Nada con esos filtros" />` : html`<div class="scroll"><table>
            <thead><tr><th>Hora</th><th>Monitora</th><th>Cliente</th><th>Duración</th><th>Atendió</th><th>Revisión</th><th></th></tr></thead>
            <tbody>${lista.map((l) => {
              return html`<tr>
                <td class="mono">${hora(l.inicio)}</td><td>${l.monitora_nombre}</td>
                <td>${l.cliente_nombre}<div class="sub">${l.cliente} · ruta ${l.ruta || '—'}${l.fuera_de_cartera ? ' · fuera de cartera' : ''}</div></td>
                <td class="mono" style=${l.duracion_seg < b.minimo ? 'color:var(--amber);font-weight:700' : ''}>${duracion(l.duracion_seg)}</td>
                <td>${l.quien_atendio || '—'}</td>
                <td><${Chip} tono=${TONO[l.revision]}>${l.revision}<//>${l.veces_devuelta ? html`<div class="sub">devuelta ${l.veces_devuelta}×</div>` : ''}</td>
                <td><${Btn} sm variant="ghost" onClick=${() => setVer(l)}>Ver<//></td></tr>`;
            })}</tbody></table></div>`}
        <//>
        ${ver && html`<${Detalle} l=${ver} ctx=${ctx} minimo=${b.minimo} onClose=${() => setVer(null)} onListo=${() => { setVer(null); datos.recargar(); }} />`}`;
    }}<//>`}<//>
  <//>`;
}

function Detalle({ l, ctx, minimo, onClose, onListo }) {
  const [devolver, setDevolver] = useState(false);
  const extra = useCarga(() => q(sb.from('llamada_anotaciones').select('tipo, texto').eq('llamada_id', l.id)), [l.id]);
  const da = l.datos_autorizados || {};
  const cons = useCarga(() => q(sb.from('llamada_consumo').select('*').eq('llamada_id', l.id).order('id')), [l.id]);
  const nuestras = (cons.datos || []).filter((c) => c.nos_compra);
  const competencia = (cons.datos || []).filter((c) => !c.nos_compra);
  const propia = l.monitora_id === ctx.uid;
  async function revisar(revision, motivo) {
    const r = await accion(() => q(sb.from('llamadas').update({ revision, revision_motivo: motivo || null }).eq('id', l.id).select('id')),
      revision === 'confirmada' ? 'Llamada confirmada' : 'Llamada devuelta a la monitora');
    if (!r.length) throw new Error('No se pudo actualizar.');
    onListo();
  }
  const alertasBot = [].concat((l.propuesta_bot && l.propuesta_bot.alertas) || [],
    ...(((l.propuesta_bot && l.propuesta_bot.consumo) || []).map((c) => c.alertas || [])));
  return html`<${Modal} kicker=${l.monitora_nombre + ' · ' + fechaHora(l.inicio)} titulo=${l.cliente_nombre} onClose=${onClose} ancho="980">
    <div class="dl">
      <div><div class="k">Duración</div><div class="v mono" style=${l.duracion_seg < minimo ? 'color:var(--amber)' : ''}>${duracion(l.duracion_seg)}${l.duracion_seg < minimo ? ' (corta)' : ''}</div></div>
      <div><div class="k">Atendió</div><div class="v">${l.quien_atendio || '—'}${l.tercero_nombre ? ' · ' + l.tercero_nombre : ''}</div></div>
      <div><div class="k">Teléfono</div><div class="v mono">${l.telefono_contacto || '—'}</div></div>
      <div><div class="k">Bloques</div><div class="v">${(da.bloques || []).map((b) => b.tipo + (b.detalle ? ': ' + b.detalle : '')).join(', ') || '—'}</div></div>
      <div><div class="k">Cartera</div><div class="v">${l.fuera_de_cartera ? 'Fuera de cartera' : 'Propia'}</div></div>
      <div><div class="k">Revisión</div><div class="v"><${Chip} tono=${TONO[l.revision]}>${l.revision}<//></div></div>
    </div>
    ${l.revision_motivo && html`<div class="block"><${Banner} tipo="warn">Último motivo de devolución: ${l.revision_motivo}<//></div>`}
    <div class="dos block">
      <div>
        <div class="kv">Notas de la llamada</div>
        <div class="note pre">${l.nota_original || '(sin notas)'}</div>
        ${l.comentarios_cliente && html`<div class="note pre" style="margin-top:8px">${l.comentarios_cliente}</div>`}
        ${alertasBot.length > 0 && html`<div class="hint warn" style="margin-top:8px">${alertasBot.map((a) => html`<div>⚠ ${a.texto}</div>`)}</div>`}
      </div>
      <div>
        <div class="kv">Lo que nos compra</div>
        ${l.no_nos_compra ? html`<div class="note"><b>No nos compra nada</b></div>`
          : nuestras.length ? html`<table><thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th></tr></thead><tbody>
            ${nuestras.map((c) => html`<tr><td class="mono">${c.producto}</td><td class="mono">${num(c.cantidad)}</td><td class="mono">${dinero(c.precio)}</td></tr>`)}</tbody></table>`
          : html`<div class="note empty-txt">${l.quien_atendio === 'No contestó' ? 'No contestó' : 'Sin registro'}</div>`}
        <div class="kv" style="margin-top:12px">A quién le compra (competencia)</div>
        ${competencia.length ? html`<table><thead><tr><th>Proveedor</th><th>Qué</th><th>Cant.</th><th>Precio</th></tr></thead><tbody>
          ${competencia.map((c) => html`<tr><td>${c.proveedor || c.proveedor_otro || '—'}</td><td class="mono">${c.marca_competencia || c.producto || c.marca_otra || '—'}</td>
            <td class="mono">${num(c.cantidad)}</td><td class="mono">${dinero(c.precio)}</td></tr>`)}</tbody></table>` : html`<div class="note empty-txt">Sin competencia registrada</div>`}
        ${(da.cobro || []).map((c) => html`<div class="hint">Cobro: ${c.tipo} ${dinero(c.monto)} ${c.frecuencia || ''}</div>`)}
        ${da.acciones && da.acciones.baja && html`<div class="hint warn">Reportó baja: ${da.acciones.baja.motivo} ${da.acciones.baja.detalle || ''}</div>`}
        ${(extra.datos || []).map((a) => html`<div class="hint"><b>${a.tipo}:</b> ${a.texto}</div>`)}
      </div>
    </div>
    <div class="row end" style="margin-top:20px">
      ${propia && html`<span class="propia">Es su propia llamada: no puede verificarla</span>`}
      <${Btn} variant="danger" disabled=${propia} onClick=${() => setDevolver(true)}>Devolver con motivo<//>
      <${Btn} disabled=${propia || l.revision === 'confirmada'} onClick=${() => revisar('confirmada')}>Confirmar<//>
    </div>
    ${devolver && html`<${ModalTexto} titulo="Devolver llamada" etiqueta="¿Qué debe corregir la monitora?" boton="Devolver" variante="danger"
      onCancelar=${() => setDevolver(false)} onAceptar=${(t) => revisar('devuelta', t)} />`}
  <//>`;
}
