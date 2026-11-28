/* AI লাইব্রেরি ও মডেল ক্যাশ করে, যাতে দ্বিতীয়বার থেকে প্রায় তাৎক্ষণিক লোড হয় */
const V = 'att-v1';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname === 'cdn.jsdelivr.net') {
    // CDN ফাইল: ক্যাশ-ফার্স্ট
    e.respondWith(caches.open(V).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }));
  } else if (u.origin === location.origin) {
    // নিজের ফাইল: নেটওয়ার্ক-ফার্স্ট (আপডেট সহজে পৌঁছায়), অফলাইনে ক্যাশ
    e.respondWith(fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(V).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request)));
  }
});
