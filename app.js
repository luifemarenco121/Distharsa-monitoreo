// Distharsa Monitoreo · enrutador, sesión y menú.
// El menú se arma SOLO con los módulos que el usuario tiene en usuario_modulos.
// Ocultar no es seguridad: si alguien fuerza la URL de un módulo, RLS le niega los datos.
import { html, render, useState, useEffect, Toasts, Btn, Campo, Banner, toast } from './ui.js';
import { sb, cargarSesion, mensajeError, diccionario } from './supabase-client.js';

/* Cada entrada: módulos que la habilitan (basta uno), archivo y vista */
export const MENU = [
  { id: 'llamadas', modulos: ['llamadas'], label: 'Llamadas', sub: 'registrar y corregir', archivo: 'llamadas.js' },
  { id: 'verificacion', modulos: ['verificacion_llamadas'], label: 'Verificación', sub: 'meta y revisión', archivo: 'verificacion.js' },
  { id: 'sol-precio', modulos: ['sol_precio'], label: 'Solicitud de precio', sub: 'crear y seguimiento', archivo: 'precios.js', vista: 'solicitar' },
  { id: 'aut-precio', modulos: ['aut_precio'], label: 'Autorizar precios', sub: 'bandeja por producto', archivo: 'precios.js', vista: 'autorizar' },
  { id: 'sol-credito', modulos: ['sol_credito'], label: 'Solicitud de crédito', sub: 'crear y seguimiento', archivo: 'credito.js', vista: 'solicitar' },
  { id: 'aut-credito', modulos: ['aut_credito'], label: 'Autorizar crédito', sub: 'bandeja', archivo: 'credito.js', vista: 'autorizar' },
  { id: 'bajas', modulos: ['aut_baja'], label: 'Bajas de clientes', sub: 'aprobar y reactivar', archivo: 'bajas.js' },
  { id: 'cargas', modulos: ['carga_clientes', 'aut_precio'], label: 'Cargar datos', sub: 'clientes, ventas, precios', archivo: 'cargas.js' },
  { id: 'personal', modulos: ['rep_personal'], label: 'Reporte de personal', sub: 'acciones', archivo: 'personal.js', vista: 'reportar' },
  { id: 'empleados', modulos: ['empleados'], label: 'Empleados', sub: 'catálogo y anulaciones', archivo: 'personal.js', vista: 'empleados' },
  { id: 'exportar', modulos: ['export'], label: 'Exportar', sub: 'Excel por fechas', archivo: 'exportar.js' },
  { id: 'diccionario', modulos: ['diccionario'], label: 'Diccionario del bot', sub: 'alias y conflictos', archivo: 'diccionario.js' },
  { id: 'usuarios', modulos: ['asignacion_modulos'], label: 'Usuarios y módulos', sub: 'accesos', archivo: 'asignacion.js' },
  { id: 'taller', modulos: ['taller'], label: 'Taller', sub: 'reservado', archivo: 'taller.js' }
];

const ROL = { monitora: 'Monitora', supervisora: 'Supervisora', gerencia: 'Gerencia' };

/* #/llamadas?llamada=…  →  { id:'llamadas', params:{llamada:'…'} } */
function leerRuta() {
  const h = location.hash.replace(/^#\/?/, '');
  const [id, qs] = h.split('?');
  return { id: id || '', params: Object.fromEntries(new URLSearchParams(qs || '')) };
}
export function navegar(id, params) {
  const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')) : '';
  location.hash = '#/' + id + qs;
}

function Login({ onEntrar }) {
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  async function entrar(e) {
    e.preventDefault();
    setOcupado(true); setError('');
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: clave });
    setOcupado(false);
    if (error) setError(mensajeError(error)); else onEntrar();
  }
  return html`<div class="login"><form class="caja" onSubmit=${entrar}>
    <header><div class="kicker">DISTHARSA</div><h1>Monitoreo comercial</h1></header>
    <div class="body">
      ${error && html`<${Banner} tipo="error">${error}<//>`}
      <${Campo} label="Correo"><input class="in" type="email" autocomplete="username" value=${email} onInput=${(e) => setEmail(e.target.value)} required /><//>
      <${Campo} label="Contraseña"><input class="in" type="password" autocomplete="current-password" value=${clave} onInput=${(e) => setClave(e.target.value)} required /><//>
      <button class="btn primary" type="submit" disabled=${ocupado}>${ocupado ? 'Entrando…' : 'Entrar'}</button>
    </div>
  </form></div>`;
}

function Aviso({ titulo, texto, onSalir }) {
  return html`<div class="aviso"><h2>${titulo}</h2><p>${texto}</p><${Btn} variant="ghost" onClick=${onSalir}>Cerrar sesión<//></div>`;
}

function Shell({ ses, onSalir }) {
  const [ruta, setRuta] = useState(leerRuta());
  const [Comp, setComp] = useState(null);
  const [errorMod, setErrorMod] = useState('');
  const items = MENU.filter((m) => m.modulos.some((x) => ses.modulos.has(x)));
  useEffect(() => {
    const f = () => setRuta(leerRuta());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  const actual = items.find((m) => m.id === ruta.id) || items[0];
  useEffect(() => {
    if (!actual) return;
    if (actual.id !== ruta.id) { navegar(actual.id); return; }
    let vivo = true;
    setErrorMod('');
    import('./modulos/' + actual.archivo)
      .then((m) => vivo && setComp(() => m.default))
      .catch((e) => vivo && setErrorMod('No se pudo cargar el módulo: ' + e.message));
    return () => { vivo = false; };
  }, [actual && actual.id, ruta.id]);

  const ctx = {
    ses, uid: ses.uid, yo: ses.perfil, tiene: (m) => ses.modulos.has(m),
    navegar, params: ruta.params
  };
  const nav = (m) => html`<button class=${actual && actual.id === m.id ? 'on' : ''} onClick=${() => navegar(m.id)}>
    <div class="lbl">${m.label}</div><div class="sub">${m.sub}</div></button>`;
  return html`<div class="app">
    <aside class="sidebar">
      <div class="brand"><div class="kicker">DISTHARSA</div><h1>Monitoreo comercial</h1></div>
      <nav class="nav">${items.map(nav)}</nav>
      <div class="side-foot">
        <div class="quien">${ses.perfil.nombre}</div>
        <div class="rol">${ROL[ses.perfil.rol] || ses.perfil.rol}${ses.perfil.etiqueta_autorizacion ? ' · ' + ses.perfil.etiqueta_autorizacion : ''}</div>
        <button onClick=${onSalir}>Cerrar sesión</button>
      </div>
    </aside>
    <main class="main">
      <div class="mobile-nav">
        <div class="row" style="justify-content:space-between;color:#fff">
          <b style="font-family:var(--display)">DISTHARSA · ${ses.perfil.nombre}</b>
          <button style="color:#B9C7D4;font-size:12px" onClick=${onSalir}>Salir</button>
        </div>
        <div class="tabs">${items.map((m) => html`<button class=${actual && actual.id === m.id ? 'on' : ''} onClick=${() => navegar(m.id)}>${m.label}</button>`)}</div>
      </div>
      ${errorMod && html`<div class="wrap"><${Banner} tipo="error">${errorMod}<//></div>`}
      ${Comp && actual && html`<${Comp} key=${actual.id} ctx=${ctx} vista=${actual.vista} />`}
    </main>
    <${Toasts} />
  </div>`;
}

function App() {
  const [ses, setSes] = useState(undefined);   // undefined = cargando, null = sin sesión
  const [error, setError] = useState('');
  async function refrescar() {
    try { setSes(await cargarSesion()); setError(''); }
    catch (e) { setError(e.message); setSes(null); }
  }
  useEffect(() => {
    refrescar();
    const { data } = sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') setSes(null); });
    return () => data.subscription.unsubscribe();
  }, []);
  async function salir() { await sb.auth.signOut(); setSes(null); location.hash = ''; }

  if (ses === undefined) return html`<div class="cargando">Cargando…</div>`;
  if (!ses) return html`<div>${error && html`<div class="wrap"><${Banner} tipo="error">${error}<//></div>`}<${Login} onEntrar=${refrescar} /></div>`;
  if (!ses.perfil || !ses.perfil.activo) {
    return html`<${Aviso} titulo="Cuenta inactiva" onSalir=${salir}
      texto=${`La cuenta ${ses.email} existe pero todavía no está activada. Pida a Gerencia que la active en "Usuarios y módulos".`} />`;
  }
  if (!MENU.some((m) => m.modulos.some((x) => ses.modulos.has(x)))) {
    return html`<${Aviso} titulo="Sin módulos asignados" onSalir=${salir}
      texto=${`Hola, ${ses.perfil.nombre}. Su cuenta está activa pero no tiene módulos asignados. Pida a Gerencia que le asigne los que necesita.`} />`;
  }
  return html`<${Shell} ses=${ses} onSalir=${salir} />`;
}

render(html`<${App} />`, document.getElementById('app'));
// el diccionario del bot se precarga en segundo plano para que la primera nota sea instantánea
sb.auth.getSession().then(({ data }) => { if (data.session) diccionario().catch(() => {}); });
window.addEventListener('unhandledrejection', (e) => toast(mensajeError(e.reason), 'error'));
