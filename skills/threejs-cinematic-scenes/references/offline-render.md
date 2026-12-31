# Offline 4K render of a real-time scene

A real-time page can render a clean 4K master frame by frame on a good GPU (done on an M2 Max in Chrome):

- A separate `render.html` (same bundle) with `?step=1&render=1` and quality overrides (`sky=2&shadow=8192`).
- **Step mode**: the page advances trailer time by exactly 1/24 s per frame (everything is a function of `T`).
- **Sub-frames**: N per frame over a 180° shutter, with reprojection motion blur filling the gaps
  (`mbScale = 1/N + (mb−1)`, cap 64, max 70 px × scale).
- **Encode in the browser**: GPU pack to I420P10 (BT.709 limited) → WebCodecs VP9 profile 2
  (`vp09.02.51.10.01.01.01.01.00`, `bitrateMode: 'quantizer'`, q 10; VBR was blocky) → webm-muxer in 24 s parts,
  written straight to a folder the user picks (File System Access API — needs one click from the user).
- **End card and audio**: draw the DOM end card onto a canvas texture per frame; mix audio with an OfflineAudioContext
  (music + ambience at 50 Hz updates) into a float WAV.
- **Final encode with ffmpeg** in 2 s / 48-frame chunks with `.done` markers (resumable). **Encode each chunk straight to
  MP4** and join with the concat demuxer `-c copy` — concatenating raw Annex-B HEVC/H.264 loses B-frame timestamps and
  plays with frames jumping back.
- Deliverables: H.265 10-bit master (~60 Mbps) + H.264 for social (AAC 320k after `alimiter=limit=0.891`).
- Write outputs to the user's chosen drive; ask before using the system disk.
- **One folder click per session**: after the user picks the folder once, store the `FileSystemDirectoryHandle` in
  IndexedDB (it is structured-cloneable); a later page on the same origin reads it back and `queryPermission` usually
  still says `granted`, so the next render needs no click. Write each render into its own subfolder.
- **Throttling**: Chrome slows a render tab that is not in front (6 s instead of 0.3 s per frame). Keep it in front.
  Read pixels back **synchronously** (`readRenderTargetPixels`): the async version polls with timers, and Chrome slows
  timers to ~1 s in a tab it thinks is hidden. Yield to the page every few frames with a `MessageChannel` message, not
  `setTimeout`. Other live WebGL pages on the same GPU (the scene itself open in another tab or an artifact panel) slow
  the render 5–10×: close them.
- **Auto-render page** (`window.__RENDER_AUTO`): starts a few seconds after load and saves one file for the whole film
  through a normal download — no folder click, so an agent can start it by opening the file (Finder → Open With →
  Chrome) and only the save dialog, if Chrome asks, needs the user. **Make it run once** (a flag in `localStorage` per
  page): Chrome restores tabs after a restart, and every restored auto page starts a render nobody asked for.
- **Fix only the end**: render with `from` a few seconds before the change (Last Harbor: the end-card credit, from 47 s,
  216 frames ≈ 1 min) and splice where the frame is fully black (frame 1164 = 48.5 s):
  `[0:v]trim=end_frame=1164[a];[1:v]trim=start_frame=36[b];[a][b]concat=n=2:v=1:a=0`. Both renders are identical up to
  the change, so there is no seam.
- **Deliverables** (Last Harbor): 4K H.264 CRF 16 (preset fast, ~90 s in a 4-core VM), 1080p CRF 19, a light 1080p for
  the site (CRF 22, maxrate 4.8M, ≤ 50 MB), and a social version that opens on 1.5 s of the hero frame with a 2.5 % push-in
  and a fade (audio delayed 1.5 s) — the normal version starts black, and X takes the first frame as the cover. A dark
  night film compresses very well (1080p CRF 19 = 21 MB for 56 s).
- **Agent shells may not keep background jobs**: encode in chunks that finish within one command (2 s chunks, `.done`
  markers), and write chunks to the output drive, not the agent's small scratch disk.
