/* shell.js — runs index.html as the app's single page, showing Home, Live TV,
 * VOD or Catch-up (core/nav.js explains what stays a page of its own).
 *
 * The first visit to a screen loads dist/bundles/screen-<name>.js, which
 * tools/build-bundles.js makes from the screen's own page: its markup, its
 * styles and its script bundles. The styles go into <head> and the markup into
 * <body>, where the page had it; then the bundles this page hasn't run yet run
 * in order. So the screen's code starts exactly as it did on its own page.
 *
 * Leaving a screen hides it rather than removing it: its elements get
 * .screen-off (display:none), its stylesheets are disabled and its classes on
 * <body> are put aside. Whatever it added to <body> while in front counts as
 * its own. The elements stay in the document so that work still in flight — a
 * channel list arriving, a guide request — finds them where it expects; only
 * the screen in front is visible, has its styles and takes keys (Nav.active).
 */
var Shell = (function () {
    'use strict';
    if (!Nav.keep) return null;

    var BUNDLES = 'dist/bundles/';
    var TIMING_KEY = (window.UIScale && UIScale.TIMING_KEY) || 'iptv_page_timings';

    var screens = {};     // name → { nodes, css, body, ready }
    var specs = {};       // name → what screen-<name>.js defined
    var ran = {};         // script → true once this page has run it or queued it
    var styles = {};      // href → <link>
    var current = 'home';

    function now() { return Date.now(); }
    function nextFrame(fn) {
        if (window.requestAnimationFrame) requestAnimationFrame(function () { setTimeout(fn, 0); });
        else setTimeout(fn, 16);
    }

    /* ── Elements ──────────────────────────────────────────────────────────── */

    function isScript(node) { return /^(SCRIPT|LINK|STYLE|TEMPLATE)$/.test(node.nodeName); }

    /* <body>'s elements that are no screen's yet. */
    function unclaimed() {
        var out = [];
        for (var n = document.body.firstElementChild; n; n = n.nextElementSibling) {
            if (!n.__screen && !isScript(n)) out.push(n);
        }
        return out;
    }

    function claim(s, nodes) {
        nodes.forEach(function (n) { n.__screen = s.name; s.nodes.push(n); });
    }

    /* ── Styles ────────────────────────────────────────────────────────────── */

    /* A screen's styles come as text in its screen-<name>.js, and go into
       <style> elements: a <style>'s sheet exists the moment it is in the
       document, so it is switched off before anything is drawn with it, and it
       stays off. A <link> can't be kept off on every engine. Chromium 38 builds
       a loaded sheet anew when its media changes, and the new one is on; the
       current engines drop a disabled <link>'s sheet and fetch it again when it
       is enabled, so for a moment the screen shown again has no styles — and
       Live TV, measuring its list then, took it to be as tall as every row and
       drew all 5000. */
    function addStyles(list) {
        list.forEach(function (css) {
            if (styles[css.href]) return;
            var el = document.createElement('style');
            el.setAttribute('data-href', css.href);
            el.appendChild(document.createTextNode(css.text));
            document.head.appendChild(el);
            styles[css.href] = el;
            turn(el, screens[current].css.indexOf(css.href) >= 0);
        });
    }

    /* The sheet's own flag, never the element's: see above. */
    function turn(el, on) {
        if (el.sheet) el.sheet.disabled = !on;
    }

    function enableStyles(list) {
        for (var href in styles) turn(styles[href], list.indexOf(href) >= 0);
    }

    /* ── Scripts ───────────────────────────────────────────────────────────── */

    function srcOf(name) { return name.charAt(0) === '@' ? name.slice(1) : BUNDLES + name + '.js'; }

    /* Runs `list` in order, skipping what this page has already run, and calls
       done(ok) once all of it has. Dynamic scripts with async = false run in
       the order they were added, across calls too, so a bundle another screen
       queued a moment ago still runs before this screen's own. "@path" is a
       script loaded as it is, which may be absent: config/config.js. */
    function runScripts(list, done) {
        var todo = list.filter(function (name) { return !ran[name]; });
        if (!todo.length) { done(true); return; }
        var ok = true, left = todo.length;
        todo.forEach(function (name) {
            ran[name] = true;
            var s = document.createElement('script');
            s.async = false;
            s.src = srcOf(name);
            s.onload = s.onerror = function (e) {
                if (e.type === 'error' && name.charAt(0) !== '@') ok = false;
                if (--left === 0) done(ok);
            };
            document.body.appendChild(s);
        });
    }

    /* ── Screens ───────────────────────────────────────────────────────────── */

    function setHash(name) {
        try {
            history.replaceState(null, '', name === 'home' ? location.pathname + location.search : '#' + name);
        } catch (e) { /* the hash is only for coming back from the player */ }
    }

    function hide(s) {
        Nav.run('leave', s.name);
        /* A focused search box would otherwise keep taking keys while hidden. */
        var a = document.activeElement;
        if (a && a !== document.body && a.blur) a.blur();
        claim(s, unclaimed());
        s.nodes = s.nodes.filter(function (n) { return n.parentNode === document.body; });
        s.nodes.forEach(function (n) { n.classList.add('screen-off'); });
        s.body = document.body.className;
        document.body.className = '';
    }

    function reveal(s) {
        enableStyles(s.css);
        document.body.className = s.body;
        s.nodes.forEach(function (n) { n.classList.remove('screen-off'); });
    }

    function record(name, again, since) {
        nextFrame(function () {
            var all = Store.get(TIMING_KEY, null) || {};
            all['#' + name + (again ? ' again' : '')] = { ready: now() - since, full: null, ts: now() };
            Store.set(TIMING_KEY, all);
        });
    }

    /* Something this screen needs didn't load: open its own page instead. */
    function fallback(name) {
        if (current === name) location.href = Nav.SCREENS[name];
    }

    function open(name, since) {
        var s = screens[name] = { name: name, nodes: [], css: [], body: '', ready: false };
        runScripts([ 'screen-' + name ], function (ok) {
            var spec = specs[name];
            if (!ok || !spec) { delete screens[name]; delete ran['screen-' + name]; fallback(name); return; }
            s.css = spec.css.map(function (c) { return c.href; });
            s.body = spec.body;
            addStyles(spec.css);
            var box = document.createElement('div'), anchor = null;
            box.innerHTML = spec.html;
            for (var n = document.body.firstChild; n; n = n.nextSibling) if (isScript(n)) { anchor = n; break; }
            var nodes = [];
            while (box.firstChild) {
                var node = box.firstChild;
                document.body.insertBefore(node, anchor);
                if (node.nodeType === 1) nodes.push(node);
            }
            claim(s, nodes);
            if (current === name) reveal(s);
            else s.nodes.forEach(function (n2) { n2.classList.add('screen-off'); });
            runScripts(spec.scripts, function (ok2) {
                if (!ok2) { fallback(name); return; }
                s.ready = true;
                if (current === name) record(name, false, since);
            });
        });
    }

    function show(name) {
        if (name === current || !Nav.SCREENS[name]) return;
        /* The key that switched screens belonged to the screen that was in
           front: no other listener gets it — or OK on Home's Live TV tile
           would go on to be OK on the channel Live TV has focused. */
        if (key) { key.stopImmediatePropagation(); key = null; }
        var since = now();
        hide(screens[current]);
        current = name;
        setHash(name);
        var s = screens[name];
        if (!s) { enableStyles([]); open(name, since); return; }
        reveal(s);
        if (!s.ready) return;   // still loading: its code starts when it arrives
        Nav.run('enter', name);
        record(name, true, since);
    }

    /* Index.html itself: Home, with its own stylesheet (data-screen="home"). */
    screens.home = { name: 'home', nodes: [], css: [], body: document.body.className, ready: true };
    claim(screens.home, unclaimed());
    Array.prototype.forEach.call(document.querySelectorAll('link[data-screen="home"]'), function (l) {
        var href = l.getAttribute('href');
        styles[href] = l;
        screens.home.css.push(href);
    });
    Array.prototype.forEach.call(document.scripts, function (s) {
        var m = /dist\/bundles\/([\w-]+)\.js(?:$|[?#])/.exec(s.getAttribute('src') || '');
        if (m) ran[m[1]] = true;
    });

    /* This is the first keydown listener on the page (core registers none), so
       it sees every key before any screen does. It notes the key for show(),
       and handles BACK while a screen is still loading: nothing of it can take
       the key yet, so go home rather than leave the remote dead until it
       arrives. */
    var key = null;
    window.addEventListener('keydown', function (e) {
        key = e;
        setTimeout(function () { if (key === e) key = null; }, 0);
        var s = screens[current];
        if (s && !s.ready && Dom.isBack(e)) { e.preventDefault(); show('home'); }
    }, true);

    Nav.setHost({ current: function () { return current; }, show: show });

    /* Back from the player lands on index.html#vod and the like. */
    var start = (location.hash || '').slice(1);
    if (start && start !== 'home' && Nav.SCREENS[start]) show(start);

    return {
        /* Called by dist/bundles/screen-<name>.js. */
        define: function (name, spec) { specs[name] = spec; }
    };
}());
