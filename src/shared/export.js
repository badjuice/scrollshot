/* Turns a capture into files: PNG, JPEG or PDF, with evidence details when asked. Works in pages and
   in the background alike (no page elements needed). */
(function () {
  'use strict';
  const enc = new TextEncoder();

  // ------------------------------------------------------------ SHA-256, fed in pieces
  // (pictures can be hundreds of megabytes; the browser's own one needs everything at once)
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  class Sha256 {
    constructor() { this.h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]); this.buf = new Uint8Array(64); this.n = 0; this.len = 0; this.w = new Uint32Array(64); }
    block(b, o) {
      const w = this.w, h = this.h;
      for (let i = 0; i < 16; i++) w[i] = (b[o + i * 4] << 24) | (b[o + i * 4 + 1] << 16) | (b[o + i * 4 + 2] << 8) | b[o + i * 4 + 3];
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], c = w[i - 2];
        w[i] = (((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)) + w[i - 7] + (((c >>> 17) | (c << 15)) ^ ((c >>> 19) | (c << 13)) ^ (c >>> 10)) + w[i - 16];
      }
      let [A, B, C, D, E, F, G, H] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (H + (((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7))) + ((E & F) ^ (~E & G)) + K[i] + w[i]) | 0;
        const t2 = ((((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10))) + ((A & B) ^ (A & C) ^ (B & C))) | 0;
        H = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0;
      }
      h[0] += A; h[1] += B; h[2] += C; h[3] += D; h[4] += E; h[5] += F; h[6] += G; h[7] += H;
    }
    update(d) {
      let i = 0;
      this.len += d.length;
      if (this.n) { while (this.n < 64 && i < d.length) this.buf[this.n++] = d[i++]; if (this.n === 64) { this.block(this.buf, 0); this.n = 0; } }
      for (; i + 64 <= d.length; i += 64) this.block(d, i);
      while (i < d.length) this.buf[this.n++] = d[i++];
      return this;
    }
    hex() {
      const bits = this.len * 8;
      const pad = new Uint8Array(((this.n < 56 ? 56 : 120) - this.n) + 8);
      pad[0] = 0x80;
      const v = new DataView(pad.buffer);
      v.setUint32(pad.length - 8, Math.floor(bits / 2 ** 32));
      v.setUint32(pad.length - 4, bits >>> 0);
      this.update(pad);
      return [...this.h].map((x) => x.toString(16).padStart(8, '0')).join('');
    }
  }

  // Hash of the RGBA pixels of a region, read a slice at a time.
  function hashPixels(g, x, y, w, h, sha = new Sha256()) {
    const step = Math.max(1, Math.floor(8e6 / (w * 4)));
    for (let r = 0; r < h; r += step) sha.update(new Uint8Array(g.getImageData(x, y + r, w, Math.min(step, h - r)).data.buffer));
    return sha;
  }

  // ------------------------------------------------------------ pictures

  const bitmaps = (cap) => Promise.all(cap.parts.map((p) => createImageBitmap(p.blob)));

  function canvasOf(w, h) {
    const c = new OffscreenCanvas(w, h);
    return { c, g: c.getContext('2d', { willReadFrequently: true }) };
  }

  // Draw rows y0..y1 of the whole capture (which may span parts).
  function region(bmps, cap, y0, y1) {
    const W = cap.parts[0].w, { c, g } = canvasOf(W, y1 - y0);
    let top = 0;
    cap.parts.forEach((p, i) => {
      if (top + p.h > y0 && top < y1) g.drawImage(bmps[i], 0, top - y0);
      top += p.h;
    });
    return { c, g };
  }

  function facts(cap, sha) {
    return {
      Address: cap.url || '(none)',
      Captured: SS.longTime(cap.time, cap.zone),
      'SHA-256': sha,
    };
  }

  // The evidence band: what, when, and the checksum, in plain letters under the picture.
  function drawBand(g, y, W, s, f, note) {
    const h = bandHeight(s);
    g.fillStyle = '#f4f4f5';
    g.fillRect(0, y, W, h);
    g.fillStyle = '#d4d4d8';
    g.fillRect(0, y, W, Math.max(1, Math.round(s)));
    g.fillStyle = '#18181b';
    g.textBaseline = 'top';
    let ty = y + 10 * s;
    for (const [k, v] of Object.entries(f)) {
      g.font = `600 ${12 * s}px system-ui, "Segoe UI", Arial, sans-serif`;
      g.fillText(k, 12 * s, ty);
      g.font = `${12 * s}px Consolas, "Courier New", monospace`;
      g.fillText(String(v).slice(0, 400), 92 * s, ty);
      ty += 18 * s;
    }
    if (note) { g.font = `${11 * s}px system-ui, Arial, sans-serif`; g.fillStyle = '#52525b'; g.fillText(note, 12 * s, ty + 2 * s); }
  }
  const bandHeight = (s) => Math.round(84 * s);

  // ------------------------------------------------------------ PNG text (facts written into the file)

  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  async function pngWithText(blob, entries) {
    const b = new Uint8Array(await blob.arrayBuffer());
    const chunks = Object.entries(entries).map(([k, v]) => {
      const val = enc.encode(String(v));
      // iTXt: keyword\0 compression(0) method(0) lang\0 translated\0 text (UTF-8)
      const it = new Uint8Array([...enc.encode(k), 0, 0, 0, 0, 0, ...val]);
      const out = new Uint8Array(12 + it.length);
      const v8 = new DataView(out.buffer);
      v8.setUint32(0, it.length);
      out.set(enc.encode('iTXt'), 4);
      out.set(it, 8);
      v8.setUint32(8 + it.length, crc32(out.subarray(4, 8 + it.length)));
      return out;
    });
    const at = 8 + 25; // right after IHDR
    return new Blob([b.subarray(0, at), ...chunks, b.subarray(at)], { type: 'image/png' });
  }
  function readPngText(b) {
    const out = {}, v = new DataView(b.buffer, b.byteOffset);
    for (let p = 8; p + 8 <= b.length;) {
      const n = v.getUint32(p), type = String.fromCharCode(...b.subarray(p + 4, p + 8));
      if (type === 'iTXt' || type === 'tEXt') {
        const d = b.subarray(p + 8, p + 8 + n), z = d.indexOf(0), key = new TextDecoder().decode(d.subarray(0, z));
        let rest = d.subarray(z + 1);
        if (type === 'iTXt') { rest = rest.subarray(2); rest = rest.subarray(rest.indexOf(0) + 1); rest = rest.subarray(rest.indexOf(0) + 1); }
        out[key] = new TextDecoder().decode(rest);
      }
      if (type === 'IEND') break;
      p += 12 + n;
    }
    return out;
  }

  // ------------------------------------------------------------ images

  /** One file per part (very tall captures come in parts). */
  async function exportImages(cap, type, settings) {
    const evidence = settings.evidence, lossless = evidence || type === 'png';
    const base = SS.baseName(cap), bmps = await bitmaps(cap), files = [];
    const s = cap.scale || 1;
    for (let i = 0; i < cap.parts.length; i++) {
      const p = cap.parts[i], extra = evidence ? bandHeight(s) : 0;
      const { c, g } = canvasOf(p.w, p.h + extra);
      g.fillStyle = '#fff';
      g.fillRect(0, 0, p.w, p.h + extra);
      g.drawImage(bmps[i], 0, 0);
      let blob, f;
      if (evidence) {
        const sha = hashPixels(g, 0, 0, p.w, p.h).hex();
        f = facts(cap, sha);
        drawBand(g, p.h, p.w, s, f, `Scrollshot evidence${cap.parts.length > 1 ? ` · part ${i + 1} of ${cap.parts.length}` : ''} · the checksum covers the ${p.w} × ${p.h} pixels above this band`);
      }
      blob = await c.convertToBlob(lossless ? { type: 'image/png' } : { type: 'image/jpeg', quality: settings.jpegQuality / 100 });
      if (evidence) blob = await pngWithText(blob, { 'Scrollshot-Address': f.Address, 'Scrollshot-Captured': f.Captured, 'Scrollshot-SHA256': f['SHA-256'], 'Scrollshot-Pixels': `0,0,${p.w},${p.h}` });
      const suffix = cap.parts.length > 1 ? `_part${i + 1}` : '';
      files.push({ blob, name: `${base}${suffix}.${lossless ? 'png' : 'jpg'}` });
    }
    bmps.forEach((b) => b.close());
    return files;
  }

  /** Check a saved evidence PNG: are the pixels still the ones that were captured? */
  async function verifyPng(file) {
    const b = new Uint8Array(await file.arrayBuffer());
    const t = readPngText(b);
    if (!t['Scrollshot-SHA256']) return { ok: false, reason: 'This file has no Scrollshot evidence details.' };
    const [x, y, w, h] = (t['Scrollshot-Pixels'] || '').split(',').map(Number);
    const bmp = await createImageBitmap(new Blob([b], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const { g } = canvasOf(w, h);
    g.drawImage(bmp, -x, -y);
    bmp.close();
    const actual = hashPixels(g, 0, 0, w, h).hex();
    return { ok: actual === t['Scrollshot-SHA256'], expected: t['Scrollshot-SHA256'], actual, address: t['Scrollshot-Address'], captured: t['Scrollshot-Captured'] };
  }

  // ------------------------------------------------------------ PDF

  const PAPER = { letter: [612, 792], legal: [612, 1008], a4: [595.28, 841.89] };
  const MAX_PT = 14400; // the tallest page PDF readers accept (200 inches)
  const num = (n) => (Math.round(n * 100) / 100).toString();

  // Built-in PDF fonts only know "WinAnsi" (Latin) letters.
  const WIN = { 8364: 128, 8218: 130, 402: 131, 8222: 132, 8230: 133, 8224: 134, 8225: 135, 710: 136, 8240: 137, 352: 138, 8249: 139, 338: 140, 381: 142, 8216: 145, 8217: 146, 8220: 147, 8221: 148, 8226: 149, 8211: 150, 8212: 151, 732: 152, 8482: 153, 353: 154, 8250: 155, 339: 156, 382: 158, 376: 159 };
  function winAnsi(s, lossy) {
    const out = [];
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) out.push(c);
      else if (WIN[c]) out.push(WIN[c]);
      else if (lossy) out.push(63);
      else return null;
    }
    return out;
  }
  const pdfStr = (bytes) => '(' + bytes.map((c) => (c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 32 || c > 126 ? '\\' + c.toString(8).padStart(3, '0') : String.fromCharCode(c))).join('') + ')';
  const pdfText = (s) => { // any text, as UTF-16 (for the document's title and details)
    let h = 'FEFF';
    for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0');
    return `<${h}>`;
  };
  function pdfDate(t) {
    const d = new Date(t), o = -d.getTimezoneOffset(), p = (n) => String(Math.abs(n)).padStart(2, '0');
    return `(D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${o >= 0 ? '+' : '-'}${p(Math.floor(Math.abs(o) / 60))}'${p(Math.abs(o) % 60)}')`;
  }

  async function deflate(bytes) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  }

  class PdfWriter {
    constructor() { this.objs = []; }
    reserve() { this.objs.push(null); return this.objs.length; }
    set(n, dict, stream) { this.objs[n - 1] = { dict, stream }; return n; }
    add(dict, stream) { return this.set(this.reserve(), dict, stream); }
    build(root, info) {
      const parts = [], offsets = [];
      let at = 0;
      const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); at += b.length; };
      push('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'.replace(/[\x80-\xff]/g, '~'));
      this.objs.forEach((o, i) => {
        offsets.push(at);
        if (o.stream) {
          push(`${i + 1} 0 obj\n<<${o.dict.replace(/^<</, '')} /Length ${o.stream.length}>>\nstream\n`);
          push(o.stream);
          push('\nendstream\nendobj\n');
        } else push(`${i + 1} 0 obj\n${o.dict}\nendobj\n`);
      });
      const xref = at;
      push(`xref\n0 ${this.objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`);
      push(`trailer\n<</Size ${this.objs.length + 1} /Root ${root} 0 R /Info ${info} 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
      return new Blob(parts, { type: 'application/pdf' });
    }
  }

  // Where to end a page: at a gap between lines (a band of rows that are all one colour) just
  // above the natural break, so lines of text aren't cut in half.
  function gapNear(bmps, cap, yStart, yBreak, s) {
    const win = Math.min(Math.round((yBreak - yStart) * 0.2), Math.round(400 * s));
    if (win < 8) return yBreak;
    const top = yBreak - win, { g } = region(bmps, cap, top, yBreak);
    const W = cap.parts[0].w, px = g.getImageData(0, 0, W, win).data;
    const need = Math.max(3, Math.round(4 * s)), step = Math.max(1, Math.floor(W / 400));
    let run = 0;
    for (let r = win - 1; r >= 0; r--) {
      const o = r * W * 4, R = px[o], G = px[o + 1], B = px[o + 2];
      let flat = true;
      for (let x = 0; x < W; x += step) {
        const q = o + x * 4;
        if (Math.abs(px[q] - R) > 10 || Math.abs(px[q + 1] - G) > 10 || Math.abs(px[q + 2] - B) > 10) { flat = false; break; }
      }
      run = flat ? run + 1 : 0;
      if (run >= need) return top + r + Math.floor(need / 2);
    }
    return yBreak;
  }

  let measurer = null;
  function textWidth(s) { // width of a word in Helvetica (Arial has the same widths), per 1 pt of size
    measurer ??= new OffscreenCanvas(1, 1).getContext('2d');
    measurer.font = '100px Helvetica, Arial, sans-serif';
    return measurer.measureText(s).width / 100 || s.length * 0.5;
  }

  async function exportPdf(cap, settings) {
    const s = cap.scale || 1, W = cap.parts[0].w, H = cap.parts.reduce((n, p) => n + p.h, 0);
    const bmps = await bitmaps(cap), pdf = new PdfWriter();
    const lossless = settings.evidence;
    const full = settings.paper === 'full' || !PAPER[settings.paper];
    const margin = full ? 0 : 28;
    // Page 1 can start with a band: the address and time, or the evidence details.
    let sha = null;
    if (settings.evidence) {
      const h = new Sha256();
      for (let i = 0, top = 0; i < cap.parts.length; top += cap.parts[i].h, i++) {
        const { g } = canvasOf(W, cap.parts[i].h);
        g.drawImage(bmps[i], 0, 0);
        hashPixels(g, 0, 0, W, cap.parts[i].h, h);
      }
      sha = h.hex();
    }
    const bandLines = settings.evidence ? [['Address', cap.url], ['Captured', SS.longTime(cap.time, cap.zone)], ['SHA-256', sha]] : settings.stamp ? [['', `${cap.url}   ·   ${SS.longTime(cap.time, cap.zone)}`]] : [];
    const band = bandLines.length ? 10 + bandLines.length * 12 : 0;

    const pagesId = pdf.reserve(), font = pdf.add('<</Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding>>');
    const mono = pdf.add('<</Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding>>');
    const kids = [];
    const k = full ? 0.75 / s : (PAPER[settings.paper][0] - 2 * margin) / W; // points per picture pixel
    const words = settings.searchable ? cap.text || [] : [], links = settings.pdfLinks ? cap.links || [] : [];
    let y = 0, first = true;
    while (y < H) {
      const pw = full ? W * k : PAPER[settings.paper][0];
      const room = (full ? MAX_PT : PAPER[settings.paper][1] - 2 * margin) - (first ? band : 0);
      let y1 = Math.min(H, y + Math.floor(room / k));
      if (y1 < H && settings.smartSplit) y1 = gapNear(bmps, cap, y, y1, s);
      const sliceH = y1 - y;
      const ph = full ? sliceH * k + (first ? band : 0) : PAPER[settings.paper][1];
      // the picture
      const { c, g } = region(bmps, cap, y, y1);
      let img;
      if (lossless) {
        const rgba = g.getImageData(0, 0, W, sliceH).data, rgb = new Uint8Array(W * sliceH * 3);
        for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
        img = pdf.add(`<</Type /XObject /Subtype /Image /Width ${W} /Height ${sliceH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, await deflate(rgb));
      } else {
        const jpg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: settings.jpegQuality / 100 })).arrayBuffer());
        img = pdf.add(`<</Type /XObject /Subtype /Image /Width ${W} /Height ${sliceH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, jpg);
      }
      c.width = c.height = 1;
      const top = ph - margin - (first ? band : 0); // picture's top edge, from the page bottom
      let ops = `q ${num(W * k)} 0 0 ${num(sliceH * k)} ${num(margin)} ${num(top - sliceH * k)} cm /Im0 Do Q\n`;
      // the band
      if (first && band) {
        ops += `q 0.96 0.96 0.96 rg ${num(margin)} ${num(ph - margin - band)} ${num(pw - 2 * margin)} ${num(band)} re f Q\n`;
        bandLines.forEach(([label, text], i) => {
          const by = ph - margin - 12 - i * 12;
          if (label) ops += `BT 0.1 0.1 0.1 rg /F1 8 Tf ${num(margin + 8)} ${num(by)} Td ${pdfStr(winAnsi(label, true))} Tj ET\n`;
          ops += `BT 0.2 0.2 0.2 rg /${label === 'SHA-256' ? 'F2' : 'F1'} 8 Tf ${num(margin + (label ? 60 : 8))} ${num(by)} Td ${pdfStr(winAnsi(String(text).slice(0, 300), true))} Tj ET\n`;
        });
      }
      // the words, invisible, over the picture, so the text can be searched and copied
      const toPt = (cx, cy) => [margin + cx * s * k, top - (cy * s - y) * k];
      if (words.length) {
        ops += 'BT 3 Tr\n';
        for (const [wx, wy, ww, wh, str] of words) {
          const py = wy * s;
          if (py < y || py >= y1) continue;
          const bytes = winAnsi(str);
          if (!bytes) continue;
          const size = Math.max(1, wh * s * k * 0.78);
          const [px, pyt] = toPt(wx, wy + wh * 0.8);
          const natural = textWidth(str) * size;
          ops += `/F1 ${num(size)} Tf ${num(Math.max(1, Math.min(500, (ww * s * k / natural) * 100)))} Tz 1 0 0 1 ${num(px)} ${num(pyt)} Tm ${pdfStr(bytes)} Tj\n`;
        }
        ops += 'ET\n';
      }
      // clickable links
      const annots = [];
      for (const [lx, ly, lw, lh, href] of links) {
        const a = ly * s, b = (ly + lh) * s;
        if (b <= y || a >= y1) continue;
        const [x0, yTop] = toPt(lx, Math.max(ly, y / s)), [x1, yBot] = toPt(lx + lw, Math.min(ly + lh, y1 / s));
        const uri = winAnsi(href, true);
        annots.push(pdf.add(`<</Type /Annot /Subtype /Link /Rect [${num(x0)} ${num(yBot)} ${num(x1)} ${num(yTop)}] /Border [0 0 0] /A <</S /URI /URI ${pdfStr(uri)}>>>>`));
      }
      const content = pdf.add('<<', enc.encode(ops));
      kids.push(pdf.add(`<</Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(pw)} ${num(ph)}] /Resources <</XObject <</Im0 ${img} 0 R>> /Font <</F1 ${font} 0 R /F2 ${mono} 0 R>>>> /Contents ${content} 0 R${annots.length ? ` /Annots [${annots.map((a) => a + ' 0 R').join(' ')}]` : ''}>>`));
      y = y1;
      first = false;
    }
    bmps.forEach((b) => b.close());
    pdf.set(pagesId, `<</Type /Pages /Kids [${kids.map((x) => x + ' 0 R').join(' ')}] /Count ${kids.length}>>`);
    const root = pdf.add(`<</Type /Catalog /Pages ${pagesId} 0 R>>`);
    const subject = sha ? `Captured from ${cap.url} at ${SS.longTime(cap.time, cap.zone)}. SHA-256 of the screenshot's RGBA pixels, top to bottom: ${sha}` : `Captured from ${cap.url}`;
    const info = pdf.add(`<</Title ${pdfText(cap.title || cap.url || 'Screenshot')} /Subject ${pdfText(subject)}${sha ? ` /Keywords ${pdfText('sha256:' + sha)}` : ''} /Producer ${pdfText('Scrollshot ' + chrome.runtime.getManifest().version)} /CreationDate ${pdfDate(cap.time)}>>`);
    return [{ blob: pdf.build(root, info), name: `${SS.baseName(cap)}.pdf` }];
  }

  /** The file(s) for a capture in the chosen type. Evidence mode keeps everything lossless. */
  async function exportAs(cap, type, settings) {
    if (type === 'pdf') return exportPdf(cap, settings);
    return exportImages(cap, settings.evidence ? 'png' : type, settings);
  }

  /** One picture for the clipboard: the parts joined, made smaller if it's too big to paste. */
  async function forClipboard(cap, shrink) {
    const W = cap.parts[0].w, H = cap.parts.reduce((n, p) => n + p.h, 0);
    let f = Math.min(1, 32000 / H);
    if (shrink) f = Math.min(f, Math.sqrt(25e6 / (W * H)));
    const bmps = await bitmaps(cap);
    const { c, g } = canvasOf(Math.max(1, Math.floor(W * f)), Math.max(1, Math.floor(H * f)));
    let top = 0;
    cap.parts.forEach((p, i) => { g.drawImage(bmps[i], 0, top * f, p.w * f, p.h * f); top += p.h; });
    bmps.forEach((b) => b.close());
    return { blob: await c.convertToBlob({ type: 'image/png' }), shrunk: f < 1 };
  }

  globalThis.SS = Object.assign(globalThis.SS || {}, { exportAs, exportImages, exportPdf, forClipboard, verifyPng, Sha256, readPngText });
})();
