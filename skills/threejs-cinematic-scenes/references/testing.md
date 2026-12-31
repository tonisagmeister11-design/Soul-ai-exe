# Testing: render, look, compare

## Headless rendering

Playwright + Chrome with SwiftShader (`--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`),
routing the page and the three.js CDN to local files. Software rendering is slow (tens of seconds per 1920×822 frame)
but deterministic. The page exposes hooks: `__seek(t)`, `__step(dt)`, `__cam([...])`, `__shotReady`.

Tools (in `tools/` of the example):
- `cams.mjs out list.json W H "query"` — one page load, many stills: `{name, tt}` (trailer time) or
  `{name, cam:[px,py,pz,lx,ly,lz,fov,focus,blur]}`; optional `"dt": 0.041667` steps one real frame first so **motion
  blur shows in the still**. Writes PNGs + a contact sheet. Use a long screenshot timeout (heavy frames take >30 s).
- `seq.mjs` — stepped frame sequences with exact dt: motion blur, cuts, flicker.
- `flick.mjs` — flicker map (second time difference), incl. row-coherent flicker (streak blinking).
- Brightness scan: render a shot every 0.2 s at low res and print the mean RGB per frame — a sudden step in the numbers
  finds lighting jumps that stills hide.

## Procedure

1. After every change render the affected shots and **look** (read the image, crop the area).
2. **A/B against the previous build**: copy the old `index.html` from `versions/` into `dist/`, render the same list,
   restore, stack crops old over new with labels.
3. Everything that moves: render with `dt` (motion blur) — halos, ghost edges and shimmer exist only there.
4. Before publishing: every shot at start/middle/end, the cut frames, the end-card transition, a free-camera look-around
   (floating objects), and a phone emulation (390×844, touch, no element fullscreen, slow network for the loader).

## Matching a reference by measurement

Side by side at the same frame first (where the hero sits, horizon height, where the clouds are), then numbers:
`tools/measure.py reference.png render.png` prints the mean RGB of the same zones (sky, horizon, clouds left/right, the
glow under the hero, the jets, the hull, the planet, the whole frame) and their ratios, plus luminance percentiles and
mean saturation. Change values by the ratios; re-measure after each change. It caught what eyes argued about: a violet
instead of teal palette, a glow too spread out (lighting the whole deck), a horizon glow that warmed the clouds 3× too
much, lifted blacks.

To place an object at a spot in the frame through a push-in (a ship by the planet, a gap in the clouds), project it with
the shot's camera (`Vector3.project`) at the start, middle and end of the shot; far objects (2 km) hold their place far
better than near ones.

## When an effect "does nothing"

Paint its mask in false colour (`c = vec3(maskA, maskB, maskC)`) before tuning numbers. Check what a variable really
means (a `dist` that was not camera distance). Isotropic footprint AA kills streak patterns at grazing angles — fade on
the footprint **across** the pattern only. Bands that look obvious at full strength vanish after haze and the filmic
curve.

## URL debug parameters worth keeping

`var=`, `sunel=`, `sunaz=`, `vol=`, `vold=`, `volb=`, `voldbg=1`, `shaft=`, `shth=`, `sth=`, `punch=`, `grade=`, `fx=`,
`exp=`, `heat=`, `shim=`, `hullmetal=`, `hullrough=`, `hullspec=`, `hullenv=`, `alto=`, `altol=`, `nobikeshadow`,
`bikeT=`, `frames=`, `step=1`, `motes=1`.
