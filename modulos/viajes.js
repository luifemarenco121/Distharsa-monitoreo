// Módulo VIAJES (parche 35, módulo 'viajes', orden 210): horas de salida de las
// rutas, puntualidad por motorista y por ruta, y el catálogo de rutas.
// Reemplaza las pestañas "Horas del día", "Puntualidad" y "Rutas" de taller.html.
// Las horas se escriben como en el taller viejo: 0745, 7:45 o 07:45 (24 h), o
// N/T (el GPS no transmite), Pndt (falta registrar), N/D (no hay dato).
import { html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Modal, Estado, useCarga,
  accion, fecha, Combo, Stat, descargarExcel, toast } from '../ui.js';
import { sb, q, todas, hoyISO } from '../supabase-client.js';

const META = '08:00', LIMITE = '08:30';
const DIAS_GAS = [2, 5]; // martes y viernes
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const NOTAS = ['N/T', 'Pndt', 'N/D'];
const CAMPOS = { salida: 'salida_nota', salida_gas: 'gas_nota', llegada: 'llegada_nota' };

const dow = (f) => new Date(f + 'T12:00:00').getDay();
const esGas = (f) => DIAS_GAS.includes(dow(f));
const mover = (f, d) => { const x = new Date(f + 'T12:00:00'); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
export const hm = (v) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(v || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const fhm = (m) => (m == null ? '—' : String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
const corta = (t) => (t ? String(t).slice(0, 5) : '');
function mediana(a) {
  if (!a.length) return null;
  const b = a.slice().sort((x, y) => x - y), i = Math.floor(b.length / 2);
  return b.length % 2 ? b[i] : Math.round((b[i - 1] + b[i]) / 2);
}
// Lo que se teclea → { hora: 'hh:mm' | null, nota: 'N/T' | 'Pndt' | 'N/D' | null } o null si no se entiende.
export function leerHora(v) {
  let s = String(v || '').trim();
  if (!s) return { hora: null, nota: null };
  if (/^pe?n/i.test(s)) return { hora: null, nota: 'Pndt' };
  if (/^n\/?t$/i.test(s)) return { hora: null, nota: 'N/T' };
  if (/^n\/?d$/i.test(s)) return { hora: null, nota: 'N/D' };
  s = s.replace(/[^\d:]/g, '');
  let h, m;
  if (/^\d{1,2}:\d{1,2}$/.test(s)) [h, m] = s.split(':').map(Number);
  else if (/^\d{3}$/.test(s)) { h = Number(s[0]); m = Number(s.slice(1)); }
  else if (/^\d{4}$/.test(s)) { h = Number(s.slice(0, 2)); m = Number(s.slice(2)); }
  else if (/^\d{1,2}$/.test(s)) { h = Number(s); m = 0; }
  else return null;
  if (h > 23 || m > 59) return null;
  return { hora: String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'), nota: null };
}
// Las horas van en orden: oficina → gasolinera → primer cliente.
export function cruzadas(v) {
  const a = hm(v.salida), g = hm(v.salida_gas), b = hm(v.llegada);
  if (a != null && g != null && g < a) return 'La salida de gas es anterior a la de oficina';
  if (a != null && b != null && b < a) return 'La llegada es anterior a la salida';
  if (g != null && b != null && b < g) return 'La llegada es anterior a la salida de gas';
  return '';
}
const semaforo = (v) => { const m = hm(v.salida); return m == null ? '' : m <= hm(META) ? 'teal' : m <= hm(LIMITE) ? 'amber' : 'red'; };
const recorrido = (v) => { const a = hm(v.salida), b = hm(v.llegada); return a != null && b != null && b > a ? b - a : null; };

export default function Viajes({ ctx }) {
  const tab = ctx.params.tab || 'horas';
  return html`<${Pagina} titulo="Viajes y horas" texto=${'Salida de bodega contra la meta de ' + META + '; después de ' + LIMITE + ' cuenta como tarde.'}>
    <${Tabs} valor=${tab} onChange=${(t) => ctx.navegar('viajes', { tab: t })}
      opciones=${[{ id: 'horas', label: 'Horas del día' }, { id: 'punt', label: 'Puntualidad' }, { id: 'rutas', label: 'Rutas' }]} />
    ${tab === 'punt' ? html`<${Puntualidad} />` : tab === 'rutas' ? html`<${Rutas} />` : html`<${Horas} />`}
  <//>`;
}

async function catalogos() {
  const [rutas, unidades, emps] = await Promise.all([
    q(sb.from('taller_rutas').select('*').order('codigo')),
    q(sb.from('taller_unidades').select('id, placa, marca, modelo, estado, no_transmite').order('placa')),
    q(sb.from('empleados').select('id, nombre, cargo, activo').order('nombre'))
  ]);
  const ix = (l) => Object.fromEntries(l.map((x) => [x.id, x]));
  return { rutas, unidades, emps, R: ix(rutas), U: ix(unidades), E: ix(emps) };
}
const nomMot = (v, E) => (v.motorista_id && E[v.motorista_id] ? E[v.motorista_id].nombre : v.motorista_txt || '');
const opsMot = (emps) => {
  const act = emps.filter((e) => e.activo);
  const mot = act.filter((e) => /motorista/i.test(e.cargo || ''));
  return (mot.length ? mot : act).map((e) => ({ v: e.id, t: e.nombre, sub: e.cargo || '' }));
};

/* ------------------------------------------------------------------ horas del día */
function Horas() {
  const [f, setF] = useState(hoyISO());
  const [nueva, setNueva] = useState(false);
  const c = useCarga(async () => {
    const cat = await catalogos();
    const viajes = await q(sb.from('taller_viajes').select('*').eq('fecha', f));
    viajes.sort((a, b) => String((cat.R[a.ruta_id] || {}).codigo || '').localeCompare(String((cat.R[b.ruta_id] || {}).codigo || '')) || a.id - b.id);
    return { ...cat, viajes };
  }, [f]);
  const gas = esGas(f);

  async function cargarRutas(d) {
    const ya = new Set(d.viajes.map((v) => v.ruta_id));
    const filas = d.rutas.filter((r) => r.activa && !ya.has(r.id)).map((r) => ({
      fecha: f, ruta_id: r.id, motorista_id: r.motorista_id, motorista_txt: r.motorista_id ? null : r.motorista_txt, unidad_id: r.unidad_id, destino: '1ª Cliente'
    }));
    if (!filas.length) { toast('Todas las rutas activas ya están en el día'); return; }
    await accion(() => q(sb.from('taller_viajes').insert(filas)), filas.length + ' rutas cargadas');
    c.recargar();
  }
  return html`<${Estado} c=${c}>${(d) => {
    const con = d.viajes.filter((v) => hm(v.salida) != null);
    const tarde = con.filter((v) => hm(v.salida) > hm(LIMITE)).length;
    const sinSenal = d.viajes.filter((v) => hm(v.salida) == null && (v.salida_nota === 'N/T' || (d.U[v.unidad_id] || {}).no_transmite)).length;
    const pend = d.viajes.length - con.length - sinSenal;
    const recs = d.viajes.map(recorrido).filter((x) => x != null);
    return html`
    <div class="filters row" style="gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px">
      <${Campo} label="Fecha"><input class="in" type="date" value=${f} onInput=${(e) => e.target.value && setF(e.target.value)} /><//>
      <${Btn} variant="ghost" onClick=${() => setF(mover(f, -1))}>◀ Día anterior<//>
      <${Btn} variant="ghost" onClick=${() => setF(hoyISO())}>Hoy<//>
      <${Btn} variant="ghost" onClick=${() => setF(mover(f, 1))}>Día siguiente ▶<//>
      ${gas && html`<${Chip} tono="gold">Día de combustible (${DIAS[dow(f)]})<//>`}
    </div>
    <div class="stats">
      <${Stat} k=${'Rutas del ' + DIAS[dow(f)]} v=${d.viajes.length} />
      <${Stat} k=${'Salieron después de ' + LIMITE} v=${tarde + ' de ' + con.length} tono=${tarde ? 'bad' : ''} />
      <${Stat} k=${'Salida mediana (meta ' + META + ')'} v=${fhm(mediana(con.map((v) => hm(v.salida))))} />
      <${Stat} k=${'Pendientes' + (sinSenal ? ' (+' + sinSenal + ' sin señal)' : '')} v=${pend} tono=${pend ? 'warn' : ''} />
      <${Stat} k="Recorrido mediano" v=${recs.length ? mediana(recs) + ' min' : '—'} />
    </div>
    <${Card} titulo="Registro de salidas" flush acciones=${html`
      <${Btn} sm variant="ghost" onClick=${() => cargarRutas(d)}>Cargar rutas del día<//>
      <${Btn} sm variant="ghost" onClick=${() => setNueva(true)}>+ Agregar ruta<//>
      <${Btn} sm disabled=${!d.viajes.length} onClick=${() => copiarTeams(d, f)}>Copiar para Teams<//>`}>
      ${!d.viajes.length ? html`<${Vacio} titulo="Sin rutas cargadas" texto="Use «Cargar rutas del día» para traer las rutas activas con su motorista y vehículo habitual." />` : html`
      <div class="scroll"><table><thead><tr><th></th><th>Ruta</th><th>Motorista</th><th>Vehículo</th><th>Salida oficina</th>${gas ? html`<th>Salida de gas</th>` : ''}
        <th>Destino</th><th>Llegada</th><th class="num">Recorrido</th><th>Observación</th></tr></thead>
        <tbody>${d.viajes.map((v) => html`<${FilaViaje} key=${v.id} v=${v} d=${d} gas=${gas} onCambio=${c.recargar} />`)}</tbody></table></div>
      <p class="small" style="padding:8px 14px;margin:0">Horas: 0745, 7:45 o 07:45 (24 horas). Sin hora: N/T si el GPS no transmite, Pndt si falta registrarla, N/D si no hay dato.</p>`}<//>
    ${nueva && html`<${NuevaFila} d=${d} f=${f} onCerrar=${() => setNueva(false)} onListo=${() => { setNueva(false); c.recargar(); }} />`}`;
  }}<//>`;
}

function FilaViaje({ v, d, gas, onCambio }) {
  const ver = (k) => (v[k] ? corta(v[k]) : v[CAMPOS[k]] || '');
  const [txt, setTxt] = useState({ salida: ver('salida'), salida_gas: ver('salida_gas'), llegada: ver('llegada') });
  const [malo, setMalo] = useState({});
  const cruz = cruzadas(v);
  async function guardar(cambios) {
    try { await accion(() => q(sb.from('taller_viajes').update(cambios).eq('id', v.id))); onCambio(); } catch (e) { /* el aviso ya salió */ }
  }
  function hora(k) {
    const h = leerHora(txt[k]);
    if (!h) { setMalo({ ...malo, [k]: true }); toast('Hora no válida: use 0745, 07:45, N/T, Pndt o N/D', 'error'); return; }
    setMalo({ ...malo, [k]: false });
    setTxt({ ...txt, [k]: h.hora || h.nota || '' });
    if ((corta(v[k]) || null) === h.hora && (v[CAMPOS[k]] || null) === h.nota) return;
    const prueba = { ...v, [k]: h.hora };
    const aviso = cruzadas(prueba);
    if (aviso) toast(aviso, 'error');
    guardar({ [k]: h.hora, [CAMPOS[k]]: h.nota });
  }
  const celda = (k) => html`<td><input class=${'in mono' + (malo[k] ? ' bad' : '')} style="width:76px" value=${txt[k]} placeholder="hh:mm"
    onInput=${(e) => setTxt({ ...txt, [k]: e.target.value })} onBlur=${() => hora(k)} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} /></td>`;
  const sinMatch = !v.motorista_id && v.motorista_txt;
  return html`<tr class=${cruz ? 'badrow' : ''} title=${cruz}>
    <td>${semaforo(v) ? html`<${Chip} tono=${semaforo(v)}>●<//>` : ''}</td>
    <td class="mono"><b>${(d.R[v.ruta_id] || {}).codigo || '—'}</b></td>
    <td style="min-width:230px"><${Combo} opciones=${opsMot(d.emps)} valor=${v.motorista_id} placeholder=${sinMatch ? v.motorista_txt : 'Motorista…'}
      onChange=${(x) => guardar({ motorista_id: x || null, motorista_txt: null })} /></td>
    <td style="min-width:140px"><${Combo} opciones=${d.unidades.filter((u) => u.estado === 'Activo' || u.id === v.unidad_id).map((u) => ({ v: u.id, t: u.placa, sub: [u.marca, u.modelo].filter(Boolean).join(' ') }))}
      valor=${v.unidad_id} placeholder="Placa…" onChange=${(x) => guardar({ unidad_id: x || null })} /></td>
    ${celda('salida')}${gas || v.salida_gas || v.gas_nota ? celda('salida_gas') : gas ? html`<td></td>` : ''}
    <td><input class="in" style="width:120px" defaultValue=${v.destino || ''} onBlur=${(e) => e.target.value !== (v.destino || '') && guardar({ destino: e.target.value.trim() || null })} /></td>
    ${celda('llegada')}
    <td class="num mono">${recorrido(v) != null ? recorrido(v) + ' min' : ''}</td>
    <td><input class="in" style="width:160px" defaultValue=${v.obs || ''} onBlur=${(e) => e.target.value !== (v.obs || '') && guardar({ obs: e.target.value.trim() || null })} /></td>
  </tr>`;
}

function NuevaFila({ d, f, onCerrar, onListo }) {
  const [ruta, setRuta] = useState('');
  const r = d.R[ruta];
  const ya = d.viajes.some((v) => String(v.ruta_id) === String(ruta));
  return html`<${Modal} kicker="Horas del día" titulo="Agregar ruta" onClose=${onCerrar}>
    <${Campo} label="Ruta" req><${Combo} opciones=${d.rutas.map((x) => ({ v: x.id, t: x.codigo, sub: [nomMot(x, d.E), (d.U[x.unidad_id] || {}).placa, x.activa ? '' : 'inactiva'].filter(Boolean).join(' · ') }))} valor=${ruta} onChange=${setRuta} /><//>
    ${ya && html`<${Banner} tipo="warn">Esa ruta ya está en el día. Se agrega otra fila (segundo viaje); cambie el vehículo si es otro.<//>`}
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} disabled=${!r} onClick=${() => accion(() => q(sb.from('taller_viajes').insert({ fecha: f, ruta_id: r.id, motorista_id: r.motorista_id, motorista_txt: r.motorista_id ? null : r.motorista_txt, unidad_id: ya ? null : r.unidad_id, destino: '1ª Cliente' })), 'Ruta agregada').then((x) => x !== undefined && onListo())}>Agregar<//></div>
  <//>`;
}

export function textoTeams(viajes, f, R, U, E) {
  const gas = esGas(f);
  return viajes.map((v) => {
    const u = U[v.unidad_id] || {};
    const sd = u.no_transmite ? 'N/T' : 'Pndt';
    const val = (k) => (v[k] ? corta(v[k]) : v[CAMPOS[k]] || sd);
    const L = [((R[v.ruta_id] || {}).codigo || '') + '» ' + nomMot(v, E) + ' - ' + (u.placa || '')];
    L.push('Salida Oficina: ' + val('salida'));
    if (v.salida_gas || v.gas_nota || gas) L.push('Salida de gas: ' + val('salida_gas'));
    const dest = v.destino || '1ª Cliente';
    L.push('Llegada ' + (dest === '1ª Cliente' ? '1ª Cliente' : 'a ' + dest) + ': ' + val('llegada'));
    return L.join('\n');
  }).join('\n\n');
}
function copiarTeams(d, f) {
  navigator.clipboard.writeText(textoTeams(d.viajes, f, d.R, d.U, d.E)).then(() => toast('Texto copiado: péguelo en Teams'), () => toast('No se pudo copiar', 'error'));
}

/* ------------------------------------------------------------------ puntualidad */
function Puntualidad() {
  const [desde, setDesde] = useState(mover(hoyISO(), -30));
  const [hasta, setHasta] = useState(hoyISO());
  const [mot, setMot] = useState('');
  const c = useCarga(async () => {
    const cat = await catalogos();
    const viajes = await todas(() => sb.from('taller_viajes').select('*').gte('fecha', desde).lte('fecha', hasta).order('fecha').order('id'));
    viajes.forEach((v) => { v._mot = nomMot(v, cat.E) || '—'; v._ruta = (cat.R[v.ruta_id] || {}).codigo || '—'; v._placa = (cat.U[v.unidad_id] || {}).placa || ''; });
    return { ...cat, viajes };
  }, [desde, hasta]);
  return html`<${Estado} c=${c}>${(d) => {
    const l = mot ? d.viajes.filter((v) => v._mot === mot) : d.viajes;
    const lim = hm(LIMITE);
    const resumen = (clave) => {
      const g = {};
      l.forEach((v) => { (g[v[clave]] = g[v[clave]] || []).push(v); });
      return Object.entries(g).map(([k, arr]) => {
        const sal = arr.map((v) => hm(v.salida)).filter((x) => x != null);
        const t = sal.filter((x) => x > lim).length;
        return { k, n: arr.length, sal: sal.length, med: mediana(sal), tarde: t, pct: sal.length ? (t / sal.length) * 100 : 0,
          rec: mediana(arr.map(recorrido).filter((x) => x != null)), sin: arr.length - sal.length };
      }).sort((a, b) => b.pct - a.pct || a.k.localeCompare(b.k));
    };
    const salTot = l.map((v) => hm(v.salida)).filter((x) => x != null);
    const tardeTot = salTot.filter((x) => x > lim).length;
    const tabla = (rows, cab) => html`<div class="scroll"><table><thead><tr><th>${cab}</th><th class="num">Viajes</th><th class="num">Salida mediana</th>
      <th class="num">Después de ${LIMITE}</th><th class="num">Recorrido mediano</th><th class="num">Sin dato</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class=${r.pct >= 50 ? 'badrow' : r.pct >= 25 ? 'warnrow' : ''}><td><b>${r.k}</b></td><td class="num">${r.n}</td>
        <td class="num mono">${fhm(r.med)}</td><td class="num mono">${r.tarde} <span class="small">(${r.pct.toFixed(0)} %)</span></td>
        <td class="num mono">${r.rec != null ? r.rec + ' min' : '—'}</td><td class="num">${r.sin || '—'}</td></tr>`)}</tbody></table></div>`;
    const excel = () => descargarExcel('Viajes_' + desde + '_' + hasta + '.xlsx', {
      Viajes: l.map((v) => ({ Fecha: v.fecha, Ruta: v._ruta, Motorista: v._mot, Vehículo: v._placa,
        'Salida oficina': corta(v.salida) || v.salida_nota || '', 'Salida de gas': corta(v.salida_gas) || v.gas_nota || '',
        Destino: v.destino || '', Llegada: corta(v.llegada) || v.llegada_nota || '', 'Minutos de recorrido': recorrido(v) ?? '',
        ['Después de ' + LIMITE]: hm(v.salida) != null && hm(v.salida) > lim ? 'Sí' : '', Observación: v.obs || '' }))
    });
    const mots = [...new Set(d.viajes.map((v) => v._mot))].sort();
    return html`
    <${Banner} tipo="info">Esta pantalla no se llena: se calcula con las horas de «Horas del día».<//>
    <div class="filters row" style="gap:10px;align-items:flex-end;flex-wrap:wrap;margin:12px 0">
      <${Campo} label="Desde"><input class="in" type="date" value=${desde} onInput=${(e) => e.target.value && setDesde(e.target.value)} /><//>
      <${Campo} label="Hasta"><input class="in" type="date" value=${hasta} onInput=${(e) => e.target.value && setHasta(e.target.value)} /><//>
      <${Campo} label="Motorista"><${Combo} opciones=${[{ v: '', t: 'Todos' }].concat(mots.map((m) => ({ v: m, t: m })))} valor=${mot} onChange=${(x) => setMot(x || '')} /><//>
      <${Btn} variant="ghost" disabled=${!l.length} onClick=${excel}>Exportar Excel<//>
    </div>
    <div class="stats">
      <${Stat} k="Viajes en el período" v=${l.length} />
      <${Stat} k=${'Salida mediana (meta ' + META + ')'} v=${fhm(mediana(salTot))} />
      <${Stat} k=${'Después de ' + LIMITE} v=${salTot.length ? ((tardeTot / salTot.length) * 100).toFixed(0) + ' % · ' + tardeTot : '—'} tono=${salTot.length && tardeTot / salTot.length > 0.25 ? 'bad' : ''} />
      <${Stat} k="Sin dato" v=${l.length - salTot.length} tono=${l.length - salTot.length ? 'warn' : ''} />
    </div>
    ${!l.length ? html`<${Vacio} titulo="Sin viajes en esas fechas" />` : html`
      <${Card} titulo="Por motorista" flush>${tabla(resumen('_mot'), 'Motorista')}<//>
      <${Card} titulo="Por ruta" flush>${tabla(resumen('_ruta'), 'Ruta')}<//>`}`;
  }}<//>`;
}

/* ------------------------------------------------------------------ rutas */
function Rutas() {
  const c = useCarga(catalogos, []);
  const [ed, setEd] = useState(null);
  return html`<${Estado} c=${c}>${(d) => html`
    <${Card} titulo="Rutas" acciones=${html`<${Btn} sm onClick=${() => setEd({ codigo: '', motorista_id: null, unidad_id: null, activa: true })}>+ Ruta<//>`} flush>
      ${!d.rutas.length ? html`<${Vacio} titulo="Sin rutas" />` : html`<div class="scroll"><table><thead><tr><th>Ruta</th><th>Motorista habitual</th><th>Vehículo habitual</th><th>Estado</th><th></th></tr></thead>
        <tbody>${d.rutas.map((r) => html`<tr><td class="mono"><b>${r.codigo}</b></td>
          <td>${nomMot(r, d.E) || '—'}${!r.motorista_id && r.motorista_txt ? html` <${Chip} tono="amber">sin ligar a empleado<//>` : ''}</td>
          <td class="mono">${(d.U[r.unidad_id] || {}).placa || '—'}</td><td>${r.activa ? html`<${Chip} tono="teal">activa<//>` : html`<${Chip}>inactiva<//>`}</td>
          <td><${Btn} sm variant="ghost" onClick=${() => setEd(r)}>Editar<//></td></tr>`)}</tbody></table></div>`}<//>
    ${ed && html`<${EditarRuta} r=${ed} d=${d} onCerrar=${() => setEd(null)} onListo=${() => { setEd(null); c.recargar(); }} />`}`}<//>`;
}
function EditarRuta({ r, d, onCerrar, onListo }) {
  const [f, setF] = useState({ codigo: r.codigo, motorista_id: r.motorista_id, unidad_id: r.unidad_id, activa: r.activa });
  const fila = () => ({ codigo: f.codigo.trim(), motorista_id: f.motorista_id || null, unidad_id: f.unidad_id || null, activa: f.activa,
    ...(f.motorista_id ? { motorista_txt: null } : {}) });
  return html`<${Modal} kicker="Rutas" titulo=${r.id ? 'Ruta ' + r.codigo : 'Nueva ruta'} onClose=${onCerrar}>
    <${Campo} label="Código de ruta" req><input class="in mono" value=${f.codigo} onInput=${(e) => setF({ ...f, codigo: e.target.value })} /><//>
    <${Campo} label="Motorista habitual" hint=${!r.motorista_id && r.motorista_txt ? 'En la hoja decía: ' + r.motorista_txt : ''}>
      <${Combo} opciones=${opsMot(d.emps)} valor=${f.motorista_id} onChange=${(x) => setF({ ...f, motorista_id: x || null })} /><//>
    <${Campo} label="Vehículo habitual"><${Combo} opciones=${d.unidades.map((u) => ({ v: u.id, t: u.placa, sub: [u.marca, u.modelo, u.estado].filter(Boolean).join(' · ') }))}
      valor=${f.unidad_id} onChange=${(x) => setF({ ...f, unidad_id: x || null })} /><//>
    <label class="row" style="gap:8px;margin-top:8px"><input type="checkbox" checked=${f.activa} onChange=${(e) => setF({ ...f, activa: e.target.checked })} /> Activa (entra al «Cargar rutas del día»)</label>
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} disabled=${!f.codigo.trim()} onClick=${() => accion(() => q(r.id ? sb.from('taller_rutas').update(fila()).eq('id', r.id) : sb.from('taller_rutas').insert(fila())), 'Ruta guardada').then((x) => x !== undefined && onListo())}>Guardar<//></div>
  <//>`;
}
