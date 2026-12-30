**[Leer en español](README.es.md)**

# receipt-splitter

[![Tests](https://github.com/fernandoirun/receipt-splitter/actions/workflows/tests.yml/badge.svg)](https://github.com/fernandoirun/receipt-splitter/actions/workflows/tests.yml)

I wanted an app that splits a receipt by what each person had, where the people who don't drink don't pay for the wine. You take a photo, tap a face on an item and that person stops paying for it. Alcohol has its own switch, one per person.

**[Open the app](https://fernandoirun.github.io/receipt-splitter/)**. There's no account and what you type stays in your browser. It's in Spanish, and so are the code comments.

<p>
  <img src="assets/who-doesnt-drink.png" width="32%" alt="Who doesn't drink? One switch per person">
  <img src="assets/split-by-item.png" width="32%" alt="The receipt, item by item, with one face per person">
  <img src="assets/totals.png" width="32%" alt="What each person pays, with the tip in proportion">
</p>

## Reading the receipt

The photo isn't uploaded, [Tesseract](vendor/tesseract) reads it on the phone.

Olive oil used to disappear. In Spanish it's ACEITE DE OLIVA, OLIVA has IVA inside (our VAT), and the app took it for a tax line. Now it looks for whole words, and the test for that also has BASE DE PIZZA, which looks like the tax base.

Cleaning the photo before enlarging it seemed like the right order, but it took my test receipt from 100% to 50%. The strokes are only 2 or 3 pixels wide in the original and the noise filter eats them. That receipt is drawn by the computer. With the same one crooked, grainy and in shadow it can't read a single line, and I haven't measured it with real photos, so check the list before you split. You can also paste the text from Google Lens.

## Splitting it

Wine and beer get marked on their own, but not a *Mahou 0,0*, which has no alcohol. When it's wrong you tap the glass next to the item. The tip goes in proportion to what each person had.

It keeps the balances of a group too, in several currencies. The rates come from [Frankfurter](https://frankfurter.dev) when you press the button, and nothing else goes out. There's no server, so you share the group with a link or a QR code that has the data inside, and if two people add expenses at the same time, each one has their own until they send the link again.

## Run it and test it

On Windows, double-click `INICIAR.bat`. Anywhere else, use any static server:

```bash
git clone https://github.com/fernandoirun/receipt-splitter.git
cd receipt-splitter
python -m http.server 8080
```

It's plain JavaScript, no framework and no build. The tests open the app in a real Chromium, and one of them opens a shared link with malicious HTML in the texts to check that nothing runs. They need Node 24:

```bash
npm install
npx playwright install chromium
npm test
```

## License

[MIT](LICENSE). Tesseract has its own, [Apache 2.0](vendor/tesseract/LICENSE).
