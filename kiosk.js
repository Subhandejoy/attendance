/* ===== অফিস লাইভ QR (Module C) — কোনো API কল ছাড়াই প্রতি ২০ সেকেন্ডে নতুন QR ===== */
const QR_LIB = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
let K = null, lastWin = null, wake = null, timer = null, cryptoKey = null;

async function hmacCode(win) {
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode('qr|' + win));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('').substr(0, 12);
}

function drawQr(text) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  const cv = $('#qrcv'), g = cv.getContext('2d'), n = qr.getModuleCount(), size = cv.width, cell = size / n;
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(Math.floor(c * cell), Math.floor(r * cell), Math.ceil(cell), Math.ceil(cell));
}

async function tick() {
  if (!K) return;
  if (Date.now() >= K.expiresAt) return stopKiosk('সেশনের মেয়াদ শেষ। আবার লগইন করুন।');
  const now = Date.now() + K.offset, R = K.refresh * 1000, win = Math.floor(now / R);
  if (win !== lastWin) {
    lastWin = win;
    drawQr('ATT|' + K.keyDay + '|' + win + '|' + await hmacCode(win));
  }
  $('#ringfill').style.width = (100 - ((now % R) / R) * 100) + '%';
  $('#clock').textContent = new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
}

async function requestWake() {
  try { if (K && K.wakelock && 'wakeLock' in navigator && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { }
}

async function startKiosk() {
  const btn = $('#btnGo'); btn.disabled = true;
  try {
    const r = await api('kioskLogin', { username: $('#u').value, password: $('#p').value });
    await loadScript(QR_LIB);
    cryptoKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(r.qrKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    K = { token: r.token, keyDay: r.keyDay, refresh: r.refresh, wakelock: r.wakelock, expiresAt: r.expiresAt, offset: r.serverNow - Date.now() };
    $('#p').value = ''; $('#login').hidden = true; $('#qrScreen').hidden = false;
    lastWin = null; await tick(); timer = setInterval(tick, 500);
    await requestWake();
    try { if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => { }); } catch (e) { }
  } catch (e) { toast(e.message, 'err'); } finally { btn.disabled = false; }
}

function stopKiosk(msg) {
  clearInterval(timer); K = null; cryptoKey = null; lastWin = null;
  try { wake && wake.release(); } catch (e) { }
  $('#qrScreen').hidden = true; $('#login').hidden = false;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
  if (msg) toast(msg, 'err');
}

$('#btnGo').onclick = startKiosk;
$('#btnStop').onclick = async () => {
  const pw = prompt('বন্ধ করতে আপনার পাসওয়ার্ড/PIN দিন');
  if (!pw) return;
  try { await api('kioskStop', { token: K.token, password: pw }); stopKiosk(); } catch (e) { toast(e.message, 'err'); }
};
// ট্যাব আবার দেখা গেলে Wake Lock ফিরিয়ে আনি
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && K && !wake) requestWake(); });
