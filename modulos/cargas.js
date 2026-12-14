// Módulo CARGAR DATOS: CLIENTE.DBF diario (solo Supervisora o Gerencia) y
// tabla de precios de referencia. El DBF se lee en el navegador con un
// lector propio (página de códigos 850); Excel/CSV con SheetJS. El servidor
// hace upsert por código: el dato del día reemplaza al anterior y ningún
// cliente se borra.
import { html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Seg, Estado, useCarga, accion, leerExcel, leerDBF, num, fechaHora, dinero } from '../ui.js';
import { sb, q, rpc } from '../supabase-client.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

/* Encabezados posibles por columna (los mismos alias de la 4.3; el primero es la columna real de Distharsa) */
const CAMPOS = {
  codigo: ['codclt', 'codigo', 'cod', 'codcliente', 'codigocliente', 'clave', 'newcod', 'id'],
  nombre: ['nombre', 'cliente', 'nombrecliente', 'razonsocial', 'nombredelcliente'],
  categoria: ['tipoclt', 'categoria', 'clasfis', 'cat', 'segmento', 'tipocliente', 'tipo'],
  ruta: ['vendedor', 'ruta', 'rutaventa', 'territorio'],
  telefonos: ['telef1', 'telefonos', 'telefono', 'tel', 'celular', 'contacto', 'numero'],
  telefono2: ['telef2', 'telefono2', 'tel2', 'celular2', 'telefonos2'],
  saldo_sistema: ['salfn', 'saldosistema', 'saldo', 'saldoactual', 'saldopendiente'],
  consumo_habitual: ['consumohabitual', 'consumo', 'productohabitual', 'productos'],
  ultima_compra: ['fultcomp', 'ultimacompra', 'fechaultimacompra'],
  ultimo_pago: ['fultpago', 'ultimopago', 'fechaultimopago'],
  limite_credito: ['limcred', 'limitecredito', 'limite'],
  plazo: ['plazo'], dia_cobro: ['diacobro', 'diadecobro'], promedio: ['promedio'],
  qmes: ['qmes'], qmax: ['qmax'],
  establecimiento: ['estableci', 'establecimiento'], direccion: ['direc', 'direccion'], municipio: ['municipi', 'municipio'],
  departamento: ['depart', 'departamento'], referencia: ['refer', 'referencia'],
  fecha_incobrable: ['fincobrab', 'fechaincobrable'], monto_incobrable: ['montoinco', 'montoincobrable']
};
/* Columnas que Luis pidió ignorar aunque vengan: CARTERA (siempre A), PRECIO
   (las monitoras digitan el precio) y ROTACION (mal calculada en el sistema) */
const IGNORAR = new Set(['cartera', 'precio', 'rotacion']);

/* Fecha de Excel/DBF → 'YYYY-MM-DD' (con la fecha local, sin corrimiento de zona) */
function valor(v) {
  if (v instanceof Date) {
    if (isNaN(v)) return '';
    return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0');
  }
  return v === null || v === undefined ? '' : String(v).trim();
}

/* Asigna cada columna del archivo a un campo; devuelve { mapa, faltan, ignoradas } */
function mapear(columnas, campos) {
  const mapa = {}, usadas = new Set();
  Object.entries(campos).forEach(([k, alias]) => {
    for (const a of alias) {
      const col = columnas.find((c) => norm(c) === a && !usadas.has(c));
      if (col) { mapa[k] = col; usadas.add(col); break; }
    }
  });
  return { mapa, ignoradas: columnas.filter((c) => !usadas.has(c)) };
}

export default function Cargas({ ctx }) {
  const puedeClientes = ctx.tiene('carga_clientes') && ['supervisora', 'gerencia'].includes(ctx.yo.rol);
  const opciones = [
    puedeClientes && { id: 'clientes', label: 'Archivos del sistema (DBF)' },
    ctx.tiene('aut_precio') && { id: 'precios', label: 'Precios de referencia' },
    { id: 'historial', label: 'Historial de cargas' }
  ].filter(Boolean);
  const [tab, setTab] = useState(opciones[0].id);
  return html`<${Pagina} titulo="Cargar datos" texto="El dato del día reemplaza al anterior. Ningún cliente se borra: el que no viene en el archivo queda como estaba, con sus llamadas y solicitudes.">
    ${ctx.tiene('carga_clientes') && !puedeClientes && html`<${Banner} tipo="warn">La tabla de clientes solo la cargan Supervisora o Gerencia.<//>`}
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${opciones} />
    ${tab === 'clientes' && html`<${CuadrosDBF} />`}
    ${tab === 'precios' && html`<${CargaPrecios} />`}
    ${tab === 'historial' && html`<${Historial} />`}
  <//>`;
}

function Archivo({ onArchivo, texto, cols }) {
  return html`<div class="drop">
    <div class="t">${texto}</div>
    <p>Excel (.xlsx, .xls), CSV o DBF. Se lee en su computadora; al servidor solo viajan las columnas reconocidas.</p>
    <label class="file-btn">Elegir archivo<input type="file" accept=".xlsx,.xls,.csv,.dbf" style="display:none"
      onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onArchivo(f); }} /></label>
    ${cols && html`<div class="cols">${cols}</div>`}
  </div>`;
}

function Resumen({ r }) {
  const om = r.detalle_omitidos || r.omitidos_detalle || [];
  const deBaja = r.de_baja_en_archivo || [];
  return html`<${Card} eyebrow="RESULTADO" titulo=${'Carga #' + r.carga_id}>
    <div class="stats">
      <div class="stat"><div class="k">Nuevos</div><div class="v teal">${r.nuevos ?? 0}</div></div>
      <div class="stat"><div class="k">Actualizados</div><div class="v">${r.actualizados ?? r.reemplazados ?? 0}</div></div>
      <div class="stat"><div class="k">Sin cambio</div><div class="v">${r.sin_cambio ?? 0}</div></div>
      <div class="stat"><div class="k">Omitidos</div><div class="v amber">${Array.isArray(r.omitidos) ? r.omitidos.length : r.omitidos ?? 0}</div></div>
    </div>
    ${deBaja.length > 0 && html`<${Banner} tipo="warn">Siguen saliendo en el archivo pero están de baja: <b class="mono">${deBaja.join(', ')}</b>. Si fue un error, reactívelos en "Bajas de clientes".<//>`}
    ${(Array.isArray(r.omitidos) ? r.omitidos : om).length > 0 && html`<div class="scroll" style="max-height:260px"><table><thead><tr><th>Fila</th><th>Código</th><th>Motivo</th></tr></thead>
      <tbody>${(Array.isArray(r.omitidos) ? r.omitidos : om).slice(0, 300).map((o) => html`<tr><td class="mono">${o.fila}</td><td class="mono">${o.codigo || o.producto || '—'}</td><td>${o.motivo}</td></tr>`)}</tbody></table></div>`}
  <//>`;
}


const CAMPOS_PRECIOS = { producto: ['producto', 'codigo', 'cdart', 'articulo'], precio: ['precio', 'valor'], categoria: ['categoria', 'tipoclt'], lista: ['lista', 'listaprecio'] };

function CargaPrecios() {
  const [prev, setPrev] = useState(null);
  const [res, setRes] = useState(null);
  const vig = useCarga(() => q(sb.from('precios_catalogo').select('*').is('vigente_hasta', null).order('producto')), [res]);
  async function leer(f) {
    setRes(null);
    try {
      const filas = await leerExcel(f);
      const { mapa } = mapear(Object.keys(filas[0] || {}), CAMPOS_PRECIOS);
      if (!mapa.producto || !mapa.precio) throw new Error('Necesito las columnas PRODUCTO y PRECIO (CATEGORIA y LISTA son opcionales).');
      setPrev({ nombre: f.name, datos: filas.map((r) => {
        const o = { producto: valor(r[mapa.producto]), precio: valor(r[mapa.precio]) };
        if (mapa.categoria && valor(r[mapa.categoria])) o.categoria = valor(r[mapa.categoria]);
        if (mapa.lista && valor(r[mapa.lista])) o.lista = valor(r[mapa.lista]);
        return o;
      }) });
    } catch (e) { accion(() => Promise.reject(e)).catch(() => {}); }
  }
  async function cargar() {
    setRes(await accion(() => rpc('cargar_precios_catalogo', { p_archivo: prev.nombre, p_filas: prev.datos }), 'Precios cargados'));
    setPrev(null);
  }
  return html`
    ${res && html`<${Resumen} r=${res} />`}
    <${Card} titulo="Precios de referencia" eyebrow="CATÁLOGO">
      ${!prev ? html`<${Archivo} onArchivo=${leer} texto="Suba la tabla de precios" cols="PRODUCTO · PRECIO · CATEGORIA (opcional) · LISTA (opcional)" />` : html`
        <div class="row"><span>${prev.nombre} · <b class="mono">${prev.datos.length}</b> filas</span>
          <${Btn} onClick=${cargar}>Cargar precios<//><${Btn} variant="ghost" onClick=${() => setPrev(null)}>Cancelar<//></div>
        <div class="hint">Solo se reemplazan los precios que cambiaron; el anterior queda en el historial con su vigencia.</div>`}
    <//>
    <${Card} titulo="Precios vigentes" flush><${Estado} c=${vig}>${(l) => !l.length ? html`<${Vacio} titulo="Sin precios de referencia" />` : html`<div class="scroll"><table>
      <thead><tr><th>Producto</th><th>Categoría</th><th>Lista</th><th class="num">Precio</th><th>Desde</th></tr></thead>
      <tbody>${l.map((p) => html`<tr><td class="mono">${p.producto}</td><td>${p.categoria || 'todas'}</td><td>${p.lista || '—'}</td><td class="num">${dinero(p.precio)}</td><td>${p.vigente_desde}</td></tr>`)}</tbody></table></div>`}<//><//>`;
}

function Historial() {
  const c = useCarga(() => q(sb.from('v_cargas').select('*').order('cargado_en', { ascending: false }).limit(100)), []);
  return html`<${Card} titulo="Últimas cargas" flush><${Estado} c=${c}>${(l) => !l.length ? html`<${Vacio} />` : html`<div class="scroll"><table>
    <thead><tr><th>#</th><th>Cuándo</th><th>Quién</th><th>Tipo</th><th>Archivo</th><th class="num">Filas</th><th class="num">Nuevos</th><th class="num">Actualizados</th><th class="num">Sin cambio</th><th class="num">Omitidos</th></tr></thead>
    <tbody>${l.map((x) => html`<tr><td class="mono">${x.id}</td><td>${fechaHora(x.cargado_en)}</td><td>${x.cargado_por_nombre || '—'}</td><td><${Chip}>${x.tipo}<//></td><td>${x.archivo}</td>
      <td class="num">${num(x.filas_total, 0)}</td><td class="num">${num(x.nuevos, 0)}</td><td class="num">${num(x.actualizados, 0)}</td><td class="num">${num(x.sin_cambio, 0)}</td><td class="num">${num(x.omitidos, 0)}</td></tr>`)}</tbody></table></div>`}<//><//>`;
}

// ---------------------------------------------------------------- (paso 8b) los 4 archivos del sistema
/* Cuatro cuadros, uno por DBF. Cada uno dice cuándo y quién lo subió por última
   vez, con su resumen, y deja volver a subirlo encima cuando se quiera. */
const CUADROS = [
  { tipo: 'clientes', archivo: 'CLIENTE.DBF', que: 'Padrón de clientes', cuando: 'Todos los días' },
  { tipo: 'hist', archivo: 'HIST.DBF', que: 'Ventas del mes', cuando: 'Todos los días' },
  { tipo: 'histold', archivo: 'HISTOLD.DBF', que: 'Ventas de meses anteriores', cuando: 'Cada vez que cambie el mes' },
  { tipo: 'articulos', archivo: 'INV08.DBF', que: 'Artículos propios', cuando: 'Cuando haya artículos nuevos' }
];
const fechaCorta = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');

/* Lo que dice cada subida, en una línea */
function resumenCarga(x) {
  const d = x.detalle || {};
  if (x.tipo === 'clientes') return `${num(x.filas_total, 0)} filas: ${num(x.nuevos, 0)} nuevos · ${num(x.actualizados, 0)} actualizados · ${num(x.sin_cambio, 0)} sin cambio · ${num(x.omitidos, 0)} omitidos`;
  if (x.tipo === 'hist' || x.tipo === 'histold') return `${num(x.filas_total, 0)} líneas, ventas del ${fechaCorta(d.desde)} al ${fechaCorta(d.hasta)} · ${num(d.clientes, 0)} clientes con compra`
    + (d.sin_cliente ? ` · ${d.sin_cliente} códigos no están en el padrón` : '') + ((d.sin_producto || []).length ? ` · artículos que no están en el catálogo: ${d.sin_producto.join(', ')}` : '')
    + (d.facturas_archivadas != null ? ` · ${num(d.facturas_archivadas, 0)} facturas al archivo de estados de cuenta` : '');
  if (x.tipo === 'articulos') return `${num(x.filas_total, 0)} artículos: ${num(x.nuevos, 0)} agregados · ${num(x.sin_cambio, 0)} ya estaban` + (x.omitidos ? ` · ${x.omitidos} sin línea conocida` : '');
  return x.archivo;
}

/* HIST/HISTOLD → líneas con precio CON IVA. De cada cliente solo viajan las 4
   semanas que terminan en su última compra dentro del archivo (lo demás no se usa).
   Factura con "-" adelante = precio ya con IVA; sin guion = × 1.13. */
const IVA = 1.13;
const restarDias = (f, n) => { const d = new Date(f + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
export function lineasVentas(filas) {
  const todas = [];
  for (const r of filas) {
    if (String(r.ELIMINADO || '').trim()) continue;
    const cliente = String(r.CODCLT || '').trim(), fecha = r.FECHA, producto = String(r.CDART || '').trim().toUpperCase();
    const cantidad = Number(r.CANTIDAD), costo = Number(r.COSTO), factura = String(r.FACTURA || '').trim();
    if (!cliente || !fecha || !producto || !(cantidad > 0) || !(costo >= 0)) continue;
    todas.push({ cliente, producto, fecha, factura, cantidad, precio: Math.round((factura.startsWith('-') ? costo : costo * IVA) * 10000) / 10000 });
  }
  const fechas = todas.map((l) => l.fecha).sort();
  const ultima = new Map();
  todas.forEach((l) => { if (!ultima.has(l.cliente) || l.fecha > ultima.get(l.cliente)) ultima.set(l.cliente, l.fecha); });
  const lineas = todas.filter((l) => l.fecha >= restarDias(ultima.get(l.cliente), 27));
  // archivo de facturas (estados de cuenta): TODAS las del archivo, agrupadas
  const porFac = new Map();
  todas.forEach((l) => {
    if (!l.factura) return;
    const k = l.cliente + '|' + l.factura + '|' + l.fecha;
    const f = porFac.get(k) || { cliente: l.cliente, factura: l.factura, fecha: l.fecha, total: 0, lineas: 0 };
    f.total += l.cantidad * l.precio; f.lineas += 1; porFac.set(k, f);
  });
  const facturas = [...porFac.values()].map((f) => ({ ...f, total: Math.round(f.total * 100) / 100 }));
  return { lineas, facturas, total: todas.length, desde: fechas[0], hasta: fechas[fechas.length - 1], clientes: ultima.size };
}

/* Lectura de cada archivo → vista previa { tipo, nombre, ... } */
async function leerArchivo(tipo, f) {
  const nom = f.name.toUpperCase();
  if (tipo === 'clientes') {
    const esDBF = /\.dbf$/i.test(f.name);
    const lectura = esDBF ? await leerDBF(f) : { filas: await leerExcel(f), borrados: 0 };
    const filas = lectura.filas;
    if (!filas.length) throw new Error('El archivo no tiene filas.');
    const columnas = Object.keys(filas[0]);
    const { mapa, ignoradas } = mapear(columnas.filter((c) => !IGNORAR.has(norm(c))), CAMPOS);
    if (!mapa.codigo) throw new Error('No encontré la columna de código (CODCLT). ¿Es CLIENTE.DBF?');
    if (!mapa.categoria) throw new Error('No encontré la columna de categoría (TIPOCLT). ¿Es CLIENTE.DBF?');
    const datos = filas.map((r) => { const o = {}; Object.entries(mapa).forEach(([k, col]) => { o[k] = valor(r[col]); }); return o; });
    const porCat = {};
    datos.forEach((d) => { const c = String(d.categoria || '(vacía)').toUpperCase(); porCat[c] = (porCat[c] || 0) + 1; });
    return { tipo, nombre: f.name, datos, mapa, borrados: lectura.borrados, porCat, ignoradas: ignoradas.concat(columnas.filter((c) => IGNORAR.has(norm(c)))) };
  }
  if (!/\.dbf$/i.test(f.name)) throw new Error(f.name + ' no es un archivo DBF.');
  const l = await leerDBF(f);
  if (tipo === 'articulos') {
    if (!l.campos.includes('CDART') || !l.campos.includes('DESCRART')) throw new Error('Ese archivo no es INV08.DBF (faltan CDART y DESCRART).');
    const filas = l.filas.map((r) => ({ codigo: r.CDART, nombre: r.DESCRART, linea: r.CDLIN })).filter((r) => String(r.codigo || '').trim());
    return { tipo, nombre: f.name, filas };
  }
  if (!l.campos.includes('CODCLT') || !l.campos.includes('CDART') || !l.campos.includes('FECHA')) throw new Error(f.name + ': no tiene las columnas de ventas (CODCLT, CDART, FECHA).');
  if (tipo === 'hist' && nom.includes('OLD')) throw new Error('Ese parece HISTOLD.DBF: súbalo en su cuadro.');
  if (tipo === 'histold' && !nom.includes('OLD')) throw new Error('Ese parece HIST.DBF: súbalo en su cuadro.');
  const v = lineasVentas(l.filas);
  if (!v.total) throw new Error('No encontré ventas en el archivo.');
  return { tipo, nombre: f.name, ...v };
}

/* Facturas completas → archivo de estados de cuenta, en partes de 2,000 */
async function archivarFacturas(carga, p) {
  const PARTE = 2000, fs = p.facturas || [];
  let n = 0;
  try {
    for (let i = 0, parte = 1; i < Math.max(fs.length, 1); i += PARTE, parte++) {
      const r = await rpc('archivar_facturas', { p_carga: carga, p_desde: p.desde, p_hasta: p.hasta, p_parte: parte, p_facturas: fs.slice(i, i + PARTE) });
      n = r.facturas_archivadas;
    }
    return n;
  } catch (e) {
    await accion(() => Promise.reject(new Error('Las ventas sí se cargaron, pero el archivo de facturas no: vuelva a subir el archivo. (' + (e.message || e) + ')'))).catch(() => {});
    return null;
  }
}

function CuadrosDBF() {
  const [n, setN] = useState(0);
  const [prev, setPrev] = useState(null);
  const [res, setRes] = useState(null);
  const [leyendo, setLeyendo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const c = useCarga(() => q(sb.from('v_cargas').select('*').in('tipo', CUADROS.map((x) => x.tipo)).order('cargado_en', { ascending: false }).limit(100)), [n]);
  async function elegir(tipo, f) {
    setRes(null); setPrev(null); setLeyendo(tipo);
    try { setPrev(await leerArchivo(tipo, f)); }
    catch (e) { accion(() => Promise.reject(e)).catch(() => {}); }
    setLeyendo('');
  }
  async function cargar() {
    setOcupado(true);
    try {
      const p = prev;
      let r;
      if (p.tipo === 'clientes') r = await accion(() => rpc('cargar_clientes', { p_archivo: p.nombre, p_filas: p.datos }), 'CLIENTE.DBF cargado');
      else if (p.tipo === 'articulos') r = await accion(() => rpc('cargar_articulos', { p_archivo: p.nombre, p_filas: p.filas }), 'INV08.DBF cargado');
      else {
        r = await accion(() => rpc('cargar_ventas', { p_tipo: p.tipo.toUpperCase(), p_archivo: p.nombre, p_desde: p.desde, p_hasta: p.hasta, p_lineas: p.total, p_filas: p.lineas }), p.tipo === 'hist' ? 'HIST.DBF cargado' : 'HISTOLD.DBF cargado');
        r = { ...r, facturas_archivadas: await archivarFacturas(r.carga_id, p) };
      }
      setRes({ tipo: p.tipo, r }); setPrev(null); setN((x) => x + 1);
    } catch (e) { /* aviso ya mostrado */ }
    setOcupado(false);
  }
  const def = prev && CUADROS.find((x) => x.tipo === prev.tipo);
  return html`
    <${Estado} c=${c}>${(lista) => html`<div class="cuadros-dbf">
      ${CUADROS.map((d) => html`<${CuadroDBF} key=${d.tipo} d=${d} subidas=${lista.filter((x) => x.tipo === d.tipo)}
        leyendo=${leyendo === d.tipo} activo=${prev && prev.tipo === d.tipo} onArchivo=${(f) => elegir(d.tipo, f)} />`)}
    </div>`}<//>
    ${res && res.tipo === 'clientes' && html`<${Resumen} r=${res.r} />`}
    ${res && res.tipo !== 'clientes' && html`<${Banner} tipo="ok" onClose=${() => setRes(null)}>${resumenCarga({ tipo: res.tipo, detalle: res.r, filas_total: res.r.lineas_archivo ?? res.r.total, nuevos: res.r.nuevos, sin_cambio: res.r.ya_estaban, omitidos: (res.r.sin_linea || []).length })}.<//>`}
    ${prev && html`<${Card} eyebrow="REVISAR ANTES DE CARGAR" titulo=${def.archivo + ' · ' + prev.nombre}>
      ${prev.tipo === 'clientes' && html`<div class="dl">
        <div><div class="k">Filas</div><div class="v mono">${prev.datos.length}${prev.borrados ? ' (+' + prev.borrados + ' borradas en el DBF, no se cargan)' : ''}</div></div>
        <div><div class="k">Por categoría</div><div class="v small mono">${Object.entries(prev.porCat).map(([k, v]) => k + ': ' + v).join(' · ')}</div></div>
        <div><div class="k">Columnas reconocidas</div><div class="v small">${Object.entries(prev.mapa).map(([k, col]) => col + '→' + k).join(', ')}</div></div>
        <div><div class="k">Se ignoran</div><div class="v small">${prev.ignoradas.join(', ') || '—'}</div></div>
      </div><div class="hint">Solo entran PN, TD y SD; el resto se omite y se reporta. Un cliente que no viene no se toca.</div>`}
      ${(prev.tipo === 'hist' || prev.tipo === 'histold') && html`<div class="dl">
        <div><div class="k">Ventas</div><div class="v mono">${num(prev.total, 0)} líneas · ${fechaCorta(prev.desde)} al ${fechaCorta(prev.hasta)}</div></div>
        <div><div class="k">Clientes con compra</div><div class="v mono">${num(prev.clientes, 0)}</div></div>
        <div><div class="k">Se guardan</div><div class="v mono">${num(prev.lineas.length, 0)} líneas (4 semanas por cliente)</div></div>
        <div><div class="k">Archivo de facturas</div><div class="v mono">${num((prev.facturas || []).length, 0)} facturas (todo el archivo)</div></div>
      </div><div class="hint">Reemplaza todo lo guardado del ${fechaCorta(prev.desde)} al ${fechaCorta(prev.hasta)}. Precios con IVA: factura con "-" ya lo trae; sin guion se multiplica por 1.13.</div>`}
      ${prev.tipo === 'articulos' && html`<div class="dl"><div><div class="k">Artículos en el archivo</div><div class="v mono">${num(prev.filas.length, 0)}</div></div></div>
        <div class="hint">Solo se agregan los que falten; los que ya están no cambian (sus nombres se editan en Catálogos).</div>`}
      <div class="row" style="margin-top:14px"><${Btn} onClick=${cargar} disabled=${ocupado}>${ocupado ? 'Cargando…' : 'Cargar ' + def.archivo}<//>
        <${Btn} variant="ghost" onClick=${() => setPrev(null)} disabled=${ocupado}>Cancelar<//></div>
    <//>`}`;
}

function CuadroDBF({ d, subidas, leyendo, activo, onArchivo }) {
  const [verAnt, setVerAnt] = useState(false);
  const ult = subidas[0];
  const ant = subidas.slice(1, 8);
  return html`<div class=${'cuadro-dbf' + (ult ? ' ok' : '') + (activo ? ' activo' : '')}>
    <div class="cd-nombre">${d.archivo}</div>
    <div class="cd-que">${d.que} · <span class="muted">${d.cuando}</span></div>
    ${ult ? html`<div class="cd-ult">
        <div class="k">Última subida</div>
        <div class="cd-cuando">${fechaHora(ult.cargado_en)}</div>
        <div class="small muted">por ${ult.cargado_por_nombre || '—'} · ${ult.archivo}</div>
        <div class="cd-res">${resumenCarga(ult)}</div>
      </div>` : html`<div class="cd-ult vacio">Todavía no se ha subido.</div>`}
    ${ant.length > 0 && html`<button class="linkbtn cd-ant-btn" onClick=${() => setVerAnt(!verAnt)}>${verAnt ? 'Ocultar' : 'Ver'} subidas anteriores (${ant.length})</button>`}
    ${verAnt && html`<ul class="cd-ant">${ant.map((x) => html`<li><b>${fechaHora(x.cargado_en)}</b> · ${x.cargado_por_nombre || '—'}<div class="small muted">${resumenCarga(x)}</div></li>`)}</ul>`}
    <label class=${'file-btn' + (leyendo ? ' dis' : '')}>${leyendo ? 'Leyendo…' : ult ? 'Volver a subir' : 'Subir ' + d.archivo}
      <input type="file" accept=${d.tipo === 'clientes' ? '.dbf,.xlsx,.xls,.csv' : '.dbf'} style="display:none" disabled=${leyendo}
        onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onArchivo(f); }} /></label>
  </div>`;
}
