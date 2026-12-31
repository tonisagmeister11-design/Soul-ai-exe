# Page, UI and delivery

## Page

- Start overlay: "Watch with sound" / "without sound" (browsers need a gesture for audio).
- **Loader**: spinner + "Loading the scene…" until the **first frames are actually on screen** (count 3 rendered frames
  — shader compiles take seconds on phones), then show the start button. After the click: "Loading NN%" from the
  streamed music download.
- Bottom bar (auto-hide): play/pause, sound on/off, seek bar with **ticks at the cuts** and a tooltip
  "m:ss · N. Shot name", free camera / trailer, fullscreen. Keys: Space, M, C, F, ←/→.
- **Fullscreen**: `requestFullscreen || webkitRequestFullscreen`; Android: lock landscape after entering. **iPhone Safari
  has no element fullscreen** → pseudo-fullscreen (stage covers the window, "Turn your phone sideways" in portrait).
- Free camera: WASD/arrows fly, drag to look, Q/E down/up, Shift faster, wheel; touch: one finger looks, two move. Sky
  refreshes every ~5 s with a crossfade.
- Performance: cap the render at ~1.45 MP, DPR ≤ 2, auto-scale changes only at cuts. Expensive things that do not
  change per frame (sky buffer, baked terrain light) are computed once per shot or once per load.
- Head: `<title>`, meta description, Open Graph + Twitter card with a 1200×630 still.

## Delivery

- One HTML file (bundle inlined) + audio files. Any static host works (GitHub Pages, Netlify, own site).
- Snapshot `src` + build into `versions/vN/` before risky changes; keep the approved build as the *base* at its own URL.
  Put each round of experiments at a separate URL/artifact; publish to the public address only when asked.
- A version in a subfolder reusing the parent's audio needs `<base href="/<path>/">` and `noindex`.
- Publish the build log (which round changed what) — it is the best documentation for the next person.
