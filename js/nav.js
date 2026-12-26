/* ==========================================================================
   Acendmax — Navigation shell + shared UI utilities
   Injects the desktop sidebar, mobile header, bottom tab bar and toasts.
   ========================================================================== */
(function (global) {
  'use strict';

  var PAGES = [
    { file: 'index.html', label: 'Today', short: 'Today', icon: 'layout-dashboard' },
    { file: 'face-analyzer.html', label: 'Face Analyzer', short: 'Scan', icon: 'scan-face' },
    { file: 'softmaxxing.html', label: 'Softmaxxing', short: 'Glow', icon: 'sparkles' },
    { file: 'nutrition.html', label: 'Nutrition', short: 'Food', icon: 'apple' },
    { file: 'health.html', label: 'Health and data', short: 'Health', icon: 'heart-pulse' },
    { file: 'settings.html', label: 'Settings', short: 'Settings', icon: 'settings' }
  ];

  function icon(name) { return '<i data-lucide="' + name + '"></i>'; }

  function currentPage() {
    var last = '';
    try { last = decodeURIComponent(global.location.pathname.split('/').pop() || ''); } catch (e) { last = ''; }
    last = last.toLowerCase();
    if (!last || last === '' || last.charAt(last.length - 1) === '/') return 'index.html';
    if (last.indexOf('.') === -1) return 'index.html';
    return last;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function fmtInt(value) {
    var n = Number(value);
    if (!isFinite(n)) return '0';
    try { return new Intl.NumberFormat().format(Math.round(n)); }
    catch (e) { return String(Math.round(n)); }
  }

  function clampPct(value) {
    var n = Number(value);
    if (!isFinite(n)) return 0;
    return Math.max(0, Math.min(100, n));
  }

  function paintRange(el) {
    if (!el || el.type !== 'range') return;
    var min = Number(el.min || 0);
    var max = Number(el.max || 100);
    var value = Number(el.value || 0);
    var pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--range-pct', clampPct(pct) + '%');
  }

  function initRanges() {
    Array.prototype.forEach.call(document.querySelectorAll('input[type="range"]'), paintRange);
  }

  function refreshIcons() {
    try {
      if (global.lucide && typeof global.lucide.createIcons === 'function') {
        global.lucide.createIcons({ attrs: { 'stroke-width': 1.8 } });
      }
    } catch (e) { /* icons are decorative */ }
  }

  /* ---------- toast ---------- */
  var toastRoot;
  function toast(message, type, title) {
    if (!toastRoot) toastRoot = document.getElementById('toastRoot');
    if (!toastRoot) return;
    type = ['success', 'error', 'info', 'warn'].indexOf(type) >= 0 ? type : 'success';
    var icons = { success: 'check-circle-2', error: 'alert-circle', info: 'info', warn: 'alert-triangle' };
    var titles = { success: 'Saved', error: 'Something went wrong', info: 'Heads up', warn: 'Check this' };
    while (toastRoot.children.length >= 4) toastRoot.removeChild(toastRoot.firstElementChild);
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.setAttribute('role', 'status');
    el.innerHTML =
      '<span class="toast-icon">' + icon(icons[type]) + '</span>' +
      '<div style="min-width:0"><div class="toast-title">' + escapeHtml(title || titles[type]) + '</div>' +
      '<div class="toast-msg">' + escapeHtml(message || '') + '</div></div>' +
      '<div class="toast-bar"></div>';
    toastRoot.appendChild(el);
    refreshIcons();
    var timer = global.setTimeout(remove, 3800);
    function remove() {
      global.clearTimeout(timer);
      if (!el.parentNode) return;
      el.classList.add('is-out');
      global.setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }
    el.addEventListener('click', remove);
  }

  /* ---------- confirmation modal ---------- */
  function confirmDialog(options) {
    options = options || {};
    return new Promise(function (resolve) {
      var previousFocus = document.activeElement;
      var wrap = document.createElement('div');
      wrap.className = 'modal';
      wrap.setAttribute('role', 'presentation');
      wrap.innerHTML =
        '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="uiConfirmTitle">' +
        '<div class="modal-head"><div>' +
        '<div class="modal-icon' + (options.danger === false ? ' is-info' : '') + '">' + icon(options.danger === false ? 'info' : 'alert-triangle') + '</div>' +
        '<h2 class="modal-title" id="uiConfirmTitle">' + escapeHtml(options.title || 'Are you sure?') + '</h2>' +
        '<p class="modal-desc">' + escapeHtml(options.message || '') + '</p></div>' +
        '<button class="modal-close" type="button" data-ui-cancel aria-label="Close">' + icon('x') + '</button></div>' +
        '<div class="modal-actions">' +
        '<button class="btn btn-outline" type="button" data-ui-cancel>' + escapeHtml(options.cancelText || 'Cancel') + '</button>' +
        '<button class="btn ' + (options.danger === false ? 'btn-primary' : 'btn-danger') + '" type="button" data-ui-confirm>' + escapeHtml(options.confirmText || 'Confirm') + '</button>' +
        '</div></div>';
      document.body.appendChild(wrap);
      refreshIcons();
      var okay = wrap.querySelector('[data-ui-confirm]');
      var cancelled = wrap.querySelectorAll('[data-ui-cancel]');
      var settled = false;
      function finish(value) {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey);
        wrap.remove();
        if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
        resolve(value);
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        if (e.key === 'Tab') {
          var focusables = wrap.querySelectorAll('button');
          if (!focusables.length) return;
          var first = focusables[0];
          var last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }
      Array.prototype.forEach.call(cancelled, function (btn) {
        btn.addEventListener('click', function () { finish(false); });
      });
      okay.addEventListener('click', function () { finish(true); });
      wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) finish(false); });
      document.addEventListener('keydown', onKey);
      okay.focus();
    });
  }

  /* ---------- page modals ---------- */
  function openModal(id) {
    var modal = typeof id === 'string' ? document.getElementById(id) : id;
    if (!modal) return;
    modal.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    var focusable = modal.querySelector('[data-autofocus], input, select, textarea, button');
    if (focusable) global.setTimeout(function () { focusable.focus(); }, 30);
  }
  function closeModal(id) {
    var modal = typeof id === 'string' ? document.getElementById(id) : id;
    if (!modal) return;
    modal.hidden = true;
    if (!document.querySelector('.modal:not([hidden])')) document.documentElement.style.overflow = '';
  }

  /* ---------- export ---------- */
  function exportBackup() {
    if (!global.AppStore) { toast('The data engine did not load.', 'error'); return; }
    var result = global.AppStore.downloadBackup();
    if (result && result.ok) toast('All logs, scans, and settings downloaded as JSON.', 'success', 'Backup exported');
    else toast((result && result.error) || 'Export failed.', 'error');
  }

  /* ---------- nav render ---------- */
  function pageLinksMarkup(mobile) {
    var active = currentPage();
    return PAGES.map(function (p) {
      var isActive = active === p.file || (active === 'index.html' && p.file === 'index.html');
      if (mobile) {
        return '<a class="mobile-tab' + (isActive ? ' active' : '') + '" href="./' + p.file + '"' +
          (isActive ? ' aria-current="page"' : '') + '>' + icon(p.icon) +
          '<span>' + escapeHtml(p.short) + '</span></a>';
      }
      return '<a class="nav-item' + (isActive ? ' active' : '') + '" href="./' + p.file + '"' +
        (isActive ? ' aria-current="page"' : '') + '>' + icon(p.icon) +
        '<span>' + escapeHtml(p.label) + '</span></a>';
    }).join('');
  }

  function injectShell() {
    var main = document.querySelector('main.app-main');
    if (!main) return;
    if (!main.id) main.id = 'mainContent';
    if (document.getElementById('appSidebar')) return;

    var shell =
      '<a class="skip-link" href="#' + main.id + '">Skip to main content</a>' +
      '<aside class="app-sidebar" id="appSidebar" aria-label="Primary navigation">' +
        '<a class="brand" href="./index.html" aria-label="Acendmax home">' +
          '<span class="brand-mark" aria-hidden="true">A</span>' +
          '<span><span class="brand-name">Acendmax</span><span class="brand-sub">Personal aesthetic system</span></span>' +
        '</a>' +
        '<div class="sidebar-streak" title="Consecutive days at 80%+ habits and hydration">' +
          '<span class="flame-wrap">' + icon('flame') + '</span>' +
          '<div><div class="streak-value"><span data-streak-count>0</span> day<span data-streak-plural></span></div>' +
          '<div class="streak-label">Consecutive days</div></div>' +
        '</div>' +
        '<div class="sidebar-label">Your workspace</div>' +
        '<nav class="sidebar-nav">' + pageLinksMarkup(false) + '</nav>' +
        '<div class="sidebar-spacer"></div>' +
        '<div class="sidebar-mini">' +
          '<div class="sidebar-mini-head"><span>Today</span><b data-mini-habits>0/12</b></div>' +
          '<div class="mini-track"><div class="mini-fill" data-mini-habit-bar style="width:0%"></div></div>' +
          '<div class="mini-row"><span>Water</span><b data-mini-water>0%</b></div>' +
          '<div class="mini-row"><span>Calories</span><b data-mini-calories>0</b></div>' +
        '</div>' +
        '<div class="sidebar-foot">' +
          '<button class="export-btn" type="button" data-export-backup>' + icon('download') + ' Export data</button>' +
          '<div class="privacy-chip">' + icon('shield-check') + ' Stored in this browser</div>' +
        '</div>' +
      '</aside>' +
      '<header class="mobile-topbar">' +
        '<a class="mobile-brand" href="./index.html" aria-label="Acendmax home">' +
          '<span class="brand-mark" aria-hidden="true">A</span>' +
          '<span class="brand-name">Acendmax</span>' +
        '</a>' +
        '<span class="mobile-streak" title="Current streak">' + icon('flame') +
          '<span class="num" data-streak-count>0</span><span style="font-size:10px;opacity:.7">d</span></span>' +
      '</header>' +
      '<nav class="mobile-tabbar" aria-label="Mobile navigation">' + pageLinksMarkup(true) + '</nav>' +
      '<div id="toastRoot" aria-live="polite" aria-atomic="false"></div>';

    document.body.insertAdjacentHTML('afterbegin', shell);
    refreshIcons();

    document.addEventListener('click', function (e) {
      var exportBtn = e.target.closest('[data-export-backup], [data-export]');
      if (exportBtn) { e.preventDefault(); exportBackup(); return; }
      var opener = e.target.closest('[data-modal-open]');
      if (opener) { e.preventDefault(); openModal(opener.getAttribute('data-modal-open')); return; }
      var closer = e.target.closest('[data-modal-close]');
      if (closer) { e.preventDefault(); closeModal(closer.closest('.modal')); return; }
      var modal = e.target.classList && e.target.classList.contains('modal') ? e.target : null;
      if (modal) closeModal(modal);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var modals = document.querySelectorAll('.modal:not([hidden])');
        if (modals.length) closeModal(modals[modals.length - 1]);
      }
    });
  }

  /* ---------- live update ---------- */
  function refreshNav() {
    if (!global.AppStore) return;
    var summary;
    try { summary = global.AppStore.summary(); } catch (e) { return; }
    var streak = summary.streak || { current: 0 };
    Array.prototype.forEach.call(document.querySelectorAll('[data-streak-count]'), function (el) {
      el.textContent = String(streak.current || 0);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-streak-plural]'), function (el) {
      el.textContent = (streak.current || 0) === 1 ? '' : 's';
    });
    setText('[data-mini-habits]', summary.habitsDone + '/' + summary.habitsTotal);
    setWidth('[data-mini-habit-bar]', summary.habitPct);
    setText('[data-mini-water]', Math.round(summary.waterPct) + '%');
    setText('[data-mini-calories]', fmtInt(summary.calories));
  }
  function setText(selector, value) {
    Array.prototype.forEach.call(document.querySelectorAll(selector), function (el) { el.textContent = value; });
  }
  function setWidth(selector, pct) {
    Array.prototype.forEach.call(document.querySelectorAll(selector), function (el) {
      el.style.width = clampPct(pct) + '%';
    });
  }

  function init() {
    if (global.AppStore && typeof global.AppStore.needsOnboarding === 'function' && global.AppStore.needsOnboarding()) {
      global.location.replace('./onboarding.html');
      return;
    }
    injectShell();
    initRanges();
    document.addEventListener('input', function (e) {
      if (e.target && e.target.type === 'range') paintRange(e.target);
    });
    refreshNav();
    if (global.AppStore) {
      global.AppStore.subscribe(function (detail) {
        refreshNav();
        if (detail && detail.type === 'storage-warning') {
          toast('Oldest scan preview was removed because browser storage is full.', 'warn', 'Storage trimmed');
        }
      });
    }
  }

  global.UI = {
    toast: toast,
    confirm: confirmDialog,
    openModal: openModal,
    closeModal: closeModal,
    refreshIcons: refreshIcons,
    escapeHtml: escapeHtml,
    fmtInt: fmtInt,
    clampPct: clampPct,
    exportBackup: exportBackup,
    paintRange: paintRange,
    currentPage: currentPage
  };
  global.AcendNav = { refresh: refreshNav, pages: PAGES };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
