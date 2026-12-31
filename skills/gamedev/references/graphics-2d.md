# 2D and pixel art

Contents: symptoms, pixel art, painted and vector, light and depth, motion, check.
Bold words are the terms to search for together with the engine name.

## Symptom to technique

| Looks | Usual cause | First try |
|---|---|---|
| blurry pixel art | bilinear filter, mipmaps, lossy compression | **point / nearest filter**, no mipmaps, no compression |
| shimmering, uneven pixels | non-integer scale, sprites between pixels | **integer scaling**, **pixel perfect camera**, one pixel size for all art |
| flat | same contrast and saturation on every layer | **parallax** layers, **atmospheric perspective**, darker or blurred foreground frame |
| hard to read | player and background share value or hue | **value separation**, outline or rim colour on actors, quieter background |
| repeated | one tile everywhere | **tile variants** with weights, **autotiling** with edge and corner pieces, decals over seams |
| floating | no contact | blob shadow, contact pixels, dust on landing |
| stiff | few frames, constant timing | uneven **frame timing**, **anticipation**, **smear frames**, **follow-through** |
| halo at sprite edges | alpha bleeding | **premultiplied alpha** or colour padding, **atlas extrude** |
| mixed, cheap | assets from different sources | one **limited palette**, one light direction, one outline rule, one texel size |

## Pixel art

- Fix the base resolution and palette first. **Hue shifting**: shadows move to cool, lights to warm.
- One light direction for all sprites. Avoid **pillow shading** and **jaggies**; use **selective outlining**.
- Rotating and scaling break the grid: draw the angles, or render to the base resolution and scale the whole picture.

## Painted and vector

- Author at the largest target resolution; mipmaps on if sprites are shown smaller.
- **9-slice** for panels and platforms. **Skeletal animation** for large characters, **mesh deformation** for cloth and hair.

## Light and depth

- **2D lights** with **normal maps** for sprites that need volume; baked light in the art for the rest.
- **Ambient tint** per place or time, light shapes at windows and lamps, soft **vignette**.
- **Y-sorting** for top-down so that things overlap correctly.

## Motion

- Idle life: breathing, flags, grass, water, dust motes. **Squash and stretch** that keeps the volume.
- Camera: **look-ahead**, dead zone, smoothing, limits at the level edge; snap to pixels after smoothing.

## Check

Look at 1x and at the largest window, standing and moving, slow scroll (shimmer), odd resolutions (black bars, not stretching), and a greyscale picture: player, danger and pickup must still stand out.
