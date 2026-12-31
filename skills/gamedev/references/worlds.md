# Building a world

Contents: which kind, order of work, keywords by kind, check.

## Which kind

| Kind | Core technique | Largest risk |
|---|---|---|
| open world | **heightmap terrain**, **world streaming / partition**, **biomes**, **HLOD**, **floating origin** | empty land, memory |
| FPS level | **blockout**, **three lanes**, **cover spacing**, **sight lines**, **spawn logic**, **modular kit** | bad flow behind good looks |
| voxel (block world) | **chunks**, **greedy meshing**, **3D noise caves**, **palette compression**, **flood-fill light** | mesh rebuild stutter |
| dungeon, roguelike | **BSP rooms**, **wave function collapse**, **room graph**, **seeded runs** | rooms that feel equal |
| island, survival | **radial falloff mask**, **erosion**, **resource spread** | walking without goals |
| city | **road graph**, **L-system streets**, **lot subdivision**, **facade grammar**, **interior mapping** | draw calls |
| interior, story | **modular rooms**, **set dressing**, **portals / occlusion** | wrong scale |
| planet, space | **cube sphere**, **quadtree LOD**, **double precision or origin shift** | precision |

## Order of work

1. One screenshot-sized piece at final quality (**vertical slice**), then widen.
2. Shape: **fractal noise (fBm)**, **domain warping**, **ridged noise**, then **hydraulic and thermal erosion**, rivers that run downhill, roads that follow the land.
3. Biomes from height, slope, moisture and temperature; blended borders.
4. Landmarks and paths by hand or by rule, one visible goal from every viewpoint.
5. Scatter with **Poisson disk**, density maps and clusters; own random stream per layer, one fixed seed.
6. Life: wind, animals, weather, day and night, sound beds.
7. Budget: chunks, streaming ring, LOD, culling. Measure while moving fast, not only standing still.

## Check

Walk from start to goal without a map. Look for: seams between chunks, floating plants, walls that cannot be climbed out of, water uphill, repeated rocks, pop-in, stutter at chunk borders. The same seed has to give the same world.
