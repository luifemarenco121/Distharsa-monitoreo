// Módulo DICCIONARIO DEL BOT (diccionario): conflictos (v_dic_conflictos),
// probador de notas con el parser real, mantenimiento de alias y de
// equivalencias marca → producto. Los alias no se borran: se desactivan
// para que las llamadas viejas sigan siendo explicables. Cada cambio sube
// dic_version en el servidor (trigger).
import { html, useState, useMemo, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Stat, Estado, useCarga, accion, num, fechaHora } from '../ui.js';
import { sb, q, diccionario, catalogo, limpiarCatalogo } from '../supabase-client.js';

const TIPOS = ['producto', 'marca_competencia', 'actor', 'unidad', 'frecuencia', 'cobro', 'negacion_consumo'];

/* Tras cualquier cambio: diccionario y catálogos frescos en esta sesión */
async function refrescar() {
  limpiarCatalogo('equivalencias'); limpiarCatalogo('productos'); limpiarCatalogo('marcas');
  await diccionario(true);
}

export default function Diccionario() {
  const [tab, setTab] = useState('conflictos');
  const [rev, setRev] = useState(0);
  const cab = useCarga(async () => ({
    ver: await q(sb.from('dic_version').select('version, actualizado').single()),
    conf: await q(sb.from('v_dic_conflictos').select('*')),
    total: (await q(sb.from('dic_alias').select('id').eq('activo', true).limit(5000))).length
  }), [rev]);
  const cambio = async () => { await refrescar(); setRev((r) => r + 1); };
  return html`<${Pagina} titulo="Diccionario del bot" texto="Reglas determinísticas del parser. Todo cambio sube la versión y se aplica a las notas nuevas; las llamadas guardadas conservan la versión con que se armaron.">
    <${Estado} c=${cab}>${({ ver, conf, total }) => html`<div class="stats" style="margin-bottom:14px">
      <${Stat} k="Versión" v=${ver.version} /><${Stat} k="Alias activos" v=${num(total, 0)} />
      <${Stat} k="Conflictos" v=${conf.length} tono=${conf.length ? "amber" : "teal"} /><${Stat} k="Último cambio" v=${fechaHora(ver.actualizado)} tono="chico" /></div>`}<//>
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${[
      { id: 'conflictos', label: 'Conflictos' }, { id: 'probar', label: 'Probar una nota' },
      { id: 'alias', label: 'Alias' }, { id: 'equiv', label: 'Equivalencias' }
    ]} />
    ${tab === 'conflictos' && html`<${Conflictos} rev=${rev} irAlias=${() => setTab('alias')} />`}
    ${tab === 'probar' && html`<${Probador} rev=${rev} />`}
    ${tab === 'alias' && html`<${Alias} rev=${rev} onCambio=${cambio} />`}
    ${tab === 'equiv' && html`<${Equivalencias} rev=${rev} onCambio=${cambio} />`}
  <//>`;
}

const EXPLICA = {
  'empate de prioridad': 'El bot no elige: muestra candidatos y obliga a la monitora a escoger. Baje la prioridad del destino correcto si siempre es el mismo.',
  'alias corto sin exigir número': 'Un alias de 1–2 letras se dispara con cualquier palabra suelta. Marque "requiere número".',
  'alias en dos tipos distintos': 'La misma palabra significa dos cosas (p. ej. producto y marca). Revise si es intencional.',
  'marca sin equivalencia': 'El bot reconoce la marca pero no puede proponer producto nuestro equivalente.'
};

function Conflictos({ rev, irAlias }) {
  const c = useCarga(() => q(sb.from('v_dic_conflictos').select('*').order('problema')), [rev]);
  return html`<${Estado} c=${c}>${(l) => !l.length ? html`<${Vacio} titulo="Sin conflictos" texto="El diccionario no tiene empates ni alias peligrosos." />` : html`
    ${[...new Set(l.map((x) => x.problema))].map((p) => html`<${Card} titulo=${p + ' (' + l.filter((x) => x.problema === p).length + ')'} flush>
      <div class="hint" style="padding:8px 14px">${EXPLICA[p] || ''}</div>
      <table><thead><tr><th>Alias / marca</th><th>Tipo</th><th>Destinos</th></tr></thead>
      <tbody>${l.filter((x) => x.problema === p).map((x) => html`<tr><td class="mono">${x.alias_norm}</td><td>${x.tipo}</td><td class="mono">${x.destinos}</td></tr>`)}</tbody></table>
    <//>`)}
    <div class="row"><${Btn} variant="ghost" onClick=${irAlias}>Ir a alias para corregir<//></div>`}<//>`;
}

function Probador({ rev }) {
  const c = useCarga(() => diccionario(), [rev]);
  const [nota, setNota] = useState('');
  return html`<${Estado} c=${c}>${(dic) => {
    const p = nota.trim() ? window.ParserBot.analizar(nota, dic) : null;
    return html`<${Card} titulo="Probador" acciones=${html`<span class="sub">diccionario v${dic.version} · parser ${window.ParserBot.VERSION}</span>`}>
      <${Campo} label="Escriba una nota como la escribiría la monitora"><textarea class="in" rows="3" placeholder="compra 10 qq de famosa a 29.50 semanal, de nosotros ss 5 sacos" value=${nota} onInput=${(e) => setNota(e.target.value)}></textarea><//>
      ${p && html`<div style="margin-top:12px">
        ${p.alertas.map((a) => html`<div class="hint warn">⚠ ${a.texto}</div>`)}
        ${p.bloques_sugeridos.length > 0 && html`<div class="hint">Bloques sugeridos: ${p.bloques_sugeridos.join(', ')}</div>`}
        ${!p.consumo.length && !p.cobro.length ? html`<div class="sub" style="margin-top:8px">El bot no reconoció consumo ni cobro.</div>` : ''}
        ${p.consumo.length > 0 && html`<div class="scroll"><table style="margin-top:8px"><thead><tr><th>Texto</th><th>Producto</th><th>Marca</th><th>Proveedor</th><th>Cant.</th><th>Unidad</th><th>Frecuencia</th><th>Precio</th><th></th></tr></thead>
          <tbody>${p.consumo.map((l) => html`<tr class=${l.confirmar ? 'amb' : ''}>
            <td class="mono">${l.texto_original}</td>
            <td class="mono">${l.producto || (l.candidatos && l.candidatos.length ? '¿' + l.candidatos.join(' / ') + '?' : '—')}${l.equivalentes && l.equivalentes.length ? html`<div class="sub">equiv. ${l.equivalentes.join(', ')}</div>` : ''}</td>
            <td class="mono">${l.marca_competencia || '—'}</td><td class="mono">${l.proveedor || '—'}</td>
            <td class="mono">${l.cantidad ?? '—'}</td><td>${l.unidad || '—'}</td><td>${l.frecuencia || '—'}${l.dia ? ' ' + l.dia : ''}</td><td class="mono">${l.precio ?? '—'}</td>
            <td>${l.no_consume ? html`<${Chip} tono="red">no consume<//>` : ''}${l.confirmar ? html`<${Chip} tono="amber">confirmar<//>` : ''}
              ${(l.alertas || []).map((a) => html`<div class="alertas">⚠ ${a.texto}</div>`)}</td></tr>`)}</tbody></table></div>`}
        ${p.cobro.length > 0 && html`<div class="hint" style="margin-top:8px">Cobro: ${p.cobro.map((x) => x.tipo + (x.monto != null ? ' $' + x.monto : '')).join(' · ')}</div>`}
        ${p.sin_reconocer.length > 0 && html`<div class="sub" style="margin-top:8px">Sin reconocer: <span class="mono">${p.sin_reconocer.join(' ')}</span></div>`}
        <details style="margin-top:10px"><summary class="sub">Salida completa (JSON)</summary><div class="probador">${JSON.stringify(p, null, 2)}</div></details>
      </div>`}
    <//>`;
  }}<//>`;
}

function Alias({ rev, onCambio }) {
  const c = useCarga(async () => ({
    alias: await q(sb.from('dic_alias').select('*').order('alias_norm').limit(5000)),
    productos: await catalogo('productos'), marcas: await catalogo('marcas'), actores: await catalogo('actores')
  }), [rev]);
  const [f, setF] = useState({ texto: '', tipo: '', ver: 'activos' });
  const [edit, setEdit] = useState(null);
  const vacio = { alias: '', tipo: 'producto', destino: '', prioridad: 100, requiere_numero: false, confirmar: false, excluir_si: '', nota: '' };
  const [n, setN] = useState(vacio);

  return html`<${Estado} c=${c}>${({ alias, productos, marcas, actores }) => {
    const destinos = (tipo) => tipo === 'producto' ? productos.map((p) => ({ v: p.codigo, l: p.codigo + ' · ' + p.nombre }))
      : tipo === 'marca_competencia' ? marcas.map((m) => ({ v: m.codigo, l: m.codigo }))
      : tipo === 'actor' ? actores.map((a) => ({ v: a.codigo, l: a.codigo + ' · ' + a.nombre }))
      : [...new Set(alias.filter((a) => a.tipo === tipo).map((a) => a.destino))].sort().map((d) => ({ v: d, l: d }));
    const libre = !['producto', 'marca_competencia', 'actor'].includes(n.tipo);
    const t = f.texto.trim().toLowerCase();
    const lista = alias.filter((a) => (!f.tipo || a.tipo === f.tipo) && (f.ver === 'todos' || (f.ver === 'activos') === a.activo)
      && (!t || a.alias_norm.includes(t) || a.destino.toLowerCase().includes(t)));
    const choque = n.alias.trim() && alias.filter((a) => a.activo && a.alias_norm === n.alias.trim().toLowerCase() && a.tipo === n.tipo);
    const lista2arr = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

    async function agregar() {
      await accion(() => q(sb.from('dic_alias').insert({
        alias: n.alias.trim(), tipo: n.tipo, destino: n.destino.trim(), prioridad: Number(n.prioridad) || 100,
        requiere_numero: n.requiere_numero, confirmar: n.confirmar, excluir_si: lista2arr(n.excluir_si), nota: n.nota.trim() || null
      }).select('id')), 'Alias agregado');
      setN(vacio); onCambio();
    }
    async function guardar() {
      await accion(() => q(sb.from('dic_alias').update({
        prioridad: Number(edit.prioridad) || 100, requiere_numero: edit.requiere_numero, confirmar: edit.confirmar,
        ventana_tokens: Number(edit.ventana_tokens) || 2, excluir_si: lista2arr(edit.excluir_si_txt), activo: edit.activo, nota: (edit.nota || '').trim() || null
      }).eq('id', edit.id).select('id')), 'Alias guardado');
      setEdit(null); onCambio();
    }
    async function activar(a, activo) {
      await accion(() => q(sb.from('dic_alias').update({ activo }).eq('id', a.id).select('id')), activo ? 'Alias reactivado' : 'Alias desactivado');
      onCambio();
    }

    return html`
      <${Card} titulo="Agregar alias">
        <div class="grid">
          <${Campo} label="Alias (como lo escriben)" req><input class="in mono" value=${n.alias} onInput=${(e) => setN({ ...n, alias: e.target.value })} /><//>
          <${Campo} label="Tipo" req><select class="in" value=${n.tipo} onChange=${(e) => setN({ ...n, tipo: e.target.value, destino: '' })}>${TIPOS.map((x) => html`<option value=${x}>${x}</option>`)}</select><//>
          <${Campo} label="Destino" req hint=${libre ? 'Valor libre: use uno existente si aplica' : ''}>
            ${libre ? html`<input class="in mono" list="dest-libre" value=${n.destino} onInput=${(e) => setN({ ...n, destino: e.target.value })} />
              <datalist id="dest-libre">${destinos(n.tipo).map((d) => html`<option value=${d.v} />`)}</datalist>`
              : html`<select class="in" value=${n.destino} onChange=${(e) => setN({ ...n, destino: e.target.value })}><option value="">—</option>${destinos(n.tipo).map((d) => html`<option value=${d.v}>${d.l}</option>`)}</select>`}<//>
          <${Campo} label="Prioridad" hint="Menor gana"><input class="in mono" type="number" step="1" value=${n.prioridad} onInput=${(e) => setN({ ...n, prioridad: e.target.value })} /><//>
          <${Campo} label="Excluir si aparece (coma)"><input class="in mono" value=${n.excluir_si} onInput=${(e) => setN({ ...n, excluir_si: e.target.value })} /><//>
          <${Campo} label="Nota"><input class="in" value=${n.nota} onInput=${(e) => setN({ ...n, nota: e.target.value })} /><//>
        </div>
        <div class="row" style="margin-top:10px;gap:18px">
          <label class="row"><input type="checkbox" checked=${n.requiere_numero} onChange=${(e) => setN({ ...n, requiere_numero: e.target.checked })} /> Requiere número cerca</label>
          <label class="row"><input type="checkbox" checked=${n.confirmar} onChange=${(e) => setN({ ...n, confirmar: e.target.checked })} /> Pedir confirmación</label>
        </div>
        ${choque && choque.length > 0 && html`<div class="hint warn" style="margin-top:8px">Ya existe "${n.alias.trim()}" como ${n.tipo} → ${choque.map((a) => a.destino + ' (prio ' + a.prioridad + ')').join(', ')}. Si pone la misma prioridad habrá empate y el bot no elegirá.</div>`}
        ${n.alias.trim().length > 0 && n.alias.trim().length <= 2 && !n.requiere_numero && html`<div class="hint warn" style="margin-top:8px">Alias de 1–2 letras sin "requiere número" aparecerá como conflicto.</div>`}
        <div class="row" style="margin-top:12px"><${Btn} disabled=${!n.alias.trim() || !n.destino.trim()} onClick=${agregar}>Agregar alias<//></div>
      <//>
      <${Card} titulo=${lista.length + ' alias'} flush acciones=${html`
        <input class="in" placeholder="Buscar alias o destino" value=${f.texto} onInput=${(e) => setF({ ...f, texto: e.target.value })} />
        <select class="in" value=${f.tipo} onChange=${(e) => setF({ ...f, tipo: e.target.value })}><option value="">Todos los tipos</option>${TIPOS.map((x) => html`<option value=${x}>${x}</option>`)}</select>
        <select class="in" value=${f.ver} onChange=${(e) => setF({ ...f, ver: e.target.value })}><option value="activos">Activos</option><option value="inactivos">Inactivos</option><option value="todos">Todos</option></select>`}>
        <div class="scroll"><table><thead><tr><th>Alias</th><th>Tipo</th><th>Destino</th><th>Prio</th><th>Req. n°</th><th>Ventana</th><th>Confirmar</th><th>Excluir si</th><th>Nota</th><th></th></tr></thead>
        <tbody>${lista.slice(0, 400).map((a) => edit && edit.id === a.id ? html`<tr>
            <td class="mono">${a.alias}</td><td>${a.tipo}</td><td class="mono">${a.destino}</td>
            <td><input class="in mono" style="width:70px" type="number" value=${edit.prioridad} onInput=${(e) => setEdit({ ...edit, prioridad: e.target.value })} /></td>
            <td><input type="checkbox" checked=${edit.requiere_numero} onChange=${(e) => setEdit({ ...edit, requiere_numero: e.target.checked })} /></td>
            <td><input class="in mono" style="width:56px" type="number" value=${edit.ventana_tokens} onInput=${(e) => setEdit({ ...edit, ventana_tokens: e.target.value })} /></td>
            <td><input type="checkbox" checked=${edit.confirmar} onChange=${(e) => setEdit({ ...edit, confirmar: e.target.checked })} /></td>
            <td><input class="in mono" value=${edit.excluir_si_txt} onInput=${(e) => setEdit({ ...edit, excluir_si_txt: e.target.value })} /></td>
            <td><input class="in" value=${edit.nota || ''} onInput=${(e) => setEdit({ ...edit, nota: e.target.value })} /></td>
            <td><div class="row"><${Btn} sm onClick=${guardar}>Guardar<//><${Btn} sm variant="ghost" onClick=${() => setEdit(null)}>×<//></div></td></tr>`
          : html`<tr style=${a.activo ? '' : 'opacity:.55'}>
            <td class="mono">${a.alias}</td><td>${a.tipo}</td><td class="mono">${a.destino}</td><td class="mono">${a.prioridad}</td>
            <td>${a.requiere_numero ? '✓' : ''}</td><td class="mono">${a.ventana_tokens}</td><td>${a.confirmar ? html`<${Chip} tono="amber">sí<//>` : ''}</td>
            <td class="mono">${(a.excluir_si || []).join(', ')}</td><td>${a.nota || ''}</td>
            <td><div class="row"><${Btn} sm variant="ghost" onClick=${() => setEdit({ ...a, excluir_si_txt: (a.excluir_si || []).join(', ') })}>Editar<//>
              ${a.activo ? html`<${Btn} sm variant="danger" onClick=${() => activar(a, false)}>Desactivar<//>` : html`<${Btn} sm variant="ghost" onClick=${() => activar(a, true)}>Activar<//>`}</div></td></tr>`)}</tbody></table></div>
        ${lista.length > 400 && html`<div class="hint" style="padding:10px 14px">Se muestran 400 de ${lista.length}. Filtre para ver el resto.</div>`}
      <//>`;
  }}<//>`;
}

function Equivalencias({ rev, onCambio }) {
  const c = useCarga(async () => ({
    eq: await q(sb.from('equivalencias').select('marca, producto, prioridad').order('marca').order('prioridad')),
    marcas: await q(sb.from('marcas_competencia').select('codigo, fabricante, activo').order('codigo')),
    productos: await catalogo('productos')
  }), [rev]);
  const [n, setN] = useState({ marca: '', producto: '', prioridad: 10 });
  const [prio, setPrio] = useState({});
  return html`<${Estado} c=${c}>${({ eq, marcas, productos }) => {
    const sinEq = marcas.filter((m) => m.activo && !eq.some((e) => e.marca === m.codigo));
    async function agregar() {
      await accion(() => q(sb.from('equivalencias').insert({ marca: n.marca, producto: n.producto, prioridad: Number(n.prioridad) || 100 }).select('marca')), 'Equivalencia agregada');
      setN({ ...n, producto: '' }); onCambio();
    }
    async function quitar(e) {
      await accion(() => q(sb.from('equivalencias').delete().eq('marca', e.marca).eq('producto', e.producto).select('marca')), 'Equivalencia quitada');
      onCambio();
    }
    async function guardarPrio(e) {
      await accion(() => q(sb.from('equivalencias').update({ prioridad: Number(prio[e.marca + '|' + e.producto]) || 100 }).eq('marca', e.marca).eq('producto', e.producto).select('marca')), 'Prioridad guardada');
      setPrio({}); onCambio();
    }
    const marcasCon = [...new Set(eq.map((e) => e.marca))];
    return html`
      ${sinEq.length > 0 && html`<${Banner} tipo="warn">Marcas sin equivalente: <span class="mono">${sinEq.map((m) => m.codigo).join(', ')}</span>. El bot las reconoce pero no propone producto nuestro.<//>`}
      <${Card} titulo="Agregar equivalencia">
        <div class="grid">
          <${Campo} label="Marca de la competencia" req><select class="in" value=${n.marca} onChange=${(e) => setN({ ...n, marca: e.target.value })}><option value="">—</option>${marcas.filter((m) => m.activo).map((m) => html`<option value=${m.codigo}>${m.codigo} · ${m.fabricante}</option>`)}</select><//>
          <${Campo} label="Producto nuestro" req><select class="in" value=${n.producto} onChange=${(e) => setN({ ...n, producto: e.target.value })}><option value="">—</option>${productos.map((p) => html`<option value=${p.codigo}>${p.codigo} · ${p.nombre}</option>`)}</select><//>
          <${Campo} label="Prioridad" hint="Menor = se propone primero"><input class="in mono" type="number" step="1" value=${n.prioridad} onInput=${(e) => setN({ ...n, prioridad: e.target.value })} /><//>
        </div>
        ${n.marca && n.producto && eq.some((e) => e.marca === n.marca && e.producto === n.producto) && html`<div class="hint warn" style="margin-top:8px">Esa equivalencia ya existe.</div>`}
        <div class="row" style="margin-top:12px"><${Btn} disabled=${!n.marca || !n.producto || eq.some((e) => e.marca === n.marca && e.producto === n.producto)} onClick=${agregar}>Agregar<//></div>
      <//>
      ${!marcasCon.length ? html`<${Vacio} titulo="Sin equivalencias" />` : html`<${Card} titulo="Equivalencias vigentes" flush>
        <table><thead><tr><th>Marca</th><th>Producto nuestro</th><th>Prioridad</th><th></th></tr></thead>
        <tbody>${eq.map((e) => {
          const k = e.marca + '|' + e.producto;
          const prod = productos.find((p) => p.codigo === e.producto);
          return html`<tr><td class="mono">${e.marca}</td><td class="mono">${e.producto}<div class="sub">${prod ? prod.nombre : ''}</div></td>
            <td><div class="row"><input class="in mono" style="width:80px" type="number" value=${prio[k] ?? e.prioridad} onInput=${(x) => setPrio({ ...prio, [k]: x.target.value })} />
              ${prio[k] !== undefined && Number(prio[k]) !== e.prioridad && html`<${Btn} sm onClick=${() => guardarPrio(e)}>Guardar<//>`}</div></td>
            <td><${Btn} sm variant="danger" onClick=${() => quitar(e)}>Quitar<//></td></tr>`;
        })}</tbody></table><//>`}`;
  }}<//>`;
}
