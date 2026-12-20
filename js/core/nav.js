/* core/nav.js — moving between the app's screens.
 *
 * Home, Live TV, VOD and Catch-up are screens of one page, index.html
 * (js/shell.js runs them). Opening one the first time loads its markup, styles
 * and scripts into that page; after that it stays loaded but hidden, so going
 * back to it is instant and it is where it was left. Each screen's code still
 * runs once, as it did when every screen was a page of its own, and reacts to
 * being left or shown again through the hooks below.
 *
 * The player and Settings stay pages of their own. The player assumes one
 * title per page load all through its subtitle and episode code, and a fresh
 * page is also the surest way to hand the TV's video decoder back. Settings
 * changes things every screen has already read, so leaving it reloads the app.
 *
 * Each screen is still a page of its own too (pages/livetv.html…): the tests
 * open them directly, and with "Screens: load each time" in Settings → Display
 * the app goes back to moving between pages.
 *
 * Every link in the app goes through Nav.go(), written relative to the page
 * the calling code belongs to — exactly the URL it used to put in
 * location.href.
 */
var Nav = (function () {
    'use strict';

    /* The screens index.html can show, and the page each one also is. */
    var SCREENS = {
        home: 'index.html',
        livetv: 'pages/livetv.html',
        vod: 'pages/vod.html',
        catchup: 'pages/catchup.html'
    };

    /* "0" turns the single page off: Settings → Display → Screens. */
    var KEEP_KEY = 'iptv_keep_screens';
    var keep = true;
    try { keep = localStorage.getItem(KEEP_KEY) !== '0'; } catch (e) { /* no storage: keep the default */ }

    var path = location.pathname || '';
    var inPages = /\/pages\/[^/]*$/.test(path);
    /* This document, from the app's root, and the way back to that root. */
    var here = (inPages ? 'pages/' : '') + (path.split('/').pop() || 'index.html');
    var root = inPages ? '../' : '';

    var host = null;                       // js/shell.js, in index.html only
    var hooks = { enter: {}, leave: {} };

    function screenOf(page) {
        for (var name in SCREENS) if (SCREENS[name] === page) return name;
        return null;
    }

    /* The screen in front: the shell's in index.html, otherwise the page's own
       (null on the player and Settings). */
    function current() { return host ? host.current() : screenOf(here); }
    function active(name) { return current() === name; }

    /* url relative to the page `from` (both from the app root), as a path
       from the root: ("pages/vod.html", "../pages/player.html?t=1") →
       "pages/player.html?t=1". */
    function resolve(from, url) {
        var tail = '', cut = url.search(/[?#]/);
        if (cut >= 0) { tail = url.slice(cut); url = url.slice(0, cut); }
        var parts = from.split('/');
        parts.pop();
        url.split('/').forEach(function (seg) {
            if (seg === '..') parts.pop();
            else if (seg && seg !== '.') parts.push(seg);
        });
        return parts.join('/') + tail;
    }

    function load(href, replace) {
        if (replace) location.replace(href);
        else location.href = href;
    }

    /* Go to `url`. opts.replace: replace this history entry, as
       location.replace() did. */
    function go(url, opts) {
        var target = resolve(host ? SCREENS[host.current()] : here, url);
        var screen = screenOf(target.split(/[?#]/)[0]);
        if (screen && keep) {
            if (host) { host.show(screen); return; }
            /* From the player or Settings, back into index.html at that screen. */
            load(root + 'index.html' + (screen === 'home' ? '' : '#' + screen), opts && opts.replace);
            return;
        }
        load(root + target, opts && opts.replace);
    }

    function on(type, name, fn) { (hooks[type][name] = hooks[type][name] || []).push(fn); }

    /* Called by the shell. A hook that throws is reported like any other
       error and doesn't stop the rest. */
    function run(type, name) {
        (hooks[type][name] || []).forEach(function (fn) {
            try { fn(); } catch (err) { setTimeout(function () { throw err; }, 0); }
        });
    }

    /* Whether `el` belongs to the screen in front, as far as screens go: not
       inside a hidden one. Always true on a page of its own. */
    function shown(el) {
        for (; el && el.classList; el = el.parentNode) {
            if (el.classList.contains('screen-off')) return false;
        }
        return true;
    }

    return {
        SCREENS: SCREENS,
        KEEP_KEY: KEEP_KEY,
        root: root,
        /* Whether index.html runs the screens as one page (Settings → Display). */
        keep: keep,
        go: go,
        current: current,
        active: active,
        shown: shown,
        /* fn runs when screen `name` is shown again, or hidden. */
        onEnter: function (name, fn) { on('enter', name, fn); },
        onLeave: function (name, fn) { on('leave', name, fn); },
        /* For js/shell.js. */
        setHost: function (h) { host = h; },
        run: run
    };
}());
