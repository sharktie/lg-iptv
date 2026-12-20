/* tests/server.js — the app and a fake IPTV provider, for the end-to-end tests.
 *
 *   APP_PORT   serves this repository, so the pages load their real dist/ build
 *   PANEL_PORT a fake Xtream Codes panel with real (tiny) video behind it
 *
 * The panel deliberately reproduces the provider behaviour that has caused
 * bugs before, so a regression fails a test instead of reaching a TV:
 *
 *   - half the movies are .mkv and are only served at their true extension
 *     (a URL built with the wrong file type 404s, as on real panels)
 *   - live channel FROZEN_ID gives the browser's native player a playlist that
 *     never advances (the webOS 26 "freezes after 30s" failure), while script
 *     loaders such as hls.js — which send an Origin header — get a live one
 *   - titles are base64 UTF-8 with non-Latin text; a category name has a comma
 *
 * Run by Playwright (playwright.config.js → webServer); `node tests/server.js`
 * starts it by hand for poking at in a browser.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const ROOT = path.resolve(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const APP_PORT = +process.env.APP_PORT || 8801;
const PANEL_PORT = +process.env.PANEL_PORT || 8802;
const PANEL = 'http://localhost:' + PANEL_PORT;

const USER = 'user', PASS = 'pass';
const FROZEN_ID = 1009;
const SEG_SECONDS = 2, SEG_COUNT = 8, WINDOW = 4;

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const extOf = id => (id % 2 ? 'mkv' : 'mp4');

let stats;
function resetStats() {
    stats = { epg: 0, vodLists: 0, liveLists: 0, playlists: 0, nativeLive: 0, scriptLive: 0, logins: 0,
              ipkServed: [], ipkMissing: [] };
}
resetStats();
const T0 = Date.now();

/* ── Catalogue ─────────────────────────────────────────────────────────── */
const liveCats = [
    { category_id: '1', category_name: 'News, UK' },
    { category_id: '2', category_name: 'Sport' },
    { category_id: '3', category_name: 'Kids' }
];
const channels = Array.from({ length: 120 }, (_, i) => ({
    num: i + 1, stream_type: 'live', stream_id: 1000 + i,
    name: i === 1 ? 'Café Ελληνικά 2' : 'Channel ' + (i + 1),
    stream_icon: '', epg_channel_id: 'ch' + (i + 1) + '.uk', added: '0',
    category_id: String((i % 3) + 1), custom_sid: '', direct_source: '',
    tv_archive: i % 5 === 0 ? 1 : 0, tv_archive_duration: i % 5 === 0 ? 3 : 0
}));

function shortEpg(id) {
    const now = Math.floor(Date.now() / 1000), start = now - (now % 1800);
    return Array.from({ length: 6 }, (_, k) => ({
        id: String(k),
        title: b64((id === 1001 ? 'Café Ελληνικά ' : 'Show ') + k + ' on ' + id),
        description: b64('Description ' + k),
        start_timestamp: String(start + (k - 1) * 1800),
        stop_timestamp: String(start + k * 1800),
        has_archive: k === 0 ? 1 : 0
    }));
}

const vodCats = Array.from({ length: 12 }, (_, i) => ({ category_id: String(i + 1), category_name: 'Movies ' + (i + 1) }));
function vodList(cat) {
    return Array.from({ length: 10 }, (_, i) => {
        const id = 5000 + cat * 100 + i;
        return {
            num: i, name: 'Movie ' + cat + '-' + i, stream_type: 'movie', stream_id: id,
            stream_icon: '', rating: '7.1', rating_5based: 3.5, added: '0', category_id: String(cat),
            container_extension: extOf(id), custom_sid: '', direct_source: '',
            trailer: 'x'.repeat(40), tmdb: '123', plot: 'Plot of movie ' + id
        };
    });
}
const allMovies = () => vodCats.flatMap(c => vodList(+c.category_id));
const seriesCats = [{ category_id: '50', category_name: 'Drama' }];
const seriesList = [
    { series_id: 700, name: 'Test Series', cover: '', backdrop_path: ['http://example.invalid/bd.jpg'],
      category_id: '50', plot: 'A series', rating: '8' }
];
function seriesInfo(id) {
    return {
        info: { name: 'Test Series' },
        episodes: {
            1: [1, 2, 3].map(n => ({ id: String(id * 10 + n), episode_num: n, title: 'Episode ' + n,
                                     container_extension: 'mkv', info: {} }))
        }
    };
}

function xmltv() {
    const p = n => String(n).padStart(2, '0');
    const fmt = d => d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) +
                     p(d.getUTCHours()) + p(d.getUTCMinutes()) + '00 +0000';
    const t0 = new Date(Date.now() - (Date.now() % 1800000) - 1800000);
    let s = '<?xml version="1.0" encoding="UTF-8"?><tv>';
    for (let i = 1; i <= 5; i++) {
        s += `<channel id="CH${i}.UK"><display-name>Channel ${i}</display-name></channel>`;
        for (let k = 0; k < 8; k++) {
            const a = new Date(t0.getTime() + k * 1800000), b = new Date(a.getTime() + 1800000);
            s += `<programme start="${fmt(a)}" stop="${fmt(b)}" channel="CH${i}.UK"><title>XMLTV News &amp; ${k}</title><desc>Guide ${k}</desc></programme>`;
        }
    }
    return s + '</tv>';
}

function m3u() {
    let s = '#EXTM3U url-tvg="' + PANEL + '/epg.xml"\n';
    for (let i = 1; i <= 30; i++) {
        s += `#EXTINF:-1 tvg-id="ch${i}.uk" group-title="Group, ${i % 3}",M3U Channel ${i}\n` +
             `${PANEL}/live/${USER}/${PASS}/${1000 + i}.m3u8\n`;
    }
    return s;
}

/* A sliding live window over the looping fixture segments. */
function livePlaylist(seq) {
    let s = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:' + SEG_SECONDS +
            '\n#EXT-X-MEDIA-SEQUENCE:' + seq + '\n#EXT-X-DISCONTINUITY-SEQUENCE:' + Math.floor(seq / SEG_COUNT) + '\n';
    for (let i = 0; i < WINDOW; i++) {
        const n = seq + i;
        if (i > 0 && n % SEG_COUNT === 0) s += '#EXT-X-DISCONTINUITY\n';
        s += '#EXTINF:' + SEG_SECONDS + '.0,\nlseg' + String(n % SEG_COUNT).padStart(3, '0') + '.ts?n=' + n + '\n';
    }
    return s;
}

/* ── Panel ─────────────────────────────────────────────────────────────── */
function panel(req, res) {
    const u = url.parse(req.url, true);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    if (req.method === 'OPTIONS') return res.end();
    const json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
    const send = (type, body) => { res.setHeader('Content-Type', type); res.end(body); };

    if (u.pathname === '/__stats') return json(stats);
    if (u.pathname === '/__reset') { resetStats(); return json({ ok: true }); }

    if (u.pathname === '/player_api.php') {
        const q = u.query, a = q.action;
        if (q.username !== USER || q.password !== PASS) return json({ user_info: { auth: 0 } });
        if (!a) { stats.logins++; return json({ user_info: { auth: 1, status: 'Active', username: USER }, server_info: {} }); }
        switch (a) {
            case 'get_live_categories':   return json(liveCats);
            case 'get_live_streams':      stats.liveLists++; return json(channels);
            case 'get_short_epg':         stats.epg++; return json({ epg_listings: shortEpg(+q.stream_id) });
            case 'get_simple_data_table': return json({ epg_listings: shortEpg(+q.stream_id) });
            case 'get_vod_categories':    return json(vodCats);
            case 'get_vod_streams':       stats.vodLists++; return json(q.category_id ? vodList(+q.category_id) : allMovies());
            case 'get_vod_info':          return json({ info: { plot: 'Full plot', tmdb_id: '1' },
                                                        movie_data: { stream_id: +q.vod_id, container_extension: extOf(+q.vod_id) } });
            case 'get_series_categories': return json(seriesCats);
            case 'get_series':            return json(seriesList);
            case 'get_series_info':       return json(seriesInfo(+q.series_id));
            default:                      return json([]);
        }
    }
    if (u.pathname === '/epg.xml') return send('application/xml', xmltv());
    if (u.pathname === '/playlist.m3u') { stats.playlists++; return send('audio/x-mpegurl', m3u()); }

    let m;
    if ((m = /^\/live\/[^/]+\/[^/]+\/(\d+)\.m3u8$/.exec(u.pathname))) {
        res.setHeader('Cache-Control', 'no-cache');
        const native = !req.headers.origin;
        if (native) stats.nativeLive++; else stats.scriptLive++;
        const frozen = +m[1] === FROZEN_ID && native;
        const seq = frozen ? 0 : Math.floor((Date.now() - T0) / (SEG_SECONDS * 1000));
        return send('application/vnd.apple.mpegurl', livePlaylist(seq));
    }
    let file = null;
    if ((m = /^\/live\/[^/]+\/[^/]+\/l(seg\d+\.ts)$/.exec(u.pathname))) file = path.join(FIX, 'live', m[1]);
    else if ((m = /^\/movie\/[^/]+\/[^/]+\/(\d+)\.(\w+)$/.exec(u.pathname)) && m[2] === extOf(+m[1])) file = path.join(FIX, 'movie.mp4');
    else if ((m = /^\/series\/[^/]+\/[^/]+\/(\d+)\.(\w+)$/.exec(u.pathname)) && m[2] === 'mkv') file = path.join(FIX, 'movie.mp4');
    if (file && fs.existsSync(file)) return serveFile(req, res, file);
    res.statusCode = 404;
    res.end('not found');
}

/* ── Static files (both servers), with Range support so video can seek ── */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
                '.png': 'image/png', '.mp4': 'video/mp4', '.ts': 'video/mp2t', '.svg': 'image/svg+xml' };

function serveFile(req, res, file) {
    const size = fs.statSync(file).size;
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (r) {
        const start = r[1] ? +r[1] : 0, end = r[2] ? +r[2] : size - 1;
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        res.setHeader('Content-Length', end - start + 1);
        return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.setHeader('Content-Length', size);
    fs.createReadStream(file).pipe(res);
}

/* The app as the .ipk holds it, at /__ipk/: only the files
   tools/package-files.js packages. What the app asks for there is recorded,
   in /__stats, so tests/e2e/package.spec.js can tell a file the package left
   out from one the app never needed. */
const IPK = '/__ipk/';
function packaged(p) {
    const rel = p.slice(IPK.length);
    const ok = require('../tools/package-files.js').list(ROOT).indexOf(rel) >= 0;
    const seen = ok ? stats.ipkServed : stats.ipkMissing;
    if (seen.indexOf(rel) < 0) seen.push(rel);
    return ok ? '/' + rel : null;
}

function app(req, res) {
    let p = decodeURIComponent(url.parse(req.url).pathname);
    if (p === '/') p = '/index.html';
    if (p.startsWith(IPK)) {
        p = packaged(p);
        if (!p) {
            res.statusCode = 404;
            return res.end('not in the package');
        }
    }
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.statusCode = 404;
        return res.end('not found');
    }
    res.setHeader('Cache-Control', 'no-store');
    serveFile(req, res, file);
}

function start() {
    http.createServer(app).listen(APP_PORT, () => console.log('app   http://localhost:' + APP_PORT));
    http.createServer(panel).listen(PANEL_PORT, () => console.log('panel ' + PANEL));
}
if (require.main === module) start();

module.exports = { APP_PORT, PANEL_PORT, PANEL, USER, PASS, FROZEN_ID };
