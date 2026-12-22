const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const store = require("./store");

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const PORT = Number(process.env.PORT) || 4317;
const HOST = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const MAX_BODY = 30 * 1024 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_TEXT = 20000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

const IMAGE_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Upload is too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function publicPost(post) {
  return {
    id: post.id,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    text: post.text,
    tags: post.tags || [],
    segments: post.segments || [],
    images: (post.images || []).map((image) => ({
      id: image.id,
      url: "/images/" + image.filename,
    })),
  };
}

function decodeImage(image) {
  const ext = IMAGE_EXT[image && image.type];
  if (!ext || typeof image.data !== "string") {
    throw Object.assign(new Error("Pictures must be JPEG, PNG, GIF, or WebP."), { status: 400 });
  }
  const cleaned = image.data.replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw Object.assign(new Error("A picture could not be read."), { status: 400 });
  }
  const buf = Buffer.from(cleaned, "base64");
  if (!buf.length || buf.length > MAX_IMAGE) {
    throw Object.assign(new Error("Each picture must be under 8 MB."), { status: 400 });
  }
  const id = crypto.randomBytes(8).toString("hex");
  return { id, filename: id + "." + ext, contentType: image.type, buf };
}

async function collectNewImages(list) {
  if (!list) return [];
  if (!Array.isArray(list)) {
    throw Object.assign(new Error("Pictures were not formatted correctly."), { status: 400 });
  }
  if (list.length > 12) {
    throw Object.assign(new Error("A post can include up to 12 pictures."), { status: 400 });
  }
  const saved = [];
  try {
    for (const image of list) {
      const decoded = decodeImage(image);
      await store.saveImageBuffer(decoded.id, decoded.filename, decoded.contentType, decoded.buf);
      saved.push({ id: decoded.id, filename: decoded.filename });
    }
  } catch (error) {
    await Promise.all(saved.map((image) => store.deleteImage(image)));
    throw error;
  }
  return saved;
}

function normalizeText(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").slice(0, MAX_TEXT);
}

function normalizeTags(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const tags = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const tag = item.trim().replace(/^#/, "").replace(/\s+/g, " ").slice(0, 40);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= 8) break;
  }
  return tags;
}

function normalizeContent(payload) {
  const tags = normalizeTags(payload.tags);
  const requestedAi = tags.some((tag) => tag.toLowerCase() === "ai_text");
  let segments = [];
  if (Array.isArray(payload.segments)) {
    segments = payload.segments
      .map((segment) => ({
        text: normalizeText(segment && segment.text).trim(),
        ai: Boolean(segment && segment.ai),
      }))
      .filter((segment) => segment.text);
  }
  if (segments.length === 0) {
    const text = normalizeText(payload.text).trim();
    if (text) {
      segments = text
        .split(/\n{2,}/)
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => ({ text: part, ai: requestedAi }));
    }
  } else if (requestedAi && segments.every((segment) => !segment.ai)) {
    segments = segments.map((segment) => ({ text: segment.text, ai: true }));
  }
  const hasAi = segments.some((segment) => segment.ai);
  const nextTags = tags.filter((tag) => tag.toLowerCase() !== "ai_text");
  if (hasAi) nextTags.push("ai_text");
  return {
    text: segments.map((segment) => segment.text).join("\n\n"),
    tags: nextTags,
    segments,
  };
}

async function lookupBook(query) {
  const endpoint = "https://openlibrary.org/search.json?limit=1&q=" + encodeURIComponent(query);
  const response = await fetch(endpoint, {
    headers: {
      Accept: "application/json",
      "User-Agent": "chronological-blog/1.0 (personal journal; local)",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw Object.assign(new Error("The book search did not respond."), { status: 502 });
  }
  const body = await response.json();
  const doc = body.docs && body.docs[0];
  if (!doc || !doc.title) return null;
  return {
    title: doc.title,
    author: (doc.author_name && doc.author_name[0]) || "",
    year: doc.first_publish_year || null,
    coverId: doc.cover_i || null,
  };
}

async function fetchCover(id) {
  const response = await fetch("https://covers.openlibrary.org/b/id/" + id + "-L.jpg", {
    headers: { "User-Agent": "chronological-blog/1.0 (personal journal; local)" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const type = response.headers.get("content-type") || "";
  if (!type.startsWith("image/")) return null;
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.length < 1000 || buf.length > MAX_IMAGE) return null;
  return { type: type.split(";")[0], buf };
}

async function handler(req, res) {
  try {
    await store.ready();
    const url = new URL(req.url, "http://localhost");
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === "/api/reading" && req.method === "GET") {
      return sendJson(res, 200, await store.getReading());
    }

    if (pathname === "/api/reading" && req.method === "PUT") {
      const payload = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const books = Array.isArray(payload.books) ? payload.books : payload.current;
      return sendJson(res, 200, await store.setReading(books));
    }

    if (pathname === "/api/posts" && req.method === "GET") {
      const posts = (await store.listPosts())
        .slice()
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        .map(publicPost);
      return sendJson(res, 200, { posts, storage: store.storageMode() });
    }

    if (pathname === "/api/posts" && req.method === "POST") {
      const payload = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const content = normalizeContent(payload);
      const images = await collectNewImages(payload.images);
      if (!content.text && images.length === 0) {
        await Promise.all(images.map((image) => store.deleteImage(image)));
        return sendJson(res, 400, { error: "Write something or add a picture." });
      }
      const now = new Date().toISOString();
      const post = {
        id: crypto.randomBytes(8).toString("hex"),
        createdAt: now,
        updatedAt: now,
        text: content.text,
        tags: content.tags,
        segments: content.segments,
        images,
      };
      await store.insertPost(post);
      return sendJson(res, 201, { post: publicPost(post) });
    }

    if (pathname === "/api/books" && req.method === "GET") {
      const query = (url.searchParams.get("q") || "").trim().slice(0, 200);
      if (!query) return sendJson(res, 400, { error: "Write a title to look up." });
      const book = await lookupBook(query);
      if (!book) return sendJson(res, 404, { error: "No book matched that title." });
      return sendJson(res, 200, { book });
    }

    const coverMatch = pathname.match(/^\/api\/books\/cover\/(\d+)$/);
    if (coverMatch && req.method === "GET") {
      const cover = await fetchCover(coverMatch[1]);
      if (!cover) return sendJson(res, 404, { error: "That book has no cover." });
      res.writeHead(200, {
        "Content-Type": cover.type,
        "Content-Length": cover.buf.length,
        "Cache-Control": "public, max-age=86400",
      });
      return res.end(cover.buf);
    }

    const postMatch = pathname.match(/^\/api\/posts\/([a-f0-9]{16})$/);
    if (postMatch && req.method === "PUT") {
      const payload = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const posts = await store.listPosts();
      const current = posts.find((post) => post.id === postMatch[1]);
      if (!current) return sendJson(res, 404, { error: "That entry is gone." });
      const content = normalizeContent(payload);
      const retain = new Set(Array.isArray(payload.retain) ? payload.retain : []);
      const kept = (current.images || []).filter((image) => retain.has(image.id));
      const removed = (current.images || []).filter((image) => !retain.has(image.id));
      let added = [];
      try {
        added = await collectNewImages(payload.images);
        if (!content.text && kept.length + added.length === 0) {
          throw Object.assign(new Error("Write something or keep a picture."), { status: 400 });
        }
      } catch (error) {
        await Promise.all(added.map((image) => store.deleteImage(image)));
        throw error;
      }
      await Promise.all(removed.map((image) => store.deleteImage(image)));
      const next = {
        ...current,
        text: content.text,
        tags: content.tags,
        segments: content.segments,
        images: kept.concat(added),
        updatedAt: new Date().toISOString(),
      };
      await store.replacePost(current.id, next);
      return sendJson(res, 200, { post: publicPost(next) });
    }

    if (postMatch && req.method === "DELETE") {
      const removed = await store.removePost(postMatch[1]);
      if (!removed) return sendJson(res, 404, { error: "That entry is gone." });
      await Promise.all((removed.images || []).map((image) => store.deleteImage(image)));
      return sendJson(res, 200, { ok: true });
    }

    const imageMatch = pathname.match(/^\/(?:api\/)?images\/([a-f0-9]{16}\.(?:jpg|png|gif|webp))$/);
    if (imageMatch && req.method === "GET") {
      const image = await store.readImage(imageMatch[1]);
      if (!image) {
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(200, {
        "Content-Type": image.contentType,
        "Content-Length": image.data.length,
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      return res.end(image.data);
    }

    if (req.method === "GET") {
      const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const file = path.normalize(path.join(PUBLIC, rel));
      if (!file.startsWith(PUBLIC + path.sep) && file !== PUBLIC) {
        res.writeHead(403);
        return res.end();
      }
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Not found");
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
      return fs.createReadStream(file).pipe(res);
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    const status = error.status || (error instanceof SyntaxError ? 400 : 500);
    if (res.headersSent) return;
    sendJson(res, status, {
      error: status === 400 || status === 502 ? error.message || "Could not read that request." : error.message || "Something went wrong.",
    });
  }
}

const server = http.createServer(handler);

if (require.main === module) {
  store.ready().then(() => {
    server.listen(PORT, HOST, () => {
      console.log("Journal running at http://" + HOST + ":" + PORT);
    });
  }).catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

module.exports = { handler, ready: store.ready, server };
