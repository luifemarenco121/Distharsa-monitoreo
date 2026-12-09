// Módulo PERSONAL: reportar acciones (rep_personal) con correlativo del
// servidor, y mantenimiento de empleados con baja lógica y anulación de
// acciones con motivo (empleados).
// Paso 7: la supervisora (módulo empleados) ve los reportes de las monitoras, los
// corrige o los rechaza con motivo; a la monitora le llega la notificación.
import { html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Modal, ModalTexto, Estado, useCarga, accion, fecha, fechaHora, BuscadorLista, HoraIn, Combo, BotonEliminar, esSupervision } from '../ui.js';
import { sb, q, catalogo, hoyISO } from '../supabase-client.js';

export default function Personal({ ctx, vista }) {
  return vista === 'empleados' ? html`<${Empleados} ctx=${ctx} />` : html`<${Reportar} ctx=${ctx} />`;
}

const horaTxt = (h) => (h ? h.slice(0, 5) : '');

function Reportar({ ctx }) {
  const base = useCarga(async () => ({
    empleados: await q(sb.from('empleados').select('id, nombre, area').eq('activo', true).order('nombre')),
    tipos: await catalogo('tipos_accion')
  }), []);
  const mias = useCarga(() => q(sb.from('v_acciones_personal').select('*').eq('reportado_por', ctx.uid).order('numero', { ascending: false }).limit(100)), []);
  const vacio = { empleado_id: '', fecha: hoyISO(), tipo: '', hora: '', detalle: '' };
  const [f, setF] = useState(vacio);
  const [ok, setOk] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const revisa = ctx.tiene('empleados');
  const tab = revisa ? ctx.params.tab || 'nuevo' : 'nuevo';
  return html`<${Pagina} titulo="Reporte de personal" texto="El número de acción lo asigna el servidor, sin huecos.">
    ${revisa && html`<${Tabs} valor=${tab} onChange=${(t) => ctx.navegar('personal', { tab: t })} opciones=${[
      { id: 'nuevo', label: 'Nuevo reporte' }, { id: 'todos', label: 'Reportes de las monitoras' }]} />`}
    ${tab === 'todos' ? html`<${Revisar} ctx=${ctx} titulo="Reportes de las monitoras" />` : html`
    <${Estado} c=${base}>${({ empleados, tipos }) => {
      const t = tipos.find((x) => x.codigo === f.tipo);
      const faltas = [];
      if (!f.empleado_id) faltas.push('Empleado');
      if (!f.tipo) faltas.push('Tipo');
      if (t && t.requiere_hora && !f.hora) faltas.push('Hora (obligatoria en ' + t.nombre + ')');
      if (t && t.requiere_detalle && !f.detalle.trim()) faltas.push('Detalle');
      async function guardar() {
        setOcupado(true);
        try {
          const r = await accion(() => q(sb.from('acciones_personal').insert({
            empleado_id: Number(f.empleado_id), fecha: f.fecha, tipo: f.tipo, hora: f.hora || null, detalle: f.detalle.trim() || null
          }).select('numero').single()));
          setOk(r.numero); setF({ ...vacio, fecha: f.fecha }); mias.recargar();
        } catch (e) { /* aviso mostrado */ }
        setOcupado(false);
      }
      return html`<${Card} titulo="Nueva acción de personal">
        ${ok && html`<${Banner} tipo="ok" onClose=${() => setOk(null)}>Acción N° <b class="mono">${ok}</b> registrada.<//>`}
        <div class="grid">
          <${Campo} label="Empleado" req><${BuscadorLista} items=${empleados} valor=${f.empleado_id} placeholder="Buscar empleado: escriba el nombre"
            extra=${(e) => e.area || ''} onElegir=${(e) => setF({ ...f, empleado_id: String(e.id) })} /><//>
          <${Campo} label="Fecha" req><input class="in" type="date" max=${hoyISO()} value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
          <${Campo} label="Tipo" req><${Combo} valor=${f.tipo} placeholder="Escriba el tipo de acción" label="Tipo"
            opciones=${tipos.map((x) => ({ v: x.codigo, t: x.nombre }))} onChange=${(v) => setF({ ...f, tipo: v })} /><//>
          ${t && t.requiere_hora && html`<${Campo} label="Hora" req><${HoraIn} valor=${f.hora} bad=${!f.hora} onHora=${(v) => setF({ ...f, hora: v })} /><//>`}
          <${Campo} cls="full" label="Detalle" req=${t && t.requiere_detalle}><textarea class="in" rows="2" value=${f.detalle} onInput=${(e) => setF({ ...f, detalle: e.target.value })}></textarea><//>
        </div>
        ${faltas.length > 0 && html`<div class="hint warn" style="margin-top:10px">Falta: ${faltas.join(' · ')}</div>`}
        <div class="row" style="margin-top:14px"><${Btn} disabled=${ocupado || faltas.length > 0} onClick=${guardar}>Registrar acción<//></div>
      <//>`;
    }}<//>
    <${Card} titulo="Mis reportes" flush><${Estado} c=${mias}>${(l) => !l.length ? html`<${Vacio} titulo="Sin reportes" />` : html`<${TablaAcciones} l=${l} puedeEliminar=${(a) => !a.anulada && !a.editado_por} onEliminado=${mias.recargar} />`}<//><//>`}
  <//>`;
}

function TablaAcciones({ l, onAnular, onEditar, puedeEliminar, onEliminado }) {
  return html`<div class="scroll"><table><thead><tr><th>N°</th><th>Fecha</th><th>Empleado</th><th>Tipo</th><th>Detalle</th><th>Reportó</th><th></th></tr></thead>
    <tbody>${l.map((a) => html`<tr class=${a.anulada ? 'rechazado' : ''}>
      <td class="mono">${a.numero}</td><td>${fecha(a.fecha)}</td><td>${a.empleado_nombre}<div class="sub">${a.area || ''}</div></td>
      <td>${a.tipo_nombre}${a.hora ? ' (' + horaTxt(a.hora) + ')' : ''}</td><td>${a.detalle || ''}
        ${a.editado_por && html`<div class="sub">Corregido por ${a.editado_por_nombre} · ${fechaHora(a.editado_en)}</div>`}</td>
      <td>${a.reportado_por_nombre}<div class="sub">${fechaHora(a.creado_en)}</div></td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap">${a.anulada ? html`<div><${Chip} tono="red">rechazado<//><div class="sub">${a.anulada_por_nombre ? a.anulada_por_nombre + ': ' : ''}${a.motivo_anulacion}</div></div>`
        : html`${onEditar && html`<${Btn} sm variant="ghost" onClick=${() => onEditar(a)}>Editar<//>`}
          ${onAnular && html`<${Btn} sm variant="danger" onClick=${() => onAnular(a)}>Rechazar<//>`}`}
          ${puedeEliminar && puedeEliminar(a) && html`<${BotonEliminar} tipo="accion" id=${a.id} que=${'el reporte N° ' + a.numero} onListo=${onEliminado} />`}</div></td></tr>`)}</tbody></table></div>`;
}

/* Supervisora: ver, corregir y rechazar reportes (de las monitoras y propios) */
function Revisar({ ctx, titulo }) {
  const [quien, setQuien] = useState('');
  const [ver, setVer] = useState('activos');
  const c = useCarga(() => q(sb.from('v_acciones_personal').select('*').order('numero', { ascending: false }).limit(300)), []);
  const [anular, setAnular] = useState(null);
  const [editar, setEditar] = useState(null);
  return html`<${Estado} c=${c}>${(l) => {
    const personas = [...new Map(l.map((a) => [a.reportado_por, a.reportado_por_nombre])).entries()];
    const f = l.filter((a) => (!quien || a.reportado_por === quien) && (ver === 'todos' || (ver === 'rechazados') === a.anulada));
    return html`<${Card} titulo=${titulo + ' · ' + f.length} flush acciones=${html`
      <div style="min-width:200px"><${Combo} valor=${quien} label="Reportó" opciones=${[{ v: '', t: 'Todas las personas' }].concat(personas.map(([v, t]) => ({ v, t })))} onChange=${setQuien} /></div>
      <select class="in" style="width:auto" value=${ver} onChange=${(e) => setVer(e.target.value)}><option value="activos">Vigentes</option><option value="rechazados">Rechazados</option><option value="todos">Todos</option></select>`}>
      ${!f.length ? html`<${Vacio} titulo="Sin reportes con ese filtro" />` : html`<${TablaAcciones} l=${f} onAnular=${setAnular} onEditar=${setEditar} puedeEliminar=${() => esSupervision(ctx)} onEliminado=${c.recargar} />`}
      ${anular && html`<${ModalTexto} titulo=${'Rechazar reporte N° ' + anular.numero} etiqueta=${'Motivo (le llega a ' + anular.reportado_por_nombre + ')'} boton="Rechazar" variante="danger"
        onCancelar=${() => setAnular(null)} onAceptar=${async (t) => {
          await accion(() => q(sb.from('acciones_personal').update({ anulada: true, motivo_anulacion: t }).eq('id', anular.id).select('id')), 'Reporte rechazado: se avisó a ' + anular.reportado_por_nombre);
          setAnular(null); c.recargar();
        }} />`}
      ${editar && html`<${EditarReporte} a=${editar} onCancelar=${() => setEditar(null)} onListo=${() => { setEditar(null); c.recargar(); }} />`}
    <//>`;
  }}<//>`;
}

function EditarReporte({ a, onCancelar, onListo }) {
  const base = useCarga(async () => ({
    empleados: await q(sb.from('empleados').select('id, nombre, area').eq('activo', true).order('nombre')),
    tipos: await catalogo('tipos_accion')
  }), []);
  const [f, setF] = useState({ empleado_id: String(a.empleado_id), fecha: a.fecha, tipo: a.tipo, hora: a.hora ? a.hora.slice(0, 5) : '', detalle: a.detalle || '' });
  const [ocupado, setOcupado] = useState(false);
  return html`<${Modal} kicker=${'Reportó ' + a.reportado_por_nombre} titulo=${'Corregir reporte N° ' + a.numero} onClose=${onCancelar} ancho="640">
    <${Estado} c=${base}>${({ empleados, tipos }) => {
      const t = tipos.find((x) => x.codigo === f.tipo);
      const faltas = [];
      if (!f.empleado_id) faltas.push('Empleado');
      if (!f.tipo) faltas.push('Tipo');
      if (t && t.requiere_hora && !f.hora) faltas.push('Hora');
      if (t && t.requiere_detalle && !f.detalle.trim()) faltas.push('Detalle');
      async function guardar() {
        setOcupado(true);
        try {
          await accion(() => q(sb.from('acciones_personal').update({
            empleado_id: Number(f.empleado_id), fecha: f.fecha, tipo: f.tipo, hora: f.hora || null, detalle: f.detalle.trim() || null
          }).eq('id', a.id).select('id')), 'Reporte corregido: se avisó a ' + a.reportado_por_nombre);
          onListo();
        } catch (e) { setOcupado(false); }
      }
      return html`<div class="grid">
          <${Campo} label="Empleado" req cls="full"><${BuscadorLista} items=${empleados} valor=${f.empleado_id} placeholder="Buscar empleado"
            extra=${(e) => e.area || ''} onElegir=${(e) => setF({ ...f, empleado_id: String(e.id) })} /><//>
          <${Campo} label="Fecha" req><input class="in" type="date" max=${hoyISO()} value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
          <${Campo} label="Tipo" req><${Combo} valor=${f.tipo} label="Tipo" opciones=${tipos.map((x) => ({ v: x.codigo, t: x.nombre }))} onChange=${(v) => setF({ ...f, tipo: v })} /><//>
          ${t && t.requiere_hora && html`<${Campo} label="Hora" req><${HoraIn} valor=${f.hora} bad=${!f.hora} onHora=${(v) => setF({ ...f, hora: v })} /><//>`}
          <${Campo} cls="full" label="Detalle" req=${t && t.requiere_detalle}><textarea class="in" rows="3" value=${f.detalle} onInput=${(e) => setF({ ...f, detalle: e.target.value })}></textarea><//>
        </div>
        ${faltas.length > 0 && html`<div class="hint warn" style="margin-top:10px">Falta: ${faltas.join(' · ')}</div>`}
        <div class="row end" style="margin-top:14px">
          <${Btn} variant="ghost" onClick=${onCancelar}>Cancelar<//>
          <${Btn} disabled=${ocupado || faltas.length > 0} onClick=${guardar}>Guardar corrección<//>
        </div>`;
    }}<//>
  <//>`;
}

function Empleados({ ctx }) {
  const [tab, setTab] = useState('empleados');
  return html`<${Pagina} titulo="Empleados" texto="Catálogo de toda la empresa. No se borran: se dan de baja.">
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${[{ id: 'empleados', label: 'Empleados' }, { id: 'acciones', label: 'Reportes registrados' }]} />
    ${tab === 'empleados' ? html`<${Catalogo} />` : html`<${Revisar} ctx=${ctx} titulo="Reportes registrados" />`}
  <//>`;
}

function Catalogo() {
  const c = useCarga(() => q(sb.from('empleados').select('*').order('nombre')), []);
  const [buscar, setBuscar] = useState('');
  const [ver, setVer] = useState('activos');
  const [nuevo, setNuevo] = useState({ nombre: '', area: '', cargo: '', codigo: '' });
  const [edit, setEdit] = useState(null);
  async function alta() {
    await accion(() => q(sb.from('empleados').insert({ nombre: nuevo.nombre.trim(), area: nuevo.area || null, cargo: nuevo.cargo || null, codigo: nuevo.codigo || null }).select('id')), 'Empleado agregado');
    setNuevo({ nombre: '', area: '', cargo: '', codigo: '' }); c.recargar();
  }
  async function guardar(e) {
    const { id, nombre, area, cargo, codigo } = e;
    await accion(() => q(sb.from('empleados').update({ nombre, area: area || null, cargo: cargo || null, codigo: codigo || null }).eq('id', id).select('id')), 'Guardado');
    setEdit(null); c.recargar();
  }
  async function activar(e, activo) {
    await accion(() => q(sb.from('empleados').update({ activo }).eq('id', e.id).select('id')), activo ? 'Empleado reactivado' : 'Empleado dado de baja');
    c.recargar();
  }
  return html`
    <${Card} titulo="Agregar empleado">
      <div class="grid">
        <${Campo} label="Nombre (Apellidos, Nombres)" req><input class="in" value=${nuevo.nombre} onInput=${(e) => setNuevo({ ...nuevo, nombre: e.target.value })} /><//>
        <${Campo} label="Área"><input class="in" value=${nuevo.area} onInput=${(e) => setNuevo({ ...nuevo, area: e.target.value })} /><//>
        <${Campo} label="Cargo"><input class="in" value=${nuevo.cargo} onInput=${(e) => setNuevo({ ...nuevo, cargo: e.target.value })} /><//>
        <${Campo} label="Código"><input class="in mono" value=${nuevo.codigo} onInput=${(e) => setNuevo({ ...nuevo, codigo: e.target.value })} /><//>
      </div>
      <div class="row" style="margin-top:12px"><${Btn} disabled=${nuevo.nombre.trim().length < 3} onClick=${alta}>Agregar<//></div>
    <//>
    <${Estado} c=${c}>${(l) => {
      const filtrados = l.filter((e) => (ver === 'todos' || (ver === 'activos') === e.activo) && (!buscar || [e.nombre, e.area, e.cargo, e.codigo].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(buscar.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())));
      return html`<${Card} titulo=${filtrados.length + ' empleado(s)'} acciones=${html`
        <input class="in" placeholder="Buscar empleado: nombre, área o código" style="min-width:260px" value=${buscar} onInput=${(e) => setBuscar(e.target.value)} />
        <select class="in" value=${ver} onChange=${(e) => setVer(e.target.value)}><option value="activos">Activos</option><option value="baja">De baja</option><option value="todos">Todos</option></select>`} flush>
        <div class="scroll"><table><thead><tr><th>Nombre</th><th>Área</th><th>Cargo</th><th>Código</th><th>Cuenta</th><th></th></tr></thead>
        <tbody>${filtrados.map((e) => edit && edit.id === e.id ? html`<tr>
            <td><input class="in" value=${edit.nombre} onInput=${(x) => setEdit({ ...edit, nombre: x.target.value })} /></td>
            <td><input class="in" value=${edit.area || ''} onInput=${(x) => setEdit({ ...edit, area: x.target.value })} /></td>
            <td><input class="in" value=${edit.cargo || ''} onInput=${(x) => setEdit({ ...edit, cargo: x.target.value })} /></td>
            <td><input class="in mono" value=${edit.codigo || ''} onInput=${(x) => setEdit({ ...edit, codigo: x.target.value })} /></td><td></td>
            <td><div class="row"><${Btn} sm onClick=${() => guardar(edit)}>Guardar<//><${Btn} sm variant="ghost" onClick=${() => setEdit(null)}>×<//></div></td></tr>`
          : html`<tr style=${e.activo ? '' : 'opacity:.55'}><td>${e.nombre}</td><td>${e.area || '—'}</td><td>${e.cargo || '—'}</td><td class="mono">${e.codigo || ''}</td>
            <td>${e.usuario_id ? html`<${Chip} tono="teal">usuaria<//>` : ''}</td>
            <td><div class="row"><${Btn} sm variant="ghost" onClick=${() => setEdit(e)}>Editar<//>
              ${e.activo ? html`<${Btn} sm variant="danger" onClick=${() => activar(e, false)}>Dar de baja<//>` : html`<${Btn} sm variant="ghost" onClick=${() => activar(e, true)}>Reactivar<//>`}</div></td></tr>`)}</tbody></table></div>
      <//>`;
    }}<//>`;
}
