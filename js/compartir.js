/* =========================================================================
   COMPARTIR, EXPORTAR E IMPORTAR
   -------------------------------------------------------------------------
   Sin servidor no hay sincronización en tiempo real, así que se comparte
   como hace Tricount con sus enlaces, pero llevando los datos DENTRO del
   propio enlace: el grupo se comprime, se mete en el ancla de la URL y
   quien la abre lo importa. También hay código QR, archivo de copia de
   seguridad y exportación a CSV.
   ========================================================================= */

var Compartir = (function () {
  'use strict';

  // ---- Compresión ------------------------------------------------------

  function hayCompresion() {
    return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
  }

  function aBase64Url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function deBase64Url(txt) {
    var s = txt.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function textoABytes(t) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(t);
    var utf8 = unescape(encodeURIComponent(t));
    var b = new Uint8Array(utf8.length);
    for (var i = 0; i < utf8.length; i++) b[i] = utf8.charCodeAt(i);
    return b;
  }

  function bytesATexto(b) {
    if (typeof TextDecoder === 'function') return new TextDecoder().decode(b);
    var s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return decodeURIComponent(escape(s));
  }

  // Lo más que puede ocupar un grupo al abrirlo desde un enlace. Es lo que
  // cabe con holgura en el almacén del navegador (unos 5 MB para todo): un
  // grupo de miles de gastos ocupa bastante menos.
  var TOPE_ENLACE = 2 * 1024 * 1024;
  var DEMASIADO = 'El enlace trae demasiados datos para ser un grupo. Pide que te lo pasen como archivo.';

  /** objeto -> cadena para meter en la URL. Prefijo z = comprimido, j = plano. */
  function comprimir(obj) {
    var json = JSON.stringify(obj);
    if (!hayCompresion()) return Promise.resolve('j' + aBase64Url(textoABytes(json)));

    var cs = new CompressionStream('deflate-raw');
    var escritor = cs.writable.getWriter();
    escritor.write(textoABytes(json));
    escritor.close();
    return new Response(cs.readable).arrayBuffer()
      .then(function (buf) { return 'z' + aBase64Url(new Uint8Array(buf)); })
      .catch(function () { return 'j' + aBase64Url(textoABytes(json)); });
  }

  function descomprimir(carga) {
    var tipo = carga.charAt(0);
    var cuerpo = carga.slice(1);
    var bytes;
    try { bytes = deBase64Url(cuerpo); }
    catch (e) { return Promise.reject(new Error('El enlace está mal escrito o incompleto.')); }

    if (tipo === 'j') {
      if (bytes.length > TOPE_ENLACE) return Promise.reject(new Error(DEMASIADO));
      try { return Promise.resolve(JSON.parse(bytesATexto(bytes))); }
      catch (e) { return Promise.reject(new Error('El enlace no se entiende.')); }
    }
    if (tipo !== 'z') return Promise.reject(new Error('El enlace no es de esta app.'));
    if (!hayCompresion()) {
      return Promise.reject(new Error('Este navegador no puede descomprimir el enlace. ' +
        'Prueba a importar el archivo de copia de seguridad.'));
    }

    // Se lee por trozos y con tope: un enlace de pocos KB podría estar
    // fabricado para inflarse hasta cientos de MB y colgar el móvil.
    var TOPE = TOPE_ENLACE;
    var ds = new DecompressionStream('deflate-raw');
    var escritor = ds.writable.getWriter();
    escritor.write(bytes).catch(function () {});
    escritor.close().catch(function () {});

    var lector = ds.readable.getReader();
    var trozos = [], total = 0;

    function leerTrozo() {
      return lector.read().then(function (r) {
        if (r.done) return;
        total += r.value.length;
        if (total > TOPE) {
          lector.cancel().catch(function () {});
          throw new Error(DEMASIADO);
        }
        trozos.push(r.value);
        return leerTrozo();
      });
    }

    return leerTrozo().then(function () {
      var todo = new Uint8Array(total), pos = 0;
      trozos.forEach(function (t) { todo.set(t, pos); pos += t.length; });
      try { return JSON.parse(bytesATexto(todo)); }
      catch (e) { throw new Error('El enlace no se entiende.'); }
    }, function (e) {
      throw new Error(e && e.message && e.message.indexOf('demasiados') >= 0
        ? e.message : 'El enlace está dañado o incompleto.');
    });
  }

  // ---- Enlaces ---------------------------------------------------------

  function urlBase() {
    return location.origin + location.pathname;
  }

  /** Lo que viaja de verdad en el enlace de un grupo. */
  function paqueteDeEnlace(g) {
    var paquete = Estado.exportarGrupo(g.id);
    // Las fotos no viajan en el enlace: harían la URL descomunal
    paquete.gastos = paquete.gastos.map(function (x) {
      var c = Util.clonar(x);
      delete c.imagenId;
      if (c.ticket) delete c.ticket.textoBruto;
      return c;
    });
    return paquete;
  }

  /** ¿Se podrá abrir el enlace? Se mide como al abrirlo: en bytes, ya descomprimido. */
  function cabeEnEnlace(g) {
    return textoABytes(JSON.stringify(paqueteDeEnlace(g))).length <= TOPE_ENLACE;
  }

  function enlaceDeGrupo(g) {
    return comprimir(paqueteDeEnlace(g)).then(function (carga) {
      return urlBase() + '#/i/' + carga;
    });
  }

  // ---- Hoja de compartir ----------------------------------------------

  function hojaCompartir(g) {
    var h = UI.hoja({
      titulo: 'Compartir «' + g.nombre + '»',
      cuerpo: '<div class="centro" style="padding:26px"><span class="cargando"></span>' +
              '<div class="mini mt-2">Preparando el enlace…</div></div>'
    });

    enlaceDeGrupo(g).then(function (enlace) {
      var bytes = enlace.length;
      var cabeQR = bytes <= QR.capacidadMaxima();
      var esLocal = location.protocol === 'file:';

      var cuerpo = '';

      var esRedLocal = location.protocol === 'http:' &&
        /^(\d{1,3}\.){3}\d{1,3}$|^localhost$|^127\./.test(location.hostname);

      if (esLocal) {
        cuerpo += UI.aviso('Has abierto la app haciendo doble clic en <b>index.html</b>. ' +
          'Este enlace solo se abre en este ordenador. Para compartirlo, la app tiene que ' +
          'estar publicada en internet.', 'atencion');
      } else if (esRedLocal) {
        cuerpo += UI.aviso('La app se está sirviendo desde tu ordenador (<code>' +
          Util.esc(location.host) + '</code>). <b>El enlace solo abre en esta misma wifi y ' +
          'con el ordenador encendido.</b> Para mandarlo a cualquiera, la app tiene que estar ' +
          'publicada en internet. Mientras tanto, «Guardar como archivo» funciona siempre.', 'atencion');
      }

      if (!cabeEnEnlace(g)) {
        cuerpo += UI.aviso('Este grupo tiene tantos datos que el enlace no se podrá abrir en otro móvil. ' +
          'Usa «Guardar como archivo» y manda el archivo.', 'atencion');
      }

      cuerpo += '<p class="mini">El enlace lleva dentro todos los gastos del grupo. ' +
        'Quien lo abra podrá importarlo en su móvil. No pasa por ningún servidor.</p>';

      if (cabeQR) {
        cuerpo += '<div class="centro mt-2"><canvas id="qr-lienzo" ' +
          'style="max-width:100%;border-radius:12px;background:#fff"></canvas></div>' +
          '<p class="mini centro">Enfoca este código con la cámara del móvil.</p>';
      } else {
        cuerpo += UI.aviso('El grupo tiene demasiados datos para caber en un código QR (' +
          Math.round(bytes / 1024) + ' KB). Usa el enlace o el archivo de copia.', 'info');
      }

      cuerpo += '<div class="campo mt-2"><label>Enlace</label>' +
        '<textarea readonly id="qr-enlace" style="font-size:11px;min-height:76px" ' +
        'class="rompe">' + Util.esc(enlace) + '</textarea>' +
        '<div class="pista">' + bytes.toLocaleString('es-ES') + ' caracteres</div></div>';

      cuerpo += '<div class="fila-flex">' +
        '<button class="btn btn--primario crecer" data-enviar>Compartir</button>' +
        '<button class="btn crecer" data-copiar>Copiar</button>' +
        '</div>' +
        '<button class="btn btn--bloque mt-1" data-archivo>Guardar como archivo</button>';

      h.elemento.querySelector('.hoja__cuerpo').innerHTML = cuerpo;

      if (cabeQR) {
        QR.aCanvas(enlace, {
          canvas: h.elemento.querySelector('#qr-lienzo'),
          lado: 300,
          color: '#101418',
          fondo: '#FFFFFF'
        });
      }

      h.elemento.addEventListener('click', function (e) {
        if (e.target.closest('[data-copiar]')) return UI.copiar(enlace);
        if (e.target.closest('[data-enviar]')) {
          return UI.compartir({
            title: g.nombre,
            text: 'Gastos de «' + g.nombre + '». Abre el enlace para verlos.',
            url: enlace
          });
        }
        if (e.target.closest('[data-archivo]')) {
          h.cerrar();
          exportarArchivo(g);
        }
      });
    }).catch(function (e) {
      h.elemento.querySelector('.hoja__cuerpo').innerHTML =
        UI.aviso('No se ha podido preparar el enlace: ' + Util.esc(e.message), 'error');
    });
  }

  // ---- Abrir un enlace recibido ---------------------------------------

  function abrirDesdeEnlace(carga) {
    var h = UI.hoja({
      titulo: 'Importar',
      cuerpo: '<div class="centro" style="padding:26px"><span class="cargando"></span>' +
              '<div class="mini mt-2">Leyendo el enlace…</div></div>',
      cerrable: false
    });

    descomprimir(carga).then(function (paquete) {
      var g = (paquete.grupos || [])[0];
      if (!g) throw new Error('El enlace no trae ningún grupo.');

      var yaLoTengo = !!Estado.grupo(g.id);
      // Si lo borraste, se dice antes de prometer nada, y se ofrece recuperarlo
      var borrado = yaLoTengo ? null : Estado.grupoBorrado(g.id);
      var nGastos = (Array.isArray(paquete.gastos) ? paquete.gastos : [])
        .filter(function (x) { return x && x.grupoId === g.id; }).length;

      h.elemento.querySelector('.hoja__cabecera h2').textContent =
        yaLoTengo ? 'Actualizar el grupo' : (borrado !== null ? 'Un grupo que borraste' : 'Grupo recibido');

      h.elemento.querySelector('.hoja__cuerpo').innerHTML =
        '<div class="fila-flex mb-2">' +
          '<div class="avatar-grupo">' + Util.esc(g.emoji || '👛') + '</div>' +
          '<div><div class="fila__titulo">' + Util.esc(g.nombre) + '</div>' +
          '<div class="fila__sub">' + Util.plural((g.participantes || []).length, 'persona') +
          ' · ' + Util.plural(nGastos, 'gasto') + '</div></div>' +
        '</div>' +
        (yaLoTengo
          ? UI.aviso('Ya tienes este grupo. Se van a <b>fusionar</b> los datos: de cada gasto ' +
            'se queda la versión más reciente y se te dirá qué ha cambiado.', 'info')
          : borrado !== null
            ? UI.aviso('Borraste este grupo el ' + Util.esc(fechaDeMarca(borrado)) + '. ' +
              '¿Quieres volver a añadirlo? Vuelve con sus gastos y con lo nuevo que traiga el enlace.', 'atencion')
            : UI.aviso('Se añadirá a tus grupos. Nada de esto sale de tu dispositivo.', 'info'));

      var pie = document.createElement('div');
      pie.className = 'hoja__pie';
      pie.innerHTML =
        '<button class="btn" data-no>Ahora no</button>' +
        '<button class="btn btn--primario" data-si>' +
        (yaLoTengo ? 'Fusionar' : borrado !== null ? 'Volver a añadirlo' : 'Añadir el grupo') + '</button>';
      h.elemento.appendChild(pie);

      pie.addEventListener('click', function (e) {
        if (e.target.closest('[data-no]')) { h.cerrar(); return; }
        if (!e.target.closest('[data-si]')) return;

        // Un enlace solo puede tocar el grupo que se acaba de enseñar
        var r = Estado.importar(paquete, { origen: 'enlace', soloGrupo: g.id, reincorporar: borrado !== null });
        h.cerrar();
        if (!r.ok) { UI.brindis(r.error, 'error'); return; }
        if (!Estado.grupo(g.id)) { mostrarResumenImportacion(r.resumen); return; }
        App.ir('#/g/' + g.id);
        setTimeout(function () {
          if (r.resumen.gruposNuevosIds.indexOf(g.id) >= 0) {
            preguntarQuienEres(Estado.grupo(g.id), function () { mostrarResumenImportacion(r.resumen); });
          } else {
            mostrarResumenImportacion(r.resumen);
          }
        }, 260);
      });
    }).catch(function (e) {
      h.elemento.querySelector('.hoja__cuerpo').innerHTML =
        UI.aviso('No se ha podido leer el enlace.<br>' + Util.esc(e.message), 'error');
      var pie = document.createElement('div');
      pie.className = 'hoja__pie';
      pie.innerHTML = '<button class="btn btn--primario" data-cerrar-todo>Cerrar</button>';
      h.elemento.appendChild(pie);
      pie.addEventListener('click', function () { h.cerrar(); });
    });
  }

  /**
   * Al recibir un grupo nuevo, cada uno dice quién es. Antes se heredaba el
   * «tú» de quien mandaba el enlace, y veías su saldo como si fuera el tuyo.
   */
  function preguntarQuienEres(g, despues) {
    if (!g) { if (despues) despues(); return; }
    var hecho = false;
    UI.hoja({
      titulo: '¿Quién eres en «' + g.nombre + '»?',
      cuerpo: '<p class="mini">Así la app te enseña lo que debes tú y lo que te deben a ti.</p>' +
        '<div class="lista">' + g.participantes.map(function (p) {
          return '<button class="fila" data-soy="' + p.id + '">' + Util.avatar(p) +
            '<div class="fila__medio"><div class="fila__titulo">' + Util.esc(p.nombre) + '</div></div>' +
            '<span class="mini">›</span></button>';
        }).join('') + '</div>',
      acciones: [{ texto: 'No estoy en la lista', alPulsar: function (h) { hecho = true; h.cerrar(); if (despues) despues(); } }],
      alCerrar: function () { if (!hecho && despues) despues(); },
      alAbrir: function (el, h) {
        el.addEventListener('click', function (e) {
          var b = e.target.closest('[data-soy]');
          if (!b) return;
          g.yo = b.getAttribute('data-soy');
          Estado.guardarGrupo(g);
          hecho = true;
          h.cerrar();
          if (despues) setTimeout(despues, 240);
        });
      }
    });
  }

  /** Marca de tiempo -> «12 de octubre de 2026». */
  function fechaDeMarca(ts) {
    var d = new Date(ts || 0);
    function dos(n) { return (n < 10 ? '0' : '') + n; }
    return Util.fechaLarga(d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()));
  }

  function mostrarResumenImportacion(r) {
    var deDonde = r.origen === 'enlace' ? 'en el enlace' : 'en el archivo';
    var partes = [];
    if (r.gruposRecuperados) partes.push(Util.plural(r.gruposRecuperados, 'grupo recuperado', 'grupos recuperados'));
    if (r.gruposNuevos - (r.gruposRecuperados || 0) > 0) {
      partes.push(Util.plural(r.gruposNuevos - (r.gruposRecuperados || 0), 'grupo nuevo', 'grupos nuevos'));
    }
    if (r.gastosNuevos) partes.push(Util.plural(r.gastosNuevos, 'gasto nuevo', 'gastos nuevos'));
    if (r.gastosActualizados) partes.push(r.gastosActualizados + ' actualizados');
    if (r.borradosAqui) partes.push(r.borradosAqui + ' borrados también aquí');
    if (!partes.length) partes.push('nada nuevo, ya lo tenías todo');

    var avisos = [];
    (r.noCuadran || []).forEach(function (c) {
      avisos.push({ ico: '⚠️', titulo: c.titulo, texto: 'Importado, pero no cuadra: ' + c.motivo });
    });
    (r.rechazados || []).forEach(function (c) {
      avisos.push({ ico: '⛔', titulo: c.titulo, texto: 'No se ha importado: ' + c.motivo });
    });
    (r.descartados || []).forEach(function (t) {
      avisos.push({ ico: '✂️', titulo: 'Se ha quedado fuera', texto: t });
    });
    if (r.gruposNoResucitados) {
      avisos.push({ ico: '🗑️', titulo: Util.plural(r.gruposNoResucitados, 'grupo', 'grupos') + ' que habías borrado',
                    texto: 'Venía' + (r.gruposNoResucitados === 1 ? '' : 'n') + ' ' + deDonde +
                      (r.gastosDeGruposBorrados ? ' (con ' + Util.plural(r.gastosDeGruposBorrados, 'gasto', 'gastos') + ')' : '') +
                      ', pero no se ha' + (r.gruposNoResucitados === 1 ? '' : 'n') + ' vuelto a añadir.' });
    }
    if (r.noResucitados) {
      avisos.push({ ico: '🗑️', titulo: Util.plural(r.noResucitados, 'gasto', 'gastos') + ' que ya habías borrado',
                    texto: 'Venían ' + deDonde + ', pero no se han vuelto a añadir.' });
    }
    (r.conflictos || []).forEach(function (c) {
      avisos.push({ ico: '↔️', titulo: c.titulo, texto: c.resuelto });
    });

    if (!avisos.length) {
      UI.brindis('Importado: ' + partes.join(', '), 'ok', 3600);
      return;
    }

    UI.hoja({
      titulo: 'Importado',
      cuerpo: '<p>' + Util.esc(partes.join(', ')) + '.</p>' +
        '<div class="seccion-titulo">Conviene que lo mires</div>' +
        '<div class="lista">' + avisos.map(function (c) {
          return '<div class="fila"><span>' + c.ico + '</span><div class="fila__medio">' +
            '<div class="fila__titulo" style="white-space:normal">' + Util.esc(c.titulo) + '</div>' +
            '<div class="fila__sub" style="white-space:normal">' + Util.esc(c.texto) + '</div></div></div>';
        }).join('') + '</div>',
      acciones: [{ texto: 'Entendido', clase: 'btn--primario', alPulsar: function (h) { h.cerrar(); } }]
    });
  }

  // ---- Archivos --------------------------------------------------------

  function exportarArchivo(g) {
    var paquete = g ? Estado.exportarGrupo(g.id) : Estado.exportarTodo();
    var nombre = g
      ? 'gastos-' + limpiarNombreArchivo(g.nombre) + '-' + Util.hoyISO() + '.json'
      : 'gastos-copia-' + Util.hoyISO() + '.json';
    UI.descargar(nombre, JSON.stringify(paquete, null, 2));
    UI.brindis('Archivo guardado', 'ok');
  }

  function limpiarNombreArchivo(s) {
    return Util.normalizar(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'grupo';
  }

  function importarArchivo() {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.addEventListener('change', function () {
      var f = inp.files[0];
      if (!f) return;
      var lector = new FileReader();
      lector.onload = function () {
        var paquete;
        try { paquete = JSON.parse(lector.result); }
        catch (e) { UI.brindis('El archivo no es un JSON válido', 'error'); return; }
        importarPaquete(paquete);
      };
      lector.onerror = function () { UI.brindis('No se ha podido leer el archivo', 'error'); };
      lector.readAsText(f);
    });
    inp.click();
  }

  /**
   * Importa lo que había en un archivo. Si es una copia de seguridad de
   * OTRO dispositivo, antes se pregunta de quién es: si es tuya se recupera
   * tal cual; si es de otra persona, no heredas su «tú», ni sus archivados,
   * ni vuelve lo que tú borraste.
   */
  function importarPaquete(paquete) {
    if (Estado.tipoDeCopia(paquete) !== 'dudosa') { importarYContar(paquete, undefined); return; }
    // Cerrar la hoja (✕, tocar fuera o Atrás) no es contestar: no se importa nada
    var esMia = null;
    UI.hoja({
      titulo: 'Importar una copia',
      cuerpo: '<p>¿Es una copia tuya (de otro móvil tuyo) o de otra persona?</p>' +
        '<p class="mini">Si es tuya, se recupera todo tal cual, también lo que hayas borrado aquí después. ' +
        'Si es de otra persona, te preguntaremos quién eres en cada grupo nuevo.</p>',
      acciones: [
        { texto: 'De otra persona', alPulsar: function (h) { esMia = false; h.cerrar(); } },
        { texto: 'Es mía', clase: 'btn--primario', alPulsar: function (h) { esMia = true; h.cerrar(); } }
      ],
      alCerrar: function () {
        if (esMia === null) { UI.brindis('No se ha importado nada'); return; }
        var respuesta = esMia;
        setTimeout(function () { importarYContar(paquete, respuesta); }, 240);
      }
    });
  }

  function importarYContar(paquete, copiaPropia) {
    var r = Estado.importar(paquete, { origen: 'archivo', copiaPropia: copiaPropia });
    if (!r.ok) { UI.brindis(r.error, 'error', 6000); return; }
    // En cada grupo nuevo en el que no se sabe quién eres, se pregunta
    var porPreguntar = r.resumen.gruposNuevosIds
      .map(function (id) { return Estado.grupo(id); })
      .filter(function (g) { return g && !g.yo; });
    (function siguiente() {
      var g = porPreguntar.shift();
      if (!g) { mostrarResumenImportacion(r.resumen); return; }
      preguntarQuienEres(g, siguiente);
    })();
  }

  // ---- CSV -------------------------------------------------------------

  function csvCampo(v) {
    var s = String(v === null || v === undefined ? '' : v);
    // Un título que empiece por = + @ (o un - que no sea un número negativo)
    // Excel lo ejecuta como fórmula. Si llega en un enlace ajeno, podría ser
    // una trampa: se desactiva con un apóstrofo delante.
    if (/^[=+@\t\r]/.test(s) || /^-(?![\d,.]+$)/.test(s)) s = "'" + s;
    if (/[;"\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function numeroES(centimos) {
    // Con coma decimal, que es lo que espera Excel en español
    return Util.dineroPlano(centimos);
  }

  function descargarCSV(g) {
    var gastos = Estado.gastosDe(g.id);
    if (!gastos.length) { UI.brindis('No hay nada que exportar', 'error'); return; }

    var ids = Modelo.idsDe(g);
    var cab = ['Fecha', 'Título', 'Categoría', 'Tipo', 'Importe', 'Divisa',
               'Importe en ' + g.divisaBase, 'Pagado por', 'Reparto'];
    for (var i = 0; i < g.participantes.length; i++) {
      cab.push('Le toca a ' + g.participantes[i].nombre);
    }
    cab.push('Nota');

    var filas = [cab.map(csvCampo).join(';')];

    for (i = 0; i < gastos.length; i++) {
      var x = gastos[i];
      var enBase = Calculo.gastoEnBase(x, ids);
      var pagadores = (x.pagadores || []).map(function (p) {
        return Modelo.nombre(g, p.participanteId) +
          ((x.pagadores.length > 1) ? ' (' + numeroES(p.centimos) + ')' : '');
      }).join(' + ');

      var modoNombre = x.tipo === 'pago' ? 'Reembolso' : x.reparto.modo;
      for (var k = 0; k < Modelo.MODOS_REPARTO.length; k++) {
        if (Modelo.MODOS_REPARTO[k].id === x.reparto.modo && x.tipo !== 'pago') {
          modoNombre = Modelo.MODOS_REPARTO[k].nombre;
        }
      }

      var fila = [
        x.fecha,
        x.titulo,
        Categorias.get(x.categoria).nombre,
        x.tipo === 'pago' ? 'Reembolso' : 'Gasto',
        numeroES(x.totalCentimos),
        x.divisa,
        numeroES(enBase.totalBase),
        pagadores,
        modoNombre
      ];
      for (var j = 0; j < ids.length; j++) fila.push(numeroES(enBase.debido[ids[j]] || 0));
      fila.push(x.nota || '');
      filas.push(fila.map(csvCampo).join(';'));
    }

    // Fila de totales
    var bal = Estado.balancesDe(g.id);
    var totales = ['', 'TOTAL', '', '', '', '', numeroES(Calculo.totalGastado(gastos)), '', ''];
    for (j = 0; j < ids.length; j++) totales.push(numeroES(bal.debido[ids[j]] || 0));
    totales.push('');
    filas.push('');
    filas.push(totales.map(csvCampo).join(';'));

    // Fila de saldos
    var saldos = ['', 'SALDO (+ le deben / - debe)', '', '', '', '', '', '', ''];
    for (j = 0; j < ids.length; j++) saldos.push(numeroES(bal.neto[ids[j]] || 0));
    saldos.push('');
    filas.push(saldos.map(csvCampo).join(';'));

    // El BOM es lo que hace que Excel abra bien las tildes
    var contenido = '﻿' + filas.join('\r\n');
    UI.descargar('gastos-' + limpiarNombreArchivo(g.nombre) + '-' + Util.hoyISO() + '.csv',
                 contenido, 'text/csv;charset=utf-8');
    UI.brindis('CSV descargado', 'ok');
  }

  return {
    comprimir: comprimir,
    descomprimir: descomprimir,
    enlaceDeGrupo: enlaceDeGrupo,
    hojaCompartir: hojaCompartir,
    abrirDesdeEnlace: abrirDesdeEnlace,
    exportarArchivo: exportarArchivo,
    importarArchivo: importarArchivo,
    importarPaquete: importarPaquete,
    mostrarResumenImportacion: mostrarResumenImportacion,
    descargarCSV: descargarCSV
  };
})();
