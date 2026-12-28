#!/usr/bin/env python3
"""Build a standalone preview, export GitHub Pages, or serve a live local copy."""

import argparse
from base64 import b64encode
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from subprocess import run
from urllib.parse import urlsplit
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "website"
BUILD = ROOT / "build"
DIST = ROOT / "dist"
PDF = BUILD / "sprievodca_fo.pdf"
PDFJS = "pdfjs-dist@6.5.438"
# Firefox's PDF.js build expects Math.sumPrecise in both JS contexts.
SHIM = b"Math.sumPrecise ??= xs=>Array.from(xs).reduce((a,b)=>a+b,0);\n"


def sources(install):
    if not PDF.is_file() or PDF.stat().st_size == 0:
        raise SystemExit("Najprv spustite bash scripts/build-pdf.sh")
    libs = BUILD / "pdfjs"
    if install or not libs.is_dir():
        libs = BUILD / "node_modules" / "pdfjs-dist" / "build"
    if install:
        run(["npm", "install", "--prefix", str(BUILD), "--no-save", "--ignore-scripts",
             "--omit=optional", "--no-audit", "--no-fund", PDFJS], check=True)
    files = {
        "index.html": SITE / "index.html",
        "style.css": SITE / "style.css",
        "viewer.js": SITE / "viewer.js",
        "pdf.mjs": libs / "pdf.mjs",
        "pdf.worker.mjs": libs / "pdf.worker.mjs",
        PDF.name: PDF,
    }
    for path in files.values():
        if not path.is_file():
            raise SystemExit(f"Chýba {path}. Pre inštaláciu PDF.js použite --install-pdfjs.")
    license_file = libs.parent / "LICENSE"
    if license_file.is_file():
        files["pdfjs-LICENSE.txt"] = license_file
    return files


def version_info(release):
    if release:
        return release, f"Vydanie {release}"
    tag = run(
        ["git", "describe", "--tags", "--match", "v[0-9]*", "--abbrev=0"],
        cwd=ROOT, capture_output=True, text=True,
    ).stdout.strip() or "dev"
    return tag, f"Zdroj {tag} · PDF je pracovná verzia"


def content(files, name, version):
    data = files[name].read_bytes()
    if name == "index.html":
        tag, title = version
        return (data.decode().replace("{{VERSION}}", escape(tag))
                .replace("{{VERSION_TITLE}}", escape(title)).encode())
    if name.endswith(".mjs"):
        return SHIM + data
    return data


def standalone(files, version):
    def asset(key, name):
        encoded = b64encode(content(files, name, version)).decode("ascii")
        return f'<script id="{key}" type="application/octet-stream">{encoded}</script>'

    template = content(files, "index.html", version).decode()
    css = files["style.css"].read_text(encoding="utf-8")
    js = files["viewer.js"].read_text(encoding="utf-8")
    replacements = {
        '<link rel="stylesheet" href="style.css" />': f"<style>\n{css}</style>",
        '<script type="module" src="viewer.js"></script>': f'<script type="module">\n{js}</script>',
        "<!-- PDF_ASSETS -->": "\n".join([
            asset("data", PDF.name), asset("lib", "pdf.mjs"), asset("worker", "pdf.worker.mjs"),
        ]),
    }
    for marker, value in replacements.items():
        if marker not in template:
            raise SystemExit(f"Vo website/index.html chýba {marker}")
        template = template.replace(marker, value)
    return template.encode()


# This script is injected only into responses from the local development server.
RELOAD = b"""<script>
const revision = "__REVISION__";
async function checkForEdits() {
  try {
    const response = await fetch("./__revision", {cache: "no-store"});
    if (response.ok && await response.text() !== revision) {
      location.reload();
      return;
    }
  } catch {} // Keep polling while the server restarts.
  setTimeout(checkForEdits, 700);
}
setTimeout(checkForEdits, 700);
</script>"""


def dev_handler(files, version):
    def revision():
        return ",".join(str(path.stat().st_mtime_ns) for path in files.values()).encode()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            name = urlsplit(self.path).path.removeprefix("/") or "index.html"
            try:
                if name == "__revision":
                    data, mime = revision(), "text/plain"
                elif name in files:
                    stamp = revision() if name == "index.html" else None
                    data = content(files, name, version)
                    if stamp:
                        script = RELOAD.replace(b"__REVISION__", stamp)
                        data = data.replace(b"</body>", script + b"</body>")
                    mime = {".html": "text/html; charset=utf-8", ".css": "text/css",
                            ".pdf": "application/pdf", ".txt": "text/plain"}.get(
                                files[name].suffix, "text/javascript")
                else:
                    return self.send_error(404)
            except FileNotFoundError:
                return self.send_error(503, "File being edited")
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def log_request(self, code="-", size="-"):
            if self.path != "/__revision":
                super().log_request(code, size)

    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--pages", action="store_true", help="Export the site to dist/pages/")
    mode.add_argument("--serve", action="store_true", help="Serve locally with automatic reload")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--no-open", action="store_true", help="Do not launch a browser")
    parser.add_argument("--install-pdfjs", action="store_true", help="Install pinned PDF.js with npm")
    parser.add_argument("--release", help="Tag of the published PDF supplied in build/")
    args = parser.parse_args()
    files = sources(args.install_pdfjs)
    version = version_info(args.release)
    if args.serve:
        with ThreadingHTTPServer(("127.0.0.1", args.port), dev_handler(files, version)) as server:
            url = f"http://127.0.0.1:{server.server_port}/"
            print(f"{url}  (Ctrl+C ukončí server)", flush=True)
            if not args.no_open:
                webbrowser.open(url)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
    elif args.pages:
        output = DIST / "pages"
        output.mkdir(parents=True, exist_ok=True)
        for name in files:
            (output / name).write_bytes(content(files, name, version))
        print(output)
    else:
        DIST.mkdir(exist_ok=True)
        output = DIST / "preview.html"
        output.write_bytes(standalone(files, version))
        print(output)


if __name__ == "__main__":
    main()
