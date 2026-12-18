/* The toolbar button, menus and shortcuts; runs captures and batches; saves files.
   Chromium runs this as a service worker (with offscreen/ for download addresses); Firefox as a
   background page, where everything is at hand. */
'use strict';
if (typeof importScripts === 'function') importScripts('shared/settings.js', 'shared/db.js', 'shared/stitch.js', 'shared/export.js');
const FIREFOX = !chrome.offscreen;
const page = (p) => chrome.runtime.getURL(`src/${p}`);

// ------------------------------------------------------------------ menus, button, shortcuts

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  const where = ['page', 'frame', 'selection', 'link', 'image', 'video', 'editable'];
  chrome.contextMenus.create({ id: 'whole', title: 'Capture the whole page', contexts: where });
  chrome.contextMenus.create({ id: 'visible', title: 'Capture the visible part', contexts: where });
  chrome.contextMenus.create({ id: 'area', title: 'Capture an area…', contexts: where });
  chrome.contextMenus.create({ id: 'captures', title: 'Your captures', contexts: ['action'] });
  chrome.contextMenus.create({ id: 'batch', title: 'Batch capture', contexts: ['action'] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'captures') return chrome.tabs.create({ url: page('captures/captures.html') });
  if (info.menuItemId === 'batch') return chrome.tabs.create({ url: page('batch/batch.html') });
  start(tab, info.menuItemId);
});

chrome.action.onClicked.addListener(async (tab) => start(tab, (await SS.getSettings()).askMode ? 'ask' : 'whole'));

chrome.commands.onCommand.addListener((cmd, tab) => {
  if (cmd === 'capture-area') start(tab, 'area');
  else if (cmd === 'capture-page') start(tab, 'whole');
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  switch (msg?.type) {
    case 'capture': if (sender.tab) start(sender.tab, msg.mode, msg.rect); return;
    case 'cancel': if (sender.tab) cancelled.add(sender.tab.id); return;
    case 'batch-start': batchStart(msg.urls); return;
    case 'batch-cancel': batch.cancel = true; return;
    case 'batch-state': reply(batchState()); return;
  }
});

// ------------------------------------------------------------------ the page script

async function inject(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/capture.js'] });
}
async function ask(tabId, msg) {
  const r = await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
  if (!r?.ok) throw new Error(r?.error || 'The page stopped answering');
  return r;
}
const tell = (tabId, msg) => chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => {});

function flag(text, title) {
  chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
  chrome.action.setBadgeText({ text: '!' });
  chrome.action.setTitle({ title: `Scrollshot: ${title}` });
  setTimeout(() => { chrome.action.setBadgeText({ text }); chrome.action.setTitle({ title: 'Scrollshot' }); }, 8000);
}

// ------------------------------------------------------------------ capturing

const busy = new Set(), cancelled = new Set();

async function start(tab, mode, rect) {
  if (!tab?.id || busy.has(tab.id)) return;
  try {
    await inject(tab.id);
  } catch {
    // Browser pages, the web store and the like don't take page scripts: a plain picture of the window still works.
    if (mode === 'ask' || mode === 'area' || mode === 'whole' || mode === 'visible') return captureWindowOnly(tab);
  }
  if (mode === 'ask') return tell(tab.id, { type: 'chooser' });
  if (mode === 'area' && !rect) return tell(tab.id, { type: 'selectArea' });
  try {
    const id = await capture(tab, mode, rect);
    if (id) await after(tab, id);
  } catch (e) {
    tell(tab.id, { type: 'message', text: `Couldn't capture this page: ${plainError(e)}`, error: true });
    flag('', plainError(e));
  }
}

// Chromium allows two window pictures a second.
let lastShot = 0;
const GAP = FIREFOX ? 0 : 520;
async function myTurn() {
  const wait = lastShot + GAP - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}
async function shot(windowId) {
  for (let tries = 0; ; tries++) {
    await myTurn();
    lastShot = Date.now();
    try {
      return await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    } catch (e) {
      if (tries < 4 && /MAX_CAPTURE|too many|quota/i.test(e?.message || '')) continue;
      throw e;
    }
  }
}
const blobOf = async (dataUrl) => (await fetch(dataUrl)).blob();

/** Scroll, photograph, stitch, store. Returns the capture's id (or null when cancelled). */
async function capture(tab, mode, rect, opts = {}) {
  const settings = await SS.getSettings();
  busy.add(tab.id);
  cancelled.delete(tab.id);
  chrome.action.setBadgeBackgroundColor({ color: '#4f46e5' });
  chrome.action.setBadgeText({ tabId: tab.id, text: '…' });
  const time = Date.now();
  try {
    await inject(tab.id); // once per page; does nothing if it's there already
    const p = await ask(tab.id, { type: 'prepare', mode, rect, text: settings.searchable, links: settings.pdfLinks });
    const st = new SS.Stitcher(p.rect);
    for (let i = 0; i < p.frames; i++) {
      if (cancelled.has(tab.id)) return null;
      const pause = mode === 'whole' ? settings.pause : 0;
      // Wait out the browser's limit first, while the progress pill is still showing; the pause runs during it.
      lastShot -= Math.min(pause, GAP);
      await myTurn();
      lastShot += Math.min(pause, GAP);
      const f = await ask(tab.id, { type: 'shoot', i, pause, wait: settings.waitImages });
      const data = await shot(tab.windowId);
      if (p.frames > 1) tell(tab.id, { type: 'progress', done: i + 1, total: p.frames });
      chrome.action.setBadgeText({ tabId: tab.id, text: String(Math.round(((i + 1) / p.frames) * 100)) });
      await st.add(await blobOf(data), f);
    }
    await ask(tab.id, { type: 'finish' }).catch(() => {});
    const out = await st.finish();
    const cap = {
      id: `${time}-${Math.random().toString(36).slice(2, 7)}`, url: p.url, title: p.title, time, zone: p.zone, mode,
      width: p.rect.w, height: p.rect.h, scale: out.scale, parts: out.parts, thumb: out.thumb, star: false,
      text: p.text, links: p.links, truncated: p.truncated, batch: !!opts.batch,
    };
    await SS.DB.put(cap);
    return cap.id;
  } finally {
    busy.delete(tab.id);
    cancelled.delete(tab.id);
    chrome.action.setBadgeText({ tabId: tab.id, text: '' });
    tell(tab.id, { type: 'finish' });
  }
}

async function captureWindowOnly(tab) {
  try {
    const data = await shot(tab.windowId);
    const blob = await blobOf(data), bmp = await createImageBitmap(blob);
    const time = Date.now(), th = new OffscreenCanvas(360, Math.round((360 / bmp.width) * bmp.height));
    th.getContext('2d').drawImage(bmp, 0, 0, th.width, th.height);
    const cap = { id: `${time}-${Math.random().toString(36).slice(2, 7)}`, url: tab.url || '', title: tab.title || '', time, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, mode: 'visible',
      width: bmp.width, height: bmp.height, scale: 1, parts: [{ blob, w: bmp.width, h: bmp.height }], thumb: await th.convertToBlob({ type: 'image/jpeg', quality: 0.8 }), star: false, text: [], links: [] };
    bmp.close();
    await SS.DB.put(cap);
    await after(tab, cap.id);
  } catch (e) {
    flag('', "This page can't be captured (the browser protects it)");
  }
}

async function after(tab, id) {
  const settings = await SS.getSettings();
  if (settings.autoDownload && await hasDownloads()) {
    await download(await filesFor(id, settings.fileType, settings), settings, false);
    tell(tab.id, { type: 'message', text: 'Screenshot saved to Downloads' });
    return;
  }
  chrome.tabs.create({ url: page(`result/result.html#${id}`), index: tab.index + 1, openerTabId: tab.id, windowId: tab.windowId });
}

// ------------------------------------------------------------------ saving files
// Files are made in a page, never in Chromium's service worker: drawing text there (the evidence
// band) stalls it for good. Chromium has the hidden offscreen page for this; Firefox's background is a page.

const hasDownloads = () => chrome.permissions.contains({ permissions: ['downloads'] });

let creating = null;
async function offscreen() {
  if ((await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length) return;
  creating ??= chrome.offscreen.createDocument({ url: 'src/offscreen/offscreen.html', reasons: ['BLOBS'], justification: 'Make the screenshot files and hand them to the downloads list' })
    .finally(() => { creating = null; });
  await creating;
}

/** The files for a capture, as addresses the downloads list can use: [{url, name}] */
async function filesFor(id, fileType, settings) {
  if (FIREFOX) {
    const cap = await SS.DB.get(id);
    if (!cap) throw new Error('This capture was deleted');
    return (await SS.exportAs(cap, fileType, settings)).map((f) => ({ url: URL.createObjectURL(f.blob), name: f.name }));
  }
  await offscreen();
  const r = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'export', id, fileType, settings });
  if (!r?.files) throw new Error(r?.error || 'Could not make the file');
  return r.files;
}
const revoke = (url) => (FIREFOX ? URL.revokeObjectURL(url) : chrome.runtime.sendMessage({ target: 'offscreen', type: 'revoke', url }).catch(() => {}));

async function download(files, settings, allowSaveAs = true) {
  const dir = SS.cleanFolder(settings.folder);
  for (const { url, name } of files) {
    const id = await chrome.downloads.download({ url, filename: (dir ? dir + '/' : '') + name, conflictAction: 'uniquify', saveAs: allowSaveAs && settings.saveAs && files.length === 1 });
    const done = (c) => { if (c.id === id && c.state && c.state.current !== 'in_progress') { chrome.downloads.onChanged.removeListener(done); revoke(url); } };
    chrome.downloads.onChanged.addListener(done);
  }
}

// ------------------------------------------------------------------ batch capture
// The pages open in a separate window in front: only a visible window can be photographed.

const batch = { running: false, cancel: false, items: [], windowId: null };
const batchState = () => ({ running: batch.running, items: batch.items });
const batchNotify = () => chrome.runtime.sendMessage({ type: 'batch-update', ...batchState() }).catch(() => {});

function loaded(tabId, timeout = 45000) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); chrome.tabs.onUpdated.removeListener(on); resolve(); };
    const on = (id, c) => { if (id === tabId && c.status === 'complete') done(); };
    const t = setTimeout(done, timeout);
    chrome.tabs.onUpdated.addListener(on);
  });
}

// Browser messages, in words people use
function plainError(e) {
  const m = String(e?.message || e);
  if (/error page/i.test(m)) return "The page didn't load: no connection, or the address is wrong";
  if (/Cannot access|cannot be scripted|Missing host permission|extensions gallery|chrome:\/\/|about:/i.test(m)) return "The browser doesn't let extensions capture this page";
  if (/No tab with id|tab was closed/i.test(m)) return 'The window was closed';
  return m;
}

async function batchStart(urls) {
  if (batch.running) return;
  Object.assign(batch, { running: true, cancel: false, items: urls.slice(0, 200).map((url) => ({ url, state: 'waiting' })) });
  batchNotify();
  const settings = await SS.getSettings();
  let win;
  try {
    win = await chrome.windows.create({ url: 'about:blank', focused: true, type: 'normal', width: 1280, height: 900 });
    batch.windowId = win.id;
    const tabId = win.tabs[0].id;
    for (const it of batch.items) {
      if (batch.cancel) { it.state = 'skipped'; continue; }
      it.state = 'capturing';
      batchNotify();
      try {
        await chrome.tabs.update(tabId, { url: it.url, active: true });
        await loaded(tabId);
        await new Promise((r) => setTimeout(r, 1200)); // late content and fonts
        const tab = await chrome.tabs.get(tabId);
        const id = await capture(tab, 'whole', null, { batch: true });
        if (!id) { it.state = 'skipped'; continue; }
        if (settings.autoDownload && await hasDownloads()) await download(await filesFor(id, settings.fileType, settings), settings, false);
        Object.assign(it, { state: 'done', id });
      } catch (e) {
        // A web address the browser couldn't open shows its own error page, which extensions can't touch.
        const web = /^https?:/.test(it.url) && !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|addons\.mozilla\.org)\//.test(it.url);
        const blocked = /error page|Missing host permission|Cannot access|cannot be scripted/i.test(String(e?.message || e));
        Object.assign(it, { state: 'failed', error: web && blocked ? "The page didn't load: no connection, or the address is wrong" : plainError(e) });
      }
      batchNotify();
    }
  } catch (e) {
    for (const it of batch.items) if (it.state === 'waiting') Object.assign(it, { state: 'failed', error: String(e?.message || e) });
  } finally {
    if (win) chrome.windows.remove(win.id).catch(() => {});
    batch.running = false;
    batchNotify();
  }
}
