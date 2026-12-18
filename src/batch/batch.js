'use strict';
const $ = (id) => document.getElementById(id);
const MAX = 200;
const SITES = { origins: ['<all_urls>'] };
const STATE = { waiting: 'Waiting', capturing: 'Capturing…', done: 'Done', failed: 'Failed', skipped: 'Skipped' };

function parse() {
  const seen = new Set(), out = [], bad = [];
  for (let line of $('urls').value.split(/\r?\n/)) {
    line = line.trim();
    if (!line) continue;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(line)) line = 'https://' + line;
    try {
      const u = new URL(line);
      if (!/^(https?|file):$/.test(u.protocol)) throw 0;
      if (!seen.has(u.href)) { seen.add(u.href); out.push(u.href); }
    } catch { bad.push(line); }
  }
  return { urls: out, bad };
}
function count() {
  const { urls, bad } = parse();
  const c = $('count');
  c.className = 'muted' + (urls.length > MAX || bad.length ? ' err' : '');
  c.textContent = `${urls.length} address${urls.length === 1 ? '' : 'es'}` + (urls.length > MAX ? ` (only the first ${MAX} will be captured)` : '') + (bad.length ? ` · ${bad.length} not understood` : '');
}
$('urls').addEventListener('input', () => { count(); localStorage.setItem('batch', $('urls').value); });
$('urls').value = localStorage.getItem('batch') || '';
count();

$('clear').addEventListener('click', () => { $('urls').value = ''; localStorage.removeItem('batch'); count(); $('urls').focus(); });

// Needs to read all websites: to see open tabs' addresses and to capture pages without a click on each.
const access = () => chrome.permissions.request(SITES).catch(() => false);

$('tabs').addEventListener('click', async () => {
  if (!(await access())) return SS.status('Scrollshot needs permission to read websites to add your tabs', 'error');
  const tabs = await chrome.tabs.query({});
  const have = new Set(parse().urls);
  const add = tabs.map((t) => t.url).filter((u) => u && /^(https?|file):/.test(u) && !have.has(u) && !have.has(u + '/'));
  $('urls').value = ($('urls').value.trim() ? $('urls').value.trim() + '\n' : '') + [...new Set(add)].join('\n');
  $('urls').dispatchEvent(new Event('input'));
  SS.status(add.length ? `Added ${add.length} tab${add.length > 1 ? 's' : ''}` : 'Your open tabs are already in the list');
});

$('start').addEventListener('click', async () => {
  const { urls } = parse();
  if (!urls.length) return SS.status('Add some addresses first', 'error');
  if (!(await access())) return SS.status('Scrollshot needs permission to read websites to capture a list of pages', 'error');
  chrome.runtime.sendMessage({ type: 'batch-start', urls: urls.slice(0, MAX) });
});
$('stop').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'batch-cancel' }));

function show({ running, items }) {
  $('start').hidden = running;
  $('stop').hidden = !running;
  for (const id of ['urls', 'tabs', 'clear']) $(id).disabled = running;
  const list = $('list');
  list.textContent = '';
  for (const it of items || []) {
    const li = document.createElement('li');
    li.className = it.state;
    const u = document.createElement('span');
    u.className = 'u';
    u.textContent = it.url;
    u.title = it.url;
    const s = document.createElement('span');
    s.className = 's';
    s.textContent = STATE[it.state] || it.state;
    li.append(u);
    if (it.id) { const a = document.createElement('a'); a.href = `../result/result.html#${encodeURIComponent(it.id)}`; a.textContent = 'Open'; a.target = '_blank'; li.append(a); }
    li.append(s);
    if (it.error) { const e = document.createElement('span'); e.className = 'e'; e.textContent = it.error; li.append(e); }
    list.append(li);
  }
  const done = (items || []).filter((i) => i.state === 'done').length;
  document.title = running ? `(${done}/${items.length}) Batch capture · Scrollshot` : 'Batch capture · Scrollshot';
}
chrome.runtime.onMessage.addListener((msg) => { if (msg?.type === 'batch-update') show(msg); });
chrome.runtime.sendMessage({ type: 'batch-state' }).then((s) => s && show(s), () => {});
