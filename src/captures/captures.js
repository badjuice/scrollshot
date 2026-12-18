'use strict';
const $ = (id) => document.getElementById(id);
let all = [], filter = 'all';
const thumbs = new Map();

const STAR = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z"/></svg>';
const BIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';

function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }

function render() {
  const q = $('q').value.trim().toLowerCase();
  const list = all.filter((c) => (filter !== 'star' || c.star) && (!q || `${c.title} ${c.url}`.toLowerCase().includes(q)));
  const grid = $('grid');
  grid.textContent = '';
  const bytes = all.reduce((n, c) => n + c.bytes, 0);
  $('summary').textContent = all.length ? `${all.length} capture${all.length > 1 ? 's' : ''} · ${SS.fmtBytes(bytes)} on this computer${list.length !== all.length ? ` · showing ${list.length}` : ''}` : '';
  $('empty').hidden = list.length > 0;
  if (!list.length) {
    $('emptyH').textContent = all.length ? 'Nothing matches' : 'No captures yet';
    $('emptyP').textContent = all.length ? (filter === 'star' ? 'Star a capture to keep it among your favourites.' : 'Try other words.') : 'Click the Scrollshot button on any page to capture it. Your screenshots are kept here, on this computer only.';
  }
  for (const c of list) {
    const card = document.createElement('article');
    card.className = 'cap';
    const a = document.createElement('a');
    a.href = `../result/result.html#${encodeURIComponent(c.id)}`;
    const th = document.createElement('div');
    th.className = 'thumb';
    if (!thumbs.has(c.id) && c.thumb) thumbs.set(c.id, URL.createObjectURL(c.thumb));
    if (thumbs.has(c.id)) th.style.backgroundImage = `url("${thumbs.get(c.id)}")`;
    const body = document.createElement('div');
    body.className = 'body';
    const b = document.createElement('b');
    b.textContent = c.title || host(c.url) || 'Screenshot';
    const s = document.createElement('small');
    s.textContent = `${host(c.url) || c.url} · ${new Date(c.time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
    const tags = document.createElement('div');
    tags.className = 'tags';
    const tag = (t) => { const x = document.createElement('span'); x.textContent = t; tags.append(x); };
    tag(SS.fmtBytes(c.bytes));
    tag({ whole: 'Whole page', visible: 'Visible part', area: 'Area' }[c.mode] || 'Capture');
    if (c.parts > 1) tag(`${c.parts} parts`);
    if (c.batch) tag('Batch');
    if (c.edited) tag('Edited');
    body.append(b, s, tags);
    a.append(th, body);
    const tools = document.createElement('div');
    tools.className = 'tools';
    const star = document.createElement('button');
    star.className = 'star' + (c.star ? ' on' : '');
    star.title = c.star ? 'Remove from favourites' : 'Add to favourites';
    star.setAttribute('aria-pressed', String(!!c.star));
    star.innerHTML = STAR;
    star.addEventListener('click', async () => { c.star = !c.star; await SS.DB.update(c.id, { star: c.star }); render(); });
    const del = document.createElement('button');
    del.className = 'del';
    del.title = 'Delete';
    del.innerHTML = BIN;
    del.addEventListener('click', () => {
      card.classList.add('asking');
      const ask = document.createElement('div');
      ask.className = 'ask';
      ask.innerHTML = '<span>Delete this screenshot?</span><div><button class="btn danger">Delete</button><button class="btn ghost">Keep</button></div>';
      const [yes, no] = ask.querySelectorAll('button');
      yes.addEventListener('click', async () => { await SS.DB.delete(c.id); all = all.filter((x) => x.id !== c.id); render(); });
      no.addEventListener('click', () => { ask.remove(); card.classList.remove('asking'); });
      card.append(ask);
      yes.focus();
    });
    tools.append(star, del);
    card.append(a, tools);
    grid.append(card);
  }
}

$('q').addEventListener('input', render);
for (const b of document.querySelectorAll('.seg button')) {
  b.addEventListener('click', () => {
    filter = b.dataset.f;
    for (const x of document.querySelectorAll('.seg button')) x.setAttribute('aria-checked', String(x === b));
    render();
  });
}

async function load() {
  try { all = await SS.DB.list(); } catch (e) { SS.status(`Couldn't open your captures: ${e.message}`, 'error'); }
  render();
}
// New captures show up when you come back to this tab.
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
load();
