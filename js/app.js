/* Arranque y enrutador. Rutas por hash, para que la app funcione también
   abriendo index.html directamente, sin servidor. */

var App = (function () {
  'use strict';

  var vista = null;
  var pestanas = null;
  var rutaActual = '';
  var vistaActual = null;
  var navPendiente = null;   // { hash, marca } del último App.ir()

  var RUTAS = [
    { re: /^#\/grupos\/?$/,                    vista: function () { return VistaGrupos; },       pestana: '#/grupos' },
    { re: /^#\/actividad\/?$/,                 vista: function () { return VistaActividad; },    pestana: '#/actividad' },
    { re: /^#\/ajustes\/?$/,                   vista: function () { return VistaAjustes; },      pestana: '#/ajustes' },
    { re: /^#\/g\/([^\/]+)\/balances$/,        vista: function () { return VistaBalances; },     args: ['grupoId'] },
    { re: /^#\/g\/([^\/]+)\/resumen$/,         vista: function () { return VistaEstadisticas; }, args: ['grupoId'] },
    { re: /^#\/g\/([^\/]+)\/escanear$/,        vista: function () { return VistaEscaner; },      args: ['grupoId'] },
    { re: /^#\/g\/([^\/]+)\/nuevo$/,           vista: function () { return VistaGasto; },        args: ['grupoId'] },
    { re: /^#\/g\/([^\/]+)\/gasto\/([^\/]+)$/, vista: function () { return VistaGasto; },        args: ['grupoId', 'gastoId'] },
    { re: /^#\/g\/([^\/]+)\/?$/,               vista: function () { return VistaGrupo; },        args: ['grupoId'] }
  ];

  /**
   * Cambia de pantalla. Si hay hojas abiertas, se cierran antes. Cerrar una
   * hoja quita su entrada del historial con un retroceso que es asíncrono:
   * el cambio de hash espera a que acabe; si no, el retroceso llegaría
   * después y devolvería a la pantalla de antes.
   */
  function ir(ruta, reemplazar) {
    UI.cerrarTodas();
    var marca = UI.marcaHojas();
    UI.trasHistorial(function () {
      if (reemplazar) location.replace(ruta);
      else location.hash = ruta;
      // Una hoja que se abra justo después (para la pantalla nueva) no se
      // cierra al pintarla
      navPendiente = { hash: location.hash, marca: marca };
    });
  }

  function atras() {
    UI.cerrarTodas();
    UI.trasHistorial(function () {
      if (history.length > 1) history.back();
      else ir('#/grupos');
    });
  }

  function resolver() {
    var h = location.hash || '#/grupos';

    // Enlace compartido: #/i/<datos comprimidos>
    if (h.indexOf('#/i/') === 0) {
      var carga = h.slice(4);
      history.replaceState(null, '', location.pathname + location.search + '#/grupos');
      Compartir.abrirDesdeEnlace(carga);
      return;
    }

    // Atajo de la app instalada: «Escanear un ticket» sin grupo elegido
    if (/^#\/escanear\/?$/.test(h)) {
      var activos = Estado.grupos(false);
      if (activos.length === 1) {
        location.replace('#/g/' + activos[0].id + '/escanear');
      } else {
        location.replace('#/grupos');
        setTimeout(function () {
          UI.brindis(activos.length ? 'Elige el grupo del ticket' : 'Crea antes un grupo', 'ticket');
        }, 250);
      }
      return null;
    }

    for (var i = 0; i < RUTAS.length; i++) {
      var m = h.match(RUTAS[i].re);
      if (!m) continue;
      var params = {};
      var nombres = RUTAS[i].args || [];
      for (var j = 0; j < nombres.length; j++) params[nombres[j]] = decodeURIComponent(m[j + 1]);
      return { def: RUTAS[i], params: params, hash: h };
    }
    return { def: RUTAS[0], params: {}, hash: '#/grupos' };
  }

  function pintar() {
    var r = resolver();
    if (!r) return;

    // Si la ruta apunta a un grupo que ya no existe, se vuelve a la lista
    if (r.params.grupoId && !Estado.grupo(r.params.grupoId)) {
      ir('#/grupos', true);
      return;
    }

    var mismaVista = (rutaActual === r.hash);
    rutaActual = r.hash;

    // Al cambiar de pantalla no se queda ninguna hoja encima: sus botones
    // actuarían sobre la pantalla de antes, que ya no existe. El hash ya ha
    // cambiado, así que no se toca el historial.
    var marca = (navPendiente && navPendiente.hash === location.hash) ? navPendiente.marca : undefined;
    navPendiente = null;
    if (!mismaVista) UI.cerrarTodas({ sinHistorial: true, hasta: marca });

    var V = r.def.vista();
    if (vistaActual && vistaActual.desmontar && vistaActual !== V) {
      try { vistaActual.desmontar(); } catch (e) { console.error(e); }
    }
    vistaActual = V;

    if (!mismaVista) window.scrollTo(0, 0);

    // Cada pintado recibe un contenedor NUEVO. Las vistas cuelgan sus
    // oyentes del contenedor; si se reutilizara, cada repintado añadiría
    // otro juego y un solo toque se ejecutaría varias veces (marcar y
    // desmarcar a la vez un artículo, por ejemplo).
    var nuevo = document.createElement('div');
    nuevo.id = 'vista';
    vista.parentNode.replaceChild(nuevo, vista);
    vista = nuevo;

    try {
      V.pintar(vista, r.params);
    } catch (e) {
      console.error('Error al pintar la vista', e);
      vista.innerHTML = '<div class="contenido">' +
        UI.aviso('<b>Algo ha fallado al dibujar esta pantalla.</b><br>' + Util.esc(e.message) +
                 '<br><br>Tus datos están a salvo. Prueba a volver atrás.', 'error') +
        '<button class="btn btn--bloque mt-2" onclick="App.ir(\'#/grupos\')">Volver a mis grupos</button></div>';
    }

    actualizarPestanas(r.def.pestana);
  }

  function actualizarPestanas(activa) {
    if (!pestanas) return;
    pestanas.hidden = !activa;
    var bs = pestanas.querySelectorAll('.pestana');
    for (var i = 0; i < bs.length; i++) {
      var esta = bs[i].getAttribute('data-ruta');
      if (esta === activa) bs[i].setAttribute('aria-current', 'page');
      else bs[i].removeAttribute('aria-current');
    }
  }

  /**
   * Vuelve a pintar la vista actual tras un cambio de datos.
   * No se repinta si hay un modal abierto, ni en las vistas que llevan su
   * propio borrador en memoria (el formulario de gasto y el escáner), porque
   * repintarlas desde el estado guardado borraría lo que el usuario lleva
   * escrito.
   */
  function refrescar() {
    if (document.querySelector('.hoja')) return;
    if (vistaActual && vistaActual.autoRefrescar === false) return;
    pintar();
  }

  function arrancar() {
    vista = document.getElementById('vista');
    pestanas = document.getElementById('pestanas');

    pestanas.addEventListener('click', function (e) {
      var b = e.target.closest('.pestana');
      if (b) ir(b.getAttribute('data-ruta'));
    });

    window.addEventListener('hashchange', pintar);
    Estado.suscribir(Util.retardo(refrescar, 40));

    if (!location.hash) location.replace(location.pathname + location.search + '#/grupos');
    pintar();

    // Service worker: solo tiene sentido sobre http(s)
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('sw.js').catch(function (e) {
        console.warn('No se ha podido registrar el service worker:', e.message);
      });
    }

    // Aviso si se abre con file:// (funciona, pero con recortes)
    if (location.protocol === 'file:') {
      console.info('Abierto con file://: la app funciona, pero no se puede instalar ' +
                   'como aplicación ni usar sin conexión. Usa INICIAR.bat para eso.');
    }

    // Guardar antes de cerrar, por si quedaba algo pendiente. En el móvil
    // «beforeunload» casi nunca llega: lo fiable es cuando la página se oculta
    // (cambias de app, bloqueas la pantalla) o se descarta.
    window.addEventListener('beforeunload', function () { Estado.guardarYa(); });
    window.addEventListener('pagehide', function () { Estado.guardarYa(); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') Estado.guardarYa();
    });

    // Si al arrancar no se pudieron leer los datos, se dice (hay copia de rescate)
    if (Estado.hayRescate() && !Estado.grupos(true).length) {
      setTimeout(function () {
        UI.brindis('No se han podido leer tus datos guardados. Hay una copia de rescate en Ajustes.', 'error', 6000);
      }, 600);
    }
  }

  return { ir: ir, atras: atras, pintar: pintar, refrescar: refrescar, arrancar: arrancar };
})();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', App.arrancar);
} else {
  App.arrancar();
}
