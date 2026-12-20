/* tools/build-bundles.js — minifies the app's scripts and bundles them into a
 * few files per page.
 *
 * Pages used to load Babel's output one file at a time, comments and all: 23
 * scripts on Live TV, each one a request and a parse on the slowest TVs. Here
 * every file is minified (terser) and files are joined into chunks. A chunk
 * holds files that exactly the same pages load, in the order they load them,
 * so each page loads every one of its files once, and nothing it doesn't use.
 *
 * PAGES below is the source of truth for each page's scripts. Order is a
 * dependency chain — a file may use at load time anything loaded before it —
 * and every page keeps its order; the build stops if two pages want two files
 * in opposite orders. Each page's script tags, between <!-- build:scripts -->
 * and <!-- /build:scripts -->, are rewritten from this list on every build:
 * edit PAGES, not the tags.
 *
 * Joining files changes two things about them. They all share one strict-mode
 * script, which is what each already was (Babel output starts "use strict"),
 * and a file whose top-level code throws now stops the rest of its chunk, not
 * only itself. The build refuses a chunk where two files declare the same
 * top-level function differently: in one script the last declaration would
 * replace the first for every file, from the start.
 *
 * Live TV, VOD, Catch-up and the player are also screens of index.html
 * (js/shell.js). For each, dist/bundles/screen-<name>.js carries what the
 * shell needs to open it: the page's markup, stylesheets and bundles, taken
 * from the page itself.
 *
 * A minified file is one line, so the error log's file:line:col points into a
 * chunk. `npm run where -- "<error log text>"` maps every position in the text
 * back to js/, using the source maps written to dist/maps (not committed, not
 * packaged: to read a TV's log, build at the version it runs first).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');
const { minify } = require('terser');
const parser = require('@babel/parser');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist', 'bundles');
const MAPS = path.join(ROOT, 'dist', 'maps');

const CORE = ['polyfills', 'core/store', 'core/net', 'core/dom', 'core/config', 'core/nav', 'data/models'];

/* Optional and gitignored: hardcodes IPTV_CONFIG for development. Missing in
   a release build, where its tag simply fails to load. Never bundled. */
const DEV_CONFIG = { file: 'config/config.js' };

/* Each page: its HTML file, its scripts in load order (paths under js/, no
   extension; { file } for a script loaded as it is, from the repo root), and
   whether every tag is `defer`. `deferred` scripts run after the page is
   parsed, on a page whose other scripts don't wait. `screen`: also a screen
   of index.html — keep in step with SCREENS in js/core/nav.js. `last`: its
   elements go after every other screen's (see open() in js/shell.js). */
const PAGES = {
    home: {
        html: 'index.html',
        // shell before home: it takes Home's elements as the first screen, and
        // starts the screen in the address (#vod) before Home's code runs.
        scripts: CORE.concat(['shell', 'home']),
        // Warms the channel list Live TV opens with, once Home is up.
        deferred: ['prewarm']
    },
    livetv: {
        html: 'pages/livetv.html',
        screen: true,
        // `defer` lets the parser finish the page before any of it runs.
        defer: true,
        scripts: CORE.concat([DEV_CONFIG,
            'data/subtitles', 'data/xtream', 'data/favourites',
            'player/codecs', 'player/preferences', 'player/engine',
            // m3u only defines (nothing above uses it while loading), so it
            // can sit with Live TV's own files in one bundle. state first: the
            // others read the globals it declares, and its initialisers run at
            // load time. app last: it boots the page.
            'data/m3u', 'livetv/state', 'livetv/epg', 'livetv/channels', 'livetv/sidebar', 'livetv/pip',
            'livetv/numpad', 'livetv/multiview', 'dpad', 'app'])
    },
    vod: {
        html: 'pages/vod.html',
        screen: true,
        scripts: CORE.concat([DEV_CONFIG, 'data/subtitles', 'data/favourites',
            'vod/state', 'vod/library', 'vod/cards', 'vod/rails', 'vod/detail', 'vod/category',
            'vod/search', 'vod/nav', 'vod'])
    },
    catchup: {
        html: 'pages/catchup.html',
        screen: true,
        scripts: CORE.concat([DEV_CONFIG, 'data/xtream', 'catchup'])
    },
    player: {
        html: 'pages/player.html',
        screen: true,
        // Repeats Live TV's #pip-wrap, #player and #player-msg.
        last: true,
        scripts: CORE.concat(['data/subtitles', 'opensubtitles', 'data/assrt', 'player/ass',
            'player/codecs', 'player/preferences', 'player/engine', 'player/episodes',
            'player/subtitles', 'player-vod'])
    },
    settings: {
        html: 'pages/settings.html',
        // Settings has no use for data/models, but carrying it keeps the core
        // one chunk for every page instead of two.
        scripts: CORE.concat(['data/favourites', { file: 'assets/qrcode.js' }, 'opensubtitles', 'settings'])
    }
};

const START = '<!-- build:scripts -->';
const END = '<!-- /build:scripts -->';

/* ── Chunks ─────────────────────────────────────────────────────────────────── */

function idOf(entry) { return typeof entry === 'string' ? entry : '@' + entry.file; }

/* Every script, with the pages that load it and how each loads it. */
function collect() {
    const scripts = new Map();   // id → { entry, uses: { page: 'defer' | 'deferred' | 'sync' } }
    for (const [page, p] of Object.entries(PAGES)) {
        const list = p.scripts.map(function (e) { return [e, p.defer ? 'defer' : 'sync']; })
            .concat((p.deferred || []).map(function (e) { return [e, 'deferred']; }));
        for (const [entry, how] of list) {
            const id = idOf(entry);
            if (!scripts.has(id)) scripts.set(id, { entry: entry, uses: {} });
            if (scripts.get(id).uses[page]) throw new Error(page + ' loads ' + id + ' twice');
            scripts.get(id).uses[page] = how;
        }
    }
    for (const s of scripts.values()) {
        s.key = typeof s.entry === 'string'
            ? Object.keys(s.uses).sort().map(function (pg) { return pg + ':' + s.uses[pg]; }).join(',')
            : 'external:' + s.entry.file;   // never shares a chunk
    }
    return scripts;
}

/* One order of all scripts that keeps every page's order (a topological sort
   of "loads before" across pages), preferring to keep scripts that share a
   key next to each other, so they land in one chunk. */
function globalOrder(scripts) {
    const after = new Map(), before = new Map(), first = new Map();
    let n = 0;
    for (const id of scripts.keys()) { after.set(id, new Set()); before.set(id, 0); first.set(id, n++); }
    for (const p of Object.values(PAGES)) {
        const ids = p.scripts.concat(p.deferred || []).map(idOf);
        for (let i = 1; i < ids.length; i++) {
            if (!after.get(ids[i - 1]).has(ids[i])) {
                after.get(ids[i - 1]).add(ids[i]);
                before.set(ids[i], before.get(ids[i]) + 1);
            }
        }
    }
    const order = [];
    let ready = [...scripts.keys()].filter(function (id) { return before.get(id) === 0; });
    while (ready.length) {
        const lastKey = order.length ? scripts.get(order[order.length - 1]).key : null;
        ready.sort(function (a, b) {
            const sa = scripts.get(a).key === lastKey ? 0 : 1, sb = scripts.get(b).key === lastKey ? 0 : 1;
            return sa - sb || first.get(a) - first.get(b);
        });
        const id = ready.shift();
        order.push(id);
        for (const next of after.get(id)) {
            before.set(next, before.get(next) - 1);
            if (before.get(next) === 0) ready.push(next);
        }
    }
    if (order.length !== scripts.size) {
        const stuck = [...scripts.keys()].filter(function (id) { return order.indexOf(id) < 0; });
        throw new Error('Two pages load these scripts in opposite orders: ' + stuck.join(', '));
    }
    return order;
}

/* "core" for what every page loads; a page's name for the bundle with its
   page script (the last one it loads before any deferred ones); otherwise
   after the first file in it. */
function chunkName(ids, scripts, taken) {
    const pages = Object.keys(scripts.get(ids[0]).uses);
    let name;
    if (pages.length === Object.keys(PAGES).length) name = 'core';
    else if (pages.length === 1 && ids.indexOf(idOf(PAGES[pages[0]].scripts.slice(-1)[0])) >= 0) name = pages[0];
    else name = ids[0].replace(/^@/, '').replace(/\.js$/, '').replace(/[/.]/g, '-');
    let unique = name, i = 2;
    while (taken.has(unique)) unique = name + '-' + i++;
    taken.add(unique);
    return unique;
}

function chunks(scripts) {
    const out = [], taken = new Set();
    for (const id of globalOrder(scripts)) {
        const last = out[out.length - 1];
        if (last && !last.external && scripts.get(last.ids[0]).key === scripts.get(id).key) last.ids.push(id);
        else out.push({ ids: [id], external: typeof scripts.get(id).entry !== 'string' });
    }
    for (const c of out) c.name = c.external ? null : chunkName(c.ids, scripts, taken);
    return out;
}

/* ── Minify ─────────────────────────────────────────────────────────────────── */

/* Top-level function declarations, by name → source text. */
function topLevelFunctions(code) {
    const out = new Map();
    const ast = parser.parse(code, { sourceType: 'script', allowReturnOutsideFunction: false });
    for (const node of ast.program.body) {
        if (node.type === 'FunctionDeclaration') out.set(node.id.name, code.slice(node.start, node.end));
    }
    return out;
}

/* Babel again, in memory, for the source map dist/js doesn't keep; the code
   is the same build as dist/js (same .babelrc). */
async function minifyScript(id) {
    const src = path.join(ROOT, 'js', id + '.js');
    const out = babel.transformFileSync(src, { sourceMaps: true, sourceFileName: path.relative(ROOT, src).replace(/\\/g, '/') });
    const min = await minify({ [id + '.js']: out.code }, {
        ecma: 5, compress: true, mangle: true,
        format: { comments: false },
        sourceMap: { content: out.map, includeSources: false }
    });
    let code = min.code;
    /* Always end on a semicolon: the next file starts on the next line, and a
       line opening with "(" would otherwise continue this one's last
       expression as a call. */
    if (!/;\s*$/.test(code)) code += ';';
    return { code: code, map: JSON.parse(min.map), fns: topLevelFunctions(out.code) };
}

/* ── Write ──────────────────────────────────────────────────────────────────── */

async function writeChunk(chunk) {
    const header = '/* ' + chunk.name + ': ' + chunk.ids.join(', ') + ' — built by tools/build-bundles.js */';
    const lines = [header], sections = [], fns = new Map();
    let rawBytes = 0;
    for (const id of chunk.ids) {
        rawBytes += fs.statSync(path.join(ROOT, 'dist', 'js', id + '.js')).size;
        const m = await minifyScript(id);
        for (const [name, text] of m.fns) {
            if (fns.has(name) && fns.get(name).text !== text) {
                throw new Error('chunk ' + chunk.name + ': ' + fns.get(name).id + ' and ' + id +
                                ' both declare function ' + name + '() — rename one');
            }
            fns.set(name, { id: id, text: text });
        }
        sections.push({ offset: { line: lines.length, column: 0 }, map: m.map });
        lines.push.apply(lines, m.code.split('\n'));
    }
    const code = lines.join('\n') + '\n//# sourceMappingURL=../maps/' + chunk.name + '.js.map\n';
    fs.writeFileSync(path.join(OUT, chunk.name + '.js'), code);
    fs.writeFileSync(path.join(MAPS, chunk.name + '.js.map'),
                     JSON.stringify({ version: 3, file: chunk.name + '.js', sections: sections }));
    return { raw: rawBytes, min: Buffer.byteLength(code) };
}

function tagsFor(page, list, root, indent) {
    const p = PAGES[page];
    const lines = [
        '<!-- Generated by tools/build-bundles.js from its PAGES list — edit the list',
        '     there, not these tags. Each bundle names the files it holds on its first',
        '     line. The standard polyfills (core-js, whatwg-fetch, abortcontroller-',
        '     polyfill; tools/build-compat.js) come first, and only on TVs that need',
        '     them: assets/boot.js decides. -->',
        '<script>if (!window.Platform || Platform.polyfills) document.write(\'<script src="' + root +
            'dist/js/vendor/compat.js"><\\/script>\');</script>'
    ];
    for (const c of list) {
        const how = c.how === 'deferred' || p.defer ? ' defer' : '';
        const src = c.external ? c.external : 'dist/bundles/' + c.name + '.js';
        lines.push('<script' + how + ' src="' + root + src + '"></script>');
    }
    return lines.map(function (l) { return indent + l; });
}

function rewritePage(page, list) {
    const file = path.join(ROOT, PAGES[page].html);
    const html = fs.readFileSync(file, 'utf8');
    const nl = html.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
    const a = html.indexOf(START), b = html.indexOf(END);
    if (a < 0 || b < a) throw new Error(PAGES[page].html + ': no ' + START + ' … ' + END + ' block');
    const lineStart = html.lastIndexOf('\n', a) + 1;
    const indent = html.slice(lineStart, a);
    const root = PAGES[page].html.indexOf('/') >= 0 ? '../' : '';
    const body = tagsFor(page, list, root, indent).join(nl);
    const next = html.slice(0, a) + START + nl + body + nl + indent + html.slice(b);
    if (next !== html) fs.writeFileSync(file, next);
}

/* What js/shell.js needs to open a page as a screen of index.html: its
   stylesheets (base.css aside — index.html has it), its <body> class, its
   bundles in order, and its markup, without comments or indentation. Paths
   become relative to index.html. */
function writeScreen(page, list) {
    const html = fs.readFileSync(path.join(ROOT, PAGES[page].html), 'utf8');
    /* The screen's stylesheets, as text: js/shell.js puts them in <style>
       elements, whose sheets can be switched off before anything is drawn
       with them and stay off. In index.html a relative URL in one would
       resolve against the page, not the stylesheet — so none may have one. */
    const css = [];
    html.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g, function (all, href) {
        href = href.replace(/^\.\.\//, '');
        if (/\/base\.css$/.test(href)) return;
        const text = fs.readFileSync(path.join(ROOT, href), 'utf8').replace(/\r\n?/g, '\n');
        if (/@import|url\(\s*['"]?(?!data:|https?:)/i.test(text)) {
            throw new Error(href + ': a relative url() or @import, which would break with the stylesheet inlined into ' +
                            'index.html (js/shell.js) — use a data: URL, or rebase it here');
        }
        css.push({ href: href, text: text });
    });
    const bodyTag = /<body\b([^>]*)>/.exec(html);
    const cls = bodyTag && /class="([^"]*)"/.exec(bodyTag[1]);
    const from = html.indexOf('>', bodyTag.index) + 1, to = html.indexOf(START);
    const markup = html.slice(from, to)
        .replace(/\r\n?/g, '\n')   // the same output from a Windows checkout as from CI's
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/(\s(?:src|href|poster)=")\.\.\//g, '$1')
        .replace(/\n\s+/g, '\n')
        .trim();
    if (/<script\b/i.test(markup)) throw new Error(PAGES[page].html + ': a <script> above the build:scripts block');
    const spec = {
        css: css,
        body: cls ? cls[1] : '',
        scripts: list.map(function (c) { return c.external ? '@' + c.external : c.name; }),
        html: markup
    };
    if (PAGES[page].last) spec.last = true;
    const json = JSON.stringify(spec).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    fs.writeFileSync(path.join(OUT, 'screen-' + page + '.js'),
                     '/* ' + page + ' as a screen of index.html (js/shell.js) — generated by tools/build-bundles.js from ' +
                     PAGES[page].html + ' */\nShell.define(' + JSON.stringify(page) + ', ' + json + ');\n');
}

async function build() {
    const scripts = collect();
    const all = chunks(scripts);
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.rmSync(MAPS, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    fs.mkdirSync(MAPS, { recursive: true });

    let raw = 0, min = 0;
    for (const c of all) {
        if (c.external) continue;
        const size = await writeChunk(c);
        raw += size.raw; min += size.min;
    }
    const summary = [];
    for (const page of Object.keys(PAGES)) {
        const list = [];
        for (const c of all) {
            const how = scripts.get(c.ids[0]).uses[page];
            if (!how) continue;
            list.push({ name: c.name, how: how, external: c.external ? scripts.get(c.ids[0]).entry.file : null });
        }
        /* By construction every page keeps its own order; checked anyway,
           since a wrong order is a page that breaks only at load. */
        const loaded = [].concat.apply([], all.filter(function (c) { return scripts.get(c.ids[0]).uses[page]; })
                                              .map(function (c) { return c.ids; }));
        const wanted = PAGES[page].scripts.concat(PAGES[page].deferred || []).map(idOf);
        if (loaded.join() !== wanted.join()) throw new Error(page + ': bundles load ' + loaded.join(' ') + ', not ' + wanted.join(' '));
        rewritePage(page, list);
        if (PAGES[page].screen) writeScreen(page, list);
        const files = PAGES[page].scripts.length + (PAGES[page].deferred || []).length;
        summary.push(page + ' ' + files + '→' + list.length);
    }
    console.log('build-bundles: ' + all.filter(function (c) { return !c.external; }).length + ' bundles, ' +
                Math.round(raw / 1024) + ' KB of Babel output → ' + Math.round(min / 1024) + ' KB; scripts per page ' +
                summary.join(', '));
}

module.exports = { PAGES: PAGES, collect: collect, chunks: chunks };

if (require.main === module) {
    build().catch(function (err) { console.error(err.message || err); process.exit(1); });
}
