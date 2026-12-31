# Vehicles, characters and life

## Procedural vehicles and characters

Tapered limbs (lathe capsules oriented a→b), shell caps for armour, rounded boxes, Catmull-Rom tubes for hoses and
straps. Procedural DataTextures (fabric weave + creases + dust in folds; painted shell scuffs; hull panels, rivets,
scratches, belly dust, tail soot) as map + roughnessMap + normalMap. Avoid high-frequency weave in normals (stripes).
- A procedural humanoid stays toy-like up close: say so and offer a generated 3D model (Meshy etc.) for the body.
- **Generate the design first** with an image model (a few options of the rider/vehicle as live-action stills), let the
  client pick one, then match it: proportions, helmet, armour, cape colour, engine count. Remove anything that pokes
  through cloth (backpack tanks through a cape were removed rather than fixed).
- Cloth (cape): plane strip pinned at the collar, travelling waves growing toward the hem, cross folds, sag,
  cross-wind drift of the free end, torn hem via alphaMap + alphaTest. Recompute normals every frame.

## Path

Deterministic in `T`. Vertical motion from a **Gaussian-smoothed height sampled on a fixed 5 m grid + Catmull-Rom**
(raw `heightAt` makes the vehicle jitter); gentle roll from path curvature only.

## Shadow of a moving hero

The scene shadow map covers a few hundred metres around the main structure; a vehicle kilometres away gets only a blob.
- While **the camera is with the vehicle** (camera within ~90 m of it and the vehicle far from the main structure), move
  the sun shadow camera to the vehicle with a tight ±22 m frustum and update the map every frame — crisp shadows of the
  vehicle, rider and scrub.
- **Only then.** Following it during the other shots (vehicle far away, camera at the tower) leaves the tower without
  shadows and returns them with a visible **jump in the lighting** when the vehicle's run ends.
- With a low sun ahead of the camera the shadow falls behind the vehicle, toward the lens and mostly out of frame. If
  the shadow must read, change the sun or the camera for that shot — and say which.

## Thruster flames — raymarched afterburner

Port of gokayfem/glsl-studies vfx_realistic/09 (MIT; credit in code): one capped cylinder per nozzle (R 0.30, L 2.45),
ray transformed into the mesh's local space, 36 steps; iris, blue-violet shear layer, white Mach diamonds, orange tips,
throat spill; `uK ≈ 2`. Too bright turns magenta under bloom.

Into a cloud deck (Last Harbor): the same afterburner, scaled 126 m per unit, marched inside the cloud pass so the
deck and the flame share depth; then a long emissive column into the deck, the jets' light inside the clouds (see
`sky-clouds-atmosphere.md`) and a burst of "steam" at the impact. Filter the plume's fine detail by the pixel footprint
or it sparkles. Write squares as `x*x`, never `pow(x, 2.0)`: Metal (every Mac) returns NaN for a negative base, which
SwiftShader in headless tests does not — black rectangles appear only on the user's machine.

## Distant traffic

A few small craft make a still sky feel inhabited. Each flight is a pure function of trailer time `[t0, t1, from, to,
size, ease]` (linear, arriving with `1−(1−u)²`, leaving with `u²`), so seeking and the offline render are exact. 40–110 m
hulls at 1–9 km read as engine glow plus navigation lights: blue nozzle aft, red port, green starboard, a white strobe;
point size grows a little with distance (`clamp(2600/z, 0.7, 2.2)`) so they do not vanish.

## Dust

Instanced billboards with spawn position/time/velocity/life in attributes, ages computed in the vertex shader from `T`
(seekable). Trail (big, long-lived) + spray (small, short) + a ground-effect ring (~1000, radial 9–18 m/s, end size
1–2.5 m). Thin only the dust **between the lens and the rider** so the rider stays visible.

## Birds

Boids (separation/alignment/cohesion) led by moving targets. Real bird mesh (~330 triangles: lofted body with head and
beak, notched tail, cambered wings, 5 separate primaries per side, averaged normals); soft wing hinge in the vertex shader
with a rotated normal; backlit golden feather term. Low-poly birds read as polygons at 11° lenses.

## Falling leaves

Instanced quads whose whole flight is a pure function of time: drop, tumble, drift downwind + spiral, rest, fade.
16–30 cm and ~2600 near the hero (real 10 cm leaves are invisible at 30 m).

## Dust devil

Raymarched in metres (height 150 m, width 30 m, base radius 2.4 m, widening as `pow(h,1.5)`, slight lean), 80 steps with
hash jitter, 3 shadow steps, HG g 0.25, ground albedo. **Rotation by flow-map two-phase advection** (period 6 s, wall
speed 14 m/s, dust rising 6 m/s): rotating the noise by `omega·t` winds it into horizontal stripes within seconds.
Debris: ~900 points spiralling up. Keep it slender and far from the action.
