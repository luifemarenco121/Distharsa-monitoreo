// Módulo USUARIOS Y MÓDULOS (asignacion_modulos): matriz usuario × módulo,
// activo/rol/etiqueta por usuario, rutas de cartera, parámetros y reglas
// de crédito (estas últimas solo Gerencia, como exige la RLS).
// Las cuentas se crean en Supabase Auth; aquí solo se habilitan.
import { html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Estado, useCarga, accion } from '../ui.js';
import { sb, q, limpiarCatalogo } from '../supabase-client.js';

const ROLES = ['monitora', 'supervisora', 'gerencia'];

export default function Asignacion({ ctx }) {
  const [tab, setTab] = useState('modulos');
  return html`<${Pagina} titulo="Usuarios y módulos" texto="Las cuentas se crean en Supabase Auth; aquí se activan y se les asignan módulos. Los cambios rigen desde la siguiente acción del usuario.">
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${[
      { id: 'modulos', label: 'Módulos por usuario' },
      { id: 'usuarios', label: 'Usuarios' },
      { id: 'rutas', label: 'Cartera (rutas)' },
      { id: 'parametros', label: 'Parámetros' },
      { id: 'reglas', label: 'Reglas de crédito' }
    ]} />
    ${tab === 'modulos' && html`<${Matriz} ctx=${ctx} />`}
    ${tab === 'usuarios' && html`<${Usuarios} ctx=${ctx} />`}
    ${tab === 'rutas' && html`<${Rutas} />`}
    ${tab === 'parametros' && html`<${Parametros} />`}
    ${tab === 'reglas' && html`<${Reglas} ctx=${ctx} />`}
  <//>`;
}

function Matriz({ ctx }) {
  const c = useCarga(async () => ({
    usuarios: await q(sb.from('usuarios').select('id, nombre, rol, activo').order('nombre')),
    modulos: await q(sb.from('modulos').select('codigo, nombre, orden, reservado').order('orden')),
    asig: await q(sb.from('usuario_modulos').select('usuario_id, modulo'))
  }), []);
  const [ocupado, setOcupado] = useState('');
  return html`<${Estado} c=${c}>${({ usuarios, modulos, asig }) => {
    const tiene = new Set(asig.map((a) => a.usuario_id + '|' + a.modulo));
    async function alternar(u, m) {
      const k = u.id + '|' + m.codigo;
      setOcupado(k);
      try {
        if (tiene.has(k)) await accion(() => q(sb.from('usuario_modulos').delete().eq('usuario_id', u.id).eq('modulo', m.codigo).select('modulo')), 'Módulo quitado');
        else await accion(() => q(sb.from('usuario_modulos').insert({ usuario_id: u.id, modulo: m.codigo }).select('modulo')), 'Módulo asignado');
        c.recargar();
      } catch (e) { /* aviso mostrado */ }
      setOcupado('');
    }
    return html`<${Card} titulo="Matriz de accesos" flush>
      <div class="scroll"><table class="matriz"><thead><tr><th>Módulo</th>${usuarios.map((u) => html`<th style="text-align:center">${u.nombre}<div class="sub">${u.rol}${u.activo ? '' : ' · inactivo'}</div></th>`)}</tr></thead>
      <tbody>${modulos.map((m) => html`<tr><td>${m.nombre}${m.reservado ? html` <${Chip}>reservado<//>` : ''}<div class="sub mono">${m.codigo}</div></td>
        ${usuarios.map((u) => {
          const k = u.id + '|' + m.codigo;
          const propio = u.id === ctx.uid && m.codigo === 'asignacion_modulos';
          return html`<td style="text-align:center"><input type="checkbox" aria-label=${u.nombre + ' ' + m.nombre} checked=${tiene.has(k)}
            disabled=${propio || ocupado === k} title=${propio ? 'No puede quitarse a sí misma este módulo' : ''} onChange=${() => alternar(u, m)} /></td>`;
        })}</tr>`)}</tbody></table></div>
      <div class="hint" style="padding:10px 14px">Un usuario sin módulos o inactivo ve un aviso al entrar y no puede leer nada.</div>
    <//>`;
  }}<//>`;
}

function Usuarios({ ctx }) {
  const c = useCarga(() => q(sb.from('usuarios').select('id, nombre, rol, etiqueta_autorizacion, activo, creado').order('nombre')), []);
  const [edit, setEdit] = useState({});
  async function guardar(u) {
    const cambios = edit[u.id];
    await accion(() => q(sb.from('usuarios').update({
      nombre: cambios.nombre.trim(), rol: cambios.rol, etiqueta_autorizacion: (cambios.etiqueta_autorizacion || '').trim() || null, activo: cambios.activo
    }).eq('id', u.id).select('id')), 'Usuario guardado');
    limpiarCatalogo('usuarios');
    setEdit((e) => { const n = { ...e }; delete n[u.id]; return n; });
    c.recargar();
  }
  return html`<${Estado} c=${c}>${(l) => html`<${Card} titulo="Usuarios" flush>
    <div class="scroll"><table><thead><tr><th>Nombre</th><th>Rol</th><th>Etiqueta al autorizar</th><th>Activo</th><th></th></tr></thead>
    <tbody>${l.map((u) => {
      const e = edit[u.id] || u;
      const sucio = !!edit[u.id];
      const yo = u.id === ctx.uid;
      const set = (k, v) => setEdit((x) => ({ ...x, [u.id]: { ...(x[u.id] || u), [k]: v } }));
      return html`<tr>
        <td><input class="in" value=${e.nombre} onInput=${(x) => set('nombre', x.target.value)} />${yo ? html`<div class="sub">usted</div>` : ''}</td>
        <td><select class="in" value=${e.rol} disabled=${yo} onChange=${(x) => set('rol', x.target.value)}>${ROLES.map((r) => html`<option value=${r}>${r}</option>`)}</select></td>
        <td><input class="in mono" placeholder="DCC, GTS1, Gerencia…" value=${e.etiqueta_autorizacion || ''} onInput=${(x) => set('etiqueta_autorizacion', x.target.value)} /></td>
        <td><label class="row"><input type="checkbox" checked=${e.activo} disabled=${yo} onChange=${(x) => set('activo', x.target.checked)} /> ${e.activo ? 'Sí' : html`<${Chip} tono="red">inactivo<//>`}</label></td>
        <td>${sucio && html`<div class="row"><${Btn} sm disabled=${e.nombre.trim().length < 2} onClick=${() => guardar(u)}>Guardar<//><${Btn} sm variant="ghost" onClick=${() => setEdit((x) => { const n = { ...x }; delete n[u.id]; return n; })}>×<//></div>`}</td></tr>`;
    })}</tbody></table></div>
    <div class="hint" style="padding:10px 14px">Para agregar una persona: créela en Supabase → Authentication → Users (con <span class="mono">nombre</span> en metadata). Aparece aquí sola, como monitora y sin módulos.</div>
  <//>`}<//>`;
}

function Rutas() {
  const c = useCarga(async () => ({
    usuarios: await q(sb.from('usuarios').select('id, nombre').eq('activo', true).order('nombre')),
    rutas: await q(sb.from('monitora_rutas').select('usuario_id, ruta').order('ruta')),
    disponibles: [...new Set((await q(sb.from('clientes').select('ruta').eq('activo', true).not('ruta', 'is', null).limit(5000))).map((x) => x.ruta))].sort()
  }), []);
  const [nueva, setNueva] = useState({});
  return html`<${Estado} c=${c}>${({ usuarios, rutas, disponibles }) => {
    const asignadas = new Map(rutas.map((r) => [r.ruta, r.usuario_id]));
    const nombre = (id) => (usuarios.find((u) => u.id === id) || {}).nombre || '¿?';
    const sinDueno = disponibles.filter((r) => !asignadas.has(r));
    async function agregar(u) {
      const ruta = (nueva[u.id] || '').trim().toUpperCase();
      if (!ruta) return;
      await accion(() => q(sb.from('monitora_rutas').insert({ usuario_id: u.id, ruta }).select('ruta')), 'Ruta asignada');
      setNueva({ ...nueva, [u.id]: '' }); c.recargar();
    }
    async function quitar(r) {
      await accion(() => q(sb.from('monitora_rutas').delete().eq('usuario_id', r.usuario_id).eq('ruta', r.ruta).select('ruta')), 'Ruta quitada');
      c.recargar();
    }
    return html`
      <${Banner} tipo="info">La cartera no bloquea: solo marca "fuera de cartera" cuando alguien llama a un cliente de una ruta que no es suya.<//>
      ${sinDueno.length > 0 && html`<div class="hint warn" style="margin:10px 0">Rutas con clientes activos sin monitora: <span class="mono">${sinDueno.join(', ')}</span></div>`}
      <div class="stack">${usuarios.map((u) => {
        const suyas = rutas.filter((r) => r.usuario_id === u.id);
        return html`<${Card} titulo=${u.nombre}>
          <div class="row" style="flex-wrap:wrap;gap:6px">${!suyas.length ? html`<span class="sub">Sin rutas</span>` : suyas.map((r) => html`<span class="chip teal">${r.ruta} <button class="x" title="Quitar" onClick=${() => quitar(r)}>×</button></span>`)}</div>
          <div class="row" style="margin-top:10px">
            <input class="in mono" list="rutas-disp" placeholder="Ruta" style="max-width:140px" value=${nueva[u.id] || ''} onInput=${(e) => setNueva({ ...nueva, [u.id]: e.target.value })} />
            <${Btn} sm onClick=${() => agregar(u)}>Agregar ruta<//>
            ${nueva[u.id] && asignadas.has(nueva[u.id].trim().toUpperCase()) && html`<span class="hint warn">ya es de ${nombre(asignadas.get(nueva[u.id].trim().toUpperCase()))} (se permite compartir)</span>`}
          </div>
        <//>`;
      })}</div>
      <datalist id="rutas-disp">${disponibles.map((r) => html`<option value=${r} />`)}</datalist>`;
  }}<//>`;
}

function Parametros() {
  const c = useCarga(() => q(sb.from('parametros').select('*').order('clave')), []);
  const [val, setVal] = useState({});
  async function guardar(p) {
    let v;
    try { v = JSON.parse(val[p.clave]); } catch (e) { v = val[p.clave]; }
    await accion(() => q(sb.from('parametros').update({ valor: v, actualizado: new Date().toISOString() }).eq('clave', p.clave).select('clave')), 'Parámetro guardado');
    limpiarCatalogo('parametros');
    setVal((x) => { const n = { ...x }; delete n[p.clave]; return n; }); c.recargar();
  }
  return html`<${Estado} c=${c}>${(l) => html`<${Card} titulo="Parámetros generales" flush>
    <table><thead><tr><th>Parámetro</th><th>Valor</th><th></th></tr></thead><tbody>${l.map((p) => {
      const actual = val[p.clave] ?? JSON.stringify(p.valor);
      return html`<tr><td>${p.descripcion || p.clave}<div class="sub mono">${p.clave}</div></td>
        <td><input class="in mono" style="max-width:260px" value=${actual} onInput=${(e) => setVal({ ...val, [p.clave]: e.target.value })} /></td>
        <td>${val[p.clave] !== undefined && html`<${Btn} sm onClick=${() => guardar(p)}>Guardar<//>`}</td></tr>`;
    })}</tbody></table>
    <div class="hint" style="padding:10px 14px">Números sin comillas (10, 45). Textos entre comillas ("America/El_Salvador").</div>
  <//>`}<//>`;
}

function Reglas({ ctx }) {
  const esGerencia = ctx.yo.rol === 'gerencia';
  const c = useCarga(() => q(sb.from('reglas_credito').select('*').order('id')), []);
  const vacia = { nombre: '', monto_desde: '', mora_desde: '', rol_requerido: 'gerencia' };
  const [n, setN] = useState(vacia);
  async function agregar() {
    await accion(() => q(sb.from('reglas_credito').insert({
      nombre: n.nombre.trim(), monto_desde: n.monto_desde === '' ? null : Number(n.monto_desde),
      mora_desde: n.mora_desde === '' ? null : Number(n.mora_desde), rol_requerido: n.rol_requerido
    }).select('id')), 'Regla agregada');
    setN(vacia); c.recargar();
  }
  async function activar(r, activo) {
    await accion(() => q(sb.from('reglas_credito').update({ activo }).eq('id', r.id).select('id')), activo ? 'Regla activada' : 'Regla desactivada');
    c.recargar();
  }
  return html`
    <${Banner} tipo="info">Sin reglas activas, cualquier autorizadora de crédito puede resolver. Cada regla exige un rol mínimo cuando el monto o los días de mora llegan al umbral.${esGerencia ? '' : ' Solo Gerencia puede modificarlas.'}<//>
    <${Estado} c=${c}>${(l) => !l.length ? html`<${Vacio} titulo="Sin reglas" texto="Hoy cualquier autorizadora puede resolver cualquier crédito." />` : html`<${Card} titulo="Reglas" flush>
      <table><thead><tr><th>Nombre</th><th>Monto desde</th><th>Mora desde (días)</th><th>Rol requerido</th><th>Estado</th></tr></thead>
      <tbody>${l.map((r) => html`<tr style=${r.activo ? '' : 'opacity:.55'}><td>${r.nombre}</td><td class="mono">${r.monto_desde ?? '—'}</td><td class="mono">${r.mora_desde ?? '—'}</td><td>${r.rol_requerido}</td>
        <td>${esGerencia ? html`<${Btn} sm variant=${r.activo ? 'danger' : 'ghost'} onClick=${() => activar(r, !r.activo)}>${r.activo ? 'Desactivar' : 'Activar'}<//>` : r.activo ? 'activa' : 'inactiva'}</td></tr>`)}</tbody></table><//>`}<//>
    ${esGerencia && html`<${Card} titulo="Nueva regla">
      <div class="grid">
        <${Campo} label="Nombre" req><input class="in" value=${n.nombre} onInput=${(e) => setN({ ...n, nombre: e.target.value })} /><//>
        <${Campo} label="Monto desde ($)"><input class="in mono" type="number" step="0.01" value=${n.monto_desde} onInput=${(e) => setN({ ...n, monto_desde: e.target.value })} /><//>
        <${Campo} label="Mora desde (días)"><input class="in mono" type="number" step="1" value=${n.mora_desde} onInput=${(e) => setN({ ...n, mora_desde: e.target.value })} /><//>
        <${Campo} label="Rol requerido"><select class="in" value=${n.rol_requerido} onChange=${(e) => setN({ ...n, rol_requerido: e.target.value })}>${ROLES.slice(1).map((r) => html`<option value=${r}>${r}</option>`)}</select><//>
      </div>
      <div class="row" style="margin-top:12px"><${Btn} disabled=${n.nombre.trim().length < 3 || (n.monto_desde === '' && n.mora_desde === '')} onClick=${agregar}>Agregar regla<//></div>
    <//>`}`;
}
