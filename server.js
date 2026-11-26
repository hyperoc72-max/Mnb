const path = require("path");
const fs = require("fs");
const express = require("express");
const http = require("http");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const dataDir = process.env.DATA_DIR || path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "mnb.sqlite"));
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    username TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));

const sessionMiddleware = session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: dataDir }),
  secret: process.env.SESSION_SECRET || "development-only-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 1000 * 60 * 60 * 24 * 14 }
});
app.use(sessionMiddleware);
io.engine.use(sessionMiddleware);

const cleanName = v => String(v || "").trim();
const publicUser = u => ({ id: u.id, username: u.username });

app.post("/api/register", async (req, res) => {
  const username = cleanName(req.body.username);
  const password = String(req.body.password || "");
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: "Имя: 3–20 символов, латиница, цифры и _." });
  if (password.length < 6 || password.length > 72) return res.status(400).json({ error: "Пароль должен быть от 6 до 72 символов." });
  try {
    const hash = await bcrypt.hash(password, 12);
    const result = db.prepare("INSERT INTO users (username, password_hash) VALUES (?, ?)").run(username, hash);
    req.session.user = { id: Number(result.lastInsertRowid), username };
    res.json({ user: req.session.user });
  } catch {
    res.status(409).json({ error: "Это имя пользователя уже занято." });
  }
});

app.post("/api/login", async (req, res) => {
  const username = cleanName(req.body.username);
  const password = String(req.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(username);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: "Неверное имя пользователя или пароль." });
  req.session.user = publicUser(user);
  res.json({ user: req.session.user });
});

app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get("/api/me", (req, res) => res.json({ user: req.session.user || null }));

io.use((socket, next) => {
  const user = socket.request.session?.user;
  if (!user) return next(new Error("Нужно войти в аккаунт"));
  socket.user = user;
  next();
});

io.on("connection", socket => {
  socket.emit("history", db.prepare("SELECT id, username, body, created_at AS createdAt FROM messages ORDER BY id DESC LIMIT 80").all().reverse());
  socket.on("chat:send", value => {
    const body = String(value || "").trim().slice(0, 1000);
    if (!body) return;
    const result = db.prepare("INSERT INTO messages (user_id, username, body) VALUES (?, ?, ?)").run(socket.user.id, socket.user.username, body);
    const message = db.prepare("SELECT id, username, body, created_at AS createdAt FROM messages WHERE id = ?").get(result.lastInsertRowid);
    io.emit("chat:message", message);
  });
});

server.listen(PORT, "0.0.0.0", () => console.log("MNB running on port " + PORT));