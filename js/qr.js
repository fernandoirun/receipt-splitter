/* =========================================================================
   GENERADOR DE CÓDIGOS QR
   -------------------------------------------------------------------------
   Implementación propia y sin dependencias, para que compartir por QR
   funcione también sin conexión. Modo byte, nivel de corrección L (el que
   más datos admite) y versiones de la 1 a la 20.

   Sigue el estándar ISO/IEC 18004: codificación, Reed-Solomon sobre GF(256),
   colocación en zigzag, ocho máscaras con puntuación de penalización, y la
   información de formato y de versión con sus BCH correspondientes.
   ========================================================================= */

var QR = (function () {
  'use strict';

  // Nivel L: [codewords de corrección por bloque, bloques g1, datos g1, bloques g2, datos g2]
  var BLOQUES_L = [
    null,
    [7,  1, 19,  0, 0],   [10, 1, 34,  0, 0],   [15, 1, 55,  0, 0],
    [20, 1, 80,  0, 0],   [26, 1, 108, 0, 0],   [18, 2, 68,  0, 0],
    [20, 2, 78,  0, 0],   [24, 2, 97,  0, 0],   [30, 2, 116, 0, 0],
    [18, 2, 68,  2, 69],  [20, 4, 81,  0, 0],   [24, 2, 92,  2, 93],
    [26, 4, 107, 0, 0],   [30, 3, 115, 1, 116], [22, 5, 87,  1, 88],
    [24, 5, 98,  1, 99],  [28, 1, 107, 5, 108], [30, 5, 120, 1, 121],
    [28, 3, 113, 4, 114], [28, 3, 107, 5, 108]
  ];

  var ALINEACION = [
    null, [], [6,18], [6,22], [6,26], [6,30], [6,34],
    [6,22,38], [6,24,42], [6,26,46], [6,28,50],
    [6,30,54], [6,32,58], [6,34,62], [6,26,46,66],
    [6,26,48,70], [6,26,50,74], [6,30,54,78], [6,30,56,82],
    [6,30,58,86], [6,34,62,90]
  ];

  var MAX_VERSION = 20;

  // ---- Aritmética en GF(256) ------------------------------------------

  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;      // polinomio primitivo del estándar
    }
    for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function mulGF(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  /** Polinomio generador de grado `grado`. */
  function generador(grado) {
    var p = [1];
    for (var i = 0; i < grado; i++) {
      var np = new Array(p.length + 1);
      for (var j = 0; j < np.length; j++) np[j] = 0;
      for (j = 0; j < p.length; j++) {
        np[j] ^= p[j];
        np[j + 1] ^= mulGF(p[j], EXP[i]);
      }
      p = np;
    }
    return p;
  }

  /** Codewords de corrección de errores para un bloque de datos. */
  function reedSolomon(datos, nEC) {
    var gen = generador(nEC);
    var resto = datos.slice().concat(new Array(nEC));
    for (var i = datos.length; i < resto.length; i++) resto[i] = 0;

    for (i = 0; i < datos.length; i++) {
      var factor = resto[i];
      if (factor === 0) continue;
      for (var j = 0; j < gen.length; j++) {
        resto[i + j] ^= mulGF(gen[j], factor);
      }
    }
    return resto.slice(datos.length);
  }

  // ---- BCH para formato y versión --------------------------------------

  function bch15(datos5) {
    var d = datos5 << 10;
    for (var i = 4; i >= 0; i--) {
      if (d & (1 << (i + 10))) d ^= 0x537 << i;
    }
    return ((datos5 << 10) | d) ^ 0x5412;
  }

  function bch18(version) {
    var d = version << 12;
    for (var i = 5; i >= 0; i--) {
      if (d & (1 << (i + 12))) d ^= 0x1F25 << i;
    }
    return (version << 12) | d;
  }

  // ---- Capacidad -------------------------------------------------------

  function datosCodewords(version) {
    var b = BLOQUES_L[version];
    return b[1] * b[2] + b[3] * b[4];
  }

  function capacidadBytes(version) {
    var bitsCabecera = 4 + (version < 10 ? 8 : 16);
    return Math.floor((datosCodewords(version) * 8 - bitsCabecera) / 8);
  }

  function versionParaLongitud(n) {
    for (var v = 1; v <= MAX_VERSION; v++) {
      if (capacidadBytes(v) >= n) return v;
    }
    return -1;
  }

  /** Cuántos bytes caben como máximo en un QR de esta implementación. */
  function capacidadMaxima() { return capacidadBytes(MAX_VERSION); }

  // ---- Construcción del flujo de bits ----------------------------------

  function bytesDeTexto(texto) {
    var out = [];
    // Codificación UTF-8 a mano, para no depender de TextEncoder
    for (var i = 0; i < texto.length; i++) {
      var c = texto.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) {
        out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      } else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < texto.length) {
        var c2 = texto.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F),
                 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
      } else {
        out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
      }
    }
    return out;
  }

  function construirDatos(bytes, version) {
    var bits = [];
    var i;

    function meter(valor, n) {
      for (var k = n - 1; k >= 0; k--) bits.push((valor >> k) & 1);
    }

    meter(4, 4);                                    // modo byte
    meter(bytes.length, version < 10 ? 8 : 16);     // longitud
    for (i = 0; i < bytes.length; i++) meter(bytes[i], 8);

    var totalBits = datosCodewords(version) * 8;

    // Terminador (hasta 4 ceros) y relleno hasta byte completo
    for (i = 0; i < 4 && bits.length < totalBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    // Bytes de relleno alternos 0xEC / 0x11
    var relleno = [0xEC, 0x11], r = 0;
    while (bits.length < totalBits) {
      meter(relleno[r % 2], 8);
      r++;
    }

    // Bits -> codewords
    var cw = [];
    for (i = 0; i < bits.length; i += 8) {
      var v = 0;
      for (var j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      cw.push(v);
    }
    return cw;
  }

  /** Intercala los bloques de datos y de corrección como manda el estándar. */
  function intercalar(codewords, version) {
    var b = BLOQUES_L[version];
    var nEC = b[0], g1 = b[1], d1 = b[2], g2 = b[3], d2 = b[4];
    var bloques = [], ecs = [];
    var pos = 0, i, j;

    for (i = 0; i < g1; i++) { bloques.push(codewords.slice(pos, pos + d1)); pos += d1; }
    for (i = 0; i < g2; i++) { bloques.push(codewords.slice(pos, pos + d2)); pos += d2; }
    for (i = 0; i < bloques.length; i++) ecs.push(reedSolomon(bloques[i], nEC));

    var salida = [];
    var maxDatos = Math.max(d1, d2);
    for (j = 0; j < maxDatos; j++) {
      for (i = 0; i < bloques.length; i++) {
        if (j < bloques[i].length) salida.push(bloques[i][j]);
      }
    }
    for (j = 0; j < nEC; j++) {
      for (i = 0; i < ecs.length; i++) salida.push(ecs[i][j]);
    }
    return salida;
  }

  // ---- Matriz ----------------------------------------------------------

  function nuevaMatriz(n) {
    var m = new Array(n);
    for (var i = 0; i < n; i++) {
      m[i] = new Array(n);
      for (var j = 0; j < n; j++) m[i][j] = null;   // null = módulo libre
    }
    return m;
  }

  function ponerFinder(m, fila, col) {
    for (var i = -1; i <= 7; i++) {
      for (var j = -1; j <= 7; j++) {
        var r = fila + i, c = col + j;
        if (r < 0 || r >= m.length || c < 0 || c >= m.length) continue;
        var dentro = (i >= 0 && i <= 6 && (j === 0 || j === 6)) ||
                     (j >= 0 && j <= 6 && (i === 0 || i === 6)) ||
                     (i >= 2 && i <= 4 && j >= 2 && j <= 4);
        m[r][c] = dentro ? 1 : 0;
      }
    }
  }

  function ponerAlineacion(m, version) {
    var pos = ALINEACION[version];
    for (var a = 0; a < pos.length; a++) {
      for (var b = 0; b < pos.length; b++) {
        var fila = pos[a], col = pos[b];
        if (m[fila][col] !== null) continue;   // choca con un finder
        for (var i = -2; i <= 2; i++) {
          for (var j = -2; j <= 2; j++) {
            var borde = Math.max(Math.abs(i), Math.abs(j));
            m[fila + i][col + j] = (borde !== 1) ? 1 : 0;
          }
        }
      }
    }
  }

  function ponerTiempos(m) {
    var n = m.length;
    for (var i = 8; i < n - 8; i++) {
      var v = (i % 2 === 0) ? 1 : 0;
      if (m[6][i] === null) m[6][i] = v;
      if (m[i][6] === null) m[i][6] = v;
    }
  }

  function reservarFormato(m) {
    var n = m.length, i;
    for (i = 0; i <= 8; i++) {
      if (i !== 6) {
        if (m[8][i] === null) m[8][i] = 2;   // 2 = reservado
        if (m[i][8] === null) m[i][8] = 2;
      }
    }
    for (i = 0; i < 8; i++) {
      if (m[8][n - 1 - i] === null) m[8][n - 1 - i] = 2;
      if (m[n - 1 - i][8] === null) m[n - 1 - i][8] = 2;
    }
    m[n - 8][8] = 1;   // módulo oscuro, siempre
  }

  function reservarVersion(m, version) {
    if (version < 7) return;
    var n = m.length;
    for (var i = 0; i < 6; i++) {
      for (var j = 0; j < 3; j++) {
        m[i][n - 11 + j] = 2;
        m[n - 11 + j][i] = 2;
      }
    }
  }

  function esFuncional(m, fila, col) {
    return m[fila][col] !== null;
  }

  function colocarDatos(m, codewords) {
    var n = m.length;
    var bitIndex = 0;
    var total = codewords.length * 8;

    function siguienteBit() {
      if (bitIndex >= total) return 0;
      var b = (codewords[bitIndex >> 3] >> (7 - (bitIndex & 7))) & 1;
      bitIndex++;
      return b;
    }

    var arriba = true;
    for (var col = n - 1; col > 0; col -= 2) {
      if (col === 6) col--;              // la columna de tiempos se salta
      for (var k = 0; k < n; k++) {
        var fila = arriba ? (n - 1 - k) : k;
        for (var c = 0; c < 2; c++) {
          var cc = col - c;
          if (esFuncional(m, fila, cc)) continue;
          m[fila][cc] = siguienteBit();
        }
      }
      arriba = !arriba;
    }
  }

  var MASCARAS = [
    function (i, j) { return (i + j) % 2 === 0; },
    function (i)    { return i % 2 === 0; },
    function (i, j) { return j % 3 === 0; },
    function (i, j) { return (i + j) % 3 === 0; },
    function (i, j) { return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0; },
    function (i, j) { return ((i * j) % 2) + ((i * j) % 3) === 0; },
    function (i, j) { return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0; },
    function (i, j) { return (((i + j) % 2) + ((i * j) % 3)) % 2 === 0; }
  ];

  function aplicarMascara(m, funcional, mascara) {
    var n = m.length;
    var out = nuevaMatriz(n);
    for (var i = 0; i < n; i++) {
      for (var j = 0; j < n; j++) {
        if (funcional[i][j]) out[i][j] = m[i][j];
        else out[i][j] = MASCARAS[mascara](i, j) ? (m[i][j] ^ 1) : m[i][j];
      }
    }
    return out;
  }

  function escribirFormato(m, mascara) {
    var n = m.length;
    // Nivel L = 01 en los dos bits altos
    var bits = bch15((0x01 << 3) | mascara);
    var i;

    // Primera copia: alrededor del localizador de arriba a la izquierda
    for (i = 0; i <= 5; i++) m[i][8] = (bits >> i) & 1;      // columna 8, filas 0-5
    m[7][8] = (bits >> 6) & 1;
    m[8][8] = (bits >> 7) & 1;
    m[8][7] = (bits >> 8) & 1;
    for (i = 9; i <= 14; i++) m[8][14 - i] = (bits >> i) & 1; // fila 8, columnas 5-0

    // Segunda copia: bajo el localizador de arriba a la derecha
    // y a la derecha del de abajo a la izquierda
    for (i = 0; i <= 7; i++) m[8][n - 1 - i] = (bits >> i) & 1;
    for (i = 8; i <= 14; i++) m[n - 15 + i][8] = (bits >> i) & 1;

    m[n - 8][8] = 1;   // módulo oscuro, siempre
  }

  function escribirVersion(m, version) {
    if (version < 7) return;
    var n = m.length;
    var bits = bch18(version);
    for (var i = 0; i < 18; i++) {
      var b = (bits >> i) & 1;
      var fila = Math.floor(i / 3);
      var col = n - 11 + (i % 3);
      m[fila][col] = b;
      m[col][fila] = b;
    }
  }

  // ---- Penalización, para elegir la mejor máscara ----------------------

  function penalizacion(m) {
    var n = m.length, total = 0, i, j, k;

    // Regla 1: rachas de 5 o más del mismo color
    for (i = 0; i < n; i++) {
      for (var eje = 0; eje < 2; eje++) {
        var racha = 1;
        for (j = 1; j < n; j++) {
          var a = eje ? m[j][i] : m[i][j];
          var b = eje ? m[j - 1][i] : m[i][j - 1];
          if (a === b) { racha++; }
          else { if (racha >= 5) total += 3 + (racha - 5); racha = 1; }
        }
        if (racha >= 5) total += 3 + (racha - 5);
      }
    }

    // Regla 2: bloques de 2x2 del mismo color
    for (i = 0; i < n - 1; i++) {
      for (j = 0; j < n - 1; j++) {
        var v = m[i][j];
        if (v === m[i][j + 1] && v === m[i + 1][j] && v === m[i + 1][j + 1]) total += 3;
      }
    }

    // Regla 3: patrón 1:1:3:1:1 con cuatro claros a un lado
    var patronA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    var patronB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (i = 0; i < n; i++) {
      for (j = 0; j <= n - 11; j++) {
        var okFA = true, okFB = true, okCA = true, okCB = true;
        for (k = 0; k < 11; k++) {
          if (m[i][j + k] !== patronA[k]) okFA = false;
          if (m[i][j + k] !== patronB[k]) okFB = false;
          if (m[j + k][i] !== patronA[k]) okCA = false;
          if (m[j + k][i] !== patronB[k]) okCB = false;
        }
        if (okFA) total += 40;
        if (okFB) total += 40;
        if (okCA) total += 40;
        if (okCB) total += 40;
      }
    }

    // Regla 4: desequilibrio entre oscuros y claros
    var oscuros = 0;
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) if (m[i][j]) oscuros++;
    var pct = (oscuros * 100) / (n * n);
    total += Math.floor(Math.abs(pct - 50) / 5) * 10;

    return total;
  }

  // ---- Entrada principal -----------------------------------------------

  /**
   * Genera la matriz de un QR.
   * @param {string} texto
   * @returns {Object} { tamano, matriz: [[0|1]], version }  o null si no cabe
   */
  function generar(texto) {
    var bytes = bytesDeTexto(texto);
    var version = versionParaLongitud(bytes.length);
    if (version < 0) return null;

    var n = version * 4 + 17;
    var m = nuevaMatriz(n);

    ponerFinder(m, 0, 0);
    ponerFinder(m, 0, n - 7);
    ponerFinder(m, n - 7, 0);
    ponerAlineacion(m, version);
    ponerTiempos(m);
    reservarVersion(m, version);
    reservarFormato(m);

    // Mapa de módulos funcionales antes de meter los datos
    var funcional = [];
    for (var i = 0; i < n; i++) {
      funcional.push([]);
      for (var j = 0; j < n; j++) funcional[i].push(m[i][j] !== null);
    }
    // Los reservados (2) pasan a 0 para poder operar con ellos
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) if (m[i][j] === 2) m[i][j] = 0;

    var cw = intercalar(construirDatos(bytes, version), version);
    colocarDatos(m, cw);
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) if (m[i][j] === null) m[i][j] = 0;

    // Se prueban las ocho máscaras y gana la de menor penalización
    var mejor = null, mejorPuntos = Infinity, mejorMascara = 0;
    for (var mk = 0; mk < 8; mk++) {
      var cand = aplicarMascara(m, funcional, mk);
      escribirFormato(cand, mk);
      escribirVersion(cand, version);
      var p = penalizacion(cand);
      if (p < mejorPuntos) { mejorPuntos = p; mejor = cand; mejorMascara = mk; }
    }

    return { tamano: n, matriz: mejor, version: version, mascara: mejorMascara };
  }

  /** Pinta el QR en un canvas. Devuelve el propio canvas o null si no cabe. */
  function aCanvas(texto, opciones) {
    opciones = opciones || {};
    var qr = generar(texto);
    if (!qr) return null;

    var margen = opciones.margen === undefined ? 4 : opciones.margen;
    var lado = opciones.lado || 280;
    var modulos = qr.tamano + margen * 2;
    var escala = Math.max(1, Math.floor(lado / modulos));

    var canvas = opciones.canvas || document.createElement('canvas');
    canvas.width = canvas.height = modulos * escala;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = opciones.fondo || '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = opciones.color || '#101418';

    for (var i = 0; i < qr.tamano; i++) {
      for (var j = 0; j < qr.tamano; j++) {
        if (qr.matriz[i][j]) {
          ctx.fillRect((j + margen) * escala, (i + margen) * escala, escala, escala);
        }
      }
    }
    return canvas;
  }

  return {
    generar: generar,
    aCanvas: aCanvas,
    capacidadMaxima: capacidadMaxima,
    capacidadBytes: capacidadBytes,
    versionParaLongitud: versionParaLongitud,
    // Se exponen para poder probarlos
    _bch15: bch15,
    _bch18: bch18,
    _reedSolomon: reedSolomon,
    _generador: generador,
    _LOG: LOG
  };
})();
