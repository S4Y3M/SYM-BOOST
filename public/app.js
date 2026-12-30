const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let services = [];
let currentMode = "FREE";
async function api(url, options = {}) {
  let response;
  try {
    response = await fetch(url, { credentials: "same-origin", ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
  } catch (error) {
    throw new Error("Network error: " + (error.message || "Could not reach SYM BOOST server"));
  }
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch {}
  if (!response.ok) {
    const detail = data.error || raw.slice(0, 180) || response.statusText || "No response body";
    throw new Error("HTTP " + response.status + ": " + detail);
  }
  if (!raw) return {};
  if (!Object.keys(data).length && raw.trim().startsWith("<")) throw new Error("Server returned an HTML page instead of API JSON. HTTP " + response.status);
  return data;
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[ch]);
}
function updateModeUI(providerConnected) {
  const btn = $("#modeToggle");
  if (!btn) return;
  btn.textContent = currentMode === "FREE" ? "FREE MODE · Switch to API" : "API MODE · Switch to FREE";
  btn.classList.toggle("api-mode", currentMode === "API");
  $("#apiHint").textContent = currentMode === "FREE" ? "Free demo only — no real delivery" : (providerConnected ? "Connected · provider balance required for real orders" : "API not configured — switch to FREE or add provider credentials");
  $("#apiState").textContent = currentMode === "FREE" ? "FREE MODE" : "API MODE";
}
$("#modeToggle")?.addEventListener("click", async () => {
  const nextMode = currentMode === "FREE" ? "API" : "FREE";
  if (nextMode === "API" && !confirm("API Mode uses your provider account. Real orders may cost money. Continue?")) return;
  const btn = $("#modeToggle"); btn.disabled = true;
  try {
    const data = await api("/api/mode", { method:"POST", body:JSON.stringify({ mode:nextMode }) });
    currentMode = data.mode;
    updateModeUI(true);
    if (!$("#neworder").classList.contains("hidden")) loadServices();
    alert("SYM BOOST switched to " + currentMode + " MODE.");
  } catch (error) { alert(error.message); }
  finally { btn.disabled = false; }
});
function showPage(name) {
  $$(".page").forEach(section => section.classList.toggle("hidden", section.id !== name));
  $$("#app nav button").forEach(button => button.classList.toggle("active", button.dataset.page === name));
  $("#pageTitle").textContent = ({ dashboard:"Dashboard", neworder:"New order", orders:"Order history", funds:"Add funds", support:"Support" })[name] || "Dashboard";
  if (name === "neworder") loadServices();
  if (name === "orders") loadOrders();
}
async function boot() {
  try {
    const data = await api("/api/me");
    $("#username").textContent = data.user.username;
    $("#apiState").textContent = data.providerConnected ? "Connected" : "Not set";
    currentMode = data.mode || (data.freeDemoMode ? "FREE" : "API");
    updateModeUI(data.providerConnected);
    $("#login").classList.add("hidden");
    $("#app").classList.remove("hidden");
    loadOrders();
  } catch (error) {
    $("#login").classList.remove("hidden");
    $("#app").classList.add("hidden");
    if ($("#loginError")) $("#loginError").textContent = "Login session check failed: " + error.message + ". Please try again; if this repeats, send this exact message.";
  }
}
$("#loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.target);
  $("#loginError").textContent = "";
  try {
    await api("/api/login", { method:"POST", body:JSON.stringify({ username:form.get("username"), password:form.get("password") }) });
    event.target.reset();
    await boot();
  } catch (error) { $("#loginError").textContent = error.message; }
});
$("#logout").addEventListener("click", async () => { await api("/api/logout", { method:"POST" }); boot(); });
$$("[data-page]").forEach(button => button.addEventListener("click", () => showPage(button.dataset.page)));
$$("[data-go]").forEach(button => button.addEventListener("click", () => showPage(button.dataset.go)));
function platformFolder(service) {
  const source = (String(service.category || "") + " " + String(service.name || "")).toLowerCase();
  if (/instagram|\binsta\b/.test(source)) return "Instagram";
  if (/facebook|\bfb\b/.test(source)) return "Facebook";
  if (/tiktok|tik tok/.test(source)) return "TikTok";
  if (/youtube|\byt\b/.test(source)) return "YouTube";
  if (/telegram|\btg\b/.test(source)) return "Telegram";
  if (/twitter|\bx\.com\b/.test(source)) return "X / Twitter";
  if (/spotify/.test(source)) return "Spotify";
  if (/threads/.test(source)) return "Threads";
  return "Other services";
}
let activeFolder = "";
function renderFolders() {
  const counts = new Map();
  services.forEach(service => {
    const folder = platformFolder(service);
    counts.set(folder, (counts.get(folder) || 0) + 1);
  });
  const order = ["Instagram","Facebook","TikTok","YouTube","Telegram","X / Twitter","Spotify","Threads","Other services"];
  const folders = [...counts.keys()].sort((a,b) => order.indexOf(a) - order.indexOf(b));
  $("#serviceFolders").innerHTML = folders.length ? folders.map(folder =>
    '<button type="button" class="folder-card" data-folder="' + esc(folder) + '"><span class="folder-icon">📁</span><b>' + esc(folder) + '</b><small>' + counts.get(folder) + ' services</small><span class="folder-arrow">→</span></button>'
  ).join("") : '<div class="folder-loading">No service folders available.</div>';
  $("#serviceFolders [data-folder]").forEach(button => button.addEventListener("click", () => openFolder(button.dataset.folder)));
}
function openFolder(folder) {
  activeFolder = folder;
  const select = $("#service");
  const items = services.filter(service => platformFolder(service) === folder);
  $("#serviceFolders").classList.add("hidden");
  $("#servicePicker").classList.remove("hidden");
  $("#serviceFolderTitle").textContent = folder + " services";
  select.innerHTML = '<option value="">Choose a service</option>' + items.map(service =>
    '<option value="' + esc(service.service) + '">' + esc(service.name || "Service") + " · ৳" + Number(service.rate || 0).toFixed(4) + "/1k · Min " + esc(service.min ?? 1) + "</option>"
  ).join("");
}
$("#backFolders")?.addEventListener("click", () => {
  $("#servicePicker").classList.add("hidden");
  $("#serviceFolders").classList.remove("hidden");
  activeFolder = "";
  $("#service").value = "";
  updateCharge();
});
const SERVICE_CACHE_KEY = "symboost_services_cache_v1";
const SERVICE_CACHE_TTL = 5 * 60 * 1000;
function readServiceCache() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(SERVICE_CACHE_KEY) || "null");
    if (cached && Array.isArray(cached.services)) {
      services = cached.services;
      return Date.now() - Number(cached.savedAt || 0) < SERVICE_CACHE_TTL;
    }
  } catch {}
  return false;
}
function writeServiceCache(list) {
  try { sessionStorage.setItem(SERVICE_CACHE_KEY, JSON.stringify({ services:list, savedAt:Date.now() })); } catch {}
}
let servicesRequest = null;
async function loadServices() {
  const picker = $("#servicePicker");
  if (services.length) {
    if (picker.classList.contains("hidden")) renderFolders();
    $("#serviceFolders").classList.remove("hidden");
    return;
  }
  const cacheFresh = readServiceCache();
  if (services.length) {
    renderFolders();
    $("#servicePicker").classList.add("hidden");
    $("#serviceFolders").classList.remove("hidden");
    if (cacheFresh) return;
  } else {
    $("#serviceFolders").innerHTML = '<div class="folder-loading">Loading folders…</div>';
  }
  if (servicesRequest) return servicesRequest;
  servicesRequest = (async () => {
    try {
      const data = await api("/api/services");
      const latest = data.services || [];
      services = latest;
      writeServiceCache(latest);
      if (picker.classList.contains("hidden")) renderFolders();
      if (!services.length) $("#serviceInfo").textContent = "No services returned. Check your provider API configuration.";
    } catch (error) {
      if (!services.length) {
        $("#serviceFolders").innerHTML = '<div class="folder-loading">Could not load folders.</div>';
        $("#serviceInfo").textContent = error.message;
      }
    } finally { servicesRequest = null; }
  })();
  return servicesRequest;
}
function selectedService() { return services.find(service => String(service.service) === $("#service").value); }
function updateCharge() {
  const service = selectedService();
  const quantity = Number($("#quantity").value || 0);
  $("#charge").textContent = "৳" + (service && quantity > 0 ? quantity * Number(service.rate || 0) / 1000 : 0).toFixed(4);
  if (service) $("#serviceInfo").textContent = "Rate: ৳" + service.rate + " per 1,000 · Min: " + service.min + " · Max: " + service.max;
}
$("#service").addEventListener("change", updateCharge);
$("#quantity").addEventListener("input", updateCharge);
$("#orderForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.target.querySelector("button");
  button.disabled = true;
  $("#orderMessage").textContent = "Submitting order…";
  try {
    const data = await api("/api/orders", { method:"POST", body:JSON.stringify({ service:$("#service").value, link:$("#link").value, quantity:Number($("#quantity").value) }) });
    $("#orderMessage").textContent = data.demoMode ? "Demo order #" + data.orderId + " saved. Free test only — no real service will be delivered." : "Order #" + data.orderId + " submitted. Provider ID: " + data.providerOrderId;
    event.target.reset();
    updateCharge();
    loadOrders();
  } catch (error) { $("#orderMessage").textContent = error.message; }
  finally { button.disabled = false; }
});
async function loadOrders() {
  try {
    const data = await api("/api/orders");
    $("#totalOrders").textContent = data.orders.length;
    $("#orderRows").innerHTML = data.orders.length ? data.orders.map(order =>
      '<tr><td>#' + order.id + '</td><td>' + esc(order.service_name) + '</td><td><a href="' + esc(order.link) + '" target="_blank" rel="noopener">' + esc(order.link) + '</a></td><td>' + order.quantity + '</td><td>৳' + Number(order.charge).toFixed(4) + '</td><td><span class="status">' + esc(order.status) + '</span></td><td><button class="secondary" data-refresh="' + order.id + '">↻</button></td></tr>'
    ).join("") : '<tr><td colspan="7">No orders yet.</td></tr>';
    $$("[data-refresh]").forEach(button => button.addEventListener("click", async () => {
      button.disabled = true;
      try { await api("/api/orders/" + button.dataset.refresh + "/refresh", { method:"POST" }); await loadOrders(); }
      catch (error) { alert(error.message); }
      finally { button.disabled = false; }
    }));
  } catch (error) { if (error.message !== "Please log in first.") console.error(error); }
}
$("#refreshOrders").addEventListener("click", loadOrders);
boot();