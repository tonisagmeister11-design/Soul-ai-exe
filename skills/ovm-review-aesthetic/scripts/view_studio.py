"""Zero-dependency Blender 4.x/5.x multi-focal, multi-mode studio capture tool.

Features:
- Focal-length presets (`300mm` / `150mm` / `120mm` / `85mm` / `50mm` / `ortho`
  or custom numeric mm) and turntable / inspection views.
- Iterative NDC `fit_view` camera framing (eliminates AABB 3/4 clipping) plus
  empty-frame & coverage self-diagnosis.
- Non-intrusive foreground `GPUOffScreen.draw_view3d` capture with an 8x8 RGB
  readback corruption probe (falling back automatically to `render.opengl` or
  Workbench/EEVEE render when headless or when GPU readback is degraded).
- Linked-mesh-safe `parts_color` ID pass (temporarily copies `ob.data` when
  `ob.data.users > 1` so `Alt+D` linked duplicates never cross-contaminate).
- Cross-round framing lock (`--lock <prev_meta.json>`) and multi-frame capture
  (`--frames 1,61,150`) for pixel-exact same-camera before/after comparison,
  with automatic guards against timeline camera markers, VSE, compositing, and
  render border hijacking (all restored cleanly on exit).
- Strict-replication orthographic helpers: `--ortho-align bottom` (uniform ground
  line + shared horizontal ortho scale across front/side/back/left/right) and
  `--overlay-ref <view>=<path>` (1:1 semi-transparent render-over-reference check).
- Auto-adapts EEVEE engine name (`BLENDER_EEVEE` on 5.0+ vs `BLENDER_EEVEE_NEXT`
  on 4.2-4.x) and stitches contact sheets with zero `PIL`/`ffmpeg` dependency.
- Side-by-side `--ref` compositing (PNG/JPG/WEBP via native `bpy.data.images.load`)
  placing reference / style-benchmark images on the left of `--contact-sheet`.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
import zlib

import bpy
from mathutils import Matrix, Vector
import numpy as np

VIEW_DIRECTIONS = {
    "front": (Vector((0.0, -1.0, 0.0)), Vector((0.0, 0.0, 1.0))),
    "back": (Vector((0.0, 1.0, 0.0)), Vector((0.0, 0.0, 1.0))),
    "side": (Vector((1.0, 0.0, 0.0)), Vector((0.0, 0.0, 1.0))),
    "right": (Vector((1.0, 0.0, 0.0)), Vector((0.0, 0.0, 1.0))),
    "left": (Vector((-1.0, 0.0, 0.0)), Vector((0.0, 0.0, 1.0))),
    "three_quarter": (Vector((0.62, -0.78, 0.16)).normalized(), Vector((0.0, 0.0, 1.0))),
    "three_quarter_right": (Vector((-0.62, -0.78, 0.16)).normalized(), Vector((0.0, 0.0, 1.0))),
    "back_three_quarter": (Vector((0.62, 0.78, 0.18)).normalized(), Vector((0.0, 0.0, 1.0))),
    "low_three_quarter": (Vector((0.58, -0.78, -0.22)).normalized(), Vector((0.0, 0.0, 1.0))),
    "top": (Vector((0.0, 0.0, 1.0)), Vector((0.0, 1.0, 0.0))),
}

HORIZONTAL_ORTHO_VIEWS = {"front", "back", "side", "right", "left"}


def _png_chunk(tag, payload):
    crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
    return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)


def write_png_rgba(path, rgba_u8):
    """Write an (H, W, 4) uint8 top-down array as a lossless 8-bit RGBA PNG (zero deps)."""
    h, w, c = rgba_u8.shape
    if c != 4:
        raise ValueError("Expected (H, W, 4) uint8 RGBA array")
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    raw = b"".join(b"\x00" + rgba_u8[y].tobytes() for y in range(h))
    compressed = zlib.compress(raw, level=6)
    data = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", compressed)
        + _png_chunk(b"IEND", b"")
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def load_image_rgba_via_blender(path):
    """Load a PNG/JPG/WEBP image via Blender into a top-down (H, W, 4) uint8 numpy array."""
    resolved = Path(path).resolve()
    if not resolved.is_file():
        raise FileNotFoundError(f"Image file not found: {resolved}")
    img = bpy.data.images.load(str(resolved), check_existing=False)
    try:
        w, h = img.size[0], img.size[1]
        if w <= 0 or h <= 0:
            raise ValueError(f"Failed to decode image via Blender (size={w}x{h}): {resolved}")
        buf = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        arr = buf.reshape((h, w, 4))
        # Blender images are bottom-up; flip vertically to top-down PNG orientation.
        arr = np.flipud(arr)
        return np.clip(np.rint(arr * 255.0), 0, 255).astype(np.uint8)
    finally:
        bpy.data.images.remove(img)


load_png_rgba_via_blender = load_image_rgba_via_blender


def resize_rgba_numpy(rgba_u8, target_w, target_h):
    """Anti-aliased pure-NumPy RGBA resize (box pre-decimation + bilinear)."""
    src = rgba_u8.astype(np.float32)
    sh, sw, _ = src.shape
    target_w = max(1, int(target_w))
    target_h = max(1, int(target_h))
    if sh == target_h and sw == target_w:
        return rgba_u8.copy()

    # Box-filter integer pre-decimation when downscaling >=2x to avoid aliasing.
    ky = max(1, sh // target_h)
    kx = max(1, sw // target_w)
    if ky > 1 or kx > 1:
        trim_h = (sh // ky) * ky
        trim_w = (sw // kx) * kx
        src = src[:trim_h, :trim_w].reshape(trim_h // ky, ky, trim_w // kx, kx, 4).mean(axis=(1, 3))
        sh, sw, _ = src.shape
        if sh == target_h and sw == target_w:
            return np.clip(np.rint(src), 0, 255).astype(np.uint8)

    ys = (np.arange(target_h, dtype=np.float32) + 0.5) * (sh / target_h) - 0.5
    xs = (np.arange(target_w, dtype=np.float32) + 0.5) * (sw / target_w) - 0.5
    ys = np.clip(ys, 0.0, max(sh - 1, 0))
    xs = np.clip(xs, 0.0, max(sw - 1, 0))

    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = np.minimum(y0 + 1, sh - 1)
    x1 = np.minimum(x0 + 1, sw - 1)
    wy = (ys - y0)[:, None, None]
    wx = (xs - x0)[None, :, None]

    top = src[y0][:, x0] * (1.0 - wx) + src[y0][:, x1] * wx
    bot = src[y1][:, x0] * (1.0 - wx) + src[y1][:, x1] * wx
    out = top * (1.0 - wy) + bot * wy
    return np.clip(np.rint(out), 0, 255).astype(np.uint8)


def fit_image_into_slot(rgba_u8, slot_w, slot_h, bg_rgba=(32, 34, 38, 255), align="center"):
    """Fit an image into (slot_w, slot_h) preserving aspect ratio over neutral dark-gray padding."""
    sh, sw = rgba_u8.shape[:2]
    scale = min(slot_w / max(sw, 1), slot_h / max(sh, 1))
    new_w = max(1, min(slot_w, int(round(sw * scale))))
    new_h = max(1, min(slot_h, int(round(sh * scale))))
    resized = resize_rgba_numpy(rgba_u8, new_w, new_h)

    slot = np.full((slot_h, slot_w, 4), bg_rgba, dtype=np.uint8)
    y0 = (slot_h - new_h) if align == "bottom" else ((slot_h - new_h) // 2)
    x0 = (slot_w - new_w) // 2

    # Alpha-composite over neutral dark gray so transparent PNG/WEBP cutouts display cleanly.
    alpha = resized[:, :, 3:4].astype(np.float32) / 255.0
    fg_rgb = resized[:, :, :3].astype(np.float32)
    bg_rgb = np.array(bg_rgba[:3], dtype=np.float32)[None, None, :]
    blended_rgb = np.clip(np.rint(fg_rgb * alpha + bg_rgb * (1.0 - alpha)), 0, 255).astype(np.uint8)
    slot[y0:y0 + new_h, x0:x0 + new_w, :3] = blended_rgb
    slot[y0:y0 + new_h, x0:x0 + new_w, 3] = 255
    return slot


def composite_overlay_image(render_path, ref_path, out_path, *, alpha=0.45, align="center"):
    """Blend rendered view PNG over a fitted reference image for 1:1 silhouette checking."""
    ren = load_image_rgba_via_blender(render_path)
    ref = load_image_rgba_via_blender(ref_path)
    h, w = ren.shape[:2]
    ref_slot = fit_image_into_slot(ref, w, h, bg_rgba=(220, 220, 224, 255), align=align)
    a = max(0.0, min(1.0, float(alpha)))
    ren_rgb = ren[:, :, :3].astype(np.float32)
    ref_rgb = ref_slot[:, :, :3].astype(np.float32)
    out = np.empty((h, w, 4), dtype=np.uint8)
    out[:, :, :3] = np.clip(np.rint(ref_rgb * (1.0 - a) + ren_rgb * a), 0, 255).astype(np.uint8)
    out[:, :, 3] = 255
    write_png_rgba(out_path, out)
    return {"path": str(out_path), "width": w, "height": h, "alpha": round(a, 3), "ref_path": str(ref_path)}


def parse_overlay_refs(raw_items, views):
    """Parse repeatable --overlay-ref entries (`view=path` or bare `path` for views[0])."""
    mapping = {}
    if not raw_items:
        return mapping
    default_view = views[0] if views else "front"
    for item in raw_items:
        if "=" in item:
            vname, pstr = item.split("=", 1)
            vname = vname.strip()
            pstr = pstr.strip()
        else:
            vname, pstr = default_view, item.strip()
        if vname not in VIEW_DIRECTIONS:
            raise ValueError(f"Unknown overlay view '{vname}'. Valid: {sorted(VIEW_DIRECTIONS)}")
        resolved = Path(pstr).resolve()
        if not resolved.is_file():
            raise FileNotFoundError(f"Overlay reference image not found: {resolved}")
        mapping[vname] = resolved
    return mapping


def stitch_contact_sheet(image_paths, out_path, cols=2, pad=4, ref_paths=None):
    """Stitch rendered view PNGs (plus optional left-column --ref images) without PIL or ffmpeg."""
    bg_rgba = (32, 34, 38, 255)
    divider_rgba = (66, 70, 78, 255)

    imgs = [load_image_rgba_via_blender(p) for p in image_paths]
    if not imgs:
        return None
    cell_h, cell_w = imgs[0].shape[:2]
    cols = max(1, min(cols, len(imgs)))
    rows = math.ceil(len(imgs) / cols)
    grid_w = cols * cell_w + (cols + 1) * pad
    grid_h = rows * cell_h + (rows + 1) * pad

    resolved_refs = [Path(p).resolve() for p in (ref_paths or ())]
    ref_imgs = [load_image_rgba_via_blender(p) for p in resolved_refs]

    if ref_imgs:
        n_refs = len(ref_imgs)
        out_h = max(grid_h, n_refs * 64 + (n_refs + 1) * pad)
        avail_h = out_h - (n_refs + 1) * pad
        base_slot_h = max(1, avail_h // n_refs)
        max_nat_w = max(
            base_slot_h * (ri.shape[1] / max(ri.shape[0], 1))
            for ri in ref_imgs
        )
        ref_col_w = int(round(max(max(64, cell_w // 2), min(max_nat_w, max(cell_w, grid_w)))))
        div_w = 2
        grid_x0 = pad + ref_col_w + pad + div_w
        out_w = grid_x0 + grid_w
        canvas = np.full((out_h, out_w, 4), bg_rgba, dtype=np.uint8)

        # Left column: aspect-ratio-preserving reference / style-benchmark slots.
        cur_y = pad
        for idx, ref_arr in enumerate(ref_imgs):
            slot_h = (out_h - pad - cur_y) if idx == n_refs - 1 else base_slot_h
            slot_tile = fit_image_into_slot(ref_arr, ref_col_w, slot_h, bg_rgba=bg_rgba)
            canvas[cur_y:cur_y + slot_h, pad:pad + ref_col_w] = slot_tile
            cur_y += slot_h + pad

        # Subtle vertical divider separating reference column (left) from rendered grid (right).
        div_x = pad + ref_col_w + pad
        canvas[pad:out_h - pad, div_x:div_x + div_w] = divider_rgba
    else:
        grid_x0 = 0
        out_w = grid_w
        out_h = grid_h
        ref_col_w = 0
        canvas = np.full((out_h, out_w, 4), bg_rgba, dtype=np.uint8)

    grid_y_off = (out_h - grid_h) // 2
    for idx, tile in enumerate(imgs):
        r, c = divmod(idx, cols)
        y0 = grid_y_off + pad + r * (cell_h + pad)
        x0 = grid_x0 + pad + c * (cell_w + pad)
        th, tw = min(tile.shape[0], cell_h), min(tile.shape[1], cell_w)
        canvas[y0:y0 + th, x0:x0 + tw] = tile[:th, :tw]

    write_png_rgba(out_path, canvas)
    meta = {"path": str(out_path), "width": out_w, "height": out_h, "grid": [rows, cols]}
    if resolved_refs:
        meta["ref_count"] = len(resolved_refs)
        meta["ref_paths"] = [str(p) for p in resolved_refs]
        meta["ref_column_width"] = ref_col_w
    return meta


def select_eevee_engine():
    """Return the valid EEVEE engine identifier across Blender 4.2+ and 5.x."""
    if bpy.app.version >= (5, 0, 0):
        return "BLENDER_EEVEE"
    return "BLENDER_EEVEE_NEXT"


def pick_studio_light(candidates, light_type="MATCAP"):
    available = {
        sl.name for sl in bpy.context.preferences.studio_lights if sl.type == light_type
    }
    for name in candidates:
        if name in available:
            return name
    return None


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def deterministic_part_linear_rgb(name):
    """Deterministic MD5-hashed distinct sRGB color converted to linear RGB."""
    digest = hashlib.md5(name.encode("utf-8")).digest()
    hue = (digest[0] * 256 + digest[1]) / 65535.0
    sat = 0.58 + (digest[2] / 255.0) * 0.28
    val = 0.70 + (digest[3] / 255.0) * 0.22
    # HSV to sRGB
    i = int(hue * 6.0)
    f = hue * 6.0 - i
    p = val * (1.0 - sat)
    q = val * (1.0 - f * sat)
    t = val * (1.0 - (1.0 - f) * sat)
    r, g, b = [
        (val, t, p), (q, val, p), (p, val, t),
        (p, q, val), (t, p, val), (val, p, q),
    ][i % 6]
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), 1.0)


def sample_world_points(objects, graph, max_points_per_obj=4000):
    """Collect evaluated world-space vertex positions (Blender 5.2+ safe, no collection slicing)."""
    all_pts = []
    for obj in objects:
        ev = obj.evaluated_get(graph)
        if not ev.is_evaluated:
            continue
        mesh = ev.to_mesh()
        try:
            if mesh is None or not mesh.vertices:
                continue
            n = len(mesh.vertices)
            flat = np.empty(n * 3, dtype=np.float32)
            mesh.vertices.foreach_get("co", flat)
            pts = flat.reshape((n, 3))
            if n > max_points_per_obj:
                step = max(1, n // max_points_per_obj)
                pts = pts[::step]
            mw = np.array(ev.matrix_world, dtype=np.float64)
            ones = np.ones((pts.shape[0], 1), dtype=np.float64)
            hom = np.hstack([pts.astype(np.float64), ones])
            world = (hom @ mw.T)[:, :3]
            all_pts.append(world)
        finally:
            ev.to_mesh_clear()

    if not all_pts:
        return np.zeros((0, 3), dtype=np.float64)
    return np.vstack(all_pts)


def build_camera_basis(cam_dir, world_up):
    """Return right, up, cam_z (pointing from target toward camera) unit Vectors."""
    cam_z = cam_dir.normalized()
    right = world_up.cross(cam_z)
    if right.length < 1e-6:
        fallback = Vector((1.0, 0.0, 0.0)) if abs(cam_z.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        right = fallback.cross(cam_z)
    right.normalize()
    up = cam_z.cross(right).normalized()
    return right, up, cam_z


def fit_camera_ndc(
    points,
    cam_dir,
    world_up,
    *,
    lens_mode,
    lens_mm,
    res_x,
    res_y,
    margin=1.15,
    ortho_align="center",
    forced_ortho_scale=None,
    bottom_pad_ratio=0.02,
):
    """Iteratively solve camera location & ortho_scale to tightly fit points in NDC."""
    right, up, cam_z = build_camera_basis(cam_dir, world_up)
    r_np = np.array(right, dtype=np.float64)
    u_np = np.array(up, dtype=np.float64)
    z_np = np.array(cam_z, dtype=np.float64)

    lo = points.min(axis=0)
    hi = points.max(axis=0)
    center = 0.5 * (lo + hi)
    radius = max(float(np.linalg.norm(hi - lo)) * 0.5, 1e-4)

    rel = points - center
    px = rel @ r_np
    py = rel @ u_np
    pz = rel @ z_np  # Positive = closer to camera along cam_z.

    aspect = res_x / max(res_y, 1)
    sensor_w = 36.0
    if aspect >= 1.0:
        eff_sw = sensor_w
        eff_sh = sensor_w / aspect
    else:
        eff_sh = sensor_w
        eff_sw = sensor_w * aspect

    # Always center horizontally along camera right axis.
    shift_x = 0.5 * (px.min() + px.max())

    if lens_mode == "ORTHO":
        span_x = max(float(px.max() - px.min()), 1e-4)
        span_y = max(float(py.max() - py.min()), 1e-4)
        if forced_ortho_scale is not None:
            ortho_scale = float(forced_ortho_scale)
        elif aspect >= 1.0:
            ortho_scale = max(span_x, span_y * aspect) * margin
        else:
            ortho_scale = max(span_y, span_x / aspect) * margin
        if aspect >= 1.0:
            half_w = ortho_scale * 0.5
            half_h = half_w / aspect
        else:
            half_h = ortho_scale * 0.5
            half_w = half_h * aspect

        if ortho_align == "bottom":
            # Pin model bottom (py.min()) near bottom edge with fixed small margin while preventing top clipping.
            slack_ratio = max(0.0, 1.0 - span_y / max(2.0 * half_h, 1e-6))
            eff_pad = min(max(0.0, float(bottom_pad_ratio)), slack_ratio * 0.5)
            shift_y = float(py.min()) + half_h * (1.0 - 2.0 * eff_pad)
        else:
            shift_y = 0.5 * (py.min() + py.max())

        center = center + shift_x * r_np + shift_y * u_np
        px = px - shift_x
        py = py - shift_y
        dist = float(pz.max()) + max(radius * 2.5, 0.5)
        ndc_x = px / max(half_w, 1e-6)
        ndc_y = py / max(half_h, 1e-6)
    else:
        shift_y = 0.5 * (py.min() + py.max())
        center = center + shift_x * r_np + shift_y * u_np
        px = px - shift_x
        py = py - shift_y
        ortho_scale = None
        tan_x = (eff_sw * 0.5) / lens_mm
        tan_y = (eff_sh * 0.5) / lens_mm
        min_front = float(pz.max()) + max(radius * 0.05, 1e-3)
        dist = max(min_front + radius / max(min(tan_x, tan_y), 1e-4), min_front + 0.05)

        for _ in range(40):
            depth = dist - pz
            if depth.min() <= 1e-4:
                dist += (1e-3 - float(depth.min())) + radius * 0.25
                continue
            nx = np.abs(px) / (depth * tan_x)
            ny = np.abs(py) / (depth * tan_y)
            worst = float(max(nx.max(), ny.max()))
            if worst <= 1e-6:
                break
            target_worst = 1.0 / margin
            ratio = worst / target_worst
            if abs(ratio - 1.0) < 1e-4:
                break
            # Exact perspective scaling around mean depth keeps convergence fast and monotone.
            step_dist = dist * ratio
            dist = max(min_front + 1e-3, 0.5 * dist + 0.5 * step_dist if ratio < 0.5 else step_dist)

        depth = np.maximum(dist - pz, 1e-6)
        ndc_x = px / (depth * tan_x)
        ndc_y = py / (depth * tan_y)

    cam_loc = Vector(center + z_np * dist)
    rot_mat = Matrix((
        (right.x, up.x, cam_z.x, 0.0),
        (right.y, up.y, cam_z.y, 0.0),
        (right.z, up.z, cam_z.z, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    ))
    cam_matrix = Matrix.Translation(cam_loc) @ rot_mat

    inside_mask = (np.abs(ndc_x) <= 1.0) & (np.abs(ndc_y) <= 1.0)
    max_abs = float(max(np.abs(ndc_x).max(), np.abs(ndc_y).max()))
    min_margin_ndc = 1.0 - max_abs
    min_margin_px = min_margin_ndc * 0.5 * min(res_x, res_y)

    return {
        "matrix_world": cam_matrix,
        "location": [round(float(v), 5) for v in cam_loc],
        "look_at": [round(float(v), 5) for v in center],
        "distance": round(float(dist), 5),
        "ortho_scale": round(float(ortho_scale), 5) if ortho_scale is not None else None,
        "clip_start": max(1e-4, dist * 0.01),
        "clip_end": max(100.0, dist * 20.0),
        "in_frame_ratio": round(float(inside_mask.mean()), 4),
        "min_margin_px": round(float(min_margin_px), 2),
    }


def probe_gpu_offscreen_health():
    """Verify GPUOffScreen readback integrity using an 8x8 known RGBA clear test."""
    if bpy.app.background:
        return False, "background_mode"
    try:
        import gpu
        off = gpu.types.GPUOffScreen(8, 8)
        try:
            with off.bind():
                fb = gpu.state.active_framebuffer_get()
                fb.clear(color=(25.0 / 255.0, 153.0 / 255.0, 51.0 / 255.0, 1.0))
            buf = off.texture_color.read()
            arr = np.array(buf, dtype=np.float32)
            if arr.max() <= 1.01:
                arr = np.rint(arr * 255.0)
            arr = arr.reshape((-1, 4))
            expected = np.array([25.0, 153.0, 51.0, 255.0], dtype=np.float32)
            max_err = float(np.abs(arr - expected).max())
            if max_err > 3.0:
                return False, f"readback_corrupted_max_err={max_err:.1f}"
            return True, "ok"
        finally:
            off.free()
    except Exception as exc:
        return False, f"{type(exc).__name__}: {exc}"


def _try_offscreen_capture(cam_obj, out_path, res_x, res_y):
    """Non-intrusive foreground GPUOffScreen.draw_view3d capture without moving user viewport."""
    import gpu
    win = bpy.context.window
    screen = win.screen if win else None
    area = next((a for a in screen.areas if a.type == "VIEW_3D"), None) if screen else None
    region = next((r for r in area.regions if r.type == "WINDOW"), None) if area else None
    if not (area and region):
        return False, "no_view3d_region"

    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    space = area.spaces.active
    vm = cam_obj.matrix_world.inverted()
    pm = cam_obj.calc_matrix_camera(depsgraph, x=res_x, y=res_y)
    prev_show_empty = getattr(space, "show_object_viewport_empty", None)
    off = gpu.types.GPUOffScreen(res_x, res_y)
    try:
        # Temporarily hide viewport Reference Image Empties (e.g. REF_Sheets) so they never pollute studio passes.
        if prev_show_empty is not None:
            space.show_object_viewport_empty = False
        off.draw_view3d(
            scene,
            bpy.context.view_layer,
            space,
            region,
            vm,
            pm,
            do_color_management=True,
        )
        raw = np.array(off.texture_color.read(), dtype=np.float32)
        if raw.max() <= 1.01:
            raw = np.clip(np.rint(raw * 255.0), 0, 255)
        rgba = np.flipud(raw.reshape((res_y, res_x, 4)).astype(np.uint8))
        write_png_rgba(out_path, rgba)
        return True, "gpu_offscreen"
    finally:
        if prev_show_empty is not None:
            space.show_object_viewport_empty = prev_show_empty
        off.free()


class PartsColorGuard:
    """Temporarily assign deterministic ID colors with linked-mesh (`users > 1`) isolation."""

    def __init__(self, objects):
        self.objects = list(objects)
        self._saved = []
        self._temp_meshes = []
        self._temp_mats = []

    def __enter__(self):
        legend = {}
        for obj in self.objects:
            orig_data = obj.data
            orig_mats = list(orig_data.materials)
            orig_links = [slot.link for slot in obj.material_slots]
            orig_obj_mats = [slot.material for slot in obj.material_slots]
            self._saved.append((obj, orig_data, orig_mats, orig_links, orig_obj_mats))

            if orig_data.users > 1:
                temp_mesh = orig_data.copy()
                self._temp_meshes.append(temp_mesh)
                obj.data = temp_mesh

            rgba = deterministic_part_linear_rgb(obj.name)
            mat = bpy.data.materials.new(name=f"_ovm_part_{obj.name}")
            mat.diffuse_color = rgba
            if bpy.app.version < (5, 0, 0):
                mat.use_nodes = False
            self._temp_mats.append(mat)
            obj.data.materials.clear()
            obj.data.materials.append(mat)
            legend[obj.name] = [round(c, 4) for c in rgba[:3]]
        return legend

    def __exit__(self, exc_type, exc, tb):
        for obj, orig_data, orig_mats, orig_links, orig_obj_mats in self._saved:
            obj.data = orig_data
            orig_data.materials.clear()
            for m in orig_mats:
                orig_data.materials.append(m)
            for idx, link_mode in enumerate(orig_links):
                if idx < len(obj.material_slots):
                    obj.material_slots[idx].link = link_mode
                    if link_mode == "OBJECT":
                        obj.material_slots[idx].material = orig_obj_mats[idx]
        for tm in self._temp_meshes:
            bpy.data.meshes.remove(tm)
        for mat in self._temp_mats:
            bpy.data.materials.remove(mat)


def parse_lens(lens_arg):
    raw = lens_arg.strip().lower()
    if raw == "ortho":
        return "ORTHO", 50.0
    if raw.endswith("mm"):
        raw = raw[:-2]
    val = float(raw)
    if not math.isfinite(val) or val <= 0:
        raise ValueError(f"Invalid lens value: {lens_arg}")
    return "PERSP", val


def _effective_render_visible_names(view_layer):
    names = set()

    def _walk(lc, excluded, ren_hidden):
        coll = lc.collection
        ex = excluded or bool(lc.exclude)
        rh = ren_hidden or bool(coll.hide_render)
        if not ex and not rh:
            for obj in coll.objects:
                if not obj.hide_render:
                    names.add(obj.name)
        for child in lc.children:
            _walk(child, ex, rh)

    _walk(view_layer.layer_collection, False, False)
    return names


def _fit_from_locked_entry(entry, view_name, *, res_x, res_y):
    """Reconstruct exact camera transform and clip/ortho parameters from a prior view report."""
    cam_loc = Vector(entry["camera_location"])
    look_at = Vector(entry["look_at"])
    cam_vec = cam_loc - look_at
    dist = max(float(cam_vec.length), 1e-4)
    cam_dir = cam_vec / dist
    world_up = VIEW_DIRECTIONS[view_name][1]
    right, up, cam_z = build_camera_basis(cam_dir, world_up)
    rot_mat = Matrix((
        (right.x, up.x, cam_z.x, 0.0),
        (right.y, up.y, cam_z.y, 0.0),
        (right.z, up.z, cam_z.z, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    ))
    cam_matrix = Matrix.Translation(cam_loc) @ rot_mat
    return {
        "matrix_world": cam_matrix,
        "location": [round(float(v), 5) for v in cam_loc],
        "look_at": [round(float(v), 5) for v in look_at],
        "distance": round(float(entry.get("distance", dist)), 5),
        "ortho_scale": entry.get("ortho_scale"),
        "clip_start": float(entry.get("clip_start", max(1e-4, dist * 0.01))),
        "clip_end": float(entry.get("clip_end", max(100.0, dist * 20.0))),
        "in_frame_ratio": None,
        "min_margin_px": None,
    }


def render_studio(
    *,
    object_names=None,
    lens_arg="120mm",
    mode="clay",
    views=("front", "three_quarter", "side", "back"),
    frames=None,
    lock_path=None,
    res_x=512,
    res_y=512,
    margin=1.15,
    ortho_align="center",
    uniform_ortho_scale=False,
    out_dir=Path("work/views"),
    contact_sheet=None,
    ref_paths=None,
    overlay_refs=None,
    overlay_alpha=0.45,
    backend="auto",
    visibility="auto",
):
    resolved_refs = [Path(p).resolve() for p in (ref_paths or ())]
    for ref_p in resolved_refs:
        if not ref_p.is_file():
            raise FileNotFoundError(f"Reference image not found: {ref_p}")
    resolved_overlays = parse_overlay_refs(overlay_refs, list(views))

    locked_views = {}
    locked_lens_mode = None
    locked_lens_mm = None
    resolved_lock = None
    if lock_path:
        resolved_lock = Path(lock_path).resolve()
        if not resolved_lock.is_file():
            raise FileNotFoundError(f"Lock report not found: {resolved_lock}")
        prev_meta = json.loads(resolved_lock.read_text(encoding="utf-8"))
        locked_lens_mode = prev_meta.get("lens_mode")
        locked_lens_mm = prev_meta.get("lens_mm")
        for ve in prev_meta.get("views", []):
            vname = ve.get("view")
            if vname and vname not in locked_views:
                locked_views[vname] = ve

    ctx = bpy.context
    scene = ctx.scene
    graph = ctx.evaluated_depsgraph_get()

    all_meshes = [o for o in ctx.view_layer.objects if o.type == "MESH"]
    render_vis_names = _effective_render_visible_names(ctx.view_layer)
    vp_hidden_ren_vis_count = sum(
        1 for o in all_meshes if (not o.visible_get()) and (o.name in render_vis_names)
    )
    resolved_vis = visibility
    if resolved_vis == "auto":
        resolved_vis = "render" if (bpy.app.background or backend == "render") else "viewport"

    if resolved_vis == "viewport":
        pool = [o for o in all_meshes if o.visible_get()]
    elif resolved_vis == "render":
        pool = [o for o in all_meshes if o.name in render_vis_names]
    elif resolved_vis == "all":
        pool = all_meshes
    else:
        raise ValueError(f"Unsupported visibility mode: {visibility}")

    if object_names:
        wanted = set(object_names)
        targets = [o for o in pool if o.name in wanted]
        missing = wanted - {o.name for o in targets}
        if missing:
            raise ValueError(f"Missing or hidden target objects (visibility={resolved_vis}): {sorted(missing)}")
    else:
        targets = pool
    if not targets:
        raise ValueError(f"No mesh objects to frame (visibility={resolved_vis})")

    lens_mode, lens_mm = parse_lens(lens_arg)
    if locked_lens_mode:
        lens_mode = locked_lens_mode
        if locked_lens_mode == "PERSP" and locked_lens_mm is not None:
            lens_mm = float(locked_lens_mm)
    out_dir.mkdir(parents=True, exist_ok=True)

    # Snapshot scene render, frame, marker & shading settings so the user's file is never left dirty.
    r = scene.render
    sh = scene.display.shading
    vs = scene.view_settings
    saved_marker_cams = [(m, m.camera) for m in scene.timeline_markers if m.camera is not None]
    saved_state = {
        "engine": r.engine,
        "res_x": r.resolution_x,
        "res_y": r.resolution_y,
        "res_pct": r.resolution_percentage,
        "use_compositing": r.use_compositing,
        "use_sequencer": r.use_sequencer,
        "use_border": r.use_border,
        "file_format": r.image_settings.file_format,
        "color_mode": r.image_settings.color_mode,
        "filepath": r.filepath,
        "camera": scene.camera,
        "frame_current": scene.frame_current,
        "light": sh.light,
        "color_type": sh.color_type,
        "studio_light": sh.studio_light,
        "single_color": tuple(sh.single_color),
        "show_cavity": sh.show_cavity,
        "show_shadows": sh.show_shadows,
        "show_object_outline": sh.show_object_outline,
        "bg_type": sh.background_type,
        "bg_color": tuple(sh.background_color),
        "view_transform": vs.view_transform,
    }

    explicit_frames = list(dict.fromkeys(int(f) for f in frames)) if frames else None
    capture_frames = explicit_frames if explicit_frames is not None else [scene.frame_current]

    cam_data = bpy.data.cameras.new("_ovm_studio_cam")
    cam_obj = bpy.data.objects.new("_ovm_studio_cam", cam_data)
    scene.collection.objects.link(cam_obj)
    temp_wire_objs = []
    temp_wire_mats = []
    parts_guard = None
    parts_legend = None

    try:
        # Clear timeline camera markers & hijacking render switches (restored cleanly in finally).
        for m, _orig_cam in saved_marker_cams:
            m.camera = None
        r.use_compositing = False
        r.use_sequencer = False
        r.use_border = False

        # Compute union evaluated vertices across capture_frames for consistent framing.
        pts_chunks = []
        for f in capture_frames:
            if explicit_frames is not None:
                scene.frame_set(f)
                graph.update()
            chunk = sample_world_points(targets, graph)
            if len(chunk) > 0:
                pts_chunks.append(chunk)
        if not pts_chunks:
            raise ValueError("Target meshes contain zero evaluated vertices")
        pts = np.vstack(pts_chunks) if len(pts_chunks) > 1 else pts_chunks[0]

        r.resolution_x = res_x
        r.resolution_y = res_y
        r.resolution_percentage = 100
        r.image_settings.file_format = "PNG"
        r.image_settings.color_mode = "RGBA"
        scene.camera = cam_obj
        cam_data.type = lens_mode
        cam_data.lens = lens_mm
        cam_data.sensor_fit = "AUTO"
        cam_data.sensor_width = 36.0

        # Configure shading mode.
        if mode == "material":
            r.engine = select_eevee_engine()
        else:
            r.engine = "BLENDER_WORKBENCH"
            sh.background_type = "VIEWPORT"
            sh.background_color = (0.86, 0.86, 0.88)
            sh.show_object_outline = False
            if mode == "clay":
                matcap = pick_studio_light(("clay_studio.exr", "basic_grey.exr"), "MATCAP")
                if matcap:
                    sh.light = "MATCAP"
                    sh.studio_light = matcap
                else:
                    sh.light = "STUDIO"
                sh.color_type = "SINGLE"
                sh.single_color = (0.64, 0.62, 0.60)
                sh.show_cavity = True
                sh.show_shadows = True
            elif mode == "silhouette":
                sh.light = "FLAT"
                sh.color_type = "SINGLE"
                sh.single_color = (0.0, 0.0, 0.0)
                sh.background_color = (0.94, 0.94, 0.94)
                sh.show_cavity = False
                sh.show_shadows = False
                if "Standard" in [e.identifier for e in vs.bl_rna.properties["view_transform"].enum_items]:
                    vs.view_transform = "Standard"
            elif mode == "flat":
                sh.light = "FLAT"
                sh.color_type = "MATERIAL"
                sh.show_cavity = False
                sh.show_shadows = False
            elif mode == "red_gloss":
                matcap = pick_studio_light(("metal_carpaint.exr", "hard_surface_red.exr", "red_wax.exr"), "MATCAP")
                sh.light = "MATCAP" if matcap else "STUDIO"
                if matcap:
                    sh.studio_light = matcap
                sh.color_type = "SINGLE"
                sh.single_color = (0.8, 0.8, 0.8)
                sh.show_cavity = False
                sh.show_shadows = False
            elif mode == "parts_color":
                sh.light = "STUDIO"
                sh.color_type = "MATERIAL"
                sh.show_cavity = True
                sh.show_shadows = True
                parts_guard = PartsColorGuard(targets)
                parts_legend = parts_guard.__enter__()
            elif mode == "wireframe":
                sh.light = "STUDIO"
                sh.color_type = "SINGLE"
                sh.single_color = (0.76, 0.76, 0.78)
                sh.show_cavity = False
                sh.show_shadows = False
                sh.show_object_outline = True
                # Create lightweight black wireframe overlays so headless Workbench shows clean cage lines.
                wire_mat = bpy.data.materials.new("_ovm_wire_black")
                wire_mat.diffuse_color = (0.04, 0.05, 0.07, 1.0)
                if bpy.app.version < (5, 0, 0):
                    wire_mat.use_nodes = False
                temp_wire_mats.append(wire_mat)
                sh.color_type = "MATERIAL"
                for obj in targets:
                    dup_mesh = obj.data.copy()
                    dup_mesh.materials.clear()
                    dup_mesh.materials.append(wire_mat)
                    dup_obj = bpy.data.objects.new(f"_ovm_wire_{obj.name}", dup_mesh)
                    dup_obj.matrix_world = obj.matrix_world.copy()
                    wmod = dup_obj.modifiers.new("Wire", "WIREFRAME")
                    wmod.thickness = max(float(np.linalg.norm(pts.max(axis=0) - pts.min(axis=0))) * 0.0025, 1e-4)
                    wmod.use_replace = True
                    wmod.offset = 0.01
                    scene.collection.objects.link(dup_obj)
                    temp_wire_objs.append((dup_obj, dup_mesh))
            else:
                raise ValueError(f"Unsupported mode: {mode}")

        # Determine capture backend.
        use_offscreen = False
        probe_note = "headless_render"
        if backend in ("auto", "offscreen") and not bpy.app.background:
            healthy, probe_note = probe_gpu_offscreen_health()
            use_offscreen = healthy

        # Precompute per-view camera fits (locked or freshly fitted across all capture_frames).
        effective_uniform_ortho = bool(
            lens_mode == "ORTHO" and (uniform_ortho_scale or ortho_align == "bottom")
        )
        shared_horiz_ortho_scale = None
        if effective_uniform_ortho:
            prelim_scales = []
            for view_name in views:
                if view_name not in VIEW_DIRECTIONS:
                    raise ValueError(f"Unknown view '{view_name}'. Valid: {sorted(VIEW_DIRECTIONS)}")
                if view_name in locked_views or view_name not in HORIZONTAL_ORTHO_VIEWS:
                    continue
                cam_dir, world_up = VIEW_DIRECTIONS[view_name]
                prelim = fit_camera_ndc(
                    pts, cam_dir, world_up,
                    lens_mode=lens_mode, lens_mm=lens_mm,
                    res_x=res_x, res_y=res_y, margin=margin,
                    ortho_align="center",
                )
                if prelim["ortho_scale"] is not None:
                    prelim_scales.append(prelim["ortho_scale"])
            if prelim_scales:
                shared_horiz_ortho_scale = max(prelim_scales)

        view_fits = {}
        for view_name in views:
            if view_name not in VIEW_DIRECTIONS:
                raise ValueError(f"Unknown view '{view_name}'. Valid: {sorted(VIEW_DIRECTIONS)}")
            if view_name in locked_views:
                view_fits[view_name] = _fit_from_locked_entry(
                    locked_views[view_name], view_name, res_x=res_x, res_y=res_y,
                )
            else:
                cam_dir, world_up = VIEW_DIRECTIONS[view_name]
                use_horiz_ortho = lens_mode == "ORTHO" and view_name in HORIZONTAL_ORTHO_VIEWS
                view_fits[view_name] = fit_camera_ndc(
                    pts, cam_dir, world_up,
                    lens_mode=lens_mode, lens_mm=lens_mm,
                    res_x=res_x, res_y=res_y, margin=margin,
                    ortho_align=(ortho_align if use_horiz_ortho else "center"),
                    forced_ortho_scale=(shared_horiz_ortho_scale if use_horiz_ortho else None),
                )

        rendered_paths = []
        overlay_paths = []
        view_reports = []
        for f in capture_frames:
            if explicit_frames is not None:
                scene.frame_set(f)
                scene.camera = cam_obj
            for view_name in views:
                fit = view_fits[view_name]
                cam_obj.matrix_world = fit["matrix_world"]
                cam_data.clip_start = fit["clip_start"]
                cam_data.clip_end = fit["clip_end"]
                if fit["ortho_scale"] is not None:
                    cam_data.ortho_scale = fit["ortho_scale"]
                ctx.view_layer.update()

                fname = f"{mode}_f{f:04d}_{view_name}.png" if explicit_frames is not None else f"{mode}_{view_name}.png"
                out_img = (out_dir / fname).resolve()
                actual_backend = "render"
                if use_offscreen:
                    ok, actual_backend = _try_offscreen_capture(cam_obj, out_img, res_x, res_y)
                    if not ok:
                        use_offscreen = False
                if not use_offscreen:
                    r.filepath = str(out_img)
                    if backend == "opengl" and not bpy.app.background:
                        bpy.ops.render.opengl(write_still=True)
                        actual_backend = "render_opengl"
                    else:
                        bpy.ops.render.render(write_still=True)
                        actual_backend = f"render:{r.engine}"

                size_bytes = out_img.stat().st_size if out_img.exists() else 0
                in_frame_ratio = fit["in_frame_ratio"]
                likely_empty = size_bytes < 1500 or (in_frame_ratio is not None and in_frame_ratio < 0.05)
                rendered_paths.append(out_img)
                entry = {
                    "view": view_name,
                    "path": str(out_img),
                    "bytes": size_bytes,
                    "backend": actual_backend,
                    "locked": view_name in locked_views,
                    "camera_location": fit["location"],
                    "look_at": fit["look_at"],
                    "distance": fit["distance"],
                    "ortho_scale": fit["ortho_scale"],
                    "clip_start": round(float(fit["clip_start"]), 6),
                    "clip_end": round(float(fit["clip_end"]), 4),
                    "in_frame_ratio": in_frame_ratio,
                    "min_margin_px": fit["min_margin_px"],
                    "likely_empty_frame": likely_empty,
                }
                if view_name in resolved_overlays and out_img.exists():
                    ov_name = (
                        f"overlay_{mode}_f{f:04d}_{view_name}.png"
                        if explicit_frames is not None
                        else f"overlay_{mode}_{view_name}.png"
                    )
                    ov_out = (out_dir / ov_name).resolve()
                    ov_align = ortho_align if (lens_mode == "ORTHO" and view_name in HORIZONTAL_ORTHO_VIEWS) else "center"
                    ov_meta = composite_overlay_image(
                        out_img, resolved_overlays[view_name], ov_out, alpha=overlay_alpha, align=ov_align,
                    )
                    entry["overlay_path"] = ov_meta["path"]
                    entry["overlay_ref"] = ov_meta["ref_path"]
                    overlay_paths.append(ov_out)
                if explicit_frames is not None:
                    entry["frame"] = f
                view_reports.append(entry)

        sheet_info = None
        overlay_sheet_info = None
        if contact_sheet:
            sheet_info = stitch_contact_sheet(
                rendered_paths,
                Path(contact_sheet).resolve(),
                ref_paths=resolved_refs,
            )
            if overlay_paths:
                cs_p = Path(contact_sheet).resolve()
                ov_sheet_path = cs_p.with_name(f"{cs_p.stem}_overlay{cs_p.suffix}")
                overlay_sheet_info = stitch_contact_sheet(
                    overlay_paths,
                    ov_sheet_path,
                    cols=min(3, len(overlay_paths)),
                )

        result = {
            "blender": bpy.app.version_string,
            "file": Path(bpy.data.filepath).name if bpy.data.filepath else "",
            "mode": mode,
            "engine_used": r.engine,
            "lens_mode": lens_mode,
            "lens_mm": lens_mm if lens_mode == "PERSP" else None,
            "ortho_align": ortho_align if lens_mode == "ORTHO" else None,
            "uniform_ortho_scale": effective_uniform_ortho if lens_mode == "ORTHO" else None,
            "shared_horizontal_ortho_scale": round(float(shared_horiz_ortho_scale), 5) if shared_horiz_ortho_scale is not None else None,
            "resolution": [res_x, res_y],
            "frames": capture_frames,
            "locked_from": str(resolved_lock) if resolved_lock else None,
            "cleared_camera_markers": len(saved_marker_cams),
            "offscreen_probe": probe_note,
            "visibility_mode": resolved_vis,
            "viewport_hidden_render_visible_count": vp_hidden_ren_vis_count,
            "targets": [o.name for o in targets],
            "parts_legend": parts_legend,
            "views": view_reports,
            "contact_sheet": sheet_info,
            "overlay_contact_sheet": overlay_sheet_info,
        }
        if resolved_refs:
            result["ref_images"] = [str(p) for p in resolved_refs]
            if not contact_sheet:
                result["ref_warning"] = "--ref provided without --contact-sheet; pass --contact-sheet to composite side-by-side"
        return result
    finally:
        if parts_guard is not None:
            parts_guard.__exit__(None, None, None)
        for dup_obj, dup_mesh in temp_wire_objs:
            bpy.data.objects.remove(dup_obj, do_unlink=True)
            bpy.data.meshes.remove(dup_mesh)
        for mat in temp_wire_mats:
            bpy.data.materials.remove(mat)
        bpy.data.objects.remove(cam_obj, do_unlink=True)
        bpy.data.cameras.remove(cam_data)
        for m, orig_cam in saved_marker_cams:
            m.camera = orig_cam
        # Restore exact prior scene state.
        scene.frame_set(saved_state["frame_current"])
        r.engine = saved_state["engine"]
        r.resolution_x = saved_state["res_x"]
        r.resolution_y = saved_state["res_y"]
        r.resolution_percentage = saved_state["res_pct"]
        r.use_compositing = saved_state["use_compositing"]
        r.use_sequencer = saved_state["use_sequencer"]
        r.use_border = saved_state["use_border"]
        r.image_settings.file_format = saved_state["file_format"]
        r.image_settings.color_mode = saved_state["color_mode"]
        r.filepath = saved_state["filepath"]
        scene.camera = saved_state["camera"]
        sh.light = saved_state["light"]
        sh.color_type = saved_state["color_type"]
        sh.studio_light = saved_state["studio_light"]
        sh.single_color = saved_state["single_color"]
        sh.show_cavity = saved_state["show_cavity"]
        sh.show_shadows = saved_state["show_shadows"]
        sh.show_object_outline = saved_state["show_object_outline"]
        sh.background_type = saved_state["bg_type"]
        sh.background_color = saved_state["bg_color"]
        vs.view_transform = saved_state["view_transform"]


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--object", action="append", help="Exact mesh object name to frame (repeatable).")
    parser.add_argument("--lens", "--focal", dest="lens", default="120mm",
                        help="Lens focal length (e.g. 50mm, 85mm, 120mm, 300mm, ortho). Alias: --focal.")
    parser.add_argument("--mode", default="clay",
                        choices=("clay", "silhouette", "flat", "red_gloss", "parts_color", "wireframe", "material"))
    parser.add_argument("--visibility", default="auto", choices=("auto", "viewport", "render", "all"),
                        help="Mesh framing filter: auto (render in background, viewport in GUI), viewport, render, or all.")
    parser.add_argument("--views", default="front,three_quarter,side,back",
                        help="Comma-separated views (front,three_quarter,side,back,left,top,back_three_quarter,...).")
    parser.add_argument("--frames", help="Optional comma-separated animation frame numbers (e.g. 1,61,150).")
    parser.add_argument("--lock", type=Path,
                        help="Reuse exact camera framing & scale from a prior view_studio --out JSON report.")
    parser.add_argument("--res", default="512x512", help="Resolution WxH or square integer (e.g. 512 or 640x480).")
    parser.add_argument("--margin", type=float, default=1.15, help="Framing margin factor (>1.0).")
    parser.add_argument("--ortho-align", default="center", choices=("center", "bottom"),
                        help="Orthographic vertical alignment: center (default) or bottom (pins ground line + uniform horizontal scale).")
    parser.add_argument("--uniform-ortho-scale", action="store_true",
                        help="Share one identical ortho_scale across horizontal ortho views (front/side/back/left/right).")
    parser.add_argument("--out-dir", type=Path, default=Path("work/views"), help="Directory for rendered PNGs.")
    parser.add_argument("--contact-sheet", type=Path, help="Optional output path for stitched contact sheet PNG.")
    parser.add_argument(
        "--ref",
        action="append",
        type=Path,
        default=[],
        help="Reference/benchmark image (PNG/JPG/WEBP, repeatable) composited on the left of --contact-sheet.",
    )
    parser.add_argument(
        "--overlay-ref",
        action="append",
        default=[],
        help="Overlay a view render over a matching orthographic ref (`view=path`, e.g. `front=design/front.png`, repeatable).",
    )
    parser.add_argument(
        "--overlay-alpha",
        type=float,
        default=0.45,
        help="Opacity (0..1) of the rendered view over --overlay-ref (default 0.45).",
    )
    parser.add_argument("--backend", default="auto", choices=("auto", "offscreen", "opengl", "render"))
    parser.add_argument("--out", type=Path, help="Optional JSON metadata report path.")
    parser.add_argument("--force", action="store_true", help="Allow overwriting an existing --out JSON file.")
    args = parser.parse_args(argv)

    if "x" in args.res.lower():
        rx, ry = (int(v) for v in args.res.lower().split("x", 1))
    else:
        rx = ry = int(args.res)
    views = [v.strip() for v in args.views.split(",") if v.strip()]
    frames = [int(f.strip()) for f in args.frames.split(",") if f.strip()] if args.frames else None

    report = render_studio(
        object_names=args.object,
        lens_arg=args.lens,
        mode=args.mode,
        views=views,
        frames=frames,
        lock_path=args.lock,
        res_x=rx,
        res_y=ry,
        margin=args.margin,
        ortho_align=args.ortho_align,
        uniform_ortho_scale=args.uniform_ortho_scale,
        out_dir=args.out_dir,
        contact_sheet=args.contact_sheet,
        ref_paths=args.ref,
        overlay_refs=args.overlay_ref,
        overlay_alpha=args.overlay_alpha,
        backend=args.backend,
        visibility=args.visibility,
    )

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        mode = "w" if args.force else "x"
        with args.out.open(mode, encoding="utf-8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False, allow_nan=False)
            f.write("\n")

    # Compact <=10-line stdout summary.
    lens_str = "ortho" if report["lens_mode"] == "ORTHO" else f"{report['lens_mm']}mm"
    if report["lens_mode"] == "ORTHO" and report.get("ortho_align") == "bottom":
        lens_str += ":bottom"
    ref_note = f" refs={len(report['ref_images'])}" if report.get("ref_images") else ""
    sheet_note = f" sheet={report['contact_sheet']['path']}" if report["contact_sheet"] else ""
    ov_note = f" overlay_sheet={report['overlay_contact_sheet']['path']}" if report.get("overlay_contact_sheet") else ""
    print(f"view_studio: mode={report['mode']} lens={lens_str} targets={len(report['targets'])} "
          f"views={len(report['views'])}{ref_note}{sheet_note}{ov_note}")
    if report.get("ref_warning"):
        print(f"  WARN: {report['ref_warning']}")
    for v in report["views"][:6]:
        flag = " EMPTY_WARN!" if v["likely_empty_frame"] else ""
        f_tag = f"f{v['frame']}:" if "frame" in v else ""
        if v["in_frame_ratio"] is not None:
            metric = f"in_frame={v['in_frame_ratio']*100:.1f}% margin={v['min_margin_px']:.1f}px"
        else:
            metric = "locked=true"
        print(f"  [{f_tag}{v['view']}] {v['bytes']}B {metric} -> {v['path']}{flag}")


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
