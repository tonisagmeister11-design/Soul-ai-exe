# Recipes: complaint to exact settings

Contents: how to use, flat outdoor scene, sun rays, static room (baked), changing room (live), plastic weapon, calm lake, forest too slow, sun shadows too slow (HDRP), stiff reload, weak axe or melee swing, floaty jump and weak hits, blurry pixel art, flat 2D scene.

## How to use

- Starting values, not final ones. Set them, take the fixed-camera picture, then change one value at a time.
- **Tested** values come from scenes built and looked at in Godot 4.8 (Forward+) or Unity 6000.6 HDRP, metres as unit. **Starting point** values were not tested in this skill: say so in the report.
- Look at the scene first. If it already has a deliberate mood, take the ratios (key to fill, near to far), not the colours.
- Property names are those of the versions above. Check them in the installed version.

## Flat outdoor scene

Usual fault: white sun from above, strong even ambient light, no haze.

| Godot 4 (tested, forest and lake by day) | Value |
|---|---|
| sun pitch, colour, energy | -28 to -36 degrees, (1.0, 0.86, 0.62), 2.3 |
| background | HDRI sky, energy 0.9 |
| ambient | source sky, sky contribution 0.85, energy 1.15 |
| tonemap | ACES, exposure 0.92 |
| SSAO / SSIL / glow | intensity 2.5 / on / intensity 0.35 |
| depth fog | density 0.007 in forest, 0.004 over open water, sky affect 0.15 |
| volumetric fog | density 0.009 in forest, 0.004 over open water, anisotropy 0.4 |
| adjustment | contrast 1.06, saturation 1.08 |

Too grey: halve both fog densities before touching contrast. Still flat: turn the sun so that it comes from the side of the main view, not from behind the camera.

## Sun rays, low morning sun

| | Godot 4 (tested) | Unity HDRP (tested) |
|---|---|---|
| sun height | about 11 degrees | same |
| sun colour, strength | (1.0, 0.86, 0.68), energy 3.0 | same colour, 9.4 lux with fixed exposure -1.25 |
| sun size | angular distance 0.55 | angular diameter 0.55 |
| sun in fog | volumetric fog energy 2.6 | volumetric dimmer 2.6 |
| fog amount | volumetric density 0.0026, length 90 | mean free path 330, base height 6, maximum height 60, depth extent 100 |
| fog anisotropy | 0.55 | 0.55 |
| tonemap | AgX, exposure 1.45, contrast 1.08, saturation 1.12 | ACES, contrast 4, saturation 4 |
| ambient occlusion | radius 0.8, intensity 2.2 | radius 1.2, intensity 1.2 |
| contact shadow | no switch; shadow bias 0.02, normal bias 1.6 | length 0.12, maximum distance 40 |

The low density is on purpose: strong sun energy in thin fog gives rays, dense fog gives a grey veil. Rays need blockers. Where the visible trees do not break the light, add shadow-only trunks out of view. Still no visible ray: additive **light shaft cards** in the sun direction.

## Static room: dark, flat or slow

For a room whose walls and lamps do not change. Godot 4, **starting point**: the bake itself was run in 4.8, the values were not tuned by eye. Steps: `scripts/godot/bake_lightmaps/`.

| | Value |
|---|---|
| LightmapGI | quality High, bounces 3, directional on, denoiser on |
| map detail | 0.04 m per texel; 0.1 for the quick test bake |
| sun | bake mode **Dynamic** (direct light live, bounce baked), angular distance 0.5 |
| fixed lamps | bake mode **Static**, size 0.05 or more |
| fill lamps, SDFGI, SSIL | **off**: the bake does their work |
| ReflectionProbe | size of the room, box projection, interior, update once, ambient disabled |
| SSAO | radius 0.5, intensity 1 to 1.5; the bake already darkens corners |
| volumetric fog | off, unless the sun rays are wanted; it stays a live cost |
| exposure | set it **after** the bake |

- No graphics card for the bake: **Blender Cycles on the processor** does the same work (`pip install bpy`). Tested on two cores: a room of 450 k triangles, one 2048 map, 48 samples and a denoiser took 14 minutes. Join the room, give it a second UV set, bake diffuse light **without colour**, once for indirect light and once for direct light with the sun hidden, add both, and multiply by the albedo in the shader. Dense small props (plants, dishes, books) take one light value per vertex in place of a map.
- The colour of walls and floor tints everything through the bounces. If the whole room turns orange or red, take saturation out of the wall and the lamp before touching the grading.
- Too dark: more bounces or a paler wall first, then exposure. No new fill lamp.
- Window light too weak: the sky lights the room through the opening; raise the sky energy of the bake.

## Changing room: dark or flat

Only when lamps, walls or the time of day change while playing. Otherwise use the static room above: this one pays for its light in every frame.

Godot 4, tested with one window and one lamp:

- Sun through the window: energy 3.2, colour (1.0, 0.8, 0.55), shadow distance 20.
- Lamp: OmniLight, energy 1.7, colour (1.0, 0.66, 0.34), range 4.5, size 0.05, shadow on.
- Cool fill near the window: energy 1.0, colour (0.6, 0.72, 1.0), range 4, no shadow.
- Ambient: a colour, not the sky: (0.3, 0.34, 0.45), energy 0.5.
- SDFGI minimum cell size 0.08, energy 1.2. SSAO radius 0.5, intensity 3.0. SSIL on.
- Volumetric fog density 0.025, length 5. Glow 0.3, threshold 1.1. ACES, exposure 1.3.

The warm lamp against the cool fill does most of the work. Too dark: raise exposure before ambient, because ambient removes the shape.

## Plastic weapon or prop

Godot 4, tested on a pistol close-up:

- Reflections from a studio HDRI, even when the visible background is a plain dark colour. Ambient energy 0.6.
- Key: SpotLight about 0.9 m away, energy 2.6, size 0.06, **specular 0.12**. A higher specular gave a white patch on the steel.
- Small object, small radius: SSAO radius 0.02, SSIL radius 0.1, shadow bias 0.01. Room values show nothing at this size.
- Outdoors: a local reflection probe at the player, held layer left out. Without it the metal turns sky blue.
- Metal 1 or 0 only. Bring slide and frame to a similar dark albedo (about 0.22) before adding wear.

## Calm lake

Unity HDRP water, tested: type pool, ripple wind 1.2, chaos 0.9, smoothness 0.97 near and 0.93 far, scattering colour (0.010, 0.026, 0.020), refraction colour (0.10, 0.20, 0.16), absorption distance 1.6, ambient scattering 0.15. Reflection by a planar probe at 1024 with atmospheric scattering off.

Own shader (Godot 4, tested): body colour (0.010, 0.022, 0.018), absorption per metre (1.15, 0.62, 0.80) for red, green and blue, fresnel `0.02 + 0.98 * pow(1 - facing, 5)`, three scrolling normal layers at scales 0.055, 0.17 and 0.61. Fade the first 3 cm of depth at the shore.

The colour is much darker than expected. The blue comes from the reflection.

## Forest too slow

Tested in Godot 4: 12.0 M to 3.3 M triangles, 10.1 to 7.5 ms.

1. Split each MultiMesh into cells of about 9 m, so that cells behind the camera are skipped. With several LOD meshes use 3 m near and 12 m far.
2. Far tree mesh from about 30 m.
3. Grass and small plants: no shadow casting, `visibility_range_end` where fog or size hides them.
4. Sun shadow distance 80 at most; end it where fog hides the shadows.

## Sun shadows too slow (Unity HDRP)

Tested at 1600x900, 38.9 ms to 18.2 ms without visible loss:

- Sun shadow resolution 4096 to **2048**. The number is per cascade.
- Four cascades, maximum distance 110, splits 0.012, 0.10, 0.40. The short first one keeps the held object sharp.
- Fog quality high to **medium**, denoising both.

## Stiff reload or weapon motion

Keys set a target pose, springs follow it, impacts add velocity. Tested, in metres and degrees:

| Spring | stiffness | damping |
|---|---|---|
| position | 1500 | 44 |
| rotation | 1100 | 34 |
| camera shake | 420 | 22 |

    velocity += ((target - value) * stiffness - velocity * damping) * dt
    value += velocity * dt

All three have a damping ratio of about 0.55, so they overshoot once and settle. Heavier gun: lower the stiffness and use `damping = 1.1 * sqrt(stiffness)`. Use small fixed steps, or the feel changes with the frame rate.

Impulses, added once at the event:

| Event | position (m/s) | rotation (degrees/s) | camera (degrees/s) |
|---|---|---|---|
| magazine seats | up 0.62 | pitch 230, roll 60 | pitch 26, roll 8 |
| slide pulled | back 0.22 | pitch -70 | none |
| slide hits its stop | forward 0.5 | pitch -190, yaw 30 | pitch -22, yaw 6 |

The camera shake is multiplied by 0.35 before it turns the camera. Slide travel forward: 45 ms, accelerating. Breathing never stops: 0.8 mm sideways and 1.4 mm up at two different rates. Whole reload: about 2.8 s.

## Weak axe or melee swing

Starting points, not tested here. Tune by playing.

| Phase | Time | What moves |
|---|---|---|
| answer | the same frame as the press, always below 100 ms | hands and shoulder already pull back |
| wind-up | 0.25-0.35 s for a heavy axe, 0.10-0.15 s for a light weapon | slow at the end, the head of the axe comes last |
| strike | 0.12-0.16 s | speeds up all the way into the hit, no slowing before it |
| hit | one frame | damage, sound, chips, mark and camera kick on this **one animation event** |
| recovery | 0.35-0.50 s | settle past the rest pose and back; **buffer** a new press during its second half |

- **Hit stop** as in "Floaty jump, weak hits" below. It is separate from the next line.
- Chopping wood only: the blade stays **stuck** for about 0.3 s, then a short pull with its own sound. Never in combat, there it feels like lost control.
- A miss gets no hit stop, no kick and a longer follow-through.
- Turn around the shoulder and the lower hand, not the centre of the axe. The upper hand slides down the handle during the strike.
- Impulse at the hit through the springs of "Stiff reload or weapon motion" above, against the direction of the swing.

## Floaty jump, weak hits

Starting points, not tested here. Tune by playing.

- Gravity while falling 1.5 to 2 times gravity while rising; cut the upward speed by half when the button is released early.
- Coyote time 80-120 ms, jump buffer 100-150 ms.
- Hit stop 40-60 ms for a light hit, 80-120 ms for a heavy one. Attacker and target stop, not the interface.
- Screen shake 100-200 ms, falling to zero, with an off switch.

## Blurry pixel art

- Godot 4: `rendering/textures/canvas_textures/default_texture_filter` = Nearest; stretch mode `viewport`, scale mode `integer`; base size 320x180 or 640x360.
- Unity: filter mode Point, compression None, mipmaps off, one Pixels Per Unit for all sprites, **Pixel Perfect Camera** with a 320x180 or 640x360 reference.
- 320x180 fills 1280x720, 1920x1080 and 4K by whole numbers.

## Flat 2D scene

Tested at 320x180, dusk:

- Sky in six bands from cool to warm: (38, 30, 74), (66, 42, 98), (112, 58, 112), (176, 82, 110), (228, 124, 98), (248, 180, 112), with a dithered line at each border.
- Three ridges behind the level, far to near: (146, 84, 122), (98, 62, 108), (56, 44, 82). Far ones close to the sky colour, near ones dark.
- Foreground silhouettes (14, 12, 28) at the bottom edge and in the corners.
- Glow as two or three flat circles, not a blur: radius 24, 15 and 8 with alpha 0.05, 0.08 and 0.14.
- Contact shadow under each actor: two pixels high, black, alpha 0.35.
- Top edge of a platform one light pixel, sides and bottom one dark pixel.
