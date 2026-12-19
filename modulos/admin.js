// Módulo ADMINISTRACIÓN (pedido de Luis 2026-12-10): todo lo que administra la
// supervisora en una sola pestaña, con un selector arriba: Clientes (bajas y
// reactivar), Productos (nuestro catálogo, familias, equivalencias), Proveedores
// (con sus artículos asignados y artículos de la competencia), Empleados y
// Artículos nuevos (lo que las monitoras escribieron en "Otro").
import { html, useState, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Estado, useCarga, accion, Combo, fechaHora } from '../ui.js';
import { sb, q, rpc, limpiarCatalogo } from '../supabase-client.js';
import Bajas from './bajas.js';
import Personal from './personal.js';
import { Tabla, Equivalencias, TIPOS_ACTOR, sinT } from './catalogos.js';
import { etiquetaTipoProv } from './otro.js';

const SECCIONES = [
  { id: 'clientes', label: 'Clientes', sub: 'bajas y reactivar', modulo: 'aut_baja' },
  { id: 'productos', label: 'Productos', sub: 'nuestro catálogo', modulo: 'diccionario' },
  { id: 'proveedores', label: 'Proveedores', sub: 'y sus artículos', modulo: 'diccionario' },
  { id: 'empleados', label: 'Empleados', sub: 'catálogo y reportes', modulo: 'empleados' },
  { id: 'pendientes', label: 'Artículos nuevos', sub: 'escritos en "Otro"', modulo: 'diccionario' }
];
const limpiarTodo = () => ['productos', 'marcas', 'actores', 'equivalencias', 'prov_articulos'].forEach(limpiarCatalogo);

export default function Admin({ ctx, vista }) {
  const secs = SECCIONES.filter((s) => ctx.tiene(s.modulo));
  const sec = secs.find((s) => s.id === (ctx.params.sec || vista)) || secs[0];
  const pend = useCarga(() => (ctx.tiene('diccionario')
    ? q(sb.from('articulos_pendientes').select('id').eq('estado', 'pendiente')) : Promise.resolve([])), [sec && sec.id]);
  const nPend = pend.datos ? pend.datos.length : 0;
  return html`<div class="wrap admin-top">
      <div class="page-head"><h2>Administración</h2><p>Elija qué va a cambiar.</p></div>
      <div class="admin-sel">${secs.map((s) => html`<button class=${sec && sec.id === s.id ? 'on' : ''} onClick=${() => ctx.navegar('admin', { sec: s.id })}>
        <div class="lbl">${s.label}${s.id === 'pendientes' && nPend > 0 ? html` <span class="badge">${nPend}</span>` : ''}</div><div class="sub">${s.sub}</div></button>`)}</div>
    </div>
    <div class="admin-sec">
      ${sec && sec.id === 'clientes' && html`<${Bajas} ctx=${ctx} />`}
      ${sec && sec.id === 'empleados' && html`<${Personal} ctx=${ctx} vista="empleados" />`}
      ${sec && sec.id === 'productos' && html`<${Productos} />`}
      ${sec && sec.id === 'proveedores' && html`<${Proveedores} />`}
      ${sec && sec.id === 'pendientes' && html`<${Pendientes} onCambio=${pend.recargar} />`}
    </div>`;
}

/* datos de catálogo que usan Productos, Proveedores y Pendientes */
function useCatalogos(rev) {
  return useCarga(async () => ({
    productos: await q(sb.from('productos').select('*').order('codigo')),
    marcas: await q(sb.from('marcas_competencia').select('*').order('codigo')),
    actores: await q(sb.from('actores_mercado').select('*').order('nombre')),
    familias: await q(sb.from('familias_producto').select('*').order('nombre')),
    eq: await q(sb.from('equivalencias').select('marca, producto, prioridad').order('marca').order('prioridad')),
    asig: await q(sb.from('proveedor_articulos').select('*').order('id'))
  }), [rev]);
}

// ---------------------------------------------------------------- Productos (nuestro catálogo)
function Productos() {
  const [tab, setTab] = useState('productos');
  const [rev, setRev] = useState(0);
  const c = useCatalogos(rev);
  const cambio = () => { limpiarTodo(); setRev((r) => r + 1); };
  return html`<div class="wrap">
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${[{ id: 'productos', label: 'Nuestros productos' }, { id: 'equiv', label: 'Equivalencias' }, { id: 'familias', label: 'Familias' }]} />
    <${Estado} c=${c}>${(d) => {
      const opsActor = d.actores.filter((a) => a.activo).map((a) => ({ v: a.codigo, t: a.codigo, sub: a.nombre !== a.codigo ? a.nombre : '' }));
      const opsFam = d.familias.map((f) => ({ v: f.codigo, t: f.nombre, sub: f.codigo }));
      const nomFam = (cod) => (d.familias.find((f) => f.codigo === cod) || {}).nombre || cod;
      if (tab === 'productos') return html`<${Tabla} key="p" tabla="productos" filas=${d.productos} onCambio=${cambio} titulo="producto"
        campos=${[{ k: 'codigo', l: 'Código', mayus: true, req: true }, { k: 'nombre', l: 'Nombre', req: true },
          { k: 'proveedor', l: 'Proveedor (a quién se lo compramos)', ops: opsActor, req: true }, { k: 'familia', l: 'Familia', ops: opsFam, req: true }, { k: 'nota', l: 'Nota' }]}
        ver=${(x) => [x.codigo, x.nombre, x.proveedor, nomFam(x.familia)]} cols=${['Código', 'Nombre', 'Proveedor', 'Familia']} />`;
      if (tab === 'familias') return html`<${Tabla} key="f" tabla="familias_producto" filas=${d.familias} onCambio=${cambio} titulo="familia" sinActivo
        campos=${[{ k: 'codigo', l: 'Código', minus: true, req: true }, { k: 'nombre', l: 'Nombre', req: true }]}
        ver=${(x) => [x.codigo, x.nombre]} cols=${['Código', 'Nombre']} />`;
      return html`<${Equivalencias} d=${d} onCambio=${cambio} />`;
    }}<//>
  </div>`;
}

// ---------------------------------------------------------------- Proveedores y sus artículos
const codigoDe = (t) => String(t || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9. ]/g, '').trim().slice(0, 30);

function Proveedores() {
  const [rev, setRev] = useState(0);
  const [sel, setSel] = useState('');
  const [buscar, setBuscar] = useState('');
  const [nuevo, setNuevo] = useState(null);
  const c = useCatalogos(rev);
  const cambio = () => { limpiarTodo(); setRev((r) => r + 1); };
  return html`<div class="wrap"><${Estado} c=${c}>${(d) => {
    const provs = d.actores.filter((a) => a.codigo !== 'DISTHARSA');
    const k = sinT(buscar.trim());
    const lista = provs.filter((a) => !k || sinT(a.codigo + ' ' + a.nombre).includes(k));
    const p = provs.find((a) => a.codigo === sel);
    async function crear() {
      const datos = { codigo: nuevo.codigo.trim(), nombre: nuevo.nombre.trim(), tipo: nuevo.tipo };
      await accion(() => q(sb.from('actores_mercado').insert(datos).select('codigo')), 'Proveedor creado');
      setNuevo(null); setSel(datos.codigo); cambio();
    }
    return html`<div class="prov-grid">
      <${Card} titulo="Proveedores" flush acciones=${html`<${Btn} sm onClick=${() => setNuevo({ codigo: '', nombre: '', tipo: 'distribuidora' })}>+ Nuevo<//>`}>
        <div style="padding:10px 14px"><input class="in" placeholder="Buscar proveedor…" value=${buscar} onInput=${(e) => setBuscar(e.target.value)} /></div>
        <div class="prov-lista">${lista.map((a) => {
          const n = d.asig.filter((x) => x.proveedor === a.codigo).length;
          return html`<button class=${'prov-item' + (a.codigo === sel ? ' on' : '') + (a.activo ? '' : ' muted')} onClick=${() => { setSel(a.codigo); setNuevo(null); }}>
            <div><b>${a.nombre}</b> <span class="mono small muted">${a.codigo}</span>${a.activo ? '' : html` <${Chip} tono="gris">desactivado<//>`}</div>
            <div class="small muted">${(TIPOS_ACTOR.find((t) => t.v === a.tipo) || {}).t || a.tipo} · ${n} ${n === 1 ? 'artículo' : 'artículos'}</div></button>`;
        })}</div>
      <//>
      <div>
        ${nuevo && html`<${Card} titulo="Nuevo proveedor">
          <div class="grid">
            <${Campo} label="Nombre" req><input class="in" value=${nuevo.nombre} onInput=${(e) => setNuevo({ ...nuevo, nombre: e.target.value, codigo: nuevo._cod ? nuevo.codigo : codigoDe(e.target.value) })} /><//>
            <${Campo} label="Código corto" req><input class="in mono" value=${nuevo.codigo} onInput=${(e) => setNuevo({ ...nuevo, codigo: e.target.value.toUpperCase(), _cod: true })} /><//>
            <${Campo} label="Tipo" req><${Combo} opciones=${TIPOS_ACTOR} valor=${nuevo.tipo} label="Tipo" onChange=${(v) => setNuevo({ ...nuevo, tipo: v })} /><//>
          </div>
          ${d.actores.some((a) => a.codigo === nuevo.codigo.trim()) && html`<div class="hint warn">Ya existe un proveedor con ese código.</div>`}
          <div class="row" style="margin-top:12px"><${Btn} disabled=${!nuevo.nombre.trim() || !nuevo.codigo.trim() || !nuevo.tipo || d.actores.some((a) => a.codigo === nuevo.codigo.trim())} onClick=${crear}>Crear proveedor<//>
            <${Btn} variant="ghost" onClick=${() => setNuevo(null)}>Cancelar<//></div>
        <//>`}
        ${!nuevo && !p && html`<${Card}><${Vacio} titulo="Elija un proveedor" texto="A la izquierda, o cree uno nuevo. Ahí se le asignan los artículos que vende: son los que le salen a la monitora al elegir ese proveedor." /><//>`}
        ${!nuevo && p && html`<${DetalleProveedor} key=${p.codigo} p=${p} d=${d} onCambio=${cambio} />`}
      </div>
    </div>`;
  }}<//></div>`;
}

function DetalleProveedor({ p, d, onCambio }) {
  const [f, setF] = useState({ nombre: p.nombre, tipo: p.tipo, nota: p.nota || '' });
  const [asig, setAsig] = useState('');
  const [art, setArt] = useState(null);
  const mias = d.asig.filter((x) => x.proveedor === p.codigo);
  const nomFam = (cod) => (d.familias.find((x) => x.codigo === cod) || {}).nombre || cod;
  const marca = (cod) => d.marcas.find((m) => m.codigo === cod) || {};
  const prod = (cod) => d.productos.find((m) => m.codigo === cod) || {};
  const libres = d.marcas.filter((m) => m.activo && !mias.some((x) => x.marca === m.codigo)).map((m) => ({ v: 'm:' + m.codigo, t: m.codigo, sub: nomFam(m.familia), g: 'Artículos de la competencia' }))
    .concat(d.productos.filter((x) => x.activo && !mias.some((y) => y.producto === x.codigo)).map((x) => ({ v: 'p:' + x.codigo, t: x.codigo + ' · ' + x.nombre, g: 'Tipo de producto (nuestro catálogo)' })));
  const cambiado = f.nombre !== p.nombre || f.tipo !== p.tipo || f.nota !== (p.nota || '');
  async function guardar() {
    await accion(() => q(sb.from('actores_mercado').update({ nombre: f.nombre.trim(), tipo: f.tipo, nota: f.nota.trim() || null }).eq('codigo', p.codigo).select('codigo')), 'Guardado');
    onCambio();
  }
  async function activar(activo) {
    await accion(() => q(sb.from('actores_mercado').update({ activo }).eq('codigo', p.codigo).select('codigo')), activo ? 'Reactivado' : 'Desactivado');
    onCambio();
  }
  async function asignar() {
    const fila = asig.startsWith('m:') ? { proveedor: p.codigo, marca: asig.slice(2) } : { proveedor: p.codigo, producto: asig.slice(2) };
    await accion(() => q(sb.from('proveedor_articulos').insert(fila).select('id')), 'Artículo asignado');
    setAsig(''); onCambio();
  }
  async function quitar(x) {
    await accion(() => q(sb.from('proveedor_articulos').delete().eq('id', x.id).select('id')), 'Quitado de ' + p.nombre);
    onCambio();
  }
  async function crearArticulo() {
    const cod = art.codigo.trim();
    await accion(async () => {
      await q(sb.from('marcas_competencia').insert({ codigo: cod, fabricante: p.codigo, familia: art.familia }).select('codigo'));
      return q(sb.from('proveedor_articulos').insert({ proveedor: p.codigo, marca: cod }).select('id'));
    }, 'Artículo creado y asignado');
    setArt(null); onCambio();
  }
  const repetido = art && d.marcas.some((m) => m.codigo === art.codigo.trim());
  return html`
    <${Card} eyebrow=${p.codigo} titulo=${p.nombre} acciones=${p.activo
      ? html`<${Btn} sm variant="danger" onClick=${() => activar(false)}>Desactivar<//>` : html`<${Btn} sm variant="ghost" onClick=${() => activar(true)}>Reactivar<//>`}>
      <div class="grid">
        <${Campo} label="Nombre"><input class="in" value=${f.nombre} onInput=${(e) => setF({ ...f, nombre: e.target.value })} /><//>
        <${Campo} label="Tipo"><${Combo} opciones=${TIPOS_ACTOR} valor=${f.tipo} label="Tipo" onChange=${(v) => setF({ ...f, tipo: v })} /><//>
        <${Campo} label="Nota"><input class="in" value=${f.nota} onInput=${(e) => setF({ ...f, nota: e.target.value })} /><//>
      </div>
      ${cambiado && html`<div class="row" style="margin-top:12px"><${Btn} sm disabled=${!f.nombre.trim()} onClick=${guardar}>Guardar cambios<//></div>`}
    <//>
    <${Card} titulo=${'Artículos que vende (' + mias.length + ')'} flush acciones=${!art && html`<${Btn} sm onClick=${() => setArt({ codigo: '', familia: 'harina' })}>+ Nuevo artículo de competencia<//>`}>
      ${art && html`<div class="prov-nuevo">
        <div class="grid">
          <${Campo} label="Artículo (marca o nombre corto)" req><input class="in mono" value=${art.codigo} onInput=${(e) => setArt({ ...art, codigo: e.target.value.toUpperCase() })} /><//>
          <${Campo} label="Familia" req><${Combo} opciones=${d.familias.map((x) => ({ v: x.codigo, t: x.nombre }))} valor=${art.familia} label="Familia" onChange=${(v) => setArt({ ...art, familia: v })} /><//>
        </div>
        ${repetido && html`<div class="hint warn">Ese artículo ya existe: asígnelo con la lista de abajo.</div>`}
        <div class="row" style="margin-top:10px"><${Btn} sm disabled=${!art.codigo.trim() || !art.familia || repetido} onClick=${crearArticulo}>Crear y asignar a ${p.nombre}<//>
          <${Btn} sm variant="ghost" onClick=${() => setArt(null)}>Cancelar<//></div>
      </div>`}
      <div class="prov-asig">
        <${Combo} opciones=${libres} valor=${asig} placeholder="Asignar un artículo que ya existe…" label="Artículo" onChange=${setAsig} />
        <${Btn} sm disabled=${!asig} onClick=${asignar}>Asignar<//>
      </div>
      ${!mias.length ? html`<${Vacio} titulo="Sin artículos asignados" texto="Mientras no tenga, a la monitora solo le sale Otro." />` : html`<div class="scroll"><table>
        <thead><tr><th>Artículo</th><th>Tipo</th><th>Familia</th><th></th></tr></thead>
        <tbody>${mias.map((x) => {
          const m = x.marca ? marca(x.marca) : prod(x.producto);
          return html`<tr class=${m.activo === false ? 'muted' : ''}><td class="mono">${x.marca || x.producto}${x.producto ? html` <span class="sub">${m.nombre || ''}</span>` : ''}</td>
            <td>${x.marca ? 'Competencia' : 'Tipo de nuestro catálogo'}</td><td>${nomFam(m.familia)}</td>
            <td><${Btn} sm variant="ghost" onClick=${() => quitar(x)}>Quitar<//></td></tr>`;
        })}</tbody></table></div>`}
    <//>`;
}

// ---------------------------------------------------------------- Artículos nuevos (escritos en "Otro")
function Pendientes({ onCambio }) {
  const [rev, setRev] = useState(0);
  const [verResueltos, setVerResueltos] = useState(false);
  const cat = useCatalogos(rev);
  const l = useCarga(() => q(sb.from('v_articulos_pendientes').select('*').order('creado_en', { ascending: false }).limit(200)), [rev]);
  const listo = () => { limpiarTodo(); setRev((r) => r + 1); onCambio && onCambio(); };
  return html`<div class="wrap"><${Estado} c=${l}>${(todos) => html`<${Estado} c=${cat}>${(d) => {
    const pend = todos.filter((x) => x.estado === 'pendiente');
    const res = todos.filter((x) => x.estado !== 'pendiente');
    return html`
      <${Banner} tipo="info">Lo que las monitoras escribieron en "Otro" en la llamada o en la solicitud de precio. Agréguelo (nuevo o uno que ya existe) y la llamada o solicitud queda con el código correcto; así la próxima vez ya les sale en la lista.<//>
      ${!pend.length ? html`<${Card}><${Vacio} titulo="Nada pendiente" /><//>` : pend.map((x) => html`<${Pendiente} key=${x.id} x=${x} d=${d} onListo=${listo} />`)}
      ${res.length > 0 && html`<button class="linkbtn" style="margin:6px 0 12px" onClick=${() => setVerResueltos(!verResueltos)}>${verResueltos ? 'Ocultar' : 'Ver'} resueltos (${res.length})</button>`}
      ${verResueltos && html`<${Card} flush><div class="scroll"><table><thead><tr><th>Escrito</th><th>Proveedor</th><th>Monitora</th><th>Resultado</th><th>Quién</th><th>Cuándo</th></tr></thead>
        <tbody>${res.map((x) => html`<tr><td>${x.texto || '—'}</td><td>${x.proveedor_otro || x.proveedor || '—'}</td><td>${x.reportado_por_nombre || '—'}</td>
          <td><${Chip} tono=${x.estado === 'agregado' ? 'teal' : 'gris'}>${x.estado}<//> <span class="small">${x.estado === 'agregado' ? x.resultado : ''}</span></td>
          <td>${x.resuelto_por_nombre || '—'}</td><td>${fechaHora(x.resuelto_en)}</td></tr>`)}</tbody></table></div><//>`}`;
  }}<//>`}<//></div>`;
}

/* (paso 21) lo que llenó la monitora en la ventana "Otro" → valores para crear */
const tipoActorDe = (t) => (['molino', 'proveedor', 'distribuidora'].includes(t) ? t : 'distribuidora');
function fabricanteDe(om, d) {
  if (!om || !om.fabricante) return '';                       // sin datos: el fabricante es el mismo proveedor (como antes)
  if (d.actores.some((a) => a.codigo === om.fabricante)) return om.fabricante;
  return d.actores.some((a) => a.codigo === 'SIN FABRICANTE') ? 'SIN FABRICANTE' : '';
}
function DatosMonitora({ od, d }) {
  if (!od || (!od.marca && !od.prov)) return null;
  const fam = (c) => (d.familias.find((f) => f.codigo === c) || {}).nombre || c;
  const act = (c) => (d.actores.find((a) => a.codigo === c) || {}).nombre || c;
  const m = od.marca, pv = od.prov;
  return html`<div class="otro-datos">
    <div class="k">Lo que llenó la monitora</div>
    ${pv && html`<div>Proveedor: <b>${pv.nombre}</b> · ${etiquetaTipoProv(pv.tipo)}${pv.nota ? ' · ' + pv.nota : ''}</div>`}
    ${m && html`<div>Marca: <b>${m.nombre}</b> · ${fam(m.familia)} · molino: ${m.fabricante === 'NOSE' ? 'no sabe' : m.fabricante === 'OTRO' ? html`<b>${m.fabricante_otro}</b> (no registrado: créelo en Proveedores si hace falta)` : act(m.fabricante)}</div>`}
  </div>`;
}

function Pendiente({ x, d, onListo }) {
  const od = x.otro_datos || {};
  const provNuevo = !!x.proveedor_otro;
  const nomProvOtro = (od.prov && od.prov.nombre) || x.proveedor_otro;
  const provInicial = () => ({ nombre: nomProvOtro, codigo: codigoDe(nomProvOtro), tipo: tipoActorDe(od.prov && od.prov.tipo), nota: (od.prov && od.prov.nota) || '' });
  const [prov, setProv] = useState(provNuevo ? '' : x.proveedor || '');
  const [crearProv, setCrearProv] = useState(provNuevo && !d.actores.some((a) => sinT(a.nombre) === sinT(nomProvOtro)) ? provInicial() : null);
  const [art, setArt] = useState('');
  const artInicial = () => ({ codigo: codigoDe((od.marca && od.marca.nombre) || x.texto), familia: (od.marca && od.marca.familia) || 'harina', fabricante: fabricanteDe(od.marca, d) });
  const [crearArt, setCrearArt] = useState(x.texto ? artInicial() : null);
  const [ocupado, setOcupado] = useState(false);
  const nomFam = (cod) => (d.familias.find((f) => f.codigo === cod) || {}).nombre || cod;
  const provOk = crearProv ? crearProv.nombre.trim() && crearProv.codigo.trim() && !d.actores.some((a) => a.codigo === crearProv.codigo.trim()) : !!prov;
  const artOk = !x.texto || (crearArt ? crearArt.codigo.trim() && crearArt.familia && !d.marcas.some((m) => m.codigo === crearArt.codigo.trim()) : !!art);
  const nombreProv = (cod) => (d.actores.find((a) => a.codigo === cod) || {}).nombre || cod;
  async function agregar() {
    setOcupado(true);
    try {
      await accion(async () => {
        let pc = prov;
        if (crearProv) { pc = crearProv.codigo.trim(); await q(sb.from('actores_mercado').insert({ codigo: pc, nombre: crearProv.nombre.trim(), tipo: crearProv.tipo, nota: (crearProv.nota || '').trim() || null }).select('codigo')); }
        let m = null, pr = null;
        if (x.texto) {
          if (crearArt) { m = crearArt.codigo.trim(); await q(sb.from('marcas_competencia').insert({ codigo: m, fabricante: crearArt.fabricante || pc, familia: crearArt.familia }).select('codigo')); }
          else if (art.startsWith('m:')) m = art.slice(2); else pr = art.slice(2);
        }
        return rpc('resolver_articulo_pendiente', { p_id: x.id, p_estado: 'agregado', p_proveedor: pc, p_marca: m, p_producto: pr });
      }, 'Agregado: quedó con el código');
      onListo();
    } catch (e) { /* aviso ya mostrado */ }
    setOcupado(false);
  }
  async function descartar() {
    await accion(() => rpc('resolver_articulo_pendiente', { p_id: x.id, p_estado: 'descartado' }), 'Descartado');
    onListo();
  }
  const opsArt = d.marcas.filter((m) => m.activo).map((m) => ({ v: 'm:' + m.codigo, t: m.codigo, sub: nomFam(m.familia), g: 'Artículos de la competencia' }))
    .concat(d.productos.filter((p) => p.activo).map((p) => ({ v: 'p:' + p.codigo, t: p.codigo + ' · ' + p.nombre, g: 'Tipo de producto (nuestro catálogo)' })));
  return html`<${Card} eyebrow=${(x.texto ? 'ARTÍCULO' : 'PROVEEDOR') + ' NUEVO · ' + fechaHora(x.creado_en)}
      titulo=${x.texto ? '"' + x.texto + '"' : '"' + x.proveedor_otro + '"'}>
    <div class="small muted" style="margin-bottom:12px">Lo escribió ${x.reportado_por_nombre || '—'} ${x.solicitud_precio_id ? 'en la solicitud de precio de' : 'en la llamada a'} <b>${x.cliente_actual}</b> · ${x.cliente_nombre || ''} ·
      proveedor: <b>${provNuevo ? x.proveedor_otro + ' (no registrado)' : nombreProv(x.proveedor)}</b></div>
    <${DatosMonitora} od=${x.otro_datos} d=${d} />
    <div class="grid">
      <${Campo} label="Proveedor">
        ${crearProv ? html`<div class="pend-crear">
            <input class="in" value=${crearProv.nombre} placeholder="Nombre" onInput=${(e) => setCrearProv({ ...crearProv, nombre: e.target.value })} />
            <input class="in mono" value=${crearProv.codigo} placeholder="Código corto" onInput=${(e) => setCrearProv({ ...crearProv, codigo: e.target.value.toUpperCase() })} />
            <${Combo} opciones=${TIPOS_ACTOR} valor=${crearProv.tipo} label="Tipo" onChange=${(v) => setCrearProv({ ...crearProv, tipo: v })} />
            ${d.actores.some((a) => a.codigo === crearProv.codigo.trim()) && html`<div class="hint warn">Ese código ya existe: elíjalo de la lista.</div>`}
            <button class="linkbtn" onClick=${() => setCrearProv(null)}>Es uno que ya existe</button></div>`
          : html`<${Combo} opciones=${d.actores.filter((a) => a.activo && a.codigo !== 'DISTHARSA').map((a) => ({ v: a.codigo, t: a.nombre, sub: a.codigo }))} valor=${prov} label="Proveedor" onChange=${setProv} />
            ${provNuevo && html`<button class="linkbtn" style="margin-top:6px" onClick=${() => setCrearProv(provInicial())}>Crear proveedor nuevo</button>`}`}
      <//>
      ${x.texto && html`<${Campo} label="Artículo">
        ${crearArt ? html`<div class="pend-crear">
            <input class="in mono" value=${crearArt.codigo} placeholder="Artículo" onInput=${(e) => setCrearArt({ ...crearArt, codigo: e.target.value.toUpperCase() })} />
            <${Combo} opciones=${d.familias.map((f) => ({ v: f.codigo, t: f.nombre }))} valor=${crearArt.familia} label="Familia" onChange=${(v) => setCrearArt({ ...crearArt, familia: v })} />
            <${Combo} label="Molino o fábrica" valor=${crearArt.fabricante} placeholder="Molino o fábrica (vacío = el mismo proveedor)"
              opciones=${d.actores.filter((a) => a.codigo !== 'DISTHARSA').map((a) => ({ v: a.codigo, t: a.codigo === 'SIN FABRICANTE' ? 'No se sabe (por definir)' : a.nombre, sub: a.codigo }))}
              onChange=${(v) => setCrearArt({ ...crearArt, fabricante: v || '' })} />
            ${d.marcas.some((m) => m.codigo === crearArt.codigo.trim()) && html`<div class="hint warn">Ese artículo ya existe: elíjalo de la lista.</div>`}
            <button class="linkbtn" onClick=${() => setCrearArt(null)}>Es uno que ya existe</button></div>`
          : html`<${Combo} opciones=${opsArt} valor=${art} label="Artículo" onChange=${setArt} />
            <button class="linkbtn" style="margin-top:6px" onClick=${() => setCrearArt(artInicial())}>Crear artículo nuevo</button>`}
      <//>`}
    </div>
    <div class="row" style="margin-top:14px">
      <${Btn} disabled=${!provOk || !artOk || ocupado} onClick=${agregar}>${ocupado ? 'Agregando…' : 'Agregar y asignar'}<//>
      <${Btn} variant="ghost" onClick=${descartar}>Descartar<//>
    </div>
  <//>`;
}
