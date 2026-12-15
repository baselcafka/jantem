// جانتم — the app. Uploads straight to the Drive inbox with the chosen
// options attached to the file, then watches the engine's status file.
const CLIENT_ID = '928720161032-suebu2r353m8ickd35l5pgokij4icoue.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive';
const INBOX = '1SibrTfuP4EFpgAWsQuH15kocxBBTGQLU';
const STATUS = 'https://raw.githubusercontent.com/baselcafka/jantem/status/status.json';
const DRIVE_FOLDER = 'https://drive.google.com/drive/folders/' + INBOX;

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
const state = { palette: 'brand', style: 'clean', busy: false };
let last = null;

function options() {
  return {
    cut: $('o-cut').checked,
    clean: $('o-clean').checked,
    captions: $('o-captions').checked,
    palette: state.palette,
    style: state.style,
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

function renderResult(job) {
  const box = $('result');
  if (!job || job.state !== 'done' || !job.files) {
    box.className = 'result empty';
    box.textContent = 'لسه مفيش فيديو خلص.';
    return;
  }
  box.className = 'result';
  const r = job.report || {};
  const bits = [];
  if (r.cuts) bits.push(`اتشال ${Math.round(r.cuts.removed_seconds)} ثانية`);
  if (r.captions) bits.push(`${r.captions} ترجمة`);
  if (r.elapsed_seconds) bits.push(`${Math.round(r.elapsed_seconds)} ثانية معالجة`);
  box.innerHTML = job.files.map((f) => {
    const label = f.kind === 'thumb' ? 'الصورة المصغرة' : 'الفيديو المتعدل';
    return `<div><a href="https://drive.google.com/file/d/${f.id}/view" target="_blank" rel="noopener">${label}</a></div>`;
  }).join('') + (bits.length ? `<div class="note">${bits.join(' · ')}</div>` : '');
}

async function refresh() {
  try {
    const r = await fetch(STATUS + '?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('no status');
    const job = await r.json();
    last = job;
    pill(job.state);
    $('job-name').textContent = job.name || '';
    renderSteps(job);
    let note = '';
    if (job.state === 'error') note = job.message || 'حصل خطأ أثناء المعالجة.';
    else if (job.warning === 'no_transcript') note = 'خلص من غير ترجمة: التفريغ فشل على الفيديو ده.';
    else if (job.state === 'processing') note = 'سيب الموقع مفتوح أو اقفله، الشغل بيكمل لوحده.';
    $('job-note').textContent = note;
    renderResult(job);
  } catch (e) { if (!last) pill('idle'); }
}

function getToken() {
  return new Promise((resolve, reject) => {
    if (!window.google || !google.accounts || !google.accounts.oauth2) {
      return reject(new Error('gis-not-ready'));
    }
    const client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID, scope: SCOPE,
      callback: (resp) => resp && resp.access_token ? resolve(resp.access_token) : reject(resp),
    });
    client.requestAccessToken({ prompt: '' });
  });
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
    const body = file.slice(sent, end);
    const res = await fetch(location, {
      method: 'PUT',
      headers: { 'Content-Range': `bytes ${sent}-${end - 1}/${file.size}` },
      body,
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
    const token = await getToken();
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

function wire() {
  $('add').onclick = () => $('file').click();
  $('file').onchange = onPick;
  $('opts-toggle').onclick = () => {
    const o = $('opts');
    o.classList.toggle('hidden');
    $('opts-arrow').textContent = o.classList.contains('hidden') ? '▾' : '▴';
  };
  $('palette-chips').onclick = (e) => {
    const b = e.target.closest('[data-palette]'); if (!b) return;
    state.palette = b.dataset.palette;
    document.querySelectorAll('[data-palette]').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('style-chips').onclick = (e) => {
    const b = e.target.closest('[data-style]'); if (!b) return;
    state.style = b.dataset.style;
    document.querySelectorAll('[data-style]').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('o-grade').oninput = () => {
    const v = Number($('o-grade').value);
    $('grade-val').textContent = v < 20 ? 'من غير تعديل' : v < 45 ? 'خفيف' : v < 75 ? 'متوسط' : 'قوي';
  };
  document.querySelector('[data-palette="brand"]').classList.add('on');
  document.querySelector('[data-style="clean"]').classList.add('on');
  $('o-grade').oninput();
}

wire();
refresh();
setInterval(refresh, 20000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('install').hidden = false; });
$('install').onclick = async () => {
  if (!deferred) return;
  deferred.prompt(); await deferred.userChoice;
  deferred = null; $('install').hidden = true;
};
