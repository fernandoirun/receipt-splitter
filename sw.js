/* Service worker: hace que la app funcione sin conexión.
   OJO: los navegadores solo lo activan con HTTPS o en el propio ordenador
   (localhost). Abriendo la app por la wifi de casa (http://192.168…) no se
   registra, y entonces el móvil necesita conexión con el PC.

   Dos cachés separadas, para que una actualización de la app no obligue a
   volver a descargar los ~26 MB del motor de OCR:
     · la de la app  -> «red primero»: los arreglos llegan en cuanto hay red
     · la del motor  -> «caché primero»: no cambia nunca */

const CACHE_APP = 'gastos-app-v2';
const CACHE_MOTOR = 'gastos-motor-v1';

const ESENCIALES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icono.svg',
  './icono-maskable.svg',
  './css/estilo.css',
  './js/util.js',
  './js/calculo.js',
  './js/categorias.js',
  './js/divisas.js',
  './js/modelo.js',
  './js/estado.js',
  './js/ui.js',
  './js/alcohol.js',
  './js/parser-ticket.js',
  './js/ocr.js',
  './js/qr.js',
  './js/compartir.js',
  './js/app.js',
  './js/vistas/grupos.js',
  './js/vistas/grupo.js',
  './js/vistas/gasto.js',
  './js/vistas/escaner.js',
  './js/vistas/balances.js',
  './js/vistas/estadisticas.js',
  './js/vistas/actividad.js',
  './js/vistas/ajustes.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_APP)
      // addAll falla entero si un recurso falla; los metemos de uno en uno
      .then((c) => Promise.allSettled(ESENCIALES.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves
        .filter((k) => k !== CACHE_APP && k !== CACHE_MOTOR)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const esMotor = url.pathname.indexOf('/vendor/') >= 0;
  const esNavegacion = req.mode === 'navigate';

  if (esMotor) {
    e.respondWith(
      caches.open(CACHE_MOTOR).then((c) => c.match(req).then((guardado) => {
        if (guardado) return guardado;
        return fetch(req).then((res) => {
          if (res && res.ok) c.put(req, res.clone()).catch(() => {});
          return res;
        });
      }))
    );
    return;
  }

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copia = res.clone();
          caches.open(CACHE_APP).then((c) => c.put(req, copia)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => {
        if (r) return r;
        // Solo a una navegación se le puede servir la portada de reserva
        if (esNavegacion) return caches.match('./index.html');
        return new Response('', { status: 504, statusText: 'Sin conexión' });
      }))
  );
});
