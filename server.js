const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const DATA = path.join(ROOT, "data");
const IMAGES = path.join(DATA, "images");
const POSTS_FILE = path.join(DATA, "posts.json");
const PORT = Number(process.env.PORT) || 4317;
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

fs.mkdirSync(IMAGES, { recursive: true });
if (!fs.existsSync(POSTS_FILE)) fs.writeFileSync(POSTS_FILE, "[]\n");

function readPosts() {
  try {
    const posts = JSON.parse(fs.readFileSync(POSTS_FILE, "utf8"));
    return Array.isArray(posts) ? posts : [];
  } catch {
    return [];
  }
}

function writePosts(posts) {
  const tmp = POSTS_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(posts, null, 2) + "\n");
  fs.renameSync(tmp, POSTS_FILE);
}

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

function saveImage(image) {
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
  const filename = id + "." + ext;
  fs.writeFileSync(path.join(IMAGES, filename), buf);
  return { id, filename };
}

function deleteImageFile(image) {
  if (!image || !image.filename) return;
  const file = path.join(IMAGES, path.basename(image.filename));
  fs.rmSync(file, { force: true });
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

function collectNewImages(list) {
  if (!list) return [];
  if (!Array.isArray(list)) {
    throw Object.assign(new Error("Pictures were not formatted correctly."), { status: 400 });
  }
  if (list.length > 12) {
    throw Object.assign(new Error("A post can include up to 12 pictures."), { status: 400 });
  }
  const saved = [];
  try {
    for (const image of list) saved.push(saveImage(image));
  } catch (error) {
    saved.forEach(deleteImageFile);
    throw error;
  }
  return saved;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === "/api/posts" && req.method === "GET") {
      const posts = readPosts()
        .slice()
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        .map(publicPost);
      return sendJson(res, 200, { posts });
    }

    if (pathname === "/api/posts" && req.method === "POST") {
      const payload = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const content = normalizeContent(payload);
      const images = collectNewImages(payload.images);
      if (!content.text && images.length === 0) {
        images.forEach(deleteImageFile);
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
      const posts = readPosts();
      posts.push(post);
      writePosts(posts);
      return sendJson(res, 201, { post: publicPost(post) });
    }

    const postMatch = pathname.match(/^\/api\/posts\/([a-f0-9]{16})$/);
    if (postMatch && req.method === "PUT") {
      const payload = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const posts = readPosts();
      const index = posts.findIndex((post) => post.id === postMatch[1]);
      if (index === -1) return sendJson(res, 404, { error: "That entry is gone." });
      const current = posts[index];
      const content = normalizeContent(payload);
      const retain = new Set(Array.isArray(payload.retain) ? payload.retain : []);
      const kept = (current.images || []).filter((image) => retain.has(image.id));
      const removed = (current.images || []).filter((image) => !retain.has(image.id));
      let added = [];
      try {
        added = collectNewImages(payload.images);
        if (!content.text && kept.length + added.length === 0) {
          throw Object.assign(new Error("Write something or keep a picture."), { status: 400 });
        }
      } catch (error) {
        added.forEach(deleteImageFile);
        throw error;
      }
      removed.forEach(deleteImageFile);
      current.text = content.text;
      current.tags = content.tags;
      current.segments = content.segments;
      current.images = kept.concat(added);
      current.updatedAt = new Date().toISOString();
      posts[index] = current;
      writePosts(posts);
      return sendJson(res, 200, { post: publicPost(current) });
    }

    if (postMatch && req.method === "DELETE") {
      const posts = readPosts();
      const index = posts.findIndex((post) => post.id === postMatch[1]);
      if (index === -1) return sendJson(res, 404, { error: "That entry is gone." });
      const [removed] = posts.splice(index, 1);
      (removed.images || []).forEach(deleteImageFile);
      writePosts(posts);
      return sendJson(res, 200, { ok: true });
    }

    const imageMatch = pathname.match(/^\/images\/([a-f0-9]{16}\.(?:jpg|png|gif|webp))$/);
    if (imageMatch && req.method === "GET") {
      const file = path.join(IMAGES, imageMatch[1]);
      if (!fs.existsSync(file)) {
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(file)],
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      return fs.createReadStream(file).pipe(res);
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
    if (error && error.type === "entity.parse.failed") {
      return sendJson(res, 400, { error: "Could not read that request." });
    }
    const status = error.status || (error instanceof SyntaxError ? 400 : 500);
    sendJson(res, status, {
      error: status === 400 ? error.message || "Could not read that request." : error.message || "Something went wrong.",
    });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("Journal running at http://127.0.0.1:" + PORT);
});
