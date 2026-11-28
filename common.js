/* ===== সবার জন্য সাধারণ কোড ===== */
const API_URL = 'https://script.google.com/macros/s/AKfycbzI2PhD3aJgu8JvhgN25CW2iJtMFwEhy6CWqpM2i1Usq449tsHtVPq9e54O20okttg/exec'; // Apps Script Deploy করার পর /exec লিঙ্কটি এখানে বসান

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg, type = '') {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.className = 'show ' + type;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = ''), 3500);
}

/* ---------- কনফিগ ক্যাশ (সার্ভারের প্রতিটি উত্তরের সাথে আপডেট হয়) ---------- */
const DEFAULT_CFG = {
  LIVENESS_MODE: 'AUTO', FACE_THRESHOLD: '0.5', GEOFENCE: 'OFF', GEO_LAT: '', GEO_LNG: '', GEO_RADIUS_M: '150',
  CACHE_EXPIRY_DAYS: '30', DEVICE_BINDING: 'ON', FIRST_USE_APPROVAL: 'ON', REQUIRED_DOCS: 'Aadhaar,PAN,Bank_Passbook,Photo',
  AUDIT_PHOTO_PERCENT: '10', QR_REFRESH_SECONDS: '20', FACE_QR_MAX_GAP_SECONDS: '60', KIOSK_WAKELOCK: 'ON'
};
function getCfg() { try { return Object.assign({}, DEFAULT_CFG, JSON.parse(localStorage.getItem('cfg') || '{}')); } catch (e) { return { ...DEFAULT_CFG }; } }
function saveCfg(c) { try { localStorage.setItem('cfg', JSON.stringify(c)); localStorage.setItem('cfg_at', String(Date.now())); } catch (e) { } }

/* ---------- API ---------- */
async function api(action, payload = {}, opt = {}) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), opt.timeout || 30000);
  let res;
  try {
    // হেডার ছাড়া POST = "simple request", তাই CORS preflight লাগে না
    res = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action, ...payload }), signal: ctrl.signal, redirect: 'follow' });
  } catch (e) {
    clearTimeout(to);
    const er = new Error('ইন্টারনেট সংযোগ নেই বা সার্ভার সাড়া দিচ্ছে না'); er.code = 'NETWORK'; throw er;
  }
  clearTimeout(to);
  let j;
  try { j = await res.json(); } catch (e) { const er = new Error('সার্ভার থেকে ভুল উত্তর এসেছে'); er.code = 'BADRESP'; throw er; }
  if (!j.ok) { const er = new Error(j.msg || 'ত্রুটি'); er.code = j.code; throw er; }
  if (j.cfg) saveCfg(j.cfg);
  return j;
}

/* ---------- IndexedDB key-value (ফেস ডেটা ও অফলাইন কিউ) ---------- */
const kv = (() => {
  let dbp;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('att', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('kv', mode), rq = fn(t.objectStore('kv'));
      t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error);
    });
  }
  return { get: k => tx('readonly', s => s.get(k)), set: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)) };
})();

function uuid() { return (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); })); }
function deviceId() {
  try { let d = localStorage.getItem('dev_id'); if (!d) { d = uuid(); localStorage.setItem('dev_id', d); } return d; }
  catch (e) { return 'tmp-' + uuid(); }
}

/* ---------- স্ক্রিন বদল ---------- */
function show(id) { $$('.screen').forEach(s => (s.hidden = s.id !== id)); window.scrollTo(0, 0); }

/* ---------- ক্যামেরা ---------- */
async function startCamera(video, facing = 'user', size = { width: 320, height: 240 }) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: size.width }, height: { ideal: size.height }, frameRate: { ideal: 30 } }, audio: false
  });
  video.srcObject = stream; video.muted = true; video.setAttribute('playsinline', '');
  await video.play();
  return stream;
}
function stopCamera(stream, video) {
  try { stream && stream.getTracks().forEach(t => t.stop()); } catch (e) { }
  if (video) video.srcObject = null;
}

/* ---------- স্ক্রিপ্ট লোডার ---------- */
const _scripts = {};
function loadScript(src) {
  return _scripts[src] || (_scripts[src] = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete _scripts[src]; rej(new Error('লাইব্রেরি লোড হয়নি: ' + src)); };
    document.head.appendChild(s);
  }));
}

/* ---------- ফেস লাইব্রেরি (একবার লোড, Service Worker ক্যাশ করে) ---------- */
const FACE_CDN = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13/dist/face-api.js';
const FACE_MODELS = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13/model/';
let _faceReady;
function loadFace() {
  return _faceReady || (_faceReady = (async () => {
    await loadScript(FACE_CDN);
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODELS),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(FACE_MODELS),
      faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODELS)
    ]);
  })().catch(e => { _faceReady = null; throw e; }));
}
const TFD = () => new faceapi.TinyFaceDetectorOptions({ inputSize: 160, scoreThreshold: 0.5 });
const detectLm = v => faceapi.detectSingleFace(v, TFD()).withFaceLandmarks(true);
const detectFull = v => faceapi.detectSingleFace(v, TFD()).withFaceLandmarks(true).withFaceDescriptor();

const _d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const _ear = p => (_d(p[1], p[5]) + _d(p[2], p[4])) / (2 * _d(p[0], p[3]));
function faceMetrics(lm) {
  const p = lm.positions;
  const ear = (_ear(p.slice(36, 42)) + _ear(p.slice(42, 48))) / 2;
  const yaw = (p[30].x - p[0].x) / (p[16].x - p[0].x);
  const eyeY = (p[36].y + p[45].y) / 2;
  const pitch = (p[30].y - eyeY) / (p[8].y - eyeY);
  return { ear, yaw, pitch };
}
function euclid(a, b) { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s); }
function minDist(desc, stored) { return Math.min(...stored.map(s => euclid(s, desc))); }

/* ---------- ছবি ---------- */
async function compressImage(file, maxDim = 1280, q = 0.72) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
function snapshot(video, w = 240) {
  const k = w / video.videoWidth, c = document.createElement('canvas');
  c.width = w; c.height = Math.round(video.videoHeight * k);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  let d = c.toDataURL('image/webp', 0.55);
  if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/jpeg', 0.5);
  return d;
}

/* ---------- Service Worker ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
