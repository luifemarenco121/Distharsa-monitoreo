// Componentes y utilidades de interfaz compartidos (htm + preact, sin build)
import { html, render, useState, useEffect, useMemo, useRef, useCallback } from './vendor/htm-preact-3.1.1.js';
import { sb, q, rpc, ZONA } from './supabase-client.js';

export { html, render, useState, useEffect, useMemo, useRef, useCallback };

// ---------------------------------------------------------------- formatos
const fmtNum = new Intl.NumberFormat('es-SV', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dinero = (v) => (v === null || v === undefined || v === '' || isNaN(v) ? '—' : '$' + fmtNum.format(Number(v)));
export const num = (v, d = 2) => (v === null || v === undefined || v === '' || isNaN(v) ? '—' : Number(v).toLocaleString('es-SV', { maximumFractionDigits: d }));
export const fecha = (v) => (!v ? '—' : new Date(String(v).length === 10 ? v + 'T12:00:00' : v)
  .toLocaleDateString('es-SV', { timeZone: ZONA, day: '2-digit', month: 'short', year: 'numeric' }));
export const hora = (v) => (!v ? '—' : new Date(v).toLocaleTimeString('es-SV', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' }));
export const fechaHora = (v) => (!v ? '—' : fecha(v) + ' ' + hora(v));
export function duracion(seg) {
  if (seg === null || seg === undefined) return '—';
  const m = Math.floor(seg / 60), s = seg % 60;
  return m + ':' + String(s).padStart(2, '0');
}
export const aNum = (v) => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));

// ---------------------------------------------------------------- avisos flotantes
let ponerToasts = null;
export function toast(texto, tipo = 'ok', ms = 4500) {
  if (!ponerToasts) return;
  const id = Math.random();
  ponerToasts((l) => l.concat([{ id, texto, tipo }]));
  setTimeout(() => ponerToasts((l) => l.filter((x) => x.id !== id)), ms);
}
export function Toasts() {
  const [l, setL] = useState([]);
  ponerToasts = setL;
  return html`<div class="toasts">${l.map((t) => html`<div key=${t.id} class=${'toast ' + t.tipo}>${t.texto}</div>`)}</div>`;
}

// ---------------------------------------------------------------- piezas
export const Pagina = ({ titulo, texto, children }) => html`
  <div class="wrap">
    <div class="page-head"><h2>${titulo}</h2>${texto && html`<p>${texto}</p>`}</div>
    ${children}
  </div>`;

// (paso 17) cliente siempre con código y tipo (PN/SD/TD). El "(1495)" al final del nombre
// es el cliente relacionado (familia o segundo código), no su código: se marca aparte.
export function partirNombre(n) {
  const m = /^(.*?)\s*\((\d{2,6})\)\s*$/.exec(n || '');
  return m ? { nombre: m[1], rel: m[2] } : { nombre: n || '', rel: null };
}
export const CliCod = ({ codigo, cat }) => html`<span class="cli-cod"><span class="mono">${codigo}</span>${cat ? html`<span class=${'cli-cat cat-' + cat}>${cat}</span>` : ''}</span>`;
const Rel = ({ rel }) => rel ? html`<span class="cli-rel" title="Cliente relacionado (familia o segundo código)">relacionado ${rel}</span>` : '';
/* código + tipo + nombre (para listas y tablas) */
export const ClienteTxt = ({ codigo, nombre, cat }) => {
  const p = partirNombre(nombre);
  return html`<span class="cli-line"><${CliCod} codigo=${codigo} cat=${cat} /> <span class="cli-nom">${p.nombre}</span> <${Rel} rel=${p.rel} /></span>`;
};
/* título de página o de ventana: nombre limpio + relacionado */
export const TituloCli = ({ nombre }) => {
  const p = partirNombre(nombre);
  return html`${p.nombre} <${Rel} rel=${p.rel} />`;
};
/* cuadro CLIENTE grande, va primero en la fila de saldo, límite, última compra */
export const FichaCliente = ({ codigo, cat, ruta, nombre }) => {
  const p = partirNombre(nombre);
  return html`<div class="stat stat-cli"><div class="k">Cliente</div>
    <div class="v"><span class="mono">${codigo}</span>${cat ? html`<span class=${'cli-cat grande cat-' + cat}>${cat}</span>` : ''}</div>
    <div class="cli-ruta">Ruta <b class="mono">${ruta || '—'}</b>${p.rel ? html` · relacionado <b class="mono">${p.rel}</b>` : ''}</div></div>`;
};

export const Card = ({ eyebrow, titulo, acciones, flush, children }) => html`
  <section class="card">
    ${(titulo || eyebrow || acciones) && html`<header>
      <div>${eyebrow && html`<div class="eyebrow">${eyebrow}</div>`}${titulo && html`<h3>${titulo}</h3>`}</div>
      ${acciones && html`<div class="row">${acciones}</div>`}
    </header>`}
    <div class=${flush ? 'body flush' : 'body'}>${children}</div>
  </section>`;

export const Btn = ({ variant = 'primary', sm, children, ...p }) =>
  html`<button type="button" class=${'btn ' + variant + (sm ? ' sm' : '')} ...${p}>${children}</button>`;

export const Campo = ({ label, req, hint, warn, cls, children }) => html`
  <div class=${cls || ''}>
    ${label && html`<label class="lbl">${label}${req && html` <span class="req">*</span>`}</label>`}
    ${children}
    ${hint && html`<div class=${'hint' + (warn ? ' warn' : '')}>${hint}</div>`}
  </div>`;

export const Chip = ({ tono = '', children }) => html`<span class=${'chip ' + tono}>${children}</span>`;

export const Banner = ({ tipo = 'ok', children, onClose }) => html`
  <div class=${'banner ' + tipo}><div>${children}</div>${onClose && html`<button class="x" onClick=${onClose}>×</button>`}</div>`;

export const Vacio = ({ titulo = 'Nada por aquí', texto }) => html`
  <div class="empty"><div class="t">${titulo}</div>${texto && html`<div>${texto}</div>`}</div>`;

export const Stat = ({ k, v, tono }) => html`<div class="stat"><div class="k">${k}</div><div class=${'v ' + (tono || '')}>${v}</div></div>`;

export const Tabs = ({ opciones, valor, onChange }) => html`
  <div class="tabs-in">${opciones.filter(Boolean).map((o) => html`
    <button class=${valor === o.id ? 'on' : ''} onClick=${() => onChange(o.id)}>
      ${o.label}${o.badge ? html`<span class="badge">${o.badge}</span>` : ''}
    </button>`)}</div>`;

export const Seg = ({ opciones, valor, onChange, mal, mini }) => html`
  <div class=${'seg' + (mal ? ' bad' : '') + (mini ? ' mini' : '')}>${opciones.map((o) => {
    const v = typeof o === 'string' ? o : o.v, l = typeof o === 'string' ? o : o.l;
    return html`<button type="button" class=${valor === v ? 'on' : ''} onClick=${() => onChange(valor === v ? '' : v)}>${l}</button>`;
  })}</div>`;

export const Modal = ({ kicker, titulo, onClose, children, ancho }) => html`
  <div class="overlay" onClick=${(e) => { if (e.target === e.currentTarget) onClose && onClose(); }}>
    <div class="modal" style=${ancho ? 'max-width:' + ancho + 'px' : ''}>
      <header><div>${kicker && html`<div class="kicker">${kicker}</div>`}<h3>${titulo}</h3></div>
        ${onClose && html`<button class="close" onClick=${onClose}>×</button>`}</header>
      <div class="body">${children}</div>
    </div>
  </div>`;

/* Reemplaza window.prompt: pide un texto (motivo) en un modal */
export function ModalTexto({ titulo, etiqueta, obligatorio = true, valorInicial = '', boton = 'Aceptar', variante = 'primary', onAceptar, onCancelar }) {
  const [t, setT] = useState(valorInicial);
  const [ocupado, setOcupado] = useState(false);
  const ok = !obligatorio || t.trim().length >= 3;
  return html`<${Modal} titulo=${titulo} onClose=${onCancelar} ancho="520">
    <${Campo} label=${etiqueta} req=${obligatorio}>
      <textarea class="in" rows="4" value=${t} onInput=${(e) => setT(e.target.value)} autofocus></textarea>
    <//>
    <div class="row end" style="margin-top:14px">
      <${Btn} variant="ghost" onClick=${onCancelar}>Cancelar<//>
      <${Btn} variant=${variante} disabled=${!ok || ocupado} onClick=${async () => { setOcupado(true); try { await onAceptar(t.trim()); } finally { setOcupado(false); } }}>${boton}<//>
    </div>
  <//>`;
}

/* Carga de datos con estado */
export function useCarga(fn, deps = []) {
  const [estado, setEstado] = useState({ datos: null, error: null, cargando: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    setEstado((e) => ({ ...e, cargando: true }));
    fn().then((datos) => vivo && setEstado({ datos, error: null, cargando: false }))
      .catch((error) => vivo && setEstado({ datos: null, error, cargando: false }));
    return () => { vivo = false; };
  }, deps.concat([n]));
  return { ...estado, recargar: () => setN((x) => x + 1) };
}

export const Estado = ({ c, children }) => {
  if (c.error) return html`<${Banner} tipo="error">${c.error.message}<//>`;
  if (c.cargando && !c.datos) return html`<div class="empty">Cargando…</div>`;
  return children(c.datos);
};

/* Ejecuta una acción con aviso de éxito/error */
export async function accion(fn, exito) {
  try {
    const r = await fn();
    if (exito) toast(exito);
    return r;
  } catch (e) {
    toast(e.message || String(e), 'error', 7000);
    throw e;
  }
}

// ---------------------------------------------------------------- buscador de clientes
/* Busca por código o nombre. Por defecto solo activos de categorías activas. */
export function BuscadorCliente({ onElegir, inactivos = false, placeholder = 'Buscar cliente: escriba código o nombre', rutasPropias }) {
  const [t, setT] = useState('');
  const [res, setRes] = useState([]);
  const [hi, setHi] = useState(0);
  const [abierto, setAbierto] = useState(false);
  const temp = useRef(null);
  useEffect(() => {
    clearTimeout(temp.current);
    const txt = t.trim();
    if (txt.length < 1) { setRes([]); return; }
    temp.current = setTimeout(async () => {
      const limpio = txt.replace(/[,()*%]/g, ' ').trim();
      let cons = sb.from('clientes').select('codigo, nombre, categoria, ruta, saldo_sistema, ultima_compra, activo, lista_precio, limite_credito')
        .or(`codigo.ilike.*${limpio}*,nombre.ilike.*${limpio}*`).order('nombre').limit(15);
      cons = inactivos ? cons.eq('activo', false) : cons.eq('activo', true).in('categoria', ['PN', 'TD', 'SD']);
      try { setRes(await q(cons)); setHi(0); setAbierto(true); } catch (e) { toast(e.message, 'error'); }
    }, 220);
  }, [t]);
  const fuera = (c) => rutasPropias && rutasPropias.length && !rutasPropias.includes(c.ruta);
  function elegir(c) { setAbierto(false); setT(''); onElegir(c); }
  return html`<div class="suggest-wrap">
    <input class="in" placeholder=${placeholder} value=${t} onInput=${(e) => setT(e.target.value)}
      onFocus=${() => setAbierto(true)} onBlur=${() => setTimeout(() => setAbierto(false), 180)}
      onKeyDown=${(e) => {
        if (e.key === 'ArrowDown') { setHi((h) => Math.min(h + 1, res.length - 1)); e.preventDefault(); }
        if (e.key === 'ArrowUp') { setHi((h) => Math.max(h - 1, 0)); e.preventDefault(); }
        if (e.key === 'Enter' && res[hi]) { elegir(res[hi]); e.preventDefault(); }
      }} />
    ${abierto && res.length > 0 && html`<div class="suggest">${res.map((c, i) => html`
      <button class=${i === hi ? 'hi' : ''} onMouseDown=${(e) => { e.preventDefault(); elegir(c); }}>
        <div class="n">${c.nombre}</div>
        <div class="c"><span>Código ${c.codigo}</span><span>${c.categoria}</span><span>Ruta ${c.ruta || '—'}</span>${fuera(c) ? html`<span class="fuera">FUERA DE CARTERA</span>` : ''}</div>
        <div class="m">Saldo ${dinero(c.saldo_sistema)} · última compra ${c.ultima_compra || '—'}</div>
      </button>`)}</div>`}
    ${abierto && t.trim().length >= 1 && res.length === 0 && html`<div class="hint">Sin resultados${inactivos ? ' entre clientes de baja' : ' entre clientes activos PN/TD/SD'}.</div>`}
  </div>`;
}

/* Combo: lista desplegable en la que se puede escribir. Filtra mientras se escribe
   (sin importar mayúsculas ni tildes, por texto, código o detalle). Reemplaza a <select>.
   opciones: [{ v, t, sub?, g? }]  (g = grupo, se muestra como título). */
const _sinT = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function Combo({ opciones, valor, onChange, placeholder = 'Escriba para buscar…', bad, amb, disabled, cls = '', label }) {
  const [t, setT] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [hi, setHi] = useState(0);
  const elegido = opciones.find((o) => String(o.v) === String(valor ?? ''));
  const k = _sinT(t.trim());
  const res = k ? opciones.filter((o) => _sinT(o.t + ' ' + o.v + ' ' + (o.sub || '') + ' ' + (o.g || '')).includes(k)) : opciones;
  function elegir(o) { setAbierto(false); setT(''); onChange(o.v); }
  let grupo = null;
  return html`<div class=${'suggest-wrap combo ' + cls}>
    <input class=${'in' + (bad ? ' bad' : amb ? ' amb' : '') + (elegido && elegido.v !== '' ? ' con-valor' : '')} disabled=${disabled} aria-label=${label}
      placeholder=${elegido && elegido.v !== '' ? elegido.t : placeholder} value=${abierto ? t : (elegido && elegido.v !== '' ? elegido.t : '')}
      onInput=${(e) => { setT(e.target.value); setAbierto(true); setHi(0); }}
      onFocus=${(e) => { setT(''); setAbierto(true); setHi(0); }}
      onClick=${() => setAbierto(true)}
      onBlur=${() => setTimeout(() => { setAbierto(false); setT(''); }, 180)}
      onKeyDown=${(e) => {
        if (e.key === 'ArrowDown') { setAbierto(true); setHi((h) => Math.min(h + 1, res.length - 1)); e.preventDefault(); }
        if (e.key === 'ArrowUp') { setHi((h) => Math.max(h - 1, 0)); e.preventDefault(); }
        if (e.key === 'Enter' && abierto && res[hi]) { elegir(res[hi]); e.preventDefault(); }
        if (e.key === 'Escape') { setAbierto(false); setT(''); e.target.blur(); }
      }} />
    <span class="combo-flecha">▾</span>
    ${abierto && !disabled && html`<div class="suggest">${res.length ? res.map((o, i) => {
        const tit = o.g && o.g !== grupo ? (grupo = o.g, html`<div class="combo-grupo">${o.g}</div>`) : null;
        return html`${tit}<button type="button" class=${(i === hi ? 'hi ' : '') + (String(o.v) === String(valor ?? '') ? 'sel' : '')}
          onMouseDown=${(e) => { e.preventDefault(); elegir(o); }}><div class="n">${o.t}</div>${o.sub && html`<div class="m">${o.sub}</div>`}</button>`;
      }) : html`<div class="hint" style="padding:10px 13px;margin:0">Nada coincide con "${t}".</div>`}</div>`}
  </div>`;
}

/* Selector de producto Distharsa (código + nombre), con búsqueda */
export function SelProducto({ valor, onChange, productos, amb, vacio = '— producto —' }) {
  const ops = productos.map((p) => ({ v: p.codigo, t: p.codigo + ' · ' + p.nombre }));
  return html`<${Combo} opciones=${ops} valor=${valor || ''} amb=${amb} placeholder="Escriba código o nombre del producto"
    onChange=${(v) => onChange(v || null)} label="Producto" />`;
}

export const UNIDADES = ['quintales', 'sacos', 'arrobas', 'cajas', 'fardos', 'unidades', 'libras'];
export const FRECUENCIAS = ['diario', 'semanal', 'quincenal', 'mensual', 'ocasional', 'dia_especifico'];
export const FRECUENCIAS_COMPRA = ['diario', 'semanal', 'quincenal', 'mensual', 'ocasional'];
export const ETIQUETA_FREC = { diario: 'Diario', semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual', ocasional: 'Ocasional', dia_especifico: 'Día específico' };

/* Descarga un libro de Excel con varias hojas: { 'Hoja': [filas] } */
export function descargarExcel(nombre, hojas) {
  const XLSX = window.XLSX;
  if (!XLSX) throw new Error('No cargó la librería de Excel (SheetJS). Revise su conexión.');
  const wb = XLSX.utils.book_new();
  Object.entries(hojas).forEach(([h, filas]) => {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas.length ? filas : [{ '(sin datos)': '' }]), h.slice(0, 31));
  });
  // dentro de una página publicada en claude.ai la descarga pasa por la capacidad "downloads"
  if (window.claude && window.claude.use) {
    return window.claude.use('downloads').then(async (dl) => {
      if (!dl) { XLSX.writeFile(wb, nombre); return; }
      const datos = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      await dl.save({ filename: nombre, data: new Blob([datos], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) });
    });
  }
  XLSX.writeFile(wb, nombre);
}

/* Lee un Excel/CSV a filas (objetos) usando la primera hoja */
export async function leerExcel(file) {
  const XLSX = window.XLSX;
  if (!XLSX) throw new Error('No cargó la librería de Excel (SheetJS). Revise su conexión.');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const hoja = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(hoja, { defval: '', raw: true });
}

/* Lector propio de DBF (dBASE III / FoxPro) para CLIENTE.DBF del sistema
   administrativo. No depende de SheetJS. Texto en página de códigos 850
   (DOS Latin-1, la del sistema). Fechas D → 'YYYY-MM-DD'. Omite registros
   marcados como borrados (*). Devuelve { filas, campos, borrados }. */
const CP850 = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ";
function texto850(bytes, ini, fin) {
  let s = '';
  // Bytes de control (NUL de relleno, etc.) se vuelven espacio: Postgres no acepta \u0000 en texto.
  for (let i = ini; i < fin; i++) { const b = bytes[i]; s += b < 32 || b === 127 ? ' ' : b < 128 ? String.fromCharCode(b) : CP850[b - 128]; }
  return s;
}
export async function leerDBF(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  const ver = buf[0] & 0x07;
  if (buf.length < 64 || (ver !== 3 && buf[0] !== 0x30 && buf[0] !== 0xF5)) throw new Error('El archivo no parece un DBF válido.');
  const n = dv.getUint32(4, true), largoCab = dv.getUint16(8, true), largoReg = dv.getUint16(10, true);
  const campos = [];
  for (let o = 32; o < largoCab - 1 && buf[o] !== 0x0D; o += 32) {
    let fin = o; while (fin < o + 11 && buf[fin] !== 0) fin++;
    campos.push({ nombre: texto850(buf, o, fin).trim().toUpperCase(), tipo: String.fromCharCode(buf[o + 11]), largo: buf[o + 16], dec: buf[o + 17] });
  }
  if (!campos.length) throw new Error('El DBF no tiene campos.');
  const filas = []; let borrados = 0;
  for (let i = 0; i < n; i++) {
    const ini = largoCab + i * largoReg;
    if (ini + largoReg > buf.length) break;                 // archivo truncado: se lee lo que hay
    if (buf[ini] === 0x2A) { borrados++; continue; }         // '*' = registro borrado
    const fila = {}; let p = ini + 1;
    for (const c of campos) {
      let v = texto850(buf, p, p + c.largo).replace(/\s+/g, ' ').trim();
      if (c.tipo === 'D') v = /^\d{8}$/.test(v) ? v.slice(0, 4) + '-' + v.slice(4, 6) + '-' + v.slice(6, 8) : '';
      else if (c.tipo === 'L') v = /^[TtYy]$/.test(v) ? 'true' : /^[FfNn]$/.test(v) ? 'false' : '';
      fila[c.nombre] = v;
      p += c.largo;
    }
    filas.push(fila);
  }
  return { filas, campos: campos.map((c) => c.nombre), borrados };
}

/* Campo numérico que deja escribir "18." y seguir (guarda el texto tal como se teclea;
   hacia afuera entrega el número). Acepta coma o punto decimal. */
export function NumIn({ valor: v0, onNum, cls = 'in mono', ...p }) {
  const valor = v0 === '' || v0 === undefined ? null : v0;
  const [t, setT] = useState(valor == null ? '' : String(valor));
  useEffect(() => {
    const actual = aNum(t.replace(',', '.'));
    if (valor !== actual && !(valor == null && actual == null)) setT(valor == null ? '' : String(valor));
  }, [valor]);
  return html`<input class=${cls} type="text" inputmode="decimal" autocomplete="off" value=${t} ...${p}
    onInput=${(e) => { const v = e.target.value.replace(/[^0-9.,-]/g, ''); if (v !== e.target.value) e.target.value = v; setT(v); onNum(aNum(v.replace(',', '.'))); }} />`;
}

/* Buscador sobre una lista ya cargada (p. ej. empleados): filtra mientras se escribe,
   sin importar mayúsculas ni tildes, por nombre o por el texto extra (código, área). */
const sinTildes = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function BuscadorLista({ items, valor, onElegir, nombre = (x) => x.nombre, extra = () => '', placeholder = 'Buscar…' }) {
  const [t, setT] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [hi, setHi] = useState(0);
  const elegido = items.find((x) => String(x.id) === String(valor));
  const k = sinTildes(t.trim());
  const res = k ? items.filter((x) => sinTildes(nombre(x) + ' ' + extra(x)).includes(k)).slice(0, 30) : items.slice(0, 30);
  function elegir(x) { setAbierto(false); setT(''); onElegir(x); }
  return html`<div class="suggest-wrap">
    <input class="in" placeholder=${elegido ? nombre(elegido) : placeholder} value=${t}
      onInput=${(e) => { setT(e.target.value); setAbierto(true); setHi(0); }}
      onFocus=${() => setAbierto(true)} onBlur=${() => setTimeout(() => setAbierto(false), 180)}
      onKeyDown=${(e) => {
        if (e.key === 'ArrowDown') { setHi((h) => Math.min(h + 1, res.length - 1)); e.preventDefault(); }
        if (e.key === 'ArrowUp') { setHi((h) => Math.max(h - 1, 0)); e.preventDefault(); }
        if (e.key === 'Enter' && res[hi]) { elegir(res[hi]); e.preventDefault(); }
      }} />
    ${elegido && !abierto && html`<div class="hint" style="margin-top:4px">Elegido: <b>${nombre(elegido)}</b>${extra(elegido) ? ' · ' + extra(elegido) : ''}</div>`}
    ${abierto && res.length > 0 && html`<div class="suggest">${res.map((x, i) => html`
      <button class=${i === hi ? 'hi' : ''} onMouseDown=${(e) => { e.preventDefault(); elegir(x); }}>
        <div class="n">${nombre(x)}</div>${extra(x) && html`<div class="m">${extra(x)}</div>`}
      </button>`)}</div>`}
    ${abierto && k && res.length === 0 && html`<div class="hint">Nadie coincide con "${t}".</div>`}
  </div>`;
}

/* Hora sin teclear AM/PM: hora y minutos en listas, AM/PM con botones.
   Hacia afuera entrega "HH:MM" en 24 h (lo que guarda la base). */
export function HoraIn({ valor, onHora, bad }) {
  const [h0, m0] = (valor || '').split(':');
  const h24 = h0 === undefined || h0 === '' ? null : Number(h0);
  const [pm, setPm] = useState(h24 != null ? h24 >= 12 : false);
  const h12 = h24 == null ? '' : String(((h24 + 11) % 12) + 1);
  const min = m0 == null ? '' : m0;
  function emitir(h, m, esPm) {
    if (h === '' ) { onHora(''); return; }
    const hh = (Number(h) % 12) + (esPm ? 12 : 0);
    onHora(String(hh).padStart(2, '0') + ':' + (m === '' ? '00' : m));
  }
  const horas = Array.from({ length: 12 }, (_, i) => String(i + 1));
  const minutos = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
  return html`<div class=${'hora-in' + (bad ? ' bad' : '')}>
    <select class="in mono" value=${h12} onChange=${(e) => emitir(e.target.value, min, pm)} aria-label="Hora">
      <option value="">--</option>${horas.map((x) => html`<option value=${x}>${x}</option>`)}</select>
    <span class="mono">:</span>
    <select class="in mono" value=${min} onChange=${(e) => emitir(h12, e.target.value, pm)} aria-label="Minutos">
      <option value="">--</option>${minutos.map((x) => html`<option value=${x}>${x}</option>`)}</select>
    <div class="ampm">${[['AM', false], ['PM', true]].map(([t, v]) => html`<button type="button" class=${'btn sm ' + (pm === v ? 'primary' : 'ghost')}
      onClick=${() => { setPm(v); if (h12 !== '') emitir(h12, min, v); }}>${t}</button>`)}</div>
  </div>`;
}

/* "Cada cuánto compra": diario/semanal/… u "Otro" con texto libre ("cada 3 días").
   Se guarda como 'semanal' o como 'otro:cada 3 días'. */
export function etiquetaFrec(f) {
  if (!f) return '';
  const [b, ...r] = String(f).split(':'); const resto = r.join(':').trim();
  if (b === 'otro') return resto || 'Otro';
  if (b === 'dia_especifico') return 'Día específico' + (resto ? ': ' + resto : '');
  return ETIQUETA_FREC[b] || f;
}
export const frecOk = (f) => !!f && (!String(f).startsWith('otro') || String(f).slice(5).trim().length > 0);
const OPS_FRECUENCIA = FRECUENCIAS_COMPRA.map((f) => ({ v: f, t: ETIQUETA_FREC[f] })).concat([{ v: 'otro', t: 'Otro (escribir)' }]);
export function FrecIn({ valor, onChange, amb, label = 'Cada cuánto' }) {
  const v = valor || '';
  const esOtro = v.startsWith('otro') || v.startsWith('dia_especifico');
  if (!esOtro) return html`<${Combo} opciones=${OPS_FRECUENCIA} valor=${v} amb=${amb} placeholder="Frecuencia" label=${label}
    onChange=${(x) => onChange(x === 'otro' ? 'otro:' : x)} />`;
  const texto = v.startsWith('otro') ? v.slice(5) : etiquetaFrec(v);
  return html`<div class="combo frec-otro">
    <input class=${'in' + (amb && !texto.trim() ? ' amb' : '')} placeholder="Escriba: cada 3 días…" value=${texto} autoFocus=${!texto}
      onInput=${(e) => onChange('otro:' + e.target.value)} aria-label=${label + ' (otro)'} />
    <button type="button" class="frec-lista" title="Volver a la lista" onClick=${() => onChange('')}>▾</button>
  </div>`;
}

// ---------------------------------------------------------------- notificaciones (paso 7)
/* Campana abajo a la derecha, en todos los módulos. Las notificaciones las crea el
   servidor (triggers z_notif_*); aquí solo se leen y se marcan como leídas.
   Se consultan cada 15 s, al cambiar de pantalla y al volver a la pestaña (sin tiempo real: más simple y gratis). */
const tiempoRel = (v) => {
  const s = Math.max(0, (Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return 'hace un momento';
  if (s < 3600) return 'hace ' + Math.floor(s / 60) + ' min';
  if (s < 86400) return 'hace ' + Math.floor(s / 3600) + ' h';
  return fechaHora(v);
};
const TITULO_BASE = document.title.replace(/^\(\d+\+?\)\s*/, '');
function tituloPestana(n) { document.title = (n ? '(' + (n > 99 ? '99+' : n) + ') ' : '') + TITULO_BASE; }
export function Notificaciones({ uid }) {
  const [lista, setLista] = useState([]);
  const [abierto, setAbierto] = useState(false);
  const [soloNuevas, setSoloNuevas] = useState(true);
  const previas = useRef(null);
  async function cargar() {
    try {
      const l = await q(sb.from('notificaciones').select('id, tipo, titulo, texto, ruta, leida, creada')
        .eq('usuario_id', uid).order('creada', { ascending: false }).limit(40));
      const ids = new Set(l.filter((x) => !x.leida).map((x) => x.id));
      if (previas.current) {
        const nuevas = l.filter((x) => !x.leida && !previas.current.has(x.id));
        if (nuevas.length === 1) toast('🔔 ' + nuevas[0].titulo, 'warn');
        else if (nuevas.length > 1) toast('🔔 Tiene ' + nuevas.length + ' notificaciones nuevas', 'warn');
        avisoWindows(nuevas);
      }
      previas.current = ids;
      setLista(l);
      tituloPestana(ids.size);
    } catch (e) { /* sin conexión: se reintenta en el próximo ciclo */ }
  }
  useEffect(() => {
    previas.current = null;
    cargar();
    const t = setInterval(cargar, 15000);                     // (paso 8) cada 15 s
    const f = () => setTimeout(cargar, 800);
    const v = () => { if (document.visibilityState === 'visible') cargar(); };   // al volver a la pestaña
    window.addEventListener('hashchange', f);
    document.addEventListener('visibilitychange', v);
    window.addEventListener('focus', v);
    return () => { clearInterval(t); window.removeEventListener('hashchange', f); document.removeEventListener('visibilitychange', v); window.removeEventListener('focus', v); };
  }, [uid]);
  const sinLeer = lista.filter((x) => !x.leida);
  const vistas = soloNuevas ? sinLeer : lista;
  // (paso 17) aviso de Windows (abajo a la derecha) cuando la pestaña está minimizada o detrás de otra ventana
  const [permiso, setPermiso] = useState(typeof Notification === 'undefined' ? 'no' : Notification.permission);
  const [ocultarPedir, setOcultarPedir] = useState(() => localStorage.getItem('avisos_win_no') === '1');
  function avisoWindows(nuevas) {
    if (!nuevas.length || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (document.visibilityState === 'visible' && document.hasFocus()) return;     // la está viendo: basta el aviso de adentro
    const lote = nuevas.length > 3 ? [{ id: 'varias', titulo: 'Tiene ' + nuevas.length + ' notificaciones nuevas', texto: nuevas.map((n) => n.titulo).slice(0, 4).join(' · ') }] : nuevas;
    lote.forEach((n) => {
      try {
        const w = new Notification(n.titulo, { body: n.texto || '', tag: 'distharsa-' + n.id, requireInteraction: n.tipo === 'saldo_robo' });
        w.onclick = () => { window.focus(); w.close(); if (n.ruta) abrir(n); else setAbierto(true); };
      } catch (e) { /* algunos navegadores no dejan crearla aquí */ }
    });
  }
  async function pedirPermiso() {
    try { setPermiso(await Notification.requestPermission()); } catch (e) { /* navegador viejo */ }
  }
  function noPedir() { localStorage.setItem('avisos_win_no', '1'); setOcultarPedir(true); }
  async function abrir(n) {
    if (!n.leida) {
      setLista((l) => l.map((x) => (x.id === n.id ? { ...x, leida: true } : x)));
      try { await q(sb.from('notificaciones').update({ leida: true }).eq('id', n.id).select('id')); } catch (e) { /* se verá en el próximo ciclo */ }
    }
    if (n.ruta) { setAbierto(false); location.hash = '#/' + n.ruta; }
  }
  async function todas() {
    setLista((l) => l.map((x) => ({ ...x, leida: true })));
    await accion(() => q(sb.from('notificaciones').update({ leida: true }).eq('usuario_id', uid).eq('leida', false).select('id')));
  }
  return html`<div class="notif">
    ${permiso === 'default' && !ocultarPedir && !abierto && html`<div class="notif-pedir">
      <span>¿Avisos en Windows cuando la página esté minimizada?</span>
      <button class="btn sm primary" onClick=${pedirPermiso}>Activar</button><button class="linkbtn" onClick=${noPedir}>Ahora no</button></div>`}
    ${abierto && html`<div class="notif-panel" role="dialog" aria-label="Notificaciones">
      ${permiso === 'default' && html`<div class="notif-win">Avisos de Windows apagados. <button class="linkbtn" onClick=${pedirPermiso}>Activar</button></div>`}
      ${permiso === 'denied' && html`<div class="notif-win">Los avisos de Windows están bloqueados en este navegador: clic en el candado junto a la dirección → Notificaciones → Permitir, y recargue.</div>`}
      <header><b>Notificaciones</b>
        <div class="row" style="gap:6px">
          <${Seg} mini opciones=${[{ v: 'n', l: 'Sin leer' }, { v: 't', l: 'Todas' }]} valor=${soloNuevas ? 'n' : 't'} onChange=${(v) => setSoloNuevas(v !== 't')} />
          <button class="close" title="Cerrar" onClick=${() => setAbierto(false)}>×</button></div></header>
      <div class="notif-lista">
        ${!vistas.length ? html`<div class="empty" style="padding:26px 14px">${soloNuevas ? 'No tiene notificaciones pendientes.' : 'Sin notificaciones.'}</div>`
          : vistas.map((n) => html`<button key=${n.id} class=${'notif-item ' + (n.leida ? 'leida ' : '') + (/rechaz|devuelta|robo/.test(n.tipo) ? 'mala' : /aprob|confirm/.test(n.tipo) ? 'buena' : '')} onClick=${() => abrir(n)}>
            <div class="t">${n.titulo}</div>${n.texto && html`<div class="x">${n.texto}</div>`}<div class="w">${tiempoRel(n.creada)}</div></button>`)}
      </div>
      ${sinLeer.length > 0 && html`<footer><button onClick=${todas}>Marcar todas como leídas</button></footer>`}
    </div>`}
    <button class=${'notif-btn' + (sinLeer.length ? ' hay' : '')} title="Notificaciones" aria-label=${'Notificaciones: ' + sinLeer.length + ' sin leer'} onClick=${() => { setAbierto(!abierto); if (!abierto) cargar(); }}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
      ${sinLeer.length > 0 && html`<span class="notif-n">${sinLeer.length > 99 ? '99+' : sinLeer.length}</span>`}
    </button>
  </div>`;
}

// ---------------------------------------------------------------- eliminar (paso 8)
/* Elimina una llamada, solicitud, baja o reporte vía RPC eliminar_registro: sale de
   todas las pantallas y queda una copia (con quién, cuándo y el motivo) que solo ven
   Supervisora y Gerencia en "Eliminados". En una llamada con el cliente equivocado
   se ofrece cambiar el código en vez de borrarla. */
export const esSupervision = (ctx) => ctx && ctx.yo && ['supervisora', 'gerencia'].includes(ctx.yo.rol);
const MOTIVOS_ELIMINAR = [{ v: 'error', l: 'La hice por error' }, { v: 'repetida', l: 'Está repetida' }, { v: 'otro', l: 'Otro motivo' }];
export function ModalEliminar({ tipo, id, que, cambiarCliente, onListo, onCancelar }) {
  const [motivo, setMotivo] = useState('');
  const [cli, setCli] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const opciones = (cambiarCliente ? [{ v: 'cliente', l: 'Me equivoqué de cliente' }] : []).concat(MOTIVOS_ELIMINAR);
  async function eliminar() {
    setOcupado(true);
    const m = opciones.find((o) => o.v === motivo);
    try { await accion(() => rpc('eliminar_registro', { p_tipo: tipo, p_id: String(id), p_motivo: m ? m.l : null }), 'Eliminado'); onListo('eliminado'); }
    catch (e) { setOcupado(false); }
  }
  async function cambiar() {
    setOcupado(true);
    try { await accion(() => rpc('cambiar_cliente_llamada', { p_llamada: id, p_cliente: cli.codigo }), 'Cliente cambiado a ' + cli.codigo + ' · ' + cli.nombre); onListo('cambiado'); }
    catch (e) { setOcupado(false); }
  }
  return html`<${Modal} kicker="ELIMINAR" titulo=${'Eliminar ' + que} onClose=${onCancelar} ancho="600">
    <label class="lbl">¿Por qué la elimina? <span class="req">*</span></label>
    <${Seg} opciones=${opciones} valor=${motivo} mal=${!motivo} onChange=${(v) => { setMotivo(v); setCli(null); }} />
    ${motivo === 'cliente' && html`<div class="block">
      <div class="hint" style="margin-top:0">No hace falta borrarla: elija el cliente correcto y se le cambia solo el código. Se actualizan los datos del cliente (saldo, ruta) en la llamada y en sus solicitudes.</div>
      <div style="margin-top:10px"><${BuscadorCliente} onElegir=${setCli} placeholder="Cliente correcto: escriba código o nombre" /></div>
      ${cli && html`<div class="banner ok" style="margin-top:10px"><div>Cliente correcto: <b>${cli.codigo} · ${cli.nombre}</b></div></div>`}
      <div class="row end" style="margin-top:14px">
        <${Btn} variant="ghost" onClick=${onCancelar}>Cancelar<//>
        <${Btn} disabled=${!cli || ocupado} onClick=${cambiar}>Cambiar el cliente<//>
      </div></div>`}
    ${motivo && motivo !== 'cliente' && html`<div class="block">
      <div class="banner warn"><div>Desaparece de todas las pantallas${tipo === 'llamada' ? ', junto con las solicitudes que salieron de ella' : ''}. No se puede deshacer. La supervisora ve en "Eliminados" quién lo borró y por qué.</div></div>
      <div class="row end" style="margin-top:14px">
        <${Btn} variant="ghost" onClick=${onCancelar}>Cancelar<//>
        <${Btn} variant="danger" disabled=${ocupado} onClick=${eliminar}>Eliminar<//>
      </div></div>`}
  <//>`;
}
export function BotonEliminar({ tipo, id, que, cambiarCliente, onListo, label = 'Eliminar' }) {
  const [abrir, setAbrir] = useState(false);
  return html`<${Btn} sm variant="ghost" onClick=${() => setAbrir(true)}>${label}<//>
    ${abrir && html`<${ModalEliminar} tipo=${tipo} id=${id} que=${que} cambiarCliente=${cambiarCliente}
      onCancelar=${() => setAbrir(false)} onListo=${(r) => { setAbrir(false); onListo && onListo(r); }} />`}`;
}
