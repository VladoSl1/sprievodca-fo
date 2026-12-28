const $ = (id) => document.getElementById(id);
const main = document.querySelector("main");
const bytes = (id) => Uint8Array.from(atob($(id).textContent), (c) => c.charCodeAt(0));
const blob = (id, type) => URL.createObjectURL(new Blob([bytes(id)], { type }));
const root = document.documentElement;
const narrow = matchMedia("(max-width:925px)");
const key = `sprievodca-fo.${$("version").textContent.trim()}.`;
function read(name) {
  try {
    return localStorage.getItem(key + name);
  } catch {
    return null;
  }
}
function save(name, value) {
  try {
    localStorage.setItem(key + name, value);
  } catch {}
}
function toggle(id, cls, initial) {
  function apply(on) {
    root.classList.toggle(cls, on);
    $(id).setAttribute("aria-pressed", String(on));
  }
  apply(read(id) === null ? initial : read(id) === "true");
  $(id).onclick = () => {
    const on = $(id).getAttribute("aria-pressed") !== "true";
    apply(on);
    save(id, on);
  };
}
toggle("theme", "dark", matchMedia("(prefers-color-scheme:dark)").matches);
for (const el of document.querySelectorAll("button[title],a[title]")) {
  if (!el.textContent.trim() && !el.hasAttribute("aria-label"))
    el.setAttribute("aria-label", el.title);
}
function report(e) {
  console.error(e);
  $("status").hidden = false;
  $("status").textContent = "PDF sa nepodarilo zobraziť. " + e.message;
}

// The embedded LaTeX fonts place some accents in a separate text run.
// Join them in the text layer only, preserving the original page drawing.
function repair(content) {
  const signs = { "´": "\u0301", ˇ: "\u030c", ˆ: "\u0302", "¨": "\u0308" };
  let prefix = "",
    previous = null;
  for (const item of content.items) {
    if (!item.str) continue;
    let s = prefix + item.str;
    prefix = "";
    if (s.startsWith("’") && previous && /[tdlL]$/.test(previous.str)) {
      previous.str = (previous.str + "\u030c").normalize("NFC");
      s = s.slice(1);
    }
    if (!item.hasEOL && signs[s.at(-1)]) {
      prefix = s.at(-1);
      s = s.slice(0, -1);
    }
    item.str = s
      .replace(/([´ˇˆ¨])([a-zA-Zı])/g, (_, sign, c) => (c === "ı" ? "i" : c) + signs[sign])
      .replace(/([tdlL])’/g, "$1\u030c")
      .normalize("NFC");
    if (item.str) previous = item;
  }
  return content;
}
function fold(s) {
  return s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/gu, " ");
}
// Keep offsets into the actual selectable text, including across line breaks.
function indexText(content) {
  let text = "",
    pos = 0;
  const offsets = [],
    starts = [];
  for (const { str, hasEOL } of content.items) {
    starts.push(pos);
    for (const c of str) {
      const normalized = fold(c);
      if (normalized && !(normalized === " " && text.endsWith(" "))) {
        text += normalized;
        offsets.push(pos);
      }
      pos += c.length;
    }
    if (hasEOL && text.endsWith("-")) {
      text = text.slice(0, -1);
      offsets.pop();
    } else if (hasEOL && !text.endsWith(" ")) {
      text += " ";
      offsets.push(pos);
    }
  }
  return { text, offsets, starts };
}
function matches(index, term) {
  const hits = [];
  if (!term) return hits;
  for (let i = index.text.indexOf(term); i !== -1; i = index.text.indexOf(term, i + term.length)) {
    hits.push({ start: index.offsets[i], end: index.offsets[i + term.length - 1] + 1 });
  }
  return hits;
}

// The Firefox build of PDF.js accepts document bytes but ignores URL inputs.
async function loadPdf(offline) {
  if (offline) {
    const data = bytes("data");
    $("download").href = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
    return data;
  }
  const response = await fetch($("download").href);
  if (!response.ok) throw new Error(`Načítanie súboru zlyhalo (HTTP ${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}

async function start() {
  const offline = Boolean($("data"));
  const [data, pdfjs] = await Promise.all([
    loadPdf(offline),
    import(offline ? blob("lib", "text/javascript") : "./pdf.mjs"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = offline
    ? blob("worker", "text/javascript")
    : new URL("./pdf.worker.mjs", document.baseURI).href;
  const doc = await pdfjs.getDocument({ data, disableWorkerRendering: true }).promise;
  $("count").textContent = doc.numPages;
  const paper = (await doc.getPage(1)).getViewport({ scale: 1 });
  const pages = Array.from({ length: doc.numPages }, (_, i) => {
    const el = document.createElement("div");
    el.className = "page";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", "Strana " + (i + 1));
    main.append(el);
    return { el, num: i + 1, hits: [], painted: new Set() };
  });
  const pageFor = (p) => (p.page ??= doc.getPage(p.num));
  const contentFor = (p) =>
    (p.content ??= pageFor(p)
      .then((page) => page.getTextContent())
      .then(repair));
  let current = 1,
    width = 0,
    zoom = 1,
    selectedSection = null,
    saveFrame = 0;
  const sections = [];
  const topGap = 16;
  const point = (n) => pages[n - 1].el.offsetTop;
  const readingLine = () => main.scrollTop + Math.min(width * 0.4, main.clientHeight * 0.35);
  const sectionTop = (s) => point(s.num) + s.offset * width;
  const clamp = (n) => Math.max(1, Math.min(doc.numPages, Math.round(Number(n)) || current));
  function visibleSection(link) {
    // Each collapsed ancestor hides the selection from the level below it.
    for (let node = link?.parentElement; node && node !== $("outline"); node = node.parentElement) {
      if (node.hidden && node.classList.contains("nested")) {
        link = node.previousElementSibling.querySelector("a");
      } else if (node.tagName === "DETAILS" && !node.open) {
        link = node.querySelector("summary");
      }
    }
    return link;
  }
  function update(n) {
    current = n;
    if (document.activeElement !== $("page")) $("page").value = n;
    $("prev").disabled = n === 1;
    $("next").disabled = n === doc.numPages;
    // Prefer the first heading near the top so jumps don't skip short sections.
    const top = main.scrollTop + topGap - 2; // Allow for scroll rounding.
    const previous = sections.findLastIndex((s) => sectionTop(s) < top);
    const next = sections[previous + 1];
    const section = next && sectionTop(next) <= readingLine() ? next : sections[previous];
    const selected = visibleSection(section?.link);
    if (selected !== selectedSection) {
      selectedSection?.removeAttribute("aria-current");
      selected?.setAttribute("aria-current", "location");
      selectedSection = selected;
      if (!$("sidebar").hidden) selected?.scrollIntoView({ block: "nearest" });
    }
  }
  function remember() {
    if (!width) return;
    const top = main.scrollTop + topGap;
    const num = pages.findLastIndex((p) => p.el.offsetTop <= top + 2) + 1 || 1;
    save("position", JSON.stringify([num, (top - point(num)) / width]));
  }
  function savedPosition() {
    try {
      const saved = JSON.parse(read("position"));
      if (Array.isArray(saved) && saved.length === 2) {
        const [num, offset] = saved;
        if (Number.isInteger(num) && num >= 1 && num <= doc.numPages && Number.isFinite(offset)) {
          return { num, offset };
        }
      }
    } catch {
      // Ignore unreadable local data and start at the title page.
    }
    return { num: 1, offset: 0 };
  }
  function go(n, offset = 0) {
    n = clamp(n);
    main.scrollTo({ top: point(n) + offset * width - topGap, left: 0 });
    update(n);
  }
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  main.onscroll = () => {
    const focus = readingLine();
    update(pages.findLastIndex((p) => p.el.offsetTop <= focus) + 1 || 1);
    cancelAnimationFrame(saveFrame);
    saveFrame = requestAnimationFrame(remember);
  };
  window.addEventListener("pagehide", remember);
  function layout(factor = zoom) {
    const relative = width ? (main.scrollTop + topGap - point(current)) / width : 0;
    zoom = Math.max(0.6, Math.min(2.5, factor));
    width = Math.floor(Math.min(930, main.clientWidth - 24) * zoom);
    $("fit").textContent = Math.round(zoom * 100) + "%";
    $("minus").disabled = zoom <= 0.6;
    $("plus").disabled = zoom >= 2.5;
    observer.disconnect();
    for (const p of pages) {
      clear(p);
      p.el.style.width = width + "px";
      p.el.style.height = (width * paper.height) / paper.width + "px";
      p.el.style.setProperty("--total-scale-factor", width / paper.width);
      observer.observe(p.el);
    }
    go(current, relative);
  }

  // Named destinations are already part of the PDF outline and annotations.
  const destinations = new Map();
  async function resolve(name) {
    if (name === "toc") return { num: 5, offset: 0 };
    if (destinations.has(name)) return destinations.get(name);
    const target = await doc.getDestination(name);
    if (!target) return null;
    const num = 1 + (await doc.getPageIndex(target[0]));
    const offset = target[3] == null ? 0 : (paper.height - target[3]) / paper.width;
    const dest = { num, offset };
    destinations.set(name, dest);
    return dest;
  }
  const linkService = {
    addLinkAttributes(a, url) {
      if (!/^(https?:|mailto:)/i.test(url)) return;
      a.href = url;
      a.title = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    },
    getDestinationHash(dest) {
      if (typeof dest === "number") return "#page=" + dest;
      return "#dest=" + encodeURIComponent(dest);
    },
    goToDestination(dest) {
      const hash = this.getDestinationHash(dest);
      if (location.hash === hash) follow().catch(report);
      else location.hash = hash;
    },
  };
  // An explicit section or page takes priority, including on reload.
  const openingPosition = savedPosition();
  async function follow() {
    const fragment = location.hash;
    const hash = new URLSearchParams(fragment.slice(1));
    const name = hash.get("dest");
    const dest = name ? await resolve(name) : null;
    if (fragment !== location.hash) return;
    if (dest) return go(dest.num, dest.offset);
    const page = Number(hash.get("page"));
    if (Number.isInteger(page) && page >= 1 && page <= doc.numPages) return go(page);
    go(openingPosition.num, openingPosition.offset);
  }
  function showSidebar(open) {
    $("sidebar").hidden = !open;
    $("toc").setAttribute("aria-expanded", String(open));
    if (open && narrow.matches) showSearch(false);
    if (!narrow.matches) layout();
    if (open) selectedSection?.scrollIntoView({ block: "nearest" });
  }
  function outlineEntry(title, name, dest, parent, hasChildren, section = "") {
    const branch = document.createElement("div"),
      row = document.createElement("div");
    branch.className = "branch";
    row.className = hasChildren ? "row" : "row leaf";
    const a = document.createElement("a"),
      number = document.createElement("small");
    a.href = linkService.getDestinationHash(name);
    if (section) {
      const prefix = document.createElement("span");
      prefix.className = "section-number";
      prefix.textContent = section;
      a.append(prefix);
    }
    const label = document.createElement("span");
    label.className = "section-title";
    label.textContent = title;
    a.append(label);
    a.setAttribute("aria-label", [(section + " " + title).trim(), "strana " + dest.num].join(", "));
    number.textContent = dest.num;
    a.append(number);
    a.onclick = (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      if (narrow.matches) showSidebar(false);
      linkService.goToDestination(name);
    };
    sections.push({ ...dest, link: a });
    row.append(a);
    branch.append(row);
    parent.append(branch);
    if (!hasChildren) return;
    const button = document.createElement("button"),
      children = document.createElement("div");
    button.setAttribute("aria-label", section + " " + title);
    button.innerHTML = $("next").innerHTML;
    button.setAttribute("aria-expanded", "false");
    children.className = "nested";
    children.hidden = true;
    button.onclick = () => {
      children.hidden = !children.hidden;
      button.setAttribute("aria-expanded", String(!children.hidden));
      update(current);
    };
    row.prepend(button);
    branch.append(children);
    return children;
  }
  // Match LaTeX section.subsection.subsubsection numbering at every outline level.
  async function populate(list, parent, prefix = "") {
    for (const [index, item] of list.entries()) {
      const section = prefix + (index + 1);
      const dest = await resolve(item.dest);
      if (!dest) continue;
      const children = outlineEntry(
        item.title,
        item.dest,
        dest,
        parent,
        item.items.length > 0,
        section,
      );
      if (children) await populate(item.items, children, section + ".");
    }
  }

  // Search all pages, but insert marks only in the visible text layers.
  let results = [],
    active = -1,
    request = 0,
    indexReady,
    queryTimer;
  function paint(p) {
    if (!p.spans) return;
    for (const i of p.painted) p.spans[i].textContent = p.strings[i];
    p.painted.clear();
    if (!p.hits.length) return;
    let j = 0;
    for (let i = 0; i < p.spans.length && j < p.hits.length; i++) {
      const str = p.strings[i],
        start = p.index.starts[i],
        end = start + str.length;
      while (j < p.hits.length && p.hits[j].end <= start) j++;
      if (j >= p.hits.length || p.hits[j].start >= end || !str) continue;
      const span = p.spans[i];
      span.replaceChildren();
      p.painted.add(i);
      let offset = 0;
      for (let k = j; k < p.hits.length && p.hits[k].start < end; k++) {
        const hit = p.hits[k],
          a = Math.max(0, hit.start - start),
          b = Math.min(str.length, hit.end - start);
        const mark = document.createElement("mark");
        if (hit === results[active]) mark.className = "active";
        mark.textContent = str.slice(a, b);
        span.append(str.slice(offset, a), mark);
        offset = b;
      }
      span.append(str.slice(offset));
    }
  }
  function count() {
    $("result").textContent = results.length
      ? active + 1 + " / " + results.length
      : $("query").value.trim()
        ? "0 / 0"
        : "";
    $("up").disabled = $("down").disabled = !results.length;
  }
  async function selectResult(n) {
    if (!results.length) return;
    const before = results[active]?.page;
    active = (n + results.length) % results.length;
    const hit = results[active],
      p = hit.page;
    count();
    if (before && before !== p) paint(before);
    if (!p.spans) go(p.num);
    await ensureRendered(p);
    if (hit !== results[active] || !p.spans) return;
    paint(p);
    const mark = p.el.querySelector("mark.active");
    if (mark) mark.scrollIntoView({ block: "center", inline: "center" });
  }
  function resetResults() {
    results = [];
    active = -1;
    for (const p of pages) {
      p.hits = [];
      if (p.painted.size) paint(p);
    }
    count();
  }
  async function search() {
    clearTimeout(queryTimer);
    const id = ++request;
    resetResults();
    const term = fold($("query").value.trim());
    if (!term) return;
    $("result").textContent = "…";
    indexReady ??= (async () => {
      for (const p of pages) p.index = indexText(await contentFor(p));
    })();
    await indexReady;
    if (id !== request) return;
    for (const p of pages) {
      p.hits = matches(p.index, term);
      for (const hit of p.hits) {
        hit.page = p;
        results.push(hit);
      }
      paint(p);
    }
    count();
    const first = results.findIndex((hit) => hit.page.num >= current);
    await selectResult(Math.max(0, first));
  }
  function showSearch(open) {
    $("findbar").hidden = !open;
    $("find").setAttribute("aria-expanded", String(open));
    if (open) {
      if (narrow.matches) showSidebar(false);
      $("query").focus();
      $("query").select();
      if ($("query").value) search().catch(report);
      else count();
    } else {
      clearTimeout(queryTimer);
      request++;
      resetResults();
      if (document.activeElement === $("query")) $("find").focus();
    }
  }
  $("query").oninput = () => {
    request++;
    clearTimeout(queryTimer);
    resetResults();
    queryTimer = setTimeout(() => search().catch(report), 140);
  };
  $("query").onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      (results.length ? selectResult(active + (e.shiftKey ? -1 : 1)) : search()).catch(report);
    }
  };
  $("find").onclick = () => showSearch($("findbar").hidden);
  $("closeFind").onclick = () => showSearch(false);
  $("up").onclick = () => selectResult(active - 1).catch(report);
  $("down").onclick = () => selectResult(active + 1).catch(report);
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      showSearch(true);
    }
    if (e.key === "Escape") {
      if (!$("findbar").hidden) showSearch(false);
      else if (!$("sidebar").hidden) showSidebar(false);
    }
  });

  // Keep the PDF drawing, selectable text and clickable annotations independent.
  async function render(p, token) {
    const [page, content] = await Promise.all([pageFor(p), contentFor(p)]);
    if (p.token !== token) return;
    const viewport = page.getViewport({ scale: width / paper.width });
    const ratio = Math.min(2, window.devicePixelRatio || 1, 4000 / viewport.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(viewport.height * ratio);
    canvas.setAttribute("aria-hidden", "true");
    const text = document.createElement("div"),
      links = document.createElement("div");
    text.className = "textLayer";
    links.className = "annotationLayer";
    const textContentSource = new ReadableStream({
      start(controller) {
        controller.enqueue(content);
        controller.close();
      },
    });
    const textLayer = new pdfjs.TextLayer({ container: text, viewport, textContentSource });
    const annotations = new pdfjs.AnnotationLayer({
      div: links,
      page,
      viewport: viewport.clone({ dontFlip: true }),
      linkService,
    });
    p.task = page.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
    await Promise.all([
      p.task.promise,
      textLayer.render(),
      page.getAnnotations().then((items) => annotations.render({ annotations: items })),
    ]);
    if (p.token !== token) return;
    for (const layer of [text, links]) layer.style.width = layer.style.height = "100%";
    p.spans = textLayer.textDivs;
    p.strings = textLayer.textContentItemsStr;
    p.el.replaceChildren(canvas, text, links);
    paint(p);
    $("status").hidden = true;
  }
  function ensureRendered(p) {
    if (!p.ready) {
      p.token = Symbol();
      p.ready = render(p, p.token).catch((e) => {
        if (e.name !== "RenderingCancelledException") throw e;
      });
    }
    return p.ready;
  }
  function clear(p) {
    p.token = null;
    p.task?.cancel();
    p.task = p.ready = p.spans = p.strings = null;
    p.painted.clear();
    p.el.replaceChildren();
  }
  const byElement = new Map(pages.map((p) => [p.el, p]));
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const p = byElement.get(target);
        if (isIntersecting) ensureRendered(p).catch(report);
        else if (!window.getSelection()?.containsNode(target, true)) clear(p);
      }
    },
    { root: main, rootMargin: "450px 0px" },
  );
  main.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".textLayer")) main.classList.add("selecting");
  });
  for (const name of ["pointerup", "pointercancel", "blur"]) {
    window.addEventListener(name, () => main.classList.remove("selecting"));
  }
  // Use PDF line breaks rather than browser-inferred breaks between positioned spans.
  main.addEventListener("copy", (event) => {
    const selection = window.getSelection();
    if (!event.clipboardData || !selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!main.contains(range.commonAncestorContainer)) return;
    const fragment = range.cloneContents();
    for (const br of fragment.querySelectorAll("br")) br.replaceWith("\n");
    for (const layer of fragment.querySelectorAll(".textLayer")) layer.append("\n");
    const plain = fragment.textContent.replace(/\n{2,}/g, "\n").trimEnd();
    if (plain) {
      event.clipboardData.setData("text/plain", plain);
      event.preventDefault();
    }
  });
  $("page").onchange = () => {
    go($("page").value);
    $("page").value = current;
  };
  $("page").onkeydown = (e) => {
    if (e.key === "Enter") e.target.blur();
  };
  $("page").onfocus = (e) => e.target.select();
  $("prev").onclick = () => go(current - 1);
  $("next").onclick = () => go(current + 1);
  $("toc").onclick = () => showSidebar($("sidebar").hidden);
  $("closeToc").onclick = $("shade").onclick = () => showSidebar(false);
  $("minus").onclick = () => layout(zoom / 1.2);
  $("plus").onclick = () => layout(zoom * 1.2);
  $("fit").onclick = () => layout(1);
  window.onresize = () => layout();
  window.onhashchange = () => follow().catch(report);
  layout();
  await follow();
  // Keep the unnumbered opening pages separate from the numbered PDF outline.
  const frontMatter = document.createElement("div");
  frontMatter.className = "front-matter";
  $("outline").append(frontMatter);
  const intro = document.createElement("details");
  intro.open = true;
  intro.addEventListener("toggle", () => update(current));
  const summary = document.createElement("summary");
  summary.append($("next").querySelector("svg").cloneNode(true), "Úvodné strany");
  intro.append(summary);
  frontMatter.append(intro);
  for (const [title, page] of [
    ["Titulná strana", 1],
    ["Úvod", 2],
    ["Predslov", 3],
    ["O autoroch", 4],
  ]) {
    outlineEntry(title, page, { num: page, offset: 0 }, intro, false);
  }
  outlineEntry("Obsah", "toc", await resolve("toc"), frontMatter, false);
  await populate(await doc.getOutline(), $("outline"));
  update(current);
}
start().catch(report);
