/* URC Nexus · shared core (sign-in, server calls, page shell)
   Every page loads this one file. No outside libraries: nothing to go stale, nothing a network filter can block.
   The key below is PUBLIC by design. It is safe only because the database checks every request (Row-Level Security
   and checked server functions). Never put the service-role key in any file. */
const NEXUS = {
  URL: 'https://rjbfaltrnacijsbxinty.supabase.co',
  KEY: 'sb_publishable_C1w19Yxl_uvdTKLKZZNbHw__lBE-RPp',
  me: null,
};

(function () {
  const STORE = 'urc-nexus-session';
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return NEXUS._mem || null; } },
    set(v) { NEXUS._mem = v; try { v ? localStorage.setItem(STORE, JSON.stringify(v)) : localStorage.removeItem(STORE); } catch (e) {} },
  };

  NEXUS.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  NEXUS.fmtDate = d => d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

  // ---- sign-in (Google, company Workspace accounts) ----
  NEXUS.signIn = function () {
    const back = location.origin + location.pathname;
    location.href = NEXUS.URL + '/auth/v1/authorize?provider=google&prompt=select_account&redirect_to=' + encodeURIComponent(back);
  };

  // Read the result of a Google sign-in from the address bar, once.
  NEXUS.captureRedirect = function () {
    const h = new URLSearchParams(location.hash.replace(/^#/, ''));
    const q = new URLSearchParams(location.search);
    const err = h.get('error_description') || q.get('error_description');
    if (h.get('access_token')) {
      store.set({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token'),
                  expires_at: Math.floor(Date.now() / 1000) + parseInt(h.get('expires_in') || '3600', 10) });
    }
    if (h.get('access_token') || err) history.replaceState(null, '', location.pathname);
    return err ? decodeURIComponent(err.replace(/\+/g, ' ')) : null;
  };

  async function token() {
    let s = store.get();
    if (!s) return null;
    if (s.expires_at - 60 < Date.now() / 1000) {
      const r = await fetch(NEXUS.URL + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', headers: { apikey: NEXUS.KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: s.refresh_token }) });
      if (!r.ok) { store.set(null); return null; }
      const j = await r.json();
      s = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600) };
      store.set(s);
    }
    return s.access_token;
  }

  NEXUS.signOut = async function () {
    const t = await token().catch(() => null);
    if (t) await fetch(NEXUS.URL + '/auth/v1/logout', { method: 'POST', headers: { apikey: NEXUS.KEY, Authorization: 'Bearer ' + t } }).catch(() => {});
    store.set(null);
    location.href = 'index.html';
  };

  // ---- call a checked server function ----
  NEXUS.rpc = async function (name, args) {
    const t = await token();
    if (!t) throw new Error('Your session has ended. Please sign in again.');
    const r = await fetch(NEXUS.URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { apikey: NEXUS.KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {}) });
    const text = await r.text();
    const body = text ? JSON.parse(text) : null;
    if (!r.ok) throw new Error((body && (body.message || body.msg)) || ('Server error ' + r.status));
    return body;
  };

  // ---- toast & confirm (hard stop before anything irreversible) ----
  NEXUS.toast = function (msg, bad) {
    let el = document.getElementById('nx-toast');
    if (!el) { el = document.createElement('div'); el.id = 'nx-toast'; document.body.appendChild(el); }
    el.textContent = msg; el.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(el._t); el._t = setTimeout(() => el.className = '', bad ? 6000 : 3000);
  };
  NEXUS.confirm = function (title, detail, okLabel) {
    return new Promise(res => {
      const w = document.createElement('div');
      w.className = 'nx-modal';
      w.innerHTML = '<div class="nx-dialog"><h3>' + NEXUS.esc(title) + '</h3><p>' + NEXUS.esc(detail) + '</p>' +
        '<div class="nx-actions"><button class="btn ghost" data-a="0">Cancel</button><button class="btn danger" data-a="1">' + NEXUS.esc(okLabel || 'Confirm') + '</button></div></div>';
      w.addEventListener('click', e => { const a = e.target.getAttribute('data-a'); if (a !== null) { w.remove(); res(a === '1'); } });
      document.body.appendChild(w);
    });
  };

  // ---- page shell: sidebar + header, filtered by what this person may open ----
  NEXUS.can = (screen, action) => !!(NEXUS.me && (NEXUS.me.is_director || (NEXUS.me.grants[screen] || {})[action || 'view']));

  NEXUS.shell = function (active) {
    const m = NEXUS.me, e = NEXUS.esc;
    const link = (href, key, label, icon) => '<a href="' + href + '" class="' + (active === key ? 'on' : '') + '"><span>' + icon + '</span>' + label + '</a>';
    const admin = [
      NEXUS.can('ADMIN_USERS') ? link('admin.html#users', 'users', 'Users & access', '👥') : '',
      NEXUS.can('ADMIN_BRANCHES') ? link('admin.html#branches', 'branches', 'Branch master', '🏢') : '',
      (m.is_director || m.roles.includes('FINANCE')) ? link('admin.html#audit', 'audit', 'Audit log', '🧾') : '',
      link('module.html?m=control', 'control', 'Lookups & change requests', '⚙️'),
    ].join('');
    // Every module on the map gets a menu line; its badge shows the build wave until it is live.
    const mods = (typeof NEXUS_MODULES !== 'undefined' ? NEXUS_MODULES : []);
    let nav = '<div class="nx-brand"><b>' + e(m.portal_name) + '</b><small>' + e(m.company_name) + '</small></div>';
    let lastGroup = '';
    mods.forEach(md => {
      if (md.key === 'control') return;
      if (md.directorOnly && !m.is_director) return;
      if (md.group !== lastGroup) { nav += '<div class="nx-group">' + e(md.group) + '</div>'; lastGroup = md.group; }
      const href = md.href || ('module.html?m=' + md.key);
      const badge = md.wave ? '<em>W' + md.wave + '</em>' : '';
      nav += '<a href="' + href + '" class="' + (active === md.key ? 'on' : '') + '"><span>' + md.icon + '</span>' + e(md.name) + badge + '</a>';
    });
    nav += '<div class="nx-group">Control Panel</div>' + admin;
    document.body.insertAdjacentHTML('afterbegin',
      '<aside class="nx-side" id="nx-side">' + nav + '</aside>' +
      '<header class="nx-top"><button class="nx-burger" onclick="document.getElementById(\'nx-side\').classList.toggle(\'open\')" aria-label="Menu">☰</button>' +
      '<span class="nx-crumb">' + e(m.portal_name) + '</span><span class="nx-date">' +
      new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + '</span>' +
      '<span class="nx-chip" title="' + e(m.role_names.join(', ')) + '">' + e(m.user.full_name) + '</span>' +
      '<button class="btn ghost sm" onclick="NEXUS.signOut()">Sign out</button></header>');
  };

  // Every protected page starts here. Returns false (and redirects) if not signed in.
  NEXUS.boot = async function (active) {
    const err = NEXUS.captureRedirect();
    if (err) { sessionStorage.setItem('nx-err', err); }
    if (!store.get()) { if (!/index\.html$|\/$/.test(location.pathname)) location.href = 'index.html'; return false; }
    try { NEXUS.me = await NEXUS.rpc('nexus_me'); }
    catch (e) { store.set(null); if (!/index\.html$|\/$/.test(location.pathname)) location.href = 'index.html'; return false; }
    if (!NEXUS.me.registered) { store.set(null); return 'unregistered'; }
    NEXUS.shell(active);
    return true;
  };
})();
