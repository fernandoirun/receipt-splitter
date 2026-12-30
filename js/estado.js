/* =========================================================================
   ESTADO Y PERSISTENCIA
   -------------------------------------------------------------------------
   Todo vive en el dispositivo. No hay servidor, no hay cuentas y no se
   manda nada a ninguna parte.
     · Datos (grupos, gastos, actividad) -> localStorage, en JSON.
     · Fotos de tickets                   -> IndexedDB, que aguanta megas.
   ========================================================================= */

var Estado = (function () {
  'use strict';

  var CLAVE = 'gastos.datos.v1';
  var VERSION = 1;

  var datos = {
    version: VERSION,
    grupos: [],
    gastos: [],       // lista plana; cada gasto lleva su grupoId
    actividad: [],
    borrados: {},     // lápidas: {id: {ts, grupoId}} para que lo borrado no resucite al importar
    ajustes: {
      nombrePorDefecto: '',
      verSimplificado: true,
      idiomaOCR: 'spa'
    }
  };

  var oyentes = [];
  var guardadoPendiente = null;

  // ---- Carga y guardado ------------------------------------------------

  var CLAVE_RESCATE = 'gastos.datos.rescate';

  function cargar() {
    var crudo = null;
    try {
      crudo = localStorage.getItem(CLAVE);
      if (!crudo) return;
      var d = JSON.parse(crudo);
      if (d && typeof d === 'object') {
        datos.grupos = d.grupos || [];
        datos.gastos = d.gastos || [];
        datos.actividad = d.actividad || [];
        datos.borrados = d.borrados || {};
        datos.ajustes = Object.assign(datos.ajustes, d.ajustes || {});
        datos.version = d.version || VERSION;
      }
      recordarFirmas();
    } catch (e) {
      console.error('No se han podido leer los datos guardados:', e);
      // Antes de que el siguiente guardado lo machaque, se aparta una copia
      // del texto tal cual: siempre se podrá intentar recuperar a mano.
      if (crudo) {
        try { localStorage.setItem(CLAVE_RESCATE, crudo); } catch (x) {}
      }
    }
  }

  function hayRescate() {
    try { return !!localStorage.getItem(CLAVE_RESCATE); } catch (e) { return false; }
  }

  function textoRescate() {
    try { return localStorage.getItem(CLAVE_RESCATE) || ''; } catch (e) { return ''; }
  }

  function olvidarRescate() {
    try { localStorage.removeItem(CLAVE_RESCATE); } catch (e) {}
  }

  function guardar() {
    clearTimeout(guardadoPendiente);
    guardadoPendiente = setTimeout(guardarYa, 120);
  }

  function guardarYa() {
    try {
      // La actividad se recorta para no crecer sin fin
      if (datos.actividad.length > 400) datos.actividad = datos.actividad.slice(0, 400);
      localStorage.setItem(CLAVE, JSON.stringify(datos));
      return true;
    } catch (e) {
      console.error('No se han podido guardar los datos:', e);
      if (esFaltaDeEspacio(e) && typeof UI !== 'undefined') {
        UI.brindis('No queda espacio. Exporta una copia y borra grupos antiguos.', 'error');
      }
      return false;
    }
  }

  function esFaltaDeEspacio(e) {
    return !!e && (String(e.name || '').indexOf('Quota') >= 0 || e.code === 22 || e.code === 1014);
  }

  /**
   * Guarda sin avisar a nadie y dice cómo ha ido: 'ok', 'lleno' (no queda
   * sitio) o 'sin-almacen' (el navegador no deja guardar nada, por ejemplo
   * en una ventana privada: se sigue trabajando en memoria, como siempre).
   */
  function intentarGuardar() {
    try {
      if (datos.actividad.length > 400) datos.actividad = datos.actividad.slice(0, 400);
      localStorage.setItem(CLAVE, JSON.stringify(datos));
      clearTimeout(guardadoPendiente);
      return 'ok';
    } catch (e) {
      return esFaltaDeEspacio(e) ? 'lleno' : 'sin-almacen';
    }
  }

  function avisar() {
    for (var i = 0; i < oyentes.length; i++) {
      try { oyentes[i](); } catch (e) { console.error(e); }
    }
  }

  function cambio() { guardar(); avisar(); }

  function suscribir(fn) {
    oyentes.push(fn);
    return function () {
      var i = oyentes.indexOf(fn);
      if (i >= 0) oyentes.splice(i, 1);
    };
  }

  // ---- Actividad -------------------------------------------------------

  function anotar(grupoId, tipo, texto, extra) {
    datos.actividad.unshift(Object.assign({
      id: Util.id('act'),
      ts: Date.now(),
      grupoId: grupoId,
      tipo: tipo,
      texto: texto
    }, extra || {}));
  }

  function actividad(grupoId) {
    if (!grupoId) return datos.actividad.slice();
    return datos.actividad.filter(function (a) { return a.grupoId === grupoId; });
  }

  function limpiarActividad() {
    datos.actividad = [];
    cambio();
  }

  // ---- Grupos ----------------------------------------------------------

  function grupos(incluirArchivados) {
    var l = datos.grupos.filter(function (g) { return incluirArchivados || !g.archivado; });
    return l.sort(function (a, b) { return (b.actualizado || 0) - (a.actualizado || 0); });
  }

  function grupo(id) {
    for (var i = 0; i < datos.grupos.length; i++) if (datos.grupos[i].id === id) return datos.grupos[i];
    return null;
  }

  function crearGrupo(d) {
    var g = Modelo.crearGrupo(d);
    g.metaActualizado = g.creado;
    datos.grupos.push(g);
    firmas[g.id] = firmaMeta(g);
    anotar(g.id, 'grupo_nuevo', 'Has creado el grupo «' + g.nombre + '»');
    cambio();
    return g;
  }

  // Nombre, emoji y divisa llevan su propia marca de tiempo (metaActualizado).
  // `actualizado` cambia con cualquier gasto, así que al fusionar ganaría el
  // móvil que apuntó algo más tarde, no el que de verdad cambió el nombre.
  // Las vistas editan el grupo en el sitio y luego llaman a guardarGrupo: para
  // saber si ha cambiado, se recuerda cómo estaba la última vez.
  var firmas = Object.create(null);

  function firmaMeta(g) { return JSON.stringify([g.nombre, g.emoji, g.divisaBase]); }

  function recordarFirmas() {
    firmas = Object.create(null);
    for (var i = 0; i < datos.grupos.length; i++) firmas[datos.grupos[i].id] = firmaMeta(datos.grupos[i]);
  }

  function guardarGrupo(g) {
    var f = firmaMeta(g);
    if (firmas[g.id] !== f) {
      if (firmas[g.id] !== undefined) g.metaActualizado = Date.now();
      else if (!g.metaActualizado) g.metaActualizado = g.creado || Date.now();
      firmas[g.id] = f;
    }
    g.actualizado = Date.now();
    var i = indiceGrupo(g.id);
    if (i >= 0) datos.grupos[i] = g; else datos.grupos.push(g);
    cambio();
    return g;
  }

  function indiceGrupo(id) {
    for (var i = 0; i < datos.grupos.length; i++) if (datos.grupos[i].id === id) return i;
    return -1;
  }

  function borrarGrupo(id) {
    var g = grupo(id);
    var i = indiceGrupo(id);
    if (i >= 0) datos.grupos.splice(i, 1);
    // Se borran también sus gastos y sus fotos
    var suyos = datos.gastos.filter(function (x) { return x.grupoId === id; });
    for (var j = 0; j < suyos.length; j++) {
      if (suyos[j].imagenId) Imagenes.borrar(suyos[j].imagenId);
    }
    var ahora = Date.now();
    for (j = 0; j < suyos.length; j++) datos.borrados[suyos[j].id] = { ts: ahora, grupoId: id };
    datos.borrados[id] = { ts: ahora, grupoId: id, esGrupo: true };
    datos.gastos = datos.gastos.filter(function (x) { return x.grupoId !== id; });
    datos.actividad = datos.actividad.filter(function (a) { return a.grupoId !== id; });
    if (g) anotar(null, 'grupo_borrado', 'Has borrado el grupo «' + g.nombre + '»');
    cambio();
  }

  function archivarGrupo(id, archivar) {
    var g = grupo(id);
    if (!g) return;
    g.archivado = archivar !== false;
    g.actualizado = Date.now();
    anotar(id, 'grupo_archivado', g.archivado
      ? 'Has archivado «' + g.nombre + '»'
      : 'Has recuperado «' + g.nombre + '»');
    cambio();
  }

  function anadirParticipante(grupoId, nombre) {
    var g = grupo(grupoId);
    if (!g) return null;
    var p = Modelo.crearParticipante(nombre);
    g.participantes.push(p);
    g.actualizado = Date.now();
    anotar(grupoId, 'participante_nuevo', p.nombre + ' se ha unido al grupo');
    cambio();
    return p;
  }

  function quitarParticipante(grupoId, participanteId) {
    var g = grupo(grupoId);
    if (!g) return false;
    if (!Modelo.sePuedeQuitar(g, gastosDe(grupoId), participanteId)) return false;
    var nom = Modelo.nombre(g, participanteId);
    // Puede seguir en las caras de un ticket de un gasto del que ya no es
    // (se le quitó del gasto en el formulario). No paga nada por ello, pero
    // al compartir el grupo el otro móvil vería a alguien de fuera del grupo
    // y rechazaría el gasto entero. Se limpia: no mueve ni un céntimo.
    gastosDe(grupoId).forEach(function (x) {
      var lista = (x.reparto && x.reparto.participantes) || [];
      if (!x.ticket || !lista.length || lista.indexOf(participanteId) >= 0) return;
      (x.ticket.articulos || []).forEach(function (a) {
        if (a && a.asignaciones) delete a.asignaciones[participanteId];
      });
      if (Array.isArray(x.ticket.noBeben)) {
        x.ticket.noBeben = x.ticket.noBeben.filter(function (id) { return id !== participanteId; });
      }
    });
    g.participantes = g.participantes.filter(function (p) { return p.id !== participanteId; });
    if (g.yo === participanteId) g.yo = g.participantes[0] ? g.participantes[0].id : null;
    g.actualizado = Date.now();
    anotar(grupoId, 'participante_fuera', nom + ' ya no está en el grupo');
    cambio();
    return true;
  }

  // ---- Gastos ----------------------------------------------------------

  function gastosDe(grupoId) {
    return datos.gastos
      .filter(function (g) { return g.grupoId === grupoId && !g.anulado; })
      .sort(function (a, b) {
        if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
        return (b.creado || 0) - (a.creado || 0);
      });
  }

  function gasto(id) {
    for (var i = 0; i < datos.gastos.length; i++) if (datos.gastos[i].id === id) return datos.gastos[i];
    return null;
  }

  function indiceGasto(id) {
    for (var i = 0; i < datos.gastos.length; i++) if (datos.gastos[i].id === id) return i;
    return -1;
  }

  function guardarGasto(g) {
    var nuevo = indiceGasto(g.id) < 0;
    g.actualizado = Date.now();
    if (nuevo) datos.gastos.push(g);
    else datos.gastos[indiceGasto(g.id)] = g;

    var gr = grupo(g.grupoId);
    if (gr) gr.actualizado = Date.now();

    var quien = gr && g.creadoPor ? Modelo.nombreCorto(gr, g.creadoPor) : 'Alguien';
    var importe = Util.dinero(g.totalCentimos, g.divisa);
    if (g.tipo === 'pago') {
      anotar(g.grupoId, 'pago',
        (gr ? Modelo.nombreCorto(gr, g.de) : '?') + ' ha pagado ' + importe + ' a ' +
        (gr ? Modelo.nombreCorto(gr, g.a) : '?'), { gastoId: g.id });
    } else {
      anotar(g.grupoId, nuevo ? 'gasto_nuevo' : 'gasto_editado',
        quien + (nuevo ? ' ha añadido ' : ' ha editado ') + '«' + g.titulo + '» · ' + importe,
        { gastoId: g.id });
    }
    cambio();
    return g;
  }

  function borrarGasto(id) {
    var g = gasto(id);
    if (!g) return;
    if (g.imagenId) Imagenes.borrar(g.imagenId);
    var i = indiceGasto(id);
    if (i >= 0) datos.gastos.splice(i, 1);
    // Lápida: viaja en los enlaces para que el gasto se borre también en los
    // demás móviles y no reaparezca al abrir un enlace antiguo.
    datos.borrados[id] = { ts: Date.now(), grupoId: g.grupoId };
    datos.actividad = datos.actividad.filter(function (a) { return a.gastoId !== id; });
    anotar(g.grupoId, 'gasto_borrado', 'Se ha borrado «' + g.titulo + '»');
    cambio();
  }

  // ---- Cálculos con caché ligera --------------------------------------

  // Una entrada por grupo: con un solo hueco, una lista de varios grupos
  // recalcularía los balances en cada fila.
  var cacheBalances = {};

  function balancesDe(grupoId) {
    var g = grupo(grupoId);
    if (!g) return { neto: {}, pagado: {}, debido: {} };
    var gs = gastosDe(grupoId);
    var clave = gs.length + ':' + (g.actualizado || 0) + ':' + g.participantes.length;
    var e = cacheBalances[grupoId];
    if (e && e.clave === clave) return e.valor;
    var v = Calculo.balances(g, gs);
    cacheBalances[grupoId] = { clave: clave, valor: v };
    return v;
  }

  /**
   * Saldo global del usuario sumando todos los grupos (patrón Splitwise).
   * Solo se suman los grupos de la divisa principal: mezclar euros con
   * dólares en un mismo número sería mentir. Los que quedan fuera se cuentan
   * aparte para poder avisar.
   */
  function saldoGlobal() {
    var teDeben = 0, debes = 0, fuera = 0;
    var base = divisaPrincipal();
    var l = grupos(false);
    for (var i = 0; i < l.length; i++) {
      var g = l[i];
      if (!g.yo) continue;
      if (g.divisaBase !== base) {
        if ((balancesDe(g.id).neto[g.yo] || 0) !== 0) fuera++;
        continue;
      }
      var n = balancesDe(g.id).neto[g.yo] || 0;
      if (n > 0) teDeben += n; else debes += -n;
    }
    return {
      teDeben: teDeben, debes: debes, neto: teDeben - debes,
      divisa: base, gruposEnOtraDivisa: fuera
    };
  }

  /** La divisa base más usada entre los grupos activos. */
  function divisaPrincipal() {
    var cuenta = {}, mejor = 'EUR', max = 0;
    var l = grupos(false);
    for (var i = 0; i < l.length; i++) {
      var d = l[i].divisaBase || 'EUR';
      cuenta[d] = (cuenta[d] || 0) + 1;
      if (cuenta[d] > max) { max = cuenta[d]; mejor = d; }
    }
    return mejor;
  }

  // ---- Ajustes ---------------------------------------------------------

  function ajustes() { return datos.ajustes; }

  function guardarAjuste(clave, valor) {
    datos.ajustes[clave] = valor;
    cambio();
  }

  // ---- Exportar e importar --------------------------------------------

  /**
   * Cada instalación de la app tiene su propio id, que se crea una vez y se
   * guarda. Va dentro de «Exportar todo»: así, al importar un archivo, se
   * sabe si es una copia de este mismo móvil o de otro.
   */
  function idDispositivo() {
    if (typeof datos.ajustes.dispositivo !== 'string' || !datos.ajustes.dispositivo) {
      datos.ajustes.dispositivo = Util.id('dis');
      guardarYa();
    }
    return datos.ajustes.dispositivo;
  }

  /**
   * ¿De quién es este archivo?
   *   'propia'  copia de seguridad hecha en este mismo dispositivo
   *   'dudosa'  copia de seguridad de OTRO dispositivo: hay que preguntar si
   *             es tuya (de otro móvil tuyo) o de otra persona
   *   'otra'    no es una copia de seguridad (por ejemplo, un grupo suelto)
   */
  function tipoDeCopia(paquete) {
    if (!paquete || paquete.tipo !== 'copia') return 'otra';
    return paquete.dispositivo === idDispositivo() ? 'propia' : 'dudosa';
  }

  /** Copia de seguridad personal: lo lleva todo, también quién eres tú. */
  function exportarTodo() {
    return {
      formato: 'gastos-compartidos',
      tipo: 'copia',
      version: VERSION,
      dispositivo: idDispositivo(),
      exportado: new Date().toISOString(),
      grupos: datos.grupos,
      gastos: datos.gastos,
      borrados: datos.borrados,
      ajustes: datos.ajustes
    };
  }

  /**
   * Lo que viaja en un enlace para compartir con el grupo. NO lleva quién
   * eres tú ni si lo tienes archivado: eso es de cada móvil. Sí lleva las
   * lápidas de lo borrado, para que se borre también en los demás.
   */
  function exportarGrupo(grupoId) {
    var g = grupo(grupoId);
    if (!g) return null;
    var copia = Util.clonar(g);
    delete copia.yo;
    delete copia.archivado;
    var lapidas = {};
    for (var id in datos.borrados) {
      if (tiene(datos.borrados, id) &&
          datos.borrados[id].grupoId === grupoId && !datos.borrados[id].esGrupo) {
        lapidas[id] = datos.borrados[id];
      }
    }
    return {
      formato: 'gastos-compartidos',
      tipo: 'grupo',
      version: VERSION,
      exportado: new Date().toISOString(),
      grupos: [copia],
      gastos: datos.gastos.filter(function (x) { return x.grupoId === grupoId; }),
      borrados: lapidas
    };
  }

  // ---- Grupos que borraste ---------------------------------------------

  function lapidaDeGrupo(id) {
    if (!idValido(id) || !tiene(datos.borrados, id)) return null;
    var l = datos.borrados[id];
    return l && l.esGrupo ? l : null;
  }

  /** Si borraste este grupo, cuándo (marca de tiempo); si no, null. */
  function grupoBorrado(id) {
    var l = lapidaDeGrupo(id);
    return l ? (l.ts || 0) : null;
  }

  /** Quita la lápida del grupo y las que se pusieron a sus gastos al borrarlo. */
  function quitarLapidasDeGrupo(id) {
    var l = lapidaDeGrupo(id);
    if (!l) return;
    for (var k in datos.borrados) {
      if (!tiene(datos.borrados, k)) continue;
      var b = datos.borrados[k];
      if (b && !b.esGrupo && b.grupoId === id && b.ts === l.ts) delete datos.borrados[k];
    }
    delete datos.borrados[id];
  }

  // ---- Saneado de lo que llega de fuera ---------------------------------
  // Un enlace lo puede fabricar cualquiera. Antes de que nada llegue a la
  // pantalla o a las cuentas, se comprueba campo a campo: ids con forma de
  // id, divisas de tres letras, números que son números, textos con tope.

  var RE_ID = /^[A-Za-z0-9_-]{1,80}$/;
  var RE_DIVISA = /^[A-Z]{3}$/;
  var RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
  var MODOS = ['iguales', 'partes', 'porcentaje', 'exacto', 'articulos'];
  var TIPOS_CARGO = ['iva', 'propina', 'servicio', 'descuento', 'otro'];
  var UN_DIA = 24 * 3600 * 1000;
  var TASA_MIN = 1e-6, TASA_MAX = 1e6;   // ninguna divisa real se aleja tanto de otra
  var CIFRA_MAX = 1e6;                   // participaciones, unidades de un artículo…
  var MAX_PERSONAS = 60;

  // Lo que cabe en una importación. Un enlace es un solo grupo; una copia de
  // seguridad puede traer muchos. Lo que pase de aquí se cuenta y se dice.
  var TOPES = {
    enlace:  { grupos: 1,    gastos: 5000 },
    archivo: { grupos: 1000, gastos: 50000 }
  };

  function tiene(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /**
   * Un id es una CADENA con forma de id que no se llama como algo que ya
   * tienen todos los objetos de JavaScript («constructor», «toString»,
   * «__proto__»…): con esos nombres, buscar en un objeto normal dice «sí»
   * aunque esa persona no exista, y las cuentas se rompen.
   */
  function idValido(v) {
    return typeof v === 'string' && RE_ID.test(v) && !(v in Object.prototype);
  }

  function txt(v, max) {
    return String(v === null || v === undefined ? '' : v).slice(0, max);
  }
  function ent(v) {
    var n = Math.round(Number(v));
    return isFinite(n) && Math.abs(n) < 1e12 ? n : 0;
  }
  function num(v, def) {
    var n = Number(v);
    return isFinite(n) ? n : def;
  }
  /** Una marca de tiempo: nunca negativa y como mucho mañana. */
  function marca(v) {
    var n = num(v, 0);
    var tope = Date.now() + UN_DIA;
    return n < 0 ? 0 : (n > tope ? tope : n);
  }
  function mapaIds(m, valor) {
    var r = {};
    if (!m || typeof m !== 'object') return r;
    for (var k in m) {
      if (tiene(m, k) && idValido(k)) r[k] = valor(m[k]);
    }
    return r;
  }
  /** Solo las claves que son personas del grupo. */
  function soloDe(m, ids) {
    var r = {};
    for (var k in m) if (tiene(m, k) && tiene(ids, k)) r[k] = m[k];
    return r;
  }

  /**
   * @param {Object} [info]  se rellena con lo que se ha tenido que tocar:
   *        idsMalos (personas con un id que no vale), acotado (cifras
   *        desorbitadas recortadas) y recortes (textos de lo que se ha
   *        quitado por pasar de un tope).
   */
  function sanearGrupo(ge, info) {
    info = info || {};
    info.recortes = [];
    if (!ge || typeof ge !== 'object' || !idValido(ge.id)) return null;
    var crudas = Array.isArray(ge.participantes) ? ge.participantes : [];
    if (crudas.length > MAX_PERSONAS) {
      info.recortes.push(Util.plural(crudas.length - MAX_PERSONAS, 'persona', 'personas') +
        ' de más (el máximo es ' + MAX_PERSONAS + ')');
    }
    var vistos = Object.create(null), malas = 0;
    var parts = crudas.slice(0, MAX_PERSONAS)
      .filter(function (p) {
        if (!p || !idValido(p.id)) { malas++; return false; }
        if (vistos[p.id]) return false;
        vistos[p.id] = true;
        return true;
      })
      .map(function (p) {
        return { id: p.id, nombre: txt(p.nombre, 40).trim() || 'Sin nombre', creado: marca(p.creado) };
      });
    if (malas) info.recortes.push(Util.plural(malas, 'persona', 'personas') + ' con datos que no son válidos');
    if (!parts.length) return null;
    return {
      id: ge.id,
      nombre: txt(ge.nombre, 60).trim() || 'Grupo',
      emoji: txt(ge.emoji, 16) || '👛',
      divisaBase: typeof ge.divisaBase === 'string' && RE_DIVISA.test(ge.divisaBase) ? ge.divisaBase : 'EUR',
      participantes: parts,
      yo: idValido(ge.yo) && vistos[ge.yo] ? ge.yo : null,
      simplificar: ge.simplificar !== false,
      archivado: !!ge.archivado,
      creado: marca(ge.creado),
      actualizado: marca(ge.actualizado),
      metaActualizado: marca(ge.metaActualizado),
      nota: txt(ge.nota, 500)
    };
  }

  function sanearGasto(x, info) {
    info = info || {};
    info.idsMalos = 0;
    info.acotado = false;
    info.recortes = [];
    if (!x || typeof x !== 'object' || !idValido(x.id) || !idValido(x.grupoId)) return null;

    var titulo = txt(x.titulo, 80);
    function acotar(v, min, max) {
      var n = num(v, 0);
      var c = n < min ? min : (n > max ? max : n);
      if (c !== n) info.acotado = true;
      return c;
    }
    function hasta(lista, tope, uno, varios) {
      var l = Array.isArray(lista) ? lista : [];
      if (l.length > tope) {
        info.recortes.push(Util.plural(l.length - tope, uno, varios) + ' de más en «' +
          (titulo || 'un gasto') + '» (el máximo es ' + tope + ')');
      }
      return l.slice(0, tope);
    }
    function persona(id) {
      if (idValido(id)) return true;
      info.idsMalos++;
      return false;
    }

    var r = x.reparto && typeof x.reparto === 'object' ? x.reparto : {};
    var limpio = {
      id: x.id,
      grupoId: x.grupoId,
      tipo: x.tipo === 'pago' ? 'pago' : 'gasto',
      titulo: titulo,
      categoria: txt(x.categoria, 20) || 'otros',
      fecha: typeof x.fecha === 'string' && RE_FECHA.test(x.fecha) ? x.fecha : Util.hoyISO(),
      divisa: typeof x.divisa === 'string' && RE_DIVISA.test(x.divisa) ? x.divisa : 'EUR',
      // La tasa se deja tal cual llega: prepararGasto decide si vale
      tasa: (x.tasa === undefined || x.tasa === null) ? 1 : Number(x.tasa),
      totalCentimos: ent(x.totalCentimos),
      pagadores: hasta(x.pagadores, MAX_PERSONAS, 'pagador', 'pagadores')
        .filter(function (p) { return p && typeof p === 'object' && persona(p.participanteId); })
        .map(function (p) { return { participanteId: p.participanteId, centimos: ent(p.centimos) }; }),
      reparto: {
        modo: MODOS.indexOf(r.modo) >= 0 ? r.modo : 'iguales',
        participantes: hasta(r.participantes, MAX_PERSONAS, 'persona', 'personas').filter(persona),
        partes: mapaIds(r.partes, function (v) { return acotar(v, 0, CIFRA_MAX); }),
        porcentaje: mapaIds(r.porcentaje, ent),
        exacto: mapaIds(r.exacto, ent)
      },
      ticket: null,
      imagenId: null,            // las fotos no viajan
      nota: txt(x.nota, 500),
      creado: marca(x.creado),
      actualizado: marca(x.actualizado),
      creadoPor: idValido(x.creadoPor) ? x.creadoPor : null,
      // La app nunca anula un gasto: quien quiera borrarlo manda una lápida.
      // Si se dejara pasar, un enlace podría esconder un gasto sin rastro.
      anulado: false
    };
    if (limpio.tipo === 'pago') {
      limpio.de = idValido(x.de) ? x.de : null;
      limpio.a = idValido(x.a) ? x.a : null;
    }
    if (x.ticket && typeof x.ticket === 'object') {
      var t = x.ticket;
      var artMalos = 0;
      limpio.ticket = {
        articulos: hasta(t.articulos, 300, 'artículo', 'artículos')
          .filter(function (a) {
            if (a && typeof a === 'object' && idValido(a.id)) return true;
            artMalos++;
            return false;
          })
          .map(function (a) {
            var asig = {};
            var crudo = a.asignaciones && typeof a.asignaciones === 'object' ? a.asignaciones : {};
            for (var k in crudo) {
              if (!tiene(crudo, k)) continue;
              var u = acotar(crudo[k], 0, CIFRA_MAX);
              if (idValido(k)) asig[k] = u;
              else if (u > 0) info.idsMalos++;
            }
            var art = {
              id: a.id,
              nombre: txt(a.nombre, 80) || 'Artículo',
              cantidad: acotar(num(a.cantidad, 1), -CIFRA_MAX, CIFRA_MAX),
              precioUnitCentimos: ent(a.precioUnitCentimos),
              totalCentimos: ent(a.totalCentimos),
              asignaciones: asig,
              dudoso: !!a.dudoso,
              unidad: a.unidad ? txt(a.unidad, 6) : null,
              lineaOriginal: a.lineaOriginal ? txt(a.lineaOriginal, 120) : null
            };
            if (a.alcohol === true || a.alcohol === false) art.alcohol = a.alcohol;
            return art;
          }),
        cargos: hasta(t.cargos, 20, 'cargo', 'cargos')
          .filter(function (c) { return c && typeof c === 'object'; })
          .map(function (c) {
            return {
              tipo: TIPOS_CARGO.indexOf(c.tipo) >= 0 ? c.tipo : 'otro',
              etiqueta: txt(c.etiqueta, 40) || 'Cargo',
              centimos: ent(c.centimos)
            };
          }),
        totalDetectadoCentimos: (t.totalDetectadoCentimos === null || t.totalDetectadoCentimos === undefined)
          ? null : ent(t.totalDetectadoCentimos),
        totalPorSuma: !!t.totalPorSuma,
        comercio: t.comercio ? txt(t.comercio, 60) : null,
        textoBruto: '',
        motor: t.motor ? txt(t.motor, 40) : null,
        confianza: t.confianza === null || t.confianza === undefined ? null : num(t.confianza, null),
        escaneado: marca(t.escaneado)
      };
      if (artMalos) info.recortes.push(Util.plural(artMalos, 'artículo', 'artículos') +
        ' con datos que no son válidos en «' + (titulo || 'un gasto') + '»');
      // Lo que guarda el escáner: quién no bebe y la fecha que leyó del ticket
      if (Array.isArray(t.noBeben)) limpio.ticket.noBeben = t.noBeben.filter(idValido).slice(0, MAX_PERSONAS);
      if (typeof t.fechaDetectada === 'string' && RE_FECHA.test(t.fechaDetectada)) {
        limpio.ticket.fechaDetectada = t.fechaDetectada;
      }
    }
    return limpio;
  }

  /** Personas que nombra el gasto (con dinero de por medio) y no están en el grupo. */
  function personasDesconocidas(x, ids) {
    var nombradas = x.pagadores.map(function (p) { return p.participanteId; })
      .concat(x.reparto.participantes);
    if (x.tipo === 'pago') {
      if (x.de) nombradas.push(x.de);
      if (x.a) nombradas.push(x.a);
    }
    if (x.ticket) {
      x.ticket.articulos.forEach(function (a) {
        for (var k in a.asignaciones) {
          if (tiene(a.asignaciones, k) && a.asignaciones[k] > 0) nombradas.push(k);
        }
      });
    }
    return nombradas.filter(function (id) { return !tiene(ids, id); });
  }

  /**
   * Sanea un gasto que llega de fuera y lo contrasta con el grupo local.
   * @returns {Object} { gasto, motivo, avisos, recortes }
   *   motivo   si lo hay, el gasto NO se importa y se dice por qué
   *   avisos   se importa, pero hay que decirlo (nunca cuadrar en silencio)
   */
  function prepararGasto(crudo, gr) {
    var info = {};
    var x = sanearGasto(crudo, info);
    if (!x) return { motivo: 'Datos con un formato que no es válido.', avisos: [], recortes: [] };
    var res = { gasto: x, motivo: null, avisos: [], recortes: info.recortes };

    var ids = Object.create(null);
    gr.participantes.forEach(function (p) { ids[p.id] = true; });
    if (info.idsMalos || personasDesconocidas(x, ids).length) {
      res.motivo = 'Nombra a personas que no están en el grupo.';
      return res;
    }

    // Lo que no mueve dinero y nombra a quien ya no está en el grupo se
    // quita: pasa de verdad cuando alguien sale del grupo después de apuntar
    // el gasto (quién lo apuntó, su parte en un reparto del que no es).
    if (x.creadoPor && !tiene(ids, x.creadoPor)) x.creadoPor = null;
    x.reparto.partes = soloDe(x.reparto.partes, ids);
    x.reparto.porcentaje = soloDe(x.reparto.porcentaje, ids);
    x.reparto.exacto = soloDe(x.reparto.exacto, ids);
    if (x.ticket) {
      x.ticket.articulos.forEach(function (a) { a.asignaciones = soloDe(a.asignaciones, ids); });
      if (x.ticket.noBeben) x.ticket.noBeben = x.ticket.noBeben.filter(function (id) { return tiene(ids, id); });
    }

    // Categoría: solo las que existen; «Reembolso» solo para los reembolsos
    if (x.tipo === 'pago') x.categoria = 'pago';
    else if (x.categoria === 'pago' || !Categorias.existe(x.categoria)) x.categoria = 'otros';

    // Un reembolso es «de» alguien «a» otra persona: el dinero tiene que decir lo mismo
    if (x.tipo === 'pago') {
      if (!x.de || !x.a || x.de === x.a) {
        res.motivo = 'Un reembolso tiene que ir de una persona a otra distinta.';
        return res;
      }
      var t = x.totalCentimos;
      var cuadra = x.pagadores.length === 1 && x.pagadores[0].participanteId === x.de &&
        x.pagadores[0].centimos === t && x.reparto.modo === 'exacto' &&
        x.reparto.participantes.length === 1 && x.reparto.participantes[0] === x.a &&
        x.reparto.exacto[x.a] === t;
      if (!cuadra) {
        x.pagadores = [{ participanteId: x.de, centimos: t }];
        x.reparto = { modo: 'exacto', participantes: [x.a], partes: {}, porcentaje: {}, exacto: {} };
        x.reparto.exacto[x.a] = t;
        res.avisos.push('El reembolso no cuadraba con quién le paga a quién. Se ha dejado como dice: ' +
          Modelo.nombre(gr, x.de) + ' le paga ' + Util.dinero(t, x.divisa) + ' a ' + Modelo.nombre(gr, x.a) + '.');
      }
    }

    // Cantidades en negativo en un gasto positivo: alguien acabaría
    // «cobrando» sin haber puesto nada, aunque la suma cuadre
    if (x.totalCentimos > 0) {
      var rp = x.reparto;
      var negativo = x.pagadores.some(function (p) { return p.centimos < 0; }) ||
        (rp.modo === 'exacto' && Object.keys(rp.exacto).some(function (k) { return rp.exacto[k] < 0; })) ||
        (rp.modo === 'porcentaje' && Object.keys(rp.porcentaje).some(function (k) { return rp.porcentaje[k] < 0; }));
      if (negativo) {
        res.motivo = 'Trae cantidades en negativo en un gasto que no lo es.';
        return res;
      }
    }

    // Tasa de cambio: con la divisa del grupo es 1; con otra, una cifra creíble
    if (x.divisa === gr.divisaBase) {
      if (x.tasa !== 1) {
        res.avisos.push('Venía con una tasa de cambio de ' + txt(x.tasa, 14) +
          ' siendo de la misma divisa que el grupo. Se ha puesto 1.');
        x.tasa = 1;
      }
    } else if (!(isFinite(x.tasa) && x.tasa >= TASA_MIN && x.tasa <= TASA_MAX)) {
      res.motivo = 'Trae una tasa de cambio que no tiene sentido (' + txt(x.tasa, 14) + ').';
      return res;
    }
    if (info.acotado) res.avisos.push('Traía cifras desorbitadas en el reparto y se han recortado.');

    var v = Calculo.validarGasto(x, Modelo.idsDe(gr));
    var graves = v.errores.filter(function (er) { return er.campo === 'tasa'; });
    if (graves.length) { res.motivo = graves[0].mensaje; return res; }
    var problemas = v.errores.filter(function (er) { return er.campo !== 'titulo'; });
    if (problemas.length) res.avisos.push(problemas[0].mensaje);
    return res;
  }

  /**
   * Fusiona datos que llegan de fuera (un enlace compartido o un archivo).
   * - No sobrescribe a ciegas: gana la versión más reciente de cada gasto.
   * - Lo que se borró aquí no resucita, y lo que se borró allí se borra aquí.
   * - Lo que no cuadra NO se arregla a escondidas: se importa y se avisa.
   * - Quién eres tú en un grupo lo decides tú, no quien te manda el enlace.
   * - Nada se descarta en silencio, y si no cabe no se importa nada.
   *
   * @param {Object} [opciones]
   *   origen        'enlace' | 'archivo' (lo dice quien llama, nunca el paquete)
   *   soloGrupo     con un enlace, el único grupo que se puede tocar: el que
   *                 enseña la vista previa (por defecto, el primero que trae)
   *   copiaPropia   con un archivo de otro dispositivo, lo que haya dicho el
   *                 usuario: true si es suyo, false si es de otra persona
   *   reincorporar  el usuario ha pedido volver a añadir un grupo que borró
   */
  function importar(paquete, opciones) {
    opciones = opciones || {};
    if (!paquete || typeof paquete !== 'object' || paquete.formato !== 'gastos-compartidos') {
      return { ok: false, error: 'El archivo no es una copia de esta app.' };
    }
    var esEnlace = opciones.origen === 'enlace';
    // Un enlace lo puede fabricar cualquiera: NUNCA cuenta como copia tuya
    var esCopiaPropia = !esEnlace && paquete.tipo === 'copia' &&
      (opciones.copiaPropia === true ||
       (opciones.copiaPropia === undefined && paquete.dispositivo === idDispositivo()));
    var topes = esEnlace ? TOPES.enlace : TOPES.archivo;

    var crudosGrupos = Array.isArray(paquete.grupos) ? paquete.grupos : [];
    var soloGrupo = opciones.soloGrupo;
    if (esEnlace && soloGrupo === undefined) soloGrupo = crudosGrupos[0] ? crudosGrupos[0].id : null;
    if (esEnlace && !idValido(soloGrupo)) return { ok: false, error: 'El enlace no trae un grupo válido.' };
    if (!esEnlace && soloGrupo !== undefined && !idValido(soloGrupo)) soloGrupo = undefined;

    var resumen = {
      origen: esEnlace ? 'enlace' : 'archivo',
      gruposNuevos: 0, gruposFusionados: 0, gruposRecuperados: 0, gruposNoResucitados: 0,
      gastosNuevos: 0, gastosActualizados: 0, gastosDeGruposBorrados: 0,
      borradosAqui: 0, noResucitados: 0, rechazados: [], noCuadran: [], conflictos: [],
      descartados: [], gruposNuevosIds: []
    };
    function rechazar(titulo, motivo) { resumen.rechazados.push({ titulo: titulo || '(sin nombre)', motivo: motivo }); }

    // Todo se aplica sobre los datos de verdad, con una copia para poder
    // deshacerlo si al final no cabe en el dispositivo.
    var copiaDeshacer = JSON.stringify({
      grupos: datos.grupos, gastos: datos.gastos, borrados: datos.borrados, actividad: datos.actividad
    });
    var fotosABorrar = [];
    var i, j;

    // ---- Grupos
    var gruposEntrantes = [], vistosG = Object.create(null), deOtroGrupo = 0, deMas = 0;
    var traeGastos = Object.create(null);     // grupoId -> el paquete trae gastos suyos
    var divisaDelOtro = Object.create(null);  // grupoId -> divisa que tiene el grupo en el otro móvil, si es otra
    (Array.isArray(paquete.gastos) ? paquete.gastos : []).forEach(function (x) {
      if (x && idValido(x.grupoId)) traeGastos[x.grupoId] = true;
    });
    for (i = 0; i < crudosGrupos.length; i++) {
      var crudoG = crudosGrupos[i];
      if (soloGrupo && !(crudoG && crudoG.id === soloGrupo)) { deOtroGrupo++; continue; }
      if (gruposEntrantes.length >= topes.grupos) { deMas++; continue; }
      var infoG = {};
      var ge = sanearGrupo(crudoG, infoG);
      if (!ge) {
        rechazar(txt(crudoG && crudoG.nombre, 60) || '(grupo sin nombre)', 'Grupo con un formato que no es válido.');
        continue;
      }
      if (vistosG[ge.id]) { rechazar(ge.nombre, 'Viene repetido.'); continue; }
      vistosG[ge.id] = true;
      infoG.recortes.forEach(function (t) { resumen.descartados.push('«' + ge.nombre + '»: ' + t + '.'); });
      gruposEntrantes.push(ge);
    }
    if (deOtroGrupo) {
      rechazar(Util.plural(deOtroGrupo, 'grupo más', 'grupos más'), 'El enlace solo puede tocar el grupo que enseña.');
    }
    if (deMas) {
      resumen.descartados.push(Util.plural(deMas, 'grupo', 'grupos') + ' de más (el máximo es ' + topes.grupos + ').');
    }

    for (i = 0; i < gruposEntrantes.length; i++) {
      ge = gruposEntrantes[i];
      var actual = grupo(ge.id);

      if (!actual) {
        if (lapidaDeGrupo(ge.id)) {
          // Lo borraste. Vuelve si es tu propia copia de seguridad (para eso
          // está) o si has dicho que sí al aviso del enlace.
          if (esCopiaPropia || opciones.reincorporar) {
            quitarLapidasDeGrupo(ge.id);
            resumen.gruposRecuperados++;
          } else {
            resumen.gruposNoResucitados++;
            continue;
          }
        }
        if (!esCopiaPropia) { ge.yo = null; ge.archivado = false; }
        ge.actualizado = ge.actualizado || Date.now();
        datos.grupos.push(ge);
        firmas[ge.id] = firmaMeta(ge);
        resumen.gruposNuevos++;
        resumen.gruposNuevosIds.push(ge.id);
      } else {
        // Participantes: se añaden los que falten (por id)
        var yaEstan = Object.create(null);
        actual.participantes.forEach(function (p) { yaEstan[p.id] = true; });
        for (j = 0; j < ge.participantes.length; j++) {
          if (!yaEstan[ge.participantes[j].id]) actual.participantes.push(ge.participantes[j]);
        }
        // Nombre y emoji: gana quien los cambió más tarde
        var masReciente = (ge.metaActualizado || 0) > (actual.metaActualizado || 0);
        if (masReciente) {
          actual.nombre = ge.nombre;
          actual.emoji = ge.emoji;
        }
        // Divisa: con gastos apuntados aquí no se cambia (descuadraría las
        // cuentas). Sin gastos aquí, gana la del móvil que sí los tiene: si
        // no, cada móvil se quedaría con una divisa y nadie lo diría.
        if (ge.divisaBase !== actual.divisaBase) {
          var conGastos = datos.gastos.some(function (x) { return x && x.grupoId === actual.id; });
          if (conGastos) {
            divisaDelOtro[actual.id] = ge.divisaBase;
            resumen.conflictos.push({
              titulo: actual.nombre,
              resuelto: 'La divisa del grupo sigue siendo ' + actual.divisaBase + ' (en el otro móvil pone ' +
                ge.divisaBase + '): ya hay gastos apuntados y cambiarla descuadraría las cuentas.'
            });
          } else if (traeGastos[ge.id]) {
            if (!masReciente) {
              resumen.conflictos.push({
                titulo: actual.nombre,
                resuelto: 'La divisa del grupo pasa a ser ' + ge.divisaBase + ' (aquí ponía ' + actual.divisaBase +
                  '): es la del otro móvil, que ya tiene gastos apuntados.'
              });
            }
            actual.divisaBase = ge.divisaBase;
          } else if (masReciente) {
            actual.divisaBase = ge.divisaBase;
          }
        }
        if (masReciente) actual.metaActualizado = ge.metaActualizado;
        firmas[actual.id] = firmaMeta(actual);
        if ((ge.actualizado || 0) > (actual.actualizado || 0)) actual.actualizado = ge.actualizado;
        resumen.gruposFusionados++;
      }
    }

    // ---- Gastos que llegan (con tope) y dónde está cada gasto local
    var crudosGastos = Array.isArray(paquete.gastos) ? paquete.gastos : [];
    if (crudosGastos.length > topes.gastos) {
      resumen.descartados.push(Util.plural(crudosGastos.length - topes.gastos, 'gasto', 'gastos') +
        ' de más (el máximo es ' + topes.gastos + ' de una vez).');
      crudosGastos = crudosGastos.slice(0, topes.gastos);
    }
    var llegaEditado = Object.create(null);   // id -> actualizado más reciente que trae el paquete
    crudosGastos.forEach(function (x) {
      if (x && idValido(x.id)) llegaEditado[x.id] = Math.max(llegaEditado[x.id] || 0, marca(x.actualizado));
    });
    var posicion = Object.create(null);
    datos.gastos.forEach(function (x, n) { if (x) posicion[x.id] = n; });

    // ---- Lápidas que llegan: lo que se borró en el otro móvil se borra
    // aquí, salvo que aquí se haya editado después, o que el mismo paquete
    // traiga ese gasto editado después de borrarlo.
    var lapidas = (paquete.borrados && typeof paquete.borrados === 'object') ? paquete.borrados : {};
    var lapMalas = 0, lapAjenas = 0;
    for (var idB in lapidas) {
      if (!tiene(lapidas, idB)) continue;
      var lap = lapidas[idB];
      if (!idValido(idB) || !lap || typeof lap !== 'object' || !idValido(lap.grupoId)) { lapMalas++; continue; }
      if (lap.esGrupo) continue;   // borrar un grupo entero no viaja: lo decide cada uno
      if (soloGrupo && lap.grupoId !== soloGrupo) { lapAjenas++; continue; }
      var tsLap = marca(lap.ts);
      if ((llegaEditado[idB] || 0) > tsLap) continue;
      var pos = posicion[idB];
      if (pos !== undefined) {
        var local = datos.gastos[pos];
        if (local.grupoId !== lap.grupoId) { lapAjenas++; continue; }
        if ((local.actualizado || 0) > tsLap) continue;   // aquí se editó después: se queda
        if (local.imagenId) fotosABorrar.push(local.imagenId);
        datos.gastos[pos] = null;
        delete posicion[idB];
        resumen.borradosAqui++;
      }
      if (!tiene(datos.borrados, idB)) datos.borrados[idB] = { ts: tsLap, grupoId: lap.grupoId };
    }
    if (lapMalas) rechazar(Util.plural(lapMalas, 'borrado', 'borrados'), 'Con un formato que no es válido.');
    if (lapAjenas) rechazar(Util.plural(lapAjenas, 'borrado', 'borrados'), 'El id pertenece a otro grupo.');

    // ---- Gastos
    for (i = 0; i < crudosGastos.length; i++) {
      var crudo = crudosGastos[i];
      var tituloCrudo = txt(crudo && crudo.titulo, 80) || '(sin nombre)';
      if (!crudo || typeof crudo !== 'object' || !idValido(crudo.id) || !idValido(crudo.grupoId)) {
        rechazar(tituloCrudo, 'Datos con un formato que no es válido.');
        continue;
      }
      if (soloGrupo && crudo.grupoId !== soloGrupo) {
        rechazar(tituloCrudo, 'Es de otro grupo, no del que enseña el enlace.');
        continue;
      }
      var gr = grupo(crudo.grupoId);
      if (!gr) {
        if (lapidaDeGrupo(crudo.grupoId)) { resumen.gastosDeGruposBorrados++; continue; }
        rechazar(tituloCrudo, 'No pertenece a ningún grupo que tengas.');
        continue;
      }

      var prep = prepararGasto(crudo, gr);
      (prep.recortes || []).forEach(function (t) { resumen.descartados.push(t + '.'); });
      if (prep.motivo) { rechazar(prep.gasto ? prep.gasto.titulo : tituloCrudo, prep.motivo); continue; }
      var xe = prep.gasto;

      var idx = posicion[xe.id];
      if (idx !== undefined && datos.gastos[idx].grupoId !== xe.grupoId) {
        rechazar(xe.titulo, 'El id pertenece a otro grupo.');
        continue;
      }

      // Lo que se borró aquí no vuelve, salvo que llegue editado DESPUÉS de
      // borrarlo. Si vuelve, su lápida ya no vale y se quita.
      var lapLocal = tiene(datos.borrados, xe.id) ? datos.borrados[xe.id] : null;
      if (lapLocal && !lapLocal.esGrupo) {
        if ((xe.actualizado || 0) <= (lapLocal.ts || 0)) { resumen.noResucitados++; continue; }
        delete datos.borrados[xe.id];
      }

      // En el otro móvil el grupo va en otra divisa: un gasto en esa divisa
      // con tasa 1 allí era «lo normal», pero aquí contaría 1 a 1
      if (divisaDelOtro[gr.id] && xe.divisa === divisaDelOtro[gr.id] && xe.tasa === 1) {
        prep.avisos.push('Va en ' + xe.divisa + ' (la divisa del grupo en el otro móvil) y se cuenta 1 ' + xe.divisa +
          ' = 1 ' + gr.divisaBase + '. Abre el gasto y pon el cambio de verdad.');
      }

      // Nunca cuadrar en silencio: lo que no cuadra entra, pero se dice
      prep.avisos.forEach(function (m) {
        resumen.noCuadran.push({ titulo: xe.titulo || '(sin título)', motivo: m });
      });

      if (idx === undefined) {
        posicion[xe.id] = datos.gastos.length;
        datos.gastos.push(xe);
        resumen.gastosNuevos++;
      } else {
        var mio = datos.gastos[idx];
        // Se comparan las dos versiones ya normalizadas, para que un campo
        // vacío frente a uno ausente no cuente como «cambio»
        var mioNorm = prepararGasto(mio, gr).gasto;
        var mismoContenido = mioNorm &&
          JSON.stringify(sinMetadatos(mioNorm)) === JSON.stringify(sinMetadatos(xe));
        if (mismoContenido) continue;
        if ((xe.actualizado || 0) > (mio.actualizado || 0)) {
          xe.imagenId = mio.imagenId || null;   // la foto local sigue siendo de este gasto
          datos.gastos[idx] = xe;
          resumen.gastosActualizados++;
          resumen.conflictos.push({
            titulo: xe.titulo,
            resuelto: 'Se ha quedado la versión más reciente (la que llega).'
          });
        } else if ((xe.actualizado || 0) < (mio.actualizado || 0)) {
          resumen.conflictos.push({
            titulo: mio.titulo,
            resuelto: 'Se ha quedado tu versión, que es más reciente.'
          });
        }
      }
    }
    if (resumen.borradosAqui) datos.gastos = datos.gastos.filter(Boolean);

    anotar(gruposEntrantes[0] ? gruposEntrantes[0].id : null, 'importado',
      'Datos importados: ' + resumen.gastosNuevos + ' gastos nuevos, ' +
      resumen.gastosActualizados + ' actualizados');

    // ---- ¿Cabe? Si no, se deshace todo y se dice
    if (intentarGuardar() === 'lleno') {
      var antes = JSON.parse(copiaDeshacer);
      datos.grupos = antes.grupos;
      datos.gastos = antes.gastos;
      datos.borrados = antes.borrados;
      datos.actividad = antes.actividad;
      recordarFirmas();
      cacheBalances = {};
      return {
        ok: false,
        error: 'No cabe en este dispositivo: no queda espacio para guardarlo y no se ha importado nada. ' +
          'Libera sitio (exporta una copia y borra grupos antiguos) y vuelve a intentarlo.'
      };
    }

    for (i = 0; i < fotosABorrar.length; i++) Imagenes.borrar(fotosABorrar[i]);
    cacheBalances = {};   // un gasto puede cambiar sin que cambie cuántos hay
    avisar();
    return { ok: true, resumen: resumen };
  }

  function sinMetadatos(g) {
    var c = Util.clonar(g);
    delete c.actualizado;
    delete c.creado;
    delete c.imagenId;
    if (c.ticket) delete c.ticket.textoBruto;
    return c;
  }

  function borrarTodo() {
    datos.grupos = [];
    datos.gastos = [];
    datos.actividad = [];
    datos.borrados = {};
    Imagenes.borrarTodo();
    cambio();
  }

  function tamano() {
    try { return (localStorage.getItem(CLAVE) || '').length; } catch (e) { return 0; }
  }

  // ---- Arranque --------------------------------------------------------

  cargar();

  return {
    datos: datos,
    suscribir: suscribir,
    guardarYa: guardarYa,

    grupos: grupos,
    grupo: grupo,
    crearGrupo: crearGrupo,
    guardarGrupo: guardarGrupo,
    borrarGrupo: borrarGrupo,
    archivarGrupo: archivarGrupo,
    anadirParticipante: anadirParticipante,
    quitarParticipante: quitarParticipante,

    gastosDe: gastosDe,
    gasto: gasto,
    guardarGasto: guardarGasto,
    borrarGasto: borrarGasto,

    balancesDe: balancesDe,
    saldoGlobal: saldoGlobal,
    divisaPrincipal: divisaPrincipal,

    actividad: actividad,
    limpiarActividad: limpiarActividad,

    ajustes: ajustes,
    guardarAjuste: guardarAjuste,

    exportarTodo: exportarTodo,
    exportarGrupo: exportarGrupo,
    importar: importar,
    sanearGasto: sanearGasto,
    idDispositivo: idDispositivo,
    tipoDeCopia: tipoDeCopia,
    grupoBorrado: grupoBorrado,
    borrarTodo: borrarTodo,
    tamano: tamano,

    hayRescate: hayRescate,
    textoRescate: textoRescate,
    olvidarRescate: olvidarRescate
  };
})();


/* =========================================================================
   IMÁGENES (IndexedDB)
   -------------------------------------------------------------------------
   Las fotos de los tickets no caben en localStorage, así que van aparte.
   ========================================================================= */

var Imagenes = (function () {
  'use strict';

  var BD = 'gastos-imagenes';
  var ALMACEN = 'fotos';
  var bd = null;

  function abrir() {
    return new Promise(function (resolver, rechazar) {
      if (bd) return resolver(bd);
      if (!window.indexedDB) return rechazar(new Error('Este navegador no admite IndexedDB'));
      var pet = indexedDB.open(BD, 1);
      pet.onupgradeneeded = function () {
        var d = pet.result;
        if (!d.objectStoreNames.contains(ALMACEN)) d.createObjectStore(ALMACEN);
      };
      pet.onsuccess = function () { bd = pet.result; resolver(bd); };
      pet.onerror = function () { rechazar(pet.error); };
    });
  }

  /** Guarda un blob o un dataURL y devuelve su id. */
  function guardar(datoImagen) {
    var id = Util.id('img');
    return abrir().then(function (d) {
      return new Promise(function (resolver, rechazar) {
        var tx = d.transaction(ALMACEN, 'readwrite');
        tx.objectStore(ALMACEN).put(datoImagen, id);
        tx.oncomplete = function () { resolver(id); };
        tx.onerror = function () { rechazar(tx.error); };
      });
    });
  }

  function obtener(id) {
    if (!id) return Promise.resolve(null);
    return abrir().then(function (d) {
      return new Promise(function (resolver, rechazar) {
        var pet = d.transaction(ALMACEN, 'readonly').objectStore(ALMACEN).get(id);
        pet.onsuccess = function () { resolver(pet.result || null); };
        pet.onerror = function () { rechazar(pet.error); };
      });
    }).catch(function () { return null; });
  }

  /** Devuelve una URL usable en un <img>. */
  function url(id) {
    return obtener(id).then(function (v) {
      if (!v) return null;
      if (typeof v === 'string') return v;               // dataURL
      return URL.createObjectURL(v);                     // Blob
    });
  }

  function borrar(id) {
    if (!id) return Promise.resolve();
    return abrir().then(function (d) {
      d.transaction(ALMACEN, 'readwrite').objectStore(ALMACEN).delete(id);
    }).catch(function () {});
  }

  function borrarTodo() {
    return abrir().then(function (d) {
      d.transaction(ALMACEN, 'readwrite').objectStore(ALMACEN).clear();
    }).catch(function () {});
  }

  return { guardar: guardar, obtener: obtener, url: url, borrar: borrar, borrarTodo: borrarTodo };
})();
