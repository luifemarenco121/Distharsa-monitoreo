// Taller (Karina): espacio reservado para acoplar el desarrollo aparte de Luis.
// Para integrarlo: reemplazar el contenido de esta vista (o importar aquí su módulo).
// Su acceso ya está controlado por el módulo 'taller' en usuario_modulos.
import { html, Pagina } from '../ui.js';

export default function Taller() {
  return html`<${Pagina} titulo="Taller" texto="Módulo reservado.">
    <div class="reservado">
      <div class="t">Este espacio está listo para el módulo de Taller</div>
      <p class="muted">Aquí se conectará el desarrollo de Taller que ya existe. El acceso ya está restringido
        a quienes tienen el módulo <b class="mono">taller</b> asignado.</p>
    </div>
  <//>`;
}
