// Cliente Supabase y utilidades de datos. Toda la seguridad está en RLS:
// aquí solo se piden datos y se traducen los errores a español claro.
import { SUPABASE_URL, SUPABASE_ANON_KEY, ZONA_HORARIA } from './config.js';

export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'distharsa-monitoreo' }
});

/* Mensaje legible a partir de un error de PostgREST / Postgres */
export function mensajeError(e) {
  if (!e) return 'Error desconocido';
  const m = e.message || String(e);
  if (/row-level security/i.test(m) || e.code === '42501' || /permission denied/i.test(m)) {
    return 'No tiene permiso para esta acción.';
  }
  if (/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sin conexión con el servidor. Revise su internet.';
  if (/duplicate key/i.test(m)) return 'Ya existe un registro igual.';
  if (/violates foreign key/i.test(m)) return 'Hay un dato que no existe en el catálogo (código de producto, cliente…).';
  if (/JWT expired/i.test(m)) return 'La sesión venció. Vuelva a entrar.';
  return m;   // los mensajes de los triggers ya están en español
}

export class ErrorApp extends Error {
  constructor(e) { super(mensajeError(e)); this.original = e; }
}

/* await q(sb.from(...)...) → data, o lanza ErrorApp */
export async function q(consulta) {
  const { data, error } = await consulta;
  if (error) throw new ErrorApp(error);
  return data;
}

export async function rpc(fn, args) {
  return q(sb.rpc(fn, args));
}

/* Trae todas las filas paginando (Supabase devuelve máx. 1000 por consulta) */
export async function todas(armar, tam = 1000) {
  const out = [];
  for (let desde = 0; ; desde += tam) {
    const lote = await q(armar().range(desde, desde + tam - 1));
    out.push(...lote);
    if (lote.length < tam) return out;
  }
}

/* Sesión: usuario de Auth + fila de usuarios + módulos */
export async function cargarSesion() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const uid = session.user.id;
  const perfil = await q(sb.from('usuarios').select('id, nombre, rol, etiqueta_autorizacion, activo').eq('id', uid).maybeSingle());
  const mods = await q(sb.from('usuario_modulos').select('modulo').eq('usuario_id', uid));
  return {
    uid, email: session.user.email,
    perfil,                                   // null si la cuenta no tiene fila o está inactiva (RLS la oculta)
    modulos: new Set((mods || []).map((m) => m.modulo))
  };
}

/* Diccionario del parser: se carga una vez por sesión */
let dicCache = null;
export async function diccionario(forzar = false) {
  if (!dicCache || forzar) dicCache = await window.ParserBot.cargarDiccionario(sb);
  return dicCache;
}

/* Catálogos chicos que usan varias pantallas (se cachean) */
const cache = {};
export async function catalogo(nombre) {
  if (cache[nombre]) return cache[nombre];
  const def = {
    productos: () => sb.from('productos').select('codigo, nombre, proveedor, familia').eq('activo', true).order('codigo'),
    marcas: () => sb.from('marcas_competencia').select('codigo, fabricante').eq('activo', true).order('codigo'),
    actores: () => sb.from('actores_mercado').select('codigo, nombre, tipo, es_proveedor_distharsa').eq('activo', true).order('codigo'),
    equivalencias: () => sb.from('equivalencias').select('marca, producto, prioridad').order('prioridad'),
    tipos_bloque: () => sb.from('tipos_bloque').select('*').eq('activo', true).order('orden'),
    motivos_baja: () => sb.from('motivos_baja').select('*').eq('activo', true).order('orden'),
    tipos_accion: () => sb.from('tipos_accion_personal').select('*').eq('activo', true).order('orden'),
    categorias: () => sb.from('categorias_cliente').select('*').order('codigo'),
    parametros: () => sb.from('parametros').select('clave, valor'),
    usuarios: () => sb.from('usuarios').select('id, nombre, rol, etiqueta_autorizacion, activo').order('nombre')
  }[nombre];
  cache[nombre] = await q(def());
  return cache[nombre];
}
export function limpiarCatalogo(nombre) { delete cache[nombre]; }

export async function parametro(clave, defecto) {
  const p = (await catalogo('parametros')).find((x) => x.clave === clave);
  return p ? p.valor : defecto;
}

/* Precio actual nuestro para un cliente y producto: primero el precio
   autorizado del cliente; si no hay, el de catálogo (lista > categoría > general) */
export async function precioActual(cliente, producto) {
  if (!cliente || !producto) return null;
  const pc = await q(sb.from('precios_cliente').select('precio').eq('cliente', cliente.codigo)
    .eq('producto', producto).is('vigente_hasta', null).limit(1));
  if (pc.length) return { precio: Number(pc[0].precio), fuente: 'precio del cliente' };
  const cat = await q(sb.from('precios_catalogo').select('precio, categoria, lista').eq('producto', producto).is('vigente_hasta', null));
  const elegir = cat.find((x) => x.lista && x.lista === cliente.lista_precio)
    || cat.find((x) => x.categoria === cliente.categoria && !x.lista)
    || cat.find((x) => !x.categoria && !x.lista);
  return elegir ? { precio: Number(elegir.precio), fuente: elegir.lista ? 'lista ' + elegir.lista : elegir.categoria ? 'catálogo ' + elegir.categoria : 'catálogo' } : null;
}

/* Fechas en hora de El Salvador */
export function hoyISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_HORARIA }).format(new Date());
}
export const ZONA = ZONA_HORARIA;
