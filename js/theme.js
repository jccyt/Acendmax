/* ==========================================================================
   Acendmax — Theme boot
   Loaded synchronously in <head> on every page so the saved light/dark choice
   applies before first paint. Reads the theme from the local app state.
   ========================================================================== */
(function (global) {
  'use strict';

  var KEY = 'acendmax_appData_v1';
  var META_LIGHT = '#191d18';
  var META_DARK = '#0b0f0b';

  function normalize(mode) { return mode === 'dark' ? 'dark' : 'light'; }

  function readStored() {
    try {
      var text = global.localStorage.getItem(KEY);
      if (!text) return 'light';
      var parsed = JSON.parse(text);
      var mode = parsed && parsed.settings && parsed.settings.theme;
      return mode === 'dark' ? 'dark' : 'light';
    } catch (e) {
      return 'light';
    }
  }

  function apply(mode) {
    mode = normalize(mode);
    var root = document.documentElement;
    if (root) root.setAttribute('data-theme', mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', mode === 'dark' ? META_DARK : META_LIGHT);
    return mode;
  }

  function get() { return normalize(document.documentElement.getAttribute('data-theme')); }

  function set(mode) {
    mode = apply(mode);
    if (global.AppStore && typeof global.AppStore.updateSettings === 'function') {
      global.AppStore.updateSettings({ theme: mode });
    } else {
      try {
        var text = global.localStorage.getItem(KEY);
        var parsed = text ? JSON.parse(text) : null;
        if (parsed && typeof parsed === 'object') {
          parsed.settings = Object.assign({}, parsed.settings || {}, { theme: mode });
          global.localStorage.setItem(KEY, JSON.stringify(parsed));
        }
      } catch (e) { /* storage blocked or not created yet */ }
    }
    return mode;
  }

  function toggle() { return set(get() === 'dark' ? 'light' : 'dark'); }

  apply(readStored());

  global.addEventListener('storage', function (e) {
    if (e.key === KEY || e.key === null) apply(readStored());
  });
  global.addEventListener('acendmax:change', function (e) {
    var detail = e && e.detail;
    if (detail && detail.type === 'settings' && global.AppStore) {
      var state = global.AppStore.get();
      apply(state && state.settings ? state.settings.theme : 'light');
    }
  });

  global.AppTheme = { get: get, set: set, toggle: toggle, apply: apply };
})(window);
