// ---------- Tiny helpers ----------
const $ = (sel, el = document) => el.querySelector(sel);
const view = $("#view");
let state = null;

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v ?? "";
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}

function setStatus(text, isError = false) {
  const s = $("#status");
  s.textContent = text;
  s.className = "status" + (isError ? " error" : "");
}

async function api(path, body) {
  const opts = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch(path, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

async function upload(file) {
  setStatus(`Uploading ${file.name}…`);
  const res = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  if (data.warning) alert(data.warning);
  return data;
}

function pickFiles(accept, multiple = true) {
  return new Promise(resolve => {
    const p = $("#picker");
    p.accept = accept; p.multiple = multiple; p.value = "";
    p.onchange = () => resolve([...p.files]);
    p.click();
  });
}

// Save shortly after typing stops
let saveTimer;
function autosave(fn) {
  setStatus("Editing…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await fn(); setStatus("Saved"); } catch (e) { setStatus(e.message, true); }
  }, 600);
}
const saveSite = () => autosave(() => api("/api/site", state.site));
const savePhotos = () => autosave(() => api("/api/photos", state.photos));

function field(label, obj, key, { textarea = false, hint, placeholder, onchange = saveSite } = {}) {
  const input = h(textarea ? "textarea" : "input", {
    type: "text", value: obj[key], placeholder,
    oninput: e => { obj[key] = e.target.value; onchange(); },
  });
  return h("label", {}, h("span", {}, label), input, hint ? h("div", { class: "hint" }, hint) : null);
}

function move(list, i, dir, after) {
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  after();
}

// ---------- Home ----------
function renderHome() {
  const s = state.site;
  s.links ??= [];
  const links = h("div");
  const drawLinks = () => {
    links.replaceChildren(...s.links.map((l, i) => h("div", { class: "row", style: "margin-bottom:8px" },
      h("input", { type: "text", value: l.label, placeholder: "Label", style: "width:160px", oninput: e => { l.label = e.target.value; saveSite(); } }),
      h("input", { type: "text", class: "grow", value: l.url, placeholder: "https://… or mailto:…", oninput: e => { l.url = e.target.value; saveSite(); } }),
      h("button", { class: "icon", title: "Move up", onclick: () => move(s.links, i, -1, () => { drawLinks(); saveSite(); }) }, "↑"),
      h("button", { class: "icon", title: "Remove", onclick: () => { s.links.splice(i, 1); drawLinks(); saveSite(); } }, "✕"),
    )));
  };
  drawLinks();

  view.replaceChildren(
    h("h1", {}, "Home"),
    field("Name", s, "name"),
    field("Intro", s, "intro", { textarea: true, hint: "Make a link with [text](address). Example: my [blog](blog/) or [GitHub](https://github.com/you)" }),
    h("div", { class: "row" },
      h("div", { class: "grow" }, field("Link under the intro", s, "cta_text", { placeholder: "Read the blog →" })),
      h("div", { class: "grow" }, field("…goes to", s, "cta_link", { placeholder: "blog/" })),
    ),
    h("div", { class: "row" },
      h("div", { class: "grow" }, field("City", s, "city")),
      h("div", { class: "grow" }, field("Time zone", s, "timezone", { hint: "e.g. Pacific/Auckland" })),
    ),
    h("h2", {}, "Elsewhere"),
    links,
    h("button", { onclick: () => { s.links.push({ label: "", url: "" }); drawLinks(); } }, "+ Add link"),
  );
}

// ---------- Projects ----------
function renderProjects() {
  const list = state.site.projects ??= [];
  const wrap = h("div");
  const draw = () => {
    wrap.replaceChildren(...list.map((p, i) => {
      const linkInput = h("input", { type: "text", value: p.link, placeholder: "https://…", oninput: e => { p.link = e.target.value; saveSite(); } });
      return h("div", { class: "card" },
        h("div", { class: "grid2" },
          field("Name", p, "name"),
          field("Short description", p, "note"),
          field("Right side text", p, "right", { placeholder: ".dmg ↓   or   soon   or   2026" }),
          h("label", {}, h("span", {}, "Link"),
            h("div", { class: "row" }, linkInput,
              h("button", { title: "Upload a file (under 100 MB)", onclick: async () => {
                const [file] = await pickFiles("", false);
                if (!file) return;
                try { const r = await upload(file); p.link = r.src; linkInput.value = r.src; saveSite(); }
                catch (e) { setStatus(e.message, true); }
              } }, "Upload"))),
        ),
        h("div", { class: "actions" },
          h("button", { class: "icon", onclick: () => move(list, i, -1, () => { draw(); saveSite(); }) }, "↑"),
          h("button", { class: "icon", onclick: () => move(list, i, 1, () => { draw(); saveSite(); }) }, "↓"),
          h("button", { class: "icon danger", onclick: () => { if (confirm(`Remove ${p.name || "this project"}?`)) { list.splice(i, 1); draw(); saveSite(); } } }, "Remove"),
        ),
      );
    }));
  };
  draw();
  view.replaceChildren(
    h("h1", {}, "Projects", h("button", { onclick: () => { list.unshift({ name: "", note: "", right: "", link: "" }); draw(); } }, "+ New project")),
    h("p", { class: "hint", style: "margin:-16px 0 24px" }, "For a DMG, put it in a GitHub Release and paste the link: https://github.com/YOU/REPO/releases/latest/download/App.dmg"),
    wrap,
  );
}

// ---------- Writing ----------
function renderWriting() {
  view.replaceChildren(
    h("h1", {}, "Writing", h("button", { class: "primary", onclick: () => { location.hash = "#new"; } }, "+ New post")),
    ...state.posts.map(p => h("div", { class: "list-item", onclick: () => { location.hash = `#post/${encodeURIComponent(p.slug)}`; } },
      h("span", {}, h("span", { class: "t" }, p.title), p.draft ? h("span", { class: "tag" }, "draft") : null),
      h("span", { class: "muted" }, p.date),
    )),
    state.posts.length ? null : h("p", { class: "muted" }, "No posts yet."),
  );
}

function insertAtCursor(ta, text) {
  const start = ta.selectionStart, end = ta.selectionEnd;
  const before = ta.value.slice(0, start), after = ta.value.slice(end);
  const pad = (before && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : "");
  ta.value = before + pad + text + "\n\n" + after;
  ta.selectionStart = ta.selectionEnd = (before + pad + text + "\n\n").length;
  ta.dispatchEvent(new Event("input"));
  ta.focus();
}

function snippetFor(r, originalName) {
  if (r.kind === "photos") return `![](${r.src})`;
  if (r.kind === "videos") return `![](${r.src})`;
  return `[download: ${originalName}](${r.src})`;
}

async function uploadInto(ta, files) {
  for (const f of files) {
    try { insertAtCursor(ta, snippetFor(await upload(f), f.name)); setStatus("Uploaded — remember to save"); }
    catch (e) { setStatus(e.message, true); }
  }
}

async function openPost(slug) {
  const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD
  const post = slug ? await api(`/api/post?slug=${encodeURIComponent(slug)}`) : { slug: "", title: "", date: today, draft: false, body: "" };
  let dirty = false;
  const markDirty = () => { dirty = true; setStatus("Unsaved changes"); };

  const title = h("input", { type: "text", class: "title", value: post.title, placeholder: "Title", oninput: markDirty });
  const date = h("input", { type: "date", value: post.date, oninput: markDirty, style: "width:auto" });
  const draft = h("input", { type: "checkbox", onchange: markDirty });
  draft.checked = post.draft;
  const body = h("textarea", { class: "body", value: post.body, oninput: markDirty,
    placeholder: "Write here. A blank line starts a new paragraph.\n\nDrag photos, videos or files straight in here." });

  body.addEventListener("dragover", e => { e.preventDefault(); body.classList.add("over"); });
  body.addEventListener("dragleave", () => body.classList.remove("over"));
  body.addEventListener("drop", e => { e.preventDefault(); body.classList.remove("over"); uploadInto(body, [...e.dataTransfer.files]); });
  body.addEventListener("paste", e => {
    const files = [...e.clipboardData.files];
    if (files.length) { e.preventDefault(); uploadInto(body, files); }
  });

  async function save() {
    if (!title.value.trim()) return setStatus("Give the post a title first", true);
    try {
      const r = await api("/api/post", { oldSlug: post.slug, slug: post.slug || null, title: title.value, date: date.value, draft: draft.checked, body: body.value });
      post.slug = r.slug; dirty = false;
      current = `#post/${encodeURIComponent(r.slug)}`;
      history.replaceState(null, "", current);
      await loadState();
      setStatus("Saved");
    } catch (e) { setStatus(e.message, true); }
  }

  document.onkeydown = e => { if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); save(); } };
  window.onbeforeunload = () => (dirty ? true : undefined);
  leaveGuard = () => !dirty || confirm("You have unsaved changes. Leave anyway?");

  view.replaceChildren(
    h("h1", {},
      h("a", { href: "#writing", class: "muted" }, "← Writing"),
      h("span", { class: "row" },
        h("button", { onclick: () => post.slug ? window.open(`/site/blog/${post.slug}.html`) : setStatus("Save first to preview", true) }, "Preview"),
        h("button", { class: "primary", onclick: save }, "Save"))),
    title,
    h("div", { class: "row", style: "margin:12px 0 20px; gap:20px" },
      date,
      h("label", { class: "row", style: "margin:0; gap:6px" }, draft, h("span", { style: "margin:0" }, "Draft (hidden from the site)"))),
    h("div", { class: "toolbar" },
      h("button", { onclick: async () => uploadInto(body, await pickFiles("image/*")) }, "+ Photo"),
      h("button", { onclick: async () => uploadInto(body, await pickFiles("video/*")) }, "+ Video"),
      h("button", { onclick: async () => uploadInto(body, await pickFiles("")) }, "+ File"),
      h("button", { onclick: () => insertAtCursor(body, "https://www.youtube.com/watch?v=PASTE-ID") }, "+ YouTube"),
    ),
    body,
    h("p", { class: "hint" },
      "**bold**   *italic*   [link text](https://…)   # Heading   - list item   > quote.  ",
      "Add a caption between the [ ] of a photo, and {wide} after it to make it bigger. Plain HTML also works. ⌘S saves."),
    post.slug ? h("button", { class: "danger", style: "margin-top:32px", onclick: async () => {
      if (!confirm(`Delete "${post.title}"? This can't be undone.`)) return;
      await api("/api/post/delete", { slug: post.slug });
      dirty = false; await loadState(); location.hash = "#writing";
    } }, "Delete post") : null,
  );
  if (!slug) title.focus();
}

// ---------- Photos ----------
function renderPhotos() {
  const list = state.photos;
  const grid = h("div", { class: "photos" });
  const draw = () => {
    grid.replaceChildren(...list.map((p, i) => h("div", { class: "photo" },
      h("img", { src: `/site/${p.src}` }),
      h("div", { class: "bar" },
        h("input", { type: "text", value: p.caption, placeholder: "Caption (optional)", oninput: e => { p.caption = e.target.value; savePhotos(); } }),
        h("div", { class: "row" },
          h("button", { class: "icon", title: "Move earlier", onclick: () => move(list, i, -1, () => { draw(); savePhotos(); }) }, "←"),
          h("button", { class: "icon", title: "Move later", onclick: () => move(list, i, 1, () => { draw(); savePhotos(); }) }, "→"),
          h("span", { class: "grow" }),
          h("button", { class: "icon", title: "Remove from page", onclick: () => { list.splice(i, 1); draw(); savePhotos(); } }, "✕"),
        )),
    )));
  };
  async function add(files) {
    for (const f of files) {
      try { const r = await upload(f); if (r.kind === "photos") list.unshift({ src: r.src, caption: "" }); }
      catch (e) { setStatus(e.message, true); }
    }
    draw(); savePhotos();
  }
  const drop = h("div", { class: "drop", onclick: async () => add(await pickFiles("image/*")) }, "Drop photos here, or click to choose. iPhone HEIC photos are converted and big ones are resized automatically.");
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); add([...e.dataTransfer.files]); });
  draw();
  view.replaceChildren(h("h1", {}, "Photos"), drop, grid);
}

// ---------- Publish ----------
$("#publish").onclick = async () => {
  setStatus("Publishing…");
  try { const r = await api("/api/publish", {}); setStatus(r.message); }
  catch (e) { setStatus(e.message, true); }
};

// ---------- Routing ----------
let leaveGuard = () => true;
let current = location.hash;
async function loadState() { state = await api("/api/state"); $("#brand").textContent = `${state.site.name || "site"} · editor`; }

function route() {
  if (!leaveGuard()) { history.replaceState(null, "", current); return; }
  leaveGuard = () => true; document.onkeydown = null; window.onbeforeunload = null;
  const page = (location.hash || "#home").slice(1);
  current = "#" + page;
  const section = page.startsWith("post/") || page === "new" ? "writing" : page;
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#" + section));
  if (page === "new") return openPost(null);
  if (page.startsWith("post/")) return openPost(decodeURIComponent(page.slice(5))).catch(e => setStatus(e.message, true));
  ({ home: renderHome, projects: renderProjects, writing: renderWriting, photos: renderPhotos }[page] || renderHome)();
}

window.addEventListener("hashchange", route);
loadState().then(route).catch(e => setStatus(e.message, true));
