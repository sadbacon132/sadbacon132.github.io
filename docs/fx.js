/* Hover effects for words.
   In the content a word is stored simply as <span class="fx fx-physio">physiology</span>;
   this script turns it into the animated version when the page loads.
   The editor uses the same script, so what you see there is what visitors get. */
(function () {
  const EFFECTS = {
    physio: {
      name: "Physiology",
      icon: "🫀",
      pops: ["🫁", "🧠", "🦴", "🩸", "🧬"],
      ecg: true,
    },
  };

  function expand(el, editing) {
    if (el.dataset.fxReady) return;
    const key = [...el.classList].find(c => c.startsWith("fx-"))?.slice(3);
    const fx = EFFECTS[key];
    if (!fx) return;
    const word = el.textContent;
    el.dataset.word = word;
    el.dataset.fxReady = "1";
    if (editing) el.contentEditable = "false";
    el.textContent = "";

    const icon = document.createElement("span");
    icon.className = "fx-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = fx.icon;

    const wrap = document.createElement("span");
    wrap.className = "fx-word";
    wrap.setAttribute("aria-label", word);
    const letters = [...word];
    // Spread the little pop-ups evenly between the letters
    const slots = Math.min(fx.pops.length, Math.max(1, letters.length - 1));
    const every = letters.length / (slots + 1);
    let popIndex = 0;
    letters.forEach((ch, i) => {
      const l = document.createElement("span");
      l.className = "fx-l";
      l.setAttribute("aria-hidden", "true");
      l.textContent = ch;
      wrap.append(l);
      if (popIndex < slots && i + 1 >= Math.round(every * (popIndex + 1)) && i < letters.length - 1) {
        const p = document.createElement("span");
        p.className = "fx-pop";
        p.setAttribute("aria-hidden", "true");
        p.style.setProperty("--i", popIndex);
        p.textContent = fx.pops[popIndex];
        wrap.append(p);
        popIndex++;
      }
    });

    el.append(icon, wrap);
    if (fx.ecg) {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("class", "fx-ecg");
      svg.setAttribute("viewBox", "0 0 100 20");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", "M0 12 H22 L25 9 L28 12 H40 L44 1 L49 19 L53 12 H64 L68 7 L72 12 H100");
      path.setAttribute("pathLength", "1");
      svg.append(path);
      el.append(svg);
    }
    el.tabIndex = editing ? -1 : 0;
  }

  function expandAll(root, editing) {
    (root || document).querySelectorAll(".fx").forEach(el => expand(el, editing));
  }

  window.siteFx = { EFFECTS, expand, expandAll };
  if (!document.querySelector("#canvas")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => expandAll(document));
    else expandAll(document);
  }
})();
