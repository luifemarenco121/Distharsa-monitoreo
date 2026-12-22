// Módulo TALLER (parche 35): órdenes de trabajo y compra, autorizaciones, pagos al
// mecánico, flota, mantenimiento, llantas, combustible, bodeguita, costos,
// proveedores y tarifario. Reemplaza taller.html (v18).
// Las reglas de dinero viven en las vistas taller_v_* (no aquí): lo que se ve en
// pantalla sale de la base. El cálculo de la orden en el editor es solo una vista
// previa con la misma fórmula; al guardar manda la base.
// Órdenes, kardex y lotes se escriben SOLO por RPC; el resto con RLS del módulo.
import { html, useState, useMemo, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Seg, Modal, ModalTexto, Estado, useCarga,
  accion, fecha, fechaHora, dinero, num, Combo, BuscadorLista, NumIn, Stat, esSupervision, descargarExcel, toast } from '../ui.js';
import { sb, q, rpc, todas, hoyISO } from '../supabase-client.js';

const EST = { borrador: ['Borrador', ''], pendiente: ['Pendiente autorización', 'amber'], autorizada: ['Autorizada', 'teal'],
  rechazada: ['Rechazada', 'red'], en_proceso: ['En proceso', 'gold'], finalizada: ['Finalizada', 'teal'], cerrada: ['Cerrada', ''] };
const PRI = { baja: 'Baja', media: 'Media', alta: 'Alta', critica: 'Crítica' };
const DOC = { orden_trabajo: 'Orden de trabajo', orden_compra: 'Orden de compra' };
const PAGOS = ['Efectivo — compra el mecánico', 'Transferencia — la paga el propietario', 'Crédito con el proveedor'];
const VIAS = ['Llamada del motorista', 'Llamada del mecánico', 'Llamada del bodeguero', 'Revisión programada', 'Reporte en oficina', 'Otro'];
const EST_UNIDAD = ['Activo', 'En taller', 'Inactivo', 'Fuera de servicio'];
const r2 = (v) => Math.round((Number(v) || 0) * 100 + Number.EPSILON * 100) / 100;
const EstadoChip = ({ e }) => html`<${Chip} tono=${(EST[e] || ['', ''])[1]}>${(EST[e] || [e])[0]}<//>`;
const km = (v) => (v === null || v === undefined || v === '' ? '—' : num(v, 0) + ' km');
const nTrab = (t) => t.problema_nro + '.' + t.secuencia;
// Sin embeds de PostgREST (el servidor local de pruebas no los soporta): se trae la
// tabla relacionada aparte y se cuelga del registro con el mismo nombre que tendría el embed.
const porId = (filas) => Object.fromEntries(filas.map((x) => [x.id, x]));
async function idsDe(tabla, cols, ids) {
  const u = [...new Set(ids.filter((x) => x !== null && x !== undefined))];
  return u.length ? porId(await q(sb.from(tabla).select(cols).in('id', u))) : {};
}

// Supervisora sin el módulo 'taller' (Gloria): solo supervisa. Ve todo, autoriza,
// rechaza y cierra órdenes; no crea órdenes ni toca catálogos, flota ni bodega.
let RO = false;

export default function Taller({ ctx }) {
  const sup = esSupervision(ctx);
  RO = !ctx.tiene('taller');
  const tab = ctx.params.tab || 'inicio';
  const ir = (t, extra) => ctx.navegar('taller', { tab: t, ...(extra || {}) });
  const opciones = [
    { id: 'inicio', label: 'Resumen' }, { id: 'ordenes', label: 'Órdenes' },
    sup && { id: 'aprob', label: 'Autorizaciones' }, { id: 'pagos', label: 'Pagos al mecánico' },
    { id: 'flota', label: 'Unidades' }, { id: 'mtto', label: 'Mantenimiento' }, { id: 'llantas', label: 'Llantas' },
    { id: 'comb', label: 'Combustible' }, { id: 'bodega', label: 'Bodeguita' }, { id: 'costos', label: 'Costos' },
    { id: 'provs', label: 'Proveedores' }, { id: 'tarifa', label: 'Tarifario' }
  ];
  const V = { inicio: Resumen, ordenes: Ordenes, aprob: sup ? Aprob : Resumen, pagos: Pagos, flota: Flota, mtto: Mantenimiento,
    llantas: Llantas, comb: Combustible, bodega: Bodega, costos: Costos, provs: Proveedores, tarifa: Tarifario }[tab] || Resumen;
  return html`<${Pagina} titulo="Taller" texto="Órdenes, flota, combustible y bodeguita. Los totales los calcula el sistema: IVA 13 %, renta 10 % solo a la mano de obra.">
    <${Tabs} valor=${tab} onChange=${(t) => ir(t)} opciones=${opciones} />
    <${V} ctx=${ctx} sup=${sup} ir=${ir} />
  <//>`;
}

/* ------------------------------------------------------------------ datos comunes */
async function base() {
  const [unidades, provs, empleados] = await Promise.all([
    q(sb.from('taller_unidades').select('*').order('placa')),
    q(sb.from('taller_proveedores').select('id, nombre, es_mecanico, activo').order('nombre')),
    q(sb.from('empleados').select('id, nombre').eq('activo', true).order('nombre'))
  ]);
  return { unidades, provs, empleados };
}
const opsUnidad = (us) => us.map((u) => ({ v: u.id, t: u.placa, sub: [u.codigo, u.marca, u.modelo, u.estado].filter(Boolean).join(' · ') }));

/* ------------------------------------------------------------------ resumen */
function Resumen({ ir, sup }) {
  const c = useCarga(async () => {
    const [ords, mtto, rot, bod, docs, unidades] = await Promise.all([
      q(sb.from('taller_v_ordenes').select('id, numero, estado, total_pagar, placa, problemas, fecha_prom').in('estado', ['pendiente', 'autorizada', 'en_proceso', 'borrador', 'rechazada'])),
      q(sb.from('taller_v_mantenimiento').select('*').eq('vencido', true)),
      q(sb.from('taller_v_rotacion').select('*').eq('estado', 'Activo').lte('faltan_km', 1000)),
      q(sb.from('taller_v_bodega').select('*').eq('bajo_minimo', true)),
      q(sb.from('taller_unidad_docs').select('*').lte('vence', new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10))),
      q(sb.from('taller_unidades').select('id, placa, estado, odometro'))
    ]);
    const uid = porId(unidades);
    docs.forEach((d) => { d.taller_unidades = uid[d.unidad_id] || { placa: '?' }; });
    return { ords, mtto, rot, bod, docs, unidades };
  }, []);
  return html`<${Estado} c=${c}>${({ ords, mtto, rot, bod, docs, unidades }) => {
    const pend = ords.filter((o) => o.estado === 'pendiente');
    const abiertas = ords.filter((o) => ['autorizada', 'en_proceso'].includes(o.estado));
    const borr = ords.filter((o) => ['borrador', 'rechazada'].includes(o.estado));
    const venc = rot.filter((r) => r.faltan_km <= 0);
    mtto = mtto.filter((m) => !/rotaci/i.test(m.tipo || ''));   // la rotación ya sale aparte (rotar_km)
    const sinKm = unidades.filter((u) => u.estado === 'Activo' && !(Number(u.odometro) > 0));
    return html`<div class="stats">
        <${Stat} k=${'Esperan autorización' + (pend.length ? ' (' + dinero(pend.reduce((s, o) => s + Number(o.total_pagar), 0)) + ')' : '')} v=${pend.length} tono=${pend.length ? 'warn' : ''} />
        <${Stat} k="Órdenes abiertas" v=${abiertas.length} />
        <${Stat} k="En taller" v=${unidades.filter((u) => u.estado === 'En taller').length} />
        <${Stat} k="Servicios vencidos" v=${mtto.length} tono=${mtto.length ? 'bad' : ''} />
        <${Stat} k="Toca rotar llantas" v=${venc.length} tono=${venc.length ? 'bad' : ''} />
      </div>
      <${Card} titulo="Requiere atención">
        ${!pend.length && !borr.length && !mtto.length && !venc.length && !bod.length && !docs.length && !sinKm.length ? html`<${Vacio} titulo="Todo al día" />` : html`<ul class="stack" style="margin:0;padding-left:18px">
          ${pend.length > 0 && html`<li>${pend.length} orden(es) esperan autorización${sup ? html` · <button class="linkbtn" onClick=${() => ir('aprob')}>autorizar</button>` : ''}</li>`}
          ${borr.length > 0 && html`<li>${borr.length} orden(es) en borrador o rechazadas · <button class="linkbtn" onClick=${() => ir('ordenes')}>ver</button></li>`}
          ${venc.map((r) => html`<li>Rotar llantas de <b class="mono">${r.placa}</b>: pasada por ${km(-r.faltan_km)}</li>`)}
          ${mtto.slice(0, 12).map((m) => html`<li><b class="mono">${m.placa}</b> · ${m.tipo}: ${m.faltan_km != null && m.faltan_km <= 0 ? 'pasado por ' + km(-m.faltan_km) : 'vencido el ' + fecha(m.proxima_fecha)}</li>`)}
          ${mtto.length > 12 && html`<li><button class="linkbtn" onClick=${() => ir('mtto')}>y ${mtto.length - 12} servicio(s) más</button></li>`}
          ${bod.map((b) => html`<li>Bodeguita: <b>${b.nombre}</b> bajo el mínimo (${num(b.saldo)} ${b.unidad})</li>`)}
          ${docs.map((d) => html`<li><b class="mono">${d.taller_unidades.placa}</b>: ${d.documento} vence el ${fecha(d.vence)}</li>`)}
          ${sinKm.length > 0 && html`<li>Unidades activas sin kilometraje: ${sinKm.map((u) => u.placa).join(', ')}</li>`}
        </ul>`}
      <//>`;
  }}<//>`;
}

/* ------------------------------------------------------------------ órdenes */
function Ordenes({ ctx, sup }) {
  const [filtro, setFiltro] = useState('abiertas');
  const [t, setT] = useState('');
  const [editar, setEditar] = useState(null);     // null | {} (nueva) | orden
  const [ver, setVer] = useState(ctx.params.orden ? Number(ctx.params.orden) : null);
  const c = useCarga(() => todas(() => sb.from('taller_v_ordenes').select('id, numero, doc_tipo, fecha, estado, prioridad, placa, para_bodega, problemas, total_pagar, costo_trabajo, forma_pago, pago_prov, pago_mano_obra, historico, fecha_prom').order('fecha', { ascending: false }).order('id', { ascending: false })), []);
  const b = useCarga(base, []);
  return html`<div>
    <div class="filters row" style="gap:10px;flex-wrap:wrap;margin-bottom:12px">
      <${Seg} valor=${filtro} onChange=${(v) => setFiltro(v || 'abiertas')} opciones=${[{ v: 'abiertas', l: 'Abiertas' }, { v: 'cerradas', l: 'Cerradas' }, { v: 'todas', l: 'Todas' }]} />
      <input class="in" style="max-width:280px" placeholder="Buscar placa, número o problema" value=${t} onInput=${(e) => setT(e.target.value)} />
      <div style="flex:1"></div>
      ${!RO && html`<${Btn} onClick=${() => setEditar({})}>+ Nueva orden<//>`}
    </div>
    <${Estado} c=${c}>${(l) => {
      const k = t.trim().toLowerCase();
      const f = l.filter((o) => (filtro === 'todas' || (filtro === 'abiertas' ? !['cerrada'].includes(o.estado) : o.estado === 'cerrada'))
        && (!k || [o.numero, o.placa, o.problemas].join(' ').toLowerCase().includes(k)));
      return html`<${Card} flush>${!f.length ? html`<${Vacio} titulo="Sin órdenes" />` : html`<div class="scroll"><table>
        <thead><tr><th>N°</th><th>Doc.</th><th>Fecha</th><th>Unidad</th><th>Problema</th><th>Prioridad</th><th class="num">Total</th><th>Estado</th></tr></thead>
        <tbody>${f.slice(0, 300).map((o) => html`<tr class="rowlink" style="cursor:pointer" onClick=${() => setVer(o.id)}>
          <td class="mono"><b>${o.numero}</b></td><td><${Chip} tono=${o.doc_tipo === 'orden_compra' ? 'gold' : ''}>${o.doc_tipo === 'orden_compra' ? 'Compra' : 'Trabajo'}<//></td>
          <td>${fecha(o.fecha)}</td><td class="mono">${o.para_bodega ? 'Bodeguita' : o.placa}</td>
          <td class="small">${(o.problemas || '').slice(0, 90)}</td><td>${PRI[o.prioridad]}</td>
          <td class="num mono">${dinero(o.costo_trabajo)}</td><td><${EstadoChip} e=${o.estado} />${o.historico ? html` <${Chip}>histórico<//>` : ''}</td></tr>`)}</tbody></table></div>`}<//>`;
    }}<//>
    ${editar && html`<${Estado} c=${b}>${(bb) => html`<${EditorOrden} orden=${editar.id ? editar : null} b=${bb}
        onCerrar=${() => setEditar(null)} onGuardada=${(id) => { setEditar(null); c.recargar(); setVer(id); }} />`}<//>`}
    ${ver && !editar && html`<${FichaOrden} id=${ver} ctx=${ctx} sup=${sup} onCerrar=${() => setVer(null)}
        onCambio=${c.recargar} onEditar=${(o) => { setVer(null); setEditar(o); }} />`}
  </div>`;
}

/* Vista previa de totales: misma fórmula que taller_v_orden_totales */
function totales(f) {
  const comp = f.repuestos.filter((r) => !r.de_bodega), bod = f.repuestos.filter((r) => r.de_bodega);
  const rSum = r2(comp.reduce((s, r) => s + r2((Number(r.cantidad) || 0) * (Number(r.precio) || 0)), 0));
  const bSum = r2(bod.reduce((s, r) => s + r2((Number(r.cantidad) || 0) * (Number(r.precio) || 0)), 0));
  const rSub = r2(rSum - (Number(f.descuento) || 0)), rIva = r2(rSub * 0.13), rTot = r2(rSub + rIva);
  const mo = r2(f.trabajos.reduce((s, t) => s + r2(t.precio), 0)), moIva = r2(mo * 0.13), renta = f.aplica_renta ? r2(mo * 0.10) : 0;
  const moTot = r2(mo + moIva - renta);
  return { rSum, bSum, rSub, rIva, rTot, mo, moIva, renta, moTot, total: r2(rTot + moTot), costo: r2(rTot + moTot + bSum) };
}

function EditorOrden({ orden, b, onCerrar, onGuardada }) {
  const det = useCarga(async () => {
    const [tar, cat, prods] = await Promise.all([
      todas(() => sb.from('taller_tarifario').select('id, nombre, precio, sistema').eq('activo', true).order('nombre')),
      todas(() => sb.from('taller_catalogo').select('id, nombre, precio_ref, prov_id, prov_txt, producto_id').eq('activo', true).order('nombre')),
      q(sb.from('taller_productos').select('id, codigo, nombre, unidad, unidad_compra, factor').eq('activo', true).order('nombre'))
    ]);
    let f = { doc_tipo: 'orden_trabajo', fecha: hoyISO(), unidad_id: '', para_bodega: false, prioridad: 'media', forma_pago: PAGOS[0], lugar: 'Manuel Quintanilla',
      reportado_por: '', reportado_via: VIAS[0], odometro: null, fecha_prom: '', descuento: 0, aplica_renta: true, obs: '', problemas: [''], trabajos: [], repuestos: [] };
    if (orden) {
      const [o, ps, ts, rs] = await Promise.all([
        q(sb.from('taller_ordenes').select('*').eq('id', orden.id).single()),
        q(sb.from('taller_orden_problemas').select('*').eq('orden_id', orden.id).order('nro')),
        q(sb.from('taller_orden_trabajos').select('*').eq('orden_id', orden.id).order('problema_nro').order('secuencia')),
        q(sb.from('taller_orden_repuestos').select('*').eq('orden_id', orden.id).order('linea'))]);
      f = { ...f, ...o, fecha_prom: o.fecha_prom || '', problemas: ps.map((p) => p.texto), trabajos: ts, repuestos: rs };
    }
    return { tar, cat, prods, f };
  }, []);
  return html`<${Estado} c=${det}>${(d) => html`<${FormOrden} d=${d} b=${b} orden=${orden} onCerrar=${onCerrar} onGuardada=${onGuardada} />`}<//>`;
}

function FormOrden({ d, b, orden, onCerrar, onGuardada }) {
  const [f, setF] = useState(d.f);
  const [ocupado, setOcupado] = useState(false);
  const set = (k, v) => setF({ ...f, [k]: v });
  const T = totales(f);
  const setLista = (k, i, cambio) => setF({ ...f, [k]: f[k].map((x, j) => (j === i ? { ...x, ...cambio } : x)) });
  const quitar = (k, i) => setF({ ...f, [k]: f[k].filter((_, j) => j !== i) });
  function quitarProblema(i) {
    // los trabajos del problema borrado se van; los de los siguientes bajan un número
    setF({ ...f, problemas: f.problemas.filter((_, j) => j !== i),
      trabajos: f.trabajos.filter((t) => t.problema_nro !== i + 1).map((t) => (t.problema_nro > i + 1 ? { ...t, problema_nro: t.problema_nro - 1 } : t)) });
  }
  const opsTar = d.tar.map((t) => ({ v: t.id, t: t.nombre, sub: dinero(t.precio) + (t.sistema ? ' · ' + t.sistema : '') }));
  const opsCat = d.cat.map((c) => ({ v: c.id, t: c.nombre, sub: dinero(c.precio_ref) + (c.prov_txt ? ' · ' + c.prov_txt : '') }));
  const opsProv = b.provs.filter((p) => p.activo).map((p) => ({ v: p.id, t: p.nombre }));
  const opsProd = d.prods.map((p) => ({ v: p.id, t: p.nombre, sub: p.codigo + ' · ' + p.unidad + (Number(p.factor) > 1 ? ' (1 ' + p.unidad_compra + ' = ' + num(p.factor) + ')' : '') }));
  const faltas = [];
  if (!f.para_bodega && !f.unidad_id) faltas.push('Unidad');
  if (!f.problemas.some((p) => p.trim())) faltas.push('Al menos un problema');
  if (f.repuestos.some((r) => r.de_bodega && !r.producto_id)) faltas.push('Producto de bodega en las líneas que salen de bodega');
  // numeración en vivo: problema.secuencia
  const sec = {}; const numTrab = f.trabajos.map((t) => { sec[t.problema_nro] = (sec[t.problema_nro] || 0) + 1; return t.problema_nro + '.' + sec[t.problema_nro]; });
  async function guardar(enviar) {
    setOcupado(true);
    try {
      const probs = f.problemas.map((p) => p.trim());
      const id = await accion(() => rpc('guardar_orden_taller', { p: {
        id: orden ? orden.id : null, doc_tipo: f.doc_tipo, fecha: f.fecha, unidad_id: f.para_bodega ? null : f.unidad_id, para_bodega: f.para_bodega,
        prioridad: f.prioridad, forma_pago: f.forma_pago, prov_id: f.prov_id || null, lugar: f.lugar, reportado_por: f.reportado_por, reportado_via: f.reportado_via,
        odometro: f.odometro, fecha_prom: f.fecha_prom || null, descuento: f.descuento || 0, aplica_renta: f.aplica_renta, obs: f.obs, enviar,
        problemas: probs.filter(Boolean),
        trabajos: f.trabajos.map((t) => ({ ...t, problema_nro: t.problema_nro - probs.slice(0, t.problema_nro - 1).filter((p) => !p).length })),
        repuestos: f.repuestos } }), enviar ? 'Orden enviada a la supervisora' : 'Borrador guardado');
      onGuardada(id);
    } catch (e) { /* aviso mostrado */ }
    setOcupado(false);
  }
  return html`<${Modal} kicker=${orden ? 'Orden ' + orden.numero : 'Nueva'} titulo=${DOC[f.doc_tipo]} onClose=${onCerrar} ancho="1100">
    <div class="grid">
      <${Campo} label="Documento"><${Seg} valor=${f.doc_tipo} onChange=${(v) => v && set('doc_tipo', v)} opciones=${[{ v: 'orden_trabajo', l: 'Orden de trabajo' }, { v: 'orden_compra', l: 'Orden de compra' }]} /><//>
      <${Campo} label="Fecha"><input class="in" type="date" value=${f.fecha} onInput=${(e) => set('fecha', e.target.value)} /><//>
      <${Campo} label="Unidad" req=${!f.para_bodega}>
        ${f.para_bodega ? html`<div class="hint">Compra para la bodeguita</div>` : html`<${Combo} opciones=${opsUnidad(b.unidades)} valor=${f.unidad_id} placeholder="Escriba la placa" onChange=${(v) => set('unidad_id', v)} />`}
        <label class="nodijo"><input type="checkbox" checked=${f.para_bodega} onChange=${(e) => set('para_bodega', e.target.checked)} /> Es para la bodeguita (no para una unidad)</label><//>
      <${Campo} label="Prioridad"><${Seg} valor=${f.prioridad} onChange=${(v) => v && set('prioridad', v)} opciones=${Object.entries(PRI).map(([v, l]) => ({ v, l }))} /><//>
      <${Campo} label="Forma de pago"><${Combo} opciones=${PAGOS.map((p) => ({ v: p, t: p }))} valor=${f.forma_pago} onChange=${(v) => set('forma_pago', v)} /><//>
      <${Campo} label="Proveedor de repuestos"><${Combo} opciones=${[{ v: '', t: '— ninguno —' }].concat(opsProv)} valor=${f.prov_id || ''} onChange=${(v) => set('prov_id', v)} /><//>
      <${Campo} label="Quién hace el trabajo"><input class="in" value=${f.lugar || ''} onInput=${(e) => set('lugar', e.target.value)} /><//>
      <${Campo} label="Cómo se reportó"><${Combo} opciones=${VIAS.map((p) => ({ v: p, t: p }))} valor=${f.reportado_via} onChange=${(v) => set('reportado_via', v)} /><//>
      <${Campo} label="Reportó"><input class="in" value=${f.reportado_por || ''} onInput=${(e) => set('reportado_por', e.target.value)} /><//>
      <${Campo} label="Kilometraje"><${NumIn} valor=${f.odometro} onNum=${(v) => set('odometro', v)} /><//>
      <${Campo} label="Fecha prometida"><input class="in" type="date" value=${f.fecha_prom} onInput=${(e) => set('fecha_prom', e.target.value)} /><//>
    </div>

    <h4 style="margin:18px 0 6px">Problemas reportados</h4>
    ${f.problemas.map((p, i) => html`<div class="row" style="gap:8px;margin-bottom:6px">
      <b class="mono" style="width:22px">${i + 1}</b>
      <input class="in" value=${p} placeholder="Qué reportó el motorista" onInput=${(e) => setF({ ...f, problemas: f.problemas.map((x, j) => (j === i ? e.target.value : x)) })} />
      ${f.problemas.length > 1 && html`<${Btn} sm variant="ghost" onClick=${() => quitarProblema(i)}>Quitar<//>`}</div>`)}
    <${Btn} sm variant="ghost" onClick=${() => set('problemas', f.problemas.concat(['']))}>+ Problema<//>

    <h4 style="margin:18px 0 6px">Trabajos (mano de obra)</h4>
    ${f.trabajos.length > 0 && html`<div class="scroll"><table><thead><tr><th>N°</th><th>Problema</th><th>Trabajo</th><th>Lugar</th><th class="num">Precio</th><th></th></tr></thead><tbody>
      ${f.trabajos.map((t, i) => html`<tr><td class="mono">${numTrab[i]}</td>
        <td style="width:90px"><select class="in" value=${t.problema_nro} onChange=${(e) => setLista('trabajos', i, { problema_nro: Number(e.target.value) })}>${f.problemas.map((_, j) => html`<option value=${j + 1}>${j + 1}</option>`)}</select></td>
        <td style="min-width:320px"><${Combo} opciones=${opsTar} valor=${t.tarifario_id || ''} placeholder=${t.descripcion || 'Buscar en el tarifario'}
            onChange=${(v) => { const x = d.tar.find((y) => String(y.id) === String(v)); setLista('trabajos', i, { tarifario_id: v, descripcion: x ? x.nombre : t.descripcion, precio: x ? Number(x.precio) : t.precio }); }} />
          <input class="in" style="margin-top:4px" placeholder="o escriba el trabajo" value=${t.descripcion || ''} onInput=${(e) => setLista('trabajos', i, { descripcion: e.target.value })} /></td>
        <td><input class="in" value=${t.lugar || ''} onInput=${(e) => setLista('trabajos', i, { lugar: e.target.value })} /></td>
        <td style="width:110px"><${NumIn} valor=${t.precio} onNum=${(v) => setLista('trabajos', i, { precio: v })} /></td>
        <td><${Btn} sm variant="ghost" onClick=${() => quitar('trabajos', i)}>×<//></td></tr>`)}</tbody></table></div>`}
    <${Btn} sm variant="ghost" onClick=${() => set('trabajos', f.trabajos.concat([{ problema_nro: f.problemas.length, descripcion: '', lugar: f.lugar, precio: 0 }]))}>+ Trabajo<//>

    <h4 style="margin:18px 0 6px">Repuestos</h4>
    ${f.repuestos.length > 0 && html`<div class="scroll"><table><thead><tr><th>Artículo</th><th>Proveedor</th><th class="num">Cant.</th><th class="num">Precio s/IVA</th><th>Bodeguita</th><th class="num">Subtotal</th><th></th></tr></thead><tbody>
      ${f.repuestos.map((r, i) => html`<tr>
        <td style="min-width:260px"><${Combo} opciones=${opsCat} valor=${r.catalogo_id || ''} placeholder=${r.descripcion || 'Buscar en el catálogo'}
            onChange=${(v) => { const x = d.cat.find((y) => String(y.id) === String(v)); setLista('repuestos', i, x ? { catalogo_id: v, descripcion: x.nombre, precio: Number(x.precio_ref), prov_id: x.prov_id, prov_txt: x.prov_txt, producto_id: x.producto_id || r.producto_id } : {}); }} />
          <input class="in" style="margin-top:4px" placeholder="o escriba el artículo" value=${r.descripcion || ''} onInput=${(e) => setLista('repuestos', i, { descripcion: e.target.value })} /></td>
        <td style="min-width:170px"><${Combo} opciones=${opsProv} valor=${r.prov_id || ''} placeholder=${r.prov_txt || 'Proveedor'} onChange=${(v) => setLista('repuestos', i, { prov_id: v })} /></td>
        <td style="width:80px"><${NumIn} valor=${r.cantidad} onNum=${(v) => setLista('repuestos', i, { cantidad: v })} /></td>
        <td style="width:110px"><${NumIn} valor=${r.precio} onNum=${(v) => setLista('repuestos', i, { precio: v })} /></td>
        <td style="min-width:200px"><${Combo} opciones=${[{ v: '', t: '— no es de bodega —' }].concat(opsProd)} valor=${r.producto_id || ''} placeholder="Producto de bodega" onChange=${(v) => setLista('repuestos', i, { producto_id: v || null })} />
          ${r.producto_id && html`<label class="nodijo"><input type="checkbox" checked=${!!r.de_bodega} onChange=${(e) => setLista('repuestos', i, { de_bodega: e.target.checked })} /> Sale de existencia (no se compra)</label>
          <label class="nodijo"><input type="checkbox" checked=${!!r.en_unidad_compra} onChange=${(e) => setLista('repuestos', i, { en_unidad_compra: e.target.checked })} /> Cantidad en unidad de compra</label>`}</td>
        <td class="num mono">${dinero(r2((Number(r.cantidad) || 0) * (Number(r.precio) || 0)))}${r.de_bodega ? html`<div class="sub">de bodega</div>` : ''}</td>
        <td><${Btn} sm variant="ghost" onClick=${() => quitar('repuestos', i)}>×<//></td></tr>`)}</tbody></table></div>`}
    <${Btn} sm variant="ghost" onClick=${() => set('repuestos', f.repuestos.concat([{ descripcion: '', cantidad: 1, precio: 0, de_bodega: false, en_unidad_compra: false }]))}>+ Repuesto<//>

    <div class="grid" style="margin-top:16px">
      <${Campo} label="Descuento en repuestos (antes de IVA)"><${NumIn} valor=${f.descuento} onNum=${(v) => set('descuento', v || 0)} /><//>
      <${Campo} label="Retención de renta 10 %"><label class="nodijo"><input type="checkbox" checked=${f.aplica_renta} onChange=${(e) => set('aplica_renta', e.target.checked)} /> Aplica a la mano de obra</label><//>
      <${Campo} cls="full" label="Observaciones"><textarea class="in" rows="2" value=${f.obs || ''} onInput=${(e) => set('obs', e.target.value)}></textarea><//>
    </div>
    <${TablaTotales} t=${{ rep_suma: T.rSum, rep_descuento: f.descuento, rep_subtotal: T.rSub, rep_iva: T.rIva, rep_total: T.rTot, mo_suma: T.mo, mo_iva: T.moIva, mo_renta: T.renta, mo_total: T.moTot, total_pagar: T.total, bodega_suma: T.bSum, costo_unidad: T.costo }} />
    ${faltas.length > 0 && html`<div class="hint warn">Falta: ${faltas.join(' · ')}</div>`}
    <div class="row end" style="margin-top:14px;gap:8px">
      <${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} variant="ghost" disabled=${ocupado || faltas.length > 0} onClick=${() => guardar(false)}>Guardar borrador<//>
      <${Btn} disabled=${ocupado || faltas.length > 0} onClick=${() => guardar(true)}>Enviar a autorizar<//>
    </div>
  <//>`;
}

function TablaTotales({ t }) {
  const f = (k, v, fuerte) => html`<tr><td>${k}</td><td class="num mono">${fuerte ? html`<b>${dinero(v)}</b>` : dinero(v)}</td></tr>`;
  return html`<div class="row" style="gap:16px;align-items:flex-start;flex-wrap:wrap;margin-top:14px">
    <table style="max-width:330px"><thead><tr><th colspan="2">Repuestos</th></tr></thead><tbody>
      ${f('Suma', t.rep_suma)}${Number(t.rep_descuento) ? f('Descuento', -t.rep_descuento) : ''}${f('IVA 13 %', t.rep_iva)}${f('Total repuestos', t.rep_total, true)}</tbody></table>
    <table style="max-width:330px"><thead><tr><th colspan="2">Mano de obra</th></tr></thead><tbody>
      ${f('Suma', t.mo_suma)}${f('IVA 13 %', t.mo_iva)}${f('Renta 10 %', -t.mo_renta)}${f('Total mano de obra', t.mo_total, true)}</tbody></table>
    <table style="max-width:330px"><thead><tr><th colspan="2">Orden</th></tr></thead><tbody>
      ${f('TOTAL A PAGAR', t.total_pagar, true)}
      ${Number(t.bodega_suma) ? html`${f('Repuestos de bodega', t.bodega_suma)}${f('COSTO DE LA UNIDAD', t.costo_unidad, true)}` : ''}</tbody></table>
  </div>`;
}

function FichaOrden({ id, ctx, sup, onCerrar, onCambio, onEditar }) {
  const c = useCarga(async () => {
    const [o, t, ps, ts, rs, k] = await Promise.all([
      q(sb.from('taller_v_ordenes').select('*').eq('id', id).single()),
      q(sb.from('taller_v_orden_totales').select('*').eq('orden_id', id).single()),
      q(sb.from('taller_orden_problemas').select('*').eq('orden_id', id).order('nro')),
      q(sb.from('taller_orden_trabajos').select('*').eq('orden_id', id).order('problema_nro').order('secuencia')),
      q(sb.from('taller_orden_repuestos').select('*').eq('orden_id', id).order('linea')),
      q(sb.from('taller_kardex').select('*').eq('orden_id', id))]);
    const [pv, pr] = await Promise.all([idsDe('taller_proveedores', 'id, nombre', rs.map((r) => r.prov_id)), idsDe('taller_productos', 'id, nombre, unidad', rs.map((r) => r.producto_id))]);
    rs.forEach((r) => { r.taller_proveedores = pv[r.prov_id] || null; r.taller_productos = pr[r.producto_id] || null; });
    return { o, t, ps, ts, rs, k };
  }, [id]);
  const [modal, setModal] = useState(null);
  const tal = ctx.tiene('taller');
  async function hacer(acc, p, msg) {
    await accion(() => rpc('accion_orden_taller', { p_id: id, p_accion: acc, p: p || {} }), msg);
    setModal(null); c.recargar(); onCambio();
  }
  return html`<${Modal} kicker="Orden" titulo=${c.datos ? c.datos.o.numero + ' · ' + (c.datos.o.para_bodega ? 'Bodeguita' : c.datos.o.placa) : '…'} onClose=${onCerrar} ancho="1000">
    <${Estado} c=${c}>${({ o, t, ps, ts, rs, k }) => html`<div class="imprimible">
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px"><${EstadoChip} e=${o.estado} /><${Chip}>${DOC[o.doc_tipo]}<//><${Chip}>${PRI[o.prioridad]}<//>
        ${o.historico && html`<${Chip}>histórico (totales de la hoja)<//>`}
        ${o.pago_prov && html`<${Chip} tono="teal">repuestos pagados ${fecha(o.fecha_pago_prov)}<//>`}${o.pago_mano_obra && html`<${Chip} tono="teal">mano de obra pagada ${fecha(o.fecha_pago_mo)}<//>`}</div>
      <div class="kv grid">
        <div><div class="k">Fecha</div>${fecha(o.fecha)}</div><div><div class="k">Forma de pago</div>${o.forma_pago || '—'}</div>
        <div><div class="k">Quién hace el trabajo</div>${o.lugar || '—'}</div><div><div class="k">Kilometraje</div>${km(o.odometro)}</div>
        <div><div class="k">Reportó</div>${[o.reportado_por, o.reportado_via].filter(Boolean).join(' · ') || '—'}</div>
        <div><div class="k">Autorizó</div>${o.autorizado_txt || (o.fecha_aut ? fechaHora(o.fecha_aut) : '—')}</div>
        ${o.fecha_fin && html`<div><div class="k">Finalizada</div>${fecha(o.fecha_fin)}</div>`}
      </div>
      ${o.obs_supervisor && html`<${Banner} tipo=${o.estado === 'rechazada' ? 'error' : 'ok'}>Supervisora: ${o.obs_supervisor}<//>`}
      <h4 style="margin:14px 0 6px">Problemas y trabajos</h4>
      ${ps.map((p) => html`<div style="margin-bottom:8px"><b>${p.nro}. ${p.texto}</b>
        ${ts.filter((x) => x.problema_nro === p.nro).map((x) => html`<div class="row" style="justify-content:space-between;padding-left:18px"><span><span class="mono">${nTrab(x)}</span> ${x.descripcion}${x.lugar ? html` <span class="sub">· ${x.lugar}</span>` : ''}</span><span class="mono">${dinero(x.precio)}</span></div>`)}</div>`)}
      ${rs.length > 0 && html`<h4 style="margin:14px 0 6px">Repuestos</h4><div class="scroll"><table><thead><tr><th>Artículo</th><th>Proveedor</th><th class="num">Cant.</th><th class="num">Precio</th><th class="num">Subtotal</th></tr></thead><tbody>
        ${rs.map((r) => html`<tr><td>${r.descripcion}${r.de_bodega ? html` <i>(de bodega)</i>` : ''}</td><td>${r.taller_proveedores ? r.taller_proveedores.nombre : r.prov_txt || ''}</td>
          <td class="num mono">${num(r.cantidad)}</td><td class="num mono">${dinero(r.precio)}</td><td class="num mono">${dinero(r2(r.cantidad * r.precio))}</td></tr>`)}</tbody></table></div>`}
      ${o.trabajo_realizado && html`<h4 style="margin:14px 0 6px">Trabajo realizado</h4><p>${o.trabajo_realizado}</p>`}
      <${TablaTotales} t=${t} />
      ${(o.real_mano_obra || o.real_repuestos) ? html`<div class="hint">Real capturado al finalizar: repuestos ${dinero(o.real_repuestos)} · mano de obra ${dinero(o.real_mano_obra)}</div>` : ''}
      ${k.length > 0 && html`<div class="hint">Kardex: ${k.length} movimiento(s) de bodega generados por esta orden.</div>`}
      <div class="row end no-print" style="gap:8px;margin-top:16px;flex-wrap:wrap">
        <${Btn} variant="ghost" onClick=${() => window.print()}>Imprimir<//>
        ${tal && ['borrador', 'rechazada'].includes(o.estado) && !o.historico && html`<${Btn} variant="ghost" onClick=${() => onEditar(o)}>Editar<//>`}
        ${tal && ['borrador', 'rechazada'].includes(o.estado) && !o.historico && html`<${Btn} onClick=${() => onEditar(o)}>Revisar y enviar<//>`}
        ${sup && o.estado === 'pendiente' && html`<${Btn} variant="danger" onClick=${() => setModal('rechazar')}>Rechazar<//><${Btn} onClick=${() => setModal('autorizar')}>Autorizar<//>`}
        ${tal && o.estado === 'autorizada' && html`<${Btn} onClick=${() => hacer('iniciar', {}, 'Trabajo iniciado')}>Iniciar trabajo<//>`}
        ${tal && o.estado === 'en_proceso' && html`<${Btn} onClick=${() => setModal('finalizar')}>Finalizar<//>`}
        ${tal && o.para_bodega && !['borrador', 'pendiente', 'rechazada'].includes(o.estado) && html`<${Btn} variant="ghost" onClick=${() => accion(() => rpc('entrada_bodega_orden', { p_id: id }), 'Entrada a bodega registrada').then(() => c.recargar())}>${k.some((x) => x.tipo === 'entrada') ? 'Rehacer entrada a bodega' : 'Registrar entrada a bodega'}<//>`}
        ${sup && o.estado === 'finalizada' && html`<${Btn} variant="ghost" onClick=${() => setModal('cerrar')}>Cerrar orden<//>`}
        ${sup && !o.pago_prov && Number(t.rep_total) > 0 && !['borrador', 'pendiente', 'rechazada'].includes(o.estado) && !o.historico && html`<${Btn} variant="ghost" onClick=${() => hacer('pagar_prov', {}, 'Repuestos marcados como pagados')}>Repuestos pagados<//>`}
      </div>
      ${modal === 'rechazar' && html`<${ModalTexto} titulo="Rechazar orden" etiqueta="Motivo del rechazo" boton="Rechazar" variante="danger" onCancelar=${() => setModal(null)} onAceptar=${(obs) => hacer('rechazar', { obs }, 'Orden rechazada')} />`}
      ${modal === 'autorizar' && html`<${ModalTexto} titulo=${'Autorizar orden ' + o.numero + ' por ' + dinero(t.total_pagar)} etiqueta="Observación (opcional)" obligatorio=${false} boton="Autorizar" onCancelar=${() => setModal(null)} onAceptar=${(obs) => hacer('autorizar', { obs }, 'Orden autorizada')} />`}
      ${modal === 'cerrar' && html`<${ModalTexto} titulo="Cerrar orden" etiqueta="Comentario de cierre (opcional)" obligatorio=${false} boton="Cerrar" onCancelar=${() => setModal(null)} onAceptar=${(obs) => hacer('cerrar', { obs }, 'Orden cerrada')} />`}
      ${modal === 'finalizar' && html`<${Finalizar} o=${o} t=${t} onCancelar=${() => setModal(null)} onAceptar=${(p) => hacer('finalizar', p, rs.some((r) => r.de_bodega) ? 'Finalizada · repuestos descontados de bodega' : 'Orden finalizada')} />`}
    </div>`}<//>
  <//>`;
}

function Finalizar({ o, t, onCancelar, onAceptar }) {
  const [f, setF] = useState({ fecha_fin: hoyISO(), trabajo_realizado: '', real_repuestos: Number(t.rep_total) || null, real_mano_obra: Number(t.mo_total) || null, odometro: o.odometro });
  const [ocupado, setOcupado] = useState(false);
  return html`<${Modal} titulo=${'Finalizar orden ' + o.numero} onClose=${onCancelar} ancho="620">
    <div class="grid">
      <${Campo} label="Fecha de finalización"><input class="in" type="date" value=${f.fecha_fin} onInput=${(e) => setF({ ...f, fecha_fin: e.target.value })} /><//>
      <${Campo} label="Kilometraje al salir"><${NumIn} valor=${f.odometro} onNum=${(v) => setF({ ...f, odometro: v })} /><//>
      <${Campo} label="Repuestos (real)" hint=${'Calculado: ' + dinero(t.rep_total)}><${NumIn} valor=${f.real_repuestos} onNum=${(v) => setF({ ...f, real_repuestos: v })} /><//>
      <${Campo} label="Mano de obra (real)" hint=${'Calculado: ' + dinero(t.mo_total)}><${NumIn} valor=${f.real_mano_obra} onNum=${(v) => setF({ ...f, real_mano_obra: v })} /><//>
      <${Campo} cls="full" label="Trabajo realizado" req><textarea class="in" rows="3" value=${f.trabajo_realizado} onInput=${(e) => setF({ ...f, trabajo_realizado: e.target.value })}></textarea><//>
    </div>
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCancelar}>Cancelar<//>
      <${Btn} disabled=${ocupado || !f.trabajo_realizado.trim()} onClick=${async () => { setOcupado(true); try { await onAceptar(f); } finally { setOcupado(false); } }}>Finalizar<//></div>
  <//>`;
}

/* ------------------------------------------------------------------ autorizaciones (supervisión) */
function Aprob({ ctx, sup }) {
  const [ver, setVer] = useState(null);
  const c = useCarga(async () => ({
    pend: await q(sb.from('taller_v_ordenes').select('*').eq('estado', 'pendiente').order('fecha')),
    prov: await q(sb.from('taller_v_ordenes').select('*').eq('pago_prov', false).eq('historico', false).in('estado', ['autorizada', 'en_proceso', 'finalizada', 'cerrada']).gt('rep_total', 0).order('fecha'))
  }), []);
  return html`<${Estado} c=${c}>${({ pend, prov }) => html`
    <${Card} titulo=${'Órdenes por autorizar · ' + dinero(pend.reduce((s, o) => s + Number(o.total_pagar), 0))} flush>
      ${!pend.length ? html`<${Vacio} titulo="Nada por autorizar" />` : html`<div class="scroll"><table><thead><tr><th>N°</th><th>Fecha</th><th>Unidad</th><th>Problemas</th><th>Prioridad</th><th class="num">Total</th></tr></thead>
        <tbody>${pend.map((o) => html`<tr style="cursor:pointer" onClick=${() => setVer(o.id)}><td class="mono"><b>${o.numero}</b></td><td>${fecha(o.fecha)}</td>
          <td class="mono">${o.para_bodega ? 'Bodeguita' : o.placa}</td><td class="small">${o.problemas}</td><td>${PRI[o.prioridad]}</td><td class="num mono">${dinero(o.total_pagar)}</td></tr>`)}</tbody></table></div>`}<//>
    <${Card} titulo="Repuestos por pagar al proveedor" flush>
      ${!prov.length ? html`<${Vacio} titulo="Nada pendiente" />` : html`<div class="scroll"><table><thead><tr><th>N°</th><th>Fecha</th><th>Unidad</th><th>Forma de pago</th><th class="num">Repuestos</th></tr></thead>
        <tbody>${prov.map((o) => html`<tr style="cursor:pointer" onClick=${() => setVer(o.id)}><td class="mono">${o.numero}</td><td>${fecha(o.fecha)}</td><td class="mono">${o.para_bodega ? 'Bodeguita' : o.placa}</td>
          <td class="small">${o.forma_pago || ''}</td><td class="num mono">${dinero(o.rep_a_pagar)}</td></tr>`)}</tbody></table></div>`}<//>
    ${ver && html`<${FichaOrden} id=${ver} ctx=${ctx} sup=${sup} onCerrar=${() => setVer(null)} onCambio=${c.recargar} onEditar=${() => {}} />`}`}<//>`;
}

/* ------------------------------------------------------------------ pagos al mecánico */
function Pagos({ ctx }) {
  const [sel, setSel] = useState({});
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [lote, setLote] = useState(false);
  const c = useCarga(async () => ({
    pend: await todas(() => sb.from('taller_v_ordenes').select('id, numero, fecha, fecha_fin, placa, lugar, problemas, trabajo_realizado, mo_a_pagar').in('estado', ['finalizada', 'cerrada'])
      .eq('pago_mano_obra', false).eq('para_bodega', false).gt('mo_a_pagar', 0).order('fecha')),
    lotes: await lotesConOrdenes(),
    meses: await q(sb.from('taller_v_gasto_mensual').select('*').order('mes'))
  }), []);
  return html`<${Estado} c=${c}>${({ pend, lotes, meses }) => {
    const l = pend.filter((o) => (!desde || (o.fecha_fin || o.fecha) >= desde) && (!hasta || (o.fecha_fin || o.fecha) <= hasta));
    const marcadas = l.filter((o) => sel[o.id]);
    const total = r2(marcadas.reduce((s, o) => s + Number(o.mo_a_pagar), 0));
    const prom = meses.length ? meses.reduce((s, m) => s + Number(m.mano_obra), 0) / meses.length : 0;
    return html`
    <${Card} titulo="Trabajos por pagar" acciones=${!RO && html`<${Btn} disabled=${!marcadas.length} onClick=${() => setLote(true)}>Armar lote (${marcadas.length} · ${dinero(total)})<//>`} flush>
      <div class="filters row" style="gap:10px;padding:10px 14px">
        <${Campo} label="Desde"><input class="in" type="date" value=${desde} onInput=${(e) => setDesde(e.target.value)} /><//>
        <${Campo} label="Hasta"><input class="in" type="date" value=${hasta} onInput=${(e) => setHasta(e.target.value)} /><//>
        <${Btn} sm variant="ghost" onClick=${() => setSel(Object.fromEntries(l.map((o) => [o.id, true])))}>Marcar todas<//>
        <${Btn} sm variant="ghost" onClick=${() => setSel({})}>Ninguna<//>
      </div>
      ${!l.length ? html`<${Vacio} titulo="Nada por pagar" texto="Las órdenes finalizadas con mano de obra entran aquí solas." />` : html`<div class="scroll"><table><thead><tr><th></th><th>Orden</th><th>Terminada</th><th>Unidad</th><th>Trabajo</th><th>Mecánico</th><th class="num">Mano de obra</th></tr></thead>
        <tbody>${l.map((o) => html`<tr><td><input type="checkbox" disabled=${RO} checked=${!!sel[o.id]} onChange=${(e) => setSel({ ...sel, [o.id]: e.target.checked })} /></td>
          <td class="mono">${o.numero}</td><td>${fecha(o.fecha_fin || o.fecha)}</td><td class="mono">${o.placa}</td><td class="small">${String(o.trabajo_realizado || o.problemas || '').slice(0, 90)}</td>
          <td>${o.lugar || ''}</td><td class="num mono">${dinero(o.mo_a_pagar)}</td></tr>`)}</tbody></table></div>`}<//>
    <${Card} titulo="Lotes pagados" flush>${!lotes.length ? html`<${Vacio} titulo="Sin lotes todavía" />` : html`<div class="scroll"><table><thead><tr><th>Lote</th><th>Fecha</th><th>Mecánico</th><th>Forma</th><th>Órdenes</th><th class="num">Total</th><th></th></tr></thead>
      <tbody>${lotes.map((x) => html`<tr><td class="mono">${x.numero}</td><td>${fecha(x.fecha)}</td><td>${x.mecanico}</td><td>${x.forma_pago || ''}</td>
        <td class="small mono">${x.taller_lote_ordenes.map((y) => y.taller_ordenes.numero).join(', ')}</td><td class="num mono">${dinero(x.total)}</td>
        <td><${Btn} sm variant="ghost" onClick=${() => copiarLote(x)}>Copiar comprobante<//></td></tr>`)}</tbody></table></div>`}<//>
    <${Card} titulo="Gasto mensual con el mecánico" acciones=${html`<${Btn} sm variant="ghost" onClick=${() => descargarExcel('Taller_gasto_mensual.xlsx', { Meses: meses.map((m) => ({ Mes: m.mes, Trabajos: m.trabajos, 'Mano de obra': Number(m.mano_obra), Repuestos: Number(m.repuestos) })) })}>Excel<//>`} flush>
      <div class="scroll"><table><thead><tr><th>Mes</th><th class="num">Trabajos</th><th class="num">Mano de obra</th><th class="num">Repuestos</th><th></th></tr></thead>
      <tbody>${meses.map((m) => html`<tr><td class="mono">${m.mes}</td><td class="num">${m.trabajos}</td><td class="num mono">${dinero(m.mano_obra)}</td><td class="num mono">${dinero(m.repuestos)}</td>
        <td>${Number(m.mano_obra) > prom * 1.5 ? html`<${Chip} tono="red">mes disparado<//>` : ''}</td></tr>`)}</tbody></table></div><//>
    ${lote && html`<${ModalLote} ordenes=${marcadas} total=${total} onCerrar=${() => setLote(false)} onListo=${() => { setLote(false); setSel({}); c.recargar(); }} />`}`;
  }}<//>`;
}
async function lotesConOrdenes() {
  const lotes = await q(sb.from('taller_lotes').select('*').order('id', { ascending: false }).limit(50));
  if (!lotes.length) return lotes;
  const lo = await q(sb.from('taller_lote_ordenes').select('lote_id, orden_id, monto').in('lote_id', lotes.map((x) => x.id)));
  const os = await idsDe('taller_ordenes', 'id, numero', lo.map((y) => y.orden_id));
  lotes.forEach((x) => { x.taller_lote_ordenes = lo.filter((y) => y.lote_id === x.id).map((y) => ({ ...y, taller_ordenes: os[y.orden_id] || { numero: '?' } })); });
  return lotes;
}
function copiarLote(x) {
  const t = ['Pago ' + x.numero + ' · ' + fecha(x.fecha), x.mecanico + (x.forma_pago ? ' · ' + x.forma_pago : '')]
    .concat(x.taller_lote_ordenes.map((y) => 'Orden ' + y.taller_ordenes.numero + ': ' + dinero(y.monto))).concat(['TOTAL: ' + dinero(x.total)]).join('\n');
  navigator.clipboard.writeText(t).then(() => toast('Comprobante copiado'), () => toast('No se pudo copiar', 'error'));
}
function ModalLote({ ordenes, total, onCerrar, onListo }) {
  const [f, setF] = useState({ fecha: hoyISO(), mecanico: ordenes[0] && ordenes[0].lugar ? ordenes[0].lugar : 'Manuel Quintanilla', forma_pago: 'Transferencia', obs: '' });
  const [ocupado, setOcupado] = useState(false);
  return html`<${Modal} titulo="Nuevo lote de pago" kicker=${ordenes.length + ' trabajo(s) · ' + dinero(total)} onClose=${onCerrar} ancho="620">
    <div class="grid">
      <${Campo} label="Fecha de pago"><input class="in" type="date" value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
      <${Campo} label="Mecánico"><input class="in" value=${f.mecanico} onInput=${(e) => setF({ ...f, mecanico: e.target.value })} /><//>
      <${Campo} label="Forma de pago"><${Seg} valor=${f.forma_pago} onChange=${(v) => v && setF({ ...f, forma_pago: v })} opciones=${['Efectivo', 'Transferencia', 'Cheque']} /><//>
      <${Campo} cls="full" label="Observación"><input class="in" value=${f.obs} onInput=${(e) => setF({ ...f, obs: e.target.value })} /><//>
    </div>
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} disabled=${ocupado} onClick=${async () => { setOcupado(true); try { await accion(() => rpc('crear_lote_pago', { p: { ...f, ordenes: ordenes.map((o) => o.id) } }), 'Lote registrado'); onListo(); } catch (e) { /* aviso */ } setOcupado(false); }}>Registrar pago<//></div>
  <//>`;
}

/* ------------------------------------------------------------------ unidades */
function Flota() {
  const b = useCarga(base, []);
  const [ed, setEd] = useState(null);
  return html`<${Estado} c=${b}>${(bb) => html`<${Card} flush acciones=${!RO && html`<${Btn} onClick=${() => setEd({ placa: '', estado: 'Activo', odo_fuente: 'tablero', rotar_paso: 10000 })}>+ Unidad<//>`}>
    <div class="scroll"><table><thead><tr><th>Placa</th><th>Código</th><th>Unidad</th><th>Estado</th><th>Motorista</th><th class="num">Odómetro</th><th>Fuente</th><th></th></tr></thead>
    <tbody>${bb.unidades.map((u) => html`<tr><td class="mono"><b>${u.placa}</b></td><td class="mono">${u.codigo || ''}</td><td>${[u.marca, u.modelo, u.anio].filter(Boolean).join(' ')}</td>
      <td><${Chip} tono=${u.estado === 'Activo' ? 'teal' : u.estado === 'En taller' ? 'amber' : ''}>${u.estado}<//>${u.no_transmite ? html` <${Chip} tono="red">N/T<//>` : ''}</td>
      <td>${(bb.empleados.find((e) => e.id === u.motorista_id) || {}).nombre || ''}</td><td class="num mono">${km(u.odometro)}</td>
      <td>${u.odo_fuente === 'sistema' ? 'rastreo' : 'tablero'}</td><td>${!RO && html`<${Btn} sm variant="ghost" onClick=${() => setEd(u)}>Editar<//>`}</td></tr>`)}</tbody></table></div>
    ${ed && html`<${FichaUnidad} u=${ed} empleados=${bb.empleados} onCerrar=${() => setEd(null)} onListo=${() => { setEd(null); b.recargar(); }} />`}<//>`}<//>`;
}
function FichaUnidad({ u, empleados, onCerrar, onListo }) {
  const [f, setF] = useState({ ...u });
  const docs = useCarga(() => (u.id ? q(sb.from('taller_unidad_docs').select('*').eq('unidad_id', u.id).order('documento')) : Promise.resolve([])), []);
  const [doc, setDoc] = useState({ documento: '', vence: '' });
  const set = (k, v) => setF({ ...f, [k]: v });
  const campos = ['placa', 'codigo', 'marca', 'modelo', 'color', 'anio', 'motor', 'chasis', 'toneladas', 'combustible', 'estado', 'odometro', 'odo_fuente', 'no_transmite', 'motorista_id', 'rotar_km', 'rotar_paso', 'notas'];
  async function guardar() {
    const fila = Object.fromEntries(campos.map((k) => [k, f[k] === '' ? null : f[k]]));
    await accion(() => q(u.id ? sb.from('taller_unidades').update(fila).eq('id', u.id) : sb.from('taller_unidades').insert(fila)), 'Unidad guardada');
    onListo();
  }
  const txt = (k, l) => html`<${Campo} label=${l}><input class="in" value=${f[k] || ''} onInput=${(e) => set(k, e.target.value)} /><//>`;
  return html`<${Modal} titulo=${u.id ? 'Unidad ' + u.placa : 'Nueva unidad'} onClose=${onCerrar} ancho="900">
    <div class="grid">${txt('placa', 'Placa')}${txt('codigo', 'Código')}${txt('marca', 'Marca')}${txt('modelo', 'Modelo')}${txt('color', 'Color')}
      <${Campo} label="Año"><${NumIn} valor=${f.anio} onNum=${(v) => set('anio', v)} /><//>${txt('motor', 'Motor')}${txt('chasis', 'Chasis')}
      <${Campo} label="Toneladas"><${NumIn} valor=${f.toneladas} onNum=${(v) => set('toneladas', v)} /><//>${txt('combustible', 'Combustible')}
      <${Campo} label="Estado"><${Combo} opciones=${EST_UNIDAD.map((x) => ({ v: x, t: x }))} valor=${f.estado} onChange=${(v) => set('estado', v)} /><//>
      <${Campo} label="Motorista"><${BuscadorLista} items=${empleados} valor=${f.motorista_id} placeholder="Buscar empleado" onElegir=${(e) => set('motorista_id', e.id)} /><//>
      <${Campo} label="Odómetro (km)" hint="Avanza solo con las cargas de combustible y al finalizar órdenes"><${NumIn} valor=${f.odometro} onNum=${(v) => set('odometro', v || 0)} /><//>
      <${Campo} label="Kilometraje que manda"><${Seg} valor=${f.odo_fuente} onChange=${(v) => v && set('odo_fuente', v)} opciones=${[{ v: 'tablero', l: 'Tablero' }, { v: 'sistema', l: 'Rastreo' }]} /><//>
      <${Campo} label="GPS"><label class="nodijo"><input type="checkbox" checked=${f.no_transmite} onChange=${(e) => set('no_transmite', e.target.checked)} /> No transmite (en horas va N/T)</label><//>
      <${Campo} label="Próxima rotación (km)"><${NumIn} valor=${f.rotar_km} onNum=${(v) => set('rotar_km', v)} /><//>
      <${Campo} label="Rotar cada (km)"><${NumIn} valor=${f.rotar_paso} onNum=${(v) => set('rotar_paso', v || 10000)} /><//>
      <${Campo} cls="full" label="Notas"><textarea class="in" rows="2" value=${f.notas || ''} onInput=${(e) => set('notas', e.target.value)}></textarea><//>
    </div>
    ${u.id && html`<h4 style="margin:16px 0 6px">Documentos</h4><${Estado} c=${docs}>${(l) => html`<div>
      ${l.map((d) => html`<div class="row" style="justify-content:space-between"><span>${d.documento}</span><span>vence ${fecha(d.vence)}
        <button class="linkbtn" onClick=${() => accion(() => q(sb.from('taller_unidad_docs').delete().eq('id', d.id))).then(docs.recargar)}>quitar</button></span></div>`)}
      <div class="row" style="gap:8px;margin-top:6px"><input class="in" placeholder="Documento (tarjeta, seguro…)" value=${doc.documento} onInput=${(e) => setDoc({ ...doc, documento: e.target.value })} />
        <input class="in" type="date" value=${doc.vence} onInput=${(e) => setDoc({ ...doc, vence: e.target.value })} />
        <${Btn} sm variant="ghost" disabled=${!doc.documento.trim()} onClick=${() => accion(() => q(sb.from('taller_unidad_docs').upsert({ unidad_id: u.id, documento: doc.documento.trim(), vence: doc.vence || null }, { onConflict: 'unidad_id,documento' })), 'Documento guardado').then(() => { setDoc({ documento: '', vence: '' }); docs.recargar(); })}>Agregar<//></div></div>`}<//>`}
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//><${Btn} disabled=${!String(f.placa || '').trim()} onClick=${guardar}>Guardar<//></div>
  <//>`;
}

/* ------------------------------------------------------------------ mantenimiento */
function Mantenimiento() {
  const [solo, setSolo] = useState('vencidos');
  const [ed, setEd] = useState(null);
  const c = useCarga(() => q(sb.from('taller_v_mantenimiento').select('*').order('placa').order('tipo')), []);
  return html`<${Estado} c=${c}>${(l) => {
    const f = l.filter((p) => solo === 'todos' || (solo === 'vencidos' ? p.vencido : p.proximo_km != null || p.proxima_fecha));
    return html`<${Card} flush acciones=${html`<${Seg} valor=${solo} onChange=${(v) => setSolo(v || 'vencidos')} opciones=${[{ v: 'vencidos', l: 'Vencidos' }, { v: 'con', l: 'Con próximo' }, { v: 'todos', l: 'Todos' }]} />`}>
      <div class="hint" style="padding:8px 14px">Sin último servicio registrado no se calcula el próximo: un 0 es "nunca se ha hecho", no "se hizo en el km 0".</div>
      ${!f.length ? html`<${Vacio} titulo="Nada aquí" />` : html`<div class="scroll"><table><thead><tr><th>Unidad</th><th>Servicio</th><th class="num">Cada</th><th class="num">Último</th><th class="num">Próximo</th><th class="num">Faltan</th><th></th></tr></thead>
      <tbody>${f.map((p) => html`<tr class=${p.vencido ? 'rechazado' : ''}><td class="mono">${p.placa}</td><td>${p.tipo}</td>
        <td class="num">${[Number(p.cada_km) ? km(p.cada_km) : '', p.cada_dias ? p.cada_dias + ' días' : ''].filter(Boolean).join(' · ')}</td>
        <td class="num">${Number(p.ult_km) ? km(p.ult_km) : '—'}${p.ult_fecha ? html`<div class="sub">${fecha(p.ult_fecha)}</div>` : ''}</td>
        <td class="num">${km(p.proximo_km)}${p.proxima_fecha ? html`<div class="sub">${fecha(p.proxima_fecha)}</div>` : ''}</td>
        <td class="num mono">${p.faltan_km != null ? km(p.faltan_km) : p.faltan_dias != null ? p.faltan_dias + ' días' : '—'}</td>
        <td>${!RO && html`<${Btn} sm variant="ghost" onClick=${() => setEd(p)}>Registrar servicio<//>`}</td></tr>`)}</tbody></table></div>`}
      ${ed && html`<${ServicioHecho} p=${ed} onCerrar=${() => setEd(null)} onListo=${() => { setEd(null); c.recargar(); }} />`}<//>`;
  }}<//>`;
}
function ServicioHecho({ p, onCerrar, onListo }) {
  const [f, setF] = useState({ ult_km: p.odometro || null, ult_fecha: hoyISO(), prox_km: null });
  return html`<${Modal} titulo=${p.tipo + ' · ' + p.placa} onClose=${onCerrar} ancho="560">
    <div class="grid">
      <${Campo} label="Kilometraje del servicio"><${NumIn} valor=${f.ult_km} onNum=${(v) => setF({ ...f, ult_km: v })} /><//>
      <${Campo} label="Fecha"><input class="in" type="date" value=${f.ult_fecha} onInput=${(e) => setF({ ...f, ult_fecha: e.target.value })} /><//>
      <${Campo} label="Próximo (opcional)" hint=${Number(p.cada_km) ? 'Si se deja vacío: último + ' + km(p.cada_km) : ''}><${NumIn} valor=${f.prox_km} onNum=${(v) => setF({ ...f, prox_km: v })} /><//>
    </div>
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} onClick=${() => accion(() => q(sb.from('taller_planes').update({ ult_km: f.ult_km, ult_fecha: f.ult_fecha, prox_km: f.prox_km }).eq('id', p.id)), 'Servicio registrado').then(onListo)}>Guardar<//></div>
  <//>`;
}

/* ------------------------------------------------------------------ llantas */
function Llantas() {
  const [ed, setEd] = useState(null);
  const [hist, setHist] = useState(null);
  const c = useCarga(() => q(sb.from('taller_v_rotacion').select('*').order('placa')), []);
  return html`<${Estado} c=${c}>${(l) => {
    const act = l.filter((u) => u.estado === 'Activo');
    return html`<div class="stats"><${Stat} k="Toca rotar ya" v=${act.filter((u) => u.faltan_km != null && u.faltan_km <= 0).length} tono="bad" />
      <${Stat} k="A menos de 1,000 km" v=${act.filter((u) => u.faltan_km != null && u.faltan_km > 0 && u.faltan_km <= 1000).length} />
      <${Stat} k="Sin objetivo" v=${act.filter((u) => !Number(u.rotar_km)).length} /></div>
    <${Card} flush><div class="scroll"><table><thead><tr><th>Unidad</th><th>Estado</th><th class="num">Odómetro</th><th class="num">Próxima rotación</th><th class="num">Faltan</th><th>Última</th><th></th></tr></thead>
      <tbody>${l.map((u) => html`<tr class=${u.estado === 'Activo' && u.faltan_km != null && u.faltan_km <= 0 ? 'rechazado' : ''}><td class="mono"><b>${u.placa}</b></td><td>${u.estado}</td>
        <td class="num mono">${km(u.odometro)}</td><td class="num mono">${Number(u.rotar_km) ? km(u.rotar_km) : '—'}</td><td class="num mono">${u.faltan_km != null ? km(u.faltan_km) : '—'}</td>
        <td>${fecha(u.ultima_rotacion)}</td><td><div class="row" style="gap:6px;flex-wrap:nowrap"><${Btn} sm variant="ghost" onClick=${() => setHist(u)}>Historial<//>${!RO && html`<${Btn} sm onClick=${() => setEd(u)}>Registrar<//>`}</div></td></tr>`)}</tbody></table></div><//>
    ${ed && html`<${Rotacion} u=${ed} onCerrar=${() => setEd(null)} onListo=${() => { setEd(null); c.recargar(); }} />`}
    ${hist && html`<${HistRot} u=${hist} onCerrar=${() => setHist(null)} />`}`;
  }}<//>`;
}
function Rotacion({ u, onCerrar, onListo }) {
  const [f, setF] = useState({ tipo: 'rotacion', fecha: hoyISO(), odometro: Number(u.odometro) || null, posiciones: '', detalle: '' });
  const okPos = !f.posiciones || /^[1-6xX-]{0,6}$/.test(f.posiciones);
  return html`<${Modal} titulo=${'Llantas · ' + u.placa} onClose=${onCerrar} ancho="560">
    <div class="grid">
      <${Campo} label="Qué se hizo"><${Seg} valor=${f.tipo} onChange=${(v) => v && setF({ ...f, tipo: v })} opciones=${[{ v: 'rotacion', l: 'Rotación' }, { v: 'cambio', l: 'Juego nuevo' }, { v: 'nota', l: 'Nota' }]} /><//>
      <${Campo} label="Fecha"><input class="in" type="date" value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
      <${Campo} label="Kilometraje"><${NumIn} valor=${f.odometro} onNum=${(v) => setF({ ...f, odometro: v })} /><//>
      <${Campo} label="Posiciones (1-6)" hint="Como en la hoja: 543216" warn=${!okPos}><input class="in mono" maxlength="6" value=${f.posiciones} onInput=${(e) => setF({ ...f, posiciones: e.target.value })} /><//>
      <${Campo} cls="full" label="Detalle"><input class="in" value=${f.detalle} onInput=${(e) => setF({ ...f, detalle: e.target.value })} /><//>
    </div>
    <div class="hint">Al guardar, la próxima rotación pasa al siguiente tramo de ${km(u.rotar_paso)} por encima de este kilometraje.</div>
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} disabled=${!okPos} onClick=${() => accion(() => q(sb.from('taller_rotaciones').insert({ unidad_id: u.unidad_id, ...f, posiciones: f.posiciones || null, detalle: f.detalle || null })), 'Registrado').then(onListo)}>Guardar<//></div>
  <//>`;
}
function HistRot({ u, onCerrar }) {
  const c = useCarga(() => q(sb.from('taller_rotaciones').select('*').eq('unidad_id', u.unidad_id).order('fecha', { ascending: false })), []);
  return html`<${Modal} titulo=${'Historial de llantas · ' + u.placa} onClose=${onCerrar} ancho="720"><${Estado} c=${c}>${(l) => !l.length ? html`<${Vacio} />` : html`<table><thead><tr><th>Fecha</th><th>Tipo</th><th class="num">Km</th><th>Posiciones</th><th>Detalle</th></tr></thead>
    <tbody>${l.map((r) => html`<tr><td>${fecha(r.fecha)}</td><td>${{ rotacion: 'Rotación', cambio: 'Juego nuevo', nota: 'Nota' }[r.tipo]}</td><td class="num mono">${km(r.odometro)}</td><td class="mono">${r.posiciones || ''}</td><td class="small">${r.detalle || ''}</td></tr>`)}</tbody></table>`}<//><//>`;
}

/* ------------------------------------------------------------------ combustible */
function Combustible() {
  const b = useCarga(base, []);
  const [uni, setUni] = useState('');
  const [nueva, setNueva] = useState(false);
  const res = useCarga(() => q(sb.from('taller_v_combustible_unidad').select('*').order('placa')), []);
  const det = useCarga(() => (uni ? q(sb.from('taller_v_combustible').select('*').eq('unidad_id', uni).order('fecha', { ascending: false }).order('id', { ascending: false }).limit(200)) : Promise.resolve([])), [uni]);
  return html`<${Estado} c=${b}>${(bb) => html`
    <div class="filters row" style="gap:10px;margin-bottom:12px"><div style="min-width:260px"><${Combo} opciones=${[{ v: '', t: 'Todas las unidades' }].concat(opsUnidad(bb.unidades))} valor=${uni} onChange=${setUni} /></div>
      <div style="flex:1"></div>${!RO && html`<${Btn} onClick=${() => setNueva(true)}>+ Carga de combustible<//>`}</div>
    ${!uni ? html`<${Card} titulo="Rendimiento por unidad" flush><${Estado} c=${res}>${(l) => html`<div class="scroll"><table><thead><tr><th>Unidad</th><th class="num">Cargas</th><th class="num">Gasto</th><th class="num">Galones</th><th class="num">Km medidos</th><th class="num">Km/gal</th><th class="num">$/km sin IVA</th><th class="num">Quieta</th></tr></thead>
      <tbody>${l.map((x) => html`<tr style="cursor:pointer" onClick=${() => setUni(x.unidad_id)}><td class="mono"><b>${x.placa}</b></td><td class="num">${x.cargas}</td><td class="num mono">${dinero(x.gasto)}</td><td class="num mono">${num(x.galones, 3)}</td>
        <td class="num mono">${km(x.recorrido)}</td><td class="num mono">${num(x.km_galon)}${Number(x.km_galon) > 35 ? html` <${Chip} tono="red">revisar<//>` : ''}</td><td class="num mono">${x.valor_km != null ? '$' + num(x.valor_km, 4) : '—'}</td><td class="num">${x.quietas || ''}</td></tr>`)}</tbody></table></div>`}<//><//>`
    : html`<${Card} titulo="Bitácora de la unidad" flush><${Estado} c=${det}>${(l) => !l.length ? html`<${Vacio} />` : html`<div class="scroll"><table><thead><tr><th>Fecha</th><th>Doc.</th><th>Recibió</th><th class="num">Odómetro</th><th class="num">Rastreo</th><th class="num">Recorrido</th><th class="num">Galones</th><th class="num">Monto</th><th class="num">$/gal</th><th class="num">Km/gal</th><th class="num">$/km s/IVA</th></tr></thead>
      <tbody>${l.map((x) => html`<tr><td>${fecha(x.fecha)}</td><td class="mono">${x.documento || ''}</td><td>${x.entregado_txt || ''}</td><td class="num mono">${num(x.odometro, 0)}</td><td class="num mono">${Number(x.odometro_sys) ? num(x.odometro_sys, 0) : ''}</td>
        <td class="num mono">${x.recorrido != null ? num(x.recorrido, 0) : ''}${x.quieto ? html` <${Chip} tono="amber">quieta<//>` : ''}</td><td class="num mono">${num(x.galones, 3)}</td><td class="num mono">${dinero(x.monto)}</td>
        <td class="num mono">${num(x.precio_galon)}</td><td class="num mono">${num(x.km_galon)}</td><td class="num mono">${x.valor_km != null ? num(x.valor_km, 4) : ''}</td></tr>`)}</tbody></table></div>`}<//><//>`}
    ${nueva && html`<${CargaComb} b=${bb} uni=${uni} onCerrar=${() => setNueva(false)} onListo=${() => { setNueva(false); res.recargar(); det.recargar(); }} />`}`}<//>`;
}
function CargaComb({ b, uni, onCerrar, onListo }) {
  const [f, setF] = useState({ unidad_id: uni || '', fecha: hoyISO(), documento: '', entregado_a: null, estacion: 'Puma Oficina', odometro: null, odometro_sys: null, galones: null, monto: null });
  const u = b.unidades.find((x) => String(x.id) === String(f.unidad_id));
  const faltas = [];
  if (!f.unidad_id) faltas.push('Unidad');
  if (!f.galones) faltas.push('Galones');
  if (!f.monto) faltas.push('Monto');
  if (u && u.odo_fuente === 'tablero' && !f.odometro) faltas.push('Odómetro del tablero');
  if (u && u.odo_fuente === 'sistema' && !f.odometro_sys) faltas.push('Kilometraje del rastreo');
  async function guardar() {
    const emp = b.empleados.find((e) => e.id === f.entregado_a);
    await accion(() => q(sb.from('taller_combustible').insert({ ...f, entregado_txt: emp ? emp.nombre : null, documento: f.documento || null })), 'Carga registrada · odómetro al día');
    onListo();
  }
  return html`<${Modal} titulo="Carga de combustible" onClose=${onCerrar} ancho="760">
    <div class="grid">
      <${Campo} label="Unidad" req><${Combo} opciones=${opsUnidad(b.unidades)} valor=${f.unidad_id} onChange=${(v) => setF({ ...f, unidad_id: v })} /><//>
      <${Campo} label="Fecha"><input class="in" type="date" value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
      <${Campo} label="Documento"><input class="in mono" value=${f.documento} onInput=${(e) => setF({ ...f, documento: e.target.value })} /><//>
      <${Campo} label="Recibió (motorista)"><${BuscadorLista} items=${b.empleados} valor=${f.entregado_a} placeholder="Buscar motorista" onElegir=${(e) => setF({ ...f, entregado_a: e.id })} /><//>
      <${Campo} label="Gasolinera"><input class="in" value=${f.estacion} onInput=${(e) => setF({ ...f, estacion: e.target.value })} /><//>
      <${Campo} label="Odómetro del tablero" req=${u && u.odo_fuente === 'tablero'} hint=${u && u.odo_fuente === 'sistema' ? 'Esta unidad va por el rastreo' : 'Foto que manda el motorista'}><${NumIn} valor=${f.odometro} onNum=${(v) => setF({ ...f, odometro: v })} /><//>
      <${Campo} label="Kilometraje del rastreo" req=${u && u.odo_fuente === 'sistema'}><${NumIn} valor=${f.odometro_sys} onNum=${(v) => setF({ ...f, odometro_sys: v })} /><//>
      <${Campo} label="Galones" req><${NumIn} valor=${f.galones} onNum=${(v) => setF({ ...f, galones: v })} /><//>
      <${Campo} label="Monto con IVA" req><${NumIn} valor=${f.monto} onNum=${(v) => setF({ ...f, monto: v })} /><//>
    </div>
    ${faltas.length > 0 && html`<div class="hint warn">Falta: ${faltas.join(' · ')}</div>`}
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//><${Btn} disabled=${faltas.length > 0} onClick=${guardar}>Registrar<//></div>
  <//>`;
}

/* ------------------------------------------------------------------ bodeguita */
function Bodega() {
  const [t, setT] = useState('existencias');
  const [mov, setMov] = useState(false);
  const [ed, setEd] = useState(null);
  const ex = useCarga(() => q(sb.from('taller_v_bodega').select('*').order('nombre')), []);
  const kx = useCarga(async () => {
    const l = await q(sb.from('taller_kardex').select('*').order('fecha', { ascending: false }).order('id', { ascending: false }).limit(300));
    const [pr, os] = await Promise.all([idsDe('taller_productos', 'id, nombre, unidad', l.map((m) => m.producto_id)), idsDe('taller_ordenes', 'id, numero', l.map((m) => m.orden_id))]);
    l.forEach((m) => { m.taller_productos = pr[m.producto_id] || { nombre: '?', unidad: '' }; m.taller_ordenes = os[m.orden_id] || null; });
    return l;
  }, []);
  return html`<div>
    <div class="row" style="gap:10px;margin-bottom:12px"><${Seg} valor=${t} onChange=${(v) => setT(v || 'existencias')} opciones=${[{ v: 'existencias', l: 'Existencias' }, { v: 'kardex', l: 'Kardex' }]} />
      <div style="flex:1"></div>${!RO && html`<${Btn} variant="ghost" onClick=${() => setEd({ codigo: '', nombre: '', unidad: '', unidad_compra: '', factor: 1, minimo: 0 })}>+ Producto<//><${Btn} onClick=${() => setMov(true)}>+ Movimiento<//>`}</div>
    ${t === 'existencias' ? html`<${Card} flush><${Estado} c=${ex}>${(l) => html`<div class="hint" style="padding:8px 14px">Costo promedio ponderado: cada entrada recalcula el promedio; cada salida se lleva cantidad y valor al promedio vigente.</div>
      <div class="scroll"><table><thead><tr><th>Código</th><th>Producto</th><th>Unidad</th><th class="num">Existencia</th><th class="num">Costo prom.</th><th class="num">Valor</th><th class="num">Mínimo</th><th></th></tr></thead>
      <tbody>${l.map((p) => html`<tr class=${p.bajo_minimo ? 'rechazado' : ''}><td class="mono">${p.codigo}</td><td>${p.nombre}${!p.activo ? html` <${Chip}>inactivo<//>` : ''}</td>
        <td>${p.unidad}${Number(p.factor) > 1 ? html`<div class="sub">1 ${p.unidad_compra} = ${num(p.factor)}</div>` : ''}</td>
        <td class="num mono">${p.en_uso ? num(p.saldo) : '—'}</td><td class="num mono">${dinero(p.costo_promedio)}</td><td class="num mono">${dinero(p.valor)}</td><td class="num">${num(p.minimo)}</td>
        <td>${!RO && html`<${Btn} sm variant="ghost" onClick=${() => setEd(p)}>Editar<//>`}</td></tr>`)}</tbody></table></div>`}<//><//>`
    : html`<${Card} flush><${Estado} c=${kx}>${(l) => !l.length ? html`<${Vacio} titulo="Kardex vacío" texto="Arranca con el conteo físico (saldo inicial)." />` : html`<div class="scroll"><table><thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th class="num">Cantidad</th><th class="num">Costo unit.</th><th>Destino</th><th>Orden</th><th>Obs.</th></tr></thead>
      <tbody>${l.map((m) => html`<tr><td>${fecha(m.fecha)}</td><td>${m.taller_productos.nombre}</td><td>${m.tipo.replace('_', ' ')}</td><td class="num mono">${num(m.cantidad)} ${m.taller_productos.unidad}</td>
        <td class="num mono">${Number(m.costo_unit) ? dinero(m.costo_unit) : ''}</td><td class="mono">${m.destino || ''}</td><td class="mono">${m.taller_ordenes ? m.taller_ordenes.numero : ''}</td><td class="small">${m.obs || ''}</td></tr>`)}</tbody></table></div>`}<//><//>`}
    ${mov && html`<${Movimiento} onCerrar=${() => setMov(false)} onListo=${() => { setMov(false); ex.recargar(); kx.recargar(); }} />`}
    ${ed && html`<${Producto} p=${ed} onCerrar=${() => setEd(null)} onListo=${() => { setEd(null); ex.recargar(); }} />`}
  </div>`;
}
function Movimiento({ onCerrar, onListo }) {
  const c = useCarga(async () => ({ prods: await q(sb.from('taller_productos').select('*').eq('activo', true).order('nombre')), unidades: await q(sb.from('taller_unidades').select('placa').order('placa')) }), []);
  const [f, setF] = useState({ producto_id: '', tipo: 'entrada', cantidad: null, en_unidad_compra: false, costo_unit: null, fecha: hoyISO(), destino: '', quien: '', obs: '' });
  return html`<${Modal} titulo="Movimiento de bodega" onClose=${onCerrar} ancho="720"><${Estado} c=${c}>${({ prods, unidades }) => {
    const p = prods.find((x) => String(x.id) === String(f.producto_id));
    const fac = f.en_unidad_compra && p && Number(p.factor) > 1 ? Number(p.factor) : 1;
    return html`<div class="grid">
      <${Campo} label="Producto" req><${Combo} opciones=${prods.map((x) => ({ v: x.id, t: x.nombre, sub: x.codigo }))} valor=${f.producto_id} onChange=${(v) => setF({ ...f, producto_id: v })} /><//>
      <${Campo} label="Tipo"><${Seg} valor=${f.tipo} onChange=${(v) => v && setF({ ...f, tipo: v })} opciones=${[{ v: 'saldo_inicial', l: 'Saldo inicial' }, { v: 'entrada', l: 'Entrada' }, { v: 'salida', l: 'Salida' }, { v: 'ajuste', l: 'Ajuste +' }]} /><//>
      <${Campo} label="Fecha"><input class="in" type="date" value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
      <${Campo} label=${'Cantidad' + (p ? ' (' + (fac > 1 ? p.unidad_compra : p.unidad) + ')' : '')} req><${NumIn} valor=${f.cantidad} onNum=${(v) => setF({ ...f, cantidad: v })} />
        ${p && Number(p.factor) > 1 && html`<label class="nodijo"><input type="checkbox" checked=${f.en_unidad_compra} onChange=${(e) => setF({ ...f, en_unidad_compra: e.target.checked })} /> En ${p.unidad_compra} (1 = ${num(p.factor)} ${p.unidad})</label>`}<//>
      ${f.tipo !== 'salida' && html`<${Campo} label=${'Costo por ' + (p ? (fac > 1 ? p.unidad_compra : p.unidad) : 'unidad') + ' sin IVA'}><${NumIn} valor=${f.costo_unit} onNum=${(v) => setF({ ...f, costo_unit: v })} /><//>`}
      ${f.tipo === 'salida' && html`<${Campo} label="Para (placa)" req><${Combo} opciones=${unidades.map((u) => ({ v: u.placa, t: u.placa }))} valor=${f.destino} onChange=${(v) => setF({ ...f, destino: v })} /><//>`}
      <${Campo} label="Quién"><input class="in" value=${f.quien} onInput=${(e) => setF({ ...f, quien: e.target.value })} /><//>
      <${Campo} cls="full" label="Observación"><input class="in" value=${f.obs} onInput=${(e) => setF({ ...f, obs: e.target.value })} /><//>
      ${fac > 1 && f.cantidad && html`<div class="full hint">Entra como ${num(f.cantidad * fac)} ${p.unidad}${f.costo_unit ? ' a ' + dinero(f.costo_unit / fac) + ' c/u' : ''}.</div>`}
    </div>
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} disabled=${!f.producto_id || !f.cantidad || (f.tipo === 'salida' && !f.destino)} onClick=${() => accion(() => rpc('movimiento_bodega', { p: f }), 'Movimiento registrado').then(onListo)}>Registrar<//></div>`;
  }}<//><//>`;
}
function Producto({ p, onCerrar, onListo }) {
  const [f, setF] = useState({ ...p });
  const campos = ['codigo', 'nombre', 'unidad', 'unidad_compra', 'factor', 'minimo', 'activo'];
  const fila = () => Object.fromEntries(campos.filter((k) => f[k] !== undefined).map((k) => [k, f[k] === '' ? null : f[k]]));
  return html`<${Modal} titulo=${p.id ? p.nombre : 'Nuevo producto de bodega'} onClose=${onCerrar} ancho="620">
    <div class="grid">
      ${['codigo', 'nombre', 'unidad', 'unidad_compra'].map((k) => html`<${Campo} label=${{ codigo: 'Código', nombre: 'Nombre', unidad: 'Unidad de uso (galón)', unidad_compra: 'Unidad de compra (cubeta)' }[k]}><input class="in" value=${f[k] || ''} onInput=${(e) => setF({ ...f, [k]: e.target.value })} /><//>`)}
      <${Campo} label="Factor (unidades de uso por unidad de compra)"><${NumIn} valor=${f.factor} onNum=${(v) => setF({ ...f, factor: v || 1 })} /><//>
      <${Campo} label="Mínimo"><${NumIn} valor=${f.minimo} onNum=${(v) => setF({ ...f, minimo: v || 0 })} /><//>
      ${p.id && html`<${Campo} label="Activo"><label class="nodijo"><input type="checkbox" checked=${f.activo !== false} onChange=${(e) => setF({ ...f, activo: e.target.checked })} /> Se usa</label><//>`}
    </div>
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} disabled=${!String(f.codigo || '').trim() || !String(f.nombre || '').trim() || !String(f.unidad || '').trim()}
        onClick=${() => accion(() => q(p.id ? sb.from('taller_productos').update(fila()).eq('id', p.id) : sb.from('taller_productos').insert(fila())), 'Producto guardado').then(onListo)}>Guardar<//></div>
  <//>`;
}

/* ------------------------------------------------------------------ costos */
function Costos() {
  const [anio, setAnio] = useState(hoyISO().slice(0, 4));
  const c = useCarga(async () => ({
    u: await q(sb.from('taller_v_costo_unidad').select('*').order('placa')),
    o: await todas(() => sb.from('taller_v_ordenes').select('placa, fecha, fecha_fin, costo_trabajo, bodega_suma, estado, para_bodega').in('estado', ['finalizada', 'cerrada']).eq('para_bodega', false))
  }), []);
  return html`<${Estado} c=${c}>${({ u, o }) => {
    const meses = Array.from({ length: 12 }, (_, i) => anio + '-' + String(i + 1).padStart(2, '0'));
    const tabla = {};
    o.filter((x) => String(x.fecha_fin || x.fecha).startsWith(anio)).forEach((x) => {
      const m = String(x.fecha_fin || x.fecha).slice(0, 7); tabla[x.placa] = tabla[x.placa] || {};
      tabla[x.placa][m] = r2((tabla[x.placa][m] || 0) + Number(x.costo_trabajo) + Number(x.bodega_suma || 0));
    });
    const placas = Object.keys(tabla).sort();
    const filasXls = placas.map((p) => Object.fromEntries([['Unidad', p]].concat(meses.map((m) => [m, tabla[p][m] || 0])).concat([['Total', r2(meses.reduce((s, m) => s + (tabla[p][m] || 0), 0))]])));
    return html`<${Card} titulo="Costo por unidad (acumulado)" flush><div class="scroll"><table><thead><tr><th>Unidad</th><th class="num">Órdenes</th><th class="num">Bodega sin orden</th><th class="num">Combustible</th><th class="num">Total</th></tr></thead>
      <tbody>${u.map((x) => html`<tr><td class="mono">${x.placa}</td><td class="num mono">${dinero(x.ordenes)}</td><td class="num mono">${dinero(x.bodega_sin_orden)}</td><td class="num mono">${dinero(x.combustible)}</td>
        <td class="num mono"><b>${dinero(Number(x.ordenes) + Number(x.bodega_sin_orden) + Number(x.combustible))}</b></td></tr>`)}</tbody></table></div><//>
    <${Card} titulo=${'Reporte anual de taller ' + anio} acciones=${html`<input class="in" style="width:90px" value=${anio} onInput=${(e) => setAnio(e.target.value)} /><${Btn} sm variant="ghost" onClick=${() => descargarExcel('Taller_costos_' + anio + '.xlsx', { Costos: filasXls })}>Excel<//>`} flush>
      <div class="scroll"><table><thead><tr><th>Unidad</th>${meses.map((m) => html`<th class="num">${m.slice(5)}</th>`)}<th class="num">Total</th></tr></thead>
      <tbody>${placas.map((p) => html`<tr><td class="mono">${p}</td>${meses.map((m) => html`<td class="num mono small">${tabla[p][m] ? num(tabla[p][m]) : ''}</td>`)}<td class="num mono"><b>${dinero(meses.reduce((s, m) => s + (tabla[p][m] || 0), 0))}</b></td></tr>`)}</tbody></table></div><//>`;
  }}<//>`;
}

/* ------------------------------------------------------------------ proveedores */
function Proveedores() {
  const [t, setT] = useState('');
  const [ed, setEd] = useState(null);
  const c = useCarga(async () => {
    const [ps, cs, ks] = await Promise.all([q(sb.from('taller_proveedores').select('*').order('nombre')), todas(() => sb.from('taller_prov_contactos').select('*').order('id')), todas(() => sb.from('taller_prov_cuentas').select('*').order('id'))]);
    ps.forEach((p) => { p.taller_prov_contactos = cs.filter((x) => x.prov_id === p.id); p.taller_prov_cuentas = ks.filter((x) => x.prov_id === p.id); });
    return ps;
  }, []);
  return html`<${Estado} c=${c}>${(l) => {
    const k = t.trim().toLowerCase();
    const f = l.filter((p) => !k || [p.nombre, p.rubro, p.contacto, p.telefono].join(' ').toLowerCase().includes(k));
    return html`<div class="filters row" style="gap:10px;margin-bottom:12px"><input class="in" style="max-width:320px" placeholder="Buscar proveedor o rubro" value=${t} onInput=${(e) => setT(e.target.value)} />
      <div style="flex:1"></div>${!RO && html`<${Btn} onClick=${() => setEd({ nombre: '', activo: true, es_mecanico: false })}>+ Proveedor<//>`}</div>
    <${Card} flush><div class="scroll"><table><thead><tr><th>Proveedor</th><th>Rubro</th><th>Contacto</th><th>Cuentas</th><th></th></tr></thead>
      <tbody>${f.map((p) => html`<tr class=${p.activo ? '' : 'rechazado'}><td><b>${p.nombre}</b>${p.es_mecanico ? html` <${Chip} tono="gold">mecánico<//>` : ''}${p.nrc ? html`<div class="sub">NRC ${p.nrc}</div>` : ''}</td>
        <td class="small">${p.rubro || ''}</td><td class="small">${[p.contacto, p.telefono].filter(Boolean).join(' · ')}${p.taller_prov_contactos.map((x) => html`<div class="sub">${[x.nombre, x.telefono].filter(Boolean).join(' · ')}</div>`)}</td>
        <td class="small">${p.taller_prov_cuentas.map((x) => html`<div>${x.banco} <span class="mono">${x.cuenta}</span> ${x.tipo || ''}</div>`)}</td>
        <td>${!RO && html`<${Btn} sm variant="ghost" onClick=${() => setEd(p)}>Editar<//>`}</td></tr>`)}</tbody></table></div><//>
    ${ed && html`<${Proveedor} p=${ed} onCerrar=${() => setEd(null)} onListo=${() => { setEd(null); c.recargar(); }} />`}`;
  }}<//>`;
}
function Proveedor({ p, onCerrar, onListo }) {
  const [f, setF] = useState({ ...p });
  const campos = ['nombre', 'rubro', 'contacto', 'telefono', 'correo', 'nrc', 'condiciones', 'obs', 'es_mecanico', 'activo'];
  const fila = () => Object.fromEntries(campos.map((k) => [k, f[k] === '' ? null : f[k]]));
  const [ct, setCt] = useState({ nombre: '', telefono: '' });
  const [cu, setCu] = useState({ banco: '', cuenta: '', tipo: '', titular: '' });
  return html`<${Modal} titulo=${p.id ? p.nombre : 'Nuevo proveedor'} onClose=${onCerrar} ancho="820">
    <div class="grid">${['nombre', 'rubro', 'contacto', 'telefono', 'correo', 'nrc', 'condiciones'].map((k) => html`<${Campo} label=${k[0].toUpperCase() + k.slice(1)}><input class="in" value=${f[k] || ''} onInput=${(e) => setF({ ...f, [k]: e.target.value })} /><//>`)}
      <${Campo} label="Tipo"><label class="nodijo"><input type="checkbox" checked=${f.es_mecanico} onChange=${(e) => setF({ ...f, es_mecanico: e.target.checked })} /> Es mecánico (va a lotes de pago)</label>
        <label class="nodijo"><input type="checkbox" checked=${f.activo} onChange=${(e) => setF({ ...f, activo: e.target.checked })} /> Activo</label><//>
      <${Campo} cls="full" label="Observaciones"><input class="in" value=${f.obs || ''} onInput=${(e) => setF({ ...f, obs: e.target.value })} /><//></div>
    ${p.id && html`<h4 style="margin:14px 0 6px">Contactos y cuentas</h4>
      ${(p.taller_prov_contactos || []).map((x) => html`<div class="row" style="justify-content:space-between"><span>${[x.nombre, x.telefono].filter(Boolean).join(' · ')}</span><button class="linkbtn" onClick=${() => accion(() => q(sb.from('taller_prov_contactos').delete().eq('id', x.id))).then(onListo)}>quitar</button></div>`)}
      <div class="row" style="gap:8px;margin:6px 0"><input class="in" placeholder="Nombre" value=${ct.nombre} onInput=${(e) => setCt({ ...ct, nombre: e.target.value })} /><input class="in" placeholder="Teléfono" value=${ct.telefono} onInput=${(e) => setCt({ ...ct, telefono: e.target.value })} />
        <${Btn} sm variant="ghost" disabled=${!ct.nombre.trim() && !ct.telefono.trim()} onClick=${() => accion(() => q(sb.from('taller_prov_contactos').insert({ prov_id: p.id, nombre: ct.nombre || null, telefono: ct.telefono || null })), 'Contacto agregado').then(onListo)}>+ Contacto<//></div>
      ${(p.taller_prov_cuentas || []).map((x) => html`<div class="row" style="justify-content:space-between"><span>${x.banco} <span class="mono">${x.cuenta}</span> ${x.tipo || ''} ${x.titular || ''}</span><button class="linkbtn" onClick=${() => accion(() => q(sb.from('taller_prov_cuentas').delete().eq('id', x.id))).then(onListo)}>quitar</button></div>`)}
      <div class="row" style="gap:8px;margin:6px 0">${['banco', 'cuenta', 'tipo', 'titular'].map((k) => html`<input class="in" placeholder=${k} value=${cu[k]} onInput=${(e) => setCu({ ...cu, [k]: e.target.value })} />`)}
        <${Btn} sm variant="ghost" disabled=${!cu.cuenta.trim()} onClick=${() => accion(() => q(sb.from('taller_prov_cuentas').insert({ prov_id: p.id, ...cu })), 'Cuenta agregada').then(onListo)}>+ Cuenta<//></div>`}
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} disabled=${!String(f.nombre || '').trim()} onClick=${() => accion(() => q(p.id ? sb.from('taller_proveedores').update(fila()).eq('id', p.id) : sb.from('taller_proveedores').insert(fila())), 'Proveedor guardado').then(onListo)}>Guardar<//></div>
  <//>`;
}

/* ------------------------------------------------------------------ tarifario */
function Tarifario() {
  const [t, setT] = useState('');
  const [ed, setEd] = useState(null);
  const c = useCarga(() => todas(() => sb.from('taller_tarifario').select('*').order('sistema').order('nombre')), []);
  return html`<${Estado} c=${c}>${(l) => {
    const k = t.trim().toLowerCase();
    const f = l.filter((x) => !k || (x.nombre + ' ' + (x.sistema || '')).toLowerCase().includes(k));
    return html`<div class="filters row" style="gap:10px;margin-bottom:12px"><input class="in" style="max-width:320px" placeholder="Buscar trabajo o sistema" value=${t} onInput=${(e) => setT(e.target.value)} />
      <span class="muted small">${l.length} trabajos del mecánico</span><div style="flex:1"></div>${!RO && html`<${Btn} onClick=${() => setEd({ nombre: '', precio: 0, sistema: '', activo: true })}>+ Trabajo<//>`}</div>
    <${Card} flush><div class="scroll"><table><thead><tr><th>Sistema</th><th>Trabajo</th><th class="num">Precio</th><th></th></tr></thead>
      <tbody>${f.map((x) => html`<tr class=${x.activo ? '' : 'rechazado'}><td class="small">${x.sistema || ''}</td><td>${x.nombre}</td><td class="num mono">${dinero(x.precio)}</td><td>${!RO && html`<${Btn} sm variant="ghost" onClick=${() => setEd(x)}>Editar<//>`}</td></tr>`)}</tbody></table></div><//>
    ${ed && html`<${Trabajo} x=${ed} onCerrar=${() => setEd(null)} onListo=${() => { setEd(null); c.recargar(); }} />`}`;
  }}<//>`;
}
function Trabajo({ x, onCerrar, onListo }) {
  const [f, setF] = useState({ nombre: x.nombre, precio: x.precio, sistema: x.sistema || '', activo: x.activo });
  return html`<${Modal} titulo=${x.id ? 'Editar trabajo' : 'Nuevo trabajo'} onClose=${onCerrar} ancho="640">
    <div class="grid"><${Campo} cls="full" label="Trabajo"><textarea class="in" rows="2" value=${f.nombre} onInput=${(e) => setF({ ...f, nombre: e.target.value })}></textarea><//>
      <${Campo} label="Sistema"><input class="in" value=${f.sistema} onInput=${(e) => setF({ ...f, sistema: e.target.value })} /><//>
      <${Campo} label="Precio"><${NumIn} valor=${f.precio} onNum=${(v) => setF({ ...f, precio: v || 0 })} /><//>
      <${Campo} label="Activo"><label class="nodijo"><input type="checkbox" checked=${f.activo} onChange=${(e) => setF({ ...f, activo: e.target.checked })} /> Se usa</label><//></div>
    <div class="row end" style="margin-top:14px"><${Btn} variant="ghost" onClick=${onCerrar}>Cancelar<//>
      <${Btn} disabled=${!f.nombre.trim()} onClick=${() => accion(() => q(x.id ? sb.from('taller_tarifario').update({ ...f, sistema: f.sistema || null }).eq('id', x.id) : sb.from('taller_tarifario').insert({ ...f, sistema: f.sistema || null })), 'Tarifario guardado').then(onListo)}>Guardar<//></div>
  <//>`;
}
