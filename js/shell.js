// Page shell: light/dark theme toggle and Dashboard / Guide tabs.
// Classic script loaded in <head> so the saved theme applies before first paint.
(function () {
  'use strict';
  var THEME_KEY = 'uae-dividend-dashboard:theme';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function savedTheme() {
    try { return localStorage.getItem(THEME_KEY); } catch (e) { return null; }
  }
  function currentTheme() {
    var t = root.getAttribute('data-theme');
    if (t === 'light' || t === 'dark') return t;
    return media && media.matches ? 'dark' : 'light';
  }
  function applyTheme(t) {
    if (t === 'light' || t === 'dark') root.setAttribute('data-theme', t);
    else root.removeAttribute('data-theme');
  }

  // No saved choice = follow the system setting (prefers-color-scheme).
  applyTheme(savedTheme());

  function syncThemeButton() {
    var btn = document.getElementById('theme-toggle');
    if (!btn) return;
    var dark = currentTheme() === 'dark';
    btn.setAttribute('aria-pressed', String(dark));
    btn.querySelector('.theme-icon').textContent = dark ? '☾' : '☀';
    btn.title = dark ? 'Dark theme on: click for light' : 'Light theme on: click for dark';
  }

  // ---- Tabs ---------------------------------------------------------------
  var TABS = ['dashboard', 'guide'];

  function showTab(name, focus) {
    if (TABS.indexOf(name) < 0) name = 'dashboard';
    TABS.forEach(function (t) {
      var tab = document.getElementById('tab-' + t);
      var panel = document.getElementById('panel-' + t);
      var on = t === name;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      panel.hidden = !on;
      if (on && focus) tab.focus();
    });
    if (name === 'guide' && location.hash !== '#guide') {
      history.replaceState(null, '', '#guide');
    } else if (name !== 'guide' && location.hash === '#guide') {
      history.replaceState(null, '', location.pathname + location.search);
    }
    // Charts measure their container; let them redraw when the dashboard becomes visible.
    if (name === 'dashboard') window.dispatchEvent(new Event('dashboard-shown'));
  }
  window.showTab = showTab;

  document.addEventListener('DOMContentLoaded', function () {
    syncThemeButton();
    document.getElementById('theme-toggle').addEventListener('click', function () {
      var next = currentTheme() === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* storage unavailable */ }
      syncThemeButton();
    });
    if (media && media.addEventListener) {
      media.addEventListener('change', function () { if (!savedTheme()) syncThemeButton(); });
    }

    TABS.forEach(function (t, i) {
      var tab = document.getElementById('tab-' + t);
      tab.addEventListener('click', function () { showTab(t, false); });
      tab.addEventListener('keydown', function (e) {
        var j = null;
        if (e.key === 'ArrowRight') j = (i + 1) % TABS.length;
        else if (e.key === 'ArrowLeft') j = (i - 1 + TABS.length) % TABS.length;
        else if (e.key === 'Home') j = 0;
        else if (e.key === 'End') j = TABS.length - 1;
        if (j !== null) { e.preventDefault(); showTab(TABS[j], true); }
      });
    });
    // Links like <a data-goto="dashboard" href="#...">
    document.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('[data-goto]') : null;
      if (!a) return;
      e.preventDefault();
      showTab(a.getAttribute('data-goto'), false);
      var target = a.getAttribute('href');
      if (target && target.charAt(0) === '#' && target.length > 1) {
        var el = document.getElementById(target.slice(1));
        if (el) {
          if (el.tagName === 'DETAILS') el.open = true;
          el.scrollIntoView({ block: 'start' });
        }
      } else {
        window.scrollTo(0, 0);
      }
    });
    showTab(location.hash === '#guide' || location.hash.indexOf('#g-') === 0 ? 'guide' : 'dashboard', false);
  });
})();
