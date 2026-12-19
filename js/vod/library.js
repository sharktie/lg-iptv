/* vod/library.js — the two lists the user builds themselves: Continue Watching
 * and My List.
 *
 * Continue Watching is derived, not stored: positions are written by the player
 * as it plays, and this reads them back, discarding anything barely started or
 * effectively finished. My List is explicit — a title is on it because someone
 * put it there.
 */
'use strict';

/* ── Resume / Continue Watching ──────────────────────────────────── */
var PROGRESS_KEY = 'vod_progress';
function loadProgress() { return Store.get(PROGRESS_KEY, {}) || {}; }
function continueWatching() {
    var p = loadProgress(), out = [];
    for (var k in p) {
        if (!Object.prototype.hasOwnProperty.call(p, k)) continue;
        var e = p[k];
        if (!e || !e.dur || e.pos < 30) continue;            // ignore barely-started
        if (e.pos / e.dur > 0.95) continue;                  // ignore finished
        out.push(e);
    }
    out.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return out.slice(0, 20);
}

/* ── My List (watchlist) ─────────────────────────────────────────── */
var WATCHLIST_KEY = 'vod_watchlist';
function loadWatchlist() { var w = Store.get(WATCHLIST_KEY, []); return Array.isArray(w) ? w : []; }
function saveWatchlist(w) { Store.set(WATCHLIST_KEY, w); }
function wlKey(item) { return Models.vodKey(item); }
function inWatchlist(item) {
    var k = wlKey(item), w = loadWatchlist();
    for (var i = 0; i < w.length; i++) if (w[i].key === k) return true;
    return false;
}
function toggleWatchlist(item) {
    var k = wlKey(item), w = loadWatchlist(), idx = -1;
    for (var i = 0; i < w.length; i++) if (w[i].key === k) { idx = i; break; }
    if (idx >= 0) { w.splice(idx, 1); }
    else {
        /* The same record the rails and search produce (Models), so a title
           opened from My List has the same fields — the file type in
           particular, which is part of a movie's stream URL. */
        var t = item.__type || (item.series_id ? 'series' : 'movie');
        var entry = t === 'series' ? Models.series(item) : Models.movie(item);
        entry.key = k;
        entry.name = titleOf(item);
        entry.ts = Date.now();
        w.unshift(entry);
    }
    saveWatchlist(w);
    return idx < 0;   // true if it was just added
}
