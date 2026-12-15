// جانتم — the app. Uploads straight to the Drive inbox with the chosen
// options attached to the file, then follows the job in the user's Drive.
const CLIENT_ID = '928720161032-suebu2r353m8ickd35l5pgokij4icoue.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive';
const INBOX = '1SibrTfuP4EFpgAWsQuH15kocxBBTGQLU';
const OUTBOX = '1Uy7ZEjI6115Q_Vfh8DoRGal4mcdJ29Vn';
const STATUS_NAME = 'jantem-status.json';
const STATUS_FALLBACK = 'https://raw.githubusercontent.com/baselcafka/jantem/status/status.json';

const STEPS = [
  ['download', 'تنزيل الفيديو'],
  ['audio', 'تنقية الصوت'],
  ['transcript', 'فهم الكلام'],
  ['cuts', 'القص'],
  ['render', 'المونتاج والترجمة'],
  ['upload', 'رفع الناتج'],
  ['done', 'خلص'],
];

const $ = (id) => document.getElementById(id);
const state = { palette: 'brand', style: 'clean', format: 'original',
                transition: 'hard', cut: 'normal', quality: 'normal',
                speed: 1, busy: false, token: null };

function options() {
  return {
    cut: $('o-cut').checked,
    clean: $('o-clean').checked,
    captions: $('o-captions').checked,
    fillers: $('o-fillers').checked,
    palette: state.palette,
    style: state.style,
    format: state.format,
    transition: state.transition,
    cut_strength: state.cut,
    quality: state.quality,
    speed: state.speed,
    grade: Number($('o-grade').value) / 55,
    thumb_text: $('o-thumb').value.trim(),
  };
}

function pill(s) {
  const map = { idle: ['idle', 'مستني فيديو'], processing: ['run', 'شغال'],
                done: ['done', 'خلص'], error: ['error', 'فيه مشكلة'] };
  const [cls, label] = map[s] || map.idle;
  const p = $('state'); p.className = 'pill ' + cls; p.textContent = label;
}

function ago(ts) {
  if (!ts) return '';
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (s < 90) return 'دلوقتي';
  if (s < 3600) return `من ${Math.round(s / 60)} دقيقة`;
  if (s < 86400) return `من ${Math.round(s / 3600)} ساعة`;
  return `من ${Math.round(s / 86400)} يوم`;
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

function resultHtml(entry) {
  const bits = [];
  const c = entry.cuts || {};
  if (c.removed_seconds) bits.push(`اتشال ${Math.round(c.removed_seconds)} ثانية`);
  if (entry.captions) bits.push(`${entry.captions} ترجمة`);
  if (entry.elapsed) bits.push(`${Math.round(entry.elapsed)} ثانية معالجة`);
  if (entry.frame) bits.push(`${entry.frame.width}×${entry.frame.height}`);
  const links = (entry.files || []).map((f) => {
    const label = f.kind === 'thumb' ? 'الصورة المصغرة' : 'الفيديو المتعدل';
    return `<div><a href="https://drive.google.com/file/d/${f.id}/view" target="_blank" rel="noopener">${label}</a></div>`;
  }).join('');
  const when = entry.finished ? `<div class="note">${ago(entry.finished)}</div>` : '';
  return links + (bits.length ? `<div class="note">${bits.join(' · ')}</div>` : '') + when;
}

function renderResult(job) {
  const box = $('result');
  const entry = job.last || (job.state === 'done' && job.files ? job : null);
  if (!entry || !entry.files || !entry.files.length) {
    box.className = 'result empty';
    box.textContent = 'لسه مفيش فيديو خلص.';
  } else {
    box.className = 'result';
    box.innerHTML = resultHtml(entry);
  }
  const past = (job.history || []).filter((h) => h && h.finished &&
    !(entry && h.finished === entry.finished));
  const card = $('history-card');
  if (past.length) {
    card.hidden = false;
    $('history').innerHTML = past.slice(0, 5).map((h) => {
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
  pill(job.state);
  $('job-name').textContent = job.name || '';
  renderSteps(job);
  let note = '';
  if (job.state === 'error') note = job.message || 'حصل خطأ أثناء المعالجة.';
  else if (job.warning === 'no_transcript') note = 'خلص من غير ترجمة: التفريغ فشل على الفيديو ده.';
  else if (job.state === 'processing') {
    const secs = job.started ? Math.floor(Date.now() / 1000 - job.started) : 0;
    note = `شغال من ${Math.max(1, Math.round(secs / 60))} دقيقة. اقفل الصفحة براحتك، الشغل بيكمل لوحده.`;
  }
  $('job-note').textContent = note;
  renderResult(job);
}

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
      if (e && e.message === 'token') state.token = null;
    }
  }
  if (!job) {
    try {
      const r = await fetch(STATUS_FALLBACK + '?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) job = await r.json();
    } catch (e) { /* offline: keep what is on screen */ }
  }
  if (job) renderJob(job);
}

function getToken(silent) {
  return new Promise((resolve, reject) => {
    if (!window.google || !google.accounts || !google.accounts.oauth2) {
      return reject(new Error('gis-not-ready'));
    }
    const client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID, scope: SCOPE,
      callback: (resp) => (resp && resp.access_token ? resolve(resp.access_token) : reject(resp)),
      error_callback: (err) => reject(err || new Error('no-token')),
    });
    client.requestAccessToken(silent ? { prompt: 'none' } : { prompt: '' });
  });
}

async function silentToken() {
  try {
    state.token = await getToken(true);
    await refresh();
  } catch (e) { /* first visit: nothing to show yet */ }
}

async function uploadFile(file, token, opts) {
  const meta = {
    name: file.name, parents: [INBOX],
    appProperties: { jantem_options: JSON.stringify(opts), jantem_state: 'new' },
  };
  const init = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(meta),
  });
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
    if (!res.ok && res.status !== 308) throw new Error('chunk ' + res.status);
    sent = end;
    $('up-fill').style.width = Math.round((sent / file.size) * 100) + '%';
  }
  return true;
}

async function onPick(ev) {
  const file = ev.target.files && ev.target.files[0];
  if (!file || state.busy) return;
  state.busy = true;
  $('add').disabled = true;
  $('up-progress').classList.remove('hidden');
  $('up-note').textContent = 'بنجهز الرفع…';
  try {
    const token = state.token || await getToken(false);
    state.token = token;
    $('up-note').textContent = 'بيرفع… اسيب الشاشة مفتوحة';
    await uploadFile(file, token, options());
    $('up-note').textContent = 'اترفع. المعالجة بتبدأ في خلال دقايق.';
    setTimeout(refresh, 3000);
  } catch (e) {
    $('up-note').textContent = (e && e.message === 'gis-not-ready')
      ? 'محتاج تفتح الصفحة تاني عشان جوجل يشتغل.'
      : 'الرفع مكملش. جرب تاني، أو ارفع الفيديو من تطبيق درايف في فولدر «جانتم - داخل».';
  } finally {
    state.busy = false;
    $('add').disabled = false;
    ev.target.value = '';
  }
}

function chipGroup(id, attr, key, cast) {
  const box = $(id);
  if (!box) return;
  box.onclick = (e) => {
    const b = e.target.closest(`[data-${attr}]`);
    if (!b) return;
    state[key] = cast ? cast(b.dataset[attr]) : b.dataset[attr];
    box.querySelectorAll(`[data-${attr}]`).forEach((x) => x.classList.toggle('on', x === b));
  };
  const first = box.querySelector(`[data-${attr}]`);
  if (first && !box.querySelector('.on')) first.classList.add('on');
}

function wire() {
  $('add').onclick = () => $('file').click();
  $('file').onchange = onPick;
  $('refresh').onclick = refresh;
  $('opts-toggle').onclick = () => {
    const o = $('opts');
    o.classList.toggle('hidden');
    $('opts-arrow').textContent = o.classList.contains('hidden') ? '▾' : '▴';
  };
  chipGroup('palette-chips', 'palette', 'palette');
  chipGroup('style-chips', 'style', 'style');
  chipGroup('format-chips', 'format', 'format');
  chipGroup('trans-chips', 'trans', 'transition');
  chipGroup('cut-chips', 'cut', 'cut');
  chipGroup('quality-chips', 'quality', 'quality');
  $('o-grade').oninput = () => {
    const v = Number($('o-grade').value);
    $('grade-val').textContent = v < 20 ? 'من غير تعديل' : v < 45 ? 'خفيف' : v < 75 ? 'متوسط' : 'قوي';
  };
  $('o-grade').oninput();
  $('o-speed').oninput = () => {
    state.speed = Number($('o-speed').value) / 100;
    $('speed-val').textContent = state.speed === 1 ? 'عادي' : `${state.speed}×`;
  };
  $('o-speed').oninput();
}

wire();
refresh();
silentToken();
setInterval(refresh, 15000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('install').hidden = false; });
$('install').onclick = async () => {
  if (!deferred) return;
  deferred.prompt(); await deferred.userChoice;
  deferred = null; $('install').hidden = true;
};
