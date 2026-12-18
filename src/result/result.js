'use strict';
const $ = (id) => document.getElementById(id);
const id = decodeURIComponent(location.hash.slice(1));
const TYPES = { png: 'PNG', jpeg: 'JPEG', pdf: 'PDF' };
let cap = null, settings = null, urls = [];

async function load() {
  settings = await SS.getSettings();
  cap = await SS.DB.get(id);
  if (!cap) {
    $('title').textContent = 'This screenshot was deleted';
    for (const b of document.querySelectorAll('.acts .btn')) b.disabled = true;
    return;
  }
  document.title = `${cap.title || 'Screenshot'} · Scrollshot`;
  $('title').textContent = cap.title || cap.url || 'Screenshot';
  $('url').textContent = cap.url;
  $('url').href = cap.url;
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = cap.parts.map((p) => URL.createObjectURL(p.blob));
  const box = $('shot');
  box.textContent = '';
  const dpr = devicePixelRatio || 1;
  cap.parts.forEach((p, i) => {
    const img = new Image(p.w, p.h);
    img.src = urls[i];
    img.alt = i ? '' : 'The screenshot';
    img.style.setProperty('--real', `${p.w / dpr}px`);
    box.append(img);
  });
  const H = cap.parts.reduce((n, p) => n + p.h, 0), bytes = cap.parts.reduce((n, p) => n + p.blob.size, 0);
  $('info').textContent = [`${cap.parts[0].w} × ${H} px`, SS.fmtBytes(bytes), SS.longTime(cap.time), cap.parts.length > 1 ? `in ${cap.parts.length} parts (too tall for one picture)` : '', cap.truncated ? 'cut off at 120,000 px' : '', cap.edited ? 'edited' : '']
    .filter(Boolean).join('  ·  ');
  $('save').querySelector('span').textContent = `Save ${TYPES[settings.evidence && settings.fileType !== 'pdf' ? 'png' : settings.fileType]}`;
  $('evidence').hidden = !settings.evidence;
  if (settings.evidence) $('evText').textContent = 'mode is on: saved files carry the address, the time and a SHA-256 checksum of the pixels, and are saved without loss.';
}

async function save(type) {
  SS.status(type === 'pdf' ? 'Making the PDF…' : 'Preparing the file…', 'busy');
  try {
    const files = await SS.exportAs(cap, type, await SS.getSettings());
    await SS.saveFiles(files);
    SS.status(files.length > 1 ? `Saved ${files.length} files` : 'Saved');
  } catch (e) { SS.status(`Couldn't save: ${e.message}`, 'error'); }
}

$('save').addEventListener('click', () => save(settings.fileType));
$('saveMore').addEventListener('click', (e) => {
  document.querySelector('.menu')?.remove();
  const m = document.createElement('div');
  m.className = 'menu';
  m.setAttribute('role', 'menu');
  m.innerHTML = '<button data-t="png">PNG <small>lossless</small></button><button data-t="jpeg">JPEG <small>smaller</small></button><button data-t="pdf">PDF <small>pages, text, links</small></button>';
  const r = e.currentTarget.getBoundingClientRect();
  Object.assign(m.style, { top: r.bottom + 6 + scrollY + 'px', left: Math.max(8, r.right - 180) + 'px' });
  document.body.append(m);
  m.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) { m.remove(); save(b.dataset.t); } });
  setTimeout(() => addEventListener('click', () => m.remove(), { once: true }), 0);
});

$('copy').addEventListener('click', async () => {
  SS.status('Copying…', 'busy');
  try {
    const { blob, shrunk } = await SS.forClipboard(cap, settings.shrinkCopies);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    SS.status(shrunk ? 'Copied (made smaller so it can be pasted)' : 'Copied to the clipboard');
  } catch (e) { SS.status(`Couldn't copy: ${e.message}`, 'error'); }
});

$('edit').addEventListener('click', () => { location.href = `../editor/editor.html#${encodeURIComponent(id)}`; });
$('del').addEventListener('click', () => { $('confirm').hidden = false; });
$('delNo').addEventListener('click', () => { $('confirm').hidden = true; });
$('delYes').addEventListener('click', async () => {
  await SS.DB.delete(id);
  location.href = '../captures/captures.html';
});

for (const b of document.querySelectorAll('.zoom button')) {
  b.addEventListener('click', () => {
    for (const x of document.querySelectorAll('.zoom button')) x.setAttribute('aria-checked', String(x === b));
    $('shot').className = 'shot ' + b.dataset.z;
    for (const img of $('shot').querySelectorAll('img')) img.style.width = b.dataset.z === 'real' ? img.style.getPropertyValue('--real') : '';
  });
}

$('verify').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $('verifyOut').textContent = 'Checking…';
  try {
    const r = await SS.verifyPng(f);
    $('verifyOut').innerHTML = '';
    const s = document.createElement('span');
    s.className = r.ok ? 'ok' : 'bad';
    s.textContent = r.reason || (r.ok ? `✓ Unchanged: ${f.name} matches its checksum (${r.address}, ${r.captured}).` : `✗ Changed: ${f.name}'s pixels no longer match the checksum written into it.`);
    $('verifyOut').append(s);
  } catch (err) { $('verifyOut').textContent = `Couldn't check it: ${err.message}`; }
  e.target.value = '';
});

addEventListener('hashchange', () => location.reload());
load();
