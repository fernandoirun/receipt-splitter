/* =========================================================================
   DETECTOR DE BEBIDAS CON ALCOHOL
   -------------------------------------------------------------------------
   Sirve para el caso que da sentido a la app: en una cena de doce, quien
   no bebe no tiene por qué pagar el vino. La app marca sola qué líneas del
   ticket llevan alcohol, y con un toque se saca de todas ellas a quien no
   bebe.

   Se equivocará alguna vez, y por eso la marca se ve siempre (🍷) y se
   puede quitar o poner a mano en cada línea. Los dos errores son graves:
   un falso positivo le quita a alguien un producto que sí ha tomado (su
   cerveza 0,0, su plato combinado), y uno que falta le cobra las copas a
   quien no bebe.

   Las reglas se miran en este orden, y la primera que acierta decide:
     1. «Sin alcohol» dicho claramente (SIN ALCOHOL, 0,0, MAHOU SIN...): no.
     2. Bebidas que llevan alcohol aunque tengan un refresco o una palabra
        de comida (TINTO DE VERANO, AGUA DE VALENCIA, CREMA DE ORUJO...): sí.
     3. Comida, platos y objetos con nombre de bebida (PLATO COMBINADO,
        CHORIZO A LA SIDRA, COPAS DE PLASTICO...): no.
     4. Alguna palabra de bebida con alcohol: sí.
   ========================================================================= */

var Alcohol = (function () {
  'use strict';

  // Palabras que, sueltas, indican bebida alcohólica en un ticket.
  var SI = [
    // Cerveza
    'CERVEZA', 'CERVEZAS', 'CERV', 'CERVECITA', 'CERVECITAS', 'CANA', 'CANAS', 'CANITA', 'CANITAS',
    'CLARA', 'CLARAS', 'ZURITO', 'ZURITOS', 'LITRONA', 'MICHELADA',
    'MAHOU', 'DAMM', 'CRUZCAMPO', 'AMSTEL', 'HEINEKEN', 'ALHAMBRA',
    'KELER', 'MORITZ', 'DESPERADOS', 'GUINNESS', 'LEFFE', 'PAULANER',
    'BUDWEISER', 'CARLSBERG', 'ESTRELLA GALICIA', 'SAN MIGUEL', 'VOLL DAMM', '1906',
    'PERONI', 'MORETTI', 'STELLA ARTOIS', 'GROLSCH', 'KRONENBOURG', 'XIBECA', 'PERLENBACHER',
    'IPA', 'LAGER', 'STOUT', 'RADLER',
    // Vino y espumosos
    'VINO', 'VINOS', 'TINTO', 'TINTOS', 'ROSADO', 'CRIANZA', 'RIOJA', 'RIBERA', 'RUEDA',
    'ALBARINO', 'VERDEJO', 'GODELLO', 'TEMPRANILLO', 'GARNACHA', 'MENCIA', 'MONASTRELL',
    'TXAKOLI', 'CHACOLI', 'TXIKITO', 'TXIKITOS', 'PRIORAT', 'PENEDES', 'JEREZ', 'OPORTO',
    'MOSCATEL', 'MISTELA', 'TIO PEPE', 'AMONTILLADO', 'OLOROSO', 'REBUJITO',
    'LAMBRUSCO', 'CAVA', 'CHAMPAN', 'CHAMPANA', 'CHAMPAGNE', 'PROSECCO', 'ESPUMOSO', 'BRUT',
    'SANGRIA', 'SANGRIAS', 'TINTO DE VERANO', 'CALIMOCHO', 'KALIMOTXO', 'VERMUT', 'VERMOUTH',
    'MARTINI', 'SIDRA', 'SAGARDOA', 'VINA', 'CABERNET', 'MERLOT', 'SYRAH', 'CHARDONNAY',
    'SAUVIGNON', 'MALBEC', 'RAMON BILBAO', 'MARQUES DE CACERES', 'MARQUES DE RISCAL', 'PROTOS',
    'CAMPO VIEJO', 'FAUSTINO', 'BERONIA', 'EMILIO MORO', 'MARTIN CODAX',
    'MOET', 'FREIXENET', 'CODORNIU', 'JUVE CAMPS', 'VEUVE CLICQUOT', 'DOM PERIGNON',
    // Destilados, licores y combinados
    'LICOR', 'LICORES', 'ORUJO', 'ORUXO', 'AUGARDENTE', 'AGUARDIENTE', 'CAZALLA', 'PACHARAN',
    'PATXARAN', 'RON', 'GINEBRA', 'GIN', 'GINTONIC', 'GIN TONIC', 'PONCHE', 'SOL Y SOMBRA',
    'WHISKY', 'WHISKEY', 'VODKA', 'TEQUILA', 'MEZCAL', 'BRANDY', 'CONAC', 'COGNAC', 'ANIS',
    'ANISETE', 'CHINCHON', 'PASTIS', 'RICARD', 'GRAPPA', 'AMARO', 'SCHNAPS', 'GINJINHA',
    'JAGER', 'JAGERMEISTER', 'JAGERBOMB', 'BAILEYS', 'LIMONCELLO', 'RATAFIA', 'ABSENTA', 'TIA MARIA', 'KAHLUA',
    'LICOR 43', 'CUARENTA Y TRES', 'HIERBAS IBICENCAS', 'HIERBAS DE MALLORCA', 'HIERBAS MALLORQUINAS',
    'MOJITO', 'MOJITOS', 'CAIPIRINHA', 'CAIPIROSKA', 'DAIQUIRI', 'PINA COLADA', 'SPRITZ',
    'COCTEL MARGARITA', 'COCKTAIL MARGARITA', 'MARGARITA COCTEL', 'MOSCOW MULE', 'COSMOPOLITAN',
    'BLOODY MARY', 'DRY MARTINI', 'PISCO',
    'APEROL', 'NEGRONI', 'COPA', 'COPAS', 'CUBATA', 'CUBATAS', 'COMBINADO', 'COMBINADOS',
    'CHUPITO', 'CHUPITOS', 'CARAJILLO', 'IRISH COFFEE', 'CAFE IRLANDES', 'BACARDI', 'BEEFEATER',
    'TANQUERAY', 'HENDRICKS', 'HENDRICK', 'BALLANTINES', 'BALLANTINE', 'JB', 'J B', 'DYC', 'CUTTY',
    'SMIRNOFF', 'ABSOLUT', 'ERISTOFF', 'BARCELO', 'BRUGAL', 'HAVANA', 'NEGRITA', 'CACIQUE',
    'PAMPERO', 'MATUSALEM', 'ZACAPA', 'CAPTAIN MORGAN', 'LARIOS', 'PUERTO DE INDIAS', 'GORDONS',
    'BOMBAY', 'SEAGRAMS', 'SEAGRAM', 'MASTERS', 'BROCKMANS', 'XORIGUER', 'CHIVAS', 'JACK DANIELS',
    'JACK DANIEL', 'JOHNNIE WALKER', 'JAMESON', 'WHITE LABEL', 'CARDHU', 'SOBERANO', 'VETERANO',
    'TERRY', 'CARLOS I', 'MALIBU', 'COINTREAU', 'FRANGELICO', 'AMARETTO', 'DISARONNO', 'RUAVIEJA',
    // Otros idiomas que el lector ya entiende (inglés, alemán, italiano, francés, portugués, euskera)
    'BEER', 'BEERS', 'PINT', 'PINTS', 'WINE', 'WINES', 'CIDER', 'BIER', 'BIERE', 'BIERES',
    'WEISSBIER', 'HEFEWEIZEN', 'WEIZEN', 'PILS', 'PILSEN', 'PILSNER', 'BIRRA', 'BIRRE', 'VIN', 'VINS',
    'WEIN', 'SEKT', 'GLUHWEIN', 'VINHO', 'CERVEJA', 'CERVESA', 'GARAGARDOA', 'ARDOA'
  ];

  // Palabras de bebida que no dicen qué hay dentro: un envase o una marca
  // que también es otra cosa. Cuentan como alcohol salvo que la línea diga
  // qué refresco es («JARRA DE AGUA», «BOTELLIN DE AGUA»).
  var SI_DEBIL = [
    'JARRA', 'JARRAS', 'BOTELLA', 'BOTELLAS', 'BOTELLIN', 'BOTELLINES', 'TERCIO', 'TERCIOS',
    'QUINTO', 'QUINTOS', 'PINTA', 'PINTAS', 'ESTRELLA', 'CORONA', 'TURIA', 'AGUILA', 'AMBAR'
  ];

  // Refrescos. NO quitan el alcohol de una mezcla («RON CON COCA COLA»):
  // solo deciden qué lleva un envase o una marca de SI_DEBIL.
  var REFRESCOS = [
    'AGUA', 'AGUAS', 'ZUMO', 'ZUMOS', 'REFRESCO', 'REFRESCOS', 'GASEOSA', 'COLA', 'COCA', 'PEPSI',
    'TONICA', 'FANTA', 'SPRITE', 'KAS', 'NESTEA', 'AQUARIUS', 'TRINA', 'MOSTO', 'LIMONADA',
    'NARANJADA', 'HORCHATA', 'GRANIZADO', 'BATIDO', 'LECHE', 'TE', 'INFUSION', 'CAFE', 'SODA',
    'SCHWEPPES', '7UP', 'SEVEN UP', 'RED BULL', 'REDBULL', 'MONSTER', 'ISOTONICO', 'POWERADE',
    'MINERAL', 'CASERA', 'HIELO', 'GRANINI',
    // Aguas de marca: «BOTELLA SOLAN DE CABRAS» es agua
    'SOLAN DE CABRAS', 'SOLAN', 'LANJARON', 'FONT VELLA', 'BEZOYA', 'FONTER', 'VICHY', 'VERI',
    'CABREIROA', 'AQUAREL', 'FONTECELTA', 'SANT ANIOL', 'MONDARIZ', 'AQUABONA', 'VILAJUIGA',
    'PERRIER', 'SAN PELLEGRINO', 'EVIAN', 'VITTEL', 'FONT DOR', 'FUENTE LIVIANA', 'SOLARES'
  ];

  // 1. Negación clara del alcohol: gana siempre.
  var NEGACION = [
    'SIN ALCOHOL', 'SIN ALC', 'S/ALC', 'S/ALCOHOL', 'S/A', '0,0', '0.0', 'TOSTADA 0',
    'ALCOHOL FREE', 'ALCOHOLFREE', 'FREE DAMM', 'NON ALCOHOLIC', 'NO ALCOHOL', 'ALKOHOLFREI',
    'ALKOHOLFREIES', 'ANALCOLICA', 'ANALCOLICO', 'SANS ALCOOL', 'SEM ALCOOL',
    'SINALCOHOL', 'DESALCOHOLIZADO', 'DESALCOHOLIZADA',
    // «SIN ALCOH», «S/ALCOHO»: el ticket corta el nombre por el ancho de la columna
    /(?:^| )(?:SIN|S\/) ?ALC[A-Z]*(?:$| )/,
    // «0'0»: el apóstrofo se queda en un espacio al normalizar
    /(?:^|[^0-9,.])0 0(?:$|[^0-9,.])/,
    // «0%», pero no «5,0%» ni «10%»
    /(?:^|[^0-9,.])0 ?%/,
    // «SIN» al final del nombre: «MAHOU SIN», «CAÑA SIN», «MAHOU SIN 33CL».
    // «SIN GLUTEN», «SIN FILTRAR» o «SIN AZUCAR» no hablan del alcohol.
    /(?:^| )SIN(?: (?:\d[\d,.\/X]*(?:CL|ML|L|LT|LTS|CC)?|X ?\d+|CL|ML|L|LT|CC|LATAS?|BOTELLAS?|BOTELLIN|BOT|TERCIO|QUINTO|PACK|PK|GRIFO|JARRA|PINTA|CANA|DOBLE|TOSTADA))*$/
  ];

  // 2. Llevan alcohol aunque aparezca un refresco o una palabra de la lista NO.
  var SIEMPRE = [
    'RON COLA', 'RON CON COLA', 'GIN TONICA', 'GIN CON TONICA', 'GINEBRA TONICA',
    'WHISKY COLA', 'VODKA NARANJA', 'VODKA LIMON', 'CUBALIBRE', 'CUBA LIBRE',
    'TINTO DE VERANO', 'CALIMOCHO', 'KALIMOTXO', 'CLARA DE LIMON', 'CLARA CON LIMON',
    'CLARA CON LIMONADA', 'AGUA DE VALENCIA',
    'CARAJILLO', 'IRISH COFFEE', 'CAFE IRLANDES', 'COPA DE VINO', 'COPA DE CAVA', 'COPA VINO',
    'CREMA DE ORUJO', 'CREMA DE WHISKY', 'LICOR DE HIERBAS', 'ORUJO DE HIERBAS', 'CREMA DE PACHARAN',
    // «CREMA ORUJO», «CREMA DE LICOR», «CHUPITO DE CREMA»: CREMA está en NO por los postres
    /(?:^| )CREMAS? (?:DE )?(?:ORUJO|ORUXO|WHISKY|WHISKEY|LICOR|PACHARAN|PATXARAN|AGUARDIENTE)(?:$| )/,
    /(?:^| )CHUPITOS? (?:DE )?CREMA(?:$| )/,
    // «VASO DE VINO»: «VASOS» está en NO por los vasos de plástico
    /(?:^| )VASOS? (?:DE )?(?:VINO|TINTO|SIDRA|CERVEZA|CAVA|VERMUT|SANGRIA)(?:$| )/
  ];

  // 3. Comida, platos y objetos. Si aparece cualquiera, la línea NO se marca.
  var NO = [
    // Platos que llevan la bebida en el nombre
    'VINAGRE', 'VINEGAR', 'BALSAMICO', 'MODENA', 'HELADO', 'TARTA', 'BIZCOCHO', 'BOMBON', 'BOMBONES',
    'PASTEL', 'SALSA', 'SAUCE', 'ADEREZO', 'YOGUR', 'NATA', 'CREMA', 'FLAN', 'PASAS', 'CHOCOLATE',
    'GALLETA', 'GALLETAS', 'POLLO', 'CERDO', 'TERNERA', 'CORDERO', 'GUISO', 'ESTOFADO', 'SALMON',
    'TORTILLA', 'ACEITE', 'BATTERED', 'HOJALDRE', 'RELLENA', 'RELLENAS',
    // Un menú es sobre todo comida: quien no bebe no deja de pagarlo
    'MENU', 'MENUS',
    'PLATO COMBINADO', 'PLATOS COMBINADOS',
    /(?:^| )COMBINADOS? (?:N|NO|NUM|NUMERO)? ?\d/,
    'AL VINO', 'A LA CERVEZA', 'A LA SIDRA', 'AL JEREZ', 'AL CAVA', 'AL OPORTO', 'AL PEDRO XIMENEZ',
    'AL PX', 'AL WHISKY', 'AL BRANDY', 'AL CONAC', 'AL RON', 'AL ORUJO', 'AL VERMUT', 'AL MOSCATEL',
    'AL TXAKOLI', 'AL CHACOLI', 'AL PACHARAN', 'DE LOMO', 'COPA DE FRUTA', 'COPA DE FRUTAS',
    'AL ALBARINO', 'AL RIBEIRO', 'AL TINTO', 'AL CHAMPAN', 'AL VERDEJO', 'AL MARSALA',
    'PONCHE SEGOVIANO', 'UVA MOSCATEL', 'UVAS MOSCATEL', 'ANIS VERDE', 'COPA DE AGUA', 'COPAS DE AGUA',
    // Tablas y raciones («COMBINADO DE IBERICOS», «RUEDA DE QUESO», «CAÑA DE CABRA»).
    // Sin «QUESO» suelto: «VINO Y QUESO» sí lleva alcohol.
    /(?:^| )COMBINADOS? (?:DE )?(?:IBERICOS?|EMBUTIDOS?|MARISCOS?|QUESOS?|CARNES?|PESCADOS?|FRITOS?|VERDURAS?|CROQUETAS|FIAMBRES?|AHUMADOS?|PATES?|TAPAS|RACIONES)(?:$| )/,
    'DE QUESO', 'DE QUESOS', 'DE CABRA',
    // Falsos amigos frecuentes
    'PIZZA', 'HUEVO', 'HUEVOS', 'PASTEURIZADA', 'PASTEURIZADAS', 'GRANO', 'ESTRELLADO',
    'SEMILLA', 'SEMILLAS', 'MOLIDO',
    // Objetos de fiesta
    'PLASTICO', 'PLASTICOS', 'DESECHABLE', 'DESECHABLES', 'CRISTAL', 'VASOS', 'MENSTRUAL'
  ];

  // 3b. «X DE RUEDA», «X DE CRIANZA», «X DE ANIS»: la bebida da nombre a otra
  // cosa («QUESO DE RUEDA», «CORDERO DE CRIANZA», «ROSQUILLAS DE ANIS»).
  // Solo hay alcohol si el resto del nombre lo dice («VINO DE RUEDA»).
  var DE_PLATO = ['DE RUEDA', 'DE CRIANZA', 'DE ANIS'];

  function normalizar(s) {
    return String(s || '')
      .toUpperCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/Ñ/g, 'N')
      .replace(/[^A-Z0-9,.\/% ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapar(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  var cache = {};
  function re(palabra) {
    if (palabra instanceof RegExp) return palabra;
    if (!cache[palabra]) {
      // Límite de palabra a mano: \b no funciona con "0,0" ni con "S/A"
      cache[palabra] = new RegExp('(?:^|[^A-Z0-9])' + escapar(palabra) + '(?:$|[^A-Z0-9])');
    }
    return cache[palabra];
  }

  function contieneAlguna(texto, lista) {
    for (var i = 0; i < lista.length; i++) if (re(lista[i]).test(texto)) return true;
    return false;
  }

  /** Regla 4: ¿hay alguna palabra de bebida con alcohol? */
  function nombraBebida(t) {
    if (contieneAlguna(t, SI)) return true;
    return contieneAlguna(t, SI_DEBIL) && !contieneAlguna(t, REFRESCOS);
  }

  /** ¿Parece una bebida con alcohol, solo por el nombre? */
  function detectar(nombre) {
    var t = normalizar(nombre).replace(/[.,\/ ]+$/, '');
    if (!t) return false;
    if (contieneAlguna(t, NEGACION)) return false;
    if (contieneAlguna(t, SIEMPRE)) return true;
    if (contieneAlguna(t, NO)) return false;
    for (var i = 0; i < DE_PLATO.length; i++) {
      t = t.replace(new RegExp('(^|[^A-Z0-9])' + escapar(DE_PLATO[i]) + '(?=$|[^A-Z0-9])', 'g'), '$1 ');
    }
    return nombraBebida(t);
  }

  /**
   * ¿Lleva alcohol este artículo? Manda lo que haya decidido el usuario a
   * mano (a.alcohol === true/false); si no ha dicho nada, lo que detecte el
   * nombre.
   */
  function lleva(articulo) {
    if (!articulo) return false;
    if (articulo.alcohol === true || articulo.alcohol === false) return articulo.alcohol;
    return detectar(articulo.nombre);
  }

  return { detectar: detectar, lleva: lleva, _normalizar: normalizar };
})();
