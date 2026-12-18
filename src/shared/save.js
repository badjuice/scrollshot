/* Saving from the extension's pages: through the downloads list when allowed (folder, save-as),
   otherwise the way a web page downloads a file (straight to Downloads). */
(function () {
  'use strict';
  async function saveFiles(files) {
    const settings = await SS.getSettings();
    const can = await chrome.permissions.contains({ permissions: ['downloads'] }).catch(() => false);
    const dir = SS.cleanFolder(settings.folder);
    for (const f of files) {
      const url = URL.createObjectURL(f.blob);
      if (can) {
        const id = await chrome.downloads.download({ url, filename: (dir ? dir + '/' : '') + f.name, conflictAction: 'uniquify', saveAs: settings.saveAs && files.length === 1 });
        const done = (c) => { if (c.id === id && c.state && c.state.current !== 'in_progress') { chrome.downloads.onChanged.removeListener(done); URL.revokeObjectURL(url); } };
        chrome.downloads.onChanged.addListener(done);
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = f.name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 120000);
        if (files.length > 1) await new Promise((r) => setTimeout(r, 400)); // browsers ignore downloads fired too quickly
      }
    }
  }

  let statusT;
  function status(text, kind) {
    let el = document.querySelector('.status');
    if (!text) { el?.remove(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'status'; el.setAttribute('role', 'status'); document.body.append(el); }
    el.className = 'status' + (kind === 'error' ? ' err' : '');
    el.textContent = text;
    clearTimeout(statusT);
    if (kind !== 'busy') statusT = setTimeout(() => el.remove(), kind === 'error' ? 7000 : 2600);
  }

  globalThis.SS = Object.assign(globalThis.SS || {}, { saveFiles, status });
})();
