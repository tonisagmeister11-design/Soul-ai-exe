# Hero structure and materials

## Building the hero

Procedural lathe profiles + extrusions; panels, seams, windows, rosettes by shader in object space; analytic crevice
darkening; dirt under every ledge; small scale cues (cables, railings, pipes, tiny people).
- Avoid long straight vertical strips on a tapering surface and deep narrow ribs — they catch the sun as white lines.
- Give the hero a tiny bit of exposure to the sky (rim) and keep the strongest contrast on it.

## Weathering (soot-and-rain wash)

- **Drips** from the top seam of every panel: thin columns, random length 0.5–3 m, darkening ×0.5.
- **Rust runs** below panel seams: `smoothstep(0.58,0.78, noise(flow.x*1.1, row))·smoothstep(len*1.8, 0, below)` →
  `alb*(0.66,0.38,0.21)` at 0.85.
- **Rust bleeds** from seams and rivet lines, a hand-span apart, fading down the panel, faded by footprint:
  `smoothstep(.62,.80, noise(flow.x*7.5, row*2.3))·smoothstep(len*0.9, 0, below)` → `alb*(0.80,0.50,0.30)` at 0.7.
- Splashed dirt on the lowest 3 m, blown sand settled on up-facing surfaces (`normal.y` mask), rust patches as matte,
  non-metallic regions (`hRough` high).
- Scale: columns ~0.6 m wide, faded by footprint; thinner ones vanish beyond 50 m.

## Art-directed wear (a patch where the reference has it)

Procedural wear spreads evenly; a reference usually has one big story of decay in one place (Last Harbor: rust and soot
front left). Add a wear field by angle round the axis and height: `uArt = (angle, y0, y1, strength)`,
`w = exp(−Δθ²/0.36²)·smoothstep(y0, y0+10, y)·(1−smoothstep(y1−10, y1, y))`. Inside it: rust `(0.46, 0.22, 0.07)` by fbm,
black soot, vertical streaks (`noise(x·0.35, y·0.015)`) and patches of bare metal. A share of panels with louvre grilles
(`uLouv` threshold on a panel hash: 0.55 on the dome, 0.80 on the drum) breaks the repetition cheaply.

Detail that sells scale on a station: galleries with double rails and posts, a bundle of 12 thin pipes beside the thick
ones with clamps, a big riser with elbows and flanges every ~11 m, an open truss deck (radial girders) instead of a solid
plate — a solid deck at the level of glowing rings hides them from a camera slightly below — a machinery block between
the engines, articulated arms (upper arm, hydraulic ram, elbow disc, forearm, two-finger claw, cable loom).

## Metal that reads as metal — without glare (v3.5 → v3.10)

The naive version (metalness 0.6, roughness 0.36) looks dull grey in most frames and, when the sun lines up, the
curved edges blow out into white stripes; bloom, anamorphic streaks and a **scatter of lens-ghost dots** follow, and
the sub-pixel bright rim **shimmers in motion**. What works:

```glsl
// after lights_fragment_end, in the hull material only:
float hs = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));
reflectedLight.directSpecular *= 1.0/(1.0 + hs/3.2);           // soft-knee the sun glint (cap ≈ 3.2 above diffuse)
float nv = smoothstep(0.04, 0.30, abs(dot(geometryNormal, geometryViewDir)));
reflectedLight.directSpecular   *= mix(0.30, 1.0, nv);          // no white rim on the silhouette
reflectedLight.indirectSpecular *= mix(0.45, 1.0, nv);          // no bright sky mirror on the silhouette
```
- Metalness 0.55, roughness ×0.6 of the base, `envMapIntensity` 1.9 (the sky reflection is what makes the sheen visible in
  ordinary frames), metalness masked off where rust/grime raise roughness.
- Tune the cap by eye on the frames where the sun grazes the hull: 1–2 = matte paint, 3–7 = visible satin sheen,
  ≥14 = glare and streaks. Clients tend to ask for "visible but not blinding" — start at 3.2.
- Fix glare at the source; do not try to fix it by lowering bloom or streak strength globally.

## Glowing elements

Windows, rosettes: emissive with a small flicker; keep their streaks (that is where anamorphic flares belong).
Copper/gold domes: satin metal (roughness 0.58, metalness 0.9) — they flare into a white disc when they catch the sun.
Beacons at night: points with a slow breath `0.45 + 0.55·on` (not hard blinks), 4.5–9.5 px. Work lamps: steady sodium
points `(3.6, 0.85, 0.14)` with a hot core, a halo and a horizontal anamorphic streak drawn in the sprite
(`exp(−r·320) + 0.035·exp(−r·30) + 0.10·exp(−y²·3200)·(1−|x|)^2.5`, 120 px sprite) — the post streak pass alone does not
catch a few pixels. Glowing rings under a hull: emissive torus plus a `PointLight` of a few thousand units with decay 1.6;
`1e5` blows out the belly.
