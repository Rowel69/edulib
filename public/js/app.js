// ─── Auth helpers ────────────────────────────────────────
function getUser() {
  try { return JSON.parse(sessionStorage.getItem('edulib_user')); } catch { return null; }
}
function setUser(u) { sessionStorage.setItem('edulib_user', JSON.stringify(u)); }
function clearUser() { sessionStorage.removeItem('edulib_user'); }
function requireAuth(role) {
  const u = getUser();
  if (!u) { window.location.href = '/'; return null; }
  if (role && u.role !== role) { window.location.href = u.role === 'admin' ? '/pages/admin.html' : '/pages/dashboard.html'; return null; }
  return u;
}
function logout() { clearUser(); window.location.href = '/'; }

// ─── API ─────────────────────────────────────────────────
async function api(path, body) {
  const opts = body ? { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) } : {};
  const r = await fetch(path, opts);
  return r.json();
}

// ─── Toast ───────────────────────────────────────────────
let _toastTimer;
function toast(msg, type = 'success') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'show' + (type === 'error' ? ' error' : type === 'amber' ? ' amber' : '');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 3400);
}

// ─── WebSocket real-time ──────────────────────────────────
let _ws, _wsHandlers = {}, _wsReconnectTimer;
function wsConnect(onOpen) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  _ws = new WebSocket(`${proto}://${location.host}`);
  _ws.onopen = () => {
    setWsDot(true);
    clearTimeout(_wsReconnectTimer);
    if (onOpen) onOpen();
  };
  _ws.onmessage = e => {
    try {
      const { type, payload } = JSON.parse(e.data);
      if (_wsHandlers[type]) _wsHandlers[type](payload);
    } catch {}
  };
  _ws.onclose = () => {
    setWsDot(false);
    _wsReconnectTimer = setTimeout(() => wsConnect(onOpen), 3000);
  };
  _ws.onerror = () => _ws.close();
}
function wsOn(type, fn) { _wsHandlers[type] = fn; }
function setWsDot(connected) {
  document.querySelectorAll('.ws-dot').forEach(d => d.classList.toggle('connected', connected));
}

// ─── Genre → CSS class ───────────────────────────────────
function genreClass(genre) {
  const map = { Fiction:'fiction', 'English Literature':'english', Fantasy:'fantasy',
    'Science Fiction':'scifi', Mystery:'mystery', History:'history', Science:'science',
    Biography:'biography', 'Self-Help':'selfhelp', Adventure:'adventure',
    Philosophy:'philosophy', 'CBSE Guide':'cbse', Mathematics:'maths',
    Physics:'physics', Chemistry:'chemistry', Biology:'biology', 'Social Studies':'social' };
  return 'gc-' + (map[genre] || 'default');
}

// ─── Stars renderer ──────────────────────────────────────
function starsHtml(rating) {
  const full = Math.round(rating);
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}

// ─── Navbar injector ─────────────────────────────────────
function injectNavbar(user) {
  const initials = user.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const roleLabel = user.role === 'admin' ? 'Administrator' : 'Student';
  document.getElementById('navbar-placeholder').innerHTML = `
    <nav class="navbar">
      <a class="navbar-brand" href="${user.role === 'admin' ? '/pages/admin.html' : '/pages/dashboard.html'}">
        <div class="navbar-logo-icon">📚</div>
        <span class="navbar-title">EduLib</span>
      </a>
      <div class="navbar-right">
        <div style="display:flex;align-items:center;gap:.4rem">
          <span class="ws-dot" title="Real-time connection status"></span>
          <span style="font-size:.72rem;color:rgba(255,255,255,.4)">Live</span>
        </div>
        <div class="navbar-user">
          <div class="navbar-user-avatar">${initials}</div>
          <div>
            <span class="navbar-user-name">${user.name}</span>
            <span class="navbar-user-role">${roleLabel}</span>
          </div>
        </div>
        <button class="btn btn-outline-green btn-sm" style="color:#fff;border-color:rgba(255,255,255,.3)" onclick="logout()">Sign Out</button>
      </div>
    </nav>`;
}
