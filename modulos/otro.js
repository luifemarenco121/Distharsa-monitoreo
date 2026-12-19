// (paso 21) Ventana "Otro": cuando la monitora elige "Otro" en el proveedor o en
// la marca que compra el cliente (llamada y solicitud de precio), llena aquí los
// datos. Viajan con la fila (otro_datos) y le llegan a Gloria en
// Administración > Artículos nuevos, donde ella confirma, corrige o une.
//   otro_datos = { marca: { nombre, familia, fabricante, fabricante_otro }, prov: { nombre, tipo, nota } }
//   fabricante: código registrado, 'NOSE' (no sabe) u 'OTRO' (escrito en fabricante_otro)
import { html, useState, useEffect, Modal, Campo, Btn, Combo, Seg } from '../ui.js';
import { sb, q } from '../supabase-client.js';

export const TIPOS_PROV_OTRO = [
  { v: 'distribuidora', l: 'Distribuidor' }, { v: 'molino', l: 'Molino' }, { v: 'proveedor', l: 'Productor / fábrica' },
  { v: 'tienda', l: 'Tienda o súper' }, { v: 'nose', l: 'No sabe' }];
export const etiquetaTipoProv = (v) => (TIPOS_PROV_OTRO.find((t) => t.v === v) || {}).l || v || '';

let cacheCat = null;
/* familias y fabricantes (molinos y productores, también los que no venden directo, como Sula) */
export async function catalogoOtro() {
  if (cacheCat) return cacheCat;
  const [familias, actores] = await Promise.all([
    q(sb.from('familias_producto').select('codigo, nombre').order('nombre')),
    q(sb.from('actores_mercado').select('codigo, nombre, tipo').in('tipo', ['molino', 'proveedor']).order('nombre'))]);
  cacheCat = { familias, fabricantes: actores.filter((a) => a.codigo !== 'SIN FABRICANTE') };
  return cacheCat;
}

export const otroCompleto = (o, tipo) => {
  if (!o || !String(o.nombre || '').trim()) return false;
  if (tipo === 'prov') return !!o.tipo;
  return !!o.familia && !!o.fabricante && (o.fabricante !== 'OTRO' || !!String(o.fabricante_otro || '').trim());
};

/* línea debajo del campo con lo que se llenó, y botón para corregirlo */
export function ResumenOtro({ o, tipo, cat, onEditar }) {
  if (!o) return html`<button type="button" class="linkbtn" style="margin-top:6px" onClick=${onEditar}>Llenar los datos del nuevo</button>`;
  const fam = cat && tipo === 'marca' ? (cat.familias.find((f) => f.codigo === o.familia) || {}).nombre || o.familia : '';
  const fab = o.fabricante === 'NOSE' ? 'molino: no sabe' : o.fabricante === 'OTRO' ? 'molino: ' + (o.fabricante_otro || '') :
    o.fabricante ? 'molino: ' + ((cat && (cat.fabricantes.find((a) => a.codigo === o.fabricante) || {}).nombre) || o.fabricante) : '';
  const txt = tipo === 'prov' ? [etiquetaTipoProv(o.tipo), o.nota].filter(Boolean).join(' · ') : [fam, fab].filter(Boolean).join(' · ');
  return html`<div class="otro-res"><b>${o.nombre}</b> <span class="muted">${txt}</span>
    <button type="button" class="linkbtn" onClick=${onEditar}>corregir</button>
    <div class="hint">No está registrado: le llega a la supervisora para que lo confirme.</div></div>`;
}

/* la ventana */
export function ModalOtro({ tipo, inicial, proveedor, onAceptar, onCancelar }) {
  const [cat, setCat] = useState(cacheCat);
  const [o, setO] = useState(() => ({ nombre: '', ...(tipo === 'prov' ? { tipo: '', nota: '' } : { familia: '', fabricante: '', fabricante_otro: '' }), ...(inicial || {}) }));
  useEffect(() => { if (!cat) catalogoOtro().then(setCat).catch(() => setCat({ familias: [], fabricantes: [] })); }, []);
  const ok = otroCompleto(o, tipo);
  const set = (c) => setO({ ...o, ...c });
  const opsFab = (cat ? cat.fabricantes : []).map((a) => ({ v: a.codigo, t: a.nombre, sub: a.tipo === 'molino' ? 'molino' : 'productor' }))
    .concat([{ v: 'NOSE', t: 'No sabe', g: 'Otro' }, { v: 'OTRO', t: 'Otro (escribir)', g: 'Otro' }]);
  return html`<${Modal} kicker="NO ESTÁ EN LA LISTA" titulo=${tipo === 'prov' ? 'Proveedor nuevo' : 'Marca o artículo nuevo'} onClose=${onCancelar} ancho="560">
    <div class="hint" style="margin:0 0 12px">Llene lo que dijo el cliente. Le llega a la supervisora para que lo confirme; después ya les sale en la lista.</div>
    <div class="stack" style="gap:12px">
      <${Campo} label=${tipo === 'prov' ? 'Nombre del proveedor' : 'Nombre de la marca o artículo'} req>
        <input class="in" autofocus value=${o.nombre} placeholder=${tipo === 'prov' ? 'Ej.: Distribuidora Pérez' : 'Ej.: Harina La Estrella'}
          onInput=${(e) => set({ nombre: e.target.value })} /><//>
      ${tipo === 'prov' ? html`
        <${Campo} label="¿Qué es?" req><${Seg} opciones=${TIPOS_PROV_OTRO} valor=${o.tipo} mal=${!o.tipo} onChange=${(v) => set({ tipo: v })} /><//>
        <${Campo} label="Algo más (zona, teléfono, qué vende)"><input class="in" value=${o.nota} onInput=${(e) => set({ nota: e.target.value })} /><//>`
      : html`
        <${Campo} label="Tipo de producto" req>
          <${Combo} label="Tipo de producto" bad=${!o.familia} valor=${o.familia} placeholder="Harina, manteca, levadura…"
            opciones=${(cat ? cat.familias : []).map((f) => ({ v: f.codigo, t: f.nombre }))} onChange=${(v) => set({ familia: v || '' })} /><//>
        <${Campo} label="¿De qué molino o fábrica es?" req hint="Si el cliente no sabe, elija «No sabe».">
          <${Combo} label="Molino o fábrica" bad=${!o.fabricante} valor=${o.fabricante} placeholder="Escriba el molino" opciones=${opsFab}
            onChange=${(v) => set({ fabricante: v || '', fabricante_otro: v === 'OTRO' ? o.fabricante_otro : '' })} />
          ${o.fabricante === 'OTRO' && html`<input class="in" style="margin-top:6px" placeholder="Nombre del molino o fábrica" value=${o.fabricante_otro}
            onInput=${(e) => set({ fabricante_otro: e.target.value })} />`}<//>
        ${proveedor && html`<div class="small muted">Se lo vende: <b>${proveedor}</b> (lo que eligió en la fila).</div>`}`}
    </div>
    <div class="row end" style="margin-top:16px">
      <${Btn} variant="ghost" onClick=${onCancelar}>Cancelar<//>
      <${Btn} disabled=${!ok} onClick=${() => onAceptar({ ...o, nombre: o.nombre.trim(), ...(o.nota !== undefined ? { nota: o.nota.trim() } : {}),
        ...(o.fabricante_otro !== undefined ? { fabricante_otro: o.fabricante !== 'OTRO' ? '' : o.fabricante_otro.trim() } : {}) })}>Listo<//>
    </div>
  <//>`;
}
