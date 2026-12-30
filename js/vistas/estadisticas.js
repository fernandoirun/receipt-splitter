/* Resumen del grupo: en qué se va el dinero, quién consume qué y cómo
   evoluciona por meses. */

var VistaEstadisticas = (function () {
  'use strict';

  function pintar(cont, params) {
    var g = Estado.grupo(params.grupoId);
    var gastos = Estado.gastosDe(g.id);
    var soloGastos = gastos.filter(function (x) { return x.tipo !== 'pago'; });

    var html =
      '<header class="cabecera">' +
        '<button class="btn btn--icono" data-atras aria-label="Volver">‹</button>' +
        '<div class="cabecera__titulo"><h1>Resumen</h1>' +
          '<div class="sub">' + Util.esc(g.nombre) + '</div></div>' +
        '<button class="btn btn--icono" data-csv aria-label="Exportar a CSV">📄</button>' +
      '</header>' +
      VistaGrupo.subnav(g.id, 'resumen') +
      '<div class="contenido">';

    if (!soloGastos.length) {
      html += UI.vacio({
        emoji: '📊',
        titulo: 'Aún no hay nada que resumir',
        texto: 'Apunta algún gasto y aquí verás en qué se va el dinero.'
      }) + '</div>';
      cont.innerHTML = html;
      conectar(cont, g);
      return;
    }

    var total = Calculo.totalGastado(soloGastos);
    var porCat = Calculo.totalPorCategoria(g, soloGastos);
    var consumo = Calculo.consumoPorPersona(g, soloGastos);
    var porMes = Calculo.totalPorMes(soloGastos);
    var bal = Estado.balancesDe(g.id);

    html += cabeceraNumeros(g, soloGastos, total);
    html += seccionCategorias(g, porCat, total);
    html += seccionPersonas(g, consumo, bal, total);
    html += seccionMeses(g, porMes);
    html += seccionTickets(g, soloGastos);
    html += '<button class="btn btn--bloque mt-3" data-csv>📄 Exportar a CSV</button>';
    html += '</div>';

    cont.innerHTML = html;
    conectar(cont, g);
  }

  function cabeceraNumeros(g, gastos, total) {
    var media = Math.round(total / gastos.length);
    var porCabeza = g.participantes.length ? Math.round(total / g.participantes.length) : 0;

    return '<div class="saldo-global">' +
      '<div class="saldo-global__etiqueta">Gastado en total</div>' +
      '<div class="importe importe--xl">' + Util.dinero(total, g.divisaBase) + '</div>' +
      '<div class="saldo-global__detalle">' +
        '<div><div class="k">Por cabeza</div><div class="importe">' +
          Util.dinero(porCabeza, g.divisaBase) + '</div></div>' +
        '<div><div class="k">Gasto medio</div><div class="importe">' +
          Util.dinero(media, g.divisaBase) + '</div></div>' +
        '<div><div class="k">Apuntes</div><div class="importe">' + gastos.length + '</div></div>' +
      '</div></div>';
  }

  function seccionCategorias(g, porCat, total) {
    var claves = Object.keys(porCat).sort(function (a, b) { return porCat[b] - porCat[a]; });
    if (!claves.length) return '';

    return '<div class="seccion-titulo">En qué se va</div>' +
      '<div class="tarjeta"><div class="tarjeta__cuerpo">' +
      claves.map(function (id) {
        var c = Categorias.get(id);
        var v = porCat[id];
        var pct = total ? (v / total) : 0;
        return UI.barraDato(
          c.emoji + ' ' + Util.esc(c.nombre) +
            ' <span class="mini">' + (pct * 100).toFixed(0) + ' %</span>',
          Util.dinero(v, g.divisaBase),
          pct,
          c.color
        );
      }).join('') + '</div></div>';
  }

  function seccionPersonas(g, consumo, bal, total) {
    var maximo = 0;
    for (var k in consumo) if (consumo[k] > maximo) maximo = consumo[k];

    return '<div class="seccion-titulo">Quién consume qué</div>' +
      '<div class="tarjeta"><div class="tarjeta__cuerpo">' +
      g.participantes.map(function (p) {
        var v = consumo[p.id] || 0;
        var puesto = bal.pagado[p.id] || 0;
        return UI.barraDato(
          Util.esc(p.nombre) + ' <span class="mini">puso ' +
            Util.dinero(puesto, g.divisaBase) + '</span>',
          Util.dinero(v, g.divisaBase),
          maximo ? v / maximo : 0,
          Util.color(p.id)
        );
      }).join('') +
      '<p class="mini mt-2">«Consumido» es lo que le toca pagar a cada uno; ' +
      '«puso» es el dinero que ha adelantado.</p>' +
      '</div></div>';
  }

  function seccionMeses(g, porMes) {
    var meses = Object.keys(porMes).sort();
    if (meses.length < 2) return '';
    var maximo = 0;
    for (var i = 0; i < meses.length; i++) if (porMes[meses[i]] > maximo) maximo = porMes[meses[i]];

    return '<div class="seccion-titulo">Mes a mes</div>' +
      '<div class="tarjeta"><div class="tarjeta__cuerpo">' +
      meses.reverse().map(function (m) {
        return UI.barraDato(
          Util.mesLargo(m),
          Util.dinero(porMes[m], g.divisaBase),
          maximo ? porMes[m] / maximo : 0,
          'var(--primario)'
        );
      }).join('') + '</div></div>';
  }

  function seccionTickets(g, gastos) {
    var conTicket = gastos.filter(function (x) {
      return x.reparto && x.reparto.modo === 'articulos' && x.ticket && x.ticket.articulos.length;
    });
    if (!conTicket.length) return '';

    var articulos = 0;
    for (var i = 0; i < conTicket.length; i++) articulos += conTicket[i].ticket.articulos.length;

    return '<div class="seccion-titulo">Tickets escaneados</div>' +
      '<div class="tarjeta"><div class="tarjeta__cuerpo">' +
        '<div class="fila-flex">' +
          '<div class="avatar-grupo" style="background:var(--ticket-suave)">🧾</div>' +
          '<div class="crecer">' +
            '<div class="fila__titulo">' + Util.plural(conTicket.length, 'ticket') +
              ' repartidos por artículo</div>' +
            '<div class="fila__sub">' + Util.plural(articulos, 'artículo') +
              ' asignados uno a uno</div>' +
          '</div>' +
        '</div></div></div>';
  }

  function conectar(cont, g) {
    cont.addEventListener('click', function (e) {
      if (e.target.closest('[data-atras]')) return App.ir('#/g/' + g.id);
      if (e.target.closest('[data-csv]')) return Compartir.descargarCSV(g);
      var r = e.target.closest('[data-ruta]');
      if (r) return App.ir(r.getAttribute('data-ruta'));
    });
  }

  return { pintar: pintar };
})();
