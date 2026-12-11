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

## Writing posts
A blank line starts a new paragraph. **bold**, *italic*, [link](https://…), `# Heading`, `- list`, `> quote`.
Drag photos, videos or files into the text box. `{wide}` after a photo makes it wider.
A YouTube or Vimeo link on its own line becomes a player. Plain HTML works too.

## Put it online (one time)
1. Make a GitHub repo named `YOUR-USERNAME.github.io` and push this whole folder to it.
2. Repo → Settings → Pages → Source: "Deploy from a branch", branch `main`, folder **`/docs`**.
3. After about a minute the site is live at `https://YOUR-USERNAME.github.io`.

After that, the editor's **Publish** button commits and pushes for you.

## Limits
Files in the site: 100 MB each, keep the whole thing under about 1 GB.
DMGs: put them in a GitHub Release (2 GB each) and paste the link into a project.
Long videos: YouTube or Vimeo.
