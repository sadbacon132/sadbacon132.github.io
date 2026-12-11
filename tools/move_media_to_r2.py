"""One-time move: upload everything in docs/media to R2, point the site at it, then remove the local copies.

    python3 tools/move_media_to_r2.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
import r2  # noqa: E402

MEDIA = build.OUT / "media"


def main():
    cfg = r2.load_config()
    if not cfg:
        raise SystemExit("r2.json isn't filled in yet.")

    files = [p for p in sorted(MEDIA.rglob("*")) if p.is_file() and not p.name.startswith(".")]
    if not files:
        print("Nothing to move.")
        return

    moved = {}
    for p in files:
        rel = p.relative_to(build.OUT).as_posix()          # media/photos/x.jpg
        key = p.relative_to(MEDIA).as_posix()               # photos/x.jpg
        kind = key.split("/")[0]
        url = r2.upload_file(cfg, p, key, download_name=p.name if kind == "files" else None)
        moved[rel] = url
        print(f"uploaded {rel}")

    # Point every reference in the content at the new addresses
    targets = [build.CONTENT / "site.json", build.CONTENT / "photos.json", *(build.CONTENT / "posts").glob("*.md")]
    for t in targets:
        if not t.exists():
            continue
        text = t.read_text()
        new = text
        for old, url in moved.items():
            new = new.replace(f'"{old}"', f'"{url}"').replace(f"({old})", f"({url})")
        if new != text:
            t.write_text(new)
            print(f"updated {t.relative_to(build.ROOT)}")

    build.build()

    for p in files:
        p.unlink()
    print(f"Done: moved {len(files)} files to R2 and removed the local copies.")


if __name__ == "__main__":
    main()
