"""Local editor server. Only reachable from this Mac.

    python3 tools/server.py      then open http://localhost:4321
"""
import json
import mimetypes
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
import r2  # noqa: E402

ROOT = build.ROOT
CONTENT = build.CONTENT
OUT = build.OUT
EDITOR = ROOT / "editor"
MEDIA = OUT / "media"
PORT = 4321
MAX_UPLOAD = 100 * 1024 * 1024  # GitHub refuses files over 100 MB
MAX_R2_UPLOAD = 4_900_000_000  # R2's limit for a single upload is just under 5 GB

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".heic", ".heif", ".avif"}
VIDEO_EXT = {".mp4", ".mov", ".webm", ".m4v"}


def slugify(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = re.sub(r"[^a-zA-Z0-9]+", "-", text).strip("-").lower()
    return text or "untitled"


def safe_filename(name):
    stem, dot, ext = Path(name).name.rpartition(".")
    if not dot:
        stem, ext = ext, ""
    clean = slugify(stem)
    return f"{clean}.{ext.lower()}" if ext else clean


def unique_path(folder, filename):
    path = folder / filename
    n = 2
    while path.exists():
        path = folder / f"{Path(filename).stem}-{n}{Path(filename).suffix}"
        n += 1
    return path


def prepare_image(path):
    """Convert iPhone HEIC photos to JPEG and shrink huge photos, using macOS's built-in sips."""
    ext = path.suffix.lower()
    if ext in {".heic", ".heif"}:
        jpg = unique_path(path.parent, path.stem + ".jpg")
        subprocess.run(["sips", "-s", "format", "jpeg", str(path), "--out", str(jpg)], capture_output=True)
        if jpg.exists():
            path.unlink()
            path = jpg
            ext = ".jpg"
    if ext in {".jpg", ".jpeg", ".png"}:
        subprocess.run(["sips", "-Z", "2400", str(path)], capture_output=True)  # only ever shrinks
    return path


def find_exiftool():
    for c in (shutil.which("exiftool"), "/opt/homebrew/bin/exiftool", "/usr/local/bin/exiftool"):
        if c and Path(c).exists():
            return c
    return None


def strip_metadata(path):
    """Remove GPS location, camera, date and every other hidden detail from a photo or video.
    Keeps only the rotation (so photos aren't sideways) and the color profile (so colors stay right).
    Returns a warning string if it couldn't."""
    if path.suffix.lower() == ".svg":
        return None
    tool = find_exiftool()
    if not tool:
        return "Uploaded, but its hidden details (like GPS location) were NOT removed: exiftool isn't installed. Run: brew install exiftool"
    cmd = [tool, "-q", "-q", "-overwrite_original", "-all=", "-tagsfromfile", "@", "-Orientation", "-ICC_Profile"]
    if path.suffix.lower() in VIDEO_EXT:
        cmd.append("-QuickTime:Time:All=0000:00:00 00:00:00")  # recording date lives in the video's header
    r = subprocess.run(cmd + [str(path)], capture_output=True, text=True)
    if r.returncode != 0:
        return f"Uploaded, but removing hidden details failed: {r.stderr.strip()}"
    return None


def write_post(slug, title, date, draft, body):
    title = " ".join(title.split()) or "Untitled"
    front = f"---\ntitle: {title}\ndate: {date}\nformat: html\n"
    if draft:
        front += "draft: true\n"
    (CONTENT / "posts" / f"{slug}.md").write_text(front + "---\n" + body.rstrip() + "\n")


def git(*args):
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)
    return r.returncode, (r.stdout + r.stderr).strip()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass  # keep the terminal quiet

    # ----- helpers -----
    def send(self, status, body, ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body)
        if isinstance(body, str):
            body = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def serve_file(self, base, rel):
        path = (base / rel).resolve()
        if path.is_dir():
            path = path / "index.html"
        if not path.is_relative_to(base.resolve()) or not path.is_file():
            return self.send(404, "Not found", "text/plain")
        ctype = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        self.send(200, path.read_bytes(), ctype)

    def body_bytes(self):
        length = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(length) if length else b""

    def save_body(self, path, length):
        """Write an upload to disk bit by bit, so big files don't fill up memory."""
        with open(path, "wb") as f:
            left = length
            while left > 0:
                chunk = self.rfile.read(min(left, 1024 * 1024))
                if not chunk:
                    raise RuntimeError("The upload was interrupted.")
                f.write(chunk)
                left -= len(chunk)

    def body_json(self):
        return json.loads(self.body_bytes() or b"{}")

    def same_origin(self):
        origin = self.headers.get("Origin", "")
        return origin in (f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}")

    # ----- GET -----
    def do_GET(self):
        url = urlparse(self.path)
        path = unquote(url.path)
        q = parse_qs(url.query)

        if path == "/api/state":
            posts = [{k: p[k] for k in ("slug", "title", "date", "draft")} for p in build.load_posts(include_drafts=True)]
            return self.send(200, {
                "site": build.load_site(),
                "photos": build.load_photos(),
                "posts": posts,
                "git": (ROOT / ".git").exists(),
                "storage": "r2" if r2.load_config() else "local",
            })
        if path == "/api/post":
            slug = slugify(q.get("slug", [""])[0])
            file = CONTENT / "posts" / f"{slug}.md"
            if not file.exists():
                return self.send(404, {"error": "No such post"})
            post = build.parse_post(file)
            post["html"] = post["body"] if post["format"] == "html" else build.markdown(post["body"], "")
            return self.send(200, post)
        if path.startswith("/site/") or path == "/site":
            return self.serve_file(OUT, path[len("/site/"):])
        if path == "/":
            return self.serve_file(EDITOR, "index.html")
        return self.serve_file(EDITOR, path.lstrip("/"))

    # ----- POST -----
    def do_POST(self):
        if not self.same_origin():
            return self.send(403, {"error": "Forbidden"})
        url = urlparse(self.path)
        q = parse_qs(url.query)
        try:
            if url.path == "/api/site":
                data = self.body_json()
                (CONTENT / "site.json").write_text(json.dumps(data, indent=2, ensure_ascii=False))
                build.build()
                return self.send(200, {"ok": True})

            if url.path == "/api/photos":
                data = self.body_json()
                (CONTENT / "photos.json").write_text(json.dumps(data, indent=2, ensure_ascii=False))
                build.build()
                return self.send(200, {"ok": True})

            if url.path == "/api/post":
                d = self.body_json()
                slug = slugify(d.get("slug") or d.get("title", ""))
                old = slugify(d.get("oldSlug", "")) if d.get("oldSlug") else None
                if slug != old and (CONTENT / "posts" / f"{slug}.md").exists():
                    return self.send(409, {"error": f'A post with the address "{slug}" already exists.'})
                write_post(slug, d.get("title", ""), d.get("date", ""), d.get("draft", False), d.get("body", ""))
                if old and old != slug:
                    (CONTENT / "posts" / f"{old}.md").unlink(missing_ok=True)
                build.build()
                return self.send(200, {"ok": True, "slug": slug})

            if url.path == "/api/post/delete":
                slug = slugify(self.body_json().get("slug", ""))
                (CONTENT / "posts" / f"{slug}.md").unlink(missing_ok=True)
                build.build()
                return self.send(200, {"ok": True})

            if url.path == "/api/upload":
                cfg = r2.load_config()
                length = int(self.headers.get("Content-Length") or 0)
                limit = MAX_R2_UPLOAD if cfg else MAX_UPLOAD
                if length > limit:
                    msg = ("Files over 4.9 GB can't be uploaded in one go." if cfg else
                           "Files over 100 MB can't go in the site folder. Set up Cloudflare R2 (see README) to upload big files.")
                    return self.send(413, {"error": msg})
                name = safe_filename(q.get("name", ["file"])[0])
                ext = Path(name).suffix.lower()
                kind = "photos" if ext in IMAGE_EXT else "videos" if ext in VIDEO_EXT else "files"
                with tempfile.TemporaryDirectory() as tmp:
                    path = Path(tmp) / name
                    self.save_body(path, length)
                    if kind == "photos":
                        path = prepare_image(path)
                    warning = strip_metadata(path) if kind in ("photos", "videos") else None
                    if cfg:
                        key = f"{kind}/{path.stem}-{secrets.token_hex(3)}{path.suffix}"
                        src = r2.upload_file(cfg, path, key, download_name=path.name if kind == "files" else None)
                    else:
                        folder = MEDIA / kind
                        folder.mkdir(parents=True, exist_ok=True)
                        dest = unique_path(folder, path.name)
                        shutil.move(str(path), dest)
                        src = dest.relative_to(OUT).as_posix()
                return self.send(200, {"src": src, "kind": kind, "name": path.name, "warning": warning})

            if url.path == "/api/publish":
                build.build()
                if not (ROOT / ".git").exists():
                    return self.send(400, {"error": "This folder isn't connected to GitHub yet. See README.md, \"Put it online\"."})
                git("add", "-A")
                code, out = git("commit", "-m", "Update site")
                if code != 0 and "nothing to commit" in out:
                    return self.send(200, {"ok": True, "message": "Nothing new to publish."})
                code, out = git("push")
                if code != 0:
                    return self.send(500, {"error": "Saved a commit, but pushing to GitHub failed:\n" + out})
                return self.send(200, {"ok": True, "message": "Published. The live site updates in about a minute."})

            return self.send(404, {"error": "Unknown action"})
        except Exception as e:  # show problems in the editor instead of failing silently
            return self.send(500, {"error": str(e)})


if __name__ == "__main__":
    build.build()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Editor running at http://localhost:{PORT}  (close this window to stop it)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
