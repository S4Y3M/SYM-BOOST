require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");

const app = express();
app.set("trust proxy", 1);
const db = new Database(process.env.DB_PATH || "symboost.sqlite");
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  balance REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  provider_order_id TEXT,
  service_id TEXT NOT NULL,
  service_name TEXT NOT NULL,
  link TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  charge REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
db.exec("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('mode',?)").run(process.env.FREE_DEMO_MODE === "false" ? "API" : "FREE");

const adminUser = process.env.ADMIN_USERNAME || "admin";
const adminPass = process.env.ADMIN_PASSWORD || "change-this-password";
if (adminPass === "change-this-password") console.warn("WARNING: Set ADMIN_PASSWORD before deploying.");
const adminHash = bcrypt.hashSync(adminPass, 12);
const existingAdmin = db.prepare("SELECT id FROM users WHERE username=?").get(adminUser);
if (!existingAdmin) db.prepare("INSERT INTO users(username,password_hash,balance) VALUES(?,?,?)").run(adminUser, adminHash, 0);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "30kb" }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  secret: process.env.SESSION_SECRET || "development-only-change-me",
  resave: false, saveUninitialized: false,
  proxy: true,
  cookie: { httpOnly: true, sameSite: "lax", secure: "auto", maxAge: 1000 * 60 * 60 * 12 }
}));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: true, legacyHeaders: false }));
app.use(express.static(path.join(__dirname, "public")));

const getUser = req => req.session.userId ? db.prepare("SELECT id,username,balance FROM users WHERE id=?").get(req.session.userId) : null;
function auth(req, res, next) {
  const u = getUser(req);
  if (!u) return res.status(401).json({ error: "Please log in first." });
  req.user = u; next();
}
function currentMode() { return db.prepare("SELECT value FROM settings WHERE key=?").get("mode")?.value === "API" ? "API" : "FREE"; }
function freeDemoMode() { return currentMode() === "FREE"; }
const demoServices = [
  { service: "demo-instagram-followers", category: "Instagram", name: "Followers (Demo)", rate: 0, min: 1, max: 100000, demo: true },
  { service: "demo-instagram-likes", category: "Instagram", name: "Likes (Demo)", rate: 0, min: 1, max: 100000, demo: true },
  { service: "demo-tiktok-likes", category: "TikTok", name: "Likes (Demo)", rate: 0, min: 1, max: 100000, demo: true },
  { service: "demo-youtube-views", category: "YouTube", name: "Views (Demo)", rate: 0, min: 1, max: 100000, demo: true }
];
function providerReady() {
  return !!(process.env.SMM_API_URL && process.env.SMM_API_KEY &&
    !process.env.SMM_API_URL.includes("provider.example") && !process.env.SMM_API_KEY.startsWith("replace-"));
}
async function provider(action, data = {}) {
  if (!providerReady()) throw new Error("Provider API is not configured. Add SMM_API_URL and SMM_API_KEY in environment variables.");
  const body = new URLSearchParams({
    key: process.env.SMM_API_KEY, action,
    ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)]))
  });
  const response = await fetch(process.env.SMM_API_URL, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body, signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error("Provider returned HTTP " + response.status);
  const payload = await response.json();
  if (payload && payload.error) throw new Error(String(payload.error));
  return payload;
}

app.post("/api/login", (req, res, next) => {
  const { username, password } = req.body || {};
  if (typeof username !== "string" || typeof password !== "string") return res.status(400).json({ error: "Username and password required." });
  const u = db.prepare("SELECT * FROM users WHERE username=?").get(username.trim());
  if (!u || !bcrypt.compareSync(password, u.password_hash)) return res.status(401).json({ error: "Invalid username or password." });
  req.session.userId = u.id;
  req.session.save(err => {
    if (err) return next(err);
    res.json({ ok: true, username: u.username });
  });
});
app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get("/api/me", auth, (req, res) => res.json({ user: req.user, providerConnected: providerReady(), mode: currentMode(), freeDemoMode: freeDemoMode() }));
app.post("/api/mode", auth, (req, res) => {
  if (req.user.username !== adminUser) return res.status(403).json({ error: "Only the admin can change mode." });
  const mode = String(req.body?.mode || "").toUpperCase();
  if (!["FREE", "API"].includes(mode)) return res.status(400).json({ error: "Choose FREE or API mode." });
  if (mode === "API" && !providerReady()) return res.status(400).json({ error: "API mode unavailable. Configure SMM_API_URL and SMM_API_KEY first." });
  db.prepare("UPDATE settings SET value=? WHERE key=?").run(mode, "mode");
  res.json({ ok: true, mode });
});
app.get("/api/services", auth, async (req, res) => {
  if (freeDemoMode()) return res.json({ services: demoServices, demoMode: true });
  try { const data = await provider("services"); res.json({ services: Array.isArray(data) ? data : [] }); }
  catch (e) { res.status(503).json({ error: e.message, services: [] }); }
});
app.post("/api/orders", auth, async (req, res) => {
  const { service, link, quantity } = req.body || {};
  if (!service || !link || !Number.isInteger(Number(quantity)) || Number(quantity) < 1)
    return res.status(400).json({ error: "Select a service, enter a valid link and quantity." });
  try {
    if (freeDemoMode()) {
      const item = demoServices.find(s => s.service === String(service));
      if (!item) return res.status(400).json({ error: "Select a valid demo service." });
      const qty = Number(quantity);
      if (qty < item.min || qty > item.max) return res.status(400).json({ error: `Quantity must be between ${item.min} and ${item.max}.` });
      const info = db.prepare("INSERT INTO orders(user_id,provider_order_id,service_id,service_name,link,quantity,charge,status) VALUES(?,?,?,?,?,?,?,?)")
        .run(req.user.id, null, String(service), item.name, String(link), qty, 0, "Demo only — not delivered");
      return res.json({ ok: true, demoMode: true, orderId: info.lastInsertRowid, providerOrderId: "DEMO", charge: 0 });
    }
    const services = await provider("services");
    const item = Array.isArray(services) ? services.find(s => String(s.service) === String(service)) : null;
    if (!item) return res.status(400).json({ error: "Service not found at provider." });
    const min = Number(item.min || 1), max = Number(item.max || 10000000), qty = Number(quantity);
    if (qty < min || qty > max) return res.status(400).json({ error: `Quantity must be between ${min} and ${max}.` });
    const charge = Number((qty * Number(item.rate || 0) / 1000).toFixed(4));
    if (!Number.isFinite(charge) || charge <= 0) return res.status(400).json({ error: "Provider returned an invalid service rate." });
    const result = await provider("add", { service, link, quantity: qty });
    if (!result.order) return res.status(502).json({ error: "Provider did not return an order ID." });
    const info = db.prepare("INSERT INTO orders(user_id,provider_order_id,service_id,service_name,link,quantity,charge,status) VALUES(?,?,?,?,?,?,?,?)")
      .run(req.user.id, String(result.order), String(service), String(item.name || "Service"), String(link), qty, charge, "Pending");
    res.json({ ok: true, orderId: info.lastInsertRowid, providerOrderId: String(result.order), charge });
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.get("/api/orders", auth, (req, res) => {
  const rows = db.prepare("SELECT id,provider_order_id,service_name,link,quantity,charge,status,created_at FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 100").all(req.user.id);
  res.json({ orders: rows });
});
app.post("/api/orders/:id/refresh", auth, async (req, res) => {
  const row = db.prepare("SELECT * FROM orders WHERE id=? AND user_id=?").get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: "Order not found." });
  try {
    if (freeDemoMode() || !row.provider_order_id) return res.json({ status: row.status, demoMode: true, details: { note: "Demo orders are not sent to a provider and are not delivered." } });
    const result = await provider("status", { order: row.provider_order_id });
    const status = String(result.status || row.status);
    db.prepare("UPDATE orders SET status=? WHERE id=?").run(status, row.id);
    res.json({ status, details: result });
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.get("/api/provider/balance", auth, async (req, res) => {
  try { res.json(await provider("balance")); } catch (e) { res.status(503).json({ error: e.message }); }
});
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`SYM BOOST running on ${port}`));
