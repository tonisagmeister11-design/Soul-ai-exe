# Graphics levels: low, mid, high, extreme

Contents: choose, table, detail by distance, keywords for extreme, settings menu.
Every level needs the same layout, mood and readable clues. Build at the chosen level first, then derive the others from it.

## Choose

Read the machine first (GPU, video memory, CPU, screen; on Windows `nvidia-smi` or `dxdiag`). Take the level the user names. If none is named, use **high** and say so. The numbers are starting points for a PC at 1080p; measure and correct them.

| | low | mid | high | extreme |
|---|---|---|---|---|
| Target | integrated or old GPU, 30-60 fps | 6 GB card, 60 fps | 8 GB card, 60 fps | newest cards, or photo mode |
| Frame time to stay under | 16.7-33 ms | 16.7 ms | 16.7 ms | 16.7 ms with upscaling |
| Triangles drawn | under 1 M | 1-3 M | 3-8 M | 8 M+ with virtual geometry or strict LOD |
| Textures | 512-1k | 1k | 2k | 4k near, 2k far |
| Bounced light, fixed room | baked, small map | baked + reflection probe | baked, fine map + probes | baked, finest map, ray traced reflections |
| Bounced light, changing scene | ambient probes | probes + reflection probes | live: SDFGI, Lumen or screen-space | ray traced GI or path tracing |
| Shadows (map size for all cascades together; some engines, such as Unity HDRP, ask for the size of one) | 1 cascade, 1024, hard | 2, 2048, small filter | 4, 4096, soft | 4+, 8192, contact hardening or ray traced |
| Ambient occlusion | none or baked | half size | GTAO | ray traced or GTAO full size |
| Reflections | one probe | probes | screen-space + probes | ray traced or planar, full size |
| Fog | distance fog | height fog | volumetric | volumetric, high resolution, all lights |
| Plants | 30 %, short range | 65 % | 100 % | 150 %, wind on all, long range |
| Materials | albedo, normal | + roughness, AO | + detail maps, parallax, wetness | + layered, subsurface, clear coat, displacement |
| Anti-aliasing | FXAA | MSAA 2x or TAA | TAA, upscaler at quality, or MSAA 2x + FXAA (the Godot preset) | DLAA, native AA or supersampling |
| Post | tonemap | + bloom, grading | + depth of field, motion blur option | + physical camera, lens effects as events |

Baked light is **not** a low setting. A fixed room keeps its bake at every level; only map size, shadows and screen effects differ. When live bounce is switched off for low and mid, something has to take its place (a bake, probes, or a designed ambient colour), or the room turns black there. Look at the low picture too.

## Detail by distance

- **LOD0** within arm's reach: bevels, screws, threads, stitching. **LOD1** about half, **LOD2** a quarter, then **impostor** or nothing.
- Switch when the error is below one pixel, not at a fixed distance. Fade or dither the switch.
- What the player holds or talks to gets the largest budget: weapon and hands 30-100 k triangles, main character 50-150 k, room prop 1-10 k, background prop under 1 k.

## Keywords for extreme

- Light: **path tracing**, **ReSTIR DI / GI**, **ray traced reflections, shadows, ambient occlusion**, **Lumen hardware ray tracing**, **radiance cache**, **DDGI**, **surfels**, **ray reconstruction / denoiser**, **many-light sampling (MegaLights)**, **area lights (LTC)**, **caustics**, **emissive geometry as light**, **reference path tracer** to compare against, **spectral or energy-conserving BRDF**.
- Geometry: **Nanite / virtual geometry**, **mesh shaders, meshlets**, **displacement / micro-mesh**, **photogrammetry scans**, **high-to-low normal baking**, **strand hair / groom**, **weighted normals**, **sub-pixel detail**, **cluster acceleration structures (RTX Mega Geometry)**, **opacity micromaps** for foliage.
- Surface: **multi-layer materials (Substrate, OpenPBR)**, **subsurface scattering profile**, **dual-lobe specular**, **thin-film iridescence**, **anisotropy**, **sheen**, **clear coat with own normal**, **micro-detail normals**, **virtual textures**, **UDIM**, **trim and decal layers**, **parallax occlusion with self shadow**.
- People: **facial capture**, **wrinkle maps**, **eye refraction and caustic**, **peach fuzz**, **light transmission through strand hair**, **muscle and cloth simulation**, **motion matching**.
- Air and water: **froxel volumetrics**, **volumetric clouds**, **atmospheric scattering**, **FFT ocean**, **water caustics**, **interactive ripples**, **fluid simulation**, **GPU particles with lighting**.
- Image: **physical camera units**, **AgX / ACES 2**, **HDR output**, **bokeh depth of field**, **per-object motion blur**, **DLAA**, **temporal super resolution**, **film halation**, **neural rendering** (fast changing; faces can turn uncanny, so keep the original look as the authority).

Extreme does not repair weak basics: composition, one clear key light, true scale and good roughness come first.

## Settings menu

Offer: preset (low to extreme, custom), upscaler and its mode, sharpness, frame generation, resolution, window mode, vertical sync, frame limit, and one option per row of the table. Show only what this machine and engine support. Changing one option turns the preset into "custom". For Godot 4 start from `scripts/godot/graphics_settings.gd`; it leaves baked light alone. Upscaler facts: `references/optimization.md`.
