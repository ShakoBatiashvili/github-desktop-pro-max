/* GitHub Desktop Pro Max site: theme switch, phone menu, copy buttons and the interactive mock.
   Plain JavaScript, no libraries, no network requests. Everything degrades to the static HTML. */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  var isMac = /mac|iphone|ipad|ipod/i.test(platform);

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function icon(id) {
    return '<svg class="icon" aria-hidden="true"><use href="#' + id + '"/></svg>';
  }

  /* ---------- Theme: Auto, Light, Dark (remembered when possible) ---------- */
  function initTheme() {
    var btn = doc.querySelector('[data-theme-btn]');
    if (!btn) return;
    var KEY = 'promax-theme';
    var order = ['auto', 'light', 'dark'];
    var words = { auto: 'automatic', light: 'light', dark: 'dark' };
    var colors = { light: '#F5F6FC', dark: '#0A0C1F' };
    var metas = Array.prototype.slice.call(doc.querySelectorAll('meta[name="theme-color"]'));
    var original = metas.map(function (m) { return m.getAttribute('content'); });
    var pref = root.getAttribute('data-theme') || 'auto';
    var darkShot = doc.querySelector('[data-dark-shot]');

    function apply(p) {
      pref = p;
      if (p === 'auto') root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', p);
      btn.setAttribute('data-pref', p);
      if (darkShot) {
        var shotMedia = p === 'auto' ? '(prefers-color-scheme: dark)' : p === 'dark' ? 'all' : 'not all';
        darkShot.setAttribute('media', shotMedia);
      }
      var next = order[(order.indexOf(p) + 1) % order.length];
      btn.setAttribute('aria-label', 'Colour theme: ' + words[p] + '. Switch to ' + words[next] + '.');
      btn.title = 'Theme: ' + words[p];
      metas.forEach(function (m, i) { m.setAttribute('content', p === 'auto' ? original[i] : colors[p]); });
    }
    btn.addEventListener('click', function () {
      var next = order[(order.indexOf(pref) + 1) % order.length];
      apply(next);
      try {
        if (next === 'auto') localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, next);
      } catch (e) { /* storage blocked: the choice lasts for this visit */ }
    });
    apply(pref);
  }

  /* ---------- Phone menu (a disclosure) ---------- */
  function initMenu() {
    var btn = doc.querySelector('.nav-menu-btn');
    var panel = doc.getElementById('nav-links');
    if (!btn || !panel) return;
    function isOpen() { return btn.getAttribute('aria-expanded') === 'true'; }
    function set(open, returnFocus) {
      btn.setAttribute('aria-expanded', String(open));
      panel.classList.toggle('is-open', open);
      if (!open && returnFocus) btn.focus();
    }
    btn.addEventListener('click', function () { set(!isOpen()); });
    panel.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) set(false, panel.contains(doc.activeElement) || doc.activeElement === btn);
    });
    doc.addEventListener('pointerdown', function (e) {
      if (isOpen() && !panel.contains(e.target) && !btn.contains(e.target)) set(false);
    });
    var wide = window.matchMedia('(min-width: 960px)');
    var onWide = function () { if (wide.matches) set(false); };
    if (wide.addEventListener) wide.addEventListener('change', onWide);
  }

  /* ---------- Copy buttons ---------- */
  function initCopy() {
    var status = doc.querySelector('[data-copy-status]');
    Array.prototype.forEach.call(doc.querySelectorAll('.copy'), function (b) {
      var label = b.querySelector('.copy-label');
      var use = b.querySelector('use');
      var timer;
      function done(ok) {
        clearTimeout(timer);
        if (ok) {
          b.classList.add('is-copied');
          label.textContent = 'Copied';
          use.setAttribute('href', '#g-check');
          status.textContent = 'Copied to the clipboard.';
        } else {
          status.textContent = 'Could not copy. Select the text and copy it yourself.';
        }
        timer = setTimeout(function () {
          b.classList.remove('is-copied');
          label.textContent = 'Copy';
          use.setAttribute('href', '#g-copy');
          status.textContent = '';
        }, 1800);
      }
      b.addEventListener('click', function () {
        var code = b.parentNode.querySelector('code');
        if (!code) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code.textContent).then(function () { done(true); }, function () { done(false); });
        } else {
          done(false);
        }
      });
    });
  }

  /* ---------- The interactive mock ---------- */
  var MIN_PANE = 168;   // the app needs 480 px; a web page cannot fit three of those
  var SPLITTER = 9;
  var MAX_PANES = 3;
  var POLL_MS = 2000;   // the app checks about every 60 s

  // Invented repositories. Diff rows: [kind, old line, new line, text]; kind is ' ', '+' or '-'.
  var REPOS = [
    { id: 'storefront', name: 'storefront-web', branch: 'feature/cart-drawer', files: [
      { path: 'src/cart/CartDrawer.tsx', st: 'M', hunk: '@@ -12,3 +12,5 @@', lines: [
        [' ', 12, 12, '  const items = useCart()'],
        ['-', 13, '', '  if (!open) return null'],
        ['+', '', 13, '  if (!open) {'],
        ['+', '', 14, '    return <DrawerHandle count={items.length} />'],
        ['+', '', 15, '  }'],
        [' ', 14, 16, '  return (']] },
      { path: 'src/cart/cart-drawer.css', st: 'M', hunk: '@@ -4,3 +4,4 @@', lines: [
        [' ', 4, 4, '.cart-drawer {'],
        ['-', 5, '', '  width: 360px;'],
        ['+', '', 5, '  width: min(360px, 100vw);'],
        ['+', '', 6, '  max-height: 100dvh;'],
        [' ', 6, 7, '  padding: 24px;']] },
      { path: 'src/cart/CartDrawer.test.tsx', st: 'A', hunk: '@@ -0,0 +1,5 @@', lines: [
        ['+', '', 1, "import { render } from './test-utils'"],
        ['+', '', 2, "import { CartDrawer } from './CartDrawer'"],
        ['+', '', 3, ''],
        ['+', '', 4, "test('shows a handle when closed', () => {"],
        ['+', '', 5, '  render(<CartDrawer open={false} />)']] }
    ], pool: [
      { path: 'src/cart/useCart.ts', st: 'M', hunk: '@@ -3,2 +3,3 @@', lines: [
        [' ', 3, 3, 'export function useCart() {'],
        [' ', 4, 4, '  const [items, setItems] = useState([])'],
        ['+', '', 5, '  const count = items.length']] }
    ] },
    { id: 'billing', name: 'billing-api', branch: 'fix/invoice-rounding', files: [
      { path: 'app/invoices/totals.py', st: 'M', hunk: '@@ -21,3 +21,4 @@', lines: [
        [' ', 21, 21, '  subtotal = sum(l.amount for l in lines)'],
        ['-', 22, '', '  tax = subtotal * TAX_RATE'],
        ['+', '', 22, '  tax = (subtotal * TAX_RATE).quantize('],
        ['+', '', 23, '      CENT, rounding=ROUND_HALF_UP)'],
        [' ', 23, 24, '  return subtotal + tax']] },
      { path: 'tests/test_totals.py', st: 'M', hunk: '@@ -8,2 +8,5 @@', lines: [
        [' ', 8, 8, 'def test_no_lines():'],
        [' ', 9, 9, '    assert invoice_total([]) == 0'],
        ['+', '', 10, ''],
        ['+', '', 11, 'def test_rounds_half_up():'],
        ['+', '', 12, '    assert invoice_total(HALF_CENT) == CENT']] }
    ], pool: [
      { path: 'app/invoices/constants.py', st: 'M', hunk: '@@ -1,1 +1,2 @@', lines: [
        [' ', 1, 1, 'TAX_RATE = Decimal("0.2")'],
        ['+', '', 2, 'CENT = Decimal("0.01")']] }
    ] },
    { id: 'tokens', name: 'design-tokens', branch: 'colors/contrast-pass', files: [
      { path: 'tokens/color.json', st: 'M', hunk: '@@ -18,3 +18,3 @@', lines: [
        [' ', 18, 18, '  "text-muted": {'],
        ['-', 19, '', '    "value": "#8A8FA3"'],
        ['+', '', 19, '    "value": "#5B6086"'],
        [' ', 20, 20, '  },']] },
      { path: 'tokens/spacing.json', st: 'M', hunk: '@@ -3,2 +3,3 @@', lines: [
        [' ', 3, 3, '  "space-3": { "value": "12px" },'],
        [' ', 4, 4, '  "space-4": { "value": "16px" },'],
        ['+', '', 5, '  "space-5": { "value": "24px" },']] },
      { path: 'CHANGELOG.md', st: 'M', hunk: '@@ -1,2 +1,4 @@', lines: [
        [' ', 1, 1, '# Changelog'],
        ['+', '', 2, '## Unreleased'],
        ['+', '', 3, '- Darker muted text, for contrast.'],
        [' ', 2, 4, '## 2.4.0']] },
      { path: 'scripts/build.mjs', st: 'M', hunk: '@@ -30,1 +30,1 @@', lines: [
        ['-', 30, '', "const out = 'dist/tokens.css'"],
        ['+', '', 30, "const out = process.env.OUT ?? 'dist/tokens.css'"]] },
      { path: 'docs/usage.md', st: 'A', hunk: '@@ -0,0 +1,3 @@', lines: [
        ['+', '', 1, '# Using the tokens'],
        ['+', '', 2, ''],
        ['+', '', 3, 'Import dist/tokens.css once.']] }
    ], pool: [
      { path: 'tokens/radius.json', st: 'M', hunk: '@@ -2,1 +2,1 @@', lines: [
        ['-', 2, '', '  "radius-card": { "value": "12px" },'],
        ['+', '', 2, '  "radius-card": { "value": "16px" },']] }
    ] },
    { id: 'infra', name: 'infra-scripts', branch: 'main', files: [], pool: [
      { path: 'backup/rotate.sh', st: 'M', hunk: '@@ -9,1 +9,1 @@', lines: [
        ['-', 9, '', 'KEEP_DAYS=7'],
        ['+', '', 9, 'KEEP_DAYS=14']] }
    ] }
  ];

  function initDemo() {
    var mock = doc.querySelector('[data-mock]');
    var body = mock && mock.querySelector('[data-mock-body]');
    if (!body) return;
    var statusEl = doc.querySelector('[data-mock-status]');
    var modName = isMac ? 'Command' : 'Control';

    var byId = {};
    REPOS.forEach(function (r) { r.initial = r.files.slice(); byId[r.id] = r; });

    var state;
    function freshState() {
      REPOS.forEach(function (r) { r.files = r.initial.slice(); r.sel = 0; r.polling = false; r.fresh = null; r.bump = false; });
      return { panes: ['storefront', 'billing'], widths: [0.5, 0.5], parked: [], active: 0, focusTab: 0, edited: false };
    }
    state = freshState();

    // Build the shell once; panes are re-rendered from state.
    body.innerHTML = '';
    var toolbar = doc.createElement('div');
    toolbar.className = 'mock-toolbar';
    toolbar.innerHTML =
      '<button type="button" class="tool-btn" data-act="split">' + icon('g-split') + '<span>Split right</span></button>' +
      '<button type="button" class="tool-btn" data-act="edit">' + icon('g-edit') + '<span class="edit-label">Simulate edits</span></button>' +
      '<span class="tool-info" data-info></span>' +
      '<p class="tool-reason" id="mock-split-reason" hidden></p>';
    var splitBtn = toolbar.querySelector('[data-act="split"]');
    var editBtn = toolbar.querySelector('[data-act="edit"]');
    var infoEl = toolbar.querySelector('[data-info]');
    var reasonEl = toolbar.querySelector('.tool-reason');

    var hint = doc.createElement('span');
    hint.className = 'sr-only';
    hint.id = 'mock-tab-hint';
    hint.textContent = 'Press ' + modName + ' and Enter to open it in a new pane.';

    var tablist = doc.createElement('div');
    tablist.className = 'mock-tabs';
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', 'Open repositories');
    var tabs = REPOS.map(function (r) {
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'mtab';
      b.id = 'mtab-' + r.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-describedby', 'mock-tab-hint');
      b.innerHTML = icon('g-folder') + '<span class="mtab-name">' + esc(r.name) + '</span><span class="mtab-badges"></span>';
      tablist.appendChild(b);
      return b;
    });

    var panesEl = doc.createElement('div');
    panesEl.className = 'mock-panes';
    body.appendChild(toolbar);
    body.appendChild(hint);
    body.appendChild(tablist);
    body.appendChild(panesEl);

    function say(msg) { if (statusEl) statusEl.textContent = msg; }
    // "a", "a and b", "a, b and c"
    function andList(a) { return a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
    var pollTimer = null;
    function repoIndex(id) { for (var i = 0; i < REPOS.length; i++) if (REPOS[i].id === id) return i; return -1; }
    function frSpace() { return Math.max(0, panesEl.clientWidth - SPLITTER * (state.panes.length - 1)); }
    function maxPanes() {
      var w = panesEl.clientWidth;
      return Math.max(1, Math.min(MAX_PANES, Math.floor((w + SPLITTER) / (MIN_PANE + SPLITTER))));
    }
    function minFrac() {
      var f = frSpace();
      return f > 0 ? Math.min(MIN_PANE / f, 1 / state.panes.length) : 0;
    }
    function equalize() {
      state.widths = state.panes.map(function () { return 1 / state.panes.length; });
    }
    function normalize() {
      var total = state.widths.reduce(function (a, b) { return a + b; }, 0) || 1;
      state.widths = state.widths.map(function (w) { return w / total; });
      var mf = minFrac() - 1e-6;
      if (state.widths.some(function (w) { return w < mf; })) equalize();
    }

    /* Tabs */
    function updateTabs() {
      tabs.forEach(function (b, i) {
        var r = REPOS[i];
        var pi = state.panes.indexOf(r.id);
        var visible = pi !== -1;
        var active = pi === state.active;
        b.classList.toggle('is-visible', visible);
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
        if (visible) b.setAttribute('aria-controls', 'mock-pane-' + pi);
        else b.removeAttribute('aria-controls');
        b.tabIndex = i === state.focusTab ? 0 : -1;
        var n = r.files.length;
        var html = n
          ? '<span class="mtab-count' + (r.bump ? ' is-bumped' : '') + '">' + n + '<span class="sr-only"> changed ' + (n === 1 ? 'file' : 'files') + '</span></span>'
          : '<span class="sr-only">, no changes</span>';
        html += visible
          ? '<span class="mtab-live" title="Watched: shown in a pane"><span class="sr-only">, watched</span></span>'
          : '<span class="mtab-poll' + (r.polling ? ' is-polling' : '') + '" title="Checked in the background"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/></svg><span class="sr-only">, ' + (r.polling ? 'checking now' : 'checked in the background') + '</span></span>';
        b.querySelector('.mtab-badges').innerHTML = html;
        r.bump = false;
      });
    }

    /* Panes */
    function fileButton(f, i, current, fresh) {
      var slash = f.path.lastIndexOf('/');
      var base = slash === -1 ? f.path : f.path.slice(slash + 1);
      var dir = slash === -1 ? '' : f.path.slice(0, slash);
      var kind = f.st === 'A' ? 'Added' : 'Modified';
      return '<li><button type="button" class="file' + (fresh ? ' is-new' : '') + '" data-file="' + i + '"' + (current ? ' aria-current="true"' : '') + '>' +
        '<span class="fst fst-' + f.st.toLowerCase() + '"><span aria-hidden="true">' + f.st + '</span><span class="sr-only">' + kind + ': </span></span>' +
        '<span class="fname">' + esc(base) + '</span><span class="fdir">' + esc(dir) + '</span></button></li>';
    }
    function diffHTML(f) {
      var h = '<div class="diff"><p class="diff-file">' + esc(f.path) + '</p>' +
        '<div class="dl dl-hunk"><span class="dn" aria-hidden="true"></span><span class="dn" aria-hidden="true"></span><span class="ds"></span><code>' + esc(f.hunk) + '</code></div>';
      f.lines.forEach(function (l) {
        var cls = l[0] === '+' ? ' dl-add' : l[0] === '-' ? ' dl-del' : '';
        var sign = l[0] === '+' ? '<span aria-hidden="true">+</span><span class="sr-only">added: </span>'
          : l[0] === '-' ? '<span aria-hidden="true">-</span><span class="sr-only">removed: </span>' : '';
        h += '<div class="dl' + cls + '"><span class="dn" aria-hidden="true">' + l[1] + '</span><span class="dn" aria-hidden="true">' + l[2] + '</span>' +
          '<span class="ds">' + sign + '</span><code>' + esc(l[3]) + '</code></div>';
      });
      return h + '</div>';
    }
    function bodyHTML(r) {
      if (!r.files.length) {
        return '<div class="empty"><strong>No local changes</strong>Edits you save in a terminal or editor show up here.</div>';
      }
      if (r.sel >= r.files.length) r.sel = 0;
      var h = '<p class="changes-title">' + r.files.length + ' changed ' + (r.files.length === 1 ? 'file' : 'files') + '</p><ul class="changes">';
      r.files.forEach(function (f, i) { h += fileButton(f, i, i === r.sel, f === r.fresh); });
      return h + '</ul>' + diffHTML(r.files[r.sel]);
    }
    function paneEl(id, i, entering) {
      var r = byId[id];
      var p = doc.createElement('section');
      p.className = 'pane' + (i === state.active ? ' is-active' : '') + (entering ? ' is-entering' : '');
      p.id = 'mock-pane-' + i;
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-label', 'Pane ' + (i + 1) + ': ' + r.name);
      p.setAttribute('data-pane', String(i));
      var close = state.panes.length > 1
        ? '<button type="button" class="pane-close" data-close="' + i + '" aria-label="Close pane ' + (i + 1) + ', ' + esc(r.name) + '">' + icon('g-x') + '</button>'
        : '';
      p.innerHTML =
        '<div class="pane-head"><span class="pane-repo">' + esc(r.name) + '</span>' +
        '<span class="pane-branch">' + icon('g-branch') + '<span class="pane-branch-name">' + esc(r.branch) + '</span></span>' +
        '<span class="pane-live" title="Watching the working tree">Live</span>' + close + '</div>' +
        '<div class="pane-body">' + bodyHTML(r) + '</div>';
      return p;
    }
    function splitterEl(k) {
      var s = doc.createElement('div');
      s.className = 'splitter';
      s.tabIndex = 0;
      s.setAttribute('role', 'separator');
      s.setAttribute('aria-orientation', 'vertical');
      s.setAttribute('aria-controls', 'mock-pane-' + k);
      s.setAttribute('aria-label', 'Resize panes ' + (k + 1) + ' and ' + (k + 2));
      s.setAttribute('data-split', String(k));
      return s;
    }
    function renderPanes(entering) {
      panesEl.innerHTML = '';
      state.panes.forEach(function (id, i) {
        if (i > 0) panesEl.appendChild(splitterEl(i - 1));
        panesEl.appendChild(paneEl(id, i, i === entering));
      });
      REPOS.forEach(function (r) { r.fresh = null; });
      applyWidths();
      updateToolbar();
      updateTabs();
    }
    function applyWidths() {
      panesEl.style.gridTemplateColumns = state.widths.map(function (w) {
        return 'minmax(0, ' + (w * 1000).toFixed(3) + 'fr)';
      }).join(' ' + SPLITTER + 'px ');
      var mf = minFrac();
      var acc = 0;
      Array.prototype.forEach.call(panesEl.querySelectorAll('.splitter'), function (s, k) {
        var before = acc;
        acc += state.widths[k];
        var pair = state.widths[k] + state.widths[k + 1];
        s.setAttribute('aria-valuenow', String(Math.round(acc * 100)));
        s.setAttribute('aria-valuemin', String(Math.round((before + mf) * 100)));
        s.setAttribute('aria-valuemax', String(Math.round((before + pair - mf) * 100)));
        s.setAttribute('aria-valuetext',
          byId[state.panes[k]].name + ' ' + Math.round(state.widths[k] * 100) + '%, ' +
          byId[state.panes[k + 1]].name + ' ' + Math.round(state.widths[k + 1] * 100) + '%');
      });
    }
    function moveSplitter(k, boundary) {
      var before = 0;
      for (var i = 0; i < k; i++) before += state.widths[i];
      var pair = state.widths[k] + state.widths[k + 1];
      var mf = minFrac();
      var left = Math.min(Math.max(boundary - before, mf), pair - mf);
      state.widths[k] = left;
      state.widths[k + 1] = pair - left;
      applyWidths();
    }
    function updateToolbar() {
      var max = maxPanes();
      var n = state.panes.length;
      var can = n < max;
      splitBtn.setAttribute('aria-disabled', String(!can));
      if (can) splitBtn.removeAttribute('aria-describedby');
      else splitBtn.setAttribute('aria-describedby', 'mock-split-reason');
      reasonEl.hidden = can;
      reasonEl.textContent = n >= MAX_PANES
        ? 'Three panes is the limit. Close one to open another.'
        : 'No room for another pane at this width. A wider window fits up to three.';
      infoEl.textContent = n + ' of ' + MAX_PANES + ' panes';
    }
    function setActive(i) {
      if (i === state.active || i < 0 || i >= state.panes.length) return;
      state.active = i;
      Array.prototype.forEach.call(panesEl.querySelectorAll('.pane'), function (p, j) {
        p.classList.toggle('is-active', j === i);
      });
      updateTabs();
    }
    function refreshOnOpen(r) {
      // A background tab refreshes fully when it is opened.
      if (r.polling) {
        r.polling = false;
        if (r.pool[0] && r.files.indexOf(r.pool[0]) === -1) { r.files.push(r.pool[0]); r.fresh = r.pool[0]; }
      }
    }
    function open(id) {
      var at = state.panes.indexOf(id);
      if (at !== -1) { setActive(at); return; }
      refreshOnOpen(byId[id]);
      state.panes[state.active] = id;
      renderPanes();
    }
    function split(id) {
      var at = state.panes.indexOf(id);
      if (at !== -1) {
        setActive(at);
        say(byId[id].name + ' is already open in pane ' + (at + 1) + '.');
        return;
      }
      if (state.panes.length >= maxPanes()) {
        open(id);
        say('No room for another pane, so ' + byId[id].name + ' opened in the focused pane.');
        return;
      }
      refreshOnOpen(byId[id]);
      state.parked = [];
      var a = state.active;
      var half = state.widths[a] / 2;
      state.panes.splice(a + 1, 0, id);
      state.widths.splice(a + 1, 0, half);
      state.widths[a] = half;
      state.active = a + 1;
      normalize();
      renderPanes(a + 1);
      say('Opened ' + byId[id].name + ' in a new pane on the right. ' + state.panes.length + ' panes open.');
    }
    function closePane(i) {
      if (state.panes.length < 2) return;
      state.parked = [];
      var name = byId[state.panes[i]].name;
      state.panes.splice(i, 1);
      var w = state.widths.splice(i, 1)[0];
      var neighbour = i > 0 ? i - 1 : 0;
      state.widths[neighbour] += w;
      if (state.active === i) state.active = neighbour;
      else if (state.active > i) state.active -= 1;
      renderPanes();
      var ti = repoIndex(state.panes[state.active]);
      state.focusTab = ti;
      updateTabs();
      tabs[ti].focus();
      say('Closed the pane with ' + name + '.');
    }
    function nextHidden() {
      var start = repoIndex(state.panes[state.active]);
      for (var k = 1; k <= REPOS.length; k++) {
        var r = REPOS[(start + k) % REPOS.length];
        if (state.panes.indexOf(r.id) === -1) return r.id;
      }
      return null;
    }
    // Panes that no longer fit are parked (shown as background tabs) and come back when there is room.
    function fitToWidth() {
      var max = maxPanes();
      if (state.panes.length > max) {
        var moved = [];
        while (state.panes.length > max) {
          var id = state.panes.pop();
          state.widths.pop();
          state.parked.push(id);
          moved.push(byId[id].name);
        }
        if (state.active >= state.panes.length) state.active = state.panes.length - 1;
        normalize();
        renderPanes();
        say('Not enough room at this width: ' + andList(moved) + (moved.length === 1 ? ' moved to a background tab' : ' moved to background tabs') + ' until the window is wider.');
      } else if (state.parked.length && state.panes.length < max) {
        var restored = [];
        while (state.parked.length && state.panes.length < max) {
          var back = state.parked.pop();
          if (state.panes.indexOf(back) !== -1) continue;
          state.panes.push(back);
          state.widths.push(state.widths[state.widths.length - 1] || 1);
          restored.push(byId[back].name);
        }
        normalize();
        renderPanes();
        if (restored.length) say('There is room again: ' + andList(restored) + (restored.length === 1 ? ' is back in its own pane.' : ' are back in their own panes.'));
      } else {
        normalize();
        applyWidths();
        updateToolbar();
      }
    }

    /* Simulated edits */
    function simulate() {
      if (state.edited) {
        if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
        state = freshState();
        if (maxPanes() < 2) { state.panes = ['storefront']; state.widths = [1]; state.parked = ['billing']; }
        editBtn.innerHTML = icon('g-edit') + '<span class="edit-label">Simulate edits</span>';
        renderPanes();
        say('The demo is back to its first state.');
        return;
      }
      state.edited = true;
      var now = [];
      var later = [];
      REPOS.forEach(function (r) {
        var f = r.pool[0];
        if (!f) return;
        if (state.panes.indexOf(r.id) !== -1) {
          r.files.push(f);
          r.fresh = f;
          now.push(r.name);
        } else {
          r.polling = true;
          later.push(r);
        }
      });
      renderPanes();
      editBtn.innerHTML = icon('g-reset') + '<span class="edit-label">Reset the demo</span>';
      var msg = 'Saved one file in every repository. ' + andList(now) + (now.length === 1 ? ' is' : ' are') + ' shown in a pane, so updated at once.';
      if (later.length) {
        msg += ' ' + andList(later.map(function (r) { return r.name; })) + ' will update at the next background check (about every 60 seconds in the app, 2 seconds here).';
      }
      say(msg);
      if (!later.length) return;
      pollTimer = setTimeout(function () {
        pollTimer = null;
        var updated = [];
        later.forEach(function (r) {
          if (!r.polling) return; // opened in the meantime: already refreshed
          r.polling = false;
          if (r.files.indexOf(r.pool[0]) === -1) r.files.push(r.pool[0]);
          r.bump = true;
          updated.push(r.name);
        });
        if (!updated.length) return;
        updateTabs();
        say('Background check done: ' + andList(updated) + ' now ' + (updated.length === 1 ? 'shows the new change on its tab.' : 'show the new change on their tabs.'));
      }, POLL_MS);
    }

    /* Events */
    // A status message belongs to the action that caused it: the next action in the mock clears it first.
    function clearStatus(e) {
      if (e.type === 'keydown' && /^(Tab|Shift|Control|Meta|Alt|CapsLock)$/.test(e.key)) return;
      say('');
    }
    mock.addEventListener('pointerdown', clearStatus, true);
    mock.addEventListener('keydown', clearStatus, true);

    toolbar.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b === splitBtn) {
        if (splitBtn.getAttribute('aria-disabled') === 'true') { say(reasonEl.textContent); return; }
        var id = nextHidden();
        if (id) split(id);
      } else if (b === editBtn) {
        simulate();
      }
    });

    tabs.forEach(function (b, i) {
      b.addEventListener('click', function (e) {
        state.focusTab = i;
        var modified = isMac ? e.metaKey : e.ctrlKey;
        if (modified) split(REPOS[i].id);
        else open(REPOS[i].id);
        updateTabs();
      });
      b.addEventListener('keydown', function (e) {
        var k = e.key;
        var n = tabs.length;
        if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'Home' || k === 'End') {
          e.preventDefault();
          var to = k === 'Home' ? 0 : k === 'End' ? n - 1 : (i + (k === 'ArrowRight' ? 1 : -1) + n) % n;
          state.focusTab = to;
          updateTabs();
          tabs[to].focus();
        } else if (k === 'Enter' && (isMac ? e.metaKey : e.ctrlKey)) {
          e.preventDefault();
          state.focusTab = i;
          split(REPOS[i].id);
          updateTabs();
        }
      });
    });

    panesEl.addEventListener('pointerdown', function (e) {
      var p = e.target.closest('.pane');
      if (p) setActive(Number(p.getAttribute('data-pane')));
    });
    panesEl.addEventListener('focusin', function (e) {
      var p = e.target.closest('.pane');
      if (p) setActive(Number(p.getAttribute('data-pane')));
    });
    panesEl.addEventListener('click', function (e) {
      var c = e.target.closest('[data-close]');
      if (c) { closePane(Number(c.getAttribute('data-close'))); return; }
      var f = e.target.closest('[data-file]');
      if (!f) return;
      var p = f.closest('.pane');
      var pi = Number(p.getAttribute('data-pane'));
      var r = byId[state.panes[pi]];
      var fi = Number(f.getAttribute('data-file'));
      if (r.sel === fi) return;
      r.sel = fi;
      p.querySelector('.pane-body').innerHTML = bodyHTML(r);
      var again = p.querySelector('[data-file="' + fi + '"]');
      if (again) again.focus();
    });

    panesEl.addEventListener('keydown', function (e) {
      var s = e.target.closest('.splitter');
      if (!s) return;
      var k = Number(s.getAttribute('data-split'));
      var boundary = 0;
      for (var i = 0; i <= k; i++) boundary += state.widths[i];
      var step = e.shiftKey ? 0.1 : 0.02;
      if (e.key === 'ArrowLeft') moveSplitter(k, boundary - step);
      else if (e.key === 'ArrowRight') moveSplitter(k, boundary + step);
      else if (e.key === 'Home') moveSplitter(k, 0);
      else if (e.key === 'End') moveSplitter(k, 1);
      else return;
      e.preventDefault();
    });

    panesEl.addEventListener('pointerdown', function (e) {
      var s = e.target.closest('.splitter');
      if (!s || e.button !== 0) return;
      e.preventDefault();
      s.focus({ preventScroll: true });
      var k = Number(s.getAttribute('data-split'));
      var rect = panesEl.getBoundingClientRect();
      var fs = frSpace();
      s.classList.add('is-dragging');
      mock.classList.add('is-resizing');
      try { s.setPointerCapture(e.pointerId); } catch (err) { /* capture is best effort */ }
      function move(ev) {
        moveSplitter(k, (ev.clientX - rect.left - k * SPLITTER - SPLITTER / 2) / fs);
      }
      function up() {
        s.classList.remove('is-dragging');
        mock.classList.remove('is-resizing');
        s.removeEventListener('pointermove', move);
        s.removeEventListener('pointerup', up);
        s.removeEventListener('pointercancel', up);
      }
      s.addEventListener('pointermove', move);
      s.addEventListener('pointerup', up);
      s.addEventListener('pointercancel', up);
    });

    // Start with what fits, then follow the window size.
    if (maxPanes() < 2) { state.panes = ['storefront']; state.widths = [1]; state.parked = ['billing']; }
    renderPanes();
    if (window.ResizeObserver) {
      var last = panesEl.clientWidth;
      new ResizeObserver(function () {
        var w = panesEl.clientWidth;
        if (w === last) return;
        last = w;
        fitToWidth();
      }).observe(panesEl);
    }
  }

  function initLabels() {
    Array.prototype.forEach.call(doc.querySelectorAll('[data-mod-click]'), function (el) {
      el.textContent = isMac ? '⌘-click' : 'Ctrl-click';
    });
  }

  function openLinkedGuide() {
    var target = doc.getElementById(window.location.hash.slice(1));
    var guide = target && target.closest('details.guide');
    if (guide) guide.open = true;
  }

  initTheme();
  openLinkedGuide();
  window.addEventListener('hashchange', openLinkedGuide);
  initMenu();
  initCopy();
  initLabels();
  initDemo();
})();
