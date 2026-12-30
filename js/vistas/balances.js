/* Balances y liquidación.
   El saldo de cada uno arriba y, debajo, la propuesta de pagos para quedar
   en paz con el menor número de transferencias (el «Simplify debts» de
   Splitwise). Se puede desactivar para ver las deudas reales entre pares. */

var VistaBalances = (function () {
  'use strict';

  function pintar(cont, params) {
    var g = Estado.grupo(params.grupoId);
    var gastos = Estado.gastosDe(g.id);
    var bal = Estado.balancesDe(g.id);

    var pagos = g.simplificar
      ? Calculo.liquidar(bal.neto)
      : Calculo.deudasDirectas(g, gastos);

    var enPaz = pagos.length === 0;

    var html =
      '<header class="cabecera">' +
        '<button class="btn btn--icono" data-atras aria-label="Volver">‹</button>' +
        '<div class="cabecera__titulo"><h1>Balances</h1>' +
          '<div class="sub">' + Util.esc(g.nombre) + '</div></div>' +
      '</header>' +
      VistaGrupo.subnav(g.id, 'balances') +
      '<div class="contenido">';

    if (!gastos.length) {
      html += UI.vacio({
        emoji: '⚖️',
        titulo: 'Todavía no hay nada que repartir',
        texto: 'Cuando apuntéis el primer gasto, aquí saldrá quién debe qué.'
      });
      html += '</div>';
      cont.innerHTML = html;
      conectar(cont, g);
      return;
    }

    // ---- Saldo de cada uno ----
    html += '<div class="seccion-titulo">Saldo de cada uno</div>' +
      '<div class="tarjeta"><div class="lista">' +
      g.participantes.map(function (p) {
        var n = bal.neto[p.id] || 0;
        var etiqueta = n > 0 ? 'le deben' : (n < 0 ? 'debe' : 'en paz');
        var clase = n > 0 ? 'importe--pos' : (n < 0 ? 'importe--neg' : 'importe--nulo');
        return '<div class="fila">' + Util.avatar(p) +
          '<div class="fila__medio">' +
            '<div class="fila__titulo">' + Util.esc(p.nombre) +
              (g.yo === p.id ? ' <span class="mini">(tú)</span>' : '') + '</div>' +
            '<div class="fila__sub">Ha puesto ' + Util.dinero(bal.pagado[p.id] || 0, g.divisaBase) +
              ' · ha consumido ' + Util.dinero(bal.debido[p.id] || 0, g.divisaBase) + '</div>' +
          '</div>' +
          '<div class="fila__fin">' +
            '<div class="importe ' + clase + '">' +
              (n === 0 ? '—' : Util.dinero(Math.abs(n), g.divisaBase)) + '</div>' +
            '<div class="mini">' + etiqueta + '</div>' +
          '</div></div>';
      }).join('') + '</div></div>';

    // ---- Cómo saldar ----
    html += '<div class="seccion-titulo fila-flex entre">' +
      '<span>Cómo quedar en paz</span>' +
      '<button class="btn btn--pequeno" data-cambiar-modo>' +
        (g.simplificar ? '🪄 Simplificado' : '↔️ Deudas reales') + '</button>' +
      '</div>';

    if (enPaz) {
      html += '<div class="tarjeta"><div class="tarjeta__cuerpo centro">' +
        '<div class="en-paz" style="justify-content:center">' +
          '<span class="ico">✓</span><span>¡Estáis en paz!</span></div>' +
        '<p class="mini mt-1">Nadie debe nada a nadie. Buen trabajo.</p>' +
        '</div></div>';
    } else {
      html += '<div class="tarjeta"><div class="lista">' +
        pagos.map(function (p, i) {
          return '<div class="fila">' +
            '<div class="fila-flex" style="gap:4px">' +
              Util.avatar(Modelo.participante(g, p.de), 'avatar--s') +
              '<span class="mini">→</span>' +
              Util.avatar(Modelo.participante(g, p.a), 'avatar--s') +
            '</div>' +
            '<div class="fila__medio">' +
              '<div class="fila__titulo">' + Util.esc(fraseDePago(g, p)) + '</div>' +
              '<div class="fila__sub importe">' + Util.dinero(p.centimos, g.divisaBase) + '</div>' +
            '</div>' +
            '<div class="fila__fin">' +
              '<button class="btn btn--pequeno btn--primario" data-liquidar="' + i + '">Pagado</button>' +
            '</div></div>';
        }).join('') + '</div></div>';

      html += '<p class="mini mt-2">' + (g.simplificar
        ? Util.plural(pagos.length, 'transferencia') + ' y todos a cero. ' +
          'Se han acortado las deudas en cadena para que haya que hacer menos pagos.'
        : 'Cada uno le paga a quien puso el dinero. Activa «Simplificado» para reducir el número de pagos.') +
        '</p>';
    }

    html += '<button class="btn btn--bloque mt-3" data-reembolso>Apuntar un reembolso a mano</button>';
    html += '</div>';

    cont.innerHTML = html;
    conectar(cont, g, pagos);
  }

  /** «Carla te paga» suena bien; «Carla paga a Tú», no. */
  function fraseDePago(g, p) {
    if (g.yo && p.de === g.yo) return 'Pagas a ' + Modelo.nombre(g, p.a);
    if (g.yo && p.a === g.yo) return Modelo.nombre(g, p.de) + ' te paga';
    return Modelo.nombre(g, p.de) + ' paga a ' + Modelo.nombre(g, p.a);
  }

  function conectar(cont, g, pagos) {
    cont.addEventListener('click', function (e) {
      if (e.target.closest('[data-atras]')) return App.ir('#/g/' + g.id);

      var r = e.target.closest('[data-ruta]');
      if (r) return App.ir(r.getAttribute('data-ruta'));

      if (e.target.closest('[data-cambiar-modo]')) {
        g.simplificar = !g.simplificar;
        Estado.guardarGrupo(g);
        UI.brindis(g.simplificar
          ? 'Deudas simplificadas: menos transferencias'
          : 'Deudas reales: cada uno paga a quien puso el dinero', 'ok', 3200);
        return;
      }

      var liq = e.target.closest('[data-liquidar]');
      if (liq && pagos) {
        var p = pagos[parseInt(liq.getAttribute('data-liquidar'), 10)];
        if (p) hojaLiquidar(g, p);
        return;
      }

      if (e.target.closest('[data-reembolso]')) return hojaLiquidar(g, null);
    });
  }

  // ---- Apuntar un reembolso --------------------------------------------

  function hojaLiquidar(g, propuesta) {
    var de = propuesta ? propuesta.de : (g.yo || g.participantes[0].id);
    var a = propuesta ? propuesta.a : null;
    var centimos = propuesta ? propuesta.centimos : 0;

    if (!a) {
      for (var i = 0; i < g.participantes.length; i++) {
        if (g.participantes[i].id !== de) { a = g.participantes[i].id; break; }
      }
    }

    function cuerpo() {
      return '<div class="campo"><label>Quién paga</label>' +
        '<div class="chips">' + g.participantes.map(function (p) {
          return '<button type="button" class="chip" data-de="' + p.id + '" aria-pressed="' +
            (p.id === de) + '">' + Util.esc(Modelo.nombreCorto(g, p.id)) + '</button>';
        }).join('') + '</div></div>' +

        '<div class="campo"><label>A quién</label>' +
        '<div class="chips">' + g.participantes.map(function (p) {
          return '<button type="button" class="chip" data-a="' + p.id + '" aria-pressed="' +
            (p.id === a) + '"' + (p.id === de ? ' disabled style="opacity:.35"' : '') + '>' +
            Util.esc(Modelo.nombreCorto(g, p.id)) + '</button>';
        }).join('') + '</div></div>' +

        '<div class="campo"><label for="hl-importe">Cuánto</label>' +
        '<div class="campo-importe">' +
          '<input type="text" inputmode="decimal" id="hl-importe" value="' +
            (centimos ? Util.dineroPlano(centimos) : '') + '" placeholder="0,00">' +
          '<span class="btn" style="pointer-events:none">' + g.divisaBase + '</span>' +
        '</div></div>' +

        '<div class="campo"><label for="hl-fecha">Fecha</label>' +
        '<input type="date" id="hl-fecha" value="' + Util.hoyISO() + '"></div>';
    }

    UI.hoja({
      titulo: 'Apuntar un reembolso',
      cuerpo: cuerpo(),
      acciones: [
        { texto: 'Cancelar', alPulsar: function (h) { h.cerrar(); } },
        {
          texto: 'Apuntar', clase: 'btn--primario',
          alPulsar: function (h, el) {
            var imp = Util.aCentimos(el.querySelector('#hl-importe').value);
            if (!imp) { UI.brindis('Pon un importe', 'error'); return; }
            if (de === a) { UI.brindis('No puedes pagarte a ti mismo', 'error'); return; }

            var pago = Modelo.crearPago({
              grupoId: g.id,
              de: de, a: a,
              centimos: imp,
              divisa: g.divisaBase,
              tasa: 1,
              fecha: el.querySelector('#hl-fecha').value || Util.hoyISO(),
              titulo: Modelo.nombre(g, de) + ' → ' + Modelo.nombre(g, a)
            });
            Estado.guardarGasto(pago);
            h.cerrar();
            UI.brindis('Reembolso apuntado', 'ok');
          }
        }
      ],
      alAbrir: function (el) {
        el.addEventListener('click', function (e) {
          var bDe = e.target.closest('[data-de]');
          var bA = e.target.closest('[data-a]');
          if (!bDe && !bA) return;
          if (bDe) { de = bDe.getAttribute('data-de'); if (a === de) a = null; }
          if (bA) a = bA.getAttribute('data-a');
          if (!a) {
            for (var i = 0; i < g.participantes.length; i++) {
              if (g.participantes[i].id !== de) { a = g.participantes[i].id; break; }
            }
          }
          var imp = el.querySelector('#hl-importe').value;
          var fec = el.querySelector('#hl-fecha').value;
          el.querySelector('.hoja__cuerpo').innerHTML = cuerpo();
          el.querySelector('#hl-importe').value = imp;
          el.querySelector('#hl-fecha').value = fec;
        });
      }
    });
  }

  return { pintar: pintar, hojaLiquidar: hojaLiquidar };
})();
