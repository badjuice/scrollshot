/* Settings and small helpers shared by every part of the extension. */
(function () {
  'use strict';
  const DEFAULTS = {
    // capturing
    askMode: false, // clicking the icon first offers whole page / visible part / area
    fileType: 'png', // png | jpeg | pdf: for the Save button and auto-download
    jpegQuality: 92,
    pause: 150, // ms between scrolls
    waitImages: false, // wait for pictures in view to finish loading before each shot
    evidence: false,
    // PDF
    paper: 'full', // full | letter | legal | a4
    smartSplit: true,
    pdfLinks: true,
    searchable: true,
    stamp: false,
    // downloads
    folder: '',
    saveAs: false,
    autoDownload: false,
    shrinkCopies: true,
  };

  async function getSettings() {
    const { settings } = await chrome.storage.sync.get('settings');
    return { ...DEFAULTS, ...(settings || {}) };
  }
  async function saveSettings(patch) {
    const s = await getSettings();
    await chrome.storage.sync.set({ settings: { ...s, ...patch } });
  }

  // Characters Windows refuses in names, control characters, and dots/spaces at either end.
  function sanitize(name, max = 100) {
    let s = String(name || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/[<>:"/\\|?*~]/g, '_').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
    s = Array.from(s).slice(0, max).join('').replace(/[. ]+$/, '');
    return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? '_' + s : s;
  }
  const cleanFolder = (f) => String(f || '').split(/[\\/]+/).map((p) => sanitize(p, 60)).filter(Boolean).join('/');

  const pad = (n) => String(n).padStart(2, '0');
  // Date first, so files sort by when they were taken: 2026-12-17_23-10-05_Example Domain
  function baseName(cap) {
    const d = new Date(cap.time);
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    let host = '';
    try { host = new URL(cap.url).hostname.replace(/^www\./, ''); } catch { /* no address */ }
    return `${stamp}_${sanitize(cap.title, 80) || sanitize(host) || 'screenshot'}`;
  }

  // "2026-12-17 23:10:05 GMT-01:00 (Atlantic/Cape_Verde)"
  function longTime(t, zone) {
    const d = new Date(t), off = -d.getTimezoneOffset();
    const z = `GMT${off < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${z}${zone ? ` (${zone})` : ''}`;
  }

  const fmtBytes = (n) => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(n < 1e8 ? 1 : 0) + ' MB');

  globalThis.SS = Object.assign(globalThis.SS || {}, { DEFAULTS, getSettings, saveSettings, sanitize, cleanFolder, baseName, longTime, fmtBytes });
})();
