/* core/nav.js — moving between the app's screens.
 *
 * Home, Live TV, VOD, Catch-up and the player are screens of one page,
 * index.html (js/shell.js runs them). Opening one the first time loads its markup, styles
 * and scripts into that page; after that it stays loaded but hidden, so going
 * back to it is instant and it is where it was left. Each screen's code still
 * runs once, as it did when every screen was a page of its own, and reacts to
 * being left or shown again through the hooks below.
 *
 * The player is opened with the title to play in its address, as the page
 * was, and BACK takes it to the screen it was opened from. It plays each title
 * on fresh copies of its elements and hands the TV's video decoder back when
 * it is left (js/player-vod.js). From a page of its own — VOD's page, say — it
 * is a page too. Settings stays a page: it changes things every screen has
 * already read, so leaving it reloads the app.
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
        catchup: 'pages/catchup.html',
        player: 'pages/player.html'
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
    var seen = {}, waiting = {};           // screens shown at least once, and what waits for that

    function screenOf(page) {
        for (var name in SCREENS) if (SCREENS[name] === page) return name;
        return null;
    }

    /* The screen in front: the shell's in index.html, otherwise the page's own
       (null on Settings). */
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
        var cut = target.search(/[?#]/);
        var screen = screenOf(cut < 0 ? target : target.slice(0, cut));
        if (screen && keep) {
            /* The player's address carries the title to play. */
            if (host) { host.show(screen, { query: screen === 'player' && cut >= 0 ? target.slice(cut) : '' }); return; }
            /* From the player or Settings, back into index.html at that screen —
               but the player from a page of its own is a page too. */
            if (screen !== 'player') {
                load(root + 'index.html' + (screen === 'home' ? '' : '#' + screen), opts && opts.replace);
                return;
            }
        }
        load(root + target, opts && opts.replace);
    }

    /* Leaves the player: in index.html, for the screen it was opened from; on a
       page of its own, back through history, or to `url` with none. */
    function back(url) {
        if (host) { host.back(); return; }
        if (history.length > 1) history.back();
        else go(url);
    }

    /* The address screen `name` was opened with — the player's title — or, on
       a page of its own, the page's. */
    function query(name) { return host ? host.query(name) : location.search; }

    function on(type, name, fn) { (hooks[type][name] = hooks[type][name] || []).push(fn); }

    /* Called by the shell. A hook that throws is reported like any other
       error and doesn't stop the rest. */
    function run(type, name) {
        (hooks[type][name] || []).forEach(function (fn) {
            try { fn(); } catch (err) { setTimeout(function () { throw err; }, 0); }
        });
    }

    /* Whether screen `name` has been in front at all in this document. A
       screen can load without being shown — in the background from Home, or
       left before its code arrived — and its downloads wait until the user
       actually opens it. Always true on a page of its own. */
    function wasShown(name) { return host ? !!seen[name] : true; }
    function whenShown(name, fn) {
        if (wasShown(name)) { fn(); return; }
        (waiting[name] = waiting[name] || []).push(fn);
    }
    function markShown(name) {
        if (seen[name]) return;
        seen[name] = true;
        var fns = waiting[name] || [];
        delete waiting[name];
        fns.forEach(function (fn) { setTimeout(fn, 0); });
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
        back: back,
        query: query,
        /* Whether this document is index.html running the screens. */
        hosted: function () { return !!host; },
        current: current,
        active: active,
        shown: shown,
        /* fn runs when screen `name` is shown again, or hidden. */
        onEnter: function (name, fn) { on('enter', name, fn); },
        onLeave: function (name, fn) { on('leave', name, fn); },
        /* Whether screen `name` has been in front yet; fn runs now if it has,
           otherwise the first time it is. */
        wasShown: wasShown,
        whenShown: whenShown,
        /* For js/shell.js. */
        setHost: function (h) { host = h; markShown(h.current()); },
        markShown: markShown,
        run: run
    };
}());
