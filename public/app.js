const draftText = document.querySelector("#draft-text");
const draftTags = document.querySelector("#draft-tags");
const draftFiles = document.querySelector("#draft-files");
const coverButton = document.querySelector("#find-cover");
const draftPreviews = document.querySelector("#draft-previews");
const draftDrop = document.querySelector("#draft-drop");
const composer = document.querySelector(".composer");
const composerError = document.querySelector("#composer-error");
const publishButton = document.querySelector("#publish");
const feed = document.querySelector("#feed");
const clock = document.querySelector("#composer-clock");
const tagTabs = document.querySelector("#tag-tabs");
const searchForm = document.querySelector(".search");
const searchInput = document.querySelector("#entry-search");
const searchKey = document.querySelector(".search-key");
const searchClear = document.querySelector(".search-clear");
const timeline = document.querySelector("#timeline");
const timelineDays = document.querySelector(".timeline-days");
const timelineNow = document.querySelector(".timeline-now");
const timelineNowLabel = document.querySelector(".timeline-now-label");
const yearMap = document.querySelector("#year-map");
const commandDialog = document.querySelector("#commands");
const commandInput = document.querySelector("#command-input");
const commandList = document.querySelector("#command-list");
const commandOpenButton = document.querySelector(".command-open");

let draftImages = [];
let posts = [];
let activeTag = "";
let query = "";

const READING = 132;

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

function tick() {
  const now = new Date();
  clock.dateTime = now.toISOString();
  clock.textContent = timeFormat.format(now);
}

tick();
setInterval(tick, 15000);

function parseTags(value) {
  return value
    .split(",")
    .map((tag) => tag.trim().replace(/^#/, ""))
    .filter(Boolean);
}

function setError(node, message) {
  node.hidden = !message;
  node.textContent = message || "";
}

function pictureFile(file) {
  const type = (file.type || "").toLowerCase();
  if (type.startsWith("image/")) return true;
  return /\.(avif|bmp|gif|heic|heif|jpe?g|png|webp)$/i.test(file.name || "");
}

const MAX_PICTURES = 12;

function isFileDrag(event) {
  const types = event.dataTransfer && event.dataTransfer.types;
  return Boolean(types && [...types].includes("Files"));
}

async function attachPictures(files, { count, add, errorNode, paint }) {
  setError(errorNode, "");
  const list = [...files];
  if (!list.length) return;
  try {
    for (const file of list) {
      if (!pictureFile(file)) throw new Error("Only picture files can be added.");
      if (count() >= MAX_PICTURES) throw new Error("A post can include up to 12 pictures.");
      add(await readFile(file));
    }
    paint();
  } catch (error) {
    paint();
    setError(errorNode, error.message);
  }
}

function bindPictureDrop(root, highlight, onFiles) {
  if (!root) return;
  let depth = 0;
  const setOver = (on) => {
    root.classList.toggle("is-drop-over", on);
    if (highlight) highlight.classList.toggle("is-over", on);
  };
  root.addEventListener("dragenter", (event) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    depth += 1;
    setOver(true);
  });
  root.addEventListener("dragover", (event) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  root.addEventListener("dragleave", (event) => {
    if (!isFileDrag(event)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) setOver(false);
  });
  root.addEventListener("drop", (event) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    depth = 0;
    setOver(false);
    onFiles(event.dataTransfer.files);
  });
}

async function loadDrawable(file) {
  if (typeof createImageBitmap === "function") {
    try {
      const image = await createImageBitmap(file);
      return { image, close: true };
    } catch (error) {}
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("unreadable"));
      image.src = url;
    });
    return { image, close: false, url };
  } catch (error) {
    URL.revokeObjectURL(url);
    return null;
  }
}

async function readFile(file) {
  if (!pictureFile(file)) throw new Error("Only picture files can be added.");
  const drawable = await loadDrawable(file);
  if (!drawable) throw new Error("This browser could not read that picture. Try a JPEG or PNG.");
  const source = drawable.image;
  const max = 1600;
  const scale = Math.min(1, max / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, 0, 0, width, height);
  if (drawable.close && typeof source.close === "function") source.close();
  if (drawable.url) URL.revokeObjectURL(drawable.url);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("This browser could not read that picture. Try a JPEG or PNG.");
  if (blob.size > 8 * 1024 * 1024) throw new Error("Each picture must be under 8 MB.");
  const data = await blobToBase64(blob);
  return { type: "image/jpeg", data, preview: URL.createObjectURL(blob) };
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read that picture."));
    reader.readAsDataURL(blob);
  });
}

function renderDrafts() {
  draftPreviews.hidden = draftImages.length === 0;
  draftPreviews.replaceChildren();
  draftImages.forEach((image, index) => {
    const figure = document.createElement("div");
    figure.className = "shot";
    const img = document.createElement("img");
    img.src = image.preview;
    img.alt = "";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-shot";
    remove.setAttribute("aria-label", "Remove picture");
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      URL.revokeObjectURL(image.preview);
      draftImages.splice(index, 1);
      renderDrafts();
    });
    figure.append(img, remove);
    draftPreviews.append(figure);
  });
}

function draftTitle() {
  const line = draftText.value.split("\n").map((part) => part.trim()).find(Boolean) || "";
  return line.replace(/^["“]+|["”]+$/g, "").trim();
}

coverButton.addEventListener("click", async () => {
  setError(composerError, "");
  const title = draftTitle();
  if (!title) {
    setError(composerError, "Write a title to look up.");
    draftText.focus();
    return;
  }
  if (draftImages.length >= MAX_PICTURES) {
    setError(composerError, "A post can include up to 12 pictures.");
    return;
  }
  coverButton.disabled = true;
  try {
    const result = await request("/api/books?q=" + encodeURIComponent(title));
    if (!result.book || !result.book.coverId) throw new Error("No cover found for that title.");
    const response = await fetch("/api/books/cover/" + result.book.coverId);
    if (!response.ok) throw new Error("No cover found for that title.");
    const blob = await response.blob();
    const file = new File([blob], "cover.jpg", { type: blob.type || "image/jpeg" });
    draftImages.push(await readFile(file));
    renderDrafts();
  } catch (error) {
    setError(composerError, error.message);
  } finally {
    coverButton.disabled = false;
  }
});

draftFiles.addEventListener("change", async () => {
  const files = [...draftFiles.files];
  draftFiles.value = "";
  await attachPictures(files, {
    count: () => draftImages.length,
    add: (image) => draftImages.push(image),
    errorNode: composerError,
    paint: renderDrafts,
  });
});

bindPictureDrop(composer, draftDrop, (files) => {
  attachPictures(files, {
    count: () => draftImages.length,
    add: (image) => draftImages.push(image),
    errorNode: composerError,
    paint: renderDrafts,
  });
});

window.addEventListener("dragover", (event) => {
  if (isFileDrag(event)) event.preventDefault();
});
window.addEventListener("drop", (event) => {
  if (isFileDrag(event)) event.preventDefault();
});

publishButton.addEventListener("click", async () => {
  setError(composerError, "");
  const text = draftText.value.trim();
  if (!text && draftImages.length === 0) {
    setError(composerError, "Write something or add a picture.");
    draftText.focus();
    return;
  }
  publishButton.disabled = true;
  try {
    const saved = await request("/api/posts", {
      method: "POST",
      body: JSON.stringify({
        text,
        tags: parseTags(draftTags.value),
        images: draftImages.map(({ type, data }) => ({ type, data })),
      }),
    });
    draftImages.forEach((image) => URL.revokeObjectURL(image.preview));
    draftImages = [];
    draftText.value = "";
    draftTags.value = "";
    renderDrafts();
    posts.unshift(saved.post);
    renderFeed();
  } catch (error) {
    setError(composerError, error.message);
  } finally {
    publishButton.disabled = false;
  }
});

async function request(url, options) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Could not save that entry.");
  return payload;
}

function dayKey(iso) {
  const date = new Date(iso);
  return date.getFullYear() + "-" + date.getMonth() + "-" + date.getDate();
}

function tagKey(tag) {
  return String(tag).toLowerCase();
}

function svgNode(name, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
  return node;
}

const TAG_SHAPES = {
  all: [
    ["rect", { x: "3", y: "3", width: "7", height: "7", rx: "1" }],
    ["rect", { x: "14", y: "3", width: "7", height: "7", rx: "1" }],
    ["rect", { x: "14", y: "14", width: "7", height: "7", rx: "1" }],
    ["rect", { x: "3", y: "14", width: "7", height: "7", rx: "1" }],
  ],
  reading: [
    ["path", { d: "M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" }],
    ["path", { d: "M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" }],
  ],
  climate: [
    ["path", { d: "M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" }],
    ["path", { d: "M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" }],
  ],
  coding: [
    ["path", { d: "m16 18 6-6-6-6" }],
    ["path", { d: "m8 6-6 6 6 6" }],
  ],
  "green energy": [
    ["path", { d: "M13 2 3 14h9l-1 8 10-12h-9l1-8z" }],
  ],
  "software engineer": [
    ["rect", { x: "3", y: "4", width: "18", height: "12", rx: "2" }],
    ["path", { d: "M2 20h20" }],
    ["path", { d: "M8 16v4" }],
    ["path", { d: "M16 16v4" }],
  ],
  ai_text: [
    ["path", { d: "M12 8V4H8" }],
    ["rect", { x: "4", y: "8", width: "16", height: "12", rx: "2" }],
    ["path", { d: "M2 14h2" }],
    ["path", { d: "M20 14h2" }],
    ["path", { d: "M9 13v2" }],
    ["path", { d: "M15 13v2" }],
  ],
};

const TAG_FALLBACK = [
  ["path", { d: "M20.59 13.41 12 22l-9-9V3h10l7.59 7.59a2 2 0 0 1 0 2.82z" }],
  ["circle", { cx: "7.5", cy: "7.5", r: "1.2" }],
];

function tagMark(tag) {
  const key = tagKey(tag);
  const shapes = TAG_SHAPES[key] || TAG_FALLBACK;
  const svg = svgNode("svg", {
    class: "tag-mark",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    focusable: "false",
  });
  shapes.forEach(([name, attrs]) => svg.append(svgNode(name, attrs)));
  return svg;
}

function appendTagLabel(node, tag, { mark = true } = {}) {
  node.append(tagMark(tag));
  const label = document.createElement("span");
  label.className = "tag-label";
  if (mark) appendMarked(label, tag);
  else label.textContent = tag;
  node.append(label);
}

function entryTags(post) {
  return (post.tags || []).filter((tag) => tagKey(tag) !== "ai_text");
}

function collectTags() {
  const seen = new Map();
  posts.forEach((post) => {
    entryTags(post).forEach((tag) => {
      const key = tagKey(tag);
      if (!seen.has(key)) seen.set(key, tag);
    });
  });
  return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function searchTerms() {
  return [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))];
}

function postMatches(post) {
  if (activeTag && !entryTags(post).some((tag) => tagKey(tag) === activeTag)) return false;
  const terms = searchTerms();
  if (!terms.length) return true;
  const haystack = ((post.text || "") + "\n" + (post.tags || []).join("\n")).toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

function appendMarked(node, text) {
  const terms = searchTerms();
  if (!text) return;
  if (!terms.length) {
    node.append(text);
    return;
  }
  const pattern = new RegExp(terms.map(escapeRegExp).join("|"), "gi");
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) node.append(text.slice(last, match.index));
    const mark = document.createElement("mark");
    mark.className = "hit";
    mark.textContent = match[0];
    node.append(mark);
    last = match.index + match[0].length;
  }
  if (last < text.length) node.append(text.slice(last));
}

function renderTabs() {
  const tags = collectTags();
  if (activeTag && !tags.some((tag) => tagKey(tag) === activeTag)) activeTag = "";
  tagTabs.replaceChildren();
  const tabs = [{ key: "", label: "all" }].concat(tags.map((tag) => ({ key: tagKey(tag), label: tag })));
  tabs.forEach((tab) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tag-tab";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", tab.key === activeTag ? "true" : "false");
    button.setAttribute("aria-controls", "feed");
    appendTagLabel(button, tab.label, { mark: false });
    button.addEventListener("click", () => {
      activeTag = tab.key;
      renderFeed();
    });
    tagTabs.append(button);
  });
}

function renderFeed() {
  renderTabs();
  renderHeatmap();
  feed.replaceChildren();
  const visible = posts.filter(postMatches);
  if (visible.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = posts.length === 0
      ? "Nothing here yet. Your first entry will show up at the top."
      : searchTerms().length
        ? "No entries match that search."
        : "No entries with this tag.";
    feed.append(empty);
    renderTimeline();
    if (readingEdit < 0) paintReading(readingBooks);
    return;
  }

  let currentMonth = null;
  let currentDay = "";
  let dayList = null;
  visible.forEach((post) => {
    const when = new Date(post.createdAt);
    const month = monthKey(when);
    if (month !== currentMonth) {
      currentMonth = month;
      currentDay = "";
      feed.append(renderIssue(when, visible));
    }
    const key = dayKey(post.createdAt);
    if (key !== currentDay) {
      currentDay = key;
      const section = document.createElement("section");
      section.className = "day";
      section.dataset.created = post.createdAt;
      section.id = "day-" + dayId(when);
      const heading = document.createElement("h3");
      heading.className = "day-label";
      heading.textContent = dayFormat.format(when);
      dayList = document.createElement("div");
      section.append(heading, dayList);
      feed.append(section);
    }
    dayList.append(renderPost(post));
  });
  renderTimeline();
  if (readingEdit < 0) paintReading(readingBooks);
}

function renderPost(post) {
  const article = document.createElement("article");
  article.className = "post";
  article.dataset.id = post.id;

  const meta = document.createElement("div");
  meta.className = "post-meta";
  const time = document.createElement("time");
  time.dateTime = post.createdAt;
  time.textContent = timeFormat.format(new Date(post.createdAt));
  meta.append(time);
  if (post.updatedAt && post.updatedAt !== post.createdAt) {
    const edited = document.createElement("span");
    edited.className = "edited";
    edited.textContent = "Edited " + timeFormat.format(new Date(post.updatedAt));
    meta.append(edited);
  }

  const tags = renderTags(post.tags);
  const segments = postSegments(post);
  const titleSegments = segments.slice(0, 1);
  const rest = segments.slice(1);
  const body = renderBodyFrom(titleSegments);
  const caption = titleSegments.map((segment) => segment.text).join(" ").trim();

  const gallery = document.createElement("div");
  gallery.className = "gallery";
  if (!post.images.length) gallery.hidden = true;
  post.images.forEach((image, index) => {
    const figure = document.createElement("figure");
    const img = document.createElement("img");
    img.src = image.url;
    img.alt = caption || post.text || "Picture " + (index + 1) + " in this entry";
    img.addEventListener("load", () => {
      enlargeIcon(img);
      requestAnimationFrame(layoutTimeline);
    });
    img.tabIndex = 0;
    img.addEventListener("click", () => openLightbox(image.url, img.alt));
    img.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openLightbox(image.url, img.alt);
      }
    });
    figure.append(img);
    gallery.append(figure);
  });

  const actions = document.createElement("div");
  actions.className = "post-actions";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "text-btn";
  edit.textContent = "Edit";
  edit.addEventListener("click", () => startEdit(article, post));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "text-btn danger";
  remove.textContent = "Delete";
  remove.addEventListener("click", () => deletePost(post, article));
  actions.append(edit, remove);

  article.append(meta);
  if (body) article.append(body);
  article.append(gallery);
  rest.forEach((segment) => {
    const block = renderBodyFrom([segment], noteParts(segment.text) ? "post-notes" : "post-caption");
    if (block) article.append(block);
  });
  if (tags) article.append(tags);
  article.append(actions);
  return article;
}

function postSegments(post) {
  if (Array.isArray(post.segments) && post.segments.length) {
    return post.segments.map((segment) => ({ text: segment.text, ai: !!segment.ai }));
  }
  if (!post.text) return [];
  const ai = (post.tags || []).some((tag) => tag.toLowerCase() === "ai_text");
  return post.text
    .split(/\n{2,}/)
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text) => ({ text, ai }));
}

function renderBodyFrom(segments, className) {
  if (!segments.length) return null;
  const body = document.createElement("div");
  body.className = className ? "post-body " + className : "post-body";
  segments.forEach((segment) => body.append(renderSegment(segment.text, segment.ai, className === "post-notes")));
  return body;
}

function noteParts(text) {
  const lines = String(text || "").split("\n").map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  let heading = "";
  let rest = lines;
  if (!/^[-*]/.test(lines[0]) && lines.length > 1 && lines.slice(1).every((line) => /^[-*]/.test(line))) {
    heading = lines[0];
    rest = lines.slice(1);
  } else if (!lines.every((line) => /^[-*]/.test(line))) {
    return null;
  }
  return {
    heading,
    items: rest.map((line) => ({
      text: line.replace(/^[-*]+\s*/, ""),
      nested: /^--/.test(line),
    })),
  };
}

function renderSegment(text, ai, asNotes) {
  const notes = asNotes ? noteParts(text) : null;
  const row = document.createElement("div");
  row.className = "segment";
  if (notes) {
    const block = document.createElement("div");
    block.className = "note-block";
    if (notes.heading) {
      const heading = document.createElement("p");
      heading.className = "note-heading";
      appendLinkedText(heading, notes.heading);
      block.append(heading);
    }
    const list = document.createElement("ul");
    list.className = "arrow-notes";
    notes.items.forEach((item) => {
      const entry = document.createElement("li");
      if (item.nested) entry.className = "nested";
      appendLinkedText(entry, item.text);
      list.append(entry);
    });
    block.append(list);
    row.append(block);
  } else {
    const paragraph = document.createElement("p");
    appendLinkedText(paragraph, text);
    row.append(paragraph);
  }
  if (ai) row.append(aiTag());
  return row;
}

function linkTarget(raw) {
  return raw.replace(/[)\]}.,;:!?]+$/g, "") || raw;
}

function isWebLink(raw) {
  if (/^https?:\/\//i.test(raw)) return true;
  const tld = linkTarget(raw).split(".").pop().toLowerCase();
  return !["jl", "py", "js", "ts", "css", "html", "json", "md", "txt", "png", "jpg", "jpeg", "gif", "webp", "svg", "rb", "go", "rs", "cpp", "java"].includes(tld);
}

function appendLinkedText(node, text) {
  const pattern = /(https?:\/\/[^\s]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})/gi;
  let last = 0;
  let match = pattern.exec(text);
  while (match) {
    if (match.index > last) appendMarked(node, text.slice(last, match.index));
    const shown = linkTarget(match[0]);
    if (!isWebLink(shown)) {
      appendMarked(node, match[0]);
      last = match.index + match[0].length;
      match = pattern.exec(text);
      continue;
    }
    const link = document.createElement("a");
    link.href = /^https?:\/\//i.test(shown) ? shown : "https://" + shown;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    appendMarked(link, shown);
    node.append(link);
    last = match.index + shown.length;
    match = pattern.exec(text);
  }
  if (last < text.length) appendMarked(node, text.slice(last));
}

function enlargeIcon(img) {
  if (img.naturalWidth > 0 && img.naturalWidth <= 48) {
    img.style.width = img.naturalWidth * 8 + "px";
    img.style.height = "auto";
    img.style.imageRendering = "pixelated";
  }
}

function aiTag() {
  const tag = document.createElement("span");
  tag.className = "ai-tag";
  appendTagLabel(tag, "ai_text");
  return tag;
}

function renderTags(tags) {
  const visible = (tags || []).filter((tag) => tag.toLowerCase() !== "ai_text");
  if (visible.length === 0) return null;
  const list = document.createElement("ul");
  list.className = "tags";
  visible.forEach((tag) => {
    const item = document.createElement("li");
    appendTagLabel(item, tag);
    list.append(item);
  });
  return list;
}

function startEdit(article, post) {
  article.replaceChildren();
  const kept = post.images.map((image) => ({ ...image, kept: true }));
  const added = [];

  const meta = document.createElement("div");
  meta.className = "post-meta";
  const time = document.createElement("time");
  time.dateTime = post.createdAt;
  time.textContent = dayFormat.format(new Date(post.createdAt)) + " · " + timeFormat.format(new Date(post.createdAt));
  meta.append(time);

  const drafts = postSegments(post).map((segment) => ({
    text: segment.text,
    ai: !!segment.ai,
    original: segment.text,
  }));
  if (drafts.length === 0) drafts.push({ text: "", ai: false, original: "" });

  const editors = document.createElement("div");
  editors.className = "edit-segments";
  drafts.forEach((segment) => {
    const row = document.createElement("div");
    row.className = "segment";
    const field = document.createElement("textarea");
    field.className = "edit-text";
    field.setAttribute("aria-label", "Entry text");
    field.rows = Math.min(10, Math.max(3, segment.text.split("\n").length + 1));
    field.value = segment.text;
    const mark = segment.ai ? aiTag() : null;
    field.addEventListener("input", () => {
      segment.text = field.value;
      if (mark) mark.hidden = field.value.trim() !== segment.original;
    });
    row.append(field);
    if (mark) row.append(mark);
    editors.append(row);
  });

  const tags = document.createElement("input");
  tags.className = "edit-tags";
  tags.type = "text";
  tags.setAttribute("aria-label", "Tags");
  tags.placeholder = "Tags, separated by commas";
  tags.value = (post.tags || []).filter((tag) => tag.toLowerCase() !== "ai_text").join(", ");

  const previews = document.createElement("div");
  previews.className = "previews";
  const drop = document.createElement("div");
  drop.className = "drop-target";
  drop.textContent = "Drop pictures here";
  const error = document.createElement("p");
  error.className = "form-error";
  error.hidden = true;

  function paint() {
    const images = kept.concat(added);
    previews.hidden = images.length === 0;
    previews.replaceChildren();
    images.forEach((image) => {
      const figure = document.createElement("div");
      figure.className = "shot";
      const img = document.createElement("img");
      img.src = image.url || image.preview;
      img.alt = "";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "remove-shot";
      button.setAttribute("aria-label", "Remove picture");
      button.textContent = "×";
      button.addEventListener("click", () => {
        if (image.kept) {
          const index = kept.findIndex((item) => item.id === image.id);
          kept.splice(index, 1);
        } else {
          const index = added.indexOf(image);
          URL.revokeObjectURL(image.preview);
          added.splice(index, 1);
        }
        paint();
      });
      figure.append(img, button);
      previews.append(figure);
    });
  }

  const fileLabel = document.createElement("label");
  fileLabel.className = "file-btn";
  fileLabel.append("Add pictures");
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*,.heic,.heif";
  input.multiple = true;
  input.addEventListener("change", async () => {
    const files = [...input.files];
    input.value = "";
    await attachPictures(files, {
      count: () => kept.length + added.length,
      add: (image) => added.push(image),
      errorNode: error,
      paint,
    });
  });
  fileLabel.append(input);
  bindPictureDrop(article, drop, (files) => {
    attachPictures(files, {
      count: () => kept.length + added.length,
      add: (image) => added.push(image),
      errorNode: error,
      paint,
    });
  });

  const actions = document.createElement("div");
  actions.className = "edit-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "cancel-edit";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => {
    added.forEach((image) => URL.revokeObjectURL(image.preview));
    renderFeed();
  });
  const save = document.createElement("button");
  save.type = "button";
  save.className = "save-edit";
  save.textContent = "Save";
  save.addEventListener("click", async () => {
    const segments = drafts
      .map((segment) => ({
        text: segment.text.trim(),
        ai: segment.ai && segment.text.trim() === segment.original,
      }))
      .filter((segment) => segment.text);
    if (segments.length === 0 && kept.length + added.length === 0) {
      setError(error, "Write something or keep a picture.");
      return;
    }
    save.disabled = true;
    try {
      const result = await request("/api/posts/" + post.id, {
        method: "PUT",
        body: JSON.stringify({
          segments,
          tags: parseTags(tags.value),
          retain: kept.map((image) => image.id),
          images: added.map(({ type, data }) => ({ type, data })),
        }),
      });
      added.forEach((image) => URL.revokeObjectURL(image.preview));
      const index = posts.findIndex((item) => item.id === post.id);
      posts[index] = result.post;
      renderFeed();
    } catch (err) {
      setError(error, err.message);
      save.disabled = false;
    }
  });
  actions.append(fileLabel, cancel, save);
  article.append(meta, editors, tags, previews, drop, error, actions);
  paint();
  editors.querySelector("textarea").focus();
}

async function deletePost(post, article) {
  const when = timeFormat.format(new Date(post.createdAt));
  const ok = window.confirm("Delete the entry from " + when + "? This cannot be undone.");
  if (!ok) return;
  article.querySelectorAll("button").forEach((button) => {
    button.disabled = true;
  });
  try {
    await request("/api/posts/" + post.id, { method: "DELETE" });
    posts = posts.filter((item) => item.id !== post.id);
    renderFeed();
  } catch (error) {
    window.alert(error.message);
    article.querySelectorAll("button").forEach((button) => {
      button.disabled = false;
    });
  }
}

function openLightbox(url, alt) {
  const overlay = document.createElement("div");
  overlay.className = "lightbox";
  overlay.tabIndex = -1;
  const img = document.createElement("img");
  img.src = url;
  img.alt = alt;
  img.addEventListener("load", () => enlargeIcon(img));
  overlay.append(img);
  function close() {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
  }
  function onKey(event) {
    if (event.key === "Escape") close();
  }
  overlay.addEventListener("click", close);
  document.addEventListener("keydown", onKey);
  document.body.append(overlay);
  overlay.focus();
}

let readingBooks = [];
let readingEdit = -1;

function readingMark() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "now-reading-mark");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const left = document.createElementNS("http://www.w3.org/2000/svg", "path");
  left.setAttribute("d", "M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z");
  const right = document.createElementNS("http://www.w3.org/2000/svg", "path");
  right.setAttribute("d", "M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z");
  svg.append(left, right);
  return svg;
}

function readingHeading(title) {
  const heading = document.createElement("div");
  heading.className = "now-reading-heading";
  heading.append(readingMark(), title);
  return heading;
}

function paintReading(books) {
  const list = document.querySelector("#now-reading-list");
  const add = document.querySelector("#now-reading-add");
  if (!list || !add) return;
  readingBooks = Array.isArray(books) ? books.slice() : [];
  list.replaceChildren();
  if (!readingBooks.length && readingEdit < 0) {
    const empty = document.createElement("li");
    empty.className = "now-reading-item";
    const title = document.createElement("p");
    title.className = "now-reading-title is-empty";
    title.textContent = "Nothing set";
    empty.append(title);
    list.append(empty);
  }
  readingBooks.forEach((book, index) => {
    const item = document.createElement("li");
    item.className = "now-reading-item";
    if (readingEdit === index) {
      item.append(readingForm(book, index));
    } else {
      const found = readingForBook(book);
      const bookBlock = document.createElement("div");
      bookBlock.className = "now-reading-book";
      if (found) {
        const link = document.createElement("button");
        link.type = "button";
        link.className = "now-reading-title now-reading-link";
        link.textContent = book;
        link.addEventListener("click", () => showPost(found.post.id));
        bookBlock.append(readingHeading(link));
        if (found.quote) {
          const quote = document.createElement("p");
          quote.className = "now-reading-quote";
          quote.textContent = found.quote;
          bookBlock.append(quote);
        }
      } else {
        const title = document.createElement("p");
        title.className = "now-reading-title";
        title.textContent = book;
        bookBlock.append(readingHeading(title));
      }
      const change = document.createElement("button");
      change.type = "button";
      change.className = "text-btn";
      change.textContent = "Change";
      change.addEventListener("click", () => {
        readingEdit = index;
        paintReading(readingBooks);
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "text-btn";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => saveReading(readingBooks.filter((_, itemIndex) => itemIndex !== index)));
      const actions = document.createElement("div");
      actions.className = "now-reading-actions";
      actions.append(change, remove);
      item.append(bookBlock, actions);
    }
    list.append(item);
  });
  if (readingEdit === readingBooks.length) {
    const item = document.createElement("li");
    item.className = "now-reading-item";
    item.append(readingForm("", readingBooks.length));
    list.append(item);
  }
  add.hidden = readingEdit >= 0;
}

function readingForm(value, index) {
  const form = document.createElement("form");
  form.className = "now-reading-form";
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 200;
  input.placeholder = "Book title";
  input.value = value;
  input.setAttribute("aria-label", "Book title");
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "text-btn";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => {
    readingEdit = -1;
    paintReading(readingBooks);
  });
  form.append(input, save, cancel);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const next = readingBooks.slice();
    const title = input.value.trim();
    if (index === readingBooks.length) {
      if (title) next.push(title);
    } else if (title) {
      next[index] = title;
    } else {
      next.splice(index, 1);
    }
    saveReading(next);
  });
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
  return form;
}

async function saveReading(books) {
  const error = document.querySelector("#now-reading-error");
  setError(error, "");
  try {
    const saved = await request("/api/reading", {
      method: "PUT",
      body: JSON.stringify({ books }),
    });
    readingEdit = -1;
    paintReading(saved.books || []);
  } catch (err) {
    setError(error, err.message);
  }
}

function bookKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[“”„‟"']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function postHeading(post) {
  const segments = postSegments(post);
  return segments.length ? segments[0].text : "";
}

function quotedTitles(text) {
  const titles = [];
  const pattern = /[“"]([^”"]+)[”"]/g;
  let match = pattern.exec(text);
  while (match) {
    titles.push(bookKey(match[1]));
    match = pattern.exec(text);
  }
  return titles;
}

function isBookQuote(text) {
  return /[“"]/.test(text) && /\s[—–-]\s/.test(text);
}

function readingForBook(book) {
  const needle = bookKey(book);
  if (needle.length < 3) return null;
  const matches = posts.filter((post) => {
    const heading = bookKey(postHeading(post));
    return heading === needle || heading.includes(needle);
  });
  matches.sort((left, right) => {
    const leftReading = (left.tags || []).some((tag) => tagKey(tag) === "reading") ? 0 : 1;
    const rightReading = (right.tags || []).some((tag) => tagKey(tag) === "reading") ? 0 : 1;
    if (leftReading !== rightReading) return leftReading - rightReading;
    return left.createdAt < right.createdAt ? 1 : -1;
  });
  const post = matches[0];
  if (!post) return null;
  const quotes = postSegments(post).slice(1).map((segment) => segment.text.trim()).filter(isBookQuote);
  const titles = quotedTitles(postHeading(post));
  const titleIndex = titles.indexOf(needle);
  const quote = titleIndex >= 0 && quotes[titleIndex] ? quotes[titleIndex] : quotes[0] || "";
  return { post, quote };
}

function showPost(id) {
  const selector = 'article.post[data-id="' + id + '"]';
  if (!document.querySelector(selector)) {
    activeTag = "";
    query = "";
    if (searchInput) {
      searchInput.value = "";
      syncSearchChrome();
    }
    renderFeed();
  }
  const article = document.querySelector(selector);
  if (!article) return;
  const place = () => {
    if (!article.isConnected) return;
    window.scrollTo({
      top: Math.max(0, docTop(article) - readingOffset()),
      behavior: "auto",
    });
    article.tabIndex = -1;
    article.focus({ preventScroll: true });
  };
  place();
  const observer = new ResizeObserver(() => place());
  observer.observe(feed);
  window.setTimeout(() => {
    observer.disconnect();
    place();
    if (!article.isConnected) return;
    article.classList.add("is-target");
    window.setTimeout(() => article.classList.remove("is-target"), 1800);
  }, 800);
}

function setupReading() {
  const add = document.querySelector("#now-reading-add");
  if (!add) return;
  add.addEventListener("click", () => {
    readingEdit = readingBooks.length;
    paintReading(readingBooks);
  });
}

async function load() {
  setupReading();
  try {
    const [payload, reading] = await Promise.all([
      request("/api/posts"),
      request("/api/reading"),
    ]);
    posts = payload.posts;
    paintReading((reading && reading.books) || []);
    renderFeed();
  } catch (error) {
    const note = document.createElement("p");
    note.className = "form-error";
    note.textContent = error.message;
    feed.append(note);
  }
}

function monthKey(date) {
  return date.getFullYear() * 12 + date.getMonth();
}

function countPhrase(count, singular, plural) {
  return count + " " + (count === 1 ? singular : plural);
}

function issueIndex(date) {
  const keys = [...new Set(posts.map((post) => monthKey(new Date(post.createdAt))))].sort((a, b) => a - b);
  return keys.indexOf(monthKey(date)) + 1;
}

function issueId(date) {
  return "issue-" + date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}

function renderIssue(when, visible) {
  const key = monthKey(when);
  const inMonth = visible.filter((post) => monthKey(new Date(post.createdAt)) === key);
  const days = new Set(inMonth.map((post) => dayKey(post.createdAt)));
  const header = document.createElement("header");
  header.className = "issue";
  header.id = issueId(when);
  const kicker = document.createElement("p");
  kicker.className = "issue-kicker";
  kicker.textContent = "Issue " + issueIndex(when);
  const title = document.createElement("h2");
  title.className = "issue-title";
  title.textContent = monthTitle.format(when);
  const meta = document.createElement("p");
  meta.className = "issue-meta";
  meta.textContent = when.getFullYear() + " · " + countPhrase(inMonth.length, "entry", "entries") + " · " + countPhrase(days.size, "day", "days");
  header.append(kicker, title, meta);
  return header;
}

function heatYear() {
  if (!posts.length) return new Date().getFullYear();
  return new Date(posts[0].createdAt).getFullYear();
}

function heatLevel(count) {
  if (!count) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count === 3) return 3;
  return 4;
}

function heatWeeks(year) {
  const first = new Date(year, 0, 1);
  const cursor = new Date(year, 0, 1 - first.getDay());
  const last = new Date(year, 11, 31);
  const weeks = [];
  while (cursor <= last) {
    const week = [];
    for (let day = 0; day < 7; day += 1) {
      week.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

function renderHeatmap() {
  if (!yearMap) return;
  if (!posts.length) {
    yearMap.hidden = true;
    yearMap.replaceChildren();
    return;
  }
  const year = heatYear();
  const counts = new Map();
  posts.forEach((post) => {
    const when = new Date(post.createdAt);
    if (when.getFullYear() !== year) return;
    const id = dayId(when);
    counts.set(id, (counts.get(id) || 0) + 1);
  });
  const weeks = heatWeeks(year);
  yearMap.hidden = false;
  yearMap.setAttribute("aria-label", year + " heatmap");
  yearMap.replaceChildren();

  const head = document.createElement("div");
  head.className = "year-map-head";
  const title = document.createElement("p");
  title.className = "year-map-title";
  title.textContent = String(year);
  const count = document.createElement("p");
  count.className = "year-map-count";
  const activeDays = [...counts.values()].filter(Boolean).length;
  count.textContent = countPhrase([...counts.values()].reduce((sum, value) => sum + value, 0), "entry", "entries") + " · " + countPhrase(activeDays, "day", "days");
  head.append(title, count);

  const scroll = document.createElement("div");
  scroll.className = "year-map-scroll";
  const months = document.createElement("div");
  months.className = "year-map-months";
  const grid = document.createElement("div");
  grid.className = "year-map-grid";
  const columns = "repeat(" + weeks.length + ", minmax(8px, 1fr))";
  months.style.gridTemplateColumns = columns;
  grid.style.gridTemplateColumns = columns;
  months.style.setProperty("--weeks", weeks.length);
  grid.style.setProperty("--weeks", weeks.length);

  const seenMonths = new Set();
  weeks.forEach((week, index) => {
    week.forEach((day) => {
      const inYear = day.getFullYear() === year;
      const id = dayId(day);
      const postsOnDay = inYear ? counts.get(id) || 0 : 0;
      if (inYear && day.getDate() === 1 && !seenMonths.has(day.getMonth())) {
        seenMonths.add(day.getMonth());
        const label = document.createElement("span");
        label.textContent = monthShort.format(day);
        label.style.gridColumn = String(index + 1);
        months.append(label);
      }
      const cell = document.createElement(postsOnDay ? "button" : "span");
      cell.className = inYear ? "heat" : "heat heat-pad";
      if (inYear) {
        cell.dataset.level = String(heatLevel(postsOnDay));
        cell.title = dayFormat.format(day) + (postsOnDay ? " · " + countPhrase(postsOnDay, "entry", "entries") : "");
      }
      if (postsOnDay) {
        cell.type = "button";
        cell.setAttribute("aria-label", cell.title);
        cell.addEventListener("click", () => showDay(day));
      } else if (!inYear) {
        cell.setAttribute("aria-hidden", "true");
      }
      grid.append(cell);
    });
  });
  scroll.append(months, grid);

  const legend = document.createElement("div");
  legend.className = "year-map-legend";
  legend.setAttribute("aria-hidden", "true");
  const less = document.createElement("span");
  less.textContent = "Less";
  const more = document.createElement("span");
  more.textContent = "More";
  legend.append(less);
  for (let level = 0; level <= 4; level += 1) {
    const swatch = document.createElement("span");
    swatch.className = "heat";
    swatch.dataset.level = String(level);
    legend.append(swatch);
  }
  legend.append(more);
  yearMap.append(head, scroll, legend);
  requestAnimationFrame(() => {
    scroll.scrollLeft = scroll.scrollWidth;
  });
}

function showDay(date) {
  const id = "day-" + dayId(date);
  if (!document.getElementById(id)) {
    activeTag = "";
    query = "";
    if (searchInput) {
      searchInput.value = "";
      syncSearchChrome();
    }
    renderFeed();
  }
  const section = document.getElementById(id);
  if (!section) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({
    top: Math.max(0, docTop(section) - readingOffset()),
    behavior: reduce ? "auto" : "smooth",
  });
}

function showIssue(date) {
  const id = issueId(date);
  if (!document.getElementById(id)) {
    activeTag = "";
    query = "";
    if (searchInput) {
      searchInput.value = "";
      syncSearchChrome();
    }
    renderFeed();
  }
  const header = document.getElementById(id);
  if (!header) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({
    top: Math.max(0, docTop(header) - 24),
    behavior: reduce ? "auto" : "smooth",
  });
}

function commandsOpen() {
  return commandDialog && !commandDialog.hidden;
}

function commandKeyLabel() {
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const fine = window.matchMedia("(pointer: fine)").matches;
  if (coarse && !fine) return "Find";
  const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(platform) ? "⌘K" : "Ctrl K";
}

function compactTimeline() {
  return window.matchMedia("(max-width: 640px)").matches;
}

function readingOffset() {
  if (compactTimeline() && timeline && !timeline.hidden) {
    return timeline.getBoundingClientRect().height + 12;
  }
  return READING;
}

function buildCommands() {
  const root = document.documentElement;
  const dark = root.dataset.theme === "dark";
  const blue = root.dataset.palette === "blue";
  const commands = [
    { group: "Actions", title: "New entry", detail: "", run: () => draftText.focus() },
    { group: "Actions", title: "Search entries", detail: "/", run: () => { searchInput.focus(); searchInput.select(); } },
    {
      group: "Actions",
      title: dark ? "Switch to light mode" : "Switch to dark mode",
      detail: "",
      run: () => document.querySelector(".theme-toggle").click(),
    },
    {
      group: "Actions",
      title: blue ? "Switch to green background" : "Switch to blue background",
      detail: "",
      run: () => document.querySelector(".palette-toggle").click(),
    },
  ];
  if (query || activeTag) {
    commands.push({
      group: "Actions",
      title: "Show every entry",
      detail: "",
      run: () => {
        activeTag = "";
        query = "";
        searchInput.value = "";
        syncSearchChrome();
        renderFeed();
      },
    });
  }
  collectTags().forEach((tag) => {
    commands.push({
      group: "Tags",
      title: tag,
      detail: "Tag",
      run: () => {
        activeTag = tagKey(tag);
        renderFeed();
        window.scrollTo({ top: Math.max(0, docTop(feed) - 24) });
      },
    });
  });
  const months = [];
  const dayCounts = new Map();
  posts.forEach((post) => {
    const when = new Date(post.createdAt);
    const month = monthKey(when);
    if (!months.some((item) => item.key === month)) months.push({ key: month, date: when });
    const id = dayId(when);
    if (!dayCounts.has(id)) dayCounts.set(id, { date: when, count: 0 });
    dayCounts.get(id).count += 1;
  });
  months
    .sort((a, b) => b.key - a.key)
    .forEach((item) => {
      commands.push({
        group: "Issues",
        title: monthTitle.format(item.date) + " " + item.date.getFullYear(),
        detail: "Issue " + issueIndex(item.date),
        run: () => showIssue(item.date),
      });
    });
  dayCounts.forEach((item) => {
    commands.push({
      group: "Days",
      title: dayFormat.format(item.date),
      detail: countPhrase(item.count, "entry", "entries"),
      run: () => showDay(item.date),
    });
  });
  return commands;
}

function setupCommands() {
  if (!commandDialog || !commandInput || !commandList) return;
  if (commandOpenButton) commandOpenButton.textContent = commandKeyLabel();
  let matches = [];
  let selected = 0;

  function paint() {
    const terms = commandInput.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    matches = buildCommands().filter((command) => {
      const haystack = (command.group + " " + command.title + " " + command.detail).toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
    if (selected >= matches.length) selected = 0;
    commandList.replaceChildren();
    commandInput.setAttribute("aria-activedescendant", "");
    if (!matches.length) {
      const empty = document.createElement("li");
      empty.className = "commands-empty";
      empty.textContent = "No matching commands.";
      commandList.append(empty);
      return;
    }
    let group = "";
    matches.forEach((command, index) => {
      if (command.group !== group) {
        group = command.group;
        const label = document.createElement("li");
        label.className = "commands-group";
        label.textContent = group;
        commandList.append(label);
      }
      const item = document.createElement("li");
      item.setAttribute("role", "presentation");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "commands-item" + (index === selected ? " is-selected" : "");
      button.id = "command-" + index;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", index === selected ? "true" : "false");
      button.tabIndex = -1;
      const name = document.createElement("span");
      if (command.group === "Tags") {
        name.className = "commands-tag";
        name.append(tagMark(command.title));
        const title = document.createElement("span");
        title.textContent = command.title;
        name.append(title);
      } else {
        name.textContent = command.title;
      }
      button.append(name);
      if (command.detail) {
        const detail = document.createElement("span");
        detail.className = "commands-detail";
        detail.textContent = command.detail;
        button.append(detail);
      }
      button.addEventListener("mousemove", () => {
        if (selected === index) return;
        selected = index;
        commandList.querySelectorAll(".commands-item").forEach((item, itemIndex) => {
          const on = itemIndex === selected;
          item.classList.toggle("is-selected", on);
          item.setAttribute("aria-selected", on ? "true" : "false");
        });
        commandInput.setAttribute("aria-activedescendant", button.id);
      });
      button.addEventListener("click", () => run(command));
      item.append(button);
      commandList.append(item);
    });
    const current = commandList.querySelector(".is-selected");
    if (current) {
      commandInput.setAttribute("aria-activedescendant", current.id);
      current.scrollIntoView({ block: "nearest" });
    }
  }

  function run(command) {
    close();
    command.run();
  }

  function open() {
    commandDialog.hidden = false;
    document.documentElement.classList.add("commands-open");
    commandInput.value = "";
    selected = 0;
    paint();
    commandInput.focus();
  }

  function close() {
    commandDialog.hidden = true;
    document.documentElement.classList.remove("commands-open");
  }

  commandOpenButton.addEventListener("click", open);
  commandDialog.addEventListener("click", (event) => {
    if (event.target === commandDialog) close();
  });
  commandInput.addEventListener("input", () => {
    selected = 0;
    paint();
  });
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !event.altKey) {
      event.preventDefault();
      if (commandsOpen()) close();
      else open();
      return;
    }
    if (!commandsOpen()) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!matches.length) return;
      selected = event.key === "ArrowDown"
        ? (selected + 1) % matches.length
        : (selected - 1 + matches.length) % matches.length;
      paint();
      return;
    }
    if (event.key === "Enter" && matches[selected]) {
      event.preventDefault();
      run(matches[selected]);
    }
  });
}

function setupThemeToggle() {
  const toggle = document.querySelector(".theme-toggle");
  if (!toggle) return;
  const root = document.documentElement;
  const applyTheme = (theme) => {
    root.dataset.theme = theme;
    toggle.setAttribute("aria-pressed", String(theme === "dark"));
  };
  applyTheme(root.dataset.theme === "dark" ? "dark" : "light");
  toggle.addEventListener("click", () => {
    const nextTheme = root.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(nextTheme);
    try {
      localStorage.setItem("theme", nextTheme);
    } catch (error) {}
  });
}

function setupPaletteToggle() {
  const toggle = document.querySelector(".palette-toggle");
  if (!toggle) return;
  const root = document.documentElement;
  const applyPalette = (palette) => {
    root.dataset.palette = palette;
    const blue = palette === "blue";
    toggle.setAttribute("aria-pressed", String(blue));
    toggle.setAttribute("aria-label", blue ? "Green background" : "Blue background");
  };
  applyPalette(root.dataset.palette === "blue" ? "blue" : "green");
  toggle.addEventListener("click", () => {
    const nextPalette = root.dataset.palette === "blue" ? "green" : "blue";
    applyPalette(nextPalette);
    try {
      localStorage.setItem("palette", nextPalette);
    } catch (error) {}
  });
}

function dayId(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

const timelineDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const timelineDateYear = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const monthTitle = new Intl.DateTimeFormat(undefined, { month: "long" });
const monthShort = new Intl.DateTimeFormat(undefined, { month: "short" });

function shortDayLabel(date, { todayWord = false } = {}) {
  if (todayWord && sameDay(date, new Date())) return "Today";
  const format = date.getFullYear() === new Date().getFullYear() ? timelineDate : timelineDateYear;
  return format.format(date);
}

function docTop(node) {
  return node.getBoundingClientRect().top + window.scrollY;
}

function visibleDaySections() {
  return [...feed.querySelectorAll(".day")];
}

function renderTimeline() {
  const sections = visibleDaySections();
  timeline.hidden = sections.length === 0;
  timelineDays.replaceChildren();
  if (!sections.length) return;
  sections.forEach((section) => {
    const when = new Date(section.dataset.created);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "timeline-day";
    button.dataset.created = section.dataset.created;
    button.setAttribute("aria-label", "Jump to " + dayFormat.format(when));
    const label = document.createElement("span");
    label.className = "timeline-date";
    label.textContent = shortDayLabel(when);
    const dot = document.createElement("span");
    dot.className = "timeline-dot";
    dot.setAttribute("aria-hidden", "true");
    button.append(label, dot);
    button.addEventListener("click", () => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({
        top: Math.max(0, docTop(section) - readingOffset()),
        behavior: reduce ? "auto" : "smooth",
      });
    });
    timelineDays.append(button);
  });
  requestAnimationFrame(layoutTimeline);
}

function timelinePositions(sections) {
  const track = timeline.querySelector(".timeline-track");
  const trackTop = docTop(track);
  return sections.map((section) => {
    const heading = section.querySelector(".day-label") || section;
    const rect = heading.getBoundingClientRect();
    return rect.top + window.scrollY + rect.height / 2 - trackTop;
  });
}

function revealTimelineDay(button) {
  const left = button.offsetLeft - (timelineDays.clientWidth - button.offsetWidth) / 2;
  timelineDays.scrollTo({ left: Math.max(0, left) });
}

function layoutTimeline() {
  const sections = visibleDaySections();
  const buttons = [...timelineDays.querySelectorAll(".timeline-day")];
  const track = timeline.querySelector(".timeline-track");
  if (!sections.length || buttons.length !== sections.length || !track) return;
  if (compactTimeline()) {
    buttons.forEach((button) => {
      button.style.top = "";
    });
    updateTimelineNow();
    return;
  }
  if (track.clientHeight < 40) return;
  const spots = timelinePositions(sections);
  buttons.forEach((button, index) => {
    button.style.top = spots[index] + "px";
  });
  updateTimelineNow();
}

let timelineIndex = -1;

function updateTimelineNow() {
  const sections = visibleDaySections();
  const buttons = [...timelineDays.querySelectorAll(".timeline-day")];
  if (!sections.length || buttons.length !== sections.length) return;
  const spots = buttons.map((button) => parseFloat(button.style.top) || 0);
  const line = window.scrollY + readingOffset();
  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  const atEnd = maxScroll > 0 && window.scrollY >= maxScroll - 2;
  let index = 0;
  if (atEnd) {
    index = sections.length - 1;
  } else {
    sections.forEach((section, item) => {
      if (docTop(section) <= line + 8) index = item;
    });
  }
  const next = Math.min(index + 1, sections.length - 1);
  let y = spots[index];
  if (!compactTimeline() && !atEnd && next !== index) {
    const start = docTop(sections[index]);
    const end = docTop(sections[next]);
    const span = Math.max(end - start, 1);
    const progress = Math.min(1, Math.max(0, (line - start) / span));
    y = spots[index] + (spots[next] - spots[index]) * progress;
  }
  if (!compactTimeline()) timelineNow.style.top = y + "px";
  const when = new Date(sections[index].dataset.created);
  timelineNowLabel.textContent = shortDayLabel(when, { todayWord: true });
  buttons.forEach((button, item) => {
    const near = !compactTimeline() && Math.abs(spots[item] - y) < 18;
    const current = item === index;
    button.classList.toggle("is-current", current);
    button.classList.toggle("is-near", near);
    if (current) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  });
  if (compactTimeline() && buttons[index] && index !== timelineIndex) {
    revealTimelineDay(buttons[index]);
  }
  timelineIndex = index;
}

function syncSearchChrome() {
  const filled = searchInput.value.length > 0;
  const focused = document.activeElement === searchInput;
  searchClear.hidden = !filled;
  searchKey.hidden = filled || focused;
}

function setupSearch() {
  if (!searchForm || !searchInput) return;
  searchForm.addEventListener("submit", (event) => event.preventDefault());
  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    syncSearchChrome();
    renderFeed();
  });
  searchInput.addEventListener("focus", syncSearchChrome);
  searchInput.addEventListener("blur", syncSearchChrome);
  searchClear.addEventListener("click", () => {
    searchInput.value = "";
    query = "";
    syncSearchChrome();
    renderFeed();
    searchInput.focus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const target = event.target;
      const typing = target && (target.closest("input, textarea") || target.isContentEditable);
      if (typing || document.querySelector(".lightbox") || commandsOpen()) return;
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
    if (event.key === "Escape" && document.activeElement === searchInput) {
      if (searchInput.value) {
        searchInput.value = "";
        query = "";
        syncSearchChrome();
        renderFeed();
      } else {
        searchInput.blur();
      }
    }
  });
}

function setupTimeline() {
  if (!timeline) return;
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      updateTimelineNow();
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", () => requestAnimationFrame(layoutTimeline));
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => requestAnimationFrame(layoutTimeline));
  }
}

function setupBackToTop() {
  const button = document.querySelector("#back-to-top");
  if (!button) return;
  const sync = () => {
    button.hidden = window.scrollY < Math.max(480, window.innerHeight * 0.8);
  };
  button.addEventListener("click", () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  });
  window.addEventListener("scroll", sync, { passive: true });
  window.addEventListener("resize", sync);
  sync();
}

setupThemeToggle();
setupPaletteToggle();
setupSearch();
setupTimeline();
setupCommands();
setupBackToTop();
load();
