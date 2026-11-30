'use strict';
// Screen capture for screen understanding + mapping of screenshot coordinates to physical screen pixels.
const { desktopCapturer, screen } = require('electron');

const MAX_W = 1456;

class ScreenService {
  constructor(getWindow) { this.getWindow = getWindow; this.last = null; }
  displays() { return screen.getAllDisplays().map((d) => ({ id: d.id, width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor), scale: d.scaleFactor, primary: d.id === screen.getPrimaryDisplay().id })); }
  async capture(hideSoul = true) {
    const d = screen.getPrimaryDisplay();
    const physW = Math.round(d.size.width * d.scaleFactor), physH = Math.round(d.size.height * d.scaleFactor);
    const win = this.getWindow();
    let restore = null;
    if (hideSoul && win && !win.isDestroyed() && win.isVisible()) { restore = win.getOpacity(); win.setOpacity(0); await new Promise((r) => setTimeout(r, 220)); }
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: physW, height: physH } });
      const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
      if (!src) throw new Error('Kein Bildschirm gefunden');
      let img = src.thumbnail;
      const size = img.getSize();
      const w = Math.min(MAX_W, size.width);
      if (size.width > w) img = img.resize({ width: w, quality: 'best' });
      const out = img.getSize();
      this.last = { shotW: out.width, shotH: out.height, physW, physH };
      return { base64: img.toJPEG(80).toString('base64'), width: out.width, height: out.height, screenWidth: physW, screenHeight: physH };
    } finally {
      if (restore !== null && win && !win.isDestroyed()) win.setOpacity(restore);
    }
  }
  toScreen(x, y) {
    if (!this.last) { // no screenshot yet: assume physical coordinates
      return { x: Math.round(x), y: Math.round(y) };
    }
    return { x: Math.round(x * this.last.physW / this.last.shotW), y: Math.round(y * this.last.physH / this.last.shotH) };
  }
}
module.exports = { ScreenService };
