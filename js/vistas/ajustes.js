/* Ajustes: tu nombre, tasas de cambio, copias de seguridad y datos.
   Nada de cuentas ni de suscripciones: no hay nada que vender aquí. */

var VistaAjustes = (function () {
  'use strict';

  function pintar(cont) {
    var aj = Estado.ajustes();
    var kb = Math.round(Estado.tamano() / 1024);
    var nGrupos = Estado.grupos(true).length;
    var nGastos = Estado.datos.gastos.length;
    var fechaTasas = Divisas.actualizadas();

    cont.innerHTML =
      '<header class="cabecera"><div class="cabecera__titulo"><h1>Ajustes</h1></div></header>' +
      '<div class="contenido">' +

      '<div class="seccion-titulo">Tú</div>' +
      '<div class="tarjeta"><div class="tarjeta__cuerpo">' +
        '<div class="campo mb-0"><label for="aj-nombre">Tu nombre</label>' +
        '<input type="text" id="aj-nombre" value="' + Util.esc(aj.nombrePorDefecto || '') +
          '" placeholder="Cómo te llamas" maxlength="30">' +
        '<div class="pista">Se usa para rellenarlo solo al crear grupos. ' +
        'No se manda a ninguna parte.</div></div>' +
      '</div></div>' +

      '<div class="seccion-titulo">Tasas de cambio</div>' +
      '<div class="tarjeta"><div class="tarjeta__cuerpo">' +
        '<p class="mini">Cada gasto guarda la tasa del día en que se creó, así que ' +
        'actualizar aquí no cambia nada de lo ya apuntado.</p>' +
        '<div class="fila-flex entre mt-2">' +
          '<div><div class="fila__titulo">' +
            (fechaTasas ? 'Actualizadas el ' + Util.fechaLarga(fechaTasas) : 'Valores de fábrica') +
            '</div><div class="fila__sub">Datos del Banco Central Europeo</div></div>' +
          '<button class="btn btn--pequeno btn--primario" data-refrescar>Actualizar</button>' +
        '</div>' +
        '<button class="btn btn--bloque mt-2" data-ver-tasas>Ver y corregir a mano</button>' +
      '</div></div>' +

      '<div class="seccion-titulo">Copias de seguridad</div>' +
      '<div class="tarjeta"><div class="lista">' +
        '<button class="fila" data-exportar><span>💾</span>' +
          '<div class="fila__medio"><div class="fila__titulo">Exportar todo</div>' +
          '<div class="fila__sub">Un archivo con todos tus grupos</div></div></button>' +
        '<button class="fila" data-importar><span>📥</span>' +
          '<div class="fila__medio"><div class="fila__titulo">Importar una copia</div>' +
          '<div class="fila__sub">Se fusiona con lo que ya tienes</div></div></button>' +
      '</div></div>' +

      (Estado.hayRescate()
        ? '<div class="seccion-titulo">Copia de rescate</div>' +
          UI.aviso('Al arrancar no se pudieron leer unos datos guardados. Se apartó una copia tal ' +
            'cual para no perderla. Descárgala y guárdala; si la necesitas, se puede recuperar.' +
            '<div class="fila-flex mt-1"><button class="btn btn--pequeno" data-rescate-bajar>Descargar</button>' +
            '<button class="btn btn--pequeno" data-rescate-olvidar>Ya la tengo, borrarla</button></div>',
            'atencion')
        : '') +
      '<div class="seccion-titulo">Datos guardados</div>' +
      '<div class="tarjeta"><div class="tarjeta__cuerpo">' +
        '<div class="fila-flex entre"><span class="mini">Grupos</span>' +
          '<span class="tabular">' + nGrupos + '</span></div>' +
        '<div class="fila-flex entre"><span class="mini">Gastos</span>' +
          '<span class="tabular">' + nGastos + '</span></div>' +
        '<div class="fila-flex entre"><span class="mini">Espacio usado</span>' +
          '<span class="tabular">' + kb + ' KB</span></div>' +
        '<button class="btn btn--bloque mt-2" data-borrar-todo ' +
          'style="color:var(--negativo)">Borrar todos mis datos</button>' +
      '</div></div>' +

      '<div class="seccion-titulo">Sobre la app</div>' +
      '<div class="tarjeta"><div class="tarjeta__cuerpo">' +
        '<p class="mini">Una app de gastos compartidos que además reparte los tickets ' +
        'artículo por artículo. Todo se guarda en tu dispositivo: no hay servidor, ' +
        'no hay cuentas y no se recoge ningún dato.</p>' +
        '<p class="mini mt-1"><b>Gratis, sin anuncios y sin límites.</b> Siempre.</p>' +
        '<div class="fila-flex mt-2">' +
          '<button class="btn btn--pequeno" data-pruebas>Ver las pruebas del motor</button>' +
        '</div>' +
      '</div></div>' +

      '</div>';

    conectar(cont);
  }

  function conectar(cont) {
    cont.addEventListener('input', function (e) {
      if (e.target.id === 'aj-nombre') {
        Estado.datos.ajustes.nombrePorDefecto = e.target.value.trim();
      }
    });

    cont.addEventListener('change', function (e) {
      if (e.target.id === 'aj-nombre') Estado.guardarAjuste('nombrePorDefecto', e.target.value.trim());
    });

    cont.addEventListener('click', function (e) {
      if (e.target.closest('[data-refrescar]')) return refrescarTasas(e);
      if (e.target.closest('[data-ver-tasas]')) return hojaTasas();
      if (e.target.closest('[data-exportar]')) return Compartir.exportarArchivo();
      if (e.target.closest('[data-importar]')) return Compartir.importarArchivo();
      if (e.target.closest('[data-borrar-todo]')) return borrarTodo();
      if (e.target.closest('[data-rescate-bajar]')) {
        UI.descargar('gastos-rescate-' + Util.hoyISO() + '.txt', Estado.textoRescate(), 'text/plain;charset=utf-8');
        return;
      }
      if (e.target.closest('[data-rescate-olvidar]')) {
        UI.confirmar('Se borra la copia de rescate de este dispositivo.', {
          titulo: 'Borrar la copia de rescate', aceptar: 'Borrar', peligro: true
        }).then(function (si) { if (si) { Estado.olvidarRescate(); App.refrescar(); } });
        return;
      }
      if (e.target.closest('[data-pruebas]')) return window.open('pruebas.html', '_blank');
    });
  }

  function refrescarTasas(e) {
    var btn = e.target.closest('[data-refrescar]');
    btn.disabled = true;
    btn.innerHTML = '<span class="cargando"></span>';
    Divisas.refrescar(function (ok, mensaje) {
      UI.brindis(mensaje, ok ? 'ok' : 'error', 3600);
      App.refrescar();
    });
  }

  function hojaTasas() {
    var base = Estado.divisaPrincipal();

    UI.hoja({
      titulo: 'Tasas de cambio',
      cuerpo: '<p class="mini">Cuántos ' + base + ' vale 1 unidad de cada divisa. ' +
        'Puedes corregir cualquier valor a mano.</p>' +
        '<div class="lista mt-2">' + Divisas.LISTA.filter(function (d) { return d.cod !== base; })
          .map(function (d) {
            return '<div class="fila">' +
              '<span style="font-size:19px">' + d.bandera + '</span>' +
              '<div class="fila__medio"><div class="fila__titulo">' + d.cod + '</div>' +
              '<div class="fila__sub">' + Util.esc(d.nombre) + '</div></div>' +
              '<div class="fila__fin" style="width:112px">' +
                '<input type="text" inputmode="decimal" data-tasa="' + d.cod + '" value="' +
                String(Divisas.tasa(d.cod, base).toFixed(6)).replace('.', ',') +
                '" style="text-align:right">' +
              '</div></div>';
          }).join('') + '</div>',
      acciones: [
        { texto: 'Restaurar', alPulsar: function (h) {
            Divisas.restaurarTasas();
            h.cerrar();
            UI.brindis('Tasas restauradas', 'ok');
            App.refrescar();
          } },
        { texto: 'Guardar', clase: 'btn--primario', alPulsar: function (h, el) {
            var campos = el.querySelectorAll('[data-tasa]');
            var nuevas = Divisas.tasasGuardadas();
            var baseEnEuros = Divisas.tasaEnEuros(base);
            for (var i = 0; i < campos.length; i++) {
              var v = parseFloat(String(campos[i].value).replace(',', '.'));
              if (isFinite(v) && v > 0) {
                // El usuario escribe "cuántos BASE por 1 divisa"; guardamos en euros
                nuevas[campos[i].getAttribute('data-tasa')] = v * baseEnEuros;
              }
            }
            nuevas.EUR = 1;
            Divisas.guardarTasas(nuevas);
            h.cerrar();
            UI.brindis('Tasas guardadas', 'ok');
          } }
      ]
    });
  }

  function borrarTodo() {
    UI.confirmar('Se van a borrar TODOS los grupos, gastos y fotos de este dispositivo.', {
      titulo: 'Borrar todos mis datos',
      detalle: 'Esto no se puede deshacer. Exporta una copia antes si quieres conservar algo.',
      aceptar: 'Sí, borrarlo todo',
      peligro: true
    }).then(function (si) {
      if (!si) return;
      UI.confirmar('Última confirmación: se borra todo.', {
        titulo: '¿De verdad?',
        aceptar: 'Borrar definitivamente',
        peligro: true
      }).then(function (si2) {
        if (!si2) return;
        Estado.borrarTodo();
        UI.brindis('Todo borrado');
        App.ir('#/grupos');
      });
    });
  }

  return { pintar: pintar };
})();
