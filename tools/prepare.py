"""Build the local WebView assets. Only the first build requires network access."""
import argparse
import base64
import hashlib
import io
from pathlib import Path
import shutil
import os
import subprocess
import tarfile
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
VERSION = "4.10.38"
INTEGRITY = "/Y3fcFrXEAsMjJXeL9J8+ZG9U01LbuWaYypvDW2ycW1jL269L3js3DVBjDJ0Up9Np1uqDXsDrRihHANhZOlwdQ=="
cache = ROOT / ".local-tools" / f"pdfjs-dist-{VERSION}.tgz"
cache.parent.mkdir(exist_ok=True)
if not cache.exists():
    urllib.request.urlretrieve(f"https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-{VERSION}.tgz", cache)
blob = cache.read_bytes()
if hashlib.sha512(blob).digest() != base64.b64decode(INTEGRITY):
    raise SystemExit(f"PDF.js checksum mismatch: {cache}")
parser = argparse.ArgumentParser(description="Build PaperSeal static assets")
parser.add_argument("--web", action="store_true", help="include the browser runtime and seal-core WASM")
web = parser.parse_args().web
dist = ROOT / ("dist-web" if web else "dist")
shutil.copytree(ROOT / "ui", dist, dirs_exist_ok=True)
with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as archive:
    for entry in archive.getmembers():
        name = entry.name.removeprefix("package/")
        if not entry.isfile() or ".." in Path(name).parts:
            continue
        if name in ("legacy/build/pdf.min.mjs", "legacy/build/pdf.worker.min.mjs"):
            dest = dist / "vendor" / Path(name).name
        elif name.startswith(("cmaps/", "standard_fonts/")) or name == "LICENSE":
            dest = dist / "vendor" / name
        else:
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(archive.extractfile(entry).read())
if web:
    shutil.copyfile(ROOT / "ui/library.js", dist / "stored-images.js")
    shutil.copytree(ROOT / "web/ui", dist, dirs_exist_ok=True)
    # Pages supports meta CSP; keep fonts, workers and the WASM fetch on this host.
    policy = ("default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; "
              "connect-src 'self'; img-src 'self' blob: data:; font-src 'self' blob: data:; "
              "style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'")
    html = dist / "index.html"
    html.write_text(html.read_text(encoding="utf-8").replace(
        '<meta charset="utf-8">', f'<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{policy}"><link rel="icon" href="data:,"><script src="./file-drop.js"></script>'
    ), encoding="utf-8")
    target = Path(os.environ.get("CARGO_TARGET_DIR", ROOT / "target")).resolve()
    subprocess.run(["cargo", "build", "--locked", "--release", "--target", "wasm32-unknown-unknown",
                    "-p", "paperseal-web", "--target-dir", target], cwd=ROOT, check=True)
    subprocess.run(["wasm-bindgen", "--target", "web", "--no-typescript", "--out-dir", dist / "wasm",
                    target / "wasm32-unknown-unknown/release/paperseal_web.wasm"], check=True)
    (dist / ".nojekyll").touch()
print("Static assets ready in", dist)
