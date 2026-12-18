/* Chromium only: a hidden page that makes the files for automatic downloads and batch capture, and
   gives them addresses the downloads list can use. (The service worker can't do either reliably.)
   Offscreen pages can't read settings themselves, so they come with the request. */
'use strict';
chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (msg?.target !== 'offscreen') return;
  if (msg.type === 'revoke') { URL.revokeObjectURL(msg.url); return; }
  if (msg.type === 'export') {
    (async () => {
      const cap = await SS.DB.get(msg.id);
      if (!cap) throw new Error('This capture was deleted');
      const files = await SS.exportAs(cap, msg.fileType, msg.settings);
      return { files: files.map((f) => ({ url: URL.createObjectURL(f.blob), name: f.name })) };
    })().then(reply, (e) => reply({ error: String(e?.message || e) }));
    return true;
  }
});
