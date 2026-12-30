/* =========================================================================
   OCR: LEER EL TEXTO DEL TICKET
   -------------------------------------------------------------------------
   Adaptador con dos partes:

     1. PREPROCESO de la imagen. Es donde más se gana. Tesseract en crudo
        sobre la foto de un ticket acierta un 60 % largo; con escalado,
        escala de grises y umbral adaptativo por ventana local se sube al
        75-80 %. Los tickets tienen iluminación muy desigual (sombra de la
        mano, brillo del flash), y por eso un umbral global no sirve.

     2. RECONOCIMIENTO con tesseract.js, que va en `vendor/` para que
        funcione sin conexión.

   Todo lo de fuera habla con este módulo a través de `analizar()`. Si algún
   día quieres enchufar un motor de visión más preciso, se cambia aquí
   dentro y ni el parser ni las pantallas se enteran.
   ========================================================================= */

var Ocr = (function () {
  'use strict';

  var RUTA = 'vendor/tesseract/';
  var cargando = null;

  // ---- Carga de tesseract.js -------------------------------------------

  function estaEnServidor() {
    return location.protocol === 'http:' || location.protocol === 'https:';
  }

  /** ¿Se puede usar el OCR aquí? */
  function disponible() {
    if (!estaEnServidor()) {
      return { ok: false, motivo: 'file' };
    }
    if (typeof Worker === 'undefined') {
      return { ok: false, motivo: 'worker' };
    }
    return { ok: true };
  }

  function cargarMotor() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (cargando) return cargando;

    cargando = new Promise(function (resolver, rechazar) {
      var s = document.createElement('script');
      s.src = RUTA + 'tesseract.min.js';
      s.onload = function () {
        if (window.Tesseract) resolver(window.Tesseract);
        else rechazar(new Error('tesseract.min.js se ha cargado pero no ha dejado nada.'));
      };
      s.onerror = function () {
        cargando = null;
        rechazar(new Error('No se encuentra ' + RUTA + 'tesseract.min.js. ' +
          'Comprueba que la carpeta vendor/ está junto a index.html.'));
      };
      document.head.appendChild(s);
    });
    return cargando;
  }

  // ---- Preproceso de imagen --------------------------------------------

  /** Carga un File o un dataURL en un <img> listo para dibujar. */
  function cargarImagen(fuente) {
    return new Promise(function (resolver, rechazar) {
      var img = new Image();
      img.onload = function () { resolver(img); };
      img.onerror = function () { rechazar(new Error('No se ha podido abrir la imagen.')); };
      if (typeof fuente === 'string') {
        img.src = fuente;
      } else {
        var lector = new FileReader();
        lector.onload = function () { img.src = lector.result; };
        lector.onerror = function () { rechazar(new Error('No se ha podido leer el archivo.')); };
        lector.readAsDataURL(fuente);
      }
    });
  }

  /**
   * Dibuja la imagen en un canvas aplicando recorte y giro.
   * @param {Image} img
   * @param {Object} op { recorte:{x,y,w,h} en 0..1, giro: 0|90|180|270, anchoObjetivo }
   */
  function aCanvas(img, op) {
    op = op || {};
    var r = op.recorte || { x: 0, y: 0, w: 1, h: 1 };
    var giro = ((op.giro || 0) % 360 + 360) % 360;

    var sx = Math.round(r.x * img.naturalWidth);
    var sy = Math.round(r.y * img.naturalHeight);
    var sw = Math.max(1, Math.round(r.w * img.naturalWidth));
    var sh = Math.max(1, Math.round(r.h * img.naturalHeight));

    var girado = (giro === 90 || giro === 270);
    var anchoFuente = girado ? sh : sw;
    var altoFuente = girado ? sw : sh;

    var objetivo = op.anchoObjetivo || 1600;
    var escala = Math.min(3, Math.max(0.2, objetivo / anchoFuente));
    // No merece la pena ampliar una foto ya grande
    if (anchoFuente > objetivo) escala = objetivo / anchoFuente;
    // Modo "no ampliar": solo se reduce si la foto es enorme
    if (op.sinAmpliar) escala = Math.min(1, objetivo / anchoFuente);

    var w = Math.max(1, Math.round(anchoFuente * escala));
    var h = Math.max(1, Math.round(altoFuente * escala));

    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(giro * Math.PI / 180);
    ctx.drawImage(img, sx, sy, sw, sh,
      -(girado ? h : w) / 2, -(girado ? w : h) / 2,
      girado ? h : w, girado ? w : h);
    ctx.restore();

    return canvas;
  }

  /**
   * Limpia el canvas para que Tesseract lo lea mejor:
   * gris por luminancia -> estirado de contraste -> umbral adaptativo local.
   */
  function limpiar(canvas, op) {
    op = op || {};
    var ctx = canvas.getContext('2d');
    var w = canvas.width, h = canvas.height;
    var datos = ctx.getImageData(0, 0, w, h);
    var px = datos.data;
    var n = w * h;
    var i;

    // 1. Escala de grises por luminancia
    var gris = new Uint8ClampedArray(n);
    for (i = 0; i < n; i++) {
      gris[i] = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) | 0;
    }

    // 2. Estirado de contraste entre los percentiles 2 y 98
    var histo = new Uint32Array(256);
    for (i = 0; i < n; i++) histo[gris[i]]++;
    var bajo = 0, alto = 255, acumulado = 0;
    var corte = Math.round(n * 0.02);
    for (i = 0; i < 256; i++) { acumulado += histo[i]; if (acumulado >= corte) { bajo = i; break; } }
    acumulado = 0;
    for (i = 255; i >= 0; i--) { acumulado += histo[i]; if (acumulado >= corte) { alto = i; break; } }
    if (alto - bajo > 12) {
      var rango = alto - bajo;
      for (i = 0; i < n; i++) {
        var v = ((gris[i] - bajo) * 255 / rango) | 0;
        gris[i] = v < 0 ? 0 : (v > 255 ? 255 : v);
      }
    }

    // 3. Filtro de mediana 3x3 contra el grano de la cámara.
    //    Se usa mediana y no media porque la mediana se come el ruido de
    //    impulso SIN emborronar los bordes de las letras, que es justo lo
    //    que hace falta. Con una media, el umbral adaptativo convertía cada
    //    mota en un punto negro y Tesseract no leía ni una línea.
    if (op.suavizar !== false) gris = mediana3x3(gris, w, h);

    function volcarGris() {
      for (var q = 0; q < n; q++) {
        px[q * 4] = px[q * 4 + 1] = px[q * 4 + 2] = gris[q];
        px[q * 4 + 3] = 255;
      }
      ctx.putImageData(datos, 0, 0);
      return canvas;
    }

    if (op.soloGris) return volcarGris();

    // 4. Umbral adaptativo con imagen integral (media de la ventana - C)
    var radio = op.radio || Math.max(8, Math.round(Math.min(w, h) / 40));
    var C = op.constante === undefined ? 12 : op.constante;

    var integral = new Float64Array((w + 1) * (h + 1));
    for (var y = 0; y < h; y++) {
      var suma = 0;
      for (var x = 0; x < w; x++) {
        suma += gris[y * w + x];
        integral[(y + 1) * (w + 1) + (x + 1)] = integral[y * (w + 1) + (x + 1)] + suma;
      }
    }

    var binario = new Uint8ClampedArray(n);
    var tinta = 0;
    for (y = 0; y < h; y++) {
      var y0 = Math.max(0, y - radio), y1 = Math.min(h - 1, y + radio);
      for (x = 0; x < w; x++) {
        var x0 = Math.max(0, x - radio), x1 = Math.min(w - 1, x + radio);
        var area = (x1 - x0 + 1) * (y1 - y0 + 1);
        var s = integral[(y1 + 1) * (w + 1) + (x1 + 1)]
              - integral[y0 * (w + 1) + (x1 + 1)]
              - integral[(y1 + 1) * (w + 1) + x0]
              + integral[y0 * (w + 1) + x0];
        var media = s / area;
        var idx = y * w + x;
        var negro = gris[idx] <= media - C;
        binario[idx] = negro ? 0 : 255;
        if (negro) tinta++;
      }
    }

    // 5. Despecado: quitar los puntos negros sueltos que deja el ruido y
    //    rellenar los blancos rodeados de negro. Una mota aislada no es una
    //    letra, y Tesseract se atraganta con ellas.
    if (op.despecar !== false) tinta = despecar(binario, w, h);

    // Red de seguridad: si sale demasiada "tinta" es que la binarización se ha
    // comido la imagen (foto muy oscura o muy ruidosa). En ese caso es mejor
    // mandarle a Tesseract el gris y que aplique su propio umbral.
    var proporcionTinta = tinta / n;
    if (proporcionTinta > 0.35 || proporcionTinta < 0.002) {
      canvas._binarizacionDescartada = proporcionTinta;
      return volcarGris();
    }

    for (i = 0; i < n; i++) {
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = binario[i];
      px[i * 4 + 3] = 255;
    }
    ctx.putImageData(datos, 0, 0);
    return canvas;
  }

  /**
   * Mediana 3x3 con red de ordenación de 19 comparaciones (Paeth).
   * Quita el ruido de impulso sin difuminar los bordes de las letras.
   */
  function mediana3x3(gris, w, h) {
    var out = new Uint8ClampedArray(gris.length);
    var p = new Array(9);
    var x, y, i, j, k;

    function inter(a, b) {
      if (p[a] > p[b]) { var t = p[a]; p[a] = p[b]; p[b] = t; }
    }

    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        k = 0;
        for (j = -1; j <= 1; j++) {
          var yy = y + j;
          if (yy < 0) yy = 0; else if (yy >= h) yy = h - 1;
          for (i = -1; i <= 1; i++) {
            var xx = x + i;
            if (xx < 0) xx = 0; else if (xx >= w) xx = w - 1;
            p[k++] = gris[yy * w + xx];
          }
        }
        inter(0,1); inter(3,4); inter(6,7); inter(1,2); inter(4,5); inter(7,8);
        inter(0,1); inter(3,4); inter(6,7); inter(0,3); inter(5,8); inter(4,7);
        inter(3,6); inter(1,4); inter(2,5); inter(4,7); inter(4,2); inter(6,4);
        inter(4,2);
        out[y * w + x] = p[4];
      }
    }
    return out;
  }

  /**
   * Despecado por manchas conectadas: borra toda mancha negra más pequeña
   * que `minArea` píxeles.
   *
   * Mirar solo los vecinos inmediatos no basta. Al ampliar la foto, el grano
   * de la cámara se convierte en borroncillos de 2x2 o 3x3, y cada píxel de
   * un borrón tiene vecinos de sobra para sobrevivir a ese filtro. Midiendo
   * la mancha entera sí se van: un trazo de letra tiene cientos de píxeles y
   * una mota, menos de diez.
   *
   * Devuelve cuántos píxeles de tinta quedan.
   */
  function despecar(bin, w, h, minArea) {
    var n = w * h;
    if (minArea === undefined) minArea = Math.max(8, Math.round(w / 70));

    // A 1600 px de ancho las letras miden unos 60 px, así que un trazo tiene
    // cientos de píxeles y hasta una coma pasa de cien. Un borrón de ruido,
    // aunque la ampliación lo haya engordado a 3x3, no llega a diez.
    var visto = new Uint8Array(n);
    var pila = new Int32Array(n);
    var mancha = new Int32Array(n);
    var tinta = 0;
    var i, k;

    for (i = 0; i < n; i++) {
      if (bin[i] !== 0 || visto[i]) continue;

      var cima = 0, cuantos = 0;
      pila[cima++] = i;
      visto[i] = 1;

      while (cima > 0) {
        var p = pila[--cima];
        mancha[cuantos++] = p;
        var x = p % w;
        var y = (p - x) / w;

        for (var dy = -1; dy <= 1; dy++) {
          var yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (var dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            var xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            var q = yy * w + xx;
            if (bin[q] === 0 && !visto[q]) { visto[q] = 1; pila[cima++] = q; }
          }
        }
      }

      if (cuantos < minArea) {
        for (k = 0; k < cuantos; k++) bin[mancha[k]] = 255;
      } else {
        tinta += cuantos;
      }
    }
    return tinta;
  }

  // ---- Reconocimiento --------------------------------------------------

  var FASES = {
    'loading tesseract core': 'Cargando el motor…',
    'initializing tesseract': 'Preparando…',
    'loading language traineddata': 'Cargando el español…',
    'initializing api': 'Casi listo…',
    'recognizing text': 'Leyendo el ticket…'
  };

  /**
   * @param {HTMLCanvasElement|string} imagen
   * @param {Object} op { alProgreso(fraccion, texto), idioma }
   * @returns {Promise<{texto, confianza, confianzaPorLinea, lineas, motor}>}
   */
  function analizar(imagen, op) {
    op = op || {};
    var idioma = op.idioma || 'spa';

    var d = disponible();
    if (!d.ok) {
      return Promise.reject(new Error(d.motivo === 'file'
        ? 'El lector de tickets necesita que la app se abra con INICIAR.bat. ' +
          'Abriendo index.html directamente, el navegador bloquea el motor de OCR.'
        : 'Este navegador no admite los trabajadores web que necesita el OCR.'));
    }

    return cargarMotor().then(function (Tesseract) {
      var trabajador = null;

      function progreso(m) {
        if (!op.alProgreso) return;
        var texto = FASES[m.status] || m.status || '';
        var frac = typeof m.progress === 'number' ? m.progress : 0;
        // Cargar el motor cuenta como la primera mitad de la barra
        var global = (m.status === 'recognizing text') ? 0.5 + frac * 0.5 : frac * 0.5;
        op.alProgreso(global, texto);
      }

      return Tesseract.createWorker(idioma, 1, {
        workerPath: RUTA + 'worker.min.js',
        corePath: RUTA,
        langPath: RUTA + 'lang',
        gzip: true,
        logger: progreso,
        errorHandler: function (e) { console.error('OCR:', e); }
      }).then(function (t) {
        trabajador = t;
        // Un ticket es un bloque de texto en una sola columna
        return trabajador.setParameters({
          tessedit_pageseg_mode: '4',                     // columna única de texto variable
          preserve_interword_spaces: '1',
          tessedit_char_blacklist: '|~`^'
        }).then(function () {
          return trabajador.recognize(imagen);
        });
      }).then(function (res) {
        var lineas = (res.data.lines || []).map(function (l) {
          return { texto: (l.text || '').replace(/\n$/, ''), confianza: l.confidence };
        });
        var texto = lineas.length
          ? lineas.map(function (l) { return l.texto; }).join('\n')
          : (res.data.text || '');

        return trabajador.terminate().then(function () {
          return {
            texto: texto,
            confianza: res.data.confidence,
            confianzaPorLinea: lineas.map(function (l) { return l.confianza; }),
            lineas: lineas,
            motor: 'tesseract.js 6 · ' + idioma
          };
        });
      }).catch(function (e) {
        if (trabajador) { try { trabajador.terminate(); } catch (x) {} }
        throw e;
      });
    });
  }

  /**
   * Prepara la imagen para el OCR:
   *
   *   recortar y girar + ampliar a ~1600 px
   *     -> gris -> contraste -> mediana -> umbral adaptativo -> despecado
   *
   * El orden está medido, no elegido a ojo. Probamos a quitar el ruido ANTES
   * de ampliar (que en teoría es lo correcto, porque el grano todavía no se
   * ha convertido en borrones) y el acierto sobre un ticket limpio se
   * desplomó del 100 % al 50 %: a tamaño original los trazos miden 2 o 3
   * píxeles y la mediana se los come. Ampliar primero engorda los trazos lo
   * suficiente para que el filtro no les haga daño, y del ruido ya se
   * encarga el despecado por manchas.
   */
  function preparar(img, op) {
    op = op || {};
    var canvas = aCanvas(img, op);
    limpiar(canvas, op);
    return canvas;
  }

  /** Todo el proceso de una vez: imagen -> ticket ya interpretado. */
  function leerTicket(fuente, op) {
    op = op || {};
    return cargarImagen(fuente).then(function (img) {
      var canvas = preparar(img, op);
      if (op.alPrevia) op.alPrevia(canvas);
      return analizar(canvas, op).then(function (r) {
        var ticket = Parser.analizar(r.texto, {
          confianzaPorLinea: r.confianzaPorLinea,
          umbralConfianza: 70
        });
        ticket.confianza = r.confianza;
        ticket.motor = r.motor;
        ticket.escaneado = Date.now();
        return { ticket: ticket, ocr: r, canvas: canvas };
      });
    });
  }

  return {
    disponible: disponible,
    cargarMotor: cargarMotor,
    cargarImagen: cargarImagen,
    aCanvas: aCanvas,
    limpiar: limpiar,
    preparar: preparar,
    analizar: analizar,
    leerTicket: leerTicket
  };
})();
