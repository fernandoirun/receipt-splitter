/* =========================================================================
   PARSER DE TICKETS ESPAÑOLES
   -------------------------------------------------------------------------
   Convierte el texto crudo que devuelve el OCR en una lista de artículos
   con su cantidad y su precio, más los cargos (IVA aparte, propina,
   servicio) y los descuentos.

   Detalle importante y fácil de meter la pata: en los tickets de
   supermercado españoles el IVA va INCLUIDO en el precio de cada artículo,
   y el cuadro «IVA / BASE / CUOTA» del final es solo informativo. Si lo
   sumáramos como un cargo más, el ticket saldría cobrado dos veces. En los
   tickets de restaurante, en cambio, muchas veces el IVA sí se suma aparte
   al subtotal. Por eso, al final, el parser prueba varias combinaciones y
   se queda con la que cuadra con el total impreso en el ticket.
   ========================================================================= */

var Parser = (function () {
  'use strict';

  // ---- Palabras clave -------------------------------------------------

  // Se incluyen las palabras de catalán, euskera, gallego y de los idiomas
  // de los viajes más habituales. Sin ellas, un «SUMME» o un «TOTALE» se
  // tomaba por un producto más y el ticket salía al doble... diciendo que
  // cuadraba.
  var PAL_TOTAL_FUERTE = ['TOTAL A PAGAR', 'TOTAL FACTURA', 'IMPORTE TOTAL', 'IMPORT TOTAL',
                          'TOTAL COMPRA', 'TOTAL TICKET', 'A PAGAR', 'TOTAL EUR', 'TOTAL EUROS',
                          'GUZTIRA', 'ORDAINTZEKO', 'TOTAL A PAGAMENTO',
                          'SUMME', 'GESAMT', 'GESAMTSUMME', 'ZU ZAHLEN', 'TOTALE',
                          'TOTALE EURO', 'AMOUNT DUE', 'TOTAL DUE', 'BALANCE DUE', 'GRAND TOTAL',
                          'TOTAL TTC', 'NET A PAYER', 'A PAYER', 'TOTAL A PAGAR EUR',
                          'TOTAL (€)', 'TOTAL(€)', 'TOTAL (EUR)', 'TOTAL (E)'];
  var PAL_TOTAL        = ['TOTAL', 'TOTAAL', 'SUMA'];
  // «TOTAL (IVA INCLUIDO)» o «TOTAL CON PROPINA» son el total, aunque
  // mencionen el IVA o la propina.
  var RE_TOTAL_CON     = /(?:^|[^A-Z0-9])(?:INCLUIDOS?|INCLUIDAS?|INCL|INC|CON PROPINA|CON SERVICIO|CON IVA|IVA INCL)(?:$|[^A-Z0-9])/;
  // «TOTAL COMIDA 24,00» a mitad del ticket es la suma de una parte, no el
  // total: si se tomara por el total, lo que viene detrás se perdería y el
  // ticket cuadraría en silencio con la mitad.
  var RE_TOTAL_SECCION = /^TOTAL (?:DE |DEL |EN )?(?:COMIDAS?|BEBIDAS?|COCINA|BARRA|TERRAZA|CARTA|MENUS?|VINOS?|POSTRES?|CAFES?|COPAS?|HABITACION(?:ES)?|ALOJAMIENTO|ESTANCIA|RESTAURANTE|CAFETERIA|MINIBAR|EXTRAS?|SECCION|FAMILIA|DEPARTAMENTO)(?:$|[^A-Z0-9])/;
  var PAL_SUBTOTAL     = ['SUBTOTAL', 'SUB TOTAL', 'SUB-TOTAL', 'BASE IMPONIBLE', 'B. IMPONIBLE',
                          'BASE IMPOSABLE', 'ZWISCHENSUMME', 'SUBTOTALE', 'TOTAL HT', 'NETTO'];
  var PAL_IVA          = ['IVA', 'I.V.A', 'I.V.A.', 'IGIC', 'IPSI', 'IMPUESTO', 'IMPUESTOS',
                          'IVE', 'BEZ', 'MWST', 'MWST.', 'UST', 'TVA', 'VAT', 'TAX'];
  // El «cubierto» NO es propina: se cobra por comensal, así que es un
  // producto más y solo lo paga quien estaba.
  var PAL_PROPINA      = ['PROPINA', 'SERVICIO', 'SERVEI', 'ZERBITZUA', 'TIP', 'TIPS',
                          'TRINKGELD', 'SERVIZIO', 'SERVICE', 'POURBOIRE', 'GRATUITY', 'MANCIA'];
  var PAL_DESCUENTO    = ['DESCUENTO', 'DTO', 'DTO.', 'DCTO', 'AHORRO', 'PROMOCION',
                          'PROMOCIÓN', 'OFERTA', 'CUPON', 'CUPÓN', 'DESCOMPTE', 'DISCOUNT',
                          'RABATT', 'SCONTO', 'REMISE'];
  var PAL_PAGO         = ['EFECTIVO', 'TARJETA', 'CAMBIO', 'ENTREGADO', 'ENTREGA',
                          'VISA', 'MASTERCARD', 'MAESTRO', 'CONTACTLESS', 'A DEVOLVER',
                          'SU CAMBIO', 'PAGO CON', 'FORMA DE PAGO', 'BIZUM', 'DEVOLUCION',
                          'EFECTIU', 'TARGETA', 'TXARTELA', 'CARD', 'CASH', 'CREDIT', 'DEBIT',
                          'KARTE', 'BARGELD', 'ESPECES', 'RENDU', 'CONTANTI', 'BANCOMAT',
                          'RUCKGELD', 'RUECKGELD', 'WECHSELGELD', 'GEGEBEN', 'CHANGE DUE'];
  // Palabras de pago que solo cuentan cuando son TODA la etiqueta de la línea
  // y van DESPUÉS del total («BAR 10,00» es «pagado en efectivo» en alemán).
  // Antes del total, «BAR 25,00» es lo que se tomó en el bar del hotel.
  var PAL_PAGO_SOLA    = ['BAR', 'CARTA', 'RESTO', 'CAMBIO', 'CHANGE'];
  // Información de la tarjeta de cliente: ni productos ni descuentos (el
  // descuento ya va restado en su línea). Si el importe es negativo, sí es
  // un descuento («Lidl Plus -0,20»).
  var PAL_INFO         = ['SALDO', 'ACUMULADO', 'LIDL PLUS'];
  // El resumen de lo ahorrado repite descuentos que ya están en su línea:
  // no se resta nunca, aunque venga en negativo.
  var PAL_RESUMEN_AHORRO = ['TOTAL AHORRO', 'AHORRO TOTAL', 'HA AHORRADO', 'HAS AHORRADO', 'AHORRADO',
                            'HAN AHORRADO', 'TOTAL DESCUENTOS', 'TOTAL DTO', 'TOTAL DTOS'];
  // OJO: aquí NO valen palabras que puedan aparecer en el nombre de un
  // producto. «BASE», «TIPO», «PRECIO» u «ORIGINAL» se han quitado a
  // propósito: «BASE DE PIZZA» es un artículo, no una cabecera.
  var PAL_BASURA       = ['GRACIAS', 'VUELVA', 'CONSERVE', 'TICKET REGALO', 'ATENDIDO',
                          'CAJERO', 'OPERADOR', 'N.I.F', 'NIF', 'C.I.F', 'CIF',
                          'TELEFONO', 'TELÉFONO', 'TEL:', 'TEL.', 'FACTURA SIMPLIFICADA',
                          'WWW.', '.COM', 'HTTP', 'SOCIO', 'TARJETA CLIENTE', 'PUNTOS',
                          'DESCRIPCION', 'DESCRIPCIÓN', 'P. UNIT', 'IMPORTE (',
                          'PARKING', 'HORARIO', 'ATENCION AL CLIENTE',
                          'AUTORIZACION', 'TERMINAL', 'PAX', 'CAMARERO',
                          'FACTURA N', 'TICKET N'];
  // «MESA» no está en PAL_BASURA porque «VINO DE MESA» o «UVA DE MESA» son
  // productos. «MESA 5» no tiene importe y ya se descarta sola; aquí solo
  // sirve para que no se tome por el nombre de un producto.
  var PAL_NO_NOMBRE    = ['MESA', 'COMENSALES', 'COMENSAL', 'CLIENTE', 'FECHA', 'HORA'];
  // «SERVICIO DE PAN» o «SERVICIO DE MESA» se cobran por comensal, como el
  // cubierto: son productos, no propina.
  var RE_SERVICIO_PERSONA = /(?:^|[^A-Z0-9])SERVICIO (?:DE )?(?:PAN|MESA|CUBIERTO)(?:$|[^A-Z0-9])/;

  // ---- Expresiones regulares -----------------------------------------

  // Un importe: 12,34 · 1.234,56 · -1,50 · 12.34
  var RE_IMPORTE = /-?\d+(?:[.,]\d{3})*[.,]\d{2}(?!\d)/g;

  // 2 CERVEZA MAHOU  1,20  2,40   (cantidad, nombre, precio unitario, total)
  // La cantidad tiene como mucho 3 cifras: «1906 RESERVA ESPECIAL» es el
  // nombre de una cerveza, no 1906 unidades.
  var RE_ART_COMPLETO = /^(-?\d{1,3}(?:[.,]\d{1,3})?)\s+(.{2,}?)\s+(-?\d+(?:[.,]\d{3})*[.,]\d{2})\s+(-?\d+(?:[.,]\d{3})*[.,]\d{2})$/;

  // 1 PAN INTEGRAL  0,85          (cantidad, nombre, total)
  var RE_ART_CANT = /^(-?\d{1,3}(?:[.,]\d{1,3})?)\s+(.{2,}?)\s+(-?\d+(?:[.,]\d{3})*[.,]\d{2})$/;

  // QUESO CURADO  4,95            (nombre, total)
  var RE_ART_SIMPLE = /^(.{2,}?)\s+(-?\d+(?:[.,]\d{3})*[.,]\d{2})$/;

  // Nombre  x3  4,95  /  Nombre  3 x 1,65  4,95
  var RE_ART_X = /^(.{2,}?)\s+(?:x\s*)?(\d+(?:[.,]\d{1,3})?)\s*[xX*]\s*(-?\d+(?:[.,]\d{3})*[.,]\d{2})\s+(-?\d+(?:[.,]\d{3})*[.,]\d{2})$/;

  var RE_FECHA        = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/;
  var RE_HORA         = /\b\d{1,2}:\d{2}(:\d{2})?\b/;
  var RE_SEPARADOR    = /^[\s\-=_*.·—–]+$/;
  var RE_CODIGO_LARGO = /\b\d{9,}\b/;
  // Fila de la tabla de IVA: «10%  10,16  1,02» o, en Lidl, «A 4% 0,09 2,19 2,28»
  var RE_DESGLOSE_IVA = /^\s*(?:[A-Ea-e]\s+)?\d{1,2}(?:[.,]\d{1,2})?\s*%/;
  var RE_SOLO_LETRAS  = /^[^\d]*$/;
  var RE_PESO         = /(\d+(?:[.,]\d{1,3})?)\s*(KG|KGS|GR|G|L|LT|ML|UD|UDS|UNI)\b/i;

  // «1,234 kg 1,95 €/kg 2,41»  (peso, unidad, precio por unidad, total)
  var RE_LINEA_PESO   = /^(\d+[.,]\d{1,3})\s*(KGS?|GR?|LTS?|L)\b\s*[xX*]?\s*(\d+[.,]\d{2})\s*€?\s*\/\s*(?:KGS?|GR?|LTS?|L)\b\s*(-?\d+[.,]\d{2})$/i;

  // Lo mismo sin el total, debajo de un producto que ya lo trae (Lidl):
  //   Platano                 1,29 A
  //   0,866 kg x 1,49 EUR/kg
  var RE_PESO_DETALLE = /^(\d+[.,]\d{1,3})\s*(KGS?|GR?|LTS?|L)\b\s*[xX*]?\s*(\d+[.,]\d{2})\s*(?:€|EUR)?\s*\/\s*(?:KGS?|GR?|LTS?|L)\b$/i;

  // «2 X 3,99 7,98» (cantidad, precio unitario, total), con el nombre en la
  // línea de arriba. Así imprimen Alcampo, Eroski, Carrefour o Consum:
  //   CERVEZA MAHOU CLASICA PACK 6X33CL
  //   2 X 3,99   7,98
  var RE_LINEA_UNIDADES = /^(\d{1,3})\s*(?:UDS?\.?|UNID(?:ADES)?\.?)?\s*[xX*]\s*(\d+[.,]\d{2})\s*(?:€|EUR)?\s+(-?\d+[.,]\d{2})$/i;

  // «2 x 1,29» sin total: el detalle del producto de arriba (Lidl)
  var RE_MULTIPLICADOR = /^(\d{1,3})\s*(?:UDS?\.?)?\s*[xX*]\s*(\d+[.,]\d{2})\s*(?:€|EUR)?$/i;

  // Una línea que es solo un importe («1,78»)
  var RE_SOLO_IMPORTE = /^-?\d+(?:[.,]\d{3})*[.,]\d{2}$/;

  // CIF/NIF y forma jurídica, que acompañan al nombre del comercio
  var RE_CIF          = /(?:\b(?:C\.?\s?I\.?\s?F|N\.?\s?I\.?\s?F)\.?\s*:?\s*)?\b[A-Z]-?\d{7,8}[A-Z0-9]?\b/gi;
  var RE_SOCIEDAD     = /(^|[\s,])S\.?\s?[AL]\.?(?:\s?U\.?)?(?=[\s,]|$)/gi;
  var RE_DIRECCION    = /^(?:C\/|CL[\/.\s]|CALLE\s|AVDA|AVENIDA\s|AV\.|PZA|PLAZA\s|PL\.|CTRA|CARRETERA\s|PASEO\s|PS\.|POL\.|POLIGONO\s|CENTRO COMERCIAL|C\.\s?C\.)/;

  // ---- Auxiliares -----------------------------------------------------

  function mayus(s) {
    return String(s || '').toUpperCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  function escaparRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  var cacheRegex = {};

  /**
   * Regex de palabra clave con límites de palabra.
   *
   * Buscar la subcadena a pelo es un desastre: «ACEITE OLIVA» contiene
   * «IVA», y así el aceite de oliva del súper se convertía en una línea de
   * impuestos. Con límites de palabra, «IVA» solo casa cuando va suelta.
   * Si la palabra empieza o acaba en signo (".COM", "DTO."), en ese lado no
   * se exige límite.
   */
  function regexPalabra(p) {
    if (cacheRegex[p]) return cacheRegex[p];
    var ini = /^[A-Z0-9]/.test(p) ? '(?:^|[^A-Z0-9])' : '';
    var fin = /[A-Z0-9]$/.test(p) ? '(?:$|[^A-Z0-9])' : '';
    cacheRegex[p] = new RegExp(ini + escaparRegex(p) + fin);
    return cacheRegex[p];
  }

  function contiene(linea, palabras) {
    var L = mayus(linea);
    for (var i = 0; i < palabras.length; i++) {
      if (regexPalabra(mayus(palabras[i])).test(L)) return true;
    }
    return false;
  }

  /** "1.234,56" o "12.34" -> céntimos enteros */
  function importeACentimos(txt) {
    if (!txt) return 0;
    var t = String(txt).trim().replace(/[€$\s]/g, '');
    var neg = t.charAt(0) === '-';
    if (neg) t = t.slice(1);
    // Separador decimal = el último punto o coma que tenga 2 dígitos detrás
    var m = t.match(/^(.*)[.,](\d{2})$/);
    var c;
    if (m) {
      c = parseInt(m[1].replace(/[.,]/g, ''), 10) * 100 + parseInt(m[2], 10);
    } else {
      c = Math.round(parseFloat(t.replace(/\./g, '').replace(',', '.')) * 100);
    }
    if (!isFinite(c)) return 0;
    return neg ? -c : c;
  }

  /** "1,234" -> 1.234 (cantidades, no dinero) */
  function aNumero(txt) {
    var n = parseFloat(String(txt).replace(/\./g, '').replace(',', '.'));
    return isFinite(n) ? n : 1;
  }

  /**
   * Arregla las confusiones típicas del OCR SOLO en los trozos que ya
   * parecen números. No se toca el texto de los nombres, donde una O es
   * casi siempre una O de verdad.
   */
  function repararNumeros(linea) {
    var t = String(linea);

    // El OCR mete espacios dentro de los importes con muchísima frecuencia:
    // «9, 95», «12 ,50», «1. 234,56». Sin esto, esas líneas se pierden enteras.
    t = t.replace(/(\d)\s*([.,])\s*(\d{2})(?!\d)/g, '$1$2$3');
    t = t.replace(/(\d)\s*([.,])\s*(\d{3})(?=[.,]\d)/g, '$1$2$3');

    // El símbolo del euro pegado al número tampoco aporta nada
    t = t.replace(/(\d)\s*€/g, '$1 €');

    return t.replace(/[\dOoIlS|][\dOoIlS|.,]{2,}/g, function (trozo) {
      // Solo se repara si el trozo es mayoritariamente dígitos
      var digitos = (trozo.match(/\d/g) || []).length;
      if (digitos < trozo.replace(/[.,]/g, '').length / 2) return trozo;
      return trozo.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5');
    });
  }

  function limpiarNombre(s) {
    return String(s || '')
      .replace(/[€$]/g, ' ')
      .replace(/^[\s\-*·.,:]+/, '')
      .replace(/[\s\-*·.,:]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function importesDe(linea) {
    var m = String(linea).match(RE_IMPORTE);
    return m || [];
  }

  // ---- Clasificación de líneas ----------------------------------------

  var IGNORAR = 'ignorar', TOTAL = 'total', SUBTOTAL = 'subtotal',
      IVA = 'iva', PROPINA = 'propina', DESCUENTO = 'descuento',
      PAGO = 'pago', ARTICULO = 'articulo';

  /** La etiqueta de la línea sin importes ni signos: «IMPORTE: 13,00 €» -> «IMPORTE» */
  function etiquetaDe(linea) {
    return mayus(linea).replace(RE_IMPORTE, ' ').replace(/[€:.\s]+/g, ' ').trim();
  }

  function tieneImporteNegativo(linea) {
    return importesDe(linea).some(function (x) { return x.charAt(0) === '-'; });
  }

  /**
   * ¿Es un descuento? Solo si el importe es negativo o si la etiqueta EMPIEZA
   * por la palabra («DTO. PROMOCION 1,50»). «CERVEZA PACK AHORRO 6,99» es un
   * producto que se llama así.
   */
  function esDescuento(linea) {
    if (!contiene(linea, PAL_DESCUENTO)) return false;
    return tieneImporteNegativo(linea) || empiezaPorDescuento(linea);
  }

  function empiezaPorDescuento(linea) {
    var ini = mayus(linea).replace(/^[^A-Z]+/, '');
    for (var i = 0; i < PAL_DESCUENTO.length; i++) {
      var p = mayus(PAL_DESCUENTO[i]);
      var fin = /[A-Z0-9]$/.test(p) ? '(?:$|[^A-Z0-9])' : '';
      if (new RegExp('^' + escaparRegex(p) + fin).test(ini)) return true;
    }
    return false;
  }

  /**
   * @param {string} linea
   * @param {boolean} [despuesDelTotal]  si ya se ha leído el TOTAL del ticket
   */
  function clasificar(linea, despuesDelTotal) {
    var L = mayus(linea);

    if (!linea.trim()) return IGNORAR;
    if (RE_SEPARADOR.test(linea)) return IGNORAR;
    if (RE_SOLO_LETRAS.test(linea)) return IGNORAR;      // sin ningún dígito
    if (RE_CODIGO_LARGO.test(linea)) return IGNORAR;      // código de barras, teléfono...
    if (RE_FECHA.test(linea) && !contiene(linea, PAL_TOTAL)) return IGNORAR;
    if (RE_HORA.test(linea) && importesDe(linea).length === 0) return IGNORAR;

    // Primero las líneas con significado propio; la basura, después. Si no,
    // «BASE IMPONIBLE» acabaría descartada antes de reconocerse como subtotal.
    var etiquetaSola = etiquetaDe(linea);
    if (despuesDelTotal && PAL_PAGO_SOLA.indexOf(etiquetaSola) >= 0) return PAGO;
    if (contiene(L, PAL_PAGO)) return PAGO;
    if (contiene(L, PAL_RESUMEN_AHORRO)) return IGNORAR;
    if (contiene(L, PAL_INFO)) return tieneImporteNegativo(linea) ? DESCUENTO : IGNORAR;
    if (esDescuento(linea)) return DESCUENTO;
    if (RE_TOTAL_SECCION.test(etiquetaSola)) return SUBTOTAL;
    // «TOTAL (IVA INCLUIDO)», «TOTAL CON PROPINA»: es el total, no un cargo
    if (contiene(L, PAL_TOTAL) && !contiene(L, PAL_SUBTOTAL) && RE_TOTAL_CON.test(L)) return TOTAL;
    if (contiene(L, PAL_PROPINA) && !RE_SERVICIO_PERSONA.test(L)) return PROPINA;
    if (contiene(L, PAL_SUBTOTAL)) return SUBTOTAL;
    if (contiene(L, PAL_TOTAL_FUERTE)) return TOTAL;
    if (contiene(L, PAL_IVA)) return IVA;
    if (RE_DESGLOSE_IVA.test(linea)) return IVA;          // fila «10%  10,16  1,02»
    if (contiene(L, PAL_TOTAL)) return TOTAL;
    // Muchos bares imprimen el total como «IMPORTE: 13,00 €», sin más
    if (etiquetaSola === 'IMPORTE' || etiquetaSola === 'IMPORTE EUR') return TOTAL;

    if (contiene(L, PAL_BASURA)) return IGNORAR;

    return ARTICULO;
  }

  /**
   * ¿Puede ser el nombre de un producto que trae su precio en la línea de
   * abajo? («PLATANO», «1 PLATANO», «CERVEZA MAHOU PACK 6X33CL»). No tiene
   * importe, tiene letras y no es ninguna palabra clave del ticket.
   */
  function pareceNombre(linea) {
    if (importesDe(linea).length) return false;
    if (RE_SEPARADOR.test(linea) || RE_CODIGO_LARGO.test(linea)) return false;
    if (RE_FECHA.test(linea) || RE_HORA.test(linea)) return false;
    if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(linea)) return false;
    var L = mayus(linea);
    // La dirección, el código postal y el CIF de la cabecera no son productos
    if (RE_DIRECCION.test(L) || /(?:^|\D)\d{5}(?:\D|$)/.test(L)) return false;
    RE_CIF.lastIndex = 0;
    if (RE_CIF.test(L)) return false;
    var etiqueta = etiquetaDe(linea);
    if (PAL_PAGO_SOLA.indexOf(etiqueta) >= 0 || etiqueta === 'IMPORTE') return false;
    var listas = [PAL_TOTAL_FUERTE, PAL_TOTAL, PAL_SUBTOTAL, PAL_IVA, PAL_PROPINA, PAL_PAGO,
                  PAL_INFO, PAL_RESUMEN_AHORRO, PAL_BASURA, PAL_NO_NOMBRE];
    for (var i = 0; i < listas.length; i++) if (contiene(L, listas[i])) return false;
    return !empiezaPorDescuento(linea);
  }

  /** «1 PLATANO» -> { nombre: 'PLATANO', cantidad: 1 } */
  function partirNombre(original) {
    var n = limpiarNombre(original);
    var m = n.match(/^(\d{1,3})\s+(\D.*)$/);
    if (m) return { nombre: limpiarNombre(m[2]), cantidad: parseInt(m[1], 10) || 1, conCantidad: true };
    return { nombre: n, cantidad: 1, conCantidad: false };
  }

  // ---- Lectura de una línea de artículo --------------------------------

  function leerArticulo(linea, indice) {
    var t = linea.trim().replace(/\s{2,}/g, ' ');
    var m;

    // Nombre  3 x 1,65  4,95
    m = t.match(RE_ART_X);
    if (m) {
      return {
        nombre: limpiarNombre(m[1]),
        cantidad: aNumero(m[2]),
        precioUnitCentimos: importeACentimos(m[3]),
        totalCentimos: importeACentimos(m[4]),
        indiceLinea: indice
      };
    }

    // 2 CERVEZA  1,20  2,40
    m = t.match(RE_ART_COMPLETO);
    if (m) {
      var cant = aNumero(m[1]);
      var unit = importeACentimos(m[3]);
      var tot = importeACentimos(m[4]);
      // Coherencia: si cantidad x unitario no se parece al total, algo se ha
      // leído mal. Nos quedamos con el total, que es lo que de verdad se paga.
      var esperado = Math.round(cant * unit);
      return {
        nombre: limpiarNombre(m[2]),
        cantidad: cant,
        precioUnitCentimos: unit,
        totalCentimos: tot,
        dudoso: Math.abs(esperado - tot) > Math.max(2, Math.round(tot * 0.02)),
        indiceLinea: indice
      };
    }

    // 1 PAN INTEGRAL  0,85
    m = t.match(RE_ART_CANT);
    if (m) {
      var c2 = aNumero(m[1]);
      var tot2 = importeACentimos(m[3]);
      var nombre2 = limpiarNombre(m[2]);
      // Si el "nombre" es solo una unidad de medida, la cantidad iba pegada
      // al producto (caso «1,234 KG PLATANO»): se trata igual, solo cambia
      // que la cantidad es decimal.
      if (nombre2.length < 2) return null;
      return {
        nombre: nombre2,
        cantidad: c2,
        precioUnitCentimos: c2 ? Math.round(tot2 / c2) : tot2,
        totalCentimos: tot2,
        indiceLinea: indice
      };
    }

    // QUESO CURADO  4,95
    m = t.match(RE_ART_SIMPLE);
    if (m) {
      var nombre3 = limpiarNombre(m[1]);
      if (nombre3.length < 2) return null;
      var tot3 = importeACentimos(m[2]);
      var cant3 = 1;
      // «AGUA 1,5L x6» -> intentamos sacar la cantidad del propio nombre
      var mp = nombre3.match(/\bx\s*(\d{1,3})\b/i);
      if (mp) cant3 = parseInt(mp[1], 10);
      return {
        nombre: nombre3,
        cantidad: cant3,
        precioUnitCentimos: cant3 ? Math.round(tot3 / cant3) : tot3,
        totalCentimos: tot3,
        indiceLinea: indice
      };
    }

    return null;
  }

  // ---- Reconciliación con el total impreso -----------------------------

  /**
   * Elige qué cargos se suman de verdad. Prueba combinaciones y se queda
   * con la que cuadra con el total del ticket (con una tolerancia de 2
   * céntimos por redondeos; si una cuadra exacta, gana esa).
   *
   * Si ninguna cuadra, se queda con la opción del IVA incluido: es lo normal
   * en España, y así la diferencia que se enseña es la de verdad (lo que
   * falta suele ser una línea mal leída, no un IVA que ya estaba incluido).
   *
   * La diferencia que se devuelve es siempre la real, y «cuadra» solo es
   * true si cuadra al céntimo.
   */
  function reconciliar(sumaArts, cargos, total) {
    if (total === null || total === undefined) {
      // Sin total impreso no hay contra qué comparar. Nos fiamos de las
      // etiquetas: propina y descuento siempre suman; el IVA, no (en España
      // lo normal es que venga incluido).
      return {
        cargos: cargos.filter(function (c) { return c.tipo !== 'iva'; }),
        cuadra: true,
        diferencia: 0
      };
    }

    var sinIva      = cargos.filter(function (c) { return c.tipo !== 'iva'; });
    var soloDto     = cargos.filter(function (c) { return c.tipo === 'descuento'; });
    var opciones = [
      cargos,        // todo suma (típico de restaurante: subtotal + IVA + propina)
      sinIva,        // IVA incluido en los precios (típico de supermercado)
      soloDto,       // solo los descuentos
      []             // nada suma
    ];

    var mejor = null, conIvaIncluido = null;
    for (var i = 0; i < opciones.length; i++) {
      var s = 0;
      for (var j = 0; j < opciones[i].length; j++) s += opciones[i][j].centimos;
      var dif = total - (sumaArts + s);
      var op = { cargos: opciones[i], cuadra: dif === 0, diferencia: dif };
      if (i === 1) conIvaIncluido = op;
      if (Math.abs(dif) <= TOLERANCIA && (mejor === null || Math.abs(dif) < Math.abs(mejor.diferencia))) {
        mejor = op;
      }
    }
    return mejor || conIvaIncluido;
  }

  var TOLERANCIA = 2;   // céntimos de redondeo que se aceptan para ELEGIR la combinación

  // ---- Entrada principal -----------------------------------------------

  /**
   * @param {string} texto  el texto que ha devuelto el OCR
   * @param {Object} [op]   { confianzaPorLinea: [n], umbralConfianza: 70 }
   * @returns {Object} ticket listo para repartir
   */
  function analizar(texto, op) {
    op = op || {};
    var conf = op.confianzaPorLinea || null;
    var umbral = op.umbralConfianza === undefined ? 70 : op.umbralConfianza;

    var lineas = String(texto || '').split(/\r?\n/);
    var articulos = [];
    var cargosCandidatos = [];
    var ignoradas = [];          // índices de las líneas que no se han usado
    var usadas = {};             // índices de las líneas que han dado un producto
    var totales = [];            // { centimos, fuerte } en el orden del ticket
    var totalesSeccion = [];     // «TOTAL COMIDA», «TOTAL BEBIDAS»...: solo si no hay otro
    var subtotal = null, fecha = null;
    var totalVisto = false;      // después del TOTAL ya no hay productos
    var ultimoArt = null;        // producto de la línea anterior (para «2 x 1,29»)
    var i;

    // Nombres sueltos, a la espera de que la línea de abajo traiga el precio.
    // Así imprime Mercadona la fruta y la carne, y Alcampo los paquetes:
    //   PLATANO                       CERVEZA MAHOU PACK 6X33CL
    //   1,234 kg  1,95 €/kg  2,41     2 X 3,99   7,98
    // Y a veces el texto copiado trae los nombres en un bloque y los importes
    // en otro: se guardan los dos bloques para emparejarlos en orden.
    var bloqueNombres = [];      // { nombre, cantidad, original, indice }
    var bloqueImportes = [];     // { centimos, original, indice }
    var primeraLinea = -1;
    for (i = 0; i < lineas.length && primeraLinea < 0; i++) if (lineas[i].trim()) primeraLinea = i;

    function anadirArticulo(art, original, indice) {
      art.id = 'art_' + indice + '_' + articulos.length;
      art.lineaOriginal = original.trim();
      art.asignaciones = {};

      // Marcas de sospecha
      if (conf && conf[indice] !== undefined && conf[indice] < umbral) art.dudoso = true;
      if (art.nombre.length < 3) art.dudoso = true;
      if (Math.abs(art.totalCentimos) > 100000) art.dudoso = true;   // más de 1.000 €
      if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]{2}/.test(art.nombre)) art.dudoso = true;

      // Unidad de medida en el nombre (peso, litros...)
      if (!art.unidad) {
        var mpeso = art.nombre.match(RE_PESO);
        if (mpeso) art.unidad = mpeso[2].toUpperCase();
      }
      articulos.push(art);
      usadas[indice] = true;
      ultimoArt = { art: art, indice: indice };
    }

    /** El nombre de la línea justo anterior, si la hay (y lo gasta). */
    function tomarNombrePendiente(indice) {
      var n = (bloqueImportes.length === 0 && bloqueNombres.length &&
               bloqueNombres[bloqueNombres.length - 1].indice === indice - 1)
        ? bloqueNombres[bloqueNombres.length - 1] : null;
      bloqueNombres = [];
      bloqueImportes = [];
      if (n) usadas[n.indice] = true;
      return n;
    }

    /**
     * Cierra los bloques de nombres e importes. Si hay tantos importes como
     * nombres (o menos nombres de cabecera delante), se emparejan en orden,
     * del último hacia atrás, y quedan marcados como dudosos para repasarlos.
     */
    function cerrarBloques() {
      var nI = bloqueImportes.length;
      // La primera línea del texto casi siempre es el comercio: no se empareja,
      // salvo que empiece por una cantidad («2 LECHE ENTERA»), que es un producto
      var candidatos = bloqueNombres.filter(function (n) { return n.indice !== primeraLinea || n.conCantidad; });
      if (nI && candidatos.length >= nI) {
        var nombres = candidatos.slice(candidatos.length - nI);
        for (var k = 0; k < nI; k++) {
          var n = nombres[k], im = bloqueImportes[k];
          usadas[n.indice] = true;
          anadirArticulo({
            nombre: n.nombre,
            cantidad: n.cantidad,
            precioUnitCentimos: n.cantidad ? Math.round(im.centimos / n.cantidad) : im.centimos,
            totalCentimos: im.centimos,
            dudoso: true,
            indiceLinea: im.indice
          }, n.original.trim() + ' · ' + im.original.trim(), im.indice);
        }
      }
      bloqueNombres = [];
      bloqueImportes = [];
    }

    for (i = 0; i < lineas.length; i++) {
      var original = lineas[i];
      var linea = repararNumeros(original.replace(/\t/g, ' ')).replace(/\s{2,}/g, ' ').trim();
      if (!linea) continue;

      // Lo que va DETRÁS del último importe sobra: el símbolo del euro y la
      // letra del tipo de IVA que ponen muchas cadenas («0,89 B», «4,95 €»).
      // Sin quitarlo, esas líneas se perdían enteras.
      linea = linea.replace(/(\d[.,]\d{2})\s*(?:€|EUR(?:OS)?)?\s*(?:[A-Ea-e]|\*{1,2})?\s*$/, '$1');

      if (fecha === null) {
        var mf = original.match(RE_FECHA);
        if (mf) {
          var dd = mf[1].length === 1 ? '0' + mf[1] : mf[1];
          var mm = mf[2].length === 1 ? '0' + mf[2] : mf[2];
          var aa = mf[3].length === 2 ? '20' + mf[3] : mf[3];
          if (+mm >= 1 && +mm <= 12 && +dd >= 1 && +dd <= 31) fecha = aa + '-' + mm + '-' + dd;
        }
      }

      if (!totalVisto) {
        // Línea de peso que completa el nombre de la línea anterior
        var mPeso = linea.match(RE_LINEA_PESO);
        if (mPeso) {
          var np = tomarNombrePendiente(i);
          anadirArticulo({
            nombre: np ? np.nombre : 'Producto a peso',
            cantidad: aNumero(mPeso[1]),
            unidad: mPeso[2].toUpperCase().replace(/S$/, ''),
            precioUnitCentimos: importeACentimos(mPeso[3]),
            totalCentimos: importeACentimos(mPeso[4]),
            dudoso: !np,
            indiceLinea: i
          }, (np ? np.original.trim() + ' · ' : '') + original, i);
          continue;
        }

        // «2 X 3,99 7,98»: cantidad y precios del nombre de la línea anterior
        var mUds = linea.match(RE_LINEA_UNIDADES);
        if (mUds) {
          var nu = tomarNombrePendiente(i);
          var cantU = parseInt(mUds[1], 10);
          var unitU = importeACentimos(mUds[2]);
          var totU = importeACentimos(mUds[3]);
          if (!nu && ultimoArt && ultimoArt.indice === i - 1 && ultimoArt.art.totalCentimos === totU) {
            // Es el detalle del producto de arriba, que ya traía su total
            ultimoArt.art.cantidad = cantU;
            ultimoArt.art.precioUnitCentimos = unitU;
            usadas[i] = true;
            ultimoArt.indice = i;
            continue;
          }
          anadirArticulo({
            nombre: nu ? nu.nombre : 'Producto sin nombre',
            cantidad: cantU,
            precioUnitCentimos: unitU,
            totalCentimos: totU,
            dudoso: !nu || Math.abs(cantU * unitU - totU) > 2,
            indiceLinea: i
          }, (nu ? nu.original.trim() + ' · ' : '') + original, i);
          continue;
        }

        // «2 x 1,29» o «0,866 kg x 1,49 EUR/kg» sin total: detalle del
        // producto de arriba. Si cuadra con su total, le pone la cantidad; si
        // no, la línea se ignora (nunca es un producto nuevo).
        var mMul = linea.match(RE_MULTIPLICADOR);
        var mDet = mMul ? null : linea.match(RE_PESO_DETALLE);
        if (mMul || mDet) {
          cerrarBloques();
          var cantD = mMul ? parseInt(mMul[1], 10) : aNumero(mDet[1]);
          var unitD = importeACentimos(mMul ? mMul[2] : mDet[3]);
          if (ultimoArt && ultimoArt.indice === i - 1 &&
              Math.abs(Math.round(cantD * unitD) - ultimoArt.art.totalCentimos) <= 1) {
            ultimoArt.art.cantidad = cantD;
            ultimoArt.art.precioUnitCentimos = unitD;
            if (mDet) ultimoArt.art.unidad = mDet[2].toUpperCase().replace(/S$/, '');
            usadas[i] = true;
          } else {
            ignoradas.push(i);
          }
          ultimoArt = null;
          continue;
        }

        // Bloques de nombres sin precio y de importes sueltos
        if (pareceNombre(linea)) {
          if (bloqueImportes.length) cerrarBloques();
          var pn = partirNombre(original);
          bloqueNombres.push({ nombre: pn.nombre, cantidad: pn.cantidad, conCantidad: pn.conCantidad,
                               original: original, indice: i });
          ignoradas.push(i);
          ultimoArt = null;
          continue;
        }
        if (RE_SOLO_IMPORTE.test(linea)) {
          if (bloqueNombres.length > bloqueImportes.length) {
            bloqueImportes.push({ centimos: importeACentimos(linea), original: original, indice: i });
          } else {
            // Más importes que nombres: no se sabe cuál es cuál, mejor no inventar
            bloqueNombres = [];
            bloqueImportes = [];
          }
          ignoradas.push(i);
          ultimoArt = null;
          continue;
        }
        cerrarBloques();
      }

      var tipo = clasificar(linea, totalVisto);
      var imp = importesDe(linea);
      ultimoArt = null;

      if (tipo === IGNORAR || tipo === PAGO) { ignoradas.push(i); continue; }

      if (tipo === TOTAL) {
        // Una línea TOTAL con dos o más importes es el resumen de la tabla
        // de IVA («TOTAL 10,73 1,76»), no el total del ticket.
        if (imp.length === 1) {
          totales.push({ centimos: importeACentimos(imp[0]), fuerte: contiene(linea, PAL_TOTAL_FUERTE) });
          totalVisto = true;
        } else {
          ignoradas.push(i);
        }
        continue;
      }

      if (tipo === SUBTOTAL) {
        if (imp.length) subtotal = importeACentimos(imp[imp.length - 1]);
        // «TOTAL COMIDA»: se guarda por si el ticket no trae otro total
        if (imp.length === 1 && RE_TOTAL_SECCION.test(etiquetaDe(linea))) {
          totalesSeccion.push({ centimos: importeACentimos(imp[0]), fuerte: false });
        }
        continue;
      }

      if (tipo === IVA) {
        if (imp.length) {
          cargosCandidatos.push({
            tipo: 'iva',
            etiqueta: limpiarNombre(original) || 'IVA',
            centimos: importeACentimos(imp[imp.length - 1])
          });
        }
        continue;
      }

      if (tipo === PROPINA) {
        if (imp.length) {
          cargosCandidatos.push({
            tipo: 'propina',
            etiqueta: limpiarNombre(original) || 'Propina',
            centimos: Math.abs(importeACentimos(imp[imp.length - 1]))
          });
        }
        continue;
      }

      if (tipo === DESCUENTO) {
        if (imp.length) {
          cargosCandidatos.push({
            tipo: 'descuento',
            etiqueta: limpiarNombre(original) || 'Descuento',
            centimos: -Math.abs(importeACentimos(imp[imp.length - 1]))
          });
        }
        continue;
      }

      // Artículo. Después del TOTAL solo hay pagos e información (datáfono,
      // saldo de la tarjeta de cliente...): ya no se aceptan productos.
      if (totalVisto) { ignoradas.push(i); continue; }
      var art = leerArticulo(linea, i);
      if (!art || !art.totalCentimos) { ignoradas.push(i); continue; }
      anadirArticulo(art, original, i);
    }
    cerrarBloques();

    var sumaArts = 0;
    for (i = 0; i < articulos.length; i++) sumaArts += articulos[i].totalCentimos;

    // Qué total vale: el fuerte antes que el suelto; entre los de la misma
    // clase, el que cuadra (si cuadran varios, el último: «TOTAL CON
    // PROPINA» va después del «TOTAL»). Si no cuadra ninguno, el primero.
    // Si el único total es el de una sección («TOTAL RESTAURANTE 45,00»), vale
    // el último: como no ha cortado la lectura, si no es el total se verá.
    if (!totales.length && totalesSeccion.length) totales = totalesSeccion.slice(-1);
    var total = elegirTotal(totales, sumaArts, cargosCandidatos);
    var rec = reconciliar(sumaArts, cargosCandidatos, total);

    return {
      articulos: articulos,
      cargos: rec.cargos,
      cargosDescartados: cargosCandidatos.filter(function (c) { return rec.cargos.indexOf(c) < 0; }),
      totalDetectadoCentimos: total,
      subtotalDetectadoCentimos: subtotal,
      cuadra: rec.cuadra,
      diferencia: rec.diferencia,
      comercio: buscarComercio(lineas, usadas),
      fecha: fecha,
      textoBruto: texto,
      lineasIgnoradas: ignoradas.filter(function (k) { return !usadas[k]; })
        .map(function (k) { return lineas[k]; })
    };
  }

  function elegirTotal(totales, sumaArts, cargos) {
    if (!totales.length) return null;
    var fuertes = totales.filter(function (t) { return t.fuerte; });
    var grupos = [fuertes, totales.filter(function (t) { return !t.fuerte; })];
    for (var g = 0; g < grupos.length; g++) {
      for (var k = grupos[g].length - 1; k >= 0; k--) {
        var r = reconciliar(sumaArts, cargos, grupos[g][k].centimos);
        if (Math.abs(r.diferencia) <= TOLERANCIA) return grupos[g][k].centimos;
      }
    }
    return (fuertes.length ? fuertes[0] : totales[0]).centimos;
  }

  /**
   * El nombre del comercio: en las primeras líneas, la primera que tiene
   * solo letras después de quitar el CIF y el «S.A.». Se saltan la basura
   * («Descripción P. Unit Importe», «FACTURA SIMPLIFICADA») y las líneas que
   * han resultado ser un producto. Si no hay ninguna fiable, null: el gasto
   * se llamará «Ticket».
   */
  function buscarComercio(lineas, usadas) {
    var vistas = 0;
    for (var k = 0; k < lineas.length && vistas < 4; k++) {
      var original = lineas[k];
      if (!original.trim()) continue;
      vistas++;
      if (usadas[k]) continue;
      if (importesDe(repararNumeros(original)).length) return null;   // ya empiezan los productos
      var s = original.replace(RE_CIF, ' ').replace(RE_SOCIEDAD, '$1 ');
      s = limpiarNombre(s.replace(/[,;]+/g, ' '));
      if (!s || !RE_SOLO_LETRAS.test(s)) continue;
      if (s.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '').length < 4) continue;
      if (contiene(s, PAL_BASURA) || contiene(s, PAL_TOTAL) || contiene(s, PAL_PAGO)) continue;
      return s;
    }
    return null;
  }

  return {
    analizar: analizar,
    importeACentimos: importeACentimos,
    clasificar: clasificar,
    leerArticulo: leerArticulo,
    repararNumeros: repararNumeros
  };
})();
