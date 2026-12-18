/* Saved captures, kept in the browser's own database (IndexedDB) inside the extension.
   A capture: {id, url, title, time, zone, width, height (CSS px), scale, parts: [{blob, w, h}],
   thumb, star, text: [[x, y, w, h, word]], links: [[x, y, w, h, href]], original?: parts} */
(function () {
  'use strict';
  let opening = null;
  function open() {
    opening ??= new Promise((resolve, reject) => {
      const r = indexedDB.open('scrollshot', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore('captures', { keyPath: 'id' }).createIndex('time', 'time');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { opening = null; reject(r.error); };
    });
    return opening;
  }
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function tx(store, mode, fn) {
    const db = await open();
    const t = db.transaction(store, mode);
    const out = await fn(t.objectStore(store));
    await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Not saved: the disk may be full')); });
    return out;
  }

  const DB = {
    put: (cap) => tx('captures', 'readwrite', (s) => req(s.put(cap))),
    get: (id) => tx('captures', 'readonly', (s) => req(s.get(id))),
    delete: (id) => tx('captures', 'readwrite', (s) => req(s.delete(id))),
    /** newest first, without the big pictures */
    async list() {
      const all = await tx('captures', 'readonly', (s) => req(s.getAll()));
      return all.map(({ parts, original, text, links, ...meta }) => ({ ...meta, parts: parts.length, bytes: parts.reduce((n, p) => n + p.blob.size, 0) }))
        .sort((a, b) => b.time - a.time);
    },
    async update(id, patch) {
      const cap = await DB.get(id);
      if (!cap) throw new Error('This capture was deleted');
      Object.assign(cap, patch);
      await DB.put(cap);
      return cap;
    },
  };
  globalThis.SS = Object.assign(globalThis.SS || {}, { DB });
})();
