/* Puts the screenshots taken while scrolling together into one picture. Very tall pages are split
   into parts, because browsers can't make a picture taller than about 32,000 pixels. */
(function () {
  'use strict';
  const MAX_SIDE = 16384; // widest picture made; wider pages are scaled down
  const MAX_PART_H = 30000;
  const MAX_PART_AREA = 80e6; // pixels per part: keeps memory in check

  class Stitcher {
    /** rect: the area to capture, in CSS pixels of the scrolled content */
    constructor(rect) { this.rect = rect; this.parts = null; }

    setup(scale) {
      this.scale = Math.min(scale, MAX_SIDE / this.rect.w);
      this.W = Math.max(1, Math.round(this.rect.w * this.scale));
      this.H = Math.max(1, Math.round(this.rect.h * this.scale));
      const partH = Math.min(MAX_PART_H, Math.floor(MAX_PART_AREA / this.W));
      this.parts = [];
      for (let y = 0; y < this.H; y += partH) {
        const h = Math.min(partH, this.H - y);
        const c = new OffscreenCanvas(this.W, h);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, this.W, h);
        this.parts.push({ y, h, c, g });
      }
    }

    /** blob: one screenshot of the window; f: {sx, sy} the scroll position it shows, clip: the part
        of the window that shows the scrolled content, vw: the window's width in CSS pixels */
    async add(blob, { sx, sy, clip, vw }) {
      const bmp = await createImageBitmap(blob);
      const src = bmp.width / vw; // screenshot pixels per CSS pixel
      if (!this.parts) this.setup(src);
      const k = this.scale, r = this.rect;
      // Whole output pixels, with the matching (fractional) part of the screenshot, so nothing is left blank between frames.
      const fx = (sx - r.x) * k, fy = (sy - r.y) * k;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.ceil(fx + clip.w * k), y1 = Math.ceil(fy + clip.h * k);
      const sxp = (clip.x + (x0 - fx) / k) * src, syp = (clip.y + (y0 - fy) / k) * src;
      const sw = ((x1 - x0) / k) * src, sh = ((y1 - y0) / k) * src;
      for (const p of this.parts) {
        if (y1 <= p.y || y0 >= p.y + p.h) continue;
        p.g.drawImage(bmp, sxp, syp, sw, sh, x0, y0 - p.y, x1 - x0, y1 - y0);
      }
      bmp.close();
    }

    async finish() {
      const parts = [];
      for (const p of this.parts) {
        parts.push({ blob: await p.c.convertToBlob({ type: 'image/png' }), w: this.W, h: p.h });
        p.c.width = p.c.height = 1; // let the memory go
      }
      // A small picture for the captures list: the top of the page
      const th = new OffscreenCanvas(360, Math.min(480, Math.round((360 / this.W) * this.H)) || 1);
      const first = this.parts[0];
      const tg = th.getContext('2d');
      const bmp = await createImageBitmap(parts[0].blob, 0, 0, this.W, Math.min(first.h, Math.round(th.height * (this.W / 360))));
      tg.drawImage(bmp, 0, 0, th.width, th.height);
      bmp.close();
      return { parts, scale: this.scale, thumb: await th.convertToBlob({ type: 'image/jpeg', quality: 0.8 }) };
    }
  }

  globalThis.SS = Object.assign(globalThis.SS || {}, { Stitcher });
})();
