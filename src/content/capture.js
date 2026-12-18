/* Added to a page only when you ask for a screenshot. Prepares the page (hides scrollbars, stops
   animations, keeps fixed headers from repeating), scrolls it step by step for the background to
   photograph, collects the words and links for the PDF, and puts everything back afterwards. Also
   shows the "what to capture" chooser, the area selection and the progress pill. */
(function () {
  'use strict';
  if (globalThis.__scrollshot) return;
  globalThis.__scrollshot = true;

  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => {});
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  // ------------------------------------------------------------ on-page interface (closed shadow root)
  let host = null, root = null;
  const CSS = `
    :host { all: initial; }
    [hidden] { display: none !important; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    .pill { position: fixed; top: 14px; right: 14px; z-index: 2147483647; display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 14px;
      border-radius: 999px; background: #18181b; color: #f4f4f5; font-size: 13px; box-shadow: 0 8px 26px rgba(0,0,0,.35); }
    .pill b { font-weight: 650; }
    .bar { width: 90px; height: 5px; border-radius: 9px; background: #3f3f46; overflow: hidden; }
    .bar i { display: block; height: 100%; width: 0; background: #818cf8; transition: width .2s; }
    button { border: 0; border-radius: 999px; padding: 6px 12px; font-size: 12.5px; font-weight: 600; cursor: pointer; background: #3f3f46; color: #fff; }
    button:hover { background: #52525b; }
    .dim { position: fixed; inset: 0; z-index: 2147483646; background: rgba(9,9,11,.45); display: grid; place-items: center; }
    .card { background: #fff; color: #18181b; border-radius: 16px; padding: 18px; width: min(380px, calc(100vw - 32px)); box-shadow: 0 20px 60px rgba(0,0,0,.4); }
    .card h2 { margin: 0 0 4px; font-size: 16px; }
    .card p { margin: 0 0 14px; color: #52525b; font-size: 12.5px; }
    .opts { display: grid; gap: 8px; }
    .opt { display: flex; gap: 12px; align-items: center; text-align: left; width: 100%; padding: 11px 12px; border-radius: 12px; background: #f4f4f5; color: #18181b; border: 1px solid #e4e4e7; }
    .opt:hover, .opt:focus-visible { background: #eef2ff; border-color: #818cf8; outline: none; }
    .opt b { display: block; font-size: 13.5px; }
    .opt small { display: block; color: #71717a; font-size: 12px; font-weight: 500; }
    .opt kbd { margin-left: auto; font: 600 11px ui-monospace, Consolas, monospace; color: #6366f1; background: #e0e7ff; padding: 2px 6px; border-radius: 5px; }
    .sel { position: fixed; inset: 0; z-index: 2147483646; cursor: crosshair; }
    .box { position: fixed; border: 2px solid #818cf8; box-shadow: 0 0 0 100vmax rgba(9,9,11,.45); background: transparent; pointer-events: none; }
    .size { position: fixed; padding: 3px 7px; border-radius: 6px; background: #18181b; color: #fff; font: 600 11.5px ui-monospace, Consolas, monospace; pointer-events: none; }
    .hint { position: fixed; top: 14px; left: 50%; translate: -50% 0; padding: 8px 14px; border-radius: 999px; background: #18181b; color: #fff; font-size: 13px; pointer-events: none; }
    .err { background: #7f1d1d; }`;
  function ui() {
    if (!host?.isConnected) {
      host = document.createElement('scrollshot-ui');
      root = host.attachShadow({ mode: 'closed' });
      const st = document.createElement('style');
      st.textContent = CSS;
      root.append(st);
      document.documentElement.append(host);
    }
    return root;
  }
  const clearUi = () => { host?.remove(); host = null; };
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  // ------------------------------------------------------------ chooser and area selection
  function chooser() {
    const r = ui();
    root.querySelector('.dim')?.remove();
    const dim = el('div', 'dim');
    dim.innerHTML = `<div class="card" role="dialog" aria-label="Scrollshot"><h2>Capture</h2><p>What should go in the screenshot?</p><div class="opts">
      <button class="opt" data-m="whole"><span><b>Whole page</b><small>Scrolls down and captures everything</small></span><kbd>1</kbd></button>
      <button class="opt" data-m="visible"><span><b>Visible part</b><small>Just what's on screen now</small></span><kbd>2</kbd></button>
      <button class="opt" data-m="area"><span><b>Select an area</b><small>Drag a box around what you want</small></span><kbd>3</kbd></button></div></div>`;
    r.append(dim);
    const done = () => { dim.remove(); removeEventListener('keydown', key, true); };
    const pick = (m) => { done(); if (m === 'area') selectArea(); else setTimeout(() => send({ type: 'capture', mode: m }), 60); };
    const key = (e) => {
      if (e.key === 'Escape') { done(); clearUi(); }
      else if ('123'.includes(e.key) && e.key) pick(['whole', 'visible', 'area'][+e.key - 1]);
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    addEventListener('keydown', key, true);
    dim.addEventListener('click', (e) => { const b = e.target.closest('.opt'); if (b) pick(b.dataset.m); else if (e.target === dim) { done(); clearUi(); } });
    dim.querySelector('.opt').focus();
  }

  function selectArea() {
    const r = ui();
    const layer = el('div', 'sel'), box = el('div', 'box'), size = el('div', 'size'), hint = el('div', 'hint', 'Drag to select an area · Esc to cancel');
    box.hidden = size.hidden = true;
    r.append(layer, box, size, hint);
    let start = null;
    const end = () => { removeEventListener('keydown', key, true); layer.remove(); box.remove(); size.remove(); hint.remove(); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); clearUi(); } };
    addEventListener('keydown', key, true);
    const rectOf = (e) => ({ x: Math.min(start.x, e.clientX), y: Math.min(start.y, e.clientY), w: Math.abs(e.clientX - start.x), h: Math.abs(e.clientY - start.y) });
    layer.addEventListener('pointerdown', (e) => { start = { x: e.clientX, y: e.clientY }; layer.setPointerCapture(e.pointerId); hint.hidden = true; });
    layer.addEventListener('pointermove', (e) => {
      if (!start) return;
      const q = rectOf(e);
      Object.assign(box.style, { left: q.x + 'px', top: q.y + 'px', width: q.w + 'px', height: q.h + 'px' });
      size.textContent = `${Math.round(q.w)} × ${Math.round(q.h)}`;
      Object.assign(size.style, { left: q.x + 'px', top: Math.max(0, q.y - 26) + 'px' });
      box.hidden = size.hidden = false;
    });
    layer.addEventListener('pointerup', (e) => {
      if (!start) return;
      const q = rectOf(e);
      end();
      if (q.w < 8 || q.h < 8) { clearUi(); return; }
      // in page coordinates, so the area can be larger than the window later on
      setTimeout(() => send({ type: 'capture', mode: 'area', rect: { x: q.x + scrollX, y: q.y + scrollY, w: q.w, h: q.h } }), 60);
    });
  }

  // ------------------------------------------------------------ progress pill
  let pill = null;
  function progress(done, total) {
    const r = ui();
    if (!pill) {
      pill = el('div', 'pill', '<b>Scrollshot</b><span class="t"></span><span class="bar"><i></i></span><button type="button">Cancel</button>');
      pill.querySelector('button').addEventListener('click', () => send({ type: 'cancel' }));
      r.append(pill);
    }
    pill.hidden = false;
    pill.querySelector('.t').textContent = total > 1 ? `${done} / ${total}` : 'Saving…';
    pill.querySelector('i').style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
  }
  function message(text, isErr) {
    const r = ui();
    const m = el('div', 'hint' + (isErr ? ' err' : ''));
    m.textContent = text;
    r.append(m);
    setTimeout(() => { m.remove(); if (!pill) clearUi(); }, isErr ? 6000 : 2500);
  }

  // ------------------------------------------------------------ preparing the page
  let job = null; // what prepare() changed, to put back

  const scrollable = (e, cs) => /(auto|scroll|overlay)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 20;

  // The thing that scrolls: the page itself, or (in app-like pages) the biggest scrolling box.
  function findScroller() {
    const doc = document.scrollingElement || document.documentElement;
    if (doc.scrollHeight > innerHeight + 20 || doc.scrollWidth > innerWidth + 20) return null;
    let best = null, area = 0;
    for (const e of document.querySelectorAll('body *')) {
      if (e.clientHeight < 100 || e.clientWidth < 100) continue;
      const cs = getComputedStyle(e);
      if (!scrollable(e, cs)) continue;
      const r = e.getBoundingClientRect();
      const a = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
      if (a > area) { area = a; best = e; }
    }
    return area > innerWidth * innerHeight * 0.25 ? best : null;
  }

  function getScroll() {
    return job.el ? { x: job.el.scrollLeft, y: job.el.scrollTop } : { x: scrollX, y: scrollY };
  }
  function setScroll(x, y) {
    if (job.el) job.el.scrollTo({ left: x, top: y, behavior: 'instant' });
    else scrollTo({ left: x, top: y, behavior: 'instant' });
  }

  function clipOf() {
    if (!job.el) {
      const d = document.scrollingElement || document.documentElement;
      return { x: 0, y: 0, w: d.clientWidth || innerWidth, h: Math.min(d.clientHeight || innerHeight, innerHeight) };
    }
    const r = job.el.getBoundingClientRect(), e = job.el;
    const x = Math.max(0, r.left + e.clientLeft), y = Math.max(0, r.top + e.clientTop);
    return { x, y, w: Math.min(e.clientWidth, innerWidth - x), h: Math.min(e.clientHeight, innerHeight - y) };
  }

  const WORD_LIMIT = 150000, LINK_LIMIT = 5000;
  // Every word with its position, for the searchable PDF; links with theirs, for clickable PDFs.
  function collect(rect, clip, base, wantText, wantLinks) {
    const toC = (r) => [r.left - clip.x + base.x - rect.x, r.top - clip.y + base.y - rect.y, r.width, r.height];
    const inside = (c) => c[2] > 0 && c[3] > 0 && c[0] + c[2] > 0 && c[1] + c[3] > 0 && c[0] < rect.w && c[1] < rect.h;
    const r2 = (n) => Math.round(n * 10) / 10;
    const text = [], links = [];
    const t0 = performance.now();
    const skipFixed = (n) => job.fixed.some((f) => f.el.contains(n));
    if (wantText) {
      const scope = job.el || document.body;
      const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (!n.data.trim() || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(n.parentNode?.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      const range = document.createRange();
      let n;
      while ((n = walk.nextNode()) && text.length < WORD_LIMIT && performance.now() - t0 < 5000) {
        const p = n.parentElement;
        if (!p || p.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false || skipFixed(p)) continue;
        for (const m of n.data.matchAll(/\S+/g)) {
          range.setStart(n, m.index);
          range.setEnd(n, m.index + m[0].length);
          const b = range.getClientRects()[0];
          if (!b) continue;
          const c = toC(b);
          if (inside(c)) text.push([...c.map(r2), m[0]]);
        }
      }
    }
    if (wantLinks) {
      for (const a of document.querySelectorAll('a[href], area[href]')) {
        if (links.length >= LINK_LIMIT) break;
        if (!/^(https?|mailto|ftp):/i.test(a.href) || skipFixed(a)) continue;
        for (const b of a.getClientRects()) {
          const c = toC(b);
          if (inside(c)) links.push([...c.map(r2), a.href]);
        }
      }
    }
    return { text, links };
  }

  async function prepare({ mode, rect: area, text: wantText, links: wantLinks }) {
    job = { styles: [], fixed: [], el: mode === 'area' || mode === 'visible' ? null : findScroller() };
    job.start = getScroll();
    // An area is drawn on the screen as it is, so it's cut from one shot of the screen as it is.
    const keepView = mode === 'visible' || mode === 'area';
    if (!keepView) {
      // No scrollbars in the picture, nothing moving between frames.
      const st = document.createElement('style');
      st.textContent = `html, body { scrollbar-width: none !important; } ::-webkit-scrollbar { display: none !important; }
        *, *::before, *::after { animation-play-state: paused !important; transition: none !important; scroll-behavior: auto !important; caret-color: transparent !important; }`;
      document.documentElement.append(st);
      job.styles.push(st);
      // Sticky elements stay where they belong in the page; fixed ones are photographed once.
      for (const e of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(e);
        if (cs.position === 'sticky') {
          // In the flow where it belongs; its top/bottom would otherwise push it out of place.
          job.sticky ??= [];
          for (const k of ['position', 'top', 'bottom']) job.sticky.push([e, k, e.style.getPropertyValue(k), e.style.getPropertyPriority(k)]);
          e.style.setProperty('position', 'relative', 'important');
          e.style.setProperty('top', 'auto', 'important');
          e.style.setProperty('bottom', 'auto', 'important');
        } else if (cs.position === 'fixed' && e !== host) {
          const r = e.getBoundingClientRect();
          if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || cs.display === 'none') continue;
          const where = r.top <= innerHeight * 0.25 && r.bottom < innerHeight * 0.6 ? 'top' : r.bottom >= innerHeight * 0.75 && r.top > innerHeight * 0.4 ? 'bottom' : 'other';
          job.fixed.push({ el: e, where, vis: e.style.getPropertyValue('visibility'), pri: e.style.getPropertyPriority('visibility') });
        }
      }
      await frame();
    }
    const clip = clipOf();
    const d = document.scrollingElement || document.documentElement;
    const full = job.el ? { w: job.el.scrollWidth, h: job.el.scrollHeight } : { w: Math.max(d.scrollWidth, clip.w), h: Math.max(d.scrollHeight, document.body?.scrollHeight || 0, clip.h) };
    const MAX_H = 120000;
    let rect;
    if (mode === 'visible') rect = { x: job.start.x, y: job.start.y, w: clip.w, h: clip.h };
    else if (mode === 'area') { // kept inside the screen
      const x = Math.max(job.start.x, area.x), y = Math.max(job.start.y, area.y);
      rect = { x, y, w: Math.min(area.x + area.w, job.start.x + clip.w) - x, h: Math.min(area.y + area.h, job.start.y + clip.h) - y };
    }
    else rect = { x: 0, y: 0, w: full.w, h: full.h };
    const truncated = rect.h > MAX_H;
    rect.h = Math.min(rect.h, MAX_H);
    // Scroll positions that together cover the area; the last ones stop where the page ends.
    const maxX = Math.max(0, full.w - clip.w), maxY = Math.max(0, full.h - clip.h);
    const steps = (from, len, view, max) => {
      const out = [];
      for (let p = from; ; p += view) { out.push(Math.min(p, max)); if (p + view >= from + len) break; }
      return [...new Set(out)];
    };
    const ys = keepView ? [job.start.y] : steps(rect.y, rect.h, clip.h, maxY);
    const xs = keepView ? [job.start.x] : steps(rect.x, rect.w, clip.w, maxX);
    job.frames = [];
    ys.forEach((y, row) => xs.forEach((x, col) => job.frames.push({ x, y, row, col, lastRow: row === ys.length - 1 })));
    job.mode = mode;
    const { text, links } = collect(rect, clip, job.start, wantText, wantLinks);
    return { rect, clip, frames: job.frames.length, vw: innerWidth, title: document.title, url: location.href, text, links, truncated, zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  }

  function setVis(f, show) {
    if (show) f.el.style.setProperty('visibility', f.vis, f.pri);
    else f.el.style.setProperty('visibility', 'hidden', 'important');
  }

  async function waitImages(clip, maxMs = 4000) {
    const pending = [...document.images].filter((i) => {
      if (i.complete) return false;
      const r = i.getBoundingClientRect();
      return r.bottom > clip.y && r.top < clip.y + clip.h && r.width > 0;
    });
    if (!pending.length) return;
    await Promise.race([Promise.all(pending.map((i) => i.decode().catch(() => {}))), sleep(maxMs)]);
  }

  async function shoot({ i, pause, wait }) {
    const f = job.frames[i];
    if (job.frames.length > 1 || job.mode === 'whole') {
      for (const x of job.fixed) setVis(x, x.where === 'top' ? f.row === 0 : x.where === 'bottom' ? f.lastRow : i === 0);
      setScroll(f.x, f.y);
    }
    if (pill) pill.hidden = true;
    await frame();
    if (pause) await sleep(pause);
    if (wait) await waitImages(clipOf());
    await frame();
    const s = getScroll();
    return { sx: s.x, sy: s.y, clip: clipOf(), vw: innerWidth };
  }

  function finish() {
    if (!job) return;
    for (const st of job.styles) st.remove();
    for (const [e, k, v, p] of job.sticky || []) { if (v) e.style.setProperty(k, v, p); else e.style.removeProperty(k); }
    for (const f of job.fixed) setVis(f, true);
    for (const f of job.fixed) if (!f.vis) f.el.style.removeProperty('visibility');
    setScroll(job.start.x, job.start.y);
    job = null;
    pill?.remove();
    pill = null;
    clearUi();
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    const run = (p) => { Promise.resolve().then(p).then((v) => reply({ ok: true, ...(v || {}) }), (e) => reply({ ok: false, error: String(e?.message || e) })); return true; };
    switch (msg?.type) {
      case 'chooser': chooser(); return;
      case 'selectArea': selectArea(); return;
      case 'prepare': return run(() => prepare(msg));
      case 'shoot': return run(() => shoot(msg));
      case 'progress': progress(msg.done, msg.total); return;
      case 'finish': finish(); return run(() => {});
      case 'message': message(msg.text, msg.error); return;
    }
  });
})();
