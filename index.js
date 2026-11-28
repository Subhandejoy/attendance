/* ===== স্টাফ হাজিরা অ্যাপ ===== */
const JSQR_CDN = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
const ERR_TEXT = {
  NOT_REGISTERED: 'এই Emp_ID এখনো রেজিস্টার্ড নয়', NOT_ACTIVE: 'আপনার অ্যাকাউন্ট সক্রিয় নয়',
  DEVICE_NOT_BOUND: 'এই ডিভাইস আপনার জন্য নিবন্ধিত নয়। TL/ম্যানেজারের সাহায্যে আবার সেটআপ করুন।',
  FACE_MISMATCH: 'মুখ মেলেনি। আবার চেষ্টা করুন।', QR_INVALID: 'QR কোড মেয়াদোত্তীর্ণ বা ভুল। আবার চেষ্টা করুন।'
};

let cancelled = false, activeStream = null;

function setMsg(t) { $('#msg').textContent = t; }
function setBar(p) { $('#barfill').style.width = Math.round(p * 100) + '%'; }
function cancelCheck() { if (cancelled) { const e = new Error('CANCEL'); e.code = 'CANCEL'; throw e; } }

/* ---------- ডিভাইসে কর্মীর ফেস ডেটা ---------- */
async function getRecord(empId) {
  const cfg = getCfg();
  let rec = await kv.get('face_' + empId);
  if (rec && Date.now() - rec.fetchedAt > Number(cfg.CACHE_EXPIRY_DAYS) * 864e5) {
    try { rec = await fetchFace(empId, null); }       // বাঁধা ডিভাইস হলে নিঃশব্দে নবায়ন
    catch (e) {
      if (['NOT_ACTIVE', 'NOT_REGISTERED'].includes(e.code)) { await kv.del('face_' + empId); throw e; }
      if (e.code === 'NETWORK') return rec;            // অফলাইনে পুরোনো ক্যাশ চালিয়ে নিন
      rec = null;
    }
  }
  return rec || null;
}
async function fetchFace(empId, token) {
  const r = await api('enroll', { empId, deviceId: deviceId(), token });
  const rec = { name: r.name, team: r.team, desc: r.desc, fetchedAt: Date.now() };
  await kv.set('face_' + empId, rec);
  return rec;
}
function askTL() {
  return new Promise(resolve => {
    const m = $('#modalLogin'); m.hidden = false; $('#lgUser').value = ''; $('#lgPass').value = '';
    const done = v => { m.hidden = true; $('#lgOk').onclick = $('#lgCancel').onclick = null; resolve(v); };
    $('#lgCancel').onclick = () => done(null);
    $('#lgOk').onclick = async () => {
      try {
        $('#lgOk').disabled = true;
        const r = await api('login', { username: $('#lgUser').value, password: $('#lgPass').value, purpose: 'enroll' });
        done(r.token);
      } catch (e) { toast(e.message, 'err'); } finally { $('#lgOk').disabled = false; }
    };
  });
}
async function enrollFlow(empId) {
  try { return await fetchFace(empId, null); }
  catch (e) {
    if (e.code !== 'AUTH') throw e;
  }
  const token = await askTL();
  if (!token) return null;
  try { return await fetchFace(empId, token); }
  catch (e) {
    if (e.code === 'NOT_REGISTERED') {
      if (confirm('এই Emp_ID নতুন। এখন রেজিস্ট্রেশন করবেন?')) {
        sessionStorage.setItem('reg_token', token); location.href = 'register.html?emp=' + encodeURIComponent(empId);
      }
      return null;
    }
    throw e;
  }
}

/* ---------- মুখ + লাইভনেস ---------- */
function shuffle(a) { return a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(v => v[1]); }

async function flashTest(video) {
  const ov = $('#flash'), cv = document.createElement('canvas'); cv.width = 64; cv.height = 48;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const sample = box => {
    const w = box.width * 0.6, h = box.height * 0.6, x = Math.max(0, box.x + box.width * 0.2), y = Math.max(0, box.y + box.height * 0.2);
    g.drawImage(video, x, y, Math.min(w, video.videoWidth - x), Math.min(h, video.videoHeight - y), 0, 0, 64, 48);
    const d = g.getImageData(0, 0, 64, 48).data; let R = 0, G = 0, B = 0;
    for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; }
    const s = R + G + B || 1; return { r: R / s, g: G / s, b: B / s };
  };
  try {
    ov.style.background = '#fff'; ov.hidden = false; await sleep(350);
    const det = await detectLm(video);
    if (!det) return { score: 0 };
    const box = det.detection.box, base = sample(box);
    let pass = 0;
    for (const [k, col] of shuffle([['r', 'rgb(255,0,0)'], ['g', 'rgb(0,255,0)'], ['b', 'rgb(0,0,255)']])) {
      ov.style.background = col; await sleep(300);
      if (sample(box)[k] - base[k] > 0.015) pass++;
    }
    return { score: pass / 3 };
  } finally { ov.hidden = true; }
}

async function challenge(video) {
  const type = ['BLINK', 'LEFT', 'RIGHT'][Math.floor(Math.random() * 3)];
  setMsg({ BLINK: '👁️ একবার পলক ফেলুন', LEFT: '↩️ মাথা বাঁদিকে ঘোরান', RIGHT: '↪️ মাথা ডানদিকে ঘোরান' }[type]);
  let yaw0 = null, closed = false; const t0 = performance.now();
  while (performance.now() - t0 < 7000) {
    cancelCheck();
    const d = await detectLm(video);
    if (d) {
      const m = faceMetrics(d.landmarks);
      if (yaw0 === null) yaw0 = m.yaw;
      if (type === 'BLINK') { if (m.ear < 0.2) closed = true; else if (closed && m.ear > 0.25) return true; }
      else {
        const dy = m.yaw - yaw0;           // ক্যামেরার কাঁচা ফ্রেমে ডানে ঘুরলে yaw কমে
        if (type === 'RIGHT' && dy <= -0.10) return true;
        if (type === 'LEFT' && dy >= 0.10) return true;
      }
    }
    await sleep(60);
  }
  return false;
}

async function faceAndLiveness(video, rec, cfg) {
  const mode = String(cfg.LIVENESS_MODE).toUpperCase();
  setMsg('মুখ ক্যামেরার সামনে আনুন'); setBar(0.1);
  let ok = 0; const t0 = performance.now();
  while (performance.now() - t0 < 20000 && ok < 4) {
    cancelCheck();
    const d = await detectLm(video);
    ok = d && d.detection.box.width > video.videoWidth * 0.3 ? ok + 1 : 0;
    await sleep(70);
  }
  if (ok < 4) { const e = new Error('মুখ শনাক্ত হয়নি'); e.code = 'NOFACE'; throw e; }

  const first = await detectFull(video);
  if (!first) { const e = new Error('মুখ শনাক্ত হয়নি'); e.code = 'NOFACE'; throw e; }
  setBar(0.3);
  const thr = Number(cfg.FACE_THRESHOLD);
  const d1 = minDist(first.descriptor, rec.desc);
  if (d1 > thr) { const e = new Error('মুখ মেলেনি'); e.code = 'FACE_MISMATCH'; e.photo = snapshot(video); throw e; }

  const live = { passed: true, score: 1, method: 'none', mode };
  if (mode !== 'OFF') {
    setMsg('স্থির থাকুন…'); const f = await flashTest(video); setBar(0.55);
    live.method = 'flash'; live.score = Math.round(f.score * 100) / 100;
    const needChallenge = mode === 'ALWAYS_CHALLENGE' || f.score < 0.6;
    if (needChallenge) {
      const c = await challenge(video);
      live.method = 'flash+challenge'; live.passed = c; live.score = c ? Math.max(live.score, 0.6) : live.score;
    }
  }
  setBar(0.8); setMsg('যাচাই হচ্ছে…');
  const last = await detectFull(video);
  if (!last) { const e = new Error('মুখ শনাক্ত হয়নি'); e.code = 'NOFACE'; throw e; }
  const d2 = minDist(last.descriptor, rec.desc), cons = euclid(first.descriptor, last.descriptor);
  if (d2 > thr || cons > 0.55) { const e = new Error('মুখ মেলেনি'); e.code = 'FACE_MISMATCH'; e.photo = snapshot(video); throw e; }
  return { desc: Array.from(last.descriptor), faceScore: Math.round(d2 * 1000) / 1000, live, photo: snapshot(video), doneAt: performance.now() };
}

/* ---------- QR স্ক্যান ---------- */
async function scanQr() {
  show('screen-qr');
  const video = $('#qrcam'); let stream = null;
  try {
    stream = await startCamera(video, 'environment', { width: 640, height: 480 });
    let det = null;
    if ('BarcodeDetector' in window) { try { det = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { } }
    if (!det) await loadScript(JSQR_CDN);
    const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
    const t0 = performance.now();
    while (performance.now() - t0 < 60000) {
      cancelCheck();
      let raw = null;
      if (det) { const c = await det.detect(video); if (c.length) raw = c[0].rawValue; }
      else if (video.videoWidth) {
        cv.width = video.videoWidth; cv.height = video.videoHeight; g.drawImage(video, 0, 0);
        const r = jsQR(g.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height); if (r) raw = r.data;
      }
      if (raw && raw.startsWith('ATT|')) return raw;
      await sleep(120);
    }
    const e = new Error('QR স্ক্যান হয়নি'); e.code = 'QRTIMEOUT'; throw e;
  } finally { stopCamera(stream, video); }
}

function getGeo() {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => res(null), { enableHighAccuracy: true, timeout: 9000, maximumAge: 20000 });
  });
}

/* ---------- মূল ফ্লো ---------- */
async function start() {
  const empId = $('#empId').value.trim();
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(empId)) return toast('সঠিক Emp_ID দিন', 'err');
  localStorage.setItem('last_emp', empId);
  cancelled = false; $('#btnStart').disabled = true;
  let rec;
  try {
    rec = await getRecord(empId);
    if (!rec) rec = await enrollFlow(empId);
    if (!rec) return;
  } catch (e) { toast(ERR_TEXT[e.code] || e.message, 'err'); return; } finally { $('#btnStart').disabled = false; }

  const cfg = getCfg(), video = $('#cam');
  show('screen-cam'); setMsg('প্রস্তুত হচ্ছে… (প্রথমবার একটু সময় লাগতে পারে)'); setBar(0.02);
  const geoP = cfg.GEOFENCE === 'ON' ? getGeo() : Promise.resolve(null);
  let res = null, faceFail = null;
  try {
    await loadFace();
    activeStream = await startCamera(video, 'user');
    for (let attempt = 1; attempt <= 3 && !res; attempt++) {
      try { res = await faceAndLiveness(video, rec, cfg); }
      catch (e) {
        if (e.code === 'CANCEL') throw e;
        if (attempt === 3) { faceFail = e; break; }
        setMsg((e.message || 'আবার চেষ্টা') + ' — আবার চেষ্টা করুন (' + attempt + '/3)'); await sleep(1200);
      }
    }
  } catch (e) {
    stopCamera(activeStream, video); activeStream = null;
    if (e.code !== 'CANCEL') toast(e.message, 'err');
    show('screen-id'); return;
  }
  stopCamera(activeStream, video); activeStream = null;      // মেমরি/ব্যাটারি বাঁচাতে ক্যামেরা বন্ধ

  if (!res) {                                                 // ৩ বার ব্যর্থ → ম্যানেজার অনুমোদনের ফলব্যাক
    if (!confirm('মুখ মেলানো যায়নি (আলো কম/মাস্ক/চশমা হতে পারে)। ম্যানেজারের অনুমোদনের জন্য পাঠাতে চান?')) return show('screen-id');
    res = { faceFail: true, live: { passed: false, mode: String(cfg.LIVENESS_MODE), method: 'none', score: 0 }, photo: (faceFail && faceFail.photo) || null, doneAt: performance.now() };
  }

  let qr;
  try { qr = await scanQr(); }
  catch (e) { if (e.code !== 'CANCEL') toast(e.message, 'err'); return show('screen-id'); }

  const geo = await geoP;
  const sendPhoto = res.faceFail || !res.live.passed || Math.random() * 100 < Number(cfg.AUDIT_PHOTO_PERCENT);
  const payload = {
    empId, deviceId: deviceId(), qr, desc: res.desc, faceFail: !!res.faceFail, faceScore: res.faceScore, live: res.live,
    gapSec: Math.round((performance.now() - res.doneAt) / 1000), geo, photo: sendPhoto ? res.photo : null
  };
  await submit(payload);
}

async function submit(payload) {
  show('screen-cam'); setMsg('পাঠানো হচ্ছে…'); setBar(0.95);
  try {
    const r = await api('mark', payload);
    if (r.result === 'NEEDS_REASON') return askReason(r, payload);
    showDone(r);
  } catch (e) {
    if (e.code === 'NETWORK') return queueOffline(payload);
    toast(ERR_TEXT[e.code] || e.message, 'err'); show('screen-id');
  }
}

function showDone(r) {
  show('screen-done');
  const approved = r.result === 'APPROVED';
  $('#doneIcon').textContent = approved ? '✅' : '🕒';
  $('#doneTitle').textContent = (r.type === 'IN' ? 'IN' : 'OUT') + (approved ? ' সফল' : ' — অনুমোদনের অপেক্ষায়');
  $('#doneSub').textContent = (r.shift && r.shift !== '-' ? r.shift + ' • ' : '') + (r.time ? r.time.substr(0, 5) + ' • ' : '') + r.status;
}

const FLAG_TEXT = {
  LIVENESS_LOW: 'লাইভনেস যাচাই পাস হয়নি।', FACE_FAIL: 'মুখ মেলেনি।', NO_GEO: 'লোকেশন পাওয়া যায়নি।', GEO_OUT: 'আপনি অফিস এলাকার বাইরে।'
};
function askReason(r, payload) {
  show('screen-reason');
  const flagTxt = (r.flags || []).map(f => FLAG_TEXT[f]).filter(Boolean).join(' ');
  $('#reasonWarn').textContent = (r.status === 'On-Time' ? '' : 'এটি আপনার নির্ধারিত শিফট/সময় নয় (' + r.status + '). ') + flagTxt + ' ম্যানেজারের অনুমোদনের জন্য পাঠাতে চান?';
  $('#reason').value = '';
  $('#btnReason').onclick = async () => {
    const reason = $('#reason').value.trim();
    if (reason.length < 3) return toast('কারণ লিখুন', 'err');
    $('#btnReason').disabled = true;
    try { const x = await api('submitReason', { ticket: r.ticket, deviceId: deviceId(), reason }); showDone({ ...x, result: 'PENDING' }); }
    catch (e) { toast(e.message, 'err'); } finally { $('#btnReason').disabled = false; }
  };
  $('#btnReasonCancel').onclick = () => show('screen-id');
}

/* ---------- অফলাইন কিউ ---------- */
async function queueOffline(payload) {
  const q = (await kv.get('queue')) || [];
  q.push({ ...payload, offline: true, clientTs: Date.now(), qid: uuid() });
  await kv.set('queue', q);
  show('screen-done'); $('#doneIcon').textContent = '📥'; $('#doneTitle').textContent = 'অফলাইনে সেভ হয়েছে';
  $('#doneSub').textContent = 'ইন্টারনেট এলে নিজে থেকে জমা হবে (ম্যানেজারের অনুমোদন লাগবে)';
  updateQueueBanner();
}
async function flushQueue() {
  let q = (await kv.get('queue')) || [];
  if (!q.length || !navigator.onLine) return;
  const keep = [];
  for (const item of q) {
    try { await api('mark', item); toast('অফলাইন হাজিরা জমা হয়েছে', 'good'); }
    catch (e) {
      if (e.code === 'NETWORK') { keep.push(item); continue; }
      toast('একটি অফলাইন হাজিরা গৃহীত হয়নি: ' + e.message, 'err');
    }
  }
  await kv.set('queue', keep); updateQueueBanner();
}
async function updateQueueBanner() {
  const q = (await kv.get('queue')) || [], b = $('#queueBanner');
  b.hidden = !q.length; b.textContent = q.length ? '📥 ' + q.length + 'টি হাজিরা জমার অপেক্ষায় (ইন্টারনেট এলে যাবে)' : '';
}

/* ---------- আমার হাজিরা ---------- */
async function history() {
  const empId = $('#empId').value.trim();
  if (!empId) return toast('আগে Emp_ID দিন', 'err');
  show('screen-hist'); $('#histBody').textContent = 'লোড হচ্ছে…';
  try {
    const r = await api('myHistory', { empId, deviceId: deviceId() });
    $('#histBody').innerHTML = r.rows.length ? '<table><tr><th>তারিখ</th><th>সময়</th><th>ধরন</th><th>অবস্থা</th></tr>' + r.rows.map(x =>
      `<tr><td>${esc(x.date)}</td><td>${esc(x.time)}</td><td>${esc(x.type)}</td><td>${esc(x.status)} <span class="badge ${x.approval === 'Approved' ? 'ok' : x.approval === 'Pending' ? 'warn' : 'bad'}">${esc(x.approval)}</span></td></tr>`).join('') + '</table>' : 'কোনো হাজিরা নেই';
  } catch (e) { $('#histBody').textContent = ERR_TEXT[e.code] || e.message; }
}

/* ---------- শুরু ---------- */
$('#btnStart').onclick = start;
$('#btnHist').onclick = history;
$('#btnHistBack').onclick = () => show('screen-id');
$('#btnDone').onclick = () => show('screen-id');
$('#btnCancel').onclick = () => { cancelled = true; };
$('#btnQrCancel').onclick = () => { cancelled = true; };
$('#empId').value = localStorage.getItem('last_emp') || '';
window.addEventListener('online', flushQueue);
(async function boot() {
  const at = Number(localStorage.getItem('cfg_at') || 0);
  if (Date.now() - at > 864e5) api('init').catch(() => { });
  updateQueueBanner(); flushQueue();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
})();
