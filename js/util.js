/* Utilidades compartidas por toda la app. Sin dependencias. */

var Util = (function () {
  'use strict';

  // ---------- Identificadores ----------

  function id(prefijo) {
    var azar = '';
    if (window.crypto && window.crypto.getRandomValues) {
      var b = new Uint8Array(8);
      window.crypto.getRandomValues(b);
      for (var i = 0; i < b.length; i++) azar += b[i].toString(36);
    } else {
      azar = Math.random().toString(36).slice(2);
    }
    return (prefijo || 'x') + '_' + Date.now().toString(36) + azar.slice(0, 8);
  }

  // ---------- Dinero ----------
  // Regla de oro de la app: el dinero SIEMPRE viaja en céntimos enteros.
  // Los decimales de coma flotante solo aparecen al mostrar y al leer.

  /** Convierte lo que sea (número, "12,50", "12.50", "12,50 €") a céntimos enteros. */
  function aCentimos(valor) {
    if (valor === null || valor === undefined || valor === '') return 0;
    if (typeof valor === 'number') {
      if (!isFinite(valor)) return 0;
      return Math.round(valor * 100);
    }
    var t = String(valor).trim().replace(/[€$£\s]/g, '');
    // Formato español: 1.234,56  ->  1234.56
    if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else t = t.replace(/,/g, '');
    var n = parseFloat(t);
    return isFinite(n) ? Math.round(n * 100) : 0;
  }

  function aEuros(centimos) {
    return (centimos || 0) / 100;
  }

  /** Formatea céntimos para mostrar. 1234 -> "12,34 €" */
  function dinero(centimos, divisa, opciones) {
    opciones = opciones || {};
    var c = Math.round(centimos || 0);
    var signo = c < 0 ? '-' : (opciones.siempreSigno && c > 0 ? '+' : '');
    var abs = Math.abs(c);
    var entero = Math.floor(abs / 100);
    var dec = String(abs % 100);
    if (dec.length < 2) dec = '0' + dec;
    var enteroFmt = String(entero).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    var simbolo = simboloDivisa(divisa || 'EUR');
    // OJO: el separador de abajo es un espacio duro (U+00A0), a propósito.
    // Así "12,34 €" nunca se parte entre dos líneas.
    return signo + enteroFmt + ',' + dec + ' ' + simbolo;
  }

  /** Solo el número, sin símbolo. Para inputs. */
  function dineroPlano(centimos) {
    var c = Math.round(centimos || 0);
    var signo = c < 0 ? '-' : '';
    var abs = Math.abs(c);
    var dec = String(abs % 100);
    if (dec.length < 2) dec = '0' + dec;
    return signo + Math.floor(abs / 100) + ',' + dec;
  }

  function simboloDivisa(cod) {
    var m = {
      EUR: '€', USD: '$', GBP: '£', JPY: '¥', CHF: 'CHF', SEK: 'kr', NOK: 'kr',
      DKK: 'kr', PLN: 'zł', CZK: 'Kč', HUF: 'Ft', RON: 'lei', BGN: 'лв',
      TRY: '₺', MAD: 'DH', MXN: '$', BRL: 'R$', ARS: '$', COP: '$', CLP: '$',
      CAD: '$', AUD: '$', NZD: '$', THB: '฿', VND: '₫', IDR: 'Rp', INR: '₹',
      CNY: '¥', KRW: '₩', ZAR: 'R'
    };
    return m[cod] || cod;
  }

  // ---------- Fechas ----------

  function hoyISO() {
    var d = new Date();
    return d.getFullYear() + '-' + dosDigitos(d.getMonth() + 1) + '-' + dosDigitos(d.getDate());
  }

  function dosDigitos(n) { return (n < 10 ? '0' : '') + n; }

  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                     'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  function fechaCorta(iso) {
    var p = String(iso || '').split('-');
    if (p.length < 3) return iso || '';
    return parseInt(p[2], 10) + ' ' + MESES[parseInt(p[1], 10) - 1];
  }

  function fechaLarga(iso) {
    var p = String(iso || '').split('-');
    if (p.length < 3) return iso || '';
    return parseInt(p[2], 10) + ' de ' + MESES_LARGO[parseInt(p[1], 10) - 1] + ' de ' + p[0];
  }

  /** Clave "2025-09" -> "septiembre de 2025" */
  function mesLargo(clave) {
    var p = String(clave).split('-');
    return MESES_LARGO[parseInt(p[1], 10) - 1] + ' de ' + p[0];
  }

  function haceCuanto(ts) {
    var s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return 'ahora mismo';
    var m = Math.floor(s / 60);
    if (m < 60) return 'hace ' + m + ' min';
    var h = Math.floor(m / 60);
    if (h < 24) return 'hace ' + h + ' h';
    var d = Math.floor(h / 24);
    if (d === 1) return 'ayer';
    if (d < 30) return 'hace ' + d + ' días';
    var me = Math.floor(d / 30);
    if (me < 12) return 'hace ' + me + (me === 1 ? ' mes' : ' meses');
    var a = Math.floor(me / 12);
    return 'hace ' + a + (a === 1 ? ' año' : ' años');
  }

  // ---------- Texto ----------

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function iniciales(nombre) {
    var partes = String(nombre || '?').trim().split(/\s+/).filter(Boolean);
    if (!partes.length) return '?';
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[1][0]).toUpperCase();
  }

  /** Quita tildes y pasa a minúsculas. Para buscar y comparar. */
  function normalizar(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      // U+0300..U+036F = marcas diacríticas combinantes (tildes, diéresis...)
      .replace(/[̀-ͯ]/g, '');
  }

  function plural(n, singular, pl) {
    return n + ' ' + (n === 1 ? singular : (pl || singular + 's'));
  }

  /** "Ana, Bruno y Carla" */
  function listaY(arr) {
    if (!arr.length) return '';
    if (arr.length === 1) return arr[0];
    return arr.slice(0, -1).join(', ') + ' y ' + arr[arr.length - 1];
  }

  // ---------- Colores de avatar ----------
  // Doce colores que se distinguen bien entre sí (antes había dos verdes y
  // dos morados casi iguales), todos con buen contraste con letra blanca.
  // Van ordenados para que los primeros sean los más distintos entre sí.

  var PALETA = [
    '#5B4DF5', '#0FA47F', '#F0455B', '#E8820C', '#0E86D4', '#D63384',
    '#4D7C0F', '#8B4BD6', '#1B9AAA', '#92400E', '#475569', '#BE123C'
  ];

  /** Determinista a partir del id, para que cada persona tenga siempre el suyo. */
  function color(clave) {
    var h = 0, s = String(clave || '');
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return PALETA[Math.abs(h) % PALETA.length];
  }

  /**
   * El color de la posición i. Si se da por la posición de cada persona en
   * su grupo, en un grupo de hasta 12 no se repite ninguno (con el hash de
   * color() es casi seguro que dos coincidan).
   */
  function colorIndice(i) {
    var n = Math.abs(Math.floor(Number(i) || 0));
    return PALETA[n % PALETA.length];
  }

  function avatar(participante, clase) {
    var c = color(participante.id || participante.nombre);
    return '<div class="avatar ' + (clase || '') + '" style="background:' + c + '" title="' +
           esc(participante.nombre) + '">' + esc(iniciales(participante.nombre)) + '</div>';
  }

  // ---------- Varios ----------

  function clonar(o) { return JSON.parse(JSON.stringify(o)); }

  function porId(lista, unId) {
    for (var i = 0; i < lista.length; i++) if (lista[i].id === unId) return lista[i];
    return null;
  }

  function suma(arr, f) {
    var t = 0;
    for (var i = 0; i < arr.length; i++) t += f ? f(arr[i], i) : arr[i];
    return t;
  }

  function agrupar(arr, f) {
    var m = {};
    for (var i = 0; i < arr.length; i++) {
      var k = f(arr[i]);
      (m[k] = m[k] || []).push(arr[i]);
    }
    return m;
  }

  function retardo(fn, ms) {
    var t = null;
    return function () {
      var args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  }

  return {
    id: id,
    aCentimos: aCentimos,
    aEuros: aEuros,
    dinero: dinero,
    dineroPlano: dineroPlano,
    simboloDivisa: simboloDivisa,
    hoyISO: hoyISO,
    fechaCorta: fechaCorta,
    fechaLarga: fechaLarga,
    mesLargo: mesLargo,
    haceCuanto: haceCuanto,
    esc: esc,
    iniciales: iniciales,
    normalizar: normalizar,
    plural: plural,
    listaY: listaY,
    color: color,
    colorIndice: colorIndice,
    avatar: avatar,
    clonar: clonar,
    porId: porId,
    suma: suma,
    agrupar: agrupar,
    retardo: retardo
  };
})();
