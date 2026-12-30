**[Read in English](README.md)**

# receipt-splitter

[![Pruebas](https://github.com/fernandoirun/receipt-splitter/actions/workflows/tests.yml/badge.svg)](https://github.com/fernandoirun/receipt-splitter/actions/workflows/tests.yml)

Quería una app para repartir el ticket en la que cada uno pagara lo que ha tomado, y que a quien no bebe no le tocara el vino. Haces una foto y, si alguien no ha probado un producto, tocas su cara y deja de pagarlo. El alcohol se quita de golpe, con un interruptor por persona.

**[Abrir la app](https://fernandoirun.github.io/receipt-splitter/)**. No hay que registrarse y lo que escribes se queda en tu navegador.

<p>
  <img src="assets/who-doesnt-drink.png" width="32%" alt="¿Quién no bebe? Un interruptor por persona">
  <img src="assets/split-by-item.png" width="32%" alt="El ticket, producto a producto, con una cara por persona">
  <img src="assets/totals.png" width="32%" alt="Lo que le toca a cada uno, con la propina en proporción">
</p>

## Leer el ticket

La foto la lee [Tesseract](vendor/tesseract) en el propio móvil y no sale de ahí. Si no la entiende, puedes pegar el texto que saca Google Lens.

El aceite de oliva desaparecía del ticket, porque OLIVA lleva dentro IVA y la app lo tomaba por una línea de impuestos. Ahora busca palabras enteras. En la prueba de eso hay también una BASE DE PIZZA, por la base imponible.

Con fotos reales no lo he medido, solo con un ticket dibujado por ordenador. Limpio lo lee al 100 %, y torcido, con grano y con sombra no lee ni una línea, así que la lista se revisa siempre antes de repartir. También medí el orden. Si la foto se limpia antes de ampliarla, baja al 50 %, porque los trazos miden 2 o 3 píxeles y el filtro de ruido se los come.

## Repartir

El vino y las cañas los marca sola, y distingue una Mahou de una Mahou 0,0. Si se equivoca, tocas la copa del producto. La propina va en proporción a lo que ha tomado cada uno.

También lleva los saldos del grupo, con varias divisas si hace falta (el cambio se lo pide a [Frankfurter](https://frankfurter.dev) cuando le das al botón, y es lo único que pide fuera). No hay servidor. El grupo se pasa con un enlace o un QR que lleva los datos dentro, y si dos personas apuntan gastos a la vez, cada una tiene los suyos hasta que se lo vuelvan a pasar.

## Abrirla y probarla

En Windows, doble clic en `INICIAR.bat`. En otro sistema vale cualquier servidor de archivos:

```bash
git clone https://github.com/fernandoirun/receipt-splitter.git
cd receipt-splitter
python -m http.server 8080
```

Es JavaScript sin framework y no hay que compilar nada. Las pruebas abren la app en un Chromium de verdad y piden Node 24:

```bash
npm install
npx playwright install chromium
npm test
```

Una de ellas abre un enlace compartido con HTML malicioso en los textos y mira que no se ejecute nada.

## Licencia

[MIT](LICENSE). Tesseract tiene la suya, [Apache 2.0](vendor/tesseract/LICENSE).
