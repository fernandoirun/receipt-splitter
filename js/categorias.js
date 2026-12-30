/* Categorías de gasto. Emoji en vez de iconos, como hace Tricount:
   son universales, no hay que descargarlos y se ven igual en todas partes. */

var Categorias = (function () {
  'use strict';

  var LISTA = [
    { id: 'comida',      nombre: 'Comida y bebida', emoji: '🍽️', color: '#E8820C' },
    { id: 'super',       nombre: 'Supermercado',    emoji: '🛒', color: '#0FA47F' },
    { id: 'alojamiento', nombre: 'Alojamiento',     emoji: '🏠', color: '#5B4DF5' },
    { id: 'transporte',  nombre: 'Transporte',      emoji: '🚗', color: '#0E86D4' },
    { id: 'viaje',       nombre: 'Viajes',          emoji: '✈️', color: '#1B9AAA' },
    { id: 'ocio',        nombre: 'Ocio',            emoji: '🎉', color: '#D63384' },
    { id: 'compras',     nombre: 'Compras',         emoji: '🛍️', color: '#8B4BD6' },
    { id: 'servicios',   nombre: 'Facturas y casa', emoji: '💡', color: '#C2410C' },
    { id: 'salud',       nombre: 'Salud',           emoji: '💊', color: '#F0455B' },
    { id: 'regalos',     nombre: 'Regalos',         emoji: '🎁', color: '#B45309' },
    { id: 'otros',       nombre: 'Otros',           emoji: '📦', color: '#5A6472' },
    { id: 'pago',        nombre: 'Reembolso',       emoji: '💸', color: '#0FA47F' }
  ];

  var MAPA = {};
  for (var i = 0; i < LISTA.length; i++) MAPA[LISTA[i].id] = LISTA[i];

  /** Las que se ofrecen al crear un gasto (el reembolso no se elige a mano). */
  function elegibles() {
    return LISTA.filter(function (c) { return c.id !== 'pago'; });
  }

  /** ¿Es una categoría de verdad? Con hasOwnProperty: «constructor» o
      «__proto__» no lo son, aunque cualquier objeto los «tenga». */
  function existe(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(MAPA, id);
  }

  function get(id) {
    return existe(id) ? MAPA[id] : MAPA.otros;
  }

  /**
   * Adivina la categoría a partir del título o del nombre del comercio.
   * Sirve para que el escáner rellene la categoría solo.
   */
  var PISTAS = [
    ['super',       ['mercadona', 'carrefour', 'lidl', 'supermercados dia', 'dia market', 'alcampo', 'eroski', 'consum',
                     'supermercado', 'hipercor', 'aldi', 'ahorramas', 'super', 'fruteria',
                     'carniceria', 'panaderia', 'compra']],
    ['comida',      ['restaurante', 'bar', 'cafeteria', 'cafe', 'pizzeria', 'burger', 'cena',
                     'comida', 'almuerzo', 'desayuno', 'tapas', 'menu', 'taberna', 'asador',
                     'mesón', 'meson', 'sushi', 'kebab', 'mcdonald', 'telepizza', 'glovo',
                     'just eat', 'uber eats', 'copas', 'cerveza', 'cervecería', 'cerveceria']],
    ['transporte',  ['gasolina', 'repsol', 'cepsa', 'bp', 'shell', 'taxi', 'uber', 'cabify',
                     'bolt', 'renfe', 'metro', 'autobus', 'autobús', 'peaje', 'parking',
                     'aparcamiento', 'blablacar', 'alsa', 'combustible', 'gasoil']],
    ['alojamiento', ['hotel', 'hostal', 'airbnb', 'booking', 'apartamento', 'camping',
                     'albergue', 'alquiler', 'casa rural', 'pension', 'pensión']],
    ['viaje',       ['vuelo', 'ryanair', 'vueling', 'iberia', 'easyjet', 'billete', 'avion',
                     'avión', 'equipaje', 'aeropuerto']],
    ['ocio',        ['cine', 'entrada', 'concierto', 'museo', 'teatro', 'discoteca', 'spotify',
                     'netflix', 'padel', 'pádel', 'gimnasio', 'excursion', 'excursión',
                     'festival', 'espectaculo', 'espectáculo']],
    ['servicios',   ['recibo de la luz', 'factura de la luz', 'recibo luz', 'factura luz', 'recibo del agua', 'factura del agua', 'butano', 'gas natural', 'internet', 'fibra', 'movil', 'móvil', 'telefono',
                     'teléfono', 'endesa', 'iberdrola', 'naturgy', 'movistar', 'vodafone',
                     'orange', 'comunidad', 'seguro', 'factura']],
    ['salud',       ['farmacia', 'medico', 'médico', 'dentista', 'clinica', 'clínica',
                     'hospital', 'optica', 'óptica', 'fisio']],
    ['compras',     ['zara', 'decathlon', 'primark', 'amazon', 'ikea', 'mediamarkt', 'fnac',
                     'corte ingles', 'corte inglés', 'ropa', 'leroy']],
    ['regalos',     ['regalo', 'cumpleaños', 'cumpleanos', 'flores', 'detalle']]
  ];

  // Por palabra entera: con subcadenas, «Menú del día con Ana» acababa en
  // Supermercado (por «dia»), y «Agua y hielo» en Facturas (por «agua»).
  var cacheRe = {};
  function palabraEn(palabra, texto) {
    var p = Util.normalizar(palabra).trim();
    if (!p) return false;
    if (!cacheRe[p]) {
      cacheRe[p] = new RegExp('(^|[^a-z0-9])' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])');
    }
    return cacheRe[p].test(texto);
  }

  function adivinar(texto) {
    var t = Util.normalizar(texto || '');
    if (!t) return 'otros';
    for (var i = 0; i < PISTAS.length; i++) {
      var palabras = PISTAS[i][1];
      for (var j = 0; j < palabras.length; j++) {
        if (palabraEn(palabras[j], t)) return PISTAS[i][0];
      }
    }
    return 'otros';
  }

  return { LISTA: LISTA, elegibles: elegibles, existe: existe, get: get, adivinar: adivinar };
})();
