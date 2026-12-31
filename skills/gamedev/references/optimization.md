# Optimization

Contents: method, find the brake, GPU, CPU, memory, loading and stutter, upscaling, presets, engine notes (Unity, Godot, Unreal), results that surprised.
Bold words are the terms to search for.

## The pass

Do this after every graphics change. One step at a time, picture and numbers after each.

1. **Know the target.** GPU, video memory, CPU, output resolution, frame rate. 60 fps = 16.7 ms.
2. **Do we need this many triangles?** Divide triangles drawn by pixels rendered (1920x1080 = 2.1 M). Above about 2 per pixel most of them are smaller than a pixel and cannot be seen. Fix with LOD, not by making near objects worse.
3. **What is drawn but not seen?** Behind the camera (large batches cannot be culled: split them into cells), behind walls (occlusion), beyond fog, back sides, the inside of closed objects, plants shorter than a pixel. Cut it.
4. **What casts a shadow that nobody sees?** Grass, small props, far trees. Switch it off.
5. **Which pixels are paid twice?** Overdraw of leaves, particles and glass; full-size effects that look the same at half size.
6. **Which frames are not needed?** Frame limit, vertical sync, low rate in menus and when the window is minimised, slower updates for far animation, AI and reflections.
7. **What is worked out again every frame but never changes?** Bounced light and lamp shadows in a fixed room: **bake** them. With few triangles and a high frame time, look here first.
8. **Then upscaling**, last. It hides cost, it does not remove it.
9. Compare pictures. A visible loss goes back, or becomes a lower level in `references/quality-levels.md`.

## Method

1. Frame time in **ms**, not fps. 60 fps is 16.7 ms; also record **1 % low**.
2. Fixed cameras in the heaviest places, release build, same resolution, vertical sync off, mains power, no other heavy program, warm-up first, several rounds in changing order. Compare only medians of equal conditions.
3. Name the target machine and the target frame rate. Stop when it is reached. The same number is the **frame limit** for every later change, see `SKILL.md`.
4. Switch one feature off at a time and note the saved ms: that is its largest possible gain. Work on the largest. Build this in once as a command-line or debug switch (`-off shadow`, `-off fog`), then the whole table comes from one build.
5. Keep a change only when the gain is above the noise and pictures match (**image diff**). Try each saving alone first; one that costs looks and saves almost nothing must not slip in with the good ones.
6. Find the noise by running the same build twice. A single run can be off by 20 %.

## Find the brake

| Test | Meaning |
|---|---|
| lower resolution, much faster | GPU, pixels: shading, overdraw, post-processing, memory bandwidth |
| lower resolution, no change, GPU busy | GPU, geometry or shadows |
| GPU not at 100 %, one core busy | CPU main or render thread |
| sudden spikes | garbage collection, shader compilation, loading, physics catch-up |
| slower after minutes | heat, memory leak, growing lists |

Tools: engine profiler, **RenderDoc**, **PIX**, **NVIDIA Nsight**, **Radeon GPU Profiler**, **PresentMon**.
A GPU at 100 % with unlimited fps is normal; a **frame limit** saves heat and noise.

## GPU

- **Overdraw**: cut leaf and particle cards to the visible outline, sort opaque front to back, keep transparent layers few. A **depth prepass** helps only with heavy shaders and much overdraw; measure it.
- **Triangles** smaller than a pixel cost full **2x2 quad** shading and flicker. The number of triangles should follow the size on screen: **LOD** with an error below one pixel, **mesh optimisation** (vertex cache, overdraw, fetch), **impostors**, **virtual geometry / meshlets** where the engine has it. **Back-face culling** on closed meshes, two-sided only for leaves and cloth.
- **Culling**: **frustum**, **distance** with fade, **occlusion** (rooms, dense cities), **GPU-driven / Hi-Z** for huge counts. Split giant meshes so parts can be culled; merge tiny ones that are always seen together.
- **Shadows**: often the largest cost, above all with alpha-tested leaves. Check first whether the resolution setting is **per cascade or for the whole atlas**: the same number can mean four times the pixels in another engine. Fewer casters (drop small and hidden ones), cascades that end where fog hides them, **scissor / crop** to the visible part, **cached shadow maps** for lamps that do not move, simple shaders without anisotropic filtering for alpha test, few lights with shadows at a time, few taps first and the full filter only in the soft edge.
- **Planar mirrors** (water, floor) draw the scene again: leave out held objects, small plants and fog, use half resolution, and count their triangles as part of the scene.
- **LOD distance** is measured to the centre of an object or cell. Tall trees and large cells switch too early near the player; give the first level more reach there.
- **Lighting**: **Forward+ / clustered**, tight light ranges, early exit for lights behind the surface.
- **Shaders**: cheap reads in place of calculated noise, **half precision** on mobile, compile-time variants for features that are off, work moved to the vertex stage, no needless dependent reads.
- **Screen effects** at half size with a **bilateral upsample**, fewer full-screen passes, no unused buffers, compute where the overlap helps. **Variable rate shading** in dark or blurred areas.
- **Fog and volumetrics**: collect lights once per ray, **froxels**, noise with temporal filtering. Every fog cell reads the shadow map, so a smaller shadow map makes the fog cheaper too. Medium fog quality plus a few light shaft cards looks like high quality.
- **Texture**: block compression (**BC7**, **BC5** for normals, **ASTC** on mobile), mipmaps always, anisotropy only where a surface is seen at a flat angle.

## CPU

- **Draw calls and state changes**: **SRP Batcher** or equal, **GPU instancing**, **static batching**, few materials, atlases.
- Scripts: no search by name or type each frame, caches, events in place of polling, updates spread over frames (**time slicing**), sleep far things.
- **Allocation-free** frames: **object pooling**, no string building or closures in updates, **incremental garbage collection**.
- **Physics**: simple colliders, layer matrix, sensible fixed step, sleeping bodies, no moving static colliders.
- Animation: skip off-screen skeletons, lower update rate far away, fewer bones.
- **Multithreading**: job system, **data-oriented layout**, **SIMD / Burst**. Path finding and AI senses staggered.
- UI: split moving and still canvases, no layout rebuild each frame.

## Memory, disk, build

- Largest first: textures, render targets, meshes, sound. Render target size grows with resolution, **MSAA** and HDR format.
- No second copy in main memory after upload, no unused streams, 16-bit indices, compressed vertices.
- **Texture streaming** when texture size on screen can be judged; it fails for surfaces textured by world position.
- Long sounds streamed, short ones decompressed, mono for sounds in space.
- Remove unused assets, shader variants, modules and duplicates.

## Loading and stutter

- **Asynchronous loading** with a time budget, **shader / pipeline warm-up**, prefab pools filled behind the loading picture, start-up work spread or baked in advance.
- **Frame pacing**: steady 60 feels better than 60 to 100. Frame limit, low-latency mode.

## Upscaling and dynamic resolution

- **DLSS** (NVIDIA RTX), **FSR** (all; 2 and later temporal), **XeSS**, **TSR / STP** of the engine. Temporal ones replace anti-aliasing and need **motion vectors** for everything that moves, also wind in leaves, plus jitter, mipmap bias and a reactive mask for particles.
- Share of width and height that is rendered. Versions and supported cards change often: check the vendor's page before naming them to the user.

| Mode | DLSS, FSR 2 and later | XeSS (1.3 and later) |
|---|---|---|
| native anti-aliasing | 100 % (DLAA, FSR Native AA) | 100 % |
| quality | 67 % | 59 % (ultra quality 67 %) |
| balanced | 58-59 % | 50 % |
| performance | 50 % | 43 % |
| ultra performance | 33 % | 33 % |

- Where: DLSS needs an RTX card. FSR 1 to 3 run on nearly any card, FSR 4 needs recent Radeon cards. XeSS runs on all, best on Arc. MetalFX on Apple. Unreal: plugins plus TSR. Unity: HDRP and URP offer several, depending on version. Godot: FSR 1, FSR 2, MetalFX.
- Settings to offer: upscaler (only supported ones), mode, sharpness, frame generation (separate switch), dynamic resolution target. Default: quality at 1440p and above, native at 1080p if the frame time allows it. Below 1080p output, performance modes look poor.
- Render user interface and text at full size after upscaling.
- They are options for the player; full resolution stays available. Test in motion for **ghosting**, on thin wires and leaves, in mirrors and on every graphics API.
- **Dynamic resolution** holds a minimum frame rate on weak machines. **Frame generation** adds smoothness but no response and needs about 60 real fps.

## Presets

- Low must be a designed look: same light mood, same readability, fewer casters, lamps, taps and pixels. Never remove clues or make a stealth scene easier to see.
- Choose the preset by a measured graphics test at first start, then let the player change each option.
- Publish requirements from measurement; mark numbers for untested cards as estimates.

## Unity notes

- SRP Batcher needs all per-material values in one constant buffer. Check the **Frame Debugger** for the reason of each broken batch.
- **GPU Resident Drawer** pays off with many equal meshes, not with unique generated ones.
- A changed copy of the render pipeline package in `Packages/` allows small fixes; mark every change and remove samples.
- Compare graphics APIs: when the graphics card is the brake, the newer one can be slower and take more memory.
- Batch and occlusion data go stale after generating a scene; bake last.
- HDRP: **GPU Resident Drawer** with **GPU occlusion culling** for forests of the same prefabs (needs instancing variants kept in the build). First player build compiles shaders for many minutes, later ones use the cache; allow only **Deferred** or only **Forward** to have fewer variants.
- HDRP water: screen space reflection breaks at the screen edge and behind the held object. A **planar reflection probe** gives a clean lake; switch **atmospheric scattering** off in the probe, or the fog is added twice. It draws the scene a second time, so limit its layers and resolution.
- HDRP sun shadows: the resolution is **per cascade**, so 4096 with four cascades is a map of 8192.
- HDRP by code: save a material as an asset before setting its **diffusion profile**, and put the profile into the volume's **DiffusionProfileList**.
- Right-handed data into Unity: negate Z in positions and normals, quaternion `(-x, -y, z, w)`, V to `1 - v`, and reverse the triangles. An object that shows its inside means the last step is missing.

- Bake: objects **Contribute GI**, import option **Generate Lightmap UVs**, sun **Mixed**, fixed lamps **Baked**, **Adaptive Probe Volumes** for what moves. By script: `Lightmapping.Bake()` in an editor method, run with `-batchmode -executeMethod`.

## Godot notes

- Read **Monitors** and the **Visual Profiler** in the debugger; measure an exported release build for final numbers.
- Frustum culling is automatic; rooms need **OccluderInstance3D**. **Visibility ranges** (HLOD) work with the mesh LOD made at import.
- **MultiMeshInstance3D** for thousands of equal things; alpha-blended materials are not instanced automatically.
- **LightmapGI** for fixed rooms, also on strong hardware. SDFGI is made for large open scenes; **VoxelGI** suits a small room whose light has to change. SDFGI, SSIL and volumetric fog are costly: switch each off and measure.
- Bake without a click: `scripts/godot/bake_lightmaps/`. `prepare.gd` makes UV2, sets bake modes and saves the room as a scene, also one that is built by code; `plugin.gd` bakes that scene from the command line. It needs a desktop with a graphics card and a window, not `--headless`. If it cannot run, ask the user to open the scene, select the LightmapGI node and press **Bake Lightmaps**.
- Imported models: Import dock, Meshes > Light Baking = **Static Lightmaps**. Box, plane and the like: **Add UV2**.
- Do not lower the ray counts of the bake below 32: with lamps that have a size, 4.8 then writes invalid values and walls turn white or black. For a quick test use quality Low and a coarser texel.
- LightmapGI bakes only its siblings and its own children. Light through the wall joints: thicker walls, or **Interior** on when no sky light has to come in.
- Exported games show a bake but cannot make one, so levels generated while playing need live light or probes.
- 2D: texture atlases, few materials and lights per canvas item.
- MultiMesh LOD is chosen per cell, by the distance to the cell. With large cells a near tree gets a far LOD and loses thin stems, so twigs float. Use small cells (3 m) near the player and large ones (12 m) further out.

## Unreal notes

- `stat unit` first (game, draw, GPU time), then `stat gpu` or `ProfileGPU`; **Unreal Insights** for spikes.
- Set `r.VSync 0` and `t.MaxFPS 0` while measuring; test a packaged build.
- **Nanite**, **Lumen** and **Virtual Shadow Maps** have their own costs; compare each against the cheaper path.
- Fixed rooms: **Lightmass** or **GPU Lightmass** with static or stationary lights, compared against Lumen for the same view.
- **PSO precaching** against shader stutter. **Scalability groups** for presets. **HLOD** for open worlds. **TSR** with `r.ScreenPercentage`.
- Fixed cameras: `BugIt` stores a position, `BugItGo` returns to it, `HighResShot 1920x1080` takes the picture.

## Results that surprised

Measured in one URP game with a mid-range laptop card. Use them as a reminder to measure, not as a forecast.

- Depth prepass: cost up to 0.9 ms and saved nothing.
- Baked occlusion culling in an open village: not one draw call less.
- Far shadow cascades drawn in turns: no gain, because the kept map lost its fast clear.
- Depth test to skip hidden leaves: gain in one view, equal loss in another.
- Large gains came from: finding fog lights once per ray, five shadow samples before the full filter, leaf cards cut to outline, no anisotropic filter in leaf shadows, an unused decal feature removed, DLSS or STP as an option.

Forest lake with a pistol in view, Unity HDRP, 1600x900, RTX 4060 Laptop, 8.2 M triangles, 38.9 ms at the start. Saved by switching one thing off:

| Off | Saved |
|---|---|
| sun shadows | 24.6 ms |
| lake mirror | 11.8 ms |
| volumetric fog | 8.6 ms |
| screen space global illumination | 2.5 ms |
| contact shadows, ambient occlusion, reflections | under 0.2 ms each |

What was then done: sun shadow map 4096 to 2048 per cascade, saved 16.8 ms. Fog quality high to medium, 7.5 ms alone. Both together: 18.2 ms per frame, no visible loss. The same scene in Godot: 13.0 ms. Coarser trees in the mirror saved 0.1 ms and thinned the reflection: dropped. The savings overlap, so they do not add up.
