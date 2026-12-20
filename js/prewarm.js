/* prewarm.js — refreshes the channel cache in the background while the user is
 * still on the homepage, so Live TV opens on a painted list instead of a
 * spinner. Loaded only by index.html, after the core modules.
 *
 * Only Xtream sources are prewarmed. An M3U playlist is a single large download
 * that the Live TV page handles on demand with its own cache, and starting it
 * here would compete with whatever the user is about to open.
 *
 * Everything is best-effort and silent: this is an optimisation, and a failure
 * must not produce a visible error on a screen the user did not ask anything of.
 */
(function () {
    'use strict';

    var CHANNEL_CACHE_KEY = 'iptv_ch_v2';
    var CAT_CACHE_KEY     = 'iptv_cat_v2';
    var CACHE_TTL_MS      = 4 * 60 * 60 * 1000;   // 4 hours — matches livetv/channels.js

    var pending = null;   // the download under way, if any

    function run() {
        if (Config.sourceType() !== 'xtream') return;
        /* Recent enough. Read off the front of the entry — cacheGet would
           delete an older list, and Live TV shows a saved list of any age
           (up to Store.LIST_KEEP_MS) while this replaces it, so a failed
           download here must leave it where it is. */
        if (Date.now() - Store.cacheTs(CHANNEL_CACHE_KEY) < CACHE_TTL_MS) return;

        var cfg = Config.resolve();
        if (!cfg || cfg.type === 'm3u' || !cfg.server_url) return;

        pending = Promise.all([
            Net.json(Config.apiUrl(cfg, 'action=get_live_streams'),    { timeout: 20000 }),
            Net.json(Config.apiUrl(cfg, 'action=get_live_categories'), { timeout: 20000 })
        ]).then(function (results) {
            var channels   = results[0];
            var categories = results[1];
            if (!Array.isArray(channels) || !channels.length) return;
            if (!Array.isArray(categories)) categories = [];

            /* The same shape livetv/channels.js writes (Models.cachedChannel).
               A full channel object carries a dozen fields nothing reads, and
               20 000 of them do not fit in the platform's storage quota. */
            Store.cacheSet(CHANNEL_CACHE_KEY, channels.map(function (ch) { return Models.cachedChannel(ch); }));
            Store.cacheSet(CAT_CACHE_KEY, categories.map(function (c) { return Models.category(c); }));
        })['catch'](function () {}).then(function () { pending = null; });
    }

    /* Delayed so the homepage paints and the update check finishes first — a
       20 000-channel download starting during first paint is exactly the stall
       this file exists to prevent. The sweep goes first: it frees whatever
       yesterday's caches are still holding, so the refresh below has room. */
    setTimeout(function () {
        try { Store.sweep(); } catch (e) {}
        /* Home is a screen of the single page (js/shell.js), and may have been
           left meanwhile. The screen opened loads what it needs itself — Live
           TV its channel list — so downloading it here too would only compete. */
        if (window.Nav && Nav.current() !== 'home') return;
        run();
    }, 4000);

    /* Live TV, loaded behind Home (js/shell.js) once the remote has been still
       for a moment, so OK on its tile only has to show it: about a fifth of
       the time it takes to load. It downloads nothing until it is opened
       (js/app.js waits for Nav.whenShown), so a user who never opens it pays
       only the loading, once. Not with each screen its own page, and not
       without a profile: Live TV would only say there's nothing to show. */
    var PRELOAD_IDLE_MS = 2500, preloadTimer = null;

    function preloadLiveTv() {
        preloadTimer = null;
        if (!window.Shell || !Shell.preload || Shell.loaded('livetv')) return;
        if (Nav.current() !== 'home') return;          // armed again when Home is back
        var idle = Shell.idleFor();
        if (idle < PRELOAD_IDLE_MS) { preloadTimer = setTimeout(preloadLiveTv, PRELOAD_IDLE_MS - idle); return; }
        var cfg = null;
        try { cfg = Config.resolve(); } catch (e) {}
        if (!cfg || !(cfg.type === 'm3u' ? cfg.playlist_url : cfg.server_url)) return;
        Shell.preload('livetv');
    }
    function armPreload() {
        if (preloadTimer === null) preloadTimer = setTimeout(preloadLiveTv, PRELOAD_IDLE_MS);
    }
    if (window.Nav && Nav.keep) { armPreload(); Nav.onEnter('home', armPreload); }

    /* Live TV, opened while this download is under way, waits for it rather
       than fetch the same list a second time (js/app.js). */
    window.Prewarm = { pending: function () { return pending; } };
}());
