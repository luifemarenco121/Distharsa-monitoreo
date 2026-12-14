// Módulo ABONOS (pasos 18 y 19): la monitora registra el abono que le dicta el motorista.
// Cliente, número de la nota de abono, factura a la que va (obligatoria), monto, forma de pago
// y el saldo que dictó el motorista (se compara al momento con el libro). Foto del comprobante
// (transferencia) o del cheque. Cuenta en el estado de cuenta cuando: efectivo → Diana lo
// confirma; transferencia → Gloria la confirma; cheque → se registra su número de reserva.
import {
  html, useState, useEffect, Pagina, Card, Btn, Campo, Chip, Banner, Vacio, Tabs, Seg, Modal, Estado, useCarga, accion,
  BuscadorCliente, NumIn, Combo, dinero, fecha, fechaHora, ClienteTxt, toast
} from '../ui.js';
import { sb, q, rpc, hoyISO } from '../supabase-client.js';

export const FORMAS = [{ v: 'efectivo', l: 'Efectivo' }, { v: 'transferencia', l: 'Transferencia' }, { v: 'cheque', l: 'Cheque' }];
export const etiquetaForma = (f) => (FORMAS.find((x) => x.v === f) || {}).l || f;
export const TONO_ABONO = { reportado: 'amber', confirmado: 'teal', rechazado: 'red', anulado: 'red' };
export const ETQ_ABONO = { reportado: 'por confirmar', confirmado: 'confirmado', rechazado: 'rechazado', anulado: 'anulado' };
export const ETQ_CHEQUE = { por_reservar: 'por reservar', reservado: 'reservado', rebotado: 'rebotado' };

export default function Abonos({ ctx }) {
  const tab = ctx.params.tab === 'mios' ? 'mios' : 'nuevo';
  return html`<${Pagina} titulo="Abonos" texto="Registre la nota de abono que le dicta el motorista. Efectivo: lo confirma Diana · transferencia: la confirma Gloria · cheque: cuenta cuando se reserva.">
    <${Tabs} valor=${tab} onChange=${(t) => ctx.navegar('abonos', t === 'mios' ? { tab: t } : {})}
      opciones=${[{ id: 'nuevo', label: 'Registrar abono' }, { id: 'mios', label: 'Mis abonos' }]} />
    ${tab === 'nuevo'
      ? html`<${Card} titulo="Nuevo abono"><${FormAbono} clienteCodigo=${ctx.params.cliente} onListo=${() => ctx.navegar('abonos', { tab: 'mios' })} /><//>`
      : html`<${MisAbonos} ctx=${ctx} />`}
  <//>`;
}

/* Reduce la foto antes de subirla (un comprobante no necesita más de 1600 px) */
async function comprimir(file) {
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.72));
    if (blob) return blob;
  } catch (e) { /* formato que el navegador no abre: se sube tal cual si es imagen común */ }
  if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size < 3 * 1024 * 1024) return file;
  throw new Error('No se pudo leer la foto. Tómela de nuevo o mándela como JPG.');
}

export async function urlFoto(pathFoto) {
  const { data, error } = await sb.storage.from('comprobantes').createSignedUrl(pathFoto, 600);
  if (error) throw new Error('No se pudo abrir la foto: ' + error.message);
  return data.signedUrl;
}
export function VerFoto({ path: p }) {
  const [url, setUrl] = useState(null);
  if (!p) return html`<span class="muted small">sin foto</span>`;
  return html`<${Btn} sm variant="ghost" onClick=${async () => { try { setUrl(await urlFoto(p)); } catch (e) { toast(e.message, 'error'); } }}>Ver foto<//>
    ${url && html`<${Modal} titulo="Comprobante" onClose=${() => setUrl(null)} ancho="760"><img src=${url} class="foto-comp" alt="Comprobante" /><//>`}`;
}

/* Formulario de abono. Se usa aquí, desde la llamada y desde el estado de cuenta. */
export function FormAbono({ clienteCodigo, onListo }) {
  const hoy = hoyISO();
  const [cli, setCli] = useState(null);
  const [pend, setPend] = useState(null);
  const [base, setBase] = useState(null);   // saldo del libro menos lo reportado sin confirmar
  const [f, setF] = useState({ nota_numero: '', monto: null, saldo_dictado: null, forma: '', fecha: hoy, factura: '', factura_texto: '', banco: '', numero: '', reserva: 'hoy', fecha_reserva: hoy, nota: '' });
  const [foto, setFoto] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    if (!clienteCodigo) return;
    q(sb.from('clientes').select('codigo, nombre, categoria, ruta, saldo_sistema').eq('codigo', clienteCodigo).maybeSingle()).then((c) => c && setCli(c)).catch(() => {});
  }, [clienteCodigo]);
  useEffect(() => {
    setPend(null); setF((x) => ({ ...x, factura: '', factura_texto: '' }));
    if (!cli) return;
    rpc('facturas_pendientes', { p_cliente: cli.codigo }).then((l) => setPend(l || [])).catch(() => setPend([]));
    setBase(null); rpc('saldo_para_abono', { p_cliente: cli.codigo }).then((v) => setBase(Number(v))).catch(() => setBase(null));
  }, [cli && cli.codigo]);

  const hayPend = !!(pend && pend.length);
  const libro = hayPend ? Math.round(pend.reduce((a, x) => a + Number(x.saldo), 0) * 100) / 100 : 0;
  const porConf = base != null ? Math.round((libro - base) * 100) / 100 : 0;
  const despues = Math.round(((base != null ? base : libro) - (f.monto || 0)) * 100) / 100;
  const elegida = hayPend && pend.find((x) => String(x.id) === f.factura);
  const sobra = elegida && f.monto > Number(elegida.saldo) ? Math.round((f.monto - Number(elegida.saldo)) * 100) / 100 : 0;
  const noCuadra = f.saldo_dictado != null && hayPend && Math.abs(f.saldo_dictado - despues) > 0.01;
  const faltas = [];
  if (!cli) faltas.push('Elija el cliente que da el abono');
  if (!f.nota_numero.trim()) faltas.push('Número de la nota de abono');
  if (cli && pend && hayPend && !f.factura) faltas.push('Escoja a qué factura va');
  if (cli && pend && !hayPend && !f.factura_texto.trim()) faltas.push('Número de la factura que abona');
  if (!f.monto || f.monto <= 0) faltas.push('Escriba el monto');
  if (f.saldo_dictado == null) faltas.push('Saldo que dictó el motorista');
  if (!f.forma) faltas.push('Elija la forma de pago');
  if (f.forma === 'cheque' && !f.numero.trim()) faltas.push('Número del cheque');
  if (f.forma === 'cheque' && f.reserva === 'posfechado' && !(f.fecha_reserva > hoy)) faltas.push('Fecha del cheque posfechado (después de hoy)');
  if ((f.forma === 'transferencia' || f.forma === 'cheque') && !foto) faltas.push(f.forma === 'cheque' ? 'Foto del cheque' : 'Foto del comprobante');

  async function guardar() {
    setOcupado(true);
    const id = crypto.randomUUID();
    let fotoPath = null;
    try {
      if (foto) {
        const blob = await comprimir(foto);
        fotoPath = cli.codigo + '/' + id + '.jpg';
        const { error } = await sb.storage.from('comprobantes').upload(fotoPath, await blob.arrayBuffer(), { contentType: 'image/jpeg', upsert: false });
        if (error) throw new Error('No se pudo subir la foto: ' + error.message);
      }
    } catch (e) { toast(e.message, 'error', 7000); setOcupado(false); return; }
    try {
      await accion(() => rpc('registrar_abono', { p: {
        id, cliente: cli.codigo, monto: f.monto, forma: f.forma, fecha: f.fecha,
        nota_numero: f.nota_numero.trim(), saldo_dictado: f.saldo_dictado,
        factura_id: hayPend ? Number(f.factura) : null,
        factura_texto: hayPend ? null : f.factura_texto,
        banco: f.forma === 'cheque' ? f.banco : null, numero: f.forma !== 'efectivo' ? f.numero : null,
        fecha_reserva: f.forma === 'cheque' ? (f.reserva === 'hoy' ? hoy : f.fecha_reserva) : null,
        foto_path: fotoPath, nota: f.nota } }),
        f.forma === 'transferencia' ? 'Abono registrado: Gloria confirma la transferencia'
          : f.forma === 'cheque' ? 'Abono registrado: cuenta cuando se registre la reserva del cheque' : 'Abono registrado: Diana lo confirma');
      onListo && onListo();
    } catch (e) { setOcupado(false); }
  }

  return html`<div class="form-abono">
    <${Campo} label="Cliente que da el abono" req>
      ${cli ? html`<div class="row" style="gap:10px;align-items:center"><${ClienteTxt} codigo=${cli.codigo} nombre=${cli.nombre} cat=${cli.categoria} />
          <span class="muted small">ruta ${cli.ruta || '—'}</span><${Btn} sm variant="ghost" onClick=${() => setCli(null)}>Cambiar<//></div>`
        : html`<${BuscadorCliente} onElegir=${setCli} />`}
    <//>
    <div class="grid">
      <${Campo} label="Número de nota de abono" req><input class=${'in mono' + (!f.nota_numero.trim() ? ' bad' : '')} placeholder="Correlativo del talonario" value=${f.nota_numero} onInput=${(e) => set('nota_numero')(e.target.value)} /><//>
      <${Campo} label="Fecha en que pagó"><input class="in" type="date" max=${hoy} value=${f.fecha} onChange=${(e) => set('fecha')(e.target.value)} /><//>
    </div>
    ${cli && pend && (hayPend
      ? html`<${Campo} label="¿A qué factura va?" req>
          <${Combo} valor=${f.factura} label="Factura" bad=${!f.factura} onChange=${set('factura')} placeholder="Escoja la factura"
            opciones=${pend.map((x) => ({ v: String(x.id), t: x.documento + ' · ' + fecha(x.fecha), sub: 'saldo ' + dinero(x.saldo) + (x.dias_vencida > 0 ? ' · vencida ' + x.dias_vencida + ' días' : '') }))} />
          ${sobra > 0 && html`<div class="hint">El abono es mayor que el saldo de esa factura: lo que sobra (${dinero(sobra)}) se aplica a la factura más vieja.</div>`}
        <//>`
      : html`<${Campo} label="Número de factura que abona" req>
          <input class=${'in mono' + (!f.factura_texto.trim() ? ' bad' : '')} value=${f.factura_texto} onInput=${(e) => set('factura_texto')(e.target.value)} />
          <div class="hint">Este cliente no tiene facturas pendientes en el estado de cuenta: Diana la revisa.</div>
        <//>`)}
    <div class="grid">
      <${Campo} label="Monto ($)" req><${NumIn} cls=${'in mono' + (!f.monto ? ' bad' : '')} valor=${f.monto ?? ''} onNum=${set('monto')} /><//>
      <${Campo} label="Saldo que dictó el motorista ($)" req><${NumIn} cls=${'in mono' + (f.saldo_dictado == null ? ' bad' : '')} valor=${f.saldo_dictado ?? ''} onNum=${set('saldo_dictado')} /><//>
    </div>
    ${hayPend && html`<div class=${'saldo-cmp' + (noCuadra ? ' mal' : f.saldo_dictado != null ? ' bien' : '')}>
      Saldo en el estado de cuenta ${dinero(libro)}${porConf > 0.005 ? html` · menos ${dinero(porConf)} en abonos por confirmar` : ''} · después de este abono <b>${dinero(despues)}</b>
      ${f.saldo_dictado != null && (noCuadra
        ? html`<div><b>No cuadra</b> con lo que dictó el motorista (${dinero(f.saldo_dictado)}, diferencia ${dinero(f.saldo_dictado - despues)}). Se puede registrar: queda marcado para revisar.</div>`
        : html`<div>Cuadra con lo que dictó el motorista.</div>`)}
    </div>`}
    <${Campo} label="Forma de pago" req><${Seg} opciones=${FORMAS} valor=${f.forma} mal=${!f.forma} onChange=${set('forma')} /><//>
    ${f.forma === 'transferencia' && html`<${Campo} label="Número de transferencia (si lo trae)"><input class="in" value=${f.numero} onInput=${(e) => set('numero')(e.target.value)} /><//>`}
    ${f.forma === 'cheque' && html`<div class="grid">
      <${Campo} label="Banco"><input class="in" value=${f.banco} onInput=${(e) => set('banco')(e.target.value)} /><//>
      <${Campo} label="Número de cheque" req><input class=${'in mono' + (!f.numero.trim() ? ' bad' : '')} value=${f.numero} onInput=${(e) => set('numero')(e.target.value)} /><//>
      <${Campo} label="¿Cuándo se reserva?" req>
        <${Seg} opciones=${[{ v: 'hoy', l: 'Hoy' }, { v: 'posfechado', l: 'Posfechado' }]} valor=${f.reserva} onChange=${(v) => set('reserva')(v || 'hoy')} />
        ${f.reserva === 'posfechado' && html`<input class="in" type="date" min=${hoy} style="margin-top:6px" value=${f.fecha_reserva} onChange=${(e) => set('fecha_reserva')(e.target.value)} />`}
      <//>
    </div>`}
    ${f.forma && html`<${Campo} label=${f.forma === 'cheque' ? 'Foto del cheque' : f.forma === 'transferencia' ? 'Foto del comprobante' : 'Foto del recibo (opcional)'} req=${f.forma !== 'efectivo'}>
      <input class="in" type="file" accept="image/*" capture="environment" onChange=${(e) => setFoto(e.target.files[0] || null)} />
      ${foto && html`<div class="hint">${foto.name} · ${Math.round(foto.size / 1024)} KB (se reduce antes de subir)</div>`}
    <//>`}
    <${Campo} label="Nota (opcional)"><input class="in" value=${f.nota} placeholder="Ej.: lo recibió el motorista Juan" onInput=${(e) => set('nota')(e.target.value)} /><//>
    ${faltas.length > 0 && html`<div class="hint warn">Falta: ${faltas.join(' · ')}</div>`}
    <div class="row end" style="margin-top:12px"><${Btn} disabled=${faltas.length > 0 || ocupado} onClick=${guardar}>${ocupado ? 'Guardando…' : 'Registrar abono'}<//></div>
  </div>`;
}

function MisAbonos({ ctx }) {
  const c = useCarga(() => q(sb.from('v_cxc_abonos').select('*').eq('registrado_por', ctx.uid).order('registrado_en', { ascending: false }).limit(200)), []);
  return html`<${Estado} c=${c}>${(l) => html`<${Card} titulo="Mis abonos" flush>
    ${!l.length ? html`<${Vacio} titulo="Todavía no ha registrado abonos" />` : html`<div class="scroll"><table>
      <thead><tr><th>Registrado</th><th>Nota</th><th>Cliente</th><th>Factura</th><th class="num">Monto</th><th>Forma</th><th>Estado</th><th></th></tr></thead>
      <tbody>${l.map((a) => html`<tr>
        <td class="mono">${fechaHora(a.registrado_en)}</td>
        <td class="mono">${a.nota_numero || '—'}</td>
        <td><${ClienteTxt} codigo=${a.cliente} nombre=${a.cliente_nombre} cat=${a.categoria} /></td>
        <td class="mono">${a.factura_doc || a.factura_texto || '—'}</td>
        <td class="num mono">${dinero(a.monto)}${a.revisar_saldo ? html`<div><${Chip} tono="amber">revisar saldo<//></div>` : ''}</td>
        <td>${etiquetaForma(a.forma)}${a.forma === 'cheque' ? html`<div class="sub">${a.numero || ''} · ${a.reserva_numero ? 'reserva ' + a.reserva_numero : 'reservar ' + fecha(a.fecha_reserva)}</div>` : ''}</td>
        <td><${Chip} tono=${TONO_ABONO[a.estado]}>${ETQ_ABONO[a.estado]}<//>${a.motivo ? html`<div class="sub">${a.motivo}</div>` : ''}</td>
        <td><${VerFoto} path=${a.foto_path} /></td></tr>`)}</tbody></table></div>`}
  <//>`}<//>`;
}
