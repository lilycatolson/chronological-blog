const fs = require("fs");
const path = require("path");
const { MongoClient, Binary } = require("mongodb");

const ROOT = __dirname;
const DATA = path.join(ROOT, "data");
const IMAGES = path.join(DATA, "images");
const POSTS_FILE = path.join(DATA, "posts.json");
const SETTINGS_FILE = path.join(DATA, "settings.json");

const MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

let mode = "file";
let postsCollection = null;
let imagesCollection = null;
let settingsCollection = null;

function ensureFiles() {
  try {
    fs.mkdirSync(IMAGES, { recursive: true });
    if (!fs.existsSync(POSTS_FILE)) fs.writeFileSync(POSTS_FILE, "[]\n");
  } catch (error) {
    // A hosted filesystem can be read-only. MongoDB is the store there.
  }
}

function readFilePosts() {
  try {
    const posts = JSON.parse(fs.readFileSync(POSTS_FILE, "utf8"));
    return Array.isArray(posts) ? posts : [];
  } catch {
    return [];
  }
}

function writeFilePosts(posts) {
  ensureFiles();
  const tmp = POSTS_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(posts, null, 2) + "\n");
  fs.renameSync(tmp, POSTS_FILE);
}

function cleanReading(value) {
  return typeof value === "string" ? value.trim().slice(0, 200) : "";
}

function cleanBooks(value) {
  const list = Array.isArray(value) ? value : [];
  const books = [];
  list.forEach((item) => {
    const title = cleanReading(item);
    if (title && !books.includes(title)) books.push(title);
  });
  return books.slice(0, 12);
}

function booksFromSettings(data) {
  if (Array.isArray(data && data.books)) return cleanBooks(data.books);
  const current = cleanReading(data && data.current);
  if (current === "Sidewalk Nation and Clearing the Air") {
    return ["Sidewalk Nation", "Clearing the Air"];
  }
  return current ? [current] : [];
}

function readFileBooks() {
  try {
    return booksFromSettings(JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")));
  } catch {
    return [];
  }
}

function writeFileBooks(books) {
  ensureFiles();
  const tmp = SETTINGS_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ books }, null, 2) + "\n");
  fs.renameSync(tmp, SETTINGS_FILE);
}

function toBuffer(data) {
  if (!data) return Buffer.alloc(0);
  if (Buffer.isBuffer(data)) return data;
  if (typeof data.value === "function") return Buffer.from(data.value());
  if (data.buffer) return Buffer.from(data.buffer);
  return Buffer.from(data);
}

async function importFileIfEmpty() {
  const count = await postsCollection.countDocuments();
  if (count > 0) return;
  const posts = readFilePosts();
  if (!posts.length) return;
  await postsCollection.insertMany(posts.map((post) => ({ ...post })));
  for (const post of posts) {
    for (const image of post.images || []) {
      if (!image || !image.filename) continue;
      const existing = await imagesCollection.findOne({ filename: image.filename });
      if (existing) continue;
      const file = path.join(IMAGES, path.basename(image.filename));
      if (!fs.existsSync(file)) continue;
      const ext = path.extname(file).toLowerCase();
      await imagesCollection.insertOne({
        id: image.id,
        filename: image.filename,
        contentType: MIME[ext] || "application/octet-stream",
        data: new Binary(fs.readFileSync(file)),
      });
    }
  }
}

async function connect() {
  ensureFiles();
  const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
  const explicit = Boolean(process.env.MONGODB_URI);
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: explicit ? 8000 : 700,
  });
  try {
    await client.connect();
    const db = client.db(process.env.MONGODB_DB || "journal");
    await db.command({ ping: 1 });
    postsCollection = db.collection("posts");
    imagesCollection = db.collection("images");
    settingsCollection = db.collection("settings");
    await imagesCollection.createIndex({ filename: 1 }, { unique: true });
    mode = "mongodb";
    await importFileIfEmpty();
    console.log("Storing entries in MongoDB.");
  } catch (error) {
    mode = "file";
    postsCollection = null;
    imagesCollection = null;
    settingsCollection = null;
    await client.close().catch(() => {});
    if (explicit) throw error;
    console.log("MongoDB is not running. Storing entries in data/posts.json.");
  }
}

let connecting = null;

function ready() {
  if (!connecting) connecting = connect();
  return connecting;
}

function storageMode() {
  return mode;
}

async function listPosts() {
  await ready();
  if (mode === "mongodb") return postsCollection.find({}, { projection: { _id: 0 } }).toArray();
  return readFilePosts();
}

async function insertPost(post) {
  await ready();
  if (mode === "mongodb") {
    await postsCollection.insertOne({ ...post });
    return;
  }
  const posts = readFilePosts();
  posts.push(post);
  writeFilePosts(posts);
}

async function replacePost(id, post) {
  await ready();
  if (mode === "mongodb") {
    await postsCollection.replaceOne({ id }, { ...post }, { upsert: false });
    return;
  }
  const posts = readFilePosts();
  const index = posts.findIndex((item) => item.id === id);
  if (index === -1) return;
  posts[index] = post;
  writeFilePosts(posts);
}

async function removePost(id) {
  await ready();
  if (mode === "mongodb") {
    const existing = await postsCollection.findOne({ id }, { projection: { _id: 0 } });
    if (!existing) return null;
    await postsCollection.deleteOne({ id });
    return existing;
  }
  const posts = readFilePosts();
  const index = posts.findIndex((item) => item.id === id);
  if (index === -1) return null;
  const [removed] = posts.splice(index, 1);
  writeFilePosts(posts);
  return removed;
}

async function saveImageBuffer(id, filename, contentType, buf) {
  await ready();
  if (mode === "mongodb") {
    await imagesCollection.insertOne({
      id,
      filename,
      contentType,
      data: new Binary(buf),
    });
    return;
  }
  ensureFiles();
  fs.writeFileSync(path.join(IMAGES, filename), buf);
}

async function deleteImage(image) {
  if (!image || !image.filename) return;
  await ready();
  if (mode === "mongodb") {
    await imagesCollection.deleteOne({ filename: image.filename });
    return;
  }
  const file = path.join(IMAGES, path.basename(image.filename));
  fs.rmSync(file, { force: true });
}

async function getReading() {
  await ready();
  if (mode === "mongodb") {
    const doc = await settingsCollection.findOne({ id: "reading" });
    return { books: booksFromSettings(doc) };
  }
  return { books: readFileBooks() };
}

async function setReading(value) {
  await ready();
  const books = Array.isArray(value) ? cleanBooks(value) : booksFromSettings({ current: value });
  if (mode === "mongodb") {
    await settingsCollection.updateOne(
      { id: "reading" },
      { $set: { id: "reading", books }, $unset: { current: "" } },
      { upsert: true }
    );
    return { books };
  }
  writeFileBooks(books);
  return { books };
}

async function readImage(filename) {
  await ready();
  const safe = path.basename(filename);
  if (mode === "mongodb") {
    const image = await imagesCollection.findOne({ filename: safe });
    if (!image) return null;
    return { contentType: image.contentType, data: toBuffer(image.data) };
  }
  const file = path.join(IMAGES, safe);
  if (!fs.existsSync(file)) return null;
  const ext = path.extname(file).toLowerCase();
  return { contentType: MIME[ext] || "application/octet-stream", data: fs.readFileSync(file) };
}

module.exports = {
  ready,
  storageMode,
  listPosts,
  getReading,
  setReading,
  insertPost,
  replacePost,
  removePost,
  saveImageBuffer,
  deleteImage,
  readImage,
};
