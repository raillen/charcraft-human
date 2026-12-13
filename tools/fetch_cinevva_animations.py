#!/usr/bin/env python3
"""Download Cinevva CC0 animation packs, strip mannequin geometry, write manifest.

Sources (CC0-1.0):
  https://app.cinevva.com/tools/animations
  https://cdn.cinevva.com/rt/clips/1/UAL1.glb
  https://cdn.cinevva.com/rt/clips/1/UAL2.glb
  https://cdn.cinevva.com/rt/clips/1/MakeHumanPoses.glb

Output (lean, animation-only GLBs — no meshes/skins/materials/textures):
  public/assets/animations/UAL1.glb
  public/assets/animations/UAL2.glb
  public/assets/animations/MakeHumanPoses.glb
  public/assets/animations/manifest.json

Usage:
  python3 tools/fetch_cinevva_animations.py [--from-dir DIR] [--out DIR]
"""
import argparse
import hashlib
import json
import re
import struct
import subprocess
import sys
import urllib.request
from pathlib import Path

CDN = "https://cdn.cinevva.com/rt/clips/1"
CATALOG_JS_URL = "https://app.cinevva.com/assets/chunks/clips.DSgRIxWA.js"
SOURCE_PAGE = "https://app.cinevva.com/tools/animations"
PACKS = ["UAL1.glb", "UAL2.glb", "MakeHumanPoses.glb"]
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"}

COMP_FMT = {5126: "f", 5123: "H", 5125: "I", 5121: "B", 5122: "h", 5120: "b"}
COMP_SIZE = {5126: 4, 5123: 2, 5125: 4, 5121: 1, 5122: 2, 5120: 1}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}


def fetch_bytes(url: str) -> bytes:
    try:
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.read()
    except Exception:
        # cinevva CDN sometimes 403s bare urllib; curl with browser UA works.
        out = subprocess.run(
            ["curl", "-fsSL", "-A", UA["User-Agent"], url],
            capture_output=True, timeout=300, check=True,
        )
        return out.stdout


def parse_glb(data: bytes):
    if data[:4] != b"glTF":
        raise ValueError("not a GLB file")
    json_len, json_type = struct.unpack_from("<II", data, 12)
    if json_type != 0x4E4F534A:
        raise ValueError("missing JSON chunk")
    gltf = json.loads(data[20:20 + json_len])
    off = 20 + json_len
    bin_data = b""
    while off + 8 <= len(data):
        clen, ctype = struct.unpack_from("<II", data, off)
        if ctype == 0x004E4942:
            bin_data = data[off + 8:off + 8 + clen]
            break
        off += 8 + clen
    return gltf, bin_data


def read_accessor(gltf, bin_data, index):
    acc = gltf["accessors"][index]
    bv = gltf["bufferViews"][acc["bufferView"]]
    fmt = COMP_FMT[acc["componentType"]]
    ncomp = NCOMP[acc["type"]]
    start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride", COMP_SIZE[acc["componentType"]] * ncomp)
    values = []
    for i in range(acc["count"]):
        values.append(struct.unpack_from("<" + fmt * ncomp, bin_data, start + i * stride))
    return values


def strip_glb(gltf, bin_data):
    """Keep nodes + animations only; drop meshes/skins/materials/textures."""
    nodes = gltf["nodes"]
    keep_nodes = [i for i, n in enumerate(nodes) if "mesh" not in n and "camera" not in n]
    remap = {old: new for new, old in enumerate(keep_nodes)}

    # Collect animation-referenced accessors, repack tightly into a new BIN.
    new_bin = bytearray()
    new_accessors = []
    new_buffer_views = []
    acc_remap = {}

    def keep_accessor(old_index):
        if old_index in acc_remap:
            return acc_remap[old_index]
        acc = gltf["accessors"][old_index]
        values = read_accessor(gltf, bin_data, old_index)
        fmt = COMP_FMT[acc["componentType"]]
        raw = b"".join(struct.pack("<" + fmt * len(v), *v) for v in values)
        while len(new_bin) % 4:
            new_bin.append(0)
        offset = len(new_bin)
        new_bin.extend(raw)
        bv_index = len(new_buffer_views)
        new_buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(raw)})
        new_acc = {
            "bufferView": bv_index,
            "componentType": acc["componentType"],
            "count": acc["count"],
            "type": acc["type"],
        }
        for key in ("min", "max", "normalized", "name"):
            if key in acc:
                new_acc[key] = acc[key]
        acc_remap[old_index] = len(new_accessors)
        new_accessors.append(new_acc)
        return acc_remap[old_index]

    new_animations = []
    durations = {}
    for anim in gltf.get("animations", []):
        duration = 0.0
        for sampler in anim["samplers"]:
            times = gltf["accessors"][sampler["input"]]
            if times.get("max"):
                duration = max(duration, float(times["max"][0]))

        # Prune scale tracks and tracks constant at the node rest value: the
        # runtime falls back to rest TRS. (A static pose track is constant but
        # differs from rest — those must be kept.)
        kept = []  # (sampler_index, channel)
        for channel in anim["channels"]:
            target = channel["target"]
            if target["node"] not in remap or target["path"] == "scale":
                continue
            sampler = anim["samplers"][channel["sampler"]]
            values = read_accessor(gltf, bin_data, sampler["output"])
            rest_node = gltf["nodes"][target["node"]]
            if target["path"] == "rotation":
                rest = tuple(rest_node.get("rotation", (0, 0, 0, 1)))
                is_rest = all(abs(sum(a * b for a, b in zip(v, rest))) > 0.999999 for v in values)
            elif target["path"] == "translation":
                rest = tuple(rest_node.get("translation", (0, 0, 0)))
                is_rest = all(v == rest for v in values)
            else:
                is_rest = False
            if values and is_rest:
                continue
            kept.append((channel["sampler"], channel))

        sampler_remap = {}
        samplers = []
        channels = []
        for old_sampler_index, channel in kept:
            if old_sampler_index not in sampler_remap:
                sampler = anim["samplers"][old_sampler_index]
                sampler_remap[old_sampler_index] = len(samplers)
                entry = {
                    "input": keep_accessor(sampler["input"]),
                    "output": keep_accessor(sampler["output"]),
                }
                if "interpolation" in sampler:
                    entry["interpolation"] = sampler["interpolation"]
                samplers.append(entry)
            channels.append({
                "sampler": sampler_remap[old_sampler_index],
                "target": {"node": remap[channel["target"]["node"]], "path": channel["target"]["path"]},
            })
        new_animations.append({"name": anim["name"], "samplers": samplers, "channels": channels})
        durations[anim["name"]] = duration

    new_nodes = []
    for old in keep_nodes:
        node = dict(nodes[old])
        node.pop("mesh", None)
        node.pop("skin", None)
        node.pop("camera", None)
        if "children" in node:
            node["children"] = [remap[c] for c in node["children"] if c in remap]
            if not node["children"]:
                del node["children"]
        new_nodes.append(node)

    new_scenes = []
    for scene in gltf.get("scenes", []):
        new_scenes.append({
            **({k: v for k, v in scene.items() if k != "nodes"}),
            "nodes": [remap[n] for n in scene.get("nodes", []) if n in remap],
        })

    out_gltf = {
        "asset": {"version": "2.0", "generator": "polyforge cinevva ingest (fetch_cinevva_animations.py)"},
        "scene": gltf.get("scene", 0),
        "scenes": new_scenes,
        "nodes": new_nodes,
        "animations": new_animations,
        "accessors": new_accessors,
        "bufferViews": new_buffer_views,
        "buffers": [{"byteLength": len(new_bin)}],
    }

    json_bytes = json.dumps(out_gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    bin_bytes = bytes(new_bin)
    while len(bin_bytes) % 4:
        bin_bytes += b"\x00"
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    header = struct.pack("<4sII", b"glTF", 2, total)
    json_chunk = struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    bin_chunk = struct.pack("<II", len(bin_bytes), 0x004E4942) + bin_bytes
    return header + json_chunk + bin_chunk, durations


def fetch_catalog(out_dir: Path):
    """Cinevva's web catalog (source/label/group/loop/rootMotion/grounded)."""
    try:
        text = fetch_bytes(CATALOG_JS_URL).decode("utf-8", "replace")
        start = text.find("const _=[")
        end = text.find("}],y=", start)
        if start < 0 or end < 0:
            raise ValueError("catalog array not found")
        raw = text[start + len("const _="):end + 2]
        raw = re.sub(r"([{,])(\w+):", r'\1"\2":', raw)
        raw = raw.replace("!1", "false").replace("!0", "true")
        catalog = json.loads(raw)
        if len(catalog) != 359:
            raise ValueError(f"expected 359 catalog entries, got {len(catalog)}")
        return catalog
    except Exception as exc:
        manifest = out_dir / "manifest.json"
        if manifest.exists():
            print(f"catalog download failed ({exc}); reusing {manifest}", file=sys.stderr)
            return json.loads(manifest.read_text())["clips"]
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default="public/assets/animations")
    parser.add_argument("--from-dir", default=None, help="read pack GLBs from DIR instead of downloading")
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    catalog = fetch_catalog(out_dir)
    by_source = {(c["pack"], c["source"]): c for c in catalog}

    packs_meta = []
    durations_by_pack = {}
    for pack in PACKS:
        if args.from_dir:
            data = Path(args.from_dir, pack).read_bytes()
        else:
            data = fetch_bytes(f"{CDN}/{pack}")
        sha = hashlib.sha256(data).hexdigest()
        gltf, bin_data = parse_glb(data)
        stripped, durations = strip_glb(gltf, bin_data)
        durations_by_pack[pack] = durations
        (out_dir / pack).write_bytes(stripped)
        packs_meta.append({
            "file": pack,
            "sourceUrl": f"{CDN}/{pack}",
            "bytes": len(data),
            "strippedBytes": len(stripped),
            "sha256": sha,
            "animations": len(gltf.get("animations", [])),
        })
        print(f"{pack}: {len(data)} -> {len(stripped)} bytes, "
              f"{len(gltf.get('animations', []))} animations")

    clips = []
    missing = []
    for entry in catalog:
        pack = entry["pack"]
        source = entry["source"]
        duration = durations_by_pack.get(pack, {}).get(source)
        if duration is None:
            missing.append((pack, source))
            continue
        clips.append({
            "id": entry["file"][:-4] if entry["file"].endswith(".glb") else entry["file"],
            "source": source,
            "label": entry["label"],
            "pack": pack,
            "group": entry["group"],
            "kind": "pose" if pack == "MakeHumanPoses.glb" else "motion",
            "loop": bool(entry["loop"]),
            "rootMotion": bool(entry["rootMotion"]),
            "grounded": bool(entry["grounded"]),
            "duration": round(duration, 6),
        })
    if missing:
        print(f"WARNING: {len(missing)} catalog entries missing from packs: {missing[:10]}", file=sys.stderr)

    manifest = {
        "schema": 1,
        "license": "CC0-1.0",
        "sourcePage": SOURCE_PAGE,
        "generatedBy": "tools/fetch_cinevva_animations.py",
        "packs": packs_meta,
        "clips": clips,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n")
    total = sum(p["strippedBytes"] for p in packs_meta)
    print(f"manifest: {len(clips)} clips ({sum(1 for c in clips if c['kind']=='motion')} motions, "
          f"{sum(1 for c in clips if c['kind']=='pose')} poses), stripped total {total} bytes")


if __name__ == "__main__":
    main()
