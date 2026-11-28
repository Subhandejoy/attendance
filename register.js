/* ===== নতুন কর্মী রেজিস্ট্রেশন (Module A) ===== */
let token = sessionStorage.getItem('reg_token') || null;
const descriptors = [];            // ৫টি অ্যাঙ্গেল
const docs = {};                   // নাম → dataURL
let required = [];

const FACE_STEPS = [
  { t: 'সোজা তাকান', ok: () => true },
  { t: 'সামান্য ডানে ঘুরুন', ok: (m, b) => m.yaw - b.yaw <= -0.07 },
  { t: 'সামান্য বামে ঘুরুন', ok: (m, b) => m.yaw - b.yaw >= 0.07 },
  { t: 'সামান্য উপরে তাকান', ok: (m, b) => m.pitch - b.pitch <= -0.05 },
  { t: 'সামান্য নিচে তাকান', ok: (m, b) => m.pitch - b.pitch >= 0.05 }
];

function refresh() {
  const faceOk = descriptors.length === 5;
  const docsOk = required.every(d => docs[d]);
  const name = $('#fName').value.trim().length >= 2, emp = /^[A-Za-z0-9_-]{1,30}$/.test($('#fEmp').value.trim());
  const consent = $('#consent').checked;
  const missing = [];
  if (!emp) missing.push('Emp_ID'); if (!name) missing.push('নাম'); if (!faceOk) missing.push('ফেস'); if (!docsOk) missing.push('ডকুমেন্ট'); if (!consent) missing.push('সম্মতি');
  $('#btnSubmit').disabled = !!missing.length;
  $('#why').textContent = missing.length ? 'বাকি: ' + missing.join(', ') : '';
}

function showForm() {
  $('#s-login').hidden = true; $('#s-form').hidden = false;
  const emp = new URLSearchParams(location.search).get('emp'); if (emp) $('#fEmp').value = emp;
  required = String(getCfg().REQUIRED_DOCS).split(',').map(s => s.trim()).filter(Boolean);
  $('#docs').innerHTML = required.map(d => `<label>${esc(d.replace(/_/g, ' '))} *</label><input type="file" accept="image/*,application/pdf" data-doc="${esc(d)}"><div class="mut" id="dk_${esc(d)}"></div>`).join('');
  $$('#docs input[type=file]').forEach(inp => inp.onchange = async () => {
    const f = inp.files[0], name = inp.dataset.doc; if (!f) return;
    try {
      if (f.type === 'application/pdf') {          // PDF কমপ্রেস করা যায় না, তাই সরাসরি নিই (সীমা ~১.৮MB)
        if (f.size > 1800000) throw new Error('big');
        docs[name] = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
      } else docs[name] = await compressImage(f);
      $('#dk_' + name).textContent = '✓ প্রস্তুত (' + Math.round(docs[name].length * 0.75 / 1024) + ' KB)'; }
    catch (e) { delete docs[name]; $('#dk_' + name).textContent = e.message === 'big' ? 'PDF বড় (১.৮MB-এর বেশি), ছবি দিন বা ছোট করুন' : 'ফাইল পড়া যায়নি, আবার দিন'; }
    refresh();
  });
  ['fEmp', 'fName'].forEach(id => $('#' + id).oninput = refresh); $('#consent').onchange = refresh;
  refresh();
  api('init').then(() => { required = String(getCfg().REQUIRED_DOCS).split(',').map(s => s.trim()).filter(Boolean); }).catch(() => { });
}

async function captureFaces() {
  const btn = $('#btnFace'), video = $('#cam'); btn.disabled = true; descriptors.length = 0;
  $$('#faceSteps i').forEach(i => i.classList.remove('on'));
  let stream = null;
  try {
    $('#faceMsg').textContent = 'প্রস্তুত হচ্ছে…'; await loadFace();
    $('#faceBox').hidden = false; stream = await startCamera(video, 'user');
    let base = null;
    for (let i = 0; i < 5; i++) {
      $('#faceMsg').textContent = (i + 1) + '/৫ — ' + FACE_STEPS[i].t;
      const t0 = performance.now(); let got = false, hold = 0;
      while (performance.now() - t0 < 25000) {
        const d = await detectLm(video);
        if (d && d.detection.box.width > video.videoWidth * 0.3) {
          const m = faceMetrics(d.landmarks);
          if (i === 0) { base = base || m; base = { yaw: (base.yaw + m.yaw) / 2, pitch: (base.pitch + m.pitch) / 2 }; hold++; }
          else if (FACE_STEPS[i].ok(m, base)) hold++; else hold = 0;
          if (hold >= 3) {
            const full = await detectFull(video);
            if (full) { descriptors.push(Array.from(full.descriptor)); got = true; break; }
          }
        } else hold = 0;
        await sleep(80);
      }
      if (!got) throw new Error('ধাপ ' + (i + 1) + ' সম্পন্ন হয়নি, আবার শুরু করুন');
      $$('#faceSteps i')[i].classList.add('on'); await sleep(500);
    }
    $('#faceMsg').textContent = '✓ ৫টি অ্যাঙ্গেল ক্যাপচার সম্পন্ন'; btn.textContent = 'আবার ক্যাপচার করুন';
  } catch (e) { descriptors.length = 0; $('#faceMsg').textContent = e.message; toast(e.message, 'err'); }
  finally { stopCamera(stream, video); $('#faceBox').hidden = true; btn.disabled = false; refresh(); }
}

async function submit() {
  const btn = $('#btnSubmit'); btn.disabled = true; btn.textContent = 'জমা হচ্ছে…';
  try {
    const r = await api('register', {
      token, empId: $('#fEmp').value.trim(), name: $('#fName').value.trim(), phone: $('#fPhone').value.trim(), designation: $('#fDesig').value.trim(),
      teamId: $('#fTeam').value.trim(), managerId: $('#fMgr').value.trim(), consent: $('#consent').checked, deviceId: deviceId(),
      descriptors, docs
    }, { timeout: 90000 });
    // এই ফোনেও ফেস ডেটা ক্যাশ করে রাখি, যাতে পরের বার সরাসরি হাজিরা দেওয়া যায়
    await kv.set('face_' + $('#fEmp').value.trim(), { name: $('#fName').value.trim(), team: $('#fTeam').value.trim(), desc: descriptors.map(a => a.map(x => Math.round(x * 1000) / 1000)), fetchedAt: Date.now() });
    sessionStorage.removeItem('reg_token');
    $('#s-form').hidden = true; $('#s-done').hidden = false;
    $('#doneTxt').textContent = r.bindNote ? 'নোট: ' + r.bindNote : 'কর্মীর ডকুমেন্ট ফোল্ডার তৈরি হয়েছে।';
  } catch (e) {
    toast(e.message, 'err');
    if (e.code === 'AUTH') { token = null; sessionStorage.removeItem('reg_token'); $('#s-form').hidden = true; $('#s-login').hidden = false; }
    btn.textContent = 'রেজিস্ট্রেশন সম্পন্ন করুন'; refresh();
  }
}

$('#btnLogin').onclick = async () => {
  try { const r = await api('login', { username: $('#u').value, password: $('#p').value, purpose: 'enroll' }); token = r.token; showForm(); }
  catch (e) { toast(e.message, 'err'); }
};
$('#btnFace').onclick = captureFaces;
$('#btnSubmit').onclick = submit;
if (token) showForm(); else $('#s-login').hidden = false;
