// =====================================================================
//  Site editor. The middle of the screen is a live copy of the site:
//  click text to edit it, select text for the formatting toolbar.
// =====================================================================

const $ = (sel, el = document) => el.querySelector(sel);
const canvas = $("#canvas");
const panel = $("#panel");
const insertbar = $("#insertbar");
let state = null;        // { site, photos, posts }
let page = "home";       // current page
let tab = "page";        // right panel tab
let post = null;         // the post being edited

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v ?? "";
    else if (k === "checked") el.checked = !!v;
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}
const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function setStatus(text, isError = false) {
  const s = $("#status");
  s.textContent = text;
  s.className = "ui-status" + (isError ? " error" : "");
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
  setStatus("Uploaded");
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

// ---------- Saving ----------
let siteTimer;
function saveSite() {
  setStatus("Editing…");
  clearTimeout(siteTimer);
  siteTimer = setTimeout(async () => {
    try { await api("/api/site", state.site); setStatus("Saved"); } catch (e) { setStatus(e.message, true); }
  }, 500);
}
let photoTimer;
function savePhotos() {
  setStatus("Editing…");
  clearTimeout(photoTimer);
  photoTimer = setTimeout(async () => {
    try { await api("/api/photos", state.photos); setStatus("Saved"); } catch (e) { setStatus(e.message, true); }
  }, 400);
}

// ---------- Content paths: stored from the site root, shown in the editor under /site/ ----------
const isRelative = u => u != null && u !== "" && !/^([a-z]+:|\/|#)/i.test(u);
const mediaUrl = src => isRelative(src) ? "/site/" + src : src;

function toEditor(html) {
  const t = document.createElement("template");
  t.innerHTML = html || "";
  t.content.querySelectorAll("[src],[href]").forEach(el => {
    for (const a of ["src", "href"]) {
      const v = el.getAttribute(a);
      if (isRelative(v)) el.setAttribute(a, "/site/" + v);
    }
  });
  return t.innerHTML;
}

// Clean up what the browser's editing produces before saving
const KEEP = {
  a: ["href", "class", "download"], img: ["src", "alt"], video: ["src", "controls", "playsinline", "preload"],
  iframe: ["src", "allowfullscreen", "style"], figure: ["class"], span: ["class"],
};
const SIMPLE = new Set(["p", "br", "b", "strong", "i", "em", "u", "s", "h2", "h3", "blockquote", "ul", "ol", "li", "hr", "code", "figcaption"]);
const CLASSES = new Set(["wide", "file", "muted"]);

function clean(html, { blocks = true } = {}) {
  const t = document.createElement("template");
  t.innerHTML = html;
  const walk = node => {
    for (const el of [...node.children]) {
      if (el.classList.contains("tools")) { el.remove(); continue; }
      if (el.classList.contains("fx")) {
        const key = [...el.classList].find(c => c.startsWith("fx-"));
        const plainFx = document.createElement("span");
        plainFx.className = `fx ${key}`;
        plainFx.textContent = el.dataset.word || el.textContent;
        el.replaceWith(plainFx);
        continue;
      }
      walk(el);
      const tag = el.tagName.toLowerCase();
      if (tag === "div") {
        if (blocks) { const p = document.createElement("p"); p.append(...el.childNodes); el.replaceWith(p); }
        else el.replaceWith(...el.childNodes, document.createElement("br"));
        continue;
      }
      const keep = KEEP[tag] || (SIMPLE.has(tag) ? [] : null);
      if (!keep) { el.replaceWith(...el.childNodes); continue; }
      for (const a of [...el.attributes]) if (!keep.includes(a.name)) el.removeAttribute(a.name);
      for (const a of ["src", "href"]) {
        const v = el.getAttribute(a);
        if (v && v.startsWith("/site/")) el.setAttribute(a, v.slice(6));
      }
      if (el.hasAttribute("class")) {
        const cls = [...el.classList].filter(c => CLASSES.has(c));
        cls.length ? el.setAttribute("class", cls.join(" ")) : el.removeAttribute("class");
      }
      if (tag === "span" && !el.hasAttribute("class")) el.replaceWith(...el.childNodes);
    }
  };
  walk(t.content);
  let out = t.innerHTML.trim();
  out = out.replace(/(<p><br><\/p>\s*)+$/, "").replace(/(<br>\s*)+$/, "");
  return out;
}

// ---------- Small building blocks for the canvas ----------
function plain(el, value, onChange, placeholder) {
  el.contentEditable = "plaintext-only";
  el.textContent = value || "";
  if (placeholder) el.dataset.ph = placeholder;
  el.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); el.blur(); } });
  el.addEventListener("input", () => onChange(el.textContent.replace(/\s+/g, " ").trim()));
  el.addEventListener("click", e => e.preventDefault());
  return el;
}

function tools(buttons, where = "side") {
  return h("div", { class: `tools ${where}`, contenteditable: "false" },
    buttons.filter(Boolean).map(([label, fn, title]) =>
      h("button", { title: title || label, onmousedown: e => e.preventDefault(), onclick: e => { e.preventDefault(); e.stopPropagation(); fn(e); } }, label)));
}

function addButton(label, fn) {
  return h("button", { class: "ed-add", onclick: fn }, label);
}

function move(list, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= list.length) return false;
  [list[i], list[j]] = [list[j], list[i]];
  return true;
}

const pageLink = (label, slug) => [label, slug];
function siteDestinations() {
  const email = (state.site.links || []).find(l => (l.url || "").startsWith("mailto:"));
  return [
    pageLink("Home", "./"), pageLink(state.site.labels.writing || "Blog", "blog/"),
    pageLink(state.site.labels.projects || "Projects", "projects/"), pageLink(state.site.labels.photos || "Photos", "photos/"),
    email ? pageLink("My email", email.url) : null,
    ...state.posts.filter(p => !p.draft).slice(0, 4).map(p => pageLink(`“${p.title}”`, `blog/${p.slug}.html`)),
  ].filter(Boolean);
}

function normalizeUrl(v) {
  v = (v || "").trim();
  if (!v) return null;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(v)) return "mailto:" + v;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(v) && !/\.html?$/.test(v)) return "https://" + v;
  return v;
}

// ---------- Popovers ----------
let openPop = null;
function closePop() { if (openPop) openPop.cancel(); }
document.addEventListener("mousedown", e => { if (openPop && !openPop.el.contains(e.target)) closePop(); });

function placePop(pop, rect) {
  document.body.append(pop);
  const w = pop.offsetWidth, hgt = pop.offsetHeight;
  let left = Math.min(Math.max(8, rect.left), innerWidth - w - 8);
  let top = rect.bottom + 8;
  if (top + hgt > innerHeight - 8) top = Math.max(8, rect.top - hgt - 8);
  pop.style.left = left + "px";
  pop.style.top = top + "px";
}

// Ask where a link should go. Resolves to a url, "" to remove, or null if cancelled.
function askLink(rect, current = "", { allowUpload = false, allowRemove = true } = {}) {
  closePop();
  return new Promise(resolve => {
    const input = h("input", { type: "text", value: current && current.startsWith("/site/") ? current.slice(6) : current, placeholder: "Paste a web address or email" });
    const pop = h("div", { class: "ui-pop ui" });
    const done = v => { pop.remove(); openPop = null; resolve(v); };
    pop.append(
      h("div", { class: "t" }, "Link to a page on your site"),
      h("div", { class: "chips" }, siteDestinations().map(([label, url]) => h("button", { class: "chip", onclick: () => done(url) }, label))),
      h("div", { class: "t" }, "…or anywhere else"),
      h("div", { class: "ui-row" }, input, h("button", { class: "ui-btn ui-primary", onclick: () => done(normalizeUrl(input.value)) }, "Set")),
      h("div", { class: "ui-row" },
        allowUpload ? h("button", { class: "ui-btn", onclick: async () => {
          const [f] = await pickFiles("", false);
          if (!f) return;
          try { done((await upload(f)).src); } catch (e) { setStatus(e.message, true); }
        } }, "Upload a file…") : null,
        allowRemove && current ? h("button", { class: "ui-btn ui-danger", onclick: () => done("") }, "Remove link") : null,
        h("span", { class: "ui-grow" }),
        h("button", { class: "ui-btn", onclick: () => done(null) }, "Cancel")),
    );
    input.addEventListener("keydown", e => {
      if (e.key === "Enter") done(normalizeUrl(input.value));
      if (e.key === "Escape") done(null);
    });
    placePop(pop, rect);
    openPop = { el: pop, cancel: () => done(null) };
    input.focus();
  });
}

function askText(rect, title, value = "", placeholder = "") {
  closePop();
  return new Promise(resolve => {
    const input = h("input", { type: "text", value, placeholder });
    const pop = h("div", { class: "ui-pop ui" });
    const done = v => { pop.remove(); openPop = null; resolve(v); };
    pop.append(h("div", { class: "t" }, title),
      h("div", { class: "ui-row" }, input, h("button", { class: "ui-btn ui-primary", onclick: () => done(input.value) }, "OK")));
    input.addEventListener("keydown", e => { if (e.key === "Enter") done(input.value); if (e.key === "Escape") done(null); });
    placePop(pop, rect);
    openPop = { el: pop, cancel: () => done(null) };
    input.focus();
  });
}

// ---------- Floating formatting toolbar ----------
const fmt = $("#fmt");
let fmtHost = null;

document.addEventListener("selectionchange", () => {
  if (openPop) return;
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) { fmt.hidden = true; return; }
  const node = sel.anchorNode && (sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode);
  const host = node && node.closest("[data-rich]");
  if (!host || !canvas.contains(host)) { fmt.hidden = true; return; }
  fmtHost = host;
  showFmt(host, sel.getRangeAt(0));
});
canvas.parentElement.addEventListener("scroll", () => { fmt.hidden = true; });

function currentBlock() {
  const n = getSelection().anchorNode;
  const el = n && (n.nodeType === 3 ? n.parentElement : n);
  return el && el.closest("h2, h3, blockquote, li, p");
}

function showFmt(host, range) {
  const full = host.dataset.rich === "full";
  const linkEl = () => { const n = getSelection().anchorNode; return n && (n.nodeType === 3 ? n.parentElement : n).closest("a"); };
  const changed = () => host.dispatchEvent(new Event("input", { bubbles: true }));
  const cmd = (c, v) => () => { document.execCommand(c, false, v); changed(); refresh(); };
  const block = tag => () => {
    const b = currentBlock();
    const isIt = b && b.tagName.toLowerCase() === tag;
    document.execCommand("formatBlock", false, isIt ? "p" : tag);
    changed(); refresh();
  };
  const btn = (label, fn, on, title) => h("button", { class: on ? "on" : "", title, onmousedown: e => e.preventDefault(), onclick: fn }, label);

  function refresh() {
    const b = currentBlock();
    const tag = b ? b.tagName.toLowerCase() : "";
    fmt.replaceChildren(...[
      btn(h("b", {}, "B"), cmd("bold"), document.queryCommandState("bold"), "Bold (⌘B)"),
      btn(h("i", {}, "I"), cmd("italic"), document.queryCommandState("italic"), "Italic (⌘I)"),
      btn("Link", async () => {
        const saved = getSelection().getRangeAt(0).cloneRange();
        const current = linkEl()?.getAttribute("href") || "";
        const url = await askLink(fmt.getBoundingClientRect(), current);
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(saved);
        host.focus();
        if (url === "") document.execCommand("unlink");
        else if (url) document.execCommand("createLink", false, isRelative(url) ? "/site/" + url : url);
        changed();
      }, !!linkEl(), "Make a link"),
      full ? h("span", { class: "sep" }) : null,
      full ? btn("Heading", block("h2"), tag === "h2", "Big heading") : null,
      full ? btn("Small heading", block("h3"), tag === "h3") : null,
      full ? btn("Quote", block("blockquote"), tag === "blockquote") : null,
      full ? btn("• List", cmd("insertUnorderedList"), tag === "li", "Bullet list") : null,
    ].filter(Boolean));
    const r = range.getBoundingClientRect();
    fmt.hidden = false;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - fmt.offsetWidth / 2), innerWidth - fmt.offsetWidth - 8);
    const top = r.top - fmt.offsetHeight - 8 < 8 ? r.bottom + 8 : r.top - fmt.offsetHeight - 8;
    fmt.style.left = left + "px";
    fmt.style.top = top + "px";
  }
  refresh();
}

// Rich text areas only take plain text when pasting (no stray styles from other apps)
function richPaste(el, onFiles) {
  el.addEventListener("paste", e => {
    const files = [...e.clipboardData.files];
    e.preventDefault();
    if (files.length && onFiles) return onFiles(files);
    const text = e.clipboardData.getData("text/plain");
    document.execCommand("insertText", false, text);
  });
}

// Words with hover effects (built by hand, see docs/fx.js) show live but can't be typed into.
// Links inside the canvas never navigate away while editing
canvas.addEventListener("click", e => { if (e.target.closest("a")) e.preventDefault(); });

// =====================================================================
//  Pages
// =====================================================================

function backLink(text, hash) {
  return h("a", { class: "back", href: "#", onclick: e => { e.preventDefault(); location.hash = hash; } }, text);
}

function sectionLabel(key) {
  return plain(h("h2", { class: "label" }), state.site.labels[key], v => { state.site.labels[key] = v; saveSite(); }, "Section title");
}

// ---------- Home ----------
function renderHome() {
  const s = state.site;
  const main = h("main");

  main.append(plain(h("span", { class: "name" }), s.name, v => { s.name = v; saveSite(); $("#brand").textContent = v || "editor"; }, "Your name"));

  const intro = h("p", { class: "intro", "data-rich": "inline", "data-ph": "Write a short intro about yourself…" });
  intro.contentEditable = "true";
  intro.innerHTML = toEditor(s.intro);
  window.siteFx?.expandAll(intro, true);
  intro.addEventListener("input", () => { s.intro = clean(intro.innerHTML, { blocks: false }); saveSite(); });
  intro.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); document.execCommand("insertLineBreak"); } });
  richPaste(intro);
  main.append(intro);

  const cta = plain(h("a", { class: "cta" }), s.cta_text, v => { s.cta_text = v; saveSite(); }, "Add a link under the intro (optional)");
  main.append(h("div", { class: "has-tools", style: "display:inline-block" }, cta,
    tools([["Link goes to…", async e => {
      const url = await askLink(e.target.getBoundingClientRect(), s.cta_link, { allowRemove: false });
      if (url != null) { s.cta_link = url; saveSite(); }
    }]])));

  // Projects (edited on the Projects page)
  const projRows = h("ul", { class: "rows" }, (s.projects || []).map(p =>
    h("li", {}, h("span", {}, p.name, p.note ? h("span", { class: "note" }, p.note) : null), h("span", { class: "right" }, p.right || ""))));
  main.append(h("section", { class: "has-tools" + (s.show.projects ? "" : " is-hidden") },
    sectionLabel("projects"), projRows,
    tools([["Edit projects →", () => { location.hash = "#projects"; }]])));

  // Writing
  const posts = state.posts.filter(p => !p.draft).slice(0, 5);
  main.append(h("section", { class: "has-tools" + (s.show.writing ? "" : " is-hidden") },
    sectionLabel("writing"),
    h("ul", { class: "rows" }, posts.map(p =>
      h("li", { class: "clickable", onclick: () => { location.hash = `#post/${encodeURIComponent(p.slug)}`; } },
        h("a", { href: "#" }, p.title), h("span", { class: "right" }, shortDate(p.date))))),
    tools([["New post", () => { location.hash = "#new"; }]])));

  // Elsewhere
  const links = h("div", { class: "inline" });
  const drawLinks = () => {
    links.replaceChildren(...(s.links || []).map((l, i) => h("span", { class: "has-tools" },
      plain(h("a", { href: "#" }), l.label, v => { l.label = v; saveSite(); }, "Name"),
      tools([
        ["Link", async e => { const url = await askLink(e.target.getBoundingClientRect(), l.url, { allowRemove: false }); if (url) { l.url = url; saveSite(); } }, "Where it goes"],
        ["←", () => { if (move(s.links, i, -1)) { drawLinks(); saveSite(); } }, "Move left"],
        ["✕", () => { s.links.splice(i, 1); drawLinks(); saveSite(); }, "Remove"],
      ], "above"),
    )), addButton("+ Add", async e => {
      const url = await askLink(e.target.getBoundingClientRect(), "", { allowRemove: false });
      if (!url) return;
      s.links.push({ label: "New link", url });
      drawLinks(); saveSite();
    }));
  };
  s.links ??= [];
  drawLinks();
  main.append(h("section", { class: s.show.elsewhere ? "" : "is-hidden" }, sectionLabel("elsewhere"), links));

  // Clock
  {
    const clock = h("span");
    const tick = () => {
      try {
        clock.textContent = `${new Date().toLocaleTimeString("en-NZ", { hour12: false, timeZone: s.timezone || "UTC", hour: "2-digit", minute: "2-digit", timeZoneName: "short" })} in ${s.city || ""}`;
      } catch { clock.textContent = "Unknown time zone"; }
    };
    tick();
    const icon = h("span"); icon.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="8" cy="8" r="6.5"/><path d="M8 4.5V8l2.5 1.5"/></svg>';
    main.append(h("p", { class: "clock" + (s.show.clock ? "" : " is-hidden") }, icon, clock));
  }

  canvas.replaceChildren(main);
}

function shortDate(d) {
  const [y, m, day] = (d || "").split("-").map(Number);
  if (!y) return d || "";
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "short", year: "numeric" });
}
function longDate(d) {
  const [y, m, day] = (d || "").split("-").map(Number);
  if (!y) return d || "";
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

// ---------- Projects ----------
function renderProjects() {
  const s = state.site;
  const list = s.projects ??= [];
  const rows = h("ul", { class: "rows" });
  const draw = () => {
    rows.replaceChildren(...list.map((p, i) => h("li", { class: "has-tools" },
      h("span", {},
        plain(h("span"), p.name, v => { p.name = v; saveSite(); }, "Project name"),
        plain(h("span", { class: "note" }), p.note, v => { p.note = v; saveSite(); }, "short description")),
      plain(h("span", { class: "right" + (p.link ? " linked" : "") }), p.right, v => { p.right = v; saveSite(); }, "download ↓"),
      tools([
        ["Link", async e => {
          const url = await askLink(e.target.getBoundingClientRect(), p.link, { allowUpload: true });
          if (url != null) { p.link = url; draw(); saveSite(); }
        }, "Where the right side links to (a download, a website…)"],
        ["↑", () => { if (move(list, i, -1)) { draw(); saveSite(); } }, "Move up"],
        ["↓", () => { if (move(list, i, 1)) { draw(); saveSite(); } }, "Move down"],
        ["✕", () => { if (confirm(`Remove ${p.name || "this project"}?`)) { list.splice(i, 1); draw(); saveSite(); } }, "Remove"],
      ]),
    )));
  };
  draw();
  canvas.replaceChildren(h("main", {},
    backLink(`← ${s.name}`, "#home"),
    sectionLabel("projects"),
    rows,
    addButton("+ Add project", () => { list.push({ name: "", note: "", right: "", link: "" }); draw(); saveSite(); rows.lastElementChild?.querySelector("[contenteditable]")?.focus(); }),
  ));
}

// ---------- Writing ----------
function renderWriting() {
  canvas.replaceChildren(h("main", {},
    backLink(`← ${state.site.name}`, "#home"),
    sectionLabel("writing"),
    h("ul", { class: "rows" }, state.posts.map(p =>
      h("li", { class: "clickable", onclick: () => { location.hash = `#post/${encodeURIComponent(p.slug)}`; } },
        h("span", {}, h("a", { href: "#" }, p.title), p.draft ? h("span", { class: "note" }, "draft") : null),
        h("span", { class: "right" }, longDate(p.date))))),
    addButton("+ New post", () => { location.hash = "#new"; }),
  ));
}

// ---------- One post ----------
let postTimer, postSaving = false, postPending = false, lastRange = null;

async function openPost(slug) {
  const today = new Date().toLocaleDateString("en-CA");
  post = slug
    ? await api(`/api/post?slug=${encodeURIComponent(slug)}`)
    : { slug: "", title: "", date: today, draft: false, html: "" };

  const title = plain(h("h1"), post.title, v => { post.title = v; queuePostSave(); }, "Title");
  const date = h("p", { class: "date" }, longDate(post.date));
  const body = h("div", { class: "post-body", "data-rich": "full" });
  body.contentEditable = "true";
  body.innerHTML = toEditor(post.html || "") || "<p><br></p>";
  window.siteFx?.expandAll(body, true);
  prepMedia(body);
  body.addEventListener("input", () => queuePostSave());
  richPaste(body, files => uploadInto(files));
  body.addEventListener("dragover", e => { e.preventDefault(); body.classList.add("ed-drop"); });
  body.addEventListener("dragleave", () => body.classList.remove("ed-drop"));
  body.addEventListener("drop", e => {
    e.preventDefault(); body.classList.remove("ed-drop");
    const r = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (r) lastRange = r;
    uploadInto([...e.dataTransfer.files]);
  });
  post.titleEl = title; post.dateEl = date; post.body = body;

  canvas.replaceChildren(h("main", {},
    backLink(`← ${state.site.labels.writing}`, "#writing"),
    h("article", {}, title, date, body)));

  insertbar.hidden = false;
  insertbar.replaceChildren(
    h("button", { class: "ui-btn", onclick: async () => uploadInto(await pickFiles("image/*")) }, "+ Photo"),
    h("button", { class: "ui-btn", onclick: async () => uploadInto(await pickFiles("video/*")) }, "+ Video"),
    h("button", { class: "ui-btn", onclick: async () => uploadInto(await pickFiles("")) }, "+ File"),
    h("button", { class: "ui-btn", onclick: async e => {
      const url = await askText(e.target.getBoundingClientRect(), "Paste a YouTube or Vimeo link", "", "https://www.youtube.com/watch?v=…");
      const embed = url && videoEmbed(url);
      if (embed) insertBlock(`<figure><iframe src="${embed}" allowfullscreen style="width:100%;aspect-ratio:16/9;border:0"></iframe></figure>`);
      else if (url) setStatus("That doesn't look like a YouTube or Vimeo link", true);
    } }, "+ YouTube"),
    h("button", { class: "ui-btn", onclick: () => insertBlock("<hr>") }, "+ Line"),
  );
  if (!slug) title.focus();
  renderPanel();
}

function videoEmbed(url) {
  let m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]+)/);
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}`;
  m = url.match(/vimeo\.com\/(\d+)/);
  if (m) return `https://player.vimeo.com/video/${m[1]}`;
  return null;
}

// Photos, videos, files and embeds inside a post: not typed into, but with hover buttons
function prepMedia(body) {
  body.querySelectorAll(":scope > figure, :scope > a.file").forEach(el => {
    el.contentEditable = "false";
    const media = el.querySelector("img, video");
    let cap = el.querySelector(":scope > figcaption");
    if (media && !cap) { cap = h("figcaption"); el.append(cap); }
    if (cap) { cap.contentEditable = "plaintext-only"; cap.onkeydown = e => { if (e.key === "Enter") e.preventDefault(); }; }
    el.querySelector(":scope > .tools")?.remove();
    el.append(tools([
      el.matches("figure") ? [el.classList.contains("wide") ? "Normal size" : "Make wide", () => {
        el.classList.toggle("wide"); prepMedia(body); queuePostSave();
      }] : null,
      ["Remove", () => { el.remove(); queuePostSave(); }],
    ], "corner"));
  });
}

document.addEventListener("selectionchange", () => {
  const sel = getSelection();
  if (post?.body && sel.rangeCount && post.body.contains(sel.anchorNode)) lastRange = sel.getRangeAt(0).cloneRange();
});

function insertBlock(html) {
  const body = post.body;
  body.focus();
  const sel = getSelection();
  sel.removeAllRanges();
  if (lastRange && body.contains(lastRange.startContainer)) sel.addRange(lastRange);
  else { const r = document.createRange(); r.selectNodeContents(body); r.collapse(false); sel.addRange(r); }
  document.execCommand("insertHTML", false, html + "<p><br></p>");
  // Lift media out of paragraphs the browser may have wrapped them in
  body.querySelectorAll("p > figure, p > a.file, p > hr").forEach(el => el.parentElement.replaceWith(...el.parentElement.childNodes));
  prepMedia(body);
  queuePostSave();
}

function mediaHtml(r, name) {
  const src = mediaUrl(r.src);
  if (r.kind === "photos") return `<figure><img src="${src}" alt=""><figcaption></figcaption></figure>`;
  if (r.kind === "videos") return `<figure><video src="${src}" controls playsinline preload="metadata"></video><figcaption></figcaption></figure>`;
  return `<a class="file" href="${src}" download><span>${escapeHtml(name)}</span><span class="muted">Download ↓</span></a>`;
}

async function uploadInto(files) {
  for (const f of files) {
    try { insertBlock(mediaHtml(await upload(f), f.name)); }
    catch (e) { setStatus(e.message, true); }
  }
}

function queuePostSave() {
  setStatus("Editing…");
  clearTimeout(postTimer);
  postTimer = setTimeout(savePost, 800);
}

async function savePost() {
  if (!post) return;
  postTimer = null;
  if (postSaving) { postPending = true; return; }
  if (!post.title.trim()) { setStatus("Give the post a title to save it", true); return; }
  postSaving = true;
  try {
    const r = await api("/api/post", {
      oldSlug: post.slug, slug: post.slug || null, title: post.title, date: post.date, draft: post.draft,
      body: clean(post.body.innerHTML),
    });
    const isNew = !post.slug;
    post.slug = r.slug;
    if (isNew) { current = `#post/${encodeURIComponent(r.slug)}`; history.replaceState(null, "", current); }
    await refreshState();
    if (isNew) renderPanel();
    setStatus("Saved");
  } catch (e) { setStatus(e.message, true); }
  postSaving = false;
  if (postPending) { postPending = false; savePost(); }
}

// ---------- Photos ----------
function renderPhotos() {
  const list = state.photos;
  const grid = h("div", { class: "grid" });
  const draw = () => {
    grid.replaceChildren(...list.map((p, i) => h("a", { class: "has-tools", href: "#" },
      h("img", { src: mediaUrl(p.src), alt: p.caption || "" }),
      tools([
        ["←", () => { if (move(list, i, -1)) { draw(); savePhotos(); } }, "Move earlier"],
        ["→", () => { if (move(list, i, 1)) { draw(); savePhotos(); } }, "Move later"],
        ["Describe", async e => {
          const v = await askText(e.target.getBoundingClientRect(), "Describe this photo (helps screen readers and search)", p.caption || "");
          if (v != null) { p.caption = v; savePhotos(); }
        }],
        ["✕", () => { list.splice(i, 1); draw(); savePhotos(); }, "Remove from the page"],
      ], "corner"))));
  };
  async function add(files) {
    for (const f of files) {
      try { const r = await upload(f); if (r.kind === "photos") list.unshift({ src: r.src, caption: "" }); }
      catch (e) { setStatus(e.message, true); }
    }
    draw(); savePhotos();
  }
  const main = h("main", { class: "wide" },
    backLink(`← ${state.site.name}`, "#home"),
    sectionLabel("photos"),
    addButton("+ Add photos", async () => add(await pickFiles("image/*"))),
    h("span", { class: "ed-hint" }, "or drag them anywhere here"),
    grid);
  main.addEventListener("dragover", e => { e.preventDefault(); main.classList.add("ed-drop"); });
  main.addEventListener("dragleave", e => { if (!main.contains(e.relatedTarget)) main.classList.remove("ed-drop"); });
  main.addEventListener("drop", e => { e.preventDefault(); main.classList.remove("ed-drop"); add([...e.dataTransfer.files]); });
  draw();
  canvas.replaceChildren(main);
}

// =====================================================================
//  Right panel
// =====================================================================

const FONTS = [
  ["Clean (sans-serif)", '"Inter", -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif'],
  ["Classic (serif)", '"New York", ui-serif, Georgia, "Times New Roman", serif'],
  ["Rounded", 'ui-rounded, "SF Pro Rounded", -apple-system, sans-serif'],
  ["Typewriter (mono)", 'ui-monospace, "SF Mono", Menlo, monospace'],
  ["Editorial", '"Iowan Old Style", "Palatino Linotype", Palatino, serif'],
  ["Grotesk", '"Helvetica Neue", Helvetica, Arial, sans-serif'],
];
const SLIDERS = [
  ["size", "Text size", 12, 22, 1, "px"],
  ["leading", "Line spacing", 1.3, 2.1, 0.05, ""],
  ["column", "Page width", 380, 900, 10, "px"],
  ["top", "Space at the top", 24, 240, 4, "px"],
  ["gap", "Space between sections", 16, 140, 4, "px"],
  ["radius", "Photo corners", 0, 32, 1, "px"],
];
const COLORS = [["bg", "Background"], ["text", "Text"], ["muted", "Soft text"], ["accent", "Links"]];
const PRESETS = [
  ["Night", { bg: "#1f1f1f", text: "#ececec", muted: "#8e8e8e", accent: "#ececec", font: FONTS[0][1], size: 15, leading: 1.65 }],
  ["Day", { bg: "#fbfaf8", text: "#1b1b1b", muted: "#8a8782", accent: "#1b1b1b", font: FONTS[0][1], size: 15, leading: 1.65 }],
  ["Paper", { bg: "#f3ede2", text: "#2a251f", muted: "#8b7f70", accent: "#b4532a", font: FONTS[4][1], size: 17, leading: 1.7 }],
  ["Ink", { bg: "#0e1320", text: "#e4e8f3", muted: "#7b84a0", accent: "#8db2ff", font: FONTS[0][1], size: 15, leading: 1.65 }],
  ["Terminal", { bg: "#0b0e0b", text: "#c9f5c4", muted: "#5f8c5b", accent: "#7dff6b", font: FONTS[3][1], size: 14, leading: 1.7 }],
  ["Soft", { bg: "#f6f1f7", text: "#2d2433", muted: "#9a8ca3", accent: "#8a4fd1", font: FONTS[2][1], size: 16, leading: 1.7 }],
];

function applyTheme() {
  const t = state.site.theme;
  for (const [k, v] of Object.entries(t)) {
    if (k === "links") continue;
    const unit = SLIDERS.find(s => s[0] === k)?.[5] ?? "";
    canvas.style.setProperty(`--${k}`, v + unit);
  }
  canvas.classList.toggle("underline-links", t.links === "underline");
}

function themeChanged() { applyTheme(); saveSite(); }

function field(label, control, value) {
  return h("div", { class: "ui-field" }, h("div", { class: "lbl" }, h("span", {}, label), value ?? null), control);
}

function group(title, ...children) {
  return h("div", { class: "ui-group" }, h("div", { class: "ui-group-title" }, title), ...children);
}

function toggle(label, obj, key, after) {
  return h("label", { class: "ui-toggle" }, h("span", {}, label),
    h("input", { type: "checkbox", checked: obj[key], onchange: e => { obj[key] = e.target.checked; after(); } }));
}

function renderDesign() {
  const t = state.site.theme;
  const colorField = ([k, label]) => {
    const text = h("input", { type: "text", value: t[k] });
    const pick = h("input", { type: "color", value: t[k] });
    pick.oninput = () => { t[k] = pick.value; text.value = pick.value; themeChanged(); };
    text.onchange = () => { if (/^#[0-9a-f]{6}$/i.test(text.value)) { t[k] = text.value; pick.value = text.value; themeChanged(); } };
    return field(label, h("div", { class: "ui-color" }, pick, text));
  };
  const slider = ([k, label, min, max, step, unit]) => {
    const val = h("span", { class: "val" }, `${t[k]}${unit}`);
    return field(label, h("input", { type: "range", min, max, step, value: t[k], oninput: e => {
      t[k] = Number(e.target.value); val.textContent = `${t[k]}${unit}`; themeChanged();
    } }), val);
  };
  panel.replaceChildren(
    group("Start from a look",
      h("div", { class: "presets" }, PRESETS.map(([name, p]) => h("div", {
        class: "preset", style: `background:${p.bg};color:${p.text};font-family:${p.font.replace(/"/g, "'")}`,
        onclick: () => { Object.assign(t, p); themeChanged(); renderDesign(); },
      }, h("span", { class: "aa" }, "Aa"), h("span", { style: `color:${p.muted}` }, name))))),
    group("Colors", h("div", { class: "ui-colors" }, COLORS.map(colorField))),
    group("Text",
      field("Font", h("select", { onchange: e => { t.font = e.target.value; themeChanged(); } },
        FONTS.map(([name, stack]) => h("option", { value: stack, selected: t.font === stack }, name)))),
      ...SLIDERS.slice(0, 2).map(slider),
      field("Links in text", h("select", { onchange: e => { t.links = e.target.value; themeChanged(); } },
        h("option", { value: "plain", selected: t.links !== "underline" }, "Just colored"),
        h("option", { value: "underline", selected: t.links === "underline" }, "Underlined")))),
    group("Layout", ...SLIDERS.slice(2).map(slider)),
    group("", h("button", { class: "ui-btn", onclick: () => {
      if (!confirm("Go back to the original look?")) return;
      Object.assign(t, { ...PRESETS[0][1], column: 560, top: 96, gap: 56, radius: 6, links: "plain" });
      themeChanged(); renderDesign();
    } }, "Reset to original")),
  );
}

function renderPagePanel() {
  const s = state.site;
  const tip = text => h("p", { class: "ui-tip" }, text);
  if (page === "home") {
    const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : [s.timezone];
    panel.replaceChildren(
      group("How to edit", tip("Click any text on the page to change it. Select words to make them bold, italic or a link. Hover over things for more buttons.")),
      group("Show on the home page",
        toggle(s.labels.projects || "Projects", s.show, "projects", () => { saveSite(); renderHome(); }),
        toggle(s.labels.writing || "Writing", s.show, "writing", () => { saveSite(); renderHome(); }),
        toggle(s.labels.elsewhere || "Elsewhere", s.show, "elsewhere", () => { saveSite(); renderHome(); }),
        toggle("Local time", s.show, "clock", () => { saveSite(); renderHome(); })),
      group("Local time",
        field("City", h("input", { type: "text", value: s.city, oninput: e => { s.city = e.target.value; saveSite(); renderHome(); } })),
        field("Time zone", h("select", { onchange: e => { s.timezone = e.target.value; saveSite(); renderHome(); } },
          zones.map(z => h("option", { value: z, selected: z === s.timezone }, z.replace(/_/g, " ")))))),
    );
  } else if (page === "projects") {
    panel.replaceChildren(group("How to edit",
      tip("Click a name, description or the text on the right to change it."),
      tip("Hover over a project and click Link to choose where the right side goes: a website, a page, or a file you upload."),
      state.storage === "r2"
        ? tip("For Mac apps: hover, click Link, then “Upload a file…” and pick the DMG. Files up to about 5 GB go to Cloudflare R2.")
        : tip("Files up to 100 MB can be uploaded with Link → “Upload a file…”. Set up Cloudflare R2 for bigger files like DMGs.")));
  } else if (page === "writing") {
    panel.replaceChildren(group("Writing", tip("Click a post to edit it, or add a new one. Drafts only show here, not on the site.")));
  } else if (page === "post" && post) {
    panel.replaceChildren(
      group("Post",
        field("Date", h("input", { type: "date", value: post.date, onchange: e => {
          post.date = e.target.value; post.dateEl.textContent = longDate(post.date); queuePostSave();
        } })),
        toggle("Draft (hidden from the site)", post, "draft", () => queuePostSave()),
        post.slug ? field("Address", h("div", { class: "ui-tip", style: "margin:0;word-break:break-all" }, `/blog/${post.slug}.html`)) : null),
      group("How to edit",
        tip("Type straight into the page. Select words for bold, italic, links, headings, quotes and lists."),
        tip("Use the buttons at the top to add photos, videos, files, YouTube videos and lines. You can also drag files onto the page or paste images."),
        tip("Hover over a photo to make it wide or remove it. Click under a photo to add a caption."),
        tip("Everything saves on its own.")),
      group("",
        h("div", { class: "ui-row" },
          h("button", { class: "ui-btn", onclick: () => post.slug ? window.open(`/site/blog/${post.slug}.html`) : setStatus("Add a title first", true) }, "Preview"),
          post.slug ? h("button", { class: "ui-btn ui-danger", onclick: async () => {
            if (!confirm(`Delete "${post.title}"? This can't be undone.`)) return;
            await api("/api/post/delete", { slug: post.slug });
            post = null; await refreshState(); location.hash = "#writing";
          } }, "Delete post") : null)),
    );
  } else if (page === "photos") {
    panel.replaceChildren(group("Photos",
      tip("Add photos with the button or by dragging them onto the page. Hover over a photo to reorder, describe or remove it."),
      tip("iPhone photos are converted automatically, big ones are shrunk, and location and camera details are removed."),
      tip(state.storage === "r2" ? "Uploads are stored on Cloudflare R2." : "Uploads are stored in the site folder.")));
  }
}

function renderPanel() {
  document.querySelectorAll(".ui-tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  tab === "design" ? renderDesign() : renderPagePanel();
}
document.querySelectorAll(".ui-tabs button").forEach(b => b.addEventListener("click", () => { tab = b.dataset.tab; renderPanel(); }));

// =====================================================================
//  Publish, routing, start-up
// =====================================================================

$("#publish").onclick = async () => {
  setStatus("Publishing…");
  try { const r = await api("/api/publish", {}); setStatus(r.message); }
  catch (e) { setStatus(e.message, true); }
};

async function refreshState() {
  const data = await api("/api/state");
  state.posts = data.posts;
}

let current = location.hash;
async function route() {
  closePop();
  fmt.hidden = true;
  if (post && postTimer) { clearTimeout(postTimer); await savePost(); }
  post = null; lastRange = null;
  insertbar.hidden = true;
  const hash = (location.hash || "#home").slice(1);
  current = "#" + hash;
  page = hash.startsWith("post/") || hash === "new" ? "post" : hash;
  const navKey = page === "post" ? "writing" : page;
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#" + navKey));
  canvas.parentElement.scrollTop = 0;
  try {
    if (hash === "new") return await openPost(null);
    if (hash.startsWith("post/")) return await openPost(decodeURIComponent(hash.slice(5)));
    ({ home: renderHome, projects: renderProjects, writing: renderWriting, photos: renderPhotos }[page] || renderHome)();
    renderPanel();
  } catch (e) { setStatus(e.message, true); }
}

window.addEventListener("hashchange", route);
window.addEventListener("beforeunload", e => { if (postTimer || postSaving) e.preventDefault(); });

(async () => {
  try {
    state = await api("/api/state");
    $("#brand").textContent = state.site.name || "editor";
    applyTheme();
    await route();
  } catch (e) { setStatus(e.message, true); }
})();
