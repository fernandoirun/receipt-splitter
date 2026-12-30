/* Pantalla de inicio: el saldo global arriba del todo (patrón Splitwise)
   y debajo la lista de grupos (patrón Tricount). */

var VistaGrupos = (function () {
  'use strict';

  function pintar(cont) {
    var lista = Estado.grupos(false);
    var archivados = Estado.grupos(true).filter(function (g) { return g.archivado; });
    var saldo = Estado.saldoGlobal();

    var html =
      '<header class="cabecera">' +
        '<div class="cabecera__titulo"><h1>Mis grupos</h1></div>' +
        '<button class="btn btn--primario btn--pequeno" data-nuevo>+ Nuevo</button>' +
      '</header>' +
      '<div class="contenido">';

    if (!lista.length && !archivados.length) {
      html += bienvenida();
    } else {
      html += tarjetaSaldo(saldo);
      if (lista.length) {
        html += '<div class="seccion-titulo">' + Util.plural(lista.length, 'grupo') + '</div>';
        html += '<div class="tarjeta"><div class="lista">' +
                lista.map(filaGrupo).join('') + '</div></div>';
      } else {
        html += UI.vacio({
          emoji: '🗂️',
          titulo: 'No tienes grupos activos',
          texto: 'Tienes ' + Util.plural(archivados.length, 'grupo archivado') + '.'
        });
      }

      if (archivados.length) {
        html += '<div class="seccion-titulo">Archivados</div>' +
                '<div class="tarjeta"><div class="lista">' +
                archivados.map(filaGrupo).join('') + '</div></div>';
      }

      html += '<p class="mini centro mt-3">Todo se guarda solo en este dispositivo. ' +
              'Sin cuentas, sin anuncios y sin límites.</p>';
    }

    html += '</div>';
    cont.innerHTML = html;
    conectar(cont);
  }

  function bienvenida() {
    return '<div class="vacio">' +
      '<span class="emoji">👛</span>' +
      '<h3>Empecemos</h3>' +
      '<p>Crea un grupo, apunta quién paga qué y la app se encarga de las cuentas.<br>' +
      'Sin registrarte y sin dar ningún dato.</p>' +
      '</div>' +
      '<button class="btn btn--primario btn--bloque btn--grande" data-nuevo>Crear mi primer grupo</button>' +
      '<div class="zona-escaner mt-3">' +
        '<span class="emoji">🧾</span>' +
        '<h3>Y lo que hace distinta a esta app</h3>' +
        '<p>Haz una foto al ticket y se reparte artículo por artículo. ' +
        'Si ocho de diez beben vino, solo pagan el vino esos ocho.</p>' +
      '</div>';
  }

  function tarjetaSaldo(s) {
    var enPaz = s.teDeben === 0 && s.debes === 0;
    var nota = s.gruposEnOtraDivisa
      ? '<div class="mini mt-1">No se cuentan aquí ' +
        Util.plural(s.gruposEnOtraDivisa, 'grupo', 'grupos') + ' con otra divisa: ' +
        'mezclarlos en un solo número sería engañoso.</div>'
      : '';

    if (enPaz) {
      return '<div class="saldo-global">' +
        '<div class="en-paz"><span class="ico">✓</span>' +
        '<span>¡Estáis en paz!</span></div>' +
        '<div class="mini mt-1">No debes nada y no te deben nada.</div>' + nota +
        '</div>';
    }

    var neto = s.neto;
    var clase = neto > 0 ? 'importe--pos' : (neto < 0 ? 'importe--neg' : 'importe--nulo');
    var titular = neto > 0 ? 'En total te deben' : (neto < 0 ? 'En total debes' : 'Estás a cero');

    return '<div class="saldo-global">' +
      '<div class="saldo-global__etiqueta">' + titular + '</div>' +
      '<div class="importe importe--xl ' + clase + '">' +
        Util.dinero(Math.abs(neto), s.divisa) + '</div>' +
      '<div class="saldo-global__detalle">' +
        '<div><div class="k">Te deben</div>' +
          '<div class="importe importe--pos">' + Util.dinero(s.teDeben, s.divisa) + '</div></div>' +
        '<div><div class="k">Debes</div>' +
          '<div class="importe importe--neg">' + Util.dinero(s.debes, s.divisa) + '</div></div>' +
      '</div>' + nota + '</div>';
  }

  function filaGrupo(g) {
    var neto = g.yo ? (Estado.balancesDe(g.id).neto[g.yo] || 0) : 0;
    var nGastos = Estado.gastosDe(g.id).length;

    var derecha;
    if (!g.yo) {
      derecha = '<div class="mini">—</div>';
    } else if (neto === 0) {
      derecha = '<div class="mini">En paz ✓</div>';
    } else {
      derecha = '<div class="importe ' + (neto > 0 ? 'importe--pos' : 'importe--neg') + '">' +
        Util.dinero(Math.abs(neto), g.divisaBase) + '</div>' +
        '<div class="mini">' + (neto > 0 ? 'te deben' : 'debes') + '</div>';
    }

    var sub = Util.plural(g.participantes.length, 'persona') + ' · ' +
              (nGastos ? Util.plural(nGastos, 'gasto') : 'sin gastos');

    return '<button class="fila" data-grupo="' + g.id + '">' +
      '<div class="avatar-grupo">' + Util.esc(g.emoji) + '</div>' +
      '<div class="fila__medio">' +
        '<div class="fila__titulo">' + Util.esc(g.nombre) +
          (g.archivado ? ' <span class="mini">· archivado</span>' : '') + '</div>' +
        '<div class="fila__sub">' + sub + '</div>' +
      '</div>' +
      '<div class="fila__fin">' + derecha + '</div>' +
      '</button>';
  }

  function conectar(cont) {
    cont.addEventListener('click', function (e) {
      if (e.target.closest('[data-nuevo]')) return hojaNuevoGrupo();
      var f = e.target.closest('[data-grupo]');
      if (f) App.ir('#/g/' + f.getAttribute('data-grupo'));
    });
  }

  // ---- Crear un grupo --------------------------------------------------

  function hojaNuevoGrupo() {
    var emojiElegido = Modelo.EMOJIS_GRUPO[Math.floor(Math.random() * Modelo.EMOJIS_GRUPO.length)];
    var nombrePorDefecto = Estado.ajustes().nombrePorDefecto || '';

    var cuerpo =
      '<div class="campo">' +
        '<label for="ng-nombre">¿Cómo se llama el grupo?</label>' +
        '<div class="fila-flex">' +
          '<button type="button" class="avatar-grupo" id="ng-emoji" title="Cambiar emoji">' +
            emojiElegido + '</button>' +
          '<input type="text" id="ng-nombre" class="crecer" placeholder="Viaje a Lisboa" maxlength="40">' +
        '</div>' +
        '<div class="pista">Toca el emoji para cambiarlo.</div>' +
      '</div>' +

      '<div class="campo">' +
        '<label>¿Quiénes sois?</label>' +
        '<div id="ng-personas"></div>' +
        '<div class="fila-flex mt-1">' +
          '<input type="text" id="ng-nueva" class="crecer" placeholder="Añadir a alguien" maxlength="30">' +
          '<button type="button" class="btn btn--pequeno" id="ng-add">Añadir</button>' +
        '</div>' +
        '<div class="pista">El primero de la lista serás tú. Nadie necesita registrarse.</div>' +
      '</div>' +

      '<div class="campo">' +
        '<label for="ng-divisa">Divisa del grupo</label>' +
        '<select id="ng-divisa">' +
          Divisas.LISTA.map(function (d) {
            return '<option value="' + d.cod + '"' + (d.cod === 'EUR' ? ' selected' : '') + '>' +
              d.bandera + ' ' + d.cod + ' — ' + Util.esc(d.nombre) + '</option>';
          }).join('') +
        '</select>' +
        '<div class="pista">Podrás apuntar gastos en otras divisas; se convertirán a esta.</div>' +
      '</div>';

    var personas = nombrePorDefecto ? [nombrePorDefecto] : [];

    UI.hoja({
      titulo: 'Nuevo grupo',
      cuerpo: cuerpo,
      acciones: [
        { texto: 'Cancelar', alPulsar: function (h) { h.cerrar(); } },
        { texto: 'Crear grupo', clase: 'btn--primario', alPulsar: crear }
      ],
      alAbrir: function (el) {
        var inpNombre = el.querySelector('#ng-nombre');
        var inpNueva = el.querySelector('#ng-nueva');
        var btnEmoji = el.querySelector('#ng-emoji');

        setTimeout(function () { inpNombre.focus(); }, 60);

        function pintarPersonas() {
          var c = el.querySelector('#ng-personas');
          if (!personas.length) {
            c.innerHTML = '<div class="mini">Todavía no hay nadie. Empieza por ti.</div>';
            return;
          }
          c.innerHTML = '<div class="chips">' + personas.map(function (n, i) {
            return '<span class="chip" aria-pressed="true">' +
              (i === 0 ? '⭐ ' : '') + Util.esc(n) +
              ' <button type="button" data-quitar="' + i + '" aria-label="Quitar">✕</button></span>';
          }).join('') + '</div>';
        }

        function anadir() {
          var v = inpNueva.value.trim();
          if (!v) return;
          if (personas.length >= 50) { UI.brindis('Máximo 50 personas por grupo', 'error'); return; }
          personas.push(v);
          inpNueva.value = '';
          pintarPersonas();
          inpNueva.focus();
        }

        el.querySelector('#ng-add').addEventListener('click', anadir);
        inpNueva.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); anadir(); }
        });
        el.querySelector('#ng-personas').addEventListener('click', function (e) {
          var b = e.target.closest('[data-quitar]');
          if (!b) return;
          personas.splice(parseInt(b.getAttribute('data-quitar'), 10), 1);
          pintarPersonas();
        });

        btnEmoji.addEventListener('click', function () {
          elegirEmoji(function (em) { emojiElegido = em; btnEmoji.textContent = em; });
        });

        el._datos = function () {
          return {
            nombre: inpNombre.value.trim(),
            emoji: emojiElegido,
            personas: personas,
            divisa: el.querySelector('#ng-divisa').value
          };
        };

        pintarPersonas();
      }
    });

    function crear(h, el) {
      var d = el._datos();
      if (!d.nombre) { UI.brindis('Ponle un nombre al grupo', 'error'); return; }
      if (!d.personas.length) { UI.brindis('Añade al menos a una persona', 'error'); return; }

      var g = Estado.crearGrupo({
        nombre: d.nombre,
        emoji: d.emoji,
        divisaBase: d.divisa,
        participantes: d.personas
      });
      if (!Estado.ajustes().nombrePorDefecto) Estado.guardarAjuste('nombrePorDefecto', d.personas[0]);
      h.cerrar();
      App.ir('#/g/' + g.id);
    }
  }

  function elegirEmoji(alElegir) {
    UI.hoja({
      titulo: 'Elige un emoji',
      cuerpo: '<div class="chips">' + Modelo.EMOJIS_GRUPO.map(function (e) {
        return '<button type="button" class="avatar-grupo" data-em="' + e + '">' + e + '</button>';
      }).join('') + '</div>',
      alAbrir: function (el, h) {
        el.addEventListener('click', function (ev) {
          var b = ev.target.closest('[data-em]');
          if (!b) return;
          alElegir(b.getAttribute('data-em'));
          h.cerrar();
        });
      }
    });
  }

  return { pintar: pintar, hojaNuevoGrupo: hojaNuevoGrupo, elegirEmoji: elegirEmoji };
})();
