/* AgriHealth AI – sw.js (service worker)
   Makes the app installable and saves it on the phone so it works without internet.
   Pages are saved straight away; the AI model is saved in the background. */
const CACHE = "agrihealth-1f5d2a274a";
const SHELL = [
 "./",
 "404.html",
 "about.html",
 "css/style.css",
 "detect.html",
 "diseases.html",
 "diseases/mango-anthracnose.html",
 "diseases/mango-bacterial-canker.html",
 "diseases/mango-dieback.html",
 "diseases/mango-gall-midge.html",
 "diseases/mango-healthy.html",
 "diseases/mango-hopper.html",
 "diseases/mango-leaf-cutting-weevil.html",
 "diseases/mango-malformation.html",
 "diseases/mango-mealybug.html",
 "diseases/mango-powdery-mildew.html",
 "diseases/mango-quick-decline.html",
 "diseases/sooty-mould.html",
 "diseases/sugarcane-banded-chlorosis.html",
 "diseases/sugarcane-brown-spot.html",
 "diseases/sugarcane-grassy-shoot.html",
 "diseases/sugarcane-healthy.html",
 "diseases/sugarcane-mosaic.html",
 "diseases/sugarcane-pokkah-boeng.html",
 "diseases/sugarcane-pyrilla.html",
 "diseases/sugarcane-red-rot.html",
 "diseases/sugarcane-rust.html",
 "diseases/sugarcane-sett-rot.html",
 "diseases/sugarcane-top-borer.html",
 "diseases/sugarcane-whip-smut.html",
 "diseases/sugarcane-yellow-leaf.html",
 "fonts/plus-jakarta-sans-latin-400-normal.woff2",
 "fonts/plus-jakarta-sans-latin-600-normal.woff2",
 "fonts/plus-jakarta-sans-latin-700-normal.woff2",
 "fonts/plus-jakarta-sans-latin-800-normal.woff2",
 "images/favicon.svg",
 "images/icon-192.png",
 "images/icon-512.png",
 "images/icon-maskable-512.png",
 "images/screen-home.png",
 "images/screen-result.png",
 "images/screen-wide.png",
 "index.html",
 "js/app.js",
 "js/data.js",
 "js/detect.js",
 "js/meta.js",
 "js/model.js",
 "site.webmanifest"
];
const HEAVY = [
 "model/head.bin",
 "model/model.onnx",
 "vendor/ort/ort-wasm-simd-threaded.mjs",
 "vendor/ort/ort-wasm-simd-threaded.wasm",
 "vendor/ort/ort.wasm.min.js"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("agrihealth-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
  // save the AI model for offline use, without slowing down the install
  caches.open(CACHE).then((c) => Promise.all(HEAVY.map((f) => c.match(f).then((hit) => hit || c.add(f))))).catch(() => {});
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => (req.mode === "navigate" ? caches.match("./index.html") : Response.error())))
  );
});
