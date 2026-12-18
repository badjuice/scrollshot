'use strict';
/* The annotation editor. Shapes are kept in the screenshot's own pixels and drawn on a canvas laid
   over the picture; nothing touches the picture until Save, which draws them in for good. */
const $ = (id) => document.getElementById(id);
const id = decodeURIComponent(location.hash.slice(1));
const COLORS = ['#ef4444', '#f59e0b', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#111827', '#ffffff'];
const KEYS = { c: 'crop', r: 'rect', e: 'ellipse', a: 'arrow', l: 'line', p: 'pen', h: 'hl', t: 'text', n: 'step', b: 'blur' };

let cap, imgs = [], W = 0, H = 0, S = 1; // S: picture pixels per CSS pixel when captured
let zoom = 1, fit = true;
let tool = localStorage.getItem('tool') || 'rect', color = localStorage.getItem('color') || COLORS[0], width = +(localStorage.getItem('width') || 4);
let state = { shapes: [], crop: null }, past = [], future = [], draft = null, dirty = false;

const view = $('view'), ink = $('ink'), paper = $('paper'), g = ink.getContext('2d');
const resultUrl = () => `../result/result.html#${encodeURIComponent(id)}`;

// ------------------------------------------------------------------ loading

async function load() {
  cap = await SS.DB.get(id);
  if (!cap) { document.body.textContent = 'This screenshot was deleted.'; return; }
  document.title = `Edit: ${cap.title || 'Screenshot'} · Scrollshot`;
  S = cap.scale || 1;
  W = cap.parts[0].w;
  H = cap.parts.reduce((n, p) => n + p.h, 0);
  paper.textContent = '';
  imgs.forEach((i) => URL.revokeObjectURL(i.src));
  let top = 0;
  imgs = await Promise.all(cap.parts.map(async (p) => {
    const i = new Image();
    i.src = URL.createObjectURL(p.blob);
    i.dataset.top = top;
    top += p.h;
    await i.decode().catch(() => {});
    paper.append(i);
    return i;
  }));
  $('restore').hidden = !cap.original;
  layout();
}

function layout() {
  const avail = view.clientWidth - 48;
  zoom = fit ? Math.min(1 / S, avail / W) : 1 / (devicePixelRatio || 1);
  zoom = Math.max(zoom, 0.02);
  paper.style.width = W * zoom + 'px';
  paper.style.height = H * zoom + 'px';
  paper.style.marginTop = paper.style.marginBottom = fit ? '24px' : '0';
  for (const i of imgs) {
    i.style.top = i.dataset.top * zoom + 'px';
    i.style.width = i.naturalWidth * zoom + 'px';
    i.style.height = i.naturalHeight * zoom + 'px';
  }
  $('zoom').textContent = fit ? 'Fit' : '100%';
  const dpr = devicePixelRatio || 1;
  ink.width = Math.round(view.clientWidth * dpr);
  ink.height = Math.round(view.clientHeight * dpr);
  ink.style.width = view.clientWidth + 'px';
  ink.style.height = view.clientHeight + 'px';
  ink.style.marginBottom = -view.clientHeight + 'px';
  draw();
}

// ------------------------------------------------------------------ drawing shapes (shared by screen and save)

const font = (s) => `700 ${s.size}px system-ui, "Segoe UI", Arial, sans-serif`;

function pixelate(ctx, source, x, y, w, h, blk) {
  // Blocks line up with the whole picture's grid, so a blur across two parts has no seam.
  const x0 = Math.floor(x / blk) * blk, y0 = Math.floor(y / blk) * blk;
  const x1 = Math.ceil((x + w) / blk) * blk, y1 = Math.ceil((y + h) / blk) * blk;
  const cw = Math.max(1, (x1 - x0) / blk), ch = Math.max(1, (y1 - y0) / blk);
  const tiny = new OffscreenCanvas(cw, ch), tg = tiny.getContext('2d');
  tg.imageSmoothingQuality = 'high';
  source(tg, x0, y0, x1 - x0, y1 - y0, cw, ch);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tiny, 0, 0, cw, ch, x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

const norm = (s) => ({ x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), w: Math.abs(s.x2 - s.x1), h: Math.abs(s.y2 - s.y1) });

/** source(tinyCtx, x, y, w, h, tw, th): copy picture area x,y,w,h scaled into the tiny canvas */
function drawShape(ctx, s, source) {
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.lineCap = ctx.lineJoin = 'round';
  const r = norm(s);
  switch (s.t) {
    case 'rect': ctx.strokeRect(r.x, r.y, r.w, r.h); break;
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'line': case 'arrow': {
      ctx.beginPath();
      const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1), head = Math.max(10 * S, s.width * 3.2);
      const ex = s.t === 'arrow' ? s.x2 - Math.cos(ang) * head * 0.6 : s.x2, ey = s.t === 'arrow' ? s.y2 - Math.sin(ang) * head * 0.6 : s.y2;
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      if (s.t === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(s.x2, s.y2);
        ctx.lineTo(s.x2 - head * Math.cos(ang - 0.45), s.y2 - head * Math.sin(ang - 0.45));
        ctx.lineTo(s.x2 - head * Math.cos(ang + 0.45), s.y2 - head * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'pen': case 'hl': {
      if (s.t === 'hl') { ctx.globalAlpha = 0.45; ctx.globalCompositeOperation = 'multiply'; ctx.lineCap = 'square'; ctx.lineJoin = 'round'; }
      ctx.beginPath();
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (s.pts.length === 1) ctx.lineTo(s.pts[0][0] + 0.1, s.pts[0][1]);
      ctx.stroke();
      break;
    }
    case 'text': {
      ctx.font = font(s);
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(2, s.size / 7);
      ctx.strokeStyle = isLight(s.color) ? 'rgba(0,0,0,.75)' : 'rgba(255,255,255,.9)';
      s.text.split('\n').forEach((line, i) => {
        ctx.strokeText(line, s.x1, s.y1 + i * s.size * 1.2);
        ctx.fillText(line, s.x1, s.y1 + i * s.size * 1.2);
      });
      break;
    }
    case 'step': {
      const rad = s.size;
      ctx.beginPath();
      ctx.arc(s.x1, s.y1, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, rad / 7);
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = isLight(s.color) ? '#111' : '#fff';
      ctx.font = `800 ${rad * (s.n > 9 ? 1 : 1.15)}px system-ui, "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(s.n), s.x1, s.y1 + rad * 0.06);
      break;
    }
    case 'blur': if (r.w > 0 && r.h > 0 && source) pixelate(ctx, source, r.x, r.y, r.w, r.h, s.size); break;
  }
  ctx.restore();
}
function isLight(hex) {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 170;
}

// Picture area -> tiny canvas, from the <img> parts on screen
function screenSource(tg, x, y, w, h, tw, th) {
  for (const i of imgs) {
    const top = +i.dataset.top;
    if (y + h <= top || y >= top + i.naturalHeight) continue;
    tg.drawImage(i, 0, 0, i.naturalWidth, i.naturalHeight, -x * (tw / w), (top - y) * (th / h), i.naturalWidth * (tw / w), i.naturalHeight * (th / h));
  }
}

function draw() {
  const dpr = devicePixelRatio || 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, ink.width, ink.height);
  const pr = paper.getBoundingClientRect(), ir = ink.getBoundingClientRect();
  g.setTransform(zoom * dpr, 0, 0, zoom * dpr, (pr.left - ir.left) * dpr, (pr.top - ir.top) * dpr);
  const list = draft && draft.t !== 'crop' ? [...state.shapes, draft] : state.shapes;
  for (const s of list) drawShape(g, s, screenSource);
  const crop = draft?.t === 'crop' ? norm(draft) : state.crop;
  if (crop) {
    g.save();
    g.fillStyle = 'rgba(9,9,11,.55)';
    g.beginPath();
    g.rect(-1e5, -1e5, 2e5 + W, 2e5 + H);
    g.rect(crop.x, crop.y, crop.w, crop.h);
    g.fill('evenodd');
    g.strokeStyle = '#fff';
    g.setLineDash([6 / zoom, 4 / zoom]);
    g.lineWidth = 1.5 / zoom;
    g.strokeRect(crop.x, crop.y, crop.w, crop.h);
    g.restore();
  }
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
}

// ------------------------------------------------------------------ history

function commit(next) {
  past.push(state);
  if (past.length > 200) past.shift();
  future = [];
  state = next;
  dirty = true;
  draw();
}
function undo() { if (!past.length) return; future.push(state); state = past.pop(); dirty = true; draw(); }
function redo() { if (!future.length) return; past.push(state); state = future.pop(); dirty = true; draw(); }

// ------------------------------------------------------------------ pointer

function at(e) {
  const pr = paper.getBoundingClientRect();
  return [Math.max(0, Math.min(W, (e.clientX - pr.left) / zoom)), Math.max(0, Math.min(H, (e.clientY - pr.top) / zoom))];
}
const sizeFor = (k) => Math.round(k * S * (width / 4));
const nextStep = () => state.shapes.filter((s) => s.t === 'step').length + 1;

ink.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  finishTyping();
  const [x, y] = at(e);
  if (tool === 'text') { startTyping(x, y); e.preventDefault(); return; }
  if (tool === 'step') { commit({ ...state, shapes: [...state.shapes, { t: 'step', color, x1: x, y1: y, size: sizeFor(13), n: nextStep() }] }); return; }
  ink.setPointerCapture(e.pointerId);
  const w = tool === 'hl' ? width * 4.5 * S : width * S;
  draft = { t: tool, color, width: w, x1: x, y1: y, x2: x, y2: y, pts: [[x, y]], size: Math.max(8, Math.round(10 * S)) };
  draw();
});
ink.addEventListener('pointermove', (e) => {
  if (!draft) return;
  let [x, y] = at(e);
  if (e.shiftKey && (draft.t === 'line' || draft.t === 'arrow')) { // straight: snap to 45°
    const a = Math.round(Math.atan2(y - draft.y1, x - draft.x1) / (Math.PI / 4)) * (Math.PI / 4), d = Math.hypot(x - draft.x1, y - draft.y1);
    x = draft.x1 + Math.cos(a) * d; y = draft.y1 + Math.sin(a) * d;
  } else if (e.shiftKey && (draft.t === 'rect' || draft.t === 'ellipse')) { // square / circle
    const d = Math.max(Math.abs(x - draft.x1), Math.abs(y - draft.y1));
    x = draft.x1 + Math.sign(x - draft.x1 || 1) * d; y = draft.y1 + Math.sign(y - draft.y1 || 1) * d;
  }
  draft.x2 = x; draft.y2 = y;
  if (draft.t === 'pen' || draft.t === 'hl') {
    const [lx, ly] = draft.pts[draft.pts.length - 1];
    if (Math.hypot(x - lx, y - ly) * zoom >= 1.5) draft.pts.push([x, y]);
  }
  draw();
});
const endDraft = () => {
  if (!draft) return;
  const d = draft, r = norm(d);
  draft = null;
  const tiny = d.t === 'pen' || d.t === 'hl' ? false : Math.max(r.w, r.h) * zoom < 4;
  if (tiny) return draw();
  if (d.t === 'crop') return commit({ ...state, crop: r.w * zoom > 8 && r.h * zoom > 8 ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) } : null });
  commit({ ...state, shapes: [...state.shapes, d] });
};
ink.addEventListener('pointerup', endDraft);
ink.addEventListener('pointercancel', () => { draft = null; draw(); });
view.addEventListener('scroll', draw, { passive: true });
addEventListener('resize', layout);

// ------------------------------------------------------------------ text

let typing = null;
function startTyping(x, y) {
  const size = sizeFor(22);
  const t = document.createElement('textarea');
  t.className = 'typing';
  t.rows = 1;
  t.style.color = color;
  t.style.fontSize = size * zoom + 'px';
  const pr = paper.getBoundingClientRect(), vr = view.getBoundingClientRect();
  t.style.left = pr.left - vr.left + view.scrollLeft + x * zoom + 'px';
  t.style.top = pr.top - vr.top + view.scrollTop + y * zoom + 'px';
  const grow = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; t.style.width = 'auto'; t.style.width = Math.max(40, t.scrollWidth + 4) + 'px'; };
  t.addEventListener('input', grow);
  t.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { typing = null; t.remove(); }
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishTyping(); }
  });
  t.addEventListener('blur', () => setTimeout(finishTyping, 0));
  view.append(t);
  typing = { t, x, y, size, color };
  setTimeout(() => t.focus(), 0);
  grow();
}
function finishTyping() {
  if (!typing) return;
  const { t, x, y, size, color: c } = typing;
  typing = null;
  const text = t.value.replace(/\s+$/, '');
  t.remove();
  if (text) commit({ ...state, shapes: [...state.shapes, { t: 'text', color: c, x1: x, y1: y, size, text }] });
}

// ------------------------------------------------------------------ toolbar

function setTool(t) {
  finishTyping();
  tool = t;
  localStorage.setItem('tool', t);
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === t));
  view.className = 'view t-' + t;
  $('style').classList.toggle('off', t === 'crop' || t === 'blur');
}
function setColor(c) {
  color = c;
  localStorage.setItem('color', c);
  let known = false;
  for (const b of $('colors').children) { const on = b.dataset.c === c; known ||= on; b.setAttribute('aria-checked', String(on)); }
  $('color').value = c;
  $('color').parentElement.classList.toggle('on', !known);
  if (typing) typing.t.style.color = c, (typing.color = c);
}
function setWidth(w) {
  width = w;
  localStorage.setItem('width', w);
  for (const b of $('widths').children) b.setAttribute('aria-checked', String(+b.dataset.w === w));
}
for (const c of COLORS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.c = c;
  b.style.background = c;
  b.title = c;
  b.setAttribute('role', 'radio');
  b.addEventListener('click', () => setColor(c));
  $('colors').append(b);
}
$('color').addEventListener('input', () => setColor($('color').value));
$('tools').addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); });
$('widths').addEventListener('click', (e) => { const b = e.target.closest('[data-w]'); if (b) setWidth(+b.dataset.w); });
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('zoom').addEventListener('click', () => { fit = !fit; layout(); });

const leave = () => { location.href = resultUrl(); };
$('cancel').addEventListener('click', () => { if (!dirty || confirm('Leave without saving your changes?')) { dirty = false; leave(); } });
$('back').addEventListener('click', (e) => { e.preventDefault(); $('cancel').click(); });
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); }
  else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); save(); }
  else if (e.key === 'Escape' && draft) { draft = null; draw(); }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && KEYS[k]) setTool(KEYS[k]);
});

// ------------------------------------------------------------------ saving

const MAX_PART_H = 30000, MAX_PART_AREA = 80e6;

async function save() {
  finishTyping();
  if (!dirty) return leave();
  $('save').disabled = true;
  SS.status('Saving…', 'busy');
  try {
    const crop = state.crop || { x: 0, y: 0, w: W, h: H };
    const bmps = await Promise.all(cap.parts.map((p) => createImageBitmap(p.blob)));
    const tops = [];
    cap.parts.reduce((t, p) => (tops.push(t), t + p.h), 0);
    // Picture area -> tiny canvas, from the original parts (for blurs)
    const fileSource = (tg, x, y, w, h, tw, th) => bmps.forEach((b, i) => {
      if (y + h <= tops[i] || y >= tops[i] + b.height) return;
      tg.drawImage(b, 0, 0, b.width, b.height, -x * (tw / w), (tops[i] - y) * (th / h), b.width * (tw / w), b.height * (th / h));
    });
    const partH = Math.min(MAX_PART_H, Math.floor(MAX_PART_AREA / crop.w));
    const parts = [];
    for (let y = 0; y < crop.h; y += partH) {
      const h = Math.min(partH, crop.h - y), c = new OffscreenCanvas(crop.w, h), ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, crop.w, h);
      ctx.translate(-crop.x, -(crop.y + y)); // everything below in whole-picture pixels
      bmps.forEach((b, i) => ctx.drawImage(b, 0, tops[i]));
      for (const s of state.shapes) drawShape(ctx, s, fileSource);
      parts.push({ blob: await c.convertToBlob({ type: 'image/png' }), w: crop.w, h });
    }
    bmps.forEach((b) => b.close());
    // Words and links follow the crop; blurred words are dropped, so hidden details can't be found in a PDF.
    const blurs = state.shapes.filter((s) => s.t === 'blur').map(norm);
    const keep = ([x, y, w, h]) => {
      const px = x * S, py = y * S, pw = w * S, ph = h * S;
      if (blurs.some((b) => px < b.x + b.w && px + pw > b.x && py < b.y + b.h && py + ph > b.y)) return null;
      const nx = (px - crop.x) / S, ny = (py - crop.y) / S;
      return nx + w > 0 && ny + h > 0 && px < crop.x + crop.w && py < crop.y + crop.h ? [nx, ny, w, h] : null;
    };
    const move = (list) => (list || []).map((e) => { const k = keep(e); return k && [...k, e[4]]; }).filter(Boolean);
    // thumbnail
    const tb = await createImageBitmap(parts[0].blob);
    const th = new OffscreenCanvas(360, Math.max(1, Math.min(480, Math.round((360 / crop.w) * crop.h))));
    const tsh = Math.min(tb.height, Math.round(th.height * (crop.w / 360)));
    th.getContext('2d').drawImage(tb, 0, 0, crop.w, tsh, 0, 0, th.width, th.height);
    tb.close();
    const patch = {
      parts, width: crop.w / S, height: crop.h / S, thumb: await th.convertToBlob({ type: 'image/jpeg', quality: 0.8 }),
      text: move(cap.text), links: move(cap.links), edited: true,
    };
    // The capture as first taken is kept once, so it can be brought back.
    if (!cap.original) patch.original = { parts: cap.parts, width: cap.width, height: cap.height, thumb: cap.thumb, text: cap.text, links: cap.links };
    await SS.DB.update(id, patch);
    dirty = false;
    leave();
  } catch (e) {
    SS.status(`Couldn't save: ${e.message}`, 'error');
    $('save').disabled = false;
  }
}
$('save').addEventListener('click', save);

$('restore').addEventListener('click', async () => {
  if (!confirm('Go back to the screenshot as it was captured? Your edits will be gone.')) return;
  const o = cap.original;
  await SS.DB.update(id, { ...o, original: null, edited: false });
  dirty = false;
  leave();
});

setTool(KEYS[tool[0]] === tool || Object.values(KEYS).includes(tool) ? tool : 'rect');
setColor(color);
setWidth([2, 4, 7].includes(width) ? width : 4);
load();
