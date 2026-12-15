// جانتم — the app shell. Status comes from the engine's status.json.
const STATUS = 'https://raw.githubusercontent.com/baselcafka/jantem/status/status.json';
const INBOX = 'https://drive.google.com/drive/folders/1SibrTfuP4EFpgAWsQuH15kocxBBTGQLU';
const STEPS = [
  ['download', 'تنزيل الفيديو'],
  ['audio', 'تنقية الصوت'],
  ['transcript', 'فهم الكلام'],
  ['cuts', 'القص'],
  ['render', 'المونتاج والجرافينج'],
  ['upload', 'رفع الناتج'],
  ['done', 'خلص'],
];

const el = (id) => document.getElementById(id);
let last = null;

function pill(state) {
  const map = {
    idle: ['idle', 'مستني فيديو'],
    processing: ['run', 'شغال'],
    done: ['done', 'خلص'],
    error: ['error', 'فيه مشكلة'],
  };
  const [cls, label] = map[state] || map.idle;
  const p = el('state');
  p.className = 'pill ' + cls;
  p.textContent = label;
}

function renderSteps(job) {
  const idx = STEPS.findIndex(([k]) => k === (job.stage || ''));
  el('steps').innerHTML = STEPS.map(([k, label], i) => {
    let cls = '';
    if (job.state === 'done') cls = 'done';
    else if (idx >= 0 && i < idx) cls = 'done';
    else if (idx >= 0 && i === idx) cls = 'on';
    return `<li class="${cls}"><span class="dot"></span>${label}</li>`;
  }).join('');
  const pct = job.state === 'done' ? 100 : idx >= 0 ? Math.round((idx / (STEPS.length - 1)) * 100) : 0;
  el('bar-fill').style.width = pct + '%';
}

function renderResult(job) {
  const box = el('result');
  if (!job || job.state !== 'done' || !job.files) {
    box.className = 'result empty';
    box.textContent = 'لسه مفيش فيديو خلص.';
    return;
  }
  box.className = 'result';
  box.innerHTML = job.files.map((f) => {
    const label = f.kind === 'thumb' ? 'الصورة المصغرة' : 'الفيديو المتعدل';
    return `<div><a href="https://drive.google.com/file/d/${f.id}/view" target="_blank" rel="noopener">${label}</a></div>`;
  }).join('') + (job.report ? `<div class="note">${job.report.cuts ? `اتشال ${job.report.cuts.removed_seconds} ثانية` : ''}</div>` : '');
}

async function refresh() {
  try {
    const r = await fetch(STATUS + '?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('no status');
    const job = await r.json();
    last = job;
    pill(job.state);
    el('job-name').textContent = job.name || '';
    renderSteps(job);
    el('job-note').textContent = job.state === 'error'
      ? (job.message || 'حصل خطأ أثناء المعالجة.')
      : (job.state === 'processing' ? 'سيب الموقع مفتوح أو اقفله، الشغل بيكمل لوحده.' : '');
    renderResult(job);
  } catch (e) {
    if (!last) pill('idle');
  }
}

el('folder').href = INBOX;
el('add').onclick = () => { window.location.href = INBOX; };
refresh();
setInterval(refresh, 20000);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); deferred = e; el('install').hidden = false;
});
el('install').onclick = async () => {
  if (!deferred) return;
  deferred.prompt();
  await deferred.userChoice;
  deferred = null; el('install').hidden = true;
};
