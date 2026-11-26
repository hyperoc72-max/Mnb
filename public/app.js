const $ = id => document.getElementById(id);
let mode = "login";
let currentUser = null;
let socket = null;

function setMode(next) {
  mode = next;
  $("authTitle").textContent = mode === "login" ? "Добро пожаловать" : "Создать аккаунт";
  $("authHint").textContent = mode === "login" ? "Войди, чтобы продолжить общение." : "Присоединяйся к MNB — это займёт минуту.";
  $("authSubmit").innerHTML = mode === "login" ? 'Войти в MNB <span>→</span>' : 'Создать аккаунт <span>→</span>';
  $("switchAuth").innerHTML = mode === "login" ? 'Нет аккаунта? <b>Создать</b>' : 'Уже есть аккаунт? <b>Войти</b>';
  $("password").autocomplete = mode === "login" ? "current-password" : "new-password";
  $("authError").textContent = "";
}
$("switchAuth").addEventListener("click", () => setMode(mode === "login" ? "register" : "login"));

async function request(url, data) {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Что-то пошло не так");
  return result;
}
$("authForm").addEventListener("submit", async e => {
  e.preventDefault();
  $("authError").textContent = "";
  $("authSubmit").disabled = true;
  try {
    const result = await request("/api/" + mode, { username: $("username").value, password: $("password").value });
    enterApp(result.user);
  } catch (error) {
    $("authError").textContent = error.message;
  } finally { $("authSubmit").disabled = false; }
});

function enterApp(user) {
  currentUser = user;
  $("auth").classList.add("hidden");
  $("messenger").classList.remove("hidden");
  $("myName").textContent = user.username;
  $("myAvatar").textContent = user.username[0].toUpperCase();
  connectChat();
}
function addMessage(message) {
  const mine = message.username === currentUser.username;
  const item = document.createElement("article");
  item.className = "message" + (mine ? " mine" : "");
  const avatar = document.createElement("div");
  avatar.className = "msg-avatar";
  avatar.textContent = message.username[0].toUpperCase();
  const content = document.createElement("div");
  content.className = "msg-content";
  const meta = document.createElement("div");
  meta.className = "msg-meta";
  const date = new Date(message.createdAt.replace(" ", "T") + "Z");
  meta.textContent = message.username + " · " + (Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = message.body;
  content.append(meta, bubble);
  item.append(avatar, content);
  $("messages").append(item);
  $("messages").scrollTop = $("messages").scrollHeight;
}
function connectChat() {
  socket = io();
  socket.on("history", messages => { $("messages").replaceChildren(); messages.forEach(addMessage); });
  socket.on("chat:message", addMessage);
  socket.on("connect_error", err => { if (err.message) console.warn(err.message); });
}
$("messageForm").addEventListener("submit", e => {
  e.preventDefault();
  const input = $("messageInput");
  const value = input.value.trim();
  if (!value || !socket?.connected) return;
  socket.emit("chat:send", value);
  input.value = "";
  input.focus();
});
$("emojiBtn").addEventListener("click", () => {
  const input = $("messageInput");
  input.value += " 😊";
  input.focus();
});
$("logout").addEventListener("click", async () => {
  if (socket) socket.disconnect();
  await fetch("/api/logout", { method: "POST" });
  currentUser = null;
  $("messenger").classList.add("hidden");
  $("auth").classList.remove("hidden");
  $("password").value = "";
  setMode("login");
});
(async () => {
  try {
    const response = await fetch("/api/me");
    const result = await response.json();
    if (result.user) enterApp(result.user);
  } catch {}
})();