// Runs the browser test pages in a real Chromium and fails if any check fails.
//   node tests/run.mjs            all suites, at the same time
//   node tests/run.mjs engine     only one: engine, screens, receipts or link
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.gz': 'application/gzip',
};

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = normalize(join(ROOT, path.endsWith('/') ? path + 'index.html' : path));
  if (!file.startsWith(normalize(ROOT + sep)) && !file.startsWith(ROOT)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});

const suites = { engine, screens, receipts, link };

/** The sums: splitting, rounding, settling up, reading ticket text, QR codes. */
async function engine(page, base) {
  await page.goto(`${base}/pruebas.html`);
  await page.waitForFunction(() => /\d+ de \d+ pruebas|fallo/i.test(document.body.innerText), null, { timeout: 60_000 });
  const line = await page.evaluate(() => document.body.innerText.split('\n').find((l) => /\d+ de \d+ pruebas|fallo\(/i.test(l)));
  const [ok, total] = (line.match(/\d+/g) ?? []).map(Number);
  return { ok: line.includes('✅') && ok === total, detail: line };
}

/** Starts the app and goes through every screen, back button included. */
async function screens(page, base) {
  await page.goto(`${base}/humo.html`);
  await page.waitForSelector('body[data-humo-listo]', { timeout: 240_000 });
  const detail = await page.textContent('#resumen');
  const failed = await page.$$eval('#salida .caso.mal', (els) => els.map((e) => e.textContent));
  return { ok: detail.includes('✅') && !failed.length, detail: [detail, ...failed].join('\n    ') };
}

/** Draws a clean receipt whose contents are known, reads it, compares line by line. */
async function receipts(page, base) {
  await page.goto(`${base}/prueba-ocr.html`);
  await page.waitForFunction(() => /Acierto global: \d+/.test(document.body.innerText), null, { timeout: 120_000 });
  const score = Number((await page.evaluate(() => document.body.innerText)).match(/Acierto global: (\d+)/)[1]);
  return { ok: score === 100, detail: `clean drawn receipt read at ${score} %` };
}

/** Opens a shared link in which every text is an attack, and checks that nothing runs. */
async function link(page, base) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => { errors.push(`dialog: ${d.message()}`); d.dismiss(); });

  await page.goto(`${base}/index.html`);
  const payload = await page.evaluate(() => {
    const evil = '"\'><img src=x onerror="window.__attacked=1"><script>window.__attacked=1</script>';
    const g = Estado.crearGrupo({ nombre: 'Trip', emoji: '🏖️', divisaBase: 'EUR', participantes: ['Ana', 'Leo', 'Marta'] });
    const ids = g.participantes.map((p) => p.id);
    for (const titulo of ['Dinner', 'Taxi']) {
      Estado.guardarGasto(Modelo.crearGasto({
        grupoId: g.id, titulo, categoria: 'comida', fecha: '2026-09-01', divisa: 'EUR', tasa: 1, totalCentimos: 9000,
        pagadores: [{ participanteId: ids[0], centimos: 9000 }],
        reparto: { modo: 'iguales', participantes: ids }, creadoPor: ids[0],
      }));
    }
    const pack = Estado.exportarGrupo(g.id);
    // Only the values without which the group would be rejected are left alone.
    const keep = new Set(['formato', 'tipo', 'id', 'grupoId', 'participanteId', 'participantes', 'fecha', 'modo', 'divisa', 'divisaBase', 'creadoPor']);
    const poison = (v, key) => {
      if (typeof v === 'string') return keep.has(key) ? v : evil;
      if (Array.isArray(v)) return v.map((x) => poison(x, key));
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, poison(x, k)]));
      return v;
    };
    const bytes = new TextEncoder().encode(JSON.stringify(poison(pack, '')));
    localStorage.clear();
    return { id: g.id, load: 'j' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') };
  });

  const other = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } });
  const p = await other.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { errors.push(`dialog: ${d.message()}`); d.dismiss(); });
  await p.goto(`${base}/index.html#/i/${payload.load}`);
  await p.click('[data-si]');
  await p.waitForFunction((id) => !!Estado.grupo(id), payload.id);
  await p.waitForTimeout(800);

  let seen = 0;
  const expense = await p.evaluate((id) => Estado.gastosDe(id)[0]?.id, payload.id);
  const g = `#/g/${payload.id}`;
  for (const route of ['#/grupos', g, `${g}/balances`, `${g}/resumen`, `${g}/gasto/${expense}`, `${g}/escanear`, '#/actividad', '#/ajustes']) {
    await p.evaluate((r) => { UI.cerrarTodas?.({ sinHistorial: true }); location.hash = r; }, route);
    await p.waitForTimeout(350);
    if ((await p.textContent('body')).includes('onerror=')) seen++;
  }
  const attacked = await p.evaluate(() => !!window.__attacked || !!document.querySelector('img[onerror]'));
  await other.close();
  return {
    // seen > 0 proves the attack text really reached the screens, as plain text.
    ok: !attacked && !errors.length && seen > 0 && !!expense,
    detail: `attack text shown as plain text on ${seen} screens, code run: ${attacked ? 'YES' : 'none'}${errors.length ? `, errors: ${errors.join(' | ')}` : ''}`,
  };
}

const chosen = process.argv.slice(2);
const unknown = chosen.filter((n) => !suites[n]);
if (unknown.length) {
  console.error(`Unknown suite: ${unknown.join(', ')}. Use: ${Object.keys(suites).join(', ')}`);
  process.exit(2);
}

await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const results = await Promise.all((chosen.length ? chosen : Object.keys(suites)).map(async (name) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    return { name, ...(await suites[name](await context.newPage(), base)) };
  } catch (e) {
    return { name, ok: false, detail: e.message };
  } finally {
    await context.close();
  }
}));
await browser.close();
server.close();

for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}: ${r.detail}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
