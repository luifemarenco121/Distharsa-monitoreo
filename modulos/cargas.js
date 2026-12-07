// Módulo CARGAR DATOS: clientes (Excel diario), ventas del período (para
// rotación) y tabla de precios de referencia. Lee el archivo en el navegador
// con SheetJS (xlsx, xls, csv o dbf) y llama a los RPC del servidor, que
// hacen el upsert sin borrar nada.
import { html, useState, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Seg, Estado, useCarga, accion, leerExcel, num, fechaHora, dinero } from '../ui.js';
import { sb, q, rpc } from '../supabase-client.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

/* Encabezados posibles por columna (los mismos alias de la 4.3; el primero es la columna real de Distharsa) */
const CAMPOS = {
  codigo: ['codclt', 'codigo', 'cod', 'codcliente', 'codigocliente', 'clave', 'newcod', 'id'],
  nombre: ['nombre', 'cliente', 'nombrecliente', 'razonsocial', 'nombredelcliente'],
  categoria: ['tipoclt', 'categoria', 'clasfis', 'cat', 'segmento', 'tipocliente', 'tipo'],
  ruta: ['vendedor', 'ruta', 'zona', 'cartera', 'rutaventa', 'territorio'],
  telefonos: ['telef1', 'telefonos', 'telefono', 'tel', 'celular', 'contacto', 'numero'],
  telefono2: ['telef2', 'telefono2', 'tel2', 'celular2', 'telefonos2'],
  saldo_sistema: ['salfn', 'saldosistema', 'saldo', 'saldoactual', 'saldopendiente'],
  consumo_habitual: ['consumohabitual', 'consumo', 'productohabitual', 'productos'],
  ultima_compra: ['fultcomp', 'ultimacompra', 'fechaultimacompra'],
  ultimo_pago: ['fultpago', 'ultimopago', 'fechaultimopago'],
  limite_credito: ['limcred', 'limitecredito', 'limite'],
  plazo: ['plazo'], dia_cobro: ['diacobro', 'diadecobro'], promedio: ['promedio'], rotacion: ['rotacion'],
  qmes: ['qmes'], qmax: ['qmax'], lista_precio: ['precio', 'listaprecio'],
  establecimiento: ['estableci', 'establecimiento'], direccion: ['direc', 'direccion'], municipio: ['municipi', 'municipio'],
  departamento: ['depart', 'departamento'], referencia: ['refer', 'referencia'],
  fecha_incobrable: ['fincobrab', 'fechaincobrable'], monto_incobrable: ['montoinco', 'montoincobrable']
};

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
  const opciones = [
    ctx.tiene('carga_clientes') && { id: 'clientes', label: 'Clientes (Excel diario)' },
    ctx.tiene('carga_clientes') && { id: 'ventas', label: 'Ventas del período' },
    ctx.tiene('aut_precio') && { id: 'precios', label: 'Precios de referencia' },
    { id: 'historial', label: 'Historial de cargas' }
  ].filter(Boolean);
  const [tab, setTab] = useState(opciones[0].id);
  return html`<${Pagina} titulo="Cargar datos" texto="Nada se borra: los clientes que no vienen en el archivo se quedan con su historial.">
    <${Tabs} valor=${tab} onChange=${setTab} opciones=${opciones} />
    ${tab === 'clientes' && html`<${CargaClientes} />`}
    ${tab === 'ventas' && html`<${CargaVentas} />`}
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
      const filas = await leerExcel(f);
      if (!filas.length) throw new Error('El archivo no tiene filas.');
      const { mapa, ignoradas } = mapear(Object.keys(filas[0]), CAMPOS);
      if (!mapa.codigo) throw new Error('No encontré la columna de código (CODCLT).');
      const datos = filas.map((r) => {
        const o = {};
        Object.entries(mapa).forEach(([k, col]) => { o[k] = valor(r[col]); });
        return o;
      });
      setPrev({ nombre: f.name, datos, mapa, ignoradas });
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
      ${!prev ? html`<${Archivo} onArchivo=${leer} texto="Suba el Excel diario de clientes" cols="CODCLT · NOMBRE · TIPOCLT · VENDEDOR · TELEF1 · SALFN · FULTCOMP · LIMCRED · …" />` : html`
        <div class="dl">
          <div><div class="k">Archivo</div><div class="v">${prev.nombre}</div></div>
          <div><div class="k">Filas</div><div class="v mono">${prev.datos.length}</div></div>
          <div><div class="k">Columnas reconocidas</div><div class="v small">${Object.entries(prev.mapa).map(([k, c]) => c + '→' + k).join(', ')}</div></div>
          <div><div class="k">Se ignoran</div><div class="v small">${prev.ignoradas.join(', ') || '—'}</div></div>
        </div>
        <div class="hint">PNI y categorías desconocidas se omiten y se reportan. Un cliente que no viene no se toca.</div>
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

const CAMPOS_VENTAS = { codigo: ['codclt', 'codigo', 'cliente'], monto: ['monto', 'total', 'valor'], fecha: ['fechemisi', 'fecha', 'fechaemision'], eliminado: ['eliminado'] };

function CargaVentas() {
  const [tipo, setTipo] = useState('credito');
  const [prev, setPrev] = useState(null);
  const [res, setRes] = useState(null);
  async function leer(f) {
    setRes(null);
    try {
      const filas = await leerExcel(f);
      if (!filas.length) throw new Error('El archivo no tiene filas.');
      const { mapa } = mapear(Object.keys(filas[0]), CAMPOS_VENTAS);
      if (!mapa.codigo || !mapa.monto) throw new Error('Necesito las columnas CODCLT y MONTO.');
      let desde = '', hasta = '', eliminadas = 0;
      const datos = [];
      filas.forEach((r) => {
        if (mapa.eliminado && /^(t|true|1|s|si)$/i.test(String(r[mapa.eliminado]).trim())) { eliminadas++; return; }
        const fch = mapa.fecha ? valor(r[mapa.fecha]) : '';
        if (fch.length === 10) { if (!desde || fch < desde) desde = fch; if (!hasta || fch > hasta) hasta = fch; }
        datos.push({ codigo: valor(r[mapa.codigo]), monto: valor(r[mapa.monto]) });
      });
      setPrev({ nombre: f.name, datos, desde, hasta, eliminadas });
    } catch (e) { accion(() => Promise.reject(e)).catch(() => {}); }
  }
  async function cargar() {
    setRes(await accion(() => rpc('cargar_ventas', { p_tipo: tipo, p_archivo: prev.nombre, p_desde: prev.desde, p_hasta: prev.hasta, p_filas: prev.datos }), 'Ventas cargadas'));
    setPrev(null);
  }
  return html`<${Card} titulo="Ventas del período" eyebrow="BASE PARA LA ROTACIÓN">
    <p class="small muted" style="margin-bottom:12px">Rotación = (ventas al crédito + ventas de contado del último período) / saldo. Si recarga el mismo período y tipo, se reemplaza.</p>
    ${res && html`<${Banner} tipo="ok" onClose=${() => setRes(null)}>Carga #${res.carga_id}: ${res.clientes} clientes con ventas.<//>`}
    <${Campo} label="Tipo de ventas"><${Seg} opciones=${[{ v: 'credito', l: 'Al crédito' }, { v: 'contado', l: 'De contado' }]} valor=${tipo} onChange=${(v) => setTipo(v || 'credito')} /><//>
    <div class="block">${!prev ? html`<${Archivo} onArchivo=${leer} texto="Suba el archivo de ventas" cols="CODCLT · MONTO · FECH_EMISI · ELIMINADO" />` : html`
      <div class="grid">
        <${Campo} label="Archivo"><div class="ro">${prev.nombre} · ${prev.datos.length} filas${prev.eliminadas ? ' · ' + prev.eliminadas + ' eliminadas ignoradas' : ''}</div><//>
        <${Campo} label="Desde" req><input class="in" type="date" value=${prev.desde} onInput=${(e) => setPrev({ ...prev, desde: e.target.value })} /><//>
        <${Campo} label="Hasta" req><input class="in" type="date" value=${prev.hasta} onInput=${(e) => setPrev({ ...prev, hasta: e.target.value })} /><//>
      </div>
      <div class="row" style="margin-top:14px"><${Btn} disabled=${!prev.desde || !prev.hasta} onClick=${cargar}>Cargar ventas ${tipo === 'credito' ? 'al crédito' : 'de contado'}<//>
        <${Btn} variant="ghost" onClick=${() => setPrev(null)}>Cancelar<//></div>`}</div>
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
