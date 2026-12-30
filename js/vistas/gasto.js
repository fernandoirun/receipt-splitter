/* Alta y edición de un gasto.
   Los cinco modos de reparto: a partes iguales, por participaciones, por
   porcentaje, cantidades exactas y por artículos del ticket. */

var VistaGasto = (function () {
  'use strict';

  var g = null;        // grupo
  var b = null;        // borrador del gasto
  var esNuevo = false;
  var cont = null;
  var ruta = '';       // la ruta de este formulario

  // Lo escrito antes de ir al escáner, para encontrarlo igual al volver con
  // ✕ o con Atrás. Va en memoria y en sessionStorage (por si el móvil recarga
  // la pestaña), junto con la ruta del formulario: { ruta, b }.
  var CLAVE_FORMULARIO = 'gasto.formulario';
  var formulario = null;
  // Si el escáner ya ha guardado el gasto, volver aquí con Atrás no debe
  // enseñar un formulario viejo: se salta al grupo. { ruta, origen }
  var saltarDesde = null;

  // De qué pantalla se llegó al formulario. Si fue del grupo, para saltar a
  // él se usa Atrás: con un reemplazo, el grupo quedaría dos veces seguidas
  // en el historial y el siguiente Atrás no haría nada. Es UN oyente para
  // toda la vida de la app, así que no se acumula.
  var origen = '';
  var hashAnterior = '';
  window.addEventListener('hashchange', function (ev) {
    var u = String((ev && ev.oldURL) || '');
    var i = u.indexOf('#');
    hashAnterior = i >= 0 ? u.slice(i) : '';
  });

  function rutaDe(params) {
    return '#/g/' + params.grupoId + (params.gastoId ? '/gasto/' + params.gastoId : '/nuevo');
  }

  function recordarFormulario() {
    formulario = { ruta: ruta, b: Util.clonar(b), origen: origen };
    try { sessionStorage.setItem(CLAVE_FORMULARIO, JSON.stringify(formulario)); } catch (x) {}
  }

  /**
   * Olvida lo escrito. Con `saltarAlGrupo` (el escáner acaba de guardar el
   * gasto), si se vuelve a ese formulario se pasa directamente al grupo.
   */
  function olvidarFormulario(saltarAlGrupo) {
    saltarDesde = saltarAlGrupo && formulario ? { ruta: formulario.ruta, origen: formulario.origen } : null;
    formulario = null;
    try { sessionStorage.removeItem(CLAVE_FORMULARIO); } catch (x) {}
  }

  /** Lo escrito para esta ruta ({ ruta, b, origen }), una sola vez: después se olvida. */
  function tomarFormulario(r) {
    var f = formulario;
    if (!f) {
      try { f = JSON.parse(sessionStorage.getItem(CLAVE_FORMULARIO) || 'null'); } catch (x) { f = null; }
    }
    if (!f || f.ruta !== r || !f.b) return null;
    olvidarFormulario();
    return f;
  }

  function pintar(contenedor, params) {
    cont = contenedor;
    g = Estado.grupo(params.grupoId);
    ruta = rutaDe(params);
    var anterior = hashAnterior;
    hashAnterior = '';

    var saltar = saltarDesde;
    saltarDesde = null;
    if (saltar && saltar.ruta === ruta) {
      if (saltar.origen === '#/g/' + g.id) App.atras();
      else App.ir('#/g/' + g.id, true);
      return;
    }

    var f = tomarFormulario(ruta);
    var escrito = f ? f.b : null;
    // Al volver del escáner se sigue sabiendo de dónde se vino
    origen = f ? (f.origen || '') : anterior;
    if (params.gastoId) {
      var orig = Estado.gasto(params.gastoId);
      if (!orig) { App.ir('#/g/' + g.id, true); return; }
      // Lo escrito vuelve, salvo que el gasto se haya guardado después
      b = escrito && (escrito.actualizado || 0) >= (orig.actualizado || 0) ? escrito : Util.clonar(orig);
      esNuevo = false;
    } else {
      b = escrito || Modelo.gastoEnBlanco(g);
      esNuevo = true;
    }

    // Un reembolso tiene su propia pantalla, más simple
    if (b.tipo === 'pago') return pintarPago();

    // Los oyentes se conectan UNA vez; dibujar() solo cambia el contenido.
    conectar();
    dibujar();
  }

  function dibujar() {
    var ids = Modelo.idsDe(g);

    cont.innerHTML =
      '<header class="cabecera">' +
        '<button class="btn btn--icono" data-cancelar aria-label="Cancelar">✕</button>' +
        '<div class="cabecera__titulo"><h1>' + (esNuevo ? 'Nuevo gasto' : 'Editar gasto') + '</h1>' +
        '<div class="sub">' + Util.esc(g.nombre) + '</div></div>' +
        (esNuevo ? '' : '<button class="btn btn--icono" data-borrar aria-label="Borrar">🗑️</button>') +
      '</header>' +
      '<div class="contenido contenido--con-barra">' +
        bloqueImporte() +
        bloqueBasicos() +
        bloquePagadores() +
        bloqueReparto() +
        bloqueNota() +
        '<div id="ga-avisos">' + bloqueAvisos() + '</div>' +
      '</div>' +
      '<div class="barra-accion">' +
        '<button class="btn btn--primario btn--bloque btn--grande" data-guardar>' +
        (esNuevo ? 'Añadir el gasto' : 'Guardar cambios') + '</button>' +
      '</div>';
  }

  /**
   * Al teclear un número NO se redibuja el formulario (se cerraría el
   * teclado del móvil a mitad de escribir): solo se actualizan las cifras
   * que dependen de él.
   */
  function actualizarCifras() {
    var previo = {};
    try { previo = Calculo.repartirGasto(b, Modelo.idsDe(g)); } catch (x) {}
    var celdas = cont.querySelectorAll('[data-prev]');
    for (var i = 0; i < celdas.length; i++) {
      celdas[i].textContent = Util.dinero(previo[celdas[i].getAttribute('data-prev')] || 0, b.divisa);
    }
    var conv = cont.querySelector('#ga-conv');
    if (conv) conv.innerHTML = textoConversion();
    var suma = cont.querySelector('#ga-suma-pagos');
    if (suma) suma.outerHTML = lineaSumaPagos();
    var avisos = cont.querySelector('#ga-avisos');
    if (avisos) avisos.innerHTML = bloqueAvisos();
  }

  // ---- Bloques ---------------------------------------------------------

  function textoConversion() {
    if (b.divisa === g.divisaBase) return '';
    return '<div class="pista">Son ' +
      Util.dinero(Calculo.convertir(b.totalCentimos, b.tasa), g.divisaBase) +
      ' al cambio de hoy (1 ' + Util.esc(b.divisa) + ' = ' + b.tasa.toFixed(4).replace('.', ',') +
      ' ' + Util.esc(g.divisaBase) + '). La tasa se guarda con el gasto y ya no cambia.</div>';
  }

  function lineaSumaPagos() {
    var sumaPag = Util.suma(b.pagadores, function (p) { return p.centimos; });
    var dif = b.totalCentimos - sumaPag;
    return '<div class="pista ' + (dif ? 'importe--neg' : '') + '" id="ga-suma-pagos">' +
      'Puesto: ' + Util.dinero(sumaPag, b.divisa) +
      (dif ? ' · ' + (dif > 0 ? 'faltan ' : 'sobran ') + Util.dinero(Math.abs(dif), b.divisa) : ' · cuadra ✓') +
      '</div>';
  }

  function bloqueImporte() {
    var conv = '<div id="ga-conv">' + textoConversion() + '</div>';
    return '<div class="campo">' +
      '<label for="ga-importe">¿Cuánto ha sido?</label>' +
      '<div class="campo-importe">' +
        '<input type="text" inputmode="decimal" id="ga-importe" class="crecer" ' +
          'value="' + (b.totalCentimos ? Util.dineroPlano(b.totalCentimos) : '') + '" placeholder="0,00">' +
        '<select id="ga-divisa">' + Divisas.LISTA.map(function (d) {
          return '<option value="' + d.cod + '"' + (d.cod === b.divisa ? ' selected' : '') + '>' +
            d.cod + '</option>';
        }).join('') + '</select>' +
      '</div>' + conv + '</div>';
  }

  function bloqueBasicos() {
    var cat = Categorias.get(b.categoria);
    return '<div class="campo">' +
        '<label for="ga-titulo">¿En qué?</label>' +
        '<div class="fila-flex">' +
          '<button type="button" class="avatar-grupo" id="ga-cat" title="' +
            Util.esc(cat.nombre) + '">' + cat.emoji + '</button>' +
          '<input type="text" id="ga-titulo" class="crecer" value="' + Util.esc(b.titulo) +
            '" placeholder="Cena, súper, gasolina…" maxlength="60">' +
        '</div>' +
      '</div>' +
      '<div class="campo">' +
        '<label for="ga-fecha">¿Cuándo?</label>' +
        '<input type="date" id="ga-fecha" value="' + Util.esc(b.fecha) + '">' +
      '</div>';
  }

  function bloquePagadores() {
    var varios = (b.pagadores || []).length > 1;

    var html = '<div class="campo"><label>¿Quién ha pagado?</label>';

    if (!varios) {
      var actual = b.pagadores[0] ? b.pagadores[0].participanteId : null;
      html += '<div class="chips">' + g.participantes.map(function (p) {
        return '<button type="button" class="chip" data-pagador="' + p.id + '" aria-pressed="' +
          (p.id === actual) + '">' + Util.esc(Modelo.nombreCorto(g, p.id)) + '</button>';
      }).join('') + '</div>' +
      '<button type="button" class="btn btn--fantasma btn--pequeno mt-1" data-varios-pagadores>' +
      'Han pagado varios ›</button>';
    } else {
      html += '<div class="lista">' + b.pagadores.map(function (p, i) {
        return '<div class="fila">' + Util.avatar(Modelo.participante(g, p.participanteId), 'avatar--s') +
          '<div class="fila__medio"><div class="fila__titulo">' +
            Util.esc(Modelo.nombreCorto(g, p.participanteId)) + '</div></div>' +
          '<div class="fila__fin" style="width:118px">' +
            '<input type="text" inputmode="decimal" data-pago-idx="' + i + '" ' +
            'value="' + Util.dineroPlano(p.centimos) + '" style="text-align:right">' +
          '</div></div>';
      }).join('') + '</div>';

      html += lineaSumaPagos();
      html += '<button type="button" class="btn btn--fantasma btn--pequeno mt-1" ' +
        'data-un-pagador>‹ Ha pagado una sola persona</button>';
    }

    return html + '</div>';
  }

  function bloqueReparto() {
    var modo = b.reparto.modo || 'iguales';
    var elegidos = b.reparto.participantes || [];

    // Cinco opciones no caben en una fila, y una barra que se desplaza
    // esconde justamente la más importante. Mejor fichas que envuelven.
    var html = '<div class="campo"><label>¿Cómo se reparte?</label>' +
      '<div class="chips" data-modos>' +
      Modelo.MODOS_REPARTO.map(function (m) {
        return '<button type="button" class="chip' +
          (m.id === 'articulos' ? ' chip--ticket' : '') + '" data-modo="' + m.id +
          '" aria-pressed="' + (m.id === modo) + '">' +
          (m.id === 'articulos' ? '🧾 ' : '') + m.nombre + '</button>';
      }).join('') + '</div>';

    var descripcion = null;
    for (var i = 0; i < Modelo.MODOS_REPARTO.length; i++) {
      if (Modelo.MODOS_REPARTO[i].id === modo) descripcion = Modelo.MODOS_REPARTO[i].sub;
    }
    html += '<div class="pista">' + Util.esc(descripcion || '') + '</div>';

    if (modo === 'articulos') {
      html += bloqueArticulos();
      return html + '</div>';
    }

    // Reparto calculado en vivo
    var previo = {};
    try { previo = Calculo.repartirGasto(b, Modelo.idsDe(g)); } catch (e) {}

    html += '<div class="tarjeta mt-2"><div class="lista">' +
      g.participantes.map(function (p) {
        var dentro = elegidos.indexOf(p.id) >= 0;
        var control = '';

        if (dentro && modo === 'partes') {
          control = '<input type="number" min="0" step="1" data-parte="' + p.id + '" value="' +
            ((b.reparto.partes && b.reparto.partes[p.id] !== undefined) ? b.reparto.partes[p.id] : 1) +
            '" style="width:66px;text-align:center">';
        } else if (dentro && modo === 'porcentaje') {
          control = '<div class="fila-flex"><input type="text" inputmode="decimal" data-pct="' + p.id +
            '" value="' + (((b.reparto.porcentaje && b.reparto.porcentaje[p.id]) || 0) / 100)
              .toFixed(2).replace('.', ',') +
            '" style="width:74px;text-align:right"><span class="mini">%</span></div>';
        } else if (dentro && modo === 'exacto') {
          control = '<input type="text" inputmode="decimal" data-exacto="' + p.id + '" value="' +
            Util.dineroPlano((b.reparto.exacto && b.reparto.exacto[p.id]) || 0) +
            '" style="width:96px;text-align:right">';
        }

        return '<div class="fila">' +
          '<button type="button" class="chip" data-participa="' + p.id + '" aria-pressed="' + dentro + '" ' +
            'style="padding:0;width:26px;height:26px;justify-content:center">' +
            (dentro ? '✓' : '') + '</button>' +
          Util.avatar(p, 'avatar--s') +
          '<div class="fila__medio"><div class="fila__titulo">' +
            Util.esc(Modelo.nombreCorto(g, p.id)) + '</div>' +
            (dentro ? '<div class="fila__sub tabular" data-prev="' + p.id + '">' +
              Util.dinero(previo[p.id] || 0, b.divisa) + '</div>' : '') +
          '</div>' +
          '<div class="fila__fin">' + control + '</div>' +
          '</div>';
      }).join('') + '</div></div>';

    html += '<div class="fila-flex mt-1">' +
      '<button type="button" class="btn btn--pequeno" data-todos>Todos</button>' +
      '<button type="button" class="btn btn--pequeno" data-nadie>Ninguno</button>';
    if (modo === 'exacto' || modo === 'porcentaje') {
      html += '<button type="button" class="btn btn--pequeno" data-repartir-resto>Repartir el resto</button>';
    }
    html += '</div>';

    return html + '</div>';
  }

  function bloqueArticulos() {
    if (!b.ticket || !b.ticket.articulos || !b.ticket.articulos.length) {
      return '<div class="zona-escaner mt-2">' +
        '<span class="emoji">🧾</span>' +
        '<h3>Todavía no hay artículos</h3>' +
        '<p>Escanea el ticket o añade las líneas a mano.</p>' +
        '<div class="fila-flex" style="justify-content:center">' +
          '<button type="button" class="btn btn--ticket" data-escanear>Escanear ticket</button>' +
          '<button type="button" class="btn" data-articulos-mano>Añadir a mano</button>' +
        '</div></div>';
    }

    var rep = Calculo.repartirTicket(b.ticket, b.reparto.participantes || Modelo.idsDe(g));
    var sinAsignar = rep.sinAsignar.length;

    return '<div class="tarjeta mt-2"><div class="tarjeta__cuerpo">' +
      '<div class="fila-flex entre">' +
        '<div><div class="fila__titulo">🧾 ' +
          Util.plural(b.ticket.articulos.length, 'artículo') + '</div>' +
          '<div class="fila__sub">' + (sinAsignar
            ? sinAsignar + ' sin repartir: se pagan entre todos'
            : 'Cada producto, solo entre quien lo ha tomado') + '</div></div>' +
        '<button type="button" class="btn btn--ticket btn--pequeno" data-articulos>Repartir los productos ›</button>' +
      '</div>' +
      '<div class="lista mt-2" style="border-top:1px solid var(--linea)">' +
        Object.keys(rep.porPersona).map(function (pid) {
          return '<div class="fila" style="padding-left:0;padding-right:0">' +
            Util.avatar(Modelo.participante(g, pid), 'avatar--s') +
            '<div class="fila__medio"><div class="fila__titulo">' +
              Util.esc(Modelo.nombreCorto(g, pid)) + '</div></div>' +
            '<div class="fila__fin"><div class="importe">' +
              Util.dinero(rep.porPersona[pid], b.divisa) + '</div></div></div>';
        }).join('') +
      '</div></div></div>';
  }

  function bloqueNota() {
    return '<div class="campo mt-2">' +
      '<label for="ga-nota">Nota (opcional)</label>' +
      '<textarea id="ga-nota" placeholder="Lo que quieras recordar de este gasto" maxlength="500">' +
      Util.esc(b.nota || '') + '</textarea></div>';
  }

  function bloqueAvisos() {
    var v = Calculo.validarGasto(b, Modelo.idsDe(g));
    if (v.valido) return '';
    // Solo se avisa de lo que ya se ha empezado a rellenar
    var relevantes = v.errores.filter(function (e) {
      if (e.campo === 'titulo' && !b.titulo) return false;
      if (e.campo === 'total' && !b.totalCentimos) return false;
      return true;
    });
    if (!relevantes.length) return '';
    return UI.aviso(relevantes.map(function (e) { return Util.esc(e.mensaje); }).join('<br>'), 'atencion');
  }

  // ---- Eventos ---------------------------------------------------------

  function conectar() {
    var repintar = actualizarCifras;

    cont.addEventListener('click', function (e) {
      var t = e.target;

      if (t.closest('[data-cancelar]')) { olvidarFormulario(); return App.ir('#/g/' + g.id); }
      if (t.closest('[data-borrar]')) return borrar();
      if (t.closest('[data-guardar]')) return guardar();
      if (t.closest('#ga-cat')) return elegirCategoria();
      if (t.closest('[data-escanear]')) return irAEscanear();
      if (t.closest('[data-articulos-mano]')) return irAEscanear('manual');
      if (t.closest('[data-articulos]')) return irAEscanear();

      var mo = t.closest('[data-modo]');
      if (mo) {
        cambiarModo(mo.getAttribute('data-modo'));
        return;
      }

      var pg = t.closest('[data-pagador]');
      if (pg) {
        b.pagadores = [{ participanteId: pg.getAttribute('data-pagador'), centimos: b.totalCentimos }];
        dibujar();
        return;
      }

      if (t.closest('[data-varios-pagadores]')) {
        var uno = b.pagadores[0] ? b.pagadores[0].participanteId : g.participantes[0].id;
        b.pagadores = g.participantes.map(function (p) {
          return { participanteId: p.id, centimos: p.id === uno ? b.totalCentimos : 0 };
        });
        dibujar();
        return;
      }

      if (t.closest('[data-un-pagador]')) {
        var mayor = null, max = -1;
        for (var i = 0; i < b.pagadores.length; i++) {
          if (b.pagadores[i].centimos > max) { max = b.pagadores[i].centimos; mayor = b.pagadores[i].participanteId; }
        }
        b.pagadores = [{ participanteId: mayor || g.participantes[0].id, centimos: b.totalCentimos }];
        dibujar();
        return;
      }

      var pa = t.closest('[data-participa]');
      if (pa) {
        alternarParticipante(pa.getAttribute('data-participa'));
        return;
      }

      if (t.closest('[data-todos]')) {
        b.reparto.participantes = Modelo.idsDe(g);
        normalizarReparto();
        dibujar();
        return;
      }
      if (t.closest('[data-nadie]')) {
        b.reparto.participantes = [];
        dibujar();
        return;
      }
      if (t.closest('[data-repartir-resto]')) {
        repartirResto();
        dibujar();
        return;
      }
    });

    cont.addEventListener('input', function (e) {
      var t = e.target;

      if (t.id === 'ga-importe') {
        b.totalCentimos = Util.aCentimos(t.value);
        if (b.pagadores.length === 1) b.pagadores[0].centimos = b.totalCentimos;
        repintar();
        return;
      }
      if (t.id === 'ga-titulo') {
        b.titulo = t.value;
        // Adivinar la categoría solo mientras el usuario no la haya tocado a mano
        if (!b._catManual) {
          var adivinada = Categorias.adivinar(t.value);
          if (adivinada !== b.categoria) {
            b.categoria = adivinada;
            var btn = cont.querySelector('#ga-cat');
            if (btn) { btn.textContent = Categorias.get(adivinada).emoji; btn.title = Categorias.get(adivinada).nombre; }
          }
        }
        return;
      }
      if (t.id === 'ga-fecha') { b.fecha = t.value; return; }
      if (t.id === 'ga-nota') { b.nota = t.value; return; }

      var idx = t.getAttribute('data-pago-idx');
      if (idx !== null) { b.pagadores[+idx].centimos = Util.aCentimos(t.value); repintar(); return; }

      var pt = t.getAttribute('data-parte');
      if (pt) {
        b.reparto.partes = b.reparto.partes || {};
        b.reparto.partes[pt] = Math.max(0, parseInt(t.value, 10) || 0);
        repintar();
        return;
      }

      var pc = t.getAttribute('data-pct');
      if (pc) {
        b.reparto.porcentaje = b.reparto.porcentaje || {};
        b.reparto.porcentaje[pc] = Math.round((parseFloat(String(t.value).replace(',', '.')) || 0) * 100);
        repintar();
        return;
      }

      var ex = t.getAttribute('data-exacto');
      if (ex) {
        b.reparto.exacto = b.reparto.exacto || {};
        b.reparto.exacto[ex] = Util.aCentimos(t.value);
        repintar();
        return;
      }
    });

    cont.addEventListener('change', function (e) {
      if (e.target.id === 'ga-divisa') {
        b.divisa = e.target.value;
        b.tasa = Divisas.tasa(b.divisa, g.divisaBase);
        dibujar();
      }
    });
  }

  function alternarParticipante(id) {
    var l = b.reparto.participantes || [];
    var i = l.indexOf(id);
    if (i >= 0) l.splice(i, 1); else l.push(id);
    b.reparto.participantes = l;
    normalizarReparto();
    dibujar();
  }

  function cambiarModo(modo) {
    b.reparto.modo = modo;
    if (modo === 'articulos') {
      if (!b.ticket) b.ticket = Modelo.crearTicket({});
      if (!b.reparto.participantes || !b.reparto.participantes.length) {
        b.reparto.participantes = Modelo.idsDe(g);
      }
    }
    normalizarReparto();
    dibujar();
  }

  /** Rellena valores por defecto sensatos al cambiar de modo o de gente. */
  function normalizarReparto() {
    var ids = b.reparto.participantes || [];
    var modo = b.reparto.modo;
    var i;

    if (modo === 'partes') {
      b.reparto.partes = b.reparto.partes || {};
      for (i = 0; i < ids.length; i++) {
        if (b.reparto.partes[ids[i]] === undefined) b.reparto.partes[ids[i]] = 1;
      }
    }
    if (modo === 'porcentaje') {
      b.reparto.porcentaje = b.reparto.porcentaje || {};
      var reparto = Calculo.repartirIgual(10000, ids);
      for (i = 0; i < ids.length; i++) {
        if (b.reparto.porcentaje[ids[i]] === undefined) b.reparto.porcentaje[ids[i]] = reparto[ids[i]];
      }
    }
    if (modo === 'exacto') {
      b.reparto.exacto = b.reparto.exacto || {};
      var yaHay = false;
      for (i = 0; i < ids.length; i++) if (b.reparto.exacto[ids[i]]) yaHay = true;
      if (!yaHay) {
        var eq = Calculo.repartirIgual(b.totalCentimos, ids);
        for (i = 0; i < ids.length; i++) b.reparto.exacto[ids[i]] = eq[ids[i]];
      }
    }
  }

  /** Reparte lo que falta entre quienes están a cero. */
  function repartirResto() {
    var ids = b.reparto.participantes || [];
    var modo = b.reparto.modo;
    var i, puestos = 0, vacios = [];

    if (modo === 'exacto') {
      b.reparto.exacto = b.reparto.exacto || {};
      for (i = 0; i < ids.length; i++) {
        var v = b.reparto.exacto[ids[i]] || 0;
        puestos += v;
        if (!v) vacios.push(ids[i]);
      }
      var falta = b.totalCentimos - puestos;
      if (!vacios.length) { vacios = ids; puestos = 0; falta = b.totalCentimos; b.reparto.exacto = {}; }
      var r = Calculo.repartirIgual(falta, vacios);
      for (i = 0; i < vacios.length; i++) b.reparto.exacto[vacios[i]] = r[vacios[i]];
    }

    if (modo === 'porcentaje') {
      b.reparto.porcentaje = b.reparto.porcentaje || {};
      for (i = 0; i < ids.length; i++) {
        var p = b.reparto.porcentaje[ids[i]] || 0;
        puestos += p;
        if (!p) vacios.push(ids[i]);
      }
      var faltaP = 10000 - puestos;
      if (!vacios.length) { vacios = ids; faltaP = 10000; b.reparto.porcentaje = {}; }
      var rp = Calculo.repartirIgual(faltaP, vacios);
      for (i = 0; i < vacios.length; i++) b.reparto.porcentaje[vacios[i]] = rp[vacios[i]];
    }
  }

  function elegirCategoria() {
    UI.hoja({
      titulo: 'Categoría',
      cuerpo: '<div class="lista">' + Categorias.elegibles().map(function (c) {
        return '<button class="fila" data-cat="' + c.id + '">' +
          '<div class="avatar-grupo" style="width:38px;height:38px;font-size:20px">' + c.emoji + '</div>' +
          '<div class="fila__medio"><div class="fila__titulo">' + Util.esc(c.nombre) + '</div></div>' +
          (c.id === b.categoria ? '<div class="fila__fin">✓</div>' : '') + '</button>';
      }).join('') + '</div>',
      alAbrir: function (el, h) {
        el.addEventListener('click', function (e) {
          var x = e.target.closest('[data-cat]');
          if (!x) return;
          b.categoria = x.getAttribute('data-cat');
          b._catManual = true;
          h.cerrar();
          dibujar();
        });
      }
    });
  }

  /**
   * El reparto por productos vive en el escáner: se le pasa el borrador
   * (con quién está en el gasto, quién ha pagado, título, fecha...) y él
   * guarda el gasto completo al terminar.
   */
  function irAEscanear(modo) {
    // Lo escrito se queda a salvo: al volver con ✕ o Atrás sigue aquí
    recordarFormulario();
    delete b._catManual;
    b.grupoId = g.id;
    VistaEscaner.abrir(g, b, modo, { desdeFormulario: true });
  }

  // ---- Guardar y borrar ------------------------------------------------

  function guardar() {
    var v = Calculo.validarGasto(b, Modelo.idsDe(g));
    if (!v.valido) {
      UI.hoja({
        titulo: 'Faltan cosas',
        cuerpo: '<p>Antes de guardar hay que arreglar esto:</p><ul>' +
          v.errores.map(function (e) { return '<li>' + Util.esc(e.mensaje) + '</li>'; }).join('') +
          '</ul>',
        acciones: [{ texto: 'Entendido', clase: 'btn--primario', alPulsar: function (h) { h.cerrar(); } }]
      });
      return;
    }
    delete b._catManual;
    b.grupoId = g.id;
    Estado.guardarGasto(b);
    olvidarFormulario();
    // Un reparto a medias de este gasto en el escáner ya es viejo
    VistaEscaner.olvidarBorrador(g.id, b.id);
    UI.brindis(esNuevo ? 'Gasto añadido' : 'Cambios guardados', 'ok');
    App.ir('#/g/' + g.id);
  }

  function borrar() {
    UI.confirmar('Se va a borrar «' + (b.titulo || 'este gasto') + '».', {
      titulo: 'Borrar el gasto',
      aceptar: 'Sí, borrar',
      peligro: true
    }).then(function (si) {
      if (!si) return;
      Estado.borrarGasto(b.id);
      olvidarFormulario();
      VistaEscaner.olvidarBorrador(g.id, b.id);
      UI.brindis('Gasto borrado');
      App.ir('#/g/' + g.id);
    });
  }

  // ---- Vista de un reembolso -------------------------------------------

  function pintarPago() {
    cont.innerHTML =
      '<header class="cabecera">' +
        '<button class="btn btn--icono" data-cancelar aria-label="Volver">‹</button>' +
        '<div class="cabecera__titulo"><h1>Reembolso</h1></div>' +
        '<button class="btn btn--icono" data-borrar aria-label="Borrar">🗑️</button>' +
      '</header>' +
      '<div class="contenido">' +
        '<div class="tarjeta"><div class="tarjeta__cuerpo centro">' +
          '<div class="fila-flex" style="justify-content:center;gap:16px">' +
            '<div>' + Util.avatar(Modelo.participante(g, b.de), 'avatar--l') +
              '<div class="mini mt-1">' + Util.esc(Modelo.nombre(g, b.de)) + '</div></div>' +
            '<div style="font-size:26px">→</div>' +
            '<div>' + Util.avatar(Modelo.participante(g, b.a), 'avatar--l') +
              '<div class="mini mt-1">' + Util.esc(Modelo.nombre(g, b.a)) + '</div></div>' +
          '</div>' +
          '<div class="importe importe--xl mt-2">' + Util.dinero(b.totalCentimos, b.divisa) + '</div>' +
          '<div class="mini">' + Util.fechaLarga(b.fecha) + '</div>' +
        '</div></div>' +
        (b.nota ? '<div class="tarjeta"><div class="tarjeta__cuerpo">' +
          Util.esc(b.nota) + '</div></div>' : '') +
      '</div>';

    cont.addEventListener('click', function (e) {
      if (e.target.closest('[data-cancelar]')) return App.ir('#/g/' + g.id);
      if (e.target.closest('[data-borrar]')) return borrar();
    });
  }

  // Esta vista lleva su propio borrador en memoria: si App la repintara al
  // guardarse cualquier dato, se perdería lo que el usuario está escribiendo.
  return { pintar: pintar, autoRefrescar: false, olvidarFormulario: olvidarFormulario };
})();
