var socket = null;
var opened = false;
var status = "offline";
var listeners = [];
var everConnected = false;
var hasCreator = false;
var connecting = false;
var reconnectTimer = null;
var reconnectDelay = 2000;
var netHooks = false;
function notify(s) { status = s; listeners.forEach(function (fn) { try { fn(s); } catch (e) {} }); }
export function serverStatus() { return status; }
export function onServerStatus(fn) { listeners.push(fn); try { fn(status); } catch (e) {} }
var onlineUsers = null;
var countListeners = [];
export function onlineUsersCount() { return onlineUsers; }
export function onOnlineUsers(fn) { countListeners.push(fn); try { fn(onlineUsers); } catch (e) {} }
function notifyCount(n) {
  onlineUsers = n;
  countListeners.forEach(function (fn) { try { fn(n); } catch (e2) {} });
  try { window.dispatchEvent(new CustomEvent("draco-online-count", { detail: n })); } catch (e3) {}
}
function clearReconnect() { if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; } }
function scheduleReconnect() {
  clearReconnect();
  if (!hasCreator) return;
  reconnectTimer = setTimeout(function () {
    reconnectTimer = null;
    tryReconnect();
  }, reconnectDelay);
  reconnectDelay = Math.min(30000, Math.max(2000, reconnectDelay * 2));
}
async function tryReconnect() {
  if (opened && socket) return socket;
  if (!hasCreator) return null;
  var s = await connectServer();
  if (!s && hasCreator && !reconnectTimer) scheduleReconnect();
  return s;
}
function hookNet() {
  if (netHooks) return;
  netHooks = true;
  try {
    window.addEventListener("offline", function () {
      clearReconnect();
      if (opened) opened = false;
      notify("local");
    });
    window.addEventListener("online", function () {
      reconnectDelay = 2000;
      clearReconnect();
      tryReconnect();
    });
  } catch (e) {}
}
export async function connectServer() {
  if (opened && socket) return socket;
  if (connecting) return socket;
  connecting = true;
  hookNet();
  var wasConnected = everConnected;
  notify(wasConnected ? "reconnecting" : "connecting");
  try {
    var creator = window.root && window.root.createServerSocket ? window.root.createServerSocket : null;
    if (!creator) { hasCreator = false; opened = false; notify("local"); return null; }
    hasCreator = true;
    var s = creator();
    s.binaryType = "arraybuffer";
    socket = s;
    try { await s.opened; } catch (e) { opened = false; notify("local"); scheduleReconnect(); return null; }
    opened = true;
    everConnected = true;
    reconnectDelay = 2000;
    clearReconnect();
    notify("online");
    s.addEventListener("message", function (ev) {
      var d = null;
      try { d = typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data); } catch (e) { return; }
      if (typeof d === "string" && d.indexOf("online:") === 0) {
        var n = parseInt(d.slice(7), 10);
        if (isFinite(n) && n >= 0) notifyCount(n);
      }
    });
    tryRpc("presence", {}, null).then(function (d) {
      if (d && typeof d.online === "number" && isFinite(d.online) && d.online >= 0) notifyCount(d.online);
    }).catch(function () {});
    s.addEventListener("close", function () {
      if (socket !== s) return;
      if (!opened) return;
      opened = false;
      notify("reconnecting");
      try { window.dispatchEvent(new CustomEvent("draco-disconnected")); } catch (e) {}
      scheduleReconnect();
    });
    if (wasConnected) {
      try { window.dispatchEvent(new CustomEvent("draco-reconnected")); } catch (e) {}
    }
    return s;
  } catch (e) { opened = false; notify("local"); scheduleReconnect(); return null; }
  finally { connecting = false; }
}
export function getSocket() { return opened && socket ? socket : null; }
export async function rpcCall(method, obj) {
  var s = getSocket();
  if (!s) throw new Error("offline");
  var payload = JSON.stringify(obj || {});
  var raw = await s.rpc[method](payload);
  var txt = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  var out;
  try { out = JSON.parse(txt); } catch (e) { out = { ok: false, error: "bad_reply" }; }
  if (!out.ok) throw new Error(out.error || "server_error");
  return out.data;
}
export async function tryRpc(method, obj, fallback) {
  try { return await rpcCall(method, obj); }
  catch (e) { if (fallback !== undefined) return fallback; throw e; }
}
