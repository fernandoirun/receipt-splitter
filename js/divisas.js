/* =========================================================================
   DIVISAS
   -------------------------------------------------------------------------
   Regla de oro: cada gasto guarda su divisa Y la tasa que había el día que
   se creó. Esa tasa queda congelada. Si mañana el dólar sube, los gastos de
   ayer NO cambian de importe.
   ========================================================================= */

var Divisas = (function () {
  'use strict';

  var LISTA = [
    { cod: 'EUR', nombre: 'Euro',                bandera: '🇪🇺' },
    { cod: 'USD', nombre: 'Dólar estadounidense',bandera: '🇺🇸' },
    { cod: 'GBP', nombre: 'Libra esterlina',     bandera: '🇬🇧' },
    { cod: 'CHF', nombre: 'Franco suizo',        bandera: '🇨🇭' },
    { cod: 'JPY', nombre: 'Yen japonés',         bandera: '🇯🇵' },
    { cod: 'SEK', nombre: 'Corona sueca',        bandera: '🇸🇪' },
    { cod: 'NOK', nombre: 'Corona noruega',      bandera: '🇳🇴' },
    { cod: 'DKK', nombre: 'Corona danesa',       bandera: '🇩🇰' },
    { cod: 'PLN', nombre: 'Zloty polaco',        bandera: '🇵🇱' },
    { cod: 'CZK', nombre: 'Corona checa',        bandera: '🇨🇿' },
    { cod: 'HUF', nombre: 'Forinto húngaro',     bandera: '🇭🇺' },
    { cod: 'RON', nombre: 'Leu rumano',          bandera: '🇷🇴' },
    { cod: 'BGN', nombre: 'Lev búlgaro',         bandera: '🇧🇬' },
    { cod: 'TRY', nombre: 'Lira turca',          bandera: '🇹🇷' },
    { cod: 'MAD', nombre: 'Dírham marroquí',     bandera: '🇲🇦' },
    { cod: 'MXN', nombre: 'Peso mexicano',       bandera: '🇲🇽' },
    { cod: 'BRL', nombre: 'Real brasileño',      bandera: '🇧🇷' },
    { cod: 'ARS', nombre: 'Peso argentino',      bandera: '🇦🇷' },
    { cod: 'COP', nombre: 'Peso colombiano',     bandera: '🇨🇴' },
    { cod: 'CLP', nombre: 'Peso chileno',        bandera: '🇨🇱' },
    { cod: 'CAD', nombre: 'Dólar canadiense',    bandera: '🇨🇦' },
    { cod: 'AUD', nombre: 'Dólar australiano',   bandera: '🇦🇺' },
    { cod: 'NZD', nombre: 'Dólar neozelandés',   bandera: '🇳🇿' },
    { cod: 'THB', nombre: 'Baht tailandés',      bandera: '🇹🇭' },
    { cod: 'VND', nombre: 'Dong vietnamita',     bandera: '🇻🇳' },
    { cod: 'IDR', nombre: 'Rupia indonesia',     bandera: '🇮🇩' },
    { cod: 'INR', nombre: 'Rupia india',         bandera: '🇮🇳' },
    { cod: 'CNY', nombre: 'Yuan chino',          bandera: '🇨🇳' },
    { cod: 'KRW', nombre: 'Won surcoreano',      bandera: '🇰🇷' },
    { cod: 'ZAR', nombre: 'Rand sudafricano',    bandera: '🇿🇦' }
  ];

  /* Cuántos EUROS vale 1 unidad de cada divisa.
     Valores de partida orientativos; se actualizan con `refrescar()` si hay
     internet, y siempre se pueden corregir a mano en Ajustes. */
  var TASAS_BASE = {
    EUR: 1,        USD: 0.92,   GBP: 1.17,    CHF: 1.05,    JPY: 0.0061,
    SEK: 0.088,    NOK: 0.086,  DKK: 0.134,   PLN: 0.233,   CZK: 0.0404,
    HUF: 0.00256,  RON: 0.201,  BGN: 0.511,   TRY: 0.026,   MAD: 0.092,
    MXN: 0.050,    BRL: 0.166,  ARS: 0.00090, COP: 0.00023, CLP: 0.00097,
    CAD: 0.676,    AUD: 0.604,  NZD: 0.557,   THB: 0.0261,  VND: 0.000036,
    IDR: 0.000057, INR: 0.0110, CNY: 0.128,   KRW: 0.00067, ZAR: 0.049
  };

  var MAPA = {};
  for (var i = 0; i < LISTA.length; i++) MAPA[LISTA[i].cod] = LISTA[i];

  function get(cod) { return MAPA[cod] || { cod: cod, nombre: cod, bandera: '💱' }; }

  function existe(cod) { return !!MAPA[cod]; }

  /** Tasas guardadas por el usuario (tienen prioridad sobre las de fábrica). */
  function tasasGuardadas() {
    try { return JSON.parse(localStorage.getItem('tasas') || '{}') || {}; }
    catch (e) { return {}; }
  }

  function guardarTasas(t) {
    try { localStorage.setItem('tasas', JSON.stringify(t)); } catch (e) {}
  }

  function tasaEnEuros(cod) {
    var g = tasasGuardadas();
    if (g[cod]) return Number(g[cod]);
    return TASAS_BASE[cod] || 1;
  }

  /**
   * Cuántas unidades de `base` vale 1 unidad de `origen`.
   * Es el número que se congela en cada gasto.
   */
  function tasa(origen, base) {
    if (!origen || !base || origen === base) return 1;
    var eOrigen = tasaEnEuros(origen);
    var eBase = tasaEnEuros(base);
    if (!eBase) return 1;
    return eOrigen / eBase;
  }

  /** Fecha de la última actualización, para poder mostrarla en Ajustes. */
  function actualizadas() {
    try { return localStorage.getItem('tasasFecha') || null; } catch (e) { return null; }
  }

  /**
   * Descarga tasas actuales. Usa la API pública de Frankfurter (datos del
   * Banco Central Europeo): gratis, sin clave y con CORS abierto.
   * Si no hay internet, no pasa nada: se sigue con las tasas que haya.
   */
  function refrescar(alTerminar) {
    if (!navigator.onLine) {
      alTerminar && alTerminar(false, 'Sin conexión.');
      return;
    }
    var codigos = LISTA.map(function (d) { return d.cod; })
                       .filter(function (c) { return c !== 'EUR'; }).join(',');

    fetch('https://api.frankfurter.dev/v1/latest?from=EUR&to=' + codigos)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (datos) {
        // La API da "cuántas divisas por 1 EUR"; nosotros guardamos lo inverso.
        var nuevas = { EUR: 1 };
        var n = 0;
        for (var cod in datos.rates) {
          if (!Object.prototype.hasOwnProperty.call(datos.rates, cod)) continue;
          var v = Number(datos.rates[cod]);
          if (v > 0) { nuevas[cod] = 1 / v; n++; }
        }
        // Las que la API no cubre se mantienen como estaban
        for (var k in TASAS_BASE) {
          if (!Object.prototype.hasOwnProperty.call(nuevas, k)) nuevas[k] = tasaEnEuros(k);
        }
        guardarTasas(nuevas);
        try { localStorage.setItem('tasasFecha', datos.date || Util.hoyISO()); } catch (e) {}
        alTerminar && alTerminar(true, n + ' divisas actualizadas (' + (datos.date || '') + ').');
      })
      .catch(function (e) {
        alTerminar && alTerminar(false, 'No se han podido descargar las tasas: ' + e.message);
      });
  }

  function restaurarTasas() {
    try { localStorage.removeItem('tasas'); localStorage.removeItem('tasasFecha'); } catch (e) {}
  }

  return {
    LISTA: LISTA,
    get: get,
    existe: existe,
    tasa: tasa,
    tasaEnEuros: tasaEnEuros,
    tasasGuardadas: tasasGuardadas,
    guardarTasas: guardarTasas,
    actualizadas: actualizadas,
    refrescar: refrescar,
    restaurarTasas: restaurarTasas
  };
})();
