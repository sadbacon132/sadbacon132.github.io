# andris's site

## Editing
Double-click **Open Editor.command**. Your browser opens the editor at http://localhost:4321,
where you can change the home page, projects, posts and photos. Every change rebuilds the site
straight away. Use **View site** to see it. Close the Terminal window to stop the editor.

(The first time, macOS may ask whether to open it: right-click it → Open.)

## Folders
- `content/` – your words: `site.json` (home page + projects), `posts/*.md`, `photos.json`
- `docs/` – the finished website that goes online. Uploads land in `docs/media/`.
- `templates/` – the HTML for each page. Change these and `docs/style.css` to restyle.
- `editor/`, `tools/` – the editor itself

Don't edit the HTML files in `docs/` by hand. They're rebuilt from `content/` + `templates/`.

## Using the editor
- The middle of the editor is your site as it looks. Click any text to change it.
- Select words for a toolbar: bold, italic, links (and headings, quotes and lists in posts).
- Hover over rows, photos and links for more buttons (link, move, remove, make wide).
- In posts, the bar at the top adds photos, videos, files, YouTube videos and lines.
- The **Design** tab on the right changes colors, font, sizes and spacing. **Page** has the settings for the page you're on.
- Everything saves on its own. **Publish** puts it online.

## Put it online (one time)
1. Make a GitHub repo named `YOUR-USERNAME.github.io` and push this whole folder to it.
2. Repo → Settings → Pages → Source: "Deploy from a branch", branch `main`, folder **`/docs`**.
3. After about a minute the site is live at `https://YOUR-USERNAME.github.io`.

After that, the editor's **Publish** button commits and pushes for you.

## Where uploads go
Until `r2.json` is filled in, uploads go into `docs/media/` (100 MB per file).
With Cloudflare R2 set up, the editor uploads photos, videos and files (up to ~5 GB, DMGs included)
straight to R2 and links to them there.

`r2.json` holds your R2 keys. It's git-ignored, so it never gets published. Keep it that way.
- Check the settings work: `python3 tools/r2.py`
- Move existing media from `docs/media/` to R2 (one time): `python3 tools/move_media_to_r2.py`
