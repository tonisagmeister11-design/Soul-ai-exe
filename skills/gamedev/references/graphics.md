# Graphics and world detail

Contents: symptoms, light, baked or live, materials, shapes, nature, water and weather, people, post-processing, dressing, check, hard eye.
Bold words are the terms to search for together with the engine name.
For sprites, tiles and pixel art read `graphics-2d.md` instead.

## Symptom to technique

| Looks | Usual cause | First try |
|---|---|---|
| blocky | hard 90 degree edges, one plane per wall | **bevel** with **weighted normals**, trims, real parts (hinges, rivets, frames), broken silhouette |
| plastic | even roughness, too smooth, wrong metalness | **roughness variation**, **detail normal map**, correct **PBR** values, less specular on dry matter |
| flat | one ambient colour, no contact shadow | **bounced light (global illumination)**, **GTAO**, **contact shadows**, fewer fill lamps |
| repeated | tiling texture | **macro variation**, **stochastic / hex tiling**, **decals**, vertex paint, second material blended by height |
| stretched | bad UVs on generated shapes | **triplanar mapping**, constant **texel density**, grain along the longer side of a piece |
| floating | no contact, wrong height | snap by raycast, sink by a few cm, contact shadow, dirt or grass at the foot |
| empty | large surface without a story | dressing in three sizes: large, medium, small; see below |
| cheap, "AI made" | default material and sky, one even light, mixed styles, same spacing and size everywhere, effects over weak basics | one art rule sheet (palette, texel density, wear), a real **key light**, remove unneeded effects, group and vary props with a reason |
| noisy, crawling | thin geometry, sharp specular | **LOD**, **specular anti-aliasing**, mipmaps, **alpha-to-coverage**, temporal anti-aliasing |

## Light

Light carries most of realism. Work on it before textures.

- **Physically based units**, one **key light** per view, a warm and a cool side, dark corners allowed. Every bright area needs a visible source.
- **Global illumination**: decide baked or live first, see below. **Adaptive probe volumes** or **light probes** for moving things, **reflection probes** with **box projection** in rooms.
- **Soft shadows**: **PCF** cheap, **PCSS** when the blur has to grow with distance. **Cascaded shadow maps** for sun and moon. Tune **depth bias / normal bias** per light: too low makes stripes, too high detaches the shadow.
- **Ambient occlusion**: **GTAO** or **HBAO**, half size outdoors; full size indoors when half size leaves teeth on edges. It should darken ambient light only, not direct light.
- What the player holds needs its own share of the shadow map: a short **first cascade** (1-2 m), **contact shadows**, and a sun with a real **angular size** (about 0.5 degrees), so that shadows are sharp at the touch and soft further away (**contact hardening**, **penumbra**).
- **Sun rays** need three things: thin fog, a low sun from the side or front, and gaps in something that blocks it (**crepuscular rays**, **god rays**, **dappled light**, **gobo**, **shadow-only blockers**). Fog alone gives a grey veil. When the fog grid is too coarse, add **light shaft cards**: soft additive planes along the sun direction.
- **Volumetric lighting / fog**, **light shafts**, **height fog**, **aerial perspective** for depth. Keep it thin: distance has to separate into layers, not into grey.
- **Light cookies** for torches and window patterns, **IES profiles** for lamps, slight flicker for flames.
- Night: readable shapes come from cool ambient light, rim light and silhouettes, not from raising exposure. Fast automatic exposure looks like a flash; limit its range and speed.
- **Emissive** surfaces need a real light next to them and **bloom** with a high threshold.

## Baked or live

Bounced light is most of what makes a room look real. Baked, it is worked out once with many rays and then costs about one texture read. Live, it is rougher and paid in every frame. Baking is not the cheap look: for a room that does not change it is usually **both the better and the faster one**.

| The scene | Bounced light |
|---|---|
| room, corridor, shop, menu background: fixed walls and lamps | **baked, at every level from low to extreme** |
| fixed room, but a lamp can be switched or a door opened | baked for the rest; that one lamp live without bounce, or one map per state |
| fixed level with moving people and props | baked, plus **probes** for what moves |
| day and night cycle, walls that break, rooms the player builds or that are generated while playing | live: SDFGI, VoxelGI, Lumen, screen-space or ray traced |
| large open land | live or probes; bake only the interiors |

If the project does not say whether light changes, look for a day cycle, light switches and destruction in the code. Nothing found: treat it as fixed and say so in the report.

How to bake, in every engine:

1. **Second UV set (UV2)** without overlap for each fixed mesh. Without it nothing is baked.
2. Mark fixed things as **static**. Leave out leaves, glass and everything that moves.
3. **Sun: direct light live, bounce baked** (sharp shadows). **Fixed lamps: fully baked.** Give lamps a real size, or their baked shadows are hard. A moving thing throws **no shadow** from a fully baked lamp onto baked walls: keep the direct light live for the one or two lamps where that shows.
4. **Remove the fakes**: fill lamps, high ambient, screen-space bounce. They were there to imitate what the bake now does, and would count twice.
5. A **reflection probe** in each room. A lightmap gives no reflections.
6. **Probes** where people and props move.
7. Bake a quick low-quality one first, look for **leaks** at wall joints, **seams** and dark spots, then the final one.
8. **Bake again after every change** of a wall, lamp or colour. An old bake shows the shadow of a chair that is gone.
9. White dots along thin edges: **MSAA** reads the map beside the edge. Use supersampling or a temporal method in place of MSAA, wider gaps between the islands of UV2, and do not let the denoiser smear one island into the next.
10. Cloth, lamp shades and leaves are seen from both sides: draw them two-sided, and count the light that comes through.
11. Report the bake time and the size of the map files next to the frame time.

Engine steps: Godot, Unity and Unreal notes in `references/optimization.md`. Start values: "Static room" in `references/recipes.md`.

When two results are compared, say whether each one is baked or live. A baked room is allowed to win; that is why it is baked.

## Materials

- **PBR**: albedo without baked shadow, roughness as the main carrier of character, metal only 0 or 1 apart from dirt and rust, **AO map**, normal map from the same source.
- **Parallax occlusion mapping** for stone, brick and boards; **tessellation / displacement** for near ground. POM fails on silhouettes, so give edges real geometry.
- **Layered materials**: base, dirt in cavities, wear on edges (**curvature mask**), dust on top (**world-up mask**), damp at the bottom.
- **Wetness**: darker albedo and lower roughness in low places, puddles by a height mask. Only on materials that hold water.
- **Subsurface scattering** or **translucency** for skin, leaves, wax, cloth and thin paper. **Anisotropic highlight** for hair and brushed metal. **Clear coat** for lacquer, **sheen** for wool and velvet.
- **Glass**: **transmission / refraction**, fresnel reflection, dirt at the edges, never pure grey alpha.
- **Trim sheets** and **atlases** for many small parts with one material.

## Shapes

- Bevel everything a hand could touch. Real thickness for doors, boards, cloth and paper.
- **Procedural generation**: rules with a **fixed seed**, weights and exceptions. Give new decoration its own random stream, so that older placement does not move.
- **Modular kit** with variants; turn, scale slightly, break the repetition at eye height.
- **Silhouette first**: roof lines, sagging beams, uneven stones, bent poles.

## Nature

- **Terrain**: **erosion**, **splat maps** by slope and height, paths that are worn where people walk, stones at the foot of slopes, edges hidden by grass.
- **Trees**: **space colonisation** or **L-systems / fractal branching**, tapering branches, **leaf cards** cut close to the leaf outline, **alpha-tested** with coverage-preserving mipmaps, normals bent outward for soft crowns, translucency (**backlight**, **transmission**), **wind** with trunk, branch and leaf motion; **impostors** far away.
- Scanned trees with millions of needle triangles are not usable directly. Replace each twig by a **twig card** cut from the scan's own texture, two crossed cards near, one far, fewer and larger with distance (**stochastic pruning**: remove a share, enlarge the rest). Large single cards at the skyline look like feathers; keep more and smaller ones.
- **Undergrowth** in clusters, never even noise: **Poisson disk sampling** with density maps, bushes at trunks and walls, none on paths, roads or indoors.
- Mountains: several layers, less contrast and more blue with distance, skyline with tree tops.

## Water and weather

- Calm lake: dark **scattering colour**, **absorption by depth**, strong fresnel, very low waves. Too blue usually means that the sky is reflected twice, once by the reflection texture and once by the ambient specular.
- Water: **flow map**, two scrolling normal maps, **depth fade**, **shoreline foam**, **fresnel**, **planar reflection** or **screen-space reflection** plus probe. The surface must lie in a bed and follow its slope.
- Rain: particles near the camera, splashes only where the sky is open, ripples only while it rains, wet surfaces, sound to match. Mask roofed areas.

## People

- Faces: subsurface skin, eyes with **corneal highlight** and a dark contact line, small asymmetry, blinking and eye darts.
- Motion: **motion matching** or blended clips, **foot IK**, **look-at IK** with limits and delay, breathing in idle. No snapping when a conversation begins.
- Cloth with a woven detail normal and patterns that follow the body. Different people: change age, build, hair, posture and wear, not only the shirt colour.

## Post-processing

Last, and small: **ACES or neutral tonemapping**, **colour grading** by one LUT per place, bloom, light **vignette**, **film grain**, short **depth of field** in cutscenes, little **motion blur** with an option to switch it off. **Chromatic aberration** and lens dirt only as an event.

## Dressing

Ask who lives here, what they did an hour ago, and what time and weather did to it (**environmental storytelling**, **set dressing**).

- Three sizes: anchors (stove, cart), helpers (baskets, tools), traces (ash, crumbs, footprints, stains, cables, nails).
- Groups with overlap and a reason; leave quiet areas so the eye finds the important thing.
- Use the real object of that country and period; look at reference photographs first. Collect several and copy proportions and wear, not the picture.
- Nothing may block a path, a door swing or a clickable thing.

## Check

Photograph from eye height, not from a flying camera: each room from its doors, each path in both directions, day and night, near a wall, under a lamp, and with the torch. Look for floating, clipping, stretched, mirrored text, missing back faces, light leaks, two suns or moons, and shadow stripes.

## Hard eye

Read this list against the finished picture. One yes is work left to do.
Look at the whole picture first, then at each part **zoomed in** to full pixel size: hands, held object, far edge, the end of every view. `scripts/grid.py` cuts out one part with `--crop x,y,w,h`.

| Fault | How to see it | First fix |
|---|---|---|
| orange cast over everything | take a thing that should be white (paper, ceiling, cup) and read its colour: red far above blue means a cast | paler wall and lamp colour; daylight from a window stays neutral or cool |
| crushed colour | floor or wood glows red or yellow, no grain left | less saturation in the texture tint, not in the grading |
| blown-out sun patch | the floor pattern inside the patch is gone | less sun or exposure, more sky light, so that both fit |
| black holes | shapes under tables and in shelves cannot be read | more bounce or paler walls; no fill lamp |
| wrong scale | door 2.0-2.1 m, table 0.72-0.78, seat 0.42-0.48, sideboard 0.75-0.9, books 0.18-0.30, ceiling 2.4-2.9 | correct the size; scans can be off too, so measure each one |
| wrong material for the place | outdoor decking as a parlour floor, concrete as plaster, wooden crates that read as brick because they share the wall's texture | read what the texture is a photo of; give each thing its own |
| plastic wood | even shine, no roughness change | real roughness map, less specular |
| visible tiling | the same knot or stain twice in view | larger tile, turn, offset, second texture |
| floating or sunk furniture | no contact shadow, legs above the rug | set it on the surface below, look at it from floor height |
| light leaks | bright lines where walls meet | thick blockers behind the walls, no gaps |
| **everything too neat** | chairs square to the table, books in one height, nothing in use | turn a chair as if someone got up, lean books, open one, a cup beside it, a cable to the lamp, a slightly turned rug |
| nothing outside | the window shows one flat colour | a garden or street photo sky, brighter than the room, sun from the same side as in the room |
| painted wood turned black | metal set to 1 or read from the wrong channel | metal 0 for wood, cloth, clay and paint
| odd hands | count the fingers; thumb on the wrong side, joints bent backwards, fingers inside the handle or not touching it | see "Hands" in `objects.md` |
| white sparkle on far water | single white pixels towards the far shore that jump between two frames | mipmaps on the normal map, lower smoothness far away; see "Calm lake" in `recipes.md` |
| blank end of the view | the street or path stops at a bare wall or an empty box of a building | windows, door, pipes, sign or lamp on it, or something in front of it |
