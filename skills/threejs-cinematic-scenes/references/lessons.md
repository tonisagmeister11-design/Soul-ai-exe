# Bug catalogue: symptom → cause → fix

Every entry happened on a real build. Check this list before shipping.

| Symptom | Cause | Fix |
|---|---|---|
| Black blocks / NaN patches on some objects | a material not routed through `patch()` compiles the stock fog chunk against the replaced one | route every material through `patch()` |
| Flickering streaks from tiny glints | single-pixel HDR glints before the MSAA resolve | clamp luminance to ~14 in the atmosphere chunk |
| Leaves turn pale pink | sky alpha-composited after the scene with A2C foliage | draw the sky inside the scene pass |
| Shimmering shadows | AO noise rotating per frame | fixed per-pixel noise |
| A line blinking across the frame | streak source flickering behind leaves/birds | temporal smoothing of the streak source (0.14 s) |
| Whole image one sepia | global warm print + warm haze + warm dust | warm only highlights, cool shadows, blue-grey haze away from the sun |
| Mountains like pale cardboard | far haze too thick, no shading contrast | thinner uniform haze, rock shading, snow line, aerial perspective |
| "Brickwork" dashes on far peaks | sawtooth (`fract`) ledges in the normal perturbation | sine profile + early footprint fade |
| Terraces on tall peaks | peaks taller than the mesh resolution supports | lower/softer peaks or a denser mesh |
| Contour-line stripes on mountains | strata bands too strong after a contrast grade | weaken fine bands |
| Clouds sliced by flat vertical walls | a perfectly cylindrical clear zone in the coverage | ragged, wide-ramped edge |
| Clouds look like clippings | coverage cells never merge; strong erosion | low-frequency mass term, erosion 0.40, bigger billow tile |
| God rays gone after a "better" change | haze near the sun dimmed, storm darkened the sun-side clouds, or a new layer covered the gap | restore the bright sun-side sky for that shot; `storm:false`; per-shot old layout; per-shot shaft ramp |
| New cloud deck turns the sky into a white blanket | too much coverage/density/sun gain | sparse deck (offset −0.26, density 0.0012, gain 0.5) |
| Metal looks dull grey except for white stripes on edges | high metalness, low roughness, no cap; little sky reflection | soft-knee cap on direct specular, roughness ×0.6, env 1.9 |
| Many soft dots across the frame near bright areas | lens ghosts of many tiny glints | cap the glints at the source |
| Halo / doubled edge around objects, only in motion; coloured bands leak into the sky | reprojection motion blur gathers foreground pixels into the background | depth-aware gather (skip nearer samples) |
| That halo also crawls/jitters | shutter length follows the raw frame time | smooth `dt` for the shutter |
| Sudden jump in lighting mid-shot | the shadow map was following a distant vehicle and snapped back | follow only while the camera is with the vehicle |
| Bright edge rim that shimmers on a metal silhouette | grazing-angle specular and sky mirror on a sub-pixel strip | damp specular by `N·V` at grazing angles |
| Dust devil shows horizontal stripes after a few seconds | rotation by `omega·t` winds the noise | flow-map two-phase advection |
| Trees come out bare after "more leaves" | the leaf count changes the generator's random sequence | change thresholds, not counts |
| Near foliage looks polygonal | sharp low-poly branches close to the lens | heavy defocus for that shot |
| Vehicle jitters vertically | raw height sampling | Gaussian-smoothed height on a fixed grid + Catmull-Rom |
| Shadow of the vehicle "missing" | low sun ahead of the camera throws it behind, out of frame | move the sun or the camera for that shot |
| Raw HEVC concat plays with frames jumping back | Annex-B concat loses B-frame timestamps | encode each chunk to MP4, concat demuxer `-c copy` |
| Screenshot times out in headless tests | some frames take >30 s in SwiftShader | longer screenshot timeout; split the list |
| A rebuilt version renders without grain and storm | the look-variant key was substituted wrongly at build time; unknown keys fall back silently | grep the variant string in `dist/` before rendering or publishing |
| A subject-following shot shows a vertical seam in the sky | sky window built from boot-time poses; the subject is elsewhere at shot time | predict the subject at the shot's world time; widen the window ~15° |
| The same shot looks different every loop | flock state depends on the world-clock history | derive the camera from the subject and the landmark, not from fixed coordinates |
| Offline render crawls at 4–6 s/frame when nobody watches | Chrome throttles a window that is not in front | keep the tab in front; an agent polling the page with long-running scripts keeps it at full speed (~0.3 s/frame on M2 Max) |
| Cloud tops cut flat "with a ruler" | the density threshold rose with height only up to the planned top and then froze; heavy coverage grew clouds to the slab ceiling | keep the density falling above the top: `d -= max(y − topY, 0)·0.03`; soft-min ceilings |
| The cloud deck turns to squares / looks different on every play | cloud time from the page clock, drifting with seeks and frame drops | cloud time = trailer time (`10 + T`) |
| "Pixels" in the clouds next to the engine flame | half-res raymarch noise beside a very bright source | temporal accumulation with neighbourhood clamp; lower history weight near the flame |
| Black rectangles only on the user's Mac | `pow(x, 2.0)` with negative `x` is NaN on Metal (SwiftShader computes it) | write `x*x`; guard NaN in the composite |
| The jets' light reads as fog over the whole deck | a long tail in the light falloff | gathered falloff `1/(1+d²/55²)` and a weak tail |
| Close shots washed out by haze | a lit haze tuned for the wide shot; the close camera sits inside it | per-shot `mist` strength |
| The right side of the frame turned brown-yellow | the broad horizon glow pointed into the frame to make a "blaze" | keep the broad glow out of frame; add a narrow hot core |
| New detail hid the glowing rings under the hull | a solid deck at the rings' level, seen from slightly below | open truss instead of a solid plate |
| Frame looks flat next to the reference | lifted blacks (p1 18 vs 7), muted colour | black point, stronger S-curve, more colour; measure percentiles and saturation |
| One sound "cuts the ears" | a bright effect (engine surge) mixed hot on the climax | measure the >3 kHz share per layer in that window; −26 dB on that effect |
| Wrong credit on the end card of a finished film | credits copied from another project | check the end card's text before rendering; re-render only the tail and splice |
| Renders start by themselves after Chrome restarts | restored tabs of auto-render pages | auto-render pages run once (flag in `localStorage`) |
| Offline render slows from 0.3 to 2–10 s per frame | the tab is hidden (async read-back polls with throttled timers) or another live WebGL page shares the GPU | synchronous read-back, `MessageChannel` yields, keep the tab in front, close other live scenes |
