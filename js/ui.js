/* Componentes de interfaz reutilizables: avisos flotantes, hojas modales,
   confirmaciones y trocitos de HTML que se repiten por toda la app. */

var UI = (function () {
  'use strict';

  var contModales = null;
  var contBrindis = null;
  var pilaHojas = [];

  function contenedores() {
    if (!contModales) contModales = document.getElementById('modales');
    if (!contBrindis) contBrindis = document.getElementById('brindis');
  }

  // ---- Avisos flotantes ------------------------------------------------

  /**
   * @param {string} texto
   * @param {string} [tipo]  'error' | 'ok' | 'ticket'
   * @param {number} [ms]    cuánto se ve (con acción, 6 s por defecto)
   * @param {Object} [accion] { texto: 'Deshacer', alPulsar: function () {} }
   *                          Pone un botón en el aviso. Se pulsa una sola vez.
   * @returns {Object} { cerrar() }
   */
  function brindis(texto, tipo, ms, accion) {
    contenedores();
    var nada = { cerrar: function () {} };
    if (!contBrindis) return nada;
    var d = document.createElement('div');
    d.className = 'brindis';
    if (tipo === 'error') d.style.background = 'var(--negativo)';
    if (tipo === 'ok') d.style.background = 'var(--positivo)';
    if (tipo === 'ticket') { d.style.background = 'var(--ticket)'; d.style.color = '#2B1F00'; }
    d.textContent = texto;

    var ido = false;
    function cerrar() {
      if (ido) return;
      ido = true;
      d.style.transition = 'opacity .25s, transform .25s';
      d.style.opacity = '0';
      d.style.transform = 'translateY(8px)';
      setTimeout(function () { d.remove(); }, 260);
    }

    if (accion && accion.texto) {
      // El contenedor no recibe toques (para no tapar la pantalla): este sí
      d.style.pointerEvents = 'auto';
      d.style.display = 'flex';
      d.style.alignItems = 'center';
      d.style.gap = '14px';
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = accion.texto;
      b.style.cssText = 'background:none;border:0;padding:0;color:inherit;font:inherit;' +
        'font-weight:800;text-decoration:underline;cursor:pointer';
      b.addEventListener('click', function () {
        if (ido) return;
        cerrar();
        if (accion.alPulsar) accion.alPulsar();
      });
      d.appendChild(b);
    }

    contBrindis.appendChild(d);
    setTimeout(cerrar, ms || (accion ? 6000 : 2600));
    return { cerrar: cerrar };
  }

  // ---- Hojas y botón Atrás --------------------------------------------
  //
  // Cada hoja abierta añade una entrada al historial (misma URL, sin
  // hashchange). Así el gesto Atrás de Android cierra la hoja en vez de
  // cambiar de pantalla. Al cerrar la hoja con un botón se quita su entrada
  // con history.go(-1), para que el siguiente Atrás no «haga nada».
  //
  // history.go() es asíncrono. Mientras va de camino, lo que toque el
  // historial (abrir otra hoja, App.ir) espera en una cola: si no, el
  // retroceso llegaría después y desharía la navegación nueva.

  var profundidad = 0;      // hojas abiertas que tienen su entrada en el historial
  var pasosPendientes = 0;  // entradas que hay que quitar y aún no se han pedido
  var enCamino = false;     // hay un history.go() esperando su popstate
  var reloj = null;
  var cola = [];            // cosas que esperan a que el historial esté quieto
  var programado = false;
  var contadorHojas = 0;    // cada hoja lleva un número, en orden de apertura
  var cerrandoPorAtras = false;  // se están cerrando hojas por un Atrás

  function profundidadActual() {
    var s = history.state;
    return (s && typeof s.uiHoja === 'number') ? s.uiHoja : 0;
  }

  function historialQuieto() {
    return !enCamino && !cerrandoPorAtras && !pasosPendientes && !cola.length;
  }

  function programar() {
    if (programado) return;
    programado = true;
    // En una microtarea: así varias hojas cerradas a la vez van en un solo
    // retroceso, y un App.ir() que venga detrás se pone a la cola.
    Promise.resolve().then(function () { programado = false; procesar(); });
  }

  function procesar() {
    while (!enCamino) {
      if (pasosPendientes) {
        // Si alguien ha cambiado el hash mientras tanto, la entrada de la
        // hoja ya no es la actual: retroceder desharía esa navegación.
        var n = Math.min(pasosPendientes, profundidadActual());
        pasosPendientes = 0;
        if (n > 0) {
          enCamino = true;
          clearTimeout(reloj);
          // Por si el popstate no llega nunca, que la cola no se quede parada
          reloj = setTimeout(function () { enCamino = false; procesar(); }, 1500);
          history.go(-n);
          return;
        }
        continue;
      }
      if (!cola.length) return;
      cola.shift()();
    }
  }

  /** Ejecuta fn cuando el historial esté quieto (enseguida si ya lo está). */
  function trasHistorial(fn) {
    if (historialQuieto()) { fn(); return; }
    cola.push(fn);
    programar();
  }

  function anotarEntrada(handle) {
    trasHistorial(function () {
      if (handle._cerrada) return;
      try {
        history.pushState({ uiHoja: profundidad + 1 }, '');
        profundidad++;
        handle._entrada = true;
      } catch (e) { /* sin historial la hoja funciona igual, solo sin Atrás */ }
    });
  }

  function ultimaConEntrada() {
    for (var i = pilaHojas.length - 1; i >= 0; i--) {
      if (pilaHojas[i]._entrada) return pilaHojas[i];
    }
    return null;
  }

  // Atrás (o Adelante) del navegador
  window.addEventListener('popstate', function () {
    if (enCamino) { enCamino = false; clearTimeout(reloj); }
    var destino = profundidadActual();

    // Atrás con hojas abiertas: se cierran las que se han quedado sin entrada.
    // Mientras tanto, una hoja que se abra al cerrarse otra (desde su
    // alCerrar) espera a apuntar su entrada: si no, cogería la entrada que
    // se está quitando y se cerraría también, sin llegar a verse.
    cerrandoPorAtras = true;
    try {
      cerrarPorAtras(destino);
    } finally {
      cerrandoPorAtras = false;
    }

    // Se ha caído en la entrada de una hoja que ya no está (por ejemplo,
    // volviendo desde otra pantalla): se salta, para que Atrás haga algo.
    if (destino > profundidad) pasosPendientes += destino - profundidad;

    procesar();
  });

  function cerrarPorAtras(destino) {
    while (profundidad > destino) {
      var arriba = ultimaConEntrada();
      if (!arriba) { profundidad = destino; break; }
      if (arriba._op.cerrable === false) {
        // Esta hoja no se puede cerrar así: se le devuelve su entrada
        for (var d = destino + 1; d <= profundidad; d++) {
          try { history.pushState({ uiHoja: d }, ''); } catch (e) {}
        }
        break;
      }
      cerrarHoja(arriba, false, true);
    }
  }

  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) {}
  // Si se recarga con la entrada de una hoja delante, se vuelve a la de la pantalla
  if (profundidadActual() > 0) { pasosPendientes = profundidadActual(); programar(); }

  /**
   * Cierra una hoja.
   * @param conHistorial  quitar su entrada del historial (si la tiene)
   * @param refrescar     repintar la pantalla de debajo al cerrar la última
   */
  function cerrarHoja(handle, conHistorial, refrescar) {
    if (handle._cerrada) return;
    handle._cerrada = true;
    var i = pilaHojas.indexOf(handle);
    if (i >= 0) pilaHojas.splice(i, 1);
    if (handle._entrada) {
      handle._entrada = false;
      profundidad--;
      if (conHistorial) { pasosPendientes++; programar(); }
    }
    var h = handle.elemento;
    var velo = handle._velo;
    h.style.transition = 'transform .18s';
    h.style.transform = 'translate(-50%, 100%)';
    velo.style.opacity = '0';
    setTimeout(function () {
      h.remove();
      velo.remove();
      // Al cerrarse la última hoja, la pantalla de debajo puede haberse
      // quedado desfasada (por ejemplo si se ha añadido un participante).
      if (refrescar && !pilaHojas.length && typeof App !== 'undefined') App.refrescar();
    }, 190);
    if (handle._op.alCerrar) handle._op.alCerrar();
  }

  // ---- Hoja modal ------------------------------------------------------

  /**
   * @param {Object} op { titulo, cuerpo (HTML), acciones: [{texto, clase, alPulsar}],
   *                      alAbrir(elemento, handle), alCerrar(), cerrable }
   *   El botón Atrás del móvil la cierra como el ✕ (llama a alCerrar). Con
   *   cerrable: false, Atrás no la cierra.
   * @returns {Object} { cerrar(), elemento }
   */
  function hoja(op) {
    contenedores();
    op = op || {};

    var velo = document.createElement('div');
    velo.className = 'velo';

    var h = document.createElement('div');
    h.className = 'hoja';
    h.setAttribute('role', 'dialog');
    h.setAttribute('aria-modal', 'true');

    var htmlAcciones = '';
    if (op.acciones && op.acciones.length) {
      htmlAcciones = '<div class="hoja__pie">' + op.acciones.map(function (a, i) {
        return '<button class="btn ' + (a.clase || '') + '" data-accion="' + i + '">' +
               Util.esc(a.texto) + '</button>';
      }).join('') + '</div>';
    }

    h.innerHTML =
      '<div class="hoja__asa"></div>' +
      (op.titulo ? '<div class="hoja__cabecera"><h2>' + Util.esc(op.titulo) + '</h2>' +
        '<button class="btn btn--icono" data-cerrar aria-label="Cerrar">✕</button></div>' : '') +
      '<div class="hoja__cuerpo">' + (op.cuerpo || '') + '</div>' +
      htmlAcciones;

    contModales.appendChild(velo);
    contModales.appendChild(h);

    var handle = {
      elemento: h,
      cerrar: function () { cerrarHoja(handle, true, true); },
      _op: op,
      _velo: velo,
      _entrada: false,
      _cerrada: false,
      _n: ++contadorHojas
    };
    pilaHojas.push(handle);
    anotarEntrada(handle);

    if (op.cerrable !== false) {
      velo.addEventListener('click', handle.cerrar);
      var btnX = h.querySelector('[data-cerrar]');
      if (btnX) btnX.addEventListener('click', handle.cerrar);
    }

    h.addEventListener('click', function (e) {
      var b = e.target.closest('[data-accion]');
      if (!b) return;
      var a = op.acciones[parseInt(b.getAttribute('data-accion'), 10)];
      if (a && a.alPulsar) a.alPulsar(handle, h);
      else handle.cerrar();
    });

    if (op.alAbrir) op.alAbrir(h, handle);
    return handle;
  }

  /**
   * Cierra todas las hojas abiertas.
   * @param {Object} [op] { sinHistorial: true } cuando la pantalla ya ha
   *   cambiado (hashchange): sus entradas se quedan atrás y no se retrocede,
   *   porque eso desharía el cambio. Al volver a ellas, se saltan solas.
   */
  function cerrarTodas(op) {
    op = op || {};
    var sinHistorial = !!op.sinHistorial;
    var hasta = typeof op.hasta === 'number' ? op.hasta : Infinity;
    for (var i = pilaHojas.length - 1; i >= 0; i--) {
      if (pilaHojas[i] && pilaHojas[i]._n <= hasta) cerrarHoja(pilaHojas[i], !sinHistorial, !sinHistorial);
    }
  }

  /**
   * Marca para cerrarTodas({ hasta: marca }): solo se cierran las hojas
   * abiertas antes de pedir la marca.
   */
  function marcaHojas() { return contadorHojas; }

  // ---- Confirmar -------------------------------------------------------

  function confirmar(texto, op) {
    op = op || {};
    return new Promise(function (resolver) {
      var decidido = false;
      var h = hoja({
        titulo: op.titulo || '¿Seguro?',
        cuerpo: '<p>' + Util.esc(texto) + '</p>' +
                (op.detalle ? '<p class="mini">' + Util.esc(op.detalle) + '</p>' : ''),
        acciones: [
          { texto: op.cancelar || 'Cancelar', alPulsar: function (hh) { decidido = true; hh.cerrar(); resolver(false); } },
          {
            texto: op.aceptar || 'Sí, adelante',
            clase: op.peligro ? 'btn--primario' : 'btn--primario',
            alPulsar: function (hh) { decidido = true; hh.cerrar(); resolver(true); }
          }
        ],
        alCerrar: function () { if (!decidido) resolver(false); },
        alAbrir: function (el) {
          if (op.peligro) {
            var b = el.querySelectorAll('[data-accion]')[1];
            if (b) { b.style.background = 'var(--negativo)'; b.style.borderColor = 'var(--negativo)'; }
          }
        }
      });
    });
  }

  // ---- Pedir un texto --------------------------------------------------

  function pedirTexto(op) {
    op = op || {};
    return new Promise(function (resolver) {
      var decidido = false;
      var h = hoja({
        titulo: op.titulo || 'Escribe algo',
        cuerpo: '<div class="campo">' +
          (op.etiqueta ? '<label for="ui-texto">' + Util.esc(op.etiqueta) + '</label>' : '') +
          '<input type="text" id="ui-texto" value="' + Util.esc(op.valor || '') +
          '" placeholder="' + Util.esc(op.marcador || '') + '" maxlength="' + (op.max || 80) + '">' +
          (op.pista ? '<div class="pista">' + Util.esc(op.pista) + '</div>' : '') +
          '</div>',
        acciones: [
          { texto: 'Cancelar', alPulsar: function (hh) { decidido = true; hh.cerrar(); resolver(null); } },
          {
            texto: op.aceptar || 'Guardar',
            clase: 'btn--primario',
            alPulsar: function (hh, el) {
              var v = el.querySelector('#ui-texto').value.trim();
              if (!v && !op.permitirVacio) return;
              decidido = true; hh.cerrar(); resolver(v);
            }
          }
        ],
        alCerrar: function () { if (!decidido) resolver(null); },
        alAbrir: function (el, hh) {
          var inp = el.querySelector('#ui-texto');
          setTimeout(function () { inp.focus(); inp.select(); }, 60);
          inp.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
              var v = inp.value.trim();
              if (!v && !op.permitirVacio) return;
              decidido = true;
              e.preventDefault();
              // Se cierra ESTA hoja (antes se cerraba «la de arriba», que
              // podía ser otra abierta justo después)
              hh.cerrar();
              resolver(v);
            }
          });
        }
      });
    });
  }

  // ---- Trocitos de HTML ------------------------------------------------

  function vacio(op) {
    return '<div class="vacio">' +
      '<span class="emoji">' + (op.emoji || '📭') + '</span>' +
      '<h3>' + Util.esc(op.titulo || '') + '</h3>' +
      (op.texto ? '<p>' + Util.esc(op.texto) + '</p>' : '') +
      (op.accion ? '<button class="btn btn--primario mt-2" ' + (op.accionAttr || '') + '>' +
        Util.esc(op.accion) + '</button>' : '') +
      '</div>';
  }

  function barraDato(nombre, valorTexto, proporcion, color) {
    var pct = Math.max(0, Math.min(100, proporcion * 100));
    return '<div class="barra-dato">' +
      '<div class="barra-dato__fila"><span class="n">' + nombre + '</span>' +
      '<span class="v">' + valorTexto + '</span></div>' +
      '<div class="barra-dato__pista"><div class="barra-dato__valor" style="width:' + pct.toFixed(1) +
      '%;background:' + (color || 'var(--primario)') + '"></div></div></div>';
  }

  function aviso(texto, tipo, icono) {
    var iconos = { info: 'ℹ️', atencion: '⚠️', error: '⛔', ok: '✅' };
    return '<div class="aviso aviso--' + (tipo || 'info') + '">' +
      '<span class="ico">' + (icono || iconos[tipo] || iconos.info) + '</span>' +
      '<div>' + texto + '</div></div>';
  }

  function pilaAvatares(grupo, ids, limite) {
    limite = limite || 4;
    var html = '<div class="pila-avatares">';
    for (var i = 0; i < Math.min(ids.length, limite); i++) {
      html += Util.avatar(Modelo.participante(grupo, ids[i]), 'avatar--xs');
    }
    if (ids.length > limite) {
      html += '<div class="avatar avatar--xs" style="background:var(--tinta-suave)">+' +
              (ids.length - limite) + '</div>';
    }
    return html + '</div>';
  }

  function segmentado(nombre, opciones, valorActual) {
    return '<div class="segmentado" data-segmentado="' + nombre + '">' +
      opciones.map(function (o) {
        return '<button type="button" data-valor="' + Util.esc(o.id) + '" aria-pressed="' +
          (o.id === valorActual) + '">' + Util.esc(o.nombre) + '</button>';
      }).join('') + '</div>';
  }

  /** Conecta un control segmentado ya pintado. */
  function conectarSegmentado(raiz, nombre, alCambiar) {
    var cont = raiz.querySelector('[data-segmentado="' + nombre + '"]');
    if (!cont) return;
    cont.addEventListener('click', function (e) {
      var b = e.target.closest('[data-valor]');
      if (!b) return;
      var botones = cont.querySelectorAll('[data-valor]');
      for (var i = 0; i < botones.length; i++) botones[i].setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-pressed', 'true');
      alCambiar(b.getAttribute('data-valor'));
    });
  }

  /** Descarga un archivo generado en el navegador. */
  function descargar(nombreArchivo, contenido, tipoMime) {
    var blob = contenido instanceof Blob ? contenido
      : new Blob([contenido], { type: tipoMime || 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nombreArchivo;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 200);
  }

  function copiar(texto) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(texto)
        .then(function () { brindis('Copiado', 'ok'); return true; })
        .catch(function () { return copiaAntigua(texto); });
    }
    return Promise.resolve(copiaAntigua(texto));
  }

  function copiaAntigua(texto) {
    try {
      var ta = document.createElement('textarea');
      ta.value = texto;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      brindis(ok ? 'Copiado' : 'No se ha podido copiar', ok ? 'ok' : 'error');
      return ok;
    } catch (e) {
      brindis('No se ha podido copiar', 'error');
      return false;
    }
  }

  /** Compartir nativo del móvil, con copia al portapapeles de reserva. */
  function compartir(op) {
    if (navigator.share) {
      return navigator.share(op).catch(function () {});
    }
    return copiar(op.url || op.text || '');
  }

  return {
    brindis: brindis,
    hoja: hoja,
    cerrarTodas: cerrarTodas,
    trasHistorial: trasHistorial,
    marcaHojas: marcaHojas,
    confirmar: confirmar,
    pedirTexto: pedirTexto,
    vacio: vacio,
    barraDato: barraDato,
    aviso: aviso,
    pilaAvatares: pilaAvatares,
    segmentado: segmentado,
    conectarSegmentado: conectarSegmentado,
    descargar: descargar,
    copiar: copiar,
    compartir: compartir
  };
})();

// Cerrar la hoja de arriba con Escape
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') UI.cerrarTodas();
});
