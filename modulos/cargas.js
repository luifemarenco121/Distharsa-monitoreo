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
    puedeClientes && { id: 'clientes', label: 'Clientes, ventas y artículos (DBF)' },
    ctx.tiene('aut_precio') && { id: 'precios', label: 'Precios de referencia' },
    { id: 'historial', label: 'Historial de cargas' }
  ].filter(Boolean);
  const [tab, setTab] = useState(opciones[0].id);
  return html`<${Pagina} titulo="Cargar datos" texto="El dato del día reemplaza al anterior. Ningún cliente se borra: el que no viene en el archivo queda como estaba, con sus llamadas y solicitudes.">
    ${ctx.tiene('carga_clientes') && !puedeClientes && html`<${Banner} tipo="warn">La tabla de clientes solo la cargan Supervisora o Gerencia.<//>`}
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${opciones} />
    ${tab === 'clientes' && html`<${CargaClientes} /><${CargaVentas} /><${CargaArticulos} />`}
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

function CargaClientes() {
  const [prev, setPrev] = useState(null);
  const [res, setRes] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  async function leer(f) {
    setRes(null);
    try {
      const esDBF = /\.dbf$/i.test(f.name);
      const lectura = esDBF ? await leerDBF(f) : { filas: await leerExcel(f), borrados: 0 };
      const filas = lectura.filas;
      if (!filas.length) throw new Error('El archivo no tiene filas.');
      const columnas = Object.keys(filas[0]);
      const { mapa, ignoradas } = mapear(columnas.filter((c) => !IGNORAR.has(norm(c))), CAMPOS);
      if (!mapa.codigo) throw new Error('No encontré la columna de código (CODCLT).');
      if (!mapa.categoria) throw new Error('No encontré la columna de categoría (TIPOCLT).');
      const datos = filas.map((r) => {
        const o = {};
        Object.entries(mapa).forEach(([k, col]) => { o[k] = valor(r[col]); });
        return o;
      });
      const porCat = {};
      datos.forEach((d) => { const c = String(d.categoria || '(vacía)').toUpperCase(); porCat[c] = (porCat[c] || 0) + 1; });
      setPrev({ nombre: f.name, datos, mapa, borrados: lectura.borrados, porCat,
        ignoradas: ignoradas.concat(columnas.filter((c) => IGNORAR.has(norm(c)))) });
    } catch (e) { accion(() => Promise.reject(e)).catch(() => {}); }
  }
  async function cargar() {
    setOcupado(true);
    try { setRes(await accion(() => rpc('cargar_clientes', { p_archivo: prev.nombre, p_filas: prev.datos }), 'Carga terminada')); setPrev(null); }
    catch (e) { /* aviso ya mostrado */ }
    setOcupado(false);
  }
  return html`
    ${res && html`<${Resumen} r=${res} />`}
    <${Card} titulo="Padrón de clientes">
      ${!prev ? html`<${Archivo} onArchivo=${leer} texto="Suba CLIENTE.DBF del día" cols="CODCLT · NOMBRE · TIPOCLT · VENDEDOR (ruta) · TELEF1/2 · SALFN · LIMCRED · PLAZO · F_ULT_COMP · F_ULT_PAGO · PROMEDIO · QMES · QMAX — se ignoran CARTERA, PRECIO y ROTACION" />` : html`
        <div class="dl">
          <div><div class="k">Archivo</div><div class="v">${prev.nombre}</div></div>
          <div><div class="k">Filas</div><div class="v mono">${prev.datos.length}${prev.borrados ? ' (+' + prev.borrados + ' borradas en el DBF, no se cargan)' : ''}</div></div>
          <div><div class="k">Por categoría</div><div class="v small mono">${Object.entries(prev.porCat).map(([c, n]) => c + ': ' + n).join(' · ')}</div></div>
          <div><div class="k">Columnas reconocidas</div><div class="v small">${Object.entries(prev.mapa).map(([k, c]) => c + '→' + k).join(', ')}</div></div>
          <div><div class="k">Se ignoran</div><div class="v small">${prev.ignoradas.join(', ') || '—'}</div></div>
        </div>
        <div class="hint">Solo entran PN, TD y SD; el resto se omite y se reporta. Un cliente que no viene no se toca. La carga tarda unos segundos.</div>
        <div class="row" style="margin-top:14px"><${Btn} onClick=${cargar} disabled=${ocupado}>${ocupado ? 'Cargando…' : 'Cargar ' + prev.datos.length + ' filas'}<//>
          <${Btn} variant="ghost" onClick=${() => setPrev(null)}>Cancelar<//></div>`}
    <//>`;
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
  const c = useCarga(() => q(sb.from('cargas').select('*').order('cargado_en', { ascending: false }).limit(100)), []);
  return html`<${Card} titulo="Últimas cargas" flush><${Estado} c=${c}>${(l) => !l.length ? html`<${Vacio} />` : html`<div class="scroll"><table>
    <thead><tr><th>#</th><th>Cuándo</th><th>Tipo</th><th>Archivo</th><th class="num">Filas</th><th class="num">Nuevos</th><th class="num">Actualizados</th><th class="num">Sin cambio</th><th class="num">Omitidos</th></tr></thead>
    <tbody>${l.map((x) => html`<tr><td class="mono">${x.id}</td><td>${fechaHora(x.cargado_en)}</td><td><${Chip}>${x.tipo}<//></td><td>${x.archivo}</td>
      <td class="num">${num(x.filas_total, 0)}</td><td class="num">${num(x.nuevos, 0)}</td><td class="num">${num(x.actualizados, 0)}</td><td class="num">${num(x.sin_cambio, 0)}</td><td class="num">${num(x.omitidos, 0)}</td></tr>`)}</tbody></table></div>`}<//><//>`;
}

// ---------------------------------------------------------------- (paso 8) HIST.DBF y HISTOLD.DBF
/* HIST = ventas del mes, HISTOLD = meses anteriores. De cada cliente se toma su
   ÚLTIMA compra (todas las líneas de su fecha más reciente) y se suma por producto.
   Factura con "-" adelante = precio ya con IVA; sin guion = precio sin IVA → × 1.13.
   Al servidor solo viaja una fila por cliente. */
const IVA = 1.13;
export function ultimasCompras(filas) {
  const porCli = new Map();
  for (const r of filas) {
    if ((r.ELIMINADO || '').trim()) continue;
    const cli = (r.CODCLT || '').trim(), f = r.FECHA, art = (r.CDART || '').trim(), cant = Number(r.CANTIDAD), costo = Number(r.COSTO);
    if (!cli || !f || !art || !(cant > 0) || !(costo >= 0)) continue;
    const fac = (r.FACTURA || '').trim();
    const precio = fac.startsWith('-') ? costo : costo * IVA;
    let c = porCli.get(cli);
    if (!c || f > c.fecha) { c = { fecha: f, lineas: [] }; porCli.set(cli, c); }
    if (f === c.fecha) c.lineas.push({ art, cant, precio, fac });
  }
  return [...porCli.entries()].map(([cliente, c]) => {
    const prods = new Map();
    c.lineas.forEach((l) => { const x = prods.get(l.art) || { cantidad: 0, importe: 0 }; x.cantidad += l.cant; x.importe += l.cant * l.precio; prods.set(l.art, x); });
    return { cliente, fecha: c.fecha, facturas: [...new Set(c.lineas.map((l) => l.fac))],
      productos: [...prods.entries()].map(([producto, x]) => ({ producto, cantidad: x.cantidad, precio: Math.round((x.importe / x.cantidad) * 100) / 100 })) };
  });
}
function CargaVentas() {
  const [prev, setPrev] = useState(null);
  const [res, setRes] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  async function leer(files) {
    setRes(null);
    try {
      const lecturas = [];
      for (const f of files) {
        if (!/\.dbf$/i.test(f.name)) throw new Error(f.name + ': debe ser HIST.DBF o HISTOLD.DBF');
        const l = await leerDBF(f);
        if (!l.campos.includes('CODCLT') || !l.campos.includes('CDART') || !l.campos.includes('FECHA')) throw new Error(f.name + ': no tiene las columnas de ventas (CODCLT, CDART, FECHA).');
        const fechas = l.filas.map((r) => r.FECHA).filter(Boolean).sort();
        lecturas.push({ nombre: f.name, filas: l.filas, desde: fechas[0], hasta: fechas[fechas.length - 1] });
      }
      const datos = ultimasCompras(lecturas.flatMap((l) => l.filas));
      if (!datos.length) throw new Error('No encontré ventas en los archivos.');
      setPrev({ lecturas, datos, nombre: lecturas.map((l) => l.nombre).join(' + ') });
    } catch (e) { accion(() => Promise.reject(e)).catch(() => {}); }
  }
  async function cargar() {
    setOcupado(true);
    try { setRes(await accion(() => rpc('cargar_ultimas_compras', { p_archivo: prev.nombre, p_filas: prev.datos }), 'Ventas cargadas')); setPrev(null); }
    catch (e) { /* aviso ya mostrado */ }
    setOcupado(false);
  }
  const ej = prev && prev.datos.slice().sort((a, b) => (a.fecha < b.fecha ? 1 : -1))[0];
  return html`
    ${res && html`<${Banner} tipo="ok" onClose=${() => setRes(null)}>Última compra: <b>${res.nuevos}</b> clientes nuevos · <b>${res.actualizados}</b> actualizados ·
      ${res.mas_viejos} ya tenían una compra más reciente${res.sin_cliente ? html` · <b>${res.sin_cliente}</b> códigos no están en el padrón (no se cargan)` : ''}.<//>`}
    <${Card} titulo="Ventas: última compra de cada cliente">
      ${!prev ? html`<div class="drop">
        <div class="t">Suba HIST.DBF (ventas del mes) y, cuando cambie el mes, también HISTOLD.DBF</div>
        <p>Puede elegir los dos a la vez. Se leen en su computadora; al servidor solo va la última compra de cada cliente, con precios con IVA (factura con "-" = ya trae IVA; sin guion = × 1.13).</p>
        <label class="file-btn">Elegir archivos<input type="file" multiple accept=".dbf" style="display:none"
          onChange=${(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) leer(f); }} /></label>
      </div>` : html`
        <div class="dl">
          ${prev.lecturas.map((l) => html`<div><div class="k">${l.nombre}</div><div class="v small mono">${num(l.filas.length, 0)} líneas · ${fechaCorta(l.desde)} a ${fechaCorta(l.hasta)}</div></div>`)}
          <div><div class="k">Clientes con compra</div><div class="v mono">${num(prev.datos.length, 0)}</div></div>
          ${ej && html`<div><div class="k">Ejemplo: ${ej.cliente} · ${fechaCorta(ej.fecha)}</div><div class="v small mono">${ej.productos.map((x) => x.producto + ' ' + x.cantidad + ' × ' + dinero(x.precio)).join(' · ')}</div></div>`}
        </div>
        <div class="hint">Para cada cliente queda su compra más reciente; si ya había una más nueva guardada, no se pisa.</div>
        <div class="row" style="margin-top:14px"><${Btn} onClick=${cargar} disabled=${ocupado}>${ocupado ? 'Cargando…' : 'Cargar última compra de ' + prev.datos.length + ' clientes'}<//>
          <${Btn} variant="ghost" onClick=${() => setPrev(null)}>Cancelar<//></div>`}
    <//>`;
}
const fechaCorta = (v) => (v ? v.split('-').reverse().join('/') : '—');

// ---------------------------------------------------------------- (paso 8) INV08.DBF: artículos propios
/* Agrega al catálogo los artículos de INV08 que falten (CDART, DESCRART, CDLIN = línea).
   Los que ya están no se tocan: sus nombres los administra la supervisora en Catálogos. */
function CargaArticulos() {
  const [res, setRes] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  async function leer(f) {
    setRes(null); setOcupado(true);
    try {
      const l = await leerDBF(f);
      if (!l.campos.includes('CDART') || !l.campos.includes('DESCRART')) throw new Error('Ese archivo no es INV08.DBF (faltan CDART y DESCRART).');
      const filas = l.filas.map((r) => ({ codigo: r.CDART, nombre: r.DESCRART, linea: r.CDLIN })).filter((r) => r.codigo);
      setRes(await accion(() => rpc('cargar_articulos', { p_archivo: f.name, p_filas: filas }), 'Artículos revisados'));
    } catch (e) { /* aviso ya mostrado */ }
    setOcupado(false);
  }
  return html`<${Card} titulo="Artículos propios (INV08.DBF)">
    ${res && html`<${Banner} tipo="ok" onClose=${() => setRes(null)}>${res.total} artículos en el archivo: <b>${res.nuevos}</b> agregados al catálogo, ${res.ya_estaban} ya estaban
      ${res.sin_linea && res.sin_linea.length ? html` · sin línea conocida (no se agregan): ${res.sin_linea.join(', ')}` : ''}.<//>`}
    <div class="drop">
      <div class="t">Suba INV08.DBF para que aparezcan todos sus artículos</div>
      <p>Solo se agregan los que falten; los que ya están no cambian (sus nombres se editan en Catálogos). La línea del sistema define la familia: 001 harina, 002 manteca, 003 jalea, 004 afrecho, 005 azúcar, 006 levadura, 007 aceite, 008 polvo de hornear.</p>
      <label class="file-btn">${ocupado ? 'Leyendo…' : 'Elegir INV08.DBF'}<input type="file" accept=".dbf" style="display:none" disabled=${ocupado}
        onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) leer(f); }} /></label>
    </div>
  <//>`;
}
