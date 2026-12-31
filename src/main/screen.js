'use strict';
// Screen capture for screen understanding. The model works with positions from 0 to 1000 over the picture width and height.
const { desktopCapturer, screen } = require('electron');

class ScreenService {
  constructor(getWindow, opts = {}) { this.getWindow = getWindow; this.maxWidth = opts.maxWidth || (() => 1280); }
  displays() { return screen.getAllDisplays().map((d) => ({ width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor), scale: d.scaleFactor, primary: d.id === screen.getPrimaryDisplay().id })); }
  size() { const d = screen.getPrimaryDisplay(); return { w: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor) }; }
  /** marks: [{n,x,y,w,h}] in screen pixels – drawn by the caller; region in 0-1000 crops the picture (zoom). */
  async capture({ hideSoul = true, region = null } = {}) {
    const d = screen.getPrimaryDisplay(), { w: physW, h: physH } = this.size(), win = this.getWindow();
    let restore = null;
    if (hideSoul && win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) { restore = win.getOpacity(); win.setOpacity(0); await new Promise((r) => setTimeout(r, 180)); }
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: physW, height: physH } });
      const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
      if (!src || src.thumbnail.isEmpty()) throw new Error('Der Bildschirm konnte nicht aufgenommen werden.');
      let img = src.thumbnail; const size = img.getSize();
      if (region) { const [x0, y0, x1, y1] = region, X = Math.max(0, Math.round(x0 / 1000 * size.width)), Y = Math.max(0, Math.round(y0 / 1000 * size.height)); img = img.crop({ x: X, y: Y, width: Math.max(16, Math.min(size.width - X, Math.round((x1 - x0) / 1000 * size.width))), height: Math.max(16, Math.min(size.height - Y, Math.round((y1 - y0) / 1000 * size.height))) }); }
      const max = this.maxWidth(); if (img.getSize().width > max) img = img.resize({ width: max, quality: 'best' });
      const out = img.getSize();
      return { base64: img.toJPEG(82).toString('base64'), width: out.width, height: out.height, screenWidth: physW, screenHeight: physH };
    } finally { if (restore !== null && win && !win.isDestroyed()) win.setOpacity(restore); }
  }
  /** Every pixel of the main screen, without Soul's own window: for finding colours and drawing areas. */
  async raw() {
    const d = screen.getPrimaryDisplay(), { w, h } = this.size(), win = this.getWindow(); let restore = null;
    if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) { restore = win.getOpacity(); win.setOpacity(0); await new Promise((r) => setTimeout(r, 180)); }
    try { const l = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: w, height: h } }), s = l.find((x) => String(x.display_id) === String(d.id)) || l[0]; if (!s || s.thumbnail.isEmpty()) return null; const z = s.thumbnail.getSize(1); return z.width === w && z.height === h ? { data: s.thumbnail.toBitmap(), width: w, height: h } : null; }
    finally { if (restore !== null && win && !win.isDestroyed()) win.setOpacity(restore); }
  }
  toScreen(x, y) { const { w, h } = this.size(); return { x: Math.round(Math.max(0, Math.min(1000, x)) / 1000 * (w - 1)), y: Math.round(Math.max(0, Math.min(1000, y)) / 1000 * (h - 1)) }; }
  toRel(x, y) { const { w, h } = this.size(); return [Math.round(x / w * 1000), Math.round(y / h * 1000)]; }
}
module.exports = { ScreenService };
