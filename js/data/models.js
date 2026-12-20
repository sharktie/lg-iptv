/* data/models.js — the one place each kind of record is shaped. Exposes
 * window.Models (self.Models in the search worker).
 *
 * Provider data arrives in many forms — Xtream rows, M3U entries, cached
 * copies, search-index rows, My List entries — and each screen used to build
 * its own version of "a movie" or "a channel" from whichever it had. They
 * drifted: a movie from search had no file type, so it played as ".mp4" and
 * failed while the same movie from the rails played fine. Everything that
 * creates one of these records now goes through here, so every copy carries
 * the same fields whatever route it came by.
 *
 * Field names are the provider's own (stream_id, category_id, …) because the
 * rest of the app already reads those; what this file adds is that they are
 * always present, always the same type, and never the provider's two dozen
 * extra fields — which matters in a ~5 MB store.
 *
 * Plain ES5 with no DOM access, so the VOD search worker can importScripts it.
 */
(function (G) {
    'use strict';

    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function firstOf(v) { return Array.isArray(v) ? (v[0] || '') : (v || ''); }

    /* ── Live ─────────────────────────────────────────────────────────────── */

    /* A live channel: an Xtream get_live_streams row, an M3U entry, or a
       cached copy of either. `source` is 'm3u' for playlist channels, which
       carry their own URL. The archive fields are kept only when the provider
       sent them — catch-up is the one screen that reads them. */
    function channel(raw, source) {
        raw = raw || {};
        var ch = {
            stream_id:      raw.stream_id,
            name:           str(raw.name),
            category_id:    str(raw.category_id),
            stream_icon:    str(raw.stream_icon),
            epg_channel_id: str(raw.epg_channel_id)
        };
        if (source === 'm3u' || raw._source === 'm3u') {
            ch._source = 'm3u';
            ch.stream_url = str(raw.stream_url);
        }
        if (raw.tv_archive !== undefined && raw.tv_archive !== null) ch.tv_archive = Number(raw.tv_archive) || 0;
        if (raw.tv_archive_duration) ch.tv_archive_duration = Number(raw.tv_archive_duration) || 0;
        return ch;
    }

    /* The channel as cached for Live TV: the archive fields only catch-up
       reads are dropped, and the XMLTV id too when the store is too full to
       hold it. Live TV and the homepage prewarm both write this cache, so they
       must agree on it exactly. */
    function cachedChannel(raw, keepEpgId) {
        var ch = channel(raw);
        delete ch.tv_archive;
        delete ch.tv_archive_duration;
        if (keepEpgId === false) delete ch.epg_channel_id;
        return ch;
    }

    /* Whether a fresh channel list is the cached one again: the same fields
       the cache keeps, in the same order. Live TV refreshes its list in the
       background after showing the cached copy, and when nothing changed —
       nearly always — it needn't save the list or draw it again. The XMLTV
       id counts only where the cache kept it (cachedChannel). */
    var CACHED_FIELDS = ['stream_id', 'name', 'category_id', 'stream_icon', 'epg_channel_id'];
    function sameChannels(cached, fresh) {
        if (!cached || !fresh || cached.length !== fresh.length) return false;
        for (var i = 0; i < fresh.length; i++) {
            var a = cached[i], b = fresh[i];
            if (!a || !b) return false;
            for (var k = 0; k < CACHED_FIELDS.length; k++) {
                var f = CACHED_FIELDS[k];
                if (f in a && a[f] !== b[f]) return false;
            }
        }
        return true;
    }

    /* Live, movie and series categories all share this shape. */
    function category(raw) {
        raw = raw || {};
        return { category_id: str(raw.category_id), category_name: str(raw.category_name) || 'Unnamed' };
    }

    /* ── VOD ──────────────────────────────────────────────────────────────── */

    var VOD_FIELDS = ['name', 'title', 'stream_icon', 'cover', 'cover_big', 'icon',
                      'container_extension', 'category_id', 'rating', 'rating_5based', 'year',
                      'releaseDate', 'releasedate', 'genre', 'duration', 'director'];

    /* A movie or series as listed by a category, a search, or My List. The
       free-text fields are capped: rails cache whole categories of these. */
    function vod(raw, type) {
        raw = raw || {};
        var out = { __type: type };
        if (type === 'series') out.series_id = raw.series_id;
        else                   out.stream_id = raw.stream_id;
        for (var i = 0; i < VOD_FIELDS.length; i++) {
            var v = raw[VOD_FIELDS[i]];
            if (v !== undefined && v !== null && v !== '') out[VOD_FIELDS[i]] = v;
        }
        var plot = raw.plot || raw.description;
        if (plot) out.plot = str(plot).slice(0, 600);
        if (raw.cast) out.cast = str(raw.cast).slice(0, 300);
        /* Series often have no poster field at all, only backdrop_path — and
           that is an ARRAY on most panels. */
        if (!out.stream_icon && !out.cover && !out.cover_big && raw.backdrop_path) {
            var bd = firstOf(raw.backdrop_path);
            if (bd) out.cover = bd;
        }
        return out;
    }
    function movie(raw)  { return vod(raw, 'movie'); }
    function series(raw) { return vod(raw, 'series'); }

    /* "movie:123" / "series:45" — the identity My List and the rails share. */
    function vodKey(item) {
        var t = item.__type || (item.series_id ? 'series' : 'movie');
        return t + ':' + (t === 'series' ? item.series_id : item.stream_id);
    }

    /* The poster to show for a VOD record, whichever field the panel used. */
    function poster(item) {
        return str(firstOf(item.stream_icon || item.cover || item.cover_big || item.icon || item.backdrop_path));
    }

    /* ── Search ───────────────────────────────────────────────────────────────
       The library-wide search index holds tens of thousands of rows, so it
       stores a compact row and expands a match back into a full record. Both
       directions live here so the worker and the main-thread fallback build
       exactly the same results. */
    function searchRow(raw, type) {
        raw = raw || {};
        var id = type === 'series' ? raw.series_id : raw.stream_id;
        if (id === undefined || id === null) return null;
        var name = str(raw.name || raw.title);
        return {
            id: id, type: type, name: name, lc: name.toLowerCase(),
            icon: poster(raw),
            ext: str(raw.container_extension)
        };
    }
    function fromSearchRow(row) {
        return row.type === 'series'
            ? series({ series_id: row.id, name: row.name, cover: row.icon })
            : movie({ stream_id: row.id, name: row.name, stream_icon: row.icon, container_extension: row.ext });
    }

    /* ── Episodes ─────────────────────────────────────────────────────────────
       A season as the player needs it for Next episode — built by the VOD page
       when an episode starts and by the player when it has to look the season
       up itself. `subsFor(ep)` supplies each episode's subtitle descriptor. */
    var PLAYLIST_CAP = 120;
    function episode(raw, subsFor) {
        raw = raw || {};
        var num = raw.episode_num !== undefined && raw.episode_num !== null ? raw.episode_num : '';
        return {
            id:    raw.id,
            ext:   raw.container_extension || (raw.info && raw.info.container_extension) || 'mp4',
            num:   num,
            title: raw.title || ('Episode ' + num),
            subs:  subsFor ? subsFor(raw) : { files: [], embedded: [], unknown: 0 }
        };
    }
    function playlist(list, subsFor) {
        var out = [];
        for (var i = 0; i < (list || []).length && i < PLAYLIST_CAP; i++) out.push(episode(list[i], subsFor));
        return out;
    }

    /* ── Play handover ────────────────────────────────────────────────────────
       What a page hands the player through localStorage: the stream, a
       one-shot token pairing this metadata with this navigation, and
       everything the player can't work out for itself. Built here so VOD,
       Next episode and catch-up can't disagree about its fields. */
    function token() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }
    function handover(f) {
        f = f || {};
        var subs = f.subs || {};
        return {
            url: str(f.url), token: f.token || token(), urls: f.urls || null,
            key: str(f.key), type: str(f.type), id: f.id !== undefined ? f.id : '', ext: str(f.ext),
            name: str(f.name), icon: str(f.icon),
            series_id: f.series_id || '', season: f.season || '', episode: f.episode !== undefined ? f.episode : '',
            resume: f.resume || 0,
            subs: subs.files || [],
            subs_embedded: subs.embedded || [],
            subs_unknown: subs.unknown || 0,
            series_name: str(f.series_name),
            playlist: f.playlist || null,
            playlist_index: typeof f.playlist_index === 'number' ? f.playlist_index : -1,
            search_name: str(f.search_name || f.name),
            year: str(f.year), tmdb_id: str(f.tmdb_id), imdb_id: str(f.imdb_id)
        };
    }
    /* The player discards the whole handover if this write is lost, so it
       must land: the playlist is the only optional part and is dropped first
       if the store is full. Returns the URL the caller navigates to. */
    function storeHandover(h, page) {
        if (typeof Store !== 'undefined') {
            Store.setRaw('iptv_play_url', h.url);
            Store.setRaw('iptv_play_title', h.name);
            if (!Store.set('iptv_play_meta', h)) {
                h.playlist = null;
                h.playlist_index = -1;
                Store.set('iptv_play_meta', h);
            }
        }
        return page + '?t=' + encodeURIComponent(h.token) +
               '&url=' + encodeURIComponent(h.url) +
               '&title=' + encodeURIComponent(h.name);
    }

    G.Models = {
        channel: channel, cachedChannel: cachedChannel, sameChannels: sameChannels, category: category,
        movie: movie, series: series, vodKey: vodKey, poster: poster,
        searchRow: searchRow, fromSearchRow: fromSearchRow,
        episode: episode, playlist: playlist, PLAYLIST_CAP: PLAYLIST_CAP,
        handover: handover, storeHandover: storeHandover
    };
}(typeof self !== 'undefined' ? self : this));
