/* =========================================================================
   ESCÁNER DE TICKETS
   -------------------------------------------------------------------------
   foto (o texto pegado, o a mano) -> recortar -> leer -> revisar -> repartir
   -> guardar el gasto.

   CÓMO SE REPARTE
   Cada producto empieza con TODAS las personas del ticket marcadas: por
   defecto, todo se paga entre todos. Debajo de cada producto salen las caras
   de la gente, y tocar una cara saca a esa persona de ese producto.

   Para el caso de siempre —una cena de doce y una persona no bebe— hay un
   atajo: la app marca sola los productos con alcohol (🍷), y en «¿Quién no
   bebe?» se elige a esa persona y queda fuera de todos ellos de un toque.

   También se puede tocar a una persona arriba y ver de golpe todo lo que
   consume, para quitarle varias cosas a la vez.
   ========================================================================= */

var VistaEscaner = (function () {
  'use strict';

  var cont = null;
  var g = null;
  var e = null;          // estado del escáner

  // Lo deja VistaGasto cuando viene desde un gasto a medio hacer
  var borradorPendiente = null;
  var empezarEn = null;  // 'manual' para abrir directamente la entrada a mano
  var desdeFormulario = false;     // lo pide abrir(); pintar() lo pasa a la sesión
  var vuelveAlFormulario = false;  // ✕, Atrás y guardar vuelven al formulario del gasto
  var vuelveAlGrupo = false;       // se entró desde el grupo: ✕ y guardar vuelven con Atrás

  // La pantalla de la que se viene. Si es el grupo, al salir se vuelve a él
  // con Atrás del historial: con un reemplazo, el grupo quedaría dos veces
  // seguidas y el siguiente Atrás no haría nada. Es UN oyente para toda la
  // vida de la app (no uno por sesión), así que no se acumula.
  var hashAnterior = '';
  window.addEventListener('hashchange', function (ev) {
    var u = String((ev && ev.oldURL) || '');
    var i = u.indexOf('#');
    hashAnterior = i >= 0 ? u.slice(i) : '';
  });

  // Cada vez que se entra o se sale del escáner empieza otra sesión. Lo que
  // termina tarde (cargar la foto, leerla, guardarla) mira si sigue siendo
  // la suya; si ya no lo es, no toca nada, porque se colaría en otra pantalla.
  var sesion = 0;

  // ---- Estado ----------------------------------------------------------

  function inicial(base) {
    var ids = Modelo.idsDe(g);
    var participantes = (base && base.reparto && base.reparto.participantes &&
                         base.reparto.participantes.length)
      ? base.reparto.participantes.filter(function (id) { return ids.indexOf(id) >= 0; })
      : ids.slice();
    if (!participantes.length) participantes = ids.slice();

    var pagadores = (base && base.pagadores && base.pagadores.length)
      ? base.pagadores.filter(function (p) { return p && ids.indexOf(p.participanteId) >= 0; })
          .map(function (p) { return { participanteId: p.participanteId, centimos: Math.round(p.centimos || 0) }; })
      : [];
    if (pagadores.length > 1) {
      // De varios, cuenta quien ha puesto algo. Si nadie ha puesto nada
      // («Han pagado varios» antes de saber el total), queda SIN DECIDIR:
      // no se inventa que pagaron todos a partes iguales.
      pagadores = pagadores.filter(function (p) { return p.centimos > 0; });
    } else if (!pagadores.length) {
      pagadores = [{ participanteId: g.yo || ids[0], centimos: 0 }];
    }

    var guardado = base && base.id ? Estado.gasto(base.id) : null;

    return {
      paso: 'capturar',
      origen: null,          // 'foto' | 'texto' | 'manual'
      archivo: null,
      img: null,
      recorte: { x: 0, y: 0, w: 1, h: 1 },
      giro: 0,
      ticket: null,
      previaDataURL: null,
      previaNueva: false,
      progreso: 0,
      progresoTexto: '',
      error: null,
      participantes: participantes,
      pagadores: pagadores,
      base: base || null,
      // ¿Es un gasto que ya está guardado? Entonces su borrador va aparte.
      existia: !!guardado,
      baseActualizado: guardado ? (guardado.actualizado || 0) : 0,
      clave: claveBorrador(guardado ? base.id : 'nuevo'),
      // El id del gasto se fija ya: ni un doble toque ni un reintento crean dos
      idGasto: (base && base.id) || Util.id('g'),
      sucio: false,          // ¿has cambiado algo que daría pena perder?
      borradorPropio: false, // ¿el borrador guardado en e.clave es el de este ticket?
      guardando: false,
      textoPegado: '',       // lo que pegaste, para volver a él si no da líneas
      pedirTotal: false,     // has dicho que el total es otro: se vuelve a pedir
      totalAnterior: null,   // el total que había antes de corregirlo
      fueraNoBeben: [],      // de la lista de «no beben», quien ha salido del ticket
      arrastre: null
    };
  }

  // ---- Dinero, colores y frases -------------------------------------------

  /** La divisa del ticket es la del gasto, que es en la que se guarda. */
  function divisa() { return (e && e.base && e.base.divisa) || g.divisaBase; }
  function din(c) { return Util.dinero(c, divisa()); }

  /** «Son 90,00 € al cambio (1 USD = 0,9000 EUR)», si el ticket va en otra divisa. */
  function textoConversion(c) {
    if (divisa() === g.divisaBase) return '';
    var tasa = e.base ? Number(e.base.tasa) : NaN;
    if (!(isFinite(tasa) && tasa > 0)) return '';
    return 'Son ' + Util.dinero(Calculo.convertir(c, tasa), g.divisaBase) + ' al cambio (1 ' +
      Util.esc(divisa()) + ' = ' + tasa.toFixed(4).replace('.', ',') + ' ' + Util.esc(g.divisaBase) + ')';
  }

  /** El color de cada persona sale de su puesto en el grupo: hasta 12, ninguno se repite. */
  function colorDe(pid) {
    var i = Modelo.idsDe(g).indexOf(pid);
    return i >= 0 ? Util.colorIndice(i) : Util.color(pid);
  }

  function esYo(pid) { return !!g.yo && g.yo === pid; }

  /** Quien aparece en una lista dentro de una frase: «tú» si eres tú (al final). */
  function nombresDe(pids, tu) {
    var otros = pids.filter(function (p) { return !esYo(p); }).map(function (p) { return Modelo.nombre(g, p); });
    return otros.length < pids.length ? otros.concat([tu || 'tú']) : otros;
  }

  /** «Ana, Bea y Cris», o «María José, Lucía y 2 más» si son más de 3. */
  function listaCorta(nombres) {
    if (nombres.length <= 3) return Util.listaY(nombres);
    return nombres.slice(0, 2).join(', ') + ' y ' + (nombres.length - 2) + ' más';
  }

  /** Conjuga según quiénes son: formas = [tú, él o ella, ellos, vosotros]. */
  function verbo(pids, formas) {
    var conmigo = pids.some(esYo);
    if (pids.length === 1) return conmigo ? formas[0] : formas[1];
    return conmigo ? formas[3] : formas[2];
  }

  function mayuscula(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /** «Marta ya no paga el alcohol», «Ya no pagas el alcohol», «Marta y tú ya no pagáis…» */
  function fraseYaNoPagan(pids) {
    if (pids.length === 1 && esYo(pids[0])) return 'Ya no pagas el alcohol';
    return mayuscula(listaCorta(nombresDe(pids))) + ' ya no ' +
      verbo(pids, ['pagas', 'paga', 'pagan', 'pagáis']) + ' el alcohol';
  }

  /** «Vuelven a pagarlo: Marta», «Vuelves a pagarlo tú», «Volvéis a pagarlo: Marta y tú» */
  function fraseVuelven(pids) {
    if (pids.length === 1 && esYo(pids[0])) return 'Vuelves a pagarlo tú';
    return (pids.some(esYo) ? 'Volvéis' : 'Vuelven') + ' a pagarlo: ' + listaCorta(nombresDe(pids));
  }

  /** «VINO RIOJA» pasa a Ana y Bea. Junta los productos que pasan a la misma gente. */
  function frasePasan(pasan) {
    var grupos = {}, orden = [];
    pasan.forEach(function (p) {
      var k = p.a.join(',');
      if (!grupos[k]) { grupos[k] = { a: p.a, nombres: [] }; orden.push(k); }
      grupos[k].nombres.push('«' + p.nombre + '»');
    });
    return orden.map(function (k) {
      var gr = grupos[k];
      return listaCorta(gr.nombres) + (gr.nombres.length > 1 ? ' pasan a ' : ' pasa a ') +
        listaCorta(nombresDe(gr.a, 'ti'));
    }).join('. ');
  }

  // ---- Borrador a salvo -------------------------------------------------
  // Si el móvil mata la pestaña al bloquear la pantalla, o te sales sin
  // querer, el ticket a medio repartir no se pierde. Hay uno por gasto
  // guardado y otro para el ticket nuevo, y solo se escribe cuando has
  // cambiado algo: mirar el reparto de un gasto y salir no deja nada.

  function claveBorrador(cual) { return 'escaner.borrador.' + g.id + '.' + cual; }

  function guardarBorrador() {
    if (!e || !e.sucio || !e.ticket || (e.paso !== 'revisar' && e.paso !== 'repartir')) return;
    // Sin líneas no hay nada que retomar (y no se ofrece un ticket vacío).
    // Solo se tira el borrador si es el de este ticket: una foto o un texto
    // que no dan ninguna línea no se llevan por delante el ticket a medias
    // que tenías de antes.
    if (!e.ticket.articulos.length) {
      if (e.borradorPropio) { borrarBorrador(); e.borradorPropio = false; }
      return;
    }
    try {
      localStorage.setItem(e.clave, JSON.stringify({
        paso: e.paso,
        origen: e.origen,
        ticket: e.ticket,
        participantes: e.participantes,
        pagadores: e.pagadores,
        base: e.base,
        existia: e.existia,
        baseActualizado: e.baseActualizado,
        previaNueva: e.previaNueva,
        textoPegado: e.textoPegado,
        fueraNoBeben: e.fueraNoBeben,
        guardado: Date.now()
      }));
      e.borradorPropio = true;
      if (e.previaDataURL) sessionStorage.setItem(e.clave + '.previa', e.previaDataURL);
    } catch (x) { /* sin espacio: se sigue sin red de seguridad */ }
  }

  /**
   * ¿Se puede seguir con este borrador? No, si no tiene líneas, si su gasto
   * se ha borrado o si el gasto se ha guardado después: «Seguir con él» no
   * puede resucitar un gasto borrado ni pisar cambios ya guardados.
   */
  function borradorVale(d) {
    if (!d || !d.ticket || !d.ticket.articulos || !d.ticket.articulos.length) return false;
    var id = d.base && d.base.id;
    if (!id) return true;
    if ((Estado.datos.borrados || {})[id]) return false;
    var guardado = Estado.gasto(id);
    if (d.existia && !guardado) return false;
    if (guardado && (guardado.actualizado || 0) > (d.baseActualizado || 0)) return false;
    return true;
  }

  /** El borrador de esa clave, si sigue valiendo. Si no, se tira. */
  function leerBorrador(clave) {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(clave) || 'null'); } catch (x) { d = null; }
    if (!d) return null;
    if (!borradorVale(d)) { borrarBorrador(clave); return null; }
    return d;
  }

  function borrarBorrador(clave) {
    clave = clave || e.clave;
    try {
      localStorage.removeItem(clave);
      sessionStorage.removeItem(clave + '.previa');
    } catch (x) {}
  }

  /**
   * Antes había un solo borrador por grupo. Si era de un ticket nuevo, pasa
   * a ser el del ticket nuevo; si era la copia de un gasto guardado, se tira.
   */
  function migrarBorradorViejo() {
    var vieja = 'escaner.borrador.' + g.id;
    try {
      var crudo = localStorage.getItem(vieja);
      if (crudo === null) return;
      var previa = sessionStorage.getItem(vieja + '.previa');
      localStorage.removeItem(vieja);
      sessionStorage.removeItem(vieja + '.previa');
      var d = JSON.parse(crudo);
      var nueva = claveBorrador('nuevo');
      if (borradorVale(d) && !(d.base && Estado.gasto(d.base.id)) && localStorage.getItem(nueva) === null) {
        localStorage.setItem(nueva, crudo);
        if (previa) sessionStorage.setItem(nueva + '.previa', previa);
      }
    } catch (x) {}
  }

  function mismaLista(a, b) { return JSON.stringify(a || null) === JSON.stringify(b || null); }

  /**
   * Sigue con un borrador. Si llega una base más reciente (la del formulario
   * de donde vienes), sus datos mandan: título, fecha, nota... y también
   * quién está y quién paga, salvo que sea el mismo gasto y no los hayas
   * cambiado en el formulario desde entonces. Del borrador sale el ticket.
   */
  function retomarBorrador(d, baseActual) {
    var ids = Modelo.idsDe(g);
    var antes = d.base || {};
    var mismo = !baseActual || antes.id === baseActual.id;
    var ahora = baseActual || {};

    e = inicial(baseActual || d.base);
    e.paso = d.paso === 'repartir' ? 'repartir' : 'revisar';
    e.origen = d.origen;
    e.ticket = d.ticket;

    // Solo gente que sigue en el grupo: un fantasma rompería los saldos
    if (mismo && (!baseActual || mismaLista(ahora.reparto && ahora.reparto.participantes,
                                            antes.reparto && antes.reparto.participantes))) {
      var dentro = (d.participantes || []).filter(function (id) { return ids.indexOf(id) >= 0; });
      if (dentro.length) e.participantes = dentro;
    }
    if (mismo && (!baseActual || mismaLista(ahora.pagadores, antes.pagadores))) {
      var pagan = (d.pagadores || []).filter(function (p) { return p && ids.indexOf(p.participanteId) >= 0; });
      if (pagan.length) e.pagadores = pagan;
    }

    e.previaNueva = !!d.previaNueva;
    e.textoPegado = typeof d.textoPegado === 'string' ? d.textoPegado : '';
    e.fueraNoBeben = Array.isArray(d.fueraNoBeben) ? d.fueraNoBeben.filter(function (id) {
      return ids.indexOf(id) >= 0;
    }) : [];
    try { e.previaDataURL = sessionStorage.getItem(e.clave + '.previa') || null; } catch (x) {}
    e.sucio = true;   // es trabajo tuyo: se sigue guardando
    e.borradorPropio = true;
    sanearAsignaciones(true);
  }

  // ---- Montaje ---------------------------------------------------------

  function pintar(contenedor, params) {
    sesion++;
    cont = contenedor;
    g = Estado.grupo(params.grupoId);

    var base = borradorPendiente;
    borradorPendiente = null;
    var modo = empezarEn;
    empezarEn = null;
    vuelveAlFormulario = desdeFormulario;
    desdeFormulario = false;
    // Solo si se ha llegado aquí desde el grupo (no al recargar ni con un enlace)
    vuelveAlGrupo = !vuelveAlFormulario && hashAnterior === '#/g/' + g.id &&
      location.hash === '#/g/' + g.id + '/escanear';
    hashAnterior = '';

    migrarBorradorViejo();
    e = inicial(base);

    // Un reparto a medias de este mismo gasto: se sigue donde se dejó
    var suyo = e.existia ? leerBorrador(e.clave) : null;
    if (suyo) {
      retomarBorrador(suyo, base);
      modo = null;
    } else if (base && base.ticket && base.ticket.articulos && base.ticket.articulos.length) {
      // Viene de un gasto que ya tiene ticket: directo a repartirlo
      e.ticket = Util.clonar(base.ticket);
      e.origen = 'manual';
      e.paso = 'repartir';
      sanearAsignaciones(true);   // quien ya no está en el gasto, fuera de los productos
      prepararReparto();
    } else if (modo === 'manual') {
      if (leerBorrador(e.clave)) {
        modo = null;   // hay un ticket a medias: antes se enseña, para que elijas
      } else {
        e.ticket = Modelo.crearTicket({});
        e.origen = 'manual';
        e.paso = 'revisar';
      }
    }

    // Los oyentes se ponen UNA vez; dibujar() solo cambia el contenido.
    conectar();
    dibujar();

    if (suyo) UI.brindis('Sigues donde lo dejaste. Para empezar de cero, toca 🔄', 'ok', 3200);
    if (modo === 'manual') enSesion(150, function () { editarArticulo(-1); });
  }

  /** Como setTimeout, pero no hace nada si para entonces ya has salido. */
  function enSesion(ms, fn) {
    var mia = sesion;
    setTimeout(function () { if (mia === sesion) fn(); }, ms);
  }

  /** Has cambiado algo: a partir de ahora hay trabajo que no perder. */
  function trasCambio() {
    e.sucio = true;
    dibujar();
  }

  function dibujar() {
    // «El ticket no tiene total: usar la suma» no es un total impreso: sigue
    // a las líneas, para no avisar luego de un descuadre que no existe
    if (e.ticket && e.ticket.totalPorSuma) e.ticket.totalDetectadoCentimos = Calculo.totalTicket(e.ticket);

    var html = '<header class="cabecera">' +
      '<button class="btn btn--icono" data-salir aria-label="Salir">✕</button>' +
      '<div class="cabecera__titulo"><h1>' +
        (e.paso === 'repartir' ? 'Repartir el ticket' : 'Escanear ticket') + '</h1>' +
      '<div class="sub">' + Util.esc(g.nombre) + '</div></div>' +
      (e.paso === 'repartir'
        ? '<button class="btn btn--icono" data-volver-revisar aria-label="Volver a las líneas">✏️</button>' : '') +
      (e.paso === 'revisar' || e.paso === 'repartir'
        ? '<button class="btn btn--icono" data-rehacer aria-label="Volver a empezar">🔄</button>' : '') +
      '</header>';

    if (e.paso === 'capturar')   html += pasoCapturar();
    if (e.paso === 'pegar')      html += pasoPegar();
    if (e.paso === 'recortar')   html += pasoRecortar();
    if (e.paso === 'analizando') html += pasoAnalizando();
    if (e.paso === 'revisar')    html += pasoRevisar();
    if (e.paso === 'repartir')   html += pasoRepartir();

    cont.innerHTML = html;

    // La fila de personas se pega justo debajo de la cabecera al bajar
    var cab = cont.querySelector('.cabecera');
    if (cab) cont.style.setProperty('--alto-cabecera', cab.offsetHeight + 'px');

    if (e.paso === 'recortar') montarRecorte();
    else soltarOyentesRecorte();

    guardarBorrador();
  }

  // ---- Paso 1: capturar ------------------------------------------------

  function pasoCapturar() {
    var d = Ocr.disponible();
    var html = '<div class="contenido">';

    var pendiente = leerBorrador(e.clave);
    if (pendiente) {
      var total = Calculo.totalTicket(pendiente.ticket);
      var arts = pendiente.ticket.articulos;
      // Que se sepa de qué ticket se trata: su título, su comercio o sus primeras líneas
      var cual = (pendiente.base && pendiente.base.titulo && pendiente.base.titulo.trim()) ||
        pendiente.ticket.comercio ||
        arts.slice(0, 2).map(function (a) { return a.nombre; }).join(', ') + (arts.length > 2 ? '…' : '');
      html += '<div class="tarjeta mb-2"><div class="tarjeta__cuerpo">' +
        '<div class="fila__titulo">🧾 Tienes un ticket a medias</div>' +
        '<div class="fila__sub"><b>' + Util.esc(cual) + '</b></div>' +
        '<div class="fila__sub">' + Util.plural(arts.length, 'línea') +
          ' · ' + Util.dinero(total, (pendiente.base && pendiente.base.divisa) || g.divisaBase) +
          ' · ' + Util.haceCuanto(pendiente.guardado) + '</div>' +
        (e.base && !e.existia
          ? '<div class="fila__sub mt-1">Si sigues con él, se guarda con lo que has puesto en el ' +
            'formulario: título, quién paga y quién está.</div>'
          : '') +
        '<div class="fila-flex mt-2">' +
          '<button class="btn btn--ticket crecer" data-retomar>Seguir con él</button>' +
          '<button class="btn crecer" data-descartar-borrador>Descartarlo</button>' +
        '</div></div></div>';
    }

    if (!d.ok) {
      html += UI.aviso(d.motivo === 'file'
        ? '<b>El lector de fotos necesita el servidor local.</b> Has abierto la app con doble ' +
          'clic en <code>index.html</code> y así el navegador bloquea el motor de OCR. ' +
          'Arráncala con <b>INICIAR.bat</b>. Mientras tanto, puedes pegar el texto del ticket ' +
          'o escribir las líneas a mano: el reparto funciona igual.'
        : '<b>Este navegador no admite el lector de fotos.</b> Pega el texto del ticket o ' +
          'escribe las líneas a mano.', 'atencion');
    } else {
      html += '<div class="zona-escaner">' +
          '<span class="emoji">🧾</span>' +
          '<h3>Haz una foto al ticket</h3>' +
          '<p>Apóyalo en una superficie plana, con buena luz y sin sombras. ' +
          'Cuanto más recto y más lleno el encuadre, mejor se lee.</p>' +
          '<label class="btn btn--ticket btn--grande" style="width:100%">' +
          '📷 Hacer una foto' +
          '<input type="file" accept="image/*" capture="environment" hidden data-foto></label>' +
          '<label class="btn btn--bloque mt-1" style="width:100%">' +
          '🖼️ Elegir de la galería' +
          '<input type="file" accept="image/*" hidden data-foto></label>' +
        '</div>';
    }

    html += '<div class="seccion-titulo">Otras formas</div>' +
      '<div class="tarjeta"><div class="lista">' +
        '<button class="fila" data-ir-pegar><span style="font-size:20px">📋</span>' +
          '<div class="fila__medio"><div class="fila__titulo">Pegar el texto del ticket</div>' +
          '<div class="fila__sub">Lo más fiable si la foto sale mal</div></div>' +
          '<span class="mini">›</span></button>' +
        '<button class="fila" data-manual><span style="font-size:20px">✍️</span>' +
          '<div class="fila__medio"><div class="fila__titulo">Escribir las líneas a mano</div>' +
          '<div class="fila__sub">Para cuentas cortas</div></div>' +
          '<span class="mini">›</span></button>' +
      '</div></div>';

    html += '</div>';
    return html;
  }

  // ---- Paso 1b: pegar el texto -----------------------------------------

  function pasoPegar() {
    return '<div class="contenido contenido--con-barra">' +
      '<p class="mb-2">El móvil sabe leer el texto de una foto mejor que nadie. Cópialo y pégalo aquí:</p>' +
      '<div class="tarjeta mb-2"><div class="tarjeta__cuerpo mini">' +
        '<b>iPhone:</b> abre la foto del ticket en Fotos, mantén pulsado sobre el texto, ' +
        '«Seleccionar todo» y «Copiar».<br><br>' +
        '<b>Android:</b> abre la foto con Google Lens (o el botón de Lens de la cámara), ' +
        'toca «Texto», «Seleccionar todo» y «Copiar».' +
      '</div></div>' +
      '<div class="campo"><label for="pg-texto">Texto del ticket</label>' +
      '<textarea id="pg-texto" style="min-height:220px;font-family:ui-monospace,Consolas,monospace;font-size:13px" ' +
        'placeholder="2 CERVEZA MAHOU  1,20  2,40&#10;1 PAN INTEGRAL  0,85&#10;TOTAL  3,25">' +
        Util.esc(e.textoPegado || '') + '</textarea></div>' +
      '</div>' +
      '<div class="barra-accion"><div class="fila-flex">' +
        '<button class="btn" data-volver-capturar>Atrás</button>' +
        '<button class="btn btn--ticket crecer btn--grande" data-leer-texto>Leer el texto</button>' +
      '</div></div>';
  }

  // ---- Paso 2: recortar ------------------------------------------------

  function pasoRecortar() {
    return '<div class="contenido contenido--con-barra">' +
      '<p class="mini mb-2">Arrastra las esquinas para dejar solo el ticket. ' +
      'Recortar bien es lo que más ayuda a que se lea.</p>' +
      '<div class="lienzo-recorte"><canvas id="rec-lienzo"></canvas></div>' +
      '<div class="fila-flex mt-2">' +
        '<button class="btn crecer" data-girar="-90">↺ Girar</button>' +
        '<button class="btn crecer" data-girar="90">↻ Girar</button>' +
        '<button class="btn crecer" data-recorte-todo>Todo</button>' +
      '</div>' +
      '</div>' +
      '<div class="barra-accion">' +
        '<button class="btn btn--ticket btn--bloque btn--grande" data-leer>Leer el ticket</button>' +
      '</div>';
  }

  // Los oyentes del recorte viven en window; si no se quitan, cada redibujado
  // (girar, por ejemplo) apila unos cuantos más sobre lienzos ya desechados.
  var oyentesRecorte = null;

  function soltarOyentesRecorte() {
    if (!oyentesRecorte) return;
    window.removeEventListener('mousemove', oyentesRecorte.mover);
    window.removeEventListener('touchmove', oyentesRecorte.mover);
    window.removeEventListener('mouseup', oyentesRecorte.soltar);
    window.removeEventListener('touchend', oyentesRecorte.soltar);
    oyentesRecorte = null;
  }

  function montarRecorte() {
    soltarOyentesRecorte();
    var canvas = cont.querySelector('#rec-lienzo');
    // Un lienzo que ya no está en pantalla no se monta: sus oyentes se quedarían colgados
    if (!canvas || !e.img || !canvas.isConnected) return;

    var ctx = canvas.getContext('2d');
    var anchoCaja = canvas.parentNode.clientWidth || 340;

    var girado = (e.giro === 90 || e.giro === 270);
    var iw = girado ? e.img.naturalHeight : e.img.naturalWidth;
    var ih = girado ? e.img.naturalWidth : e.img.naturalHeight;

    var escala = anchoCaja / iw;
    var w = Math.round(iw * escala);
    var h = Math.round(ih * escala);
    canvas.width = w;
    canvas.height = h;

    function repintar() {
      ctx.save();
      ctx.clearRect(0, 0, w, h);
      ctx.translate(w / 2, h / 2);
      ctx.rotate(e.giro * Math.PI / 180);
      var dw = girado ? h : w, dh = girado ? w : h;
      ctx.drawImage(e.img, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();

      var r = e.recorte;
      var x = r.x * w, y = r.y * h, rw = r.w * w, rh = r.h * h;

      ctx.fillStyle = 'rgba(10,12,16,.62)';
      ctx.fillRect(0, 0, w, y);
      ctx.fillRect(0, y + rh, w, h - y - rh);
      ctx.fillRect(0, y, x, rh);
      ctx.fillRect(x + rw, y, w - x - rw, rh);

      ctx.strokeStyle = '#FFB020';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, rw, rh);

      ctx.fillStyle = '#FFB020';
      var t = 13;
      [[x, y], [x + rw, y], [x, y + rh], [x + rw, y + rh]].forEach(function (p) {
        ctx.fillRect(p[0] - t / 2, p[1] - t / 2, t, t);
      });
    }

    function posicion(ev) {
      var caja = canvas.getBoundingClientRect();
      var cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - caja.left;
      var cy = (ev.touches ? ev.touches[0].clientY : ev.clientY) - caja.top;
      return { x: Math.max(0, Math.min(1, cx / caja.width)), y: Math.max(0, Math.min(1, cy / caja.height)) };
    }

    function esquinaCercana(p) {
      var r = e.recorte;
      var esquinas = [
        { n: 'nw', x: r.x, y: r.y },
        { n: 'ne', x: r.x + r.w, y: r.y },
        { n: 'sw', x: r.x, y: r.y + r.h },
        { n: 'se', x: r.x + r.w, y: r.y + r.h }
      ];
      for (var i = 0; i < esquinas.length; i++) {
        var dx = (esquinas[i].x - p.x) * w, dy = (esquinas[i].y - p.y) * h;
        if (Math.sqrt(dx * dx + dy * dy) < 26) return esquinas[i].n;
      }
      if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) return 'mover';
      return null;
    }

    function empezar(ev) {
      var p = posicion(ev);
      var q = esquinaCercana(p);
      if (!q) return;
      ev.preventDefault();
      e.arrastre = { tipo: q, desde: p, recorteInicial: Util.clonar(e.recorte) };
    }

    function mover(ev) {
      if (!e.arrastre) return;
      ev.preventDefault();
      var p = posicion(ev);
      var a = e.arrastre, r0 = a.recorteInicial;
      var MIN = 0.08;

      if (a.tipo === 'mover') {
        var dx = p.x - a.desde.x, dy = p.y - a.desde.y;
        e.recorte.x = Math.max(0, Math.min(1 - r0.w, r0.x + dx));
        e.recorte.y = Math.max(0, Math.min(1 - r0.h, r0.y + dy));
      } else {
        var x1 = r0.x, y1 = r0.y, x2 = r0.x + r0.w, y2 = r0.y + r0.h;
        if (a.tipo.indexOf('w') >= 0) x1 = Math.min(p.x, x2 - MIN);
        if (a.tipo.indexOf('e') >= 0) x2 = Math.max(p.x, x1 + MIN);
        if (a.tipo.indexOf('n') >= 0) y1 = Math.min(p.y, y2 - MIN);
        if (a.tipo.indexOf('s') >= 0) y2 = Math.max(p.y, y1 + MIN);
        e.recorte = { x: Math.max(0, x1), y: Math.max(0, y1),
                      w: Math.min(1, x2) - Math.max(0, x1), h: Math.min(1, y2) - Math.max(0, y1) };
      }
      repintar();
    }

    function soltar() { e.arrastre = null; }

    canvas.addEventListener('mousedown', empezar);
    canvas.addEventListener('touchstart', empezar, { passive: false });
    window.addEventListener('mousemove', mover);
    window.addEventListener('touchmove', mover, { passive: false });
    window.addEventListener('mouseup', soltar);
    window.addEventListener('touchend', soltar);
    oyentesRecorte = { mover: mover, soltar: soltar };

    repintar();
  }

  /** App llama aquí al cambiar de pantalla. */
  function desmontar() {
    sesion++;
    soltarOyentesRecorte();
  }

  // ---- Paso 3: analizando ----------------------------------------------

  function pasoAnalizando() {
    return '<div class="contenido">' +
      '<div class="zona-escaner">' +
        '<span class="emoji">🔎</span>' +
        '<h3>Leyendo el ticket</h3>' +
        '<p data-progreso-texto>' + Util.esc(e.progresoTexto || 'Un momento…') + '</p>' +
        '<div class="progreso"><div class="progreso__barra" style="width:' +
          Math.round(e.progreso * 100) + '%"></div></div>' +
        '<p class="mini mt-2">La primera vez tarda algo más porque tiene que cargar ' +
        'el diccionario de español. Después va mucho más rápido.</p>' +
      '</div>' +
      (e.previaDataURL
        ? '<div class="vista-ticket mt-2"><img src="' + e.previaDataURL + '" alt="Ticket"></div>'
        : '') +
      '</div>';
  }

  // ---- Paso 4: revisar -------------------------------------------------

  /**
   * ¿Hay que pedir el total antes de repartir? Si el ticket se ha LEÍDO y no
   * lo trae, o si has dicho que el que había no es el bueno.
   */
  function faltaTotal() {
    var t = e.ticket;
    return (e.origen === 'foto' || e.origen === 'texto' || e.pedirTotal) &&
           t.articulos.length > 0 &&
           (t.totalDetectadoCentimos === null || t.totalDetectadoCentimos === undefined);
  }

  /** ¿Hay un total impreso con el que comparar? (La suma de las líneas no cuenta.) */
  function hayTotalImpreso() {
    var t = e.ticket;
    return !!t && !t.totalPorSuma && t.totalDetectadoCentimos !== null && t.totalDetectadoCentimos !== undefined;
  }

  /**
   * Lo que se va a guardar. Si el ticket cuadra, su total. Si la diferencia
   * con el total impreso es de redondeo (1 o 2 céntimos), lo que dice el
   * ticket, que es lo que se pagó. Si es mayor, la suma de las líneas (y se
   * pregunta antes de guardar).
   */
  function cuentaTicket() {
    var v = Calculo.validarTicket(e.ticket);
    if (!hayTotalImpreso()) {
      v = { cuadra: true, redondeo: false, calculado: v.calculado, declarado: null, diferencia: 0 };
    }
    return { v: v, total: v.redondeo ? v.declarado : v.calculado };
  }

  function pasoRevisar() {
    var t = e.ticket;
    var v = cuentaTicket().v;
    var suma = Calculo.sumaArticulos(t);
    var cargos = Calculo.sumaCargos(t);
    var total = suma + cargos;

    var html = '<div class="contenido contenido--con-barra">';

    if (e.error) html += UI.aviso(Util.esc(e.error), 'error');

    if (!t.articulos.length) {
      if (e.origen === 'manual') {
        html += UI.aviso('Añade las líneas del ticket con el botón de abajo.', 'atencion');
      } else if (e.origen === 'texto') {
        // Lo que acabas de hacer es pegar el texto: el aviso de las fotos no ayuda
        html += UI.aviso('<b>No hemos encontrado precios en el texto.</b> A veces, al copiar, los ' +
          'nombres y los precios salen por separado. Vuelve al texto y deja cada precio en la línea ' +
          'de su producto, o mete las líneas a mano.' +
          '<br><button class="btn btn--pequeno mt-1" data-volver-texto>Volver al texto</button>', 'atencion');
      } else {
        html += UI.aviso('<b>No se ha reconocido ninguna línea.</b> Suele pasar con fotos borrosas o muy ' +
          'inclinadas. Prueba con otra foto, <b>pega el texto del ticket</b> (más fiable) ' +
          'o mete las líneas a mano.', 'atencion');
      }
    } else if (e.origen !== 'manual') {
      var dudosos = t.articulos.filter(function (a) { return a.dudoso; }).length;
      html += UI.aviso('Se han leído <b>' + Util.plural(t.articulos.length, 'línea') + '</b>. ' +
        (dudosos ? 'Hay <b>' + dudosos + '</b> en ámbar porque no están claras. ' : '') +
        '<b>Repásalas antes de seguir</b>: el lector se equivoca a veces.', 'info');
    }

    // Sin total impreso no hay forma de saber si falta alguna línea:
    // se pide, en vez de dar el ticket por bueno en silencio.
    if (faltaTotal()) {
      html += '<div class="aviso aviso--atencion"><span class="ico">⚠️</span><div>' +
        (e.pedirTotal
          ? '<b>¿Cuánto pone en el TOTAL del ticket?</b> Escríbelo para comprobar que no falta ninguna línea.'
          : '<b>No se ha encontrado el TOTAL del ticket.</b> Escríbelo para comprobar que no falta ' +
            'ninguna línea.') +
        '<div class="fila-flex mt-1">' +
          '<input type="text" inputmode="decimal" id="rv-total" placeholder="Total" style="max-width:130px"' +
            (e.totalAnterior ? ' value="' + Util.dineroPlano(e.totalAnterior) + '"' : '') + '>' +
          '<button class="btn btn--pequeno" data-poner-total>Comprobar</button>' +
        '</div>' +
        '<button class="btn btn--pequeno btn--fantasma mt-1" data-total-suma>' +
          'El ticket no tiene total: usar la suma (' + din(total) + ')</button>' +
        '</div></div>';
    } else if (hayTotalImpreso() && !v.cuadra) {
      // Nunca «exactamente» si no es exacto: se dice cuánto y se ofrecen dos salidas
      html += UI.aviso(
        (v.redondeo
          ? 'El total del ticket (<b>' + din(v.declarado) + '</b>) difiere en ' + din(Math.abs(v.diferencia)) +
            ' de lo que suman las líneas (<b>' + din(total) + '</b>). Suele ser el redondeo del ticket: ' +
            'si lo dejas así, se guarda lo que pone el ticket.'
          : 'En el ticket pone <b>' + din(v.declarado) + '</b> pero las líneas suman <b>' + din(total) +
            '</b>. ' + (v.diferencia > 0 ? 'Faltan ' : 'Sobran ') + din(Math.abs(v.diferencia)) + '. ' +
            'Corrige alguna línea, añade la diferencia como una línea más o, si el total está mal ' +
            'leído, cámbialo.') +
        '<div class="fila-flex mt-1" style="flex-wrap:wrap">' +
          '<button class="btn btn--pequeno" data-cuadrar>Añadir la diferencia</button>' +
          '<button class="btn btn--pequeno" data-otro-total>El total es otro</button>' +
        '</div>', 'atencion');
    } else if (t.articulos.length && hayTotalImpreso()) {
      html += UI.aviso('Las líneas suman exactamente el total del ticket. ✓', 'ok');
    }

    if (e.previaDataURL) {
      html += '<details class="tarjeta" style="padding:12px 16px">' +
        '<summary style="cursor:pointer;font-weight:600;font-size:14px">Ver la foto del ticket</summary>' +
        '<div class="vista-ticket mt-2"><img src="' + e.previaDataURL + '" alt="Ticket"></div>' +
        '</details>';
    }

    html += '<div class="seccion-titulo fila-flex entre"><span>Productos</span>' +
      '<span class="tabular">' + din(suma) + '</span></div>' +
      (t.articulos.length
        ? '<div class="tarjeta"><div class="lista">' +
          t.articulos.map(function (a, i) {
            return '<button class="articulo' + (a.dudoso ? ' articulo--dudoso' : '') +
              '" data-editar-art="' + i + '">' +
              (a.cantidad && a.cantidad !== 1
                ? '<span class="articulo__cant">×' + formatearCantidad(a.cantidad) + '</span>' : '') +
              '<div class="articulo__medio">' +
                '<div class="articulo__nombre">' + (Alcohol.lleva(a) ? '🍷 ' : '') +
                  Util.esc(a.nombre) + '</div>' +
                (a.dudoso ? '<div class="articulo__meta">⚠️ Revisa esta línea</div>' : '') +
              '</div>' +
              '<span class="articulo__precio">' + din(a.totalCentimos) + '</span>' +
              '</button>';
          }).join('') + '</div></div>'
        : '') +
      '<button class="btn btn--bloque mt-1" data-add-art>+ Añadir un producto</button>';

    html += '<div class="seccion-titulo fila-flex entre"><span>Impuestos, propina y descuentos</span>' +
      '<span class="tabular">' + din(cargos) + '</span></div>' +
      '<div class="tarjeta"><div class="lista">' +
      (t.cargos.length
        ? t.cargos.map(function (c, i) {
            return '<button class="articulo" data-editar-cargo="' + i + '">' +
              '<div class="articulo__medio"><div class="articulo__nombre">' +
                Util.esc(c.etiqueta) + '</div>' +
              '<div class="articulo__meta">' + etiquetaTipoCargo(c.tipo) + '</div></div>' +
              '<span class="articulo__precio ' + (c.centimos < 0 ? 'importe--pos' : '') + '">' +
                din(c.centimos) + '</span></button>';
          }).join('')
        : '<div class="fila"><div class="fila__medio"><div class="fila__sub">' +
          'Ninguno. En los tickets de supermercado el IVA ya va incluido en cada precio.' +
          '</div></div></div>') +
      '</div></div>' +
      '<div class="fila-flex mt-1">' +
        '<button class="btn btn--pequeno crecer" data-add-cargo="propina">+ Propina</button>' +
        '<button class="btn btn--pequeno crecer" data-add-cargo="iva">+ IVA aparte</button>' +
        '<button class="btn btn--pequeno crecer" data-add-cargo="descuento">+ Descuento</button>' +
      '</div>';

    // El recuadro del total se puede tocar para corregir el total del ticket
    var conv = textoConversion(total);
    html += '<button type="button" class="saldo-global saldo-global--boton mt-3" data-corregir-total>' +
      '<div class="saldo-global__etiqueta">' +
        (hayTotalImpreso() && !v.cuadra ? 'Suman las líneas' : 'Total del ticket') + '</div>' +
      '<div class="importe importe--xl">' + din(total) + '</div>' +
      (hayTotalImpreso() && !v.cuadra ? '<div class="mini">El ticket dice ' + din(v.declarado) + '</div>' : '') +
      (conv ? '<div class="mini">' + conv + '</div>' : '') +
      (t.comercio ? '<div class="mini">' + Util.esc(t.comercio) + '</div>' : '') +
      '<div class="mini mt-1">✏️ Toca para cambiar el total del ticket</div>' +
      '</button>';

    // Sin el total no se pasa, pero el botón no se apaga: al tocarlo te lleva al campo
    html += '</div>' +
      '<div class="barra-accion">' +
        '<button class="btn btn--ticket btn--bloque btn--grande" data-ir-repartir' +
          (!t.articulos.length ? ' disabled' : '') + '>' +
        (faltaTotal() ? 'Falta el total del ticket' : 'Repartir ›') + '</button>' +
      '</div>';

    return html;
  }

  function etiquetaTipoCargo(t) {
    return { iva: 'Impuesto que se suma aparte', propina: 'Propina', servicio: 'Servicio',
             descuento: 'Descuento', otro: 'Otro cargo' }[t] || 'Cargo';
  }

  function formatearCantidad(c) {
    if (Math.abs(c - Math.round(c)) < 0.001) return String(Math.round(c));
    return String(c).replace('.', ',');
  }

  // ---- Paso 5: repartir ------------------------------------------------

  /**
   * Etiquetas cortas y SIN repetir para las caras. Se empieza con dos letras
   * («DA») o con las iniciales si el nombre tiene dos palabras («MJ»). Si
   * dos chocan, se alarga hasta la primera letra en la que se diferencian,
   * con cinco como mucho: MARIA/MARIO, ALEJ/ALEX, JUAN/JUANA/JUANM. Los
   * números solo salen, como último recurso, con nombres idénticos de verdad.
   */
  function etiquetasCortas(ids) {
    var info = ids.map(function (id) {
      var limpio = Util.normalizar(Modelo.nombre(g, id)).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ');
      var pal = limpio.split(/\s+/).filter(Boolean);
      if (!pal.length) pal = ['?'];
      // Lo que se alarga: la palabra, o la inicial y el apellido («MJOSE»)
      var tira = pal.length > 1 ? pal[0].charAt(0) + pal.slice(1).join('') : pal[0];
      var etq = pal.length > 1 ? pal[0].charAt(0) + pal[1].charAt(0) : pal[0].slice(0, 2);
      return { tira: tira, etq: etq };
    });

    function comun(a, b) {
      var n = 0;
      while (n < a.length && n < b.length && a.charAt(n) === b.charAt(n)) n++;
      return n;
    }
    function porEtiqueta() {
      var m = {};
      info.forEach(function (x, i) { (m[x.etq] = m[x.etq] || []).push(i); });
      return m;
    }

    for (var vuelta = 0; vuelta < 8; vuelta++) {
      var grupos = porEtiqueta();
      var cambio = false;
      Object.keys(grupos).forEach(function (k) {
        var quienes = grupos[k];
        if (quienes.length < 2) return;
        quienes.forEach(function (i) {
          var x = info[i];
          var hace = x.etq.length;   // nunca se acorta
          quienes.forEach(function (j) {
            if (j !== i && info[j].tira !== x.tira) hace = Math.max(hace, comun(x.tira, info[j].tira) + 1);
          });
          // Hasta cinco letras; si hace falta más, las cuatro primeras y la que cambia
          var nueva = hace <= 5 ? x.tira.slice(0, hace) : x.tira.slice(0, 4) + x.tira.charAt(hace - 1);
          if (nueva !== x.etq) { x.etq = nueva; cambio = true; }
        });
      });
      if (!cambio) break;
    }

    // Último recurso: nombres idénticos de verdad
    var quedan = porEtiqueta();
    Object.keys(quedan).forEach(function (k) {
      if (quedan[k].length < 2) return;
      quedan[k].forEach(function (i, n) { info[i].etq = info[i].etq.slice(0, 3) + (n + 1); });
    });

    var mapa = {};
    for (var k = 0; k < ids.length; k++) mapa[ids[k]] = info[k].etq;
    return mapa;
  }

  /** La clase de una cara: con más de 3 letras, la letra es más pequeña. */
  function claseCara(etiqueta) { return String(etiqueta).length > 3 ? ' cara--larga' : ''; }

  function quienesConsumen(a) {
    var asig = a.asignaciones || {};
    return e.participantes.filter(function (pid) { return asig[pid] > 0; });
  }

  /**
   * Al entrar a repartir: cada producto sin dueño pasa a ser de TODOS (y,
   * si lleva alcohol, de todos menos de quien no bebe).
   */
  function prepararReparto() {
    asegurarNoBeben();
    var arts = e.ticket.articulos;
    for (var i = 0; i < arts.length; i++) {
      if (!quienesConsumen(arts[i]).length) {
        arts[i].asignaciones = todosConUno();
        aplicarListaA(arts[i]);
      }
    }
  }

  function todosConUno() {
    var o = {};
    for (var i = 0; i < e.participantes.length; i++) o[e.participantes[i]] = 1;
    return o;
  }

  /**
   * Quita de los artículos a quien ya no está en el ticket, y no deja ninguno
   * huérfano: el que se queda sin nadie pasa a ser de todos (los que beben,
   * si lleva alcohol), y si se pide, se avisa. Lo que aún no tenía a nadie se
   * deja como está: prepararReparto() ya lo da a todos al entrar a repartir.
   * Devuelve los nombres de los huérfanos.
   */
  function sanearAsignaciones(avisar) {
    var arts = (e.ticket && e.ticket.articulos) || [];
    var huerfanos = [];
    for (var i = 0; i < arts.length; i++) {
      var limpio = {};
      var tenia = false, queda = false;
      var asig = arts[i].asignaciones || {};
      for (var k in asig) {
        if (!Object.prototype.hasOwnProperty.call(asig, k) || !(asig[k] > 0)) continue;
        tenia = true;
        if (e.participantes.indexOf(k) >= 0) { limpio[k] = asig[k]; queda = true; }
      }
      arts[i].asignaciones = limpio;
      if (tenia && !queda) {
        arts[i].asignaciones = todosConUno();
        aplicarListaA(arts[i]);
        huerfanos.push(arts[i].nombre);
      }
    }
    if (avisar && huerfanos.length) {
      setTimeout(function () {
        UI.brindis('Pasan a ser de todos: ' + Util.listaY(huerfanos.map(function (x) {
          return '«' + x + '»'; })), 'ok', 4000);
      }, 60);
    }
    return huerfanos;
  }

  function articulosConAlcohol() {
    return e.ticket.articulos.filter(function (a) { return Alcohol.lleva(a); });
  }

  // ---- Quién no bebe ---------------------------------------------------
  // La lista va en el ticket (ticket.noBeben), así que viaja en el borrador
  // y en el gasto guardado. Se APLICA cuando un producto pasa a llevar
  // alcohol y cuando alguien entra en el ticket. Si tocas a mano la cara de
  // alguien de la lista en un producto con alcohol, se respeta: es una
  // excepción y la lista no cambia.

  /** Para los gastos de antes, sin lista: quien no está en NINGÚN producto con alcohol. */
  function deducirNoBeben() {
    var alc = articulosConAlcohol().filter(function (a) { return quienesConsumen(a).length > 0; });
    if (!alc.length) return [];
    return e.participantes.filter(function (pid) {
      for (var i = 0; i < alc.length; i++) if ((alc[i].asignaciones || {})[pid] > 0) return false;
      return true;
    });
  }

  /** Que el ticket tenga su lista: si no la trae, se deduce UNA vez de las caras. */
  function asegurarNoBeben() {
    var t = e.ticket;
    if (!t) return;
    if (!Array.isArray(t.noBeben)) t.noBeben = deducirNoBeben();
    else t.noBeben = listaNoBeben();
  }

  /** La lista, solo con quien está en el ticket y en el orden del grupo. */
  function listaNoBeben() {
    var l = (e.ticket && Array.isArray(e.ticket.noBeben)) ? e.ticket.noBeben : [];
    return e.participantes.filter(function (pid) { return l.indexOf(pid) >= 0; });
  }

  /**
   * Saca de un producto con alcohol a los de la lista (o solo a `estos`).
   * Nunca lo deja sin nadie: si solo lo tomaban ellos, pasa a los demás del
   * ticket. Devuelve { quitados: [ids], pasaA: [ids] o null }.
   */
  function aplicarListaA(a, estos) {
    var res = { quitados: [], pasaA: null };
    var lista = estos || listaNoBeben();
    if (!lista.length || !Alcohol.lleva(a)) return res;
    var antes = quienesConsumen(a);
    if (!antes.length) return res;   // sin dueño: lo reparte prepararReparto()
    var asig = a.asignaciones;
    var quedan = antes.filter(function (pid) { return lista.indexOf(pid) < 0; });
    if (!quedan.length) {
      var todaLista = listaNoBeben();
      var otros = e.participantes.filter(function (pid) {
        return todaLista.indexOf(pid) < 0 && lista.indexOf(pid) < 0;
      });
      if (!otros.length) return res;   // si nadie bebe, alguien tiene que pagarlo
      otros.forEach(function (pid) { asig[pid] = 1; });
      res.pasaA = otros;
    }
    lista.forEach(function (pid) {
      if (asig[pid] > 0) { delete asig[pid]; res.quitados.push(pid); }
    });
    return res;
  }

  /** Un producto deja de llevar alcohol: vuelven a él los de la lista, con 1 unidad. */
  function devolverLista(a) {
    var vuelven = [];
    if (!quienesConsumen(a).length) return vuelven;
    listaNoBeben().forEach(function (pid) {
      if (!(a.asignaciones[pid] > 0)) { a.asignaciones[pid] = 1; vuelven.push(pid); }
    });
    return vuelven;
  }

  /** Pone o quita la marca 🍷. Solo se guarda si contradice lo que dice el nombre. */
  function fijarAlcohol(a, valor) {
    if (valor === Alcohol.detectar(a.nombre)) delete a.alcohol; else a.alcohol = valor;
  }

  // ---- Frases de la franja ---------------------------------------------

  function textoPagadores() {
    var p = e.pagadores;
    if (!p.length) return '¿Quién ha pagado? Toca para elegir';
    if (p.length === 1) {
      return esYo(p[0].participanteId) ? 'Has pagado tú' : 'Ha pagado ' + Modelo.nombre(g, p[0].participanteId);
    }
    var pids = p.map(function (x) { return x.participanteId; });
    var cuanto = {};
    p.forEach(function (x) { cuanto[x.participanteId] = x.centimos; });
    var orden = pids.filter(function (x) { return !esYo(x); }).concat(pids.filter(esYo));
    return verbo(pids, ['Has', 'Ha', 'Han', 'Habéis']) + ' pagado ' + listaCorta(orden.map(function (x) {
      return (esYo(x) ? 'tú' : Modelo.nombre(g, x)) + ' (' + din(cuanto[x]) + ')';
    }));
  }

  function textoNoBeben(lista) {
    if (!lista.length) return 'Todos beben';
    if (lista.length === 1 && esYo(lista[0])) return 'Tú no bebes';
    return (lista.some(esYo) ? 'No bebéis: ' : 'No beben: ') + listaCorta(nombresDe(lista));
  }

  function pasoRepartir() {
    var t = e.ticket;
    asegurarNoBeben();
    var cuenta = cuentaTicket();
    var v = cuenta.v;
    // Con redondeo se reparte lo que dice el ticket, que es lo que se guarda
    var rep = Calculo.repartirTicket(t, e.participantes, v.redondeo ? v.declarado : undefined);
    var etq = etiquetasCortas(e.participantes);
    var alc = articulosConAlcohol();
    var noBeben = listaNoBeben();
    var html = '<div class="contenido contenido--con-barra">';

    // ---- Franja: quién está y quién paga ----
    html += '<button class="tarjeta franja' + (e.pagadores.length ? '' : ' franja--pendiente') +
        '" data-cambiar-gente>' +
      '<div class="crecer"><div class="fila__titulo">👥 En este ticket: ' +
        e.participantes.length + (e.participantes.length < g.participantes.length
          ? ' de ' + g.participantes.length : '') + '</div>' +
      '<div class="fila__sub">' + Util.esc(textoPagadores()) + '</div></div>' +
      '<span class="btn btn--pequeno">' + (e.pagadores.length ? 'Cambiar' : 'Elegir') + '</span></button>';

    // ---- Atajo del alcohol ----
    if (alc.length) {
      html += '<button class="tarjeta franja franja--alcohol" data-no-beben>' +
        '<div class="crecer"><div class="fila__titulo">🍷 ' +
          Util.plural(alc.length, 'producto con alcohol', 'productos con alcohol') + '</div>' +
        '<div class="fila__sub">' + Util.esc(textoNoBeben(noBeben)) + '</div></div>' +
        '<span class="btn btn--pequeno btn--ticket">¿Quién no bebe?</span></button>';
    }

    html += '<p class="mini mt-2 mb-1">Todos pagan todo. <b>Toca una cara para quitar a esa ' +
      'persona de ese producto</b> (otro toque la vuelve a poner). Toca a alguien aquí abajo ' +
      'para ver todo lo suyo.</p>';

    // ---- Personas (con su total): se quedan a la vista al bajar ----
    html += '<div class="selector-persona">' + e.participantes.map(function (pid) {
      return '<button class="persona-ficha" data-persona="' + pid + '">' +
        '<span class="cara cara--fija' + claseCara(etq[pid]) + '" style="--c:' + colorDe(pid) + '">' +
          Util.esc(etq[pid]) + '</span>' +
        '<span class="n">' + Util.esc(Modelo.nombreCorto(g, pid)) + '</span>' +
        '<span class="t">' + din(rep.porPersona[pid] || 0) + '</span>' +
        '</button>';
    }).join('') + '</div>';

    // ---- Productos ----
    html += t.articulos.map(function (a, i) {
      var quienes = quienesConsumen(a);
      var unidades = Util.suma(quienes, function (pid) { return a.asignaciones[pid]; });
      var iguales = quienes.every(function (pid) { return a.asignaciones[pid] === a.asignaciones[quienes[0]]; });
      var cadaUno = quienes.length ? Math.round(a.totalCentimos / unidades) : 0;

      var meta = quienes.length === e.participantes.length
        ? 'Todos'
        : quienes.length + ' de ' + e.participantes.length;
      if (quienes.length) {
        meta += ' · ' + (iguales
          ? din(cadaUno * (a.asignaciones[quienes[0]] || 1)) + ' cada uno'
          : 'por unidades');
      }

      return '<div class="producto">' +
        '<div class="producto__cab">' +
          '<button class="producto__alc" data-alcohol="' + i + '" aria-pressed="' + Alcohol.lleva(a) +
            '" title="Lleva alcohol" aria-label="Marcar si lleva alcohol">🍷</button>' +
          '<div class="crecer">' +
            '<div class="articulo__nombre">' +
              (a.cantidad && a.cantidad !== 1
                ? '<span class="articulo__cant">×' + formatearCantidad(a.cantidad) + '</span> ' : '') +
              Util.esc(a.nombre) + '</div>' +
            '<div class="articulo__meta">' + meta + '</div>' +
          '</div>' +
          '<div class="articulo__precio">' + din(a.totalCentimos) + '</div>' +
          '<button class="btn btn--icono" data-detalle="' + i + '" aria-label="Más opciones">⋯</button>' +
        '</div>' +
        '<div class="caras">' + e.participantes.map(function (pid) {
          var dentro = (a.asignaciones || {})[pid] > 0;
          var u = (a.asignaciones || {})[pid] || 0;
          return '<button class="cara' + claseCara(etq[pid]) + '" data-cara="' + i + ':' + pid +
            '" aria-pressed="' + dentro + '" style="--c:' + colorDe(pid) + '" title="' +
            Util.esc(Modelo.nombre(g, pid)) + '" aria-label="' + Util.esc(Modelo.nombre(g, pid)) + '">' +
            Util.esc(etq[pid]) + (dentro && u > 1 ? '<sup>' + u + '</sup>' : '') + '</button>';
        }).join('') + '</div>' +
      '</div>';
    }).join('');

    // ---- Cargos ----
    if (t.cargos.length) {
      html += '<div class="seccion-titulo">En proporción a lo que consume cada uno</div>' +
        '<div class="tarjeta"><div class="lista">' +
        t.cargos.map(function (c) {
          return '<div class="fila"><div class="fila__medio">' +
            '<div class="fila__titulo">' + Util.esc(c.etiqueta) + '</div>' +
            '<div class="fila__sub">' + etiquetaTipoCargo(c.tipo) + '</div></div>' +
            '<div class="fila__fin"><div class="importe">' + din(c.centimos) + '</div></div></div>';
        }).join('') + '</div></div>';
    }

    // ---- Resumen ----
    html += '<div class="seccion-titulo">Le toca a cada uno</div>' +
      '<div class="tarjeta"><div class="lista">' +
      e.participantes.map(function (pid) {
        return '<button class="fila" data-persona="' + pid + '">' +
          '<span class="cara cara--fija' + claseCara(etq[pid]) + '" style="--c:' + colorDe(pid) + '">' +
            Util.esc(etq[pid]) + '</span>' +
          '<div class="fila__medio"><div class="fila__titulo">' +
            Util.esc(Modelo.nombreCorto(g, pid)) + '</div>' +
          '<div class="fila__sub">' + din(rep.base[pid] || 0) + ' en productos' +
          (rep.cargos[pid] ? ' · ' + (rep.cargos[pid] > 0 ? '+' : '') +
            din(rep.cargos[pid]) + (v.redondeo && !t.cargos.length ? ' de redondeo' : ' de propina, IVA o descuento') : '') +
          '</div></div>' +
          '<div class="fila__fin"><div class="importe">' + din(rep.porPersona[pid] || 0) + '</div></div></button>';
      }).join('') + '</div></div>';

    // ---- Pie: solo «cuadra» si de verdad cuadra ----
    if (!v.cuadra) {
      html += '<div class="mt-2">' + UI.aviso('El ticket dice <b>' + din(v.declarado) + '</b> y aquí suma <b>' +
        din(v.calculado) + '</b>. ' + (v.redondeo
          ? 'Es el redondeo del ticket: se guarda lo que dice el ticket y la diferencia se reparte ' +
            'en proporción a lo que consume cada uno.'
          : 'Si guardas así, se guarda la suma de las líneas. Si falta o sobra alguna, corrígela con ✏️.'),
        'atencion') + '</div>';
    } else {
      html += '<p class="mini centro mt-2">Suma: ' + din(rep.total) + ' · cuadra al céntimo ✓</p>';
    }
    var conv = textoConversion(cuenta.total);
    if (conv) html += '<p class="mini centro">' + conv + '</p>';

    html += '</div>' +
      '<div class="barra-accion">' +
        '<button class="btn btn--primario btn--bloque btn--grande" data-guardar' +
          (e.guardando ? ' disabled' : '') + '>' +
        (e.guardando ? 'Guardando…' : 'Guardar · ' + din(cuenta.total)) + '</button>' +
      '</div>';

    return html;
  }

  // ---- Eventos (se conectan UNA sola vez por pantalla) ------------------

  function conectar() {
    cont.addEventListener('change', function (ev) {
      var inp = ev.target.closest('[data-foto]');
      if (inp && inp.files && inp.files[0]) cargarFoto(inp.files[0]);
    });

    cont.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && ev.target.id === 'rv-total') { ev.preventDefault(); ponerTotal(); }
    });

    cont.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t.closest('[disabled]')) return;

      if (t.closest('[data-salir]')) return salir();
      if (t.closest('[data-rehacer]')) return rehacer();
      if (t.closest('[data-retomar]')) {
        var d = leerBorrador(e.clave);
        if (d) { retomarBorrador(d, e.base); dibujar(); }
        else dibujar();   // ya no valía: se quita la tarjeta
        return;
      }
      if (t.closest('[data-descartar-borrador]')) { borrarBorrador(); dibujar(); return; }

      if (t.closest('[data-manual]')) return empezarManual();
      if (t.closest('[data-ir-pegar]')) { e.paso = 'pegar'; dibujar(); enfocar('#pg-texto'); return; }
      if (t.closest('[data-volver-capturar]')) {
        var pg = cont.querySelector('#pg-texto');
        if (pg) e.textoPegado = pg.value;   // si vuelves, lo pegado sigue ahí
        e.paso = 'capturar';
        dibujar();
        return;
      }
      if (t.closest('[data-leer-texto]')) return leerTexto();
      if (t.closest('[data-volver-texto]')) { e.paso = 'pegar'; dibujar(); enfocar('#pg-texto'); return; }

      var gir = t.closest('[data-girar]');
      if (gir) {
        e.giro = (e.giro + parseInt(gir.getAttribute('data-girar'), 10) + 360) % 360;
        e.recorte = { x: 0, y: 0, w: 1, h: 1 };
        dibujar();
        return;
      }
      if (t.closest('[data-recorte-todo]')) { e.recorte = { x: 0, y: 0, w: 1, h: 1 }; dibujar(); return; }
      if (t.closest('[data-leer]')) return leer();

      if (t.closest('[data-poner-total]')) return ponerTotal();
      if (t.closest('[data-total-suma]')) return totalPorSuma();
      if (t.closest('[data-cuadrar]')) return cuadrarDiferencia();
      if (t.closest('[data-otro-total]') || t.closest('[data-corregir-total]')) return corregirTotal();
      if (t.closest('[data-add-art]')) return editarArticulo(-1);
      var ea = t.closest('[data-editar-art]');
      if (ea) return editarArticulo(parseInt(ea.getAttribute('data-editar-art'), 10));

      var ac = t.closest('[data-add-cargo]');
      if (ac) return editarCargo(-1, ac.getAttribute('data-add-cargo'));
      var ec = t.closest('[data-editar-cargo]');
      if (ec) return editarCargo(parseInt(ec.getAttribute('data-editar-cargo'), 10));

      if (t.closest('[data-ir-repartir]')) return irARepartir();
      if (t.closest('[data-volver-revisar]')) { e.paso = 'revisar'; dibujar(); return; }

      // --- reparto ---
      var cara = t.closest('[data-cara]');
      if (cara) return alternarCara(cara.getAttribute('data-cara'));

      var alcB = t.closest('[data-alcohol]');
      if (alcB) return alternarAlcohol(parseInt(alcB.getAttribute('data-alcohol'), 10));

      var det = t.closest('[data-detalle]');
      if (det) return hojaProducto(parseInt(det.getAttribute('data-detalle'), 10));

      var per = t.closest('[data-persona]');
      if (per) return hojaPersona(per.getAttribute('data-persona'));

      if (t.closest('[data-no-beben]')) return hojaNoBeben();
      if (t.closest('[data-cambiar-gente]')) return hojaGente();
      if (t.closest('[data-guardar]')) return guardar();
    });
  }

  function enfocar(sel) {
    setTimeout(function () { var x = cont.querySelector(sel); if (x) x.focus(); }, 60);
  }

  // ---- Acciones generales ----------------------------------------------

  /**
   * Si has cambiado algo, el borrador ya está guardado y al volver se sigue
   * con él. Se vuelve a donde estabas: al formulario del gasto (que guarda
   * lo que habías escrito) o al grupo, sin dejar el escáner detrás: con
   * Atrás si se vino del formulario o del grupo (el escáner queda «delante»
   * y Atrás ya no lo abre) y, si no se sabe de dónde se vino (al recargar),
   * cambiando la entrada del escáner por la del grupo.
   */
  function salir() {
    if (vuelveAlFormulario || vuelveAlGrupo) App.atras();
    else App.ir('#/g/' + g.id, true);
  }

  function rehacer() {
    UI.confirmar('Se descarta este ticket y se empieza de cero.', {
      titulo: 'Volver a empezar', aceptar: 'Empezar de cero'
    }).then(function (si) {
      if (!si) return;
      borrarBorrador();
      e = inicial(e.base);
      dibujar();
    });
  }

  function cargarFoto(archivo) {
    var mia = sesion;
    e.archivo = archivo;
    e.error = null;
    Ocr.cargarImagen(archivo).then(function (img) {
      if (mia !== sesion) return;
      e.img = img;
      e.giro = 0;
      e.recorte = { x: 0, y: 0, w: 1, h: 1 };
      e.paso = 'recortar';
      dibujar();
    }).catch(function (err) {
      if (mia !== sesion) return;
      UI.brindis(err.message, 'error');
    });
  }

  function ticketDesdeParser(r) {
    var t = Modelo.crearTicket(r);
    t.articulos = r.articulos.map(function (a) { return Modelo.crearArticulo(a); });
    t.cargos = r.cargos || [];
    t.totalDetectadoCentimos = r.totalDetectadoCentimos;
    t.comercio = r.comercio;
    t.fechaDetectada = r.fecha;
    return t;
  }

  function leer() {
    var mia = sesion;   // si sales mientras lee, el resultado ya no es de nadie
    e.paso = 'analizando';
    e.progreso = 0;
    e.progresoTexto = 'Preparando la imagen…';
    dibujar();

    var opciones = {
      recorte: e.recorte,
      giro: e.giro,
      anchoObjetivo: 1600,
      alPrevia: function (canvas) {
        if (mia !== sesion) return;
        try { e.previaDataURL = canvas.toDataURL('image/jpeg', 0.7); e.previaNueva = true; } catch (x) {}
        var img = cont.querySelector('.vista-ticket img');
        if (img && e.previaDataURL) img.src = e.previaDataURL;
        else if (e.paso === 'analizando') dibujar();
      },
      alProgreso: function (frac, texto) {
        if (mia !== sesion) return;
        e.progreso = frac;
        e.progresoTexto = texto;
        var barra = cont.querySelector('.progreso__barra');
        var p = cont.querySelector('[data-progreso-texto]');
        if (barra) barra.style.width = Math.round(frac * 100) + '%';
        if (p) p.textContent = texto;
      }
    };

    Ocr.leerTicket(e.archivo, opciones).then(function (r) {
      if (mia !== sesion) return;
      e.ticket = ticketDesdeParser(r.ticket);
      e.origen = 'foto';
      e.paso = 'revisar';
      trasCambio();
      if (!r.ticket.articulos.length) {
        UI.brindis('No se ha leído ninguna línea. Prueba a pegar el texto del ticket.', 'error', 4200);
      } else {
        UI.brindis(Util.plural(r.ticket.articulos.length, 'producto') + ' leído' +
          (r.ticket.articulos.length === 1 ? '' : 's'), 'ticket');
      }
    }).catch(function (err) {
      if (mia !== sesion) return;
      console.error(err);
      e.error = err.message;
      e.ticket = Modelo.crearTicket({});
      e.origen = 'foto';
      e.paso = 'revisar';
      dibujar();
    });
  }

  function leerTexto() {
    var campo = cont.querySelector('#pg-texto');
    var texto = campo ? campo.value : '';
    if (!texto.trim()) { UI.brindis('Pega antes el texto del ticket', 'error'); return; }
    e.textoPegado = texto;   // para «Volver al texto» si no da líneas
    var r = Parser.analizar(texto);
    e.ticket = ticketDesdeParser(r);
    e.origen = 'texto';
    e.paso = 'revisar';
    trasCambio();
    UI.brindis(r.articulos.length
      ? Util.plural(r.articulos.length, 'producto') + ' encontrado' + (r.articulos.length === 1 ? '' : 's')
      : 'No se ha encontrado ninguna línea con precio', r.articulos.length ? 'ticket' : 'error');
  }

  function empezarManual() {
    e.ticket = Modelo.crearTicket({});
    e.origen = 'manual';
    e.paso = 'revisar';
    dibujar();
    enSesion(120, function () { editarArticulo(-1); });
  }

  function ponerTotal() {
    var inp = cont.querySelector('#rv-total');
    var v = inp ? Util.aCentimos(inp.value) : 0;
    if (!v || v < 0) { UI.brindis('Escribe el total que pone en el ticket', 'error'); return; }
    e.ticket.totalDetectadoCentimos = v;
    e.ticket.totalPorSuma = false;
    e.pedirTotal = false;
    e.totalAnterior = null;
    trasCambio();
  }

  function totalPorSuma() {
    e.ticket.totalDetectadoCentimos = Calculo.totalTicket(e.ticket);
    e.ticket.totalPorSuma = true;   // queda constancia de que no se pudo comprobar
    e.pedirTotal = false;
    e.totalAnterior = null;
    trasCambio();
    UI.brindis('De acuerdo: se usa la suma de las líneas', 'ok');
  }

  /** «El total es otro» (o tocar el recuadro del total): se vuelve a pedir. */
  function corregirTotal() {
    var t = e.ticket;
    if (!t) return;
    e.totalAnterior = hayTotalImpreso() ? t.totalDetectadoCentimos : null;
    t.totalDetectadoCentimos = null;
    t.totalPorSuma = false;
    e.pedirTotal = true;
    trasCambio();
    irAlCampoTotal();
  }

  /** Baja hasta el campo del total y le pone el foco. */
  function irAlCampoTotal() {
    var campo = cont.querySelector('#rv-total');
    if (!campo) return;
    try { campo.scrollIntoView({ block: 'center' }); } catch (x) { campo.scrollIntoView(); }
    campo.focus();
    try { campo.select(); } catch (x) {}
  }

  function cuadrarDiferencia() {
    var v = Calculo.validarTicket(e.ticket);
    if (!v.diferencia) return;
    e.ticket.articulos.push(Modelo.crearArticulo({
      nombre: 'Diferencia del ticket',
      cantidad: 1,
      totalCentimos: v.diferencia,
      dudoso: true
    }));
    trasCambio();
    UI.brindis('Añadida como línea. Repásala y ponle nombre si sabes qué es.', 'ok', 3600);
  }

  function irARepartir() {
    if (!e.ticket.articulos.length) { UI.brindis('Añade al menos un producto', 'error'); return; }
    if (faltaTotal()) {
      // Con 30 líneas el campo queda muy arriba: se baja hasta él y se explica
      irAlCampoTotal();
      UI.brindis('Falta el total del ticket: escribe lo que pone en el TOTAL, o toca «El ticket no ' +
        'tiene total» si no lo trae.', 'error', 4200);
      return;
    }
    prepararReparto();
    e.paso = 'repartir';
    window.scrollTo(0, 0);
    dibujar();
  }

  // ---- Editar líneas ---------------------------------------------------

  function editarArticulo(indice) {
    var nuevo = indice < 0;
    var a = nuevo
      ? Modelo.crearArticulo({ nombre: '', cantidad: 1, totalCentimos: 0 })
      : e.ticket.articulos[indice];
    var alcoholActual = Alcohol.lleva(a);

    UI.hoja({
      titulo: nuevo ? 'Nuevo producto' : 'Editar producto',
      cuerpo:
        (a.lineaOriginal ? '<div class="mini mb-2">El lector leyó: <code>' +
          Util.esc(a.lineaOriginal) + '</code></div>' : '') +
        '<div class="campo"><label for="ea-nombre">Qué es</label>' +
        '<input type="text" id="ea-nombre" value="' + Util.esc(a.nombre) +
        '" placeholder="Cerveza, pan, menú…" maxlength="60"></div>' +
        '<div class="fila-campos">' +
          '<div class="campo"><label for="ea-cant">Cantidad</label>' +
          '<input type="text" inputmode="decimal" id="ea-cant" value="' +
            formatearCantidad(a.cantidad || 1) + '"></div>' +
          '<div class="campo"><label for="ea-total">Importe total</label>' +
          '<input type="text" inputmode="decimal" id="ea-total" value="' +
            (a.totalCentimos ? Util.dineroPlano(a.totalCentimos) : '') + '" placeholder="0,00"></div>' +
        '</div>' +
        '<div class="pista">El importe es el de la línea entera, no el de una unidad.</div>' +
        '<div class="interruptor mt-1"><div class="interruptor__texto">' +
          '<div class="t">🍷 Lleva alcohol</div>' +
          '<div class="d">Para sacarlo de un toque a quien no bebe</div></div>' +
          '<button type="button" class="palanca" id="ea-alcohol" aria-pressed="' + alcoholActual +
          '" aria-label="Lleva alcohol"></button></div>',
      acciones: (nuevo
        ? [{ texto: 'Cancelar', alPulsar: function (h) { h.cerrar(); } }]
        : [{ texto: 'Borrar', alPulsar: function (h) {
              e.ticket.articulos.splice(indice, 1);
              h.cerrar();
              trasCambio();
            } }]
      ).concat([{
        texto: nuevo ? 'Añadir' : 'Guardar', clase: 'btn--primario',
        alPulsar: function (h, el) {
          var nombre = el.querySelector('#ea-nombre').value.trim();
          var cant = parseFloat(String(el.querySelector('#ea-cant').value).replace(',', '.')) || 1;
          var total = Util.aCentimos(el.querySelector('#ea-total').value);
          if (!nombre) { UI.brindis('Ponle un nombre', 'error'); return; }
          if (!total) { UI.brindis('Pon un importe', 'error'); return; }
          var marcaAlcohol = el.querySelector('#ea-alcohol').getAttribute('aria-pressed') === 'true';

          var actualizado = Modelo.crearArticulo({
            id: a.id,
            nombre: nombre,
            cantidad: cant,
            totalCentimos: total,
            asignaciones: nuevo && e.paso === 'repartir' ? todosConUno() : Util.clonar(a.asignaciones || {}),
            lineaOriginal: a.lineaOriginal
          });
          actualizado.dudoso = false;
          // Solo se guarda la marca si contradice lo que detecta el nombre
          fijarAlcohol(actualizado, marcaAlcohol);

          // Si pasa a llevar alcohol (por el nombre o por la palanca), fuera
          // quien no bebe; si deja de llevarlo, vuelven a él
          var aviso = '';
          var ahora = Alcohol.lleva(actualizado);
          if (ahora && (nuevo || !alcoholActual)) {
            var r = aplicarListaA(actualizado);
            if (r.quitados.length) {
              aviso = '🍷 «' + nombre + '» lleva alcohol. Fuera: ' + listaCorta(nombresDe(r.quitados));
            }
            if (r.pasaA) aviso += (aviso ? '. ' : '') + frasePasan([{ nombre: nombre, a: r.pasaA }]);
          } else if (!ahora && !nuevo && alcoholActual) {
            var vuelven = devolverLista(actualizado);
            if (vuelven.length) aviso = 'Ya no cuenta como alcohol. ' + fraseVuelven(vuelven);
          }

          if (nuevo) e.ticket.articulos.push(actualizado);
          else e.ticket.articulos[indice] = actualizado;
          h.cerrar();
          trasCambio();
          if (aviso) {
            setTimeout(function () { UI.brindis(aviso, 'ok', 4200); }, 50);
          } else if (nuevo && e.origen === 'manual') {
            setTimeout(function () {
              UI.brindis('Añadido. Sigue con el siguiente o pulsa «Repartir».', 'ok');
            }, 50);
          }
        }
      }]),
      alAbrir: function (el) {
        var pal = el.querySelector('#ea-alcohol');
        var nom = el.querySelector('#ea-nombre');
        var tocada = false;
        pal.addEventListener('click', function () {
          tocada = true;
          pal.setAttribute('aria-pressed', pal.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
        });
        // Mientras no la toque a mano, la palanca sigue lo que dice el nombre
        nom.addEventListener('input', function () {
          if (!tocada) pal.setAttribute('aria-pressed', String(Alcohol.detectar(nom.value)));
        });
        setTimeout(function () {
          var f = el.querySelector(nuevo ? '#ea-nombre' : '#ea-total');
          f.focus();
          f.select();
        }, 70);
      }
    });
  }

  function editarCargo(indice, tipoNuevo) {
    var nuevo = indice < 0;
    var etiquetasPorTipo = { propina: 'Propina', iva: 'IVA', descuento: 'Descuento',
                             servicio: 'Servicio', otro: 'Otro' };
    var c = nuevo
      ? { tipo: tipoNuevo, etiqueta: etiquetasPorTipo[tipoNuevo] || 'Cargo', centimos: 0 }
      : e.ticket.cargos[indice];
    var esDescuento = c.tipo === 'descuento';

    UI.hoja({
      titulo: nuevo ? 'Añadir ' + (etiquetasPorTipo[c.tipo] || 'cargo').toLowerCase() : 'Editar',
      cuerpo:
        '<div class="campo"><label for="ec-etiqueta">Concepto</label>' +
        '<input type="text" id="ec-etiqueta" value="' + Util.esc(c.etiqueta) + '" maxlength="40"></div>' +
        '<div class="campo"><label for="ec-importe">Importe' +
          (esDescuento ? ' del descuento' : '') + '</label>' +
        '<input type="text" inputmode="decimal" id="ec-importe" value="' +
          (c.centimos ? Util.dineroPlano(Math.abs(c.centimos)) : '') + '" placeholder="0,00"></div>' +
        (c.tipo === 'iva'
          ? UI.aviso('Añade el IVA <b>solo si en el ticket se suma aparte</b>, como en muchos ' +
            'restaurantes. En los supermercados españoles el IVA ya va dentro de cada precio ' +
            'y añadirlo lo cobraría dos veces.', 'atencion')
          : '') +
        '<div class="pista">Se reparte en proporción a lo que ha consumido cada uno.</div>',
      acciones: (nuevo
        ? [{ texto: 'Cancelar', alPulsar: function (h) { h.cerrar(); } }]
        : [{ texto: 'Quitar', alPulsar: function (h) {
              e.ticket.cargos.splice(indice, 1);
              h.cerrar();
              trasCambio();
            } }]
      ).concat([{
        texto: nuevo ? 'Añadir' : 'Guardar', clase: 'btn--primario',
        alPulsar: function (h, el) {
          var imp = Util.aCentimos(el.querySelector('#ec-importe').value);
          if (!imp) { UI.brindis('Pon un importe', 'error'); return; }
          var actualizado = {
            tipo: c.tipo,
            etiqueta: el.querySelector('#ec-etiqueta').value.trim() || (etiquetasPorTipo[c.tipo] || 'Cargo'),
            centimos: esDescuento ? -Math.abs(imp) : Math.abs(imp)
          };
          if (nuevo) e.ticket.cargos.push(actualizado);
          else e.ticket.cargos[indice] = actualizado;
          h.cerrar();
          trasCambio();
        }
      }]),
      alAbrir: function (el) {
        setTimeout(function () { el.querySelector('#ec-importe').focus(); }, 70);
      }
    });
  }

  // ---- Reparto: cara a cara ----------------------------------------------

  function alternarCara(valor) {
    var partes = String(valor).split(':');
    var i = parseInt(partes[0], 10);
    var pid = partes.slice(1).join(':');
    var a = e.ticket.articulos[i];
    if (!a) return;
    a.asignaciones = a.asignaciones || {};

    if (a.asignaciones[pid] > 0) {
      if (quienesConsumen(a).length <= 1) {
        UI.brindis('Alguien tiene que pagar «' + a.nombre + '»', 'error');
        return;
      }
      delete a.asignaciones[pid];
    } else {
      a.asignaciones[pid] = 1;
    }
    trasCambio();
  }

  /**
   * El 🍷 de un producto. Si eso saca a alguien (pasa a llevar alcohol) o lo
   * devuelve (deja de llevarlo), se dice a quién y se puede deshacer: un
   * toque sin querer junto al nombre no le quita nada a nadie a escondidas.
   */
  function alternarAlcohol(i) {
    var a = e.ticket.articulos[i];
    if (!a) return;
    var antes = { alcohol: a.alcohol, asignaciones: Util.clonar(a.asignaciones || {}) };
    var nuevo = !Alcohol.lleva(a);
    fijarAlcohol(a, nuevo);

    var texto, cambia = false;
    if (nuevo) {
      var r = aplicarListaA(a);
      cambia = r.quitados.length > 0;
      texto = '🍷 Marcado con alcohol' + (cambia ? '. Fuera: ' + listaCorta(nombresDe(r.quitados)) : '') +
        (r.pasaA ? '. ' + frasePasan([{ nombre: a.nombre, a: r.pasaA }]) : '');
    } else {
      var vuelven = devolverLista(a);
      cambia = vuelven.length > 0;
      texto = 'Ya no cuenta como alcohol' + (cambia ? '. ' + fraseVuelven(vuelven) : '');
    }
    trasCambio();

    if (!cambia) { UI.brindis(texto, 'ok'); return; }
    var mia = sesion;
    UI.brindis(texto, 'ok', 6000, {
      texto: 'Deshacer',
      alPulsar: function () {
        // Solo si sigues en el mismo ticket y el producto sigue ahí (tras
        // «Empezar de cero» ya no hay ticket)
        if (mia !== sesion || !e.ticket || e.ticket.articulos.indexOf(a) < 0) return;
        if (antes.alcohol === undefined) delete a.alcohol; else a.alcohol = antes.alcohol;
        a.asignaciones = antes.asignaciones;
        trasCambio();
      }
    });
  }

  // ---- Hoja: ¿Quién no bebe? ----------------------------------------------

  function hojaNoBeben() {
    var alc = articulosConAlcohol();
    var marcados = listaNoBeben().slice();
    var etq = etiquetasCortas(e.participantes);

    function cuerpo() {
      return '<p class="mini">Quien marques aquí deja de pagar estos productos:</p>' +
        '<div class="chips mb-2">' + alc.map(function (a) {
          return '<span class="chip">🍷 ' + Util.esc(a.nombre) + '</span>';
        }).join('') + '</div>' +
        '<div class="lista">' + e.participantes.map(function (pid) {
          var no = marcados.indexOf(pid) >= 0;
          return '<button type="button" class="fila" data-nb="' + pid + '">' +
            '<span class="cara cara--fija' + claseCara(etq[pid]) + '" style="--c:' + colorDe(pid) + '">' +
              Util.esc(etq[pid]) + '</span>' +
            '<div class="fila__medio"><div class="fila__titulo">' +
              Util.esc(Modelo.nombreCorto(g, pid)) + '</div>' +
            '<div class="fila__sub">' + (esYo(pid) ? (no ? 'No bebes' : 'Bebes') : (no ? 'No bebe' : 'Bebe')) +
            '</div></div>' +
            '<span class="palanca" aria-pressed="' + no + '"></span>' +
            '</button>';
        }).join('') + '</div>' +
        '<p class="mini mt-2">¿Falta alguna bebida o sobra algo? Toca el 🍷 de cada producto ' +
        'para marcarlo o desmarcarlo. Lo que añadas después con alcohol tampoco se lo cobrará.</p>';
    }

    UI.hoja({
      titulo: '¿Quién no bebe?',
      cuerpo: cuerpo(),
      acciones: [
        { texto: 'Cancelar', alPulsar: function (h) { h.cerrar(); } },
        { texto: 'Aplicar', clase: 'btn--primario', alPulsar: function (h) {
            if (marcados.length >= e.participantes.length) {
              UI.brindis('Si nadie bebe, ¿quién paga el alcohol? Desmarca a alguien.', 'error', 3400);
              return;
            }
            aplicarNoBeben(marcados);
            h.cerrar();
          } }
      ],
      alAbrir: function (el) {
        el.addEventListener('click', function (ev) {
          var b = ev.target.closest('[data-nb]');
          if (!b) return;
          var pid = b.getAttribute('data-nb');
          var k = marcados.indexOf(pid);
          if (k >= 0) marcados.splice(k, 1); else marcados.push(pid);
          el.querySelector('.hoja__cuerpo').innerHTML = cuerpo();
        });
      }
    });
  }

  /**
   * Fija la lista de quién no bebe y la aplica a TODOS los productos con
   * alcohol. Solo se toca a quien cambia de estado: si alguien ya estaba
   * fuera del cava por otro motivo, «bebe» no le vuelve a meter en el cava.
   * Si un producto lo tomaba solo quien deja de beber, pasa a los demás, y
   * se dice a quién.
   */
  function aplicarNoBeben(marcados) {
    var antes = listaNoBeben();
    var alc = articulosConAlcohol();
    var dejanDeBeber = e.participantes.filter(function (p) { return marcados.indexOf(p) >= 0 && antes.indexOf(p) < 0; });
    var vuelvenABeber = antes.filter(function (p) { return marcados.indexOf(p) < 0; });

    e.ticket.noBeben = e.participantes.filter(function (p) { return marcados.indexOf(p) >= 0; });
    var pasan = [];
    alc.forEach(function (a) {
      a.asignaciones = a.asignaciones || {};
      vuelvenABeber.forEach(function (pid) { a.asignaciones[pid] = a.asignaciones[pid] || 1; });
      var r = aplicarListaA(a, dejanDeBeber);
      if (r.pasaA) pasan.push({ nombre: a.nombre, a: r.pasaA });
      // Nunca un producto sin nadie que lo pague
      if (!quienesConsumen(a).length) a.asignaciones = todosConUno();
    });

    trasCambio();
    var partes = [];
    if (dejanDeBeber.length) partes.push(fraseYaNoPagan(dejanDeBeber));
    if (pasan.length) partes.push(frasePasan(pasan));
    if (!partes.length && vuelvenABeber.length) partes.push('Hecho');
    if (partes.length) UI.brindis(partes.join('. '), 'ok', pasan.length ? 5000 : 3200);
  }

  // ---- Hoja: todo lo de una persona -----------------------------------------

  function hojaPersona(pid) {
    var arts = e.ticket.articulos;
    var sel = arts.map(function (a) { return (a.asignaciones || {})[pid] > 0; });
    var hayAlcohol = articulosConAlcohol().length > 0;
    var yo = esYo(pid);
    var enLista = listaNoBeben().indexOf(pid) >= 0;
    var noBebe = enLista;

    function cuerpo() {
      var n = sel.filter(Boolean).length;
      return '<p class="mini">Marcado = ' + (yo ? 'lo consumes' : 'lo consume') + '. ' + n + ' de ' +
          arts.length + ' productos.</p>' +
        '<div class="fila-flex mb-2" style="flex-wrap:wrap">' +
          (hayAlcohol ? '<button type="button" class="btn btn--pequeno btn--ticket" data-p-noalc aria-pressed="' +
            noBebe + '">🍷 ' + (noBebe ? '✓ ' : '') + (yo ? 'No bebo alcohol' : 'No bebe alcohol') + '</button>' : '') +
          '<button type="button" class="btn btn--pequeno" data-p-todo>Todo</button>' +
          '<button type="button" class="btn btn--pequeno" data-p-nada>Nada</button>' +
        '</div>' +
        '<div class="lista">' + arts.map(function (a, i) {
          return '<button type="button" class="fila" data-p-art="' + i + '">' +
            '<span class="chip" aria-pressed="' + sel[i] + '" style="padding:0;width:28px;height:28px;' +
              'justify-content:center;flex-shrink:0">' + (sel[i] ? '✓' : '') + '</span>' +
            '<div class="fila__medio"><div class="fila__titulo" style="white-space:normal">' +
              (Alcohol.lleva(a) ? '🍷 ' : '') + Util.esc(a.nombre) + '</div>' +
            '<div class="fila__sub">' + din(a.totalCentimos) + '</div></div>' +
            '</button>';
        }).join('') + '</div>';
    }

    UI.hoja({
      titulo: yo ? 'Lo que consumes tú' : 'Lo que consume ' + Modelo.nombre(g, pid),
      cuerpo: cuerpo(),
      acciones: [
        { texto: 'Cancelar', alPulsar: function (h) { h.cerrar(); } },
        { texto: 'Aplicar', clase: 'btn--primario', alPulsar: function (h) {
            var huerfanos = [];
            arts.forEach(function (a, i) {
              a.asignaciones = a.asignaciones || {};
              if (sel[i]) { a.asignaciones[pid] = a.asignaciones[pid] || 1; return; }
              if (!(a.asignaciones[pid] > 0)) return;
              if (quienesConsumen(a).length <= 1) { huerfanos.push(a.nombre); return; }
              delete a.asignaciones[pid];
            });
            // «No bebe alcohol» también la apunta en la lista (y la quita al revés)
            if (noBebe !== enLista) {
              var l = listaNoBeben().filter(function (x) { return x !== pid; });
              if (noBebe) l.push(pid);
              e.ticket.noBeben = e.participantes.filter(function (x) { return l.indexOf(x) >= 0; });
            }
            h.cerrar();
            trasCambio();
            if (huerfanos.length) {
              UI.brindis((yo ? 'Te quedas' : Modelo.nombre(g, pid) + ' se queda') +
                ' con lo que nadie más toma: ' +
                Util.listaY(huerfanos.map(function (x) { return '«' + x + '»'; })), 'error', 4200);
            }
          } }
      ],
      alAbrir: function (el) {
        el.addEventListener('click', function (ev) {
          var b = ev.target.closest('[data-p-art]');
          if (b) { var i = parseInt(b.getAttribute('data-p-art'), 10); sel[i] = !sel[i]; }
          else if (ev.target.closest('[data-p-todo]')) sel = arts.map(function () { return true; });
          else if (ev.target.closest('[data-p-nada]')) sel = arts.map(function () { return false; });
          else if (ev.target.closest('[data-p-noalc]')) {
            noBebe = !noBebe;
            sel = sel.map(function (v, i) { return Alcohol.lleva(arts[i]) ? !noBebe : v; });
          } else return;
          el.querySelector('.hoja__cuerpo').innerHTML = cuerpo();
        });
      }
    });
  }

  // ---- Hoja: un producto (unidades) --------------------------------------

  function hojaProducto(indice) {
    var a = e.ticket.articulos[indice];
    if (!a) return;
    var asig = Util.clonar(a.asignaciones || {});
    var etq = etiquetasCortas(e.participantes);

    function cuerpo() {
      var unidades = 0;
      for (var k in asig) if (asig[k] > 0) unidades += asig[k];
      return '<div class="mb-2"><div class="fila__titulo">' + Util.esc(a.nombre) + '</div>' +
          '<div class="fila__sub">' + din(a.totalCentimos) +
          (a.cantidad && a.cantidad !== 1 ? ' · ' + formatearCantidad(a.cantidad) + ' unidades' : '') +
          '</div></div>' +
        '<p class="mini">Con + y − se reparte desigual: 3 cervezas, 2 para una persona y 1 para otra.</p>' +
        '<div class="lista">' + e.participantes.map(function (pid) {
          var u = asig[pid] || 0;
          return '<div class="fila">' +
            '<span class="cara cara--fija' + claseCara(etq[pid]) + '" style="--c:' + colorDe(pid) +
              ';opacity:' + (u ? 1 : 0.35) + '">' + Util.esc(etq[pid]) + '</span>' +
            '<div class="fila__medio"><div class="fila__titulo">' +
              Util.esc(Modelo.nombreCorto(g, pid)) + '</div>' +
              '<div class="fila__sub tabular">' + (u && unidades
                ? din(Math.round(a.totalCentimos * u / unidades))
                : (esYo(pid) ? 'No lo tomas' : 'No lo toma')) + '</div>' +
            '</div>' +
            '<div class="fila__fin fila-flex">' +
              '<button type="button" class="btn btn--icono" data-menos="' + pid + '" aria-label="Menos">−</button>' +
              '<span class="tabular" style="min-width:22px;text-align:center">' + u + '</span>' +
              '<button type="button" class="btn btn--icono" data-mas="' + pid + '" aria-label="Más">+</button>' +
            '</div></div>';
        }).join('') + '</div>' +
        '<div class="fila-flex mt-2">' +
          '<button type="button" class="btn btn--pequeno crecer" data-todos>Todos a partes iguales</button>' +
        '</div>';
    }

    UI.hoja({
      titulo: 'Repartir este producto',
      cuerpo: cuerpo(),
      acciones: [
        { texto: 'Cancelar', alPulsar: function (h) { h.cerrar(); } },
        { texto: 'Aplicar', clase: 'btn--primario', alPulsar: function (h) {
            var limpio = {}, alguno = false;
            for (var k in asig) if (asig[k] > 0) { limpio[k] = asig[k]; alguno = true; }
            if (!alguno) { UI.brindis('Alguien tiene que pagarlo', 'error'); return; }
            a.asignaciones = limpio;
            h.cerrar();
            trasCambio();
          } }
      ],
      alAbrir: function (el) {
        el.addEventListener('click', function (ev) {
          var mas = ev.target.closest('[data-mas]');
          var menos = ev.target.closest('[data-menos]');
          var todos = ev.target.closest('[data-todos]');
          if (!mas && !menos && !todos) return;
          if (mas) { var im = mas.getAttribute('data-mas'); asig[im] = (asig[im] || 0) + 1; }
          if (menos) {
            var ime = menos.getAttribute('data-menos');
            asig[ime] = Math.max(0, (asig[ime] || 0) - 1);
            if (!asig[ime]) delete asig[ime];
          }
          if (todos) { asig = {}; e.participantes.forEach(function (p) { asig[p] = 1; }); }
          el.querySelector('.hoja__cuerpo').innerHTML = cuerpo();
        });
      }
    });
  }

  // ---- Hoja: quién está en el ticket y quién paga --------------------------

  /** «Faltan 14,00 €» / «Sobran 3,00 €»: lo que pusieron los pagadores frente al total. */
  function textoFaltaSobra(dif) {
    return (dif > 0 ? 'Faltan ' : 'Sobran ') + din(Math.abs(dif));
  }

  /**
   * Quién estaba y quién pagó. Con un solo pagador, paga el total. Con varios,
   * cada uno tiene su importe (y un botón para repartirlo a partes iguales):
   * si no suman el total del ticket no se aplica, y se dice cuánto falta o
   * sobra. Nunca se reescala a escondidas.
   */
  function hojaGente() {
    var dentro = e.participantes.slice();
    var total = cuentaTicket().total;
    var pagan = e.pagadores.map(function (p) { return p.participanteId; });
    var importes = {};
    e.pagadores.forEach(function (p) { importes[p.participanteId] = p.centimos || 0; });
    var varios = pagan.length > 1;

    function ordenGrupo(l) { return Modelo.idsDe(g).filter(function (id) { return l.indexOf(id) >= 0; }); }
    function puesto() { return Util.suma(pagan, function (pid) { return importes[pid] || 0; }); }

    function lineaSuma() {
      var dif = total - puesto();
      return '<div class="pista ' + (dif ? 'importe--neg' : '') + '" id="g-suma">' +
        (dif ? '<b>' + textoFaltaSobra(dif) + '</b> · puesto ' + din(puesto()) + ' de ' + din(total)
             : 'Puesto ' + din(puesto()) + ' de ' + din(total) + ' · cuadra ✓') + '</div>';
    }

    function cuerpo() {
      pagan = ordenGrupo(pagan);
      var html = '<div class="campo"><label>¿Quién estaba? (' + dentro.length + ' de ' +
          g.participantes.length + ')</label>' +
        '<div class="chips">' + g.participantes.map(function (p) {
          return '<button type="button" class="chip" data-g-dentro="' + p.id + '" aria-pressed="' +
            (dentro.indexOf(p.id) >= 0) + '">' + Util.esc(Modelo.nombreCorto(g, p.id)) + '</button>';
        }).join('') + '</div>' +
        '<div class="fila-flex mt-1">' +
          '<button type="button" class="btn btn--pequeno" data-g-todos>Todos</button>' +
        '</div>' +
        '<div class="pista">Quien no estaba no paga nada de este ticket, ni siquiera la propina.</div></div>' +
        '<div class="campo"><label>¿Quién ha pagado?</label>' +
        '<div class="chips">' + g.participantes.map(function (p) {
          return '<button type="button" class="chip" data-g-paga="' + p.id + '" aria-pressed="' +
            (pagan.indexOf(p.id) >= 0) + '">' + Util.esc(Modelo.nombreCorto(g, p.id)) + '</button>';
        }).join('') + '</div>';

      if (!varios) {
        html += '<div class="pista">' + (pagan.length ? 'Paga el total del ticket: ' + din(total) + '.'
            : 'Toca a quien pagó el ticket.') + '</div>' +
          '<button type="button" class="btn btn--pequeno btn--fantasma mt-1" data-g-varios>' +
            'Han pagado varios ›</button>';
      } else {
        html += '<div class="pista">Toca a cada persona que pagó y pon cuánto puso.</div>' +
          (pagan.length > 1
            ? '<div class="lista mt-1">' + pagan.map(function (pid) {
                return '<div class="fila" style="padding-left:0;padding-right:0">' +
                  '<span class="cara cara--fija" style="--c:' + colorDe(pid) + '">' +
                    Util.esc(Util.iniciales(Modelo.nombre(g, pid))) + '</span>' +
                  '<div class="fila__medio"><div class="fila__titulo">' +
                    Util.esc(Modelo.nombreCorto(g, pid)) + '</div></div>' +
                  '<input type="text" inputmode="decimal" data-g-importe="' + pid + '" ' +
                    'aria-label="Lo que puso ' + Util.esc(Modelo.nombre(g, pid)) + '" ' +
                    'style="max-width:110px;text-align:right" placeholder="0,00" value="' +
                    (importes[pid] ? Util.dineroPlano(importes[pid]) : '') + '">' +
                  '</div>';
              }).join('') + '</div>' +
              '<div class="fila-flex mt-1">' +
                '<button type="button" class="btn btn--pequeno" data-g-iguales>A partes iguales</button>' +
              '</div>' + lineaSuma()
            : '<div class="pista">' + (pagan.length ? 'Con una sola persona, paga el total.' : '') + '</div>');
      }
      return html + '</div>';
    }

    UI.hoja({
      titulo: 'Quién está y quién paga',
      cuerpo: cuerpo(),
      acciones: [
        { texto: 'Cancelar', alPulsar: function (h) { h.cerrar(); } },
        { texto: 'Aplicar', clase: 'btn--primario', alPulsar: function (h) {
            if (!dentro.length) { UI.brindis('Tiene que haber al menos una persona', 'error'); return; }
            if (!pagan.length) { UI.brindis('Toca a quien ha pagado el ticket', 'error'); return; }
            var nuevos;
            if (pagan.length === 1) {
              nuevos = [{ participanteId: pagan[0], centimos: 0 }];   // paga el total
            } else {
              if (pagan.some(function (pid) { return (importes[pid] || 0) < 0; })) {
                UI.brindis('Lo que puso cada uno no puede ser negativo', 'error');
                return;
              }
              var dif = total - puesto();
              if (dif) {
                UI.brindis('Lo que puso cada uno tiene que sumar ' + din(total) + '. ' + textoFaltaSobra(dif) + '.',
                  'error', 4200);
                return;
              }
              nuevos = pagan.filter(function (pid) { return importes[pid] > 0; })
                .map(function (pid) { return { participanteId: pid, centimos: importes[pid] }; });
            }
            var pasan = cambiarGente(dentro);
            e.pagadores = nuevos;
            h.cerrar();
            trasCambio();
            if (pasan.length) setTimeout(function () { UI.brindis(frasePasan(pasan), 'ok', 4600); }, 80);
          } }
      ],
      alAbrir: function (el) {
        el.addEventListener('input', function (ev) {
          var c = ev.target.closest('[data-g-importe]');
          if (!c) return;
          importes[c.getAttribute('data-g-importe')] = Util.aCentimos(c.value);
          // Solo la línea de la suma: el campo no se redibuja y el teclado sigue abierto
          var s = el.querySelector('#g-suma');
          if (s) s.outerHTML = lineaSuma();
        });
        el.addEventListener('click', function (ev) {
          var d = ev.target.closest('[data-g-dentro]');
          var p = ev.target.closest('[data-g-paga]');
          if (d) {
            var id = d.getAttribute('data-g-dentro');
            var k = dentro.indexOf(id);
            if (k >= 0) dentro.splice(k, 1); else dentro.push(id);
          } else if (p) {
            var quien = p.getAttribute('data-g-paga');
            if (!varios) pagan = [quien];
            else {
              var j = pagan.indexOf(quien);
              if (j >= 0) pagan.splice(j, 1); else pagan.push(quien);
            }
          } else if (ev.target.closest('[data-g-varios]')) {
            varios = true;
          } else if (ev.target.closest('[data-g-iguales]')) {
            var partes = Calculo.repartirIgual(total, ordenGrupo(pagan));
            pagan.forEach(function (pid) { importes[pid] = partes[pid] || 0; });
          } else if (ev.target.closest('[data-g-todos]')) {
            dentro = Modelo.idsDe(g);
          } else return;
          el.querySelector('.hoja__cuerpo').innerHTML = cuerpo();
        });
      }
    });
  }

  /**
   * Cambia quién está en el ticket. Quien entra pasa a consumir TODO (como
   * los demás al empezar), salvo el alcohol si está en la lista de quién no
   * bebe; quien sale desaparece de todos los productos y de esa lista (si
   * vuelve, vuelve a ella). Un producto que se quedara sin nadie pasa a ser
   * de todos los que quedan. Devuelve los productos que pasan a otros.
   */
  function cambiarGente(nuevos) {
    var orden = Modelo.idsDe(g).filter(function (id) { return nuevos.indexOf(id) >= 0; });
    var entran = orden.filter(function (id) { return e.participantes.indexOf(id) < 0; });
    var salen = e.participantes.filter(function (id) { return orden.indexOf(id) < 0; });
    var t = e.ticket;
    var lista = listaNoBeben();
    var fuera = (e.fueraNoBeben || []).slice();
    salen.forEach(function (id) { if (lista.indexOf(id) >= 0 && fuera.indexOf(id) < 0) fuera.push(id); });
    var vuelvenALista = entran.filter(function (id) { return fuera.indexOf(id) >= 0; });
    e.fueraNoBeben = fuera.filter(function (id) { return vuelvenALista.indexOf(id) < 0; });

    e.participantes = orden;
    t.noBeben = orden.filter(function (id) { return lista.indexOf(id) >= 0 || vuelvenALista.indexOf(id) >= 0; });
    sanearAsignaciones(true);

    // A quien entra se le aplica la lista; a los demás de la lista no se les
    // toca, por si se les había puesto a mano en algún producto
    var entranQueNoBeben = entran.filter(function (id) { return t.noBeben.indexOf(id) >= 0; });
    var pasan = [];
    t.articulos.forEach(function (a) {
      a.asignaciones = a.asignaciones || {};
      entran.forEach(function (id) { a.asignaciones[id] = 1; });
      if (!quienesConsumen(a).length) a.asignaciones = todosConUno();
      if (entranQueNoBeben.length) {
        var r = aplicarListaA(a, entranQueNoBeben);
        if (r.pasaA) pasan.push({ nombre: a.nombre, a: r.pasaA });
      }
    });
    return pasan;
  }

  // ---- Guardar -----------------------------------------------------------

  /** El ticket tal y como se guarda: con el redondeo como un cargo más, para que cuadre. */
  function ticketParaGuardar(v) {
    var t = Util.clonar(e.ticket);
    if (v.redondeo) {
      t.cargos = (t.cargos || []).concat([Modelo.crearCargo('otro', 'Redondeo del ticket', v.diferencia)]);
    }
    t.noBeben = listaNoBeben();
    return t;
  }

  function guardar(confirmado) {
    // Un segundo toque mientras se guarda la foto no crea otro gasto
    if (e.guardando) return;

    var cuenta = cuentaTicket();
    var v = cuenta.v;
    var total = cuenta.total;
    if (!total) { UI.brindis('El ticket suma cero', 'error'); return; }

    var huerfano = e.ticket.articulos.filter(function (a) { return !quienesConsumen(a).length; })[0];
    if (huerfano) { UI.brindis('Nadie paga «' + huerfano.nombre + '»', 'error'); return; }

    // Un gasto que se ha borrado no se vuelve a crear por la puerta de atrás
    if ((Estado.datos.borrados || {})[e.idGasto] && !Estado.gasto(e.idGasto)) {
      UI.brindis('Este gasto se ha borrado mientras tanto, así que no se guarda.', 'error', 4200);
      return;
    }

    // Quién ha pagado: si no está decidido, o si lo que puso cada uno no
    // suma el total, se pregunta. Nunca se reparte el pago a escondidas.
    if (!e.pagadores.length) {
      UI.brindis('Antes, elige quién ha pagado el ticket', 'error', 3200);
      hojaGente();
      return;
    }
    if (e.pagadores.length > 1) {
      var puesto = Util.suma(e.pagadores, function (p) { return p.centimos || 0; });
      if (puesto !== total) {
        UI.brindis('Lo que puso cada uno suma ' + din(puesto) + ' y el ticket ' + din(total) + '. ' +
          textoFaltaSobra(total - puesto) + '.', 'error', 4200);
        hojaGente();
        return;
      }
    }

    // Si el ticket no cuadra, se pregunta antes, diciendo qué importe se guarda
    if (!v.cuadra && !confirmado) {
      UI.confirmar(v.redondeo
        ? 'El ticket dice ' + din(v.declarado) + ' y las líneas suman ' + din(v.calculado) + ': ' +
          Util.plural(Math.abs(v.diferencia), 'céntimo') + ' de diferencia, seguramente de redondeo. ' +
          'Se guarda ' + din(total) + ', lo que dice el ticket.'
        : 'El ticket dice ' + din(v.declarado) + ' y las líneas suman ' + din(v.calculado) + '. ' +
          'Se guarda ' + din(total) + ', la suma de las líneas.', {
        titulo: 'El ticket no cuadra',
        detalle: v.redondeo
          ? 'La diferencia se reparte en proporción a lo que consume cada uno.'
          : 'Si falta o sobra alguna línea, cancela y corrígela con ✏️.',
        aceptar: 'Guardar ' + din(total)
      }).then(function (si) { if (si) guardar(true); });
      return;
    }

    var base = e.base || Modelo.gastoEnBlanco(g);
    var yaExistia = !!Estado.gasto(e.idGasto);
    var titulo = (base.titulo && base.titulo.trim()) || e.ticket.comercio || 'Ticket';

    // Uno solo paga todo; si son varios, lo que ha puesto cada uno (ya suma el total)
    var pagadores = e.pagadores.length === 1
      ? [{ participanteId: e.pagadores[0].participanteId, centimos: total }]
      : e.pagadores.map(function (p) { return { participanteId: p.participanteId, centimos: p.centimos }; });

    var gasto = Modelo.crearGasto({
      id: e.idGasto,
      grupoId: g.id,
      titulo: titulo,
      categoria: base.categoria && base.categoria !== 'otros'
        ? base.categoria
        : Categorias.adivinar(e.ticket.comercio || titulo),
      fecha: yaExistia ? base.fecha : (e.ticket.fechaDetectada || base.fecha || Util.hoyISO()),
      divisa: divisa(),
      tasa: base.tasa === undefined ? 1 : base.tasa,
      totalCentimos: total,
      pagadores: pagadores,
      reparto: { modo: 'articulos', participantes: e.participantes.slice() },
      ticket: ticketParaGuardar(v),
      imagenId: base.imagenId || null,
      nota: base.nota || '',
      creado: base.creado,
      creadoPor: base.creadoPor || g.yo
    });

    // Cerrojo: el botón se desactiva y lo dice hasta que se sale
    e.guardando = true;
    var boton = cont.querySelector('[data-guardar]');
    if (boton) { boton.disabled = true; boton.textContent = 'Guardando…'; }
    var mia = sesion;

    var guardarYSalir = function () {
      try {
        Estado.guardarGasto(gasto);
      } catch (x) {
        e.guardando = false;
        dibujar();
        UI.brindis('No se ha podido guardar: ' + x.message, 'error', 4200);
        return;
      }
      borrarBorrador();
      // Lo escrito en el formulario ya está dentro del gasto: no hay que recuperarlo
      if (typeof VistaGasto !== 'undefined' && VistaGasto.olvidarFormulario) {
        VistaGasto.olvidarFormulario(vuelveAlFormulario);
      }
      UI.brindis('Ticket repartido y guardado', 'ok');
      // Se acaba en el grupo, con el gasto en la lista. La entrada del escáner
      // (y la del formulario, si se vino de él) no se quedan detrás de Atrás.
      salir();
    };

    // La foto se guarda en IndexedDB, aparte de los datos
    if (e.previaDataURL && e.previaNueva) {
      Imagenes.guardar(e.previaDataURL).then(function (imgId) {
        // Si has salido mientras tanto, no se guarda nada: el borrador sigue ahí
        if (mia !== sesion) { Imagenes.borrar(imgId); return; }
        if (base.imagenId) Imagenes.borrar(base.imagenId);
        gasto.imagenId = imgId;
        guardarYSalir();
      }, function () {
        if (mia === sesion) guardarYSalir();
      });
    } else {
      guardarYSalir();
    }
  }

  // ---- Entrada desde otras pantallas --------------------------------------

  /**
   * Abre el escáner para un gasto a medio hacer.
   * @param {Object} grupo
   * @param {Object} gasto   borrador del gasto (puede traer ya su ticket)
   * @param {string} [modo]  'manual' para empezar escribiendo líneas
   * @param {Object} [opciones]  { desdeFormulario: true } si se abre desde el
   *   formulario del gasto: entonces ✕, Atrás y guardar vuelven a él (con
   *   Atrás del navegador), en vez de ir al grupo.
   */
  function abrir(grupo, gasto, modo, opciones) {
    borradorPendiente = gasto ? Util.clonar(gasto) : null;
    empezarEn = modo || null;
    desdeFormulario = !!(opciones && opciones.desdeFormulario);
    App.ir('#/g/' + grupo.id + '/escanear');
  }

  /** Tira el borrador del escáner de un gasto (al guardarlo o borrarlo en el formulario). */
  function olvidarBorrador(grupoId, gastoId) {
    var pref = 'escaner.borrador.' + grupoId + '.';
    try {
      localStorage.removeItem(pref + gastoId);
      sessionStorage.removeItem(pref + gastoId + '.previa');
      var d = JSON.parse(localStorage.getItem(pref + 'nuevo') || 'null');
      if (d && d.base && d.base.id === gastoId) {
        localStorage.removeItem(pref + 'nuevo');
        sessionStorage.removeItem(pref + 'nuevo.previa');
      }
    } catch (x) {}
  }

  return {
    pintar: pintar,
    desmontar: desmontar,
    abrir: abrir,
    olvidarBorrador: olvidarBorrador,
    // El escáner guarda la foto y el ticket a medio repartir en memoria:
    // que App lo repinte por su cuenta lo tiraría todo.
    autoRefrescar: false,
    // Expuesto para las pruebas
    _etiquetasCortas: function (grupo, ids) { var antes = g; g = grupo; var r = etiquetasCortas(ids); g = antes || grupo; return r; },
    _estado: function () { return e; },
    get borradorPendiente() { return borradorPendiente; },
    set borradorPendiente(v) { borradorPendiente = v; }
  };
})();
