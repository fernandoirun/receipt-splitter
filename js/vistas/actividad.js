/* Pestaña de actividad: el histórico de lo que ha pasado en tus grupos,
   igual que las notificaciones de Tricount. */

var VistaActividad = (function () {
  'use strict';

  var ICONOS = {
    gasto_nuevo:       '➕',
    gasto_editado:     '✏️',
    gasto_borrado:     '🗑️',
    pago:              '💸',
    grupo_nuevo:       '🎉',
    grupo_borrado:     '🗑️',
    grupo_archivado:   '📦',
    participante_nuevo:'👋',
    participante_fuera:'👋',
    importado:         '📥'
  };

  function pintar(cont) {
    var lista = Estado.actividad();

    var html =
      '<header class="cabecera">' +
        '<div class="cabecera__titulo"><h1>Actividad</h1></div>' +
        (lista.length ? '<button class="btn btn--icono" data-limpiar aria-label="Limpiar">🧹</button>' : '') +
      '</header>' +
      '<div class="contenido">';

    if (!lista.length) {
      html += UI.vacio({
        emoji: '🔔',
        titulo: 'Nada por aquí todavía',
        texto: 'Cuando apuntes gastos o cambies algo, aparecerá aquí.'
      });
    } else {
      var porDia = Util.agrupar(lista, function (a) {
        var d = new Date(a.ts);
        return d.getFullYear() + '-' +
               (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1) + '-' +
               (d.getDate() < 10 ? '0' : '') + d.getDate();
      });
      var dias = Object.keys(porDia).sort().reverse();

      for (var i = 0; i < dias.length; i++) {
        var etiqueta = dias[i] === Util.hoyISO() ? 'Hoy' : Util.fechaLarga(dias[i]);
        html += '<div class="seccion-titulo">' + etiqueta + '</div>' +
          '<div class="tarjeta"><div class="lista">' +
          porDia[dias[i]].map(fila).join('') + '</div></div>';
      }
    }

    html += '</div>';
    cont.innerHTML = html;

    cont.addEventListener('click', function (e) {
      if (e.target.closest('[data-limpiar]')) {
        UI.confirmar('Se borra el histórico de actividad.', {
          titulo: 'Limpiar la actividad',
          detalle: 'Los gastos y los grupos no se tocan, solo este listado.',
          aceptar: 'Limpiar'
        }).then(function (si) {
          if (si) { Estado.limpiarActividad(); UI.brindis('Actividad limpiada', 'ok'); }
        });
        return;
      }
      var f = e.target.closest('[data-ir]');
      if (f) App.ir(f.getAttribute('data-ir'));
    });
  }

  function fila(a) {
    var g = a.grupoId ? Estado.grupo(a.grupoId) : null;
    var destino = null;
    if (g && a.gastoId && Estado.gasto(a.gastoId)) destino = '#/g/' + g.id + '/gasto/' + a.gastoId;
    else if (g) destino = '#/g/' + g.id;

    var etiqueta = destino ? 'button' : 'div';
    var attr = destino ? ' data-ir="' + destino + '"' : '';

    return '<' + etiqueta + ' class="fila"' + attr + '>' +
      '<div class="avatar-grupo" style="width:34px;height:34px;font-size:17px">' +
        (ICONOS[a.tipo] || '•') + '</div>' +
      '<div class="fila__medio">' +
        '<div class="fila__titulo" style="font-weight:500;white-space:normal">' +
          Util.esc(a.texto) + '</div>' +
        '<div class="fila__sub">' + (g ? Util.esc(g.emoji + ' ' + g.nombre) + ' · ' : '') +
          Util.haceCuanto(a.ts) + '</div>' +
      '</div></' + etiqueta + '>';
  }

  return { pintar: pintar };
})();
