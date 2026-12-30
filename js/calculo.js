/* =========================================================================
   MOTOR DE CÁLCULO
   -------------------------------------------------------------------------
   La única parte de la app con reglas matemáticas duras. Tres invariantes
   que no se rompen nunca:

     1. El dinero son SIEMPRE céntimos enteros. Nada de decimales flotantes.
     2. La suma de las partes es EXACTAMENTE el total. Se usa el método del
        mayor resto (Hamilton) para repartir los céntimos que sobran.
     3. La suma de todos los saldos netos de un grupo es EXACTAMENTE cero.

   Nota sobre el invariante 2: cuando los datos de entrada no cuadran (por
   ejemplo, cantidades exactas que no suman el total), el motor normaliza
   para que los balances nunca se rompan, PERO `validarGasto()` devuelve la
   discrepancia para que la interfaz avise y no deje guardar. El motor nunca
   miente: quien avisa es la interfaz.
   ========================================================================= */

var Calculo = (function () {
  'use strict';

  var ESCALA = 1000000; // los pesos se escalan a enteros para no usar coma flotante

  // =======================================================================
  // 1. Reparto por pesos con método del mayor resto (Hamilton)
  // =======================================================================

  /**
   * Reparte `total` céntimos entre las claves de `pesos`, en proporción a
   * su peso, de forma que la suma del resultado sea exactamente `total`.
   *
   * @param {number} total  céntimos enteros (puede ser negativo)
   * @param {Object} pesos  { clave: peso }  pesos >= 0, admiten decimales
   * @returns {Object}      { clave: céntimos enteros }
   */
  function repartirPorPesos(total, pesos) {
    var claves = Object.keys(pesos || {});
    var res = {};
    var i;

    if (!claves.length) return res;

    total = Math.round(total || 0);

    // Los negativos se resuelven en positivo y se les da la vuelta, para que
    // el reparto del sobrante sea simétrico y determinista.
    if (total < 0) {
      var enPositivo = repartirPorPesos(-total, pesos);
      for (i = 0; i < claves.length; i++) res[claves[i]] = -enPositivo[claves[i]];
      return res;
    }

    // Pesos a enteros
    var w = [], sumaW = 0;
    for (i = 0; i < claves.length; i++) {
      var p = Number(pesos[claves[i]]);
      if (!isFinite(p) || p < 0) p = 0;
      var pi = Math.round(p * ESCALA);
      w.push(pi);
      sumaW += pi;
    }

    // Si nadie tiene peso, se reparte a partes iguales
    if (sumaW === 0) {
      for (i = 0; i < claves.length; i++) { w[i] = ESCALA; }
      sumaW = ESCALA * claves.length;
    }

    if (total === 0) {
      for (i = 0; i < claves.length; i++) res[claves[i]] = 0;
      return res;
    }

    // Parte entera y resto, en aritmética entera exacta
    var base = [], restos = [], asignado = 0;
    for (i = 0; i < claves.length; i++) {
      var num = total * w[i];              // entero exacto
      var b = Math.floor(num / sumaW);
      base.push(b);
      restos.push({ i: i, r: num - b * sumaW });
      asignado += b;
    }

    // Los céntimos sobrantes van a los mayores restos.
    // Desempate por orden de la clave: determinista y reproducible.
    var sobrante = total - asignado;
    restos.sort(function (a, b) {
      if (b.r !== a.r) return b.r - a.r;
      return a.i - b.i;
    });
    for (i = 0; i < sobrante && i < restos.length; i++) base[restos[i].i] += 1;

    for (i = 0; i < claves.length; i++) res[claves[i]] = base[i];
    return res;
  }

  /** Reparto a partes iguales entre una lista de ids. */
  function repartirIgual(total, ids) {
    var pesos = {};
    for (var i = 0; i < ids.length; i++) pesos[ids[i]] = 1;
    return repartirPorPesos(total, pesos);
  }

  /**
   * Reajusta un mapa de importes para que sume exactamente `objetivo`,
   * repartiendo la diferencia en proporción a los importes actuales.
   * Si todos son cero, reparte a partes iguales.
   */
  function ajustarASuma(mapa, objetivo) {
    var claves = Object.keys(mapa);
    if (!claves.length) return {};
    var actual = 0, i;
    for (i = 0; i < claves.length; i++) actual += mapa[claves[i]] || 0;
    if (actual === objetivo) return copiar(mapa);

    var pesos = {}, hayPeso = false;
    for (i = 0; i < claves.length; i++) {
      var v = Math.abs(mapa[claves[i]] || 0);
      pesos[claves[i]] = v;
      if (v > 0) hayPeso = true;
    }
    if (!hayPeso) for (i = 0; i < claves.length; i++) pesos[claves[i]] = 1;
    return repartirPorPesos(objetivo, pesos);
  }

  // =======================================================================
  // 2. Reparto de un ticket, artículo por artículo
  // =======================================================================

  /** Total de un artículo en céntimos. */
  function totalArticulo(a) {
    if (a.totalCentimos !== null && a.totalCentimos !== undefined) return Math.round(a.totalCentimos);
    return Math.round((a.cantidad || 1) * (a.precioUnitCentimos || 0));
  }

  /** Suma de los artículos de un ticket. */
  function sumaArticulos(ticket) {
    var t = 0, arts = (ticket && ticket.articulos) || [];
    for (var i = 0; i < arts.length; i++) t += totalArticulo(arts[i]);
    return t;
  }

  /** Suma de los cargos (IVA aparte, propina, servicio) y descuentos (negativos). */
  function sumaCargos(ticket) {
    var t = 0, c = (ticket && ticket.cargos) || [];
    for (var i = 0; i < c.length; i++) t += Math.round(c[i].centimos || 0);
    return t;
  }

  /** Lo que debería costar el ticket según sus propias líneas. */
  function totalTicket(ticket) {
    return sumaArticulos(ticket) + sumaCargos(ticket);
  }

  /** ¿Está el artículo asignado a alguien? */
  function estaAsignado(articulo) {
    var a = articulo.asignaciones || {};
    for (var k in a) if (Object.prototype.hasOwnProperty.call(a, k) && a[k] > 0) return true;
    return false;
  }

  /** Ids de los artículos que aún no ha reclamado nadie. */
  function articulosSinAsignar(ticket) {
    var fuera = [], arts = (ticket && ticket.articulos) || [];
    for (var i = 0; i < arts.length; i++) if (!estaAsignado(arts[i])) fuera.push(arts[i]);
    return fuera;
  }

  /**
   * Reparte un ticket completo.
   *
   * Cómo funciona, en dos pasos:
   *
   *   PASO 1 — cada artículo se reparte entre quienes lo consumieron, en
   *   proporción a las unidades que se llevó cada uno (3 cervezas entre 2
   *   personas pueden ir 2 y 1). Lo que nadie ha reclamado se reparte entre
   *   todos los participantes del gasto: es «la cuenta común».
   *
   *   PASO 2 — el IVA que va aparte, la propina, el servicio y los descuentos
   *   se reparten EN PROPORCIÓN a lo que ha consumido cada uno, nunca a
   *   partes iguales. Repartir la propina a partes iguales hace que quien
   *   pide una ensalada de 14 € le pague la propina al del chuletón de 58 €.
   *
   * @param {Object} ticket             { articulos:[], cargos:[] }
   * @param {Array}  idsParticipantes   participantes del gasto (para lo común)
   * @param {number} [totalObjetivo]    si se pasa, el resultado suma exactamente eso
   * @returns {Object} {
   *            porPersona: {id: céntimos},
   *            porArticulo: {idArticulo: {id: céntimos}},
   *            base: {id: céntimos},        lo consumido, sin cargos
   *            cargos: {id: céntimos},      la parte de IVA/propina/descuento
   *            total, totalArticulos, totalCargos, sinAsignar
   *          }
   */
  function repartirTicket(ticket, idsParticipantes, totalObjetivo) {
    var arts = (ticket && ticket.articulos) || [];
    var ids = idsParticipantes || [];
    var i, k;

    var base = {};
    for (i = 0; i < ids.length; i++) base[ids[i]] = 0;

    var porArticulo = {};

    // ---- PASO 1: los artículos ----
    for (i = 0; i < arts.length; i++) {
      var art = arts[i];
      var importe = totalArticulo(art);
      var pesos = {};
      var tienePeso = false;

      var asig = art.asignaciones || {};
      for (k in asig) {
        if (!Object.prototype.hasOwnProperty.call(asig, k)) continue;
        // A quien no está en el gasto no se le cobra nada, aunque el dato
        // llegue sucio (de otro móvil, o de antes de quitarle del gasto)
        if (ids.length && ids.indexOf(k) < 0) continue;
        var u = Number(asig[k]);
        if (isFinite(u) && u > 0) { pesos[k] = u; tienePeso = true; }
      }

      // Sin asignar -> a la cuenta común, entre todos los del gasto
      if (!tienePeso) {
        if (!ids.length) { porArticulo[art.id] = {}; continue; }
        for (var j = 0; j < ids.length; j++) pesos[ids[j]] = 1;
      }

      var trozo = repartirPorPesos(importe, pesos);
      porArticulo[art.id] = trozo;
      for (k in trozo) {
        if (!Object.prototype.hasOwnProperty.call(trozo, k)) continue;
        base[k] = (base[k] || 0) + trozo[k];
      }
    }

    var totalArts = sumaArticulos(ticket);
    var totalCargos = sumaCargos(ticket);
    var total = totalArts + totalCargos;

    // Si se pide cuadrar contra otro total (por ejemplo, el que el usuario
    // ha escrito a mano), la diferencia se trata como un cargo más.
    if (totalObjetivo !== null && totalObjetivo !== undefined) {
      totalCargos += (Math.round(totalObjetivo) - total);
      total = Math.round(totalObjetivo);
    }

    // ---- PASO 2: los cargos, en proporción a lo consumido ----
    var cargosPorPersona = {};
    var clavesBase = Object.keys(base);

    if (!clavesBase.length) {
      return {
        porPersona: {}, porArticulo: porArticulo, base: {}, cargos: {},
        total: total, totalArticulos: totalArts, totalCargos: totalCargos,
        sinAsignar: articulosSinAsignar(ticket)
      };
    }

    if (totalArts === 0) {
      // Ticket sin artículos (solo cargos): se reparte a partes iguales
      cargosPorPersona = repartirIgual(totalCargos, clavesBase);
    } else {
      var pesosBase = {};
      for (i = 0; i < clavesBase.length; i++) pesosBase[clavesBase[i]] = base[clavesBase[i]];
      cargosPorPersona = repartirPorPesos(totalCargos, pesosBase);
    }

    var porPersona = {};
    for (i = 0; i < clavesBase.length; i++) {
      var id = clavesBase[i];
      porPersona[id] = (base[id] || 0) + (cargosPorPersona[id] || 0);
    }

    return {
      porPersona: porPersona,
      porArticulo: porArticulo,
      base: base,
      cargos: cargosPorPersona,
      total: total,
      totalArticulos: totalArts,
      totalCargos: totalCargos,
      sinAsignar: articulosSinAsignar(ticket)
    };
  }

  // =======================================================================
  // 3. Reparto de un gasto cualquiera
  // =======================================================================

  /**
   * Devuelve lo que debe cada participante por este gasto, en la divisa
   * del propio gasto. La suma es siempre exactamente `gasto.totalCentimos`.
   */
  function repartirGasto(gasto, idsGrupo) {
    var total = Math.round(gasto.totalCentimos || 0);
    var r = gasto.reparto || {};
    var modo = r.modo || 'iguales';
    var i;

    // Participantes implicados
    var ids = r.participantes && r.participantes.length ? r.participantes.slice() : (idsGrupo || []).slice();
    if (!ids.length) return {};

    if (modo === 'articulos') {
      return repartirTicket(gasto.ticket, ids, total).porPersona;
    }

    if (modo === 'exacto') {
      var mapa = {};
      for (i = 0; i < ids.length; i++) mapa[ids[i]] = Math.round((r.exacto || {})[ids[i]] || 0);
      // Si lo escrito no suma el total, se normaliza para no romper los
      // balances. validarGasto() avisa aparte para que la interfaz lo impida.
      return ajustarASuma(mapa, total);
    }

    if (modo === 'porcentaje') {
      var pp = {};
      for (i = 0; i < ids.length; i++) pp[ids[i]] = (r.porcentaje || {})[ids[i]] || 0;
      return repartirPorPesos(total, pp);
    }

    if (modo === 'partes') {
      var ps = {};
      for (i = 0; i < ids.length; i++) {
        var v = (r.partes || {})[ids[i]];
        ps[ids[i]] = (v === undefined || v === null) ? 1 : Number(v);
      }
      return repartirPorPesos(total, ps);
    }

    // 'iguales' por defecto
    return repartirIgual(total, ids);
  }

  /** Lo que ha puesto cada pagador, en la divisa del gasto. */
  function pagosDelGasto(gasto) {
    var m = {};
    var p = gasto.pagadores || [];
    for (var i = 0; i < p.length; i++) {
      m[p[i].participanteId] = (m[p[i].participanteId] || 0) + Math.round(p[i].centimos || 0);
    }
    // Si lo declarado por los pagadores no cuadra con el total, se ajusta
    // para que pagado y debido sigan sumando lo mismo.
    var total = Math.round(gasto.totalCentimos || 0);
    var suma = 0;
    for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k)) suma += m[k];
    if (suma !== total && Object.keys(m).length) return ajustarASuma(m, total);
    return m;
  }

  // ---- Conversión a la divisa base del grupo ----

  function convertir(centimos, tasa) {
    if (!tasa || tasa === 1) return Math.round(centimos);
    return Math.round(centimos * tasa);
  }

  /**
   * Igual que repartirGasto/pagosDelGasto pero convertido a la divisa base
   * del grupo. Se convierte el TOTAL una sola vez y luego se reparte, para
   * que pagado y debido sigan siendo idénticos al céntimo tras el cambio.
   */
  function gastoEnBase(gasto, idsGrupo) {
    var tasa = gasto.tasa || 1;
    var totalBase = convertir(gasto.totalCentimos || 0, tasa);

    var debido = repartirGasto(gasto, idsGrupo);
    var pagado = pagosDelGasto(gasto);

    if (tasa !== 1) {
      debido = ajustarASuma(debido, totalBase);
      pagado = ajustarASuma(pagado, totalBase);
    }

    return { pagado: pagado, debido: debido, totalBase: totalBase };
  }

  // =======================================================================
  // 4. Balances del grupo
  // =======================================================================

  /**
   * Saldo neto de cada participante en la divisa base del grupo.
   * Positivo = le deben. Negativo = debe.
   * La suma de todos los netos es exactamente 0.
   *
   * @returns { neto:{id:c}, pagado:{id:c}, debido:{id:c} }
   */
  function balances(grupo, gastos) {
    var ids = (grupo.participantes || []).map(function (p) { return p.id; });
    var neto = {}, pagado = {}, debido = {}, i, k;

    // Solo se apunta a personas del grupo, y solo cifras de verdad. Un dato
    // sucio que nombre a «constructor» (que todo objeto «tiene») convertiría
    // los saldos en texto o NaN. validarGasto avisa de esos gastos aparte.
    var delGrupo = Object.create(null);
    for (i = 0; i < ids.length; i++) {
      delGrupo[ids[i]] = true;
      neto[ids[i]] = 0; pagado[ids[i]] = 0; debido[ids[i]] = 0;
    }
    function cuenta(m, k) {
      return Object.prototype.hasOwnProperty.call(m, k) && delGrupo[k] === true &&
        typeof m[k] === 'number' && isFinite(m[k]);
    }

    for (i = 0; i < gastos.length; i++) {
      var g = gastos[i];
      if (g.anulado) continue;
      var r = gastoEnBase(g, ids);

      for (k in r.pagado) {
        if (!cuenta(r.pagado, k)) continue;
        pagado[k] += r.pagado[k];
        neto[k] += r.pagado[k];
      }
      for (k in r.debido) {
        if (!cuenta(r.debido, k)) continue;
        debido[k] += r.debido[k];
        neto[k] -= r.debido[k];
      }
    }

    return { neto: neto, pagado: pagado, debido: debido };
  }

  // =======================================================================
  // 5. Liquidación
  // =======================================================================

  /**
   * Reparto de pagos con el mínimo de transferencias (algoritmo voraz de
   * flujo mínimo de caja, igual que el «Simplify debts» de Splitwise).
   *
   * No cambia el saldo neto de nadie: solo reorganiza quién le paga a quién.
   * Genera como mucho n-1 transferencias.
   */
  function liquidar(neto) {
    var acreedores = [], deudores = [], k;

    for (k in neto) {
      if (!Object.prototype.hasOwnProperty.call(neto, k)) continue;
      var v = Math.round(neto[k]);
      if (!isFinite(v)) continue;   // un saldo roto no genera pagos imposibles
      if (v > 0) acreedores.push({ id: k, c: v });
      else if (v < 0) deudores.push({ id: k, c: -v });
    }

    // Orden determinista: por importe descendente y, a igualdad, por id
    var porImporte = function (a, b) { return b.c - a.c || (a.id < b.id ? -1 : 1); };
    acreedores.sort(porImporte);
    deudores.sort(porImporte);

    var pagos = [];
    var ia = 0, idx = 0;
    var vueltas = 0, maxVueltas = (acreedores.length + deudores.length) * 4 + 10;

    while (ia < acreedores.length && idx < deudores.length && vueltas++ < maxVueltas) {
      var a = acreedores[ia], d = deudores[idx];
      var m = Math.min(a.c, d.c);
      if (m > 0) pagos.push({ de: d.id, a: a.id, centimos: m });
      a.c -= m;
      d.c -= m;
      if (a.c === 0) ia++;
      if (d.c === 0) idx++;
    }

    return pagos;
  }

  /**
   * Deudas reales entre pares, sin simplificar: cada uno le debe a quien
   * puso el dinero. Se compensan los pares (si A debe 10 a B y B debe 4 a A,
   * queda A debe 6 a B), pero no se reencaminan deudas por terceros.
   */
  function deudasDirectas(grupo, gastos) {
    var ids = (grupo.participantes || []).map(function (p) { return p.id; });
    var m = {}; // m[deudor][acreedor] = céntimos
    var i, k, j;

    function anota(deudor, acreedor, c) {
      if (!c || deudor === acreedor) return;
      m[deudor] = m[deudor] || {};
      m[deudor][acreedor] = (m[deudor][acreedor] || 0) + c;
    }

    for (i = 0; i < gastos.length; i++) {
      var g = gastos[i];
      if (g.anulado) continue;
      var r = gastoEnBase(g, ids);
      var pagadores = Object.keys(r.pagado).filter(function (x) { return r.pagado[x] !== 0; });
      if (!pagadores.length) continue;

      for (k in r.debido) {
        if (!Object.prototype.hasOwnProperty.call(r.debido, k)) continue;
        var debe = r.debido[k];
        if (!debe) continue;

        if (pagadores.length === 1) {
          anota(k, pagadores[0], debe);
        } else {
          // Con varios pagadores, se debe a cada uno en proporción a lo que puso
          var pesos = {};
          for (j = 0; j < pagadores.length; j++) pesos[pagadores[j]] = r.pagado[pagadores[j]];
          var trozos = repartirPorPesos(debe, pesos);
          for (j = 0; j < pagadores.length; j++) anota(k, pagadores[j], trozos[pagadores[j]]);
        }
      }
    }

    // Compensar los pares
    var pagos = [];
    var vistos = {};
    for (var deudor in m) {
      if (!Object.prototype.hasOwnProperty.call(m, deudor)) continue;
      for (var acr in m[deudor]) {
        if (!Object.prototype.hasOwnProperty.call(m[deudor], acr)) continue;
        var par = deudor < acr ? deudor + '|' + acr : acr + '|' + deudor;
        if (vistos[par]) continue;
        vistos[par] = true;

        var ida = (m[deudor] && m[deudor][acr]) || 0;
        var vuelta = (m[acr] && m[acr][deudor]) || 0;
        var saldo = ida - vuelta;
        if (saldo > 0) pagos.push({ de: deudor, a: acr, centimos: saldo });
        else if (saldo < 0) pagos.push({ de: acr, a: deudor, centimos: -saldo });
      }
    }

    pagos.sort(function (a, b) { return b.centimos - a.centimos; });
    return pagos;
  }

  // =======================================================================
  // 6. Validación (lo que la interfaz usa para avisar)
  // =======================================================================

  /**
   * Comprueba un gasto y devuelve los problemas encontrados.
   * @returns { valido:bool, errores:[{campo, mensaje, diferencia}] }
   */
  function validarGasto(gasto, idsGrupo) {
    var errores = [];
    var total = Math.round(gasto.totalCentimos || 0);
    var r = gasto.reparto || {};
    var ids = r.participantes && r.participantes.length ? r.participantes : (idsGrupo || []);
    var i, suma = 0;

    if (!gasto.titulo || !String(gasto.titulo).trim()) {
      errores.push({ campo: 'titulo', mensaje: 'Ponle un título al gasto.' });
    }
    if (total === 0) {
      errores.push({ campo: 'total', mensaje: 'El importe no puede ser cero.' });
    }
    if (!ids.length) {
      errores.push({ campo: 'participantes', mensaje: 'Elige al menos a una persona.' });
    }

    // Pagadores
    var pag = gasto.pagadores || [];
    if (!pag.length) {
      errores.push({ campo: 'pagadores', mensaje: '¿Quién ha pagado?' });
    } else {
      suma = 0;
      for (i = 0; i < pag.length; i++) suma += Math.round(pag[i].centimos || 0);
      if (suma !== total) {
        errores.push({
          campo: 'pagadores',
          mensaje: 'Lo puesto por los pagadores suma ' + centimosATexto(suma) +
                   ', y el gasto es de ' + centimosATexto(total) + '.',
          diferencia: total - suma
        });
      }
    }

    // Reparto
    if (r.modo === 'exacto') {
      suma = 0;
      for (i = 0; i < ids.length; i++) suma += Math.round((r.exacto || {})[ids[i]] || 0);
      if (suma !== total) {
        errores.push({
          campo: 'reparto',
          mensaje: 'Las cantidades suman ' + centimosATexto(suma) + ' y deberían sumar ' +
                   centimosATexto(total) + '.',
          diferencia: total - suma
        });
      }
    } else if (r.modo === 'porcentaje') {
      suma = 0;
      for (i = 0; i < ids.length; i++) suma += ((r.porcentaje || {})[ids[i]] || 0);
      if (suma !== 10000) {
        errores.push({
          campo: 'reparto',
          mensaje: 'Los porcentajes suman ' + (suma / 100).toFixed(2).replace('.', ',') +
                   ' % y deberían sumar 100 %.',
          diferencia: 10000 - suma
        });
      }
    } else if (r.modo === 'partes') {
      suma = 0;
      for (i = 0; i < ids.length; i++) suma += Number((r.partes || {})[ids[i]] || 0);
      if (!isFinite(suma) || suma <= 0) {
        errores.push({ campo: 'reparto', mensaje: 'Alguien tiene que llevarse al menos una parte.' });
      }
    } else if (r.modo === 'articulos') {
      var tt = totalTicket(gasto.ticket);
      if (tt !== total) {
        errores.push({
          campo: 'ticket',
          mensaje: 'Las líneas del ticket suman ' + centimosATexto(tt) +
                   ' y el total del gasto es ' + centimosATexto(total) + '.',
          diferencia: total - tt
        });
      }
    }

    // Personas: si se sabe quién es del grupo, nadie de fuera paga ni consume
    if (idsGrupo && idsGrupo.length) {
      var delGrupo = Object.create(null);
      for (i = 0; i < idsGrupo.length; i++) delGrupo[idsGrupo[i]] = true;
      for (i = 0; i < pag.length; i++) {
        if (delGrupo[pag[i].participanteId] !== true) {
          errores.push({ campo: 'pagadores', mensaje: 'Ha pagado alguien que no está en el grupo.' });
          break;
        }
      }
      for (i = 0; i < ids.length; i++) {
        if (delGrupo[ids[i]] !== true) {
          errores.push({ campo: 'participantes', mensaje: 'El reparto incluye a alguien que no está en el grupo.' });
          break;
        }
      }
    }

    // Cantidades en negativo en un gasto positivo: aunque la suma cuadre,
    // alguien acabaría «cobrando» sin haber puesto nada
    if (total > 0) {
      var negativo = false;
      for (i = 0; i < pag.length; i++) if (Math.round(pag[i].centimos || 0) < 0) negativo = true;
      for (i = 0; i < ids.length; i++) {
        if (r.modo === 'exacto' && Math.round((r.exacto || {})[ids[i]] || 0) < 0) negativo = true;
        if (r.modo === 'porcentaje' && ((r.porcentaje || {})[ids[i]] || 0) < 0) negativo = true;
      }
      if (negativo) {
        errores.push({ campo: 'reparto', mensaje: 'Hay cantidades en negativo. Pon a cada uno lo que le toca, en positivo.' });
      }
    }

    // Tasa de cambio: un número positivo de verdad, y que el importe
    // convertido siga siendo un número que se pueda sumar al céntimo
    var tasa = (gasto.tasa === undefined || gasto.tasa === null) ? 1 : Number(gasto.tasa);
    if (!isFinite(tasa) || tasa <= 0) {
      errores.push({ campo: 'tasa', mensaje: 'La tasa de cambio no es válida.' });
    } else if (!isFinite(total * tasa) || Math.abs(total * tasa) > 9e15) {
      errores.push({ campo: 'tasa', mensaje: 'El importe convertido a la divisa del grupo es demasiado grande.' });
    }

    return { valido: errores.length === 0, errores: errores };
  }

  /**
   * Comprueba las cuentas de un ticket recién escaneado.
   * `cuadra` solo es true si las líneas suman EXACTAMENTE el total impreso:
   * nada cuadra en silencio. Si la diferencia es de 1 o 2 céntimos, además
   * se marca `redondeo` (suele ser el redondeo del propio ticket): quien
   * llama decide qué hacer, pero tiene que decirlo.
   */
  function validarTicket(ticket) {
    var arts = sumaArticulos(ticket);
    var cargos = sumaCargos(ticket);
    var calculado = arts + cargos;
    var declarado = (ticket && ticket.totalDetectadoCentimos) || null;

    if (declarado === null || declarado === undefined) {
      return { cuadra: true, redondeo: false, calculado: calculado, declarado: null, diferencia: 0 };
    }
    var dif = Math.round(declarado) - calculado;
    return {
      cuadra: dif === 0,
      redondeo: dif !== 0 && Math.abs(dif) <= 2,
      calculado: calculado,
      declarado: Math.round(declarado),
      diferencia: dif
    };
  }

  // =======================================================================
  // 7. Estadísticas
  // =======================================================================

  function totalPorCategoria(grupo, gastos) {
    var ids = (grupo.participantes || []).map(function (p) { return p.id; });
    var m = {};
    for (var i = 0; i < gastos.length; i++) {
      var g = gastos[i];
      if (g.anulado || g.tipo === 'pago') continue;
      var cat = g.categoria || 'otros';
      m[cat] = (m[cat] || 0) + convertir(g.totalCentimos || 0, g.tasa || 1);
    }
    return m;
  }

  /** Lo que ha consumido cada persona (no lo que ha pagado). */
  function consumoPorPersona(grupo, gastos) {
    var ids = (grupo.participantes || []).map(function (p) { return p.id; });
    var m = {};
    for (var j = 0; j < ids.length; j++) m[ids[j]] = 0;
    for (var i = 0; i < gastos.length; i++) {
      var g = gastos[i];
      if (g.anulado || g.tipo === 'pago') continue;
      var r = gastoEnBase(g, ids);
      for (var k in r.debido) {
        if (!Object.prototype.hasOwnProperty.call(r.debido, k)) continue;
        m[k] = (m[k] || 0) + r.debido[k];
      }
    }
    return m;
  }

  function totalPorMes(gastos) {
    var m = {};
    for (var i = 0; i < gastos.length; i++) {
      var g = gastos[i];
      if (g.anulado || g.tipo === 'pago') continue;
      var mes = String(g.fecha || '').slice(0, 7);
      if (!mes) continue;
      m[mes] = (m[mes] || 0) + convertir(g.totalCentimos || 0, g.tasa || 1);
    }
    return m;
  }

  function totalGastado(gastos) {
    var t = 0;
    for (var i = 0; i < gastos.length; i++) {
      var g = gastos[i];
      if (g.anulado || g.tipo === 'pago') continue;
      t += convertir(g.totalCentimos || 0, g.tasa || 1);
    }
    return t;
  }

  // =======================================================================
  // Auxiliares
  // =======================================================================

  function copiar(o) {
    var r = {};
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k];
    return r;
  }

  /** Formateo mínimo, solo para los mensajes de error del propio motor. */
  function centimosATexto(c) {
    var signo = c < 0 ? '-' : '';
    var abs = Math.abs(Math.round(c));
    var dec = String(abs % 100);
    if (dec.length < 2) dec = '0' + dec;
    return signo + Math.floor(abs / 100) + ',' + dec;
  }

  return {
    repartirPorPesos: repartirPorPesos,
    repartirIgual: repartirIgual,
    ajustarASuma: ajustarASuma,

    totalArticulo: totalArticulo,
    sumaArticulos: sumaArticulos,
    sumaCargos: sumaCargos,
    totalTicket: totalTicket,
    estaAsignado: estaAsignado,
    articulosSinAsignar: articulosSinAsignar,
    repartirTicket: repartirTicket,

    repartirGasto: repartirGasto,
    pagosDelGasto: pagosDelGasto,
    convertir: convertir,
    gastoEnBase: gastoEnBase,

    balances: balances,
    liquidar: liquidar,
    deudasDirectas: deudasDirectas,

    validarGasto: validarGasto,
    validarTicket: validarTicket,

    totalPorCategoria: totalPorCategoria,
    consumoPorPersona: consumoPorPersona,
    totalPorMes: totalPorMes,
    totalGastado: totalGastado
  };
})();
