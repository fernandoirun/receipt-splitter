**[Leer en español](README.es.md)**

# receipt-splitter

[![Tests](https://github.com/fernandoirun/receipt-splitter/actions/workflows/tests.yml/badge.svg)](https://github.com/fernandoirun/receipt-splitter/actions/workflows/tests.yml)

Twelve people at dinner, three of them don't drink, and the bill gets split by twelve. This app reads a photo of the receipt and splits it item by item: tap a face and that person stops paying for that item. One switch takes someone out of everything with alcohol in it.

**[Open the app](https://fernandoirun.github.io/receipt-splitter/)**. There is nothing to sign up for, and what you type stays in your browser. The interface and the code comments are in Spanish.

<p>
  <img src="assets/who-doesnt-drink.png" width="32%" alt="Who doesn't drink? One switch per person">
  <img src="assets/split-by-item.png" width="32%" alt="The receipt, item by item, with one face per person">
  <img src="assets/totals.png" width="32%" alt="What each person pays, with the tip in proportion">
</p>

## What it does

- **Reads the receipt on the phone.** Items, quantities, prices, tax, tip and discounts. If the photo is bad, you can paste the text your phone's camera reads.
- **Spots the alcohol.** It marks the wine and the beers, tells *Mahou* from *Mahou 0,0* and wine from wine vinegar, and you can correct it.
- **Shares tax and tip fairly.** In proportion to what each person had, so the salad does not pay the steak's tip.
- **Settles up.** Balances, the few transfers that clear them, several currencies and several payers per expense.
- **Shares a group with a link or a QR code.** The group travels inside the link itself. There is no server.

## Design decisions

| Problem | What I did | Where |
|---|---|---|
| 100 € between three people is not exact | Amounts are whole cents and the spare ones go to the largest remainders. 3,000 random splits add up to the total | [`js/calculo.js`](js/calculo.js) |
| The reader makes mistakes | You always review the list. If it does not add up to the total, it says so and shows the difference | [`js/vistas/escaner.js`](js/vistas/escaner.js) |
| Cleaning the photo can make it worse | I measured the order of the steps. Removing noise before enlarging looked right and took the test receipt from 100 % to 50 % | [`js/ocr.js`](js/ocr.js) |
| Anyone can build a shared link | It is checked field by field, it can only touch the group it shows you, and it stops if it unpacks to too much data | [`js/estado.js`](js/estado.js) |
| The dollar moves after the trip | Each expense keeps the rate of the day it was added | [`js/divisas.js`](js/divisas.js) |

It is plain JavaScript with no framework and no build step. The only third-party code is [Tesseract](vendor/tesseract), which reads the photo and is included so that it works offline.

## What it does not do well yet

- **I have not measured it with real photos.** It reads a clean receipt drawn by the test at 100 %, and the same one crooked, grainy and in shadow at 0 %. Real photos will fall somewhere in between.
- **It does not sync.** If two people add expenses at once, each has their own until they share the link again. The most recent version of each expense wins.
- **Exchange rates need a connection.** They are the only thing it asks another site for ([Frankfurter](https://frankfurter.dev), with European Central Bank data), and only when you press the button.

## Run it and test it

On Windows, double-click `INICIAR.bat`. Anywhere else, any static server will do:

```bash
git clone https://github.com/fernandoirun/receipt-splitter.git
cd receipt-splitter
python -m http.server 8080
```

The tests open the app in a real Chromium. You need Node 24.

```bash
npm install
npx playwright install chromium
npm test
```

| Suite | What it checks |
|---|---|
| `engine` | 176 checks: splits, settling up, receipt text, alcohol, QR codes |
| `screens` | 347 checks: every screen, the back button, half-finished receipts, imports |
| `receipts` | Draws a receipt whose contents are known, reads it and compares line by line |
| `link` | Opens a shared link where every text is an attack and checks that no code runs |

## License

[MIT](LICENSE). Tesseract has its own, [Apache 2.0](vendor/tesseract/LICENSE).
