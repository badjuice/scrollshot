'use strict';
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- settings

const TOGGLES = ['askMode', 'waitImages', 'evidence', 'smartSplit', 'pdfLinks', 'searchable', 'stamp', 'saveAs', 'autoDownload', 'shrinkCopies'];
const DL = { permissions: ['downloads'] }, SITES = { origins: ['<all_urls>'] };

async function init() {
  const settings = await SS.getSettings();
  let flagT, saveT;
  const save = async (patch) => {
    Object.assign(settings, patch);
    let ok = true;
    try { await chrome.storage.sync.set({ settings }); } catch { ok = false; }
    $('savedFlag').textContent = ok ? 'Saved' : 'Could not save';
    $('savedFlag').classList.add('on');
    clearTimeout(flagT);
    flagT = setTimeout(() => $('savedFlag').classList.remove('on'), 1400);
  };
  const preview = () => {
    const dir = SS.cleanFolder($('folder').value);
    const ext = settings.evidence && settings.fileType !== 'pdf' ? 'png' : { png: 'png', jpeg: 'jpg', pdf: 'pdf' }[settings.fileType];
    $('preview').textContent = `Downloads/${dir ? dir + '/' : ''}${SS.baseName({ time: Date.now(), title: 'Example Domain', url: 'https://example.com/' })}.${ext}`;
  };
  const showRanges = () => {
    $('jpegQualityOut').textContent = settings.jpegQuality + '%';
    $('pauseOut').textContent = settings.pause >= 1000 ? (settings.pause / 1000).toFixed(settings.pause % 1000 ? 2 : 0) + ' s' : settings.pause + ' ms';
    $('qualityRow').hidden = settings.evidence;
  };

  for (const k of TOGGLES) {
    $(k).checked = settings[k];
    $(k).addEventListener('change', async () => {
      // the downloads list is needed for these: ask when they're switched on
      if ($(k).checked && $(k).hasAttribute('data-dl') && !(await chrome.permissions.request(DL).catch(() => false))) { $(k).checked = false; return; }
      save({ [k]: $(k).checked });
      showRanges();
      preview();
      checkPerms();
    });
  }
  for (const seg of document.querySelectorAll('.seg[data-key]')) {
    const key = seg.dataset.key;
    const mark = () => { for (const b of seg.children) b.setAttribute('aria-checked', String(b.dataset.v === settings[key])); };
    mark();
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      save({ [key]: b.dataset.v });
      mark();
      preview();
    });
  }
  for (const k of ['jpegQuality', 'pause']) {
    $(k).value = settings[k];
    $(k).addEventListener('input', () => { settings[k] = +$(k).value; showRanges(); clearTimeout(saveT); saveT = setTimeout(() => save({ [k]: +$(k).value }), 300); });
  }
  $('folder').value = settings.folder;
  $('folder').addEventListener('input', () => {
    preview();
    clearTimeout(saveT);
    saveT = setTimeout(() => save({ folder: SS.cleanFolder($('folder').value) }), 400);
  });
  showRanges();
  preview();

  // ------------------------------------------------ permissions
  async function checkPerms() {
    const dl = await chrome.permissions.contains(DL), sites = await chrome.permissions.contains(SITES);
    $('permDownloads').checked = dl;
    $('permSites').checked = sites;
    $('needDownloads').hidden = dl;
    for (const e of document.querySelectorAll('[data-dl]')) e.disabled = !dl;
  }
  $('grantDownloads').addEventListener('click', () => chrome.permissions.request(DL).then(checkPerms, checkPerms));
  $('permDownloads').addEventListener('change', async () => {
    if ($('permDownloads').checked) await chrome.permissions.request(DL).catch(() => {});
    else {
      await chrome.permissions.remove(DL).catch(() => {});
      for (const k of ['saveAs', 'autoDownload']) { $(k).checked = false; settings[k] = false; }
      save({ saveAs: false, autoDownload: false });
    }
    checkPerms();
  });
  $('permSites').addEventListener('change', async () => {
    if ($('permSites').checked) await chrome.permissions.request(SITES).catch(() => {});
    else await chrome.permissions.remove(SITES).catch(() => {});
    checkPerms();
  });
  chrome.permissions.onAdded?.addListener(checkPerms);
  chrome.permissions.onRemoved?.addListener(checkPerms);
  checkPerms();

  // The shortcut as the person set it
  chrome.commands?.getAll?.().then((cmds) => {
    const c = cmds.find((x) => x.name === 'capture-page');
    if (c?.shortcut) $('keyPage').textContent = c.shortcut;
    else $('keyPage').closest('kbd').replaceWith('your shortcut (set one in the browser\'s extension shortcuts)');
  }).catch(() => {});
}

// ---------------------------------------------------------------- pages (sidebar)

function showPage(name) {
  if (!['settings', 'changelog'].includes(name)) name = 'settings';
  for (const p of document.querySelectorAll('.page')) p.hidden = p.dataset.page !== name;
  for (const a of document.querySelectorAll('.nav a')) {
    if (a.dataset.page === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));

// ---------------------------------------------------------------- changelog

// Parses the Keep-a-Changelog style CHANGELOG.md shipped with the extension.
function parseChangelog(md) {
  const releases = [];
  let rel = null, grp = null;
  for (const line of md.split(/\r?\n/)) {
    let m;
    if ((m = /^##\s+\[?([^\]\s]+)\]?(?:\s*-\s*(\S+))?/.exec(line))) {
      rel = { version: m[1], date: m[2] || '', groups: [] };
      releases.push(rel);
      grp = null;
    } else if (rel && (m = /^###\s+(.+)/.exec(line))) {
      grp = { type: m[1].trim(), items: [] };
      rel.groups.push(grp);
    } else if (grp && (m = /^\s*[-*]\s+(.+)/.exec(line))) {
      grp.items.push(m[1]);
    } else if (grp && grp.items.length && /^\s{2,}\S/.test(line)) {
      grp.items[grp.items.length - 1] += ' ' + line.trim();
    }
  }
  return releases;
}

// Minimal inline markdown: `code`, **bold** and *italic*, everything else as text.
function inlineMd(text, parent) {
  for (const part of text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/)) {
    if (!part) continue;
    if (part.startsWith('`')) { const c = document.createElement('code'); c.textContent = part.slice(1, -1); parent.appendChild(c); }
    else if (part.startsWith('**')) { const b = document.createElement('b'); b.textContent = part.slice(2, -2); parent.appendChild(b); }
    else if (/^\*[^*]+\*$/.test(part)) { const i = document.createElement('em'); i.textContent = part.slice(1, -1); parent.appendChild(i); }
    else parent.appendChild(document.createTextNode(part));
  }
}

const GROUP_ORDER = ['added', 'changed', 'removed', 'fixed'];

async function initChangelog() {
  const current = chrome.runtime.getManifest().version;
  $('ver').textContent = 'v' + current;
  const box = $('clog');
  let releases;
  try {
    releases = parseChangelog(await (await fetch(chrome.runtime.getURL('CHANGELOG.md'))).text());
  } catch {
    box.innerHTML = '<p class="muted">Changelog unavailable.</p>';
    return;
  }
  box.textContent = '';
  // Each version folds; the installed one (or the newest) starts open.
  const openVer = releases.some((r) => r.version === current) ? current : releases[0]?.version;
  for (const r of releases) {
    const sec = document.createElement('details');
    sec.className = 'rel' + (r.version === current ? ' current' : '');
    sec.open = r.version === openVer;
    const h = document.createElement('summary');
    h.className = 'rel-h';
    const b = document.createElement('b');
    b.textContent = 'v' + r.version;
    h.appendChild(b);
    if (r.version === current) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = 'Installed'; h.appendChild(t); }
    if (r.date) {
      const t = document.createElement('time');
      t.dateTime = r.date;
      const d = new Date(r.date + 'T00:00:00');
      t.textContent = isNaN(d) ? r.date : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
      h.appendChild(t);
    }
    sec.appendChild(h);
    const groups = [...r.groups].sort((a, c) => {
      const ia = GROUP_ORDER.indexOf(a.type.toLowerCase()), ic = GROUP_ORDER.indexOf(c.type.toLowerCase());
      return (ia < 0 ? 99 : ia) - (ic < 0 ? 99 : ic);
    });
    for (const g of groups) {
      if (!g.items.length) continue;
      const row = document.createElement('div');
      row.className = 'grp ' + g.type.toLowerCase();
      const badge = document.createElement('span');
      badge.className = 'badge ' + g.type.toLowerCase();
      badge.textContent = g.type;
      const ul = document.createElement('ul');
      for (const it of g.items) { const li = document.createElement('li'); inlineMd(it, li); ul.appendChild(li); }
      row.append(badge, ul);
      sec.appendChild(row);
    }
    box.appendChild(sec);
  }
}

showPage(location.hash.slice(1));
init();
initChangelog();
