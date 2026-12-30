/* Dentro de un grupo: la lista de gastos.
   Debajo, fija, la barra con las dos acciones principales. El botón de
   escanear va en ámbar porque es la función estrella de la app. */

var VistaGrupo = (function () {
  'use strict';

  function pintar(cont, params) {
    var g = Estado.grupo(params.grupoId);
    var gastos = Estado.gastosDe(g.id);
    var bal = Estado.balancesDe(g.id);
    var miNeto = g.yo ? (bal.neto[g.yo] || 0) : 0;

    var html =
      cabecera(g) +
      subnav(g.id, 'gastos') +
      '<div class="contenido contenido--con-barra">' +
        resumenPropio(g, miNeto, gastos.length);

    if (!gastos.length) {
      html += '<div class="zona-escaner mt-2">' +
        '<span class="emoji">🧾</span>' +
        '<h3>Empieza por un ticket</h3>' +
        '<p>Hazle una foto y la app separa los artículos para que cada uno pague lo suyo.</p>' +
        '<button class="btn btn--ticket" data-escanear>Escanear un ticket</button>' +
        '</div>' +
        '<p class="centro mt-2 mini">…o apunta un gasto a mano con el botón de abajo.</p>';
    } else {
      html += listaGastos(g, gastos);
    }

    html += '</div>' + barraAcciones();

    cont.innerHTML = html;
    conectar(cont, g);
  }

  function cabecera(g) {
    return '<header class="cabecera">' +
      '<button class="btn btn--icono" data-atras aria-label="Volver">‹</button>' +
      '<div class="avatar-grupo" style="width:38px;height:38px;font-size:20px">' + Util.esc(g.emoji) + '</div>' +
      '<div class="cabecera__titulo">' +
        '<h1 class="truncar">' + Util.esc(g.nombre) + '</h1>' +
        '<div class="sub">' + Util.plural(g.participantes.length, 'persona') +
          ' · ' + g.divisaBase + '</div>' +
      '</div>' +
      '<button class="btn btn--icono" data-menu aria-label="Opciones">⋯</button>' +
      '</header>';
  }

  function subnav(grupoId, activa) {
    var t = [
      { id: 'gastos',   nombre: 'Gastos',   ruta: '#/g/' + grupoId },
      { id: 'balances', nombre: 'Balances', ruta: '#/g/' + grupoId + '/balances' },
      { id: 'resumen',  nombre: 'Resumen',  ruta: '#/g/' + grupoId + '/resumen' }
    ];
    return '<div style="padding:12px 16px 0;background:var(--superficie);' +
      'border-bottom:1px solid var(--linea)">' +
      '<div class="segmentado" style="margin-bottom:12px">' +
      t.map(function (x) {
        return '<button type="button" data-ruta="' + x.ruta + '" aria-pressed="' +
          (x.id === activa) + '">' + x.nombre + '</button>';
      }).join('') + '</div></div>';
  }

  function resumenPropio(g, neto, nGastos) {
    if (!nGastos) return '';
    var total = Calculo.totalGastado(Estado.gastosDe(g.id));

    var linea;
    if (!g.yo) {
      linea = '<div class="mini">Marca quién eres tú en el menú ⋯ para ver tu saldo.</div>';
    } else if (neto === 0) {
      linea = '<div class="en-paz"><span class="ico">✓</span><span>Estás en paz</span></div>';
    } else {
      linea = '<div class="saldo-global__etiqueta">' +
        (neto > 0 ? 'Te deben' : 'Debes') + '</div>' +
        '<div class="importe importe--l ' + (neto > 0 ? 'importe--pos' : 'importe--neg') + '">' +
        Util.dinero(Math.abs(neto), g.divisaBase) + '</div>';
    }

    return '<div class="saldo-global">' + linea +
      '<div class="saldo-global__detalle">' +
        '<div><div class="k">Gastado en total</div><div class="importe">' +
          Util.dinero(total, g.divisaBase) + '</div></div>' +
        '<div><div class="k">Apuntes</div><div class="importe">' + nGastos + '</div></div>' +
      '</div></div>';
  }

  function listaGastos(g, gastos) {
    var porMes = Util.agrupar(gastos, function (x) { return String(x.fecha).slice(0, 7); });
    var meses = Object.keys(porMes).sort().reverse();
    var html = '';

    for (var i = 0; i < meses.length; i++) {
      var delMes = porMes[meses[i]];
      var totalMes = Calculo.totalGastado(delMes);
      html += '<div class="seccion-titulo fila-flex entre">' +
        '<span>' + Util.mesLargo(meses[i]) + '</span>' +
        '<span class="tabular">' + Util.dinero(totalMes, g.divisaBase) + '</span></div>';
      html += '<div class="tarjeta"><div class="lista">' +
        delMes.map(function (x) { return filaGasto(g, x); }).join('') + '</div></div>';
    }
    return html;
  }

  function filaGasto(g, x) {
    if (x.tipo === 'pago') {
      return '<button class="fila" data-gasto="' + x.id + '">' +
        '<div class="avatar-grupo" style="width:38px;height:38px;font-size:19px;' +
          'background:var(--positivo-suave)">💸</div>' +
        '<div class="fila__medio">' +
          '<div class="fila__titulo">' + Util.esc(Modelo.nombreCorto(g, x.de)) +
            ' → ' + Util.esc(Modelo.nombreCorto(g, x.a)) + '</div>' +
          '<div class="fila__sub">Reembolso · ' + Util.fechaCorta(x.fecha) + '</div>' +
        '</div>' +
        '<div class="fila__fin"><div class="importe importe--pos">' +
          Util.dinero(x.totalCentimos, x.divisa) + '</div></div>' +
        '</button>';
    }

    var cat = Categorias.get(x.categoria);
    var quienes = (x.pagadores || []).map(function (p) { return Modelo.nombreCorto(g, p.participanteId); });
    var sub = Util.listaY(quienes) + ' · ' + Util.fechaCorta(x.fecha);

    var esTicket = x.reparto && x.reparto.modo === 'articulos';
    if (esTicket) {
      var n = (x.ticket && x.ticket.articulos) ? x.ticket.articulos.length : 0;
      sub += ' · 🧾 ' + Util.plural(n, 'artículo');
    }

    // Cuánto te toca a ti de este gasto
    var extra = '';
    if (g.yo) {
      var enBase = Calculo.gastoEnBase(x, Modelo.idsDe(g));
      var mio = (enBase.pagado[g.yo] || 0) - (enBase.debido[g.yo] || 0);
      if (mio !== 0) {
        extra = '<div class="mini ' + (mio > 0 ? 'importe--pos' : 'importe--neg') + '">' +
          (mio > 0 ? 'prestaste ' : 'te toca ') +
          Util.dinero(Math.abs(mio), g.divisaBase) + '</div>';
      }
    }

    var divisaDistinta = x.divisa !== g.divisaBase
      ? '<div class="mini">= ' + Util.dinero(Calculo.convertir(x.totalCentimos, x.tasa), g.divisaBase) + '</div>'
      : '';

    return '<button class="fila" data-gasto="' + x.id + '">' +
      '<div class="avatar-grupo" style="width:38px;height:38px;font-size:19px">' + cat.emoji + '</div>' +
      '<div class="fila__medio">' +
        '<div class="fila__titulo">' + Util.esc(x.titulo || cat.nombre) + '</div>' +
        '<div class="fila__sub">' + Util.esc(sub) + '</div>' +
      '</div>' +
      '<div class="fila__fin">' +
        '<div class="importe">' + Util.dinero(x.totalCentimos, x.divisa) + '</div>' +
        (divisaDistinta || extra) +
      '</div></button>';
  }

  function barraAcciones() {
    return '<div class="barra-accion">' +
      '<div class="fila-flex">' +
        '<button class="btn btn--ticket crecer btn--grande" data-escanear>🧾 Escanear ticket</button>' +
        '<button class="btn btn--primario btn--grande" data-nuevo-gasto>+</button>' +
      '</div></div>';
  }

  // ---- Eventos ---------------------------------------------------------

  function conectar(cont, g) {
    cont.addEventListener('click', function (e) {
      if (e.target.closest('[data-atras]')) return App.ir('#/grupos');
      if (e.target.closest('[data-menu]')) return menuGrupo(g);
      if (e.target.closest('[data-escanear]')) return App.ir('#/g/' + g.id + '/escanear');
      if (e.target.closest('[data-nuevo-gasto]')) return App.ir('#/g/' + g.id + '/nuevo');

      var r = e.target.closest('[data-ruta]');
      if (r) return App.ir(r.getAttribute('data-ruta'));

      var f = e.target.closest('[data-gasto]');
      if (f) return App.ir('#/g/' + g.id + '/gasto/' + f.getAttribute('data-gasto'));
    });
  }

  // ---- Menú del grupo --------------------------------------------------

  function menuGrupo(g) {
    UI.hoja({
      titulo: g.emoji + ' ' + g.nombre,
      cuerpo:
        '<div class="lista">' +
        '<button class="fila" data-op="compartir"><span>🔗</span>' +
          '<div class="fila__medio"><div class="fila__titulo">Compartir el grupo</div>' +
          '<div class="fila__sub">Por enlace o código QR</div></div></button>' +
        '<button class="fila" data-op="personas"><span>👥</span>' +
          '<div class="fila__medio"><div class="fila__titulo">Personas</div>' +
          '<div class="fila__sub">' + Util.plural(g.participantes.length, 'persona') +
          (g.yo ? ' · tú eres ' + Util.esc(Modelo.nombre(g, g.yo)) : ' · no has dicho quién eres') +
          '</div></div></button>' +
        '<button class="fila" data-op="editar"><span>✏️</span>' +
          '<div class="fila__medio"><div class="fila__titulo">Nombre y emoji</div></div></button>' +
        '<button class="fila" data-op="simplificar"><span>🪄</span>' +
          '<div class="fila__medio"><div class="fila__titulo">Simplificar deudas</div>' +
          '<div class="fila__sub">' + (g.simplificar ? 'Activado' : 'Desactivado') +
          ' · menos transferencias</div></div></button>' +
        '<button class="fila" data-op="csv"><span>📄</span>' +
          '<div class="fila__medio"><div class="fila__titulo">Exportar a CSV</div>' +
          '<div class="fila__sub">Para abrirlo en Excel</div></div></button>' +
        '<button class="fila" data-op="archivar"><span>📦</span>' +
          '<div class="fila__medio"><div class="fila__titulo">' +
          (g.archivado ? 'Sacar del archivo' : 'Archivar grupo') + '</div></div></button>' +
        '<button class="fila" data-op="borrar"><span>🗑️</span>' +
          '<div class="fila__medio"><div class="fila__titulo importe--neg">Borrar el grupo</div>' +
          '<div class="fila__sub">Se pierde todo lo apuntado</div></div></button>' +
        '</div>',
      alAbrir: function (el, h) {
        el.addEventListener('click', function (e) {
          var b = e.target.closest('[data-op]');
          if (!b) return;
          var op = b.getAttribute('data-op');
          h.cerrar();
          setTimeout(function () { ejecutar(op, g); }, 60);
        });
      }
    });
  }

  function ejecutar(op, g) {
    if (op === 'compartir') return Compartir.hojaCompartir(g);
    if (op === 'personas') return hojaPersonas(g);
    if (op === 'editar') return hojaEditar(g);
    if (op === 'csv') return Compartir.descargarCSV(g);

    if (op === 'simplificar') {
      g.simplificar = !g.simplificar;
      Estado.guardarGrupo(g);
      UI.brindis(g.simplificar ? 'Deudas simplificadas' : 'Deudas sin simplificar', 'ok');
      return;
    }

    if (op === 'archivar') {
      Estado.archivarGrupo(g.id, !g.archivado);
      UI.brindis(g.archivado ? 'Grupo recuperado' : 'Grupo archivado', 'ok');
      if (!g.archivado) App.ir('#/grupos');
      return;
    }

    if (op === 'borrar') {
      UI.confirmar('Se va a borrar «' + g.nombre + '» con todos sus gastos.', {
        titulo: 'Borrar el grupo',
        detalle: 'Esto no se puede deshacer. Si quieres conservarlo, exporta antes una copia.',
        aceptar: 'Sí, borrar',
        peligro: true
      }).then(function (si) {
        if (!si) return;
        Estado.borrarGrupo(g.id);
        UI.brindis('Grupo borrado');
        App.ir('#/grupos');
      });
    }
  }

  // ---- Personas del grupo ----------------------------------------------

  function hojaPersonas(g) {
    function cuerpo() {
      var gastos = Estado.gastosDe(g.id);
      return '<div class="lista">' + g.participantes.map(function (p) {
        var quitable = Modelo.sePuedeQuitar(g, gastos, p.id);
        return '<div class="fila">' + Util.avatar(p) +
          '<div class="fila__medio"><div class="fila__titulo">' + Util.esc(p.nombre) +
            (g.yo === p.id ? ' <span class="chip" aria-pressed="true">Tú</span>' : '') + '</div>' +
            '<div class="fila__sub">' + (quitable ? 'Sin gastos todavía' : 'Aparece en algún gasto') +
            '</div></div>' +
          '<div class="fila__fin fila-flex">' +
            (g.yo === p.id ? '' : '<button class="btn btn--pequeno" data-soy="' + p.id + '">Soy yo</button>') +
            (quitable ? '<button class="btn btn--icono" data-quitar="' + p.id +
              '" aria-label="Quitar">✕</button>' : '') +
          '</div></div>';
      }).join('') + '</div>' +
      '<div class="fila-flex mt-2">' +
        '<input type="text" id="hp-nueva" class="crecer" placeholder="Añadir a alguien" maxlength="30">' +
        '<button class="btn btn--primario btn--pequeno" id="hp-add">Añadir</button>' +
      '</div>' +
      '<div class="pista mt-1">Solo se puede quitar a quien no aparezca en ningún gasto. ' +
      'Es la forma de no descuadrar cuentas ya hechas.</div>';
    }

    var h = UI.hoja({
      titulo: 'Personas',
      cuerpo: cuerpo(),
      alAbrir: function (el) {
        function repintar() { el.querySelector('.hoja__cuerpo').innerHTML = cuerpo(); }

        el.addEventListener('click', function (e) {
          var soy = e.target.closest('[data-soy]');
          if (soy) {
            g.yo = soy.getAttribute('data-soy');
            Estado.guardarGrupo(g);
            UI.brindis('Ahora eres ' + Modelo.nombre(g, g.yo), 'ok');
            repintar();
            return;
          }
          var q = e.target.closest('[data-quitar]');
          if (q) {
            if (g.participantes.length <= 1) {
              UI.brindis('Tiene que quedar al menos una persona', 'error');
              return;
            }
            Estado.quitarParticipante(g.id, q.getAttribute('data-quitar'));
            repintar();
            return;
          }
          if (e.target.closest('#hp-add')) {
            var inp = el.querySelector('#hp-nueva');
            var v = inp.value.trim();
            if (!v) return;
            Estado.anadirParticipante(g.id, v);
            repintar();
            setTimeout(function () {
              var nuevo = el.querySelector('#hp-nueva');
              if (nuevo) nuevo.focus();
            }, 30);
          }
        });

        el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && e.target.id === 'hp-nueva') {
            e.preventDefault();
            var v = e.target.value.trim();
            if (!v) return;
            Estado.anadirParticipante(g.id, v);
            el.querySelector('.hoja__cuerpo').innerHTML = cuerpo();
            setTimeout(function () {
              var nuevo = el.querySelector('#hp-nueva');
              if (nuevo) nuevo.focus();
            }, 30);
          }
        });
      }
    });
  }

  function hojaEditar(g) {
    var emoji = g.emoji;
    // Con gastos ya apuntados, cambiar la divisa del grupo haría que 30 €
    // pasaran a contar como 30 $ sin decir nada. Se bloquea.
    var hayGastos = Estado.gastosDe(g.id).length > 0;
    UI.hoja({
      titulo: 'Editar el grupo',
      cuerpo:
        '<div class="campo"><label for="he-nombre">Nombre</label>' +
        '<div class="fila-flex">' +
          '<button type="button" class="avatar-grupo" id="he-emoji">' + Util.esc(emoji) + '</button>' +
          '<input type="text" id="he-nombre" class="crecer" value="' + Util.esc(g.nombre) + '" maxlength="40">' +
        '</div></div>' +
        '<div class="campo"><label for="he-divisa">Divisa del grupo</label>' +
        '<select id="he-divisa"' + (hayGastos ? ' disabled' : '') + '>' + Divisas.LISTA.map(function (d) {
          return '<option value="' + d.cod + '"' + (d.cod === g.divisaBase ? ' selected' : '') + '>' +
            d.bandera + ' ' + d.cod + ' — ' + Util.esc(d.nombre) + '</option>';
        }).join('') + '</select>' +
        '<div class="pista">' + (hayGastos
          ? 'No se puede cambiar porque ya hay gastos: los importes apuntados cambiarían de valor. ' +
            'Los gastos en otras divisas se pueden apuntar igualmente, cada uno con su tasa.'
          : 'Los gastos en otras divisas se convierten a esta, con la tasa del día en que se apuntan.') +
        '</div></div>',
      acciones: [
        { texto: 'Cancelar', alPulsar: function (h) { h.cerrar(); } },
        {
          texto: 'Guardar', clase: 'btn--primario',
          alPulsar: function (h, el) {
            var n = el.querySelector('#he-nombre').value.trim();
            if (!n) { UI.brindis('El nombre no puede estar vacío', 'error'); return; }
            g.nombre = n;
            g.emoji = emoji;
            if (!hayGastos) g.divisaBase = el.querySelector('#he-divisa').value;
            Estado.guardarGrupo(g);
            h.cerrar();
            UI.brindis('Guardado', 'ok');
          }
        }
      ],
      alAbrir: function (el) {
        el.querySelector('#he-emoji').addEventListener('click', function () {
          VistaGrupos.elegirEmoji(function (em) {
            emoji = em;
            el.querySelector('#he-emoji').textContent = em;
          });
        });
      }
    });
  }

  return { pintar: pintar, subnav: subnav, filaGasto: filaGasto };
})();
