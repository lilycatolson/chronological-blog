const draftText = document.querySelector("#draft-text");
const draftTags = document.querySelector("#draft-tags");
const draftFiles = document.querySelector("#draft-files");
const draftPreviews = document.querySelector("#draft-previews");
const composerError = document.querySelector("#composer-error");
const publishButton = document.querySelector("#publish");
const feed = document.querySelector("#feed");
const clock = document.querySelector("#composer-clock");
const tagTabs = document.querySelector("#tag-tabs");

let draftImages = [];
let posts = [];
let activeTag = "";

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

async function readFile(file) {
  if (!file.type.startsWith("image/")) {
    throw new Error("Only picture files can be added.");
  }
  const bitmap =
    typeof createImageBitmap === "function"
      ? await createImageBitmap(file).catch(() => null)
      : null;
  if (!bitmap) {
    const data = await blobToBase64(file);
    return { type: file.type, data, preview: URL.createObjectURL(file) };
  }
  const max = 1600;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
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

draftFiles.addEventListener("change", async () => {
  setError(composerError, "");
  const files = [...draftFiles.files];
  draftFiles.value = "";
  try {
    for (const file of files) {
      if (draftImages.length >= 12) throw new Error("A post can include up to 12 pictures.");
      draftImages.push(await readFile(file));
    }
    renderDrafts();
  } catch (error) {
    setError(composerError, error.message);
  }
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

function postMatches(post) {
  if (!activeTag) return true;
  return entryTags(post).some((tag) => tagKey(tag) === activeTag);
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
    button.textContent = tab.label;
    button.addEventListener("click", () => {
      activeTag = tab.key;
      renderFeed();
    });
    tagTabs.append(button);
  });
}

function renderFeed() {
  renderTabs();
  feed.replaceChildren();
  const visible = posts.filter(postMatches);
  if (visible.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = posts.length === 0
      ? "Nothing here yet. Your first entry will show up at the top."
      : "No entries with this tag.";
    feed.append(empty);
    return;
  }

  let currentDay = "";
  let dayList = null;
  visible.forEach((post) => {
    const key = dayKey(post.createdAt);
    if (key !== currentDay) {
      currentDay = key;
      const section = document.createElement("section");
      section.className = "day";
      const heading = document.createElement("h2");
      heading.className = "day-label";
      heading.textContent = dayFormat.format(new Date(post.createdAt));
      dayList = document.createElement("div");
      section.append(heading, dayList);
      feed.append(section);
    }
    dayList.append(renderPost(post));
  });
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
  const noteSegments = rest.filter((segment) => /^\s*[-*]/.test(segment.text));
  const captionSegments = rest.filter((segment) => !/^\s*[-*]/.test(segment.text));
  const body = renderBodyFrom(titleSegments);
  const captions = renderBodyFrom(captionSegments, "post-caption");
  const notes = renderBodyFrom(noteSegments, "post-notes");
  const caption = titleSegments.map((segment) => segment.text).join(" ").trim();

  const gallery = document.createElement("div");
  gallery.className = "gallery";
  if (!post.images.length) gallery.hidden = true;
  post.images.forEach((image, index) => {
    const figure = document.createElement("figure");
    const img = document.createElement("img");
    img.src = image.url;
    img.alt = caption || post.text || "Picture " + (index + 1) + " in this entry";
    img.addEventListener("load", () => enlargeIcon(img));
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
  if (captions) article.append(captions);
  if (notes) article.append(notes);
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

function bulletLines(text) {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  if (!lines.length || !lines.every((line) => /^[-*]/.test(line))) return null;
  return lines.map((line) => ({
    text: line.replace(/^[-*]+\s*/, ""),
    nested: /^--/.test(line),
  }));
}

function renderSegment(text, ai, asNotes) {
  const bullets = asNotes ? bulletLines(text) : null;
  const row = document.createElement("div");
  row.className = "segment";
  if (bullets) {
    const list = document.createElement("ul");
    list.className = "arrow-notes";
    bullets.forEach((item) => {
      const entry = document.createElement("li");
      if (item.nested) entry.className = "nested";
      entry.textContent = item.text;
      list.append(entry);
    });
    row.append(list);
  } else {
    const paragraph = document.createElement("p");
    appendLinkedText(paragraph, text);
    row.append(paragraph);
  }
  if (ai) row.append(aiTag());
  return row;
}

function appendLinkedText(node, text) {
  const pattern = /(https?:\/\/[^\s]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})/gi;
  let last = 0;
  let match = pattern.exec(text);
  while (match) {
    if (match.index > last) node.append(text.slice(last, match.index));
    const raw = match[0];
    const link = document.createElement("a");
    link.href = /^https?:\/\//i.test(raw) ? raw : "https://" + raw;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = raw;
    node.append(link);
    last = match.index + raw.length;
    match = pattern.exec(text);
  }
  if (last < text.length) node.append(text.slice(last));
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
  tag.textContent = "ai_text";
  return tag;
}

function renderTags(tags) {
  const visible = (tags || []).filter((tag) => tag.toLowerCase() !== "ai_text");
  if (visible.length === 0) return null;
  const list = document.createElement("ul");
  list.className = "tags";
  visible.forEach((tag) => {
    const item = document.createElement("li");
    item.textContent = tag;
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
  input.accept = "image/*";
  input.multiple = true;
  input.addEventListener("change", async () => {
    setError(error, "");
    const files = [...input.files];
    input.value = "";
    try {
      for (const file of files) {
        if (kept.length + added.length >= 12) throw new Error("A post can include up to 12 pictures.");
        added.push(await readFile(file));
      }
      paint();
    } catch (err) {
      setError(error, err.message);
    }
  });
  fileLabel.append(input);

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
  article.append(meta, editors, tags, previews, error, actions);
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

async function load() {
  try {
    const payload = await request("/api/posts");
    posts = payload.posts;
    renderFeed();
  } catch (error) {
    const note = document.createElement("p");
    note.className = "form-error";
    note.textContent = error.message;
    feed.append(note);
  }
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

setupThemeToggle();
setupPaletteToggle();
load();
