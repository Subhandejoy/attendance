/* ===== ম্যানেজার / অ্যাডমিন ড্যাশবোর্ড (Module D) ===== */
let S = null;   // { token, role, user, perms }
const TABS = [
  { id: 'pending', label: 'Pending', need: ['APPROVE'] },
  { id: 'today', label: 'আজকের হাজিরা', need: ['ATT_ALL'] },
  { id: 'employees', label: 'কর্মী', need: ['ATT_ALL'] },
  { id: 'roster', label: 'Roster', need: ['ROSTER'] },
  { id: 'export', label: 'রিপোর্ট', need: ['EXPORT'] },
  { id: 'config', label: 'Config', need: ['CONFIG'] },
  { id: 'admins', label: 'অ্যাডমিন', need: ['ADMINS'] }
];
const has = a => S.perms[a] && S.perms[a] !== 'None';
const call = (a, p = {}) => api(a, { token: S.token, ...p });
const badge = s => `<span class="badge ${s === 'On-Time' || s === 'Approved' ? 'ok' : s === 'Pending' || s === 'Late' ? 'warn' : 'bad'}">${esc(s)}</span>`;

function fail(e) {
  if (e.code === 'AUTH') { toast('সেশন শেষ — আবার লগইন করুন', 'err'); logout(); } else toast(e.message, 'err');
}
function logout() { S = null; sessionStorage.removeItem('adm'); $('#s-app').hidden = true; $('#s-login').hidden = false; }

function enter() {
  try { sessionStorage.setItem('adm', JSON.stringify(S)); } catch (e) { }   // রিফ্রেশে সেশন ধরে রাখতে
  $('#s-login').hidden = true; $('#s-app').hidden = false;
  $('#who').textContent = S.user + ' • ' + S.role;
  const tabs = TABS.filter(t => t.need.every(has));
  $('#tabs').innerHTML = tabs.map(t => `<button data-t="${t.id}">${t.label}</button>`).join('');
  $$('#tabs button').forEach(b => b.onclick = () => open(b.dataset.t));
  if (tabs.length) open(tabs[0].id); else $('#panel').innerHTML = '<div class="card">কোনো অ্যাক্সেস নেই</div>';
}
function open(id) {
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === id));
  ({ pending, today, employees, roster, export: exportTab, config, admins })[id]();
}

/* ---------- Pending ---------- */
async function pending() {
  const P = $('#panel'); P.innerHTML = '<div class="card mut">লোড হচ্ছে…</div>';
  try {
    const r = await call('pending');
    if (!r.rows.length) { P.innerHTML = '<div class="card">কোনো Pending নেই 🎉</div>'; return; }
    P.innerHTML = r.rows.map((x, i) => `<div class="pend" data-i="${i}">
      <b>${esc(x.name)}</b> <span class="mut">(${esc(x.emp)})</span> ${badge(x.status)} <span class="badge">${esc(x.type)}</span><br>
      <span class="mut">${esc(x.date)} ${esc(x.time)} • শিফট: ${esc(x.shift)}</span><br>
      কারণ: ${esc(x.reason) || '—'}<br>
      ${x.flags ? `<span class="mut">ফ্ল্যাগ: ${esc(x.flags)}</span><br>` : ''}
      ${x.photo ? `<a href="${esc(x.photo)}" target="_blank" rel="noopener">📷 ছবি (Drive)</a><br>` : ''}
      <input placeholder="নোট (ঐচ্ছিক)" class="note">
      <div class="row"><button class="ok" data-v="approve">Approve</button><button class="bad" data-v="reject">Reject</button></div></div>`).join('');
    $$('.pend').forEach(el => $$('button', el).forEach(b => b.onclick = async () => {
      const x = r.rows[el.dataset.i]; b.disabled = true;
      try { await call('decide', { sheet: x.sheet, row: x.row, key: x.key, verdict: b.dataset.v, note: $('.note', el).value }); el.remove(); toast('সম্পন্ন', 'good'); }
      catch (e) { b.disabled = false; fail(e); }
    }));
  } catch (e) { fail(e); }
}

/* ---------- আজকের হাজিরা ---------- */
async function today() {
  const P = $('#panel'); P.innerHTML = '<div class="card mut">লোড হচ্ছে…</div>';
  try {
    const r = await call('today');
    P.innerHTML = `<div class="card"><h2>${esc(r.date)} — ${r.rows.length}টি এন্ট্রি</h2><div style="overflow:auto"><table><tr><th>সময়</th><th>নাম</th><th>শিফট</th><th>ধরন</th><th>অবস্থা</th><th>অনুমোদন</th><th>ফ্ল্যাগ</th></tr>` +
      r.rows.map(x => `<tr><td>${esc(x.time.substr(0, 5))}</td><td>${esc(x.name)} <span class="mut">${esc(x.emp)}</span></td><td>${esc(x.shift)}</td><td>${esc(x.type)}</td><td>${badge(x.status)}</td><td>${badge(x.approval)}</td><td class="mut">${esc(x.flags)}</td></tr>`).join('') + '</table></div></div>';
  } catch (e) { fail(e); }
}

/* ---------- কর্মী ---------- */
async function employees() {
  const P = $('#panel'); P.innerHTML = '<div class="card mut">লোড হচ্ছে…</div>';
  try {
    const r = await call('employees');
    P.innerHTML = `<div class="card"><div class="row"><h2 style="flex:2">কর্মী (${r.rows.length})</h2>${has('REGISTER') ? '<a href="register.html" style="flex:1"><button class="full" style="margin:0">+ নতুন কর্মী</button></a>' : ''}</div><div style="overflow:auto"><table><tr><th>ID</th><th>নাম</th><th>টিম</th><th>অবস্থা</th><th></th></tr>` +
      r.rows.map(x => `<tr><td>${esc(x.id)}</td><td>${esc(x.name)}</td><td>${esc(x.team)}</td><td>${badge(x.status === 'Active' ? 'Approved' : 'Rejected')}</td><td>
      ${has('REGISTER') ? `<button class="sec" data-a="dev" data-id="${esc(x.id)}">ডিভাইস</button> <button class="sec" data-a="st" data-id="${esc(x.id)}" data-s="${x.status === 'Active' ? 'Inactive' : 'Active'}">${x.status === 'Active' ? 'নিষ্ক্রিয়' : 'সক্রিয়'}</button>` : ''}
      ${has('DOCS') ? `<button class="sec" data-a="doc" data-id="${esc(x.id)}">ডকুমেন্ট</button>` : ''}</td></tr>`).join('') + '</table></div></div>';
    $$('#panel button[data-a]').forEach(b => b.onclick = () => ({ dev: devices, st: setStatus, doc: docsView })[b.dataset.a](b.dataset.id, b.dataset.s));
  } catch (e) { fail(e); }
}
function viewer(html) { $('#viewerBody').innerHTML = html; $('#viewer').hidden = false; }
$('#viewerClose').onclick = () => ($('#viewer').hidden = true);

async function devices(id) {
  try {
    const r = await call('empDevices', { empId: id });
    viewer(`<h2>${esc(id)} — ডিভাইস</h2>` + (r.rows.length ? '<table><tr><th>ডিভাইস</th><th>অনুমোদন</th><th>অবস্থা</th><th></th></tr>' + r.rows.map(d =>
      `<tr><td class="mut">${esc(d.dev.substr(0, 8))}…</td><td>${esc(d.by)}<br><span class="mut">${esc(d.at)}</span></td><td>${esc(d.status)}</td><td>${d.status === 'Active' ? `<button class="bad" data-dev="${esc(d.dev)}">বাতিল</button>` : ''}</td></tr>`).join('') + '</table>' : '<p>কোনো ডিভাইস নেই</p>'));
    $$('#viewerBody button[data-dev]').forEach(b => b.onclick = async () => {
      if (!confirm('এই ডিভাইস বাতিল করবেন?')) return;
      try { await call('revokeDevice', { empId: id, deviceId: b.dataset.dev }); toast('বাতিল হয়েছে', 'good'); devices(id); } catch (e) { fail(e); }
    });
  } catch (e) { fail(e); }
}
async function setStatus(id, st) {
  if (!confirm(id + ' কে ' + st + ' করবেন?')) return;
  try { await call('setEmpStatus', { empId: id, status: st }); toast('হয়েছে', 'good'); employees(); } catch (e) { fail(e); }
}
async function docsView(id) {
  try {
    const r = await call('docsList', { empId: id });
    viewer(`<h2>${esc(id)} — ডকুমেন্ট</h2>` + r.rows.map(f => `<button class="sec" style="margin:4px" data-f="${esc(f.id)}">${esc(f.name)}</button>`).join('') + '<div id="docImg" style="margin-top:10px"></div>');
    $$('#viewerBody button[data-f]').forEach(b => b.onclick = async () => {
      $('#docImg').textContent = 'লোড হচ্ছে…';
      try { const x = await call('docFile', { empId: id, fileId: b.dataset.f }); $('#docImg').innerHTML = x.dataUrl.startsWith('data:application/pdf') ? `<a href="${x.dataUrl}" download="doc.pdf">PDF ডাউনলোড</a>` : `<img src="${x.dataUrl}" style="max-width:100%;border-radius:8px">`; }
      catch (e) { $('#docImg').textContent = ''; fail(e); }
    });
  } catch (e) { fail(e); }
}

/* ---------- Roster ---------- */
function roster() {
  $('#panel').innerHTML = `<div class="card"><h2>Roster আপলোড</h2>
    <p class="mut">প্রতি লাইনে: <code>Date, Emp_ID, Shift_Name, Start_Time, End_Time, Type</code><br>
    উদাহরণ: <code>2026-12-01, EMP101, Morning, 09:00, 17:00, WORK</code><br>
    Type: WORK / WEEKOFF / HOLIDAY / LEAVE (ছুটিতে সময় ফাঁকা রাখুন)। রাতের শিফট: <code>22:00, 06:00</code>। একই তারিখ+Emp_ID আবার দিলে আগেরটি বদলে যাবে।
    Excel/Sheet থেকে কপি-পেস্ট (ট্যাব) করলেও চলবে।</p>
    <textarea id="csv" style="min-height:220px;font-family:monospace" placeholder="Date, Emp_ID, Shift_Name, Start_Time, End_Time, Type"></textarea>
    <button id="btnRoster" class="full">আপলোড</button><div id="rosterOut" class="mut" style="margin-top:8px"></div></div>`;
  $('#btnRoster').onclick = async () => {
    const b = $('#btnRoster'); b.disabled = true;
    try { const r = await call('rosterUpload', { csv: $('#csv').value }); $('#rosterOut').innerHTML = `✓ ${r.added}টি লাইন যোগ হয়েছে` + (r.errors.length ? '<br>⚠️ ' + r.errors.map(esc).join('<br>⚠️ ') : ''); }
    catch (e) { fail(e); } finally { b.disabled = false; }
  };
}

/* ---------- Export ---------- */
function exportTab() {
  const t = new Date().toISOString().slice(0, 10);
  $('#panel').innerHTML = `<div class="card"><h2>রিপোর্ট (CSV)</h2><div class="row"><div><label>থেকে</label><input id="xf" type="date" value="${t.slice(0, 8)}01"></div><div><label>পর্যন্ত</label><input id="xt" type="date" value="${t}"></div></div><button id="btnX" class="full">ডাউনলোড</button><p class="mut">সর্বোচ্চ ৩ মাস।</p></div>`;
  $('#btnX').onclick = async () => {
    try {
      const r = await call('export', { from: $('#xf').value, to: $('#xt').value });
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + r.csv], { type: 'text/csv' })); a.download = `attendance_${$('#xf').value}_${$('#xt').value}.csv`; a.click();
    } catch (e) { fail(e); }
  };
}

/* ---------- Config ---------- */
async function config() {
  const P = $('#panel'); P.innerHTML = '<div class="card mut">লোড হচ্ছে…</div>';
  try {
    const r = await call('configGet');
    P.innerHTML = '<div class="card"><h2>Config</h2>' + r.rows.map(x => `<label>${esc(x.key)} <span class="mut">— ${esc(x.desc)}</span></label><div class="row"><input data-k="${esc(x.key)}" value="${esc(x.value)}"><button class="sec" style="flex:0" data-s="${esc(x.key)}">সেভ</button></div>`).join('') + '</div>';
    $$('#panel button[data-s]').forEach(b => b.onclick = async () => {
      try { await call('configSet', { key: b.dataset.s, value: $(`input[data-k="${b.dataset.s}"]`).value }); toast('সেভ হয়েছে', 'good'); } catch (e) { fail(e); }
    });
  } catch (e) { fail(e); }
}

/* ---------- অ্যাডমিন ---------- */
async function admins() {
  const P = $('#panel'); P.innerHTML = '<div class="card mut">লোড হচ্ছে…</div>';
  try {
    const r = await call('adminList');
    P.innerHTML = `<div class="card"><h2>অ্যাডমিন/ম্যানেজার/TL</h2><table><tr><th>ইউজার</th><th>রোল</th><th>টিম</th><th>সক্রিয়</th></tr>${r.rows.map(x => `<tr><td>${esc(x.username)}</td><td>${esc(x.role)}</td><td>${esc(x.team)}</td><td>${esc(x.active)}</td></tr>`).join('')}</table></div>
    <div class="card"><h2>যোগ / আপডেট</h2>
      <label>ইউজারনেম</label><input id="au"><label>পাসওয়ার্ড (আপডেটে ফাঁকা রাখলে বদলাবে না)</label><input id="ap" type="password">
      <label>রোল</label><select id="ar"><option>Team Leader</option><option>Manager</option><option>Admin</option></select>
      <label>Team_ID (TL-এর জন্য)</label><input id="at"><label>সক্রিয়?</label><select id="aa"><option>YES</option><option>NO</option></select>
      <button id="btnAdm" class="full">সেভ</button></div>`;
    $('#btnAdm').onclick = async () => {
      try { await call('adminUpsert', { username: $('#au').value, password: $('#ap').value, role: $('#ar').value, team: $('#at').value, active: $('#aa').value }); toast('সেভ হয়েছে', 'good'); admins(); } catch (e) { fail(e); }
    };
  } catch (e) { fail(e); }
}

/* ---------- লগইন ---------- */
$('#btnLogin').onclick = async () => {
  const b = $('#btnLogin'); b.disabled = true;
  try {
    const r = await api('login', { username: $('#u').value, password: $('#p').value, purpose: 'admin' });
    S = { token: r.token, role: r.role, user: r.user, perms: r.perms }; $('#p').value = ''; enter();
  } catch (e) { toast(e.message, 'err'); } finally { b.disabled = false; }
};
$('#btnLogout').onclick = logout;

// পেজ রিফ্রেশ করলে আগের সেশন ফিরিয়ে আনা (টোকেনের মেয়াদ শেষ হলে সার্ভার AUTH দিয়ে লগআউট করাবে)
try { const saved = JSON.parse(sessionStorage.getItem('adm') || 'null'); if (saved && saved.token) { S = saved; enter(); } } catch (e) { }
