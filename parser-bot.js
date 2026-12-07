/* =====================================================================
   parser-bot.js · DISTHARSA Monitoreo · Paso 2
   Convierte la nota libre de una llamada en una PROPUESTA estructurada
   (consumo por producto, cobro, alertas). Determinístico: misma nota +
   misma versión del diccionario = misma propuesta. Sin IA, sin red, sin
   dependencias. La monitora revisa la propuesta y lo que ella confirma
   se guarda como datos_autorizados; la propuesta cruda queda en
   propuesta_bot junto con parser_version y dic_version.

   Reglas (ver LEEME_parser.md):
    1. Gana el alias más largo (mc25 antes que mc). También prueba pegar
       dos fichas: "mc 25" → mc25.
    2. Un alias con requiere_numero solo cuenta si hay un número o una
       unidad a ≤ ventana_tokens palabras, en la misma cláusula.
    3. excluir_si: si una de esas palabras está cerca, el alias se ignora.
    4. Entre destinos del mismo alias gana la prioridad menor. Empate =
       no elige: devuelve candidatos y marca para revisión.
    5. confirmar = propone, pero la línea queda marcada.
    6. Cualquier proveedor que no sea DISTHARSA es competencia (incluye
       LEVUNI y los molinos), sin excepción.
   ===================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ParserBot = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = 'parser-bot 1.0.0';

  /* "." después de estas palabras no corta la cláusula (dist. molina) */
  var ABREV = { dist: 1, c: 1, cia: 1, sr: 1, sra: 1, depto: 1, distrib: 1 };

  /* palabras que no se reportan como "sin reconocer" */
  var VACIAS = ('a al algo algun alguna ahi aqui asi aun ayer bien bueno buena cada casi como con contra cual ' +
    'cuando de del desde dia dias dice dijo donde dos el ella ellos en entre era es esa ese eso esta este esto estan ' +
    'esta hace hay hoy la las le les lo los mas me mes meses mi mientras muy nada ni no nos nosotros o otra otro ' +
    'para pero poco por porque pues que quiere quien se sea segun ser si sin sobre solo su sus tal tambien tiene ' +
    'tienen todo todos tres un una uno unos va van ya yo cliente clienta senor senora don dona compra compran ' +
    'vende venden lleva llevan pide pidio pedido queja quejo precio precios harina manteca azucar dueno duena ' +
    'negocio panaderia tienda semana manana tarde noche luego despues antes ahora vez veces proximo proxima ' +
    'llamar llamo llamada contesto contesta hablar hablo mando manda paga pago pagar debe saldo nuevo nueva ' +
    'buen mal mejor peor igual mismo misma usa usan ocupa ocupan trabaja trabajan hace hacen gusta les').split(' ');
  var ES_VACIA = {};
  VACIAS.forEach(function (w) { ES_VACIA[w] = 1; });

  /* frases fijas que dicen "nos compra a nosotros" */
  var NOSOTROS = [['a', 'nosotros'], ['con', 'nosotros'], ['distharsa'], ['nos', 'compra'], ['nos', 'compran']];
  var PRECEDEN_PRECIO = { a: 1, en: 1, precio: 1, 'a.': 1 };

  // ------------------------------------------------------------------
  // Texto → fichas
  // ------------------------------------------------------------------
  function normalizar(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  function aNumero(t) {
    var s = t.replace(/^\$/, '');
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  var RE_FICHA = /\$?\d+(?:[.,]\d+)*|x\d+(?:[.,]\d+)?(?![a-z])|[a-z0-9]+(?:\/[a-z0-9]+)*|[,;.\n]/g;

  /* Devuelve [{t, tipo:'palabra'|'num'|'dinero', valor, i, cl}] — cl = número de cláusula */
  function tokenizar(texto) {
    var s = normalizar(texto).replace(/\r/g, '').replace(/\$\s+(?=\d)/g, '$');
    var fichas = [];
    var cl = 0;
    var m;
    RE_FICHA.lastIndex = 0;
    while ((m = RE_FICHA.exec(s)) !== null) {
      var t = m[0];
      if (t === ',' || t === ';' || t === '\n') { cl++; continue; }
      if (t === '.') {
        var prev = fichas[fichas.length - 1];
        if (!(prev && ABREV[prev.t])) cl++;
        continue;
      }
      var f = { t: t, tipo: 'palabra', valor: null, i: fichas.length, cl: cl };
      if (/^\$\d/.test(t)) { f.tipo = 'dinero'; f.valor = aNumero(t); }
      else if (/^\d/.test(t)) { f.tipo = 'num'; f.valor = aNumero(t); }
      else if (/^x\d/.test(t)) { f.tipo = 'num'; f.valor = aNumero(t.slice(1)); f.t = t.slice(1); }
      fichas.push(f);
    }
    return fichas;
  }

  function clave(texto) {
    return tokenizar(texto).map(function (f) { return f.t; }).join(' ');
  }

  // ------------------------------------------------------------------
  // Diccionario
  // ------------------------------------------------------------------
  /* datos = { version, alias[], productos[], marcas[], equivalencias[], actores[] }
     (las filas tal cual vienen de Supabase; ver cargarDiccionario) */
  function compilar(datos) {
    var dic = {
      version: datos.version, mapa: {}, maxN: 1, unidades: {},
      productos: {}, marcas: {}, actores: {}, equivalencias: {}, productosDeProveedor: {}
    };
    (datos.alias || []).forEach(function (a) {
      if (a.activo === false) return;
      var k = clave(a.alias);
      if (!k) return;
      var n = k.split(' ').length;
      if (n > dic.maxN) dic.maxN = n;
      (dic.mapa[k] = dic.mapa[k] || []).push({
        alias: a.alias, tipo: a.tipo, destino: a.destino,
        prioridad: a.prioridad == null ? 100 : a.prioridad,
        requiere_numero: !!a.requiere_numero,
        ventana: a.ventana_tokens == null ? 2 : a.ventana_tokens,
        confirmar: !!a.confirmar,
        excluir: (a.excluir_si || []).map(clave).filter(Boolean)
      });
      if (a.tipo === 'unidad' && n === 1) dic.unidades[k] = a.destino;
    });
    (datos.productos || []).forEach(function (p) {
      dic.productos[p.codigo] = p;
      (dic.productosDeProveedor[p.proveedor] = dic.productosDeProveedor[p.proveedor] || []).push(p.codigo);
    });
    (datos.marcas || []).forEach(function (m) { dic.marcas[m.codigo] = m; });
    (datos.actores || []).forEach(function (a) { dic.actores[a.codigo] = a; });
    (datos.equivalencias || []).slice()
      .sort(function (x, y) { return x.prioridad - y.prioridad; })
      .forEach(function (e) { (dic.equivalencias[e.marca] = dic.equivalencias[e.marca] || []).push(e.producto); });
    return dic;
  }

  // ------------------------------------------------------------------
  // Búsqueda de alias
  // ------------------------------------------------------------------
  var ORDEN_TIPO = ['negacion_consumo', 'cobro', 'producto', 'marca_competencia', 'actor', 'unidad', 'frecuencia'];

  function esCantidad(f, dic) {
    return f && (f.tipo === 'num' || f.tipo === 'dinero' || dic.unidades[f.t] !== undefined);
  }

  function hayNumeroCerca(fichas, ini, fin, ventana, dic) {
    var cl = fichas[ini].cl;
    for (var j = Math.max(0, ini - ventana); j < Math.min(fichas.length, fin + ventana); j++) {
      if (j >= ini && j < fin) continue;
      if (fichas[j].cl === cl && esCantidad(fichas[j], dic)) return true;
    }
    return false;
  }

  function hayExclusionCerca(fichas, ini, fin, excluir) {
    if (!excluir.length) return false;
    var a = Math.max(0, ini - 3), b = Math.min(fichas.length, fin + 3);
    var ventana = fichas.slice(a, b).map(function (f) { return f.t; }).join(' ');
    var propio = fichas.slice(ini, fin).map(function (f) { return f.t; }).join(' ');
    return excluir.some(function (e) {
      return e !== propio && (' ' + ventana + ' ').indexOf(' ' + e + ' ') >= 0;
    });
  }

  function filtrar(filas, fichas, ini, fin, dic) {
    return filas.filter(function (r) {
      if (r.requiere_numero && !hayNumeroCerca(fichas, ini, fin, r.ventana, dic)) return false;
      if (hayExclusionCerca(fichas, ini, fin, r.excluir)) return false;
      return true;
    });
  }

  function mismaClausula(fichas, ini, fin) {
    for (var j = ini + 1; j < fin; j++) if (fichas[j].cl !== fichas[ini].cl) return false;
    return true;
  }

  /* Busca el alias más largo que empieza en i. Devuelve {ini, fin, filas} o null.
     Si el alias termina en número y después viene una unidad ("azucar blanca 2
     fardos"), el número probablemente es la cantidad: se prefiere el alias más
     corto y se guarda el largo como alternativa, para que la monitora decida. */
  function buscarEn(fichas, i, dic) {
    var m = buscarLargo(fichas, i, dic, dic.maxN);
    if (!m || m.fin - m.ini < 2) return m;
    var ultima = fichas[m.fin - 1], sigue = fichas[m.fin];
    if (ultima.tipo === 'num' && sigue && sigue.cl === ultima.cl && dic.unidades[sigue.t] !== undefined) {
      var corto = buscarLargo(fichas, i, dic, m.fin - m.ini - 1);
      if (corto) { corto.alternativa = m; return corto; }
      m.numeroAmbiguo = true;
    }
    return m;
  }

  function buscarLargo(fichas, i, dic, maxN) {
    for (var n = Math.min(maxN, fichas.length - i); n >= 1; n--) {
      var fin = i + n;
      if (!mismaClausula(fichas, i, fin)) continue;
      var k = fichas.slice(i, fin).map(function (f) { return f.t; }).join(' ');
      var filas = dic.mapa[k] && filtrar(dic.mapa[k], fichas, i, fin, dic);
      if (filas && filas.length) return { ini: i, fin: fin, filas: filas, texto: k };
      // "mc 25" → "mc25": dos fichas pegadas valen como una de 2
      if (n === 2) {
        var pegado = fichas[i].t + fichas[i + 1].t;
        var filas2 = dic.mapa[pegado] && filtrar(dic.mapa[pegado], fichas, i, fin, dic);
        if (filas2 && filas2.length) return { ini: i, fin: fin, filas: filas2, texto: pegado, pegado: true };
      }
    }
    return null;
  }

  /* Resuelve los destinos de un tipo: prioridad menor gana, empate = sin elegir */
  function resolver(filas) {
    var orden = filas.slice().sort(function (a, b) { return a.prioridad - b.prioridad; });
    var p = orden[0].prioridad;
    var top = [], resto = [];
    orden.forEach(function (r) {
      var lista = r.prioridad === p ? top : resto;
      if (lista.indexOf(r.destino) < 0 && top.indexOf(r.destino) < 0) lista.push(r.destino);
    });
    var confirmar = orden.some(function (r) { return r.prioridad === p && r.confirmar; });
    if (top.length > 1) return { destino: null, candidatos: top.concat(resto), ambiguo: true, confirmar: true };
    return { destino: top[0], candidatos: resto, ambiguo: false, confirmar: confirmar };
  }

  // ------------------------------------------------------------------
  // Análisis
  // ------------------------------------------------------------------
  function analizar(texto, dic) {
    if (!dic || !dic.mapa) throw new Error('ParserBot: diccionario sin compilar');
    var fichas = tokenizar(texto);
    var items = [];          // todo lo reconocido, en orden
    var sinReconocer = [];
    var descartados = [];
    var usada = new Array(fichas.length);

    for (var i = 0; i < fichas.length;) {
      var m = buscarEn(fichas, i, dic);
      if (m) {
        var tipos = {};
        m.filas.forEach(function (r) { (tipos[r.tipo] = tipos[r.tipo] || []).push(r); });
        var tipo = ORDEN_TIPO.filter(function (t) { return tipos[t]; })[0];
        var it = {
          clase: tipo, ini: m.ini, fin: m.fin, cl: fichas[m.ini].cl, texto: m.texto,
          res: resolver(tipos[tipo]),
          otrosTipos: Object.keys(tipos).filter(function (t) { return t !== tipo; })
        };
        if (m.alternativa || m.numeroAmbiguo) {
          var alt = m.alternativa;
          var altDest = alt ? alt.filas.filter(function (r) { return r.tipo === tipo; }).map(function (r) { return r.destino; }) : [];
          it.res.confirmar = true;
          it.res.candidatos = unicos(it.res.candidatos.concat(altDest).filter(function (d) { return d !== it.res.destino; }));
          it.numeroAmbiguo = alt ? '"' + alt.texto + '" también es un alias (' + altDest.join(', ') + '); se tomó el número como cantidad'
                                 : 'El número final de "' + m.texto + '" podría ser la cantidad';
        }
        items.push(it);
        for (var j = m.ini; j < m.fin; j++) usada[j] = true;
        i = m.fin;
        continue;
      }
      var f = fichas[i];
      if (f.tipo === 'num' || f.tipo === 'dinero') {
        items.push({ clase: f.tipo, ini: i, fin: i + 1, cl: f.cl, texto: f.t, valor: f.valor });
        usada[i] = true;
      } else if (dic.mapa[f.t]) {
        descartados.push(f.t);          // alias conocido, pero sin el contexto que exige
      } else if (f.t.length >= 2 && !ES_VACIA[f.t]) {
        sinReconocer.push(f.t);
      }
      i++;
    }

    // frases "a nosotros"/"distharsa": señal de que nos compra
    var nosotros = [];
    fichas.forEach(function (f, k) {
      NOSOTROS.forEach(function (fr) {
        for (var q = 0; q < fr.length; q++) if (!fichas[k + q] || fichas[k + q].t !== fr[q]) return;
        var negado = fichas[k - 1] && fichas[k - 1].t === 'no';
        nosotros.push({ cl: f.cl, ini: k, negado: negado });
      });
    });
    sinReconocer = sinReconocer.filter(function (w) { return w !== 'nosotros' && w !== 'distharsa'; });

    var propuesta = {
      parser_version: VERSION,
      dic_version: dic.version,
      nota_original: texto,
      consumo: [],
      cobro: [],
      sin_reconocer: unicos(sinReconocer),
      alertas: [],
      bloques_sugeridos: [],
      requiere_revision: false
    };

    var clausulas = {};
    items.forEach(function (it) { (clausulas[it.cl] = clausulas[it.cl] || []).push(it); });
    Object.keys(clausulas).map(Number).sort(function (a, b) { return a - b; }).forEach(function (cl) {
      procesarClausula(clausulas[cl], cl, fichas, dic, propuesta, nosotros.filter(function (x) { return x.cl === cl; }));
    });

    if (propuesta.cobro.length) propuesta.bloques_sugeridos.push('cobro');
    if (propuesta.consumo.some(function (l) { return l.no_consume; })) propuesta.bloques_sugeridos.push('bajo_consumo');
    var codigosRaros = propuesta.sin_reconocer.filter(function (w) { return /\d/.test(w) || w.length <= 4; });
    if (descartados.length) propuesta.alertas.push({ codigo: 'alias_sin_contexto', texto: 'Alias ignorados por no tener cantidad cerca: ' + unicos(descartados).join(', ') });
    if (codigosRaros.length) propuesta.alertas.push({ codigo: 'sin_reconocer', texto: 'Palabras que parecen códigos y no están en el diccionario: ' + codigosRaros.join(', ') });
    propuesta.requiere_revision = propuesta.alertas.length > 0 ||
      propuesta.consumo.some(function (l) { return l.confirmar || l.alertas.length; }) ||
      propuesta.cobro.some(function (c) { return c.confirmar; });
    return propuesta;
  }

  function unicos(a) { return a.filter(function (x, k) { return a.indexOf(x) === k; }); }

  function cercano(lista, pos, preferirAnterior) {
    var ant = null, sig = null;
    lista.forEach(function (x) {
      if (x.ini <= pos) ant = x;
      else if (!sig) sig = x;
    });
    return preferirAnterior ? (ant || sig) : (sig || ant);
  }

  function procesarClausula(its, cl, fichas, dic, prop, nosotros) {
    var cabezas = its.filter(function (x) { return x.clase === 'producto' || x.clase === 'marca_competencia'; });
    var actores = its.filter(function (x) { return x.clase === 'actor'; });
    var unidades = its.filter(function (x) { return x.clase === 'unidad'; });
    var frecs = its.filter(function (x) { return x.clase === 'frecuencia'; });
    var cobros = its.filter(function (x) { return x.clase === 'cobro'; });
    var negs = its.filter(function (x) { return x.clase === 'negacion_consumo'; });
    var nums = its.filter(function (x) { return x.clase === 'num'; });
    var dineros = its.filter(function (x) { return x.clase === 'dinero'; });

    // Cantidades: número + unidad pegada; precio: $ o "a/en/precio N" sin unidad
    var cantidades = [], precios = [];
    nums.forEach(function (n) {
      var u = unidades.filter(function (x) { return x.ini === n.fin; })[0];
      var previa = fichas[n.ini - 1];
      if (!u && previa && PRECEDEN_PRECIO[previa.t] && cabezas.length && (n.valor % 1 !== 0 || n.valor >= 5)) {
        precios.push({ ini: n.ini, valor: n.valor, inferido: true });
        return;
      }
      cantidades.push({ ini: n.ini, valor: n.valor, unidad: u ? u.res.destino : null });
    });
    dineros.forEach(function (d) { precios.push({ ini: d.ini, valor: d.valor, inferido: false }); });
    // unidad antes del número ("qq 2") o unidad sola ("un saco")
    unidades.forEach(function (u) {
      var usadaPorNumero = nums.some(function (n) { return n.fin === u.ini; });
      if (usadaPorNumero) return;
      var n = cantidades.filter(function (c) { return c.ini === u.fin && !c.unidad; })[0];
      if (n) n.unidad = u.res.destino;
      else cantidades.push({ ini: u.ini, valor: null, unidad: u.res.destino });
    });

    // ---- cobro ----
    cobros.forEach(function (c) {
      var entrada = { tipo: c.res.destino, texto: c.texto, monto: null, frecuencia: null, confirmar: c.res.confirmar, alertas: [] };
      if (!cabezas.length) {
        var d = cercano(precios, c.ini, false);
        var n = d || cercano(cantidades.filter(function (x) { return !x.unidad; }), c.ini, false);
        if (n) entrada.monto = n.valor;
        if (n && !d) entrada.alertas.push({ codigo: 'monto_sin_signo', texto: 'Monto sin $; confirmar que es dinero' });
        var fr = frecs[0];
        if (fr) entrada.frecuencia = fr.res.destino;
      }
      if (entrada.alertas.length) entrada.confirmar = true;
      prop.cobro.push(entrada);
    });
    if (!cabezas.length && cobros.length) return;

    // ---- proveedor con un solo producto (p. ej. PROVAPAN → JA) ----
    if (!cabezas.length) {
      actores.forEach(function (a) {
        var act = dic.actores[a.res.destino];
        var lista = dic.productosDeProveedor[a.res.destino] || [];
        if (act && act.es_proveedor_distharsa && lista.length === 1 && (cantidades.length || negs.length)) {
          cabezas.push({
            clase: 'producto', ini: a.ini, fin: a.fin, cl: cl, texto: a.texto, desdeActor: true,
            res: { destino: lista[0], candidatos: [], ambiguo: false, confirmar: true }
          });
        }
      });
      if (!cabezas.length) {
        if (cantidades.length || frecs.length) {
          prop.alertas.push({ codigo: 'datos_sin_producto', texto: 'Cantidad o frecuencia sin producto reconocido: "' + textoDe(fichas, its) + '"' });
        }
        return;
      }
    }

    // ---- líneas de consumo ----
    var lineas = cabezas.map(function (h) {
      var l = {
        texto_original: null,
        producto: null, marca_competencia: null, candidatos: [], equivalentes: [],
        proveedor: null, nos_compra: null,
        cantidad: null, unidad: null, frecuencia: null, dia: null, precio: null,
        no_consume: false, solo_libras: false,
        confirmar: !!h.res.confirmar, alertas: [], _h: h, _desde: h.ini, _hasta: h.fin
      };
      if (h.clase === 'producto') {
        l.producto = h.res.destino;
        l.candidatos = h.res.candidatos;
        if (h.res.ambiguo) l.alertas.push({ codigo: 'ambiguo', texto: '"' + h.texto + '" puede ser ' + h.res.candidatos.join(' o ') });
        if (h.numeroAmbiguo) l.alertas.push({ codigo: 'numero_ambiguo', texto: h.numeroAmbiguo });
        if (h.desdeActor) l.alertas.push({ codigo: 'producto_por_marca', texto: 'Se dijo la marca, no el producto; se propone ' + l.producto });
      } else {
        l.marca_competencia = h.res.destino;
        l.candidatos = h.res.candidatos;
        if (h.numeroAmbiguo) l.alertas.push({ codigo: 'numero_ambiguo', texto: h.numeroAmbiguo });
        l.nos_compra = false;
        l.equivalentes = dic.equivalencias[h.res.destino] || [];
        if (!l.equivalentes.length) l.alertas.push({ codigo: 'sin_equivalente', texto: 'Marca ' + h.res.destino + ' sin equivalente definido' });
      }
      return l;
    });

    var varias = lineas.length > 1;
    // ¿las cantidades van antes ("2 qq ss") o después ("ss 2 qq") del producto?
    var prefijo = cantidades.length && cantidades[0].ini < cabezas[0].ini;
    function abarcar(l, ini, fin) {
      if (ini < l._desde) l._desde = ini;
      if (fin > l._hasta) l._hasta = fin;
    }
    function lineaPara(pos, preferirAnterior) {
      var h = cercano(cabezas, pos, preferirAnterior);
      return lineas[cabezas.indexOf(h)];
    }

    cantidades.forEach(function (c) {
      var l = varias ? lineaPara(c.ini, !prefijo) : lineas[0];
      if (l.cantidad !== null || (l.unidad && c.valor === null)) {
        l.alertas.push({ codigo: 'varias_cantidades', texto: 'Más de una cantidad para ' + (l.producto || l.marca_competencia || '?') });
        return;
      }
      l.cantidad = c.valor;
      l.unidad = c.unidad;
      if (c.ini < l._desde) l._desde = c.ini;
      if (c.ini + 2 > l._hasta) l._hasta = c.ini + 2;
      if (c.valor !== null && !c.unidad) l.alertas.push({ codigo: 'sin_unidad', texto: 'Cantidad ' + c.valor + ' sin unidad' });
      if (varias) l.confirmar = true;
    });
    precios.forEach(function (p) {
      var l = varias ? lineaPara(p.ini, true) : lineas[0];
      l.precio = p.valor;
      abarcar(l, p.ini - (p.inferido ? 1 : 0), p.ini + 1);
      if (p.inferido) { l.confirmar = true; l.alertas.push({ codigo: 'precio_inferido', texto: 'Se tomó ' + p.valor + ' como precio (sin $)' }); }
    });
    frecs.forEach(function (f) {
      var destinos = varias && frecs.length > 1 ? [lineaPara(f.ini, true)] : lineas;
      destinos.forEach(function (l) {
        abarcar(l, f.ini, f.fin);
        var partes = String(f.res.destino).split(':');
        l.frecuencia = partes[0];
        if (partes[1]) l.dia = partes[1];
      });
    });
    negs.forEach(function (n) {
      lineas.forEach(function (l) {
        if (n.ini < l._desde) l._desde = n.ini;
        if (n.fin > l._hasta) l._hasta = n.fin;
        if (n.res.destino === 'solo_libras') { l.solo_libras = true; if (!l.unidad) l.unidad = 'libras'; }
        else l.no_consume = true;
      });
    });

    // ---- a quién le compra ----
    actores.forEach(function (a) {
      if (cabezas.some(function (h) { return h.desdeActor && h.ini === a.ini; }) && actores.length === 1) {
        // "provapan 2 cajas": dijo la marca, no a quién le compra
        return;
      }
      var destinos = actores.length > 1 && varias ? [lineaPara(a.ini, true)] : lineas;
      destinos.forEach(function (l) { abarcar(l, a.ini - 1, a.fin); asignarProveedor(l, a.res.destino, dic, a.res); });
    });
    nosotros.forEach(function (n) {
      lineas.forEach(function (l) {
        if (n.negado) { if (l.nos_compra === null) l.nos_compra = false; }
        else if (!l.proveedor) { l.proveedor = 'DISTHARSA'; l.nos_compra = true; }
      });
    });

    lineas.forEach(function (l) {
      var desde = Math.min(l._desde, l._h.ini), hasta = Math.max(l._hasta, l._h.fin);
      l.texto_original = fichas.slice(desde, Math.min(hasta, fichas.length))
        .filter(function (f) { return f.cl === cl; }).map(function (f) { return f.t; }).join(' ');
      if (l.alertas.length) l.confirmar = true;
      delete l._h; delete l._desde; delete l._hasta;
      prop.consumo.push(l);
    });
  }

  function asignarProveedor(l, cod, dic, res) {
    var act = dic.actores[cod];
    l.proveedor = cod;
    if (res && res.confirmar) l.confirmar = true;
    if (cod === 'DISTHARSA') { l.nos_compra = true; return; }
    l.nos_compra = false;   // todo lo que no es DISTHARSA es competencia, LEVUNI incluido
    if (act && act.vende_solo_su_marca) {
      var deQuien = l.producto ? (dic.productos[l.producto] || {}).proveedor
                  : l.marca_competencia ? (dic.marcas[l.marca_competencia] || {}).fabricante : null;
      if (deQuien && deQuien !== cod) {
        l.alertas.push({ codigo: 'molino_otra_marca', texto: cod + ' solo vende su marca; ' + (l.producto || l.marca_competencia) + ' es de ' + deQuien });
      }
    }
  }

  function textoDe(fichas, its) {
    var a = Math.min.apply(null, its.map(function (x) { return x.ini; }));
    var b = Math.max.apply(null, its.map(function (x) { return x.fin; }));
    return fichas.slice(a, b).map(function (f) { return f.t; }).join(' ');
  }

  // ------------------------------------------------------------------
  // Integración con Supabase
  // ------------------------------------------------------------------
  /* supabase = cliente de supabase-js ya autenticado. RLS deja leer a todo usuario activo. */
  async function cargarDiccionario(supabase) {
    function q(tabla, cols, conActivo) {
      var r = supabase.from(tabla).select(cols);
      return conActivo ? r.eq('activo', true) : r;
    }
    var res = await Promise.all([
      supabase.from('dic_version').select('version').single(),
      q('dic_alias', 'alias, tipo, destino, prioridad, requiere_numero, ventana_tokens, confirmar, excluir_si', true),
      q('productos', 'codigo, nombre, proveedor, familia', true),
      q('marcas_competencia', 'codigo, fabricante, familia', true),
      q('equivalencias', 'marca, producto, prioridad', false),
      q('actores_mercado', 'codigo, nombre, tipo, es_proveedor_distharsa, vende_solo_su_marca, exclusiva', true)
    ]);
    res.forEach(function (r) { if (r.error) throw r.error; });
    return compilar({
      version: res[0].data.version, alias: res[1].data, productos: res[2].data,
      marcas: res[3].data, equivalencias: res[4].data, actores: res[5].data
    });
  }

  /* Filas para public.llamada_consumo a partir de lo que la monitora AUTORIZÓ
     (datos_autorizados.consumo, misma forma que propuesta.consumo). */
  function aFilasConsumo(consumoAutorizado, llamadaId, bloqueId) {
    return (consumoAutorizado || []).map(function (l) {
      return {
        llamada_id: llamadaId, bloque_id: bloqueId == null ? null : bloqueId,
        texto_original: l.texto_original, producto: l.producto, marca_competencia: l.marca_competencia,
        proveedor: l.proveedor, nos_compra: l.nos_compra, cantidad: l.cantidad, unidad: l.unidad,
        frecuencia: l.dia ? l.frecuencia + ':' + l.dia : l.frecuencia, precio: l.precio,
        no_consume: !!l.no_consume
      };
    });
  }

  return {
    VERSION: VERSION,
    normalizar: normalizar,
    tokenizar: tokenizar,
    compilar: compilar,
    analizar: analizar,
    cargarDiccionario: cargarDiccionario,
    aFilasConsumo: aFilasConsumo
  };
});
