// جانتم · Jantem — phone-first editor front end.
// Auth: OAuth implicit redirect (no popups). Upload: Drive resumable upload.
const CLIENT_ID = '928720161032-suebu2r353m8ickd35l5pgokij4icoue.apps.googleusercontent.com';
const REDIRECT = 'https://baselcafka.github.io/jantem/oauth.html';
const SCOPE = 'https://www.googleapis.com/auth/drive';
const INBOX = '1SibrTfuP4EFpgAWsQuH15kocxBBTGQLU';
const OUTBOX = '1Uy7ZEjI6115Q_Vfh8DoRGal4mcdJ29Vn';
const STATUS_NAME = 'jantem-status.json';
const STATUS_FALLBACK = 'https://raw.githubusercontent.com/baselcafka/jantem/status/status.json';
const TOKEN_KEY = 'jantem_token';

const STEPS = [
  ['download', 'تنزيل الفيديو · Download'],
  ['audio', 'تنقية الصوت · Audio'],
  ['transcript', 'فهم الكلام · Transcribe'],
  ['cuts', 'القص · Cut'],
  ['render', 'المونتاج والترجمة · Render'],
  ['upload', 'رفع الناتج · Upload'],
  ['done', 'خلص · Done'],
];

const $ = (id) => document.getElementById(id);
const state = {
  palette: 'brand', style: 'clean', format: 'original', transition: 'hard',
  cut: 'normal', quality: 'normal', audio: 'normal', speed: 1,
  busy: false, token: null, job: null,
};

/* ---------------- auth ---------------- */
function loadToken() {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw);
    if (j && j.token && j.exp > Date.now() + 60000) return j.token;
  } catch (e) { /* ignore */ }
  return null;
}
function saveToken(token, expiresIn) {
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify({
    token, exp: Date.now() + (Number(expiresIn) || 3600) * 1000,
  }));
}
function clearToken() {
  state.token = null;
  try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
  paintAuth();
}
function connectUrl() {
  const p = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'token',
    scope: SCOPE, include_granted_scopes: 'true',
    state: Math.random().toString(36).slice(2),
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + p.toString();
}
function paintAuth() {
  const on = !!state.token;
  $('add-ar').textContent = on ? 'اختار فيديو من موبايلك' : 'اربط درايف الأول';
  $('add-en').textContent = on ? 'Choose a video' : 'Connect Google Drive';
  $('auth-hint').textContent = on
    ? 'متوصل بدرايف ✓ الفيديو بيروح فولدر «جانتم - داخل» والناتج بيرجع في «جانتم - خارج».'
    : 'مرة واحدة بس: توصل درايف بتاعك، وبعدها الرفع بيشتغل بضغطة.';
  const f = $('file');
  f.disabled = !on;
  f.style.pointerEvents = on ? 'auto' : 'none';
}

/* ---------------- options ---------------- */
function options() {
  return {
    cut: $('o-cut').checked,
    fillers: $('o-fillers').checked,
    clean: $('o-clean').checked,
    captions: $('o-captions').checked,
    palette: state.palette,
    style: state.style,
    format: state.format,
    transition: state.transition,
    cut_strength: state.cut,
    audio_strength: state.audio,
    quality: state.quality,
    speed: state.speed,
    grade: Number($('o-grade').value) / 55,
    thumb_text: $('o-thumb').value.trim(),
  };
}

/* ---------------- ui helpers ---------------- */
function pill(s) {
  const map = {
    idle: ['idle', 'مستني فيديو · Idle'],
    processing: ['run', 'شغال · Working'],
    done: ['done', 'خلص · Done'],
    error: ['error', 'فيه مشكلة · Error'],
  };
  const [cls, label] = map[s] || map.idle;
  const p = $('state');
  p.className = 'pill ' + cls;
  p.textContent = label;
}
function ago(ts) {
  if (!ts) return '';
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (s < 90) return 'دلوقتي · now';
  if (s < 3600) return `من ${Math.round(s / 60)} دقيقة`;
  if (s < 86400) return `من ${Math.round(s / 3600)} ساعة`;
  return `من ${Math.round(s / 86400)} يوم`;
}
function mmss(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
function renderSteps(job) {
  const idx = STEPS.findIndex(([k]) => k === (job.stage || ''));
  $('steps').innerHTML = STEPS.map(([k, label], i) => {
    let cls = '';
    if (job.state === 'done') cls = 'done';
    else if (idx >= 0 && i < idx) cls = 'done';
    else if (idx >= 0 && i === idx) cls = 'on';
    return `<li class="${cls}"><span class="dot"></span>${label}</li>`;
  }).join('');
  const pct = job.state === 'done' ? 100 : idx >= 0 ? Math.round((idx / (STEPS.length - 1)) * 100) : 0;
  $('bar-fill').style.width = pct + '%';
}
function thumbUrl(files) {
  const t = (files || []).find((f) => f.kind === 'thumb');
  const v = (files || []).find((f) => f.kind === 'video');
  const id = (t || v || {}).id;
  return id ? `https://drive.google.com/thumbnail?id=${id}&sz=w400` : '';
}
function resultHtml(entry) {
  const v = (entry.files || []).find((f) => f.kind === 'video');
  const t = (entry.files || []).find((f) => f.kind === 'thumb');
  const img = thumbUrl(entry.files);
  const stats = [];
  const c = entry.cuts || {};
  if (c.removed_seconds) stats.push(`<span class="stat">اتشال <b>${Math.round(c.removed_seconds)}</b> ث</span>`);
  if (entry.captions) stats.push(`<span class="stat">ترجمة <b>${entry.captions}</b></span>`);
  if (entry.elapsed) stats.push(`<span class="stat">معالجة <b>${Math.round(entry.elapsed)}</b> ث</span>`);
  if (entry.frame) stats.push(`<span class="stat"><b>${entry.frame.width}×${entry.frame.height}</b></span>`);
  const links = [];
  if (v) links.push(`<a href="https://drive.google.com/file/d/${v.id}/view" target="_blank" rel="noopener">افتح الفيديو · Open video</a>`);
  if (t) links.push(`<a href="https://drive.google.com/file/d/${t.id}/view" target="_blank" rel="noopener">الثمبنيل · Thumbnail</a>`);
  return `
    <div class="rescard">
      ${img ? `<img src="${img}" alt="" loading="lazy">` : ''}
      <div class="meta">
        <b>جاهز · Ready</b>
        <span class="muted">${ago(entry.finished)}</span>
        <span>${links.join(' · ')}</span>
      </div>
    </div>
    ${stats.length ? `<div class="stats">${stats.join('')}</div>` : ''}`;
}
function renderResult(job) {
  const box = $('result');
  const entry = job.last || (job.state === 'done' && job.files ? job : null);
  if (!entry || !(entry.files || []).length) {
    box.className = 'result empty';
    box.textContent = 'لسه مفيش فيديو خلص · Nothing yet.';
  } else {
    box.className = 'result';
    box.innerHTML = resultHtml(entry);
  }
  const past = (job.history || []).filter((h) => h && h.finished &&
    !(entry && h.finished === entry.finished));
  const card = $('history-card');
  if (past.length) {
    card.hidden = false;
    $('history').innerHTML = past.slice(0, 6).map((h) => {
      const link = (h.files || []).find((f) => f.kind === 'video');
      const name = (h.name || '').replace(/\.(mp4|mov|mkv|webm|m4v)$/i, '');
      return `<div class="hitem">${link
        ? `<a href="https://drive.google.com/file/d/${link.id}/view" target="_blank" rel="noopener">${name}</a>`
        : name}<span class="note">${ago(h.finished)}</span></div>`;
    }).join('');
  } else {
    card.hidden = true;
  }
}
function renderJob(job) {
  state.job = job;
  pill(job.state);
  $('job-name').textContent = job.name || '';
  renderSteps(job);
  let note = '';
  if (job.state === 'error') note = job.message || 'حصل خطأ أثناء المعالجة · Processing failed.';
  else if (job.warning === 'no_transcript') note = 'خلص من غير ترجمة: التفريغ فشل على الفيديو ده · Finished without subtitles.';
  else if (job.state === 'processing') note = 'الشغل بيكمل لوحده حتى لو قفلت الصفحة · Safe to close this page.';
  $('job-note').textContent = note;
  renderResult(job);
  tick();
}
function tick() {
  const job = state.job;
  if (!job || !job.started) { $('elapsed').textContent = ''; return; }
  if (job.state !== 'processing') { $('elapsed').textContent = ''; return; }
  const secs = Math.max(0, Math.floor(Date.now() / 1000 - job.started));
  $('elapsed').textContent = mmss(secs);
}

/* ---------------- status ---------------- */
async function driveStatus(token) {
  const q = encodeURIComponent(`name = '${STATUS_NAME}' and '${OUTBOX}' in parents and trashed = false`);
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`,
    { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 401) throw new Error('token');
  if (!r.ok) return null;
  const f = ((await r.json()).files || [])[0];
  if (!f) return null;
  const c = await fetch(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`,
    { headers: { Authorization: 'Bearer ' + token } });
  if (!c.ok) return null;
  return c.json();
}
async function refresh() {
  let job = null;
  if (state.token) {
    try {
      job = await driveStatus(state.token);
    } catch (e) {
      if (e && e.message === 'token') clearToken();
    }
  }
  if (!job) {
    try {
      const r = await fetch(STATUS_FALLBACK + '?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) job = await r.json();
    } catch (e) { /* offline */ }
  }
  if (job) renderJob(job);
}

/* ---------------- upload ---------------- */
async function uploadFile(file, token, opts) {
  // Drive caps appProperties at 124 bytes (key + value), so the options ride in
  // the file description instead; appProperties only carries the short state.
  const meta = {
    name: file.name, parents: [INBOX],
    description: 'jantem:' + JSON.stringify(opts),
    appProperties: { jantem_state: 'new' },
  };
  const init = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(meta),
  });
  if (init.status === 401) throw new Error('token');
  if (!init.ok) throw new Error('init ' + init.status);
  const location = init.headers.get('Location');
  const chunk = 8 * 1024 * 1024;
  let sent = 0;
  while (sent < file.size) {
    const end = Math.min(sent + chunk, file.size);
    const res = await fetch(location, {
      method: 'PUT',
      headers: { 'Content-Range': `bytes ${sent}-${end - 1}/${file.size}` },
      body: file.slice(sent, end),
    });
    if (res.status === 401) throw new Error('token');
    if (!res.ok && res.status !== 308) throw new Error('chunk ' + res.status);
    sent = end;
    $('up-fill').style.width = Math.round((sent / file.size) * 100) + '%';
  }
  return true;
}

async function onPick(ev) {
  const file = ev.target.files && ev.target.files[0];
  if (!file || state.busy) return;
  if (!state.token) { paintAuth(); return; }
  state.busy = true;
  $('add').disabled = true;
  $('up-progress').classList.remove('hidden');
  $('up-fill').style.width = '0%';
  $('up-note').textContent = 'بيرفع · Uploading…';
  try {
    await uploadFile(file, state.token, options());
    $('up-note').textContent = 'اترفع ✓ المعالجة بتبدأ في خلال دقايق · Uploaded, processing starts shortly.';
    setTimeout(refresh, 2500);
  } catch (e) {
    if (e && e.message === 'token') {
      clearToken();
      $('up-note').textContent = 'الجلسة خلصت، اربط درايف تاني · Session expired, reconnect.';
    } else {
      $('up-note').textContent = 'الرفع مكملش · Upload failed. جرب تاني، أو ارفع الفيديو من تطبيق درايف في فولدر «جانتم - داخل».';
    }
  } finally {
    state.busy = false;
    $('add').disabled = false;
    ev.target.value = '';
  }
}

/* ---------------- wiring ---------------- */
function seg(id, attr, key, cast) {
  const box = $(id);
  if (!box) return;
  box.addEventListener('click', (e) => {
    const b = e.target.closest(`[data-${attr}]`);
    if (!b) return;
    state[key] = cast ? cast(b.dataset[attr]) : b.dataset[attr];
    box.querySelectorAll(`[data-${attr}]`).forEach((x) => x.classList.toggle('on', x === b));
  });
  const first = box.querySelector(`[data-${attr}]`);
  if (first) first.classList.add('on');
}

function wire() {
  $('add').addEventListener('click', () => {
    if (!state.token) { location.href = connectUrl(); }
  });
  $('file').onchange = onPick;
  $('refresh').onclick = refresh;
  $('opts-toggle').onclick = () => {
    const o = $('opts');
    o.classList.toggle('hidden');
    $('opts-arrow').textContent = o.classList.contains('hidden') ? '▾' : '▴';
  };
  seg('palette-chips', 'palette', 'palette');
  seg('style-chips', 'style', 'style');
  seg('format-chips', 'format', 'format');
  seg('trans-chips', 'trans', 'transition');
  seg('cut-chips', 'cut', 'cut');
  seg('quality-chips', 'quality', 'quality');
  seg('audio-chips', 'audio', 'audio');
  $('o-grade').oninput = () => {
    const v = Number($('o-grade').value);
    $('grade-val').textContent = v < 20 ? 'من غير تعديل · Off'
      : v < 45 ? 'خفيف · Light' : v < 75 ? 'متوسط · Balanced' : 'قوي · Strong';
  };
  $('o-grade').oninput();
  $('o-speed').oninput = () => {
    state.speed = Number($('o-speed').value) / 100;
    $('speed-val').textContent = state.speed === 1 ? 'عادي · 1.0×' : `${state.speed}×`;
  };
  $('o-speed').oninput();
}

state.token = loadToken();
wire();
paintAuth();
refresh();
setInterval(refresh, 12000);
setInterval(tick, 1000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); deferred = e; $('install').hidden = false;
});
$('install').onclick = async () => {
  if (!deferred) return;
  deferred.prompt();
  await deferred.userChoice;
  deferred = null;
  $('install').hidden = true;
};
