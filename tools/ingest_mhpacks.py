#!/usr/bin/env python3
"""
Ingests all 65 MakeHuman Community asset packs from /tmp/mhpacks_zips into a
compact, SHA-256 deduplicated, browser-ready asset library under public/assets/mhpacks/
and generates CREDITS.md with full CC0 and CC-BY 4.0 attributions.

Excludes non-runtime authoring sources (.blend, .xcf) and helper-genital masks,
re-encodes textures to WebP (<= 1024px) and thumbnails to WebP (96x96), and
gzip-compresses OBJ meshes, MHCLO/PROXY bindings, MHW weights, and morph targets.
"""

from __future__ import annotations

import concurrent.futures
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from PIL import Image, ImageFile

ImageFile.LOAD_TRUNCATED_IMAGES = True

REPO_ROOT = Path(__file__).resolve().parent.parent
ZIP_CACHE_DIR = Path("/tmp/mhpacks_zips")
MANIFEST_PATH = ZIP_CACHE_DIR / "manifest.json"
OUT_ROOT = REPO_ROOT / "public" / "assets" / "mhpacks"
CREDITS_PATH = REPO_ROOT / "CREDITS.md"

MAX_TEX_DIM = 1024
THUMB_DIM = 96


def sha16(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:16]


def clean_label(raw: str) -> str:
    s = raw.strip()
    # Strip leading author_ prefix if duplicated with slug
    s = re.sub(r"^(toigo|elvs|mindfront|punkduck|culturalibre|grinsegold|sonntag78|callharvey3d|anrico|henny|joachip|jaldmic|matcreator|flower-angel|dariush086|mtknife|bogdan666|titleknown|sweetan008|maciekg|milkman|green_tomato)_", "", s, flags=re.I)
    s = s.replace("_", " ").replace("-", " ")
    s = re.sub(r"\s+", " ", s).strip()
    return s.title() if s else raw


def normalize_license(raw: str | None, pack_license: str) -> str:
    val = (raw or "").strip().upper()
    if "CC-BY" in val or "CC_BY" in val or "CC BY" in val or pack_license.upper() == "CC-BY":
        return "CC-BY-4.0"
    if "CC0" in val or "CC-0" in val or pack_license.upper() == "CC0":
        return "CC0"
    return "CC0" if pack_license.upper() == "CC0" else "CC-BY-4.0"


def rgb_floats_to_hex(vals: list[float]) -> str:
    r = max(0, min(255, round(vals[0] * 255)))
    g = max(0, min(255, round(vals[1] * 255)))
    b = max(0, min(255, round(vals[2] * 255)))
    return f"#{r:02x}{g:02x}{b:02x}"


def parse_bool(val: str | None, default: bool) -> bool:
    if val is None:
        return default
    low = val.strip().lower()
    if low in ("true", "1", "yes"):
        return True
    if low in ("false", "0", "no"):
        return False
    return default


def strip_obj(obj_text: str) -> tuple[bytes, int, int]:
    """Keep v, vt, f, g, usemtl; drop comments and vn (normals are recomputed after fitting)."""
    out_lines: list[str] = []
    v_count = 0
    f_count = 0
    for line in obj_text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        if s.startswith("v "):
            ps = s.split()
            if len(ps) >= 4:
                x, y, z = float(ps[1]), float(ps[2]), float(ps[3])
                out_lines.append(f"v {x:.5f} {y:.5f} {z:.5f}")
                v_count += 1
        elif s.startswith("vt "):
            ps = s.split()
            if len(ps) >= 3:
                u, v = float(ps[1]), float(ps[2])
                out_lines.append(f"vt {u:.5f} {v:.5f}")
        elif s.startswith("f "):
            # Strip vn indices a/b/c -> a/b to cut size cleanly
            toks = s.split()[1:]
            cleaned_toks: list[str] = []
            for tok in toks:
                parts = tok.split("/")
                if len(parts) >= 2 and parts[1]:
                    cleaned_toks.append(f"{parts[0]}/{parts[1]}")
                else:
                    cleaned_toks.append(parts[0])
            out_lines.append("f " + " ".join(cleaned_toks))
            f_count += 1
        elif s.startswith("g ") or s.startswith("o "):
            out_lines.append(s)
    payload = ("\n".join(out_lines) + "\n").encode("utf-8")
    return payload, v_count, f_count


def strip_mhclo_or_proxy(text: str) -> bytes:
    out: list[str] = []
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        out.append(s)
    return ("\n".join(out) + "\n").encode("utf-8")


def strip_target(text: str) -> tuple[bytes, int]:
    out: list[str] = []
    count = 0
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        ps = s.split()
        if len(ps) >= 4:
            out.append(f"{int(ps[0])} {float(ps[1]):.5f} {float(ps[2]):.5f} {float(ps[3]):.5f}")
            count += 1
    return ("\n".join(out) + "\n").encode("utf-8"), count


def parse_mhclo_header(text: str) -> dict[str, Any]:
    tags: list[str] = []
    obj_file = None
    material = None
    weights_file = None
    name = None
    author = None
    license_str = None
    description = None
    basemesh = "hm08"

    for line in text.splitlines():
        s = line.strip()
        if not s:
            continue
        if s.startswith("#"):
            low = s[1:].strip()
            if low.lower().startswith("author "):
                author = low.split(None, 1)[1].strip()
            elif low.lower().startswith("license "):
                license_str = low.split(None, 1)[1].strip()
            continue
        if s == "delete_verts":
            break
        ps = s.split(None, 1)
        if len(ps) < 2:
            continue
        k, v = ps[0], ps[1].strip()
        if k == "name":
            name = v
        elif k == "obj_file":
            obj_file = v
        elif k == "material":
            material = v
        elif k == "vertexboneweights_file":
            weights_file = v
        elif k == "basemesh":
            basemesh = v
        elif k == "description":
            description = v
        elif k in ("tag", "tags"):
            for part in re.split(r"[,\s]+", v):
                t = part.strip().lower()
                if t and t != "makehuman™":
                    tags.append(t)

    return {
        "name": name,
        "obj_file": obj_file,
        "material": material,
        "weights_file": weights_file,
        "basemesh": basemesh,
        "author": author,
        "license": license_str,
        "description": description,
        "tags": sorted(set(tags)),
    }


def parse_mhmat(text: str, mat_dir: str, asset_root: str, vfs_lower: dict[str, tuple[str, str, str]]) -> dict[str, Any]:
    kv: dict[str, str] = {}
    tags: list[str] = []
    author = None
    for line in text.splitlines():
        s = line.strip()
        if not s:
            continue
        if s.startswith("#") or s.startswith("//"):
            if "author " in s.lower():
                author = s.split("author", 1)[1].strip(" :")
            continue
        ps = s.split(None, 1)
        if len(ps) < 2:
            continue
        k, v = ps[0].lower(), ps[1].strip()
        if k == "tag":
            tags.append(v.lower())
        elif k in ("shaderconfig", "shaderparam", "shaderdefine"):
            continue
        else:
            kv[k] = v

    def parse_rgb(raw: str | None, fallback: str) -> str:
        if not raw:
            return fallback
        try:
            nums = [float(x) for x in raw.split()[:3]]
            if len(nums) == 3:
                return rgb_floats_to_hex(nums)
        except ValueError:
            pass
        return fallback

    def resolve_tex_ref(key: str) -> str | None:
        raw = kv.get(key)
        if not raw:
            return None
        ref = raw.strip().replace("\\", "/")
        for base in (mat_dir, asset_root, f"{asset_root.rsplit('/', 1)[0]}"):
            if not base:
                continue
            cand = os.path.normpath(f"{base}/{ref}").replace("\\", "/").lower()
            if cand in vfs_lower:
                return cand
        # Last fallback: basename within same asset_root
        bname = os.path.basename(ref).lower()
        for k in vfs_lower:
            if k.startswith(asset_root.lower() + "/") and os.path.basename(k) == bname:
                return k
        return None

    transparent = parse_bool(kv.get("transparent"), False)
    alpha_to_cov = parse_bool(kv.get("alphatocoverage"), False)
    backface_cull = parse_bool(kv.get("backfacecull"), True)
    try:
        raw_opacity = float(kv.get("opacity", "1.0"))
    except ValueError:
        raw_opacity = 1.0
    # In MakeHuman skins & eyes, opacity=0 without transparency means 1.0 opaque
    opacity = 1.0 if raw_opacity <= 0.02 else max(0.05, min(1.0, raw_opacity))
    try:
        shininess = float(kv.get("shininess", "0.2"))
    except ValueError:
        shininess = 0.2
    roughness = round(max(0.15, min(0.95, 0.92 - (max(0.0, min(1.0, shininess)) ** 0.5) * 0.62)), 3)

    try:
        normal_intensity = float(kv.get("normalmapintensity", "1.0"))
    except ValueError:
        normal_intensity = 1.0

    return {
        "name": kv.get("name") or "",
        "author": author,
        "tags": sorted(set(tags)),
        "diffuseColor": parse_rgb(kv.get("diffusecolor"), "#cccccc"),
        "specularColor": parse_rgb(kv.get("specularcolor"), "#222222"),
        "roughness": roughness,
        "opacity": opacity,
        "transparent": transparent,
        "alphaToCoverage": alpha_to_cov,
        "backfaceCull": backface_cull,
        "normalIntensity": round(max(0.1, min(3.0, normal_intensity)), 3),
        "diffuseRef": resolve_tex_ref("diffusetexture"),
        "normalRef": resolve_tex_ref("normalmaptexture"),
        "bumpRef": resolve_tex_ref("bumptexture"),
        "specularRef": resolve_tex_ref("speculartexture") or resolve_tex_ref("specularmaptexture"),
        "aoRef": resolve_tex_ref("aomaptexture"),
    }


def classify_mesh_slot(top_dir: str, category: str, slug: str, tags: list[str]) -> str:
    low_top = top_dir.lower()
    if low_top in ("hair", "eyebrows", "eyelashes", "eyes", "teeth", "tongue"):
        return low_top

    cat = category.lower().strip()
    all_hints = " ".join([slug.lower(), cat, *tags])

    if cat == "hair":
        return "hair"
    if cat == "eyebrows":
        return "eyebrows"
    if cat == "eyelashes":
        return "eyelashes"
    if cat == "facialhair":
        return "facialhair"
    if cat == "shoes/boots/socks":
        return "footwear"
    if cat == "hat/helmet":
        return "hat"
    if cat in ("gloves", "nails"):
        return "gloves"
    if cat == "gown/robe":
        return "dress"
    if cat == "pants":
        return "bottom"
    if cat == "skirt":
        return "bottom"
    if cat == "shirt/t-shirt/sweater":
        return "top"
    if cat == "underwear":
        return "underwear"
    if cat == "uniform/armor":
        return "suit"
    if cat in ("weapon/tool/carried", "bodyparts"):
        return "accessory"

    # Disambiguate Accessory vs eyewear vs facewear vs Unsorted/other vs ''
    if any(w in all_hints for w in ("glasses", "sunglass", "goggles", "visor", "monocle", "eyewear")):
        return "eyewear"
    if any(w in all_hints for w in ("mask", "respirator", "moustache", "mustache", "beard")):
        return "facewear"
    if any(w in all_hints for w in ("fedora", "helmet", "beanie", "beret", "crown", "tiara", "headband", "cap_")):
        return "hat"
    if any(w in all_hints for w in ("shoe", "boot", "sandal", "heel", "sneaker", "sock")):
        return "footwear"
    if any(w in all_hints for w in ("bikini", "swim", "trunks", "briefs", "panties", "bra", "lingerie", "underwear")):
        return "underwear"
    if any(w in all_hints for w in ("dress", "gown", "robe")):
        return "dress"
    if any(w in all_hints for w in ("suit", "uniform", "armor", "wetsuit", "overalls", "catsuit")):
        return "suit"
    if any(w in all_hints for w in ("wing", "tail", "horn", "scuba", "backpack", "cape", "sword", "shield", "earring", "necklace", "watch")):
        return "accessory"
    if any(w in all_hints for w in ("shirt", "tshirt", "blouse", "jacket", "coat", "hoodie", "sweater", "vest", "top", "tunic")):
        return "top"
    if any(w in all_hints for w in ("pant", "jeans", "trouser", "shorts", "skirt")):
        return "bottom"
    return "accessory"


def detect_gender_hint(slug: str, tags: list[str], desc: str) -> str:
    tokens = set(tags)
    low = f"{slug} {desc}".lower()
    has_f = "female" in tokens or "ladies" in low or "_f_" in low or "women" in low or "bikini" in low or "bra" in low or "dress" in low or "skirt" in low
    has_m = "male" in tokens or "menswear" in low or "_m_" in low or "men_" in low
    if "unisex" in tokens or (has_f and has_m):
        return "unisex"
    if has_f:
        return "feminine"
    if has_m:
        return "masculine"
    return "unisex"


def detect_uv_alpha_cutout(obj_text: str, tex_path: Path) -> bool:
    """Returns True if any UV triangle interior actually samples alpha < 210 (>0.5%)."""
    if not tex_path.exists():
        return False
    uvs: list[tuple[float, float]] = []
    tris: list[tuple[int, int, int]] = []
    for line in obj_text.splitlines():
        if line.startswith("vt "):
            parts = line.split()
            if len(parts) >= 3:
                uvs.append((float(parts[1]), float(parts[2])))
        elif line.startswith("f "):
            pts = []
            for tok in line.split()[1:]:
                segs = tok.split("/")
                if len(segs) > 1 and segs[1]:
                    pts.append(int(segs[1]) - 1)
            for i in range(1, len(pts) - 1):
                tris.append((pts[0], pts[i], pts[i + 1]))
    if not uvs or not tris:
        return False
    img = Image.open(tex_path).convert("RGBA")
    w, h = img.size
    px = img.load()
    total = 0
    cut = 0
    for a, b, c in tris:
        if not (0 <= a < len(uvs) and 0 <= b < len(uvs) and 0 <= c < len(uvs)):
            continue
        ua, va = uvs[a]
        ub, vb = uvs[b]
        uc, vc = uvs[c]
        for bw0, bw1, bw2 in ((1 / 3, 1 / 3, 1 / 3), (0.6, 0.2, 0.2), (0.2, 0.6, 0.2), (0.2, 0.2, 0.6)):
            u = ua * bw0 + ub * bw1 + uc * bw2
            v = va * bw0 + vb * bw1 + vc * bw2
            x = int(max(0, min(w - 1, round((u % 1.0) * (w - 1)))))
            y = int(max(0, min(h - 1, round((1.0 - (v % 1.0)) * (h - 1)))))
            total += 1
            if px[x, y][3] < 210:
                cut += 1
    return (cut / max(1, total)) > 0.005


def convert_image_to_webp(raw: bytes, max_dim: int, quality: int, square_thumb: bool = False) -> bytes:
    im = Image.open(io.BytesIO(raw))
    if im.mode not in ("RGB", "RGBA"):
        im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
    w, h = im.size
    if max(w, h) > max_dim:
        scale = max_dim / max(w, h)
        nw = max(1, round(w * scale))
        nh = max(1, round(h * scale))
        im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    if square_thumb and im.size[0] != im.size[1]:
        im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=quality, method=4)
    return buf.getvalue()


def main() -> None:
    if not MANIFEST_PATH.exists():
        print(f"Missing {MANIFEST_PATH}. Run tools/download_mhpacks.py first.", file=sys.stderr)
        sys.exit(1)

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    print(f"Loading VFS across {len(manifest)} packs...", flush=True)

    # Build VFS across all 65 zips
    vfs_lower: dict[str, tuple[str, str, str]] = {}
    pack_meta: dict[str, tuple[str, str, str, dict[str, Any]]] = {}
    zip_handles: dict[str, zipfile.ZipFile] = {}

    for p in manifest:
        zpath = str(ZIP_CACHE_DIR / p["zipFile"])
        zf = zipfile.ZipFile(zpath, "r")
        zip_handles[zpath] = zf
        for inf in zf.infolist():
            if inf.is_dir():
                continue
            fn = inf.filename
            low = fn.lower()
            # Keep first or later? Check if duplicates occur; later packs can overwrite identical paths
            vfs_lower[low] = (p["id"], fn, zpath)
            if low.startswith("packs/") and low.endswith(".json"):
                try:
                    data = json.loads(zf.read(fn).decode("utf-8", "replace"))
                    if isinstance(data, dict):
                        for k, v in data.items():
                            if isinstance(v, dict):
                                pack_meta[k.lower()] = (p["id"], p["packLicense"], k, v)
                except Exception as exc:
                    print(f"Warning: pack json {fn}: {exc}", file=sys.stderr)

    def read_vfs(low_path: str) -> bytes:
        _, exact, zpath = vfs_lower[low_path]
        return zip_handles[zpath].read(exact)

    # Prepare clean output directories
    if OUT_ROOT.exists():
        shutil.rmtree(OUT_ROOT)
    for sub in ("textures", "thumbs", "meshes", "bindings", "weights", "targets", "poses"):
        (OUT_ROOT / sub).mkdir(parents=True, exist_ok=True)

    # Caches / deduplication maps
    img_jobs: dict[str, tuple[str, bool, bool]] = {}  # out_rel -> (vfs_low, is_normal, is_thumb)
    tex_hash_to_rel: dict[str, str] = {}
    thumb_hash_to_rel: dict[str, str] = {}
    mesh_hash_to_rel: dict[str, tuple[str, int, int]] = {}
    binding_hash_to_rel: dict[str, str] = {}
    weight_hash_to_rel: dict[str, str] = {}

    def register_image(vfs_low: str | None, is_normal: bool = False, is_thumb: bool = False) -> str | None:
        if not vfs_low or vfs_low not in vfs_lower:
            return None
        raw = read_vfs(vfs_low)
        h = sha16(raw)
        if is_thumb:
            if h not in thumb_hash_to_rel:
                rel = f"thumbs/{h}.webp"
                thumb_hash_to_rel[h] = rel
                img_jobs[rel] = (vfs_low, False, True)
            return thumb_hash_to_rel[h]
        else:
            key = f"{h}:{'n' if is_normal else 'd'}"
            if key not in tex_hash_to_rel:
                rel = f"textures/{h}.webp"
                tex_hash_to_rel[key] = rel
                # Avoid overwriting normal quality preference if same raw file used
                if rel not in img_jobs or is_normal:
                    img_jobs[rel] = (vfs_low, is_normal, False)
            return tex_hash_to_rel[key]

    def write_dedup_gz(raw_bytes: bytes, folder: str, ext: str, cache: dict[str, str]) -> str:
        h = sha16(raw_bytes)
        if h not in cache:
            rel = f"{folder}/{h}{ext}"
            gz = gzip.compress(raw_bytes, compresslevel=9)
            (OUT_ROOT / rel).write_bytes(gz)
            cache[h] = rel
        return cache[h]

    def find_thumb_for_asset(asset_dir_low: str, slug_low: str) -> str | None:
        for cand in (
            f"{asset_dir_low}/{slug_low}.thumb",
            f"{asset_dir_low}/{slug_low}.png.thumb",
        ):
            if cand in vfs_lower:
                return cand
        for k in vfs_lower:
            if k.startswith(asset_dir_low + "/") and k.endswith(".thumb") and k.count("/") == asset_dir_low.count("/") + 1:
                return k
        return None

    def build_material_entry(mhk_low: str, asset_root: str) -> dict[str, Any]:
        mat_dir = mhk_low.rsplit("/", 1)[0]
        slug = mhk_low.rsplit("/", 1)[1][:-6]
        parent_slug = mat_dir.rsplit("/", 1)[-1]
        meta_entry = pack_meta.get(parent_slug.lower()) or pack_meta.get(slug.lower())
        pack_id, pack_lic, _, mdict = meta_entry if meta_entry else (vfs_lower[mhk_low][0], "CC0", slug, {})

        parsed = parse_mhmat(read_vfs(mhk_low).decode("utf-8", "replace"), mat_dir, asset_root, vfs_lower)
        author = (mdict.get("author") or parsed.get("author") or "MakeHuman Community").strip()
        lic = normalize_license(mdict.get("license"), pack_lic)
        thumb_cand = find_thumb_for_asset(mat_dir, parent_slug.lower()) or find_thumb_for_asset(mat_dir, slug.lower())
        thumb_rel = register_image(thumb_cand, is_thumb=True)

        diffuse_rel = register_image(parsed["diffuseRef"], is_normal=False)
        normal_rel = register_image(parsed["normalRef"], is_normal=True)
        bump_rel = register_image(parsed["bumpRef"], is_normal=False)
        spec_rel = register_image(parsed["specularRef"], is_normal=False)
        ao_rel = register_image(parsed["aoRef"], is_normal=False)

        label_src = parent_slug if mat_dir.lower() != asset_root.lower() else (parsed["name"] or slug)
        mat_entry: dict[str, Any] = {
            "id": mhk_low[:-6],
            "name": clean_label(label_src),
            "author": author,
            "license": lic,
            "packId": pack_id,
            "diffuseColor": parsed["diffuseColor"],
            "roughness": parsed["roughness"],
            "opacity": parsed["opacity"],
            "transparent": parsed["transparent"],
            "alphaToCoverage": parsed["alphaToCoverage"],
            "backfaceCull": parsed["backfaceCull"],
        }
        if thumb_rel:
            mat_entry["thumb"] = thumb_rel
        if diffuse_rel:
            mat_entry["diffuseTexture"] = diffuse_rel
        if normal_rel:
            mat_entry["normalTexture"] = normal_rel
            mat_entry["normalIntensity"] = parsed["normalIntensity"]
        if bump_rel:
            mat_entry["bumpTexture"] = bump_rel
        if spec_rel:
            mat_entry["specularTexture"] = spec_rel
        if ao_rel:
            mat_entry["aoTexture"] = ao_rel
        return mat_entry

    # 1. Process all .mhclo mesh assets (hair, clothes, eyebrows, eyelashes, eyes, teeth, tongue)
    meshes_catalog: list[dict[str, Any]] = []
    mhclo_keys = sorted(k for k in vfs_lower if k.endswith(".mhclo"))
    print(f"Processing {len(mhclo_keys)} .mhclo mesh assets...", flush=True)

    for mk in mhclo_keys:
        pack_id, exact_mk, _ = vfs_lower[mk]
        pack_lic = next((p["packLicense"] for p in manifest if p["id"] == pack_id), "CC0")
        asset_dir = mk.rsplit("/", 1)[0]
        top_dir = mk.split("/")[0]
        slug = asset_dir.rsplit("/", 1)[-1]
        meta_entry = pack_meta.get(slug.lower())
        mdict = meta_entry[3] if meta_entry else {}
        if meta_entry:
            pack_id = meta_entry[0]
            pack_lic = meta_entry[1]

        mhclo_raw = read_vfs(mk).decode("utf-8", "replace")
        hdr = parse_mhclo_header(mhclo_raw)

        obj_rel_name = hdr["obj_file"]
        obj_low = os.path.normpath(f"{asset_dir}/{obj_rel_name}").replace("\\", "/").lower()
        obj_bytes, v_count, f_count = strip_obj(read_vfs(obj_low).decode("utf-8", "replace"))
        obj_h = sha16(obj_bytes)
        if obj_h not in mesh_hash_to_rel:
            m_rel = f"meshes/{obj_h}.obj.gz"
            (OUT_ROOT / m_rel).write_bytes(gzip.compress(obj_bytes, compresslevel=9))
            mesh_hash_to_rel[obj_h] = (m_rel, v_count, f_count)
        obj_out_rel, v_count, f_count = mesh_hash_to_rel[obj_h]

        mhclo_bytes = strip_mhclo_or_proxy(mhclo_raw)
        mhclo_out_rel = write_dedup_gz(mhclo_bytes, "bindings", ".mhclo.gz", binding_hash_to_rel)

        weights_out_rel = None
        if hdr["weights_file"]:
            w_low = os.path.normpath(f"{asset_dir}/{hdr['weights_file']}").replace("\\", "/").lower()
            if w_low in vfs_lower:
                weights_out_rel = write_dedup_gz(read_vfs(w_low), "weights", ".mhw.gz", weight_hash_to_rel)

        # Find default + extra materials (including system_clothes_materials01 / system_hair_materials01 / eyes/materials)
        mat_files: list[str] = []
        default_mat_low = None
        if hdr["material"]:
            cand = os.path.normpath(f"{asset_dir}/{hdr['material']}").replace("\\", "/").lower()
            if cand in vfs_lower:
                default_mat_low = cand
                mat_files.append(cand)
        for k in sorted(vfs_lower):
            if not k.endswith(".mhmat"):
                continue
            if k.startswith(asset_dir + "/") and k not in mat_files:
                mat_files.append(k)
            elif top_dir == "eyes" and k.startswith("eyes/materials/") and k not in mat_files:
                mat_files.append(k)

        materials = [build_material_entry(mhk, asset_dir) for mhk in mat_files]
        obj_decoded = obj_bytes.decode("utf-8", "replace")
        for mat in materials:
            if mat.get("transparent"):
                mat["alphaCutout"] = True
            elif mat.get("alphaToCoverage") and mat.get("diffuseTexture"):
                mat["alphaCutout"] = detect_uv_alpha_cutout(obj_decoded, OUT_ROOT / mat["diffuseTexture"])
            else:
                mat["alphaCutout"] = False
        if not materials:
            materials.append({
                "id": f"{asset_dir}/default",
                "name": "Padrão",
                "author": (mdict.get("author") or hdr["author"] or "MakeHuman Community"),
                "license": normalize_license(mdict.get("license") or hdr["license"], pack_lic),
                "packId": pack_id,
                "diffuseColor": "#cccccc",
                "roughness": 0.72,
                "opacity": 1.0,
                "transparent": False,
                "alphaToCoverage": False,
                "alphaCutout": False,
                "backfaceCull": True,
            })

        category = mdict.get("category", "")
        slot = classify_mesh_slot(top_dir, category, slug, hdr["tags"])
        tags = sorted(set(hdr["tags"] + ([category.lower()] if category else [])))
        desc = mdict.get("description") or hdr["description"] or ""
        author = (mdict.get("author") or hdr["author"] or "MakeHuman Community").strip()
        lic = normalize_license(mdict.get("license") or hdr["license"], pack_lic)
        thumb_rel = register_image(find_thumb_for_asset(asset_dir, slug.lower()), is_thumb=True)
        gender_hint = detect_gender_hint(slug, tags, desc)

        item: dict[str, Any] = {
            "id": f"{top_dir}/{slug}",
            "slug": slug,
            "name": clean_label(slug),
            "slot": slot,
            "category": category or top_dir.title(),
            "tags": tags,
            "genderHint": gender_hint,
            "author": author,
            "license": lic,
            "packId": pack_id,
            "source": mdict.get("source") or "",
            "obj": obj_out_rel,
            "mhclo": mhclo_out_rel,
            "vertexCount": v_count,
            "faceCount": f_count,
            "defaultMaterialId": materials[0]["id"],
            "materials": materials,
        }
        if thumb_rel:
            item["thumb"] = thumb_rel
        if weights_out_rel:
            item["weights"] = weights_out_rel
        if desc:
            item["description"] = desc[:240]
        meshes_catalog.append(item)

    # 2. Process skins (skins/*/*.mhmat)
    skins_catalog: list[dict[str, Any]] = []
    skin_keys = sorted(k for k in vfs_lower if k.startswith("skins/") and k.endswith(".mhmat"))
    print(f"Processing {len(skin_keys)} skin materials...", flush=True)
    for sk in skin_keys:
        asset_dir = sk.rsplit("/", 1)[0]
        slug = asset_dir.rsplit("/", 1)[-1]
        meta_entry = pack_meta.get(slug.lower())
        pack_id = meta_entry[0] if meta_entry else vfs_lower[sk][0]
        pack_lic = meta_entry[1] if meta_entry else next((p["packLicense"] for p in manifest if p["id"] == pack_id), "CC0")
        mdict = meta_entry[3] if meta_entry else {}
        mat = build_material_entry(sk, asset_dir)
        tags = sorted(set(mat.get("tags", [])))
        desc = mdict.get("description") or ""
        thumb_rel = mat.get("thumb") or register_image(find_thumb_for_asset(asset_dir, slug.lower()), is_thumb=True)
        skins_catalog.append({
            "id": f"skins/{slug}",
            "slug": slug,
            "name": clean_label(slug),
            "genderHint": detect_gender_hint(slug, tags, desc),
            "author": (mdict.get("author") or mat["author"] or "MakeHuman Community").strip(),
            "license": normalize_license(mdict.get("license"), pack_lic),
            "packId": pack_id,
            "source": mdict.get("source") or "",
            "thumb": thumb_rel,
            "material": mat,
        })

    # 3. Process morph targets (targets/**/*.target)
    targets_catalog: list[dict[str, Any]] = []
    target_keys = sorted(k for k in vfs_lower if k.startswith("targets/") and k.endswith(".target"))
    print(f"Processing {len(target_keys)} morph targets...", flush=True)
    for tk in target_keys:
        _, exact_tk, _ = vfs_lower[tk]
        parts = tk.split("/")
        subdir = "/".join(parts[1:-1]) or "misc"
        slug = parts[-1][:-7]
        meta_entry = pack_meta.get(slug.lower())
        pack_id = meta_entry[0] if meta_entry else vfs_lower[tk][0]
        pack_lic = meta_entry[1] if meta_entry else next((p["packLicense"] for p in manifest if p["id"] == pack_id), "CC0")
        mdict = meta_entry[3] if meta_entry else {}
        t_bytes, v_cnt = strip_target(read_vfs(tk).decode("utf-8", "replace"))
        rel_path = f"targets/{subdir}/{slug}.target.gz"
        out_path = OUT_ROOT / rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(gzip.compress(t_bytes, compresslevel=9))

        thumb_cand = tk[:-7] + ".thumb"
        thumb_rel = register_image(thumb_cand if thumb_cand in vfs_lower else None, is_thumb=True)
        targets_catalog.append({
            "id": f"{subdir}/{slug}",
            "slug": slug,
            "name": clean_label(slug),
            "category": mdict.get("category") or subdir.title(),
            "subdir": subdir,
            "author": (mdict.get("author") or "MakeHuman Community").strip(),
            "license": normalize_license(mdict.get("license"), pack_lic),
            "packId": pack_id,
            "source": mdict.get("source") or "",
            "path": rel_path,
            "vertexCount": v_cnt,
            **({"thumb": thumb_rel} if thumb_rel else {}),
        })

    # 4. Process proxymeshes (proxymeshes/*/*.proxy)
    proxies_catalog: list[dict[str, Any]] = []
    proxy_keys = sorted(k for k in vfs_lower if k.startswith("proxymeshes/") and k.endswith(".proxy"))
    print(f"Processing {len(proxy_keys)} proxy meshes...", flush=True)
    for pk in proxy_keys:
        asset_dir = pk.rsplit("/", 1)[0]
        slug = asset_dir.rsplit("/", 1)[-1]
        meta_entry = pack_meta.get(slug.lower())
        pack_id = meta_entry[0] if meta_entry else vfs_lower[pk][0]
        pack_lic = meta_entry[1] if meta_entry else next((p["packLicense"] for p in manifest if p["id"] == pack_id), "CC0")
        mdict = meta_entry[3] if meta_entry else {}
        raw_proxy = read_vfs(pk).decode("utf-8", "replace")
        hdr = parse_mhclo_header(raw_proxy)
        obj_low = os.path.normpath(f"{asset_dir}/{hdr['obj_file']}").replace("\\", "/").lower()
        obj_bytes, v_count, f_count = strip_obj(read_vfs(obj_low).decode("utf-8", "replace"))
        obj_h = sha16(obj_bytes)
        if obj_h not in mesh_hash_to_rel:
            m_rel = f"meshes/{obj_h}.obj.gz"
            (OUT_ROOT / m_rel).write_bytes(gzip.compress(obj_bytes, compresslevel=9))
            mesh_hash_to_rel[obj_h] = (m_rel, v_count, f_count)
        obj_out_rel, v_count, f_count = mesh_hash_to_rel[obj_h]
        proxy_out_rel = write_dedup_gz(strip_mhclo_or_proxy(raw_proxy), "bindings", ".proxy.gz", binding_hash_to_rel)
        thumb_rel = register_image(find_thumb_for_asset(asset_dir, slug.lower()), is_thumb=True)
        proxies_catalog.append({
            "id": f"proxymeshes/{slug}",
            "slug": slug,
            "name": clean_label(slug),
            "tags": hdr["tags"],
            "genderHint": detect_gender_hint(slug, hdr["tags"], ""),
            "author": (mdict.get("author") or "MakeHuman Community").strip(),
            "license": normalize_license(mdict.get("license"), pack_lic),
            "packId": pack_id,
            "obj": obj_out_rel,
            "proxy": proxy_out_rel,
            "vertexCount": v_count,
            "faceCount": f_count,
            **({"thumb": thumb_rel} if thumb_rel else {}),
        })

    # 5. Process poses (poses/*/*.bvh -> poses/<slug>.bvh.gz)
    poses_catalog: list[dict[str, Any]] = []
    pose_keys = sorted(k for k in vfs_lower if k.startswith("poses/") and k.endswith(".bvh"))
    print(f"Processing {len(pose_keys)} BVH poses...", flush=True)
    for bk in pose_keys:
        asset_dir = bk.rsplit("/", 1)[0]
        slug = asset_dir.rsplit("/", 1)[-1]
        meta_entry = pack_meta.get(slug.lower())
        pack_id = meta_entry[0] if meta_entry else vfs_lower[bk][0]
        pack_lic = meta_entry[1] if meta_entry else next((p["packLicense"] for p in manifest if p["id"] == pack_id), "CC0")
        mdict = meta_entry[3] if meta_entry else {}
        bvh_bytes = read_vfs(bk)
        frame_count = 1
        m_fr = re.search(rb"Frames:\s*(\d+)", bvh_bytes)
        if m_fr:
            frame_count = int(m_fr.group(1))
        rel_path = f"poses/{slug}.bvh.gz"
        (OUT_ROOT / rel_path).write_bytes(gzip.compress(bvh_bytes, compresslevel=9))
        thumb_rel = register_image(find_thumb_for_asset(asset_dir, slug.lower()), is_thumb=True)
        poses_catalog.append({
            "id": f"poses/{slug}",
            "slug": slug,
            "name": clean_label(slug),
            "frames": frame_count,
            "author": (mdict.get("author") or "MakeHuman Community").strip(),
            "license": normalize_license(mdict.get("license"), pack_lic),
            "packId": pack_id,
            "path": rel_path,
            **({"thumb": thumb_rel} if thumb_rel else {}),
        })

    # 6. Convert all registered textures & thumbnails to WebP in parallel (safe reading per worker via zip paths)
    print(f"Converting {len(img_jobs)} unique WebP images (textures + thumbs)...", flush=True)

    # Pre-read raw image bytes into job list to avoid concurrent zipfile seeking on shared ZipFile handles
    raw_jobs: list[tuple[str, bytes, int, int, bool]] = []
    for out_rel, (vfs_low, is_normal, is_thumb) in img_jobs.items():
        raw = read_vfs(vfs_low)
        max_dim = THUMB_DIM if is_thumb else MAX_TEX_DIM
        quality = 74 if is_thumb else (88 if is_normal else 84)
        raw_jobs.append((out_rel, raw, max_dim, quality, is_thumb))

    def encode_one(job: tuple[str, bytes, int, int, bool]) -> tuple[str, int]:
        out_rel, raw, max_dim, quality, is_thumb = job
        webp = convert_image_to_webp(raw, max_dim, quality, square_thumb=is_thumb)
        (OUT_ROOT / out_rel).write_bytes(webp)
        return out_rel, len(webp)

    encoded_bytes = 0
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for _, size in ex.map(encode_one, raw_jobs):
            encoded_bytes += size
            done += 1
            if done % 250 == 0 or done == len(raw_jobs):
                print(f"  WebP [{done}/{len(raw_jobs)}] ({encoded_bytes / 1024 / 1024:.1f} MB)", flush=True)

    # 7. Write catalog.json
    pack_summaries = []
    slot_counts = Counter(m["slot"] for m in meshes_catalog)
    for p in manifest:
        pid = p["id"]
        cnt = (
            sum(1 for m in meshes_catalog if m["packId"] == pid)
            + sum(1 for s in skins_catalog if s["packId"] == pid)
            + sum(1 for t in targets_catalog if t["packId"] == pid)
            + sum(1 for x in proxies_catalog if x["packId"] == pid)
            + sum(1 for x in poses_catalog if x["packId"] == pid)
        )
        pack_summaries.append({
            "id": pid,
            "title": p["title"],
            "license": "CC-BY-4.0" if p["packLicense"] == "CC-BY" else "CC0",
            "pageUrl": p["pageUrl"],
            "itemCount": cnt,
        })

    catalog = {
        "schema": "mhpacks-catalog-v1",
        "packCount": len(manifest),
        "counts": {
            "meshes": len(meshes_catalog),
            "slots": dict(slot_counts),
            "skins": len(skins_catalog),
            "targets": len(targets_catalog),
            "proxies": len(proxies_catalog),
            "poses": len(poses_catalog),
            "textures": sum(1 for r in img_jobs if r.startswith("textures/")),
            "thumbs": sum(1 for r in img_jobs if r.startswith("thumbs/")),
        },
        "packs": pack_summaries,
        "meshes": meshes_catalog,
        "skins": skins_catalog,
        "targets": targets_catalog,
        "proxies": proxies_catalog,
        "poses": poses_catalog,
    }
    catalog_path = OUT_ROOT / "catalog.json"
    catalog_path.write_text(json.dumps(catalog, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

    # 8. Write CREDITS.md with complete CC-BY 4.0 and CC0 attribution
    ccby_items = [
        *[("Mesh", m["name"], m["author"], m["packId"], m.get("source", "")) for m in meshes_catalog if m["license"] == "CC-BY-4.0"],
        *[("Skin", s["name"], s["author"], s["packId"], s.get("source", "")) for s in skins_catalog if s["license"] == "CC-BY-4.0"],
        *[("Morph", t["name"], t["author"], t["packId"], t.get("source", "")) for t in targets_catalog if t["license"] == "CC-BY-4.0"],
    ]
    by_author: dict[str, set[str]] = defaultdict(set)
    for _, _, author, pid, _ in ccby_items:
        by_author[author].add(pid)

    lines = [
        "# Credits & Asset Pack Licenses",
        "",
        "This project integrates assets from the official **MakeHuman Community Asset Packs**",
        "(`https://static.makehumancommunity.org/assets/assetpacks.html`), alongside **MPFB2** CC0 base assets",
        "and **Cinevva** CC0 skeletal animations.",
        "",
        "## Summary",
        f"- **Total Packs Ingested:** {len(manifest)} (38 CC0, 27 CC-BY 4.0)",
        f"- **Meshes (`.mhclo`):** {len(meshes_catalog)} ({dict(slot_counts)})",
        f"- **Skins:** {len(skins_catalog)}",
        f"- **Morph Targets:** {len(targets_catalog)}",
        f"- **Proxy Meshes:** {len(proxies_catalog)}",
        f"- **BVH Poses:** {len(poses_catalog)}",
        "",
        "## CC-BY 4.0 Authors (Attribution Required)",
        "",
        "| Author | Packs |",
        "| --- | --- |",
    ]
    for author in sorted(by_author, key=str.lower):
        packs_list = ", ".join(sorted(by_author[author]))
        lines.append(f"| {author} | `{packs_list}` |")
    lines += [
        "",
        "## CC-BY 4.0 Asset Inventory",
        "",
        "| Type | Asset | Author | Pack | Source |",
        "| --- | --- | --- | --- | --- |",
    ]
    for kind, name, author, pid, src in sorted(ccby_items, key=lambda x: (x[3], x[1])):
        src_col = f"[link]({src})" if src else "MakeHuman Community"
        lines.append(f"| {kind} | {name} | {author} | `{pid}` | {src_col} |")
    lines += [
        "",
        "## Pack Manifest",
        "",
        "| Pack | License | Items | Page |",
        "| --- | --- | --- | --- |",
    ]
    for ps in pack_summaries:
        lines.append(f"| `{ps['id']}` | {ps['license']} | {ps['itemCount']} | {ps['pageUrl']} |")
    CREDITS_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")

    # Report total disk size
    total_disk = sum(f.stat().st_size for f in OUT_ROOT.rglob("*") if f.is_file())
    print(f"\nDONE! public/assets/mhpacks/ total size = {total_disk / 1024 / 1024:.2f} MB")
    print(f"Catalog: {catalog_path} ({catalog_path.stat().st_size / 1024:.1f} KB)")
    print(f"Counts: {json.dumps(catalog['counts'], indent=2)}")

    for zf in zip_handles.values():
        zf.close()


if __name__ == "__main__":
    main()
