**[Read in English](README.md)**

# receipt-splitter

[![Pruebas](https://github.com/fernandoirun/receipt-splitter/actions/workflows/tests.yml/badge.svg)](https://github.com/fernandoirun/receipt-splitter/actions/workflows/tests.yml)

Cena de doce, tres no beben y la cuenta se divide entre doce. Esta app lee una foto del ticket y lo reparte artículo por artículo: tocas una cara y esa persona deja de pagar ese producto. Con un interruptor, quien no bebe sale de todo lo que lleva alcohol.

**[Abrir la app](https://fernandoirun.github.io/receipt-splitter/)**. No hay que registrarse y lo que escribes se queda en tu navegador.

<p>
  <img src="assets/who-doesnt-drink.png" width="32%" alt="¿Quién no bebe? Un interruptor por persona">
  <img src="assets/split-by-item.png" width="32%" alt="El ticket, producto a producto, con una cara por persona">
  <img src="assets/totals.png" width="32%" alt="Lo que le toca a cada uno, con la propina en proporción">
</p>

## Qué hace

- **Lee el ticket en el propio móvil.** Productos, cantidades, precios, IVA, propina y descuentos. Si la foto sale mal, puedes pegar el texto que lee la cámara del teléfono.
- **Reconoce el alcohol.** Marca el vino y las cañas, distingue una Mahou de una Mahou 0,0 y el vino del vinagre de vino, y lo puedes corregir.
- **Reparte bien el IVA y la propina.** Según lo que ha tomado cada uno, para que la ensalada no pague la propina del chuletón.
- **Salda las cuentas.** Los saldos, las pocas transferencias que los dejan a cero, varias divisas y varios pagadores en un mismo gasto.
- **Comparte el grupo con un enlace o un QR.** El grupo viaja dentro del propio enlace. No hay servidor.

## Decisiones de diseño

| Problema | Qué hice | Dónde |
|---|---|---|
| 100 € entre tres no es exacto | Todo va en céntimos enteros y los que sobran van a los restos más grandes. 3.000 repartos al azar suman el total | [`js/calculo.js`](js/calculo.js) |
| El lector se equivoca | Siempre se revisa la lista. Si no cuadra con el total, lo dice y enseña la diferencia | [`js/vistas/escaner.js`](js/vistas/escaner.js) |
| Limpiar la foto puede empeorarla | Medí el orden de los pasos. Quitar el ruido antes de ampliar parecía lo correcto y bajó el ticket de prueba del 100 % al 50 % | [`js/ocr.js`](js/ocr.js) |
| Un enlace compartido lo puede fabricar cualquiera | Se revisa campo por campo, solo puede tocar el grupo que enseña y se corta si al abrirse ocupa demasiado | [`js/estado.js`](js/estado.js) |
| El dólar se mueve después del viaje | Cada gasto guarda el cambio del día en que se apuntó | [`js/divisas.js`](js/divisas.js) |

Es JavaScript a secas, sin framework y sin compilar. Lo único de terceros es [Tesseract](vendor/tesseract), que lee la foto y va incluido para que funcione sin conexión.

## Lo que todavía no hace bien

- **No lo he medido con fotos reales.** Lee al 100 % un ticket limpio dibujado por la prueba, y al 0 % el mismo torcido, con grano y con sombra. Las fotos de verdad quedarán entre las dos cosas.
- **No se sincroniza.** Si dos personas apuntan gastos a la vez, cada una tiene los suyos hasta que se vuelvan a pasar el enlace. De cada gasto se queda la versión más reciente.
- **El cambio de divisas necesita conexión.** Es lo único que le pide a otra web ([Frankfurter](https://frankfurter.dev), con datos del Banco Central Europeo), y solo cuando pulsas el botón.

## Abrirla y probarla

En Windows, doble clic en `INICIAR.bat`. En cualquier otro sitio vale un servidor de archivos:

```bash
git clone https://github.com/fernandoirun/receipt-splitter.git
cd receipt-splitter
python -m http.server 8080
```

Las pruebas abren la app en un Chromium de verdad. Hace falta Node 24.

```bash
npm install
npx playwright install chromium
npm test
```

| Prueba | Qué comprueba |
|---|---|
| `engine` | 176 comprobaciones: repartos, liquidación, texto de tickets, alcohol y códigos QR |
| `screens` | 347 comprobaciones: todas las pantallas, el botón Atrás, tickets a medias e importaciones |
| `receipts` | Dibuja un ticket del que se sabe lo que pone, lo lee y compara línea a línea |
| `link` | Abre un enlace compartido en el que cada texto es un ataque y comprueba que no se ejecuta nada |

## Licencia

[MIT](LICENSE). Tesseract tiene la suya, [Apache 2.0](vendor/tesseract/LICENSE).
