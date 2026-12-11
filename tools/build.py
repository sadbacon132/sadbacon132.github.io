"""Turns content/ + templates/ into the finished website in docs/.

Run it directly (python3 tools/build.py) or let the editor run it on every save.
"""
import html
import json
import re
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
TEMPLATES = ROOT / "templates"
OUT = ROOT / "docs"

esc = html.escape


# ---------- Text formatting ----------

def is_relative(url):
    return not re.match(r"^([a-z]+:|/|#)", url)


def fix_url(url, root):
    """Paths in content are written from the site root; adjust for the page's depth."""
    return root + url if is_relative(url) else url


def inline(text, root):
    """**bold**, *italic*, `code`, [text](url). Everything else is escaped."""
    out = esc(text, quote=False)
    out = re.sub(r"`([^`]+)`", r"<code>\1</code>", out)
    out = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", out)
    out = re.sub(r"(?<!\*)\*(?!\*)(.+?)\*", r"<em>\1</em>", out)
    out = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)",
                 lambda m: f'<a href="{esc(fix_url(html.unescape(m.group(2)), root))}">{m.group(1)}</a>', out)
    return out


VIDEO_EXT = (".mp4", ".mov", ".webm", ".m4v")
YOUTUBE = re.compile(r"^https?://(?:www\.)?(?:youtube\.com/watch\?v=|youtu\.be/)([\w-]+)\S*$")
VIMEO = re.compile(r"^https?://(?:www\.)?vimeo\.com/(\d+)\S*$")


def render_block(block, root):
    first = block.splitlines()[0].strip()

    # Raw HTML: passed through untouched
    if first.startswith("<"):
        return block

    # ![caption](src) or ![caption](src){wide}  -> photo or video
    m = re.match(r"^!\[(.*?)\]\((\S+?)\)(\{wide\})?$", block.strip())
    if m:
        caption, src, wide = m.groups()
        src = esc(fix_url(src, root))
        cls = ' class="wide"' if wide else ""
        if src.lower().endswith(VIDEO_EXT):
            media = f'<video src="{src}" controls playsinline preload="metadata"></video>'
        else:
            media = f'<img src="{src}" alt="{esc(caption)}" loading="lazy">'
        cap = f"<figcaption>{inline(caption, root)}</figcaption>" if caption else ""
        return f"<figure{cls}>{media}{cap}</figure>"

    # [download: label](src) -> download box
    m = re.match(r"^\[download:\s*(.+?)\]\((\S+?)\)$", block.strip())
    if m:
        label, src = m.groups()
        return (f'<a class="file" href="{esc(fix_url(src, root))}" download>'
                f'<span>{esc(label)}</span><span class="muted">Download ↓</span></a>')

    # A YouTube or Vimeo link on its own line -> embedded player
    for pattern, embed in ((YOUTUBE, "https://www.youtube-nocookie.com/embed/"), (VIMEO, "https://player.vimeo.com/video/")):
        m = pattern.match(block.strip())
        if m:
            return (f'<figure><iframe src="{embed}{m.group(1)}" allowfullscreen '
                    f'style="width:100%;aspect-ratio:16/9;border:0;border-radius:6px"></iframe></figure>')

    if first.startswith("## "):
        return f"<h3>{inline(first[3:], root)}</h3>"
    if first.startswith("# "):
        return f"<h2>{inline(first[2:], root)}</h2>"

    lines = block.splitlines()
    if all(l.startswith(("- ", "* ")) for l in lines):
        items = "".join(f"<li>{inline(l[2:], root)}</li>" for l in lines)
        return f"<ul>{items}</ul>"
    if all(l.startswith(">") for l in lines):
        text = " ".join(l.lstrip("> ") for l in lines)
        return f"<blockquote>{inline(text, root)}</blockquote>"

    return "<p>" + "<br>".join(inline(l, root) for l in lines) + "</p>"


def fix_html_urls(text, root):
    """Rich text from the editor stores paths from the site root; adjust them for the page's depth."""
    return re.sub(r'(src|href)="([^"]*)"', lambda m: f'{m.group(1)}="{fix_url(m.group(2), root)}"', text or "")


def markdown(text, root):
    blocks = [b for b in re.split(r"\n\s*\n", text.strip()) if b.strip()]
    return "\n".join(render_block(b, root) for b in blocks)


# ---------- Content ----------

DEFAULT_THEME = {
    "bg": "#1f1f1f", "text": "#ececec", "muted": "#8e8e8e", "accent": "#ececec",
    "font": '"Inter", -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif',
    "size": 15, "leading": 1.65, "column": 560, "top": 96, "gap": 56, "radius": 6, "links": "plain",
}
UNITS = {"size": "px", "column": "px", "top": "px", "gap": "px", "radius": "px"}
DEFAULT_LABELS = {"projects": "Projects", "writing": "Writing", "elsewhere": "Elsewhere", "photos": "Photos"}
DEFAULT_SHOW = {"projects": True, "writing": True, "elsewhere": True, "clock": True}


def load_site():
    site = json.loads((CONTENT / "site.json").read_text())
    site["theme"] = {**DEFAULT_THEME, **site.get("theme", {})}
    site["labels"] = {**DEFAULT_LABELS, **site.get("labels", {})}
    site["show"] = {**DEFAULT_SHOW, **site.get("show", {})}
    return site


def load_photos():
    path = CONTENT / "photos.json"
    return json.loads(path.read_text()) if path.exists() else []


def parse_post(path):
    raw = path.read_text()
    meta, body = {}, raw
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", raw, re.S)
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
        body = m.group(2)
    return {
        "slug": path.stem,
        "title": meta.get("title", path.stem),
        "date": meta.get("date", ""),
        "draft": meta.get("draft", "").lower() == "true",
        "format": meta.get("format", "markdown"),
        "body": body,
    }


def post_html(post, root):
    if post["format"] == "html":
        return fix_html_urls(post["body"], root)
    return markdown(post["body"], root)


def load_posts(include_drafts=False):
    posts = [parse_post(p) for p in (CONTENT / "posts").glob("*.md")]
    if not include_drafts:
        posts = [p for p in posts if not p["draft"]]
    return sorted(posts, key=lambda p: p["date"], reverse=True)


def nice_date(d, short=False):
    try:
        y, mo, da = (int(x) for x in d.split("-"))
        dt = date(y, mo, da)
    except ValueError:
        return d
    return dt.strftime("%b %Y") if short else f"{dt.strftime('%B')} {dt.day}, {dt.year}"


# ---------- Pages ----------

def fill(template, **values):
    text = (TEMPLATES / template).read_text()
    return re.sub(r"\{\{(\w+)\}\}", lambda m: str(values.get(m.group(1), "")), text)


def theme_css(theme):
    lines = [f"  --{k}: {v}{UNITS.get(k, '')};" for k, v in theme.items() if k != "links"]
    css = "/* Written by the editor's Design panel. */\n:root {\n" + "\n".join(lines) + "\n}\n"
    if theme.get("links") == "underline":
        css += (".intro a, article a { text-decoration: underline; text-underline-offset: 3px;"
                " text-decoration-color: var(--faint); }\n")
    return css


def project_rows(projects, root):
    rows = []
    for p in projects:
        name = esc(p.get("name", ""))
        note = f'<span class="note">{esc(p["note"])}</span>' if p.get("note") else ""
        right = esc(p.get("right", ""))
        link = p.get("link", "")
        if link:
            right_html = f'<a class="right" href="{esc(fix_url(link, root))}">{right}</a>'
        else:
            right_html = f'<span class="right">{right}</span>'
        rows.append(f"<li><span>{name}{note}</span>{right_html}</li>")
    return "\n      ".join(rows)


def post_rows(posts, root, short):
    return "\n      ".join(
        f'<li><a href="{root}blog/{p["slug"]}.html">{esc(p["title"])}</a>'
        f'<span class="right">{nice_date(p["date"], short)}</span></li>'
        for p in posts
    )


def section(label, inner, tag="ul", cls="rows"):
    if not inner:
        return ""
    return f'<section>\n      <h2 class="label">{esc(label)}</h2>\n      <{tag} class="{cls}">\n      {inner}\n      </{tag}>\n    </section>'


CLOCK = """<p class="clock">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="8" cy="8" r="6.5"/><path d="M8 4.5V8l2.5 1.5"/></svg>
      <span id="clock"></span>
    </p>
    <script>
      const TIME_ZONE = "%(tz)s", CITY = "%(city)s";
      function tick() {
        const t = new Date().toLocaleTimeString("en-NZ", { hour12: false, timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
        document.getElementById("clock").textContent = `${t} in ${CITY}`;
      }
      tick(); setInterval(tick, 10000);
    </script>"""


def build():
    site = load_site()
    posts = load_posts()
    photos = load_photos()
    labels, show = site["labels"], site["show"]
    name = esc(site.get("name", ""))

    (OUT / "blog").mkdir(parents=True, exist_ok=True)
    (OUT / "projects").mkdir(exist_ok=True)
    (OUT / "photos").mkdir(exist_ok=True)
    (OUT / "theme.css").write_text(theme_css(site["theme"]))

    # Home
    links = "\n        ".join(
        f'<a href="{esc(fix_url(l["url"], ""))}">{esc(l["label"])}</a>' for l in site.get("links", []) if l.get("label")
    )
    cta = ""
    if site.get("cta_text"):
        cta = f'<a class="cta" href="{esc(fix_url(site.get("cta_link", ""), ""))}">{esc(site["cta_text"])}</a>'
    clock = CLOCK % {"tz": esc(site.get("timezone", "UTC")), "city": esc(site.get("city", ""))} if show["clock"] else ""
    (OUT / "index.html").write_text(fill(
        "home.html",
        name=name,
        intro=fix_html_urls(site.get("intro", ""), ""),
        cta=cta,
        projects_section=section(labels["projects"], project_rows(site.get("projects", []), "")) if show["projects"] else "",
        writing_section=section(labels["writing"], post_rows(posts[:5], "", short=True)) if show["writing"] else "",
        links_section=section(labels["elsewhere"], links, tag="div", cls="inline") if show["elsewhere"] else "",
        clock=clock,
    ))

    # Blog index + posts
    (OUT / "blog" / "index.html").write_text(fill(
        "blog.html", name=name, label=esc(labels["writing"]), posts=post_rows(posts, "../", short=False)))
    wanted = {f"{p['slug']}.html" for p in posts} | {"index.html"}
    for old in (OUT / "blog").glob("*.html"):
        if old.name not in wanted:
            old.unlink()  # post was deleted or turned into a draft
    for p in posts:
        (OUT / "blog" / f"{p['slug']}.html").write_text(fill(
            "post.html", name=name, title=esc(p["title"]), date=nice_date(p["date"]),
            writing_label=esc(labels["writing"]), body=post_html(p, "../"),
        ))

    # Projects
    (OUT / "projects" / "index.html").write_text(fill(
        "projects.html", name=name, label=esc(labels["projects"]), projects=project_rows(site.get("projects", []), "../")))

    # Photos
    grid = "\n      ".join(
        f'<a href="{esc(fix_url(ph["src"], "../"))}"><img src="{esc(fix_url(ph["src"], "../"))}" alt="{esc(ph.get("caption", ""))}" loading="lazy"></a>'
        for ph in photos
    )
    (OUT / "photos" / "index.html").write_text(fill("photos.html", name=name, label=esc(labels["photos"]), photos=grid))

    (OUT / ".nojekyll").write_text("")  # tell GitHub Pages to serve files as-is


if __name__ == "__main__":
    build()
    print("Built site into docs/")
