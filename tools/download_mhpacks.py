#!/usr/bin/env python3
"""
Downloads and audits all MakeHuman Community asset packs listed on
https://static.makehumancommunity.org/assets/assetpacks.html into /tmp/mhpacks_zips
(outside the git repository) for clean deduplicated ingestion into public/assets/mhpacks/.
"""

import concurrent.futures
import json
import os
import re
import sys
import urllib.request
import zipfile
from collections import Counter

INDEX_URL = "https://static.makehumancommunity.org/assets/assetpacks.html"
BASE_URL = "https://static.makehumancommunity.org"
ZIP_CACHE_DIR = "/tmp/mhpacks_zips"
MANIFEST_OUT = "/tmp/mhpacks_zips/manifest.json"


def fetch_text(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "charcraft-human-ingest/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode("utf-8", "replace")


def discover_packs() -> list[dict]:
    html = fetch_text(INDEX_URL)
    pages = sorted(set(re.findall(r"/assets/assetpacks/([a-z0-9_]+\.html)", html)))
    pages = [p for p in pages if p not in ("faq.html", "release_20221122.html")]
    packs = []

    def inspect_one(page: str) -> dict:
        page_url = f"{BASE_URL}/assets/assetpacks/{page}"
        page_html = fetch_text(page_url)
        zips = re.findall(r'href="(https?://[^"]+\.zip)"', page_html)
        if not zips:
            raise RuntimeError(f"No .zip URL found on {page_url}")
        zip_url = zips[0]
        filename = zip_url.split("/")[-1]
        license_guess = "CC-BY" if "cc-by" in filename.lower() or "ccby" in filename.lower() else "CC0"
        title_match = re.search(r"<h1[^>]*>(.*?)</h1>", page_html, re.S)
        title = re.sub(r"<[^>]+>", "", title_match.group(1)).strip() if title_match else page.replace(".html", "")
        return {
            "id": page.replace(".html", ""),
            "title": title,
            "pageUrl": page_url,
            "zipUrl": zip_url,
            "zipFile": filename,
            "packLicense": license_guess,
        }

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for item in ex.map(inspect_one, pages):
            packs.append(item)
    return packs


def download_one(pack: dict) -> tuple[str, int, str]:
    dest = os.path.join(ZIP_CACHE_DIR, pack["zipFile"])
    part = dest + ".part"
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        try:
            with zipfile.ZipFile(dest, "r") as zf:
                if zf.namelist():
                    return pack["id"], os.path.getsize(dest), "cached"
        except zipfile.BadZipFile:
            os.remove(dest)

    req = urllib.request.Request(pack["zipUrl"], headers={"User-Agent": "charcraft-human-ingest/1.0"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=180) as resp:
                expected = int(resp.headers.get("Content-Length", "0") or 0)
                with open(part, "wb") as f:
                    while True:
                        chunk = resp.read(256 * 1024)
                        if not chunk:
                            break
                        f.write(chunk)
            if expected and os.path.getsize(part) != expected:
                raise IOError(f"Incomplete download {os.path.getsize(part)} != {expected}")
            with zipfile.ZipFile(part, "r") as zf:
                zf.namelist()
            os.replace(part, dest)
            return pack["id"], os.path.getsize(dest), "downloaded"
        except Exception as exc:
            if os.path.exists(part):
                os.remove(part)
            if attempt == 2:
                raise RuntimeError(f"Failed {pack['id']} ({pack['zipUrl']}): {exc}") from exc
    raise AssertionError("unreachable")


def main() -> None:
    os.makedirs(ZIP_CACHE_DIR, exist_ok=True)
    packs = discover_packs()
    print(f"Discovered {len(packs)} packs.", flush=True)

    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futures = {ex.submit(download_one, p): p for p in packs}
        for fut in concurrent.futures.as_completed(futures):
            pid, size, status = fut.result()
            done += 1
            if done % 5 == 0 or done == len(packs):
                print(f"[{done}/{len(packs)}] latest={pid} ({size / 1024 / 1024:.2f} MB, {status})", flush=True)

    ext_counts: Counter[str] = Counter()
    ext_bytes: Counter[str] = Counter()
    top_dirs: Counter[str] = Counter()
    total_uncompressed = 0

    for p in packs:
        dest = os.path.join(ZIP_CACHE_DIR, p["zipFile"])
        p["zipBytes"] = os.path.getsize(dest)
        with zipfile.ZipFile(dest, "r") as zf:
            entries = 0
            for info in zf.infolist():
                if info.is_dir():
                    continue
                entries += 1
                total_uncompressed += info.file_size
                parts = [x for x in info.filename.split("/") if x]
                if parts:
                    top_dirs[parts[0]] += 1
                ext = os.path.splitext(info.filename.lower())[1] or "<none>"
                ext_counts[ext] += 1
                ext_bytes[ext] += info.file_size
            p["entries"] = entries

    with open(MANIFEST_OUT, "w", encoding="utf-8") as f:
        json.dump(packs, f, indent=2)

    print(f"\nSaved manifest to {MANIFEST_OUT}")
    print(f"Total uncompressed across 65 packs: {total_uncompressed / 1024 / 1024 / 1024:.2f} GB")
    print("Top directories:", top_dirs.most_common(25))
    print("Extensions by size:")
    for ext, b in ext_bytes.most_common(20):
        print(f"  {ext:12s} {ext_counts[ext]:6d} files  {b / 1024 / 1024:9.2f} MB")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
