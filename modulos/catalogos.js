// Módulo CATÁLOGOS (permiso 'diccionario', nombre "Catálogos"): la supervisora y
// Gerencia agregan y editan productos, marcas de la competencia, distribuidores /
// proveedores, familias y equivalencias marca → producto. Nada se borra: se
// desactiva (lo viejo sigue apuntando a su código). Las equivalencias sí se quitan.
import { html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Estado, useCarga, accion, Combo } from '../ui.js';
import { sb, q, limpiarCatalogo } from '../supabase-client.js';

export const sinT = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const TIPOS_ACTOR = [{ v: 'distribuidora', t: 'Distribuidora' }, { v: 'proveedor', t: 'Proveedor' }, { v: 'molino', t: 'Molino' }, { v: 'origen', t: 'Origen / fabricante' }];
const limpiarTodo = () => ['productos', 'marcas', 'actores', 'equivalencias'].forEach(limpiarCatalogo);

export default function Catalogos() {
  const [tab, setTab] = useState('productos');
  const [rev, setRev] = useState(0);
  const c = useCarga(async () => ({
    productos: await q(sb.from('productos').select('*').order('codigo')),
    marcas: await q(sb.from('marcas_competencia').select('*').order('codigo')),
    actores: await q(sb.from('actores_mercado').select('*').order('codigo')),
    familias: await q(sb.from('familias_producto').select('*').order('nombre')),
    eq: await q(sb.from('equivalencias').select('marca, producto, prioridad').order('marca').order('prioridad'))
  }), [rev]);
  const cambio = () => { limpiarTodo(); setRev((r) => r + 1); };
  return html`<${Pagina} titulo="Catálogos" texto="Productos, marcas de la competencia, distribuidores y equivalencias que usan las monitoras en las listas. Nada se borra: lo que ya no se use se desactiva.">
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${[
      { id: 'productos', label: 'Productos (artículos)' }, { id: 'marcas', label: 'Marcas de la competencia' },
      { id: 'actores', label: 'Distribuidores y proveedores' }, { id: 'equiv', label: 'Equivalencias' }, { id: 'familias', label: 'Familias' }
    ]} />
    <${Estado} c=${c}>${(d) => {
      const opsActor = d.actores.filter((a) => a.activo).map((a) => ({ v: a.codigo, t: a.codigo, sub: a.nombre !== a.codigo ? a.nombre : '' }));
      const opsFam = d.familias.map((f) => ({ v: f.codigo, t: f.nombre, sub: f.codigo }));
      const nomFam = (cod) => (d.familias.find((f) => f.codigo === cod) || {}).nombre || cod;
      if (tab === 'productos') return html`<${Tabla} key="p" tabla="productos" filas=${d.productos} onCambio=${cambio} titulo="producto"
        campos=${[{ k: 'codigo', l: 'Código', mayus: true, req: true }, { k: 'nombre', l: 'Nombre', req: true },
          { k: 'proveedor', l: 'Proveedor (a quién se lo compramos)', ops: opsActor, req: true }, { k: 'familia', l: 'Familia', ops: opsFam, req: true }, { k: 'nota', l: 'Nota' }]}
        ver=${(x) => [x.codigo, x.nombre, x.proveedor, nomFam(x.familia)]} cols=${['Código', 'Nombre', 'Proveedor', 'Familia']} />`;
      if (tab === 'marcas') return html`<${Tabla} key="m" tabla="marcas_competencia" filas=${d.marcas} onCambio=${cambio} titulo="marca"
        campos=${[{ k: 'codigo', l: 'Marca', mayus: true, req: true }, { k: 'fabricante', l: 'Fabricante / quién la vende', ops: opsActor, req: true },
          { k: 'familia', l: 'Familia', ops: opsFam, req: true }]}
        ver=${(x) => [x.codigo, x.fabricante, nomFam(x.familia), d.eq.filter((e) => e.marca === x.codigo).map((e) => e.producto).join(', ') || '—']}
        cols=${['Marca', 'Fabricante', 'Familia', 'Equivale a']} />`;
      if (tab === 'actores') return html`<${Tabla} key="a" tabla="actores_mercado" filas=${d.actores} onCambio=${cambio} titulo="distribuidor o proveedor"
        campos=${[{ k: 'codigo', l: 'Código corto', mayus: true, req: true }, { k: 'nombre', l: 'Nombre', req: true },
          { k: 'tipo', l: 'Tipo', ops: TIPOS_ACTOR, req: true }, { k: 'es_proveedor_distharsa', l: 'Es proveedor de Distharsa', check: true }, { k: 'nota', l: 'Nota' }]}
        ver=${(x) => [x.codigo, x.nombre, (TIPOS_ACTOR.find((t) => t.v === x.tipo) || {}).t || x.tipo, x.es_proveedor_distharsa ? 'Sí' : '']}
        cols=${['Código', 'Nombre', 'Tipo', 'Nos provee']} />`;
      if (tab === 'familias') return html`<${Tabla} key="f" tabla="familias_producto" filas=${d.familias} onCambio=${cambio} titulo="familia" sinActivo
        campos=${[{ k: 'codigo', l: 'Código', minus: true, req: true }, { k: 'nombre', l: 'Nombre', req: true }]}
        ver=${(x) => [x.codigo, x.nombre]} cols=${['Código', 'Nombre']} />`;
      return html`<${Equivalencias} d=${d} onCambio=${cambio} />`;
    }}<//>
  <//>`;
}

/* Lista + formulario de alta/edición para un catálogo con clave 'codigo' */
export function Tabla({ tabla, filas, campos, ver, cols, titulo, onCambio, sinActivo }) {
  const vacio = () => Object.fromEntries(campos.map((c) => [c.k, c.check ? false : '']));
  const [f, setF] = useState(null);          // null = cerrado; {…, _edit} = editando
  const [buscar, setBuscar] = useState('');
  const [verInactivos, setVerInactivos] = useState(false);
  const k = sinT(buscar.trim());
  const lista = filas.filter((x) => (verInactivos || sinActivo || x.activo !== false) && (!k || sinT(ver(x).join(' ')).includes(k)));
  const faltan = f ? campos.filter((c) => c.req && !String(f[c.k] ?? '').trim()).map((c) => c.l) : [];
  const repetido = f && !f._edit && filas.some((x) => x.codigo === String(f.codigo).trim());
  async function guardar() {
    const datos = {};
    campos.forEach((c) => { let v = f[c.k]; if (typeof v === 'string') v = v.trim() || null; datos[c.k] = v; });
    if (f._edit) { delete datos.codigo; await accion(() => q(sb.from(tabla).update(datos).eq('codigo', f.codigo).select('codigo')), 'Guardado'); }
    else await accion(() => q(sb.from(tabla).insert(datos).select('codigo')), 'Agregado');
    setF(null); onCambio();
  }
  async function activar(x, activo) {
    await accion(() => q(sb.from(tabla).update({ activo }).eq('codigo', x.codigo).select('codigo')), activo ? 'Reactivado' : 'Desactivado');
    onCambio();
  }
  return html`
    ${f && html`<${Card} titulo=${(f._edit ? 'Editar ' : 'Agregar ') + titulo}>
      <div class="grid">${campos.map((c) => c.check
        ? html`<label class="check" style="align-self:end"><input type="checkbox" checked=${!!f[c.k]} onChange=${(e) => setF({ ...f, [c.k]: e.target.checked })} /> ${c.l}</label>`
        : html`<${Campo} label=${c.l} req=${c.req}>${c.ops
          ? html`<${Combo} opciones=${c.ops} valor=${f[c.k]} label=${c.l} placeholder="Escriba para buscar" onChange=${(v) => setF({ ...f, [c.k]: v })} />`
          : html`<input class=${'in' + (c.mayus || c.minus ? ' mono' : '')} disabled=${f._edit && c.k === 'codigo'} value=${f[c.k] ?? ''}
              onInput=${(e) => setF({ ...f, [c.k]: c.mayus ? e.target.value.toUpperCase() : c.minus ? e.target.value.toLowerCase() : e.target.value })} />`}<//>`)}
      </div>
      ${f._edit && html`<div class="hint">El código no se cambia: llamadas y solicitudes viejas apuntan a él.</div>`}
      ${repetido && html`<div class="hint warn">Ya existe un registro con ese código.</div>`}
      ${faltan.length > 0 && html`<div class="hint warn">Falta: ${faltan.join(' · ')}</div>`}
      <div class="row" style="margin-top:12px"><${Btn} disabled=${faltan.length > 0 || repetido} onClick=${guardar}>${f._edit ? 'Guardar cambios' : 'Agregar'}<//>
        <${Btn} variant="ghost" onClick=${() => setF(null)}>Cancelar<//></div>
    <//>`}
    <${Card} titulo=${lista.length + ' ' + (lista.length === 1 ? 'registro' : 'registros')} flush acciones=${html`
      <input class="in" style="min-width:220px" placeholder="Buscar…" value=${buscar} onInput=${(e) => setBuscar(e.target.value)} />
      ${!sinActivo && html`<label class="check small"><input type="checkbox" checked=${verInactivos} onChange=${(e) => setVerInactivos(e.target.checked)} /> Ver desactivados</label>`}
      ${!f && html`<${Btn} sm onClick=${() => { window.scrollTo(0, 0); setF(vacio()); }}>+ Agregar ${titulo}<//>`}`}>
      ${!lista.length ? html`<${Vacio} titulo="Nada que mostrar" />` : html`<div class="scroll"><table>
        <thead><tr>${cols.map((c) => html`<th>${c}</th>`)}<th></th></tr></thead>
        <tbody>${lista.map((x) => html`<tr class=${x.activo === false ? 'muted' : ''}>
          ${ver(x).map((v, i) => html`<td class=${i === 0 ? 'mono' : ''}>${v}${i === 0 && x.activo === false ? html` <${Chip} tono="gris">desactivado<//>` : ''}</td>`)}
          <td><div class="row" style="justify-content:flex-end">
            <${Btn} sm variant="ghost" onClick=${() => { window.scrollTo(0, 0); setF({ ...vacio(), ...Object.fromEntries(campos.map((c) => [c.k, x[c.k] ?? (c.check ? false : '')])), _edit: true }); }}>Editar<//>
            ${!sinActivo && (x.activo === false
              ? html`<${Btn} sm variant="ghost" onClick=${() => activar(x, true)}>Reactivar<//>`
              : html`<${Btn} sm variant="danger" onClick=${() => activar(x, false)}>Desactivar<//>`)}
          </div></td></tr>`)}</tbody></table></div>`}
    <//>`;
}

export function Equivalencias({ d, onCambio }) {
  const [n, setN] = useState({ marca: '', producto: '' });
  const marcas = d.marcas.filter((m) => m.activo);
  const sinEq = marcas.filter((m) => !d.eq.some((e) => e.marca === m.codigo));
  const existe = n.marca && n.producto && d.eq.some((e) => e.marca === n.marca && e.producto === n.producto);
  const nombreProd = (cod) => (d.productos.find((p) => p.codigo === cod) || {}).nombre || '';
  async function agregar() {
    const orden = d.eq.filter((e) => e.marca === n.marca).length + 1;
    await accion(() => q(sb.from('equivalencias').insert({ marca: n.marca, producto: n.producto, prioridad: orden * 10 }).select('marca')), 'Equivalencia agregada');
    setN({ ...n, producto: '' }); onCambio();
  }
  async function quitar(e) {
    await accion(() => q(sb.from('equivalencias').delete().eq('marca', e.marca).eq('producto', e.producto).select('marca')), 'Equivalencia quitada');
    onCambio();
  }
  return html`
    ${sinEq.length > 0 && html`<${Banner} tipo="warn">Marcas sin producto equivalente: <span class="mono">${sinEq.map((m) => m.codigo).join(', ')}</span>. En la solicitud de precio la monitora elige el producto a mano.<//>`}
    <${Card} titulo="Agregar equivalencia" eyebrow="Marca de la competencia → nuestro producto">
      <div class="grid">
        <${Campo} label="Marca de la competencia" req><${Combo} valor=${n.marca} placeholder="Escriba la marca" label="Marca"
          opciones=${marcas.map((m) => ({ v: m.codigo, t: m.codigo, sub: m.fabricante }))} onChange=${(v) => setN({ ...n, marca: v })} /><//>
        <${Campo} label="Nuestro producto" req><${Combo} valor=${n.producto} placeholder="Escriba código o nombre" label="Nuestro producto"
          opciones=${d.productos.filter((p) => p.activo).map((p) => ({ v: p.codigo, t: p.codigo + ' · ' + p.nombre }))} onChange=${(v) => setN({ ...n, producto: v })} /><//>
      </div>
      ${existe && html`<div class="hint warn" style="margin-top:8px">Esa equivalencia ya existe.</div>`}
      <div class="row" style="margin-top:12px"><${Btn} disabled=${!n.marca || !n.producto || existe} onClick=${agregar}>Agregar equivalencia<//></div>
    <//>
    ${!d.eq.length ? html`<${Vacio} titulo="Sin equivalencias" />` : html`<${Card} titulo="Equivalencias vigentes" flush>
      <div class="scroll"><table><thead><tr><th>Marca</th><th>Nuestro producto</th><th></th></tr></thead>
      <tbody>${d.eq.map((e) => html`<tr><td class="mono">${e.marca}</td>
        <td><span class="mono">${e.producto}</span> <span class="sub">${nombreProd(e.producto)}</span></td>
        <td><${Btn} sm variant="danger" onClick=${() => quitar(e)}>Quitar<//></td></tr>`)}</tbody></table></div><//>`}`;
}
