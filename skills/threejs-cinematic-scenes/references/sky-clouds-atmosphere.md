# Sky, clouds, atmosphere

## Atmosphere chunk

Replace `fog_pars_vertex`, `fog_vertex`, `fog_pars_fragment`, `fog_fragment` with one atmosphere so every material gets
the same haze, height-fog patches and **cloud shadows**:
- Haze colour: blue-grey away from the sun `(0.60, 0.67, 0.75)`, warm toward it
  `mix(away, vec3(1.04,0.935,0.78)*sunCol/refSunCol, sa²)`, ×0.92 (`sa` = horizontal alignment with the sun). A
  narrower warm lobe (`sa³`) or a dimmer haze looks cleaner but **removes the bright sky that god rays feed on**.
- Height fog: density at a reference height with exponential falloff, modulated by a patchy mist texture, plus a small
  uniform density (0.36e-4 /m). Thinner far haze = rock-like mountains instead of pale cut-outs.
- Sun colour from transmittance (Rayleigh/Mie/ozone along the slant path), relative to the reference elevation.
- Clamp luminance to ~14 at the end of the chunk (before the MSAA resolve).

## Volumetric cumulus (sky buffer)

- GPU-generated noise volumes: Perlin-Worley 128³ (base) + Worley 32³ (detail) + 512² weather map (coverage, type).
- Raymarch into an **oversized sky buffer** (azimuth/elevation window) in tiles over several frames; in a trailer render
  the **next shot's sky ahead** during the current shot and swap at the cut. The sky is static per shot (cloud time
  fixed at mid-shot), so it can afford an expensive march.
- Density: weather coverage × height profile (flat base, rounded top) − eroded detail (billowy at the top, wispy at the
  bottom).

### Making them read as volumes (v3.9)

1. **One body, not clippings.** Add a broad, low-frequency mass under the coverage cells so neighbouring cells merge:
   ```glsl
   float wl = textureLod(tWeather, wq/(tile*2.7) + vec2(0.71,0.23), 0.0).r;
   cov = clamp(max(cov, smoothstep(0.42,0.80,wl)*0.55*step(0.02, cov + wl - 0.45)), 0.0, 1.0);
   ```
2. **Bigger billows**: base-noise tile 10.4 km (was 7.8), detail erosion 0.40 (was 0.55 — shredded edges).
3. **Octave multiple scattering** (Wrenninge) with a Mie-like phase and a silver-lining lobe:
   ```glsl
   float ms = 0.0, a = 1.0, b = 1.0, c = 1.0;
   for (int k = 0; k < 4; k++) {
     float ph = mix(hg(cosT, 0.62*c), hg(cosT, -0.22*c), 0.42) + 0.025*hg(cosT, 0.86*c);
     ms += a*exp(-tau*b)*(0.55 + 0.45*ph);
     a *= 0.52; b *= 0.38; c *= 0.55;
   }
   ms /= 2.05;
   light = sunCol*(sunGain*1.25*ms*powder) + ambient*mix(0.78, 1.0, heightInCloud);
   ```
   Ambient: top `(0.84,0.88,0.95)` with occlusion from above, bellies grey-blue `(0.30,0.33,0.39)` — warm-grey bellies
   read as dirty sepia.
4. **No perfect cylinders.** A clear zone over the hero (a coverage bias by distance) slices clouds along a cylinder →
   flat vertical walls in the sky. Give its edge a wandering radius (±1.9 km + ±0.9 km noise) and a wide ramp
   (2 → 6.8 km).

### Second deck (v3.12)

A thin, patchy **altocumulus** deck above the cumulus tops (base 7.3 km, 600 m thick): 10 steps through the slab,
coverage from two weather lookups (23 km and 9 km cells), billows from the base noise at a 3.6 km tile + detail at 620 m,
lit tops / shaded undersides, ambient sky-blue, faded into haze with distance; composited into the sky *before* the
cumulus (it is behind them). Keep it sparse (coverage offset −0.26, density 0.0012/m, sun gain 0.5): a dense one turns
the whole sky into a white blanket and washes out the god rays.

### Cirrus

At ~10 km: streaky fibres from the detail texture stretched along the wind, bent by a low-frequency warp, brightened
toward the sun.

### Storm per shot

`uStorm`: light on all clouds, light on far clouds (storm front over the range), blue-grey tint, keep the clouds near
the sun lit. Set it **before each shot's sky buffer is prepared**. Let the climax shot opt out (`storm: false`) — a storm
breaking at the music peak with white sunlit cumulus is the god-ray moment.

### Per-shot cloud layout

A shot built around a specific gap (sun behind a cloud edge → rays) can lose it when the global cloud model changes.
Keep a per-shot override that restores the old layout parameters for that shot only (`oldClouds: true` →
`uShape = (merge 0, tile 7800)`).

### Distant lightning

2–3 flicker pulses inside the cloud mask (`c *= 1 + flash*cloudAlpha*glow*vec3(3.2,3.4,4.0)`), never more than ~3 in a
row, thunder 2–4 s later.

## A cloud sea below the camera (night, Last Harbor)

When the hero floats *above* the weather, the clouds are a deck under the camera, not a sky. Raymarch a slab
(Last Harbor: −620…520 m, march ceiling 480 m) at ½ resolution (full in the offline render) against the scene depth, and
write colour+transmittance and a distance (MRT) so DOF and motion blur treat the deck as a surface.

- **Tops held below the hero.** The density threshold rises with height up to a ceiling `topY` (metres) and the density
  must keep falling **above** it: `d -= max(p.y - topY, 0.0)*0.03`. If the threshold only rises to `topY` and then
  freezes, heavy coverage grows clouds up to the slab ceiling and they are cut flat "with a ruler" there. Blend the
  ceilings with a soft minimum (k ≈ 36 m): 185 m near the hero, 235 m to 4 km, 285 m far — the jets enter the deck just
  under the nozzles.
- **Coverage you can rely on**: a floor of 0.6 within ~5 km of the hero (no hole under it in any shot), plus one
  deliberate gap where a story element shows through (city lights 70 m below the tops).
- **March to the horizon**: up to 190 steps, step `max(9 m, 1.2–3 % of distance)`, ×2.2 in empty space; past the budget
  fill only the part of the ray below the bumpy top height with fog — not the whole ray, or the horizon goes milky.
- **Temporal accumulation**: a new step offset every frame, reprojection through the deck (or jet) distance, clamp to
  the 3×3 neighbourhood (min/max + 1.25 σ), history weight 0.88 (≤ 0.4 near the flame; 0.5 between sub-frames in the
  offline render); reset on cuts. Without it the half-res march reads as "pixels" next to a bright flame.
- **Everything is a function of trailer time**: `uTime = 10 + T` in the trailer. A wall-clock time drifts the wind and
  the deck looks different on every play, then breaks into squares after a seek.
- **Light from engine jets inside the deck**: a gathered term plus a weak tail, e.g.
  `I = 4.2/(1 + d²/55²) + 0.08·e^(−d/140)` in teal-blue `(0.30, 0.56, 1.0)`. A long tail (`0.22·e^(−d/190)`) lights the
  whole deck evenly and reads as fog, not as a source. Add a lit haze layer under the hero (`7e-4·exp(−((y−250)/95)²)`
  within ~330 m) and scale it **per shot** (`mist`: 0.35 under the belly, 0.4 at the impact, 1 in the wide shots) — the
  haze that makes the wide shot washes out a close shot where the camera sits inside it.
- **A distant blaze on the horizon**: keep the broad warm glow out of frame and add a separate, narrow hot core in the
  frame: `(1.0, 0.30, 0.065)·(pow(g,24)·0.24 + pow(g,300)·1.3)·e^(−42|y|)`, clouds under it only slightly warmer
  (`pow(g,160)`). Turning the whole broad glow into the frame paints the sky and the deck brown-yellow.

## Cloud shadows on the ground

Project each ground point along the sun to the cloud base and sample the **same coverage the visible clouds use**
(including the merged masses), so the shadow patches match the sky. Near the camera (clouds overhead are out of frame)
let smaller shadows drift through from a second, finer map. Shadow colour `(0.46, 0.52, 0.60)`, strength 0.85. In the
volumetric pass, break the cloud shadow into beams at the 700–1500 m scale.

## God rays checklist

- Sun in or just outside frame, **bright sky or sunlit cloud edges next to it**, an occluder (tower, cloud) breaking it.
- Shaft pass strength 2.6–3.2 and threshold ×0.68–0.8 for the climax shot, ramping over the shot.
- `vol` 1.3+ on that shot for air beams.
- If the rays "disappeared" after a change, compare with the old build: usually the haze near the sun got dimmer, the
  clouds by the sun got darker (storm), or a new layer covered the gap.
