/* =========================================================================
   MODELO DE DATOS
   -------------------------------------------------------------------------
   Igual que en Tricount, un participante es un NOMBRE, no una cuenta.
   No hay registro, no hay contraseñas y nadie es administrador: todos los
   miembros de un grupo pueden añadir, editar y borrar cualquier gasto.
   ========================================================================= */

var Modelo = (function () {
  'use strict';

  var EMOJIS_GRUPO = [
    '🏖️', '🏔️', '🏠', '🍻', '✈️', '🚗', '🎉', '🍕', '⛺', '🎿',
    '🏝️', '🚐', '🎓', '🏢', '💒', '🎂', '🛶', '🏄', '🎪', '🌮',
    '🍣', '🧗', '🚴', '🎣', '🏟️', '🎭', '🌍', '🧳', '🪩', '☕'
  ];

  var MODOS_REPARTO = [
    { id: 'iguales',    nombre: 'A partes iguales', sub: 'Todos pagan lo mismo' },
    { id: 'partes',     nombre: 'Por participaciones', sub: 'Uno cuenta doble, otro simple…' },
    { id: 'porcentaje', nombre: 'Por porcentaje',   sub: 'Reparto en % del total' },
    { id: 'exacto',     nombre: 'Cantidades exactas', sub: 'Tú pones cuánto paga cada uno' },
    { id: 'articulos',  nombre: 'Por artículos',    sub: 'Cada línea del ticket a su dueño' }
  ];

  // ---- Grupo ----------------------------------------------------------

  function crearGrupo(datos) {
    datos = datos || {};
    var nombres = datos.participantes || [];
    var participantes = [];
    for (var i = 0; i < nombres.length; i++) {
      var n = String(nombres[i] || '').trim();
      if (n) participantes.push(crearParticipante(n));
    }
    return {
      id: Util.id('gr'),
      nombre: String(datos.nombre || 'Grupo sin nombre').trim(),
      emoji: datos.emoji || EMOJIS_GRUPO[Math.floor(Math.random() * EMOJIS_GRUPO.length)],
      divisaBase: datos.divisaBase || 'EUR',
      participantes: participantes,
      yo: datos.yo || (participantes[0] ? participantes[0].id : null),
      simplificar: datos.simplificar !== false,   // como el "Simplify debts" de Splitwise
      archivado: false,
      creado: Date.now(),
      actualizado: Date.now(),
      nota: datos.nota || ''
    };
  }

  function crearParticipante(nombre) {
    return {
      id: Util.id('p'),
      nombre: String(nombre || '').trim() || 'Sin nombre',
      creado: Date.now()
    };
  }

  // ---- Gasto ----------------------------------------------------------

  /**
   * Un gasto normal. Todo el dinero va en céntimos enteros.
   * `tasa` es cuántas unidades de la divisa base vale 1 unidad de `divisa`,
   * y se congela el día que se crea el gasto.
   */
  function crearGasto(datos) {
    datos = datos || {};
    return {
      id: datos.id || Util.id('g'),
      grupoId: datos.grupoId || null,
      tipo: 'gasto',
      titulo: String(datos.titulo || '').trim(),
      categoria: datos.categoria || 'otros',
      fecha: datos.fecha || Util.hoyISO(),
      divisa: datos.divisa || 'EUR',
      tasa: datos.tasa === undefined ? 1 : datos.tasa,
      totalCentimos: Math.round(datos.totalCentimos || 0),
      pagadores: datos.pagadores || [],
      reparto: datos.reparto || { modo: 'iguales', participantes: [] },
      ticket: datos.ticket || null,
      imagenId: datos.imagenId || null,
      nota: datos.nota || '',
      creado: datos.creado || Date.now(),
      actualizado: Date.now(),
      creadoPor: datos.creadoPor || null
    };
  }

  /** Un reembolso: alguien le da dinero a otro para saldar cuentas. */
  function crearPago(datos) {
    var g = crearGasto({
      grupoId: datos.grupoId,
      titulo: datos.titulo || 'Reembolso',
      categoria: 'pago',
      fecha: datos.fecha || Util.hoyISO(),
      divisa: datos.divisa || 'EUR',
      tasa: datos.tasa === undefined ? 1 : datos.tasa,
      totalCentimos: Math.round(datos.centimos || 0),
      pagadores: [{ participanteId: datos.de, centimos: Math.round(datos.centimos || 0) }],
      reparto: {
        modo: 'exacto',
        participantes: [datos.a],
        exacto: (function () { var o = {}; o[datos.a] = Math.round(datos.centimos || 0); return o; })()
      },
      nota: datos.nota || ''
    });
    g.tipo = 'pago';
    g.de = datos.de;
    g.a = datos.a;
    return g;
  }

  // ---- Ticket ---------------------------------------------------------

  function crearTicket(datos) {
    datos = datos || {};
    return {
      articulos: datos.articulos || [],
      cargos: datos.cargos || [],
      totalDetectadoCentimos: datos.totalDetectadoCentimos === undefined ? null : datos.totalDetectadoCentimos,
      comercio: datos.comercio || null,
      textoBruto: datos.textoBruto || '',
      motor: datos.motor || null,          // qué OCR lo ha leído
      confianza: datos.confianza === undefined ? null : datos.confianza,
      escaneado: datos.escaneado || Date.now()
    };
  }

  function crearArticulo(datos) {
    datos = datos || {};
    var cantidad = datos.cantidad === undefined ? 1 : Number(datos.cantidad);
    var total = Math.round(datos.totalCentimos || 0);
    return {
      id: datos.id || Util.id('art'),
      nombre: String(datos.nombre || 'Artículo').trim(),
      cantidad: cantidad,
      precioUnitCentimos: datos.precioUnitCentimos !== undefined
        ? Math.round(datos.precioUnitCentimos)
        : (cantidad ? Math.round(total / cantidad) : total),
      totalCentimos: total,
      asignaciones: datos.asignaciones || {},
      dudoso: !!datos.dudoso,
      unidad: datos.unidad || null,
      alcohol: (datos.alcohol === true || datos.alcohol === false) ? datos.alcohol : undefined,
      lineaOriginal: datos.lineaOriginal || null
    };
  }

  function crearCargo(tipo, etiqueta, centimos) {
    return { tipo: tipo, etiqueta: etiqueta, centimos: Math.round(centimos || 0) };
  }

  // ---- Ayudas ---------------------------------------------------------

  function idsDe(grupo) {
    return (grupo.participantes || []).map(function (p) { return p.id; });
  }

  function participante(grupo, id) {
    var l = grupo.participantes || [];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return { id: id, nombre: 'Alguien' };
  }

  function nombre(grupo, id) {
    return participante(grupo, id).nombre;
  }

  /** El nombre de un participante, o "Tú" si eres tú. */
  function nombreCorto(grupo, id) {
    if (grupo.yo && grupo.yo === id) return 'Tú';
    return participante(grupo, id).nombre;
  }

  /** ¿Se puede quitar a alguien del grupo? Solo si no aparece en ningún gasto. */
  function sePuedeQuitar(grupo, gastos, participanteId) {
    for (var i = 0; i < gastos.length; i++) {
      var g = gastos[i];
      var p = g.pagadores || [];
      for (var j = 0; j < p.length; j++) if (p[j].participanteId === participanteId) return false;
      var lista = (g.reparto && g.reparto.participantes) || [];
      if (lista.indexOf(participanteId) >= 0) return false;
    }
    return true;
  }

  /** Un gasto nuevo con valores por defecto sensatos para este grupo. */
  function gastoEnBlanco(grupo, quienSoy) {
    var yo = quienSoy || grupo.yo || (grupo.participantes[0] && grupo.participantes[0].id);
    return crearGasto({
      grupoId: grupo.id,
      divisa: grupo.divisaBase,
      tasa: 1,
      fecha: Util.hoyISO(),
      pagadores: yo ? [{ participanteId: yo, centimos: 0 }] : [],
      reparto: { modo: 'iguales', participantes: idsDe(grupo) },
      creadoPor: yo
    });
  }

  return {
    EMOJIS_GRUPO: EMOJIS_GRUPO,
    MODOS_REPARTO: MODOS_REPARTO,
    crearGrupo: crearGrupo,
    crearParticipante: crearParticipante,
    crearGasto: crearGasto,
    crearPago: crearPago,
    crearTicket: crearTicket,
    crearArticulo: crearArticulo,
    crearCargo: crearCargo,
    idsDe: idsDe,
    participante: participante,
    nombre: nombre,
    nombreCorto: nombreCorto,
    sePuedeQuitar: sePuedeQuitar,
    gastoEnBlanco: gastoEnBlanco
  };
})();
