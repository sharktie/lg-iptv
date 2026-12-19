/* polyfills.js — the DOM shims no standard polyfill covers.
 *
 * Everything else that used to live here — Promise, Map/Set, Array.from,
 * includes, the typed-array methods hls.js needs, fetch, AbortController —
 * now comes from dist/js/vendor/compat.js, built by tools/build-compat.js
 * from core-js, whatwg-fetch and abortcontroller-polyfill. That file loads
 * immediately before this one on every page; this one loads before everything
 * else. What remains is the two pieces those libraries don't do.
 *
 * Plain ES5, feature-detected, untouched on engines that already have them.
 */
(function () {
    'use strict';

    /* ── Element.matches / closest (Chrome 41/45+) ───────────────────────── */
    if (typeof Element !== 'undefined') {
        var ep = Element.prototype;
        if (!ep.matches) {
            ep.matches = ep.matchesSelector || ep.webkitMatchesSelector ||
                ep.mozMatchesSelector || ep.msMatchesSelector ||
                function (sel) {
                    var nodes = (this.document || this.ownerDocument).querySelectorAll(sel);
                    var i = nodes.length;
                    while (--i >= 0 && nodes[i] !== this) {}
                    return i > -1;
                };
        }
        if (!ep.closest) {
            ep.closest = function (sel) {
                var el = this;
                while (el && el.nodeType === 1) {
                    if (el.matches(sel)) return el;
                    el = el.parentElement || el.parentNode;
                }
                return null;
            };
        }
    }

    /* ── scrollIntoView(options) (Chrome 61+) ─────────────────────────────────
       Every D-pad screen in this app moves its focus ring with
       `el.scrollIntoView({ block: 'nearest' })` — seventeen call sites across
       the channel list, the VOD rails, catch-up, settings and the player menu.

       Old Blink does not understand the dictionary. It does NOT throw, which is
       what makes this worth polyfilling rather than try/catching: the argument
       is coerced to a boolean, `{}` is truthy, and every one of those calls
       silently becomes `scrollIntoView(true)` — "align to the TOP". So on the
       TVs this app targets, each press of the D-pad yanked the focused row to
       the top of its container instead of nudging it just into view, which
       reads as the list jumping around under you.

       Installed only where the dictionary is unsupported, and it defers to the
       native method for the boolean/no-arg forms, so modern engines are
       untouched. `scrollBehavior` in the style object is the detection: CSSOM
       View smooth scrolling shipped alongside the dictionary form. */
    if (typeof Element !== 'undefined' && Element.prototype && Element.prototype.scrollIntoView &&
        document.documentElement && !('scrollBehavior' in document.documentElement.style)) {

        var _nativeSIV = Element.prototype.scrollIntoView;

        /* The nearest ancestor that actually scrolls on the given axis. Falls
           back to null, where the native call is the better answer than
           guessing at the viewport. */
        var _scrollParent = function (el, axis) {
            var node = el.parentNode;
            while (node && node.nodeType === 1) {
                var s;
                try { s = window.getComputedStyle(node); } catch (e) { return null; }
                var ov = axis === 'x' ? s.overflowX : s.overflowY;
                var scrolls = axis === 'x'
                    ? node.scrollWidth  > node.clientWidth
                    : node.scrollHeight > node.clientHeight;
                if ((ov === 'auto' || ov === 'scroll' || ov === 'overlay') && scrolls) return node;
                node = node.parentNode;
            }
            return null;
        };

        Element.prototype.scrollIntoView = function (arg) {
            if (!arg || typeof arg !== 'object') return _nativeSIV.call(this, arg);

            var block  = arg.block  || 'start';
            var inline = arg.inline || 'nearest';
            var handled = false;

            var vp = _scrollParent(this, 'y');
            if (vp) {
                var er = this.getBoundingClientRect(), pr = vp.getBoundingClientRect();
                var top = er.top - pr.top + vp.scrollTop, bot = top + er.height;
                if      (block === 'start')  vp.scrollTop = top;
                else if (block === 'end')    vp.scrollTop = bot - vp.clientHeight;
                else if (block === 'center') vp.scrollTop = top - (vp.clientHeight - er.height) / 2;
                else if (top < vp.scrollTop)                      vp.scrollTop = top;
                else if (bot > vp.scrollTop + vp.clientHeight)    vp.scrollTop = bot - vp.clientHeight;
                handled = true;
            }

            var hp = _scrollParent(this, 'x');
            if (hp) {
                var er2 = this.getBoundingClientRect(), pr2 = hp.getBoundingClientRect();
                var left = er2.left - pr2.left + hp.scrollLeft, right = left + er2.width;
                if      (inline === 'start')  hp.scrollLeft = left;
                else if (inline === 'end')    hp.scrollLeft = right - hp.clientWidth;
                else if (inline === 'center') hp.scrollLeft = left - (hp.clientWidth - er2.width) / 2;
                else if (left < hp.scrollLeft)                    hp.scrollLeft = left;
                else if (right > hp.scrollLeft + hp.clientWidth)  hp.scrollLeft = right - hp.clientWidth;
                handled = true;
            }

            /* Nothing scrollable around it — let the platform decide, using the
               boolean that matches the requested block. */
            if (!handled) _nativeSIV.call(this, block !== 'end' && block !== 'nearest');
        };
    }
}());
